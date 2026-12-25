/** Player-facing strings of core (namespace `core`): shell, touch buttons, key names. */
import { GLYPH_STRINGS } from './input/glyphs.js';
import { TITLE_STRINGS } from '../ui/brand/strings.js';

export const CORE_STRINGS = {
  en: {
    key: GLYPH_STRINGS.en,
    title: TITLE_STRINGS.en,
    touch: {
      throttle: 'Accelerate', brake: 'Brake', handbrake: 'Handbrake', horn: 'Horn', cameraNext: 'Camera',
      steerL: 'Steer left', steerR: 'Steer right',
      enterExit: 'Get in or out', interact: 'Interact', jump: 'Jump', crouch: 'Crouch', stand: 'Stand up', attack: 'Attack', pause: 'Pause', map: 'Map',
      tap: 'Tap',
    },
    hint: { landscape: 'Turn the phone on its side for a wider view.' },
    menu: {
      back: 'Back', on: 'On', off: 'Off', auto: 'Automatic',
      controls: 'Controls', scheme: 'Steering', schemeButtons: 'Buttons', schemeStick: 'Slider',
      steer: 'Steering sensitivity', size: 'Size of the controls', small: 'Small', normal: 'Normal', large: 'Large',
      left: 'Pedals on the left', look: 'Camera sensitivity', invert: 'Invert vertical look',
      picture: 'Picture', quality: 'Quality', qualityNow: 'Automatic ({tier})', low: 'Low', medium: 'Medium', high: 'High', ultra: 'Ultra',
      saver: 'Battery saver', saverNote: '30 frames a second',
      goal: 'Aim', goalNote: 'Smooth puts 60 frames a second first, Sharp the size of the picture', smooth: 'Smooth', sharp: 'Sharp',
      counter: 'Frame-rate counter', advanced: 'Advanced', allAuto: 'All automatic', readout: 'Performance readout', language: 'Language',
      working: 'Repainting the town…', report: 'Device report',
    },
    load: {
      libraries: 'Starting the engine…', data: 'Unfolding the map…', systems: 'Opening the shutters…',
      world: 'Laying out the streets…', graphics: 'Mixing the inks…', ready: 'Ready',
    },
    save: { partial: 'Part of the saved game could not be read and was left out.' },
    shell: {
      play: 'Play', continue: 'Continue', resume: 'Resume', language: 'Português',
      session: 'This browser does not allow saving here: your progress lasts for this session only.',
      paused: 'Paused', clickResume: 'Click to resume', tapResume: 'Tap to resume', tapContinue: 'Tap to continue', clickContinue: 'Click to continue',
      restoring: 'The picture is coming back…',
      errorTitle: 'The game cannot start',
      noWebgl: 'It needs WebGL 2, which this browser or device does not offer. Try a current version of Chrome, Edge, Firefox or Safari.',
      startFailed: 'Something went wrong while loading. Reload the page to try again.',
      contextTitle: 'The graphics stopped',
      contextLost: 'The graphics device was reset. Your progress has been kept.',
      reload: 'Reload',
    },
  },
  pt: {
    key: GLYPH_STRINGS.pt,
    title: TITLE_STRINGS.pt,
    touch: {
      throttle: 'Acelerar', brake: 'Travar', handbrake: 'Travão de mão', horn: 'Buzina', cameraNext: 'Câmara',
      steerL: 'Virar à esquerda', steerR: 'Virar à direita',
      enterExit: 'Entrar ou sair', interact: 'Interagir', jump: 'Saltar', crouch: 'Agachar', stand: 'Levantar', attack: 'Atacar', pause: 'Pausa', map: 'Mapa',
      tap: 'Toca',
    },
    hint: { landscape: 'Roda o telemóvel para veres mais.' },
    menu: {
      back: 'Voltar', on: 'Sim', off: 'Não', auto: 'Automática',
      controls: 'Controlos', scheme: 'Direção', schemeButtons: 'Botões', schemeStick: 'Cursor',
      steer: 'Sensibilidade da direção', size: 'Tamanho dos controlos', small: 'Pequeno', normal: 'Normal', large: 'Grande',
      left: 'Pedais à esquerda', look: 'Sensibilidade da câmara', invert: 'Inverter o olhar vertical',
      picture: 'Imagem', quality: 'Qualidade', qualityNow: 'Automática ({tier})', low: 'Baixa', medium: 'Média', high: 'Alta', ultra: 'Ultra',
      saver: 'Poupar bateria', saverNote: '30 imagens por segundo',
      goal: 'Preferência', goalNote: 'Fluida dá prioridade a 60 imagens por segundo, Nítida ao tamanho da imagem', smooth: 'Fluida', sharp: 'Nítida',
      counter: 'Contador de imagens', advanced: 'Avançado', allAuto: 'Tudo automático', readout: 'Dados de desempenho', language: 'Língua',
      working: 'A repintar a vila…', report: 'Relatório do dispositivo',
    },
    load: {
      libraries: 'A ligar o motor…', data: 'A desdobrar o mapa…', systems: 'A abrir as portadas…',
      world: 'A traçar as ruas…', graphics: 'A misturar as tintas…', ready: 'Pronto',
    },
    save: { partial: 'Parte do jogo guardado não pôde ser lida e ficou de fora.' },
    shell: {
      play: 'Jogar', continue: 'Continuar', resume: 'Retomar', language: 'English',
      session: 'Este navegador não deixa guardar aqui: o teu progresso dura só esta sessão.',
      paused: 'Em pausa', clickResume: 'Clica para continuar', tapResume: 'Toca para continuar', tapContinue: 'Toca para continuar', clickContinue: 'Clica para continuar',
      restoring: 'A imagem está a voltar…',
      errorTitle: 'O jogo não consegue arrancar',
      noWebgl: 'Precisa de WebGL 2, que este navegador ou dispositivo não tem. Experimenta uma versão atual do Chrome, Edge, Firefox ou Safari.',
      startFailed: 'Algo correu mal ao carregar. Recarrega a página para tentar outra vez.',
      contextTitle: 'A imagem parou',
      contextLost: 'A placa gráfica foi reiniciada. O teu progresso ficou guardado.',
      reload: 'Recarregar',
    },
  },
};
