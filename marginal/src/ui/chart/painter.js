/**
 * Draws the coast as a nautical chart (GAME_DESIGN 7.5): sea with depth lines, land, beaches, parks, houses, streets, railway, coast line.
 * Used by the tile map and by the map page of the pause menu; the full map (`src/ui/map`) may use it, too: docs/systems/ui.md.
 *
 * Needs a world (`ctx.world`) and a 2D context, no DOM of its own. The work is a generator: it yields after each piece.
 */
export const INKS = {
  sea: '#F3EBD2', depth: 'rgba(31,78,140,.4)', land: '#E2E6D6', beach: '#EBD39C', park: '#CBD8B4', house: '#C4683F', casing: '#B9B4A4',
  road: '#FFFFFF', coast: '#1F4E8C', rail: '#1B1B1D',
};

const GREEN = ['lawn', 'forest', 'golf', 'pitch'];
const MAIN = ['motorway', 'motorwayLink', 'primary', 'secondary'];
const HIDDEN = ['driveway', 'parkingAisle'];
const NARROW = ['service', 'alley'];
/** Vertices between two yields. */
const SLICE = 1400;

const ringBox = (s, i) => {
  let x0 = Infinity; let z0 = Infinity; let x1 = -Infinity; let z1 = -Infinity;
  for (let v = s.vertStart[i]; v < s.vertStart[i + 1]; v++) {
    const x = s.xz[2 * v]; const z = s.xz[2 * v + 1];
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z;
  }
  return [x0, z0, x1, z1];
};

const boxesOf = new WeakMap();
/** Bounding boxes of the runs of a section, made once. */
function boxes(section) {
  let list = boxesOf.get(section);
  if (!list) {
    list = Array.from({ length: section.vertStart.length - 1 }, (_, i) => ringBox(section, i));
    boxesOf.set(section, list);
  }
  return list;
}

const meets = (b, a) => b[0] < a.x1 && b[2] > a.x0 && b[1] < a.z1 && b[3] > a.z0;

function trace(path, xz, from, to, close) {
  path.moveTo(xz[2 * from], xz[2 * from + 1]);
  for (let v = from + 1; v < to; v++) path.lineTo(xz[2 * v], xz[2 * v + 1]);
  if (close) path.closePath();
}

export class Painter {
  /** @param {object} world ctx.world */
  constructor(world) {
    this.world = world;
    const { surface, roadClass } = world.classes;
    const ids = (list, names) => new Set(names.map((n) => list.findIndex((c) => c.name === n)).filter((i) => i >= 0));
    this._green = ids(surface, GREEN);
    this._water = ids(surface, ['water']);
    this._main = ids(roadClass, MAIN);
    this._hidden = ids(roadClass, HIDDEN);
    this._narrow = ids(roadClass, NARROW);
    /** The sea chart, or null until `load` has it. */
    this.chart = null;
  }

  /** Fetch the coast, beaches and depths (cached by the world). */
  async load() {
    this.chart ??= await this.world.loadChart();
    return this.chart;
  }

  /**
   * Paint a square of the world, north up, over the whole canvas.
   * @param {CanvasRenderingContext2D} g
   * @param {object} o
   * @param {number} o.x @param {number} o.z centre, metres
   * @param {number} o.halfX @param {number} [o.halfZ] metres from the centre to the edges
   * @param {number} o.scale metres per design px: the widths of lines are in design px
   * @param {Iterable<{ data: object }>} [o.tiles] loaded tiles for houses and parks (`ctx.stream.active.values()`)
   * @param {boolean} [o.minor] small streets, too (default true)
   * @returns {Generator} run it as a job
   */
  * paint(g, { x, z, halfX, halfZ = halfX, scale, tiles = [], minor = true }) {
    const { canvas } = g;
    const k = canvas.width / (2 * halfX);                       // canvas px per metre
    const area = { x0: x - halfX, x1: x + halfX, z0: z - halfZ, z1: z + halfZ };
    const inWorld = () => g.setTransform(k, 0, 0, k, -area.x0 * k, -area.z0 * k);
    const px = scale;                                           // metres of one design px
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.fillStyle = this.chart ? INKS.sea : INKS.land;
    g.fillRect(0, 0, canvas.width, canvas.height);
    inWorld();
    g.lineJoin = 'round';
    g.lineCap = 'round';
    if (this.chart) {
      this._depth(g, area, px);
      this._rings(g, this.chart.land, area, INKS.land);
      yield;
      this._rings(g, this.chart.beach, area, INKS.beach);
      yield;
    }
    const near = [...tiles].filter((t) => t.data && !t.data.empty && t.x0 < area.x1 + 60 && t.x1 > area.x0 - 60 && t.z0 < area.z1 + 60 && t.z1 > area.z0 - 60);
    for (const t of near) yield* this._parks(g, t.data.surf);
    for (const t of near) yield* this._houses(g, t.data.bld, area);
    yield* this._roads(g, area, px, minor);
    this._rail(g, area, px);
    if (this.chart) this._coast(g, area, px);
    g.setTransform(1, 0, 0, 1, 0, 0);
  }

  _rings(g, s, area, ink) {
    const path = new Path2D();
    const list = boxes(s);
    for (let i = 0; i < list.length; i++) if (meets(list[i], area)) trace(path, s.xz, s.vertStart[i], s.vertStart[i + 1], true);
    g.fillStyle = ink;
    g.fill(path);
  }

