/**
 * Alert and police: every number and every list. Ids never change. Metres, seconds, m/s unless a name says otherwise.
 * Rules: docs/systems/heat.md and docs/systems/police.md.
 */

/**
 * What counts as a crime. `level`: the alert it raises to by itself; `points`: how much it adds to the mayhem that carries the
 * alert further; `cap`: the highest level it can lead to; `delay`: s that a witness needs to phone it in; `gone`: the call comes
 * to nothing when the player is further than this from the place by then; `arrest`: at level 1 a stop ends in an arrest instead of a warning.
 */
export const CRIMES = {
  // driving, only where a patrol sees it
  speeding: { level: 1, points: 2, cap: 1, patrol: true },
  wrongWay: { level: 1, points: 2, cap: 1, patrol: true },
  redLight: { level: 1, points: 2, cap: 1, patrol: true },
  pavement: { level: 1, points: 4, cap: 2, patrol: true },
  // seen by anybody
  parkedCar: { level: 1, points: 4, cap: 2, delay: 7, gone: 55 },
  crash: { level: 1, points: 5, cap: 2, delay: 6, gone: 60 },
  punch: { level: 1, points: 6, cap: 2, delay: 6, gone: 45 },
  carTheft: { level: 1, points: 8, cap: 2, delay: 8, gone: 70, arrest: true },
  threat: { level: 1, points: 10, cap: 3, delay: 6, gone: 60, arrest: true },
  hitAndRun: { level: 2, points: 26, cap: 3, delay: 6, gone: 110 },
  carjack: { level: 2, points: 20, cap: 3, delay: 6, gone: 110 },
  assault: { level: 2, points: 16, cap: 3, delay: 6, gone: 80 },
  failToStop: { level: 2, points: 10, cap: 2, patrol: true },
  // what comes out at a stop
  bribe: { level: 2, points: 8, cap: 2, patrol: true },
  weapon: { level: 2, points: 12, cap: 3, patrol: true },
  carried: { level: 1, points: 8, cap: 2, patrol: true, arrest: true },
  stolen: { level: 1, points: 8, cap: 2, patrol: true, arrest: true },
  wanted: { level: 1, points: 8, cap: 2, patrol: true, arrest: true },
  body: { level: 3, points: 30, cap: 4, patrol: true },
  // against the police: they know at once
  officerPunch: { level: 2, points: 18, cap: 3, police: true },
  policeHit: { level: 1, points: 16, cap: 4, police: true },
  policeRammed: { level: 3, points: 16, cap: 4, police: true },
  policeCarTheft: { level: 3, points: 30, cap: 4, police: true },
  officerDown: { level: 3, points: 45, cap: 5, police: true },
  policeWrecked: { level: 3, points: 45, cap: 5, police: true },
  gunfire: { level: 3, points: 9, cap: 5, delay: 4, gone: 200 },
  explosion: { level: 3, points: 60, cap: 5, delay: 3, gone: 260 },
  killing: { level: 3, points: 45, cap: 5, delay: 4, gone: 200 },
};
/** Other names under which systems report the same thing. */
export const ALIASES = { shot: 'gunfire', shooting: 'gunfire', gunshot: 'gunfire', brawl: 'punch', melee: 'punch', hit: 'punch', personHurt: 'assault', personDown: 'assault', runOver: 'hitAndRun', kill: 'killing', murder: 'killing', aim: 'threat' };
/** A kind nobody has told us about: judged by its severity 1…3. */
export const BY_SEVERITY = { 1: 'crash', 2: 'assault', 3: 'gunfire' };
export const SAME = { seconds: 6, metres: 30 };              // two reports of one kind within this are one crime

export const HEAT = {
  /** Mayhem at which a level is reached, and what it falls by in a second. */
  mayhem: [0, 0, 20, 90, 200, 380], cool: 0.35,
  /** s without sight until the search begins; then how long it lasts by level; radius of the zone at its start. */
  lost: 1,
  search: [0, 14, 20, 26, 42, 60],
  zone: [0, 90, 130, 180, 240, 300], shrink: 0.35,
  /** The bar falls slower inside the zone, faster outside; and in a safehouse. */
  inside: 0.75, outside: 1.5, hidden: 3,
  respray: 2,                                                 // clears up to this level
  fines: [0, 60, 150, 300, 600, 1000], hospital: 200,
  resisting: { speed: 7, seconds: 8 },                        // after the order at level 1: faster than this for so long is flight
  crashFrom: 1.6, parkedFrom: 1.4, policeFrom: 2,             // change of speed (m/s) from which a collision counts
  hits: { count: 3, seconds: 45 },                            // so many blows at police vehicles are ramming
  leave: { metres: 45, seconds: 25, stop: 2.5 },              // hit somebody and be so far away without having stopped
};

