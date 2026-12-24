/**
 * Vehicles that are heard: `OwnCar`, the full model of the one the player drives, and `OtherCars`, a few cheap ones for those
 * that pass by. Both read `vehicle.state`, `vehicle.wheels` and `vehicle.input` and change nothing.
 */
import { ENGINES, ENGINE_OF, layerSpeeds, layerWeights } from './bank/engines.js';
import { DOOR_OF, HORN_OF, STARTER_OF } from './bank/road.js';
import { SOUNDS } from './bank/index.js';
import { Glide } from './synth/nodes.js';
import { airTone, doppler, rolloff } from './voices.js';
import { LATER } from './workshop.js';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

const ROLL = {
  roll: ['roll.asphalt', 'asphalt parking track concrete pitch'], stone: ['roll.cobble', 'cobble pavement plaza'], gravel: ['roll.gravel', 'gravel dirt ballast bare rock'],
  soft: ['roll.soft', 'ground sand lawn meadow scrub forest farmland garden golf dune'], water: [null, 'sea water pool'],
};
/** Name of a surface class → group: how tyres roll and slide on it. */
export const GROUND = Object.fromEntries(Object.entries(ROLL).flatMap(([group, [, names]]) => names.split(' ').map((n) => [n, group])));

/** Loudness of an engine, 0…1.1: by speed (share of the redline) and load. */
export const engineLevel = (spin, load) => (0.36 + 0.54 * clamp(spin, 0, 1) ** 0.75) * (0.5 + 0.5 * load);
/** Shares of the two channels of an engine loop. */
export const loadMix = (load, out = []) => { out[0] = 0.12 + 0.88 * load; out[1] = 1 - 0.75 * load; return out; };

/**
 * What the tyres do, from the wheels. `amount` 0…1 of the strongest slide, `group` the ground of that wheel (or of the first that touches).
 */
export function tyreState(vehicle, groupOf, out = {}) {
  out.amount = 0; out.group = null; out.touching = 0; let slideGroup = null;
  const v = Math.abs(vehicle.state.speed);
  for (const w of vehicle.wheels) {
    if (!w.on) continue;
    out.touching++; const g = groupOf(w.surface); if (!out.group) out.group = g;
    const moving = smooth(1.2, 6, Math.max(v, Math.abs(w.omega || 0) * (vehicle.spec.dims.wheelRadius || 0.3)));
    const a = smooth(1, 2.1, w.slide || 0) * moving * clamp((w.load0 ? w.load / w.load0 : 1) * 1.3, 0.2, 1);
    if (a > out.amount) { out.amount = a; slideGroup = g; }
  }
  out.slideGroup = slideGroup || out.group; return out;
}

/** Engines that pop when the pedal is let go, and those with a gearbox that whines all the time. */
const POPS = new Set(['coupe', 'super', 'classic', 'moto']); const WHINES = new Set(['bus', 'scooter', 'minibus']);
const GEAR_GAIN = { bus: 1.6, van: 1.3, classic: 1.4, pickup: 1.2, moto: 0.9, scooter: 0 }; const SQUEAKS = { van: 0.7, classic: 0.8, minibus: 0.6, pickup: 0.5, tuktuk: 0.6 };
const CRANK = { starter: 0.46, 'starter.small': 0.32, 'starter.big': 0.66 };

/** A place for one loop that can change its sound: the old one fades while the new one comes. At most one is leaving. */
class Slot {
  constructor(own, dest) { this.own = own; this.dest = dest; this.name = null; this.now = null; this.old = null; }

  set(name, gain, rate, now) {
    if (this.old && now > this.old.until) { this.own.nodes.drop(this.old.src, this.old.amp); this.old = null; }
    if (name !== this.name && !this.old) {
      const buffer = name ? this.own.bank.any(name) : null;
      if (!name || buffer) {
        if (this.now) this._leave(now);
        this.name = name; this.now = null;
        if (buffer) {
          const { nodes } = this.own; const src = nodes.source(buffer, { loop: true, rate }); const amp = nodes.gain(0); src.connect(amp); amp.connect(this.dest); src.start(now, Math.random() * buffer.duration);
          this.now = { src, amp, gain: new Glide(amp.gain, 0.05), rate: new Glide(src.playbackRate, 0.06) };
        }
      }
    }
    if (this.now) { this.now.gain.to(gain, now); this.now.rate.to(clamp(rate, 0.2, 4), now); }
  }

