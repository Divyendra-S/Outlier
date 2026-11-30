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
}

export const FinishShader = {
  name: 'FinishShader',
  uniforms: {
    tDiffuse: { value: null },
    time: { value: 0 },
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
    uniform sampler2D tDiffuse;
    uniform float time, grain, darkness, aberration, saturation, contrast;
    uniform vec3 lift, gain;
    varying vec2 vUv;
    float rand(vec2 co) { return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec2 d = vUv - 0.5;
      float r2 = dot(d, d);
      vec2 off = d * r2 * aberration; // red and blue part a little toward the corners, as through a real lens
      vec4 base = texture2D(tDiffuse, vUv);
      vec3 c = vec3(texture2D(tDiffuse, vUv + off).r, base.g, texture2D(tDiffuse, vUv - off).b);
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, saturation);
      c = (c - 0.5) * contrast + 0.5;
      c = clamp(c, 0.0, 1.0);
      c = c * gain + lift * (1.0 - c); // tint the highlights (gain) and the shadows (lift)
      c = mix(c, vec3(1.0 - darkness), r2); // vignette
      c += c * clamp(0.1 + rand(fract(vUv + time)), 0.0, 1.0) * grain; // grain
      gl_FragColor = vec4(c, base.a);
    }`,
}

// Keeps the frame rate up: renders fewer pixels while frames run slow, more again once there's room.
// The steps run from the screen's own resolution (at most 1.5x: with MSAA on, more is hard to tell apart) down to
// half of it. Under ~48 fps for a second or so we drop a step, then check it helped: if frames aren't quicker, the
// pixels weren't the problem (the CPU is busy, say), so the step goes back. After 8 s at a steady 60 we try a step
// up; one that proved too much is left alone for 30 s.
export function adaptive(renderer: THREE.WebGLRenderer, composer: EffectComposer) {
  const top = Math.min(devicePixelRatio, 1.5)
  const steps = [1, 0.85, 0.72, 0.6, 0.5].map(k => Math.max(0.5, top * k))
  let level = 0
  let avg = 16.7 // ms a frame, smoothed
  let since = 0 // ms since the last change
  let judging: number | undefined // after a drop: the frame time before it
  let hold = 0 // ms before we drop again (a drop that didn't help)
  const banned = new Map<number, number>() // level -> ms it's off-limits for
  const apply = () => {
    const r = steps[level]
    renderer.setPixelRatio(r)
    composer.setPixelRatio(r)
    renderer.setSize(innerWidth, innerHeight)
    composer.setSize(innerWidth, innerHeight)
    since = 0
  }
  apply()
  return {
    get ratio() {
      return steps[level]
    },
    // every frame, with how long it took (ms)
    tick(ms: number) {
      if (ms > 1000) return void (since = 0) // the tab was hidden
      avg += (Math.min(ms, 50) - avg) * 0.05 // a one-off hitch (a shader compiling) only nudges it
      since += ms
      hold = Math.max(0, hold - ms)
      for (const [l, t] of banned) t - ms <= 0 ? banned.delete(l) : banned.set(l, t - ms)
      if (since < 1500) return
      if (judging !== undefined) {
        if (avg > judging * 0.9) banned.delete(--level), apply(), (hold = 15000) // no quicker: put it back
        judging = undefined
      } else if (avg > 21 && !hold && level < steps.length - 1) {
        banned.set(level, 30000)
        judging = avg
        level++
        apply()
      } else if (since > 8000 && avg < 17.6 && level > 0 && !banned.has(level - 1)) {
        level--
        apply()
      }
    },
  }
}
