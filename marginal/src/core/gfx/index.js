/**
 * `ctx.gfx` and the renderer (DESIGN 4.4): render path per tier, depth policy, shadow
 * policy, core lights, fog, environment capture, shared uniforms, statistics.
 *
 * Tier knobs (src/core/config.js): `sceneTarget`, `samples`, `maxPixelRatio`, `maxPixels`,
 * `shadowMapSize`, `shadowDistance`, `spotLights`, `pointLights`.
 */
import {
  ACESFilmicToneMapping, Color, DepthTexture, FloatType, FogExp2, HalfFloatType, PCFShadowMap, PerspectiveCamera, Scene, Vector2, Vector3,
  WebGLRenderTarget, WebGLRenderer,
} from 'three';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { initialTier, pixelRatio } from '../config.js';
import { glsl, patchFogChunks } from './glsl.js';
import { cloneMaterial, extendMaterial, extensionKeys, litMaterial, wetnessExtension } from './materials.js';
import { plainSkyLight } from './env.js';
import { hazeUniform, plainHaze } from './haze.js';
import { cloudPicture, cloudUniforms } from './lightchunks.js';
import { EnvironmentCube } from './envcube.js';
import { FrameBlock } from './frameblock.js';
import { Lights } from './lights.js';
import { Counter } from './counter.js';
import { Knobs } from './knobs.js';
import { Newcomers, lacksProgram } from './newcomers.js';
import { Pace, heldRung } from './pace.js';
import { DeviceReport } from './report.js';
import { missingCard } from '../hostcheck.js';
import { castersOf, shareDepthMaterials } from './casters.js';
import { capabilities, missingFor, probeTargets, tierFor } from './probe.js';
import { calmScene, still } from './still.js';
import { TileMask } from './tilemask.js';
import { KNOB_STRINGS, wireKnobs } from './wiring.js';

const curve = (v) => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.4329510) + 0.238081);
const clamp01 = (v) => Math.min(Math.max(v, 0), 1);

/** three's ACES curve for one colour, for the clear colour, which three never tone-maps. */
export function acesToneMap(c, exposure, out) {
  const k = exposure / 0.6;
  const r = (0.59719 * c.r + 0.35458 * c.g + 0.04823 * c.b) * k;
  const g = (0.07600 * c.r + 0.90834 * c.g + 0.01566 * c.b) * k;
  const b = (0.02840 * c.r + 0.13383 * c.g + 0.83777 * c.b) * k;
  const x = curve(r);
  const y = curve(g);
  const z = curve(b);
  out.r = clamp01(1.60475 * x - 0.53108 * y - 0.07367 * z);
  out.g = clamp01(-0.10208 * x + 1.10813 * y - 0.00605 * z);
  out.b = clamp01(-0.00327 * x - 0.07276 * y + 1.07602 * z);
  return out;
}

/** See `Gfx.fovFor`. Pure. */
export function fovForAspect(vertical, aspect) {
  if (aspect >= 1.5) return vertical;
  const wide = Math.tan((vertical * Math.PI) / 360) * (16 / 9);
  return Math.max(vertical, Math.min((Math.atan(wide / aspect) * 360) / Math.PI, 80));
}

const STRINGS = {
  en: { fellBack: 'The game stopped on quality “{failed}” last time. It now runs on “{now}”.', low: 'Low', medium: 'Medium', high: 'High', ultra: 'Ultra' },
  pt: { fellBack: 'O jogo parou na qualidade “{failed}” da última vez. Agora corre em “{now}”.', low: 'Baixa', medium: 'Média', high: 'Alta', ultra: 'Ultra' },
};
/** Seconds the line about a lowered tier stays. */
const NOTICE = 8;

/**
 * Cheaper shadows (`Gfx.trimShadow`). `soft`: 1 only the first cascade is read with the filter, 2 none; `far`: 1 two cascades to 160 m
 * instead of three, 2 two to 90 m; `size`: 1 three quarters of the texels a side. Pure.
 * @param {{ mapSize: number, splits: number[], every: number[], soft?: number }} asked
 */
