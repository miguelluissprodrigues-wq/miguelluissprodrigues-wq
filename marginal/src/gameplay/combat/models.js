/**
 * The weapons as models, drawn by numbers: kinds, not makes. Every outline is our own, there are no markings. Barrel along −Z, up +Y, the palm at the origin; metres.
 * They hold from the 1980s to now: steel, walnut, black and olive plastic, open sights, nothing clipped on. What a decade could change is listed in docs/systems/combat.md.
 *
 * `grip`: how it is held (`character.setHold`, docs/systems/characters.md): `long` with both hands from the shoulder, `fore` the palm of the left hand, `butt` [y, z] of the stock,
 * `well` where rounds go in, `load` how. `eject`: where cases leave it. Parts: `body`; `mag` comes out when it is loaded; `stock` is folded away at the wheel; `mover` is what a shot
 * moves (slide, bolt, drum, fore-end: `action.js`), `axis` [x, y] what it turns about; `spent` the drum without rounds; `round` what the left hand brings, about its palm.
 * Two builds of each: fine for the player and what is near, plain for everybody else. No three here beyond what `forge.js` makes: tested in Node.
 */
import { FINISH, Forge } from './forge.js';

/** The guard round a trigger, and the trigger. `z`, `y`: where the trigger hangs from. */
function guard(k, z, y, finish, half = 0.0042) {
  k.plate([[z - 0.028, y + 0.004], [z - 0.031, y - 0.014], [z - 0.024, y - 0.027], [z + 0.014, y - 0.029], [z + 0.023, y - 0.021], [z + 0.022, y + 0.004]], -half, half, finish, {
    edge: 0.0012, holes: [[[z - 0.0235, y], [z - 0.0262, y - 0.0135], [z - 0.0215, y - 0.0225], [z + 0.012, y - 0.0243], [z + 0.018, y - 0.019], [z + 0.0175, y]]] });
  k.plate([[z - 0.003, y + 0.002], [z - 0.0075, y - 0.011], [z - 0.006, y - 0.019], [z - 0.0025, y - 0.0185], [z - 0.0025, y - 0.011], [z + 0.004, y + 0.002]], -0.0032, 0.0032, 'bright', { edge: 0.0008 });
}
/** Fine lines cut into both sides, one behind the other. */
function cuts(k, half, y0, y1, z0, z1, n, wide = 0.0014) { if (k.fine) for (let i = 0; i < n; i++) { const z = z0 + ((z1 - z0) * i) / (n - 1); for (const s of [-1, 1]) k.box(s * half - 0.0004, s * half + 0.0004, y0, y1, z - wide / 2, z + wide / 2, 'hole'); } }
const mouth = (k, z, r, bore) => [[z + 0.012, 0, 'hole'], [z + 0.012, bore, 'hole'], [z, bore * 1.08], [z, r * 0.88], [z + 0.0015, r]];

