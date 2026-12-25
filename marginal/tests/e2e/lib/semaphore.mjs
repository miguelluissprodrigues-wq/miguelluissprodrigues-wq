/**
 * Machine-wide limit of 3 test browsers: lock directories under os.tmpdir()/marginal-e2e, served in order of
 * arrival. Every waiter leaves a ticket in `queue/` (its name sorts by the time it came); only the oldest
 * ticket whose owner is alive may take a free slot, so a chain of scripts that asks again goes to the back
 * and nobody waits for ever. Tickets and slots of processes that are gone are cleared by whoever looks.
 */
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const DIR = join(tmpdir(), 'marginal-e2e');
const QUEUE = join(DIR, 'queue');
const SLOTS = 3;
/** A waiter writes its ticket again at every look; one that has not for this long has hung, and no longer holds the others up. */
const STALE = 30000;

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

/** The oldest ticket whose owner is alive; tickets of the dead are removed on the way. @returns {Promise<string|null>} */
async function head() {
  const names = (await readdir(QUEUE).catch(() => [])).sort();
  for (const name of names) {
    const pid = Number(name.split('-')[1]);
    const fresh = Date.now() - ((await stat(join(QUEUE, name)).catch(() => null))?.mtimeMs ?? 0) < STALE;
    if (pid && alive(pid) && fresh) return name;
    await rm(join(QUEUE, name), { force: true });
  }
  return null;
}

let count = 0;

/** Wait for a slot, in order of arrival. @returns {Promise<() => Promise<void>>} release */
export async function acquire(task) {
  await mkdir(QUEUE, { recursive: true });
  const ticket = `${String(Date.now()).padStart(15, '0')}-${process.pid}-${String(count++).padStart(4, '0')}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    for (let told = false; ; told = true) {
      await writeFile(join(QUEUE, ticket), task);
      if (await head() === ticket) {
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
      }
      if (!told) console.log(`[${task}] waiting for one of ${SLOTS} browser slots`);
      await new Promise((r) => { setTimeout(r, 400 + Math.random() * 200); });
    }
  } finally {
    await rm(join(QUEUE, ticket), { force: true });
  }
}
