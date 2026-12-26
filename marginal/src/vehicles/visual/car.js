/** Assembles a car, van, pickup or bus from its design (`designs.js`): shell, parts, wheels, interior, livery. */
import { LAMP, MAT, TAG, box, pod, style, tiltX, tube } from './mesh.js';
import { Shell } from './shell.js';
import { CREST } from './words.js';
import { end, flank, occupant, patch, patchSteps, rect, ribbon, roof, seat, steeringWheel, wheel } from './details.js';

const NAVY = 0x11244f;                                        // of the game's police: navy and coral on white
const CORAL = 0xe8603c;
const SIREN = 0x2350c8;
const YELLOW = 0xe9d21c;
const RED_LENS = 0x8e1414;
const AMBER = 0xd98324;

/** The colour of a lens that has a bowl behind it tells the shader its height (red, in units of half a metre): the rest it knows. */
const lensColor = (height) => (Math.round(Math.min(height / 0.5, 1) * 255) << 16) | 0xe4e8;

/** Styles that depend on the level of detail: glass is see-through near by only. */
function styles(level, design) {
  const clear = (level === 'near' || level === 'hero') && design.livery !== 'none';
  /** A lamp with the number of its light signature (`vehDaylight`, `vehTail` in `surfaces.js`). */
  const signed = (o, n = 0) => ({ ...style(o), shade: n });
  return {
    paint: style({ mat: MAT.paint }),
    roof: style({ mat: MAT.paint, shade: 0.5 }),               // painted in the second colour, where there is one
    lip: style({ mat: MAT.paint, shade: 0.85 }),               // paint in the shade of a gap
    trim: style({ mat: MAT.trim, color: 0x1b1c1e }),
    gloss: style({ mat: MAT.fixed, color: 0x0e0f11 }),
    glass: style({ mat: MAT.glass, color: 0x11181a, shade: clear ? 1 : 0 }),
    screen: style({ mat: MAT.glass, color: 0x11181a, shade: clear ? 0.85 : 0 }),   // less tinted
    dark: style({ mat: MAT.glass, color: 0x11181a, shade: 0 }),
    under: style({ mat: MAT.under, color: 0x141415 }),
    edge: style({ mat: MAT.under, color: 0x050505 }),           // the thin side of a strip: a bright one would break up into dashes far away
    inner: style({ mat: MAT.interior, color: 0x3a3b3e }),
    dash: style({ mat: MAT.interior, color: 0x3c3d41 }),
    seam: style({ mat: MAT.seam, color: 0x0c0c0d }),
    chrome: style({ mat: MAT.chrome, color: 0xd5d8da }),
    grille: style({ mat: MAT.grille, color: 0x141517 }),
    plate: style({ mat: MAT.plate, color: 0xf2f2ee }),
    head: signed({ mat: MAT.lens, lamp: LAMP.head, color: lensColor(design.head[2][1] - design.head[1][1]) }, design.headSign),
    tail: signed({ mat: MAT.lens, lamp: LAMP.tail, color: RED_LENS }, design.tailSign),
    brake: style({ mat: MAT.lens, lamp: LAMP.brake, color: 0x6e1010 }),
    reverse: style({ mat: MAT.lens, lamp: LAMP.reverse, color: 0xd8d8d6 }),
    drl: style({ mat: MAT.lens, lamp: LAMP.drl, color: 0xf0f3f5 }),
  };
}
/** Unlit, a lamp cluster hides its indicator behind clear plastic; older ones have amber glass. */
const smoked = (b, s) => (s ? { ...indicator(b), rgb: style({ color: 0x8f857a }).rgb } : indicator(b));
const indicator = (b) => style({ mat: MAT.lens, lamp: b.flip ? LAMP.indL : LAMP.indR, color: AMBER });
const tagged = (s, tag) => ({ ...s, tag });

/** Between two values that depend on the arc length: where the outline of an end reaches `n`. */
function arcTo(shell, which, y, n) {
  const at = shell.outline(which, y);
  let a = 0;
  const beyond = which === 'front' ? (v) => v >= n : (v) => v <= n;
  while (a < 2.4 && !beyond(at(a)[1])) a += 0.01;
  return a;
}

/**
 * Columns for a patch with few cells round an end, from arc length −a to a: close together where
 * the outline bends, so that the cells do not cut the corner and sink into the shell.
 */
function cornered(shell, which, y, a, nu) {
  const at = shell.outline(which, y);
  const m = 80;
  const sum = [0];
  let [, , px, pn] = at(0);
  for (let i = 1; i <= m; i++) {
    const [, , ox, on] = at((a * i) / m);
    sum.push(sum[i - 1] + Math.abs(Math.atan2(px * on - pn * ox, px * ox + pn * on)) + 0.5 / m);
    [px, pn] = [ox, on];
  }
  const half = nu / 2;
  const cols = [];
  for (let k = 0, i = 0; k <= half; k++) {
    const goal = (sum[m] * k) / half;
    while (i < m && sum[i] < goal - 1e-9) i++;
    cols.push(i / m);
  }
  return [...cols.slice(1).reverse().map((t) => (1 - t) / 2), ...cols.map((t) => (1 + t) / 2)];
}

/** Move a point of a panel gap out of the wheel arch. */
function clearArch(shell, [n, y]) {
  const cy = shell.dims.wheelRadius;
  const r = shell.archR + 0.05;
  for (const c of shell.arches) {
    const d = Math.hypot(n - c, y - cy);
    if (d < r && y <= cy) return [c < shell.length / 2 ? c + r : c - r, y];   // towards the doors
    if (d < r) {
      const k = r / Math.max(d, 1e-3);
      return [c + (n - c) * k, cy + (y - cy) * k];
    }
  }
  return [n, y];
}

/**
 * Build a vehicle with a closed body.
 * @param {import('./mesh.js').Builder} b @param {object} entry catalogue entry @param {object} design
 * @param {'near'|'mid'|'far'|'proxy'} level
 * A generator: it yields between the parts.
 */
export function* buildCar(b, entry, design, level) {
  const { dims } = entry;
  b.cell = level === 'hero' ? 0.034 : 0;
  const shell = new Shell(dims, design);
  const S = styles(level, design);
  const hero = level === 'hero';
  const near = hero || level === 'near';
  const within = (n, r) => r && n > r[0] - 1e-4 && n < r[1] + 1e-4;
  const windows = design.windows ?? [];
  const dlo = windows.length ? [windows[0][0], windows[windows.length - 1][1]] : null;
  const taxi = design.livery === 'taxi';
  const roofPaint = taxi || design.roofBlack ? style({ mat: MAT.fixed, color: taxi ? 0x1d2023 : 0x101113 }) : S.roof;
  const cabin = design.roofBlack ? [design.screen[0], design.engineCover[1]] : design.screen ? [design.screen[1] - 0.02, (design.backlight ?? design.engineCover ?? [shell.length])[0] + 0.02] : null;
  const pillar = design.pillar === 'black' ? S.gloss : S.paint;
  const bedStyle = design.bed ? style({ mat: MAT.trim, color: 0x202123 }) : style({ mat: MAT.interior, color: design.interior ?? 0x2a2a2c });

  if (level !== 'far' && level !== 'proxy' && !design.bus && design.doors[0]) design = { ...design, doors: design.doors.map((d, i) => (i ? d : { ...d, n0: shell.snap(level, d.n0), n1: shell.snap(level, d.n1) })) };
  const door = level === 'far' || level === 'proxy' || design.bus ? null : design.doors[0]; const sill = door && Math.max(shell.section(door.n0).yb + 0.07, shell.section(door.n1).yb + 0.07, design.clad ? design.clad - 0.04 : 0);
  /** Does a cell of the shell belong to a front door? Its skin from the sill to the belt, and the window, with its frame where the door has one. */
  const ofDoor = (row, n, y) => door && within(n, [door.n0, door.n1]) && (row === 'side' ? y > sill : row === 'ledge' || row === 'seal' || row === 'glass' || (row === 'frame' && door.frame));
  yield* shell.buildSteps(b, level === 'proxy' ? 'mid' : level, (row, n0, n1, y, cav, side) => {
    const s = skinOf(row, n0, n1, y, cav);
    return !cav && ofDoor(row, (n0 + n1) / 2, y) ? tagged(s, side < 0 ? TAG.doorL : TAG.doorR) : s;
  });
  function skinOf(row, n0, n1, y, cav) {
    const n = (n0 + n1) / 2;
    if (cav) return row === 'floor' || row === 'well' || row === 'lip' ? S.under : row === 'side' ? (y < (design.clad ?? 0) ? S.trim : S.paint) : row === 'ledge' ? S.paint : bedStyle;
    switch (row) {
      case 'floor': case 'well': return S.under;
      case 'lip': return S.trim;
      case 'cap': case 'side': return y < (design.clad ?? 0) ? S.trim : S.paint;
      case 'seal': return dlo && within(n, dlo) ? S.trim : S.paint;
      case 'glass': case 'frame': {
        if (design.roofBlack && within(n, cabin) && !(within(n, dlo) && row === 'glass')) return roofPaint;
        if (!dlo || !within(n, dlo)) return S.paint;
        if (design.glassTop && y > design.glassTop) return S.paint;
        const open = level === 'far' || windows.some((w) => within(n, w));
        return open ? (row === 'glass' ? S.glass : S.trim) : pillar;
      }
      case 'edge': return within(n, design.screen) || within(n, design.backlight) ? S.gloss : within(n, cabin) ? roofPaint : S.paint;
      case 'corner': return within(n, cabin) ? roofPaint : S.paint;
      case 'top':
        if (within(n, design.screen) || within(n, design.backlight)) return within(n, design.screen) ? S.screen : S.glass;
        if (within(n, design.engineCover)) return S.gloss;
        return within(n, cabin) ? roofPaint : S.paint;
      default: return S.paint;
    }
  }

  yield* wheels(b, entry, design, level);
  if (level === 'proxy') return;
  yield* lamps(b, shell, design, S, level);
  if (level === 'far') { farLivery(b, shell, design, S); return; }

  const F = end(shell, 'front', (design.front.topTip + design.front.botTip) / 2 + 0.03);
  const R = end(shell, 'rear', (design.rear.botTip + Math.min(design.rear.topTip, 1)) / 2);
  const side = flank(shell);
  const top = roof(shell);
  yield;
  yield* bumpers(b, shell, design, S, F, R, near, hero);
  yield;
  arches(b, shell, design, S, near, hero);
  if (door) doorway(b, shell, S, door, sill, near);
  yield;
  yield* gaps(b, shell, design, S, { side, top, F, R }, near, hero);
  yield;
  yield* extras(b, shell, design, S, { side, top, F, R }, near, hero);
  yield;
  mirrors(b, shell, design, S, near, hero);
  yield;
  if (near || design.open) yield* interior(b, shell, entry, design, S, level);
  yield;
  yield* livery(b, shell, design, S, { side, top, F, R }, near);
}

