/**
 * Stage for looking at the vehicle models in the harness: a plain floor, vehicles where they are
 * asked for, and a camera with a long lens. A development tool; no manifest lists it. The e2e
 * tests serve it in place of a system (`files` option of the browser library).
 *
 * Debug command: `vehiclevisual.show({ vehicles, camera, parked })`, `parked` for the batch.
 */
import { Group, Mesh, PlaneGeometry, Vector3 } from 'three';
import { createVehicleBatch, createVehicleVisual, disposeVehicleVisuals } from './index.js';

const Y = 60;                                                // above whatever the world has there

export default function create(ctx, id = 'vehiclevisual') {
  const root = new Group();
  root.name = 'vehiclevisual';
  let visuals = [];
  let batch = null;
  let floor = null;
  let lens = null;
  const target = new Vector3();

  const clear = () => {
    for (const v of visuals) { root.remove(v.object3D); v.dispose(); }
    visuals = [];
    if (batch) { root.remove(batch.object3D); batch.dispose(); batch = null; }
  };

  return {
    id,
    get visuals() { return visuals; },
    get batch() { return batch; },
    init() {
      const o = ctx.game.start;
      root.position.set(o.x, 0, o.z);
      floor = new Mesh(new PlaneGeometry(700, 700).rotateX(-Math.PI / 2), ctx.gfx.registerMaterial(ctx.gfx.litMaterial({ color: 0x8c8a85, roughness: 0.95 })));
      floor.position.y = Y;
      floor.name = 'ground';
      floor.receiveShadow = true;
      floor.position.x = o.x;
      floor.position.z = o.z;
      ctx.scene.add(floor, root);
      ctx.game.setCameraOwner(id);

      /**
       * vehicles: [{ type, x, z, heading, distance (fixes the level), color, plate, seed, dirt, lights, damage, dents:
       * [[point, dir, amount]], occupants, steer, spin, livery, ground }]; camera: { from: [x, y, z], to: [x, y, z], fov };
       * parked: [{ type, x, z, heading, color, plate, seed }], drawn by one VehicleBatch
       */
      ctx.debug.register('vehiclevisual.show', ({ vehicles, camera, parked }) => {
        clear();
        for (const s of vehicles) {
          const v = createVehicleVisual(ctx, s.type, { ...s, ground: s.ground ?? (() => Y) });
          v.object3D.position.set(s.x, Y, s.z);
          v.object3D.rotation.y = -(s.heading ?? 0);
          root.add(v.object3D);
          if (s.lights) v.setLights(s.lights);
          if (s.damage) v.setDamage(s.damage);
          for (const [p, d, a] of s.dents ?? []) v.deform({ x: p[0], y: p[1], z: p[2] }, { x: d[0], y: d[1], z: d[2] }, a);
          if (s.occupants) v.setOccupants(s.occupants);
          v.wheels.forEach((_, i) => v.setWheel(i, { steer: s.steer ?? 0, spin: s.spin ?? 0, travel: 0 }));
          v.distance = s.distance;                            // without one: the real distance
          visuals.push(v);
        }
        if (parked) {
          batch = createVehicleBatch(ctx);
          root.add(batch.object3D);
          batch.object3D.position.set(-root.position.x, 0, -root.position.z);
          for (const s of parked) batch.add({ ...s, x: s.x + root.position.x, y: Y, z: s.z + root.position.z });
        }
        lens = camera;
      });
    },
    update() {
      if (lens) {
        const { from, to, fov = 24 } = lens;
        ctx.camera.position.set(from[0], from[1] + Y, from[2]).add(root.position);
        ctx.camera.fov = fov;
        ctx.camera.lookAt(target.set(to[0], to[1] + Y, to[2]).add(root.position));
      }
    },
    preRender() {
      for (const v of visuals) v.lod(v.distance ?? v.object3D.getWorldPosition(target).distanceTo(ctx.camera.position));
      if (batch) batch.update();
    },
    dispose() {
      clear();
      disposeVehicleVisuals(ctx);
      ctx.scene.remove(root, floor);
      floor.geometry.dispose();
      floor.material.dispose();
    },
  };
}