  _leave(now) { this.now.amp.gain.cancelScheduledValues(0); this.now.amp.gain.setTargetAtTime(0, now, 0.03); this.now.src.stop(now + 0.18); this.old = { ...this.now, until: now + 0.2 }; }
  get sources() { return (this.now ? 1 : 0) + (this.old ? 1 : 0); }
  drop() { for (const x of [this.now, this.old]) if (x) this.own.nodes.drop(x.src, x.amp); this.now = null; this.old = null; }
}

export class OwnCar {
  /**
   * @param {object} o `graph`, `bank`, `voices`, `tier` (a row of TIERS), `groupOf(surfaceId)`, `random`
   * @param {object} vehicle @param {boolean} cold the engine has to be started first
   */
  constructor({ graph, bank, voices, tier, groupOf, random }, vehicle, cold) {
    Object.assign(this, { graph, bank, voices, tier, groupOf, random, vehicle }); this.nodes = graph.nodes;
    const { spec, tuning } = vehicle; this.cls = spec.class; this.engineId = ENGINE_OF[this.cls] || 'four'; this.engine = ENGINES[this.engineId];
    this.idle = tuning?.idle || 850; this.redline = spec.redline; this.speeds = layerSpeeds(this.idle, this.redline, tier.layers);
    const n = this.nodes; this.out = n.gain(1); this.out.connect(graph.buses.player); this.layers = null; this.weights = [];
    this.sum = n.gain(1); this.split = n.splitter(2); this.on = n.gain(0); this.off = n.gain(0); this.power = n.gain(0);
    this.sum.connect(this.split); this.split.connect(this.on, 0); this.split.connect(this.off, 1); this.on.connect(this.power); this.off.connect(this.power); this.power.connect(this.out);
    this.gOn = new Glide(this.on.gain, 0.045); this.gOff = new Glide(this.off.gain, 0.045); this.gPower = new Glide(this.power.gain, 0.03);
    this.roll = new Slot(this, this.out); this.slide = new Slot(this, this.out); this.wind = new Slot(this, this.out);
    this.loops = {}; this.rpm = 0; this.set = 0; this.tidy = 0; this.load = 0; this.gear = vehicle.state.gear; this.speed = vehicle.state.speed; this.travel = vehicle.wheels.map((w) => w.travel || 0);
    this.quietThump = 0; this.nextPop = 0; this.trouble = 1; this.dip = 0; this.blink = 0; this.wet = vehicle.state.inWater; this.tyres = {}; this.mix = [];
    // Seconds until the engine runs; the starter is played with it.
    this.start = cold ? 0.5 : 0; this.cold = cold; this.leaving = 0; this.scraping = 0;
  }

  get sources() { return (this.layers ? this.layers.length : 0) + this.roll.sources + this.slide.sources + this.wind.sources; }

  _engine(now) {
    const set = this.bank.engine(this.engineId, { redline: this.redline, speeds: this.speeds, sr: this.tier.engineRate }); if (!set) return;
    this.layers = set.map(({ rpm, buffer }) => {
      const src = this.nodes.source(buffer, { loop: true, rate: this.idle / rpm }); const amp = this.nodes.gain(0); src.connect(amp); amp.connect(this.sum);
      return { rpm, src, gain: new Glide(amp.gain, 0.03), amp };
    });
    // All at the same crank angle: started together, and from here on always changed together.
    for (const l of this.layers) l.src.start(now + 0.01);
    this.set = this.idle;
  }

  _turn(rpm, now) {
    if (Math.abs(rpm - this.set) < 0.0025 * this.set) return;
    this.set = rpm; const tidy = ++this.tidy % 60 === 0;
    for (const l of this.layers) { const p = l.src.playbackRate; if (tidy) p.cancelScheduledValues(0); p.setTargetAtTime(rpm / l.rpm, now, 0.022); }
  }

