/**
 * Measuring helpers of the `phoneperf` tests: phone-shaped sessions of the integrated build, the six reference places,
 * and what the browser really holds: JavaScript heap, array buffers, WebAssembly memory and every byte given to WebGL.
 */
import { access } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';

/** Sizes in CSS px of the phones measured; the device pixel ratio is 3. */
export const PHONES = {
  tall: { width: 390, height: 844 },
  wide: { width: 844, height: 390 },
  owner: { width: 430, height: 932 },
};

/** The six reference places (x, z in metres, heading in radians) and where a drive from there goes. */
export const PLACES = [
  { name: 'station', x: 140, z: -55, heading: -2.81, to: [1866, -330] },
  { name: 'oldtown', x: -13, z: 188, heading: -0.63, to: [1050, -369] },
  { name: 'marina', x: -507, z: 754, heading: 0.6, to: [-946, 1016] },
  { name: 'marginal', x: 1740, z: -400, heading: 1.58, to: [2968, -180] },
  { name: 'birre', x: -1751, z: -1425, heading: 1, to: [-2080, -2651] },
  { name: 'a5', x: -1700, z: -2465, heading: 1.26, to: [-199, -3008] },
];

export const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);

/** Print SKIPPED and end when there is no real world. */
export async function needData() {
  const there = await access(new URL('../../data/manifest.json', import.meta.url)).then(() => true, () => false);
  if (there) return;
  console.log('SKIPPED: data/manifest.json does not exist');
  process.exit(0);
}

/**
 * Runs in the page before any script: a screen of pixel ratio 3, and books on WebAssembly memories and on the storage
 * that WebGL calls ask for. `hide`: WebGL extensions that `getExtension` must not find.
 */
export function pageInit(hide = []) {
  return `(${(hidden) => {
    Object.defineProperty(window, 'devicePixelRatio', { get: () => 3 });
    const wasm = [];
    const seen = (r) => {
      const { exports } = r.instance || r;
      for (const v of Object.values(exports)) if (v instanceof WebAssembly.Memory && !wasm.includes(v)) wasm.push(v);
      return r;
    };
    const instantiate = WebAssembly.instantiate;
    WebAssembly.instantiate = (...a) => instantiate.apply(WebAssembly, a).then(seen);

    const P = WebGL2RenderingContext.prototype;
    const live = new Map();                       // GL object → bytes per part
    const bound = new WeakMap();                  // context → target → object
    const wrap = (name, after) => {
      const original = P[name];
      P[name] = function wrapped(...a) {
        const r = original.apply(this, a);
        after(this, a, r);
        return r;
      };
    };
    const of = (gl) => bound.get(gl) || (bound.set(gl, { unit: 0, tex: new Map(), other: new Map() }), bound.get(gl));
    wrap('activeTexture', (gl, [u]) => { of(gl).unit = u; });
    wrap('bindTexture', (gl, [t, o]) => of(gl).tex.set(of(gl).unit + ':' + t, o));
    wrap('bindBuffer', (gl, [t, o]) => of(gl).other.set(t, o));
    wrap('bindRenderbuffer', (gl, [t, o]) => of(gl).other.set(t, o));
    wrap('bindVertexArray', (gl) => of(gl).other.delete(gl.ELEMENT_ARRAY_BUFFER));
    const BYTES = {
      0x8229: 1, 0x822D: 2, 0x822E: 4, 0x822B: 2, 0x822F: 4, 0x8230: 8, 0x8051: 3, 0x8058: 4, 0x8C43: 4, 0x8C41: 3,
      0x881A: 8, 0x8814: 16, 0x8C3A: 4, 0x81A5: 2, 0x81A6: 4, 0x8CAC: 4, 0x88F0: 4, 0x8CAD: 8, 0x1908: 4, 0x1907: 3, 0x1903: 1,
      0x8236: 4, 0x8D70: 16, 0x8D7C: 4, 0x8232: 1,
    };
    const unknown = new Set();
    const size = (f) => { if (!BYTES[f]) unknown.add(f.toString(16)); return BYTES[f] || 4; };
    const book = (o, part, bytes) => {
      if (!o) return;
      if (!live.has(o)) live.set(o, new Map());
      live.get(o).set(part, bytes);
    };
    const cube = (t) => t >= 0x8515 && t <= 0x851A;
    const tex = (gl, t) => of(gl).tex.get(of(gl).unit + ':' + (cube(t) ? gl.TEXTURE_CUBE_MAP : t));
    const levels = (n, w, h, d, b) => {
      let s = 0;
      for (let i = 0; i < n; i++) s += Math.max(w >> i, 1) * Math.max(h >> i, 1) * d * b;
      return s;
    };
    wrap('texStorage2D', (gl, [t, n, f, w, h]) => book(tex(gl, t), 'all', levels(n, w, h, t === gl.TEXTURE_CUBE_MAP ? 6 : 1, size(f))));
    wrap('texStorage3D', (gl, [t, n, f, w, h, d]) => book(tex(gl, t), 'all', levels(n, w, h, d, size(f))));
    wrap('texImage2D', (gl, a) => {
      const [t, level, f, w, h] = a.length > 6 ? a : [a[0], a[1], a[2], a[5].width, a[5].height];
      book(tex(gl, t), t + ':' + level, w * h * size(f));
    });
    wrap('texImage3D', (gl, [t, level, f, w, h, d]) => book(tex(gl, t), level, w * h * d * size(f)));
    wrap('renderbufferStorage', (gl, [t, f, w, h]) => book(of(gl).other.get(t), 'all', w * h * size(f)));
    wrap('renderbufferStorageMultisample', (gl, [t, n, f, w, h]) => book(of(gl).other.get(t), 'all', n * w * h * size(f)));
    wrap('bufferData', (gl, [t, data]) => book(of(gl).other.get(t), 'all', typeof data === 'number' ? data : data ? data.byteLength : 0));
    const formats = new WeakMap();                // texture → internal format
    const drawn = new Set();                      // formats of textures and renderbuffers that were attached to a framebuffer
    wrap('texStorage2D', (gl, [t, , f]) => formats.set(tex(gl, t), f));
    wrap('texStorage3D', (gl, [t, , f]) => formats.set(tex(gl, t), f));
    wrap('texImage2D', (gl, [t, , f]) => { if (tex(gl, t)) formats.set(tex(gl, t), f); });
    wrap('framebufferTexture2D', (gl, [, , , o]) => { if (o) drawn.add(formats.get(o)); });
    wrap('framebufferTextureLayer', (gl, [, , o]) => { if (o) drawn.add(formats.get(o)); });
    wrap('renderbufferStorage', (gl, [, f]) => drawn.add(f));
    wrap('renderbufferStorageMultisample', (gl, [, , f]) => drawn.add(f));
    for (const name of ['deleteTexture', 'deleteBuffer', 'deleteRenderbuffer']) wrap(name, (gl, [o]) => live.delete(o));
    if (hidden.length) {
      const get = P.getExtension;
      const list = P.getSupportedExtensions;
      P.getExtension = function getExtension(name) { return hidden.includes(name) ? null : get.call(this, name); };
      P.getSupportedExtensions = function names() { return list.call(this).filter((n) => !hidden.includes(n)); };
    }
    window.__phoneperf = {
      wasm: () => wasm.reduce((s, m) => s + m.buffer.byteLength, 0),
      gl() {
        const out = { textures: 0, buffers: 0, renderbuffers: 0 };
        for (const [o, parts] of live) {
          const kind = o instanceof WebGLTexture ? 'textures' : o instanceof WebGLBuffer ? 'buffers' : 'renderbuffers';
          for (const b of parts.values()) out[kind] += b;
        }
        return out;
      },
      unknown: () => [...unknown],
      /** Internal formats drawn into, as GL enums. */
      drawn: () => [...drawn],
      largest(n = 25) {
        return [...live].map(([o, p]) => [o.constructor.name, [...p.values()].reduce((a, b) => a + b, 0)]).sort((a, b) => b[1] - a[1]).slice(0, n);
      },
    };
  }})(${JSON.stringify(hide)});`;
}

