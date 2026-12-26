/** Names and voice lines of the kinds of police: `say.<kind>.<what>`; what they say by temper comes from the content. */
import LINES from '../../content/dialogue/police.js';

const lines = (o) => o;
export const STRINGS = {
  en: {
    name: { patrol: 'Patrol', traffic: 'Traffic police', foot: 'Officer', detective: 'Detective', intervention: 'Intervention unit' },
    say: {
      patrol: lines({ order: 'Stop! Police! Pull over!', warn: 'Next time it goes further than a talk. Drive carefully.', chase: 'He is not stopping. In pursuit!', foot: 'Stop! Police! Stay where you are!', lost: 'Lost him. Searching the area.', arrest: 'Hands where I can see them. You are coming with us.', up: 'That is it. Do not move.' }),
      traffic: lines({ order: 'Police! Pull in at the side!', warn: 'Mind the limits. Off you go.', chase: 'Two wheels, no traffic. You will not lose me.', foot: 'You there! Police! Stop!', lost: 'No sight of him from here.', arrest: 'End of the road.', up: 'Good. Stay like that.' }),
      foot: lines({ order: 'Stop! Police! Right there!', warn: 'I have my eye on you. Move along.', chase: 'He is running! I need a car here!', foot: 'Stop! Police!', lost: 'He was here a moment ago.', arrest: 'Got you.', up: 'Easy. Keep them up.' }),
      detective: lines({ order: 'Police. Stop the car.', warn: 'Consider yourself lucky.', chase: 'We are right behind him. Close the street.', foot: 'Police! It is over!', lost: 'He cannot be far.', arrest: 'A pleasure to meet you at last.', up: 'Sensible.' }),
      intervention: lines({ order: 'Stop the vehicle. Last warning!', warn: 'Leave. Now.', chase: 'Team moving. Block the way out.', foot: 'On the ground! Now!', lost: 'Target lost. Hold positions.', arrest: 'Target secured.', up: 'Do not move a finger.' }),
    },
    door: 'Out of the car!', both: '{a} {b}', ...LINES.en,
    mind: { plate: 'The police remember this car.', car: 'The police are looking for a car like this one.', face: 'The police remember your clothes.', none: 'The police no longer know you.' },
    knobs: { units: 'Police after you' },
  },
  pt: {
    name: { patrol: 'Patrulha', traffic: 'Brigada de trânsito', foot: 'Agente', detective: 'Inspetor', intervention: 'Unidade de intervenção' },
    say: {
      patrol: lines({ order: 'Alto! Polícia! Encoste!', warn: 'Para a próxima não fica pela conversa. Conduza com cuidado.', chase: 'Não está a parar. Em perseguição!', foot: 'Alto! Polícia! Fique onde está!', lost: 'Perdemo-lo. A bater a zona.', arrest: 'Mãos à vista. Vem connosco.', up: 'Isso mesmo. Não se mexa.' }),
      traffic: lines({ order: 'Polícia! Encoste à berma!', warn: 'Atenção aos limites. Pode seguir.', chase: 'Duas rodas, sem trânsito. Não me foge.', foot: 'Você aí! Polícia! Pare!', lost: 'Daqui não o vejo.', arrest: 'Fim da estrada.', up: 'Muito bem. Fique assim.' }),
      foot: lines({ order: 'Alto! Polícia! Pare já aí!', warn: 'Estou de olho em si. Circule.', chase: 'Vai a fugir! Preciso de um carro aqui!', foot: 'Alto! Polícia!', lost: 'Ainda agora aqui estava.', arrest: 'Apanhado.', up: 'Calma. Mãos no ar.' }),
      detective: lines({ order: 'Polícia. Pare o carro.', warn: 'Considere-se com sorte.', chase: 'Vamos mesmo atrás dele. Fechem a rua.', foot: 'Polícia! Acabou-se!', lost: 'Não pode estar longe.', arrest: 'Até que enfim nos conhecemos.', up: 'Sensato.' }),
      intervention: lines({ order: 'Pare a viatura. Último aviso!', warn: 'Saia daqui. Já.', chase: 'Equipa em movimento. Cortem a saída.', foot: 'Para o chão! Já!', lost: 'Alvo perdido. Mantenham posições.', arrest: 'Alvo detido.', up: 'Nem um dedo.' }),
    },
    door: 'Fora do carro!', both: '{a} {b}', ...LINES.pt,
    mind: { plate: 'A polícia lembra-se deste carro.', car: 'A polícia procura um carro como este.', face: 'A polícia lembra-se da tua roupa.', none: 'A polícia já não te conhece.' },
    knobs: { units: 'Polícia atrás de ti' },
  },
};

/** How many lines there are to choose from: `police.talk.easy.pass` → 2. */
export const COUNT = {};
(function count(node, key) { if (Array.isArray(node)) COUNT[key] = node.length; else if (node && typeof node === 'object') for (const [k, v] of Object.entries(node)) count(v, `${key}.${k}`); }(STRINGS.en, 'police'));
