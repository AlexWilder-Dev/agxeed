import * as THREE from 'three';
import { Stage } from './gl/stage.js';
import { AgBot, PART } from './gl/agbot.js';
import { gridMaterial, buildShadow, col } from './gl/materials.js';
import { Lidar } from './gl/lidar.js';
import { Mission } from './gl/mission.js';
import { optimiseAngle } from './gl/plan.js';
import { Soil } from './gl/soil.js';
import { buildPhantomCab, GaugeDim, buildLightCones } from './gl/extras.js';
import { Director } from './director.js';
import { Labels } from './ui/labels.js';
import { buildDial } from './ui/dial.js';
import { Fleet } from './ui/fleet.js';
import { clamp, damp, range, easeInOut, easeOut, smooth, lerp, mm, prefersReducedMotion, isTouch } from './core/util.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const NS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs, parent) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
};
/** yield to the browser: paint and input first, then carry on */
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
const idle = () => new Promise((r) => (window.requestIdleCallback ? requestIdleCallback(() => r(), { timeout: 500 }) : setTimeout(r, 40)));

const REDUCED = prefersReducedMotion();
const TOUCH = isTouch();

/* ================================================================== boot */
async function boot() {
  // always open at the top so the intro plays
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  window.scrollTo(0, 0);
  // the page is already painted (no loader); build only what the first screen needs
  await nextFrame();
  const stage = new Stage($('#gl'));
  await nextFrame();
  const bot = new AgBot('t2-5');
  await nextFrame();
  const phantom = buildPhantomCab();
  const gaugeDim = new GaugeDim(bot);
  const cones = buildLightCones(bot);
  start({ stage, bot, phantom, gaugeDim, cones });
}

