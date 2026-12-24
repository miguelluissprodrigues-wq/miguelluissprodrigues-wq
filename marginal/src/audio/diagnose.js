/**
 * The truth on the Sound page: a chime of two notes that needs nothing but a context and a way out, a meter of what leaves the game, and plain lines
 * that a player can photograph. What each line means for the four ways in which an iPhone stays silent: "iPhone" in `docs/systems/audio.md`.
 */

/** Strings of namespace `audio`, on top of `strings.js`. */
export const STRINGS = {
  en: {
    test: 'Test sound', other: 'I hear nothing: try another way', follow: 'Respect silent mode', panel: 'You should hear two notes, low then high.',
    tested: 'Last test', context: 'Sound engine', clock: 'Clock', session: 'Silent mode', way: 'Way out', by: 'Started by', level: 'Level, last second', volume: 'Volume', error: 'Last error', page: 'Page',
    'state.none': 'this browser has none', 'state.refused': 'refused by the browser', 'state.waiting': 'waiting for a tap', 'state.running': 'running', 'state.suspended': 'suspended', 'state.interrupted': 'interrupted', 'state.closed': 'closed',
    moves: 'moves, {s} s', stands: 'STANDS STILL', idle: 'not running',
    'session.playback': 'session "playback": it does not matter', 'session.ambient': 'session "ambient": the phone may mute the game', 'session.refused': 'session refused, it stays "{type}"', 'session.none': 'session not available', following: 'you chose to respect it',
    'test.none': 'not tested yet', 'test.plays': 'playing now', 'test.played': 'played, peak {db}, {s} s ago', 'test.unmeasured': 'played, level not measured, {s} s ago', 'test.stands': 'NOT PLAYED, the engine stands, {s} s ago', 'test.failed': 'FAILED, {s} s ago',
    'way.none': 'none yet', 'way.session': 'straight, page session', 'way.beside': 'straight, silent player beside it', 'way.through': 'through a media player', 'way.direct': 'straight', chosen: 'chosen by you',
    starting: 'player starting', blocked: 'player waits for a tap', failed: 'failed: {what}', tap: '{type}, event {n}', nobody: 'nothing yet', muted: 'sound is switched off', nothing: 'none', framed: 'in a frame', alone: 'by itself',
  },
  pt: {
    test: 'Testar o som', other: 'Não ouço nada: tentar outra via', follow: 'Respeitar o modo de silêncio', panel: 'Deve ouvir duas notas, uma grave e outra aguda.',
    tested: 'Último teste', context: 'Motor de som', clock: 'Relógio', session: 'Modo de silêncio', way: 'Saída', by: 'Iniciado por', level: 'Nível, último segundo', volume: 'Volume', error: 'Último erro', page: 'Página',
    'state.none': 'este navegador não tem', 'state.refused': 'recusado pelo navegador', 'state.waiting': 'à espera de um toque', 'state.running': 'a funcionar', 'state.suspended': 'suspenso', 'state.interrupted': 'interrompido', 'state.closed': 'fechado',
    moves: 'avança, {s} s', stands: 'PARADO', idle: 'não está a funcionar',
    'session.playback': 'sessão "playback": não conta', 'session.ambient': 'sessão "ambient": o telefone pode calar o jogo', 'session.refused': 'sessão recusada, continua "{type}"', 'session.none': 'sessão não disponível', following: 'escolheu respeitá-lo',
    'test.none': 'ainda não testado', 'test.plays': 'a tocar agora', 'test.played': 'tocou, pico {db}, há {s} s', 'test.unmeasured': 'tocou, nível não medido, há {s} s', 'test.stands': 'NÃO TOCOU, o motor está parado, há {s} s', 'test.failed': 'FALHOU, há {s} s',
    'way.none': 'ainda nenhuma', 'way.session': 'direta, sessão da página', 'way.beside': 'direta, com leitor silencioso ao lado', 'way.through': 'por um leitor multimédia', 'way.direct': 'direta', chosen: 'escolhida por si',
    starting: 'leitor a arrancar', blocked: 'leitor à espera de um toque', failed: 'falhou: {what}', tap: '{type}, evento {n}', nobody: 'ainda nada', muted: 'o som está desligado', nothing: 'nenhum', framed: 'dentro de uma moldura', alone: 'sozinha',
  },
};

/** Two notes, a fifth apart, with nothing in between but the way out. @param {number} [delay] s @returns {number} the time when they have ended */
export function chime(context, dest, delay = 0.12) {
  const t0 = context.currentTime + delay;
  [[523.25, 0, 0.42], [783.99, 0.34, 0.8]].forEach(([freq, at, length]) => {
    for (const [ratio, level] of [[1, 0.3], [2, 0.09], [3, 0.03]]) {
      const osc = context.createOscillator(); const amp = context.createGain(); const from = t0 + at;
      osc.frequency.value = freq * ratio; amp.gain.setValueAtTime(0, from); amp.gain.linearRampToValueAtTime(level, from + 0.012); amp.gain.exponentialRampToValueAtTime(0.0006, from + length);
      osc.connect(amp); amp.connect(dest); osc.start(from); osc.stop(from + length + 0.02); osc.onended = () => { try { osc.disconnect(); amp.disconnect(); } catch { /* gone with its context */ } };
    }
  });
  return t0 + 1.16;
}

