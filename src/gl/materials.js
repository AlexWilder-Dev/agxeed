import * as THREE from 'three';

/* AgXeed palette: white and warm grey paper, brand navy (#20315b) as ink, brand green (#61b364) as signal. */
export const C = {
  paper: '#f4f4f1',
  navy: '#20315b',
  inkLight: '#20315b',
  inkDark: '#dde6f6',
  green: '#61b364',
  amber: '#f2a531',
  red: '#e0533d',
  // product finishes, taken from the real AgBot: silver panels, slate frame, black rubber, green wheels
  shell: '#c9cdd2',
  frame: '#3b434e',
  rubber: '#1f2124',
  wheel: '#5aae5e',
  metal: '#7d858f',
  sensor: '#181a1d',
};

export const col = (hex, mul = 1) => new THREE.Color(hex).multiplyScalar(mul);

/* ------------------------------------------------------------------ */
/* Plotter lines: every segment carries its own draw order, so the     */
/* machine is sketched in before it turns solid.                        */
/* ------------------------------------------------------------------ */
const LINE_VERT = /* glsl */ `
attribute float aOrder;
attribute float aDist;
attribute float aPart;
attribute float aTint;
uniform vec3 uC0; uniform vec3 uC1; uniform vec3 uC2; uniform vec3 uC3;
varying float vOrder; varying float vDist; varying float vPart; varying float vTint; varying vec3 vCol;
void main() {
  vOrder = aOrder; vDist = aDist; vPart = aPart; vTint = aTint;
  vCol = aTint < 0.5 ? uC0 : (aTint < 1.5 ? uC1 : (aTint < 2.5 ? uC2 : uC3));
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const LINE_FRAG = /* glsl */ `
uniform float uProgress, uOpacity, uPattern, uDashScale, uHiPart, uHiAmt, uFocus, uTipAmt, uGlow, uTintMix, uBaseAlpha;
uniform vec3 uHiColor, uTipColor, uTintTo;
varying float vOrder; varying float vDist; varying float vPart; varying float vTint; varying vec3 vCol;
void main() {
  float d = uProgress - vOrder;
  if (d < 0.0) discard;
  if (uPattern > 0.5) {
    float f = fract(vDist * uDashScale);
    if (uPattern < 1.5) { if (f > 0.55) discard; }
    else if (uPattern < 2.5) {
      if ((f > 0.52 && f < 0.6) || (f > 0.68 && f < 0.76) || f > 0.84) discard;
    } else { if (f > 0.3) discard; }
  }
  float hi = (1.0 - step(0.5, abs(vPart - uHiPart))) * uHiAmt;
  vec3 c = vCol;
  float a = uOpacity;
  if (vTint < 0.5) { c = mix(c, uTintTo, uTintMix); a *= uBaseAlpha; }
  else c *= uGlow;
  c = mix(c, uHiColor, hi);
  a = mix(a, uOpacity, hi);
  float tip = (1.0 - smoothstep(0.0, 0.028, d)) * uTipAmt;
  c = mix(c, uTipColor, tip);
  a = max(a, tip * uOpacity);
  a *= mix(1.0 - 0.8 * uFocus, 1.0, step(0.01, hi));
  gl_FragColor = vec4(c, a);
  #include <colorspace_fragment>
}`;

export function lineMaterial({ hidden = false, pattern, opacity = 1, dashScale = 14, depthTest = true } = {}) {
  const m = new THREE.ShaderMaterial({
    uniforms: {
      uC0: { value: col(C.inkLight) },
      uC1: { value: col(C.green, 1.5) },
      uC2: { value: col(C.amber, 1.2) },
      uC3: { value: col(C.red, 1.2) },
      uProgress: { value: 2 },
      uOpacity: { value: opacity },
      uBaseAlpha: { value: 1 },
      uPattern: { value: pattern ?? (hidden ? 1 : 0) },
      uDashScale: { value: dashScale },
      uHiPart: { value: -1 },
      uHiAmt: { value: 0 },
      uFocus: { value: 0 },
      uHiColor: { value: col(C.green, 1.6) },
      uTipColor: { value: col(C.green, 2.2) },
      uTipAmt: { value: hidden ? 0 : 1 },
      uGlow: { value: 1 },
      uTintTo: { value: col(C.green, 1.2) },
      uTintMix: { value: 0 },
    },
    vertexShader: LINE_VERT,
    fragmentShader: LINE_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest,
  });
  if (hidden) m.depthFunc = THREE.GreaterDepth;
  return m;
}

/** Lit, solid finish for a part of the machine (fades in after the sketch). */
export function fillMaterial(hex) {
  return new THREE.MeshLambertMaterial({
    color: col(hex),
    transparent: true,
    opacity: 1,
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 3,
  });
}

/* ------------------------------------------------------------------ */
/* Ground: crop rows (plants as dashes) that blend into a map grid      */
/* ------------------------------------------------------------------ */
export function gridMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: col(C.navy) },
      uRowColor: { value: col('#7f9a6a') },
      uOpacity: { value: 1 },
      uRows: { value: 1 },
      uRadius: { value: 22 },
      uCenter: { value: new THREE.Vector2() },
      uReveal: { value: 1 },
      uOffset: { value: new THREE.Vector2() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vW;
      void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor, uRowColor; uniform float uOpacity, uRows, uRadius, uReveal; uniform vec2 uCenter, uOffset;
      varying vec3 vW;
      float gl(vec2 p, float s, float w){
        vec2 c = p / s; vec2 g = abs(fract(c - 0.5) - 0.5) / fwidth(c);
        return 1.0 - min(min(g.x, g.y) / w, 1.0);
      }
      void main(){
        vec2 p = vW.xz + uOffset;
        float mpp = length(fwidth(vW.xz));
        float l1   = gl(p, 1.0, 0.9)   * (1.0 - smoothstep(0.035, 0.12, mpp));
        float l10  = gl(p, 10.0, 1.0)  * (1.0 - smoothstep(0.28, 0.85, mpp));
        float l100 = gl(p, 100.0, 1.1) * (1.0 - smoothstep(5.0, 16.0, mpp));
        float grid = max(l1 * 0.05, max(l10 * 0.09, l100 * 0.14));
        // crop rows every 0.75 m, each plant a short dash
        float rz = p.y / 0.75;
        float row = 1.0 - min(abs(fract(rz - 0.5) - 0.5) / fwidth(rz) / 1.2, 1.0);
        float plant = smoothstep(0.15, 0.3, fract(p.x / 0.32)) * (1.0 - smoothstep(0.6, 0.75, fract(p.x / 0.32)));
        float rows = row * mix(0.55, 1.0, plant) * 0.24 * (1.0 - smoothstep(0.05, 0.2, mpp));
        float d = length(vW.xz - uCenter);
        float fade = 1.0 - smoothstep(uRadius * 0.3, uRadius, d);
        float reveal = 1.0 - smoothstep(uReveal * uRadius - 2.0, uReveal * uRadius, d);
        vec3 c = mix(uColor, uRowColor, uRows);
        float a = mix(grid, rows, uRows);
        gl_FragColor = vec4(c, a * fade * reveal * uOpacity);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    extensions: { derivatives: true },
  });
}

/* Soft contact shadow under the machine */
export function shadowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  grd.addColorStop(0, 'rgba(20,28,45,0.55)');
  grd.addColorStop(0.45, 'rgba(20,28,45,0.28)');
  grd.addColorStop(1, 'rgba(20,28,45,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
export function buildShadow(w = 6.2, h = 4.2) {
  const mat = new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false, opacity: 0.8 });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2), mat);
  m.position.y = 0.004;
  m.renderOrder = 1;
  return m;
}

/* ------------------------------------------------------------------ */
/* Lidar returns: dots that darken to green as the scan head passes     */
/* ------------------------------------------------------------------ */
export function lidarMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uSweep: { value: 0 },
      uOpacity: { value: 0 },
      uSize: { value: 1 },
      uDetect: { value: 0 },
      uReveal: { value: 1 },
      uCol0: { value: col('#3f69b0') },
      uCol1: { value: col(C.navy) },
      uCol2: { value: col(C.amber) },
      uFresh: { value: col('#2f9a3c') },
    },
    vertexShader: /* glsl */ `
      attribute float aAz; attribute float aKind; attribute float aDist; attribute float aRand;
      uniform float uSweep, uOpacity, uSize, uDetect, uReveal;
      uniform vec3 uCol0, uCol1, uCol2, uFresh;
      varying vec3 vCol; varying float vA;
      void main(){
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float age = mod(uSweep - aAz, 6.2831853) / 6.2831853;
        float fresh = exp(-age * 4.0);
        vec3 base = aKind < 0.5 ? uCol0 : uCol1;
        vCol = mix(base, uFresh, fresh * 0.85);
        float det = aKind > 1.5 ? uDetect : 0.0;
        vCol = mix(vCol, uCol2, det);
        float reveal = step(aDist, uReveal * 44.0);
        vA = uOpacity * reveal * (0.5 + fresh * 0.45 + det * 0.5) * (1.0 - smoothstep(26.0, 40.0, aDist));
        gl_PointSize = clamp(uSize * (1.2 + fresh * 0.7 + det) * (32.0 / -mv.z), 1.5, 6.0 * uSize);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vCol; varying float vA;
      void main(){
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        gl_FragColor = vec4(vCol, vA * smoothstep(0.5, 0.2, d));
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
  });
}

