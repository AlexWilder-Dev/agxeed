import * as THREE from 'three';
import { lidarMaterial, lineMaterial, fanMaterial } from './materials.js';
import { lineGeometry, polylineSegs } from './draft.js';
import { rng } from '../core/util.js';

const TAU = Math.PI * 2;

/* Analytic scene the virtual lidar scans: a person in the path, trees, a hedge, a parked trailer. */
function sceneObjects() {
  const prims = [];
  const person = { x: 8.4, z: -2.1 };
  prims.push({ t: 'cyl', x: person.x, z: person.z, r: 0.21, y0: 0, y1: 1.47, kind: 2 });
  prims.push({ t: 'sph', x: person.x, y: 1.62, z: person.z, r: 0.12, kind: 2 });
  prims.push({ t: 'cyl', x: person.x + 0.05, z: person.z + 0.3, r: 0.06, y0: 0.85, y1: 1.4, kind: 2 }); // arm
  const tree = (x, z, s = 1) => {
    prims.push({ t: 'cyl', x, z, r: 0.22 * s, y0: 0, y1: 2.4 * s, kind: 1 });
    prims.push({ t: 'sph', x, y: 3.6 * s, z, r: 1.75 * s, kind: 1, fuzz: 0.35 });
  };
  tree(13.5, 7.2, 1.05);
  for (let i = 0; i < 9; i++) tree(-14 + i * 6.5, -15.5 - (i % 2) * 0.8, 0.8 + (i % 3) * 0.12);
  prims.push({ t: 'box', min: [27, 0, -26], max: [28.4, 1.75, 26], kind: 1, fuzz: 0.12 });
  prims.push({ t: 'box', min: [-14.5, 0, 7.5], max: [-9.5, 1.55, 9.7], kind: 1 });
  prims.push({ t: 'box', min: [-14.5, 1.55, 7.5], max: [-14.3, 2.4, 9.7], kind: 1 });
  for (let i = 0; i < 8; i++) prims.push({ t: 'cyl', x: 6 + i * 3, z: 16, r: 0.06, y0: 0, y1: 1.2, kind: 1 });
  return { prims, person };
}

function hitPrim(p, o, d) {
  if (p.t === 'cyl') {
    const ox = o.x - p.x, oz = o.z - p.z;
    const a = d.x * d.x + d.z * d.z;
    const b = 2 * (ox * d.x + oz * d.z);
    const c = ox * ox + oz * oz - p.r * p.r;
    const disc = b * b - 4 * a * c;
    if (disc < 0 || a < 1e-9) return Infinity;
    const t = (-b - Math.sqrt(disc)) / (2 * a);
    if (t <= 0) return Infinity;
    const y = o.y + d.y * t;
    return y >= p.y0 && y <= p.y1 ? t : Infinity;
  }
  if (p.t === 'sph') {
    const ox = o.x - p.x, oy = o.y - p.y, oz = o.z - p.z;
    const b = ox * d.x + oy * d.y + oz * d.z;
    const c = ox * ox + oy * oy + oz * oz - p.r * p.r;
    const disc = b * b - c;
    if (disc < 0) return Infinity;
    const t = -b - Math.sqrt(disc);
    return t > 0 ? t : Infinity;
  }
  // slab test
  let t0 = 0, t1 = Infinity;
  for (const k of ['x', 'y', 'z']) {
    const i = k === 'x' ? 0 : k === 'y' ? 1 : 2;
    if (Math.abs(d[k]) < 1e-9) { if (o[k] < p.min[i] || o[k] > p.max[i]) return Infinity; continue; }
    let ta = (p.min[i] - o[k]) / d[k], tb = (p.max[i] - o[k]) / d[k];
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
    if (t0 > t1) return Infinity;
  }
  return t0 > 0 ? t0 : Infinity;
}

const cropRow = (z) => 0.07 * Math.pow(Math.max(0, Math.sin((z * TAU) / 0.75)), 6);

