/**
 * People of the game: the cast (`docs/GAME_DESIGN.md` 2), the population presets and how often each
 * is seen where. Data for `src/characters/person.js`; three-free.
 *
 * In every description a list means "one of these, drawn from the seed" (a repeated entry is that much more
 * frequent) and `{ min, max }` a uniform draw. Colours are 0xRRGGBB in sRGB. The words are explained in
 * `docs/systems/characters.md`.
 */

/** Skin tones with their frequency by repetition. */
export const SKINS = [0xE6BA9A, 0xE3B594, 0xDCAA86, 0xDCAA86, 0xDCAA86, 0xD7A47F, 0xD19C76, 0xD19C76, 0xD19C76, 0xC48D66, 0xC48D66, 0xB27B55, 0xA06B48, 0x7D5036, 0x603B28, 0x4A2E20];
/** Natural hair colours of the young; `person.js` greys them with age. */
export const HAIRS = [0x1C1512, 0x1C1512, 0x2A1D16, 0x2A1D16, 0x3B281C, 0x3B281C, 0x4E3523, 0x6B4A2C, 0x8E6A3E, 0xB08D55, 0x5E2F1E];
export const EYES = [0x4A2F1C, 0x4A2F1C, 0x3A2416, 0x5C4426, 0x5C6440, 0x5A7486];

const WHITE = 0xEDE9E0; const NAVY = 0x202F48; const BLACK = 0x1D1D20; const SAND = 0xC9B48C; const DENIM = 0x3F5877; const DARK_DENIM = 0x2A3A52;
const CORAL = 0xD96C55; const OLIVE = 0x6B7048; const MUSTARD = 0xD0A03C; const AQUA = 0x4FA7A4; const SKY = 0x92B7D3; const PINK = 0xDDA3A6; const TERRACOTTA = 0xBC5F3C; const GREY = 0x85888B; const WINE = 0x6B2B38;
const BRIGHT = [WHITE, WHITE, NAVY, CORAL, MUSTARD, AQUA, SKY, PINK, TERRACOTTA, OLIVE, GREY, BLACK];
const CREAM = 0xE9E4D6; const FORCE = 0x1B2F5C; const RED = 0xE8603C; const DARK = 0x16181B;
const SNEAKERS = { kind: 'sneaker', color: [WHITE, WHITE, 0xD8D4CB, BLACK, NAVY, 0xB4553F], sole: 0xF0EDE6 };

const tee = { kind: 'tee', color: BRIGHT, pattern: [null, null, null, null, { type: 'stripe', color: [WHITE, NAVY, 0xD8CDB4] }] };
const polo = { kind: 'polo', color: [WHITE, NAVY, SKY, CORAL, OLIVE, WINE] };
const shirt = { kind: 'shirt', color: [WHITE, WHITE, SKY, 0xCFDCE4, PINK, 0xE0D3B4], pattern: [null, null, { type: 'check', color: [NAVY, SKY, WINE] }, { type: 'pinstripe', color: [NAVY, SKY] }], sleeve: [0.4, 0.42, 0.62], tuck: [false, true] };
const blouse = { kind: 'blouse', color: [WHITE, 0xF0DCCB, CORAL, AQUA, SKY, MUSTARD, 0xA0555F], pattern: [null, null, { type: 'floral', color: [WHITE, CORAL, NAVY] }, { type: 'dots', color: [WHITE, NAVY] }], sleeve: [0.25, 0.4, 0.6] };
const tank = { kind: 'tank', color: [WHITE, BLACK, CORAL, AQUA, MUSTARD, 0x9A6A84] };
const jeans = { kind: 'trousers', fabric: 'denim', color: [DENIM, DENIM, DARK_DENIM, 0x7C93A8], cut: ['slim', 'regular'] };
const chinos = { kind: 'trousers', color: [SAND, 0xA98F67, NAVY, OLIVE, 0x7A7468], cut: ['regular', 'slim'] };
const shorts = { kind: 'shorts', color: [SAND, NAVY, OLIVE, DENIM, 0x8C8778, WHITE], length: [0.52, 0.56] };
const skirt = { kind: 'skirt', color: [WHITE, NAVY, TERRACOTTA, MUSTARD, DENIM, AQUA], length: [0.5, 0.58, 0.3], flare: [0.03, 0.07] };
const dress = { kind: 'dress', color: [WHITE, CORAL, NAVY, AQUA, MUSTARD, 0xD8B7A8, 0x9C4F5E], pattern: [null, null, { type: 'floral', color: [WHITE, CORAL, 0xE8C15C] }, { type: 'dots', color: WHITE }, { type: 'stripe', color: WHITE }], length: [0.5, 0.42, 0.25], flare: [0.05, 0.09], straps: [true, false] };
const sandals = { kind: 'sandal', color: [0x6B4630, 0x3A2A20, 0xC7A26A] };
const flipflops = { kind: 'flipflop', color: [NAVY, CORAL, AQUA, BLACK, MUSTARD] };
const sunnies = { kind: 'sun', color: [0x1A1715, 0x1A1715, 0x5A3A22, 0xE6DFD2], lens: [0x15181C, 0x2A211A, 0x1D2A3A] };

