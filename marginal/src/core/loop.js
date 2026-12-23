/**
 * The frame loop: the exact order of DESIGN 4.2. Knows nothing about the DOM or three.js;
 * everything it drives is passed in, so the order is unit-tested in Node.
 */
import { FIXED_STEP, MAX_FIXED_STEPS } from './time.js';

const EPS = 1e-9;

/**
 * Frame cap of docs/PHONE.md §4: tells which animation frames to draw so that at most `fps` a second are drawn. A display
 * whose rate is no multiple of the cap gets the cap on average.
 */
export class FrameCap {
  constructor() {
    this._next = -Infinity;
  }

  /** @param {number} now ms @param {number} fps 0: no cap @returns {boolean} draw this frame */
  due(now, fps) {
    if (!(fps > 0)) {
      this._next = now;
      return true;
    }
    const step = 1000 / fps;
    if (now < this._next - step * 0.25) return false;
    this._next = now - this._next > step ? now + step : this._next + step;
    return true;
  }
}

export class FrameLoop {
  /**
   * @param {object} o
   * @param {object} o.time ctx.time
   * @param {{ poll(rdt: number): void, beginFixed(): void, endFixed(): void }} o.input
   * @param {{ update(): void }} o.stream
   * @param {{ call(hook: string, arg: number): void, step(): void }} o.systems
   * @param {{ beginFrame(): void, syncCamera(): void, refresh(): void, render(): void }} o.gfx
   * @param {{ run(ms: number): void }} o.scheduler
   * @param {() => number} o.budget scheduler budget of this frame in ms
   * @param {() => void} [o.afterLateUpdate] called when all lateUpdate hooks have run
   */
  constructor(o) {
    Object.assign(this, o);
    this._acc = 0;
    this._waiting = [];
  }

  /**
   * One rendered frame: `advance`, `draw`, scheduler.
   * @param {number} rawDt seconds since the last frame
   */
  frame(rawDt) {
    this.advance(rawDt);
    this.draw();
    this.scheduler.run(this.budget());
    this._wake();
  }

  /** Steps 1 to 6 of the frame order, without rendering. */
  advance(rawDt) {
    const t = this.time;
    const h = FIXED_STEP;
    t.frame++;
    t.realDt = Number.isFinite(rawDt) ? Math.min(Math.max(rawDt, 0), 0.1) : 0;
    t.realNow += t.realDt;
    this.gfx.beginFrame();
    this.input.poll(t.realDt);
    this.stream.update();
    const running = !t.paused;                    // a pause that starts later takes effect next frame
    t.dt = running ? t.realDt * t.scale : 0;
    t.now += t.dt;
    if (running) {
      this._acc += t.dt;
      let steps = 0;
      while (this._acc >= h - EPS && steps < MAX_FIXED_STEPS) {
        this._acc -= h;
        steps++;
        this.input.beginFixed();
        this.systems.call('fixedUpdate', h);
        this.systems.step();
        this.systems.call('postPhysics', h);
        this.input.endFixed();
      }
      if (this._acc >= h) this._acc %= h;         // too slow: drop the time instead of spiralling
      if (this._acc < 0) this._acc = 0;
      t.alpha = Math.min(this._acc / h, 1);
      this.systems.call('update', t.dt);
      this.systems.call('lateUpdate', t.dt);
      if (this.afterLateUpdate) this.afterLateUpdate();
    }
    this.systems.call('frame', t.realDt);
    this.gfx.syncCamera();
    this.systems.call('preRender', t.dt);
    this.gfx.refresh();
  }

  /** Step 7. */
  draw() {
    this.gfx.render();
  }

  /** Resolves at the end of the next complete frame. */
  nextFrame() {
    return new Promise((resolve) => { this._waiting.push(resolve); });
  }

  _wake() {
    if (!this._waiting.length) return;
    const list = this._waiting;
    this._waiting = [];
    for (const resolve of list) resolve();
  }
}
