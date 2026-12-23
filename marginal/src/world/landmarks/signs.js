/**
 * Lettering: one canvas atlas with every painted name board. All names are invented (GAME_DESIGN 2, 9) or
 * generic words and public place names; signs are part of the place, so they are in Portuguese in both languages.
 * The layout (`SIGNS[name].uv`) is fixed and needs no canvas; `drawSigns` paints it in the browser.
 */
export const ATLAS = { w: 1024, h: 1024 };

const SIGNBOARD = '"Barlow Condensed","Arial Narrow",Arial,sans-serif';
const BRUSH = '"Brush Script MT","Segoe Script","Snell Roundhand","Comic Sans MS",cursive';

/** Letters fitted to a box: the size goes down until the text is `w` wide. */
function fit(g, text, x, y, w, size, font, style = '700') {
  let s = size;
  do {
    g.font = `${style} ${s}px ${font}`;
    s -= 2;
  } while (g.measureText(text).width > w && s > 8);
  g.fillText(text, x, y);
}

const board = (ground, ink, text, { edge = null, font = SIGNBOARD, sub = null, size = 0.72 } = {}) => (g, w, h) => {
  g.fillStyle = ground;
  g.fillRect(0, 0, w, h);
  if (edge) {
    g.strokeStyle = edge;
    g.lineWidth = Math.max(3, h * 0.05);
    g.strokeRect(h * 0.07, h * 0.07, w - h * 0.14, h - h * 0.14);
  }
  g.fillStyle = ink;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  fit(g, text, w / 2, h * (sub ? 0.4 : 0.54), w * 0.88, h * size * (sub ? 0.75 : 1), font);
  if (sub) fit(g, sub, w / 2, h * 0.78, w * 0.86, h * 0.26, SIGNBOARD, '600');
};
/** Letters alone: the ground stays transparent and is cut away. */
const letters = (ink, text) => (g, w, h) => {
  g.fillStyle = ink;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  fit(g, text, w / 2, h * 0.55, w * 0.98, h * 1.05, SIGNBOARD);
};

function nortada(g, w, h) {
  g.fillStyle = '#f5f1e6';
  g.fillRect(0, 0, w, h);
  g.strokeStyle = '#1f4e8c';
  g.lineWidth = h * 0.045;
  g.strokeRect(h * 0.05, h * 0.05, w - h * 0.1, h - h * 0.1);
  // Three gusts and a gull, as somebody's niece painted them.
  g.lineCap = 'round';
  g.strokeStyle = '#2e9aa6';
  g.lineWidth = h * 0.05;
  for (const [y, l] of [[0.3, 0.19], [0.5, 0.15], [0.7, 0.17]]) {
    g.beginPath();
    g.moveTo(w * 0.05, h * y);
    g.bezierCurveTo(w * 0.09, h * (y - 0.12), w * 0.12, h * (y + 0.1), w * l, h * y);
    g.arc(w * l, h * (y - 0.06), h * 0.06, Math.PI / 2, -Math.PI * 0.75, true);
    g.stroke();
  }
  g.strokeStyle = '#c4683f';
  g.lineWidth = h * 0.045;
  g.beginPath();
  g.moveTo(w * 0.86, h * 0.36);
  g.quadraticCurveTo(w * 0.885, h * 0.2, w * 0.905, h * 0.36);
  g.quadraticCurveTo(w * 0.925, h * 0.2, w * 0.955, h * 0.33);
  g.stroke();
  g.fillStyle = '#1f4e8c';
  g.textBaseline = 'middle';
  g.textAlign = 'center';
  // Hand lettering: every letter a little off the line.
  const text = 'A Nortada';
  let size = h * 0.72;
  do {
    g.font = `italic 700 ${size}px ${BRUSH}`;
    size -= 2;
  } while (g.measureText(text).width > w * 0.6 && size > 10);
  let x = w * 0.53 - g.measureText(text).width / 2;
  g.textAlign = 'left';
  [...text].forEach((ch, k) => {
    g.save();
    g.translate(x, h * (0.54 + 0.025 * Math.sin(k * 2.3)));
    g.rotate(0.05 * Math.sin(k * 1.7));
    g.fillText(ch, 0, 0);
    g.restore();
    x += g.measureText(ch).width;
  });
}

