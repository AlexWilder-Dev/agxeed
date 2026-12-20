import * as THREE from 'three';

/** HTML labels pinned to 3D points (crisp text, projected every frame). */
export class Labels {
  constructor(root) {
    this.root = root;
    this.items = [];
    this.v = new THREE.Vector3();
  }
  add({ cls = '', html = '', pos, op = () => 1, onUpdate }) {
    const el = document.createElement('div');
    el.className = `lbl ${cls}`;
    el.innerHTML = html;
    this.root.appendChild(el);
    const item = { el, pos, op, onUpdate, o: -1, x: 0, y: 0, visible: false };
    this.items.push(item);
    return item;
  }
  project(p, camera, w, h, out = {}) {
    this.v.copy(p).project(camera);
    out.x = (this.v.x * 0.5 + 0.5) * w;
    out.y = (-this.v.y * 0.5 + 0.5) * h;
    out.behind = this.v.z > 1;
    return out;
  }
  update(camera, w, h) {
    for (const it of this.items) {
      let o = it.op();
      if (o > 0.004) {
        const p = typeof it.pos === 'function' ? it.pos(this.v) : this.v.copy(it.pos);
        p.project(camera);
        if (p.z > 1) o = 0;
        it.x = (p.x * 0.5 + 0.5) * w;
        it.y = (-p.y * 0.5 + 0.5) * h;
        if (o > 0.004) {
          const tf = `translate3d(${it.x.toFixed(1)}px, ${it.y.toFixed(1)}px, 0)`;
          if (tf !== it.tf) { it.el.style.transform = tf; it.tf = tf; }
        }
        if (it.onUpdate) it.onUpdate(it);
      }
      const oo = Math.round(Math.max(0, Math.min(1, o)) * 100) / 100;
      if (oo !== it.o) {
        it.el.style.opacity = oo;
        it.el.style.visibility = oo > 0 ? 'visible' : 'hidden';
        it.o = oo;
      }
      it.visible = oo > 0;
    }
  }
}
