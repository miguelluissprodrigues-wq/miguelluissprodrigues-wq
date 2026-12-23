/**
 * The street furniture: one entry per model with its near and far mesh, the glass of the shelters, and what is cast
 * as a shadow. The feet stay inside a radius of 0.2 m so that the pavement stays free (sign posts, lamps).
 */
import { LENSES, PANEL } from './lights.js';
import { ModelWriter, P } from './modelwriter.js';

const COLUMN = '#8D9396';
const GREEN = '#2F4A3C';
const DARK = '#2B2F31';
const STEEL = '#9AA1A5';
const octagon = Array.from({ length: 8 }, (_, k) => {
  const a = Math.PI / 8 + (k * Math.PI) / 4;
  return [Math.cos(a) * 0.4, Math.sin(a) * 0.4];
});
const triangle = [[0, -0.47], [0.45, 0.31], [-0.45, 0.31]];
const rect = (w, h) => [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
const post = (w, h, r = 0.035, sides = 8) => w.set(STEEL, P.METAL).lathe(0, 0, [[r, 0], [r, h]], sides);

/** Column with a curved arm (−Z is over the road) and a flat luminaire. */
function lampArm(w, dir, h, reach, detail) {
  const z = (v) => -v * dir;
  const sides = detail ? 6 : 3;
  const line = detail
    ? [[0, h - 0.9, 0], [0, h - 0.45, z(0.08)], [0, h - 0.16, z(0.36)], [0, h - 0.06, z(0.8)], [0, h - 0.04, z(reach - 0.25)]]
    : [[0, h - 0.7, 0], [0, h - 0.06, z(0.6)], [0, h - 0.04, z(reach - 0.25)]];
  w.set(COLUMN, P.METAL).tube(line, detail ? [0.05, 0.045, 0.04, 0.036, 0.034] : 0.04, sides);
  const c = z(reach);
  // Housing: a flat wedge, thinner towards its tip.
  w.set('#5F666A', P.METAL);
  w.box(0, h, c, 0.27, 0.09, 0.62, detail ? 'tnswe' : 'tswe');
  if (detail) w.box(0, h + 0.06, z(reach - 0.12), 0.16, 0.05, 0.3, 'tnswe');
  w.set('#FFF3DC', P.LAMP).box(0, h - 0.055, z(reach + 0.03), 0.21, 0.025, 0.46, 'bnswe');
}

const lamp = {
  near(w) {
    w.set('#B9B5AA', P.CONCRETE).lathe(0, 0, [[0.17, 0], [0.17, 0.05]], 8);
    w.set(COLUMN, P.METAL).lathe(0, 0, [[0.1, 0.05], [0.1, 1.05], [0.075, 1.15], [0.05, 7.2]], 10);
    w.set('#6F7679', P.METAL).box(0, 0.62, 0.095, 0.1, 0.34, 0.02, 'swet');
    lampArm(w, 1, 7.84, 1.6, true);
  },
  far(w) {
    w.set(COLUMN, P.METAL).lathe(0, 0, [[0.1, 0], [0.055, 7.2]], 3, { top: false });
    lampArm(w, 1, 7.84, 1.6, false);
  },
};
const lampDouble = {
  near(w) {
    w.set('#B9B5AA', P.CONCRETE).lathe(0, 0, [[0.19, 0], [0.19, 0.06]], 8);
    w.set(COLUMN, P.METAL).lathe(0, 0, [[0.13, 0.06], [0.13, 1.2], [0.1, 1.3], [0.06, 9.2]], 10);
    lampArm(w, 1, 9.78, 1.73, true);
    lampArm(w, -1, 9.78, 1.73, true);
  },
  far(w) {
    w.set(COLUMN, P.METAL).lathe(0, 0, [[0.13, 0], [0.06, 9.2]], 3, { top: false });
    lampArm(w, 1, 9.78, 1.73, false);
    lampArm(w, -1, 9.78, 1.73, false);
  },
};

/** Cast-iron post with a four-sided lantern. */
const lampOld = {
  near(w) {
    w.set(GREEN, P.PAINT);
    w.lathe(0, 0, [[0.18, 0], [0.18, 0.12], [0.12, 0.2], [0.13, 0.62], [0.07, 0.74], [0.075, 0.82], [0.05, 0.9], [0.042, 2.95], [0.075, 3.0], [0.04, 3.08], [0.04, 3.2]], 10);
    w.box(0, 2.72, 0, 0.62, 0.035, 0.035);
    w.lathe(0, 0, [[0.05, 3.2], [0.13, 3.3]], 4, { flat: true });
    w.lathe(0, 0, [[0.28, 3.78], [0.24, 3.84], [0.1, 4.0], [0.05, 4.02], [0.05, 4.1], [0, 4.18]], 4, { flat: true, top: false });
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2;
      const [c, s] = [Math.cos(a), -Math.sin(a)];
      w.tube([[c * 0.13, 3.3, s * 0.13], [c * 0.26, 3.78, s * 0.26]], 0.013, 3);
    }
    w.set('#FFE9C4', P.LAMP).lathe(0, 0, [[0.115, 3.3], [0.235, 3.78]], 4, { flat: true, top: false });
  },
  far(w) {
    w.set(GREEN, P.PAINT).lathe(0, 0, [[0.13, 0], [0.045, 3.3]], 3, { top: false });
    w.set('#FFE9C4', P.LAMP).lathe(0, 0, [[0.11, 3.3], [0.23, 3.78]], 4, { flat: true, top: false });
    w.set(GREEN, P.PAINT).lathe(0, 0, [[0.28, 3.78], [0, 4.14]], 4, { flat: true, top: false });
  },
};

