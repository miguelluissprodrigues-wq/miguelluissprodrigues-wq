/**
 * The body behind whoever was hit. Wounds, an arm that hangs, a leg that fails and a limb that is gone are the people system's to draw (`wound hurt setInjury sever heal` of
 * a Character, docs/systems/characters.md); here is only who and where. Three-free. A stand-in without a body: every call answers null.
 */
import { B } from '../../characters/skeleton.js';

const isPerson = (o) => Boolean(o?.anim && o.object3D && typeof o.play === 'function');

/** The person of `characters` behind whoever was hit, or null. */
export function bodyOf(o) { const who = o?.who ?? o?.character ?? (isPerson(o) ? o : null); return who?.anim?.P && who.object3D && who.alive !== false ? who : null; }

/** Where a bone is in the world now. @returns {{ x, y, z }} `out` */
export function boneAt(who, name, out = {}) {
  const { P } = who.anim; const i = B[name] * 3; who.object3D.updateWorldMatrix(true, false); const e = who.object3D.matrixWorld.elements;
  out.x = e[0] * P[i] + e[4] * P[i + 1] + e[8] * P[i + 2] + e[12]; out.y = e[1] * P[i] + e[5] * P[i + 1] + e[9] * P[i + 2] + e[13]; out.z = e[2] * P[i] + e[6] * P[i + 1] + e[10] * P[i + 2] + e[14];
  return out;
}

const LINES = { arm: [['arm', 'fore'], ['fore', 'hand']], leg: [['thigh', 'shin'], ['shin', 'foot']] }; const a = { x: 0, y: 0, z: 0 }; const b = { x: 0, y: 0, z: 0 };
/** The limb nearest to a point of the world, for a hit that leaves no wound to be seen. @param {string|null} zone only 'arm' and 'leg' have any @returns {string|null} */
export function limbAt(who, p, zone) {
  let best = null; let least = Infinity;
  for (const [from, to] of LINES[zone] ?? []) for (const s of ['L', 'R']) {
    boneAt(who, from + s, a); boneAt(who, to + s, b); const x = b.x - a.x; const y = b.y - a.y; const z = b.z - a.z; const t = Math.min(1, Math.max(0, ((p.x - a.x) * x + (p.y - a.y) * y + (p.z - a.z) * z) / (x * x + y * y + z * z || 1)));
    const d = Math.hypot(p.x - a.x - x * t, p.y - a.y - y * t, p.z - a.z - z * t); if (d < least) { least = d; best = from + s; }
  }
  return best;
}

/** The limb a bone belongs to, by the names of `character.sever`: at the joint nearest to the body that was hit. */
export function limbOf(at) {
  if (!at?.side) return null;
  const [, part] = /^(arm|fore|hand|thigh|shin|foot)/.exec(at.bone) ?? []; return part ? { arm: 'arm', fore: 'fore', hand: 'fore', thigh: 'thigh', shin: 'shin', foot: 'shin' }[part] + at.side : null;
}
export const isLeg = (limb) => /^(thigh|shin)/.test(limb ?? '');
export const isRight = (limb) => limb?.endsWith('R') ?? false;
