/**
 * The device report (docs/PHONE.md §1): what this phone does with the game, on one screen that fits one screenshot. Nobody
 * can run a phone where the game is made; this page is how the phone tier is tuned.
 *
 * `ctx.game.deviceReport()` returns the lines, `ctx.game.showDeviceReport()` puts them on the screen, over the pause menu.
 */
import { PHONE_BUDGETS } from '../config.js';

const STRINGS = {
  en: {
    title: 'Device report', close: 'Close', send: 'Take one screenshot of this page and send it.', yes: 'yes', no: 'no',
    quality: 'Quality', screen: 'Screen', canvas: 'Drawn', rate: 'Callbacks', first: 'Minute 1', tenth: 'Minute 10', now: 'Played',
    work: 'Work', memory: 'Memory', limits: 'Limits', has: 'Has', lacks: 'Lacks', depth: 'Reversed depth', tests: 'Drawing tests',
    webgpu: 'WebGPU adapter', gpu: 'Graphics', cores: 'Processor', errors: 'Errors', browser: 'Browser', data: 'Map',
    pace: 'Frame rate', hitches: 'Hitches', knobs: 'Details', steps: 'Steps', script: 'Script',
    gone: 'No room here for: {names}.',
    recent: '{rate}/s, worst 1 %: {low}/s (last {n} frames)', hitch: '{rate} a minute: {labels}', scriptMs: '{ms} ms a frame',
    hand: 'by hand', smooth: 'Smooth', sharp: 'Sharp', scale: 'size', noSteps: 'none taken', many: '{n} steps', stay: 'stay down: {names}',
    label: { other: 'other', shaders: 'shaders', uploads: 'uploads', script: 'script' },
    step: { slow: 'too slow', quick: 'at the start, too slow', calm: 'room', failed: 'did not hold', cap: 'capped by the system', script: 'script too slow', look: 'no room for the quality above' },
    passed: 'all passed', notRun: 'not run on this quality', failed: 'failed: {names}', asking: 'asking…', measuring: 'measuring…', notYet: 'not reached yet',
    automatic: 'automatic', capped: 'system caps at 30 a second', none: 'none',
    pixels: '{w} × {h} = {mpx} Mpx, × {ratio}, scale {scale}',
    minute: '{ms} ms ({rate}/s), 1 %: {low}/s, {n} × in {s} s', stalls: ', {n} over 1 s, longest {s} s',
    drawn: '{all} calls ({main} + {shadow} + {post}), {k} k triangles',
    held: '{gpu} MB tracked{of}, canvas {canvas} MB{heap}; {textures} textures, {geometries} geometries, {programs} programs', of: ' of {mb}',
    most: 'texture {texture}, layers {layers}, samples {samples}, units {units}, uniforms {uniforms}, varyings {varyings}',
    ext: {
      multiDraw: 'multi-draw', clipControl: 'clip control', colorBufferFloat: 'float targets', colorBufferHalfFloat: 'half-float targets',
      floatLinear: 'float filtering', floatBlend: 'float blending', provokingVertex: 'provoking vertex', anisotropy: 'anisotropy', parallelCompile: 'parallel compile',
    },
    why: {
      fixed: 'fixed by the address', player: 'the player’s choice', start: 'chosen at the start', held: 'held the last time', raised: 'raised, frames were fast',
      lowered: 'lowered, frames were slow', device: 'highest this device can draw', crash: 'lowered after a stop',
    },
  },
  pt: {
    title: 'Relatório do dispositivo', close: 'Fechar', send: 'Tira uma captura de ecrã desta página e envia-a.', yes: 'sim', no: 'não',
    quality: 'Qualidade', screen: 'Ecrã', canvas: 'Desenhado', rate: 'Chamadas', first: 'Minuto 1', tenth: 'Minuto 10', now: 'Jogado',
    work: 'Trabalho', memory: 'Memória', limits: 'Limites', has: 'Tem', lacks: 'Falta', depth: 'Profundidade invertida', tests: 'Testes de desenho',
    webgpu: 'Adaptador WebGPU', gpu: 'Gráficos', cores: 'Processador', errors: 'Erros', browser: 'Navegador', data: 'Mapa',
    pace: 'Fluidez', hitches: 'Soluços', knobs: 'Pormenores', steps: 'Passos', script: 'Código',
    gone: 'Sem espaço aqui para: {names}.',
    recent: '{rate}/s, pior 1 %: {low}/s (últimas {n} imagens)', hitch: '{rate} por minuto: {labels}', scriptMs: '{ms} ms por imagem',
    hand: 'à mão', smooth: 'Fluida', sharp: 'Nítida', scale: 'tamanho', noSteps: 'nenhum', many: '{n} passos', stay: 'ficam em baixo: {names}',
    label: { other: 'outros', shaders: 'programas de cor', uploads: 'envios', script: 'código' },
    step: { slow: 'lento', quick: 'lento no arranque', calm: 'folga', failed: 'não aguentou', cap: 'limite do sistema', script: 'código lento', look: 'sem folga para a qualidade acima' },
    passed: 'todos passaram', notRun: 'não feitos nesta qualidade', failed: 'falharam: {names}', asking: 'a perguntar…', measuring: 'a medir…', notYet: 'ainda não chegou',
    automatic: 'automática', capped: 'o sistema limita a 30 por segundo', none: 'nenhum',
    pixels: '{w} × {h} = {mpx} Mpx, × {ratio}, escala {scale}',
    minute: '{ms} ms ({rate}/s), 1 %: {low}/s, {n} × em {s} s', stalls: ', {n} acima de 1 s, a maior {s} s',
    drawn: '{all} desenhos ({main} + {shadow} + {post}), {k} mil triângulos',
    held: '{gpu} MB contados{of}, tela {canvas} MB{heap}; {textures} texturas, {geometries} geometrias, {programs} programas', of: ' de {mb}',
    most: 'textura {texture}, camadas {layers}, amostras {samples}, unidades {units}, uniformes {uniforms}, variáveis {varyings}',
    ext: {
      multiDraw: 'desenho múltiplo', clipControl: 'controlo de recorte', colorBufferFloat: 'alvos de 32 bits', colorBufferHalfFloat: 'alvos de 16 bits',
      floatLinear: 'filtragem de 32 bits', floatBlend: 'mistura de 32 bits', provokingVertex: 'vértice de referência', anisotropy: 'anisotropia', parallelCompile: 'compilação paralela',
    },
    why: {
      fixed: 'fixada pelo endereço', player: 'escolha do jogador', start: 'escolhida no arranque', held: 'aguentou da última vez', raised: 'subiu, as imagens eram rápidas',
      lowered: 'desceu, as imagens eram lentas', device: 'a mais alta que o dispositivo desenha', crash: 'desceu depois de uma paragem',
    },
  },
};

