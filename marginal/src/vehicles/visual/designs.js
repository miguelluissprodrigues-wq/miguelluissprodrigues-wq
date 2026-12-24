/**
 * The shapes of the four-wheeled vehicles: one set of parameters per type for the body generator
 * (`shell.js`) and the parts on it (`car.js`). Metres; `n` runs from the nose backwards, `a` is
 * the distance from the centreline round the front or the rear. Original designs: proportions of
 * a class, details of our own.
 *
 * Besides the body parameters of `shell.js`:
 *   screen, backlight [n0, n1]; windows [[n0, n1]…] along the side; pillar 'black' | 'paint'
 *   clad      height below which the sides are black plastic; flare: { w, off, black } arch lips
 *   skirt     black strip along the sills and under the nose
 *   doors     [{ n0, n1, frame }] panel gaps, `frame`: the gap goes up the pillars; handles from them
 *   head, tail   lamp corners [a, y] (inner low, outer low, outer high, inner high)
 *   grille, intake   openings of the front: { a, y0, y1, taper } half width and heights
 *   plateF, plateR   heights of the number plates
 *   bumper    top edge of the bumpers, front and rear; `black` for unpainted ones
 *   headRise  how far the head lamps stand out where the shoulder leans back behind them
 *   headSign, tailSign   pattern of the daytime and the tail lamps: numbers in `surfaces.js`
 *   rim       wheel design, see `wheel` in `details.js`
 */
// Sections of the side, each with a step where its `crease` runs.
const SIDE = [[0, 0.925], [0.08, 0.958], [0.17, 0.98], [0.22, 0.984], [0.275, 0.966], [0.42, 0.955], [0.58, 0.957], [0.69, 0.965], [0.765, 0.975], [0.805, 1], [0.87, 0.994], [0.93, 0.976], [0.97, 0.958], [1, 0.935]];
const SLAB = [[0, 0.95], [0.12, 0.98], [0.2, 0.99], [0.25, 0.975], [0.4, 0.972], [0.58, 0.974], [0.7, 0.98], [0.745, 1], [0.86, 0.996], [0.95, 0.982], [1, 0.965]];
const HIPS = [[0, 0.91], [0.09, 0.95], [0.175, 0.972], [0.22, 0.974], [0.275, 0.948], [0.4, 0.936], [0.55, 0.944], [0.67, 0.958], [0.71, 0.97], [0.75, 1], [0.86, 0.99], [0.95, 0.955], [1, 0.91]];
/** Plan of a body with a waist at the doors and hips over the wheels; the tops of the wings are the widest. */
const waist = (d, k = 0.016) => {
  const [w, f, r] = [d[0] / 2, d[1], d[1] + d[2]];
  return [[0, w - 0.004], [f, w], [f + 0.55, w - k * 0.8], [(f + r) / 2, w - k], [r - 0.6, w - k * 0.75], [r, w], [d[3], w - 0.012]];
};

const SEDAN_FRONT = {
  screen: [1.24, 2.03], roof: 0.555, roofY: 1.44, ledge: 0.055, corner: 0.075, arch: 0.036, side: SIDE, crease: 0.785, crease2: 0.22, dome: 0.018, sill: 0.185,
  front: { depth: 0.72, tip: 0.64, p: 2.7, topDepth: 0.09, topTip: 0.7, botDepth: 0.12, botTip: 0.19 },
  head: [[0.56, 0.625], [1.03, 0.655], [1.12, 0.735], [0.56, 0.69]], drl: true, headRound: 0,
  grille: { a: 0.5, y0: 0.44, y1: 0.685, taper: 0.8, bars: 'slats', frame: true }, intake: { a: 0.5, y0: 0.23, y1: 0.33, taper: 1.12 },
  sideIntake: { a0: 0.68, a1: 0.94, y0: 0.27, y1: 0.42 }, plateF: 0.385, bumper: [0.565, 0.52],
};

