/** Every word of the happenings and the acquaintances for `ctx.i18n`, namespace `activities`: from the content, and the few that belong to nobody. Pure. */
import { ACQUAINTANCES, ITEMS, PLACES } from '../../content/acquaintances.js';
import { HAPPENINGS } from '../../content/happenings.js';

/** `[English, European Portuguese]`. */
const COMMON = {
  page: ['People you know', 'Quem conheces'], nobody: ['Nobody yet. Talk to people: about twenty of them are worth it.', 'Ainda ninguém. Fala com as pessoas: umas vinte valem a pena.'], count: ['{n} of {of} met', '{n} de {of} conhecidos'],
  need: ['Can I help?', 'Precisas de alguma coisa?'], knob: ['Happenings', 'Acontecimentos'],
  talk: ['Talk: {name}|Falar: {name}'], show: ['Show on the map', 'Mostrar no mapa'], unshow: ['Take off the map', 'Tirar do mapa'], hours: ['{role}, {place}, {from} to {to}', '{role}, {place}, das {from} às {to}'], always: ['{role}, {place}', '{role}, {place}'],
  bye: ['See you', 'Até logo'], yes: ['I\'ll do it', 'Eu trato disso'], later: ['Not now', 'Agora não'], close: ['Right', 'Certo'], stop: ['Give up: {what}', 'Desistir: {what}'],
  met: ['New acquaintance: {name}', 'Novo conhecimento: {name}'], heard: ['{name}, {role}: ask at {place}', '{name}, {role}: pergunta aqui: {place}'], grows: ['{name} trusts you now', '{name} já confia em ti'], tip: ['Something is happening nearby', 'Passa-se qualquer coisa aqui perto'],
  angry: ['You again. I still have the bruise.', 'Outra vez tu. Ainda tenho a nódoa negra.'], sorry: ['Sorry. Here, €20', 'Desculpa. Toma 20 €'], forgiven: ['…All right. Once.', '…Está bem. Uma vez.'], poor: ['You haven\'t got twenty euros. Come back when you do.', 'Não tens vinte euros. Volta quando tiveres.'],
  failed: ['It didn\'t work out last time. Never mind. Ready to try again?', 'Da outra vez não correu bem. Deixa lá. Tentas de novo?'], old: ['Nothing to carry today. Nice to see you, though.', 'Hoje não há recados. Mas gostei de te ver.'], alert: ['Not with THEM behind you. Go away!', 'Com ELES atrás de ti, não. Desaparece!'], busy: ['Finish what you\'re doing first.', 'Primeiro acaba o que estás a fazer.'],
  someone: ['Somebody', 'Alguém'],
  do: {
    deliver: ['Take {item} to {place}', 'Leva {item}: {place}'], hand: ['Hand over {item}', 'Entrega {item}'], find: ['Look for {item} near {place}. {warm}', 'Procura {item} perto daqui: {place}. {warm}'], bringBack: ['Take {item} back to {name}', 'Devolve {item}: {name}'],
    seat: ['Pull up beside {name} in a vehicle', 'Encosta um veículo ao pé de: {name}'], drive: ['Drive {name} to {place}', 'Leva {name}: {place}'], time: ['Be at {place} in time', 'Chega a horas: {place}'], follow: ['Follow at a distance, unseen', 'Segue de longe, sem dares nas vistas'],
    near: ['Too close! Drop back', 'Perto de mais! Afasta-te'], far: ['You\'re losing them', 'Estás a perder-lhe o rasto'], bring: ['Bring {name}: {types}', 'Arranja para {name}: {types}'], park: ['Stop here and get out', 'Para aqui e sai do carro'],
  },
  warm: { cold: ['Cold', 'Frio'], cool: ['Lukewarm', 'Morno'], warm: ['Warm', 'Quente'], hot: ['Hot!', 'A ferver!'] },
  use: { pick: ['Pick up {item}|Apanhar {item}'], give: ['Hand over {item}|Entregar {item}'] },
  type: {
    city_a: ['small car', 'citadino'], hatch_a: ['hatchback', 'utilitário'], sedan_a: ['saloon', 'berlina'], estate_a: ['estate', 'carrinha familiar'], suv_a: ['off-roader', 'jipe'], coupe_a: ['coupé', 'coupé'], super_a: ['supercar', 'superdesportivo'], classic_a: ['classic', 'clássico'], pickup_a: ['pickup', 'pickup'],
    van_a: ['van', 'carrinha'], minibus_a: ['minibus', 'minibus'], tuk_a: ['tuk-tuk', 'tuk-tuk'], bus_a: ['bus', 'autocarro'], scooter_a: ['scooter', 'scooter'], moto_a: ['motorcycle', 'mota'], taxi_a: ['taxi', 'táxi'],
  },
  end: {
    done: ['{name} owes you one', '{name} fica a dever-te uma'], late: ['Too late', 'Tarde de mais'], lost: ['You lost them', 'Perdeste-lhe o rasto'], seen: ['You were noticed', 'Deram por ti'], left: ['You gave up', 'Desististe'], alert: ['With the police behind you, it will have to wait', 'Com a polícia atrás, fica para depois'],
    mission: ['Another job came first', 'Outro trabalho passou à frente'], down: ['It ended in hospital', 'Acabou no hospital'], hurt: ['They want nothing more to do with you', 'Não querem mais nada contigo'], wrecked: ['No vehicle, no favour', 'Sem veículo, não há favor'],
  },
  perk: {
    news: ['What\'s going on?', 'O que há de novo?'], boat: ['Take me across the bay', 'Leva-me à outra margem'], patrols: ['Where are the police?', 'Onde anda a polícia?'], meal: ['I\'m hungry', 'Tenho fome'], spray: ['A new colour (€40)', 'Uma cor nova (40 €)'], casino: ['Get me a table at the Casino', 'Arranja-me mesa no Casino'],
    garage: ['Keep my car', 'Guarda-me o carro'], back: ['My car, please', 'O meu carro, se faz favor'], tow: ['Fetch my car', 'Vai buscar-me o carro'], patch: ['Patch me up', 'Remenda-me'], vest: ['Got an old vest?', 'Tens um colete velho?'], race: ['Find me a race', 'Arranja-me uma corrida'], hide: ['Hide me', 'Esconde-me'],
  },
  gives: {
    news: ['Knows what is going on, and where', 'Sabe o que se passa, e onde'], boat: ['Takes you across the bay by boat', 'Leva-te de barco à outra margem'], patrols: ['Knows where the patrols are', 'Sabe onde andam as patrulhas'], meal: ['Always has a plate for you', 'Tem sempre um prato para ti'], spray: ['Paints for half the price, and asks nothing', 'Pinta a metade do preço e não faz perguntas'],
    casino: ['Has a table at the Casino for you', 'Tem mesa para ti no Casino'], garage: ['Keeps a car for you', 'Guarda-te um carro'], tow: ['Fetches your car, wherever you left it', 'Vai buscar o teu carro, onde quer que esteja'], patch: ['Puts you back together', 'Põe-te como novo'], vest: ['Has an old vest to spare', 'Tem um colete velho a mais'], race: ['Finds you a race', 'Arranja-te uma corrida'], hide: ['Hides you when it matters', 'Esconde-te quando é preciso'],
  },
  got: {
    news: ['Something is starting: look at the map', 'Vai começar qualquer coisa: olha para o mapa'], newsNone: ['Quiet as a church. Ask again later.', 'Calmo que nem uma igreja. Pergunta mais logo.'], boat: ['Across the bay', 'A outra margem'], patrols: ['{n} on the map for three minutes', '{n} no mapa durante três minutos'], patrolsNone: ['Not one within a kilometre', 'Nem uma num quilómetro'],
    meal: ['Eaten. You feel better', 'Comido. Já te sentes melhor'], spray: ['New paint. Nobody knows this car', 'Pintura nova. Ninguém conhece este carro'], sprayNone: ['Bring the car here first', 'Traz primeiro o carro para aqui'], casino: ['Your name is at the door of the Casino', 'O teu nome está à porta do Casino'], garage: ['It stays here until you want it', 'Fica aqui até o quereres'],
    garageNone: ['Bring me a car first', 'Traz-me primeiro um carro'], back: ['Here it is. I moved the seat', 'Aqui está. Mexi no banco'], tow: ['Your car is here', 'O teu carro está aqui'], towNone: ['Which car? I see no car', 'Que carro? Não vejo carro nenhum'], patch: ['As good as new', 'Como novo'], vest: ['It smells of 1987, but it holds', 'Cheira a 1987, mas aguenta'],
    race: ['They\'re coming. Be at the wheel', 'Já vêm. Põe-te ao volante'], hide: ['Nobody saw you come in', 'Ninguém te viu entrar'], hideNone: ['Nobody is looking for you', 'Ninguém anda à tua procura'], wait: ['Again? Come back tomorrow', 'Outra vez? Volta amanhã'], money: ['You haven\'t got the money', 'Não tens dinheiro para isso'],
  },
};
/** `'one|two'` or `['one|two']` or `[one, two]` → `[one, two]`. */
export const pair = (v) => { const a = Array.isArray(v) ? v : [v]; if (a.length === 2) return a; const s = a[0].split('|'); return [s[0], s[1] ?? s[0]]; };
const isWord = (v) => typeof v === 'string' || (Array.isArray(v) && v.length <= 2 && v.every((q) => typeof q === 'string'));
const side = (tree, i) => Object.fromEntries(Object.entries(tree).map(([k, v]) => [k, isWord(v) ? pair(v)[i] : side(v, i)]));

/** Words of one happening as they are registered: `activities.<id>.…`. */
function wordsOf(d) {
  const { title, ask, yes, no, voice } = d; const name = Object.fromEntries(Object.entries(d.people).filter(([, p]) => p.name).map(([k, p]) => [k, p.name]));
  return { title, ...(ask ? { ask, yes, no } : {}), ...(voice ? { voice } : {}), name, do: d.do, use: d.use, say: d.say, ends: d.ends };
}

/** An anchor id as a part of a key. */
export const placeKey = (anchor) => 'activities.at.' + anchor.replaceAll('.', '_');

export function words() {
  const tree = {
    ...COMMON, item: ITEMS, at: Object.fromEntries(Object.entries(PLACES).map(([k, v]) => [k.replaceAll('.', '_'), v])),
    h: Object.fromEntries(HAPPENINGS.map((d) => [d.id, wordsOf(d)])),
    who: Object.fromEntries(ACQUAINTANCES.map((a) => [a.id, { name: [a.name, a.name], role: a.role, hello: a.hello, again: a.again, f: Object.fromEntries(a.favours.map((f) => [f.id, { ask: f.ask, thanks: f.thanks }])) }])),
  };
  return { en: side(tree, 0), pt: side(tree, 1) };
}
