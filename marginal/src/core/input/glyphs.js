/** Labels of keys and buttons for prompts: `ctx.input.glyph(action)`. */
import { KEYS, PAD, BASE_CONTEXTS, OVERLAY_CONTEXTS } from './bindings.js';

const PAD_LABELS = [
  'A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'L3', 'R3', '\u2191', '\u2193', '\u2190', '\u2192',
];
const KEY_LABELS = {
  ArrowUp: '\u2191', ArrowDown: '\u2193', ArrowLeft: '\u2190', ArrowRight: '\u2192', Backquote: '`', F3: 'F3', Escape: 'Esc',
};
const NAMED = new Set(['Space', 'Enter', 'Backspace', 'ShiftLeft', 'Mouse0', 'Mouse2', 'WheelUp', 'WheelDown']);

/** Strings of the `core` namespace that this module needs. */
export const GLYPH_STRINGS = {
  en: {
    Space: 'Space', Enter: 'Enter', Backspace: 'Backspace', ShiftLeft: 'Shift', Mouse0: 'Left click',
    Mouse2: 'Right click', WheelUp: 'Wheel up', WheelDown: 'Wheel down',
  },
  pt: {
    Space: 'Espaço', Enter: 'Enter', Backspace: 'Retrocesso', ShiftLeft: 'Shift', Mouse0: 'Botão esquerdo',
    Mouse2: 'Botão direito', WheelUp: 'Roda para cima', WheelDown: 'Roda para baixo',
  },
};

/** @param {(key: string) => string} t @returns {(action: string, device: string, context: string) => string} */
export function createGlyphs(t) {
  const label = (code) => {
    if (code.startsWith('Pad')) return PAD_LABELS[Number(code.slice(3))] || code;
    if (NAMED.has(code)) return t('core.key.' + code);
    return KEY_LABELS[code] || code.replace(/^(Key|Digit)/, '');
  };
  return (action, device, context) => {
    if (device === 'touch') return t(TOUCHABLE.has(action) ? 'core.touch.' + action : 'core.touch.tap');
    const tables = device === 'gamepad' ? PAD : KEYS;
    // Axes show the key of their positive half; unbound here: the binding of another context.
    for (const c of [context, ...BASE_CONTEXTS, ...OVERLAY_CONTEXTS]) {
      const codes = tables[c][action] || tables[c][action + '+'];
      if (codes) return label(codes[0]);
    }
    return action;
  };
}

const TOUCHABLE = new Set([
  'throttle', 'brake', 'handbrake', 'horn', 'cameraNext', 'enterExit', 'interact', 'jump', 'crouch', 'attack', 'pause', 'map',
]);
