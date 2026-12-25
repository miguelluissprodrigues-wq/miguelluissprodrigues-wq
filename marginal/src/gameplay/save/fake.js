/**
 * Stand-in for the store of the hosting page, for tests and the command `save.fakeHost`: only what `cloud.js` uses of it. Self-contained: a test may put its source into a page.
 * @param {{ latency?: number, data?: Record<string, object>, cached?: number, never?: boolean, hold?: boolean, refuse?: boolean, absent?: boolean, id?: string }} [o] `latency` ms of each call; `cached`: so many
 *   reads answer from the cache and find nothing; `never`: reads do not answer; `hold`: nothing answers until `release()`; `refuse`: writes fail; `absent`: the host says no
 */
export function createFakeHost(o = {}) {
  const docs = new Map(Object.entries(o.data ?? {})); const log = []; const held = []; let open = 0;
  const host = {
    options: o, docs, log, most: 0,
    release() { o.hold = false; for (const go of held.splice(0)) go(); },
    use: (name) => Promise.resolve(o.absent ? null : name === 'user' ? { id: () => Promise.resolve(o.id ?? 'me') } : { doc }),
  };
  const later = (make) => new Promise((resolve, reject) => {
    open++; host.most = Math.max(host.most, open);
    const go = () => { open--; try { resolve(make()); } catch (e) { reject(e); } };
    if (o.hold) held.push(go); else if (o.latency) setTimeout(go, o.latency); else queueMicrotask(go);
  });
  const doc = (path) => {
    if (path.split('/').length % 2) throw new TypeError('not the path of a document: ' + path);
    return {
      get() {
        log.push(['get', path]);
        if (o.never) return new Promise(() => {});
        return later(() => {
          const cached = o.cached > 0; if (cached) o.cached--;
          const value = cached ? undefined : docs.get(path);
          return { exists: value !== undefined, data: () => (value === undefined ? undefined : Object.freeze({ ...value })), metadata: { fromCache: cached } };
        });
      },
      set(value) {
        log.push(['set', path, value.t]);
        return later(() => { if (o.refuse) throw new Error('permission-denied'); docs.set(path, JSON.parse(JSON.stringify(value))); });
      },
    };
  };
  return host;
}
