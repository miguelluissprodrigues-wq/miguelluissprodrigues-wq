/** Words, numbers and glyphs of the interface in both languages. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { I18n } from '../../src/core/i18n.js';
import { CORE_STRINGS } from '../../src/core/strings.js';
import { AXES, BUTTONS, KEYS, PAD } from '../../src/core/input/bindings.js';
import { STRINGS } from '../../src/ui/strings.js';
import { bearing, clock, distance, gain, money, timer, wrap } from '../../src/ui/format.js';
import { LISTED, glyphsOf } from '../../src/ui/menu/pages.js';
import { postmark } from '../../src/ui/hud/papers.js';
import { Notes, paginate } from '../../src/ui/hud/words.js';
import { Papers } from '../../src/ui/hud/papers.js';
import { gearName } from '../../src/ui/hud/cluster.js';
import { isArmed, rounds } from '../../src/ui/hud/vitals.js';

const words = (lang) => {
  const i18n = new I18n({ lang });
  i18n.register('core', CORE_STRINGS);
  i18n.register('ui', STRINGS);
  return i18n;
};

test('every string is there in English and in Portuguese', async () => {
  const i18n = words('en');
  const root = new URL('../../src/ui/', import.meta.url);
  const files = (await readdir(root, { recursive: true })).filter((f) => f.endsWith('.js') && !f.startsWith('brand'));
  let asked = 0;
  for (const f of files) {
    const text = await readFile(new URL(f, root), 'utf8');
    for (const [, key] of text.matchAll(/'((?:ui|core)\.[\w.]*\w)'/g)) {
      if (/^ui\.(back|move|confirm|chart|page|mapUp)$/.test(key) || /^core\.(quality|language|sensitivity|invertY|newGame)$/.test(key)) continue;       // sounds, jobs, settings
      if (key.startsWith('core.title')) continue;                                                     // checked by the brand tests
      i18n.t(key);
      asked++;
    }
  }
  for (const context of Object.keys(LISTED)) for (const a of LISTED[context]) i18n.t('ui.action.' + a);
  assert.ok(asked > 40, 'found ' + asked);
  assert.deepEqual(i18n.missing(), []);
});

test('no Brazilian forms, and the placeholders agree', () => {
  const flat = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? flat(v, p + k + '.') : [[p + k, v]]));
  const pt = new Map(flat(STRINGS.pt));
  for (const [k, en] of flat(STRINGS.en)) assert.deepEqual((pt.get(k).match(/\{\w+\}/g) || []).sort(), (en.match(/\{\w+\}/g) || []).sort(), k);
  assert.doesNotMatch([...pt.values()].join(' '), /\b(tela|celular|você|salvar|configurações|ônibus|mouse|controle)\b/i);
});

test('money, distance and time per language', () => {
  const [en, pt] = [words('en'), words('pt')];
  assert.equal(money(en, 1250), '€1,250');
  assert.equal(money(pt, 1250), '1\u00a0250\u00a0€');
  assert.equal(money(en, -80), '\u2212€80');
  assert.equal(gain(en, 400), '+€400');
  assert.equal(gain(pt, 400), '+400\u00a0€');
  assert.equal(distance(en, 1234), '1.2\u00a0km');
  assert.equal(distance(pt, 1234), '1,2\u00a0km');
  assert.equal(distance(en, 347), '350\u00a0m');
  assert.equal(distance(en, 996), '1.0\u00a0km');
  assert.equal(clock(18 + 4 / 60), '18:04');
  assert.equal(clock(24.5), '00:30');
  assert.equal(clock(0), '00:00');
  assert.equal(timer(161), '02:41');
  assert.equal(timer(0.2), '00:01');
  assert.equal(timer(-3), '00:00');
  assert.equal(postmark(1), '22·VI');
  assert.equal(postmark(10), '1·VII');
});

test('bearings: north is −z, east +x', () => {
  assert.equal(bearing(0, 0, 0, -10), 0);
  assert.ok(Math.abs(bearing(0, 0, 10, 0) - Math.PI / 2) < 1e-12);
  assert.ok(Math.abs(wrap(3 * Math.PI) + Math.PI) < 1e-9 || Math.abs(wrap(3 * Math.PI) - Math.PI) < 1e-9);
});

test('the glyph table: every listed action has a key and, where one is bound, a pad button; all bound actions are listed', () => {
  for (const lang of ['en', 'pt']) {
    const { t } = words(lang);
    for (const [context, list] of Object.entries(LISTED)) for (const action of list) {
      const keys = glyphsOf(t, action, 'kbm', context);
      assert.ok(keys.length && keys.every((k) => k && !k.includes('.')), `${lang} ${context} ${action}: ${keys}`);
      for (const g of [...glyphsOf(t, action, 'gamepad', context), ...glyphsOf(t, action, 'touch', context)]) assert.ok(g && !/^(ui|core)\./.test(g), `${lang} ${context} ${action}: ${g}`);
    }
  }
  const { t } = words('en');
  assert.deepEqual(glyphsOf(t, 'enterExit', 'kbm', 'foot'), ['F']);
  assert.deepEqual(glyphsOf(t, 'enterExit', 'gamepad', 'foot'), ['Y']);
  assert.deepEqual(glyphsOf(t, 'attack', 'gamepad', 'foot'), ['RT']);
  assert.deepEqual(glyphsOf(t, 'handbrake', 'kbm', 'vehicle'), ['Space']);
  assert.deepEqual(['kbm', 'gamepad', 'touch'].map((d) => glyphsOf(t, 'attack', d, 'vehicle')), [['Left click'], ['B'], ['Weapon button']]);
  assert.deepEqual(['kbm', 'gamepad', 'touch'].map((d) => glyphsOf(t, 'weaponNext', d, 'vehicle')), [['X'], ['\u2192'], ['Small weapon button']]);
  assert.deepEqual(['kbm', 'gamepad', 'touch'].map((d) => glyphsOf(t, 'aim', d, 'vehicle')), [['Right click'], [], []], 'the pad has no button left, and the button for firing raises the weapon');
  assert.deepEqual(['kbm', 'gamepad', 'touch'].map((d) => glyphsOf(t, 'crouch', d, 'foot')), [['C'], ['R3'], ['Crouch']]);
  const skip = new Set(['debugToggle', 'phone', 'moveX']);
  for (const context of ['foot', 'vehicle']) for (const table of [KEYS, PAD]) {
    for (const bound of Object.keys(table[context])) {
      const name = bound.replace(/[+-]$/, '');
      if (name.startsWith('look') && name !== 'lookBack') continue;
      assert.ok(BUTTONS.includes(name) || AXES.includes(name));
      assert.ok(skip.has(name) || LISTED[context].includes(name), `${context}: ${name} is bound but not on the page`);
    }
  }
});

test('small words of the cluster and the weapon', () => {
  assert.deepEqual([-1, 0, 3].map(gearName), ['R', 'N', '3']);
  assert.equal(rounds({ id: 'pistol', clip: 12, reserve: 48 }), '12 · 48');
  assert.equal(rounds({ id: 'bat' }), '');
  assert.equal(isArmed({ id: 'fists' }), false);
  assert.equal(isArmed(null), false);
  assert.equal(isArmed({ id: 'bat' }), true);
});

test('a long line is cut into pages: whole words, nothing lost, at the end of a sentence where there is one', () => {
  const upTo = (n) => (part) => part.length <= n;
  assert.deepEqual(paginate('Short.', upTo(40)), ['Short.']);
  const line = 'Os documentos são genuínos, meu caro. A autoridade que os assina é que tem uma existência mais discutível.';
  for (const n of [12, 20, 40, 60, 80, 106]) {
    const pages = paginate(line, upTo(n));
    assert.equal(pages.join(' '), line);
    assert.ok(pages.every(upTo(n)), n + ': ' + pages.join('|'));
  }
  assert.equal(paginate(line, upTo(60))[0], 'Os documentos são genuínos, meu caro.');
  assert.deepEqual(paginate('um dois três quatro cinco seis', upTo(26)), ['um dois três', 'quatro cinco seis'], 'no lonely word');
  assert.deepEqual(paginate('Otorrinolaringologista sim', upTo(8)), ['Otorrinolaringologista', 'sim']);
  assert.deepEqual(paginate('', upTo(8)), ['']);
});

test('a note that is none is refused where it is given', () => {
  const add = (n) => Notes.prototype.add.call({ queue: [] }, n);
  for (const bad of [null, undefined, 'text', {}, { kind: 'info' }]) assert.throws(() => add(bad), TypeError);
  add({ text: 'x' });
  add({ amount: 5, text: '' });
});

test('papers stand in a queue: slips first, one open at a time, every promise answered', async () => {
  const log = [];
  /** The queue without its elements. */
  class Bare extends Papers {
    _showSlip(item) { log.push('slip ' + item.o.id); this.slip = { e: { remove() {} }, item, before: 1, wait: 0, leaving: 0 }; }
    _showPostal(item) { log.push('card ' + item.o.id); this.postal = { e: { remove() {}, classList: { add() {} } }, item, left: 6, failed: item.failed }; }
  }
  const p = Object.create(Bare.prototype);
  let popped = 0;
  const canvas = { style: {} };
  Object.assign(p, {
    ctx: { input: { push: () => () => { popped++; }, releaseLock() {}, device: 'touch' }, canvas, time: { scale: 1 }, game: {} },
    postal: null, slip: null, queue: [], _lift: 0, _cream: { classList: { add() {}, remove() {} }, remove() {} }, sound() {},
  });
  const told = [];
  const tell = (id) => (a) => { told.push([id, typeof a === 'function' ? 'lift' : a]); if (typeof a === 'function') a(); };
  const frames = async (n) => { for (let i = 0; i < n; i++) { p.frame(1 / 60); await null; } };
  const yes = (action) => p.drive((a) => a === action);
  p.post({ id: 'fail', failed: true }).then(tell('fail'));
  p.paper({ id: 1 }).then(tell(1));
  p.post({ id: 'good' }).then(tell('good'));
  p.paper({ id: 2 }).then(tell(2));
  assert.deepEqual(log, ['card fail', 'slip 1']);
  yes('confirm'); await frames(40);
  assert.deepEqual([log.at(-1), told], ['slip 2', [[1, 'lift']]]);
  yes('confirm'); await frames(40);
  assert.equal(log.at(-1), 'card fail');
  yes('back'); await frames(2);
  assert.equal(log.at(-1), 'card good');
  assert.equal(popped, 1, 'the dialog context is held until the last answer');
  await frames(6 * 60 + 2);
  assert.deepEqual(told, [[1, 'lift'], [2, 'lift'], ['fail', 'leave'], ['good', 'done']]);
  assert.equal(p.open, false);
  p.post({ id: 'a', failed: true }).then(tell('a')); p.post({ id: 'b' }).then(tell('b')); p.paper({ id: 3 }).then(tell(3));
  p.clear(); await null; await null;
  assert.deepEqual(told.slice(4).sort(), [[3, 'lift'], ['a', 'leave'], ['b', 'done']]);
});
