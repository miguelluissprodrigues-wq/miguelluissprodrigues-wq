/**
 * The sound bank: the table of all sounds, and the sample buffers made from it when they are first wanted.
 *
 * An entry of `SOUNDS`:
 *   make(sr, seed)  generator that returns the channels, `Float32Array[]`
 *   sr       sample rate it is made at, Hz; the browser converts while playing
 *   loop     true: endless
 *   bus      'player' | 'vehicles' | 'world' | 'ambience' | 'ui'
 *   gain     level at the distance `ref`
 *   ref, max  distance of full level and distance beyond which nothing is played, m
 *   flat     true: no place in the world
 *   priority 1…9: who keeps a voice when there are too few
 *   variants number of different takes; jitter: random share of the pitch
 */
import { hashString } from '../../core/hash.js';
import { ENGINES, renderEngine } from './engines.js';
import { INTERFACE } from './interface.js';
import { NATURE } from './nature.js';
import { ROAD } from './road.js';
import { TOWN } from './town.js';
import { BEGINNING, IDLE, NOW, SOON } from '../workshop.js';

export const SOUNDS = { ...ROAD, ...TOWN, ...NATURE, ...INTERFACE };

/** What nobody may miss in the first minute: his steps, the door, the starter, the horn, the tyres, the buttons of the menu. Ready before the loading screen goes, with the engine of the car that
 * stands there (`audio` asks for it at the same rank: it depends on the car and on the tier). */
export const BEGIN = ['step.hard', 'step.stone', 'door.open', 'door.close', 'starter', 'horn.car', 'roll.asphalt', 'skid.hard', 'ui.confirm', 'ui.move', 'ui.back'];

/** Made after those, in this order. What is dear and heard only in some places (a café, the shore) is not here. */
export const FIRST = [...BEGIN, 'gear', 'thump', 'pop', 'clatter', 'impact.light', 'impact.metal',
  'wind.car', 'surf', 'hum', 'wind', 'impact.heavy', 'roll.cobble', 'ui.postcard', 'gull', 'scrape'];

/**
 * Made after those, when there is time: the alarm, which has to go off at once, all other single sounds, and the dear beds of shore and cafés, which come sooner where the place
 * asks for them. One that is made only when it is asked for is silent the first time.
 */
export const NEXT = ['alarm', ...Object.keys(SOUNDS).filter((n) => !SOUNDS[n].loop && !FIRST.includes(n)), 'lap', 'murmur'];

/** What is wanted from the start: `[name, rank]`. */
export const STOCK = [...BEGIN.map((n) => [n, BEGINNING]), ...FIRST.slice(BEGIN.length).map((n) => [n, SOON]), ...NEXT.map((n) => [n, IDLE])];

/** Channels of one take, in slices. */
export function render(name, variant = 0) {
  const s = SOUNDS[name];
  if (!s) throw new RangeError('unknown sound: ' + name);
  return s.make(s.sr, (hashString(name) % 100000) + variant * 7 + 1);
}

/** Channels → `AudioBuffer`; needs no context. */
export function toBuffer(channels, sampleRate) {
  const buffer = new AudioBuffer({ numberOfChannels: channels.length, length: channels[0].length, sampleRate });
  channels.forEach((c, i) => buffer.copyToChannel(c, i));
  return buffer;
}

export class Bank {
  /**
   * @param {{ (fn: () => Generator, rank: number, label: string): Promise<any>, hurry?: (p: Promise, rank: number) => void }} run how jobs are run (`workshop.js`)
   * @param {{ wrap?: typeof toBuffer }} [o]
   */
  constructor(run, { wrap = toBuffer } = {}) {
    this._run = run; this._wrap = wrap; this._have = new Map(); this._wanted = new Map(); this.bytes = 0;
  }

  /** @returns {AudioBuffer|null} null while it is not made yet; asking for it has it made */
  get(name, variant = 0) {
    const key = name + '#' + variant; const b = this._have.get(key);
    if (b) return b;
    this.want(name, variant); return null;
  }

  /** Any take that is there, the wanted one first. */
  any(name, variant = 0) {
    const first = this.get(name, variant); if (first) return first;
    const n = SOUNDS[name].variants || 1;
    for (let i = 0; i < n; i++) { const b = this._have.get(name + '#' + i); if (b) return b; }
    return null;
  }

  /** Have it made. Who asks for one that is wanted already moves it up. @param {number} [rank] of `workshop.js` */
  want(name, variant = 0, rank = NOW) {
    if (!SOUNDS[name]) throw new RangeError('unknown sound: ' + name);
    const key = name + '#' + variant; if (this._have.has(key)) return;
    if (this._wanted.has(key)) { this._run.hurry?.(this._wanted.get(key), rank); return; }
    const bank = this;
    this._job(key, function* () { const c = yield* render(name, variant); yield; bank._keep(key, c, SOUNDS[name].sr); }, rank, 'audio.' + name);
  }

  /** A job that was cancelled is not wanted any more: the next `get` asks again. */
  _job(key, fn, rank, label) { const p = this._run(fn, rank, label); this._wanted.set(key, p); const done = () => { if (this._wanted.get(key) === p) this._wanted.delete(key); }; Promise.resolve(p).then(done, done); }
  _keep(key, channels, sr) { this._have.set(key, this._wrap(channels, sr)); this.bytes += channels.length * channels[0].length * 4; }
  /** Run jobs elsewhere from now on; those under way are forgotten. */
  use(run) { if (this._run === run) return; this._run = run; this._wanted.clear(); }

  /**
   * Loops of an engine, or null while they are being made.
   * @param {string} id of ENGINES
   * @param {{ redline: number, speeds: number[], sr: number }} o `speeds`: rpm of the loops, ascending
   * @returns {{ rpm: number, buffer: AudioBuffer }[]|null} ascending
   */
  engine(id, { redline, speeds, sr }, rank = NOW) {
    const key = `engine.${id}.${Math.round(redline)}.${speeds.map(Math.round)}.${sr}`; const have = this._have.get(key);
    if (have) return have;
    if (this._wanted.has(key)) { this._run.hurry?.(this._wanted.get(key), rank); return null; }
    const bank = this;
    this._job(key, function* () {
      const out = [];
      for (const [i, rpm] of speeds.entries()) {
        const r = yield* renderEngine(ENGINES[id], rpm, { sr, redline, seed: hashString(id) % 1000 + i, seconds: 0.9 });
        yield; out.push({ rpm: r.rpm, buffer: bank._wrap(r.channels, r.sampleRate) }); bank.bytes += r.channels[0].length * 8;
      }
      bank._have.set(key, out);
    }, rank, 'audio.engine');
    return null;
  }

  get pending() { return this._wanted.size; }
  get count() { return this._have.size; }
  /** Engines that are made: `engine.<id>.<redline>.<rpm of the loops>.<sample rate>`. */
  get engines() { return [...this._have.keys()].filter((k) => k.startsWith('engine.')); }
}