const SHAPES = {
  baton: {
    muzzle: [0, 0, -0.42],
    body(k) { k.turn([[-0.455, 0], [-0.455, 0.012], [-0.45, 0.0155], [-0.43, 0.0155], [-0.425, 0.0105], [-0.27, 0.0105], [-0.268, 0.0135], [-0.09, 0.0135], [-0.088, 0.017], [-0.08, 0.018, 'rubber'], [0.09, 0.0165, 'rubber'], [0.094, 0.019], [0.105, 0.019], [0.108, 0.013], [0.108, 0]], 0, 'dark'); },
  },
  // Lince: a service pistol of steel, square in the slide, brown panels on the grip.
  pistol: {
    muzzle: [0, 0.064, -0.165], eject: [0.016, 0.076, -0.042], grip: { long: false, fore: [-0.03, -0.018, -0.004], butt: [0, 0], well: [-0.012, -0.075, 0.022], load: 'magazine' },
    body(k) {
      k.plate([[-0.14, 0.036], [-0.14, 0.051], [0.036, 0.051], [0.047, 0.045], [0.046, 0.0415], [0.036, 0.036], [0.034, 0.024], [-0.034, 0.024], [-0.062, 0.0285], [-0.12, 0.0325]], -0.0125, 0.0125, 'dark', { edge: 0.002 });
      k.plate([[-0.022, 0.03], [-0.019, 0.008], [-0.008, -0.05], [-0.005, -0.067], [0.043, -0.067], [0.045, -0.058], [0.036, -0.026], [0.031, 0.004], [0.035, 0.03]], -0.0115, 0.0115, 'dark', { edge: 0.002 });
      for (const s of [-1, 1]) {
        k.plate([[-0.014, 0.022], [-0.004, -0.05], [-0.002, -0.06], [0.038, -0.06], [0.03, -0.024], [0.026, 0.004], [0.028, 0.02]], s < 0 ? -0.0165 : 0.011, s < 0 ? -0.011 : 0.0165, 'bakelite', { edge: 0.003, sides: s });
        if (k.fine) for (const [y, z] of [[0.012, 0.007], [-0.05, 0.018]]) k.pin(s * 0.0164, s * 0.0172, y, z, 0.0026, 'bright');
      }
      guard(k, -0.037, 0.025, 'dark'); k.turn([...mouth(k, -0.163, 0.0072, 0.0046), [-0.03, 0.0072], [-0.03, 0]], 0.064, 'bright', { sides: k.fine ? 12 : 6 });
      k.box(-0.0105, 0.0095, 0.066, 0.0815, -0.062, -0.022, 'bright', { edge: 0.0015 });
      k.plate([[0.034, 0.05], [0.046, 0.062], [0.053, 0.064], [0.053, 0.069], [0.044, 0.071], [0.03, 0.058]], -0.0038, 0.0038, 'dark', { edge: 0.001 });
      if (k.fine) { k.box(-0.0143, -0.012, 0.0435, 0.0475, -0.036, 0.0, 'blued', { edge: 0.0006 }); k.box(-0.0145, -0.012, 0.043, 0.049, 0.012, 0.03, 'blued', { edge: 0.0008, pitch: 0.18 }); k.pin(-0.0134, 0.0134, 0.034, 0.006, 0.0022, 'bright'); }
    },
    mover(k) {
      const half = 0.0135; const nose = [[-0.158, 0.0502], [-0.158, 0.077], [-0.151, 0.0835], [-0.062, 0.0835], [-0.062, 0.0502]]; const rear = [[-0.022, 0.0502], [-0.022, 0.0835], [0.03, 0.0835], [0.036, 0.077], [0.036, 0.0502]];
      k.plate(nose, -half, half, 'blued', { edge: 0.0028 }); k.plate(rear, -half, half, 'blued', { edge: 0.0028 }); k.plate([[-0.063, 0.0502], [-0.063, 0.0835], [-0.021, 0.0835], [-0.021, 0.0502]], -half, -0.0108, 'blued', { edge: 0.0022, sides: -1 }); k.box(0.0098, half, 0.0502, 0.0655, -0.063, -0.021, 'blued');
      cuts(k, half, 0.0555, 0.079, 0.002, 0.028, 8); k.plate([[-0.15, 0.083], [-0.148, 0.09], [-0.143, 0.091], [-0.138, 0.083]], -0.0017, 0.0017, 'dark'); if (k.fine) k.box(-0.0013, 0.0013, 0.0868, 0.0895, -0.1435, -0.1405, 'ivory');
      for (const s of [-1, 1]) { k.box(s < 0 ? -0.008 : 0.0022, s < 0 ? -0.0022 : 0.008, 0.083, 0.0912, 0.02, 0.029, 'dark'); if (k.fine) k.box(s * 0.005 - 0.001, s * 0.005 + 0.001, 0.0862, 0.0886, 0.0285, 0.0293, 'ivory'); }
    },
    mag(k) { k.plate([[-0.012, 0.026], [0.0, -0.05], [0.002, -0.066], [0.036, -0.066], [0.026, -0.02], [0.022, 0.026]], -0.0095, 0.0095, 'blued', { edge: 0.001 }); k.plate([[-0.008, -0.0665], [-0.01, -0.077], [0.044, -0.077], [0.044, -0.0665]], -0.0125, 0.0125, 'polymer', { edge: 0.002 }); k.turn([[-0.01, 0], [-0.004, 0.003], [0.002, 0.0046, 'brass'], [0.02, 0.0048, 'brass'], [0.02, 0]], 0.0295, 'copper', { sides: 6 }); },
  },
  // Tágide: a drum in an open frame, a rib over the barrel, a walnut grip that flares.
  revolver: {
    muzzle: [0, 0.0725, -0.232], axis: [0, 0.058], grip: { long: false, fore: [-0.03, -0.018, 0], butt: [0, 0], well: [-0.05, 0.05, -0.045], load: 'cylinder' },
    body(k) {
      k.plate([[-0.084, 0.03], [-0.086, 0.083], [-0.078, 0.0885], [-0.012, 0.0885], [0.004, 0.081], [0.012, 0.062], [0.02, 0.05], [0.022, 0.03], [0.014, 0.012], [-0.034, 0.014], [-0.07, 0.02]], -0.0088, 0.0088, 'blued', { edge: 0.0018, holes: [[[-0.0705, 0.0345], [-0.0705, 0.081], [-0.0195, 0.081], [-0.0195, 0.0345]]] });
      k.turn([...mouth(k, -0.23, 0.0098, 0.0052), [-0.082, 0.0102], [-0.08, 0.0112], [-0.07, 0.0112], [-0.07, 0]], 0.0725, 'blued');
      k.plate([[-0.224, 0.079], [-0.224, 0.0865], [-0.078, 0.0885], [-0.078, 0.079]], -0.0042, 0.0042, 'blued', { edge: 0.0008 }); k.plate([[-0.196, 0.0555], [-0.212, 0.067], [-0.08, 0.067], [-0.08, 0.045], [-0.15, 0.047]], -0.0062, 0.0062, 'blued', { edge: 0.0018 });
      k.plate([[-0.222, 0.086], [-0.2, 0.0985], [-0.1955, 0.0985], [-0.194, 0.0865]], -0.0016, 0.0016, 'dark'); for (const s of [-1, 1]) k.box(s < 0 ? -0.0065 : 0.002, s < 0 ? -0.002 : 0.0065, 0.088, 0.094, -0.02, -0.0125, 'dark');
      k.plate([[-0.002, 0.074], [0.012, 0.0885], [0.026, 0.0925], [0.0275, 0.0885], [0.018, 0.0825], [0.012, 0.066]], -0.0042, 0.0042, 'dark', { edge: 0.001 }); guard(k, -0.036, 0.016, 'blued');
      k.plate([[-0.014, 0.014], [-0.013, -0.004], [-0.004, -0.032], [0.007, -0.06], [0.013, -0.076], [0.052, -0.07], [0.054, -0.058], [0.04, -0.028], [0.03, 0.004], [0.026, 0.028], [0.018, 0.044], [0.008, 0.03]], -0.0145, 0.0145, 'walnut', { edge: 0.0048 });
      if (k.fine) { k.pin(-0.0149, 0.0149, -0.02, 0.016, 0.003, 'bright'); k.pin(-0.0092, 0.0092, 0.026, -0.01, 0.0022, 'bright'); k.pin(-0.0092, 0.0092, 0.026, -0.06, 0.0022, 'bright'); k.box(-0.0125, -0.0085, 0.05, 0.057, -0.014, 0.001, 'dark', { edge: 0.001 }); }
    },
    mover(k) { drum(k, true); }, spent(k) { drum(k, false); },
    round(k) { k.turn([[-0.02, 0], [-0.02, 0.019], [0.008, 0.019], [0.008, 0]], 0.012, 'dark', { x: 0.02 }); for (let i = 0; i < 6; i++) { const a = (i / 6) * 6.2832; k.turn([[-0.036, 0], [-0.03, 0.0036], [-0.02, 0.0052], [-0.02, 0]], 0.012 + 0.0125 * Math.sin(a), 'copper', { x: 0.02 + 0.0125 * Math.cos(a), sides: 6 }); } },
  },
  // Zangão: a short body of pressed steel, the magazine before the grip, a wire stock.
  smg: {
    muzzle: [0, 0.064, -0.296], eject: [0.024, 0.076, -0.07], grip: { long: true, fore: [0, 0.014, -0.18], butt: [0.03, 0.226], well: [-0.018, -0.06, -0.09], load: 'magazine' },
    body(k) {
      k.shell([[-0.206, 0.041], [-0.206, 0.086], [-0.198, 0.0925], [0.03, 0.0925], [0.04, 0.084], [0.04, 0.043]], 0.019, 'parked', [-0.098, -0.05, 0.063, 0.082], 0.012, { edge: 0.004 });
      for (const s of [-1, 1]) { k.box(s < 0 ? -0.0202 : 0.018, s < 0 ? -0.018 : 0.0202, 0.0485, 0.0535, -0.19, 0.028, 'parked', { edge: 0.001 }); k.box(s < 0 ? -0.0202 : 0.018, s < 0 ? -0.018 : 0.0202, 0.066, 0.071, -0.19, -0.108, 'parked', { edge: 0.001 }); }
      k.box(-0.0032, 0.0032, 0.0922, 0.0929, -0.19, -0.075, 'hole'); k.box(-0.0165, 0.0165, 0.022, 0.044, -0.126, -0.066, 'parked', { edge: 0.002 });
      k.plate([[-0.252, 0.044], [-0.252, 0.076], [-0.246, 0.081], [-0.204, 0.084], [-0.136, 0.044], [-0.134, 0.031], [-0.24, 0.0325]], -0.0185, 0.0185, 'polymer', { edge: 0.0045 }); cuts(k, 0.0186, 0.047, 0.068, -0.24, -0.212, 4, 0.003); if (k.fine) for (let i = 0; i < 6; i++) k.box(-0.0165, 0.0165, 0.0305, 0.0322, -0.228 + i * 0.016, -0.222 + i * 0.016, 'polymer');
      k.turn([...mouth(k, -0.296, 0.0115, 0.0048), [-0.279, 0.0115], [-0.277, 0.0082], [-0.2, 0.0082], [-0.2, 0]], 0.064, 'dark');
      k.plate([[-0.262, 0.056], [-0.264, 0.083], [-0.256, 0.084], [-0.252, 0.056]], -0.0125, 0.0125, 'parked', { edge: 0.0015 }); for (const s of [-1, 1]) k.plate([[-0.262, 0.08], [-0.26, 0.107], [-0.256, 0.107], [-0.25, 0.08]], s < 0 ? -0.0095 : 0.007, s < 0 ? -0.007 : 0.0095, 'parked'); k.box(-0.0013, 0.0013, 0.083, 0.102, -0.2585, -0.2555, 'dark');
      k.box(-0.0105, 0.0105, 0.092, 0.096, 0.0, 0.026, 'parked', { edge: 0.001 }); for (const s of [-1, 1]) k.plate([[0.004, 0.095], [0.008, 0.1075], [0.018, 0.1075], [0.024, 0.095]], s < 0 ? -0.0095 : 0.0035, s < 0 ? -0.0035 : 0.0095, 'parked');
      k.plate([[-0.02, 0.044], [-0.015, 0.004], [-0.003, -0.06], [0.001, -0.069], [0.036, -0.066], [0.0335, -0.05], [0.029, -0.014], [0.028, 0.012], [0.034, 0.044]], -0.0145, 0.0145, 'polymer', { edge: 0.004 }); guard(k, -0.038, 0.037, 'parked');
      if (k.fine) { k.pin(-0.0215, 0.0195, 0.05, 0.004, 0.0042, 'dark'); k.box(-0.0222, -0.0195, 0.0485, 0.0515, 0.004, 0.018, 'bright', { edge: 0.0005 }); k.pin(-0.0196, 0.0196, 0.05, 0.032, 0.0028, 'bright'); k.pin(-0.0196, 0.0196, 0.048, -0.198, 0.0028, 'bright'); }
    },
    mover(k) { k.box(0.0105, 0.0165, 0.0635, 0.0815, -0.112, -0.052, 'bright', { edge: 0.0012 }); k.box(-0.0026, 0.0026, 0.084, 0.098, -0.176, -0.166, 'dark'); k.pin(-0.0085, 0.0085, 0.102, -0.171, 0.0062, 'dark'); },
    mag(k) { k.plate([[-0.111, 0.04], [-0.1115, -0.02], [-0.117, -0.07], [-0.1225, -0.1], [-0.0885, -0.106], [-0.083, -0.076], [-0.0785, -0.02], [-0.078, 0.04]], -0.0118, 0.0118, 'dark', { edge: 0.0022 }); k.plate([[-0.125, -0.099], [-0.127, -0.108], [-0.087, -0.115], [-0.0855, -0.106]], -0.0135, 0.0135, 'dark', { edge: 0.0016 }); if (k.fine) for (const s of [-1, 1]) k.plate([[-0.0995, 0.018], [-0.1, -0.02], [-0.1055, -0.07], [-0.109, -0.09], [-0.1045, -0.091], [-0.101, -0.07], [-0.0955, -0.02], [-0.095, 0.018]], s < 0 ? -0.0126 : 0.0112, s < 0 ? -0.0112 : 0.0126, 'dark', { edge: 0.0006 }); },
    stock(k) { for (const x of [-0.0165, 0.0165]) k.turn([[0.03, 0], [0.03, 0.0037], [0.222, 0.0037], [0.222, 0]], 0.0705, 'dark', { x, sides: k.fine ? 8 : 5 }); k.plate([[0.216, -0.012], [0.213, 0.006], [0.213, 0.074], [0.219, 0.084], [0.227, 0.084], [0.2215, 0.07], [0.2215, 0.006], [0.2255, -0.012]], -0.0205, 0.0205, 'dark', { edge: 0.002 }); },
  },
  // Trovão: a wide barrel over the tube of its magazine, a ribbed fore-end, a stock of walnut.
  shotgun: {
    muzzle: [0, 0.066, -0.6], eject: [0.026, 0.062, -0.08], grip: { long: true, fore: [0, 0.006, -0.268], butt: [0.005, 0.272], well: [-0.03, 0.005, -0.1], load: 'shells' },
    body(k) {
      k.shell([[-0.158, 0.021], [-0.158, 0.077], [-0.146, 0.084], [0.018, 0.084], [0.038, 0.076], [0.05, 0.062], [0.05, 0.03], [0.03, 0.02], [-0.06, 0.019]], 0.0192, 'blued', [-0.118, -0.046, 0.05, 0.074], 0.009, { edge: 0.0045 });
      k.turn([...mouth(k, -0.6, 0.0112, 0.0092), [-0.2, 0.0122], [-0.185, 0.0142], [-0.15, 0.0142], [-0.15, 0]], 0.066, 'blued'); k.turn([[-0.512, 0], [-0.512, 0.009], [-0.508, 0.0128], [-0.49, 0.0128], [-0.488, 0.0113], [-0.15, 0.0113], [-0.15, 0]], 0.036, 'dark');
      k.plate([[-0.506, 0.03], [-0.506, 0.072], [-0.494, 0.072], [-0.494, 0.03]], -0.0058, 0.0058, 'dark', { edge: 0.0012 }); k.pin(-0.0026, 0.0026, 0.079, -0.592, 0.0028, 'brass');
      k.box(-0.0125, 0.0125, 0.0182, 0.0196, -0.135, -0.062, 'hole'); guard(k, -0.032, 0.02, 'dark', 0.005);
      k.plate([[0.034, 0.078], [0.056, 0.07], [0.09, 0.054], [0.26, 0.055], [0.262, -0.052], [0.2, -0.036], [0.11, -0.016], [0.08, -0.026], [0.066, -0.05], [0.036, -0.058], [0.018, -0.05], [0.008, -0.018], [0.0, 0.02], [0.03, 0.026]], -0.0165, 0.0165, 'walnut', { edge: 0.006 });
      k.plate([[0.2602, 0.055], [0.274, 0.052], [0.277, -0.046], [0.2622, -0.052]], -0.0168, 0.0168, 'rubber', { edge: 0.003 }); if (k.fine) { k.box(-0.017, 0.017, -0.0535, 0.0555, 0.2585, 0.2606, 'ivory'); k.pin(-0.0196, 0.0196, 0.028, -0.004, 0.003, 'bright'); k.pin(-0.0196, 0.0196, 0.03, -0.138, 0.003, 'bright'); k.pin(-0.0205, 0.0196, 0.026, 0.014, 0.0036, 'dark'); }
    },
    mover(k) {
      const prof = [[-0.338, 0], [-0.338, 0.0165], [-0.333, 0.0205]]; const n = k.fine ? 9 : 4; for (let i = 0; i < n; i++) { const z = -0.325 + (i * 0.108) / n; const w = 0.108 / n; prof.push([z, 0.0215], [z + w * 0.55, 0.0215], [z + w * 0.72, 0.0188], [z + w * 0.86, 0.0188]); } prof.push([-0.214, 0.0205], [-0.208, 0.0165], [-0.208, 0]);
      k.turn(prof, 0.036, 'walnut', { sides: k.fine ? 16 : 8 }); for (const x of [-0.0125, 0.0125]) k.box(x - 0.0014, x + 0.0014, 0.038, 0.046, -0.215, -0.15, 'bright'); k.box(0.0095, 0.0158, 0.051, 0.073, -0.12, -0.062, 'bright', { edge: 0.0012 });
    },
    round(k) { k.turn([[-0.026, 0], [-0.026, 0.0085], [-0.024, 0.0095], [0.02, 0.0095, 'brass'], [0.02, 0.0099, 'brass'], [0.031, 0.0099, 'brass'], [0.031, 0.0106, 'brass'], [0.033, 0.0106, 'brass'], [0.033, 0]], 0.012, 'shell', { x: 0.015, sides: 10 }); },
  },
  // Serra: a service rifle, a long slim barrel under a post in a hood, olive furniture, a curved magazine.
  rifle: {
    muzzle: [0, 0.066, -0.664], eject: [0.025, 0.076, -0.05], grip: { long: true, fore: [0, 0.028, -0.26], butt: [0.04, 0.25], well: [-0.018, -0.055, -0.095], load: 'magazine' },
    body(k) {
      k.shell([[-0.166, 0.037], [-0.166, 0.085], [-0.156, 0.0915], [0.046, 0.0915], [0.062, 0.082], [0.062, 0.04], [0.04, 0.036]], 0.0182, 'dark', [-0.092, -0.028, 0.062, 0.083], 0.011, { edge: 0.0036 });
      k.box(-0.0145, 0.0145, 0.022, 0.039, -0.124, -0.062, 'dark', { edge: 0.0018 }); if (k.fine) for (const s of [-1, 1]) k.box(s < 0 ? -0.0192 : 0.0172, s < 0 ? -0.0172 : 0.0192, 0.044, 0.049, -0.15, 0.05, 'dark', { edge: 0.0008 });
      k.turn([...mouth(k, -0.664, 0.0112, 0.0044), [-0.612, 0.0112], [-0.609, 0.0082], [-0.39, 0.0092], [-0.16, 0.0092], [-0.16, 0]], 0.066, 'dark'); k.turn([[-0.476, 0], [-0.476, 0.006], [-0.472, 0.0078], [-0.16, 0.0078], [-0.16, 0]], 0.0885, 'dark', { sides: k.fine ? 10 : 6 });
      if (k.fine) for (let i = 0; i < 4; i++) for (const s of [-1, 1]) k.box(s * 0.0109 - 0.0008, s * 0.0109 + 0.0008, 0.0635, 0.0685, -0.654 + i * 0.0105, -0.6475 + i * 0.0105, 'hole');
      for (const s of [-1, 1]) k.plate([[-0.392, 0.046], [-0.398, 0.052], [-0.398, 0.08], [-0.39, 0.0865], [-0.17, 0.0915], [-0.164, 0.086], [-0.164, 0.036], [-0.18, 0.031], [-0.3, 0.034]], s < 0 ? -0.0205 : 0, s < 0 ? 0 : 0.0205, 'olive', { edge: 0.0065, sides: s }); cuts(k, 0.0207, 0.066, 0.074, -0.375, -0.2, 7, 0.0125);
      k.plate([[-0.486, 0.056], [-0.484, 0.094], [-0.478, 0.106], [-0.466, 0.106], [-0.462, 0.094], [-0.448, 0.056]], -0.0062, 0.0062, 'dark', { edge: 0.0014 }); for (const s of [-1, 1]) k.plate([[-0.48, 0.104], [-0.4785, 0.1175], [-0.4655, 0.1175], [-0.464, 0.104]], s < 0 ? -0.0085 : 0.0062, s < 0 ? -0.0062 : 0.0085, 'dark'); k.box(-0.0011, 0.0011, 0.105, 0.116, -0.4733, -0.4708, 'dark');
      k.box(-0.0105, 0.0105, 0.091, 0.0965, 0.008, 0.044, 'dark', { edge: 0.0014 }); for (const s of [-1, 1]) k.plate([[0.018, 0.096], [0.021, 0.111], [0.034, 0.111], [0.038, 0.096]], s < 0 ? -0.0095 : 0.0038, s < 0 ? -0.0038 : 0.0095, 'dark', { edge: 0.0008 });
      k.plate([[-0.018, 0.04], [-0.014, 0.006], [0.0, -0.058], [0.005, -0.068], [0.042, -0.062], [0.038, -0.044], [0.03, -0.012], [0.028, 0.012], [0.036, 0.04]], -0.0145, 0.0145, 'olive', { edge: 0.0042 }); guard(k, -0.036, 0.0365, 'dark');
      k.plate([[0.06, 0.088], [0.09, 0.0835], [0.24, 0.086], [0.243, -0.038], [0.228, -0.04], [0.15, 0.014], [0.095, 0.036], [0.06, 0.038]], -0.0165, 0.0165, 'olive', { edge: 0.0055 }); k.plate([[0.2405, 0.0865], [0.249, 0.084], [0.253, -0.034], [0.243, -0.0395]], -0.0158, 0.0158, 'rubber', { edge: 0.002 });
      if (k.fine) { k.pin(-0.0205, 0.0184, 0.052, 0.004, 0.0044, 'dark'); k.box(-0.0215, -0.0185, 0.0505, 0.0535, -0.014, 0.004, 'bright', { edge: 0.0005 }); k.pin(-0.0186, 0.0186, 0.046, -0.145, 0.003, 'bright'); k.pin(-0.0186, 0.0186, 0.046, 0.05, 0.003, 'bright'); k.pin(-0.017, 0.017, 0.0, 0.19, 0.0032, 'dark'); }
    },
    mover(k) { k.box(0.0095, 0.0155, 0.0625, 0.0825, -0.1, -0.034, 'bright', { edge: 0.0012 }); k.box(0.012, 0.029, 0.069, 0.076, -0.0865, -0.0785, 'dark'); k.pin(0.028, 0.0365, 0.0725, -0.0825, 0.0058, 'dark'); },
    mag(k) { k.plate([[-0.119, 0.038], [-0.1205, -0.01], [-0.127, -0.05], [-0.1375, -0.086], [-0.0885, -0.1], [-0.079, -0.066], [-0.0725, -0.02], [-0.071, 0.038]], -0.0118, 0.0118, 'dark', { edge: 0.0022 }); k.plate([[-0.14, -0.0855], [-0.142, -0.0935], [-0.0885, -0.109], [-0.0862, -0.1005]], -0.0134, 0.0134, 'dark', { edge: 0.0015 }); if (k.fine) for (const s of [-1, 1]) for (const u of [0, 0.017]) k.plate([[-0.109 + u, 0.016], [-0.11 + u, -0.015], [-0.1165 + u, -0.052], [-0.1235 + u, -0.076], [-0.119 + u, -0.077], [-0.112 + u, -0.053], [-0.1055 + u, -0.015], [-0.1045 + u, 0.016]], s < 0 ? -0.0127 : 0.0112, s < 0 ? -0.0112 : 0.0127, 'dark', { edge: 0.0006 }); },
  },
};
/** The drum about its own axis: six flutes, six chambers. `full`: with rounds. */
function drum(k, full) {
  const six = (a) => Math.max(0, Math.cos(6 * a) - 0.35) / 0.65; const deep = (z) => (z < -0.0365 ? 1 : 0); const R = 0.0212;
  k.turn([[-0.0668, 0], [-0.0668, 0.0178], [-0.0655, 0.0194], [-0.041, 0.0212], [-0.034, 0.0212], [-0.0242, 0.0212], [-0.023, 0.02], [-0.023, 0]], 0, 'blued', { sides: k.fine ? 48 : 18, flutes: (a, z, r) => (r > 0.0175 ? r - 0.0046 * six(a) * deep(z) * (r / R) : r) });
  k.turn([[-0.138, 0], [-0.138, 0.0036], [-0.128, 0.0036], [-0.127, 0.0026], [-0.066, 0.0026]], 0, 'bright', { sides: 6 });
  for (let i = 0; i < 6; i++) { const a = ((i + 0.5) / 6) * 2 * Math.PI; const x = 0.0137 * Math.cos(a); const y = 0.0137 * Math.sin(a); k.turn(full ? [[-0.023, 0.0056], [-0.0215, 0.0056], [-0.0215, 0]] : [[-0.0228, 0.0052], [-0.0228, 0]], y, full ? 'brass' : 'hole', { x, sides: k.fine ? 10 : 5 }); if (k.fine) k.turn([[-0.067, 0], [-0.067, 0.0046]], y, 'hole', { x, sides: 8 }); }
}

