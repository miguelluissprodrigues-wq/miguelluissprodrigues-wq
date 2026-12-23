/**
 * Far field of `debugworld`: terrain of the whole world as chunk meshes made of one patch per
 * tile, far buildings from the far chunks, the sea plane. Tiles with near geometry are
 * collapsed in the vertex shader through `ctx.gfx.tileMask` (DESIGN 4.8).
 */
import {
  BufferAttribute, BufferGeometry, Color, DataTexture, Group, LinearFilter, LinearMipmapLinearFilter, Mesh,
  SRGBColorSpace, Texture, Vector2,
} from 'three';
import { minAreaRect } from './buildings.js';
import { allSea, patchArrays, patchSize, writePatch } from './ground.js';
import { Writer, pacer, shade, trianglesUp } from './writer.js';

const SKIRT = 25;
const SINK = 2;                                     // far buildings stand this deep in the ground (4.4)
const OUTLINE = { low: 250, medium: 80, high: 40, ultra: 20 };                 // m², A.5
const LOW_RANGE = 3000;                             // metres, A.5
const SEA_LINES = [0, 60, 125, 250, 500, 1000, 2000, 4000, 8000, 20000, 55000];     // metres from the centre

/** Material extension: triangles of a tile vanish while its `channel` ('r' | 'g') is set. */
function hideMasked(ctx, material, channel) {
  return ctx.gfx.extendMaterial(material, {
    key: 'debugworld.far.' + channel,
    uniforms: { uTileMask: ctx.gfx.uniforms.uTileMask },
    vertexHead: 'uniform sampler2D uTileMask; attribute vec2 aTile;',
    vertexTransform: `if (texelFetch(uTileMask, ivec2(aTile + 0.5), 0).${channel} > 0.5) transformed = vec3(0.0);`,
  });
}

export class FarField {
  constructor(ctx, palette) {
    this.ctx = ctx;
    this.palette = palette;
    this.terrain = new Group();
    this.terrain.name = 'farTerrain';
    this.buildings = new Group();
    this.buildings.name = 'farBuildings';
    const { gfx, world } = ctx;
    this.groundMaterial = hideMasked(ctx, gfx.registerMaterial(gfx.litMaterial({ map: this._coverTexture(), roughness: 0.95 })), 'r');
    this.buildingMaterial = hideMasked(ctx, gfx.registerMaterial(gfx.litMaterial({ vertexColors: true, roughness: 0.9 })), 'g');
    this.sea = new Mesh(seaGeometry(), gfx.litMaterial({
      color: world.classes.surface[world.ids.surface.sea].color, roughness: 0.4,
      // With 24 bits of depth, land wins at the distant coast line. Not with float depth: there one
      // unit is scaled by the largest depth of the triangle, metres for a plane this size.
      polygonOffset: ctx.config.quality === 'low', polygonOffsetFactor: 0, polygonOffsetUnits: 3,
    }));
    this.sea.name = 'sea';
    this.sea.receiveShadow = false;
    this.version = 0;                               // invalidates loads in flight
    this.loading = Promise.resolve();
    this.buildTerrain();
  }

  /** Average colour of the cover raster per 25 m, until the overview picture arrives. */
  _coverTexture() {
    const { world } = this.ctx;
    const size = 25;
    const { xMin, xMax, zMin, zMax } = world.bounds;
    const w = Math.round((xMax - xMin) / size);
    const h = Math.round((zMax - zMin) / size);
    const data = new Uint8Array(w * h * 4);
    const colours = world.classes.surface.map((c) => new Color(c.color).convertLinearToSRGB());
    for (let j = 0, p = 0; j < h; j++) {
      for (let i = 0; i < w; i++, p += 4) {
        const c = colours[world.coverAt(xMin + (i + 0.5) * size, zMin + (j + 0.5) * size)];
        data[p] = c.r * 255;
        data[p + 1] = c.g * 255;
        data[p + 2] = c.b * 255;
        data[p + 3] = 255;
      }
    }
    return this._texture(new DataTexture(data, w, h), w, h);
  }

  _texture(t, w, h) {
    t.flipY = false;
    t.colorSpace = SRGBColorSpace;
    t.generateMipmaps = true;
    t.minFilter = LinearMipmapLinearFilter;
    t.magFilter = LinearFilter;
    t.anisotropy = 4;
    t.needsUpdate = true;
    this.ctx.gfx.track('debugworld.overview', (w * h * 16) / 3);
    return t;
  }

