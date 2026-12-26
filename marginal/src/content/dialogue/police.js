/**
 * What officers say, by temper: `police.talk.<temper>.<what>`, in both languages. Two or more under one `what`: one of them is drawn. Short: two lines on a phone hold about 80 letters.
 *
 *   hello    at the window or before him, a check      why      the same after an offence, before `police.reason.<kind>`
 *   known    he has seen this plate or this face       pass     nothing against him
 *   warn     it stays with a word                      fine     it costs him the fine
 *   talkYes  he lets himself be talked round           talkNo   he does not
 *   take     (bent) the note is gone                   again    (bent) the same giver as before
 *   refuse   he does not take money                    stolen   the papers are of somebody else
 *   out      he gets out of the car unasked            drop     a weapon in his hand
 *   thanks   he has put it away                        pocket   a firearm under the coat
 *   body     what lies on the back seat                wait     he gets no answer
 *   notHere  he stands in the lane of a fast road
 *   foot     { … } what is said instead while he is not at the wheel: nothing in it, nor in what else is drawn then, may speak of a car. Drawn by `talk` in src/ai/police/index.js
 * No greeting names an hour: they are drawn at any.
 * `calls`: what they shout to each other in a pursuit and in a fight, `police.call.<what>`. `reason`: what he is told he has done. `badge`: colleagues of the player when he carries the badge.
 */
