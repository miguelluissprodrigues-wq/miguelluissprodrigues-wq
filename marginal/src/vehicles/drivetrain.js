/**
 * Engine, clutch and automatic gearbox (DESIGN 6.1). Pure arithmetic, no physics engine.
 * Speeds in rad/s, torques in N·m, forces in N.
 */
const RPM = 60 / (2 * Math.PI);
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const RHO = 1.2;
const G = 9.81;
const ROLL = 0.013;                    // rolling resistance on asphalt, for the drag area

/**
 * Full-throttle torque curve of an engine that peaks at `torque` and at `power`: a rise from
 * idle, a plateau, then constant power, then a drop towards the redline.
 */
export function engineTorque(spec, omega) {
  const x = (omega * RPM) / spec.redline;
  if (x >= 1) return 0;                // limiter
  const rise = x < 0.35 ? 0.62 + 0.38 * Math.sin((clamp(x, 0, 0.35) / 0.35) * (Math.PI / 2)) : 1;
  const flat = spec.torque * rise;
  const cap = (spec.power * 1000) / Math.max(omega, 1);
  const r = flat / cap;                // smooth minimum of plateau and constant power
  const t = flat / (1 + r ** 8) ** (1 / 8);
  return x > 0.94 ? t * (1 - (x - 0.94) * 4) : t;
}

/** Force at the tyres with full throttle in gear `g` (index) at `v` m/s; 0 beyond the redline. */
export function tractiveForce(spec, tuning, g, v) {
  const ratio = spec.gears[g] * spec.finalDrive;
  const omega = Math.max((v / spec.dims.wheelRadius) * ratio, (tuning.launch * spec.redline) / RPM * (g === 0 ? 1 : 0));
  return (engineTorque(spec, omega) * ratio * tuning.efficiency) / spec.dims.wheelRadius;
}

/**
 * Drag coefficient × area × ½ρ, N/(m/s)², that makes the catalogue's top speed the speed where
 * the best gear just balances drag and rolling resistance.
 */
export function dragForTopSpeed(spec, tuning, mass) {
  const v = spec.topSpeed / 3.6;
  let best = 0;
  for (let g = 0; g < spec.gears.length; g++) best = Math.max(best, tractiveForce(spec, tuning, g, v));
  const press = mass * G + 0.5 * RHO * tuning.downforce * v * v;
  return Math.max((best - ROLL * press) / (v * v), 0.05);
}

export class Drivetrain {
  /** @param {object} spec catalogue entry @param {object} tuning */
  constructor(spec, tuning) {
    this.spec = spec;
    this.tuning = tuning;
    this.idle = tuning.idle / RPM;
    this.reset();
  }

  /** Standing still in first gear. */
  reset() {
    /** −1 reverse, 0 none, 1…n */
    this.gear = 1;
    /** Seconds left without drive in a gear change. */
    this.shifting = 0;
    this.rpm = this.tuning.idle;
    this._since = 1;
  }

  /** Engine revolutions per wheel revolution in the current gear; 0 without one. */
  get ratio() {
    const { spec, gear } = this;
    return gear > 0 ? spec.gears[gear - 1] * spec.finalDrive : gear < 0 ? spec.reverse * spec.finalDrive : 0;
  }

  /**
   * One tick.
   * @param {number} throttle 0…1 in the direction of the gear
   * @param {boolean} backwards reverse is asked for
   * @param {number} speed m/s of the vehicle, signed
   * @param {number} wheelOmega mean speed of the driven wheels, rad/s, signed
   * @param {boolean} grounded a driven wheel touches: no gear change in the air
   * @returns {number} torque on the driven axles together, signed, before traction control
   */
  tick(h, throttle, backwards, speed, wheelOmega, grounded) {
    const { spec, tuning } = this;
    const n = spec.gears.length;
    this._since += h;
    if (this.shifting > 0) this.shifting = Math.max(0, this.shifting - h);
    if (backwards) {
      this.gear = spec.reverse > 0 ? -1 : 0;
    } else if (this.gear < 1) {
      this.gear = 1;
    } else if (grounded && this._since > 0.35 + tuning.shift) {
      const v = Math.max(speed, 0);
      const at = (g) => ((v / spec.dims.wheelRadius) * spec.gears[g] * spec.finalDrive * RPM) / spec.redline;
      const g = this.gear - 1;
      const up = 0.4 + 0.55 * throttle * throttle;       // light foot: early changes
      let next = g;
      if (g < n - 1 && at(g) > up) {
        const loses = throttle > 0.9 && at(g) < 0.97 && tractiveForce(spec, tuning, g + 1, v) < tractiveForce(spec, tuning, g, v);
        if (!loses) next = g + 1;
      } else {
        while (next > 0 && at(next - 1) < up * 0.86) next--;       // kick-down may skip gears
        if (next < g && throttle > 0.9 && tractiveForce(spec, tuning, next, v) < tractiveForce(spec, tuning, g, v)) next = g;
      }
      if (next !== g) {
        this.gear = next + 1;
        this._since = 0;
        this.shifting = tuning.shift * (throttle > 0.1 ? 1 : 0);
      }
    }
    const ratio = this.ratio;
    const turning = Math.abs(wheelOmega) * ratio;
    const slip = this.idle + throttle * Math.max((tuning.launch * spec.redline) / RPM - this.idle, 0);
    const omega = Math.max(turning, Math.abs(this.gear) === 1 || !ratio ? slip : this.idle);
    this.rpm += (Math.min(omega * RPM, spec.redline) - this.rpm) * Math.min(1, h * 14);
    if (this.shifting > 0 || !ratio || throttle <= 0) return 0;
    return engineTorque(spec, omega) * throttle * ratio * tuning.efficiency * (this.gear < 0 ? -1 : 1);
  }

  /**
   * Gear and engine speed of a vehicle that is led at a speed, on rails: nothing is computed from
   * forces. Upwards and downwards at different speeds, so that it does not hunt.
   * @param {number} speed m/s, signed @param {number} h s; 0: leave the engine speed alone
   */
  follow(speed, h) {
    const { spec, tuning } = this;
    const n = spec.gears.length;
    const wheel = (Math.abs(speed) / spec.dims.wheelRadius) * spec.finalDrive * RPM;
    if (speed < -0.1 && spec.reverse > 0) {
      this.gear = -1;
    } else {
      if (this.gear < 1) this.gear = 1;
      while (this.gear < n && wheel * spec.gears[this.gear] > 0.38 * spec.redline) this.gear++;
      while (this.gear > 1 && wheel * spec.gears[this.gear - 1] < 0.3 * spec.redline) this.gear--;
    }
    this.shifting = 0;
    const rpm = clamp((wheel * this.ratio) / spec.finalDrive, tuning.idle, spec.redline);
    this.rpm += (rpm - this.rpm) * Math.min(1, h * 14);
  }

  /** Drag torque of the engine on the driven axles together with a closed throttle, ≥ 0. */
  braking(throttle, wheelOmega) {
    const turning = Math.abs(wheelOmega) * this.ratio;
    if (throttle > 0.02 || this.shifting > 0) return 0;
    const coupled = clamp((turning - this.idle * 0.8) / this.idle, 0, 1);         // the clutch opens near idle
    return coupled * this.tuning.engineBrake * this.spec.torque * this.ratio * clamp((turning * RPM) / this.spec.redline + 0.4, 0, 1.3);
  }
}
