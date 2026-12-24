/**
 * The mixing desk of each station: which instrument plays a part, how loud, where, with how much hall and echo.
 *
 * A part: `i` instrument, `g` gain, `p` place −1…1, `h`, `e` sends to hall and echo, `k` importance (who keeps a voice when there are too few: 9 stays longest),
 * `a d s r` envelope (s, s, share, s), `cut: [dark, bright]` low-pass in Hz by the brightness `c` of the note, `q`, `bite: [factor, s]`: the filter opens by
 * the factor at the start and falls back, `ring`: how much longer than written a struck note sounds, s; `pump: true`: gives way to the kick.
 * `echo`: time in beats, feedback, Hz, gain. `hall`: gain. `tone`: shelves below 160 Hz and above 4 kHz, dB. `trim`: brings all six to one loudness, a compromise between a full speaker and a phone's, measured
 * by `tests/e2e/radio.render.mjs`.
 */
const KIT = (o = {}) => ({
  kick: { i: 'kick', g: 0.9, k: 9 }, snare: { i: 'snare', g: 0.7, h: 0.12, k: 8 }, hat: { i: 'hat', g: 0.55, p: 0.22, k: 3 }, open: { i: 'open', g: 0.45, p: 0.22, k: 4 }, crash: { i: 'crash', g: 0.5, p: -0.3, h: 0.15, k: 4 }, clap: { i: 'clap', g: 0.5, p: 0.08, h: 0.2, k: 5 },
  shaker: { i: 'shaker', g: 0.5, p: -0.3, k: 3 }, tom: { i: 'tom', g: 0.7, p: 0.1, h: 0.2, k: 6 }, ...o,
});