function* wheels(b, entry, design, level) {
  const d = entry.dims;
  const z = d.wheelbase / 2;
  let i = 1;
  for (const [track, at] of [[d.trackF, -z], [d.trackR, z]]) {
    for (const s of [-1, 1]) {
      b.flip = s < 0;
      yield;
      wheel(b, i++, [track / 2, d.wheelRadius, at], d, design.rim, level);
      b.flip = false;
    }
  }
}

/** `b.both` for a part that yields; the parts of a lamp or a bumper cost up to 2 ms together. */
export function* both(b, fn) {
  yield* fn();
  b.flip = !b.flip;
  yield* fn();
  b.flip = !b.flip;
}

/** Lamp clusters; yields between the front and the rear, whose outlines take a while. */
function* lamps(b, shell, design, S, level) {
  const near = level === 'near' || level === 'hero';
  const far = level === 'far';
  const yF = (design.head[0][1] + design.head[2][1]) / 2;
  const yR = (design.tail[0][1] + design.tail[2][1]) / 2;
  const F = end(shell, 'front', yF);
  const R = end(shell, 'rear', yR);
  const cells = near ? { nu: 9, nv: 5 } : far ? { nu: 2, nv: 1 } : { nu: 4, nv: 2 };
  const off = far ? 0.03 : near ? 0.009 : 0.014;
  const grow = (c, d) => [[c[0][0] - d, c[0][1] - d], [c[1][0] + d, c[1][1] - d], [c[2][0] + d, c[2][1] + d], [c[3][0] - d, c[3][1] + d]];
  // The outer end of a lamp cluster, cut off for the indicator: share `t` of its width.
  const cut = (c, t0, t1) => {
    const m = (i, j, t) => [c[i][0] + (c[j][0] - c[i][0]) * t, c[i][1] + (c[j][1] - c[i][1]) * t];
    return [m(0, 1, t0), m(0, 1, t1), m(3, 2, t1), m(3, 2, t0)];
  };
  const round = design.headRound ?? 0.1;
  const rise = near ? design.headRise ?? 0.006 : 0;                              // near the shoulder the surface leans back, and a small distance is even smaller
  const rr = design.tailRound ?? 0;
  if (far) {
    b.both(() => {
      patch(b, F, design.head, S.head, { ...cells, off });
      patch(b, R, design.tail, S.tail, { ...cells, off });
    });
    return;
  }
  yield;
  yield* both(b, function* headLamp() {
    // Head lamp: dark housing, lens, indicator at the outer end.
    if (design.headRing) {
      yield* patchSteps(b, F, grow(design.head, 0.016), S.chrome, { ...cells, off: off + 0.012, round: 1, bulge: 0.02, skirt: 0.05 });
      yield;
      yield* patchSteps(b, F, design.head, S.head, { ...cells, off: off + 0.018, round: 1, bulge: design.headBulge });
      yield;
      patch(b, F, rect(design.head[0][0] + 0.02, 0.5, design.head[1][0] - 0.06, 0.56), indicator(b), { nu: 3, nv: 2, off: off + 0.004, bulge: 0.015, round: 0.6 });
      yield;
    } else {
      yield* patchSteps(b, F, grow(design.head, 0.012), S.gloss, { ...cells, off: off + rise, round, skirt: rise });
      yield;
      const split = round > 0.8 ? 1 : 0.84;
      yield* patchSteps(b, F, cut(design.head, 0, split), S.head, { ...cells, off: off + rise + (near ? 0.004 + rise * 0.6 : 0.004), round: round > 0.8 ? round : 0, bulge: round > 0.8 ? 0.02 : 0.004 });
      yield;
      if (split < 1) patch(b, F, cut(design.head, 0.87, 1), smoked(b, !design.open), { nu: 2, nv: 2, off: off + rise + (near ? 0.004 + rise * 0.6 : 0.004) });
      else {
        const [p, q] = [design.head[1][0] + 0.03, design.head[0][1] + 0.03];
        patch(b, F, rect(p, q, p + 0.09, q + 0.08), indicator(b), { nu: 2, nv: 2, off: off + 0.004, round: 0.7 });
        yield;
      }
      if (design.drl && near) {
        const c = design.head;
        if (!design.headSign) patch(b, F, [c[0], c[1], [c[1][0], c[1][1] + 0.014], [c[0][0], c[0][1] + 0.014]], S.drl, { nu: 8, nv: 1, off: off + rise + 0.02 });
      }
    }
  });
  yield;
  yield* both(b, function* tailLamp() {
    // Tail lamp: red lens with an indicator and a reversing lamp inside it.
    if (rr < 1) yield* patchSteps(b, R, grow(design.tail, 0.008), S.gloss, { ...cells, off, round: rr });
    else yield* patchSteps(b, R, grow(design.tail, 0.012), S.chrome, { ...cells, off, round: rr, bulge: 0.01, skirt: 0.02 });
    yield;
    yield* patchSteps(b, R, design.tail, S.tail, { ...cells, off: off + 0.004, round: rr, bulge: rr === 1 ? 0.02 : 0.004 });
    yield;
    const t = design.tail;
    const w = t[1][0] - t[0][0]; const h = t[2][1] - t[1][1];
    if (rr === 1) {
      patch(b, R, rect(t[0][0], t[0][1] - 0.09, t[1][0], t[0][1] - 0.02), indicator(b), { nu: 3, nv: 3, off: off + 0.006, round: 1, bulge: 0.015 });
      yield;
    } else if (h > w * 1.4) {                                // upright cluster
      patch(b, R, rect(t[0][0] + 0.02, t[0][1] + h * 0.32, t[1][0] - 0.02, t[0][1] + h * 0.5), indicator(b), { nu: near ? 6 : 2, nv: 2, off: off + 0.014 });
      yield;
      patch(b, R, rect(t[0][0] + 0.02, t[0][1] + h * 0.12, t[1][0] - 0.02, t[0][1] + h * 0.28), S.reverse, { nu: near ? 6 : 2, nv: 2, off: off + 0.014 });
      yield;
    } else {
      const c0 = cut(t, 0.52, 0.9); const c1 = cut(t, 0.16, 0.44);
      const low = (c, y0, y1) => [[c[0][0], c[0][1] + h * y0], [c[1][0], c[1][1] + h * y0], [c[1][0], c[1][1] + h * y1], [c[0][0], c[0][1] + h * y1]];
      patch(b, R, low(c0, 0.12, 0.38), indicator(b), { nu: 4, nv: 1, off: off + 0.009 });
      yield;
      patch(b, R, low(c1, 0.12, 0.38), S.reverse, { nu: 3, nv: 1, off: off + 0.009 });
      yield;
    }
    if (design.tailBar) {                                     // a strip of light that joins the two
      const y = (t[0][1] * 0.45 + t[3][1] * 0.55);
      patch(b, R, rect(0, y - 0.011, t[0][0] - 0.012, y + 0.011), { ...S.tail, shade: 1 }, { nu: near ? 5 : 1, nv: 1, off: off + 0.002, skirt: near ? 0.006 : 0 });
      yield;
    }
    if (design.tail2) patch(b, R, design.tail2, S.tail, { nu: 3, nv: 3, off: off + 0.004, round: rr });
  });
}

