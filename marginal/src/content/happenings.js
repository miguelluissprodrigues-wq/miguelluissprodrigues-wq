/**
 * The thirteen happenings of GAME_DESIGN C9: who and what takes part, where it may be, what is said, what it pays. Plain data; how each one goes is in `src/gameplay/activities/kinds/`.
 * Ids never change: a save refers to them. Texts are `[English, European Portuguese]`.
 *
 *   place    a rule of `src/gameplay/activities/places.js`; metres from the player
 *            `spread` `[right, ahead, size?]` of its things: they have to be out of sight as well
 *   people   role → `{ look: [preset, seed?, outfit?], name?, at: [right, ahead, face?, 'road'?] | 'in', seat? }` round the place; `extra`: may be missing when the tier has no more people
 *   cars     role → `{ type, color?, plate?, at: [right, ahead, face?], drive?, speed? }`, `speed` m/s that it has already
 *   wait     s until those concerned give up; `leave` m at which it is over for him
 *   foot     true: only while he is on foot, false: only at the wheel; `hours`, `dry`, `weight` 1; `quiet`: also during a mission
 *   met      an acquaintance who is made known by a good end
 */
const HALF = Math.PI / 2; const BACK = Math.PI;

export const HAPPENINGS = [
  {
    id: 'snatch', title: ['Stop, thief!', 'Agarra que é ladrão!'], foot: true, hours: [8, 23], weight: 1.3, wait: 45, leave: 150, pay: 45, met: 'celeste',
    place: { on: 'path', kinds: ['pavement', 'promenade', 'plaza'], from: 24, to: 75, room: 1.1 }, cars: {},
    people: { victim: { look: ['tourist'], name: ['A lady', 'Uma senhora'], at: [0, 0, 0] }, thief: { look: ['casual', 7, { hat: { kind: 'cap', color: 0x26292C } }], name: ['The thief', 'O ladrão'], at: [0.4, 4, 0] } },
    speed: 4.7, keep: 75,
    do: { catch: ['Catch the thief', 'Apanha o ladrão'], back: ['Give the bag back, or don\'t', 'Devolve a mala, ou não'] },
    use: { grab: 'Grab him|Agarrar', give: 'Give the bag back|Devolver a mala' },
    say: {
      cue: ['My bag! Stop him!', 'A minha mala! Agarrem-no!'], caught: ['All right, all right! Take it!', 'Está bem, está bem! Toma lá!'], thanks: ['Everything is in it! There are still decent people.', 'Está cá tudo! Ainda há gente decente.'],
      away: ['He\'s gone. My whole holiday was in there.', 'Fugiu. Levava lá as férias todas.'], kept: ['Hey! That\'s MY bag!', 'Eh! Essa mala é MINHA!'],
    },
    ends: { done: ['The bag is back where it belongs', 'A mala voltou à dona'], away: ['The thief got away', 'O ladrão escapou'], kept: ['You kept the bag. Somebody is phoning', 'Ficaste com a mala. Alguém está a telefonar'] },
  },
  {
    id: 'bump', title: ['A small bump', 'Um toquezinho'], weight: 1, wait: 115, leave: 170, pay: 60, met: 'toze',
    place: { on: 'lane', classes: ['secondary', 'tertiary', 'unclassified', 'residential'], straight: 24, from: 45, to: 130 },
    cars: { front: { type: 'hatch_a', at: [0, 3.1] }, rear: { type: 'sedan_a', at: [0, -1.9] } },
    people: { a: { look: ['business', 4], name: ['The one in front', 'O da frente'], at: [0, 2.6, -HALF] }, b: { look: ['casual', 11], name: ['The one behind', 'O de trás'], at: [0, 0.6, HALF] } },
    settle: 30, to: 'venue.bia_yard', par: 2.4,
    ask: ['He hit me! My car won\'t start, and I have to get to Bia\'s yard before she closes.', 'Ele bateu-me! O carro não pega e eu tenho de chegar à oficina da Bia antes de fechar.'],
    yes: ['Get in, I\'ll take you', 'Entra, eu levo-te'], no: ['Here, €30. Shake hands', 'Toma 30 €. Façam as pazes'],
    do: { seat: ['Stop beside your passenger', 'Encosta ao pé do teu passageiro'], ride: ['Drive to Bia\'s yard', 'Vai até à oficina da Bia'] },
    use: { ask: 'What happened?|O que foi?' },
    say: {
      cue: ['You were parked in the middle of the road!', 'Estavas parado no meio da estrada!'], back: ['I was BRAKING! It\'s a pedal, look it up!', 'Estava a TRAVAR! É um pedal, informa-te!'], calm: ['Well… it\'s only a bumper. Coffee?', 'Bom… é só um para-choques. Um café?'],
      go: ['To Bia\'s. And brake early, please.', 'Para a Bia. E trava cedo, por favor.'], thanks: ['You drive better than the other one. Everyone does.', 'Conduzes melhor do que o outro. Toda a gente conduz.'], late: ['She\'s closed. Well. Here\'s something for the petrol.', 'Já fechou. Enfim. Toma para a gasolina.'], stolen: ['That\'s my car! Now it really is an accident!', 'Esse carro é meu! Agora é que é um acidente!'],
    },
    ends: { done: ['Delivered to Bia\'s yard', 'Entregue na oficina da Bia'], settled: ['They shook hands. Your treat', 'Fizeram as pazes. Pagaste tu'], late: ['Too late for the yard', 'Tarde de mais para a oficina'], off: ['They drove off, still shouting', 'Foram-se embora, ainda aos gritos'], lost: ['You lost your passenger', 'Perdeste o passageiro'] },
  },
  {
    id: 'visitor', title: ['Before the sun goes', 'Antes que o sol se ponha'], hours: [15, 19.6], weight: 1.1, wait: 105, leave: 160, pay: 80, met: 'mirita',
    place: { on: 'path', kinds: ['pavement', 'promenade', 'plaza'], from: 35, to: 100, room: 1.1 }, cars: {},
    people: { guest: { look: ['tourist', 15], name: ['Visitor', 'Visitante'], at: [0, 0, HALF] } },
    to: 'meet.view_guia', par: 1.9,
    ask: ['Please, you have a car? The lighthouse at Guia, before sunset! I came three thousand kilometres.', 'Por favor, tem carro? O farol da Guia, antes do pôr do sol! Fiz três mil quilómetros.'],
    yes: ['We\'ll make it', 'Ainda lá chegamos'], no: ['Sorry, no', 'Desculpe, não posso'],
    do: { seat: ['Pull up beside the visitor in a car', 'Encosta o carro ao pé do visitante'], ride: ['Take the visitor to the Guia lighthouse', 'Leva o visitante ao farol da Guia'] },
    use: { ask: 'Hello?|Olá?' },
    say: {
      cue: ['Hello! Hello! Lighthouse? Anybody?', 'Olá! Olá! Farol? Alguém?'], go: ['Go, go! It is already orange!', 'Vamos, vamos! Já está laranja!'], thanks: ['Look! LOOK. Three thousand kilometres. Worth it.', 'Olhe! OLHE. Três mil quilómetros. Valeu a pena.'], late: ['Dark. Well. The lamp is also nice.', 'Escuro. Bom. A lâmpada também é bonita.'], no: ['I walk, then. How far can it be?', 'Então vou a pé. Será longe?'],
    },
    ends: { done: ['The sun waited for you both', 'O sol esperou por vocês'], late: ['The sun did not wait', 'O sol não esperou'], refused: ['The visitor sets off on foot', 'O visitante meteu-se a caminho a pé'], off: ['The visitor has found the bus', 'O visitante descobriu o autocarro'], lost: ['You lost your passenger', 'Perdeste o passageiro'] },
  },
  {
    id: 'crates', title: ['Fish on the road', 'Peixe na estrada'], hours: [6, 21], weight: 1, wait: 115, leave: 170, pay: 55, met: 'adelino',
    place: { spread: [[0, -2.2], [0, -7]], on: 'lane', classes: ['primary', 'secondary', 'tertiary'], straight: 24, from: 50, to: 140, prefer: 'Avenida Marginal' },
    cars: { van: { type: 'van_a', color: 0xF2F2EC, at: [0, 5] } }, people: { driver: { look: ['fisherman', 5], name: ['The driver', 'O motorista'], at: [0, -1.5, -HALF] } },
    crates: 4, breaks: 2, sack: 25,
    do: { load: ['Put the crates back into the van ({n} of {of})', 'Põe as caixas na carrinha ({n} de {of})'], into: ['Load the crate at the back of the van', 'Carrega a caixa na traseira da carrinha'] },
    use: { take: 'Pick up|Pegar', put: 'Load|Carregar' },
    say: {
      cue: ['My sea bass! Mind my sea bass!', 'Os meus robalos! Cuidado com os robalos!'], more: ['Careful, they bruise!', 'Cuidado, que se pisam!'], thanks: ['Not one lost. If you\'re ever at the fish quay, ask for Adelino.', 'Nem um perdido. Se fores ao cais, pergunta pelo Adelino.'],
      smash: ['That was a sea bass! It had a future!', 'Isso era um robalo! Tinha futuro!'], angry: ['Go! Go on! Haven\'t you done enough?', 'Vai! Vai-te embora! Ainda não chega?'],
    },
    ends: { done: ['Crates back in the van', 'Caixas de volta à carrinha'], smashed: ['Fish soup, all over the road', 'Caldeirada pela estrada fora'], off: ['He gathered them up himself', 'Apanhou-as ele mesmo'] },
  },
  {
    id: 'challenge', title: ['Lights', 'No sinal'], foot: false, weight: 1.2, wait: 50, leave: 220, pay: 100, stake: 50, met: 'gina',
    place: { on: 'behind', from: 45, to: 150 }, cars: { rival: { type: 'coupe_a', color: 0xC4632B, at: [0, 0], drive: true } }, people: {}, voice: ['Woman in the orange coupé', 'Mulher do coupé laranja'],
    length: [650, 1700], speed: 82,
    ask: ['Íris wants to know if you\'re worth the petrol. First one there takes a hundred. Lose, and it\'s fifty.', 'A Íris quer saber se vales a gasolina. Quem chegar primeiro leva cem. Se perderes, são cinquenta.'],
    yes: ['After you', 'Faz favor'], no: ['Not today', 'Hoje não'],
    do: { stop: ['The orange coupé wants a word: stand still', 'O coupé laranja quer falar contigo: encosta'], ready: ['Wait for it… {n}', 'Espera… {n}'], race: ['Be first at {place}', 'Chega primeiro: {place}'] },
    use: { ask: 'Window down|Baixar o vidro' },
    say: { cue: ['Hey! Maré! Is that thing on, or are you pushing it?', 'Eh! Maré! Isso está ligado ou vens a empurrar?'], go: ['Go!', 'Bora!'], won: ['Hm. I\'ll tell Íris. She won\'t like it.', 'Hum. Vou dizer à Íris. Não vai gostar.'], lost: ['Keep practising! Fifty, please.', 'Continua a treinar! Cinquenta, se faz favor.'], no: ['Thought so.', 'Já calculava.'] },
    ends: { won: ['First by a bumper', 'Primeiro, por um para-choques'], lost: ['Second of two', 'Segundo em dois'], refused: ['You let it go', 'Deixaste passar'], off: ['The coupé lost interest', 'O coupé perdeu o interesse'] },
  },
  {
    id: 'slip', title: ['Stuck on the slip', 'Presa na rampa'], hours: [6, 21], weight: 1.6, wait: 120, leave: 170, pay: 65, met: 'horacio',
    place: { spread: [[0, 3], [0, -3]], on: 'anchors', ids: ['meet.fish_quay', 'meet.deliver_marina', 'venue.boat_shed', 'meet.beach_conceicao', 'meet.beach_tamariz', 'meet.view_parede', 'meet.beach_avencas', 'meet.beach_guincho', 'meet.view_azarujinha', 'meet.drop_beach'], from: 30, to: 260, long: 11, wide: 2.6 },
    cars: {}, people: { fisher: { look: ['fisherman', 33], name: ['Fisherman', 'Pescador'], at: [2.4, 1, -HALF] } },
    pushes: 9, tow: 9,
    do: { help: ['Push the trailer, or tow it with a car', 'Empurra o atrelado, ou puxa-o com um carro'], tow: ['Pull it out, gently', 'Puxa devagar'], push: ['Heave! Again!', 'Força! Outra vez!'], way: ['Out of the water', 'Fora de água'] },
    use: { push: 'Push|Empurrar', hook: 'Hook on the trailer|Engatar o atrelado' },
    say: { cue: ['Somebody with a back! Or a bumper!', 'Alguém com costas! Ou com para-choques!'], heave: ['Heave! …Heave!', 'Força! …Força!'], thanks: ['She\'s out! There\'s always room in the shed for you. Ask for Horácio.', 'Já saiu! No barracão há sempre lugar para ti. Pergunta pelo Horácio.'], fast: ['Gently! It\'s a boat, not a kite!', 'Devagar! É um barco, não é um papagaio!'] },
    ends: { done: ['The boat is on dry land', 'O barco está em terra firme'], broken: ['The rope snapped', 'O cabo partiu-se'], off: ['He is waiting for the tide', 'Ficou à espera da maré'] },
  },
  {
    id: 'push', title: ['A push, please', 'Um empurrãozinho'], weight: 1.1, wait: 125, leave: 160, pay: 40, met: 'quim',
    place: { on: 'lane', classes: ['secondary', 'tertiary', 'unclassified', 'residential'], straight: 34, from: 45, to: 130 },
    cars: { car: { type: 'city_a', color: 0xE3C64A, at: [0, 0] } }, people: { driver: { look: ['oldMan', 8], name: ['The driver', 'O condutor'], at: 'in', seat: 0 } },
    metres: 11, speed: 1.9,
    do: { push: ['Push the car from behind', 'Empurra o carro por trás'], way: ['Until it starts', 'Até pegar'], stand: ['Get behind the car', 'Põe-te atrás do carro'] },
    use: { push: 'Put your shoulder to it|Meter ombro', rest: 'Let go|Largar' },
    say: { cue: ['Young man! It coughed, and then nothing!', 'Ó jovem! Tossiu, e depois nada!'], go: ['Push! I\'m steering! That is also work!', 'Empurra! Eu vou a guiar! Também dá trabalho!'], thanks: ['It lives! Quim will hear that it wasn\'t the battery.', 'Vive! O Quim vai saber que não era da bateria.'], hit: ['I said push, not RAM!', 'Eu disse empurrar, não era ABALROAR!'] },
    ends: { done: ['It coughs, it spits, it runs', 'Tosse, cospe e anda'], hit: ['That was no push', 'Aquilo não foi um empurrão'], off: ['He is calling his nephew', 'Vai telefonar ao sobrinho'], stolen: ['You pushed him out instead', 'Empurraste-o foi para fora'] },
  },
  {
    id: 'chase', title: ['Somebody else\'s chase', 'Perseguição alheia'], weight: 0.9, wait: 60, leave: 330, pay: 150, loot: 90, met: 'fatima',
    place: { on: 'through', straight: 32, from: 110, to: 210 }, cars: { runner: { type: 'suv_a', color: 0x2F4B3A, at: [0, 0], drive: true, speed: 13 }, patrol: { type: 'police_a', at: [0, -14], drive: true, speed: 13 } }, people: {}, voice: ['Police', 'Polícia'],
    do: { block: ['Block the green off-roader, or stay out of it', 'Trava o jipe verde, ou não te metas'], loot: ['Something fell out of the window', 'Caiu qualquer coisa da janela'] },
    use: { take: 'Pick up the bag|Apanhar o saco' },
    say: { cue: ['Green off-roader, pull over! NOW!', 'Jipe verde, encoste! JÁ!'], thanks: ['Good work. Unorthodox. But good.', 'Bom trabalho. Pouco ortodoxo. Mas bom.'], seen: ['You there! What have you got in that bag?', 'Você aí! O que leva nesse saco?'] },
    ends: { done: ['The runner is out of road', 'O fugitivo ficou sem estrada'], loot: ['Finders keepers', 'Achado não é roubado'], seen: ['Somebody saw you take it', 'Alguém te viu a levá-lo'], past: ['The sirens fade away', 'As sirenes perdem-se ao longe'] },
  },
  {
    id: 'wedding', title: ['The bride is waiting', 'A noiva está à espera'], hours: [10, 19], dry: true, weight: 1.2, wait: 125, leave: 170, pay: 140, met: 'amparo',
    place: { on: 'lane', classes: ['tertiary', 'unclassified', 'residential', 'secondary'], straight: 20, from: 45, to: 140 },
    cars: { car: { type: 'sedan_a', color: 0xF2F2EC, plate: 'AM-25-OR', at: [0, 0], free: true } },
    people: {
      bride: { look: ['evening', 64, { items: null, top: { kind: 'blouse', color: 0xFBFAF4 }, over: null, bottom: { kind: 'dress', color: 0xFBFAF4, length: 0.12, flare: 0.5 } }], name: ['The bride', 'A noiva'], at: [0, -1.4, -HALF] },
      groom: { look: ['business', 62, { over: { kind: 'blazer', color: 0x1D2330 }, bottom: { kind: 'trousers', color: 0x1D2330 } }], name: ['The groom', 'O noivo'], at: [0, 0.4, -HALF] },
    },
    goals: ['meet.view_bay', 'meet.estoril_gardens', 'meet.view_azarujinha', 'meet.monte_view', 'meet.view_guia', 'meet.view_pedra_do_sal', 'meet.boca'],
    ask: ['Our driver has eloped with the caterer! Take our car, take us to the photographs — and mind the dress.', 'O nosso motorista fugiu com a do catering! Pega no nosso carro, leva-nos às fotografias — e cuidado com o vestido.'],
    yes: ['Give me the keys', 'Dá cá as chaves'], no: ['Congratulations, no', 'Parabéns, mas não'],
    do: { seat: ['Get into the wedding car', 'Entra no carro dos noivos'], ride: ['Take the couple to {place}, gently', 'Leva os noivos, com jeito: {place}'], comfort: ['The dress', 'O vestido'] },
    use: { ask: 'Congratulations?|Parabéns?' },
    say: { cue: ['Can ANYBODY here drive a car?', 'ALGUÉM aqui sabe conduzir?'], go: ['No kerbs. I mean it. No kerbs.', 'Nada de passeios. A sério. Nada de passeios.'], rough: ['My HAIR!', 'O meu CABELO!'], thanks: ['Not a crease! You\'re in the photographs.', 'Nem uma ruga! Ficas nas fotografias.'], poor: ['We\'re here. The dress isn\'t what it was.', 'Chegámos. O vestido é que já não é o mesmo.'], no: ['We\'ll walk down the road, then. As planned.', 'Então vamos estrada fora. Como previsto.'] },
    ends: { done: ['Just married, just in time', 'Casados e a horas'], poor: ['Married, slightly shaken', 'Casados, um pouco abalados'], refused: ['They are asking the next one', 'Já estão a perguntar a outro'], off: ['The bride drives herself', 'Conduz a noiva'], lost: ['You lost the couple', 'Perdeste os noivos'], stolen: ['You drove off with a wedding car', 'Fugiste com o carro dos noivos'] },
  },
  {
    id: 'busker', title: ['Fast fingers', 'Dedos leves'], foot: true, hours: [10, 24], dry: true, quiet: true, weight: 1.1, wait: 110, leave: 130, pay: 50, tip: 5, met: 'joca',
    place: { spread: [[0.2, 1.1]], on: 'path', kinds: ['pavement', 'promenade', 'plaza'], from: 28, to: 90, room: 1.9 }, cars: {},
    people: { player: { look: ['casual', 44, { hat: { kind: 'straw', color: 0xC9B27A } }], name: ['The busker', 'O músico'], at: [0, 0, 0] }, one: { look: ['tourist', 3], at: [-1.7, 3, BACK] }, two: { look: ['casual', 26], at: [1.7, 3, BACK] }, three: { look: ['oldMan', 5], at: [0, 3.7, BACK], extra: true } },
    do: { watch: ['One of the listeners is working. Which one?', 'Um dos ouvintes está a trabalhar. Qual?'], chase: ['Catch the pickpocket', 'Apanha o carteirista'] },
    use: { tip: 'Tip him €5|Dar 5 €', hold: 'Hold this one|Segurar este', grab: 'Grab him|Agarrar' },
    say: {
      cue: ['This one is for everyone who still has a wallet.', 'Esta é para quem ainda tem carteira.'], hint: ['Thanks. Between us: real music lovers keep still.', 'Obrigado. Cá entre nós: quem gosta de música está quieto.'], caught: ['I was only holding it for him!', 'Estava só a segurar-lha!'], thanks: ['Ladies and gentlemen, the percussion!', 'Minhas senhoras e meus senhores, a percussão!'],
      wrong: ['Excuse me? I am listening to the MUSIC.', 'Desculpe? Eu estou a ouvir a MÚSICA.'], away: ['And there goes my best customer. With your wallet.', 'E lá vai o meu melhor cliente. Com a carteira de alguém.'],
    },
    ends: { done: ['The wallets are back, the hat is full', 'As carteiras voltaram e o chapéu encheu'], wrong: ['Wrong one. The show is over', 'Não era esse. Acabou o concerto'], away: ['The pickpocket got away', 'O carteirista escapou'], off: ['The last song is over', 'Acabou a última música'] },
  },
  {
    id: 'film', title: ['Quiet on set', 'Silêncio, a gravar'], hours: [8, 20], dry: true, weight: 1.1, wait: 150, leave: 230, pay: 130, met: 'leonor',
    place: { spread: [[4, -1.5], [2.5, 1.5]], on: 'lane', classes: ['tertiary', 'unclassified', 'residential', 'secondary'], straight: 90, from: 60, to: 190 },
    cars: {}, people: { director: { look: ['evening', 18, { hat: { kind: 'beret', color: 0x7B2B26 } }], name: ['The director', 'A realizadora'], at: [0, 1.5, -HALF] }, camera: { look: ['worker', 25], at: [0, -1.5, -HALF] } },
    fast: 50, run: 38, room: 34, cones: 6,
    ask: ['The stuntman has a cold. Past the camera at fifty, not a kilometre less, then stop before the last cones. Can you?', 'O duplo está constipado. Passa pela câmara a cinquenta, nem um quilómetro a menos, e para antes dos últimos cones. És capaz?'],
    yes: ['Action', 'Ação'], no: ['I have a cold, too', 'Também estou constipado'],
    do: { car: ['Bring a car to the start', 'Traz um carro para a partida'], start: ['Line up at the start and stop', 'Vai para a partida e imobiliza-te'], go: ['Pass the camera at {n} km/h or more', 'Passa pela câmara a {n} km/h ou mais'], stop: ['Now stop before the cones!', 'Agora para antes dos cones!'] },
    use: { ask: 'What are you filming?|O que estão a filmar?' },
    say: { cue: ['Quiet! …Who is parking? WHO IS PARKING?', 'Silêncio! …Quem é que está a estacionar? QUEM?'], ready: ['Camera… and… ACTION!', 'Câmara… e… AÇÃO!'], slow: ['Slower than my grandmother! Again!', 'Mais devagar do que a minha avó! Outra vez!'], thanks: ['CUT! Beautiful! Nobody will see it, it\'s an art film.', 'CORTA! Lindo! Ninguém vai ver, é cinema de autor.'], ruin: ['You\'re IN THE SHOT!', 'Estás DENTRO DO PLANO!'], no: ['Artists. Never when you need one.', 'Artistas. Nunca quando fazem falta.'], over: ['My cones! They were insured, luckily. Out!', 'Os meus cones! Estavam no seguro, por sorte. Rua!'] },
    ends: { done: ['In the can', 'Está gravado'], ruined: ['You ruined the take', 'Estragaste a cena'], failed: ['They will use a drawing', 'Vão usar um desenho'], refused: ['They are looking for another stuntman', 'Estão à procura de outro duplo'], off: ['The light is gone, and so are they', 'Foi-se a luz, e eles também'] },
  },
  {
    id: 'market', title: ['Market morning', 'Manhã de mercado'], hours: [7, 13.5], dry: true, quiet: true, weight: 1.6, wait: 200, leave: 140, pay: 30, met: 'zulmira',
    place: { spread: [[-1.2, 0, 1.5], [1.9, 0.1, 1.5], [-2.7, -0.6]], on: 'anchors', ids: ['meet.deliver_market', 'meet.oldtown_square', 'meet.view_bay', 'meet.alcabideche_square', 'meet.drop_square', 'meet.deliver_alapraia', 'meet.estoril_gardens', 'meet.deliver_livramento'], from: 26, to: 260, room: 3.2 },
    cars: {}, people: { seller: { look: ['oldLady', 21, { apron: { color: 0x4F6048, bib: true } }], name: ['Stallholder', 'Vendedora'], at: [-1.2, -1.5, 0] }, other: { look: ['worker', 31], at: [2, -1.4, 0], extra: true }, buyer: { look: ['tourist', 31], at: [-1.2, 1.6, BACK], extra: true } },
    crates: 3, price: 3,
    do: { carry: ['Carry the crates to the stall ({n} of {of})', 'Leva as caixas para a banca ({n} de {of})'], put: ['Put the crate down by the stall', 'Pousa a caixa ao pé da banca'] },
    use: { buy: 'Buy a peach, €3|Comprar um pêssego, 3 €', take: 'Pick up|Pegar', put: 'Put down|Pousar' },
    say: { cue: ['Peaches! Peaches like in the old days!', 'Pêssego! Pêssego como antigamente!'], help: ['My crates are over there and my knees are here.', 'As caixas estão ali e os meus joelhos estão aqui.'], bought: ['Over the sink, love. They drip.', 'Por cima do lava-loiça, filho. Pingam.'], thanks: ['Strong and handsome. Well, strong. Tell Zulmira I sent you.', 'Forte e bonito. Bom, forte. Diz à Zulmira que vais da minha parte.'], poor: ['Three euros, love. Not a smile.', 'Três euros, filho. Não é um sorriso.'] },
    ends: { done: ['Every crate at its stall', 'Todas as caixas na banca'], bought: ['A peach a day', 'Um pêssego por dia'], off: ['The market packs up', 'O mercado arruma as tralhas'] },
  },
  {
    id: 'fireworks', title: ['Fire over the bay', 'Fogo na baía'], hours: [21.6, 1], dry: true, quiet: true, weight: 2.4, wait: 110, leave: 420, pay: 30, met: 'caldas',
    place: { spread: [[5.5, 1.5]], on: 'anchors', ids: ['meet.view_bay', 'meet.beach_conceicao', 'meet.view_marina', 'meet.fish_quay', 'meet.beach_tamariz', 'meet.view_azarujinha', 'meet.beach_avencas', 'meet.view_parede', 'meet.boca'], from: 25, to: 330, room: 1.1 },
    cars: {}, people: { master: { look: ['worker', 14, { hat: { kind: 'hardhat', color: 0xD9A441 } }], name: ['The fireworks man', 'O fogueteiro'], at: [0, 0, 0] }, one: { look: ['evening', 24], at: [-2.4, 1.6, 0], extra: true }, two: { look: ['casual', 55], at: [2.4, 1.6, 0], extra: true } },
    show: 75, near: 60,
    do: { watch: ['Watch the fireworks, or lend a hand', 'Vê o fogo, ou dá uma ajuda'], light: ['Light the last battery', 'Acende a última bateria'] },
    use: { light: 'Light the finale|Acender o final' },
    say: { cue: ['Stand back! …Further! …That\'s Spain. Good.', 'Para trás! …Mais! …Já é Espanha. Está bom.'], dud: ['The last battery is sulking. You\'ve got younger legs: light it!', 'A última bateria amuou. Tu que tens boas pernas: acende-a!'], thanks: ['THAT is a full stop! Here, for the match.', 'ISTO é que é um ponto final! Toma, pelo fósforo.'], end: ['And that\'s that. Same time next summer.', 'E pronto. À mesma hora para o ano.'] },
    ends: { done: ['You lit the last one', 'Foste tu que acendeste a última'], watched: ['Applause all round the bay', 'Aplausos à volta da baía'], dud: ['The last battery stayed dark', 'A última bateria ficou às escuras'] },
  },
];
