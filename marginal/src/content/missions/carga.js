/** 2. Carga Fresca. Three stops along the sea front with fish that wants neither time nor corners. */
const STORE = { anchor: 'venue.mare_store', right: 1.6, ahead: 8 };
const YARD = { anchor: 'venue.mare_store', right: 0.8, ahead: 11, face: Math.PI };
const QUAY = { kerb: 'meet.fish_quay' };
const ONE = { lane: 'meet.drop_layby' }; const TWO = { lane: 'meet.drop_beach' }; const THREE = { lane: 'meet.drop_square' };
/** The same, on the side from which it goes on. */
const FROM_ONE = { ...ONE, toward: 'meet.drop_beach' }; const FROM_TWO = { ...TWO, toward: 'meet.drop_square' };
// Before the counter, two metres clear of the menu board (4.4 to the right, 3.6 ahead), which the map does not know of.
const KIOSK = { anchor: 'venue.nortada', right: 3.4, ahead: 5.3, loose: true };
const TABLE = { anchor: 'venue.nortada', right: 6.4, ahead: 5.4, face: -Math.PI / 2, loose: true };

export default {
  id: 'carga', number: 2, chapter: 1, picture: 'fortunata', after: ['regresso'], pay: 300,
  start: { at: STORE, who: 'ze' }, police: 'calm', unlocks: ['jobs'],
  vehicles: { van: { type: 'van_a', color: 0xE9E3D0, plate: 'MA·1974', name: 'missions.car.van' } },
  steps: [
    { id: 'morning', do: 'talk', with: 'ze', caption: 'missions.carga.when', checkpoint: { at: YARD, time: 7.25, weather: 'clear', vehicles: { van: QUAY } }, actors: { ze: { at: STORE } },
      lines: ['ze.late', 'tico.seven', 'ze.three', 'ze.ice', 'tico.easy'] },
    { id: 'load', do: 'load', vehicle: 'van', pile: { anchor: 'venue.mare_store', right: -2, ahead: 9.4 }, count: 3 },
    { id: 'layby', do: 'handover', vehicle: 'van', with: 'xana', to: ONE, r: 21, checkpoint: { in: 'van', vehicles: { van: QUAY } }, actors: { xana: { at: { anchor: 'meet.drop_layby', loose: true } } },
      begin: {
        ice: { do: 'timer', par: { from: 'meet.fish_quay', to: [ONE, TWO, THREE], factor: 1.05, plus: 30 }, stops: ['layby', 'beach', 'square'], fail: 'missions.fail.spoiled' },
        fish: { do: 'care', vehicle: 'van', kind: 'cargo', label: 'missions.meter.cargo', fail: 'missions.fail.cargo', hurts: 'tico.sorry' },
      },
      say: [{ line: 'ze.go', by: 'vespera.stop', is: { bottle: 'ze.goBottle', ran: 'ze.goRan' } }, 'tico.count'], lines: ['xana.finally', 'tico.traffic', 'xana.bream'] },
    { id: 'beach', do: 'handover', vehicle: 'van', with: 'rui', to: TWO, r: 18, checkpoint: { in: 'van', vehicles: { van: FROM_ONE } }, actors: { rui: { at: { anchor: 'meet.drop_beach', loose: true } } }, gone: ['xana'],
      say: ['tico.one'], lines: ['rui.eyes', 'tico.boat', 'rui.tell'] },
    { id: 'square', do: 'handover', vehicle: 'van', with: 'odete', to: THREE, r: 19, checkpoint: { in: 'van', vehicles: { van: FROM_TWO } }, gone: ['rui'],
      actors: { odete: { at: { anchor: 'meet.drop_square', loose: true } }, fortunata: { at: { anchor: 'meet.drop_square', right: 2.6, ahead: -1.4, loose: true } } }, say: ['tico.last'], lines: ['odete.good'] },
    { id: 'fortunata', do: 'talk', with: 'fortunata', end: ['ice', 'fish'], checkpoint: { at: { anchor: 'meet.drop_square', ahead: 6, face: Math.PI, loose: true }, vehicles: { van: THREE } },
      lines: ['odete.wait', { line: 'fortunata.mare', by: 'latas.aviso', is: { warn: 'fortunata.queue' } }, 'tico.know', 'fortunata.tins', 'tico.bank', 'fortunata.bank', 'fortunata.door'] },
    { id: 'evening', do: 'cut', quiet: true, caption: 'missions.carga.later', to: { at: TABLE, time: 18.75, vehicles: { van: { kerb: 'venue.nortada' } } }, gone: ['odete', 'fortunata', 'ze'], actors: { graca: { at: KIOSK } } },
    { id: 'supper', do: 'talk', with: 'graca', checkpoint: { at: TABLE, time: 18.75, vehicles: { van: { kerb: 'venue.nortada' } } }, lines: ['graca.phone', 'tico.fortunata', 'graca.fortunata', 'graca.nigel', 'tico.english', 'graca.english'] },
  ],
  bonus: [{ clause: 'fish', least: 0.8, money: 100, text: 'missions.bonus.fresh' }],
};
