/** Tico Maré with a crate of fish on the quay at dawn; the van and the boats behind him, the old fort across the water. */
import { INK as I } from '../palette.js';
import { SKIN, face, fist, head, neck, sleeve, trunk } from '../people.js';
import { boat, box, glitter, gulls, poly, ripples, sideCar, sky, soft, sun } from '../scenery.js';

/** One fish, head to the right, 70 long. */
export const fish = (pen, x, y, turn = 0, k = 1) => pen.g(`translate(${x} ${y}) rotate(${turn}) scale(${k})`,
  pen.solid('M-34 0L-48-12-46 0-48 12ZM-38 0Q-10-20 22-9Q36-4 38 1Q30 10 14 12Q-14 14-38 0Z', { base: I.steel, shade: I.smoke, by: [0, 9], rim: I.white, edge: [0, 3] }), pen.c(27, -2, 3, I.black));

export default function tico(pen) {
  const far = sky(pen, [[0, I.violet], [110, I.plum], [205, I.coral], [285, I.rose], [352, I.amber]])
    + sun(pen, 560, 398, 62, I.cream, I.amber)
    + pen.p('M-60 238q90-16 200-10t170-10 130 14q-120 12-240 8t-260-2ZM860 176q80-14 170-8t240-10 80 12q-120 14-250 10t-240-4Z', I.rose, 'opacity=".55"')
    + pen.p('M-60 392Q60 336 180 344T420 392Z', I.plum)
    // the fort on its rock
    + pen.p('M820 410L842 330H930L936 306H1010L1018 330H1180L1240 300H1360V430H810Z', I.plum) + pen.p('M930 330L936 306H1010L1018 330V410H930ZM1180 330L1240 300H1360V410H1180Z', I.violet)
    + pen.p('M930 330v-9h12v9zM1184 328v-10h14v10zM1212 314v-10h14v10zM844 330v-9h16v9zM872 330v-9h16v9zM900 330v-9h16v9zM1036 330v-9h16v9zM1064 330v-9h16v9zM1092 330v-9h16v9zM1120 330v-9h16v9zM1148 330v-9h16v9z', I.plum) + pen.p(box(962, 338, 12, 18) + box(1062, 352, 10, 14) + box(1120, 352, 10, 14) + box(1260, 334, 12, 18), I.amber) + pen.p(box(956, 262, 10, 46) + box(966, 264, 26, 15), I.violet);
  const middle = pen.p(box(-60, 398, 1420, 200), I.plum) + pen.p('M-60 440q240-16 480 0t480-4 460 4V600H-60Z', I.violet)
    + glitter(pen, 560, 404, 130, I.amber) + ripples(pen, -20, 480, 420, 510, I.coral, 9) + ripples(pen, 650, 1200, 420, 500, I.rose, 8)
    + boat(pen, 330, 500, 1.05, { hull: I.turquoise, cabin: I.rose, low: I.terracotta }) + boat(pen, 640, 474, 0.72, { hull: I.terracotta, cabin: I.rose, low: I.deep })
    + pen.p('M-60 520H1360V760H-60Z', I.navy) + pen.p('M-60 520H1360V536H-60Z', I.rose) + pen.p('M-60 560L1360 548V556L-60 572ZM-60 640L1360 616V626L-60 654Z', I.night)
    + pen.p(box(150, 494, 26, 34, 5) + box(140, 486, 46, 14, 6) + box(520, 500, 26, 30, 5) + box(510, 492, 46, 14, 6), I.night)
    + sideCar(pen, 'van', 1040, 640, 1.28, { body: I.cream, shade: I.rose, rim: I.white, extra: pen.p('M-172-84H172V-66H-172Z', I.turquoise) });
  const cloth = { base: I.cream, shade: I.azure, rim: I.white, edge: [5, 2] };
  const s = SKIN.tan;
  const stripes = pen.p([96, 124, 152, 180, 208, 236, 264].map((y) => `M-170 ${y}q170 16 340 0v11q-170 16-340 0Z`).join(''), I.cobalt);
  const crate = pen.g('translate(0 0)',
    fish(pen, -74, 152, 26, 1.25) + fish(pen, 66, 148, 158, 1.3) + fish(pen, -14, 146, -8, 1.35) + fish(pen, 30, 162, 12, 1.2),
    pen.p('M-126 180q10-13 24-8t24-3 24 5 26-6 26 5 26-5 24 6 24-4 24 5 26 5V190H-126Z', I.white),
    pen.solid(poly([[-132, 178], [132, 178], [118, 292], [-118, 292]]), { base: I.turquoise, shade: I.tealDark, by: [60, 8], rim: I.teal, edge: [5, 5] },
      pen.p(box(-96, 206, 52, 14, 7) + box(-26, 206, 52, 14, 7) + box(44, 206, 52, 14, 7) + box(-92, 236, 184, 34, 4), I.tealDark)));
  const figure = pen.g('translate(792 372) scale(1.27)',
    trunk(pen, 116, 92, cloth, stripes),
    neck(pen, s, 28, 50),
    sleeve(pen, [[-98, 84, 58], [-134, 160, 56], [-138, 205, 52]], cloth, stripes),
    sleeve(pen, [[98, 84, 58], [134, 160, 56], [138, 205, 52]], { ...cloth, base: I.cobaltLight }, stripes),
    face(pen, head(pen, { skin: s, rim: I.gold, mouth: 'smirk', eyes: 'open', brow: I.hair, browUp: 2 }, pen.p('M-50-52Q-44-18-20-14Q0-20 20-14Q44-18 50-52V20H-50Z', I.hair, 'opacity=".16"')),
    pen.solid(soft([[-49, -84], [-58, -112], [-52, -138], [-40, -160], [-16, -170], [8, -178], [32, -166], [50, -148], [58, -120], [49, -84], [42, -104], [30, -116], [12, -112], [-4, -124], [-20, -114], [-34, -118], [-42, -102]]), { base: I.hair, shade: I.black, rim: I.coral, edge: [5, 4] },
      pen.l('M-34-150q10-12 22-6M-6-160q14-10 26 0M14-140q14-8 24 4M-24-132q10-8 20 0', I.brick, 4))),
    crate,
    sleeve(pen, [[-138, 200, 40], [-136, 262, 36], [-100, 288, 32]], { ...s, rim: I.gold }), sleeve(pen, [[138, 200, 40], [136, 262, 36], [100, 288, 32]], { base: s.shade }),
    fist(pen, -92, 284, s, { turn: 8, size: 1.15, rim: I.gold }), fist(pen, 92, 284, { base: s.shade, shade: I.brick }, { turn: -8, size: 1.15, flip: true }));
  const light = gulls(pen, [[470, 210, 1.3], [540, 170, 0.9], [1010, 130, 1.1], [410, 262, 0.7]], I.cream);
  return { far, middle, figure, light };
}
