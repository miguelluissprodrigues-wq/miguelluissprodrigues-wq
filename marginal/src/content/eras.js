/**
 * The five parts of the saga (docs/STORY.md 3), what the town wears in each and what was not built yet. Plain data; read through `ctx.era`
 * (docs/systems/era.md). Sums are in the money of the part: whole escudos until the end of 2001, euros after. "By ear": nobody who was there
 * has confirmed the figure (STORY 5); it must be checked before it ships.
 */

/** Escudos for one euro, fixed on 31 December 1998. */
export const RATE = 200.482;

/** The first day on which the purse holds euros. */
export const EURO_FROM = '2002-01-01';

/**
 * In order. `from` is the day on which a part begins in free roam, `to` the last day its calendar reaches (null: it goes on); `title` and `line`
 * are the words of its card (STORY 3).
 */
export const PARTS = [
  {
    part: 1, id: '1987', from: '1987-06-12', to: '1989-06-13', years: '1987–1989', roman: 'I', title: ['High Water', 'Preia-Mar'],
    line: ['Cascais, Friday, 12 June 1987 · the eve of Saint Anthony', 'Cascais, sexta-feira, 12 de junho de 1987 · véspera de Santo António'],
  },
  { part: 2, id: '1996', from: '1996-06-12', to: '1999-08-05', years: '1996–1999', roman: 'II', title: ['North Wind', 'Nortada'], line: ['Cascais, 1996', 'Cascais, 1996'] },
  { part: 3, id: '2002', from: '2002-02-01', to: '2008-12-31', years: '2002–2008', roman: 'III', title: ['Undertow', 'Ressaca'], line: ['Cascais, February 2002', 'Cascais, fevereiro de 2002'] },
  { part: 4, id: '2011', from: '2011-06-12', to: '2016-12-31', years: '2011–2016', roman: 'IV', title: ['Fog', 'Nevoeiro'], line: ['Cascais, 2011', 'Cascais, 2011'] },
  // The first day of the game is a 22 June (the postmark of `ui/hud/papers.js`); the year follows from the ages of STORY 8.1.
  { part: 5, id: 'now', from: '2026-06-22', to: null, years: '', roman: 'V', title: ['Low Water', 'Baixa-Mar'], line: ['Cascais, today', 'Cascais, hoje'] },
];

/**
 * `ctx.era.number(name)`: one figure for each part, I to V. The last is today's and leaves everything as it is: a factor of 1, an addition of 0.
 * Only the six tenths of the traffic in 1987 are the bible's; all others are by ear.
 */
export const NUMBERS = {
  'traffic.density': [0.6, 0.8, 0.95, 0.9, 1],      // factor on the vehicles that drive
  'traffic.parked': [0.55, 0.8, 0.95, 0.95, 1],     // factor on the parked ones
  'traffic.onPavement': [0.35, 0.3, 0.15, 0.05, 0], // share of the kerb's parked cars that stand half on the pavement, beyond today's
  'peds.density': [0.8, 0.9, 0.95, 0.9, 1],         // factor on the people in the street
  'peds.tourists': [0.3, 0.5, 0.7, 0.8, 1],         // factor on the share of visitors among them
  'peds.novela': [0.4, 0.6, 0.85, 1, 1],            // factor between 21 and 22 h, on top of `peds.density`
  'lamps.share': [0.6, 0.85, 1, 1, 1],              // share of the street lamps that stand
  'lamps.power': [0.7, 0.9, 1, 1, 1],               // factor on what one of them gives
  'lamps.sodium': [1, 0.85, 0.6, 0.3, 0],           // 0 the tint it has today … 1 all of it orange (`tint` of `streets.lampsNear`)
  'police.units': [-1, 0, 0, 0, 0],                 // added to the units of every level of the alert, at least one
  'police.delay': [1.5, 1.2, 1, 1, 1],              // factor on the time until they come
  'police.helicopter': [0, 1, 1, 1, 1],             // 0: there is none
  'print.fade': [1, 0.45, 0.15, 0, 0],              // how far the picture is an old print: lifted blacks, amber lights, cyan shadows
};

/**
 * Money by part: `ctx.era.money(kind)`. `pay` a street mission, least and most · `wage` a month at the minimum wage · `detective` his month and a night's
 * hours · `fines` the slip of an arrest by level 0…5 · `patrol` what a patrolman takes · `prices` the ten everyday things of STORY 5.
 * Part V is what the built game charges (`HEAT` in `content/police.js`); null: it has no such figure. Parts II to IV wait for their own
 * sheets: by ear.
 */
