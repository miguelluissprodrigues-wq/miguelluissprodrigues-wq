/**
 * Part I, the street, 1. A Véspera (docs/STORY.md 4.3). Bottles under sardines from the bay to Monte Estoril, and the policeman at the window.
 * The way is the one the map has: 2.7 km along the seafront. Differences from the sheet: docs/systems/missions.md, "Part I".
 */
const KIOSK = { anchor: 'venue.nortada', right: 3.4, ahead: 5.3, loose: true };
const TABLE = { anchor: 'venue.nortada', right: 6.4, ahead: 5.4, face: -Math.PI / 2, loose: true };
/** So many metres along the way from the kiosk to the garage. */
const road = (on, aside = 0) => ({ from: 'venue.nortada', toward: 'venue.garage_monte', on, aside });
/** Nose to the way he has to go: at the kerb by the kiosk it would stand the other way round. */
const KERB = road(10, 1); const MID = road(560); const FRONT = road(960); const GARAGE = { lane: 'venue.garage_monte' };
const YARD = { anchor: 'venue.garage_monte', loose: true };

export default {
  id: 'vespera', number: 1, chapter: 1, part: 1, lead: 'street', date: '1987-06-12', picture: null, after: [], pay: 5000,
  start: { at: TABLE, who: 'ilda', auto: true }, police: false, clock: 0.3, unlocks: [],
  fails: { strayed: 'missions.fail.behind', wrecked: 'missions.fail.finished', caught: 'missions.vespera.fail.caught', struck: 'missions.vespera.fail.struck' },
  vehicles: {
    van: { type: 'van_a', color: 0xE9E3D0, plate: 'MA-19-74', name: 'missions.car.van' },
    pjcar: { type: 'sedan_a', livery: 'unmarked', color: 0x4A4F55, plate: 'LX-20-31', name: 'missions.car.plain', speed: 74 },
    jeep: { type: 'suv_a', color: 0x5B6B4A, plate: 'GC-00-47', name: 'missions.car.jeep', speed: 66 },
    lorry: { type: 'pickup_a', color: 0x3F6E8C, plate: 'IT-55-13', name: 'missions.car.lorry' },
  },
  steps: [
    { id: 'phone', do: 'talk', with: 'ilda', caption: 'missions.vespera.when', checkpoint: { at: TABLE, time: 22.667, weather: 'clear', vehicles: { van: KERB } },
      actors: { ilda: { at: KIOSK }, quim: { at: { anchor: 'venue.nortada', right: 9, ahead: 10, loose: true } } },
      lines: ['ilda.phone', { line: 'albano.cafe', voice: 'phone' }, 'zeNovo.fish', { line: 'albano.clink', voice: 'phone' }] },
    { id: 'van', do: 'enter', vehicle: 'van', actors: { quim: { in: 'van', seat: 1 } }, say: ['ilda.heard', 'zeNovo.saint', 'ilda.jacket'], hints: ['move', 'look', 'enter'] },
    { id: 'front', do: 'go', vehicle: 'van', to: MID, r: 36, stop: false, checkpoint: { in: 'van', vehicles: { van: KERB } }, vehicles: { lorry: road(500, 3.1) }, things: { chairs: road(494, 3.4) },
      begin: { bottles: { do: 'care', vehicle: 'van', kind: 'cargo', label: 'missions.meter.bottles', fail: 'missions.vespera.fail.bottles', hurts: 'quim.clink' } },
      say: ['quim.contos', 'zeNovo.notice', 'quim.if', 'zeNovo.slowly'], hints: ['throttle', 'brake', 'map'] },
    { id: 'mirror', do: 'go', vehicle: 'van', to: FRONT, r: 36, stop: false, drivers: { pjcar: { at: { behind: 60 }, tail: 9, lamp: 11 } }, say: ['quim.behind', 'zeNovo.everybody', 'quim.lamp'] },
    { id: 'lamp', do: 'halt', vehicle: 'van', seconds: 1.2, within: 8, else: 'run' },
    { id: 'window', do: 'talk', with: 'lapis', comes: true, vehicle: 'van', side: 'left', actors: { lapis: { out: 'pjcar' } },
      lines: ['lapis.papers', 'zeNovo.sardines', 'lapis.clinking', 'zeNovo.ice', 'zeNovo.you', 'lapis.sir', 'quim.done'] },
    { id: 'card', do: 'choice', quiet: true, look: 'stop', ask: 'missions.vespera.ask', flag: 'stop', options: [{ id: 'papers', text: 'missions.vespera.papers', then: 'show' }, { id: 'bottle', text: 'missions.vespera.bottle', then: 'offer' }] },
    { id: 'show', do: 'talk', with: 'lapis', comes: true, vehicle: 'van', side: 'left', lines: ['lapis.order', 'lapis.marble', 'zeNovo.owe'], next: 'jeep' },
    { id: 'offer', do: 'talk', with: 'lapis', comes: true, vehicle: 'van', side: 'left', lines: ['zeNovo.bottle', 'lapis.away', 'lapis.father'], next: 'jeep' },
    { id: 'run', do: 'escape', vehicle: 'van', from: ['pjcar'], far: 160, seconds: 6, easier: 20, until: 24, mild: true, signal: true, flags: { stop: 'ran' }, say: ['quim.flashing', 'zeNovo.signal', 'quim.who', 'zeNovo.lapis'], next: 'jeep' },
    { id: 'jeep', do: 'escape', vehicle: 'van', from: ['jeep'], far: 180, seconds: 6, easier: 45, mild: true, checkpoint: { in: 'van', vehicles: { van: FRONT } }, gone: ['lapis', 'pjcar'], drivers: { jeep: { at: { behind: 85 }, lamp: 0 } }, say: ['quim.jeep', 'zeNovo.twice'] },
    { id: 'garage', do: 'handover', vehicle: 'van', with: 'abilio', to: GARAGE, r: 17, vehicles: { pjcar: { kerb: 'venue.garage_monte', right: 3, ahead: 14 } }, actors: { abilio: { at: YARD } }, lines: ['abilio.vintage', 'abilio.box', 'zeNovo.count'] },
    { id: 'yard', do: 'talk', with: 'lapis', end: ['bottles'], gone: ['quim'], actors: { lapis: { at: { anchor: 'venue.garage_monte', right: 4, ahead: 3, loose: true } } },
      lines: ['zeNovo.first', 'lapis.knew', 'zeNovo.true', 'lapis.weeks', 'zeNovo.hour', 'lapis.both'] },
  ],
  bonus: [{ clause: 'bottles', least: 0.8, money: 1000, text: 'missions.vespera.cracked' }],
  radio: ['pirata.van', 'pirata.change'],
};
