import * as THREE from 'three'
import type { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import type { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import type { MapId } from '../../shared/maps'

// The last pass: tone mapping and the screen's color space, then each map's color grade, a touch of lens fringing toward
// the corners, the vignette and film grain, all in one go (one full-screen pass instead of four).
type Grade = { saturation: number; contrast: number; lift: [number, number, number]; gain: [number, number, number]; grain?: number }
export const GRADES: Record<MapId, Grade> = {
  cyberpunk: { saturation: 1.14, contrast: 1.06, lift: [0.0, 0.012, 0.03], gain: [1.03, 0.98, 1.04] }, // teal shadows, magenta highlights
  jungle: { saturation: 1.12, contrast: 1.04, lift: [0.0, 0.008, 0.026], gain: [1.03, 1.01, 0.96], grain: 0.035 }, // cool blue shade, warm sunlight; grain scales with brightness, and this map is bright
  moon: { saturation: 1.03, contrast: 1.08, lift: [0.0, 0.006, 0.022], gain: [1.0, 1.0, 1.02] }, // cold, crisp
  desert: { saturation: 1.1, contrast: 1.05, lift: [0.008, 0.004, 0.022], gain: [1.05, 1.0, 0.93], grain: 0.03 }, // violet dusk in the shadows, warm sand in the light
  town: { saturation: 1.1, contrast: 1.04, lift: [0.0, 0.008, 0.024], gain: [1.03, 1.01, 0.97], grain: 0.03 }, // a clear morning: cool blue shade, warm sun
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

// exposure: the renderer's toneMappingExposure (it isn't applied for us: this pass does the tone mapping itself).
export function finishPass(exposure: number) {
  const material = new THREE.RawShaderMaterial({
    name: 'Finish',
    glslVersion: THREE.GLSL3,
    uniforms: {
      tDiffuse: { value: null },
      toneMappingExposure: { value: exposure },
      time: { value: 0 },
      mist: { value: 0 }, // the visor misting from the bottom as you breathe out hard, 0..1
      frost: { value: 0 }, // frost growing in from the visor's rim (the ice mine's shadow), 0..1
      frostMap: { value: frostTexture() },
      aspect: { value: 1 },
      grain: { value: 0 },
      darkness: { value: 1.25 },
      aberration: { value: 0.005 },
      saturation: { value: 1 },
      contrast: { value: 1 },
      lift: { value: new THREE.Vector3() },
      gain: { value: new THREE.Vector3(1, 1, 1) },
      glow: { value: 0 }, // a painted map's glow, from the frame's mip levels (0: none, bloom does it)
      shafts: { value: 0 }, // and its shafts of sunlight, this strong right now (0 with the sun behind you)
      sun: { value: new THREE.Vector2() }, // where the sun is on the screen (0..1, may be off it)
    },
    vertexShader: /* glsl */ `
      precision highp float;
      uniform mat4 modelViewMatrix, projectionMatrix;
      in vec3 position;
      in vec2 uv;
      out vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform sampler2D tDiffuse, frostMap;
      uniform float time, grain, darkness, aberration, saturation, contrast, mist, frost, aspect, glow, shafts;
      uniform vec3 lift, gain;
      uniform vec2 sun;
      in vec2 vUv;
      out vec4 fragColor;
      #define texture2D texture
      #include <tonemapping_pars_fragment>
      #include <colorspace_pars_fragment>
      float rand(vec2 co) { return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453); }
      // The frame, blurred: one of its mip levels, a broken pixel in it (NaN, infinite) made nothing and a pinprick
      // capped, as bloom's input is (or a whole block of the blur goes black).
      vec3 blurred(vec2 uv, float level) {
        vec3 m = textureLod(tDiffuse, uv, level).rgb;
        return all(greaterThanEqual(m, vec3(0.0))) && all(lessThanEqual(m, vec3(65000.0))) ? min(m, vec3(32.0)) : vec3(0.0);
      }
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
        // A broken pixel (a NaN or an infinity out of some shader) would be black, or worse; make it nothing instead.
        // (Compared, not isnan(): a GPU compiling for speed may assume there are no NaNs and drop that test.)
        if (!(all(greaterThanEqual(c, vec3(0.0))) && all(lessThanEqual(c, vec3(65000.0))))) c = vec3(0.0);
        // Glow without a bloom chain: what's over the threshold in five ever blurrier copies of the frame (its mip
        // levels, which the GPU makes as it's drawn), the wider ones counting more.
        if (glow > 0.0) {
          vec3 g = vec3(0.0);
          for (int i = 2; i <= 6; i++) g += max(blurred(vUv, float(i)) - 0.9, 0.0) * (i < 4 ? 0.14 : 0.22);
          c += g * glow;
        }
        // Shafts of sunlight: the bright sky toward the sun, gathered along the way there (24 steps, in a well blurred
        // copy), so it streams through the gaps in the leaves. Each pixel starts a fraction of a step along, from a fixed
        // pattern (interleaved gradient noise): no banding, and unlike a fresh random start each frame, no shimmer.
        if (shafts > 0.0) {
          float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          vec2 toSun = sun - vUv;
          float len = length(toSun);
          vec2 dv = (len > 1e-4 ? toSun / len * min(len, 1.4) : vec2(0.0)) / 24.0;
          vec2 p = vUv + dv * jitter;
          vec3 s = vec3(0.0);
          float fall = 1.0;
          for (int i = 0; i < 24; i++) {
            s += max(blurred(p, 4.0) - 0.75, 0.0) * fall;
            fall *= 0.93;
            p += dv;
          }
          c += s * (shafts / 24.0) * vec3(1.0, 0.9, 0.72);
        }
        if (!(all(greaterThanEqual(c, vec3(0.0))) && all(lessThanEqual(c, vec3(65000.0))))) c = vec3(0.0);
        c = sRGBTransferOETF(vec4(ACESFilmicToneMapping(max(c, 0.0)), 1.0)).rgb;
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = mix(vec3(l), c, saturation);
        c = (c - 0.5) * contrast + 0.5;
        c = clamp(c, 0.0, 1.0);
        c = c * gain + lift * (1.0 - c); // tint the highlights (gain) and the shadows (lift)
        c = mix(c, vec3(0.62, 0.66, 0.7) + c * 0.25, veil * 0.55); // breath on the glass
        c = mix(c, vec3(0.8, 0.88, 0.96), ice * 0.75); // frost
        c = mix(c, vec3(1.0 - darkness), r2); // vignette
        c = clamp(c + (rand(fract(vUv + time)) - 0.5) * grain * (1.0 - smoothstep(0.55, 0.95, l)), 0.0, 1.0); // subtle grain, clean sky
        fragColor = vec4(c, 1.0);
      }`,
    depthTest: false,
    depthWrite: false,
  })
  return new ShaderPass(material)
}

// Bloom gathers the bright parts of the frame and blurs them wide. One bad pixel in there (a NaN, an infinity, or just
// a pinprick of specular far brighter than anything around it) gets blurred into a flickering black or white square;
// so what goes in is cleaned and capped first.
export function tameBloom(bloom: UnrealBloomPass) {
  const m = bloom.materialHighPassFilter
  const read = 'vec4 texel = texture2D( tDiffuse, vUv );'
  if (!m.fragmentShader.includes(read)) return
  m.fragmentShader = m.fragmentShader.replace(read, `${read}\n\t\t\ttexel.rgb = all( greaterThanEqual( texel.rgb, vec3( 0.0 ) ) ) && all( lessThanEqual( texel.rgb, vec3( 65000.0 ) ) ) ? min( texel.rgb, vec3( 32.0 ) ) : vec3( 0.0 );`)
  m.needsUpdate = true
}

// Keeps the frame rate up: renders fewer pixels while frames run slow, more again once there's room.
// The steps run from the screen's own resolution (at most 1.5x: past that, more is hard to tell apart) down to
// half of it. Under ~48 fps for a second or so we drop a step, then check it helped: if frames aren't quicker, the
// pixels weren't the problem (the CPU is busy, say), so the step goes back. After 8 s at a steady 60 we try a step
// up; one that proved too much is left alone for 30 s.
export type ResScale = 'auto' | 0.5 | 0.75 | 1 | 1.25
export type FpsCap = 'high' | 'low'

export function adaptive(renderer: THREE.WebGLRenderer, composer: EffectComposer) {
  const top = Math.min(devicePixelRatio, 1.25)
  const steps = [1, 0.85, 0.72, 0.6, 0.5].map(k => Math.max(0.5, top * k))
  let mode: ResScale = 'auto'
  let level = 0
  let avg = 16.7 // ms a frame, smoothed
  let since = 0 // ms since the last change
  let judging: number | undefined // after a drop: the frame time before it
  let hold = 0 // ms before we drop again (a drop that didn't help)
  const banned = new Map<number, number>() // level -> ms it's off-limits for
  const ratioFor = () => (mode === 'auto' ? steps[level] : Math.max(0.5, Math.min(mode, Math.max(1, devicePixelRatio))))
  const apply = () => {
    const r = ratioFor()
    renderer.setPixelRatio(r)
    composer.setPixelRatio(r)
    renderer.setSize(innerWidth, innerHeight)
    composer.setSize(innerWidth, innerHeight)
    since = 0
  }
  apply()
  return {
    get ratio() {
      return ratioFor()
    },
    get mode() {
      return mode
    },
    setScale(next: ResScale) {
      if (next === mode) return
      mode = next
      level = 0
      judging = undefined
      hold = 0
      banned.clear()
      apply()
    },
    // every frame, with how long it took (ms)
    tick(ms: number) {
      if (mode !== 'auto') return
      if (ms > 1000) return void (since = 0) // the tab was hidden
      avg += (Math.min(ms, 50) - avg) * 0.05 // a one-off hitch (a shader compiling) only nudges it
      since += ms
      hold = Math.max(0, hold - ms)
      for (const [l, t] of banned) t - ms <= 0 ? banned.delete(l) : banned.set(l, t - ms)
      if (since < 2500) return
      if (judging !== undefined) {
        if (avg > judging * 0.94) banned.delete(--level), apply(), (hold = 30000) // no quicker: put it back and wait 30 s
        judging = undefined
      } else if (avg > 21 && !hold && level < steps.length - 1) {
        banned.set(level, 60000)
        judging = avg
        level++
        apply()
      } else if (since > 12000 && avg < 17.2 && level > 0 && !banned.has(level - 1)) {
        level--
        apply()
      }
    },
  }
}

// Detail: how much a map draws that it can do without (the jungle's grass and leaves): 0 all of it, 1 about half, 2 the
// least. The player picks Auto or a fixed level (the Detail button in the menu); ?q=high|medium|low picks for this visit.
// On Auto, a machine that can't hold its frames steps down: judged on the first second or so of play (straight to the
// least if far too slow), then on every 50 frames, stepping down after two slow judgements running. After about 20 s at
// a steady 60 it tries a step up; one that proves too much (slow again within ~10 s) doubles that wait, up to ~5 min.
// The pick and Auto's level are remembered on this browser; Auto starts at `start` (a phone at the least). apply is
// called with each new level. Frame times are judged against 60 a second: capped at 30, halve them first.
export type Pick = 'auto' | 0 | 1 | 2
export function detail(apply: (level: number) => void, start = 0) {
  const KEY = 'outlier.detail' // Auto's level
  const PICK = 'outlier.detail.pick'
  const read = (key: string) => {
    try {
      return localStorage.getItem(key)
    } catch {
      return null // no storage (private window): judge it afresh
    }
  }
  const write = (key: string, v: string) => {
    try {
      localStorage.setItem(key, v)
    } catch {}
  }
  const learned = () => Math.min(2, Math.max(0, Number(read(KEY) ?? start) || 0))
  const forced = ({ high: 0, medium: 1, low: 2 } as Record<string, 0 | 1 | 2 | undefined>)[new URLSearchParams(location.search).get('q') ?? '']
  const saved = read(PICK)
  let pick: Pick = forced ?? (saved === '0' || saved === '1' || saved === '2' ? (+saved as 0 | 1 | 2) : 'auto')
  let level = pick === 'auto' ? learned() : pick
  const times: number[] = []
  let first = true
  let slow = 0
  let smooth = 0 // steady judgements running
  let wait = 24 // steady judgements before a step up (~20 s)
  let since = Infinity // judgements since the last step up
  const set = (to: number) => {
    level = to
    write(KEY, String(level))
    console.info(`Detail: ${['high', 'medium', 'low'][level]}`)
    apply(level)
  }
  const reset = () => {
    times.length = 0
    first = true
    slow = smooth = 0
    since = Infinity
  }
  return {
    get level() {
      return level
    },
    get pick() {
      return pick
    },
    // from the menu: Auto, or a fixed level
    choose(to: Pick) {
      pick = to
      write(PICK, String(to))
      reset()
      const next = to === 'auto' ? learned() : to
      if (next !== level) (level = next), apply(level)
    },
    // on a map change: judge its first frames afresh
    reset,
    // every frame of play, with how long it took (ms)
    tick(ms: number) {
      if (pick !== 'auto' || ms > 250) return // a hidden tab or a one-off hitch says nothing
      times.push(ms)
      if (times.length < (first ? 30 : 50)) return
      const median = times.sort((a, b) => a - b)[times.length >> 1]
      times.length = 0
      since++
      if (first && median > 34 && level < 2) return (first = false), set(2)
      slow = median > 24 ? slow + 1 : 0
      smooth = median < 17.5 ? smooth + 1 : 0
      if (slow >= (first ? 1 : 2) && level < 2) {
        if (since <= 12) wait = Math.min(wait * 2, 360) // the last step up was too much
        slow = smooth = 0
        set(level + 1)
      } else if (smooth >= wait && level > 0) {
        smooth = since = 0
        set(level - 1)
      }
      first = false
    },
  }
}
