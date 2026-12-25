/**
 * How to shoot, once: a card with four lines, each with the real picture of its button or key, that are ticked off as he does them. It comes the first time he has a firearm, in the
 * story and in free roam, on foot and at the wheel (setting `combat.taught`), and again from the page "Weapons". The game goes on under it; only its cross can be touched.
 */
const CSS = `
#combat .lesson{position:absolute;box-sizing:border-box;display:flex;flex-direction:column;gap:6px;width:min(310px,calc(100cqw - 24px));padding:10px 12px 11px;background:rgba(27,27,29,.86);color:#fff;border-top:3px solid #E8603C;font:500 15px/1.2 "Barlow",system-ui,sans-serif;left:max(2.5cqw,12px);top:54%;transform:translateY(-50%);transition:opacity .35s;z-index:2}
#combat .lesson[hidden]{display:none!important}#combat .lesson.off{opacity:0}
#combat .lesson h5{margin:0;padding-right:40px;font:700 17px/1.2 "Barlow Condensed","Arial Narrow",system-ui,sans-serif;text-transform:uppercase;letter-spacing:.04em}
#combat .lesson .row{display:flex;align-items:center;gap:10px;min-height:32px;transition:opacity .3s}
#combat .lesson .row.done{opacity:.5}#combat .lesson .row.done span::after{content:" ✓";color:#8FD08A;font-weight:700}
#combat .lesson .pic{flex:none;display:flex;align-items:center;justify-content:center;gap:3px;min-width:42px}
#combat .lesson .pic i{display:flex;align-items:center;justify-content:center;width:32px;height:32px;border-radius:50%;background:rgba(255,255,255,.2);border:1.5px solid rgba(255,255,255,.75);box-sizing:border-box}
#combat .lesson .pic i.hot{background:#A8542F}
#combat .lesson .pic i svg{width:20px;height:20px;fill:#fff}
#combat .lesson .pic kbd{font-size:15px}
#combat .lesson .pic .mouse{width:24px;height:32px;fill:none;stroke:#fff;stroke-width:1.6}#combat .lesson .pic .mouse .b{fill:#E8603C;stroke:none}
#combat .lesson button{position:absolute;right:0;top:0;width:48px;height:48px;padding:0;border:0;background:none;color:#fff;font:400 26px/1 system-ui,sans-serif;pointer-events:auto;cursor:pointer;touch-action:none}
#app[data-touch] #combat .lesson{left:50%;top:auto;bottom:120px;transform:translateX(-50%);display:grid;grid-template-columns:repeat(4,1fr);gap:4px;width:min(400px,calc(100cqw - 20px));font-size:13px;padding:8px 38px 8px 6px;text-align:center}
#app[data-touch] #combat .lesson.two{grid-template-columns:repeat(2,1fr);width:min(270px,calc(100cqw - 20px))}
#app[data-touch] #combat .lesson h5{display:none}#app[data-touch] #combat .lesson button{width:48px;height:48px;right:0;top:0}
#app[data-touch] #combat .lesson .row{flex-direction:column;justify-content:flex-start;gap:4px}
#app[data-touch][data-layout=tall] #combat .lesson.two{bottom:136px}
#app[data-touch][data-layout=wide] #combat .lesson{left:calc(12px + var(--safe-left,0px));top:calc(82px + var(--safe-top,0px));bottom:auto;transform:none;width:min(360px,44cqw)}
#app[data-touch][data-layout=wide] #combat .lesson.two{width:min(260px,40cqw)}
`;
const MOUSE = (left) => `<svg class="mouse" viewBox="0 0 24 32" aria-hidden="true"><path class="b" d="${left ? 'M12 2v11H2.500V11A9 9 0 0 1 12 2z' : 'M12 2v11h9.500V11A9 9 0 0 0 12 2z'}"/><rect x="2" y="1.500" width="20" height="29" rx="10"/><path d="M2 13h20M12 2v11"/></svg>`;
const KEY = (k) => `<kbd>${k}</kbd>`;
/** What he does, by place. `ride`: the ways that are open to him at the wheel. */
export const STEPS = { foot: ['draw', 'aim', 'fire', 'reload'], ride: ['fire', 'draw'] };
const LASTS = 75;                             // s that it stays when he does nothing of it
const AFTER = 2.2;                            // s after the last tick