/** A signal lens with its visor: disc at height y in front of the head. */
function lens(w, y, r, z, colour, bit, detail) {
  const n = detail ? 14 : 8;
  w.set(colour, P.LENS, bit).poly(Array.from({ length: n }, (_, k) => {
    const a = (-2 * Math.PI * k) / n;
    return [Math.cos(a) * r, y + Math.sin(a) * r, z];
  }), null, [0, 0, -1]);
  if (!detail) return;
  w.set(DARK, P.PAINT);
  for (let k = 0; k < 7; k++) {                     // upper two thirds of a tube
    const a = -0.35 + (k * (Math.PI + 0.7)) / 7;
    const b = -0.35 + ((k + 1) * (Math.PI + 0.7)) / 7;
    const at = (q, d) => [Math.cos(q) * (r + 0.012), y + Math.sin(q) * (r + 0.012), z - d];
    const d = 0.17;
    w.poly([at(a, 0), at(b, 0), at(b, d), at(a, d)]);
    w.poly([at(a, d), at(b, d), at(b, 0), at(a, 0)]);
  }
}

function signalHead(w, y, detail) {
  w.set(DARK, P.PAINT).box(0, y, -0.17, 0.32, 0.96, 0.16);
  if (detail) w.set('#17191A', P.PAINT).box(0, y, -0.13, 0.52, 1.16, 0.02);
  for (const { y: at, z, colour, bit } of LENSES.signal) lens(w, at, 0.105, z, colour, bit, detail);
}
const signal = {
  near(w) {
    w.set('#4A5053', P.PAINT).lathe(0, 0, [[0.14, 0], [0.14, 0.05], [0.07, 0.07], [0.07, 3.62]], 10);
    signalHead(w, 2.95, true);
    w.set('#F0B93A', P.PAINT).lathe(0, 0, [[0.074, 0.7], [0.074, 1.0]], 10, { top: false });
  },
  far(w) {
    w.set('#4A5053', P.PAINT).lathe(0, 0, [[0.07, 0], [0.07, 3.6]], 4);
    signalHead(w, 2.95, false);
  },
};
const signalPed = {
  near(w) {
    w.set('#4A5053', P.PAINT).lathe(0, 0, [[0.05, 0], [0.05, 2.62]], 8);
    w.set(DARK, P.PAINT).box(0, 2.28, -0.14, 0.27, 0.58, 0.16);
    const man = (y, rectName, bit) => {
      const [a, b] = [0.095, 0.095];
      w.plate(y, -0.224, rect(2 * a, 2 * b), rectName);
      for (let k = 1; k <= 8; k++) w.k[w.k.length - 4 * k] = k > 4 ? P.LENS : P.PAINT;
      for (let k = 5; k <= 8; k++) w.k[w.k.length - 4 * k + 1] = bit | 128;
      w.set(DARK, P.PAINT).box(0, y + 0.125, -0.28, 0.24, 0.015, 0.12);
    };
    man(LENSES.signalPed[0].y, 'manRed', 1);
    man(LENSES.signalPed[1].y, 'manGreen', 4);
    w.set('#F0B93A', P.PAINT).box(0, 1.1, -0.075, 0.1, 0.16, 0.06);
  },
  far(w) {
    w.set('#4A5053', P.PAINT).lathe(0, 0, [[0.05, 0], [0.05, 2.62]], 3);
    w.set(DARK, P.PAINT).box(0, 2.28, -0.14, 0.27, 0.58, 0.16);
    for (const { y, z, colour, bit } of LENSES.signalPed) lens(w, y, 0.08, z, colour, bit, false);
  },
};

const sign = (outline, y, name, h) => ({
  near(w) {
    post(w, h);
    w.set(STEEL, P.METAL);
    for (const dy of [-0.14, 0.14]) w.box(0, y + dy, -0.02, 0.16, 0.035, 0.045);
    w.plate(y, -0.055, outline, name);
  },
  far(w) {
    post(w, h, 0.035, 3);
    w.plate(y, -0.05, outline, name);
  },
});

