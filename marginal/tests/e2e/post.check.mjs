/** What each pass does and does not do, measured on the pixels; size and tier changes; both depth conventions. */
import assert from 'node:assert/strict';
import { run } from './lib/browser.mjs';

/** A plain scene 50 m up: a grey floor, a box on it, a mid-grey card facing the camera, sky, two lamps (off). */
async function stage() {
  const T = await import('three');
  const { ctx, view, settle, step } = window.__game;
  const { gfx, scene } = ctx;
  view({ x: 0, y: 53, z: 0, yaw: 0, pitch: -0.1 });
  await settle();
  step(1);
  const group = new T.Group();
  const add = (geometry, material, x, y, z) => {
    const m = new T.Mesh(geometry, material);
    m.position.set(x, y, z);
    group.add(m);
    return m;
  };
  add(new T.BoxGeometry(600, 1, 600), gfx.litMaterial({ color: 0xb0b0b0, roughness: 1 }), 0, 49.5, 0);
  add(new T.BoxGeometry(3, 2, 2), gfx.litMaterial({ color: 0xb0b0b0, roughness: 1 }), 0, 51, -9);
  const grey = new T.Color(0.18, 0.18, 0.18);
  add(new T.PlaneGeometry(1.2, 1.2).rotateX(-0.5), gfx.litMaterial({ color: grey, roughness: 1 }), -2.4, 52.8, -6);
  const lampMaterial = new T.MeshBasicMaterial({ color: new T.Color(0, 0, 0) });
  add(new T.SphereGeometry(0.15), lampMaterial, 2.5, 53.5, -8);
  scene.add(group);
  /** Draw and read the canvas in the same task. */
  window.__pixels = () => {
    window.__game.render();
    const gl = ctx.renderer.getContext();
    const w = gl.drawingBufferWidth;
    const h = gl.drawingBufferHeight;
    const data = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, data);
    return { w, h, data };
  };
  /** Pixel rectangle around a world point: mean rgb. */
  window.__mean = (img, p, half = 3) => {
    const v = new T.Vector3(...p).project(ctx.camera);
    const cx = Math.round((v.x * 0.5 + 0.5) * img.w);
    const cy = Math.round((v.y * 0.5 + 0.5) * img.h);
    const sum = [0, 0, 0];
    let n = 0;
    for (let y = cy - half; y <= cy + half; y++) for (let x = cx - half; x <= cx + half; x++, n++) {
      for (let k = 0; k < 3; k++) sum[k] += img.data[(y * img.w + x) * 4 + k];
    }
    return sum.map((s) => s / n);
  };
  /** Largest and share of differing pixels between two pictures, over rows y0…y1 (0 = bottom). */
  window.__diff = (a, b, y0 = 0, y1 = 1) => {
    let max = 0;
    let changed = 0;
    let darker = 0;
    const from = Math.floor(a.h * y0) * a.w * 4;
    const to = Math.floor(a.h * y1) * a.w * 4;
    for (let i = from; i < to; i += 4) {
      const d = Math.max(Math.abs(a.data[i] - b.data[i]), Math.abs(a.data[i + 1] - b.data[i + 1]), Math.abs(a.data[i + 2] - b.data[i + 2]));
      if (d > max) max = d;
      if (d > 2) changed++;
      if (b.data[i + 1] < a.data[i + 1] - 2) darker++;
    }
    const n = (to - from) / 4;
    return { max, changed: changed / n, darker: darker / n };
  };
  window.__lamp = (v, g = 0.8, b = 0.5) => lampMaterial.color.setRGB(v, v * g, v * b);
}

async function occlusion(game) {
  return game.eval(() => {
    const { cmd } = window.__game;
    const on = window.__pixels();
    cmd['post.toggle']('ao', false);
    const off = window.__pixels();
    cmd['post.toggle']('ao', true);
    const ratio = (p) => window.__mean(on, p, 1)[1] / window.__mean(off, p, 1)[1];
    return {
      sky: window.__diff(off, on, 0.75, 1), contact: ratio([0.4, 50, -7.85]), boxFoot: ratio([0.4, 50.1, -8]),
      open: ratio([4, 50, -12]), far: ratio([-40, 50, -150]), boxTop: ratio([0.4, 51.6, -8]),
    };
  });
}

