import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { C, col, FinalShader } from './materials.js';

const D2R = Math.PI / 180;

/** Renderer, post chain and an orbit-style camera rig driven by plain numbers. */
export class Stage {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    this.maxDpr = Math.min(window.devicePixelRatio || 1, 2);
    this.dpr = this.maxDpr;
    this.renderer.setPixelRatio(this.dpr);
    this.scene = new THREE.Scene();
    this.bg = col(C.bg);
    this.bgNight = col(C.bgNight);
    this.scene.background = this.bg.clone();
    this.camera = new THREE.PerspectiveCamera(28, 1, 0.1, 800);
    this.rig = { az: 34, el: 17, r: 15, tx: 0, ty: 1.1, tz: 0, fov: 28, sx: 0, sy: 0 };

    // HDR target so only pen tips / signal lights cross the bloom threshold.
    // MSAA only on the buffer the scene is drawn into (RenderPass writes to renderTarget2).
    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: this.dpr > 1.5 ? 2 : 4 });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.renderTarget1.samples = 0;
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.62, 0.42, 0.88);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.final = new ShaderPass(FinalShader);
    this.composer.addPass(this.final);

    this.size = new THREE.Vector2();
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.size.set(w, h);
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(this.dpr);
    this.composer.setSize(w, h);
    this.final.uniforms.uRes.value.set(w * this.dpr, h * this.dpr);
    this.camera.aspect = w / h;
    this.applyRig();
  }

  setDpr(d) {
    if (Math.abs(d - this.dpr) < 0.01) return;
    this.dpr = d;
    this.resize();
  }

  /** place the camera from spherical rig values; sx/sy shift the framing without perspective change */
  applyRig() {
    const { az, el, r, tx, ty, tz, fov, sx, sy } = this.rig;
    const cam = this.camera;
    const e = Math.min(el, 89.9) * D2R, a = az * D2R;
    cam.position.set(tx + r * Math.cos(e) * Math.cos(a), ty + r * Math.sin(e), tz + r * Math.cos(e) * Math.sin(a));
    cam.up.set(0, 1, 0);
    cam.lookAt(tx, ty, tz);
    cam.fov = fov;
    cam.near = Math.max(0.05, r * 0.02);
    cam.far = r * 12 + 200;
    const w = this.size.x, h = this.size.y;
    if (sx || sy) cam.setViewOffset(w, h, -sx * w, sy * h, w, h);
    else cam.clearViewOffset();
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }

  render(t) {
    this.final.uniforms.uTime.value = t;
    this.composer.render();
  }
}
