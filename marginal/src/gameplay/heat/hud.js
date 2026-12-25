/**
 * The alert row and the paper slips (GAME_DESIGN 7.4, 7.11) for as long as no system `ui` draws them, and blue light at the lower edge of the
 * picture from sirens behind the camera: plain DOM in `#ui`, container units, both layouts.
 */
const CSS = `
#heat-hud{position:absolute;inset:0;pointer-events:none;font-size:clamp(4px,min(calc(100cqw/128),calc(100cqh/72)),20px);font-family:"Barlow Condensed","Arial Narrow","Roboto Condensed",system-ui,sans-serif;z-index:3}
[data-layout=tall] #heat-hud{font-size:clamp(4.5px,calc(100cqw/72),20px)}
#heat-row{position:absolute;left:50%;top:calc(max(5.6em,30px) + var(--safe-top,0px));transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;opacity:0;transition:opacity .6s}
[data-layout=tall] #heat-row{top:calc(max(11em,64px) + var(--safe-top,0px))}
[data-layout=tall] #heat-line{top:calc(max(11em,64px) + max(4.6em,42px) + var(--safe-top,0px))}
#heat-row.on{opacity:1;transition-duration:.15s}
#heat-row .pips{display:flex;gap:max(.7em,6px);padding:max(.35em,4px) max(.8em,9px);background:rgba(27,27,29,.62);border-radius:3px}
#heat-row svg{width:max(1.9em,19px);height:max(1.9em,19px);display:none;overflow:visible}
#heat-row svg.on{display:block;animation:heat-pop .2s ease-out}
#heat-row .dome{fill:#3B82F6}#heat-row .shine{fill:#fff;opacity:.45}#heat-row .foot{fill:#C9D3E6}
#heat-row.seen svg .dome{animation:heat-blink .5s steps(1) infinite}
#heat-row.seen svg:nth-child(even) .dome{animation-delay:-.25s}
#heat-row.search svg{opacity:.8}
@keyframes heat-pop{from{transform:scale(1.4)}to{transform:scale(1)}}
@keyframes heat-blink{0%{fill:#6FB0FF;filter:drop-shadow(0 0 6px #3B82F6)}50%{fill:#17335F;filter:none}}
#heat-row .bar{height:max(.3em,3px);width:100%;margin-top:max(.4em,3px);background:rgba(0,0,0,.55);visibility:hidden}
#heat-row.search .bar{visibility:visible}
#heat-row .bar i{display:block;height:100%;width:100%;background:#8FB3E8;transform-origin:0 50%}
#heat-line{position:absolute;left:50%;top:calc(max(5.6em,30px) + max(4.6em,42px) + var(--safe-top,0px));transform:translateX(-50%);max-width:min(70em,86cqw);width:max-content;text-align:center;font-size:inherit}
#heat-line span{display:inline-block;font:500 max(1.8em,13px)/1.3 "Barlow",system-ui,sans-serif;color:#fff;background:rgba(27,27,29,.68);padding:.2em .7em;border-radius:2px}
#heat-line b{color:#E08A62;font-weight:600;margin-right:.5em;text-transform:uppercase;font-size:.72em;letter-spacing:.04em}
#heat-line:empty{display:none}
#heat-box{position:absolute;left:50%;top:0;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:4px;width:max-content;max-width:min(340px,92cqw);color:#fff;text-align:center;font:500 14px/1.25 "Barlow",system-ui,sans-serif}
#heat-why{background:rgba(27,27,29,.74);padding:3px 9px;border-radius:2px}#heat-why:empty{display:none}
#heat-note{box-sizing:border-box;max-width:100%;width:min(270px,88cqw);background:rgba(27,27,29,.88);border-top:3px solid #3B82F6;padding:6px 10px 8px}#heat-note[hidden]{display:none}
#heat-note b{display:block;font:700 19px/1.15 "Barlow Condensed","Arial Narrow",system-ui,sans-serif;text-transform:uppercase;letter-spacing:.04em}
#heat-note .fill{height:9px;margin:5px 0 4px;background:rgba(255,255,255,.22)}#heat-note .fill i{display:block;height:100%;background:#6FB0FF;transform-origin:0 50%}
[data-touch][data-layout=wide] #heat-note{width:min(218px,30cqw)}[data-touch][data-layout=wide] #heat-box{max-width:max(228px,30cqw);font-size:13px}
#heat-note.armed{border-color:#F0A03C}#heat-note.armed .fill{display:none}#heat-note.flight{border-color:#F0A03C}#heat-note.flight .fill i{background:#F0A03C}
#heat-note.arrest{border-color:#E0452B}#heat-note.arrest .fill i{background:#E0452B}
#heat-slip{position:absolute;inset:0;display:none;pointer-events:auto;touch-action:none;cursor:pointer;background:transparent}
#heat-slip.on{display:block}
#heat-slip .paper{position:absolute;left:50%;top:64%;box-sizing:border-box;width:min(max(32em,264px),88cqw);transform:translate(-50%,-50%) rotate(2deg);background:#F6F1E2;color:#1B1B1D;box-shadow:0 .4em 2em rgba(0,0,0,.45);padding:max(1.3em,12px) max(1.6em,15px);font:max(1.4em,13px)/1.6 ui-monospace,"Courier New",monospace;animation:heat-slip .35s ease-out}
#heat-slip .paper>*{font-size:1em}
@keyframes heat-slip{from{transform:translate(-50%,40%) rotate(5deg);opacity:0}}
#heat-slip h4{display:flex;justify-content:space-between;margin:0 0 .4em;padding-bottom:.35em;border-bottom:1px solid #1B1B1D;font:700 1.12em/1.3 "Barlow Condensed","Arial Narrow",system-ui,sans-serif;text-transform:uppercase;letter-spacing:.05em}
#heat-slip h4 small{font:400 .82em ui-monospace,monospace;letter-spacing:0}
#heat-slip div.r{display:flex;justify-content:space-between;gap:1em}#heat-slip div.r span{opacity:.68}#heat-slip div.r b{text-align:right}
#heat-slip button{display:block;margin:.5em -.4em -.4em auto;min-height:48px;padding:0 1em;border:0;background:#1F4E8C;color:#fff;font:600 1.12em "Barlow Condensed","Arial Narrow",system-ui,sans-serif;letter-spacing:.03em;cursor:pointer}
#heat-glow{position:absolute;inset:0;opacity:0;mix-blend-mode:screen}
[data-layout=tall] #heat-glow{mix-blend-mode:normal}
#heat-glow i{position:absolute;bottom:0;left:var(--at,50%);width:62%;height:max(15em,24%);transform:translateX(-50%);background:radial-gradient(50% 100% at 50% 100%,rgba(70,135,255,.95),rgba(40,95,255,.4) 45%,rgba(30,80,255,0) 100%);animation:heat-flash .42s steps(1) infinite}
[data-layout=tall] #heat-glow i{left:0;bottom:0;width:100%;height:66%;transform:none;background:radial-gradient(26% 62% at 0% 62%,rgba(45,110,255,calc(var(--l,1)*.95)),rgba(35,95,255,calc(var(--l,1)*.5)) 45%,rgba(30,80,255,0) 100%),radial-gradient(26% 62% at 100% 62%,rgba(45,110,255,calc(var(--r,1)*.95)),rgba(35,95,255,calc(var(--r,1)*.5)) 45%,rgba(30,80,255,0) 100%)}
@keyframes heat-flash{0%{opacity:1}22%{opacity:.1}38%{opacity:.8}58%{opacity:0}}
#heat-fade{position:absolute;inset:-1px;background:#F3EBD2;opacity:0;transition:opacity .4s;pointer-events:none}
#heat-fade.on{opacity:1}
@media (prefers-reduced-motion:reduce){#heat-row.seen svg .dome{animation:heat-pulse 1s ease-in-out infinite}#heat-slip .paper,#heat-glow i{animation:none}}
@keyframes heat-pulse{50%{opacity:.55}}`;
const PIP = '<svg viewBox="0 0 14 14"><path class="dome" d="M2.6 10V6.6a4.4 4.4 0 0 1 8.8 0V10z"/><path class="shine" d="M4.2 6.6A2.9 2.9 0 0 1 6 3.9l.5 1A2 2 0 0 0 5.300 6.700z"/><path class="foot" d="M1.400 10h11.200v2H1.400z"/></svg>';