export function trimmedShadow(asked, { soft = 0, far = 0, size = 0 }) {
  const o = { ...asked, soft: asked.soft ?? asked.splits.length };
  if (far === 2) Object.assign(o, { splits: [30, 90], every: [1, 3] });
  else if (far === 1 && o.splits.length > 2) Object.assign(o, { splits: [35, 160], every: [1, 2] });
  if (size) o.mapSize = Math.round(o.mapSize * 0.75);
  o.soft = soft === 2 ? 0 : soft === 1 ? 1 : asked.soft ?? asked.splits.length;
  o.soft = Math.min(o.soft, o.splits.length);
  return o;
}

export class Gfx {
  /**
   * @param {object} ctx needs `canvas`, `flags`, `config`, `events`, `env`, `time`, `debug`
   */
  constructor(ctx) {
    this.ctx = ctx;
    patchFogChunks();
    shareDepthMaterials();
    const { canvas, flags } = ctx;
    const renderer = new WebGLRenderer({
      canvas, antialias: flags.mobile && startsLow(ctx), alpha: false, stencil: false,
      powerPreference: 'high-performance', reversedDepthBuffer: true,
    });
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.info.autoReset = false;
    this.renderer = renderer;
    /** Extensions and limits of the device; see `probe.js`. */
    this.capabilities = capabilities(renderer.getContext());
    const missing = missingFor(this.capabilities);
    if (missing.length) throw missingCard(ctx.i18n, missing);
    /** Results of the test drawings, null until a tier above Low is asked for. */
    this.probe = null;
    this._firstVertex();
    /** True when the depth buffer is reversed (needs EXT_clip_control). */
    this.reversedDepth = renderer.capabilities.reversedDepthBuffer === true;

    this.scene = new Scene();
    this.scene.name = 'world';
    calmScene(this.scene);
    this.camera = new PerspectiveCamera(60, 16 / 9, 0.3, 60000);
    this.camera.name = 'main';
    this.scene.fog = new FogExp2(0xffffff, 0);
    // The chunk rewrite mixes fog in linear light on every path (glsl.js).
    this.scene.fog.color.getRGB = function linear(target) {
      target.r = this.r;
      target.g = this.g;
      target.b = this.b;
      return target;
    };
    this._background = new Color();
    this._skyLight = new Color();
    this.scene.background = this._background;

    /** GLSL snippets. */
    this.glsl = glsl;
    /** `renderOrder` constants. */
    this.layers = Object.freeze({ TERRAIN: 0, DECAL: 10, WATER: 20, TRANSPARENT: 30, FX: 40 });
    this.lights = new Lights();
    this.scene.add(this.lights.group);
    this._cube = new EnvironmentCube(renderer);
    this._guardTiers();
    /** Render scale and tier by frame time on a phone, frame times for the report. */
    this._began = 0;
    this._work = { script: 0, programs: 0, textures: 0, geometries: 0 };
    this._shadowAsked = null;
    this._trim = { soft: 0, far: 0, size: 0 };
    /** Named steps of quality that change in play; systems add theirs with `knobs.register`. See `knobs.js`. */
    this.knobs = new Knobs(ctx);
    ctx.i18n.register('knobs', KNOB_STRINGS);
    wireKnobs(ctx, this, this.knobs);
    /** What casters are compiled for: three draws a shadow map with the lights of the scene, but without its air, which is part of a program's key. */
    this.shade = { traverseVisible: (fn) => this.scene.traverseVisible(fn) };
    /** Things that come later; see `newcomers.js`. */
    this.newcomers = new Newcomers(this);
    ctx.events.on('quality:change', () => this.newcomers.sweep());
    this.pace = new Pace(ctx, this.knobs);
    this.counter = new Counter(ctx);
    this.report = new DeviceReport(ctx);
    /** Set by `attachWorld`. */
    this.tileMask = null;
    /** Scene render target on medium and above, null on Low. */
    this.sceneRT = null;
    this.width = 0;
    this.height = 0;
    this.pixelRatio = 1;

    const u = (value) => ({ value });
    this.uniforms = {
      uTime: u(0), uNight: u(0), uWetness: u(0), uRain: u(0),
      uSunDir: u(new Vector3()), uSunColor: u(new Color()), uSunIntensity: u(0), uMoonDir: u(new Vector3()),
      uKeyDir: u(new Vector3(0, 1, 0)), uKeyColor: u(new Color()),
      uWind: u(new Vector2()), uFogColor: u(new Color()), uFogDensity: u(0), uSkyColor: u(new Color()),
      uAmbientColor: u(new Color()), uCamPos: u(new Vector3()), uEnvMap: u(this._cube.texture),
      uTileMask: u(null), uWorldMin: u(new Vector2()), uTileSize: u(500),
    };
    /** What every program shares, sent once for each camera; see `frameblock.js`. */
    this.block = new FrameBlock(renderer, {
      uniforms: this.uniforms, scene: this.scene, fog: this.scene.fog, lights: this.lights, haze: hazeUniform, cloud: cloudUniforms.uGfxCloud,
    });
    this.lights.sun.shadow.onFace = (camera) => this.block.use(camera);
    this._wet = wetnessExtension(this.uniforms);
    this._tracked = new Map();
    this._pipeline = null;
    this._output = null;
    this._requests = [];
    this._shadow = { calls: 0, triangles: 0 };
    this._counts = { calls: { shadow: 0, main: 0, post: 0, aux: 0 }, triangles: { shadow: 0, main: 0, post: 0, aux: 0 } };
    this._countShadowPass();
    this._fov = this.camera.fov;
    this._aspect = 0;
    this.track('core.envCube', this._cube.bytes);
    this.track('core.clouds', cloudPicture.image.data.byteLength * 4 / 3);
  }

