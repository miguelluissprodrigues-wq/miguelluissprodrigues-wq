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
const SIDE = [[0, 0.915], [0.09, 0.952], [0.175, 0.975], [0.22, 0.979], [0.265, 0.963], [0.4, 0.959], [0.58, 0.969], [0.7, 0.977], [0.77, 0.98], [0.81, 1], [0.87, 0.994], [0.93, 0.972], [0.97, 0.95], [1, 0.925]];
const SLAB = [[0, 0.95], [0.12, 0.98], [0.35, 0.986], [0.56, 0.988], [0.61, 0.989], [0.65, 1], [0.85, 0.996], [0.95, 0.985], [1, 0.975]];
const HIPS = [[0, 0.905], [0.09, 0.95], [0.175, 0.968], [0.22, 0.97], [0.265, 0.948], [0.4, 0.94], [0.55, 0.955], [0.69, 0.972], [0.73, 1], [0.85, 0.99], [0.95, 0.955], [1, 0.91]];

const SEDAN_FRONT = {
  screen: [1.26, 2.03], roof: 0.56, roofY: 1.44, ledge: 0.045, corner: 0.085, side: SIDE, crease: 0.79, crease2: 0.22, dome: 0.012, sill: 0.2,
  front: { depth: 0.85, tip: 0.56, p: 2.5, topDepth: 0.2, topTip: 0.5, botDepth: 0.16, botTip: 0.24 },
  head: [[0.5, 0.59], [0.97, 0.635], [1.0, 0.71], [0.5, 0.655]], drl: true, headRise: 0.02,
  grille: { a: 0.43, y0: 0.47, y1: 0.655, taper: 0.88, bars: 'slats' }, intake: { a: 0.62, y0: 0.27, y1: 0.37, taper: 0.9 },
  plateF: 0.415, bumper: [0.44, 0.52],
};

