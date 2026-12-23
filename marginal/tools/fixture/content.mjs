/**
 * The hand-made fixture world of docs/DATA_FORMAT.md section 15 as plain tables: world
 * metres, degrees, class names. `generate.mjs` turns them into files. Tests import these
 * tables to compare decoded data with what was authored. Notes marked "reading" are
 * decisions taken where section 15 is ambiguous; docs/systems/world.md lists them.
 */

export const BOUNDS = { xMin: -400, xMax: 600, zMin: -600, zMax: 400 };

export const CONSTANTS = {
  surfMargin: 8, kerbHeight: 0.12, deckAbutment: 5, pierHeight: 1.2, zonePointRadius: 800, farMinArea: 20,
  railGauge: 1.668,
};

// ---- 15.2 terrain -------------------------------------------------------------------------

export const shoreZ = (x) => 252.5 + 30 * Math.sin((2 * Math.PI * (x + 400)) / 1000);
export const isLand = (x, z) => z < -107.5 || (x < 92.5 && z < shoreZ(x));
const hill = (x, z) => 30 * Math.exp(-((x + 280) ** 2 + (z + 480) ** 2) / (2 * 130 ** 2));

function embankment(x, z) {
  const dx = Math.abs(x - 300);
  const dz = Math.abs(z + 250);
  const rx = dx <= 10 ? 0 : dx < 15 ? (dx - 10) / 5 : dx <= 20 ? 1 : dx < 110 ? 1 - (dx - 20) / 90 : 0;
  const rz = dz <= 7.5 ? 1 : dz < 22.5 ? 1 - (dz - 7.5) / 15 : 0;
  return 7 * rx * rz;
}

export function terrainHeight(x, z) {
  if (isLand(x, z)) return Math.max(0.4, 0.5 + 0.024 * (250 - z)) + hill(x, z) + embankment(x, z);
  const d = Math.min(z + 107.5, Math.max(x - 92.5, z - shoreZ(x)));
  return -Math.min(15, 0.4 + 0.04 * d);
}

export function coverName(x, z) {
  if (!isLand(x, z)) return 'sea';
  if (x < 92.5 && z > 0 && z >= shoreZ(x) - 30) return 'sand';
  if (hill(x, z) >= 12) return 'forest';
  if (hill(x, z) >= 4) return 'scrub';
  return z < -300 ? 'meadow' : 'ground';
}

/** Backdrop height at a cell centre; null = sea. */
export function backdropHeight(x, z) {
  const inside = x > BOUNDS.xMin && x < BOUNDS.xMax && z > BOUNDS.zMin && z < BOUNDS.zMax;
  if (inside) return isLand(x, z) ? terrainHeight(x, z) : null;   // reading: sea stays -5 m as section 6 demands
  if (z >= -107.5) return null;
  return 20 + 150 * Math.max(0, Math.sin(x / 900)) * Math.min(1, (-107.5 - z) / 1500);
}

// ---- 15.3 roads ---------------------------------------------------------------------------

export const NODES = [                              // x, z, flags
  [300, -600, 'worldEdge'], [40, -400], [300, -400], [-230, -380], [440, -290], [-400, -250, 'worldEdge'],
  [-160, -250, 'signal'], [40, -250], [285, -250], [315, -250], [440, -250], [600, -250, 'worldEdge'],
  [300, -130], [-160, -20], [40, -20], [-160, 148, 'ring'], [-400, 160, 'worldEdge'], [-172, 160, 'ring'],
  [-148, 160, 'ring'], [40, 160], [-160, 172, 'ring'], [-160, 205], [40, 215],
];

export const NAMES = [
  '', 'Avenida da Costa', 'Rotunda da Vila', 'Rua do Monte', 'Caminho do Monte', 'Estrada Alta', 'Rua do Cais',
  'Rua Nova', 'Rua da Ribeira', 'Travessa do Mar', 'Alto',
];

export const RING = { x: -160, z: 160, r: 12 };
const arc = (fromDeg) => [22.5, 45, 67.5].map((d) => {        // degrees anticlockwise from east, seen from above
  const a = ((fromDeg + d) * Math.PI) / 180;
  return [RING.x + RING.r * Math.cos(a), RING.z - RING.r * Math.sin(a)];
});

