/**
 * The plate of the radio: station, artist and title for a few seconds when they change, and on a touch screen a button with a note that opens it with
 * an arrow at each side. Until `ui` shows the same (`radio.showPlate(false)`).
 */
const CSS = `
#radio{position:absolute;right:calc(2.4em + var(--safe-right,0px));bottom:13.2em;font:400 10px/1.2 var(--sign);font-size:clamp(4px,min(100cqw/128,100cqh/72),20px);display:flex;align-items:stretch;gap:8px;pointer-events:none;z-index:2;color:#fff}
#app[data-layout=tall] #radio{font-size:clamp(4.5px,100cqw/72,20px);bottom:12.5em}
#app[data-layout=wide][data-touch] #radio{bottom:auto;top:calc(76px + var(--safe-top,0px));right:calc(24px + var(--safe-right,0px))}
#app[data-layout=tall][data-touch] #radio{right:calc(12px + var(--safe-right,0px))}
#radio[hidden],#radio [hidden]{display:none!important}
#radio .plate{display:flex;align-items:center;gap:9px;box-sizing:border-box;min-width:0;max-width:min(330px,62cqw);padding:6px 12px 6px 10px;background:#163B6C;border:2px solid #F3EBD2;border-radius:3px;box-shadow:0 2px 0 rgba(10,23,48,.55)}
#radio .plate>svg{flex:none;width:20px;height:20px;fill:#F7B84B}
#radio .words{min-width:0;text-align:left}
#radio b,#radio span{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#radio b{font-weight:700;font-size:max(2em,17px);line-height:1.15;letter-spacing:.02em}
#radio span{font-size:max(1.5em,13px);color:#F3EBD2;white-space:normal}
#radio button{-webkit-appearance:none;appearance:none;flex:none;box-sizing:border-box;width:48px;height:48px;padding:0;margin:0;border:2px solid rgba(255,255,255,.7);border-radius:14px;background:rgba(27,27,29,.5);pointer-events:auto;touch-action:none;display:flex;align-items:center;justify-content:center;outline:none}
#radio button:active{background:#F3EBD2}
#radio button:active svg{fill:#1F4E8C}
#radio button svg{width:24px;height:24px;fill:#fff;pointer-events:none}
#radio.open button.note{display:none}
`;
const NOTE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4.5L20 2v13.2a3.3 3.3 0 11-2.4-3.2V7.4L11.4 8.8v8.9A3.3 3.3 0 119 14.5z"/></svg>';
const ARROW = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;

export class Plate {
  /** @param {{ root: HTMLElement, t: Function, onNext(): void, onPrev(): void }} o */
  constructor({ root, t, onNext, onPrev }) {
    this.t = t; this.left = 0; this.shown = true; this.touch = null; this.words = ''; this.state = -1; const make = (tag, cls, parent) => { const e = document.createElement(tag); if (cls) e.className = cls; parent?.append(e); return e; };
    this.el = make('div', ''); this.el.id = 'radio'; make('style', '', this.el).textContent = CSS;
    const button = (cls, svg, run) => { const b = make('button', cls, this.el); b.type = 'button'; b.tabIndex = -1; b.innerHTML = svg; b.addEventListener('click', (e) => { e.stopPropagation(); run(); }); return b; };
    this.prev = button('prev', ARROW('M15.5 4L7 12l8.5 8 2-2-6.2-6 6.2-6z'), onPrev); this.plate = make('div', 'plate', this.el); this.plate.innerHTML = NOTE; const w = make('div', 'words', this.plate); this.name = make('b', '', w); this.track = make('span', '', w); this.next = button('next', ARROW('M8.5 4L17 12l-8.5 8-2-2 6.2-6-6.2-6z'), onNext);
    this.note = button('note', NOTE, () => this.say(5)); this.el.hidden = true; root.append(this.el); this.label();
  }

  label() { for (const [b, key] of [[this.prev, 'prev'], [this.next, 'next'], [this.note, 'open']]) b.setAttribute('aria-label', this.t('radio.' + key)); }

  /** What it says. @param {string} name @param {string} track empty: one line */
  set(name, track) { const w = name + '\n' + track; if (w === this.words) return; this.words = w; this.name.textContent = name; this.track.textContent = track; this.track.hidden = !track; }
  /** Show it for so many seconds. */
  say(seconds) { this.left = Math.max(this.left, seconds); }

  /** @param {number} dt s @param {boolean} on in a vehicle, playing @param {boolean} touch */
  update(dt, on, touch) {
    if (on) this.left = Math.max(0, this.left - dt); const open = on && this.shown && this.left > 0; const seen = on && this.shown && (open || touch); const state = (seen ? 4 : 0) | (open ? 2 : 0) | (touch ? 1 : 0); if (state === this.state) return; this.state = state;
    this.el.hidden = !seen; this.plate.hidden = !open; this.prev.hidden = this.next.hidden = !(open && touch); this.note.hidden = open || !touch; this.el.classList.toggle('open', open);
  }

  remove() { this.el.remove(); }
}