/** Give the game the pixels it would have on the phone; `test=1` alone keeps one per CSS pixel. */
export const phonePixels = (game) => game.eval(async () => {
  const { config, game: g, gfx } = window.__game.ctx;
  config.fixedPixelRatio = false;
  config.phone = true;
  // The rings of `ultra` are others on a phone, and the systems size their buffers by them when they are made.
  if (config.quality === 'ultra') await g.reinit();
  gfx.resize(gfx.width, gfx.height);
  return gfx.pixelRatio;
});

/** Click Play on the title and let the scene come to rest. */
export async function play({ page, game }) {
  await page.click('#card-menu li:first-child button');
  await page.waitForSelector('#card', { state: 'hidden' });
  await game.step(30);
  await game.settle();
}

const MB = (b) => Math.round(b / 104857.6) / 10;

/**
 * What the page holds after a garbage collection, in MB: `heap` (objects), `buffers` (array buffers, WebAssembly
 * included where the browser counts it), `wasm`, and `gl` as asked for through WebGL calls, canvas not included.
 */
export async function memory({ page, frame }) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('HeapProfiler.enable');
  await cdp.send('HeapProfiler.collectGarbage');
  await cdp.send('HeapProfiler.collectGarbage');
  const h = await cdp.send('Runtime.getHeapUsage');
  await cdp.detach();
  const p = await frame.evaluate(() => ({ wasm: window.__phoneperf.wasm(), gl: window.__phoneperf.gl() }));
  return {
    heap: MB(h.usedSize), buffers: MB(h.backingStorageSize || 0), wasm: MB(p.wasm),
    gl: MB(sum(p.gl)), glTextures: MB(p.gl.textures + p.gl.renderbuffers), glBuffers: MB(p.gl.buffers),
  };
}

/** Move the car to a place and draw one frame at an hour. @returns {Promise<object>} `__game.stats()` */
export async function visit(game, place, hours) {
  await game.teleport(place.x, place.z, place.heading);
  await game.step(10);
  await game.cmd('freedrive.reset', {});
  const out = [];
  for (const h of hours) {
    await game.setTime(h);
    await game.step(60);
    await game.settle();
    await game.step(30);
    await game.render();
    out.push(await game.stats());
  }
  return out;
}

/** Books on what a page fetches. gzip sizes are computed here: the test server sends files as they are. */
export function transfers(page) {
  const jobs = [];
  page.on('response', (r) => {
    const url = new URL(r.url());
    if (r.status() !== 200 || url.protocol !== 'http:') return;
    jobs.push(r.body().then((b) => ({
      path: url.pathname, bytes: b.length,
      gzip: /\.(png|webp|jpg)$/.test(url.pathname) ? b.length : gzipSync(b).length, library: url.pathname.includes('/node_modules/'),
    }), () => null));
  });
  return async () => (await Promise.all(jobs)).filter(Boolean);
}
