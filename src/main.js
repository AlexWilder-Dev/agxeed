import * as THREE from 'three';
import { Stage } from './gl/stage.js';
import { AgBot, PART } from './gl/agbot.js';
import { gridMaterial } from './gl/materials.js';
import { Lidar } from './gl/lidar.js';
import { Mission } from './gl/mission.js';
import { optimiseAngle } from './gl/plan.js';
import { Soil } from './gl/soil.js';
import { buildPhantomCab, buildGuides, buildTurntable, GaugeDim, buildLightCones } from './gl/extras.js';
import { Director } from './director.js';
import { Labels } from './ui/labels.js';
import { Cursor } from './ui/cursor.js';
import { scramble } from './ui/scramble.js';
import { buildDial } from './ui/dial.js';
import { Fleet } from './ui/fleet.js';
import { clamp, damp, range, easeInOut, easeOut, smooth, lerp, mm, prefersReducedMotion, isTouch } from './core/util.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const tick = () => new Promise((r) => setTimeout(r, 16));
const NS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs, parent) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
};

const REDUCED = prefersReducedMotion();
const TOUCH = isTouch();
const TODAY = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).toUpperCase();

/* ================================================================== loader */
const loader = $('.loader');
const loadUi = { target: 0, shown: 0, pct: $('.loader__pct'), bar: $('.loader__bar'), step: $('[data-loader-step]') };
function setLoad(p, step) {
  loadUi.target = p;
  if (step) loadUi.step.textContent = step;
}
(function loaderLoop() {
  loadUi.shown += (loadUi.target - loadUi.shown) * 0.12;
  if (loadUi.target - loadUi.shown < 0.002) loadUi.shown = loadUi.target;
  loadUi.pct.textContent = String(Math.round(loadUi.shown * 100)).padStart(3, '0');
  loadUi.bar.style.setProperty('--p', loadUi.shown.toFixed(3));
  if (!loader.classList.contains('is-done')) requestAnimationFrame(loaderLoop);
})();

/* ================================================================== boot */
async function boot() {
  // a drawing set is read from sheet 00: always start at the top so the intro plays
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  window.scrollTo(0, 0);
  requestAnimationFrame(() => loader.style.setProperty('--lx', 1));
  const fonts = Promise.race([document.fonts ? document.fonts.ready : Promise.resolve(), new Promise((r) => setTimeout(r, 2000))]);
  setLoad(0.08, 'Initialising plotter');
  await tick();
  const stage = new Stage($('#gl'));
  setLoad(0.22, 'Drafting AgBot T2');
  await tick();
  const bot = new AgBot('t2-5');
  const phantom = buildPhantomCab();
  const guides = buildGuides(bot);
  const table = buildTurntable();
  const gaugeDim = new GaugeDim(bot);
  const cones = buildLightCones(bot);
  setLoad(0.42, 'Ray-casting lidar');
  await tick();
  const lidar = new Lidar();
  setLoad(0.62, 'Solving soil stress');
  await tick();
  const soil = new Soil();
  setLoad(0.76, 'Planning coverage route');
  await tick();
  const mission = new Mission();
  setLoad(0.88, 'Drafting product range');
  await tick();
  const fleet = new Fleet($$('.card'));
  await fonts;
  setLoad(1, 'Drawing set ready');
  await new Promise((r) => setTimeout(r, REDUCED ? 100 : 650));
  start({ stage, bot, phantom, guides, table, gaugeDim, cones, lidar, soil, mission, fleet });
}

