/**
 * Our people as poster figures. Coordinates: the chin is the origin, up is negative, a head is 150 high; the light comes from the
 * left. A figure that is lit from the right is mirrored as a whole.
 */
import { INK } from './palette.js';
import { box, limb, poly, soft } from './draw.js';

export const SKIN = {
  fair: { base: INK.fair, shade: INK.fairShade },
  tan: { base: INK.tan, shade: INK.tanShade },
  brown: { base: INK.brown, shade: INK.brownShade },
};

const JAWS = {
  man: [[-46, -96], [-46, -58], [-41, -30], [-22, -5], [0, 1], [22, -5], [41, -30], [46, -58], [46, -96], [35, -130], [0, -145], [-35, -130]],
  heavy: [[-49, -96], [-51, -56], [-49, -24], [-30, 0], [0, 6], [30, 0], [49, -24], [51, -56], [49, -96], [37, -131], [0, -145], [-37, -131]],
  thin: [[-41, -96], [-41, -58], [-34, -28], [-14, -1], [0, 3], [14, -1], [34, -28], [41, -58], [41, -96], [32, -130], [0, -146], [-32, -130]],
  woman: [[-43, -92], [-43, -58], [-35, -27], [-13, -1], [0, 2], [13, -1], [35, -27], [43, -58], [43, -92], [34, -128], [0, -142], [-34, -128]],
  round: [[-46, -90], [-49, -52], [-41, -20], [-19, 0], [0, 3], [19, 0], [41, -20], [49, -52], [46, -90], [36, -126], [0, -140], [-36, -126]],
};

/** The group a head and all that sits on it is drawn in. */
export const face = (pen, ...parts) => pen.g('translate(0 20)', ...parts);

/** Neck, half `w` wide, in the shadow of the chin; `v`: how deep the neckline shows skin. */
export function neck(pen, skin, w = 26, v = 58) {
  return pen.p(poly([[-w, -20], [w, -20], [w + 3, 34], [w + 22, 44], [0, v + 18], [-w - 22, 44], [-w - 3, 34]]), skin.shade)
    + pen.p(poly([[-w, 8], [-w * 0.2, 34], [-w * 0.1, v + 14], [-w - 22, 44], [-w - 3, 34]]), skin.base);
}

/**
 * Face and ears, without the neck (`neck` is drawn before the clothes). Sits 20 lower than the origin: put hats and hair in the
 * same `face(…)` group.
 * @param {import('./draw.js').Pen} pen
 * @param {{ skin: { base, shade }, rim?: string, jaw?: keyof typeof JAWS, brow?: string, browUp?: number, frown?: number, eyes?: 'open'|'narrow'|'smile'|'none',
 *   mouth?: 'smile'|'smirk'|'flat'|'grin', lip?: string, old?: boolean, ears?: boolean, iris?: string }} o
 * @param {...string} over drawn on the face, cut out by it
 */
export function head(pen, o, ...over) {
  const { skin, rim, jaw = 'man', brow = INK.hair, browUp = 0, frown = 0, eyes = 'open', mouth = 'smirk', lip, old, ears = true, iris = INK.hair } = o;
  const dark = INK.hair;
  const w = JAWS[jaw][1][0];
  let s = '';
  if (ears) {
    for (const k of [-1, 1]) {
      s += pen.solid(soft([[k * (-w - 4), -86], [k * (-w + 9), -88], [k * (-w + 8), -66], [k * (-w - 2), -48], [k * (-w - 8), -56]]), { base: k < 0 ? skin.base : skin.shade, rim: k < 0 ? rim : undefined, edge: [3, 1] });
    }
  }
  // The far side of the face lies in shadow; the edge runs down the brow, the bridge of the nose, the lips and the chin.
  const far = poly([[12, -150], [15, -104], [8, -91], [3, -82], [6, -66], [13, -51], [9, -43], [2, -41], [4, -33], [2, -22], [5, -12], [2, 8], [60, 8], [60, -150]]);
  const cheek = poly([[17, -68], [35, -72], [24, -44]]);
  s += pen.solid(soft(JAWS[jaw]), { base: skin.base, rim, edge: [4, 0] },
    pen.p(far, skin.shade), pen.p(cheek, skin.base, 'opacity=".75"'),
    pen.p('M-3-44Q4-38 12-46Q8-37 1-38Z', skin.shade),
    old ? pen.l('M-30-52q7 12 5 24M-34-108q12-6 24-3M-30-117q10-4 20-2M-35-66q6 5 14 5', skin.shade, 2.4)
      + pen.l('M29-52q-5 12-4 24M34-66q-6 5-13 5', dark, 2, 'opacity=".35"') : '',
    ...eye(pen, eyes, iris, skin, -20, 1), ...eye(pen, eyes, iris, skin, 22, -1),
    brow ? pen.p(`M-37 ${-92 - browUp}Q-24 ${-103 - browUp}-8 ${-93 + frown}L-9 ${-88 + frown}Q-22-96-36-88Z`, brow) + pen.p(`M39 ${-92 - browUp}Q26 ${-103 - browUp} 11 ${-93 + frown}L12 ${-88 + frown}Q24-96 38-88Z`, brow) : '',
    lips(pen, mouth, lip, skin, dark), ...over);
  return s;
}

