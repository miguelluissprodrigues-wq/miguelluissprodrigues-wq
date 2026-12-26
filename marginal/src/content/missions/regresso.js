/** 1. Regresso. On foot from the train to the kiosk, the van to the fish quay and back: walking, driving, the map. */
// Before the counter, two metres clear of the menu board (4.4 to the right, 3.6 ahead), which the map does not know of.
const KIOSK = { anchor: 'venue.nortada', right: 3.4, ahead: 5.3, loose: true };
const TABLE = { anchor: 'venue.nortada', right: 6.4, ahead: 5.4, face: -Math.PI / 2, loose: true };
const STORE = { anchor: 'venue.mare_store', right: 1.6, ahead: 8 };
const YARD = { anchor: 'venue.mare_store', right: 0.8, ahead: 11, face: Math.PI };
const VAN = { kerb: 'venue.nortada' }; const QUAY = { kerb: 'meet.fish_quay' };

export default {
  id: 'regresso', number: 1, chapter: 1, picture: 'graca', after: [], pay: 150,
  start: { at: 'spawn.default', auto: true }, police: false, unlocks: ['safehouse'],
  vehicles: { van: { type: 'van_a', color: 0xE9E3D0, plate: 'MA·1974', name: 'missions.car.van' } },
  steps: [
    { id: 'walk', do: 'go', to: KIOSK, r: 34, stop: false, by: 'any', caption: 'missions.regresso.when', checkpoint: { at: 'spawn.default', time: 18.5, weather: 'clear' },
      actors: { graca: { at: KIOSK } }, say: ['tico.home', 'tico.boat'], hints: ['move', 'look', 'sprint', 'map'] },
    { id: 'graca', do: 'talk', with: 'graca', lines: ['graca.thin', 'tico.lorry', 'graca.seized', 'tico.how', 'graca.work', 'graca.van'] },
    { id: 'van', do: 'enter', vehicle: 'van', vehicles: { van: VAN }, checkpoint: { at: TABLE, vehicles: { van: VAN } }, say: ['graca.door', 'graca.mind'], hints: ['enter'] },
    { id: 'quay', do: 'go', vehicle: 'van', to: 'meet.fish_quay', r: 17, actors: { ze: { at: STORE } }, say: ['tico.smell', 'tico.father'], hints: ['throttle', 'brake', 'radio'] },
    { id: 'father', do: 'talk', with: 'ze', checkpoint: { at: YARD, vehicles: { van: QUAY } }, lines: ['ze.look', 'tico.hello', 'ze.four', 'tico.stay', 'ze.crates'] },
    { id: 'load', do: 'load', vehicle: 'van', pile: { anchor: 'venue.mare_store', right: -2, ahead: 9.4 }, count: 3, hints: ['use'] },
    { id: 'home', do: 'go', vehicle: 'van', to: { lane: 'venue.nortada' }, r: 17, checkpoint: { in: 'van', vehicles: { van: QUAY } }, begin: { crates: { do: 'care', vehicle: 'van', kind: 'cargo', label: 'missions.meter.cargo', fail: 'missions.fail.cargo', hurts: 'tico.easy' } },
      say: ['ze.slow', 'tico.never'], hints: ['handbrake', 'lookback'] },
    { id: 'lamps', do: 'talk', with: 'graca', end: ['crates'], checkpoint: { at: TABLE, vehicles: { van: VAN } }, lines: ['graca.whole', 'tico.job', 'graca.key', 'graca.quintela', 'tico.name', 'graca.eat'] },
  ],
  bonus: [{ clause: 'crates', least: 0.85, money: 50, text: 'missions.bonus.whole' }],
};
