/** Every knob that any system registers has its place in the ladder of the pace keeper, and every place has a knob. */
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { ORDER, Knobs } from '../../src/core/gfx/knobs.js';
import { wireKnobs } from '../../src/core/gfx/wiring.js';
import { lampKnob, LAMP_REACH } from '../../src/player/lamps.js';

const SRC = fileURLToPath(new URL('../../src/', import.meta.url));

/** Where the bracket that opens at `at` closes; strings are passed over. */
function closing(text, at) {
  let depth = 0; let quote = '';
  for (let i = at; i < text.length; i++) {
    const c = text[i]; if (quote) { if (c === '\\') i++; else if (c === quote) quote = ''; continue; }
    if ('\'"`'.includes(c)) quote = c; else if ('[{('.includes(c)) depth++; else if (']})'.includes(c) && --depth === 0) return i;
  }
  throw new Error('a bracket that never closes');
}
/** The top-level fields of an object literal, `{ name: text }`. */
function fieldsOf(literal) {
  const out = {}; let from = 1;
  for (let i = 1; i < literal.length; i++) {
    const c = literal[i];
    if ('[{('.includes(c)) i = closing(literal, i); else if ('\'"`'.includes(c)) { while (literal[++i] !== c) if (literal[i] === '\\') i++; } else if (c === ',' || i === literal.length - 1) { const m = literal.slice(from, i).match(/^\s*(\w+)\s*:\s*([\s\S]*?)\s*$/); if (m) out[m[1]] = m[2]; from = i + 1; }
  }
  return out;
}
/**
 * Knobs in the text of a source: every call of `register` on `knobs`, or on a name that was given it, however it is written. One that cannot be read is an error, not a gap: the test
 * would no longer see it. Whatever says what it `saves` without being registered in sight is one, too.
 */
function knobsIn(text, name = 'text') {
  const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[\s;{}(,])\/\/.*$/gm, '$1');
  const given = [...code.matchAll(/(\w+)\s*=\s*[\w.?]*\bknobs\s*(?=[;,)])|\bknobs\s*:\s*(\w+)[^{}()]*\}\s*=/g)].map((m) => m[1] ?? m[2]); const found = [];
  for (const m of code.matchAll(new RegExp(`\\b(?:${['knobs', ...given].join('|')})\\s*(?:\\?\\.|\\.)\\s*register\\s*(?:\\?\\.)?\\s*\\(`, 'g'))) {
    const at = m.index + m[0].length; const arg = code.slice(at).match(/^\s*/)[0].length + at;
    const o = code[arg] === '{' ? fieldsOf(code.slice(arg, closing(code, arg) + 1)) : {}; const id = o.id?.match(/^(['"`])([a-z]+\.[a-zA-Z]+)\1$/)?.[2];
    assert.ok(id && o.saves?.startsWith('['), `${name}: a knob is registered that this test cannot read: write it as register({ id: '…', …, saves: [null, …] }): ${code.slice(m.index, at + 60)}`);
    let levels = 1; const list = o.saves.replace(/,\s*\]$/, ']'); for (let i = 1; i < list.length - 1; i++) if ('[{('.includes(list[i])) i = closing(list, i); else if (list[i] === ',') levels++;
    found.push([id, levels]);
  }
  assert.equal((code.match(/\bsaves\s*:\s*\[\s*null/g) ?? []).length, found.length, `${name}: something says what a knob saves, and no call that this test sees registers it`);
  return found;
}

test('the reader of the sources: any way to write a registration is read or refused, none is passed over', () => {
  const rest = "label: 'a', levels: ['b', 'c'], start: { low: 0 }, saves: [null, { reads: 1, share: 0.1 }], apply() {}";
  for (const code of [`knobs.register({ id: 'x.y', ${rest} })`, `ctx.gfx?.knobs?.register?.({\n  system: 'x', id: 'x.y', ${rest},\n})`, `gfx.knobs.register({ id: "x.y", ${rest} })`, `const keeper = ctx.gfx.knobs; keeper.register({ ${rest}, id: 'x.y' })`, `const { knobs: k } = ctx.gfx; k.register({ id: 'x.y', ${rest} })`]) assert.deepEqual(knobsIn(code), [['x.y', 2]], code);
  for (const code of [`const o = { id: 'x.y', ${rest} }; knobs.register(o)`, `knobs.register({ id: name, ${rest} })`, `put({ id: 'x.y', ${rest} })`, 'knobs.register(make())']) assert.throws(() => knobsIn(code), assert.AssertionError, code);
  assert.deepEqual(knobsIn("i18n.register('knobs', {}); // knobs.register(o)\n/* knobs.register(o) */"), []);
});

test('no registered knob is missing from the ladder, and the ladder names none that does not exist', async () => {
  const all = new Map();
  for (const e of await readdir(SRC, { recursive: true, withFileTypes: true })) {
    if (!e.isFile() || !e.name.endsWith('.js') || ['wiring.js', 'knobs.js'].includes(e.name)) continue;                                  // the wiring runs, below; `knobs.js` is what it registers with
    for (const [id, levels] of knobsIn(await readFile(join(e.parentPath, e.name), 'utf8'), e.name)) all.set(id, levels);
  }
  for (const id of ['peds.people', 'police.units', 'combat.blood', 'characters.near', 'characters.fine', 'flora.grass', 'streets.reach', 'vehicles.light']) assert.ok(all.has(id), 'found in the sources: ' + id);
  assert.equal(all.get('peds.people'), 3); assert.equal(all.get('police.units'), 2);
  const wired = { register: (o) => { if (!all.has(o.id)) all.set(o.id, o.levels.length); } };
  wireKnobs({ systems: {}, events: { on() {} }, debug: { cmd: {} } }, {}, wired);
  const steps = [...all].flatMap(([id, n]) => Array.from({ length: n - 1 }, (_, i) => `${id}:${i + 1}`));
  assert.deepEqual(steps.filter((id) => !ORDER.includes(id)), [], 'named in ORDER of src/core/gfx/knobs.js');
  assert.deepEqual(ORDER.filter((id) => !steps.includes(id)), [], 'every place has a knob');
  assert.equal(new Set(ORDER).size, ORDER.length);
  for (const id of ORDER) { const [knob, level] = id.split(':'); if (level > 1) assert.ok(ORDER.indexOf(`${knob}:${level - 1}`) < ORDER.indexOf(id), id + ' after the level before it'); }
});

test('the light of lamps on the road: shorter on its step, for the present tier only, and as it was when the knob goes', () => {
  const table = { low: { beam: 70 }, medium: { beam: 90 }, high: { beam: 120 } };
  const ctx = { config: { quality: 'medium', get: () => undefined }, i18n: { register() {} } }; const knobs = new Knobs(ctx); ctx.gfx = { knobs };
  const off = lampKnob(ctx, table); assert.deepEqual(knobs.steps('medium').map((s) => s.id), ['vehicles.light:1']);
  knobs.shed(new Map([['vehicles.light', 1]])); assert.deepEqual([table.low.beam, table.medium.beam, table.high.beam], [70, 90 * LAMP_REACH[1], 120]);
  knobs.apply({ again: true }); assert.equal(table.medium.beam, 90 * LAMP_REACH[1], 'the same again changes nothing');
  ctx.config.quality = 'high'; knobs.apply(); assert.deepEqual([table.medium.beam, table.high.beam], [90, 120 * LAMP_REACH[1]]);
  off(); assert.equal(table.high.beam, 120); assert.deepEqual(knobs.steps('high'), []);
});
