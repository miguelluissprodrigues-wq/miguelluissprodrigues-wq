/**
 * Who says what: lines beside the game, and scenes that take the controls away. Three-free. A line is `'<who>.<id>'`; its words are `dialogue.<mission>.<who>.<id>`. Or an object:
 *   `{ line, voice: 'phone' | 'radio' }`   somebody who is not there
 *   `{ line, by: '<mission>.<flag>', is: { answer: line } }`   another line after an answer of the saga; `line` where he never gave one
 */

/** Seconds that a line needs to be read: 15 letters a second, never under 1.8 s (docs/systems/ui.md). */
export const secondsFor = (text) => Math.max(1.8, text.length / 15 + 0.7);

export function parseLine(line) {
  const at = line.indexOf('.');
  if (at < 1 || at === line.length - 1) throw new TypeError(`a line is '<who>.<id>': ${line}`);
  return { who: line.slice(0, at), id: line.slice(at + 1) };
}

export const VIA = ['phone', 'radio'];
/** One line as it is said: `{ line, voice }`. @param {string|object} q @param {(flag: string) => string|undefined} [answer] what he chose */
export function spoken(q, answer = () => undefined) {
  if (typeof q === 'string') return { line: q, voice: null };
  const other = q.by ? q.is?.[answer(q.by)] : null;
  return { line: other ?? q.line, voice: q.voice ?? null };
}

/** One line after the other. `say(who, key, seconds)` shows one, `hush()` ends it. */
export class Talk {
  /** @param {string} mission id @param {{ words(key: string): string, say(who: string, key: string, seconds: number, voice: string|null): void, hush(): void }} mouth @param {string|object|(string|object)[]} lines @param {(flag: string) => string|undefined} [answer] */
  constructor(mission, mouth, lines, answer) { Object.assign(this, { mission, mouth, answer, lines: [], voices: [], i: -1, left: 0, done: false }); this.add(lines); }

  tick(h) {
    if (this.done) return;
    this.left -= h;
    if (this.left > 0) return;
    this.next();
  }

  /** The next line at once: the player has read this one. */
  next() {
    if (this.done) return;
    this.i++;
    if (this.i >= this.lines.length) { this.stop(); return; }
    const { who, id } = parseLine(this.lines[this.i]);
    const key = `dialogue.${this.mission}.${who}.${id}`;
    this.left = secondsFor(this.mouth.words(key));
    this.who = who;
    this.mouth.say(who, key, this.left + 0.2, this.voices[this.i]);
    this.left += 0.25;
  }

  /** `lines` holds plain `'<who>.<id>'`: `voice` reads there what comes next. */
  add(lines) { for (const q of [].concat(lines)) { const { line, voice } = spoken(q, this.answer); this.lines.push(line); this.voices.push(voice); } }

  stop() { if (this.done) return; this.done = true; this.who = null; this.mouth.hush(); }
}
