/**
 * What a person does with a firearm in his hands: carries it, raises it, loads it, holds it out of the window of a car. Three-free.
 *
 * A layer over whatever the legs do. The weapon is placed first, in the frame of the person: low before the chest while he stands and walks, upright across it when
 * he runs, along the line of sight while it is up, before the chest while it is loaded; then the hands go to it by IK. So the hand on the fore-end stays there in
 * every gait, and the barrel lies on the line of fire because the hands hold it there. Whoever owns the weapon (`combat`) fixes its model to the hand once, turned by
 * `GRIP`, and says how far it is up, where to, and how far loading has come; nothing here knows a weapon by name. It makes no objects.
 *
 * Frame of a weapon: the palm of the hand at the grip is the origin, barrel along −Z, up +Y; metres.
 */
import { B, fromBasis, mul, nlerp, rotate, setAxis, setEuler, twoBone } from './skeleton.js';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const ease = (x) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };
const ACROSS = 0.75;                                           // m: no arm reaches out of a window further off
const POST = 0.075;                                            // m from the middle of the arm to the pillars of the window
const SHOULDER = 0.1;                                          // m the shoulder of a driver is behind his hips
const PALM = 0.08;                                             // m from the wrist to the palm, reference body

/** Turn of a weapon in the frame of the hand that holds its grip, as a quaternion: `long`: with a stock, the wrist bent a little under it. */
const turned = (a) => [Math.sin(a / 2), 0, 0, Math.cos(a / 2)];
export const GRIP = { short: turned(-Math.PI / 2), long: turned(-Math.PI / 2 + 0.42) };
// `rounds`: a magazine in the left hand, turned so that it goes into its well as it is drawn there (see `AT_WELL`, below).
const BACK = Object.fromEntries(['short', 'long'].map((k) => [k, Float32Array.of(-GRIP[k][0], -GRIP[k][1], -GRIP[k][2], GRIP[k][3])]));

/** Unit quaternion of a frame: barrel along `d`, up as near to `u` as it can be. */
function along(d, u, out, o = 0) {
  let zx = -d[0]; let zy = -d[1]; let zz = -d[2]; let n = 1 / (Math.sqrt(zx * zx + zy * zy + zz * zz) || 1); zx *= n; zy *= n; zz *= n;
  let xx = u[1] * zz - u[2] * zy; let xy = u[2] * zx - u[0] * zz; let xz = u[0] * zy - u[1] * zx; n = Math.sqrt(xx * xx + xy * xy + xz * xz);
  if (n < 1e-4) { xx = 1; xy = xz = 0; n = 1; } xx /= n; xy /= n; xz /= n;
  fromBasis(xx, xy, xz, zy * xz - zz * xy, zz * xx - zx * xz, zx * xy - zy * xx, zx, zy, zz, out, o);
}
/** Frame of a hand: `palm` the way its palm faces, `fingers` the way they run. `s` −1 left, 1 right. */
function handOf(palm, fingers, s) {
  // X of a hand points out of its palm on the left and into its back on the right; the fingers run along −Y.
  const x = palm.map((v) => -s * v); const k = x[0] * fingers[0] + x[1] * fingers[1] + x[2] * fingers[2]; const y = fingers.map((v, i) => -(v - k * x[i])); const n = Math.hypot(...y); for (let i = 0; i < 3; i++) y[i] /= n;
  const q = new Float32Array(4); fromBasis(...x, ...y, x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0], q, 0); return q;
}
const unit = (v) => { const n = Math.hypot(...v); return v.map((x) => x / n); };

