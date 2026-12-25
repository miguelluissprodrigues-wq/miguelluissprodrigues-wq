/** From the data to what a builder gets: frames, footprints, ground, the points of a venue. No three, runs in Node. */
import { hash32 } from '../../core/hash.js';
import { EXTRAS, VENUE, VENUES, frontOf, landmarkBuilder } from './registry.js';
import { edge, fitFrame, frontEdge, inside, on, ringsOf, toLocal, toWorld } from './shape.js';

/** Bit masks of the building flags of a world. */
export const flagsOf = (world) => ({ landmark: 1 << world.ids.bldFlag.landmark, venue: 1 << world.ids.bldFlag.venue });

const near = { maxDist: 120 };

/** Bearing from a point to the nearest street (or, for the circuit, to the track). */
function towardsStreet(world, x, z, circuit) {
  const { roads } = world;
  const mask = roads.flagMask('circuit');
  const hit = roads.nearestEdge(x, z, circuit ? { maxDist: 300, requireFlags: mask } : { ...near, excludeFlags: mask });
  return hit ? Math.atan2(hit.x - x, -(hit.z - z)) : 0;
}

/**
 * Everything of a tile that this system draws, by quadrant.
 * @returns {{ key: string, q: number, kind: 'landmark' | 'venue' | 'extra' | 'boat', id: string, i: number }[]}
 */
export function itemsOf(world, data) {
  const out = [];
  const { landmarks, anchors } = world.places;
  const flags = flagsOf(world);
  const { bld, props } = data;
  for (let q = 0; q < 4; q++) {
    for (let i = bld.qStart[q]; i < bld.qStart[q + 1]; i++) {
      const f = bld.flags[i];
      if (f & flags.landmark) out.push({ key: `b${i}`, q, kind: 'landmark', id: landmarks.id[bld.ref[i]], i });
      else if (f & flags.venue) out.push({ key: `b${i}`, q, kind: 'venue', id: anchors.id[bld.ref[i]], i });
    }
    for (let i = props.qStart[q]; i < props.qStart[q + 1]; i++) {
      if (props.type[i] === world.ids.propType.venueBoat && props.ref[i] >= 0) out.push({ key: `p${i}`, q, kind: 'boat', id: anchors.id[props.ref[i]], i });
    }
  }
  for (const x of EXTRAS) {
    const at = extraPlace(world, x);
    if (!at || at.x < data.x0 || at.x >= data.x1 || at.z < data.z0 || at.z >= data.z1) continue;
    out.push({ key: x.id, q: (at.x >= (data.x0 + data.x1) / 2 ? 1 : 0) + (at.z >= (data.z0 + data.z1) / 2 ? 2 : 0), kind: 'extra', id: x.id, i: -1 });
  }
  return out;
}

/** Place of an extra, or null when its landmark is not in this world. */
function extraPlace(world, x) {
  const i = world.places.landmarks.index.get(x.near);
  if (i === undefined) return null;
  return { x: world.places.landmarks.xz[2 * i] + x.offset[0], z: world.places.landmarks.xz[2 * i + 1] + x.offset[1] };
}

/** Heights of the ground under and round a ring of a frame, relative to the frame. */
function groundOf(world, frame, ring) {
  const at = (x, z) => {
    const p = toWorld(frame, x, z);
    return world.heightAt(p[0], p[1]) - frame.y;
  };
  let min = Infinity;
  let max = -Infinity;
  const see = (x, z) => {
    const y = at(x, z);
    min = Math.min(min, y);
    max = Math.max(max, y);
  };
  let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let k = 0; k < ring.length; k++) {
    const e = edge(ring, k);
    const n = Math.max(1, Math.ceil(e.l / 4));
    for (let i = 0; i < n; i++) see(...on(e, (e.l * i) / n));
    x0 = Math.min(x0, e.p[0]); x1 = Math.max(x1, e.p[0]);
    z0 = Math.min(z0, e.p[1]); z1 = Math.max(z1, e.p[1]);
  }
  const step = Math.max(5, Math.sqrt(((x1 - x0) * (z1 - z0)) / 200));
  for (let x = x0 + step / 2; x < x1; x += step) for (let z = z0 + step / 2; z < z1; z += step) if (inside(ring, x, z)) see(x, z);
  return { at, min, max };
}

