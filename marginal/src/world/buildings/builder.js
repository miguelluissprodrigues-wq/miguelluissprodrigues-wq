/**
 * One building record → vertices. `buildRecord` (in parts: `recordSteps`) is the single entry point of the
 * geometry code and runs in Node; the writers are `{ wall, solid, shadow }` (`shadow` may be null).
 */
import { rankFronts, readBuilding, wallPanels } from './footprint.js';
import { roofSteps } from './roofs.js';
import { finish } from './skeleton.js';
import { buildWalls } from './walls.js';
import { roofTint, wallTint } from './palette.js';
import {
  awnings, balconyGeometry, canopy, chimneys, clutter, cornice, covering, eaves, loadingDoors, parapets, porch, ridgeTiles, roofFaces,
  sawtoothRisers, solar,
} from './details.js';

const LIP = 0.22;                                   // edge of a flat roof without a parapet
const SHOP_REACH = 22;                              // metres from a street within which a wall may be a shop front

/**
 * @typedef {object} Detail what to build
 * @property {boolean} overhang eaves that stick out
 * @property {boolean} trim fascia, soffit, ridge tiles, inner faces of parapets, porches
 * @property {boolean} balconies real balconies, cornices and awnings
 * @property {0|1|2} chimneys none, plain, full
 * @property {boolean} clutter machines on flat roofs, solar panels
 * @property {boolean} posts posts of canopies
 */

/**
 * @param {object} out writers
 * @param {object} site `{ world, palettes, eaveAt(mass, x, z, self), street(x, z) → {x, z} | null, debug(b) → bytes | null,
 *   other?(x, z, self, solid) → eave }`; `other` = highest eave of another footprint at a point or NaN, `solid`: canopies do not count
 * @param {object} bld `TileData.bld`
 * @param {number} i record
 * @param {Detail} d
 */
export const buildRecord = (out, site, bld, i, d) => finish(recordSteps(out, site, bld, i, d));

/** `buildRecord` as a generator that yields between its parts, for jobs that share a frame. */
export function* recordSteps(out, site, bld, i, d) {
  const { world } = site;
  const b = readBuilding(world, bld, i, site.eaveAt);
  b.styleId = bld.style[i];
  const palette = site.palettes[b.palette];
  const forced = site.debug ? site.debug(b, i) : null;
  const tintOf = (seed) => forced || wallTint(palette, seed);
  const ground = (x, z) => world.heightAt(x, z);
  if (b.kind.name === 'canopy') {
    canopy(out, b, ground, { posts: d.posts });
    return b;
  }

  yield;
  const roof = yield* roofSteps(b, { overhang: d.overhang });
  yield;
  const lip = b.is.annex || roof.pitched ? 0 : Math.max(b.roof.parapet, LIP);
  const rise = (e) => (e.party && !(e.other < b.eave - 0.6) ? 0 : lip);
  const fronts = rankFronts(b, site.street);
  const taken = site.other ? (x, z) => !Number.isNaN(site.other(x, z, i, true)) : null;
  const panels = wallPanels(b, { front: fronts[0] ?? null, fronts, ground, taken });
  yield;
  const shops = new Set();
  if (b.is.shop) {
    for (const w of panels) {
      if (!w.n || w.low || w.l < 2.6) continue;
      const mx = (w.p[0] + w.q[0]) / 2;
      const mz = (w.p[1] + w.q[1]) / 2;
      const at = w.front ? null : site.street(mx, mz);
      const faces = at && Math.hypot(at.x - mx, at.z - mz) < SHOP_REACH && (at.x - mx) * w.edge.nx + (at.z - mz) * w.edge.nz > 0;
      if (w.front || faces) {
        shops.add(w);
        w.garage = -1;
      }
    }
  }

  buildWalls(out, b, roof, panels, { tintOf, rise, geometry: d.balconies, shops });
  yield;
  const cover = covering(b, roof, roofTint(palette, b.seed));
  if (forced) cover.tint = forced.map((c) => c * 0.8);
  roofFaces(out, b, roof, cover);
  sawtoothRisers(out, b, roof);
  if (lip && d.trim) parapets(out, b, tintOf, rise);
  if (d.trim) {
    eaves(out, b, roof);
    if (!forced && roof.lines.length) ridgeTiles(out, b, roof, cover.tint);
  }
  yield;
  if (d.chimneys) chimneys(out, b, roof, tintOf(b.seed), d.chimneys < 2);
  if (d.clutter) {
    if (!roof.pitched) clutter(out, b, tintOf(b.seed));
    else solar(out, b, roof);
  }
  for (const w of panels) {
    yield;
    if (d.trim) porch(out, b, w);
    if (d.trim && w.front && b.kind.name === 'industrial') loadingDoors(out, b, w);
    if (!d.balconies) continue;
    if (w.balcony) balconyGeometry(out, b, w, site.other ? (x, z) => site.other(x, z, i, false) : undefined);
    if (shops.has(w)) awnings(out, b, w);
    if (lip && !b.is.blank) cornice(out, b, w, rise(w.edge));
  }
  return b;
}
