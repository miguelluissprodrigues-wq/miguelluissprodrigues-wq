/**
 * Where the parts of the display stand (GAME_DESIGN 7.2 and 7.17, docs/PHONE.md §2). Pure and unit-tested in Node.
 *
 * Design space: 1280 × 720 for a wide view, 720 wide for a tall one. Ten design px are one `em` of `#hud`; the CSS in `style.js`
 * computes the same `em` from container units.
 */
import { controlRects, layoutOf } from '../core/input/layout.js';

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

/** The rectangles of GAME_DESIGN 7.2: `corner` is what the block keeps its distance to; `h` the least height. */
export const RECTS = {
  objective: { corner: 'top left', x: 24, y: 24, w: 320, h: 56 },
  tape: { corner: 'top', x: 470, y: 20, w: 340, h: 28 },
  heat: { corner: 'top', x: 589, y: 56, w: 102, h: 14 },
  chart: { corner: 'top right', x: 1040, y: 24, w: 216, h: 216 },
  zone: { corner: 'top right', x: 1040, y: 244, w: 216, h: 22 },
  street: { corner: 'top right', x: 1040, y: 268, w: 216, h: 20 },
  purse: { corner: 'top right', x: 1040, y: 292, w: 216, h: 22 },
  notes: { corner: 'top right', x: 1040, y: 324, w: 216, h: 64 },
  armour: { corner: 'bottom left', x: 24, y: 664, w: 202, h: 14 },
  health: { corner: 'bottom left', x: 24, y: 682, w: 202, h: 14 },
  weapon: { corner: 'bottom left', x: 242, y: 660, w: 96, h: 36 },
  cluster: { corner: 'bottom right', x: 1096, y: 596, w: 160, h: 100 },
  station: { corner: 'bottom right', x: 1056, y: 564, w: 200, h: 24 },
  subtitles: { corner: 'bottom', x: 280, y: 636, w: 720, h: 28 },
  prompt: { corner: 'bottom', x: 640, y: 568, w: 0, h: 28 },
  postal: { corner: 'bottom', x: 360, y: 480, w: 560, h: 192 },
  slip: { corner: 'bottom', x: 490, y: 420, w: 300, h: 180 },
};

/** CSS px of ten design px for a view of this size (the CSS says the same). */
export function emOf(w, h) {
  return layoutOf(w, h) === 'wide' ? clamp(Math.min(w / 128, h / 72), 4, 20) : clamp(w / 72, 4.5, 20);
}

/** The design space that a view shows, design px. */
export function designSize(w, h) {
  const k = emOf(w, h) / 10;
  return { w: w / k, h: h / k };
}

/**
 * CSS rectangle of a block of RECTS in a wide view without touch.
 * @returns {{ x: number, y: number, w: number, h: number }}
 */
export function rectOf(id, w, h, inset = { top: 0, right: 0, bottom: 0, left: 0 }) {
  const r = RECTS[id];
  if (!r) throw new RangeError('no such block: ' + id);
  const k = emOf(w, h) / 10;
  const x = r.corner.includes('left') ? r.x * k + inset.left : r.corner.includes('right') ? w - (1280 - r.x) * k - inset.right : w / 2 + (r.x - 640) * k;
  const y = r.corner.includes('top') ? r.y * k + inset.top : h - (720 - r.y) * k - inset.bottom;
  return { x, y, w: r.w * k, h: r.h * k };
}

/** Height over the deck of the buttons that `combat` puts into the view, and a gap, CSS px. */
const ARMS_EDGE = 148;
const px = (n) => Math.round(n) + 'px';

/** Height of the column under the tile map, CSS px: its plates cannot shrink below readable text. */
export const eastBottom = (em, top) => top + 2.4 * em + 21.6 * em + 0.4 * em + Math.max(2.2 * em, 15) + 0.2 * em + Math.max(2 * em, 15) + 0.4 * em + Math.max(2.2 * em, 18);