const S = (o) => Object.freeze(o);
export const MONEY = [
  S({
    pay: [5000, 10000], wage: 25200, detective: [60000, 6000], fines: [0, 1500, 4000, 8000, 15000, 25000], hospital: 5000, respray: 6000, patrol: [1000, 5000],
    usedCar: 250000, engine: 1500000, flat: 2500000,
    prices: S({ petrol: 115, roll: 5, milk: 65, bica: 30, beer: 50, newspaper: 50, cigarettes: 110, americanos: 220, sardines: 250, call: 10, train: 85 }),
  }),
  S({
    pay: [15000, 40000], wage: 54600, detective: [190000, 15000], fines: [0, 5000, 12000, 25000, 50000, 90000], hospital: 15000, respray: 25000, patrol: [5000, 20000],
    usedCar: 600000, engine: 4000000, flat: 12000000,
    prices: S({ petrol: 160, roll: 15, milk: 110, bica: 70, beer: 120, newspaper: 120, cigarettes: 350, americanos: 350, sardines: 900, call: 20, train: 180 }),
  }),
  S({
    pay: [150, 400], wage: 348, detective: [1400, 90], fines: [0, 50, 120, 240, 480, 800], hospital: 120, respray: 150, patrol: [50, 150],
    usedCar: 4000, engine: 25000, flat: 110000,
    prices: S({ petrol: 0.9, roll: 0.1, milk: 0.6, bica: 0.5, beer: 0.8, newspaper: 0.7, cigarettes: 2, americanos: 2, sardines: 6, call: 0.2, train: 1.2 }),
  }),
  S({
    pay: [200, 500], wage: 485, detective: [1600, 60], fines: [0, 60, 140, 280, 550, 900], hospital: 180, respray: 180, patrol: [50, 200],
    usedCar: 4500, engine: 30000, flat: 150000,
    prices: S({ petrol: 1.5, roll: 0.15, milk: 0.6, bica: 0.6, beer: 1.1, newspaper: 1, cigarettes: 4, americanos: 4, sardines: 8, call: null, train: 2 }),
  }),
  S({
    pay: null, wage: null, detective: null, fines: [0, 60, 150, 300, 600, 1000], hospital: 200, respray: null, patrol: null, usedCar: null, engine: null, flat: null,
    prices: S({}),
  }),
];

/** Figures of `MONEY` that a source of STORY 5 or appendix B bears out; every other one of parts I to IV is by ear. */
export const CHECKED = ['1987.prices.petrol', '1987.prices.roll', '1987.prices.milk'];

/**
 * What was not built yet: it is left out of the world before `until`. Everything is told by what the data has (landmarks, classes of road, anchors).
 *
 *   roads   { classes, names }: these edges, and links that lead to nothing else. Stand-in: a fenced earthwork
 *   region  outline in metres from the landmark `near`, all of what people built inside it. `ground: 'sea'`: the made ground goes, too, and the
 *           old shore (`shore`: the points of the outline that run along it) is back. `ground: 'meadow'`: a field
 *   anchors places that are not there (`world.anchor` answers null): with the house of a venue
 */
export const MASKS = [
  { id: 'motorway', until: '1991-05-01', roads: { names: ['Autoestrada da Costa do Estoril'] } },
  // The year of the road round Sintra is by ear: it was there before it became a motorway in 2009.
  { id: 'ring', until: '1995-01-01', roads: { names: ['Circular Exterior da Área Metropolitana de Lisboa'] } },
  {
    id: 'shopping', until: '1991-05-01',
    region: {
      near: 'shopping_alcabideche', ground: 'meadow',
      // With the road round it and its paving, up to the streets that others use.
      outline: [
        -214, -86, -213, -114, -206, -125, -100, -152, -60, -196, 60, -240, 135, -205, 150, -256, 275, -272, 322, -178, 176, -130, 174, -117, 170, -108, 170.5, -94, 176, -25, 176.5, -4, 176, 2, 171, 5.5, 166, 9, 162.5, 14, 162.5, 66,
        162, 70, 136, 81, 106, 87.5, 101, 97, -101, 133, -113, 60, -151, 71, -164, 72, -167, 25, -175, 15, -212, -72,
      ],
    },
  },
  {
    id: 'marina', until: '1999-08-06',
    region: {
      near: 'marina_de_cascais', ground: 'sea', shore: [0, 15],
      outline: [
        -48, -212, -50, -172, -44, -140, -52, -118, -86, -92, -102, -92, -112, -98, -124, -88, -168, -48, -212, -2, -222, 14, -236, 28, -252, 74, -258, 106, -262, 124, -264, 142,
        -225, 185, -150, 255, -75, 285, 25, 250, 125, 150, 275, -10, 355, -100, 415, -170, 410, -270, 100, -290, 20, -262, -10, -238,
      ],
    },
  },
  { id: 'cabin', until: '2026-01-01', anchors: ['venue.site_cabin'] },
];
