/**
 * Actions and default bindings (DESIGN 4.5). Physical inputs are strings: a
 * `KeyboardEvent.code`, `Mouse0…2`, `WheelUp/Down`, `Pad0…15`, `PadUp/Down/Left/Right`
 * (left stick as a D-pad) or `Touch:<action>`.
 */
export const BUTTONS = [
  'sprint', 'jump', 'crouch', 'interact', 'enterExit', 'attack', 'aim', 'reload', 'weaponNext', 'weaponPrev',
  'handbrake', 'horn', 'headlights', 'radioNext', 'radioPrev', 'lookBack', 'cameraNext', 'phone', 'map', 'pause',
  'confirm', 'back', 'menuUp', 'menuDown', 'menuLeft', 'menuRight', 'debugToggle',
];
export const AXES = ['moveX', 'moveY', 'steer', 'throttle', 'brake'];

export const BASE_CONTEXTS = ['foot', 'vehicle'];
export const OVERLAY_CONTEXTS = ['menu', 'map', 'phone', 'photo', 'dialog'];

const BOTH = {
  cameraNext: ['KeyV'], phone: ['KeyT'], map: ['KeyM'], pause: ['KeyP', 'Escape'], debugToggle: ['Backquote', 'F3'],
};
const MOVE = {
  'moveX+': ['KeyD'], 'moveX-': ['KeyA'], 'moveY+': ['KeyW'], 'moveY-': ['KeyS'],
};
const ARROW_LOOK = {
  'lookX+': ['ArrowRight'], 'lookX-': ['ArrowLeft'], 'lookY+': ['ArrowUp'], 'lookY-': ['ArrowDown'],
};
const MENU = {
  menuUp: ['ArrowUp', 'KeyW'], menuDown: ['ArrowDown', 'KeyS'],
  menuLeft: ['ArrowLeft', 'KeyA'], menuRight: ['ArrowRight', 'KeyD'],
  confirm: ['Enter', 'NumpadEnter', 'Space'], back: ['Escape', 'Backspace'],
  map: ['KeyM'], phone: ['KeyT'], pause: ['KeyP'], debugToggle: ['Backquote', 'F3'],
};

/** Keyboard and mouse. A name with a sign is one half of an axis; `lookX±`, `lookY±` turn the view. */
export const KEYS = {
  foot: {
    ...BOTH, ...MOVE, ...ARROW_LOOK,
    sprint: ['ShiftLeft'], jump: ['Space'], crouch: ['KeyC'], interact: ['KeyE'], enterExit: ['KeyF'],
    attack: ['Mouse0'], aim: ['Mouse2'], reload: ['KeyR'], weaponNext: ['KeyQ', 'WheelDown'], weaponPrev: ['WheelUp'],
  },
  vehicle: {
    ...BOTH,
    'throttle+': ['KeyW', 'ArrowUp'], 'brake+': ['KeyS', 'ArrowDown'],
    'steer+': ['KeyD', 'ArrowRight'], 'steer-': ['KeyA', 'ArrowLeft'],
    handbrake: ['Space'], enterExit: ['KeyF'], interact: ['KeyE'], horn: ['KeyH'], headlights: ['KeyL'],
    lookBack: ['KeyC'], radioNext: ['KeyR'], radioPrev: ['KeyQ'],
    attack: ['Mouse0'], aim: ['Mouse2'], weaponNext: ['KeyX'],
  },
  menu: MENU, map: MENU, phone: MENU, dialog: MENU,
  photo: {
    ...MOVE, ...ARROW_LOOK, jump: ['Space'], crouch: ['KeyC'], confirm: ['Enter', 'NumpadEnter'],
    back: ['Escape', 'Backspace'], pause: ['KeyP'], debugToggle: ['Backquote', 'F3'],
  },
};

const PAD_BOTH = { phone: ['Pad12'], cameraNext: ['Pad13'], map: ['Pad8'], pause: ['Pad9'] };
const PAD_MENU = {
  confirm: ['Pad0'], back: ['Pad1'], map: ['Pad8'], pause: ['Pad9'],
  menuUp: ['Pad12', 'PadUp'], menuDown: ['Pad13', 'PadDown'],
  menuLeft: ['Pad14', 'PadLeft'], menuRight: ['Pad15', 'PadRight'],
};

/** Gamepad buttons, standard mapping. Sticks and triggers are read by the provider. */
export const PAD = {
  foot: {
    ...PAD_BOTH, attack: ['Pad7'], aim: ['Pad6'], jump: ['Pad0'], reload: ['Pad1'], interact: ['Pad2'],
    enterExit: ['Pad3'], weaponPrev: ['Pad4'], weaponNext: ['Pad5'], sprint: ['Pad10'], crouch: ['Pad11'],
  },
  vehicle: {
    ...PAD_BOTH, handbrake: ['Pad0'], interact: ['Pad2'], enterExit: ['Pad3'], radioPrev: ['Pad4'],
    radioNext: ['Pad5'], horn: ['Pad10'], lookBack: ['Pad11'], headlights: ['Pad14'],
    attack: ['Pad1'], weaponNext: ['Pad15'],                 // no button is left for `aim` there: `attack` raises the weapon too
    'throttle+': ['Pad7'], 'brake+': ['Pad6'],
  },
  menu: PAD_MENU, map: PAD_MENU, phone: PAD_MENU, dialog: PAD_MENU,
  photo: { confirm: ['Pad0'], back: ['Pad1'], jump: ['Pad5'], crouch: ['Pad4'], pause: ['Pad9'] },
};

/** Codes whose browser default is always prevented in gameplay contexts. */
export const PREVENTED = new Set([
  'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab', 'Quote', 'Slash', 'Backspace',
]);

/** Invert a binding table: physical input → list of action names. */
export function invert(table) {
  const out = new Map();
  for (const [action, codes] of Object.entries(table)) {
    for (const code of codes) out.set(code, [...(out.get(code) || []), action]);
  }
  return out;
}
