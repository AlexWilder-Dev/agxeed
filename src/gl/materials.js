import * as THREE from 'three';

/* Brand-derived palette: AgXeed navy (#20315b) as the paper, AgXeed green (#61b364) as the signal. */
export const C = {
  bg: '#0d1936',
  bgNight: '#060b1a',
  fill: '#101e40',
  line: '#d7e3f8',
  green: '#61b364',
  amber: '#ffb13d',
  red: '#ff5a43',
};

export const col = (hex, mul = 1) => new THREE.Color(hex).multiplyScalar(mul);

/* ------------------------------------------------------------------ */
/* Plotter lines: every segment carries its own draw order, so the     */
/* machine is "drawn" by a moving pen; hidden edges render dashed.      */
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
uniform float uProgress, uOpacity, uPattern, uDashScale, uHiPart, uHiAmt, uFocus, uTipAmt, uGlow, uTintMix;
uniform vec3 uHiColor, uTipColor, uTintTo;
varying float vOrder; varying float vDist; varying float vPart; varying float vTint; varying vec3 vCol;
void main() {
  float d = uProgress - vOrder;
  if (d < 0.0) discard;
  if (uPattern > 0.5) {
    float f = fract(vDist * uDashScale);
    if (uPattern < 1.5) { if (f > 0.55) discard; }                     // hidden: dashed
    else if (uPattern < 2.5) {                                           // phantom: long-short-short
      if ((f > 0.52 && f < 0.6) || (f > 0.68 && f < 0.76) || f > 0.84) discard;
    } else { if (f > 0.3) discard; }                                     // dotted
  }
  float hi = (1.0 - step(0.5, abs(vPart - uHiPart))) * uHiAmt;
  vec3 c = vCol;
  if (vTint < 0.5) c = mix(c, uTintTo, uTintMix);
  else c *= uGlow;
  c = mix(c, uHiColor, hi);
  float tip = (1.0 - smoothstep(0.0, 0.028, d)) * uTipAmt;
  c = mix(c, uTipColor, tip);
  float a = uOpacity * mix(1.0 - 0.8 * uFocus, 1.0, step(0.01, hi));
  gl_FragColor = vec4(c, a);
  #include <colorspace_fragment>
}`;

export function lineMaterial({ hidden = false, pattern, opacity = 1, dashScale = 14, depthTest = true } = {}) {
  const m = new THREE.ShaderMaterial({
    uniforms: {
      uC0: { value: col(C.line) },
      uC1: { value: col(C.green, 1.9) },
      uC2: { value: col(C.amber, 1.35) },
      uC3: { value: col(C.red, 1.5) },
      uProgress: { value: 2 },
      uOpacity: { value: opacity },
      uPattern: { value: pattern ?? (hidden ? 1 : 0) },
      uDashScale: { value: dashScale },
      uHiPart: { value: -1 },
      uHiAmt: { value: 0 },
      uFocus: { value: 0 },
      uHiColor: { value: col(C.green, 2.2) },
      uTipColor: { value: new THREE.Color(2.6, 4.0, 2.8) },
      uTipAmt: { value: hidden ? 0 : 1 },
      uGlow: { value: 1 },
      uTintTo: { value: col(C.green, 1.4) },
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

export function occluderMaterial(opacity = 0.93) {
  return new THREE.MeshBasicMaterial({
    color: col(C.fill),
    transparent: true,
    opacity,
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 3,
  });
}

/* ------------------------------------------------------------------ */
/* Ground: an infinite, multi-level drafting grid (1 m / 10 m / 100 m)  */
/* ------------------------------------------------------------------ */
export function gridMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: col(C.line) },
      uOpacity: { value: 1 },
      uRadius: { value: 22 },
      uCenter: { value: new THREE.Vector2() },
      uReveal: { value: 1 },
      uOffset: { value: new THREE.Vector2() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vW;
      void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uOpacity; uniform float uRadius; uniform vec2 uCenter; uniform float uReveal; uniform vec2 uOffset;
      varying vec3 vW;
      float gl(vec2 p, float s, float w){
        vec2 c = p / s; vec2 g = abs(fract(c - 0.5) - 0.5) / fwidth(c);
        return 1.0 - min(min(g.x, g.y) / w, 1.0);
      }
      void main(){
        vec2 p = vW.xz + uOffset;
        float mpp = length(fwidth(vW.xz));
        float l1   = gl(p, 1.0, 0.9)   * (1.0 - smoothstep(0.035, 0.12, mpp));
        float l5   = gl(p, 5.0, 1.0)   * (1.0 - smoothstep(0.2, 0.6, mpp));
        float l10  = gl(p, 10.0, 1.0)  * (1.0 - smoothstep(0.28, 0.85, mpp));
        float l100 = gl(p, 100.0, 1.1) * (1.0 - smoothstep(5.0, 16.0, mpp));
        float a = max(max(l1 * 0.055, l5 * 0.12), max(l10 * 0.13, l100 * 0.22));
        float d = length(vW.xz - uCenter);
        float fade = 1.0 - smoothstep(uRadius * 0.35, uRadius, d);
        float reveal = 1.0 - smoothstep(uReveal * uRadius - 2.0, uReveal * uRadius, d);
        gl_FragColor = vec4(uColor, a * fade * reveal * uOpacity);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    extensions: { derivatives: true },
  });
}

/* ------------------------------------------------------------------ */
/* Lidar returns: additive points that flare as the scan head passes    */
/* ------------------------------------------------------------------ */
export function lidarMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uSweep: { value: 0 },
      uOpacity: { value: 0 },
      uSize: { value: 1 },
      uDetect: { value: 0 },
      uReveal: { value: 1 },
      uCol0: { value: col('#9fc3ff', 0.9) },
      uCol1: { value: col(C.line, 1) },
      uCol2: { value: col(C.amber, 1.6) },
    },
    vertexShader: /* glsl */ `
      attribute float aAz; attribute float aKind; attribute float aDist; attribute float aRand;
      uniform float uSweep, uOpacity, uSize, uDetect, uReveal;
      uniform vec3 uCol0, uCol1, uCol2;
      varying vec3 vCol; varying float vA;
      void main(){
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float age = mod(uSweep - aAz, 6.2831853) / 6.2831853;
        float fresh = exp(-age * 4.0);
        vec3 c = aKind < 0.5 ? mix(uCol0, uCol0 * 0.55, clamp(aDist / 36.0, 0.0, 1.0))
               : (aKind < 1.5 ? uCol1 : mix(uCol1, uCol2, uDetect));
        float glow = aKind > 1.5 ? uDetect * 0.8 : 0.0;
        vCol = c * (0.32 + fresh * 2.2 + glow);
        float reveal = step(aDist, uReveal * 44.0);
        vA = uOpacity * reveal * (0.35 + fresh * 0.9 + glow) * (1.0 - smoothstep(30.0, 42.0, aDist));
        gl_PointSize = clamp(uSize * (1.0 + fresh * 0.9 + glow) * (26.0 / -mv.z), 1.0, 6.0 * uSize);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vCol; varying float vA;
      void main(){
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        gl_FragColor = vec4(vCol, vA * smoothstep(0.5, 0.15, d));
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

/* Soil stress stipple — dots whose colour encodes vertical stress */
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
        gl_PointSize = 2.0 * uSize;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vCol; varying float vA;
      void main(){ float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard; gl_FragColor = vec4(vCol, vA); }`,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
  });
}

/* Route lines for the mission planner: plotted, then "driven" */
export function routeMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uPlot: { value: 0 },
      uDrive: { value: 0 },
      uOpacity: { value: 1 },
      uPlan: { value: col(C.line, 0.85) },
      uTurn: { value: col('#8fb2ea', 0.9) },
      uDone: { value: col(C.green, 2.0) },
      uTip: { value: new THREE.Color(2.6, 4.0, 2.8) },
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
        float a = vWork > 0.5 ? 0.5 : 0.32;
        if (vOrder < uDrive) { c = uDone; a = 0.95; }
        float tip = 1.0 - smoothstep(0.0, 0.012, d);
        c = mix(c, uTip, tip * step(uPlot, 0.999));
        gl_FragColor = vec4(c, uOpacity * max(a, tip));
      }`,
    transparent: true,
    depthWrite: false,
    depthTest: false,
  });
}

