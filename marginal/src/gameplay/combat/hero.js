/**
 * The player's side: which weapon is in his hand, raising it, assisted and free aim, recoil, the trigger, blows, and firing from the wheel. It turns his view
 * only by adding to what the look controls ask for, so the cameras stay the player system's.
 */
import { AIM, WEAPONS } from '../../content/weapons.js';
import { BIT } from './hud.js';
import { RAD, bearing, chooseTarget, clamp, inArc, nextTarget, spreadOf, wrap } from './rules.js';

const share = (rate, dt) => 1 - Math.exp(-rate * dt);
const LOOK = {}; const EYE = { x: 0, z: 0, yaw: 0 }; const WAY = { x: 0, y: 0, z: 0 }; const FROM = { x: 0, y: 0, z: 0 }; const CONE = { bloom: 0, speed: 0, settled: 1 }; const SIGHT = { x: 0, y: 0, gap: 0, threat: false, held: false };      // made once: he aims every frame

export class Hero {
  /** @param {object} sys what `index.js` shares: `ctx combat player() marks() clear(from, mark) loose(actor, arm, direction, spread) aimPoint() blow(def, n, shove) tell() hud` */
  constructor(sys) {
    this.sys = sys; this.raise = 0; this.keep = 0; this.lock = null; this.free = false; this.aimOn = false; this.trigger = 0; this.heldFor = 0; this.next = 0; this.waited = 0;
    this.kickX = this.kickY = 0; this.t = 0; this.swing = null; this.string = 0; this.sinceBlow = 9; this.gesture = { dx: 0, dy: 0, t: 0, since: 0 }; this.driving = false; this.dry = 0; this.point = null;
    this.steady = false; this.late = 0; this.glance = 0; this.blind = false; this.unseen = 0; this.lost = false; this.watched = null;
    /** The way he fires from the wheel, while `keep` lasts. */
    this.way = WAY;
  }

  get assisted() { const { ctx } = this.sys; return ctx.input.device !== 'kbm' && ctx.config.get('combat.assist', true) !== false; }

  /** The weapon he would fire from the wheel: the one in his hand if it can be, else the first that can. */
  driveArm() {
    const now = this.sys.combat.armed(this.sys.player());
    if (now?.def.drive) return now;
    const list = this.sys.arms(this.sys.player()).filter((a) => a.def.drive);
    return list.find((a) => !a.empty) ?? list[0] ?? null;
  }

  /** @param {1|-1} way */
  cycle(way) {
    const { combat } = this.sys; const p = this.sys.player(); const owned = ['fists', ...this.sys.arms(p).map((a) => a.id)].filter((id) => !p.vehicle || WEAPONS[id].drive);
    if (p.vehicle) { const now = this.driveArm()?.id; if (owned.length) combat.select(p, owned[(owned.indexOf(now) + way + owned.length) % owned.length]); return; }
    const now = combat.armed(p)?.id ?? 'fists';
    if (owned.length > 1) combat.select(p, owned[(owned.indexOf(now) + way + owned.length) % owned.length]); else this.sys.tell(true);
  }

  /** The hands are empty again, or somebody else has the controls. */
  rest() {
    const { input } = this.sys.ctx; input.release?.('Touch:aim'); this.virtual = false; this.raise = 0; this.keep = 0; this.lock = null; this.trigger = 0; this.kickX = this.kickY = 0; this.steady = this.blind = this.lost = false; this.watched = null;
  }

