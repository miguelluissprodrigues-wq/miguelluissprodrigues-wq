/**
 * The frame loop: the exact order of DESIGN 4.2. Knows nothing about the DOM or three.js;
 * everything it drives is passed in, so the order is unit-tested in Node.
 */
import { jobBudget } from './config.js';
import { FIXED_STEP, MAX_FIXED_STEPS } from './time.js';

const EPS = 1e-9;
/** While a loading screen or a still picture shows, jobs get this many ms of a frame, and one frame in so many is drawn. */
const LOADING = { jobs: 28, draw: 10 };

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
   * @param {() => number} o.budget scheduler budget of a frame in ms, in play the least of it: see `jobBudget`
   * @param {() => boolean} [o.loading] the game stands still until the surroundings are there
   * @param {() => void} [o.afterLateUpdate] called when all lateUpdate hooks have run
   */
  constructor(o) {
    Object.assign(this, o);
    this._acc = 0;
    this._waiting = [];
    this._usual = FIXED_STEP;                   // s between two frames, smoothed
    this._still = 0;                            // frames since loading began
  }

  /**
   * One rendered frame: `advance`, `draw`, scheduler.
   * @param {number} rawDt seconds since the last frame
   */
  frame(rawDt) {
    this.advance(rawDt);
    this._usual += (this.time.realDt - this._usual) * 0.2;
    if (this.loading && this.loading()) {
      if (this._still++ % LOADING.draw === 0) this.draw();        // nothing moves: the last picture stays
      this.scheduler.run(Math.max(this.budget(), LOADING.jobs));
    } else {
      this._still = 0;
      this.draw();
      this.scheduler.run(jobBudget(this.budget(), this._usual, this.scheduler.nearest));
    }
    this._wake();
  }

  /** Steps 1 to 6 of the frame order, without rendering. */
  advance(rawDt) {
    const t = this.time;
    t.frame++;
    t.realDt = Number.isFinite(rawDt) ? Math.min(Math.max(rawDt, 0), 0.1) : 0;
    t.realNow += t.realDt;
    this.gfx.beginFrame();
    this.input.poll(t.realDt);
    this.stream.update();
    const running = !t.paused;                    // a pause that starts later takes effect next frame
    t.dt = running ? Math.min(t.realDt * t.scale, MAX_FIXED_STEPS * FIXED_STEP) : 0;
    if (running) this._simulate();
    this.systems.call('frame', t.realDt);
    this.gfx.syncCamera();
    this.systems.call('preRender', t.dt);
    this.gfx.refresh();
  }

  /** `time.dt` seconds of the game: fixed steps, `update`, `lateUpdate`. */
  _simulate() {
    const t = this.time;
    const h = FIXED_STEP;
    t.now += t.dt;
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
    if (this._acc >= h) this._acc %= h;
    if (this._acc < 0) this._acc = 0;
    t.alpha = Math.min(this._acc / h, 1);
    this.systems.call('update', t.dt);
    this.systems.call('lateUpdate', t.dt);
    if (this.afterLateUpdate) this.afterLateUpdate();
  }

  /**
   * Behind the title, while the game is paused: let it run for so many frames of two steps, and draw each. The first run of all that
   * code, the first uploads and shaders take up to a second a frame on a phone; so nobody sees them. Ends as soon as somebody plays.
   * @param {number} frames @param {() => boolean} behind is it still hidden? @param {() => void} draw
   */
  async warm(frames, behind, draw) {
    const t = this.time;
    for (let i = 0; i < frames; i++) {
      await this.nextFrame();
      if (!behind() || !t.paused) return;
      t.paused = false;
      t.dt = MAX_FIXED_STEPS * FIXED_STEP;
      try {
        this._simulate();
        draw();
      } finally {
        t.paused = true;
        t.dt = 0;
      }
    }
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