const edge = (a, b, name, cls, lanes, speed, width, ctlF, ctlR, flags = [], more = {}) => ({
  a, b, name, cls, lanesF: lanes[0], lanesB: lanes[1], speed, width, ctlF, ctlR, flags, via: [], level: 0, y: null, ...more,
});
const ringEdge = (a, b, deg) => edge(a, b, 2, 'secondary', [1, 0], 30, 6, 'free', 'noEntry', ['roundabout', 'oneway'], { via: arc(deg) });

export const EDGES = [
  edge(16, 17, 1, 'secondary', [1, 1], 50, 7, 'roundabout', 'end', ['worldEdge']),
  edge(18, 19, 1, 'secondary', [1, 1], 50, 7, 'free', 'roundabout'),
  ringEdge(18, 15, 0), ringEdge(15, 17, 90), ringEdge(17, 20, 180), ringEdge(20, 18, 270),
  edge(15, 13, 3, 'tertiary', [1, 1], 50, 6.4, 'free', 'roundabout'),
  edge(13, 6, 3, 'tertiary', [1, 1], 50, 6.4, 'signal', 'free'),
  edge(6, 3, 4, 'residential', [1, 1], 30, 4.5, 'end', 'signal', ['unpaved', 'deadEnd', 'narrow'], { via: [[-170, -300], [-195, -345]] }),
  edge(5, 6, 5, 'primary', [2, 1], 50, 10.5, 'signal', 'end', ['worldEdge']),
  edge(6, 7, 5, 'primary', [1, 1], 50, 7, 'free', 'signal'),
  edge(7, 8, 5, 'primary', [1, 1], 50, 7, 'free', 'free'),
  edge(8, 9, 5, 'primary', [1, 1], 50, 7, 'free', 'free', ['bridge'], { level: 1, y: [19.5, 19.5] }),
  edge(9, 10, 5, 'primary', [1, 1], 50, 7, 'free', 'free'),
  edge(10, 11, 5, 'primary', [1, 1], 50, 7, 'end', 'free', ['worldEdge']),
  edge(19, 14, 6, 'residential', [1, 1], 40, 6, 'free', 'giveWay'),
  edge(14, 7, 6, 'residential', [1, 1], 40, 6, 'stop', 'free'),
  edge(7, 1, 6, 'residential', [1, 1], 40, 6, 'free', 'stop'),
  edge(1, 2, 7, 'residential', [1, 1], 40, 6, 'yieldRight', 'free'),
  edge(12, 2, 8, 'residential', [1, 1], 40, 6, 'yieldRight', 'end', ['deadEnd']),
  edge(2, 0, 8, 'residential', [1, 1], 40, 6, 'end', 'yieldRight', ['worldEdge']),
  edge(14, 13, 9, 'residential', [1, 0], 30, 4, 'stop', 'noEntry', ['oneway']),
  edge(20, 21, 0, 'parkingAisle', [1, 1], 20, 5, 'end', 'roundabout', ['deadEnd']),
  edge(19, 22, 0, 'service', [1, 1], 20, 4, 'end', 'giveWay', ['deadEnd', 'private']),
  edge(10, 4, 0, 'service', [1, 1], 20, 4, 'end', 'stop', ['deadEnd']),
];

export const TURNS = [18, 16];
/**
 * A record, and the signal stop line of an approach, lies `setback` metres before the junction
 * area: half the width of the widest road at the node + 2 m back from the node. The painted line
 * runs from there towards the node.
 */
export const CONTROL_SETBACK = 2;
export const CONTROLS = [                           // de, s, kind
  [0, 222.5, 'giveWay'], [3, 5.5, 'giveWay'], [13, 5.2, 'giveWay'], [31, 5.5, 'giveWay'], [32, 224.5, 'stop'], [35, 5.5, 'stop'],
  [42, 194.8, 'stop'], [45, 5, 'giveWay'], [47, 5.5, 'giveWay'], [49, 5.5, 'stop'],
];
export const SIGNALS = [
  { kind: 'junction', ref: 6, de: [14, 17, 18, 21], group: [1, 1, 0, 0] },
  { kind: 'crossing', ref: 1, de: [2, 3], group: [0, 0] },
];
export const CROSSINGS = [[1, 48, ['marked']], [1, 148, ['marked', 'signal']]];
export const BUS_STOPS = [[1, 110, ['shelter']], [10, 100, ['left']]];
export const TRACKS = [{ line: [[480, -600], [480, -450], [480, -300]], y: [20.9, 17.3, 13.7] }];
export const STATIONS = [{ track: 0, s: 260, name: 10 }];

// ---- 15.4 tile content --------------------------------------------------------------------

