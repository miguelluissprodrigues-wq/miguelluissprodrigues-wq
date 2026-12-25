/**
 * World data access (DESIGN.md 5.9, docs/DATA_FORMAT.md, docs/systems/world.md).
 *
 * `loadWorld` reads the boot files (manifest, height.png, roads.json, places.json) and
 * returns the `world` object every system uses; tiles, the pedestrian graph, far chunks,
 * the chart and the backdrop load lazily. Three-free and DOM-free: the same files run in
 * Node and in browsers. Everything handed out is shared and read-only.
 */
import { decodePng } from './png.js';
import { createHeightField } from './heightfield.js';
import { decodeTile, emptyTile } from './tiles.js';
import { buildSurfaceGrid, surfaceGridJob } from './surfacegrid.js';
import { createRoadGraph } from './roads.js';
import { createPedGraph } from './paths.js';
import { decodePlaces, zoneIndexAt } from './places.js';
import { decodeFarChunk, decodeChart, decodeBackdrop } from './worldwide.js';

export { decodePng } from './png.js';
export { decodeTile, emptyTile } from './tiles.js';
export { buildSurfaceGrid, surfaceGridJob } from './surfacegrid.js';
export { createRoadGraph, RoadGraph } from './roads.js';
export { createPedGraph, PedGraph } from './paths.js';
export { buildKerbMesh } from './kerbmesh.js';
export { kerbDrop, standingRaise } from './kerbdrop.js';
export { buildDeckMesh } from './deckmesh.js';
export { buildMarkOutline } from './markoutline.js';

/** Data format this loader reads. */
export const FORMAT = 1;

const STREET_RADIUS = 30;                           // metres, world.streetAt

/**
 * @param {object} o
 * @param {string} o.baseUrl data root, with a trailing slash; prefixed to every path
 * @param {(path: string) => Promise<object>} o.fetchJson
 * @param {(path: string) => Promise<ArrayBuffer|Uint8Array>} o.fetchBytes
 * @param {number} [o.tileCacheSize] decoded tiles held at most, those of the rings counted (which stay in any case): default 24, about 12 MB.
 *   One that has gone is read again from the browser's cache and decoded in about a millisecond
 * @param {(message: string) => void} [o.onWarning] told when `height.png` needed the second way to decode
 * @returns {Promise<object>} the `world` object
 */
export async function loadWorld({ baseUrl, fetchJson, fetchBytes, tileCacheSize = 24, onWarning = () => {} }) {
  if (typeof fetchJson !== 'function' || typeof fetchBytes !== 'function') {
    throw new Error('loadWorld needs fetchJson and fetchBytes');
  }
  const m = await fetchJson(baseUrl + 'manifest.json');
  if (m.format !== FORMAT) throw new Error('data format ' + m.format + ' not supported');
  const [heightBytes, roadsJson, placesJson] = await Promise.all([
    fetchBytes(baseUrl + m.terrain.height.file), fetchJson(baseUrl + 'roads.json'), fetchJson(baseUrl + 'places.json'),
  ]);
  let heightDecoder = 'browser';
  const { heightGrid, coverGrid } = splitHeightPng(await decodePng(heightBytes, {
    onFallback(error) {
      heightDecoder = 'own';
      onWarning('height.png: second decoder in use: ' + error.message);
    },
  }), m.grid);
  checkProbes(m, heightGrid);
  const { xMin, zMin } = m.world;
  const field = createHeightField({ xMin, zMin, ...m.grid }, heightGrid, coverGrid);

  const world = {
    manifest: m, classes: m.classes, ids: classIds(m.classes), bounds: m.world,
    tileSize: m.tileSize, tilesX: m.tilesX, tilesZ: m.tilesZ,
    heightGrid, coverGrid, heightDecoder, gridW: m.grid.w, gridH: m.grid.h, gridStep: m.grid.step,
    ...field,
    roads: null, paths: null, places: null,
  };
  addGeometry(world);
  addTiles(world, { baseUrl, fetchJson, tileCacheSize });
  world.roads = createRoadGraph(roadsJson, world);
  world.places = decodePlaces(placesJson, world);
  addPlaceQueries(world);
  addLazyFiles(world, { baseUrl, fetchJson, fetchBytes });
  return world;
}

/** `{ enum: { name: id } }` from `manifest.classes`. */
function classIds(classes) {
  const ids = {};
  for (const [enumName, entries] of Object.entries(classes)) {
    ids[enumName] = {};
    entries.forEach((e, i) => {
      if (e.id !== i) throw new Error(enumName + ': id must equal its index');
      ids[enumName][e.name] = i;
    });
  }
  return ids;
}

/** Flat index pairs of the manifest → `Set` of `'a_b'`. */
function keySet(pairs) {
  const set = new Set();
  for (let i = 0; i < pairs.length; i += 2) set.add(pairs[i] + '_' + pairs[i + 1]);
  return set;
}

