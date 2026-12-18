/**
 * Ported from B-h-a-v-y-a-T/yccehackkumbh2026_OptiML (main, commit 2e094c6) —
 * "Add voice agent animations". Changes: VaniSTEM `vani` palette (default),
 * import paths, TS 5.6 typed-array generics.
 */
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { VoiceOrbEmotion } from 'voice-ring';
import type { AudioMetrics, SpeakingPaletteId, SpeakingSphereStyle } from '../../types/voice';
import { demoSpeechMetrics, sampleAnalyserMetrics, sampleVoiceSpectrum } from '../../lib/audio';

interface SpherePaletteColors {
  blue: THREE.Color;
  violet: THREE.Color;
  magenta: THREE.Color;
  cyan: THREE.Color;
  warmFlare: THREE.Color;
  streak: THREE.Color;
  echo: THREE.Color;
}

const PALETTES: Record<SpeakingPaletteId, SpherePaletteColors> = {
  // VaniSTEM brand: Tomato Red #E04028 rims & rays, Slate Blue #485E75 halo, Oat White highlights
  // VaniSTEM light mode: deep slate + tomato pigments that read on Oat White
  vaniLight: {
    blue: new THREE.Color(0.28, 0.37, 0.46),
    violet: new THREE.Color(0.36, 0.40, 0.52),
    magenta: new THREE.Color(0.88, 0.25, 0.16),
    cyan: new THREE.Color(0.55, 0.64, 0.73),
    warmFlare: new THREE.Color(0.92, 0.34, 0.20),
    streak: new THREE.Color(0.95, 0.30, 0.16),
    echo: new THREE.Color(0.30, 0.42, 0.55),
  },
  vani: {
    blue: new THREE.Color(0.30, 0.45, 0.78),
    violet: new THREE.Color(0.52, 0.30, 0.52),
    magenta: new THREE.Color(1.0, 0.30, 0.17),
    cyan: new THREE.Color(0.96, 0.86, 0.70),
    warmFlare: new THREE.Color(1.0, 0.34, 0.12),
    streak: new THREE.Color(1.15, 0.32, 0.08),
    echo: new THREE.Color(0.56, 0.70, 0.98),
  },
  // Exact palette measured from the Dribbble screenshots
  aurora: {
    blue: new THREE.Color(0.08, 0.42, 1.0),
    violet: new THREE.Color(0.45, 0.14, 0.98),
    magenta: new THREE.Color(1.0, 0.20, 0.76),
    cyan: new THREE.Color(0.24, 0.68, 1.0),
    warmFlare: new THREE.Color(0.95, 0.26, 0.10),
    streak: new THREE.Color(1.15, 0.25, 0.05),
    echo: new THREE.Color(0.22, 0.56, 1.15),
  },
  cobalt: {
    blue: new THREE.Color(0.10, 0.35, 1.0),
    violet: new THREE.Color(0.32, 0.45, 0.98),
    magenta: new THREE.Color(0.22, 0.76, 1.0),
    cyan: new THREE.Color(0.45, 0.90, 1.0),
    warmFlare: new THREE.Color(0.22, 0.72, 1.0),
    streak: new THREE.Color(0.28, 0.78, 1.05),
    echo: new THREE.Color(0.25, 0.68, 1.15),
  },
  coral: {
    blue: new THREE.Color(0.86, 0.16, 0.52),
    violet: new THREE.Color(0.62, 0.16, 0.92),
    magenta: new THREE.Color(1.0, 0.34, 0.58),
    cyan: new THREE.Color(1.0, 0.62, 0.38),
    warmFlare: new THREE.Color(1.0, 0.36, 0.18),
    streak: new THREE.Color(1.15, 0.36, 0.12),
    echo: new THREE.Color(1.0, 0.48, 0.74),
  },
  emerald: {
    blue: new THREE.Color(0.05, 0.55, 0.85),
    violet: new THREE.Color(0.08, 0.72, 0.54),
    magenta: new THREE.Color(0.22, 0.88, 0.62),
    cyan: new THREE.Color(0.24, 0.78, 1.0),
    warmFlare: new THREE.Color(0.18, 0.85, 0.62),
    streak: new THREE.Color(0.20, 0.92, 0.64),
    echo: new THREE.Color(0.26, 0.84, 0.92),
  },
};

