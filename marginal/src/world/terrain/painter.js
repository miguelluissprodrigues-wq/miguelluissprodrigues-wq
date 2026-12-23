/**
 * Surface maps on the GPU (DESIGN 6.4): `MapStore` holds the layers of one map size, `Painter` turns the `surf`
 * polygons of a tile into coverage layers. Two opaque canvases are painted, uploaded and merged into one RGBA8
 * layer with its mip chain by GPU copy passes; no canvas is ever read back.
 */
import {
  CanvasTexture, ClampToEdgeWrapping, GLSL3, LinearFilter, LinearMipmapLinearFilter, Mesh, NoBlending, NoColorSpace,
  OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, WebGLArrayRenderTarget,
} from 'three';
import { Pool, familyTable, toTexel } from './maps.js';

const COPY_VERTEX = 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }';
const COPY_FRAGMENT = `
precision highp float;
uniform sampler2D uFirst;
uniform sampler2D uSecond;
uniform int uLevel;
out vec4 outColor;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  outColor = vec4(texelFetch(uFirst, p, uLevel).rgb, texelFetch(uSecond, p, uLevel).r);
}`;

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
      wrapS: ClampToEdgeWrapping, wrapT: ClampToEdgeWrapping, anisotropy: 4, colorSpace: NoColorSpace,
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

