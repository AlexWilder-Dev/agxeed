import * as THREE from 'three';
import { contours } from 'd3-contour';
import { lineMaterial, stippleMaterial, earthMaterial, col, C } from './materials.js';
import { lineGeometry } from './draft.js';
import { rng } from '../core/util.js';

/**
 * Vertical stress under a uniform strip load (Boussinesq, plane strain).
 * q: contact pressure, b: contact length, x: offset from centre, z: depth (>0)
 */
export function stripStress(q, b, x, z) {
  z = Math.max(z, 1e-4);
  const beta = Math.atan((x - b / 2) / z);
  const alpha = Math.atan((x + b / 2) / z) - beta;
  return (q / Math.PI) * (alpha + Math.sin(alpha) * Math.cos(alpha + 2 * beta));
}

export const SOIL = {
  tyre: { b: 0.55, q: 160 },
  track: { b: 2.4, q: (160 * 0.55) / 2.4 },
  levels: [120, 80, 50, 30],
};

function isobars(cx, b, q, levels) {
  const dx = 0.04, half = 3.0, depth = 3.2;
  const nx = Math.round((2 * half) / dx), ny = Math.round((2 * depth) / dx);
  const v = new Float64Array(nx * ny);
  for (let j = 0; j < ny; j++) {
    const y = -depth + (j + 0.5) * dx;
    for (let i = 0; i < nx; i++) {
      const x = -half + (i + 0.5) * dx;
      v[i + j * nx] = stripStress(q, b, x, Math.abs(y));
    }
  }
  const out = [];
  const polys = contours().size([nx, ny]).thresholds(levels.filter((l) => l < q * 0.995))(v);
  for (const mp of polys) {
    const rings = [];
    for (const poly of mp.coordinates) for (const ring of poly) {
      const pts = ring.map(([gx, gy]) => [cx - half + gx * dx, -depth + gy * dx]);
      rings.push(pts);
    }
    out.push({ level: mp.value, rings });
  }
  return out;
}