export const DESKS = {
  marginal98: {
    parts: {
      ...KIT({ crash: { i: 'crash', g: 0.706, p: -0.3, h: 0.15, k: 4 }, tom: { i: 'tom', g: 0.442, p: 0.1, h: 0.2, k: 6 }, clap: { i: 'clap', g: 0.964, p: 0.08, h: 0.2, k: 5 }, open: { i: 'open', g: 1.2, p: 0.22, k: 4 }, hat: { i: 'hat', g: 1.46, p: 0.22, k: 3 }, kick: { i: 'kick', g: 0.568, k: 9 }, snare: { i: 'gated', g: 0.528, h: 0.1, k: 8 } }),
      bass: { i: 'sbass', g: 0.492, k: 8, a: 0.004, d: 0.16, s: 0.7, r: 0.05, cut: [260, 1500], q: 1.4, bite: [3, 0.06] },
      pad: { i: 'pad', g: 0.23, k: 5, a: 0.25, d: 0.5, s: 0.9, r: 0.5, h: 0.25, pump: true, cut: [900, 4500] }, arp: { i: 'saw', g: 0.708, k: 4, p: -0.35, a: 0.003, d: 0.09, s: 0.35, r: 0.1, cut: [900, 5200], q: 1.2, bite: [2, 0.05], e: 0.4, h: 0.12 },
      lead: { i: 'lead', g: 0.858, k: 8, p: 0.05, a: 0.02, d: 0.2, s: 0.85, r: 0.14, e: 0.22, h: 0.18 }, bell: { i: 'bell', g: 0.632, k: 2, p: 0.35, ring: 0.8, e: 0.2, h: 0.2 }, keys: { i: 'epiano', g: 0.5, k: 6, p: 0.2, ring: 0.7, h: 0.25, e: 0.15 },
      stab: { i: 'saw', g: 0.399, k: 2, p: 0.4, a: 0.005, d: 0.12, s: 0.5, r: 0.1, cut: [2500, 2500], h: 0.2 },
    }, echo: [0.75, 0.38, 2600, 0.5], hall: 0.5, tone: [0, 1], trim: 0.667,
  },
  fadoeletrico: {
    parts: {
      ...KIT({ clap: { i: 'clap', g: 0.889, p: 0.08, h: 0.2, k: 5 }, kick: { i: 'boom', g: 0.392, k: 8 }, snare: { i: 'rim', g: 1.06, p: 0.12, h: 0.25, k: 6 }, shaker: { i: 'shaker', g: 1.42, p: -0.35, k: 2 } }),
      guitarra: { i: 'twelve', g: 0.808, k: 9, p: 0.16, ring: 0.9, r: 0.25, h: 0.28, e: 0.1 }, viola: { i: 'nylon', g: 0.504, k: 6, p: -0.28, ring: 0.25, r: 0.15, h: 0.14 }, sub: { i: 'sub', g: 0.394, k: 8, a: 0.012, d: 0.3, s: 0.75, r: 0.12 },
      strings: { i: 'bow', g: 0.185, k: 4, p: 0.3, a: 0.3, d: 0.4, s: 0.9, r: 0.5, h: 0.4 },
    }, echo: [0.75, 0.25, 2200, 0.35], hall: 0.6, tone: [0, 0], trim: 0.848,
  },
  baialounge: {
    parts: {
      ...KIT({ kick: { i: 'softkick', g: 0.55, k: 6 }, shaker: { i: 'shaker', g: 1.19, p: -0.4, k: 2 }, crash: { i: 'crash', g: 0.599, p: -0.3, k: 2 } }), cross: { i: 'rim', g: 1.21, p: 0.25, h: 0.15, k: 5 }, brush: { i: 'brush', g: 1.08, p: 0.12, k: 3 },
      nylon: { i: 'nylon', g: 0.597, k: 6, p: -0.25, ring: 0.08, r: 0.1, h: 0.14 }, bass: { i: 'fbass', g: 0.487, k: 8, ring: 0.02, r: 0.08 }, vibes: { i: 'vibes', g: 0.817, k: 9, p: 0.22, ring: 0.7, r: 0.3, h: 0.28 }, piano: { i: 'piano', g: 0.673, k: 8, p: 0.1, ring: 0.12, r: 0.15, h: 0.2 },
      strings: { i: 'bow', g: 0.17, k: 3, p: -0.1, a: 0.35, d: 0.4, s: 0.9, r: 0.5, h: 0.4 },
    }, echo: [0.5, 0.2, 2200, 0.2], hall: 0.5, tone: [0, 0], trim: 0.93,
  },
  linhanoite: {
    parts: {
      ...KIT({ crash: { i: 'crash', g: 0.792, p: -0.3, h: 0.15, k: 4 }, kick: { i: 'knock', g: 0.596, k: 9 }, clap: { i: 'clap', g: 0.507, h: 0.16, k: 7 }, snare: { i: 'snare', g: 0.45, h: 0.3, k: 5 }, hat: { i: 'hat', g: 1.69, p: 0.18, k: 4 }, open: { i: 'open', g: 1.13, p: 0.18, k: 5 }, shaker: { i: 'shaker', g: 1.6, p: -0.35, k: 3 } }),
      perc: { i: 'rim', g: 1.59, p: -0.4, e: 0.35, h: 0.1, k: 3 }, riser: { i: 'riser', g: 0.5, k: 6, h: 0.2 }, bass: { i: 'club', g: 0.817, k: 8, a: 0.003, d: 0.1, s: 0.6, r: 0.04, cut: [260, 1900], q: 2.2, bite: [2.6, 0.05], pump: true },
      stab: { i: 'saw', g: 1.01, k: 5, p: 0.15, a: 0.003, d: 0.11, s: 0.25, r: 0.12, cut: [500, 4200], q: 1.6, bite: [2.2, 0.07], e: 0.45, h: 0.2, pump: true }, pad: { i: 'pad', g: 0.195, k: 4, a: 0.5, d: 0.5, s: 0.95, r: 0.8, cut: [500, 4500], h: 0.35, pump: true },
      hook: { i: 'soft', g: 1.26, k: 7, p: -0.18, a: 0.004, d: 0.12, s: 0.6, r: 0.12, cut: [1400, 5000], e: 0.5, h: 0.2 }, acid: { i: 'acid', g: 0.378, k: 6, p: -0.08, a: 0.003, d: 0.12, s: 0.5, r: 0.05, cut: [260, 2400], q: 9, bite: [2.8, 0.07], e: 0.2, pump: true },
    }, echo: [0.75, 0.5, 3000, 0.5], hall: 0.45, tone: [0.5, 1], trim: 0.86,
  },
  ondaatlantica: {
    parts: {
      ...KIT({ crash: { i: 'crash', g: 0.889, p: -0.3, h: 0.15, k: 4 }, kick: { i: 'kick', g: 0.512, k: 9 }, snare: { i: 'snare', g: 0.811, p: 0.06, h: 0.12, k: 7 }, shaker: { i: 'shaker', g: 1.79, p: -0.4, k: 2 }, clap: { i: 'clap', g: 0.664, h: 0.15, k: 4 } }), conga: { i: 'hand', g: 0.615, p: -0.25, h: 0.1, k: 5 }, slap: { i: 'slap', g: 0.615, p: -0.2, h: 0.12, k: 5 }, scraper: { i: 'scraper', g: 1.56, p: 0.35, k: 3 },
      bass: { i: 'fbass', g: 0.543, k: 9, ring: 0.02, r: 0.05 }, guitar: { i: 'nylon', g: 0.713, k: 4, p: 0.38, ring: 0.05, r: 0.08, h: 0.1 }, reed: { i: 'reed', g: 0.771, k: 9, p: -0.06, a: 0.018, d: 0.1, s: 0.9, r: 0.07, h: 0.18, e: 0.08 }, third: { i: 'reed', g: 0.559, k: 3, p: 0.14, a: 0.022, d: 0.1, s: 0.9, r: 0.07, h: 0.18 },
      organ: { i: 'organ', g: 0.678, k: 3, p: -0.35, a: 0.005, d: 0.1, s: 0.8, r: 0.06 }, lead: { i: 'soft', g: 0.747, k: 8, a: 0.03, d: 0.2, s: 0.9, r: 0.15, h: 0.2, e: 0.2 },
    }, echo: [0.75, 0.25, 2600, 0.3], hall: 0.4, tone: [0, 0], trim: 0.629,
  },
  classicadacosta: {
    parts: {
      right: { i: 'piano', g: 0.85, k: 9, p: 0.12, ring: 0.5, r: 0.3, h: 0.3 }, left: { i: 'piano', g: 0.68, k: 6, p: -0.15, ring: 0.6, r: 0.3, h: 0.26 }, violin: { i: 'bow', g: 0.449, k: 8, p: -0.3, a: 0.09, d: 0.3, s: 0.9, r: 0.28, h: 0.45 }, viola: { i: 'bow', g: 0.317, k: 5, p: 0.12, a: 0.25, d: 0.4, s: 0.9, r: 0.45, h: 0.4 },
      viola2: { i: 'bow', g: 0.269, k: 4, p: 0.24, a: 0.28, d: 0.4, s: 0.9, r: 0.45, h: 0.4 }, cello: { i: 'bow', g: 0.378, k: 6, p: 0.34, a: 0.16, d: 0.4, s: 0.9, r: 0.45, h: 0.35 },
    }, echo: [1, 0, 2000, 0], hall: 0.75, tone: [0, 0], trim: 0.97,
  },
};

