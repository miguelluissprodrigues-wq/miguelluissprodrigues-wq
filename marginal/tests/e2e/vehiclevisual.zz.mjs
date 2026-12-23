import { run } from './lib/browser.mjs';
const STAGE = { 'src/fx/index.js': "import stage from '../vehicles/visual/turntable.js'; export default (ctx) => stage(ctx, 'fx');" };
const V = JSON.parse(process.env.V);
await run({ task: 'vehiclevisual.zz', sys: 'environment,post,fx', at: '445,-296', quality: 'high', viewport: { width: 1200, height: 700 }, files: STAGE }, async ({ game, shot }) => {
  await game.setTime(16.5);
  for (const [i, v] of V.entries()) {
    await game.cmd('vehiclevisual.show', { vehicles: [{ x: 0, z: 0, seed: 17, distance: 20, dirt: 0, ...v }], camera: { from: v.from, to: v.to, fov: v.fov ?? 30 } });
    await game.step(3);
    if (v.noseam) await game.eval(() => { for (const o of window.__game.ctx.systems.fx.visuals) o._glass.count = 0; });
    await game.render(); await game.render(); await shot('zz' + i);
  }
});