const CSS = `
.device-report{position:absolute;inset:0;z-index:12;box-sizing:border-box;overflow:auto;pointer-events:auto;touch-action:pan-y;background:#F3EBD2;color:#1B1B1D;
  padding:calc(10px + var(--safe-top,0px)) calc(14px + var(--safe-right,0px)) calc(10px + var(--safe-bottom,0px)) calc(14px + var(--safe-left,0px));
  font:400 12px/1.35 var(--body)}
.device-report *{touch-action:pan-y}
.device-report header{display:flex;align-items:center;justify-content:space-between;gap:12px}
.device-report h2{margin:0;font:700 22px/1.1 var(--sign);color:#1F4E8C}
.device-report p{margin:0 0 4px}
.device-report dl{margin:0;display:grid;grid-template-columns:auto 1fr;gap:1px 10px}
.device-report dt{font-weight:600;color:#1F4E8C;white-space:nowrap}
.device-report dd{margin:0;overflow-wrap:anywhere;-webkit-user-select:text;user-select:text}
#shell .device-report button{border:0;min-height:48px;min-width:48px;padding:0 18px;background:#1F4E8C;color:#fff;font:600 18px/1 var(--sign);cursor:pointer}
#app[data-layout=wide] .device-report{font-size:11px;line-height:1.25}
#app[data-layout=wide] .device-report dl{grid-template-columns:auto 1fr auto 1fr}
#app[data-layout=wide] .device-report dt.long{grid-column:1}
#app[data-layout=wide] .device-report dd.long{grid-column:2/-1}
`;

