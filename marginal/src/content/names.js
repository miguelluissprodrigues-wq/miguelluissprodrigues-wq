/**
 * Display names (docs/GAME_DESIGN.md section 6 and C7). The only file that contains them:
 * everything else uses the neutral ids. Proper names, not translated.
 */

/** Vehicle id → display name; a service variant shows the name of its base. */
export const VEHICLE_NAMES = {
  city_a: 'Calhau',
  hatch_a: 'Poente',
  sedan_a: 'Enseada',
  estate_a: 'Enseada SW',
  suv_a: 'Arriba',
  coupe_a: 'Suão',
  super_a: 'Lestada',
  classic_a: "Sotavento '72",
  pickup_a: 'Restinga',
  van_a: 'Mareta',
  minibus_a: 'Mareta 12',
  tuk_a: 'Rebojo',
  bus_a: 'Barlavento',
  scooter_a: 'Zunido',
  moto_a: 'Vazante R',
  taxi_a: 'Enseada',
  police_a: 'Poente',
  police_b: 'Arriba',
  ambulance_a: 'Mareta',
};

/** Radio station id → name, in the order of the dial (GAME_DESIGN C7). The radio's own list is `radio.stations()`; `tests/unit/game.catalogue.test.mjs` holds the two together. */
export const STATION_NAMES = {
  marginal98: 'Contramaré FM',
  fadoeletrico: 'Fado Elétrico',
  baialounge: 'Baía Lounge',
  linhanoite: 'Linha Noite',
  ondaatlantica: 'Onda Atlântica',
  classicadacosta: 'Clássica da Costa',
};