function* bumpers(b, shell, design, S, F, R, near, hero) {
  const cells = near ? { nu: 20, nv: 3 } : { nu: 8, nv: 1 };
  const lift = hero ? 0 : near ? 0.005 : 0.012;                              // clear of the coarser shell
  if (design.bumper) {
    for (const [i, which, surf, tag] of [[0, 'front', F, TAG.bumperF], [1, 'rear', R, TAG.bumperR]]) {
      const cn = which === 'front' ? shell.dims.overhangF - shell.archR - 0.03 : shell.dims.overhangF + shell.dims.wheelbase + shell.archR + 0.03;
      const y0 = design[which].botTip + 0.005; const y1 = design.bumper[i];
      const a = Math.min(arcTo(shell, which, (y0 + y1) / 2, cn), 1.7);
      const fine = near && which === 'front' && design.front.depth > 0.75 ? 30 : cells.nu * (design[which].depth < 0.25 && !design.bus ? 2 : 1);   // tight corners need more cells
      yield;
      const cols = hero ? null : cornered(shell, which, (y0 + y1) / 2, a, fine);
      const black = design.bumperBlack === 1;
      // Its lower edge follows that of the body round the corner.
      const line = shell.outline(which, (design[which].botTip + (which === 'front' ? design.front.topTip : Math.min(design.rear.topTip, 1))) / 2 + (which === 'front' ? 0.03 : 0));
      const down = (top) => ({ hand: surf.hand, at: (p, q, off) => { const t = (q - y0) / (top - y0); const low = shell.section(Math.min(Math.max(line(Math.abs(p))[1], 0), shell.length)).yb + 0.004; return surf.at(p, low + (top - low) * t, off); } });
      yield* patchSteps(b, down(y1), rect(-a, y0, a, y1), tagged(black ? S.trim : S.paint, tag), { ...cells, nu: fine, cols, off: 0.014 + lift, skirt: 0.028, skin: true, edge: tagged(black ? S.edge : S.lip, tag) });
      yield;
      if (design.bumperBlack && !black) yield* patchSteps(b, down(Math.min(y1, design.bumperBlack)), rect(-a, y0, a, Math.min(y1, design.bumperBlack)), tagged(S.trim, tag), { ...cells, nu: fine, nv: near ? 2 : 1, cols, off: 0.02 + lift, skirt: 0.02, skin: true, edge: tagged(S.edge, tag) });
    }
  }
  yield;
  if (design.chromeBumpers) {
    for (const [i, surf] of [[0, F], [1, R]]) {
      const y = design.chromeBumpers[i];
      patch(b, surf, rect(-0.86, y - 0.045, 0.86, y + 0.045), tagged(S.chrome, i ? TAG.bumperR : TAG.bumperF), { nu: near ? 20 : 8, nv: near ? 3 : 1, off: 0.045, bulge: 0.014, skirt: 0.02, crease: 70 });
      yield* both(b, function* horns() { yield; patch(b, surf, rect(0.3, y - 0.075, 0.345, y + 0.085), tagged(S.chrome, i ? TAG.bumperR : TAG.bumperF), { nu: 2, nv: 3, off: 0.062, bulge: 0.012, round: 0.4, skirt: 0.03 }); });
      yield;
    }
  }
  yield;
  const fTag = (s) => tagged(s, TAG.bumperF);
  // Openings lie on the bumper, and on its black lower half where it has one (that is 0.02 out).
  const onBumper = (y, i) => (design.bumper && y < design.bumper[i] ? (y < (design.bumperBlack ?? 0) && design.bumperBlack < 1 ? 0.027 : 0.02) + lift : 0.005 + lift);
  const open = (g, s, extra) => patchSteps(b, F, [[-g.a * g.taper, g.y0], [g.a * g.taper, g.y0], [g.a, g.y1], [-g.a, g.y1]], s, { nu: near ? 12 : 4, nv: near ? 3 : 1, round: g.round ?? 0.06, ...extra });
  const laid = (off) => (near ? { drape: 0.004, off: Math.max(off - 0.006, 0) } : { off });    // no corner of the bumper comes through
  const g = design.grille;
  if (g) {
    const s = g.bars === 'slats' ? { ...S.grille, shade: 0 } : g.bars === 'wide' ? { ...S.grille, shade: 128 } : S.grille;
    if (g.chrome) yield* open({ ...g, a: g.a + 0.02, y0: g.y0 - 0.018, y1: g.y1 + 0.018 }, S.chrome, { off: 0.006, skirt: 0.01 });
    yield;
    if (g.frame) {                                            // a dark surround, and a bright lip below it on the better cars
      yield* open({ ...g, a: g.a + 0.024, y0: g.y0 - 0.02, y1: g.y1 + 0.016 }, S.gloss, near ? { off: 0.0195, skirt: 0.024, edge: S.edge, nu: 8, nv: 2, round: 0.1 } : { off: onBumper(g.y0, 0) - 0.003 });   // one slab, over the step from the body to the bumper
      if (near && design.chromeLine) patch(b, F, rect(-g.a * g.taper, g.y0 - 0.016, g.a * g.taper, g.y0 - 0.006), S.chrome, { nu: 8, nv: 1, off: 0.028, skirt: 0.008 });
    }
    yield;
    yield* open(g, s, g.chrome ? { off: onBumper(g.y0, 0) + 0.008 } : g.frame && near ? { off: 0.0235, nu: 8, nv: 2 } : { ...laid(onBumper(g.y0, 0)), nu: near ? 6 : 4, nv: near ? 2 : 1 });
  }
  yield;
  if (design.intake) {
    yield* open(design.intake, fTag(S.grille), { ...laid(onBumper(design.intake.y0, 0)), nu: near ? 6 : 4, nv: near ? 2 : 1 });
    if (design.intake.skid) patch(b, F, rect(-design.intake.a, design.front.botTip + 0.01, design.intake.a, design.intake.y0 - 0.01), fTag(style({ mat: MAT.rim, color: 0x9ea2a5 })), { nu: near ? 8 : 3, nv: 1, off: 0.031 + lift, skirt: 0.014 });
  }
  yield;
  if (design.sideIntake) {
    const i = design.sideIntake;
    b.both(() => patch(b, F, [[i.a0, i.y0], [i.a1, i.y0], [i.a1 - 0.03, i.y1], [i.a0 + 0.05, i.y1]], fTag(S.grille), { nu: 4, nv: 2, ...laid(0.02 + lift) }));
  }
  yield;
  const plate = (surf, y, i, tag, w = 0.26) => patch(b, surf, rect(-w, y - 0.056, w, y + 0.056), tagged(S.plate, tag), { nu: near ? 6 : 2, nv: 1, off: onBumper(y, i) + (design.chromeBumpers ? 0.03 : i === 0 && g?.frame && y > g.y0 ? 0.018 : 0.012), skirt: near ? 0.012 : 0, edge: tagged(style({ mat: MAT.fixed, color: 0x86888a }), tag) });
  plate(F, design.plateF, 0, TAG.bumperF);
  plate(R, design.plateR, 1, design.bumper && design.plateR < design.bumper[1] ? TAG.bumperR : 0);
  if (design.bumper) {                                        // fog lamps: round ones low in front, a red strip at each end of the rear bumper
    const i = design.sideIntake; const n = design.intake;
    const [x, y, r] = design.fog ?? (i ? [(i.a0 + i.a1) / 2 + 0.01, i.y0 + (i.y1 - i.y0) * 0.42, Math.min(0.036, (i.y1 - i.y0) * 0.3)] : n ? [n.a + 0.11, n.y0 + 0.05, 0.04] : []);
    b.both(() => {
      patch(b, R, rect(0.6, design.rear.botTip + 0.12, 0.72, design.rear.botTip + 0.145), tagged(style({ mat: MAT.lens, lamp: LAMP.fogR, color: RED_LENS }), TAG.bumperR), { nu: near ? 2 : 1, nv: 1, off: near ? 0.022 : 0.034 });
      if (r) patch(b, F, rect(x - r, y - r, x + r, y + r), fTag({ ...style({ mat: MAT.lens, lamp: LAMP.fogF, color: lensColor(2 * r) }), shade: 6 }), near ? { nu: hero ? 5 : 3, nv: hero ? 5 : 3, off: onBumper(n?.y0 ?? y, 0) + 0.004, round: 1, bulge: 0.008 } : { nu: 1, nv: 1, off: onBumper(y, 0) + 0.008 });
    });
  }
  if (design.diffuser) patch(b, R, rect(-0.6, design.rear.botTip + 0.01, 0.6, design.rear.botTip + 0.11), tagged(S.trim, TAG.bumperR), { nu: near ? 7 : 4, nv: 1, off: 0.024 + lift, skirt: 0.01, edge: tagged(S.edge, TAG.bumperR) });
  if (design.rearMesh) patch(b, R, rect(-0.72, 0.6, 0.72, 0.71), S.grille, { nu: 8, nv: 1, ...laid(0.006 + lift) });
}

