/** The card of a talk: who speaks, what he says, one or two answers. By tap, mouse, keys and pad; the player stands meanwhile, the town goes on. Between the display and the menus; sizes in container units (docs/PHONE.md §2). */
const CSS = `
#activities{position:absolute;inset:0;z-index:4;pointer-events:none;font:400 clamp(4px,min(100cqw/128,100cqh/72),20px)/1.35 Barlow,"Arial Narrow",system-ui,sans-serif}
#app[data-layout=tall] #activities{font-size:clamp(4.5px,calc(100cqw/72),20px)}
#activities .talk{position:absolute;left:50%;bottom:calc(4em + var(--safe-bottom,0px));box-sizing:border-box;width:min(62em,calc(100% - 3em - var(--safe-left,0px) - var(--safe-right,0px)));max-height:calc(100% - 2em);overflow:auto;transform:translateX(-50%);display:none;pointer-events:auto;background:#F3EBD2;color:#1B1B1D;border-left:.7em solid #1F4E8C;box-shadow:0 .6em 2.4em rgba(0,0,0,.45);padding:1.5em 1.8em;touch-action:pan-y}
#activities .talk.on{display:block}
#app[data-layout=tall] #activities .talk{bottom:1.5em}
#activities h2{margin:0;font:700 max(2.3em,17px)/1.1 "Barlow Condensed","Arial Narrow",sans-serif;text-transform:uppercase;letter-spacing:.02em;color:#1F4E8C}
#activities h2 small{margin-left:.6em;font:500 .62em/1 Barlow,"Arial Narrow",sans-serif;text-transform:none;letter-spacing:0;color:#6B6250}
#activities p{margin:.5em 0 0;font-size:max(1.8em,15px)}
#activities .row{display:flex;gap:1.2em;margin-top:1.2em;flex-wrap:wrap}
#activities button{flex:1 1 auto;min-height:max(4.4em,48px);padding:.4em 1.4em;border:0;border-radius:2px;background:#1F4E8C;color:#fff;font:600 1em/1.2 "Barlow Condensed","Arial Narrow",sans-serif;cursor:pointer;touch-action:manipulation}
#activities button span{font-size:max(1.8em,16px)}#activities button.at{background:#C4683F;outline:3px solid #1B1B1D}
`;
const el = (tag, cls, parent) => { const e = document.createElement(tag); if (cls) e.className = cls; parent?.append(e); return e; };

export class Card {
  constructor(ctx) {
    this.ctx = ctx; this.style = el('style', '', document.head); this.style.textContent = CSS; this.root = el('div', ''); this.root.id = 'activities';
    const hud = ctx.uiRoot.querySelector('#hud'); if (hud) hud.after(this.root); else ctx.uiRoot.append(this.root);
    this.box = el('div', 'talk', this.root); this.box.setAttribute('role', 'dialog'); this.done = null; this.asked = null;
  }
  get open() { return Boolean(this.done); }

  /**
   * @param {{ name: string, role?: string, text: string, more?: string, vars?: object, answers: { id: string, text: string }[] }} o words and keys through `ctx.t`; the last answer is that of `back`
   * @returns {Promise<string>} the id of the answer; `'gone'` when the talk was broken off
   */
  ask(o) {
    this.close(); const { ctx } = this; const { input, systems } = ctx; const t = (k, v) => ctx.t(k, v);
    this.box.textContent = ''; const h = el('h2', '', this.box); h.append(t(o.name)); if (o.role) el('small', '', h).textContent = t(o.role); el('p', '', this.box).textContent = t(o.text, o.vars); if (o.more) el('p', '', this.box).textContent = t(o.more, o.vars);
    const row = el('div', 'row', this.box); const free = systems.player.lock('activities.talk'); const pop = input.push('dialog'); input.releaseLock?.(); this.asked = o;
    return new Promise((resolve) => {
      const done = (id) => { if (this.done !== done) return; this.done = null; this.asked = null; this.keys = null; this.box.classList.remove('on'); pop(); free(); if (input.device === 'kbm' && !ctx.time.paused && ctx.game.phase === 'play') input.requestLock?.(); resolve(id); };
      const list = o.answers.map((a) => { const b = el('button', '', row); b.type = 'button'; b.dataset.answer = a.id; el('span', '', b).textContent = t(a.text, o.vars); b.addEventListener('click', () => { systems.audio?.play?.('ui.confirm'); done(a.id); }); return b; });
      let at = 0; const look = () => list.forEach((b, i) => b.classList.toggle('at', i === at && input.device !== 'touch')); look();
      this.done = done; this.box.classList.add('on'); this.box.scrollTop = 0;
      this.keys = (acts) => { if (acts('confirm')) done(o.answers[at].id); else if (acts('back')) done(o.answers.at(-1).id); else for (const [a, by] of [['menuLeft', -1], ['menuUp', -1], ['menuRight', 1], ['menuDown', 1]]) if (acts(a)) { at = (at + by + list.length) % list.length; look(); systems.audio?.play?.('ui.move'); } };
    });
  }
  /** Breaks a talk off. */
  close() { this.done?.('gone'); }
  /** Every frame. The press that opened the card must not answer it. */
  frame() { const { input, time } = this.ctx; if (!this.keys || time.paused || input.context !== 'dialog') { this.fresh = true; return; } if (this.fresh) { this.fresh = false; return; } this.keys((a) => input.pressed(a)); }
  dispose() { this.close(); this.root.remove(); this.style.remove(); }
}
