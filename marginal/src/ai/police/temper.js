/** Who an officer is, and what he does with an answer. Pure, three-free. */
import { TEMPERS, WORDS } from '../../content/police.js';

const NAMES = Object.keys(TEMPERS);
/** 0…1 out of whole numbers, always the same. */
export function part(a, b = 0) { let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35); h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15; return (h >>> 0) / 4294967296; }
const word = (s) => { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; };

/** The temper of somebody of the force. @param {string} kind @param {number} seed of his figure @returns {'book'|'easy'|'nervous'|'bent'} */
export function temperOf(kind, seed) {
  let r = part(seed, word(kind));
  for (const n of NAMES) { r -= TEMPERS[n].share; if (r < 0) return n; }
  return NAMES[0];
}

/** Chance that talking helps. @param {{ temper: string, offence: string|null, known: boolean, out?: boolean }} c */
export function chance({ temper, offence, known, out = false }) {
  return Math.max(0.03, Math.min(0.95, TEMPERS[temper].talk - (offence ? WORDS[offence] ?? 0.2 : 0) - (known ? WORDS.known : 0) - (out ? WORDS.out : 0)));
}

/**
 * What comes of an answer.
 * @param {object} c `answer` 'papers' | 'talk' | 'money'; `temper`; `offence` a key of CRIMES or null (a check); `known` the force remembers him; `spared` this offence still stays with a word; `stolen` vehicle;
 *   `pocket` a firearm put away, on foot; `giver` has paid this officer before; `out` he has left the car unasked
 * @param {() => number} random
 * @returns {{ act: 'pass'|'warn'|'fine'|'bribed'|'raise'|'hold', line: string, times?: number }} `line`: a key of `police.talk.<temper>`; `times`: the fine, so many times; `hold`: it is an arrest, by the bar
 */
export function judge(c, random) {
  const T = TEMPERS[c.temper]; const { answer, offence } = c;
  if (answer === 'money') {
    if (c.temper === 'bent') return { act: 'bribed', line: c.giver ? 'again' : 'take', times: c.giver ? 0.6 : 1 };
    return { act: 'raise', line: 'refuse' };
  }
  const talked = answer === 'talk' && random() < chance(c);
  if (talked) return { act: offence ? 'warn' : 'pass', line: 'talkYes' };
  if (c.stolen) return { act: 'hold', line: 'stolen' };
  if (c.pocket && random() < T.look) return { act: 'fine', line: 'pocket', times: offence ? 2 : 1 };
  if (!offence) return c.known && answer === 'talk' ? { act: 'warn', line: 'warn' } : { act: 'pass', line: 'pass' };
  if (answer === 'talk') return c.spared ? { act: 'warn', line: 'warn' } : { act: 'fine', line: 'talkNo', times: 1 };
  return c.spared || random() < T.mercy ? { act: 'warn', line: 'warn' } : { act: 'fine', line: 'fine', times: 1 };
}

/** The most that papers or words can cost him, in fines of the smallest offence: what the card has to say before he answers. @param {{ offence: string|null, spared: boolean, pocket: boolean, stolen?: boolean }} c as for `judge` */
export function worst({ offence, spared, pocket, stolen = false }) { return stolen ? 0 : pocket ? (offence ? 2 : 1) : offence && !spared ? 1 : 0; }

/** Tempers of everybody else, as those of officers: out of ten, four go by the book, three and a half take it easy, two are nervous, half a one can be bought. */
export function mood(seed) { const r = part(seed, 77); return r < 0.4 ? 'book' : r < 0.75 ? 'easy' : r < 0.95 ? 'nervous' : 'bent'; }

const BOLT = { book: 0.12, easy: 0.18, nervous: 0.55, bent: 0.4 };
/**
 * How somebody answers when the player's lamp, or his voice, tells him to stop: the guilty weigh it, by what they carry, his name and how boxed in they are.
 * @param {{ temper: string, load: number, boxed?: boolean, standing?: number }} c `load` 0…1 @param {() => number} random @returns {{ how: 'stops'|'waits'|'runs', after: number }} `after`: s until he does it
 */
export function answerLamp({ temper, load, boxed = false, standing = 40 }, random) {
  const run = load > 0 ? BOLT[temper] * (0.5 + load) * (boxed ? 0.35 : 1) * (1.25 - standing / 200) : temper === 'nervous' ? 0.03 : 0;
  if (random() < run) return { how: 'runs', after: 0.8 + 1.4 * random() };
  return random() < (load > 0 ? 0.45 : 0.18) ? { how: 'waits', after: 4 + 3 * random() } : { how: 'stops', after: 0.6 + 1.8 * random() };
}

/**
 * What somebody has with him: always the same for the same person in the same hours. @param {{ seed: number, hours: number, type?: string, wild?: boolean, foot?: boolean }} c `hours` since the beginning of the game; `type` of vehicle; `wild`: by the dunes
 * @returns {{ id: 'goods'|'cash'|'blade'|'firearm', worth: number }[]} `worth` 0…1
 */
export function carries({ seed, hours, type = '', wild = false, foot = false }) {
  const hour = ((hours % 24) + 24) % 24; const night = hour >= 23 || hour < 5; const block = Math.floor(hours / 6); const big = /van|pickup|truck/.test(type);
  if (/taxi|bus/.test(type)) return part(seed, block) < 0.01 ? [{ id: 'goods', worth: 0.2 }] : [];
  const odds = foot ? (night ? 0.16 : 0.05) : 0.04 + (night ? 0.12 : 0) + (big ? (night ? 0.2 : 0.05) : 0) + (wild && night ? 0.24 : 0);
  if (part(seed, block) >= odds) return [];
  const r = part(seed, block + 5000); const worth = 0.15 + 0.85 * part(seed, block + 9000) * (big ? 1 : 0.6);
  return [{ id: r < 0.62 ? 'goods' : r < 0.8 ? 'cash' : r < 0.93 ? 'blade' : 'firearm', worth }];
}