const EMOTION_ACCENTS: Record<VoiceOrbEmotion, THREE.Color> = {
  positive: new THREE.Color(0.20, 0.88, 0.60),
  negative: new THREE.Color(1.0, 0.28, 0.38),
  calm: new THREE.Color(0.24, 0.74, 1.0),
};

const VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// O(1) Polar SDF + Filmic Tone-Mapped GLSL Shader matching the Dribbble screenshots
const FRAGMENT_SHADER = /* glsl */ `
precision highp float;

#define TAU 6.28318530718
#define PI 3.14159265359
#define SPOKES 72.0

uniform float uTime;
uniform float uSize;
uniform float uLevel;
uniform float uLow;
uniform float uMid;
uniform float uHigh;
uniform float uTurbulence;
uniform float uGlassRim;
uniform float uCoreGlow;
uniform float uDotScale;
uniform float uCrest1;

uniform vec3 uColBlue;
uniform vec3 uColViolet;
uniform vec3 uColMagenta;
uniform vec3 uColCyan;
uniform vec3 uColWarm;
uniform vec3 uColStreak;
uniform vec3 uColEcho;

uniform sampler2D uSpokeTex;
// 0 = original glow-on-black, 1 = VaniSTEM light mode (ink on oat paper)
uniform float uLight;
uniform vec3 uPaper;
uniform vec3 uInk;

varying vec2 vUv;

float wrapAngle(float a) {
  return atan(sin(a), cos(a));
}

vec3 conic4(float a, float phase, vec3 c0, vec3 c1, vec3 c2, vec3 c3) {
  float u = fract((a + phase) / TAU);
  float seg = u * 4.0;
  float idx = floor(seg);
  float f = fract(seg);
  if (idx < 0.5) return mix(c0, c1, f);
  if (idx < 1.5) return mix(c1, c2, f);
  if (idx < 2.5) return mix(c2, c3, f);
  return mix(c3, c0, f);
}

vec2 ringField(vec2 p, vec2 off, vec2 radScale, float rot, float targetR, float sigma) {
  vec2 q = p - off;
  float c = cos(rot);
  float s = sin(rot);
  vec2 e = vec2(q.x * c + q.y * s, -q.x * s + q.y * c) / radScale;
  float d = length(e);
  float val = exp(-((d - targetR) * (d - targetR)) / (2.0 * sigma * sigma));
  float a = atan(q.y, q.x);
  return vec2(val, a);
}

float boxSdf(vec2 p, vec2 halfSize, float radius) {
  vec2 q = max(abs(p) - halfSize + radius, 0.0);
  return length(q) - radius;
}

void main() {
  // Normalized coordinates centered at (0,0), where sphere glass radius R = 1.0 maps to 40% of canvas
  vec2 p = (vUv - 0.5) / 0.40;
  // Flip Y so +Y points down like Canvas/screen coords (theta=PI/2 is bottom, -PI/2 is top)
  p.y = -p.y;

  float r = length(p);
  float theta = atan(p.y, p.x);

  float voiceWobble = 1.0 + 0.45 * uLevel * uTurbulence;
  float t = uTime;

  vec3 col = vec3(0.0);

  // 1. Lush saturated outer electric-blue / deep-violet / hot-magenta halo ring
  vec2 offAura = vec2(-0.025 * cos(t * 0.45), -0.012 * sin(t * 0.37)) * voiceWobble;
  vec2 rfAura = ringField(p, offAura, vec2(1.032, 1.002), 0.25 + t * 0.12, 1.015, 0.088);
  vec3 cAura = conic4(rfAura.y, 0.65 + t * 0.42, uColBlue, uColViolet, uColMagenta, uColCyan);
  col += cAura * rfAura.x * (1.05 + 0.28 * uLevel) * uCoreGlow;

  // 2. Warm coral-orange plasma flare swelling outside the upper rim
  float flareAng = -PI * 0.62 + 0.65 * sin(t * 0.36) + t * 0.14;
  vec2 flarePos = vec2(cos(flareAng), sin(flareAng)) * 1.02;
  float flareDist = length(p - flarePos);
  col += uColWarm * exp(-(flareDist * flareDist) / (2.0 * 0.21 * 0.21)) * (0.58 + 0.35 * uLow) * uCoreGlow;

  // 3. Eccentric outer crescent torus (peels subtly away to create glassy double-rim gap)
  vec2 offOuter = vec2(-0.036 * cos(t * 0.52 + 0.4), -0.014 * sin(t * 0.61)) * voiceWobble;
  vec2 rfOuter = ringField(p, offOuter, vec2(1.038, 1.004), -0.35 + t * 0.15, 0.985, 0.025);
  vec3 cOuter = conic4(rfOuter.y, 1.15 + t * 0.45, uColCyan, uColViolet, uColMagenta, uColBlue);
  float wOuter = 0.52 + 0.48 * cos(rfOuter.y - (PI * 0.88 + t * 0.22));
  col += cOuter * (rfOuter.x * wOuter) * (0.88 + 0.22 * uMid) * uGlassRim;

  // Crisp bright outer glass hairline
  vec2 rfHair = ringField(p, offOuter, vec2(1.038, 1.004), -0.35 + t * 0.15, 1.008, 0.0058);
  float wHair = clamp(0.15 + 0.85 * cos(rfHair.y - (PI * 0.85 + t * 0.22)), 0.0, 1.0);
  col += mix(vec3(0.80, 0.88, 1.0), uInk, uLight) * (rfHair.x * wHair) * 0.78 * uGlassRim;

  // 4. Dark shadow valley separating outer blue ring from inner pink torus
  float valley = exp(-((r - 0.955) * (r - 0.955)) / (2.0 * 0.019 * 0.019));
  col *= (1.0 - 0.44 * valley);

  // 5. Inner thick hot-pink / magenta torus ribbon
  vec2 offInner = vec2(0.018 * cos(t * 0.58 + 2.0), 0.010 * sin(t * 0.49 + 1.1)) * voiceWobble;
  vec2 rfInner = ringField(p, offInner, vec2(0.996, 1.015), 0.5 - t * 0.14, 0.905, 0.036);
  vec3 cInner = conic4(rfInner.y, -0.25 - t * 0.35, uColMagenta, uColViolet, mix(uColMagenta, vec3(1.0, 0.5, 0.9), 0.45), uColMagenta);
  col += cInner * rfInner.x * (1.08 + 0.24 * uLevel) * uGlassRim;

  // Inner specular pink rim arc
  vec2 rfInHi = ringField(p, offInner, vec2(0.996, 1.015), 0.5 - t * 0.14, 0.916, 0.009);
  float wInHi = 0.40 + 0.60 * cos(rfInHi.y + PI * 0.45 - t * 0.32);
  col += vec3(1.0, 0.58, 0.94) * (rfInHi.x * wInHi) * 0.76 * uGlassRim;

  // 6. Pure Obsidian Dark Glass Center
  float glassDark = clamp((r - 0.75) / 0.14, 0.0, 1.0);
  col *= (0.02 + 0.98 * glassDark);

  // 7. Inside Dark Glass Sphere: Rotating Curved Softbox Reflections & Thin-Film Rainbow Dispersion
  float specDir = -PI * 0.26 + t * 0.34;
  float iridDir = specDir + PI * 0.94;

  // Thin-film rainbow edge refraction (emerald -> amber -> violet) on opposite side
  float insideMask = clamp((0.89 - r) / 0.03, 0.0, 1.0) * clamp((r - 0.56) / 0.24, 0.0, 1.0);
  float dIrid = wrapAngle(theta - iridDir);
  float iridArc = exp(-(dIrid * dIrid) / (2.0 * 0.65 * 0.65));
  float rShift = clamp((r - 0.68) / 0.20, 0.0, 1.0);
  vec3 rainbow = clamp(vec3(
    0.24 * rShift + 0.16 * sin(rShift * 3.2),
    0.38 * sin(rShift * 2.7 + 0.4),
    0.14 * cos(rShift * 2.5 + 1.0) + 0.06
  ), 0.0, 1.0);
  col += rainbow * (insideMask * iridArc) * 0.72 * uGlassRim * (1.0 - uLight);

  // Double curved studio softbox specular bands inside the dome
  float dSpec = wrapAngle(theta - specDir);
  float specTaper = exp(-(dSpec * dSpec) / (2.0 * 0.42 * 0.42));
  float s1 = exp(-((r - 0.83) * (r - 0.83)) / (2.0 * 0.015 * 0.015)) * specTaper * 0.32;
  float s2 = exp(-((r - 0.75) * (r - 0.75)) / (2.0 * 0.012 * 0.012)) * specTaper * 0.19;
  float s3 = exp(-((r - 0.68) * (r - 0.68)) / (2.0 * 0.009 * 0.009)) * specTaper * 0.08;
  col += vec3(0.76, 0.84, 1.0) * (s1 + s2 + s3) * uGlassRim;

  // 8. O(1) Polar SDF Radial Dotted LED Equalizer
  float angStep = TAU / SPOKES;
  float thPos = mod(theta, TAU);
  float spokeIdx = mod(floor(thPos / angStep + 0.5), SPOKES);
  float spokeTh = spokeIdx * angStep;
  float dTh = wrapAngle(theta - spokeTh);

  float uTan = dTh * r;
  float rBase = 0.925;
  float radStep = 0.044;

  // Fetch temporally smoothed spoke height (0..1) from 72x1 DataTexture
  float eqH = texture2D(uSpokeTex, vec2((spokeIdx + 0.5) / SPOKES, 0.5)).r * uDotScale;
  float dotsIn = floor(eqH * 7.2 + 0.5);
  float dotsOut = min(5.0, ceil(dotsIn * 0.68));

  // Localized electric cobalt-blue aura boost behind the active outward mountain
  float dCrest = wrapAngle(theta - uCrest1);
  float eqAura = exp(-(dCrest * dCrest) / (2.0 * 0.28 * 0.28)) * exp(-((r - 1.03) * (r - 1.03)) / (2.0 * 0.08 * 0.08));
  col += uColEcho * eqAura * (0.45 + 0.45 * uLevel) * uCoreGlow;

  float kSlot = floor((r - rBase) / radStep + 0.5);
  float uRad = r - (rBase + kSlot * radStep);

  float isActive = step(1.5, dotsIn);
  vec2 halfDim = mix(vec2(0.0145, 0.0068), vec2(0.0225, 0.0125), isActive);

  float inMask = step(kSlot, 0.5) * step(-dotsIn - 0.5, kSlot);
  float blurArc = pow(max(0.0, cos(wrapAngle(spokeTh - (0.05 + t * 0.34)))), 1.4);
  float isBaseOnly = (1.0 - isActive) * step(0.2, blurArc);

  float sdfSharp = boxSdf(vec2(uTan, uRad), halfDim, 0.0035);
  float aa = 1.25 / max(40.0, uSize * 0.40);
  float tileSharp = clamp(1.0 - sdfSharp / aa, 0.0, 1.0) * inMask;

  float sharpFade = mix(1.0, 1.0 - blurArc * 0.85, isBaseOnly);
  float tileGlow = exp(-max(sdfSharp, 0.0) / 0.015) * inMask * mix(0.16, 0.42, isActive);

  col += mix(vec3(1.38, 1.30, 1.40), uInk * 1.6, uLight) * (tileSharp * sharpFade);
  col += mix(uColViolet, uColMagenta, 0.6) * tileGlow;

  // Defocused soft pink-white pills along the blurred half of the perimeter
  float sdfSoftPill = boxSdf(vec2(uTan, r - (rBase + 0.014)), vec2(0.022, 0.036), 0.010);
  float softPill = exp(-max(sdfSoftPill, 0.0) / 0.018) * blurArc * (1.0 - isActive);
  col += mix(vec3(0.90, 0.55, 0.98), uInk, uLight) * softPill * 0.62;

  // Outward Progressively-Blurred Electric Cobalt-Blue Echo Dots (k = 1..dotsOut)
  float outMask = step(0.5, kSlot) * step(kSlot, dotsOut + 0.5);
  float kPos = max(kSlot, 1.0);
  float blurSigma = 0.007 + kPos * 0.0052;
  float sdfOut = boxSdf(vec2(uTan, uRad), vec2(0.0175, 0.0095), 0.005);
  float echoVal = exp(-(max(sdfOut, 0.0) * max(sdfOut, 0.0)) / (2.0 * blurSigma * blurSigma)) * outMask;
  float fadeOut = pow(max(0.0, 1.0 - (kPos - 0.5) / (dotsOut + 0.75)), 1.2);
  vec3 echoColor = mix(vec3(0.75, 0.88, 1.15), uColEcho, clamp((kPos - 1.0) / 3.0, 0.0, 1.0));
  col += echoColor * echoVal * fadeOut * max(0.45, eqH) * 1.45;

  // 9. Straight VERTICAL Crimson-Orange Optical Rays rising from column peaks
  if (r < 0.96 && r > 0.42) {
    float rayAcc = 0.0;
    for (int i = 0; i < 72; i++) {
      float fi = float(i);
      float h_i = texture2D(uSpokeTex, vec2((fi + 0.5) / SPOKES, 0.5)).r * uDotScale;
      float di = floor(h_i * 7.2 + 0.5);
      if (di >= 2.0) {
        float th_i = fi * angStep;
        float rTip = rBase - di * radStep;
        vec2 tip = vec2(cos(th_i), sin(th_i)) * rTip;
        float xDiff = abs(p.x - tip.x);
        if (xDiff < 0.018) {
          float yDist = (tip.y + 0.055) - p.y;
          float rayLen = 0.16 + 0.14 * h_i;
          if (yDist >= 0.0 && yDist <= rayLen) {
            float xProf = exp(-(xDiff * xDiff) / (2.0 * 0.0050 * 0.0050));
            float yProf = pow(max(1.0 - yDist / rayLen, 0.0001), 1.65);
            rayAcc += xProf * yProf * h_i;
          }
        }
      }
    }
    col += uColStreak * rayAcc * 0.85;
  }

  // Filmic soft-shoulder tone mapping (keeps cobalt, violet, and pink deeply saturated)
  vec3 tone = 1.0 - exp(-col * 1.15);

  // Pure obsidian inside the orb, soft glow alpha falloff outside
  float lum = max(tone.r, max(tone.g, tone.b));
  float interiorAlpha = 1.0 - smoothstep(0.88, 1.04, r);
  float alpha = clamp(max(interiorAlpha, lum * 1.85), 0.0, 1.0);

  if (uLight > 0.5) {
    // Light mode: glow becomes ink pigment laid on an oat-paper disc.
    // crisp ink inside the bead, faint wash for the outer halo
    float halo = 1.0 - smoothstep(0.98, 1.12, r);
    float cov = smoothstep(0.06, 0.55, lum) * mix(0.35, 1.0, halo);
    vec3 pigment = tone / max(lum, 0.001) * 0.72;
    // soft paper shading toward the rim so the disc reads as a glass bead, not a hole
    vec3 paper = uPaper * (1.0 - 0.06 * smoothstep(0.2, 0.86, r));
    float aOut = interiorAlpha + (1.0 - interiorAlpha) * cov;
    vec3 rgb = (paper * interiorAlpha * (1.0 - cov) + pigment * cov) / max(aOut, 0.001);
    gl_FragColor = vec4(rgb, aOut);
    return;
  }

  gl_FragColor = vec4(tone, alpha);
}
`;

