import * as THREE from 'three';
import { lineMaterial, guideMaterial, fanMaterial } from './materials.js';
import { Draft, lineGeometry } from './draft.js';

const TAU = Math.PI * 2;

/* The conventional cab we are about to delete: drawn in phantom line (long-short-short). */
export function buildPhantomCab() {
  const d = new Draft(3);
  d.obj('cab').style({ hid: -2, phase: 0 });
  const x0 = -1.15, x1 = 0.6, z = 0.62, y0 = 2.05, y1 = 3.55;
  for (const x of [x0, x1]) for (const s of [-1, 1]) d.seg([x, y0, s * z], [x, y1, s * z]);
  d.style({ phase: 0.18 });
  d.line([[x0 - 0.1, y1, -z - 0.12], [x1 + 0.12, y1, -z - 0.12], [x1 + 0.12, y1, z + 0.12], [x0 - 0.1, y1, z + 0.12]], true);
  d.line([[x0 - 0.1, y1 + 0.13, -z - 0.12], [x1 + 0.12, y1 + 0.13, -z - 0.12], [x1 + 0.12, y1 + 0.13, z + 0.12], [x0 - 0.1, y1 + 0.13, z + 0.12]], true);
  for (const [x, s] of [[x0 - 0.1, -1], [x0 - 0.1, 1], [x1 + 0.12, -1], [x1 + 0.12, 1]]) d.seg([x, y1, s * (z + 0.12)], [x, y1 + 0.13, s * (z + 0.12)]);
  d.style({ phase: 0.3 });
  for (const s of [-1, 1]) {
    d.seg([x0, 2.62, s * z], [x1, 2.62, s * z]);
    d.line([[x0 + 0.42, y0 + 0.05, s * z], [x0 + 0.42, y1 - 0.1, s * z], [x1 - 0.06, y1 - 0.1, s * z], [x1 - 0.06, y0 + 0.05, s * z]]);
    d.seg([x1 - 0.2, 2.5, s * z], [x1 - 0.2, 2.75, s * z]);
  }
  d.seg([x1, 2.62, -z], [x1, 2.62, z]);
  d.style({ phase: 0.45 });
  // seat
  d.boxMM([-0.78, 2.28, -0.26], [-0.25, 2.42, 0.26], { occlude: false });
  d.line([[-0.78, 2.42, -0.25], [-0.9, 3.02, -0.24], [-0.9, 3.02, 0.24], [-0.78, 2.42, 0.25]]);
  d.seg([-0.84, 2.72, -0.245], [-0.84, 2.72, 0.245]);
  // steering wheel + column
  d.style({ phase: 0.6 });
  const m = new THREE.Matrix4().makeTranslation(0.18, 2.88, 0).multiply(new THREE.Matrix4().makeRotationZ(0.62));
  d.transform(m, () => {
    d.ring(0.21, 'x', [0, 0, 0], 40);
    d.ring(0.035, 'x', [0, 0, 0], 12);
    for (const t of [0, TAU / 3, (2 * TAU) / 3]) d.seg([0, Math.cos(t) * 0.035, Math.sin(t) * 0.035], [0, Math.cos(t) * 0.21, Math.sin(t) * 0.21]);
  });
  d.seg([0.18, 2.88, 0], [0.48, 2.3, 0]);
  // pedals
  d.seg([0.38, 2.12, -0.12], [0.52, 2.22, -0.12]);
  d.seg([0.38, 2.12, 0.12], [0.52, 2.22, 0.12]);
  const mat = lineMaterial({ pattern: 2, dashScale: 5.5 });
  mat.uniforms.uTipAmt.value = 0.8;
  const { root } = d.build({ lineMat: mat, sweep: [0.2, -1, 0.1], span: 0.38 });
  root.children[0].children.forEach((c) => (c.renderOrder = 9));
  return {
    group: root,
    mat,
    box: new THREE.Box3(new THREE.Vector3(x0 - 0.1, y0, -z - 0.12), new THREE.Vector3(x1 + 0.12, y1 + 0.13, z + 0.12)),
  };
}

/* Long construction lines through the machine's key extents */
export function buildGuides(bot) {
  const b = bot.bounds;
  const L = 40;
  const segs = [];
  for (const y of [0, b.max.y - 0.25]) for (const z of [b.min.z, b.max.z]) segs.push(-L, y, z, L, y, z);
  for (const x of [b.min.x, b.max.x]) segs.push(x, 0, -L, x, 0, L);
  for (const x of [b.min.x, b.max.x]) for (const z of [b.min.z, b.max.z]) segs.push(x, 0, z, x, b.max.y + 0.15, z);
  const mat = guideMaterial();
  const ls = new THREE.LineSegments(lineGeometry(segs), mat);
  ls.renderOrder = 1;
  ls.frustumCulled = false;
  return { lines: ls, mat };
}

