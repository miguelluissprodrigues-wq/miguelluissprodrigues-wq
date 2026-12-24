/** Dents and loose bumpers: displacement fields over the vertices of one vehicle. Three-free. */
import { TAG } from './mesh.js';

/**
 * From which damage on the lamps of a corner are dead: the four corners fail one after the other between 0.35 and 0.95. The same
 * sum stands in `surfaces.js`; the numbers are small, so that every GPU agrees with JavaScript.
 * @param {number} seed 0…1, slot 21 of the instance data @param {boolean} right @param {boolean} rear
 */
export const lampFails = (seed, right, rear) => { const v = seed * 37 + ((right ? 1 : 0) + (rear ? 2 : 0)) * 0.618; return 0.35 + 0.6 * (v - Math.floor(v)); };

/** Deepest total displacement of a vertex, metres. */
export const MAX_DENT = 0.32;

const wobble = (x, y, z) => Math.sin(x * 9.1 + z * 5.3) * Math.sin(y * 11.7 - z * 7.9) * 0.5 + Math.sin(x * 21 + y * 17 + z * 19) * 0.25;

/** Radius of a dent of `amount` metres. */
export const dentRadius = (amount) => Math.min(0.28 + amount * 1.3, 0.75);

/**
 * Push the vertices around `p` along `d`. The displacement depends on the position only, so
 * vertices that coincide stay together: the skin never tears.
 * @param {Float32Array} position @param {Int16Array} normal ×4
 * @param {Float32Array} base undeformed positions
 * @param {Uint8Array} mat ×4 (material, lamp, move, seat): wheels and people are left alone
 * @param {{ x: number, y: number, z: number, dx: number, dy: number, dz: number, amount: number }} dent
 *   d a unit vector, amount in metres
 * @param {Float32Array} [extra] ×3: the third number of painted vertices becomes how hard the spot was hit, 0…1
 */
export function applyDent(position, normal, base, mat, dent, extra = null) {
  const { x, y, z, dx, dy, dz, amount } = dent;
  const R = dentRadius(amount);
  const field = (px, py, pz) => {
    const q = ((px - x) ** 2 + (py - y) ** 2 + (pz - z) ** 2) / (R * R);
    return q >= 1 ? 0 : amount * (1 - q) ** 2 * (1 + 0.45 * wobble(px, py, pz));
  };
  const e = 0.01;
  for (let i = 0, n = position.length / 3; i < n; i++) {
    if (mat[4 * i + 2] || mat[4 * i + 3]) continue;
    const j = 3 * i;
    const px = position[j]; const py = position[j + 1]; const pz = position[j + 2];
    if ((px - x) * (px - x) + (py - y) * (py - y) + (pz - z) * (pz - z) >= R * R) continue;
    const a = field(px, py, pz);
    if (a === 0) continue;
    if (extra && mat[4 * i] < 2) extra[j + 2] = Math.min(1, Math.max(extra[j + 2], (a / amount) * Math.min(0.35 + amount * 5, 1)));
    // Normal by the inverse transpose of I + d ⊗ ∇a.
    const gx = (field(px + e, py, pz) - a) / e; const gy = (field(px, py + e, pz) - a) / e; const gz = (field(px, py, pz + e) - a) / e;
    const k = 4 * i;
    const nx = normal[k]; const ny = normal[k + 1]; const nz = normal[k + 2];
    const f = (nx * dx + ny * dy + nz * dz) / Math.max(1 + gx * dx + gy * dy + gz * dz, 0.25);
    const mx = nx - gx * f; const my = ny - gy * f; const mz = nz - gz * f;
    const s = 32767 / (Math.hypot(mx, my, mz) || 1);
    normal[k] = mx * s; normal[k + 1] = my * s; normal[k + 2] = mz * s;
    let ox = px + dx * a - base[j]; let oy = py + dy * a - base[j + 1]; let oz = pz + dz * a - base[j + 2];
    const l = Math.hypot(ox, oy, oz);
    if (l > MAX_DENT) { ox *= MAX_DENT / l; oy *= MAX_DENT / l; oz *= MAX_DENT / l; }
    position[j] = base[j] + ox; position[j + 1] = Math.max(base[j + 1] + oy, Math.min(base[j + 1], 0.03)); position[j + 2] = base[j + 2] + oz;
  }
}

/**
 * Let a bumper hang from one side.
 * @param {number} tag `TAG.bumperF` or `TAG.bumperR` @param {number} side −1 or 1: the side that still holds
 * @param {number} drop 0..1
 */
export function hangBumper(position, tags, dims, tag, side, drop) {
  const angle = 0.17 * drop;
  const s = Math.sin(angle) * side; const c = Math.cos(angle);
  const px = side * dims.width * 0.46; const py = 0.5;
  const out = (tag === TAG.bumperF ? -1 : 1) * 0.05 * drop;
  for (let i = 0; i < tags.length; i++) {
    if (tags[i] !== tag) continue;
    const j = 3 * i;
    const x = position[j] - px; const y = position[j + 1] - py;
    const free = Math.abs(x) / dims.width;
    position[j] = px + x * c - y * s;
    position[j + 1] = Math.max(py + x * s + y * c, 0.03 + 0.2 * Math.max(position[j + 1] - 0.03, 0));
    position[j + 2] += out * free;
  }
}

/** Take a part away: all its points in one place inside the body. */
export function dropPart(position, tags, tag) {
  for (let i = 0; i < tags.length; i++) if (tags[i] === tag) { position[3 * i] = 0; position[3 * i + 1] = 0.5; position[3 * i + 2] = 0; }
}
