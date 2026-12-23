/**
 * Tyre arithmetic (DESIGN 6.3 R10d): the friction curve and the one-tick-implicit solution of a
 * wheel with drive and brake torque. No physics engine.
 */

/**
 * Friction curve over slip normalised to its peak: 0 at 0, 1 at 1, falling towards `slide`.
 * @param {number} slide share left when fully sliding, 0…1
 */
export function curveShape(slide) {
  const c = (2 / Math.PI) * (Math.PI - Math.asin(slide));
  return { c, b: Math.tan(Math.PI / (2 * c)) };
}

/** Value of the curve at normalised slip x ≥ 0. */
export function curve(shape, x) {
  return Math.sin(shape.c * Math.atan(shape.b * x));
}

/**
 * Wheel spin and longitudinal force of one tick, solved together, so that neither a grip nor a
 * brake can overshoot. The brake is a friction: it stops the wheel and holds it, up to `brake`.
 * @param {object} w wheel state; reads and writes `omega` (rad/s), writes `fx` (N)
 * @param {number} v speed of the contact along the wheel, m/s
 * @param {number} pull what gravity asks of this wheel along its direction in one tick, N
 * @param {number} m effective mass at the contact, kg
 * @param {number} drive torque, N·m, signed @param {number} brake torque capacity, N·m, ≥ 0
 * @param {number} cap largest force, N @param {number} r radius @param {number} inertia kg·m²
 * @returns {boolean} true when the force is at its limit: the wheel slides
 */
export function solveWheel(w, v, pull, m, drive, brake, cap, r, inertia, h) {
  const a = h / inertia;
  const vb = v + (pull * h) / m;                      // the speed the tyre has to fight
  let f = (-vb * m) / h;
  let limited = false;
  if (f > cap) { f = cap; limited = true; } else if (f < -cap) { f = -cap; limited = true; }
  const need = w.omega / a + drive - f * r;           // torque that keeps the wheel locked
  if (Math.abs(need) <= brake) {
    w.omega = 0;
    w.fx = f;
    return limited;
  }
  const s = need > 0 ? 1 : -1;
  const w1 = w.omega + (drive - s * brake) * a;
  f = (w1 * r - vb) / (h * ((r * r) / inertia + 1 / m));
  limited = false;
  if (f > cap) { f = cap; limited = true; } else if (f < -cap) { f = -cap; limited = true; }
  w.omega = w1 - f * r * a;
  w.fx = f;
  return limited;
}
