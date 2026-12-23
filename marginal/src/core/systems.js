/**
 * Imports, initialises, drives and disposes systems (DESIGN 4.2), with error isolation:
 * a failing hook is recorded, and disabled together with its system after three
 * consecutive failures.
 */
import { STREAM_BUDGET } from './config.js';

const HOOKS = ['fixedUpdate', 'postPhysics', 'update', 'lateUpdate', 'frame', 'preRender'];
const MAX_FAILURES = 3;
const now = () => performance.now();

/**
 * Filled by the entry of the published bundle only (tools/publish): `systems` maps a registry
 * path to a function that imports that system. Null when the game runs from its own modules.
 * @type {{ systems: Record<string, () => Promise<object>>|null }}
 */
export const bundled = { systems: null };

/** Smooth the time an entry took in this frame. */
function closeFrame(e) {
  e.ms = e.ms ? e.ms * 0.9 + e.cost * 0.1 : e.cost;
  e.cost = 0;
}

export class SystemHost {
  /**
   * @param {object} ctx
   * @param {{ id: string, path: string }[]} registry in init order
   * @param {(path: string) => Promise<object>} importer
   */
  constructor(ctx, registry, importer) {
    this.ctx = ctx;
    this.registry = registry;
    this.importer = importer;
    this.modules = [];                 // { id, create } in registry order
    this.entries = [];                 // { id, system, disabled, fails, ms, cost }
    this.internal = [];                // core modules, driven after the systems; same fields and `recreate`
    this._lists = Object.fromEntries(HOOKS.map((h) => [h, []]));
    this._physics = null;
  }

  /** Import the given ids in parallel. Failures are recorded, never thrown. */
  async load(ids, onProgress = () => {}) {
    const known = new Map(this.registry.map((r) => [r.id, r.path]));
    for (const id of ids) {
      if (!known.has(id)) this.ctx.debug.error(id, new Error('unknown system id: ' + id), 'import');
    }
    const wanted = this.registry.filter((r) => ids.includes(r.id));
    let done = 0;
    const loaded = await Promise.all(wanted.map(async ({ id, path }) => {
      try {
        const packed = bundled.systems && bundled.systems[path];
        const module = await (packed ? packed() : this.importer(path));
        if (typeof module.default !== 'function') throw new Error(path + ' has no default export create(ctx)');
        return { id, create: module.default };
      } catch (error) {
        this.ctx.debug.error(id, error, 'import');
        return null;
      } finally {
        onProgress(++done / wanted.length);
      }
    }));
    this.modules = loaded.filter(Boolean);
  }

  /**
   * Create and `init()` every loaded system, one after another. Each gets a `ctx` of its own
   * that differs in `events` only: subscriptions are recorded as that system's. Scheduler
   * jobs run meanwhile, so an `init` may await them.
   */
  async init(onProgress = () => {}) {
    const { ctx } = this;
    for (const { id, system, recreate } of this.internal) {
      if (!recreate) continue;
      try {
        system.init();
      } catch (error) {
        ctx.debug.error(id, error, 'init');
      }
    }
    let done = 0;
    for (const { id, create } of this.modules) {
      let system = null;
      try {
        system = create(Object.create(ctx, { events: { value: ctx.events.forOwner(id), enumerable: true } }));
        if (!system || system.id !== id) throw new Error(`create() of ${id} returned id ${system && system.id}`);
        if (system.init) await this._withJobs(system.init());
        ctx.systems[id] = system;
        this.entries.push({ id, system, disabled: false, fails: {}, ms: 0, cost: 0 });
      } catch (error) {
        ctx.debug.error(id, error, 'init');
        try {
          if (system && system.dispose) system.dispose();
        } catch (e) {
          ctx.debug.error(id, e, 'dispose');
        }
        ctx.events.removeOwner(id);
      }
      onProgress(++done / this.modules.length);
    }
    this._rebuild();
  }

  /**
   * Drive a core module with the same hooks and error isolation, after all systems.
   * `recreate`: `init()` calls its (synchronous) `init` and `dispose()` its `dispose`, for
   * modules that depend on the quality tier; otherwise its owner looks after both.
   */
  addInternal(id, system, { recreate = false } = {}) {
    this.internal.push({ id, system, recreate, disabled: false, fails: {}, ms: 0, cost: 0 });
    this._rebuild();
  }

  /** `dispose()` every system in reverse order and forget them. */
  dispose() {
    const { ctx } = this;
    for (const { id, system } of this.entries.reverse()) {
      try {
        if (system.dispose) system.dispose();
      } catch (error) {
        ctx.debug.error(id, error, 'dispose');
      }
      ctx.events.removeOwner(id);
      const left = ctx.scene && ctx.scene.getObjectByName(id);
      if (left && left.parent === ctx.scene) ctx.scene.remove(left);
      delete ctx.systems[id];
    }
    this.entries = [];
    for (const { id, system, recreate } of this.internal) {
      if (!recreate) continue;
      try {
        system.dispose();
      } catch (error) {
        ctx.debug.error(id, error, 'dispose');
      }
    }
    this._rebuild();
  }

  /** Call one hook of every enabled system, in order. */
  call(hook, arg) {
    const list = this._lists[hook];
    for (let i = 0; i < list.length; i++) this._run(list[i], hook, list[i].system[hook], arg);
    if (hook === 'preRender') this._closeFrame();
  }

  /** `ctx.systems.physics?.step()`. */
  step() {
    const e = this._physics;
    if (e && !e.disabled) this._run(e, 'step', e.system.step, undefined);
  }

  /** Smoothed milliseconds per frame by id. */
  timings() {
    const out = {};
    for (const e of [...this.entries, ...this.internal]) out[e.id] = Math.round(e.ms * 1000) / 1000;
    return out;
  }

  _run(entry, hook, fn, arg) {
    if (entry.disabled) return;
    const t0 = now();
    try {
      fn.call(entry.system, arg);
      if (entry.fails[hook]) entry.fails[hook] = 0;
    } catch (error) {
      const n = (entry.fails[hook] || 0) + 1;
      entry.fails[hook] = n;
      this.ctx.debug.error(entry.id, error, hook);
      if (n >= MAX_FAILURES) {
        entry.disabled = true;
        this.ctx.debug.error(entry.id, new Error(`disabled after ${n} consecutive failures of ${hook}`), 'disabled');
      }
    }
    entry.cost += now() - t0;
  }

  /** Await an `init`. At boot no frame loop runs yet that would run its jobs. */
  _withJobs(result) {
    if (!result || typeof result.then !== 'function') return result;
    const { scheduler } = this.ctx;
    return scheduler ? scheduler.drain(result, scheduler.manual ? undefined : STREAM_BUDGET.loading) : result;
  }

  _closeFrame() {
    for (let i = 0; i < this.entries.length; i++) closeFrame(this.entries[i]);
    for (let i = 0; i < this.internal.length; i++) closeFrame(this.internal[i]);
  }

  _rebuild() {
    const all = [...this.entries, ...this.internal];
    for (const hook of HOOKS) this._lists[hook] = all.filter((e) => typeof e.system[hook] === 'function');
    const physics = this.entries.find((e) => e.id === 'physics');
    this._physics = physics && typeof physics.system.step === 'function' ? physics : null;
  }
}