  /**
   * Flat varyings take their value from the first corner of a triangle, not the last. In our meshes all three corners agree,
   * so the picture is the same; but Metal knows only the first, and ANGLE otherwise rewrites the index buffer of every such
   * draw. On iOS that is slow (WebKit bug 246335) and has lost whole contexts while buffers were uploaded (bugs 286297,
   * 289601, where this call was the cure). The state is the context's: set again when a lost one is back.
   */
  _firstVertex() {
    const ext = this.renderer.getContext().getExtension('WEBGL_provoking_vertex');
    if (ext) ext.provokingVertexWEBGL(ext.FIRST_VERTEX_CONVENTION_WEBGL);
  }

  /** Tiers the device cannot draw, or has just crashed on, are not entered (docs/PHONE.md §1). */
  _guardTiers() {
    const { config, canvas, events, i18n, flags, debug } = this.ctx;
    config.phone = flags.mobile && !flags.test;
    config.admit = (tier) => {
      if (tier === 'low') return tier;
      if (!this.probe) {
        this.probe = probeTargets(this.renderer);
        if (debug && debug.host) debug.host.targets = Object.values(this.probe).every(Boolean);
      }
      return tierFor(tier, this.probe);
    };
    canvas.addEventListener('webglcontextlost', () => {
      this.probe = null;
      if (document.visibilityState !== 'hidden') config.contextLost();
    });
    i18n.register('gfx', STRINGS);
    if (!config.guard) return;
    const tell = () => {
      const { guard } = config;
      const { fallen } = guard;
      guard.fallen = null;
      if (!fallen || fallen === config.quality) return;
      const text = i18n.t('gfx.fellBack', { failed: i18n.t('gfx.' + fallen), now: i18n.t('gfx.' + config.quality) });
      events.emit('ui:notify', { text, kind: 'warning' });
      const { shell } = this.ctx.game;
      if (!shell || shell.released) return;
      const line = shell.line('gfx');
      line.set(text);
      setTimeout(() => line.remove(), NOTICE * 1000);
    };
    events.on('core:play', tell);
    events.on('game:ready', () => { if (this.ctx.game.phase === 'play') tell(); });
  }

  // --- for systems -------------------------------------------------------------------

  /** Lit material of the current tier. See `materials.js`. */
  litMaterial(params) {
    return litMaterial(this.ctx.config.quality === 'low', params);
  }