/** Height of the prompt with a subtitle of two lines under it, CSS px. */
export const southHeight = (em) => 1.28 * 2 * Math.max(1.8 * em, 14) + 0.5 * Math.max(1.8 * em, 14) + 1.2 * em + Math.max(2.8 * em, 24);
/** A note of three lines and the gap under it, CSS px. */
const noteSize = (em) => ({ card: Math.max(6.4 * em, 3 * 1.28 * Math.max(1.3 * em, 12) + 1.4 * em + 2), gap: 0.8 * em });
/** Room of the station: two arrows of 48 px and a plate. */
const STATION = { w: 262, h: 48 };

/**
 * Everything that depends on the size of the view, the insets and the touch controls.
 * @param {object} o `w`, `h` of the view (without the deck), `inset`, `touch`, `context` 'foot' | 'vehicle', and the settings of the
 *   touch controls as `controlRects` takes them: `scheme size left off`; `deck`: height of the deck with the inset `bottom` under it; `armed`: he can fire from the wheel
 * @returns {{ mode: 'desk'|'wide'|'tall', em: number, chart: number, vars: Record<string, string>, cluster: { right: number, bottom: number, k: number } | null,
 *   notes: { top?: number, bottom: number, card: number, gap: number } | null }}
 *   `desk`: no touch controls over the view; `wide`: they lie over it; `tall`. `chart`: size of the tile map, 1 or a little less. `vars`: CSS variables. `notes`: from where to where they may
 *   stand (`tall`: they begin under the bars, wherever that is) and the greatest height of one; null: three fit.
 */
