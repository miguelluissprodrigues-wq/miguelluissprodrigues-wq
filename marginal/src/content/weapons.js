/**
 * Weapons, invented and generic, and every number of the combat system (docs/systems/combat.md). Plain data; ids never change, saves hold them.
 *
 * Metres, seconds, degrees for `spread`, `bloom` and `kick`, health points of 100 for `damage`.
 *   slot: place in the row of weapons (`SLOTS`); drive: may be fired from a vehicle
 *   damage: at the muzzle up to `near`, falls evenly to `damage · least` at `far`; nothing beyond `reach`; `pellets` a shot, each with that damage
 *   every: s between two shots; auto: goes on by itself while the trigger is held; held: s between shots of a weapon that does not, when it is held all the same
 *   spread: half angle of the cone of one who stands and aims; bloom: added by a shot, up to `bloomMost`, and lost by `calm` a second
 *   kick: [up, sideways at most] of the view at a shot, of which `KICK.back` comes back by itself
 *   clip, reload (`single`: that long for each round, and it can be broken off), reserve: most that can be carried beside the clip, give: rounds that come with a found one
 *   hits: share of shots that meet somebody who stands still, at 5, 20 and 50 m, for one who stands, aims at the chest and holds the trigger or taps at the pace `held`
 *   flash: fire at the muzzle: `size` m of the star, `long` m of the tongue, `side` m of the jets to either side and `gap` m behind the muzzle where they come from, `smoke` clouds, `light`, `heat` a shot puts into the barrel (1: it smokes)
 *   case: what falls out (`CASES`); sway: degrees that breathing moves the aim; hold: m within which assisted aim keeps to somebody with it
 *   loud: m within which a shot is heard; car: share of a vehicle's health that a round in the bodywork takes; shove: m/s of the push at who falls
 */
