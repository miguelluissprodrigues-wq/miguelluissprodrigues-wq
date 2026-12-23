/**
 * Debug overlays of `debugworld`: road graph, pedestrian graph, places, streaming state.
 * Each is one merged unlit mesh plus text sprites, built as a scheduler job for the
 * surroundings of the focus and rebuilt when the focus has moved.
 */
import {
  CanvasTexture, DoubleSide, Group, LinearFilter, Mesh, MeshBasicMaterial, SRGBColorSpace, Sprite, SpriteMaterial,
} from 'three';
import { Writer, pacer, rgb, shade } from './writer.js';

const RADIUS = 700;                                 // metres around the focus
const MOVE = 200;                                   // metres of focus movement that trigger a rebuild
const LABEL_RADIUS = 2500;

/** Colours by class name; the legend of docs/systems/debugworld.md. */
export const ROAD_COLOURS = {
  motorway: '#E0453A', motorwayLink: '#F08A6A', primary: '#F0952E', secondary: '#F2D03B', tertiary: '#B9E04A',
  unclassified: '#6FD08A', residential: '#5CC8F2', livingStreet: '#4F86F0', service: '#B58CF0', driveway: '#8D7BB0',
  parkingAisle: '#D98CE0', alley: '#8A6FA0', circuit: '#FF4FA0',
};
export const CONTROL_COLOURS = {
  free: '#3FD06A', yieldRight: '#9BE04A', giveWay: '#F2C230', stop: '#E5322B', signal: '#B04CF0', roundabout: '#30B8E8',
  end: '#5A5F63', noEntry: '#FFFFFF',
};
export const PATH_COLOURS = {
  pavement: '#48D1F5', crossing: '#FFFFFF', promenade: '#FFA44D', path: '#7ED957', steps: '#FF5FA2', beach: '#FFE066',
  plaza: '#C9A2FF', underpass: '#FF3B3B',
};
const LOD_COLOURS = ['#36E06C', '#FFB02E'];

function label(text, x, y, z, colour) {
  const canvas = document.createElement('canvas');
  const pen = canvas.getContext('2d');
  const font = '600 24px system-ui, sans-serif';
  pen.font = font;
  canvas.width = Math.min(512, Math.ceil(pen.measureText(text).width) + 20);
  canvas.height = 36;
  pen.font = font;
  pen.fillStyle = 'rgba(16, 28, 48, 0.82)';
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.fillStyle = colour;
  pen.fillRect(0, 0, 5, canvas.height);
  pen.fillStyle = '#FFFFFF';
  pen.textBaseline = 'middle';
  pen.fillText(text, 12, 19);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.generateMipmaps = false;
  map.minFilter = LinearFilter;
  const sprite = new Sprite(new SpriteMaterial({ map, depthTest: false, transparent: true, fog: false, sizeAttenuation: false, toneMapped: false }));
  sprite.position.set(x, y, z);
  sprite.center.set(0.5, 0);
  sprite.scale.set((canvas.width / 36) * 0.036, 0.036, 1);
  sprite.renderOrder = 50;
  return sprite;
}

export class Overlays {
  constructor(ctx, parent) {
    this.ctx = ctx;
    this.parent = parent;
    this.material = new MeshBasicMaterial({ vertexColors: true, fog: false, toneMapped: false, side: DoubleSide });
    this.items = new Map();                         // name → { group, x, z, stamp, busy }
    this.stamp = 0;                                 // counts tile and LOD changes
    this.builders = {
      roads: (w) => this._roads(w),
      paths: (w) => this._paths(w),
      places: (w, labels) => this._places(w, labels),
      tiles: (w, labels) => this._tiles(w, labels),
    };
  }

  /** @returns {Promise<void>} resolved when the overlay is in the scene (or gone) */
  async show(name, on) {
    if (!on) {
      const item = this.items.get(name);
      this.items.delete(name);
      if (item) this._clear(item);
      return;
    }
    if (this.items.has(name)) return;
    const item = { group: null, x: 0, z: 0, stamp: -1, busy: null };
    this.items.set(name, item);
    if (name === 'paths' && !this.ctx.world.paths) await this.ctx.world.loadPaths();
    await this._build(name, item);
  }

