import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { C, col, FinalShader } from './materials.js';

const D2R = Math.PI / 180;

/**
 * Is WebGL running on a software rasteriser (no GPU: VMs, remote desktops, headless test rigs)?
 * Probed on a throwaway context so the real one can be created with the right settings.
 */
function softwareGL() {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
  } catch {
    return true;
  }
}

/**
 * Renderer, camera rig and an on-demand post chain.
 * Daylight sections render straight to the canvas (MSAA, no extra passes);
 * the bloom/grain chain is only built and used for the navy night sections.
 */
export class Stage {
  constructor(canvas) {
    this.canvas = canvas;
    const save = navigator.connection?.saveData === true;
    // ?hq forces full quality (used to render the link-preview image on a GPU-less machine)
    this.lowPower = !new URLSearchParams(location.search).has('hq') && (save || softwareGL());
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !this.lowPower,
      powerPreference: 'high-performance',
      stencil: false,
      alpha: false,
    });
    this.maxPixels = this.lowPower ? 0.45e6 : 3.4e6; // device-pixel budget for very large or very dense screens
    this.dprScale = 1;
    this.scene = new THREE.Scene();
    this.bg = col(C.paper);
    this.bgNight = col(C.navy);
    this.scene.background = this.bg.clone();
    // soft studio light for the solid finishes: open sky above, warm field bounce below, a key light front-left
    this.hemi = new THREE.HemisphereLight(0xffffff, 0xc9bfa9, 2.2);
    this.key = new THREE.DirectionalLight(0xffffff, 1.7);
    this.key.position.set(6, 10, 7);
    this.scene.add(this.hemi, this.key);
    this.ink = col(C.inkLight);
    this.inkLight = col(C.inkLight);
    this.inkDark = col(C.inkDark);
    this.dark = 0;
    this.camera = new THREE.PerspectiveCamera(28, 1, 0.1, 800);
    this.rig = { az: 34, el: 17, r: 15, tx: 0, ty: 1.1, tz: 0, fov: 28, sx: 0, sy: 0 };
    this.composer = null;
    this.size = new THREE.Vector2();
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  get dpr() {
    const w = window.innerWidth, h = window.innerHeight;
    const budget = Math.sqrt(this.maxPixels / (w * h));
    return Math.max(0.5, Math.min(window.devicePixelRatio || 1, 2, budget) * this.dprScale);
  }

  /** build the night-time post chain (bloom + grain) the first time it's needed */
  ensurePost() {
    if (this.composer || this.lowPower) return;
    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: this.dpr > 1.5 ? 2 : 4 });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.renderTarget1.samples = 0; // only the scene buffer (renderTarget2) needs MSAA
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.7, 0.42, 0.88);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.final = new ShaderPass(FinalShader);
    this.composer.addPass(this.final);
    this.resize();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight, dpr = this.dpr;
    this.size.set(w, h);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    if (this.composer) {
      this.composer.setPixelRatio(dpr);
      this.composer.setSize(w, h);
      this.final.uniforms.uRes.value.set(w * dpr, h * dpr);
    }
    this.camera.aspect = w / h;
    this.applyRig();
  }

  /** step resolution down when frames run long (never below half) */
  degrade() {
    if (this.dprScale <= 0.55) return false;
    this.dprScale = Math.max(0.5, this.dprScale - 0.15);
    this.resize();
    return true;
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

  /** 0 = day: white paper, navy ink. 1 = night: brand navy, pale ink, glow. */
  setDark(d) {
    this.dark = d;
    this.scene.background.copy(this.bg).lerp(this.bgNight, d);
    this.ink.copy(this.inkLight).lerp(this.inkDark, d);
    this.hemi.intensity = 2.2 - 1.3 * d;
    this.key.intensity = 1.7 - 1.0 * d;
    if (this.composer) {
      this.bloom.strength = 0.7 * d;
      this.final.uniforms.uDark.value = d;
    }
  }

  render(t) {
    if (this.dark > 0.01 && this.composer) {
      this.final.uniforms.uTime.value = t;
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  /** compile shaders for new objects ahead of time so scrolling into a section never hitches */
  precompile(object) {
    const r = this.renderer;
    return r.compileAsync ? r.compileAsync(object, this.camera, this.scene).catch(() => {}) : Promise.resolve();
  }
}
