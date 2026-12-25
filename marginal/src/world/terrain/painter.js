/**
 * Surface maps on the GPU (DESIGN 6.4): `MapStore` holds the layers of one map size, `Painter` turns the `surf`
 * polygons of a tile into coverage layers. The texels are filled by the processor (`raster.js`: exact coverage, cost by length of outline), the mip
 * levels follow from them, and the finished layer goes to the GPU in rows. No canvas, no render pass and no read back: nothing waits for a driver.
 */
import {
  Box2, ClampToEdgeWrapping, DataTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RGBAFormat, UnsignedByteType, Vector2, Vector3, WebGLArrayRenderTarget,
} from 'three';
import { Pool, familyTable, toTexel } from './maps.js';
import { Raster, halve, texel } from './raster.js';

/** Rows of the first level that go to the GPU in one step: half a megabyte of a 1024² map. */
const ROWS = 128;
/** Rows of a large polygon that are filled in one step. */
const FILL = 96;
/** Metres by which every polygon is painted too wide: closes hairlines between abutting ones. */
const SWELL = 0.05;
/** Metres between two points of a wheel track. */
const TRACK_STEP = 6;
/** Wheel tracks: half the width of the band in metres and its factor; at most 6 % (`WEAR_DEPTH` in shader.js). */
const WEAR = { half: 0.42, factor: 242 / 255 };
const WHEELS = [-0.78, 0.78];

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
    // A render target only so that three allocates every level of every layer without a copy of them in memory.
    this.target = new WebGLArrayRenderTarget(size, size, layers, {
      depthBuffer: false, generateMipmaps: false, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter,
      wrapS: ClampToEdgeWrapping, wrapT: ClampToEdgeWrapping, anisotropy: ctx.config.quality === 'ultra' ? 8 : 4, colorSpace: NoColorSpace,
    });
    this.target.texture.mipmaps = Array.from({ length: this.levels }, () => ({}));
    this.target.texture.name = 'terrain.' + name;
    this.bytes = layerBytes(size) * layers;
    ctx.gfx.track('terrain.' + name, this.bytes);
  }

  get texture() {
    return this.target.texture;
  }

  /** The storage on the GPU exists from here on, also after a lost context. */
  prepare() {
    this.ctx.renderer.initRenderTarget(this.target);
  }

  dispose() {
    this.ctx.gfx.untrack('terrain.' + this.name);
    this.target.dispose();
  }
}

/** The texels of one layer in work with all mip levels. */
class Sheet {
  constructor(size) {
    this.size = size;
    this.busy = false;
    this.levels = [];
    for (let s = size; s >= 1; s >>= 1) {
      const texels = new Uint32Array(s * s);
      this.levels.push({ size: s, texels, texture: new DataTexture(new Uint8Array(texels.buffer), s, s, RGBAFormat, UnsignedByteType) });
    }
  }
}

const region = new Box2(new Vector2(), new Vector2());
const place = new Vector3();
const spot = [0, 0, 0];

