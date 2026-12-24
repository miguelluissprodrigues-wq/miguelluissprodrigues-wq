/** Dona Fortunata "a Madrinha" at her window in the old town, a biscuit tin of other people's savings on the sill. */
import { INK as I } from '../palette.js';
import { SKIN, face, fist, head, neck, sleeve, trunk } from '../people.js';
import { box, soft } from '../scenery.js';

/** The wall: one azulejo of our own drawing, 80 × 80, laid as a pattern. */
function tiles(pen) {
  const id = pen.id + '-tile';
  return `<pattern id="${id}" width="80" height="80" patternUnits="userSpaceOnUse">`
    + pen.p('M40 8l32 32-32 32-32-32ZM40 19l-21 21 21 21 21-21Z', I.cobalt, 'fill-rule="evenodd"') + pen.p('M0 0h18q-2 16-18 18ZM80 0v18q-16-2-18-18ZM0 80v-18q16 2 18 18ZM80 80h-18q2-16 18-18Z', I.cobaltLight)
    + pen.p('M40 26l4 10 10 4-10 4-4 10-4-10-10-4 10-4Z', I.ochre) + pen.p('M0 0h80v1H1v79H0Z', I.sky) + '</pattern>' + pen.p(box(-60, -240, 1420, 1000), `url(#${id})`);
}

