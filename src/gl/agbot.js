import * as THREE from 'three';
import { Draft } from './draft.js';
import { lineMaterial, fillMaterial, C } from './materials.js';
import { clamp } from '../core/util.js';

const TAU = Math.PI * 2;

/* Highlight ids — these map 1:1 to the bill of materials on the Anatomy sheet */
export const PART = {
  FRAME: 0, ENGINE: 1, HOOD: 2, TANK: 3, TRACKS: 4, AXLES: 5, LINKAGE: 6,
  LIDAR: 7, CAMERA: 8, VCU: 9, TCU: 10, SAFETY: 11, CONNECT: 12,
};

/* An original, parametric interpretation of a cab-less autonomous tractor (not a reproduction of any CAD data). */
const VARIANTS = {
  't2-5': {
    drive: 'track', C: 1.13, R: 0.42, tw: 0.61, gauge: 2.25,
    L0: -1.75, L1: 1.65, cy0: 0.42, cy1: 1.15, cw: 0.36, axleY: 0.53,
    hood: { x0: -1.55, x1: 1.15, y1: 2.05, hw: 0.65 },
    tank: { x0: 1.2, x1: 1.85, y1: 1.75, hw: 0.55 },
    sensorY: 2.3, sensorS: 0.82, exhausts: 1,
  },
  't2-7': {
    drive: 'track', C: 1.36, R: 0.45, tw: 0.71, gauge: 2.6,
    L0: -2.0, L1: 1.9, cy0: 0.45, cy1: 1.22, cw: 0.4, axleY: 0.56,
    hood: { x0: -1.8, x1: 1.35, y1: 2.28, hw: 0.74 },
    tank: { x0: 1.4, x1: 2.1, y1: 1.88, hw: 0.62 },
    sensorY: 2.52, sensorS: 0.95, exhausts: 2,
  },
  w3: {
    drive: 'w3', L0: -1.3, L1: 0.95, cy0: 0.4, cy1: 0.8, cw: 0.26,
    hood: { x0: -1.1, x1: 0.5, y1: 1.42, hw: 0.31 },
    tank: { x0: 0.55, x1: 0.98, y1: 1.25, hw: 0.29 },
    sensorY: 1.68, sensorS: 0.52, exhausts: 1,
    wheels: [{ x: -0.72, r: 0.56, w: 0.3, z: 0.52 }], front: { x: 1.42, r: 0.42, w: 0.26 },
  },
  w4: {
    drive: 'w4', L0: -1.35, L1: 1.3, cy0: 0.4, cy1: 0.8, cw: 0.26,
    hood: { x0: -1.15, x1: 0.7, y1: 1.45, hw: 0.31 },
    tank: { x0: 0.75, x1: 1.28, y1: 1.28, hw: 0.29 },
    sensorY: 1.7, sensorS: 0.55, exhausts: 1,
    wheels: [{ x: -0.85, r: 0.5, w: 0.3, z: 0.52 }, { x: 0.92, r: 0.5, w: 0.3, z: 0.52 }],
  },
};

function stadiumShape(C, R, cx = 0) {
  const s = new THREE.Shape();
  s.moveTo(cx - C, R - R);
  s.lineTo(cx + C, 0);
  s.absarc(cx + C, R, R, -Math.PI / 2, Math.PI / 2, false);
  s.lineTo(cx - C, 2 * R);
  s.absarc(cx - C, R, R, Math.PI / 2, (3 * Math.PI) / 2, false);
  return s;
}
function stadiumPath(C, R, Ri) {
  const p = new THREE.Path();
  p.moveTo(-C, R - Ri);
  p.lineTo(C, R - Ri);
  p.absarc(C, R, Ri, -Math.PI / 2, Math.PI / 2, false);
  p.lineTo(-C, R + Ri);
  p.absarc(-C, R, Ri, Math.PI / 2, (3 * Math.PI) / 2, false);
  return p;
}

/** point + normal + tangent at arc-length u along the outer belt */
export function beltAt(C, R, u) {
  const P = 4 * C + Math.PI * 2 * R;
  u = ((u % P) + P) % P;
  if (u < 2 * C) return [-C + u, 0, 0, -1, 1, 0];
  u -= 2 * C;
  if (u < Math.PI * R) {
    const f = -Math.PI / 2 + u / R;
    return [C + R * Math.cos(f), R + R * Math.sin(f), Math.cos(f), Math.sin(f), -Math.sin(f), Math.cos(f)];
  }
  u -= Math.PI * R;
  if (u < 2 * C) return [C - u, 2 * R, 0, 1, -1, 0];
  u -= 2 * C;
  const f = Math.PI / 2 + u / R;
  return [-C + R * Math.cos(f), R + R * Math.sin(f), Math.cos(f), Math.sin(f), -Math.sin(f), Math.cos(f)];
}