export class HeatHud {
  constructor(ctx) {
    this.ctx = ctx;
    const e = this.root = document.createElement('div');
    e.id = 'heat-hud';
    e.innerHTML = `<style>${CSS}</style><div id="heat-glow"><i></i></div><div id="heat-row"><div class="pips">${PIP.repeat(5)}</div><div class="bar"><i></i></div></div><div id="heat-line"></div><div id="heat-box"><div id="heat-note" role="status" hidden><b></b><div class="fill"><i></i></div><span></span></div><div id="heat-why"></div></div><div id="heat-fade"></div><div id="heat-slip"></div>`;
    ctx.uiRoot.appendChild(e);
    this.row = e.querySelector('#heat-row'); this.pips = [...e.querySelectorAll('#heat-row svg')]; this.fill = e.querySelector('.bar i');
    this.text = e.querySelector('#heat-line'); this.paper = e.querySelector('#heat-slip'); this.veil = e.querySelector('#heat-fade');
    this.blue = e.querySelector('#heat-glow'); this.lit = '';
    this.shown = ''; this.left = 0; this.confirm = null;
    this.box = e.querySelector('#heat-box'); this.why = e.querySelector('#heat-why'); this.note = e.querySelector('#heat-note'); [this.noteTitle, this.noteFill, this.noteHint] = [this.note.querySelector('b'), this.note.querySelector('.fill i'), this.note.querySelector('span')]; this.noteKey = ''; this.noteValue = -1; this.whyText = ''; this.placed = 9;
  }

