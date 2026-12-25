/**
 * What combat draws over the view: the sight (four corners of a tile and a dot), a short red edge when he is hit, with a wedge towards where it came from,
 * and the touch buttons that core does not have: aim, weapon, reload on foot, fire and weapon in a vehicle. Ammunition, health and the row of weapons are `ui`'s.
 */
import { SIZES, controlRects } from '../../core/input/layout.js';
import { armIcon } from '../../ui/icons.js';
import { Lesson } from './lesson.js';
import { clamp } from './rules.js';

const ICONS = {
  aim: '<path d="M4 4h6v2.4H6.4V10H4zm10 0h6v6h-2.4V6.4H14zM4 14h2.4v3.6H10V20H4zm13.6 0H20v6h-6v-2.4h3.6zM12 10a2 2 0 110 4 2 2 0 010-4z"/>',
  weapon: '<path d="M3 7h16v3h2v2h-9l-1 3H8.6L7.4 20H3.6L5 12H3zm13 8l4 3-4 3v-2h-4v-2h4z"/>',
  reload: '<path d="M12 4a8 8 0 017.7 5.8l1.8-.6-2 5-4.4-3 1.9-.6A5.5 5.5 0 007 9.7L4.9 8.3A8 8 0 0112 4zM4.5 9.8l4.4 3-1.9.6A5.5 5.5 0 0017 14.3l2.1 1.4A8 8 0 014.3 14.2l-1.8.6zM10.8 9.5h2.4v5h-2.4z"/>',
  fire: '<path d="M3 8h13v2h5v3h-9l-1 2.5H8.4L7.2 20H3.6L5 12H3zM18 3l1 3.4L16.5 7zm4 2l-1.8 2.8L19.4 5z"/>',
};
/** The buttons as bits. */
export const BIT = { aim: 1, weapon: 2, reload: 4, fire: 8 };
const CSS = `
#combat{position:absolute;inset:0;pointer-events:none;overflow:hidden}
#combat .sight{position:absolute;left:0;top:0;width:0;height:0;opacity:0;transition:opacity .12s;color:#fff;will-change:transform}
#combat .sight.on{opacity:1}
#combat .sight.threat{color:#F08A5D}
#combat .sight i{position:absolute;width:7px;height:7px;box-sizing:border-box;border:0 solid currentColor;filter:drop-shadow(0 0 1px #000) drop-shadow(0 0 1px rgba(0,0,0,.7))}
#combat .sight i:nth-child(1){border-width:2px 0 0 2px;right:var(--g);bottom:var(--g)}
#combat .sight i:nth-child(2){border-width:2px 2px 0 0;left:var(--g);bottom:var(--g)}
#combat .sight i:nth-child(3){border-width:0 0 2px 2px;right:var(--g);top:var(--g)}
#combat .sight i:nth-child(4){border-width:0 2px 2px 0;left:var(--g);top:var(--g)}
#combat .sight b{position:absolute;left:-1.5px;top:-1.5px;width:3px;height:3px;background:currentColor;box-shadow:0 0 2px #000}
#combat .sight.held i{width:11px;height:11px}
#combat .sight.met::after{content:"";position:absolute;left:-9px;top:-9px;width:18px;height:18px;background:linear-gradient(45deg,transparent 46%,#fff 46% 54%,transparent 54%),linear-gradient(-45deg,transparent 46%,#fff 46% 54%,transparent 54%);clip-path:polygon(0 0,35% 0,35% 35%,65% 35%,65% 0,100% 0,100% 100%,65% 100%,65% 65%,35% 65%,35% 100%,0 100%)}
#combat .sight.fell::after{filter:sepia(1) saturate(6) hue-rotate(-20deg)}
#combat .hurt{position:absolute;inset:0;opacity:0;background:radial-gradient(ellipse at center,transparent 52%,rgba(178,44,24,.62) 100%)}
#combat .from{position:absolute;left:50%;top:50%;width:0;height:0;opacity:0}
#combat .from::after{content:"";position:absolute;left:-34px;top:calc(-1*min(30cqh,30cqw));width:68px;height:12px;background:#D2492A;clip-path:polygon(0 100%,12% 30%,50% 0,88% 30%,100% 100%,50% 45%)}
#touch button[data-arm][hidden]{display:none}
#touch button[data-arm=fire]{background:rgba(196,104,63,.55)}
#app[data-layout=tall] #touch button[data-arm=fire]{background:#A8542F}
#touch button[data-arm].set{background:#F3EBD2;border-color:#F3EBD2}#touch button[data-arm].set svg{fill:#1F4E8C}
#app.armed-foot #touch [data-touch=attack]{position:absolute}#app.armed-foot #touch [data-touch=attack] svg{visibility:hidden}
#app.armed-foot #touch [data-touch=attack]::after{content:"";position:absolute;left:26%;top:32%;width:48%;height:38%;background:#fff;clip-path:polygon(4% 8%,100% 8%,100% 42%,58% 42%,52% 58%,34% 58%,26% 100%,0 100%,9% 42%,4% 42%)}
#app.armed-foot #touch [data-touch=attack].on::after{background:#1F4E8C}
#touch button[data-arm=weapon].arm svg{width:78%;height:auto}
#touch .arm-row{position:absolute;display:flex;gap:6px;z-index:3}#touch .arm-row[hidden]{display:none}
#touch .arm-row button{position:static;flex:none;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;padding:0;border-radius:6px;background:rgba(27,27,29,.9);border:2px solid rgba(255,255,255,.35);color:#fff;opacity:1;font:600 12px/1 "Barlow Condensed","Arial Narrow",system-ui,sans-serif;font-variant-numeric:tabular-nums}
#touch .arm-row button svg{width:80%;height:auto;fill:#fff}#app #touch .arm-row button.now{border-color:#F3EBD2;background:#F3EBD2;color:#1F4E8C}#app #touch .arm-row button.now svg{fill:#1F4E8C}
#app[data-touch] #hud .arms .chip{pointer-events:auto}
#app.armed-ride[data-layout=wide] #hud .station{margin-left:var(--arms-w,0px)}
`;

