/** Tia Graça at her kiosk on the square at noon, coffee and custard tarts on the tray. */
import { INK as I } from '../palette.js';
import { SKIN, face, fist, head, neck, palm, sleeve, trunk } from '../people.js';
import { box, cloud, houses, sky, soft } from '../scenery.js';

/** The kiosk: eight-sided, dark green, a tin roof with a finial and a striped awning. */
function kiosk(pen, x, y, k) {
  const stripe = [];
  for (let i = 0; i < 9; i++) stripe.push(`M${-180 + i * 40}-236h40l${(i - 3.5) * 8 + 4} 62q-22 14-44 0Z`);
  return pen.g(`translate(${x} ${y}) scale(${k})`,
    pen.p(box(-140, -250, 280, 250), I.pine) + pen.p(box(60, -250, 80, 250), I.pineDark),
    pen.p(box(-118, -190, 164, 90), I.night) + pen.p(box(-110, -120, 148, 6) + box(-104, -152, 12, 32) + box(-84, -146, 14, 26) + box(-58, -156, 10, 36) + box(-38, -146, 16, 26) + box(-8, -152, 12, 32) + box(12, -146, 14, 26), I.ochre),
    pen.p(box(-152, -104, 304, 16, 3), I.cream) + pen.p(box(-124, -72, 70, 56, 3) + box(-40, -72, 70, 56, 3) + box(76, -72, 50, 56, 3), I.leaf),
    pen.p('M-196-236Q-90-262-70-330Q-40-356-12-360V-392H12V-360Q40-356 70-330Q90-262 196-236Z', I.pine) + pen.p('M20-360Q44-354 70-330Q90-262 196-236H70Q30-300 20-360Z', I.pineDark) + pen.l('M-20-352Q-44-290-110-240M0-356V-240', I.leaf, 5) + pen.c(0, -398, 9, I.ochre),
    pen.p(stripe.filter((_, i) => i % 2 === 0).join(''), I.coral) + pen.p(stripe.filter((_, i) => i % 2).join(''), I.white) + pen.p('M-190-238h380v8h-380Z', I.pineDark));
}

