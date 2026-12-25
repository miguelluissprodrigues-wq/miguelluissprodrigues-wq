/**
 * Which builder draws which record. A builder is `function* (kit, site)`: it writes local metres into the kit and yields between
 * its parts (each under 2 ms). `site`:
 *
 * `{ rings, party, w, d, H, base, floors, palette, seed, ground: { at(x, z), min, max }, tables, furnish, landmark(id), light(x, y, z, o), world(x, z) }`
 * — rings local to a frame whose front (−z) is the side the building looks to, `H` the height of the record's eave over its
 * base (y = 0), `ground.at` the terrain below a local point, `world` the same for world coordinates, `landmark(id)` the local
 * place of another landmark, `light` asks for a real lamp there, `furnish` = false when another system draws the tables,
 * `free(x, z)` = in no carriageway and no other building, `enter(edge, out)` says where the way in is (`gate` = true: of several houses the one people come to).
 */
import * as churches from './churches.js';
import * as civic from './civic.js';
import * as forts from './forts.js';
import { SIGNS } from './signs.js';
import * as venues from './venues.js';

const deg = Math.PI / 180;
const { church } = churches;
const { slab, station } = civic;
const { fort } = forts;

/** Hospitals, both the same kind of building. */
const hospital = slab({ pattern: 'ribbon', bay: 5.4, bands: true, wall: '#f1f1ec', sign: SIGNS.hospital, signAt: 'wall', signHeight: 2.2, second: SIGNS.urgencia });

/** Landmark id → `{ build, front: bearing in degrees }`. Without `front` the building looks to the nearest street. */
export const LANDMARKS = {
  farol_de_santa_marta: { build: forts.santaMarta, front: 340 },
  farol_da_guia: { build: forts.guia, front: 0 },
  forte_de_sao_bras: { build: forts.saoBras, front: 80 },
  cidadela_de_cascais: { build: forts.citadel({ gateAt: [42.2, 15.1] }) },
  forte_da_cadaveira: { build: fort({ wear: 'white', keep: 0.5 }), front: 100 },
  forte_da_guia: { build: fort({ keep: 0.4 }), front: 45 },
  forte_de_oitavos: { build: fort({ keep: 0.32 }), front: 30 },
  forte_de_santo_antonio_da_barra: { build: fort({ wear: 'white', keep: 0.5, floors: 1 }), front: 20 },
  forte_de_sao_pedro: { build: fort({ wear: 'white', keep: 0.45, windows: true }), front: 0 },
  forte_do_guincho: { build: fort({ keep: 0.36 }), front: 105 },
  hotel_guincho: { build: fort({ wear: 'ochre', keep: 0.5, floors: 1, windows: true, label: SIGNS.hotel }), front: 80 },
  church_matriz: { build: church({ towers: 2, cap: 'dome', rise: 6.8 }), front: 270 },
  church_misericordia: { build: church({ towers: 1, cap: 'spire', rise: 5.4 }), front: 270 },
  church_navegantes: { build: church({ towers: 2, cap: 'dome', rise: 6.2, azulejo: true }), front: 226 },
  church_parede: { build: church({ towers: 1, cap: 'tiles', rise: 9 }), front: 224 },
  church_parque: { build: church({ towers: 0, bell: true, azulejo: true }), front: 248 },
  church_piedade: { build: church({ towers: 0, bell: true, tint: '#f1dfae' }), front: 0 },
  church_malveira: { build: church({ towers: 0, bell: true, azulejo: true }), front: 150 },
  church_boa_nova: { build: churches.modernChurch, front: 150 },
  station_cascais: { build: station('cascais'), front: 200 },
  station_estoril: { build: station('estoril'), front: 5 },
  station_monte_estoril: { build: station('monte_estoril'), front: 330 },
  station_parede: { build: station('parede'), front: 25 },
  station_sao_joao: { build: station('sao_joao'), front: 27 },
  station_sao_pedro: { build: station('sao_pedro'), front: 195 },
  casino: { build: civic.casino, front: 195 },
  hotel_bay: { build: slab({ pattern: 'balcony', bay: 3.6, balconies: true, sign: SIGNS.hotel, wall: '#f0ece2' }), front: 60 },
  hotel_gardens: { build: slab({ pattern: 'classic', bay: 3.1, storey: 3.1, roof: 'hip', sign: SIGNS.hotel, wall: '#f5f2ea', awnings: '#2c5a46', ground: 'arched', signHeight: 1.7 }), front: 285 },
  hospital: { build: hospital, front: 135 },
  hospital_alcoitao: { build: hospital, front: 95 },
  market_cascais: { build: civic.market, front: 205 },
  shopping_alcabideche: { build: civic.shopping },
  autodromo: { build: (k, s) => (s.floors === 2 && s.palette === 'white' ? civic.pits(k, s) : civic.grandstand(k, s)), front: 'circuit' },
};

