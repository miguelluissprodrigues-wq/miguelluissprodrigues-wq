/**
 * Colours of a building: the wall colour of its mass varied per footprint within the family of
 * the palette, the trim, the roof, and an accent for doors, shutters and awnings.
 * Bytes are sRGB; the shaders decode them.
 */
import { temp } from '../data/arena.js';
import { hash32 } from '../data/hashes.js';

/** Doors, shutters, awnings: bottle green, sea blue, ox blood, dark brown, white, grey, sand, slate blue. */
export const ACCENTS = ['#24493a', '#2f5a86', '#6b2a26', '#4a3426', '#e6e2d8', '#6d7276', '#b59a6a', '#3d4a5c'];

/** What a wall may lean towards within its family, by palette name. */
const FAMILY = {
  white: ['#f8f6f0', '#efe8d8', '#e9e6e0', '#f3ead2', '#f6f3ea'],
  cream: ['#f4ead0', '#e9d6a8', '#f2e2c4', '#ead9bd'],
  yellow: ['#f0d68e', '#e3bb62', '#ecd39b', '#e6c680'],
  pink: ['#e8b9ae', '#d9988f', '#e6b0a0', '#dca9a4'],
  ochre: ['#d8ab5c', '#c99444', '#dcb673', '#cf9f58'],
  skyBlue: ['#b8d0e2', '#9bbcd4', '#b1c9d8', '#c3d5df'],
  salmon: ['#ebc0a0', '#dea47e', '#eac5a8', '#e2ad8c'],
  terracotta: ['#cf8268', '#bd6a4f', '#d08d70', '#c47a5c'],
  sage: ['#c3d3ba', '#abc1a2', '#c6d2bd', '#b4c6a6'],
};

const bytes = (hex) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));

/** Tables for one world: `palettes[id]` = `{ name, wall, trim, roof, family }` in bytes. */
export function palettes(world) {
  return world.classes.palette.map((p) => ({
    name: p.name, wall: bytes(p.wall), trim: bytes(p.trim), roof: bytes(p.roof), family: (FAMILY[p.name] || []).map(bytes),
  }));
}

/** Wall colour of a building or of one house of a row; it lives in `temp`. */
export function wallTint(palette, seed) {
  const h = hash32(seed, 3);
  const target = palette.family.length ? palette.family[h % palette.family.length] : palette.wall;
  const mix = 0.25 + 0.75 * (((h >>> 8) & 255) / 255);
  const light = 0.97 + 0.06 * (((h >>> 16) & 255) / 255);
  const c = palette.wall;
  return temp.three(
    clamp((c[0] + (target[0] - c[0]) * mix) * light), clamp((c[1] + (target[1] - c[1]) * mix) * light), clamp((c[2] + (target[2] - c[2]) * mix) * light),
  );
}

/** Tile colour: weathered from orange to brown. */
export function roofTint(palette, seed) {
  const h = hash32(seed, 5);
  const base = weathered(palette.roof, 0.5 + 0.35 * ((h & 255) / 255));
  const light = 0.86 + 0.26 * (((h >>> 8) & 255) / 255);
  const warm = (((h >>> 16) & 255) / 255 - 0.5) * 0.08;
  return [clamp(base[0] * light), clamp(base[1] * light * (1 + warm)), clamp(base[2] * light * (1 - warm))];
}

/** Clay after some years of sun and lichen: a step towards a dull tan. */
export const weathered = (roof, by = 0.66) => roof.map((c, k) => (c > 0 && roof[0] - roof[2] > 40 ? c + ([172, 126, 98][k] - c) * by : c));

/** Index into `ACCENTS`. */
export const accentOf = (seed) => hash32(seed, 7) % ACCENTS.length;

/** Colours for the debug views. */
export function debugColour(value) {
  const h = (hash32(value, 97) % 360) / 60;
  const x = 1 - Math.abs((h % 2) - 1);
  const c = [[1, x, 0], [x, 1, 0], [0, 1, x], [0, x, 1], [x, 0, 1], [1, 0, x]][Math.floor(h)];
  return c.map((v) => clamp(60 + 180 * v));
}