function splitHeightPng(png, g) {
  if (png.width !== g.w || png.height !== g.h) throw new Error('height.png size');
  const n = g.w * g.h;
  const c = png.channels;
  const d = png.data;
  const heightGrid = new Uint16Array(n);
  const coverGrid = new Uint8Array(n);
  for (let p = 0, q = 0; p < n; p++, q += c) {
    heightGrid[p] = (d[q] << 8) | d[q + 1];
    coverGrid[p] = d[q + 2];
  }
  return { heightGrid, coverGrid };
}

/** Heights the pipeline wrote down for this check, if it did: `terrain.height.probes = [i, j, value, …]` (docs/PHONE.md §6). */
function checkProbes({ terrain, grid }, heightGrid) {
  const { probes } = terrain.height;
  if (!Array.isArray(probes)) return;
  for (let k = 0; k + 2 < probes.length; k += 3) {
    const v = heightGrid[probes[k] + probes[k + 1] * grid.w];
    if (v !== probes[k + 2]) throw new Error(`height.png: node ${probes[k]}, ${probes[k + 1]} reads ${v}, not ${probes[k + 2]}`);
  }
}

function addGeometry(world) {
  const { lat0, lon0, kx, kz } = world.manifest.projection;
  world.toLocal = (lat, lon) => ({ x: (lon - lon0) * kx, z: -(lat - lat0) * kz });
  world.toGeo = (x, z) => ({ lat: lat0 - z / kz, lon: lon0 + x / kx });
}

/** Tile addressing, `loadTile` with its LRU cache, and `surfaceAt`. */
function addTiles(world, { baseUrl, fetchJson, tileCacheSize }) {
  const { manifest: m, tileSize, tilesX, tilesZ } = world;
  const { xMin, zMin } = world.bounds;
  const slots = tilesX * tilesZ;
  const hasFile = new Uint8Array(slots);
  for (let i = 0; i < m.tiles.length; i += 2) hasFile[m.tiles[i] + m.tiles[i + 1] * tilesX] = 1;
  /** `ix_iz` of every tile with a file. */
  world.tileSet = keySet(m.tiles);
  // Keys split into strings and fractions would address no slot, or a wrong one: fail loudly.
  const inBounds = (ix, iz) => {
    if (!Number.isInteger(ix) || !Number.isInteger(iz)) throw new RangeError(`tile indices must be integers: ${String(ix)}, ${String(iz)}`);
    return ix >= 0 && iz >= 0 && ix < tilesX && iz < tilesZ;
  };

  const tiles = new Array(slots).fill(null);        // decoded TileData by slot
  const grids = new Array(slots).fill(null);        // 1 m class grid by slot
  const pending = new Map();                        // slot → promise
  const used = new Float64Array(slots);             // LRU clock of the last access
  const retained = new Uint16Array(slots);
  let clock = 0;
  let cached = 0;

  const slotOf = (ix, iz) => {
    if (!inBounds(ix, iz)) throw new RangeError(`tile ${ix}_${iz} is outside the world`);
    return ix + iz * tilesX;
  };
  const evict = () => {
    while (cached > tileCacheSize) {
      let old = -1;
      for (let s = 0; s < slots; s++) {
        if (tiles[s] && !retained[s] && (old < 0 || used[s] < used[old])) old = s;
      }
      if (old < 0) return;
      tiles[old] = null;
      grids[old] = null;
      cached--;
    }
  };

  world.tileKey = (ix, iz) => ix + '_' + iz;
  world.tileAt = (x, z, out = { ix: 0, iz: 0 }) => {
    out.ix = Math.min(Math.max(Math.floor((x - xMin) / tileSize), 0), tilesX - 1);
    out.iz = Math.min(Math.max(Math.floor((z - zMin) / tileSize), 0), tilesZ - 1);
    return out;
  };
  world.hasTile = (ix, iz) => inBounds(ix, iz) && hasFile[ix + iz * tilesX] === 1;

  world.loadTile = (ix, iz) => {
    let slot;
    try {
      slot = slotOf(ix, iz);
    } catch (e) {
      return Promise.reject(e);
    }
    if (tiles[slot]) {
      used[slot] = ++clock;
      return Promise.resolve(tiles[slot]);
    }
    let p = pending.get(slot);
    if (!p) {
      p = (async () => {
        try {
          let tile;
          if (!hasFile[slot]) {
            tile = emptyTile(ix, iz, world);
          } else {
            const j = await fetchJson(`${baseUrl}tiles/t_${ix}_${iz}.json`);
            if (j.v !== FORMAT || j.ix !== ix || j.iz !== iz) throw new Error(`tile ${ix}_${iz}: wrong file`);
            tile = decodeTile(j, ix, iz, world);
            world.dress?.(tile);                    // `era`: what was not built yet in the year that is played
          }
          tiles[slot] = tile;
          used[slot] = ++clock;
          cached++;
          evict();
          return tile;
        } finally {
          pending.delete(slot);
        }
      })();
      pending.set(slot, p);
    }
    return p;
  };
  /** `era`: decode every tile anew from now on. While no tile is in play. */
  world.forget = () => { tiles.fill(null); grids.fill(null); cached = 0; };
  world.getTile = (ix, iz) => (inBounds(ix, iz) ? tiles[ix + iz * tilesX] : null);
  world.retainTile = (ix, iz) => { retained[slotOf(ix, iz)]++; };
  world.releaseTile = (ix, iz) => {
    const s = slotOf(ix, iz);
    if (retained[s]) retained[s]--;
    evict();
  };

  // An EMPTY tile has no grid: `coverAt` is the answer everywhere in it.
  const gridOf = (slot) => {
    if (!grids[slot] && tiles[slot] && !tiles[slot].empty) grids[slot] = buildSurfaceGrid(tiles[slot], world);
    return grids[slot];
  };
  world.surfaceGrid = (ix, iz) => (inBounds(ix, iz) ? gridOf(ix + iz * tilesX) : null);
  world.surfaceGridJob = function* job(ix, iz) {
    const slot = slotOf(ix, iz);
    const tile = tiles[slot];
    if (!tile || tile.empty || grids[slot]) return grids[slot];
    const grid = yield* surfaceGridJob(tile, world);
    if (tiles[slot] === tile && !grids[slot]) grids[slot] = grid;
    return grid;
  };

  const { coverAt } = world;
  world.surfaceAt = (x, z) => {
    let ix = Math.floor((x - xMin) / tileSize);
    let iz = Math.floor((z - zMin) / tileSize);
    ix = ix < 0 ? 0 : ix >= tilesX ? tilesX - 1 : ix;
    iz = iz < 0 ? 0 : iz >= tilesZ ? tilesZ - 1 : iz;
    const slot = ix + iz * tilesX;
    let grid = grids[slot];
    if (grid === null) {
      const tile = tiles[slot];
      if (!tile || tile.empty) return coverAt(x, z);
      grid = gridOf(slot);
    }
    used[slot] = ++clock;
    let i = Math.floor(x - xMin - ix * tileSize);
    let j = Math.floor(z - zMin - iz * tileSize);
    i = i < 0 ? 0 : i >= tileSize ? tileSize - 1 : i;
    j = j < 0 ? 0 : j >= tileSize ? tileSize - 1 : j;
    return grid[i + j * tileSize];
  };
}

