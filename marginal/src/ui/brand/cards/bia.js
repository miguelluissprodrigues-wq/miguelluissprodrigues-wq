/** Bia Sardinha in the yard at Alcabideche, under a car on the lift, the spanner over her shoulder. */
import { INK as I } from '../palette.js';
import { SKIN, face, fist, head, neck, sleeve, trunk } from '../people.js';
import { box, houses, poly, sky, soft } from '../scenery.js';

/** The car above her, from below the sill. */
function lifted(pen) {
  const wheel = (x) => pen.c(x, 128, 74, I.black) + pen.c(x, 128, 46, I.steel) + pen.c(x, 128, 34, I.slate)
    + pen.p([0, 1, 2, 3, 4].map((i) => {
      const a = (i / 5) * Math.PI * 2 - 0.4;
      return poly([[x + 8 * Math.cos(a - 1.2), 128 + 8 * Math.sin(a - 1.2)], [x + 36 * Math.cos(a - 0.16), 128 + 36 * Math.sin(a - 0.16)], [x + 36 * Math.cos(a + 0.16), 128 + 36 * Math.sin(a + 0.16)], [x + 8 * Math.cos(a + 1.2), 128 + 8 * Math.sin(a + 1.2)]]);
    }).join(''), I.steel);
  return pen.solid('M380 40Q420 0 520-10L640-90H1010L1130-10Q1240 0 1262 46V104Q1262 122 1244 122H396Q376 120 380 98Z', { base: I.coral, shade: I.ember, by: [0, 52], rim: I.amber, edge: [0, 5] },
    pen.p('M380 84H1262V92H380Z', I.brick), pen.l('M800-60V84M620-20V84', I.ember, 4), pen.p(box(820, 6, 40, 9, 4), I.brick))
    + pen.p('M420 122H1230L1206 152H444Z', I.slate) + pen.p('M560 152H1080V166H560Z', I.black) + pen.l('M600 160H900Q930 160 940 146H1190', I.smoke, 13)
    + pen.c(530, 128, 88, I.night) + pen.c(1106, 128, 88, I.night) + wheel(530) + wheel(1106);
}

