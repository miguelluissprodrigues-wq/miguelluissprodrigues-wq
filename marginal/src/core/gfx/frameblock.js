/**
 * What is the same for every object of a frame (camera, air, light, time) in one uniform block that all programs share, instead of
 * a call per value, program and frame: three sets some sixty of them each time the program changes.
 *
 * Nobody has to know. Shaders declare and use the names of `FIELDS` as plain uniforms; when a source is handed to WebGL its
 * declarations are taken out and the block is put in, with a macro per name that leads to the member. So three finds no uniform of
 * that name and sets none. A block that nobody binds is at binding point 0, where this one is: programs need no set-up.
 *
 * A name of `FIELDS` therefore means the same in every shader of the game: it is this value, whatever a material has under it.
 * `tests/unit/core.frameblock.test.mjs` and `tests/perf/gfx.frame.mjs --check` hold on to that.
 */
import { Vector3 } from 'three';
import { CASCADES } from './lightchunks.js';
import { checkMaterial, claimNames } from './sharednames.js';

/** Lamps of the pool there is room for, of each kind. */
export const LAMPS = 4;

/** Structs as three declares them, with their fields in its order. */
const STRUCTS = {
  SunLight: [['direction', 'vec3'], ['color', 'vec3']],
  SunLightShadow: [['shadowIntensity', 'float'], ['shadowBias', 'float'], ['shadowNormalBias', 'float'], ['shadowRadius', 'float'], ['shadowMapSize', 'vec2']],
  HemisphereLight: [['direction', 'vec3'], ['skyColor', 'vec3'], ['groundColor', 'vec3']],
  SpotLight: [['position', 'vec3'], ['direction', 'vec3'], ['color', 'vec3'], ['distance', 'float'], ['decay', 'float'], ['coneCos', 'float'], ['penumbraCos', 'float']],
  PointLight: [['position', 'vec3'], ['color', 'vec3'], ['distance', 'float'], ['decay', 'float']],
};

/** `[name in the shaders, type, length of an array]`. */
export const FIELDS = [
  // three's own: the camera, the air, the exposure
  ['projectionMatrix', 'mat4'], ['viewMatrix', 'mat4'], ['cameraPosition', 'vec3'], ['isOrthographic', 'bool'],
  ['fogColor', 'vec3'], ['fogDensity', 'float'], ['toneMappingExposure', 'float'],
  // `ctx.gfx.uniforms`
  ['uTime', 'float'], ['uNight', 'float'], ['uWetness', 'float'], ['uRain', 'float'], ['uSunIntensity', 'float'], ['uFogDensity', 'float'], ['uTileSize', 'float'],
  ['uSunDir', 'vec3'], ['uSunColor', 'vec3'], ['uMoonDir', 'vec3'], ['uKeyDir', 'vec3'], ['uKeyColor', 'vec3'], ['uFogColor', 'vec3'], ['uSkyColor', 'vec3'],
  ['uAmbientColor', 'vec3'], ['uCamPos', 'vec3'], ['uWind', 'vec2'], ['uWorldMin', 'vec2'],
  // haze.js, lightchunks.js
  ['uGfxHaze', 'vec4', 3], ['uGfxCloud', 'vec4', 2], ['uGfxPlain', 'float'],
  // three's lights, in the space of the camera
  ['ambientLightColor', 'vec3'],
  ['sunLights', 'SunLight', 1], ['hemisphereLights', 'HemisphereLight', 1], ['spotLights', 'SpotLight', LAMPS], ['pointLights', 'PointLight', LAMPS],
  ['sunLightShadows', 'SunLightShadow', 1], ['sunShadowMatrix', 'mat4', CASCADES], ['sunShadowCascade', 'vec4', CASCADES],
];

const BASE = { float: [4, 4], bool: [4, 4], vec2: [8, 8], vec3: [16, 12], vec4: [16, 16], mat4: [16, 64] };    // alignment, size in bytes
const up = (n, to) => Math.ceil(n / to) * to;

/** Alignment, size and offsets of a struct by the rules of `std140`. */
function structShape(fields) {
  let at = 0;
  const inner = {};
  for (const [name, type] of fields) {
    const [align, size] = BASE[type];
    at = up(at, align);
    inner[name] = at / 4;
    at += size;
  }
  return { align: 16, size: up(at, 16), inner };
}

/**
 * Where each field lies, in floats.
 * @returns {{ size: number, at: Record<string, { offset: number, stride: number, inner?: Record<string, number> }> }}
 */
