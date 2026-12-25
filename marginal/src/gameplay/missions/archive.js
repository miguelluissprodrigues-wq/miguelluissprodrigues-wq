/** The tiles of the coast: eight small posts with a picture, a sheet to read, and what has been read. One mesh, one draw call, one canvas of 384 × 256. */
import { BoxGeometry, CanvasTexture, Mesh, PlaneGeometry, SRGBColorSpace } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ARCHIVE } from '../../content/missions/archive.js';
import { resolve } from './spots.js';

const INK = ['#1F4E8C', '#8FB3E8', '#DCE8F6'];

/** One picture on a tile ground, `w` × `w · 4 / 3` px at (x, y). */
export function paint(c, item, x, y, w) {
  const k = w / 96; const at = (p, i) => [x + p[i] * k, y + p[i + 1] * k]; c.save();
  c.fillStyle = '#F6F4EA'; c.fillRect(x, y, w, (w * 4) / 3); c.lineJoin = 'round'; c.strokeStyle = INK[0]; c.lineWidth = 1.7 * k; c.strokeRect(x + 5 * k, y + 5 * k, w - 10 * k, (w * 4) / 3 - 10 * k);
  c.fillStyle = INK[0]; for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { c.beginPath(); c.arc(x + (5 + i * 86) * k, y + (5 + j * 118) * k, 7 * k, 0, 7); c.fill(); }
  const path = (p) => { c.beginPath(); c.moveTo(...at(p, 0)); for (let i = 2; i < p.length; i += 2) c.lineTo(...at(p, i)); };
  item.draw({
    line(p) { path(p); c.stroke(); }, fill(p, tone = 0) { path(p); c.closePath(); c.fillStyle = INK[tone]; c.fill(); }, disc(a, b, r, tone = 0) { c.beginPath(); c.arc(x + a * k, y + b * k, r * k, 0, 7); c.fillStyle = INK[tone]; c.fill(); c.stroke(); },
    waves(b) { c.beginPath(); for (let i = 0; i <= 72; i += 2) c.lineTo(x + (12 + i) * k, y + (b + Math.sin(i * 0.52) * 2.2) * k); c.stroke(); },
  });
  c.restore();
}

export class Archive {
  constructor(ctx, screen) { Object.assign(this, { ctx, screen }); this.done = new Set(); this.offs = []; this.spots = new Map(); this.busy = false; }

  init() {
    const { ctx } = this; const { world } = ctx;
    this.list = ARCHIVE.filter((q) => world.anchor(q.at.anchor));
    for (const q of this.list) {
      const s = resolve(world, { ...q.at, loose: false }); const p = { x: s.x, y: world.heightAt(s.x, s.z), z: s.z, heading: s.heading }; this.spots.set(q.id, p);
      this.offs.push(ctx.systems.player.interactables.add({ position: p, radius: 2, height: 4, prompt: 'missions.archive.read', onUse: () => this.read(q.id), enabled: () => !this.busy }));
    }
    if (ctx.gfx && this.list.length) this.build();
    // Which ground is clear only the tile knows: the post moves there once, when it is loaded.
    ctx.events.on('tile:enter', () => this.settle()); this.settle();
  }

  settle() { let moved = false; const { world } = this.ctx; for (const q of this.list) { const p = this.spots.get(q.id); if (p.set) continue; const t = world.tileAt(p.x, p.z); if (!world.getTile(t.ix, t.iz)) continue; const s = resolve(world, q.at); Object.assign(p, { x: s.x, z: s.z, y: world.heightAt(s.x, s.z), set: true }); moved = true; } if (moved && this.mesh) this.place(); }

