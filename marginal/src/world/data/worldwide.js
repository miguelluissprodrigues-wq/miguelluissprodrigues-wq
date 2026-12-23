/**
 * World-wide files loaded after play starts: far building chunks, the chart and the
 * backdrop raster (docs/DATA_FORMAT.md 6, 10, 12).
 */
import { scaled, decodeLines, decodeRings } from './decode.js';

const EMPTY_CHUNK = { n: [], xz: [], tiles: [], base: [], height: [], tone: [], area: [] };

/** Far chunk JSON (or null for a chunk without a file) → FarChunk. */
export function decodeFarChunk(json, cx, cz, world) {
  const j = json || EMPTY_CHUNK;
  const span = world.manifest.chunkTiles * world.tileSize;
  const g = decodeLines(j.n, j.xz, world.bounds.xMin + span * cx, world.bounds.zMin + span * cz, 1);
  const top = new Float32Array(g.count);
  for (let i = 0; i < g.count; i++) top[i] = j.base[i] + j.height[i];
  return {
    cx, cz, count: g.count, tiles: Uint16Array.from(j.tiles), vertStart: g.vertStart, xz: g.xz,
    base: scaled(j.base, 1), top, tone: Uint8Array.from(j.tone), area: Uint16Array.from(j.area),
  };
}

/** `chart.json` → Chart. */
export function decodeChart(j) {
  if (j.v !== 1) throw new Error('chart.json version');
  return {
    land: decodeRings(j.land.n, j.land.xz, 0, 0, 0.1),
    beach: decodeRings(j.beach.n, j.beach.xz, 0, 0, 0.1),
    depth: { ...decodeLines(j.depth.n, j.depth.xz, 0, 0, 0.1), level: scaled(j.depth.level, 0.1) },
  };
}

/** Decoded `backdrop.png` → Backdrop. */
export function decodeBackdrop(png, manifest) {
  const b = manifest.terrain.backdrop;
  const g = manifest.grid;
  if (png.width !== b.w || png.height !== b.h) throw new Error('backdrop.png size');
  const n = b.w * b.h;
  const c = png.channels;
  const d = png.data;
  const height = new Float32Array(n);
  const land = new Uint8Array(n);
  for (let p = 0; p < n; p++) {
    height[p] = ((d[p * c] << 8) | d[p * c + 1]) * g.scale + g.offset;
    land[p] = d[p * c + 2] >= 128 ? 1 : 0;
  }
  return { w: b.w, h: b.h, xMin: b.xMin, zMin: b.zMin, size: b.size, cell: b.size / b.w, height, land };
}
