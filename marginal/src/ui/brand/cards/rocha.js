/** Inspetora Teodora Rocha in front of the station at Cascais, her badge up, a patrol car behind her. */
import { INK as I } from '../palette.js';
import { SKIN, face, fist, head, neck, piece, sleeve, trunk } from '../people.js';
import { box, cloud, houses, palmTree, poly, sideCar, sky, soft } from '../scenery.js';

export default function rocha(pen) {
  const far = sky(pen, [[0, I.turquoise], [130, I.sky], [250, I.cream]]) + cloud(pen, 560, 170, 0.9, I.white) + cloud(pen, 1080, 120, 1.1, I.white)
    + houses(pen, [[-30, 440, 130, 150, 1], [100, 440, 120, 190, 2], [1120, 440, 120, 210, 1], [1236, 440, 110, 170, 2]], { shade: I.sky });
  // the terminus: a long low hall, its canopy on slim columns, the clock over the door
  const station = pen.p(box(200, 300, 940, 160), I.cream) + pen.p(box(200, 300, 940, 14), I.shade) + pen.p([240, 312, 384, 456, 900, 972, 1044].map((x) => box(x, 372, 48, 88, 3)).join(''), I.deep) + pen.p([240, 312, 384, 456, 900, 972, 1044].map((x) => `M${x} 420l48-40v14l-48 40Z`).join(''), I.cobaltLight, 'opacity=".5"')
    + pen.solid('M540 460V262L690 206L840 262V460Z', { base: I.white, shade: I.sky, by: [60, 0] }, pen.p(box(580, 356, 220, 104), I.deep)) + pen.p('M524 270L690 206L856 270V256L690 190L524 256Z', I.terracotta)
    + pen.c(600, 302, 34, I.cobalt) + pen.c(600, 302, 27, I.white) + pen.l('M600 302V284M600 302L613 308', I.black, 4)
    + pen.p('M180 346H1160L1146 366H194Z', I.cobalt) + pen.p('M180 346H1160V351H180Z', I.cobaltLight) + pen.p([230, 370, 510, 870, 1010, 1120].map((x) => box(x, 366, 9, 96)).join(''), I.slate);
  const patrol = sideCar(pen, 'saloon', 1010, 640, 1.5, { body: I.white, shade: I.cobaltLight, rim: I.white,
    extra: pen.p('M-190-82H190V-56H-190Z', I.cobalt) + pen.p(Array.from({ length: 20 }, (_, i) => box(-190 + i * 20, i % 2 ? -82 : -69, 20, 13)).join(''), I.navy) });
  const middle = station + palmTree(pen, 330, 480, 250, 96) + pen.p(box(-60, 458, 1420, 310), I.shade) + pen.p('M-60 458H1360V470H-60Z', I.cream) + pen.p('M-60 540H1360V760H-60Z', I.slate) + pen.p('M-60 540H1360V550H-60Z', I.cream)
    + pen.p([40, 220, 400, 1180].map((x) => `M${x} 646h110l-14 14h-110Z`).join(''), I.cream)
    + pen.p(box(964, 412, 76, 16, 7), I.slate) + pen.p(box(966, 402, 36, 22, 8), I.lamp) + pen.p(box(1002, 402, 36, 22, 8), I.cobalt) + patrol;
  const s = SKIN.tan;
  const coat = { base: I.gold, shade: I.earth, rim: I.cream, edge: [5, 2] };
  const figure = pen.g('translate(780 380) scale(1.25)',
    face(pen, pen.solid(soft([[-44, -100], [-54, -50], [-46, -14], [0, 0], [46, -14], [54, -50], [44, -100]]), { base: I.hair, shade: I.black })),
    trunk(pen, 104, 88, coat, pen.p('M-34 34L0 200L34 34Z', I.white), pen.p('M0 200L34 34H8Z', I.sky), pen.l('M0 200V420', I.earth, 4)), neck(pen, s, 21, 54),
    piece(pen, [[-22, 40], [-36, 32], [-46, 64], [-14, 84], [0, 78]], { base: I.white, shade: I.sky }), piece(pen, [[22, 40], [36, 32], [46, 64], [14, 84], [0, 78]], { base: I.sky }),
    pen.p('M-6 80H6L9 160L0 174L-9 160Z', I.cobalt) + pen.p('M0 80H6L9 160L0 174Z', I.deep),
    piece(pen, [[-34, 28], [-70, 42], [-86, 96], [-54, 100], [-62, 116], [-6, 226], [-2, 196]], { ...coat, base: I.sand, shade: I.gold }), piece(pen, [[34, 28], [70, 42], [86, 96], [54, 100], [62, 116], [6, 226], [2, 196]], { base: I.earth }),
    pen.p('M-100 250H100L102 282H-102Z', I.earth) + pen.p(box(-18, 246, 36, 40, 4), I.brick) + pen.p(box(-10, 254, 20, 24, 2), I.gold) + [-56, 56].map((x) => pen.c(x, 226, 6, I.brick)).join(''),
    sleeve(pen, [[92, 84, 56], [126, 160, 56], [130, 240, 52], [124, 330, 48]], { base: I.earth, shade: I.brick }), pen.p('M76 74l40-8 6 14-42 10Z', I.gold),
    // the badge held up
    sleeve(pen, [[-92, 84, 56], [-140, 160, 54], [-142, 186, 48]], coat), sleeve(pen, [[-142, 186, 46], [-146, 134, 42], [-134, 92, 36]], coat), pen.p(poly([[-154, 100], [-116, 92], [-114, 80], [-152, 86]]), I.white),
    pen.solid(box(-176, -40, 82, 104, 9), { base: I.black, shade: I.night, by: [16, 6], rim: I.earth, edge: [4, 3] }, pen.p(box(-168, 6, 66, 1), I.slate),
      pen.solid('M-135-32Q-122-24-107-26Q-104 8-135 24Q-166 8-163-26Q-148-24-135-32Z', { base: I.ochre, shade: I.earth, by: [14, 0], rim: I.cream, edge: [3, 2] }), pen.c(-135, -6, 14, I.cobalt), pen.p('M-135-17l3 8 8 0-6 5 2 8-7-5-7 5 2-8-6-5 8 0Z', I.cream)),
    fist(pen, -134, 74, s, { size: 0.98, rim: I.cream }),
    face(pen, head(pen, { skin: s, rim: I.cream, jaw: 'woman', eyes: 'open', mouth: 'flat', lip: I.ember, brow: I.hair, browUp: 0, frown: 3, iris: I.pine }),
      pen.solid(soft([[-46, -62, 1], [-52, -98], [-42, -136], [-10, -158], [26, -156], [48, -130], [53, -96], [46, -62, 1], [42, -98], [24, -120], [6, -128], [-22, -112], [-38, -92]]), { base: I.hair, shade: I.black, rim: I.earth, edge: [4, 4] }, pen.p('M4-160Q-20-146-30-106L-20-114Q-8-140 12-156Z', I.slate), pen.l('M14-150Q34-140 42-112', I.slate, 3)),
      pen.c(-46, -46, 4, I.ochre) + pen.c(46, -46, 4, I.earth)));
  const light = pen.c(984, 412, 62, I.lamp, 'opacity=".22"') + pen.c(984, 412, 34, I.cobaltLight, 'opacity=".3"') + pen.l('M944 384l-22-16M984 372v-26M1024 384l22-16', I.lamp, 6);
  return { far, middle, figure, light };
}