/** Texels x0…x1 − 1 of a row between the nodes a and b in the north, c and d in the south. */
function mixRow(out, row, x0, x1, a, b, c, d, fv, k, from, g) {
  for (let x = x0; x < x1; x++) {
    const u = ((x + 0.5) / k + from) / g;
    let mixed = 0;
    for (let s = 0; s < 32; s += 8) {
      mixed |= Math.round((((a >>> s) & 255) * (1 - u) + ((b >>> s) & 255) * u) * (1 - fv) + (((c >>> s) & 255) * (1 - u) + ((d >>> s) & 255) * u) * fv) << s;
    }
    out[row + x] = mixed;
  }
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
    /** Texel of full cover, by class. */
    this.fill = Uint32Array.from(this.table, ({ family: f, level }) => {
      const v = Math.round(255 * level);
      return texel(f === 0 ? v : 0, f === 1 ? v : 0, f === 2 ? v : 0, f === 3 ? v : 0);
    });
    /** Values of the road channel under full cover: tracks that cross do not add up. */
    this.full = [...new Set(this.table.filter((c) => c.family === 0).map((c) => Math.round(255 * c.level)))];
    this.rasters = [];                              // idle ones: a job keeps its own from slice to slice
    this.track = new Float32Array(256);             // points of an edge of the road graph with the normals there
    /** For measuring: yield after every step instead of after about a millisecond; the steps of a map are then always the same. */
    this.each = false;
    /** Milliseconds of the last map: filling, uploads, mip levels, and the longest slice. */
    this.times = { paint: 0, upload: 0, copy: 0, polygons: 0, slices: 0, longest: 0 };
  }

  _sheet(size) {
    let s = this.sheets.find((x) => !x.busy && x.size === size);
    if (!s) {
      s = new Sheet(size);
      this.sheets.push(s);
    }
    s.busy = true;
    this.idle = 0;
    return s;
  }

  /** A raster for a job, at least as large as its map; the smallest that will do. */
  _raster(size) {
    let best = -1;
    for (let i = 0; i < this.rasters.length; i++) {
      const r = this.rasters[i];
      if (r.most >= size && (best < 0 || r.most < this.rasters[best].most)) best = i;
    }
    return best < 0 ? new Raster(size) : this.rasters.splice(best, 1)[0];
  }

  /** Call once per frame: frees the staging memory when nothing has been painted for a while. */
  tick() {
    if (!this.sheets.length || ++this.idle < 900) return;
    this.release();
  }

  /** Free the sheets that no job is using. */
  release() {
    this.sheets = this.sheets.filter((s) => s.busy);
    this.rasters = [];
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
    const raster = this._raster(size);
    let whole = false;                              // nothing is left in the raster: it may serve another job
    const out = sheet.levels[0].texels;
    const wx = x0 - margin;
    const wz = z0 - margin;
    const extent = span + 2 * margin;
    const k = toTexel(1, 0, span, margin, size) - toTexel(0, 0, span, margin, size);
    const spent = { paint: 0, upload: 0, copy: 0, polygons: 0, slices: 0, longest: 0 };
    let t = performance.now();
    let begun = t;                                  // of this slice
    /** End of a step. True: the slice is long enough, yield and call `resume`. */
    const pause = (what, least = 0.9) => {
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
      store.prepare();
      for (const step = this._ground(out, size, wx, wz, k); !step.next().done;) {
        if (!pause('paint', 0.6)) continue;
        yield;
        resume();
      }
      const s = tile.data.surf;
      let edges = 0;
      for (let p = 0; p < s.count; p++) {
        const b = 4 * p;
        if (s.bbox[b] > wx + extent || s.bbox[b + 2] < wx || s.bbox[b + 1] > wz + extent || s.bbox[b + 3] < wz) continue;
        spent.polygons++;
        edges += this._polygon(raster, s, p, wx, wz, k, size);
        while (raster.fill(out, this.fill[s.cls[p]], SWELL * k, FILL)) {
          if (!pause('paint', 0.6)) continue;
          yield;
          resume();
        }
        if (edges < 60 && !this.each) continue;     // the clock is dearer than a small polygon
        edges = 0;
        if (pause('paint')) {
          yield;
          resume();
        }
      }
      if (this.wear && size > 256) {                 // half a texel wide in the maps of whole tiles: nothing to see
        const { roads } = this.ctx.world;
        const near = roads ? roads.edgesNear(wx + extent / 2, wz + extent / 2, extent * 0.71).slice() : [];
        for (let i = 0; i < near.length; i++) {
          this._tracks(raster, roads, near[i], WEAR.half, wx, wz, k, size);
          if (i % 12 === 11 || i === near.length - 1) {
            while (raster.shade(out, WEAR.factor, this.full, FILL)) {
              if (!pause('paint', 0.6)) continue;
              yield;
              resume();
            }
          }
          if (pause('paint', 0.6)) {
            yield;
            resume();
          }
        }
      }
      whole = true;
      for (let l = 1; l < sheet.levels.length; l++) {
        const { texels, size: side } = sheet.levels[l];
        for (let row = 0; row < side; row += 64) {
          halve(sheet.levels[l - 1].texels, 2 * side, texels, row, Math.min(side, row + 64));
          if (pause('copy')) {
            yield;
            resume();
          }
        }
      }
      const { renderer } = this.ctx;
      for (let l = 0; l < sheet.levels.length; l++) {
        const { texture, size: side } = sheet.levels[l];
        for (let row = 0; row < side; row += ROWS) {
          region.min.set(0, row);
          region.max.set(side, Math.min(side, row + ROWS));
          place.set(0, row, layer);
          renderer.copyTextureToTexture(texture, store.texture, region, place, 0, l);
          if (pause('upload')) {
            yield;
            resume();
          }
        }
      }
      this.times = spent;
    } finally {
      sheet.busy = false;
      if (whole) this.rasters.push(raster);
    }
  }

  /** The outline of polygon `p` into the raster; returns its number of corners. */
  _polygon(raster, s, p, wx, wz, k, size) {
    raster.begin(size);
    const { xz } = s;
    let corners = 0;
    for (let r = s.ringStart[p]; r < s.ringStart[p + 1]; r++) {
      const from = s.vertStart[r];
      const end = s.vertStart[r + 1];
      raster.ring(xz, from, end, wx, wz, k);
      corners += end - from;
    }
    return corners;
  }

  /**
   * Coarse cover underneath: every node owns the square of `gridStep` metres centred on it, mixed between the nodes. In the real world it is
   * natural ground, all zero, nearly everywhere. Generator.
   */
  * _ground(out, size, wx, wz, k) {
    const { world } = this.ctx;
    const g = world.gridStep;
    const { xMin, zMin } = world.bounds;
    const extent = size / k;
    const i0 = Math.floor((wx - xMin) / g);
    const j0 = Math.floor((wz - zMin) / g);
    const n = Math.ceil(extent / g) + 2;
    const cover = new Uint32Array(n * n);
    let any = false;
    for (let j = 0, p = 0; j < n; j++) {
      for (let i = 0; i < n; i++, p++) {
        cover[p] = this.fill[world.coverAt(xMin + (i0 + i) * g, zMin + (j0 + j) * g)];
        if (cover[p]) any = true;
      }
    }
    const part = (size * size) >> 2;
    for (let q = 0; q < 4; q++) {
      out.fill(0, q * part, (q + 1) * part);
      yield;
    }
    if (!any) return;
    for (let row = 0; row < size; row++) {
      if ((row & 31) === 31) yield;
      const v = Math.min(n - 1.001, Math.max(0, ((row + 0.5) / k + wz - (zMin + j0 * g)) / g));
      const j = Math.floor(v);
      const fv = v - j;
      for (let i = 0; i < n - 1; i++) {
        const q = i + j * n;
        const a = cover[q];
        const b = cover[q + 1];
        const c = cover[q + n];
        const d = cover[q + n + 1];
        if (!a && !b && !c && !d) continue;
        // Texels whose centre lies between node i and node i + 1.
        const x0 = Math.max(0, Math.ceil((xMin + (i0 + i) * g - wx) * k - 0.5));
        const x1 = Math.min(size, Math.ceil((xMin + (i0 + i + 1) * g - wx) * k - 0.5));
        if (a === b && a === c && a === d) {
          if (x1 > x0) out.fill(a, row * size + x0, row * size + x1);
          continue;
        }
        mixRow(out, row * size, x0, x1, a, b, c, d, fv, k, wx - (xMin + (i0 + i) * g), g);
      }
    }
  }

  /**
   * Both wheel paths of every lane of an edge of the road graph as bands of 2 · `half` metres into the raster. The shader reads the shortfall
   * that `shade` makes of them inside a carriageway as wear.
   */
  _tracks(raster, roads, edge, half, wx, wz, k, size) {
    raster.begin(size);
    const length = roads.edges.length[edge];
    const steps = Math.max(1, Math.ceil(length / TRACK_STEP));
    if (this.track.length < 4 * (steps + 1)) this.track = new Float32Array(8 * (steps + 1));
    const { track } = this;
    // The centre and the way of one metre to the right, in texels: all lanes follow from these.
    for (let i = 0; i <= steps; i++) {
      const s = (length * i) / steps;
      roads.pointAlong(edge, s, spot, 0);
      const x = spot[0];
      const z = spot[1];
      roads.pointAlong(edge, s, spot, 1);
      track[4 * i] = (x - wx) * k;
      track[4 * i + 1] = (z - wz) * k;
      track[4 * i + 2] = (spot[0] - x) * k;
      track[4 * i + 3] = (spot[1] - z) * k;
    }
    for (let de = 2 * edge; de < 2 * edge + 2; de++) {
      for (let lane = 0; lane < roads.laneCount(de); lane++) {
        const o = roads.laneOffset(de, lane);
        for (const wheel of WHEELS) {
          const l = o + wheel - half;
          const r = o + wheel + half;
          const X = (i, a) => track[4 * i] + track[4 * i + 2] * a;
          const Z = (i, a) => track[4 * i + 1] + track[4 * i + 3] * a;
          for (let i = 0; i < steps; i++) {
            raster.line(X(i, l), Z(i, l), X(i + 1, l), Z(i + 1, l));
            raster.line(X(i + 1, r), Z(i + 1, r), X(i, r), Z(i, r));
          }
          raster.line(X(steps, l), Z(steps, l), X(steps, r), Z(steps, r));
          raster.line(X(0, r), Z(0, r), X(0, l), Z(0, l));
        }
      }
    }
  }

  dispose() {
    this.sheets = [];
    this.rasters = [];
  }
}
