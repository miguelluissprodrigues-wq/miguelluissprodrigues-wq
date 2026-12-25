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

/** The system caps at 30; `hitch(i, t)`: ms that frame i lasts instead, or 0. */
function underCap(tier, hitch) {
  const pacer = new Pacer();
  const log = [];
  let t = 0;
  for (let i = 0; t < 180; i++) {
    const s = (hitch(i, t) || 100 / 3) / 1000;
    t += s;
    const next = pacer.frame(s, { tier, auto: true });
    if (next) {
      log.push(`${t.toFixed(0)}s: ${tier}->${next}`);
      tier = next;
      pacer.retier();
    }
  }
  return { log, pacer };
}
/** One frame of so many ms at each of the given times. */
const at = (ms, ...times) => (i, t) => (times.some((x) => t <= x && t + 1 / 30 > x) ? ms : 0);

test('hitches under a 30 Hz cap do not push the tier down, whenever they come', () => {
  for (const tier of ['high', 'medium', 'ultra']) {
    for (const ms of [60, 100, 120, 150, 200, 240]) {
      for (const when of [3, 5, 8, 10, 14, 17, 19, 20.5, 22, 23, 30, 60]) {
        const { log, pacer } = underCap(tier, at(ms, when));
        assert.deepEqual(log, [], `${tier}, ${ms} ms at ${when} s`);
        assert.ok(pacer.capped && pacer.scale === 1, `${tier}, ${ms} ms at ${when} s: recognised`);
      }
      // Loading along a drive: one every five seconds.
      const periodic = underCap(tier, (i) => (i % 145 === 100 ? ms : 0));
      assert.deepEqual([periodic.log, periodic.pacer.capped], [[], true], `${tier}, ${ms} ms every five seconds`);
    }
    // Two seconds with every sixth frame late, and eight seconds of rough going at the beat of that display.
    for (const [from, to, ms] of [[10, 12, 50], [14, 16.5, 50], [8, 16, 200 / 3]]) {
      const { log, pacer } = underCap(tier, (i, t) => (t > from && t < to && i % 6 === 0 ? ms : 0));
      assert.deepEqual([log, pacer.capped], [[], true], `${tier}, every sixth frame ${ms.toFixed(0)} ms from ${from} to ${to} s`);
    }
  }
});

test('a GPU that needs 33 ms is not taken for a cap', () => {
  const p = phone({ cost: (tier, s) => (tier === 'high' ? 100 / 3 * (0.2 + 0.8 * s * s) : 12) }).play(120);
  assert.equal(p.pacer.capped, false);
  assert.equal(p.log.find((e) => e.tier).tier, 'medium');
});

test('too slow at the lowest scale: medium at 24 ms stays, at 40 ms it wishes for low; the player’s tier always stays', () => {
  assert.equal(phone({ cost: () => 24, tier: 'medium' }).play(120).tier, 'medium');
  const slow = phone({ cost: () => 40, tier: 'medium' }).play(120);
  assert.deepEqual([slow.tier, slow.pacer.wish], ['medium', 'low'], 'never in play: that would be a loading pause');
  assert.equal(slow.pacer.scale, 0.65, 'and goes on with what its own tier can shed');
  assert.equal(slow.pacer.log.filter((e) => e.later).length, 1, 'said once');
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

test('a GPU that holds neither 60 nor a beat of 33 ms still goes down', () => {
  for (const ms of [23, 27, 30, 36, 40, 45]) assert.equal(phone({ cost: (tier) => (tier === 'high' ? ms : 12) }).play(120).tier, 'medium', `${ms} ms`);
});

test('recognised as capped, then too slow even for 30: down after all', () => {
  const p = phone({ cost: (tier, s, t) => (t < 60 ? 100 / 3 : tier === 'high' ? 36.5 : 100 / 3) });
  p.play(58);
  assert.deepEqual([p.pacer.capped, p.tier], [true, 'high']);
  p.play(60);
  assert.equal(p.tier, 'medium');
});

test('freezes of a second and more are counted by themselves', () => {
  const log = new PlayLog();
  const second = () => { for (let i = 0; i < 60; i++) log.frame(1 / 60); };
  second();
  log.frame(1.2);
  second();
  log.frame(3.4);
  second();
  const m = log.minute(0);
  assert.deepEqual([m.frames, m.stalls], [180, { n: 2, longest: 3.4 }]);
  assert.ok(Math.abs(m.ms - 1000 / 60) < 0.01, 'and leave the average alone');
  for (let i = 0; i < 70; i++) second();
  log.frame(2);
  assert.deepEqual([log.stalls, log.minute(0).stalls.n], [{ n: 3, longest: 3.4 }, 2]);
  assert.ok(Math.abs(log.seconds - 79.6) < 0.01, 'they are time played all the same');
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
