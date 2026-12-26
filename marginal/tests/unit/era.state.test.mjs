/** Dates, money, figures and saving, with stand-ins for core. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MASKS, MONEY, NUMBERS, PARTS } from '../../src/content/eras.js';
import { HEAT } from '../../src/content/police.js';
import { EventBus } from '../../src/core/events.js';
import { I18n } from '../../src/core/i18n.js';
import createEconomy from '../../src/gameplay/economy/index.js';
import createEra, { exchange, masksOn } from '../../src/gameplay/era.js';
import { TODAY, dateOf, dayOf, lastOf, partOf, split, toDay } from '../../src/gameplay/era/calendar.js';
import { STRINGS } from '../../src/gameplay/era/strings.js';
import { money } from '../../src/ui/format.js';
import { postmark } from '../../src/ui/hud/papers.js';
import { loadFromDisk } from '../lib/node-world.mjs';

const world = await loadFromDisk();

/** A page: `save` is what core finds at the start. */
function page(save = null) {
  const events = new EventBus({}); const log = []; const cmd = {};
  const base = { world, events, time: { day: 1 }, i18n: new I18n(), systems: {}, debug: { register: (n, f) => { cmd[n] = f; }, error: (id, e) => { throw e; } }, cmd };
  base.t = base.i18n.t; base.log = log;
  const start = () => { for (const [id, make] of [['era', createEra], ['economy', createEconomy]]) { const s = make(Object.create(base)); s.init(); base.systems[id] = s; } };
  const parts = () => JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(base.systems).map(([id, s]) => [id, s.serialize()]))));
  const apply = (p) => { for (const [id, s] of Object.entries(base.systems)) if (p[id]) s.deserialize(p[id]); };
  base.game = {
    roaming: false, loadSave: () => save, built: 0, held: 0,
    pause() { let on = true; this.held++; return () => { if (on) { on = false; this.held--; } }; },
    async reinit(change) { const p = parts(); await null; for (const s of Object.values(base.systems)) s.dispose(); base.systems = {}; change(); start(); apply(p); this.built++; events.emit('game:ready', {}); },
  };
  Object.assign(base, { parts, apply });
  start(); if (save) apply(save.systems);
  events.on('era:change', (e) => log.push(e));
  return base;
}

test('dates and weekdays', () => {
  assert.equal(split(dayOf('1987-06-12')).weekday, 5);            // a Friday, the eve of Saint Anthony
  assert.equal(split(dayOf('1989-06-13')).weekday, 2);
  assert.equal(split(dayOf('1999-08-06')).weekday, 5);
  assert.equal(split(dayOf('2002-02-28')).weekday, 4);
  assert.equal(split(TODAY).weekday, 1);
  assert.equal(dateOf(dayOf('1988-02-28') + 1), '1988-02-29');
  for (const bad of ['1987-02-30', '1987-6-1', 'x', '']) assert.throws(() => dayOf(bad), RangeError);
  for (const p of PARTS) { assert.equal(partOf(dayOf(p.from)).id, p.id); if (p.to) { assert.equal(partOf(dayOf(p.to)).id, p.id); assert.ok(p.from < p.to); } assert.equal(toDay(p.part), dayOf(p.from)); assert.equal(toDay(p.id), dayOf(p.from)); }
  assert.equal(partOf(dayOf('1993-05-01')).id, '1987');
  assert.equal(dateOf(toDay({ year: 1987, month: 10 })), '1987-10-01');
  for (const bad of [0, 6, 'soon', null, {}]) assert.throws(() => toDay(bad), RangeError);
});

test('the day of the card is the weekday it says', () => {
  const { weekday } = split(dayOf(PARTS[0].from));
  assert.ok(STRINGS.pt.part['1987'].line.includes(STRINGS.pt.weekday[weekday])); assert.ok(STRINGS.en.part['1987'].line.includes(STRINGS.en.weekday[weekday]));
});

test('tables: one figure a part, today neutral, today\'s fines those of the alert', () => {
  for (const [k, row] of Object.entries(NUMBERS)) { assert.equal(row.length, 5, k); assert.ok(row.every(Number.isFinite), k); assert.ok([0, 1].includes(row[4]), k); }
  assert.equal(NUMBERS['traffic.density'][0], 0.6);
  assert.equal(MONEY.length, 5);
  for (const row of MONEY) assert.deepEqual(Object.keys(row), Object.keys(MONEY[0]));
  assert.deepEqual(MONEY[4].fines, HEAT.fines); assert.equal(MONEY[4].hospital, HEAT.hospital);
  assert.equal(new Set(MASKS.map((m) => m.id)).size, MASKS.length);
});