  /** @param {{ level: number, state: string, bar: number }} heat @param {boolean} hidden title, menus */
  set(heat, hidden) {
    const { level, state } = heat;
    const key = `${level}${state}${hidden}`;
    if (key !== this.shown) {
      this.shown = key;
      this.row.className = level && !hidden ? `on ${state}` : '';
      if (level) this.pips.forEach((p, i) => p.classList.toggle('on', i < level));
      this.text.style.visibility = hidden ? 'hidden' : '';
      this.row.setAttribute('aria-label', level ? this.ctx.t('heat.level', { level }) : '');
    }
    if (state === 'search') { const w = Math.round(heat.bar * 200) / 200; if (w !== this.width) { this.width = w; this.fill.style.transform = `scaleX(${w})`; } }
  }

  /**
   * The order, that he counts as fleeing, that they see a weapon in his hand, or the bar before an arrest; null: none. Called every frame. @param {{ kind: 'order'|'flight'|'armed'|'arrest', value: number, hint: string } | null} o
   */
  notice(o) {
    const key = o ? o.kind + o.hint : '';
    if (key !== this.noteKey) {
      this.noteKey = key; this.note.hidden = !o;
      if (o) { const { t } = this.ctx; this.note.className = o.kind; this.noteTitle.textContent = t('heat.note.' + o.kind); this.noteHint.textContent = t('heat.hint.' + o.hint); this.placed = 9; }
    }
    if (o && Math.abs(o.value - this.noteValue) > 0.004) { this.noteValue = o.value; this.noteFill.style.transform = `scaleX(${o.value.toFixed(3)})`; }
  }

  /** Why they are here, or what ends it. */
  reason(text) { if (text !== this.whyText) { this.whyText = text; this.why.textContent = text; this.placed = 9; } }

