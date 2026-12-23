/**
 * Drawing kit of the title pictures: a `Pen` turns points into SVG text. No DOM: runs in Node as well.
 * Shapes are flat planes with a second tone of shadow and a rim of light, all cut out of one outline (`solid`).
 */
const r1 = (v) => String(Math.round(v * 10) / 10);
const pt = (x, y) => `${r1(x)} ${r1(y)}`;

/** Straight outline through points. @param {number[][]} p @returns {string} path data */
export const poly = (p) => 'M' + p.map(([x, y]) => pt(x, y)).join('L') + 'Z';

/**
 * Soft outline through points (Catmull-Rom). A point `[x, y, 1]` is a corner.
 * @param {number[][]} p @param {boolean} [closed]
 */
export function soft(p, closed = true) {
  const n = p.length;
  const at = (i) => (closed ? p[(i + n) % n] : p[Math.min(Math.max(i, 0), n - 1)]);
  let d = 'M' + pt(p[0][0], p[0][1]);
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [a, b, c, e] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const out = b[2] ? [(c[0] - b[0]) / 3, (c[1] - b[1]) / 3] : [(c[0] - a[0]) / 6, (c[1] - a[1]) / 6];
    const into = c[2] ? [(c[0] - b[0]) / 3, (c[1] - b[1]) / 3] : [(e[0] - b[0]) / 6, (e[1] - b[1]) / 6];
    d += `C${pt(b[0] + out[0], b[1] + out[1])} ${pt(c[0] - into[0], c[1] - into[1])} ${pt(c[0], c[1])}`;
  }
  return closed ? d + 'Z' : d;
}

/** Outline of a sleeve, a leg, a finger: a soft line through `[x, y, width]`, with round ends. */
export function limb(points, steps = 7) {
  const n = points.length;
  const at = (i) => points[Math.min(Math.max(i, 0), n - 1)];
  const line = [];
  for (let i = 0; i < n - 1; i++) {
    const [a, b, c, e] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let s = i ? 1 : 0; s <= steps; s++) {
      const t = s / steps;
      line.push([0, 1, 2].map((k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - e[k]) * t * t
        + (3 * b[k] - a[k] - 3 * c[k] + e[k]) * t ** 3)));
    }
  }
  const left = [];
  const right = [];
  line.forEach(([x, y, w], i) => {
    const a = line[Math.max(i - 1, 0)];
    const b = line[Math.min(i + 1, line.length - 1)];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const [nx, ny] = [(-(b[1] - a[1]) / l) * (w / 2), ((b[0] - a[0]) / l) * (w / 2)];
    left.push(pt(x + nx, y + ny));
    right.unshift(pt(x - nx, y - ny));
  });
  const [w0, w1] = [r1(line[0][2] / 2), r1(line[line.length - 1][2] / 2)];
  return `M${left.join('L')}A${w1} ${w1} 0 0 0 ${right[0]}L${right.slice(1).join('L')}A${w0} ${w0} 0 0 0 ${left[0]}Z`;
}

/** Rounded rectangle as path data. */
export const box = (x, y, w, h, r = 0) => (r
  ? `M${pt(x + r, y)}h${r1(w - 2 * r)}q${r1(r)} 0 ${r1(r)} ${r1(r)}v${r1(h - 2 * r)}q0 ${r1(r)} ${r1(-r)} ${r1(r)}h${r1(2 * r - w)}q${r1(-r)} 0 ${r1(-r)} ${r1(-r)}v${r1(2 * r - h)}q0 ${r1(-r)} ${r1(r)} ${r1(-r)}Z`
  : `M${pt(x, y)}h${r1(w)}v${r1(h)}h${r1(-w)}Z`);

export class Pen {
  /** @param {string} id prefix of the ids in this picture */
  constructor(id) {
    this.id = id;
    this.n = 0;
  }

  /** Filled path. */
  p(d, fill, more = '') {
    return `<path fill="${fill}" d="${d}"${more && ' ' + more}/>`;
  }

  /** Line. */
  l(d, stroke, width, more = '') {
    return `<path fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" d="${d}"${more && ' ' + more}/>`;
  }

  c(x, y, r, fill, more = '') {
    return `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(r)}" fill="${fill}"${more && ' ' + more}/>`;
  }

  e(x, y, rx, ry, fill, more = '') {
    return `<ellipse cx="${r1(x)}" cy="${r1(y)}" rx="${r1(rx)}" ry="${r1(ry)}" fill="${fill}"${more && ' ' + more}/>`;
  }

  /** Group. @param {string} transform */
  g(transform, ...parts) {
    return `<g transform="${transform}">${parts.flat().join('')}</g>`;
  }

  /** Cut `parts` out with an outline. */
  clip(d, ...parts) {
    const id = `${this.id}-${++this.n}`;
    return `<clipPath id="${id}"><path d="${d}"/></clipPath><g clip-path="url(#${id})">${parts.flat().join('')}</g>`;
  }

  /**
   * A body: base colour, a second tone on the far side and a rim on the lit side.
   * @param {string} d outline
   * @param {{ base: string, shade?: string, rim?: string, by?: number[], edge?: number[] }} o `by`: how far the shadow reaches in
   *   (positive x: from the right); `edge`: how wide the rim is (positive x: on the left)
   * @param {...string} inside drawn between shadow and rim, cut out by the outline
   */
  solid(d, { base, shade, rim, by = [18, 8], edge = [4, 2] }, ...inside) {
    const outside = (x, y) => `<path fill-rule="evenodd" transform="translate(${x} ${y})" d="M-3000-3000h9000v9000h-9000Z${d}"`;
    return this.clip(d,
      `<path fill="${base}" d="${d}"/>`,
      shade ? `${outside(-by[0], -by[1])} fill="${shade}"/>` : '',
      ...inside,
      rim ? `${outside(edge[0], edge[1])} fill="${rim}"/>` : '');
  }
}
