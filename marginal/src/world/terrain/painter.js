/**
 * Surface maps on the GPU (DESIGN 6.4): `MapStore` holds the layers of one map size, `Painter` turns the `surf`
 * polygons of a tile into coverage layers. It works in strips of 64 or 128 rows, so that no step is long and the staging memory is
 * small: two opaque canvases of one strip are painted (and made to draw: `Sheet.flush`), uploaded and merged into one RGBA8 layer with its mip levels by GPU
 * copy passes; the smallest levels come from a small copy of the last level of which every strip has a row. No canvas is ever read back.
 */
import {
  CanvasTexture, ClampToEdgeWrapping, GLSL3, LinearFilter, LinearMipmapLinearFilter, Mesh, NearestMipmapNearestFilter, NoBlending, NoColorSpace,
  NearestFilter, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, WebGLArrayRenderTarget, WebGLRenderTarget,
} from 'three';
import { Pool, familyTable, toTexel } from './maps.js';

const COPY_VERTEX = 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }';
const COPY_FRAGMENT = `
precision highp float;
uniform sampler2D uFirst;
uniform sampler2D uSecond;
uniform int uLevel;
uniform int uRow;                 // first row of the strip in the level that is drawn
uniform bool uWhole;              // uFirst holds all four channels
out vec4 outColor;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy) - ivec2(0, uRow);
  if (uWhole) { outColor = texelFetch(uFirst, p, uLevel); return; }
  outColor = vec4(texelFetch(uFirst, p, uLevel).rgb, texelFetch(uSecond, p, uLevel).r);
}`;

/** Rows of a strip: 128 of the 1024² maps (31 m), 64 of the smaller ones, which cover more ground a row. */
const stripOf = (size) => (size > 512 ? 128 : 64);

/** Corners of areas and lines (and 20 for each) that are drawn in one go. */
const LOAD = 400;

/** Wheel tracks are drawn in this many pieces side by side in a strip. */
const COLUMNS = 4;

/** Wheel tracks: stroke width in metres and factor · 255; together at most 6 % (`WEAR_DEPTH` in shader.js). */
const WEAR = [[1.05, 247], [0.6, 248]];

/** Bytes of one layer with mips. */
export const layerBytes = (size) => (size * size * 16) / 3;

/** Texture array of coverage maps of one size, with a free list of layers. */
export class MapStore {
  constructor(ctx, name, size, layers) {
    this.ctx = ctx;
    this.name = name;
    this.size = size;
    this.levels = Math.log2(size) + 1;
    this.pool = new Pool(layers);
    this.target = new WebGLArrayRenderTarget(size, size, layers, {
      depthBuffer: false, generateMipmaps: false, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter,
      wrapS: ClampToEdgeWrapping, wrapT: ClampToEdgeWrapping, anisotropy: ctx.config.quality === 'ultra' ? 8 : 4, colorSpace: NoColorSpace,
    });
    // Tells three to allocate every level; they are drawn one by one, so that one layer costs one layer.
    this.target.texture.mipmaps = Array.from({ length: this.levels }, () => ({}));
    this.target.texture.name = 'terrain.' + name;
    this.bytes = layerBytes(size) * layers;
    ctx.gfx.track('terrain.' + name, this.bytes);
  }

  get texture() {
    return this.target.texture;
  }

  dispose() {
    this.ctx.gfx.untrack('terrain.' + this.name);
    this.target.dispose();
  }
}

/** One pair of canvases of a strip with their staging textures, and the copy of the last level that every strip has a row of. */
class Sheet {
  constructor(ctx, size) {
    this.ctx = ctx;
    this.size = size;
    this.busy = false;
    this.strip = stripOf(size);
    /** The last mip level a strip has a row of. */
    this.last = Math.log2(this.strip);
    this.pens = [0, 1].map(() => {
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = this.strip;
      return canvas.getContext('2d', { alpha: false });
    });
    this.textures = this.pens.map((pen) => {
      const t = new CanvasTexture(pen.canvas);
      t.flipY = false;
      t.premultiplyAlpha = false;
      t.colorSpace = NoColorSpace;
      t.generateMipmaps = true;
      t.minFilter = LinearMipmapLinearFilter;
      t.magFilter = LinearFilter;
      return t;
    });
    this.tail = new WebGLRenderTarget(size >> this.last, size >> this.last, {
      depthBuffer: false, generateMipmaps: true, minFilter: NearestMipmapNearestFilter, magFilter: NearestFilter, colorSpace: NoColorSpace,
    });
    /** Takes a pixel of a canvas and so makes the browser draw what it has only noted down: `flush`. */
    const sink = document.createElement('canvas');
    sink.width = 1;
    sink.height = 1;
    this.sink = sink.getContext('2d', { alpha: false });
    this.label = `terrain.sheet.${size}.${Sheet.count++}`;
    ctx.gfx.track(this.label, (2 * size * this.strip * 16) / 3);
  }