/** Where a weapon is, in the frame of the chest: place of the grip, way of the barrel, its up. */
const pose = (at, d, up) => { const q = new Float32Array(4); along(unit(d), up, q); return { at, q }; };
const CARRY = pose([0.135, -0.115, -0.205], [-0.66, -0.4, -0.62], [0.1, 1, -0.2]);        // low, across the body
const RUN = pose([0.13, -0.2, -0.235], [-0.62, 0.5, -0.6], [0.2, 0.8, 0.5]);              // muzzle up, close to the chest
const LOAD = {
  magazine: pose([0.13, -0.1, -0.25], [-0.38, 0.32, -0.86], [0.5, 0.85, 0]),
  pistol: pose([0.07, 0, -0.33], [-0.3, 0.32, -0.88], [0.45, 0.9, 0]),
  shells: pose([0.15, -0.15, -0.2], [-0.5, 0.3, -0.8], [0.5, 0.85, 0]),
  empty: pose([0.05, -0.02, -0.3], [-0.3, 0.8, -0.5], [0.5, 0.5, 0.4]),                   // a drum: first the cases fall out behind,
  cylinder: pose([0.07, -0.04, -0.3], [-0.35, -0.55, -0.75], [0.35, 0.8, -0.4]),          // then the rounds go in from behind
};
/** The left hand: under the fore-end; round the right one; at a magazine; at the belt, in the frame of the hips. */
const UNDER = handOf([0, 1, 0], unit([0.5, 0.1, -0.86]), -1); const ROUND = handOf(unit([1, 0.15, 0.1]), unit([0.12, -0.35, -0.93]), -1);
const AT_WELL = handOf([1, 0, 0], unit([0, 0.12, -1]), -1); const FROM_ABOVE = handOf(unit([0.35, -1, 0]), unit([0.8, 0.2, -0.6]), -1); const AT_BELT = handOf(unit([0.75, 0, 0.65]), unit([0.15, -1, -0.15]), -1);
GRIP.rounds = [-AT_WELL[0], -AT_WELL[1], -AT_WELL[2], AT_WELL[3]];
const BELT = [-0.165, 0.05, -0.15];

/** Stops of the left hand while he loads, by the share of the time that has gone: [share, place, m below it]. */
const FORE = 0; const WELL = 1; const POUCH = 2; const TOP = 3;
export const LOADING = {
  magazine: [[0, FORE, 0], [0.13, WELL, 0], [0.2, WELL, 0], [0.31, WELL, 0.13], [0.44, POUCH, 0], [0.52, POUCH, 0], [0.66, WELL, 0.12], [0.74, WELL, 0], [0.8, WELL, 0], [0.88, TOP, 0], [0.92, TOP, 0], [1, FORE, 0]],
  cylinder: [[0, FORE, 0], [0.12, WELL, 0], [0.32, WELL, 0.01], [0.46, POUCH, 0], [0.54, POUCH, 0], [0.68, WELL, 0], [0.82, WELL, 0], [1, FORE, 0]],
  shells: [[0, WELL, 0.05], [0.12, WELL, 0.05], [0.42, POUCH, 0], [0.5, POUCH, 0], [0.82, WELL, 0.03], [1, WELL, 0]],
};
/** Shares of the time in which the left hand has the old rounds and the new ones, for whoever draws them. */
export const CARRIED = { magazine: [0.2, 0.4, 0.5, 0.74], cylinder: [2, 2, 0.52, 0.72], shells: [2, 2, 0.48, 0.92] };

// --- scratch
const T = new Float32Array(16); const W = new Float32Array(4); const hq = new Float32Array(4); const ha = new Float32Array(4); const hb = new Float32Array(4);
const g = [0, 0, 0]; const v = [0, 0, 0]; const u = [0, 0, 0]; const a = [0, 0, 0]; const b = [0, 0, 0]; const S = [0, 0, 0]; const pole = [0, 0, 0]; const dir = [0, 0, 0]; const UP = [0, 1, 0]; const palmAt = [0, 0, 0];
const mix = (out, x, k) => { out[0] += (x[0] - out[0]) * k; out[1] += (x[1] - out[1]) * k; out[2] += (x[2] - out[2]) * k; };
const ARM = [B.armL, B.armR]; const FOREARM = [B.foreL, B.foreR]; const HAND = [B.handL, B.handR]; const FING = [B.fingL, B.fingR]; const CLAV = [B.clavL, B.clavR];

