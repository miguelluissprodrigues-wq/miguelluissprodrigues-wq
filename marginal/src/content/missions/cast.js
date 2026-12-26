/** Who speaks and stands in the missions. `preset` of `src/content/characters.js`; the invented people it does not have are dressed here. Names are not translated. */
export const CAST = {
  tico: { name: 'Tico', preset: 'tico' },
  graca: { name: 'Tia Graça', preset: 'tiaGraca' },
  ze: { name: 'Mestre Zé', preset: 'mestreZe' },
  nigel: { name: 'Nigel', preset: 'nigel' },
  bia: { name: 'Bia', preset: 'bia' },
  iris: { name: 'Íris', preset: 'iris' },
  caixao: { name: 'Caixão', preset: 'caixao' },
  quintela: { name: 'Quintela', preset: 'quintela' },
  rocha: { name: 'Inspetora Rocha', preset: 'rocha' },
  amelia: { name: 'Dona Amélia', preset: 'donaAmelia' },
  fortunata: {
    name: 'Dona Fortunata', preset: 'oldLady', seed: 41,
    outfit: { bottom: { kind: 'dress', color: 0x2A2630, length: 0.32, flare: 0.05, sleeve: 0.6 }, over: { kind: 'cardigan', color: 0x7A2438 }, shoes: { kind: 'shoe', color: 0x1D1D20 }, glasses: { kind: 'clear', color: 0xB8923A }, items: ['earrings', 'bag'] },
  },
  salvaterra: {
    name: 'Dr. Montemor', preset: 'business', seed: 12,
    outfit: { top: { kind: 'shirt', color: 0xEDE9E0, sleeve: 1, tuck: true }, over: { kind: 'blazer', color: 0x5A5148 }, bottom: { kind: 'trousers', color: 0x5A5148, cut: 'regular' }, shoes: { kind: 'shoe', color: 0x2A1E16 }, glasses: { kind: 'clear', color: 0x2A2A2A }, items: ['tie', 'pocket', 'briefcase'] },
  },
  xana: { name: 'Xana', preset: 'waiter', seed: 5 },
  rui: { name: 'Chef Rui', preset: 'waiter', seed: 23 },
  odete: { name: 'Odete', preset: 'waiter', seed: 3 },
  guard: { name: 'Guarda', preset: 'guard', seed: 3 },
};

/** Only what is named: the preset would add sun glasses at night. */
const wear = (o) => ({ top: null, over: null, hat: null, glasses: null, apron: null, items: [], ...o });
const kin = { kind: 'trousers', fabric: 'denim', color: 0x7F9DB8, cut: 'regular' };
/**
 * The people of part I (docs/STORY.md 2, 3 and 8.1), 1987 to 1989, dressed by hand with what `characters` has: nothing of the time is modelled yet. A list of its own until they
 * have voices in `src/content/voices.js`. `voice`: only heard, never there. Their names on the display are `missions.who.<key>`.
 */
export const CAST_SAGA = {
  zeNovo: { name: 'Zé', preset: 'tico' },
  ilda: { name: 'Dona Ilda', preset: 'casual', seed: 80, outfit: wear({ bottom: { kind: 'dress', color: 0x7A3341, pattern: { type: 'dots', color: 0xF3EBD2 }, length: 0.36, flare: 0.05, sleeve: 0.4 }, apron: { color: 0xF1EADB, trim: 0x1F4E8C, length: 0.45, bib: true }, shoes: { kind: 'shoe', color: 0x3A2A20 }, items: ['earrings'] }) },
  albano: { name: 'Mestre Albano', voice: true },
  quim: { name: 'Quim', preset: 'casual', seed: 132, outfit: wear({ top: { kind: 'tee', color: 0xE9E3D6, pattern: { type: 'stripe', color: 0x1F4E8C } }, bottom: kin, shoes: { kind: 'sneaker', color: 0xECE8DF, sole: 0x8E3B34 } }) },
  lapis: { name: 'Rocha', preset: 'business', seed: 330, outfit: wear({ top: { kind: 'shirt', color: 0xA9C4DC, sleeve: 1, tuck: true }, over: { kind: 'jacket', fabric: 'leather', color: 0x5F3E26 }, bottom: { kind: 'trousers', color: 0x3A4048, cut: 'regular' }, shoes: { kind: 'shoe', color: 0x1D1D20 }, glasses: { kind: 'clear', color: 0x5A3A22 }, items: ['tie', 'belt'] }) },
  abilio: { name: 'Mestre Abílio', preset: 'mechanic', seed: 123 },
  fortunataNova: { name: 'Fortunata', preset: 'casual', seed: 413, outfit: wear({ top: { kind: 'blouse', color: 0xF1EADB, sleeve: 0.7 }, bottom: { kind: 'skirt', color: 0x4A2A38, length: 0.42 }, over: { kind: 'cardigan', color: 0x7A2438 }, shoes: { kind: 'shoe', color: 0x1D1D20 }, items: ['earrings', 'bag'] }) },
  gaspar: { name: 'Gaspar', preset: 'oldMan', seed: 2, outfit: wear({ top: { kind: 'shirt', color: 0xEDE9E0, sleeve: 1, tuck: true }, over: { kind: 'gilet', color: 0x4B4A45 }, bottom: { kind: 'trousers', color: 0x5F5548, cut: 'regular', high: true }, shoes: { kind: 'shoe', color: 0x3F2A1E }, glasses: { kind: 'clear', color: 0xB8923A }, items: ['watch', 'belt'] }) },
  armindo: { name: 'Armindo', preset: 'casual', seed: 28, outfit: wear({ top: { kind: 'shirt', color: 0xCFDCE4, sleeve: 0.42, tuck: true }, bottom: { kind: 'trousers', color: 0x2A3550, cut: 'regular' }, hat: { kind: 'flatcap', color: 0x3A3A3E }, shoes: { kind: 'shoe', color: 0x2A211D }, items: ['belt'] }) },
  vigia: { name: 'Vigilante', preset: 'guard', seed: 1 },
  laurindo: { name: 'Senhor Laurindo', preset: 'oldMan', seed: 6, outfit: wear({ top: { kind: 'shirt', color: 0xF2EFE8, sleeve: 1, tuck: true }, over: { kind: 'blazer', color: 0x2A2E38 }, bottom: { kind: 'trousers', fabric: 'wool', color: 0x2A2E38, cut: 'regular' }, shoes: { kind: 'shoe', color: 0x1D1D20 }, glasses: { kind: 'clear', color: 0xB8923A }, items: ['tie', 'briefcase'] }) },
  nigelNovo: { name: 'Nigel', preset: 'tourist', seed: 149, outfit: wear({ top: { kind: 'polo', color: 0xF0EADC }, over: { kind: 'jacket', color: 0xD29A2E }, bottom: { kind: 'shorts', color: 0x24416E, length: 0.54 }, shoes: { kind: 'boot', color: 0x26392F, tall: true } }) },
  pirata: { name: 'Rádio Sótão', voice: true },
};
/** Somebody of any part, by his key. */
export const castOf = (key) => CAST[key] ?? CAST_SAGA[key] ?? null;
