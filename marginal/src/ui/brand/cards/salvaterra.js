/** Dr. Bernardo "o Notas" Montemor (the file and its key keep an earlier surname) with his convertible at the Estoril gardens, a fan of old banknotes in his hand. */
import { INK as I } from '../palette.js';
import { SKIN, face, fist, head, neck, piece, sleeve, trunk } from '../people.js';
import { box, cloud, houses, palmTree, poly, sideCar, sky, soft } from '../scenery.js';

export default function salvaterra(pen) {
  const far = sky(pen, [[0, I.azure], [120, I.sky], [240, I.sand], [330, I.gold]]) + cloud(pen, 470, 200, 1, I.white) + cloud(pen, 980, 150, 0.8, I.white)
    + pen.p('M-60 420Q200 310 480 350T980 330T1360 380V480H-60Z', I.leaf) + houses(pen, [[60, 400, 110, 90, 2], [210, 384, 120, 100, 1], [1060, 384, 120, 110, 2], [1200, 392, 120, 90, 1]])
    // the long white hall at the head of the lawn
    + pen.p(box(360, 350, 560, 76), I.white) + pen.p(box(336, 338, 608, 14), I.cream) + pen.p(box(470, 312, 340, 28), I.sky) + pen.p([376, 424, 472, 520, 568, 616, 664, 712, 760, 808, 856].map((x) => box(x, 362, 36, 64)).join(''), I.cobalt) + pen.p([376, 424, 472, 520, 568, 616, 664, 712, 760, 808, 856].map((x) => box(x, 362, 36, 10)).join(''), I.deep);
  const hedge = (x, y, k) => pen.p(`M${x - 40 * k} ${y}Q${x - 40 * k} ${y - 70 * k} ${x} ${y - 74 * k}T${x + 40 * k} ${y}Z`, I.pine) + pen.p(`M${x + 4 * k} ${y}Q${x + 20 * k} ${y - 50 * k} ${x + 8 * k} ${y - 73 * k}Q${x + 40 * k} ${y - 62 * k} ${x + 40 * k} ${y}Z`, I.pineDark);
  const middle = pen.p('M-60 424H1360V640H-60Z', I.leaf) + pen.p('M560 424H720L1000 640H200Z', I.pine) + pen.p('M536 424H560L200 640H120ZM720 424H744L1090 640H1000Z', I.sand)
    // the fountain
    + pen.p('M576 480h128l26 24H550Z', I.cream) + pen.p('M590 484h100l14 12H576Z', I.turquoise) + pen.l('M640 486V430M640 446q-26-26-36 34M640 446q26-26 36 34M640 432q-10-14-20 6M640 432q10-14 20 6', I.white, 5)
    + palmTree(pen, 470, 470, 200, 66) + palmTree(pen, 340, 520, 300, 100) + palmTree(pen, 140, 590, 440, 150) + palmTree(pen, 830, 470, 200, 66) + palmTree(pen, 960, 520, 300, 100) + palmTree(pen, 1180, 590, 450, 150)
    + hedge(420, 540, 0.8) + hedge(280, 590, 1) + hedge(1010, 560, 0.9)
    + pen.p('M-60 630H1360V760H-60Z', I.shade) + pen.p('M-60 630H1360V640H-60Z', I.cream)
    + sideCar(pen, 'convertible', 1010, 690, 1.42, { body: I.ember, shade: I.plum, rim: I.rose, trim: I.cream, hub: I.cream });
  const s = SKIN.fair;
  const wool = { base: I.cream, shade: I.gold, rim: I.white, edge: [5, 2] };
  const figure = pen.g('translate(760 384) scale(1.24)',
    trunk(pen, 100, 80, wool, pen.p('M-36 34L0 230L36 34Z', I.white)), neck(pen, s, 21, 34),
    // waistcoat, watch chain, wing collar, bow tie
    pen.solid(poly([[-46, 60], [-24, 66], [0, 120], [24, 66], [46, 60], [44, 300], [-44, 300]]), { base: I.plum, shade: I.violet, by: [44, 0] }, pen.c(0, 150, 4, I.ochre), pen.c(0, 178, 4, I.ochre), pen.c(0, 206, 4, I.ochre), pen.l('M2 180Q20 206 40 190', I.amber, 3.5)),
    pen.p('M-26 40L-28 26L0 48L28 26L26 40L12 62L0 50L-12 62Z', I.white), pen.solid('M0 58L-30 42Q-36 58-30 76L0 62L30 76Q36 58 30 42Z', { base: I.ember, shade: I.plum, by: [28, 0] }), pen.p(box(-7, 50, 14, 17, 4), I.plum),
    piece(pen, [[-34, 30], [-62, 42], [-74, 92], [-48, 96], [-56, 110], [-30, 260], [-36, 100]], { ...wool, base: I.white, shade: I.sand }), piece(pen, [[34, 30], [62, 42], [74, 92], [48, 96], [56, 110], [30, 260], [36, 100]], { base: I.gold }),
    pen.c(-58, 104, 9, I.coral) + pen.c(-61, 101, 4, I.rose),
    sleeve(pen, [[88, 84, 52], [122, 158, 50], [126, 206, 46]], { base: I.gold, shade: I.earth }), sleeve(pen, [[126, 206, 42], [92, 240, 38], [58, 246, 32]], { base: I.gold, shade: I.earth }), fist(pen, 44, 246, s, { size: 0.9, flip: true }),
    // the notes
    sleeve(pen, [[-88, 84, 52], [-136, 160, 50], [-140, 184, 44]], wool), sleeve(pen, [[-140, 184, 42], [-146, 132, 36], [-136, 92, 30]], wool), pen.p(poly([[-154, 98], [-120, 92], [-119, 80], [-153, 85]]), I.white) + pen.c(-137, 91, 4, I.ochre),
    [-46, -26, -6, 14, 34].map((a, i) => pen.g(`translate(-136 62) rotate(${a})`, pen.solid(box(-21, -104, 42, 96, 2), { base: [I.leaf, I.rose, I.cobaltLight, I.gold, I.leaf][i], shade: [I.pine, I.terracotta, I.cobalt, I.earth, I.pine][i], by: [7, 0], rim: I.cream, edge: [3, 3] }, pen.p(box(-14, -97, 28, 82, 1), I.cream), pen.e(0, -58, 9, 13, [I.pine, I.brick, I.cobalt, I.earth, I.pine][i]), pen.p(box(-9, -90, 18, 5) + box(-9, -32, 18, 5), [I.pine, I.brick, I.cobalt, I.earth, I.pine][i])))),
    fist(pen, -136, 62, s, { size: 0.92, rim: I.cream }),
    face(pen, head(pen, { skin: s, rim: I.cream, jaw: 'thin', eyes: 'open', mouth: 'smirk', old: true, brow: I.silver, browUp: 5, iris: I.smoke }),
      pen.p('M0-38Q-14-43-26-34Q-14-33 0-35Q14-33 28-35Q16-43 0-38Z', I.silverShade),
      pen.solid(soft([[-41, -66, 1], [-48, -98], [-44, -128], [-22, -150], [10, -158], [38, -142], [47, -110], [42, -66, 1], [38, -104], [28, -122], [0, -132], [-26, -124], [-36, -102]]), { base: I.silver, shade: I.silverShade, by: [30, 0], rim: I.white, edge: [3, 4] }, pen.l('M-34-128Q-4-150 34-134M-38-116Q-8-142 38-122', I.silverShade, 2.6)),
      pen.c(-20, -78, 17, I.white, 'opacity=".22"') + pen.c(22, -78, 17, I.white, 'opacity=".16"') + pen.c(-20, -78, 17, 'none', `stroke="${I.ochre}" stroke-width="3.6"`) + pen.c(22, -78, 17, 'none', `stroke="${I.ochre}" stroke-width="3.6"`) + pen.l('M-3-80Q1-84 5-80M-37-80L-44-84M39-80L44-84', I.ochre, 3.2)));
  const light = pen.g('translate(560 640) rotate(-18)', pen.p(box(-16, -26, 32, 52, 2), I.leaf), pen.p(box(-11, -21, 22, 42, 1), I.cream), pen.c(0, 0, 7, I.pine)) + pen.g('translate(470 560) rotate(38)', pen.p(box(-13, -21, 26, 42, 2), I.rose), pen.p(box(-9, -17, 18, 34, 1), I.cream), pen.c(0, 0, 5, I.brick));
  return { far, middle, figure, light };
}
