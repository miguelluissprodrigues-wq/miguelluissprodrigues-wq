/**
 * What `save` asks of the title menu (`src/ui/menu/screens.js`, docs/systems/save.md, "Needs from others"), put into the file the test page gets. Once the
 * file itself has it, it is served as it is. No tests here.
 */
import { readFile } from 'node:fs/promises';

const FILE = 'src/ui/menu/screens.js';
export const EDITS = [
  [`{ id: 'newGame', key: 'core.title.newGame', run: () => this._openSheet('newGame') }] : []),
`, `{ id: 'newGame', key: 'core.title.newGame', run: () => this._openSheet('newGame') }] : []),
      ...(ctx.systems.save?.slots[1] ? [{ id: 'load', key: 'save.load', run: () => { void ctx.systems.save.load('1'); } }] : []),
`],
  [`  _newGame() {
`, `  _newGame() {
    const { save } = this.ctx.systems;
    if (save) { this._closeSheet(); void save.newGame(); return; }
`],
  [`  drive(acts) {
`, `  drive(acts) {
    if (this.ctx.systems.save?.asking) return;       // its question stands over the title
`],
];

/** @returns {Promise<Record<string, string>>} for `files` of `launch` */
export async function patched() {
  let text = await readFile(new URL('../../' + FILE, import.meta.url), 'utf8');
  if (text.includes('save.newGame()')) return {};
  for (const [old, now] of EDITS) {
    if (text.split(old).length !== 2) throw new Error('screens.js is not what the edits were made for: ' + old.trim());
    text = text.replace(old, () => now);
  }
  return { [FILE]: text };
}