function addPlaceQueries(world) {
  const { places, classes, roads } = world;
  const radius = world.manifest.constants.zonePointRadius;
  const circuit = 1 << world.ids.edgeFlag.circuit;
  const streetOpts = { maxDist: STREET_RADIUS, named: true, excludeFlags: circuit };
  const hit = { edge: 0, s: 0, dist: 0, offset: 0, x: 0, z: 0, dir: 0, heading: 0 };

  world.zoneIndexAt = (x, z) => zoneIndexAt(places.zones, classes.zoneKind, radius, x, z);
  world.zoneAt = (x, z) => {
    const i = world.zoneIndexAt(x, z);
    return i < 0 ? null : places.zones.name[i];
  };
  world.streetAt = (x, z) => {
    const h = roads.nearestEdge(x, z, streetOpts, hit);
    return h ? roads.names[roads.edges.name[h.edge]] : null;
  };
  world.anchor = (id) => {
    const a = places.anchors;
    const i = a.index.get(id);
    if (i === undefined) return null;
    return {
      id, kind: classes.anchorKind[a.kind[i]].name, type: classes.meetType[a.type[i]].name,
      x: a.xz[2 * i], y: a.y[i], z: a.xz[2 * i + 1], heading: a.heading[i],
      zone: a.zone[i] < 0 ? null : places.zones.name[a.zone[i]],
    };
  };
}

/** Load once, share the promise; a failed load may be retried. */
function once(load) {
  let p = null;
  return () => p || (p = load().catch((e) => {
    p = null;
    throw e;
  }));
}

function addLazyFiles(world, { baseUrl, fetchJson, fetchBytes }) {
  const { manifest: m } = world;
  /** `cx_cz` of every far chunk with a file. */
  world.farSet = keySet(m.far);
  const chunks = new Map();

  world.loadPaths = once(async () => {
    world.paths = createPedGraph(await fetchJson(baseUrl + 'paths.json'), world);
    return world.paths;
  });
  world.loadChart = once(async () => decodeChart(await fetchJson(baseUrl + 'chart.json')));
  world.loadBackdrop = once(async () => decodeBackdrop(
    await decodePng(await fetchBytes(baseUrl + m.terrain.backdrop.file)), m,
  ));
  world.hasFarChunk = (cx, cz) => world.farSet.has(cx + '_' + cz);
  world.loadFarChunk = (cx, cz) => {
    if (!(Number.isInteger(cx) && Number.isInteger(cz) && cx >= 0 && cz >= 0 && cx < m.chunksX && cz < m.chunksZ)) {
      return Promise.reject(new RangeError(`far chunk ${cx}_${cz} is outside the world`));
    }
    const key = cx + '_' + cz;
    if (!chunks.has(key)) {
      chunks.set(key, once(async () => {
        const j = world.farSet.has(key) ? await fetchJson(`${baseUrl}far/f_${key}.json`) : null;
        if (j && (j.v !== FORMAT || j.cx !== cx || j.cz !== cz)) throw new Error(`far chunk ${key}: wrong file`);
        return decodeFarChunk(j, cx, cz, world);
      }));
    }
    return chunks.get(key)();
  };
}