const num = (v, digits = 0) => v.toFixed(digits);
const total = (o) => Object.values(o).reduce((a, b) => a + b, 0);

/**
 * The log of the pacer as the report shows it. @param {object[]} log `Pacer.log`
 * @returns {object[]} its entries in the order of time, each with `until`; `ms` of a row of steps is that of the first
 */
export function stepRows(log) {
  const rows = [];
  for (const e of log) {
    const last = rows[rows.length - 1];
    const main = !!e.tier || e.why === 'quick';
    if (last && !main && !last.main && last.why === e.why && !!last.down.length === !!e.down.length && !!last.up.length === !!e.up.length) {
      last.down.push(...e.down);
      last.up.push(...e.up);
      last.until = e.t;
    } else rows.push({ ...e, down: [...e.down], up: [...e.up], until: e.t, main });
  }
  const main = rows.filter((e) => e.main);
  const kept = new Set([...main.slice(0, 2), ...main.slice(2).slice(-3), ...rows.filter((e) => !e.main).slice(-3)]);
  return rows.filter((e) => kept.has(e));
}

/** Adds `deviceReport` and `showDeviceReport` to `ctx.game`. @param {object} ctx after `ctx.gfx` exists */
export class DeviceReport {
  constructor(ctx) {
    this.ctx = ctx;
    ctx.i18n.register('report', STRINGS);
    this._rate = 0;                                // callbacks a second
    this._webgpu = null;                           // null: not asked, 'asking', true, false
    this._panel = null;
    ctx.game.deviceReport = () => this.rows().map(([name, value]) => `${name}: ${value}`);
    ctx.game.showDeviceReport = () => this.show();
    ctx.events.on('game:resume', () => this.close());
    ctx.events.on('i18n:change', () => this._fill());
    ctx.events.on('gfx:resize', () => this._fill());   // turned while it is open: the screenshot shows what is true now
  }