export default function fortunata(pen) {
  const far = pen.p(box(-60, -240, 1420, 1000), I.white) + tiles(pen) + pen.p('M-60-240H313L-60 420Z', I.deep, 'opacity=".22"') + pen.p('M1360 40L1020 760H1360Z', I.deep, 'opacity=".2"');
  const shutter = (x, k) => pen.g(`translate(${x} 0) scale(${k} 1)`, pen.solid(box(0, 86, 130, 500, 3), { base: I.turquoise, shade: I.tealDark, by: [22, 0], rim: I.teal, edge: [5, 4] },
    pen.l(Array.from({ length: 13 }, (_, i) => `M18 ${116 + i * 16}H110`).join(''), I.tealDark, 5), pen.l(Array.from({ length: 13 }, (_, i) => `M18 ${350 + i * 16}H110`).join(''), I.tealDark, 5)));
  const middle = shutter(516, -1) + shutter(1044, 1)
    + pen.p(box(494, 44, 572, 560), I.gold) + pen.p('M494 44H1066L1040 84H520Z', I.cream) + pen.p(box(1040, 44, 26, 560), I.earth)
    + pen.p(box(524, 84, 512, 520), I.plum) + pen.p(box(524, 84, 512, 60), I.night, 'opacity=".5"')
    // the room: a lamp, a saint's niche of our own, plates on the wall, lace
    + pen.c(616, 230, 78, I.amber, 'opacity=".25"') + pen.p('M584 236L600 196H632L648 236Z', I.amber) + pen.p(box(612, 236, 8, 70), I.earth)
    + pen.c(960, 218, 34, I.cream) + pen.c(960, 218, 24, I.cobaltLight) + pen.c(960, 218, 12, I.cobalt) + pen.c(966, 304, 26, I.cream) + pen.c(966, 304, 17, I.cobaltLight)
    + pen.p('M524 84H1036V104q-16 16-32 0t-32 0-32 0-32 0-32 0-32 0-32 0-32 0-32 0-32 0-32 0-32 0-32 0-32 0-32 0-32 0Z', I.cream);
  const s = SKIN.fair;
  const shawl = { base: I.slate, shade: I.black, rim: I.gold, edge: [5, 3] };
  const pot = (x, y, k, bloom) => pen.g(`translate(${x} ${y}) scale(${k})`, pen.p([[-34, -70], [-10, -96], [20, -88], [40, -64], [0, -66]].map(([a, b]) => `M${a - 24} ${b}a24 20 0 1 0 48 0a24 20 0 1 0-48 0Z`).join(''), I.pine), pen.p([[-30, -92], [2, -112], [30, -98], [46, -76], [-44, -72], [10, -80]].map(([a, b]) => `M${a - 11} ${b}a11 10 0 1 0 22 0a11 10 0 1 0-22 0Z`).join(''), bloom),
    pen.solid('M-36-52H36L28 0H-28Z', { base: I.terracotta, shade: I.brick, by: [24, 0] }), pen.p(box(-41, -58, 82, 13, 2), I.brick));
  const note = (x, y, a, fill) => pen.g(`translate(${x} ${y}) rotate(${a})`, pen.p(box(-15, -52, 30, 60, 2), fill), pen.p(box(-10, -47, 20, 50, 1), I.cream), pen.c(0, -24, 7, fill));
  const cat = pen.g('translate(948 566) scale(1.05)', pen.solid(soft([[-46, 0, 1], [-50, -36], [-28, -66], [4, -72], [28, -58], [40, -28], [40, 0, 1]]), { base: I.amber, shade: I.earth, by: [18, 0], rim: I.cream, edge: [3, 3] }, pen.l('M-6-72v18M8-70v16M22-62v14', I.brick, 5)), pen.l('M36-6Q74-2 78 26Q80 44 66 48', I.amber, 13),
    pen.solid(soft([[-62, -72], [-64, -106, 1], [-50, -96], [-34, -96], [-20, -106, 1], [-20, -72], [-30, -56], [-52, -56]]), { base: I.amber, shade: I.earth, by: [12, 0], rim: I.cream, edge: [3, 2] }), pen.l('M-54-78q5-5 10 0M-36-78q5-5 10 0M-44-68l3 3 3-3', I.hair, 2.6));
  const figure = pen.g('translate(772 372) scale(1.2)',
    trunk(pen, 116, 118, { ...shawl, base: I.plum, shade: I.night }), neck(pen, s, 25, 44),
    pen.solid(soft([[-30, 30, 1], [-96, 50], [-142, 110], [-156, 190], [-40, 176], [0, 116], [40, 176], [156, 190], [142, 110], [96, 50], [30, 30, 1], [0, 92]]), { ...shawl, by: [80, 0] },
      pen.l('M-146 176Q-90 178-44 160Q-16 130 0 98Q16 130 44 160Q90 178 146 176', I.magenta, 5), pen.p([[-104, 92], [-76, 130], [-118, 142], [-58, 84], [104, 92], [76, 130], [118, 142], [58, 84]].map(([x, y]) => `M${x} ${y - 9}l6 9-6 9-6-9Z`).join(''), I.coral)),
    pen.c(0, 108, 9, I.ochre) + pen.c(0, 108, 4, I.cream),
    face(pen, head(pen, { skin: s, rim: I.gold, jaw: 'round', eyes: 'smile', mouth: 'smirk', old: true, brow: I.silverShade, browUp: 3, ears: false }, pen.c(-30, -48, 12, I.coral, 'opacity=".35"')),
      // round spectacles low on the nose, white hair, a black headscarf tied under the chin
      pen.c(-20, -70, 16, 'none', `stroke="${I.ochre}" stroke-width="3.500"`.replace('.500', '.5')) + pen.c(22, -70, 16, 'none', `stroke="${I.ochre}" stroke-width="3.500"`.replace('.500', '.5')) + pen.l('M-4-72Q1-76 6-72', I.ochre, 3),
      pen.solid(soft([[-46, -76], [-46, -110], [-24, -136], [2, -140], [30, -134], [47, -108], [46, -76], [34, -106], [2, -118], [-32, -106]]), { base: I.white, shade: I.silverShade, by: [36, 0] }),
      pen.solid('M-44-60Q-52-104-26-126Q0-140 28-126Q54-104 46-60Q46-24 20 2L30 30Q8 40-16 30L-16 2Q-44-22-44-60ZM0-172Q-50-170-64-118Q-72-66-56-28Q-40 4-14 14L14 14Q42 4 58-28Q74-66 64-118Q50-170 0-172Z', { base: I.slate, shade: I.black, by: [40, 0], rim: I.gold, edge: [4, 4] }).replace('<path fill="' + I.slate + '"', `<path fill-rule="evenodd" fill="${I.slate}"`)));
  const sill = pen.p(box(470, 566, 620, 40, 3), I.cream) + pen.p(box(470, 566, 620, 8), I.white) + pen.p(box(486, 606, 588, 14), I.earth)
    + pot(548, 566, 1, I.coral)
    + note(716, 520, -16, I.pine) + note(748, 512, -4, I.brick) + note(782, 514, 10, I.cobalt) + note(812, 522, 20, I.pine)
    + pen.solid(box(690, 506, 150, 74, 8), { base: I.cobalt, shade: I.deep, by: [44, 0], rim: I.cobaltLight, edge: [5, 4] }, pen.p('M690 520H840V526H690ZM690 562H840V568H690Z', I.ochre), pen.p('M765 528l20 16-20 16-20-16Z', I.cream), pen.p('M765 535l11 9-11 9-11-9Z', I.coral)) + cat;
  const arms = pen.g('translate(772 372) scale(1.2)', sleeve(pen, [[-128, 118, 56], [-142, 156, 50], [-94, 172, 38]], { ...shawl, base: I.plum, shade: I.night }), fist(pen, -72, 156, s, { size: 0.95, rim: I.gold }), sleeve(pen, [[128, 118, 56], [142, 156, 50], [96, 172, 38]], { base: I.night, shade: I.black }), fist(pen, 72, 156, { base: s.shade, shade: I.brick }, { size: 0.95, flip: true }));
  const light = pen.p('M-60 760L390-240H550L150 760Z', I.gold, 'opacity=".22"') + pot(1130, 760, 1.5, I.magenta);
  return { far, middle, figure: pen.clip(box(-60, -60, 1420, 630), figure) + sill + arms, light };
}