function tyre(d, r, w, c, s) {
  const [x, y, zc] = c;
  d.cyl(r, w, 'z', c, { iso: 0, seg: 56 });
  const zf = zc + s * (w / 2 + 0.002);
  d.ring(r * 0.68, 'z', [x, y, zf], 44);
  d.ring(r * 0.6, 'z', [x, y, zf - s * 0.03], 44);
  d.ring(r * 0.2, 'z', [x, y, zf - s * 0.04], 24);
  for (let k = 0; k < 5; k++) {
    const t = (k / 5) * TAU;
    d.ring(0.018, 'z', [x + Math.cos(t) * r * 0.13, y + Math.sin(t) * r * 0.13, zf - s * 0.04], 10);
  }
  const N = Math.round(r * 46);
  const rr = r + 0.006;
  for (let k = 0; k < N; k++) {
    const t = (k / N) * TAU;
    const e = [x + Math.cos(t) * rr, y + Math.sin(t) * rr];
    const tip = [x + Math.cos(t + 0.07) * rr, y + Math.sin(t + 0.07) * rr];
    d.seg([e[0], e[1], zc - w / 2 + 0.02], [tip[0], tip[1], zc]);
    d.seg([tip[0], tip[1], zc], [e[0], e[1], zc + w / 2 - 0.02]);
  }
}

function buildTrack(d, V, s) {
  const { C, R, tw: w } = V;
  const zc = (s * V.gauge) / 2, z0 = zc - w / 2, z1 = zc + w / 2;
  d.obj(s < 0 ? 'trackL' : 'trackR', [0, 0, s * 1.75]).style({ hid: PART.TRACKS, tint: 0, phase: 0.1, fill: 'rubber' });
  // rubber belt: outer stadium with the inner run cut out
  d.extrude(stadiumShape(C, R), z0, z1, { holes: [stadiumPath(C, R, R - 0.075)], thresh: 30, curveSegments: 22 });
  for (const [x, y] of [[-C, 0], [C, 0], [-C, 2 * R], [C, 2 * R], [C + R, R], [-C - R, R]]) d.seg([x, y, z0], [x, y, z1]);
  // idler + drive sprocket
  d.style({ phase: 0.15, fill: 'wheel' });
  const rw = R - 0.09;
  const zf = zc + s * (w / 2 - 0.06 + 0.002);
  for (const x of [-C, C]) {
    d.cyl(rw, w - 0.12, 'z', [x, R, zc], { iso: 0, seg: 48 });
    d.ring(0.13, 'z', [x, R, zf], 28);
    d.ring(0.05, 'z', [x, R, zf], 16);
    for (let k = 0; k < 6; k++) {
      const t = (k / 6) * TAU;
      d.ring(0.016, 'z', [x + Math.cos(t) * 0.088, R + Math.sin(t) * 0.088, zf], 10);
    }
  }
  const teeth = 18, gear = [];
  for (let i = 0; i <= teeth * 4; i++) {
    const t = (i / (teeth * 4)) * TAU;
    const r = i % 4 < 2 ? rw - 0.035 : rw - 0.004;
    gear.push([-C + Math.cos(t) * r, R + Math.sin(t) * r, zf]);
  }
  d.line(gear);
  // road wheels (twin)
  for (let i = 0; i < 4; i++) {
    const x = -C * 0.62 + (i * 1.24 * C) / 3;
    for (const zo of [-0.155, 0.155]) d.cyl(0.12, 0.1, 'z', [x, 0.195, zc + zo], { iso: 0, seg: 28 });
    d.ring(0.04, 'z', [x, 0.195, zc + s * 0.206], 12);
  }
  // track frame (mostly hidden inside the belt)
  d.style({ fill: 'frame' });
  d.boxMM([-C + 0.22, 0.27, zc - 0.11], [C - 0.22, 0.49, zc + 0.11]);
  // telescopic sleeves that ride on the fixed axle beams — this is what makes the gauge adjustable
  d.with({ hid: PART.AXLES }, () => {
    for (const x of [-0.62, 0.62]) {
      const zin = zc - s * (w / 2), zout = zin - s * 0.62;
      d.boxMM([x - 0.12, V.axleY - 0.12, Math.min(zin, zout)], [x + 0.12, V.axleY + 0.12, Math.max(zin, zout)]);
      d.ring(0.03, 'y', [x, V.axleY + 0.121, (zin + zout) / 2], 10);
    }
  });
  // electric drive motor on the sprocket (diesel-electric driveline)
  d.with({ hid: PART.TRACKS, phase: 0.2, fill: 'metal' }, () => {
    const mz = zc - s * (w / 2 + 0.17);
    d.cyl(0.19, 0.3, 'z', [-C, R, mz], { iso: 8, seg: 36 });
    for (const o of [-0.08, 0, 0.08]) d.ring(0.205, 'z', [-C, R, mz + o], 36);
    d.ring(0.07, 'z', [-C, R, mz - s * 0.151], 16);
  });
}