/** `strip` = edge ids drawn as ribbons of their width; `rect` = x0, x1, z0, z1. */
export const SURFACES = {
  rock: { rect: [[92.5, 600, -115, -107.5]] },
  lawn: { disc: [[-160, 160, 9, 16]], rect: [[-50, 20, 60, 130]] },
  garden: { rect: [[-222, -196, -336, -308], [-266, -244, -378, -356]] },
  dirt: { strip: [8] },
  gravel: { line: [[[[-50, 95], [20, 95]], 2]] },
  pitch: { rect: [[120, 150, -200, -184]] },
  water: { disc: [[-15, 110, 5, 12]] },
  pool: { rect: [[-215, -207, -316, -312]] },
  concrete: { rect: [[10, 90, 195, 250], [473, 477, -380, -300]] },
  ballast: { rect: [[477.5, 482.5, -600, -300]] },
  plaza: { rect: [[-120, -70, 195, 235], [430, 464, -340, -288]] },
  parking: { rect: [[-190, -130, 195, 235]] },
  // Not the bridge edge 12: under a deck only the lower way paints.
  asphalt: { strip: [0, 1, 6, 7, 9, 10, 11, 13, 14, 15, 16, 17, 18, 19, 20, 22, 23, 24] },
  cobble: { strip: [21] },
};
/** Beach: between shoreZ − 30 and shoreZ, sampled every 10 m. */
export const BEACH = { x0: -400, x1: 90, step: 10, depth: 30 };
export const RING_SURFACE = { outer: 15, inner: 9, n: 24 };

export const KERBS = [
  { width: 2, line: [[-136, 156.5], [20, 156.5]] },
  { width: 1.5, line: [[20, 163.5], [-136, 163.5]] },
  { width: 2, line: [[-156.8, -240], [-156.8, -26]] },
  { width: 2, line: [[-156.8, -14], [-156.8, 130]] },
  { width: 1.2, line: [[-163.2, 130], [-163.2, -240]] },
  { width: 2, line: [[-148, -253.5], [-110, -253.5]] },
  { width: 2, line: [[-166, 213], [-166, 217], [-154, 217], [-154, 213], [-166, 213]] },
];

const box = (x0, x1, z0, z1, more = {}) => ({ rect: [x0, x1, z0, z1], flags: [], ...more });
const mass = (kind, floors, roof, palette, style, parts, more = {}) => ({ kind, floors, roof, palette, style, parts, ...more });

export const MASSES = [
  mass('villa', 2, 'hip', 'white', 'villa', [box(-260, -250, -372, -362)]),
  mass('villa', 2, 'hip', 'cream', 'villa', [box(-215, -203, -330, -320), box(-203, -200, -328, -324.5, { flags: ['annex'] })]),
  mass('apartments', 5, 'parapet', 'salmon', 'balconies', [
    box(-146, -134, -280, -268), box(-134, -122, -280, -268),
    box(-146, -134, -268, -256, { flags: ['shop'] }), box(-134, -122, -268, -256, { flags: ['shop'] }),
  ]),
  mass('civic', 2, 'hip', 'stone', 'stone', [box(-200, -180, -240, -220, { hole: [-194, -186, -234, -226], flags: ['landmark'], ref: 'hospital' })]),
  mass('terrace', 2, 'gable', 'yellow', 'traditional', [-118, -110, -102, -94].map((z) => box(-154, -144, z, z + 8))),
  mass('house', 2, 'hip', 'white', 'plain', [box(150, 160, -416, -408)]),
  mass('house', 2, 'hip', 'pink', 'plain', [box(180, 190, -416, -408)]),
  mass('station', 1, 'hip', 'cream', 'traditional', [box(464, 472, -340, -316, { flags: ['landmark'], ref: 'station' })]),
  mass('industrial', 1, 'shed', 'metal', 'industrial', [box(380, 410, -330, -312)]),
  mass('canopy', 0, 'flat', 'concrete', 'blank', [box(446, 452, -320, -308)], { height: 3.5 }),
  mass('townhouse', 3, 'hip', 'azulejo', 'azulejo', [0, 1, 2, 3, 4, 5].map((k) => box(-130 + 8 * k, -122 + 8 * k, 144, 154, { flags: k === 2 || k === 3 ? ['shop'] : [] }))),
  mass('kiosk', 1, 'flat', 'white', 'plain', [box(-100, -96, 205, 211, { flags: ['venue'], ref: 'venue.kiosk' })]),
];

