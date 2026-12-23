/** Loads a data root from disk with the game's own loader (unit tests, tools). */
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { loadWorld } from '../../src/world/data/index.js';

/** Absolute path of the committed fixture world, with a trailing slash. */
export const FIXTURE = fileURLToPath(new URL('../fixtures/world/', import.meta.url));

export const fetchJson = async (path) => JSON.parse(await readFile(path, 'utf8'));
export const fetchBytes = (path) => readFile(path);

/** @param {string} [root] data root; default the fixture. @param {object} [more] extra loadWorld options */
export function loadFromDisk(root = FIXTURE, more = {}) {
  return loadWorld({ baseUrl: root.endsWith('/') ? root : root + '/', fetchJson, fetchBytes, ...more });
}