/** `{ muzzle, eject, axis }` of a weapon in its own frame. */
export function anatomy(id) { return SHAPES[id] ?? null; }
const short = new Map();
/** How it is held, or null: with one hand only. @param {boolean} [wheel] at the wheel: nothing goes to the shoulder there */
export function gripOf(id, wheel = false) {
  const grip = SHAPES[id]?.grip ?? null; if (!grip?.long || !wheel) return grip;
  if (!short.has(id)) short.set(id, { ...grip, long: false }); return short.get(id);
}
/** The parts a weapon has: of `body mag stock mover`. */
export const partsOf = (id) => (SHAPES[id] ? ['body', 'mag', 'stock', 'mover'].filter((n) => SHAPES[id][n]) : []);

/**
 * The whole weapon at rest, or one part of it in the frame of the weapon (the drum: about its own axis).
 * @param {{ part?: 'body'|'mag'|'stock'|'mover'|'spent', mag?: boolean, stock?: boolean, fine?: boolean }} [o] `mag`, `stock` false: the whole without them @returns {import('three').BufferGeometry|null}
 */
export function weaponGeometry(id, { part = null, mag = true, stock = true, fine = false } = {}) {
  const s = SHAPES[id]; if (!s || (part && !s[part])) return null; const k = new Forge(fine); if (part) { s[part](k); return k.geometry(); }
  s.body(k); if (mag) s.mag?.(k); if (stock) s.stock?.(k); const from = k.p.length; s.mover?.(k); if (s.axis) for (let i = from; i < k.p.length; i += 3) { k.p[i] += s.axis[0]; k.p[i + 1] += s.axis[1]; }
  return k.geometry();
}

