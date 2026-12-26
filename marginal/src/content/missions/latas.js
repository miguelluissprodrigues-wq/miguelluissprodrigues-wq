/** Part I, the street, 2. Oito por Cento (docs/STORY.md 4.5). Two biscuit tins round Monte Estoril, a cash van, and the wrong beige saloon. */
const KIOSK = { anchor: 'venue.nortada', right: 3.4, ahead: 5.3, loose: true };
const TABLE = { anchor: 'venue.nortada', right: 6.4, ahead: 5.4, face: -Math.PI / 2, loose: true };
const GARAGE = { kerb: 'venue.garage_monte' }; const GATE = { anchor: 'venue.garage_monte', loose: true };
const BENCH = { lane: 'meet.monte_view' }; const HOME = { lane: 'venue.nortada' };
/** The lay-by on the bay-bound side: metres along the way home. */
const rank = (on = 0, aside = 0) => ({ from: 'meet.drop_layby', toward: 'venue.nortada', on, aside });
const RANK = rank(2);

export default {
  id: 'latas', number: 2, chapter: 1, part: 1, lead: 'street', date: '1988-11-04', picture: null, after: ['vespera'], pay: 6000,
  start: { at: GATE, who: 'fortunataNova' }, police: false, clock: 0.35, unlocks: [],
  fails: { strayed: 'missions.fail.behind', wrecked: 'missions.fail.finished', caught: 'missions.latas.fail.caught', struck: 'missions.latas.fail.struck' },
  vehicles: {
    saloon: { type: 'sedan_a', color: 0xCDBE9C, plate: 'OE-41-07', name: 'missions.car.saloon' },
    robbers: { type: 'sedan_a', color: 0xCDBE9C, plate: 'FN-72-90', name: 'missions.car.robbers', speed: 90 },
    cashvan: { type: 'van_a', color: 0x55606A, plate: 'VL-10-88', name: 'missions.car.cashvan' },
    pjcar: { type: 'sedan_a', livery: 'unmarked', color: 0x4A4F55, plate: 'LX-20-31', name: 'missions.car.plain', speed: 80 },
    patrol: { type: 'police_a', name: 'missions.car.patrol', speed: 74 },
  },
  steps: [
    { id: 'tins', do: 'talk', with: 'fortunataNova', caption: 'missions.latas.when', checkpoint: { at: { anchor: 'venue.garage_monte', right: 0.5, ahead: 6.2, face: Math.PI, loose: true }, time: 17.167, weather: 'overcast', vehicles: { saloon: GARAGE } },
      actors: { fortunataNova: { at: GATE }, abilio: { at: { anchor: 'venue.garage_monte', right: -2.4, ahead: 1, loose: true } } },
      lines: ['fortunataNova.driver', 'zeNovo.what', 'fortunataNova.month', 'abilio.beige', 'zeNovo.purser', 'fortunataNova.street', 'fortunataNova.papers', 'zeNovo.never'] },
    { id: 'bench', do: 'go', vehicle: 'saloon', to: BENCH, r: 26, actors: { fortunataNova: { in: 'saloon', seat: 1 }, gaspar: { at: { anchor: 'meet.monte_view', loose: true } } },
      begin: { lap: { do: 'care', vehicle: 'saloon', kind: 'comfort', label: 'missions.meter.tins', fail: 'missions.latas.fail.tins', hurts: 'fortunataNova.gently', ease: 0.45 } } },
    { id: 'gaspar', do: 'talk', with: 'gaspar', comes: true, vehicle: 'saloon', side: 'right', lines: ['gaspar.owe', 'fortunataNova.short', 'gaspar.watch'] },
    { id: 'rank', do: 'go', vehicle: 'saloon', to: RANK, r: 9, checkpoint: { in: 'saloon', vehicles: { saloon: BENCH } }, vehicles: { cashvan: rank(17, 3) }, drivers: { robbers: { at: rank(33, 3) } }, gone: ['gaspar'],
      actors: { vigia: { at: rank(20, 5) }, armindo: { at: rank(5, 6) } } },
    { id: 'armindo', do: 'talk', with: 'armindo', comes: true, vehicle: 'saloon', side: 'right', lines: ['armindo.eight', 'fortunataNova.count', 'zeNovo.same'] },
    { id: 'shots', do: 'wait', seconds: 4, show: 'vigia', gone: ['armindo'], stage: { crime: { at: rank(17, 3), npc: true }, drive: { robbers: ['meet.alcabideche_square'] } }, say: ['fortunataNova.shots', 'zeNovo.cashvan'] },
    { id: 'wrong', do: 'escape', vehicle: 'saloon', from: ['patrol'], far: 200, seconds: 7, easier: 30, mild: true, checkpoint: { in: 'saloon', vehicles: { saloon: RANK, cashvan: rank(17, 3) } }, gone: ['robbers'],
      drivers: { patrol: { at: { behind: 120 }, lamp: 0 } }, say: ['fortunataNova.police', 'zeNovo.beige'] },
    { id: 'lapis', do: 'escape', vehicle: 'saloon', from: ['pjcar'], far: 160, seconds: 6, easier: 8, until: 14, mild: true, signal: true, gone: ['vigia'], drivers: { pjcar: { at: { behind: 70 }, lamp: 0 } }, say: ['fortunataNova.another', 'zeNovo.signal', 'fortunataNova.take'] },
    { id: 'home', do: 'go', vehicle: 'saloon', to: HOME, r: 17 },
    { id: 'spill', do: 'cut', quiet: true, end: ['lap'], to: { at: TABLE, vehicles: { saloon: { kerb: 'venue.nortada' } } }, seconds: 0.5, actors: { fortunataNova: { at: KIOSK } }, things: { tin: { anchor: 'venue.nortada', right: 4.9, ahead: 5.6 } } },
    { id: 'paper', do: 'talk', with: 'fortunataNova', lines: ['fortunataNova.look', 'zeNovo.newspaper', 'fortunataNova.top', 'zeNovo.rest', 'fortunataNova.market', 'zeNovo.father', 'fortunataNova.december', 'zeNovo.receipt'] },
    { id: 'word', do: 'choice', quiet: true, ask: 'missions.latas.ask', flag: 'aviso', options: [{ id: 'warn', text: 'missions.latas.choice.warn', then: 'warn' }, { id: 'wait', text: 'missions.latas.choice.wait', then: 'wait' }] },
    { id: 'warn', do: 'talk', with: 'fortunataNova', lines: ['zeNovo.talk', 'fortunataNova.quietly'], next: 'end' },
    { id: 'wait', do: 'talk', with: 'fortunataNova', lines: ['zeNovo.day', 'fortunataNova.always'] },
  ],
  bonus: [{ clause: 'lap', least: 0.8, money: 1000, text: 'missions.latas.floor' }],
  radio: ['pirata.beige', 'pirata.plenty'],
};