/**
 * Where the buttons go. @param {Record<string, { x, y, w, h }>} r rectangles of core's controls
 * @param {{ tall: boolean, context: 'foot'|'vehicle', left: boolean, w: number }} o @returns {Record<string, { x, y, w, h }>}
 */
export function armRects(r, { tall, context, left, w }) {
  const out = {}; const GAP = 8; const side = left ? 1 : -1;
  if (context === 'foot') {
    const { jump, attack } = r;
    if (!jump) return out;
    const top = Math.min(jump.y, attack.y);
    out.aim = { x: jump.x + jump.w / 2 - 28, y: top - GAP - 56, w: 56, h: 56 };
    out.weapon = { x: out.aim.x + side * (GAP + 52) + (left ? 4 : 0), y: top - GAP - 52, w: 52, h: 52 };
    out.reload = { x: out.weapon.x + side * (GAP + 48) + (left ? 4 : 0), y: top - GAP - 48, w: 48, h: 48 };
    return out;
  }
  if (!tall && r.horn) {
    const at = r.horn;
    out.fire = { x: at.x - side * (at.w + GAP), y: at.y - 2, w: 60, h: 60 };
    if (left) out.fire.x = at.x - GAP - 60;
    out.weapon = { x: left ? out.fire.x - GAP - 48 : out.fire.x + 60 + GAP, y: at.y + 4, w: 48, h: 48 };
    return out;
  }
  // The deck: over the steering when there is room, else at the lower edge of the view, clear of the button for the radio.
  const steer = r.steerL ? { x: Math.min(r.steerL.x, r.steerR.x), y: r.steerL.y } : r.slider;
  if (!steer) return out;
  const row = r.pause ? r.pause.y + r.pause.h : 66;
  const room = steer.y - row - 2 * GAP;
  if (room >= 52) { const s = clamp(room, 52, 60); out.fire = { x: steer.x, y: steer.y - GAP - s, w: s, h: s }; out.weapon = { x: steer.x + s + GAP, y: steer.y - GAP - 48, w: 48, h: 48 }; } else {
    const x = left ? w - 14 - 60 : 14; out.fire = { x, y: -140, w: 60, h: 60 }; out.weapon = { x: left ? x - GAP - 48 : x + 60 + GAP, y: -134, w: 48, h: 48 };
  }
  return out;
}