const busStopPole = {
  near(w) {
    post(w, 2.75, 0.04);
    w.plate(2.42, -0.05, rect(0.42, 0.63), 'bus', '#D8DCDD');
    w.set('#D8DCDD', P.PAINT).box(0, 1.42, 0.0, 0.3, 0.56, 0.05);
    w.plate(1.42, -0.031, rect(0.25, 0.5), 'timetable', '#D8DCDD');
  },
  far(w) {
    post(w, 2.75, 0.04, 3);
    w.plate(2.42, -0.05, rect(0.42, 0.63), 'bus', '#D8DCDD');
  },
};
const busShelter = {
  near(w) {
    w.set('#596166', P.METAL);
    w.box(0, 2.42, 0.02, 4, 0.1, 1.42);
    w.set('#D9DDDE', P.PAINT).box(0, 2.34, 0.02, 3.86, 0.05, 1.3, 'b');
    w.set('#596166', P.METAL);
    for (const x of [-1.93, -0.64, 0.64, 1.93]) w.box(x, 1.2, 0.62, 0.06, 2.4, 0.06, 'nswe');
    for (const x of [-1.93, 1.93]) w.box(x, 1.2, -0.45, 0.06, 2.4, 0.06, 'nswe');
    w.box(0, 0.24, 0.62, 3.8, 0.05, 0.04);
    w.set('#A2784C', P.WOOD).box(-0.35, 0.47, 0.32, 2.3, 0.05, 0.36);
    w.set('#596166', P.METAL);
    for (const x of [-1.3, 0.6]) w.box(x, 0.22, 0.34, 0.05, 0.44, 0.3, 'nswe');
    w.set('#F4F6F2', P.STRIP).box(0, 2.29, 0.35, 3.0, 0.03, 0.08);
    // Lit panel at one end, with a drawing of the coast on either side.
    w.set('#596166', P.METAL).box(PANEL.x, PANEL.y, PANEL.z, 0.12, 1.9, 1.05);
    for (const s of [-1, 1]) {
      w.set('#2B6C9C', P.STRIP).poly(s > 0
        ? [[1.925, 0.45, 0.55], [1.925, 0.45, -0.35], [1.925, 1.15, -0.35], [1.925, 1.15, 0.55]]
        : [[1.795, 0.45, -0.35], [1.795, 0.45, 0.55], [1.795, 1.15, 0.55], [1.795, 1.15, -0.35]]);
      w.set('#F1D9A3', P.STRIP).poly(s > 0
        ? [[1.925, 1.15, 0.55], [1.925, 1.15, -0.35], [1.925, 2.05, -0.35], [1.925, 2.05, 0.55]]
        : [[1.795, 1.15, -0.35], [1.795, 1.15, 0.55], [1.795, 2.05, 0.55], [1.795, 2.05, -0.35]]);
    }
  },
  far(w) {
    w.set('#596166', P.METAL).box(0, 2.42, 0.02, 4, 0.1, 1.42);
    for (const [x, z] of [[-1.93, 0.62], [1.93, 0.62], [-1.93, -0.45], [1.93, -0.45]]) w.box(x, 1.2, z, 0.06, 2.4, 0.06, 'nswe');
    w.set('#6D8E9B', P.PAINT).box(0, 1.3, 0.62, 3.8, 1.9, 0.02, 'ns');
    w.set('#D9C99A', P.STRIP).box(1.86, 1.25, 0.1, 0.12, 1.7, 1.0, 'tnswe');
  },
  glass(w) {
    const g = '#C9DEDC';
    w.set(g);
    for (const x of [-1.29, 0, 1.29]) w.box(x, 1.3, 0.62, 1.2, 2.0, 0.012, 'ns');
    w.box(-1.93, 1.3, 0.09, 0.012, 2.0, 0.96, 'we');
  },
};

/** Timber pole with a cross-arm and insulators. Heading: along the line is ±X, the arm lies along X. */
const powerPole = {
  near(w) {
    w.set('#7B6650', P.WOOD).lathe(0, 0, [[0.15, 0], [0.11, 9]], 8);
    w.box(0, 8.55, -0.12, 1.9, 0.11, 0.1);
    w.set('#7C4A36', P.PAINT);
    for (const x of [-0.85, 0, 0.85]) w.lathe(x, -0.12, [[0.045, 8.6], [0.06, 8.66], [0.03, 8.72], [0.055, 8.76], [0.02, 8.82]], 6);
    w.set(STEEL, P.METAL).tube([[-0.5, 8.52, -0.1], [0, 8.05, -0.12]], 0.015, 3).tube([[0.5, 8.52, -0.1], [0, 8.05, -0.12]], 0.015, 3);
  },
  far(w) {
    w.set('#7B6650', P.WOOD).lathe(0, 0, [[0.15, 0], [0.1, 9]], 3);
    w.box(0, 8.55, -0.12, 1.9, 0.11, 0.1, 'tns');
  },
};

