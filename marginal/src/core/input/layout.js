/**
 * The view and the control deck (docs/PHONE.md §2): keeps `data-layout` and `data-touch` on `#app`, the height of
 * the deck in `--deck-h`, and knows where every on-screen control goes.
 *
 * `layoutOf`, `deckHeight` and `controlRects` are pure and unit-tested in Node. CSS pixels throughout.
 *
 * Safe areas come from the CSS variables `--safe-top`, `-right`, `-bottom`, `-left` on `#app`, which are
 * `env(safe-area-inset-*)` unless something (a test, a host) sets them.
 */
const GAP = 8;                         // between two targets
const MIN = 48;                        // smallest target
const MIN_DRIVE = 56;                  // smallest driving control

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

/** Radius of the stick on foot, CSS px. */
export const STICK_RADIUS = 56;

/** 'wide' when the box is at least as wide as high, else 'tall'. */
export const layoutOf = (w, h) => (w >= h ? 'wide' : 'tall');

/** Height of the deck above the home indicator, for an app box this high. */
export const deckHeight = (h) => Math.round(clamp(h * 0.38, 248, 348));

/** Size steps of the "control size" setting. */
export const SIZES = [0.86, 1, 1.16];

/** Small buttons by context, in the order of the deck's row; the wide layout counts them from the right. */
export const SMALL = {
  vehicle: ['pause', 'map', 'cameraNext', 'horn', 'interact', 'enterExit'],
  foot: ['pause', 'map', 'crouch', 'interact', 'enterExit'],
};

/**
 * Where the controls go.
 * @param {object} o
 * @param {number} o.w @param {number} o.h box of the control area: the view (wide) or the deck with its inset (tall)
 * @param {{ top: number, right: number, bottom: number, left: number }} o.inset safe areas
 * @param {boolean} o.tall
 * @param {'foot'|'vehicle'} o.context
 * @param {'buttons'|'stick'} [o.scheme] steering
 * @param {number} [o.size] factor, one of SIZES
 * @param {boolean} [o.left] left-handed: pedals, jump, attack and, in the wide layout, crouch under the left thumb
 * @param {string[]} [o.off] small buttons that are not offered; the others close up
 * @returns {Record<string, { x: number, y: number, w: number, h: number }>} by control id, relative to the area.
 *   Vehicle: `steerL steerR` or `slider`, `throttle brake handbrake`; foot: `jump attack crouch` (in the deck `crouch` is one of the row) and, in the deck, `stick`, where the
 *   stick waits (in the wide layout it is nowhere until a thumb lands); and the small buttons.
 */
export function controlRects(o) {
  const { w, h, inset, tall, context, scheme = 'buttons', size = 1, left = false, off = [] } = o;
  const out = {};
  const small = SMALL[context].filter((id) => !off.includes(id));
  const pad = tall ? 10 : 14;
  const x0 = inset.left + pad;
  const x1 = w - inset.right - pad;
  const y1 = h - inset.bottom - (inset.bottom > 0 ? 6 : 12);
  const width = x1 - x0;
  let y0;                              // top of the room for the thumbs
  if (tall) {
    const s = clamp((width - GAP * (small.length - 1)) / small.length, MIN, 56);
    const step = small.length > 1 ? (width - s) / (small.length - 1) : 0;
    small.forEach((id, i) => { out[id] = { x: x0 + i * step, y: 10, w: s, h: s }; });
    y0 = 10 + s + 12;
  } else {
    const s = 56;
    const y = inset.top + 12;
    let right = x1 + pad - 24;         // 24 px from the edge, or from the notch
    const top = small.filter((id) => id !== 'horn' && id !== 'crouch');
    // From the right: map, pause, then the others.
    for (const id of ['map', 'pause', ...top.filter((t) => t !== 'map' && t !== 'pause')]) {
      if (!top.includes(id)) continue;
      out[id] = { x: right - s, y, w: s, h: s };
      right -= s + GAP;
    }
    y0 = y + s + GAP;
  }
  const room = y1 - y0;

  if (context === 'foot') {
    const k = Math.min(size, room / (2 * 68 + GAP));
    const jump = Math.max(80 * k, MIN_DRIVE);
    const attack = Math.max(68 * k, MIN_DRIVE);
    out.jump = { x: x1 - jump, y: y1 - jump, w: jump, h: jump };
    out.attack = { x: x1 - jump - GAP - attack, y: y1 - attack - (tall ? 0 : 10), w: attack, h: attack };
    // Beside the thumb that hits: the row above belongs to the buttons of `combat`.
    if (!tall && small.includes('crouch')) out.crouch = { x: out.attack.x - GAP - 52, y: y1 - 52 - 10, w: 52, h: 52 };
    if (tall) {
      const x = inset.left + (w - inset.left - inset.right) * 0.225;
      out.stick = { x: x - STICK_RADIUS, y: (68 + h - inset.bottom) / 2 - STICK_RADIUS, w: 2 * STICK_RADIUS, h: 2 * STICK_RADIUS };
    }
    if (left) mirror(out, ['jump', 'attack', 'stick', ...(tall ? [] : ['crouch'])], x0 + x1);
    return out;
  }

  // Steering, 14 px or more, pedals. On a narrow phone all of them shrink together.
  const steer = 84;
  const pedal = { gas: tall ? 98 : 92, brake: 78 };
  const wanted = 2 * steer + GAP + GAP + pedal.gas + pedal.brake;
  const k = Math.min(size, (width - 14 - 2 * GAP) / (wanted - 2 * GAP));
  const sw = Math.max(steer * k, MIN_DRIVE);
  const gw = Math.max(pedal.gas * k, MIN_DRIVE);
  const bw = Math.max(pedal.brake * k, MIN_DRIVE);
  const column = Math.min(room, (tall ? 190 : 156) * size);     // handbrake above the brake
  const hand = MIN_DRIVE;
  const gh = tall ? column : Math.min(room, 120 * size);
  const sh = Math.min(room, (tall ? 146 : 92) * size);
  out.throttle = { x: x1 - gw, y: y1 - gh, w: gw, h: gh };
  out.brake = { x: x1 - gw - GAP - bw, y: y1 - (column - hand - GAP), w: bw, h: column - hand - GAP };
  out.handbrake = { x: out.brake.x, y: y1 - column, w: bw, h: hand };
  if (scheme === 'stick') {
    const height = Math.min(room, (tall ? 112 : 84) * size);
    out.slider = { x: x0, y: y1 - height, w: 2 * sw + GAP, h: height };
  } else {
    out.steerL = { x: x0, y: y1 - sh, w: sw, h: sh };
    out.steerR = { x: x0 + sw + GAP, y: y1 - sh, w: sw, h: sh };
  }
  if (!tall && small.includes('horn')) out.horn = { x: x0, y: y1 - sh - GAP - 4 - 56, w: 56, h: 56 };
  if (left) {
    mirror(out, ['throttle', 'brake', 'handbrake', 'slider', 'steerL', 'steerR', ...(tall ? [] : ['horn'])], x0 + x1);
    if (out.steerL) [out.steerL, out.steerR] = [out.steerR, out.steerL];     // left stays left
  }
  return out;
}

