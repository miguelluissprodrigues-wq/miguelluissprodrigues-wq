/**
 * Collision groups of DESIGN 6.3 R6: bit constants, the packed collision and solver words
 * of every body kind, and the packed query masks.
 */

const ALL = 0xffff;

/** Pack a membership and a filter into Rapier's `InteractionGroups` word. */
export const pack = (membership, filter) => ((membership << 16) | filter) >>> 0;

const TERRAIN = 0x01;
const STATIC = 0x02;
const KERB = 0x04;
const VEHICLE = 0x08;
const CHARACTER = 0x10;
const PROP = 0x20;
const SENSOR = 0x40;

const same = (membership, filter) => Object.freeze({ collision: pack(membership, filter), solver: pack(membership, filter) });

export const GROUPS = Object.freeze({
  TERRAIN, STATIC, KERB, VEHICLE, CHARACTER, PROP, SENSOR, ALL,

  /** `{ collision, solver }` packed words by body kind. */
  body: Object.freeze({
    terrain: same(TERRAIN, ALL),
    static: same(STATIC, ALL),
    kerb: same(KERB, CHARACTER | PROP),
    vehicle: Object.freeze({
      collision: pack(VEHICLE, TERRAIN | STATIC | VEHICLE | CHARACTER | PROP | SENSOR),
      solver: pack(VEHICLE, TERRAIN | STATIC | VEHICLE | PROP),
    }),
    character: Object.freeze({
      collision: pack(CHARACTER, TERRAIN | STATIC | KERB | VEHICLE | CHARACTER | PROP | SENSOR),
      solver: pack(CHARACTER, PROP),
    }),
    /** A character who is moved by the controller: it asks what stands in his way, the world need not look for it. */
    walker: Object.freeze({
      collision: pack(CHARACTER, VEHICLE | CHARACTER | PROP | SENSOR),
      solver: pack(CHARACTER, PROP),
    }),
    prop: same(PROP, ALL),
    // Not specified in R6: a trigger volume reports vehicles and characters, nothing else.
    sensor: same(SENSOR, VEHICLE | CHARACTER),
  }),

  /** Packed query masks (membership 0xFFFF), for `raycast`, `shapeCast` and raw Rapier queries. */
  mask: Object.freeze({
    wheel: pack(ALL, TERRAIN | STATIC | KERB | VEHICLE | PROP),
    ground: pack(ALL, TERRAIN | STATIC | KERB),
    sight: pack(ALL, TERRAIN | STATIC | VEHICLE | CHARACTER | PROP),
    character: pack(ALL, TERRAIN | STATIC | KERB | VEHICLE | PROP),
    /** What `character` stops at, but for the terrain. */
    things: pack(ALL, STATIC | KERB | VEHICLE | PROP),
    all: pack(ALL, ALL),
  }),
});

/** A query mask from a packed word, or from plain group bits such as `GROUPS.TERRAIN | GROUPS.STATIC`. */
export const queryMask = (mask) => (mask === undefined ? GROUPS.mask.all : mask >>> 16 ? mask : pack(ALL, mask));