export const DECKS = [
  { kind: 'road', line: [[280, -250], [320, -250]], y: 19.5, width: 9, ends: ['abutment', 'abutment'], edge: 12 },
  { kind: 'pier', line: [[-40, 221], [-40, 320]], y: 1.2, width: 2.5, ends: ['abutment', 'free'], edge: -1 },
  { kind: 'foot', line: [[-60, 140], [-60, 180]], y: 6.2, width: 3, ends: ['stairs', 'stairs'], edge: -1 },
];

const mark = (type, e, s0, s1, o0, o1 = o0, dir = 0) => ({ type, edge: e, s0, s1, o0, o1, dir });
export const MARKS = [
  mark('centreDashed', 0, 0, 213, 0),
  mark('centreDashed', 1, 15, 43, 0), mark('centreDashed', 1, 53, 143, 0), mark('centreDashed', 1, 153, 173, 0),
  mark('centreDashed', 9, 0, 200, -1.7), mark('doubleSolid', 9, 200, 225, -1.7), mark('laneDashed', 9, 0, 225, 1.8),
  mark('edgeLine', 9, 0, 225, -5.1), mark('edgeLine', 9, 0, 225, 5.1),
  mark('centreSolid', 11, 150, 245, 0), mark('centreSolid', 12, 0, 30, 0), mark('centreSolid', 13, 0, 95, 0),
  mark('stopLine', 9, 232.7, 233.2, -1.7, 5.2, 0), mark('stopLine', 10, 6.8, 7.3, -3.5, 0, 1),
  mark('stopLine', 7, 222.7, 223.2, 0, 3.2, 0), mark('stopLine', 8, 6.8, 7.3, -2.2, 0, 1),
  mark('stopLine', 16, 224.5, 225, 0, 3, 0), mark('stopLine', 17, 5, 5.5, -3, 0, 1),
  mark('stopLine', 21, 194.8, 195.3, -2, 2, 0), mark('stopLine', 24, 5, 5.5, -2, 0, 1),
  mark('giveWayLine', 0, 222.5, 223.1, 0, 3.5, 0), mark('giveWayLine', 1, 4.9, 5.5, -3.5, 0, 1),
  mark('giveWayLine', 6, 4.6, 5.2, -3.2, 0, 1), mark('giveWayLine', 22, 4.4, 5, -2.5, 0, 1),
  mark('giveWayLine', 15, 4.9, 5.5, -3, 0, 1), mark('giveWayLine', 23, 4.9, 5.5, -2, 0, 1),
  mark('zebra', 1, 46, 50, -3.5, 3.5), mark('zebra', 1, 146, 150, -3.5, 3.5),
  mark('busBox', 1, 104, 116, 0.5, 3.5),
  mark('arrowStraight', 9, 210, 210, 0), mark('arrowStraightRight', 9, 210, 210, 3.5),
  mark('arrowStraightLeft', 10, 25, 25, -1.7, -1.7, 1),
  mark('arrowLeft', 7, 200, 200, 1.6), mark('arrowRight', 8, 30, 30, -1.1, -1.1, 1),
];

const prop = (type, x, z, heading, more = {}) => ({ type, x, z, heading, ...more });
/**
 * On the avenue the posts stand on the kerb side of the north pavement and on the far side of the
 * south one, 0.6 m or more from the walking lines (z = 155.1 and 164.1), and off the two crossings.
 */
