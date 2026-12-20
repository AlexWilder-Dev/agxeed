import { smooth, lerp } from './core/util.js';

/*
 * Scroll choreography. `s` is a continuous sheet index: s = i at the moment sheet i pins,
 * i + 0.8 when it un-pins, i + 1 when the next one pins. Every value below is a keyframe
 * track [s, value]; values are eased between keys, then damped per frame by the caller.
 */
const T = {
  //        hero ───────────────┐ rethink ─────┐ anatomy ──────────┐ perception ───────────────────┐ mission ─────────────┐ soil ────────────────┐ shift ────────────────┐ fleet ───────────┐ sign-off
  az:   [[0, 32], [0.7, 46], [1, 90], [1.8, 90], [2, 36], [2.8, 54], [3, 200], [3.4, 212], [3.8, 236], [4, 90], [4.8, 90], [5, 90], [5.8, 90], [6, -34], [6.8, -58], [7, -62], [7.8, -66], [8, -145], [9, -165]],
  el:   [[0, 16], [0.7, 20], [1, 2.5], [1.8, 2.5], [2, 24], [2.8, 30], [3, 12], [3.4, 19], [3.8, 46], [4, 89.5], [4.8, 89.5], [5, 0.4], [5.8, 0.4], [6, 11], [6.8, 14], [7, 24], [7.8, 26], [8, 15], [9, 19]],
  r:    [[0, 15.5], [0.7, 15], [1, 15.5], [1.8, 14.8], [2, 20.5], [2.8, 22], [3, 21], [3.4, 22], [3.8, 34], [4, 1180], [4.8, 1150], [5, 17], [5.8, 16.6], [6, 14.5], [6.8, 14], [7, 22], [7.8, 22], [8, 15.5], [9, 15.5]],
  tx:   [[0, 0.1], [1, 0], [1.8, -0.2], [2, 0.3], [2.8, 0.3], [3, 2.6], [3.4, 5], [3.8, 5], [4, 0], [4.8, 0], [5, 2.1], [5.8, 2.1], [6, 0.3], [6.8, 0.3], [7, 0], [8, -0.3], [9, -0.3]],
  ty:   [[0, 1.05], [1, 1.6], [1.8, 1.7], [2, 1.7], [2.8, 1.7], [3, 0.8], [3.4, 0.5], [3.8, 0], [4, 0], [4.8, 0], [5, -0.55], [5.8, -0.55], [6, 1.1], [6.8, 1.1], [7, 1], [8, 1.1], [9, 1.1]],
  fov:  [[0, 28], [2.8, 28], [3, 34], [3.8, 34], [4, 28], [9, 28]],
  sx:   [[0, 0.21], [0.7, 0.21], [1, 0.17], [1.8, 0.17], [2, 0.2], [2.8, 0.2], [3, 0.12], [3.8, 0.16], [4, 0.17], [4.8, 0.17], [5, 0.225], [5.8, 0.225], [6, -0.17], [6.8, -0.17], [7, 0], [7.8, 0], [8, 0.18], [9, 0.18]],
  sy:   [[0, 0.03], [1, 0], [2, -0.03], [2.8, -0.03], [3, 0], [5.8, 0], [6, 0.12], [6.8, 0.12], [7, 0], [9, 0]],

  explode:  [[0, 0], [2.04, 0], [2.32, 1], [2.72, 1], [2.95, 0]],
  cab:      [[0, 0], [1.03, 0], [1.24, 1.12], [1.5, 1.12], [1.7, 0]],
  cabNote:  [[0, 0], [1.2, 0], [1.32, 1], [1.62, 1], [1.74, 0]],
  lidar:    [[0, 0], [2.86, 0], [3.06, 1], [3.9, 1], [4.06, 0]],
  reveal:   [[0, 0], [2.9, 0], [3.2, 1]],
  cams:     [[0, 0], [3.02, 0], [3.2, 1], [3.86, 1], [3.98, 0]],
  zones:    [[0, 0], [3.26, 0], [3.5, 1], [3.9, 1], [4.0, 0]],
  detect:   [[0, 0], [3.5, 0], [3.64, 1], [3.9, 1], [3.98, 0]],
  mission:  [[0, 0], [3.86, 0], [4.02, 1], [4.86, 1], [4.96, 0]],
  boundary: [[0, 0], [3.95, 0], [4.12, 1]],
  botMix:   [[0, 0], [3.9, 0], [4.0, 1], [4.86, 1], [4.94, 0]],
  soil:     [[0, 0], [4.88, 0], [5.0, 1], [5.86, 1], [5.98, 0]],
  soilDraw: [[0, 0], [4.96, 0], [5.36, 1]],
  stipple:  [[0, 0], [5.2, 0], [5.55, 1]],
  night:    [[0, 0], [5.9, 0], [6.05, 1], [6.85, 1], [7.0, 0]],
  dark:     [[0, 0], [5.9, 0], [6.05, 1], [6.85, 1], [7.0, 0], [7.86, 0], [8.0, 1]],
  drive:    [[0, 0], [5.92, 0], [6.06, 1], [6.88, 1], [6.98, 0]],
  bot:      [[0, 1], [6.9, 1], [7.04, 0], [7.86, 0], [8.0, 1]],
  grid:     [[0, 1], [2.86, 1], [3.06, 0.35], [3.86, 0.35], [4.0, 1], [4.86, 1], [4.97, 0], [5.86, 0], [6.0, 1], [6.9, 1], [7.05, 0], [7.86, 0], [8, 0.6]],
  rows:     [[0, 1], [3.86, 1], [4.0, 0], [4.86, 0], [5.0, 1]],
  shadow:   [[0, 1], [2.04, 1], [2.3, 0.35], [2.72, 0.35], [2.95, 1], [3.86, 1], [4.0, 0], [4.86, 0], [5.0, 0], [5.86, 0], [6.0, 1]],
  heroUi:   [[0, 1], [0.5, 1], [0.78, 0]],
  balloons: [[0, 0], [2.18, 0], [2.32, 1], [2.72, 1], [2.86, 0]],
};