/** What the left hand brings to a weapon that is loaded, about the palm. @returns {import('three').BufferGeometry|null} */
export function roundGeometry(id, fine = false) {
  const s = SHAPES[id]; if (!s?.grip) return null; const k = new Forge(fine); if (s.round) { s.round(k); return k.geometry(); }
  s.mag(k); const [x, y, z] = s.grip.well; return k.geometry().translate(-x, -y, -z);
}

/** What a weapon lies in when it is found: a flat case with a coloured band. `kind`: 'case' | 'armour'. */
export function caseGeometry(kind = 'case') {
  const k = new Forge(true); FINISH.navy ??= [0x24406e, 0x35527f, 0.8, 0, 0]; FINISH.slate ??= [0x23303a, 0x3a4852, 0.55, 0, 0]; FINISH.clay ??= [0xc4683f, 0xc4683f, 0.6, 0, 0];
  if (kind === 'armour') {
    k.box(-0.23, 0.23, 0.015, 0.105, -0.2, 0.2, 'navy', { edge: 0.02 }); for (const s of [-1, 1]) k.box(s * 0.17 - 0.07, s * 0.17 + 0.07, 0.01, 0.11, -0.3, -0.18, 'navy', { edge: 0.015 }); k.box(-0.235, 0.235, 0.06, 0.11, 0.035, 0.085, 'ivory', { edge: 0.004 });
  } else { k.box(-0.31, 0.31, 0, 0.11, -0.15, 0.15, 'slate', { edge: 0.012 }); k.box(-0.314, 0.314, 0.052, 0.072, -0.154, 0.154, 'bright', { edge: 0.002 }); k.box(0.12, 0.2, -0.001, 0.114, -0.153, 0.153, 'clay'); k.box(-0.07, 0.07, 0.048, 0.072, 0.155, 0.185, 'polymer', { edge: 0.005 }); for (const x of [-0.2, 0.06]) k.box(x - 0.02, x + 0.02, 0.045, 0.085, 0.15, 0.16, 'bright', { edge: 0.002 }); }
  return k.geometry();
}
