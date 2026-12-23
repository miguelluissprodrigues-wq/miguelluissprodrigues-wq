/**
 * `world.places`: zones, landmarks, facilities, anchors (docs/DATA_FORMAT.md 11).
 */
import { prefix, scaled, decodePoints, groundY } from './decode.js';

const DEG = Math.PI / 180;

/** Decode `places.json` into the shape of DATA_FORMAT 11.5. */
export function decodePlaces(j, world) {
  if (j.v !== 1) throw new Error('places.json version');
  const z = j.zones;
  const Z = z.name.length;
  const k = 0.1;
  const ringStart = prefix(z.rings);
  const R = z.n.length;
  const vertStart = new Uint32Array(R + 1);
  const xz = new Float32Array(z.xz.length);
  const hole = new Uint8Array(R);
  for (let r = 0, v = 0; r < R; r++) {
    hole[r] = z.n[r] < 0 ? 1 : 0;
    for (let i = 0, m = Math.abs(z.n[r]), X = 0, Y = 0; i < m; i++, v++) {
      X += z.xz[2 * v];
      Y += z.xz[2 * v + 1];
      xz[2 * v] = X * k;
      xz[2 * v + 1] = Y * k;
    }
    vertStart[r + 1] = v;
  }
  const bbox = new Float32Array(4 * Z);             // a point zone keeps an empty (inverted) box
  for (let i = 0; i < Z; i++) {
    let x0 = Infinity;
    let z0 = Infinity;
    let x1 = -Infinity;
    let z1 = -Infinity;
    for (let v = vertStart[ringStart[i]]; v < vertStart[ringStart[i + 1]]; v++) {
      x0 = Math.min(x0, xz[2 * v]);
      x1 = Math.max(x1, xz[2 * v]);
      z0 = Math.min(z0, xz[2 * v + 1]);
      z1 = Math.max(z1, xz[2 * v + 1]);
    }
    bbox.set([x0, z0, x1, z1], 4 * i);
  }
  const pts = (s) => {
    const p = decodePoints(s.xz, 0, 0, k);
    return { xz: p, y: groundY(world, p, s.y || []) };
  };
  const a = j.anchors;
  const f = j.facilities;
  const l = j.landmarks;
  return {
    zones: {
      count: Z, name: z.name, kind: Uint8Array.from(z.kind), label: decodePoints(z.label, 0, 0, k),
      area: scaled(z.area, 100), ringStart, hole, vertStart, xz, bbox,
    },
    landmarks: {
      count: l.id.length, id: l.id, kind: Uint8Array.from(l.kind), name: l.name, ...pts(l),
      radius: scaled(l.radius, 1), index: new Map(l.id.map((id, i) => [id, i])),
    },
    facilities: { count: f.kind.length, kind: Uint8Array.from(f.kind), ...pts(f), heading: scaled(f.heading, DEG) },
    anchors: {
      count: a.id.length, id: a.id, kind: Uint8Array.from(a.kind), type: Uint8Array.from(a.type), ...pts(a),
      heading: scaled(a.heading, DEG), zone: Int16Array.from(a.zone), index: new Map(a.id.map((id, i) => [id, i])),
    },
  };
}

function zoneContains(zones, i, x, z) {
  const { bbox, ringStart, vertStart, xz } = zones;
  if (!(x >= bbox[4 * i] && z >= bbox[4 * i + 1] && x <= bbox[4 * i + 2] && z <= bbox[4 * i + 3])) return false;
  let inside = false;
  for (let r = ringStart[i]; r < ringStart[i + 1]; r++) {
    const v1 = vertStart[r + 1];
    for (let v = vertStart[r], w = v1 - 1; v < v1; w = v++) {
      const az = xz[2 * v + 1];
      const bz = xz[2 * w + 1];
      if ((az > z) !== (bz > z) && x < ((xz[2 * w] - xz[2 * v]) * (z - az)) / (bz - az) + xz[2 * v]) inside = !inside;
    }
  }
  return inside;
}

/**
 * Index of the zone at a point (DATA_FORMAT 11.1), or −1: smallest containing polygon,
 * else the nearest point zone within `pointRadius`, else the containing fallback zone.
 */
export function zoneIndexAt(zones, zoneKinds, pointRadius, x, z) {
  let best = -1;
  let fallback = -1;
  let point = -1;
  let pointD2 = pointRadius * pointRadius;
  for (let i = 0; i < zones.count; i++) {
    if (zones.ringStart[i] === zones.ringStart[i + 1]) {
      const dx = x - zones.label[2 * i];
      const dz = z - zones.label[2 * i + 1];
      const d2 = dx * dx + dz * dz;
      if (d2 < pointD2 || (point < 0 && d2 <= pointD2)) {
        pointD2 = d2;
        point = i;
      }
    } else if (zoneKinds[zones.kind[i]].fallback) {
      if ((fallback < 0 || zones.area[i] < zones.area[fallback]) && zoneContains(zones, i, x, z)) fallback = i;
    } else if ((best < 0 || zones.area[i] < zones.area[best]) && zoneContains(zones, i, x, z)) {
      best = i;
    }
  }
  return best >= 0 ? best : point >= 0 ? point : fallback;
}