export const PROPS = [
  prop('lamp', -130, 155.9, 180), prop('lamp', -70, 155.9, 180), prop('lamp', -10, 155.9, 180),
  prop('lamp', -106, 164.9, 0), prop('lamp', -46, 164.9, 0), prop('lamp', 14, 164.9, 0),
  prop('lamp', 300, -254.2, 180, { y: 19.5 }),
  prop('lampDouble', -160, 160, 0),
  prop('signal', -168, -244.2, 270, { ref: 0 }), prop('signal', -152, -254, 90, { ref: 0 }),
  prop('signal', -155.9, -242, 180, { ref: 1 }), prop('signal', -164.6, -258, 0, { ref: 1 }),
  prop('signalPed', 2.6, 155.9, 180, { ref: 6 }), prop('signalPed', -2.6, 164.9, 0, { ref: 6 }),
  prop('signCrossing', -97.4, 155.9, 90), prop('signCrossing', -102.6, 164.9, 270),      // on the driver's right, before the zebra
  prop('busShelter', -38, 165.5, 0), prop('busStopPole', -60, -254.3, 180),
  prop('powerPole', -162, -290, 0), prop('powerPole', -183, -335, 0), prop('powerPole', -216, -376, 0),
  prop('recycling', -135, 200, 270), prop('hydrant', -120, 155.9, 0),
  prop('viewpoint', 300, -122, 180), prop('viewpoint', -280.9, -481.8, 135),
  prop('bin', -35.2, 165.8, 0), prop('bin', -96.2, 196, 0),
  prop('bench', -42, 165.8, 0), prop('bench', -90, 230, 180), prop('bench', -20, 90, 90),
  prop('bollard', -118, 195, 0), prop('bollard', -106, 195, 0), prop('bollard', -94, 195, 0), prop('bollard', -82, 195, 0),
  prop('table', -103, 207, 0, { anchor: 'venue.kiosk' }), prop('table', -103, 210, 0, { anchor: 'venue.kiosk' }),
  prop('boat', -36, 300, 180, { y: 0 }), prop('boat', -44, 310, 0, { y: 0 }),
];
/**
 * A control's sign stands `clearance` metres outside the carriageway of its approach, on the
 * driver's right, at the record's `s`; where that is closer than `clearance` to another
 * carriageway or to a junction area, it moves back along the approach in steps of `step`
 * to the first place that is clear of them all.
 */
export const SIGNS = { clearance: 0.6, step: 0.5 };

const tree = (species, x, z, scale = 100) => ({ species, x, z, scale });
const range = (n, f) => Array.from({ length: n }, (_, k) => f(k));
export const TREES = [
  ...range(8, (k) => tree('plane', -123 + 14 * k, 156.1)),        // between the walking line and the kerb
  ...range(6, (k) => tree('datePalm', -115 + 9 * k, 232)),
  ...range(10, (k) => tree('umbrellaPine', -280 + 30 * Math.cos((k * Math.PI) / 5), -480 + 30 * Math.sin((k * Math.PI) / 5), 80 + 5 * k)),
  tree('citrus', -219, -333), tree('citrus', -199, -333), tree('citrus', -263, -375),
  tree('olive', -219, -311), tree('olive', -247, -359),
  ...[-338, -326, -314, -302].map((z) => tree('cypress', 432, z)),
  tree('jacaranda', -45, 65), tree('jacaranda', 15, 65), tree('jacaranda', -45, 125), tree('jacaranda', 15, 125),
  tree('bougainvillea', -222, -322),
];

export const BARRIERS = [
  { type: 'gardenWall', height: 1.5, line: [[-222, -308], [-222, -336], [-196, -336], [-196, -308], [-222, -308]] },
  { type: 'fence', height: 1.8, line: [[375, -335], [415, -335], [415, -307], [375, -307], [375, -335]] },
  { type: 'hedge', height: 1.2, line: [[-50, 60], [20, 60]] },
  { type: 'guardRail', height: 0.8, line: [[190, -254.5], [280, -254.5]] },
  { type: 'guardRail', height: 0.8, line: [[190, -245.5], [280, -245.5]] },
  { type: 'guardRail', height: 0.8, line: [[320, -254.5], [410, -254.5]] },
  { type: 'retainingWall', height: 2.5, line: [[-180, -310], [-198, -342], [-212, -356]] },
  { type: 'wall', height: 2, line: [[10, 195], [38, 195]] },         // the quay road passes between the two
  { type: 'wall', height: 2, line: [[42, 195], [90, 195]] },
];

const slot = (kind, x, z, heading, more = {}) => ({ kind, x, z, heading, ...more });
export const PARKING = [
  ...range(8, (k) => slot('bay', -185.2 + 2.6 * k, 222, 0)), ...range(8, (k) => slot('bay', -185.2 + 2.6 * k, 228, 180)),
  ...range(6, (k) => slot('kerb', 44.1, -200 + 6 * k, 0)),          // beside Rua do Cais: both lanes stay free
  slot('taxi', 449, -300, 0), slot('taxi', 449, -305.5, 0), slot('private', -199, -304.5, 90),
  slot('kerb', 300, -253.4, 90, { y: 19.5 }),
];

// ---- 15.5 paths ---------------------------------------------------------------------------

