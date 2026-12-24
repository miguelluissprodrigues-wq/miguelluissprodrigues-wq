/**
 * The truth on the Sound page: a chime of two notes that needs nothing but a context and a way out, a meter of what leaves the game, and plain lines
 * that a player can photograph. What each line means for the four ways in which an iPhone stays silent: "iPhone" in `docs/systems/audio.md`.
 */

/** Strings of namespace `audio`, on top of `strings.js`. */
export const STRINGS = {
  en: {
    test: 'Test sound', other: 'I hear nothing: try another way', follow: 'Follow the silent switch', panel: 'You should hear two notes, low then high.',
    context: 'Sound engine', clock: 'Clock', session: 'Silent switch', way: 'Way out', by: 'Started by', level: 'Level, last second', volume: 'Volume', error: 'Last error', page: 'Page',
    'state.none': 'this browser has none', 'state.refused': 'refused by the browser', 'state.waiting': 'waiting for a tap', 'state.running': 'running', 'state.suspended': 'suspended', 'state.interrupted': 'interrupted', 'state.closed': 'closed',
    moves: 'moves, {s} s', stands: 'STANDS STILL', idle: 'not running',
    'session.playback': 'session "playback": the switch does not matter', 'session.ambient': 'session "ambient": silent when the switch is', 'session.refused': 'session refused, it stays "{type}"', 'session.none': 'session not available',
    'way.none': 'none yet', 'way.session': 'straight, page session', 'way.beside': 'straight, silent player beside it', 'way.through': 'through a media player', 'way.direct': 'straight', chosen: 'chosen by you',
    starting: 'player starting', blocked: 'player waits for a tap', failed: 'failed: {what}', tap: '{type}, event {n}', nobody: 'nothing yet', muted: 'sound is switched off', nothing: 'none', framed: 'in a frame', alone: 'by itself',
  },
  pt: {
    test: 'Testar o som', other: 'Não ouço nada: tentar outra via', follow: 'Respeitar o botão de silêncio', panel: 'Deve ouvir duas notas, uma grave e outra aguda.',
    context: 'Motor de som', clock: 'Relógio', session: 'Botão de silêncio', way: 'Saída', by: 'Iniciado por', level: 'Nível, último segundo', volume: 'Volume', error: 'Último erro', page: 'Página',
    'state.none': 'este navegador não tem', 'state.refused': 'recusado pelo navegador', 'state.waiting': 'à espera de um toque', 'state.running': 'a funcionar', 'state.suspended': 'suspenso', 'state.interrupted': 'interrompido', 'state.closed': 'fechado',
    moves: 'avança, {s} s', stands: 'PARADO', idle: 'não está a funcionar',
    'session.playback': 'sessão "playback": o botão não conta', 'session.ambient': 'sessão "ambient": em silêncio quando o botão está', 'session.refused': 'sessão recusada, continua "{type}"', 'session.none': 'sessão não disponível',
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

  look() {
    if (!this.node) return; let peak = 0;
    if (this.bytes) { this.node.getByteTimeDomainData(this.data); for (const v of this.data) peak = Math.max(peak, Math.abs(v - 128) / 128); } else { this.node.getFloatTimeDomainData(this.data); for (const v of this.data) peak = Math.max(peak, Math.abs(v)); }
    const t = this.now(); this.seen.push({ t, peak }); while (this.seen[0].t < t - 1000) this.seen.shift();
  }

  get peak() { return this.seen.reduce((m, s) => Math.max(m, s.peak), 0); }
}

const BARS = 10;
/** A level as text: decibels below full, and bars of 5 dB. */
export function levelText(peak) {
  if (!(peak > 0.0005)) return '−∞ dB ' + '▯'.repeat(BARS);
  const db = 20 * Math.log10(peak); const n = Math.min(Math.max(Math.round((db + 50) / 5), 1), BARS); return `${String(Math.round(db)).replace('-', '−')} dB ${'▮'.repeat(n)}${'▯'.repeat(BARS - n)}`;
}

/** What the browser says it is, short: system and version. */
export function platformOf(nav) {
  const ua = String(nav?.userAgent || ''); const ios = /(?:iPhone )?OS (\d+[._\d]*) like Mac/.exec(ua); const version = /Version\/([\d.]+)/.exec(ua); const other = /(Android [\d.]+|Macintosh|Windows|Linux)/.exec(ua);
  return [ios ? 'iOS ' + ios[1].replace(/_/g, '.') : other ? other[1] : '?', version ? 'Safari ' + version[1] : /AppleWebKit/.test(ua) && ios ? 'web view' : /Chrome\/(\d+)/.test(ua) ? 'Chrome ' + /Chrome\/(\d+)/.exec(ua)[1] : ''].filter(Boolean).join(', ');
}

/**
 * The state of the sound as rows of words.
 * @param {{ machine: import('./unlock.js').Unlock, route: import('./route.js').Route, peak: number, on: boolean, master: number, framed: boolean, nav?: Navigator }} o @param {(key: string, vars?: object) => string} t `ctx.t`
 * @returns {[string, string, string][]} id, name, value
 */
export function report({ machine, route, peak, on, master, framed, nav = route.nav }, t) {
  const say = (key, vars) => t('audio.' + key, vars); const c = machine.context; const line = (id, ...parts) => [id, say(id), parts.filter(Boolean).join(' · ')]; const { session } = route; const running = c?.state === 'running';
  let type = ''; try { type = nav.audioSession?.type || ''; } catch { /* it may not even be read */ }
  const kinds = Object.keys(route.failed);
  return [
    line('context', say('state.' + machine.state), c && `${c.sampleRate} Hz`, machine.contexts > 1 && `#${machine.contexts}`),
    line('clock', !running ? say('idle') : machine.stuck ? say('stands') : say('moves', { s: c.currentTime.toFixed(1) })),
    line('session', say('session.' + session, { type })),
    line('way', say('way.' + route.way), route.choice() !== 'auto' && say('chosen'), route.busy && say('starting'), route.waiting && say('blocked'), kinds.length && say('failed', { what: kinds.join(', ') })),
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

  /** Stand below the row of the test button, when the page is open. @returns {boolean} is it on the screen? */
  place(root = document) {
    if (this.el?.isConnected) return true; const row = root.querySelector('.row[data-id="soundtest"]'); if (!row) return false;
    const el = this.el = document.createElement('div'); el.className = 'sound-report'; el.dataset.id = 'soundreport';
    el.style.cssText = 'box-sizing:border-box;width:100%;padding:8px 12px 12px;font:400 12px/1.45 ui-monospace,Menlo,Consolas,monospace;letter-spacing:0;text-transform:none;text-align:left;overflow-wrap:anywhere;-webkit-user-select:text;user-select:text';
    this.top = document.createElement('p'); this.top.style.cssText = 'margin:0 0 6px;font:inherit;font-weight:700'; el.append(this.top); this.rows.clear(); row.after(el); this.write();
    const button = row.querySelector('button'); if (button) button.style.cssText = 'box-sizing:border-box;display:block;width:100%;min-height:60px;margin:6px 0;padding:0 14px;background:#f4ecd4;color:#1f4e8c;font-weight:700;text-align:center;text-decoration:none;box-shadow:none';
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
