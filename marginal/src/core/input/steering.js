/**
 * How a thumb on a screen steers (docs/PHONE.md §3). Pure; unit-tested in Node.
 *
 * Buttons know only left, right and nothing. `easeSteer` runs a wheel position −1…1 towards them: to full lock in 0.25 s at
 * walking speed, more slowly the faster the vehicle goes, and back to the centre quicker than out. `steerCurve` turns that
 * position into the steering input: straight through when parking; with speed the first part of the way does less, so that a tap
 * is a small correction, and full lock asks for less. `easePedal` gives a pedal, which is only down or up, some travel: gently away
 * from standing, so that a car can be parked, and at once when it matters.
 */
export const STEER = {
  out: 0.25,                           // s to full lock at rest
  outPerSpeed: 0.013,                  // s more for each m/s
  back: 0.6,                           // share of that time for the way back to the centre
  walk: 2,                             // m/s up to which nothing is slowed
  bend: 0.5,                           // the exponent of the curve grows by this much …
  bendAt: 25,                          // … up to this speed, m/s
  calm: 0.8,                           // share of full lock that is left …
  calmFrom: 12, calmTo: 35,            // … from the first to the second speed, m/s
  slider: 9,                           // full strokes per second that the slider may move
};

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
const moveTo = (v, to, step) => (v < to ? Math.min(v + step, to) : Math.max(v - step, to));

/** Seconds from the centre to full lock at a speed in m/s. */
export const steerTime = (speed) => STEER.out + STEER.outPerSpeed * Math.max(Math.abs(speed) - STEER.walk, 0);

/**
 * One step of the wheel towards the buttons.
 * @param {number} at −1…1 @param {number} target −1, 0 or 1 @param {number} dt s @param {number} speed m/s
 * @param {number} [sensitivity] setting, 1 = as tuned
 */
export function easeSteer(at, target, dt, speed, sensitivity = 1) {
  const rate = sensitivity / steerTime(speed);
  const back = rate / STEER.back;
  if (at * target < 0) {                // across: first back to the centre, then out with what is left of the step
    const left = dt - Math.abs(at) / back;
    return left <= 0 ? moveTo(at, 0, back * dt) : moveTo(0, target, rate * left);
  }
  return moveTo(at, target, (Math.abs(target) < Math.abs(at) ? back : rate) * dt);
}

/** Steering input for a wheel position. @returns {number} −1…1 */
export function steerCurve(at, speed, sensitivity = 1) {
  const v = Math.abs(speed);
  const bend = 1 + (STEER.bend * clamp((v - STEER.walk) / (STEER.bendAt - STEER.walk), 0, 1)) / Math.max(sensitivity, 0.5);
  const calm = 1 - (1 - Math.min(STEER.calm * Math.max(sensitivity, 1), 1)) * clamp((v - STEER.calmFrom) / (STEER.calmTo - STEER.calmFrom), 0, 1);
  return Math.sign(at) * Math.abs(at) ** bend * calm;
}

/** The slider follows the thumb, but no faster than `STEER.slider`; the middle 4 % are straight ahead. */
export function followSlider(at, thumb, dt) {
  const a = Math.abs(thumb);
  return moveTo(at, a < 0.04 ? 0 : Math.sign(thumb) * Math.min((a - 0.04) / 0.92, 1), STEER.slider * dt);
}

export const PEDAL = {
  start: 0.4, rise: 0.8,               // throttle from standing: this much at once, all of it after so many seconds
  flying: 7,                           // m/s from which the throttle is all there at once
  brake: 0.18,                         // s to full braking
  back: 0.45, backRise: 1.6,           // the brake pedal as reverse: this much at once, all of it after so many seconds
};

/**
 * One step of a pedal.
 * @param {'throttle'|'brake'} id @param {number} at 0…1 as it was @param {boolean} down @param {number} dt s
 * @param {number} speed m/s, negative backwards
 */
export function easePedal(id, at, down, dt, speed) {
  if (!down) return 0;
  if (id === 'brake') {
    // It is the reverse once the vehicle stands (`driveInput`). A hair less than 1 tells it from a brake held to the stop.
    if (speed < 0.5) return at === 0 || at === 1 ? PEDAL.back : Math.min(at + ((1 - PEDAL.back) * dt) / PEDAL.backRise, 0.999);
    return Math.min(Math.max(at, 0.4) + dt / PEDAL.brake, 1);
  }
  if (speed < -1) return 1;                    // it brakes
  const from = PEDAL.start + (1 - PEDAL.start) * clamp(speed / PEDAL.flying, 0, 1);
  return Math.min(Math.max(at + ((1 - PEDAL.start) * dt) / PEDAL.rise, from), 1);
}