/**
 * Where the row to pick from goes. In the deck over the weapon button, or, where the row of small buttons is in the way, at the lower edge of the view; in a wide view at the bottom, in
 * the room that the thumbs leave between them. @param {Record<string, { x, y, w, h }>} arms rectangles of our buttons @param {Record<string, { x, y, w, h }>} core of core's
 * @param {number} n how many @param {{ w: number, h: number, inset: object, tall: boolean }} view the area @returns {{ x, y, s, gap }} `s`: size of one
 */
export function rowRect(arms, core, n, { w, h, inset, tall }) {
  const tight = n * 48 + (n - 1) * 6 > w - inset.left - inset.right - 20; const GAP = tight ? 2 : 6; let x0 = inset.left + (tight ? 4 : 10); let x1 = w - inset.right - (tight ? 4 : 10); const size = () => Math.floor(clamp((x1 - x0 - GAP * (n - 1)) / n, 48, 58)); let s = size(); let y; let mid = arms.weapon.x + arms.weapon.w / 2;
  if (tall) {
    y = Math.round(Math.min(...Object.values(arms).map((r) => r.y)) - 10 - s); const small = core.pause ? core.pause.y + core.pause.h + 4 : 70; if (y < small && y > -s) y = -10 - s;
  } else {
    mid = w / 2; for (const r of [...Object.values(core), ...Object.values(arms)]) { if (r.y + r.h < h - inset.bottom - 74) continue; if (r.x + r.w / 2 < mid) x0 = Math.max(x0, r.x + r.w + 8); else x1 = Math.min(x1, r.x - 8); }
    s = size(); y = h - inset.bottom - 12 - s;
  }
  const wide = n * s + (n - 1) * GAP; return { x: Math.round(clamp(mid - wide / 2, x0, Math.max(x0, x1 - wide))), y, s, gap: GAP };
}
const PICKED = 6;                              // s that the row stays open

export class CombatHud {
  /** @param {object} on what the buttons do: `aim(down)`, `pick(id)`, `row()` → `{ list: [{ id, clip, reserve }], now }`, `reload()`, `fire(down)`, `drag(dx, dy, now)`, `lift()` */
  constructor(ctx, on) {
    this.ctx = ctx; this.on = on; this.off = []; this.buttons = {}; this.seen = {}; this.hurt = 0; this.met = 0; this.low = 0; this.rects = {}; this.core = {};
    const make = (tag, name, parent) => { const e = document.createElement(tag); if (name) e.className = name; parent.append(e); return e; };
    this.el = make('div', '', ctx.uiRoot); this.el.id = 'combat';
    make('style', '', this.el).textContent = CSS;
    this.red = make('div', 'hurt', this.el); this.from = make('div', 'from', this.el);
    this.sight = make('div', 'sight', this.el); for (const t of ['i', 'i', 'i', 'i', 'b']) make(t, '', this.sight);
    this.pad = ctx.uiRoot.querySelector('#touch'); this.area = this.pad?.querySelector('.area') ?? null;
    this.lesson = new Lesson(ctx, this.el, ICONS); this.rowLeft = 0; this.face = '';
    if (this.area) this._touch(make);
  }

  _listen(target, type, fn, o) { target.addEventListener(type, fn, o); this.off.push(() => target.removeEventListener(type, fn, o)); }