/** The signature of a station between two pieces: part, beat, beats, pitch, loudness. */
const CALLS = {
  marginal98: [110, [['pad', 0, 4, 57, 1], ['pad', 0, 4, 64, 1], ['pad', 0, 4, 73, 0.95], ['bass', 0, 1.8, 45, 0.85], ['bass', 2, 2, 45, 0.85], ['arp', 0, 0.3, 69, 1], ['arp', 0.5, 0.3, 76, 0.95], ['arp', 1, 0.3, 73, 0.95], ['arp', 1.5, 0.3, 81, 1], ['bell', 2.5, 2, 88, 1]]],
  fadoeletrico: [84, [['guitarra', 0, 0.25, 76, 0.7], ['guitarra', 0.25, 0.25, 77, 0.7], ['guitarra', 0.5, 1, 76, 0.9], ['guitarra', 1.5, 0.5, 72, 0.7], ['guitarra', 2, 2, 69, 0.9], ['viola', 2, 2, 45, 0.8], ['viola', 2, 2, 57, 0.6], ['snare', 3, 1, null, 0.6]]],
  baialounge: [104, [['vibes', 0, 1, 72, 0.7], ['vibes', 0.75, 1, 76, 0.7], ['vibes', 1.5, 1, 79, 0.75], ['vibes', 2.5, 3, 83, 0.8], ['nylon', 2.5, 3, 53, 0.6], ['nylon', 2.54, 3, 60, 0.55], ['nylon', 2.58, 3, 64, 0.55], ['brush', 0, 1, null, 0.6], ['brush', 1.5, 1, null, 0.6]]],
  linhanoite: [126, [['kick', 0, 1, null, 0.9], ['hook', 0, 0.3, 69, 0.8], ['hook', 0.75, 0.3, 69, 0.8], ['hook', 1.5, 0.3, 72, 0.8], ['hook', 2.25, 0.3, 67, 0.8], ['kick', 3, 1, null, 0.9], ['stab', 3, 0.5, 57, 0.8], ['stab', 3, 0.5, 64, 0.8], ['stab', 3, 0.5, 67, 0.8]]],
  ondaatlantica: [112, [['conga', 0, 0.5, 62, 0.8], ['conga', 0.75, 0.5, 62, 0.7], ['slap', 1.5, 0.5, null, 0.9], ['reed', 2, 0.4, 67, 0.94], ['reed', 2.5, 0.4, 71, 0.94], ['reed', 3, 1.8, 74, 1], ['third', 3, 1.8, 71, 0.95], ['conga', 3, 0.5, 55, 0.9], ['bass', 3, 1.5, 43, 0.9]]],
  classicadacosta: [80, [['right', 0, 1, 74, 0.7], ['right', 0.5, 1, 78, 0.65], ['right', 1, 1, 81, 0.7], ['right', 2, 3, 79, 0.75], ['left', 2, 3, 50, 0.6], ['left', 2, 3, 57, 0.5], ['violin', 2, 2.4, 71, 0.5]]],
};

/** @returns {object} the ident of a station in the form of a piece, about three seconds */
export function ident(station) {
  const [bpm, notes] = CALLS[station]; const beat = 60 / bpm; const events = notes.map(([part, b, d, n, v]) => ({ at: b * beat, dur: d * beat, b, d, part, n, v, c: 0.6 })).sort((a, b) => a.at - b.at); const end = Math.max(...events.map((e) => e.at + Math.min(e.dur, 1.6)));
  return { station, number: -1, ident: true, bpm, beats: 4, events, body: end, length: end + 1, bar: 4 * beat };
}
