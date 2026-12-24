/** The small frame-rate counter (setting `gfx.counter`): median frames a second of the last second, at the top of the view. */
export class Counter {
  constructor(ctx) {
    this.ctx = ctx;
    this._times = [];
    this._sum = 0;
    this._box = null;
    const show = () => this._show(ctx.config.get('gfx.counter', false) === true);
    ctx.events.on('config:change', ({ key }) => { if (key === 'gfx.counter') show(); });
    ctx.events.on('core:play', show);
    ctx.events.on('ui:quit', () => this._show(false));
  }

  _show(on) {
    const { uiRoot, game } = this.ctx;
    if (!on || (game && game.phase !== 'play')) {
      this._box?.remove();
      this._box = null;
      return;
    }
    if (this._box) return;
    const box = document.createElement('div');
    box.id = 'fps';
    box.style.cssText = 'position:absolute;z-index:9;top:var(--safe-top,0px);left:50%;transform:translateX(-50%);pointer-events:none;'
      + 'padding:1px 6px;min-width:18px;text-align:center;background:rgba(16,18,22,.6);color:#fff;font:600 11px/14px var(--body);font-variant-numeric:tabular-nums';
    box.textContent = '–';
    uiRoot.append(box);
    this._box = box;
  }

  /** @param {number} raw s of a frame */
  frame(raw) {
    if (!this._box || !(raw > 0)) return;
    this._times.push(raw);
    this._sum += raw;
    if (this._sum < 1) return;
    this._times.sort((a, b) => a - b);
    this._box.textContent = String(Math.round(1 / this._times[this._times.length >> 1]));
    this._times.length = 0;
    this._sum = 0;
  }
}
