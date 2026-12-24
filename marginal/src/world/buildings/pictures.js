/**
 * Drawings on canvases: tile designs, rooms behind windows, shop signs. All original, no names of shops, only of trades.
 */

// --- tiles ---------------------------------------------------------------------------------------

/** Tile designs. One repeat is two by two tiles (28 cm): red = first ink, green = second ink, on white glaze (black). */
export const TILE_PAINTERS = [];
export const TILE_DESIGNS = 8;                      // the last two are border courses
/** Means of the two channels of each design: what the façade shader paints where the tiles are smaller than a pixel. Measured from the drawings; measure again when one changes. */
export const TILE_MEANS = [[0.18, 0.027], [0.23, 0.044], [0.22, 0.015], [0.342, 0.101], [0.141, 0.03], [0.327, 0.027], [0.29, 0.077], [0.241, 0.022]];

/** Draw `f(g)` in the four mirrored quarters of the repeat; f draws in 0…1, 0…1 from the middle outwards. */
function quarters(g, size, f) {
  g.globalCompositeOperation = 'lighter';
  for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    g.save();
    g.translate(size / 2, size / 2);
    g.scale((sx * size) / 2, (sy * size) / 2);
    f(g);
    g.restore();
  }
}
const A = '#f00';
const B = '#0f0';
const path = (g, draw, { fill, line, w = 0.04 }) => {
  g.beginPath();
  draw(g);
  if (fill) { g.fillStyle = fill; g.fill(); }
  if (line) { g.strokeStyle = line; g.lineWidth = w; g.lineCap = 'round'; g.stroke(); }
};
const arc = (x, y, r, a = 0, b = 2 * Math.PI) => (g) => g.arc(x, y, r, a, b);
const petal = (x, y, l, w, angle) => (g) => {
  g.save();
  g.translate(x, y);
  g.rotate(angle);
  g.moveTo(0, 0);
  g.quadraticCurveTo(l / 2, w, l, 0);
  g.quadraticCurveTo(l / 2, -w, 0, 0);
  g.restore();
};
const base = (f) => (g, size) => {
  g.fillStyle = '#000';
  g.fillRect(0, 0, size, size);
  quarters(g, size, f);
};

