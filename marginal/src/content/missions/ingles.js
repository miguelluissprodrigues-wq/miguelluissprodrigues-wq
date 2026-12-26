/** 3. O Inglês. A car that is not Nigel's, a gentleman who is not to be stared at, and two cars that are not friendly. */
/** On the quay at the head of a pontoon, the marina behind him. His own boat's pontoon cannot be left on foot (docs/systems/missions.md, "Known limits"). */
const BOAT = { anchor: 'venue.nigel_boat', right: 90.5, ahead: 36.8, face: Math.PI / 2 };
const HERE = { anchor: 'venue.nigel_boat', right: 93.4, ahead: 37, face: -Math.PI / 2 };
const CAR = { kerb: 'venue.nigel_boat', right: 98, ahead: 47 };
const DOOR = { anchor: 'venue.nigel_boat', right: 95, ahead: 42 };
const VIEW = { lane: 'meet.monte_view' };

export default {
  id: 'ingles', number: 3, chapter: 1, picture: 'nigel', after: ['carga'], pay: 500,
  start: { at: BOAT, who: 'nigel' }, police: false, unlocks: ['nigel'],
  vehicles: {
    classic: { type: 'classic_a', color: 0x5D8F8A, plate: 'BS·1925', name: 'missions.car.classic' },
    grey: { type: 'sedan_a', color: 0x3B3F42, plate: 'VQ·0011', name: 'missions.car.grey', speed: 86 },
    black: { type: 'suv_a', color: 0x17191C, plate: 'VQ·0012', name: 'missions.car.black', speed: 80 },
  },
  steps: [
    { id: 'pontoon', do: 'talk', with: 'nigel', caption: 'missions.ingles.when', checkpoint: { at: HERE, time: 16, weather: 'clear', vehicles: { classic: CAR } }, actors: { nigel: { at: BOAT } },
      lines: ['nigel.mare', 'tico.aunt', 'nigel.trade', 'tico.whose', 'nigel.friend', 'nigel.scratch'] },
    { id: 'car', do: 'enter', vehicle: 'classic', actors: { nigel: { at: DOOR, walk: true } }, say: ['nigel.left'] },
    { id: 'drive', do: 'go', vehicle: 'classic', to: VIEW, r: 26, checkpoint: { in: 'classic', vehicles: { classic: CAR } }, actors: { nigel: { in: 'classic', seat: 1 } },
      begin: { paint: { do: 'care', vehicle: 'classic', kind: 'paint', label: 'missions.meter.paint', fail: 'missions.fail.paint', hurts: 'nigel.wince' } },
      say: [{ line: 'nigel.breeze', by: 'nevoeiro.paga', is: { suitcase: 'nigel.suitcase', paper: 'nigel.paper' } }, 'tico.gears', 'nigel.grandfather', 'tico.spies', 'nigel.ledger', 'tico.gold', 'nigel.gold', 'nigel.father', 'tico.father', 'nigel.turn'] },
    { id: 'look', do: 'halt', vehicle: 'classic', seconds: 17, show: 'salvaterra', end: ['paint'], actors: { salvaterra: { at: { anchor: 'meet.monte_view', loose: true } } }, say: ['nigel.stare', 'tico.who', 'nigel.banker', 'nigel.his', 'tico.his', 'nigel.drive'] },
    { id: 'lose', do: 'escape', vehicle: 'classic', from: ['grey', 'black'], far: 150, seconds: 6, easier: 60, checkpoint: { in: 'classic', vehicles: { classic: VIEW } }, gone: ['salvaterra'],
      drivers: { grey: { at: { behind: 95 } }, black: { at: { behind: 125 } } }, say: ['nigel.two', 'tico.belt', 'nigel.quintela', 'nigel.corner'] },
    { id: 'out', do: 'halt', vehicle: 'classic', seconds: 1.2, say: ['nigel.alive', 'tico.back', 'nigel.keep', 'nigel.call'] },
  ],
  bonus: [{ clause: 'paint', least: 0.95, money: 150, text: 'missions.bonus.paint' }],
};