  /** @param {number} dt s of play @param {number} now of the context @param {{ wetness: number, rain: number, inside: number }} sky */
  update(dt, now, sky) {
    const { vehicle, voices, cls } = this; const s = vehicle.state; const v = Math.abs(s.speed);
    if (!this.layers) this._engine(now);

    // --- the engine
    const alive = !s.wrecked && !s.stalled && s.rpm > 0;
    if (!alive) { this.start = 0.5; this.cold = true; }
    if (alive && this.cold) { this.cold = false; const name = STARTER_OF[cls] || 'starter'; voices.play(name, { bus: 'player', gain: 1 }); this.start = CRANK[name] ?? 0.4; }
    if (this.start > 0 && alive) this.start -= dt * (Math.abs(s.throttle) > 0.5 ? 1.6 : 1);
    const running = alive && this.start <= 0;
    const shifting = s.gear !== this.gear && this.gear > 0 && s.gear > 0;
    if (shifting) {
      const up = s.gear > this.gear; this.dip = Math.max(this.dip, up ? (vehicle.tuning?.shift || 0.15) : 0.05);
      voices.play('gear', { gain: GEAR_GAIN[cls] ?? 0.8, pitch: 0.9 + 0.2 * this.random() });
      if (up && this.load > 0.75 && (cls === 'super' || cls === 'coupe' || cls === 'moto')) this._pop(0.8);
      if (up && this.load > 0.6 && (this.engineId === 'busDiesel' || this.engineId === 'vanDiesel')) voices.play('puff', { bus: 'player' });
    }
    this.gear = s.gear; this.dip -= dt;
    const want = this.dip > 0 ? 0 : clamp(Math.abs(s.throttle || 0), 0, 1); this.load += (want - this.load) * (1 - Math.exp(-dt / (want > this.load ? 0.05 : 0.08)));
    let rpm = clamp(s.rpm, this.idle * 0.6, this.redline); const spin = rpm / this.redline;
    // An idling engine hunts a little.
    if (spin < 0.25 && this.load < 0.1) rpm *= 1 + 0.012 * Math.sin(now * 5.1) + 0.01 * Math.sin(now * 13.7);
    this.rpm = rpm;
    if (this.layers) {
      this._turn(rpm, now); layerWeights(this.speeds, rpm, this.weights); for (let i = 0; i < this.layers.length; i++) this.layers[i].gain.to(this.weights[i], now);
      loadMix(this.load, this.mix); this.gOn.to(this.mix[0], now); this.gOff.to(this.mix[1], now);
      let p = engineLevel(spin, this.load) * this.engine.loud * 0.78;
      if (spin > 0.985 && this.load > 0.5) p *= (now * 15) % 1 < 0.55 ? 1 : 0.35;              // the limiter cuts in
      if (s.health < 0.55 && running) {                                                       // a damaged engine misses
        this.trouble -= dt * (1.6 - 2 * s.health);
        if (this.trouble < 0) { this.trouble = 0.35 + 1.6 * this.random(); this.missing = 0.12; voices.play('cough', { bus: 'player', gain: 0.6 + 0.4 * this.random() }); }
        if (this.missing > 0) { this.missing -= dt; p *= 0.35; }
      }
      this.gPower.to(running ? p : 0, now, running ? 0.03 : alive ? 0.02 : 0.12);
    }
    if (running && POPS.has(cls) && this.load < 0.08 && spin > 0.42 && v > 4) {
      this.nextPop -= dt; if (this.nextPop < 0) { this.nextPop = 0.05 + 0.28 * this.random() ** 2; this._pop(0.35 + 0.5 * this.random() * spin); }
    }

    // --- the tyres
    const t = tyreState(vehicle, this.groupOf, this.tyres); const wet = sky.wetness > 0.45;
    let roll = t.group ? ROLL[t.group][0] : null; let rate = 0.72 + 0.55 * (v / 30); let g = 0.3 * (v / 30) ** 1.15;
    if (t.group === 'roll' && wet) { roll = 'roll.wet'; g *= 1.35; }
    if (t.group === 'stone') { rate = clamp(v / 10, 0.3, 2.1); g = 0.42 * smooth(0.3, 13, v); }
    if (t.group === 'gravel') { rate = 0.6 + v / 22; g = 0.42 * smooth(0.2, 14, v); }
    if (t.group === 'soft') { rate = 0.6 + v / 30; g = 0.32 * smooth(0.3, 16, v); }
    this.roll.set(roll || this.roll.name, roll ? clamp(g, 0, 0.6) * Math.min(1, 0.4 + 0.2 * t.touching) : 0, rate, now);
    const hard = t.slideGroup === 'roll' || t.slideGroup === 'stone'; const skid = t.amount > 0.01 ? (hard ? (wet ? 'skid.wet' : 'skid.hard') : 'skid.loose') : this.slide.name || 'skid.hard';
    this.slide.set(skid, t.amount ** 1.2 * (hard ? (t.slideGroup === 'stone' ? 0.34 : 0.5) : 0.42), (0.86 + 0.2 * t.amount) * clamp((1400 / vehicle.mass) ** 0.16, 0.75, 1.3), now);
    const open = vehicle.spec.wheels < 4 || cls === 'classic'; this.wind.set('wind.car', clamp((v / 46) ** 2 * (open ? 0.62 : 0.4), 0, 0.7), 0.8 + v / 90, now);

    // --- kerbs and holes
    this.quietThump -= dt;
    for (let i = 0; i < vehicle.wheels.length; i++) {
      const travel = vehicle.wheels[i].travel || 0; const d = dt > 0 ? (travel - this.travel[i]) / dt : 0; this.travel[i] = travel;
      if (d > 0.42 && this.quietThump < 0) { this.quietThump = 0.07; voices.play('thump', { bus: 'player', gain: clamp((d - 0.3) / 1.3, 0.12, 1), pitch: clamp((1500 / vehicle.mass) ** 0.2, 0.7, 1.35) * (0.93 + 0.14 * this.random()) }); }
    }

    // --- brakes, horn, indicators, gearbox, roof, water
    if (v < 0.7 && Math.abs(this.speed) >= 0.7 && (s.brake > 0.12 || s.gear < 0)) {
      if (cls === 'bus') voices.play('airbrake', { bus: 'player' });
      else if (this.random() < (SQUEAKS[cls] ?? 0.22)) voices.play('squeak', { bus: 'player', gain: 0.8 });
    }
    this.speed = s.speed; this._hold('horn', s.horn ? HORN_OF[cls] || 'horn.car' : null, 1, 1, 0.03);
    const lamps = vehicle.input?.lights; const blinking = lamps && typeof lamps === 'object' && (lamps.left || lamps.right || lamps.hazard);
    if (blinking) { const k = Math.floor((this.blink += dt) * 2.8); if (k !== this.ticked) { this.ticked = k; voices.play(k % 2 ? 'tock' : 'tick'); } } else { this.blink = 0; this.ticked = -1; }
    const siren = lamps && typeof lamps === 'object' && lamps.siren; this._hold('siren', siren ? SIREN_OF(vehicle) : null, 0.7, 1);
    const whining = s.gear < 0 || WHINES.has(cls);
    this._hold('whine', whining && v > 0.4 ? 'whine' : null, (s.gear < 0 ? 0.16 : 0.05) * smooth(0.4, 5, v), s.gear < 0 ? 0.35 + v / 7 : 0.4 + v / 14);
    const roofed = !(vehicle.spec.wheels < 3 || cls === 'classic'); this._hold('roof', roofed && sky.rain > 0.08 ? 'roof' : null, sky.rain * (0.22 + 0.4 * sky.inside), 1);
    if (s.inWater && !this.wet) voices.play('splash', { bus: 'player', gain: clamp(0.35 + v / 14, 0, 1.2) });
    this.wet = s.inWater; this._hold('water', s.inWater ? 'gurgle' : null, s.stalled ? 0.6 : 0.3, 1);
    this.scraping -= dt; this._hold('scrape', this.scraping > 0 && v > 1.5 ? 'scrape' : null, clamp(v / 26, 0.1, 0.75), 0.8 + v / 60, 0.1);
  }