/** What one sees when a front door stands open: the door has a card on its inner side and a thickness, the body a frame round the hole. Shut, none of it shows. */
function doorway(b, shell, S, door, sill, near) {
  const { n0, n1 } = door; const deep = 0.075; const rows = near ? 2 : 1; const cols = near ? 2 : 1; const top = (n) => shell.section(n).ys - 0.015;
  b.both(() => {
    const tag = b.flip ? TAG.doorL : TAG.doorR; const card = tagged(S.inner, tag); const rim = tagged(S.paint, tag);
    const at = (n, t, off) => { const y = sill + (top(n) - sill) * t; return [shell.sideX(n, y) - off, y, n + shell.z0]; };
    const e = 0.012; const k = b.chunk(40); const n = (i, d = 0) => n0 + d + ((n1 - n0 - 2 * d) * i) / cols;
    k.grid(cols, rows, (i, j) => at(n(i, e), j / rows, deep), card);                  // seen from inside
    for (const [m, turn] of near ? [[n0 + e, 1], [n1 - e, 0]] : [[n1 - e, 0]]) k.grid(1, rows, (i, j) => at(m, j / rows, (turn ? i : 1 - i) ? deep : 0.002), rim);
    k.grid(cols, 1, (i, j) => at(n(i, e), 0, j ? deep : 0.002), rim); if (near) k.grid(cols, 1, (i, j) => at(n(i, e), 1, j ? 0.002 : deep), card);
    const h = b.chunk(40);                                                          // the body: both posts and the sill, a hand deep
    for (const [m, turn] of near ? [[n0 - 0.001, 0], [n1 + 0.001, 1]] : [[n1 + 0.001, 1]]) h.grid(1, rows, (i, j) => at(m, j / rows, (turn ? i : 1 - i) ? 0.13 : 0.003), S.paint);
    h.grid(cols, 1, (i, j) => at(n(i), 0, j ? 0.17 : 0.003), S.paint);
    if (!near) h.grid(1, 1, (i, j) => at(i ? n1 : n0, j, 0.17), S.under);             // there is no inside at this distance: dark
  });
}

/** Lips round the wheel openings: they give the edge of the arch its thickness. */
function arches(b, shell, design, S, near, hero) {
  const f = design.flare;
  const seg = hero ? 30 : near ? 13 : 8;
  const cy = shell.dims.wheelRadius;
  const s = f.black ? S.trim : S.paint;
  b.both(() => {
    for (const cn of shell.arches) {
      const k = b.chunk(55);
      k.skin = true;
      const sill = shell.section(cn - shell.archR).yb;
      const rows = [];
      const lift = near ? 0 : 0.008;
      for (let i = -1; i <= seg + 1; i++) {
        const t = (Math.min(Math.max(i, 0), seg) / seg) * Math.PI;
        const low = i < 0 || i > seg;
        const at = (r, off) => {
          const n = cn - r * Math.cos(t); const y = low ? sill + 0.01 : cy + r * Math.sin(t);
          return [shell.sideX(n, Math.max(y, sill)) + off, y, n + shell.z0];
        };
        const r = shell.archR;
        const inner = at(r - 0.004, f.off + lift);
        rows.push([k.v(inner[0] - 0.05 - f.off, inner[1], inner[2]), k.v(...inner), k.v(...at(r + f.w * 0.75, f.off + lift)), k.v(...at(r + f.w, -0.004))]);
      }
      for (let i = 0; i + 1 < rows.length; i++) for (let j = 0; j < 3; j++) k.quad(rows[i][j], rows[i][j + 1], rows[i + 1][j + 1], rows[i + 1][j], s);
    }
  });
}

function* gaps(b, shell, design, S, { side, top, F, R }, near, hero) {
  const w = near ? 0.0075 : 0.011;
  const o = { off: near ? 0 : 0.014, step: hero ? 0.06 : near ? 0.11 : 0.3, drape: near ? 0.004 : 0 };
  // The shader draws the line inside a wider band, so that it stays smooth when it is thinner than a pixel.
  const line = (surface, pts, width = w, more = 0, tag = 0) => ribbon(b, surface, pts, width * 3, { ...S.seam, shade: Math.round(width * 10000), tag }, { ...o, off: near ? 0 : o.off + more });
  const fine = (pts) => {                                     // resample, then keep clear of the arches
    const out = [];
    for (let i = 0; i + 1 < pts.length; i++) {
      const m = hero ? 10 : near ? 7 : 3;
      for (let j = 0; j < m; j++) out.push(clearArch(shell, [pts[i][0] + ((pts[i + 1][0] - pts[i][0]) * j) / m, pts[i][1] + ((pts[i + 1][1] - pts[i][1]) * j) / m]));
    }
    out.push(clearArch(shell, pts[pts.length - 1]));
    return out;
  };
  const belt = (n) => shell.section(n).ys - 0.01;
  const low = (n) => Math.max(shell.section(n).yb + 0.07, design.clad ? design.clad - 0.04 : 0);
  const roofLine = (n) => shell.section(n).yr - 0.06;
  yield* both(b, function* flanks() {
    for (const d of design.doors) {
      yield;
      const tag = d === design.doors[0] ? (b.flip ? TAG.doorL : TAG.doorR) : 0;      // the front one opens
      line(side, fine([[d.n0, belt(d.n0)], [d.n0, low(d.n0)], [d.n1, low(d.n1)], [d.n1, belt(d.n1)]]), w, 0, tag);
      const [y0, y1] = [shell.section(d.n1).ys - 0.13, 0.032];
      const s = tagged(design.chromeLine ? S.chrome : design.clad ? S.trim : S.paint, tag);
      if (near) {                                             // a bow in front of its dark recess, and the lock
        const m = d.n1 - 0.145; const y = y0 + y1 / 2;
        patch(b, side, rect(m - 0.075, y - 0.03, m + 0.06, y + 0.026), tagged(S.gloss, tag), { nu: hero ? 8 : 5, nv: hero ? 4 : 2, off: 0.0022, round: 0.7 });
        const [x, , z] = side.at(m, y, 0.03);
        pod(b, [x, y, z], [0.013, 0.015, 0.108], hero ? 14 : 5, hero ? 10 : 3, s, { k: 0.55, map: ([px, py, pz]) => [px - (pz / 0.108) ** 2 * 0.016, py, pz] });
        for (const e of [-0.1, 0.1]) { const [ex, , ez] = side.at(m + e, y, 0.006); box(b, [ex, y, ez], [0.03, 0.022, 0.026], hero ? 0.005 : 0, s); }
      } else patch(b, side, rect(d.n1 - 0.24, y0, d.n1 - 0.05, y0 + y1), s, { nu: 1, nv: 1, off: 0.03, skirt: 0.032, crease: 50 });
      if (near && d.frame && d.n1 < (design.backlight ?? [9])[0]) line(side, [[d.n1, belt(d.n1) + 0.03], [d.n1, roofLine(d.n1)]], 0.006, 0, tag);
    }
    yield;
    if (design.slide && !b.flip) {                            // sliding door on the kerb side, with its rail
      const d = design.slide;
      line(side, fine([[d.n0, 2.05], [d.n0, low(d.n0)], [d.n1, low(d.n1)], [d.n1, 2.05], [d.n0, 2.05]]));
      line(side, [[d.n1, 1.24], [shell.length - 0.5, 1.24]], 0.022);
      patch(b, side, rect(d.n0 + 0.06, 1.08, d.n0 + 0.11, 1.26), S.trim, { nu: 1, nv: 2, off: 0.03, skirt: 0.032 });
    }
    if (design.rearDoors && near) line(side, [[shell.length - 0.16, 0.6], [shell.length - 0.16, 2.0]], 0.008);
    yield;
    if (near && !design.bus) {                                // fuel flap, side marker
      if (!b.flip) {
        const n = shell.dims.overhangF + shell.dims.wheelbase + shell.archR * 0.55; const y = shell.section(n).ys - 0.2;
        if (y > shell.dims.wheelRadius + shell.archR + 0.04) line(side, [[n - 0.08, y - 0.02], [n + 0.08, y - 0.02], [n + 0.08, y + 0.12], [n - 0.08, y + 0.12], [n - 0.08, y - 0.02]], 0.006);
      }
      const m = shell.dims.overhangF + shell.archR + 0.07;
      patch(b, side, rect(m, shell.section(m).ys - 0.16, m + 0.07, shell.section(m).ys - 0.13), indicator(b), { nu: 1, nv: 1, off: 0.006 });
    }
    yield;
    if (design.screen && !design.bus) {                       // bonnet: side cuts
      const n1 = design.screen[0] - 0.04;
      const x = (n) => shell.section(n).xr * 0.93;
      const pts = [];
      for (let i = 0; i <= 10; i++) { const n = 0.3 + ((n1 - 0.3) * i) / 10; pts.push([x(n), n]); }
      line(top, pts);
    }
    yield;
    if (design.deck) {
      const x = (n) => shell.section(n).xr * 0.9;
      const e = shell.length - 0.1;
      line(top, [[x(design.deck), design.deck], [x((design.deck + e) / 2), (design.deck + e) / 2], [x(e), e]]);
    }
  });
  yield;
  if (design.screen && !design.bus) {
    const x = shell.section(0.3).xr * 0.93;
    line(top, [[-x, 0.3], [-x * 0.5, 0.24], [x * 0.5, 0.24], [x, 0.3]]);
  }
  if (design.deck) line(top, [[-shell.section(design.deck).xr * 0.9, design.deck], [shell.section(design.deck).xr * 0.9, design.deck]]);
  yield;
  if (near && design.bumper) {                                // where the bumpers meet the body
    for (const [i, which, surf] of [[0, 'front', F], [1, 'rear', R]]) {
      yield;
      const y = design.bumper[i] + 0.004; const o1 = shell.dims.overhangF;
      const a = Math.min(arcTo(shell, which, y, which === 'front' ? o1 - shell.archR - 0.03 : o1 + shell.dims.wheelbase + shell.archR + 0.03), 1.7);
      const cols = cornered(shell, which, y, a, 28).map((c) => (c * 2 - 1) * a);
      const g = which === 'front' && design.grille; const from = g && g.y0 < y && g.y1 > y ? g.a + 0.03 : 0;   // the grille goes through it
      yield;
      if (!from) line(surf, cols.map((c) => [c, y]), 0.006, hero ? 0.008 : 0.012);
      else for (const s of [-1, 1]) line(surf, [from, ...cols.filter((c) => c > from + 0.02)].map((c) => [c * s, y]), 0.006, hero ? 0.008 : 0.012);
    }
  }
  yield;
  if (design.rearDoors) {
    line(R, [[0, 0.6], [0, 2.1]], 0.01);
    yield;
    patch(b, R, rect(0.05, 1.0, 0.11, 1.2), S.trim, { nu: 1, nv: 1, off: 0.03, skirt: 0.03 });
    yield* both(b, function* panes() { yield; yield* patchSteps(b, R, [[0.1, 1.32], [0.76, 1.32], [0.7, 1.92], [0.1, 1.92]], S.dark, { nu: 4, nv: 4, off: 0.008, round: 0.08 }); });
  } else if (design.backlight && !design.deck && !design.bed) {
    const y = design.bumper ? design.bumper[1] + 0.03 : 0.6;
    const a = 0.62;
    line(R, [[-a, shell.section(design.backlight[1]).ys - 0.1], [-a + 0.03, y], [a - 0.03, y], [a, shell.section(design.backlight[1]).ys - 0.1]]);
  } else if (design.deck && !design.open) {
    line(R, [[-0.62, 0.84], [-0.58, design.plateR - 0.09], [0.58, design.plateR - 0.09], [0.62, 0.84]]);
  } else if (design.bed) {
    line(R, [[-0.75, 1.1], [-0.75, 0.73], [0.75, 0.73], [0.75, 1.1]], 0.01);
    patch(b, R, rect(-0.1, 0.98, 0.1, 1.03), S.trim, { nu: 2, nv: 1, off: 0.02, skirt: 0.02 });
  }
}

