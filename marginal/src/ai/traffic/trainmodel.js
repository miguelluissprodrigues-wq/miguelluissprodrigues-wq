/**
 * The train as a picture: one carriage with a cab and one without, instanced, in a livery of our own (cream over cobalt, a
 * terracotta line). Metres; origin on the rails' formation level in the middle of the carriage, forward −Z.
 */
import { BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Matrix4, Object3D } from 'three';
import { TRAIN } from './train.js';

const L = 19.1;
const RAIL = 0.28;                     // top of the rails above the formation level
const FLOOR = 0.95;
const CREAM = 0xE9E4D4; const COBALT = 0x1F4E8C; const LINE = 0xC4683F; const ROOF = 0x9AA0A3; const DARK = 0x23262A; const GLASS = 0x10161B; const DOOR = 0x2E7F86;
const GLOW = { none: 0, window: 1, front: 2, board: 3 };

class Builder {
  constructor() { this.p = []; this.c = []; this.g = []; this.n = []; this.color = new Color(); }

  quad(a, b, c, d, hex, glow = 0) {
    this.color.setHex(hex);
    const ux = b[0] - a[0]; const uy = b[1] - a[1]; const uz = b[2] - a[2];
    const vx = d[0] - a[0]; const vy = d[1] - a[1]; const vz = d[2] - a[2];
    let nx = uy * vz - uz * vy; let ny = uz * vx - ux * vz; let nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    for (const v of [a, b, c, a, c, d]) { this.p.push(...v); this.n.push(nx, ny, nz); this.c.push(this.color.r, this.color.g, this.color.b); this.g.push(glow); }
  }

  box(x0, x1, y0, y1, z0, z1, hex) {
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], hex); this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], hex);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], hex); this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], hex);
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], hex);
  }

  build() {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.p), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.n), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.c), 3));
    g.setAttribute('aGlow', new BufferAttribute(new Float32Array(this.g), 1));
    return g;
  }
}

