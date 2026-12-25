/**
 * How everybody sounds (GAME_DESIGN C13). Plain data. Every voice is made up for this game: nobody's voice is used or imitated.
 *
 *   host    one of the four voices of the hosting page's speech: `buttery airy glassy rounded`
 *   rate    pace, 0.7…1.5; 1 is the engine's own
 *   pitch   0.5…1.7, for the browser's own speech only; 1 is the voice as it is
 *   female  which of the browser's voices is tried first
 *
 * The hosting page may read a language other than English with one voice only: whoever meets in a scene must therefore differ in pace, too
 * (tests/unit/voice.lines.test.mjs asks for it in every mission).
 */
const v = (host, rate, pitch, female = false) => Object.freeze({ host, rate, pitch, female });

/** The leads and the regulars: the keys of `src/content/missions/cast.js`; `inspector` is the second lead (C12), who is not in the game yet. */
export const REGULARS = {
  tico: v('rounded', 1.09, 1.02),
  inspector: v('glassy', 0.85, 0.84),
  graca: v('airy', 1.01, 0.92, true),
  ze: v('rounded', 0.8, 0.68),
  nigel: v('glassy', 0.92, 0.94),
  bia: v('airy', 1.2, 1.24, true),
  iris: v('glassy', 1.06, 1.04, true),
  caixao: v('rounded', 0.78, 0.6),
  quintela: v('buttery', 0.91, 0.88),
  rocha: v('glassy', 0.99, 0.95, true),
  amelia: v('airy', 0.8, 0.98, true),
  fortunata: v('buttery', 0.87, 0.82, true),
  salvaterra: v('rounded', 0.89, 1.08),
  xana: v('glassy', 1.25, 1.16, true),
  rui: v('buttery', 1.17, 0.92),
  odete: v('airy', 0.94, 1.08, true),
  guard: v('rounded', 0.97, 0.78),
};

/** The locals of `src/content/acquaintances.js`, by their id. */
export const LOCALS = {
  celeste: v('airy', 0.86, 0.94, true), adelino: v('buttery', 0.8, 0.7), fatima: v('glassy', 1.16, 1, true), joca: v('rounded', 1.22, 1.14), odete: v('airy', 0.94, 1.08, true),
  ruivo: v('buttery', 1.04, 0.9), amparo: v('glassy', 0.82, 0.86, true), valdemar: v('rounded', 0.92, 0.74), zulmira: v('airy', 1.02, 0.88, true), toze: v('buttery', 1.12, 0.76),
  ines: v('glassy', 1.08, 1.12, true), baltazar: v('rounded', 0.76, 0.64), mirita: v('airy', 1.24, 1.2, true), caldas: v('glassy', 0.88, 0.8), gina: v('buttery', 1.1, 0.96, true),
  horacio: v('rounded', 0.84, 0.86), leonor: v('airy', 1.14, 1.16, true), quim: v('rounded', 1.14, 0.94), dulce: v('buttery', 0.95, 1.02, true), tadeu: v('glassy', 0.78, 0.66),
};

/** Officers by temper (C11): by the book, easy-going, nervous, bent. */
export const OFFICERS = { book: v('glassy', 0.98, 0.9), easy: v('buttery', 0.9, 0.82), nervous: v('airy', 1.26, 1.12), bent: v('rounded', 0.86, 0.72) };
/** The same tempers of a policewoman: who of them speaks follows the figure. */
export const OFFICERS_WOMEN = { book: v('glassy', 1, 1.02, true), easy: v('buttery', 0.92, 0.94, true), nervous: v('airy', 1.28, 1.24, true), bent: v('glassy', 0.85, 0.86, true) };

/** Everybody else: drawn by who he is, so that the same person keeps his voice. */
export const PASSERS = {
  men: [v('rounded', 1.04, 0.96), v('buttery', 1.12, 0.8), v('glassy', 0.94, 1.06), v('airy', 1.18, 0.88), v('rounded', 0.88, 0.7)],
  women: [v('airy', 1.06, 1.1, true), v('glassy', 1.14, 0.98, true), v('buttery', 0.98, 1.22, true), v('airy', 0.9, 0.86, true), v('glassy', 1.22, 1.3, true)],
};

/** Two people are heard as two when they differ by so much. */
export const APART = { rate: 0.06, pitch: 0.08 };

/** Who speaks before whom. A call of the street is said at once or not at all. `wait`: s for which a line of that rank waits for its turn. */
export const RANKS = { story: 4, police: 3, happening: 2, street: 1 };
export const WAIT = { 4: 8, 3: 4, 2: 5, 1: 0 };
