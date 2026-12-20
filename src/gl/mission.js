import * as THREE from 'three';
import { lineMaterial, routeMaterial, hatchMaterial } from './materials.js';
import { lineGeometry, polylineSegs } from './draft.js';
import { planRoute } from './plan.js';
import { clamp } from '../core/util.js';

/* Plan coordinates (east, north) → world. Matches the plan-view camera (az 90°): east = screen right, north = up. */
export const toWorld = (p, y = 0.05) => [p[0], y, -p[1]];

export const FIELD = [[-235, -95], [95, -168], [252, -55], [218, 122], [-35, 168], [-218, 78]];

export class Mission {
  constructor(poly = FIELD) {
    this.poly = poly;
    this.group = new THREE.Group();
    this.opts = { width: 6, angle: 32, passes: 2, speed: 8 };

    // field surface (a soft green fill, like a map)
    const shape = new THREE.Shape(poly.map(([x, y]) => new THREE.Vector2(x, y)));
    this.fillMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#61b364'), transparent: true, opacity: 0, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
    const fill = new THREE.Mesh(new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2), this.fillMat);
    fill.position.y = 0.01;
    fill.renderOrder = 6;
    fill.frustumCulled = false;
    this.group.add(fill);

    // field boundary + vertex markers
    const b = polylineSegs(poly.map((p) => toWorld(p, 0.1)), true);
    const marks = [];
    for (const p of poly) {
      const [x, y, z] = toWorld(p, 0.1);
      const s = 4;
      marks.push(x - s, y, z - s, x + s, y, z - s, x + s, y, z - s, x + s, y, z + s, x + s, y, z + s, x - s, y, z + s, x - s, y, z + s, x - s, y, z - s);
    }
    const mOrder = [];
    for (let i = 0; i < marks.length / 6; i++) mOrder.push(0.9, 1);
    this.boundMat = lineMaterial({ depthTest: false });
    this.boundMat.uniforms.uTipAmt.value = 1;
    this.boundary = new THREE.LineSegments(
      lineGeometry([...b.segs, ...marks], { order: [...b.order.map((o) => o * 0.9), ...mOrder], tint: [...new Array(b.segs.length / 6).fill(0), ...new Array(marks.length / 6).fill(1)] }),
      this.boundMat,
    );
    this.boundary.renderOrder = 9;
    this.group.add(this.boundary);
    this.edgeLabels = poly.map((p, i) => {
      const q = poly[(i + 1) % poly.length];
      const mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      const out = Math.hypot(mid[0], mid[1]) || 1;
      const pos = new THREE.Vector3(...toWorld([mid[0] + (mid[0] / out) * 22, mid[1] + (mid[1] / out) * 22], 0));
      return { pos, len: Math.hypot(q[0] - p[0], q[1] - p[1]) };
    });

