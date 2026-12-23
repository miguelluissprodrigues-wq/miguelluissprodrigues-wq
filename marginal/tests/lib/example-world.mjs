/**
 * The worked examples of docs/DATA_FORMAT.md as data: tile 12_13 of the real world and a
 * road graph padded with filler records so that the example's real ids stay valid.
 */
import { readFileSync } from 'node:fs';

const classes = JSON.parse(readFileSync(new URL('../../tools/pipeline/overrides/classes.json', import.meta.url), 'utf8'));
const ids = Object.fromEntries(Object.entries(classes).map(([k, list]) => [k, Object.fromEntries(list.map((c) => [c.name, c.id]))]));

/** Stand-in for `world` with the real world's rectangle and flat ground at 14.5 m. */
export const REAL_WORLD = {
  bounds: { xMin: -6500, xMax: 6000, zMin: -7000, zMax: 2500 }, tileSize: 500, tilesX: 25, tilesZ: 19, classes, ids,
  manifest: { chunkTiles: 5, constants: { kerbHeight: 0.12, deckAbutment: 5 } },
  heightAt: () => 14.5, coverAt: () => 0, surfaceAt: () => 11,
};

/** The tile of section 7.1. */
export const TILE = JSON.parse(`{"v":1,"ix":12,"iz":13,
 "surf":{"cls":[12],"n":[5,-4],"xz":[880,1085,0,145,80,45,76,-45,0,-145,940,1140,40,0,0,40,-40,0]},
 "kerbs":{"q":[1,0,0,0],"width":[18],"n":[4],"xz":[688,975,125,-1,88,-8,56,-34]},
 "marks":{"q":[3,0,0,0],"type":[0,13,7],"edge":[9051,9051,9051],"s0":[150,700,880],"s1":[812,700,920],
          "o0":[0,15,-30],"o1":[0,15,30],"dir":[0,0,0]},
 "bld":{"q":[1,0,0,0],"n":[6],"xz":[1116,880,0,137,72,0,0,-72,43,0,0,-65],"base":[143],"height":[96],
        "floors":[3],"kind":[3],"roof":[2],"palette":[2],"style":[2],"mass":[18344],"flags":[1],
        "party":[17],"ref":[]},
 "trees":{"q":[1,0,0,0],"xz":[1012,1166],"species":[4],"scale":[115]},
 "props":{"q":[1,0,0,0],"type":[2],"xz":[1312,1009],"heading":[232],"y":[],"ref":[0,69]},
 "barriers":{"q":[1,0,0,0],"type":[0],"height":[18],"n":[3],"xz":[1285,1017,0,-141,113,-5]},
 "parking":{"q":[1,0,0,0],"kind":[1],"xz":[2241,468],"heading":[99],"y":[0,185]},
 "decks":{"q":[1,0,0,0],"kind":[0],"width":[90],"ends":[1],"edge":[9120],"n":[3],
          "xz":[2100,450,196,32,204,-32],"y":[186,-2,-2]},
 "rail":{"q":[0,0,1,0],"track":[0],"s0":[31204],"n":[3],"xz":[0,3564,587,44,663,82],"y":[41,0,1]}}`);

/** roads.json holding the example records of section 8 under their own ids. */
export function exampleRoads() {
  const N = 5200;
  const E = 9200;
  const nodeXZ = Array.from({ length: 2 * N }, (_, i) => (i & 1 ? 9000 : i * 10));     // a line of filler nodes
  const put = (n, x, z) => { nodeXZ[2 * n] = x; nodeXZ[2 * n + 1] = z; };
  put(4711, -4523, -4029);
  put(4718, -3718, -4460);
  put(5120, -2500, -4550);                          // where edge 9120 ends
  put(5119, -2900, -4550);
  const col = (v) => new Array(E).fill(v);
  const e = {
    a: col(0), b: col(1), n: col(0), xz: [213, -22, 214, -67, 194, -149, 196, 32], cls: col(6), name: col(0), lanesF: col(1), lanesB: col(1),
    speed: col(40), width: col(60), flags: col(0), level: col(0), ctlF: col(0), ctlR: col(0), yEdge: [9120], y: [186, -2, -2],
  };
  const edge = (i, v) => { for (const [k, x] of Object.entries(v)) e[k][i] = x; };
  edge(9051, { a: 4711, b: 4718, n: 3, name: 812, ctlF: 2 });
  edge(9110, { a: 10, b: 4718 });
  edge(9120, { a: 5119, b: 5120, n: 1, flags: 1, level: 1, ctlF: 4 });
  edge(9125, { a: 5120, b: 11, ctlR: 4 });
  edge(9153, { a: 12, b: 5120, ctlF: 4 });
  const names = Array.from({ length: 2392 }, (_, i) => (i ? 'Rua ' + i : ''));
  names[812] = 'Rua das Flores';
  const filler = Array.from({ length: 17 }, (_, i) => i);
  return {
    v: 1, nodes: { xz: nodeXZ, flags: new Array(N).fill(0) }, edges: e, names, turns: [18102, 18221],
    controls: { de: [18102], s: [930], kind: [2] },
    signals: {
      kind: [...filler.map(() => 1), 0], ref: [...filler.map(() => 0), 5120], n: [...filler.map(() => 0), 3], de: [18240, 18251, 18306], group: [0, 1, 0],
    },
    crossings: { edge: [9051], s: [900], flags: [1] }, busStops: { edge: [9051], s: [412], flags: [2] },
    rail: {
      n: [2, 3], xz: [0, 0, 100, 0, 59780, -8210, -7420, 1630, -9950, 2440], y: [50, 0, 62, -9, -12],
      stations: { track: [1], s: [13870], name: [2391] },
    },
  };
}
