/**
 * What must survive a growing population: people parked with `setPose` stay in the picture when the pose texture grows and
 * when many ticks pass between two drawings, the GPU buffers of the smaller pool are freed, and one person whose mesh
 * cannot be made does not harm the others.
 */
import assert from 'node:assert/strict';
import { launch, run } from './lib/browser.mjs';

const base = { sys: 'physics,debugworld,characters', at: '-160,-250', time: 11, quality: 'high', viewport: { width: 640, height: 360 } };

await run({
  ...base, task: 'characters.pool',
  init: () => {                                               // counts the live buffers of the page
    const proto = WebGL2RenderingContext.prototype; const { createBuffer, deleteBuffer } = proto; window.__buffers = 0;
    proto.createBuffer = function create() { window.__buffers++; return createBuffer.call(this); };
    proto.deleteBuffer = function remove(b) { if (b) window.__buffers--; return deleteBuffer.call(this, b); };
  },
}, async ({ game, shot }) => {
  await game.settle();
  const y = await game.eval(() => window.__game.ctx.systems.physics.groundAt(-160, -250));
  await game.view({ x: -160, y: y + 2.4, z: -246, yaw: 0, pitch: -0.02 }); await game.settle(); await game.step(2);
  await game.eval(() => {
    const G = window.__game; const C = G.ctx.systems.characters; const all = [];
    const grab = () => { G.render(); const c = new OffscreenCanvas(640, 360); const x = c.getContext('2d'); x.drawImage(G.ctx.renderer.domElement, 0, 0, 640, 360); return x.getImageData(0, 0, 640, 360).data; };
    window.__t = {
      /** Beach people in the picture, 25 to 45 m away; `posed`: every which one is parked, the others stand idle. */
      people(n, posed) {
        for (let i = 0; i < n; i++) {
          const c = C.create({ seed: i, preset: 'beach' }); const x = -160 + (i % 20 - 9.5) * 1.2; const z = -274 - Math.floor(i / 20) * 4;
          c.object3D.position.set(x, G.ctx.systems.physics.groundAt(x, z), z); c.object3D.rotation.y = Math.PI; if (i % posed === 0) c.setPose('idle'); all.push(c);
        }
      },
      /** People far below the ground, only to fill the pool. */
      others(n) { for (let i = 0; i < n; i++) { const c = C.create({ seed: i, preset: 'casual' }); c.object3D.position.set(-160, -500, -200); all.push(c); } },
      /** Everybody made so far out of sight; they keep their rows. */
      away() { for (const c of all) c.object3D.position.set(-160, -500, -200); },
      clear() { for (const c of all) c.dispose(); all.length = 0; },
      /** Pixels that the people change: the same view with and without them. */
      covered() {
        G.step(1); const a = grab(); C.root.visible = false; G.step(1); const b = grab(); C.root.visible = true; G.step(1); G.render();
        let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 24) n++; return n;
      },
    };
  });
  const covered = () => game.eval(() => window.__t.covered());

  await game.eval(() => window.__t.people(100, 1)); await game.step(6);
  const before = await covered(); assert.ok(before > 800, `${before} pixels show people`);
  const buffers = await game.eval(() => window.__buffers);
  await game.eval(() => { window.__t.others(40); window.__game.step(1); });
  const grown = await covered(); await shot('pool-grown');
  console.log('parked people cover', before, 'pixels, after the 129th person', grown);
  assert.ok(grown > before * 0.97, `parked people vanished: ${grown} of ${before} pixels`);
  await game.eval(() => { window.__t.others(900); window.__game.step(1); });
  assert.ok(await covered() > before * 0.97, 'and after three more growths');
  const now = await game.eval(() => window.__buffers);
  console.log('buffers', buffers, 'then', now); assert.ok(now <= buffers, `the old buffers leak: ${buffers}, then ${now}`);

  // The pool has room now; the newcomers get rows that were never used. Many rows are written, over many ticks, before the next drawing: half of the people are
  // animated, the parked half writes its rows once.
  await game.eval(() => { window.__t.away(); window.__game.step(1); window.__game.render(); });
  await game.eval(() => { window.__t.people(100, 2); window.__t.others(90); window.__game.step(10); });
  const late = await covered(); console.log('after ten ticks without a drawing', late); assert.ok(late > before * 0.94, `lost between two drawings: ${late} of ${before} pixels`);
  await game.eval(() => window.__t.clear());

  // A wrong word shows where it was written.
  const wrong = await game.eval(() => {
    const C = window.__game.ctx.systems.characters; const n = C.list.length; const out = [];
    for (const outfit of [{ hat: { kind: 'sombrero', color: 1 } }, { items: ['sword'] }, { bottom: null }]) { try { C.create({ preset: 'casual', outfit }); out.push(null); } catch (e) { out.push(e.message); } }
    window.__game.step(3); return { out, made: C.list.length - n };
  });
  assert.match(wrong.out[0], /outfit hat.*sombrero.*bucket/); assert.match(wrong.out[1], /sword/); assert.match(wrong.out[2], /bottom/); assert.equal(wrong.made, 0);
});

// A mesh that cannot be made, by whatever cause: logged once, that person stays a middle figure, the others are not affected.
const s = await launch({ ...base, task: 'characters.broken' });
try {
  await s.game.settle();
  const r = await s.game.eval(() => {
    const G = window.__game; const C = G.ctx.systems.characters; const p = G.ctx.camera.position;
    const make = (dx) => { const c = C.create({ preset: 'tico' }); c.object3D.position.set(p.x + dx, p.y - 1.6, p.z - 5); return c; };
    const bad = make(-0.6); bad.person.outfit.items.push({ kind: 'nothing' }); G.step(30);
    const good = make(0.6); good.person.outfit.items.pop(); good.key += '|other'; G.step(30);
    return { bad: bad.lod, good: good.lod, errors: G.errors.map((e) => `${e.id} ${e.where} ${e.message}`) };
  });
  console.log(JSON.stringify(r));
  assert.equal(r.bad, 2); assert.equal(r.good, 1); assert.equal(r.errors.length, 1, r.errors.join('\n')); assert.match(r.errors[0], /^characters mesh of tico/);
  assert.equal(s.problems.length, 1, s.problems.join('\n'));
} finally { await s.abort(); }
