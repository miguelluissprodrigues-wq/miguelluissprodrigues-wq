/**
 * The town around the listener. `Place` looks at the world data and says what is near; `ambienceMix` is the table that turns a
 * place, an hour and a weather into levels; `Beds` plays them; `Moments` adds the single things: a wave, a gull, cups, thunder.
 */
import { Glide } from './synth/nodes.js';
import { SOUNDS } from './bank/index.js';

const clamp = (v, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
/** 1 up to `near` metres, 0 from `far` on, steeper near the beginning. */
export const fall = (d, near, far) => clamp((far - d) / (far - near)) ** 2;

/** Curves through points `[hour, value]`, round the clock. */
export function curve(points, h) {
  h = ((h % 24) + 24) % 24; const n = points.length;
  for (let i = 0; i < n; i++) { const [a, u] = points[i]; const [b0, w] = points[(i + 1) % n]; const b = i === n - 1 ? b0 + 24 : b0; const x = h < points[0][0] ? h + 24 : h; if (x >= a && x < b) return u + (w - u) * smooth(a, b, x); }
  return points[0][1];
}
/** Traffic (peaks at 9 and 18:30), people out and about, heat, darkness for the insects: 0…1 by the hour. */
export const TRAFFIC = [[0, 0.22], [3, 0.08], [6, 0.2], [8.5, 1], [11, 0.7], [15, 0.7], [18.3, 1], [20.5, 0.6], [23, 0.3]];
export const PEOPLE = [[0, 0.35], [2, 0.06], [7, 0.12], [9.5, 0.5], [12.5, 0.9], [15, 0.6], [18, 0.75], [20.5, 1], [22.5, 0.85]];
export const HEAT = [[0, 0], [9.5, 0], [12, 0.8], [15, 1], [17.5, 0.8], [20, 0], [23, 0]];
export const DARK = [[0, 1], [4.5, 0.8], [6, 0], [20.6, 0], [22, 1]];

/** Names of the beds. */
export const BEDS = ['surf', 'lap', 'hum', 'murmur', 'cicadas', 'crickets', 'wind', 'pines', 'rain'];

/**
 * Levels of the beds, 0…1.
 * @param {{ sea: number, exposure: number, green: number, forest: number, town: number, road: number, height: number }} place `sea`: m to the water; `exposure`:
 *   0…1 to the swell; `green`, `forest`: share of plants and of trees around; `town`: cafés and squares near; `road`: 0…1 of the
 *   nearest large road
 * @param {{ hour: number, wind: number, rain: number, cloud: number, fog: number }} sky `wind` in m/s
 */
export function ambienceMix(place, sky, out = {}) {
  const dry = 1 - clamp(sky.rain * 1.4); const breeze = clamp(sky.wind / 11); const open = Math.max(fall(place.sea, 0, 500), clamp(place.height / 150) * 0.7, 0.25);
  // In the bay the surf is a murmur from the whole shore, which thins out slowly: never quite gone within some 300 m.
  out.surf = Math.max((0.14 + 0.86 * clamp(place.exposure)) * (0.55 + 0.45 * breeze) * fall(place.sea, 25, place.exposure > 0.5 ? 800 : 420), 0.12 * (1 - smooth(180, 420, place.sea)));
  out.lap = (1 - 0.75 * clamp(place.exposure)) * Math.max(fall(place.sea, 4, 75), 0.3 * (1 - smooth(40, 240, place.sea))) * 0.7;
  out.hum = clamp(place.road) * curve(TRAFFIC, sky.hour) * 0.8 + 0.05 * curve(TRAFFIC, sky.hour);
  out.murmur = clamp(place.town) * curve(PEOPLE, sky.hour) * (0.25 + 0.75 * dry) * 0.75;
  // Between houses the insects sit in single gardens and trees: fewer of them, and further off.
  const insects = 1 - 0.6 * clamp(place.town);
  out.cicadas = clamp(place.green * 1.3) * insects * curve(HEAT, sky.hour) * clamp(1.15 - sky.cloud) * smooth(60, 380, place.sea) * dry * (1 - clamp(sky.fog)) * 0.85;
  out.crickets = clamp(place.green * 1.4) * insects * curve(DARK, sky.hour) * smooth(15, 160, place.sea) * dry * 0.7;
  out.wind = breeze * open * 0.6;
  out.pines = clamp(place.forest * 1.4) * clamp(sky.wind / 9) * 0.6;
  out.rain = clamp(sky.rain * 1.15) * 0.8;
  return out;
}

/** Loudness of a full bed. The open sea and the rain fill the picture; the quiet beds have to be heard on a telephone, too. */
const LEVEL = { surf: 0.95, lap: 0.62, hum: 0.62, murmur: 0.85, cicadas: 0.58, crickets: 0.7, wind: 0.7, pines: 0.58, rain: 0.9 };
const PLANTS = ['lawn', 'meadow', 'scrub', 'forest', 'garden', 'golf', 'farmland', 'dune'];
const RINGS = [6, 14, 28, 50, 85, 110, 140, 180, 220, 270, 330, 400, 480, 580, 700]; const DIRS = 16;

/** What is around a point, from the world data. `look` does a part of the work each call. */
export class Place {
  constructor(world, ocean) {
    this.world = world; this.ocean = ocean; this.sea = 1e4; this.seaX = 0; this.seaZ = 0; this.exposure = 0; this.green = 0; this.forest = 0; this.town = 0; this.road = 0; this.height = 0; this.cafes = []; this.k = 0;
    const s = world.ids?.surface || {}; this.plants = new Uint8Array(256); for (const n of PLANTS) if (s[n] !== undefined) this.plants[s[n]] = 1; this.woods = s.forest ?? -1;
    const c = world.ids?.roadClass || {}; this.big = (1 << c.motorway) | (1 << c.motorwayLink) | (1 << c.primary) | (1 << c.secondary); this.hit = {};
    const f = world.places?.facilities; const kinds = world.ids?.facilityKind || {}; this.f = f; this.cafe = kinds.cafe; this.square = kinds.square; this.hotel = kinds.hotel; this.market = kinds.supermarket;
  }

  /** @returns {boolean} whether something was looked at anew */
  look(x, z, all = false) {
    for (let i = 0; i < (all ? 3 : 1); i++) { if (this.k === 0) this._ground(x, z); else if (this.k === 1) this._town(x, z); else this._road(x, z); this.k = (this.k + 1) % 3; }
  }

  _ground(x, z) {
    const { world } = this; const b = world.bounds; let best = 1e4; let n = 0; let green = 0; let wood = 0; this.height = world.heightAt(x, z);
    if (this.height < 0) { best = 0; this.seaX = x; this.seaZ = z; }
    for (const r of RINGS) for (let k = 0; k < DIRS; k++) {
      const a = (k + (r % 3) / 3) * (2 * Math.PI / DIRS); const px = x + r * Math.sin(a); const pz = z - r * Math.cos(a);
      if (b && (px < b.xMin || px > b.xMax || pz < b.zMin || pz > b.zMax)) continue;
      if (r < best && world.heightAt(px, pz) < 0) { best = r; this.seaX = px; this.seaZ = pz; }
      // The cover raster holds natural ground only: in a town it says `garden` under streets and squares. The fine class decides.
      if (r <= 85) { n++; const c = world.coverAt(px, pz); if (this.plants[c] && this.plants[world.surfaceAt(px, pz)]) { green++; if (c === this.woods) wood++; } }
    }
    this.sea = best; this.green = n ? green / n : 0; this.forest = n ? wood / n : 0; if (best < 1e4) this.exposure = this.ocean?.exposureAt?.(this.seaX, this.seaZ) ?? 0.4;
  }

  _town(x, z) {
    const { f } = this; this.cafes.length = 0; let sum = 0; if (!f) return;
    for (let i = 0; i < f.count; i++) {
      const k = f.kind[i]; const w = k === this.cafe ? 1 : k === this.square ? 0.9 : k === this.hotel ? 0.3 : k === this.market ? 0.4 : 0; if (!w) continue;
      const dx = f.xz[2 * i] - x; const dz = f.xz[2 * i + 1] - z; const d = Math.hypot(dx, dz); if (d > 130) continue;
      sum += w * fall(d, 5, 130); if (k === this.cafe && d < 60) this.cafes.push({ x: f.xz[2 * i], y: f.y[i], z: f.xz[2 * i + 1] });
    }
    this.town = clamp(sum * 0.62);
  }

  _road(x, z) {
    const { roads } = this.world; if (!roads) return;
    const h = roads.nearestEdge(x, z, { classMask: this.big, maxDist: 420 }, this.hit);
    this.road = h ? fall(h.dist, 8, 420) * [1, 0.8, 0.85, 0.65][roads.edges.cls[h.edge]] : 0;
  }
}

export class Beds {
  constructor({ graph, bank, tier }) { this.nodes = graph.nodes; this.graph = graph; this.bank = bank; this.tier = tier; this.on = new Map(); this.mix = {}; }
  get sources() { return this.on.size; }

  /** @param {object} mix of `ambienceMix` */
  update(now, mix) {
    this.order = BEDS.map((n) => [n, mix[n] * LEVEL[n]]).sort((a, b) => b[1] - a[1]);
    this.order.forEach(([name, gain], i) => {
      let b = this.on.get(name); const want = i < this.tier.beds && gain > 0.004 ? gain : 0;
      if (!b) {
        if (!want || this.on.size >= this.tier.beds) return;
        const buffer = this.bank.any(name); if (!buffer) return;
        const src = this.nodes.source(buffer, { loop: true }); const amp = this.nodes.gain(0); src.connect(amp); amp.connect(this.graph.buses[SOUNDS[name].bus]); src.start(now, Math.random() * buffer.duration);
        this.on.set(name, b = { src, amp, gain: new Glide(amp.gain, 0.8, 0.02), quiet: 0 });
      }
      b.gain.to(want, now);
      if (want) b.quiet = 0; else if (!b.quiet) b.quiet = now + 4.5; else if (now > b.quiet) { b.src.stop(); this.nodes.drop(b.src, b.amp); this.on.delete(name); }
    });
  }

  dispose() { for (const b of this.on.values()) { try { b.src.stop(); } catch { /* ended */ } this.nodes.drop(b.src, b.amp); } this.on.clear(); }
}

/** Single sounds of the place, at times that nobody can foresee. */
export class Moments {
  constructor({ voices, listener, world, random }) { Object.assign(this, { voices, listener, world, random }); this.t = { wave: 2, gull: 3, clatter: 2, thunder: 12 }; }

  update(dt, place, mix, sky) {
    const { t, voices, listener: l, random } = this; for (const k in t) t[k] -= dt;
    if (t.wave < 0) {
      t.wave = (5.5 + 6 * random()) / (0.7 + 0.5 * place.exposure);
      if (place.sea < 320) {
        // A wave breaks somewhere along the shore, not always at the nearest point.
        const dx = place.seaX - l.x; const dz = place.seaZ - l.z; const s = (random() - 0.5) * (40 + place.sea);
        const n = Math.hypot(dx, dz) || 1; voices.play('wave', { x: place.seaX - (dz / n) * s, y: 0, z: place.seaZ + (dx / n) * s, gain: 0.2 + 0.95 * place.exposure * (0.7 + 0.3 * clamp(sky.wind / 10)), pitch: 1.18 - 0.35 * place.exposure });
      }
    }
    if (t.gull < 0) {
      t.gull = 4 + 13 * random() ** 1.4; const day = smooth(5.8, 7, sky.hour) * (1 - smooth(20.6, 21.6, sky.hour));
      if (place.sea < 420 && random() < day * (1 - 0.7 * sky.rain)) { const a = random() * 2 * Math.PI; const r = 14 + 60 * random(); voices.play('gull', { x: l.x + (place.seaX - l.x) * 0.4 + r * Math.sin(a), y: l.y + 12 + 14 * random(), z: l.z + (place.seaZ - l.z) * 0.4 + r * Math.cos(a), gain: 0.6 + 0.5 * random(), wet: 0.1 }); }
    }
    if (t.clatter < 0) {
      t.clatter = 1.6 + 6 * random(); const c = place.cafes[Math.floor(random() * place.cafes.length)];
      if (c && random() < curve(PEOPLE, sky.hour) * (1 - 0.8 * sky.rain)) voices.play('clatter', { x: c.x + 6 * (random() - 0.5), y: c.y + 1, z: c.z + 6 * (random() - 0.5), gain: 0.5 + 0.6 * random(), wet: 0.15 });
    }
    if (t.thunder < 0) {
      t.thunder = 22 + 55 * random();
      if (sky.rain > 0.45) { const a = random() * 2 * Math.PI; const r = 900 + 3500 * random(); voices.play('thunder', { x: l.x + r * Math.sin(a), y: 400, z: l.z + r * Math.cos(a), gain: 1.4 + 1.6 * random() }); }
    }
  }
}
