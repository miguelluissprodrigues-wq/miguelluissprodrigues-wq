/**
 * The assemble stage (tools/pipeline/stages/assemble.md): every case of its Python
 * self-test, then the assembled synthetic world read with the game's loader.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const python = root + '.venv/bin/python';
const selftest = root + 'tools/pipeline/assemble/selftest.py';
const skip = existsSync(python) ? false : 'no .venv';

const cases = skip ? [] : JSON.parse(execFileSync(python, [selftest, '--list'], { encoding: 'utf8' }));

test('the self-test lists its cases', { skip }, () => assert.ok(cases.length >= 14));

for (const name of cases) {
  test(`assemble: ${name}`, (t) => {
    const r = spawnSync(python, [selftest, name], { encoding: 'utf8', cwd: root });
    const line = r.stdout.trim().split('\n').pop();
    assert.ok(line, r.stderr);
    const result = JSON.parse(line)[name];
    if (typeof result === 'string' && result.startsWith('skip:')) return t.skip(result);
    return assert.equal(result, null, result ?? '');
  });
}

test('the validator runs as a command and names what is wrong', { skip }, () => {
  const run = (dir) => spawnSync(python, ['-m', 'tools.pipeline.common.validate', dir], { encoding: 'utf8', cwd: root });
  const good = run('.cache/out_pa');
  assert.equal(good.status, 0, good.stdout + good.stderr);
  const bad = run('tools/pipeline/overrides');
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /ERROR manifest\.json: missing/);
});

test('the game loader reads the assembled synthetic world', { skip }, async (t) => {
  const { checkWithLoader } = await import('../../tools/pipeline/check_with_loader.mjs');
  const { problems, notes, absent } = await checkWithLoader(root + '.cache/out_pa');
  if (absent) return t.skip(notes[0]);
  return assert.deepEqual(problems, []);
});