function eye(pen, kind, iris, skin, x, k) {
  if (kind === 'none') return [];
  const at = (d) => `transform="translate(${x} -78) scale(${k} 1)"` + (d || '');
  if (kind === 'smile') return [pen.l('M-12 2Q0-9 12 1', INK.hair, 4, at()), pen.l('M-9 7Q0 11 9 7', skin.shade, 2, at())];
  const lid = kind === 'narrow' ? 'M-13 0Q-2-7 12 1L10 4Q-1 5-13 0Z' : 'M-13 0Q-3-11 12 0Q1 8-13 0Z';
  return [
    pen.p(lid, INK.cream, at()), pen.c(x + 1, kind === 'narrow' ? -79 : -79.5, kind === 'narrow' ? 3.6 : 5, iris),
    pen.l(kind === 'narrow' ? 'M-14-1Q-2-8 13 1' : 'M-14 0Q-3-12 13 0', INK.hair, 3.6, at()),
    kind === 'narrow' ? '' : pen.c(x - 1, -82, 1.5, INK.white),
  ];
}

function lips(pen, kind, lip, skin, dark) {
  const line = { smile: 'M-17-25Q0-13 17-26', smirk: 'M-15-22Q2-19 18-28', flat: 'M-15-24Q0-25 16-25', grin: 'M-19-29Q0-26 19-29Q12-11 0-11T-19-29Z' }[kind];
  if (kind === 'grin') return pen.p(line, INK.white) + pen.l(line, dark, 3) + pen.l('M-8-7Q0-4 8-7', skin.shade, 3);
  const paint = lip ? pen.p({ smile: 'M-17-25Q-7-33 0-29Q7-33 17-26Q8-10 0-10T-17-25Z', smirk: 'M-15-22Q-6-32 0-28Q7-33 18-28Q8-11 0-11T-15-22Z', flat: 'M-15-24Q-6-32 0-29Q6-32 16-25Q7-12 0-12T-15-24Z' }[kind], lip) : pen.l('M-8-13Q1-10 9-14', skin.shade, 3.5);
  return paint + pen.l(line, dark, 3);
}

/** A closed hand, the thumb on the lit side; centre at x, y, about 40 wide. */
export function fist(pen, x, y, skin, { turn = 0, size = 1, flip = false, rim } = {}) {
  return pen.g(`translate(${x} ${y}) rotate(${turn}) scale(${flip ? -size : size} ${size})`,
    pen.solid(soft([[-20, -12], [-8, -19], [10, -18], [21, -9], [21, 9], [11, 18], [-10, 18], [-20, 9]]), { base: skin.base, shade: skin.shade, by: [9, 6], rim, edge: [3, 2] },
      pen.l('M-8 18Q-10 8-6-1M3 18Q2 8 4-1M12 16Q12 8 13 0', skin.shade, 2.6)),
    pen.solid(limb([[-17, 2, 13], [-6, -7, 13], [7, -7, 11]], 4), { base: skin.base, shade: skin.shade, by: [2, 5] }));
}

/** An open hand seen from the side, fingers together, pointing along +x. */
export function palm(pen, x, y, skin, { turn = 0, size = 1, flip = false } = {}) {
  return pen.g(`translate(${x} ${y}) rotate(${turn}) scale(${flip ? -size : size} ${size})`,
    pen.solid(soft([[-18, -12], [0, -15], [22, -12], [42, -5], [43, 2], [26, 7], [8, 13], [-16, 12]]), { base: skin.base, shade: skin.shade, by: [0, 8] },
      pen.l('M14-3L40-1M12 4L30 4', skin.shade, 2.2)),
    pen.solid(limb([[-10, -8, 12], [4, -19, 11], [14, -23, 9]], 4), { base: skin.base, shade: skin.shade, by: [2, 4] }));
}

/** A sleeve or arm: `points` are `[x, y, width]`. */
export const sleeve = (pen, points, cloth, ...inside) => pen.solid(limb(points), { by: [12, 6], ...cloth }, ...inside);

/** Collars and the like: a flat piece with its shadow. */
export const piece = (pen, points, cloth, ...inside) => pen.solid(poly(points), { by: [8, 3], edge: [3, 1], ...cloth }, ...inside);

/** Trunk of the body from the shoulders to under the picture's edge. `w`: half the shoulders, `h`: half the hips. */
export function trunk(pen, w, h, cloth, ...inside) {
  return pen.solid(soft([[-26, 32, 1], [-w * 0.62, 43], [-w, 68], [-w * 0.98, 150], [-h, 250], [-h * 1.06, 420, 1], [h * 1.06, 420, 1], [h, 250], [w * 0.98, 150], [w, 68], [w * 0.62, 43], [26, 32, 1]]),
    { by: [w * 0.55, 0], ...cloth }, ...inside);
}

export { box, limb, poly, soft };