/** Driving in sight of a patrol. */
export const DRIVING = {
  over: 1.4, plus: 12,                                        // limit · over + plus, km/h
  speeding: 1.6, wrongWay: 1.8, wrongSide: 5, pavement: 1.1,  // s that it has to last
  slow: 6,                                                    // m/s: slower than this nothing of it counts
  again: 20,                                                  // s until the same offence counts again
};

/**
 * Kinds of police. `sight` m by day ahead, `back` behind; `speed` km/h, the most they drive; `role` see pursuit.js; `crew`:
 * how many sit in the vehicle; `out`: how many of them get out. `outfit` replaces parts of the preset `police` until the
 * people system has a preset of the name in `preset`; `livery`: clothes of the vehicle models for an ordinary type.
 */
// White, navy and coral, as on the vehicles.
const SHIRT = 0xE9E4D6; const NAVY = 0x1B2F5C; const CORAL = 0xE8603C; const DARK = 0x16181B; const GREY = 0x7C8791;
export const KINDS = {
  patrol: {
    vehicle: ['police_a', 'police_b'], prefer: [], crew: 2, out: 1, sight: 75, back: 36, speed: 165, role: 'chase', health: 100,
    preset: 'policePatrol',
    outfit: { top: { kind: 'shirt', color: SHIRT, sleeve: 0.42, tuck: true, badge: true }, bottom: { kind: 'trousers', color: NAVY, cut: 'regular' }, shoes: { kind: 'boot', color: DARK }, hat: { kind: 'police', color: NAVY, trim: CORAL }, items: ['dutybelt', 'radio'] },
  },
  traffic: {
    vehicle: ['moto_a'], prefer: ['police_moto_a'], crew: 1, out: 0, sight: 90, back: 40, speed: 190, role: 'shadow', health: 100, color: 0xECEDE6, livery: 'police', mainRoads: true,
    preset: 'policeTraffic',
    outfit: { top: { kind: 'shirt', color: 0xE8E6DA, sleeve: 1, tuck: true, badge: true }, over: { kind: 'hivis', color: 0xE6D23A }, bottom: { kind: 'trousers', color: NAVY, cut: 'slim', bands: true }, shoes: { kind: 'boot', color: DARK, tall: true }, hat: { kind: 'helmet', color: 0xECEDE6, trim: NAVY }, items: ['gloves', 'dutybelt'] },
  },
  foot: {
    crew: 1, sight: 50, back: 14, health: 100, role: 'foot',
    preset: 'policeFoot',
    outfit: { top: { kind: 'polo', color: SHIRT, badge: true }, bottom: { kind: 'trousers', color: NAVY, cut: 'regular' }, shoes: { kind: 'shoe', color: DARK }, hat: { kind: 'cap', color: NAVY, trim: CORAL }, items: ['dutybelt', 'radio'] },
  },
  detective: {
    vehicle: ['sedan_a'], prefer: ['police_plain_a'], crew: 2, out: 1, sight: 80, back: 45, speed: 190, role: 'flank', health: 100, livery: 'unmarked', colors: [0x23282E, 0x4A4F55, 0x3A2A2C],
    preset: 'policeDetective',
    outfit: { top: { kind: 'shirt', color: 0xDDD6C6, sleeve: 0.62, tuck: true }, over: { kind: 'gilet', color: 0x5A4A3C }, bottom: { kind: 'trousers', color: 0x5B5548, cut: 'regular' }, shoes: { kind: 'shoe', color: 0x3A2A20 }, hat: null, glasses: { kind: 'sun', color: 0x1A1715, lens: 0x15181C }, items: ['lanyard', 'belt'] },
  },
  intervention: {
    vehicle: ['van_a'], prefer: ['police_van_a'], crew: 3, out: 2, sight: 75, back: 45, speed: 145, role: 'chase', health: 160, color: 0x1D2940, livery: 'police',
    preset: 'policeIntervention',
    outfit: { top: { kind: 'knit', color: GREY }, over: { kind: 'hivis', color: 0x14264D }, bottom: { kind: 'trousers', color: GREY, cut: 'wide', bands: true }, shoes: { kind: 'boot', color: DARK, tall: true }, hat: { kind: 'helmet', color: CORAL, trim: 0xF1EEE4 }, items: ['dutybelt', 'gloves', 'radio'] },
  },
};