export default function graca(pen) {
  const far = sky(pen, [[0, I.azure], [150, I.sky], [270, I.cream]]) + cloud(pen, 500, 150, 1, I.white) + cloud(pen, 1130, 230, 0.8, I.white)
    + houses(pen, [[-30, 470, 120, 190, 1], [90, 470, 100, 150, 2], [190, 470, 130, 210, 1], [320, 470, 110, 160, 0], [430, 470, 120, 200, 2], [550, 470, 100, 150, 1], [650, 470, 130, 190, 1], [1080, 470, 110, 170, 2], [1190, 470, 130, 210, 1]]);
  const waves = [0, 1, 2, 3, 4].map((i) => {
    const y = 500 + i * 34 + i * i * 5;
    const h = 9 + i * 5;
    let d = `M-60 ${y}`;
    for (let x = -60; x < 1340; x += 200) d += `q50-${h * 1.4} 100 0t100 0`;
    d += `v${h}`;
    for (let x = 1340; x > -60; x -= 200) d += `q-50 ${h * 1.4}-100 0t-100 0`;
    return d + 'Z';
  }).join('');
  const table = (x, y, k) => pen.g(`translate(${x} ${y}) scale(${k})`, pen.p(box(-3, -56, 6, 56) + box(-26, -4, 52, 5, 2) + box(-40, -62, 80, 8, 3), I.slate),
    pen.p('M-4-62V-190H4V-62Z', I.slate), pen.p('M-86-172Q0-236 86-172Z', I.turquoise), pen.p('M20-203Q58-198 86-172H30Z', I.tealDark));
  const middle = pen.p(box(-60, 468, 1420, 300), I.cream) + pen.p('M-60 468H1360V478H-60Z', I.shade) + pen.p(waves, I.slate)
    + kiosk(pen, 990, 560, 1.12) + table(560, 560, 1.05) + table(420, 524, 0.72);
  const s = SKIN.tan;
  const blouse = { base: I.terracotta, shade: I.brick, rim: I.rose, edge: [5, 2] };
  const figure = pen.g('translate(772 380) scale(1.26)',
    // bun, trunk, apron
    face(pen, pen.solid(soft([[-30, -150], [-26, -186], [4, -198], [32, -184], [34, -150]]), { base: I.silver, shade: I.silverShade })),
    trunk(pen, 112, 108, blouse),
    neck(pen, s, 24, 60),
    pen.solid('M-62 88L-50 50H-34L-30 92Q0 104 30 92L34 50H50L62 88L84 200Q100 300 104 440H-104Q-100 300-84 200Z', { base: I.cream, shade: I.shade, by: [54, 0] },
      pen.p('M-120 196H120V210H-120ZM-120 218H120V222H-120Z', I.cobalt), pen.p([-70, -42, -14, 14, 42, 70].map((x) => `M${x} 240l12 12-12 12-12-12Z`).join(''), I.cobalt)),
    // the arm on the hip
    sleeve(pen, [[96, 86, 58], [146, 150, 54], [140, 196, 48]], { base: I.brick, shade: I.plum }), sleeve(pen, [[142, 190, 34], [130, 226, 30], [96, 236, 27]], { base: s.shade }), fist(pen, 90, 236, { base: s.shade, shade: I.brick }, { size: 0.95, flip: true }),
    face(pen, head(pen, { skin: s, rim: I.rose, jaw: 'round', eyes: 'smile', mouth: 'smile', lip: I.ember, old: true, brow: I.smoke, browUp: 3 }, pen.c(-30, -50, 11, I.coral, 'opacity=".35"')),
    pen.solid(soft([[-50, -70], [-57, -100], [-46, -134], [-20, -156], [8, -160], [36, -150], [54, -120], [50, -70], [42, -96], [26, -118], [-4, -124], [-30, -108], [-42, -88]]), { base: I.silver, shade: I.silverShade, by: [30, 0], rim: I.white, edge: [4, 4] },
      pen.l('M-34-128Q-10-146 14-144M-40-108Q-20-132 10-134', I.silverShade, 3)),
    pen.l('M-52-50v5', I.ochre, 3) + pen.c(-52, -36, 9, 'none', `stroke="${I.ochre}" stroke-width="4"`) + pen.c(52, -36, 9, 'none', `stroke="${I.earth}" stroke-width="4"`)),
    pen.p([[-32, 56], [-13, 74], [13, 74], [32, 56]].map(([x, y]) => `M${x - 6} ${y}a6 6 0 1 0 12 0a6 6 0 1 0-12 0Z`).join(''), I.ochre),
    // the arm with the tray
    sleeve(pen, [[-94, 88, 58], [-146, 146, 54], [-158, 178, 48]], blouse), sleeve(pen, [[-160, 176, 36], [-168, 122, 32], [-166, 62, 27]], { ...s, rim: I.rose }),
    palm(pen, -166, 48, s, { turn: -12, size: 0.95 }),
    pen.g('translate(-160 24)', pen.solid('M-88-6H88Q84 10 60 12H-60Q-84 10-88-6Z', { base: I.steel, shade: I.smoke, by: [40, 0], rim: I.white, edge: [0, 4] }),
      pen.solid('M-66-34H-26Q-26-6-38-6H-54Q-66-6-66-34Z', { base: I.white, shade: I.sky, by: [12, 0] }), pen.l('M-26-28q13 0 9 9t-13 5', I.white, 5), pen.p('M-64-34H-28V-30H-64Z', I.hair),
      pen.l('M-52-44q-7-9 0-17t0-17M-40-44q-7-9 0-17t0-17', I.white, 3.5, 'opacity=".85"'),
      ...[8, 50].map((x) => pen.solid(`M${x - 20}-26H${x + 20}L${x + 14}-6H${x - 14}Z`, { base: I.ochre, shade: I.earth, by: [12, 0] }) + pen.e(x, -26, 20, 6, I.amber) + pen.p(`M${x - 9}-27a6 3 0 1 0 12 0a6 3 0 1 0-12 0Z`, I.brick))));
  const light = pen.p(Array.from({ length: 12 }, (_, i) => `M${470 + i * 74} ${70 + Math.round(34 * Math.sin((i / 11) * Math.PI))}l46 3-22 34Z`).filter((_, i) => i % 2 === 0).join(''), I.coral)
    + pen.p(Array.from({ length: 12 }, (_, i) => `M${470 + i * 74} ${70 + Math.round(34 * Math.sin((i / 11) * Math.PI))}l46 3-22 34Z`).filter((_, i) => i % 2).join(''), I.turquoise)
    + pen.l('M440 60Q880 160 1340 56', I.white, 3);
  return { far, middle, figure, light };
}
