/**
 * Terrain patches on the height grid (R4 diagonal, skirts) and the painter that turns the
 * `surf` polygons of a tile into a colour texture. `patchSize` and `writePatch` run in Node;
 * the painter needs a 2D canvas, which is only ever uploaded, never read back.
 */
import { CanvasTexture, Color, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace } from 'three';
import { pacer } from './writer.js';

/** Vertex and index counts of a square patch of n × n cells with skirts. */
export function patchSize(n) {
  return { vertices: (n + 1) * (n + 1) + 4 * (n + 1), indices: 6 * n * n + 24 * n };
}

/** Typed arrays for `vertices` / `indices` elements. */
export function patchArrays({ vertices, indices }) {
  return {
    position: new Float32Array(3 * vertices), normal: new Float32Array(3 * vertices), uv: new Float32Array(2 * vertices),
    index: new Uint32Array(indices), v: 0, i: 0,
  };
}

/** True when no height-grid node of a rectangle is land. */
export function allSea(world, x0, z0, size) {
  const { heightGrid, gridW, gridStep, bounds, manifest } = world;
  const zero = -manifest.grid.offset / manifest.grid.scale;
  const i0 = Math.round((x0 - bounds.xMin) / gridStep);
  const j0 = Math.round((z0 - bounds.zMin) / gridStep);
  const n = Math.round(size / gridStep);
  for (let j = j0; j <= j0 + n; j++) {
    for (let i = i0; i <= i0 + n; i++) if (heightGrid[i + j * gridW] >= zero) return false;
  }
  return true;
}

/**
 * Append a square patch to arrays made by `patchArrays`: vertices exactly on grid nodes,
 * cells split from (i, j+1) to (i+1, j) as in R4, a vertical skirt on all four sides.
 * @param {object} out
 * @param {object} world
 * @param {number} x0 @param {number} z0 north-west corner, on a grid node
 * @param {number} size metres
 * @param {number} step metres between vertices, a multiple of `world.gridStep`
 * @param {number} skirt depth in metres; on the border of the world it reaches below the sea
 * @param {(x: number, z: number) => [number, number]} uvOf
 */
export function writePatch(out, world, x0, z0, size, step, skirt, uvOf) {
  const { heightGrid, gridW, gridH, gridStep, bounds } = world;
  const { scale, offset } = world.manifest.grid;
  const n = Math.round(size / step);
  const m = Math.round(step / gridStep);
  if (n * step !== size || m * gridStep !== step) throw new RangeError(`terrain step ${step} does not fit ${size} m`);
  const i0 = Math.round((x0 - bounds.xMin) / gridStep);
  const j0 = Math.round((z0 - bounds.zMin) / gridStep);
  const H = (i, j) => heightGrid[Math.min(Math.max(i, 0), gridW - 1) + Math.min(Math.max(j, 0), gridH - 1) * gridW] * scale + offset;
  const d = Math.min(m, 5);
  const first = out.v;
  const put = (x, y, z, i, j) => {
    const nx = H(i - d, j) - H(i + d, j);
    const nz = H(i, j - d) - H(i, j + d);
    const ny = 2 * d * gridStep;
    const l = Math.hypot(nx, ny, nz);
    const p = 3 * out.v;
    out.position[p] = x;
    out.position[p + 1] = y;
    out.position[p + 2] = z;
    out.normal[p] = nx / l;
    out.normal[p + 1] = ny / l;
    out.normal[p + 2] = nz / l;
    const [s, t] = uvOf(x, z);
    out.uv[2 * out.v] = s;
    out.uv[2 * out.v + 1] = t;
    return out.v++;
  };
  for (let j = 0; j <= n; j++) {
    for (let i = 0; i <= n; i++) put(x0 + i * step, H(i0 + i * m, j0 + j * m), z0 + j * step, i0 + i * m, j0 + j * m);
  }
  const tri = (a, b, c) => {
    out.index[out.i++] = a;
    out.index[out.i++] = b;
    out.index[out.i++] = c;
  };
  const at = (i, j) => first + i + j * (n + 1);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      tri(at(i, j), at(i, j + 1), at(i + 1, j));
      tri(at(i, j + 1), at(i + 1, j + 1), at(i + 1, j));
    }
  }
  // Sides in the order that keeps the outside on the right: north, east, south, west.
  const sides = [(k) => [k, 0], (k) => [n, k], (k) => [n - k, n], (k) => [0, n - k]];
  const outer = [z0 <= bounds.zMin, x0 + size >= bounds.xMax, z0 + size >= bounds.zMax, x0 <= bounds.xMin];
  sides.forEach((side, s) => {
    const low = out.v;
    for (let k = 0; k <= n; k++) {
      const [i, j] = side(k);
      const y = H(i0 + i * m, j0 + j * m);
      put(x0 + i * step, outer[s] ? Math.min(y - skirt, -20) : y - skirt, z0 + j * step, i0 + i * m, j0 + j * m);
    }
    for (let k = 0; k < n; k++) {
      const a = at(...side(k));
      const b = at(...side(k + 1));
      tri(a, b, low + k + 1);
      tri(a, low + k + 1, low + k);
    }
  });
}

