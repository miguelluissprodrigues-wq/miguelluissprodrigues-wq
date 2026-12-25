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

const turned = ({ side, shadowSide }) => shadowSide ?? TURNED[side];

/** What three sets on a depth material before each draw (`WebGLShadowMap`): it is part of the program's key, the side, too. */
function dress(depth, { side, shadowSide, map, alphaMap, alphaTest, alphaToCoverage, displacementMap, displacementScale, displacementBias }) {
  depth.side = turned({ side, shadowSide });
  if (ours.has(depth)) return bare(depth);
  return Object.assign(depth, { map, alphaMap, alphaTest: alphaToCoverage ? 0.5 : alphaTest, displacementMap, displacementScale, displacementBias });
}

/** Nothing is cut by a shared one. */
function bare(depth) {
  depth.map = null;
  depth.alphaMap = null;
  depth.alphaTest = 0;
  return depth;
}

/** The depth material an object will be drawn with, or one with the same program. */
function depthOf(object, material) {
  const own = object.customDepthMaterial;
  if (own !== undefined) return own;
  if (!cuts(material)) return sharedFor(object, object.geometry);
  if (!likeness.has(material)) {
    likeness.set(material, new MeshDepthMaterial());
    material.addEventListener('dispose', () => { likeness.get(material)?.dispose(); likeness.delete(material); });
  }
  return likeness.get(material);
}

/** Give a caster its shared depth material before its first draw, for which three would take the one it has for all kinds. */
export function adopt(o) {
  if (o.castShadow && o.isMesh && o.geometry && o.material && (o.onBeforeShadow === choose || o.onBeforeShadow === batched)) choose(null, o, null, null, o.geometry);
}

/** Is the depth material of this caster still without a program that is finished? @param {object} properties of the renderer */
export function lacksDepth({ castShadow, customDepthMaterial: own, material }, properties) {
  return castShadow && own !== undefined && [material].flat().some((m) => m && !ready(own, m, properties));
}

/** three asks for the program of a depth material at its first draw, with the side of that caster, and never again: until then every side in use must have been compiled. */
function ready(depth, material, properties) {
  const p = properties.get(depth);
  return finished(p) && (p.__version !== undefined || p.gfxSides?.has(turned(material)) === true);
}

/** Has a material a program that the driver has done with? @param {object} p its properties */
export const finished = ({ currentProgram: p }) => p !== undefined && p.isReady?.() !== false;

/**
 * All casters below `root` as things that three's `compile` can walk: each with its depth material instead of its own, as it will be drawn.
 * @param {object} [properties] of the renderer: shared materials that have their programs are left out
 */
export function castersOf(root, properties = null) {
  const list = [];
  root.traverse((o) => {
    if (!o.castShadow || !o.isMesh || !o.geometry) return;
    adopt(o);
    for (const m of [o.material].flat()) {
      const depth = m && depthOf(o, m);
      if (!depth || (properties && ours.has(depth) && ready(depth, m, properties))) continue;
      list.push([Object.create(o, { material: { value: depth } }), depth, m]);
    }
  });
  // One material may serve casters with other sides: each is seen as three will see it.
  const show = (fn) => list.forEach(([o, depth, m]) => {
    dress(depth, m);
    fn(o);
    if (properties) (properties.get(depth).gfxSides ||= new Set()).add(depth.side);
  });
  return { traverse: show, traverseVisible() {} };
}

/** Called by three for every caster before it is drawn, after its material has been chosen: so it counts from the next time on. */
export function choose(renderer, object, camera, shadowCamera, geometry) {
  const own = object.customDepthMaterial;
  if (own !== undefined && !ours.has(own)) return;
  const { material } = object;
  if (own !== undefined) bare(own);                    // three has put the pictures of the object there
  if (own !== undefined && seen.get(object) === material && kinds.get(kindOf(object, geometry)) === own) return;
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
  cull = BatchedMesh.prototype.onBeforeShadow;
  BatchedMesh.prototype.onBeforeShadow = batched;
}

let cull = null;
function batched(...a) {
  choose(...a);
  cull.apply(this, a);
}