/** Which card is due? @param {string[]} taught what he has seen @param {boolean} roaming @param {boolean} ride @returns {string|null} */
export const due = (taught, roaming, ride) => { const id = `${roaming ? 'roam' : 'story'}.${ride ? 'ride' : 'foot'}`; return taught.includes(id) ? null : id; };

export class Lesson {
  /** @param {object} ctx @param {HTMLElement} parent @param {Record<string, string>} icons of the touch buttons */
  constructor(ctx, parent, icons) {
    this.ctx = ctx; this.icons = icons; this.steps = null; this.did = new Set(); this.left = 0; this.device = '';
    const style = document.createElement('style'); style.textContent = CSS; parent.append(style);
    this.el = document.createElement('div'); this.el.className = 'lesson'; this.el.hidden = true; this.el.dataset.combat = 'lesson'; parent.append(this.el);
    this.words = ctx.events.on('i18n:change', () => { if (this.open) this.draw(); });
  }

  get open() { return this.steps !== null; }

  /** @param {'foot'|'ride'} where */
  show(where) { this.where = where; this.steps = STEPS[where]; this.did.clear(); this.left = LASTS; this.draw(); }

  hide() { this.steps = null; this.el.hidden = true; }

  /** He has done one of them. */
  tick(step) {
    if (!this.steps?.includes(step) || this.did.has(step)) return;
    this.did.add(step); this.el.querySelector(`[data-step=${step}]`)?.classList.add('done');
    if (this.steps.every((s) => this.did.has(s))) this.left = AFTER;
  }

  picture(step) {
    const { device } = this; const icon = (id, hot = false) => `<i class="${hot ? 'hot' : ''}"><svg viewBox="0 0 24 24">${this.icons[id]}</svg></i>`; const ride = this.where === 'ride';
    if (device === 'touch') return icon({ draw: 'weapon', aim: 'aim', fire: 'fire', reload: 'reload' }[step], step === 'fire');
    if (device === 'pad') return KEY({ draw: ride ? '→' : 'RB', aim: 'LT', fire: ride ? 'B' : 'RT', reload: 'B' }[step]);
    return { draw: KEY(ride ? 'X' : 'Q'), aim: MOUSE(false), fire: MOUSE(true), reload: KEY('R') }[step];
  }

  draw() {
    const { ctx, el } = this; const { t } = ctx; this.device = ctx.input.device === 'touch' ? 'touch' : ctx.input.device === 'kbm' ? 'kbm' : 'pad';
    el.textContent = ''; const h = document.createElement('h5'); h.textContent = t('combat.lesson.' + (this.where === 'ride' ? 'ride' : 'title')); el.append(h);
    for (const step of this.steps) {
      const r = document.createElement('div'); r.className = 'row' + (this.did.has(step) ? ' done' : ''); r.dataset.step = step; r.innerHTML = `<div class="pic">${this.picture(step)}</div>`;
      const s = document.createElement('span'); s.textContent = t(`combat.lesson.${step}.${this.device === 'touch' ? 'touch' : 'keys'}`); r.append(s); el.append(r);
    }
    const x = document.createElement('button'); x.type = 'button'; x.textContent = '×'; x.tabIndex = -1; x.setAttribute('aria-label', t('combat.lesson.close')); x.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); this.hide(); }); el.append(x);
    el.hidden = false; el.classList.remove('off'); el.classList.toggle('two', this.steps.length === 2);
  }

  /** @param {number} dt s of the game @param {'foot'|'ride'|null} where he is now; null: in a scene */
  frame(dt, where) {
    if (!this.open) return;
    const { device } = this.ctx.input; const now = device === 'touch' ? 'touch' : device === 'kbm' ? 'kbm' : 'pad'; if (now !== this.device) this.draw();
    if (where && where !== this.where) { this.hide(); return; }
    this.el.classList.toggle('off', !where || this.left < 0.35);
    if (where && (this.left -= dt) <= 0) this.hide();
  }

  dispose() { this.words?.(); this.el.remove(); }
}