  /** Inject shader code into a lit material; returns the material. See `materials.js`. */
  extendMaterial(material, extension) {
    return extendMaterial(material, extension);
  }

  /** Clone a material with its extensions. */
  cloneMaterial(material) {
    return cloneMaterial(material);
  }

  /** Attach the weather and wetness response. Safe to call twice. Returns the material. */
  registerMaterial(material) {
    if (extensionKeys(material).includes(this._wet.key)) return material;
    return extendMaterial(material, this._wet);
  }

  /**
   * The vertical angle a camera should use in the present view (docs/PHONE.md §2): the given one down to an aspect of 1.5; in
   * a narrower view the one that keeps the width of a 16:9 picture, at most 80°. Ask again on `gfx:resize`.
   * @param {number} vertical degrees, as meant for a wide view @returns {number} degrees
   */
  fovFor(vertical) {
    return this.height >= 2 ? fovForAspect(vertical, this.width / this.height) : vertical;
  }

  /** Install the post pipeline: called after the scene is in `sceneRT`; draws to the canvas. Null removes it. */
  setRenderPipeline(fn) {
    this._pipeline = fn;
  }

  /**
   * Render the scene once more this frame, after the main render and with its shadow map.
   * Call from `preRender`, every frame it is needed.
   * @param {{ camera: object, target: object, label: string, face?: number, before?: Function, after?: Function }} o
   *   `before` / `after` run around the render, for example to hide an object
   */
  requestSceneRender(o) {
    if (!o.camera || !o.target) throw new Error('requestSceneRender needs camera and target');
    this._requests.push(o);
  }

  /**
   * Nothing below this object moves by itself: the matrix walk of every frame stops there. What is added below is seen by itself.
   * @param {import('three').Object3D} root a system's root of things that stand @returns {() => void} call it after moving something below
   */
  still(root) {
    return still(root);
  }

  /** Announce a texture or render target larger than 256 × 256. */
  track(label, bytes) {
    this._tracked.set(label, bytes);
  }

  untrack(label) {
    this._tracked.delete(label);
  }

  /**
   * Refresh `uEnvMap` and, on medium and above, `scene.environment` from a sky.
   * @param {import('three').Object3D} sky a dome or group around the origin, drawn alone;
   *   its materials must output linear colour. Costs one cube render (64 px on Low, 256 above) and a prefilter.
   * @param {{ stepped?: boolean }} [o] `stepped`: spread over 22 frames, one face a frame and then the levels of roughness;
   *   the old picture stays in use until the new one is complete. The sky must stay drawable for that long.
   */
  captureEnvironment(sky, { stepped = false } = {}) {
    if (stepped) this._cube.begin(sky);
    else this._cube.capture(sky);
    this._useEnvironment();
  }

  _useEnvironment() {
    const { texture } = this._cube;
    this.uniforms.uEnvMap.value = texture;
    this.scene.environment = this._low ? null : texture;
  }

  /**
   * `calls`, `triangles` by stage of the last drawn frame, counts and memory. `canvasMB`: estimate of what the browser
   * holds for the canvas itself (two pictures, depth, samples); it is not part of `gpuMB`. `extensions`: see `probe.js`.
   */
  stats() {
    const { memory, programs } = this.renderer.info;
    const seen = new Set();
    let bytes = 0;
    for (const b of this._tracked.values()) bytes += b;
    const add = (attribute) => {
      const array = attribute && (attribute.isInterleavedBufferAttribute ? attribute.data.array : attribute.array);
      if (!array || seen.has(array)) return;
      seen.add(array);
      bytes += array.byteLength;
    };
    this.scene.traverse((o) => {
      const g = o.geometry;
      if (!g) return;
      for (const name in g.attributes) add(g.attributes[name]);
      add(g.index);
      add(o.instanceMatrix);
      add(o.instanceColor);
    });
    return {
      calls: { ...this._counts.calls }, triangles: { ...this._counts.triangles },
      programs: programs.length, textures: memory.textures, geometries: memory.geometries,
      gpuMB: Math.round(bytes / 1048576 * 100) / 100,
      canvasMB: this._canvasMB(), extensions: { ...this.capabilities.extensions },
    };
  }

