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
  const [seed8, light8, tint8] = [seed, light, tint].map((v) => Math.max(0, Math.min(255, Math.round(v * 255))));
  const dye = hue && hue.map((v) => v ** (1 / 2.2));
  const first = w.n;
  for (let v = 0; v < t.n; v++) {
    const [px, py, pz] = [t.p[3 * v], t.p[3 * v + 1], t.p[3 * v + 2]];
    // Heading h: rotation about y by −h, as the instances.
    const dx = c * px - s * pz;
    const dz = s * px + c * pz;
    const i = w.n;
    if (i === w.capacity) w._grow();
    const [position, normal, colour, prop, uv, foot] = w.data;
    position[3 * i] = x + dx; position[3 * i + 1] = y + py; position[3 * i + 2] = z + dz;
    const [nx, nz] = [t.normal[3 * v], t.normal[3 * v + 2]];
    normal[4 * i] = Math.round((c * nx - s * nz) * 127); normal[4 * i + 1] = Math.round(t.normal[3 * v + 1] * 127); normal[4 * i + 2] = Math.round((s * nx + c * nz) * 127);
    const code = t.k[4 * v];
    for (let q = 0; q < 3; q++) colour[4 * i + q] = dye && code === P.HUE ? Math.min(255, Math.round(t.c[4 * v + q] * dye[q])) : t.c[4 * v + q];
    colour[4 * i + 3] = code;
    prop[4 * i] = seed8; prop[4 * i + 1] = 0; prop[4 * i + 2] = light8; prop[4 * i + 3] = tint8;
    uv[2 * i] = Math.round(t.uv[2 * v] * 65535); uv[2 * i + 1] = Math.round(t.uv[2 * v + 1] * 65535);
    foot[4 * i] = clampMm(-dx); foot[4 * i + 1] = clampMm(t.middle - py); foot[4 * i + 2] = clampMm(-dz); foot[4 * i + 3] = t.range;
    w.n++;
  }
  for (const i of t.i) w.indices.push(first + i);
}