export class Hold {
  /** @param {import('./animator.js').Animator} anim */
  constructor(anim) {
    this.anim = anim;
    /** `{ long, fore: [x, y, z], butt: [y, z], load, well: [x, y, z] }` in the frame of the weapon, or null: nothing to hold. */
    this.what = null;
    /** 0…1: how far it is up, the unit direction it points to in the frame of the person, the blow of the last shot. */
    this.up = 0; this.d = [0, 0, -1]; this.kick = 0;
    /** The hand that has the grip: 1 right; 0 left, only out of a window. `pane`: m from the seat to the window on that side, 0 where there is none; `sill`: its lower edge, m above the hips; `front`, `rear`: where it begins and ends, m behind them. */
    this.side = 1; this.pane = 0; this.sill = 0.44; this.front = -Infinity; this.rear = Infinity;
    /** Share of the time of loading that has gone, 0…1, or −1. */
    this.loaded = -1; this.tight = 0;
    this.weight = 0; this.loading = 0; this.t = 0; this.kind = 'magazine';
  }

  /** Is there anything to do for `evaluate`? */
  get on() { return this.share > 0.002; }
  get share() { return this.what ? this.weight * (this.seated ? Math.max(this.up, this.loading) : this.what.long ? 1 : Math.max(this.up, this.loading)) : 0; }
  get seated() { return this.anim.origin === 'hip'; }

  advance(dt) {
    if (!this.what) { this.weight = 0; this.loading = 0; return; }
    const c = this.anim.clip; const over = this.anim.upper;
    const may = (!c || c.spec.hold) && !(over && !over.leaving && !over.spec.hold);
    this.weight = clamp(this.weight + (may ? dt : -dt) * 6, 0, 1);
    this.loading = clamp(this.loading + (this.loaded >= 0 ? dt : -dt) * 7, 0, 1);
    if (this.loaded >= 0) { this.t = this.loaded; this.kind = this.what.load; }
  }

  /** The window is beyond the seat next to his: he leans over to it, and the arm stays inside. */
  get across() { return this.pane > ACROSS; }

  /** What the trunk and the head do for it: before the forward pass. */
  brace(q) {
    const eyes = this.weight * ease(this.loading) * (this.seated ? 0.4 : 1);
    if (eyes > 0.002) { setEuler(T, 0, -0.16 * eyes, 0, 0); mul(q, B.neck * 4, T, 0, q, B.neck * 4); setEuler(T, 0, -0.24 * eyes, 0.06 * eyes, 0); mul(q, B.head * 4, T, 0, q, B.head * 4); }   // looks at what his hands do
    const w = this.weight * this.up * (1 - ease(this.loading)); if (w < 0.002) return;
    const [x, y, z] = this.d; const pitch = Math.asin(clamp(y, -1, 1));
    if (this.seated) {
      const s = this.side ? 1 : -1; const turn = clamp(Math.atan2(-x, -z), -1.2, 1.2) * 0.35 * w;
      // The window may begin before his shoulder: he bends forward until the arm finds it. To the far one he leans over as far as the belt lets him.
      const lean = this.pane > 0 && !this.across ? clamp((SHOULDER + POST - this.rear) / 0.34, 0, 0.62) * w : 0; const over = this.across ? 0.5 * w : 0; const out = this.pane > 0 && !over ? 1 : 0;
      if (lean > 0 || over > 0) { setEuler(T, 0, -lean - 0.25 * over, 0, -s * over); mul(q, B.spine * 4, T, 0, q, B.spine * 4); }
      setEuler(T, 0, -0.1 * w, lean > 0 ? turn * 0.3 : turn, -s * (out ? 0.22 : 0.1) * w); mul(q, B.chest * 4, T, 0, q, B.chest * 4);
      setEuler(T, 0, 0.05 * w + lean * 0.8, 0, s * ((out ? 0.2 : 0.08) * w + over * 0.7)); mul(q, B.neck * 4, T, 0, q, B.neck * 4);
      setEuler(T, 0, 0, s * 0.25 * w, s * 0.08 * w); mul(q, CLAV[this.side] * 4, T, 0, q, CLAV[this.side] * 4);
      return;
    }
    const long = this.what.long ? w : 0;
    // The right shoulder goes back behind the stock, the head stays with the sights and comes down to them.
    const twist = -0.34 * long;
    setEuler(T, 0, (pitch * 0.35 - 0.08) * w, twist, 0); mul(q, B.chest * 4, T, 0, q, B.chest * 4);
    setEuler(T, 0, (pitch * 0.3 - 0.14) * long, -twist * 0.55, -0.1 * long); mul(q, B.neck * 4, T, 0, q, B.neck * 4);
    setEuler(T, 0, (pitch * 0.2 + 0.02) * long, -twist * 0.45, -0.13 * long); mul(q, B.head * 4, T, 0, q, B.head * 4);
    if (long) { setEuler(T, 0, 0, -0.32 * long, 0.03); mul(q, CLAV[0] * 4, T, 0, q, CLAV[0] * 4); setEuler(T, 0, 0, 0, 0.16 * long); mul(q, CLAV[1] * 4, T, 0, q, CLAV[1] * 4); }
  }