function buildWheels(d, V) {
  d.obj('wheels', [0, 0, 0]).style({ hid: PART.TRACKS, tint: 0, phase: 0.1, fill: 'rubber' });
  for (const wh of V.wheels) {
    for (const s of [-1, 1]) {
      tyre(d, wh.r, wh.w, [wh.x, wh.r, s * wh.z], s);
      d.with({ phase: 0.2, fill: 'metal' }, () => d.cyl(0.13, 0.14, 'z', [wh.x, wh.r, s * (wh.z - wh.w / 2 - 0.07)], { iso: 6, seg: 24 }));
    }
    d.with({ hid: PART.AXLES, fill: 'frame' }, () => d.box(0.12, 0.12, wh.z * 2 - wh.w - 0.1, [wh.x, wh.r, 0]));
  }
  if (V.front) {
    const f = V.front;
    tyre(d, f.r, f.w, [f.x, f.r, 0], 1);
    d.with({ hid: PART.AXLES, fill: 'frame' }, () => {
      for (const s of [-1, 1]) d.beam([V.L1 - 0.08, V.cy1 - 0.02, s * 0.2], [f.x, f.r, s * 0.2], 0.06, 0.08);
      d.cyl(0.07, 0.3, 'y', [V.L1 - 0.05, V.cy1 + 0.1, 0], { iso: 6, seg: 24 });
      d.box(0.1, 0.08, 0.46, [V.L1 - 0.05, V.cy1 - 0.02, 0]);
      d.cyl(0.03, f.w + 0.18, 'z', [f.x, f.r, 0], { iso: 4, seg: 16 });
    });
  }
}