function checkOcclusion(r, where) {
  console.log(where, JSON.stringify(r));
  assert.equal(r.sky.max, 0, where + ': the sky has no occlusion');
  assert.ok(r.contact < 0.9 && r.contact > 0.4, where + ': the floor is darker in front of the box');
  assert.ok(r.boxFoot < 0.95, where + ': the box is darker at its foot');
  for (const k of ['open', 'far', 'boxTop']) assert.ok(Math.abs(r[k] - 1) < 0.02, `${where}: ${k} is left alone`);
}

const EXPECTED = ['post.ao', 'post.bloom'];
/** Draws of the chain by tier. */
const DRAWS = { medium: 5, high: 7, ultra: 7 };

await run({ task: 'post.check', sys: 'physics,debugworld,post', quality: 'medium' }, async ({ game, page }) => {
  await game.eval(stage);
  checkOcclusion(await occlusion(game), 'reversed depth');

  // Steady in motion: a quarter of a pixel of camera turn must not make the occlusion crawl.
  const steady = await game.eval(() => {
    const { ctx, cmd } = window.__game;
    cmd['post.show']('ao');
    const a = window.__pixels();
    ctx.camera.rotation.y += 0.25 * 2 * Math.tan(ctx.camera.fov * Math.PI / 360) / ctx.gfx.height;
    ctx.camera.updateMatrixWorld();
    ctx.gfx.render();
    const gl = ctx.renderer.getContext();
    const b = { ...a, data: new Uint8Array(a.data.length) };
    gl.readPixels(0, 0, b.w, b.h, gl.RGBA, gl.UNSIGNED_BYTE, b.data);
    cmd['post.show']();
    return window.__diff(a, b);
  });
  console.log('steady', JSON.stringify(steady));
  assert.ok(steady.changed < 0.01, 'the occlusion crawls');

  // Leaves: the camera pans by whole pixels across a crown of cut-out cards. The occlusion may shade it,
  // but must not add flicker to what the leaves do by themselves. The trunk still grounds the tree.
  for (const tier of ['medium', 'high']) {
    await game.setQuality(tier);
    const crown = await game.eval(async () => {
      const T = await import('three');
      const { ctx, cmd } = window.__game;
      const { camera, gfx, scene } = ctx;
      const tree = new T.Group();
      let seed = 7;
      const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      const n = 32;
      const cut = new Uint8Array(n * n * 4).fill(255);
      for (let i = 0; i < n * n; i++) cut[i * 4 + 3] = random() < 0.5 ? 255 : 0;
      const map = new T.DataTexture(cut, n, n);
      map.needsUpdate = true;
      const leaves = new T.InstancedMesh(new T.PlaneGeometry(0.8, 0.8),
        gfx.litMaterial({ color: 0x8a9a70, roughness: 1, map, alphaTest: 0.5, side: T.DoubleSide }), 260);
      const o = new T.Object3D();
      for (let i = 0; i < leaves.count; i++) {
        o.position.setFromSphericalCoords(1.7 * Math.cbrt(random()), Math.acos(2 * random() - 1), random() * 2 * Math.PI);
        o.rotation.set(random() * 6, random() * 6, random() * 6);
        o.updateMatrix();
        leaves.setMatrixAt(i, o.matrix);
      }
      leaves.position.set(0, 53.2, -14);
      const trunk = new T.Mesh(new T.CylinderGeometry(0.2, 0.25, 2.4), gfx.litMaterial({ color: 0xb0b0b0, roughness: 1 }));
      trunk.position.set(-3.4, 51.2, -12);
      tree.add(leaves, trunk);
      scene.add(tree);
      window.__game.view({ x: 0, y: 53, z: 0, yaw: 0, pitch: 0 });
      const step = 2 * Math.tan(camera.fov * Math.PI / 360) / gfx.height;
      const pan = () => {
        const shots = [];
        for (let k = 0; k < 5; k++) {
          camera.rotation.y = -k * step;
          camera.updateMatrixWorld();
          gfx.render();
          const gl = ctx.renderer.getContext();
          const img = { w: gl.drawingBufferWidth, h: gl.drawingBufferHeight };
          img.data = new Uint8Array(img.w * img.h * 4);
          gl.readPixels(0, 0, img.w, img.h, gl.RGBA, gl.UNSIGNED_BYTE, img.data);
          shots.push(img);
        }
        const { w, h } = shots[0];
        let [sum, jumps, level, count] = [0, 0, 0, 0];
        const half = Math.round(0.08 / step);
        for (let k = 1; k < 5; k++) for (let y = h / 2 - half; y < h / 2 + half; y++) for (let x = w / 2 - half; x < w / 2 + half; x++, count++) {
          const a = shots[k - 1].data[(y * w + x) * 4 + 1];
          const d = Math.abs(a - shots[k].data[(y * w + x - 1) * 4 + 1]);
          sum += d;
          jumps += d > 12;
          level += a;
        }
        const foot = window.__mean(shots[0], [-3.4, 50, -11.6], 1)[1];
        return { change: sum / count, jumps: jumps / count, level: level / count, foot };
      };
      const on = pan();
      cmd['post.toggle']('ao', false);
      const off = pan();
      cmd['post.toggle']('ao', true);
      scene.remove(tree);
      leaves.dispose();
      for (const m of [leaves, trunk]) {
        m.geometry.dispose();
        m.material.dispose();
      }
      map.dispose();
      window.__game.view({ x: 0, y: 53, z: 0, yaw: 0, pitch: -0.1 });
      return { on, off };
    });
    console.log('crown', tier, JSON.stringify(crown));
    assert.ok(crown.on.jumps < crown.off.jumps * 1.15 + 0.005, 'the occlusion flickers in foliage');
    assert.ok(crown.on.change < crown.off.change + 2, 'the occlusion flickers in foliage');
    assert.ok(crown.on.level > crown.off.level * 0.8 && crown.on.level < crown.off.level * 0.99, 'the crown has a light, even shade');
    assert.ok(crown.on.foot < crown.off.foot * 0.93, 'the trunk stands on the ground');
  }
  await game.setQuality('medium');

  // Brightness: tone mapping happens once, a mid-grey surface is the same with and without the system.
  const card = await game.eval(() => {
    const { cmd } = window.__game;
    const p = [-2.4, 52.8, -6];
    const on = window.__mean(window.__pixels(), p);
    cmd['post.toggle']('all', false);
    const core = window.__mean(window.__pixels(), p);
    cmd['post.toggle']('all', true);
    return { on, core };
  });
  console.log('grey card', JSON.stringify(card));
  for (let k = 0; k < 3; k++) assert.ok(Math.abs(card.on[k] - card.core[k]) <= 2.5, 'mid grey moved');

  // Glow: nothing by day without a source; a ring around a lamp; one extreme pixel does not fill the screen.
  const glow = await game.eval(() => {
    const { ctx, cmd } = window.__game;
    const pair = () => {
      const on = window.__pixels();
      cmd['post.toggle']('bloom', false);
      const off = window.__pixels();
      cmd['post.toggle']('bloom', true);
      return { ...window.__diff(off, on), beside: window.__mean(on, [2.95, 53.5, -8])[0] - window.__mean(off, [2.95, 53.5, -8])[0],
        away: window.__mean(on, [-4, 53.5, -8])[0] - window.__mean(off, [-4, 53.5, -8])[0] };
    };
    const day = pair();
    window.__lamp(8);
    ctx.env.night = 1;
    const night = pair();
    window.__lamp(60000);
    const extreme = pair();
    // Past the limit of half floats too, with and without what may come between.
    const middle = () => window.__mean(window.__pixels(), [2.5, 53.5, -8], 1);
    const lamp = [];
    for (const v of [5, 60000, 1e6]) {
      window.__lamp(v, 1, 1);
      lamp.push(middle());
      cmd['post.set']({ blur: 0.2, contrast: 1.5, exposure: 4 }, { duration: 0 });
      lamp.push(middle());
      cmd['post.reset']({ duration: 0 });
      cmd['post.toggle']('grade', false);
      lamp.push(middle());
      cmd['post.toggle']('grade', true);
    }
    window.__lamp(0);
    ctx.env.night = 0;
    return { day, night, extreme, lamp };
  });
  console.log('glow', JSON.stringify(glow));
  assert.equal(glow.day.max, 0);
  assert.ok(glow.night.beside > 4 && glow.night.away < 1.5);
  for (const rgb of glow.lamp) assert.ok(Math.min(...rgb) > 235, 'a very bright lamp is white: ' + rgb);
  assert.ok(glow.extreme.away < 3, 'a very bright pixel veils the picture');

  // Antialiasing changes edges only.
  const edges = await game.eval(() => {
    const on = window.__pixels();
    window.__game.cmd['post.toggle']('smaa', false);
    const off = window.__pixels();
    window.__game.cmd['post.toggle']('smaa', true);
    return window.__diff(off, on);
  });
  console.log('smaa', JSON.stringify(edges));
  assert.ok(edges.changed > 0.0005 && edges.changed < 0.05);

  // Fade arrives at exactly its colour, over real time, while the game is paused.
  const fade = await game.eval(() => {
    const { ctx, step } = window.__game;
    const { post } = ctx.systems;
    const release = ctx.game.pause('menu');
    post.set({ fade: { color: '#f3ead6', amount: 1 } }, { layer: 'test', duration: 0.4 });
    for (let i = 0; i < 4; i++) step(1, 0.05);
    const half = post.values.fade.amount;
    for (let i = 0; i < 5; i++) step(1, 0.05);
    const { data } = window.__pixels();
    const colours = new Set();
    for (let i = 0; i < data.length; i += 4) colours.add(data.slice(i, i + 3).join());
    post.reset({ layer: 'test', duration: 0 });
    release();
    return { half, colours: [...colours].slice(0, 5), layers: window.__game.cmd['post.info']().layers };
  });
  assert.ok(Math.abs(fade.half - 0.5) < 0.05, 'half way: ' + fade.half);
  assert.deepEqual(fade.colours, ['243,234,214']);
  assert.deepEqual(fade.layers, []);

  // Blur costs two draws more.
  const calls = await game.eval(() => {
    const { ctx, cmd, render } = window.__game;
    render();
    const plain = ctx.gfx.stats().calls.post;
    cmd['post.set']({ blur: 1 }, { duration: 0 });
    render();
    const blurred = ctx.gfx.stats().calls.post;
    cmd['post.reset']({ duration: 0 });
    return { plain, blurred };
  });
  console.log('calls', JSON.stringify(calls));
  assert.deepEqual(calls, { plain: DRAWS.medium, blurred: DRAWS.medium + 2 });

  // Sizes: every target follows, comes back, and nothing is left over.
  const state = () => game.eval(() => {
    const { ctx, cmd } = window.__game;
    const img = window.__pixels();
    const s = ctx.gfx.stats();
    return { size: cmd['post.info']().size, canvas: [img.w, img.h], scene: ctx.gfx.sceneRT && [ctx.gfx.sceneRT.width, ctx.gfx.sceneRT.height],
      textures: s.textures, gpuMB: s.gpuMB, calls: s.calls.post, triangles: s.triangles.post, active: ctx.systems.post.active, tracked: [...ctx.gfx._tracked.keys()].filter((k) => k.startsWith('post.')),
      sky: window.__mean(img, [0, 90, -100]), grey: window.__mean(img, [-2.4, 52.8, -6]) };
  });
  const resize = async (width, height) => {
    await page.setViewportSize({ width, height });
    await game.eval(([w, h]) => new Promise((done) => {
      const wait = () => (window.__game.ctx.gfx.width === w && window.__game.ctx.gfx.height === h ? done() : requestAnimationFrame(wait));
      wait();
    }), [width, height]);
  };
  const same = (a, b, what) => a.forEach((v, k) => assert.ok(Math.abs(v - b[k]) <= 2.5, `${what}: ${a} / ${b}`));
  // One round first: the targets of the blur, used above, are freed by a resize until a blur is asked for again.
  await resize(600, 340);
  await resize(640, 360);
  const before = await state();
  await resize(501, 333);
  const odd = await state();
  assert.deepEqual(odd.size, [501, 333]);
  assert.deepEqual(odd.scene, [501, 333]);
  same(odd.sky, before.sky, 'first frame after a resize');
  same(odd.grey, before.grey, 'first frame after a resize');
  await resize(640, 360);
  const after = await state();
  assert.deepEqual(after, before);

  // Tiers: high, ultra (new scene target), low (system re-created, idle), medium again.
  for (const tier of ['high', 'ultra']) {
    await game.setQuality(tier);
    const s = await state();
    console.log(tier, JSON.stringify(s));
    assert.ok(s.active && s.calls === DRAWS[tier], `${s.calls} draws`);
    assert.deepEqual(s.tracked, [...EXPECTED, 'post.smaa']);
    same(s.sky, before.sky, tier);
    same(s.grey, before.grey, tier);
    checkOcclusion(await occlusion(game), tier);
  }
  // A change of tier and a switched part make no program: all were made while the game loaded.
  const programs = await game.eval(async () => {
    const g = window.__game;
    const made = () => g.ctx.renderer.info.programs.filter((p) => /^post\./.test(p.name)).length;
    g.render();
    const before = made();
    const out = [];
    for (const tier of ['medium', 'high', 'ultra', 'medium']) {
      await g.setQuality(tier);
      for (const part of ['ao', 'bloom', 'smaa', 'grade']) { g.cmd['post.toggle'](part, false); g.render(); g.cmd['post.toggle'](part, true); g.render(); }
      out.push(made() - before);
    }
    return { before, out };
  });
  console.log('programs of the chain', JSON.stringify(programs));
  assert.ok(programs.before > 0);
  assert.deepEqual(programs.out, [0, 0, 0, 0]);
  await game.setQuality('low');
  const low = await state();
  assert.deepEqual([low.active, low.calls, low.triangles, low.size, low.tracked], [false, 0, 0, null, []]);
  await game.eval(() => window.__game.ctx.systems.post.set({ saturation: 0 }));
  await game.setQuality('medium');
  const back = await state();
  assert.ok(back.active);
  assert.deepEqual(back.tracked, before.tracked);
  assert.deepEqual(before.tracked, EXPECTED);
  assert.equal(back.calls, before.calls);
  console.log('textures', before.textures, 'after tiers', back.textures);
});

