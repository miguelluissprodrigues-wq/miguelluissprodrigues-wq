/** Words of the saga for the namespace `missions`; `strings.js` takes them in. `who.<key>` is the name on the display, `who.<key>_phone` and `_radio` that of a voice from there. */
import { CAST_SAGA } from './cast.js';

const who = (phone, radio) => ({ ...Object.fromEntries(Object.entries(CAST_SAGA).map(([k, c]) => [k, c.name])), albano_phone: `Mestre Albano · ${phone}`, pirata_radio: `Rádio Sótão · ${radio}` });

export const WORDS = {
  en: {
    who: who('telephone', 'radio'),
    car: { plain: 'the unmarked car', jeep: 'the jeep', lorry: 'the lorry', saloon: 'the beige saloon', robbers: 'the other beige saloon', cashvan: 'the cash van', patrol: 'the patrol car', lando: 'Lando\'s car' },
    do: { still: 'Stay at the wheel and stand still', window: 'Stay at the wheel, somebody is coming', stop: 'Brake! Stand still' },
    meter: { bottles: 'Bottles', tins: 'Tins', dead: 'The dead man' },
    fail: { behind: 'You left the car behind.', finished: 'The car is finished.', other: 'The story you are playing is another one.' },
    slip: { head: 'Stop and check', name: 'Name', value: 'Maré, José', plate: 'Vehicle', date: 'Date' },
    card: { debt: 'The boat\'s debt: {debt} contos', marbles: 'Marbles you owe Lápis: {owed}' },
    unlockFull: { part1: 'End of part I: High Water' },
    saga: {
      page: 'The saga', trial: 'A trial. Nothing of it is kept.', begin: 'Part I, from the start: Zé, 1987', one: 'Part I: {title}', today: 'Back to today', debt: 'The boat\'s debt: {n} contos · marbles owed to Lápis: {m}',
    },
    vespera: {
      title: 'The Eve', told: 'Saint Anthony\'s eve, 1987. The sardines clink, and there is a car in the mirror.', when: 'Cascais\nFriday, 12 June 1987, twenty to eleven at night',
      phone: 'Talk to your mother', van: 'Get into the van', front: 'Take the van out along the seafront', mirror: 'Keep to the seafront. Drive gently', lamp: 'Pull over', window: 'Pulled over', show: 'Pulled over', offer: 'Pulled over', run: 'Get away from the unmarked car', jeep: 'Lose the Coast Guard jeep', garage: 'To Mestre Abílio\'s garage, Monte Estoril', yard: 'Talk to Lápis',
      ask: 'What do you do?', papers: 'Show the papers and say nothing', bottle: 'Offer him a bottle', cracked: 'Not one cracked',
      fail: { bottles: 'The bottles arrived in pieces.', caught: 'They boxed you in. Now they know the van.', struck: 'Not on the saint\'s eve.' },
    },
    latas: {
      title: 'Eight Per Cent', told: 'Half the coast keeps its savings in biscuit tins. Somebody has to drive them round.', when: 'Monte Estoril\nFriday, 4 November 1988, ten past five',
      tins: 'Talk to Fortunata', bench: 'Drive Fortunata to the garden, gently', gaspar: 'Wait for the watchmaker', rank: 'To the lay-by by the sea. Pull in', armindo: 'Wait for the taxi driver', shots: 'Shots at the cash van', wrong: 'Lose the patrol car', lapis: 'Lose the unmarked car', home: 'Take Fortunata to the kiosk', paper: 'Talk to Fortunata', warn: 'Talk to Fortunata', wait: 'Talk to Fortunata',
      ask: 'What do you do with what you saw?', floor: 'Not a coin on the floor',
      fail: { tins: 'The tins burst open in front of the customers.', caught: 'They opened the tins at the station.', struck: 'Fortunata does not ride with people who run over neighbours.' },
      choice: { warn: 'Warn your father tonight', wait: 'Give her the month she asks for' },
    },
    nevoeiro: {
      title: 'A Foggy Morning', told: 'Ten contos for ten minutes. The passenger has just drowned.', when: 'Cascais\nTuesday, 13 June 1989, twenty to six', later: 'Saint Anthony\'s day, at sunset',
      recado: 'Talk to Fortunata', boca: 'Drive to the Boca do Inferno', wall: 'Wait. Somebody is at the wall', dead: 'Wait for your passenger', lando: 'Lose Lando\'s cars, gently', sand: 'To the bay before the fog lifts', tender: 'On foot to the dinghy by the water', torn: 'Talk to the Purser', widows: 'Talk to the Purser', rail: 'Talk to Lápis',
      ask: 'How does the dead man pay you?',
      fail: { fog: 'The fog has lifted. The whole coast saw the dead man.', caught: 'Lando opened the suitcase.', gent: 'The dead man got out and walked off into the fog.', struck: 'Not on the saint\'s day.' },
      choice: { paper: 'Tear up the boat\'s paper', suitcase: 'The suitcase for the widows' },
    },
  },
  pt: {
    who: who('ao telefone', 'na rádio'),
    car: { plain: 'o carro sem marcas', jeep: 'o jipe', lorry: 'o camião', saloon: 'o carro bege', robbers: 'o outro carro bege', cashvan: 'a carrinha de valores', patrol: 'o carro-patrulha', lando: 'o carro do Lando' },
    do: { still: 'Fica ao volante, parado', window: 'Fica ao volante, vem aí alguém', stop: 'Trava! Fica parado' },
    meter: { bottles: 'Garrafas', tins: 'Latas', dead: 'O morto' },
    fail: { behind: 'Deixaste o carro para trás.', finished: 'O carro não anda mais.', other: 'A história que estás a jogar é outra.' },
    slip: { head: 'Operação stop', name: 'Nome', value: 'Maré, José', plate: 'Viatura', date: 'Data' },
    card: { debt: 'Dívida do barco: {debt} contos', marbles: 'Berlindes que deves ao Lápis: {owed}' },
    unlockFull: { part1: 'Fim da parte I: Preia-Mar' },
    saga: {
      page: 'A saga', trial: 'Uma experiência. Nada disto fica guardado.', begin: 'Parte I, do princípio: Zé, 1987', one: 'Parte I: {title}', today: 'Voltar a hoje', debt: 'Dívida do barco: {n} contos · berlindes que deves ao Lápis: {m}',
    },
    vespera: {
      title: 'A Véspera', told: 'Véspera de Santo António, 1987. As sardinhas tilintam e há um carro no retrovisor.', when: 'Cascais\nsexta-feira, 12 de junho de 1987, vinte para as onze da noite',
      phone: 'Fala com a tua mãe', van: 'Entra na carrinha', front: 'Leva a carrinha pela marginal', mirror: 'Segue pela marginal. Com jeito', lamp: 'Encosta', window: 'Encostado', show: 'Encostado', offer: 'Encostado', run: 'Foge do carro sem marcas', jeep: 'Despista o jipe da Guarda da Costa', garage: 'À garagem do Mestre Abílio, Monte Estoril', yard: 'Fala com o Lápis',
      ask: 'O que fazes?', papers: 'Mostrar os documentos e calar', bottle: 'Oferecer-lhe uma garrafa', cracked: 'Nem uma rachada',
      fail: { bottles: 'As garrafas chegaram em cacos.', caught: 'Encostaram-te. Agora conhecem a carrinha.', struck: 'Na véspera do santo, não.' },
    },
    latas: {
      title: 'Oito por Cento', told: 'Meia costa guarda as poupanças em latas de bolachas. Alguém tem de as levar à volta.', when: 'Monte Estoril\nsexta-feira, 4 de novembro de 1988, cinco e dez da tarde',
      tins: 'Fala com a Fortunata', bench: 'Leva a Fortunata ao jardim, com jeito', gaspar: 'Espera pelo relojoeiro', rank: 'À berma junto ao mar. Encosta', armindo: 'Espera pelo taxista', shots: 'Tiros na carrinha de valores', wrong: 'Despista o carro-patrulha', lapis: 'Despista o carro sem marcas', home: 'Leva a Fortunata ao quiosque', paper: 'Fala com a Fortunata', warn: 'Fala com a Fortunata', wait: 'Fala com a Fortunata',
      ask: 'O que fazes com o que viste?', floor: 'Nem uma moeda no chão',
      fail: { tins: 'As latas abriram-se à frente dos clientes.', caught: 'Abriram as latas na esquadra.', struck: 'A Fortunata não anda com quem atropela vizinhos.' },
      choice: { warn: 'Avisar o pai esta noite', wait: 'Dar-lhe o mês que ela pede' },
    },
    nevoeiro: {
      title: 'Manhã de Nevoeiro', told: 'Dez contos por dez minutos. O passageiro acaba de se afogar.', when: 'Cascais\nterça-feira, 13 de junho de 1989, vinte para as seis', later: 'Dia de Santo António, ao pôr do sol',
      recado: 'Fala com a Fortunata', boca: 'Conduz até à Boca do Inferno', wall: 'Espera. Está alguém junto ao muro', dead: 'Espera pelo teu passageiro', lando: 'Despista os carros do Lando, com jeito', sand: 'À baía, antes que o nevoeiro levante', tender: 'A pé até ao bote, junto à água', torn: 'Fala com o Escrivão', widows: 'Fala com o Escrivão', rail: 'Fala com o Lápis',
      ask: 'Como te paga o morto?',
      fail: { fog: 'O nevoeiro levantou. A costa inteira viu o morto.', caught: 'O Lando abriu a mala.', gent: 'O morto saiu a pé para o nevoeiro.', struck: 'No dia do santo, não.' },
      choice: { paper: 'Rasgue o papel do barco', suitcase: 'A mala para as viúvas' },
    },
  },
};