/** Paints surface colours into one reusable canvas. One instance per kind of job. */
export class SurfacePainter {
  /** @param {object} ctx @param {number} size canvas and texture size in pixels */
  constructor(ctx, size) {
    this.ctx = ctx;
    this.size = size;
    this.canvas = document.createElement('canvas');
    this.canvas.width = size;
    this.canvas.height = size;
    this.pen = this.canvas.getContext('2d', { alpha: false });
    this.patch = document.createElement('canvas');
    this.css = ctx.world.classes.surface.map((c) => c.color);
    this.bytes = this.css.map((hex) => {
      const c = new Color(hex);
      return [c.r, c.g, c.b].map((v) => Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)));
    });
  }

  /**
   * Generator: coarse cover underneath, `surf` polygons over it in painter's order.
   * @param {object} tile stream tile @param {number} x0 @param {number} z0 @param {number} span metres
   * @param {'polygons'|'grid'} mode 'grid' shows the raw 1 m cells of `world.surfaceAt`
   */
  * paint(tile, x0, z0, span, mode = 'polygons') {
    const { world } = this.ctx;
    const { pen, size } = this;
    const k = size / span;
    const due = pacer();
    pen.setTransform(1, 0, 0, 1, 0, 0);
    if (mode === 'grid') {
      yield* this._cells(span, (i, j) => world.surfaceAt(x0 + i + 0.5, z0 + j + 0.5), due);
      pen.imageSmoothingEnabled = false;
      pen.drawImage(this.patch, 0, 0, size, size);
      return;
    }
    // Every cover node owns the square of `gridStep` metres centred on it.
    const g = world.gridStep;
    const n = Math.round(span / g) + 1;
    yield* this._cells(n, (i, j) => world.coverAt(x0 + i * g, z0 + j * g), due);
    pen.imageSmoothingEnabled = true;
    pen.drawImage(this.patch, (-g / 2) * k, (-g / 2) * k, n * g * k, n * g * k);
    pen.setTransform(k, 0, 0, k, -x0 * k, -z0 * k);
    const s = tile.data.surf;
    pen.lineWidth = 0.12;                           // closes hairlines between abutting polygons
    for (let p = 0; p < s.count; p++) {
      const b = 4 * p;
      if (s.bbox[b] > x0 + span || s.bbox[b + 2] < x0 || s.bbox[b + 1] > z0 + span || s.bbox[b + 3] < z0) continue;
      pen.beginPath();
      for (let r = s.ringStart[p]; r < s.ringStart[p + 1]; r++) {
        for (let v = s.vertStart[r]; v < s.vertStart[r + 1]; v++) {
          if (v === s.vertStart[r]) pen.moveTo(s.xz[2 * v], s.xz[2 * v + 1]);
          else pen.lineTo(s.xz[2 * v], s.xz[2 * v + 1]);
        }
        pen.closePath();
      }
      pen.fillStyle = this.css[s.cls[p]];
      pen.strokeStyle = pen.fillStyle;
      pen.fill('evenodd');
      pen.stroke();
      if (due()) yield;
    }
  }

  * _cells(n, classOf, due) {
    this.patch.width = n;
    this.patch.height = n;
    const to = this.patch.getContext('2d');
    const image = to.createImageData(n, n);
    for (let j = 0, p = 0; j < n; j++) {
      for (let i = 0; i < n; i++, p += 4) {
        const c = this.bytes[classOf(i, j)];
        image.data[p] = c[0];
        image.data[p + 1] = c[1];
        image.data[p + 2] = c[2];
        image.data[p + 3] = 255;
      }
      if (due()) yield;
    }
    to.putImageData(image, 0, 0);
  }

  /** Upload the canvas now, so that it can be painted again. */
  texture() {
    const t = new CanvasTexture(this.canvas);
    t.flipY = false;
    t.colorSpace = SRGBColorSpace;
    t.generateMipmaps = true;
    t.minFilter = LinearMipmapLinearFilter;
    t.magFilter = LinearFilter;
    t.anisotropy = 4;
    this.ctx.renderer.initTexture(t);
    return t;
  }

  /** Free the canvases. */
  dispose() {
    this.canvas.width = 0;
    this.patch.width = 0;
  }
}
