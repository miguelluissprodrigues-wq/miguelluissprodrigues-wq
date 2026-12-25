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

/** Knobs in the text of the sources: `register({ id: 'a.b', …, saves: [null, …] })`, however it is broken into lines. */
function knobsIn(text) {
  const found = [];
  for (const m of text.matchAll(/register\??\.?\(\{\s*id: '([a-z]+\.[a-zA-Z]+)'/g)) {
    const at = text.indexOf('saves: [null', m.index); assert.ok(at > 0, m[1] + ' says what it saves');
    let depth = 0; let levels = 1;                             // one more than there are commas at the top level of the list
    for (let i = at + 7; i < text.length; i++) { const c = text[i]; if ('[{('.includes(c)) depth++; else if (']})'.includes(c)) { if (--depth === 0) break; } else if (c === ',' && depth === 1 && /\S/.test(text.slice(i + 1).match(/^\s*(.)/)[1].replace(']', ' '))) levels++; }
    found.push([m[1], levels]);
  }
  return found;
}

test('no registered knob is missing from the ladder, and the ladder names none that does not exist', async () => {
  const all = new Map();
  for (const e of await readdir(SRC, { recursive: true, withFileTypes: true })) {
    if (!e.isFile() || !e.name.endsWith('.js')) continue;
    for (const [id, levels] of knobsIn(await readFile(join(e.parentPath, e.name), 'utf8'))) all.set(id, levels);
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
