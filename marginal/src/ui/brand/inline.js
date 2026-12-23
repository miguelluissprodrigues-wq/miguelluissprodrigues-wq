/**
 * The part of the title that stands in `index.html` itself: the first picture and the lockup, between the comments
 * `brand:…` and `/brand:…`. Not loaded by the game: `BRAND_WRITE=1 node --test tests/unit/brand.inline.test.mjs` writes it, the same
 * test without the variable checks that the page still has what the code draws.
 */
import { CARDS, cardMarkup, cardStyle } from './cards.js';
import { lockup } from './lockup.js';
import { stamp } from './stamp.js';

const { id } = CARDS[0];
const PARTS = {
  card: () => `<div class="postcard" data-card="${id}" style="${cardStyle(id)}">${cardMarkup(id)}</div>`,
  lockup: () => lockup({ id: 'lockup-title' }),
  stamp: () => stamp(id),
};

/** @param {string} html of the page @returns {string} the page with the parts drawn anew */
export function inlineBrand(html) {
  let out = html;
  for (const [name, draw] of Object.entries(PARTS)) {
    const pattern = new RegExp(`(<!--brand:${name}-->)[\\s\\S]*?(<!--/brand:${name}-->)`);
    if (!pattern.test(out)) throw new Error('index.html has no place for ' + name);
    out = out.replace(pattern, (_, open, close) => open + draw() + close);
  }
  return out;
}
