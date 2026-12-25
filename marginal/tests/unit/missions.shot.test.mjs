/** The picture of a talk: from anywhere it may stand, the field of view it asks for holds both heads, on a wide screen and on an upright phone. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { makePerson } from '../../src/characters/person.js';
import { CAST } from '../../src/content/missions/cast.js';
import { clearance, framing, onPicture, view } from '../../src/gameplay/missions/shot.js';

/** Where a head is, −1…1, for a camera at `eye` that looks along yaw and pitch. */
function project(eye, p, f, aspect) {
  const x = p.x - eye.x; const y = p.y + 1.52 - eye.y; const z = p.z - eye.z; const ahead = Math.sin(f.yaw) * x - Math.cos(f.yaw) * z; const right = Math.cos(f.yaw) * x + Math.sin(f.yaw) * z;
  const depth = ahead * Math.cos(f.pitch) + y * Math.sin(f.pitch); const up = y * Math.cos(f.pitch) - ahead * Math.sin(f.pitch); const t = Math.tan((f.fov * Math.PI) / 360);
  return { x: right / depth / t / aspect, y: up / depth / t, depth };
}

test('both heads are in the picture from every side', () => {
  const a = { x: 100, y: 5, z: -40 }; const b = { x: 102.4, y: 5.3, z: -41.2 };
  for (const aspect of [16 / 9, 2.16, 0.77]) for (let i = 0; i < 24; i++) for (const r of [2.5, 4, 5]) {
    const w = (i * Math.PI) / 12; const eye = { x: 101.2 + Math.sin(w) * r, y: 7, z: -40.6 + Math.cos(w) * r }; const f = framing(eye, a, b, aspect); if (f.fov > 88) continue;
    const pa = project(eye, a, f, aspect); const pb = project(eye, b, f, aspect);
    for (const q of [pa, pb]) { assert.ok(q.depth > 0); assert.ok(Math.abs(q.x) < 0.97 && Math.abs(q.y) < 0.95, JSON.stringify({ aspect, i, r, pa, pb })); }
    if (Math.abs(pa.x - pb.x) > 0.05) assert.equal(Math.sign(pb.x - pa.x), f.toB, 'which of them is on the right');
  }
});

test('from between them no picture is asked for', () => { assert.ok(framing({ x: 0, y: 1.5, z: 0 }, { x: -1.5, y: 0, z: 0 }, { x: 1.5, y: 0, z: 0 }, 16 / 9).fov > 150); });

test('the people of the story look like who they are called', () => {
  const women = ['graca', 'bia', 'iris', 'rocha', 'amelia', 'fortunata', 'xana', 'odete'];
  for (const [key, { preset, seed = 1, outfit }] of Object.entries(CAST)) assert.equal(Boolean(makePerson({ preset, seed, ...(outfit ? { outfit } : {}) }).female), women.includes(key), key);
});

test('one who stands before the other is in the way; beside, behind or below he is not', () => {
  const eye = { x: 0, y: 1.6, z: 0 }; const far = { x: 0, y: 0, z: -5 };
  assert.ok(clearance(eye, far, { x: 0, y: 0, z: -2 }) < 0.01); assert.ok(Math.abs(clearance(eye, far, { x: 0.7, y: 0, z: -2 }) - 0.7) < 1e-9); assert.equal(clearance(eye, far, { x: 0, y: 0, z: -6 }), Infinity); assert.equal(clearance(eye, far, { x: 0, y: 0, z: 1 }), Infinity);
  assert.equal(clearance({ ...eye, y: 4 }, far, { x: 0, y: 0, z: -1 }), Infinity, 'over him');
});

test('where a head will be in the picture is known before the camera stands there', () => {
  const a = { x: 100, y: 5, z: -40 }; const b = { x: 102.4, y: 5.3, z: -41.2 };
  for (const aspect of [2.16, 0.77]) for (const k of [-1, 0, 1]) { const eye = { x: 99, y: 7, z: -36.5 }; const v = view(eye, a, b, aspect, k); for (const p of [a, b]) { const h = onPicture(eye, p, v, aspect); const w = project(eye, p, { yaw: v.look, pitch: v.tilt, fov: v.open }, aspect); assert.ok(Math.abs(h.x - w.x) < 1e-9 && Math.abs(h.y - w.y) < 1e-9); assert.ok(Math.abs(h.x) < 0.97 && Math.abs(h.y) < 0.95 && h.size > 0.02 && h.size < 0.5); assert.ok(h.y - onPicture(eye, p, view(eye, a, b, aspect, k, {}, 0.3), aspect).y > 0.2, 'lower when asked'); } }
});
