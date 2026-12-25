/**
 * ocean: every water surface (DESIGN 6, "Water"). The Atlantic at y = 0 to the horizon with its
 * shoreline, and the basins and surfaces of pools and fresh water in LOD0 quadrants.
 * Documentation: docs/systems/ocean.md.
 *
 * Public API: `heightAt(x, z)`, `drawnHeightAt(x, z)`, `normalAt(x, z, out?)`, `depthAt(x, z)`,
 * `exposureAt(x, z)`, `runUp`, `waves`.
 * Events consumed: quad:lod, tile:exit, game:teleport, quality:change. Emits none.
 * Tier knobs: `KNOBS` below.
 */
import {
  BufferAttribute, BufferGeometry, Color, DataTexture, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Mesh,
  RedFormat, RGBAFormat, RepeatWrapping, ShaderMaterial, Sphere, Vector2, Vector3, Vector4,
} from 'three';
import { seaGrid } from './grid.js';
import { Pools } from './pools.js';
import { stay } from '../buildings/culling.js';
import { causticStrength, seaFragment, seaVertex } from './seashader.js';
import { ShoreMap, depthTexels, shoreTexels } from './shoremap.js';
import { TILE, foamTile, rippleTile } from './textures.js';
import { WaveState, slopeVariance, smooth, whitecapCover } from './waves.js';

/**
 * `cell`, `half`, `rings`, `coarse`: the mesh, see `seaGrid`; `perWave`: cells a wave needs to be
 * shaped by the mesh; `waves`: waves that tilt each pixel (the first 4 are swell); `low`: the cheap
 * shader; `anisotropy` of the ripple tiles.
 */
const KNOBS = {
  low: { cell: 2, half: 16, rings: 2, coarse: 8, perWave: 5, waves: 4, low: true, anisotropy: 2 },
  medium: { cell: 2, half: 48, rings: 3, coarse: 24, perWave: 6, waves: 12, low: false, anisotropy: 4 },
  high: { cell: 1, half: 64, rings: 4, coarse: 32, perWave: 6, waves: 12, low: false, anisotropy: 8 },
  ultra: { cell: 1, half: 96, rings: 4, coarse: 48, perWave: 6, waves: 12, low: false, anisotropy: 8 },
};
const REACH = 57000;                                // m, half side of the mesh; the far plane is at 60 km
const WHITE = new Color(1, 1, 1);
const WIND_LAG = 5;                                 // s, how fast the sea follows the wind