  _canvasMB() {
    const gl = this.renderer.getContext();
    const samples = gl.getContextAttributes()?.antialias ? 4 : 0;
    const pixel = 2 * 4 + (samples ? samples * 8 : 4);
    return Math.round(gl.drawingBufferWidth * gl.drawingBufferHeight * pixel / 1048576 * 100) / 100;
  }

  // --- for core ----------------------------------------------------------------------

  get _low() {
    return this.ctx.config.quality === 'low';
  }

  /** Create the tile mask once the world size is known. */
  attachWorld(world) {
    this.tileMask = new TileMask(world.tilesX, world.tilesZ);
    this.uniforms.uTileMask.value = this.tileMask.texture;
    this.uniforms.uWorldMin.value.set(world.bounds.xMin, world.bounds.zMin);
    this.uniforms.uTileSize.value = world.tileSize;
  }

  /**
   * Apply the current tier. `rebuild` (boot and reinit only) also sets what is compiled into
   * every lit program: light pool, shadow casting, presence of `scene.environment`.
   */
  applyTier({ rebuild = false } = {}) {
    if (rebuild) {
      this.knobs.release();                        // the systems that come size their buffers by their own numbers
      this._firstVertex();
      const { config } = this.ctx;
      // A tier that has just lost the context: down before the systems are built again.
      if (config.guard && config.guard.fallen) config.applyQuality(config.quality);
    }
    const knobs = this.ctx.config.knobs;
    const { sun } = this.lights;
    this.block.plain = this.ctx.config.quality === 'medium';
    this.camera.near = this._low || !this.reversedDepth ? 0.5 : 0.3;
    this._aspect = 0;                              // forces a projection update
    if (knobs.shadowMapSize) {
      // An environment system sets its own cascades with every tier.
      if (!sun.shadow.map || !this.ctx.systems?.environment) this.setShadow({ mapSize: knobs.shadowMapSize, splits: [30, knobs.shadowDistance], every: [1, 1] });
    } else {
      this.untrack('core.shadow');
    }
    if (rebuild) {
      sun.castShadow = knobs.shadowMapSize > 0;
      if (!sun.castShadow && sun.shadow.map) {
        sun.shadow.map.dispose();
        sun.shadow.map = null;
      }
      this.lights.setPool(knobs.spotLights, knobs.pointLights);
      this._cube.setLow(this._low);
      this.track('core.envCube', this._cube.bytes);
      this._cube.captureGradient(this.ctx.env);
      this._useEnvironment();
      this.scene.environmentIntensity = 1;           // matt surfaces take a part of it: `IBL_DIFFUSE` in lightchunks.js
      if (this.tileMask) this.tileMask.clear();
    }
    this.resize(this.width, this.height);
  }

  /**
   * Cascades of the key light's shadow: `mapSize` of one, `splits` (their ends in metres), `every` (drawn each n-th frame).
   * None ends beyond the tier's `shadowDistance`: casters are gathered no further. Makes the depth atlas anew when its size changes.
   * See `shadows.js`.
   */
  setShadow(asked) {
    this._shadowAsked = asked;
    const reach = this.ctx.config.knobs.shadowDistance;
    const o = trimmedShadow(asked, this._trim);
    o.splits = o.splits.map((end) => Math.min(end, reach));
    const { shadow } = this.lights.sun;
    shadow.configure(o, this.renderer.capabilities.maxTextureSize);
    const { map } = shadow;
    if (map && map.width === shadow.mapSize.x * o.splits.length && map.height === shadow.mapSize.y) return;
    if (map) {
      map.depthTexture.dispose();
      map.dispose();
    }
    shadow.createMap(this.reversedDepth);
    this.track('core.shadow', shadow.bytes);
  }

