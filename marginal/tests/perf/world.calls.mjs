/**
 * What is drawn in a frame, by object and pass, and what each costs in script: at some places of the real map, standing still and moving.
 *   node tests/perf/world.calls.mjs [--tier high] [--places town,avenue,a5] [--list]
 * Counts are exact; milliseconds are the mean over 30 frames without drawing (`__sp.draw` false) and depend on the machine.
 * `PERF_ROOT`: measure a copy of the project.
 */
import { probe } from './stream.probe.mjs';

const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i < 0 ? fallback : process.argv[i + 1]; };
const root = 'file://' + (process.env.PERF_ROOT || new URL('../../', import.meta.url).pathname).replace(/\/?$/, '/');
const { launch } = await import(new URL('tests/e2e/lib/browser.mjs', root).href);
const tier = arg('tier', 'high');
const PLACES = { town: [-13, 188, -0.63], avenue: [1866, -330, 1.2], a5: [-1700, -2465, 1.26], station: [2560, -185, 1.4] };
const places = arg('places', 'town,avenue,a5').split(',');
const session = await launch({ task: 'perf.calls', page: 'index', world: 'data', quality: tier, test: true, viewport: { width: 430, height: 240 }, init: `(${probe})()` });
try {
  const { page, game } = session;
  await page.focus('#card-menu li:first-child button');
  await page.keyboard.press('Enter');
  await game.step(5);
  await game.settle();
  for (const name of places) {
    await game.teleport(...PLACES[name]);
    await game.step(5);
    await game.settle();
    const r = await game.eval(async () => {
      const g = window.__game; const { ctx } = g; const { renderer } = ctx; const sp = window.__sp;
      sp.draw = false;
      const now = () => performance.now();
      const calls = {};
      const direct = renderer.renderBufferDirect;
      let on = true;
      const names = {};                                // what is sent while an object is drawn: `tex name`, `buf name`
      let now_ = null;
      const note = (what) => { const k = what + ' ' + (now_ ? now_.name || now_.parent?.name || now_.type : 'between draws'); names[k] = (names[k] || 0) + 1; };
      renderer.renderBufferDirect = function direct_(camera, scene, geometry, material, object, group) {
        const t = now();
        now_ = object;
        direct.call(this, camera, scene, geometry, material, object, group);
        now_ = null;
        if (!on) return;
        const pass = material.isMeshDepthMaterial || material.userData.shadow || camera.isShadowCamera || /shadow/i.test(renderer.getRenderTarget()?.texture?.name || '') ? 'shadow' : object.type === 'Mesh' && camera.isOrthographicCamera ? 'post' : 'main';
        const o = calls[pass + ' ' + (object.name || object.parent?.name || material.name || '?')] ||= [0, 0];
        o[0]++; o[1] += now() - t;
      };
      const hooks = {};
      for (const id of ['terrain', 'buildings', 'streets', 'flora', 'ocean', 'landmarks', 'environment']) {
        const s = ctx.systems[id]; if (!s?.preRender) continue;
        const f = s.preRender;
        s.preRender = function timed(...a) { const t = now(); f.apply(this, a); hooks[id] = (hooks[id] || 0) + now() - t; };
        s.__own = f;
      }
      const P = WebGL2RenderingContext.prototype;
      const up = {};
      const real = P.bufferSubData;
      P.bufferSubData = function sub(...a) { note('buf'); up.n = (up.n || 0) + 1; up.bytes = (up.bytes || 0) + (a[4] ? a[4] * a[2].BYTES_PER_ELEMENT : a[2]?.byteLength || 0); return real.apply(this, a); };
      const tex = P.texSubImage2D;
      P.texSubImage2D = function sub2(...a) { note('tex'); up.tex = (up.tex || 0) + 1; return tex.apply(this, a); };
      const N = 30;
      /** Times every buffer in the scene has been written so far, by object. */
      const versions = () => {
        const out = {};
        ctx.scene.traverse((o) => {
          const list = o.geometry ? [...Object.values(o.geometry.attributes), o.geometry.index, o.instanceMatrix] : [];
          for (const a of list) if (a) out[o.name || o.parent?.name || '?'] = (out[o.name || o.parent?.name || '?'] || 0) + (a.data ? a.data.version : a.version);
        });
        return out;
      };
      /** Objects of each system that three walks for their matrices in a frame, and those whose own matrix it works out: of all in the scene. */
      const walked = () => {
        let proto = Object.getPrototypeOf(ctx.scene);
        while (!Object.hasOwn(proto, 'updateMatrixWorld') || Object.getPrototypeOf(proto).updateMatrixWorld) proto = Object.getPrototypeOf(proto);
        const { updateMatrixWorld, updateMatrix } = proto;
        const list = {};
        const systemOf = (o) => { let p = o; while (p.parent && p.parent !== ctx.scene) p = p.parent; return p.name || p.type; };
        const of = (o) => list[systemOf(o)] ||= [0, 0, 0];
        proto.updateMatrixWorld = function walk(...a) { of(this)[1]++; return updateMatrixWorld.apply(this, a); };
        proto.updateMatrix = function own(...a) { if (this.parent) of(this)[2]++; return updateMatrix.apply(this, a); };
        g.step(1); g.render();
        proto.updateMatrixWorld = updateMatrixWorld; proto.updateMatrix = updateMatrix;
        ctx.scene.traverse((o) => { of(o)[0]++; });
        return list;
      };
      const out = {};
      const objects = walked();
      for (const mode of ['still', 'turning']) {
        for (const k in hooks) hooks[k] = 0;
        for (const k in calls) delete calls[k];
        for (const k in up) up[k] = 0;
        on = false;                                   // what streaming and the change of place left over does not count
        for (let i = 0; i < 12; i++) { g.step(1); g.render(); }
        on = true;
        for (const k in hooks) hooks[k] = 0;
        for (const k in up) up[k] = 0;
        for (const k in names) delete names[k];
        const before = versions();
        const t0 = now();
        for (let i = 0; i < N; i++) { if (mode === 'turning') g.cmd['player.look']?.(-0.6 + 0.02 * i); g.step(1); g.render(); }
        const all = (now() - t0) / N;
        const after = versions();
        const sent = Object.entries(after).map(([k, v]) => [k, (v - (before[k] || 0)) / N]).filter(([, v]) => v > 0.05).sort((a, b) => b[1] - a[1]);
        out[mode] = { ms: all, sent, hooks: Object.fromEntries(Object.entries(hooks).map(([k, v]) => [k, v / N])), up: { ...up }, names: { ...names }, calls: Object.fromEntries(Object.entries(calls).map(([k, [n, ms]]) => [k, [n / N, ms / N]])) };
      }
      on = false;
      renderer.renderBufferDirect = direct;
      P.bufferSubData = real; P.texSubImage2D = tex;
      for (const id in ctx.systems) if (ctx.systems[id].__own) { ctx.systems[id].preRender = ctx.systems[id].__own; delete ctx.systems[id].__own; }
      sp.draw = true;
      return { out, N, objects };
    });
    const all = Object.values(r.objects).reduce((a, b) => a.map((v, i) => v + b[i]), [0, 0, 0]);
    console.log(`\n${name}, ${tier}: ${all[0]} objects in the scene, ${all[1]} walked for their matrices, ${all[2]} matrices worked out a frame`);
    console.log('  ' + Object.entries(r.objects).sort((a, b) => b[1][1] - a[1][1]).map(([k, v]) => `${k} ${v.join('/')}`).join(', '));
    for (const [mode, o] of Object.entries(r.out)) {
      const sum = { main: [0, 0], shadow: [0, 0], post: [0, 0] };
      const by = {};
      for (const [k, [n, ms]] of Object.entries(o.calls)) {
        const [pass, id] = k.split(' ');
        sum[pass][0] += n; sum[pass][1] += ms;
        const s = by[pass + ' ' + id.split('.')[0]] ||= [0, 0]; s[0] += n; s[1] += ms;
      }
      console.log(`\n${name} ${mode}, ${tier}: frame ${o.ms.toFixed(2)} ms; ${Object.entries(sum).map(([p, [n, ms]]) => `${p} ${n.toFixed(1)} calls ${ms.toFixed(2)} ms`).join(', ')}; a frame: ${(o.up.n / r.N).toFixed(1)} bufferSubData, ${(o.up.bytes / r.N / 1024).toFixed(0)} kB, ${((o.up.tex || 0) / r.N).toFixed(1)} texSubImage2D`);
      console.log('  preRender ' + Object.entries(o.hooks).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(', '));
      console.log('  ' + Object.entries(by).sort((a, b) => b[1][0] - a[1][0]).map(([k, [n, ms]]) => `${k} ${n.toFixed(1)} (${ms.toFixed(2)})`).join(', '));
      console.log('  buffers sent a frame: ' + o.sent.slice(0, 40).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(', '));
      console.log('  sent while drawing: ' + Object.entries(o.names).sort((a, b) => b[1] - a[1]).slice(0, 30).map(([k, v]) => `${k} ${(v / r.N).toFixed(1)}`).join(', '));
      if (process.argv.includes('--list') && mode === 'still') console.log(Object.entries(o.calls).sort().map(([k, [n, ms]]) => `    ${k} ${n.toFixed(2)} ${ms.toFixed(3)}`).join('\n'));
    }
  }
} finally {
  await session.abort();
}