/* ================================================================== app */
function start({ stage, bot, phantom, gaugeDim, cones }) {
  const scene = stage.scene;
  const grid = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2), gridMaterial());
  grid.renderOrder = 0;
  grid.frustumCulled = false;
  scene.add(grid);
  const shadow = buildShadow();
  const rig = new THREE.Group();
  rig.add(shadow, bot.group, phantom.group, gaugeDim.lines, cones.mesh);
  scene.add(rig);
  const rowDay = col('#7f9a6a'), rowNight = col('#9fb3d8');

  const director = new Director();
  const labels = new Labels($('#labels'));
  const overlay = $('#overlay');
  const narrow = () => innerWidth < 860;
  const S = {};
  const tmp = new THREE.Vector3();
  const ndc = new THREE.Vector3();
  const proj = (p, w, h) => { ndc.copy(p).project(stage.camera); return [(ndc.x * 0.5 + 0.5) * w, (-ndc.y * 0.5 + 0.5) * h, ndc.z]; };
  const tag = (text, cls, pos, op) => labels.add({ cls: `lbl--tag ${cls}`, html: `<span>${text}</span>`, pos, op });

  /* ---------------- input: parallax + idle detection ---------------- */
  const ptr = { x: 0, y: 0, tx: 0, ty: 0 };
  // GPU devices treat the 4 s intro as active; GPU-less devices go quiet straight after the first frames
  let lastInput = stage.lowPower ? -1e9 : performance.now() + 4000;
  const touched = () => (lastInput = performance.now());
  if (!TOUCH) window.addEventListener('pointermove', (e) => { ptr.tx = (e.clientX / innerWidth) * 2 - 1; ptr.ty = (e.clientY / innerHeight) * 2 - 1; touched(); }, { passive: true });
  for (const ev of ['scroll', 'wheel', 'keydown', 'pointerdown', 'touchstart']) window.addEventListener(ev, touched, { passive: true });

  /* ---------------- scroll → s ---------------- */
  const sheets = $$('.sheet');
  let tops = [], heights = [], vh = innerHeight;
  const measure = () => {
    vh = innerHeight;
    tops = sheets.map((el) => el.getBoundingClientRect().top + scrollY);
    heights = sheets.map((el) => el.offsetHeight);
  };
  measure();
  window.addEventListener('resize', measure);
  const toS = (y) => {
    for (let i = sheets.length - 1; i >= 0; i--) {
      if (y >= tops[i] || i === 0) {
        const pin = Math.max(1, heights[i] - vh);
        const yy = y - tops[i];
        if (yy <= pin) return i + 0.8 * clamp(yy / pin);
        return i + 0.8 + 0.2 * clamp((yy - pin) / vh);
      }
    }
    return 0;
  };
  const pinP = (i, y) => clamp((y - tops[i]) / Math.max(1, heights[i] - vh));

  /* ---------------- nav, reveals, counters ---------------- */
  const navLinks = $$('.nav__links a');
  let curSheet = -1;
  const setSheet = (i) => {
    if (i === curSheet) return;
    curSheet = i;
    navLinks.forEach((a) => a.classList.toggle('is-current', a.getAttribute('href') === `#${sheets[i].id}`));
  };
  const atEls = sheets.map((el) => $$('[data-at]', el).map((e) => ({ e, at: parseFloat(e.dataset.at), on: false })));
  const activeState = sheets.map(() => false);
  const statsEl = $('.stats');
  const counters = $$('[data-count]');
  let countersDone = false;
  const runCounters = () => {
    countersDone = true;
    const t0 = performance.now();
    const step = () => {
      const k = easeOut(clamp((performance.now() - t0) / 1600));
      for (const c of counters) {
        const v = Math.round(parseFloat(c.dataset.count) * k);
        c.textContent = c.hasAttribute('data-sep') ? v.toLocaleString('en-GB') : v;
      }
      if (k < 1) requestAnimationFrame(step);
    };
    step();
  };
  let scrolled = false;

  /* ---------------- what's inside: list + numbered markers ---------------- */
  let hoverHid = -1;
  const bomRows = $$('.bom__list li');
  const setHover = (hid) => {
    hoverHid = hid;
    bomRows.forEach((li) => li.classList.toggle('is-on', +li.dataset.part === hid));
  };
  bomRows.forEach((li) => {
    li.addEventListener('pointerenter', () => setHover(+li.dataset.part));
    li.addEventListener('pointerleave', () => setHover(-1));
  });
  const V = bot.V;
  const xsF = (V.tank.x0 + V.tank.x1) / 2;
  const balloonDefs = [
    [PART.ENGINE, 'engine'], [PART.HOOD, 'housing'], [PART.TANK, 'tank'], [PART.TRACKS, 'trackR'],
    [PART.AXLES, 'axles', new THREE.Vector3(0.62, V.axleY, -0.75)], [PART.LINKAGE, 'hitchR'],
    [PART.LIDAR, 'sensorsF', new THREE.Vector3(xsF, V.sensorY + 0.14, V.sensorS)],
    [PART.CAMERA, 'sensorsF', new THREE.Vector3(xsF + 0.02, V.sensorY - 0.09, 0)],
    [PART.VCU, 'vcu'], [PART.TCU, 'tcu'], [PART.SAFETY, 'bumperF'], [PART.CONNECT, 'top'],
  ];
  const leaderG = svgEl('g', {}, overlay);
  const center = new THREE.Vector3();
  const balloons = balloonDefs.map(([hid, key, local]) => {
    const item = labels.add({ cls: 'lbl--balloon', html: `<span>${String(hid).padStart(2, '0')}</span>`, pos: (v) => bot.anchor(key, local, v), op: () => S.balloons });
    item.el.style.pointerEvents = 'auto';
    item.el.addEventListener('pointerenter', () => setHover(hid));
    item.el.addEventListener('pointerleave', () => setHover(-1));
    const line = svgEl('line', { class: 'leader' }, leaderG);
    const dot = svgEl('circle', { r: 2.5, fill: '#61b364' }, leaderG);
    return { hid, key, local, item, line, dot, on: false };
  });

  /* ---------------- hero: track width + feature notes ---------------- */
  const gaugeLbl = labels.add({ cls: 'lbl--dim', html: '<span><small>Adjustable track width</small><b>2&thinsp;250</b> mm</span>', pos: (v) => v.copy(gaugeDim.label).applyMatrix4(rig.matrixWorld), op: () => S.heroUi });
  const gaugeNum = $('b', gaugeLbl.el);
  let gaugeTxt = '';
  const calloutG = svgEl('g', {}, overlay);
  const callouts = [
    { title: 'Lidar detection', sub: 'Sees the field', key: 'sensorsF', at: new THREE.Vector3(xsF, V.sensorY + 0.15, V.sensorS), dx: 70, dy: -62 },
    { title: 'Diesel-electric drive', sub: 'Up to 20 h per tank', key: 'housing', at: new THREE.Vector3(V.hood.x0 + 0.9, V.hood.y1, 0.25), dx: -12, dy: -138 },
    { title: 'Soil-saving rubber tracks', sub: 'Less compaction', key: 'trackR', at: new THREE.Vector3(V.C + V.R * 0.55, V.R * 0.3, V.gauge / 2 + V.tw / 2), dx: 34, dy: 78 },
  ].map((c) => {
    c.path = svgEl('path', { class: 'leader leader--note', pathLength: 1, 'stroke-dasharray': 1, 'stroke-dashoffset': 1 }, calloutG);
    c.dot = svgEl('circle', { r: 3.5, class: 'leader-dot' }, calloutG);
    c.el = document.createElement('div');
    c.el.className = 'lbl lbl--note';
    c.el.innerHTML = `<span><small>${c.sub}</small>${c.title}</span>`;
    $('#labels').appendChild(c.el);
    return c;
  });
  let notesShown = true;

  /* ---------------- why autonomy: the cab that isn't needed ---------------- */
  labels.add({ cls: 'lbl--pill', html: '<span><i>&#10003;</i>No cab, seat or steering wheel needed</span>', pos: (v) => v.set(-0.27, 3.95, 0).applyMatrix4(rig.matrixWorld), op: () => S.cabNote });

  /* ---------------- dial (night) ---------------- */
  const dialUpdate = buildDial($('.dial'), $('[data-dial="h"]'));

  /* ================================================================ */
  /* Sections further down are built after the first paint, in idle  */
  /* time, one small piece at a time, or at once if you jump to them. */
  /* ================================================================ */
  const M = { lidar: null, mission: null, soil: null, fleet: null };
  const attach = {
    lidar(l) {
      scene.add(l.group);
      tag('Stop', 'red', l.zoneAnchors.stop, () => S.zones * S.lidar);
      tag('Slow down', 'amber', l.zoneAnchors.slow, () => S.zones * S.lidar);
      tag('Monitor', 'green', l.zoneAnchors.monitor, () => S.zones * S.lidar);
      tag('Front camera', 'plain', new THREE.Vector3(8.1, 3.05, 0), () => S.cams * (1 - S.zones));
      tag('Rear camera', 'plain', new THREE.Vector3(-6.6, 2.0, 0), () => S.cams * (1 - S.zones));
      labels.add({ cls: 'lbl--detect', html: '<span>Obstacle ahead &middot; slowing down</span>', pos: new THREE.Vector3(l.person.x, 1.95, l.person.z), op: () => S.detect * S.lidar });
    },
    mission(m) {
      scene.add(m.group);
      for (const e of m.edgeLabels) tag(`${Math.round(e.len)} m`, 'bare', e.pos, () => S.mission * range(S.boundary, 0.7, 1));
      labels.add({ cls: 'lbl--marker', html: '<span></span><em>AgBot at work</em>', pos: (v) => v.set(rig.position.x, 0, rig.position.z), op: () => S.mission * S.botMix * range(m.plotT, 0.6, 1) });
      initPlanner(m);
    },
    soil(sl) {
      scene.add(sl.group);
      const soilOp = () => S.soil * range(S.soilDraw, 0.2, 0.7);
      labels.add({ cls: 'lbl--head good', html: '<span><b>AgBot rubber track</b>2.4 m contact &middot; 37 kPa</span>', pos: new THREE.Vector3(0, sl.dimY, 0), op: soilOp });
      labels.add({ cls: 'lbl--head bad', html: '<span><b>Conventional tyre</b>0.55 m contact &middot; 160 kPa</span>', pos: new THREE.Vector3(sl.tyreX, sl.dimY, 0), op: soilOp });
      tag('Topsoil', 'bare right', new THREE.Vector3(sl.rulerX + 0.2, -0.15, 0), soilOp);
      tag('Subsoil', 'bare right', new THREE.Vector3(sl.rulerX + 0.2, -0.82, 0), soilOp);
      tag('50 kPa at 50 cm', 'amber', new THREE.Vector3(2.45, -0.5, 0), soilOp);
      for (let k = 1; k <= 2; k++) tag(`${k} m`, 'bare right', new THREE.Vector3(sl.rulerX + 0.22, -k, 0), soilOp);
      const seen = new Set();
      for (const l of sl.labels) {
        const key = `${l.key}${l.level}`;
        if (seen.has(key)) continue;
        seen.add(key);
        labels.add({ cls: `lbl--soil t${l.tint}`, html: `<span>${l.level} kPa</span>`, pos: l.pos, op: () => S.soil * range(S.soilDraw, 0.75, 1) });
      }
      $('[data-soil="tyre"]').textContent = Math.round(sl.at50.tyre);
      $('[data-soil="track"]').textContent = Math.round(sl.at50.track);
    },
    fleet() {},
  };
  const create = {
    lidar: () => new Lidar({ sync: false, ...(stage.lowPower ? { channels: 26, steps: 800 } : {}) }),
    mission: () => new Mission(),
    soil: () => new Soil(),
    fleet: () => new Fleet($$('.card'), { lazy: true }),
  };
  const finish = {
    lidar: (l) => l.complete(),
    fleet: (f) => f.buildAll(),
  };
  const finishAsync = {
    lidar: (l) => l.completeAsync(idle),
    fleet: (f) => f.buildAsync(idle),
  };
  /** make a section's scene exist (and be complete) right now */
  const ensure = (name) => {
    if (!M[name]) {
      M[name] = create[name]();
      attach[name](M[name]);
    }
    finish[name]?.(M[name]);
    return M[name];
  };
  // background queue, nearest sections first
  (async () => {
    // keep the first seconds quiet: start on the first interaction, or after 5 s
    await new Promise((r) => {
      const go = () => { for (const ev of ['scroll', 'wheel', 'pointermove', 'pointerdown', 'keydown', 'touchstart']) removeEventListener(ev, go); r(); };
      for (const ev of ['scroll', 'wheel', 'pointermove', 'pointerdown', 'keydown', 'touchstart']) addEventListener(ev, go, { passive: true, once: true });
      setTimeout(go, 5000);
    });
    await idle();
    for (const name of ['lidar', 'mission', 'soil', 'fleet']) {
      await idle();
      if (!M[name]) {
        M[name] = create[name]();
        attach[name](M[name]);
      }
      if (finishAsync[name]) await finishAsync[name](M[name]);
      const obj = M[name].group;
      if (obj) await stage.precompile(obj);
    }
    await idle();
    stage.ensurePost();
  })();

  /* ---------------- route planner (wired when the mission exists) ---------------- */
  function initPlanner(mission) {
    const out = { width: $('[data-out="width"]'), angle: $('[data-out="angle"]') };
    const ctl = { width: $('[data-ctl="width"]'), angle: $('[data-ctl="angle"]') };
    const rd = Object.fromEntries($$('[data-r]').map((e) => [e.dataset.r, e]));
    const fmtTime = (s) => { const t = Math.round(s / 60), h = Math.floor(t / 60), m = t % 60; return `${h} h ${String(m).padStart(2, '0')}`; };
    const showStats = (st, flash) => {
      const set = (k, v) => { if (rd[k].textContent !== v) { rd[k].textContent = v; if (flash) { rd[k].classList.remove('flash'); void rd[k].offsetWidth; rd[k].classList.add('flash'); } } };
      set('area', `${st.areaHa.toFixed(1)} ha`);
      set('swaths', String(st.swaths));
      set('km', `${st.km.toFixed(1)} km`);
      set('time', fmtTime(st.seconds));
      set('eff', `${Math.round(st.efficiency * 100)}%`);
      rd.effbar.style.width = `${(st.efficiency * 100).toFixed(1)}%`;
    };
    const syncCtl = () => {
      for (const k of ['width', 'angle']) {
        const i = ctl[k];
        i.style.setProperty('--fill', `${((i.value - i.min) / (i.max - i.min)) * 100}%`);
      }
      out.width.innerHTML = `${(+ctl.width.value).toFixed(1)}&nbsp;m`;
      out.angle.innerHTML = `${ctl.angle.value}&deg;`;
    };
    const replan = (flash = true) => {
      const st = mission.replan({ width: +ctl.width.value, angle: +ctl.angle.value }, { replot: false });
      mission.plotT = 1;
      mission.driveT = 0;
      syncCtl();
      showStats(st, flash);
    };
    for (const k of ['width', 'angle']) ctl[k].addEventListener('input', () => replan(true));
    syncCtl();
    showStats(mission.plan.stats, false);
    let optAnim = null;
    $('[data-optimise]').addEventListener('click', () => {
      const from = +ctl.angle.value;
      const best = optimiseAngle(mission.poly, { width: +ctl.width.value });
      const delta = best - from;
      if (Math.abs(delta) < 1) { replan(true); return; }
      const t0 = performance.now();
      cancelAnimationFrame(optAnim);
      const stepA = () => {
        const k = easeInOut(clamp((performance.now() - t0) / 1100));
        ctl.angle.value = Math.round(from + delta * k);
        replan(k >= 1);
        if (k < 1) optAnim = requestAnimationFrame(stepA);
      };
      stepA();
    });
  }

  /* ---------------- drag to rotate ---------------- */
  let drag = null, dragAz = 0, dragEl = 0, lastDrag = 0;
  const canDrag = () => !TOUCH && (curSheet === 0 || curSheet === 2 || curSheet === sheets.length - 1);
  window.addEventListener('pointerdown', (e) => {
    if (!canDrag() || e.button !== 0) return;
    if (e.target.closest('a, button, input, label, .interactive, .lbl, .nav, .footer')) return;
    drag = { x: e.clientX, y: e.clientY };
  });
  window.addEventListener('pointermove', (e) => {
    if (!drag) return;
    dragAz += (e.clientX - drag.x) * 0.28;
    dragEl = clamp(dragEl + (e.clientY - drag.y) * 0.12, -14, 40);
    drag.x = e.clientX;
    drag.y = e.clientY;
    lastDrag = performance.now();
  });
  const endDrag = () => { drag = null; };
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);

  /* ---------------- loop state ---------------- */
  const introStart = performance.now();
  let gaugeT = 0, gauge = V.gauge;
  let lastT = performance.now(), clock = 0;
  let perfN = 0, perfAcc = 0;
  let shown = false;
  let drawn = 0;
  const footer = $('.footer');
  const gKeys = [[0, 2.25], [0.12, 2.25], [0.32, 3.2], [0.47, 3.2], [0.7, 1.9], [0.85, 1.9], [1, 2.25]];
  const gaugeAt = (c) => {
    for (let i = 0; i < gKeys.length - 1; i++) if (c <= gKeys[i + 1][0]) return lerp(gKeys[i][1], gKeys[i + 1][1], smooth((c - gKeys[i][0]) / (gKeys[i + 1][0] - gKeys[i][0])));
    return 2.25;
  };
  director.snap(toS(scrollY));
  const inkMats = [phantom.mat, gaugeDim.mat];
  const NEED = [['lidar', 2.4], ['mission', 3.35], ['soil', 4.35], ['fleet', 6.35]];

  /* ================================================================ frame */
  function frame(now) {
    requestAnimationFrame(frame);
    // pace: full rate while someone is interacting, 30 fps when idle, 20 fps without a GPU
    const idleFor = now - lastInput;
    const minGap = stage.lowPower ? 48 : idleFor > 6000 ? 31 : 0;
    if (now - lastT < minGap) return;
    // without a GPU, stop drawing once the page is at rest; any input wakes it
    if (stage.lowPower && drawn > 2 && idleFor > 1500 && director.settled()) { lastT = now; return; }
    const dt = Math.min(0.1, (now - lastT) / 1000);
    const interval = now - lastT;
    lastT = now;
    clock += dt;

    /* ---- reads first (no layout is forced after this point) ---- */
    const w = innerWidth, h = innerHeight;
    const y = scrollY;
    const s = toS(y);
    const covered = footer.getBoundingClientRect().top <= 0;
    const fleetOn = s > 6.86 && s < 7.98;
    if (fleetOn) M.fleet?.measure(true);

    // make sure a section's scene exists before it scrolls into view
    for (const [name, at] of NEED) if (s > at && !(M[name] && (name !== 'lidar' || M.lidar.ready) && (name !== 'fleet' || M.fleet.ready))) ensure(name);
    if (s > 5.6) stage.ensurePost();

    const introT = REDUCED ? 99 : (now - introStart) / 1000;
    const d = director.update(s, dt, narrow());
    Object.assign(S, d);

    /* ---- page state ---- */
    setSheet(clamp(Math.floor(s + 0.2), 0, sheets.length - 1));
    if ((y > 24) !== scrolled) { scrolled = y > 24; document.body.classList.toggle('is-scrolled', scrolled); }
    for (let i = 0; i < sheets.length; i++) {
      const active = s > i - 0.15 && s < i + 0.94;
      if (active !== activeState[i]) { activeState[i] = active; sheets[i].classList.toggle('is-active', active); }
      if (!active && !atEls[i].some((a) => a.on)) continue;
      const p = pinP(i, y);
      for (const a of atEls[i]) {
        const on = active && p >= a.at;
        if (on !== a.on) { a.on = on; a.e.classList.toggle('on', on); }
      }
    }
    if (!countersDone && statsEl.classList.contains('on')) runCounters();
    if (covered) return; // the footer covers the scene: nothing to draw

    // intro: sketch, then solid
    const still = REDUCED || stage.lowPower;
    const draw = still ? 1.12 : easeInOut(range(introT, 0.2, 3.0)) * 1.12;
    const gridReveal = still ? 1 : easeOut(range(introT, 0, 1.8));
    S.heroUi = d.heroUi * (still ? 1 : range(introT, 2.8, 3.6));

    // day / night
    stage.setDark(d.dark);
    bot.setTheme(d.dark, stage.ink);
    for (const m of inkMats) m.uniforms.uC0.value.copy(stage.ink);

    // camera
    const plan = clamp(range(d.el, 60, 85));
    if (!drag) {
      const idleDrag = now - lastDrag > 1400;
      const rate = canDrag() ? (idleDrag ? 0.35 : 0) : 3;
      dragAz = damp(dragAz, 0, rate, dt);
      dragEl = damp(dragEl, 0, rate, dt);
    }
    ptr.x = damp(ptr.x, ptr.tx, 4, dt);
    ptr.y = damp(ptr.y, ptr.ty, 4, dt);
    const free = 1 - plan;
    Object.assign(stage.rig, {
      az: d.az + (dragAz + ptr.x * 3) * free,
      el: clamp(d.el + (dragEl - ptr.y * 1.5) * free, -2, 89.6),
      r: d.r, tx: d.tx, ty: d.ty, tz: 0, fov: d.fov, sx: d.sx, sy: d.sy,
    });
    stage.applyRig();

    // machine
    bot.setProgress(draw);
    bot.setExplode(d.explode);
    if (s < 0.95) {
      gaugeT += dt;
      gauge = still ? 2.25 : gaugeAt((gaugeT % 9) / 9);
    } else gauge = damp(gauge, V.gauge, 3, dt);
    bot.setGauge(gauge);
    if (S.heroUi > 0.004) {
      gaugeDim.update(gauge);
      const g = mm(gauge * 1000);
      if (g !== gaugeTxt) { gaugeNum.textContent = g; gaugeTxt = g; }
    }
    gaugeDim.set(S.heroUi);
    const hiOn = hoverHid > 0 && d.explode > 0.3 ? 1 : 0;
    S.hiAmt = damp(S.hiAmt ?? 0, hiOn, 10, dt);
    if (hiOn) S.hiPart = hoverHid;
    bot.setHighlight(S.hiPart ?? -1, S.hiAmt, S.hiAmt * 0.85);
    const pulse = 0.5 + 0.5 * Math.sin(clock * 3.2);
    bot.setGlow(1 + d.night * (0.6 + pulse * 0.8));
    bot.setOpacity(d.bot);
    const speed = d.drive * 1.7;
    bot.drive(dt, speed);
    grid.material.uniforms.uOffset.value.x += speed * dt;
    shadow.material.opacity = d.shadow * d.bot * clamp((draw - 0.6) * 2) * (1 - 0.55 * d.dark);
    shadow.visible = shadow.material.opacity > 0.003;

    // the cab that isn't needed
    phantom.mat.uniforms.uProgress.value = d.cab;
    phantom.mat.uniforms.uOpacity.value = clamp(d.cab * 4) * 0.7;
    phantom.group.visible = d.cab > 0.002;

    // ground
    const gm = grid.material.uniforms;
    gm.uOpacity.value = d.grid;
    gm.uRows.value = d.rows;
    gm.uReveal.value = gridReveal;
    gm.uRadius.value = clamp(d.r * 1.25, 16, 2600);
    gm.uCenter.value.set(d.tx, 0);
    gm.uColor.value.copy(stage.ink);
    gm.uRowColor.value.copy(rowDay).lerp(rowNight, d.dark);

    // safety
    if (M.lidar) {
      M.lidar.set({ opacity: d.lidar, zones: d.zones, detect: d.detect, cams: d.cams, reveal: d.reveal });
      if (d.lidar > 0.002) M.lidar.update(dt * (REDUCED ? 0.3 : 1), stage.dpr);
    }

    // TraXwise
    if (M.mission) {
      const pose = M.mission.update(dt, { active: s > 3.92 && s < 4.92, boundary: d.boundary, opacity: d.mission, instant: stage.lowPower });
      rig.position.set(pose.x * d.botMix, 0, pose.z * d.botMix);
      rig.rotation.y = pose.heading * d.botMix;
    }
    rig.scale.setScalar(1 + d.botMix * 1.2);
    rig.updateMatrixWorld();

    // soil
    M.soil?.set({ opacity: d.soil, draw: d.soilDraw, stipple: d.stipple, dpr: stage.dpr });

    // night shift
    cones.mat.uniforms.uOpacity.value = d.night * (0.3 + pulse * 0.05);
    cones.mesh.visible = d.night > 0.01;
    if (d.dark > 0.001) dialUpdate(pinP(6, y));

    // labels, notes and numbered markers
    labels.update(stage.camera, w, h);
    const noteOp = narrow() ? 0 : S.heroUi;
    if (noteOp > 0.004) {
      const k = Math.min(1, w / 1440);
      for (const c of callouts) {
        bot.anchor(c.key, c.at, tmp);
        const [ax, ay] = proj(tmp, w, h);
        const ex = ax + c.dx * k, ey = ay + c.dy * k, sh = 22;
        c.path.setAttribute('d', `M ${ax.toFixed(1)} ${ay.toFixed(1)} L ${ex.toFixed(1)} ${ey.toFixed(1)} L ${(ex + sh).toFixed(1)} ${ey.toFixed(1)}`);
        c.path.setAttribute('stroke-dashoffset', (1 - clamp(noteOp * 1.6)).toFixed(3));
        c.dot.setAttribute('cx', ax.toFixed(1));
        c.dot.setAttribute('cy', ay.toFixed(1));
        c.el.style.transform = `translate3d(${(ex + sh + 8).toFixed(1)}px, ${ey.toFixed(1)}px, 0)`;
        c.el.style.opacity = clamp((noteOp - 0.4) * 1.7).toFixed(3);
      }
      if (!notesShown) { calloutG.setAttribute('opacity', '1'); notesShown = true; }
    } else if (notesShown) {
      calloutG.setAttribute('opacity', '0');
      for (const c of callouts) c.el.style.opacity = 0;
      notesShown = false;
    }
    if (S.balloons > 0.004) {
      bot.group.updateMatrixWorld();
      const [cx, cy] = proj(center.set(0, 1.4, 0), w, h);
      for (const b of balloons) {
        bot.anchor(b.key, b.local, tmp);
        const [ax, ay] = proj(tmp, w, h);
        let dx = ax - cx, dy = ay - cy;
        const L = Math.hypot(dx, dy) || 1;
        dx /= L; dy /= L;
        const bx = ax + dx * 64, by = ay + dy * 64;
        b.item.el.style.transform = `translate3d(${bx.toFixed(1)}px, ${by.toFixed(1)}px, 0)`;
        b.line.setAttribute('x1', ax.toFixed(1)); b.line.setAttribute('y1', ay.toFixed(1));
        b.line.setAttribute('x2', (bx - dx * 13).toFixed(1)); b.line.setAttribute('y2', (by - dy * 13).toFixed(1));
        b.dot.setAttribute('cx', ax.toFixed(1)); b.dot.setAttribute('cy', ay.toFixed(1));
        const on = b.hid === hoverHid;
        if (on !== b.on) { b.on = on; b.line.classList.toggle('is-on', on); b.item.el.classList.toggle('is-on', on); }
      }
      leaderG.setAttribute('opacity', S.balloons.toFixed(3));
    } else leaderG.setAttribute('opacity', '0');

    stage.render(clock);
    drawn++;
    M.fleet?.render(stage.renderer, dt, fleetOn, stage.lowPower);
    if (!shown) { shown = true; document.documentElement.classList.add('gl-on'); }

    // adaptive resolution: if full-rate frames keep running long, step the resolution down
    if (minGap === 0) {
      perfAcc += interval;
      if (++perfN === 90) {
        if (perfAcc / perfN > 1000 / 40) stage.degrade();
        perfN = 0;
        perfAcc = 0;
      }
    } else perfN = perfAcc = 0;
  }
  // compile the first screen's shaders in their own task, then start drawing
  stage.applyRig();
  stage.precompile(scene).then(() => requestAnimationFrame(frame));

  /* ---------------- presenter mode: ← / → glide between each section's key moment ---------------- */
  const KEY_S = [0.02, 1.5, 2.5, 3.72, 4.42, 5.5, 6.55, 7.42, 8.45];
  const yForS = (sv) => {
    const i = Math.floor(sv), f = sv - i;
    const pin = Math.max(1, heights[i] - vh);
    return f <= 0.8 ? tops[i] + pin * (f / 0.8) : tops[i] + pin + vh * ((f - 0.8) / 0.2);
  };
  let glide = null;
  const glideTo = (y) => {
    const y0 = scrollY, t0 = performance.now(), dur = REDUCED ? 1 : clamp(Math.abs(y - y0) / 2.2, 900, 2200);
    cancelAnimationFrame(glide);
    const stepG = () => {
      const k = easeInOut(clamp((performance.now() - t0) / dur));
      window.scrollTo(0, y0 + (y - y0) * k);
      if (k < 1) glide = requestAnimationFrame(stepG);
    };
    stepG();
  };
  window.addEventListener('wheel', () => cancelAnimationFrame(glide), { passive: true });
  window.addEventListener('touchstart', () => cancelAnimationFrame(glide), { passive: true });
  window.addEventListener('keydown', (e) => {
    if (e.target.closest && e.target.closest('input, textarea, select')) return;
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const s = toS(scrollY);
    const next = e.key === 'ArrowRight' ? KEY_S.find((k) => k > s + 0.05) : [...KEY_S].reverse().find((k) => k < s - 0.05);
    if (next !== undefined) glideTo(yForS(next));
  });
  $$('a[href^="#"]').forEach((a) => a.addEventListener('click', (e) => {
    const id = a.getAttribute('href').slice(1);
    const idx = id === 'top' ? 0 : sheets.findIndex((el) => el.id === id);
    if (idx < 0) return;
    e.preventDefault();
    glideTo(idx === 0 ? 0 : yForS(KEY_S[idx]));
  }));

  window.__agx = { stage, director, bot, M, S };
}

boot().catch((err) => console.error(err));