  /** @returns {[string, string][]} names and values in the language of the game */
  rows() {
    const { ctx } = this;
    const { config, gfx, world, debug } = ctx;
    const t = (key, vars) => ctx.t('report.' + key, vars);
    const yes = (v) => t(v ? 'yes' : 'no');
    const s = gfx.stats();
    const { limits, extensions } = gfx.capabilities;
    const { log, pacer } = gfx.pace;
    const { drawingBufferWidth: w, drawingBufferHeight: h } = gfx.renderer.getContext();
    const stalls = ({ n, longest }) => (n ? t('stalls', { n, s: num(longest, 1) }) : '');
    const minute = (i) => {
      const m = log.minute(i);
      return m ? t('minute', { ms: num(m.ms, 1), rate: num(1000 / m.ms), low: num(1000 / m.low), n: m.frames, s: num(m.seconds) }) + stalls(m.stalls) : t('notYet');
    };
    const failed = gfx.probe && Object.keys(gfx.probe).filter((k) => !gfx.probe[k]);
    const names = (on) => Object.keys(extensions).filter((k) => extensions[k] === on).map((k) => t('ext.' + k)).join(', ') || t('none');
    const heap = globalThis.performance && performance.memory ? `, JS ${num(performance.memory.usedJSHeapSize / 1048576)} MB` : '';
    const { errors } = debug;
    return [
      [t('quality'), [ctx.t('gfx.' + config.quality), t('why.' + config.reason), ...(config.autoTier ? [t('automatic')] : []), ...(config.phone ? [t(pacer.goal)] : []), ...(pacer.capped ? [t('capped')] : [])].join(', ')],
      [t('screen'), `${gfx.width} × ${gfx.height} px, × ${num(window.devicePixelRatio || 1, 2)}`],
      [t('canvas'), t('pixels', { w, h, mpx: num((w * h) / 1e6, 2), ratio: num(gfx.pixelRatio, 2), scale: num(config.renderScale, 2) })],
      [t('pace'), this._recent()],
      [t('hitches'), this._hitches()],
      [t('knobs'), this._knobs()],
      [t('steps'), this._steps()],
      [t('script'), t('scriptMs', { ms: num(gfx.pace.script, 1) })],
      [t('rate'), this._rate ? `${num(this._rate)}/s` : t('measuring')],
      [t('first'), minute(0)],
      [t('tenth'), minute(9)],
      [t('now'), `${Math.floor(log.seconds / 60)}:${String(Math.floor(log.seconds % 60)).padStart(2, '0')}${stalls(log.stalls)}`],
      [t('work'), t('drawn', { all: total(s.calls), main: s.calls.main, shadow: s.calls.shadow, post: s.calls.post, k: num(total(s.triangles) / 1000) })],
      [t('memory'), t('held', {
        gpu: num(s.gpuMB), of: config.phone ? t('of', { mb: PHONE_BUDGETS[config.quality].gpu }) : '', canvas: num(s.canvasMB), heap,
        textures: s.textures, geometries: s.geometries, programs: s.programs,
      })],
      [t('limits'), t('most', {
        texture: limits.textureSize, layers: limits.arrayLayers, samples: limits.samples, units: limits.fragmentTextures,
        uniforms: `${limits.vertexUniforms}/${limits.fragmentUniforms}`, varyings: limits.varyings,
      })],
      [t('has'), names(true)],
      [t('lacks'), names(false)],
      [t('tests'), `${!failed ? t('notRun') : failed.length ? t('failed', { names: failed.join(', ') }) : t('passed')}; ${t('depth')}: ${yes(gfx.reversedDepth)}; ${t('webgpu')}: ${typeof this._webgpu === 'boolean' ? yes(this._webgpu) : t('asking')}`],
      [t('gpu'), this._gpu()],
      [t('cores'), `${navigator.hardwareConcurrency || '?'}, WebAssembly ${yes(debug.host.wasm)}`],
      [t('data'), `${world ? world.manifest.build : '–'}, png ${world ? world.heightDecoder : '–'}`],
      [t('errors'), errors.length ? `${errors.length}: ${errors[0].id} ${errors[0].where}: ${errors[0].message}`.slice(0, 200) : t('none')],
      [t('browser'), navigator.userAgent],
    ];
  }

  _recent() {
    const r = this.ctx.gfx.pace.log.recent();
    return r ? this.ctx.t('report.recent', { rate: num(1000 / r.median), low: num(1000 / r.low), n: r.frames }) : this.ctx.t('report.notYet');
  }

  /** How many a minute, and the three commonest things that ran in them. */
  _hitches() {
    const { t } = this.ctx;
    const { hitches, log } = this.ctx.gfx.pace;
    if (!hitches.count) return '0';
    const own = ['other', 'shaders', 'uploads', 'script'];
    const labels = hitches.commonest(3).map(([label, n]) => `${own.includes(label) ? t('report.label.' + label) : label} × ${n}`).join(', ');
    return t('report.hitch', { rate: num(hitches.count / Math.max(log.seconds / 60, 1 / 60), 1), labels });
  }

  /** Every knob and its level; by hand is marked. */
  _knobs() {
    const { t, gfx } = this.ctx;
    const { knobs } = gfx;
    return knobs.list().map((d) => `${t(d.label)} ${t(d.levels[knobs.level(d.id)])}${knobs.hand(d.id) === null ? '' : ` (${t('report.hand')})`}`).join('; ');
  }

