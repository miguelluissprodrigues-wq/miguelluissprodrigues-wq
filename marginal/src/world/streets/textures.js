/**
 * The two pictures the streets need: a tileable detail texture made of numbers, and the sign atlas drawn on a canvas.
 */
import {
  CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, RepeatWrapping, SRGBColorSpace, UnsignedByteType,
} from 'three';
import { mulberry32 } from '../../core/hash.js';
import { ATLAS } from './modelwriter.js';
import { pacer } from './writer.js';

export const DETAIL_SIZE = 256;
const STONES = 9;                                   // cells of the rubble pattern across the picture

/** Tileable value noise with `cells` cells across the picture. */
function noise(size, cells, seed) {
  const r = mulberry32(seed);
  const g = Float32Array.from({ length: cells * cells }, r);
  return (x, y) => {
    const u = (x / size) * cells;
    const v = (y / size) * cells;
    const i = Math.floor(u);
    const j = Math.floor(v);
    let a = u - i;
    let b = v - j;
    a = a * a * (3 - 2 * a);
    b = b * b * (3 - 2 * b);
    const at = (p, q) => g[(q % cells) * cells + (p % cells)];
    return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
  };
}

/**
 * Bytes of the detail picture: R fine grain, G soft blotches, B shade of the stone a point lies on, A its height
 * (0 in the joint, 1 on the face). Generator, returns the array.
 */
export function* detailData(size = DETAIL_SIZE) {
  const out = new Uint8Array(size * size * 4);
  const due = pacer();
  const fine = [noise(size, 128, 1), noise(size, 64, 2)];
  const soft = [noise(size, 4, 3), noise(size, 9, 4), noise(size, 22, 5)];
  const wobble = [noise(size, 16, 6), noise(size, 16, 7)];
  const r = mulberry32(11);
  const rows = 12;                                  // stones are wider than high
  const seeds = Array.from({ length: STONES * rows }, () => [0.15 + 0.7 * r(), 0.2 + 0.6 * r(), r()]);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const k = 4 * (y * size + x);
      out[k] = 255 * (0.6 * fine[0](x, y) + 0.4 * fine[1](x, y));
      out[k + 1] = 255 * (0.5 * soft[0](x, y) + 0.3 * soft[1](x, y) + 0.2 * soft[2](x, y));
      const u = (x / size) * STONES + 0.35 * (wobble[0](x, y) - 0.5);
      const v = (y / size) * rows + 0.35 * (wobble[1](x, y) - 0.5);
      let d1 = 9;
      let d2 = 9;
      let shade = 0;
      for (let j = Math.floor(v) - 1; j <= Math.floor(v) + 1; j++) {
        for (let i = Math.floor(u) - 1; i <= Math.floor(u) + 1; i++) {
          const s = seeds[((j + rows) % rows) * STONES + ((i + STONES) % STONES)];
          const d = Math.max(Math.abs(u - i - s[0]) * 0.9, Math.abs(v - j - s[1])) * 0.6 + 0.4 * Math.hypot(u - i - s[0], v - j - s[1]);
          if (d < d1) {
            d2 = d1;
            d1 = d;
            shade = s[2];
          } else if (d < d2) d2 = d;
        }
      }
      out[k + 2] = 255 * shade;
      const h = Math.max(0, Math.min(1, (d2 - d1 - 0.05) / 0.16));
      out[k + 3] = 255 * h * h * (3 - 2 * h);
    }
    if (due()) yield;
  }
  return out;
}

/** @param {Uint8Array} data from `detailData` */
export function detailTexture(data, anisotropy) {
  const t = new DataTexture(data, DETAIL_SIZE, DETAIL_SIZE, RGBAFormat, UnsignedByteType);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = anisotropy;
  t.needsUpdate = true;
  return t;
}

const FONT = '"Overpass", "Arial Narrow", "Helvetica Neue", Arial, sans-serif';