/** 7 → 8 and 19 → 20 are the flights that `buildDeckMesh` builds at the two ends of the footbridge. */
export const PATH_NODES = [
  [-280, -480], [470, -420], [490, -420], [600, -420], [-230, -380], [475, -340], [445, -296], [-60, 134.9], [-60, 140],
  [-136, 155.1], [-100, 155.1], [-60, 155.1], [0, 155.1], [20, 155.1], [-136, 164.1], [-100, 164.1], [-60, 164.1],
  [0, 164.1], [20, 164.1], [-60, 180], [-60, 187.2], [-95, 190], [-40, 221], [-95, 235], [-95, 262], [-40, 320],
];
export const PATH_EDGES = [                         // a, b, kind, { ref, y, via }
  [0, 4, 'path'], [1, 2, 'underpass'], [1, 5, 'path'], [2, 3, 'path'],
  [5, 6, 'plaza', { via: [[475, -312], [452, -293]] }],                 // round the station and the taxi rank
  [7, 8, 'steps', { y: [3.3, 6.2] }], [7, 11, 'path', { via: [[-57, 134.9], [-57, 152.5]] }],
  [8, 19, 'path', { y: [6.2, 6.2] }], [9, 10, 'pavement'], [10, 11, 'pavement'], [10, 15, 'crossing', { ref: 0 }],
  [11, 12, 'pavement'], [12, 13, 'pavement'], [12, 17, 'crossing', { ref: 1 }], [14, 15, 'pavement'], [15, 16, 'pavement'],
  [15, 21, 'path'], [16, 17, 'pavement'], [16, 20, 'path', { via: [[-57, 167.5], [-57, 187.2]] }], [17, 18, 'pavement'],
  [19, 20, 'steps', { y: [6.2, 2] }], [21, 23, 'plaza'], [22, 23, 'promenade'], [22, 25, 'path', { y: [1.2, 1.2] }],
  [23, 24, 'beach'],
];

// ---- 15.6 places --------------------------------------------------------------------------

export const ZONES = [
  { name: 'Concelho', kind: 'county', label: [100, -100], rect: [-400, 600, -600, 400] },
  { name: 'Alto', kind: 'locality', label: [100, -300], rect: [-400, 600, -600, -107.5] },
  { name: 'Vila', kind: 'locality', label: [-160, 100], rect: [-400, 92.5, -107.5, 285] },
  { name: 'Baía', kind: 'neighbourhood', label: [400, 200], rect: null },
  { name: 'Monte', kind: 'neighbourhood', label: [-250, -400], rect: [-400, -100, -600, -200] },
];
export const LANDMARKS = [
  { id: 'beach', kind: 'beach', name: 'Praia da Vila', x: -200, z: 262, radius: 150 },
  { id: 'hospital', kind: 'hospital', name: '', x: -190, z: -230, radius: 20 },
  { id: 'miradouro', kind: 'viewpoint', name: 'Miradouro do Monte', x: -280, z: -480, radius: 25 },
  { id: 'station', kind: 'station', name: 'Estação de Alto', x: 468, z: -328, radius: 30 },
];
export const FACILITIES = [
  ['trainStation', 463, -328, 90], ['taxiRank', 449, -303, 0], ['busStop', -38, 165, 0], ['busStop', -60, -254, 180],
  ['carPark', -160, 210, 180], ['beach', -200, 250, 180], ['viewpoint', 300, -124, 180], ['viewpoint', -280, -476, 0],
  ['square', -95, 193, 180], ['hospital', -190, -242.5, 180], ['marinaBerth', -40, 300, 180],
];
export const ANCHORS = [
  { id: 'activity.bridge', type: 'none', x: 300, z: -250, heading: 90, zone: 1, y: 19.5 },
  { id: 'meet.carpark', type: 'carpark', x: -145, z: 205, heading: 0, zone: 2 },
  { id: 'meet.pier', type: 'quay', x: -40, z: 300, heading: 180, zone: 3, y: 1.2 },
  { id: 'meet.station', type: 'forecourt', x: 450, z: -312, heading: 90, zone: 1 },
  { id: 'meet.viewpoint', type: 'viewpoint', x: 300, z: -135, heading: 180, zone: 1 },
  { id: 'respawn.hospital', type: 'none', x: -190, z: -242.5, heading: 0, zone: 4 },
  { id: 'respawn.police', type: 'none', x: -74, z: 155.5, heading: 180, zone: 2 },
  { id: 'spawn.default', type: 'none', x: 445, z: -296, heading: 180, zone: 1 },
  { id: 'venue.kiosk', type: 'none', x: -98, z: 208, heading: 0, zone: 2 },
];