  /** One mesh per chunk; a patch with skirts per tile, so that a hidden tile leaves no gap. */
  buildTerrain() {
    this._clear(this.terrain);
    const { world, config } = this.ctx;
    const { xMin, xMax, zMin, zMax } = world.bounds;
    const { chunksX, chunksZ, chunkTiles } = world.manifest;
    const ts = world.tileSize;
    const step = config.knobs.terrainStepFar;
    const uvOf = (x, z) => [(x - xMin) / (xMax - xMin), (z - zMin) / (zMax - zMin)];
    const one = patchSize(ts / step);
    for (let cz = 0; cz < chunksZ; cz++) {
      for (let cx = 0; cx < chunksX; cx++) {
        const tiles = [];
        for (let iz = cz * chunkTiles; iz < Math.min((cz + 1) * chunkTiles, world.tilesZ); iz++) {
          for (let ix = cx * chunkTiles; ix < Math.min((cx + 1) * chunkTiles, world.tilesX); ix++) {
            if (!allSea(world, xMin + ix * ts, zMin + iz * ts, ts)) tiles.push([ix, iz]);
          }
        }
        if (!tiles.length) continue;
        const out = patchArrays({ vertices: one.vertices * tiles.length, indices: one.indices * tiles.length });
        const id = new Uint8Array(2 * one.vertices * tiles.length);
        for (const [ix, iz] of tiles) {
          const from = out.v;
          writePatch(out, world, xMin + ix * ts, zMin + iz * ts, ts, step, SKIRT, uvOf);
          for (let v = from; v < out.v; v++) {
            id[2 * v] = ix;
            id[2 * v + 1] = iz;
          }
        }
        const g = patchGeometry(out);
        g.setAttribute('aTile', new BufferAttribute(id, 2));
        const mesh = new Mesh(g, this.groundMaterial);
        mesh.name = `farTerrain.${cx}_${cz}`;
        this.terrain.add(mesh);
      }
    }
  }

  /** Load the overview picture and the far buildings, nearest chunk first. */
  load() {
    const version = ++this.version;
    this._clear(this.buildings);
    const { ctx } = this;
    const { world } = ctx;
    const { chunksX, chunksZ, chunkTiles, terrain } = world.manifest;
    const span = chunkTiles * world.tileSize;
    const stale = () => version !== this.version;
    const overview = async () => {
      if (!terrain.overview || this.overview) return;
      const bitmap = await ctx.assets.bitmap(terrain.overview.file);
      if (stale()) return;
      const old = this.groundMaterial.map;
      this.groundMaterial.map = this._texture(new Texture(bitmap), bitmap.width, bitmap.height);
      this.overview = true;
      old.dispose();
    };
    const chunks = [];
    for (let cz = 0; cz < chunksZ; cz++) {
      for (let cx = 0; cx < chunksX; cx++) {
        const x = world.bounds.xMin + (cx + 0.5) * span - ctx.stream.focus.x;
        const z = world.bounds.zMin + (cz + 0.5) * span - ctx.stream.focus.z;
        if (world.hasFarChunk(cx, cz)) chunks.push({ cx, cz, d: Math.hypot(x, z) });
      }
    }
    chunks.sort((a, b) => a.d - b.d);
    const buildings = async () => {
      for (const { cx, cz } of chunks) {
        const chunk = await world.loadFarChunk(cx, cz);
        if (stale()) return;
        await ctx.scheduler.add(() => this._buildChunk(chunk, stale), { priority: 3, label: 'debugworld.far' });
      }
    };
    const release = ctx.stream.hold('debugworld.far');
    this.loading = Promise.all([overview(), buildings()]).catch((error) => {
      if (!stale()) ctx.debug.error('debugworld', error, 'far field');
    }).finally(release);
    return this.loading;
  }