/** One carriage; with a cab its nose is at −Z. */
function carriage(cab) {
  const b = new Builder();
  const w = TRAIN.width / 2;
  const nose = cab ? 1.5 : 0;
  const z0 = -L / 2 + nose; const z1 = L / 2;
  // Section of the right-hand side from the sill to the ridge: [x, y, colour]
  const side = [[w * 0.94, FLOOR, COBALT], [w, FLOOR + 0.25, COBALT], [w, 1.72, LINE], [w, 1.82, CREAM], [w * 0.985, 3.05, CREAM], [w * 0.9, 3.42, ROOF], [w * 0.62, 3.72, ROOF], [0, 3.85, ROOF]];
  for (let i = 0; i < side.length - 1; i++) {
    const [x, y, hex] = side[i]; const [u, v] = side[i + 1];
    b.quad([x, y, z1], [x, y, z0], [u, v, z0], [u, v, z1], hex);
    b.quad([-x, y, z0], [-x, y, z1], [-u, v, z1], [-u, v, z0], hex);
  }
  // ---- doors and windows, a finger's breadth proud of the wall
  const out = w + 0.012;
  const panel = (a, c, y0, y1, hex, glow = 0) => {
    const o = glow ? out + 0.008 : out;
    b.quad([o, y0, c], [o, y0, a], [o - 0.01, y1, a], [o - 0.01, y1, c], hex, glow);
    b.quad([-o, y0, a], [-o, y0, c], [-o + 0.01, y1, c], [-o + 0.01, y1, a], hex, glow);
  };
  const doors = [-5.4, 0, 5.4];
  for (const d of doors) {
    const z = d + (cab ? 0.5 : 0);
    panel(z - 0.72, z + 0.72, FLOOR + 0.12, 3.02, DOOR);
    panel(z - 0.6, z - 0.06, 1.95, 2.85, GLASS, GLOW.window); panel(z + 0.06, z + 0.6, 1.95, 2.85, GLASS, GLOW.window);
  }
  const gaps = cab ? [[-6.6, -5.9], [-3.95, -0.45], [1.45, 4.95], [6.85, 9.1]] : [[-9.1, -6.35], [-4.45, -0.95], [0.95, 4.45], [6.35, 9.1]];
  for (const [a, c] of gaps) {
    const n = Math.max(1, Math.round((c - a) / 1.7));
    for (let i = 0; i < n; i++) panel(a + ((c - a) * i) / n + 0.07, a + ((c - a) * (i + 1)) / n - 0.07, 1.95, 2.86, GLASS, GLOW.window);
  }
  // ---- ends
  const ring = side.map(([x, y]) => [x, y]);
  const cap = (z, dir) => {
    for (let i = 0; i < ring.length - 1; i++) {
      const [x, y] = ring[i]; const [u, v] = ring[i + 1];
      if (dir > 0) b.quad([-x, y, z], [x, y, z], [u, v, z], [-u, v, z], DARK); else b.quad([x, y, z], [-x, y, z], [-u, v, z], [u, v, z], DARK);
    }
  };
  cap(z1, 1);
  if (cab) {
    // A nose that leans back above the coupling and is narrower at the front.
    const front = [[w * 0.8, FLOOR - 0.05, -L / 2 + 0.12, COBALT], [w * 0.84, 1.8, -L / 2, CREAM], [w * 0.8, 2.95, -L / 2 + 0.62, CREAM], [w * 0.66, 3.5, -L / 2 + 1.15, ROOF]];
    const rear = [[w * 0.94, FLOOR], [w, 1.8], [w * 0.985, 3.05], [w * 0.62, 3.72]];
    for (let i = 0; i < 3; i++) {
      const [x, y, z, hex] = front[i]; const [u, v, q] = front[i + 1];
      b.quad([x, y, z], [-x, y, z], [-u, v, q], [u, v, q], i === 1 ? DARK : hex);
      const [rx, ry] = rear[i]; const [ru, rv] = rear[i + 1];
      b.quad([rx, ry, z0], [x, y, z], [u, v, q], [ru, rv, z0], hex); b.quad([-x, y, z], [-rx, ry, z0], [-ru, rv, z0], [-u, v, q], hex);
    }
    const [x, y, z] = front[3]; const [rx, ry] = rear[3];
    b.quad([x, y, z], [-x, y, z], [-rx, ry, z0], [rx, ry, z0], ROOF);
    const lean = (yy) => -L / 2 + ((yy - 1.8) / 1.15) * 0.62 - 0.02;
    b.quad([w * 0.72, 1.98, lean(1.98)], [-w * 0.72, 1.98, lean(1.98)], [-w * 0.7, 2.78, lean(2.78)], [w * 0.7, 2.78, lean(2.78)], GLASS);
    b.quad([0.5, 2.8, lean(2.8) - 0.01], [-0.5, 2.8, lean(2.8) - 0.01], [-0.5, 2.93, lean(2.93) - 0.01], [0.5, 2.93, lean(2.93) - 0.01], DARK, GLOW.board);
    for (const s of [-1, 1]) {
      const c = s * w * 0.6;
      b.quad([c + 0.17, 1.38, -L / 2 + 0.03], [c - 0.17, 1.38, -L / 2 + 0.03], [c - 0.17, 1.56, -L / 2 + 0.01], [c + 0.17, 1.56, -L / 2 + 0.01], 0xDADDE0, GLOW.front);
    }
  } else cap(z0, -1);
  // ---- below the floor
  b.quad([w * 0.94, FLOOR, z0], [w * 0.94, FLOOR, z1], [-w * 0.94, FLOOR, z1], [-w * 0.94, FLOOR, z0], DARK);
  b.box(-1.15, 1.15, 0.5, FLOOR, -3.2, 3.2, DARK);
  for (const z of [-TRAIN.bogie / 2, TRAIN.bogie / 2]) {
    b.box(-1.05, 1.05, 0.55, 0.88, z - 1.5, z + 1.5, 0x2E3236);
    for (const a of [-1.15, 1.15]) for (const s of [-1, 1]) wheel(b, s * 0.78, RAIL + 0.42, z + a);
  }
  b.box(-0.95, 0.95, 3.8, 4.02, 2.2, 5.2, 0x7C8387);
  return b.build();
}

