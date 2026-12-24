/**
 * Skeleton of the characters: bone list, proportions, forward kinematics, two-bone IK and the small
 * quaternion helpers they need. Three-free. Frame: +Y up, facing −Z, right = +X, metres; the origin
 * is on the ground between the feet, the pelvis (`hips`) stands at `hipHeight`.
 *
 * Local rotations are relative to a person standing straight with hanging arms, palms to the
 * thighs: a positive turn about X swings a limb forward and leans the trunk back. The bind pose, in
 * which the meshes are built, has the arms raised sideways by `BIND_ARM`.
 *
 * Quaternions live in flat arrays `[x, y, z, w]`, four numbers per bone.
 */

/** Bone name → parent, offset from the parent in the 1.75 m reference body. */
const TABLE = [
  ['hips', null, 0, 0.95, 0],
  ['spine', 'hips', 0, 0.11, 0.012],
  ['chest', 'spine', 0, 0.16, 0.006],
  ['neck', 'chest', 0, 0.25, 0.012],
  ['head', 'neck', 0, 0.09, -0.018],
  ['clavL', 'chest', -0.03, 0.183, 0.004],
  ['clavR', 'chest', 0.03, 0.183, 0.004],
  ['armL', 'clavL', -0.137, 0, 0.01],
  ['armR', 'clavR', 0.137, 0, 0.01],
  ['foreL', 'armL', 0, -0.275, 0],
  ['foreR', 'armR', 0, -0.275, 0],
  ['handL', 'foreL', 0, -0.245, 0],
  ['handR', 'foreR', 0, -0.245, 0],
  ['fingL', 'handL', 0, -0.092, 0],
  ['fingR', 'handR', 0, -0.092, 0],
  ['thighL', 'hips', -0.09, -0.035, 0],
  ['thighR', 'hips', 0.09, -0.035, 0],
  ['shinL', 'thighL', 0, -0.425, 0],
  ['shinR', 'thighR', 0, -0.425, 0],
  ['footL', 'shinL', 0, -0.41, 0],
  ['footR', 'shinR', 0, -0.41, 0],
  ['toeL', 'footL', 0, -0.055, -0.135],
  ['toeR', 'footR', 0, -0.055, -0.135],
  ['eyes', 'head', 0, 0.075, -0.07],
  ['lids', 'head', 0, 0.075, -0.07],
  ['jaw', 'head', 0, 0.02, -0.05],
  ['prop', null, 0, 0, 0],                 // something carried along that touches the ground
  // Helpers: never animated by a clip, the animator derives them last (`_helpers`). The first eight take half of the turn
  // of a joint, so that the skin over it keeps its volume; the others are the outer finger joints and the thumb.
  ['shldL', 'clavL', -0.137, 0, 0.01],
  ['shldR', 'clavR', 0.137, 0, 0.01],
  ['elbowL', 'armL', 0, -0.275, 0],
  ['elbowR', 'armR', 0, -0.275, 0],
  ['hipL', 'hips', -0.09, -0.035, 0],
  ['hipR', 'hips', 0.09, -0.035, 0],
  ['kneeL', 'thighL', 0, -0.425, 0],
  ['kneeR', 'thighR', 0, -0.425, 0],
  ['tipL', 'fingL', 0, -0.044, 0],
  ['tipR', 'fingR', 0, -0.044, 0],
  ['thumbL', 'handL', 0, -0.03, -0.024],
  ['thumbR', 'handR', 0, -0.03, -0.024],
];

/** Bone names in index order. */
export const BONES = TABLE.map((r) => r[0]);
export const BONE_COUNT = BONES.length;
/** Bone name → index. */
export const B = Object.freeze(Object.fromEntries(BONES.map((n, i) => [n, i])));
/** Parent index per bone, −1 for roots; parents always come first. */
export const PARENT = Int8Array.from(TABLE, (r) => (r[1] ? B[r[1]] : -1));

/** Sideways angle of the arms in the bind pose. */
export const BIND_ARM = 0.5;
export const ANKLE = 0.08;                 // ankle above the sole, reference body
export const BALL = [0, -0.08, -0.135];    // ball of the foot from the ankle
export const HEEL = [0, -0.08, 0.055];