TILE_PAINTERS.push(
  // A star of eight petals in a ring, quarter roses in the corners.
  base((g) => {
    path(g, petal(0, 0, 0.52, 0.15, Math.PI / 4), { fill: A });
    path(g, petal(0, 0, 0.44, 0.10, 0), { fill: A });
    path(g, petal(0, 0, 0.44, 0.10, Math.PI / 2), { fill: A });
    path(g, arc(0, 0, 0.64, 0, Math.PI / 2), { line: A, w: 0.05 });
    path(g, arc(1, 1, 0.34, Math.PI, 1.5 * Math.PI), { line: A, w: 0.09 });
    path(g, arc(1, 1, 0.16, Math.PI, 1.5 * Math.PI), { line: B, w: 0.1 });
    path(g, arc(0, 0, 0.09, 0, Math.PI / 2), { fill: B });
  }),
  // Lattice of bands with a leaf in every field.
  base((g) => {
    path(g, (c) => { c.moveTo(1, 0); c.lineTo(0, 1); }, { line: A, w: 0.13 });
    path(g, (c) => { c.moveTo(0.82, 0); c.lineTo(0, 0.82); }, { line: B, w: 0.035 });
    path(g, petal(0.05, 0.05, 0.42, 0.11, Math.PI / 4), { fill: A });
    path(g, petal(1, 1, 0.36, 0.10, -0.75 * Math.PI), { fill: A });
    path(g, arc(0, 0, 0.07), { fill: B });
  }),
  // Overlapping circles.
  base((g) => {
    path(g, arc(0, 0, 0.98, 0, Math.PI / 2), { line: A, w: 0.07 });
    path(g, arc(1, 1, 0.98, Math.PI, 1.5 * Math.PI), { line: A, w: 0.07 });
    path(g, arc(0, 0, 0.26, 0, Math.PI / 2), { fill: A });
    path(g, arc(0, 0, 0.12, 0, Math.PI / 2), { fill: B });
    path(g, arc(1, 1, 0.2, Math.PI, 1.5 * Math.PI), { fill: B });
  }),
  // Chequer of dark tiles with a white cross and light tiles with a dot.
  base((g) => {
    path(g, (c) => { c.moveTo(0.1, 0); c.lineTo(0.9, 0); c.lineTo(0.5, 0.4); c.closePath(); }, { fill: A });
    path(g, (c) => { c.moveTo(0, 0.1); c.lineTo(0, 0.9); c.lineTo(0.4, 0.5); c.closePath(); }, { fill: A });
    path(g, (c) => { c.moveTo(1, 0.55); c.lineTo(1, 1); c.lineTo(0.55, 1); c.closePath(); }, { fill: B });
    path(g, (c) => { c.moveTo(0.62, 0.5); c.lineTo(0.5, 0.62); c.lineTo(0.38, 0.5); c.lineTo(0.5, 0.38); c.closePath(); }, { line: A, w: 0.035 });
  }),
  // Scrolling tendrils.
  base((g) => {
    path(g, (c) => { c.moveTo(0, 0.12); c.bezierCurveTo(0.5, 0.1, 0.75, 0.35, 0.6, 0.62); c.bezierCurveTo(0.5, 0.82, 0.25, 0.7, 0.36, 0.5); }, { line: A, w: 0.055 });
    path(g, petal(0.62, 0.36, 0.34, 0.08, -0.5), { fill: A });
    path(g, petal(0.3, 0.2, 0.3, 0.07, 1.2), { fill: A });
    path(g, petal(0.55, 0.68, 0.36, 0.09, 0.9), { fill: A });
    path(g, arc(0.38, 0.52, 0.07), { fill: B });
    path(g, arc(0, 0, 0.13), { line: A, w: 0.06 });
    path(g, arc(1, 1, 0.14), { fill: B });
  }),
  // Small diamonds, relief fashion.
  base((g) => {
    path(g, (c) => { c.moveTo(0.5, 0.06); c.lineTo(0.94, 0.5); c.lineTo(0.5, 0.94); c.lineTo(0.06, 0.5); c.closePath(); }, { line: A, w: 0.10 });
    path(g, (c) => { c.moveTo(0.5, 0.3); c.lineTo(0.7, 0.5); c.lineTo(0.5, 0.7); c.lineTo(0.3, 0.5); c.closePath(); }, { fill: A });
    path(g, arc(0, 0, 0.13), { fill: B });
    path(g, arc(1, 1, 0.13), { fill: B });
  }),
  // Border: rope between two lines.
  base((g) => {
    path(g, (c) => { c.moveTo(0, 0.93); c.lineTo(1, 0.93); }, { line: A, w: 0.12 });
    path(g, (c) => { c.moveTo(0, 0.74); c.lineTo(1, 0.74); }, { line: B, w: 0.05 });
    path(g, (c) => { c.moveTo(0, 0.55); c.bezierCurveTo(0.4, 0.55, 0.6, 0, 1, 0); }, { line: A, w: 0.13 });
    path(g, petal(0, 0, 0.5, 0.16, 0), { fill: A });
    path(g, arc(1, 0.4, 0.13), { fill: B });
  }),
  // Border: garland.
  base((g) => {
    path(g, (c) => { c.moveTo(0, 0.94); c.lineTo(1, 0.94); }, { line: A, w: 0.1 });
    path(g, arc(0.5, 0.72, 0.42, Math.PI, 2 * Math.PI), { line: A, w: 0.07 });
    path(g, petal(0.5, 0.05, 0.34, 0.1, Math.PI / 2), { fill: B });
    path(g, petal(0, 0.05, 0.5, 0.13, Math.PI / 2), { fill: A });
    path(g, arc(1, 0.2, 0.12), { fill: A });
  }),
);

// --- rooms ---------------------------------------------------------------------------------------

/**
 * A room is two pictures in one layer: the upper 5/8 the back wall (3.2 m wide, floor to ceiling), the lower 3/8 what
 * stands before it, cut out, from the floor to 1.5 m.
 */
export const ROOM_BACK = 0.625;
export const ROOM = { LIVING: 0, KITCHEN: 1, BEDROOM: 2, OFFICE: 3, CAFE: 4, GROCER: 5, PHARMACY: 6, BOUTIQUE: 7 };
export const ROOM_PAINTERS = [];
export const ROOMS = 8;

