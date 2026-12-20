/* Coverage-path planning for a convex field: headland inset, parallel swaths, boustrophedon turns.
   Pure 2D maths (x = east, y = north, metres) so it can run on every slider tick. */

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const addv = (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const len = (a) => Math.hypot(a[0], a[1]);
const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l]; };

export function area(poly) {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(s) / 2;
}

function ccw(poly) {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s > 0 ? poly : [...poly].reverse();
}

/** inward offset of a convex polygon by distance d */
export function inset(poly, d) {
  const p = ccw(poly);
  const n = p.length;
  const lines = [];
  for (let i = 0; i < n; i++) {
    const a = p[i], b = p[(i + 1) % n];
    const t = norm(sub(b, a));
    const nrm = [-t[1], t[0]];
    lines.push({ p: addv(a, nrm, d), t });
  }
  const out = [];
  for (let i = 0; i < n; i++) {
    const L1 = lines[(i - 1 + n) % n], L2 = lines[i];
    const den = L1.t[0] * L2.t[1] - L1.t[1] * L2.t[0];
    if (Math.abs(den) < 1e-9) { out.push(L2.p); continue; }
    const w = sub(L2.p, L1.p);
    const s = (w[0] * L2.t[1] - w[1] * L2.t[0]) / den;
    out.push(addv(L1.p, L1.t, s));
  }
  return out;
}

function clipLine(poly, nrm, c) {
  const hits = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const da = dot(a, nrm) - c, db = dot(b, nrm) - c;
    if ((da <= 0 && db > 0) || (da > 0 && db <= 0)) {
      const t = da / (da - db);
      hits.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return hits.length >= 2 ? hits.slice(0, 2) : null;
}

function bezier(p0, p1, p2, p3, n) {
  const out = [];
  for (let i = 1; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push([
      u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
    ]);
  }
  return out;
}

/**
 * @param poly    field boundary (convex), metres
 * @param width   working width, metres
 * @param angle   swath heading in degrees
 * @param passes  headland passes
 * @param speed   working speed, km/h
 */
export function planRoute(poly, { width = 6, angle = 30, passes = 2, speed = 8, turnSeconds = 22 } = {}) {
  const field = ccw(poly);
  const head = inset(field, width * passes);
  const a = (angle * Math.PI) / 180;
  const u = [Math.cos(a), Math.sin(a)];
  const nrm = [-u[1], u[0]];
  let mn = Infinity, mx = -Infinity;
  for (const p of head) { const d = dot(p, nrm); mn = Math.min(mn, d); mx = Math.max(mx, d); }

  const swaths = [];
  for (let c = mn + width / 2; c < mx; c += width) {
    const h = clipLine(head, nrm, c);
    if (!h) continue;
    let [p0, p1] = h;
    if (dot(p0, u) > dot(p1, u)) [p0, p1] = [p1, p0];
    if (swaths.length % 2) [p0, p1] = [p1, p0];
    if (len(sub(p1, p0)) > width * 0.5) swaths.push([p0, p1]);
  }

  // stitch into one route; `work` marks productive distance
  const route = [];
  let workLen = 0, turnLen = 0;
  const push = (p, work) => {
    const last = route[route.length - 1];
    if (last) { const l = len(sub(p, last.p)); if (work) workLen += l; else turnLen += l; }
    route.push({ p, work });
  };
  swaths.forEach(([p0, p1], k) => {
    if (k > 0) {
      const prev = swaths[k - 1];
      const dir = norm(sub(prev[1], prev[0]));
      const ext = width * 0.85;
      const k1 = ext + Math.max(0, dot(sub(p0, prev[1]), dir));
      const k2 = ext + Math.max(0, dot(sub(prev[1], p0), dir));
      for (const q of bezier(prev[1], addv(prev[1], dir, k1), addv(p0, dir, k2), p0, 14)) push(q, false);
    } else push(p0, false);
    push(p1, true);
  });

  // finish with the headland, outer passes last
  const loops = [];
  for (let i = passes - 1; i >= 0; i--) loops.push(inset(field, width * (i + 0.5)));
  for (const loop of loops) {
    const last = route[route.length - 1].p;
    let best = 0, bd = Infinity;
    loop.forEach((q, i) => { const dd = len(sub(q, last)); if (dd < bd) { bd = dd; best = i; } });
    push(loop[best], false);
    for (let j = 1; j <= loop.length; j++) push(loop[(best + j) % loop.length], true);
  }

  const total = workLen + turnLen;
  const mps = (speed * 1000) / 3600;
  const turns = Math.max(0, swaths.length - 1);
  const seconds = total / mps + turns * turnSeconds;
  return {
    field, head, swaths, route, loops,
    stats: {
      areaHa: area(field) / 10000,
      swaths: swaths.length,
      turns,
      km: total / 1000,
      seconds,
      efficiency: (workLen / mps) / seconds,
    },
  };
}

export function optimiseAngle(poly, opts) {
  let best = { angle: 0, seconds: Infinity };
  for (let a = 0; a < 180; a += 1) {
    const s = planRoute(poly, { ...opts, angle: a }).stats.seconds;
    if (s < best.seconds) best = { angle: a, seconds: s };
  }
  return best.angle;
}