  /** Every frame: rebuild what no longer fits the focus. */
  update() {
    const { focus } = this.ctx.stream;
    for (const [name, item] of this.items) {
      if (item.busy || !item.group) continue;
      const moved = Math.hypot(focus.x - item.x, focus.z - item.z) > MOVE;
      if (moved || (name === 'tiles' && item.stamp !== this.stamp)) this._build(name, item);
    }
  }

  _build(name, item) {
    const { stream, scheduler } = this.ctx;
    item.x = stream.focus.x;
    item.z = stream.focus.z;
    item.stamp = this.stamp;
    const job = scheduler.add(() => this._job(name, item), { priority: 3, label: 'debugworld.overlay' });
    item.busy = job;
    const done = () => { item.busy = null; };
    job.then(done, done);
    return job;
  }

  * _job(name, item) {
    const w = new Writer();
    const labels = [];
    const due = pacer();
    for (const _ of this.builders[name](w, labels)) {
      if (due()) yield;
      if (this.items.get(name) !== item) return;
    }
    const group = new Group();
    group.name = 'overlay.' + name;
    const geometry = w.geometry();
    if (geometry) group.add(new Mesh(geometry, this.material));
    for (const l of labels) group.add(label(...l));
    this._clear(item);
    item.group = group;
    this.parent.add(group);
  }

  _clear(item) {
    if (!item.group) return;
    this.parent.remove(item.group);
    for (const o of item.group.children) {
      if (o.isSprite) {
        o.material.map.dispose();
        o.material.dispose();
      } else {
        o.geometry.dispose();
      }
    }
    item.group = null;
  }

  /** x, y, z triples along an edge, at most 8 m apart, `offset` metres right of it. */
  _line(graph, edge, offset = 0) {
    const { cum, vertStart, length } = graph.edges;
    const p = [0, 0, 0];
    const out = [];
    const put = (s) => {
      graph.pointAlong(edge, s, p, offset);
      out.push(p[0], graph.heightAlong(edge, s, offset), p[1]);
    };
    put(0);
    for (let v = vertStart[edge] + 1; v < vertStart[edge + 1]; v++) {
      const end = v === vertStart[edge + 1] - 1 ? length[edge] : cum[v];
      const n = Math.max(1, Math.ceil((end - cum[v - 1]) / 8));
      for (let k = 1; k <= n; k++) put(cum[v - 1] + ((end - cum[v - 1]) * k) / n);
    }
    return out;
  }

  * _roads(w) {
    const { roads, classes, ids } = this.ctx.world;
    const { x, z } = this.ctx.stream.focus;
    const e = roads.edges;
    const p = [0, 0, 0];
    const nodes = new Set();
    for (const edge of roads.edgesNear(x, z, RADIUS)) {
      const colour = rgb(ROAD_COLOURS[classes.roadClass[e.cls[edge]].name] || '#FFFFFF');
      w.ribbon(this._line(roads, edge), 0.9, colour, 0.6);
      if (e.flags[edge] & (1 << ids.edgeFlag.oneway)) {
        for (let s = Math.min(12, e.length[edge] / 2); s < e.length[edge]; s += 24) {
          roads.pointAlong(edge, s, p, 0);
          arrow(w, p[0], roads.heightAlong(edge, s) + 0.75, p[1], p[2], 1.6, shade(colour, 0.35));
        }
      }
      for (let dir = 0; dir < 2; dir++) {           // what a driver meets at each end, in the lane of travel
        const de = 2 * edge + dir;
        const back = Math.min(4, e.length[edge] * 0.3);
        const s = dir ? back : e.length[edge] - back;
        const side = (dir ? -1 : 1) * Math.max(0.9, e.width[edge] / 4);
        roads.pointAlong(edge, s, p, side);
        const c = rgb(CONTROL_COLOURS[classes.control[roads.controlAt(de)].name] || '#FF00FF');
        const y = roads.heightAlong(edge, s, side);
        w.cylinder(p[0], p[1], y + 0.6, y + 1.3, 0.55, 0.55, 6, c);
      }
      nodes.add(e.a[edge]).add(e.b[edge]);
      yield;
    }
    for (const n of nodes) {
      const [nx, nz] = [roads.nodes.xz[2 * n], roads.nodes.xz[2 * n + 1]];
      const de = roads.nodes.adjStart[n + 1] > roads.nodes.adjStart[n] ? roads.nodes.adj[roads.nodes.adjStart[n]] : -1;
      const y = de < 0 ? this.ctx.world.heightAt(nx, nz) : roads.heightAlong(de >> 1, de & 1 ? e.length[de >> 1] : 0);
      w.box(nx, y + 0.8, nz, 1, 0.5, 1, rgb('#101C30'));
      yield;
    }
  }