/** Numbers of their own for every picture, the same on every visit. */
const dice = (seed) => {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
};
const GOODS = ['#c0392b', '#d9a441', '#2f6f4f', '#e8e2d0', '#3a6ea5', '#8e4b27', '#e07b39', '#70855a', '#b8b2a4', '#6a2f45'];

function room(seed, wall, back, front) {
  ROOM_PAINTERS.push((g, size) => {
    const rnd = dice(seed);
    const s = size / 256;
    g.scale(s, s);
    const h = 256 * ROOM_BACK;                      // 160 lines for 2.7 m
    g.fillStyle = wall;
    g.fillRect(0, 0, 256, h);
    const rect = (c, x, y, w, t) => { g.fillStyle = c; g.fillRect(x, y, w, t); };
    back(rect, rnd, g);
    const shade = g.createLinearGradient(0, h - 26, 0, h);
    shade.addColorStop(0, 'rgba(20,12,6,0)');
    shade.addColorStop(1, 'rgba(20,12,6,0.45)');
    g.fillStyle = shade;
    g.fillRect(0, h - 26, 256, 26);
    g.save();
    g.beginPath();
    g.rect(0, h + 1, 256, 96);
    g.clip();
    g.translate(0, h);
    front(rect, rnd, g);
    g.restore();
  });
}
const shelves = (rect, rnd, { x0, x1, y0, y1, rows, frame, goods = GOODS, fill = 0.92 }) => {
  rect(frame, x0, y0, x1 - x0, y1 - y0);
  const t = (y1 - y0) / rows;
  for (let r = 0; r < rows; r++) {
    rect('rgba(0,0,0,0.42)', x0 + 2, y0 + r * t + 2, x1 - x0 - 4, t - 4);
    for (let x = x0 + 3; x < x1 - 6;) {
      const w = 3 + rnd() * 7;
      const h = (0.45 + 0.4 * rnd()) * (t - 5);
      if (rnd() < fill) rect(goods[Math.floor(rnd() * goods.length)], x, y0 + (r + 1) * t - 3 - h, w - 1, h);
      x += w;
    }
  }
};
const picture = (rect, x, y, w, h, c) => {
  rect('#3b2c20', x, y, w, h);
  rect('#efe9da', x + 2, y + 2, w - 4, h - 4);
  rect(c, x + 5, y + 5, w - 10, (h - 10) * 0.55);
  rect('#7d8b6a', x + 5, y + 5 + (h - 10) * 0.55, w - 10, (h - 10) * 0.45);
};