export function buildAgBotGeometry(variant = 't2-5') {
  const V = VARIANTS[variant];
  const H = V.hood, T = V.tank;
  const d = new Draft(variant.length * 31 + 5);
  const y0 = V.cy1;

  /* ---------- 00 main frame ---------- */
  d.obj('chassis').style({ hid: PART.FRAME, tint: 0, phase: 0, fill: 'frame' });
  d.extrude([[V.L0, V.cy0], [V.L1 - 0.2, V.cy0], [V.L1, V.cy0 + 0.2], [V.L1, V.cy1], [V.L0, V.cy1]], -V.cw, V.cw);
  for (const s of [-1, 1]) {
    for (let x = V.L0 + 0.2; x < V.L1 - 0.2; x += 0.32) d.ring(0.022, 'z', [x, V.cy1 - 0.09, s * (V.cw + 0.002)], 12);
    d.seg([V.L0 + 0.05, V.cy0 + 0.09, s * (V.cw + 0.002)], [V.L1 - 0.28, V.cy0 + 0.09, s * (V.cw + 0.002)]);
  }

  /* ---------- running gear ---------- */
  if (V.drive === 'track') {
    d.obj('axles').style({ hid: PART.AXLES, phase: 0.05, fill: 'frame' });
    for (const x of [-0.62, 0.62]) d.box(0.18, 0.18, 2.0, [x, V.axleY, 0]);
    buildTrack(d, V, -1);
    buildTrack(d, V, 1);
  } else {
    buildWheels(d, V);
  }

  /* ---------- 01 diesel engine + generator (inside the hood: shows as hidden line) ---------- */
  d.obj('engine', [0, 1.05, 0]).style({ hid: PART.ENGINE, phase: 0.22, fill: 'metal' });
  const ex0 = H.x0 + 0.35, ex1 = H.x0 + (H.x1 - H.x0) * 0.6;
  const eTop = Math.min(y0 + 0.72, H.y1 - 0.15);
  d.boxMM([ex0, y0 + 0.05, -H.hw * 0.58], [ex1, eTop, H.hw * 0.58], { bevel: 0.03 });
  for (let i = 0; i < 4; i++) d.ring(0.05, 'y', [ex0 + 0.2 + (i * (ex1 - ex0 - 0.4)) / 3, eTop + 0.002, H.hw * 0.2], 16);
  const gr = Math.min(0.3, (eTop - y0) * 0.45);
  const gx0 = ex1, gx1 = Math.min(H.x1 - 0.08, ex1 + 0.55);
  d.cyl(gr, gx1 - gx0, 'x', [(gx0 + gx1) / 2, y0 + 0.05 + gr + 0.04, 0], { iso: 8, seg: 36 });
  for (const f of [0.25, 0.5, 0.75]) d.ring(gr + 0.012, 'x', [gx0 + (gx1 - gx0) * f, y0 + 0.09 + gr, 0], 36);
  const fanY = (y0 + eTop) / 2 + 0.02, fanR = Math.min(0.36, (H.y1 - y0) * 0.4);
  d.ring(fanR, 'x', [H.x0 + 0.2, fanY, 0], 40);
  d.ring(0.08, 'x', [H.x0 + 0.2, fanY, 0], 16);
  for (let k = 0; k < 7; k++) {
    const t = (k / 7) * TAU;
    const a = [H.x0 + 0.2, fanY + Math.cos(t) * 0.08, Math.sin(t) * 0.08];
    const m = [H.x0 + 0.2, fanY + Math.cos(t + 0.3) * fanR * 0.6, Math.sin(t + 0.3) * fanR * 0.6];
    const b = [H.x0 + 0.2, fanY + Math.cos(t + 0.42) * fanR * 0.95, Math.sin(t + 0.42) * fanR * 0.95];
    d.line([a, m, b]);
  }

  /* ---------- 02 hood + cooling ---------- */
  d.obj('housing', [0, 2.0, 0]).style({ hid: PART.HOOD, phase: 0.36, fill: 'shell' });
  const cf = 0.28, cr = 0.34;
  d.extrude([[H.x0, y0], [H.x1, y0], [H.x1, H.y1 - cf], [H.x1 - cf * 0.75, H.y1], [H.x0 + cr, H.y1], [H.x0, H.y1 - cr * 0.8]], -H.hw, H.hw);
  const hz = H.hw + 0.002;
  for (const s of [-1, 1]) {
    // louvres
    const lx0 = H.x0 + 0.3, lx1 = H.x0 + Math.min(1.05, (H.x1 - H.x0) * 0.42);
    for (let j = 0; j < 7; j++) {
      const ly = y0 + 0.18 + j * Math.min(0.075, (H.y1 - y0 - 0.45) / 7);
      d.rect([(lx0 + lx1) / 2, ly, s * hz], lx1 - lx0, 0.026, 'z');
    }
    // panel seam + service door
    const sx = H.x0 + (H.x1 - H.x0) * 0.52;
    d.seg([sx, y0, s * hz], [sx, H.y1, s * hz]);
    const dx0 = sx + 0.14, dx1 = H.x1 - 0.22;
    if (dx1 - dx0 > 0.2) {
      d.rect([(dx0 + dx1) / 2, (y0 + H.y1 - cf) / 2, s * hz], dx1 - dx0, H.y1 - cf - y0 - 0.26, 'z');
      d.seg([dx1 - 0.12, (y0 + H.y1) / 2 - 0.05, s * hz], [dx1 - 0.12, (y0 + H.y1) / 2 + 0.07, s * hz]);
    }
    // autonomous status light — the green line that says "I'm working"
    d.with({ tint: 1 }, () => d.seg([H.x0 + cr + 0.05, H.y1 - 0.06, s * (hz + 0.002)], [H.x1 - cf * 0.75 - 0.05, H.y1 - 0.06, s * (hz + 0.002)]));
    // emergency stops
    d.with({ hid: PART.SAFETY, tint: 3, phase: 0.62, fill: 'frame' }, () => {
      d.cyl(0.045, 0.05, 'z', [H.x0 + 0.17, y0 + 0.34, s * (hz + 0.025)], { iso: 4, seg: 20 });
    });
    d.with({ hid: PART.SAFETY, tint: 2, phase: 0.62 }, () => d.ring(0.075, 'z', [H.x0 + 0.17, y0 + 0.34, s * hz], 24));
  }
  const sx = H.x0 + (H.x1 - H.x0) * 0.52;
  d.seg([sx, H.y1 + 0.002, -H.hw], [sx, H.y1 + 0.002, H.hw]);
  // rear cooling grille
  const gx = H.x0 - 0.002, gy0 = y0 + 0.12, gy1 = H.y1 - cr * 0.8 - 0.07;
  for (let z = -H.hw + 0.12; z <= H.hw - 0.11; z += 0.065) d.seg([gx, gy0, z], [gx, gy1, z]);
  d.rect([gx, (gy0 + gy1) / 2, 0], H.hw * 2 - 0.2, gy1 - gy0, 'x');
  // front light bar
  d.with({ tint: 1 }, () => d.seg([H.x1 + 0.003, H.y1 - cf - 0.1, -H.hw + 0.14], [H.x1 + 0.003, H.y1 - cf - 0.1, H.hw - 0.14]));
  // exhaust stack(s)
  d.with({ hid: PART.ENGINE, fill: 'frame' }, () => {
    for (let e = 0; e < V.exhausts; e++) {
      const z = -H.hw + 0.22 + e * 0.2;
      d.cyl(0.055, 0.42, 'y', [H.x0 + 0.78, H.y1 + 0.21, z], { iso: 6, seg: 24 });
      d.ring(0.07, 'y', [H.x0 + 0.78, H.y1 + 0.02, z], 24);
    }
  });

  /* ---------- 03 fuel tank ---------- */
  d.obj('tank', [1.35, 0.95, 0]).style({ hid: PART.TANK, phase: 0.3, fill: 'frame' });
  d.boxMM([T.x0, y0, -T.hw], [T.x1, T.y1, T.hw], { bevel: 0.05 });
  d.cyl(0.06, 0.07, 'y', [T.x0 + 0.22, T.y1 + 0.035, T.hw * 0.55], { iso: 6, seg: 20 });
  for (const fx of [0.33, 0.7]) {
    const x = T.x0 + (T.x1 - T.x0) * fx;
    d.line([[x, y0, -T.hw - 0.012], [x, T.y1 + 0.012, -T.hw - 0.012], [x, T.y1 + 0.012, T.hw + 0.012], [x, y0, T.hw + 0.012]]);
  }
  d.ring(0.045, 'z', [T.x1 - 0.14, (y0 + T.y1) / 2, T.hw + 0.002], 16);

  /* ---------- 07/08 sensor arches: lidar + cameras, front and rear ---------- */
  const arch = (key, xs, dir, postZ, postY0, ex) => {
    d.obj(key, ex).style({ hid: PART.LIDAR, tint: 0, phase: 0.48, fill: 'frame' });
    const S = V.sensorS, Y = V.sensorY;
    for (const s of [-1, 1]) d.beam([xs, postY0, s * postZ], [xs, Y, s * postZ], 0.065, 0.065);
    d.beam([xs, Y, -S], [xs, Y, S], 0.08, 0.075);
    d.style({ fill: 'sensor' });
    for (const s of [-1, 1]) {
      const z = s * S;
      d.cyl(0.08, 0.05, 'y', [xs, Y + 0.062, z], { iso: 4, seg: 28 });
      d.cyl(0.07, 0.1, 'y', [xs, Y + 0.137, z], { iso: 6, seg: 28 });
      d.ring(0.052, 'y', [xs, Y + 0.19, z], 24);
      d.ring(0.03, 'y', [xs, Y + 0.2, z], 16);
      d.with({ tint: 1 }, () => d.ring(0.0715, 'y', [xs, Y + 0.13, z], 28));
      // work light
      d.with({ hid: PART.FRAME }, () => {
        d.box(0.07, 0.06, 0.13, [xs + dir * 0.03, Y - 0.075, s * S * 0.55]);
        d.rect([xs + dir * 0.066, Y - 0.075, s * S * 0.55], 0.1, 0.035, 'x');
      });
    }
    d.with({ hid: PART.CAMERA, phase: 0.52 }, () => {
      d.box(0.12, 0.1, 0.22, [xs + dir * 0.02, Y - 0.09, 0], { bevel: 0.012 });
      for (const zz of [-0.055, 0.055]) {
        d.ring(0.03, 'x', [xs + dir * 0.081, Y - 0.09, zz], 18);
        d.with({ tint: 1 }, () => d.ring(0.016, 'x', [xs + dir * 0.082, Y - 0.09, zz], 12));
      }
    });
  };
  arch('sensorsF', (T.x0 + T.x1) / 2, 1, T.hw + 0.04, y0 + 0.1, [1.25, 1.3, 0]);
  arch('sensorsR', H.x0 - 0.06, -1, H.hw - 0.08, y0, [-1.1, 1.3, 0]);

  /* ---------- 06 rear linkage, PTO, valves ---------- */
  const L0 = V.L0;
  d.obj('hitchR', [-1.55, 0, 0]).style({ hid: PART.LINKAGE, phase: 0.28, fill: 'frame' });
  d.boxMM([L0 - 0.08, V.cy0 + 0.04, -V.cw + 0.02], [L0, V.cy1 + 0.08, V.cw - 0.02]);
  const lowY = V.cy0 + 0.1;
  for (const s of [-1, 1]) {
    d.beam([L0 - 0.05, lowY, s * 0.27], [L0 - 0.95, lowY - 0.12, s * 0.45], 0.06, 0.1);
    d.ring(0.055, 'z', [L0 - 0.98, lowY - 0.12, s * 0.45], 18);
    d.ring(0.025, 'z', [L0 - 0.98, lowY - 0.12, s * 0.45], 12);
    d.beam([L0 - 0.02, V.cy1 + 0.04, s * 0.28], [L0 - 0.5, V.cy1 - 0.05, s * 0.34], 0.06, 0.08);
    d.beam([L0 - 0.48, V.cy1 - 0.07, s * 0.38], [L0 - 0.56, lowY - 0.06, s * 0.4], 0.035, 0.035);
  }
  const tlY = V.cy1 - 0.02;
  d.cyl(0.032, 0.78, 'x', [L0 - 0.47, tlY, 0], { iso: 4, seg: 18 });
  d.cyl(0.05, 0.22, 'x', [L0 - 0.45, tlY, 0], { iso: 6, seg: 20 });
  d.ring(0.048, 'z', [L0 - 0.88, tlY, 0], 16);
  // PTO stub + shield
  const ptoY = V.cy0 + 0.33;
  d.cyl(0.035, 0.22, 'x', [L0 - 0.19, ptoY, 0], { iso: 6, seg: 18 });
  for (let k = 0; k < 6; k++) {
    const t = (k / 6) * TAU;
    d.seg([L0 - 0.3, ptoY + Math.cos(t) * 0.035, Math.sin(t) * 0.035], [L0 - 0.22, ptoY + Math.cos(t) * 0.035, Math.sin(t) * 0.035]);
  }
  d.ring(0.12, 'x', [L0 - 0.09, ptoY, 0], 20, 0, Math.PI);
  d.ring(0.12, 'x', [L0 - 0.26, ptoY, 0], 20, 0, Math.PI);
  for (const t of [0.15, Math.PI / 2, Math.PI - 0.15]) {
    d.seg([L0 - 0.09, ptoY + Math.cos(t) * 0.12, Math.sin(t) * 0.12], [L0 - 0.26, ptoY + Math.cos(t) * 0.12, Math.sin(t) * 0.12]);
  }
  // hydraulic couplers (control valves)
  for (const zz of [-0.24, -0.12, 0.12, 0.24]) d.ring(0.024, 'x', [L0 - 0.081, V.cy1 - 0.08, zz], 14);
  // ISOBUS / TIM socket
  d.with({ hid: PART.TCU, tint: 1 }, () => {
    d.ring(0.038, 'x', [L0 - 0.081, V.cy0 + 0.22, V.cw - 0.12], 18);
    d.ring(0.018, 'x', [L0 - 0.082, V.cy0 + 0.22, V.cw - 0.12], 10);
  });

  /* ---------- 11 front safety bumper ---------- */
  d.obj('bumperF', [1.6, -0.05, 0]).style({ hid: PART.SAFETY, phase: 0.5, fill: 'frame' });
  const bx = Math.max(V.L1, T.x1) + 0.24, by = V.cy0 + 0.35;
  d.cyl(0.065, Math.max(1.0, V.cw * 4.2), 'z', [bx, by, 0], { iso: 6, seg: 28 });
  for (const s of [-1, 1]) d.beam([V.L1 - 0.03, by, s * (V.cw - 0.08)], [bx - 0.05, by, s * (V.cw - 0.08)], 0.06, 0.06);
  d.with({ tint: 2 }, () => {
    const half = Math.max(1.0, V.cw * 4.2) / 2 - 0.05;
    for (let z = -half; z < half - 0.06; z += 0.1) d.seg([bx + 0.067, by - 0.05, z], [bx + 0.067, by + 0.05, z + 0.07]);
  });

  /* ---------- 09 VCU / 10 TCU (inside the frame: hidden until exploded) ---------- */
  d.obj('vcu', [0.55, 0.95, 1.95]).style({ hid: PART.VCU, phase: 0.4, fill: 'metal' });
  const ux = V.L1 - 0.75;
  d.box(0.4, 0.14, 0.3, [ux, (V.cy0 + V.cy1) / 2, 0], { bevel: 0.015 });
  for (let i = 0; i < 6; i++) d.seg([ux - 0.17 + i * 0.068, (V.cy0 + V.cy1) / 2 + 0.071, -0.12], [ux - 0.17 + i * 0.068, (V.cy0 + V.cy1) / 2 + 0.071, 0.12]);
  for (const zz of [-0.07, 0, 0.07]) d.ring(0.018, 'x', [ux + 0.201, (V.cy0 + V.cy1) / 2, zz], 10);
  d.obj('tcu', [-0.55, 0.95, 1.95]).style({ hid: PART.TCU, phase: 0.42, fill: 'metal' });
  const tx = L0 + 0.5;
  d.box(0.32, 0.12, 0.24, [tx, (V.cy0 + V.cy1) / 2, 0], { bevel: 0.015 });
  for (let i = 0; i < 4; i++) d.seg([tx - 0.12 + i * 0.08, (V.cy0 + V.cy1) / 2 + 0.061, -0.09], [tx - 0.12 + i * 0.08, (V.cy0 + V.cy1) / 2 + 0.061, 0.09]);
  d.ring(0.02, 'x', [tx - 0.161, (V.cy0 + V.cy1) / 2, 0.05], 10);

  /* ---------- 12 beacon + connectivity ---------- */
  d.obj('top', [0, 2.85, 0]).style({ hid: PART.CONNECT, phase: 0.58, fill: 'sensor' });
  const bxp = H.x0 + 0.55, bzp = H.hw - 0.17;
  d.cyl(0.06, 0.05, 'y', [bxp, H.y1 + 0.025, bzp], { iso: 4, seg: 20 });
  d.with({ tint: 2 }, () => {
    d.cyl(0.05, 0.08, 'y', [bxp, H.y1 + 0.09, bzp], { iso: 6, seg: 20, r2: 0.04 });
    d.ring(0.025, 'y', [bxp, H.y1 + 0.135, bzp], 12);
  });
  for (const s of [-1, 1]) {
    d.cyl(0.085, 0.03, 'y', [H.x1 - 0.42, H.y1 + 0.015, s * Math.min(0.38, H.hw - 0.12)], { iso: 4, seg: 24 });
    d.ring(0.05, 'y', [H.x1 - 0.42, H.y1 + 0.032, s * Math.min(0.38, H.hw - 0.12)], 16);
  }
  d.cyl(0.012, 0.3, 'y', [H.x0 + 1.05, H.y1 + 0.15, -H.hw + 0.2], { iso: 2, seg: 10 });

  return { draft: d, V };
}