  /** The knobs `shadow.*`: a cheaper form of what was asked for last with `setShadow`. */
  trimShadow(key, level) {
    if (this._trim[key] === level) return;
    this._trim[key] = level;
    if (!this._shadowAsked || !this.ctx.config.knobs.shadowMapSize) return;
    if (key === 'soft') this.lights.sun.shadow.radius = trimmedShadow(this._shadowAsked, this._trim).soft;      // a uniform
    else this.setShadow(this._shadowAsked);
  }

  /** Match the canvas to a CSS size; emits `gfx:resize`. */
  resize(w, h) {
    this.width = w;
    this.height = h;
    if (w < 2 || h < 2) return;
    const { config, events } = this.ctx;
    const ratio = config.fixedPixelRatio ? 1 : pixelRatio({
      device: window.devicePixelRatio || 1, maxPixelRatio: config.knobs.maxPixelRatio,
      maxPixels: config.knobs.maxPixels, w, h, renderScale: config.renderScale,
    });
    this.pixelRatio = ratio;
    this.renderer.setDrawingBufferSize(w, h, ratio);
    this._sizeTarget(Math.max(1, Math.floor(w * ratio)), Math.max(1, Math.floor(h * ratio)));
    this.syncCamera();
    events.emit('gfx:resize', { w, h, pixelRatio: ratio });
  }

  _sizeTarget(w, h) {
    const { sceneTarget, samples } = this.ctx.config.knobs;
    const old = this.sceneRT;
    if (old && (!sceneTarget || old.samples !== samples)) {
      old.depthTexture.dispose();
      old.dispose();
      this.sceneRT = null;
      this.untrack('core.sceneRT');
    }
    if (!sceneTarget) return;
    if (!this.sceneRT) {
      this.sceneRT = new WebGLRenderTarget(w, h, {
        type: HalfFloatType, samples, depthTexture: new DepthTexture(w, h, FloatType),
      });
      this.sceneRT.texture.name = 'core.sceneRT';
    } else {
      this.sceneRT.setSize(w, h);
    }
    this.track('core.sceneRT', w * h * 12 * (1 + samples));
  }

  /**
   * The browser has given a lost context back and three has started over with it. Core's own hooks and targets are made again
   * here, those of the systems by the `reinit()` that follows.
   */
  contextRestored() {
    this.renderer.info.autoReset = false;
    this._countShadowPass();
    this.block.restore();
    this._cube.dispose();
    this._cube = new EnvironmentCube(this.renderer);
    if (this._output) {
      this._output.dispose();
      this._output = null;
    }
    if (this.sceneRT) {
      this.sceneRT.depthTexture.dispose();
      this.sceneRT.dispose();
      this.sceneRT = null;
    }
    const { sun } = this.lights;
    if (sun.shadow.map) {
      sun.shadow.map.dispose();
      sun.shadow.map = null;
    }
    if (this.tileMask) this.tileMask.texture.needsUpdate = true;
  }

  /** Start of a frame. */
  beginFrame() {
    this._began = performance.now();
    this.renderer.info.reset();
    this._requests.length = 0;
  }

  /** What the frame that ends now has done, for the book of hitches: ms of script since `beginFrame`, and what the renderer holds. */
  work() {
    const w = this._work;
    const { memory, programs } = this.renderer.info;
    w.script = performance.now() - this._began;
    w.programs = programs.length;
    w.textures = memory.textures;
    w.geometries = memory.geometries;
    return w;
  }

  /** The owner has moved the camera: apply fov and aspect, update matrices. */
  syncCamera() {
    const c = this.camera;
    const aspect = this.height >= 2 ? this.width / this.height : 16 / 9;
    if (c.fov !== this._fov || aspect !== this._aspect) {
      this._fov = c.fov;
      this._aspect = aspect;
      c.aspect = aspect;
      c.updateProjectionMatrix();
    }
    c.updateMatrixWorld();
  }

