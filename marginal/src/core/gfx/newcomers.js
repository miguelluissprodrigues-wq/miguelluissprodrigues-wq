/**
 * Things that come into the scene while the game runs, with a material nobody has drawn yet: its program is made before they are seen, in
 * the driver's own time, and they appear when it is ready, a few hundredths of a second later. Else the first frame that shows them
 * would stand still until the driver has finished.
 */
import { castersOf } from './casters.js';

/** Has the material a program for this kind of object? */
const fits = (p, o) => p.currentProgram !== undefined && p.batching === (o.isBatchedMesh === true) && p.instancing === (o.isInstancedMesh === true) && p.skinning === (o.isSkinnedMesh === true)
  && (!o.isInstancedMesh || p.instancingColor === (o.instanceColor !== null));

export class Newcomers {
  /** @param {import('./index.js').Gfx} gfx */
  constructor(gfx) {
    this.gfx = gfx;
    /** Things that were held back, for tests and the report. */
    this.count = 0;
    this._seen = new WeakSet();                        // objects with the listener
    this._waiting = new Map();                         // object → its layers
    this._added = ({ child }) => this._look(child);
  }

  /** From now on. Everything that is in the scene already has been drawn (`Gfx.compile`). */
  watch() {
    this.gfx.scene.traverse((o) => this._listen(o));
  }

  _listen(o) {
    if (this._seen.has(o)) return;
    this._seen.add(o);
    o.addEventListener('childadded', this._added);
  }

  _look(child) {
    const { properties } = this.gfx.renderer;
    let fresh = null;
    child.traverse((o) => {
      this._listen(o);
      if (!o.material || !o.geometry?.attributes?.position || this._waiting.has(o)) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (m && !fits(properties.get(m), o)) {
          (fresh ||= []).push(o);
          return;
        }
      }
    });
    if (fresh && this._inScene(child)) this._hold(fresh);
  }

  _inScene(o) {
    while (o.parent) o = o.parent;
    return o === this.gfx.scene;
  }

  _hold(list) {
    const { renderer, scene, camera, sceneRT, lights, ctx } = this.gfx;
    const before = renderer.getRenderTarget();
    const programs = renderer.info.programs.length;
    const own = { traverse: (fn) => list.forEach(fn), traverseVisible() {} };
    let ready;
    try {
      renderer.setRenderTarget(sceneRT);
      ready = [renderer.compileAsync(own, camera, scene)];
      if (lights.sun.castShadow && lights.sun.shadow.map) {
        renderer.setRenderTarget(lights.sun.shadow.map);
        ready.push(renderer.compileAsync(castersOf(own), camera, scene));
      }
    } finally {
      renderer.setRenderTarget(before);
    }
    if (renderer.info.programs.length === programs) return;      // a new material, but no new program
    this.count += list.length;
    for (const o of list) {
      this._waiting.set(o, o.layers.mask);
      o.layers.mask = 0;
    }
    const show = () => {
      for (const o of list) {
        if (o.layers.mask === 0) o.layers.mask = this._waiting.get(o);
        this._waiting.delete(o);
      }
    };
    Promise.all(ready).then(show, (error) => {
      show();
      ctx.debug.error('core', error, 'compile');
    });
  }
}
