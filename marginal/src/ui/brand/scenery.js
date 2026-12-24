/** Pieces of the coast that several title pictures share: sun, sea, hills, houses, palms, boats, vehicles. */
import { INK } from './palette.js';
import { box, limb, poly, soft } from './draw.js';

/** Sky in flat bands from the top (and 240 over it, for upright screens): `[y, colour]`, each with a softly waved upper edge. */
export function sky(pen, bands) {
  return bands.map(([y, fill], i) => (i ? pen.p(`M-60 ${y}q170-22 340-4t340 2 340-6 400 4V760H-60Z`, fill) : pen.p(box(-60, -240, 1400, 1000), fill))).join('');
}

/** Sun with a ring of glow. */
export const sun = (pen, x, y, r, fill, glow) => pen.c(x, y, r * 1.7, glow, 'opacity=".35"') + pen.c(x, y, r * 1.32, glow, 'opacity=".5"') + pen.c(x, y, r, fill);

/** Broken light on water under the sun. */
export function glitter(pen, x, y, h, fill, seed = 1) {
  let d = '';
  for (let i = 0; i < 11; i++) {
    const k = i / 11;
    const w = 26 + 70 * k + ((i * 37 * seed) % 40);
    d += box(x - w / 2 + (((i * 53 * seed) % 34) - 17), y + h * k, w, 3 + 4 * k, 2);
  }
  return pen.p(d, fill);
}

/** Flat ripples. */
export function ripples(pen, x0, x1, y0, y1, fill, n = 14, seed = 3) {
  let d = '';
  for (let i = 0; i < n; i++) {
    const a = ((i * 97 + seed * 31) % 100) / 100;
    const b = ((i * 61 + seed * 17) % 100) / 100;
    const w = 40 + 90 * b;
    d += box(x0 + (x1 - x0 - w) * a, y0 + (y1 - y0) * b, w, 3 + 3 * b, 2);
  }
  return pen.p(d, fill);
}

/** White houses with tiled roofs in a row: `list` of `[x, base y, width, height, roof 0 flat | 1 gable | 2 hip]`. */
export function houses(pen, list, { wall = INK.white, shade = INK.sand, roof = INK.terracotta, roofShade = INK.brick, glass = INK.cobalt } = {}) {
  let light = '';
  let dark = '';
  let tiles = '';
  let tilesDark = '';
  let panes = '';
  for (const [x, y, w, h, kind = 1] of list) {
    light += box(x, y - h, w, h);
    dark += box(x + w * 0.72, y - h, w * 0.28, h);
    if (kind === 0) dark += box(x - 2, y - h, w + 4, 5);
    else {
      const rise = Math.min(w * 0.3, 26);
      const in1 = kind === 2 ? w * 0.24 : w * 0.5;
      tiles += poly([[x - 5, y - h + 2], [x + in1, y - h - rise], [x + w - in1, y - h - rise], [x + w + 5, y - h + 2]]);
      tilesDark += poly([[x + w * 0.72, y - h + 2], [x + w - in1, y - h - rise], [x + w + 5, y - h + 2]]);
    }
    const cols = Math.max(1, Math.floor(w / 22));
    const rows = Math.max(1, Math.floor(h / 30));
    const step = w / cols;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) panes += box(x + step * (c + 0.5) - 4, y - h + 12 + r * 28, 8, 13);
    }
  }
  return pen.p(light, wall) + pen.p(dark, shade) + pen.p(tiles, roof) + pen.p(tilesDark, roofShade) + pen.p(panes, glass);
}

/** A palm: trunk from x, y up by h, crown of fronds of length r. */
export function palmTree(pen, x, y, h, r, { trunk = INK.earth, dark = INK.pineDark, light = INK.pine, rim } = {}) {
  const lean = h * 0.06;
  let s = pen.p(limb([[x, y, h * 0.075], [x + lean * 0.3, y - h * 0.5, h * 0.05], [x + lean, y - h, h * 0.045]]), trunk);
  const frond = (a, l) => {
    const [dx, dy] = [Math.cos(a) * l, Math.sin(a) * l];
    const [tx, ty] = [x + lean + dx, y - h + dy * 0.75 + l * 0.36];
    const [mx, my] = [x + lean + dx * 0.52, y - h + dy * 0.8 - l * 0.12];
    return `M${Math.round(x + lean)} ${Math.round(y - h)}Q${Math.round(mx)} ${Math.round(my - l * 0.12)} ${Math.round(tx)} ${Math.round(ty)}Q${Math.round(mx - dy * 0.1)} ${Math.round(my + l * 0.17)} ${Math.round(x + lean)} ${Math.round(y - h + 4)}Z`;
  };
  const fan = (from, to, n, l) => Array.from({ length: n }, (_, i) => frond(from + ((to - from) * i) / (n - 1), l)).join('');
  s += pen.p(fan(-Math.PI * 1.12, Math.PI * 0.12, 9, r), dark) + pen.p(fan(-Math.PI * 1.02, Math.PI * -0.1, 6, r * 0.82), light);
  if (rim) s += pen.p(fan(-Math.PI * 1.06, -Math.PI * 0.62, 3, r * 0.6), rim);
  return s + pen.c(x + lean, y - h + 3, r * 0.07, dark);
}

