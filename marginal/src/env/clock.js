/** Clock arithmetic of the game day: 1 game hour is 2 real minutes. Three-free. */

/** Game hours per simulated second. */
export const HOURS_PER_SECOND = 1 / 120;

/**
 * Move `{ clock, day }` on by some hours; the day rolls over at midnight.
 * @param {{ clock: number, day: number }} time changed in place
 * @param {number} hours may be negative; the day never falls below 1
 * @returns {{ clock: number, day: number }} time
 */
export function addHours(time, hours) {
  let clock = time.clock + hours;
  const days = Math.floor(clock / 24);
  clock -= days * 24;
  if (clock >= 24) clock = 0;                      // rounding just below midnight
  time.clock = clock;
  time.day = Math.max(1, time.day + days);
  return time;
}

/** Whole hours passed when the clock went forward from `from` by `hours`: the values of `time:hour`. */
export function hoursPassed(from, hours) {
  const out = [];
  for (let h = Math.floor(from) + 1; h <= from + hours; h++) out.push(((h % 24) + 24) % 24);
  return out;
}