function menu(g, w, h) {
  g.fillStyle = '#6d4a30';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#23302b';
  g.fillRect(w * 0.06, h * 0.05, w * 0.88, h * 0.9);
  g.fillStyle = '#f1eee2';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  ['HOJE', 'sopa do mar', 'bifana', 'sardinhas', 'bica · imperial'].forEach((t, k) => fit(g, t, w / 2, h * (0.16 + 0.17 * k), w * 0.76, h * (k ? 0.13 : 0.15), k ? BRUSH : SIGNBOARD));
}

function clock(g, w, h) {
  const r = w / 2;
  g.translate(r, h / 2);
  g.fillStyle = '#20262b';
  g.beginPath(); g.arc(0, 0, r * 0.98, 0, 7); g.fill();
  g.fillStyle = '#f7f4ea';
  g.beginPath(); g.arc(0, 0, r * 0.86, 0, 7); g.fill();
  g.strokeStyle = '#20262b';
  for (let k = 0; k < 12; k++) {
    g.lineWidth = k % 3 ? r * 0.05 : r * 0.1;
    const a = (k * Math.PI) / 6;
    g.beginPath(); g.moveTo(Math.sin(a) * r * 0.66, Math.cos(a) * r * 0.66); g.lineTo(Math.sin(a) * r * 0.8, Math.cos(a) * r * 0.8); g.stroke();
  }
  g.lineCap = 'round';
  g.lineWidth = r * 0.1;
  g.beginPath(); g.moveTo(0, 0); g.lineTo(r * 0.36, r * 0.3); g.stroke();
  g.lineWidth = r * 0.07;
  g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -r * 0.7); g.stroke();
}

/** Azulejo panel with a caravel-less sea: a sun over waves, for the fronts of chapels. */
function panel(g, w, h) {
  g.fillStyle = '#e9ecec';
  g.fillRect(0, 0, w, h);
  const blue = (a) => `rgba(24,62,128,${a})`;
  g.strokeStyle = blue(0.95);
  g.lineWidth = w * 0.05;
  g.strokeRect(w * 0.06, h * 0.045, w * 0.88, h * 0.91);
  g.lineWidth = w * 0.015;
  g.strokeRect(w * 0.12, h * 0.085, w * 0.76, h * 0.83);
  g.fillStyle = blue(0.75);
  g.beginPath(); g.arc(w / 2, h * 0.42, w * 0.17, 0, 7); g.fill();
  g.lineWidth = w * 0.02;
  for (let k = 0; k < 16; k++) {
    const a = (k * Math.PI) / 8;
    g.beginPath(); g.moveTo(w / 2 + Math.cos(a) * w * 0.21, h * 0.42 + Math.sin(a) * w * 0.21);
    g.lineTo(w / 2 + Math.cos(a) * w * (k % 2 ? 0.27 : 0.32), h * 0.42 + Math.sin(a) * w * (k % 2 ? 0.27 : 0.32)); g.stroke();
  }
  for (let row = 0; row < 4; row++) {
    g.strokeStyle = blue(0.9 - row * 0.12);
    g.beginPath();
    for (let x = 0.14; x < 0.87; x += 0.01) g.lineTo(w * x, h * (0.7 + row * 0.055) + Math.sin(x * 40 + row) * h * 0.012);
    g.stroke();
  }
  g.strokeStyle = 'rgba(120,135,150,.45)';
  g.lineWidth = 1;
  for (let k = 1; k < 8; k++) { g.beginPath(); g.moveTo((w * k) / 8, 0); g.lineTo((w * k) / 8, h); g.stroke(); }
  for (let k = 1; k < 12; k++) { g.beginPath(); g.moveTo(0, (h * k) / 12); g.lineTo(w, (h * k) / 12); g.stroke(); }
}

const BLUE = '#1f4e8c';
const station = (name) => board(BLUE, '#ffffff', name, { edge: '#ffffff', size: 0.62 });