/* ------------------------------------------------------------------ */
/* AgBot: built geometry + live controls (sketch-in, explode, gauge, drive) */
/* ------------------------------------------------------------------ */
const FINISH = { shell: C.shell, frame: C.frame, rubber: C.rubber, wheel: C.wheel, metal: C.metal, sensor: C.sensor };
const HI = new THREE.Color(C.green).multiplyScalar(0.45);
const BLACK = new THREE.Color(0, 0, 0);

export class AgBot {
  constructor(variant = 't2-5', { hidden = false } = {}) {
    this.variant = variant;
    const { draft, V } = buildAgBotGeometry(variant);
    this.V = V;
    this.lineMat = lineMaterial();
    this.hiddenMat = hidden ? lineMaterial({ hidden: true, opacity: 0.3, dashScale: 16 }) : null;
    const { root, nodes } = draft.build({
      lineMat: this.lineMat,
      hiddenMat: this.hiddenMat,
      fills: (f) => fillMaterial(FINISH[f] ?? C.frame),
    });
    this.group = new THREE.Group();
    this.group.add(root);
    this.nodes = nodes;
    this.gauge = V.gauge ?? 0;
    this.explode = 0;
    this.beltOffset = 0;
    this.opacity = 1;
    this.fillVis = 1;
    this.dark = 0;
    this.hiPart = -1;
    this.hiAmt = 0;
    this.focus = 0;
    if (V.drive === 'track') this._buildLugs();
    this.bounds = new THREE.Box3().setFromObject(root);
  }