  _depth(g, area, px) {
    const s = this.chart.depth;
    const path = new Path2D();
    const list = boxes(s);
    for (let i = 0; i < list.length; i++) if (s.level[i] >= -10.5 && meets(list[i], area)) trace(path, s.xz, s.vertStart[i], s.vertStart[i + 1], false);
    g.strokeStyle = INKS.depth;
    g.lineWidth = px;
    g.stroke(path);
  }

  /** The coast is the edge of the land, but not where the map itself ends. */
  _coast(g, area, px) {
    const { land } = this.chart;
    const { xMin, xMax, zMin, zMax } = this.world.bounds;
    const path = new Path2D();
    const edge = (x0, z0, x1, z1) => (Math.abs(x0 - x1) < 0.5 && (Math.abs(x0 - xMin) < 1 || Math.abs(x0 - xMax) < 1)) || (Math.abs(z0 - z1) < 0.5 && (Math.abs(z0 - zMin) < 1 || Math.abs(z0 - zMax) < 1));
    const list = boxes(land);
    for (let i = 0; i < list.length; i++) {
      if (!meets(list[i], area)) continue;
      const from = land.vertStart[i]; const n = land.vertStart[i + 1] - from;
      let pen = false;
      for (let v = 0; v < n; v++) {
        const a = from + v; const b = from + ((v + 1) % n);
        const x0 = land.xz[2 * a]; const z0 = land.xz[2 * a + 1]; const x1 = land.xz[2 * b]; const z1 = land.xz[2 * b + 1];
        const out = edge(x0, z0, x1, z1) || Math.max(x0, x1) < area.x0 || Math.min(x0, x1) > area.x1 || Math.max(z0, z1) < area.z0 || Math.min(z0, z1) > area.z1;
        if (out) { pen = false; continue; }
        if (!pen) path.moveTo(x0, z0);
        path.lineTo(x1, z1);
        pen = true;
      }
    }
    g.strokeStyle = INKS.coast;
    g.lineWidth = 1.5 * px;
    g.stroke(path);
  }

  * _parks(g, s) {
    if (!s?.count) return;
    for (const [set, ink] of [[this._green, INKS.park], [this._water, INKS.sea]]) {
      const path = new Path2D();
      let n = 0; let any = false;
      for (let i = 0; i < s.count; i++) {
        if (!set.has(s.cls[i])) continue;
        any = true;
        for (let r = s.ringStart[i]; r < s.ringStart[i + 1]; r++) { trace(path, s.xz, s.vertStart[r], s.vertStart[r + 1], true); n += s.vertStart[r + 1] - s.vertStart[r]; }
        if (n > SLICE) { n = 0; yield; }
      }
      if (any) { g.fillStyle = ink; g.fill(path); yield; }
    }
  }

  * _houses(g, s, area) {
    if (!s?.count) return;
    let path = new Path2D(); let n = 0;
    const flush = () => { g.fillStyle = INKS.house; g.fill(path); path = new Path2D(); n = 0; };
    for (let i = 0; i < s.count; i++) {
      const first = s.vertStart[s.ringStart[i]];
      const x = s.xz[2 * first]; const z = s.xz[2 * first + 1];
      if (x < area.x0 - 60 || x > area.x1 + 60 || z < area.z0 - 60 || z > area.z1 + 60) continue;
      for (let r = s.ringStart[i]; r < s.ringStart[i + 1]; r++) { trace(path, s.xz, s.vertStart[r], s.vertStart[r + 1], true); n += s.vertStart[r + 1] - s.vertStart[r]; }
      if (n > SLICE) { flush(); yield; }
    }
    if (n) { flush(); yield; }
  }

  * _roads(g, area, px, minor) {
    const { roads } = this.world;
    const { edges } = roads;
    const list = roads.edgesNear((area.x0 + area.x1) / 2, (area.z0 + area.z1) / 2, Math.hypot(area.x1 - area.x0, area.z1 - area.z0) / 2);
    yield;
    const sets = [new Path2D(), new Path2D(), new Path2D()];                 // main, others, lanes and yards
    let n = 0;
    for (const e of list) {
      const c = edges.cls[e];
      if (this._hidden.has(c)) continue;
      const which = this._main.has(c) ? 0 : this._narrow.has(c) ? 2 : 1;
      if (which && !minor) continue;
      trace(sets[which], edges.xz, edges.vertStart[e], edges.vertStart[e + 1], false);
      n += edges.vertStart[e + 1] - edges.vertStart[e];
      if (n > SLICE * 2) { n = 0; yield; }
    }
    const width = [4, 2, 1.2];
    for (const casing of [true, false]) {
      g.strokeStyle = casing ? INKS.casing : INKS.road;
      for (let i = 2; i >= 0; i--) {
        if (i && !minor) continue;
        g.lineWidth = (width[i] + (casing ? 2 : 0)) * px;
        g.stroke(sets[i]);
        yield;
      }
    }
  }

  _rail(g, area, px) {
    const { rail } = this.world.roads;
    if (!rail?.count) return;
    const path = new Path2D();
    const list = boxes(rail);
    let any = false;
    for (let i = 0; i < list.length; i++) if (meets(list[i], area)) { any = true; trace(path, rail.xz, rail.vertStart[i], rail.vertStart[i + 1], false); }
    if (!any) return;
    g.lineCap = 'butt';
    g.strokeStyle = INKS.rail;
    g.lineWidth = 2.6 * px;
    g.stroke(path);
    g.strokeStyle = '#fff';
    g.lineWidth = 1.4 * px;
    g.setLineDash([5 * px, 5 * px]);
    g.stroke(path);
    g.setLineDash([]);
    g.lineCap = 'round';
  }
}