/* Hatched coverage strips: worked ground, revealed behind the machine */
export function hatchMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uDrive: { value: 0 }, uOpacity: { value: 1 }, uCol: { value: col(C.green, 1.1) }, uSpacing: { value: 5 } },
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
        gl_FragColor = vec4(uCol, uOpacity * (0.07 + h * 0.38));
      }`,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    side: THREE.DoubleSide,
    extensions: { derivatives: true },
  });
}

/* Construction lines: long, faint guides that fade away from the model */
export function guideMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uOpacity: { value: 0 }, uColor: { value: col(C.line) }, uReach: { value: 14 }, uProgress: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute float aOrder; varying vec3 vW; varying float vOrder;
      void main(){ vOrder = aOrder; vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      uniform float uOpacity, uReach, uProgress; uniform vec3 uColor; varying vec3 vW; varying float vOrder;
      void main(){
        float r = length(vW.xz);
        if (r > uProgress * uReach * 1.6) discard;
        gl_FragColor = vec4(uColor, uOpacity * (1.0 - smoothstep(2.0, uReach, r)) * 0.32);
      }`,
    transparent: true,
    depthWrite: false,
  });
}

export function fanMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uOpacity: { value: 0 }, uColor: { value: col(C.green, 1.6) } },
    vertexShader: /* glsl */ `
      attribute float aFade; varying float vFade;
      void main(){ vFade = aFade; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uOpacity; uniform vec3 uColor; varying float vFade;
      void main(){ gl_FragColor = vec4(uColor, uOpacity * vFade); }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/* Final screen pass: paper mottling, vignette, grain, faint lens fringe (runs in display space) */
export const FinalShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uRes: { value: new THREE.Vector2(1, 1) },
    uNight: { value: 0 },
  },
  vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uTime; uniform vec2 uRes; uniform float uNight;
    varying vec2 vUv;
    float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
      return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
    void main(){
      vec2 uv = vUv;
      vec2 c = uv - 0.5; c.x *= uRes.x / uRes.y;
      float r = length(c);
      vec2 off = (uv - 0.5) * 0.0028 * r;
      vec3 col = vec3(texture2D(tDiffuse, uv + off).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - off).b);
      vec2 px = uv * uRes;
      float m = vnoise(px / 420.0) * 0.6 + vnoise(px / 70.0) * 0.4;
      col += vec3(0.6, 0.75, 1.0) * (m - 0.5) * 0.035 * (1.0 - uNight * 0.5);
      col *= mix(1.0, 0.5 - uNight * 0.12, smoothstep(0.3, 1.2, r));
      col += (hash(px + fract(uTime * 7.0) * 91.0) - 0.5) * 0.045;
      gl_FragColor = vec4(col, 1.0);
    }`,
};