  /** The weapon and the hands at it: after the forward pass, in P and Q of the animator. */
  solve() {
    const w = ease(this.share); const { anim, what } = this; if (!(w > 0) || anim.cuts?.includes(this.side ? 'armR' : 'armL')) return;
    const { P, Q, skel } = anim; const k = skel.armScale; const load = ease(this.loading); const up = ease(this.up);
    const seated = this.seated; const qc = B.chest * 4;

    // ---- where the weapon is
    let aimed = up; let first = true;
    if (what.long && !seated) {
      const run = Math.max(ease((anim.speed - 2.1) / 1.4), 0.9 * anim.crouch);   // bent low, too, the muzzle is up: his knees are in the way
      this._local(CARRY, g); mul(Q, qc, CARRY.q, 0, W, 0); first = false;
      if (run > 0) { this._local(RUN, v); mix(g, v, run); mul(Q, qc, RUN.q, 0, ha, 0); nlerp(W, 0, ha, 0, run, W, 0); }
    } else aimed = 1;                                         // the arm hangs until it is raised: `w` has that already
    if (up > 0.002 || first) {
      dir[0] = this.d[0]; dir[1] = this.d[1] + 0.07 * this.kick; dir[2] = this.d[2]; const n = 1 / Math.sqrt(dir[0] * dir[0] + dir[1] * dir[1] + dir[2] * dir[2]); dir[0] *= n; dir[1] *= n; dir[2] *= n;
      along(dir, UP, ha);
      if (seated) this._window(v); else if (what.long) {
        const s = B.armR * 3; rotate(ha, 0, 0, what.butt[0], what.butt[1], u); rotate(Q, qc, -0.045 * k, 0.012, -0.055 * k, b);
        for (let j = 0; j < 3; j++) v[j] = P[s + j] + b[j] - u[j];
      } else {
        const l = B.armL * 3; const r = B.armR * 3; for (let j = 0; j < 3; j++) v[j] = (P[l + j] + P[r + j]) / 2 + dir[j] * 0.46 * k;
        v[0] += 0.025 * -dir[2]; v[2] += 0.025 * dir[0]; v[1] += 0.055 * k;
      }
      const back = 0.035 * this.kick; for (let j = 0; j < 3; j++) v[j] -= dir[j] * back;
      if (first) { g[0] = v[0]; g[1] = v[1]; g[2] = v[2]; W.set(ha); } else { mix(g, v, aimed); nlerp(W, 0, ha, 0, aimed, W, 0); }
    }
    if (load > 0) {
      const l = first ? load / (load + up * (1 - load)) : load; const { t } = this;
      const at = this.kind === 'magazine' && !what.long ? LOAD.pistol : this.kind === 'cylinder' ? LOAD.empty : LOAD[this.kind];
      this._local(at, v); mul(Q, qc, at.q, 0, ha, 0);
      if (this.kind === 'cylinder') { const m = ease((t - 0.32) / 0.16); this._local(LOAD.cylinder, u); mix(v, u, m); mul(Q, qc, LOAD.cylinder.q, 0, hb, 0); nlerp(ha, 0, hb, 0, m, ha, 0); }
      mix(g, v, l); nlerp(W, 0, ha, 0, l, W, 0);
    }

    // ---- the hand at the grip
    const s = this.side ? 1 : -1;
    mul(W, 0, BACK[what.long ? 'long' : 'short'], 0, hq, 0);
    if (seated && load < 0.5 && this.pane > 0 && !this.across) { pole[0] = s * 0.2; pole[1] = 0.8; pole[2] = 0.6 - 0.9 * this.tight; } else if (seated && load < 0.5) { pole[0] = s * 0.35; pole[1] = -1; pole[2] = 0.35; } else if (what.long) { pole[0] = 0.75; pole[1] = -0.75 + 0.1 * up; pole[2] = 0.35; } else { pole[0] = 0.75; pole[1] = -1; pole[2] = 0.15; }
    this._reach(this.side, g, 0.95, w, k);
    // ---- the other one
    if (seated && load < 0.02) return;
    if (anim.cuts && (anim.cuts.includes('armL') || anim.cuts.includes('foreL'))) return;
    this._left(palmAt, load, k);
    pole[0] = -0.45; pole[1] = -1; pole[2] = 0.15;
    this._reach(0, palmAt, this.fist, seated ? w * load : w, k);
  }