/* Soil stress stipple: dots whose colour encodes vertical stress */
export function stippleMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uOpacity: { value: 0 }, uSize: { value: 1 }, uReveal: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute vec3 aColor; attribute float aOrder;
      uniform float uSize, uOpacity, uReveal;
      varying vec3 vCol; varying float vA;
      void main(){
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        vCol = aColor; vA = uOpacity * step(aOrder, uReveal);
        gl_PointSize = 2.2 * uSize;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vCol; varying float vA;
      void main(){ float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard; gl_FragColor = vec4(vCol, vA * 0.75);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    depthTest: false,
  });
}

/* Earth in section: darker topsoil band over lighter subsoil, fading out with depth */
export function earthMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uOpacity: { value: 0 }, uX0: { value: -3 }, uX1: { value: 7 }, uDepth: { value: 2.7 } },
    vertexShader: /* glsl */ `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uOpacity, uX0, uX1, uDepth; varying vec3 vP;
      void main(){
        vec3 top = vec3(0.47, 0.35, 0.24), sub = vec3(0.74, 0.62, 0.47);
        float y = -vP.y;
        vec3 c = y < 0.3 ? top : sub;
        float a = y < 0.3 ? 0.42 : 0.3 * (1.0 - smoothstep(0.4, uDepth, y));
        float ex = smoothstep(uX0, uX0 + 1.2, vP.x) * (1.0 - smoothstep(uX1 - 1.2, uX1, vP.x));
        gl_FragColor = vec4(c, a * ex * uOpacity);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    depthTest: false,
  });
}

/* Route lines for the mission planner: plotted, then "driven" */
export function routeMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uPlot: { value: 0 },
      uDrive: { value: 0 },
      uOpacity: { value: 1 },
      uPlan: { value: col(C.navy) },
      uTurn: { value: col('#7d8db0') },
      uDone: { value: col('#3a9b42') },
      uTip: { value: col(C.green, 1.6) },
    },
    vertexShader: /* glsl */ `
      attribute float aOrder; attribute float aWork;
      varying float vOrder; varying float vWork;
      void main(){ vOrder = aOrder; vWork = aWork; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uPlot, uDrive, uOpacity; uniform vec3 uPlan, uTurn, uDone, uTip;
      varying float vOrder; varying float vWork;
      void main(){
        float d = uPlot - vOrder;
        if (d < 0.0) discard;
        vec3 c = vWork > 0.5 ? uPlan : uTurn;
        float a = vWork > 0.5 ? 0.42 : 0.3;
        if (vOrder < uDrive) { c = uDone; a = 0.95; }
        float tip = 1.0 - smoothstep(0.0, 0.012, d);
        c = mix(c, uTip, tip * step(uPlot, 0.999));
        gl_FragColor = vec4(c, uOpacity * max(a, tip));
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    depthTest: false,
  });
}