function mirror(out, ids, sum) {
  for (const id of ids) if (out[id]) out[id].x = sum - out[id].x - out[id].w;
}

const CSS = `
#app{--safe-top:env(safe-area-inset-top,0px);--safe-right:env(safe-area-inset-right,0px);
  --safe-bottom:env(safe-area-inset-bottom,0px);--safe-left:env(safe-area-inset-left,0px);--deck-h:0px;
  height:100%;height:100dvh;container-type:size;touch-action:none}
#app #game,#app #ui{bottom:auto;height:calc(100% - var(--deck-h))}
#app #ui{container-type:size}
#app button,#deck{touch-action:none}
#deck{position:absolute;left:0;right:0;bottom:0;height:var(--deck-h);background:#163B6C;display:none}
#app[data-layout=tall][data-touch] #deck{display:block}
#safe-probe{position:absolute;visibility:hidden;pointer-events:none;width:0;height:0;
  padding:var(--safe-top) var(--safe-right) var(--safe-bottom) var(--safe-left)}
`;

export class ViewLayout {
  /**
   * @param {object} o
   * @param {HTMLElement} o.app `#app`; must hold `#game` and `#ui`
   * @param {object} o.input ctx.input @param {object} o.events ctx.events; consumes `input:device`
   */
  constructor({ app, input, events }) {
    this.app = app;
    this.input = input;
    /** Size of the app box, height of the deck with its inset (0: no deck), layout, safe areas. */
    this.w = 0;
    this.h = 0;
    this.deck = 0;
    this.layout = 'wide';
    this.inset = { top: 0, right: 0, bottom: 0, left: 0 };
    /** Counts the changes; the touch provider compares it. */
    this.version = 0;
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.append(style);
    const deck = document.createElement('div');
    deck.id = 'deck';
    document.getElementById('game').after(deck);
    this._probe = document.createElement('div');
    this._probe.id = 'safe-probe';
    app.append(this._probe);
    // The page must never zoom, scroll, select or open a menu of its own under a thumb.
    const stop = (e) => { if (e.cancelable) e.preventDefault(); };
    for (const type of ['gesturestart', 'gesturechange', 'dblclick', 'selectstart']) app.addEventListener(type, stop);
    app.addEventListener('contextmenu', (e) => { if (input.device === 'touch') stop(e); });
    events.on('input:device', () => this.update());
    this.update();
    new ResizeObserver(() => this.update()).observe(app);
    new ResizeObserver(() => this.update()).observe(this._probe, { box: 'border-box' });
  }

  /** Measure and set the attributes. The canvas box follows, and its observer sizes the renderer. */
  update() {
    const { app } = this;
    const w = app.clientWidth;
    const h = app.clientHeight;
    const touch = this.input.device === 'touch';
    const layout = layoutOf(w, h);
    const css = getComputedStyle(this._probe);
    const px = (name) => parseFloat(css[name]) || 0;
    const inset = { top: px('paddingTop'), right: px('paddingRight'), bottom: px('paddingBottom'), left: px('paddingLeft') };
    const high = touch && layout === 'tall' ? deckHeight(h) : 0;
    const key = [w, h, touch, layout, inset.top, inset.right, inset.bottom, inset.left].join();
    if (key === this._key) return;
    this._key = key;
    app.dataset.layout = layout;
    app.toggleAttribute('data-touch', touch);
    app.style.setProperty('--deck-h', high ? `calc(${high}px + var(--safe-bottom))` : '0px');
    Object.assign(this, { w, h, layout, inset, deck: high ? high + inset.bottom : 0 });
    this.version++;
  }
}
