/**
 * post — everything between the rendered scene and the canvas, on medium and above:
 * ambient occlusion, glow, grading, antialiasing, tone mapping (DESIGN 4.4). On Low it draws
 * nothing and owns nothing; core draws straight to the canvas.
 *
 * Small pictures are made first (occlusion at half size, glow at a quarter, on high the edges), then one draw over the whole canvas
 * puts everything together (`resolve.js`): five draws on medium, seven above.
 *
 * Public API (`ctx.systems.post`): `set(params, { layer, duration })`, `reset({ layer, duration })`,
 * `values`, `active`, `toggle(name, on)`. Units and ranges in docs/systems/post.md.
 * Events consumed: `gfx:resize`, `quality:change`. Emitted: none.
 * Debug commands: `post.toggle`, `post.set`, `post.reset`, `post.show`, `post.info`.
 * Tier knobs: `TIERS` in ./tiers.js.
 */
import { Matrix4, Mesh, OrthographicCamera, PlaneGeometry, Scene } from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { Occlusion } from './ao.js';
import { Glow } from './bloom.js';
import { Blur } from './grade.js';
import { PictureParams } from './params.js';
import { Resolve, sharpFor } from './resolve.js';
import { EdgeFinder } from './smaa.js';
import { TIERS } from './tiers.js';

const PARTS = ['ao', 'bloom', 'grade', 'smaa', 'dither', 'all'];
const TRACKED = ['post.ao', 'post.bloom', 'post.smaa', 'post.blur'];
const ROWS = Object.values(TIERS).filter(Boolean);
const FULL = ROWS.find((row) => !row.smaa.quick);

