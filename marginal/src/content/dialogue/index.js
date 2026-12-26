/** Every spoken line, `<mission>.<who>.<id>`, in both languages. Short: two lines on a phone hold about 80 letters. */
import carga from './carga.js';
import ingles from './ingles.js';
import latas from './latas.js';
import nevoeiro from './nevoeiro.js';
import regresso from './regresso.js';
import vespera from './vespera.js';

export const DIALOGUE = { en: { regresso: regresso.en, carga: carga.en, ingles: ingles.en }, pt: { regresso: regresso.pt, carga: carga.pt, ingles: ingles.pt } };
/** Part I of the saga; apart from the present until its people have voices in `src/content/voices.js` (docs/systems/missions.md, "Needs from others"). */
export const DIALOGUE_SAGA = { en: { vespera: vespera.en, latas: latas.en, nevoeiro: nevoeiro.en }, pt: { vespera: vespera.pt, latas: latas.pt, nevoeiro: nevoeiro.pt } };
