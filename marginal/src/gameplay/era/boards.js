/** The hoardings before the fences of the road that is not there yet (STORY 5): one instanced mesh, one small picture, one draw call; none when nothing is being built. */
import { BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, InstancedMesh, Matrix4, SRGBColorSpace } from 'three';

const W = 5.6; const H = 2.4; const FOOT = 0.9;       // m
/** A sign keeps the spelling of its time. The road is real, builder and sum are not named. */
const LINES = ['AUTO-ESTRADA DA COSTA DO ESTORIL', 'LANÇO ESTÁDIO – CASCAIS', 'OBRA COM APOIO COMUNITÁRIO', 'PRAZO: ESTE ANO, QUERENDO DEUS'];

function picture() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256; const g = c.getContext('2d');
  g.fillStyle = '#E9E2CC'; g.fillRect(0, 0, 512, 224); g.fillStyle = '#1F4E8C'; g.fillRect(0, 0, 512, 60); g.fillStyle = '#6B6257'; g.fillRect(0, 226, 512, 30);      // the lowest strip: wood
  g.textAlign = 'center'; g.textBaseline = 'middle';
  LINES.forEach((l, i) => { g.fillStyle = i ? '#26313F' : '#F3EBD2'; g.font = `${i === 3 ? 'italic ' : ''}700 ${[25, 34, 24, 19][i]}px "Overpass", "Arial Narrow", Arial, sans-serif`; g.fillText(l, 256, [31, 98, 147, 194][i], 490); });
  g.fillStyle = 'rgba(122,72,34,.28)'; for (const x of [22, 170, 338, 486]) g.fillRect(x, 60, 3, 60 + (x % 47));      // rust under the nails
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 4; return t;
}

/** Panel with its picture to the north (−z), posts behind it, foot at 0. */
function shape() {
  const parts = [[W, H, 0.06, 0, FOOT + H / 2, 0], [0.12, FOOT + H + 0.5, 0.12, -W * 0.36, (FOOT + H - 0.5) / 2, 0.09], [0.12, FOOT + H + 0.5, 0.12, W * 0.36, (FOOT + H - 0.5) / 2, 0.09]];
  const [p, n, uv, index] = [[], [], [], []];
  parts.forEach(([w, h, d, x, y, z], k) => {
    const b = new BoxGeometry(w, h, d); const first = p.length / 3; const { position, normal, uv: u } = b.attributes;
    for (let i = 0; i < position.count; i++) {
      p.push(position.getX(i) + x, position.getY(i) + y, position.getZ(i) + z); n.push(normal.getX(i), normal.getY(i), normal.getZ(i));
      const front = k === 0 && normal.getZ(i) < -0.5; uv.push(front ? u.getX(i) : 0.5, front ? 0.125 + u.getY(i) * 0.875 : 0.05);
    }
    for (let i = 0; i < b.index.count; i++) index.push(first + b.index.getX(i)); b.dispose();
  });
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(Float32Array.from(p), 3)); g.setAttribute('normal', new BufferAttribute(Float32Array.from(n), 3)); g.setAttribute('uv', new BufferAttribute(Float32Array.from(uv), 2)); g.setIndex(index);
  return g;
}

/** @param {object} ctx @param {{ x, z, heading }[]} places @returns {() => void} take them away */
export function putBoards(ctx, places) {
  const texture = picture(); const geometry = shape(); const material = ctx.gfx.registerMaterial(ctx.gfx.litMaterial({ map: texture, roughness: 0.8 }));
  const mesh = new InstancedMesh(geometry, material, places.length); mesh.name = 'era'; mesh.castShadow = false; mesh.receiveShadow = true;
  const m = new Matrix4();
  places.forEach(({ x, z, heading }, i) => {
    // A step before the fence, on the side of the street.
    const [px, pz] = [x + Math.sin(heading) * 0.6, z - Math.cos(heading) * 0.6]; const side = [Math.cos(heading) * W * 0.36, Math.sin(heading) * W * 0.36];
    const y = Math.max(ctx.world.heightAt(px, pz), ctx.world.heightAt(px + side[0], pz + side[1]), ctx.world.heightAt(px - side[0], pz - side[1]));
    mesh.setMatrixAt(i, m.makeRotationY(-heading).setPosition(px, y, pz));
  });
  mesh.instanceMatrix.needsUpdate = true; mesh.computeBoundingSphere(); mesh.matrixAutoUpdate = false;
  ctx.scene.add(mesh); ctx.gfx.track?.('era.boards', 512 * 256 * 5.4);
  return () => { ctx.scene.remove(mesh); mesh.dispose(); geometry.dispose(); material.dispose(); texture.dispose(); ctx.gfx.track?.('era.boards', 0); };
}