const LOG = new Set(['r']);

function sample(track, s, log) {
  if (s <= track[0][0]) return track[0][1];
  for (let i = 0; i < track.length - 1; i++) {
    const [s0, v0] = track[i], [s1, v1] = track[i + 1];
    if (s <= s1) {
      const t = smooth((s - s0) / (s1 - s0 || 1));
      return log ? Math.exp(lerp(Math.log(v0), Math.log(v1), t)) : lerp(v0, v1, t);
    }
  }
  return track[track.length - 1][1];
}

export class Director {
  constructor() {
    this.target = {};
    this.value = {};
    for (const k of Object.keys(T)) this.value[k] = this.target[k] = sample(T[k], 0, LOG.has(k));
  }
  update(s, dt, narrow) {
    for (const k of Object.keys(T)) {
      let v = sample(T[k], s, LOG.has(k));
      if (narrow) {
        const plan = s > 3.85 && s < 4.9;
        if (k === 'sx') v = 0;
        if (k === 'sy') v = plan ? 0.3 : s < 0.9 ? 0.26 : 0.2;
        if (k === 'r') v *= plan ? 2.4 : 1.75;
      }
      this.target[k] = v;
      // damping: camera a little looser than scene state
      const lambda = k === 'r' ? 4.2 : ['az', 'el', 'tx', 'ty', 'tz', 'sx', 'sy', 'fov'].includes(k) ? 3.6 : 6;
      const cur = this.value[k];
      if (LOG.has(k)) this.value[k] = Math.exp(lerp(Math.log(cur), Math.log(v), 1 - Math.exp(-lambda * dt)));
      else this.value[k] = lerp(cur, v, 1 - Math.exp(-lambda * dt));
    }
    return this.value;
  }
  /** true once every value has caught up with its target (nothing left to animate) */
  settled(eps = 0.003) {
    for (const k in this.target) if (Math.abs(this.value[k] - this.target[k]) > eps * (1 + Math.abs(this.target[k]))) return false;
    return true;
  }
  snap(s) {
    for (const k of Object.keys(T)) this.value[k] = sample(T[k], s, LOG.has(k));
  }
}
