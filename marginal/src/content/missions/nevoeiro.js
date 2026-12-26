/** Part I, the street, 3. Manhã de Nevoeiro (docs/STORY.md 4.7). A dead man wants to go to the beach. */
const KIOSK = { anchor: 'venue.nortada', right: 3.4, ahead: 5.3, loose: true };
const TABLE = { anchor: 'venue.nortada', right: 6.4, ahead: 5.4, face: -Math.PI / 2, loose: true };
const KERB = { kerb: 'venue.nortada' }; const HOME = { lane: 'venue.nortada' };
const BOCA = { lane: 'meet.boca' };
/** The edge of the viewpoint: metres from the place where the van stands. */
const wall = (right, ahead, face = 0) => ({ lane: 'meet.boca', right, ahead, face });
/** The wet edge of the bay beach. */
const sand = (right = 0, ahead = 0, face = 0) => ({ sand: 'venue.nortada', right, ahead, face });

export default {
  id: 'nevoeiro', number: 3, chapter: 1, part: 1, lead: 'street', date: '1989-06-13', picture: null, after: ['latas'], pay: 10000,
  start: { at: KIOSK, who: 'fortunataNova' }, police: false, clock: 0.1, unlocks: [], closes: true,
  fails: { strayed: 'missions.fail.behind', wrecked: 'missions.fail.finished', caught: 'missions.nevoeiro.fail.caught', struck: 'missions.nevoeiro.fail.struck' },
  vehicles: {
    van: { type: 'van_a', color: 0xE9E3D0, plate: 'MA-19-74', name: 'missions.car.van' },
    lando1: { type: 'sedan_a', color: 0x1B1E24, plate: 'PL-19-43', name: 'missions.car.lando', speed: 70 },
    lando2: { type: 'sedan_a', color: 0x2A1A1E, plate: 'PL-19-44', name: 'missions.car.lando', speed: 66 },
    pjcar: { type: 'sedan_a', livery: 'unmarked', color: 0x4A4F55, plate: 'LX-20-31', name: 'missions.car.plain', speed: 60 },
  },
  steps: [
    { id: 'recado', do: 'talk', with: 'fortunataNova', caption: 'missions.nevoeiro.when', checkpoint: { at: TABLE, time: 5.633, weather: 'fog', vehicles: { van: KERB } }, actors: { fortunataNova: { at: KIOSK } },
      lines: ['fortunataNova.passenger', 'zeNovo.dawn', 'fortunataNova.fog', 'zeNovo.who', 'fortunataNova.ask', 'zeNovo.ahead', 'fortunataNova.unpaid'] },
    { id: 'boca', do: 'go', vehicle: 'van', to: BOCA, r: 13, actors: { laurindo: { at: wall(17, 7, Math.PI / 2) } } },
    { id: 'wall', do: 'halt', vehicle: 'van', seconds: 8, show: 'laurindo', gone: ['fortunataNova'], things: { hat: { at: wall(18.2, 6.4), after: 2 }, coat: { at: wall(18.2, 7.2), after: 4 }, letter: { at: wall(18.2, 8), after: 6 } } },
    { id: 'dead', do: 'talk', with: 'laurindo', comes: true, vehicle: 'van', side: 'right', lines: ['laurindo.died', 'zeNovo.hat', 'laurindo.letter', 'zeNovo.square', 'laurindo.suitcase', 'zeNovo.where', 'laurindo.beach', 'laurindo.sweet'] },
    { id: 'lando', do: 'escape', vehicle: 'van', from: ['lando1', 'lando2'], far: 150, seconds: 6, easier: 35, mild: true, checkpoint: { in: 'van', time: 5.75, weather: 'fog', vehicles: { van: BOCA } }, actors: { laurindo: { in: 'van', seat: 1 } },
      drivers: { lando1: { at: { behind: 70 } }, lando2: { at: { behind: 95 } }, pjcar: { at: { behind: 130 }, tail: 80, dark: true } },
      begin: {
        fog: { do: 'timer', par: { from: BOCA, to: [HOME], factor: 1.6, plus: 40 }, fail: 'missions.nevoeiro.fail.fog' },
        gent: { do: 'care', vehicle: 'van', kind: 'comfort', label: 'missions.meter.dead', fail: 'missions.nevoeiro.fail.gent', hurts: 'laurindo.gently', ease: 0.45 },
      },
      say: ['zeNovo.two', 'laurindo.rights', 'zeNovo.third', 'laurindo.read'] },
    { id: 'sand', do: 'go', vehicle: 'van', to: HOME, r: 17 },
    { id: 'tender', do: 'talk', with: 'nigelNovo', end: ['fog', 'gent'], checkpoint: { at: { anchor: 'venue.nortada', right: 10, ahead: 3, loose: true }, time: 5.867, weather: 'fog', vehicles: { van: KERB } }, gone: ['pjcar'],
      things: { tender: sand(1.2, 2.6) }, actors: { nigelNovo: { at: sand(0, 0, Math.PI) }, laurindo: { trail: true }, lapis: { at: sand(-3.4, -2.4, Math.PI * 0.6) } },
      lines: ['nigelNovo.passenger', 'laurindo.advance', 'lapis.letter', 'laurindo.phoned', 'laurindo.fare', 'laurindo.paper', 'laurindo.case', 'laurindo.fit'] },
    { id: 'fare', do: 'choice', quiet: true, ask: 'missions.nevoeiro.ask', flag: 'paga', options: [{ id: 'paper', text: 'missions.nevoeiro.choice.paper', then: 'torn' }, { id: 'suitcase', text: 'missions.nevoeiro.choice.suitcase', then: 'widows' }] },
    { id: 'torn', do: 'talk', with: 'laurindo', r: 6, lines: ['laurindo.torn', 'nigelNovo.fewer'], next: 'dusk' },
    { id: 'widows', do: 'talk', with: 'laurindo', r: 6, lines: ['laurindo.poor', 'zeNovo.already'] },
    { id: 'dusk', do: 'cut', quiet: true, caption: 'missions.nevoeiro.later', to: { at: wall(15, 7, Math.PI / 2), time: 21, weather: 'clear', vehicles: { van: BOCA } }, gone: ['laurindo', 'nigelNovo', 'tender'], actors: { lapis: { at: wall(17.4, 7, -Math.PI / 2) } }, things: { hat: wall(18.2, 6.4) } },
    { id: 'rail', do: 'talk', with: 'lapis', lines: ['lapis.report', 'zeNovo.says', 'lapis.business', 'zeNovo.sea', 'lapis.notebook', 'zeNovo.since'] },
  ],
  bonus: [],
  radio: ['pirata.tins', 'pirata.interest'],
};
