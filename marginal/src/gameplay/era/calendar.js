/** Days, dates and parts. Pure. A date is a string `'1987-06-12'`; a day is a whole number, 0 = 1 January 1970. */
import { PARTS } from '../../content/eras.js';

const DAY = 86400000;

/** @param {string} date `'1987-06-12'` @returns {number} its day; no such date: `RangeError` */
export function dayOf(date) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const t = m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : NaN;
  if (!Number.isFinite(t) || new Date(t).toISOString().slice(0, 10) !== date) throw new RangeError('era: no such date: ' + String(date));
  return t / DAY;
}

export const dateOf = (day) => new Date(day * DAY).toISOString().slice(0, 10);

/** @returns {{ year, month, day, weekday }} month 1…12, weekday 0 (Sunday) … 6 */
export function split(day) {
  const d = new Date(day * DAY);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), weekday: d.getUTCDay() };
}

// Worked out once: the year is read in every frame.
const FIRST = PARTS.map((p) => dayOf(`${p.from.slice(0, 4)}-01-01`));
const LAST = PARTS.map((p) => (p.to ? dayOf(p.to) : Infinity));

/** The part a day belongs to: the last one that has begun; the years between two parts belong to the earlier. Before the first: the first. */
export function partOf(day) {
  let i = PARTS.length - 1; while (i > 0 && day < FIRST[i]) i--;
  return PARTS[i];
}

/** The last day that the calendar of a part reaches; `Infinity`: it goes on. @param {object} part of `PARTS` */
export const lastOf = (part) => LAST[part.part - 1];

/**
 * What somebody may say for a date: `'1987-06-12'`, a part (1…5), its id (`'1987'`, `'now'`), or `{ year, month, day }` (the first of the
 * month or the year when the rest is left out). @returns {number} day
 */
export function toDay(it) {
  const p = PARTS.find((q) => q.part === it || q.id === it);
  if (p) return dayOf(p.from);
  if (typeof it === 'string') return dayOf(it);
  if (it && Number.isInteger(it.year)) return dayOf([String(it.year), ...[it.month ?? 1, it.day ?? 1].map((n) => String(n).padStart(2, '0'))].join('-'));
  throw new RangeError('era: no such date: ' + String(it));
}

/** The first day of the present part, as every new game had it before there were years. */
export const TODAY = dayOf(PARTS[PARTS.length - 1].from);