  /** Browsers put off drawing on a canvas until its pixels are needed. This is that need, without a read back to the page. */
  flush(pen) {
    this.sink.drawImage(pen.canvas, 0, 0, 1, 1, 0, 0, 1, 1);
  }

  dispose() {
    for (const t of this.textures) t.dispose();
    this.tail.dispose();
    for (const { canvas } of [...this.pens, this.sink]) {            // iOS counts canvases until they are empty
      canvas.width = 0;
      canvas.height = 0;
    }
    this.ctx.gfx.untrack(this.label);
  }
}
Sheet.count = 0;

/**
 * Polygon `p` of a `surf` section between two lines z = lo and z = hi, in world metres: its area cut at the lines, and the outlines that
 * pass there, uncut, for the stroke. A polygon may run through all strips of a map with thousands of corners; each strip draws its own.
 * @param {{ moveTo, lineTo, closePath }} area @param {{ moveTo, lineTo }} line `Path2D`s
 * @returns {number} corners put into the two
 */
export function bandOf(s, p, lo, hi, area, line) {
  let corners = 0;
  for (let r = s.ringStart[p]; r < s.ringStart[p + 1]; r++) {
    const from = s.vertStart[r];
    const end = s.vertStart[r + 1];
    let first = true;
    const put = (x, z) => {
      if (first) area.moveTo(x, z);
      else area.lineTo(x, z);
      first = false;
      corners++;
    };
    let [ax, az] = [s.xz[2 * end - 2], s.xz[2 * end - 1]];
    let open = false;                               // the line stands at a
    for (let v = from; v < end; v++) {
      const bx = s.xz[2 * v];
      const bz = s.xz[2 * v + 1];
      // What lies outside is left out: from where a ring leaves the band to where it comes back the area is closed along the line.
      if (Math.max(az, bz) < lo || Math.min(az, bz) > hi) open = false;
      else {
        if (!open) line.moveTo(ax, az);
        line.lineTo(bx, bz);
        open = true;
        corners++;
        const at = (z) => put(ax + ((bx - ax) * (z - az)) / (bz - az), z);
        if (az < lo) at(lo);
        else if (az > hi) at(hi);
        if (bz < lo) at(lo);
        else if (bz > hi) at(hi);
        else put(bx, bz);
      }
      ax = bx;
      az = bz;
    }
    if (!first) area.closePath();
  }
  return corners;
}

/**
 * Paints coverage layers. Jobs of different priority may be half done at the same time, so each takes
 * a sheet of its own from a small stock.
 */
export class Painter {
  /** @param {object} ctx @param {{ wear: boolean }} o `wear`: paint wheel tracks along the lanes */
  constructor(ctx, { wear }) {
    this.ctx = ctx;
    this.wear = wear;
    this.sheets = [];
    this.idle = 0;
    this.table = familyTable(ctx.world);
    const css = (v) => `rgb(${v.map((c) => Math.round(255 * c)).join(',')})`;
    /** Fill colours of a class on the two canvases. */
    this.fill = this.table.map(({ family: f, level }) => [
      css([f === 0 ? level : 0, f === 1 ? level : 0, f === 2 ? level : 0]), css([f === 3 ? level : 0, 0, 0]),
    ]);
    this.patch = document.createElement('canvas');
    this.material = new ShaderMaterial({
      glslVersion: GLSL3, vertexShader: COPY_VERTEX, fragmentShader: COPY_FRAGMENT, blending: NoBlending, depthTest: false, depthWrite: false,
      uniforms: { uFirst: { value: null }, uSecond: { value: null }, uLevel: { value: 0 }, uRow: { value: 0 }, uWhole: { value: false } },
    });
    this.scene = new Scene();
    const quad = new Mesh(new PlaneGeometry(2, 2), this.material);
    quad.frustumCulled = false;
    this.scene.add(quad);
    this.quad = quad;
    this.camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
    /** For measuring: yield after every step instead of after about a millisecond; the steps of a map are then always the same. */
    this.each = false;
    /** Milliseconds of the last map: canvas work, uploads, copies, and the longest slice. */
    this.times = { paint: 0, upload: 0, copy: 0, polygons: 0, slices: 0, longest: 0 };
  }

