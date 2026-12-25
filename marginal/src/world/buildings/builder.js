/**
 * One building record → vertices. `buildRecord` (in parts: `recordSteps`) is the single entry point of the
 * geometry code and runs in Node; the writers are `{ wall, solid, shadow }` (`shadow` may be null).
 */
import { mulberry32 } from '../../core/hash.js';
import { FREE, hypot, temp } from '../data/arena.js';
import { rankFronts, readBuilding, wallPanels } from './footprint.js';
import { dress } from './character.js';
import { placeShops, shedDoor } from './openings.js';
import { roofSteps } from './roofs.js';
import { finish } from './skeleton.js';
import { buildWalls } from './walls.js';
import { roofTint, wallTint } from './palette.js';
import {
  awnings, balconyGeometry, balconyKind, canopy, chimneys, clutter, cornice, covering, eaves, loadingDoors, parapets, porch, ridgeTiles, roofFaces,
  sawtoothRisers, solar, steps,
} from './details.js';
import { apron, hangingSigns, roofThings, shedFront, wallThings } from './furnish.js';

const CEMENT = [158, 154, 146];
const LIP = 0.22;                                   // edge of a flat roof without a parapet
const SHOP_REACH = 22;                              // metres from a street within which a wall may be a shop front

/**
 * @typedef {object} Detail what to build
 * @property {boolean} overhang eaves that stick out
 * @property {boolean} trim fascia, soffit, ridge tiles, inner faces of parapets, porches
 * @property {0|1|2} [steps] up to doors above the ground: none, one sloping block, a flight
 * @property {boolean} balconies real balconies, cornices and awnings
 * @property {0|1|2} chimneys none, plain, full
 * @property {boolean} clutter machines on flat roofs, solar panels
 * @property {boolean} posts posts of canopies
 * @property {0|1|2} [sheds] doors of sheds: none, painted, with frame and window
 * @property {0|1|2} [apron] paving around houses in gardens, paths and drives: none, coarse, with edges
 * @property {boolean} [things] hanging signs, aerials, air conditioners, washing
 */

/**
 * @param {object} out writers `{ wall, solid, shadow, bars? }`; without `bars` things with holes go to `solid`
 * @param {object} site `{ world, palettes, eaveAt(mass, x, z, self), street(x, z) → {x, z} | null, debug(b) → bytes | null,
 *   other?(x, z, self, solid) → eave }`; `other` = highest eave of another footprint at a point or NaN, `solid`: canopies do not count
 * @param {object} bld `TileData.bld`
 * @param {number} i record
 * @param {Detail} d
 */
export const buildRecord = (out, site, bld, i, d) => finish(recordSteps(out, site, bld, i, d));

const NONE = [];
const NO_SHOPS = new Set();                         // of most houses: nobody adds to it

/**
 * What a building is, without its geometry: the same for every level of detail and tier.
 * With `site.arena` (`data/arena.js`) it is true until that is reset.
 * @returns {{ b, fronts, panels, shops: Set, shed, taken }} `shops`: the panels with shop fronts; which bays, and where their doors are: `w.shops`
 */
export function layoutRecord(site, bld, i) {
  const { world, arena = FREE } = site;
  const b = readBuilding(world, bld, i, site.eaveAt, arena);
  b.styleId = bld.style[i];
  dress(site, b, world.classes, world.ids);
  let shops = NO_SHOPS;
  if (b.kind.name === 'canopy') return { b, fronts: NONE, panels: NONE, shops, shed: null, taken: null };
  const ground = (x, z) => world.heightAt(x, z);
  const fronts = rankFronts(b, site.street, arena);
  const taken = site.other ? (x, z) => !Number.isNaN(site.other(x, z, i, true)) : null;
  const panels = wallPanels(b, { front: fronts.length ? fronts[0] : null, fronts, ground, taken }, arena);
  if (b.is.shop && b.groundH >= 2.6) {
    for (const w of panels) {
      if (!w.n || w.low || w.l < 2.6) continue;
      const mx = (w.p[0] + w.q[0]) / 2;
      const mz = (w.p[1] + w.q[1]) / 2;
      const at = w.front ? null : site.street(mx, mz);
      const faces = at && hypot(at.x - mx, at.z - mz) < SHOP_REACH && (at.x - mx) * w.edge.nx + (at.z - mz) * w.edge.nz > 0;
      if ((w.front || faces) && placeShops(b, w, ground, taken).length) {
        if (shops === NO_SHOPS) shops = new Set();
        shops.add(w);
        w.garage = -1;
      }
    }
  }
  return { b, fronts, panels, shops, shed: b.is.annex ? shedDoor(b, fronts, ground, taken) : null, taken };
}