export default function bia(pen) {
  const far = pen.p(box(-60, -240, 1420, 1000), I.deep)
    + pen.clip(box(60, 210, 600, 400), sky(pen, [[0, I.azure], [260, I.sky], [340, I.cream]]), pen.p('M40 460Q180 372 330 400T680 380V620H40Z', I.leaf), houses(pen, [[90, 500, 90, 80, 1], [190, 500, 120, 110, 2], [330, 500, 90, 74, 1], [440, 500, 110, 96, 1], [570, 500, 100, 80, 2]]), pen.p(box(60, 496, 600, 120), I.sand))
    + pen.p(box(48, 198, 624, 16) + box(48, 198, 14, 420) + box(658, 198, 14, 420), I.navy)
    // tools on the wall
    + pen.p(box(930, 240, 330, 170, 6), I.cobalt) + pen.l('M960 270v70M960 270l-10-12M960 270l10-12M1000 262v84M1040 270v60M1040 262v-2M1090 262v90M1080 262h20M1140 270v66M1130 270h20M1190 262v80M1230 262v54', I.steel, 8)
    + pen.p(box(1032, 326, 16, 30, 5) + box(1132, 330, 16, 30, 5) + box(1222, 310, 16, 30, 5), I.coral);
  const tyre = (x, y) => pen.p(box(x, y, 120, 34, 15), I.black) + pen.p(box(x + 14, y + 9, 92, 4, 2) + box(x + 14, y + 20, 92, 4, 2), I.slate);
  const middle = pen.p(box(-60, 600, 1420, 160), I.navy) + pen.p('M-60 600H1360V608H-60Z', I.cobalt) + pen.p('M60 610H660L740 760H-20Z', I.cobalt, 'opacity=".55"')
    + pen.p(box(470, 160, 44, 460) + box(1130, 160, 44, 460), I.ochre) + pen.p(box(500, 160, 14, 460) + box(1160, 160, 14, 460), I.earth) + pen.p(box(440, 604, 104, 16) + box(1100, 604, 104, 16), I.slate)
    + pen.p('M470 620L700 146H880L1130 620Z', I.cobaltLight, 'opacity=".16"') + pen.g('translate(0 -34)', lifted(pen)) + pen.p(box(690, 134, 200, 13, 6), I.cream) + tyre(980, 566) + tyre(988, 532) + tyre(976, 498) + tyre(984, 464);
  const s = SKIN.tan;
  const blue = { base: I.cobalt, shade: I.deep, rim: I.cobaltLight, edge: [5, 2] };
  const vest = { base: I.white, shade: I.cobaltLight };
  const figure = pen.g('translate(790 388) scale(1.24)',
    // the spanner over the far shoulder
    pen.g('translate(104 60) rotate(24)', pen.solid('M-11 130L-9-128Q-34-140-32-170Q-28-190-12-196V-164L0-156L12-164V-196Q28-190 32-170Q34-140 9-128L11 130Z', { base: I.steel, shade: I.smoke, by: [9, 0], rim: I.white, edge: [4, 2] })),
    // shoulders bare, vest, overalls
    trunk(pen, 100, 84, { base: s.base, shade: s.shade, rim: I.gold, edge: [4, 2] }), neck(pen, s, 21, 50),
    pen.solid('M-60 44L-44 40Q-30 92 0 94T44 40L60 44Q56 92 84 120L88 440H-88L-84 120Q-56 92-60 44Z', { ...vest, by: [44, 0] }),
    pen.solid('M-58 140H58L66 200Q96 214 100 440H-100Q-96 214-66 200Z', { ...blue, by: [56, 0] }, pen.p(box(-34, 158, 68, 44, 4), I.deep), pen.l('M-34 172H34', I.cobaltLight, 2.5)),
    pen.solid(poly([[-62, 46], [-44, 40], [-38, 146], [-60, 146]]), blue) + pen.solid(poly([[62, 46], [44, 40], [38, 146], [60, 146]]), { base: I.deep }) + pen.c(-49, 146, 8, I.ochre) + pen.c(49, 146, 8, I.earth),
    // hair behind the neck, face, bandana with goggles on it
    face(pen, head(pen, { skin: s, rim: I.gold, jaw: 'woman', eyes: 'open', mouth: 'grin', brow: I.hair, browUp: 2 }, pen.p('M-40-50q14-8 22-4l-4 9q-10-2-16 3Z', I.slate, 'opacity=".7"') + pen.p('M10-22q12-4 18 0l-6 7q-8-2-12 0Z', I.slate, 'opacity=".5"')),
    pen.solid(soft([[-46, -78], [-52, -104], [-40, -128], [-10, -122], [20, -124], [42, -124], [52, -104], [46, -78], [40, -98], [18, -112], [-10, -110], [-34, -104]]), { base: I.hair, shade: I.black }),
    pen.solid(soft([[8, -160], [2, -190], [22, -206], [46, -196], [48, -170], [32, -154]]), { base: I.hair, shade: I.black, rim: I.earth, edge: [4, 4] }),
    pen.solid(soft([[-51, -104], [-50, -132], [-30, -156], [2, -165], [34, -156], [51, -132], [52, -104], [30, -120], [0, -125], [-30, -120]]), { base: I.turquoise, shade: I.tealDark, by: [32, 0], rim: I.teal, edge: [4, 4] },
      pen.p([[-34, -136], [-12, -146], [10, -136], [32, -142], [-20, -126], [22, -126]].map(([x, y]) => `M${x - 4} ${y}a4 4 0 1 0 8 0a4 4 0 1 0-8 0Z`).join(''), I.cream)),
    pen.solid(soft([[-22, -150], [24, -152], [20, -168], [2, -172], [-16, -166]]), { base: I.tealDark })),
    // near arm on the hip, far arm up to the spanner
    sleeve(pen, [[-86, 80, 42], [-132, 150, 40], [-134, 176, 36]], { ...s, rim: I.gold }), sleeve(pen, [[-134, 172, 34], [-124, 216, 30], [-88, 232, 26]], { ...s, rim: I.gold }), fist(pen, -84, 232, s, { size: 0.9 }),
    sleeve(pen, [[86, 80, 42], [140, 150, 40], [142, 172, 36]], { base: s.shade, shade: I.brownShade }), sleeve(pen, [[142, 172, 34], [126, 120, 30], [90, 92, 26]], { base: s.shade, shade: I.brownShade }), fist(pen, 84, 84, s, { size: 0.95, turn: 20, flip: true }));
  // a gleam on the spanner
  const light = pen.p('M976 236q4 22 26 26-22 4-26 26-4-22-26-26 22-4 26-26Z', I.white);
  return { far, middle, figure, light };
}
