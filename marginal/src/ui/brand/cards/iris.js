/** Íris Valadão and her coupé on the Marginal at night: signs in coral and teal, their light on the wet road. */
import { INK as I } from '../palette.js';
import { letters } from '../letters.js';
import { SKIN, face, head, neck, piece, sleeve, trunk } from '../people.js';
import { box, houses, limb, palmTree, sky, soft } from '../scenery.js';

/** Her coupé from the front, wide and low; ground at y = 0. */
function coupe(pen) {
  const half = (k) => pen.g(`scale(${k} 1)`, pen.p(box(120, -46, 52, 50, 8), I.black),
    pen.p('M92-96L178-84Q176-70 160-68L104-74Z', I.night), pen.p('M104-90L170-81Q166-73 156-73L110-79Z', I.cream), pen.p('M100-30H150V-18H94Z', I.night), pen.p('M108-60Q150-60 172-62V-56Q150-54 106-54Z', I.coral));
  return pen.p('M-84-146Q-70-182-54-184H54Q70-182 84-146L128-104H-128Z', I.violet) + pen.p('M-76-142Q-62-172-50-174H50Q62-172 76-142L104-108H-104Z', I.night) + pen.p('M-60-150Q-54-166-46-168H-6L-52-108H-90Z', I.plum)
    + pen.solid('M-188-70Q-190-98-150-110Q-80-122 0-122T150-110Q190-98 188-70V-34Q188-10 168-8H-168Q-188-10-188-34Z', { base: I.magenta, shade: I.plum, by: [0, 44], rim: I.coral, edge: [0, 6] },
      pen.l('M-70-120L-44-66H44L70-120', I.plum, 4), pen.p('M-78-48H78L66-16H-66Z', I.night), pen.l('M-72-38H72M-70-27H70', I.violet, 3))
    + half(1) + half(-1);
}

