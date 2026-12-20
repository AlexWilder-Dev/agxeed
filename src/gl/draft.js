import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rng } from '../core/util.js';

const A = new THREE.Vector3();
const B = new THREE.Vector3();
const TAU = Math.PI * 2;

/** point on a circle of radius r around `axis` */
const AX = {
  x: (t, r) => [0, Math.cos(t) * r, Math.sin(t) * r],
  y: (t, r) => [Math.cos(t) * r, 0, Math.sin(t) * r],
  z: (t, r) => [Math.cos(t) * r, Math.sin(t) * r, 0],
};
const UNIT = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
const add = (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];

function cleanGeo(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  if (!g.attributes.normal) g.computeVertexNormals();
  return g;
}

/**
 * Draft — a tiny CAD kernel for line drawings.
 * Primitives emit (1) edge segments that are plotted in order and (2) occluder meshes
 * that write depth so back edges can be rendered as dashed hidden lines.
 */
export class Draft {
  constructor(seed = 7) {
    this.objs = new Map();
    this.m = new THREE.Matrix4();
    this.stack = [];
    this.hid = 0;
    this.tint = 0;
    this.phase = 0;
    this.fill = 'frame';
    this.seed = seed;
  }

  obj(key, explode = [0, 0, 0], extra = {}) {
    if (!this.objs.has(key)) this.objs.set(key, { key, explode, pos: [], meta: [], occ: {}, ...extra });
    this.cur = this.objs.get(key);
    return this;
  }
  style({ hid, tint, phase, fill } = {}) {
    if (hid !== undefined) this.hid = hid;
    if (tint !== undefined) this.tint = tint;
    if (phase !== undefined) this.phase = phase;
    if (fill !== undefined) this.fill = fill;
    return this;
  }
  with(opts, fn) {
    const prev = { hid: this.hid, tint: this.tint, phase: this.phase, fill: this.fill };
    this.style(opts);
    fn();
    this.style(prev);
    return this;
  }
  push(mat) {
    this.stack.push(this.m.clone());
    this.m.multiply(mat);
    return this;
  }
  pop() {
    this.m.copy(this.stack.pop());
    return this;
  }
  transform(mat, fn) {
    this.push(mat);
    fn();
    this.pop();
  }

