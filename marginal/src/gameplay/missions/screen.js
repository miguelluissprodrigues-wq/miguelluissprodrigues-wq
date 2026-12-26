/**
 * What the story draws over the game that `ui` has no setter for: the black between two scenes, the line that says how to go on in a talk, a choice, a plaque to read.
 * Between the display and the menus. Sizes in container units (docs/PHONE.md §2); works without `ui`.
 */
const CSS = `
#missions{position:absolute;inset:0;z-index:4;pointer-events:none;color:#fff;font:400 clamp(4px,min(100cqw/128,100cqh/72),20px)/1.35 Barlow,"Arial Narrow",system-ui,sans-serif}
#app[data-layout=tall] #missions{font-size:clamp(4.5px,calc(100cqw/72),20px)}
#missions .cover{position:absolute;inset:0;bottom:calc(-1*var(--deck-h,0px));background:#0B0C10;opacity:0;visibility:hidden;transition:opacity .45s,visibility 0s .45s;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center}
#missions .cover.on{opacity:1;visibility:visible;transition:opacity .45s;pointer-events:auto}
#missions .cover b{font:700 max(4.2em,24px)/1.1 "Barlow Condensed","Arial Narrow",sans-serif;letter-spacing:.04em;text-transform:uppercase;color:#F3EBD2;white-space:pre-line;padding:0 .6em}
#missions .cover i{display:block;width:5em;height:3px;margin-top:1.6em;background:#C4683F}#missions .cover:not(.said) i{display:none}
#missions .tap{position:absolute;inset:0;bottom:calc(-1*var(--deck-h,0px));display:none;pointer-events:auto;touch-action:none}#missions .tap.on{display:block}
#missions .tap span{position:absolute;right:calc(2.4em + var(--safe-right,0px));bottom:calc(2.4em + var(--safe-bottom,0px) + var(--deck-h,0px));padding:.5em .9em;background:rgba(27,27,29,.72);font-size:max(1.4em,12px);border-radius:2px}
#app[data-layout=tall] #missions .tap span{right:auto;left:50%;bottom:calc(var(--deck-h,0px)*.55);transform:translateX(-50%);padding:.8em 2em;font-size:17px}
#missions kbd{display:inline-block;min-width:1.5em;margin-right:.5em;padding:0 .35em;background:#fff;color:#1B1B1D;border-radius:2px;font:600 1em/1.5 "Barlow Condensed","Arial Narrow",sans-serif;text-align:center}
#missions .sheet{position:absolute;left:50%;top:50%;box-sizing:border-box;width:min(56em,calc(100% - 4.8em));max-height:calc(100% - 3em);overflow:auto;transform:translate(-50%,-50%);display:none;pointer-events:auto;background:#F3EBD2;color:#1B1B1D;box-shadow:0 .6em 2.4em rgba(0,0,0,.45);touch-action:pan-y;padding:2em}
#missions .sheet.on{display:block}#missions .sheet h2{margin:0 0 .4em;font:700 max(2.6em,18px)/1.1 "Barlow Condensed","Arial Narrow",sans-serif;text-transform:uppercase;color:#1F4E8C}
#missions .sheet p{margin:0;font-size:max(1.7em,14px)}#missions .sheet small{display:block;margin-top:.8em;font-size:max(1.2em,11px);color:#6B6250}
#missions .plaque{display:flex;gap:2em;align-items:flex-start}#missions .plaque canvas{flex:0 0 auto;width:15em;height:20em;border:.3em solid #1F4E8C;box-sizing:border-box}
#app[data-layout=tall] #missions .plaque canvas{width:18em;height:24em}
#missions .row{display:flex;gap:1.2em;margin-top:1.4em;flex-wrap:wrap}
#missions button{min-height:max(4.4em,48px);padding:.4em 1.2em;border:0;border-radius:2px;background:#1F4E8C;color:#fff;font:600 1em/1.2 "Barlow Condensed","Arial Narrow",sans-serif;cursor:pointer;touch-action:manipulation}#missions button span{font-size:max(1.8em,15px)}
#missions .sheet.stopped{background:#FBF7EA;border-top:.6em solid #1F4E8C;font-variant-numeric:tabular-nums}#missions .stopped .fields{display:grid;grid-template-columns:auto 1fr;gap:.15em 1.2em;margin:0 0 1.2em;padding:.7em 0;border-bottom:1px dashed #8C8370;font-size:max(1.5em,13px)}#missions .stopped .fields i{font-style:normal;color:#6B6250}#missions .stopped .fields b{font-weight:600}
#missions .stopped small.head{margin:0 0 .3em;letter-spacing:.08em;text-transform:uppercase}#missions button.at{background:#C4683F;outline:3px solid #1B1B1D}
@media (prefers-reduced-motion:reduce){#missions .cover{transition-duration:.01s}}
`;
const el = (tag, cls, parent) => { const e = document.createElement(tag); if (cls) e.className = cls; parent?.append(e); return e; };