export const WEAPONS = {
  fists: { kind: 'melee', slot: 0, reach: 1.25, arc: 1.0, every: 0.46, hits: [13, 13, 24], string: 1.15, contact: 0.2, shove: 3.8, crime: 'punch' },
  baton: { kind: 'melee', slot: 1, reach: 1.6, arc: 1.0, every: 0.56, hits: [26, 26, 44], string: 1.3, contact: 0.24, shove: 4, crime: 'assault', length: 0.55 },
  pistol: {                                                                      // Lince
    kind: 'gun', slot: 2, drive: true, damage: 27, near: 18, far: 60, least: 0.45, reach: 110, every: 0.2, held: 0.34,
    spread: 0.65, bloom: 0.45, bloomMost: 2.4, calm: 3.2, kick: [0.85, 0.3], clip: 12, reload: 1.5, reserve: 120, give: 36, loud: 130, car: 0.014, shove: 2.6, sound: 'shot.pistol',
    flash: { size: 0.13, long: 0.24, smoke: 1, light: 1, heat: 0.07 }, case: 'small', sway: 0.2, hold: 50,
    hits: { 5: [0.97, 1], 20: [0.88, 1], 50: [0.38, 0.65] },
  },
  revolver: {                                                                    // Tágide
    kind: 'gun', slot: 3, damage: 52, near: 22, far: 70, least: 0.5, reach: 120, every: 0.48, held: 0.62,
    spread: 0.52, bloom: 1.3, bloomMost: 2.6, calm: 3, kick: [2.1, 0.5], clip: 6, reload: 2.3, reserve: 48, give: 18, loud: 170, car: 0.026, shove: 4.2, sound: 'shot.revolver',
    flash: { size: 0.17, long: 0.4, side: 0.13, gap: 0.16, smoke: 2, light: 1.6, heat: 0.12 }, case: 'long', sway: 0.24, hold: 60,
    hits: { 5: [0.97, 1], 20: [0.92, 1], 50: [0.55, 0.85] },
  },
  smg: {                                                                         // Zangão
    kind: 'gun', slot: 4, drive: true, damage: 15, near: 12, far: 45, least: 0.4, reach: 90, every: 0.085, auto: true,
    spread: 1.2, bloom: 0.28, bloomMost: 1.9, calm: 5, kick: [0.34, 0.26], clip: 30, reload: 1.9, reserve: 240, give: 90, loud: 130, car: 0.009, shove: 2, sound: 'shot.smg',
    flash: { size: 0.115, long: 0.2, smoke: 1, light: 0.8, heat: 0.045 }, case: 'small', sway: 0.17, hold: 40,
    hits: { 5: [0.95, 1], 20: [0.6, 0.92], 50: [0.1, 0.35] },
  },
  shotgun: {                                                                     // Trovão. `hits`: share of the shots of which a pellet meets
    kind: 'gun', slot: 5, damage: 13, pellets: 8, near: 7, far: 30, least: 0.18, reach: 55, every: 0.82, held: 0.82,
    spread: 2.6, bloom: 0.6, bloomMost: 1.2, calm: 2, kick: [2.9, 0.6], clip: 6, reload: 0.48, single: true, reserve: 48, give: 18, loud: 190, car: 0.011, shove: 5.5, sound: 'shot.shotgun',
    flash: { size: 0.23, long: 0.55, smoke: 3, light: 2, heat: 0.16 }, case: 'shell', sway: 0.3, hold: 32,
    hits: { 5: [0.99, 1], 20: [0.75, 1], 50: [0.18, 0.5] },
  },
  rifle: {                                                                       // Serra
    kind: 'gun', slot: 6, damage: 34, near: 45, far: 130, least: 0.6, reach: 220, every: 0.14, auto: true,
    spread: 0.2, bloom: 0.42, bloomMost: 1.9, calm: 3.4, kick: [0.75, 0.3], clip: 20, reload: 2.2, reserve: 120, give: 40, loud: 240, car: 0.028, shove: 3.4, sound: 'shot.rifle',
    flash: { size: 0.14, long: 0.34, side: 0.17, smoke: 1, light: 1.4, heat: 0.06 }, case: 'rifle', sway: 0.11, hold: 90,
    hits: { 5: [0.97, 1], 20: [0.96, 1], 50: [0.85, 1] },
  },
};
/** Empty cases: radius and length in m, a little larger than in life; colour. */
export const CASES = { small: { r: 0.0062, l: 0.024, color: 0xd0a04a }, long: { r: 0.006, l: 0.034, color: 0xc89a48 }, rifle: { r: 0.0068, l: 0.05, color: 0xc79343 }, shell: { r: 0.0112, l: 0.066, color: 0xa5281c } };
/** Seconds that cases and marks stay after the last one. */
export const STAY = { casing: 22, marks: 90 };
/**
 * What a hit throws up, by what is hit. dust: colour and cover of the clouds; puffs, big, speed, life of them; chips: [how many, colour, size m, m/s], sharp: they are splinters;
 * sparks; spout: a column of water; mark: the hole it leaves (`MARK` in marks.js), null: none; soft: cases fall on it without a sound
 */
