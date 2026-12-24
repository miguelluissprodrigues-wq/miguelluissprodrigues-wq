/**
 * The book of hitches: single long frames, when they came, how long they were and what ran. They are loading, compiling and
 * uploads, not a slow GPU, and nothing is shed for them while they are rare (`pace.js`).
 */

const RECENT = 31;                                 // frames that say what is usual
const LEAST = 40;                                  // ms: shorter frames are no hitches
const TIMES = 2.4;                                 // … nor those under so many usual frames
const KEPT = 60;

/** Length over which a frame is a hitch where `usual` ms are usual. */
export const hitchOver = (usual) => Math.max(LEAST, TIMES * usual);

const now = () => performance.now();

export class Hitches {
  constructor() {
    /** The last ones: `{ t, ms, label }`, `t` in seconds of play. */
    this.list = [];
    this.count = 0;
    this._labels = new Map();
    this._times = new Float32Array(RECENT);
    this._sorted = new Float32Array(RECENT);
    this._n = 0;
    this._usual = 0;
    this._slice = { ms: 0, label: '' };
    /** What ran in the last three frames, in turns: the present one, the one before, the one before that. */
    this._work = [0, 1, 2].map(() => ({ slice: '', sliceMs: 0, script: 0, programs: 0, textures: 0, geometries: 0 }));
  }

  /** Time the slices of a scheduler: the longest of a frame names what ran. */
  watch(scheduler) {
    const own = scheduler._slice;
    if (typeof own !== 'function') return;
    scheduler._slice = (job) => {
      const from = now();
      own.call(scheduler, job);
      const ms = now() - from;
      if (ms > this._slice.ms) { this._slice.ms = ms; this._slice.label = job.label; }
    };
  }

  /**
   * End of a frame.
   * @param {number} raw s since the frame before began: that is the time which THAT frame took
   * @param {number} t s of play
   * @param {{ script: number, programs: number, textures: number, geometries: number }} work of the frame that ends now: ms of its
   *   script, and how many programs, textures and geometries there are after it
   * @returns {object|null} the hitch, if it was one
   */
  frame(raw, t, { script, programs, textures, geometries }) {
    const ms = raw * 1000;
    const n = this._n++;
    const usual = this._usual;
    this._times[n % RECENT] = ms;
    if (n % 8 === 7) this._usual = this._median();
    const older = this._work[(n + 1) % 3];
    const before = this._work[(n + 2) % 3];
    const w = this._work[n % 3];
    let hitch = null;
    if (n >= RECENT && ms > hitchOver(usual)) {
      const over = ms - usual;
      let label = 'other';                         // nothing of ours ran for long: the browser, the system, the driver
      if (before.sliceMs > over * 0.3) label = before.slice;
      else if (before.programs > older.programs) label = 'shaders';
      else if (before.textures > older.textures || before.geometries > older.geometries) label = 'uploads';
      else if (before.script > over * 0.5) label = 'script';
      hitch = { t, ms, label };
      this.count++;
      this.list.push(hitch);
      if (this.list.length > KEPT) this.list.shift();
      this._labels.set(label, (this._labels.get(label) || 0) + 1);
    }
    w.slice = this._slice.label;
    w.sliceMs = this._slice.ms;
    w.script = script;
    w.programs = programs;
    w.textures = textures;
    w.geometries = geometries;
    this._slice.ms = 0;
    this._slice.label = '';
    return hitch;
  }

  /** Median of the last frames, ms. */
  _median() {
    const n = Math.min(this._n, RECENT);
    this._sorted.fill(1e9);
    this._sorted.set(n < RECENT ? this._times.subarray(0, n) : this._times);
    return this._sorted.sort()[n >> 1];
  }

  /** @returns {[string, number][]} the commonest labels and how often */
  commonest(n = 3) {
    return [...this._labels].sort((a, b) => b[1] - a[1]).slice(0, n);
  }
}
