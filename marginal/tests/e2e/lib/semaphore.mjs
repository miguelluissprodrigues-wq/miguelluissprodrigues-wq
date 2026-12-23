/** Machine-wide limit of 3 test browsers: lock directories under os.tmpdir()/marginal-e2e. */
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const DIR = join(tmpdir(), 'marginal-e2e');
const SLOTS = 3;

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
}

/** Remove a slot whose owner is gone. A slot without a pid file gets 10 s to write it. */
async function reclaim(slot) {
  try {
    const pid = Number(await readFile(join(slot, 'pid'), 'utf8').catch(() => '0'));
    const age = Date.now() - (await stat(slot)).mtimeMs;
    if (pid ? !alive(pid) : age > 10000) await rm(slot, { recursive: true, force: true });
  } catch { /* released meanwhile */ }
}

/** Wait for a slot. @returns {Promise<() => Promise<void>>} release */
export async function acquire(task) {
  await mkdir(DIR, { recursive: true });
  for (let told = false; ; told = true) {
    for (let i = 0; i < SLOTS; i++) {
      const slot = join(DIR, 'slot' + i);
      try {
        await mkdir(slot);
      } catch {
        await reclaim(slot);
        continue;
      }
      await writeFile(join(slot, 'pid'), String(process.pid));
      await writeFile(join(slot, 'task'), task);
      return () => rm(slot, { recursive: true, force: true });
    }
    if (!told) console.log(`[${task}] waiting for one of ${SLOTS} browser slots`);
    await new Promise((r) => { setTimeout(r, 400 + Math.random() * 200); });
  }
}
