/** Which of the voices that a browser brings suits a language and a speaker. Pure. */

export function hashString(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; }

// Given names by which the systems call their voices; what is not here counts as neither.
const WOMEN = /female|joana|catarina|in[eê]s|fernanda|raquel|h[eé]lia|luciana|francisca|kate|serena|martha|stephanie|sonia|libby|maisie|hazel|susan|fiona|moira|karen|samantha|zira|jenny|aria|victoria/i;
const MEN = /\bmale|joaquim|duarte|cristiano|felipe|ant[oó]nio|daniel|arthur|oliver|ryan|thomas|george|james|alex|fred|david|mark|guy|gordon|aaron/i;
/** Voices made as jokes, or that only spell. */
const ODD = /albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|eddy|flo\b|grandma|grandpa|reed|rocko|sandy|shelley|espeak|compact/i;

const ORDER = { pt: ['pt-pt', 'pt'], en: ['en-gb', 'en-ie', 'en-au', 'en'] };

/** The voices of the best kind of this language that there are: European Portuguese before any other, British before any English. @param {{ name: string, lang: string }[]} list */
export function voicesFor(list, lang) {
  const of = (v) => v.lang.replace('_', '-').toLowerCase();
  for (const want of ORDER[lang] ?? [lang]) {
    const all = list.filter((v) => of(v) === want || of(v).startsWith(want + '-')); if (!all.length) continue;
    const good = all.filter((v) => !ODD.test(v.name)); return good.length ? good : all;
  }
  return [];
}

export const sexOf = (name) => (WOMEN.test(name) ? 'f' : MEN.test(name) ? 'm' : null);

/**
 * One of them for somebody, and the pitch that makes it his.
 * @param {{ name: string, lang: string }[]} voices from `voicesFor` @param {{ who: string, pitch: number, female: boolean }} who
 */
export function suit(voices, who) {
  if (!voices.length) return null;
  const sex = who.female ? 'f' : 'm'; const same = voices.filter((v) => sexOf(v.name) === sex); const open = same.length ? same : voices.filter((v) => !sexOf(v.name)); const from = open.length ? open : voices;
  const voice = from[hashString(who.who) % from.length]; const is = sexOf(voice.name);
  // A woman's voice for a man is lowered, a man's for a woman raised.
  const shift = is && is !== sex ? (sex === 'm' ? 0.72 : 1.35) : 1;
  return { voice, pitch: Math.min(1.8, Math.max(0.4, who.pitch * shift)) };
}
