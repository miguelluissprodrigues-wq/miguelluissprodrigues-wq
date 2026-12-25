/**
 * Twenty invented locals (GAME_DESIGN C9): who they are, where and when they are about, their lines, the favours they ask, what knowing them gives. Plain data.
 * Ids of people and favours never change: a save refers to them. Texts are `[English, European Portuguese]`; `src/gameplay/activities/words.js` registers them.
 *
 *   at      `{ anchor, right?, ahead? }` in the frame of a public anchor; the nearest clear public ground from there
 *   hours   `[from, to)` of the game clock, over midnight when from > to; none: always
 *   look    `[preset, seed, outfit?]` of `characters`
 *   gives   a perk of `src/gameplay/activities/perks.js`, from the second favour on
 *   favour  `{ id, do, …, pay, ask, thanks }`; `do`: a verb of `src/gameplay/activities/verbs.js`:
 *           deliver { item, to, par? } · drive { to, par? } · follow { who, to } · find { item, at, r } · time { to, par } · bring { types, least? }
 *           `par`: factor on the time that the streets take, plus half a minute; none: no hurry
 */
const at = (anchor, right = 0, ahead = 0) => ({ anchor, right, ahead });

export const ACQUAINTANCES = [
  {
    id: 'celeste', name: 'Celeste', role: ['flower seller', 'florista'], look: ['oldLady', 11, { items: ['bag'] }], at: at('meet.station', 12, 5), hours: [8, 21], gives: 'news',
    hello: ['Carnations, love? No? Then lend me your legs.', 'Cravos, filho? Não? Então empresta-me as pernas.'], again: ['There he is. The flowers asked after you.', 'Cá está ele. As flores perguntaram por ti.'],
    favours: [
      { id: 'wreath', do: 'deliver', item: 'flowers', to: 'meet.oldtown_square', pay: 25, ask: ['A bouquet for the old square. The lady pays, the lady waits, the lady complains.', 'Um ramo para a praça velha. A senhora paga, a senhora espera, a senhora queixa-se.'], thanks: ['She complained? Good. She liked them.', 'Queixou-se? Ótimo. Gostou.'] },
      { id: 'late', do: 'deliver', item: 'flowers', to: 'meet.estoril_gardens', par: 2, pay: 55, ask: ['Anniversary, Estoril gardens, and he forgot until now. Run.', 'Aniversário, jardins do Estoril, e ele só agora se lembrou. Corre.'], thanks: ['You saved a marriage. Or prolonged it.', 'Salvaste um casamento. Ou prolongaste-o.'] },
      { id: 'cat', do: 'find', item: 'basket', at: 'meet.view_bay', r: 45, pay: 40, ask: ['I left my basket by the bay. Wicker, older than you.', 'Deixei a cesta ao pé da baía. De vime, mais velha do que tu.'], thanks: ['My mother carried that basket. Thank you.', 'Essa cesta era da minha mãe. Obrigada.'] },
    ],
  },
  {
    id: 'adelino', name: 'Adelino', role: ['boatman', 'barqueiro'], look: ['fisherman', 23], at: at('meet.fish_quay', -9, 6), hours: [5, 24], gives: 'boat',
    hello: ['Maré\'s boy. You row like him or drive like him?', 'O rapaz do Maré. Remas como ele ou conduzes como ele?'], again: ['Sea\'s flat. Suspicious.', 'O mar está chão. Desconfio.'],
    favours: [
      { id: 'part', do: 'deliver', item: 'parcel', to: 'venue.boat_shed', pay: 30, ask: ['A pump for the boat shed. It leaks less than the boat.', 'Uma bomba para o estaleiro. Verte menos do que o barco.'], thanks: ['She floats. Mostly.', 'Já flutua. Quase toda.'] },
      { id: 'tide', do: 'time', to: 'meet.view_marina', par: 1.7, pay: 40, ask: ['Tell the lad at the marina to hold the mooring. Before the tide turns.', 'Diz ao moço da marina que segure a amarra. Antes de a maré virar.'], thanks: ['Tide turned a minute later. You\'ve got sea sense.', 'A maré virou um minuto depois. Tens faro de mar.'] },
    ],
  },
  {
    id: 'fatima', name: 'Fátima', role: ['taxi driver', 'taxista'], look: ['business', 31, { over: null, glasses: { kind: 'sun', color: 0x222222 } }], at: at('activity.taxi_bay', 5, 4), gives: 'patrols',
    hello: ['Taxi\'s broken, tongue isn\'t. Sit down.', 'O táxi está avariado, a língua não. Senta-te.'], again: ['I hear every radio in this town. Every one.', 'Eu ouço todos os rádios desta terra. Todos.'],
    favours: [
      { id: 'fare', do: 'drive', to: 'activity.taxi_estoril', par: 2.2, pay: 60, ask: ['I\'ve a fare in Estoril and no cab. You drive, I\'ll criticise.', 'Tenho um serviço no Estoril e não tenho carro. Tu conduzes, eu critico.'], thanks: ['You brake late. I like it.', 'Travas tarde. Gosto.'] },
      { id: 'cab', do: 'bring', types: ['taxi_a', 'sedan_a'], pay: 120, ask: ['Get me any saloon that runs. I\'ll paint the rest.', 'Arranja-me uma berlina que ande. O resto pinto eu.'], thanks: ['I won\'t ask whose it was. Whose was it?', 'Não pergunto de quem era. De quem era?'] },
      { id: 'cheat', do: 'follow', who: 'business', to: 'meet.oldtown_square', pay: 70, ask: ['That one left without paying. Don\'t touch him, just see where he goes.', 'Aquele saiu sem pagar. Não lhe toques, vê só para onde vai.'], thanks: ['The square? Ha. My cousin has the café there.', 'A praça? Ah. O café de lá é do meu primo.'] },
    ],
  },
  {
    id: 'joca', name: 'Joca', role: ['surf teacher', 'professor de surf'], look: ['beach', 9, { top: { kind: 'tank', color: 0x2E8A8F } }], at: at('meet.beach_conceicao', 4, 4), hours: [9, 20], gives: 'news',
    hello: ['No waves, no pupils, no lunch. You?', 'Sem ondas, sem alunos, sem almoço. E tu?'], again: ['Swell on Thursday. Or never.', 'Quinta há ondulação. Ou nunca.'],
    favours: [
      { id: 'wax', do: 'find', item: 'bag', at: 'meet.beach_tamariz', r: 40, pay: 35, ask: ['Left my bag near Tamariz. Wax, keys, dignity.', 'Deixei o saco no Tamariz. Cera, chaves, dignidade.'], thanks: ['Everything\'s here. Except the dignity.', 'Está cá tudo. Menos a dignidade.'] },
      { id: 'lift', do: 'drive', to: 'meet.beach_guincho', par: 1.9, pay: 90, ask: ['Guincho\'s firing. My van isn\'t. Go, go!', 'O Guincho está a dar. A minha carrinha não. Bora!'], thanks: ['Look at that! Look at THAT!', 'Olha para aquilo! Olha para AQUILO!'] },
    ],
  },
  {
    id: 'odete', name: 'Odete', role: ['pastry cook', 'pasteleira'], look: ['waiter', 42], at: at('meet.oldtown_square', 7, -4), hours: [7, 24], gives: 'meal',
    hello: ['Thin as a rail. Doesn\'t your aunt feed you?', 'Magro que nem um cão. A tua tia não te dá de comer?'], again: ['Just out of the oven. Blow first.', 'Acabados de sair do forno. Sopra primeiro.'],
    favours: [
      { id: 'tray', do: 'deliver', item: 'box', to: 'meet.station', par: 2.2, pay: 30, ask: ['Two dozen tarts for the station, while they\'re warm.', 'Duas dúzias de pastéis para a estação, enquanto estão quentes.'], thanks: ['Only one missing. That\'s your fee.', 'Só falta um. É a tua comissão.'] },
      { id: 'cinnamon', do: 'time', to: 'meet.deliver_market', par: 1.7, pay: 35, ask: ['The market shuts and I\'m out of cinnamon. Fly.', 'A praça vai fechar e eu sem canela. Voa.'], thanks: ['Without cinnamon it\'s just custard.', 'Sem canela é só creme.'] },
      { id: 'recipe', do: 'follow', who: 'waiter', to: 'meet.view_bay', pay: 60, ask: ['My helper sells my recipe to somebody. Find out where.', 'O meu ajudante anda a vender-me a receita. Descobre onde.'], thanks: ['By the bay! I\'ll give him the wrong oven time.', 'Na baía! Vou dar-lhe o tempo de forno errado.'] },
    ],
  },
  {
    id: 'ruivo', name: 'Ruivo', role: ['car painter', 'pintor de carros'], look: ['mechanic', 17, { hat: { kind: 'cap', color: 0xC4683F } }], at: at('venue.spray_east', 9, 6), hours: [8, 23], gives: 'spray',
    hello: ['Colour is a question of who\'s asking.', 'A cor depende de quem pergunta.'], again: ['What colour were you never here in?', 'De que cor é que tu nunca cá estiveste?'],
    favours: [
      { id: 'tins', do: 'deliver', item: 'parcel', to: 'meet.drop_square', pay: 30, ask: ['A tin of blue for São João. Not police blue. Nearly.', 'Uma lata de azul para São João. Não é azul-polícia. Quase.'], thanks: ['Nobody asked? Perfect customer.', 'Ninguém perguntou? Cliente perfeito.'] },
      { id: 'canvas', do: 'bring', types: ['van_a', 'pickup_a'], pay: 140, ask: ['Bring me a van to practise on. A big, boring one.', 'Traz-me uma carrinha para praticar. Grande e sem graça.'], thanks: ['A blank page with wheels.', 'Uma folha em branco com rodas.'] },
    ],
  },
  {
    id: 'amparo', name: 'Amparo', role: ['retired croupier', 'crupiê reformada'], look: ['evening', 60], at: at('meet.estoril_gardens', 6, 4), hours: [15, 2], gives: 'casino',
    hello: ['Thirty years I watched hands. Yours are honest. Pity.', 'Trinta anos a ver mãos. As tuas são honestas. Pena.'], again: ['The house always wins. I had shares.', 'A casa ganha sempre. Eu tinha ações.'],
    favours: [
      { id: 'home', do: 'drive', to: 'meet.monte_view', pay: 45, ask: ['Take me up to Monte Estoril. Slowly, I am wearing heels.', 'Leva-me ao Monte Estoril. Devagar, que venho de saltos.'], thanks: ['A gentleman. They\'re out of print.', 'Um cavalheiro. Já não se fabricam.'] },
      { id: 'mark', do: 'follow', who: 'evening', to: 'meet.beach_tamariz', pay: 80, ask: ['He counts cards, I count him. Where does he go after?', 'Ele conta as cartas, eu conto com ele. Para onde vai depois?'], thanks: ['To the beach, to count waves. Harmless.', 'Para a praia, contar ondas. Inofensivo.'] },
      { id: 'chip', do: 'find', item: 'box', at: 'meet.estoril_gardens', r: 50, pay: 60, ask: ['My box of souvenirs fell out somewhere in these gardens.', 'A minha caixa de recordações caiu algures nestes jardins.'], thanks: ['One chip for every fool. I keep one free.', 'Uma ficha por cada tolo. Guardo uma livre.'] },
    ],
  },
  {
    id: 'valdemar', name: 'Valdemar', role: ['car-park attendant', 'guarda do parque'], look: ['hivis', 29], at: at('meet.vans_1', 5, 5), hours: [7, 1], gives: 'garage',
    hello: ['Little to the left. Little more. Stop. Where\'s your car?', 'Mais à esquerda. Mais um bocadinho. Aí. E o carro?'], again: ['I never forget a car. People, yes.', 'Nunca esqueço um carro. Pessoas, sim.'],
    favours: [
      { id: 'keys', do: 'find', item: 'keys', at: 'meet.sprint_start', r: 35, pay: 30, ask: ['A whole ring of keys, lost by the seafront car park. Not a word to anyone.', 'Um molho de chaves, perdido no parque da marginal. Nem uma palavra.'], thanks: ['Forty keys, forty heart attacks. Thanks.', 'Quarenta chaves, quarenta enfartes. Obrigado.'] },
      { id: 'small', do: 'bring', types: ['city_a', 'tuk_a', 'scooter_a'], pay: 90, ask: ['I have one tiny space left. Bring me something tiny.', 'Só me resta um lugarzinho. Traz-me uma coisa pequenina.'], thanks: ['In! With a finger to spare.', 'Entrou! E sobra um dedo.'] },
    ],
  },
  {
    id: 'zulmira', name: 'Zulmira', role: ['greengrocer', 'hortaliceira'], look: ['oldLady', 37, { hat: { kind: 'scarf', color: 0x8E2F2A } }], at: at('meet.deliver_market', 6, 5), hours: [6, 15], gives: 'meal',
    hello: ['Don\'t squeeze the peaches. Squeeze the lemons.', 'Não apertes os pêssegos. Aperta os limões.'], again: ['Eat something green for once.', 'Come uma coisa verde, para variar.'],
    favours: [
      { id: 'oranges', do: 'deliver', item: 'crate', to: 'venue.nortada', pay: 30, ask: ['Oranges for your aunt\'s kiosk. She owes me for the last ones.', 'Laranjas para o quiosque da tua tia. Ainda me deve as últimas.'], thanks: ['Did she pay? No. Family.', 'Pagou? Não. Família.'] },
      { id: 'scale', do: 'time', to: 'meet.station', par: 1.7, pay: 40, ask: ['My sister\'s train leaves and she forgot her purse. Quick!', 'O comboio da minha irmã vai partir e ela esqueceu-se da carteira. Depressa!'], thanks: ['She waved? She never waves.', 'Acenou? Ela nunca acena.'] },
    ],
  },
  {
    id: 'toze', name: 'Tó Zé', role: ['tow-truck man', 'homem do reboque'], look: ['worker', 44], at: at('meet.deliver_juso', 5, 5), gives: 'tow',
    hello: ['You break it, I tow it.', 'Tu partes, eu vou buscar.'], again: ['Still driving? I lost a bet.', 'Ainda conduzes? Perdi uma aposta.'],
    favours: [
      { id: 'hook', do: 'deliver', item: 'parcel', to: 'meet.vans_3', pay: 45, ask: ['Hook and strap for a colleague at Birre. He\'s holding a bus with his back.', 'Gancho e cinta para um colega em Birre. Está a segurar um autocarro às costas.'], thanks: ['His back says thanks.', 'As costas dele agradecem.'] },
      { id: 'classic', do: 'bring', types: ['classic_a', 'coupe_a'], least: 0.7, pay: 200, ask: ['There\'s a buyer for something pretty. No scratches, or he cries.', 'Há comprador para uma coisa bonita. Sem riscos, senão ele chora.'], thanks: ['Oh, she\'s lovely. I might cry.', 'Ai, que linda. Ainda choro eu.'] },
    ],
  },
  {
    id: 'ines', name: 'Inês', role: ['paramedic', 'paramédica'], look: ['paramedic', 12], at: at('respawn.hospital', 6, 4), gives: 'patch',
    hello: ['Off duty. Unless you\'re bleeding. Are you bleeding?', 'Estou de folga. A não ser que sangres. Estás a sangrar?'], again: ['On your feet. That\'s already a good day.', 'De pé. Já é um bom dia.'],
    favours: [
      { id: 'kit', do: 'deliver', item: 'parcel', to: 'activity.taxi_alcabideche', par: 1.9, pay: 50, ask: ['Insulin for a man at Alcabideche. The ambulances are all out.', 'Insulina para um senhor em Alcabideche. As ambulâncias estão todas na rua.'], thanks: ['He\'s fine, and he\'s rude. That\'s fine, too.', 'Está bem, e está malcriado. Também é bom sinal.'] },
      { id: 'shift', do: 'drive', to: 'meet.alcabideche_square', par: 1.8, pay: 40, ask: ['My shift starts now and my bike has no chain.', 'O meu turno começa agora e a bicicleta está sem corrente.'], thanks: ['On time. Nobody will believe it.', 'A horas. Ninguém vai acreditar.'] },
      { id: 'boots', do: 'find', item: 'bag', at: 'meet.alcabideche_square', r: 40, pay: 40, ask: ['Somebody left my emergency bag round the square at Alcabideche.', 'Alguém deixou o meu saco de urgência perto do largo de Alcabideche.'], thanks: ['All there. Even the sandwich.', 'Está tudo. Até a sandes.'] },
    ],
  },
  {
    id: 'baltazar', name: 'Baltazar', role: ['retired security guard', 'segurança reformado'], look: ['oldMan', 19], at: at('meet.boca', 8, 5), hours: [9, 22], gives: 'vest',
    hello: ['Forty years guarding a door. Nobody ever told me what was behind it.', 'Quarenta anos a guardar uma porta. Nunca me disseram o que havia atrás.'], again: ['The sea shouts here so I don\'t have to.', 'Aqui grita o mar, escuso eu.'],
    favours: [
      { id: 'thermos', do: 'deliver', item: 'box', to: 'meet.deliver_marina', pay: 30, ask: ['My old colleague at the marina still works nights. Take him his supper.', 'O meu velho colega da marina ainda faz noites. Leva-lhe a ceia.'], thanks: ['He ate it? Then he\'s alive. Good.', 'Comeu? Então está vivo. Ainda bem.'] },
      { id: 'shadow', do: 'follow', who: 'casual', to: 'meet.deliver_marina', pay: 75, ask: ['That fellow photographs locks. Old habits: follow him, don\'t be seen.', 'Aquele fotografa fechaduras. Velhos hábitos: segue-o e que não te veja.'], thanks: ['A locksmith? Hm. A very keen one.', 'Um serralheiro? Hum. Muito dedicado.'] },
    ],
  },
  {
    id: 'mirita', name: 'Mirita', role: ['tour guide', 'guia turística'], look: ['tourist', 7, { hat: { kind: 'straw', color: 0xE8D9A8 } }], at: at('meet.view_bay', 6, 4), hours: [9, 20], gives: 'news',
    hello: ['On your left, history. On your right, ice cream.', 'À esquerda, história. À direita, gelados.'], again: ['I\'ve lost a group. Again. They\'ll turn up.', 'Perdi um grupo. Outra vez. Hão de aparecer.'],
    favours: [
      { id: 'umbrella', do: 'find', item: 'umbrella', at: 'meet.view_marina', r: 40, pay: 30, ask: ['Without my yellow umbrella nobody follows me. It\'s somewhere by the marina.', 'Sem o meu guarda-chuva amarelo ninguém me segue. Ficou algures na marina.'], thanks: ['Follow me! See? It works.', 'Sigam-me! Vês? Funciona.'] },
      { id: 'straggler', do: 'time', to: 'meet.boca', par: 1.8, pay: 45, ask: ['Two of mine wait at Boca do Inferno. Tell them the bus is real, and leaving.', 'Dois dos meus estão na Boca do Inferno. Diz-lhes que o autocarro existe e vai partir.'], thanks: ['They\'d gone native. You brought them back.', 'Já eram da terra. Trouxeste-os de volta.'] },
      { id: 'tour', do: 'drive', to: 'meet.view_guia', pay: 70, ask: ['Drive me to Guia. I must rehearse the lighthouse.', 'Leva-me à Guia. Tenho de ensaiar o farol.'], thanks: ['"Built in fifteen-hundred-and-something." Perfect.', '"Construído em mil quinhentos e tal." Perfeito.'] },
    ],
  },
  {
    id: 'caldas', name: 'Caldas', role: ['radio amateur', 'radioamador'], look: ['oldMan', 63, { hat: { kind: 'bucket', color: 0x7A7A55 } }], at: at('meet.view_guia', 5, 4), hours: [10, 24], gives: 'patrols',
    hello: ['Shh. That\'s Greenland. Or the baker.', 'Chiu. É a Gronelândia. Ou o padeiro.'], again: ['The ether says you\'ve been busy.', 'O éter diz que tens andado ocupado.'],
    favours: [
      { id: 'valve', do: 'deliver', item: 'parcel', to: 'meet.view_raso', pay: 55, ask: ['A valve for my friend at Cabo Raso. Hold it like an egg.', 'Uma válvula para o meu amigo do Cabo Raso. Trata-a como um ovo.'], thanks: ['I can hear him! He\'s complaining. Wonderful.', 'Já o ouço! Está a queixar-se. Maravilha.'] },
      { id: 'aerial', do: 'find', item: 'parcel', at: 'meet.boca', r: 55, pay: 45, ask: ['The wind took my aerial towards Boca do Inferno.', 'O vento levou-me a antena para os lados da Boca do Inferno.'], thanks: ['Bent. It suits her.', 'Torta. Fica-lhe bem.'] },
    ],
  },
  {
    id: 'gina', name: 'Gina', role: ['tuner', 'preparadora de carros'], look: ['biker', 29, { hat: null }], at: at('meet.sprint_start', 6, 5), hours: [17, 4], gives: 'race',
    hello: ['Íris says you\'re quick. Íris says a lot.', 'A Íris diz que és rápido. A Íris diz muita coisa.'], again: ['Did you hear that? Fourth gear is lying to you.', 'Ouviste? A quarta está a mentir-te.'],
    favours: [
      { id: 'plugs', do: 'deliver', item: 'parcel', to: 'meet.sprint_finish', par: 1.35, pay: 80, ask: ['Plugs to São João. The clock is part of the job.', 'Velas para São João. O relógio faz parte do serviço.'], thanks: ['Hm. Not slow.', 'Hum. Lento não és.'] },
      { id: 'coupe', do: 'bring', types: ['coupe_a', 'super_a', 'moto_a'], least: 0.6, pay: 220, ask: ['I need something fast to listen to. Bring it whole.', 'Preciso de uma coisa rápida para escutar. Trá-la inteira.'], thanks: ['Hello, beautiful. Not you.', 'Olá, linda. Não é contigo.'] },
    ],
  },
  {
    id: 'horacio', name: 'Horácio', role: ['boat-shed keeper', 'guarda do estaleiro'], look: ['worker', 55, { hat: { kind: 'flatcap', color: 0x4A4A46 } }], at: at('venue.boat_shed', 10, 7), gives: 'hide',
    hello: ['A shed has two uses. Boats is one.', 'Um barracão serve para duas coisas. Barcos é uma.'], again: ['Nobody\'s here. I\'m not even here.', 'Não está cá ninguém. Nem eu cá estou.'],
    favours: [
      { id: 'padlock', do: 'deliver', item: 'parcel', to: 'meet.fish_quay', pay: 30, ask: ['The old padlock goes back to the fish quay. No questions, it\'s a padlock.', 'O cadeado velho volta para o cais. Sem perguntas, é um cadeado.'], thanks: ['Closed is closed.', 'Fechado é fechado.'] },
      { id: 'van', do: 'bring', types: ['van_a', 'minibus_a', 'pickup_a'], pay: 130, ask: ['Something tall enough to carry a mast. Don\'t tell me more.', 'Uma coisa alta que leve um mastro. Não me contes mais nada.'], thanks: ['Fits. I saw nothing.', 'Cabe. Não vi nada.'] },
    ],
  },
  {
    id: 'leonor', name: 'Leonor', role: ['student reporter', 'estudante de jornalismo'], look: ['casual', 14, { glasses: { kind: 'clear', color: 0x222222 } }], at: at('meet.sao_pedro_station', 6, 4), hours: [9, 23], gives: 'news',
    hello: ['Off the record: what\'s going on in this town?', 'Em off: o que é que se passa nesta terra?'], again: ['I have three sources. You\'re the good one.', 'Tenho três fontes. Tu és a boa.'],
    favours: [
      { id: 'source', do: 'follow', who: 'business', to: 'meet.view_pedra_do_sal', pay: 80, ask: ['He works for Quintela. I want to know whom he meets. Quietly.', 'Trabalha para o Quintela. Quero saber com quem se encontra. Sem barulho.'], thanks: ['Nobody? He walks alone? That\'s a headline, too.', 'Ninguém? Passeia sozinho? Também dá título.'] },
      { id: 'deadline', do: 'time', to: 'meet.drop_square', par: 1.6, pay: 50, ask: ['The printer closes in minutes. Take the pages!', 'A tipografia fecha daqui a minutos. Leva as páginas!'], thanks: ['Page five! Next to the horoscope!', 'Página cinco! Ao lado do horóscopo!'] },
      { id: 'recorder', do: 'find', item: 'recorder', at: 'meet.view_parede', r: 45, pay: 45, ask: ['I dropped my recorder on the cliff at Parede. Very small, very important.', 'Deixei cair o gravador na arriba da Parede. Muito pequeno, muito importante.'], thanks: ['Two hours of waves and one confession.', 'Duas horas de ondas e uma confissão.'] },
    ],
  },
  {
    id: 'quim', name: 'Quim', role: ['scooter man', 'homem das motas'], look: ['mechanic', 33], at: at('meet.deliver_parede', 5, 4), hours: [8, 22], gives: 'garage',
    hello: ['Two wheels, half the trouble. Half the seats, too.', 'Duas rodas, metade dos problemas. E metade dos lugares.'], again: ['Chain, oil, coffee. In that order.', 'Corrente, óleo, café. Por esta ordem.'],
    favours: [
      { id: 'scooter', do: 'bring', types: ['scooter_a', 'moto_a'], pay: 80, ask: ['Bring me a scooter. Any. I have an engine without a home.', 'Traz-me uma mota. Qualquer uma. Tenho um motor sem casa.'], thanks: ['A home! Look how happy it is.', 'Uma casa! Olha que contente.'] },
      { id: 'belt', do: 'deliver', item: 'parcel', to: 'meet.beach_avencas', par: 2, pay: 35, ask: ['A belt for the lifeguard at Avencas. His quad is a sculpture now.', 'Uma correia para o nadador-salvador das Avencas. A moto-quatro dele é uma escultura.'], thanks: ['It runs? Then so can he.', 'Já anda? Então ele também.'] },
    ],
  },
  {
    id: 'dulce', name: 'Dulce', role: ['baker', 'padeira'], look: ['waiter', 75, { hat: { kind: 'band', color: 0xF3EBD2 } }], at: at('meet.alcabideche_square', 6, 5), hours: [5, 14], gives: 'meal',
    hello: ['Up since three. Bread doesn\'t bake itself.', 'De pé desde as três. O pão não se coze sozinho.'], again: ['Crusty one? You or the bread?', 'Estaladiço? Tu ou o pão?'],
    favours: [
      { id: 'rolls', do: 'deliver', item: 'crate', to: 'meet.deliver_bicesse', par: 2, pay: 45, ask: ['Rolls to Bicesse before they notice breakfast is late.', 'Pão para Bicesse, antes que deem pela falta do pequeno-almoço.'], thanks: ['They noticed. But they ate.', 'Deram por isso. Mas comeram.'] },
      { id: 'yeast', do: 'time', to: 'activity.taxi_hospital', par: 1.6, pay: 35, ask: ['My yeast is at the hospital kitchen. Long story. Tell them to hold it!', 'O meu fermento está na cozinha do hospital. É uma longa história. Que o guardem!'], thanks: ['It\'s grown. It has a name now.', 'Cresceu. Já tem nome.'] },
    ],
  },
  {
    id: 'tadeu', name: 'Tadeu', role: ['night watchman', 'guarda-noturno'], look: ['guard', 26], at: at('meet.monte_view', 5, 4), hours: [19, 7], gives: 'hide',
    hello: ['The town at night is a different town. Better manners.', 'De noite a terra é outra. Mais bem-educada.'], again: ['Quiet night. I\'ll write "quiet night".', 'Noite calma. Vou escrever "noite calma".'],
    favours: [
      { id: 'lamp', do: 'find', item: 'box', at: 'meet.drop_layby', r: 45, pay: 45, ask: ['I set my lamp box down on the way up from the Marginal and lost it in the dark. Obviously.', 'Pousei a caixa da lanterna ao subir da Marginal e perdi-a no escuro. Claro.'], thanks: ['Let there be light. Until the battery.', 'Faça-se luz. Enquanto houver pilha.'] },
      { id: 'steps', do: 'follow', who: 'casual', to: 'meet.drop_layby', pay: 70, ask: ['The one there walks past every night at this hour. See where he goes.', 'Aquele passa todas as noites a esta hora. Vê aonde vai.'], thanks: ['To look at the sea. I had hoped for a crime.', 'Vai ver o mar. Eu tinha esperança num crime.'] },
      { id: 'coffee', do: 'drive', to: 'meet.station', par: 2.4, pay: 45, ask: ['My relief didn\'t come. Take me down to the station, I need coffee and an explanation.', 'O meu colega não apareceu. Leva-me à estação, preciso de café e de uma explicação.'], thanks: ['Coffee first. Explanation later.', 'Primeiro o café. A explicação depois.'] },
    ],
  },
];

