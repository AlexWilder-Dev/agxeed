/** A CAD-style crosshair cursor with live sheet coordinates. */
export class Cursor {
  constructor(root) {
    this.root = root;
    this.h = root.querySelector('.cursor__h');
    this.v = root.querySelector('.cursor__v');
    this.box = root.querySelector('.cursor__box');
    this.read = root.querySelector('.cursor__read');
    this.x = innerWidth / 2;
    this.y = innerHeight / 2;
    this.tx = this.x;
    this.ty = this.y;
    this.nx = 0;
    this.ny = 0;
    document.documentElement.classList.add('has-cursor');
    window.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return;
      this.tx = e.clientX;
      this.ty = e.clientY;
      root.classList.add('is-on');
    }, { passive: true });
    document.addEventListener('pointerleave', () => root.classList.remove('is-on'));
    const hoverSel = 'a, button, input, label, .card, .bom__list li, .lbl--balloon';
    document.addEventListener('pointerover', (e) => {
      root.classList.toggle('is-hover', !!e.target.closest?.(hoverSel));
    });
  }
  setDrag(on) {
    this.root.classList.toggle('is-drag', on);
  }
  update(dt) {
    const k = 1 - Math.exp(-dt * 28);
    this.x += (this.tx - this.x) * k;
    this.y += (this.ty - this.y) * k;
    const x = this.x, y = this.y;
    this.h.style.transform = `translate3d(0, ${y}px, 0)`;
    this.v.style.transform = `translate3d(${x}px, 0, 0)`;
    this.box.style.left = `${x}px`;
    this.box.style.top = `${y}px`;
    this.read.style.left = `${x}px`;
    this.read.style.top = `${y}px`;
    this.nx = (this.tx / innerWidth) * 2 - 1;
    this.ny = (this.ty / innerHeight) * 2 - 1;
    const mx = ((x - innerWidth / 2) * 2.5).toFixed(1).padStart(7, ' ');
    const my = ((innerHeight / 2 - y) * 2.5).toFixed(1).padStart(7, ' ');
    this.read.textContent = `X ${mx}\nY ${my}`;
    return { mx, my };
  }
}
