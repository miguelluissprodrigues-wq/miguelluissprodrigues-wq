/**
 * post — everything between the rendered scene and the canvas, on medium and above:
 * ambient occlusion, glow, grading, antialiasing, tone mapping (DESIGN 4.4). On Low it draws
 * nothing and owns nothing; core draws straight to the canvas.
 *
 * Public API (`ctx.systems.post`): `set(params, { layer, duration })`, `reset({ layer, duration })`,
 * `values`, `active`, `toggle(name, on)`. Units and ranges in docs/systems/post.md.
 * Events consumed: `gfx:resize`, `quality:change`. Emitted: none.
 * Debug commands: `post.toggle`, `post.set`, `post.reset`, `post.show`, `post.info`.
 * Tier knobs: `TIERS` in ./tiers.js.
 */
import { HalfFloatType, WebGLRenderTarget } from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { TexturePass } from 'three/addons/postprocessing/TexturePass.js';
import { AmbientOcclusionPass } from './ao.js';
import { GlowPass } from './bloom.js';
import { GradePass } from './grade.js';
import { FinalPass } from './output.js';
import { PictureParams } from './params.js';
import { AntialiasPass } from './smaa.js';
import { TIERS } from './tiers.js';

const PARTS = ['ao', 'bloom', 'grade', 'smaa', 'dither', 'all'];
const TRACKED = ['post.composer', 'post.ao', 'post.bloom', 'post.smaa', 'post.blur'];

export default function create(ctx) {
  const { gfx, env } = ctx;
  const params = new PictureParams();
  let chain = null;                                  // { composer, input, ao, bloom, grade, smaa, output }
  let on = true;

  /** Knobs, sizes and inputs from the current tier and scene target. */
  function sync() {
    const { sceneRT } = gfx;
    const row = TIERS[ctx.config.quality];
    if (!chain || !sceneRT || !row) return;
    const { composer, input, ao, bloom, smaa } = chain;
    const { width: w, height: h } = sceneRT;
    input.map = sceneRT.texture;
    if (ao.depthTexture !== sceneRT.depthTexture) ao.setGBuffer(sceneRT.depthTexture);
    ao.configure(row.ao);
    bloom.configure(row.bloom);
    bloom.depthTexture = sceneRT.depthTexture;
    smaa.configure(row.smaa);
    composer.setSize(w, h);
    gfx.track('post.composer', w * h * 8 * 2);
    gfx.track('post.ao', ao.width * ao.height * 4 * 2);
    gfx.track('post.bloom', bloom.size.w * bloom.size.h * 8 * (1 + 2 * 4 / 3));
    gfx.track('post.smaa', w * h * (2 + 4));
  }

  function draw() {
    const { composer, bloom, grade, output } = chain;
    const { exposure } = env;
    bloom.light(env.night, exposure);
    grade.apply(params.now, exposure);
    output.apply(params.now.fade);
    composer.render(0);
  }

  async function build() {
    const { renderer } = ctx;
    const { sceneRT } = gfx;
    const target = new WebGLRenderTarget(sceneRT.width, sceneRT.height, { type: HalfFloatType, depthBuffer: false });
    target.texture.name = 'post.1';
    const composer = new EffectComposer(renderer, target);
    composer.setPixelRatio(1);                       // sizes here are pixels; it would multiply them again
    const parts = {
      input: new TexturePass(sceneRT.texture),
      ao: new AmbientOcclusionPass(ctx.camera, sceneRT.depthTexture, gfx.uniforms.uFogDensity),
      bloom: new GlowPass(),
      grade: new GradePass((bytes) => (bytes ? gfx.track('post.blur', bytes) : gfx.untrack('post.blur'))),
      smaa: new AntialiasPass(),
      output: new FinalPass(),
    };
    for (const name of ['input', 'ao', 'bloom', 'grade', 'smaa', 'output']) composer.addPass(parts[name]);
    chain = { composer, ...parts };
    await parts.smaa.ready();
    if (!chain) return;                              // disposed meanwhile
    sync();
    // Compile now, behind the loading screen, not in the first frame of play.
    renderer.setRenderTarget(sceneRT);
    renderer.clear();
    renderer.setRenderTarget(null);
    draw();
    renderer.setRenderTarget(null);
    gfx.setRenderPipeline(on ? draw : null);
  }

  /**
   * Switch one part of the chain, for comparisons.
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
      const u = chain.output.uniforms.dither;
      u.value = (state === undefined ? !u.value : state) ? 1 : 0;
      return u.value === 1;
    }
    const pass = chain[name];
    pass.enabled = state === undefined ? !pass.enabled : Boolean(state);
    return pass.enabled;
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
        if (chain) chain.ao.show = what === 'ao';
        return Boolean(chain) && what === 'ao';
      });
      ctx.debug.register('post.info', () => ({
        active: chain !== null, layers: params.layers, ...params.now, tint: plain(params.now.tint), fade: plain(params.now.fade),
        size: chain && [chain.composer.readBuffer.width, chain.composer.readBuffer.height],
        passes: chain && Object.fromEntries(['ao', 'bloom', 'grade', 'smaa'].map((n) => [n, chain[n].enabled])),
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
        chain.composer.dispose();
        for (const pass of chain.composer.passes) pass.dispose();
        chain = null;
      }
      for (const label of TRACKED) gfx.untrack(label);
    },
  };
}