  /** The thumb on the fire button has moved. */
  drag(dx, dy, now) {
    const g = this.gesture; if (now - g.t > 0.12) { g.dx = g.dy = 0; g.since = now; }
    g.t = now; g.dx += dx; g.dy += dy;
    if (this.lock && Math.abs(g.dx) > AIM.flick && Math.abs(g.dx) > 1.5 * Math.abs(g.dy) && now - g.since < AIM.flickIn) { this.flick(Math.sign(g.dx)); g.dx = g.dy = 0; g.since = now; this.flicked = now; return; }
    if (now - (this.flicked ?? -9) < 0.25) return;
    if (this.lock && now - g.since > AIM.flickIn && Math.hypot(g.dx, g.dy) > 14) { this.lock = null; this.free = true; }
    if (!this.lock) { const { config } = this.sys.ctx; const k = AIM.drag * config.get('core.sensitivity', 1); this.lookX = (this.lookX ?? 0) + dx * k; this.lookY = (this.lookY ?? 0) - dy * k * (config.get('core.invertY', false) ? -1 : 1); }
  }

  lift() { this.free = false; this.gesture.t = -9; }

  flick(dir) { const { x, z } = this.sys.player().position; const a = this.sys.player().aim(LOOK); this.lock = nextTarget(this.sys.threats(), this.lock, { x, z, yaw: a.yaw }, dir, this.sys.clear); }

  update(dt) {
    const { ctx, combat, hud } = this.sys; const { input } = ctx; const p = this.sys.player();
    this.t += dt; this.sinceBlow += dt; this.dry = Math.max(0, this.dry - dt);
    const context = input.context; const on = !p.locked && (context === 'foot' || context === 'vehicle') && p.health > 0;
    if (Boolean(p.vehicle) !== this.driving) { this.driving = Boolean(p.vehicle); this.rest(); this.aimOn = false; this.sys.tell(); }
    if (!on || p.state === 'down' || p.state === 'busy') { if (this.virtual || this.raise) this.rest(); hud?.aimAt(null); this.buttons(context, on); this.swing = null; return; }
    if (this.driving) { if (input.pressed('weaponNext')) this.cycle(1); this.wheel(dt, p); this.buttons(context, on); return; }
    if (input.pressed('weaponNext')) this.cycle(1); else if (input.pressed('weaponPrev')) this.cycle(-1);
    // The aim key draws a firearm that is put away: the last one he held.
    if (input.pressed('aim') && input.device === 'kbm' && combat.armed(p) === null) this.sys.last(p);
    const arm = combat.armed(p); const gun = arm?.def.kind === 'gun';
    if (gun && input.pressed('reload')) this.sys.reload(p);
    if (gun) this.hold(dt, p, arm); else { if (this.virtual || this.raise) this.rest(); this.aimOn = false; hud?.aimAt(null); }
    this.blows(dt, p, arm);
    this.buttons(context, on);
  }

  // ---- a firearm ------------------------------------------------------------------------------

