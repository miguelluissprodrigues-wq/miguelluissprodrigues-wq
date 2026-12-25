/** What a line is before anybody speaks it: how long it takes, where its syllables are, how it is cut for the display. Pure. */
import { paginate } from '../../ui/hud/words.js';

/** Letters a second of a voice at pace 1, and the s that a stop takes. */
const PACE = { en: 15.2, pt: 14.4 };
const STOP = { ',': 0.16, ';': 0.2, ':': 0.2, '.': 0.34, '!': 0.34, '?': 0.34, '…': 0.4 };
/** How far each vowel opens the mouth. */
const OPEN = { a: 1, e: 0.62, i: 0.34, o: 0.74, u: 0.38, y: 0.34 };
const SHUT = 'bmp';                       // the lips meet
export const STEPS = 128;                 // entries of the table of a line, at least one for each letter of what is usual

const plain = (c) => c.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** s that the line takes by the count of its letters. @param {string} text @param {'en'|'pt'} lang @param {number} [rate] */
export function secondsOf(text, lang, rate = 1) {
  let stops = 0; for (let i = 0; i < text.length - 1; i++) stops += STOP[text[i]] ?? 0;
  return 0.2 + (text.length / (PACE[lang] ?? PACE.en) + stops) / rate;
}

/**
 * Where the mouth is while the line is spoken: a table over the share of its time, and which letter is spoken when.
 * @returns {{ open: Float32Array, until: Float32Array }} `open`: STEPS + 1 values 0…1; `until[i]`: share of the time after letter i
 */
export function shapeOf(text, lang) {
  const pace = PACE[lang] ?? PACE.en; const n = text.length; const until = new Float32Array(n); const want = new Float32Array(n); let sum = 0;
  for (let i = 0; i < n; i++) {
    const c = plain(text[i]); const v = OPEN[c];
    // A second vowel in a row belongs to the same syllable; an "e" that ends an English word is silent.
    want[i] = v === undefined ? (SHUT.includes(c) || /[^a-z0-9]/.test(c) ? 0 : /[0-9]/.test(c) ? 0.6 : 0.16) : lang === 'en' && c === 'e' && !/[a-z]/i.test(text[i + 1] ?? ' ') ? 0.1 : v;
    sum += (v === undefined ? 0.8 : 1.35) / pace + (i < n - 1 ? STOP[text[i]] ?? 0 : 0); until[i] = sum;
  }
  for (let i = 0; i < n; i++) until[i] /= sum || 1;
  const open = new Float32Array(STEPS + 1); let i = 0;
  for (let k = 0; k < STEPS; k++) { const at = (k + 0.5) / STEPS; while (i < n - 1 && until[i] < at) i++; open[k] = n ? want[i] : 0; }
  // Lips have weight; both ends are shut.
  let last = 0; for (let k = 0; k <= STEPS; k++) { const next = open[Math.min(k + 1, STEPS)]; const now = open[k]; open[k] = 0.22 * last + 0.56 * now + 0.22 * next; last = now; }
  open[0] = 0; open[STEPS] = 0;
  return { open, until };
}

/** The mouth at a share of the line. */
export function openAt(open, share) {
  if (!(share > 0) || share >= 1) return 0;
  const f = share * STEPS; const i = Math.floor(f); return open[i] + (open[i + 1] - open[i]) * (f - i);
}

/** Pages of at most `room` letters, and the share of the time after which each is over. @returns {{ text: string, until: number }[]} */
export function pagesOf(text, room, until) {
  let at = 0;
  return paginate(text, (part) => part.length <= room).map((page, i, all) => { at = i === all.length - 1 ? text.length : Math.min(text.indexOf(page, at) + page.length, text.length); return { text: page, until: i === all.length - 1 ? Infinity : until[at - 1] ?? 1 }; });
}

/** Pieces of at most `most` letters that end where a sentence does, for engines that cut long ones. */
export function piecesOf(text, most = 170) { return text.length <= most ? [text] : paginate(text, (part) => part.length <= most); }
