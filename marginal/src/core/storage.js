/**
 * `ctx.storage` (DESIGN 4.11): the only code allowed to touch localStorage. Values are
 * JSON. Falls back to memory when the browser refuses storage and never throws.
 */
const PREFIX = 'marginal.';

/**
 * @param {() => Storage} [open] returns the backing store; may throw
 * @returns {{ available: boolean, get(key: string): any, set(key: string, value: any): boolean, remove(key: string): void }}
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
          return true;
        }
      } catch { /* quota or access: keep it for this session */ }
      memory.set(k, text);
      return false;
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
