/**
 * What the signal heads show. The `traffic` system decides; without one a fixed cycle on the simulation clock stands
 * in. Three-free.
 */
export const RED = 1;
export const AMBER = 2;
export const GREEN = 4;

const G0 = 26;                                      // seconds of green for the best-ranked road
const G1 = 18;
const CHANGE = 3;                                   // amber
const CLEAR = 2;                                    // all red
const WALK = 14;                                    // pedestrian green of a crossing signal
const FLASH = 4;                                    // of which blinking at the end
export const CYCLE = { junction: G0 + G1 + 2 * (CHANGE + CLEAR), crossing: G0 + CHANGE + CLEAR + WALK + CLEAR };

const NAMES = {
  red: RED, amber: AMBER, yellow: AMBER, green: GREEN, redAmber: RED | AMBER, off: 0,
};

/**
 * The state of the built-in cycle.
 * @param {'junction'|'crossing'} kind
 * @param {number} group 0 or 1 vehicles, 2 pedestrians
 * @param {number} t seconds on the clock of the signal
 * @returns {'red'|'amber'|'green'|'greenBlink'}
 */
export function cycleState(kind, group, t) {
  const total = CYCLE[kind];
  const s = ((t % total) + total) % total;
  const lights = (from, green) => (s >= from && s < from + green ? 'green' : s >= from + green && s < from + green + CHANGE ? 'amber' : 'red');
  if (kind === 'junction') {
    if (group === 0) return lights(0, G0);
    if (group === 1) return lights(G0 + CHANGE + CLEAR, G1);
    const from = G0 + CHANGE + CLEAR;
    if (s < from || s >= from + G1) return 'red';
    return s < from + G1 - FLASH ? 'green' : 'greenBlink';
  }
  if (group !== 2) return lights(0, G0);
  const from = G0 + CHANGE + CLEAR;
  if (s < from || s >= from + WALK) return 'red';
  return s < from + WALK - FLASH ? 'green' : 'greenBlink';
}

/** Lens bits of a state given as a name; `blink` states are dark in every other half second of `t`; `flash` is a blinking green. Unknown names: 0. */
export function lensBits(state, t) {
  if (typeof state !== 'string') return 0;
  if (state === 'flash') state = 'greenBlink';      // `traffic`: walkers may finish but not start
  const blink = /(Blink|Flash)$/.exec(state);
  const name = blink ? state.slice(0, -blink[0].length) : state;
  if (blink && t % 1 >= 0.5) return 0;
  return NAMES[name] || 0;
}

/** Junction signals joined by an edge of 30 m or less run on one clock: signal → the lowest index of its group. */
export function commonClocks(roads) {
  const { signals, edges } = roads;
  const node = new Map();
  const root = Array.from({ length: signals.count }, (_, i) => i);
  for (let i = 0; i < signals.count; i++) if (signals.kind[i] === 0) node.set(signals.ref[i], i);
  const find = (i) => (root[i] === i ? i : (root[i] = find(root[i])));
  if (node.size) {
    for (let e = 0; e < edges.count; e++) {
      if (edges.length[e] > 30 || !node.has(edges.a[e]) || !node.has(edges.b[e])) continue;
      const [a, b] = [find(node.get(edges.a[e])), find(node.get(edges.b[e]))];
      root[Math.max(a, b)] = Math.min(a, b);
    }
  }
  return root.map((_, i) => find(i));
}

/**
 * Asks `traffic`, or the built-in cycle.
 */
export class SignalStates {
  constructor(ctx) {
    this.ctx = ctx;
    this.clocks = commonClocks(ctx.world.roads);
    this.kinds = ctx.world.classes.signalKind;
  }

  /** @returns {string} state name of phase group `group` (0, 1 vehicles; 2 pedestrians) of a signal */
  state(signal, group) {
    const { systems, time, world } = this.ctx;
    const told = systems.traffic?.signalState?.(signal, group);
    if (typeof told === 'string') return told;
    if (!(signal >= 0 && signal < world.roads.signals.count)) return 'off';
    return cycleState(this.kinds[world.roads.signals.kind[signal]].name, group, time.now + (this.clocks[signal] * 17) % 60);
  }

  /** Lens bits for a prop `ref` (4 · signal + group). */
  bits(ref) {
    if (ref < 0) return 0;
    return lensBits(this.state(ref >> 2, ref & 3), this.ctx.time.now);
  }
}