/**
 * Outfits by name. `m` and `f` give the choices for men and women; without them both wear the same.
 * An outfit can be asked for by name in `create({ outfit })`, with any preset.
 */
export const OUTFITS = {
  casual: {
    m: [
      { top: tee, bottom: [jeans, chinos, shorts, shorts], shoes: SNEAKERS, glasses: [null, null, sunnies], hat: [null, null, null, null, { kind: 'cap', color: [NAVY, SAND, BLACK, CORAL], trim: null }] },
      { top: polo, bottom: [chinos, shorts, jeans], shoes: [SNEAKERS, { kind: 'shoe', color: 0x5A3B28 }], glasses: [null, null, sunnies] },
      { top: shirt, bottom: [jeans, chinos, chinos], shoes: [SNEAKERS, { kind: 'shoe', color: [0x5A3B28, 0x2A211D] }], items: [[], ['belt'], ['watch']] },
    ],
    f: [
      { top: tee, bottom: [jeans, jeans, shorts, skirt], shoes: [SNEAKERS, sandals], items: [[], ['bag'], ['tote']], glasses: [null, null, sunnies] },
      { top: blouse, bottom: [jeans, { ...chinos, cut: 'wide' }, skirt], shoes: [sandals, { kind: 'shoe', color: [0xC7A26A, BLACK] }], items: [['bag'], [], ['tote']], glasses: [null, sunnies] },
      { top: tank, bottom: [{ ...chinos, cut: 'wide', color: [WHITE, SAND, OLIVE] }, shorts, skirt], shoes: sandals, items: [[], ['bag']], glasses: [null, sunnies] },
      { bottom: dress, shoes: [sandals, SNEAKERS], items: [['bag'], []], glasses: [null, null, sunnies] },
    ],
  },
  evening: {
    m: [{ top: { ...shirt, color: [WHITE, BLACK, 0x33475E, 0x7A3341, 0xCFDCE4], sleeve: [0.62, 1] }, bottom: [jeans, { ...chinos, color: [BLACK, NAVY, SAND] }], shoes: { kind: 'shoe', color: [0x2A211D, 0x5A3B28] }, items: [['belt'], ['belt', 'watch']] }],
    f: [
      { bottom: { ...dress, color: [BLACK, WINE, 0x2E5A5A, WHITE, CORAL], pattern: null, length: [0.42, 0.5, 0.16] }, shoes: { kind: 'sandal', color: [BLACK, 0xC7A26A] }, items: ['bag'] },
      { top: { ...blouse, color: [WHITE, BLACK, WINE], pattern: null }, bottom: { kind: 'trousers', color: [BLACK, NAVY, WHITE], cut: 'wide' }, shoes: { kind: 'shoe', color: BLACK }, items: ['bag'] },
    ],
  },
  beach: {
    m: [
      { top: { kind: 'bare' }, bottom: { kind: 'shorts', color: [CORAL, NAVY, AQUA, MUSTARD, 0x2E6B5E], length: [0.6, 0.55], pattern: [null, { type: 'floral', color: [WHITE, MUSTARD] }, { type: 'stripe', color: WHITE }] }, shoes: [flipflops, flipflops, { kind: 'bare' }], items: [['towel'], ['towel'], []], glasses: [null, sunnies] },
      { top: { ...tank, color: [WHITE, SKY, CORAL] }, bottom: { kind: 'shorts', color: [NAVY, AQUA, CORAL], length: 0.55 }, shoes: flipflops, items: ['towel'], hat: [null, { kind: 'cap', color: [WHITE, NAVY] }], glasses: sunnies },
    ],
    f: [
      { top: { kind: 'bikini', color: [CORAL, NAVY, AQUA, BLACK, MUSTARD, WHITE] }, bottom: { kind: 'trunks', color: 'top' }, shoes: [flipflops, { kind: 'bare' }], items: [['towel'], []], glasses: [null, sunnies] },
      { top: { kind: 'swimsuit', color: [NAVY, WINE, AQUA, BLACK, CORAL] }, bottom: { kind: 'trunks', color: 'top' }, shoes: flipflops, items: ['towel'], hat: [null, { kind: 'straw', color: 0xDCC48C, trim: [CORAL, NAVY, BLACK], wide: true }], glasses: [null, sunnies] },
      { top: { kind: 'bikini', color: [CORAL, WHITE, AQUA] }, bottom: { kind: 'skirt', color: [WHITE, AQUA, CORAL], length: [0.55, 0.35], flare: 0.02, pattern: { type: 'floral', color: [NAVY, MUSTARD, WHITE] } }, shoes: flipflops, items: ['tote'], hat: { kind: 'straw', color: 0xDCC48C, trim: NAVY, wide: true }, glasses: sunnies },
    ],
  },
  tourist: {
    m: [{ top: [{ ...shirt, sleeve: 0.42, tuck: false, color: [SKY, WHITE, 0xE7C9A0, AQUA], pattern: [{ type: 'floral', color: [CORAL, WHITE, NAVY] }, { type: 'check', color: [WHITE, CORAL] }] }, polo], bottom: { ...shorts, color: [SAND, 0xA98F67, OLIVE] }, shoes: [{ ...SNEAKERS, sock: WHITE }, { ...sandals, sock: 0xCFCBC0 }], hat: [{ kind: 'straw', color: 0xDCC48C, trim: [BLACK, NAVY] }, { kind: 'bucket', color: [SAND, WHITE, OLIVE] }, { kind: 'cap', color: [WHITE, CORAL] }], glasses: [sunnies, null], items: [['camera'], ['camera', 'backpack']] }],
    f: [{ top: [tee, blouse, tank], bottom: [shorts, skirt], shoes: [SNEAKERS, sandals], hat: { kind: 'straw', color: [0xDCC48C, 0xEADDBB], trim: [CORAL, NAVY, WHITE], wide: [true, false] }, glasses: [sunnies, null], items: [['camera'], ['camera', 'bag'], ['backpack']] }],
  },
  business: {
    m: [{ top: { kind: 'shirt', color: [WHITE, 0xCFDCE4], sleeve: 1, tuck: true }, over: { kind: 'blazer', color: [NAVY, 0x3B3E44, 0x55595F] }, bottom: { kind: 'trousers', fabric: 'wool', color: 'over', cut: 'regular' }, shoes: { kind: 'shoe', color: [BLACK, 0x3F2A1E] }, items: [['tie'], ['tie', 'briefcase'], ['briefcase']] }, { top: { kind: 'shirt', color: [WHITE, SKY], sleeve: 0.62, tuck: true }, bottom: { kind: 'trousers', fabric: 'wool', color: [NAVY, 0x3B3E44], cut: 'regular' }, shoes: { kind: 'shoe', color: BLACK }, items: ['belt', 'tie', 'briefcase'] }],
    f: [{ top: { ...blouse, color: [WHITE, 0xF0DCCB, SKY], pattern: null, sleeve: 1 }, over: [{ kind: 'blazer', color: [NAVY, 0x3B3E44, 0xC9B48C] }, null], bottom: [{ kind: 'trousers', color: [NAVY, BLACK], cut: 'slim' }, { kind: 'skirt', color: [NAVY, BLACK], length: 0.52, flare: 0 }], shoes: { kind: 'shoe', color: BLACK }, items: ['bag'] }],
  },
  workwear: {
    top: { ...tee, pattern: null, color: [GREY, NAVY, OLIVE, WHITE] }, bottom: { kind: 'trousers', color: [0x56604C, 0x3B4654, 0x8A7550], cut: 'wide' }, shoes: { kind: 'boot', color: [0x5F452E, 0x2A2522] }, hat: [null, { kind: 'cap', color: [NAVY, GREY] }], items: ['belt'],
  },
  hivis: {
    top: { ...tee, pattern: null, color: [NAVY, GREY, 0x3B4654] }, over: { kind: 'hivis', color: [0xD9E021, 0xF07A1E] }, bottom: { kind: 'trousers', color: [0x3B4654, 0x2C313A], cut: 'wide' }, shoes: { kind: 'boot', color: 0x5F452E }, hat: [{ kind: 'hardhat', color: [WHITE, 0xF0C020, 0x2F6FB0] }, { kind: 'cap', color: NAVY }],
  },
  fisherman: {
    top: { ...shirt, color: [WHITE, NAVY, 0x8E3B34], pattern: [{ type: 'check', color: [NAVY, BLACK, SKY] }, { type: 'stripe', color: NAVY }], sleeve: 0.62, tuck: true }, bottom: [{ kind: 'dungarees', color: [0xC98F2B, 0x47604F, 0x2F4A66], cut: 'wide' }, { kind: 'trousers', color: [NAVY, 0x4B4A45], cut: 'wide' }], shoes: { kind: 'boot', color: [0x23352E, 0x20242A], tall: true }, hat: [{ kind: 'flatcap', color: [0x4B4A45, NAVY] }, { kind: 'cap', color: [NAVY, 0x7A2E2A] }, null],
  },
  waiter: {
    m: [{ top: { kind: 'shirt', color: WHITE, sleeve: [0.62, 1], tuck: true }, over: [{ kind: 'gilet', color: BLACK }, null], bottom: { kind: 'trousers', color: BLACK, cut: 'regular' }, apron: { color: [BLACK, WINE, 0x2E4A3E], length: [0.42, 0.55], bib: false }, shoes: { kind: 'shoe', color: BLACK }, items: ['cloth'] }],
    f: [{ top: { kind: 'shirt', color: WHITE, sleeve: 0.62, tuck: true }, bottom: { kind: 'trousers', color: BLACK, cut: 'slim' }, apron: { color: [BLACK, WINE, 0x2E4A3E], length: [0.42, 0.55], bib: false }, shoes: { kind: 'shoe', color: BLACK }, items: ['cloth'] }],
  },
  mechanic: {
    top: { ...tee, pattern: null, color: [GREY, WHITE] }, over: { kind: 'overall', color: [0x2F4A66, 0x3D434A, 0x8E3B34] }, bottom: { kind: 'trousers', color: 'over', cut: 'wide' }, shoes: { kind: 'boot', color: 0x2A2522 }, hat: [null, { kind: 'cap', color: [NAVY, 0x8E3B34] }], items: ['cloth'],
  },
  // The force of the game is invented: cream, navy and coral as on its vehicles (`src/content/police.js`), a plain shield, no crest and no name.
  police: {
    top: { kind: 'shirt', color: CREAM, sleeve: 0.42, tuck: true, badge: true }, bottom: { kind: 'trousers', color: FORCE, cut: 'regular', fabric: 'canvas' }, shoes: { kind: 'boot', color: DARK }, hat: { kind: 'police', color: FORCE, trim: RED }, items: ['dutybelt', 'radio', { kind: 'epaulettes', color: FORCE }, { kind: 'patch', color: RED }],
  },
  // Motorcycle and traffic: white helmet, a yellow jacket with bands, breeches in high boots.
  policeTraffic: {
    top: { kind: 'shirt', color: CREAM, sleeve: 1, tuck: true }, over: { kind: 'jacket', color: 0xE6D23A, trim: 0xD8DCDD, bands: true, badge: true }, bottom: { kind: 'trousers', color: FORCE, cut: 'slim' }, shoes: { kind: 'boot', color: DARK, tall: true },
    hat: { kind: 'helmet', color: 0xECEDE6, trim: FORCE }, items: ['gloves', 'dutybelt', { kind: 'patch', color: FORCE }],
  },
  // On foot in the old town and on the seafront: a blue polo shirt and a coral cap, which tell them from the cream shirts of the patrol cars across a square; short trousers in summer.
  policeFoot: {
    top: { kind: 'polo', color: 0x4C86B8, badge: true, tuck: true }, bottom: [{ kind: 'trousers', color: FORCE, cut: 'regular', fabric: 'canvas' }, { kind: 'shorts', color: FORCE, length: 0.54 }], shoes: { kind: 'sneaker', color: DARK, sole: DARK, sock: 0xE9E4D6 }, hat: { kind: 'cap', color: RED, trim: FORCE },
    items: ['dutybelt', 'radio', { kind: 'patch', color: CREAM }], glasses: [null, null, sunnies],
  },
  // Plain clothes: nothing tells but the badge at the belt line, the radio and the way they stand.
  policeDetective: [
    { top: { kind: 'shirt', color: [0xDDD6C6, 0xB9C4CC], sleeve: 0.62, tuck: true }, over: { kind: 'gilet', color: [0x5A4A3C, 0x3F444A] }, bottom: { ...chinos, color: [0x5B5548, 0x3A4048] }, shoes: { kind: 'shoe', color: 0x3A2A20 }, glasses: { kind: 'sun', color: 0x1A1715, lens: 0x15181C }, items: ['lanyard', 'belt', 'watch'] },
    { top: { ...tee, pattern: null, color: [GREY, WHITE, 0x3B4654] }, over: { kind: 'blazer', color: [0x4A4238, 0x3B3E44] }, bottom: jeans, shoes: { kind: 'shoe', color: 0x3A2A20 }, glasses: [null, sunnies], items: ['lanyard', 'belt'] },
    { top: { kind: 'polo', color: [0x3B4654, 0x6B2B38] }, over: { kind: 'jacket', color: [0x3A3128, 0x24282C], fabric: 'leather', trim: null }, bottom: jeans, shoes: { kind: 'boot', color: 0x3A2A20 }, glasses: sunnies, items: ['lanyard'] },
  ],
  // The intervention unit: grey-blue overall clothes under a protective vest, helmet with goggles, covered face, knee pads, holster at the thigh.
  policeIntervention: {
    top: { kind: 'knit', color: 0x4F5963, sleeve: 0.985, fabric: 'canvas', high: true, tuck: true }, over: { kind: 'plate', color: 0x1B2430, trim: 0xE4DFD2 }, bottom: { kind: 'trousers', color: 0x4F5963, cut: 'wide', fabric: 'canvas' }, shoes: { kind: 'boot', color: DARK, tall: true },
    hat: { kind: 'tactical', color: 0x1B2430, trim: 0x2A2F35 }, items: ['balaclava', 'gloves', 'kneepads', 'holster', 'dutybelt', 'radio', { kind: 'patch', color: RED }],
  },
  // On the water and the beaches.
  policeMaritime: {
    top: { kind: 'polo', color: FORCE, badge: true, tuck: true }, bottom: { kind: 'shorts', color: 0xD8D2C2, length: 0.54 }, shoes: { kind: 'sneaker', color: 0xECE8DF, sole: 0xECE8DF, sock: 0xECE8DF }, hat: { kind: 'beret', color: FORCE, trim: RED }, glasses: sunnies, items: ['dutybelt', 'radio', { kind: 'patch', color: RED }],
  },
  // Rain: what people put on over anything.
  rain: {
    top: { kind: 'knit', color: [GREY, NAVY, WINE] }, over: { kind: 'parka', color: [NAVY, OLIVE, MUSTARD, 0x9A3B34, 0x3B4654, 0x2F6B6B] }, bottom: [jeans, { ...chinos, color: [NAVY, 0x4B4A45] }], shoes: [{ kind: 'boot', color: [0x3A2A20, BLACK] }, SNEAKERS], items: [[], ['bag'], ['backpack']],
  },
  paramedic: {
    top: { kind: 'polo', color: 0xF2F0EA, badge: true }, over: { kind: 'hivis', color: 0xD8372B }, bottom: { kind: 'trousers', color: 0x2A3550, cut: 'wide', bands: true }, shoes: { kind: 'boot', color: 0x1D1D20 }, items: ['radio', 'gloves'],
  },
  jogger: {
    m: [{ top: [{ kind: 'tee', color: [0xE8543F, 0x37B6A6, WHITE, 0x2F6FB0, 0xD9E021] }, { kind: 'tank', color: [WHITE, BLACK, 0x2F6FB0] }], bottom: { kind: 'shorts', color: [BLACK, NAVY, GREY], length: 0.66 }, shoes: { kind: 'sneaker', color: [0xE8543F, 0x37B6A6, 0xD9E021, WHITE], sole: WHITE, sock: WHITE }, hat: [null, { kind: 'visor', color: WHITE }, { kind: 'band', color: [WHITE, CORAL] }], items: [['headphones'], ['watch'], []] }],
    f: [{ top: { kind: 'tank', color: [0xE8543F, 0x37B6A6, 0x8A5AA0, WHITE] }, bottom: [{ kind: 'leggings', color: [BLACK, NAVY, 0x4A3550] }, { kind: 'shorts', color: BLACK, length: 0.68 }], shoes: { kind: 'sneaker', color: [0xE8543F, 0x37B6A6, 0xF08FA0, WHITE], sole: WHITE, sock: WHITE }, hat: [null, { kind: 'visor', color: WHITE }], items: [['headphones'], ['watch'], []] }],
  },
  elder: {
    m: [{ top: { ...shirt, tuck: true, sleeve: [0.42, 1] }, over: [null, { kind: 'gilet', color: [0x7A7468, NAVY, 0x5F4A3A] }], bottom: { kind: 'trousers', color: [0x7A7468, NAVY, 0x5F5548], cut: 'regular', high: true }, shoes: { kind: 'shoe', color: 0x3F2A1E }, hat: [{ kind: 'flatcap', color: [0x6A6459, NAVY] }, null], glasses: [{ kind: 'clear', color: 0x5A4632 }, null], items: [['belt'], ['belt', 'stick']] }],
    f: [{ bottom: { ...dress, color: [0x4B4456, NAVY, 0x6B4A55, 0x4C5F6B], pattern: [{ type: 'floral', color: [WHITE, 0xC9A6B4] }, { type: 'dots', color: WHITE }], length: 0.36, flare: 0.05, straps: false, sleeve: 0.4 }, over: [{ kind: 'cardigan', color: [0x8C7F92, 0xB9A98F, 0x6B7A82] }, null], shoes: { kind: 'shoe', color: [BLACK, 0x5A3B28] }, glasses: [{ kind: 'clear', color: 0x5A4632 }, null], items: [['trolley'], ['trolley'], ['bag']] }],
  },
  biker: {
    top: { ...tee, pattern: null, color: [BLACK, GREY, WHITE] }, over: { kind: 'jacket', fabric: 'leather', color: [BLACK, 0x33363B, 0x7A2A26], trim: [0xC9CCD0, 0xD8543C, 0x3B86B0] }, bottom: { kind: 'trousers', color: [BLACK, DARK_DENIM], cut: 'slim' }, shoes: { kind: 'boot', color: BLACK }, hat: { kind: 'helmet', color: [BLACK, WHITE, 0xB0302A, 0x2A5C8C, MUSTARD], trim: [WHITE, BLACK, 0xD8543C] }, items: ['gloves'],
  },
  guard: {
    top: { kind: 'polo', color: BLACK }, bottom: { kind: 'trousers', color: BLACK, cut: 'regular' }, shoes: { kind: 'boot', color: BLACK }, hat: [{ kind: 'cap', color: BLACK }, null], items: ['dutybelt', 'radio'],
  },
};

