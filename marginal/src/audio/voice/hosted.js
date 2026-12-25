/**
 * The speech of the page that hosts the game: `await window.claude.use('tts')`. Lines of a talk that are known in advance go in one reading, so that nobody waits between them.
 * An engine tells `out.begin(id)`, `out.at(id, seconds)`, `out.end(id)`, `out.fail(id, code)`, and never throws.
 */
const LANG = { en: 'en', pt: 'pt-PT' };
const MOST = 2000;                        // letters in one call
const SILENT = 9;                         // s without a sound after which another engine speaks
const LONELY = 1.2;                       // s for which a line read in advance waits for whoever says it
const REST = { rate_limited: 20, busy: 4 };

export class Hosted {
  constructor(out) { this.id = 'hosted'; this.out = out; this.t = null; this.off = false; this.rest = 0; this.limits = 0; this.batch = null; this.turn = 0; this.offs = []; }

  /** Asks once; the answer may take a minute, nobody waits for it. @param {((name: string) => Promise<object|null>)|undefined} use @param {() => void} [then] */
  start(use, then) {
    if (typeof use !== 'function') return;
    let asked; try { asked = Promise.resolve(use('tts')); } catch { return; }
    asked.then((t) => {
      if (!t || this.gone || typeof t.speak !== 'function') return;
      this.t = t; const hear = (name, run) => { try { const off = t[name]?.(run); if (typeof off === 'function') this.offs.push(off); } catch { /* it speaks without telling */ } };
      hear('onLine', (e) => this.line(e ?? {})); hear('onPosition', (e) => this.position(e ?? {})); hear('onState', (e) => this.state(e ?? {}));
      then?.();
    }, () => {});
  }

  able() { return Boolean(this.t) && !this.off && this.rest <= 0; }

  /** Left alone for a while, and then asked again. */ get resting() { return Boolean(this.t) && !this.off && this.rest > 0; }

  /** @param {object} line `{ id, slot, text, lang, voice }` @param {object[]} [next] lines that follow, the same without `id` */
  speak(line, next = []) {
    const { batch } = this;
    if (batch?.now && !batch.now.id && batch.now.slot && batch.now.slot === line.slot) { batch.now.id = line.id; batch.idle = 0; this.out.begin(line.id); if (batch.over) this.finish(batch); return; }
    let letters = line.text.length; const turn = ++this.turn; const items = [{ id: line.id, slot: line.slot, key: `${turn}.0`, begun: false }]; const say = [this.words(line, items[0].key)];
    for (const n of next) { if ((letters += n.text.length) > MOST) break; const key = `${turn}.${items.length}`; items.push({ id: null, slot: n.slot, key, begun: false }); say.push(this.words(n, key)); }
    const mine = this.batch = { items, now: null, at: 0, ms: 0, idle: 0, wait: 0, over: false };
    let said; try { said = Promise.resolve(this.t.speak(say)); } catch (error) { said = Promise.reject(error); }
    said.then(() => {}, (error) => { if (this.batch === mine) this.refused(error?.code ?? 'failed'); });
  }

  words({ text, lang, voice }, id) { return { text: text.slice(0, MOST), voice: voice.host, rate: Math.min(1.5, Math.max(0.7, voice.rate)), language: LANG[lang] ?? lang, id }; }

  refused(code) {
    const { batch } = this; this.batch = null;
    if (code === 'not_granted') this.off = true; else this.rest = (REST[code] ?? 8) * (code === 'rate_limited' ? 2 ** Math.min(this.limits++, 4) : 1);
    const id = batch?.now ? batch.now.id : batch?.items[0].id; if (id) this.out.fail(id, code);
  }

  line({ id, line }) {
    const { batch } = this; if (!batch) return;
    const i = id !== undefined && id !== null ? batch.items.findIndex((q) => q.key === String(id)) : Number.isInteger(line) ? line : -1; const item = batch.items[i]; if (!item || item === batch.now) return;
    const before = batch.now; batch.now = item; batch.base = batch.ms; batch.idle = 0; this.limits = 0;
    if (before?.id) this.out.end(before.id); if (this.batch !== batch) return;
    if (item.id) this.out.begin(item.id);
  }

  /** ms of the whole reading or of the line: whichever it is, it never runs back within a line. */
  position({ ms }) {
    const { batch } = this; if (!batch?.now || !Number.isFinite(ms)) return;
    if (ms < batch.ms) batch.base = 0; batch.ms = ms; if (batch.now.id) this.out.at(batch.now.id, Math.max(0, ms - (batch.base ?? 0)) / 1000);
  }

  state({ state, reason }) {
    const { batch } = this; if (!batch || state !== 'idle') return;
    if (!batch.now) { if (reason === 'error' || reason === 'failed') this.refused('failed'); return; }       // the end of the reading before this one
    if (batch.now.id) this.finish(batch); else batch.over = true;
  }

  finish(batch) { if (this.batch === batch) this.batch = null; if (batch.now.id) this.out.end(batch.now.id); }

  tick(dt) {
    if (this.rest > 0) this.rest -= dt;
    const { batch } = this; if (!batch || batch.held) return;
    if (!batch.now) { if ((batch.wait += dt) > SILENT) { this.quiet(); this.refused('silent'); } } else if (!batch.now.id && (batch.idle += dt) > LONELY) this.stop();
  }

  get busy() { return Boolean(this.batch) || this.rest > 0; }

  quiet() { try { Promise.resolve(this.t?.stop?.()).catch(() => {}); } catch { /* it is quiet */ } }
  stop() { if (!this.batch) return; this.batch = null; this.quiet(); }
  /** @returns {boolean} can it go on where it was */
  pause() { if (!this.batch) return false; this.batch.held = true; try { Promise.resolve(this.t.pause?.()).catch(() => {}); } catch { return false; } return typeof this.t.pause === 'function'; }
  resume() { if (!this.batch) return; this.batch.held = false; try { Promise.resolve(this.t.resume?.()).catch(() => {}); } catch { /* the line runs out by itself */ } }

  dispose() { this.gone = true; this.stop(); for (const off of this.offs) try { off(); } catch { /* gone */ } this.offs = []; }
}
