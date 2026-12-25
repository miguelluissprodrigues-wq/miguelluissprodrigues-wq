/** A growing list of vertex indices in one typed array that is kept: a list of plain numbers for every piece of a tile would be megabytes of garbage. Three-free. */
export class IndexList {
  constructor(capacity = 6144) {
    this.array = new Uint32Array(capacity);
    this.length = 0;
  }

  _room(n) {
    if (this.length + n <= this.array.length) return;
    const next = new Uint32Array(Math.max(2 * this.array.length, this.length + n));
    next.set(this.array);
    this.array = next;
  }

  /** One index, three or six, as the `push` of an array. */
  push(a, b, c, d, e, f) {
    if (this.length + 6 > this.array.length) this._room(6);
    const { array } = this;
    const n = this.length;
    array[n] = a;
    if (b === undefined) return this.length = n + 1;
    array[n + 1] = b;
    array[n + 2] = c;
    if (d === undefined) return this.length = n + 3;
    array[n + 3] = d;
    array[n + 4] = e;
    array[n + 5] = f;
    return this.length = n + 6;
  }

  /** Append all of another list. */
  append(other) {
    this._room(other.length);
    this.array.set(other.array.subarray(0, other.length), this.length);
    this.length += other.length;
  }

  clear() {
    this.length = 0;
  }

  /** The indices so far: the list's own memory, true until it is written again. */
  view() {
    return this.array.subarray(0, this.length);
  }

  /** A copy, in 16 bits where `vertices` allows it. */
  copy(vertices) {
    return vertices > 65535 ? this.array.slice(0, this.length) : Uint16Array.from(this.view());
  }
}
