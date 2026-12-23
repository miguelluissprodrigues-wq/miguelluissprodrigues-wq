/** Postage stamps of our own for the title pictures: a small motif, a value, the name of the town, a postmark. */
import { INK as I } from './palette.js';
import { Pen, box } from './draw.js';
import { letters } from './letters.js';
import { palmTree } from './scenery.js';
import { fish } from './cards/tico.js';

const [W, H] = [96, 116];

/** Paper with a perforated edge. */
const PAPER = (() => {
  const [nx, ny, r] = [9, 11, 2.6];
  const [sx, sy] = [(W - 8) / nx, (H - 6) / ny];
  const run = (n, step, dx, dy) => Array.from({ length: n }, () => {
    const a = (step - 2 * r) / 2;
    return `l${dx * a} ${dy * a}a${r} ${r} 0 0 0 ${dx * 2 * r} ${dy * 2 * r}l${dx * a} ${dy * a}`;
  }).join('');
  return `M4 3${run(nx, sx, 1, 0)}${run(ny, sy, 0, 1)}${run(nx, sx, -1, 0)}${run(ny, sy, 0, -1)}Z`.replace(/(\.\d\d)\d+/g, '$1');
})();

/** Motifs in a field of 72 × 74. */
const MOTIFS = {
  tico: (p) => p.p(box(0, 0, 72, 74), I.rose) + p.p('M0 48q12-8 24 0t24 0 24 0V74H0Z', I.turquoise) + p.p('M0 60q12-8 24 0t24 0 24 0V74H0Z', I.cobalt) + fish(p, 36, 32, -18, 0.62),
  graca: (p) => p.p(box(0, 0, 72, 74), I.turquoise) + p.p('M16 34H50V48Q50 60 40 60H26Q16 60 16 48Z', I.white) + p.l('M50 38q12 0 9 9t-12 6', I.white, 4) + p.p(box(10, 62, 46, 4, 2), I.cream) + p.l('M26 28q-6-6 0-12M38 28q-6-6 0-12', I.cream, 3),
  bia: (p) => p.p(box(0, 0, 72, 74), I.coral)
    + [0, 45, 90, 135].map((a) => p.g(`rotate(${a} 36 37)`, p.p(box(30, 8, 12, 58, 2), I.navy))).join('') + p.c(36, 37, 21, I.navy) + p.c(36, 37, 9, I.coral),
  rocha: (p) => p.p(box(0, 0, 72, 74), I.cobaltLight) + p.c(36, 34, 24, I.cobalt) + p.c(36, 34, 19, I.white) + p.l('M36 34V21M36 34L46 38', I.black, 3.5) + p.p(box(33, 58, 6, 16), I.cobalt),
  iris: (p) => p.p(box(0, 0, 72, 74), I.navy) + p.c(24, 24, 12, I.cream) + p.c(29, 21, 11, I.navy) + palmTree(p, 46, 70, 40, 22, { trunk: I.magenta, dark: I.magenta, light: I.coral }) + p.p('M0 62H72V74H0Z', I.teal),
  fortunata: (p) => p.p(box(0, 0, 72, 74), I.white) + p.p('M36 6L66 37 36 68 6 37ZM36 18L18 37 36 56 54 37Z', I.cobalt, 'fill-rule="evenodd"') + p.p('M36 25l4 8 8 4-8 4-4 8-4-8-8-4 8-4Z', I.ochre) + p.p('M0 0H18Q16 16 0 18ZM72 0V18Q56 16 54 0ZM0 74V56Q16 58 18 74ZM72 74H54Q56 58 72 56Z', I.cobaltLight),
  salvaterra: (p) => p.p(box(0, 0, 72, 74), I.gold) + p.c(50, 22, 11, I.coral) + palmTree(p, 28, 70, 46, 24) + p.p('M0 64H72V74H0Z', I.leaf),
  nigel: (p) => p.p(box(0, 0, 72, 74), I.plum) + p.p('M0 54H72V74H0Z', I.violet) + p.p('M27 64L30 24H42L45 64Z', I.cream) + p.p('M29.4 32H42.6L43.2 40H28.8ZM28.2 48H43.8L44.4 56H27.6Z', I.cobalt) + p.p(box(31, 14, 10, 10), I.amber) + p.p('M28 14L36 6 44 14Z', I.ember) + p.p('M42 16L72 6V26L42 22ZM30 16L0 6V26L30 22Z', I.amber, 'opacity=".45"'),
  caixao: (p) => p.p(box(0, 0, 72, 74), I.deep) + p.c(52, 40, 10, I.cream) + p.p('M0 14H72V28H0Z', I.night) + p.p('M0 14H72V17H0Z', I.magenta) + p.p(box(10, 28, 11, 46) + box(44, 28, 11, 46), I.night) + p.p(box(10, 28, 3, 46) + box(44, 28, 3, 46), I.coral),
  quintela: (p) => p.p(box(0, 0, 72, 74), I.magenta) + p.c(26, 44, 18, I.amber) + p.p('M0 56H72V74H0Z', I.plum) + p.l('M50 64V14M20 20H66M50 8L20 20M50 8L66 20M28 20V34', I.night, 3.5) + p.p(box(23, 34, 10, 7), I.night),
};
const VALUES = { tico: '5', graca: '10', rocha: '25', iris: '80', bia: '15', fortunata: '30', salvaterra: '100', nigel: '50', caixao: '13', quintela: '85' };

/** @param {string} id of a card @returns {string} an `<svg>` of 96 × 116 units; its box sizes it */
export function stamp(id) {
  if (!MOTIFS[id]) throw new RangeError('no such card: ' + id);
  const p = new Pen('st-' + id);
  return `<svg viewBox="0 0 ${W} ${H}" aria-hidden="true">${p.p(PAPER, I.navy, 'opacity=".35" transform="translate(2 3)"')}${p.p(PAPER, I.cream)}`
    + p.g('translate(12 11)', p.clip(box(0, 0, 72, 74), MOTIFS[id](p)))
    + letters(VALUES[id], { x: 12, y: 91, height: 15, fill: I.cobalt, gap: 12 }) + letters('CASCAIS', { x: 46.5, y: 95.5, height: 10.5, fill: I.cobalt, gap: 14 })
    + p.l('M2 74q10-6 20 0t20 0M2 82q10-6 20 0t20 0M2 90q10-6 20 0t20 0', I.black, 1.6, 'opacity=".5"') + p.c(16, 82, 17, 'none', `stroke="${I.black}" stroke-width="1.6" opacity=".5"`)
    + '</svg>';
}
