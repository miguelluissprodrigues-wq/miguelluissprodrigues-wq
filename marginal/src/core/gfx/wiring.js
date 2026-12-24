/**
 * The knobs of core and those of systems that have a way to change at run time but do not register a knob themselves. Each uses what the
 * system offers: a public function, a debug command, a table it reads every frame, or a uniform that all its materials share.
 * A system that registers a knob of the same id takes it over.
 *
 * `share` is an estimate from counts (reads, pixels covered, triangles, passes), not a measurement: nothing here can time a GPU.
 */

const FROM_MEDIUM = { medium: 0, high: 0, ultra: 0 };
const EVERYWHERE = { low: 0, ...FROM_MEDIUM };
const name = (id) => 'knobs.name.' + id.replace('.', '-');
const words = (...w) => w.map((x) => 'knobs.level.' + x);

/** Rows of a table that its system reads while it runs, with the values they had. */
class Table {
  constructor() {
    this.rows = null;
    this._own = new Map();                         // row → key → value of the system
  }

  /** `value(own)` for the row of this tier, its own values for all others. */
  set(tier, key, value) {
    this.release(key);
    const row = this.rows[tier];
    if (!this._own.has(row)) this._own.set(row, new Map());
    this._own.get(row).set(key, row[key]);
    row[key] = value(row[key]);
  }

  release(key) {
    for (const [row, own] of this._own) if (own.has(key)) { row[key] = own.get(key); own.delete(key); }
  }
}