/** Walking figure in a box of 1 × 1 at (x, y), k pixels high. */
function walker(g, x, y, k, colour) {
  g.save();
  g.translate(x, y);
  g.scale(k, k);
  g.strokeStyle = g.fillStyle = colour;
  g.lineCap = g.lineJoin = 'round';
  g.beginPath();
  g.arc(0.53, 0.12, 0.085, 0, 7);
  g.fill();
  const line = (w, ...p) => {
    g.lineWidth = w;
    g.beginPath();
    g.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
    g.stroke();
  };
  line(0.15, 0.5, 0.3, 0.48, 0.55);
  line(0.09, 0.5, 0.56, 0.62, 0.74, 0.7, 0.95);
  line(0.09, 0.47, 0.56, 0.4, 0.76, 0.24, 0.95);
  line(0.065, 0.53, 0.28, 0.66, 0.42, 0.78, 0.46);
  line(0.065, 0.46, 0.28, 0.32, 0.4, 0.26, 0.54);
  g.restore();
}
/** Standing figure. */
function stander(g, x, y, k, colour) {
  g.save();
  g.translate(x, y);
  g.scale(k, k);
  g.fillStyle = colour;
  g.beginPath();
  g.arc(0.5, 0.12, 0.085, 0, 7);
  g.fill();
  g.fillRect(0.38, 0.23, 0.24, 0.36);
  g.fillRect(0.29, 0.24, 0.07, 0.34);
  g.fillRect(0.64, 0.24, 0.07, 0.34);
  g.fillRect(0.39, 0.57, 0.1, 0.38);
  g.fillRect(0.51, 0.57, 0.1, 0.38);
  g.restore();
}