  build() {
    const canvas = document.createElement('canvas'); canvas.width = 384; canvas.height = 256; const c = canvas.getContext('2d'); this.list.forEach((q, i) => paint(c, q, (i % 4) * 96, Math.floor(i / 4) * 128, 96));
    const map = new CanvasTexture(canvas); map.colorSpace = SRGBColorSpace; map.anisotropy = 4; map.onUpdate = () => { canvas.width = canvas.height = 0; map.onUpdate = null; }; this.map = map;
    // A leaning stone with the picture on both sides; the stone takes the plain ground between two lines of the first picture.
    const parts = this.list.map((q, i) => {
      const stone = new BoxGeometry(0.62, 0.95, 0.14); stone.translate(0, 0.475, 0); const uv = stone.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, 9 / 384, 1 - 60 / 256);
      const face = new PlaneGeometry(0.54, 0.72); face.translate(0, 0.54, 0.075); const f = face.attributes.uv; for (let k = 0; k < f.count; k++) f.setXY(k, ((i % 4) + 0.01 + f.getX(k) * 0.98) / 4, 1 - (Math.floor(i / 4) + 0.01 + (1 - f.getY(k)) * 0.98) / 2);
      // The same on its back, for who comes from there.
      const back = face.clone().rotateY(Math.PI); const g = mergeGeometries([stone, face, back]); stone.dispose(); face.dispose(); back.dispose(); return g;
    });
    this.each = parts[0].attributes.position.count; this.geometry = mergeGeometries(parts); this.shape = this.geometry.attributes.position.array.slice(); this.normals = this.geometry.attributes.normal.array.slice(); for (const g of parts) g.dispose();
    this.material = this.ctx.gfx.registerMaterial(this.ctx.gfx.litMaterial({ map, roughness: 0.35 })); this.mesh = new Mesh(this.geometry, this.material); this.mesh.name = 'missions.tiles'; this.mesh.castShadow = true; this.mesh.frustumCulled = false; this.place(); this.ctx.scene.add(this.mesh);
  }

  /** Numbers near 0 round the first post: the float positions of a phone are exact there only; far posts are off by under a millimetre. */
  place() {
    const p = this.geometry.attributes.position; const n = this.geometry.attributes.normal;
    this.list.forEach((q, i) => {
      const s = this.spots.get(q.id); const sin = Math.sin(-s.heading + Math.PI); const cos = Math.cos(-s.heading + Math.PI);
      for (let k = i * this.each; k < (i + 1) * this.each; k++) { const x = this.shape[3 * k]; const z = this.shape[3 * k + 2]; p.setXYZ(k, s.x + x * cos + z * sin, s.y - 0.05 + this.shape[3 * k + 1], s.z - x * sin + z * cos); const a = this.normals[3 * k]; const b = this.normals[3 * k + 2]; n.setXYZ(k, a * cos + b * sin, this.normals[3 * k + 1], -a * sin + b * cos); }
    });
    p.needsUpdate = n.needsUpdate = true;
  }

  async read(id) {
    if (this.busy) return; const item = this.list.find((q) => q.id === id); if (!item) throw new RangeError('no such tile: ' + id);
    this.busy = true; const { ctx } = this; const { player, ui, audio } = ctx.systems; const release = player.lock('missions.read'); const fresh = !this.done.has(id); this.done.add(id); const vars = { n: this.done.size, of: ARCHIVE.length };
    const canvas = document.createElement('canvas'); canvas.width = 288; canvas.height = 384; paint(canvas.getContext('2d'), item, 0, 0, 288); audio?.play?.('ui.confirm');
    try { await this.screen.read({ title: `missions.archive.${id}.title`, text: `missions.archive.${id}.text`, count: ctx.t('missions.archive.count', vars) }, canvas); } finally { this.busy = false; release(); canvas.width = canvas.height = 0; }
    if (!fresh) return;
    ctx.events.emit('mission:tile', { id, read: this.done.size, of: ARCHIVE.length }); ui?.notify({ text: this.done.size === ARCHIVE.length ? 'missions.archive.all' : 'missions.archive.note', vars, kind: 'info' });
    return this.done.size === ARCHIVE.length;
  }

  dispose() { for (const o of this.offs) o.remove(); this.mesh?.removeFromParent(); this.geometry?.dispose(); this.material?.dispose(); this.map?.dispose(); }
}