/** The highest peak that passed in the last second. It hears 170 ms at a time: look at least that often. */
export class Meter {
  constructor(now = () => performance.now()) { this.now = now; this.node = null; this.of = null; this.seen = []; this.bytes = false; }

  /** Watch a node; another one replaces it. */
  on(context, node) {
    if (node === this.of) return; this.off(); if (!context || !node) return;
    try { this.node = context.createAnalyser(); this.node.fftSize = 8192; node.connect(this.node); this.of = node; this.bytes = typeof this.node.getFloatTimeDomainData !== 'function'; this.data = this.bytes ? new Uint8Array(8192) : new Float32Array(8192); } catch { this.node = null; }
  }

  off() { if (this.node) try { this.of.disconnect(this.node); } catch { /* the node is gone, or was led elsewhere */ } this.node = null; this.of = null; this.seen.length = 0; }

  /** @returns {number|undefined} the peak of this look, 0…1 */
  look() {
    if (!this.node) return undefined; let peak = 0;
    if (this.bytes) { this.node.getByteTimeDomainData(this.data); for (const v of this.data) peak = Math.max(peak, Math.abs(v - 128) / 128); } else { this.node.getFloatTimeDomainData(this.data); for (const v of this.data) peak = Math.max(peak, Math.abs(v)); }
    const t = this.now(); this.seen.push({ t, peak }); while (this.seen[0].t < t - 1000) this.seen.shift(); return peak;
  }

  get peak() { return this.seen.reduce((m, s) => Math.max(m, s.peak), 0); }
}

/** Below this nothing was there. */
const NOTHING = 0.0005;
/** ms after the tap when a chime that has not ended counts as not played. */
const OVERDUE = 3000;

/** The last test sound, remembered until the next: whether it was played, how loud, which way, how long ago. The meter forgets after a second. */
export class Trial {
  constructor(now = () => performance.now()) { this.now = now; this.at = null; }

  /** @param {AudioContext|null} context @param {number} end its time when the chime has ended @param {string} way of the route @param {boolean} [failed] */
  begin(context, end, way, failed = false) { Object.assign(this, { at: this.now(), context, end, way, failed, from: context?.currentTime ?? 0, peak: 0, looks: 0, done: failed }); }

  /** While it plays: what the meter saw, and the way of this moment. Afterwards it changes nothing. @param {number} [peak] */
  look(peak, way) {
    if (this.at === null || this.done || !this.context) return; const t = this.context.currentTime;
    if (t < this.end + 0.2) { this.way = way; if (peak !== undefined && t > this.from) { this.looks++; this.peak = Math.max(this.peak, peak); } }
    if (t >= this.end) this.done = true;
  }

  /** `'none'`, `'plays'`, `'played'`, `'unmeasured'` (too few looks to say that nothing was there), `'stands'`: the clock never got to its end, or `'failed'`. */
  get state() {
    if (this.at === null) return 'none'; if (this.failed) return 'failed';
    if (this.done) return this.peak > NOTHING || this.looks > 3 ? 'played' : 'unmeasured';
    return this.now() - this.at > OVERDUE ? 'stands' : 'plays';
  }

  /** Whole seconds since the tap. */
  get ago() { return this.at === null ? 0 : Math.round((this.now() - this.at) / 1000); }
}

const BARS = 10;
const decibels = (peak) => (peak > NOTHING ? String(Math.round(20 * Math.log10(peak))).replace('-', '−') : '−∞') + ' dB';
/** A level as text: decibels below full, and bars of 5 dB. */
export function levelText(peak) {
  if (!(peak > NOTHING)) return `${decibels(0)} ${'▯'.repeat(BARS)}`;
  const db = 20 * Math.log10(peak); const n = Math.min(Math.max(Math.round((db + 50) / 5), 1), BARS); return `${decibels(peak)} ${'▮'.repeat(n)}${'▯'.repeat(BARS - n)}`;
}

/** What the browser says it is, short: system and version. */
export function platformOf(nav) {
  const ua = String(nav?.userAgent || ''); const ios = /(?:iPhone )?OS (\d+[._\d]*) like Mac/.exec(ua); const version = /Version\/([\d.]+)/.exec(ua); const other = /(Android [\d.]+|Macintosh|Windows|Linux)/.exec(ua);
  return [ios ? 'iOS ' + ios[1].replace(/_/g, '.') : other ? other[1] : '?', version ? 'Safari ' + version[1] : /AppleWebKit/.test(ua) && ios ? 'web view' : /Chrome\/(\d+)/.test(ua) ? 'Chrome ' + /Chrome\/(\d+)/.exec(ua)[1] : ''].filter(Boolean).join(', ');
}