/** Row of three recycling banks: green for glass, blue for paper, yellow for packaging. */
const recycling = {
  near(w) {
    [['#2E7D43', 'glass'], ['#2560A8', 'paper'], ['#E7B91F', 'pack']].forEach(([c, name], k) => {
      const x = (1 - k) * 1.21;
      w.set('#4A4F52', P.PAINT).box(x, 0.06, 0, 1.06, 0.12, 1.16, 'nswe');
      w.set(c, P.PAINT);
      const f = (s, y) => [[x - 0.55 * s, y, -0.62 * s], [x + 0.55 * s, y, -0.62 * s], [x + 0.55 * s, y, 0.62 * s], [x - 0.55 * s, y, 0.62 * s]];
      const rings = [f(0.95, 0.12), f(1, 1.3), f(0.62, 1.72)];
      for (let r = 1; r < 3; r++) for (let e = 0; e < 4; e++) w.poly([rings[r - 1][(e + 1) % 4], rings[r - 1][e], rings[r][e], rings[r][(e + 1) % 4]]);
      w.poly(rings[2].slice().reverse());
      w.set('#1E2224', P.PAINT);
      if (name === 'glass') w.poly(Array.from({ length: 10 }, (_, q) => [x + Math.cos((-q * Math.PI) / 5) * 0.11, 1.42 + Math.sin((-q * Math.PI) / 5) * 0.1, -0.575]), null, [0, 0.4, -0.9]);
      else w.box(x, 1.36, -0.6, 0.62, 0.1, 0.03);
      const n = w.k.length;
      w.plate(0.78, -0.622, rect(0.5, 0.5), name, c, x);
      for (let q = n + 16; q < w.k.length; q += 4) w.k[q] = P.PAINT;
    });
  },
  far(w) {
    ['#2E7D43', '#2560A8', '#E7B91F'].forEach((c, k) => w.set(c, P.PAINT).box((1 - k) * 1.21, 0.8, 0, 1.08, 1.6, 1.2, 'tnswe'));
  },
};
const hydrant = {
  near(w) {
    w.set('#B8261E', P.PAINT).lathe(0, 0, [[0.14, 0], [0.14, 0.05], [0.09, 0.07], [0.09, 0.52], [0.115, 0.55], [0.115, 0.62], [0.08, 0.72], [0.025, 0.76], [0.025, 0.8]], 10);
    w.set('#D8D4C6', P.METAL).tube([[-0.16, 0.42, 0], [0.16, 0.42, 0]], 0.045, 7).tube([[0, 0.38, -0.17], [0, 0.38, 0]], 0.055, 7);
  },
  far(w) {
    w.set('#B8261E', P.PAINT).lathe(0, 0, [[0.11, 0], [0.1, 0.8]], 5);
  },
};
/** Railing with a sloping panel that names the view. */
const viewpoint = {
  near(w) {
    w.set('#E9E7DF', P.PAINT).tube([[-1.47, 1.05, 0], [1.47, 1.05, 0]], 0.035, 8);
    for (const y of [0.35, 0.7]) w.tube([[-1.47, y, 0], [1.47, y, 0]], 0.02, 6);
    for (const x of [-1.47, -0.49, 0.49, 1.47]) w.tube([[x, 0, 0], [x, 1.05, 0]], 0.03, 8);
    w.set('#6C5A44', P.WOOD).poly([[0.45, 1.09, -0.02], [-0.45, 1.09, -0.02], [-0.45, 1.27, 0.32], [0.45, 1.27, 0.32]]);
    w.set('#6FA9C4', P.PAINT).poly([[0.4, 1.108, -0.0], [-0.4, 1.108, -0.0], [-0.4, 1.278, 0.3], [0.4, 1.278, 0.3]].reverse());
    w.set('#6C5A44', P.WOOD).poly([[0.45, 1.09, -0.02], [-0.45, 1.09, -0.02], [-0.45, 1.27, 0.32], [0.45, 1.27, 0.32]].reverse());
  },
  far(w) {
    w.set('#E9E7DF', P.PAINT);
    for (const y of [0.35, 0.7, 1.05]) w.box(0, y, 0, 2.94, 0.05, 0.05, 'tns');
    for (const x of [-1.47, 0, 1.47]) w.box(x, 0.52, 0, 0.05, 1.05, 0.05, 'nswe');
  },
};
const bin = {
  near(w) {
    w.set('#3C5E4C', P.PAINT).lathe(0, 0, [[0.15, 0.04], [0.19, 0.08], [0.21, 0.72]], 12, { top: false });
    w.set('#2C4639', P.PAINT).lathe(0, 0, [[0.22, 0.72], [0.22, 0.76], [0.16, 0.88], [0.06, 0.92]], 12);
    w.set('#14181A', P.PAINT).box(0, 0.79, -0.175, 0.2, 0.06, 0.05, 'nwet');
  },
  far(w) {
    w.set('#3C5E4C', P.PAINT).lathe(0, 0, [[0.18, 0], [0.21, 0.9]], 5);
  },
};
const bench = {
  near(w) {
    w.set('#9A7146', P.WOOD);
    for (const z of [-0.2, -0.07, 0.06, 0.18]) w.box(0, 0.44, z, 1.78, 0.035, 0.105);
    [[0.6, 0.27], [0.74, 0.3], [0.87, 0.325]].forEach(([y, z]) => w.box(0, y, z, 1.78, 0.1, 0.03));
    w.set('#33383A', P.PAINT);
    for (const x of [-0.72, 0.72]) {
      w.tube([[x, 0, -0.24], [x, 0.41, -0.22], [x, 0.41, 0.2], [x, 0.92, 0.35]], 0.022, 5);
      w.tube([[x, 0, 0.27], [x, 0.41, 0.2]], 0.022, 5);
    }
  },
  far(w) {
    w.set('#9A7146', P.WOOD).box(0, 0.44, 0, 1.78, 0.05, 0.45, 'tnswe').box(0, 0.74, 0.3, 1.78, 0.36, 0.04, 'tns');
    w.set('#33383A', P.PAINT);
    for (const x of [-0.72, 0.72]) w.box(x, 0.21, 0, 0.05, 0.42, 0.4, 'nswe');
  },
};
const bollard = {
  near(w) {
    w.set('#2E3436', P.PAINT).lathe(0, 0, [[0.075, 0], [0.06, 0.08], [0.055, 0.74]], 10, { top: false });
    w.set('#E8E4D8', P.PAINT).lathe(0, 0, [[0.057, 0.66], [0.057, 0.73]], 10, { top: false });
    w.set('#2E3436', P.PAINT).lathe(0, 0, [[0.055, 0.74], [0.075, 0.79], [0.07, 0.86], [0.03, 0.9]], 10);
  },
  far(w) {
    w.set('#2E3436', P.PAINT).lathe(0, 0, [[0.07, 0], [0.06, 0.9]], 4);
  },
};

