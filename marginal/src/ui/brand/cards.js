/**
 * The ten title pictures (GAME_DESIGN C6): one of our people at one of the coast's public places each, from dawn to a
 * neon night. A picture is 1280 × 720 in four layers that drift apart while it slides in.
 */
import { Pen } from './draw.js';
import tico from './cards/tico.js';
import graca from './cards/graca.js';
import bia from './cards/bia.js';
import rocha from './cards/rocha.js';
import fortunata from './cards/fortunata.js';
import salvaterra from './cards/salvaterra.js';
import nigel from './cards/nigel.js';
import quintela from './cards/quintela.js';
import iris from './cards/iris.js';
import caixao from './cards/caixao.js';

/** Order of the show. `focus`: x of the figure, 0…1280, kept in the middle of an upright screen. */
export const CARDS = [
  { id: 'tico', build: tico, focus: 792 },
  { id: 'graca', build: graca, focus: 760 },
  { id: 'rocha', build: rocha, focus: 772 },
  { id: 'iris', build: iris, focus: 776 },
  { id: 'bia', build: bia, focus: 794 },
  { id: 'fortunata', build: fortunata, focus: 776 },
  { id: 'salvaterra', build: salvaterra, focus: 744 },
  { id: 'nigel', build: nigel, focus: 796 },
  { id: 'caixao', build: caixao, focus: 780 },
  { id: 'quintela', build: quintela, focus: 780 },
];
export const LAYERS = ['far', 'middle', 'figure', 'light'];

const find = (id) => {
  const card = CARDS.find((c) => c.id === id);
  if (!card) throw new RangeError('no such card: ' + id);
  return card;
};

/** @param {string} id @returns {{ far: string, middle: string, figure: string, light: string }} SVG content in 1280 × 720 */
export const layersOf = (id) => find(id).build(new Pen('pc-' + id));

/** The inner markup of a `.postcard`: one `<svg>` per layer. Cropped to the lower middle of the picture. */
export function cardMarkup(id) {
  const layers = layersOf(id);
  return LAYERS.map((name) => `<svg class="${name}" viewBox="0 0 1280 720" preserveAspectRatio="xMidYMax slice" aria-hidden="true">${layers[name]}</svg>`).join('');
}

/** The style of a `.postcard`: where its figure stands, as a fraction of the width. */
export const cardStyle = (id) => `--fx:${(find(id).focus / 1280).toFixed(3)}`;
