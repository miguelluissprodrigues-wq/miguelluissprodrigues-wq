/** The debug overlay (`debugToggle`): frame rate, `stats()`, stream, errors, host check. */

export function createOverlay(ctx, api) {
  const box = document.createElement('pre');
  box.id = 'debug-overlay';
  box.style.cssText = 'position:absolute;right:0;top:0;z-index:30;margin:0;padding:8px 12px;max-width:min(560px,96cqw);'
    + 'max-height:100cqh;overflow:auto;box-sizing:border-box;background:rgba(16,18,22,.82);color:#e8ecf2;'
    + 'font:11px/1.45 ui-monospace,Menlo,Consolas,monospace;white-space:pre-wrap;display:none';
  ctx.uiRoot.append(box);
  let visible = false;
  let since = 1;
  let frames = 0;
  let errorsSeen = 0;

  const show = (on) => {
    visible = on;
    since = 1;
    box.style.display = on ? 'block' : 'none';
    // Under a thumb it must not swallow the controls; with a mouse it scrolls.
    box.style.pointerEvents = ctx.input.device === 'touch' ? 'none' : 'auto';
  };

  const list = (o) => Object.entries(o).map(([k, v]) => `${k} ${v}`).join('  ');

  const text = (fps) => {
    const s = api.stats();
    const p = ctx.camera.position;
    const st = ctx.stream;
    const lines = [
      `${fps.toFixed(0)} fps   ${ctx.config.quality}   scale ${ctx.config.renderScale}   ${ctx.canvas.width}×${ctx.canvas.height}`,
      `calls  ${list(s.calls)}`,
      `tris   ${list(s.triangles)}`,
      `programs ${s.programs}  textures ${s.textures}  geometries ${s.geometries}  gpu ${s.gpuMB} MB  bodies ${s.bodies}`,
      `ms     ${list(s.ms)}`,
      `cam    ${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}   owner ${ctx.game.cameraOwner}   input ${ctx.input.context}/${ctx.input.device}`,
      `tiles  ${st.active.size}  jobs ${ctx.scheduler.pending}  ready ${st.ready}  paused ${ctx.time.paused}`,
      `host   ${list(ctx.debug.host)}`,
      `errors ${ctx.debug.errors.length}`,
      ...ctx.debug.errors.map((e) => `  [${e.id} ${e.where}] ${e.message}${e.count > 1 ? ' ×' + e.count : ''}`),
    ];
    return lines.join('\n');
  };

  return {
    id: 'core.overlay',
    /** Show or hide. */
    show,
    /** True while it is on screen. */
    get visible() { return visible; },
    frame(rdt) {
      // On a developer's machine a new error opens the overlay by itself.
      if (ctx.flags.dev && !ctx.flags.test && ctx.debug.errors.length > errorsSeen) show(true);
      errorsSeen = ctx.debug.errors.length;
      if (ctx.input.pressed('debugToggle')) show(!visible);
      if (!visible) return;
      since += rdt;
      frames++;
      if (since < 0.5) return;
      box.textContent = text(frames > 1 ? frames / since : 1 / Math.max(rdt, 1e-3));
      since = 0;
      frames = 0;
    },
  };
}
