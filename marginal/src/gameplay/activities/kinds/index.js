/** How each happening goes: id → `(scene, def) => { tick(h, me, d), goal?(), hurt?(role, mine) → handled, impact?(vehicle, dv, other), end?(outcome), middle?(), keeps?(car role) }`. The content says what is said and paid. */
import { busker, market, snatch } from './crowd.js';
import { bump, visitor, wedding } from './lifts.js';
import { crates, push, slip } from './hands.js';
import { challenge, chase, film } from './wheels.js';
import { fireworks } from './sky.js';

export const KINDS = { snatch, bump, visitor, crates, challenge, slip, push, chase, wedding, busker, film, market, fireworks };