  _sheet(size) {
    let s = this.sheets.find((x) => !x.busy && x.size === size);
    if (!s) {
      s = new Sheet(this.ctx, size);
      this.sheets.push(s);
    }
    s.busy = true;
    this.idle = 0;
    return s;
  }

  /** Call once per frame: frees the staging memory when nothing has been painted for a while. */
  tick() {
    if (!this.sheets.length || ++this.idle < 240) return;
    this.release();
  }

  /** Free the sheets that no job is using. */
  release() {
    this.sheets = this.sheets.filter((s) => {
      if (!s.busy) s.dispose();
      return s.busy;
    });
  }

  /**
   * Generator: paint the square [x0 − margin, x0 + span + margin]² into a layer of a store.
   * @param {object} tile stream tile
   * @param {number} x0 @param {number} z0 @param {number} span @param {number} margin metres
   * @param {MapStore} store @param {number} layer
   */
  * paint(tile, x0, z0, span, margin, store, layer) {
    const { size } = store;
    const sheet = this._sheet(size);
    const [ox, oz] = [x0, z0].map((from) => toTexel(0, from, span, margin, size));
    const k = toTexel(1, 0, span, margin, size) - toTexel(0, 0, span, margin, size);
    const wx = x0 - margin;
    const wz = z0 - margin;
    const extent = span + 2 * margin;
    const { strip, last } = sheet;
    const strips = size / strip;
    const tall = extent / strips;                   // metres of a strip
    const spent = { paint: 0, upload: 0, copy: 0, polygons: 0, slices: 0, longest: 0 };
    let t = performance.now();
    let begun = t;                                  // of this slice
    const due = () => this.each || performance.now() - begun > 1;
    /** End of a step. True: the slice is long enough, yield and call `resume`. */
    const pause = (what, least = 0.8) => {
      const now = performance.now();
      spent[what] += now - t;
      t = now;
      if (!this.each && now - begun < least) return false;
      spent.slices++;
      spent.longest = Math.max(spent.longest, now - begun);
      return true;
    };
    const resume = () => { begun = t = performance.now(); };
    try {
      const shapes = [];
      const s = tile.data.surf;
      for (let p = 0; p < s.count; p++) {
        const b = 4 * p;
        if (s.bbox[b] > wx + extent || s.bbox[b + 2] < wx || s.bbox[b + 1] > wz + extent || s.bbox[b + 3] < wz) continue;
        shapes.push({ p, fill: this.fill[s.cls[p]], from: s.bbox[b + 1] - 0.2, to: s.bbox[b + 3] + 0.2 });
      }
      spent.polygons = shapes.length;
      const cover = this._cover(wx, wz, extent);
      let tracks = null;
      if (this.wear) {
        const job = this._tracks(wx, wz, extent, strips);
        for (;;) {
          const r = job.next();
          if (r.done) {
            tracks = r.value;
            break;
          }
          if (due() && pause('paint')) {
            yield;
            resume();
          }
        }
      }
      for (let row = 0; row < strips; row++) {
        const top = wz + row * tall;
        this._ground(sheet, cover, wx, top, k);
        for (const pen of sheet.pens) {
          pen.setTransform(k, 0, 0, k, ox, oz - row * strip);
          pen.lineWidth = 0.1;                      // closes hairlines between abutting polygons
          pen.lineJoin = 'round';
        }
        const here = [];
        for (const { p, fill, from, to } of shapes) {
          if (from > top + tall || to < top) continue;
          const [area, line] = [new Path2D(), new Path2D()];
          const load = 20 + bandOf(s, p, top - 0.2, top + tall + 0.2, area, line) / 2;
          here.push({ area, line, load, fill });
          if (due() && pause('paint')) {
            yield;
            resume();
          }
        }
        // Each canvas has its own steps: what was noted down is drawn as soon as it is worth a slice.
        for (let c = 0; c < 2; c++) {
          const pen = sheet.pens[c];
          let noted = 0;
          for (const { area, line, load, fill } of here) {
            pen.fillStyle = fill[c];
            pen.strokeStyle = fill[c];
            for (const stroke of [false, true]) {
              if (stroke) pen.stroke(line);
              else pen.fill(area, 'evenodd');
              noted += load;
              if (noted < LOAD) continue;
              noted = 0;
              sheet.flush(pen);
              if (due() && pause('paint')) {
                yield;
                resume();
              }
            }
          }
          if (c === 0 && tracks) yield* this._wear(sheet, tracks.slice(row * COLUMNS, (row + 1) * COLUMNS), () => due() && pause('paint'), resume);
          sheet.flush(pen);
          if (pause('paint', 0.3)) {
            yield;
            resume();
          }
        }
        const { renderer } = this.ctx;
        for (const texture of sheet.textures) {    // at most 0.5 MB each
          texture.needsUpdate = true;
          renderer.initTexture(texture);
          if (pause('upload')) {
            yield;
            resume();
          }
        }
        for (let level = 0; level <= last; level++) this._merge(sheet, store.target, size, layer, level, row);
        sheet.tail.texture.mipmapsAutoUpdate = row === strips - 1;
        this._merge(sheet, sheet.tail, size, 0, last, row);
        if (row === strips - 1) for (let level = last + 1; level < store.levels; level++) this._merge(sheet, store.target, size, layer, level, -1);
        if (pause('copy')) {
          yield;
          resume();
        }
      }
      this.times = spent;
    } finally {
      sheet.busy = false;
    }
  }

