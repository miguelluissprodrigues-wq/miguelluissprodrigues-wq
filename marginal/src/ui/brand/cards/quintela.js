/** Vasco Quintela above the bay in the last light, the plans of the next resort under his arm, cranes over the town. */
import { INK as I } from '../palette.js';
import { SKIN, face, fist, head, neck, piece, sleeve, trunk } from '../people.js';
import { box, glitter, houses, poly, ripples, sky, soft, sun } from '../scenery.js';

const crane = (pen, x, y, k, fill) => pen.g(`translate(${x} ${y}) scale(${k} ${Math.abs(k)})`, pen.l('M0 0V-230M-14 0V-218M-14-218L0-200L-14-182L0-164L-14-146L0-128L-14-110L0-92L-14-74L0-56L-14-38L0-20M-70-222H190M-7-262L190-222M-7-262L-70-222M-7-262V-218', fill, 5), pen.p(box(-70, -222, 34, 22), fill), pen.l('M140-222V-150', fill, 2.5), pen.p(box(126, -150, 28, 12), fill));

export default function quintela(pen) {
  const far = sky(pen, [[0, I.plum], [100, I.magenta], [190, I.coral], [275, I.amber], [345, I.gold]]) + sun(pen, 770, 292, 128, I.cream, I.amber)
    + pen.p('M-60 156q160-14 300-6t260-8 80 12q-160 14-320 10t-320-8ZM920 128q120-12 240-6t200-6v12q-160 12-260 10t-180-10Z', I.rose, 'opacity=".6"')
    + pen.p('M-60 380Q120 322 330 340T640 372H-60Z', I.plum);
  // the bay curves from the point round to the town
  const middle = pen.p(box(-60, 372, 1420, 400), I.ember) + pen.p('M-60 420q240-12 480 0t480-4 460 4V770H-60Z', I.magenta) + pen.p('M-60 500q240-12 480 0t480-4 460 4V770H-60Z', I.plum) + glitter(pen, 770, 380, 170, I.amber, 2) + ripples(pen, 0, 620, 390, 480, I.coral, 10)
    + pen.p('M1360 380H1010Q900 400 930 440Q1000 480 930 540Q820 600 600 612Q420 620 300 680L240 770H1360Z', I.gold) + pen.p('M1360 380H1040Q950 400 975 436Q1040 480 970 552Q860 620 640 636Q470 650 380 700L340 770H1360Z', I.pine) + pen.l('M1010 382Q904 402 934 440Q1000 480 932 538Q822 598 600 610Q420 618 300 678', I.cream, 7)
    + crane(pen, 1130, 420, 0.86, I.violet) + crane(pen, 1290, 440, -0.7, I.violet)
    + houses(pen, [[1040, 440, 70, 54, 1], [1120, 440, 90, 80, 0], [1220, 440, 80, 60, 2], [1296, 440, 80, 74, 1], [1010, 500, 80, 56, 2], [1100, 504, 90, 70, 1], [1200, 504, 100, 90, 0], [1300, 504, 80, 60, 1], [930, 574, 90, 60, 1], [1030, 580, 110, 76, 2], [1150, 584, 110, 100, 0], [1270, 584, 100, 70, 1]], { wall: I.cream, shade: I.rose, glass: I.plum })
    // the terrace he stands on
    + pen.p('M-60 660H1360V770H-60Z', I.night) + pen.p('M-60 652H1360V666H-60Z', I.rose) + pen.l('M-60 596H1360', I.steel, 6) + pen.p([40, 200, 360, 520, 1040, 1200].map((x) => box(x, 596, 6, 60)).join(''), I.steel) + pen.p('M-60 602H1360V652H-60Z', I.teal, 'opacity=".16"');
  const s = SKIN.tan;
  const linen = { base: I.cobaltLight, shade: I.cobalt, rim: I.cream, edge: [6, 2] };
  const figure = pen.g('translate(778 384) scale(1.26)',
    trunk(pen, 110, 86, linen, pen.p('M-36 34L0 214L36 34Z', I.white), pen.p('M0 214L36 34H10Z', I.sky)), pen.p('M-22 36L0 128L22 36Z', s.base) + pen.p('M0 128L22 36H4Z', s.shade), neck(pen, s, 25, 50),
    piece(pen, [[-26, 32], [-40, 26], [-54, 60], [-22, 92], [-4, 128]], { base: I.white, shade: I.sky }), piece(pen, [[26, 32], [40, 26], [54, 60], [22, 92], [4, 128]], { base: I.sky, shade: I.cobaltLight }),
    piece(pen, [[-40, 28], [-70, 42], [-84, 98], [-56, 102], [-64, 116], [-6, 250], [-2, 220]], { ...linen, base: I.sky, shade: I.cobaltLight }), piece(pen, [[40, 28], [70, 42], [84, 98], [56, 102], [64, 116], [6, 250], [2, 220]], { base: I.cobalt }), pen.c(4, 262, 6, I.deep), pen.p('M54 128l34-8 2 10-34 8Z', I.coral),
    // the plans
    pen.g('translate(112 168) rotate(-28)', pen.solid(box(-24, -96, 44, 230, 14), { base: I.white, shade: I.cobaltLight, by: [16, 0] }, pen.l('M-14-60H4M-14-44H0M-12-20V20H6M-14 60H4M-14 76H0', I.cobalt, 3)), pen.e(-2, -94, 22, 8, I.cobaltLight), pen.e(-2, -94, 12, 4, I.cobalt)),
    sleeve(pen, [[98, 84, 58], [140, 166, 56], [136, 214, 50]], { base: I.cobalt, shade: I.deep }), sleeve(pen, [[136, 212, 46], [100, 240, 40], [70, 238, 34]], { base: I.cobalt, shade: I.deep }), fist(pen, 52, 236, s, { size: 0.95, flip: true }),
    // a telephone at rest in the other hand, a heavy watch
    sleeve(pen, [[-98, 84, 58], [-140, 166, 56], [-134, 214, 50]], linen), sleeve(pen, [[-134, 212, 46], [-96, 230, 40], [-70, 212, 34]], linen), pen.p(poly([[-84, 196], [-66, 188], [-54, 218], [-70, 230]]), I.white), pen.p(poly([[-68, 192], [-58, 188], [-46, 214], [-55, 219]]), I.ochre), pen.solid(box(-46, 128, 40, 78, 6), { base: I.black, shade: I.slate, by: [9, 0], rim: I.teal, edge: [3, 3] }), fist(pen, -36, 194, s, { size: 0.95, rim: I.gold }),
    face(pen, head(pen, { skin: s, rim: I.gold, eyes: 'none', mouth: 'smile', brow: null }, pen.p('M-50-50Q-44-20-22-15Q0-22 22-15Q44-20 50-50V20H-50Z', I.hair, 'opacity=".12"')),
      pen.solid(soft([[-46, -64, 1], [-52, -98], [-50, -132], [-28, -158], [8, -170], [42, -156], [54, -124], [50, -64, 1], [42, -106], [28, -124], [-6, -132], [-32, -120], [-42, -98]]), { base: I.hair, shade: I.black, rim: I.amber, edge: [5, 5] }, pen.l('M-34-132Q-6-158 34-146M-38-118Q-10-146 40-130M-20-150Q10-162 36-150', I.brick, 3.5)),
      pen.p('M-51-66L-49-96L-42-98Q-43-80-44-64ZM49-66L49-96L42-98Q43-80 44-64Z', I.silver),
      pen.solid('M-46-92Q-24-98-4-90Q1-93 6-90Q26-98 47-92Q48-66 28-64Q10-64 5-82H-3Q-8-64-26-64Q-46-66-46-92Z', { base: I.black, shade: I.black }, pen.p('M-40-90L-26-92L-36-68L-44-74ZM12-90L22-92L14-70L8-78Z', I.coral, 'opacity=".85"'), pen.p('M-18-92L-12-91L-22-66H-28Z', I.amber)), pen.l('M-46-90L-52-86M47-90L52-86', I.black, 4)));
  const light = pen.l('M470 250m-18-5q10-9 18 4q9-13 19-4M530 216m-13-4q7-7 13 3q6-9 13-3M420 210m-12-4q7-6 12 3q6-9 12-3', I.plum, 4);
  return { far, middle, figure, light };
}