/** Café table with two chairs under a parasol whose colour comes from the instance. */
const table = {
  near(w) {
    w.set('#D9DBD8', P.METAL).lathe(0, 0, [[0.34, 0.71], [0.35, 0.74]], 16);
    w.set('#6B7174', P.METAL).lathe(0, 0, [[0.22, 0], [0.22, 0.02], [0.03, 0.04], [0.03, 0.71]], 10, { top: false });
    w.set('#E9E6DC', P.PAINT).lathe(0, 0, [[0.02, 0.74], [0.02, 2.45]], 6);
    const n = 8;
    for (let k = 0; k < n; k++) {
      const [a, b] = [(k * 2 * Math.PI) / n, ((k + 1) * 2 * Math.PI) / n];
      const at = (q, r, y) => [Math.cos(q) * r, y, -Math.sin(q) * r];
      w.set(k % 2 ? '#F4F0E4' : '#FFFFFF', k % 2 ? P.CLOTH : P.HUE);
      const top = [0, 2.5, 0];
      w.poly([at(a, 1.15, 2.08), at(b, 1.15, 2.08), top]);
      w.poly([at(b, 1.15, 2.08), at(a, 1.15, 2.08), top]);
      w.poly([at(a, 1.15, 1.95), at(b, 1.15, 1.95), at(b, 1.15, 2.08), at(a, 1.15, 2.08)]);
      w.poly([at(b, 1.15, 1.95), at(a, 1.15, 1.95), at(a, 1.15, 2.08), at(b, 1.15, 2.08)]);
    }
    for (const s of [-1, 1]) {                      // chairs to either side
      const x = s * 0.62;
      w.set('#FFFFFF', P.HUE).box(x, 0.45, 0, 0.4, 0.035, 0.4).box(x + s * 0.19, 0.72, 0, 0.03, 0.3, 0.38);
      w.set('#B9BDBE', P.METAL);
      for (const [dx, dz] of [[-0.17, -0.17], [-0.17, 0.17], [0.17, -0.17], [0.17, 0.17]]) w.box(x + dx, 0.22, dz, 0.025, 0.44, 0.025, 'nswe');
      for (const dz of [-0.17, 0.17]) w.box(x + s * 0.19, 0.6, dz, 0.025, 0.3, 0.025, 'nswe');
    }
  },
  far(w) {
    w.set('#D9DBD8', P.METAL).lathe(0, 0, [[0.03, 0], [0.35, 0.72]], 5);
    w.set('#FFFFFF', P.HUE).lathe(0, 0, [[1.15, 1.98], [1.1, 2.1], [0, 2.5]], 6, { flat: true });
    for (const s of [-1, 1]) w.box(s * 0.7, 0.45, 0, 0.4, 0.7, 0.4, 'tnswe');
  },
};

/**
 * Hull: sections from bow (−Z) to stern, `[z, half width at the rail, half width at the water, height of the rail,
 * depth of the keel line]`.
 */
function hull(w, rows, code, stripe, deck) {
  for (let k = 1; k < rows.length; k++) {
    const [a, b] = [rows[k - 1], rows[k]];
    for (const s of [-1, 1]) {
      const pts = (r) => [[s * r[2] * 0.7, -0.35, r[0]], [s * r[2], 0.05, r[0]], [s * (r[2] + (r[1] - r[2]) * 0.35), 0.05 + (r[3] - 0.05) * 0.22, r[0]], [s * r[1], r[3], r[0]]];
      const [p, q] = [pts(a), pts(b)];
      for (let i = 1; i < 4; i++) {
        const f = [p[i - 1], q[i - 1], q[i], p[i]];
        w.set(i === 2 ? stripe : i === 1 ? '#7A2E27' : '#FFFFFF', i === 3 ? code : P.PAINT);
        w.poly(s < 0 ? f : f.reverse());
      }
    }
    w.set(deck, P.PAINT).poly([[-a[1], a[3], a[0]], [-b[1], b[3], b[0]], [b[1], b[3], b[0]], [a[1], a[3], a[0]]]);
  }
  const e = rows[rows.length - 1];
  w.set('#FFFFFF', code).poly([[-e[2] * 0.7, -0.35, e[0]], [e[2] * 0.7, -0.35, e[0]], [e[2], 0.05, e[0]], [e[1], e[3], e[0]], [-e[1], e[3], e[0]], [-e[2], 0.05, e[0]]]);
}

