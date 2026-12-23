/**
 * The change between levels of detail, measured on pixels: walking away from a tree, the area its crown covers may
 * neither jump nor sag while the cards of one level shrink and those of the next grow.
 */
import assert from 'node:assert/strict';
import { run } from './lib/browser.mjs';

const TREES = ['plane', 'umbrellaPine', 'datePalm', 'fanPalm', 'olive'];

await run({ task: 'flora.handover', sys: 'flora', quality: 'high', params: { ground: '0' }, viewport: { width: 640, height: 640 } }, async ({ game, shot }) => {
  await game.settle();
  const size = await game.eval(() => Object.fromEntries(window.__game.ctx.world.classes.treeSpecies.map((s) => [s.name, s.height])));
  /** Share of the square around the tree that is not sky, and the mean brightness of what is there. */
  const cover = (type, d) => game.eval(([t, dist, h]) => {
    const { __game: g } = window;
    const { ctx } = g;
    g.view({ x: 0, y: 500 + h * 0.5, z: dist, yaw: 0, pitch: 0 });
    ctx.camera.zoom = (0.85 * dist) / h;             // the tree fills the picture at every distance
    ctx.camera.updateProjectionMatrix();
    g.step(1);
    ctx.camera.zoom = (0.85 * dist) / h;
    ctx.camera.updateProjectionMatrix();
    g.render();
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 320;
    const c = canvas.getContext('2d', { willReadFrequently: true });
    c.drawImage(ctx.canvas, 0, 0, 320, 320);
    const { data } = c.getImageData(0, 0, 320, 320);
    const sky = [data[0], data[1], data[2]];
    let n = 0;
    let light = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (Math.abs(data[i] - sky[0]) + Math.abs(data[i + 1] - sky[1]) + Math.abs(data[i + 2] - sky[2]) < 24) continue;
      n++;
      light += data[i] + data[i + 1] + data[i + 2];
    }
    canvas.width = 0;
    return { t, share: n / (320 * 320), light: light / (3 * n) };
  }, [type, d, size[type]]);
  for (const type of TREES) {
    assert.equal(await game.cmd('flora.plant', [{ type, x: 0, z: 0, y: 500, turn: 0.4 }]), 1);
    for (const [name, from, to] of [['close to mesh', 28 * 0.78, 28], ['mesh to impostor', 95 * 0.8, 95]]) {
      const ends = [await cover(type, from - 1), await cover(type, to + 1)];
      const shares = [];
      for (let k = 0; k <= 8; k++) {
        const m = await cover(type, from + ((to - from) * k) / 8);
        shares.push(m.share);
        if (type === 'plane' && k % 4 === 0) await shot(`handover-${name.replace(/ /g, '-')}-${k}`);
        const [lo, hi] = [Math.min(ends[0].share, ends[1].share), Math.max(ends[0].share, ends[1].share)];
        assert.ok(m.share > 0.9 * lo && m.share < 1.3 * hi, `${type}, ${name}, step ${k}: covers ${m.share}, ends ${lo} and ${hi}`);
      }
      assert.ok(Math.abs(ends[0].light - ends[1].light) < 0.22 * ends[0].light, `${type}, ${name}: brightness ${ends[0].light} → ${ends[1].light}`);
      const jump = Math.max(...shares.slice(1).map((v, i) => Math.abs(v - shares[i]) / shares[i]));
      assert.ok(jump < 0.16, `${type}, ${name}: jumps by ${jump}`);
      console.log(`${type}, ${name}: covers ${ends.map((e) => e.share.toFixed(3)).join(' → ')}, on the way ${Math.min(...shares).toFixed(3)} to ${Math.max(...shares).toFixed(3)}, largest step ${(100 * jump).toFixed(1)} %, `
        + `brightness ${ends.map((e) => e.light.toFixed(0)).join(' → ')}`);
    }
  }
});
