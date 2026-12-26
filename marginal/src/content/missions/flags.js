/**
 * What the choices of the saga leave behind (docs/STORY.md 4.9, 7.2, 7.4). The rule of inheritance: a flag is read as at most one number, one stance and one line, and has a default.
 * `validate.js` holds this table against the missions. The flags are kept as `'<mission>.<flag>'` in the save of `missions`.
 *
 *   mission   who writes it (one that is not in the catalogue yet is waited for)
 *   values    the answers; `other`: the one that counts where he never chose
 *   number    answer → { figure: what it adds }, one figure an answer. Money in contos
 *   stance    { of, by }: a word about somebody, for whoever plays his part: `missions.saga.stance(of)`
 *   line      { mission, step, says }: the one line of the present that it changes; into which stands there, `{ line, by: flag, is: { answer: line } }`
 */
export const FLAGS = {
  'vespera.stop': {
    mission: 'vespera', values: ['papers', 'bottle', 'ran'], other: 'papers',
    number: { papers: { marbles: 1 }, ran: { marbles: 2 } }, stance: { of: 'patrols', by: { ran: 'remember' } }, line: { mission: 'carga', step: 'layby', says: 'ze.go' },
  },
  'latas.aviso': {
    mission: 'latas', values: ['wait', 'warn'], other: 'wait',
    number: { warn: { debt: -300 } }, stance: { of: 'fortunata', by: { wait: 'owes', warn: 'cold' } }, line: { mission: 'carga', step: 'fortunata', says: 'fortunata.mare' },
  },
  'nevoeiro.paga': {
    mission: 'nevoeiro', values: ['suitcase', 'paper'], other: 'suitcase',
    number: { paper: { debt: -900 } }, stance: { of: 'oldtown', by: { suitcase: 'warm', paper: 'cold' } }, line: { mission: 'ingles', step: 'drive', says: 'nigel.breeze' },
  },
  'farol.van': {
    mission: 'farol', values: ['name', 'search', 'farol'], other: 'name',
    number: { name: { standing: 10 }, search: { standing: 10 }, farol: { account: 10 } }, stance: { of: 'gouveia', by: { name: 'wary', search: 'enemy', farol: 'sells' } },
  },
  'valores.saco': {
    mission: 'valores', values: ['count', 'skim'], other: 'count',
    number: { count: { standing: 15 }, skim: { account: 300 } }, stance: { of: 'vintem', by: { count: 'vouches' } },
  },
  'auto.linha': {
    mission: 'auto', values: ['alive', 'drowned'], other: 'alive',
    number: { alive: { standing: 20 }, drowned: { account: 500 } }, stance: { of: 'quarter', by: { alive: 'cold', drowned: 'warm' } },
  },
};

/** What a mission leaves whatever he chose. */
export const FIXED = { latas: { marbles: 1 } };

/** What each lead has when his story begins. Contos; `standing` as `heat.setBadge` has it. `marbles`: how many Zé owes Lápis; one tally for both. */
export const BEGINNING = { street: { debt: 1500 }, badge: { account: 0, standing: 40, suspicion: 0 } };