test('both languages say the same things', () => {
  const keys = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? keys(v, p + k + '.') : [p + k]));
  assert.deepEqual(keys(STRINGS.en).sort(), keys(STRINGS.pt).sort());
});

test('the forms of the money', () => {
  const i18n = new I18n(); const nb = '\u00a0';
  assert.equal(money(i18n, 1250), '€1,250');
  i18n.currency = 'PTE';
  assert.equal(money(i18n, 5000), `5${nb}000$00`); assert.equal(money(i18n, 115), '115$00'); assert.equal(money(i18n, 0), '0$00'); assert.equal(money(i18n, 1500000), `1${nb}500${nb}000$00`); assert.equal(money(i18n, -8000), `\u22128${nb}000$00`);
  i18n.lang = 'pt'; assert.equal(money(i18n, 25000), `25${nb}000$00`); assert.equal(money(i18n, 1250, 'EUR'), `1${nb}250${nb}€`);
  assert.equal(exchange(1000, 'EUR', 'PTE'), 200482); assert.equal(exchange(200482, 'PTE', 'EUR'), 1000); assert.equal(exchange(5000, 'PTE', 'EUR'), 25); assert.equal(exchange(7, 'PTE', 'PTE'), 7);
});

test('today, nothing is different', () => {
  const g = page(); const { era } = g;
  assert.equal(era.id, 'now'); assert.equal(era.part, 5); assert.ok(era.is(5) && era.is('now')); assert.equal(era.written(), ''); assert.equal(era.currency, 'EUR'); assert.equal(g.i18n.currency, undefined);
  for (const [k, row] of Object.entries(NUMBERS)) assert.equal(era.number(k), row[4]);
  assert.throws(() => era.number('no.such'), RangeError); assert.equal(era.number('no.such', 3), 3); assert.throws(() => era.money('no'), RangeError); assert.throws(() => era.built('no'), RangeError);
  assert.equal(world.dress ?? null, null);
  g.systems.economy.add(400, 'x'); assert.deepEqual(g.parts().economy, { v: 1, money: 400 });
  assert.equal(postmark(1), '22·VI'); assert.equal(postmark(1, era), '22·VI');
});

test('to 1987 and back: the systems are built anew, the purse is changed at the bank', async () => {
  const g = page(); const { era } = g;
  g.systems.economy.add(100, 'x');
  assert.equal(await era.set('1987'), true);
  assert.equal(g.game.built, 1); assert.equal(g.era, era, 'the state outlasts the systems');
  assert.deepEqual([era.year, era.month, era.day, era.weekday, era.part, era.id], [1987, 6, 12, 5, 1, '1987']);
  assert.equal(era.written(), '12 Jun 1987'); g.i18n.lang = 'pt'; assert.equal(era.written(), '12 jun 1987');
  assert.equal(postmark(9, era), '12·VI');
  assert.equal(g.systems.economy.money, 20048); assert.equal(g.systems.economy.currency, 'PTE'); assert.equal(g.i18n.currency, 'PTE');
  assert.equal(era.number('traffic.density'), 0.6); assert.equal(era.money('fines')[1], 1500); assert.equal(era.built('marina'), false);
  assert.deepEqual(g.log.map((e) => [e.year, e.part, e.id, e.before.id]), [[1987, 1, '1987', 'now']]);
  assert.equal(await era.set('1987-10-19'), false, 'within the part nothing is built'); assert.equal(g.game.built, 1); assert.equal(era.month, 10); assert.equal(g.systems.economy.money, 20048);
  assert.equal(await era.set(5), true); assert.equal(era.id, 'now'); assert.equal(g.systems.economy.money, 100); assert.equal(world.dress, null);
});

test('the change to the euro, without anything built', async () => {
  const g = page(); await g.era.set('2001-12-31'); g.systems.economy.add(200482, 'x'); const built = g.game.built;
  assert.equal(g.era.part, 2); await g.era.set(3);
  assert.equal(g.game.built, built); assert.equal(g.systems.economy.money, 1000); assert.equal(g.era.currency, 'EUR');
  await assert.rejects(g.era.set('1987-13-01'), RangeError);
  await g.era.set('now');
});

test('the calendar goes on with the days, and stands still at the end of a part', async () => {
  const g = page(); g.time.day = 4; await g.era.set('1987'); assert.equal(g.era.day, 12);
  g.time.day = 6; assert.equal(g.era.day, 14); assert.equal(g.era.weekday, 0); assert.equal(g.era.written(), '14 Jun 1987');
  g.time.day = 5000; assert.equal(dateOf(g.era.today), '1989-06-13');
  await g.era.set('now');
});