const boatSail = {
  near(w) {
    hull(w, [[-4.1, 0.03, 0.02, 1.15], [-2.9, 0.75, 0.42, 1.05], [-1.2, 1.25, 0.95, 0.95], [0.9, 1.38, 1.15, 0.9], [2.7, 1.25, 0.95, 0.92], [4, 1.02, 0.65, 0.95]], P.PAINT, '#23406B', '#E3DCCB');
    w.set('#F4F2EC', P.PAINT);
    w.poly([[-0.62, 0.98, -1.5], [-0.72, 0.95, 1.2], [-0.62, 1.42, 1.2], [-0.42, 1.38, -0.9]]);
    w.poly([[0.72, 0.95, 1.2], [0.62, 0.98, -1.5], [0.42, 1.38, -0.9], [0.62, 1.42, 1.2]]);
    w.poly([[0.62, 0.98, -1.5], [-0.62, 0.98, -1.5], [-0.42, 1.38, -0.9], [0.42, 1.38, -0.9]]);
    w.poly([[-0.42, 1.38, -0.9], [-0.62, 1.42, 1.2], [0.62, 1.42, 1.2], [0.42, 1.38, -0.9]]);
    w.poly([[-0.72, 0.95, 1.2], [0.72, 0.95, 1.2], [0.62, 1.42, 1.2], [-0.62, 1.42, 1.2]]);
    w.set('#1C2A33', P.PAINT);
    for (const s of [-1, 1]) {
      const f = [[s * 0.655, 1.1, -0.9], [s * 0.72, 1.1, 0.9], [s * 0.67, 1.3, 0.9], [s * 0.57, 1.28, -0.75]];
      w.poly(s < 0 ? f : f.reverse());
    }
    w.set('#C9CED0', P.METAL).tube([[0, 0.9, -0.75], [0, 11.2, -0.65]], [0.07, 0.045], 6);
    w.tube([[0, 1.95, -0.72], [0, 1.9, 2.7]], 0.045, 5);
    w.tube([[-0.75, 6.4, -0.7], [0.75, 6.4, -0.7]], 0.018, 4);
    w.set('#FFFFFF', P.HUE).tube([[0, 2.08, -0.6], [0, 2.1, 1.0], [0, 2.02, 2.6]], [0.17, 0.14, 0.08], 6);        // sail cover
    w.set('#8E9598', P.METAL);
    const stay = (a, b) => w.tube([a, b], 0.008, 3);
    stay([0, 11.1, -0.65], [0, 1.15, -4.05]);
    stay([0, 11.1, -0.65], [0, 0.95, 3.95]);
    stay([-0.75, 6.4, -0.7], [-1.3, 0.92, -0.4]);
    stay([0.75, 6.4, -0.7], [1.3, 0.92, -0.4]);
    stay([-0.75, 6.4, -0.7], [0, 10.6, -0.65]);
    stay([0.75, 6.4, -0.7], [0, 10.6, -0.65]);
    for (const s of [-1, 1]) w.tube([[s * 0.95, 0.95, 3.9], [s * 1.25, 1.5, 3.2], [s * 1.35, 1.5, 0.6]], 0.014, 3);
  },
  far(w) {
    hull(w, [[-4.1, 0.03, 0.02, 1.15], [-1.2, 1.25, 0.95, 0.95], [4, 1.02, 0.65, 0.95]], P.PAINT, '#23406B', '#E3DCCB');
    w.set('#F4F2EC', P.PAINT).box(0, 1.15, -0.1, 1.2, 0.5, 2.5, 'tnswe');
    w.set('#C9CED0', P.METAL).tube([[0, 0.9, -0.75], [0, 11.2, -0.65]], 0.05, 3);
    w.set('#FFFFFF', P.HUE).box(0, 2, 1, 0.24, 0.24, 3.3, 'tnswe');
  },
};
const boatMotor = {
  near(w) {
    hull(w, [[-3.4, 0.05, 0.02, 1.2], [-2.3, 0.9, 0.5, 1.12], [-0.6, 1.25, 1.0, 1.0], [1.6, 1.28, 1.08, 0.92], [3.2, 1.2, 1.02, 0.9]], P.PAINT, '#2C5E86', '#E8E3D6');
    w.set('#F6F5F1', P.PAINT).box(0, 1.28, -0.55, 1.5, 0.6, 1.9, 'tnswe');
    w.set('#1D2B34', P.PAINT);
    w.poly([[0.68, 1.55, -0.9], [-0.68, 1.55, -0.9], [-0.55, 2.0, -0.45], [0.55, 2.0, -0.45]]);
    w.poly([[-0.68, 1.55, -0.9], [-0.72, 1.55, 0.35], [-0.6, 1.95, 0.2], [-0.55, 2.0, -0.45]]);
    w.poly([[0.72, 1.55, 0.35], [0.68, 1.55, -0.9], [0.55, 2.0, -0.45], [0.6, 1.95, 0.2]]);
    w.set('#FFFFFF', P.HUE).box(0, 2.42, 0.55, 1.75, 0.05, 1.8);
    w.set('#C9CED0', P.METAL);
    for (const s of [-1, 1]) {
      w.tube([[s * 0.8, 1.0, -0.2], [s * 0.8, 2.4, -0.1]], 0.02, 4).tube([[s * 0.8, 0.95, 1.4], [s * 0.8, 2.4, 1.35]], 0.02, 4);
      w.tube([[s * 0.05, 1.7, -3.3], [s * 0.85, 1.62, -2.1], [s * 1.18, 1.5, -0.7]], 0.016, 4);
    }
    w.set('#E8E3D6', P.PAINT).box(0, 1.1, 1.0, 0.7, 0.45, 0.5, 'tnswe').box(0, 1.05, 2.5, 1.9, 0.3, 0.5, 'tnswe');
    w.set('#25292C', P.PAINT).box(0, 1.05, 3.4, 0.42, 0.75, 0.4).box(0, 0.35, 3.42, 0.14, 0.9, 0.2);
  },
  far(w) {
    hull(w, [[-3.4, 0.05, 0.02, 1.2], [-0.6, 1.25, 1.0, 1.0], [3.2, 1.2, 1.02, 0.9]], P.PAINT, '#2C5E86', '#E8E3D6');
    w.set('#F6F5F1', P.PAINT).box(0, 1.5, -0.4, 1.4, 1, 1.7, 'tnswe');
    w.set('#FFFFFF', P.HUE).box(0, 2.42, 0.55, 1.75, 0.05, 1.8, 'tns');
  },
};
/** Open wooden fishing boat in two bright colours, as they lie in the bay. */
const boatFishing = {
  near(w) {
    hull(w, [[-2.9, 0.06, 0.02, 1.35], [-2, 0.72, 0.4, 1.05], [-0.5, 1.05, 0.8, 0.82], [1.4, 1.02, 0.78, 0.82], [2.7, 0.72, 0.5, 0.98]], P.HUE, '#F2EFE6', '#8A6B49');
    w.set('#FFFFFF', P.HUE);
    for (const s of [-1, 1]) w.tube([[s * 0.06, 1.4, -2.92], [s * 0.74, 1.1, -2], [s * 1.07, 0.87, -0.5], [s * 1.04, 0.87, 1.4], [s * 0.74, 1.02, 2.72]], 0.05, 4);
    w.set('#E9E2D0', P.WOOD);
    for (const z of [-1.1, 0.2, 1.5]) w.box(0, 0.9, z, 1.7, 0.05, 0.26);
    w.set('#F1EEE4', P.PAINT).box(0, 1.35, 0.95, 0.95, 1.05, 0.9, 'tnswe');
    w.set('#1D2B34', P.PAINT).box(0, 1.6, 0.93, 0.97, 0.3, 0.7, 'nwe');
    w.set('#D86A2C', P.PAINT).lathe(-0.45, -0.55, [[0.2, 0.84], [0.2, 1.1]], 7).box(0.4, 1.0, -0.5, 0.6, 0.25, 0.45, 'tnswe');
    w.set('#55606A', P.PAINT).tube([[0, 1.8, 1], [0, 3.1, 1]], 0.025, 4);
  },
  far(w) {
    hull(w, [[-2.9, 0.06, 0.02, 1.35], [-0.5, 1.05, 0.8, 0.82], [2.7, 0.72, 0.5, 0.98]], P.HUE, '#F2EFE6', '#8A6B49');
    w.set('#F1EEE4', P.PAINT).box(0, 1.35, 0.95, 0.95, 1.05, 0.9, 'tnswe');
  },
};