room(11, '#d9c7a6', (r, rnd) => {
  picture(r, 98, 44, 58, 36, '#6f9dbb');
  shelves(r, rnd, { x0: 12, x1: 62, y0: 48, y1: 152, rows: 4, frame: '#5a4030', fill: 0.8 });
  r('#8a5a36', 196, 40, 42, 118);
  r('#6d4529', 200, 46, 34, 108);
}, (r, rnd, g) => {
  r('#7a4a3a', 70, 44, 118, 44);
  r('#8e5a47', 74, 26, 110, 30);
  r('#a56d57', 80, 48, 48, 14);
  r('#a56d57', 131, 48, 48, 14);
  r('#c9a24e', 84, 34, 18, 16);
  g.fillStyle = '#e9ddb8';
  g.beginPath(); g.moveTo(208, 4); g.lineTo(226, 4); g.lineTo(234, 26); g.lineTo(200, 26); g.fill();
  r('#3a3330', 215, 26, 4, 66);
});
room(23, '#cfd8d2', (r, rnd) => {
  for (let x = 4; x < 252; x += 10) for (let y = 78; y < 106; y += 10) r((x + y) % 20 < 10 ? '#e7ece8' : '#c3d2d4', x, y, 9, 9);
  for (let k = 0; k < 5; k++) { r('#efe9dc', 8 + k * 48, 30, 45, 44); r('#a9a293', 46 + k * 48, 60, 3, 9); }
  r('#b9b4a8', 4, 106, 248, 6);
  for (let k = 0; k < 5; k++) r('#e4dccb', 8 + k * 48, 113, 45, 44);
  r('#d8dcdc', 200, 24, 44, 134);
  r('#8b9292', 206, 60, 3, 22);
  for (let k = 0; k < 7; k++) r(GOODS[Math.floor(rnd() * 10)], 14 + k * 24, 94, 7, 12);
}, (r) => {
  r('#8a6238', 66, 34, 122, 7);
  r('#6d4b2a', 74, 41, 6, 52);
  r('#6d4b2a', 174, 41, 6, 52);
  r('#c23b2e', 112, 22, 26, 12);
  r('#54402c', 36, 14, 5, 78);
  r('#54402c', 36, 48, 26, 5);
  r('#54402c', 58, 48, 5, 44);
});
room(37, '#c9b8bd', (r) => {
  picture(r, 30, 50, 34, 44, '#c08a5c');
  r('#e8dfd0', 120, 28, 120, 128);
  r('#b7ab98', 159, 32, 2, 120);
  r('#b7ab98', 199, 32, 2, 120);
  r('#8d8272', 153, 88, 3, 14);
  r('#8d8272', 165, 88, 3, 14);
}, (r) => {
  r('#6b4a31', 14, 10, 8, 82);
  r('#efeae0', 20, 44, 128, 40);
  r('#9db4c6', 52, 42, 96, 34);
  r('#f6f2ea', 24, 34, 34, 14);
  r('#6b4a31', 184, 44, 40, 48);
  r('#e9d9a8', 196, 20, 16, 18);
});
room(41, '#d3d6d4', (r, rnd) => {
  shelves(r, rnd, { x0: 8, x1: 104, y0: 40, y1: 156, rows: 5, frame: '#8f9694', goods: ['#e9e7df', '#3a5f8a', '#b7b3a8', '#7a2f2a', '#44504a'], fill: 0.95 });
  r('#f4f3ee', 128, 44, 96, 50);
  r('#3a6ea5', 136, 54, 40, 3);
  r('#b23b30', 136, 64, 62, 3);
  r('#4c7a4c', 136, 74, 50, 3);
}, (r) => {
  r('#9a7b55', 24, 38, 200, 6);
  r('#5d6464', 32, 44, 5, 48);
  r('#5d6464', 212, 44, 5, 48);
  r('#1b1f22', 70, 10, 42, 26);
  r('#6f9dc0', 73, 13, 36, 20);
  r('#1b1f22', 150, 10, 42, 26);
  r('#23282a', 84, 50, 26, 34);
});
room(53, '#8a5a3c', (r, rnd) => {
  shelves(r, rnd, { x0: 10, x1: 246, y0: 34, y1: 104, rows: 3, frame: '#4a2f1e', goods: ['#7d3b1e', '#2e5a36', '#c9a24e', '#e8e0cc', '#5a1f22', '#9fb7b0'], fill: 0.85 });
  r('#2b2320', 20, 8, 90, 20);
  for (let k = 0; k < 4; k++) r('#e8e0cc', 26, 11 + k * 4, 34 + ((k * 17) % 40), 1.6);
  r('#b9bdbd', 150, 110, 46, 28);
  r('#50565a', 156, 116, 34, 10);
}, (r, rnd) => {
  r('#5b3a24', 0, 14, 256, 80);
  r('#d9d2c2', 0, 10, 256, 6);
  r('rgba(214,226,226,0.9)', 26, 20, 118, 34);
  for (let k = 0; k < 13; k++) r(['#d99a3d', '#e8c477', '#b5652a', '#f0dcae'][Math.floor(rnd() * 4)], 30 + k * 8.6, 28 + (k % 2) * 13, 7, 6);
  for (let k = 0; k < 6; k++) r('#3f2717', 8 + k * 44, 60, 3, 34);
});
room(67, '#cdd2c4', (r, rnd) => {
  shelves(r, rnd, { x0: 2, x1: 254, y0: 24, y1: 156, rows: 5, frame: '#c9c4b4', fill: 0.97 });
}, (r, rnd) => {
  for (let k = 0; k < 4; k++) {
    const x = 6 + k * 63;
    r('#8a6238', x, 42, 56, 50);
    r('#5e4125', x + 3, 60, 50, 3);
    const c = ['#d8542f', '#6f9b3c', '#e0b23a', '#a8323a'][k];
    for (let j = 0; j < 18; j++) r(j % 5 === 0 ? '#f0d9a0' : c, x + 2 + (j % 7) * 7.4, 27 + Math.floor(j / 7) * 6 + rnd() * 2, 6.4, 6);
  }
});
room(79, '#e6ece8', (r, rnd) => {
  shelves(r, rnd, { x0: 4, x1: 96, y0: 30, y1: 156, rows: 6, frame: '#f2f5f2', goods: ['#ffffff', '#cfe3da', '#9cc7b4', '#d7dff0', '#f0d7cf', '#5fa38a'], fill: 0.97 });
  shelves(r, rnd, { x0: 160, x1: 252, y0: 30, y1: 156, rows: 6, frame: '#f2f5f2', goods: ['#ffffff', '#cfe3da', '#9cc7b4', '#d7dff0', '#e9e3c4', '#5f8aa3'], fill: 0.97 });
  r('#2f8f5b', 120, 40, 16, 44);
  r('#2f8f5b', 106, 54, 44, 16);
}, (r) => {
  r('#f4f6f4', 40, 34, 176, 60);
  r('#2f8f5b', 40, 44, 176, 5);
  r('#c9d2cd', 36, 30, 184, 5);
  r('#2a3033', 150, 12, 26, 18);
  r('#dfe9e4', 70, 18, 10, 12);
  r('#7fb59d', 84, 20, 8, 10);
});
room(97, '#d8cfc4', (r, rnd) => {
  r('#3a3430', 8, 40, 108, 2.4);
  for (let k = 0; k < 14; k++) { const c = GOODS[Math.floor(rnd() * 10)]; r(c, 12 + k * 7.2, 43, 6.2, 40 + rnd() * 26); }
  shelves(r, rnd, { x0: 134, x1: 248, y0: 36, y1: 150, rows: 4, frame: '#a88a63', fill: 0.7 });
}, (r, rnd, g) => {
  for (const [x, c, d] of [[56, '#8f3b45', '#2c3440'], [128, '#e9e3d4', '#6f8296'], [200, '#3c5b57', '#c9a877']]) {
    g.fillStyle = '#d9c0a4';
    g.beginPath(); g.arc(x, 8, 6, 0, 2 * Math.PI); g.fill();
    r('#d9c0a4', x - 2, 12, 4, 6);
    g.fillStyle = c;
    g.beginPath(); g.moveTo(x - 13, 18); g.lineTo(x + 13, 18); g.lineTo(x + 9, 46); g.lineTo(x - 9, 46); g.fill();
    g.fillStyle = d;
    g.beginPath(); g.moveTo(x - 9, 46); g.lineTo(x + 9, 46); g.lineTo(x + 13, 84); g.lineTo(x - 13, 84); g.fill();
    r('#5a5048', x - 1.5, 84, 3, 8);
    r('#a88a63', x - 24, 90, 48, 6);
  }
});