export function std140(fields = FIELDS, structs = STRUCTS) {
  let end = 0;
  const at = {};
  for (const [name, type, count] of fields) {
    const s = structs[type] ? structShape(structs[type]) : { align: BASE[type][0], size: BASE[type][1] };
    const align = count ? up(s.align, 16) : s.align;
    const stride = count ? up(s.size, 16) : s.size;
    end = up(end, align);
    at[name] = { offset: end / 4, stride: stride / 4, inner: s.inner };
    end += stride * (count || 1);
  }
  return { size: up(end, 16) / 4, at };
}

const NAMES = new Set(FIELDS.map(([name]) => name));
const PREFIX = 'gfxF_';
const HEAD = [
  ...Object.entries(STRUCTS).map(([name, fields]) => `struct ${name} { ${fields.map(([f, type]) => `highp ${type} ${f};`).join(' ')} };`),
  'layout(std140) uniform GfxFrame {',
  ...FIELDS.map(([name, type, count]) => `  ${type === 'bool' ? 'highp int' : STRUCTS[type] ? type : 'highp ' + type} ${PREFIX}${name}${count ? `[${count}]` : ''};`),
  '};',
  ...FIELDS.map(([name, type]) => `#define ${name} ${type === 'bool' ? `(${PREFIX}${name} != 0)` : PREFIX + name}`),
  '',
].join('\n');

const DECLARED = /\buniform\s+(?:(?:highp|mediump|lowp)\s+)?(\w+)\s+([^;{}]+);/g;
const STRUCT = new RegExp(`\\bstruct\\s+(?:${Object.keys(STRUCTS).join('|')})\\s*\\{[^}]*\\}\\s*;`, 'g');

/**
 * A shader source with the shared values taken from the block. Sources that declare none of them come back as they are, and so do those
 * in the older language, which has no blocks (three's `RawShaderMaterial`, as in its `OutputPass`): they get their uniforms from three.
 */
export function shareFrame(source) {
  if (!source.startsWith('#version 300')) return source;
  let found = false;
  let text = source.replace(DECLARED, (all, type, names) => {
    const list = names.split(/,(?![^[]*\])/).map((n) => n.trim());
    const left = list.filter((n) => !NAMES.has(/^\w+/.exec(n)[0]));
    if (left.length === list.length) return all;
    found = true;
    return left.length ? `uniform ${type} ${left.join(', ')};` : '';
  });
  if (!found) return source;
  text = text.replace(STRUCT, '');
  // After the first row of precision statements, which leads every source that three makes. A material may have more of them further on.
  const row = /(?:^[ \t]*precision\s[^\n]*\n)+/m.exec(text);
  const at = row ? row.index + row[0].length : text.indexOf('\n') + 1;
  return text.slice(0, at) + HEAD + text.slice(at);
}

/** Buffers in turns: one that the GPU may still read is not written again for some frames. */
const RING = 24;
const v = new Vector3();

export class FrameBlock {
  /**
   * Before the first program is made.
   * @param {object} renderer
   * @param {{ uniforms: object, scene: object, fog: object, lights: import('./lights.js').Lights, haze: { value: Float32Array }, cloud: { value: Float32Array } }} from
   *   where the values are read, at every use
   */
  constructor(renderer, from) {
    this.renderer = renderer;
    this.from = from;
    claimNames(NAMES, { ...from.uniforms, uGfxHaze: from.haze, uGfxCloud: from.cloud });
    const { size, at } = std140();
    this.at = at;
    this.data = new Float32Array(size);
    this.ints = new Int32Array(this.data.buffer);
    /** Medium: light with fewer reads (`gfxFairShadow` and `gfxDfg` in lightchunks.js). */
    this.plain = false;
    /** Times the block was sent, for tests. */
    this.sent = 0;
    this._camera = null;
    this._scene = null;
    this._ring = [];
    this._next = 0;
    this._hook();
  }

