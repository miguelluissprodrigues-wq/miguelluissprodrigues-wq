/**
 * How many uniform vectors a shader takes, from its source as it was given to WebGL. The rows are those of the packing rule
 * by which browsers refuse a shader (GLSL ES 3.00, 12): a matrix takes its columns, an array and a vec3 rows of their own, the
 * other small ones share, four components a row; a sampler counts as one component. No component left beside a vec3 is used,
 * so the number is never too small.
 *
 * `declared` counts all that is left after the preprocessor, `active` only names that stand in it once more. Which of the two a
 * browser goes by differs; the tests hold the larger one.
 */

/** Uniform vectors any shader of the game may take; WebGL 2 promises 224 in a fragment shader and 256 in a vertex shader. */
export const UNIFORM_LIMIT = 200;

const IDENT = /\b[A-Za-z_]\w*\b/g;
const PREDEFINED = { GL_ES: '1', __VERSION__: '300', GL_FRAGMENT_PRECISION_HIGH: '1' };

const expand = (text, defines, depth = 0) => {
  const out = text.replace(IDENT, (id) => (Object.hasOwn(defines, id) ? `${defines[id]}` : id));
  return out === text || depth > 8 ? out : expand(out, defines, depth + 1);
};

/** Value of a constant whole-number expression. */
function number(text) {
  const plain = text.replace(/(\d)u\b/g, '$1');
  if (!/^[\d\s()<>=!&|+\-*/%.]+$/.test(plain)) throw new Error('uniforms: not a constant: ' + text);
  return Number(new Function(`return (${plain});`)());
}

const truth = (text, defines) => {
  const asked = text.replace(/\bdefined\s*\(\s*(\w+)\s*\)|\bdefined\s+(\w+)/g, (_, a, b) => (Object.hasOwn(defines, a || b) ? '1' : '0'));
  return number(expand(asked, defines).replace(IDENT, '0')) !== 0;
};

/** What the preprocessor leaves of a source, and its macros. */
export function preprocess(source) {
  const defines = { ...PREDEFINED };
  const open = [];                                  // per #if: { on, taken, outer }
  const live = () => open.every((o) => o.on);
  const out = [];
  const lines = source.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/.*$/gm, '').replace(/\\\r?\n/g, ' ').split('\n');
  for (const line of lines) {
    const m = /^\s*#\s*(\w+)\s*(.*?)\s*$/.exec(line);
    if (!m) {
      if (live()) out.push(line);
      continue;
    }
    const [, word, rest] = m;
    const top = open.at(-1);
    if (word === 'if' || word === 'ifdef' || word === 'ifndef') {
      const outer = live();
      const on = outer && (word === 'if' ? truth(rest, defines) : Object.hasOwn(defines, rest.split(/\s/)[0]) === (word === 'ifdef'));
      open.push({ on, taken: on, outer });
    } else if (word === 'elif') {
      top.on = top.outer && !top.taken && truth(rest, defines);
      top.taken ||= top.on;
    } else if (word === 'else') {
      top.on = top.outer && !top.taken;
      top.taken = true;
    } else if (word === 'endif') open.pop();
    else if (live() && word === 'define') {
      const d = /^(\w+)(\()?\s*(.*)$/.exec(rest);
      defines[d[1]] = d[2] ? d[1] : d[3];           // one with parameters stands for itself
    } else if (live() && word === 'undef') delete defines[rest];
  }
  if (open.length) throw new Error('uniforms: #if without #endif');
  return { text: out.join('\n'), defines };
}

/** Rows and components of a type: `rows` full ones, or `parts` of a shared one. */
function shape(type) {
  const matrix = /^mat([234])(?:x[234])?$/.exec(type);
  if (matrix) return { rows: +matrix[1] };
  const vector = /^(?:[iub]?vec)([234])$/.exec(type);
  if (vector) return +vector[1] > 2 ? { rows: 1 } : { parts: 2 };
  if (/^(float|int|uint|bool)$/.test(type) || /^[iu]?sampler/.test(type)) return { parts: 1 };
  return null;
}

/**
 * @param {string} source of one shader
 * @returns {{ declared: number, active: number, list: { name: string, type: string, size: number, rows: number, used: boolean }[] }}
 *   `rows` of a list entry is a fraction where it shares a row; the list is sorted by it
 */
