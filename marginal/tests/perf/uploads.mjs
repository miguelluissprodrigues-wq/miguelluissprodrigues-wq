/**
 * What is sent to the GPU while he stands still in the street: calls of `bufferSubData` a frame, and what the vehicles' part of it is.
 *   node tests/perf/uploads.mjs [--seconds 25]          `PERF_ROOT=<dir>` measures a copy
 */
import { open, round } from './lib.mjs';

const args = process.argv.slice(2);
const seconds = Number(args[args.indexOf('--seconds') + 1]) || 25;
const s = await open({ throttle: 1 });
try {
  await s.play();
  await new Promise((r) => { setTimeout(r, seconds * 1000); });
  const o = await s.eval(async () => {
    const { ctx } = window.__game; const gl = ctx.renderer.getContext(); const c = { calls: 0, bytes: 0, vehicles: 0, vehicleBytes: 0 };
    // The batch marks what it has to send; count the marks that three takes off its list.
    const batches = []; ctx.scene.traverse((m) => { if (m.name === 'vehicle.batch') batches.push(m); });
    const f = gl.bufferSubData.bind(gl); const own = () => batches.flatMap((b) => b.children).filter((m) => m.visible && !m.name.endsWith('.glass'));
    gl.bufferSubData = (...a) => { c.calls++; c.bytes += a[4] ? a[4] * a[2].BYTES_PER_ELEMENT : a[2]?.byteLength || 0; return f(...a); };
    const n = 180; let pools = 0; const versions = new Map();
    for (let i = 0; i < n; i++) {
      await new Promise((r) => { requestAnimationFrame(r); });
      for (const m of own()) for (const b of [m.instanceMatrix, m.geometry.attributes.iPose?.data]) { if (!b) continue; const v = versions.get(b); if (v !== undefined && b.version !== v) { c.vehicles++; const r = b.updateRanges[0]; c.vehicleBytes += r ? r.count * 4 : 0; } versions.set(b, b.version); }
      pools += own().length;
    }
    delete gl.bufferSubData;
    return { frames: n, calls: c.calls / n, KB: c.bytes / n / 1024, vehicleCalls: c.vehicles / n, pools: pools / n, geometries: ctx.renderer.info.memory.geometries };
  });
  console.log(JSON.stringify(Object.fromEntries(Object.entries(o).map(([k, v]) => [k, round(v, 1)]))), s.problems.length ? s.problems.slice(0, 3) : '');
} finally { await s.close(); }
