/**
 * Wireframes of the colliders near the camera, for debugging. Rapier draws everything but
 * the terrain (its world-wide heightfield has millions of edges); the terrain is drawn
 * here as the R4 triangles of a patch around the camera.
 */
import { BufferAttribute, BufferGeometry, Color, Group, LineBasicMaterial, LineSegments } from 'three';
import { quadRect, rectDistance } from '../world/stream.js';

const LIFT = 0.05;                     // terrain lines are drawn this much above the terrain
const PATCH = 60;                       // metres from the camera to the edge of the terrain patch

const COLOURS = {
  building: 0xffb35c, barrier: 0xff5c8a, deck: 0x4fd1ff, kerb: 0xf6ff5c, prop: 0xc58cff, tree: 0x6dff8c, terrain: 0x6b7f8c,
  vehicle: 0xffffff, character: 0xffffff, other: 0xff3030,
};

export class DebugDraw {
  /**
   * @param {object} ctx
   * @param {object} o
   * @param {() => object} o.world Rapier world
   * @param {(collider: object) => object} o.tagOf
   * @param {Map} o.quads LOD0 quadrants of StaticColliders
   */
  constructor(ctx, { world, tagOf, quads }) {
    this.ctx = ctx;
    this.rapier = world;
    this.tagOf = tagOf;
    this.quads = quads;
    this.range = 120;
    this.group = new Group();
    this.group.name = 'physics';
    const material = () => new LineBasicMaterial({ vertexColors: true, toneMapped: false, transparent: true, opacity: 0.95 });
    this.static = this._lines(material());
    this.moving = this._lines(material());
    this.ground = this._lines(new LineBasicMaterial({ color: COLOURS.terrain, toneMapped: false }));
    this._key = '';
    this._patch = '';
    ctx.scene.add(this.group);
  }

  /** Refresh; call from `preRender`. Static lines are rebuilt only when something changed. */
  update() {
    const { x, z } = this.ctx.camera.position;
    const near = [];
    for (const [key, quad] of this.quads) {
      const r = quadRect(quad.tile, quad.q);
      if (rectDistance(x, z, r.x0, r.z0, r.x1, r.z1) <= this.range) near.push([key, quad]);
    }
    const key = near.map(([k, quad]) => k + ':' + quad.colliders.length).join();
    if (key !== this._key) {
      this._key = key;
      const bySource = new Map();
      for (const [, quad] of near) {
        for (const c of quad.colliders) bySource.set(c.handle, this.tagOf(c).source);
      }
      this._fill(this.static, (c) => bySource.has(c.handle), (c) => bySource.get(c.handle));
    }
    this._fill(this.moving, (c) => c.parent() !== null || this.tagOf(c).source === undefined, (c) => this.tagOf(c).kind);
    this._drawPatch(x, z);
  }

  dispose() {
    this.ctx.scene.remove(this.group);
    for (const l of [this.static, this.moving, this.ground]) {
      l.geometry.dispose();
      l.material.dispose();
    }
  }

  _lines(material) {
    const lines = new LineSegments(new BufferGeometry(), material);
    lines.frustumCulled = false;
    this.group.add(lines);
    return lines;
  }

  /** One Rapier debug pass per colour, so that every kind of collider can be told apart. */
  _fill(lines, accept, kindOf) {
    const kinds = new Set();
    this.rapier().forEachCollider((c) => { if (accept(c)) kinds.add(kindOf(c)); });
    const parts = [];
    let total = 0;
    for (const kind of kinds) {
      const { vertices } = this.rapier().debugRender(undefined, (c) => accept(c) && kindOf(c) === kind);
      parts.push([kind, vertices.slice()]);      // the next pass may reuse the memory
      total += vertices.length;
    }
    const position = new Float32Array(total);
    const colour = new Float32Array(total);
    const c = new Color();
    let at = 0;
    for (const [kind, vertices] of parts) {
      position.set(vertices, at);
      c.set(COLOURS[kind] || COLOURS.other);
      for (let i = 0; i < vertices.length; i += 3) c.toArray(colour, at + i);
      at += vertices.length;
    }
    this._replace(lines, { position, color: colour });
  }

  _drawPatch(x, z) {
    const { world } = this.ctx;
    const s = world.gridStep;
    const { xMin, zMin } = world.bounds;
    const clamp = (v, hi) => Math.min(Math.max(v, 0), hi);
    const i0 = clamp(Math.floor((x - xMin - PATCH) / s), world.gridW - 1);
    const i1 = clamp(Math.ceil((x - xMin + PATCH) / s), world.gridW - 1);
    const j0 = clamp(Math.floor((z - zMin - PATCH) / s), world.gridH - 1);
    const j1 = clamp(Math.ceil((z - zMin + PATCH) / s), world.gridH - 1);
    const key = [i0, i1, j0, j1].join();
    if (key === this._patch) return;
    this._patch = key;
    const p = [];
    const node = (i, j) => p.push(xMin + i * s, world.heightAt(xMin + i * s, zMin + j * s) + LIFT, zMin + j * s);
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        if (i < i1) { node(i, j); node(i + 1, j); }
        if (j < j1) { node(i, j); node(i, j + 1); }
        if (i < i1 && j < j1) { node(i, j + 1); node(i + 1, j); }
      }
    }
    this._replace(this.ground, { position: new Float32Array(p) });
  }

  _replace(lines, attributes) {
    lines.geometry.dispose();
    lines.geometry = new BufferGeometry();
    for (const [name, array] of Object.entries(attributes)) lines.geometry.setAttribute(name, new BufferAttribute(array, 3));
    lines.visible = attributes.position.length > 0;
  }
}