  hold(dt, p, arm) {
    const { ctx, hud } = this.sys; const { input } = ctx; const { def } = arm;
    const fire = input.down('attack'); const press = input.pressed('attack'); const could = p.phase === 'ground';
    // A tap waits until the weapon is up and lies on its target, then half a second more for the hammer.
    if (press) { this.trigger = 0.5; this.late = 0; this.keep = AIM.linger; } else if (this.trigger > 0 && (this.steady || !could || (this.late += dt) > AIM.late)) this.trigger = Math.max(0, this.trigger - dt);
    this.heldFor = fire ? this.heldFor + dt : 0; if (fire) this.keep = AIM.linger; else if (this.trigger <= 0) this.keep = Math.max(0, this.keep - dt);
    const wish = could && (this.keep > 0 || this.aimOn); if (wish) input.press?.('Touch:aim'); else if (this.virtual) input.release?.('Touch:aim');
    this.virtual = wish;
    const was = this.raise; this.raise = p.aiming ? this.raise + dt : 0;
    // ---- whom he holds
    if (this.assisted) {
      const begins = (p.aiming && was === 0) || (press && !this.lock);
      if (begins && !this.free) { this.lock = this.choose(p); this.waited = 0; }
    } else this.lock = null;
    if (!p.aiming && this.raise === 0 && was > 0) this.lock = null;
    if (this.lock) { const m = this.sys.fresh(this.lock); if (!m || Math.hypot(m.x - p.position.x, m.z - p.position.z) > (def.hold ?? AIM.range) * 1.15) this.lock = p.aiming ? this.choose(p) : null; else this.lock = m; }
    this.watch(dt, p, fire, press);
    // ---- the view
    let lx = this.lookX ?? 0; let ly = this.lookY ?? 0; this.lookX = this.lookY = 0; let off = 0;
    if (this.lock && p.aiming) {
      const a = p.aim(LOOK); const m = this.lock; const dx = m.x - a.origin.x; const dz = m.z - a.origin.z; const y = m.y + m.height * (m.heavy ? 0.55 : 0.68); const ex = wrap(bearing(dx, dz) - a.yaw); const ey = Math.atan2(y - a.origin.y, Math.hypot(dx, dz)) - a.pitch;
      const k = share(AIM.turn, dt); lx += ex * k; ly += ey * k; off = Math.hypot(ex, ey); this.waited += dt;
      this.kickX = this.kickY = 0;
    } else if (p.aiming) {
      // His breath, slow, up and down more than aside; and a tremor of the arms. Crouched half of it, on the move more; it calms a little while he holds still.
      const w = (def.sway ?? 0.2) * RAD * (1 + p.speed * 0.5) * (p.crouching ? 0.5 : 1) * (1 - 0.3 * clamp(this.raise / 2, 0, 1)); const { t } = this;
      ly += w * (1.7 * Math.cos(1.7 * t) + 0.6 * Math.cos(5.3 * t + 1)) * dt; lx += w * (0.6 * Math.cos(1.05 * t + 0.5) + 0.42 * Math.cos(4.1 * t)) * dt;
      const k = share(AIM.settle, dt); lx -= this.kickX * k; ly -= this.kickY * k; this.kickX -= this.kickX * k; this.kickY -= this.kickY * k;
    }
    if (lx || ly) input.addLook?.(lx, ly);
    // ---- the trigger
    const wants = this.lost || (this.blind && this.lock) ? false : def.auto ? fire || this.trigger > 0 : this.trigger > 0 || (fire && this.heldFor > (def.held ?? def.every));
    const settled = this.raise >= AIM.raise && (!this.lock || off < 0.045 || this.waited > 0.6); this.steady = p.aiming && settled && !this.blind;
    CONE.bloom = arm.bloom; CONE.speed = p.speed; CONE.settled = this.raise / 0.45; const spread = spreadOf(def, CONE) * (p.crouching ? 0.75 : 1);
    this.point = p.aiming ? this.sys.aimPoint() : null;
    this.next = Math.max(0, this.next - dt);
    if (wants && p.aiming && settled) this.pull(p, arm, spread);
    else if (wants && arm.dry && could) this.click(p, arm);
    if (this.point && hud) { const { gfx } = ctx; const h = gfx?.height ?? 720; SIGHT.x = (gfx?.width ?? 1280) / 2; SIGHT.y = h / 2; SIGHT.gap = clamp((Math.tan(spread * RAD) / Math.tan((ctx.camera.fov * RAD) / 2)) * (h / 2), 4, 90); SIGHT.threat = Boolean(this.lock || this.point.mark?.threat); SIGHT.held = Boolean(this.lock); hud.aimAt(SIGHT); } else hud?.aimAt(null);
    this.sys.threaten(dt, p, this.point?.mark);
  }

  /** The nearest threat before him to whom the line is free. */
  choose(p) { EYE.x = p.position.x; EYE.z = p.position.z; EYE.yaw = p.aim(LOOK).yaw; EYE.range = this.sys.combat.armed(p)?.def.hold ?? AIM.range; return chooseTarget(this.sys.threats(), EYE, this.sys.clear); }