/** Is a point outside every carriageway and in no other building of its tile? */
function freeAt(world, bld, own, x, z) {
  const hit = world.roads.nearestEdge(x, z, { maxDist: 20 });
  if (hit && hit.dist < world.roads.edges.width[hit.edge] / 2 + 0.4) return false;
  for (let i = 0; i < bld.count; i++) {
    if (i === own) continue;
    const r = bld.ringStart[i];
    let within = false;
    for (let v = bld.vertStart[r], w = bld.vertStart[r + 1] - 1; v < bld.vertStart[r + 1]; w = v++) {
      const [az, bz] = [bld.xz[2 * v + 1], bld.xz[2 * w + 1]];
      if ((az > z) !== (bz > z) && x < ((bld.xz[2 * w] - bld.xz[2 * v]) * (z - az)) / (bz - az) + bld.xz[2 * v]) within = !within;
    }
    if (within) return false;
  }
  return true;
}

/** The part of a site that every builder may use. */
function common(world, frame, rings, party) {
  const lights = [];
  return {
    frame, rings, party, base: frame.y, lights,
    door: null,
    /** The way in is in the middle of this edge: a point `out` metres before it, open to who walks up. */
    enter(e, out = 1.6) {
      const [x, z] = on(e, e.l / 2, out);
      this.door = { x, z, turn: Math.atan2(e.nx, -e.nz) };
    },
    ground: groundOf(world, frame, rings[0]),
    world: (x, z) => world.heightAt(x, z) - frame.y,
    landmark(id) {
      const i = world.places.landmarks.index.get(id);
      return i === undefined ? null : toLocal(frame, world.places.landmarks.xz[2 * i], world.places.landmarks.xz[2 * i + 1]);
    },
    light(x, y, z, { intensity = 20, distance = 12, color = [1, 0.74, 0.45] } = {}) {
      const p = toWorld(frame, x, z);
      lights.push({ x: p[0], y: frame.y + y, z: p[1], intensity, distance, color });
    },
  };
}

/**
 * Builder and site of an item of `itemsOf`.
 * @returns {{ build: GeneratorFunction, site: object, source: string }}
 */