/* Worked ground, revealed behind the machine */
export function hatchMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uDrive: { value: 0 }, uOpacity: { value: 1 }, uCol: { value: col(C.green) }, uSpacing: { value: 5 } },
    vertexShader: /* glsl */ `
      attribute float aOrder; varying float vOrder; varying vec3 vW;
      void main(){ vOrder = aOrder; vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      uniform float uDrive, uOpacity, uSpacing; uniform vec3 uCol;
      varying float vOrder; varying vec3 vW;
      void main(){
        if (vOrder > uDrive) discard;
        float f = (vW.x + vW.z) / uSpacing;
        float l = abs(fract(f) - 0.5) / fwidth(f);
        float h = 1.0 - min(l, 1.0);
        gl_FragColor = vec4(uCol, uOpacity * (0.22 + h * 0.3));
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    side: THREE.DoubleSide,
    extensions: { derivatives: true },
  });
}

export function fanMaterial({ additive = false } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: { uOpacity: { value: 0 }, uColor: { value: col('#2f9a3c') } },
    vertexShader: /* glsl */ `
      attribute float aFade; varying float vFade;
      void main(){ vFade = aFade; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uOpacity; uniform vec3 uColor; varying float vFade;
      void main(){ gl_FragColor = vec4(uColor, uOpacity * vFade);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    side: THREE.DoubleSide,
  });
}

/* Final screen pass (display space): very light grain and vignette by day, more atmosphere at night */
export const FinalShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uRes: { value: new THREE.Vector2(1, 1) },
    uDark: { value: 0 },
  },
  vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uTime; uniform vec2 uRes; uniform float uDark;
    varying vec2 vUv;
    float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    void main(){
      vec2 uv = vUv;
      vec2 c = uv - 0.5; c.x *= uRes.x / uRes.y;
      float r = length(c);
      vec3 col = texture2D(tDiffuse, uv).rgb;
      col *= mix(1.0, mix(0.94, 0.55, uDark), smoothstep(0.35, 1.25, r));
      col += (hash(uv * uRes + fract(uTime * 7.0) * 91.0) - 0.5) * mix(0.012, 0.035, uDark);
      gl_FragColor = vec4(col, 1.0);
    }`,
};