const LEG = new Set(['thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR', 'toeL', 'toeR', 'hipL', 'hipR', 'kneeL', 'kneeR'].map((n) => B[n]));
const HEAD = new Set(['eyes', 'lids', 'jaw'].map((n) => B[n]));
const ARM = new Set(['armL', 'armR', 'foreL', 'foreR', 'handL', 'handR', 'fingL', 'fingR', 'elbowL', 'elbowR', 'tipL', 'tipR', 'thumbL', 'thumbR'].map((n) => B[n]));
const HEAD_TOP = 0.19;                     // crown above the head joint
const HEAD_JOINT = 1.56;                   // head joint above the ground
const HIP = 0.95;

/** Shape of the reference body. */
export const REFERENCE = Object.freeze({ height: 1.75, legs: 1, shoulders: 1, hips: 1, head: 1 });

/**
 * Bone offsets for a person. Everything scales with the height except the head, which stays
 * nearer to one size, so short people have the larger head in proportion.
 * @param {{ height: number, legs?: number, shoulders?: number, hips?: number, head?: number }} shape
 *   `legs`, `shoulders`, `hips`, `head` are factors around 1
 * @returns {{ offset: Float32Array, bindP: Float32Array, bindQ: Float32Array, scale: Float32Array,
 *   height: number, legScale: number, headScale: number, bodyScale: number, hipHeight: number }}
 */
export function buildSkeleton({ height, legs = 1, shoulders = 1, hips = 1, head = 1 }) {
  const headScale = Math.pow(height / 1.75, 0.5) * head;
  const k = (height - HEAD_TOP * headScale) / HEAD_JOINT;
  const legScale = k * legs;
  const torso = (k * HEAD_JOINT - legScale * HIP) / (HEAD_JOINT - HIP);
  const offset = new Float32Array(BONE_COUNT * 3);
  const scale = new Float32Array(BONE_COUNT);
  TABLE.forEach(([name, , x, y, z], i) => {
    const s = LEG.has(i) || i === 0 ? legScale : HEAD.has(i) || name === 'head' ? headScale : ARM.has(i) ? k : torso;
    scale[i] = s;
    let sx = s; let o = s;
    if (name.startsWith('clav') || name === 'armL' || name === 'armR' || name.startsWith('shld')) { sx = k * shoulders; o = torso; }
    if (name.startsWith('thigh') || name === 'hipL' || name === 'hipR') sx = k * hips;
    if (name === 'head') o = torso;
    offset[i * 3] = x * sx; offset[i * 3 + 1] = y * o; offset[i * 3 + 2] = z * o;
  });
  scale[B.prop] = 1;
  const skel = {
    offset, scale, height, legScale, headScale, bodyScale: torso, armScale: k, hipHeight: HIP * legScale,
    bindP: new Float32Array(BONE_COUNT * 3), bindQ: new Float32Array(BONE_COUNT * 4),
  };
  const local = identityPose();
  setAxis(local, B.armL * 4, 2, -BIND_ARM);
  setAxis(local, B.armR * 4, 2, BIND_ARM);
  forward(skel, local, 0, skel.hipHeight, 0, skel.bindP, skel.bindQ);
  return skel;
}

/** Pose with every bone at rest. */
export function identityPose() {
  const q = new Float32Array(BONE_COUNT * 4);
  for (let i = 0; i < BONE_COUNT; i++) q[i * 4 + 3] = 1;
  return q;
}

/**
 * Forward kinematics: local rotations to positions and rotations in the character's frame.
 * @param {object} skel from `buildSkeleton`
 * @param {Float32Array} q local rotations
 * @param {number} hx, hy, hz position of the hips
 * @param {Float32Array} P out positions @param {Float32Array} Q out rotations
 */
export function forward(skel, q, hx, hy, hz, P, Q) {
  const off = skel.offset;
  P[0] = hx; P[1] = hy; P[2] = hz;
  Q[0] = q[0]; Q[1] = q[1]; Q[2] = q[2]; Q[3] = q[3];
  for (let i = 1; i < BONE_COUNT; i++) {
    const p = PARENT[i];
    if (p < 0) {                                              // `prop`: filled in by the animator
      P[i * 3] = P[i * 3 + 1] = P[i * 3 + 2] = 0;
      Q[i * 4] = Q[i * 4 + 1] = Q[i * 4 + 2] = 0; Q[i * 4 + 3] = 1;
      continue;
    }
    joint(off, q, P, Q, i, p);
  }
}