// --- signs ---------------------------------------------------------------------------------------

/** Trades a shop may have: word on the board, room behind the glass, icon of the hanging sign. */
export const TRADES = [
  ['CAFÉ', 'CAFE', 'cup'], ['PASTELARIA', 'CAFE', 'cup'], ['PADARIA', 'CAFE', 'bread'], ['SNACK-BAR', 'CAFE', 'cup'], ['RESTAURANTE', 'CAFE', 'plate'],
  ['MARISQUEIRA', 'CAFE', 'fish'], ['TASCA', 'CAFE', 'glass'], ['GELATARIA', 'CAFE', 'cone'], ['CERVEJARIA', 'CAFE', 'glass'],
  ['MERCEARIA', 'GROCER', 'bread'], ['MINIMERCADO', 'GROCER', 'bread'], ['TALHO', 'GROCER', 'plate'], ['PEIXARIA', 'GROCER', 'fish'],
  ['FRUTARIA', 'GROCER', 'bread'], ['GARRAFEIRA', 'GROCER', 'glass'], ['CHARCUTARIA', 'GROCER', 'plate'],
  ['FARMÁCIA', 'PHARMACY', 'cross'], ['ÓPTICA', 'PHARMACY', 'eye'], ['PERFUMARIA', 'PHARMACY', 'flower'], ['ORTOPEDIA', 'PHARMACY', 'eye'],
  ['SAPATARIA', 'BOUTIQUE', 'scissors'], ['RETROSARIA', 'BOUTIQUE', 'scissors'], ['PRONTO-A-VESTIR', 'BOUTIQUE', 'scissors'],
  ['OURIVESARIA', 'BOUTIQUE', 'clock'], ['RELOJOARIA', 'BOUTIQUE', 'clock'], ['ALFAIATE', 'BOUTIQUE', 'scissors'],
  ['BRINQUEDOS', 'GROCER', 'flower'], ['LAVANDARIA', 'PHARMACY', 'flower'], ['LIVRARIA', 'GROCER', 'book'], ['PAPELARIA', 'GROCER', 'book'],
  ['TABACARIA', 'GROCER', 'book'], ['FLORISTA', 'GROCER', 'flower'], ['CABELEIREIRO', 'PHARMACY', 'scissors'], ['BARBEARIA', 'PHARMACY', 'scissors'],
  ['FERRAGENS', 'GROCER', 'key'], ['DROGARIA', 'GROCER', 'key'], ['ARTESANATO', 'GROCER', 'flower'], ['ANTIGUIDADES', 'BOUTIQUE', 'clock'],
  ['CLÍNICA DENTÁRIA', 'PHARMACY', 'tooth'], ['SALÃO DE CHÁ', 'CAFE', 'cup'],
].map(([word, roomName, icon]) => ({ word, room: ROOM[roomName], icon }));
/** By cell of the atlas, eight a row; null: the digits stand there. The cross is the chemist's alone. */
export const ICONS = ['cup', 'bread', 'fish', 'glass', 'plate', 'cone', 'cross', 'eye', 'flower', 'scissors', 'clock', 'book', 'key', null, null, null, 'tooth'];