  /**
   * What the pace keeper did and why, in the order of time: the jump at the start and the changes of tier (the first two and the last
   * three), then the latest steps between them, rows of the same kind as one.
   */
  _steps() {
    const { t, gfx } = this.ctx;
    const { pacer } = gfx.pace;
    const name = (id) => {
      const i = id.lastIndexOf(':');
      const def = gfx.knobs.get(id.slice(0, i));
      return def ? t(def.label) : `${t('report.scale')} ${id.slice(i + 1)}`;
    };
    const names = (ids) => (ids.length > 2 ? t('report.many', { n: ids.length }) : ids.map(name).join(', '));      // which: the row above
    const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
    const said = stepRows(pacer.log).map(({ t: s, until, why, ms, down, up, tier }) => {
      const what = [tier && t('gfx.' + tier), down.length && '− ' + names(down), up.length && '+ ' + names(up)].filter(Boolean).join(' ');
      return `${clock(s)}${until > s + 1 ? '–' + clock(until) : ''} ${what}${what ? ': ' : ''}${t('report.step.' + why)}, ${num(ms, 1)} ms`;
    });
    const { left } = pacer;
    return [...(said.length ? said : [t('report.noSteps')]), ...(left.length ? [t('report.stay', { names: names(left) })] : [])].join('; ');
  }

  _gpu() {
    const gl = this.ctx.gfx.renderer.getContext();
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  }

  /** Put the report over everything; it goes with its button or when the game goes on. */
  show() {
    const { shell } = this.ctx.game;
    if (this._panel || !shell) return;
    const make = (tag, parent) => parent.appendChild(document.createElement(tag));
    const panel = document.createElement('section');
    panel.className = 'device-report';
    make('style', panel).textContent = CSS;
    const head = make('header', panel);
    this._title = make('h2', head);
    this._button = make('button', head);
    this._button.type = 'button';
    this._button.addEventListener('click', () => this.close());
    this._note = make('p', panel);
    this._list = make('dl', panel);
    this._panel = panel;
    (shell.root.isConnected ? shell.root : this.ctx.uiRoot).append(panel);
    this._fill();
    // The room may change after `gfx:resize`: the safe areas come with the turn, in their own time.
    this._watch = new ResizeObserver(() => this._fill());
    this._watch.observe(panel);
    this._measure();
    this._askWebGpu();
  }

  close() {
    this._watch?.disconnect();
    this._panel?.remove();
    this._panel = null;
  }

  _fill() {
    if (!this._panel) return;
    const { t } = this.ctx;
    this._title.textContent = t('report.title');
    this._button.textContent = t('report.close');
    this._note.textContent = t('report.send');
    this._list.textContent = '';
    const parts = new Map();
    const add = (tag, text, long) => {
      const e = this._list.appendChild(document.createElement(tag));
      e.textContent = text;
      e.classList.toggle('long', long);            // over the whole width when the phone lies on its side
      return e;
    };
    for (const [name, value] of this.rows()) {
      const long = value.length > 130;
      parts.set(name, [add('dt', name, long), add('dd', value, long)]);
    }
    // One screenshot: on a small screen what never changes on a phone gives way, and the page says so.
    const gone = [];
    for (const key of ['limits', 'has', 'lacks', 'data', 'cores', 'tests', 'gpu', 'screen', 'rate', 'tenth']) {
      if (this._panel.scrollHeight <= this._panel.clientHeight) break;
      const name = t('report.' + key);
      for (const e of parts.get(name)) e.remove();
      gone.push(name);
      this._note.textContent = `${t('report.send')} ${t('report.gone', { names: gone.join(', ') })}`;
    }
  }

  /** Counts callbacks of the browser for a second. */
  _measure() {
    let n = 0;
    let from = 0;
    const tick = (now) => {
      if (!this._panel) return;
      if (n++ === 0) from = now;
      if (now - from < 1000) {
        requestAnimationFrame(tick);
        return;
      }
      this._rate = ((n - 1) * 1000) / (now - from);
      this._fill();
    };
    requestAnimationFrame(tick);
  }

  async _askWebGpu() {
    if (this._webgpu !== null) return;
    this._webgpu = 'asking';
    let offered = false;
    try {
      offered = !!(navigator.gpu && await navigator.gpu.requestAdapter());
    } catch { /* refused: none */ }
    this._webgpu = offered;
    this._fill();
  }
}