// Under the real sky: no occlusion on it, glow round the sun by day and at sunset, none in a street by day.
await run({ task: 'post.check', sys: 'physics,environment,debugworld,post', quality: 'medium', time: 14 }, async ({ game, shot }) => {
  const STREET = { x: -120, y: 5, z: 161, yaw: 1.5, pitch: -0.05 };
  const look = async (view, part) => {
    await game.view(view);
    await game.settle();
    await game.step(2, 1 / 60);
    return game.eval((name) => {
      const { ctx, cmd } = window.__game;
      const gl = ctx.renderer.getContext();
      const w = gl.drawingBufferWidth;
      const h = gl.drawingBufferHeight;
      const grab = (on) => {
        cmd['post.toggle'](name, on);
        window.__game.render();
        const data = new Uint8Array(w * h * 4);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, data);
        return data;
      };
      const off = grab(false);
      const on = grab(true);
      let [max, sum, changed, ring, count] = [0, 0, 0, 0, 0];
      for (let i = 0; i < w * h; i++) {
        const d = Math.max(...[0, 1, 2].map((k) => Math.abs(on[i * 4 + k] - off[i * 4 + k])));
        max = Math.max(max, d);
        sum += d;
        changed += d > 2;
        // 1.5 to 3 % of the height from the middle: just outside the disc when it is there.
        const r = Math.hypot(i % w - w / 2, Math.floor(i / w) - h / 2) / h;
        if (r > 0.015 && r < 0.03) {
          ring += d;
          count++;
        }
      }
      return { max, mean: sum / (w * h), changed: changed / (w * h), ring: ring / count };
    }, part);
  };
  const seen = {};
  for (const [name, time] of [['noon', 14], ['sunset', 20.4], ['night', 23]]) {
    await game.setTime(time);
    await game.step(2, 1 / 60);
    const { yaw, pitch, dark } = await game.eval(() => {
      const { sunDir: d, night } = window.__game.ctx.env;
      return { yaw: Math.atan2(d.x, -d.z), pitch: Math.asin(d.y), dark: night };
    });
    const sky = await look({ x: 0, y: 200, z: 0, yaw, pitch: 0.8 }, 'ao');
    const street = await look(STREET, 'bloom');
    const ground = await look(STREET, 'ao');
    // The sun alone: a dark floor hides its reflection in the sea, which has a wide glow of its own.
    await game.eval(async () => {
      const T = await import('three');
      window.__floor = new T.Mesh(new T.PlaneGeometry(20000, 20000).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: 0x080808 }));
      window.__floor.position.y = 196;
      window.__game.ctx.scene.add(window.__floor);
    });
    const sun = name === 'night' ? null : await look({ x: 0, y: 200, z: 0, yaw, pitch }, 'bloom');
    if (sun) await shot('sun-' + name);
    await game.eval(() => window.__game.ctx.scene.remove(window.__floor));
    seen[name] = { dark, sky, street, ground, sun };
    console.log(name, JSON.stringify(seen[name]));
    assert.equal(sky.max, 0, name + ': occlusion on the sky');
    assert.ok(ground.changed > 0.001, name + ': the street has occlusion');
    if (sun) assert.ok(sun.ring > 6 && sun.mean < 2, name + ': the sun glows, without a veil');
  }
  assert.equal(seen.night.dark, 1);
  assert.ok(seen.noon.street.max <= 1, 'glow in a street by day');
  assert.ok(seen.night.street.changed < 0.01, 'glow without a lamp at night');
});