  /** Under the row with the lamps, whoever draws it; twice a second is enough. */
  place(dt, hidden) {
    this.box.style.visibility = hidden ? 'hidden' : '';
    if ((!this.whyText && !this.noteKey) || (this.placed += dt) < 0.5) return;
    this.placed = 0; const root = this.root.getBoundingClientRect(); const at = (this.ctx.uiRoot.querySelector('#hud [data-hud=heat]') ?? this.row).getBoundingClientRect(); if (!at.height) return;
    // Upright, the map lies beside it: as wide as there is room.
    const map = this.ctx.uiRoot.querySelector('#hud [data-hud=chart]')?.getBoundingClientRect(); const beside = map && map.width > 1 && map.bottom > at.bottom && map.top < at.bottom + 8 + this.box.offsetHeight && map.left > root.left + root.width * 0.4;
    const most = beside ? Math.floor(map.left - root.left - 16) + 'px' : ''; if (most !== this.box.style.maxWidth) this.box.style.maxWidth = most;
    const half = this.box.offsetWidth / 2; const x = Math.min(Math.max(at.left + at.width / 2 - root.left, half + 8), root.width - half - 8);
    // In a wide view with buttons over it: beside those at the top, not under them.
    let edge = Infinity; const low = at.bottom + 8 + this.box.offsetHeight; if (this.ctx.input.device === 'touch') for (const b of this.ctx.uiRoot.querySelectorAll('#touch [data-touch]')) { const r = b.getBoundingClientRect(); if (r.width > 1 && r.top < low && r.bottom > at.bottom && r.left > root.left + root.width * 0.4) edge = Math.min(edge, r.left - root.left - 8 - half); }
    this.box.style.left = Math.max(half + 8, Math.min(x, edge)).toFixed(0) + 'px'; this.box.style.top = (at.bottom - root.top + 8).toFixed(0) + 'px';
  }

  /** One line under the row. @param {string|null} who speaker @param {string} text @param {number} seconds */
  line(who, text, seconds = 3) {
    this.text.textContent = '';
    const s = document.createElement('span');
    if (who) { const b = document.createElement('b'); b.textContent = who; s.append(b); }
    s.append(text);
    this.text.append(s);
    this.left = seconds;
  }

  /**
   * Blue light from behind, where the picture does not show it: at the lower edge, or, upright, where cards and hints lie there, along both sides.
   * @param {number} strength 0…1 @param {number} side −1 left … 1 right
   */
  glow(strength, side) {
    const key = `${Math.round(strength * 20)}|${Math.round(side * 12)}`;
    if (key === this.lit) return;
    this.lit = key;
    this.blue.style.opacity = (Math.round(strength * 20) / 20).toFixed(2); this.blue.style.setProperty('--at', `${50 + 38 * side}%`);
    this.blue.style.setProperty('--l', (side > 0.25 ? 1 - side * 0.75 : 1).toFixed(2)); this.blue.style.setProperty('--r', (side < -0.25 ? 1 + side * 0.75 : 1).toFixed(2));
    this.blue.firstChild.style.display = strength > 0.02 ? '' : 'none';
  }

  tick(rdt) { if (this.left > 0 && (this.left -= rdt) <= 0) this.text.textContent = ''; }

  /**
   * A slip on which the player has to say yes. @param {{ title: string, number: string, rows: [string, string][], go: string }} o
   * @returns {Promise<void>} when he has
   */
  slip({ title, number, rows, go }) {
    this.confirm?.();                                      // whoever waits for the one before gets his yes
    const el = (tag, text, parent, cls) => { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; parent.append(e); return e; };
    this.paper.textContent = '';
    const p = el('div', '', this.paper, 'paper');
    const h = el('h4', title, p); el('small', number, h);
    for (const [a, b] of rows) { const r = el('div', '', p, 'r'); el('span', a, r); el('b', b, r); }
    el('button', go, p);
    this.paper.classList.add('on');
    return new Promise((resolve) => {
      this.confirm = () => { this.confirm = null; this.paper.classList.remove('on'); resolve(); };
      this.paper.onclick = () => this.confirm?.();
    });
  }

  /** To cream and back. */
  fade(on) { this.veil.classList.toggle('on', on); }

  dispose() { this.confirm?.(); this.root.remove(); }
}