  /** Place of a pose, given in the frame of the chest. */
  _local(o, out) {
    const { P, Q, skel } = this.anim; const k = skel.armScale; const c = B.chest * 3;
    rotate(Q, B.chest * 4, o.at[0] * k, o.at[1] * k, o.at[2] * k, out); out[0] += P[c]; out[1] += P[c + 1]; out[2] += P[c + 2];
  }

  /**
   * Grip of a weapon held out of the window: as far beyond the pane as the arm goes and high enough for the arm to clear the door, the rest of its reach the way he fires, but no further
   * than the pillars let the arm go through: it crosses the pane between `front` and `rear`.
   */
  _window(out) {
    const { P, skel } = this.anim; const k = skel.armScale; const o = ARM[this.side] * 3; const s = this.side ? 1 : -1; const reach = 0.53 * k; this.tight = 0;
    if (!(this.pane > 0) || this.across) { for (let j = 0; j < 3; j++) out[j] = P[o + j] + dir[j] * reach * 0.95; return; }
    const to = Math.max(0.03, s * (s * this.pane - P[o])); let x = clamp(to + 0.2, 0, reach * 0.94); const over = clamp(to / (x || 1), 0.4, 1);
    const y = Math.max(0.02 + dir[1] * 0.2, Math.min(0.26 * k, (this.sill + 0.06 - P[o + 1]) / over)); const rest = Math.sqrt(Math.max(0, reach * reach - x * x - y * y)) * 0.96;
    let z = rest * clamp(dir[2] * 1.3, -0.7, 1);
    // Along the arm `z` grows as `x` does: at the pane it has come `to / x` of its way.
    const back = this.rear - POST - P[o + 2]; const fore = this.front + POST - P[o + 2]; const at = (z * to) / x;
    this.tight = clamp(1 + (at - back) / 0.16, 0, 1);         // the nearer the rear pillar, the less the elbow goes back
    if (at > back || at < fore) { const m = clamp(at, fore, back); const most = Math.sqrt(Math.max(0, reach * reach - y * y)) * 0.96 / Math.sqrt(to * to + m * m); const n = Math.min(x / to, most); x = to * n; z = m * n; }
    out[0] = P[o] + s * x; out[1] = P[o + 1] + y; out[2] = P[o + 2] + z;
  }

