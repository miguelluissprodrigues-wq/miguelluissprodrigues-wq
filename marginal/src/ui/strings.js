/** Player-facing strings of the interface (namespace `ui`). `pt` is European Portuguese. Words of core (`core.menu.*`, `core.shell.*`) are used where they exist. */
export const STRINGS = {
  en: {
    menu: { map: 'Map', music: 'Music', settings: 'Settings', keys: 'Buttons and keys', credits: 'Credits', quit: 'Quit to title' },
    set: { map: 'Tile map', north: 'North up', heading: 'Heading up', traffic: 'Traffic', fullscreen: 'Full screen', music: 'Music volume', assist: 'Steering help', assistNote: 'With the keys: eases the wheel when the car slides.' },
    quit: { saved: 'The game is saved. You can go on from here at any time.', lost: 'This browser does not allow saving: the game goes on only while this page stays open.', yes: 'Quit to title' },
    radio: { off: 'Radio off', next: 'Next station', prev: 'Previous station', open: 'Radio', pick: 'Tuning in…', none: 'Pick a station to listen.' },
    keys: { device: 'Show for', kbm: 'Keyboard', gamepad: 'Gamepad', touch: 'Touch', foot: 'On foot', vehicle: 'In a vehicle', menu: 'In the menu' },
    key: { mouse: 'Mouse', leftStick: 'Left stick', rightStick: 'Right stick' },
    touch: { stick: 'Stick', drag: 'Drag on the view', brim: 'Stick to the brim', playing: 'Pause, Playing', note: 'Note button', tap: 'Tap', arrow: 'Arrow at the top', steer: 'Steer buttons or slider', aim: 'Sight button', reload: 'Round arrows', weapon: 'Small weapon button', fire: 'Weapon button' },
    action: {
      moveY: 'Walk', look: 'Look round', sprint: 'Sprint', jump: 'Jump, climb', crouch: 'Crouch', interact: 'Use, talk', enterExit: 'Get in or out', attack: 'Hit, fire', aim: 'Aim', reload: 'Reload',
      weaponNext: 'Next weapon', weaponPrev: 'Previous weapon', cameraNext: 'Camera', map: 'Map', pause: 'Pause', throttle: 'Accelerate', brake: 'Brake, reverse', steer: 'Steer', handbrake: 'Handbrake',
      horn: 'Horn', headlights: 'Head lamps', lookBack: 'Look back', radioNext: 'Next station', radioPrev: 'Previous station', fireOut: 'Fire from the window', aimOut: 'Weapon out of the window', armOut: 'Weapon at the wheel', menuUp: 'Choose', confirm: 'Confirm', back: 'Back',
    },
    postal: { done: 'Completed', returned: 'Returned', retry: 'Retry', leave: 'Leave' },
    slip: {
      arrest: { title: 'Offence notice' }, hospital: { title: 'Hospital discharge' }, place: 'Place', offence: 'Offence', alert: 'Alert {level}', fine: 'Fine', bill: 'Bill', weapons: 'Weapons seized', yes: 'Yes', no: 'No', go: 'Continue',
    },
    hud: { health: 'Health', armour: 'Armour', alert: 'Alert {level}', map: 'Map of the surroundings' },
    demo: {
      title: 'Fresh cargo', text: 'Deliver the crates to the square', next: 'Drive back to the quay without a scratch on the van', cargo: 'Cargo', speaker: 'Tia Graça', line: 'Take the van to the quay and bring it back in one piece.',
      unlocked: 'Street races unlocked', paid: 'paid for the cargo', repair: 'spent at the yard', warning: 'The road at Guincho is closed.', unlock: 'Unlocked: Street races', reason: 'The cargo got wet.', enter: 'Get in', talk: 'Talk',
    },
  },
  pt: {
    menu: { map: 'Mapa', music: 'Música', settings: 'Definições', keys: 'Botões e teclas', credits: 'Créditos', quit: 'Sair para o ecrã inicial' },
    set: { map: 'Mapa pequeno', north: 'Norte em cima', heading: 'Rumo em cima', traffic: 'Trânsito', fullscreen: 'Ecrã inteiro', music: 'Volume da música', assist: 'Ajuda à direção', assistNote: 'Com as teclas: alivia o volante quando o carro derrapa.' },
    quit: { saved: 'O jogo fica guardado. Podes continuar daqui quando quiseres.', lost: 'Este navegador não deixa guardar: o jogo só continua enquanto esta página estiver aberta.', yes: 'Sair para o ecrã inicial' },
    radio: { off: 'Rádio desligado', next: 'Estação seguinte', prev: 'Estação anterior', open: 'Rádio', pick: 'A sintonizar…', none: 'Escolhe uma estação para ouvir.' },
    keys: { device: 'Mostrar para', kbm: 'Teclado', gamepad: 'Comando', touch: 'Toque', foot: 'A pé', vehicle: 'Ao volante', menu: 'No menu' },
    key: { mouse: 'Rato', leftStick: 'Manípulo esquerdo', rightStick: 'Manípulo direito' },
    touch: { stick: 'Manípulo', drag: 'Arrastar na imagem', brim: 'Manípulo até à borda', playing: 'Pausa, Jogar', note: 'Botão da nota', tap: 'Tocar', arrow: 'Seta no topo', steer: 'Botões ou cursor', aim: 'Botão da mira', reload: 'Setas redondas', weapon: 'Botão pequeno da arma', fire: 'Botão da arma' },
    action: {
      moveY: 'Andar', look: 'Olhar em volta', sprint: 'Correr', jump: 'Saltar, trepar', crouch: 'Agachar', interact: 'Usar, falar', enterExit: 'Entrar ou sair', attack: 'Bater, disparar', aim: 'Apontar', reload: 'Recarregar',
      weaponNext: 'Arma seguinte', weaponPrev: 'Arma anterior', cameraNext: 'Câmara', map: 'Mapa', pause: 'Pausa', throttle: 'Acelerar', brake: 'Travar, recuar', steer: 'Virar', handbrake: 'Travão de mão',
      horn: 'Buzina', headlights: 'Faróis', lookBack: 'Olhar para trás', radioNext: 'Estação seguinte', radioPrev: 'Estação anterior', fireOut: 'Disparar da janela', aimOut: 'Arma fora da janela', armOut: 'Arma ao volante', menuUp: 'Escolher', confirm: 'Confirmar', back: 'Voltar',
    },
    postal: { done: 'Cumprida', returned: 'Devolvido', retry: 'Repetir', leave: 'Sair' },
    slip: {
      arrest: { title: 'Auto de notícia' }, hospital: { title: 'Alta hospitalar' }, place: 'Local', offence: 'Infração', alert: 'Alerta {level}', fine: 'Coima', bill: 'Conta', weapons: 'Armas apreendidas', yes: 'Sim', no: 'Não', go: 'Continuar',
    },
    hud: { health: 'Saúde', armour: 'Colete', alert: 'Alerta {level}', map: 'Mapa dos arredores' },
    demo: {
      title: 'Carga fresca', text: 'Entrega as caixas no largo', next: 'Volta ao cais sem um risco na carrinha', cargo: 'Carga', speaker: 'Tia Graça', line: 'Leva a carrinha ao cais e trá-la de volta inteira.',
      unlocked: 'Corridas de rua desbloqueadas', paid: 'pela carga entregue', repair: 'gastos na oficina', warning: 'A estrada do Guincho está cortada.', unlock: 'Desbloqueado: Corridas de rua', reason: 'A carga molhou-se.', enter: 'Entrar', talk: 'Falar',
    },
  },
};