  /** Step 6 of the frame: uniforms, fog, lights and exposure from `ctx.env`. */
  refresh() {
    const { env, time } = this.ctx;
    const u = this.uniforms;
    u.uTime.value = time.now;
    u.uNight.value = env.night;
    u.uWetness.value = env.weather.wetness;
    u.uRain.value = env.weather.rain;
    u.uSunDir.value.copy(env.sunDir);
    u.uSunColor.value.copy(env.sunColor);
    u.uSunIntensity.value = env.sunIntensity;
    u.uMoonDir.value.copy(env.moonDir);
    u.uKeyDir.value.copy(env.key.dir).normalize();
    u.uKeyColor.value.copy(env.key.color).multiplyScalar(env.key.intensity);
    u.uWind.value.copy(env.weather.wind);
    u.uFogColor.value.copy(env.fogColor);
    u.uFogDensity.value = env.fogDensity;
    u.uSkyColor.value.copy(env.skyColor);
    u.uAmbientColor.value.copy(env.ambientColor);
    u.uCamPos.value.setFromMatrixPosition(this.camera.matrixWorld);
    const { fog } = this.scene;
    fog.color.copy(env.fogColor);
    fog.density = env.fogDensity;
    this.renderer.toneMappingExposure = env.exposure;
    if (!this.ctx.systems.environment) plainHaze(env.fogDensity, env.sunDir);
    if (this._low) acesToneMap(env.skyColor, env.exposure, this._background);
    else this._background.copy(env.skyColor);
    // Without an environment system there is only core's plain sky; see `plainSkyLight`.
    this.lights.update(env, u.uCamPos.value, this.ctx.systems.environment ? env.skyColor : plainSkyLight(env.skyColor, this._skyLight));
  }

  /** Step 7: draw the frame. */
  render() {
    if (this.width < 2 || this.height < 2) return;
    const { renderer } = this;
    if (this._cube.step()) this._useEnvironment();
    this.newcomers.frame();
    const info = renderer.info.render;
    const c0 = info.calls;
    const t0 = info.triangles;
    this._shadow.calls = 0;
    this._shadow.triangles = 0;
    this.renderScene();
    const mainCalls = info.calls - c0 - this._shadow.calls;
    const mainTriangles = info.triangles - t0 - this._shadow.triangles;
    const c1 = info.calls;
    const t1 = info.triangles;
    for (const o of this._requests) {
      if (o.before) o.before();
      renderer.setRenderTarget(o.target, o.face || 0);
      renderer.render(this.scene, o.camera);
      if (o.after) o.after();
    }
    this._requests.length = 0;
    renderer.setRenderTarget(null);
    const c2 = info.calls;
    const t2 = info.triangles;
    if (this.sceneRT) {
      if (this._pipeline) this._pipeline();
      else this._drawOutput();
      renderer.setRenderTarget(null);
    }
    const { calls, triangles } = this._counts;
    calls.shadow = this._shadow.calls;
    triangles.shadow = this._shadow.triangles;
    calls.main = mainCalls;
    triangles.main = mainTriangles;
    calls.aux = c0 + c2 - c1;                        // captures in preRender + requested renders
    triangles.aux = t0 + t2 - t1;
    calls.post = info.calls - c2;
    triangles.post = info.triangles - t2;
  }

  /** Render the scene with its shadow pass into `sceneRT`, or to the canvas on Low. */
  renderScene() {
    const { renderer } = this;
    const { sun } = this.lights;
    const { time, game } = this.ctx;
    const still = time.paused && !this.ctx.flags.test && !!game && !game.isPausedFor('loading');
    if (sun.castShadow) sun.shadow.prepare(this.uniforms.uKeyDir.value, this.camera, this.reversedDepth, still);
    renderer.shadowMap.needsUpdate = true;
    renderer.autoClear = true;                         // whoever turned it off and failed: the picture is cleared all the same
    renderer.setRenderTarget(this.sceneRT);
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(null);
  }

