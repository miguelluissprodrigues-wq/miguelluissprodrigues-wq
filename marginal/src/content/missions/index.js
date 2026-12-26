/**
 * The missions in the order of the story. Ids never change: a save refers to them.
 * `MISSIONS`: the present, part V of the saga, the street. `SAGA`: the parts before it; each says its `part`, `lead` and `date`.
 */
import carga from './carga.js';
import ingles from './ingles.js';
import latas from './latas.js';
import nevoeiro from './nevoeiro.js';
import regresso from './regresso.js';
import vespera from './vespera.js';

export const MISSIONS = [regresso, carga, ingles];
export const SAGA = [vespera, latas, nevoeiro];
export const ALL = [...MISSIONS, ...SAGA];