/**
 * `buildRecord` as a generator that yields between its parts, for jobs that share a frame. `site.memo` (a Map, optional) is asked for
 * the layout and the roof of the record, and with `site.keep` given them; what is taken from it is gone. `site.arena` (optional, not with a memo):
 * the memory of the job for what lives from one part to the next; it is reset here. `temp` is reset at the start of every part.
 */
export function* recordSteps(out, site, bld, i, d) {
  const { world, memo, keep, arena = FREE } = site;
  arena.reset();
  temp.reset();
  const known = memo && memo.get(i);
  const layout = known ? known.layout : layoutRecord(site, bld, i);
  if (known) {
    memo.delete(i);
    layout.b.rnd = mulberry32(layout.b.seed);       // from the start, as if it had just been read
  }
  const { b, panels, shops, shed, taken } = layout;
  if (out.shadow) out.shadow.fine = false;
  const palette = site.palettes[b.palette];
  const forced = site.debug ? site.debug(b, i) : null;
  const bare = b.is.annex && b.styleId === world.ids.style.blank && (b.seed & 255) % 8 < 2;                  // cement blocks, never painted
  const tintOf = (seed) => forced || (bare ? CEMENT : wallTint(palette, seed));
  if (b.kind.name === 'canopy') {
    canopy(out, b, (x, z) => world.heightAt(x, z), { posts: d.posts });
    return b;
  }

  yield;
  temp.reset();
  const roof = known && known.overhang === d.overhang ? known.roof : yield* roofSteps(b, d, arena);
  if (keep) memo.set(i, { layout, roof, overhang: d.overhang });
  yield;
  temp.reset();
  const lip = b.is.annex || roof.pitched ? 0 : Math.max(b.roof.parapet, LIP);
  const rise = (e) => (e.party && !(e.other < b.eave - 0.6) ? 0 : lip);
  b.coping = d.balconies && !b.is.blank && lip > 0.5;
  buildWalls(out, b, roof, panels, { tintOf, rise, geometry: d.balconies, shops, balconies: balconyKind(b) });
  yield;
  temp.reset();
  const cover = covering(b, roof, roofTint(palette, b.seed));
  if (forced) cover.tint = forced.map((c) => c * 0.8);
  roofFaces(out, b, roof, cover);
  sawtoothRisers(out, b, roof);
  if (out.shadow) out.shadow.fine = true;           // walls and roofs are enough of a shadow 65 m away
  if (lip && d.trim) parapets(out, b, tintOf, rise);
  if (d.trim) {
    eaves(out, b, roof);
    if (!forced && roof.lines.length) ridgeTiles(out, b, roof, cover.tint);
  }
  if (d.sheds && !forced) shedFront(out, b, shed, d.sheds > 1);
  yield;
  temp.reset();
  if (d.chimneys) chimneys(out, b, roof, tintOf(b.seed), d.chimneys < 2);
  if (d.clutter) {
    if (!roof.pitched) clutter(out, b, tintOf(b.seed));
    else solar(out, b, roof);
  }
  if (d.things) roofThings(out, b, roof);
  if (d.apron && site.soft) {
    yield;
    temp.reset();
    apron(out, b, panels, world, site.soft, taken || (() => false), site.street, d.apron > 1);
  }
  const other = site.other ? (x, z) => site.other(x, z, i, false) : undefined;
  for (const w of panels) {
    yield;
    temp.reset();
    if (d.trim) porch(out, b, w);
    if (d.steps) steps(out, b, w, d.steps > 1);
    if (d.trim && w.front && b.kind.name === 'industrial') loadingDoors(out, b, w);
    if (d.things) {
      wallThings(out, b, w);
      if (shops.has(w)) hangingSigns(out, b, w);
    }
    if (!d.balconies) continue;
    if (w.balcony) balconyGeometry(out, b, w, other);
    if (shops.has(w)) awnings(out, b, w);
    if (lip && !b.is.blank) cornice(out, b, w, rise(w.edge));
  }
  return b;
}