export function uniformVectors(source) {
  const { text, defines } = preprocess(source);
  const constants = { ...defines };
  for (const [, name, value] of text.matchAll(/\bconst\s+(?:highp\s+|mediump\s+|lowp\s+)?u?int\s+(\w+)\s*=\s*([^;,]+);/g)) constants[name] = `(${value})`;
  const size = (brackets) => (brackets ? number(expand(brackets.slice(1, -1), constants)) : 1);
  const quiet = (s) => s.replace(/\b(highp|mediump|lowp)\b/g, ' ');
  const structs = {};
  const fieldsOf = (body) => quiet(body).split(';').map((s) => s.trim()).filter(Boolean).flatMap((s) => {
    const [, type, names] = /^(\w+)\s+([\s\S]*)$/.exec(s);
    return names.split(',').map((n) => ({ type, size: size((/\[[^\]]*\]/.exec(n) || [])[0]) }));
  });
  for (const [, name, body] of text.matchAll(/\bstruct\s+(\w+)\s*\{([^}]*)\}/g)) structs[name] = body;
  /** Full rows and shared components of `n` things of a type. */
  const cost = (type, n, array) => {
    const s = shape(type);
    if (s) {
      if (s.rows) return { rows: s.rows * n, parts: 0 };
      return array && !/^[iu]?sampler/.test(type) ? { rows: n, parts: 0 } : { rows: 0, parts: s.parts * n };
    }
    if (!structs[type]) throw new Error('uniforms: unknown type ' + type);
    const sum = { rows: 0, parts: 0 };
    for (const f of fieldsOf(structs[type])) {
      const c = cost(f.type, f.size, f.size > 1);
      sum.rows += c.rows * n;
      sum.parts += c.parts * n;
    }
    return sum;
  };
  const list = [];
  const count = { declared: [0, 0], active: [0, 0] };
  for (const [, body] of quiet(text).matchAll(/\buniform\s+([^;{]+);/g)) {
    const [, type, names] = /^\s*(\w+)\s+([\s\S]*)$/.exec(body);
    for (const n of names.split(/,(?![^[]*\])/)) {
      const [, name, brackets] = /^\s*(\w+)\s*(\[[^\]]*\])?/.exec(n);
      const many = size(brackets);
      const { rows, parts } = cost(type, many, !!brackets);
      const used = text.split(new RegExp(`\\b${name}\\b`)).length > 2;
      list.push({ name, type, size: many, rows: rows + parts / 4, used });
      for (const k of used ? ['declared', 'active'] : ['declared']) {
        count[k][0] += rows;
        count[k][1] += parts;
      }
    }
  }
  list.sort((a, b) => b.rows - a.rows);
  const total = ([rows, parts]) => rows + Math.ceil(parts / 4);
  return { declared: total(count.declared), active: total(count.active), list };
}

/**
 * Every program the renderer holds, counted. Programs that differ only in their numbers of lights or in three's switches stand
 * as entries of their own.
 * @param {{ eval: Function }} game handle of `e2e/lib/browser.mjs`
 */
export async function programUniforms(game) {
  const sources = await game.eval(() => {
    const { renderer, scene } = window.__game.ctx;
    const gl = renderer.getContext();
    // A program without a name is called after the mesh it is on, or the nearest named parent; one that draws its shadow says so.
    const wearer = new Map();
    const called = (o) => (o ? o.name || called(o.parent) : '');
    const wears = (o, m, use) => {
      for (const p of (m && renderer.properties.get(m).programs || new Map()).values()) if (!wearer.get(p) && called(o)) wearer.set(p, called(o) + use);
    };
    scene.traverse((o) => {
      for (const m of [o.material].flat()) wears(o, m, '');
      wears(o, o.customDepthMaterial, ' (shadow)');
    });
    return renderer.info.programs.map((p) => ({
      name: p.name || wearer.get(p) || '(' + p.cacheKey.slice(0, 60) + ')', key: p.cacheKey, fragment: gl.getShaderSource(p.fragmentShader), vertex: gl.getShaderSource(p.vertexShader),
    }));
  });
  return sources.map(({ name, key, fragment, vertex }) => ({ name, key, fragment: uniformVectors(fragment), vertex: uniformVectors(vertex) }));
}
