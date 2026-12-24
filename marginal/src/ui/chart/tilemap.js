/**
 * The tile map (GAME_DESIGN 7.5): a 200 × 200 window on the chart round the player. The chart itself is a sheet somewhat larger than the
 * window that is painted by a scheduler job when the player nears its edge, the scale has changed or tiles came or went; a frame only lays the sheet
 * down, turned and scaled, and draws route and markers on it. Nothing is drawn when nothing moved.
 */
import { el } from '../dom.js';
import { MARKERS, arrow, police, routePath, searchZone } from './markers.js';
import { ChartView, SIDE, ease, scaleFor, staleness } from './view.js';

/** Half the side of the sheet, design px at the scale it is painted for. The window needs 100, turned 142, zoomed out 1.22 times that. */
const HALF = 216;
/** Device px per CSS px, at most: two canvases of about 1 MB on a phone. */
const DPR = 2;
/** Least time between two paintings that only follow new tiles, s. */
const CALM = 1.2;

const canvasOf = (side) => {
  const c = document.createElement('canvas');
  c.width = c.height = side;
  return c;
};

export class TileMap {
  /**
   * @param {object} o
   * @param {HTMLElement} o.root element that holds the canvas
   * @param {import('./painter.js').Painter} o.painter
   * @param {(gen: () => Generator) => Promise} o.run gives a job to the scheduler
   * @param {() => Iterable<object>} o.tiles the loaded tiles
   */
  constructor({ root, painter, run, tiles }) {
    Object.assign(this, { painter, run, tiles });
    this.canvas = el('canvas', '', root);
    this.g = this.canvas.getContext('2d');
    this.view = new ChartView();
    /** Counts what changed in the data. */
    this.version = 0;
    /** The painted sheet `{ canvas, x, z, half, scale, version }` and the one to paint next. */
    this.sheet = null;
    this._spare = null;
    this._busy = false;
    this._since = CALM;
    this._scale = 0;                       // smoothed metres per px
    this._drawn = '';
    this._k = 0;                           // device px per design px
    this._at = [0, 0, 0];
    this._route = null;
    this._dead = false;
    this.drip = canvasOf(1).getContext('2d');
    this.paintings = 0;
  }

  /** The size of the window changed. @param {number} em CSS px of ten design px */
  resize(em, ratio = window.devicePixelRatio || 1) {
    const k = (em / 10) * Math.min(ratio, DPR);
    const side = Math.max(1, Math.round(SIDE * k));
    if (this.canvas.width === side) return;
    this._k = side / SIDE;
    this.canvas.width = this.canvas.height = side;
    if (this.sheet) this.sheet.version = -1;                     // it serves until there is one of the new size
    this._since = CALM + 1;
    this._drawn = '';
  }

  /** Tiles came or went, or the coast has loaded. */
  touch() {
    this.version++;
  }

  /** @param {Float32Array|number[]|null} line x, z pairs in metres */
  setRoute(line) {
    this._route = line && line.length > 3 ? routePath(line) : null;
    this._drawn = '';
  }

  /** Forget the smoothing: a teleport. */
  jump() {
    this._scale = 0;
  }

  /**
   * @param {number} dt s
   * @param {object} s `{ x, z, heading, up, driving, speed, markers, units, zone, stamp }`: `up` = the bearing that points up,
   *   `stamp` changes when markers, units or the zone do
   */
  frame(dt, s) {
    if (!this._k) return;
    this._since += dt;
    const target = scaleFor(s.driving, s.speed);
    this._scale = this._scale ? ease(this._scale, target, dt) : target;
    const v = this.view.set(s.x, s.z, this._scale, s.up);
    // Judged by the scale it is going to: while that eases in, one new sheet is enough.
    const reach = (s.up ? 142 : 100) * Math.max(v.scale, target);
    const why = staleness(this.sheet, { x: v.x, z: v.z, scale: target }, this.version, reach);
    if (why && !this._busy && (why !== 'data' || this._since > CALM)) this._paint(target);
    const now = `${v.x.toFixed(1)},${v.z.toFixed(1)},${v.scale.toFixed(3)},${v.up.toFixed(3)},${s.heading.toFixed(2)},${s.stamp},${this.paintings}`;
    if (now === this._drawn) return;
    this._drawn = now;
    this._draw(s);
  }

  _paint(scale) {
    this._busy = true;
    this._since = 0;
    const { x, z } = this.view;
    const px = Math.ceil(2 * HALF * this._k);
    const canvas = this._spare || canvasOf(px);
    this._spare = null;
    if (canvas.width !== px) canvas.width = canvas.height = px;
    const next = { canvas, x, z, half: HALF * scale, scale, version: this.version, k: this._k };
    const g = canvas.getContext('2d', { alpha: false });
    const { painter, tiles } = this;
    const { drip } = this;
    // Browsers keep what is drawn on a canvas until somebody looks at it, and then draw all of it at once: a look after each piece spreads that.
    this.run(function* paint() {
      for (const piece of painter.paint(g, { x, z, halfX: next.half, scale, tiles: tiles() })) {
        drip.drawImage(canvas, 0, 0, 1, 1);
        yield piece;
      }
      drip.drawImage(canvas, 0, 0, 1, 1);
    }).then((done) => done !== false, () => false).then(() => {
      this._busy = false;
      if (this._dead || next.k !== this._k) {                    // another size meanwhile
        canvas.width = canvas.height = 0;
        return;
      }
      this._spare = this.sheet ? this.sheet.canvas : null;
      this.sheet = next;
      this.paintings++;
    });
  }

  _draw(s) {
    const { g, view: v, sheet, _k: k, _at: at } = this;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#E2E6D6';
    g.fillRect(0, 0, this.canvas.width, this.canvas.height);
    const centre = () => g.setTransform(k, 0, 0, k, (SIDE / 2) * k, (SIDE / 2) * k);
    centre();
    g.save();
    g.rotate(-v.up);
    g.scale(1 / v.scale, 1 / v.scale);
    g.translate(-v.x, -v.z);
    if (sheet) g.drawImage(sheet.canvas, sheet.x - sheet.half, sheet.z - sheet.half, 2 * sheet.half, 2 * sheet.half);
    if (this._route) {
      g.lineJoin = g.lineCap = 'round';
      g.strokeStyle = '#fff'; g.lineWidth = 5.4 * v.scale; g.stroke(this._route);
      g.strokeStyle = '#1F4E8C'; g.lineWidth = 3 * v.scale; g.stroke(this._route);
    }
    g.restore();
    const place = (x, y) => g.setTransform(k, 0, 0, k, (SIDE / 2 + x) * k, (SIDE / 2 + y) * k);
    if (s.zone) {
      v.toMap(s.zone.x, s.zone.z, at);
      place(at[0], at[1]);
      searchZone(g, s.zone.r / v.scale);
    }
    for (const u of s.units) {
      v.toEdge(u.x, u.z, 6, at);
      place(at[0], at[1]);
      police(g, (u.heading || 0) - v.up, u.sees && !at[2]);
    }
    for (const m of s.markers) {
      v.toEdge(m.x, m.z, 10, at);
      place(at[0], at[1]);
      (MARKERS[m.kind] || MARKERS.activity)(g);
    }
    centre();
    arrow(g, s.heading - v.up);
  }

  dispose() {
    this._dead = true;
    for (const c of [this.canvas, this.sheet?.canvas, this._spare]) if (c) c.width = c.height = 0;
    this.canvas.remove();
    this.sheet = this._spare = null;
  }
}