  /** The vehicle rubs along something. */
  scrape() { this.scraping = 0.3; }

  _pop(gain) { this.voices.play('pop', { bus: 'player', gain, pitch: 0.75 + 0.5 * this.random(), wet: 0.25 }); }

  /** Loop `key` sounds as `name` with this gain and pitch, or not at all. */
  _hold(key, name, gain, pitch, fade = 0.08) {
    let h = this.loops[key];
    if (h && h.name !== name) { h.stop(fade); h = this.loops[key] = null; }
    if (name && !h) h = this.loops[key] = this.voices.loop(name, { bus: 'player', gain, pitch, priority: 5 });
    if (h) { h.gain = gain; h.pitch = pitch; }
  }

  /** Fade out. `dispose` after `until`. */
  leave(now) { this.leaving = now + 0.12; this.out.gain.setTargetAtTime(0, now, 0.02); for (const h of Object.values(this.loops)) h?.stop(0.05); this.loops = {}; }

  dispose() {
    for (const h of Object.values(this.loops)) h?.stop(0.03);
    this.roll.drop(); this.slide.drop(); this.wind.drop(); for (const l of this.layers || []) { try { l.src.stop(); } catch { /* not started */ } this.nodes.drop(l.src, l.amp); }
    this.layers = null; this.nodes.drop(this.out, this.sum, this.split, this.on, this.off, this.power);
  }
}