export default function iris(pen) {
  const far = sky(pen, [[0, I.night], [150, I.navy], [270, I.deep], [350, I.violet]])
    + pen.p([[90, 60], [210, 130], [380, 50], [470, 160], [660, 60], [720, 130], [860, 50], [930, 130], [1090, 60], [1230, 110], [300, 200], [1000, 190]].map(([x, y]) => box(x, y, 4, 4, 2)).join(''), I.cobaltLight)
    + pen.c(566, 108, 42, I.cream) + pen.c(584, 99, 39, I.night)
    // the towns across the bay, their lights in the water
    + pen.p('M-60 372Q80 330 220 342T470 356 700 380V420H-60Z', I.navy) + pen.p([-20, 24, 60, 96, 120, 168, 204, 240, 288, 330, 372, 410, 462, 500, 548, 590].map((x, i) => box(x, 372 + ((i * 7) % 5) * 5, 6, 5, 2)).join(''), I.amber)
    + pen.p(box(-60, 402, 800, 110), I.deep) + pen.p([-20, 60, 120, 204, 288, 372, 462, 548].map((x, i) => box(x, 412, 5, 34 + ((i * 13) % 30), 2)).join(''), I.amber, 'opacity=".6"') + pen.p([24, 168, 330, 500].map((x) => box(x, 416, 5, 46, 2)).join(''), I.coral, 'opacity=".7"');
  const sign = (x, y, text, h, fill, w) => pen.p(box(x, y, w, h + 30, 8), I.night) + pen.l(box(x + 6, y + 6, w - 12, h + 18, 6), fill, 3.5) + letters(text, { x: x + w / 2, y: y + 15, height: h, fill, gap: 14, centre: true });
  const street = houses(pen, [[930, 500, 130, 190, 0], [1060, 500, 110, 250, 0], [1170, 500, 160, 210, 0]], { wall: I.violet, shade: I.navy, glass: I.gold })
    + pen.p('M930 500V310H1360V500Z', I.night, 'opacity=".18"') + sign(948, 250, 'HOTEL', 34, I.teal, 128) + sign(1078, 296, 'BAR', 40, I.coral, 98) + sign(1184, 312, 'PRAIA', 30, I.teal, 112)
    + pen.p(box(930, 494, 430, 8), I.magenta);
  const lamp = (x, y, k) => pen.g(`translate(${x} ${y}) scale(${k})`, pen.p(box(-4, -210, 8, 210), I.night), pen.l('M0-206Q4-232 40-232', I.night, 7), pen.c(46, -224, 30, I.amber, 'opacity=".25"'), pen.p('M30-232H64L58-220H36Z', I.cream));
  const wet = (x, w, fill, o, y = 512) => pen.p(`M${x} ${y}h${w}l${(x - 640) * 0.18} 220h${-w * 1.3}Z`, fill, `opacity="${o}"`);
  const middle = palmTree(pen, 640, 500, 230, 92, { trunk: I.night, dark: I.night, light: I.tealDark, rim: I.teal }) + palmTree(pen, 1140, 520, 370, 124, { trunk: I.night, dark: I.night, light: I.plum, rim: I.magenta }) + street
    + pen.p('M-60 462L700 484V516L-60 540Z', I.cobalt) + pen.p('M-60 462L700 484V490L-60 472Z', I.cobaltLight)
    + pen.p('M-60 536L700 506H1360V760H-60Z', I.night) + wet(948, 100, I.teal, 0.4) + wet(1080, 90, I.coral, 0.42) + wet(1190, 90, I.teal, 0.3) + wet(300, 60, I.amber, 0.22, 530) + wet(560, 60, I.amber, 0.22, 516)
    + pen.p('M-60 640L520 560L560 562L-60 668Z', I.cream, 'opacity=".55"') + pen.p([[60, 700, 200], [320, 610, 160], [420, 690, 230], [900, 690, 260], [980, 580, 150], [700, 720, 300]].map(([x, y, w]) => box(x, y, w, 5, 2)).join(''), I.navy)
    + lamp(300, 536, 1) + lamp(560, 510, 0.72)
    + pen.p('M560 726L-60 700V740H560ZM1090 726L1360 706V740Z', I.cream, 'opacity=".16"') + pen.g('translate(1088 690) scale(1.16)', pen.e(0, 4, 200, 14, I.black), coupe(pen), pen.c(-138, -80, 44, I.cream, 'opacity=".22"'), pen.c(138, -80, 44, I.cream, 'opacity=".22"'));
  const s = SKIN.brown;
  const leather = { base: I.slate, shade: I.night, rim: I.teal, edge: [6, 3] };
  const figure = pen.g('translate(772 376) scale(1.26)',
    // a mane of black hair, lit coral from the signs on its far side
    face(pen, pen.solid(soft([[-40, -128], [-72, -86], [-66, -40], [-88, 6], [-78, 50], [-98, 96], [-62, 142], [0, 120], [70, 150], [112, 104], [92, 50], [104, 2], [78, -44], [82, -92], [44, -132]]), { base: I.black, shade: I.plum, by: [20, 0], rim: I.tealDark, edge: [5, 3] }), pen.l('M81-90Q80-60 78-44Q100-10 104 2Q100 30 92 50Q110 80 111 102', I.coral, 5)),
    trunk(pen, 98, 74, leather, pen.p('M-30 34L0 210L30 34Z', I.magenta), pen.p('M0 210L30 34H12Z', I.plum)), neck(pen, s, 20, 56),
    pen.l('M-24 52Q0 82 24 52', I.amber, 3) + pen.c(0, 70, 5, I.amber),
    piece(pen, [[-26, 28], [-62, 44], [-74, 86], [-48, 92], [-8, 210], [-2, 190]], { base: I.smoke, shade: I.slate, rim: I.teal }), piece(pen, [[26, 28], [62, 44], [74, 86], [48, 92], [8, 210], [2, 190]], { base: I.slate, shade: I.night }),
    sleeve(pen, [[84, 82, 52], [118, 152, 52], [110, 204, 48]], { base: I.slate, shade: I.night }), pen.l('M106 66Q138 110 144 156Q144 200 126 224', I.coral, 5),
    sleeve(pen, [[108, 200, 44], [50, 196, 42], [-34, 172, 36]], { base: I.slate, shade: I.night, by: [0, 16] }),
    sleeve(pen, [[-84, 82, 52], [-122, 152, 52], [-112, 210, 48]], leather),
    // her far hand lies on the near arm, the near one is tucked away
    [[-66, 144, -104, 130], [-64, 156, -108, 145], [-62, 168, -108, 160], [-60, 180, -104, 174]].map(([x, y, u, v]) => pen.solid(limb([[x, y, 15], [u, v, 12]], 3), { base: s.base, shade: s.shade, by: [0, 5], rim: I.teal, edge: [2, 1] })), pen.solid(soft([[-72, 136], [-44, 146], [-32, 166], [-44, 188], [-66, 186]]), { base: s.base, shade: s.shade, by: [0, 10] }), pen.p('M-46 144L-32 146V190L-48 190Q-40 166-46 144Z', I.night),
    sleeve(pen, [[-112, 208, 46], [-40, 222, 42], [56, 200, 34]], { ...leather, by: [0, 16] }), sleeve(pen, [[104, 164, 50], [112, 206, 46]], { base: I.slate, shade: I.night }), pen.l('M-26 210l8 26M-10 208l8 25', I.night, 3),
    face(pen, head(pen, { skin: s, rim: I.teal, jaw: 'woman', eyes: 'narrow', mouth: 'smirk', lip: I.magenta, brow: I.black, browUp: 1, ears: false }, pen.p('M-36-84Q-20-96-4-82L-8-80Q-20-90-34-81ZM40-84Q24-96 8-82L12-80Q24-90 38-81Z', I.plum)),
      // parted on the lit side and swept over
      pen.solid(soft([[-42, -56, 1], [-62, -84], [-60, -126], [-30, -162], [14, -172], [56, -152], [74, -108], [66, -48, 1], [48, -78], [40, -108], [10, -128], [-18, -142], [-30, -116], [-42, -92]]), { base: I.black, shade: I.violet, by: [16, 0], rim: I.teal, edge: [5, 5] }, pen.l('M-16-146Q22-150 46-118M-8-156Q32-158 58-116M-24-148Q-44-128-50-100', I.violet, 4)),
      pen.l('M-44-46v10M46-46v10', I.amber, 3), pen.p('M-44-36l7 14-7 14-7-14ZM46-36l7 14-7 14-7-14Z', I.amber)));
  const light = pen.p([[1010, 300], [1126, 330], [1240, 338]].map(([x, y], i) => `M${x - 74} ${y}a74 ${50 - i * 4} 0 1 0 148 0a74 ${50 - i * 4} 0 1 0-148 0Z`).join(''), I.teal, 'opacity=".07"');
  return { far, middle, figure, light };
}
