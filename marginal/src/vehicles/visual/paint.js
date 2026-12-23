/**
 * Paint: which finish a colour has, and which types are painted in two colours. Three-free.
 *
 * The finish goes to the shader in the whole part of the fourth number of `iPaint`; the fraction is the dirt.
 */
import { hash32 } from '../../core/hash.js';

export const FINISH = { solid: 0, metallic: 1, pearl: 2, matte: 3 };
/** Colour of the roof: as the body, white, or black. */
export const ROOF = { body: 0, white: 1, black: 2 };

/** Service vehicles and working machines are painted in plain solid colours. */
const SOLID_CLASSES = new Set(['van', 'minibus', 'bus', 'tuktuk', 'classic']);
/** Share of the vehicles of a type that have a roof of another colour, when the body colour allows it. */
const TWO_TONE = { city_a: { roof: ROOF.white, share: 0.55 }, suv_a: { roof: ROOF.black, share: 0.35 }, hatch_a: { roof: ROOF.black, share: 0.18 }, coupe_a: { roof: ROOF.black, share: 0.3 }, minibus_a: { roof: ROOF.white, share: 0.5 } };

const parts = (hex) => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
const luma = ([r, g, b]) => 0.3 * r + 0.59 * g + 0.11 * b;

/**
 * Finish of a colour on a type. It depends on nothing but type, colour and seed, so that a vehicle that leaves the batch
 * looks the same as a single one.
 * @param {string} type catalogue id @param {{ class: string, service: string|null }} entry @param {number} hex 0xRRGGBB @param {number} seed
 * @returns {{ finish: number, roof: number }}
 */
export function paintOf(type, entry, hex, seed) {
  const rgb = parts(hex);
  const spread = Math.max(...rgb) - Math.min(...rgb);
  const light = luma(rgb);
  let finish = FINISH.metallic;
  if (entry.service || SOLID_CLASSES.has(entry.class)) finish = light > 150 && light < 200 && spread < 26 ? FINISH.metallic : FINISH.solid;
  else if (light > 205) finish = entry.class === 'super' || entry.class === 'coupe' ? FINISH.pearl : FINISH.solid;
  else if (type === 'super_a' && light < 110 && spread < 26 && hash32(seed, 7006) % 3 === 0) finish = FINISH.matte;
  else if (type === 'city_a' && spread > 60) finish = FINISH.solid;
  else if (light < 40 && hash32(seed, 7006) % 2) finish = FINISH.solid;
  else if (entry.class === 'super' && spread > 60) finish = FINISH.pearl;
  const two = TWO_TONE[type];
  const fits = two && (two.roof === ROOF.white ? light < 190 : light > 70);
  return { finish, roof: fits && (hash32(seed, 7005) % 100) / 100 < two.share ? two.roof : ROOF.body };
}

/** Finish, roof and dirt (0…1) in one float. */
export const packPaint = ({ finish, roof }, dirt) => finish + 4 * roof + Math.min(Math.max(dirt, 0), 1) * 0.996;