export class Screen {
  constructor(ctx) {
    this.ctx = ctx; this.style = el('style', '', document.head); this.style.textContent = CSS;
    this.root = el('div', ''); this.root.id = 'missions'; (ctx.uiRoot.querySelector('#hud') ?? null)?.after(this.root) ?? ctx.uiRoot.append(this.root);
    this.tap = el('div', 'tap', this.root); this.chip = el('span', '', this.tap); this.tap.addEventListener('pointerdown', (e) => { e.preventDefault(); this.onTap?.(); });
    this.sheet = el('div', 'sheet', this.root); this.sheet.setAttribute('role', 'dialog'); this.black = el('div', 'cover', this.root); this.words = el('b', '', this.black); el('i', '', this.black);
    this.open = null; this.pops = new Set();
    // A click counts anywhere while somebody speaks, also with the pointer taken.
    this.onDown = () => { if (this.ctx.input.pointerLocked && this.ctx.input.context === 'dialog') this.onTap?.(); }; document.addEventListener('mousedown', this.onDown);
  }

  t(key, vars) { return this.ctx.t(key, vars); }
  /** The input context of a talk or a sheet. @returns {() => void} */
  hold() { const pop = this.ctx.input.push('dialog'); const off = () => { if (this.pops.delete(off)) pop(); }; this.pops.add(off); return off; }

  /** @param {boolean} on @param {string} [caption] key of the words in the dark */
  cover(on, caption) { if (on) { this.words.textContent = caption ? this.t(caption) : ''; this.black.classList.toggle('said', Boolean(caption)); } this.black.classList.toggle('on', on); }

  /** Tells how to go on; `run` when he does. Null ends it. */
  cue(run) {
    this.onTap = run; this.tap.classList.toggle('on', Boolean(run)); if (!run) return;
    const { input } = this.ctx; this.chip.textContent = '';
    if (input.device !== 'touch') el('kbd', '', this.chip).textContent = input.glyph('confirm');
    this.chip.append(this.t('missions.next'));
  }

  /** A sheet with buttons. @param {(box: HTMLElement) => void} fill @param {{ id: string, text: string }[]} options @param {string|null} [back] the answer of `back` @returns {Promise<string>} */
  ask(fill, options, back = null) {
    this.answer?.(back ?? options[0].id);
    const { input } = this.ctx; this.sheet.textContent = ''; fill(this.sheet);
    const row = el('div', 'row', this.sheet); const release = this.hold(); input.releaseLock?.();
    return new Promise((resolve) => {
      const done = (id) => { this.answer = null; this.keys = null; this.sheet.classList.remove('on'); release(); if (input.device === 'kbm' && !this.ctx.time.paused && this.ctx.game.phase === 'play') input.requestLock?.(); resolve(id); };
      const list = options.map((o) => { const b = el('button', '', row); b.type = 'button'; el('span', '', b).textContent = this.t(o.text); b.addEventListener('click', () => done(o.id)); return b; });
      let at = 0; const look = () => list.forEach((b, i) => b.classList.toggle('at', i === at && input.device !== 'touch')); look();
      this.answer = done; this.sheet.classList.add('on'); this.sheet.scrollTop = 0;
      this.keys = (acts) => { if (acts('confirm')) done(options[at].id); else if (acts('back') && back !== null) done(back); else for (const [a, by] of [['menuLeft', -1], ['menuUp', -1], ['menuRight', 1], ['menuDown', 1]]) if (acts(a)) { at = (at + by + list.length) % list.length; look(); } };
    });
  }

  /** @param {[string, string][]|null} [slip] what stands on the paper of a stop, key and words, above the question: then it is drawn as one */
  choose(question, options, vars, slip = null) {
    return this.ask((box) => {
      box.classList.toggle('stopped', Boolean(slip));
      if (slip) { el('small', 'head', box).textContent = this.t('missions.slip.head'); const f = el('div', 'fields', box); for (const [key, words] of slip) { el('i', '', f).textContent = this.t(key); el('b', '', f).textContent = words; } }
      el('h2', '', box).textContent = this.t(question, vars);
    }, options);
  }

  /** @param {{ title: string, text: string, place: string }} words keys @param {HTMLCanvasElement} picture */
  read(words, picture) {
    return this.ask((box) => { box.classList.remove('stopped'); const p = el('div', 'plaque', box); p.append(picture); const side = el('div', '', p); el('h2', '', side).textContent = this.t(words.title); el('p', '', side).textContent = this.t(words.text); el('small', '', side).textContent = words.count; }, [{ id: 'close', text: 'missions.archive.close' }], 'close');
  }

  /** Every frame: keys. */
  frame() {
    const { input, time } = this.ctx; if (time.paused || input.context !== 'dialog') return;
    const acts = (a) => input.pressed(a);
    if (this.keys) this.keys(acts); else if (this.onTap && acts('confirm')) this.onTap();
  }

  dispose() { document.removeEventListener('mousedown', this.onDown); this.answer?.('close'); for (const off of [...this.pops]) off(); this.root.remove(); this.style.remove(); }
}