export default function create(ctx) {
  const state = new WaveState();
  const wind = new Vector2();                       // the wind the sea has got used to
  const drift = new Vector2();
  const driftSlow = new Vector2();
  const scratch = [0, 1, 0];
  let forced = null;                                // wind set by the debug command
  let calm = false;                                 // false: take over the wind at once
  let stamp = NaN;
  let map = null;
  let pools = null;
  let mesh = null;
  let grid = null;
  let knobs = null;
  let uniforms = null;
  const textures = [];

  /** Bring the wave numbers to the current simulation time. Cheap when they are. */
  function refresh() {
    const { now } = ctx.time;
    if (now === stamp) return;
    stamp = now;
    state.update(now, wind.x, wind.y);
  }

  function texture(name, data, w, h, options) {
    const t = new DataTexture(data, w, h, options.format, options.type);
    Object.assign(t, options);
    t.name = 'ocean.' + name;
    t.needsUpdate = true;
    textures.push(t);
    if (options.bytes) ctx.gfx.track(t.name, options.bytes);
    if (options.release) {
      // Only the GPU reads it: 9 MB less on the heap. After a lost context core builds the system anew.
      t.onUpdate = () => {
        t.onUpdate = null;
        t.image.data = null;
      };
    }
    return t;
  }

  /** Depth, shore map and tiles: the work of `init`, in slices. */
  function* prepare() {
    const { world } = ctx;
    const depth = yield* depthTexels(world);
    const shore = yield* shoreTexels(world);
    const seed = ctx.rng.hash('ocean');
    const ripple = yield* rippleTile(seed);
    const foam = yield* foamTile(seed + 1);
    return { depth, shore, ripple, foam };
  }

  function buildMesh() {
    grid = seaGrid({ ...knobs, reach: REACH });
    const g = new BufferGeometry();
    const count = grid.positions.length / 2;
    // The z of three's position stays 0: the shader reads x, y as x, z of the world.
    g.setAttribute('position', new BufferAttribute(grid.positions, 2));
    g.setIndex(new BufferAttribute(count > 65535 ? grid.indices : Uint16Array.from(grid.indices), 1));
    g.boundingSphere = new Sphere(new Vector3(), Infinity);
    uniforms.uFade.value.set(knobs.perWave / (2 * Math.PI * knobs.half), 1 / grid.waves);
    return g;
  }

  function buildMaterial() {
    const { gfx } = ctx;
    const { glsl } = gfx;
    return new ShaderMaterial({
      name: 'ocean.sea',
      uniforms,
      defines: { WAVES: knobs.waves, ...(knobs.low ? { LOW: '' } : {}) },
      vertexShader: seaVertex,
      fragmentShader: glsl.fogPars + seaFragment.replace('  FOG\n', () => glsl.fog),
      transparent: true,
      depthWrite: true,
      // 24 bits of depth on Low: land wins at the distant shore. Not with float depth, where a unit
      // is scaled by the largest depth of the triangle.
      polygonOffset: knobs.low, polygonOffsetFactor: 0, polygonOffsetUnits: 3,
    });
  }

  function onQuality({ quality, prev }) {
    if ((quality === 'low') !== (prev === 'low')) return;                  // core re-creates us
    knobs = KNOBS[quality];
    mesh.geometry.dispose();
    mesh.geometry = buildMesh();
    for (const t of [uniforms.uRipple.value, uniforms.uFoam.value]) {
      t.anisotropy = knobs.anisotropy;
      t.needsUpdate = true;
    }
  }

  return {
    id: 'ocean',

    async init() {
      const { world, gfx, events, debug, config } = ctx;
      knobs = KNOBS[config.quality];
      const made = await ctx.scheduler.add(prepare, { priority: 0, label: 'ocean.prepare' });
      const { xMin, xMax, zMin, zMax } = world.bounds;
      const { shore } = made;
      map = new ShoreMap(world, shore);
      const linear = { minFilter: LinearFilter, magFilter: LinearFilter, generateMipmaps: false };
      const tiled = {
        format: RGBAFormat, wrapS: RepeatWrapping, wrapT: RepeatWrapping, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter,
        generateMipmaps: true, anisotropy: knobs.anisotropy,
      };
      const u = gfx.uniforms;
      uniforms = {
        uTime: u.uTime, uCamPos: u.uCamPos, uFogColor: u.uFogColor, uFogDensity: u.uFogDensity, uEnvMap: u.uEnvMap,
        uKeyDir: u.uKeyDir, uKeyColor: u.uKeyColor, uSkyTint: { value: new Color(1, 1, 1) },
        uWaves: { value: state.waves }, uSurf: { value: state.surf },
        uCentre: { value: new Vector2() }, uFade: { value: new Vector2() },
        uDrift: { value: drift }, uDriftSlow: { value: driftSlow }, uSea: { value: new Vector4() }, uCaustic: { value: 1 },
        uDepth: { value: texture('depth', made.depth, world.gridW, world.gridH, { format: RedFormat, type: HalfFloatType, ...linear, unpackAlignment: 1, bytes: made.depth.byteLength, release: true }) },
        uShore: { value: texture('shore', shore.data, shore.w, shore.h, { format: RGBAFormat, ...linear, bytes: shore.data.byteLength }) },
        uRipple: { value: texture('ripple', made.ripple, TILE, TILE, tiled) },
        uFoam: { value: texture('foam', made.foam, TILE, TILE, tiled) },
        uWorldRect: { value: new Vector4(xMin, zMin, xMax, zMax) },
        uGrid: { value: new Vector4(1 / (world.gridW * world.gridStep), 1 / (world.gridH * world.gridStep), 1 / world.gridW, 1 / world.gridH) },
        uShoreGrid: { value: new Vector4(1 / (shore.w * shore.step), 1 / (shore.h * shore.step), 1 / shore.w, 1 / shore.h) },
      };
      mesh = new Mesh(buildMesh(), buildMaterial());
      mesh.name = 'ocean.sea';
      mesh.renderOrder = gfx.layers.WATER;
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      ctx.scene.add(mesh);
      stay(mesh);
      pools = new Pools(ctx, uniforms);

      events.on('quad:lod', ({ tile, q, lod }) => pools.lod(tile, q, lod));
      events.on('tile:exit', ({ tile }) => pools.exit(tile));
      events.on('game:teleport', () => { calm = false; });
      events.on('quality:change', onQuality);

      debug.register('ocean.waves', (scale = 1) => {
        state.scale = Math.min(Math.max(Number(scale) || 0, 0), 4);
        stamp = NaN;
        return state.scale;
      });
      debug.register('ocean.wind', (x, z) => {
        forced = Number.isFinite(x) && Number.isFinite(z) ? new Vector2(x, z) : null;
        calm = false;
        return forced ? [forced.x, forced.y] : null;
      });
      debug.register('ocean.wireframe', (on = true) => {
        mesh.material.wireframe = !!on;
        return !!on;
      });
      debug.register('ocean.show', (on = true) => {
        mesh.visible = !!on;
        pools.group.visible = !!on;
        return !!on;
      });
      debug.register('ocean.at', (x, z) => {
        map.sample(x, z);
        return {
          height: this.heightAt(x, z), depth: this.depthAt(x, z), normal: this.normalAt(x, z),
          exposure: map.e, sand: map.s, open: map.o, bound: state.bound,
        };
      });
      debug.register('ocean.count', () => ({ triangles: grid.indices.length / 3, ...pools.count() }));
    },

    preRender(dt) {
      const target = forced || ctx.env.weather.wind;
      if (!calm) wind.copy(target);
      else if (dt > 0) wind.lerp(target, 1 - Math.exp(-dt / WIND_LAG));
      if (!calm || dt > 0) stamp = NaN;
      calm = true;
      refresh();
      const speed = wind.length();
      if (speed > 0 && dt > 0) {
        // Ripples run at about their own speed, not at that of the wind.
        drift.addScaledVector(wind, dt * (0.9 + 0.12 * speed) / speed);
        driftSlow.addScaledVector(wind, dt * 0.35);
      }
      const { camera, env, gfx } = ctx;
      if (ctx.game?.phase === 'play') pools.settle(camera);
      const { snap } = grid;
      uniforms.uCentre.value.set(
        Math.round(camera.matrixWorld.elements[12] / snap) * snap, Math.round(camera.matrixWorld.elements[14] / snap) * snap,
      );
      uniforms.uCaustic.value = causticStrength(env, knobs.low);
      const tint = uniforms.uSkyTint.value.setRGB(1, 1, 1);
      if (!ctx.systems.environment) {
        // Core's stand-in sky is grey on purpose (DESIGN 4.4); the sea needs its colour back.
        const { r, g, b } = env.skyColor;
        tint.copy(env.skyColor).multiplyScalar(1 / Math.max(0.2126 * r + 0.7152 * g + 0.0722 * b, 1e-3)).lerp(WHITE, 0.45);
      }
      const pixel = 2 * Math.tan(camera.fov * Math.PI / 360) / Math.max(1, gfx.height * gfx.pixelRatio);
      uniforms.uSea.value.set(speed, slopeVariance(speed) * Math.min(state.scale, 1.5), whitecapCover(speed) * Math.min(state.scale, 2), pixel);
    },

    /**
     * Height of the sea surface now, metres above y = 0, waves included; 0 on dry land. The formula
     * of the vertex shader. Pools and ponds are not the sea. About 0.5 µs, no allocation.
     */
    heightAt(x, z) {
      refresh();
      map.sample(x, z);
      return state.height(x, z, map.d, map.e, map.s, map.o);
    },

    /**
     * Height of the sea surface as it is drawn from where the camera is: `heightAt` near it, 0 where the
     * mesh is flat. For what floats and is seen; it depends on the tier, so never for the simulation.
     * As cheap as `heightAt`, no allocation.
     */
    drawnHeightAt(x, z) {
      const { elements } = ctx.camera.matrixWorld;
      const dx = x - elements[12];
      const dz = z - elements[14];
      const r = Math.sqrt(dx * dx + dz * dz);
      const { x: perMetre, y: perReach } = uniforms.uFade.value;
      if (r * perReach >= 0.95) return 0;
      refresh();
      map.sample(x, z);
      return state.height(x, z, map.d, map.e, map.s, map.o, r * perMetre) * (1 - smooth(0.6, 0.95, r * perReach));
    },

    /** Unit normal of the surface of `heightAt` over 1 m, written to `out`. @returns {number[]} [nx, ny, nz] */
    normalAt(x, z, out = scratch.slice()) {
      const gx = this.heightAt(x - 0.5, z) - this.heightAt(x + 0.5, z);
      const gz = this.heightAt(x, z - 0.5) - this.heightAt(x, z + 0.5);
      const l = 1 / Math.sqrt(gx * gx + 1 + gz * gz);
      out[0] = gx * l;
      out[1] = l;
      out[2] = gz * l;
      return out;
    },

    /** Depth of the still sea in metres: 0 on land; the sea bed is `world.heightAt`. */
    depthAt(x, z) {
      return Math.max(0, -ctx.world.heightAt(x, z));
    },

    /** How open a point of the sea is to the Atlantic swell: 0 in the marina, about 1 at Guincho. */
    exposureAt(x, z) {
      return map.sample(x, z).e;
    },

    /** Metres above y = 0 that the run-up of a wave wets on an open beach. */
    get runUp() {
      return (0.03 + state.surf[3]) * 1.3;
    },

    /**
     * The exposure of `exposureAt` for shaders: `{ texture, grid }`, null before `init`. Red channel at the texture
     * coordinate `(p - worldMin) * grid.xy + 0.5 * grid.zw`; the texture is this system's.
     */
    get shoreMap() {
      return uniforms && { texture: uniforms.uShore.value, grid: uniforms.uShoreGrid.value };
    },

    /** The live wave numbers (read-only): `waves`, `surf`, `windSpeed`, `bound`. */
    waves: state,

    dispose() {
      if (mesh) {
        ctx.scene.remove(mesh);
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
      if (pools) pools.dispose();
      for (const t of textures) {
        ctx.gfx.untrack(t.name);
        t.dispose();
      }
      textures.length = 0;
    },
  };
}
