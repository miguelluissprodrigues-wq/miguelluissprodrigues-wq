/**
 * `ctx.storage` (DESIGN 4.11): the only code allowed to touch localStorage. Values are
 * JSON. Falls back to memory when the browser refuses storage and never throws.
 */
const PREFIX = 'marginal.';

/**
 * @param {() => Storage} [open] returns the backing store; may throw
 * @returns {{ available: boolean, get(key: string): any, has(key: string): boolean, set(key: string, value: any): boolean, remove(key: string): void,
 *   watch(fn: (key: string, value: any, kept: boolean) => void): () => void }}
 */
export function createStorage(open = () => window.localStorage) {
  let store = null;
  const memory = new Map();
  try {
    const s = open();
    s.setItem(PREFIX + 'probe', '1');
    if (s.getItem(PREFIX + 'probe') === '1') store = s;
    s.removeItem(PREFIX + 'probe');
  } catch {
    store = null;
  }
  const watchers = new Set();
  /** @param {boolean} kept what `set` returns @returns {boolean} the same */
  const told = (key, value, kept) => {
    for (const fn of watchers) {
      try { fn(key, value, kept); } catch (error) { console.warn('storage watcher:', error); }
    }
    return kept;
  };
  const full = (key) => {
    const k = String(key);
    return k.startsWith(PREFIX) ? k : PREFIX + k;
  };
  return {
    /** False when values last for this session only. */
    get available() {
      return store !== null;
    },
    /** @returns {any} the stored value, undefined when missing or unreadable */
    get(key) {
      const k = full(key);
      let text;
      if (memory.has(k)) {
        text = memory.get(k);
      } else {
        try {
          text = store ? store.getItem(k) : null;
        } catch {
          text = null;
        }
      }
      if (text === null || text === undefined) return undefined;
      try {
        return JSON.parse(text);
      } catch {
        return undefined;
      }
    },
    /** Is anything there, readable or not? `get` says undefined for both a missing and a spoilt value. */
    has(key) {
      const k = full(key);
      if (memory.has(k)) return true;
      try {
        return Boolean(store) && store.getItem(k) !== null;
      } catch {
        return false;
      }
    },
    /** @returns {boolean} true when the value will survive a reload */
    set(key, value) {
      const k = full(key);
      let text;
      try {
        text = JSON.stringify(value);
      } catch {
        return false;
      }
      if (text === undefined) return false;
      try {
        if (store) {
          store.setItem(k, text);
          memory.delete(k);
          return told(k, value, true);
        }
      } catch { /* quota or access: keep it for this session */ }
      memory.set(k, text);
      return told(k, value, false);
    },
    /**
     * Be told of every `set` that kept a value, here or for this session only, whoever called it: `fn(full key, value, survives a reload)`.
     * The value is the caller's object: do not change it. `gameplay/save.js` copies saves to the player's own store of the host this way.
     * @returns {() => void} stop
     */
    watch(fn) {
      watchers.add(fn);
      return () => { watchers.delete(fn); };
    },
    remove(key) {
      const k = full(key);
      memory.delete(k);
      try {
        if (store) store.removeItem(k);
      } catch { /* nothing to do */ }
    },
  };
}