/**
 * What comes at each level. `units`: most of a kind at once, in the order in which they are sent; `every`: s between two;
 * `skill`: of their drivers in a pursuit, a part of the grip they dare to use and of how hard they catch up; `pit`: may push the player's vehicle, one try of all of them in so many s; `box`: try to enclose it; `block`: road blocks at once on his way, `blockEvery` s, `heavy` with the van, `spikes`;
 * `close`: the streets that lead away from him are closed too (`TIERS.closed` of them); `arms`: officers may fire; `heli`.
 */
export const RESPONSE = [
  { units: {}, every: 0 },
  { units: { patrol: 1 }, every: 0, skill: 0.9 },
  { units: { patrol: 2, traffic: 1 }, every: 7, skill: 0.57, box: true },
  { units: { patrol: 2, traffic: 1, detective: 1 }, every: 9, skill: 0.76, box: true, pit: 14, block: 1, blockEvery: 38, arms: true },
  { units: { patrol: 3, detective: 2, traffic: 1, intervention: 1 }, every: 6, skill: 0.9, box: true, pit: 8, block: 2, blockEvery: 30, heavy: true, spikes: true, arms: true, heli: true },
  { units: { patrol: 4, intervention: 2, detective: 2, traffic: 2 }, every: 4, skill: 1, box: true, pit: 5, block: 2, blockEvery: 20, heavy: true, spikes: true, arms: true, heli: true, close: true },
];

/**
 * Per tier: `units` with a vehicle at most by level, `closed` streets at level 5, `patrols` that drive the town, `officers` on foot at most, `appear` m from
 * the camera beyond which a unit may come and go in plain view.
 */
export const TIERS = {
  low: { units: [1, 2, 3, 3, 5, 6], closed: 2, patrols: 1, officers: 4, posts: 1, appear: 175 },
  medium: { units: [1, 2, 3, 4, 6, 8], closed: 3, patrols: 1, officers: 6, posts: 2, appear: 240 },
  high: { units: [2, 2, 3, 4, 7, 9], closed: 4, patrols: 2, officers: 7, posts: 2, appear: 280 },
  ultra: { units: [2, 2, 3, 4, 7, 9], closed: 4, patrols: 2, officers: 7, posts: 2, appear: 350 },
};

/** On a phone each of them costs four times the script: fewer at once, the same kinds (docs/PHONE.md 5). */
export const PHONE_TIERS = {
  low: { ...TIERS.low, units: [1, 2, 3, 3, 4, 5], officers: 3 },
  medium: { ...TIERS.medium, units: [1, 2, 3, 3, 5, 6], closed: 2, officers: 4, posts: 1 },
  high: { ...TIERS.high, units: [1, 2, 3, 4, 5, 7], closed: 3, patrols: 1, officers: 5 },
  ultra: { ...TIERS.ultra, units: [1, 2, 3, 4, 6, 8], closed: 3, patrols: 1, officers: 6 },
};
/** What the pace keeper sheds (`police.units`): a vehicle at levels 3 to 5, an officer, a street, the second at a post. Up to level 2 nothing: that is the pursuit itself. */
const LESS = (row) => ({ ...row, units: row.units.map((n, level) => (level < 3 ? n : Math.max(3, n - 1 - Math.floor(level / 5)))), officers: Math.max(3, row.officers - 2), closed: Math.max(1, row.closed - 1), patrols: 1, posts: 1 });
/** The row in force. @param {string} quality @param {boolean} phone @param {number} shed 0, 1 */
export function tierRow(quality, phone, shed = 0) {
  const row = (phone ? PHONE_TIERS : TIERS)[quality] ?? TIERS.low;
  return shed ? LESS(row) : row;
}

