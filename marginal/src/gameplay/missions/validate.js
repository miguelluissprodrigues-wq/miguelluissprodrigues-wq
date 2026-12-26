/**
 * Checks missions before anybody plays them: verbs and what they are given, anchors, people, vehicles, words in both languages, steps nobody reaches, vehicles that would be missing after
 * a restart. Three-free. Runs at boot in development and in the unit tests.
 */
import { CARE, CLAUSES } from './clauses.js';
import { nextOf, stateAt } from './run.js';
import { VIA } from './talk.js';
import { THING_NAMES } from './names.js';
import { VERBS } from './verbs.js';

const COMMON = ['id', 'do', 'text', 'say', 'vehicles', 'drivers', 'actors', 'gone', 'begin', 'end', 'checkpoint', 'world', 'hints', 'next', 'quiet', 'caption', 'keep', 'flags', 'things', 'stage'];
const TOP = ['id', 'number', 'chapter', 'part', 'lead', 'date', 'picture', 'after', 'pay', 'start', 'police', 'unlocks', 'closes', 'clock', 'vehicles', 'steps', 'bonus', 'fails', 'radio'];
const DRIVER = { at: 'object', tail: 'number', lamp: 'number', dark: 'boolean' };
const WEATHER = ['clear', 'cloudy', 'overcast', 'fog', 'rain'];
const SPOT = { anchor: 'anchor', kerb: 'anchor', lane: 'anchor', toward: 'anchor', shore: 'anchor', from: 'anchor', sand: 'anchor', on: 'number', aside: 'number', behind: 'number', right: 'number', ahead: 'number', face: 'number', reach: 'number', r: 'number', loose: 'boolean' };
const DATE = /^(19|20)\d\d-[01]\d-[0-3]\d$/; const FAILS = ['strayed', 'wrecked', 'caught', 'struck', 'down', 'arrested'];
const own = (o, k) => Boolean(o) && Object.hasOwn(o, k);

/** Flat keys of nested strings. */
export function flat(node, prefix = '', out = new Map()) {
  for (const [k, v] of Object.entries(node ?? {})) if (v && typeof v === 'object') flat(v, prefix + k + '.', out); else out.set(prefix + k, v);
  return out;
}

/**
 * @param {object[]} missions
 * @param {{ flags?: object, anchor: (id: string) => boolean, strings: { en: object, pt: object }, cast: object, vehicleTypes: object, hints: object }} env `strings`: nested, with the namespaces `missions` and `dialogue` on top
 * @returns {{ mission: string, step: string|null, message: string }[]}
 */
