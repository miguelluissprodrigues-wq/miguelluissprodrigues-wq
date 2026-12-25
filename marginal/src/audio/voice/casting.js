/** Which voice somebody has, and that two people who talk with each other never sound the same. Pure. */
import { APART, LOCALS, OFFICERS, OFFICERS_WOMEN, PASSERS, REGULARS } from '../../content/voices.js';
import { hashString } from './names.js';

const MEMORY = 25;                        // s for which a voice that was heard is kept apart from others
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const TEMPERS = Object.keys(OFFICERS);

/** Who is meant: the key of `REGULARS`, or a text key of a system. @returns {{ id: string, voice: object|null, police: boolean }} */
export function whois(speaker, by) {
  if (by && Object.hasOwn(REGULARS, by)) return { id: by, voice: REGULARS[by], police: false };
  const s = String(speaker ?? ''); const local = /^activities\.who\.(\w+)\.name$/.exec(s)?.[1];
  if (local) return { id: 'local.' + local, voice: LOCALS[local] ?? null, police: false };
  if (Object.hasOwn(REGULARS, s)) return { id: s, voice: REGULARS[s], police: false };
  return { id: s || 'somebody', voice: null, police: s.startsWith('police.') };
}

const near = (key, a, others) => others.some((b) => Math.abs(a[key] - b[key]) < APART[key] - 1e-9 && (key === 'rate' || a.female === b.female));
const clash = (a, others) => near('rate', a, others) || near('pitch', a, others);
/** Moves pace and pitch by as little as sets them apart from the others. */
function spread(a, others) {
  for (const [key, low, high] of [['rate', 0.7, 1.5], ['pitch', 0.5, 1.7]]) { const from = a[key]; for (let i = 1; i < 20 && near(key, a, others); i++) a[key] = clamp(from + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * APART[key] * 0.5, low, high); }
  return a;
}

export class Casting {
  constructor() { this.heard = []; }

  /**
   * @param {{ speaker?: string, by?: string, kind?: string, person?: { female?: boolean }|null, seed?: number, temper?: string }} o @param {number} now s
   * @returns {{ who: string, host: string, rate: number, pitch: number, female: boolean }}
   */
  voice({ speaker, by, kind, person, seed, temper }, now) {
    const { id, voice, police } = whois(speaker, by); const who = voice || seed === undefined ? id : `${id}#${seed}`;
    const sex = person?.female;
    const known = this.heard.find((h) => h.who === who && (voice || sex === undefined || h.female === sex)); if (known && now - known.at < MEMORY * 4) { known.at = now; return known; }
    const n = hashString(who); let base = voice; let choice = null;
    if (!base && (police || kind === 'police')) base = (sex ? OFFICERS_WOMEN : OFFICERS)[Object.hasOwn(OFFICERS, temper ?? '') ? temper : TEMPERS[n % TEMPERS.length]];
    if (!base) { choice = (sex ?? n % 2 === 1) ? PASSERS.women : PASSERS.men; base = choice[(n >>> 3) % choice.length]; }
    const others = this.heard = this.heard.filter((h) => h.who !== who && now - h.at < MEMORY);
    let mine = { who, host: base.host, rate: base.rate, pitch: base.pitch, female: base.female, at: now, own: Boolean(voice) };
    // Whoever has a voice of his own keeps it, unless it is too near to another such voice: strangers make room for him.
    const beside = voice ? others.filter((h) => h.own) : others;
    if (choice) for (let i = 0; i < choice.length && clash(mine, beside); i++) { const b = choice[((n >>> 3) + i) % choice.length]; mine = { ...mine, host: b.host, rate: b.rate, pitch: b.pitch }; }
    spread(mine, beside); others.push(mine);
    if (voice) for (let i = 0; i < others.length - 1; i++) if (!others[i].own && clash(others[i], [mine])) others[i] = spread({ ...others[i] }, others.filter((h, k) => k !== i));
    return mine;
  }

  /** The same line again by somebody else: forget who was heard. */
  forget() { this.heard.length = 0; }
}