/** The atlas in units of its width: 2 columns of 20 words (8 : 1), then rows of icons (1 : 1, 8 a row); the last three cells of the second row hold the digits. */
export const SIGNS = { width: 1024, height: 1664, rows: 20, row: 64, icon: 128, digits: 640 };
const FACES = [
  ['600', '"Barlow Condensed", "Arial Narrow", "Roboto Condensed", system-ui, sans-serif'], ['700', 'Georgia, "Times New Roman", serif'],
  ['800', 'system-ui, "Helvetica Neue", Arial, sans-serif'], ['italic 700', 'Georgia, "Times New Roman", serif'],
];

const ICON = {
  cup(g) { g.fillRect(-34, -14, 54, 40); g.lineWidth = 9; g.beginPath(); g.arc(24, 4, 14, -1.4, 1.4); g.stroke(); g.fillRect(-44, 32, 76, 8); g.lineWidth = 6; for (const x of [-18, 2]) { g.beginPath(); g.moveTo(x, -22); g.quadraticCurveTo(x + 10, -32, x, -42); g.stroke(); } },
  bread(g) { g.beginPath(); g.ellipse(0, 0, 46, 22, -0.4, 0, 7); g.fill(); g.globalCompositeOperation = 'destination-out'; g.lineWidth = 5; for (const x of [-22, 0, 22]) { g.beginPath(); g.moveTo(x - 6, -16 - x * 0.4); g.lineTo(x + 6, 8 - x * 0.4); g.stroke(); } },
  fish(g) { g.beginPath(); g.ellipse(-6, 0, 36, 18, 0, 0, 7); g.fill(); g.beginPath(); g.moveTo(22, 0); g.lineTo(48, -20); g.lineTo(48, 20); g.fill(); g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.arc(-26, -4, 4, 0, 7); g.fill(); },
  glass(g) { g.beginPath(); g.moveTo(-26, -44); g.lineTo(26, -44); g.quadraticCurveTo(26, 4, 0, 6); g.quadraticCurveTo(-26, 4, -26, -44); g.fill(); g.fillRect(-4, 4, 8, 34); g.fillRect(-22, 36, 44, 7); },
  plate(g) { g.lineWidth = 7; g.beginPath(); g.arc(0, 0, 26, 0, 7); g.stroke(); g.beginPath(); g.arc(0, 0, 13, 0, 7); g.fill(); g.fillRect(-46, -40, 6, 80); g.fillRect(40, -40, 6, 80); g.fillRect(-52, -40, 18, 24); },
  cone(g) { g.beginPath(); g.arc(0, -16, 25, 0, 7); g.fill(); g.beginPath(); g.moveTo(-22, 10); g.lineTo(22, 10); g.lineTo(0, 50); g.fill(); },
  cross(g) { g.fillRect(-15, -46, 30, 92); g.fillRect(-46, -15, 92, 30); },
  eye(g) { g.lineWidth = 8; for (const x of [-26, 26]) { g.beginPath(); g.arc(x, 2, 19, 0, 7); g.stroke(); } g.beginPath(); g.moveTo(-8, 0); g.lineTo(8, 0); g.stroke(); },
  flower(g) { for (let k = 0; k < 6; k++) { g.beginPath(); g.arc(24 * Math.cos(k * 1.0472), 24 * Math.sin(k * 1.0472), 14, 0, 7); g.fill(); } g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.arc(0, 0, 10, 0, 7); g.fill(); },
  scissors(g) { g.lineWidth = 9; for (const s of [-1, 1]) { g.beginPath(); g.moveTo(-10 * s, -46); g.lineTo(14 * s, 18); g.stroke(); g.lineWidth = 7; g.beginPath(); g.arc(20 * s, 32, 12, 0, 7); g.stroke(); g.lineWidth = 9; } },
  clock(g) { g.lineWidth = 8; g.beginPath(); g.arc(0, 0, 40, 0, 7); g.stroke(); g.lineWidth = 7; g.beginPath(); g.moveTo(0, -26); g.lineTo(0, 0); g.lineTo(18, 10); g.stroke(); },
  book(g) { for (const s of [-1, 1]) { g.beginPath(); g.moveTo(3 * s, -26); g.quadraticCurveTo(24 * s, -40, 46 * s, -30); g.lineTo(46 * s, 28); g.quadraticCurveTo(24 * s, 18, 3 * s, 34); g.fill(); } },
  tooth(g) { g.beginPath(); g.moveTo(0, -30); g.bezierCurveTo(-22, -50, -48, -34, -38, 2); g.bezierCurveTo(-34, 22, -32, 46, -20, 46); g.bezierCurveTo(-10, 46, -12, 12, 0, 12); g.bezierCurveTo(12, 12, 10, 46, 20, 46); g.bezierCurveTo(32, 46, 34, 22, 38, 2); g.bezierCurveTo(48, -34, 22, -50, 0, -30); g.fill(); },
  key(g) { g.lineWidth = 11; g.beginPath(); g.arc(-24, 0, 16, 0, 7); g.stroke(); g.fillRect(-8, -5, 56, 10); g.fillRect(26, 0, 8, 20); g.fillRect(40, 0, 8, 16); },
};

