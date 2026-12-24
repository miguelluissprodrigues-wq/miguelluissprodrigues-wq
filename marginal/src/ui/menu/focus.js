/**
 * Which entry of a menu the four directions lead to. Pure, unit-tested in Node: from every entry every other one can be reached, and
 * no press leads nowhere for good (tests/unit/ui.menu.test.mjs walks the graph of every screen).
 *
 * Entries stand in `columns` columns. `flow: 'column'`: the first column is filled first (the menu on a low screen); `'row'`: line by line.
 */
export const DIRECTIONS = ['up', 'down', 'left', 'right'];

/**
 * @param {number} count entries @param {number} index the present one @param {'up'|'down'|'left'|'right'} dir
 * @param {{ columns?: number, flow?: 'column'|'row' }} [o]
 * @returns {number} the next one; the same one when a direction means nothing there
 */
export function step(count, index, dir, { columns = 1, flow = 'column' } = {}) {
  if (count < 2) return 0;
  const by = dir === 'down' || dir === 'right' ? 1 : -1;
  const vertical = dir === 'up' || dir === 'down';
  const next = (index + by + count) % count;
  if (columns < 2) return vertical ? next : index;
  const along = flow === 'column' ? vertical : !vertical;            // the way the entries are read
  if (along) return next;
  const leap = flow === 'column' ? Math.ceil(count / columns) : columns;
  const to = index + by * leap;
  if (to >= 0 && to < count) return to;
  // A short last column or line: its last entry; at the edge the present one stays.
  const line = Math.floor(index / leap);
  return by > 0 && line < Math.floor((count - 1) / leap) ? count - 1 : index;
}

/** Everything that can be reached from an entry. @returns {Set<number>} */
export function reach(count, from, o) {
  const seen = new Set([from]);
  const queue = [from];
  while (queue.length) {
    const i = queue.pop();
    for (const d of DIRECTIONS) {
      const j = step(count, i, d, o);
      if (!seen.has(j)) { seen.add(j); queue.push(j); }
    }
  }
  return seen;
}

/** The direction a set of menu actions asks for, or null. @param {(action: string) => boolean} acts */
export const directionOf = (acts) => (acts('menuDown') ? 'down' : acts('menuUp') ? 'up' : acts('menuRight') ? 'right' : acts('menuLeft') ? 'left' : null);