export const POLICE = {
  spawn: { near: 85, far: 260, clear: 9, ahead: 0.5 },        // m; nothing within `ahead` rad of his nose nearer than 160 m
  leave: 90,                                                  // m: units that give up go when nobody sees them and they are this far
  lostAt: 420,                                                // m: too far behind to be of use
  // Level 1: m, m/s, s of talk; `choose`: s after the order in which nothing he does counts against him; `spared`: so many stops for a small offence end in a word, those after cost the fine
  stop: { near: 22, still: 1.2, talk: 3.2, choose: 4, spared: 1 },
  urge: 10,                                                   // s in one alert that the panel tells him to put the weapon away
  /** The bar before every arrest, in a vehicle: below `still` m/s and boxed in for `seconds`, by one unit alone, as long as none of them is at his door, `alone`; free again it is empty after 1 / `ease` s. */
  arrest: { still: 1.4, unit: 10, officer: 3.4, seconds: 6, alone: 9, ease: 0.55 },
  /**
   * The same on foot: somebody within `reach` m of him, for `seconds`. Faster than `loose` m/s one of them cannot hold him; `pack` or more of them can, up to `run`. A blow at the one
   * who holds him takes `shove` off the bar and sends that officer reeling for `reel` s. Nobody is taken lying down: there the bar goes at half the pace, never beyond `lying`, and
   * stands still for `rise` s after he is on his feet again.
   */
  grab: { reach: 1.35, seconds: 3, ease: 0.8, loose: 2.4, pack: 2, run: 4.6, shove: 0.5, reel: 1.6, lying: 0.6, rise: 0.5 },
  surrender: { still: 0.5, seconds: 2.2, calm: 1 },           // m/s, s until his hands go up, m/s below which nobody fires at one with empty hands
  baton: { reach: 1.5, every: 1.5, harm: [0, 0, 6, 9, 11, 11], leaves: 12, alone: 2.4 },                 // `alone`: s between blows of one who has nobody with him, and they do not fell
  fire: { from: 6, to: 38, every: 1.6, stance: 0.55, apart: 11 },   // m, m, s, s that he stands for a shot; m at which they stop before one with a gun in his hand
  // After `wind` s of running he tires, over `tires` s, down to `spent` m/s; standing gives it back twice as fast.
  officer: { walk: 1.5, run: 5.7, height: 1.78, back: 14, forget: 70, wind: 6, tires: 7, spent: 3 },
  pit: { from: 9, to: 24 },                                   // m/s
  block: { ahead: [130, 330], gap: 3.9, room: 14, most: 18.5, keep: 130, life: 55, pair: 2 },   // m; `most`: widest road they can close; `pair`: s after the first that the second way out is closed
  spikes: { grip: 0.62, top: 0.6 },
  lamps: 50,                                                  // m: by night only the nearest with a siren has his head lamps on within this
  searchlight: 3200,                                          // cd at night, seen from 46 m
  warm: { follow: 2.5, known: 0.7 },                          // s after they lost him: so long they follow the way he took, and so long they still know it
  crumbs: { step: 2.5, count: 160, reach: 13 },
  look: 6,                                                    // ticks between two looks of one unit
  hoursLater: 4, night: 0.72, unknown: 0.45, crouch: 0.65,
};

/** Where officers stand about: public places, by anchor. */
export const POSTS = ['meet.station', 'respawn.police', 'meet.oldtown_square', 'meet.fish_quay', 'meet.beach_conceicao', 'meet.estoril_gardens', 'meet.beach_tamariz', 'meet.drop_square', 'meet.sao_pedro_station', 'meet.alcabideche_square', 'meet.boca'];

/**
 * Officers are people: each has a temper, drawn from who he is (`temperOf` in src/ai/police/temper.js). `share` of the force; `patience` s that he waits for an answer; `talk`: chance that words
 * help; `look`: chance that he looks into pockets; `far`: m that he runs after somebody at level 1 or 2 before he lets him go; `mercy`: chance that an offence stays with a word even after the first.
 */
export const TEMPERS = {
  book: { share: 0.36, patience: 13, talk: 0.2, look: 0.75, far: 190, mercy: 0 },
  easy: { share: 0.32, patience: 18, talk: 0.78, look: 0.15, far: 80, mercy: 0.35 },
  nervous: { share: 0.18, patience: 9, talk: 0.42, look: 0.6, far: 130, mercy: 0.1 },
  bent: { share: 0.14, patience: 14, talk: 0.3, look: 0.6, far: 70, mercy: 0 },
};
/** How much less words help, by what he has done; `known`: when the force remembers him. */
export const WORDS = { speeding: 0.1, wrongWay: 0.1, redLight: 0.05, pavement: 0.15, parkedCar: 0.1, crash: 0.15, punch: 0.25, policeHit: 0.35, known: 0.15, out: 0.2 };

