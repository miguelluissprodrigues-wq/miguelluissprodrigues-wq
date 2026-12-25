/** Words of the calendar and of the card. */
import { PARTS } from '../../content/eras.js';

const parts = (k) => Object.fromEntries(PARTS.map((p) => [p.id, { title: p.title[k], line: p.line[k], name: p.id === 'now' ? ['Today', 'Hoje'][k] : `${p.years} · ${p.title[k]}` }]));

export const STRINGS = {
  en: {
    year: 'Year', date: '{d} {m} {y}', part: parts(0),
    month: { 1: 'Jan', 2: 'Feb', 3: 'Mar', 4: 'Apr', 5: 'May', 6: 'Jun', 7: 'Jul', 8: 'Aug', 9: 'Sep', 10: 'Oct', 11: 'Nov', 12: 'Dec' },
    weekday: { 0: 'Sunday', 1: 'Monday', 2: 'Tuesday', 3: 'Wednesday', 4: 'Thursday', 5: 'Friday', 6: 'Saturday' },
    conto: 'one conto', contos: '{n} contos', paus: '{n} paus',
  },
  pt: {
    year: 'Ano', date: '{d} {m} {y}', part: parts(1),
    month: { 1: 'jan', 2: 'fev', 3: 'mar', 4: 'abr', 5: 'mai', 6: 'jun', 7: 'jul', 8: 'ago', 9: 'set', 10: 'out', 11: 'nov', 12: 'dez' },
    weekday: { 0: 'domingo', 1: 'segunda-feira', 2: 'terça-feira', 3: 'quarta-feira', 4: 'quinta-feira', 5: 'sexta-feira', 6: 'sábado' },
    conto: 'um conto', contos: '{n} contos', paus: '{n} paus',
  },
};