export function arrange({ w, h, inset, touch, context, scheme, size, left, off, deck = 0, bottom: home = 0, armed = false }) {
  const em = emOf(w, h);
  if (layoutOf(w, h) === 'tall') {
    let low = inset.bottom + (context === 'vehicle' ? 13.6 : 2.4) * em;
    const vars = {};
    if (armed && deck > 0 && context === 'vehicle') {
      // In a low deck the buttons of `combat` find no room over the steering and stand at the lower edge of the view: the words go above them.
      const r = controlRects({ w, h: deck, inset: { ...inset, bottom: home }, tall: true, context, scheme, size, left });
      if ((r.steerL ?? r.slider).y - r.pause.y - r.pause.h - 16 < 52) { low = Math.max(low, ARMS_EDGE); vars['--south-b'] = px(low); }
    }
    const south = h - low - southHeight(em);
    return { mode: 'tall', em, chart: 1, vars, cluster: null, notes: { bottom: south - 8, ...noteSize(em) } };
  }
  if (!touch) return { mode: 'desk', em, chart: 1, vars: {}, cluster: null, notes: null };
  // Pause and map stand left of the tile map; the others in a second row under them.
  const map = Math.ceil(24 * em + 8);
  const vars = { '--touch-map-right': map + 'px', '--touch-pause-right': map + 64 + 'px' };
  // The heading tape gives way to the pause button on a short view.
  vars['--tape-shift'] = px(Math.max(0, w / 2 + 17 * em + 8 - (w - inset.right - map - 64 - 56)));
  const rects = controlRects({ w, h, inset, tall: false, context, scheme, size, left, off });
  const low = Object.entries(rects).filter(([id]) => ['throttle', 'brake', 'handbrake', 'steerL', 'steerR', 'slider', 'jump', 'attack', 'crouch', 'horn'].includes(id)).map(([, r]) => r);
  const onRight = low.filter((r) => r.x + r.w / 2 > w / 2);
  const onLeft = low.filter((r) => r.x + r.w / 2 <= w / 2);
  const rightEdge = Math.min(w - inset.right, ...onRight.map((r) => r.x));
  const leftEdge = Math.max(inset.left, ...onLeft.map((r) => r.x + r.w));
  const vehicle = context === 'vehicle';
  // Large controls on a short view reach the column of the tile map: the map gives way, by 20 px at most.
  const over = Math.min(h, ...onRight.filter((r) => r.x + r.w > w - inset.right - 24 * em - 2).map((r) => r.y));
  const less = Math.max(0, eastBottom(em, inset.top) + 3 - over);
  const chart = 1 - less / (21.6 * em);
  vars['--chart-k'] = chart.toFixed(4);

  let cluster = null;
  let beside = false;
  if (vehicle) {
    const width = 16 * em;
    const right = 14;
    const x0 = w - inset.right - right - width;
    const top = Math.min(...onRight.filter((r) => r.x + r.w > x0 + 4).map((r) => r.y), h);
    const room = top - 6 - eastBottom(em, inset.top) - 4;
    const k = Math.min(1, room / (10 * em));
    // Above the pedals when it fits there, else beside them.
    beside = k < 0.85;
    cluster = beside ? { right: w - rightEdge + 10, bottom: inset.bottom + 14, k: 1 } : { right: right + inset.right, bottom: h - top + 6, k };
  }

  // Words between the two thumbs, or between a thumb and the cluster: in the middle of the view as far as that goes. Too narrow: over the cluster.
  let to = beside ? w - cluster.right - 16 * em : rightEdge;
  let bottom = inset.bottom + 1.4 * em;
  if (beside && to - leftEdge < 200) { to = rightEdge; bottom = cluster.bottom + 10 * em + 8; }
  const edge = clamp((to - leftEdge - 200) / 2, 0, 8);
  const wide = Math.max(Math.min(to - leftEdge - 2 * edge, 72 * em), 200);
  vars['--south-w'] = Math.floor(wide) + 'px';
  vars['--south-x'] = px(clamp(w / 2, leftEdge + edge + wide / 2, Math.max(leftEdge + edge, to - edge - wide) + wide / 2));
  vars['--south-b'] = px(bottom);
  const south = h - bottom - southHeight(em);

  // What the notes must end above: `[x, y]` of whatever lies under them.
  const under = [...low, { x: 0, y: south, w }];
  if (vehicle) {
    // The station with its arrows: beside the horn; in a left-handed view, where the horn is at the right, between the thumbs. Always over the words.
    const horn = rects.horn && rects.horn.x < w / 2 ? rects.horn : null;
    const x = horn ? horn.x + horn.w + 8 : leftEdge + 8;
    const tops = (horn ? [] : onRight.filter((r) => r.x < x + STATION.w + 8)).map((r) => r.y);
    const y = Math.min(horn ? horn.y + 4 + STATION.h + 8 : h, south, ...tops) - 8 - STATION.h;
    const next = onRight.filter((r) => r.y < y + STATION.h && y < r.y + r.h).map((r) => r.x);
    if (cluster && h - cluster.bottom - 10 * em * cluster.k < y + STATION.h) next.push(w - cluster.right - 16 * em * cluster.k);
    if (eastBottom(em, inset.top) - less > y) next.push(w - inset.right - 24 * em);
    vars['--radio-left'] = px(x);
    vars['--radio-top'] = px(y);
    vars['--radio-w'] = px(Math.max(Math.min(...next, w - inset.right) - 8 - x, STATION.w));
    under.push({ x, y, w: STATION.w });
  }

  // Notes: a column between the objective and the second row of small buttons, under tape and heat.
  const x = inset.left + 35.6 * em;
  const second = 56 + 64 * (vehicle ? (off.includes('interact') ? 2 : 3) : 1);
  const width = Math.min(28 * em, w - inset.right - map - second - 8 - x);
  const top = inset.top + Math.max(8.4 * em, 2 * em + 32);
  const end = Math.min(...under.filter((r) => r.x < x + width && x < r.x + r.w).map((r) => r.y)) - 8;
  Object.assign(vars, { '--notes-left': px(x), '--notes-top': px(top), '--notes-w': px(Math.max(width, 100)) });
  // Too narrow for words (a fourth small button on the smallest phones): they wait.
  return { mode: 'wide', em, chart, vars, cluster, notes: { top, bottom: width < 100 ? top : end, ...noteSize(em) } };
}