const HAIR_M = ['short', 'short', 'crop', 'side', 'curly', 'messy']; const HAIR_F = ['long', 'long', 'wavy', 'bob', 'ponytail', 'bun', 'topknot', 'fringe', 'braid', 'curly'];

/**
 * Population presets: `female` probability, `age`, `outfit` name(s), and anything else a person has.
 */
export const PRESETS = {
  casual: { female: 0.52, age: { min: 18, max: 64 }, outfit: 'casual', hair: { m: HAIR_M, f: HAIR_F }, beard: true },
  evening: { female: 0.5, age: { min: 20, max: 55 }, outfit: 'evening', hair: { m: HAIR_M, f: HAIR_F }, beard: true },
  beach: { female: 0.5, age: { min: 18, max: 62 }, outfit: 'beach', hair: { m: HAIR_M, f: HAIR_F }, beard: true, tan: 0.35 },
  tourist: { female: 0.5, age: { min: 24, max: 70 }, outfit: 'tourist', skins: [0xEBC3A6, 0xE3B594, 0xDCAA86, 0xE09F82, 0xC48D66, 0x7D5036], hairs: [0x6B4A2C, 0xB08D55, 0xC9A66B, 0x8E4A2C, 0x3B281C, 0x1C1512], hair: { m: HAIR_M, f: HAIR_F }, beard: true, burn: 0.35 },
  business: { female: 0.45, age: { min: 27, max: 62 }, outfit: 'business', hair: { m: ['short', 'side', 'side', 'crop'], f: ['bob', 'bun', 'ponytail', 'long'] }, beard: true },
  worker: { female: 0.1, age: { min: 20, max: 60 }, outfit: 'workwear', hair: { m: HAIR_M, f: ['ponytail', 'bun'] }, beard: true, build: { min: 1, max: 1.2 } },
  hivis: { female: 0.12, age: { min: 20, max: 60 }, outfit: 'hivis', hair: { m: ['short', 'crop'], f: ['ponytail', 'bun'] }, beard: true },
  fisherman: { female: 0.05, age: { min: 32, max: 74 }, outfit: 'fisherman', hair: { m: ['short', 'messy', 'curly'], f: ['bun'] }, beard: 0.7, tan: 0.6, build: { min: 1, max: 1.25 } },
  waiter: { female: 0.4, age: { min: 19, max: 55 }, outfit: 'waiter', hair: { m: ['short', 'side', 'crop'], f: ['bun', 'ponytail'] }, beard: true },
  mechanic: { female: 0.15, age: { min: 20, max: 60 }, outfit: 'mechanic', hair: { m: HAIR_M, f: ['ponytail', 'topknot'] }, beard: true },
  police: { female: 0.35, age: { min: 24, max: 52 }, outfit: 'police', hair: { m: ['short', 'crop'], f: ['bun', 'ponytail'] }, beard: 0.15, fit: 0.6 },
  policePatrol: { female: 0.35, age: { min: 24, max: 52 }, outfit: 'police', hair: { m: ['short', 'crop'], f: ['bun', 'ponytail'] }, beard: 0.15, fit: 0.6 },
  policeTraffic: { female: 0.25, age: { min: 26, max: 50 }, outfit: 'policeTraffic', hair: { m: ['crop'], f: ['bun'] }, beard: 0.1, fit: 0.7, build: { min: 0.98, max: 1.12 } },
  policeFoot: { female: 0.45, age: { min: 22, max: 48 }, outfit: 'policeFoot', hair: { m: ['short', 'crop'], f: ['ponytail', 'bun'] }, beard: 0.15, fit: 0.7, build: { min: 0.92, max: 1.05 } },
  policeDetective: { female: 0.4, age: { min: 32, max: 58 }, outfit: 'policeDetective', hair: { m: ['short', 'side', 'receding', 'crop'], f: ['bob', 'ponytail', 'long'] }, beard: 0.6, fit: 0.35 },
  policeIntervention: { female: 0.12, age: { min: 26, max: 44 }, outfit: 'policeIntervention', hair: { m: ['crop'], f: ['bun'] }, beard: 0, fit: 1, height: { min: 1.76, max: 1.92 }, build: { min: 1.04, max: 1.16 } },
  policeMaritime: { female: 0.4, age: { min: 22, max: 46 }, outfit: 'policeMaritime', hair: { m: ['short', 'crop'], f: ['ponytail', 'braid'] }, beard: 0.2, fit: 0.8, tan: 0.5 },
  paramedic: { female: 0.45, age: { min: 23, max: 52 }, outfit: 'paramedic', hair: { m: ['short', 'crop'], f: ['bun', 'ponytail'] }, beard: true, fit: 0.4 },
  jogger: { female: 0.48, age: { min: 19, max: 58 }, outfit: 'jogger', hair: { m: ['short', 'crop'], f: ['ponytail', 'topknot', 'braid'] }, beard: true, fit: 0.8, build: { min: 0.86, max: 0.98 } },
  oldLady: { female: 1, age: { min: 68, max: 86 }, outfit: 'elder', hair: { f: ['bun', 'curly', 'bob'] }, height: { min: 1.5, max: 1.62 }, build: { min: 1, max: 1.25 } },
  oldMan: { female: 0, age: { min: 66, max: 86 }, outfit: 'elder', hair: { m: ['grey', 'bald', 'receding', 'short'] }, beard: 0.4, build: { min: 0.95, max: 1.2 } },
  biker: { female: 0.25, age: { min: 20, max: 56 }, outfit: 'biker', hair: { m: ['crop'], f: ['long'] }, beard: true },
  guard: { female: 0.1, age: { min: 25, max: 52 }, outfit: 'guard', hair: { m: ['crop', 'short'], f: ['bun'] }, beard: true, build: { min: 1.02, max: 1.2 }, fit: 0.6 },
};