/** One bone of `forward`, from its parent. */
export function joint(off, q, P, Q, i, p) {
  const a = p * 4; const o = i * 3; const c = i * 4;
  const ax = Q[a]; const ay = Q[a + 1]; const az = Q[a + 2]; const aw = Q[a + 3];
  const x = off[o]; const y = off[o + 1]; const z = off[o + 2];
  const tx = 2 * (ay * z - az * y); const ty = 2 * (az * x - ax * z); const tz = 2 * (ax * y - ay * x);
  P[o] = P[p * 3] + x + aw * tx + ay * tz - az * ty;
  P[o + 1] = P[p * 3 + 1] + y + aw * ty + az * tx - ax * tz;
  P[o + 2] = P[p * 3 + 2] + z + aw * tz + ax * ty - ay * tx;
  const bx = q[c]; const by = q[c + 1]; const bz = q[c + 2]; const bw = q[c + 3];
  Q[c] = aw * bx + ax * bw + ay * bz - az * by;
  Q[c + 1] = aw * by - ax * bz + ay * bw + az * bx;
  Q[c + 2] = aw * bz + ax * by - ay * bx + az * bw;
  Q[c + 3] = aw * bw - ax * bx - ay * by - az * bz;
}

// --- quaternions in flat arrays ------------------------------------------------------------

/** out[o] = a[i] · b[j]; out may be a or b. */
export function mul(a, i, b, j, out, o) {
  const ax = a[i]; const ay = a[i + 1]; const az = a[i + 2]; const aw = a[i + 3];
  const bx = b[j]; const by = b[j + 1]; const bz = b[j + 2]; const bw = b[j + 3];
  out[o] = aw * bx + ax * bw + ay * bz - az * by;
  out[o + 1] = aw * by - ax * bz + ay * bw + az * bx;
  out[o + 2] = aw * bz + ax * by - ay * bx + az * bw;
  out[o + 3] = aw * bw - ax * bx - ay * by - az * bz;
}

/** out[o] = conjugate(a[i]) · b[j]. */
export function mulInv(a, i, b, j, out, o) {
  const ax = -a[i]; const ay = -a[i + 1]; const az = -a[i + 2]; const aw = a[i + 3];
  const bx = b[j]; const by = b[j + 1]; const bz = b[j + 2]; const bw = b[j + 3];
  out[o] = aw * bx + ax * bw + ay * bz - az * by;
  out[o + 1] = aw * by - ax * bz + ay * bw + az * bx;
  out[o + 2] = aw * bz + ax * by - ay * bx + az * bw;
  out[o + 3] = aw * bw - ax * bx - ay * by - az * bz;
}

/** Rotation about one axis (0 x, 1 y, 2 z). */
export function setAxis(q, o, axis, angle) {
  q[o] = q[o + 1] = q[o + 2] = 0;
  q[o + axis] = Math.sin(angle / 2);
  q[o + 3] = Math.cos(angle / 2);
}

/** q[o] = Ry(yaw) · Rx(pitch) · Rz(roll). */
export function setEuler(q, o, pitch, yaw, roll) {
  const c1 = Math.cos(pitch / 2); const s1 = Math.sin(pitch / 2);
  const c2 = Math.cos(yaw / 2); const s2 = Math.sin(yaw / 2);
  const c3 = Math.cos(roll / 2); const s3 = Math.sin(roll / 2);
  q[o] = s1 * c2 * c3 + c1 * s2 * s3;
  q[o + 1] = c1 * s2 * c3 - s1 * c2 * s3;
  q[o + 2] = c1 * c2 * s3 - s1 * s2 * c3;
  q[o + 3] = c1 * c2 * c3 + s1 * s2 * s3;
}

/** Normalised lerp on the shorter way: out[o] = a[i]·(1−t) + b[j]·t. */
export function nlerp(a, i, b, j, t, out, o) {
  const d = a[i] * b[j] + a[i + 1] * b[j + 1] + a[i + 2] * b[j + 2] + a[i + 3] * b[j + 3];
  const u = 1 - t; const v = d < 0 ? -t : t;
  const x = a[i] * u + b[j] * v; const y = a[i + 1] * u + b[j + 1] * v;
  const z = a[i + 2] * u + b[j + 2] * v; const w = a[i + 3] * u + b[j + 3] * v;
  const n = 1 / (Math.sqrt(x * x + y * y + z * z + w * w) || 1);
  out[o] = x * n; out[o + 1] = y * n; out[o + 2] = z * n; out[o + 3] = w * n;
}