/**
 * A stop (GAME_DESIGN C11). m, s, m/s. `signal`: the patrol gives its signal within this; `burst` s of siren, `flash` s of head lamps; `behind` m from bumper to bumper, `angle` m that its nose stands out to the left;
 * `fast` km/h: on a street with this limit or more he has to leave the lane, with `move` s to do it; `creep`: m he may roll during the talk; `away` m on foot; `line` s of a line; `look` s of a look into his pockets;
 * `drop` s to put a weapon away; `kerb`: m ahead at which the display shows a place; `bribe` € where the year has no price of its own; `leave` s that a patrol waits for its officer.
 */
export const STOP = { signal: 34, burst: 1.3, flash: 1.6, behind: 2.6, angle: 1.3, fast: 80, move: 10, creep: 6, away: 9, line: 2.8, look: 2.2, drop: 5, kerb: [35, 130], bribe: [30, 50], leave: 14 };

/**
 * Checks without an offence: at random, seeded, never twice within `apart` s, none in the first `first` s, none in a mission. `chance` a second while a patrol has him in sight within `near` m; `known`: so many times as likely
 * when they remember plate, car or face. `sure`: s of looking until somebody who is wanted is recognised, within `plate` m of the plate, `face` m of the face. `gun`: s between two orders to put a weapon away.
 */
export const CHECK = { apart: 600, first: 240, near: 60, chance: 0.008, known: 14, plate: 45, face: 16, sure: 2.5, gun: 60, ahead: 26 };

/** What the force remembers, in s by the level of the offence. It goes faster (`times`) in another vehicle and in other clothes; new paint ends what they know of the car and leaves `paint` of the rest. `most` records. */
export const MEMORY = { seconds: [0, 150, 330, 600, 900, 1200], other: 2, clothes: 2, paint: 0.5, again: 1.3, close: 22, grave: 3, most: 8 };

/**
 * A pursuit with a plan. `every` s between two looks at the ways he can take, `reach` m of them, `least` probability of a place; `margin` [s, s] that somebody has to be there before him; `near` m from him at least; `apart` m between two places;
 * `turn`, `rank`: how much a sharp turn and a smaller street count against a way; `fast` km/h: nobody drives against the traffic there.
 */
export const PLAN = { every: 1, reach: 900, least: 0.07, margin: [1.5, 30], near: 70, apart: 60, turn: 1.1, rank: 0.35, fast: 80, stay: 9 };

/** On foot: `ring` m between two rounds of the search, `pace` s a place, `hide` m round the last place in which they look behind things; `spread` m between two who run after him; `cover` m to something to stand behind, `side` rad round him that the second goes, `keep` m from an armed man, `shots` between two moves. */
export const FOOT = { ring: 7, pace: 5, hide: 24, spread: 5, cover: 14, side: 1.1, keep: 15, shots: 2 };

/**
 * For whoever plays the badge (docs/STORY.md 6). m, s. `lamp` m ahead at which drivers answer his lamp; `answer` s until most stop; `hold` s of the bar of an arrest by him, `reach` m; `search` s; `desk` m from the station's door; `see` m at which a colleague sees what he does;
 * `help` standing from which one patrol comes when he calls, `block` for a road block; `colleague` eyes up to which they treat him as one of them; `seconds` that they stay, `come` s after which they give up on the way.
 */
export const BADGE = { lamp: 40, answer: 4, hold: 3, reach: 1.7, search: 6, desk: 16, see: 32, help: 30, block: 60, colleague: 3, seconds: 90, come: 180, goods: [60, 600] };
/** What a way of treating somebody opens (eyes, in quarters) and what it does to the standing. `saw`: only when somebody sees it. */
export const DEEDS = {
  stop: { standing: 1 }, nothing: { eyes: 0.25 }, fined: { standing: 2 }, pocketed: { eyes: 0.25, saw: true, standing: -1 }, letGo: { eyes: 1, saw: true, standing: -3 }, partner: { eyes: 2, saw: true, standing: -3 },
  arrest: { standing: 10, eyes: -1 }, grave: { standing: 30, eyes: -1 }, handed: { standing: 5, eyes: -0.5 }, empty: { standing: -10, eyes: 0.25 }, short: { eyes: 1 }, plantedOut: { eyes: 2, standing: -20 },
  round: { eyes: 1 }, force: { eyes: 2, standing: -5 }, bystander: { eyes: 3, standing: -20 }, lamp: { eyes: 0.25 }, drive: { eyes: 0.25 },
};