export interface SpeakingSphereProps {
  /** Square canvas size in CSS px */
  size?: number;
  /** Whether the assistant is actively speaking */
  active?: boolean;
  /** Optional Web Audio AnalyserNode (from mic test or TTS audio stream) */
  analyser?: AnalyserNode | null;
  /** Optional 0..1 level or frame-sampled getter */
  level?: number | (() => number);
  /** Optional multi-band metrics getter */
  metrics?: () => AudioMetrics;
  /** Input sensitivity multiplier */
  sensitivity?: number;
  /** Optional emotion color accent */
  emotion?: VoiceOrbEmotion | null;
  /** `light` lays the sphere on an oat-paper disc with ink colours. */
  appearance?: 'dark' | 'light';
  /** Visual & equalizer tuning knobs */
  sphereStyle?: Partial<SpeakingSphereStyle>;
  paused?: boolean;
  onLevel?: (level: number) => void;
  className?: string;
}

const DEFAULT_STYLE: SpeakingSphereStyle = {
  palette: 'vani',
  turbulence: 1.05,
  glassRim: 1.15,
  coreGlow: 1.15,
  particles: 1.0,
  speed: 1.0,
};

const SPOKE_COUNT = 72;
const SPEC_BINS = 24;
const TAU = Math.PI * 2;
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

