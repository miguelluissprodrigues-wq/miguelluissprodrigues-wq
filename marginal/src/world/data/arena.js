/**
 * Short-lived points, lists and records out of memory that is kept. Building a house makes some thousand of them, and made anew they were most of what
 * the garbage collector had to do while driving. What an arena gives is valid until its `reset`: a job has one of its own for what must outlive a `yield`,
 * and there is one for everybody (`temp`) for what does not. `FREE` has the same methods and makes everything anew, for results that somebody keeps.
 *
 * A function that takes an arena must set every number of what it gets. Lists have the length they were asked for and must keep it.
 */

const LONGEST = 64;                                 // items of the longest list that is kept
const MOST = 6000;                                  // of one sort; more are made anew, so that a forgotten `reset` costs garbage and not memory

export class Arena {
  /** @param {boolean} [kept] false: nothing is ever used again */
  constructor(kept = true) {
    this.kept = kept;
    this.twos = [];
    this.n2 = 0;
    this.threes = [];
    this.n3 = 0;
    this.fours = [];
    this.n4 = 0;
    this.lists = Array.from({ length: LONGEST + 1 }, () => []);
    this.used = new Int32Array(LONGEST + 1);
    this.flats = Array.from({ length: LONGEST + 1 }, () => []);
    this.flatsUsed = new Int32Array(LONGEST + 1);
    this.sorts = [];                                // by the number of the sort: records, and how many are in use
    this.taken = new Int32Array(256);
    this.stack = [];
    this.top = 0;
  }

  /** Everything given so far may be given again. */
  reset() {
    this.n2 = 0;
    this.n3 = 0;
    this.n4 = 0;
    this.used.fill(0);
    this.flatsUsed.fill(0);
    this.taken.fill(0);
    this.top = 0;
  }

  two(a, b) {
    if (!this.kept || this.n2 >= MOST) return [a, b];
    const k = this.n2++;
    if (k === this.twos.length) this.twos.push([0.5, 0.5]);
    const p = this.twos[k];
    p[0] = a;
    p[1] = b;
    return p;
  }

  three(a, b, c) {
    if (!this.kept || this.n3 >= MOST) return [a, b, c];
    const k = this.n3++;
    if (k === this.threes.length) this.threes.push([0.5, 0.5, 0.5]);
    const p = this.threes[k];
    p[0] = a;
    p[1] = b;
    p[2] = c;
    return p;
  }

  four(a, b, c, d) {
    if (!this.kept || this.n4 >= MOST) return [a, b, c, d];
    const k = this.n4++;
    if (k === this.fours.length) this.fours.push([0.5, 0.5, 0.5, 0.5]);
    const p = this.fours[k];
    p[0] = a;
    p[1] = b;
    p[2] = c;
    p[3] = d;
    return p;
  }

  /** A list of n things, all of them still to be set. */
  list(n) {
    if (!this.kept || n > LONGEST || this.used[n] >= MOST) return new Array(n);
    const lists = this.lists[n];
    const k = this.used[n]++;
    if (k === lists.length) lists.push(new Array(n));
    else if (lists[k].length !== n) lists[k] = new Array(n);
    return lists[k];
  }

  /** A list of n numbers with fractions, all of them still to be set. */
  flat(n) {
    if (!this.kept || n > LONGEST || this.flatsUsed[n] >= MOST) return new Array(n).fill(0.5);
    const lists = this.flats[n];
    const k = this.flatsUsed[n]++;
    if (k === lists.length) lists.push(Array.from({ length: n }, () => 0.5));
    return lists[k];
  }

  /** Lists whose length shows at the end: `const from = arena.top; arena.push(x)…; const list = arena.since(from)`. One within the other, not crossed. */
  push(thing) {
    if (this.top === this.stack.length) this.stack.push(thing);
    else this.stack[this.top] = thing;
    this.top++;
  }

  since(from) {
    const n = this.top - from;
    const list = this.list(n);
    for (let i = 0; i < n; i++) list[i] = this.stack[from + i];
    this.top = from;
    return list;
  }

  /** A record of a `sort`, with the values it had when it was last used. */
  of(kind) {
    if (!this.kept) return kind.make();
    const { id } = kind;
    const all = this.sorts[id] ||= [];
    if (this.taken[id] >= MOST) return kind.make();
    const k = this.taken[id]++;
    if (k === all.length) all.push(kind.make());
    return all[k];
  }
}

let sorts = 0;
/** A sort of record. `make()` gives one with every field; numbers that are not whole start at 0.5, or the first of them moves the record in memory. */
export const sort = (make) => ({ id: sorts++, make });

/** For what lives no longer than the slice of a job: whoever begins a slice resets it. */
export const temp = new Arena();

/** Makes everything anew. */
export const FREE = new Arena(false);

/** `Math.hypot(x, y)` to the last bit, without the list it makes: which of two equal walls carries the chimney hangs on that bit. */
export function hypot(x, y) {
  const a = Math.abs(x);
  const b = Math.abs(y);
  const most = a > b ? a : b;
  if (!(most > 0)) return a + b;
  const p = (a / most) * (a / most);
  const q = b / most;
  const add = q * q - ((0 + p) - 0 - p);
  return Math.sqrt(p + add) * most;
}