/** @param {object} ctx @param {object} gfx not yet `ctx.gfx` @param {import("./knobs.js").Knobs} knobs */
export function wireKnobs(ctx, gfx, knobs) {
  const { systems, events, debug } = ctx;
  const add = (id, o) => knobs.register({ id, system: id.split('.')[0], label: name(id), ...o });
  const none = null;

  // --- core: the shadow of the sun, the near ring
  const shadow = (key) => (level) => gfx.trimShadow(key, level);
  add('shadow.soft', {
    levels: words('all', 'near', 'off'), start: { medium: 1, high: 0, ultra: 0 }, raise: true, apply: shadow('soft'),
    saves: [none, { reads: 3, share: 0.03 }, { reads: 3, share: 0.02 }],
  });
  add('shadow.far', {
    levels: words('full', 'less', 'least'), start: FROM_MEDIUM, apply: shadow('far'),
    saves: [none, { calls: 12, triangles: 30000, share: 0.03 }, { calls: 4, triangles: 10000, share: 0.01 }],
  });
  add('shadow.size', { levels: words('full', 'less'), start: FROM_MEDIUM, apply: shadow('size'), saves: [none, { share: 0.01 }] });
  const rings = { near: [1, 0.72, 0.5], far: [1, 0.75], now: { near: 0, far: 0 } };
  const ring = (which) => (level) => {
    const { stream, config } = ctx;
    rings.now[which] = level;
    const { near, far } = rings.now;
    stream.knobs = () => {
      const own = config.knobs;
      return near || far ? { lod0Radius: Math.round(own.lod0Radius * rings.near[near]), lod1Radius: Math.round(own.lod1Radius * rings.far[far]) } : own;
    };
  };
  add('world.far', {
    levels: words('full', 'less'), start: EVERYWHERE, ready: () => !!ctx.stream, apply: ring('far'),
    saves: [none, { calls: 6, triangles: 40000, share: 0.01 }],
  });
  add('world.near', {
    levels: words('full', 'less', 'least'), start: FROM_MEDIUM, ready: () => !!ctx.stream, apply: ring('near'),
    saves: [none, { triangles: 25000, calls: 4, share: 0.01 }, { triangles: 70000, calls: 4, share: 0.02 }],
  });

  // --- post: parts of the chain
  const part = (what) => (level) => systems.post.toggle(what, level === 0);
  for (const [what, share, reads] of [['ao', 0.1, 22], ['bloom', 0.02, 5], ['smaa', 0.05, 11]]) {
    add('post.' + what, { levels: words('on', 'off'), start: FROM_MEDIUM, ready: () => !!systems.post?.toggle, apply: part(what), saves: [none, { reads, calls: { ao: 3, bloom: 8, smaa: 3 }[what], share }] });
  }

  // --- uniforms that all materials of a system share
  const uniform = (root, key) => {
    let found = null;
    const forget = () => { found = null; };
    events.on('game:ready', forget);
    events.on('quality:change', forget);
    return () => {
      if (found) return found;
      const { properties } = ctx.renderer;
      ctx.scene.getObjectByName(root)?.traverse((o) => {
        for (const m of found || !o.material ? [] : [o.material].flat()) found ||= m.uniforms?.[key] || properties.get(m).uniforms?.[key] || null;
      });
      return found;
    };
  };
  const byUniform = (id, root, key, values, o) => {
    const at = uniform(root, key);
    add(id, { ...o, hold: true, raise: true, ready: () => !!at(), apply: (level) => { at().value = values[level]; } });
  };
  byUniform('sky.detail', 'environment', 'uDetail', [2, 1, 0], {
    levels: words('full', 'less', 'least'), start: { low: 2, medium: 1, high: 0, ultra: 0 }, saves: [none, { reads: 5, share: 0.02 }, { reads: 1, share: 0.005 }],
  });
  byUniform('flora.taps', 'flora', 'uFloraTaps', [4, 1], { levels: words('soft', 'hard'), start: { medium: 1, high: 0, ultra: 0 }, saves: [none, { reads: 3, share: 0.02 }] });
  byUniform('flora.fine', 'flora', 'uFloraFine', [1, 0], { levels: words('on', 'off'), start: { medium: 1, high: 0, ultra: 0 }, saves: [none, { reads: 1, share: 0.005 }] });

  // --- vegetation: how far plants are meshes
  add('flora.near', {
    levels: words('full', 'less'), start: EVERYWHERE, ready: () => !!systems.flora && !!debug.cmd['flora.lod'],
    apply: (level, tier) => debug.cmd['flora.lod'](level ? { low: 38, medium: 44, high: 56, ultra: 56 }[tier] : null),
    saves: [none, { triangles: 25000, share: 0.02 }],
  });

  // --- vehicles and traffic: tables read every frame
  const vehicles = new Table();
  const traffic = new Table();
  let library = null;
  const load = () => {
    const failed = (error) => debug.error('core', error, 'knobs');
    if (systems.vehicles && !vehicles.rows) {
      import('../../vehicles/visual/library.js').then((m) => { library = m; vehicles.rows = m.VEHICLE_KNOBS; knobs.version++; knobs.apply(); }).catch(failed);
    }
    if (systems.traffic && !traffic.rows) import('../../ai/traffic/knobs.js').then((m) => { traffic.rows = m.tableOf(ctx.config); knobs.version++; knobs.apply(); }).catch(failed);
  };
  events.on('game:ready', load);
  const inTable = (id, table, change, o) => {
    const keys = Object.keys(change);
    add(id, {
      ...o, ready: () => !!table.rows && !!systems[id.split('.')[0]],
      apply(level, tier) {
        for (const key of keys) table.set(tier, key, (own) => (level ? change[key](own, level) : own));
        o.after?.(level);
      },
      release: () => { if (table.rows) for (const key of keys) table.release(key); },
    });
  };
  const UPPER = { high: 0, ultra: 0 };
  inTable('vehicles.near', vehicles, { near: (own, level) => Math.min(own, [0, 14, 8][level]) }, {
    levels: words('full', 'less', 'least'), start: { medium: 1, ...UPPER }, saves: [none, { triangles: 11000, calls: 1, share: 0.01 }, { triangles: 11000, calls: 1, share: 0.01 }],
  });
  inTable('vehicles.shadow', vehicles, { shadow: (own) => Math.min(own, 30) }, { levels: words('full', 'less'), start: FROM_MEDIUM, saves: [none, { calls: 8, triangles: 20000, share: 0.01 }] });
  inTable('vehicles.rich', vehicles, { rich: () => 0 }, { levels: words('on', 'off'), start: UPPER, saves: [none, { reads: 1, share: 0.005 }] });
  inTable('vehicles.cube', vehicles, { cube: () => 0 }, {
    levels: words('on', 'off'), start: UPPER, saves: [none, { calls: 15, triangles: 60000, share: 0.03 }],
    after(level) {                                 // the last picture of the street would stay on the paint
      const street = level && library.libraryOf(ctx).street;
      if (street?.owner) street.leave(street.owner);
    },
  });
  inTable('vehicles.hero', vehicles, { hero: () => 0 }, { levels: words('on', 'off'), start: UPPER, saves: [none, { triangles: 27000, share: 0.015 }] });
  const fewer = (...k) => (own, level) => Math.round(own * k[level]);
  inTable('traffic.parked', traffic, { parked: fewer(1, 0.55, 0.3), reach: fewer(1, 0.75, 0.6) }, {
    levels: words('full', 'less', 'least'), start: EVERYWHERE, saves: [none, { calls: 12, triangles: 60000, share: 0.02 }, { calls: 8, triangles: 30000, share: 0.01 }],
  });
  // Script and not drawing: real vehicles go on rails nearer to the player. Its `calls` are that script, counted in draw calls.
  inTable('traffic.bodies', traffic, { dynamic: fewer(1, 0.6), real: fewer(1, 0.7) }, { levels: words('full', 'less'), start: EVERYWHERE, saves: [none, { calls: 8, share: 0.005 }] });
  inTable('traffic.cars', traffic, { cars: fewer(1, 0.65) }, { levels: words('full', 'less'), start: EVERYWHERE, saves: [none, { calls: 8, triangles: 40000, share: 0.01 }] });
}

