/** One small texture with all lettering of the vehicles: plate characters and livery words. */
import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RedFormat } from 'three';

/** Characters of the plates, in the order of the cells. */
export const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789·';
/** Words, by the index that a text style carries in its shade. */
export const WORDS = ['TÁXI', 'POLÍCIA', 'AMBULÂNCIA', 'CASCAIS · ESTORIL'];

export const ATLAS = { width: 1024, height: 512, cell: [64, 96], perRow: 16, wordTop: 288, word: [512, 112] };

/** Draw the atlas and wrap it in a single-channel texture. */
export function createAtlas() {
  const { width, height, cell, perRow, wordTop, word } = ATLAS;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, width, height);
  g.fillStyle = '#fff';
  g.textBaseline = 'alphabetic';
  // Letters are measured and stretched into their cells, so that the font of the machine matters little.
  const fit = (text, x, y, w, h, font, capHeight) => {
    g.font = font;
    const m = g.measureText(text);
    const ink = Math.max(m.actualBoundingBoxLeft + m.actualBoundingBoxRight, 1);
    g.save();
    g.translate(x + w / 2, y + h);
    g.scale(Math.min(w / ink, text.length === 1 ? 1.15 : 9), h / capHeight);
    g.fillText(text, (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2, 0);
    g.restore();
  };
  [...GLYPHS].forEach((c, i) => {
    fit(c, (i % perRow) * cell[0] + 8, Math.floor(i / perRow) * cell[1] + 10, cell[0] - 16, cell[1] - 20, 'bold 100px "Barlow Condensed", "Arial Narrow", Arial, sans-serif', 72);
  });
  WORDS.forEach((t, i) => {                                    // room above for the accents
    fit(t, (i % 2) * word[0] + 10, wordTop + Math.floor(i / 2) * word[1] + 30, word[0] - 20, word[1] - 40, 'bold 100px "Barlow Condensed", "Arial Narrow", Arial, sans-serif', 73);
  });
  const texture = new CanvasTexture(canvas);
  texture.name = 'vehicles.lettering';
  texture.format = RedFormat;
  texture.colorSpace = NoColorSpace;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = 4;
  return texture;
}

/** Plate text → the number the shader decodes: (letters · 26) · 10000 + digits. Null when it is no `CS·0000` plate. */
export function encodePlate(text) {
  const m = /^([A-Z])([A-Z])[·.\- ]?(\d{4})$/.exec(text);
  return m ? ((m[1].charCodeAt(0) - 65) * 26 + m[2].charCodeAt(0) - 65) * 10000 + Number(m[3]) : null;
}
