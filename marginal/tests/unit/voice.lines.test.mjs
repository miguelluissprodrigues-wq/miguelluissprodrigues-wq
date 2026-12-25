/** Text, casting and the choice of the browser's voices: pure parts of `voice`. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Casting, whois } from '../../src/audio/voice/casting.js';
import { sexOf, suit, voicesFor } from '../../src/audio/voice/names.js';
import { STEPS, openAt, pagesOf, piecesOf, secondsOf, shapeOf } from '../../src/audio/voice/text.js';
import { ACQUAINTANCES } from '../../src/content/acquaintances.js';
import { DIALOGUE } from '../../src/content/dialogue/index.js';
import { makePerson } from '../../src/characters/person.js';
import { CAST } from '../../src/content/missions/cast.js';
import { APART, LOCALS, OFFICERS, OFFICERS_WOMEN, PASSERS, REGULARS } from '../../src/content/voices.js';

test('everybody of the cast and every local has a voice that both engines can take', () => {
  for (const id of Object.keys(CAST)) assert.ok(REGULARS[id], id); for (const { id } of ACQUAINTANCES) assert.ok(LOCALS[id], id); assert.ok(REGULARS.inspector, 'the second lead');
  const all = { ...REGULARS, ...LOCALS, ...OFFICERS, ...Object.fromEntries(Object.entries(OFFICERS_WOMEN).map(([k, q]) => [k + '.woman', q])) }; for (const [i, v] of [...Object.entries(all), ...[...PASSERS.men, ...PASSERS.women].entries()]) { assert.ok(['buttery', 'airy', 'glassy', 'rounded'].includes(v.host), i); assert.ok(v.rate >= 0.7 && v.rate <= 1.5 && v.pitch >= 0.5 && v.pitch <= 1.7, i); }
  const leads = [REGULARS.tico, REGULARS.inspector]; for (const [id, v] of Object.entries(REGULARS)) for (const l of leads) if (l !== v) assert.ok(l.host !== v.host || Math.abs(l.rate - v.rate) >= APART.rate, `${id} sounds like a lead`);
});

test('nobody in a mission sounds like anybody else there, even when the engine reads all voices alike', () => {
  for (const [mission, people] of Object.entries(DIALOGUE.pt)) {
    const c = new Casting(); const heard = Object.keys(people).map((by) => ({ by, ...c.voice({ by }, 0) }));
    for (const a of heard) for (const b of heard) if (a.by < b.by) assert.ok(Math.abs(a.rate - b.rate) >= APART.rate - 1e-9, `${mission}: ${a.by} ${a.rate} and ${b.by} ${b.rate}`);
  }
});

test('casting: who is who, the same person the same voice, strangers side by side two voices', () => {
  assert.equal(whois('activities.who.celeste.name').id, 'local.celeste'); assert.equal(whois('Tico', 'tico').voice, REGULARS.tico); assert.ok(whois('police.name.foot').police);
  const c = new Casting(); const a = c.voice({ speaker: 'peds.passerby', seed: 5, person: { female: true } }, 0); assert.equal(c.voice({ speaker: 'peds.passerby', seed: 5, person: { female: true } }, 3), a); assert.ok(a.female);
  for (let s = 6; s < 11; s++) { const d = new Casting(); const p = d.voice({ speaker: 'peds.passerby', seed: s, person: { female: true } }, 0); const q = d.voice({ speaker: 'peds.passerby', seed: s + 40, person: { female: true } }, 1); assert.ok(Math.abs(p.rate - q.rate) >= APART.rate - 1e-9); }
  const bent = new Casting().voice({ speaker: 'police.name.patrol', temper: 'bent' }, 0); assert.equal(bent.host, OFFICERS.bent.host);
  const drawn = new Set(); for (let s = 0; s < 40; s++) drawn.add(new Casting().voice({ speaker: 'police.name.patrol', seed: s }, 0).rate); assert.equal(drawn.size, 4, 'all four tempers');
});

test('a policewoman has a woman\'s voice, a policeman a man\'s: every preset of the police, every temper', () => {
  assert.deepEqual(Object.keys(OFFICERS_WOMEN), Object.keys(OFFICERS));
  for (const preset of ['policePatrol', 'policeFoot', 'policeTraffic', 'policeDetective', 'policeIntervention']) {
    const speaker = 'police.name.' + preset.slice(6).toLowerCase(); let women = 0;
    for (let seed = 0; seed < 200; seed++) { const person = makePerson({ seed, preset }); women += person.female; for (const temper of [undefined, ...Object.keys(OFFICERS)]) assert.equal(new Casting().voice({ speaker, kind: 'police', person, seed, temper }, 0).female, person.female, `${preset} ${seed} ${temper}`); }
    assert.ok(women > 10 && women < 190, `${preset}: ${women} women`);
  }
  const c = new Casting(); assert.equal(c.voice({ speaker: 'police.name.foot', seed: 1, person: { female: false } }, 0).female, false); assert.equal(c.voice({ speaker: 'police.name.foot', seed: 1, person: { female: true } }, 1).female, true);
});

test('whoever has a voice of his own keeps it when a stranger spoke before him: the stranger makes room', () => {
  for (let seed = 0; seed < 200; seed++) for (const by of ['tico', 'graca']) {
    const c = new Casting(); const o = { speaker: 'peds.passerby', seed, person: { female: seed % 2 === 1 } }; const first = c.voice(o, 0); const own = c.voice({ by }, 5);
    for (const key of ['host', 'rate', 'pitch']) assert.equal(own[key], REGULARS[by][key], `${by} after ${seed}`);
    const again = c.voice(o, 8); assert.equal(again.host, first.host); assert.ok(Math.abs(again.rate - own.rate) >= APART.rate - 1e-9); assert.ok(again.female !== own.female || Math.abs(again.pitch - own.pitch) >= APART.pitch - 1e-9);
  }
});

test('the browser: Portuguese of Portugal before any other, British before any English, no joke voices; a voice of the other sex is bent', () => {
  const v = (name, lang) => ({ name, lang }); const list = [v('Luciana', 'pt-BR'), v('Joana', 'pt_PT'), v('Samantha', 'en-US'), v('Rocko', 'en-GB'), v('Daniel', 'en-GB')];
  assert.deepEqual(voicesFor(list, 'pt').map((q) => q.name), ['Joana']); assert.deepEqual(voicesFor(list, 'en').map((q) => q.name), ['Daniel']); assert.deepEqual(voicesFor([v('Luciana', 'pt-BR')], 'pt').map((q) => q.name), ['Luciana']); assert.deepEqual(voicesFor([v('Hans', 'de-DE')], 'en'), []);
  assert.equal(sexOf('Google UK English Female'), 'f'); assert.equal(sexOf('Google UK English Male'), 'm'); assert.equal(sexOf('Google português'), null);
  const man = suit([v('Joana', 'pt-PT')], { who: 'ze', pitch: 1, female: false }); assert.ok(man.pitch < 0.8); assert.equal(suit([v('Joana', 'pt-PT'), v('Joaquim', 'pt-PT')], { who: 'ze', pitch: 1, female: false }).voice.name, 'Joaquim'); assert.equal(suit([], { who: 'x', pitch: 1 }), null);
});

test('text: seconds, a mouth that opens on vowels and shuts at both ends, pages and pieces', () => {
  assert.ok(secondsOf('Finally! I have got forty lunches.', 'en') > 2 && secondsOf('Finally! I have got forty lunches.', 'en') < 4); assert.ok(secondsOf('Sim.', 'pt', 0.8) > secondsOf('Sim.', 'pt', 1.2));
  const s = shapeOf('Mamã, a água está calma.', 'pt'); assert.equal(s.open.length, STEPS + 1); assert.ok(s.open.every((x) => x >= 0 && x <= 1)); assert.ok(Math.max(...s.open) > 0.6); assert.equal(openAt(s.open, 0), 0); assert.equal(openAt(s.open, 1), 0); assert.ok(Math.abs(s.until.at(-1) - 1) < 1e-6);
  let turns = 0; for (let i = 1, up = false; i <= 100; i++) { const now = openAt(s.open, i / 101) > 0.4; if (now && !up) turns++; up = now; } assert.ok(turns >= 5 && turns <= 10, `${turns} openings for nine syllables`);
  const text = 'My dear, I\'ve been lending for forty years and nobody has gone to bed hungry. Ask a bank to say that.'; const p = pagesOf(text, 60, shapeOf(text, 'en').until); assert.equal(p.map((q) => q.text).join(' '), text); assert.ok(p.length >= 2 && p.every((q) => q.text.length <= 60)); assert.ok(p.every((q, i) => !i || q.until > p[i - 1].until)); assert.equal(p.at(-1).until, Infinity);
  assert.deepEqual(piecesOf('Short.'), ['Short.']); assert.ok(piecesOf('One sentence of words. '.repeat(20)).every((q) => q.length <= 170));
  assert.doesNotThrow(() => { shapeOf('', 'en'); shapeOf('…', 'pt'); });
});
