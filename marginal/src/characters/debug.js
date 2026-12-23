/**
 * Debug commands of the characters: `characters.*` in `__game.cmd`; see `docs/systems/characters.md`.
 */
import { BufferAttribute, BufferGeometry, LineBasicMaterial, LineSegments } from 'three';
import { CAST } from '../content/characters.js';
import { BONE_COUNT, PARENT } from './skeleton.js';

export function registerDebug(ctx, system, { tints }) {
  const mine = []; const walkers = [];
  let lines = null;
  const ground = (x, z) => ctx.systems.physics?.groundAt?.(x, z) ?? ctx.world?.heightAt?.(x, z) ?? 0;
  const put = (c, x, z, heading) => { c.object3D.position.set(x, ground(x, z), z); c.object3D.rotation.y = -heading; };

  /**
   * People in a row or a block. `who`: preset names, or a context of `POPULATION`, or 'cast'.
   * @returns {number} how many stand there now
   */
  function lineup({ who = 'street', n = 24, x = 0, z = 0, heading = 0, gap = 0.9, perRow = 12, depth = 1.6, seed = 0, clip = null, outfit = null, turn = 0 } = {}) {
    const names = who === 'cast' ? Object.keys(CAST) : Array.isArray(who) ? who : null;
    const count = names && who === 'cast' ? names.length : n;
    const cs = Math.cos(heading); const sn = Math.sin(heading);
    for (let i = 0; i < count; i++) {
      const s = seed + i;
      const preset = names ? names[i % names.length] : system.presets.includes(who) ? who : system.pickPreset(who, ctx.rng.value('characters.lineup', s));
      const c = system.create({ seed: s, preset, outfit });
      const rowSize = Math.min(perRow, count - Math.floor(i / perRow) * perRow);
      const a = (i % perRow - (rowSize - 1) / 2) * gap; const b = Math.floor(i / perRow) * depth;
      put(c, x + a * cs - b * sn, z + a * sn + b * cs, heading + turn);
      if (clip) c.play(clip);
      mine.push(c);
    }
    return mine.length;
  }

  /** One person per clip, each held at `at` (a share of the clip). */
  function sheet({ clips = system.clips, at = 0.5, preset = 'tico', x = 0, z = 0, heading = 0, gap = 1.3, perRow = 9, depth = 3, seed = 0, turn = 0, opts = {} } = {}) {
    const cs = Math.cos(heading); const sn = Math.sin(heading);
    clips.forEach((name, i) => {
      const c = system.create({ seed, preset }); const n = Math.min(perRow, clips.length - Math.floor(i / perRow) * perRow);
      const a = (i % perRow - (n - 1) / 2) * gap; const b = Math.floor(i / perRow) * depth;
      put(c, x + a * cs - b * sn, z + a * sn + b * cs, heading + turn);
      const time = (Array.isArray(at) ? at[i] : at) * system.clipInfo(name).duration;
      if (system.clipInfo(name).origin === 'hip') c.object3D.position.y += { sit: 0.33, drive: 0.33, lieTowel: 0 }[name] ?? 0.9;
      c.play(name, { fade: 0, speed: 0, time, ...opts });
      mine.push(c);
    });
    return mine.length;
  }

  /** People walking in circles, spread over rings of the given radii round (x, z). */
  function crowd({ n = 80, x = 0, z = 0, radii = [10, 35, 90], speed = 1.4, who = 'street', arc = Math.PI * 2, from = 0 } = {}) {
    for (let i = 0; i < n; i++) {
      const r = radii[i % radii.length]; const u = ctx.rng.value('characters.crowd', i);
      const c = system.create({ seed: 1000 + i, preset: system.pickPreset(who, u) });
      const w = { c, x, z, r: r * (0.85 + 0.3 * ctx.rng.value('characters.ring', i)), a: from + arc * i / n, v: speed * (0.85 + 0.3 * u), arc, from };
      walkers.push(w); mine.push(c);
      step(w, 0);
    }
    return walkers.length;
  }
  function step(w, dt) {
    w.a += w.v / w.r * dt;
    if (w.arc < 6.28 && w.a > w.from + w.arc) w.a -= w.arc;
    put(w.c, w.x + Math.cos(w.a) * w.r, w.z + Math.sin(w.a) * w.r, w.a + Math.PI);
    w.c.setLocomotion(w.v, w.v / w.r);
  }

  function skeleton(on = !lines) {
    if (on && !lines) { lines = new LineSegments(new BufferGeometry(), new LineBasicMaterial({ color: 0xFFE040, depthTest: false })); lines.frustumCulled = false; lines.renderOrder = 99; system.root.add(lines); }
    if (!on && lines) { system.root.remove(lines); lines.geometry.dispose(); lines.material.dispose(); lines = null; }
    return !!lines;
  }

  const reg = (name, fn) => ctx.debug.register('characters.' + name, fn);
  reg('lineup', lineup);
  reg('cast', (o = {}) => lineup({ who: 'cast', ...o }));
  reg('sheet', sheet);
  reg('crowd', crowd);
  reg('clip', (name, opts) => { for (const c of system.list) c.play(name, opts); return system.list.length; });
  reg('pose', (name) => { for (const c of system.list) c.setPose(name); return system.list.length; });
  reg('move', (speed, turn = 0) => { for (const c of system.list) c.setLocomotion(speed, turn); return system.list.length; });
  reg('skeleton', skeleton);
  reg('lod', (on = tints.near.value.g === 0) => { tints.near.value.setRGB(0, on ? 0.6 : 0, 0); tints.mid.value.setRGB(on ? 0.7 : 0, on ? 0.5 : 0, 0); tints.far.value.setRGB(on ? 0.8 : 0, 0, 0); return on; });
  reg('count', () => system.count());
  reg('clear', () => { walkers.length = 0; for (const c of mine) c.dispose(); mine.length = 0; });

  return {
    update(dt) { if (dt > 0) for (const w of walkers) step(w, dt); },
    preRender() {
      if (!lines) return;
      const pts = [];
      for (const c of system.list) {
        if (c.distance > 40) continue;
        const { P } = c.anim; const e = c.object3D.matrixWorld.elements;
        const w = (i) => { const x = P[i * 3]; const y = P[i * 3 + 1]; const z = P[i * 3 + 2]; pts.push(e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]); };
        for (let i = 1; i < BONE_COUNT; i++) if (PARENT[i] >= 0) { w(PARENT[i]); w(i); }
      }
      lines.geometry.dispose(); lines.geometry = new BufferGeometry(); lines.geometry.setAttribute('position', new BufferAttribute(new Float32Array(pts), 3));
    },
    dispose() { skeleton(false); mine.length = 0; walkers.length = 0; },
  };
}