function* extras(b, shell, design, S, { side, top, F, R }, near, hero) {
  const L = shell.length;
  if (design.chromeLine && design.windows?.length) {
    const [a, c] = [design.windows[0][0], design.windows[design.windows.length - 1][1]];
    const m = design.doors[0]?.n1 ?? a;                       // the part along the front door goes with it
    b.both(() => { for (const [from, to, tag] of [[a, m, b.flip ? TAG.doorL : TAG.doorR], [m, c, 0]]) if (to > from) ribbon(b, side, [[from, shell.section(from).ys + 0.012], [(from + to) / 2, shell.section((from + to) / 2).ys + 0.012], [to, shell.section(to).ys + 0.012]], 0.012, tagged(S.chrome, tag), { off: near ? 0 : 0.014, step: near ? 0.25 : 0.4, drape: near ? 0.003 : 0 }); });
  }
  if (design.rails) {
    const { n0, n1, h } = design.rails;
    b.both(() => {
      const pts = [];
      const m = hero ? 8 : near ? 5 : 3;
      for (let i = 0; i <= m; i++) {
        const n = n0 + ((n1 - n0) * i) / m; const s = shell.section(n);
        pts.push([s.xr - 0.05, shell.topY(s.xr - 0.05, n) + (i === 0 || i === m ? 0.004 : h), n + shell.z0]);
      }
      tube(b, pts, 0.014, hero ? 6 : near ? 4 : 3, S.trim);
    });
  }
  if (design.spoiler) {
    const { n, w, len } = design.spoiler;
    const y = shell.topY(0, n);
    // It carries on the line of the roof and bends with it.
    const z = n + len / 2 - 0.03; const slope = Math.atan2(y - shell.topY(0, n - 0.12), 0.12);
    const tilt = tiltX(-slope - 0.02);
    const parts = hero ? 10 : near ? 8 : 2;
    const k = b.chunk(50);
    const rows = [[-len / 2, 0.004], [len * 0.3, 0.004], [len / 2, -0.004], [len / 2, -0.02], [len * 0.2, -0.036], [-len / 2, -0.03]].map(([dz, dy]) => Array.from({ length: parts + 1 }, (_, i) => {
      const x = w * ((i / parts) * 2 - 1); const p = tilt([x * (1 - 0.06 * (dz > 0 ? 1 : 0)), dy, dz]);
      return k.v(p[0], y + p[1] + Math.sin(slope) * (z - n) - (shell.topY(0, n) - shell.topY(x, n)), z + shell.z0 + p[2]);
    }));
    for (let j = 0; j < rows.length; j++) for (let i = 0; i < parts; i++) { const [p, q] = [rows[j], rows[(j + 1) % rows.length]]; k.quad(p[i], q[i], q[i + 1], p[i + 1], S.paint); }
    for (const [e, flip] of [[0, false], [parts, true]]) for (let j = 1; j + 1 < rows.length; j++) { if (flip) k.tri(rows[0][e], rows[j][e], rows[j + 1][e], S.paint); else k.tri(rows[0][e], rows[j + 1][e], rows[j][e], S.paint); }
  }
  yield;
  if (design.screen && !design.bus && near) {                 // wipers
    const n = design.screen[0] + 0.02;
    const w = Math.min(shell.section(n + 0.1).xr * 0.72, 0.6);
    for (const x of [-w, w * 0.12]) {                         // parked at the foot of the screen: arm, joint and blade
      const p = (dx, dn, off) => top.at(x + dx * w, n + dn, off);
      tube(b, [p(0.06, -0.03, 0.012), p(0.1, 0.012, 0.028), p(0.5, 0.05, 0.03)], [0.012, 0.009, 0.006], hero ? 8 : 4, S.trim);
      tube(b, [p(0, 0.035, 0.014), p(0.45, 0.06, 0.014), p(0.92, 0.072, 0.014)], [[0.006, 0.011], [0.007, 0.013], [0.006, 0.011]], hero ? 6 : 4, S.trim);
    }
  }
  // Third brake lamp.
  if (design.backlight && !design.bed) {
    const n = design.backlight[0] - 0.035;
    if (design.engineCover) patch(b, R, rect(-0.12, design.rear.topTip - 0.03, 0.12, design.rear.topTip - 0.012), S.brake, { nu: 2, nv: 1, off: 0.02 });
    else if (!design.deck) box(b, [0, shell.topY(0, n) - (design.spoiler ? 0.045 : 0.02), n + shell.z0 + (design.spoiler ? design.spoiler.len - 0.01 : 0.045)], [0.3, 0.018, 0.03], 0, S.brake);
    else patch(b, top, rect(-0.14, design.backlight[0] + 0.02, 0.14, design.backlight[0] + 0.05), S.brake, { nu: 1, nv: 1, off: 0.006 });
  } else if (!design.open) patch(b, R, rect(-0.14, Math.min(design.rear.topTip - 0.045, 2.6), 0.14, Math.min(design.rear.topTip - 0.045, 2.6) + 0.025), S.brake, { nu: 1, nv: 1, off: 0.02 });
  for (const [x, y] of design.exhaust ?? []) {
    b.both(() => {
      if (x > 0.3 && !b.flip && design.exhaust.length === 1) return;
      const e = L + 0.012 + shell.z0;
      const seg = hero ? 22 : near ? 12 : 5;
      tube(b, [[x, y, e - 0.2], [x, y, e - 0.004], [x, y, e]], [0.036, 0.038, 0.036], seg, S.chrome, { caps: false });
      if (near) tube(b, [[x, y, e], [x, y, e - 0.1]], 0.032, seg, S.under, { caps: false });   // its inside
      tube(b, [[x, y, e - 0.06], [x, y, e - 0.058]], 0.034, seg, S.under);
    });
  }
  yield;
  if (design.engineCover && near) {                           // slats over the engine
    const [n0, n1] = design.engineCover;
    for (let i = 0; i < 3; i++) {
      const n = n0 + 0.13 + ((n1 - n0 - 0.24) * i) / 2;
      box(b, [0, shell.topY(0, n) + 0.012, n + shell.z0], [0.62 - i * 0.05, 0.016, 0.13], 0.004, S.trim, { map: tiltX(0.18) });
    }
  }
  if (design.sideScoop) {
    const i = design.sideScoop;
    b.both(() => patch(b, side, [[i.n0 + 0.1, i.y0], [i.n1, i.y0 + 0.03], [i.n1 + 0.02, i.y1], [i.n0, i.y1 - 0.02]], S.grille, { nu: near ? 8 : 2, nv: near ? 6 : 1, off: 0.014, drape: near ? 0.004 : 0, round: i.round ?? 0.15 }));
  }
  yield;
  if (design.skirt && near) {
    const n0 = shell.dims.overhangF + shell.archR + 0.05; const n1 = shell.dims.overhangF + shell.dims.wheelbase - shell.archR - 0.05;
    const y = shell.section((n0 + n1) / 2).yb;
    b.both(() => patch(b, side, rect(n0, y + 0.004, n1, y + 0.05), S.trim, { nu: 5, nv: 1, off: 0.016, skirt: 0.024, edge: S.edge }));
    const f = design.front.botTip;
    patch(b, F, rect(-0.66, f + 0.004, 0.66, f + 0.028), tagged(S.trim, TAG.bumperF), { nu: 10, nv: 1, off: 0.034, skirt: 0.024, edge: tagged(S.edge, TAG.bumperF) });
  }
  if (design.clad && !design.slide && near) b.both(() => patch(b, side, rect(shell.dims.overhangF + shell.archR + 0.08, design.clad - 0.02, shell.dims.overhangF + shell.dims.wheelbase - shell.archR - 0.08, design.clad + 0.06), S.trim, { nu: 10, nv: 1, off: 0.014, skirt: 0.018, skin: true }));
  if (near && !design.open && !design.bus && !design.engineCover) {   // aerial
    const n = (design.backlight ?? [L])[0] - 0.22;
    box(b, [0, shell.topY(0, n) + 0.025, n + shell.z0], [0.035, 0.05, 0.13], 0.012, S.gloss, { taper: [0.4, 0.45] });
  }
  yield;
  if (design.bus) yield* bus(b, shell, design, S, { side, F, R }, near);
  if (design.open) cockpit(b, shell, design, S, near);
  if (design.bed) {
    const n0 = design.cavities[0].from; const n1 = design.cavities[0].to;
    const rib = style({ mat: MAT.trim, color: 0x2a2b2d });
    if (near) for (let i = 0; i < 7; i++) box(b, [-0.6 + i * 0.2, 0.747, (n0 + n1) / 2 + shell.z0], [0.07, 0.014, n1 - n0 - 0.06], 0, rib);
    b.both(() => box(b, [shell.section(4.4).xB - 0.09, 0.86, shell.dims.overhangF + shell.dims.wheelbase + shell.z0], [0.17, 0.25, 0.95], near ? 0.05 : 0, rib));
    b.both(() => tube(b, [[0.66, 1.14, n0 + 0.1 + shell.z0], [0.62, 1.62, n0 - 0.02 + shell.z0], [0, 1.68, n0 - 0.03 + shell.z0]], 0.028, near ? 8 : 4, S.trim));
  }
}

