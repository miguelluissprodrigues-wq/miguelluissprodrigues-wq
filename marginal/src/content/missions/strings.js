/** Words of the missions, namespace `missions`: titles, objectives, reasons, the log. `<mission>.<step>` is the objective of a step, `<mission>.told` the line of the log. */
import { WORDS } from './strings.saga.js';

export const STRINGS = {
  en: {
    next: 'Go on', start: 'Talk: {title}', offer: '{title}: a job is waiting', saved: 'Saved.', unsaved: 'Nothing can be kept here. Progress lasts for this session only.', save: 'Rest and save', retry: 'Retry', leaveIt: 'Leave the mission', fromCheckpoint: 'Back to the last checkpoint', way: 'Show the way', time: 'Time: {time}', card: { both: 'Time: {time} · {bonus}', bonus: '{bonus}', met: '{what}', missed: 'Missed: {what}' }, log: 'Missions', none: 'Nothing under way', again: 'Play again',
    state: { done: 'Done', now: 'Under way', open: 'Waiting for you', later: 'Later' },
    car: { van: 'the van', classic: 'the convertible', grey: 'the grey saloon', black: 'the black off-roader' },
    do: {
      back: 'Get back into {name}', out: 'Get out and go on foot', into: 'Put the crate into the back of {name}', down: 'Put it down at the mark', handing: 'Stand still, they are unloading', boxed: 'Keep moving! They have you boxed in',
      tooNear: 'Too close. Drop back', tooFar: 'You are losing it. Catch up', hide: 'Out of his sight!',
    },
    use: { take: 'Pick up', put: 'Load' },
    meter: { cargo: 'Cargo', paint: 'Paint', comfort: 'Comfort', handing: 'Unloading', lead: 'Lead', cover: 'Unnoticed', target: 'Their car', alarm: 'Hidden' },
    fail: {
      down: 'You ended up in hospital.', arrested: 'The police had other plans for you.', wrecked: 'That was the end of {name}.', strayed: 'You left the job standing in the street.', cargo: 'Nobody pays for fish paste.', spoiled: 'The ice has melted. So has the pay.',
      paint: 'He counts the scratches. He has run out of fingers.', caught: 'They boxed you in.', noticed: 'They noticed you.', lost: 'You lost them.', beaten: 'Somebody was faster.', slow: 'Not fast enough.', away: 'They got away.', seen: 'You were seen.', place: 'This place could not be loaded. Your checkpoint is kept.',
    },
    bonus: { whole: 'Not a crate out of place', fresh: 'Fresh as at sea', paint: 'Not a scratch' },
    unlock: { safehouse: 'New: the store on the quay, where you can save', jobs: 'New: cooks who know your name', nigel: 'New contact: Nigel' },
    unlockFull: { chapter: 'End of chapter 1: Low Tide' },
    hint: {
      move: { kbm: '{key}: walk', pad: 'Left stick: walk', touch: 'Left thumb anywhere: walk' }, look: { kbm: 'Mouse: look around', pad: 'Right stick: look around', touch: 'Drag on the picture: look around' },
      sprint: { kbm: 'Hold {key}: sprint', pad: 'Press the left stick: sprint', touch: 'Push the stick to its rim: sprint' }, map: { kbm: 'Follow the blue line on the map', pad: 'Follow the blue line on the map', touch: 'Follow the blue line on the map' },
      enter: { kbm: '{key} beside the van: get in', pad: '{key} beside the van: get in', touch: 'The car button beside the van: get in' }, throttle: { kbm: 'Hold {key}: accelerate', pad: '{key}: accelerate', touch: 'Right pedal: accelerate' },
      brake: { kbm: '{key}: brake, then reverse', pad: '{key}: brake, then reverse', touch: 'Left pedal: brake, then reverse' }, handbrake: { kbm: '{key}: handbrake, for tight corners', pad: '{key}: handbrake, for tight corners', touch: 'Button over the brake: handbrake' },
      radio: { kbm: '{key}: next station on the radio', pad: '{key}: next station on the radio', touch: 'The note: the radio' }, use: { kbm: '{key} at the crates: pick one up', pad: '{key} at the crates: pick one up', touch: 'The hand button at the crates: pick one up' },
      lookback: { kbm: 'Hold {key}: look back', pad: '{key}: look back', touch: 'Drag on the picture: look back' },
    },
    regresso: {
      title: 'Homecoming', told: 'Four years away. Aunt Graça has news, and none of it is good.', when: 'Cascais\nlate June, half past six',
      walk: 'Walk to A Nortada, the kiosk by the bay', graca: 'Talk to Tia Graça', van: 'Get into the van', quay: 'Drive to the fish quay', father: 'Talk to your father at the store', load: 'Carry the crates to the van ({n} of {of})',
      home: 'Take the crates to the kiosk, in one piece', lamps: 'Talk to Tia Graça',
    },
    carga: {
      title: 'Fresh Cargo', told: 'Three cooks, three crates, one van and not much ice.', when: 'The fish quay\nnext morning, a quarter past seven', later: 'That evening',
      morning: 'Talk to Mestre Zé', load: 'Carry the crates to the van ({n} of {of})', layby: 'First crate: the lay-by, Monte Estoril', beach: 'Second crate: the beach car park, Estoril', square: 'Third crate: the square at São João', fortunata: 'Talk to the lady with the handbag', supper: 'Talk to Tia Graça',
    },
    ingles: {
      title: 'The Englishman', told: 'Nigel needs a driver. The car, it turns out, needs its owner.', when: 'The marina\nthe next day, four o\'clock',
      pontoon: 'Talk to Nigel', car: 'Get into the green convertible', drive: 'Drive Nigel to Monte Estoril, not a scratch', look: 'Stay here. Look, but don\'t stare', lose: 'Lose Quintela\'s cars', out: 'Stop and let Nigel out',
    },
    archive: {
      read: 'Read the tile', close: 'Close', count: 'Tile {n} of {of}', note: 'Tile {n} of {of} read', all: 'All eight tiles read: a set of postcards is yours', page: 'Tiles of the coast', found: '{n} of {of} found. They stand at public places.',
      notes1925: { title: 'Real notes, false papers', text: 'In 1925 Alves dos Reis had 200,000 genuine 500-escudo notes printed in London with a forged contract, and helped found a bank to spend them. Twin serial numbers gave him away that December. He went to prison, and the notes were withdrawn.' },
      telhado: { title: 'Zé do Telhado', text: 'José Teixeira da Silva led a band of robbers in the north of Portugal in the middle of the 19th century. He was banished to Angola, where he died in 1875. Songs and novels remember him as robbing the rich to give to the poor; how true that is remains open.' },
      aqueduct: { title: 'The robber of the aqueduct', text: 'Diogo Alves, born in Galicia, was executed in Lisbon on 19 February 1841 for robbery and murder. Legend has him throwing travellers from the Águas Livres aqueduct. How many he killed, and whether he did it there, historians still dispute.' },
      alba1580: { title: 'The landing of 1580', text: 'In the summer of 1580 the Duke of Alba landed near Cascais with the army of Philip II of Spain. Dom Diogo de Meneses held the town for Dom António until it could hold no longer. Alba had him executed.' },
      english1589: { title: 'The English fleet', text: 'In 1589 an English expedition under Francis Drake and John Norris came to put Dom António on the throne. The army marched from Peniche to Lisbon, but the city did not rise. It fell back to Cascais, where the fleet lay, and sailed away.' },
      king1908: { title: 'The king by the sea', text: 'From 1870 the royal family spent part of each year in the citadel of Cascais, and King Carlos explored these waters from here. On 1 February 1908 he and his heir, Luís Filipe, were shot dead in Lisbon. In 1910 Portugal became a republic.' },
      estoril: { title: 'Neutral ground', text: 'Portugal stayed neutral in the Second World War. In the hotels of Estoril, refugees, deposed kings and agents of both sides lived under the same roofs. Many of them were waiting for a ship.' },
      wolfram: { title: 'The wolfram years', text: 'Wolfram hardened steel for weapons, and Portugal had it. In the Second World War it sold the ore to both sides, at soaring prices. In June 1944, under pressure from the Allies, it stopped all exports.' },
    },
  },
  pt: {
    next: 'Continuar', start: 'Falar: {title}', offer: '{title}: há trabalho à tua espera', saved: 'Guardado.', unsaved: 'Aqui nada se pode guardar. O progresso só dura esta sessão.', save: 'Descansar e guardar', retry: 'Repetir', leaveIt: 'Desistir da missão', fromCheckpoint: 'Voltar ao último ponto', way: 'Mostrar o caminho', time: 'Tempo: {time}', card: { both: 'Tempo: {time} · {bonus}', bonus: '{bonus}', met: '{what}', missed: 'Falhou: {what}' }, log: 'Missões', none: 'Nada em curso', again: 'Jogar outra vez',
    state: { done: 'Cumprida', now: 'Em curso', open: 'À tua espera', later: 'Mais tarde' },
    car: { van: 'a carrinha', classic: 'o descapotável', grey: 'a berlina cinzenta', black: 'o jipe preto' },
    do: {
      back: 'Volta a pegar no volante: {name}', out: 'Sai e vai a pé', into: 'Põe a caixa na traseira: {name}', down: 'Pousa-a no sítio marcado', handing: 'Fica parado, estão a descarregar', boxed: 'Não pares! Estão a encurralar-te',
      tooNear: 'Perto de mais. Abranda', tooFar: 'Estás a perdê-lo. Acelera', hide: 'Sai da vista dele!',
    },
    use: { take: 'Pegar', put: 'Carregar' },
    meter: { cargo: 'Carga', paint: 'Pintura', comfort: 'Conforto', handing: 'A descarregar', lead: 'Avanço', cover: 'Despercebido', target: 'O carro deles', alarm: 'Escondido' },
    fail: {
      down: 'Foste parar ao hospital.', arrested: 'A polícia tinha outros planos para ti.', wrecked: 'Assim não se segue viagem: {name}.', strayed: 'Deixaste o trabalho a meio da rua.', cargo: 'Ninguém paga por pasta de peixe.', spoiled: 'O gelo derreteu. E o pagamento também.',
      paint: 'Ele conta os riscos. Já não lhe chegam os dedos.', caught: 'Encurralaram-te.', noticed: 'Deram por ti.', lost: 'Perdeste-os.', beaten: 'Houve quem fosse mais rápido.', slow: 'Não foi rápido que chegue.', away: 'Escaparam-se.', seen: 'Foste visto.', place: 'Não foi possível carregar este lugar. O teu ponto está guardado.',
    },
    bonus: { whole: 'Nem uma caixa fora do sítio', fresh: 'Fresco como no mar', paint: 'Nem um risco' },
    unlock: { safehouse: 'Novo: o armazém do cais, onde podes guardar o jogo', jobs: 'Novo: cozinheiros que sabem o teu nome', nigel: 'Novo contacto: Nigel' },
    unlockFull: { chapter: 'Fim do capítulo 1: Maré Baixa' },
    hint: {
      move: { kbm: '{key}: andar', pad: 'Manípulo esquerdo: andar', touch: 'Polegar esquerdo em qualquer sítio: andar' }, look: { kbm: 'Rato: olhar em volta', pad: 'Manípulo direito: olhar em volta', touch: 'Arrasta na imagem: olhar em volta' },
      sprint: { kbm: 'Mantém {key}: correr', pad: 'Carrega no manípulo esquerdo: correr', touch: 'Empurra o manípulo até à borda: correr' }, map: { kbm: 'Segue a linha azul no mapa', pad: 'Segue a linha azul no mapa', touch: 'Segue a linha azul no mapa' },
      enter: { kbm: '{key} ao pé da carrinha: entrar', pad: '{key} ao pé da carrinha: entrar', touch: 'O botão do carro ao pé da carrinha: entrar' }, throttle: { kbm: 'Mantém {key}: acelerar', pad: '{key}: acelerar', touch: 'Pedal da direita: acelerar' },
      brake: { kbm: '{key}: travar, depois marcha-atrás', pad: '{key}: travar, depois marcha-atrás', touch: 'Pedal da esquerda: travar, depois marcha-atrás' }, handbrake: { kbm: '{key}: travão de mão, para curvas apertadas', pad: '{key}: travão de mão, para curvas apertadas', touch: 'Botão por cima do travão: travão de mão' },
      radio: { kbm: '{key}: estação seguinte no rádio', pad: '{key}: estação seguinte no rádio', touch: 'A nota: o rádio' }, use: { kbm: '{key} junto às caixas: pegar numa', pad: '{key} junto às caixas: pegar numa', touch: 'O botão da mão junto às caixas: pegar numa' },
      lookback: { kbm: 'Mantém {key}: olhar para trás', pad: '{key}: olhar para trás', touch: 'Arrasta na imagem: olhar para trás' },
    },
    regresso: {
      title: 'Regresso', told: 'Quatro anos fora. A tia Graça tem notícias, e nenhuma é boa.', when: 'Cascais\nfim de junho, seis e meia da tarde',
      walk: 'Vai até A Nortada, o quiosque junto à baía', graca: 'Fala com a Tia Graça', van: 'Entra na carrinha', quay: 'Conduz até ao cais dos pescadores', father: 'Fala com o teu pai no armazém', load: 'Leva as caixas para a carrinha ({n} de {of})',
      home: 'Leva as caixas ao quiosque, inteiras', lamps: 'Fala com a Tia Graça',
    },
    carga: {
      title: 'Carga Fresca', told: 'Três cozinheiros, três caixas, uma carrinha e pouco gelo.', when: 'O cais dos pescadores\nmanhã seguinte, sete e um quarto', later: 'Nessa tarde',
      morning: 'Fala com o Mestre Zé', load: 'Leva as caixas para a carrinha ({n} de {of})', layby: 'Primeira caixa: a berma no Monte Estoril', beach: 'Segunda caixa: o parque da praia, Estoril', square: 'Terceira caixa: a praça em São João', fortunata: 'Fala com a senhora da carteira', supper: 'Fala com a Tia Graça',
    },
    ingles: {
      title: 'O Inglês', told: 'O Nigel precisa de um condutor. O carro, pelos vistos, precisa do dono.', when: 'A marina\nno dia seguinte, quatro da tarde',
      pontoon: 'Fala com o Nigel', car: 'Entra no descapotável verde', drive: 'Leva o Nigel ao Monte Estoril, sem um risco', look: 'Fica aqui. Olha, sem dar nas vistas', lose: 'Despista os carros do Quintela', out: 'Para e deixa sair o Nigel',
    },
    archive: {
      read: 'Ler o azulejo', close: 'Fechar', count: 'Azulejo {n} de {of}', note: 'Azulejo {n} de {of} lido', all: 'Leste os oito azulejos: ganhaste uma coleção de postais', page: 'Azulejos da costa', found: '{n} de {of} encontrados. Estão em lugares públicos.',
      notes1925: { title: 'Notas verdadeiras, papéis falsos', text: 'Em 1925, com um contrato forjado, Alves dos Reis mandou imprimir em Londres 200 000 notas autênticas de 500 escudos e ajudou a fundar um banco para as gastar. Números repetidos denunciaram-no em dezembro. Foi preso e as notas foram retiradas de circulação.' },
      telhado: { title: 'Zé do Telhado', text: 'José Teixeira da Silva chefiou uma quadrilha no Norte de Portugal em meados do século XIX. Foi degredado para Angola, onde morreu em 1875. Cantigas e romances lembram-no a roubar aos ricos para dar aos pobres; até que ponto é verdade continua em aberto.' },
      aqueduct: { title: 'O ladrão do aqueduto', text: 'Diogo Alves, nascido na Galiza, foi executado em Lisboa a 19 de fevereiro de 1841 por roubo e homicídio. A lenda põe-no a atirar viajantes do Aqueduto das Águas Livres. Quantos matou, e se foi ali, os historiadores ainda discutem.' },
      alba1580: { title: 'O desembarque de 1580', text: 'No verão de 1580 o Duque de Alba desembarcou perto de Cascais com o exército de Filipe II de Espanha. D. Diogo de Meneses defendeu a vila por D. António até não poder mais. Alba mandou-o executar.' },
      english1589: { title: 'A armada inglesa', text: 'Em 1589 uma expedição inglesa comandada por Francis Drake e John Norris veio pôr D. António no trono. O exército marchou de Peniche até Lisboa, mas a cidade não se levantou. Recuou para Cascais, onde estava a armada, e partiu.' },
      king1908: { title: 'O rei à beira-mar', text: 'A partir de 1870 a família real passou uma parte de cada ano na cidadela de Cascais, e daqui o rei D. Carlos explorou estas águas. A 1 de fevereiro de 1908 ele e o herdeiro, Luís Filipe, foram mortos a tiro em Lisboa. Em 1910 Portugal tornou-se uma república.' },
      estoril: { title: 'Terreno neutro', text: 'Portugal manteve-se neutro na Segunda Guerra Mundial. Nos hotéis do Estoril viveram debaixo do mesmo teto refugiados, reis depostos e agentes dos dois lados. Muitos esperavam por um navio.' },
      wolfram: { title: 'Os anos do volfrâmio', text: 'O volfrâmio endurecia o aço das armas, e Portugal tinha-o. Na Segunda Guerra Mundial vendeu o minério aos dois lados, a preços altíssimos. Em junho de 1944, sob pressão dos Aliados, parou todas as exportações.' },
    },
  },
};

/** The saga's words among them: groups of the same name (`car do meter fail card unlockFull`) are one. */
for (const lang of ['en', 'pt']) for (const [k, v] of Object.entries(WORDS[lang])) STRINGS[lang][k] = typeof v === 'object' ? { ...STRINGS[lang][k], ...v } : v;