/** Rounded-rectangle loop on the ground around the machine */
function zoneLoop(front, rear, side, r, y = 0.02) {
  const pts = [];
  const corners = [[front - r, side - r, 0], [-rear + r, side - r, Math.PI / 2], [-rear + r, -side + r, Math.PI], [front - r, -side + r, Math.PI * 1.5]];
  for (const [cx, cz, a0] of corners) for (let k = 0; k <= 8; k++) {
    const a = a0 + (k / 8) * (Math.PI / 2);
    pts.push([cx + Math.cos(a) * r, y, cz + Math.sin(a) * r]);
  }
  return pts;
}

export class Lidar {
  constructor({ sensor = [0.2, 2.55, 0], channels = 40, steps = 1200, sync = true } = {}) {
    this.group = new THREE.Group();
    this.sensor = new THREE.Vector3(...sensor);
    const { prims, person } = sceneObjects();
    this.person = new THREE.Vector3(person.x, 0, person.z);
    const rand = rng(11);
    const O = this.sensor;
    const elev = [];
    for (let k = 0; k < channels; k++) {
      const f = k / (channels - 1);
      elev.push(-(2.6 + 38 * Math.pow(f, 1.75)) * (Math.PI / 180));
    }
    elev.push(-1.2 * (Math.PI / 180), 0.6 * (Math.PI / 180), 2.5 * (Math.PI / 180));
    this.channels = elev.length;
    this.steps = steps;
    this.hits = new Float32Array(this.channels * steps * 3).fill(NaN);
    this._scan = { pos: [], az: [], kind: [], dist: [], rnd: [], elev, prims, rand, O };
    this._gen = this._cast();
    this.ready = false;
    this.pointMat = lidarMaterial();
    if (sync) this.complete();

    // live laser fan: one line per channel at the current azimuth
    const fanGeo = new THREE.BufferGeometry();
    fanGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.channels * 6), 3));
    const fade = new Float32Array(this.channels * 2);
    for (let c = 0; c < this.channels; c++) { fade[c * 2] = 0.9; fade[c * 2 + 1] = 0.05; }
    fanGeo.setAttribute('aFade', new THREE.BufferAttribute(fade, 1));
    this.fanMat = fanMaterial();
    this.fanMat.uniforms.uColor.value.set('#2f9a3c');
    this.fan = new THREE.LineSegments(fanGeo, this.fanMat);
    this.fan.frustumCulled = false;
    this.fan.renderOrder = 6;
    this.group.add(this.fan);

    // safety envelope: stop / slow / monitor (illustrative geometry)
    this.zoneMat = lineMaterial({ pattern: 1, dashScale: 2.2, depthTest: false });
    this.zoneMat.uniforms.uTipAmt.value = 0;
    const zones = [
      { pts: zoneLoop(3.4, 3.6, 2.15, 0.6), tint: 3 },
      { pts: zoneLoop(7.6, 4.8, 3.2, 1.2), tint: 2 },
      { pts: zoneLoop(13.5, 7, 5.4, 2.2), tint: 1 },
    ];
    const segs = [], order = [], tints = [];
    zones.forEach((z, i) => {
      const pl = polylineSegs(z.pts, true);
      segs.push(...pl.segs);
      pl.order.forEach((o) => order.push(i * 0.18 + o * 0.6));
      for (let k = 0; k < pl.segs.length / 6; k++) tints.push(z.tint);
    });
    this.zones = new THREE.LineSegments(lineGeometry(segs, { order, tint: tints, dist: 'continuous' }), this.zoneMat);
    this.zones.renderOrder = 6;
    this.zones.frustumCulled = false;
    this.group.add(this.zones);
    this.zoneAnchors = {
      stop: new THREE.Vector3(3.4, 0, -1.2),
      slow: new THREE.Vector3(7.6, 0, 1.4),
      monitor: new THREE.Vector3(13.5, 0, 3.2),
    };

    // detection: corner brackets around the person + range line
    this.detMat = lineMaterial({ depthTest: false });
    this.detMat.uniforms.uTipAmt.value = 0;
    const b = { x0: person.x - 0.42, x1: person.x + 0.42, z0: person.z - 0.42, z1: person.z + 0.42, y0: 0, y1: 1.85 };
    const dsegs = [];
    const L = 0.22;
    for (const x of [b.x0, b.x1]) for (const z of [b.z0, b.z1]) for (const y of [b.y0, b.y1]) {
      const sx = x === b.x0 ? 1 : -1, sz = z === b.z0 ? 1 : -1, sy = y === b.y0 ? 1 : -1;
      dsegs.push(x, y, z, x + sx * L, y, z, x, y, z, x, y, z + sz * L, x, y, z, x, y + sy * L, z);
    }
    const rangeSegs = [2.3, 0.02, -2.1 * 0.25, person.x - 0.5, 0.02, person.z];
    const dOrder = [];
    for (let i = 0; i < dsegs.length / 6; i++) dOrder.push(i / 24 * 0.6, i / 24 * 0.6 + 0.05);
    dOrder.push(0.6, 1);
    this.detect = new THREE.LineSegments(
      lineGeometry([...dsegs, ...rangeSegs], { order: dOrder, tint: [...new Array(dsegs.length / 6).fill(2), 2], dist: 'continuous' }),
      this.detMat,
    );
    this.detect.renderOrder = 7;
    this.group.add(this.detect);

    // camera frustums, front + rear
    this.camMat = lineMaterial({ depthTest: true, opacity: 0.6 });
    this.camMat.uniforms.uTipAmt.value = 0;
    const fr = [];
    const frustum = (o, dir, len, hw, hh) => {
      const c = [o[0] + dir * len, o[1] - len * 0.22, o[2]];
      const corners = [[c[0], c[1] - hh, c[2] - hw], [c[0], c[1] - hh, c[2] + hw], [c[0], c[1] + hh, c[2] + hw], [c[0], c[1] + hh, c[2] - hw]];
      for (const q of corners) fr.push(...o, ...q);
      for (let i = 0; i < 4; i++) fr.push(...corners[i], ...corners[(i + 1) % 4]);
    };
    frustum([1.6, 2.21, 0], 1, 6.5, 4.2, 2.1);
    frustum([-1.68, 2.21, 0], -1, 5.0, 3.2, 1.6);
    this.cams = new THREE.LineSegments(lineGeometry(fr, { tint: 1, dist: 'continuous' }), this.camMat);
    this.cams.renderOrder = 6;
    this.group.add(this.cams);

    this.sweep = 0;
    this.set({ opacity: 0, zones: 0, detect: 0, cams: 0 });
  }

  /** the scan itself: ray-cast every channel at every azimuth step, yielding in slices so it never blocks */
  *_cast() {
    const { pos, az, kind, dist, rnd, elev, prims, rand, O } = this._scan;
    const steps = this.steps;
    const d = new THREE.Vector3();
    const botMin = [-2.9, 0, -1.5], botMax = [2.35, 2.7, 1.5];
    for (let s = 0; s < steps; s++) {
      const a = (s / steps) * TAU;
      for (let c = 0; c < this.channels; c++) {
        const e = elev[c];
        d.set(Math.cos(e) * Math.cos(a), Math.sin(e), Math.cos(e) * Math.sin(a));
        let t = d.y < 0 ? -O.y / d.y : Infinity;
        let k = 0;
        let fuzz = 0;
        for (const p of prims) {
          const tp = hitPrim(p, O, d);
          if (tp < t) { t = tp; k = p.kind; fuzz = p.fuzz || 0; }
        }
        if (t > 46) continue;
        const x = O.x + d.x * t, y = O.y + d.y * t, z = O.z + d.z * t;
        // the machine's own body blocks these
        if (x > botMin[0] && x < botMax[0] && z > botMin[2] && z < botMax[2] && y < botMax[1]) continue;
        const j = (rand() - 0.5) * fuzz;
        const px = x + j, py = (k === 0 ? cropRow(z) : y + (rand() - 0.5) * fuzz), pz = z + (rand() - 0.5) * fuzz;
        pos.push(px, py, pz);
        az.push(a);
        kind.push(k);
        dist.push(Math.hypot(x - O.x, z - O.z));
        rnd.push(rand());
        const hi = (c * steps + s) * 3;
        this.hits[hi] = px; this.hits[hi + 1] = py; this.hits[hi + 2] = pz;
      }
      if (s % 150 === 149) yield;
    }
  }
  _finishPoints() {
    const { pos, az, kind, dist, rnd } = this._scan;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('aAz', new THREE.Float32BufferAttribute(az, 1));
    geo.setAttribute('aKind', new THREE.Float32BufferAttribute(kind, 1));
    geo.setAttribute('aDist', new THREE.Float32BufferAttribute(dist, 1));
    geo.setAttribute('aRand', new THREE.Float32BufferAttribute(rnd, 1));
    this.points = new THREE.Points(geo, this.pointMat);
    this.points.renderOrder = 5;
    this.points.frustumCulled = false;
    this.group.add(this.points);
    this.count = pos.length / 3;
    this._scan = null;
    this.ready = true;
  }
  /** finish the scan now (used when someone scrolls straight to the section) */
  complete() {
    if (this.ready) return this;
    for (const _ of this._gen);
    this._finishPoints();
    return this;
  }
  /** finish the scan in slices, yielding to the page between them */
  async completeAsync(yieldFn) {
    if (this.ready) return this;
    for (const _ of this._gen) {
      await yieldFn();
      if (this.ready) return this;
    }
    if (!this.ready) this._finishPoints();
    return this;
  }

  set({ opacity, zones, detect, cams, reveal }) {
    if (opacity !== undefined) {
      this.pointMat.uniforms.uOpacity.value = opacity;
      this.fanMat.uniforms.uOpacity.value = opacity * 0.5;
      this.group.visible = opacity > 0.002 || (zones ?? 0) > 0.002;
    }
    if (reveal !== undefined) this.pointMat.uniforms.uReveal.value = reveal;
    if (zones !== undefined) { this.zoneMat.uniforms.uProgress.value = zones * 1.02; this.zoneMat.uniforms.uOpacity.value = Math.min(1, zones * 3) * 0.9; }
    if (detect !== undefined) {
      this.detMat.uniforms.uProgress.value = detect * 1.05;
      this.detMat.uniforms.uOpacity.value = Math.min(1, detect * 4);
      this.pointMat.uniforms.uDetect.value = detect;
    }
    if (cams !== undefined) { this.camMat.uniforms.uProgress.value = cams * 1.05; this.camMat.uniforms.uOpacity.value = cams * 0.5; }
  }

  update(dt, dpr) {
    if (!this.ready) return;
    this.sweep = (this.sweep + dt * 2.2) % TAU;
    this.pointMat.uniforms.uSweep.value = this.sweep;
    this.pointMat.uniforms.uSize.value = dpr;
    const s = Math.floor((this.sweep / TAU) * this.steps) % this.steps;
    const a = this.fan.geometry.attributes.position.array;
    for (let c = 0; c < this.channels; c++) {
      const hi = (c * this.steps + s) * 3;
      const ok = !Number.isNaN(this.hits[hi]);
      a[c * 6] = this.sensor.x; a[c * 6 + 1] = this.sensor.y; a[c * 6 + 2] = this.sensor.z;
      a[c * 6 + 3] = ok ? this.hits[hi] : this.sensor.x; a[c * 6 + 4] = ok ? this.hits[hi + 1] : this.sensor.y; a[c * 6 + 5] = ok ? this.hits[hi + 2] : this.sensor.z;
    }
    this.fan.geometry.attributes.position.needsUpdate = true;
  }
}
