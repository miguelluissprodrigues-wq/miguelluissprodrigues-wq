/**
 * Cumulus painted into a slow panorama of the upper half of the sky.
 *
 * Marching clouds in every sky pixel of every frame allows only a few coarse slices. Here each texel is worked out once in a
 * while, in vertical strips, one strip a frame, and can afford a long march through solid noise with shadows towards the sun.
 * The dome reads the finished picture and slides it with the wind and the camera; the strips go into a second picture, and the
 * two change places when it is complete.
 *
 * A texel holds what does not change with the light of the hour, all of it times the opacity: share of sunlight, share of
 * skylight, opacity, and the height of what is seen, for the sliding.
 */
import {
  BufferAttribute, BufferGeometry, Data3DTexture, LinearFilter, Mesh, NoBlending, OrthographicCamera, RedFormat, RepeatWrapping,
  RGBAFormat, Scene, ShaderMaterial, UnsignedByteType, Vector2, Vector3, WebGLRenderTarget,
} from 'three';
import { hash32 } from '../core/hash.js';

/** Metres covered by the cover picture of `noise.js`; base and depth of the layer. */
export const CLOUD_TILE = 11000;
export const BASE = 950;
export const DEPTH = 780;
/** The panorama is painted again when wind and camera have moved it this far (m), or the sun has turned by this (rad). */
const SLIDE = 60;
const TURN = 0.02;
/** A camera that is this far from where the picture was painted has jumped (m): all is painted at once. */
const JUMP = 500;

/** Cover above which there is cloud, for a share of cumulus 0…1. */
export const coverFrom = (cumulus) => 1 - cumulus * 0.86;

export const SOLID = 48;

/** Tiling solid noise, `SOLID`³ bytes: round lumps in three sizes. A generator for `ctx.scheduler`. */
export function* buildSolidNoise(seed = 91) {
  const N = SOLID;
  const f = new Float32Array(N * N * N);
  const layer = function* layer(n, amplitude, s) {
    const at = new Float32Array(n * n * n * 3);
    for (let i = 0; i < at.length; i++) at[i] = hash32(s, i) / 4294967296;
    const cell = N / n;
    for (let z = 0; z < N; z++) {
      const gz = z / cell;
      const cz = Math.floor(gz);
      for (let y = 0; y < N; y++) {
        const gy = y / cell;
        const cy = Math.floor(gy);
        for (let x = 0; x < N; x++) {
          const gx = x / cell;
          const cx = Math.floor(gx);
          let best = 9;
          for (let c = -1; c <= 1; c++) {
            const iz = ((cz + c + n) % n) * n;
            for (let b = -1; b <= 1; b++) {
              const iy = (iz + ((cy + b + n) % n)) * n;
              for (let a = -1; a <= 1; a++) {
                const k = (iy + ((cx + a + n) % n)) * 3;
                const dx = cx + a + at[k] - gx;
                const dy = cy + b + at[k + 1] - gy;
                const dz = cz + c + at[k + 2] - gz;
                const d = dx * dx + dy * dy + dz * dz;
                if (d < best) best = d;
              }
            }
          }
          f[(z * N + y) * N + x] += amplitude * (1 - Math.min(Math.sqrt(best), 1));
        }
      }
      if (z % 2 === 1) yield;
    }
  };
  yield* layer(4, 0.56, seed);
  yield* layer(8, 0.29, seed + 1);
  yield* layer(16, 0.15, seed + 2);
  let low = Infinity;
  let high = -Infinity;
  for (const v of f) {
    if (v < low) low = v;
    if (v > high) high = v;
  }
  const out = new Uint8Array(f.length);
  for (let i = 0; i < f.length; i++) out[i] = Math.round((255 * (f[i] - low)) / (high - low));
  return out;
}

/**
 * Metres over which the crumbs that the dome adds repeat; a texel of the picture is three to four
 * pixels of a phone, and these fill in what lies between.
 * Their lumps are a quarter, an eighth and a sixteenth of it.
 */
export const CRUMBS = 260;

/** Shared by painter and dome: direction ↔ place in the picture; more rows near the horizon. */
export const PANORAMA_GLSL = `
vec2 panoramaAt(vec3 d) {
  return vec2(atan(d.z, d.x) * 0.15915494 + 0.5, sqrt(asin(clamp(d.y, 0.0, 1.0)) * 0.63661977));
}
vec3 panoramaRay(vec2 uv) {
  float a = (uv.x - 0.5) * 6.2831853; float e = uv.y * uv.y * 1.5707963;
  return vec3(cos(a) * cos(e), sin(e), sin(a) * cos(e));
}
`;

