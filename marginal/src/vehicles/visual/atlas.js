/** One small texture with all lettering of the vehicles: plate characters and livery words. */
import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RedFormat } from 'three';
import { WORDS } from './words.js';

export { WORDS } from './words.js';

/** Characters of the plates, in the order of the cells. */
export const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789·';

export const ATLAS = { width: 1024, height: 512, cell: [64, 96], perRow: 16, wordTop: 288, word: [512, 112], crest: [448, 192, 96] };

/**
 * Draw the atlas and wrap it in a single-channel texture. @param {number} [scale] pixels per unit of `ATLAS`
 * @param {string} [family] CSS font families
 */
export function createAtlas(scale = 1, family = '"Barlow Condensed", "Arial Narrow", Arial, sans-serif') {
  const { width, height, cell, perRow, wordTop, word } = ATLAS;
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const g = canvas.getContext('2d');
  g.scale(scale, scale);
  g.fillStyle = '#000';
  g.fillRect(0, 0, width, height);
  g.fillStyle = '#fff';
  g.textBaseline = 'alphabetic';
  // Letters are measured and stretched into their cells, so that the font of the machine matters little. `room`: units
  // round the box w × h that accents and tails may use; nothing leaves them, so that every cell keeps an empty border.
  const fit = (text, x, y, w, h, capHeight, [left, top, right, bottom]) => {
    g.font = `bold 100px ${family}`;
    const m = g.measureText(text);
    const ink = Math.max(m.actualBoundingBoxLeft + m.actualBoundingBoxRight, 1);
    const tail = Math.max(m.actualBoundingBoxDescent, 0);
    g.save();
    g.beginPath();
    g.rect(x - left, y - top, w + left + right, h + top + bottom);
    g.clip();
    const tall = Math.min(h / capHeight, (h + bottom - 1) / (capHeight + tail));   // a long tail lifts and shrinks the letter
    g.translate(x + w / 2, y + h - Math.max(tail * tall - (bottom - 1), 0));
    g.scale(Math.min(w / ink, text.length === 1 ? 1.15 : 9), tall);
    g.fillText(text, (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2, 0);
    g.restore();
  };
  [...GLYPHS].forEach((c, i) => {
    fit(c, (i % perRow) * cell[0] + 8, Math.floor(i / perRow) * cell[1] + 10, cell[0] - 16, cell[1] - 20, 72, [4, 5, 4, 5]);
  });
  WORDS.forEach((t, i) => {                                    // room above for the accents
    fit(t, (i % 2) * word[0] + 10, wordTop + Math.floor(i / 2) * word[1] + 30, word[0] - 20, word[1] - 40, 73, [5, 25, 5, 5]);
  });
  drawCrest(g, ...ATLAS.crest);
  const texture = new CanvasTexture(canvas);
  texture.name = 'vehicles.lettering';
  texture.format = RedFormat;
  texture.colorSpace = NoColorSpace;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = 8;
  texture.onUpdate = () => {                       // once on the GPU the canvas is not needed: iOS limits canvas memory
    texture.onUpdate = null;
    canvas.width = 0;
    canvas.height = 0;
  };
  return texture;
}

/**
 * The crest of the game's force, invented for it: a shield with a light tower that throws two beams over three waves.
 * @param {CanvasRenderingContext2D} g @param {number} x @param {number} y corner @param {number} size of the cell
 */
function drawCrest(g, x, y, size) {
  g.save();
  g.translate(x + size / 2, y + size / 2);
  g.scale(size / 100, size / 100);
  const path = (points, fill) => { g.fillStyle = fill; g.beginPath(); points.forEach(([a, b], i) => (i ? g.lineTo(a, b) : g.moveTo(a, b))); g.closePath(); g.fill(); };
  const shield = (k) => [[-34 * k, -40 * k], [0, -45 * k], [34 * k, -40 * k], [34 * k, 6 * k], [22 * k, 28 * k], [0, 44 * k], [-22 * k, 28 * k], [-34 * k, 6 * k]];
  path(shield(1), '#fff'); path(shield(0.88), '#000');
  path([[-5, -14], [5, -14], [8, 14], [-8, 14]], '#fff');      // tower, lantern, beams
  path([[-6, -26], [0, -32], [6, -26], [6, -17], [-6, -17]], '#fff');
  path([[-10, -23], [-27, -30], [-27, -16], [-10, -20]], '#fff'); path([[10, -23], [27, -30], [27, -16], [10, -20]], '#fff');
  g.strokeStyle = '#fff'; g.lineWidth = 3.4;
  for (const [k, w] of [[19, 20], [26, 14], [33, 7]]) { g.beginPath(); for (let a = -w; a <= w; a++) g.lineTo(a, k + 2 * Math.sin(a * 0.55)); g.stroke(); }
  g.restore();
}

/** Plate text → the number the shader decodes: (letters · 26) · 10000 + digits. Null when it is no `CS·0000` plate. */
export function encodePlate(text) {
  const m = /^([A-Z])([A-Z])[·.\- ]?(\d{4})$/.exec(text);
  return m ? ((m[1].charCodeAt(0) - 65) * 26 + m[2].charCodeAt(0) - 65) * 10000 + Number(m[3]) : null;
}