/** Steel mast of the railway; the bracket reaches along −Z over the track. */
const mast = {
  near(w) {
    w.set('#7F8B8C', P.METAL);
    w.box(0.09, 3.6, 0, 0.02, 7.2, 0.18, 'nswe').box(-0.09, 3.6, 0, 0.02, 7.2, 0.18, 'nswe').box(0, 3.6, 0, 0.18, 7.2, 0.02, 'nst');
    w.set('#A9A498', P.CONCRETE).box(0, 0.05, 0, 0.6, 0.35, 0.6, 'tnswe');
    w.set('#8B9698', P.METAL);
    w.tube([[0, 6.85, -0.1], [0, 6.62, -2.75]], 0.028, 5);
    w.tube([[0, 5.75, -0.1], [0, 6.62, -2.6]], 0.028, 5);
    w.tube([[0, 5.8, -0.6], [0, 5.62, -2.9], [0, 5.44, -2.75]], 0.016, 4);
    w.set('#7C4A36', P.PAINT).lathe(0, -0.32, [[0.05, 6.72], [0.075, 6.8], [0.05, 6.9]], 6).lathe(0, -0.35, [[0.05, 5.78], [0.075, 5.85], [0.05, 5.95]], 6);
  },
  far(w) {
    w.set('#7F8B8C', P.METAL).lathe(0, 0, [[0.12, 0], [0.12, 7.2]], 3);
    w.tube([[0, 6.85, 0], [0, 6.62, -2.75]], 0.03, 3);
  },
};

/**
 * All models by name. `near`, `far`: how many metres the two meshes reach on High (the tier table scales it); `tile`:
 * drawn in the whole LOD1 ring, else in LOD0 quadrants; `shadow`: boxes `[x, y, z, sx, sy, sz]` that cast.
 */
