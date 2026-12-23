/** Slot ranges in a fixed array: first fit, neighbours merge on release (three-free). */
export class SlotAllocator {
  /** @param {number} capacity number of slots */
  constructor(capacity) {
    this.capacity = capacity;
    /** Free ranges [start, count], ascending. */
    this.free = capacity > 0 ? [[0, capacity]] : [];
    this.used = 0;
    /** Slots asked for and not granted since the start. */
    this.dropped = 0;
  }

  /**
   * Take `n` slots. When no range is long enough the longest one is given: check `count`.
   * @returns {{ start: number, count: number }}
   */
  alloc(n) {
    if (!(n > 0)) return { start: 0, count: 0 };
    let at = -1;
    for (let i = 0; i < this.free.length; i++) {
      if (this.free[i][1] >= n) {
        at = i;
        break;
      }
      if (at < 0 || this.free[i][1] > this.free[at][1]) at = i;
    }
    if (at < 0) {
      this.dropped += n;
      return { start: 0, count: 0 };
    }
    const range = this.free[at];
    const count = Math.min(n, range[1]);
    const start = range[0];
    if (count === range[1]) this.free.splice(at, 1);
    else {
      range[0] += count;
      range[1] -= count;
    }
    this.used += count;
    this.dropped += n - count;
    return { start, count };
  }

  /** Give a range back. An empty range is ignored; one that is (partly) free already throws. */
  release({ start, count }) {
    if (!count) return;
    let i = 0;
    while (i < this.free.length && this.free[i][0] < start) i++;
    const prev = this.free[i - 1];
    const next = this.free[i];
    if ((prev && prev[0] + prev[1] > start) || (next && start + count > next[0]) || start + count > this.capacity) {
      throw new RangeError(`slots ${start}+${count} are not in use`);
    }
    this.used -= count;
    const joinPrev = prev && prev[0] + prev[1] === start;
    const joinNext = next && start + count === next[0];
    if (joinPrev && joinNext) {
      prev[1] += count + next[1];
      this.free.splice(i, 1);
    } else if (joinPrev) prev[1] += count;
    else if (joinNext) {
      next[0] = start;
      next[1] += count;
    } else this.free.splice(i, 0, [start, count]);
  }

  /** One past the highest slot in use: how many instances have to be drawn. */
  get top() {
    const last = this.free[this.free.length - 1];
    return last && last[0] + last[1] === this.capacity ? last[0] : this.capacity;
  }
}