export const HITS = {
  plaster: { dust: [0.66, 0.6, 0.5, 0.55], puffs: 3, big: 1.15, speed: 1.3, life: 0.7, chips: [6, 0.6, 0.53, 0.42, 0.011, 3], mark: 'plaster' },
  stone: { dust: [0.45, 0.43, 0.4, 0.42], puffs: 2, big: 0.9, speed: 1.5, life: 0.5, chips: [6, 0.36, 0.34, 0.31, 0.01, 4], sparks: 3, mark: 'stone' },
  wood: { dust: [0.5, 0.39, 0.26, 0.3], puffs: 1, big: 0.8, speed: 1, life: 0.45, chips: [11, 0.5, 0.34, 0.18, 0.011, 3.2], sharp: true, mark: 'wood' },
  metal: { dust: [0.32, 0.32, 0.33, 0.16], puffs: 1, big: 0.7, speed: 1, life: 0.35, sparks: 11, mark: 'metal' },
  glass: { dust: [0.75, 0.84, 0.87, 0.3], puffs: 1, big: 0.8, speed: 1, life: 0.35, chips: [11, 0.7, 0.85, 0.88, 0.016, 2.6], sharp: true, mark: null },
  earth: { dust: [0.3, 0.235, 0.16, 0.5], puffs: 4, big: 1.8, speed: 1.3, life: 0.65, chips: [9, 0.16, 0.12, 0.07, 0.016, 3], mark: null, soft: true },
  sand: { dust: [0.55, 0.45, 0.3, 0.62], puffs: 5, big: 1.9, speed: 1.5, life: 0.7, chips: [10, 0.5, 0.41, 0.27, 0.01, 3.4], mark: null, soft: true },
  leaf: { dust: [0.2, 0.26, 0.12, 0.2], puffs: 1, big: 0.8, speed: 0.8, life: 0.4, chips: [8, 0.1, 0.17, 0.05, 0.022, 1.8], sharp: true, mark: null, soft: true },
  water: { dust: [0.82, 0.9, 0.93, 0.35], puffs: 1, big: 1, speed: 0.6, life: 0.5, spout: true, mark: null, soft: true },
  cloth: { dust: [0.55, 0.53, 0.5, 0.4], puffs: 2, big: 1, speed: 1.3, life: 0.55, mark: null },
  tyre: { dust: [0.2, 0.2, 0.2, 0.4], puffs: 3, big: 0.9, speed: 1.6, life: 0.6, chips: [4, 0.03, 0.03, 0.03, 0.012, 2.4], mark: null },
};
/** The row, in its order. */
export const SLOTS = Object.keys(WEAPONS).sort((a, b) => WEAPONS[a].slot - WEAPONS[b].slot);

/** What a blow or a round counts where it lands. */
export const ZONES = { head: 1.9, torso: 1, arm: 0.7, leg: 0.6 };

export const AIM = {
  raise: 0.16, draw: 0.32, linger: 0.75,             // s until he can fire: from lowered, after a change; s he keeps it up after a shot from the hip
  walk: 1.1, loose: 1.9,                             // the spread of who walks (at 3 m/s) and of who has just raised it grows by these factors
  back: 0.62, settle: 7,                             // share of a kick that comes back, and how fast (1/s)
  cone: 0.6, range: 70,                              // rad and m in which assisted aim takes hold of a threat
  driveArc: 2.1, driveRange: 55, driveCone: 0.3,     // from a vehicle: rad to either side of the nose, m, rad beside the middle of the picture by mouse
  turn: 13, flick: 34, flickIn: 0.2,                 // 1/s at which the view goes to the target; px and s that make a flick
  look: 0.25, blind: 0.5,                            // s between two looks whether the line to him is free; s without one until assisted aim lets go of him
  late: 1.2,                                         // s that a tap waits for the weapon to come up
  drag: 0.0045,                                      // rad per px of the thumb on the fire button
};

/** Against the player. */
export const HARM = { npc: 0.36, cabin: 0.3, throughGlass: 0.55, gunman: 0.5, fists: 0.55 };          // `cabin`, `throughGlass`: chance that a round there meets whoever sits inside, him or others; `gunman`: he ducks, that share of it

/** People who are hurt: health of who has none of his own, s that they lie; the dead lie for `gone` s, or until he is `far` m away. */
export const PEOPLE = { health: 70, lie: 7, gone: 75, far: 90, shoveSpeed: 3.4 };

/**
 * What a round does beyond the health it takes, by zone. Not to the player.
 *   head: from `from` points on it takes all there is; leg: from `from` on it gives way, and he limps then (`limp` of his speed); arm: it hangs, what the right hand
 *   held falls; `skill` is what is left of his aim. limb: what may take one: a shotgun nearer than `near` m with `least` points in the limb, or, killing, with the chance
 *   `chance` in the trunk; anything called `kind` from `blast` points on.
 */
export const WOUND = {
  head: { from: 16, amount: 200 }, leg: { from: 9, limp: 0.5 }, arm: { from: 9, skill: 0.5 },
  limb: { near: 6, least: 26, chance: 0.6, kind: 'explosion', blast: 60 },
};