/** One pair of canvases with their staging textures. */
class Sheet {
  constructor(ctx, size) {
    this.ctx = ctx;
    this.size = size;
    this.busy = false;
    this.pens = [0, 1].map(() => {
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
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
    this.label = `terrain.sheet.${size}.${Sheet.count++}`;
    ctx.gfx.track(this.label, 2 * layerBytes(size));
  }

  dispose() {
    for (const t of this.textures) t.dispose();
    for (const { canvas } of this.pens) {            // iOS counts canvases until they are empty
      canvas.width = 0;
      canvas.height = 0;
    }
    this.ctx.gfx.untrack(this.label);
  }
}
Sheet.count = 0;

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
      uniforms: { uFirst: { value: null }, uSecond: { value: null }, uLevel: { value: 0 } },
    });
    this.scene = new Scene();
    const quad = new Mesh(new PlaneGeometry(2, 2), this.material);
    quad.frustumCulled = false;
    this.scene.add(quad);
    this.quad = quad;
    this.camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
    /** Milliseconds of the last map: canvas work, uploads, copies. */
    this.times = { paint: 0, upload: 0, copy: 0, polygons: 0 };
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
    const [one, two] = sheet.pens;
    const [ox, oz] = [x0, z0].map((from) => toTexel(0, from, span, margin, size));
    const k = toTexel(1, 0, span, margin, size) - toTexel(0, 0, span, margin, size);
    const wx = x0 - margin;
    const wz = z0 - margin;
    const far = span + margin;
    const spent = { paint: 0, upload: 0, copy: 0, polygons: 0 };
    let t = performance.now();
    const due = () => performance.now() - t > 1.5;
    const pause = () => { spent.paint += performance.now() - t; };
    try {
      for (const pen of sheet.pens) pen.setTransform(1, 0, 0, 1, 0, 0);
      this._cover(sheet, wx, wz, span + 2 * margin);
      for (const pen of sheet.pens) {
        pen.setTransform(k, 0, 0, k, ox, oz);
        pen.lineWidth = 0.1;                        // closes hairlines between abutting polygons
        pen.lineJoin = 'round';
      }
      const s = tile.data.surf;
      for (let p = 0; p < s.count; p++) {
        const b = 4 * p;
        if (s.bbox[b] > x0 + far || s.bbox[b + 2] < wx || s.bbox[b + 1] > z0 + far || s.bbox[b + 3] < wz) continue;
        const path = new Path2D();
        for (let r = s.ringStart[p]; r < s.ringStart[p + 1]; r++) {
          const end = s.vertStart[r + 1];
          let v = s.vertStart[r];
          path.moveTo(s.xz[2 * v], s.xz[2 * v + 1]);
          for (v++; v < end; v++) path.lineTo(s.xz[2 * v], s.xz[2 * v + 1]);
          path.closePath();
        }
        const fill = this.fill[s.cls[p]];
        one.fillStyle = fill[0];
        one.strokeStyle = fill[0];
        one.fill(path, 'evenodd');
        one.stroke(path);
        two.fillStyle = fill[1];
        two.strokeStyle = fill[1];
        two.fill(path, 'evenodd');
        two.stroke(path);
        spent.polygons++;
        if (due()) {
          pause();
          yield;
          t = performance.now();
        }
      }
      if (this.wear) this._tracks(one, wx, wz, span + 2 * margin);
      pause();
      yield;
      const { renderer } = this.ctx;
      for (const texture of sheet.textures) {      // at most 4.2 MB each, one per slice
        t = performance.now();
        texture.needsUpdate = true;
        renderer.initTexture(texture);
        spent.upload += performance.now() - t;
        yield;
      }
      t = performance.now();
      for (let level = 0; level < store.levels; level++) {
        this._merge(sheet, store, layer, level);
        if (due()) {
          spent.copy += performance.now() - t;
          yield;
          t = performance.now();
        }
      }
      spent.copy += performance.now() - t;
      this.times = spent;
    } finally {
      sheet.busy = false;
    }
  }

  /** One mip level of the two staging textures into the layer. */
  _merge(sheet, store, layer, level) {
    const { renderer } = this.ctx;
    const { uniforms } = this.material;
    uniforms.uFirst.value = sheet.textures[0];
    uniforms.uSecond.value = sheet.textures[1];
    uniforms.uLevel.value = level;
    const { target, size } = store;
    const before = renderer.getRenderTarget();
    const { autoClear } = renderer;
    renderer.autoClear = false;
    target.viewport.set(0, 0, size >> level, size >> level);
    renderer.setRenderTarget(target, layer, level);
    renderer.render(this.scene, this.camera);
    renderer.autoClear = autoClear;
    renderer.setRenderTarget(before);
  }

  /** Coarse cover underneath: every node owns the square of `gridStep` metres centred on it. */
  _cover(sheet, wx, wz, extent) {
    const { world } = this.ctx;
    const g = world.gridStep;
    const { xMin, zMin } = world.bounds;
    const i0 = Math.floor((wx - xMin) / g);
    const j0 = Math.floor((wz - zMin) / g);
    const n = Math.ceil(extent / g) + 2;
    const { patch, table } = this;
    if (patch.width !== n) {
      patch.width = n;
      patch.height = n;
    }
    const to = patch.getContext('2d');
    const k = sheet.size / extent;
    sheet.pens.forEach((pen, c) => {
      const image = to.createImageData(n, n);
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
      pen.globalCompositeOperation = 'source-over';
      pen.fillStyle = '#000';
      pen.fillRect(0, 0, sheet.size, sheet.size);
      if (!any) return;
      to.putImageData(image, 0, 0);
      pen.imageSmoothingEnabled = true;
      pen.drawImage(patch, (xMin + (i0 - 0.5) * g - wx) * k, (zMin + (j0 - 0.5) * g - wz) * k, n * g * k, n * g * k);
    });
  }

  /**
   * Wheel tracks: strokes along both wheel paths of every lane that multiply the road channel by a few per
   * cent. The shader reads the shortfall inside a carriageway as wear.
   */
  _tracks(pen, wx, wz, extent) {
    const { roads } = this.ctx.world;
    if (!roads) return;
    const e = roads.edges;
    const near = roads.edgesNear(wx + extent / 2, wz + extent / 2, extent * 0.71);
    pen.save();
    pen.globalCompositeOperation = 'multiply';
    pen.lineCap = 'butt';
    const at = [0, 0, 0];
    // One path for all lanes: where lanes cross in a junction the strokes do not add up.
    const tracks = new Path2D();
    const inside = (x, z) => x > wx - 8 && x < wx + extent + 8 && z > wz - 8 && z < wz + extent + 8;
    for (const edge of near) {
      const length = e.length[edge];
      const steps = Math.max(1, Math.ceil(length / 6));
      for (let de = 2 * edge; de < 2 * edge + 2; de++) {
        for (let lane = 0; lane < roads.laneCount(de); lane++) {
          const o = roads.laneOffset(de, lane);
          for (const wheel of [-0.78, 0.78]) {
            let down = false;
            for (let i = 0; i <= steps; i++) {
              roads.pointAlong(edge, (length * i) / steps, at, o + wheel);
              if (!inside(at[0], at[1])) down = false;
              else if (down) tracks.lineTo(at[0], at[1]);
              else {
                tracks.moveTo(at[0], at[1]);
                down = true;
              }
            }
          }
        }
      }
    }
    for (const [width, value] of WEAR) {
      pen.lineWidth = width;
      pen.strokeStyle = `rgb(${value},255,255)`;
      pen.stroke(tracks);
    }
    pen.restore();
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
