/**
 * `ctx.debug`: error log and command registry (DESIGN 4.2, 9). `window.__game` is built on
 * top of it in `src/dev/gameapi.js`.
 */
const MAX_ERRORS = 100;

export function createDebug() {
  /** @type {{ id: string, where: string, message: string, stack: string, count: number }[]} */
  const errors = [];
  const cmd = {};
  return {
    errors,
    cmd,
    /** The debug camera; set by core at boot. */
    cam: null,
    /**
     * Record an error. The same message from the same place is counted, not repeated.
     * @param {string} id system id, or 'core'
     * @param {unknown} error
     * @param {string} [where] hook or job label
     */
    error(id, error, where = '') {
      const message = error && error.message ? error.message : String(error);
      const known = errors.find((e) => e.id === id && e.where === where && e.message === message);
      if (known) {
        known.count++;
        return;
      }
      if (errors.length >= MAX_ERRORS) return;
      errors.push({ id, where, message, stack: (error && error.stack) || '', count: 1 });
      console.error(`[${id}${where ? ' ' + where : ''}]`, error);
    },
    /**
     * Register a command, reachable as `__game.cmd['<id>.<name>'](…)`.
     * @param {string} name `'<system-id>.<name>'`
     * @param {(...args: any[]) => any} fn
     */
    register(name, fn) {
      if (!/^[a-z][\w-]*\.[\w.-]+$/i.test(name)) throw new Error("debug command names are '<id>.<name>': " + name);
      cmd[name] = fn;
    },
  };
}