function wheel(b, x, y, z) {
  const n = 8; const r = 0.42;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2; const c = ((i + 1) / n) * Math.PI * 2;
    const o = x + Math.sign(x) * 0.07;
    const A = [o, y + r * Math.sin(a), z + r * Math.cos(a)]; const B = [o, y + r * Math.sin(c), z + r * Math.cos(c)];
    if (x > 0) b.quad([o, y, z], A, B, [o, y, z + 1e-4], 0x3A3E42); else b.quad([o, y, z], B, A, [o, y, z + 1e-4], 0x3A3E42);
  }
}

const MOST = 6;                        // trains drawn at once
const m = new Matrix4();
const o = new Object3D();
o.rotation.order = 'YXZ';

export class TrainModel {
  /** @param {object} ctx @param {boolean} shadows */
  constructor(ctx, shadows) {
    this.ctx = ctx;
    this.object3D = new Object3D();
    this.object3D.name = 'traffic.train';
    const material = ctx.gfx.litMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.15 });
    ctx.gfx.extendMaterial(material, {
      key: 'traffic.train',
      uniforms: { uNight: ctx.gfx.uniforms.uNight },
      vertexHead: 'attribute float aGlow; attribute float aEnd; varying float vGlow; varying float vEnd;',
      vertexTransform: 'vGlow = aGlow; vEnd = aEnd;',
      fragmentHead: 'uniform float uNight; varying float vGlow; varying float vEnd;',
      fragmentEmissive: `
        if (vGlow > 2.5) totalEmissiveRadiance += vec3(1.0, 0.55, 0.12) * (0.5 + 0.9 * uNight) * step(0.5, vEnd);
        else if (vGlow > 1.5) totalEmissiveRadiance += (vEnd > 0.5 ? vec3(1.0, 0.95, 0.82) : vec3(1.0, 0.05, 0.03)) * (1.2 + 1.3 * uNight);
        else if (vGlow > 0.5) totalEmissiveRadiance += vec3(1.0, 0.86, 0.62) * (0.03 + 0.72 * uNight);`,
    });
    this.material = ctx.gfx.registerMaterial(material);
    this.meshes = [true, false].map((cab) => {
      const g = carriage(cab);
      const n = MOST * (cab ? 2 : TRAIN.cars - 2);
      const end = new InstancedBufferAttribute(new Float32Array(n), 1).setUsage(DynamicDrawUsage);
      g.setAttribute('aEnd', end);
      const mesh = new InstancedMesh(g, this.material, n);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.castShadow = shadows; mesh.receiveShadow = shadows;
      if (shadows) mesh.customDepthMaterial = material.userData.depthMaterial;
      mesh.count = 0; mesh.visible = false;
      this.object3D.add(mesh);
      return { mesh, end };
    });
  }

  /** @param {{ pose: object, index: number }[]} cars carriages in view: 0 is the front one */
  draw(cars) {
    for (const x of this.meshes) x.mesh.count = 0;
    for (const { pose, index } of cars) {
      const cab = index === 0 || index === TRAIN.cars - 1;
      const { mesh, end } = this.meshes[cab ? 0 : 1];
      if (mesh.count >= mesh.instanceMatrix.count) continue;
      o.position.set(pose.x, pose.y, pose.z);
      o.rotation.set(index === TRAIN.cars - 1 ? -pose.pitch : pose.pitch, -pose.heading + (index === TRAIN.cars - 1 ? Math.PI : 0), 0);
      o.updateMatrix();
      m.copy(o.matrix);
      mesh.setMatrixAt(mesh.count, m);
      end.setX(mesh.count, index === 0 ? 1 : 0);
      mesh.count++;
    }
    for (const { mesh, end } of this.meshes) {
      mesh.visible = mesh.count > 0;
      if (mesh.count) { mesh.instanceMatrix.needsUpdate = true; end.needsUpdate = true; }
    }
  }

  dispose() {
    for (const { mesh } of this.meshes) { mesh.geometry.dispose(); mesh.dispose(); }
    this.material.dispose();
  }
}
