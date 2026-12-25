/**
 * Street furniture as seen from some distance, in one piece per quadrant: everything that neither moves nor changes is written into a
 * batch once, so that all of it takes one draw call and no work in a frame. The vertex shader leaves out what is so near that its finer model
 * is drawn (`PropMeshes`) and what is out of reach (`STAND` in materials.js). Three-free.
 */
import { MODELS, MODEL_NAMES, modelMesh } from './models.js';
import { P } from './modelwriter.js';

/** Does a model stay as it is? Signals change, boats float, the arms of power poles turn when the next tile comes in. */
export const still = (name) => !MODELS[name].lights && !MODELS[name].float && name !== 'powerPole';
export const STILL = MODEL_NAMES.filter(still);

const templates = new Map();
/** The far mesh of a model as flat arrays, kept. */
function template(name) {
  let t = templates.get(name);
  if (!t) {
    const w = modelMesh(name, 'far');
    const { nearTo, farTo, middle } = MODELS[name];
    templates.set(name, t = { n: w.p.length / 3, p: w.p, normal: w.n, uv: w.uv, c: w.c, k: w.k, i: w.i, middle, range: Math.round(nearTo) * 256 + Math.min(255, Math.round(farTo / 4)) });
  }
  return t;
}

const byte = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
const clampMm = (v) => Math.max(-32768, Math.min(32767, Math.round(v * 1000)));

/**
 * One thing into a `stand` writer (writer.js).
 * @param {import('./writer.js').Writer} w
 * @param {string} name model, one of `STILL`
 * @param {number} x @param {number} y @param {number} z its foot @param {number} heading
 * @param {{ seed: number, light: number, tint: number, hue: number[] }} o as `BlockBuilder.add`; `hue` linear
 */
export function stand(w, name, x, y, z, heading, { seed = 0, light = 0, tint = 0, hue = null } = {}) {
  const t = template(name);
  const s = Math.sin(heading);
  const c = Math.cos(heading);
  const [seed8, light8, tint8] = [byte(seed), byte(light), byte(tint)];
  const r = hue ? hue[0] ** (1 / 2.2) : 1;
  const g = hue ? hue[1] ** (1 / 2.2) : 1;
  const b = hue ? hue[2] ** (1 / 2.2) : 1;
  const first = w.n;
  while (first + t.n > w.capacity) w._grow();
  const position = w.data[0]; const normal = w.data[1]; const colour = w.data[2]; const prop = w.data[3]; const uv = w.data[4]; const foot = w.data[5];
  for (let v = 0, i = first; v < t.n; v++, i++) {
    const px = t.p[3 * v];
    const py = t.p[3 * v + 1];
    const pz = t.p[3 * v + 2];
    // Heading h: rotation about y by −h, as the instances.
    const dx = c * px - s * pz;
    const dz = s * px + c * pz;
    position[3 * i] = x + dx; position[3 * i + 1] = y + py; position[3 * i + 2] = z + dz;
    const nx = t.normal[3 * v];
    const nz = t.normal[3 * v + 2];
    const o = 4 * i;
    normal[o] = Math.round((c * nx - s * nz) * 127); normal[o + 1] = Math.round(t.normal[3 * v + 1] * 127); normal[o + 2] = Math.round((s * nx + c * nz) * 127);
    const code = t.k[4 * v];
    const dyed = hue !== null && code === P.HUE;
    colour[o] = dyed ? Math.min(255, Math.round(t.c[4 * v] * r)) : t.c[4 * v];
    colour[o + 1] = dyed ? Math.min(255, Math.round(t.c[4 * v + 1] * g)) : t.c[4 * v + 1];
    colour[o + 2] = dyed ? Math.min(255, Math.round(t.c[4 * v + 2] * b)) : t.c[4 * v + 2];
    colour[o + 3] = code;
    prop[o] = seed8; prop[o + 1] = 0; prop[o + 2] = light8; prop[o + 3] = tint8;
    uv[2 * i] = Math.round(t.uv[2 * v] * 65535); uv[2 * i + 1] = Math.round(t.uv[2 * v + 1] * 65535);
    foot[o] = clampMm(-dx); foot[o + 1] = clampMm(t.middle - py); foot[o + 2] = clampMm(-dz); foot[o + 3] = t.range;
  }
  w.n = first + t.n;
  const { i: index } = t;
  for (let k = 0; k < index.length; k += 3) w.indices.push(first + index[k], first + index[k + 1], first + index[k + 2]);
}
