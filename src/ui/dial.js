import { range, easeInOut } from '../core/util.js';

const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, parent) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
};
const ang = (h) => (h / 24) * Math.PI * 2 - Math.PI / 2;
const pt = (h, r) => [Math.cos(ang(h)) * r, Math.sin(ang(h)) * r];
function arc(h0, h1, r) {
  const [x0, y0] = pt(h0, r), [x1, y1] = pt(h1, r);
  const span = ((h1 - h0 + 24) % 24) || 24;
  return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${span > 12 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}
function band(h0, h1, r0, r1) {
  const [a, b] = pt(h0, r1), [c, d] = pt(h1, r1), [e, f] = pt(h1, r0), [g, h] = pt(h0, r0);
  const span = ((h1 - h0 + 24) % 24) || 24, L = span > 12 ? 1 : 0;
  return `M${a} ${b} A${r1} ${r1} 0 ${L} 1 ${c} ${d} L${e} ${f} A${r0} ${r0} 0 ${L} 0 ${g} ${h} Z`;
}

/** 24-hour duty-cycle dial: operator shift vs one tank of AgBot work. */
export function buildDial(svg, centerNum) {
  const defs = el('defs', {}, svg);
  const pat = el('pattern', { id: 'nighthatch', width: 6, height: 6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, defs);
  el('line', { x1: 0, y1: 0, x2: 0, y2: 6, stroke: 'rgba(215,227,248,0.22)', 'stroke-width': 1 }, pat);

  el('path', { d: band(20.5, 6, 118, 178), fill: 'url(#nighthatch)', opacity: 0.9 }, svg);
  el('circle', { r: 178, fill: 'none', stroke: 'rgba(215,227,248,0.18)' }, svg);
  el('circle', { r: 118, fill: 'none', stroke: 'rgba(215,227,248,0.1)' }, svg);
  for (let i = 0; i < 96; i++) {
    const h = i / 4, major = i % 4 === 0;
    const [x0, y0] = pt(h, major ? 166 : 172), [x1, y1] = pt(h, 178);
    el('line', { x1: x0, y1: y0, x2: x1, y2: y1, stroke: major ? 'rgba(215,227,248,0.5)' : 'rgba(215,227,248,0.2)' }, svg);
  }
  for (let h = 0; h < 24; h += 3) {
    const [x, y] = pt(h, 192);
    const t = el('text', { x, y: y + 3, 'text-anchor': 'middle' }, svg);
    t.textContent = String(h).padStart(2, '0');
  }
  // operator shift 07:00–17:00
  const shift = el('path', { d: arc(7, 17, 140), fill: 'none', stroke: 'rgba(215,227,248,0.75)', 'stroke-width': 2, pathLength: 1, 'stroke-dasharray': 1, 'stroke-dashoffset': 1 }, svg);
  // AgBot: 20 h on one tank, 05:00 → 01:00
  const bot = el('path', { d: arc(5, 1, 156), fill: 'none', stroke: '#61b364', 'stroke-width': 5, pathLength: 1, 'stroke-dasharray': 1, 'stroke-dashoffset': 1, style: 'filter: drop-shadow(0 0 6px rgba(97,179,100,0.65))' }, svg);
  const [rx, ry] = pt(1, 156);
  const refuel = el('g', { transform: `translate(${rx} ${ry})`, opacity: 0 }, svg);
  el('rect', { x: -5, y: -5, width: 10, height: 10, transform: 'rotate(45)', fill: '#0d1936', stroke: '#61b364' }, refuel);
  const rt = el('text', { x: 12, y: -8, style: 'fill:#61b364' }, refuel);
  rt.textContent = 'REFUEL';
  const hand = el('line', { x1: 0, y1: 0, x2: 0, y2: -112, stroke: 'rgba(215,227,248,0.5)', 'stroke-width': 1 }, svg);
  el('circle', { r: 3, fill: '#61b364' }, svg);

  let last = -1;
  return (p) => {
    if (Math.abs(p - last) < 0.0005) return;
    last = p;
    const ps = easeInOut(range(p, 0.04, 0.32));
    const pb = easeInOut(range(p, 0.1, 0.5));
    shift.setAttribute('stroke-dashoffset', (1 - ps).toFixed(4));
    bot.setAttribute('stroke-dashoffset', (1 - pb).toFixed(4));
    refuel.setAttribute('opacity', range(p, 0.48, 0.54).toFixed(3));
    const h = 5 + pb * 20;
    hand.setAttribute('transform', `rotate(${((h / 24) * 360).toFixed(2)})`);
    centerNum.textContent = Math.round(pb * 20);
  };
}