/** Name → [width, height in pixels, painter]. */
const LIST = {
  nortada: [512, 128, nortada],
  mare: [512, 96, board('#f1ede0', '#a5342b', 'MARÉ', { edge: '#a5342b', sub: 'APETRECHOS DE PESCA' })],
  bia: [512, 96, board('#f0b429', '#22262a', 'OFICINA DA BIA', { edge: '#22262a', sub: 'MECÂNICA · CHAPA · PINTURA' })],
  casino: [384, 96, letters('#ffe7b0', 'CASINO')],
  hotel: [320, 96, letters('#fff3d6', 'HOTEL')],
  hospital: [384, 96, board('#ffffff', BLUE, 'HOSPITAL')],
  urgencia: [320, 64, board('#b3261e', '#ffffff', 'URGÊNCIA')],
  market: [384, 80, letters('#1f4e8c', 'MERCADO')],
  shopping: [512, 80, letters('#22313d', 'CENTRO COMERCIAL')],
  circuit: [400, 80, letters('#ffffff', 'AUTÓDROMO')],
  spray: [416, 96, board('#c4483a', '#fff7e2', 'PINTURA RÁPIDA', { edge: '#fff7e2' })],
  garage: [320, 72, board('#2c5a46', '#f4f0e2', 'GARAGEM', { edge: '#f4f0e2' })],
  boathouse: [384, 80, board('#f4f1e8', BLUE, 'ABRIGO DE BARCOS', { edge: BLUE })],
  site: [288, 96, board('#ffffff', '#a5342b', 'OBRA', { edge: '#a5342b', sub: 'ENTRADA PROIBIDA' })],
  render: [384, 96, board('#dfe7e6', '#33505c', 'VISTA NOVA', { sub: 'APARTAMENTOS SOBRE O MAR · BREVEMENTE' })],
  transom: [320, 64, board('#1c2c46', '#f0e6c8', 'LAST ORDERS', { font: 'Georgia,serif', sub: 'CASCAIS' })],
  sale: [192, 64, board('#f2ecd8', '#a5342b', 'VENDE-SE')],
  exits: [192, 64, board('#1f4e8c', '#ffffff', 'BOXES')],
  menu: [128, 176, menu],
  clock: [128, 128, clock],
  panel: [128, 192, panel],
  cascais: [336, 64, station('CASCAIS')],
  estoril: [336, 64, station('ESTORIL')],
  monte_estoril: [336, 64, station('MONTE ESTORIL')],
  parede: [336, 64, station('PAREDE')],
  sao_joao: [336, 64, station('SÃO JOÃO DO ESTORIL')],
  sao_pedro: [336, 64, station('SÃO PEDRO DO ESTORIL')],
};

/** Name → `{ uv: [u0, v0, u1, v1], ratio }` in the atlas, v downwards; packed in shelves with 4 pixels between. */
export const SIGNS = (() => {
  const out = {};
  const names = Object.keys(LIST).sort((a, b) => LIST[b][1] - LIST[a][1] || (a < b ? -1 : 1));
  const shelves = [];
  let y = 2;
  for (const name of names) {
    const [w, h] = LIST[name];
    let s = shelves.find((k) => k.x + w + 2 <= ATLAS.w && k.h >= h);
    if (!s) {
      shelves.push(s = { x: 2, y, h });
      y += h + 4;
    }
    out[name] = { px: [s.x, s.y, w, h], ratio: w / h, uv: [s.x / ATLAS.w, s.y / ATLAS.h, (s.x + w) / ATLAS.w, (s.y + h) / ATLAS.h] };
    s.x += w + 4;
  }
  if (y > ATLAS.h) throw new Error(`sign atlas is ${y} pixels high`);
  return out;
})();

/** Paint all signs into a 2D context of the size of `ATLAS`. */
export function drawSigns(g) {
  g.clearRect(0, 0, ATLAS.w, ATLAS.h);
  for (const [name, { px }] of Object.entries(SIGNS)) {
    const [x, y, w, h] = px;
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
    g.translate(x, y);
    LIST[name][2](g, w, h);
    g.restore();
  }
}