  seg(a, b) {
    A.set(a[0], a[1], a[2]).applyMatrix4(this.m);
    B.set(b[0], b[1], b[2]).applyMatrix4(this.m);
    this.cur.pos.push(A.x, A.y, A.z, B.x, B.y, B.z);
    this.cur.meta.push(this.hid, this.tint, this.phase);
    return this;
  }
  line(pts, closed = false) {
    for (let i = 0; i < pts.length - 1; i++) this.seg(pts[i], pts[i + 1]);
    if (closed) this.seg(pts[pts.length - 1], pts[0]);
    return this;
  }
  ring(r, axis, c, seg = 48, a0 = 0, a1 = TAU) {
    const pts = [];
    for (let k = 0; k <= seg; k++) {
      const p = AX[axis](a0 + ((a1 - a0) * k) / seg, r);
      pts.push(add(c, p));
    }
    return this.line(pts);
  }
  occ(geo) {
    const g = cleanGeo(geo);
    g.applyMatrix4(this.m);
    (this.cur.occ[this.fill] ||= []).push(g);
    return this;
  }
  edges(geo, thresh = 20, occlude = true) {
    const e = new THREE.EdgesGeometry(geo, thresh);
    const p = e.attributes.position.array;
    for (let i = 0; i < p.length; i += 6) this.seg([p[i], p[i + 1], p[i + 2]], [p[i + 3], p[i + 4], p[i + 5]]);
    e.dispose();
    if (occlude) this.occ(geo);
    return this;
  }
  /** axis-aligned box; optional chamfer (bevel) */
  box(w, h, d, c, { bevel = 0, occlude = true } = {}) {
    let geo;
    if (bevel > 0) {
      const s = new THREE.Shape();
      const hw = w / 2 - bevel, hh = h / 2 - bevel;
      s.moveTo(-hw, -hh); s.lineTo(hw, -hh); s.lineTo(hw, hh); s.lineTo(-hw, hh); s.lineTo(-hw, -hh);
      geo = new THREE.ExtrudeGeometry(s, { depth: d - 2 * bevel, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1 });
      geo.translate(0, 0, -(d - 2 * bevel) / 2);
    } else geo = new THREE.BoxGeometry(w, h, d);
    geo.translate(c[0], c[1], c[2]);
    return this.edges(geo, 20, occlude);
  }
  /** box spanning two corners */
  boxMM(min, max, opts) {
    return this.box(max[0] - min[0], max[1] - min[1], max[2] - min[2],
      [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2], opts);
  }
  /** cylinder drawn the CAD way: end rings + isoparm lines */
  cyl(r, len, axis, c, { seg = 40, iso = 8, occlude = true, ends = true, r2, isoPhase = 0.5 } = {}) {
    const u = UNIT[axis];
    const c0 = add(c, u, -len / 2);
    const c1 = add(c, u, len / 2);
    const rb = r2 ?? r;
    if (ends) {
      this.ring(r, axis, c0, seg);
      this.ring(rb, axis, c1, seg);
    }
    for (let k = 0; k < iso; k++) {
      const t = ((k + isoPhase) / iso) * TAU;
      this.seg(add(c0, AX[axis](t, r)), add(c1, AX[axis](t, rb)));
    }
    if (occlude) {
      const g = new THREE.CylinderGeometry(rb, r, len, seg, 1, false);
      if (axis === 'x') g.rotateZ(-Math.PI / 2);
      if (axis === 'z') g.rotateX(Math.PI / 2);
      g.translate(c[0], c[1], c[2]);
      this.occ(g);
    }
    return this;
  }
  /** XY profile extruded along Z from z0 to z1 */
  extrude(profile, z0, z1, { holes = [], thresh = 20, occlude = true, curveSegments = 24 } = {}) {
    const shape = profile instanceof THREE.Shape ? profile : new THREE.Shape(profile.map(([x, y]) => new THREE.Vector2(x, y)));
    for (const h of holes) shape.holes.push(h instanceof THREE.Path ? h : new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y))));
    const geo = new THREE.ExtrudeGeometry(shape, { depth: z1 - z0, bevelEnabled: false, curveSegments });
    geo.translate(0, 0, z0);
    return this.edges(geo, thresh, occlude);
  }
  /** rectangular bar between two points */
  beam(p0, p1, w, h, { occlude = true } = {}) {
    const a = new THREE.Vector3(...p0), b = new THREE.Vector3(...p1);
    const len = a.distanceTo(b);
    const dir = b.clone().sub(a).normalize();
    const geo = new THREE.BoxGeometry(len, h, w);
    geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir));
    const mid = a.add(b).multiplyScalar(0.5);
    geo.translate(mid.x, mid.y, mid.z);
    return this.edges(geo, 20, occlude);
  }
  /** rectangle outline in a plane: axis is the plane normal */
  rect(c, w, h, axis) {
    const [x, y, z] = c;
    const pts = axis === 'x'
      ? [[x, y - h / 2, z - w / 2], [x, y - h / 2, z + w / 2], [x, y + h / 2, z + w / 2], [x, y + h / 2, z - w / 2]]
      : axis === 'z'
        ? [[x - w / 2, y - h / 2, z], [x + w / 2, y - h / 2, z], [x + w / 2, y + h / 2, z], [x - w / 2, y + h / 2, z]]
        : [[x - w / 2, y, z - h / 2], [x + w / 2, y, z - h / 2], [x + w / 2, y, z + h / 2], [x - w / 2, y, z + h / 2]];
    return this.line(pts, true);
  }

  /**
   * Bake everything into Three objects: visible lines, optional dashed hidden lines and solid fills
   * (one mesh per finish, with materials cloned per part so a single part can be highlighted).
   * Draw order = part phase + a spatial sweep + jitter, so the machine is plotted structure-first.
   */
  build({ lineMat, hiddenMat, fills, sweep = [1, 0.25, 0.35], span = 0.36 }) {
    const dir = new THREE.Vector3(...sweep).normalize();
    let mn = Infinity, mx = -Infinity;
    for (const o of this.objs.values()) {
      const p = o.pos;
      for (let i = 0; i < p.length; i += 6) {
        const d = ((p[i] + p[i + 3]) * dir.x + (p[i + 1] + p[i + 4]) * dir.y + (p[i + 2] + p[i + 5]) * dir.z) / 2;
        if (d < mn) mn = d;
        if (d > mx) mx = d;
      }
    }
    const rand = rng(this.seed);
    const root = new THREE.Group();
    const nodes = {};
    for (const o of this.objs.values()) {
      const n = o.pos.length / 6;
      const node = new THREE.Group();
      node.name = o.key;
      node.userData = { explode: new THREE.Vector3(...o.explode), base: new THREE.Vector3(), anchor: null, hids: new Set(), fills: [] };
      for (let i = 0; i < o.meta.length; i += 3) node.userData.hids.add(o.meta[i]);
      if (n > 0) {
        const geo = new THREE.BufferGeometry();
        const order = new Float32Array(n * 2), dist = new Float32Array(n * 2), part = new Float32Array(n * 2), tint = new Float32Array(n * 2);
        const bb = new THREE.Box3();
        for (let i = 0; i < n; i++) {
          const p = o.pos, j = i * 6;
          A.set(p[j], p[j + 1], p[j + 2]);
          B.set(p[j + 3], p[j + 4], p[j + 5]);
          bb.expandByPoint(A); bb.expandByPoint(B);
          const len = A.distanceTo(B);
          const sp = ((A.x + B.x) * dir.x + (A.y + B.y) * dir.y + (A.z + B.z) * dir.z) / 2;
          const [hid, tn, phase] = o.meta.slice(i * 3, i * 3 + 3);
          const o0 = phase + ((sp - mn) / (mx - mn || 1)) * span + rand() * 0.035;
          order[i * 2] = o0;
          order[i * 2 + 1] = o0 + 0.012 + Math.min(len, 2) * 0.028;
          dist[i * 2] = 0;
          dist[i * 2 + 1] = len;
          part[i * 2] = part[i * 2 + 1] = hid;
          tint[i * 2] = tint[i * 2 + 1] = tn;
        }
        geo.setAttribute('position', new THREE.Float32BufferAttribute(o.pos, 3));
        geo.setAttribute('aOrder', new THREE.BufferAttribute(order, 1));
        geo.setAttribute('aDist', new THREE.BufferAttribute(dist, 1));
        geo.setAttribute('aPart', new THREE.BufferAttribute(part, 1));
        geo.setAttribute('aTint', new THREE.BufferAttribute(tint, 1));
        const vis = new THREE.LineSegments(geo, lineMat);
        vis.renderOrder = 3;
        vis.frustumCulled = false;
        node.add(vis);
        if (hiddenMat) {
          const hid = new THREE.LineSegments(geo, hiddenMat);
          hid.renderOrder = 4;
          hid.frustumCulled = false;
          node.add(hid);
        }
        node.userData.anchor = bb.getCenter(new THREE.Vector3());
        node.userData.box = bb;
      }
      if (fills) {
        for (const [finish, geos] of Object.entries(o.occ)) {
          const mat = fills(finish);
          const mesh = new THREE.Mesh(mergeGeometries(geos, false), mat);
          mesh.renderOrder = 2;
          node.add(mesh);
          node.userData.fills.push(mat);
        }
      }
      root.add(node);
      nodes[o.key] = node;
    }
    return { root, nodes };
  }
}

