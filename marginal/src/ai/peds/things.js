/** What people have with them: towels and parasols on the beach (two instanced meshes), fishing rods; and small helpers that need three. */
import { BufferAttribute, BufferGeometry, Color, Group, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3 } from 'three';

const TOWELS = [0xD96C55, 0x4FA7A4, 0xD0A03C, 0x2F5C8C, 0xEDE4D0, 0xC9576B, 0x6B8F4E, 0xE8B9A0];
const SHADES = [0xF1EADB, 0xD96C55, 0x2F6FB0, 0xD0A03C, 0x3E8E88, 0xF1EADB];
const MAX = 90;
const UP = new Vector3(0, 1, 0);

function geometry(tris, colors) {
  const g = new BufferGeometry(); const p = new Float32Array(tris.flat(2)); g.setAttribute('position', new BufferAttribute(p, 3));
  if (colors) g.setAttribute('color', new BufferAttribute(new Float32Array(colors.flat(2)), 3));
  g.computeVertexNormals(); return g;
}
const quad = (a, b, c, d) => [[a, b, c], [a, c, d]];

function towelGeometry() {
  const t = []; const c = []; const band = (z0, z1, k) => { t.push(...quad([-0.42, 0, z1], [0.42, 0, z1], [0.42, 0, z0], [-0.42, 0, z0])); for (let i = 0; i < 2; i++) c.push([[k, k, k], [k, k, k], [k, k, k]]); };
  band(-0.95, -0.78, 1); band(-0.78, -0.68, 1.7); band(-0.68, 0.68, 1); band(0.68, 0.78, 1.7); band(0.78, 0.95, 1); return geometry(t, c);
}
function parasolGeometry() {
  const t = []; const c = []; const N = 8; const R = 1.05; const white = [1, 1, 1]; const pale = [1.5, 1.5, 1.45]; const pole = [0.8, 0.78, 0.72];
  for (let i = 0; i < N; i++) {
    const a = i / N * Math.PI * 2; const b = (i + 1) / N * Math.PI * 2; const k = i % 2 ? white : pale; const at = (w, r, y) => [Math.cos(w) * r, y, Math.sin(w) * r];
    t.push([at(b, R * 0.6, 2.08), at(a, R * 0.6, 2.08), [0, 2.25, 0]]); c.push([k, k, k]);
    for (const q of quad(at(b, R, 1.82), at(a, R, 1.82), at(a, R * 0.6, 2.08), at(b, R * 0.6, 2.08))) { t.push(q); c.push([k, k, k]); }
  }
  for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI * 2; const b = (i + 1) / 3 * Math.PI * 2; const at = (w, y) => [Math.cos(w) * 0.022, y, Math.sin(w) * 0.022]; for (const q of quad(at(b, 0), at(a, 0), at(a, 2.2), at(b, 2.2))) { t.push(q); c.push([pole, pole, pole]); } }
  return geometry(t, c);
}
/** A rod held in a hanging hand: up and forward, with its line down to the water. */
function rodGeometry() {
  const t = []; const tip = [0, 2.35, -2.7]; const a = [0, -0.18, 0.28];
  for (const [ox, oy] of [[0.014, 0], [-0.008, 0.012], [-0.008, -0.012]]) { const nx = -ox; t.push([[a[0] + ox, a[1] + oy, a[2]], [a[0] + nx, a[1] - oy, a[2]], tip]); t.push([[a[0] + nx, a[1] - oy, a[2]], [a[0] + ox, a[1] + oy, a[2]], tip]); }
  const l = 0.004; t.push([[tip[0] - l, tip[1], tip[2]], [tip[0] + l, tip[1], tip[2]], [0, -2.6, -4.4]]); t.push([[tip[0] + l, tip[1], tip[2]], [tip[0] - l, tip[1], tip[2]], [0, -2.6, -4.4]]);
  return geometry(t);
}