/** Doors, destination display and roof units of the bus. */
function* bus(b, shell, design, S, { side, F, R }, near) {
  for (const [n0, n1] of design.busDoors) {
    yield;
    patch(b, side, rect(n0, 0.4, n1, 2.42), S.gloss, { nu: near ? 4 : 2, nv: near ? 8 : 2, off: 0.012, skirt: 0.014 });
    const m = (n0 + n1) / 2;
    for (const [p, q] of [[n0 + 0.05, m - 0.03], [m + 0.03, n1 - 0.05]]) patch(b, side, rect(p, 0.5, q, 2.34), S.dark, { nu: 2, nv: near ? 8 : 3, off: 0.018 });
  }
  yield;
  const sign = { ...style({ mat: MAT.text, lamp: LAMP.sign, color: 0xffb340 }), shade: 3 };
  patch(b, F, rect(-0.72, 2.56, 0.72, 2.8), S.gloss, { nu: 6, nv: 2, off: 0.012 });
  yield;
  patch(b, F, rect(-0.62, 2.59, 0.62, 2.77), sign, { nu: 6, nv: 2, off: 0.016 });
  yield;
  yield* patchSteps(b, R, rect(-0.85, 1.5, 0.85, 2.35), S.dark, { nu: 4, nv: 3, off: 0.012, round: 0.04 });
  yield;
  patch(b, R, rect(-0.72, 0.72, 0.72, 1.3), S.grille, { nu: 4, nv: 2, off: 0.012 });
  yield;
  for (const [n0, n1] of design.roofBox) box(b, [0, 3.0, (n0 + n1) / 2 + shell.z0], [1.5, 0.05, n1 - n0], near ? 0.02 : 0, S.paint, { taper: [0.94, 0.97] });
  if (near) {
    yield* both(b, function* markers() { yield; for (const n of [3.4, 6.5, 9.4]) patch(b, side, rect(n, 0.72, n + 0.1, 0.76), style({ mat: MAT.lens, color: AMBER }), { nu: 1, nv: 1, off: 0.006 }); });
    yield* both(b, function* seams() { for (const n of [2.6 + 0.72, 8.1 + 0.72]) { yield; ribbon(b, side, [[n, 0.95], [n, 0.36]], 0.024, { ...S.seam, shade: 80 }, { drape: 0.003 }); } });
  }
}

/** Windscreen frame, folded hood and trim of the open car. */
function cockpit(b, shell, design, S, near) {
  const n0 = 1.52; const n1 = 1.84; const y0 = shell.topY(0.5, n0) - 0.02; const y1 = shell.dims.height - 0.012;
  const at = (x, t) => {                                      // t: 0 at the bottom, 1 at the top
    const w = 0.62 - 0.07 * t;
    return [x * w, y0 + (y1 - y0) * t - 0.012 * x * x, n0 + (n1 - n0) * t + 0.045 * x * x + shell.z0];
  };
  const m = near ? 8 : 3;
  const k = b.chunk(60);
  const rows = [0, 1].map((t) => Array.from({ length: m + 1 }, (_, i) => k.v(...at((i / m) * 2 - 1, t))));
  for (let i = 0; i < m; i++) k.quad(rows[0][i + 1], rows[0][i], rows[1][i], rows[1][i + 1], { ...S.glass, shade: near ? 250 : 200 });
  const frame = [at(-1, 0), at(-1, 0.5), ...Array.from({ length: m + 1 }, (_, i) => at((i / m) * 2 - 1, 1)), at(1, 0.5), at(1, 0)];
  tube(b, frame, 0.014, near ? 6 : 3, S.chrome, { up: [0.3, 0.5, 1] });
  const hood = style({ mat: MAT.cloth, color: 0x2a2522 });
  tube(b, [[-0.6, 0.93, 3.0 + shell.z0], [-0.35, 0.97, 3.1 + shell.z0], [0.35, 0.97, 3.1 + shell.z0], [0.6, 0.93, 3.0 + shell.z0]], near ? [[0.1, 0.06], [0.13, 0.075], [0.13, 0.075], [0.1, 0.06]] : 0.08, near ? 10 : 5, hood);
}

function mirrors(b, shell, design, S, near, hero) {
  const m = design.mirror;
  const door = design.doors[0]; const on = (st) => (door && !design.bus && m.n > door.n0 - 0.02 && m.n < door.n1 ? tagged(st, b.flip ? TAG.doorL : TAG.doorR) : st);
  const paint = m.color === 'paint' ? S.paint : m.color === 'chrome' ? S.chrome : S.trim;
  const y = m.y ?? shell.section(m.n).ys + m.size[1] * 0.55 + 0.02;
  const x0 = shell.sideX(m.n, y);
  const z = m.n + shell.z0;
  b.both(() => {
    const x = x0 + (m.out ?? 0.05) + m.size[0] / 2;
    const s = on(paint); const face = on(style({ mat: MAT.chrome, color: 0x9aa7b0 }));
    const [w, h, l] = m.size;
    if (near) {                                               // a rounded shell, cut open at the back, with the glass inside a dark edge
      const flat = 0.5;
      const r = [w / 2, h / 2, l * 0.72];
      const at = [x, y, z + l * 0.14];
      pod(b, at, r, hero ? 24 : 9, hero ? 14 : 5, s, { k: 0.62, cut: flat, taper: 0.04 });
      for (const [f, dz, st, q] of [[0.93, 0.0015, on(S.gloss), 0.62], [0.84, 0.003, face, 0.62]]) {
        const k = b.chunk(80); const n = hero ? 24 : 9;
        const c = k.v(at[0], at[1], at[2] + r[2] * flat + dz);
        const ring = Array.from({ length: n }, (_, i) => { const t = (i / n) * Math.PI * 2; const e = (v) => Math.sign(v) * Math.abs(v) ** q; return k.v(at[0] + e(Math.cos(t)) * r[0] * f, at[1] + e(Math.sin(t)) * r[1] * f, at[2] + r[2] * flat + dz); });
        for (let i = 0; i < n; i++) k.tri(c, ring[i], ring[(i + 1) % n], st);
      }
    } else {
      box(b, [x, y, z], m.size, 0, s, { taper: [0.92, 0.9] });
      box(b, [x, y, z + l / 2 + 0.001], [w * 0.84, h * 0.78, 0.006], 0, face);
    }
    if (m.stalk) tube(b, [[x0 - 0.03, y - 0.13, z], [x, y - 0.04, z]], 0.009, near ? 6 : 3, on(S.chrome));
    else box(b, [x0 + (m.out ?? 0.05) / 2, y - m.size[1] * 0.3, z - 0.01], [(m.out ?? 0.05) + 0.08, 0.035, 0.06], 0, on(S.trim));
  });
}

/**
 * Where the driver's hands and feet go: `{ floor, wheel: { x, y, z, radius, tilt } }`, vehicle frame. `floor` is the
 * height of the floor, the rest the steering wheel's hub.
 */