    this.headMat = lineMaterial({ depthTest: false, pattern: 1, dashScale: 0.16, opacity: 0.55 });
    this.headMat.uniforms.uTipAmt.value = 0;
    this.routeMat = routeMaterial();
    this.hatchMat = hatchMaterial();
    this.plotT = 0;
    this.driveT = 0;
    this.pose = { x: 0, z: 0, heading: 0 };
    this.replan(this.opts);
  }

  replan(opts = {}, { replot = true } = {}) {
    Object.assign(this.opts, opts);
    const plan = planRoute(this.poly, this.opts);
    this.plan = plan;

    // headland (dashed)
    if (this.head) { this.group.remove(this.head); this.head.geometry.dispose(); }
    const h = polylineSegs(plan.head.map((p) => toWorld(p, 0.08)), true);
    this.head = new THREE.LineSegments(lineGeometry(h.segs, { order: h.order, dist: 'continuous' }), this.headMat);
    this.head.renderOrder = 8;
    this.group.add(this.head);

    // route (plotted, then driven)
    const pts = plan.route;
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].p[0] - pts[i - 1].p[0], pts[i].p[1] - pts[i - 1].p[1]));
    const total = cum[cum.length - 1] || 1;
    this.cum = cum;
    this.total = total;
    const pos = new Float32Array((pts.length - 1) * 6), ord = new Float32Array((pts.length - 1) * 2), work = new Float32Array((pts.length - 1) * 2);
    for (let i = 0; i < pts.length - 1; i++) {
      const a = toWorld(pts[i].p, 0.12), c = toWorld(pts[i + 1].p, 0.12);
      pos.set([...a, ...c], i * 6);
      ord[i * 2] = cum[i] / total;
      ord[i * 2 + 1] = cum[i + 1] / total;
      work[i * 2] = work[i * 2 + 1] = pts[i + 1].work ? 1 : 0;
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    rg.setAttribute('aOrder', new THREE.BufferAttribute(ord, 1));
    rg.setAttribute('aWork', new THREE.BufferAttribute(work, 1));
    if (this.route) { this.group.remove(this.route); this.route.geometry.dispose(); }
    this.route = new THREE.LineSegments(rg, this.routeMat);
    this.route.renderOrder = 10;
    this.route.frustumCulled = false;
    this.group.add(this.route);

    // worked-ground strips, revealed as the machine drives
    const w = this.opts.width;
    const quads = [], qo = [];
    for (let i = 0; i < pts.length - 1; i++) {
      if (!pts[i + 1].work) continue;
      const a = pts[i].p, c = pts[i + 1].p;
      const dx = c[0] - a[0], dy = c[1] - a[1], l = Math.hypot(dx, dy) || 1;
      const nx = (-dy / l) * (w / 2), ny = (dx / l) * (w / 2);
      const A = toWorld([a[0] + nx, a[1] + ny], 0.02), B = toWorld([a[0] - nx, a[1] - ny], 0.02);
      const Cc = toWorld([c[0] + nx, c[1] + ny], 0.02), D = toWorld([c[0] - nx, c[1] - ny], 0.02);
      quads.push(...A, ...B, ...Cc, ...B, ...D, ...Cc);
      const o0 = cum[i] / total, o1 = cum[i + 1] / total;
      qo.push(o0, o0, o1, o0, o1, o1);
    }
    const cg = new THREE.BufferGeometry();
    cg.setAttribute('position', new THREE.Float32BufferAttribute(quads, 3));
    cg.setAttribute('aOrder', new THREE.Float32BufferAttribute(qo, 1));
    if (this.cover) { this.group.remove(this.cover); this.cover.geometry.dispose(); }
    this.cover = new THREE.Mesh(cg, this.hatchMat);
    this.cover.renderOrder = 7;
    this.cover.frustumCulled = false;
    this.group.add(this.cover);

    if (replot) { this.plotT = 0; this.driveT = 0; }
    return plan.stats;
  }

  poseAt(f) {
    const d = clamp(f) * this.total;
    const cum = this.cum, pts = this.plan.route;
    let lo = 0, hi = cum.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= d) lo = m; else hi = m; }
    const t = (d - cum[lo]) / Math.max(1e-6, cum[hi] - cum[lo]);
    const a = pts[lo].p, b = pts[hi].p;
    const p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const [x, , z] = toWorld(p, 0);
    const [ax, , az] = toWorld(a, 0), [bx, , bz] = toWorld(b, 0);
    this.pose.x = x; this.pose.z = z;
    this.pose.heading = Math.atan2(-(bz - az), bx - ax);
    return this.pose;
  }

  /** active: section is on screen. plot/drive run on their own clocks once active. */
  update(dt, { active, boundary, opacity, instant = false }) {
    this.group.visible = opacity > 0.002;
    this.boundMat.uniforms.uProgress.value = boundary * 1.05;
    this.boundMat.uniforms.uOpacity.value = opacity;
    this.headMat.uniforms.uProgress.value = clamp((boundary - 0.5) * 2) * 1.02;
    this.headMat.uniforms.uOpacity.value = opacity * 0.5;
    this.routeMat.uniforms.uOpacity.value = opacity;
    this.hatchMat.uniforms.uOpacity.value = opacity;
    this.fillMat.opacity = opacity * 0.1 * boundary;
    if (active && instant) this.plotT = 1;
    if (active && boundary > 0.98) {
      this.plotT = Math.min(1, this.plotT + dt / 2.6);
      if (this.plotT >= 1) this.driveT += dt / 34;
      if (this.driveT > 1.08) this.driveT = 0;
    }
    const plot = 1 - Math.pow(1 - this.plotT, 2.2);
    this.routeMat.uniforms.uPlot.value = plot;
    this.routeMat.uniforms.uDrive.value = Math.min(1, this.driveT);
    this.hatchMat.uniforms.uDrive.value = Math.min(1, this.driveT);
    return this.poseAt(Math.min(1, this.driveT));
  }
}
