/** Words of the title and loading screens; `src/core/strings.js` registers them as `core.title.*`. Names of people are the same in both languages. */
const NAMES = {
  tico: 'Tico Maré', graca: 'Tia Graça', rocha: 'Inspetora Salomé Rocha', iris: 'Íris Valadão', bia: 'Bia Sardinha', fortunata: 'Dona Fortunata',
  salvaterra: 'Bernardo Salvaterra', nigel: 'Nigel “o Inglês” Ashdown', caixao: 'Hélder “Caixão” Caixeiro', quintela: 'Vasco Quintela',
};

/** Tips are about things that are in the game; one that no longer is goes out with it. */
export const TIPS = 12;

export const TITLE_STRINGS = {
  en: {
    name: NAMES,
    line: {
      tico: '“Everything floats. Even debts.”', graca: '“Eat first. Then we talk.”', rocha: '“I have time. You don’t.”', iris: '“At night the Marginal is mine.”',
      bia: '“If it has wheels, I can save it.”', fortunata: '“I trust everyone. I count twice.”', salvaterra: '“The paper is real. Ask no more.”',
      nigel: '“I never lie before sunset.”', caixao: '“This road has a toll.”', quintela: '“Lovely view. I’ll take it.”',
    },
    newGame: 'New game', settings: 'Settings', credits: 'Credits', back: 'Back',
    newAsk: 'A new game replaces the one that is saved here.', newYes: 'Start over', newReady: 'New game ready: your old one is gone.',
    tip: 'Tip:',
    tips: {
      1: 'pull the handbrake into a bend and the tail comes round.',
      2: 'brake before the bend, not in it.',
      3: 'rain makes the road slippery: leave more room to stop.',
      4: 'sand and grass hold a car back. Tarmac is faster.',
      5: 'the camera button changes how far back you see.',
      6: 'look behind you while you drive: somebody may be there.',
      7: 'on a phone, steer with buttons or a slider: Pause, Controls.',
      8: 'left-handed? The pedals can change sides: Pause, Controls.',
      9: 'a gamepad works too, also on a phone.',
      10: 'your place is saved as you go. Come back and continue.',
      11: 'a day on this coast lasts 48 minutes.',
      12: 'the streets are the real ones, from Guincho to Estoril.',
    },
    about: {
      game: 'An original open-world game on the real coast of Cascais and Estoril. Drawn, modelled and composed in code.',
      invented: 'Every person, company, vehicle and radio station in it is invented.',
      code: 'Built with three.js (MIT) and Rapier (Apache 2.0). Lettering: our own, and Barlow (Open Font Licence).',
    },
  },
  pt: {
    name: NAMES,
    line: {
      tico: '“Tudo boia. Até as dívidas.”', graca: '“Primeiro come. Depois falamos.”', rocha: '“Eu tenho tempo. Tu não.”', iris: '“A Marginal é minha à noite.”',
      bia: '“Se tem rodas, eu salvo.”', fortunata: '“Confio em todos. Conto duas vezes.”', salvaterra: '“O papel é bom. Não perguntes mais.”',
      nigel: '“Nunca minto antes do pôr do sol.”', caixao: '“Esta estrada tem portagem.”', quintela: '“Bela vista. Fico com ela.”',
    },
    newGame: 'Novo jogo', settings: 'Definições', credits: 'Créditos', back: 'Voltar',
    newAsk: 'Um novo jogo substitui o que está guardado aqui.', newYes: 'Começar de novo', newReady: 'Novo jogo pronto: o antigo já não existe.',
    tip: 'Dica:',
    tips: {
      1: 'puxa o travão de mão à entrada da curva e a traseira roda.',
      2: 'trava antes da curva, não dentro dela.',
      3: 'com chuva a estrada escorrega: guarda mais distância.',
      4: 'a areia e a relva prendem o carro. No asfalto anda-se mais.',
      5: 'o botão da câmara muda a distância a que vês o carro.',
      6: 'olha para trás enquanto conduzes: pode vir alguém.',
      7: 'no telemóvel, vira com botões ou com um cursor: Pausa, Controlos.',
      8: 'és canhoto? Os pedais mudam de lado: Pausa, Controlos.',
      9: 'também se joga com um comando, até no telemóvel.',
      10: 'o teu lugar fica guardado. Volta e continua.',
      11: 'um dia nesta costa dura 48 minutos.',
      12: 'as ruas são as verdadeiras, do Guincho ao Estoril.',
    },
    about: {
      game: 'Um jogo original de mundo aberto na costa verdadeira de Cascais e do Estoril. Desenhado, modelado e composto em código.',
      invented: 'Todas as pessoas, empresas, veículos e rádios que nele aparecem são inventados.',
      code: 'Feito com three.js (MIT) e Rapier (Apache 2.0). Letras: as nossas e Barlow (Open Font Licence).',
    },
  },
};