export const DESIGNS = {
  city_a: {
    top: [[0, 0.86], [0.18, 0.93], [0.6, 1.005], [0.72, 1.04], [1.05, 1.28], [1.35, 1.44], [1.75, 1.495], [2.4, 1.49], [3.02, 1.43], [3.15, 1.39], [3.33, 1.14], [3.39, 1.05], [3.48, 0.99]],
    belt: [[0, 0.81], [0.5, 0.94], [1.4, 0.975], [2.6, 1.04], [3.48, 0.985]], sill: 0.19, side: SIDE, plan: waist([1.62, 0.63, 2.34, 3.48], 0.014), crease: 0.785, crease2: 0.22, dome: 0.012, roof: 0.53, roofY: 1.49, ledge: 0.045, corner: 0.09, arch: 0.036,
    crown: [[0, 0.04], [0.7, 0.06], [1.3, 0.06], [2, 0.03], [3.48, 0.05]],
    front: { depth: 0.6, tip: 0.5, p: 2.3, topDepth: 0.14, topTip: 0.76, botDepth: 0.12, botTip: 0.22 },
    rear: { depth: 0.36, tip: 0.6, p: 2.5, topDepth: 0.1, topTip: 0.92, botDepth: 0.15, botTip: 0.3 },
    screen: [0.75, 1.33], backlight: [3.16, 3.35], windows: [[1.0, 1.92], [2.0, 2.62]], pillar: 'black', spoiler: { n: 3.14, w: 0.46, len: 0.14 },
    doors: [{ n0: 0.99, n1: 1.96, frame: true }, { n0: 1.96, n1: 2.72, frame: true }],
    head: [[0.5, 0.64], [0.74, 0.65], [0.74, 0.86], [0.5, 0.85]], headRound: 0.9, headSign: 3,
    tail: [[0.62, 0.72], [0.8, 0.73], [0.8, 0.93], [0.64, 0.92]], tailRound: 0.55, tailSign: 3,
    grille: { a: 0.36, y0: 0.64, y1: 0.69, taper: 1.05, bars: 'mesh' }, intake: { a: 0.5, y0: 0.27, y1: 0.42, taper: 0.9 },
    plateF: 0.505, plateR: 0.7, bumper: [0.58, 0.58], rim: { kind: 'cover', n: 8, color: 0xc4c7ca, rimR: 0.78 },
    skirt: true, mirror: { n: 0.98, size: [0.17, 0.13, 0.12], color: 'paint' }, flare: { w: 0.03, off: 0.01 },
  },
  hatch_a: {
    top: [[0, 0.8], [0.14, 0.85], [0.5, 0.915], [0.92, 0.975], [1.0, 1.005], [1.4, 1.235], [1.78, 1.41], [2.25, 1.466], [2.9, 1.455], [3.45, 1.4], [3.6, 1.36], [3.85, 1.1], [3.93, 1.01], [4.06, 0.96]],
    belt: [[0, 0.755], [0.35, 0.83], [0.9, 0.9], [1.5, 0.93], [3.2, 1.005], [4.06, 0.955]], sill: 0.19, side: SIDE, plan: waist([1.76, 0.82, 2.55, 4.06]), crease: 0.785, crease2: 0.22, dome: 0.016, roof: 0.54, roofY: 1.46, ledge: 0.05, corner: 0.075, arch: 0.036,
    crown: [[0, 0.03], [0.9, 0.05], [1.7, 0.07], [2.3, 0.035], [3.5, 0.05], [4.06, 0.04]],
    front: { depth: 0.66, tip: 0.6, p: 2.6, topDepth: 0.1, topTip: 0.735, botDepth: 0.12, botTip: 0.2 },
    rear: { depth: 0.36, tip: 0.68, p: 2.7, topDepth: 0.1, topTip: 0.88, botDepth: 0.16, botTip: 0.28 },
    screen: [1.02, 1.77], backlight: [3.61, 3.89], windows: [[1.36, 2.28], [2.36, 3.14], [3.24, 3.5]], pillar: 'black', spoiler: { n: 3.6, w: 0.52, len: 0.2 },
    doors: [{ n0: 1.3, n1: 2.32, frame: true }, { n0: 2.32, n1: 3.2, frame: true }],
    head: [[0.5, 0.665], [0.98, 0.7], [1.06, 0.785], [0.5, 0.735]], headRound: 0, headSign: 1, drl: true,
    tail: [[0.5, 0.79], [1.0, 0.8], [1.0, 0.915], [0.5, 0.9]], tailRound: 0.05, tailSign: 2, tailBar: true,
    grille: { a: 0.47, y0: 0.64, y1: 0.72, taper: 1.0, bars: 'mesh' }, intake: { a: 0.5, y0: 0.26, y1: 0.45, taper: 1.14 }, sideIntake: { a0: 0.7, a1: 0.86, y0: 0.3, y1: 0.5 },
    plateF: 0.52, plateR: 0.68, bumper: [0.6, 0.55], rim: { kind: 'spoke', n: 5, twin: true, wide: 0.6, color: 0xb4b8bc, two: 0x232527, rimR: 0.79 },
    skirt: true, mirror: { n: 1.37, size: [0.19, 0.125, 0.12], color: 'paint' }, flare: { w: 0.024, off: 0.008 },
  },
  sedan_a: {
    ...SEDAN_FRONT, plan: waist([1.81, 0.88, 2.72, 4.68], 0.018),
    top: [[0, 0.77], [0.15, 0.82], [0.6, 0.885], [1.13, 0.94], [1.22, 0.965], [1.65, 1.2], [2.05, 1.38], [2.5, 1.445], [3.0, 1.43], [3.4, 1.35], [3.8, 1.185], [4.1, 1.055], [4.22, 1.025], [4.55, 1.015], [4.68, 0.985]],
    belt: [[0, 0.72], [0.4, 0.8], [1.0, 0.875], [1.7, 0.905], [3.6, 0.975], [4.68, 0.955]],
    crown: [[0, 0.03], [1.1, 0.045], [1.9, 0.07], [2.6, 0.035], [3.6, 0.06], [4.2, 0.03], [4.68, 0.025]],
    rear: { depth: 0.4, tip: 0.7, p: 2.8, topDepth: 0.07, topTip: 0.93, botDepth: 0.16, botTip: 0.28 },
    backlight: [3.42, 4.06], windows: [[1.6, 2.48], [2.56, 3.46]], pillar: 'black', deck: 4.13,
    doors: [{ n0: 1.52, n1: 2.52, frame: true }, { n0: 2.52, n1: 3.5, frame: true }],
    tail: [[0.4, 0.79], [1.04, 0.8], [1.04, 0.905], [0.4, 0.885]], tailRound: 0.05, tailSign: 5, headSign: 2, tailBar: true,
    plateR: 0.66, rim: { kind: 'spoke', n: 5, fork: 0.35, wide: 0.7, color: 0xb9bdc1, two: 0x2a2c2f, rimR: 0.79 },
    skirt: true, mirror: { n: 1.62, size: [0.19, 0.125, 0.12], color: 'paint' }, flare: { w: 0.024, off: 0.008 }, exhaust: [[0.55, 0.27]], chromeLine: true, diffuser: true,
  },
  estate_a: {
    ...SEDAN_FRONT, plan: waist([1.81, 0.88, 2.72, 4.72], 0.018),
    top: [[0, 0.77], [0.15, 0.82], [0.6, 0.885], [1.13, 0.94], [1.22, 0.965], [1.65, 1.2], [2.05, 1.38], [2.5, 1.445], [3.1, 1.45], [3.9, 1.425], [4.23, 1.38], [4.3, 1.35], [4.55, 1.09], [4.61, 1.02], [4.72, 0.97]],
    belt: [[0, 0.72], [0.4, 0.8], [1.0, 0.875], [1.7, 0.905], [3.6, 0.985], [4.72, 0.965]],
    crown: [[0, 0.03], [1.1, 0.045], [1.9, 0.07], [2.6, 0.035], [4.2, 0.04], [4.72, 0.04]],
    rear: { depth: 0.38, tip: 0.72, p: 2.8, topDepth: 0.09, topTip: 0.9, botDepth: 0.16, botTip: 0.28 },
    backlight: [4.31, 4.58], windows: [[1.6, 2.48], [2.56, 3.36], [3.46, 4.16]], pillar: 'black', rails: { n0: 2.05, n1: 4.15, h: 0.03 },
    doors: [{ n0: 1.52, n1: 2.52, frame: true }, { n0: 2.52, n1: 3.41, frame: true }],
    tail: [[0.5, 0.78], [1.04, 0.79], [1.04, 0.9], [0.5, 0.89]], tailRound: 0.05, tailSign: 1, headSign: 1, spoiler: { n: 4.28, w: 0.5, len: 0.18 },
    plateR: 0.66, rim: { kind: 'spoke', n: 7, twin: true, color: 0xa9adb1, two: 0x2a2c2f, rimR: 0.78 },
    skirt: true, mirror: { n: 1.62, size: [0.19, 0.125, 0.12], color: 'paint' }, flare: { w: 0.024, off: 0.008 }, exhaust: [[0.55, 0.27]], chromeLine: true, diffuser: true,
  },
  suv_a: {
    top: [[0, 1.0], [0.16, 1.055], [0.6, 1.1], [1.0, 1.14], [1.1, 1.17], [1.45, 1.4], [1.8, 1.58], [2.2, 1.645], [2.8, 1.655], [3.7, 1.61], [3.95, 1.565], [4.26, 1.27], [4.35, 1.16], [4.52, 1.1]],
    belt: [[0, 0.94], [0.3, 1.02], [0.9, 1.065], [1.5, 1.08], [3.6, 1.15], [4.52, 1.1]], sill: 0.26, side: SLAB, plan: waist([1.87, 0.9, 2.67, 4.52], 0.018), crease: 0.725, crease2: 0.2, dome: 0.022, roof: 0.62, roofY: 1.64, ledge: 0.05, corner: 0.085, arch: 0.05,
    crown: [[0, 0.03], [1, 0.045], [1.7, 0.06], [2.5, 0.03], [3.8, 0.04], [4.52, 0.04]],
    front: { depth: 0.5, tip: 0.7, p: 2.9, topDepth: 0.09, topTip: 0.94, botDepth: 0.18, botTip: 0.3 },
    rear: { depth: 0.36, tip: 0.74, p: 2.9, topDepth: 0.1, topTip: 1.03, botDepth: 0.22, botTip: 0.38 },
    screen: [1.12, 1.78], backlight: [3.96, 4.31], windows: [[1.42, 2.36], [2.45, 3.24], [3.34, 3.84]], pillar: 'black', rails: { n0: 1.95, n1: 3.85, h: 0.045 },
    doors: [{ n0: 1.38, n1: 2.4, frame: true }, { n0: 2.4, n1: 3.29, frame: true }], clad: 0.43, spoiler: { n: 3.94, w: 0.56, len: 0.2 },
    head: [[0.58, 0.845], [1.04, 0.865], [1.06, 0.925], [0.58, 0.915]], headRound: 0, headSign: 5, drl: true,
    tail: [[0.46, 0.92], [1.06, 0.93], [1.06, 1.03], [0.46, 1.02]], tailRound: 0.05, tailSign: 1, tailBar: true,
    grille: { a: 0.55, y0: 0.62, y1: 0.915, taper: 0.88, bars: 'mesh', frame: true }, intake: { a: 0.55, y0: 0.4, y1: 0.5, taper: 1.05, skid: true }, sideIntake: { a0: 0.72, a1: 0.94, y0: 0.56, y1: 0.72 },
    plateF: 0.565, plateR: 0.8, bumper: [0.77, 0.66], bumperBlack: 0.5, rim: { kind: 'spoke', n: 5, wide: 1.0, color: 0xb4b7ba, two: 0x1b1c1e, rimR: 0.76 },
    mirror: { n: 1.46, size: [0.21, 0.16, 0.13], color: 'paint' }, flare: { w: 0.065, off: 0.02, black: true },
  },
  coupe_a: {
    top: [[0, 0.68], [0.15, 0.745], [0.6, 0.84], [1.2, 0.915], [1.34, 0.945], [1.8, 1.155], [2.15, 1.268], [2.5, 1.305], [2.95, 1.275], [3.4, 1.17], [3.85, 1.04], [4.02, 1.005], [4.32, 1.015], [4.42, 0.99]],
    belt: [[0, 0.63], [0.3, 0.74], [0.85, 0.9], [1.4, 0.885], [2.1, 0.875], [2.7, 0.9], [3.35, 0.975], [4.0, 0.975], [4.42, 0.95]], sill: 0.15, side: HIPS, plan: waist([1.85, 0.88, 2.55, 4.42], 0.034), crease: 0.73, crease2: 0.22, dome: 0.022, roof: 0.49, roofY: 1.3, ledge: [[0, 0.03], [1.4, 0.06], [2.6, 0.09], [3.4, 0.18], [4.42, 0.1]], corner: 0.09, arch: 0.034,
    crown: [[0, 0.02], [0.8, -0.018], [1.3, 0.05], [2, 0.08], [2.6, 0.04], [3.6, 0.07], [4.1, 0.025], [4.42, 0.02]],
    front: { depth: 0.8, tip: 0.62, p: 2.5, topDepth: 0.12, topTip: 0.6, botDepth: 0.14, botTip: 0.16 },
    rear: { depth: 0.46, tip: 0.7, p: 2.7, topDepth: 0.05, topTip: 0.945, botDepth: 0.22, botTip: 0.26 },
    screen: [1.36, 2.13], backlight: [3.02, 3.82], windows: [[1.78, 2.95]], pillar: 'paint', deck: 3.96,
    doors: [{ n0: 1.58, n1: 2.83, frame: false }],
    head: [[0.56, 0.575], [1.1, 0.655], [1.18, 0.715], [0.6, 0.63]], headRound: 0, headSign: 4, drl: true,
    tail: [[0.36, 0.84], [1.08, 0.83], [1.08, 0.9], [0.36, 0.905]], tailRound: 0, tailSign: 1, tailBar: true,
    grille: { a: 0.52, y0: 0.27, y1: 0.5, taper: 0.8, bars: 'mesh', frame: true }, intake: { a: 0.62, y0: 0.17, y1: 0.215, taper: 1.1 },
    sideIntake: { a0: 0.68, a1: 0.98, y0: 0.25, y1: 0.46 },
    plateF: 0.24, plateR: 0.6, bumper: [0.53, 0.52], rim: { kind: 'spoke', n: 10, cross: 0.24, color: 0x7a7d81, two: 0x2a2b2d, rimR: 0.8, caliper: 0xa31d1a },
    skirt: true, mirror: { n: 1.78, size: [0.18, 0.11, 0.12], color: 'paint' }, flare: { w: 0.024, off: 0.01 }, exhaust: [[0.52, 0.25], [0.63, 0.25]], diffuser: true, lip: true,
  },
  super_a: {
    top: [[0, 0.5], [0.4, 0.655], [0.95, 0.785], [1.12, 0.835], [1.6, 0.995], [2.0, 1.105], [2.35, 1.14], [2.7, 1.12], [3.15, 1.03], [3.8, 0.94], [4.3, 0.91], [4.52, 0.875]],
    belt: [[0, 0.44], [0.5, 0.67], [1.05, 0.82], [1.7, 0.745], [2.4, 0.765], [3.1, 0.875], [3.75, 0.915], [4.52, 0.84]], sill: 0.12, side: HIPS, crease: 0.71, crease2: 0.22, dome: 0.014, roof: 0.47, roofY: 1.13,
    plan: waist([1.98, 1.06, 2.66, 4.52], 0.05),
    ledge: [[0, 0.03], [1.2, 0.07], [2.2, 0.12], [3.1, 0.3], [4.0, 0.25], [4.52, 0.1]], corner: 0.1, arch: 0.034,
    crown: [[0, 0.03], [0.7, -0.03], [1.15, -0.02], [1.5, 0.09], [2.3, 0.05], [3.2, 0.03], [4.52, 0.01]],
    front: { depth: 0.95, tip: 0.6, p: 2.3, topDepth: 0.1, topTip: 0.44, botDepth: 0.1, botTip: 0.13 },
    rear: { depth: 0.42, tip: 0.8, p: 2.8, topDepth: 0.05, topTip: 0.83, botDepth: 0.3, botTip: 0.27 },
    screen: [1.14, 1.96], engineCover: [2.9, 3.55], windows: [[1.62, 2.66]], pillar: 'black',
    doors: [{ n0: 1.5, n1: 2.62, frame: false }], sideScoop: { n0: 2.78, n1: 2.94, y0: 0.36, y1: 0.72, round: 0.3 }, roofBlack: true,
    head: [[0.86, 0.475], [1.16, 0.535], [1.24, 0.615], [0.9, 0.54]], headRound: 0, headSign: 4, drl: true,
    tail: [[0.52, 0.72], [1.1, 0.715], [1.12, 0.785], [0.52, 0.775]], tailRound: 0, tailSign: 5,
    grille: { a: 0.3, y0: 0.15, y1: 0.26, taper: 0.86, bars: 'mesh' }, intake: null, sideIntake: { a0: 0.44, a1: 1.04, y0: 0.15, y1: 0.37 },
    plateF: 0.325, plateR: 0.5, bumper: [0.4, 0.46], rim: { kind: 'spoke', n: 9, sweep: 1.1, wide: 0.62, color: 0x55585c, two: 0x141516, rimR: 0.81, caliper: 0xd9a21b },
    skirt: true, mirror: { n: 1.6, size: [0.2, 0.09, 0.11], color: 'black' }, flare: { w: 0.025, off: 0.01 }, exhaust: [[0.14, 0.42], [0.05, 0.42]], diffuser: true, rearMesh: true, spoiler: { n: 4.3, w: 0.62, len: 0.16 },
  },
  classic_a: {
    top: [[0, 0.79], [0.25, 0.83], [0.7, 0.875], [1.2, 0.905], [1.55, 0.925], [1.66, 0.93], [2.96, 0.935], [3.45, 0.905], [3.9, 0.825], [4.15, 0.755]],
    belt: [[0, 0.75], [0.28, 0.825], [0.78, 0.87], [1.35, 0.855], [2.1, 0.815], [2.6, 0.83], [3.05, 0.895], [3.35, 0.905], [3.85, 0.83], [4.15, 0.735]], sill: 0.19, plan: waist([1.66, 0.78, 2.4, 4.15], 0.03), crease: 0.72, crease2: 0.2,
    side: [[0, 0.87], [0.1, 0.925], [0.18, 0.952], [0.22, 0.954], [0.28, 0.944], [0.45, 0.952], [0.62, 0.975], [0.7, 0.985], [0.74, 1], [0.84, 0.988], [0.93, 0.92], [1, 0.84]], roof: 0.6, roofY: 1.2, ledge: 0.03, corner: 0.05,
    crown: [[0, 0.03], [0.6, -0.03], [1.2, 0.015], [1.6, 0.05], [3.0, 0.04], [3.35, -0.005], [4.15, 0.05]],
    front: { depth: 0.85, tip: 0.5, p: 2.4, topDepth: 0.22, topTip: 0.68, botDepth: 0.3, botTip: 0.31 },
    rear: { depth: 0.8, tip: 0.46, p: 2.3, topDepth: 0.22, topTip: 0.66, botDepth: 0.35, botTip: 0.35 },
    cavities: [{ from: 1.68, to: 2.94, floor: 0.3, inset: 0.05 }], windows: [], open: true,
    doors: [{ n0: 1.6, n1: 2.52, frame: false }], deck: 3.05,
    head: [[0.52, 0.565], [0.69, 0.565], [0.69, 0.735], [0.52, 0.735]], headRound: 1, headSign: 6, headBulge: 0.045, headRing: true,
    tail: [[0.52, 0.62], [0.62, 0.62], [0.62, 0.75], [0.52, 0.75]], tailRound: 1, tailSign: 3, headChrome: true,
    grille: { a: 0.42, y0: 0.505, y1: 0.665, taper: 1.08, bars: 'slats', chrome: true, round: 0.75 }, intake: null,
    plateF: 0.375, plateR: 0.43, bumper: null, chromeBumpers: [0.47, 0.535], rim: { kind: 'spoke', n: 14, cross: 0.55, color: 0xd3d6d9, rimR: 0.75 },
    mirror: { n: 1.86, size: [0.1, 0.1, 0.05], color: 'chrome', stalk: true }, flare: { w: 0.034, off: 0.016 }, exhaust: [[0.42, 0.27]], chromeLine: true, interior: 0x9a5b36,
  },
  pickup_a: {
    top: [[0, 1.08], [0.16, 1.13], [0.6, 1.165], [1.18, 1.19], [1.28, 1.215], [1.68, 1.49], [1.98, 1.7], [2.35, 1.785], [2.9, 1.795], [3.32, 1.765], [3.4, 1.73], [3.47, 1.25], [3.5, 1.15], [3.6, 1.145], [5.28, 1.145]],
    belt: [[0, 1.02], [0.3, 1.09], [0.9, 1.12], [1.8, 1.115], [3.5, 1.13], [5.28, 1.125]], sill: 0.33, side: SLAB, plan: waist([1.87, 0.9, 3.18, 5.28], 0.02), crease: 0.725, crease2: 0.2, dome: 0.03, roof: 0.62, roofY: 1.78, ledge: 0.045, corner: 0.085, arch: 0.065,
    crown: [[0, 0.03], [1.2, 0.05], [2, 0.05], [2.6, 0.03], [3.4, 0.02], [3.6, 0.005], [5.28, 0.005]],
    front: { depth: 0.42, tip: 0.74, p: 3, topDepth: 0.08, topTip: 1.02, botDepth: 0.2, botTip: 0.4 },
    rear: { depth: 0.2, tip: 0.84, p: 2.4, topDepth: 0.02, topTip: 1.12, botDepth: 0.3, botTip: 0.5 },
    screen: [1.3, 1.96], backlight: [3.4, 3.46], windows: [[1.62, 2.42], [2.5, 3.26]], pillar: 'black',
    cavities: [{ from: 3.6, to: 5.2, floor: 0.74, inset: 0.05 }], bed: true,
    doors: [{ n0: 1.55, n1: 2.46, frame: true }, { n0: 2.46, n1: 3.36, frame: true }], clad: 0.52,
    head: [[0.62, 0.86], [1.0, 0.87], [1.0, 1.0], [0.6, 1.0]], headRound: 0.04, headSign: 1, drl: true,
    tail: [[0.78, 0.72], [0.955, 0.72], [0.955, 1.06], [0.78, 1.06]], tailRound: 0, tailSign: 2,
    grille: { a: 0.57, y0: 0.72, y1: 1.0, taper: 0.94, bars: 'wide', frame: true }, intake: { a: 0.55, y0: 0.5, y1: 0.58, taper: 0.95, skid: true },
    plateF: 0.655, plateR: 0.62, bumper: [0.7, 0.7], bumperBlack: 1, rim: { kind: 'spoke', n: 6, wide: 0.8, color: 0x9a9da0, two: 0x232527, rimR: 0.7 },
    mirror: { n: 1.66, size: [0.2, 0.2, 0.13], color: 'black' }, flare: { w: 0.075, off: 0.035, black: true },
  },
  van_a: {
    top: [[0, 1.1], [0.15, 1.15], [0.45, 1.215], [0.6, 1.27], [1.2, 1.9], [1.42, 2.13], [1.8, 2.24], [2.3, 2.265], [4.6, 2.265], [5.25, 2.24]],
    belt: [[0, 1.05], [0.25, 1.12], [0.6, 1.17], [1.3, 1.185], [5.25, 1.2]], sill: 0.23, side: SLAB, crease: 0.725, crease2: 0.2, dome: 0.016, arch: 0.045, roof: 0.8, roofY: 2.25, ledge: [[0, 0.06], [1.8, 0.05], [2.4, 0.012], [5.25, 0.012]], corner: 0.13, tumble: 1.9,
    crown: [[0, 0.06], [0.8, 0.1], [1.4, 0.08], [2.2, 0.03], [5.25, 0.03]],
    front: { depth: 0.5, tip: 0.72, p: 2.8, topDepth: 0.1, topTip: 1.02, botDepth: 0.14, botTip: 0.26 },
    rear: { depth: 0.1, tip: 0.9, p: 2.2, topDepth: 0.1, topTip: 2.12, botDepth: 0.1, botTip: 0.34 },
    screen: [0.63, 1.38], windows: [[1.02, 1.9]], pillar: 'paint',
    doors: [{ n0: 0.99, n1: 1.98, frame: true }], slide: { n0: 2.02, n1: 3.2 }, rearDoors: true, clad: 0.42,
    head: [[0.64, 0.8], [1.02, 0.83], [1.12, 1.02], [0.64, 0.95]], headRound: 0.05, headSign: 1, drl: true,
    tail: [[0.8, 0.75], [0.945, 0.75], [0.945, 1.35], [0.8, 1.35]], tailRound: 0.1,
    grille: { a: 0.6, y0: 0.7, y1: 0.93, taper: 0.92, bars: 'wide', frame: true }, intake: { a: 0.62, y0: 0.32, y1: 0.45, taper: 1 },
    plateF: 0.555, plateR: 0.62, bumper: [0.66, 0.5], bumperBlack: 0.5, rim: { kind: 'steel', color: 0x9c9fa2, rimR: 0.68 },
    mirror: { n: 1.12, size: [0.2, 0.28, 0.13], color: 'black' }, flare: { w: 0.03, off: 0.01 },
  },
  minibus_a: {
    top: [[0, 1.12], [0.15, 1.17], [0.42, 1.235], [0.56, 1.29], [1.2, 2.05], [1.45, 2.36], [1.9, 2.54], [2.5, 2.61], [5.6, 2.61], [6.3, 2.57]],
    belt: [[0, 1.07], [0.25, 1.14], [0.6, 1.175], [1.3, 1.18], [6.3, 1.18]], sill: 0.24, side: SLAB, crease: 0.725, crease2: 0.2, dome: 0.016, arch: 0.045, roof: 0.82, roofY: 2.58, ledge: [[0, 0.06], [1.8, 0.05], [2.4, 0.03], [6.3, 0.03]], corner: 0.17, tumble: 1.7,
    crown: [[0, 0.05], [0.8, 0.1], [1.4, 0.09], [2.2, 0.05], [6.3, 0.05]],
    front: { depth: 0.5, tip: 0.74, p: 2.8, topDepth: 0.1, topTip: 1.04, botDepth: 0.14, botTip: 0.27 },
    rear: { depth: 0.12, tip: 0.9, p: 2.2, topDepth: 0.12, topTip: 2.42, botDepth: 0.1, botTip: 0.36 },
    screen: [0.6, 1.4], windows: [[1.0, 1.9], [2.02, 3.0], [3.08, 4.06], [4.14, 5.1], [5.18, 6.12]], pillar: 'black', glassTop: 2.12,
    doors: [{ n0: 0.96, n1: 1.96, frame: true }], slide: { n0: 1.98, n1: 3.1 }, rearDoors: true,
    head: [[0.64, 0.84], [1.04, 0.86], [1.1, 0.99], [0.64, 0.95]], headRound: 0.05, drl: true,
    tail: [[0.81, 0.85], [0.95, 0.85], [0.95, 1.12], [0.81, 1.12]], tailRound: 0.6, tailSign: 3, headSign: 2, tail2: [[0.81, 1.18], [0.95, 1.18], [0.95, 1.3], [0.81, 1.3]],
    grille: { a: 0.58, y0: 0.74, y1: 0.95, taper: 0.94, bars: 'slats', frame: true }, intake: { a: 0.66, y0: 0.34, y1: 0.48, taper: 1 },
    plateF: 0.6, plateR: 0.68, bumper: [0.68, 0.52], bumperBlack: 0, rim: { kind: 'cover', n: 6, color: 0xb8bbbe, rimR: 0.7 },
    mirror: { n: 1.06, size: [0.2, 0.3, 0.13], color: 'black' }, flare: { w: 0.03, off: 0.01 },
  },
  bus_a: {
    top: [[0, 1.0], [0.05, 1.14], [0.3, 2.3], [0.4, 2.66], [0.56, 2.88], [0.85, 2.98], [1.4, 3.01], [10.2, 3.01], [10.9, 2.94]],
    belt: [[0, 0.92], [0.4, 0.97], [1.7, 1.0], [10.9, 1.03]], sill: 0.27, side: [[0, 0.955], [0.1, 0.978], [0.2, 0.99], [0.26, 0.98], [0.5, 0.984], [0.72, 0.988], [0.78, 1], [1, 0.993]], crease: 0.76, crease2: 0.23, roof: 1.17, roofY: 2.96, ledge: 0.008, corner: 0.17, tumble: 2.6, arch: 0.07,
    crown: [[0, 0.03], [0.2, 0.04], [0.8, 0.06], [10.9, 0.05]],
    front: { depth: 0.6, tip: 0.84, p: 2.5, topDepth: 0.04, topTip: 0.96, botDepth: 0.12, botTip: 0.31 },
    rear: { depth: 0.26, tip: 1.02, p: 2.4, topDepth: 0.2, topTip: 2.76, botDepth: 0.3, botTip: 0.42 },
    screen: [0.05, 0.41], windows: [[0.62, 1.62], [1.7, 3.3], [3.38, 4.98], [5.06, 6.66], [6.74, 8.34], [8.42, 9.6]], pillar: 'black', glassTop: 2.48,
    doors: [], busDoors: [[0.52, 1.58], [4.9, 6.2]], head: [[0.56, 0.63], [1.0, 0.66], [1.08, 0.78], [0.56, 0.72]], headRound: 0, headSign: 1, drl: true,
    tail: [[0.98, 0.78], [1.14, 0.78], [1.14, 1.42], [0.98, 1.42]], tailRound: 0.05, tailSign: 2, grille: null, intake: { a: 0.6, y0: 0.42, y1: 0.52, taper: 0.95 },
    plateF: 0.6, plateR: 0.62, bumper: [0.56, 0.62], bumperBlack: 0, rim: { kind: 'steel', color: 0xa6a9ac, rimR: 0.62, cap: true },
    mirror: { n: 0.32, size: [0.2, 0.42, 0.14], color: 'black', y: 2.2, out: 0.2 }, flare: { w: 0.05, off: 0.014 }, bus: true, roofBox: [[3.2, 5.4], [7.6, 9.2]],
  },
};

