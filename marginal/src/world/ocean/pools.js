/** Pools and fresh water of the LOD0 quadrants: two batched meshes, the basins and the water in them. */
import {
  BatchedMesh, BufferAttribute, BufferGeometry, Group, Matrix4, ShaderMaterial,
} from 'three';
import { cullPieces, stay } from '../buildings/culling.js';
import { buildBasins } from './basins.js';
import { RIPPLE_RANGE } from './textures.js';
import { lightGlsl } from './seashader.js';

const IDENTITY = new Matrix4();
const START = { quads: 32, vertices: 8192, indices: 16384 };              // grows when needed

export class Pools {
  constructor(ctx, seaUniforms) {
    this.ctx = ctx;
    this.group = new Group();
    this.group.name = 'ocean.pools';
    this.quads = new Map();                         // 'ix_iz.q' → { basin, water, count }
    const { gfx } = ctx;
    const u = seaUniforms;
    const shared = { uFoam: u.uFoam, uRipple: u.uRipple, uTime: u.uTime };
    this.basinMaterial = gfx.registerMaterial(gfx.extendMaterial(gfx.litMaterial({ color: 0xffffff, roughness: 0.55 }), {
      key: 'ocean.basin',
      uniforms: { ...shared, uCaustic: u.uCaustic },
      vertexHead: 'attribute float kind; varying float vKind; varying vec2 vTile; varying vec3 vFace;',
      vertexTransform: 'vKind = kind; vTile = uv; vFace = normal;',
      fragmentHead: `
uniform sampler2D uFoam; uniform sampler2D uRipple; uniform float uTime; uniform float uCaustic;
varying float vKind; varying vec2 vTile; varying vec3 vFace;`,
      fragmentColor: `
  {
    vec2 px = max(fwidth(vTile), 1e-4);
    float caustic = texture2D(uFoam, vTile * 0.21 + uTime * vec2(0.013, 0.009)).r * texture2D(uFoam, vTile.yx * 0.17 - uTime * vec2(0.011, 0.015)).r;
    vec3 base;
    if (vKind > 3.5) {
      // Bare earth or sand along a bank, with a frayed edge towards the grass.
      vec2 grain = vec2(texture2D(uFoam, vTile * 0.31).g, texture2D(uFoam, vTile * 1.9).b);
      if (vTile.y > 0.24 + 0.36 * dot(grain, vec2(0.45, 0.55))) discard;
      base = mix(vec3(0.085, 0.072, 0.040), vec3(0.17, 0.15, 0.085), grain.x);
      base = mix(base, vec3(0.31, 0.25, 0.15) * (0.8 + 0.4 * grain.x), clamp(vKind - 4.0, 0.0, 1.0));
      base *= mix(0.72, 1.25, grain.y) * mix(0.75, 1.0, smoothstep(0.0, 0.16, vTile.y));      // damp at the water
      #ifdef STANDARD
        roughnessFactor = 0.95;
      #endif
    } else if (vKind > 2.5) {
      // Masonry of a terrace: courses of limestone blocks, 0.7 x 0.3 m.
      vec2 at = vTile / vec2(0.70, 0.30);
      at.x += 0.5 * mod(floor(at.y), 2.0);
      vec2 gap = (0.5 - abs(fract(at) - 0.5)) * vec2(0.70, 0.30);
      vec2 line = smoothstep(0.014 + px, vec2(0.006), gap) * smoothstep(0.16, 0.04, px);
      float shade = fract(sin(dot(floor(at), vec2(12.99, 78.23))) * 43758.5) - 0.5;
      base = vec3(0.68, 0.63, 0.53) * (0.78 + 0.44 * texture2D(uFoam, vTile * 0.23).g) * (1.0 + 0.22 * shade * smoothstep(0.3, 0.1, px.x));
      base *= 1.0 - 0.30 * max(line.x, line.y);
    } else if (vKind > 1.5) {
      // Rim: pale limestone slabs, 0.6 m long.
      float joint = smoothstep(0.012 + px.x, 0.0, abs(fract(vTile.x / 0.6) - 0.5) * 0.6) * smoothstep(0.12, 0.03, px.x);
      base = vec3(0.70, 0.66, 0.57) * (0.9 + 0.2 * texture2D(uFoam, vTile * 0.4).g) * (1.0 - 0.35 * joint);
    } else if (vKind > 0.5) {
      // Glazed tiles, 0.25 m, paler joints; a darker course at the waterline of the walls.
      vec2 cell = abs(fract(vTile * 4.0) - 0.5) * 0.25;
      vec2 line = smoothstep(0.118 - px, 0.122 + px * 0.5, cell) * smoothstep(0.16, 0.05, max(px.x, px.y));
      float shade = fract(sin(dot(floor(vTile * 4.0), vec2(12.99, 78.23))) * 43758.5) - 0.5;
      base = vec3(0.34, 0.68, 0.77) * (1.0 + 0.10 * shade * smoothstep(0.2, 0.06, px.x));
      base = mix(base, vec3(0.80, 0.88, 0.88), max(line.x, line.y) * 0.7);
    } else {
      // Mud and gravel, or wet sand on a beach.
      base = mix(vec3(0.13, 0.13, 0.08), vec3(0.24, 0.22, 0.14), texture2D(uFoam, vTile * 0.13).g);
      base = mix(base, vec3(0.44, 0.36, 0.24) * (0.85 + 0.3 * texture2D(uFoam, vTile * 0.3).g), clamp(-vKind, 0.0, 1.0));
    }
    if (vKind < 1.5) base *= 0.80 + 1.1 * caustic * uCaustic * (0.35 + 0.65 * vFace.y);
    diffuseColor.rgb = base;
  }`,
    }));
    this.waterMaterial = new ShaderMaterial({
      name: 'ocean.pool',
      uniforms: {
        ...shared, uKeyDir: u.uKeyDir, uKeyColor: u.uKeyColor, uSkyTint: u.uSkyTint, uEnvMap: u.uEnvMap,
        uCamPos: u.uCamPos, uFogColor: u.uFogColor, uFogDensity: u.uFogDensity,
      },
      transparent: true,
      vertexShader: `
attribute float kind;
varying vec3 vWorld;
varying float vPool;
#include <batching_pars_vertex>
void main() {
  #include <batching_vertex>
  vec4 world = modelMatrix * batchingMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vPool = kind;
  gl_Position = projectionMatrix * viewMatrix * world;
}`,
      fragmentShader: `${gfx.glsl.fogPars}
uniform sampler2D uRipple; uniform float uTime;
varying vec3 vWorld;
varying float vPool;
${lightGlsl}
void main() {
  vec3 view = uCamPos - vWorld;
  float dist = length(view);
  view /= dist;
  vec2 p = vWorld.xz;
  vec3 a = texture2D(uRipple, p / 9.0 + uTime * vec2(0.021, 0.013)).rgb;
  vec3 b = texture2D(uRipple, p.yx / 6.1 - uTime * vec2(0.017, 0.026)).rgb;
  vec2 s = (a.rg + vec2(b.g, b.r) - 1.0) * ${(0.05 * RIPPLE_RANGE).toFixed(3)};
  vec3 n = normalize(vec3(-s.x, 1.0, -s.y));
  float ndv = clamp(dot(n, view), 0.02, 1.0);
  float fresnel = waterFresnel(ndv, 0.03);
  vec3 light = (uKeyColor * max(uKeyDir.y, 0.0) + waterAmbient() * 3.14159) * 0.31831;
  // The basin is seen through the surface; the water adds its tint, more at a flat angle.
  float tint = mix(0.62, 0.40, vPool) + 0.25 * (1.0 - ndv);
  vec3 body = mix(vec3(0.030, 0.050, 0.028), vec3(0.035, 0.40, 0.50), vPool) * light;
  float film = 1.0 - (1.0 - tint) * (1.0 - fresnel);
  vec3 color = (body * tint * (1.0 - fresnel) + waterSky(reflect(-view, n), 0.03) * fresnel) / film;
  vec3 worldPos = vWorld;
  color += waterGlint(n, view, 0.0022);
  ${gfx.glsl.fog}
  gl_FragColor = vec4(color, film);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
    });
    this.basins = this._batch('basins', this.basinMaterial, gfx.layers.TERRAIN);
    this.basins.receiveShadow = true;
    this.water = this._batch('water', this.waterMaterial, gfx.layers.WATER);
    ctx.scene.add(this.group);
    stay(this.group);
  }

  _batch(name, material, order) {
    const batch = new BatchedMesh(START.quads, START.vertices, START.indices, material);
    batch.name = 'ocean.' + name;
    batch.sortObjects = false;
    batch.perObjectFrustumCulled = true;
    batch.frustumCulled = false;
    batch.renderOrder = order;
    batch.visible = false;
    batch.userData.culled = cullPieces(batch);
    this.group.add(batch);
    return batch;
  }

  /** `quad:lod` of a quadrant. */
  lod(tile, q, lod) {
    if (lod === 1) {
      this._drop(tile.key + '.' + q);
      return;
    }
    const { surf } = tile.data;
    const { pool, water } = this.ctx.world.ids.surface;
    let any = false;
    for (let i = 0; i < surf.count && !any; i++) any = surf.cls[i] === pool || surf.cls[i] === water;
    if (any) this.ctx.scheduler.add(() => this._build(tile, q), { priority: 1, tile, q, label: 'ocean.pools' });
  }

  /** Once a frame. */
  settle(camera) {
    this.basins.visible = this.basins.instanceCount > 0 && this.basins.userData.culled.inView(camera);
    this.water.visible = this.water.instanceCount > 0 && this.water.userData.culled.inView(camera);
  }

  exit(tile) {
    for (let q = 0; q < 4; q++) this._drop(tile.key + '.' + q);
  }

  * _build(tile, q) {
    const { world, stream } = this.ctx;
    const made = yield* buildBasins(tile.data.surf, stream.quadRect(tile, q), world);
    if (!made.count) return;
    yield;
    const key = tile.key + '.' + q;
    this._drop(key);
    this.quads.set(key, {
      basin: this._add(this.basins, made.basin), water: this._add(this.water, made.water), count: made.count,
    });
  }

  _add(batch, arrays) {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(arrays.position, 3));
    g.setAttribute('normal', new BufferAttribute(arrays.normal, 3));
    g.setAttribute('uv', new BufferAttribute(arrays.uv, 2));
    g.setAttribute('kind', new BufferAttribute(arrays.kind, 1));
    g.setIndex(new BufferAttribute(arrays.index, 1));
    const vertices = arrays.kind.length;
    const indices = arrays.index.length;
    if (batch.unusedVertexCount < vertices || batch.unusedIndexCount < indices) batch.optimize();
    if (batch.unusedVertexCount < vertices || batch.unusedIndexCount < indices) {
      const { position } = batch.geometry.attributes;
      const haveV = position ? position.count : START.vertices;
      const haveI = position ? batch.geometry.index.count : START.indices;
      batch.setGeometrySize(Math.max(2 * haveV, haveV + vertices), Math.max(2 * haveI, haveI + indices));
    }
    if (batch.instanceCount >= batch.maxInstanceCount) batch.setInstanceCount(batch.maxInstanceCount * 2);
    const geometry = batch.addGeometry(g);
    const instance = batch.addInstance(geometry);
    batch.setMatrixAt(instance, IDENTITY);
    batch.visible = true;
    return { geometry, instance };
  }

  _drop(key) {
    const quad = this.quads.get(key);
    if (!quad) return;
    this.quads.delete(key);
    for (const [batch, id] of [[this.basins, quad.basin], [this.water, quad.water]]) {
      batch.deleteInstance(id.instance);
      batch.deleteGeometry(id.geometry);
      batch.visible = batch.instanceCount > 0;
    }
  }

  /** Quadrants with water and polygons in them. */
  count() {
    let polygons = 0;
    for (const q of this.quads.values()) polygons += q.count;
    return { quads: this.quads.size, polygons };
  }

  dispose() {
    this.quads.clear();
    this.ctx.scene.remove(this.group);
    for (const batch of [this.basins, this.water]) batch.dispose();
    this.basinMaterial.dispose();
    this.waterMaterial.dispose();
  }
}
