/**
 * What a republish must send and remove.
 *   node tools/publish/diff.mjs <publish.json of the live version> [--dist <directory>]
 *
 * Prints `{ "batches": [{ "files": [{ "as", "path" }], "remove": [path] }] }`: one upload
 * call per batch, in order, `path` absolute. Notes go to the error output.
 */
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const BATCH_FILES = 250;
export const BATCH_BYTES = 60 * 1024 * 1024;
/** Most files one version of the hosted page may hold. */
export const HOST_FILES = 512;

/**
 * Every batch goes live by itself, so the code goes last, in one batch, `index.html` at its
 * end, and removals go with it: the version before still finds all of its files until then.
 * When old and new files together would pass the host's limit, removals go first instead.
 * @param {{ as: string, size: number, sha256: string }[]} live @param {{ as: string, size: number, sha256: string }[]} next
 * @returns {{ batches: { files: string[], remove: string[] }[], peak: number, removeFirst: boolean }}
 */
export function plan(live, next) {
  const old = new Map(live.map((f) => [f.as, f.sha256]));
  const kept = new Set(next.map((f) => f.as));
  const rank = (f) => (f.as === 'index.html' ? 2 : f.as.startsWith('src/') ? 1 : 0);
  const send = next.filter((f) => old.get(f.as) !== f.sha256).sort((a, b) => rank(a) - rank(b) || (a.as < b.as ? -1 : 1));
  const remove = live.map((f) => f.as).filter((as) => !kept.has(as)).sort();

  const groups = [];
  let group = null;
  let bytes = 0;
  const codeAt = send.findIndex((f) => rank(f) > 0);
  const code = codeAt < 0 ? [] : send.slice(codeAt);
  const codeBytes = code.reduce((sum, f) => sum + f.size, 0);
  const whole = code.length <= BATCH_FILES && codeBytes <= BATCH_BYTES;
  send.forEach((f, i) => {
    const first = whole && i === codeAt;             // keep the code together
    const n = first ? code.length : 1;
    const size = first ? codeBytes : f.size;
    if (!group || group.length + n > BATCH_FILES || bytes + size > BATCH_BYTES) {
      groups.push(group = []);
      bytes = 0;
    }
    group.push(f.as);
    bytes += f.size;
  });
  const removals = [];
  for (let i = 0; i < remove.length; i += BATCH_FILES) removals.push(remove.slice(i, i + BATCH_FILES));

  const peak = live.length + send.filter((f) => !old.has(f.as)).length;
  const removeFirst = peak > HOST_FILES && removals.length > 0;
  const batches = groups.map((files) => ({ files, remove: [] }));
  if (removeFirst) {
    const extra = Math.max(0, removals.length - 1);
    for (let i = 0; i < extra; i++) batches.unshift({ files: [], remove: [] });
    if (!batches.length) batches.push({ files: [], remove: [] });
    removals.forEach((r, i) => { batches[i].remove = r; });
  } else {
    removals.forEach((r, i) => {
      if (i === 0 && batches.length) batches.at(-1).remove = r;
      else batches.push({ files: [], remove: r });
    });
  }
  return { batches, peak, removeFirst };
}

const read = async (file) => {
  const { files } = JSON.parse(await readFile(file, 'utf8'));
  if (!Array.isArray(files) || files.some((f) => !f.as || !f.sha256)) throw new Error(file + ' is not a publish list');
  return files;
};

async function main(args) {
  const at = args.indexOf('--dist');
  const dist = resolve(at >= 0 ? args.splice(at, 2)[1] || '' : fileURLToPath(new URL('../../dist', import.meta.url)));
  if (args.length !== 1) throw new Error('usage: node tools/publish/diff.mjs <publish.json of the live version> [--dist <directory>]');
  const live = await read(args[0]);
  const next = await read(join(dist, 'publish.json'));
  for (const f of next) {
    const sha256 = createHash('sha256').update(await readFile(join(dist, f.as))).digest('hex');
    if (sha256 !== f.sha256) throw new Error(`${f.as} is not the file that was built; build again`);
  }
  const { batches, peak, removeFirst } = plan(live, next);
  const count = (key) => batches.reduce((sum, b) => sum + b[key].length, 0);
  console.error(`${count('files')} files to send, ${count('remove')} to remove, ${batches.length} batch(es); ${live.length} files live now, ${next.length} afterwards`);
  if (removeFirst) {
    console.error(`old and new files together (${peak}) pass the host's ${HOST_FILES}: removals go first, and the page is broken until the last batch is live`);
  }
  console.log(JSON.stringify({
    batches: batches.map(({ files, remove }) => ({ files: files.map((as) => ({ as, path: join(dist, as) })), remove })),
  }, null, 1));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.argv.slice(2)).catch((error) => {
    console.error('diff failed: ' + error.message);
    process.exit(1);
  });
}