const PAINT = `
precision highp sampler3D;
uniform sampler2D uNoise;
uniform sampler3D uSolid;
uniform vec3 uToSun;
uniform vec2 uAt;
uniform float uFrom;
uniform int uSteps;
varying vec2 vUv;
${PANORAMA_GLSL}
const float BASE = ${BASE}.0; const float DEPTH = ${DEPTH}.0;
// Distance along a ray to a height, over the curved earth.
float shell(float up, float h) { return 2.0 * h / (up + sqrt(up * up + h * 0.0000028)); }

float density(vec3 p, bool fine) {
  float hn = (p.y - BASE) / DEPTH;
  if (hn < 0.0 || hn > 1.0) return 0.0;
  // The ground plan is bent differently at every height, and read without its finest lumps: standing straight up from it, they
  // would run down the flanks as grooves.
  float bend = textureLod(uSolid, p.yzx / 830.0, 0.0).r - 0.48;
  float n = textureLod(uNoise, (p.xz + vec2(260.0, -190.0) * bend) / ${CLOUD_TILE}.0, 1.6).r;
  // Heaps: the higher the cover, the taller; flat below, round above.
  float top = sqrt(clamp((n - uFrom) / 0.3, 0.0, 1.0));
  float body = min((top - hn) * 2.6, (n - uFrom) * 9.0) * smoothstep(0.0, 0.07, hn);
  if (body <= 0.0) return 0.0;
  // Lumps eat into it, more at the top; crumbs into its edge.
  float lump = textureLod(uSolid, p / vec3(1500.0, 1150.0, 1500.0), 0.0).r;
  body -= (1.0 - lump) * (0.7 + 1.1 * hn);
  if (body <= 0.0) return 0.0;
  if (fine) {
    float crumb = textureLod(uSolid, p.zxy / 420.0 + 0.31, 0.0).r * 0.6 + textureLod(uSolid, p / 137.0, 0.0).r * 0.4;
    body -= (1.0 - crumb) * 0.95 * (1.0 - clamp(body * 0.6, 0.0, 1.0));
  }
  return clamp(body * 2.4, 0.0, 1.0);
}

void main() {
  vec3 d = panoramaRay(vUv);
  float t0 = shell(d.y, BASE); float t1 = shell(d.y, BASE + DEPTH);
  float sun = 0.0; float sky = 0.0; float through = 1.0; float seen = 0.0;
  if (d.y > 0.01) {
    float gap = (t1 - t0) / float(uSteps);
    float fine = clamp(gap * 0.4, 12.0, 55.0);
    float t = t0 + gap * 0.5;
    // Long strides through clear air. Where a cloud begins, its surface is looked for, and short ones are counted from there:
    // strides at fixed heights would draw contour lines on it.
    int empty = 3;
    for (int i = 0; i < uSteps * 2; i++) {
      if (t > t1) break;
      vec3 p = vec3(uAt.x + d.x * t, BASE + DEPTH * (t - t0) / (t1 - t0), uAt.y + d.z * t);
      float dens = density(p, true);
      if (empty > 2) {
        if (dens <= 0.0) { t += gap; continue; }
        float lo = max(t - gap, t0); float hi = t;
        for (int k = 0; k < 5; k++) {
          float m = 0.5 * (lo + hi);
          if (density(vec3(uAt.x + d.x * m, BASE + DEPTH * (m - t0) / (t1 - t0), uAt.y + d.z * m), true) > 0.0) hi = m; else lo = m;
        }
        t = hi + fine * 0.5;
        empty = 0;
        continue;
      }
      t += fine;
      if (dens <= 0.0) { empty++; continue; }
      empty = 0;
      float hn = (p.y - BASE) / DEPTH;
      // What lies between here and the sun.
      float way = 0.0; float reach = 28.0; float s = 0.0;
      for (int k = 0; k < SUN_STEPS; k++) {
        s += reach;
        way += density(p + uToSun * s, k < 2) * reach;
        reach *= 2.1;
      }
      float a = 1.0 - exp(-dens * fine * 0.02);
      // Light that has been scattered many times comes through where the straight beam does not.
      float beam = 0.72 * exp(-way * 0.013) + 0.28 * exp(-way * 0.0028);
      sun += through * a * beam * (0.62 + 0.38 * hn);
      sky += through * a * mix(0.5, 1.1, hn) * (1.0 - 0.35 * dens);
      seen += through * a * hn;
      through *= 1.0 - a;
      if (through < 0.015) break;
    }
  }
  float opaque = 1.0 - through;
  gl_FragColor = vec4(sun, sky / 1.1, opaque, seen);
}`;

