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
    name: 'Dr. Salvaterra', preset: 'business', seed: 12,
    outfit: { top: { kind: 'shirt', color: 0xEDE9E0, sleeve: 1, tuck: true }, over: { kind: 'blazer', color: 0x5A5148 }, bottom: { kind: 'trousers', color: 0x5A5148, cut: 'regular' }, shoes: { kind: 'shoe', color: 0x2A1E16 }, glasses: { kind: 'clear', color: 0x2A2A2A }, items: ['tie', 'pocket', 'briefcase'] },
  },
  xana: { name: 'Xana', preset: 'waiter', seed: 5 },
  rui: { name: 'Chef Rui', preset: 'waiter', seed: 8 },
  odete: { name: 'Odete', preset: 'waiter', seed: 23 },
  guard: { name: 'Guarda', preset: 'guard', seed: 3 },
};
