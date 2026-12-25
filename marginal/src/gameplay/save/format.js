/** What a save is, seen from outside: `{ v: 1, t, systems: { [id]: { v, … } } }` (DESIGN 4.11). Pure. */
export const VERSION = 1;
export const MOST = 64 * 1024;
/** Slot → key in `ctx.storage` and name of the document in the player's own store on the host. */
export const SLOTS = { auto: { key: 'marginal.save.auto', doc: 'auto' }, 1: { key: 'marginal.save.1', doc: 'slot1' } };

const plain = (o) => Boolean(o) && typeof o === 'object' && !Array.isArray(o);

/** 'ok', 'newer' (a later version of the game wrote it: leave it alone) or 'bad'. */
export function check(save) {
  if (!plain(save) || !Number.isInteger(save.v)) return 'bad';
  if (save.v > VERSION) return 'newer';
  return save.v === VERSION && Number.isFinite(save.t) && plain(save.systems) ? 'ok' : 'bad';
}

/** The save, or null when this game cannot use it. */
export const usable = (save) => (check(save) === 'ok' ? save : null);

/** As a document of the host's store: text, because a document there takes no lists in lists and nothing undefined. */
export const pack = (save) => ({ v: save.v, t: save.t, json: JSON.stringify(save) });

/** @returns {{ t: number|null, save: object|null, newer: boolean }} of a document; `save` null when it cannot be read */
export function unpack(doc) {
  const t = Number.isFinite(doc?.t) ? doc.t : null;
  if (Number.isInteger(doc?.v) && doc.v > VERSION) return { t, save: null, newer: true };
  try {
    const save = JSON.parse(doc.json);
    return { t, save: check(save) === 'ok' && save.t === t ? save : null, newer: check(save) === 'newer' };
  } catch { return { t, save: null, newer: false }; }
}

/** What the player is told about a save. @returns {{ t, x, z, money, missions, played }} `played` in minutes */
export function describe(save) {
  const { core, economy, missions, save: own } = save.systems;
  const whole = (n) => (Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0);
  return { t: save.t, x: core?.x, z: core?.z, money: whole(economy?.money), ...(economy?.currency === 'PTE' ? { currency: 'PTE' } : {}), missions: plain(missions?.done) ? Object.keys(missions.done).length : 0, played: whole(own?.played / 60) };
}

/** Bytes of every part, largest first. */
export function sizes(save) {
  const parts = Object.entries(save.systems).map(([id, part]) => [id, JSON.stringify(part).length]).sort((a, b) => b[1] - a[1]);
  return { total: JSON.stringify(save).length, most: MOST, parts: Object.fromEntries(parts) };
}