export class CloudPanorama {
  /**
   * @param {import('three').WebGLRenderer} renderer @param {import('three').Texture} noise cover in red
   * @param {Uint8Array} solid from `buildSolidNoise`
   */
  constructor(renderer, noise, solid) {
    this.renderer = renderer;
    this._solid = new Data3DTexture(solid, SOLID, SOLID, SOLID);
    Object.assign(this._solid, {
      format: RedFormat, type: UnsignedByteType, minFilter: LinearFilter, magFilter: LinearFilter, wrapS: RepeatWrapping,
      wrapT: RepeatWrapping, wrapR: RepeatWrapping, unpackAlignment: 1, needsUpdate: true,
    });
    const u = (value) => ({ value });
    this._uniforms = { uNoise: u(noise), uSolid: u(this._solid), uToSun: u(new Vector3(0, 1, 0)), uAt: u(new Vector2()), uFrom: u(1), uSteps: u(32) };
    this._material = new ShaderMaterial({
      uniforms: this._uniforms, defines: { SUN_STEPS: 4 }, blending: NoBlending, depthTest: false, depthWrite: false, fog: false, toneMapped: false,
      vertexShader: 'varying vec2 vUv;\nvoid main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: PAINT,
    });
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const quad = new Mesh(g, this._material);
    quad.frustumCulled = false;
    this._geometry = g;
    this._scene = new Scene();
    this._scene.add(quad);
    this._camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this._targets = [null, null];
    this._strip = -1;
    this._strips = 64;
    this._width = 0;
    this._height = 0;
    /** Uniforms for whoever draws the picture: the texture, and the place it was painted for. */
    this.uniforms = { uPanorama: u(null), uPanoramaAt: u(new Vector2()), uSolid: this._uniforms.uSolid };
    this._shown = { at: this.uniforms.uPanoramaAt.value, sun: new Vector3(), from: 9 };
    this._next = { at: this._uniforms.uAt.value, sun: new Vector3(), from: 9 };
  }

  /**
   * The picture in use stays until one of the new size is painted.
   * @param {{ size: number[], steps: number, strips: number }} o width and height of the picture; strides through the layer; in how
   *   many frames it is painted
   */
  configure({ size, steps, strips }) {
    [this._width, this._height] = size;
    this._strips = strips;
    this._uniforms.uSteps.value = steps;
    this._strip = -1;
  }

  _target(i) {
    const old = this._targets[i];
    if (old && old.width === this._width) return old;
    if (old) old.dispose();
    const t = new WebGLRenderTarget(this._width, this._height, { format: RGBAFormat, type: UnsignedByteType, minFilter: LinearFilter, magFilter: LinearFilter, wrapS: RepeatWrapping, depthBuffer: false });
    t.texture.name = 'environment.clouds';
    t.scissorTest = true;
    this._targets[i] = t;
    return t;
  }

  /** Make both pictures and the painter's program ready, by painting an empty strip: under the first clouds would be too late. */
  warm() {
    this._target(0);
    const target = this._target(1);
    target.scissor.set(0, 0, 1, this._height);
    this._uniforms.uFrom.value = 2;
    this._draw(target);
  }

  _draw(target) {
    const { renderer } = this;
    const before = renderer.getRenderTarget();
    const { autoClear } = renderer;
    renderer.autoClear = false;
    renderer.setRenderTarget(target);
    renderer.render(this._scene, this._camera);
    renderer.setRenderTarget(before);
    renderer.autoClear = autoClear;
  }

  /** Bytes of both pictures and the solid noise. */
  get bytes() {
    return this._width * this._height * 8 + SOLID ** 3;
  }

  /** Whether the shown picture is one of the present cover. */
  get ready() {
    return this._shown.from < 1.01;
  }

  /**
   * Keep the picture up to date: one strip at most, or all of it at once. Until the first is complete there is none to show:
   * `ready`.
   * @param {number} x place of the camera among the clouds: camera plus drift, metres @param {number} z
   * @param {Vector3} toSun @param {number} cumulus 0…1 @param {boolean} [now] paint all of it in this call
   */
  update(x, z, toSun, cumulus, now = false) {
    if (cumulus <= 0.004) {
      this._strip = -1;
      this._shown.from = 9;
      return;
    }
    const from = coverFrom(cumulus);
    const shown = this._shown;
    const far = Math.hypot(shown.at.x - x, shown.at.y - z);
    if (this.ready && far > JUMP) now = true;
    if (this._strip < 0) {
      if (!now && this.ready && this._targets[0].width === this._width && far < SLIDE && shown.sun.distanceTo(toSun) < TURN && Math.abs(shown.from - from) < 0.004) return;
      this._begin(x, z, toSun, from);
    } else if (now) {
      this._begin(x, z, toSun, from);
    }
    if (now) this._paint(0, this._strips);
    else this._paint(this._strip, 1);
  }

  _begin(x, z, toSun, from) {
    const next = this._next;
    next.at.set(x, z);
    next.sun.copy(toSun);
    next.from = from;
    const light = this._uniforms.uToSun.value.copy(toSun);
    if (light.y < 0.05) light.setY(0.05).normalize();
    this._uniforms.uFrom.value = from;
    this._strip = 0;
  }

  _paint(first, count) {
    const target = this._target(1);
    const w = target.width / this._strips;
    target.scissor.set(first * w, 0, count * w, target.height);
    this._draw(target);
    this._strip = first + count;
    if (this._strip < this._strips) return;
    this._strip = -1;
    this._targets.reverse();
    const { _shown: shown, _next: next } = this;
    this.uniforms.uPanorama.value = this._targets[0].texture;
    shown.at.copy(next.at);
    shown.sun.copy(next.sun);
    shown.from = next.from;
  }

  dispose() {
    for (const t of this._targets) if (t) t.dispose();
    this._solid.dispose();
    this._geometry.dispose();
    this._material.dispose();
  }
}