  * _paths(w) {
    const { paths, classes } = this.ctx.world;
    const { x, z } = this.ctx.stream.focus;
    for (const edge of paths.edgesNear(x, z, RADIUS)) {
      const colour = rgb(PATH_COLOURS[classes.pathKind[paths.edges.kind[edge]].name] || '#FFFFFF');
      w.ribbon(this._line(paths, edge), 0.45, colour, 0.5);
      for (const n of [paths.edges.a[edge], paths.edges.b[edge]]) {
        const s = n === paths.edges.a[edge] ? 0 : paths.edges.length[edge];
        w.box(paths.nodes.xz[2 * n], paths.heightAlong(edge, s) + 0.55, paths.nodes.xz[2 * n + 1], 0.7, 0.3, 0.7, shade(colour, 0.5));
      }
      yield;
    }
  }

  * _places(w, labels) {
    const { places, classes } = this.ctx.world;
    const { x, z } = this.ctx.stream.focus;
    const near = (s, i) => Math.hypot(s.xz[2 * i] - x, s.xz[2 * i + 1] - z) < LABEL_RADIUS;
    const post = (s, i, height, colour, text) => {
      const [px, py, pz] = [s.xz[2 * i], s.y[i], s.xz[2 * i + 1]];
      const c = rgb(colour);
      w.cylinder(px, pz, py, py + height, 0.2, 0.2, 4, c);
      if (s.heading) arrow(w, px, py + 0.4, pz, s.heading[i], 2.5, c);
      labels.push([text, px, py + height, pz, colour]);
    };
    const { anchors, landmarks } = places;
    for (let i = 0; i < anchors.count; i++) {
      if (near(anchors, i)) post(anchors, i, 9, '#FF5FA2', anchors.id[i]);
      yield;
    }
    for (let i = 0; i < landmarks.count; i++) {
      if (!near(landmarks, i)) continue;
      post(landmarks, i, 18, '#F2D03B', landmarks.name[i] || `${landmarks.id[i]} (${classes.landmarkKind[landmarks.kind[i]].name})`);
      yield;
    }
  }

  * _tiles(w, labels) {
    const { stream, world } = this.ctx;
    for (const tile of stream.active.values()) {
      for (let q = 0; q < 4; q++) {
        const r = stream.quadRect(tile, q);
        const lod = tile.qlod[q];
        const c = rgb(LOD_COLOURS[lod]);
        const e = 2;                                // inside the border, so that neighbours do not overlap
        const corners = [[r.x0 + e, r.z0 + e], [r.x0 + e, r.z1 - e], [r.x1 - e, r.z1 - e], [r.x1 - e, r.z0 + e], [r.x0 + e, r.z0 + e]];
        for (let k = 1; k < 5; k++) {
          const line = [];
          for (let s = 0; s <= 25; s++) {
            const px = corners[k - 1][0] + ((corners[k][0] - corners[k - 1][0]) * s) / 25;
            const pz = corners[k - 1][1] + ((corners[k][1] - corners[k - 1][1]) * s) / 25;
            line.push(px, Math.max(0, world.heightAt(px, pz)), pz);
          }
          w.ribbon(line, 2, c, 1);
        }
        const [cx, cz] = [(r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2];
        labels.push([`${tile.key}.${q}  LOD${lod}`, cx, Math.max(0, world.heightAt(cx, cz)) + 6, cz, LOD_COLOURS[lod]]);
        yield;
      }
    }
  }

  dispose() {
    for (const item of this.items.values()) this._clear(item);
    this.items.clear();
    this.material.dispose();
  }
}

/** Flat arrow head pointing along a compass heading. */
function arrow(w, x, y, z, heading, size, colour) {
  const [fx, fz] = [Math.sin(heading), -Math.cos(heading)];
  const at = (f, r) => [x + (fx * f - fz * r) * size, y, z + (fz * f + fx * r) * size];
  w.poly([at(1, 0), at(-0.6, -0.6), at(-0.6, 0.6)], colour);
}