/** Siren of a service vehicle. */
export const SIREN_OF = (vehicle) => (vehicle.spec.service === 'ambulance' ? 'siren.steps' : 'siren.glide');
/** Is the engine of this vehicle on? Nobody in it and standing: no. */
export const engineRuns = (v) => v.state.rpm > 0 && !v.state.wrecked && !v.parked && (Boolean(v.driver) || Math.abs(v.state.speed) > 1.5 || Math.abs(v.input?.throttle || 0) > 0.02);
export { DOOR_OF };

const REACH = 135;                                    // m
class Passing {
  constructor(owner, vehicle, buffers, roll, now) {
    this.owner = owner; this.vehicle = vehicle; const n = owner.nodes; this.cls = vehicle.spec.class; this.e = ENGINES[ENGINE_OF[this.cls] || 'four'];
    this.sum = n.gain(1); this.tone = n.filter('lowpass', 12000, 0.4); this.level = n.gain(0); this.pan = n.panner(0); this.sum.connect(this.tone); this.tone.connect(this.level); this.level.connect(this.pan); this.pan.connect(owner.graph.buses.vehicles);
    this.engine = buffers.map(({ rpm, buffer }) => { const src = n.source(buffer, { loop: true }); const amp = n.gain(0); src.connect(amp); amp.connect(this.sum); src.start(now + 0.01); return { rpm, src, amp, gain: new Glide(amp.gain, 0.05), rate: new Glide(src.playbackRate, 0.05) }; });
    this.speeds = buffers.map((b) => b.rpm); this.weights = []; this.roll = null;
    if (roll) { const src = n.source(roll, { loop: true }); const amp = n.gain(0); src.connect(amp); amp.connect(this.sum); src.start(now, Math.random() * roll.duration); this.roll = { src, amp, gain: new Glide(amp.gain, 0.05), rate: new Glide(src.playbackRate, 0.05) }; }
    this.gLevel = new Glide(this.level.gain, 0.05); this.gPan = new Glide(this.pan.pan, 0.04, 0.02); this.gTone = new Glide(this.tone.frequency, 0.08, 0.04); this.until = Infinity;
  }

  get sources() { return this.engine.length + (this.roll ? 1 : 0); }

  update(now, listener) {
    const { state, object3D, spec } = this.vehicle; const p = object3D.position; const d = listener.distance(p.x, p.y, p.z); const q = object3D.quaternion; const v = state.speed;
    const fx = -2 * (q.x * q.z + q.w * q.y); const fz = -(1 - 2 * (q.x * q.x + q.y * q.y)); const shift = doppler(listener.closing(p.x, p.z, d, fx * v, fz * v));
    const on = engineRuns(this.vehicle); const load = clamp(Math.abs(state.throttle || 0), 0, 1); const spin = state.rpm / spec.redline; layerWeights(this.speeds, state.rpm, this.weights);
    const g = on ? engineLevel(spin, load) * this.e.loud * 1.5 : 0;
    for (let i = 0; i < this.engine.length; i++) { const l = this.engine[i]; l.gain.to(this.weights[i] * g, now); l.rate.to(clamp((state.rpm / l.rpm) * shift, 0.3, 3), now); }
    if (this.roll) { const a = Math.abs(v); this.roll.gain.to(clamp(0.95 * (a / 22) ** 1.3 * (spec.mass > 3000 ? 1.4 : spec.wheels < 4 ? 0.5 : 1), 0, 1.3), now); this.roll.rate.to((0.7 + a / 45) * shift, now); }
    this.gLevel.to(rolloff(d, 5.5, REACH), now); this.gPan.to(listener.pan(p.x, p.y, p.z, d), now); this.gTone.to(airTone(d * 1.4), now);
  }

  leave(now) { this.until = now + 0.25; this.level.gain.cancelScheduledValues(0); this.level.gain.setTargetAtTime(0, now, 0.04); }
  dispose() { const n = this.owner.nodes; for (const l of [...this.engine, this.roll]) if (l) { try { l.src.stop(); } catch { /* ended */ } n.drop(l.src, l.amp); } n.drop(this.sum, this.tone, this.level, this.pan); }
}

/** How loud a vehicle would be, for the choice of those that get a voice. */
export function audible(vehicle, d) { return rolloff(d, 5.5, REACH) * (engineRuns(vehicle) ? 0.35 + Math.min(1, Math.abs(vehicle.state.speed) / 20) : Math.abs(vehicle.state.speed) > 2 ? 0.5 : 0) * (vehicle.spec.mass > 3000 ? 1.5 : 1); }