/** Draw the sign faces. Portuguese forms: red octagon, red-rimmed triangle on its point, blue square with a white triangle. */
export function drawAtlas(canvas) {
  const size = canvas.width;
  const g = canvas.getContext('2d');
  g.fillStyle = '#808487';
  g.fillRect(0, 0, size, size);
  const place = (name, f) => {
    const [x, y, w, h] = ATLAS[name].map((v) => v * size);
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
    g.translate(x, y);
    f(w, h);
    g.restore();
  };
  const RED = '#C1121C';
  const BLUE = '#0E4C96';
  const WHITE = '#F6F6F2';
  const path = (...p) => {
    g.beginPath();
    g.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
    g.closePath();
  };
  place('stop', (w) => {
    g.fillStyle = WHITE;
    g.fillRect(0, 0, w, w);
    const o = (r) => Array.from({ length: 8 }, (_, k) => [w / 2 + Math.cos(Math.PI / 8 + (k * Math.PI) / 4) * r, w / 2 + Math.sin(Math.PI / 8 + (k * Math.PI) / 4) * r]).flat();
    g.fillStyle = RED;
    path(...o(w * 0.505));
    g.fill();
    g.fillStyle = WHITE;
    g.font = `bold ${Math.round(w * 0.36)}px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.save();
    g.translate(w / 2, w * 0.52);
    const fit = (w * 0.78) / g.measureText('STOP').width;
    g.scale(Math.min(1, fit), 1.05);
    g.fillText('STOP', 0, 0);
    g.restore();
  });
  place('giveWay', (w, h) => {
    g.fillStyle = RED;
    g.fillRect(0, 0, w, h);
    g.fillStyle = WHITE;
    path(w * 0.17, h * 0.1, w * 0.83, h * 0.1, w * 0.5, h * 0.76);
    g.fill();
  });
  place('crossing', (w, h) => {
    g.fillStyle = WHITE;
    g.fillRect(0, 0, w, h);
    g.fillStyle = BLUE;
    g.fillRect(w * 0.025, h * 0.025, w * 0.95, h * 0.95);
    g.fillStyle = WHITE;
    path(w * 0.5, h * 0.1, w * 0.91, h * 0.85, w * 0.09, h * 0.85);
    g.fill();
    g.fillStyle = '#15181A';
    for (let k = 0; k < 5; k++) path(w * (0.2 + 0.125 * k), h * 0.82, w * (0.26 + 0.125 * k), h * 0.82, w * (0.28 + 0.1 * k), h * 0.73, w * (0.235 + 0.1 * k), h * 0.73), g.fill();
    walker(g, w * 0.3, h * 0.3, w * 0.42, '#15181A');
  });
  place('bus', (w, h) => {
    g.fillStyle = WHITE;
    g.fillRect(0, 0, w, h);
    g.fillStyle = BLUE;
    g.fillRect(w * 0.05, h * 0.035, w * 0.9, h * 0.62);
    g.fillStyle = WHITE;
    g.beginPath();
    g.roundRect(w * 0.22, h * 0.12, w * 0.56, h * 0.4, w * 0.07);
    g.fill();
    g.fillStyle = BLUE;
    g.fillRect(w * 0.28, h * 0.17, w * 0.44, h * 0.17);
    g.fillRect(w * 0.27, h * 0.42, w * 0.1, h * 0.04);
    g.fillRect(w * 0.63, h * 0.42, w * 0.1, h * 0.04);
    g.fillStyle = WHITE;
    g.fillRect(w * 0.28, h * 0.51, w * 0.12, h * 0.07);
    g.fillRect(w * 0.6, h * 0.51, w * 0.12, h * 0.07);
    g.fillStyle = BLUE;
    g.font = `bold ${Math.round(h * 0.17)}px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('BUS', w / 2, h * 0.82);
  });
  place('timetable', (w, h) => {
    g.fillStyle = WHITE;
    g.fillRect(0, 0, w, h);
    g.fillStyle = BLUE;
    g.fillRect(0, 0, w, h * 0.13);
    g.fillStyle = '#3A4043';
    for (let r = 0; r < 15; r++) for (let c = 0; c < 6; c++) if ((r * 7 + c * 5) % 9) g.fillRect(w * (0.09 + c * 0.145), h * (0.2 + r * 0.05), w * 0.09, h * 0.018);
  });
  const bank = (name, colour, draw) => place(name, (w, h) => {
    g.fillStyle = colour;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = g.fillStyle = WHITE;
    g.lineWidth = w * 0.07;
    draw(w, h);
  });
  bank('glass', '#2E7D43', (w, h) => {
    g.fillRect(w * 0.44, h * 0.12, w * 0.12, h * 0.25);
    g.beginPath();
    g.roundRect(w * 0.35, h * 0.33, w * 0.3, h * 0.55, w * 0.06);
    g.fill();
  });
  bank('paper', '#2560A8', (w, h) => {
    for (const d of [0, 0.12, 0.24]) g.strokeRect(w * (0.18 + d), h * (0.18 + d), w * 0.4, h * 0.4);
  });
  bank('pack', '#E7B91F', (w, h) => {
    g.beginPath();
    g.roundRect(w * 0.3, h * 0.28, w * 0.4, h * 0.6, w * 0.05);
    g.fill();
    g.fillRect(w * 0.42, h * 0.12, w * 0.16, h * 0.1);
  });
  place('bin', (w, h) => {
    g.fillStyle = WHITE;
    g.fillRect(0, 0, w, h);
  });
  place('manRed', (w) => {
    g.fillStyle = '#0B0B0B';
    g.fillRect(0, 0, w, w);
    stander(g, w * 0.06, w * 0.05, w * 0.88, '#FF3A2A');
  });
  place('manGreen', (w) => {
    g.fillStyle = '#0B0B0B';
    g.fillRect(0, 0, w, w);
    walker(g, w * 0.03, w * 0.05, w * 0.88, '#2BE58F');
  });
}

/** The atlas as a texture. @param {number} size pixels a side */
export function signTexture(size, anisotropy) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  drawAtlas(canvas);
  const t = new CanvasTexture(canvas);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = anisotropy;
  t.generateMipmaps = true;
  t.minFilter = LinearMipmapLinearFilter;
  // The staging canvas is not needed after the upload (docs/PHONE.md 6).
  t.onUpdate = () => { canvas.width = canvas.height = 0; };
  return t;
}