/**
 * The state of the sound as rows of words.
 * @param {{ machine: import('./unlock.js').Unlock, route: import('./route.js').Route, trial: Trial, peak: number, on: boolean, master: number, framed: boolean, nav?: Navigator }} o @param {(key: string, vars?: object) => string} t `ctx.t`
 * @returns {[string, string, string][]} id, name, value
 */
export function report({ machine, route, trial, peak, on, master, framed, nav = route.nav }, t) {
  const say = (key, vars) => t('audio.' + key, vars); const c = machine.context; const line = (id, ...parts) => [id, say(id), parts.filter(Boolean).join(' · ')]; const { session } = route; const running = c?.state === 'running';
  let type = ''; try { type = nav.audioSession?.type || ''; } catch { /* it may not even be read */ }
  const kinds = Object.keys(route.failed);
  const following = route.follow(); const chosen = route.on() && !following && route.choice() === route.way;
  return [
    line('tested', say('test.' + trial.state, { s: trial.ago, db: decibels(trial.peak) }), trial.state !== 'none' && trial.way !== 'none' && say('way.' + trial.way)),
    line('context', say('state.' + machine.state), c && `${c.sampleRate} Hz`, machine.contexts > 1 && `#${machine.contexts}`),
    line('clock', !running ? say('idle') : machine.stuck ? say('stands') : say('moves', { s: c.currentTime.toFixed(1) })),
    line('session', say('session.' + session, { type }), following && say('following')),
    line('way', say('way.' + route.way), chosen && say('chosen'), route.busy && say('starting'), route.waiting && say('blocked'), kinds.length && say('failed', { what: kinds.join(', ') })),
    line('by', machine.by && machine.unlocked ? say('tap', machine.by) : say('nobody')),
    line('level', levelText(peak)),
    line('volume', `${Math.round(master * 100)} %`, !on && say('muted')),
    line('error', machine.error || say('nothing')),
    line('page', platformOf(nav), say(framed ? 'framed' : 'alone')),
  ];
}

/** The lines under the button. It writes itself into the page of whoever shows the menu. */
export class Panel {
  /** @param {() => [string, string, string][]} lines @param {() => string} head */
  constructor(lines, head) { this.lines = lines; this.head = head; this.el = null; this.rows = new Map(); }

  /** Stand below the rows of the two buttons, which stand side by side, when the page is open. @returns {boolean} is it on the screen? */
  place(root = document) {
    if (this.el?.isConnected) return true; const [test, other] = ['soundtest', 'soundother'].map((id) => root.querySelector(`.row[data-id="${id}"]`)); if (!test || !other) return false;
    const el = this.el = document.createElement('div'); el.className = 'sound-report'; el.dataset.id = 'soundreport';
    el.style.cssText = 'box-sizing:border-box;width:100%;padding:4px 12px 10px;font:400 12px/1.35 ui-monospace,Menlo,Consolas,monospace;letter-spacing:0;text-transform:none;text-align:left;overflow-wrap:anywhere;-webkit-user-select:text;user-select:text';
    this.top = document.createElement('p'); this.top.style.cssText = 'margin:0 0 4px;font:inherit;font-weight:700'; el.append(this.top); this.rows.clear(); other.after(el); this.write();
    for (const [row, width, look] of [[test, 58, 'background:#f4ecd4;color:#1f4e8c'], [other, 42, 'background:rgba(255,255,255,.12);color:#fff']]) {
      row.style.cssText = `box-sizing:border-box;display:inline-flex;width:${width}%;vertical-align:top;border-bottom:0`; const button = row.querySelector('button');
      if (button) button.style.cssText = 'box-sizing:border-box;display:block;width:100%;height:60px;margin:2px 0;padding:0 6px;line-height:1.15;white-space:normal;font-weight:700;text-align:center;text-decoration:none;box-shadow:none;' + look;
    }
    return true;
  }

  write() {
    if (!this.el) return; const set = (e, text) => { if (e.textContent !== text) e.textContent = text; }; set(this.top, this.head());
    for (const [id, name, value] of this.lines()) {
      let r = this.rows.get(id);
      if (!r) { const p = document.createElement('div'); p.dataset.line = id; const b = document.createElement('b'); const s = document.createElement('span'); p.append(b, ' ', s); this.el.append(p); r = { b, s }; this.rows.set(id, r); }
      set(r.b, name + ':'); set(r.s, value);
    }
  }

  remove() { this.el?.remove(); this.el = null; }
}
