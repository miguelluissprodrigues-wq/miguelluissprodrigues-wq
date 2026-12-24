/**
 * What moves on the title and loading screen: the sequence of pictures with its plate and stamp, the tips, and the two small
 * pages of the title menu. The first picture, the lockup and all CSS stand in `index.html` and are there before any script.
 *
 * It works beside the loading: a picture is built when its turn comes, in one go of a few ms, and the slide itself is a
 * CSS animation of transforms and opacity. When the game is revealed the nodes go.
 */
import { CARDS, cardMarkup, cardStyle } from './cards.js';
import { lockup } from './lockup.js';
import { stamp } from './stamp.js';
import { TIPS } from './strings.js';

const EVERY = 6000;                                // ms a picture stands
const SLIDE = 600;                                 // ms of the change; the CSS has the same

const make = (tag, className, parent) => {
  const e = document.createElement(tag);
  if (className) e.className = className;
  parent.append(e);
  return e;
};

export class TitleScreen {
  /**
   * @param {HTMLElement} card `#card`
   * @param {{ t: (key: string) => string, auto: boolean }} o `auto`: change by itself every six seconds; else only by `next()`
   */
  constructor(card, { t, auto }) {
    this.card = card;
    this.t = t;
    this.auto = auto;
    this.index = 0;
    this.running = false;
    this._deck = card.querySelector('.deck');
    this._plate = card.querySelector('.plate');
    this._stamp = card.querySelector('.stamp');
    this._tip = document.getElementById('card-tip');
    this._first = this._deck.innerHTML;
    this._menu = document.getElementById('card-menu');
    this._spent = [];                              // entries of the menu that was on show when the game was revealed
    this._gone = 0;
    this._timer = 0;
    this._old = 0;
    this._page = null;
    this.start();
  }

  /** The id of the picture on show. */
  get shown() {
    return CARDS[this.index].id;
  }

  /** Begin, or begin again after `stop` (back to the title). */
  start() {
    if (this.running) return;
    this.running = true;
    if (this._gone) this._clear();
    if (!this._deck.firstElementChild) {
      this._deck.innerHTML = this._first;
      this.index = 0;
    }
    this.relabel();
    this._wait();
  }

  /** The game is revealed: no more changes; the pictures go once the wipe is over. */
  stop() {
    if (!this.running) return;
    this.running = false;
    clearTimeout(this._timer);
    this.closePage();
    this._spent = [...this._menu.children];
    this._gone = setTimeout(() => this._clear(), SLIDE);
  }

  /** What the last showing left behind: its pictures and its dead menu. A menu drawn since then stays. */
  _clear() {
    clearTimeout(this._gone);
    this._gone = 0;
    this._deck.textContent = '';
    for (const e of this._spent) e.remove();
    this._spent = [];
  }

  _wait() {
    clearTimeout(this._timer);
    if (this.auto && this.running) this._timer = setTimeout(() => this.next(), EVERY);
  }

  /** The next picture slides in. */
  next() {
    this.show(CARDS[(this.index + 1) % CARDS.length].id);
  }

  /** @param {string} id of `CARDS` */
  show(id) {
    const index = CARDS.findIndex((c) => c.id === id);
    if (index < 0) throw new RangeError('no such card: ' + id);
    if (!this.running) return;
    this._wait();
    if (index === this.index) return;
    this.index = index;
    this._drop();
    const old = this._deck.lastElementChild;
    const e = make('div', 'postcard in', this._deck);
    e.dataset.card = id;
    e.style.cssText = cardStyle(id);
    e.innerHTML = cardMarkup(id);
    if (old) old.classList.replace('in', 'out') || old.classList.add('out');
    this._old = setTimeout(() => this._drop(), SLIDE + 100);
    this.relabel();
  }

  /** Remove what has slid away, and end the animations of what stands: it is then one still picture. */
  _drop() {
    clearTimeout(this._old);
    while (this._deck.childElementCount > 1) this._deck.firstElementChild.remove();
    this._deck.lastElementChild?.classList.remove('in', 'out');
  }

  /** Plate, stamp and tip of the picture on show, in the language of the game. */
  relabel() {
    const { t, shown } = this;
    const [name, line] = this._plate.children;
    name.textContent = t('core.title.name.' + shown);
    line.textContent = t('core.title.line.' + shown);
    if (this._stamp.dataset.card !== shown) {
      this._stamp.innerHTML = stamp(shown);
      this._stamp.dataset.card = shown;
    }
    this._tip.textContent = `${t('core.title.tip')} ${t(`core.title.tips.${(this.index % TIPS) + 1}`)}`;
    this._page?.fill();
  }

  // --- the pages of the menu ---------------------------------------------------------------

  /**
   * A page over the title: `'credits'` or `'newGame'`.
   * @param {'credits'|'newGame'} kind
   * @returns {HTMLElement} where the menu of the page belongs
   */
  openPage(kind) {
    this.closePage();
    const el = make('div', 'sheet', this.card);
    el.dataset.page = kind;
    const box = make('div', 'text', el);
    const fill = () => {
      const { t } = this;
      box.textContent = '';
      if (kind === 'newGame') {
        make('h2', '', box).textContent = t('core.title.newGame');
        make('p', '', box).textContent = t('core.title.newAsk');
        return;
      }
      make('div', 'mark', box).innerHTML = lockup({ id: 'lockup-credits' });
      for (const key of ['game', 'invented', 'code']) make('p', '', box).textContent = t('core.title.about.' + key);
      make('p', 'map', box).textContent = this.card.querySelector('.credit').textContent;
    };
    fill();
    this._page = { el, fill };
    this.card.classList.add('paged');
    return make('div', 'entries', el);
  }

  closePage() {
    this._page?.el.remove();
    this._page = null;
    this.card.classList.remove('paged');
  }
}