  /**
   * Everything the scene holds is made ready behind the loading screen: its programs, those of the shadow maps, too, all at once in the
   * driver's own time; and then each thing is drawn once into a corner of a few pixels, hidden ones and those out of view as well, because
   * a program is finished, and a buffer or a picture sent, only when something is drawn with it.
   *
   * In the middle of play only what has no program yet is compiled, and nothing is drawn: keep it hidden until the promise is settled.
   * @param {import('three').Object3D} [root] look only at this and what is below it
   */
  async compile(root = null) {
    const { renderer, scene, camera } = this;
    const { sun } = this.lights;
    const inPlay = this.ctx.game.phase === 'play' && !this.ctx.game.isPausedFor('loading');
    let what = scene;
    if (inPlay || root) {
      const list = [];
      (root || scene).traverse((o) => { if (!inPlay || lacksProgram(this, o)) list.push(o); });
      what = { traverse: (fn) => list.forEach(fn), traverseVisible() {} };
    }
    renderer.setRenderTarget(this.sceneRT);
    const done = [renderer.compileAsync(what, camera, scene)];
    if (sun.castShadow && sun.shadow.map) {
      renderer.setRenderTarget(sun.shadow.map);
      done.push(renderer.compileAsync(castersOf(what, renderer.properties), camera, this.shade));
    }
    renderer.setRenderTarget(null);
    await Promise.all(done);
    if (this.ctx.flags.test) return;                   // what a test adds is there at once
    if (!inPlay && !root) this._drawAll();
    this.newcomers.watch();
  }

  _drawAll() {
    if (this.width < 2 || this.height < 2) return;
    const { scene, sceneRT, renderer } = this;
    const { shadow } = this.lights.sun;
    const undo = [];                                   // object, property, value it had
    const set = [];                                    // and what it gets
    scene.traverse((o) => {
      if (o === scene || o.isLight) return;
      const { geometry: g } = o;
      // Places kept free for something that is not there yet have no corners, or no bones.
      const empty = g !== undefined && (!g.attributes?.position || (o.isSkinnedMesh && !(g.attributes.skinIndex && g.attributes.skinWeight && o.skeleton)));
      if (o.visible === empty) set.push([o, 'visible', !empty]);
      if (o.frustumCulled) set.push([o, 'frustumCulled', false]);
    });
    const { sortObjects } = renderer;
    renderer.sortObjects = false;
    this.syncCamera();
    this.refresh();
    for (const [o, key, value] of set) {
      undo.push([o, key, o[key]]);
      o[key] = value;
    }
    shadow.refresh();                                  // all cascades
    if (sceneRT) sceneRT.viewport.set(0, 0, 16, 16);
    else renderer.setViewport(0, 0, 16, 16);
    try {
      this.renderScene();
    } finally {
      if (sceneRT) sceneRT.viewport.set(0, 0, sceneRT.width, sceneRT.height);
      else renderer.setViewport(0, 0, this.width, this.height);
      renderer.sortObjects = sortObjects;
      for (const [o, key, value] of undo) o[key] = value;
      shadow.refresh();                                // drawn anew without what is hidden
    }
  }

  _drawOutput() {
    if (!this._output) {
      this._output = new OutputPass();
      this._output.renderToScreen = true;
    }
    this._output.render(this.renderer, null, this.sceneRT);
  }

  _countShadowPass() {
    const { shadowMap, info } = this.renderer;
    const original = shadowMap.render;
    shadowMap.render = (lights, scene, camera) => {
      const c = info.render.calls;
      const t = info.render.triangles;
      const { shadow } = this.lights.sun;
      shadow.begin();
      original.call(shadowMap, lights, scene, camera);
      shadow.end();
      if (this.block.camera !== camera) this.block.use(camera);     // a cascade was drawn; the scene comes next
      this._shadow.calls += info.render.calls - c;
      this._shadow.triangles += info.render.triangles - t;
    };
  }
}

/** Will the session begin on Low? Only there the canvas smooths edges itself; above, the picture arrives finished. */
function startsLow({ config, flags, storage }) {
  if (flags.test) return true;
  const chosen = config.get('core.quality');
  const held = flags.mobile && heldRung(storage);
  const tier = chosen || (held && held.tier) || initialTier({ ...flags, cores: navigator.hardwareConcurrency || 0, pixelRatio: window.devicePixelRatio || 1 });
  return (config.guard ? config.guard.cap(tier) : tier) === 'low';
}