export function carCockpit(shell, entry, design) {
  const d = entry.seats[0];
  const van = design.slide || design.bus;
  const dashY = design.open ? 0.84 : design.bus ? 1.38 : shell.section(design.screen[0]).ys - 0.01;
  return {
    floor: Math.max(d.y - 0.33, shell.section(shell.length / 2).yb + 0.05),
    wheel: {
      x: d.x, y: Math.min(dashY + (van ? 0.02 : -0.04), d.y + 0.42), z: d.z - 0.42 - (design.bus ? 0.12 : 0),
      radius: design.bus ? 0.23 : 0.18, tilt: van ? 0.85 : 0.42,
    },
  };
}

function* interior(b, shell, entry, design, S, level) {
  const near = level === 'near' || level === 'hero';
  const { seats } = entry;
  const d = seats[0];
  const color = design.interior ?? 0x3a3b3e;
  const van = design.slide || design.bus;
  const { floor: floorY, wheel } = carCockpit(shell, entry, design);
  if (near) {                                                 // floor tub, so that the seats stand on something
    const n0 = design.bus ? 0.3 : (design.screen?.[0] ?? 1.5) + 0.1; const n1 = design.open ? 2.9 : design.bed ? 3.36 : (design.backlight?.[1] ?? shell.length) - 0.12;
    const w = shell.section((n0 + n1) / 2).P * 1.76;
    if (!design.open) box(b, [0, floorY - 0.03, (n0 + n1) / 2 + shell.z0], [w, 0.03, n1 - n0], 0, S.inner);
    if (design.deck && !design.open) box(b, [0, shell.section(design.deck).ys - 0.07, design.backlight[1] - 0.22 + shell.z0], [w * 0.8, 0.03, 0.5], 0, S.inner);
  }
  // Dashboard: from the foot of the screen to in front of the wheel.
  const wheelZ = wheel.z;
  const front = design.open ? 1.62 + shell.z0 : design.screen[0] + 0.06 + shell.z0;
  const dashY = design.open ? 0.84 : design.bus ? 1.38 : shell.section(design.screen[0]).ys - 0.01;
  const depth = Math.max(wheelZ - 0.1 - front, 0.18);
  const half = shell.sideX(design.open ? 1.8 : design.screen[0] + 0.3, dashY - 0.1) - (design.bus ? 0.3 : 0.06);
  box(b, [0, dashY - 0.13, front + depth / 2], [half * 2, 0.24, depth], near ? 0.05 : 0, S.dash, { taper: [0.97, 0.9] });
  if (near) {
    box(b, [d.x, dashY + 0.01, wheelZ - 0.17], [0.34, 0.07, 0.12], 0.025, S.dash);
    if (!van) box(b, [0, d.y - 0.12, d.z - 0.25], [0.2, 0.22, 0.75], 0.03, S.dash);
    // Instruments under their hood, a screen in the middle, air vents.
    const pane = (x, y, z, w, h, lean, st, asp) => {
      const k = b.chunk(80); const c = Math.cos(lean) * h; const e = Math.sin(lean) * h;
      const v = (i, j) => k.v(x + i * w, y + j * c, z - j * e, (i + 1) / 2, (j + 1) / 2, asp);
      k.quad(v(-1, -1), v(1, -1), v(1, 1), v(-1, 1), st);
    };
    const dials = style({ mat: MAT.lens, lamp: LAMP.dash, color: 0x101214 });
    pane(d.x, dashY + 0.012, wheelZ - 0.106, 0.15, 0.05, 0.2, dials, 3);
    if (!design.open && !design.bus) {
      box(b, [(d.x + 0) * 0.02, dashY - 0.03, wheelZ - 0.13], [0.26, 0.15, 0.03], 0.01, S.gloss);
      pane(0, dashY - 0.03, wheelZ - 0.112, 0.115, 0.055, 0, style({ mat: MAT.lens, lamp: LAMP.dash, color: 0x101214 }), 2);
    }
    for (const x of [-half * 0.86, half * 0.86]) box(b, [x, dashY - 0.06, wheelZ - 0.1], [0.12, 0.06, 0.02], 0, S.gloss);
  }
  yield;
  steeringWheel(b, [wheel.x, wheel.y, wheel.z], wheel.tilt, level, wheel.radius);
  yield;
  // Seats: front ones apart, rear bench as one.
  const rows = new Map();
  seats.forEach((s) => { const key = Math.round(s.z * 4); rows.set(key, [...(rows.get(key) ?? []), s]); });
  if (design.bus) {
    for (const p of seats) seat(b, p, 'mid', { color: 0x2f5f86, w: 0.42, back: 0.55, head: false, base: 0.25 });
    if (near) for (const [x, z] of [[0.45, -2.6], [-0.25, 0], [0.45, 1.6]]) tube(b, [[x, 0.4, z], [x, 2.6, z]], 0.017, 5, style({ mat: MAT.fixed, color: YELLOW }));
  } else {
    let first = true;
    for (const list of rows.values()) {
      yield;
      if (first || van) for (const p of list) seat(b, p, van && !first ? 'mid' : level, { color, w: van ? 0.42 : 0.5, base: Math.max(p.y - 0.2 - floorY, 0) });
      else {
        const p = list[0]; const last = list[list.length - 1]; const x = (p.x + last.x) / 2; const w = Math.abs(last.x - p.x) + 0.5;
        seat(b, { x, y: p.y, z: p.z }, level, { color, w, head: false, base: 0 });
        if (near) for (const q of list) box(b, [q.x, q.y + 0.56, q.z + 0.29], [0.24, 0.13, 0.08], 0.025, style({ mat: MAT.interior, color }));
      }
      first = false;
    }
  }
  for (const [i, p] of seats.entries()) {
    yield;
    const hands = i === 0 ? [[p.x + 0.16, Math.min(dashY, d.y + 0.42) + 0.02, wheelZ + 0.03], [p.x - 0.16, Math.min(dashY, d.y + 0.42) + 0.02, wheelZ + 0.03]] : undefined;
    occupant(b, p, i, near && i === 0 ? 'near' : 'mid', { hands, back: van ? 0.12 : 0.24, legs: near, floor: floorY });
  }
}

// --- liveries ---------------------------------------------------------------------------

const word = (text, color) => ({ ...style({ mat: MAT.text, color }), shade: text });