/** Things of the favours: name in a sentence. The model is chosen in `src/gameplay/activities/things.js`. */
export const ITEMS = {
  flowers: ['the flowers', 'as flores'], basket: ['the basket', 'a cesta'], parcel: ['the parcel', 'a encomenda'], bag: ['the bag', 'o saco'], box: ['the box', 'a caixa'], keys: ['the keys', 'as chaves'], recorder: ['the recorder', 'o gravador'],
  crate: ['the crate', 'a caixa de fruta'], umbrella: ['the umbrella', 'o guarda-chuva'],
};

/** Places as one says them after "to" / "para". Every anchor that a favour or a happening names. */
export const PLACES = {
  'meet.oldtown_square': ['the old-town square', 'a praça da vila velha'], 'meet.estoril_gardens': ['the Estoril gardens', 'os jardins do Estoril'], 'meet.view_bay': ['the bay', 'a baía'], 'venue.boat_shed': ['the boat shed', 'o estaleiro'],
  'meet.view_marina': ['the marina', 'a marina'], 'activity.taxi_estoril': ['the taxi rank at Estoril', 'a praça de táxis do Estoril'], 'meet.beach_tamariz': ['Tamariz beach', 'a praia do Tamariz'], 'meet.beach_guincho': ['Guincho beach', 'a praia do Guincho'],
  'meet.station': ['Cascais station', 'a estação de Cascais'], 'meet.deliver_market': ['the market', 'o mercado'], 'meet.drop_square': ['the square at São João', 'o largo de São João'], 'meet.monte_view': ['the Monte Estoril viewpoint', 'o miradouro do Monte Estoril'],
  'meet.sprint_start': ['the seafront car park', 'o parque da marginal'], 'venue.nortada': ['A Nortada', 'A Nortada'], 'meet.vans_3': ['the car park at Birre', 'o parque de Birre'], 'activity.taxi_alcabideche': ['the taxi rank at Alcabideche', 'a praça de táxis de Alcabideche'],
  'meet.alcabideche_square': ['the square at Alcabideche', 'o largo de Alcabideche'], 'meet.deliver_marina': ['the back of the marina', 'as traseiras da marina'], 'meet.boca': ['Boca do Inferno', 'a Boca do Inferno'], 'meet.view_guia': ['the Guia lighthouse', 'o farol da Guia'],
  'meet.view_raso': ['Cabo Raso', 'o Cabo Raso'], 'meet.sprint_finish': ['the beach car park at São João', 'o parque da praia de São João'], 'meet.fish_quay': ['the fish quay', 'o cais dos pescadores'], 'meet.view_pedra_do_sal': ['Pedra do Sal', 'a Pedra do Sal'],
  'meet.view_parede': ['the cliff at Parede', 'a arriba da Parede'], 'meet.beach_avencas': ['Avencas beach', 'a praia das Avencas'], 'meet.deliver_bicesse': ['Bicesse', 'Bicesse'], 'activity.taxi_hospital': ['the hospital', 'o hospital'],
  'meet.drop_layby': ['the lay-by on the Marginal', 'a berma da Marginal'], 'venue.bia_yard': ['Bia\'s yard', 'a oficina da Bia'], 'meet.view_azarujinha': ['Azarujinha', 'a Azarujinha'], 'meet.beach_conceicao': ['Conceição beach', 'a praia da Conceição'],
  'activity.taxi_bay': ['the taxi rank by the bay', 'a praça de táxis da baía'], 'venue.spray_east': ['the spray tent at São João', 'a tenda de pintura de São João'], 'meet.vans_1': ['the car park by the market', 'o parque ao pé do mercado'], 'meet.deliver_juso': ['Aldeia de Juso', 'a Aldeia de Juso'],
  'respawn.hospital': ['the hospital door', 'a porta do hospital'], 'meet.sao_pedro_station': ['São Pedro station', 'a estação de São Pedro'], 'meet.deliver_parede': ['Parede', 'a Parede'],
};
