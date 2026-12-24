/** The composer: (station, number) → a finished piece, always the same. Three-free, WebAudio-free: runs in Node. */
import { Score } from './score.js';
import marginal98 from './styles/marginal98.js';
import fadoeletrico from './styles/fadoeletrico.js';
import baialounge from './styles/baialounge.js';
import linhanoite from './styles/linhanoite.js';
import ondaatlantica from './styles/ondaatlantica.js';
import classicadacosta from './styles/classicadacosta.js';

/** The six styles in the order of the dial. */
export const STYLES = { marginal98, fadoeletrico, baialounge, linhanoite, ondaatlantica, classicadacosta };
export const STATION_IDS = Object.keys(STYLES);
/** Pieces of a station before the first one returns. */
export const CATALOGUE = 12;

/** Compose in slices: for `ctx.scheduler`. @param {string} station @param {number} number 0…CATALOGUE − 1 @returns {Generator<void, object>} the piece */
export function* composing(station, number) {
  const style = STYLES[station]; if (!style) throw new RangeError('unknown station: ' + station);
  const score = new Score(style, number); yield; yield* score.plan(); yield; yield* style.write(score); yield; return yield* score.done();
}

export function compose(station, number) { const g = composing(station, number); let r = g.next(); while (!r.done) r = g.next(); return r.value; }