function* livery(b, shell, design, S, { side, top, F, R }, near) {
  if (!design.livery) return;
  const step = near ? {} : { nu: 4, nv: 1 };
  const off = near ? 0.004 : 0.014;
  const on = (height, out = 0) => (near ? { drape: height, off: out } : {});   // laid on the body: bands, and lettering above them
  const mid = (shell.dims.overhangF * 2 + shell.dims.wheelbase) / 2;
  const y = shell.section(mid).ys;
  const band = (n0, n1, y0, y1, s, o = off) => patch(b, side, rect(n0, y0, n1, y1), s, { nu: near ? Math.ceil((n1 - n0) / 0.4) : 6, nv: 1, off: o, ...on(0.002) });
  if (design.livery === 'taxi') {
    const n = shell.dims.overhangF + shell.dims.wheelbase * 0.46;
    const white = style({ mat: MAT.text, lamp: LAMP.sign, color: 0xf6f2e2 });
    const z = n + shell.z0; const t = shell.topY(0, n);
    box(b, [0, t + 0.012, z], [0.5, 0.03, 0.16], 0, S.trim);
    box(b, [0, t + 0.095, z], [0.46, 0.14, 0.13], near ? 0.02 : 0, { ...white, mat: MAT.lens }, { taper: [0.92, 0.7] });
    for (const f of [-1, 1]) {
      const k = b.chunk();
      const p = (x, h) => k.v(x * 0.2 * f, t + 0.095 + h * 0.055, z + f * (0.0675 - 0.0098 * h), (x + 1) / 2, (h + 1) / 2);
      k.quad(p(-1, -1), p(1, -1), p(1, 1), p(-1, 1), word(0, 0x16181a));
    }
    b.both(() => patch(b, side, rect(mid - 0.02, y - 0.36, mid + 0.44, y - 0.2), word(0, 0x1d2023), { nu: 4, nv: 2, off: off + 0.002, ...step, ...on(0.006) }));
    b.both(() => { for (let i = 0; i < 12; i++) band(1.42 + i * 0.18, 1.51 + i * 0.18, y - 0.09, y - 0.045, S.gloss); });
    return;
  }
  if (design.livery === 'unmarked') { hiddenLamps(b, shell, design, { top, F, R }, near); return; }
  if (design.livery === 'police') {
    const navy = style({ mat: MAT.fixed, color: NAVY });
    const coral = style({ mat: MAT.fixed, color: CORAL });
    const a = shell.dims.overhangF + shell.archR + 0.04; const c = shell.dims.overhangF + shell.dims.wheelbase - shell.archR - 0.04;
    const low = Math.max(design.clad ? design.clad + 0.075 : 0, shell.section(mid).yb + 0.075);
    const van = Boolean(design.slide);
    // A field that climbs towards the rear, with a coral line on its edge that goes on over the wing.
    const h0 = y - 0.4; const h1 = y - 0.24;
    const at = (n) => h0 + ((h1 - h0) * (n - a)) / (c - a);
    const slope = (n0, n1, d0, d1, s, m) => patch(b, side, [[n0, at(n0) + d0], [n1, at(n1) + d0], [n1, at(n1) + d1], [n0, at(n0) + d1]], s, { nu: near ? m : 3, nv: 1, off, ...on(0.002) });
    yield* both(b, function* flanks() {
      yield;
      patch(b, side, [[a, low], [c, low], [c, h1], [a, h0]], navy, { nu: near ? 5 : 3, nv: near ? 2 : 1, off, ...on(0.002) });
      slope(a, c, 0.014, 0.04, coral, 5);
      const e = shell.length - design.rear.depth * 0.5;
      const over = shell.dims.overhangF + shell.dims.wheelbase; const clear = shell.dims.wheelRadius + shell.archR + (design.flare?.w ?? 0) + 0.02;
      const from = at(over) + 0.014 > clear ? c : over + shell.archR + 0.08;
      if (e - from > 0.12) slope(from, e, 0.014, 0.04, coral, 4);
      const [w, tall] = van ? [2.0, 0.34] : [1.02, 0.17];
      const [m, y0] = van ? [(design.slide.n0 + shell.length) / 2 - 0.1, 1.5] : [mid + 0.12, (low + at(mid)) / 2 - tall / 2];
      patch(b, side, [[m - w / 2, y0], [m + w / 2, y0], [m + w / 2, y0 + tall], [m - w / 2, y0 + tall]], word(1, van ? NAVY : 0xffffff), { nu: near ? 8 : 4, nv: near ? 2 : 1, off: off + 0.004, ...on(0.006) });
      const k = van ? [1.56, y - 0.3, 0.24] : [shell.dims.overhangF + shell.archR + 0.2, y - 0.29, 0.17];
      if (near) patch(b, side, rect(k[0] - k[2] / 2, k[1], k[0] + k[2] / 2, k[1] + k[2]), word(CREST, van ? 0xffffff : NAVY), { nu: 2, nv: 2, off: off + 0.004, ...on(0.006) });
    });
    yield;
    const n = design.screen[0];
    if (van) patch(b, F, rect(-0.36, shell.section(0.3).yt - 0.06, 0.36, shell.section(0.3).yt - 0.01), word(1, NAVY), { nu: 6, nv: 1, off, ...on(0.006) });
    else patch(b, top, [[-0.36, n - 0.4], [0.36, n - 0.4], [0.4, n - 0.24], [-0.4, n - 0.24]], word(1, NAVY), { nu: 6, nv: 2, off, ...on(0.006) });
    if (van) patch(b, R, rect(-0.42, 1.945, 0.42, 2.055), word(1, NAVY), { nu: 6, nv: 1, off: off + 0.004, ...on(0.006) });
    else {
      const yr = Math.min(design.plateR - 0.17, design.bumper[1] - 0.13);
      const onIt = yr < design.bumper[1];
      patch(b, R, rect(-0.33, yr, 0.33, yr + 0.09), tagged(word(1, NAVY), onIt ? TAG.bumperR : 0), { nu: 6, nv: 1, off: onIt ? off + 0.022 : off, ...on(0.006, onIt ? 0.014 : 0) });
    }
    yield;
    if (near) b.both(() => {                                  // slanted bars across the tail
      for (let i = 0; i < 3; i++) { const x = 0.42 + i * 0.15; const y0 = design.rear.botTip + 0.16; patch(b, R, [[x, y0], [x + 0.075, y0], [x + 0.125, y0 + 0.1], [x + 0.05, y0 + 0.1]], tagged(i % 2 ? navy : coral, TAG.bumperR), { nu: 2, nv: 1, off: off + 0.014, ...on(0.004, 0.014) }); }
    });
    yield;
    lightBar(b, shell, S, van ? 1.98 : shell.dims.overhangF + shell.dims.wheelbase * 0.48, van ? 1.36 : 1.12, near);
    b.both(() => patch(b, F, rect(0.16, design.grille.y0 + 0.02, 0.26, design.grille.y0 + 0.05), style({ mat: MAT.lens, lamp: b.flip ? LAMP.sirenL : LAMP.sirenR, color: SIREN }), { nu: 2, nv: 1, off: 0.034, skirt: near ? 0.01 : 0 }));
    return;
  }
  // Ambulance.
  const lime = style({ mat: MAT.fixed, color: YELLOW });
  const red = style({ mat: MAT.fixed, color: 0xc42b20 });
  const L = shell.length;
  b.both(() => {
    const y0 = 0.86;
    const from = 2.02; const to = L - 0.14;
    const w = (to - from) / 10;
    for (let i = 0; i < 10; i++) band(from + i * w, from + (i + 1) * w, y0, y0 + 0.22, i % 2 ? lime : red);
    band(1.3, 2.0, y0, y0 + 0.22, lime);
    patch(b, side, rect(2.45, 1.42, 4.75, 1.8), word(2, 0xb3261c), { nu: near ? 14 : 5, nv: near ? 3 : 1, off, ...on(0.006) });
  });
  yield;
  patch(b, top, [[-0.5, 0.26], [0.5, 0.26], [0.5, 0.42], [-0.5, 0.42]], word(2, 0xb3261c), { nu: 6, nv: 2, off, ...on(0.006) });
  patch(b, R, rect(-0.6, 1.95, 0.6, 2.045), word(2, 0xb3261c), { nu: 6, nv: 1, off: off + 0.004, ...on(0.006) });
  lightBar(b, shell, S, 1.98, 1.36, near);
  b.both(() => patch(b, R, rect(0.62, 1.98, 0.84, 2.1), style({ mat: MAT.lens, lamp: b.flip ? LAMP.sirenL : LAMP.sirenR, color: 0x2a55c8 }), { nu: 2, nv: 2, off: 0.02, skirt: 0.02 }));
}

function lightBar(b, shell, S, n, w, near) {
  const y = shell.topY(0, n);
  const z = n + shell.z0;
  box(b, [0, y + 0.03, z], [w * 0.98, 0.035, 0.24], 0, S.trim);
  b.both(() => {
    const lamp = style({ mat: MAT.lens, lamp: b.flip ? LAMP.sirenL : LAMP.sirenR, color: SIREN });
    box(b, [w * 0.32, y + 0.088, z], [w * 0.36, 0.085, 0.25], near ? 0.022 : 0, lamp, { taper: [0.96, 0.75] });
    box(b, [w * 0.3, y + 0.01, z], [0.05, 0.05, 0.1], 0, S.trim);
  });
  box(b, [0, y + 0.08, z], [w * 0.27, 0.07, 0.23], near ? 0.015 : 0, style({ mat: MAT.fixed, color: 0xe8e8e6 }), { taper: [1, 0.8] });
}

/** The unmarked car: lamps of dark glass behind the grille, the windscreen and the rear window, seen only when they are lit. */
function hiddenLamps(b, shell, design, { top, F, R }, near) {
  b.both(() => {
    const lamp = style({ mat: MAT.lens, lamp: b.flip ? LAMP.sirenL : LAMP.sirenR, color: 0x0a0b0e });
    const g = design.grille;
    patch(b, F, rect(0.14, g.y0 + 0.03, 0.27, g.y0 + 0.062), lamp, { nu: near ? 3 : 1, nv: 1, off: g.frame ? 0.026 : 0.024 });
    if (!near) return;                                        // coarser windows are dark: they show the grille's alone
    const n = design.screen[1] - 0.1;
    box(b, [0.3, shell.topY(0.3, n) - 0.05, n + shell.z0], [0.2, 0.028, 0.03], 0.006, lamp);
    const m = design.backlight[0] + 0.12;
    box(b, [0.28, shell.topY(0.28, m) - 0.05, m + shell.z0], [0.2, 0.028, 0.03], 0.006, lamp);
  });
  if (near) for (const x of [-0.24, 0.24]) { const n = design.backlight[0] - 0.3; tube(b, [top.at(x, n, 0), [x, shell.topY(x, n) + 0.13, n + shell.z0 + 0.06]], [0.008, 0.002], 4, style({ mat: MAT.trim, color: 0x101112 })); }
}

/** What a livery needs to be recognised from afar. */
function farLivery(b, shell, design, S) {
  if (!design.livery || design.livery === 'unmarked') return;
  const side = flank(shell);
  const c = { nu: 1, nv: 1, off: 0.02 };
  const o = shell.dims.overhangF; const wb = shell.dims.wheelbase;
  if (design.livery === 'taxi') {
    const n = o + wb * 0.46;
    box(b, [0, shell.topY(0, n) + 0.09, n + shell.z0], [0.46, 0.15, 0.12], 0, style({ mat: MAT.lens, lamp: LAMP.sign, color: 0xf6f2e2 }));
    return;
  }
  const police = design.livery === 'police';
  const y = police ? shell.section(o + wb / 2).ys - 0.42 : 0.86;
  b.both(() => patch(b, side, police ? [[o + 0.42, y - 0.3], [o + wb - 0.42, y - 0.3], [o + wb - 0.42, y + 0.18], [o + 0.42, y + 0.02]] : rect(2.0, y, shell.length - 0.15, y + 0.22), style({ mat: MAT.fixed, color: police ? NAVY : 0xd87a1e }), c));
  const car = police && !design.slide;
  lightBar(b, shell, S, car ? o + wb * 0.48 : 1.98, car ? 1.12 : 1.36, false);
}
