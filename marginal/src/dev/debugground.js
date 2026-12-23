/**
 * A plain terrain patch and sea plane, so that a harness run without any renderer shows
 * something. Not a registry system; the harness parameter `ground` controls it. Follows
 * the tile protocol of DESIGN 4.8 with one mesh per active tile.
 */
import { BufferAttribute, BufferGeometry, Color, Group, Mesh, PlaneGeometry } from 'three';

export function createDebugGround(ctx) {
  const group = new Group();
  group.name = 'debugground';
  const meshes = new Map();
  let material = null;
  let sea = null;
  let off = [];

  function* build(tile) {
    const { world } = ctx;
    const step = world.gridStep;
    const n = Math.round(world.tileSize / step);
    const position = new Float32Array((n + 1) * (n + 1) * 3);
    const normal = new Float32Array(position.length);
    const colour = new Float32Array(position.length);
    const palette = world.classes.surface.map((c) => new Color(c.color));
    const up = [0, 0, 0];
    for (let j = 0, k = 0; j <= n; j++) {
      for (let i = 0; i <= n; i++, k += 3) {
        const x = tile.x0 + i * step;
        const z = tile.z0 + j * step;
        position[k] = x;
        position[k + 1] = world.heightAt(x, z);
        position[k + 2] = z;
        world.normalAt(x, z, up);
        normal.set(up, k);
        const c = palette[world.surfaceAt(x, z)];
        colour[k] = c.r;
        colour[k + 1] = c.g;
        colour[k + 2] = c.b;
      }
      if (j % 10 === 9) yield;
    }
    const index = new Uint32Array(n * n * 6);
    for (let j = 0, k = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const a = i + j * (n + 1);
        const b = a + n + 1;
        index.set([a, b, a + 1, b, b + 1, a + 1], k);
        k += 6;
      }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(position, 3));
    geometry.setAttribute('normal', new BufferAttribute(normal, 3));
    geometry.setAttribute('color', new BufferAttribute(colour, 3));
    geometry.setIndex(new BufferAttribute(index, 1));
    const mesh = new Mesh(geometry, material);
    mesh.receiveShadow = true;
    group.add(mesh);
    meshes.set(tile.key, mesh);
  }

  return {
    id: 'debugground',
    init() {
      material = ctx.gfx.registerMaterial(ctx.gfx.litMaterial({ vertexColors: true, roughness: 0.95 }));
      sea = new Mesh(new PlaneGeometry(120000, 120000).rotateX(-Math.PI / 2),
        ctx.gfx.litMaterial({ color: 0x2f7f93, roughness: 0.35 }));
      sea.position.y = -0.05;
      group.add(sea);
      ctx.scene.add(group);
      off = [
        ctx.events.on('tile:enter', ({ tile }) => {
          ctx.scheduler.add(() => build(tile), { priority: 2, tile, label: 'debugground.tile' });
        }),
        ctx.events.on('tile:exit', ({ tile }) => {
          const mesh = meshes.get(tile.key);
          if (!mesh) return;
          group.remove(mesh);
          mesh.geometry.dispose();
          meshes.delete(tile.key);
        }),
      ];
    },
    dispose() {
      for (const f of off) f();
      for (const mesh of meshes.values()) mesh.geometry.dispose();
      meshes.clear();
      sea.geometry.dispose();
      sea.material.dispose();
      material.dispose();
      ctx.scene.remove(group);
      group.clear();
    },
  };
}