/** Bushy cloud of circles on a flat base. */
export function cloud(pen, x, y, k, fill) {
  return pen.p(`M${x - 70 * k} ${y}q0-${26 * k} ${28 * k}-${26 * k}q${8 * k}-${30 * k} ${42 * k}-${26 * k}q${26 * k}-${16 * k} ${42 * k} ${12 * k}q${34 * k}-${4 * k} ${36 * k} ${24 * k}q${22 * k} 0 ${24 * k} ${16 * k}Z`.replace(/(\d+\.\d{2})\d+/g, '$1'), fill);
}

/** Gulls. */
export const gulls = (pen, list, stroke = INK.white, w = 4) => pen.l(list.map(([x, y, k]) => `M${x - 16 * k} ${y - 4 * k}q${9 * k}-${8 * k} ${16 * k} ${4 * k}q${8 * k}-${12 * k} ${17 * k}-${4 * k}`).join('').replace(/(\d+\.\d{2})\d+/g, '$1'), stroke, w);

/** Fishing boat of the bay, high bow to the right; w about 220 at k = 1. */
export function boat(pen, x, y, k, { hull = INK.turquoise, band = INK.cream, low = INK.terracotta, cabin = INK.white } = {}) {
  return pen.g(`translate(${x} ${y}) scale(${k})`,
    pen.p(box(-70, -92, 6, 66) + box(-4, -128, 5, 70), INK.hair), pen.l('M-1-126L-70-60M-1-126L92-40', INK.hair, 1.8),
    pen.solid(box(-34, -70, 62, 40, 4), { base: cabin, shade: INK.cobaltLight, by: [16, 0] }, pen.p(box(-25, -61, 15, 14) + box(-5, -61, 15, 14), INK.deep)),
    pen.p(box(-40, -76, 74, 8, 3), low),
    pen.solid('M-112-34Q-20-24 60-34Q92-40 116-56Q104-14 76 6H-88Q-106-8-112-34Z', { base: hull, shade: INK.deep, by: [0, 14] },
      pen.l('M-114-28Q-20-18 60-28Q94-34 118-50', band, 7)),
    pen.p('M-98-8L-88 6H76L88-8Z', low));
}

/**
 * Vehicles of the game's invented kinds from the side, front to the right; wheelbase about 200, ground at y.
 * @param {'van'|'saloon'|'convertible'} kind
 */
export function sideCar(pen, kind, x, y, k, { body, shade, trim = INK.cream, glass = INK.deep, rim, extra = '', hub = INK.steel, flip = false } = {}) {
  const forms = {
    van: ['M-168-34Q-172-150-160-168Q-150-178-120-178H40Q66-178 80-160L112-112L150-98Q168-92 168-60V-34Q168-26 158-26H-160Q-168-26-168-34Z',
      'M52-160H66Q76-158 82-148L104-112H52Z', [-108, 108]],
    saloon: ['M-182-40Q-188-86-172-92L-118-100L-74-142Q-66-150-50-150H34Q48-150 58-142L104-100L156-90Q184-84 184-52V-38Q184-26 172-26H-172Q-182-28-182-40Z',
      'M-98-100L-64-134Q-58-139-48-139H-14V-100ZM-4-139H30Q40-139 48-132L84-100H-4Z', [-116, 116]],
    convertible: ['M-190-46Q-196-88-176-94L-96-100Q-88-86-60-86H18Q34-86 42-100L150-90Q192-84 192-50Q192-26 176-26H-176Q-188-28-190-46Z',
      '', [-122, 122]],
  }[kind];
  const wheel = (cx) => pen.c(cx, -26, 35, INK.black) + pen.c(cx, -26, 21, hub) + pen.c(cx, -26, 14, INK.slate) + pen.c(cx, -26, 6, hub);
  return pen.g(`translate(${x} ${y}) scale(${flip ? -k : k} ${k})`,
    pen.e(0, 8, 200, 12, INK.night, 'opacity=".35"'),
    kind === 'convertible' ? pen.p('M44-98L20-138L25-140L56-100Z', INK.steel) + pen.p('M30-128L46-100H52L28-134Z', INK.cobaltLight, 'opacity=".7"') + pen.solid(box(-70, -122, 34, 40, 9), { base: INK.terracotta, shade: INK.brick }) + pen.solid(box(-14, -120, 30, 40, 9), { base: INK.terracotta, shade: INK.brick }) : '',
    pen.solid(forms[0], { base: body, shade, rim, by: [0, 34], edge: [0, 5] }, pen.p(forms[1], glass),
      kind === 'convertible' ? pen.p('M-196-66Q0-78 196-66V-61Q0-73-196-61Z', trim) : '',
      kind === 'van' ? pen.p(box(-150, -152, 190, 0.1), glass) + pen.l('M44-166V-36M-60-166V-36M-60-104H36', shade, 3) : pen.l('M-8-100V-36', shade, 3), extra),
    pen.c(forms[2][0], -26, 42, INK.black), pen.c(forms[2][1], -26, 42, INK.black), wheel(forms[2][0]), wheel(forms[2][1]),
    pen.p(box(kind === 'van' ? 150 : 166, -78, 20, 15, 6), INK.amber), pen.p(box(kind === 'van' ? -170 : -188, -80, 10, 18, 3), INK.coral));
}

export { box, limb, poly, soft };