/** Rotate the vector (x, y, z) by q[i] into `out` (an array of 3). */
export function rotate(q, i, x, y, z, out) {
  const ax = q[i]; const ay = q[i + 1]; const az = q[i + 2]; const aw = q[i + 3];
  const tx = 2 * (ay * z - az * y); const ty = 2 * (az * x - ax * z); const tz = 2 * (ax * y - ay * x);
  out[0] = x + aw * tx + ay * tz - az * ty;
  out[1] = y + aw * ty + az * tx - ax * tz;
  out[2] = z + aw * tz + ax * ty - ay * tx;
  return out;
}

/** Quaternion of the rotation whose columns are the unit vectors x, y, z. */
export function fromBasis(xx, xy, xz, yx, yy, yz, zx, zy, zz, q, o) {
  const t = xx + yy + zz;
  if (t > 0) {
    const s = 0.5 / Math.sqrt(t + 1);
    q[o + 3] = 0.25 / s; q[o] = (yz - zy) * s; q[o + 1] = (zx - xz) * s; q[o + 2] = (xy - yx) * s;
  } else if (xx > yy && xx > zz) {
    const s = 2 * Math.sqrt(1 + xx - yy - zz);
    q[o + 3] = (yz - zy) / s; q[o] = 0.25 * s; q[o + 1] = (yx + xy) / s; q[o + 2] = (zx + xz) / s;
  } else if (yy > zz) {
    const s = 2 * Math.sqrt(1 + yy - xx - zz);
    q[o + 3] = (zx - xz) / s; q[o] = (yx + xy) / s; q[o + 1] = 0.25 * s; q[o + 2] = (zy + yz) / s;
  } else {
    const s = 2 * Math.sqrt(1 + zz - xx - yy);
    q[o + 3] = (xy - yx) / s; q[o] = (zx + xz) / s; q[o + 1] = (zy + yz) / s; q[o + 2] = 0.25 * s;
  }
}

/**
 * Two-bone IK. Writes the rotations, in the character's frame, of the upper and lower limb.
 * @param {number[]} s start joint @param {number[]} e target of the end joint
 * @param {number} l1, l2 lengths
 * @param {number[]} pole direction in which the middle joint sticks out
 * @param {1|-1} bend +1 an elbow (bends forward), −1 a knee
 * @param {Float32Array} q out: upper at `o1`, lower at `o2`
 */
export function twoBone(s, e, l1, l2, pole, bend, q, o1, o2) {
  let ux = e[0] - s[0]; let uy = e[1] - s[1]; let uz = e[2] - s[2];
  let d = Math.sqrt(ux * ux + uy * uy + uz * uz) || 1e-6;
  ux /= d; uy /= d; uz /= d;
  d = Math.min(Math.max(d, Math.abs(l1 - l2) + 0.01), (l1 + l2) * 0.9995);
  let k = pole[0] * ux + pole[1] * uy + pole[2] * uz;
  let px = pole[0] - k * ux; let py = pole[1] - k * uy; let pz = pole[2] - k * uz;
  let n = Math.sqrt(px * px + py * py + pz * pz);
  if (n < 1e-5) { px = 0; py = -uz; pz = uy; n = Math.hypot(py, pz) || 1; if (n < 1e-4) { py = 1; n = 1; } }
  px /= n; py /= n; pz /= n;
  k = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d);
  const ca = Math.min(1, Math.max(-1, k)); const sa = Math.sqrt(1 - ca * ca);
  // Hinge axis: elbow p × u, knee u × p.
  const hx = bend * (py * uz - pz * uy); const hy = bend * (pz * ux - px * uz); const hz = bend * (px * uy - py * ux);
  const ax = ux * ca + px * sa; const ay = uy * ca + py * sa; const az = uz * ca + pz * sa;
  const bx = (ux * d - ax * l1) / l2; const by = (uy * d - ay * l1) / l2; const bz = (uz * d - az * l1) / l2;
  const m = 1 / (Math.sqrt(bx * bx + by * by + bz * bz) || 1);
  limbBasis(hx, hy, hz, -ax, -ay, -az, q, o1);
  limbBasis(hx, hy, hz, -bx * m, -by * m, -bz * m, q, o2);
}

function limbBasis(xx, xy, xz, yx, yy, yz, q, o) {
  fromBasis(xx, xy, xz, yx, yy, yz, xy * yz - xz * yy, xz * yx - xx * yz, xx * yy - xy * yx, q, o);
}
