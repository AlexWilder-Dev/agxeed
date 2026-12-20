const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/+-=:';

/** Typewriter-meets-plotter text change: characters settle left to right. */
export function scramble(el, text, { speed = 0.9 } = {}) {
  if (el.dataset.t === text) return;
  el.dataset.t = text;
  cancelAnimationFrame(el._raf);
  let f = 0;
  const n = text.length;
  const tick = () => {
    f++;
    let out = '';
    for (let i = 0; i < n; i++) {
      const c = text[i];
      out += f > i * speed + 5 || c === ' ' ? c : GLYPHS[(Math.random() * GLYPHS.length) | 0];
    }
    el.textContent = out;
    if (f < n * speed + 6) el._raf = requestAnimationFrame(tick);
    else el.textContent = text;
  };
  tick();
}