/** Blood. m, s. `pool`: radius under the dead and under who only lies there; `spread` s it takes; `soles`, `treads`: m that prints go on after a pool.
 * `thin`: for a phone that is short of time, the share of drops in a burst, of marks and of pools at once, and of the time a pool stays wet. */
export const BLOOD = {
  pool: [0.62, 0.26], spread: 14, wait: 1.3, behind: 4.2, soles: 9, treads: 14, step: 0.72, tread: 0.42, car: 4.5, dry: 50,
  thin: { drops: 0.7, marks: 0.55, pools: 0.6, wet: 0.5 },
};

export const CAR = {
  glassFrom: 0.62, engine: 0.27, engineTimes: 3,     // share of the height above which there is glass; of the length that is bonnet; a round there counts so many times
  smoke: 0.42, burn: 0.13, burnRate: 0.05, heat: 7,  // health at which it smokes and, after shots, burns; health a second then; player's health a second inside
  flames: 26,                                        // s
  flat: { grip: 0.84, brake: 0.93, spring: 0.62, drag: 0.6 },  // for each flat tyre; `drag`: share of its load that it holds back
};

/** Guards and Caixão's men. `keep` m from him by weapon. */
export const ENEMY = {
  most: 8, health: 80, skill: 0.45, walk: 1.5, run: 4.6, strafe: 1.7,
  sight: 38, hear: 45, cone: 1.25, notice: 0.45, forget: 14,
  keep: { fists: 0.95, baton: 1.2, pistol: 13, revolver: 14, smg: 11, shotgun: 7, rifle: 22 },
  burst: { fists: [1, 0.9], baton: [1, 1], pistol: [2, 1.25], revolver: [1, 1.3], smg: [5, 1.5], shotgun: [1, 1.5], rifle: [3, 1.5] },   // shots, s of rest
  cover: [2, 9], hide: [1.2, 2.6], giveUp: 0.3, lie: 5,
  miss: { skill: 2.2, target: 0.32, self: 0.5 },     // degrees: for no skill at all, for each m/s of the target, of himself
};

/**
 * What lies about in public places, by anchor. `side` and `ahead` in m from the anchor; the place is then moved to free ground. It comes back
 * after `days` days of the game. `after`: in the story not before this mission is done; free roam knows no such thing. `first`: his first firearm in the story, told and marked on the map while he has none.
 */
export const PICKUPS = [
  { id: 'station.baton', item: 'baton', anchor: 'meet.station', side: 9, ahead: 4, days: 1 },
  { id: 'quay.pistol', item: 'pistol', anchor: 'meet.fish_quay', side: 3, ahead: -4, days: 1, after: 'regresso', first: true },
  { id: 'oldtown.pistol', item: 'pistol', anchor: 'meet.oldtown_square', side: -5, ahead: 3, days: 1, after: 'regresso' },
  { id: 'monte.revolver', item: 'revolver', anchor: 'meet.monte_view', side: 3, ahead: 2, days: 2, after: 'regresso' },
  { id: 'gardens.smg', item: 'smg', anchor: 'meet.estoril_gardens', side: 7, ahead: 5, days: 2, after: 'regresso' },
  { id: 'dunes.shotgun', item: 'shotgun', anchor: 'meet.guincho_dunes', side: 4, ahead: 3, days: 2, after: 'regresso' },
  { id: 'boca.rifle', item: 'rifle', anchor: 'meet.boca', side: 4, ahead: -3, days: 3, after: 'regresso' },
  { id: 'beach.armour', item: 'armour', anchor: 'meet.beach_tamariz', side: 3, ahead: 3, days: 1 },
];
/** m; m; s that a dropped one lies; share of `give` in one that was dropped; how many dropped ones lie at once, by tier: the oldest goes. */
export const PICKUP = { radius: 1.7, auto: 1.1, dropped: 90, ammo: 0.5, most: { low: 5, medium: 9, high: 14, ultra: 18 } };