export const MODELS = {
  lamp: { ...lamp, nearTo: 45, farTo: 420, tile: true, radius: 5, middle: 4, shadow: [[0, 4, 0, 0.13, 8, 0.13], [0, 7.8, -0.9, 0.12, 0.08, 1.8]] },
  lampDouble: { ...lampDouble, nearTo: 50, farTo: 420, tile: true, radius: 6, middle: 5, shadow: [[0, 5, 0, 0.16, 10, 0.16], [0, 9.75, 0, 0.12, 0.08, 4]] },
  lampOld: { ...lampOld, nearTo: 40, farTo: 300, tile: true, radius: 2.4, middle: 2.1, shadow: [[0, 1.6, 0, 0.12, 3.2, 0.12], [0, 3.7, 0, 0.4, 0.8, 0.4]] },
  signal: { ...signal, nearTo: 60, farTo: 380, radius: 2, middle: 1.8, lights: true, shadow: [[0, 1.8, 0, 0.14, 3.6, 0.14], [0, 2.95, -0.15, 0.5, 1.1, 0.2]] },
  signalPed: { ...signalPed, nearTo: 45, farTo: 260, radius: 1.5, middle: 1.3, lights: true, shadow: [[0, 1.3, 0, 0.1, 2.6, 0.1]] },
  signStop: { ...sign(octagon, 2.42, 'stop', 2.84), nearTo: 40, farTo: 330, radius: 1.6, middle: 1.4, shadow: [[0, 1.4, 0, 0.07, 2.8, 0.07], [0, 2.42, -0.05, 0.75, 0.75, 0.02]] },
  signGiveWay: { ...sign(triangle, 2.45, 'giveWay', 2.8), nearTo: 40, farTo: 330, radius: 1.6, middle: 1.4, shadow: [[0, 1.4, 0, 0.07, 2.8, 0.07], [0, 2.5, -0.05, 0.6, 0.6, 0.02]] },
  signCrossing: { ...sign(rect(0.62, 0.62), 2.42, 'crossing', 2.75), nearTo: 40, farTo: 300, radius: 1.6, middle: 1.4, shadow: [[0, 1.4, 0, 0.07, 2.75, 0.07], [0, 2.42, -0.05, 0.62, 0.62, 0.02]] },
  busStopPole: { ...busStopPole, nearTo: 40, farTo: 260, radius: 1.6, middle: 1.4, shadow: [[0, 1.35, 0, 0.08, 2.7, 0.08], [0, 2.42, -0.05, 0.42, 0.63, 0.02]] },
  busShelter: { ...busShelter, nearTo: 60, farTo: 380, radius: 2.7, middle: 1.2, shadow: [[0, 2.42, 0, 4, 0.1, 1.42], [1.86, 1.25, 0.1, 0.12, 1.9, 1.05], [-1.93, 1.2, 0, 0.06, 2.4, 0.06]] },
  powerPole: { ...powerPole, nearTo: 55, farTo: 900, tile: true, radius: 5, middle: 4.5, shadow: [[0, 4.5, 0, 0.26, 9, 0.26], [0, 8.55, 0, 1.9, 0.11, 0.1]] },
  recycling: { ...recycling, nearTo: 45, farTo: 330, radius: 2.2, middle: 0.8, shadow: [[0, 0.8, 0, 3.5, 1.6, 1.2]] },
  hydrant: { ...hydrant, nearTo: 25, farTo: 120, radius: 0.6, middle: 0.4, shadow: [[0, 0.4, 0, 0.2, 0.8, 0.2]] },
  viewpoint: { ...viewpoint, nearTo: 40, farTo: 260, radius: 1.8, middle: 0.6, shadow: [[0, 1.05, 0, 2.94, 0.06, 0.06], [0, 0.7, 0, 2.94, 0.05, 0.05], [0, 1.18, 0.15, 0.9, 0.03, 0.4]] },
  bin: { ...bin, nearTo: 28, farTo: 140, radius: 0.6, middle: 0.45, shadow: [[0, 0.45, 0, 0.36, 0.9, 0.36]] },
  bench: { ...bench, nearTo: 32, farTo: 180, radius: 1.1, middle: 0.5, shadow: [[0, 0.44, 0, 1.78, 0.05, 0.45], [0, 0.74, 0.3, 1.78, 0.35, 0.04]] },
  bollard: { ...bollard, nearTo: 24, farTo: 120, radius: 0.6, middle: 0.45, shadow: [[0, 0.45, 0, 0.13, 0.9, 0.13]] },
  table: { ...table, nearTo: 32, farTo: 220, radius: 1.8, middle: 1.2, shadow: [[0, 2.1, 0, 1.9, 0.06, 1.9], [0, 0.72, 0, 0.6, 0.05, 0.6]] },
  boatSail: { ...boatSail, nearTo: 60, farTo: 1500, tile: true, float: true, radius: 7.5, middle: 5, shadow: [] },
  boatMotor: { ...boatMotor, nearTo: 55, farTo: 900, tile: true, float: true, radius: 4, middle: 1, shadow: [] },
  boatFishing: { ...boatFishing, nearTo: 45, farTo: 700, tile: true, float: true, radius: 3.6, middle: 1, shadow: [] },
  mast: { ...mast, nearTo: 50, farTo: 900, tile: true, radius: 5, middle: 3.6, shadow: [[0, 3.6, 0, 0.18, 7.2, 0.18], [0, 6.7, -1.4, 0.06, 0.06, 2.7]] },
};
export const MODEL_NAMES = Object.keys(MODELS);

/** Mesh of a model: `part` 'near', 'far' or 'glass'; null when it has none. */
export function modelMesh(name, part) {
  const make = MODELS[name][part];
  if (!make) return null;
  const w = new ModelWriter();
  make(w);
  return w;
}

/** Highest point of a model above its foot. */
export function modelHeight(name) {
  const w = modelMesh(name, 'near');
  let y = 0;
  for (let k = 1; k < w.p.length; k += 3) y = Math.max(y, w.p[k]);
  return y;
}
