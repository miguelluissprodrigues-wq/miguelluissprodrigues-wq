/** Markers on a chart, drawn round (0, 0) in design px; `g` has the transform already. Colours: GAME_DESIGN 7.1. */
const TAU = Math.PI * 2;
const shape = (g, points) => {
  g.beginPath();
  points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
};
const ink = (g, fill, line = '#fff', width = 1.4) => {
  g.fillStyle = fill;
  g.strokeStyle = line;
  g.lineWidth = width;
  g.lineJoin = 'round';
  g.stroke();
  g.fill();
};

/** Kinds of `ui.setMarker`. */
export const MARKERS = {
  waypoint(g) {
    shape(g, [[0, -6.5], [6.5, 0], [0, 6.5], [-6.5, 0]]);
    ink(g, '#1F4E8C', '#fff', 2);
  },
  // On a white disc: the houses of the chart have the same colour.
  mission(g) {
    g.beginPath(); g.arc(0, 0, 9, 0, TAU);
    ink(g, '#fff', '#C4683F', 2.6);
    shape(g, [[-2.2, -5.4], [5.4, -2.4], [-2.2, 0.8]]);
    g.fillStyle = '#C4683F'; g.fill();
    g.beginPath(); g.moveTo(-3, -5.6); g.lineTo(-3, 5.4);
    g.strokeStyle = '#1B1B1D'; g.lineWidth = 1.7; g.lineCap = 'round'; g.stroke();
  },
  home(g) {
    g.beginPath(); g.arc(0, 0, 7.5, 0, TAU);
    ink(g, '#1F4E8C', '#fff', 1.6);
    shape(g, [[0, -4.6], [4.8, -0.4], [3.2, -0.4], [3.2, 3.8], [-3.2, 3.8], [-3.2, -0.4], [-4.8, -0.4]]);
    g.fillStyle = '#fff'; g.fill();
  },
  activity(g) {
    g.beginPath(); g.arc(0, 0, 5, 0, TAU);
    g.strokeStyle = '#fff'; g.lineWidth = 5; g.stroke();
    g.strokeStyle = '#2BA6A0'; g.lineWidth = 2.8; g.stroke();
  },
};

/** The player: a 14 px arrow, `turn` clockwise from up. */
export function arrow(g, turn) {
  g.save();
  g.rotate(turn);
  shape(g, [[0, -8], [5.6, 6.4], [0, 3.2], [-5.6, 6.4]]);
  ink(g, '#1F4E8C', '#fff', 2.6);
  g.restore();
}

/** A police unit; the wedge of its sight points along `turn` while it `sees`. */
export function police(g, turn, sees) {
  if (sees) {
    g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 24, turn - Math.PI / 2 - Math.PI / 6, turn - Math.PI / 2 + Math.PI / 6); g.closePath();
    g.fillStyle = 'rgba(59,130,246,.28)'; g.fill();
  }
  g.beginPath(); g.arc(0, 0, 3, 0, TAU);
  ink(g, '#3B82F6', '#fff', 1.6);
}

/** Where they search: a dashed circle with a light hatch. `r` in px. */
export function searchZone(g, r) {
  g.save();
  g.beginPath(); g.arc(0, 0, r, 0, TAU);
  g.fillStyle = 'rgba(31,78,140,.1)'; g.fill();
  g.save();
  g.clip();
  g.strokeStyle = 'rgba(31,78,140,.22)'; g.lineWidth = 1;
  const reach = Math.min(r, 290);
  g.beginPath();
  for (let d = -reach * 2; d < reach * 2; d += 9) { g.moveTo(d - reach, reach); g.lineTo(d + reach, -reach); }
  g.stroke();
  g.restore();
  g.setLineDash([7, 5]);
  g.beginPath(); g.arc(0, 0, r, 0, TAU);
  g.strokeStyle = '#1F4E8C'; g.lineWidth = 1.6; g.stroke();
  g.restore();
}

/** @param {Float32Array|number[]} line x, z pairs @returns {Path2D} in world metres */
export function routePath(line) {
  const p = new Path2D();
  for (let i = 0; i + 1 < line.length; i += 2) if (i) p.lineTo(line[i], line[i + 1]); else p.moveTo(line[i], line[i + 1]);
  return p;
}