export function validate(missions, env) {
  const found = []; const en = flat(env.strings.en); const pt = flat(env.strings.pt);
  const ids = new Set(); const readers = []; const written = new Map();
  for (const m of missions) {
    let step = null;
    const bad = (message) => found.push({ mission: m.id, step, message });
    const text = (key) => { if (typeof key !== 'string') { bad(`no text: ${key}`); return; } if (!en.has(key)) bad(`no English text: ${key}`); if (!pt.has(key)) bad(`no Portuguese text: ${key}`); };
    const lines = (list) => { for (const q of [].concat(list)) {
      if (q && typeof q === 'object') {
        for (const k of Object.keys(q)) if (!['line', 'voice', 'by', 'is'].includes(k)) bad(`a line knows no ${k}`); if (q.voice !== undefined && !VIA.includes(q.voice)) bad(`voice ${q.voice}`);
        if (q.by !== undefined || q.is !== undefined) variant(q);
      }
      const l = q && typeof q === 'object' ? q.line : q; const at = String(l).indexOf('.'); const who = String(l).slice(0, at); if (at < 1) { bad(`not a line: ${l}`); continue; } if (!own(env.cast, who)) bad(`nobody of the cast: ${who}`); text(`dialogue.${m.id}.${l}`); } };
    /** Another line after an answer: only where the table of the flags says so, only for its answers, and with the built line for whoever never gave one. */
    const variant = (q) => {
      const f = env.flags?.[q.by]; if (!env.flags) { for (const l of Object.values(q.is ?? {})) lines(l); return; } if (!f) { bad(`no such flag: ${q.by}`); return; } if (!f.line || f.line.mission !== m.id || f.line.step !== step || f.line.says !== q.line) bad(`${q.by} is read where the table of the flags does not say so`);
      readers.push(q.by); for (const [answer, l] of Object.entries(q.is ?? {})) { if (!f.values.includes(answer)) bad(`${q.by} has no answer ${answer}`); lines(l); }
    };
    const anchor = (id) => { if (!env.anchor(id)) bad(`no such anchor: ${id}`); };
    const spot = (s) => {
      if (typeof s === 'string') { anchor(s); return; }
      if (!s || typeof s !== 'object') { bad(`not a place: ${s}`); return; }
      if (own(s, 'from') && !own(s, 'toward')) bad('a way leads nowhere');
      if (!['anchor', 'kerb', 'lane', 'shore', 'behind', 'from', 'sand'].some((k) => own(s, k))) bad(`a place without an anchor: ${JSON.stringify(s)}`);
      for (const [k, v] of Object.entries(s)) { if (!SPOT[k]) bad(`a place knows no ${k}`); else if (SPOT[k] === 'anchor') anchor(v); else if (typeof v !== SPOT[k]) bad(`${k} of a place is no ${SPOT[k]}`); }
    };
    const vehicle = (k) => { if (!own(m.vehicles, k)) bad(`no such vehicle: ${k}`); };
    const actor = (a) => { if (!own(env.cast, a)) bad(`nobody of the cast: ${a}`); };
    const put = (p) => { if (!p || typeof p !== 'object') { bad('no place to begin again'); return; } if (p.at) spot(p.at); else if (!p.in) bad('begins again nowhere'); for (const [k, s] of Object.entries(p.vehicles ?? {})) { vehicle(k); spot(s); } if (p.in && !own(p.vehicles, p.in)) bad(`begins again in ${p.in}, which is not put there`); world(p); };
    const world = (w) => { if (w.time !== undefined && !(w.time >= 0 && w.time < 24)) bad(`time ${w.time}`); if (w.weather !== undefined && !WEATHER.includes(w.weather)) bad(`weather ${w.weather}`); if (w.heat !== undefined && !(w.heat >= 0 && w.heat <= 5)) bad(`heat ${w.heat}`); if (w.traffic !== undefined && !(w.traffic >= 0 && w.traffic <= 4)) bad(`traffic ${w.traffic}`); };
    const kinds = {
      spot, vehicle, driver: vehicle, actor, text, line: lines, lines, put,
      step: (id) => { if (!m.steps.some((q) => q.id === id)) bad(`leads to no step: ${id}`); }, side: (v) => { if (!['left', 'right'].includes(v)) bad(`side ${v}`); }, look: (v) => { if (v !== 'stop') bad(`look ${v}`); },
      steps: (l) => { for (const id of l) if (!m.steps.some((q) => q.id === id)) bad(`leads to no step: ${id}`); }, spots: (l) => l.forEach(spot), drivers: (l) => l.forEach(vehicle),
      number: (v) => { if (!Number.isFinite(v)) bad(`no number: ${v}`); }, boolean: (v) => { if (typeof v !== 'boolean') bad(`neither true nor false: ${v}`); },
      by: (v) => { if (!['foot', 'any'].includes(v)) bad(`by ${v}`); }, care: (v) => { if (!own(CARE, v)) bad(`no such care: ${v}`); }, item: (v) => { if (!['crate', 'folder'].includes(v)) bad(`no such thing: ${v}`); }, flag: (v) => { if (!/^[a-z][\w-]*$/i.test(v)) bad(`not a flag: ${v}`); },
      guards: (l) => l.forEach((g) => { (g.route ?? []).forEach(spot); if (!(g.route?.length > 0) || !(g.range > 0) || !(g.angle > 0)) bad('a guard needs route, range and angle'); }),
      options: (l) => { if (!(l?.length > 1)) bad('a choice needs two options'); for (const q of l ?? []) { text(q.text); if (q.then && q.then !== 'end' && !m.steps.some((s) => s.id === q.then)) bad(`leads to no step: ${q.then}`); } },
      par: (p) => { spot(p.from); (p.to ?? []).forEach(spot); if (!(p.factor > 0) || !p.to?.length) bad('par needs to and factor'); },
    };
    const args = (o, table, allowed = []) => {
      for (const [name, kind] of Object.entries(table)) { if (own(o, name)) kinds[kind.replace('!', '')](o[name]); else if (kind.endsWith('!')) bad(`${o.do} needs ${name}`); }
      for (const k of Object.keys(o)) if (k !== 'do' && !own(table, k) && !allowed.includes(k)) bad(`${o.do} knows no ${k}`);
    };

    for (const k of Object.keys(m)) if (!TOP.includes(k)) bad(`a mission knows no ${k}`);
    if (m.part !== undefined && !(m.part >= 1 && m.part <= 5)) bad(`part ${m.part}`); if (m.lead !== undefined && !['street', 'badge'].includes(m.lead)) bad(`lead ${m.lead}`); if (m.date !== undefined && !DATE.test(m.date)) bad(`date ${m.date}`); if (m.part < 5 && !m.date) bad('a mission of the past needs a date');
    for (const [k, v] of Object.entries(m.fails ?? {})) { if (!FAILS.includes(k)) bad(`nothing fails as ${k}`); text(v); }
    if (m.radio) lines(m.radio); if (m.clock !== undefined && !(m.clock > 0 && m.clock <= 1)) bad(`clock ${m.clock}`);
    if (!/^[a-z][a-z0-9_]*$/.test(m.id ?? '')) bad(`not an id: ${m.id}`);
    if (ids.has(m.id)) bad('this id is there twice'); ids.add(m.id);
    for (const k of ['title', 'told']) text(`missions.${m.id}.${k}`);
    for (const id of m.after ?? []) if (!missions.some((q) => q.id === id)) bad(`comes after no mission: ${id}`);
    if (!m.start?.at) bad('starts nowhere'); else { spot(m.start.at); if (m.start.who) actor(m.start.who); }
    for (const [k, v] of Object.entries(m.vehicles ?? {})) { if (!own(env.vehicleTypes, v.type)) bad(`${k} is of no known type: ${v.type}`); text(v.name); }
    if (!(m.pay >= 0)) bad(`pay ${m.pay}`);
    if (![undefined, true, false, 'calm'].includes(m.police)) bad(`police ${m.police}`);
    for (const b of m.bonus ?? []) { text(b.text); if (!(b.money > 0)) bad('a bonus without money'); if (b.clause ? !(b.least > 0) || !m.steps.some((s) => own(s.begin, b.clause)) : !(b.under > 0)) bad(`a bonus nobody can judge: ${b.text}`); }
    for (const u of m.unlocks ?? []) text(`missions.unlock.${u}`);
    if (!m.steps?.length) { bad('no steps'); continue; }
    if (!m.steps[0].checkpoint) { step = m.steps[0].id; bad('the first step needs a checkpoint'); }

    const seen = new Set();
    for (const s of m.steps) {
      step = s.id;
      if (!/^[a-z][\w]*$/i.test(s.id ?? '')) bad('a step needs an id');
      if (seen.has(s.id)) bad('this step id is there twice'); seen.add(s.id);
      const V = VERBS[s.do];
      if (!own(VERBS, s.do)) { bad(`no such verb: ${s.do}`); continue; }
      args(s, V.args, COMMON);
      if (!s.quiet) text(`missions.${m.id}.${s.id}`);
      if (s.say) lines(s.say); if (s.caption) text(s.caption); if (s.checkpoint) put(s.checkpoint); if (s.world) world(s.world);
      for (const h of s.hints ?? []) if (!own(env.hints, h)) bad(`no such hint: ${h}`);
      for (const [k, at] of Object.entries(s.vehicles ?? {})) { vehicle(k); spot(at); }
      for (const [k, d] of Object.entries(s.drivers ?? {})) { vehicle(k); spot(d.at); for (const [n, v] of Object.entries(d)) if (typeof v !== DRIVER[n] && !(n === 'at' && typeof v === 'string')) bad(`a driver knows no such ${n}`); }
      for (const [k, a] of Object.entries(s.actors ?? {})) { actor(k); if (env.cast[k]?.voice) bad(`${k} is only a voice`); if (a.in) vehicle(a.in); else if (a.out) vehicle(a.out); else if (!a.trail) spot(a.at); for (const q of Object.keys(a)) if (!['at', 'in', 'seat', 'walk', 'out', 'trail'].includes(q)) bad(`${k} knows no ${q}`); }
      for (const k of s.gone ?? []) if (!own(m.vehicles, k) && !THING_NAMES.includes(k)) actor(k);
      for (const [k, t] of Object.entries(s.things ?? {})) { if (!THING_NAMES.includes(k)) bad(`no such thing: ${k}`); spot(t.at ?? t); if (t.after !== undefined && !(t.after > 0)) bad(`after ${t.after}`); }
      if (s.stage) { for (const k of Object.keys(s.stage)) if (!['crime', 'drive'].includes(k)) bad(`stage knows no ${k}`); if (s.stage.crime) { spot(s.stage.crime.at); if (s.stage.crime.npc !== true) bad('a staged crime is never his: npc'); } for (const [k, way] of Object.entries(s.stage.drive ?? {})) { vehicle(k); way.forEach(spot); } }
      if (s.checkpoint?.date !== undefined && !DATE.test(s.checkpoint.date)) bad(`date ${s.checkpoint.date}`);
      if (own(s, 'within') !== own(s, 'else')) bad('within and else belong together'); if (s.comes && !(s.vehicle && s.side)) bad('whoever comes needs vehicle and side'); if (s.do === 'talk' && !s.comes && (s.vehicle || s.side)) bad('vehicle and side are for whoever comes');
      const writes = [...Object.entries(s.flags ?? {}), ...(s.do === 'choice' ? s.options.map((q) => [s.flag, q.id]) : [])];
      for (const [name, answer] of writes) {
        const flag = `${m.id}.${name}`; const f = env.flags?.[flag]; if (!written.has(flag)) written.set(flag, new Set()); written.get(flag).add(answer);
        if (env.flags && m.part && !f) bad(`${flag} is not in the table of the flags`); else if (f && !f.values.includes(answer)) bad(`${flag} has no answer ${answer}`);
      }
      for (const c of Object.values(s.begin ?? {})) { if (!own(CLAUSES, c.do)) bad(`no such clause: ${c.do}`); else args(c, CLAUSES[c.do].args); }
      if (s.next && s.next !== 'end' && !m.steps.some((q) => q.id === s.next)) bad(`leads to no step: ${s.next}`);
    }
    if (m.steps.some((s) => !own(VERBS, s.do))) continue;

    // The ways through: who is reached, and what is there when he arrives.
    const reached = new Set(); const there = new Map(); const queue = [[0, new Set()]];
    let ends = false;
    while (queue.length) {
      const [i, had] = queue.shift();
      if (Number.isNaN(i)) continue;
      if (i >= m.steps.length) { ends = true; continue; }
      const s = m.steps[i];
      // Everything a later step uses must be there after a restart, too.
      const now = new Set(s.checkpoint ? Object.keys(s.checkpoint.vehicles ?? {}) : had);
      if (s.do === 'cut') for (const k of Object.keys(s.to?.vehicles ?? {})) now.add(k);
      for (const k of [...Object.keys(s.vehicles ?? {}), ...Object.keys(s.drivers ?? {})]) now.add(k);
      const key = [...now].sort().join();
      if (there.get(i)?.has(key)) continue;
      if (!there.has(i)) there.set(i, new Set()); there.get(i).add(key);
      reached.add(i); step = s.id;
      const uses = [s.vehicle, s.target, ...(Array.isArray(s.from) ? s.from : []), ...(s.rivals ?? []), ...Object.values(s.begin ?? {}).map((c) => c.vehicle), ...Object.values(s.actors ?? {}).map((a) => a.in ?? a.out), ...Object.keys(s.stage?.drive ?? {})].filter((k) => typeof k === 'string');
      for (const k of uses) if (!now.has(k)) bad(`${k} is not there${s.checkpoint ? ' after a restart' : ''}`);
      for (const n of nextOf(m, i)) queue.push([n, now]);
    }
    m.steps.forEach((s, i) => { if (!reached.has(i)) { step = s.id; bad('nobody ever comes to this step'); } });
    step = null;
    if (!ends) bad('it has no end');
    for (const i of reached) {
      const s = m.steps[i]; step = s.id;
      try {
        const { actors, clauses } = stateAt(m, s.id);
        if (s.with && !own(actors, s.with) && !own(s.actors, s.with)) bad(`${s.with} is not there`);
        for (const e of s.end ?? []) if (!own(clauses, e)) bad(`ends what has not begun: ${e}`);
      } catch (error) { bad(error.message); }
    }
  }
  if (env.flags) inherit(missions, env.flags, written, readers, found);
  return found;
}

