/** From the data to what a builder gets: frames, footprints, ground, the points of a venue. No three, runs in Node. */
import { hash32 } from '../../core/hash.js';
import { EXTRAS, VENUE, VENUES, frontOf, landmarkBuilder, solidsAt } from './registry.js';
import { edge, fitFrame, frontEdge, inside, on, ringsOf, toLocal, toWorld } from './shape.js';

/** Bit masks of the building flags of a world. */
export const flagsOf = (world) => ({ landmark: 1 << world.ids.bldFlag.landmark, venue: 1 << world.ids.bldFlag.venue });

const near = { maxDist: 120 };
const BREATH = 48;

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
    if (world.gone?.has(x.near)) continue;            // `era`: not built yet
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

/** Heights of the ground under and round a ring of a frame, relative to the frame. Yields every `BREATH` samples. */
function* groundOf(world, frame, ring) {
  const at = (x, z) => {
    const p = toWorld(frame, x, z);
    return world.heightAt(p[0], p[1]) - frame.y;
  };
  let min = Infinity;
  let max = -Infinity;
  let seen = 0;
  const see = (x, z) => {
    seen++;
    const y = at(x, z);
    min = Math.min(min, y);
    max = Math.max(max, y);
  };
  let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let k = 0; k < ring.length; k++) {
    const e = edge(ring, k);
    const n = Math.max(1, Math.ceil(e.l / 4));
    for (let i = 0; i < n; i++) {
      see(...on(e, (e.l * i) / n));
      if (seen % BREATH === 0) yield;
    }
    x0 = Math.min(x0, e.p[0]); x1 = Math.max(x1, e.p[0]);
    z0 = Math.min(z0, e.p[1]); z1 = Math.max(z1, e.p[1]);
  }
  const step = Math.max(5, Math.sqrt(((x1 - x0) * (z1 - z0)) / 200));
  for (let x = x0 + step / 2; x < x1; x += step) {
    for (let z = z0 + step / 2; z < z1; z += step) if (inside(ring, x, z)) see(x, z);
    if (seen > BREATH) {
      seen = 0;
      yield;
    }
  }
  return { at, min, max };
}

/**
 * Is a point outside every carriageway and in no other building of its tile? `(x, z)` in world metres, within 12 m of the `own` record; the houses
 * near it are looked up at the first question.
 */
function freeAt(world, bld, own) {
  const ringBox = (i) => {
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    const r = bld.ringStart[i];
    for (let v = bld.vertStart[r]; v < bld.vertStart[r + 1]; v++) {
      const [x, z] = [bld.xz[2 * v], bld.xz[2 * v + 1]];
      if (x < box[0]) box[0] = x;
      if (z < box[1]) box[1] = z;
      if (x > box[2]) box[2] = x;
      if (z > box[3]) box[3] = z;
    }
    return box;
  };
  let near = null;
  return (x, z) => {
    if (!near) {
      near = [];
      const b = ringBox(own);
      for (let i = 0; i < bld.count; i++) {
        if (i === own) continue;
        const c = ringBox(i);
        if (c[0] < b[2] + 12 && c[2] > b[0] - 12 && c[1] < b[3] + 12 && c[3] > b[1] - 12) near.push(ringsOf(bld, i).rings[0]);
      }
    }
    if (near.some((ring) => inside(ring, x, z))) return false;
    const hit = world.roads.nearestEdge(x, z, { maxDist: 20 });
    return !(hit && hit.dist < world.roads.edges.width[hit.edge] / 2 + 0.4);
  };
}

