/** "Hear the voices?", once. By tap, mouse, keys and pad; the game stands meanwhile. Sizes in container units (docs/PHONE.md §2). */
const CSS = `
#voice{position:absolute;inset:0;z-index:5;pointer-events:none;font:400 clamp(4px,min(100cqw/128,100cqh/72),20px)/1.35 Barlow,"Arial Narrow",system-ui,sans-serif}
#app[data-layout=tall] #voice{font-size:clamp(4.5px,calc(100cqw/72),20px)}
#voice .shade{position:absolute;inset:0;bottom:calc(-1*var(--deck-h,0px));background:rgba(11,12,16,.35);pointer-events:auto;touch-action:none}
#voice .voice-card{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);box-sizing:border-box;width:min(44em,calc(100% - 3em - var(--safe-left,0px) - var(--safe-right,0px)));max-height:calc(100% - 2em);overflow:auto;pointer-events:auto;background:#F3EBD2;color:#1B1B1D;border-left:.7em solid #1F4E8C;box-shadow:0 .6em 2.4em rgba(0,0,0,.45);padding:1.5em 1.8em;touch-action:pan-y}
#voice h2{margin:0;font:700 max(2.3em,18px)/1.1 "Barlow Condensed","Arial Narrow",sans-serif;text-transform:uppercase;letter-spacing:.02em;color:#1F4E8C}
#voice p{margin:.5em 0 0;font-size:max(1.6em,14px)}
#voice .row{display:flex;gap:1.2em;margin-top:1.2em;flex-wrap:wrap}
#voice button{flex:1 1 auto;min-height:max(4.4em,48px);padding:.4em 1.4em;border:0;border-radius:2px;background:#1F4E8C;color:#fff;font:600 1em/1.2 "Barlow Condensed","Arial Narrow",sans-serif;cursor:pointer;touch-action:manipulation}
#voice button span{font-size:max(1.8em,16px)}#voice button.at{background:#C4683F;outline:3px solid #1B1B1D}
`;
const el = (tag, cls, parent) => { const e = document.createElement(tag); if (cls) e.className = cls; parent?.append(e); return e; };
const WAYS = [['menuLeft', -1], ['menuUp', -1], ['menuRight', 1], ['menuDown', 1]];

/** @param {object} ctx @param {(yes: boolean) => void} answered called inside the touch or key press @returns {{ frame(): void, close(): void }} */
export function askCard(ctx, answered) {
  const { input, game } = ctx; const style = el('style', '', document.head); style.textContent = CSS; const root = el('div', ''); root.id = 'voice';
  const hud = ctx.uiRoot.querySelector('#hud'); if (hud) hud.after(root); else ctx.uiRoot.append(root);
  el('div', 'shade', root); const box = el('div', 'voice-card', root); box.setAttribute('role', 'dialog'); el('h2', '', box).textContent = ctx.t('voice.ask.title'); el('p', '', box).textContent = ctx.t('voice.ask.text'); const row = el('div', 'row', box);
  const release = game.pause('menu'); const pop = input.push('dialog'); input.releaseLock?.(); let open = true; let fresh = 2; let at = 0;
  const close = () => { if (!open) return false; open = false; off(); pop(); release(); root.remove(); style.remove(); return true; };
  const done = (yes) => { if (!close()) return; if (input.device === 'kbm' && !ctx.time.paused && game.phase === 'play') input.requestLock?.(); answered(yes); };
  const list = ['yes', 'no'].map((id) => { const b = el('button', '', row); b.type = 'button'; b.dataset.answer = id; el('span', '', b).textContent = ctx.t('voice.ask.' + id); b.addEventListener('click', () => done(id === 'yes')); return b; });
  const look = () => list.forEach((b, i) => b.classList.toggle('at', i === at && input.device !== 'touch')); look();
  // A key is answered inside its own event: only then may the browser speak at once.
  const off = ctx.events.on('input:key', ({ code }) => { if (fresh > 0 || input.context !== 'dialog') return; if (input.does(code, 'confirm')) { input.consume(code); done(at === 0); } else if (input.does(code, 'back')) { input.consume(code); done(false); } });
  return {
    /** The press that brought the line must not answer. */
    frame() { if (!open || input.context !== 'dialog') return; if (fresh > 0) { fresh--; return; } for (const [a, by] of WAYS) if (input.pressed(a)) { at = (at + by + 2) % 2; look(); } if (input.pressed('confirm')) done(at === 0); else if (input.pressed('back')) done(false); },
    close,
  };
}
