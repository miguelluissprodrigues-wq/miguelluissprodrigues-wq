/** Our own small drawings (GAME_DESIGN 7): one path set each, filled with `currentColor` unless a colour is named. */
const box = (w, h, inner, more = '') => `<svg viewBox="0 0 ${w} ${h}" aria-hidden="true"${more}>${inner}</svg>`;

export const ICONS = {
  heart: box(14, 14, '<path d="M7 12.6L1.7 7.2A3.2 3.2 0 011.6 2.8 3.2 3.2 0 016.2 2.6L7 3.5l.8-.9a3.2 3.2 0 014.6.2 3.2 3.2 0 01-.1 4.4z"/>'),
  shield: box(14, 14, '<path d="M7 .9l5.4 1.8v4.1c0 3-2.1 5.2-5.4 6.4C3.7 12 1.6 9.8 1.6 6.8V2.7z"/><path d="M7 3v8c2-.9 3.4-2.3 3.4-4.3V4.1z" fill="#1B1B1D" opacity=".35"/>'),
  // A siren lamp: a dome on a short base, with the bright band of its bulb.
  siren: box(14, 14, '<path class="glass" d="M2.6 9.8V6.4a4.4 4.4 0 018.8 0v3.4z"/><path d="M5 9V6.6a2 2 0 012-2V9z" fill="#fff" opacity=".55"/><path d="M1.4 10.6h11.2v2.2H1.4z" fill="#F3EBD2"/>'),
  wrench: box(18, 18, '<path d="M15.9 4.9l-2.7 2.7-2.4-.5-.5-2.4L13 2a4.7 4.7 0 00-6 5.8L1.8 13a2.3 2.3 0 003.2 3.2L10.2 11a4.7 4.7 0 005.7-6.1z"/>'),
  note: box(24, 24, '<path d="M9 4.5L20 2v13.2a3.3 3.3 0 11-2.4-3.2V7.4L11.4 8.8v8.9A3.3 3.3 0 119 14.5z"/>'),
  left: box(24, 24, '<path d="M15.5 4L7 12l8.5 8 2-2-6.2-6 6.2-6z"/>'),
  right: box(24, 24, '<path d="M8.5 4L17 12l-8.5 8-2-2 6.2-6-6.2-6z"/>'),
  waypoint: box(12, 12, '<path d="M6 .6L11.4 6 6 11.4.6 6z" fill="#1F4E8C" stroke="#fff" stroke-width="1.2"/>'),
  mission: box(12, 14, '<path d="M2 1h1.6v12H2z" fill="#fff"/><path d="M3.6 1.4l7.6 2.9-7.6 3z" fill="#C4683F" stroke="#fff" stroke-width=".8"/>'),
  home: box(12, 12, '<path d="M6 .8l5.4 4.7H9.9v5.7H7.2V7.8H4.8v3.4H2.1V5.5H.6z" fill="#fff"/>'),
  activity: box(12, 12, '<circle cx="6" cy="6" r="4" fill="none" stroke="#2BA6A0" stroke-width="2.4"/>'),
  tick: box(12, 12, '<path d="M1 6.4l1.7-1.7 2.3 2.3L9.6 2 11 3.6 5 10.4z"/>'),
};

/**
 * Silhouettes of what is in the hand, 40 × 20, generic shapes that are no real model. Combat may name others: they show as `tool`.
 */
const ARMS = {
  fists: 'M9 6.5h13a4 4 0 014 4v1.8a4.5 4.5 0 01-4.5 4.5h-7A5.5 5.5 0 019 11.3zM26.6 8h5.9v7h-5.9z',
  bat: 'M4 14.6l1.6-2.4L30.5 4.4a3 3 0 012 5.5L7 15.6z',
  baton: 'M3 9h34v2.6H14v4h-2.8v-4H3z',
  pistol: 'M7 4.6h25v4.6H19.4l-1.2 2.4h-3.6L12.9 17H6.6l2.2-7.8H7z',
  revolver: 'M6 5.8l3-1.6h22v3H22.6v2.9h-5.4l-1.3 1.8h-3L11.3 17H5.2l2.7-7.9z',
  smg: 'M4 5h26V4h2.2v3.4H36v1.8h-7.4V11H24l-.9 7h-4.2l.9-7h-4.6L14 15.6H10L11 11H8.4L7 13.6H4z',
  shotgun: 'M2 11.6l9-4.8h27v2H26.4v2.2H17v-1.6h-3.4l-1.8 2.3L4 15.6z',
  rifle: 'M2 10.4l8.6-3.2 1.2-1h7V4.4H26v1.8h13v1.6H28.4V10H21l.6 4.6h-3.4L17 10h-3.2L11 11.8 3 15z',
  tool: 'M8 8h24v4.4H8z',
};
export const armIcon = (id) => box(40, 20, `<path d="${ARMS[id] || ARMS.tool}"/>`);
export const ARM_IDS = Object.keys(ARMS).filter((id) => id !== 'tool');
