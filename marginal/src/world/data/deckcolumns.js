/**
 * Columns under bridges: shared by physics and the street renderer. Three-free.
 */
const SPAN = 26;                                    // metres a deck bridges without a column

/** Centreline of deck i: `{ length, at(s) → [x, y, z, dx, dz] }`. */
export function axis(decks, i) {
  const v0 = decks.vertStart[i];
  const n = decks.vertStart[i + 1] - v0;
  const cum = [0];
  for (let k = 1; k < n; k++) cum.push(cum[k - 1] + Math.hypot(decks.xz[2 * (v0 + k)] - decks.xz[2 * (v0 + k) - 2], decks.xz[2 * (v0 + k) + 1] - decks.xz[2 * (v0 + k) - 1]));
  return {
    length: cum[n - 1],
    at(s) {
      let k = 0;
      while (k < n - 2 && cum[k + 1] < s) k++;
      const v = v0 + k;
      const l = cum[k + 1] - cum[k] || 1;
      const t = (s - cum[k]) / l;
      const dx = decks.xz[2 * v + 2] - decks.xz[2 * v];
      const dz = decks.xz[2 * v + 3] - decks.xz[2 * v + 1];
      return [decks.xz[2 * v] + dx * t, decks.y[v] + (decks.y[v + 1] - decks.y[v]) * t, decks.xz[2 * v + 1] + dz * t, dx / l, dz / l];
    },
  };
}

/**
 * Where columns stand under a deck: arc lengths, none on a way of any kind below, at most about `SPAN` apart where the
 * ground allows. They never stand where something drives.
 */
export function columnsUnder(world, decks, i) {
  const kind = world.classes.deckKind[decks.kind[i]];
  if (kind.name === 'pier') return [];
  const { length, at } = axis(decks, i);
  if (length < SPAN) return [];
  const { surface } = world.classes;
  const half = kind.name === 'foot' ? 0.6 : decks.width[i] / 4 + 0.8;
  const free = (s) => {
    const [x, y, z, dx, dz] = at(s);
    if (y - kind.thickness - world.heightAt(x, z) < 2.6) return false;
    for (const a of [-1.2, 0, 1.2]) {
      for (const o of [-half, 0, half]) {
        const px = x + dx * a - dz * o;
        const pz = z + dz * a + dx * o;
        const c = surface[world.surfaceAt(px, pz)];
        if (c.family === 'road' || c.family === 'water' || c.name === 'ballast') return false;
        if (world.heightAt(px, pz) < 0.2) return false;
      }
    }
    return true;
  };
  const out = [];
  const divide = (a, b) => {
    if (b - a < SPAN) return;
    const mid = (a + b) / 2;
    for (let d = 0; d < (b - a) / 2 - 6; d++) {
      for (const s of d ? [mid - d, mid + d] : [mid]) {
        if (!free(s)) continue;
        divide(a, s);
        out.push(s);
        divide(s, b);
        return;
      }
    }
  };
  divide(0, length);
  return out;
}

/**
 * The columns of deck i: round, from `foot` (half a metre in the ground) to `top` (the underside of the slab), radius `r`.
 * @returns {{ x: number, z: number, foot: number, top: number, r: number }[]} metres
 */
export function columnsOf(world, decks, i) {
  const kind = world.classes.deckKind[decks.kind[i]];
  const single = kind.name === 'foot';
  const { at } = axis(decks, i);
  return columnsUnder(world, decks, i).flatMap((s) => {
    const [x, y, z, dx, dz] = at(s);
    const o = decks.width[i] / 4;
    return (single ? [0] : [-o, o]).map((side) => {
      const [px, pz] = [x - dz * side, z + dx * side];
      return { x: px, z: pz, foot: world.heightAt(px, pz) - 0.5, top: y - kind.thickness, r: single ? 0.32 : 0.55 };
    });
  });
}