/**
 * How often a preset is seen by context. `peds` draws with `pickPreset(context, random)`.
 */
export const POPULATION = {
  street: { casual: 56, tourist: 12, business: 11, worker: 4, hivis: 2, waiter: 2, oldLady: 6, oldMan: 5, jogger: 2 },
  beach: { beach: 80, casual: 10, tourist: 8, jogger: 2 },
  promenade: { casual: 40, tourist: 22, jogger: 16, beach: 12, oldMan: 5, oldLady: 3, waiter: 2 },
  oldTownNight: { evening: 52, casual: 26, tourist: 14, waiter: 6, oldMan: 2 },
  quay: { fisherman: 55, worker: 15, casual: 15, tourist: 15 },
  industrial: { worker: 45, mechanic: 25, hivis: 20, casual: 10 },
};

/** The cast. Every field is fixed, so they look the same whatever the seed. */
export const CAST = {
  tico: {
    name: 'Tico Maré', female: 0, age: 27, height: 1.79, build: 0.95, fit: 0.55, skin: 0xC48D66, eyes: 0x4A2F1C, hair: { style: 'messy', color: 0x211713 }, beard: { kind: 'stubble', color: 0x241A16 },
    face: { nose: 1.02, jaw: 1.04, smile: 0.35, bridge: 0.65, chin: 1.1, cleft: 0.5, brow: 1.2 },
    outfit: { top: { kind: 'tee', color: 0xE9E3D6 }, over: { kind: 'overshirt', fabric: 'denim', color: 0x4D7390, sleeve: 0.6 }, bottom: { kind: 'trousers', color: 0xB99B6E, cut: 'slim' }, shoes: { kind: 'sneaker', color: 0xECE8DF, sole: 0xBC5F3C }, items: ['watch', 'belt'] },
  },
  mestreZe: {
    name: 'Mestre Zé Maré', female: 0, age: 61, height: 1.72, build: 1.2, fit: 0.4, belly: 0.55, skin: 0xA86F4C, eyes: 0x4C5F66, hair: { style: 'grey', color: 0xC9C5BC }, beard: { kind: 'full', color: 0xD6D2C8 },
    face: { nose: 1.2, brow: 1.5, smile: -0.25, noseLong: 0.8, nostrils: 1.2, width: 1.02 },
    outfit: { top: { kind: 'shirt', color: 0xB9423A, sleeve: 0.62, tuck: true, pattern: { type: 'check', color: 0x2A2226, scale: 0.07 } }, bottom: { kind: 'dungarees', color: 0xD29A2E, cut: 'wide' }, shoes: { kind: 'boot', color: 0x26392F, tall: true }, hat: { kind: 'flatcap', color: 0x2C3A4C } },
  },
  tiaGraca: {
    name: 'Tia Graça', female: 1, age: 59, height: 1.58, build: 1.26, belly: 0.35, bust: 0.9, skin: 0xCB9570, eyes: 0x4A2F1C, lips: 0xB03A38, hair: { style: 'bun', color: 0x7A2E1E },
    face: { smile: 0.8, width: 1.06, chin: 0.8, lips: 1.15, nostrils: 1.1 },
    outfit: { bottom: { kind: 'dress', color: 0x2F8683, pattern: { type: 'floral', color: 0xF3EBD2, scale: 0.075 }, length: 0.36, flare: 0.04, sleeve: 0.4 }, apron: { color: 0xF1EADB, trim: 0xBC5F3C, length: 0.45, bib: true }, shoes: { kind: 'shoe', color: 0x5A3B28 }, items: ['earrings', 'cloth'] },
  },
  bia: {
    name: 'Bia Sardinha', female: 1, age: 27, height: 1.68, build: 0.97, fit: 0.5, skin: 0xD19C76, eyes: 0x5C6440, hair: { style: 'topknot', color: 0x3B2418 },
    face: { smile: 0.5, brow: 1.1, bridge: 0.3, noseLong: -0.6, slant: 0.4 },
    outfit: { top: { kind: 'tank', color: 0xEDE9E0 }, over: { kind: 'tied', color: 0x2A5C9A }, bottom: { kind: 'trousers', fabric: 'canvas', color: 0x2A5C9A, cut: 'wide' }, shoes: { kind: 'boot', color: 0x6B4A30 }, hat: { kind: 'band', color: 0xE0A62E }, items: ['gloves', 'cloth'] },
  },
  nigel: {
    name: 'Nigel Ashdown', female: 0, age: 64, height: 1.86, build: 0.9, belly: 0.4, skin: 0xE2A288, burn: 0.5, eyes: 0x5A7486, hair: { style: 'grey', color: 0xE2DDD0 }, beard: { kind: 'moustache', color: 0xE2DDD0 },
    face: { nose: 1.25, jaw: 0.93, smile: 0.3, noseLong: 1, bridge: 0.9, width: 0.97, lips: 0.75 },
    outfit: { top: { kind: 'shirt', color: 0xE8B9B4, sleeve: 1, tuck: true }, over: { kind: 'blazer', color: 0xE8DCBE }, bottom: { kind: 'trousers', fabric: 'wool', color: 0xF0EADC, cut: 'wide' }, shoes: { kind: 'shoe', color: 0x2A3A66, sole: 0xF0EDE6 }, hat: { kind: 'straw', color: 0xE9D9A8, trim: 0x1D1D20 }, glasses: { kind: 'clear', color: 0x8A6A3A }, items: ['cravat'] },
  },
  iris: {
    name: 'Íris Valadão', female: 1, age: 33, height: 1.73, build: 0.92, fit: 0.5, skin: 0x8A5A3C, eyes: 0x3A2416, lips: 0x7A2A3C, hair: { style: 'bob', color: 0x171018, tip: 0x2BA6A0 },
    face: { smile: 0, brow: 1.45, browTilt: 1, lips: 1, slant: 0.7, width: 0.95, jaw: 1.03, nose: 1, noseLong: 0.7, bridge: 0.9, eye: 0.87, chin: 1.3, mouth: 1.05 },
    outfit: { top: { kind: 'tank', color: 0x18181B }, over: { kind: 'jacket', color: 0x1FA39B, trim: 0xF2F2F0 }, bottom: { kind: 'leggings', color: 0x18181B }, shoes: { kind: 'boot', color: 0xEFEDE8 }, items: ['gloves', 'earrings'] },
  },
  quintela: {
    name: 'Vasco Quintela', female: 0, age: 59, height: 1.83, build: 1.02, fit: 0.3, skin: 0xC08259, eyes: 0x5A7486, hair: { style: 'side', color: 0xA9A9AB },
    face: { jaw: 1.08, nose: 1.05, smile: 0.45, brow: 1.1, chin: 1.3, bridge: 0.8, cleft: 0.8 },
    outfit: { top: { kind: 'shirt', color: 0xF2EFE8, sleeve: 1, tuck: true, open: true }, over: { kind: 'blazer', color: 0x24416E }, bottom: { kind: 'trousers', fabric: 'wool', color: 0x24416E, cut: 'slim' }, shoes: { kind: 'shoe', color: 0x7A4526 }, items: ['belt', 'watch', 'pocket'] },
  },
  caixao: {
    name: 'Hélder "Caixão" Caixeiro', female: 0, age: 48, height: 1.94, build: 1.24, fit: 1, belly: 0.25, shoulders: 1.07, skin: 0xC08A68, eyes: 0x3A2416, hair: { style: 'none', color: 0x2A1D16 }, beard: { kind: 'goatee', color: 0x1E1613 },
    face: { jaw: 1.2, nose: 1.15, brow: 1.7, smile: -0.5, width: 1.05, nostrils: 1.3, bridge: 0.2, chin: 1.4, eye: 0.92 },
    outfit: { top: { kind: 'knit', color: 0x2B2B2F, sleeve: 0.4, high: true }, over: { kind: 'jacket', fabric: 'leather', color: 0x15151A, trim: 0x8A1F1F }, bottom: { kind: 'trousers', color: 0x26262B, cut: 'regular' }, shoes: { kind: 'boot', color: 0x121214 }, glasses: { kind: 'sun', color: 0x111111, lens: 0x0D0E10 }, items: ['gloves', 'chain'] },
  },
  rocha: {
    name: 'Inspetora Teodora Rocha', female: 1, age: 38, height: 1.7, build: 0.98, fit: 0.3, skin: 0xB27B55, eyes: 0x4A2F1C, lips: 0xA0504A, hair: { style: 'ponytail', color: 0x1E1512 },
    face: { smile: 0.03, brow: 0.75, lips: 1.3, slant: 0.7, width: 1.01, jaw: 0.93, nose: 0.82, noseLong: -0.1, bridge: 0.5, eye: 1.12, chin: 0.8 },
    outfit: { top: { kind: 'blouse', color: 0xB4532E, sleeve: 1 }, over: { kind: 'blazer', color: 0x4A4F57 }, bottom: { kind: 'trousers', color: 0x24324A, cut: 'slim' }, shoes: { kind: 'boot', color: 0x2A1E18 }, items: ['lanyard', 'belt', 'watch'] },
  },
  donaAmelia: {
    name: 'Dona Amélia', female: 1, age: 84, height: 1.52, build: 1.06, belly: 0.2, bust: 0.6, skin: 0xDDB295, eyes: 0x5A7486, hair: { style: 'bun', color: 0xE6E3DE },
    face: { smile: 0.5, nose: 1.1, width: 1.02, noseLong: 0.7, lips: 0.7, chin: 1.1 },
    outfit: { bottom: { kind: 'dress', color: 0x5B4A72, pattern: { type: 'floral', color: 0xE6D3E6, scale: 0.06 }, length: 0.34, flare: 0.05, sleeve: 0.4 }, over: { kind: 'cardigan', color: 0x9A86AE }, shoes: { kind: 'shoe', color: 0x2A2226 }, glasses: { kind: 'clear', color: 0x7A5A3A }, items: [{ kind: 'trolley', color: 0xA8322E, tint: 0x24334A }] },
  },
};

/** Colours of the shopping trolleys, bags and towels: `[colour, pattern colour]`. */
export const GOODS = {
  trolley: [[0xA8322E, 0x24334A], [0x2E5A5A, 0xE9E3D6], [0x33475E, 0xC98F2B]],
  towel: [[0xE8E2D4, CORAL], [AQUA, WHITE], [MUSTARD, WHITE], [NAVY, WHITE], [CORAL, WHITE]],
  bag: [[0x7A4E30, 0], [0x2A2522, 0], [0xC09058, 0], [0x8E3B34, 0], [0xD8CDB4, 0]],
  backpack: [[NAVY, 0], [0x5F6B4A, 0], [0xB4553F, 0], [0x3B3E44, 0]],
};
