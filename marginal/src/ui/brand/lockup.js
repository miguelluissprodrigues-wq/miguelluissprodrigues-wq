/**
 * The name of the game as vector shapes of our own (GAME_DESIGN C6): CASCAIS in tall, slightly slanted capitals from
 * amber to coral with a deep blue outline and drop, CITY on a tile-blue plate at four degrees, *Costa do Sol* in small
 * capitals. Under 64 px of height the tag line goes and the plate stands beside the name.
 */
import { INK } from './palette.js';
import { setLine, letters } from './letters.js';

let serial = 0;
const SLANT = -9;

/**
 * @param {{ height?: number, tone?: 'sunset'|'cream', id?: string }} [o] `height` in CSS px, 0: the box sizes it;
 *   `tone`: `sunset` for pictures and dark panels, `cream` in one light colour; `id`: prefix of the gradient's id
 * @returns {string} an `<svg>`
 */
export function lockup({ height = 0, tone = 'sunset', id = 'lockup' + ++serial } = {}) {
  if (tone !== 'sunset' && tone !== 'cream') throw new RangeError('no such tone: ' + tone);
  if (!Number.isFinite(height) || height < 0) throw new RangeError('no such height: ' + height);
  const small = height > 0 && height < 64;
  const name = setLine('CASCAIS', { gap: 6 });
  const sunset = tone === 'sunset';
  const fill = sunset ? `url(#${id})` : INK.cream;
  const each = (more) => name.parts.map(([x, d]) => `<path transform="translate(${x})" d="${d}"${more}/>`).join('');
  const slanted = (dx, dy, inner) => `<g transform="translate(${18 + dx} ${8 + dy}) skewX(${SLANT})">${inner}</g>`;
  const outline = ` stroke="${INK.navy}" stroke-width="13" stroke-linejoin="round" fill="${INK.navy}"`;
  const width = name.width;
  let s = '';
  if (sunset) {
    // One fill over the whole word: the gradient is in the coordinates of each letter, all of one height.
    s += `<defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="100">`
      + `<stop offset=".08" stop-color="${INK.amber}"/><stop offset=".56" stop-color="${INK.coral}"/><stop offset="1" stop-color="${INK.ember}"/></linearGradient></defs>`;
    s += slanted(5, 7, each(outline)) + slanted(0, 0, each(outline));
  }
  s += slanted(0, 0, `<g fill-rule="evenodd" fill="${fill}">${each('')}</g>`);
  const plate = (x, y, k) => `<g transform="translate(${x} ${y}) rotate(-4) scale(${k})">`
    + (sunset ? `<path fill="${INK.navy}" d="M-3 0h162v62h-162z"/>` : '')
    + `<path fill="${INK.cobalt}" stroke="${INK.cream}" stroke-width="4" d="M0-4h152v58H0z"/>`
    + `<path fill="none" stroke="${INK.cobaltLight}" stroke-width="1.500" d="M6 2h140v46H6z"/>`.replace('.500', '.5')
    + letters('CITY', { x: 76, y: 9, height: 32, fill: INK.cream, gap: 34, centre: true }) + '</g>';
  let box;
  if (small) {
    s += plate(width + 26, 34, 1.36);
    box = [width + 26 + 222, 124];
  } else {
    const tag = (fill) => letters('COSTA DO SOL', { x: 199, y: 126, height: 22, gap: 15, fill });
    const wave = (stroke, w) => `<path fill="none" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round" d="M199 163q13-9 26 0t26 0 26 0 26 0 26 0 25 0"/>`;
    s += plate(16, 118, 1.06);
    if (sunset) {
      s += `<g stroke="${INK.navy}" stroke-width="40" stroke-linejoin="round">${tag(INK.navy)}</g>${wave(INK.navy, 12)}`;
    }
    s += tag(INK.cream) + wave(sunset ? INK.amber : INK.cream, 4.5);
    box = [width + 34, 178];
  }
  const [w, h] = box.map(Math.ceil);
  const size = height ? ` width="${Math.round((height * (w + 5)) / (h + 6))}" height="${height}"` : '';
  return `<svg viewBox="-5 -3 ${w + 5} ${h + 6}"${size} role="img" aria-label="Cascais City — Costa do Sol">${s}</svg>`;
}
