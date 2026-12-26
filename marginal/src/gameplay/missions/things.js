/** Small things that a step puts down (`things`), built of boxes and rings with their colour in the corners. Metres, origin at the foot. Nothing here is of a real make. Their names: `names.js`. */
import { BoxGeometry, BufferAttribute, CylinderGeometry, SphereGeometry, TorusGeometry } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const paint = (g, hex) => { const n = g.attributes.position.count; const c = new Float32Array(n * 3); const rgb = [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255].map((v) => (v / 255) ** 2.2); for (let i = 0; i < n; i++) c.set(rgb, 3 * i); g.setAttribute('color', new BufferAttribute(c, 3)); g.deleteAttribute('uv'); return g; };
const at = (g, x, y, z) => g.translate(x, y, z);
const box = (w, h, d, x, y, z, hex) => paint(at(new BoxGeometry(w, h, d), x, y, z), hex);
const tube = (r0, r1, h, x, y, z, hex, n = 16) => paint(at(new CylinderGeometry(r0, r1, h, n), x, y, z), hex);

const chair = (x, y, z, hex) => [box(0.42, 0.04, 0.4, x, y + 0.45, z, hex), box(0.42, 0.42, 0.03, x, y + 0.68, z + 0.19, hex), ...[-0.18, 0.18].flatMap((a) => [-0.17, 0.17].map((b) => box(0.035, 0.45, 0.035, x + a, y + 0.225, z + b, 0x6B4A30)))];

const THINGS = {
  /** A round biscuit tin on its side, its lid beside it, and what was in it: notes on top, newspaper under them. */
  tin: () => {
    const shell = new CylinderGeometry(0.13, 0.13, 0.12, 20, 1, true); shell.rotateX(Math.PI / 2); const lid = new CylinderGeometry(0.135, 0.135, 0.025, 20); const parts = [paint(at(shell, 0, 0.13, 0), 0x9A2F2A), paint(at(lid, 0.34, 0.013, 0.12), 0xC9A24A), paint(at(new CylinderGeometry(0.125, 0.125, 0.01, 20).rotateX(Math.PI / 2), 0, 0.13, 0.055), 0xB9B4A6)];
    const spill = [[0, -0.16, 0.2, 0xD8D3C4], [0.1, -0.28, 0.9, 0xCFCABB], [-0.12, -0.3, -0.4, 0xD8D3C4], [0.02, -0.4, 0.4, 0xC7C2B4], [-0.2, -0.17, 1.2, 0x7E9A78], [0.16, -0.15, -0.7, 0x7E9A78], [0.22, -0.38, 0.1, 0xD8D3C4], [-0.06, -0.24, 2, 0xA0785A]];
    spill.forEach(([x, z, turn, hex], i) => { const g = new BoxGeometry(0.15, 0.012, 0.075); g.rotateY(turn); parts.push(paint(at(g, x, 0.008 + i * 0.002, z), hex)); }); return parts;
  },
  hat: () => [tube(0.19, 0.19, 0.012, 0, 0.42, 0, 0x2B2A2E, 24), tube(0.095, 0.11, 0.11, 0, 0.48, 0, 0x2B2A2E, 20), tube(0.112, 0.113, 0.025, 0, 0.44, 0, 0x15151A, 20), box(0.6, 0.42, 0.5, 0, 0.21, 0, 0xB9B09A)],
  coat: () => [box(0.7, 0.42, 0.5, 0, 0.21, 0, 0xB3AA94), box(0.5, 0.06, 0.4, 0, 0.45, 0, 0x4B4A45), box(0.44, 0.05, 0.3, 0.02, 0.5, 0.02, 0x55534D), box(0.12, 0.04, 0.42, -0.24, 0.49, 0.05, 0x44433E)],
  letter: () => [box(0.6, 0.42, 0.5, 0, 0.21, 0, 0xB9B09A), box(0.24, 0.006, 0.12, 0, 0.424, 0, 0xF7F3E6), box(0.09, 0.05, 0.07, 0.1, 0.45, 0, 0x7D7768)],
  /** The chairs of the procession, stacked on the pavement. */
  chairs: () => [[-0.6, 0, 0, 0xC79A5E], [-0.6, 0.12, 0, 0xB88A50], [-0.6, 0.24, 0, 0xC79A5E], [0.05, 0, 0.1, 0xB88A50], [0.05, 0.12, 0.1, 0xC79A5E], [0.7, 0, -0.05, 0xC79A5E]].flatMap((q) => chair(...q)),
  /** A rubber tender with its small engine, the bow to the sea. */
  tender: () => {
    const grey = 0x5E6468; const side = (x) => { const g = new CylinderGeometry(0.2, 0.2, 2, 14); g.rotateX(Math.PI / 2); return paint(at(g, x, 0.24, 0.25), grey); }; const bow = new TorusGeometry(0.5, 0.2, 12, 20, Math.PI); bow.rotateX(-Math.PI / 2);
    const cap = (x) => { const g = new SphereGeometry(0.2, 12, 8); return paint(at(g, x, 0.24, 1.25), 0x3A3F42); };
    return [side(-0.5), side(0.5), paint(at(bow, 0, 0.24, -0.75), grey), cap(-0.5), cap(0.5), box(0.9, 0.05, 2, 0, 0.1, 0.2, 0x8C8370), box(0.9, 0.3, 0.05, 0, 0.27, 1.12, 0x6B4A30), box(0.95, 0.04, 0.2, 0, 0.36, 0.2, 0xB88A50), box(0.22, 0.32, 0.3, 0, 0.58, 1.26, 0x8E3B34), box(0.09, 0.4, 0.1, 0, 0.22, 1.28, 0x2A2F35)];
  },
};

/** @param {string} name @returns {import('three').BufferGeometry} */
export function thingGeometry(name) { const parts = THINGS[name]().map((g) => (g.index ? g.toNonIndexed() : g)); const out = mergeGeometries(parts); for (const p of parts) p.dispose(); return out; }