  /**
   * Who goes behind a wall is let go of: a few looks a second; for as long as he is hidden no round is wasted on the wall. Then the next one in the open; with nobody there
   * the weapon waits (`lost`) until somebody shows himself, or the button is pressed anew, which fires where he looks.
   */
  watch(dt, p, fire, press) {
    if (!this.assisted || press || !fire || this.free) this.lost = false;
    const who = this.lock?.entity ?? null;
    if (who !== this.watched) { this.watched = who; this.blind = false; this.unseen = 0; this.glance = AIM.look; if (this.lock) this.lost = false; }
    if (!p.aiming || !(this.lock || this.lost)) return;
    this.glance -= dt; if (this.blind) this.unseen += dt;
    if (this.glance <= 0) {
      this.glance = AIM.look;
      if (this.lost) { this.lock = this.choose(p); this.waited = 0; } else { this.blind = !this.sys.clear(this.lock); if (!this.blind) this.unseen = 0; }
    }
    if (this.blind && this.unseen >= AIM.blind) { this.lock = this.choose(p); this.waited = 0; this.lost = !this.lock && fire; this.blind = false; this.unseen = 0; }
  }

  pull(p, arm, spread) {
    const { def } = arm;
    if (arm.dry) { this.click(p, arm); return; }
    if (!arm.ready || (!def.auto && this.trigger <= 0 && this.next > 0)) return;
    this.trigger = 0; this.next = def.held ?? def.every;
    const o = this.sys.eyes(p); const t = this.point; const l = Math.hypot(t.x - o.x, t.y - o.y, t.z - o.z) || 1;
    if (!this.sys.loose(p, arm, { x: (t.x - o.x) / l, y: (t.y - o.y) / l, z: (t.z - o.z) / l }, spread)) return;
    const calm = this.sys.ctx.input.device === 'kbm' ? 1 : 0.6; const up = def.kick[0] * RAD * calm * (p.crouching ? 0.7 : 1); const side = def.kick[1] * RAD * calm * (this.sys.random() * 2 - 1);
    this.sys.ctx.input.addLook?.(side, up); this.kickX += side * AIM.back; this.kickY += up * AIM.back;
  }

  click(p, arm) {
    if (arm.loading > 0) return;
    this.trigger = 0;
    if (this.sys.reload(p)) return;
    if (this.dry > 0) return;
    this.dry = 0.5; this.sys.dry(p.position); this.sys.none();
  }

  // ---- blows ----------------------------------------------------------------------------------

  /** `player:attack` with empty hands or a stick. */
  strike() {
    const p = this.sys.player(); const arm = this.sys.combat.armed(p); const def = arm?.def ?? WEAPONS.fists;
    if (def.kind !== 'melee' || (this.swing && this.swing.t < def.every * 0.9) || p.vehicle) return;
    this.string = this.sinceBlow < def.string ? (this.string + 1) % 3 : 0; this.sinceBlow = 0;
    this.swing = { def, n: this.string, t: 0, met: false, shove: false, show: true, press: true };
  }

  blows(dt, p, arm) {
    const s = this.swing; const { input } = this.sys.ctx;
    if (!s) return;
    if (s.show) {
      s.show = false; const who = p.character; const { def, n } = s;
      // The player system has begun a right; the second of a string is a left. A stick is ours to swing.
      if (who && (arm || n === 1)) who.play('punch', { fade: 0.05, speed: 0.56 / def.every, side: n === 1 ? 'L' : 'R', layer: p.speed > 0.6 ? 'upper' : 'full' });
      this.sys.sound('swing', p.position);
    }
    s.t += dt; if (!input.down('attack')) s.press = false;
    if (!s.met && s.t >= s.def.contact) { s.met = true; this.sys.blow(s.def, s.n, false); }
    if (!s.shove && s.press && s.t > 0.42) {
      s.shove = true; s.pushed = s.t + 0.14; p.character?.play('punch', { fade: 0.08, speed: 1.1, side: s.n === 1 ? 'R' : 'L', layer: 'upper' });
    }
    if (s.pushed && s.t >= s.pushed) { s.pushed = 0; this.sys.blow(s.def, 0, true); this.string = 2; }
    if (s.t > s.def.every && !(s.press && !s.shove) && !s.pushed) this.swing = null;
  }