/* ================================================================== app */
function start(W) {
  const { stage, bot, phantom, guides, table, gaugeDim, cones, lidar, soil, mission, fleet } = W;
  const scene = stage.scene;

  const grid = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2), gridMaterial());
  grid.renderOrder = 0;
  grid.frustumCulled = false;
  scene.add(grid);
  scene.add(guides.lines, table.lines, lidar.group, mission.group, soil.group);
  const rig = new THREE.Group();
  rig.add(bot.group, phantom.group, gaugeDim.lines, cones.mesh);
  scene.add(rig);

  const director = new Director();
  const cursor = TOUCH ? null : new Cursor($('.cursor'));
  const labels = new Labels($('#labels'));
  const overlay = $('#overlay');
  const narrow = () => innerWidth < 860;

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

  /* ---------------- chrome: ruler, title block, nav ---------------- */
  const ticks = $('.ruler__ticks');
  sheets.forEach((_, i) => {
    const li = document.createElement('li');
    li.style.top = `${(i / (sheets.length - 1)) * 100}%`;
    li.textContent = String(i).padStart(2, '0');
    ticks.appendChild(li);
  });
  const tickEls = $$('li', ticks);
  const rulerFill = $('.ruler__fill');
  const tb = { title: $('[data-tb="title"]'), sheet: $('[data-tb="sheet"]'), scale: $('[data-tb="scale"]'), view: $('[data-tb="view"]') };
  const hud = { x: $('[data-hud="x"]'), y: $('[data-hud="y"]'), az: $('[data-hud="az"]'), el: $('[data-hud="el"]') };
  const navLinks = $$('.nav__links a');
  const footer = $('.footer');
  const decode = (s) => { const t = document.createElement('textarea'); t.innerHTML = s; return t.value; };
  let curSheet = -1;
  const setSheet = (i) => {
    if (i === curSheet) return;
    curSheet = i;
    const el = sheets[i];
    scramble(tb.title, decode(el.dataset.title).toUpperCase());
    scramble(tb.sheet, `${String(i).padStart(2, '0')} / ${String(sheets.length - 1).padStart(2, '0')}`);
    scramble(tb.scale, decode(el.dataset.scale));
    scramble(tb.view, decode(el.dataset.view).toUpperCase());
    tickEls.forEach((t, k) => t.classList.toggle('is-on', k === i));
    navLinks.forEach((a) => a.classList.toggle('is-current', a.getAttribute('href') === `#${el.id}`));
    document.body.classList.toggle('is-end', i >= sheets.length - 2);
  };

  /* ---------------- staged reveals ---------------- */
  const atEls = sheets.map((el) => $$('[data-at]', el).map((e) => ({ e, at: parseFloat(e.dataset.at) })));

  /* ---------------- counters ---------------- */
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

  /* ---------------- BOM + balloons ---------------- */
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
  const tmp = new THREE.Vector3();
  const balloons = balloonDefs.map(([hid, key, local]) => {
    const item = labels.add({
      cls: 'lbl--balloon',
      html: `<span>${String(hid).padStart(2, '0')}</span>`,
      pos: (v) => bot.anchor(key, local, v),
      op: () => S.balloons,
    });
    item.el.style.pointerEvents = 'auto';
    item.el.addEventListener('pointerenter', () => setHover(hid));
    item.el.addEventListener('pointerleave', () => setHover(-1));
    const line = svgEl('line', { class: 'leader' }, leaderG);
    const dot = svgEl('circle', { r: 2, fill: '#61b364' }, leaderG);
    return { hid, key, local, item, line, dot };
  });

  /* ---------------- revision cloud (sheet 01) ---------------- */
  const cloudG = svgEl('g', {}, overlay);
  const cloud = svgEl('path', { class: 'cloud', pathLength: 1, 'stroke-dasharray': 1, 'stroke-dashoffset': 1 }, cloudG);
  const revG = svgEl('g', { opacity: 0 }, cloudG);
  const revTri = svgEl('path', { class: 'rev-tri' }, revG);
  const revC = svgEl('text', { class: 'rev-txt', 'text-anchor': 'middle' }, revG);
  revC.textContent = 'C';
  const revNote1 = svgEl('text', { class: 'rev-note' }, revG);
  revNote1.textContent = 'Rev C — cab, seat & steering removed';
  const revNote2 = svgEl('text', { class: 'rev-note', opacity: 0.7 }, revG);
  revNote2.textContent = 'Operator relocated to TraXwise';
  const cloudPath = (x0, y0, x1, y1) => {
    let d = `M ${x0.toFixed(1)} ${y0.toFixed(1)}`;
    for (const [ax, ay, bx, by] of [[x0, y0, x1, y0], [x1, y0, x1, y1], [x1, y1, x0, y1], [x0, y1, x0, y0]]) {
      const L = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.round(L / 22));
      for (let k = 1; k <= n; k++) {
        const r = (L / n) * 0.6;
        d += ` A ${r.toFixed(1)} ${r.toFixed(1)} 0 0 1 ${(ax + ((bx - ax) * k) / n).toFixed(1)} ${(ay + ((by - ay) * k) / n).toFixed(1)}`;
      }
    }
    return `${d} Z`;
  };
  const cabCorners = [];
  for (const x of [phantom.box.min.x, phantom.box.max.x]) for (const y of [phantom.box.min.y, phantom.box.max.y]) for (const z of [phantom.box.min.z, phantom.box.max.z]) cabCorners.push(new THREE.Vector3(x, y, z));

  /* ---------------- hero labels ---------------- */
  const gaugeLbl = labels.add({ cls: 'lbl--dim', html: '<span><small>TRACK WIDTH</small><b>2&thinsp;250</b> mm</span>', pos: (v) => v.copy(gaugeDim.label).applyMatrix4(rig.matrixWorld), op: () => S.heroUi });
  const gaugeNum = $('b', gaugeLbl.el);
  // drafting leaders: dot on the feature, angled leader, horizontal shoulder, note
  const calloutG = svgEl('g', {}, overlay);
  const callouts = [
    { title: 'Lidar detection', sub: 'Sensors', key: 'sensorsF', at: new THREE.Vector3(xsF, V.sensorY + 0.15, V.sensorS), dx: 70, dy: -62 },
    { title: 'Diesel-electric drive', sub: 'Powerpack', key: 'housing', at: new THREE.Vector3(V.hood.x0 + 0.9, V.hood.y1, 0.25), dx: -12, dy: -138 },
    { title: 'Soil-preserving tracks', sub: 'Running gear', key: 'trackR', at: new THREE.Vector3(V.C + V.R * 0.55, V.R * 0.3, V.gauge / 2 + V.tw / 2), dx: 34, dy: 78 },
  ].map((c) => {
    c.path = svgEl('path', { class: 'leader leader--note', pathLength: 1, 'stroke-dasharray': 1, 'stroke-dashoffset': 1 }, calloutG);
    c.dot = svgEl('rect', { width: 5, height: 5, class: 'leader-dot' }, calloutG);
    c.el = document.createElement('div');
    c.el.className = 'lbl lbl--note';
    c.el.innerHTML = `<span><small>${c.sub}</small>${c.title}</span>`;
    $('#labels').appendChild(c.el);
    return c;
  });

  /* ---------------- perception labels ---------------- */
  const tag = (text, cls, pos, op) => labels.add({ cls: `lbl--tag ${cls}`, html: `<span>${text}</span>`, pos, op });
  tag('Stop', 'red', lidar.zoneAnchors.stop, () => S.zones * S.lidar);
  tag('Slow', 'amber', lidar.zoneAnchors.slow, () => S.zones * S.lidar);
  tag('Monitor', 'green', lidar.zoneAnchors.monitor, () => S.zones * S.lidar);
  tag('Front camera', 'plain', new THREE.Vector3(8.1, 3.05, 0), () => S.cams * (1 - S.zones));
  tag('Rear camera', 'plain', new THREE.Vector3(-6.6, 2.0, 0), () => S.cams * (1 - S.zones));
  labels.add({ cls: 'lbl--detect', html: '<span><b>Obstacle</b> · 8.4 m · slowing</span>', pos: new THREE.Vector3(lidar.person.x, 1.95, lidar.person.z), op: () => S.detect * S.lidar });

  /* ---------------- mission labels ---------------- */
  for (const e of mission.edgeLabels) tag(`${e.len.toFixed(1)} m`, 'bare', e.pos, () => S.mission * range(S.boundary, 0.7, 1));
  labels.add({ cls: 'lbl--marker', html: '<span></span><em>AGBOT T2 · WORKING</em>', pos: (v) => v.set(rig.position.x, 0, rig.position.z), op: () => S.mission * S.botMix * range(mission.plotT, 0.6, 1) });

  /* ---------------- soil labels ---------------- */
  const soilOp = () => S.soil * range(S.soilDraw, 0.2, 0.7);
  labels.add({ cls: 'lbl--head lbl--under good', html: '<span><b>AgBot track</b>2.4 m contact &middot; 37 kPa</span>', pos: new THREE.Vector3(0, soil.dimY, 0), op: soilOp });
  labels.add({ cls: 'lbl--head lbl--under bad', html: '<span><b>Conventional tyre</b>0.55 m contact &middot; 160 kPa</span>', pos: new THREE.Vector3(soil.tyreX, soil.dimY, 0), op: soilOp });
  tag('Topsoil', 'bare right', new THREE.Vector3(soil.rulerX + 0.2, -0.15, 0), soilOp);
  tag('Subsoil', 'bare right', new THREE.Vector3(soil.rulerX + 0.2, -0.82, 0), soilOp);
  tag('50 kPa @ 50 cm', 'amber', new THREE.Vector3(2.45, -0.5, 0), soilOp);
  for (let k = 1; k <= 2; k++) tag(`${k} m`, 'bare right', new THREE.Vector3(soil.rulerX + 0.22, -k, 0), soilOp);
  const seen = new Set();
  for (const l of soil.labels) {
    const key = `${l.key}${l.level}`;
    if (seen.has(key)) continue;
    seen.add(key);
    labels.add({ cls: `lbl--soil t${l.tint}`, html: `<span>${l.level} kPa</span>`, pos: l.pos, op: () => S.soil * range(S.soilDraw, 0.75, 1) });
  }
  $('[data-soil="tyre"]').textContent = Math.round(soil.at50.tyre);
  $('[data-soil="track"]').textContent = Math.round(soil.at50.track);

  /* ---------------- planner ---------------- */
  const out = { width: $('[data-out="width"]'), angle: $('[data-out="angle"]') };
  const ctl = { width: $('[data-ctl="width"]'), angle: $('[data-ctl="angle"]') };
  const rd = Object.fromEntries($$('[data-r]').map((e) => [e.dataset.r, e]));
  const fmtTime = (s) => { const t = Math.round(s / 60), h = Math.floor(t / 60), m = t % 60; return `${h} h ${String(m).padStart(2, '0')}`; };
  const showStats = (st, flash) => {
    const set = (k, v) => { if (rd[k].textContent !== v) { rd[k].textContent = v; if (flash) { rd[k].classList.remove('flash'); void rd[k].offsetWidth; rd[k].classList.add('flash'); } } };
    set('area', `${st.areaHa.toFixed(2)} ha`);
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
    let delta = best - from;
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

  /* ---------------- dial ---------------- */
  const dialUpdate = buildDial($('.dial'), $('[data-dial="h"]'));

  /* ---------------- approval ---------------- */
  $$('[data-today]').forEach((e) => (e.textContent = TODAY));
  const approval = $('.approval');
  let approvePulse = 0;
  $('[data-approve]').addEventListener('click', (e) => {
    approval.classList.add('is-approved');
    e.currentTarget.textContent = 'Approved \u2014 now pick a date';
    approvePulse = 1;
  });

  /* ---------------- drag to rotate ---------------- */
  let drag = null, dragAz = 0, dragEl = 0, lastDrag = 0;
  const canDrag = () => !TOUCH && (curSheet === 0 || curSheet === 2 || curSheet === sheets.length - 1);
  window.addEventListener('pointerdown', (e) => {
    if (!canDrag() || e.button !== 0) return;
    if (e.target.closest('a, button, input, label, .interactive, .lbl, .nav, .footer')) return;
    drag = { x: e.clientX, y: e.clientY };
    cursor?.setDrag(true);
  });
  window.addEventListener('pointermove', (e) => {
    if (!drag) return;
    dragAz += (e.clientX - drag.x) * 0.28;
    dragEl = clamp(dragEl + (e.clientY - drag.y) * 0.12, -14, 40);
    drag.x = e.clientX;
    drag.y = e.clientY;
    lastDrag = performance.now();
  });
  const endDrag = () => { drag = null; cursor?.setDrag(false); };
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);

  /* ---------------- state ---------------- */
  const S = {};
  const introStart = performance.now();
  let introT = REDUCED ? 99 : 0;
  let gaugeT = 0, gauge = V.gauge;
  let lastT = performance.now(), clock = 0;
  let frames = 0, slowAcc = 0;
  const gKeys = [[0, 2.25], [0.12, 2.25], [0.32, 3.2], [0.47, 3.2], [0.7, 1.9], [0.85, 1.9], [1, 2.25]];
  const gaugeAt = (c) => {
    for (let i = 0; i < gKeys.length - 1; i++) if (c <= gKeys[i + 1][0]) return lerp(gKeys[i][1], gKeys[i + 1][1], smooth((c - gKeys[i][0]) / (gKeys[i + 1][0] - gKeys[i][0])));
    return 2.25;
  };
  let sSnap = toS(scrollY);
  director.snap(sSnap);
  const ndc = new THREE.Vector3();
  const proj = (p, w, h) => { ndc.copy(p).project(stage.camera); return [(ndc.x * 0.5 + 0.5) * w, (-ndc.y * 0.5 + 0.5) * h, ndc.z]; };

  document.body.classList.remove('is-loading');
  loader.classList.add('is-done');
  requestAnimationFrame(() => document.body.classList.add('is-ready'));

  /* ================================================================ frame */
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - lastT) / 1000);
    lastT = now;
    clock += dt;
    introT = REDUCED ? 99 : (now - introStart) / 1000;
    const w = innerWidth, h = innerHeight;
    const y = scrollY;
    const s = toS(y);
    const d = director.update(s, dt, narrow());
    Object.assign(S, d);

    // sheet bookkeeping
    const cur = clamp(Math.floor(s + 0.2), 0, sheets.length - 1);
    setSheet(cur);
    sheets.forEach((el, i) => {
      const active = s > i - 0.15 && s < i + 0.94;
      el.classList.toggle('is-active', active);
      const p = pinP(i, y);
      for (const a of atEls[i]) a.e.classList.toggle('on', active && p >= a.at);
    });
    if (!countersDone && $('.stats').classList.contains('on')) runCounters();
    rulerFill.style.transform = `scaleY(${(s / (sheets.length - 1)).toFixed(4)})`;
    document.body.classList.toggle('is-footer', footer.getBoundingClientRect().top < vh * 0.85);

    // intro
    const draw = REDUCED ? 1.12 : easeInOut(range(introT, 0.35, 3.9)) * 1.12;
    const gridReveal = REDUCED ? 1 : easeOut(range(introT, 0, 2.0));
    const introUi = REDUCED ? 1 : range(introT, 3.5, 4.4);
    S.heroUi = d.heroUi * introUi;

    // camera
    const plan = clamp(range(d.el, 60, 85));
    if (!drag) {
      const idle = performance.now() - lastDrag > 1400;
      const rate = canDrag() ? (idle ? 0.35 : 0) : 3;
      dragAz = damp(dragAz, 0, rate, dt);
      dragEl = damp(dragEl, 0, rate, dt);
    }
    const px = cursor ? cursor.nx : 0, py = cursor ? cursor.ny : 0;
    const free = 1 - plan;
    Object.assign(stage.rig, {
      az: d.az + (dragAz + px * 3.2) * free,
      el: clamp(d.el + (dragEl - py * 1.6) * free, -2, 89.6),
      r: d.r, tx: d.tx, ty: d.ty, tz: 0, fov: d.fov, sx: d.sx, sy: d.sy,
    });
    stage.applyRig();

    // machine
    bot.setProgress(draw);
    bot.setExplode(d.explode);
    if (s < 0.95) {
      gaugeT += dt;
      gauge = REDUCED ? 2.25 : gaugeAt((gaugeT % 9) / 9);
    } else gauge = damp(gauge, V.gauge, 3, dt);
    bot.setGauge(gauge);
    gaugeDim.update(gauge);
    gaugeDim.set(S.heroUi);
    gaugeNum.textContent = mm(gauge * 1000);
    const hiOn = hoverHid > 0 && d.explode > 0.3 ? 1 : 0;
    S.hiAmt = damp(S.hiAmt ?? 0, hiOn, 10, dt);
    if (hiOn) S.hiPart = hoverHid;
    bot.setHighlight(S.hiPart ?? -1, S.hiAmt, S.hiAmt * 0.85);
    approvePulse = Math.max(0, approvePulse - dt * 0.35);
    const pulse = 0.5 + 0.5 * Math.sin(clock * 3.2);
    bot.setGlow(1 + d.night * (0.6 + pulse * 0.8) + approvePulse * 2);
    bot.setTint(approvePulse * 0.9);
    bot.setOpacity(d.bot);
    bot.hiddenMat.uniforms.uOpacity.value = 0.22 * d.hidden * d.bot;
    const speed = d.drive * 1.7;
    bot.drive(dt, speed);
    grid.material.uniforms.uOffset.value.x += speed * dt;

    // phantom cab
    phantom.mat.uniforms.uProgress.value = d.cab;
    phantom.mat.uniforms.uOpacity.value = clamp(d.cab * 4) * 0.85;
    phantom.group.visible = d.cab > 0.002;

    // construction + grid
    guides.mat.uniforms.uProgress.value = REDUCED ? 1 : easeOut(range(introT, 0.05, 1.8));
    guides.mat.uniforms.uOpacity.value = d.guides * (REDUCED ? 0.5 : range(introT, 0.05, 0.5) * (1 - 0.5 * range(introT, 3.6, 5.2)));
    table.mat.uniforms.uProgress.value = REDUCED ? 2 : easeInOut(range(introT, 0.3, 2.6)) * 1.02;
    table.mat.uniforms.uOpacity.value = d.table * 0.4;
    table.lines.visible = d.table > 0.002;
    const gm = grid.material.uniforms;
    gm.uOpacity.value = d.grid;
    gm.uReveal.value = gridReveal;
    gm.uRadius.value = clamp(d.r * 1.25, 16, 2600);
    gm.uCenter.value.set(d.tx, 0);

    // perception
    lidar.set({ opacity: d.lidar, zones: d.zones, detect: d.detect, cams: d.cams, reveal: d.reveal });
    if (d.lidar > 0.002) lidar.update(dt * (REDUCED ? 0.3 : 1), stage.dpr);

    // mission
    const missionActive = s > 3.92 && s < 4.92;
    const pose = mission.update(dt, { active: missionActive, boundary: d.boundary, opacity: d.mission });
    rig.position.set(pose.x * d.botMix, 0, pose.z * d.botMix);
    rig.rotation.y = pose.heading * d.botMix;
    rig.scale.setScalar(1 + d.botMix * 1.2);
    rig.updateMatrixWorld();

    // soil
    soil.set({ opacity: d.soil, draw: d.soilDraw, stipple: d.stipple, dpr: stage.dpr });

    // night shift
    stage.scene.background.copy(stage.bg).lerp(stage.bgNight, d.night);
    stage.final.uniforms.uNight.value = d.night;
    cones.mat.uniforms.uOpacity.value = d.night * (0.5 + pulse * 0.08);
    cones.mesh.visible = d.night > 0.01;
    dialUpdate(pinP(6, y));

    // overlay: revision cloud
    if (d.cloud > 0.002) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const c of cabCorners) {
        tmp.copy(c).applyMatrix4(rig.matrixWorld);
        const [sx, sy] = proj(tmp, w, h);
        x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
      }
      x0 -= 26; y0 -= 26; x1 += 26; y1 += 22;
      cloud.setAttribute('d', cloudPath(x0, y0, x1, y1));
      const erasing = s > 1.62;
      cloud.setAttribute('stroke-dashoffset', erasing ? '0' : (1 - clamp(d.cloud)).toFixed(4));
      cloudG.setAttribute('opacity', erasing ? clamp(d.cloud * 1.4 - 0.4).toFixed(3) : '1');
      const tx = x1 + 6, ty = y0 - 6;
      revTri.setAttribute('d', `M ${tx} ${ty - 22} L ${tx + 13} ${ty} L ${tx - 13} ${ty} Z`);
      revC.setAttribute('x', tx); revC.setAttribute('y', ty - 5);
      revNote1.setAttribute('x', tx + 22); revNote1.setAttribute('y', ty - 12);
      revNote2.setAttribute('x', tx + 22); revNote2.setAttribute('y', ty + 4);
      revG.setAttribute('opacity', range(d.cloud, 0.75, 1).toFixed(3));
    } else cloudG.setAttribute('opacity', '0');

    // labels + balloon leaders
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
        c.dot.setAttribute('x', (ax - 2.5).toFixed(1));
        c.dot.setAttribute('y', (ay - 2.5).toFixed(1));
        c.el.style.transform = `translate3d(${(ex + sh + 8).toFixed(1)}px, ${ey.toFixed(1)}px, 0)`;
        c.el.style.opacity = clamp((noteOp - 0.4) * 1.7).toFixed(3);
      }
      calloutG.setAttribute('opacity', '1');
    } else {
      calloutG.setAttribute('opacity', '0');
      for (const c of callouts) c.el.style.opacity = 0;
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
        b.line.classList.toggle('is-on', on);
        b.item.el.classList.toggle('is-on', on);
      }
      leaderG.setAttribute('opacity', S.balloons.toFixed(3));
    } else leaderG.setAttribute('opacity', '0');

    // hud
    if (cursor) {
      const { mx, my } = cursor.update(dt);
      hud.x.textContent = (mx.trim().startsWith('-') ? '' : '+') + mx.trim().padStart(6, '0');
      hud.y.textContent = (my.trim().startsWith('-') ? '' : '+') + my.trim().padStart(6, '0');
    }
    hud.az.textContent = `${(((stage.rig.az % 360) + 360) % 360).toFixed(1).padStart(5, '0')}°`;
    hud.el.textContent = `${stage.rig.el.toFixed(1).padStart(4, '0')}°`;

    stage.render(clock);
    fleet.render(stage.renderer, dt, s > 6.86 && s < 7.98);

    // adaptive resolution
    frames++;
    slowAcc += dt;
    if (frames === 90) {
      if (slowAcc / frames > 1 / 38 && stage.dpr > 1) stage.setDpr(Math.max(1, stage.dpr - 0.25));
      frames = 0;
      slowAcc = 0;
    }
  }
  requestAnimationFrame(frame);

  /* ---------------- presenter mode: ← / → glide between each sheet's key moment ---------------- */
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

  // in-page links glide to the same key moments
  $$('a[href^="#"]').forEach((a) => a.addEventListener('click', (e) => {
    const id = a.getAttribute('href').slice(1);
    const idx = id === 'top' ? 0 : sheets.findIndex((el) => el.id === id);
    if (idx < 0) return;
    e.preventDefault();
    glideTo(idx === 0 ? 0 : yForS(KEY_S[idx]));
  }));

  window.__agx = { stage, director, bot, mission, S };
}

boot().catch((err) => {
  console.error(err);
  document.body.classList.remove('is-loading');
  loader.classList.add('is-done');
});