/** Draw the sign atlas, white on black, on a canvas of `SIGNS` proportions. */
export function drawSigns(canvas) {
  const g = canvas.getContext('2d');
  const s = canvas.width / SIGNS.width;
  g.setTransform(s, 0, 0, s, 0, 0);
  g.fillStyle = '#000';
  g.fillRect(0, 0, SIGNS.width, SIGNS.height);
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.fillStyle = '#fff';
  g.strokeStyle = '#fff';
  TRADES.forEach(({ word }, k) => {
    const [weight, family] = FACES[(k * 7) % 4];
    g.font = `${weight} 58px ${family}`;
    const w = g.measureText(word).width;
    g.save();
    g.translate(256 + 512 * (k % 2), 64 * Math.floor(k / 2) + 53);
    g.scale(Math.min(1.15, 484 / w), 1);
    g.fillText(word, 0, 0);
    g.restore();
  });
  const layer = canvas.ownerDocument ? canvas.ownerDocument.createElement('canvas') : null;
  ICONS.forEach((name, k) => {                      // each on a sheet of its own: some cut holes
    if (!name) return;
    layer.width = 128 * s;
    layer.height = 128 * s;
    const c = layer.getContext('2d');
    c.setTransform(s, 0, 0, s, 64 * s, 64 * s);
    c.fillStyle = '#fff';
    c.strokeStyle = '#fff';
    c.lineCap = 'round';
    ICON[name](c);
    g.drawImage(layer, 128 * (k % 8), 1280 + 128 * Math.floor(k / 8), 128, 128);
  });
  layer.width = 0;
  g.font = `600 100px ${FACES[0][1]}`;
  for (let d = 0; d < 10; d++) {                    // ten digits in the last three cells
    g.save();
    g.translate(640 + 38.4 * (d + 0.5), 1408 + 100);
    g.scale(Math.min(1, 34 / g.measureText(String(d)).width), 1);
    g.fillText(String(d), 0, 0);
    g.restore();
  }
}