  * _buildChunk(chunk, stale) {
    const { quality } = this.ctx.config;
    const low = quality === 'low';
    const w = new Writer();
    const tile = [];
    const due = pacer();
    for (let r = 0; r < chunk.tiles.length; r += 4) {
      const [ix, iz, start, count] = chunk.tiles.subarray(r, r + 4);
      for (let i = start; i < start + count && chunk.area[i] >= OUTLINE[quality]; i++) {     // sorted by area
        const xz = chunk.xz.subarray(2 * chunk.vertStart[i], 2 * chunk.vertStart[i + 1]);
        const c = this.palette[chunk.tone[i]];
        const before = w.vertexCount;
        farPrism(w, low ? boxOutline(xz) : xz, chunk.base[i] - SINK, chunk.top[i], shade(c.wall, 0.95), c.roof);
        for (let v = before; v < w.vertexCount; v++) tile.push(ix, iz);
        if (due()) {
          yield;
          if (stale()) return;
        }
      }
    }
    const geometry = w.geometry();
    if (!geometry) return;
    geometry.setAttribute('aTile', new BufferAttribute(Uint8Array.from(tile), 2));
    const mesh = new Mesh(geometry, this.buildingMaterial);
    mesh.name = `farBuildings.${chunk.cx}_${chunk.cz}`;
    this.buildings.add(mesh);
  }

  /** Followers of the camera: the sea plane, and the range limit of far buildings on Low. */
  preRender() {
    const { camera, config } = this.ctx;
    this.sea.position.set(Math.round(camera.position.x / 100) * 100, 0, Math.round(camera.position.z / 100) * 100);
    this.sea.updateMatrixWorld();
    const range = config.quality === 'low' ? LOW_RANGE : Infinity;
    for (const mesh of this.buildings.children) {
      const s = mesh.geometry.boundingSphere;
      mesh.visible = Math.hypot(s.center.x - camera.position.x, s.center.z - camera.position.z) - s.radius < range;
    }
  }

  _clear(group) {
    for (const mesh of group.children) mesh.geometry.dispose();
    group.clear();
  }

  dispose() {
    this.version++;
    this._clear(this.terrain);
    this._clear(this.buildings);
    this.sea.geometry.dispose();
    this.sea.material.dispose();
    this.groundMaterial.map.dispose();
    this.groundMaterial.dispose();
    this.buildingMaterial.dispose();
    this.ctx.gfx.untrack('debugworld.overview');
  }
}

/** Plane whose cells grow with distance: depth interpolated over one huge quad is metres off. */
function seaGeometry() {
  const lines = [...SEA_LINES.slice(1).reverse().map((v) => -v), ...SEA_LINES];
  const n = lines.length;
  const w = new Writer();
  for (const z of lines) for (const x of lines) w.vertex([x, 0, z], 0, 1, 0, [1, 1, 1]);
  for (let j = 0; j < n - 1; j++) {
    for (let i = 0; i < n - 1; i++) {
      const a = i + j * n;
      w.indices.push(a, a + n, a + 1, a + n, a + n + 1, a + 1);
    }
  }
  return w.geometry();
}

/** Geometry from the arrays of `writePatch`. */
export function patchGeometry(out) {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(out.position, 3));
  g.setAttribute('normal', new BufferAttribute(out.normal, 3));
  g.setAttribute('uv', new BufferAttribute(out.uv, 2));
  g.setIndex(new BufferAttribute(out.v > 65535 ? out.index : Uint16Array.from(out.index), 1));
  g.computeBoundingSphere();
  return g;
}

/** Corners of the minimum-area rectangle, counter-clockwise from above. */
export function boxOutline(xz) {
  const r = minAreaRect(xz);
  const out = [];
  for (const [a, b] of [[-1, -1], [-1, 1], [1, 1], [1, -1]]) {
    out.push(r.cx + a * r.hl * r.ux - b * r.hw * r.uz, r.cz + a * r.hl * r.uz + b * r.hw * r.ux);
  }
  return out;
}

/** Prism over an outline (counter-clockwise from above), without floor. */
export function farPrism(w, xz, base, top, wall, roof) {
  const n = xz.length / 2;
  for (let k = 0; k < n; k++) {
    const m = (k + 1) % n;
    const p = [xz[2 * k], xz[2 * k + 1]];
    const q = [xz[2 * m], xz[2 * m + 1]];
    w.poly([[p[0], base, p[1]], [q[0], base, q[1]], [q[0], top, q[1]], [p[0], top, p[1]]], wall);
  }
  const first = w.vertexCount;
  const ring = [];
  for (let k = 0; k < n; k++) {
    w.vertex([xz[2 * k], top, xz[2 * k + 1]], 0, 1, 0, roof);
    ring.push(new Vector2(xz[2 * k], xz[2 * k + 1]));
  }
  for (const [a, b, c] of trianglesUp([ring])) w.indices.push(first + a, first + b, first + c);
}