/** Utility for one-off line sets that are not part of a machine (zones, guides, soil, etc.) */
export function lineGeometry(segs, { order, tint, part, dist } = {}) {
  const n = segs.length / 6;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(segs, 3));
  const o = new Float32Array(n * 2), d = new Float32Array(n * 2), p = new Float32Array(n * 2), t = new Float32Array(n * 2);
  let acc = 0;
  for (let i = 0; i < n; i++) {
    const j = i * 6;
    const len = Math.hypot(segs[j + 3] - segs[j], segs[j + 4] - segs[j + 1], segs[j + 5] - segs[j + 2]);
    if (order) { o[i * 2] = order[i * 2]; o[i * 2 + 1] = order[i * 2 + 1]; } else { o[i * 2] = i / n; o[i * 2 + 1] = (i + 1) / n; }
    if (dist === 'continuous') { d[i * 2] = acc; d[i * 2 + 1] = acc + len; acc += len; } else { d[i * 2] = 0; d[i * 2 + 1] = len; }
    p[i * 2] = p[i * 2 + 1] = part ? (typeof part === 'number' ? part : part[i]) : -9;
    t[i * 2] = t[i * 2 + 1] = tint === undefined ? 0 : typeof tint === 'number' ? tint : tint[i];
  }
  geo.setAttribute('aOrder', new THREE.BufferAttribute(o, 1));
  geo.setAttribute('aDist', new THREE.BufferAttribute(d, 1));
  geo.setAttribute('aPart', new THREE.BufferAttribute(p, 1));
  geo.setAttribute('aTint', new THREE.BufferAttribute(t, 1));
  return geo;
}

/** polyline -> segment array, with per-segment draw order along its length */
export function polylineSegs(pts, closed = false) {
  const segs = [];
  const list = closed ? [...pts, pts[0]] : pts;
  let total = 0;
  const lens = [];
  for (let i = 0; i < list.length - 1; i++) {
    const a = list[i], b = list[i + 1];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    lens.push(l);
    total += l;
  }
  const order = [];
  let acc = 0;
  for (let i = 0; i < list.length - 1; i++) {
    segs.push(...list[i], ...list[i + 1]);
    order.push(acc / total, (acc + lens[i]) / total);
    acc += lens[i];
  }
  return { segs, order, total };
}
