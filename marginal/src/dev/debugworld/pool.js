/**
 * World-global instanced mesh whose instances come in blocks (one per quadrant). Changes are
 * collected and written once per frame by `flush()`, so a swap of blocks and meshes made
 * between two frames shows in one.
 */
import { DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh } from 'three';

export class InstancePool {
  constructor(parent, name, geometry, material, castShadow) {
    this.parent = parent;
    this.name = name;
    this.geometry = geometry;
    this.material = material;
    this.castShadow = castShadow;
    this.blocks = new Map();
    this.dirty = false;
    this.mesh = null;
    this.count = 0;
  }

  /** Replace the instances of a block; `null` or an empty list removes it. */
  set(key, list) {
    if (list && list.colours.length) this.blocks.set(key, list);
    else if (!this.blocks.delete(key)) return;
    this.dirty = true;
  }

  flush() {
    if (!this.dirty) return;
    this.dirty = false;
    let n = 0;
    for (const b of this.blocks.values()) n += b.colours.length / 3;
    this.count = n;
    if (!n) {
      this._drop();
      return;
    }
    if (n > (this.mesh ? this.mesh.instanceMatrix.count : 0)) this._grow(Math.max(32, Math.ceil(n * 1.5)));
    let at = 0;
    for (const b of this.blocks.values()) {
      this.mesh.instanceMatrix.array.set(b.matrices, 16 * at);
      this.mesh.instanceColor.array.set(b.colours, 3 * at);
      at += b.colours.length / 3;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
  }

  _grow(capacity) {
    this._drop();
    const mesh = new InstancedMesh(this.geometry, this.material, capacity);
    mesh.name = this.name;
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(3 * capacity), 3);
    mesh.instanceColor.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;                    // the instances surround the player
    mesh.castShadow = this.castShadow;
    mesh.receiveShadow = true;
    this.mesh = mesh;
    this.parent.add(mesh);
  }

  _drop() {
    if (!this.mesh) return;
    this.parent.remove(this.mesh);
    this.mesh.dispose();
    this.mesh = null;
  }

  dispose() {
    this._drop();
    this.blocks.clear();
    this.geometry.dispose();
  }
}