export class OtherCars {
  constructor({ graph, bank, voices, listener, tier, groupAt }) {
    Object.assign(this, { graph, bank, voices, listener, tier, groupAt }); this.nodes = graph.nodes; this.slots = []; this.wait = 0; this.ranked = []; this.held = new Map(); this.kept = new Set();
  }

  get sources() { let n = 0; for (const s of this.slots) n += s.sources; return n; }

  /** @param {object[]} list vehicles @param {object|null} own the player's: left out @param {boolean} wet */
  update(dt, now, list, own, wet) {
    this.wait -= dt;
    if (this.wait <= 0) { this.wait = 0.2; this._choose(now, list, own, wet); }
    for (let i = this.slots.length - 1; i >= 0; i--) {
      const s = this.slots[i];
      if (s.until !== Infinity) { if (now > s.until) { s.dispose(); this.slots.splice(i, 1); } continue; }
      if (!s.vehicle.alive || s.vehicle === own) s.leave(now); else s.update(now, this.listener);
    }
    // Horns and sirens.
    for (const v of list) {
      if (v === own || !v.alive) continue;
      const lights = v.input?.lights; const siren = lights && typeof lights === 'object' && lights.siren && !v.state.wrecked; this._hold(v, 'horn', v.state.horn ? HORN_OF[v.spec.class] || 'horn.car' : null); this._hold(v, 'siren', siren ? SIREN_OF(v) : null);
    }
    for (const [v, h] of this.held) if (!v.alive || v === own) { h.horn?.stop(0.03); h.siren?.stop(0.1); this.held.delete(v); }
  }

  _hold(v, key, name) {
    let h = this.held.get(v); if (!h) { if (!name) return; this.held.set(v, h = { horn: null, siren: null }); }
    if (h[key] && !name) { h[key].stop(key === 'horn' ? 0.03 : 0.2); h[key] = null; }
    const p = v.object3D.position; if (name && !h[key]) h[key] = this.voices.loop(name, { x: p.x, y: p.y + 1, z: p.z, wet: 0.25 });
    const l = h[key]; if (l) { const q = v.object3D.quaternion; const s = v.state.speed; l.x = p.x; l.y = p.y + 1; l.z = p.z; l.vx = -2 * (q.x * q.z + q.w * q.y) * s; l.vz = -(1 - 2 * (q.x * q.x + q.y * q.y)) * s; }
    if (!h.horn && !h.siren) this.held.delete(v);
  }

  _choose(now, list, own, wet) {
    const r = this.ranked; r.length = 0; const l = this.listener;
    for (const v of list) {
      if (v === own || !v.alive) continue;
      const p = v.object3D.position; const d = l.distance(p.x, p.y, p.z); if (d > REACH) continue;
      const has = this.slots.find((s) => s.vehicle === v && s.until === Infinity); const a = audible(v, d) * (has ? 1.35 : 1); if (a > 0.02) r.push({ v, a, has });
    }
    r.sort((a, b) => b.a - a.a); r.length = Math.min(r.length, this.tier.cars); this.kept.clear(); for (const x of r) this.kept.add(x.v);
    for (const s of this.slots) if (s.until === Infinity && !this.kept.has(s.vehicle)) s.leave(now);
    for (const x of r) {
      if (x.has || this.slots.length >= this.tier.cars) continue;
      const { spec, tuning } = x.v; const id = ENGINE_OF[spec.class] || 'four'; const idle = tuning?.idle || 850;
      const speeds = this.tier.carLayers > 1 ? [idle * 1.25, spec.redline * 0.42] : [Math.max(idle * 1.3, spec.redline * 0.27)];
      const buffers = this.bank.engine(id, { redline: spec.redline, speeds, sr: 22050 }, LATER); if (!buffers) continue;
      const p = x.v.object3D.position; const g = this.groupAt(p.x, p.z); const name = g === 'roll' && wet ? 'roll.wet' : (ROLL[g] || ROLL.roll)[0] || 'roll.asphalt'; const s = new Passing(this, x.v, buffers, this.bank.any(name), now); s.update(now, l); this.slots.push(s);
    }
  }

  dispose() { for (const s of this.slots) s.dispose(); this.slots.length = 0; for (const h of this.held.values()) { h.horn?.stop(); h.siren?.stop(); } this.held.clear(); }
}