test('spoken sums', async () => {
  const g = page(); assert.equal(g.era.spoken(1000), 'one conto'); assert.equal(g.era.spoken(25000), '25 contos'); assert.equal(g.era.spoken(2500), '2.5 contos'); assert.equal(g.era.spoken(150), '150 paus');
});

test('saving: a page that starts from a save of 1987 is in 1987 before any other system looks', async () => {
  const g = page(); await g.era.set('1987-10-19'); g.time.day = 3; g.systems.economy.add(5000, 'x'); const systems = g.parts();
  assert.deepEqual(systems.era, { v: 1, day: dayOf('1987-10-21'), at: 3 }); assert.deepEqual(systems.economy, { v: 1, money: 5000, currency: 'PTE' });
  await g.era.set('now');
  const h = page({ systems }); h.time.day = 3;
  assert.equal(h.game.built, 0, 'nothing is built twice'); assert.equal(dateOf(h.era.today), '1987-10-21'); assert.equal(h.systems.economy.money, 5000);
  // Another save in the running game: of today, then of before there were years.
  await h.era.open({ v: 1, day: TODAY, at: 1 }); assert.equal(h.game.built, 1); assert.equal(h.era.id, 'now');
  await h.era.open({ v: 1, day: dayOf('1987-06-12'), at: 1 }); await h.era.open(undefined); assert.equal(h.era.id, 'now');
  // One that nobody had announced.
  h.apply({ era: { v: 1, day: dayOf('1996-06-12'), at: 1 } }); h.events.emit('game:ready', {}); await new Promise((r) => { setTimeout(r, 20); });
  assert.equal(h.era.id, '1996'); assert.equal(h.game.built, 4); await h.era.set('now');
  for (const bad of [{ v: 2, day: 1, at: 1 }, { v: 1, day: 'x', at: 1 }, { v: 1, day: -90000, at: 1 }]) assert.throws(() => h.systems.era.deserialize(bad));
});

test('within the calendar of a part nothing is built and the money is the same: the date shown never says another town than the one that stands', async () => {
  const g = page();
  for (const p of PARTS.filter((o) => o.to)) {
    assert.deepEqual(masksOn(lastOf(p)), masksOn(dayOf(p.from)), p.id);
    await g.era.set(p.part); const { currency } = g.era; const was = MASKS.map((m) => g.era.built(m.id)); const { day } = g.time; g.time.day = 9000;
    assert.equal(dateOf(g.era.today), p.to); assert.deepEqual(masksOn(g.era.today).join(' '), g.era.dress.worn, p.id); assert.equal(g.era.convert(1000, currency), 1000); assert.deepEqual(MASKS.map((m) => g.era.built(m.id)), was); g.time.day = day;
  }
  await g.era.set('1999-08-06'); assert.equal(g.era.built('marina'), true, 'the story opens the marina'); assert.equal(dateOf(g.era.today), '1999-08-06');
  await g.era.set('now');
});

test('reading the year makes nothing new', async () => {
  const g = page(); const { era } = g; const RealDate = globalThis.Date; let made = 0;
  for (const year of ['now', '1987', '1996']) {
    await era.set(year); const read = () => { void era.year; void era.id; void era.part; void era.weekday; void era.currency; era.is(1); era.written(); era.number('peds.density'); era.built('marina'); return era._date; }; const first = read();
    globalThis.Date = class extends RealDate { constructor(...a) { super(...a); made++; } };
    try { for (let i = 0; i < 1000; i++) assert.equal(read(), first); assert.equal(made, 0, year); g.time.day++; read(); assert.ok(made <= 1, 'once at midnight'); } finally { globalThis.Date = RealDate; made = 0; }
  }
  await era.set('now');
});

test('the game stands still behind the card, until it begins to fade', async () => {
  const g = page(); const change = g.era.set('1987'); assert.equal(g.game.held, 1, 'from the first moment'); await change;
  g.systems.era.frame(3.1); assert.equal(g.game.held, 1); g.systems.era.frame(0.2); assert.equal(g.game.held, 0); g.systems.era.frame(0.6);
  await g.era.set('1987-10-19'); assert.equal(g.game.held, 0, 'no card within a part');
  const { reinit } = g.game; g.game.reinit = async () => { throw new Error('no'); }; await assert.rejects(g.era.set('now')); assert.equal(g.game.held, 0, 'nor after a change that failed');
  g.game.reinit = reinit; const back = g.era.set('now'); assert.equal(g.game.held, 1); await back; g.systems.era.frame(4); assert.equal(g.game.held, 0);
});
