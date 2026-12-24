/** The hall of the radio: one echo that every deck plays into in turn. */

/** Seconds in which the echo of the station before dies behind the first notes of the next. */
const FRESH = 0.9;
/**
 * A convolver is worked out in the call that gives it its echo: 14 ms for these 1.7 s on the build machine, several times that on a phone. So the echo is cut
 * into pieces, each with a convolver behind a delay, made in as many frames. Together they are the same echo.
 */
const PIECES = 5;

export class Hall {
  /** @param {import('../synth/nodes.js').Nodes} nodes @param {AudioBuffer} buffer impulse response */
  constructor(nodes, buffer) {
    this.nodes = nodes; this.buffer = buffer; this.left = -Infinity; this.input = nodes.gain(1); this.output = nodes.gain(1); this.parts = [];
    this.pieces = typeof buffer.getChannelData === 'function' ? PIECES : 1;
  }

  get ready() { return this.parts.length === this.pieces; }

  /** Make one more piece. */
  grow() {
    if (this.ready) return; const { nodes, buffer, pieces } = this; const k = this.parts.length;
    if (pieces === 1) { const room = nodes.convolver(buffer); this.input.connect(room); room.connect(this.output); this.parts.push([room]); return; }
    const { length, sampleRate, numberOfChannels } = buffer; const step = Math.ceil(length / pieces); const from = k * step; const piece = new AudioBuffer({ numberOfChannels, sampleRate, length: Math.max(1, Math.min(step, length - from)) });
    for (let c = 0; c < numberOfChannels; c++) piece.copyToChannel(buffer.getChannelData(c).subarray(from, from + step), c);
    const room = nodes.convolver(piece); const part = [room]; let into = this.input;
    if (k) { const late = nodes.delay((length + 1) / sampleRate); late.delayTime.value = from / sampleRate; into.connect(late); into = late; part.push(late); }
    into.connect(room); room.connect(this.output); this.parts.push(part);
  }

  /** Send a deck through it. @param {AudioNode} dest @param {number} level @returns {{ input: AudioNode, dispose(): void }} */
  enter(dest, level) {
    while (!this.ready) this.grow();
    const { nodes, output: room } = this; const input = nodes.gain(1); const output = nodes.gain(level); input.connect(this.input); room.connect(output); output.connect(dest);
    const now = nodes.context.currentTime; if (now - this.left < 2) { output.gain.setValueAtTime(0, now); output.gain.linearRampToValueAtTime(level, now + FRESH); }
    return { input, dispose: () => { this.left = nodes.context.currentTime; try { room.disconnect(output); } catch { /* the context is gone */ } nodes.drop(input, output); } };
  }

  dispose() { this.nodes.drop(this.input, this.output, ...this.parts.flat()); }
}