/* Protractor turntable on the ground */
export function buildTurntable(r = 4.6) {
  const segs = [], order = [];
  const ring = (rr, n = 180) => {
    for (let k = 0; k < n; k++) {
      const a = (k / n) * TAU, b = ((k + 1) / n) * TAU;
      segs.push(Math.cos(a) * rr, 0.01, Math.sin(a) * rr, Math.cos(b) * rr, 0.01, Math.sin(b) * rr);
      order.push(k / n, (k + 1) / n);
    }
  };
  ring(r);
  ring(r + 0.18);
  for (let k = 0; k < 72; k++) {
    const a = (k / 72) * TAU;
    const l = k % 6 === 0 ? 0.36 : 0.14;
    segs.push(Math.cos(a) * (r + 0.18), 0.01, Math.sin(a) * (r + 0.18), Math.cos(a) * (r + 0.18 + l), 0.01, Math.sin(a) * (r + 0.18 + l));
    order.push(k / 72, k / 72 + 0.01);
  }
  const mat = lineMaterial({ opacity: 0.4 });
  mat.uniforms.uTipAmt.value = 0.6;
  const ls = new THREE.LineSegments(lineGeometry(segs, { order }), mat);
  ls.renderOrder = 1;
  ls.frustumCulled = false;
  return { lines: ls, mat, r };
}

/* Live dimension: track gauge, centre to centre, drawn on the ground ahead of the machine */
export class GaugeDim {
  constructor(bot) {
    this.bot = bot;
    this.x = bot.V.C + bot.V.R + 0.95;
    const geo = lineGeometry(new Array(8 * 6).fill(0));
    geo.attributes.position.setUsage(THREE.DynamicDrawUsage);
    this.mat = lineMaterial({ depthTest: false });
    this.mat.uniforms.uTipAmt.value = 0;
    this.lines = new THREE.LineSegments(geo, this.mat);
    this.lines.renderOrder = 9;
    this.lines.frustumCulled = false;
    this.label = new THREE.Vector3();
    this.update(bot.gauge);
  }
  update(g) {
    const x = this.x, y = 0.02, z = g / 2, xe0 = this.bot.V.C + 0.1;
    const a = this.lines.geometry.attributes.position.array;
    const s = [
      xe0, y, -z, x + 0.25, y, -z,
      xe0, y, z, x + 0.25, y, z,
      x, y, -z, x, y, z,
      x, y, -z, x - 0.09, y, -z + 0.22,
      x, y, -z, x + 0.09, y, -z + 0.22,
      x, y, z, x - 0.09, y, z - 0.22,
      x, y, z, x + 0.09, y, z - 0.22,
      x, y, 0, x, y, 0,
    ];
    a.set(s);
    this.lines.geometry.attributes.position.needsUpdate = true;
    this.label.set(x + 0.55, y, 0);
  }
  set(o) {
    this.mat.uniforms.uOpacity.value = o;
    this.mat.uniforms.uProgress.value = o > 0 ? 2 : 0;
    this.lines.visible = o > 0.002;
  }
}

/* Night work lights: drafted light rays fanning from the front light pods */
export function buildLightCones(bot) {
  const V = bot.V;
  const xs = (V.tank.x0 + V.tank.x1) / 2 + 0.07, y = V.sensorY - 0.075;
  const pos = [], fade = [];
  for (const s of [-1, 1]) {
    const o = [xs, y, s * V.sensorS * 0.55];
    const c = [xs + 8.5, 0.02, s * 1.4];
    const n = 40;
    const rim = (t) => [c[0] + Math.cos(t) * 0.5, Math.max(0.02, c[1] + 0.9 + Math.sin(t) * 0.9), c[2] + Math.sin(t) * 2.8];
    for (let k = 0; k < n; k++) {
      const t = (k / n) * TAU;
      pos.push(...o, ...rim(t));
      fade.push(0.9, 0);
      const pa = rim(t), pb = rim(((k + 1) / n) * TAU);
      pos.push(...pa, ...pb);
      fade.push(0.12, 0.12);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aFade', new THREE.Float32BufferAttribute(fade, 1));
  const mat = fanMaterial();
  mat.uniforms.uColor.value.setRGB(0.75, 0.95, 0.8);
  const mesh = new THREE.LineSegments(geo, mat);
  mesh.renderOrder = 11;
  mesh.frustumCulled = false;
  return { mesh, mat };
}