export const DESIGNS = {
  city_a: {
    top: [[0, 0.8], [0.2, 0.89], [0.62, 0.985], [0.74, 1.03], [1.05, 1.27], [1.35, 1.44], [1.75, 1.495], [2.4, 1.49], [3.05, 1.43], [3.18, 1.39], [3.35, 1.13], [3.41, 1.03], [3.48, 0.96]],
    belt: [[0, 0.74], [0.6, 0.93], [1.4, 0.96], [2.6, 1.02], [3.48, 0.96]], sill: 0.2, side: SIDE, crease: 0.79, crease2: 0.22, dome: 0.012, roof: 0.53, roofY: 1.49, ledge: 0.035, corner: 0.1,
    crown: [[0, 0.05], [0.7, 0.07], [1.3, 0.06], [2, 0.03], [3.48, 0.05]],
    front: { depth: 0.72, tip: 0.42, p: 2.1, topDepth: 0.2, topTip: 0.6, botDepth: 0.14, botTip: 0.27 },
    rear: { depth: 0.42, tip: 0.55, p: 2.3, topDepth: 0.12, topTip: 0.88, botDepth: 0.15, botTip: 0.32 },
    screen: [0.77, 1.33], backlight: [3.19, 3.37], windows: [[1.0, 1.92], [2.0, 2.62]], pillar: 'black',
    doors: [{ n0: 0.99, n1: 1.96, frame: true }, { n0: 1.96, n1: 2.72, frame: true }],
    head: [[0.44, 0.61], [0.7, 0.62], [0.7, 0.81], [0.44, 0.8]], headRound: 0.95, headSign: 3,
    tail: [[0.58, 0.75], [0.8, 0.76], [0.8, 0.945], [0.62, 0.935]], tailRound: 0.5, tailSign: 3,
    grille: { a: 0.3, y0: 0.56, y1: 0.61, taper: 1.05, bars: 'mesh' }, intake: { a: 0.42, y0: 0.31, y1: 0.42, taper: 0.85 },
    plateF: 0.485, plateR: 0.72, bumper: [0.54, 0.6], rim: { kind: 'cover', n: 8, color: 0xc4c7ca, rimR: 0.74 },
    skirt: true, mirror: { n: 0.98, size: [0.17, 0.13, 0.12], color: 'paint' }, flare: { w: 0.03, off: 0.012 },
  },
  hatch_a: {
    top: [[0, 0.7], [0.3, 0.81], [0.93, 0.95], [1.02, 0.985], [1.4, 1.22], [1.78, 1.405], [2.25, 1.465], [2.9, 1.455], [3.45, 1.395], [3.6, 1.355], [3.86, 1.09], [3.95, 0.99], [4.06, 0.93]],
    belt: [[0, 0.64], [0.8, 0.865], [1.5, 0.9], [3.2, 0.965], [4.06, 0.93]], sill: 0.2, side: SIDE, crease: 0.79, crease2: 0.22, dome: 0.012, roof: 0.545, roofY: 1.46, ledge: 0.04, corner: 0.085,
    crown: [[0, 0.05], [1, 0.08], [1.7, 0.07], [2.3, 0.035], [3.5, 0.05], [4.06, 0.05]],
    front: { depth: 0.75, tip: 0.5, p: 2.3, topDepth: 0.2, topTip: 0.55, botDepth: 0.15, botTip: 0.25 },
    rear: { depth: 0.42, tip: 0.64, p: 2.4, topDepth: 0.14, topTip: 0.84, botDepth: 0.18, botTip: 0.31 },
    screen: [1.04, 1.77], backlight: [3.61, 3.9], windows: [[1.36, 2.28], [2.36, 3.14], [3.24, 3.5]], pillar: 'black', spoiler: { n: 3.6, w: 0.5, len: 0.16 },
    doors: [{ n0: 1.3, n1: 2.32, frame: true }, { n0: 2.32, n1: 3.2, frame: true }],
    head: [[0.45, 0.62], [0.88, 0.635], [0.95, 0.735], [0.56, 0.7]], headRound: 0.25, headSign: 1,
    tail: [[0.56, 0.735], [0.92, 0.75], [0.92, 0.91], [0.68, 0.895]], tailRound: 0.2, tailSign: 2,
    grille: { a: 0.4, y0: 0.575, y1: 0.63, taper: 1.04, bars: 'slats' }, intake: { a: 0.55, y0: 0.28, y1: 0.41, taper: 0.8 },
    plateF: 0.48, plateR: 0.72, bumper: [0.54, 0.58], rim: { kind: 'spoke', n: 7, wide: 0.6, color: 0xb4b8bc },
    skirt: true, mirror: { n: 1.37, size: [0.19, 0.125, 0.12], color: 'paint' }, flare: { w: 0.03, off: 0.01 },
  },
  sedan_a: {
    ...SEDAN_FRONT,
    top: [[0, 0.68], [0.35, 0.8], [1.15, 0.93], [1.24, 0.96], [1.65, 1.2], [2.05, 1.385], [2.5, 1.445], [3.0, 1.43], [3.4, 1.35], [3.75, 1.19], [4.0, 1.04], [4.12, 1.0], [4.5, 0.985], [4.68, 0.94]],
    belt: [[0, 0.62], [0.9, 0.85], [1.7, 0.885], [3.6, 0.945], [4.68, 0.9]],
    crown: [[0, 0.05], [1.2, 0.07], [1.9, 0.07], [2.6, 0.035], [3.6, 0.06], [4.2, 0.04], [4.68, 0.04]],
    rear: { depth: 0.5, tip: 0.66, p: 2.6, topDepth: 0.1, topTip: 0.86, botDepth: 0.18, botTip: 0.31 },
    backlight: [3.42, 3.98], windows: [[1.6, 2.48], [2.56, 3.42]], pillar: 'black', deck: 4.06,
    doors: [{ n0: 1.52, n1: 2.52, frame: true }, { n0: 2.52, n1: 3.5, frame: true }],
    tail: [[0.44, 0.75], [1.0, 0.76], [1.02, 0.885], [0.44, 0.865]], tailRound: 0.1, tailSign: 5, headSign: 2,
    plateR: 0.645, rim: { kind: 'spoke', n: 5, twin: true, color: 0xb9bdc1 },
    skirt: true, mirror: { n: 1.62, size: [0.19, 0.125, 0.12], color: 'paint' }, flare: { w: 0.028, off: 0.009 }, exhaust: [[0.55, 0.3]], chromeLine: true,
  },
  estate_a: {
    ...SEDAN_FRONT,
    top: [[0, 0.68], [0.35, 0.8], [1.15, 0.93], [1.24, 0.96], [1.65, 1.2], [2.05, 1.385], [2.5, 1.445], [3.1, 1.45], [3.9, 1.425], [4.25, 1.38], [4.32, 1.35], [4.54, 1.1], [4.61, 1.0], [4.72, 0.95]],
    belt: [[0, 0.62], [0.9, 0.85], [1.7, 0.885], [3.6, 0.945], [4.72, 0.95]],
    crown: [[0, 0.05], [1.2, 0.07], [1.9, 0.07], [2.6, 0.035], [4.2, 0.04], [4.72, 0.05]],
    rear: { depth: 0.45, tip: 0.68, p: 2.6, topDepth: 0.12, topTip: 0.87, botDepth: 0.18, botTip: 0.31 },
    backlight: [4.33, 4.58], windows: [[1.6, 2.48], [2.56, 3.36], [3.46, 4.16]], pillar: 'black', rails: { n0: 2.05, n1: 4.15, h: 0.03 },
    doors: [{ n0: 1.52, n1: 2.52, frame: true }, { n0: 2.52, n1: 3.41, frame: true }],
    tail: [[0.62, 0.72], [1.0, 0.72], [1.0, 0.905], [0.7, 0.9]], tailRound: 0.12, tailSign: 4, headSign: 1, spoiler: { n: 4.3, w: 0.48, len: 0.12 },
    plateR: 0.72, rim: { kind: 'spoke', n: 5, fork: 0.42, wide: 0.66, color: 0xa9adb1 },
    skirt: true, mirror: { n: 1.62, size: [0.19, 0.125, 0.12], color: 'paint' }, flare: { w: 0.028, off: 0.009 }, exhaust: [[0.55, 0.3]], chromeLine: true,
  },
  suv_a: {
    top: [[0, 0.88], [0.3, 1.01], [1.0, 1.1], [1.1, 1.14], [1.45, 1.38], [1.8, 1.575], [2.2, 1.645], [2.8, 1.655], [3.7, 1.61], [3.95, 1.565], [4.24, 1.27], [4.34, 1.13], [4.52, 1.06]],
    belt: [[0, 0.82], [0.85, 1.02], [1.5, 1.04], [3.6, 1.1], [4.52, 1.05]], sill: 0.27, side: SLAB, crease: 0.63, dome: 0.016, roof: 0.62, roofY: 1.64, ledge: 0.045, corner: 0.095, arch: 0.07,
    crown: [[0, 0.04], [1, 0.06], [1.7, 0.06], [2.5, 0.03], [3.8, 0.04], [4.52, 0.05]],
    front: { depth: 0.6, tip: 0.62, p: 2.7, topDepth: 0.14, topTip: 0.76, botDepth: 0.2, botTip: 0.36 },
    rear: { depth: 0.4, tip: 0.7, p: 2.8, topDepth: 0.12, topTip: 0.98, botDepth: 0.24, botTip: 0.42 },
    screen: [1.12, 1.78], backlight: [3.96, 4.29], windows: [[1.42, 2.36], [2.45, 3.24], [3.34, 3.84]], pillar: 'black', rails: { n0: 1.95, n1: 3.85, h: 0.045 },
    doors: [{ n0: 1.38, n1: 2.4, frame: true }, { n0: 2.4, n1: 3.29, frame: true }], clad: 0.43, spoiler: { n: 3.94, w: 0.55, len: 0.14 },
    head: [[0.52, 0.735], [0.95, 0.755], [0.97, 0.835], [0.5, 0.81]], headRound: 0.05, headSign: 5, drl: true,
    tail: [[0.66, 0.86], [1.0, 0.86], [1.0, 0.955], [0.55, 0.955]], tailRound: 0.05, tailSign: 1,
    grille: { a: 0.46, y0: 0.66, y1: 0.82, taper: 1.0, bars: 'mesh' }, intake: { a: 0.6, y0: 0.4, y1: 0.5, taper: 0.9, skid: true },
    plateF: 0.575, plateR: 0.76, bumper: [0.62, 0.66], bumperBlack: 0.5, rim: { kind: 'spoke', n: 5, wide: 1.0, color: 0xb4b7ba, two: 0x1b1c1e, rimR: 0.72 },
    mirror: { n: 1.46, size: [0.21, 0.16, 0.13], color: 'paint' }, flare: { w: 0.065, off: 0.022, black: true },
  },
  coupe_a: {
    top: [[0, 0.62], [0.35, 0.745], [1.25, 0.9], [1.36, 0.935], [1.8, 1.145], [2.15, 1.265], [2.5, 1.305], [2.95, 1.275], [3.4, 1.165], [3.85, 1.02], [4.0, 0.985], [4.3, 0.985], [4.42, 0.95]],
    belt: [[0, 0.56], [0.5, 0.75], [0.95, 0.88], [1.9, 0.855], [2.7, 0.88], [3.35, 0.945], [4.0, 0.95], [4.42, 0.9]], sill: 0.16, side: HIPS, crease: 0.71, crease2: 0.22, dome: 0.014, roof: 0.5, roofY: 1.3, ledge: [[0, 0.03], [1.4, 0.05], [2.6, 0.08], [3.4, 0.17], [4.42, 0.1]], corner: 0.1,
    crown: [[0, 0.04], [0.8, -0.015], [1.3, 0.05], [2, 0.08], [2.6, 0.04], [3.6, 0.07], [4.1, 0.03], [4.42, 0.03]],
    front: { depth: 0.9, tip: 0.5, p: 2.3, topDepth: 0.18, topTip: 0.47, botDepth: 0.2, botTip: 0.2 },
    rear: { depth: 0.55, tip: 0.64, p: 2.5, topDepth: 0.06, topTip: 0.9, botDepth: 0.25, botTip: 0.3 },
    screen: [1.38, 2.13], backlight: [3.02, 3.8], windows: [[1.78, 2.95]], pillar: 'paint', deck: 3.95,
    doors: [{ n0: 1.58, n1: 2.86, frame: false }],
    head: [[0.5, 0.545], [1.0, 0.63], [1.06, 0.69], [0.56, 0.615]], headRound: 0.1, headSign: 4, drl: true,
    tail: [[0.02, 0.8], [1.02, 0.79], [1.04, 0.865], [0.02, 0.86]], tailRound: 0, tailSign: 1,
    grille: { a: 0.5, y0: 0.3, y1: 0.47, taper: 0.78, bars: 'mesh' }, intake: { a: 0.72, y0: 0.18, y1: 0.235, taper: 0.95 },
    sideIntake: { a0: 0.62, a1: 0.86, y0: 0.31, y1: 0.45 },
    plateF: 0.265, plateR: 0.56, bumper: [0.5, 0.52], rim: { kind: 'spoke', n: 10, cross: 0.24, color: 0x7a7d81, two: 0x2a2b2d, rimR: 0.75, caliper: 0xa31d1a },
    skirt: true, mirror: { n: 1.78, size: [0.18, 0.11, 0.12], color: 'paint' }, flare: { w: 0.03, off: 0.012 }, exhaust: [[0.5, 0.27], [0.6, 0.27]], diffuser: true,
  },
  super_a: {
    top: [[0, 0.5], [0.4, 0.655], [0.95, 0.785], [1.12, 0.835], [1.6, 0.995], [2.0, 1.105], [2.35, 1.14], [2.7, 1.12], [3.15, 1.03], [3.8, 0.94], [4.3, 0.91], [4.52, 0.875]],
    belt: [[0, 0.44], [0.5, 0.67], [1.05, 0.82], [1.7, 0.745], [2.4, 0.765], [3.1, 0.875], [3.75, 0.915], [4.52, 0.84]], sill: 0.12, side: HIPS, crease: 0.71, crease2: 0.22, dome: 0.014, roof: 0.47, roofY: 1.13,
    ledge: [[0, 0.03], [1.2, 0.07], [2.2, 0.12], [3.1, 0.3], [4.0, 0.25], [4.52, 0.1]], corner: 0.11, arch: 0.045,
    crown: [[0, 0.03], [0.7, -0.03], [1.15, -0.02], [1.5, 0.09], [2.3, 0.05], [3.2, 0.03], [4.52, 0.01]],
    front: { depth: 1.0, tip: 0.45, p: 2.0, topDepth: 0.12, topTip: 0.36, botDepth: 0.1, botTip: 0.13 },
    rear: { depth: 0.5, tip: 0.74, p: 2.6, topDepth: 0.05, topTip: 0.82, botDepth: 0.35, botTip: 0.3 },
    screen: [1.14, 1.96], engineCover: [2.9, 3.55], windows: [[1.62, 2.66]], pillar: 'black',
    doors: [{ n0: 1.5, n1: 2.62, frame: false }], sideScoop: { n0: 2.78, n1: 2.94, y0: 0.36, y1: 0.72, round: 0.3 }, roofBlack: true,
    head: [[0.7, 0.42], [0.98, 0.47], [1.02, 0.585], [0.84, 0.565]], headRound: 0.45, headSign: 1, drl: true,
    tail: [[0.86, 0.5], [1.02, 0.5], [1.03, 0.79], [0.92, 0.79]], tailRound: 0.35, tailSign: 4,
    grille: { a: 0.24, y0: 0.2, y1: 0.28, taper: 0.8, bars: 'mesh' }, intake: null, sideIntake: { a0: 0.36, a1: 0.92, y0: 0.18, y1: 0.36 },
    plateF: 0.335, plateR: 0.5, bumper: [0.42, 0.46], rim: { kind: 'spoke', n: 9, sweep: 1.1, wide: 0.62, color: 0x55585c, two: 0x141516, rimR: 0.78, caliper: 0xd9a21b },
    skirt: true, mirror: { n: 1.6, size: [0.2, 0.09, 0.11], color: 'black' }, flare: { w: 0.025, off: 0.01 }, exhaust: [[0.14, 0.42], [0.05, 0.42]], diffuser: true, rearMesh: true, spoiler: { n: 4.3, w: 0.62, len: 0.16 },
  },
  classic_a: {
    top: [[0, 0.8], [0.25, 0.83], [1.1, 0.885], [1.55, 0.92], [1.66, 0.925], [2.96, 0.92], [3.5, 0.875], [4.0, 0.79], [4.15, 0.74]],
    belt: [[0, 0.76], [0.3, 0.82], [0.78, 0.85], [1.6, 0.865], [2.3, 0.83], [2.9, 0.865], [3.3, 0.875], [3.9, 0.79], [4.15, 0.72]], sill: 0.2,
    side: [[0, 0.86], [0.12, 0.91], [0.35, 0.97], [0.55, 1], [0.72, 0.99], [0.86, 0.95], [0.94, 0.9], [1, 0.84]], roof: 0.6, roofY: 1.2, ledge: 0.03, corner: 0.05,
    crown: [[0, 0.03], [0.6, -0.02], [1.2, 0.02], [1.6, 0.05], [3.0, 0.05], [4.15, 0.05]],
    front: { depth: 0.8, tip: 0.5, p: 2.4, topDepth: 0.2, topTip: 0.69, botDepth: 0.3, botTip: 0.34 },
    rear: { depth: 0.85, tip: 0.45, p: 2.2, topDepth: 0.35, topTip: 0.6, botDepth: 0.35, botTip: 0.38 },
    cavities: [{ from: 1.68, to: 2.94, floor: 0.3, inset: 0.05 }], windows: [], open: true,
    doors: [{ n0: 1.6, n1: 2.52, frame: false }], deck: 3.05,
    head: [[0.52, 0.565], [0.69, 0.565], [0.69, 0.735], [0.52, 0.735]], headRound: 1, headSign: 6, headBulge: 0.045, headRing: true,
    tail: [[0.52, 0.62], [0.62, 0.62], [0.62, 0.75], [0.52, 0.75]], tailRound: 1, tailSign: 3, headChrome: true,
    grille: { a: 0.4, y0: 0.53, y1: 0.66, taper: 1.1, bars: 'slats', chrome: true, round: 0.7 }, intake: null,
    plateF: 0.375, plateR: 0.43, bumper: null, chromeBumpers: [0.485, 0.545], rim: { kind: 'steel', color: 0xc9ccd0, cap: true, rimR: 0.66 },
    mirror: { n: 1.86, size: [0.1, 0.1, 0.05], color: 'chrome', stalk: true }, flare: { w: 0.02, off: 0.012 }, exhaust: [[0.42, 0.27]], chromeLine: true, interior: 0x9a5b36,
  },
  pickup_a: {
    top: [[0, 0.99], [0.3, 1.08], [1.18, 1.14], [1.28, 1.18], [1.68, 1.49], [1.98, 1.7], [2.35, 1.785], [2.9, 1.795], [3.32, 1.765], [3.4, 1.73], [3.47, 1.25], [3.5, 1.15], [3.6, 1.145], [5.28, 1.145]],
    belt: [[0, 0.93], [0.9, 1.07], [1.8, 1.08], [3.5, 1.11], [5.28, 1.12]], sill: 0.33, side: SLAB, crease: 0.63, dome: 0.016, roof: 0.62, roofY: 1.78, ledge: 0.045, corner: 0.09, arch: 0.085,
    crown: [[0, 0.03], [1.2, 0.05], [2, 0.05], [2.6, 0.03], [3.4, 0.02], [3.6, 0.005], [5.28, 0.005]],
    front: { depth: 0.5, tip: 0.68, p: 2.8, topDepth: 0.1, topTip: 0.9, botDepth: 0.25, botTip: 0.46 },
    rear: { depth: 0.2, tip: 0.84, p: 2.4, topDepth: 0.02, topTip: 1.12, botDepth: 0.3, botTip: 0.5 },
    screen: [1.3, 1.96], backlight: [3.4, 3.46], windows: [[1.62, 2.42], [2.5, 3.26]], pillar: 'black',
    cavities: [{ from: 3.6, to: 5.2, floor: 0.74, inset: 0.05 }], bed: true,
    doors: [{ n0: 1.55, n1: 2.46, frame: true }, { n0: 2.46, n1: 3.36, frame: true }], clad: 0.52,
    head: [[0.56, 0.74], [0.86, 0.75], [0.88, 0.93], [0.54, 0.93]], headRound: 0.05, headSign: 7,
    tail: [[0.78, 0.72], [0.955, 0.72], [0.955, 1.06], [0.78, 1.06]], tailRound: 0, tailSign: 2,
    grille: { a: 0.5, y0: 0.71, y1: 0.92, taper: 1, bars: 'wide' }, intake: { a: 0.5, y0: 0.5, y1: 0.55, taper: 0.9, skid: true },
    plateF: 0.625, plateR: 0.62, bumper: [0.68, 0.7], bumperBlack: 1, rim: { kind: 'spoke', n: 6, wide: 0.8, color: 0x9a9da0, rimR: 0.66 },
    mirror: { n: 1.66, size: [0.2, 0.2, 0.13], color: 'black' }, flare: { w: 0.075, off: 0.035, black: true },
  },
  van_a: {
    top: [[0, 1.02], [0.45, 1.17], [0.6, 1.24], [1.2, 1.9], [1.42, 2.13], [1.8, 2.24], [2.3, 2.265], [4.6, 2.265], [5.25, 2.24]],
    belt: [[0, 0.98], [0.6, 1.13], [1.3, 1.16], [5.25, 1.2]], sill: 0.24, side: SLAB, crease: 0.63, dome: 0.016, roof: 0.8, roofY: 2.25, ledge: [[0, 0.06], [1.8, 0.05], [2.4, 0.012], [5.25, 0.012]], corner: 0.13, tumble: 1.9,
    crown: [[0, 0.06], [0.8, 0.1], [1.4, 0.08], [2.2, 0.03], [5.25, 0.03]],
    front: { depth: 0.55, tip: 0.6, p: 2.5, topDepth: 0.16, topTip: 0.84, botDepth: 0.15, botTip: 0.3 },
    rear: { depth: 0.1, tip: 0.9, p: 2.2, topDepth: 0.1, topTip: 2.12, botDepth: 0.1, botTip: 0.34 },
    screen: [0.63, 1.38], windows: [[1.02, 1.9]], pillar: 'paint',
    doors: [{ n0: 0.99, n1: 1.98, frame: true }], slide: { n0: 2.02, n1: 3.2 }, rearDoors: true, clad: 0.42,
    head: [[0.58, 0.72], [0.86, 0.74], [0.98, 1.02], [0.66, 0.98]], headRound: 0.2, headSign: 7,
    tail: [[0.8, 0.75], [0.945, 0.75], [0.945, 1.35], [0.8, 1.35]], tailRound: 0.1,
    grille: { a: 0.5, y0: 0.7, y1: 0.86, taper: 1.05, bars: 'wide' }, intake: { a: 0.6, y0: 0.36, y1: 0.46, taper: 0.9 },
    plateF: 0.55, plateR: 0.62, bumper: [0.64, 0.5], bumperBlack: 1, rim: { kind: 'steel', color: 0x9c9fa2, rimR: 0.62 },
    mirror: { n: 1.12, size: [0.2, 0.28, 0.13], color: 'black' }, flare: { w: 0.03, off: 0.01 },
  },
  minibus_a: {
    top: [[0, 1.05], [0.42, 1.2], [0.56, 1.27], [1.2, 2.05], [1.45, 2.36], [1.9, 2.54], [2.5, 2.61], [5.6, 2.61], [6.3, 2.57]],
    belt: [[0, 1.0], [0.6, 1.15], [1.3, 1.17], [6.3, 1.18]], sill: 0.25, side: SLAB, crease: 0.63, dome: 0.016, roof: 0.82, roofY: 2.58, ledge: [[0, 0.06], [1.8, 0.05], [2.4, 0.03], [6.3, 0.03]], corner: 0.17, tumble: 1.7,
    crown: [[0, 0.05], [0.8, 0.1], [1.4, 0.09], [2.2, 0.05], [6.3, 0.05]],
    front: { depth: 0.55, tip: 0.66, p: 2.6, topDepth: 0.16, topTip: 0.86, botDepth: 0.15, botTip: 0.31 },
    rear: { depth: 0.12, tip: 0.9, p: 2.2, topDepth: 0.12, topTip: 2.42, botDepth: 0.1, botTip: 0.36 },
    screen: [0.6, 1.4], windows: [[1.0, 1.9], [2.02, 3.0], [3.08, 4.06], [4.14, 5.1], [5.18, 6.12]], pillar: 'black', glassTop: 2.12,
    doors: [{ n0: 0.96, n1: 1.96, frame: true }], slide: { n0: 1.98, n1: 3.1 }, rearDoors: true,
    head: [[0.5, 0.75], [0.92, 0.76], [0.98, 0.92], [0.5, 0.88]], headRound: 0.1,
    tail: [[0.81, 0.85], [0.95, 0.85], [0.95, 1.12], [0.81, 1.12]], tailRound: 0.6, tailSign: 3, headSign: 2, tail2: [[0.81, 1.18], [0.95, 1.18], [0.95, 1.3], [0.81, 1.3]],
    grille: { a: 0.42, y0: 0.76, y1: 0.86, taper: 1.05, bars: 'slats' }, intake: { a: 0.66, y0: 0.37, y1: 0.5, taper: 0.9 },
    plateF: 0.6, plateR: 0.68, bumper: [0.68, 0.52], bumperBlack: 0, rim: { kind: 'cover', n: 6, color: 0xb8bbbe, rimR: 0.64 },
    mirror: { n: 1.06, size: [0.2, 0.3, 0.13], color: 'black' }, flare: { w: 0.03, off: 0.01 },
  },
  bus_a: {
    top: [[0, 1.05], [0.03, 1.2], [0.14, 2.4], [0.2, 2.72], [0.34, 2.92], [0.6, 2.99], [1.2, 3.01], [10.2, 3.01], [10.9, 2.96]],
    belt: [[0, 0.98], [0.3, 1.02], [10.9, 1.02]], sill: 0.3, side: [[0, 0.975], [0.15, 0.99], [0.5, 1], [1, 0.995]], roof: 1.17, roofY: 2.96, ledge: 0.008, corner: 0.17, tumble: 2.6, arch: 0.07,
    crown: [[0, 0.03], [0.2, 0.04], [0.8, 0.06], [10.9, 0.05]],
    front: { depth: 0.42, tip: 0.86, p: 2.1, topDepth: 0.02, topTip: 1.02, botDepth: 0.08, botTip: 0.36 },
    rear: { depth: 0.2, tip: 1.06, p: 2.2, topDepth: 0.16, topTip: 2.8, botDepth: 0.3, botTip: 0.45 },
    screen: [0.03, 0.2], windows: [[0.5, 1.62], [1.7, 3.3], [3.38, 4.98], [5.06, 6.66], [6.74, 8.34], [8.42, 9.6]], pillar: 'black', glassTop: 2.48,
    doors: [], busDoors: [[0.52, 1.58], [4.9, 6.2]], head: [[0.62, 0.62], [0.94, 0.62], [0.96, 0.78], [0.6, 0.78]], headRound: 0.35, headSign: 2,
    tail: [[0.98, 0.8], [1.18, 0.8], [1.18, 1.35], [0.98, 1.35]], tailRound: 0.15, tailSign: 5, grille: null, intake: { a: 0.6, y0: 0.42, y1: 0.52, taper: 0.95 },
    plateF: 0.6, plateR: 0.62, bumper: [0.56, 0.62], bumperBlack: 0, rim: { kind: 'steel', color: 0xa6a9ac, rimR: 0.56, cap: true },
    mirror: { n: 0.32, size: [0.2, 0.42, 0.14], color: 'black', y: 2.2, out: 0.2 }, flare: { w: 0.03, off: 0.008 }, bus: true, roofBox: [[3.2, 5.4], [7.6, 9.2]],
  },
};

DESIGNS.taxi_a = { ...DESIGNS.sedan_a, livery: 'taxi' };
DESIGNS.police_a = { ...DESIGNS.hatch_a, livery: 'police', rim: { kind: 'steel', color: 0x3a3c3f, rimR: 0.68, cap: true } };
DESIGNS.police_b = { ...DESIGNS.suv_a, livery: 'police', rim: { kind: 'steel', color: 0x3a3c3f, rimR: 0.64, cap: true } };
DESIGNS.ambulance_a = { ...DESIGNS.van_a, livery: 'ambulance' };