/** The part of a site that every builder may use. */
function* common(world, frame, rings, party) {
  const lights = [];
  const ground = yield* groundOf(world, frame, rings[0]);
  return {
    frame, rings, party, base: frame.y, lights,
    door: null,
    /** The way in is `at` metres along this edge (default: its middle): a point `out` metres before it, open to who walks up. */
    enter(e, out = 1.6, at = e.l / 2) {
      const [x, z] = on(e, at, out);
      this.door = { x, z, turn: Math.atan2(e.nx, -e.nz) };
    },
    ground,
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
 * Builder and site of an item of `itemsOf`, in steps for a job: the ground under a large house is a few hundred samples.
 * @returns {Generator<void, { build: GeneratorFunction, site: object, source: string }>}
 */
export function* siteSteps(world, data, item) {
  const { bld, props } = data;
  if (item.kind === 'extra') {
    const x = EXTRAS.find((e) => e.id === item.id);
    const at = extraPlace(world, x);
    const frame = { x: at.x, y: 0, z: at.z, heading: (x.front * Math.PI) / 180 };
    const h = x.size / 2;
    const ring = [[-h, -h], [-h, h], [h, h], [h, -h]];
    return { build: x.build, source: 'dedicated', site: { ...(yield* common(world, frame, [ring], [[0, 0, 0, 0]])), w: x.size, d: x.size, H: 8, floors: 0, palette: '', seed: 1, tables: [] } };
  }
  if (item.kind === 'boat') {
    const { build } = VENUES[item.id] && VENUES[item.id].floats ? VENUES[item.id] : VENUES['venue.nigel_boat'];
    const pose = { x: props.xz[2 * item.i], y: props.y[item.i], z: props.xz[2 * item.i + 1], heading: props.heading[item.i] };
    return { build, source: VENUES[item.id] ? 'dedicated' : 'kind', pose, site: { frame: { x: 0, y: 0, z: 0, heading: 0 }, lights: [], tables: [] } };
  }
  const { rings, party } = ringsOf(bld, item.i);
  const venue = item.kind === 'venue';
  const centre = fitFrame(rings[0]);
  const anchor = venue ? world.anchor(item.id) : null;
  let heading;
  if (venue) heading = anchor.heading;
  else {
    const f = frontOf(item.id);
    heading = typeof f === 'number' ? f : towardsStreet(world, centre.x, centre.z, f === 'circuit');
  }
  yield;
  const fit = fitFrame(rings[0], heading);
  // A venue stands in the frame of its anchor, to the centimetre: half a degree is a quarter of a metre at the gate of a long plot.
  const { x, z, heading: turn } = anchor || fit;
  const frame = { x, y: bld.base[item.i], z, heading: turn };
  const local = rings.map((r) => r.map((p) => toLocal(frame, p[0], p[1])));
  const { classes } = world;
  const open = freeAt(world, bld, item.i);
  const site = {
    ...(yield* common(world, frame, local, party)), w: fit.w, d: fit.d, H: bld.eave[item.i] - bld.base[item.i],
    free: (x, z) => open(...toWorld(frame, x, z)), floors: bld.floors[item.i], palette: classes.palette[bld.palette[item.i]].name,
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

/** The same at once, for whoever is not in a hurry. */
export function siteOf(world, data, item) {
  const steps = siteSteps(world, data, item);
  for (;;) {
    const { value, done } = steps.next();
    if (done) return value;
  }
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

/** The solid things in the yard of a venue as boxes in the world: `{ x, y (middle), z, w, h, d, heading }`; empty where there are none. */
export function solidsOf(world, id) {
  const [a, boxes] = [world.anchor(id), solidsAt(id)];
  if (!a || !boxes) return [];
  const frame = { x: a.x, y: a.y, z: a.z, heading: a.heading };
  return boxes((x, z) => world.heightAt(...toWorld(frame, x, z))).map(({ x, y, z, w, h, d, turn }) => {
    const [wx, wz] = toWorld(frame, x, z);
    return { x: wx, y: y + h / 2, z: wz, w, h, d, heading: wrap(a.heading + turn) };
  });
}

/** Space that a berthed boat of the data takes, `[beam, length]` in metres (`BOAT` of the pipeline), and what must stay clear between two hulls. */
const BERTHED = [3, 8.5];
const FENDER = 0.3;

/** Would an ordinary boat of the data lie across the hull of a venue's own boat? `heading` in radians. */
export function crossesBerth(world, x, z, heading) {
  for (const [id, row] of Object.entries(VENUES)) {
    const a = row.floats ? world.anchor(id) : null;
    if (!a) continue;
    const { size, centre } = row.spec;
    const c = toWorld(a, centre[0], -centre[1]);
    const d = [c[0] - x, c[1] - z];
    if (Math.hypot(...d) > (size[0] + BERTHED[1]) / 2 + 2) continue;
    // Two rectangles are apart when they are along the side of one of them: `[heading, half width, half length]`.
    const rects = [[a.heading, size[0] / 2 + FENDER, size[1] / 2 + FENDER], [heading, BERTHED[0] / 2, BERTHED[1] / 2]];
    const apart = rects.some(([h]) => [h, h + Math.PI / 2].some((g) => {
      const u = [Math.cos(g), Math.sin(g)];
      const reach = rects.reduce((sum, [b, w, l]) => sum + w * Math.abs(u[0] * Math.cos(b) + u[1] * Math.sin(b)) + l * Math.abs(-u[0] * Math.sin(b) + u[1] * Math.cos(b)), 0);
      return Math.abs(d[0] * u[0] + d[1] * u[1]) >= reach;
    }));
    if (!apart) return true;
  }
  return false;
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

