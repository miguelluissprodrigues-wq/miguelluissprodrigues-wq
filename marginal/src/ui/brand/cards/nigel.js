/** Nigel "o Inglês" Ashdown on the marina pontoon at dusk; masts, and the blue-banded lighthouse behind him. */
import { INK as I } from '../palette.js';
import { SKIN, face, fist, head, neck, piece, sleeve, trunk } from '../people.js';
import { box, glitter, gulls, houses, poly, ripples, sky, soft, sun } from '../scenery.js';

function yacht(pen, x, y, k, hull) {
  return pen.g(`translate(${x} ${y}) scale(${k})`,
    pen.p(box(-3, -330, 6, 310), I.cream) + pen.l('M0-326L-112-22M0-326L132-34M-46-190H46', I.cream, 1.8),
    pen.p('M-104-46H10Q6-62-10-64H-86Q-104-62-104-46Z', I.cobalt) + pen.p('M-60-36H70L50-54H-40Z', I.rose),
    pen.solid('M-126-36H140Q116-4 92 4H-108Q-122-10-126-36Z', { base: hull, shade: I.plum, by: [0, 16] }, pen.p('M-140-26H160V-20H-140Z', I.cobalt)));
}

export default function nigel(pen) {
  const far = sky(pen, [[0, I.deep], [90, I.violet], [180, I.plum], [255, I.ember], [318, I.coral], [372, I.amber]]) + sun(pen, 612, 420, 60, I.cream, I.amber)
    + pen.p('M340 150q120-16 250-8t200-8 60 10q-140 12-260 10t-250-4ZM900 214q120-12 230-6t240-6v10q-160 12-260 10t-210-8Z', I.coral, 'opacity=".7"')
    // the point with its lighthouse: a square white tower with blue bands and a red lamp house
    + pen.p('M920 440Q950 408 1010 404T1120 388T1360 380V460H920Z', I.plum) + houses(pen, [[1090, 402, 90, 56, 1], [1190, 398, 120, 70, 2]], { wall: I.rose, shade: I.ember, roof: I.plum, roofShade: I.violet, glass: I.amber })
    + pen.p(poly([[1012, 412], [1018, 236], [1070, 236], [1076, 412]]), I.cream) + pen.p(poly([[1052, 412], [1054, 236], [1070, 236], [1076, 412]]), I.rose)
    + pen.p('M1016.900 268H1071L1072 300H1016ZM1014.700 332H1073L1074 364H1013.500Z'.replace(/(\.\d)00/g, '$1'), I.cobalt) + pen.p(box(1006, 226, 76, 11), I.deep) + pen.p(box(1026, 192, 36, 34), I.amber) + pen.p('M1020 194Q1044 160 1068 194Z', I.ember) + pen.l('M1044 178V158', I.ember, 4);
  const middle = pen.p(box(-60, 430, 1420, 340), I.plum) + pen.p('M-60 486q240-14 480 0t480-4 460 4V770H-60Z', I.violet) + glitter(pen, 612, 436, 150, I.amber, 2)
    + ripples(pen, 0, 520, 450, 560, I.coral, 9) + ripples(pen, 900, 1280, 450, 540, I.coral, 7, 5)
    + yacht(pen, 330, 520, 0.95, I.rose) + yacht(pen, 520, 492, 0.72, I.cream) + yacht(pen, 1180, 548, 1.12, I.cream)
    + pen.p('M560 760L700 556H1000L1230 760Z', I.earth) + pen.p('M700 556H1000L1010 566H692Z', I.gold) + pen.l('M680 586H1026M650 624H1072M612 672H1128', I.brick, 5) + pen.p(box(664, 520, 18, 70, 5) + box(1030, 520, 18, 70, 5), I.night) + pen.p(box(660, 514, 26, 10, 4) + box(1026, 514, 26, 10, 4), I.rose);
  const s = SKIN.fair;
  const blazer = { base: I.deep, shade: I.navy, rim: I.coral, edge: [5, 2] };
  const figure = pen.g('translate(800 392) scale(1.24)',
    trunk(pen, 106, 88, blazer, pen.p('M-34 36L0 190L34 36Z', I.cream), pen.p('M0 190L34 36L14 40Z', I.rose)), neck(pen, s, 23, 40),
    // cravat, lapels, buttons, pocket square
    pen.solid(soft([[-30, 26, 1], [30, 26, 1], [25, 62], [12, 104], [-12, 104], [-25, 62]]), { base: I.ember, shade: I.plum, by: [16, 0] }, pen.p([[-10, 42], [6, 50], [-4, 66], [8, 76], [-8, 84]].map(([x, y]) => `M${x - 3} ${y}a3 3 0 1 0 6 0a3 3 0 1 0-6 0Z`).join(''), I.amber)),
    piece(pen, [[-30, 30], [-56, 48], [-62, 92], [-44, 98], [-4, 196], [-4, 172]], { ...blazer, base: I.cobalt }), piece(pen, [[30, 30], [56, 48], [62, 92], [44, 98], [4, 196], [4, 172]], { base: I.navy }),
    pen.c(-26, 214, 7, I.ochre) + pen.c(-26, 254, 7, I.ochre) + pen.c(24, 214, 7, I.ochre) + pen.c(24, 254, 7, I.ochre), pen.p('M56 120l12-16 10 10 12-8 4 18Z', I.cream),
    face(pen, head(pen, { skin: s, rim: I.amber, jaw: 'thin', eyes: 'narrow', mouth: 'smirk', old: true, brow: I.silver, browUp: 3, iris: I.cobalt }, pen.c(-26, -52, 11, I.coral, 'opacity=".3"')),
    pen.p('M-2-41Q-20-46-34-30Q-20-28-4-31Q-1-32 2-31Q18-28 32-31Q18-46-2-41Z', I.silver) + pen.p('M2-41Q18-45 32-31Q18-28 2-31Z', I.silverShade),
    pen.p('M-46-54Q-52-80-46-104L-38-104Q-40-84-40-62Z', I.silver) + pen.p('M46-54Q52-80 46-104L38-104Q40-84 40-62Z', I.silverShade),
    // panama
    pen.solid(soft([[-44, -112], [-42, -150], [-30, -178], [-6, -170], [10, -180], [34, -174], [43, -148], [44, -112]]), { base: I.cream, shade: I.rose, by: [34, 0], rim: I.amber, edge: [4, 3] }, pen.p('M-60-134Q0-120 60-134V-110H-60Z', I.navy)),
    pen.solid('M-88-112Q-50-124 0-122T88-116Q92-108 70-104Q30-98-10-98T-78-102Q-94-106-88-112Z', { base: I.cream, shade: I.rose, by: [60, 0], rim: I.amber, edge: [2, 4] })),
    // his grandfather's ledger under the arm
    pen.g('translate(92 176) rotate(-12)', pen.solid(box(-40, -52, 92, 118, 5), { base: I.brick, shade: I.plum, by: [30, 0] }, pen.p(box(-30, -40, 46, 26, 2), I.gold)), pen.p(box(-36, 62, 86, 7), I.cream)),
    sleeve(pen, [[94, 84, 58], [134, 164, 54], [128, 206, 46]], { base: I.navy, shade: I.night }), sleeve(pen, [[128, 204, 44], [96, 236, 40], [64, 240, 34]], { base: I.navy, shade: I.night }), pen.p(poly([[66, 222], [50, 224], [52, 256], [68, 256]]), I.cream), fist(pen, 38, 240, s, { size: 0.95, flip: true }),
    // a glass raised
    sleeve(pen, [[-94, 86, 58], [-140, 164, 54], [-144, 190, 46]], blazer), sleeve(pen, [[-144, 190, 44], [-150, 140, 38], [-140, 98, 32]], blazer), pen.p(poly([[-156, 100], [-124, 96], [-124, 84], [-156, 88]]), I.cream), fist(pen, -139, 66, s, { size: 0.95, rim: I.amber }),
    pen.solid('M-164-6H-114L-120 58H-158Z', { base: I.sky, shade: I.cobaltLight, by: [12, 0] }, pen.p('M-170 14H-110V60H-170Z', I.amber), pen.p(box(-152, 8, 16, 16, 3) + box(-136, 20, 15, 15, 3), I.cream)));
  const light = gulls(pen, [[470, 236, 1.2], [420, 196, 0.8], [960, 150, 1]], I.rose);
  return { far, middle, figure, light };
}
