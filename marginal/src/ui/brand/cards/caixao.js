/** Hélder "Caixão" Caixeiro under the motorway viaduct at night, the headlights of his car behind him. */
import { INK as I } from '../palette.js';
import { SKIN, face, fist, head, neck, piece, sleeve } from '../people.js';
import { box, houses, poly, sky, soft } from '../scenery.js';

/** A big square off-roader from the front; ground at y = 0. */
function offroader(pen) {
  const lamp = (x) => pen.c(x, -112, 60, I.cream, 'opacity=".14"') + pen.c(x, -112, 38, I.cream, 'opacity=".28"') + pen.c(x, -112, 21, I.white);
  return pen.p(box(-150, -44, 56, 48, 8) + box(94, -44, 56, 48, 8), I.black) + pen.p('M-128-160L-104-236Q-100-246-88-246H88Q100-246 104-236L128-160Z', I.night) + pen.p('M-112-162L-92-228H92L112-162Z', I.tealDark) + pen.p('M-40-162L-6-228H40L6-162Z', I.teal, 'opacity=".5"')
    + pen.solid(box(-158, -162, 316, 136, 14), { base: I.slate, shade: I.night, by: [0, 50], rim: I.teal, edge: [0, 5] }, pen.p(box(-78, -140, 156, 54, 6), I.night), pen.l('M-60-140V-86M-36-140V-86M-12-140V-86M12-140V-86M36-140V-86M60-140V-86', I.smoke, 6))
    + pen.p(box(-168, -62, 336, 26, 6), I.black) + pen.p(box(-140, -72, 34, 9, 3) + box(106, -72, 34, 9, 3), I.amber) + lamp(-114) + lamp(114);
}

export default function caixao(pen) {
  const far = sky(pen, [[0, I.night], [240, I.navy], [350, I.deep]]) + pen.c(520, 236, 60, I.teal, 'opacity=".2"') + pen.c(520, 236, 42, I.cream)
    + pen.p('M-60 440Q160 350 420 392T860 380T1360 360V560H-60Z', I.violet) + houses(pen, [[120, 470, 80, 60, 1], [230, 474, 100, 84, 2], [360, 480, 70, 54, 1], [560, 474, 90, 70, 1], [1100, 470, 100, 84, 2]], { wall: I.navy, shade: I.night, roof: I.night, roofShade: I.night, glass: I.amber });
  // the deck runs away over his head on pairs of piers that grow smaller
  const pier = (x, y, w, lit) => pen.p(box(x, 60, w, y - 60), I.deep) + pen.p(box(x, 60, w * 0.2, y - 60), lit) + pen.p(box(x + w * 0.66, 60, w * 0.34, y - 60), I.night) + pen.p(poly([[x - w * 0.6, 130], [x + w * 1.6, 130], [x + w, 200], [x, 200]]), I.deep) + pen.p(poly([[x - w * 0.6, 130], [x - w * 0.36, 130], [x + w * 0.2, 200], [x, 200]]), lit);
  const middle = pen.p('M-60 540Q300 500 640 504T1360 520V760H-60Z', I.navy) + pen.p('M500 506H700L1240 760H60Z', I.night) + pen.p('M596 516h10l-20 40h-16ZM574 580h20l-40 90h-32Z', I.cream, 'opacity=".7"')
    + pier(470, 520, 34, I.plum) + pier(380, 556, 60, I.magenta)
    + pen.p('M-60-240H1360V88L800 170H440L-60 60Z', I.navy) + pen.p('M-60 60L440 170H800L1360 88V112L800 184H440L-60 86Z', I.magenta) + pen.p('M-60 86L440 184H800L1360 112V122L800 190H440L-60 96Z', I.violet) + pen.l('M-334-240L470 168M453-240L590 168M1249-240L700 168', I.night, 5)
    + pier(196, 640, 104, I.coral) + pen.solid(box(1130, 60, 170, 620), { base: I.deep, shade: I.night, by: [70, 0], rim: I.teal, edge: [16, 0] }) + pen.p('M1050 108H1360V190L1300 236H1130Z', I.deep) + pen.p('M1050 108L1130 236H1146L1068 108Z', I.teal)
    + pen.p('M880 620L420 760H1360V690Z', I.cream, 'opacity=".12"') + pen.g('translate(985 648) scale(1.24)', pen.e(0, 4, 176, 12, I.black), offroader(pen));
  const s = SKIN.fair;
  const suit = { base: I.slate, shade: I.night, rim: I.coral, edge: [7, 3] };
  const figure = pen.g('translate(770 372) scale(1.3)',
    // broad, with shoulders cut like the lid of a coffin
    pen.solid(poly([[-34, 30], [-104, 46], [-146, 92], [-124, 270], [-116, 440], [116, 440], [124, 270], [146, 92], [104, 46], [34, 30]]), { ...suit, by: [84, 0] }, pen.p('M-40 30L0 236L40 30Z', I.black), pen.l('M0 236V430', I.night, 4)),
    neck(pen, s, 38, 30), pen.solid(soft([[-46, 34, 1], [-40, 14], [0, 26], [40, 14], [46, 34, 1], [26, 72], [-26, 72]]), { base: I.slate, shade: I.black, by: [40, 0] }),
    piece(pen, [[-40, 28], [-72, 40], [-80, 96], [-58, 100], [-6, 240], [0, 214]], { base: I.smoke, shade: I.slate, rim: I.coral }), piece(pen, [[40, 28], [72, 40], [80, 96], [58, 100], [6, 240], [0, 214]], { base: I.slate, shade: I.night }),
    sleeve(pen, [[124, 96, 66], [146, 162, 64], [130, 204, 56]], { base: I.night, shade: I.black }), sleeve(pen, [[130, 202, 52], [84, 224, 48], [34, 222, 42]], { base: I.night, shade: I.black }), pen.l('M150 78Q176 126 176 164Q174 202 152 224', I.teal, 5),
    sleeve(pen, [[-124, 96, 66], [-148, 162, 64], [-134, 204, 56]], suit), sleeve(pen, [[-134, 202, 52], [-86, 224, 48], [-36, 222, 42]], suit),
    pen.p(poly([[-34, 202], [-22, 202], [-22, 244], [-34, 244]]) + poly([[34, 202], [22, 202], [22, 244], [34, 244]]), I.cream),
    fist(pen, 14, 222, s, { size: 1.2, flip: true }), fist(pen, -10, 220, s, { size: 1.25, rim: I.rose }), pen.p(box(-24, 212, 14, 9, 3), I.ochre),
    face(pen, head(pen, { skin: s, rim: I.coral, jaw: 'heavy', eyes: 'narrow', mouth: 'flat', brow: I.hair, browUp: -3, frown: 6 },
      pen.p('M-52-48Q-46-18-24-14Q0-20 24-14Q46-18 52-48V20H-52Z', I.hair, 'opacity=".22"'), pen.p(soft([[-54, -92], [-46, -128], [-20, -146], [0, -150], [20, -146], [46, -128], [54, -92], [40, -122], [0, -136], [-40, -122]]), I.hair, 'opacity=".25"'),
      pen.l('M-34-112L-26-94M-24-70L-20-56', I.ember, 3.5), pen.p('M-13-34Q0-42 13-34L11-28Q0-33-11-28Z', I.hair, 'opacity=".5"'), pen.p('M-36-128Q-26-140-12-141Q-24-132-30-122Z', I.white, 'opacity=".6"'))));
  const light = pen.c(1126, 509, 90, I.cream, 'opacity=".1"') + pen.p('M1030 506H1236V512H1030Z', I.cream, 'opacity=".28"');
  return { far, middle, figure, light };
}
