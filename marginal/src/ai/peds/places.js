/**
 * What kind of place a point is (the contexts of `population.js`), from the stations, squares, cafés, beaches and
 * viewpoints of `places.json` and the use of the buildings around. Three-free.
 */
const CELL = 100;
/** Points for the bustle of a centre, by kind of facility. */
const BUSTLE = { cafe: 3, square: 3, hotel: 1.5, church: 1, supermarket: 1.5, pharmacy: 0.7, taxiRank: 1.5 };
const CENTRE = 9;                                  // points within 260 m, falling off, that make a centre
const SEASIDE = 45;                                // a path this near the sea is a seaside path

export class PlaceField {
  constructor(world) {
    this.world = world;
    const { facilities: f, landmarks: l } = world.places; const F = world.ids.facilityKind; const L = world.ids.landmarkKind;
    const name = (table, id) => world.classes[table][id].name;
    this.stations = []; this.views = []; this.quays = []; this.parks = []; this.bustle = [];
    for (let i = 0; i < f.count; i++) {
      const x = f.xz[2 * i]; const z = f.xz[2 * i + 1];
      if (f.kind[i] === F.trainStation) this.stations.push({ x, z, r: 95 });
      if (f.kind[i] === F.viewpoint) this.views.push({ x, z, r: 26 });
      const b = BUSTLE[name('facilityKind', f.kind[i])]; if (b) this.bustle.push({ x, z, b });
    }
    for (let i = 0; i < l.count; i++) {
      const p = { x: l.xz[2 * i], z: l.xz[2 * i + 1], r: l.radius[i] };
      if (l.kind[i] === L.station) this.stations.push({ ...p, r: Math.max(70, p.r) });
      else if (l.kind[i] === L.viewpoint || l.kind[i] === L.lighthouse || l.kind[i] === L.cape) this.views.push({ ...p, r: Math.min(45, p.r) });
      else if (l.kind[i] === L.harbour) this.quays.push({ ...p, r: Math.max(80, p.r) });
      else if (l.kind[i] === L.park) this.parks.push(p);
    }
    const a = world.places.anchors;
    for (let i = 0; i < a.count; i++) if (world.classes.meetType[a.type[i]].name === 'quay') this.quays.push({ x: a.xz[2 * i], z: a.xz[2 * i + 1], r: 90 });
    const { bounds: b } = world;
    this.nx = Math.ceil((b.xMax - b.xMin) / CELL); this.nz = Math.ceil((b.zMax - b.zMin) / CELL);
    this.shops = new Uint16Array(this.nx * this.nz); this.works = new Uint16Array(this.nx * this.nz); this.homes = new Uint16Array(this.nx * this.nz);
    this.seen = new Set();
    this.score = new Float32Array(this.nx * this.nz).fill(-1);
  }

  cell(x, z) {
    const { bounds: b } = this.world; const i = Math.floor((x - b.xMin) / CELL); const j = Math.floor((z - b.zMin) / CELL);
    return (i < 0 ? 0 : i >= this.nx ? this.nx - 1 : i) + (j < 0 ? 0 : j >= this.nz ? this.nz - 1 : j) * this.nx;
  }

  /** Count the buildings of a loaded tile, once. @returns whether it was new */
  learn(tile) {
    if (this.seen.has(tile.key)) return false; this.seen.add(tile.key);
    const { bld } = tile.data; const K = this.world.classes.buildingKind; const shop = 1 << this.world.ids.bldFlag.shop;
    for (let i = 0; i < bld.count; i++) {
      const v = bld.vertStart[bld.ringStart[i]]; const c = this.cell(bld.xz[2 * v], bld.xz[2 * v + 1]); const k = K[bld.kind[i]].name;
      if (bld.flags[i] & shop || k === 'commercial') this.shops[c]++;
      if (k === 'industrial') this.works[c]++; else if (k !== 'annex' && k !== 'canopy') this.homes[c]++;
    }
    return true;
  }

  around(list, c) {
    let n = 0; const i = c % this.nx; const j = (c - i) / this.nx;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const x = i + a; const z = j + b; if (x >= 0 && z >= 0 && x < this.nx && z < this.nz) n += list[x + z * this.nx]; }
    return n;
  }

  /** Points of bustle round the cell of (x, z). */
  bustleAt(x, z) {
    const c = this.cell(x, z);
    if (this.score[c] < 0) {
      const { bounds: b } = this.world; const i = c % this.nx; const j = (c - i) / this.nx; let s = 0;
      const px = b.xMin + (i + 0.5) * CELL; const pz = b.zMin + (j + 0.5) * CELL;
      for (const f of this.bustle) { const d = Math.hypot(f.x - px, f.z - pz); if (d < 260) s += f.b * (1 - d / 260); }
      this.score[c] = s;
    }
    return this.score[c] + 0.12 * this.around(this.shops, c);
  }

  static within(list, x, z) { for (const p of list) if ((p.x - x) ** 2 + (p.z - z) ** 2 < p.r * p.r) return true; return false; }

  /** Is the sea within `r` metres (sampled in eight directions)? */
  seaWithin(x, z, r) {
    const { world } = this; const b = world.bounds;
    for (let k = 0; k < 8; k++) for (const d of [r / 2, r]) {
      const px = x + Math.cos(k * Math.PI / 4) * d; const pz = z + Math.sin(k * Math.PI / 4) * d;
      if (px > b.xMin && px < b.xMax && pz > b.zMin && pz < b.zMax && world.heightAt(px, pz) < -0.1) return true;
    }
    return false;
  }

  /** @param {number} [kind] `pathKind` id of the path there @returns {string} context */
  contextAt(x, z, kind = -1) {
    const { world } = this; const P = world.ids.pathKind; const S = world.ids.surface;
    const s = world.surfaceAt(x, z);
    if (kind === P.beach || ((s === S.sand || s === S.dune) && kind !== P.promenade)) return 'beach';
    if (PlaceField.within(this.stations, x, z)) return 'station';
    if (PlaceField.within(this.views, x, z)) return 'viewpoint';
    const c = this.cell(x, z); const homes = this.around(this.homes, c); const works = this.around(this.works, c);
    const sea = this.seaWithin(x, z, SEASIDE);
    if (sea && PlaceField.within(this.quays, x, z)) return 'quay';
    if (kind === P.promenade) return 'promenade';
    const bustle = this.bustleAt(x, z);
    if (sea && kind !== P.pavement && kind !== P.crossing) return homes > 4 ? 'promenade' : 'coast';
    if (works > 3 && works * 3 > homes) return 'industrial';
    if (bustle > CENTRE) return 'centre';
    if (PlaceField.within(this.parks, x, z) && kind !== P.pavement) return 'park';
    if (sea && homes <= 4) return 'coast';
    return homes > 3 ? 'suburb' : 'rural';
  }
}