export class Soil {
  constructor({ tyreX = 4.3, trackX = 0 } = {}) {
    this.group = new THREE.Group();
    this.tyreX = tyreX;
    {
      const ex0 = Math.min(tyreX, trackX) - 3.0, ex1 = Math.max(tyreX, trackX) + 2.6;
      this.earthMat = earthMaterial();
      this.earthMat.uniforms.uX0.value = ex0;
      this.earthMat.uniforms.uX1.value = ex1;
      const earth = new THREE.Mesh(new THREE.PlaneGeometry(ex1 - ex0, 2.8).translate((ex0 + ex1) / 2, -1.4, -0.02), this.earthMat);
      earth.renderOrder = 5;
      earth.frustumCulled = false;
      this.group.add(earth);
    }
    this.trackX = trackX;
    const Z = 0;

    /* isobars */
    const segs = [], order = [], tint = [];
    this.labels = [];
    const addBars = (cx, { b, q }, key) => {
      const sets = isobars(cx, b, q, SOIL.levels);
      sets.forEach((set) => {
        const li = SOIL.levels.indexOf(set.level);
        const tn = set.level >= 80 ? 3 : set.level >= 50 ? 2 : 0;
        let deepest = null;
        for (const ring of set.rings) {
          for (let k = 0; k < ring.length - 1; k++) {
            const [ax, ay] = ring[k], [bx, by] = ring[k + 1];
            if (ay > 0.001 || by > 0.001) continue;
            segs.push(ax, ay, Z, bx, by, Z);
            const ang = (p) => Math.atan2(-p[1], p[0] - cx) / Math.PI;
            order.push(li * 0.1 + (1 - ang(ring[k])) * 0.5, li * 0.1 + (1 - ang(ring[k + 1])) * 0.5);
            tint.push(tn);
            if (!deepest || ay < deepest[1]) deepest = [ax, ay];
          }
        }
        if (deepest) this.labels.push({ key, level: set.level, pos: new THREE.Vector3(cx, deepest[1], Z), tint: tn });
      });
    };
    addBars(tyreX, SOIL.tyre, 'tyre');
    addBars(trackX, SOIL.track, 'track');
    this.barMat = lineMaterial({ depthTest: false });
    this.barMat.uniforms.uTipAmt.value = 0.8;
    this.bars = new THREE.LineSegments(lineGeometry(segs, { order, tint }), this.barMat);
    this.bars.renderOrder = 8;
    this.bars.frustumCulled = false;
    this.group.add(this.bars);

    /* ground line, earth symbol, layer boundaries, 50 kPa @ 50 cm guideline, depth ruler */
    const g = [], gt = [];
    const x0 = Math.min(tyreX, trackX) - 3.0, x1 = Math.max(tyreX, trackX) + 2.6;
    g.push(x0, 0, Z, x1, 0, Z); gt.push(0);
    this.groundMat = lineMaterial({ depthTest: false, opacity: 0.8 });
    this.groundMat.uniforms.uTipAmt.value = 0;
    const gOrder = [];
    for (let i = 0; i < gt.length; i++) gOrder.push(i / gt.length, i / gt.length + 0.02);
    this.ground = new THREE.LineSegments(lineGeometry(g, { order: gOrder, tint: gt }), this.groundMat);
    this.ground.renderOrder = 7;
    this.group.add(this.ground);

    this.layerMat = lineMaterial({ depthTest: false, pattern: 1, dashScale: 6, opacity: 0.5 });
    this.layerMat.uniforms.uTipAmt.value = 0;
    this.layers = new THREE.LineSegments(lineGeometry([x0, -0.3, Z, x1, -0.3, Z], { dist: 'continuous' }), this.layerMat);
    this.layers.renderOrder = 7;
    this.group.add(this.layers);

    this.guideMat = lineMaterial({ depthTest: false, pattern: 3, dashScale: 9 });
    this.guideMat.uniforms.uTipAmt.value = 0;
    this.guide = new THREE.LineSegments(lineGeometry([x0, -0.5, Z, x1, -0.5, Z], { tint: 2, dist: 'continuous' }), this.guideMat);
    this.guide.renderOrder = 7;
    this.group.add(this.guide);

    const r = [], rx = x0 + 0.35;
    r.push(rx, 0, Z, rx, -2.2, Z);
    for (let k = 0; k <= 22; k++) { const y = -k * 0.1; r.push(rx, y, Z, rx + (k % 10 === 0 ? 0.22 : k % 5 === 0 ? 0.14 : 0.07), y, Z); }
    this.rulerMat = lineMaterial({ depthTest: false, opacity: 0.6 });
    this.rulerMat.uniforms.uTipAmt.value = 0;
    this.ruler = new THREE.LineSegments(lineGeometry(r), this.rulerMat);
    this.ruler.renderOrder = 7;
    this.group.add(this.ruler);
    this.rulerX = rx;

    /* phantom tyre of a conventional tractor, flattened to its 0.55 m contact patch */
    const t = [];
    const R = 0.85, cy = R, flat = 0.045;
    const a0 = Math.asin((flat - cy) / R);
    const pts = [];
    const start = -Math.PI - a0, end = a0;
    for (let k = 0; k <= 96; k++) {
      const a = start + ((end - start) * k) / 96;
      pts.push([tyreX + Math.cos(a) * R, cy + Math.sin(a) * R]);
    }
    for (let k = 0; k < pts.length - 1; k++) t.push(pts[k][0], pts[k][1], Z, pts[k + 1][0], pts[k + 1][1], Z);
    t.push(pts[pts.length - 1][0], flat, Z, pts[0][0], flat, Z);
    for (const rr of [0.56, 0.5, 0.16]) for (let k = 0; k < 64; k++) {
      const a = (k / 64) * Math.PI * 2, b2 = ((k + 1) / 64) * Math.PI * 2;
      t.push(tyreX + Math.cos(a) * rr, cy + Math.sin(a) * rr, Z, tyreX + Math.cos(b2) * rr, cy + Math.sin(b2) * rr, Z);
    }
    for (let k = 0; k < 28; k++) {
      const a = (k / 28) * Math.PI * 2;
      if (cy + Math.sin(a) * R < flat + 0.05) continue;
      t.push(tyreX + Math.cos(a) * R, cy + Math.sin(a) * R, Z, tyreX + Math.cos(a + 0.06) * (R - 0.08), cy + Math.sin(a + 0.06) * (R - 0.08), Z);
    }
    // load arrows: same load on both
    const arrow = (x, yTop, yTip) => {
      t.push(x, yTop, Z, x, yTip, Z, x, yTip, Z, x - 0.09, yTip + 0.16, Z, x, yTip, Z, x + 0.09, yTip + 0.16, Z);
    };
    this.tyreMat = lineMaterial({ depthTest: false, pattern: 2, dashScale: 2.6 });
    this.tyreMat.uniforms.uTipAmt.value = 0;
    this.tyre = new THREE.LineSegments(lineGeometry(t, { dist: 'continuous' }), this.tyreMat);
    this.tyre.renderOrder = 7;
    this.group.add(this.tyre);

    const tr = [];
    const ax = trackX;
    // contact-length dimensions
    const dim = (cx, b, y) => {
      tr.push(cx - b / 2, y, Z, cx + b / 2, y, Z);
      for (const s of [-1, 1]) {
        const ex = cx + (s * b) / 2;
        tr.push(ex, y - 0.08, Z, ex, y + 0.08, Z);
        tr.push(ex, y, Z, ex - s * 0.1, y + 0.04, Z, ex, y, Z, ex - s * 0.1, y - 0.04, Z);
      }
    };
    this.dimY = -2.35;
    dim(trackX, SOIL.track.b, this.dimY);
    dim(tyreX, SOIL.tyre.b, this.dimY);
    this.markMat = lineMaterial({ depthTest: false, opacity: 0.75 });
    this.markMat.uniforms.uTipAmt.value = 0;
    this.marks = new THREE.LineSegments(lineGeometry(tr), this.markMat);
    this.marks.renderOrder = 7;
    this.group.add(this.marks);

    /* stress stipple — density and colour follow the computed stress */
    const rand = rng(5);
    const sp = [], sc = [], so = [];
    const cA = col(C.amber), cR = col(C.red), cL = col('#4a3524');
    for (const [cx, load] of [[tyreX, SOIL.tyre], [trackX, SOIL.track]]) {
      for (let i = 0; i < 9000; i++) {
        const x = cx + (rand() * 2 - 1) * 2.9, y = -rand() * 2.6;
        const s = stripStress(load.q, load.b, x - cx, -y);
        if (s < 12 || rand() > Math.pow(Math.min(1, (s - 12) / 90), 0.9)) continue;
        sp.push(x, y, Z);
        const c = s > 80 ? cR : s > 50 ? cA : cL;
        sc.push(c.r, c.g, c.b);
        so.push(Math.min(1, -y / 2.6 + rand() * 0.08));
      }
    }
    const sgeo = new THREE.BufferGeometry();
    sgeo.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    sgeo.setAttribute('aColor', new THREE.Float32BufferAttribute(sc, 3));
    sgeo.setAttribute('aOrder', new THREE.Float32BufferAttribute(so, 1));
    this.stippleMat = stippleMaterial();
    this.stipple = new THREE.Points(sgeo, this.stippleMat);
    this.stipple.renderOrder = 6;
    this.stipple.frustumCulled = false;
    this.group.add(this.stipple);

    this.at50 = {
      tyre: stripStress(SOIL.tyre.q, SOIL.tyre.b, 0, 0.5),
      track: stripStress(SOIL.track.q, SOIL.track.b, 0, 0.5),
    };
    this.set({ opacity: 0, draw: 0, stipple: 0 });
  }

  set({ opacity, draw, stipple, dpr }) {
    if (opacity !== undefined) {
      this.group.visible = opacity > 0.002;
      for (const m of [this.barMat, this.groundMat, this.tyreMat, this.markMat]) m.uniforms.uOpacity.value = opacity * (m === this.groundMat ? 0.85 : 1);
      this.layerMat.uniforms.uOpacity.value = opacity * 0.45;
      this.guideMat.uniforms.uOpacity.value = opacity * 0.9;
      this.rulerMat.uniforms.uOpacity.value = opacity * 0.55;
      this.stippleMat.uniforms.uOpacity.value = opacity * 0.9;
      this.earthMat.uniforms.uOpacity.value = opacity;
    }
    if (draw !== undefined) {
      this.barMat.uniforms.uProgress.value = draw * 1.08;
      const g = Math.min(1, draw * 3);
      for (const m of [this.groundMat, this.layerMat, this.guideMat, this.rulerMat, this.tyreMat, this.markMat]) m.uniforms.uProgress.value = g * 1.05;
    }
    if (stipple !== undefined) this.stippleMat.uniforms.uReveal.value = stipple;
    if (dpr !== undefined) this.stippleMat.uniforms.uSize.value = dpr;
  }
}
