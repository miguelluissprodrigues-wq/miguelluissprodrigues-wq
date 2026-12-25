/** Money, distances, clock and compass in the words of a language (GAME_DESIGN 7.1). `i18n` is `ctx.i18n`. Pure. */
const NB = '\u00a0';

/** Whole escudos as they were written: `5 000$00`, in both languages. */
function escudos(n) { return (n < 0 ? '\u2212' : '') + String(Math.abs(n)).replace(/\B(?=(\d{3})+$)/g, NB) + '$00'; }

/**
 * `€1,250` in English, `1 250 €` in Portuguese; escudos (`5 000$00`) in the years that had them.
 * @param {string} [currency] `'EUR'` | `'PTE'`; default the one of the year that is played, which `era` puts there
 */
export function money(i18n, value, currency = i18n.currency) {
  const n = Math.round(value) || 0;
  if (currency === 'PTE') return escudos(n);
  if (i18n.lang === 'pt') return i18n.number(n) + NB + '€';
  return n < 0 ? '\u2212€' + i18n.number(-n) : '€' + i18n.number(n);
}

/** With its sign: `+€400`, `+400 €`. */
export const gain = (i18n, value) => (value > 0 ? '+' : '') + money(i18n, value);

/** `350 m`, `1.2 km`, `1,2 km`. */
export function distance(i18n, metres) {
  if (metres < 995) return i18n.number(Math.round(metres / 10) * 10) + NB + 'm';
  return i18n.number(metres / 1000, metres < 99500 ? 1 : 0) + NB + 'km';
}

const two = (n) => String(n).padStart(2, '0');

/** Hours 0…24 as `18:04`. */
export function clock(hours) {
  const m = Math.floor((((hours % 24) + 24) % 24) * 60 + 1e-6);
  return two(Math.floor(m / 60) % 24) + ':' + two(m % 60);
}

/** Seconds as `02:41`, rounded up. */
export function timer(seconds) {
  const s = Math.max(0, Math.ceil(seconds - 1e-6));
  return two(Math.floor(s / 60)) + ':' + two(s % 60);
}

/** Letters of the eight points, from north clockwise. */
export const POINTS = { en: ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'], pt: ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'] };

/** An angle in −π…π. */
export const wrap = (a) => a - 2 * Math.PI * Math.floor((a + Math.PI) / (2 * Math.PI));

/** Compass bearing from one point to another, radians. */
export const bearing = (x0, z0, x1, z1) => Math.atan2(x1 - x0, z0 - z1);
