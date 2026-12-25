/**
 * A depth material for every kind of caster. three draws all casters without one of their own with a single material, and since it finds
 * another kind of object behind it each time (a plain mesh, an instanced one, a batch), it works out all of its parameters and the key of
 * its program anew several times a frame. Here plain, instanced, skinned and batched casters each have theirs, shared by all of a kind.
 */
import { BackSide, BatchedMesh, DoubleSide, FrontSide, MeshDepthMaterial, Object3D } from 'three';

const kinds = new Map();
const ours = new WeakSet();
/** Caster → the material it had when its depth material was chosen. */
const seen = new WeakMap();

/** What of an object three compiles into a depth program. */
function kindOf(object, geometry) {
  const { position } = geometry.morphAttributes;
  return (object.isBatchedMesh ? 1 : 0) | (object.isInstancedMesh ? 2 : 0) | (object.isSkinnedMesh ? 4 : 0)
    | ((object.isBatchedMesh ? object._colorsTexture : object.isInstancedMesh ? object.instanceColor : null) ? 8 : 0)
    | (object.morphTexture ? 16 : 0) | (position ? 32 * position.length : 0) | (geometry.morphAttributes.normal ? 1024 : 0) | (geometry.morphAttributes.color ? 2048 : 0);
}

function sharedFor(object, geometry) {
  const kind = kindOf(object, geometry);
  let m = kinds.get(kind);
  if (!m) {
    m = new MeshDepthMaterial();
    m.name = 'core.depth.' + kind;
    kinds.set(kind, m);
    ours.add(m);
  }
  return m;
}

/** Materials that three gives a depth material of their own, because their pictures cut holes. */
const cuts = (m) => (m.alphaTest > 0 && !!(m.map || m.alphaMap)) || m.alphaToCoverage === true || (!!m.displacementMap && m.displacementScale !== 0);

/** Depth materials that stand for those three will make itself; kept, or their programs would go with them. */
const likeness = new Map();
const TURNED = [BackSide, FrontSide, DoubleSide];

/** The depth material an object will be drawn with, or one with the same program. */
function depthOf(object, material) {
  const own = object.customDepthMaterial;
  if (own !== undefined) return own;
  if (!cuts(material)) return sharedFor(object, object.geometry);
  if (!likeness.has(material)) {
    const { map, alphaMap, displacementMap, displacementScale, displacementBias } = material;
    likeness.set(material, new MeshDepthMaterial({
      map, alphaMap, displacementMap, displacementScale, displacementBias, side: material.shadowSide ?? TURNED[material.side],
      alphaTest: material.alphaToCoverage ? 0.5 : material.alphaTest,
    }));
    material.addEventListener('dispose', () => { likeness.get(material)?.dispose(); likeness.delete(material); });
  }
  return likeness.get(material);
}

/** All casters below `root` as things that three's `compile` can walk: each with its depth material instead of its own. */
export function castersOf(root) {
  const list = [];
  root.traverse((o) => {
    if (!o.castShadow || !o.isMesh || !o.geometry) return;
    for (const m of [o.material].flat()) if (m) list.push(Object.create(o, { material: { value: depthOf(o, m) } }));
  });
  return { traverse: (fn) => list.forEach(fn), traverseVisible() {} };
}

/** Called by three for every caster before it is drawn, after its material has been chosen: so it counts from the next time on. */
export function choose(renderer, object, camera, shadowCamera, geometry) {
  const own = object.customDepthMaterial;
  if (own !== undefined && !ours.has(own)) return;
  const { material } = object;
  if (own !== undefined && seen.get(object) === material) {
    own.map = null;                                    // three has put that of the object there; nothing is cut by it
    own.alphaMap = null;
    return;
  }
  seen.set(object, material);
  if (Array.isArray(material) ? material.some(cuts) : cuts(material)) {
    if (own !== undefined) object.customDepthMaterial = undefined;
    return;
  }
  object.customDepthMaterial = sharedFor(object, geometry);
}

/** Once, before anything is drawn. An object with an `onBeforeShadow` of its own sets its own depth material, too, or calls `choose`. */
export function shareDepthMaterials() {
  if (Object3D.prototype.onBeforeShadow === choose) return;
  Object3D.prototype.onBeforeShadow = choose;
  const cull = BatchedMesh.prototype.onBeforeShadow;
  BatchedMesh.prototype.onBeforeShadow = function batched(...a) {
    choose(...a);
    cull.apply(this, a);
  };
}