function angleDiff(a: number, b: number): number {
  let d = (a - b) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}

/**
 * WebGL Polar-SDF recreation of the Dribbble "Sphere - AI Assistant" speaking animation:
 * obsidian glass orb with rotating curved specular bands and thin-film rainbow edge refraction,
 * eccentric electric-blue/violet/magenta neon rims, 72-spoke radial LED dot matrix with
 * outward blurred cobalt echo dots, and vertical screen-space crimson-orange rays.
 */
export function SpeakingSphere({
  size = 280,
  active = true,
  analyser = null,
  level,
  metrics,
  sensitivity = 1.25,
  emotion = null,
  sphereStyle,
  paused = false,
  onLevel,
  className,
  appearance = 'dark',
}: SpeakingSphereProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState(false);

  const mergedStyle: SpeakingSphereStyle = { ...DEFAULT_STYLE, ...sphereStyle };

  const liveRef = useRef({
    active,
    analyser,
    level,
    metrics,
    sensitivity,
    emotion,
    style: mergedStyle,
    paused,
    onLevel,
    appearance,
  });
  liveRef.current = {
    active,
    analyser,
    level,
    metrics,
    sensitivity,
    emotion,
    style: mergedStyle,
    paused,
    onLevel,
    appearance,
  };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        premultipliedAlpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError(true);
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(size, size);
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = `${size}px`;
    renderer.domElement.style.height = `${size}px`;

    host.innerHTML = '';
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    const spokeBytes = new Uint8Array(SPOKE_COUNT * 4);
    const spokeTex = new THREE.DataTexture(spokeBytes, SPOKE_COUNT, 1, THREE.RGBAFormat);
    spokeTex.minFilter = THREE.NearestFilter;
    spokeTex.magFilter = THREE.NearestFilter;
    spokeTex.needsUpdate = true;

    const initPal = PALETTES[liveRef.current.style.palette];

    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uSize: { value: size * dpr },
        uLevel: { value: 0 },
        uLow: { value: 0 },
        uMid: { value: 0 },
        uHigh: { value: 0 },
        uTurbulence: { value: liveRef.current.style.turbulence },
        uGlassRim: { value: liveRef.current.style.glassRim },
        uCoreGlow: { value: liveRef.current.style.coreGlow },
        uDotScale: { value: liveRef.current.style.particles },
        uCrest1: { value: Math.PI * 0.68 },
        uColBlue: { value: initPal.blue.clone() },
        uColViolet: { value: initPal.violet.clone() },
        uColMagenta: { value: initPal.magenta.clone() },
        uColCyan: { value: initPal.cyan.clone() },
        uColWarm: { value: initPal.warmFlare.clone() },
        uColStreak: { value: initPal.streak.clone() },
        uColEcho: { value: initPal.echo.clone() },
        uSpokeTex: { value: spokeTex },
        uLight: { value: liveRef.current.appearance === 'light' ? 1 : 0 },
        uPaper: { value: new THREE.Color(0.969, 0.949, 0.914) },
        uInk: { value: new THREE.Color(0.28, 0.37, 0.46) },
      },
    });

    const quadGeo = new THREE.PlaneGeometry(2, 2);
    const quad = new THREE.Mesh(quadGeo, material);
    scene.add(quad);

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    let freqBuffer: Uint8Array | null = null;
    let timeBuffer: Float32Array | null = null;
    const voiceBins = new Float32Array(SPEC_BINS);
    const spokeEnv = new Float32Array(SPOKE_COUNT);

    let simTime = 0;
    let lastMs = performance.now();
    const smooth: AudioMetrics = { level: 0, low: 0, mid: 0, high: 0 };

    const curBlue = initPal.blue.clone();
    const curViolet = initPal.violet.clone();
    const curMagenta = initPal.magenta.clone();
    const curCyan = initPal.cyan.clone();
    const curWarm = initPal.warmFlare.clone();
    const curStreak = initPal.streak.clone();
    const curEcho = initPal.echo.clone();
    const tmpTint = new THREE.Color();

    let rafId = 0;

    const tick = (nowMs: number) => {
      rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastMs) / 1000));
      lastMs = nowMs;

      const cur = liveRef.current;
      const style = cur.style;

      if (!cur.paused) {
        const rate = reducedMotion ? 0.25 : style.speed;
        simTime += dt * rate * (0.9 + smooth.level * 0.65);
      }

      // Resolve audio source
      let target: AudioMetrics;
      let hasSpectrum = false;
      if (cur.analyser) {
        if (!freqBuffer || freqBuffer.length !== cur.analyser.frequencyBinCount) {
          freqBuffer = new Uint8Array(new ArrayBuffer(cur.analyser.frequencyBinCount));
        }
        if (!timeBuffer || timeBuffer.length !== cur.analyser.fftSize) {
          timeBuffer = new Float32Array(new ArrayBuffer(cur.analyser.fftSize * 4));
        }
        target = sampleAnalyserMetrics(cur.analyser, freqBuffer, timeBuffer, cur.sensitivity);
        sampleVoiceSpectrum(cur.analyser, freqBuffer, voiceBins, cur.sensitivity);
        hasSpectrum = true;
      } else if (cur.metrics) {
        target = cur.metrics();
      } else if (cur.level != null) {
        const raw = typeof cur.level === 'function' ? cur.level() : cur.level;
        const scaled = clamp01(raw * cur.sensitivity);
        target = {
          level: scaled,
          low: scaled * (0.8 + 0.2 * Math.sin(simTime * 3.1)),
          mid: scaled * (0.85 + 0.15 * Math.cos(simTime * 5.0)),
          high: scaled * (0.65 + 0.35 * Math.sin(simTime * 7.8)),
        };
      } else {
        target = demoSpeechMetrics(nowMs / 1000, cur.active);
      }

      if (!cur.active && cur.level == null && !cur.analyser && !cur.metrics) {
        target = demoSpeechMetrics(nowMs / 1000, false);
      }

      const smoothBand = (prev: number, next: number) => {
        const tau = next > prev ? 0.04 : 0.18;
        return prev + (next - prev) * (1 - Math.exp(-dt / tau));
      };
      smooth.level = smoothBand(smooth.level, target.level);
      smooth.low = smoothBand(smooth.low, target.low);
      smooth.mid = smoothBand(smooth.mid, target.mid);
      smooth.high = smoothBand(smooth.high, target.high);

      cur.onLevel?.(smooth.level);

      // Update 72 radial equalizer spokes
      const voiceBoost = cur.active ? smooth.level : smooth.level * 0.25;
      const crest1 =
        Math.PI * 0.5 + 0.85 * Math.sin(simTime * 0.42) + 0.32 * Math.cos(simTime * 0.27);
      const crest2 = crest1 + Math.PI + 0.35 * Math.sin(simTime * 0.58);
      const crest2Presence = Math.max(0, Math.sin(simTime * 0.49 - 0.5));
      const eqPower = (0.14 + 0.96 * voiceBoost) * style.turbulence;

      for (let i = 0; i < SPOKE_COUNT; i++) {
        const theta = (i / SPOKE_COUNT) * TAU;
        const d1 = angleDiff(theta, crest1);
        const d2 = angleDiff(theta, crest2);

        const w1 = Math.exp(-(d1 * d1) / (2 * 0.24 * 0.24));
        const w2 = 0.44 * crest2Presence * Math.exp(-(d2 * d2) / (2 * 0.20 * 0.20));

        const relOffset = Math.min(1, Math.abs(d1) / 0.65);
        const vocalBin = Math.min(SPEC_BINS - 1, Math.floor(relOffset * 16));
        const binVal = hasSpectrum
          ? Math.max(smooth.level * 0.55, voiceBins[vocalBin] * 0.85 + smooth.mid * 0.28)
          : 0.82 + 0.18 * Math.sin(i * 0.72 + simTime * 6.4);

        const targetH = clamp01((w1 + w2) * eqPower * (0.52 + 0.62 * binVal));
        const tau = targetH > spokeEnv[i] ? 0.038 : 0.15;
        spokeEnv[i] += (targetH - spokeEnv[i]) * (1 - Math.exp(-dt / tau));

        const byteVal = Math.round(clamp01(spokeEnv[i]) * 255);
        spokeBytes[i * 4] = byteVal;
        spokeBytes[i * 4 + 1] = byteVal;
        spokeBytes[i * 4 + 2] = byteVal;
        spokeBytes[i * 4 + 3] = 255;
      }
      spokeTex.needsUpdate = true;

      // Smooth palette & emotion transitions
      const targetPal = PALETTES[style.palette];
      const palLerp = 1 - Math.exp(-dt / 0.35);
      curBlue.lerp(targetPal.blue, palLerp);
      curViolet.lerp(targetPal.violet, palLerp);
      curMagenta.lerp(targetPal.magenta, palLerp);
      curCyan.lerp(targetPal.cyan, palLerp);

      tmpTint.copy(targetPal.warmFlare);
      if (cur.emotion) tmpTint.lerp(EMOTION_ACCENTS[cur.emotion], 0.6);
      curWarm.lerp(tmpTint, palLerp);

      curStreak.lerp(targetPal.streak, palLerp);
      curEcho.lerp(targetPal.echo, palLerp);

      // Push uniforms
      const u = material.uniforms;
      u.uLight.value = cur.appearance === 'light' ? 1 : 0;
      u.uTime.value = simTime;
      u.uLevel.value = smooth.level;
      u.uLow.value = smooth.low;
      u.uMid.value = smooth.mid;
      u.uHigh.value = smooth.high;
      u.uTurbulence.value = style.turbulence;
      u.uGlassRim.value = style.glassRim;
      u.uCoreGlow.value = style.coreGlow;
      u.uDotScale.value = style.particles;
      u.uCrest1.value = crest1;
      u.uColBlue.value.copy(curBlue);
      u.uColViolet.value.copy(curViolet);
      u.uColMagenta.value.copy(curMagenta);
      u.uColCyan.value.copy(curCyan);
      u.uColWarm.value.copy(curWarm);
      u.uColStreak.value.copy(curStreak);
      u.uColEcho.value.copy(curEcho);

      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      quadGeo.dispose();
      material.dispose();
      spokeTex.dispose();
      renderer.dispose();
      // Release the GL context now; browsers cap live contexts (~16) and the
      // landing ↔ studio switch remounts several orbs.
      renderer.forceContextLoss();
      renderer.domElement.remove();
    };
  }, [size]);

  if (webglError) {
    return (
      <div
        className={className}
        style={{
          width: size,
          height: size,
          display: 'grid',
          placeItems: 'center',
          borderRadius: '50%',
          background: '#000',
          border: '2px solid #8b3dff',
          color: '#e2e8f0',
          fontSize: 12,
        }}
      >
        WebGL unavailable
      </div>
    );
  }

  return (
    <div
      ref={hostRef}
      className={className}
      role="img"
      aria-label={active ? 'AI voice assistant speaking sphere animation' : 'AI voice assistant sphere'}
      style={{
        width: size,
        height: size,
        position: 'relative',
      }}
    />
  );
}
