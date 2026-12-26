/** The card between two parts: opaque, so that behind it the town can change (STORY 3 and 7.4). It lives in the page and outlasts the systems.
 * The game is held until it begins to fade: nothing goes on that he cannot see. */
const STAY = 3.2;                      // s it stands at least, and after the town is there
const OUT = 0.5;
const CSS = '#era-card{position:absolute;inset:0;bottom:calc(-1*var(--deck-h,0px));z-index:60;display:flex;align-items:center;justify-content:center;background:#163B6C;color:#F3EBD2;text-align:center;padding:24px;box-sizing:border-box;transition:opacity .45s;pointer-events:auto;touch-action:none;container-type:size}'
  + '#era-card.out{opacity:0;pointer-events:none}#era-card div{max-width:34em;font-size:clamp(13px,2.6cqmin,20px)}'
  + '#era-card i{display:block;font:600 1.6em/1 var(--sign,sans-serif);letter-spacing:.3em;color:#D9A441;font-style:normal;margin:0 0 .7em .3em}'
  + '#era-card b{display:block;font:700 3.6em/1.05 var(--sign,sans-serif);letter-spacing:.06em;text-transform:uppercase}'
  + '#era-card svg{display:block;width:9em;height:1.4em;margin:1.1em auto}#era-card p{margin:0;font:600 1.15em/1.45 var(--sign,sans-serif)}';

export class Card {
  constructor(ctx) { this.ctx = ctx; this.el = null; this.left = 0; this.held = false; this.out = 0; this._done = null; this._go = null; }

  /** @param {object} part of `PARTS` @param {boolean} held it stands until `let()` @returns {Promise<void>} when it has gone */
  show(part, held = false) {
    this.remove();
    this.left = STAY; this.held = held; this.out = 0;
    const { uiRoot, t, game } = this.ctx; this._go = game.pause('loading');
    if (typeof document !== 'undefined' && uiRoot) {
      const e = this.el = document.createElement('section'); e.id = 'era-card'; e.setAttribute('role', 'status');
      const style = document.createElement('style'); style.textContent = CSS;
      const box = document.createElement('div'); const add = (tag, text) => { const x = document.createElement(tag); x.textContent = text; box.append(x); };
      add('i', part.roman); add('b', t(`era.part.${part.id}.title`));
      box.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 90 14" aria-hidden="true"><path d="M0 7q7.500-6 15 0t15 0 15 0 15 0 15 0 15 0" fill="none" stroke="#2BA6A0" stroke-width="2.400"/></svg>');
      add('p', t(`era.part.${part.id}.line`));
      e.append(style, box); uiRoot.append(e);
    }
    return new Promise((resolve) => { this._done = resolve; });
  }

  let() { this.held = false; }

  /** Real seconds; from the system's `frame`. */
  frame(dt) {
    if (!this._done || this.held) return;
    if (this.out > 0) { if ((this.out -= dt) <= 0) this.remove(); return; }
    if ((this.left -= dt) <= 0) { this.out = OUT; this._run(); this.el?.classList.add('out'); }
  }

  _run() { const go = this._go; this._go = null; go?.(); }

  remove() {
    this._run();
    this.el?.remove(); this.el = null; const done = this._done; this._done = null; done?.();
  }
}