/** Words of the Advanced page and of the report. */
export const KNOB_STRINGS = {
  en: {
    level: { all: 'All', near: 'Near', off: 'Off', on: 'On', full: 'Full', less: 'Less', least: 'Least', soft: 'Soft', hard: 'Hard' },
    name: {
      'shadow-soft': 'Soft shadows', 'shadow-far': 'Reach of shadows', 'shadow-size': 'Detail of shadows', 'world-near': 'Reach of fine detail', 'world-far': 'Reach of houses and trees',
      'post-ao': 'Shade in corners', 'post-bloom': 'Glow', 'post-smaa': 'Smooth edges', 'sky-detail': 'Fine clouds',
      'flora-taps': 'Shadows on plants', 'flora-fine': 'Gloss on leaves', 'flora-near': 'Reach of full plants',
      'vehicles-near': 'Reach of fine cars', 'vehicles-shadow': 'Reach of car shadows', 'vehicles-rich': 'Depth of paint', 'vehicles-cube': 'Street in the paint',
      'vehicles-hero': 'Finest model for your car', 'traffic-parked': 'Parked cars', 'traffic-cars': 'Cars on the road', 'traffic-bodies': 'Cars with real physics',
    },
  },
  pt: {
    level: { all: 'Todas', near: 'Perto', off: 'Não', on: 'Sim', full: 'Tudo', less: 'Menos', least: 'Mínimo', soft: 'Suaves', hard: 'Duras' },
    name: {
      'shadow-soft': 'Sombras suaves', 'shadow-far': 'Alcance das sombras', 'shadow-size': 'Detalhe das sombras', 'world-near': 'Alcance do detalhe', 'world-far': 'Alcance de casas e árvores',
      'post-ao': 'Sombra nos cantos', 'post-bloom': 'Brilho das luzes', 'post-smaa': 'Contornos suaves', 'sky-detail': 'Nuvens finas',
      'flora-taps': 'Sombras nas plantas', 'flora-fine': 'Brilho das folhas', 'flora-near': 'Alcance das plantas',
      'vehicles-near': 'Alcance dos carros finos', 'vehicles-shadow': 'Sombras dos carros', 'vehicles-rich': 'Fundo da pintura', 'vehicles-cube': 'Rua na pintura',
      'vehicles-hero': 'Teu carro mais fino', 'traffic-parked': 'Carros parados', 'traffic-cars': 'Carros na estrada', 'traffic-bodies': 'Carros com física real',
    },
  },
};