export function createThings(ctx, sim, tier) {
  const root = new Group(); root.name = 'peds'; ctx.scene.add(root); const m = new Matrix4(); const q = new Quaternion(); const p = new Vector3(); const one = new Vector3(1, 1, 1); const n3 = new Vector3(); const q2 = new Quaternion(); const col = new Color(); const f = new Vector3();
  let towels = null; let shades = null; let rod = null; let parasols = tier.parasols; const drawn = !!ctx.gfx?.litMaterial;
  if (drawn) {
    const cloth = ctx.gfx.registerMaterial(ctx.gfx.litMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    const canvas = ctx.gfx.registerMaterial(ctx.gfx.litMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.9, side: 2 })); const wood = ctx.gfx.registerMaterial(ctx.gfx.litMaterial({ color: 0x3A3128, roughness: 0.6 }));
    towels = new InstancedMesh(towelGeometry(), cloth, MAX); shades = new InstancedMesh(parasolGeometry(), canvas, 60);
    for (const x of [towels, shades]) { x.count = 0; x.visible = false; x.frustumCulled = false; x.receiveShadow = true; x.setColorAt(0, col.set(0xffffff)); root.add(x); }
    shades.castShadow = true; towels.name = 'peds.towels'; shades.name = 'peds.parasols'; rod = { geometry: rodGeometry(), material: wood };
  }
  const things = {
    root, dirty: true, cockpitOf: null,
    forward(c) { return f.set(0, 0, -1).applyQuaternion(c.quaternion); },
    tier(t) { parasols = t.parasols; things.dirty = true; },
    giveRod(ped) { if (!rod || ped.rod || !ped.character.attach) return; ped.rod = new Mesh(rod.geometry, rod.material); ped.rod.castShadow = false; ped.character.attach(ped.rod, 'handR'); },
    takeRod(ped) { if (ped.rod) { ped.rod.removeFromParent(); ped.rod = null; } },
    /** The towels of everybody who has a place on the sand. */
    update(list, tiles) {
      if (!things.dirty || !drawn) return; things.dirty = false; let a = 0; let b = 0;
      for (const t of tiles.values()) if (t.spots) for (const s of t.spots) {
        if (s.kind !== 'towel') continue;
        for (let i = 0; i < s.slots.length; i++) if (s.who[i] && a < MAX) {
          const o = s.slots[i]; const g = ctx.world.normalAt(o.x, o.z); q.setFromAxisAngle(UP, -o.heading); q2.setFromUnitVectors(UP, n3.set(g[0], g[1], g[2])); q.premultiply(q2);
          p.set(o.x, ctx.world.heightAt(o.x, o.z) + 0.015, o.z); m.compose(p, q, one); towels.setMatrixAt(a, m); towels.setColorAt(a, col.set(TOWELS[(s.key * 7 + i * 3) % TOWELS.length])); a++;
        }
        if (s.who.some(Boolean) && (s.key * 5) % 9 < 4 && b < Math.min(60, parasols)) {
          const o = s.slots[0]; const k = Math.sin(o.heading); const c = Math.cos(o.heading); const x = o.x - c * 0.72 - k * 0.7; const z = o.z - k * 0.72 + c * 0.7;
          q.setFromAxisAngle(n3.set(Math.sin(s.key), 0, Math.cos(s.key)), 0.12); p.set(x, ctx.world.heightAt(x, z) - 0.1, z); m.compose(p, q, one); shades.setMatrixAt(b, m); shades.setColorAt(b, col.set(SHADES[s.key % SHADES.length])); b++;
        }
      }
      for (const [x, n] of [[towels, a], [shades, b]]) { x.count = n; x.visible = n > 0; x.instanceMatrix.needsUpdate = true; if (x.instanceColor) x.instanceColor.needsUpdate = true; }
    },
    dispose() { ctx.scene.remove(root); if (!drawn) return; for (const x of [towels, shades]) { x.geometry.dispose(); x.material.dispose(); x.dispose(); } rod.geometry.dispose(); rod.material.dispose(); },
  };
  if (drawn) import('../../vehicles/visual/index.js').then((v) => { things.cockpitOf = v.cockpitOf || null; }).catch(() => {});
  return things;
}
