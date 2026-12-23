/** Player-facing strings of core (namespace `core`): shell, touch buttons, key names. */
import { GLYPH_STRINGS } from './input/glyphs.js';

export const CORE_STRINGS = {
  en: {
    key: GLYPH_STRINGS.en,
    touch: {
      throttle: 'Accelerate', brake: 'Brake', handbrake: 'Handbrake', horn: 'Horn', cameraNext: 'Camera',
      enterExit: 'Get in or out', interact: 'Interact', jump: 'Jump', attack: 'Attack', pause: 'Pause', map: 'Map',
      tap: 'Tap',
    },
    load: {
      libraries: 'Starting the engine…', data: 'Unfolding the map…', systems: 'Opening the shutters…',
      world: 'Laying out the streets…', graphics: 'Mixing the inks…', ready: 'Ready',
    },
    save: { partial: 'Part of the saved game could not be read and was left out.' },
    shell: {
      play: 'Play', continue: 'Continue', resume: 'Resume', language: 'Português',
      session: 'This browser does not allow saving here: your progress lasts for this session only.',
      paused: 'Paused', clickResume: 'Click to resume', tapResume: 'Tap to resume',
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
    touch: {
      throttle: 'Acelerar', brake: 'Travar', handbrake: 'Travão de mão', horn: 'Buzina', cameraNext: 'Câmara',
      enterExit: 'Entrar ou sair', interact: 'Interagir', jump: 'Saltar', attack: 'Atacar', pause: 'Pausa', map: 'Mapa',
      tap: 'Toca',
    },
    load: {
      libraries: 'A ligar o motor…', data: 'A desdobrar o mapa…', systems: 'A abrir as portadas…',
      world: 'A traçar as ruas…', graphics: 'A misturar as tintas…', ready: 'Pronto',
    },
    save: { partial: 'Parte do jogo guardado não pôde ser lida e ficou de fora.' },
    shell: {
      play: 'Jogar', continue: 'Continuar', resume: 'Retomar', language: 'English',
      session: 'Este navegador não deixa guardar aqui: o teu progresso dura só esta sessão.',
      paused: 'Em pausa', clickResume: 'Clica para continuar', tapResume: 'Toca para continuar',
      errorTitle: 'O jogo não consegue arrancar',
      noWebgl: 'Precisa de WebGL 2, que este navegador ou dispositivo não tem. Experimenta uma versão atual do Chrome, Edge, Firefox ou Safari.',
      startFailed: 'Algo correu mal ao carregar. Recarrega a página para tentar outra vez.',
      contextTitle: 'A imagem parou',
      contextLost: 'A placa gráfica foi reiniciada. O teu progresso ficou guardado.',
      reload: 'Recarregar',
    },
  },
};