export default {
  en: {
    talk: {
      book: {
        hello: ['Police. Routine check. Papers, please.', 'Police. Engine off. Licence and papers of the car.'], why: ['Your papers, please.', 'Engine off, please.'], known: ['I have this down in my notebook. Papers.', 'We have been looking out for you. Papers, please.'],
        pass: ['All in order. Drive safely.', 'Everything is up to date. Good journey.'], warn: ['This once, a warning. It goes on record.'], fine: ['Here is your fine. You have the right to object.'], talkYes: ['The law allows me one warning. That was it.'], talkNo: ['I only write down what I saw.'],
        refuse: ['Is that money? That is an offence. Out of the car.', 'You have just made this a great deal worse.'], stolen: ['These papers are not for this car. Step out.'], out: ['Back in the vehicle. Now.'], drop: ['Weapon! On the ground! Now!'], thanks: ['Hands where I can see them.'], pocket: ['And this firearm? Where is the permit?'], body: ['What is that on the back seat? Do not move!'], wait: ['I am waiting for your papers.'], notHere: ['Not in the traffic lane! Over to the side!'],
        foot: { hello: ['Police. Routine check. Papers, please.', 'Police. One moment. Your papers.'], why: ['Your papers, please.', 'One moment, please. Police.'], pass: ['All in order. Good day to you.', 'Everything is up to date. You may go.'], refuse: ['Is that money? That is an offence.', 'You have just made this a great deal worse.'] },
      },
      easy: {
        hello: ['Hello, boss. Just the papers and off you go.', 'All right? Quick look at the papers.'], why: ['Easy does it, friend.', 'What was the hurry?'], known: ['Don’t I know you from somewhere?', 'You again. What is it this time?'],
        pass: ['Good as gold. Off you go.', 'All fine. Mind the seagulls.'], warn: ['Go on, I did not see it. Just this once.'], fine: ['Sorry, boss. This one I have to write down.'], talkYes: ['Ha! I have heard worse. Go on, be off.', 'All right, all right. Go home.'], talkNo: ['Nice story. The fine stays, though.'],
        refuse: ['Oh, you should not have done that.', 'Put that away... no. Too late. Out you get.'], stolen: ['Funny. In the photo you are a lady of seventy. Out.'], out: ['Stretching your legs? Fine by me.'], drop: ['Whoa, whoa! Put that thing down!'], thanks: ['There. Now we can talk like people.'], pocket: ['You are going fishing with that, are you?'], body: ['Is he asleep...? Mother of God. Stay there!'], wait: ['No hurry. But my feet are killing me.'], notHere: ['Not here, they will run us both over! To the side!'],
        foot: { why: ['Easy does it, friend.', 'Come here a moment, friend.'], refuse: ['Oh, you should not have done that.', 'Put that away... no. Too late.'] },
      },
      nervous: {
        hello: ['Hands on the wheel! I mean... papers. Please.', 'Stop there. Good. Papers. Slowly.'], why: ['Do not move! Papers!', 'I saw that. I saw it!'], known: ['It is him. It is that car, I am sure!', 'I know that face. I know it.'],
        pass: ['All right. All right. You can go.', 'It is... yes, it is in order. Go.'], warn: ['Go. Before I change my mind.'], fine: ['I am fining you. Sign. No, there.'], talkYes: ['Fine, fine! Just go!'], talkNo: ['Do not confuse me! A fine is a fine!'],
        refuse: ['He is bribing me! Hands! Show me your hands!'], stolen: ['This is not your car! It is not your car!'], out: ['Stay in the car! Stay in!'], drop: ['Gun! He has a gun! Drop it!'], thanks: ['Good. Good. Nobody move.'], pocket: ['He has a gun on him! Easy... easy...'], body: ['There is a... there is a body in there!'], wait: ['Well? Say something!'], notHere: ['Are you mad? Get off the road!'],
        foot: { hello: ['Hands out of your pockets! I mean... papers. Please.', 'Stop there. Good. Papers. Slowly.'], known: ['It is him. It is him, I am sure!', 'I know that face. I know it.'] },
      },
      bent: {
        hello: ['Nice car. Expensive to run, is it?', 'Well, well. Let us see what we can find.'], why: ['That is going to cost you. One way or another.', 'We have a problem, you and I.'], known: ['Everybody is talking about this car.', 'That face is worth something to somebody.'],
        pass: ['Pity. All in order.', 'Clean. This time.'], warn: ['You owe me one.'], fine: ['Fine, then. The State thanks you.'], talkYes: ['You are lucky. My coffee is getting cold.'], talkNo: ['Words do not pay for petrol.'],
        take: ['I saw nothing. You neither. Off you go.', 'There. That is how people understand each other.'], again: ['Our friend. The usual, and we are done.'], stolen: ['Not your car. That is a problem with a price.'], out: ['No need to get out. We can settle it here.'], drop: ['Easy, cowboy. Put it away.'], thanks: ['Better. Now, where were we?'], pocket: ['Nice piece. Shame about the permit.'], body: ['No. Not for any money. Hands up!'], wait: ['Time is money, friend.'], notHere: ['Not here, in front of everybody. To the side.'],
        foot: { hello: ['Nice jacket. Expensive, was it?', 'Well, well. Let us see what we can find.'], known: ['Everybody is talking about you.', 'That face is worth something to somebody.'], talkNo: ['Words do not pay my rent.'] },
      },
    },
    reason: {
      speeding: 'You were driving far too fast.', wrongWay: 'You were on the wrong side of the road.', redLight: 'That lamp was red.', pavement: 'The pavement is for people.', parkedCar: 'You hit a parked car.', crash: 'You ran into somebody.', punch: 'Somebody says you hit him.', policeHit: 'That is a police car you hit.', threat: 'You threatened somebody.', carTheft: 'That car is reported stolen.', wanted: 'You are wanted.', other: 'You know why I stopped you.',
    },
    call: {
      help: ['Officer down! Send everybody!', 'We need help here!'], cover: ['Get behind something!', 'Cover!'], side: ['I am going round the side!', 'Keep him busy, I am going round!'], spread: ['You that way, I this way.', 'Spread out!'], hide: ['Look behind the cars.', 'Check that corner.'], clear: ['Nothing here.', 'Clear!'], found: ['There he is!', 'Here! He is here!'], cut: ['We are ahead of him. Closing the street.', 'I will meet him at the junction.'], enough: ['Let him go. Not worth it.', 'I am not running after that.'],
    },
    badge: { hello: ['At your service, inspector.', 'Inspector. Need anything?'], come: ['On our way, inspector.'], here: ['Here we are, inspector. Who is it?'], take: ['We will take him from here.'], saw: ['I saw that, inspector.', 'I did not like that, inspector.'], booked: ['In you go. Sign here, inspector.'], short: ['The report said more than this, inspector.'] },
  },
  pt: {
    talk: {
      book: {
        hello: ['Polícia. Operação de rotina. Documentos, por favor.', 'Polícia. Desligue o motor. Carta e documentos.'], why: ['Os seus documentos, por favor.', 'Desligue o motor, por favor.'], known: ['Tenho isto apontado no bloco. Documentos.', 'Temos andado à sua procura. Documentos.'],
        pass: ['Está tudo em ordem. Boa viagem.', 'Tudo em dia. Conduza com cuidado.'], warn: ['Desta vez é um aviso. Fica registado.'], fine: ['Aqui tem a coima. Pode reclamar por escrito.'], talkYes: ['A lei permite-me um aviso. Foi este.'], talkNo: ['Eu só escrevo o que vi.'],
        refuse: ['Isso é dinheiro? Isso é crime. Saia do carro.', 'Acaba de tornar isto muito pior.'], stolen: ['Estes documentos não são deste carro. Saia.'], out: ['Volte para a viatura. Já.'], drop: ['Arma! No chão! Já!'], thanks: ['Mãos onde eu as veja.'], pocket: ['E esta arma? Onde está a licença?'], body: ['O que é aquilo no banco de trás? Quieto!'], wait: ['Estou à espera dos documentos.'], notHere: ['Na faixa de rodagem não! Encoste à berma!'],
        foot: { hello: ['Polícia. Operação de rotina. Documentos, por favor.', 'Polícia. Um momento. Os seus documentos.'], why: ['Os seus documentos, por favor.', 'Um momento, por favor. Polícia.'], pass: ['Está tudo em ordem. Passe bem.', 'Tudo em dia. Pode seguir.'], refuse: ['Isso é dinheiro? Isso é crime.', 'Acaba de tornar isto muito pior.'] },
      },
      easy: {
        hello: ['Então, chefe. É só ver os documentos.', 'Tudo bem? Uma vista de olhos aos papéis.'], why: ['Calma aí, amigo.', 'Que pressa era essa?'], known: ['Eu não o conheço de algum lado?', 'Outra vez o senhor. O que foi agora?'],
        pass: ['Impecável. Siga lá.', 'Tudo bem. Cuidado com as gaivotas.'], warn: ['Vá, eu não vi nada. Só desta vez.'], fine: ['Desculpe lá, chefe. Esta tenho de passar.'], talkYes: ['Ah! Já ouvi piores. Vá, siga.', 'Pronto, pronto. Vá para casa.'], talkNo: ['Bonita história. Mas a coima fica.'],
        refuse: ['Ai, isso é que não devia ter feito.', 'Guarde lá isso... não. Já é tarde. Saia.'], stolen: ['Tem graça. Na foto é uma senhora de setenta. Saia.'], out: ['A esticar as pernas? Por mim, tudo bem.'], drop: ['Eh, eh! Largue lá isso!'], thanks: ['Pronto. Agora já falamos como gente.'], pocket: ['Vai à pesca com isso, é?'], body: ['Está a dormir...? Nossa Senhora. Quieto aí!'], wait: ['Sem pressa. Mas já me doem os pés.'], notHere: ['Aqui não, que nos atropelam aos dois! À berma!'],
        foot: { why: ['Calma aí, amigo.', 'Chegue aqui um instante, amigo.'], refuse: ['Ai, isso é que não devia ter feito.', 'Guarde lá isso... não. Já é tarde.'] },
      },
      nervous: {
        hello: ['Mãos no volante! Quer dizer... documentos. Por favor.', 'Fique aí. Isso. Documentos. Devagar.'], why: ['Não se mexa! Documentos!', 'Eu vi. Eu vi isso!'], known: ['É ele. É aquele carro, tenho a certeza!', 'Conheço essa cara. Conheço.'],
        pass: ['Está bem. Está bem. Pode ir.', 'Está... sim, está em ordem. Siga.'], warn: ['Vá-se embora. Antes que eu mude de ideias.'], fine: ['Vou multá-lo. Assine. Não, aí.'], talkYes: ['Pronto, pronto! Vá-se embora!'], talkNo: ['Não me baralhe! Uma coima é uma coima!'],
        refuse: ['Está a subornar-me! Mãos! Mostre as mãos!'], stolen: ['Este carro não é seu! Não é seu!'], out: ['Fique no carro! Lá dentro!'], drop: ['Arma! Ele tem uma arma! Largue-a!'], thanks: ['Isso. Isso. Ninguém se mexe.'], pocket: ['Ele está armado! Calma... calma...'], body: ['Está ali um... está ali um corpo!'], wait: ['Então? Diga qualquer coisa!'], notHere: ['Está doido? Saia da estrada!'],
        foot: { hello: ['Mãos fora dos bolsos! Quer dizer... documentos. Por favor.', 'Fique aí. Isso. Documentos. Devagar.'], known: ['É ele. É ele, tenho a certeza!', 'Conheço essa cara. Conheço.'] },
      },
      bent: {
        hello: ['Belo carro. Sai caro, não sai?', 'Ora, ora. Vamos lá ver o que se arranja.'], why: ['Isto vai custar-lhe. De uma maneira ou de outra.', 'Temos aqui um problema, nós os dois.'], known: ['Não se fala de outra coisa senão deste carro.', 'Essa cara vale alguma coisa para alguém.'],
        pass: ['Que pena. Tudo em ordem.', 'Limpo. Desta vez.'], warn: ['Fica a dever-me uma.'], fine: ['Então é a coima. O Estado agradece.'], talkYes: ['Tem sorte. O meu café está a arrefecer.'], talkNo: ['Conversa não paga gasolina.'],
        take: ['Eu não vi nada. Nem o senhor. Siga.', 'Ora aí está. A falar é que a gente se entende.'], again: ['O nosso amigo. O costume, e está feito.'], stolen: ['O carro não é seu. É um problema com preço.'], out: ['Não precisa de sair. Resolve-se aqui.'], drop: ['Calma, valentão. Guarde lá isso.'], thanks: ['Melhor. Ora, onde é que íamos?'], pocket: ['Bela peça. Pena a licença.'], body: ['Não. Nem por dinheiro nenhum. Mãos no ar!'], wait: ['Tempo é dinheiro, amigo.'], notHere: ['Aqui não, à frente de toda a gente. À berma.'],
        foot: { hello: ['Belo casaco. Saiu caro, não saiu?', 'Ora, ora. Vamos lá ver o que se arranja.'], known: ['Não se fala de outra coisa senão de si.', 'Essa cara vale alguma coisa para alguém.'], talkNo: ['Conversa não me paga a renda.'] },
      },
    },
    reason: {
      speeding: 'Ia depressa de mais.', wrongWay: 'Ia em contramão.', redLight: 'O sinal estava vermelho.', pavement: 'O passeio é para os peões.', parkedCar: 'Bateu num carro estacionado.', crash: 'Bateu noutro carro.', punch: 'Dizem que agrediu alguém.', policeHit: 'Bateu num carro da polícia.', threat: 'Ameaçou uma pessoa.', carTheft: 'Esse carro foi dado como roubado.', wanted: 'O senhor é procurado.', other: 'Sabe bem porque o mandei parar.',
    },
    call: {
      help: ['Agente ferido! Mandem toda a gente!', 'Precisamos de ajuda aqui!'], cover: ['Protejam-se!', 'Abriguem-se!'], side: ['Vou dar a volta!', 'Entretém-no, que eu vou pelo lado!'], spread: ['Tu por ali, eu por aqui.', 'Espalhem-se!'], hide: ['Vejam atrás dos carros.', 'Vê aquela esquina.'], clear: ['Aqui não está.', 'Limpo!'], found: ['Está ali!', 'Aqui! Está aqui!'], cut: ['Estamos à frente dele. Vamos fechar a rua.', 'Apanho-o no cruzamento.'], enough: ['Deixa-o ir. Não vale a pena.', 'Eu é que não corro atrás daquilo.'],
    },
    badge: { hello: ['Às ordens, inspetor.', 'Inspetor. Precisa de alguma coisa?'], come: ['Vamos a caminho, inspetor.'], here: ['Cá estamos, inspetor. Quem é?'], take: ['Nós levamo-lo daqui.'], saw: ['Eu vi isso, inspetor.', 'Não gostei disso, inspetor.'], booked: ['Entre lá. Assine aqui, inspetor.'], short: ['O auto falava em mais do que isto, inspetor.'] },
  },
};
