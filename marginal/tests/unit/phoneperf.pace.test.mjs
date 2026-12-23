/** Render scale and tier by frame time on a phone (docs/PHONE.md §1): simulated GPUs behind a display of 60 Hz. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Pacer, PlayLog } from '../../src/core/gfx/pace.js';
import { phoneScaleFloor } from '../../src/core/config.js';

const TIERS = ['low', 'medium', 'high', 'ultra'];

/** A phone: `cost(tier, scale, t)` ms of work a frame; every frame waits for the display. */
function phone({ cost, tier = 'high', auto = true, rate = 60, saving = false }) {
  const pacer = new Pacer();
  const log = [];
  const p = {
    pacer, log, tier, t: 0, rate,
    play(seconds) {
      let owed = 0;
      for (const end = p.t + seconds; p.t < end;) {
        const tick = 1000 / p.rate;
        // Buffered frames: the mean rate follows the work, single frames are whole ticks.
        const work = Math.max(cost(p.tier, pacer.scale, p.t), tick);
        owed += work;
        const ticks = Math.max(1, Math.round(owed / tick));
        owed -= ticks * tick;
        const s = (ticks * tick) / 1000;
        p.t += s;
        const before = pacer.scale;
        const next = pacer.frame(s, { tier: p.tier, auto, saving });
        if (pacer.scale !== before) log.push({ t: p.t, from: before, to: pacer.scale });
        if (next) {
          log.push({ t: p.t, tier: next });
          p.tier = next;
          pacer.retier();
        }
      }
      return p;
    },
  };
  return p;
}
const byPixels = (full) => (tier, scale) => full[tier] * (0.3 + 0.7 * scale * scale);

test('steps of 0.05, two seconds apart, after two slow windows', () => {
  const p = phone({ cost: byPixels({ high: 21 }), auto: false }).play(60);
  const steps = p.log.filter((e) => e.from);
  assert.ok(steps.length >= 2);
  assert.ok(steps[0].t > 5.9, `first step at ${steps[0].t}`);
  for (const [i, e] of steps.entries()) {
    assert.ok(Math.abs(Math.abs(e.from - e.to) - 0.05) < 1e-9);
    if (i) assert.ok(e.t - steps[i - 1].t > 1.9);
  }
  assert.ok(p.pacer.scale >= 0.8 && p.pacer.scale < 1, String(p.pacer.scale));
});

test('one hitch, or a few seconds of loading, change nothing', () => {
  const p = phone({ cost: (tier, s, t) => (Math.floor(t) % 7 === 3 && t % 1 < 0.1 ? 60 : 12), tier: 'ultra' }).play(120);
  assert.deepEqual(p.log, []);
  const q = phone({ cost: (tier, s, t) => (t > 10 && t < 11.8 ? 40 : 12), tier: 'ultra' }).play(60);
  assert.deepEqual(q.log, []);
});

test('a fast phone climbs to ultra and stays', () => {
  const p = phone({ cost: byPixels({ high: 9, ultra: 13 }) }).play(300);
  assert.deepEqual(p.log.map((e) => e.tier), ['ultra']);
  assert.ok(p.log[0].t > 15);
});

test('a phone that gets warm goes back once and does not try again', () => {
  const heat = (t) => Math.min(1.7, 1 + t / 600);
  const p = phone({ cost: (tier, s, t) => byPixels({ medium: 9, high: 13, ultra: 16 })(tier, s) * heat(t) }).play(1800);
  const tiers = p.log.filter((e) => e.tier).map((e) => e.tier);
  assert.deepEqual(tiers, ['ultra', 'high']);
  assert.equal(p.tier, 'high');
  assert.ok(p.pacer.scale >= phoneScaleFloor('high') - 1e-9);
});

test('a steady 33 ms of the system is recognised: the tier stays, the scale comes back', () => {
  const p = phone({ cost: byPixels({ high: 12 }), rate: 30 }).play(120);
  assert.deepEqual(p.log.filter((e) => e.tier), []);
  assert.equal(p.pacer.capped, true);
  assert.equal(p.pacer.scale, 1);
  p.rate = 60;                                     // low power mode is off again
  p.play(10);
  assert.equal(p.pacer.capped, false);
  assert.equal(p.tier, 'high');
});

test('a GPU that needs 33 ms is not taken for a cap', () => {
  const p = phone({ cost: (tier, s) => (tier === 'high' ? 100 / 3 * (0.2 + 0.8 * s * s) : 12) }).play(120);
  assert.equal(p.pacer.capped, false);
  assert.equal(p.log.find((e) => e.tier).tier, 'medium');
});

test('too slow at the lowest scale: medium at 24 ms stays, at 40 ms it goes to low; the player’s tier always stays', () => {
  assert.equal(phone({ cost: () => 24, tier: 'medium' }).play(120).tier, 'medium');
  assert.equal(phone({ cost: () => 40, tier: 'medium' }).play(120).tier, 'low');
  const own = phone({ cost: () => 40, tier: 'high', auto: false }).play(120);
  assert.equal(own.tier, 'high');
  assert.ok(Math.abs(own.pacer.scale - 0.65) < 1e-9);
  assert.equal(phone({ cost: () => 90, tier: 'low' }).play(120).tier, 'low');
});

test('at the edge it does not flap', () => {
  const p = phone({ cost: byPixels({ high: 20.5 }), auto: false }).play(600);
  assert.ok(p.log.length < 40, `${p.log.length} changes in ten minutes`);
  for (const e of p.log) assert.ok(!e.tier || TIERS.includes(e.tier));
});

test('battery saver: 33 ms are what it asked for', () => {
  const p = phone({ cost: () => 12, rate: 30, saving: true }).play(120);
  assert.deepEqual(p.log, []);
});

test('the log keeps the first and the tenth minute', () => {
  const log = new PlayLog();
  for (let i = 0; i < 60 * 60; i++) log.frame(i % 100 === 50 ? 0.05 : 0.0163);
  assert.equal(log.minute(9), null);
  const m = log.minute(0);
  assert.ok(Math.abs(m.ms - 16.6) < 0.1);
  assert.ok(Math.abs(m.low - 50) < 1.5, String(m.low));
  for (let i = 0; i < 60 * 600; i++) log.frame(1 / 60);
  assert.ok(Math.abs(log.minute(9).low - 1000 / 60) < 0.01);
  assert.ok(log.seconds > 600);
});