  _buildLugs() {
    const { C: Cc, R, tw } = this.V;
    this.lugCount = Math.round((4 * Cc + TAU * R) / 0.155);
    this.lugs = [];
    for (const s of [-1, 1]) {
      const n = this.lugCount;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 12), 3));
      const order = new Float32Array(n * 4), dist = new Float32Array(n * 4), part = new Float32Array(n * 4), tint = new Float32Array(n * 4);
      for (let k = 0; k < n; k++) {
        for (let j = 0; j < 4; j++) {
          order[k * 4 + j] = 0.16 + (k / n) * 0.3 + (j > 1 ? 0.01 : 0);
          part[k * 4 + j] = PART.TRACKS;
        }
        dist[k * 4 + 1] = dist[k * 4 + 3] = 0.3;
      }
      geo.setAttribute('aOrder', new THREE.BufferAttribute(order, 1));
      geo.setAttribute('aDist', new THREE.BufferAttribute(dist, 1));
      geo.setAttribute('aPart', new THREE.BufferAttribute(part, 1));
      geo.setAttribute('aTint', new THREE.BufferAttribute(tint, 1));
      const ls = new THREE.LineSegments(geo, this.lineMat);
      ls.renderOrder = 3;
      ls.frustumCulled = false;
      ls.userData = { s, zc: (s * this.V.gauge) / 2, hw: tw / 2 - 0.035 };
      this.nodes[s < 0 ? 'trackL' : 'trackR'].add(ls);
      this.lugs.push(ls);
    }
    this._updateLugs();
  }

  _updateLugs() {
    if (!this.lugs) return;
    const { C: Cc, R } = this.V;
    const P = 4 * Cc + TAU * R;
    for (const ls of this.lugs) {
      const a = ls.geometry.attributes.position.array;
      const { zc, hw } = ls.userData;
      for (let k = 0; k < this.lugCount; k++) {
        const [x, y, nx, ny, tx, ty] = beltAt(Cc, R, (k / this.lugCount) * P + this.beltOffset);
        const px = x + nx * 0.012, py = y + ny * 0.012;
        const qx = px + tx * 0.065, qy = py + ty * 0.065;
        const i = k * 12;
        a[i] = px; a[i + 1] = py; a[i + 2] = zc - hw;
        a[i + 3] = qx; a[i + 4] = qy; a[i + 5] = zc;
        a[i + 6] = qx; a[i + 7] = qy; a[i + 8] = zc;
        a[i + 9] = px; a[i + 10] = py; a[i + 11] = zc + hw;
      }
      ls.geometry.attributes.position.needsUpdate = true;
    }
  }

  /** sketch first, then the solid finish fades in under the lines */
  setProgress(p) {
    this.lineMat.uniforms.uProgress.value = p;
    if (this.hiddenMat) this.hiddenMat.uniforms.uProgress.value = p;
    this.fillVis = clamp((p - 0.6) * 2.2);
    this._applyLines();
    this._applyFills();
  }
  setOpacity(o) {
    this.opacity = o;
    this.lineMat.uniforms.uOpacity.value = o;
    if (this.hiddenMat) this.hiddenMat.uniforms.uOpacity.value = 0.3 * o;
    this.group.visible = o > 0.003;
    this._applyFills();
  }
  /** 0 = day (navy ink on paper), 1 = night (pale ink on navy) */
  setTheme(dark, ink) {
    this.dark = dark;
    this.lineMat.uniforms.uC0.value.copy(ink);
    if (this.hiddenMat) this.hiddenMat.uniforms.uC0.value.copy(ink);
    this._applyLines();
  }
  _applyLines() {
    const solid = 0.42 + 0.2 * this.dark;
    this.lineMat.uniforms.uBaseAlpha.value = 1 - (1 - solid) * this.fillVis;
  }
  _applyFills() {
    for (const n of Object.values(this.nodes)) {
      const on = n.userData.hids.has(this.hiPart);
      const o = this.fillVis * this.opacity * (on ? 1 : 1 - 0.75 * this.focus);
      for (const m of n.userData.fills) {
        m.opacity = o;
        m.visible = o > 0.003;
        m.depthWrite = o > 0.6;
        m.emissive.copy(on ? HI : BLACK).multiplyScalar(on ? this.hiAmt : 0);
      }
    }
  }
  setHighlight(hid, amt, focus) {
    this.hiPart = hid;
    this.hiAmt = amt;
    this.focus = focus;
    for (const m of [this.lineMat, this.hiddenMat]) {
      if (!m) continue;
      m.uniforms.uHiPart.value = hid;
      m.uniforms.uHiAmt.value = amt;
      m.uniforms.uFocus.value = focus;
    }
    this._applyFills();
  }
  setGlow(g) {
    this.lineMat.uniforms.uGlow.value = g;
  }
  setTint(t) {
    this.lineMat.uniforms.uTintMix.value = t;
  }
  setGauge(g) {
    this.gauge = g;
    this._place();
  }
  setExplode(e) {
    this.explode = e;
    this._place();
  }
  _place() {
    const dz = (this.gauge - (this.V.gauge ?? 0)) / 2;
    for (const [k, n] of Object.entries(this.nodes)) {
      n.position.copy(n.userData.base).addScaledVector(n.userData.explode, this.explode);
      if (k === 'trackL') n.position.z -= dz;
      if (k === 'trackR') n.position.z += dz;
    }
  }
  /** advance the rubber belts as if driving at `speed` m/s */
  drive(dt, speed) {
    if (!this.lugs || speed === 0) return;
    this.beltOffset -= speed * dt;
    this._updateLugs();
  }
  /** world-space anchor of a part (follows explode) */
  anchor(key, local, target = new THREE.Vector3()) {
    const n = this.nodes[key];
    target.copy(local ?? n.userData.anchor);
    return n.localToWorld(target);
  }
}