/** The rule of inheritance (STORY 4.9): one choice a mission writes one flag; a flag is read as at most one number, one stance and one line, and has a default. */
function inherit(missions, flags, written, readers, found) {
  const bad = (mission, message) => found.push({ mission, step: null, message }); const stances = new Set();
  for (const [id, f] of Object.entries(flags)) {
    if (!f.values.includes(f.other)) bad(f.mission, `${id} has no default`);
    for (const by of [f.number, f.stance?.by]) for (const answer of Object.keys(by ?? {})) if (!f.values.includes(answer)) bad(f.mission, `${id} has no answer ${answer}`);
    for (const figures of Object.values(f.number ?? {})) if (Object.keys(figures).length !== 1) bad(f.mission, `${id} moves more than one figure`);
    if (f.stance) { if (stances.has(f.stance.of)) bad(f.mission, `two flags for ${f.stance.of}`); stances.add(f.stance.of); }
    if (Array.isArray(f.line)) bad(f.mission, `${id} is read by more than one line`);
    const mine = missions.find((m) => m.id === f.mission); if (!mine) continue;                       // not in the catalogue yet
    if (!id.startsWith(f.mission + '.')) bad(f.mission, `${id} belongs to another mission`);
    for (const v of f.values) if (!written.get(id)?.has(v)) bad(f.mission, `nothing answers ${id} with ${v}`);
    const n = readers.filter((r) => r === id).length; if (n > 1) bad(f.mission, `${id} is read by ${n} lines`); if (f.line && !n && missions.some((m) => m.id === f.line.mission)) bad(f.mission, `no line reads ${id}`);
  }
  for (const m of missions) if (m.part) { const n = [...written.keys()].filter((k) => k.startsWith(m.id + '.')).length; if (n > 1) bad(m.id, `${n} flags for one mission`); }
}
