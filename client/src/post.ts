import * as THREE from 'three'
import type { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import type { MapId } from '../../shared/maps'

// The last pass, after tone mapping: each map's color grade, a touch of lens fringing toward the corners, the vignette
// and film grain, all in one go (one full-screen pass instead of three).
type Grade = { saturation: number; contrast: number; lift: [number, number, number]; gain: [number, number, number] }
export const GRADES: Record<MapId, Grade> = {
  cyberpunk: { saturation: 1.14, contrast: 1.06, lift: [0.0, 0.012, 0.03], gain: [1.03, 0.98, 1.04] }, // teal shadows, magenta highlights
  jungle: { saturation: 1.1, contrast: 1.06, lift: [0.0, 0.014, 0.012], gain: [1.04, 1.02, 0.94] }, // green shade, warm light
  moon: { saturation: 1.03, contrast: 1.08, lift: [0.0, 0.006, 0.022], gain: [1.0, 1.0, 1.02] }, // cold, crisp
  desert: { saturation: 1.08, contrast: 1.06, lift: [0.01, 0.004, 0.02], gain: [1.05, 1.0, 0.92] }, // violet dusk in the shadows, warm sand in the light
}

// The helmet visor's frost: ice crystals (feathery branches growing in from the rim) in red, a soft cloudy noise in
// green for the mist's ragged edge. Drawn once, tiled.
function frostTexture() {
  const S = 256
  const c = Object.assign(document.createElement('canvas'), { width: S, height: S })
  const g = c.getContext('2d')!
  g.fillStyle = '#000'
  g.fillRect(0, 0, S, S)
  // green: soft blobs, wrapped round the edges so the tile has no seam
  for (let i = 0; i < 90; i++) {
    const x = Math.random() * S, y = Math.random() * S, r = 10 + Math.random() * 40
    for (const [ox, oy] of [[0, 0], [S, 0], [-S, 0], [0, S], [0, -S]]) {
      const grad = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r)
      grad.addColorStop(0, 'rgba(0,255,0,0.22)')
      grad.addColorStop(1, 'rgba(0,255,0,0)')
      g.fillStyle = grad
      g.fillRect(x + ox - r, y + oy - r, 2 * r, 2 * r)
    }
  }
  // red: dendrites, each a spine with side branches at 60°, the way frost feathers grow
  g.globalCompositeOperation = 'lighter'
  g.strokeStyle = 'rgba(255,0,0,0.55)'
  g.lineCap = 'round'
  const branch = (x: number, y: number, a: number, len: number, depth: number) => {
    if (len < 2) return
    const ex = x + Math.cos(a) * len, ey = y + Math.sin(a) * len
    g.lineWidth = Math.max(0.6, depth * 0.7)
    g.beginPath()
    g.moveTo(x, y)
    g.lineTo(ex, ey)
    g.stroke()
    if (depth <= 0) return
    for (let k = 1; k < 5; k++) {
      const t = k / 5, bx = x + (ex - x) * t, by = y + (ey - y) * t
      branch(bx, by, a + Math.PI / 3, len * 0.35 * (1 - t * 0.5), depth - 1)
      branch(bx, by, a - Math.PI / 3, len * 0.35 * (1 - t * 0.5), depth - 1)
    }
  }
  for (let i = 0; i < 26; i++) branch(Math.random() * S, Math.random() * S, Math.random() * Math.PI * 2, 18 + Math.random() * 30, 2)
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  return t
}

export const FinishShader = {
  name: 'FinishShader',
  uniforms: {
    tDiffuse: { value: null },
    time: { value: 0 },
    mist: { value: 0 }, // the visor misting from the bottom as you breathe out hard, 0..1
    frost: { value: 0 }, // frost growing in from the visor's rim (the ice mine's shadow), 0..1
    frostMap: { value: frostTexture() },
    aspect: { value: 1 },
    grain: { value: 0.1 },
    darkness: { value: 1.25 },
    aberration: { value: 0.005 },
    saturation: { value: 1 },
    contrast: { value: 1 },
    lift: { value: new THREE.Vector3() },
    gain: { value: new THREE.Vector3(1, 1, 1) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse, frostMap;
    uniform float time, grain, darkness, aberration, saturation, contrast, mist, frost, aspect;
    uniform vec3 lift, gain;
    varying vec2 vUv;
    float rand(vec2 co) { return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec2 d = vUv - 0.5;
      float r2 = dot(d, d);
      vec2 off = d * r2 * aberration; // red and blue part a little toward the corners, as through a real lens
      vec4 base = texture2D(tDiffuse, vUv);
      vec3 c = vec3(texture2D(tDiffuse, vUv + off).r, base.g, texture2D(tDiffuse, vUv - off).b);
      // The visor (only in a suit, with something on it): mist rises from the bottom edge, ragged; frost creeps in from
      // the rim. Where either lies, the view behind blurs (four taps) and goes milky.
      float veil = 0.0, ice = 0.0;
      if (mist + frost > 0.001) {
        vec2 tile = vUv * vec2(aspect, 1.0);
        vec4 f = texture2D(frostMap, tile * 1.4 + vec2(0.0, time * 0.004));
        veil = mist * smoothstep(0.55, 0.05, vUv.y + (f.g - 0.3) * 0.35);
        float rim = length(d * vec2(aspect * 0.85, 1.0));
        ice = frost * smoothstep(0.62 - 0.32 * frost, 0.75, rim + (f.g - 0.3) * 0.18);
        float k = max(veil, ice);
        vec2 px = vec2(0.012 / aspect, 0.012) * k;
        vec3 blur = (texture2D(tDiffuse, vUv + px).rgb + texture2D(tDiffuse, vUv - px).rgb + texture2D(tDiffuse, vUv + vec2(px.x, -px.y)).rgb + texture2D(tDiffuse, vUv + vec2(-px.x, px.y)).rgb) * 0.25;
        c = mix(c, blur, min(1.0, k * 1.5));
        ice *= 0.35 + 0.65 * f.r; // the crystals themselves catch the light
      }
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, saturation);
      c = (c - 0.5) * contrast + 0.5;
      c = clamp(c, 0.0, 1.0);
      c = c * gain + lift * (1.0 - c); // tint the highlights (gain) and the shadows (lift)
      c = mix(c, vec3(0.62, 0.66, 0.7) + c * 0.25, veil * 0.55); // breath on the glass
      c = mix(c, vec3(0.8, 0.88, 0.96), ice * 0.75); // frost
      c = mix(c, vec3(1.0 - darkness), r2); // vignette
      c += c * clamp(0.1 + rand(fract(vUv + time)), 0.0, 1.0) * grain; // grain
      gl_FragColor = vec4(c, base.a);
    }`,
}

// Keeps the frame rate and thermals steady: caps pixel ratio at 1× so Retina/high-DPI screens don't burn GPU fillrate,
// and avoids mid-game renderer.setSize() calls that clear the canvas and cause 1-frame black flickers.
export function adaptive(renderer: THREE.WebGLRenderer, composer: EffectComposer) {
  const ratio = Math.min(devicePixelRatio, 1)
  renderer.setPixelRatio(ratio)
  composer.setPixelRatio(ratio)
  renderer.setSize(innerWidth, innerHeight)
  composer.setSize(innerWidth, innerHeight)
  return {
    get ratio() {
      return ratio
    },
    tick(_ms: number) {},
  }
}