  /** One mip level of a strip into a target; `row` −1: a level from the small copy. */
  _merge(sheet, target, size, layer, level, row) {
    const { renderer } = this.ctx;
    const { uniforms } = this.material;
    const whole = row < 0;
    const side = size >> level;
    const high = whole ? side : sheet.strip >> level;
    const first = whole ? 0 : row * high;
    uniforms.uFirst.value = whole ? sheet.tail.texture : sheet.textures[0];
    uniforms.uSecond.value = sheet.textures[1];
    uniforms.uLevel.value = whole ? level - sheet.last : level;
    uniforms.uRow.value = first;
    uniforms.uWhole.value = whole;
    const before = renderer.getRenderTarget();
    const { autoClear } = renderer;
    renderer.autoClear = false;
    target.viewport.set(0, first, side, high);
    renderer.setRenderTarget(target, layer, target === sheet.tail ? 0 : level);
    renderer.render(this.scene, this.camera);
    renderer.autoClear = autoClear;
    renderer.setRenderTarget(before);
  }

  /**
   * Coarse cover underneath: every node owns the square of `gridStep` metres centred on it. One small picture per canvas,
   * null where nothing of it belongs there.
   */
  _cover(wx, wz, extent) {
    const { world } = this.ctx;
    const g = world.gridStep;
    const { xMin, zMin } = world.bounds;
    const i0 = Math.floor((wx - xMin) / g);
    const j0 = Math.floor((wz - zMin) / g);
    const n = Math.ceil(extent / g) + 2;
    const { table } = this;
    const images = [0, 1].map((c) => {
      const image = new ImageData(n, n);
      let any = false;
      for (let j = 0, p = 0; j < n; j++) {
        for (let i = 0; i < n; i++, p += 4) {
          const { family, level } = table[world.coverAt(xMin + (i0 + i) * g, zMin + (j0 + j) * g)];
          if (family >= 0 && (family === 3) === (c === 1)) {
            image.data[p + (c === 1 ? 0 : family)] = Math.round(255 * level);
            any = true;
          }
          image.data[p + 3] = 255;
        }
      }
      return any ? image : null;
    });
    return { images, n, g, x: xMin + (i0 - 0.5) * g, z: zMin + (j0 - 0.5) * g };
  }

