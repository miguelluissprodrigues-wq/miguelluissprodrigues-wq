/** When a piece of a job has to end: after `ms` milliseconds of its own (docs/systems/core.md: no slice over 2 ms). Three-free. */
const now = () => (typeof performance === 'undefined' ? 0 : performance.now());

/**
 * @returns {{ due(): boolean, begin(): void }} use as `if (p.due()) { yield; p.begin(); }`, and `begin` after every other yield
 */
export function pause(ms = 0.8) {
  let t = now();
  return { due: () => now() - t > ms, begin() { t = now(); } };
}

/** Length of (x, z). `Math.hypot` makes garbage. */
export const hyp = (x, z) => Math.sqrt(x * x + z * z);
