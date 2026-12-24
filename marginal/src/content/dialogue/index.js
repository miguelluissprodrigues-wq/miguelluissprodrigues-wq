/** Every spoken line, `<mission>.<who>.<id>`, in both languages. Short: two lines on a phone hold about 80 letters. */
import carga from './carga.js';
import ingles from './ingles.js';
import regresso from './regresso.js';

export const DIALOGUE = { en: { regresso: regresso.en, carga: carga.en, ingles: ingles.en }, pt: { regresso: regresso.pt, carga: carga.pt, ingles: ingles.pt } };