DESIGNS.taxi_a = { ...DESIGNS.sedan_a, livery: 'taxi' };
DESIGNS.police_a = { ...DESIGNS.hatch_a, livery: 'police', rim: { kind: 'steel', color: 0x3a3c3f, rimR: 0.74, cap: true } };
DESIGNS.police_b = { ...DESIGNS.suv_a, livery: 'police', rim: { kind: 'steel', color: 0x3a3c3f, rimR: 0.71, cap: true } };
DESIGNS.ambulance_a = { ...DESIGNS.van_a, livery: 'ambulance' };

/** Clothes of the police that any fitting vehicle can wear: `createVehicleVisual(…, { livery })`. By livery: the types it exists for. */
export const LIVERIES = {
  police: ['moto_a', 'van_a', 'hatch_a', 'suv_a', 'sedan_a', 'estate_a'],
  unmarked: ['sedan_a', 'estate_a', 'suv_a', 'hatch_a'],              // blue lamps behind grille and glass, invisible until they are lit
};

/**
 * The design of a model name: a catalogue id, or `id:livery`.
 * @returns {object|undefined} undefined for the two- and three-wheelers in their everyday clothes
 */
export function designOf(name) {
  const [id, livery] = name.split(':');
  if (!livery) return DESIGNS[id];
  const base = DESIGNS[id] ?? {};
  return livery === 'police' && base.rim ? { ...base, livery, rim: { ...DESIGNS.police_a.rim, rimR: Math.min(base.rim.rimR ?? 0.73, 0.74) } } : { ...base, livery };
}