  _touch(make) {
    for (const id of Object.keys(ICONS)) {
      const b = make('button', '', this.area); b.type = 'button'; b.tabIndex = -1; b.dataset.arm = id; b.hidden = true; b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[id]}</svg>`;
      this.buttons[id] = b; let finger = null;
      this._listen(b, 'pointerdown', (e) => {
        e.stopPropagation(); if (e.cancelable) e.preventDefault();
        if (finger !== null) return;
        finger = e.pointerId; try { b.setPointerCapture(finger); } catch { /* it is gone already */ }
        b.classList.add('on'); if (id !== 'weapon') this.pick(false);
        if (id === 'aim') this.on.aim(); else if (id === 'reload') this.on.reload(); else if (id === 'fire') this.on.fire(true); else this.pick(!this.rowLeft);
      });
      const up = (e) => {
        e.stopPropagation(); if (e.pointerId !== finger) return;
        finger = null; b.classList.remove('on');
        if (id === 'fire') this.on.fire(false);
      };
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) this._listen(b, type, up);
      this._listen(b, 'pointermove', (e) => e.stopPropagation());
    }
    this.row = make('div', 'arm-row', this.area); this.row.hidden = true;
    this._listen(this.row, 'pointerdown', (e) => { e.stopPropagation(); if (e.cancelable) e.preventDefault(); const b = e.target.closest('button'); if (b) { this.pick(false); this.on.pick(b.dataset.pick); } });
    this._listen(this.row, 'pointermove', (e) => e.stopPropagation());
    // The box with the weapon and its rounds does the same; anywhere else closes the row.
    this._listen(this.ctx.uiRoot, 'pointerdown', (e) => { if (this.ctx.input.device === 'touch' && e.target.closest?.('#hud .arms .chip')) { e.stopPropagation(); if (e.cancelable) e.preventDefault(); this.pick(!this.rowLeft); } else if (this.rowLeft && !e.target.closest?.('.arm-row, [data-arm=weapon]')) this.pick(false); }, true);
    // The thumb on core's button for a blow: it fires, and by moving it aims.
    let thumb = null;
    this._listen(this.pad, 'pointerdown', (e) => { if (thumb === null && e.target.closest?.('[data-touch=attack]')) thumb = { id: e.pointerId, x: e.clientX, y: e.clientY }; }, true);
    this._listen(this.pad, 'pointermove', (e) => { if (thumb?.id !== e.pointerId) return; this.on.drag(e.clientX - thumb.x, e.clientY - thumb.y, e.timeStamp / 1000); thumb.x = e.clientX; thumb.y = e.clientY; });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) this._listen(this.pad, type, (e) => { if (thumb?.id === e.pointerId) { thumb = null; this.on.lift(); } });
    this._label(); this.offWords = this.ctx.events.on('i18n:change', () => this._label());
  }

  /** The row of what he has, to pick from; or closed. */
  pick(open) {
    const { row } = this; if (!row) return;
    const b = this.rects.weapon; const { view } = this.ctx.input;
    if (!open || !b || !view) { this.rowLeft = 0; row.hidden = true; return; }
    const { list, now } = this.on.row(); row.textContent = '';
    const { x, y, s, gap } = rowRect(this.rects, this.core, list.length, { w: view.w, h: view.deck > 0 ? view.deck : view.h, inset: view.inset, tall: view.deck > 0 });
    row.style.cssText = `left:${x}px;top:${y}px;gap:${gap}px`;
    for (const o of list) {
      const e = document.createElement('button'); e.type = 'button'; e.tabIndex = -1; e.dataset.pick = o.id; e.className = o.id === now ? 'now' : ''; e.style.cssText = `width:${s}px;height:${s}px`;
      e.setAttribute('aria-label', this.ctx.t('combat.name.' + o.id)); e.innerHTML = armIcon(o.id); if (Number.isFinite(o.clip)) { const n = document.createElement('small'); n.textContent = String(o.clip + o.reserve); e.append(n); } row.append(e);
    }
    row.hidden = false; this.rowLeft = PICKED;
  }

  /** The weapon button shows what is in his hand. @param {string|null} id */
  wear(id) {
    if (!this.area || this.face === (id ?? '')) return;
    this.face = id ?? ''; const b = this.buttons.weapon; b.classList.toggle('arm', Boolean(id)); b.innerHTML = id ? armIcon(id) : `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS.weapon}</svg>`;
  }

  _label() { for (const [id, b] of Object.entries(this.buttons)) b.setAttribute('aria-label', this.ctx.t('combat.button.' + id)); }

  /** Every frame. @param {string} context @param {number} show @param {number} set sums of `BIT`: which buttons are there, and which are switched on */
  arrange(context, show, set) {
    if (!this.area) return;
    const { input, config } = this.ctx; const { view } = input; const s = this.seen;
    const mask = input.device === 'touch' && view && (context === 'foot' || context === 'vehicle') ? show : 0; const size = config.get('touch.size', 1); const hand = config.get('touch.left', false); const scheme = config.get('touch.scheme');
    if (s.mask === mask && s.set === set && s.context === context && s.view === view?.version && s.offer === input.offerVersion && s.size === size && s.hand === hand && s.scheme === scheme) return;
    s.mask = mask; s.set = set; s.context = context; s.view = view?.version; s.offer = input.offerVersion; s.size = size; s.hand = hand; s.scheme = scheme;
    const on = Object.keys(BIT).filter((id) => mask & BIT[id]); this.pick(false);
    const tall = view?.deck > 0; const left = config.get('touch.left', false) === true;
    this.core = on.length ? controlRects({ w: view.w, h: tall ? view.deck : view.h, inset: view.inset, tall, context, scheme: config.get('touch.scheme') === 'stick' ? 'stick' : 'buttons', size: SIZES[config.get('touch.size', 1)] || 1, left }) : {}; const rects = this.rects = on.length ? armRects(this.core, { tall, context, left, w: view.w }) : {};
    for (const [id, b] of Object.entries(this.buttons)) {
      const r = on.includes(id) ? rects[id] : null; b.hidden = !r; b.classList.toggle('set', Boolean(set & BIT[id]));
      if (r) b.style.cssText = `left:${r.x.toFixed(1)}px;top:${r.y.toFixed(1)}px;width:${r.w}px;height:${r.h}px`;
    }
    const app = document.getElementById('app');
    app?.classList.toggle('armed-ride', context === 'vehicle' && on.length > 0); app?.classList.toggle('armed-foot', context === 'foot' && on.includes('aim')); app?.style.setProperty('--arms-w', left ? '0px' : '124px');
  }

  /** @param {{ x: number, y: number, gap: number, threat: boolean, held: boolean } | null} o px in the view */
  aimAt(o) {
    const { sight } = this;
    sight.classList.toggle('on', Boolean(o)); if (!o) return;
    sight.style.transform = `translate(${o.x.toFixed(1)}px,${o.y.toFixed(1)}px)`; sight.style.setProperty('--g', o.gap.toFixed(1) + 'px');
    sight.classList.toggle('threat', o.threat); sight.classList.toggle('held', o.held);
  }

  /** A round of his has met somebody. */
  mark(fell) { this.met = fell ? 0.3 : 0.14; this.sight.classList.add('met'); this.sight.classList.toggle('fell', fell); }

  /** @param {number} amount health lost @param {number|null} angle where it came from, from the middle of the picture, + right */
  wound(amount, angle) { this.hurt = Math.min(1, Math.max(this.hurt, 0.35 + amount / 45)); this.angle = angle; this.from.style.transform = `rotate(${angle ?? 0}rad)`; }

  /** @param {number} dt s @param {number} health of the player: little of it stays at the edge of the picture */
  frame(dt, health = 100) {
    if (this.rowLeft && (this.rowLeft = Math.max(0, this.rowLeft - dt)) === 0) this.pick(false);
    const low = health > 0 && health < 30 ? Math.round((30 - health) * 1.3) / 100 : 0; if (low !== this.low) { this.low = low; this.shown = true; }
    if (this.met > 0 && (this.met -= dt) <= 0) this.sight.classList.remove('met', 'fell');
    if (this.hurt > 0 || this.shown) { this.hurt = Math.max(0, this.hurt - dt * 1.9); this.shown = this.hurt > 0; this.red.style.opacity = Math.max(this.hurt, this.low).toFixed(3); this.from.style.opacity = this.angle === null ? '0' : Math.min(1, this.hurt * 1.6).toFixed(3); }
  }

  dispose() { this.lesson.dispose(); this.row?.remove(); for (const f of this.off.splice(0)) f(); this.offWords?.(); for (const b of Object.values(this.buttons)) b.remove(); this.el.remove(); document.getElementById('app')?.classList.remove('armed-ride', 'armed-foot'); }
}
