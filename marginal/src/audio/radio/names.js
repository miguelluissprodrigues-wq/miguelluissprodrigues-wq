/**
 * Invented artists and titles, put together from word lists in Portuguese and English. Every station has a small house of
 * artists who come back; a title belongs to one piece. No name here is meant to be that of anybody who exists.
 */
import { hashString, mulberry32 } from '../../core/hash.js';

// [word, m|f, plural?]
const THINGS = {
  marginal98: [['Farol', 'm'], ['Néon', 'm'], ['Varanda', 'f'], ['Miragem', 'f'], ['Cassete', 'f'], ['Holofote', 'm']],
  fadoeletrico: [['Candeeiro', 'm'], ['Xaile', 'm'], ['Travessa', 'f'], ['Azulejo', 'm'], ['Fagulha', 'f'], ['Telhado', 'm']],
  baialounge: [['Esplanada', 'f'], ['Limoeiro', 'm'], ['Toldo', 'm'], ['Enseada', 'f'], ['Chapéu', 'm'], ['Laranjada', 'f']],
  linhanoite: [['Semáforo', 'm'], ['Túnel', 'm'], ['Faísca', 'f'], ['Turbina', 'f'], ['Asfalto', 'm'], ['Bobina', 'f']],
  ondaatlantica: [['Batuque', 'm'], ['Jangada', 'f'], ['Papagaio', 'm'], ['Malagueta', 'f'], ['Coqueiro', 'm'], ['Canoa', 'f']],
  classicadacosta: [['Ateliê', 'm'], ['Janela', 'f'], ['Pavilhão', 'm'], ['Falésia', 'f'], ['Jardim', 'm'], ['Biblioteca', 'f']],
};
const KINDS = [['Lilás', 'Lilás'], ['Oblíquo', 'Oblíqua'], ['Distraído', 'Distraída'], ['de Papel', 'de Papel'], ['Submerso', 'Submersa'], ['das Sete e Meia', 'das Sete e Meia'], ['Emprestado', 'Emprestada'], ['de Veludo', 'de Veludo'], ['Salgado', 'Salgada']];
const FORMS = {
  marginal98: ['{x}', '{x}', '{x} e Companhia'], fadoeletrico: ['{x}', 'Trio {x}'], baialounge: ['Quarteto {x}', 'Trio {x}', '{x} Quintet'], linhanoite: ['{x}', 'Sistema {x}', '{x} 04'],
  ondaatlantica: ['Banda {x}', 'Conjunto {x}', '{x}'], classicadacosta: ['Trio {x}', 'Ensemble {x}', 'Quarteto {x}'],
};

/** Twelve titles and more for each station, half in each language. */
const TITLES = {
  marginal98: ['Última Luz na Curva', 'Paredão às Oito', 'Vidros Abertos', 'Verão em Repetição', 'Sal no Painel', 'Contraluz da Baía', 'Polaroids of the Pier', 'Seven Shades of Orange', 'Headlights at Low Tide', 'Postcards We Kept', 'Slow Sunday Engine', 'The Tide Knows My Number', 'Radio in the Sand'],
  fadoeletrico: ['Rua sem Número', 'Doze Cordas e um Fio', 'A Chuva Deve-me Dinheiro', 'Corrente Alterna', 'Lamparina', 'Carta que Não Mandei', 'Stairs After Midnight', 'Copper and Rosewood', 'The Unlit Window', 'A Debt of Rain', 'Tram Line, Broken Heart', 'Second Name for Longing', 'Curto-Circuito'],
  baialounge: ['Gelo e Hortelã', 'Sombra Emprestada', 'Mesa para Três', 'Barco sem Pressa', 'Conversa de Guarda-Sol', 'Meio-Dia e Tal', 'Two Chairs, One Umbrella', 'The Waiter Hums', 'Linen Shirt', 'Lemon on the Side', 'Closed on Mondays', 'Small Boats, Long Lunch', 'Areia no Sapato'],
  linhanoite: ['Km 14', 'Faixa da Esquerda', 'Ponto de Embraiagem', 'Portagem Fechada', 'Sexta Velocidade', 'Quarta-Feira, 03:40', 'Overpass', 'Cold Start', 'Amber Phase', 'Sodium Light', 'Empty Exit', 'Torque Curve', 'Rotunda Infinita'],
  ondaatlantica: ['Descalça na Areia', 'Vizinha do Terceiro', 'Caldo Quente', 'Põe Mais Alto', 'Segura Essa Anca', 'Domingo no Quintal', 'Barefoot Parliament', 'Pepper in the Shoes', 'Dance the Rent Away', 'Harbour Party', 'Auntie Turned It Up', 'Mango Season', 'Roda de Vento'],
  classicadacosta: ['Maré Vaza, Devagar', 'Estudo para uma Janela', 'Canção do Guarda-Marinha', 'Nevoeiro a Nascente', 'Três Passos no Paredão', 'Carta de Inverno', 'Letter to the Lighthouse Keeper', 'Gardens in October', 'A Room Facing West', 'Slow Boats', 'The Empty Bandstand', 'Rain on the Long Pier', 'Prelúdio da Neblina'],
};

export const HOUSES = Object.fromEntries(Object.keys(THINGS).map((id) => {
  const r = mulberry32(hashString('radio.house.' + id)); const kinds = KINDS.slice(); return [id, THINGS[id].map(([word, g], i) => { const [m, f] = kinds.splice(Math.floor(r() * kinds.length), 1)[0]; return FORMS[id][i % FORMS[id].length].replace('{x}', `${word} ${g === 'm' ? m : f}`); })];
}));

/** Artist and title of a piece. @param {string} station @param {number} number @returns {{ artist: string, title: string }} */
export function nameOf(station, number) {
  const house = HOUSES[station]; const titles = TITLES[station]; const r = mulberry32(hashString('radio.name.' + station)); const from = Math.floor(r() * titles.length);
  return { artist: house[(number * 5 + from) % house.length], title: titles[(number * 5 + from) % titles.length] };
}

export { TITLES };
