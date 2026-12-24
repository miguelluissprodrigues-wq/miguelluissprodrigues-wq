/** Names and voice lines of the kinds of police. `say.<kind>.<what>`. */
const lines = (o) => o;
export const STRINGS = {
  en: {
    name: { patrol: 'Patrol', traffic: 'Traffic police', foot: 'Officer', detective: 'Detective', intervention: 'Intervention unit' },
    say: {
      patrol: lines({ order: 'Pull over and stop the engine!', warn: 'Next time it goes further than a talk. Drive carefully.', chase: 'He is not stopping. In pursuit!', foot: 'Stop! Stay where you are!', lost: 'Lost him. Searching the area.', arrest: 'Hands where I can see them. You are coming with us.', up: 'That is it. Do not move.' }),
      traffic: lines({ order: 'Pull in at the side, now!', warn: 'Mind the limits. Off you go.', chase: 'Two wheels, no traffic. You will not lose me.', foot: 'You there, stop!', lost: 'No sight of him from here.', arrest: 'End of the road.', up: 'Good. Stay like that.' }),
      foot: lines({ order: 'You! Stop right there!', warn: 'I have my eye on you. Move along.', chase: 'He is running! I need a car here!', foot: 'Stop! Police!', lost: 'He was here a moment ago.', arrest: 'Got you.', up: 'Easy. Keep them up.' }),
      detective: lines({ order: 'Police. Stop the car.', warn: 'Consider yourself lucky.', chase: 'We are right behind him. Close the street.', foot: 'Police! It is over!', lost: 'He cannot be far.', arrest: 'A pleasure to meet you at last.', up: 'Sensible.' }),
      intervention: lines({ order: 'Stop the vehicle. Last warning!', warn: 'Leave. Now.', chase: 'Team moving. Block the way out.', foot: 'On the ground! Now!', lost: 'Target lost. Hold positions.', arrest: 'Target secured.', up: 'Do not move a finger.' }),
    },
    door: 'Out of the car!',
    knobs: { units: 'Police after you' },
  },
  pt: {
    name: { patrol: 'Patrulha', traffic: 'Brigada de trânsito', foot: 'Agente', detective: 'Inspetor', intervention: 'Unidade de intervenção' },
    say: {
      patrol: lines({ order: 'Encoste e desligue o motor!', warn: 'Para a próxima não fica pela conversa. Conduza com cuidado.', chase: 'Não está a parar. Em perseguição!', foot: 'Alto! Fique onde está!', lost: 'Perdemo-lo. A bater a zona.', arrest: 'Mãos à vista. Vem connosco.', up: 'Isso mesmo. Não se mexa.' }),
      traffic: lines({ order: 'Encoste à berma, já!', warn: 'Atenção aos limites. Pode seguir.', chase: 'Duas rodas, sem trânsito. Não me foge.', foot: 'Você aí, pare!', lost: 'Daqui não o vejo.', arrest: 'Fim da estrada.', up: 'Muito bem. Fique assim.' }),
      foot: lines({ order: 'Você! Pare já aí!', warn: 'Estou de olho em si. Circule.', chase: 'Vai a fugir! Preciso de um carro aqui!', foot: 'Alto! Polícia!', lost: 'Ainda agora aqui estava.', arrest: 'Apanhado.', up: 'Calma. Mãos no ar.' }),
      detective: lines({ order: 'Polícia. Pare o carro.', warn: 'Considere-se com sorte.', chase: 'Vamos mesmo atrás dele. Fechem a rua.', foot: 'Polícia! Acabou-se!', lost: 'Não pode estar longe.', arrest: 'Até que enfim nos conhecemos.', up: 'Sensato.' }),
      intervention: lines({ order: 'Pare a viatura. Último aviso!', warn: 'Saia daqui. Já.', chase: 'Equipa em movimento. Cortem a saída.', foot: 'Para o chão! Já!', lost: 'Alvo perdido. Mantenham posições.', arrest: 'Alvo detido.', up: 'Nem um dedo.' }),
    },
    door: 'Fora do carro!',
    knobs: { units: 'Polícia atrás de ti' },
  },
};