  // ---- from the wheel ---------------------------------------------------------------------------

  wheel(dt, p) {
    const { ctx, hud } = this.sys; const arm = this.driveArm(); const v = p.vehicle;
    if (!arm || !v) { hud?.aimAt(null); return; }
    const { def } = arm; const fire = ctx.input.down('attack');
    // Without a locked pointer the right button is what turns the view.
    if (ctx.input.pressed('attack')) this.trigger = 0.4; else this.trigger = Math.max(0, this.trigger - dt);
    this.heldFor = fire ? this.heldFor + dt : 0; this.next = Math.max(0, this.next - dt);
    this.keep = fire || this.trigger > 0 || (ctx.input.down('aim') && (ctx.input.pointerLocked || ctx.input.device !== 'kbm')) ? 1.2 : Math.max(0, this.keep - dt);
    if (this.keep <= 0) { hud?.aimAt(null); this.lock = null; return; }
    const { x, z } = p.position; const { yaw } = p.aim(LOOK); const { heading } = p; const ok = (m) => inArc(heading, bearing(m.x - x, m.z - z)) && this.sys.clear(m);
    this.lock = this.lock && this.sys.fresh(this.lock); if (this.lock && !ok(this.lock)) this.lock = null;
    if (!this.lock) this.lock = this.assisted ? chooseTarget(this.sys.threats(), { x, z, yaw: heading, cone: AIM.driveArc, range: AIM.driveRange }, ok) : chooseTarget(this.sys.threats(), { x, z, yaw, cone: AIM.driveCone, range: AIM.driveRange }, ok);
    const o = this.sys.eyes(p, this.lock ? bearing(this.lock.x - x, this.lock.z - z) : yaw, FROM); const d = WAY;
    if (this.lock) { const m = this.lock; const dx = m.x - o.x; const dy = m.y + m.height * (m.heavy ? 0.6 : 0.66) - o.y; const dz = m.z - o.z; const l = Math.hypot(dx, dy, dz) || 1; d.x = dx / l; d.y = dy / l; d.z = dz / l; } else { const a = heading + clamp(wrap(yaw - heading), -AIM.driveArc, AIM.driveArc); d.x = Math.sin(a); d.y = 0.004; d.z = -Math.cos(a); }
    const spread = spreadOf(def, { bloom: arm.bloom, speed: Math.min(3, Math.abs(p.speed) * 0.15) });
    if ((this.trigger > 0 || (fire && (def.auto || this.next <= 0))) && (arm.dry || arm.ready)) { if (arm.dry) this.click(p, arm); else { this.trigger = 0; this.next = def.held ?? def.every; this.sys.loose(p, arm, d, spread); } }
    if (hud) hud.aimAt(this.sys.onScreen(o.x + d.x * 22, o.y + d.y * 22, o.z + d.z * 22, this.lock, spread));
  }

  // ---- the buttons ------------------------------------------------------------------------------

  buttons(context, on) {
    const { hud } = this.sys; if (!hud) return;
    const p = this.sys.player(); let show = 0; let set = 0;
    if (on && this.sys.combat.carries(p)) {
      const { aim, weapon, reload, fire } = BIT;
      if (this.driving) { if (this.driveArm()) show = fire | weapon; } else {
        const arm = this.sys.combat.armed(p); show = weapon;
        if (arm?.def.kind === 'gun') { show |= aim; if (arm.clip < arm.def.clip && arm.reserve > 0) show |= reload; if (this.aimOn) set = aim; }
      }
    }
    hud.wear(this.driving ? this.driveArm()?.id ?? null : this.sys.combat.armed(p)?.id ?? null);
    hud.arrange(context, show, set);
  }
}