  /** Place (of the palm, into `out`) and turn (into `hq`) of the left hand. */
  _left(out, load, k) {
    this._spot(FORE, 0, out, hq, k); this.fist = this.what.long ? 0.5 : 0.85;
    if (load <= 0) return;
    const list = LOADING[this.kind]; const { t } = this; let i = 0; while (i < list.length - 2 && t >= list[i + 1][0]) i++;
    const from = list[i]; const to = list[i + 1]; const m = ease((t - from[0]) / (to[0] - from[0]));
    this._spot(from[1], from[2], a, ha, k); this._spot(to[1], to[2], b, hb, k); mix(a, b, m); nlerp(ha, 0, hb, 0, m, ha, 0);
    if (from[1] !== to[1]) a[1] -= 0.05 * Math.sin(Math.PI * m) * k;     // in a bow, round the weapon and the elbow
    mix(out, a, load); nlerp(hq, 0, ha, 0, load, hq, 0); this.fist += (0.85 - this.fist) * load;
  }

  _spot(place, below, out, quat, k) {
    const { what } = this; const { P, Q } = this.anim;
    if (place === POUCH) { rotate(Q, 0, BELT[0] * k, BELT[1] * k, BELT[2] * k, out); out[0] += P[0]; out[1] += P[1]; out[2] += P[2]; mul(Q, 0, AT_BELT, 0, quat, 0); return; }
    const p = place === FORE ? what.fore : what.well;
    if (place === TOP) rotate(W, 0, -0.012, 0.115, what.long ? -0.02 : 0.0, out); else rotate(W, 0, p[0], p[1] - below, p[2], out);
    out[0] += g[0]; out[1] += g[1]; out[2] += g[2];
    mul(W, 0, place === WELL ? AT_WELL : place === TOP ? FROM_ABOVE : what.long ? UNDER : ROUND, 0, quat, 0);
  }

  /** Arm `side` with its palm at `at` and its hand turned as `hq`, the elbow towards `pole` (frame of the chest), by the share `w` of what it did before. */
  _reach(side, at, fist, w, k) {
    const { anim } = this; const { P, Q, skel } = anim; const o = ARM[side]; const f = FOREARM[side]; const h = HAND[side]; const n = FING[side]; const s = side ? 1 : -1;
    rotate(hq, 0, 0, PALM * k, 0, v); v[0] += at[0]; v[1] += at[1]; v[2] += at[2]; rotate(Q, B.chest * 4, pole[0], pole[1], pole[2], pole);
    S[0] = P[o * 3]; S[1] = P[o * 3 + 1]; S[2] = P[o * 3 + 2]; twoBone(S, v, -skel.offset[f * 3 + 1], -skel.offset[h * 3 + 1], pole, 1, T, 0, 4);
    nlerp(Q, o * 4, T, 0, w, Q, o * 4); anim._place(f, o); nlerp(Q, f * 4, T, 4, w, Q, f * 4); anim._place(h, f);
    nlerp(Q, h * 4, hq, 0, w, Q, h * 4); anim._place(n, h); setAxis(T, 8, 2, -s * fist * 1.5); mul(Q, h * 4, T, 8, T, 8); nlerp(Q, n * 4, T, 8, w, Q, n * 4);
    anim.q[n * 4 + 2] += (Math.sin(-s * fist * 0.75) - anim.q[n * 4 + 2]) * w; anim.q[n * 4 + 3] += (Math.cos(fist * 0.75) - anim.q[n * 4 + 3]) * w;   // the outer joints and the thumb go by it
  }
}
