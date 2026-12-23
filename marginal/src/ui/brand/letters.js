/**
 * Our own capitals and figures as outlines, 100 units high: heavy, narrow, with round shoulders. For the lockup, the
 * stamps and the signs in the pictures (lettering in pictures is drawn, never set).
 */
const T = 17;
const O = 'M20 0H26Q46 0 46 20V80Q46 100 26 100H20Q0 100 0 80V20Q0 0 20 0ZM23 14Q17 14 17 20V80Q17 86 23 86T29 80V20Q29 14 23 14Z';

/** letter → [advance width, path]; holes by even-odd. */
const GLYPHS = {
  A: [50, 'M0 100L14 0H36L50 100H33L30.6 80H19.4L17 100ZM21.2 65H28.8L25 30Z'],
  B: [46, 'M0 0H26Q45 0 45 20V32Q45 44 36 49Q46 54 46 66V80Q46 100 26 100H0ZM17 15V42H22Q28 42 28 36V21Q28 15 22 15ZM17 57V85H23Q29 85 29 79V63Q29 57 23 57Z'],
  C: [46, 'M46 35V20Q46 0 26 0H20Q0 0 0 20V80Q0 100 20 100H26Q46 100 46 80V64H29V80Q29 86 23 86T17 80V20Q17 14 23 14T29 20V35Z'],
  D: [46, 'M0 0H26Q46 0 46 20V80Q46 100 26 100H0ZM17 15V85H23Q29 85 29 79V21Q29 15 23 15Z'],
  E: [40, 'M0 0H40V15H17V42H35V57H17V85H40V100H0Z'],
  F: [39, 'M0 0H39V15H17V43H34V58H17V100H0Z'],
  G: [46, 'M46 35V20Q46 0 26 0H20Q0 0 0 20V80Q0 100 20 100H26Q46 100 46 80V47H23V61H30V80Q30 86 23.5 86T17 80V20Q17 14 23 14T29 20V35Z'],
  H: [48, `M0 0H${T}V41H31V0H48V100H31V57H${T}V100H0Z`],
  I: [17, 'M0 0H17V100H0Z'],
  J: [38, 'M21 0H38V80Q38 100 19 100T0 80V68H16V80Q16 86 18.5 86T21 80Z'],
  L: [40, 'M0 0H17V85H40V100H0Z'],
  M: [62, 'M0 0H21L31 48 41 0H62V100H46V38L36 84H26L16 38V100H0Z'],
  N: [49, 'M0 0H18L33 52V0H49V100H32L16 46V100H0Z'],
  O: [46, O],
  P: [45, 'M0 0H26Q45 0 45 20V42Q45 62 26 62H17V100H0ZM17 15V47H22Q28 47 28 41V21Q28 15 22 15Z'],
  R: [47, 'M0 0H26Q45 0 45 20V36Q45 50 36 55L47 100H29L20 58H17V100H0ZM17 15V44H22Q28 44 28 38V21Q28 15 22 15Z'],
  S: [46, 'M46 32V20Q46 0 26 0H20Q0 0 0 20V30Q0 45 11 51L25 58.5Q29 61 29 66V80Q29 86 23 86T17 80V67H0V80Q0 100 20 100H26Q46 100 46 80V63Q46 49 35 43L21 35.5Q17 33 17 29V20Q17 14 23 14T29 20V32Z'],
  T: [46, 'M0 0H46V15H31.5V100H14.5V15H0Z'],
  U: [47, 'M0 0H17V80Q17 86 23.5 86T30 80V0H47V80Q47 100 27 100H20Q0 100 0 80Z'],
  V: [50, 'M0 0H17L25 66 33 0H50L35 100H15Z'],
  X: [50, 'M0 0H18L25 30 32 0H50L35 49 50 100H32L25 68 18 100H0L15 49Z'],
  Y: [50, 'M0 0H18L25 36 32 0H50L33.5 62V100H16.5V62Z'],
  0: [46, O],
  1: [29, 'M12 0H29V100H12V24L0 30V14Z'],
  2: [45, 'M0 34V20Q0 0 19 0H26Q45 0 45 20V34Q45 44 38 53L19 85H45V100H0V86L24 47Q28 41 28 34V20Q28 14 22.5 14T17 20V34Z'],
  3: [45, 'M0 30V20Q0 0 19 0H26Q45 0 45 20V32Q45 45 36 49Q45 54 45 66V80Q45 100 26 100H19Q0 100 0 80V69H17V80Q17 86 22.5 86T28 80V64Q28 57 22 57H16V43H22Q28 43 28 36V20Q28 14 22.5 14T17 20V30Z'],
  5: [45, 'M2 0H42V15H18V37Q21 34 27 34Q45 34 45 54V80Q45 100 26 100H19Q0 100 0 80V68H17V80Q17 86 22.5 86T28 80V55Q28 48 23 48T17 54H2Z'],
  8: [46, 'M20 0H26Q45 0 45 20V32Q45 43 37 49Q46 55 46 66V80Q46 100 26 100H20Q0 100 0 80V66Q0 55 9 49Q1 43 1 32V20Q1 0 20 0ZM23 14Q17.5 14 17.5 20V36Q17.5 43 23 43T28.5 36V20Q28.5 14 23 14ZM23 57Q17 57 17 64V80Q17 86 23 86T29 80V64Q29 57 23 57Z'],
  '$': [46, 'M46 32V24Q46 8 30 6V-6H16V6Q0 8 0 24V33Q0 46 11 52L25 59Q29 61 29 66V78Q29 84 23 84T17 78V67H0V78Q0 92 16 94V106H30V94Q46 92 46 78V63Q46 50 35 44L21 37Q17 35 17 31V22Q17 16 23 16T29 22V32Z'],
  ' ': [22, ''],
  '.': [16, 'M0 84H16V100H0Z'],
  '-': [28, 'M0 44H28V58H0Z'],
};

/**
 * A line of lettering.
 * @param {string} text capitals @param {{ gap?: number }} [o] space between letters, of 100 units of height
 * @returns {{ width: number, parts: [number, string][] }} `parts`: x offset and outline of each letter
 */
export function setLine(text, { gap = 7 } = {}) {
  let x = 0;
  const parts = [];
  for (const ch of text) {
    const glyph = GLYPHS[ch];
    if (!glyph) throw new RangeError('no such letter: ' + ch);
    if (glyph[1]) parts.push([Math.round(x * 10) / 10, glyph[1]]);
    x += glyph[0] + gap;
  }
  return { width: Math.round((x - gap) * 10) / 10, parts };
}

/**
 * Lettering as SVG, left edge and top at x, y.
 * @param {string} text @param {{ x?: number, y?: number, height?: number, fill?: string, gap?: number, centre?: boolean }} [o]
 */
export function letters(text, { x = 0, y = 0, height = 100, fill = '#1B1B1D', gap, centre = false } = {}) {
  const { width, parts } = setLine(text, { gap });
  const k = Math.round(height * 10) / 1000;
  const left = centre ? x - (width * k) / 2 : x;
  return `<g transform="translate(${Math.round(left * 10) / 10} ${y}) scale(${k})" fill="${fill}" fill-rule="evenodd">`
    + parts.map(([dx, d]) => `<path transform="translate(${dx})" d="${d}"/>`).join('') + '</g>';
}