  _hook() {
    const { renderer } = this;
    const gl = renderer.getContext();
    if (!gl.gfxShared) {
      const { shaderSource } = gl;
      gl.shaderSource = (shader, source) => shaderSource.call(gl, shader, shareFrame(source));
      gl.gfxShared = true;
    }
    const { render } = renderer;
    let depth = 0;
    renderer.render = (scene, camera) => {
      const outerScene = this._scene;
      const outer = this._camera;
      depth++;
      try {
        if (scene.isScene === true) this._scene = scene;   // full-screen passes have no light
        this.use(camera, scene.isScene === true);
        render.call(renderer, scene, camera);
      } finally {
        if (--depth > 0) {                                 // drawn in the middle of another drawing, which goes on
          this._scene = outerScene;
          this.use(outer);
        }
      }
    };
    // Every draw of the game comes by here, those of passes and of small scenes beside its own, too.
    const checked = new WeakSet();
    const direct = renderer.renderBufferDirect;
    renderer.renderBufferDirect = (camera, scene, geometry, material, object, group) => {
      // A batch that nothing has been put into yet: three would make a program for a mesh without corners, on the spot, and leave it to
      // whoever shares the material.
      if (object.isBatchedMesh === true && geometry.attributes.position === undefined) return;
      direct.call(renderer, camera, scene, geometry, material, object, group);
      if (checked.has(material)) return;
      checked.add(material);
      checkMaterial(material, renderer.properties.get(material).uniforms);
    };
  }

  /** The camera whose values are in use. */
  get camera() {
    return this._camera;
  }

  /** The context was lost and is back: the buffers went with it. */
  restore() {
    this._ring.length = 0;
    this._camera = null;
  }

  _make() {
    if (this._ring.length) return;
    const gl = this.renderer.getContext();
    for (let i = 0; i < RING; i++) {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.UNIFORM_BUFFER, b);
      gl.bufferData(gl.UNIFORM_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
      this._ring.push(b);
    }
  }