// Browsers without EXT_clip_control: ordinary depth, near plane 0.5.
await run({
  task: 'post.check', sys: 'post', quality: 'medium',
  init: () => {
    const { getExtension, getSupportedExtensions } = WebGL2RenderingContext.prototype;
    WebGL2RenderingContext.prototype.getExtension = function get(name) {
      return name === 'EXT_clip_control' ? null : getExtension.call(this, name);
    };
    WebGL2RenderingContext.prototype.getSupportedExtensions = function list() {
      return getSupportedExtensions.call(this).filter((n) => n !== 'EXT_clip_control');
    };
  },
}, async ({ game }) => {
  assert.equal(await game.eval(() => window.__game.ctx.gfx.reversedDepth), false);
  await game.eval(stage);
  checkOcclusion(await occlusion(game), 'ordinary depth');
});

// In the sandbox of the host the lookup pictures of SMAA (data URLs) must load too.
await run({ task: 'post.check', page: 'index', hosted: true, manifest: ['post'], quality: 'medium' }, async ({ game }) => {
  const info = await game.eval(() => {
    window.__game.render();
    return { ...window.__game.cmd['post.info'](), calls: window.__game.ctx.gfx.stats().calls.post };
  });
  assert.ok(info.active && info.calls === DRAWS.medium, JSON.stringify(info));
});