export function siteOf(world, data, item) {
  const { bld, props } = data;
  if (item.kind === 'extra') {
    const x = EXTRAS.find((e) => e.id === item.id);
    const at = extraPlace(world, x);
    const frame = { x: at.x, y: 0, z: at.z, heading: (x.front * Math.PI) / 180 };
    const h = x.size / 2;
    const ring = [[-h, -h], [-h, h], [h, h], [h, -h]];
    return { build: x.build, source: 'dedicated', site: { ...common(world, frame, [ring], [[0, 0, 0, 0]]), w: x.size, d: x.size, H: 8, floors: 0, palette: '', seed: 1, tables: [] } };
  }
  if (item.kind === 'boat') {
    const { build } = VENUES[item.id] && VENUES[item.id].floats ? VENUES[item.id] : VENUES['venue.nigel_boat'];
    const pose = { x: props.xz[2 * item.i], y: props.y[item.i], z: props.xz[2 * item.i + 1], heading: props.heading[item.i] };
    return { build, source: VENUES[item.id] ? 'dedicated' : 'kind', pose, site: { frame: { x: 0, y: 0, z: 0, heading: 0 }, lights: [], tables: [] } };
  }
  const { rings, party } = ringsOf(bld, item.i);
  const venue = item.kind === 'venue';
  const centre = fitFrame(rings[0]);
  let heading;
  if (venue) heading = world.anchor(item.id).heading;
  else {
    const f = frontOf(item.id);
    heading = typeof f === 'number' ? f : towardsStreet(world, centre.x, centre.z, f === 'circuit');
  }
  const fit = fitFrame(rings[0], heading);
  const frame = { x: fit.x, y: bld.base[item.i], z: fit.z, heading: fit.heading };
  const local = rings.map((r) => r.map((p) => toLocal(frame, p[0], p[1])));
  const { classes } = world;
  const site = {
    ...common(world, frame, local, party), w: fit.w, d: fit.d, H: bld.eave[item.i] - bld.base[item.i],
    free: (x, z) => freeAt(world, bld, item.i, ...toWorld(frame, x, z)), floors: bld.floors[item.i], palette: classes.palette[bld.palette[item.i]].name,
    seed: hash32(Math.round(rings[0][0][0] * 10), Math.round(rings[0][0][1] * 10)) % 251, tables: [],
  };
  if (venue) {
    for (let p = 0; p < props.count; p++) {
      if (props.type[p] !== world.ids.propType.table || props.ref[p] !== bld.ref[item.i]) continue;
      const [x, z] = toLocal(frame, props.xz[2 * p], props.xz[2 * p + 1]);
      site.tables.push({ x, y: props.y[p] - frame.y, z });
    }
    const known = VENUES[item.id];
    return { build: (known || VENUE).build, source: known ? 'dedicated' : 'kind', site };
  }
  const kind = classes.landmarkKind[world.places.landmarks.kind[bld.ref[item.i]]].name;
  return { ...landmarkBuilder(item.id, kind), site };
}

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** Box round points `[x, z]` between two heights. */
export function boundsOf(points, y0, y1) {
  const b = { min: { x: Infinity, y: y0, z: Infinity }, max: { x: -Infinity, y: y1, z: -Infinity } };
  for (const [x, z] of points) {
    b.min.x = Math.min(b.min.x, x); b.min.z = Math.min(b.min.z, z);
    b.max.x = Math.max(b.max.x, x); b.max.z = Math.max(b.max.z, z);
  }
  return b;
}

/** Place, size and named points of a venue, from its anchor alone: valid wherever the player is. Null for an unknown id. */
export function venueOf(world, id) {
  const a = world.anchor(id);
  if (!a || a.kind !== 'venue') return null;
  const { spec } = VENUES[id] || VENUE;
  const frame = { x: a.x, y: a.y, z: a.z, heading: a.heading };
  const points = {};
  for (const [name, [r, f, turn, up = 0]] of Object.entries(spec.points)) {
    const [x, z] = toWorld(frame, r, -f);
    points[name] = { x, y: (spec.level === 'anchor' ? a.y : world.heightAt(x, z)) + up, z, heading: wrap(a.heading + turn) };
  }
  const [w, d, h] = spec.size;
  const c = spec.centre || [0, 0];
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => toWorld(frame, c[0] + (i * w) / 2, -c[1] + (j * d) / 2));
  const ground = spec.level === 'anchor' ? 0 : Math.min(...corners.map(([x, z]) => world.heightAt(x, z)));
  return {
    id, position: { x: a.x, y: a.y, z: a.z }, heading: a.heading, bounds: boundsOf(corners, ground, ground + h),
    entrance: { ...(points.door || points.entrance || points.gangway || points.counter) }, points, exact: true,
  };
}

/** Box and entrance of one landmark record in the world, after its model is built (the builder says where the door is; without one, the middle of the front). */
export function recordBox(site) {
  const { frame, rings } = site;
  if (!site.door) site.enter(edge(rings[0], frontEdge(rings[0])));
  const { door } = site;
  const corners = rings[0].map(([x, z]) => toWorld(frame, x, z));
  const [x, z] = toWorld(frame, door.x, door.z);
  return {
    bounds: boundsOf(corners, frame.y, frame.y + site.H),
    entrance: { x, z, y: frame.y + site.ground.at(door.x, door.z), heading: wrap(frame.heading + door.turn + Math.PI) },
    area: site.w * site.d,
    gate: !!site.gate,
  };
}

