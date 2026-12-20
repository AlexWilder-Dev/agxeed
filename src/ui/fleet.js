import * as THREE from 'three';
import { AgBot } from '../gl/agbot.js';
import { gridMaterial, buildShadow } from '../gl/materials.js';
import { damp } from '../core/util.js';

/** Four small drawings rendered into the product cards with scissor viewports. */
export class Fleet {
  constructor(cards, { lazy = false } = {}) {
    this.cards = cards;
    this.items = [];
    this.ready = false;
    this.active = false;
    this.clock = 0;
    if (!lazy) this.buildAll();
  }

  _build(i) {
    const card = this.cards[i];
    const variant = card.dataset.variant;
    const scene = new THREE.Scene();
    const bot = new AgBot(variant);
    scene.add(bot.group);
    const grid = new THREE.Mesh(new THREE.PlaneGeometry(30, 30).rotateX(-Math.PI / 2), gridMaterial());
    grid.material.uniforms.uRadius.value = 5;
    grid.renderOrder = 0;
    scene.add(grid);
    const big = variant.startsWith('t2');
    scene.add(buildShadow(big ? 6 : 4.4, big ? 4.4 : 3.2));
    const hemi = new THREE.HemisphereLight(0xffffff, 0xc9bfa9, 2.2);
    const key = new THREE.DirectionalLight(0xffffff, 1.7);
    key.position.set(6, 10, 7);
    scene.add(hemi, key);
    const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 100);
    bot.setProgress(0);
    const it = { card, view: card.querySelector('.card__view'), scene, bot, camera, rot: 0.6 + i * 0.35, hover: 0, draw: 0, delay: i * 0.18 };
    card.addEventListener('pointerenter', () => (it.hovered = true));
    card.addEventListener('pointerleave', () => (it.hovered = false));
    this.items[i] = it;
  }
  buildAll() {
    for (let i = 0; i < this.cards.length; i++) if (!this.items[i]) this._build(i);
    this.ready = true;
    return this;
  }
  /** one machine per idle slot */
  async buildAsync(yieldFn) {
    for (let i = 0; i < this.cards.length; i++) {
      if (!this.items[i]) this._build(i);
      await yieldFn();
    }
    this.ready = true;
    return this;
  }

  /** read card positions up front (before any style writes this frame) to avoid forced layouts */
  measure(visible) {
    if (!visible) return;
    for (const it of this.items) if (it) it.rect = it.view.getBoundingClientRect();
  }

  render(renderer, dt, visible, instant = false) {
    if (!visible) {
      if (this.active) for (const it of this.items) if (it) { it.draw = 0; it.bot.setProgress(0); }
      this.active = false;
      return;
    }
    if (!this.active) this.clock = 0;
    this.active = true;
    this.clock += dt;
    const H = renderer.domElement.clientHeight;
    renderer.autoClear = false;
    renderer.setScissorTest(true);
    for (const it of this.items) {
      if (!it) continue;
      const r = it.rect || it.view.getBoundingClientRect();
      if (r.bottom < 0 || r.top > H || r.width < 2) continue;
      it.hover = damp(it.hover, it.hovered ? 1 : 0, 6, dt);
      it.rot += dt * (0.22 + it.hover * 0.9);
      if (this.clock > it.delay) it.draw = instant ? 1.12 : Math.min(1.12, it.draw + dt / 2.4);
      const { bot, camera } = it;
      bot.setProgress(it.draw);
      bot.setTint(it.hover * 0.85);
      bot.setGlow(1 + it.hover * 0.8);
      if (bot.V.drive === 'track') bot.setGauge(bot.V.gauge + Math.sin(this.clock * 1.4) * 0.12 * it.hover);
      bot.drive(dt, it.hover * 1.4);
      const size = bot.variant.startsWith('t2') ? (bot.variant === 't2-7' ? 12.2 : 11.2) : 9.2;
      camera.aspect = r.width / r.height;
      camera.position.set(Math.cos(it.rot) * size, size * 0.36, Math.sin(it.rot) * size);
      camera.lookAt(0, bot.V.drive === 'track' ? 1.05 : 0.8, 0);
      camera.updateProjectionMatrix();
      renderer.setViewport(r.left, H - r.bottom, r.width, r.height);
      renderer.setScissor(r.left, H - r.bottom, r.width, r.height);
      renderer.clearDepth();
      renderer.render(it.scene, camera);
    }
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, renderer.domElement.clientWidth, H);
    renderer.autoClear = true;
  }
}
