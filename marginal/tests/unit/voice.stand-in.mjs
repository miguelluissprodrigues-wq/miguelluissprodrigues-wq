/** Stand-ins for the two engines and for the game round the system `voice`. Holds no tests. */
import createVoice from '../../src/audio/voice/index.js';
import { STRINGS } from '../../src/audio/voice/strings.js';

/** `await claude.use('tts')`: what it was told, and hands to play its part. */
export function hostedSpeech() {
  const told = []; const on = {}; let refuse = null;
  return {
    told, stops: 0, pauses: 0, resumes: 0,
    speak(lines) { told.push(lines); if (refuse) { const code = refuse; refuse = null; return Promise.reject(Object.assign(new Error(code), { code })); } return Promise.resolve(); },
    stop() { this.stops++; return Promise.resolve(); }, pause() { this.pauses++; return Promise.resolve(); }, resume() { this.resumes++; return Promise.resolve(); },
    onLine(f) { on.line = f; return () => { delete on.line; }; }, onPosition(f) { on.position = f; }, onState(f) { on.state = f; },
    // --- hands ---
    refuseNext(code) { refuse = code; },
    begins(i = 0) { on.line?.({ line: i, id: told.at(-1)[i].id }); }, at(ms) { on.position?.({ ms, line: 0 }); }, ends() { on.state?.({ state: 'idle', reason: 'ended' }); }, get last() { return told.at(-1); }, on,
  };
}

/** `speechSynthesis`. `voices`: `[name, lang]`. */
export function browserSpeech(voices = [['Joana', 'pt-PT'], ['Luciana', 'pt-BR'], ['Joaquim', 'pt-PT'], ['Daniel', 'en-GB'], ['Kate', 'en-GB'], ['Samantha', 'en-US']]) {
  const self = { said: [], cancels: 0, speaking: false, pending: false, list: voices.map(([name, lang]) => ({ name, lang })), getVoices: () => self.list, listeners: [], addEventListener(t, f) { self.listeners.push(f); }, removeEventListener() {}, resume() {},
    speak(u) { self.said.push(u); if (u.text.trim()) self.pending = true; }, cancel() { self.cancels++; const u = self.now; self.now = null; self.speaking = self.pending = false; u?.onerror?.({ error: 'canceled' }); },
    get words() { return self.said.filter((u) => u.text.trim()); }, get last() { return self.words.at(-1); },
    begins() { self.now = self.last; self.pending = false; self.speaking = true; self.last.onstart?.(); }, at(i) { self.last.onboundary?.({ charIndex: i }); }, ends() { const u = self.last; self.now = null; self.speaking = false; u.onend?.(); }, fails(error) { const u = self.last; self.now = null; self.pending = self.speaking = false; u.onerror?.({ error }); } };
  self.Utterance = class { constructor(text) { this.text = text; } };
  return self;
}

/** @param {{ on?: boolean, hosted?: object|null, browser?: object|null, lang?: string }} o */
export async function rig(o = {}) {
  const on = 'on' in o ? o.on : true; const { hosted = null, browser = null, lang = 'en', words = {} } = o;
  const handlers = new Map(); const told = []; const settings = new Map([['voice.on', on]]); const ducks = []; const screen = []; const table = { voice: STRINGS };
  const events = { on(t, f) { (handlers.get(t) ?? handlers.set(t, []).get(t)).push(f); return () => { const l = handlers.get(t); l.splice(l.indexOf(f), 1); }; }, emit(t, e) { told.push([t, e]); for (const f of [...(handlers.get(t) ?? [])]) f(e); } };
  const flat = (o, pre, into) => { for (const [k, v] of Object.entries(o)) if (typeof v === 'string') into[pre + k] = v; else flat(v, pre + k + '.', into); return into; };
  const i18n = { lang, dict: {}, register(id, s) { this.dict[id] = s; }, has(k) { return k in this.all; }, get all() { const all = { ...words }; for (const [id, s] of Object.entries(this.dict)) flat(s[this.lang], id + '.', all); return all; }, t(k) { return this.all[k] ?? k; } };
  const pages = new Map([['audio', { id: 'audio', rows: () => [{ key: 'audio.test' }] }]]);
  const ctx = { events, i18n, t: (k, v) => i18n.t(k, v), config: { get: (k, d) => settings.get(k) ?? d, set(k, v) { settings.set(k, v); events.emit('config:change', { key: k, value: v }); } }, time: { paused: false }, game: { phase: 'play', shell: { _pages: pages } }, camera: { position: { x: 0, y: 0, z: 0 } }, debug: { register() {}, error(id, e) { throw e; } }, uiRoot: null,
    systems: { ui: { subtitle: (who, text, s) => screen.push(text ? [who, text, s] : null) }, audio: { duck: (a, s) => ducks.push([a, s]) } } };
  globalThis.window = { claude: { use: async (n) => (n === 'tts' ? hosted : null) } }; globalThis.speechSynthesis = browser ?? undefined; globalThis.SpeechSynthesisUtterance = browser?.Utterance;
  const voice = createVoice(ctx); voice.init(); ctx.systems.voice = voice; await null; await null; await null;
  return {
    ctx, voice, events, told, ducks, screen, settings, pages, hosted, browser,
    async go(seconds, h = 1 / 30, each = () => {}) { for (let t = 0; t < seconds - 1e-9; t += h) { each(h); voice.frame(h); await null; await null; await null; } },
    lines: () => told.filter((e) => e[0] === 'voice:line').map((e) => e[1]), ends: () => told.filter((e) => e[0] === 'voice:end').map((e) => [e[1].id, e[1].reason]),
    pause() { ctx.time.paused = true; events.emit('game:pause', { reason: 'menu' }); }, resume() { ctx.time.paused = false; events.emit('game:resume', {}); }, end() { voice.dispose(); },
  };
}

/** A figure with the one part of `characters` that the mouth needs: `_skin` takes the pose to the skin. */
export function figure(x = 2) {
  class Anim { constructor() { this.q = new Float32Array(400); this.seen = []; } _skin() { this.seen.push(this.q); } }
  return { alive: true, setLocomotion() {}, person: { female: true }, seed: 3, object3D: { position: { x, y: 0, z: 0 }, parent: null }, anim: new Anim() };
}