/** Fallback per kind of landmark. */
export const KINDS = {
  fort: fort({}),
  lighthouse: forts.lighthouse,
  station: station('estoril'),
  casino: civic.casino,
  hotel: slab({ pattern: 'balcony', balconies: true, sign: SIGNS.hotel }),
  hospital,
  shopping: civic.shopping,
  circuit: civic.grandstand,
  church: church({ towers: 1 }),
  market: civic.market,
  stadium: civic.grandstand,
  harbour: slab({ pattern: 'ribbon' }),
};
/** For any other flagged record: a plain house with real windows and a roof. */
export const GENERIC = slab({ pattern: 'classic', roof: 'hip', ground: 'classic' });

/** Venue anchor id → `{ build, spec }`; `spec` in `venues.js` holds the size and the named points. */
export const VENUES = {
  'venue.nortada': { build: venues.nortada, spec: venues.VENUES.nortada },
  'venue.kiosk': { build: venues.nortada, spec: venues.VENUES.kiosk },
  'venue.mare_store': { build: venues.mareStore, spec: venues.VENUES.mare_store },
  'venue.bia_yard': { build: venues.biaYard, spec: venues.VENUES.bia_yard },
  'venue.quintela': { build: venues.quintela, spec: venues.VENUES.quintela },
  'venue.site_cabin': { build: venues.siteCabin, spec: venues.VENUES.site_cabin },
  'venue.spray_west': { build: venues.sprayTent, spec: venues.VENUES.spray_west },
  'venue.spray_east': { build: venues.sprayTent, spec: venues.VENUES.spray_east },
  'venue.garage_monte': { build: venues.garageMonte, spec: venues.VENUES.garage_monte },
  'venue.boat_shed': { build: venues.boatShed, spec: venues.VENUES.boat_shed },
  'venue.nigel_boat': { build: venues.nigelBoat, spec: venues.VENUES.nigel_boat, floats: true },
};
/** What is solid in a yard besides the walls: `(y(x, z)) → boxes`, see `SOLIDS` in `venues.js`. */
export const solidsAt = (id) => venues.SOLIDS[id.replace('venue.', '')] || null;
/** Any other venue record. */
export const VENUE = { build: venues.mareStore, spec: { size: [6, 12, 6], points: { door: [0, 7, Math.PI] } } };

/**
 * Things that belong to a landmark without a building record: drawn at a point of the world, in the tile that holds it.
 * The harbour light stands on the tip of the outer breakwater; its place comes from the landmark `marina_de_cascais`.
 */
export const EXTRAS = [
  { id: 'marina_de_cascais.light', near: 'marina_de_cascais', offset: [381, -170], front: 0, build: forts.pierLight, size: 5 },
];

/**
 * Runs the common builders over a made-up house, for nothing but the compiler of the engine: code that has never run is five times slower, and the
 * first church would otherwise cost a frame. A generator, for the loading screen.
 */
export function* rehearse(newKit) {
  const ring = [[-14, -9], [-14, 9], [14, 9], [14, -9]];
  const party = [[0, 0, 0, 0]];
  const site = () => ({
    frame: { x: 0, y: 0, z: 0, heading: 0.4 }, rings: [ring], party, w: 28, d: 18, H: 11, base: 0, floors: 2, palette: 'white', seed: 5, furnish: false, lights: [], door: null,
    tables: [[7, 0], [9, 2], [7, 3], [9, -2]].map(([x, z]) => ({ x, y: 0, z })), ground: { at: () => 0.2, min: 0.1, max: 0.3 },
    world: () => 0, landmark: () => null, light() {}, enter() {}, free: () => true,
  });
  for (const build of [KINDS.church, KINDS.fort, KINDS.station, KINDS.hotel, KINDS.casino, KINDS.hospital, KINDS.shopping, GENERIC, venues.nortada, venues.biaYard, venues.mareStore, venues.sprayTent, venues.garageMonte, venues.boatShed]) {
    const kit = newKit(site().frame);
    for (const _ of build(kit, site())) yield;
    kit.take();
    yield;
  }
}

/** Builder of a landmark, and whether it is its own (`dedicated`), that of its kind or the generic one. */
export function landmarkBuilder(id, kind) {
  if (LANDMARKS[id]) return { build: LANDMARKS[id].build, source: 'dedicated' };
  if (KINDS[kind]) return { build: KINDS[kind], source: 'kind' };
  return { build: GENERIC, source: 'generic' };
}

/** Bearing (radians) a landmark's front looks to, or null when the street decides. */
export function frontOf(id) {
  const f = LANDMARKS[id]?.front;
  return typeof f === 'number' ? f * deg : f || null;
}
