/**
 * Source of a test system that records every hook and core event in `window.__log`. Serve
 * it in place of a registry module: `launch({ sys: 'fx', files: { 'src/fx/index.js': recorderSource('fx') } })`.
 * `extra` is code of additional members of the returned object.
 */
export function recorderSource(id, extra = '') {
  return `
export default function create(ctx) {
  const log = (window.__log ||= []);
  const events = ['tile:enter', 'quad:lod', 'tile:exit', 'game:ready', 'game:pause', 'game:resume', 'game:teleport',
    'input:context', 'input:device', 'input:lock', 'quality:change', 'core:play', 'core:interrupted', 'i18n:change'];
  return {
    id: '${id}',
    async init() {
      log.push('init');
      for (const type of events) {
        ctx.events.on(type, (e) => {
          const t = e && e.tile;
          const text = t ? t.key + (e.q === undefined ? '' : '.' + e.q + '=' + e.lod) : Object.values(e || {}).map((v) => typeof v === 'number' ? Math.round(v) : v).join(',');
          log.push(type + ' ' + text);
        });
      }
    },
    fixedUpdate() { log.push('fixedUpdate'); },
    postPhysics() { log.push('postPhysics'); },
    update() { log.push('update'); },
    lateUpdate() { log.push('lateUpdate ' + ctx.stream.pinned); },
    frame() { log.push('frame'); },
    preRender() { log.push('preRender'); },
    dispose() { log.push('dispose'); },
    ${extra}
  };
}
`;
}