  /** Black, and the coarse cover on it; `wx`, `wz`: the corner of the strip. */
  _ground(sheet, { images, n, g, x, z }, wx, wz, k) {
    const { patch } = this;
    sheet.pens.forEach((pen, c) => {
      pen.setTransform(1, 0, 0, 1, 0, 0);
      pen.globalCompositeOperation = 'source-over';
      pen.fillStyle = '#000';
      pen.fillRect(0, 0, sheet.size, sheet.strip);
      if (!images[c]) return;
      if (patch.width !== n) {
        patch.width = n;
        patch.height = n;
      }
      patch.getContext('2d').putImageData(images[c], 0, 0);
      pen.imageSmoothingEnabled = true;
      pen.drawImage(patch, (x - wx) * k, (z - wz) * k, n * g * k, n * g * k);
    });
  }

  /** Generator: the wheel tracks of a strip, a path for each of its columns, on the first canvas. */
  * _wear(sheet, paths, long, resume) {
    const { pens: [pen], size, strip } = sheet;
    for (const [width, value] of WEAR) {
      for (let c = 0; c < COLUMNS; c++) {
        if (!paths[c]) continue;
        pen.save();
        const { a: k, e: ox, f: oz } = pen.getTransform();
        pen.setTransform(1, 0, 0, 1, 0, 0);
        pen.beginPath();
        pen.rect((c * size) / COLUMNS, 0, size / COLUMNS, strip);
        pen.clip();                                 // so that no two pieces draw on one pixel
        pen.setTransform(k, 0, 0, k, ox, oz);
        pen.globalCompositeOperation = 'multiply';
        pen.lineCap = 'butt';
        pen.lineWidth = width;
        pen.strokeStyle = `rgb(${value},255,255)`;
        pen.stroke(paths[c]);
        pen.restore();
        sheet.flush(pen);
        if (long()) {
          yield;
          resume();
        }
      }
    }
  }

  /**
   * Generator that returns the wheel tracks: strokes along both wheel paths of every lane that multiply the road channel by a
   * few per cent. The shader reads the shortfall inside a carriageway as wear. One path (or null) for all lanes in each of `COLUMNS` pieces of a strip, row by row: where
   * lanes cross in a junction the strokes do not add up.
   */
  * _tracks(wx, wz, extent, strips) {
    const out = new Array(strips * COLUMNS).fill(null);
    const { roads } = this.ctx.world;
    if (!roads) return out;
    const e = roads.edges;
    const near = roads.edgesNear(wx + extent / 2, wz + extent / 2, extent * 0.71);
    const at = [0, 0, 0];
    const tall = extent / strips;
    const wide = extent / COLUMNS;
    const open = new Uint8Array(out.length);        // the last point of a path is the last point of the track
    for (const edge of near) {
      const length = e.length[edge];
      const steps = Math.max(1, Math.ceil(length / 6));
      for (let de = 2 * edge; de < 2 * edge + 2; de++) {
        for (let lane = 0; lane < roads.laneCount(de); lane++) {
          const o = roads.laneOffset(de, lane);
          for (const wheel of [-0.78, 0.78]) {
            let px = 0;
            let pz = 0;
            open.fill(0);
            for (let i = 0; i <= steps; i++) {
              roads.pointAlong(edge, (length * i) / steps, at, o + wheel);
              const [x, z] = at;
              if (i && Math.max(x, px) > wx - 1 && Math.min(x, px) < wx + extent + 1) {
                const r0 = Math.floor((Math.min(z, pz) - 1 - wz) / tall);
                const r1 = Math.floor((Math.max(z, pz) + 1 - wz) / tall);
                const c0 = Math.floor((Math.min(x, px) - 1 - wx) / wide);
                const c1 = Math.floor((Math.max(x, px) + 1 - wx) / wide);
                for (let n = 0; n < out.length; n++) {
                  const [r, c] = [Math.floor(n / COLUMNS), n % COLUMNS];
                  if (r < r0 || r > r1 || c < c0 || c > c1) {
                    open[n] = 0;
                    continue;
                  }
                  const path = out[n] || (out[n] = new Path2D());
                  if (!open[n]) path.moveTo(px, pz);
                  path.lineTo(x, z);
                  open[n] = 1;
                }
              } else open.fill(0);
              px = x;
              pz = z;
            }
          }
        }
      }
      yield;
    }
    return out;
  }

  dispose() {
    for (const s of this.sheets) s.dispose();
    this.sheets = [];
    this.quad.geometry.dispose();
    this.material.dispose();
    this.patch.width = 0;
    this.patch.height = 0;
  }
}
