/**
 * What saving shows by itself: the sign that something was kept, the dark while another save is opened, and the question which of two saves counts. Over the title and over
 * the game, so outside `#ui`. Sizes in container units (docs/PHONE.md §2).
 */
const CSS = `
#save{position:absolute;inset:0;z-index:12;pointer-events:none;color:#fff;font:400 clamp(4px,min(100cqw/128,100cqh/72),20px)/1.35 var(--body)}
#app[data-layout=tall] #save{font-size:clamp(4.5px,calc(100cqw/72),20px)}
#save .sign{position:absolute;left:calc(50% - 21.4em);top:calc(1.7em + var(--safe-top,0px));width:max(2.6em,15px);height:max(2.6em,15px);opacity:0;transition:opacity .35s}
#app[data-layout=tall] #save .sign{left:auto;right:calc(25.4em + var(--safe-right,0px))}
#save .sign.on{opacity:.9}#save .sign svg{display:block;width:100%;height:100%;filter:drop-shadow(0 1px 2px rgba(0,0,0,.7))}
#save .dark{position:absolute;inset:0;display:none;align-items:center;justify-content:center;background:#0E2748;pointer-events:auto;touch-action:none;font:700 max(3.4em,20px)/1.2 var(--sign);color:#F3EBD2;text-align:center;padding:0 1em}
#save .dark.on{display:flex}
#save .veil{position:absolute;inset:0;display:none;background:rgba(10,23,48,.72);pointer-events:auto;touch-action:none}#save .veil.on{display:block}
#save .sheet{position:absolute;left:50%;top:50%;box-sizing:border-box;width:min(66em,100% - 32px - var(--safe-left,0px) - var(--safe-right,0px));max-height:calc(100% - 24px - var(--safe-top,0px) - var(--safe-bottom,0px));overflow:auto;transform:translate(-50%,-50%);touch-action:pan-y;padding:max(2em,14px) max(2.4em,18px);background:#F3EBD2;color:#1B1B1D;border-left:.8em solid #F26B4E}
#save h2{margin:0 0 .35em;font:700 max(3em,21px)/1.1 var(--sign);text-transform:uppercase;color:#1F4E8C}
#save p{margin:0 0 .3em;font-size:max(1.8em,14px)}#save p b{display:block;font-weight:500}
#save .row{display:flex;flex-wrap:wrap;gap:8px;margin-top:max(1.4em,12px)}
#save button{flex:1 1 auto;min-height:max(4.6em,48px);padding:.4em 1.4em;border:0;border-radius:2px;background:#1F4E8C;color:#fff;font:600 1em/1.2 var(--sign);cursor:pointer;touch-action:manipulation}
#save button span{font-size:max(2em,17px)}#save button.at{background:#A8472F;outline:3px solid #1B1B1D}
@media (prefers-reduced-motion:reduce){#save .sign{transition-duration:.01s}}
`;
/** The sign: an arrow into a tray. */
const SIGN = '<svg viewBox="0 0 26 26" aria-hidden="true" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M13 3v11M8.5 10 13 14.5 17.5 10M4 15v7h18v-7"/></svg>';
const el = (tag, cls, parent) => { const e = document.createElement(tag); if (cls) e.className = cls; parent?.append(e); return e; };

export class View {
  constructor(ctx) {
    this.ctx = ctx;
    this.style = el('style', '', document.head); this.style.textContent = CSS;
    this.root = el('div', '', document.getElementById('app') ?? document.body); this.root.id = 'save';
    this.sign = el('div', 'sign', this.root); this.sign.innerHTML = SIGN; this.left = 0;
    this.cover = el('div', 'dark', this.root); this.cover.setAttribute('role', 'status');
    this.veil = el('div', 'veil', this.root); this.sheet = el('div', 'sheet', this.veil); this.sheet.setAttribute('role', 'dialog');
    this.question = null;
  }

  /** Something was kept. */
  blink() { this.left = 1.6; this.sign.classList.add('on'); }

  /** @param {string|null} key words in the dark, null: light again */
  dark(key) { this.cover.textContent = key ? this.ctx.t(key) : ''; this.cover.classList.toggle('on', Boolean(key)); }

  /** @param {() => string[]} lines title and paragraphs, asked again when the language changes @param {{ key: string, run: () => void }[]} options the first is marked @param {() => void} [gone] closed without a choice; with it `back` closes */
  ask(lines, options, gone) {
    this.question = { lines, options, gone, at: 0 };
    this._fill(); this.veil.classList.add('on');
  }

  _fill() {
    const { question: q, sheet, ctx } = this; if (!q) return;
    sheet.textContent = '';
    q.lines().forEach((text, i) => { el(i ? 'p' : 'h2', '', sheet).textContent = text; });
    const row = el('div', 'row', sheet);
    q.buttons = q.options.map((o, i) => { const b = el('button', '', row); b.type = 'button'; b.dataset.id = o.id; el('span', '', b).textContent = ctx.t(o.key); b.addEventListener('click', () => { q.at = i; this.choose(); }); return b; });
    this._mark();
  }

  _mark() { const { question: q } = this; q.buttons.forEach((b, i) => b.classList.toggle('at', i === q.at && this.ctx.input.device !== 'touch')); }

  choose() { const { question: q } = this; if (!q) return; this._end(); q.options[q.at].run(); }

  close() { const { question: q } = this; if (!q) return; this._end(); q.gone?.(); }

  _end() { this.question = null; this.veil.classList.remove('on'); }

  relabel() { this._fill(); }

  /** Keys and gamepad while a question is open. */
  drive(acts) {
    const { question: q } = this; if (!q) return;
    for (const [action, by] of [['menuUp', -1], ['menuLeft', -1], ['menuDown', 1], ['menuRight', 1]]) if (acts(action)) { q.at = (q.at + by + q.options.length) % q.options.length; this._mark(); }
    if (acts('confirm')) this.choose(); else if (q.gone && acts('back')) this.close();
  }

  frame(rdt) { if (this.left > 0 && (this.left -= rdt) <= 0) this.sign.classList.remove('on'); }

  dispose() { this.root.remove(); this.style.remove(); }
}
