/**
 * The browser's own speech (`speechSynthesis`). What phones do to it, and what is done about it: the list of voices arrives late (asked again on `voiceschanged`); the first words must be
 * spoken within a touch (`prime`); long utterances are cut (pieces of 170 letters); words right after `cancel()` get lost (they wait for the next frame); an utterance that nobody holds never
 * ends (held here); `pause()` ends the speech on some (so a pause stops the line, and it is said again); the end is sometimes not told (the clock and `speaking` are watched).
 * An engine tells `out.begin(id)`, `out.share(id, letter)`, `out.end(id)`, `out.fail(id, code)`, and never throws.
 */
import { suit, voicesFor } from './names.js';
import { piecesOf } from './text.js';

const SILENT = 3.5;                       // s without a sound after which the line is only written
const QUIET = 0.6;                        // s of silence that the browser did not explain

export class Browser {
  /** @param {object} out @param {{ synth?: object, Utterance?: Function }} [own] stand-ins */
  constructor(out, { synth = globalThis.speechSynthesis, Utterance = globalThis.SpeechSynthesisUtterance } = {}) {
    this.id = 'browser'; this.out = out; this.synth = synth && Utterance ? synth : null; this.Utterance = Utterance; this.voices = []; this.now = null; this.rest = 0; this.primed = false; this.shy = false; this.fails = 0; this.best = {};
    this.look = () => { try { this.voices = [...(this.synth.getVoices() ?? [])]; } catch { this.voices = []; } this.best = {}; this.then?.(); };
  }

  /** @param {() => void} [then] when voices have come */
  start(then) { if (!this.synth) return; this.look(); this.then = then; try { if (this.synth.addEventListener) this.synth.addEventListener('voiceschanged', this.look); else this.synth.onvoiceschanged = this.look; } catch { /* asked again at each line */ } }

  of(lang) { if (!this.synth) return []; if (!this.voices.length) { const { then } = this; this.then = null; this.look(); this.then = then; } return this.best[lang] ??= voicesFor(this.voices, lang); }
  able(lang) { return this.rest <= 0 && !this.shy && this.of(lang).length > 0; }

  get resting() { return this.rest > 0; }

  /** Inside a touch, once he has said yes: from then on lines may be spoken outside of one. */
  prime() {
    if (!this.synth || (this.primed && !this.shy)) return;
    this.shy = false; this.primed = true; if (this.now) return;
    try { const u = new this.Utterance(' '); u.volume = 0; this.first = u; this.synth.resume?.(); this.synth.speak(u); } catch { /* the first line will tell */ }
  }

  speak(line) {
    const chosen = suit(this.of(line.lang), line.voice); if (!chosen) { this.out.fail(line.id, 'no_voice'); return; }
    let from = 0; const pieces = piecesOf(line.text).map((text) => { const at = Math.max(line.text.indexOf(text, from), from); from = at + text.length; return { text, at }; });
    const mine = this.now = { id: line.id, begun: false, wait: 0, quiet: 0, words: pieces.map(({ text, at }, i) => {
      const u = new this.Utterance(text); u.voice = chosen.voice; u.lang = chosen.voice.lang; u.pitch = chosen.pitch; u.rate = line.voice.rate; u.volume = line.volume ?? 1;
      u.onstart = () => { if (this.now === mine && !mine.begun) { mine.begun = true; this.fails = 0; this.out.begin(mine.id); } };
      u.onboundary = (e) => { if (this.now === mine && Number.isFinite(e?.charIndex)) this.out.letter(mine.id, at + e.charIndex); };
      u.onend = () => { if (this.now === mine && i === pieces.length - 1) this.over(); };
      u.onerror = (e) => { if (this.now === mine) this.refused(e?.error ?? 'failed'); };
      return u;
    }), later: false };
    if (this.synth.speaking || this.synth.pending) { mine.later = true; this.cancel(); } else this.send(mine);
  }

  send(mine) { mine.later = false; try { for (const u of mine.words) this.synth.speak(u); } catch { this.refused('failed'); } }
  cancel() { try { this.synth.cancel(); } catch { /* it is quiet */ } }
  over() { const { id } = this.now; this.now = null; this.out.end(id); }
  refused(code) {
    const { now } = this; if (!now) return; this.now = null; this.cancel();
    if (code === 'not-allowed') this.shy = true; else if (++this.fails > 1) this.rest = 30;
    if (now.begun) this.out.end(now.id); else this.out.fail(now.id, code);
  }

  tick(dt) {
    if (this.rest > 0) this.rest -= dt;
    const { now } = this; if (!now) return;
    if (now.later) { this.send(now); return; }
    if (!now.begun) { if ((now.wait += dt) > SILENT) this.refused('silent'); return; }
    now.quiet = this.synth.speaking || this.synth.pending ? 0 : now.quiet + dt; if (now.quiet > QUIET) this.over();
  }

  get busy() { return Boolean(this.now) || this.rest > 0; }
  stop() { if (!this.now) return; this.now = null; this.cancel(); }
  /** @returns {boolean} can it go on where it was: no, see above */
  pause() { this.stop(); return false; }
  resume() {}
  dispose() { this.gone = true; this.stop(); this.then = null; try { if (this.synth?.removeEventListener) this.synth.removeEventListener('voiceschanged', this.look); else if (this.synth) this.synth.onvoiceschanged = null; } catch { /* gone */ } }
}