  /**
   * What is drawn from here on is seen by this camera.
   * @param {boolean} fresh also when it is the camera of the last call: something may have changed
   */
  use(camera, fresh = true) {
    if (!fresh && camera === this._camera) return;
    this._camera = camera;
    if (camera.parent === null && camera.matrixWorldAutoUpdate === true) camera.updateMatrixWorld();
    const { renderer } = this;
    // three does it at the first draw. A bare `Camera`, for a rendering in which nothing is seen, has no projection to work out.
    if (camera.reversedDepth !== true && camera.updateProjectionMatrix && renderer.state.buffers.depth.getReversed()) {
      camera._reversedDepth = true;
      camera.updateProjectionMatrix();
    }
    this._fill(camera);
    this._make();
    const gl = renderer.getContext();
    const buffer = this._ring[this._next];
    this._next = (this._next + 1) % RING;
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, buffer);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, this.data);
    this.sent++;
  }

  _fill(camera) {
    const { data, ints, at, renderer } = this;
    const { lights, haze, cloud, fog } = this.from;
    const u = this.from.uniforms;
    const inverse = camera.matrixWorldInverse;
    data.set(camera.projectionMatrix.elements, at.projectionMatrix.offset);
    data.set(inverse.elements, at.viewMatrix.offset);
    this._three('cameraPosition', v.setFromMatrixPosition(camera.matrixWorld));
    ints[at.isOrthographic.offset] = camera.isOrthographicCamera === true ? 1 : 0;
    this._colour(at.fogColor.offset, fog.color, 1);
    data[at.fogDensity.offset] = fog.density;
    data[at.toneMappingExposure.offset] = renderer.toneMappingExposure;
    data[at.uTime.offset] = u.uTime.value;
    data[at.uNight.offset] = u.uNight.value;
    data[at.uWetness.offset] = u.uWetness.value;
    data[at.uRain.offset] = u.uRain.value;
    data[at.uSunIntensity.offset] = u.uSunIntensity.value;
    data[at.uFogDensity.offset] = u.uFogDensity.value;
    data[at.uTileSize.offset] = u.uTileSize.value;
    this._three('uSunDir', u.uSunDir.value);
    this._three('uMoonDir', u.uMoonDir.value);
    this._three('uKeyDir', u.uKeyDir.value);
    this._three('uCamPos', u.uCamPos.value);
    this._colour(at.uSunColor.offset, u.uSunColor.value, 1);
    this._colour(at.uKeyColor.offset, u.uKeyColor.value, 1);
    this._colour(at.uFogColor.offset, u.uFogColor.value, 1);
    this._colour(at.uSkyColor.offset, u.uSkyColor.value, 1);
    this._colour(at.uAmbientColor.offset, u.uAmbientColor.value, 1);
    data[at.uWind.offset] = u.uWind.value.x;
    data[at.uWind.offset + 1] = u.uWind.value.y;
    data[at.uWorldMin.offset] = u.uWorldMin.value.x;
    data[at.uWorldMin.offset + 1] = u.uWorldMin.value.y;
    data.set(haze.value, at.uGfxHaze.offset);
    data.set(cloud.value, at.uGfxCloud.offset);
    data[at.uGfxPlain.offset] = this.plain ? 1 : 0;
    this._ambient(at.ambientLightColor.offset);
    this._lights(lights, inverse);
  }

  /** Light from all sides: the game has none of it, but a small scene of a system that paints a picture of its materials may. */
  _ambient(o) {
    const { data } = this;
    data[o] = data[o + 1] = data[o + 2] = 0;
    const scene = this._scene;
    if (!scene || scene === this.from.scene) return;
    for (const l of scene.children) {
      if (!l.isLight) continue;
      if (!l.isAmbientLight) throw new Error(`a scene beside the game's may have an AmbientLight, not a ${l.type}: its light comes from frameblock.js`);
      data[o] += l.color.r * l.intensity;
      data[o + 1] += l.color.g * l.intensity;
      data[o + 2] += l.color.b * l.intensity;
    }
  }

  _three(name, { x, y, z }) {
    const o = this.at[name].offset;
    this.data[o] = x;
    this.data[o + 1] = y;
    this.data[o + 2] = z;
  }

  _colour(o, { r, g, b }, k) {
    this.data[o] = r * k;
    this.data[o + 1] = g * k;
    this.data[o + 2] = b * k;
  }

  _vector(o, { x, y, z }) {
    this.data[o] = x;
    this.data[o + 1] = y;
    this.data[o + 2] = z;
  }

  /** The lights of `lights.js`, which lie in the scene without a turn or a shift of their parent. */
  _lights({ sun, hemi, pool }, view) {
    const { data, at } = this;
    const a = at.sunLights;
    this._vector(a.offset + a.inner.direction, v.copy(sun.position).transformDirection(view));
    this._colour(a.offset + a.inner.color, sun.color, sun.intensity);
    const h = at.hemisphereLights;
    this._vector(h.offset + h.inner.direction, v.copy(hemi.position).transformDirection(view));
    this._colour(h.offset + h.inner.skyColor, hemi.color, hemi.intensity);
    this._colour(h.offset + h.inner.groundColor, hemi.groundColor, hemi.intensity);

    const { offset: s0, stride: s1, inner: s } = at.spotLights;
    for (let i = 0; i < pool.spot.length; i++) {
      const l = pool.spot[i];
      const o = s0 + i * s1;
      this._colour(o + s.color, l.color, l.intensity);
      if (!l.intensity) continue;                      // the shader looks no further
      this._vector(o + s.position, v.copy(l.position).applyMatrix4(view));
      this._vector(o + s.direction, v.copy(l.position).sub(l.target.position).transformDirection(view));
      data[o + s.distance] = l.distance;
      data[o + s.decay] = l.decay;
      data[o + s.coneCos] = Math.cos(l.angle);
      data[o + s.penumbraCos] = Math.cos(l.angle * (1 - l.penumbra));
    }
    const { offset: p0, stride: p1, inner: p } = at.pointLights;
    for (let i = 0; i < pool.point.length; i++) {
      const l = pool.point[i];
      const o = p0 + i * p1;
      this._colour(o + p.color, l.color, l.intensity);
      if (!l.intensity) continue;
      this._vector(o + p.position, v.copy(l.position).applyMatrix4(view));
      data[o + p.distance] = l.distance;
      data[o + p.decay] = l.decay;
    }

    const { shadow } = sun;
    const { offset: w, inner: q } = at.sunLightShadows;
    data[w + q.shadowIntensity] = shadow.intensity;
    data[w + q.shadowBias] = shadow.bias;
    data[w + q.shadowNormalBias] = shadow.normalBias;
    data[w + q.shadowRadius] = shadow.radius;
    data[w + q.shadowMapSize] = shadow.mapSize.x * shadow.getFrameExtents().x;
    data[w + q.shadowMapSize + 1] = shadow.mapSize.y * shadow.getFrameExtents().y;
    for (let i = 0; i < CASCADES; i++) {
      data.set(shadow._matrices[i].elements, at.sunShadowMatrix.offset + i * at.sunShadowMatrix.stride);
      const c = shadow._cascadeData[i];
      const o = at.sunShadowCascade.offset + i * 4;
      data[o] = c.x;
      data[o + 1] = c.y;
      data[o + 2] = c.z;
      data[o + 3] = c.w;
    }
  }
}