export default function create(ctx) {
  const { gfx, env } = ctx;
  const params = new PictureParams();
  /** Parts that are on; a uniform of the last draw, so that a switch compiles nothing. */
  const parts = { ao: true, bloom: true, grade: true, smaa: true };
  let chain = null;                                  // { quad, scene, depth, inverse, exposure, ao, bloom, edges, blur, resolve }
  let size = null;
  let on = true;

  const row = () => TIERS[ctx.config.quality];

  /** Knobs, sizes and inputs from the current tier and scene target. */
  function sync() {
    const { sceneRT } = gfx;
    const now = row();
    if (!chain || !sceneRT || !now) return;
    const { ao, bloom, edges, blur, resolve } = chain;
    const { width: w, height: h } = sceneRT;
    chain.scene.value = sceneRT.texture;
    chain.depth.value = sceneRT.depthTexture;
    ao.configure(now.ao);
    bloom.configure(now.bloom);
    if (!size || size[0] !== w || size[1] !== h) {
      size = [w, h];
      ao.setSize(w, h);
      blur.setSize(w, h);
    }
    bloom.setSize(w, h);
    if (now.smaa.quick) edges.setSize(1, 1); else edges.setSize(w, h);
    resolve.uniforms.aoReach.value = ao.reach;
    resolve.uniforms.tOcclusion.value = ao.texture;
    resolve.uniforms.tGlow.value = bloom.texture;
    resolve.uniforms.tWeights.value = edges.texture;
    gfx.track('post.ao', ao.width * ao.height * 4 * 2);
    gfx.track('post.bloom', bloom.bytes);
    if (now.smaa.quick) gfx.untrack('post.smaa'); else gfx.track('post.smaa', w * h * (2 + 4));
  }

  /** One full-screen draw. */
  function pass(material, target) {
    const { renderer } = ctx;
    chain.quad.material = material;
    renderer.setRenderTarget(target);
    chain.quad.render(renderer);
  }

  function draw() {
    const { ao, bloom, edges, blur, resolve, inverse, exposure } = chain;
    const quick = row().smaa.quick === true;
    const { uniforms } = resolve;
    exposure.value = Math.max(env.exposure, 1e-3);
    inverse.value.copy(ctx.camera.projectionMatrixInverse);
    if (parts.ao) ao.render(pass);
    if (parts.bloom) {
      bloom.light(env.night, env.exposure);
      bloom.render(pass);
    }
    if (parts.smaa && !quick) edges.render(pass);
    if (params.now.blur > 0) {
      blur.render(pass, params.now.blur);
      uniforms.tBlur.value = blur.texture;
    } else {
      uniforms.tBlur.value = null;
    }
    resolve.apply(params.now, parts);
    uniforms.sharp.value = sharpFor(ctx.config.renderScale);
    pass(quick ? resolve.quick : resolve.full, null);
  }

  async function build() {
    const { renderer } = ctx;
    const { sceneRT } = gfx;
    const scene = { value: sceneRT.texture };
    const depth = { value: sceneRT.depthTexture };
    const inverse = { value: new Matrix4() };
    const exposure = { value: 1 };
    chain = {
      quad: new FullScreenQuad(null), scene, depth, inverse, exposure,
      ao: new Occlusion(depth, inverse),
      bloom: new Glow(scene, depth),
      edges: new EdgeFinder(scene, exposure),
      blur: new Blur(scene, (bytes) => (bytes ? gfx.track('post.blur', bytes) : gfx.untrack('post.blur'))),
      resolve: new Resolve({ scene, depth, inverse }),
    };
    chain.edges.configure(FULL.smaa);
    await chain.edges.ready();
    if (!chain) return;                              // disposed meanwhile
    sync();
    // Everything any tier above Low draws is compiled now, behind the loading screen: a change among them, or a part that is switched
    // on again, must not cost a frame. First all at once in the driver's own time, then each is drawn, for what it leaves to the first draw.
    const { ao, bloom, edges, blur, resolve } = chain;
    const all = [...ao.materials(ROWS.map((r) => r.ao)), ...bloom.materials(), ...edges.materials(), ...blur.materials().map(([m]) => [m, ao.target]), ...resolve.materials()];
    await compile(renderer, all);
    if (!chain) return;
    renderer.setRenderTarget(sceneRT);
    renderer.clear();
    for (const [material, target] of all) pass(material, target);
    renderer.setRenderTarget(null);
    gfx.setRenderPipeline(on ? draw : null);
  }

  /** Programs depend on whether they draw to the canvas or not. */
  async function compile(renderer, all) {
    const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const geometry = new PlaneGeometry(2, 2);
    for (const toCanvas of [false, true]) {
      const stage = new Scene();
      let into = null;
      for (const [material, target] of all) {
        if ((target === null) !== toCanvas) continue;
        into = target;
        stage.add(new Mesh(geometry, material));
      }
      renderer.setRenderTarget(into);
      const done = renderer.compileAsync(stage, camera);
      renderer.setRenderTarget(null);
      await done;
    }
    geometry.dispose();
  }

  /**
   * Switch one part of the chain, for comparisons and for the knobs `post.*`. Compiles nothing.
   * @param {'ao'|'bloom'|'grade'|'smaa'|'dither'|'all'} name `all`: off = core's plain output
   * @returns {boolean} whether it is on now; false on Low
   */
  function toggle(name, state) {
    if (!PARTS.includes(name)) throw new Error(`post.toggle: unknown name "${name}" (${PARTS.join(', ')})`);
    if (!chain) return false;
    if (name === 'all') {
      on = state === undefined ? !on : Boolean(state);
      gfx.setRenderPipeline(on ? draw : null);
      return on;
    }
    if (name === 'dither') {
      const u = chain.resolve.uniforms.dither;
      u.value = (state === undefined ? !u.value : state) ? 1 : 0;
      return u.value === 1;
    }
    parts[name] = state === undefined ? !parts[name] : Boolean(state);
    return parts[name];
  }

  const plain = ({ color, amount }) => ({ color: '#' + color.getHexString(), amount });

  return {
    id: 'post',

    async init() {
      ctx.events.on('gfx:resize', sync);
      ctx.events.on('quality:change', sync);
      ctx.debug.register('post.toggle', toggle);
      ctx.debug.register('post.set', (values, options) => params.set(values, options));
      ctx.debug.register('post.reset', (options) => params.reset(options));
      ctx.debug.register('post.show', (what) => {
        if (what && what !== 'ao') throw new Error('post.show: "ao" or nothing');
        if (chain) chain.resolve.uniforms.show.value = what === 'ao';
        return Boolean(chain) && what === 'ao';
      });
      ctx.debug.register('post.info', () => ({
        active: chain !== null, layers: params.layers, ...params.now, tint: plain(params.now.tint), fade: plain(params.now.fade),
        size, passes: chain && { ...parts },
      }));
      if (gfx.sceneRT) await build();
    },

    /** Real time: the pause menu dims while the game stands still. */
    frame(rdt) {
      params.step(rdt);
    },

    /** True when the chain draws; false on Low, where `set` is accepted and shows nothing. */
    get active() {
      return chain !== null && on;
    },

    /** Combined parameters of now. Read only; `tint` and `fade` are `{ color, amount }`. */
    get values() {
      return params.now;
    },

    /**
     * Move picture parameters of one layer to new values.
     * @param {{ saturation?: number, contrast?: number, exposure?: number, warmth?: number, vignette?: number,
     *   blur?: number, tint?: object|number|null, fade?: object|number|null }} values
     * @param {{ layer?: string, duration?: number }} [options] your system id as layer; real seconds, default 0.3
     */
    set(values, options) {
      params.set(values, options);
    },

    /** Let a layer return to neutral. @param {{ layer?: string, duration?: number }} [options] */
    reset(options) {
      params.reset(options);
    },

    toggle,

    dispose() {
      gfx.setRenderPipeline(null);
      if (chain) {
        for (const part of ['quad', 'ao', 'bloom', 'edges', 'blur', 'resolve']) chain[part].dispose();
        chain = null;
        size = null;
      }
      for (const label of TRACKED) gfx.untrack(label);
    },
  };
}
