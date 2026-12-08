import * as THREE from 'three'
import type { MapId } from '../../shared/maps'

// Every sound is synthesized here at load, but three from sounds/ (LICENSE.txt): the helicopter's turbine, the buttons'
// click and the landing from a jump. Positional ones use the listener on the camera.
export const listener = new THREE.AudioListener()
const ctx = listener.context
export const audioCtx = ctx
const out = listener.getInput()
export type AudioCategory = 'master' | 'ambient' | 'sfx' | 'radio'
const KEY = 'outlier.audio'
const saved = (() => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Record<AudioCategory, number>>
  } catch {
    return {}
  }
})()
const clamp01 = (v: unknown, def = 1) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : def)
const vols: Record<AudioCategory, number> = {
  master: clamp01(saved.master),
  ambient: clamp01(saved.ambient),
  sfx: clamp01(saved.sfx),
  radio: clamp01(saved.radio),
}
const ambientBus = new GainNode(ctx, { gain: vols.ambient })
const sfxBus = new GainNode(ctx, { gain: vols.sfx })
export const radioBus = new GainNode(ctx, { gain: vols.radio * vols.master })
ambientBus.connect(out)
sfxBus.connect(out)
radioBus.connect(ctx.destination)
let muted = false
let uiClickOn = (() => {
  try {
    return localStorage.getItem('outlier.uiClick') !== '0'
  } catch {
    return true
  }
})()
export const getUiClick = () => uiClickOn
export function setUiClick(on: boolean) {
  uiClickOn = on
  try {
    localStorage.setItem('outlier.uiClick', on ? '1' : '0')
  } catch {}
}
listener.setMasterVolume(vols.master)
export const getAudioVolumes = () => ({ ...vols })
export function setAudioVolume(cat: AudioCategory, v: number) {
  vols[cat] = clamp01(v)
  try {
    localStorage.setItem(KEY, JSON.stringify(vols))
  } catch {}
  if (cat === 'ambient') ambientBus.gain.setTargetAtTime(vols.ambient, ctx.currentTime, 0.05)
  if (cat === 'sfx') sfxBus.gain.setTargetAtTime(vols.sfx, ctx.currentTime, 0.05)
  if (cat === 'master') {
    if (!muted) listener.setMasterVolume(vols.master)
    radioBus.gain.setTargetAtTime(muted ? 0 : vols.radio * vols.master, ctx.currentTime, 0.05)
  }
  if (cat === 'radio') radioBus.gain.setTargetAtTime(muted ? 0 : vols.radio * vols.master, ctx.currentTime, 0.05)
}
const RATE = ctx.sampleRate
// Browsers start audio muted until a click, and an iPhone mutes it again after a call or another app. A finger counts as a
// click as it lifts (pointerup), not as it lands.
for (const e of ['pointerdown', 'pointerup', 'keydown']) addEventListener(e, () => ctx.resume())

const make = (secs: number, f: (t: number) => number) => {
  const b = ctx.createBuffer(1, Math.ceil(secs * RATE), RATE)
  const d = b.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = f(i / RATE)
  return b
}
const noise = () => Math.random() * 2 - 1
const lowpass = (k: number, f: (t: number) => number) => {
  let y = 0
  return (t: number) => (y += (f(t) - y) * k)
}
const sin = (hz: number, t: number) => Math.sin(2 * Math.PI * hz * t)
const square = (phase: number) => Math.tanh(4 * Math.sin(phase)) // soft-edged
const between = (a: number, b: number) => a + Math.random() * (b - a)
const sweep = (from: number, k: number, t: number) => (2 * Math.PI * from * (1 - Math.exp(-k * t))) / k // phase of a pitch falling from `from` Hz
const notes = (hz: number[], gap: number, t: number) => hz.reduce((s, f, i) => (t < i * gap ? s : s + sin(f, t - i * gap) * Math.exp(-(t - i * gap) * 8)), 0)

// A ringing filter (two poles at hz): a panel's modes, a voice's formants. Pass `at` to move its pitch.
const resonator = (hz: number, r: number) => {
  let y1 = 0, y2 = 0, was = NaN, k = 0
  return (x: number, at = hz) => {
    if (at !== was) (was = at), (k = 2 * r * Math.cos((2 * Math.PI * at) / RATE))
    const y = x + k * y1 - r * r * y2
    y2 = y1
    y1 = y
    return y * (1 - r)
  }
}

// Footsteps: background, not a metronome. Low and soft (a sole on a floor, eased in: no click at the start), heel then a
// lighter toe, and several takes of each, picked at random, so no two in a row sound the same. A muted crunch of leaf
// litter in the jungle; a soft, gritty hush in the desert sand; in a suit, a dull bump through your own body.
const takes = (n: number, secs: number, f: () => (t: number) => number) => Array.from({ length: n }, () => make(secs, f()))
const fall = (t: number, at: number, k: number, decay: number) => (t < at ? 0 : k * Math.min(1, (t - at) / 0.008) * Math.exp(-(t - at) * decay))
const litter = () => {
  let low = 0, y = 0
  return () => {
    const n = noise() * (Math.random() < 0.25 ? 1 : 0.12) // crackles
    low += (n - low) * 0.25
    return (y += (n - low - y) * 0.45) // the crackle without the rumble, its sharpest edge taken off
  }
}
let grit = 0
const sandy = () => (grit += (noise() * (Math.random() < 0.4 ? 1 : 0.3) - grit) * 0.35) // grains: muffled, a little crackle
const rumble = lowpass(0.02, noise)
let hissPrev = 0
const hissy = () => {
  const n = noise()
  const out = n - hissPrev // high-passed: a hiss, no roar
  hissPrev = n
  return out
}
const chop = lowpass(0.15, noise)
const crash = lowpass(0.03, noise)
const SOUNDS = {
  step: takes(4, 0.16, () => {
    const sole = lowpass(0.05, noise), toe = between(0.055, 0.08), k = between(0.25, 0.45)
    return t => 1.6 * sole(t) * (fall(t, 0, 1, 45) + fall(t, toe, k, 55))
  }),
  leaves: takes(4, 0.24, () => {
    const c = litter(), toe = between(0.08, 0.11)
    return t => 0.3 * c() * (fall(t, 0, 1, 26) + fall(t, toe, 0.6, 30))
  }),
  sand: takes(4, 0.26, () => {
    const toe = between(0.1, 0.13)
    return t => 0.6 * sandy() * (fall(t, 0, 1, 30) + fall(t, toe, 0.5, 35))
  }),
  task: make(0.6, t => 0.25 * notes([660, 880, 1320], 0.08, t)),
  kill: make(0.7, t => 0.6 * noise() * Math.exp(-t * 20) + 0.35 * square(sweep(320, 4, t)) * Math.exp(-t * 3)),
  alarm: make(1.6, t => 0.3 * square(2 * Math.PI * ((t * 4) % 2 < 1 ? 800 : 600) * t) * Math.min(1, (1.6 - t) * 10)),
  klaxon: make(1, t => (t < 0.5 ? 0.25 * square(2 * Math.PI * 220 * t) * Math.min(1, t * 50, (0.5 - t) * 50) : 0)), // loops while the reactor melts
  down: make(1.2, t => 0.4 * Math.sin(sweep(300, 2, t)) * Math.exp(-t * 1.5)), // lights out
  thunder: make(3.5, t => (5 * rumble(t) * (0.7 + 0.3 * sin(1.3, t)) + 0.25 * noise() * Math.exp(-t * 12)) * Math.min(1, t * 8) * Math.exp(-t * 1.1)),
  clank: make(0.5, t => 0.25 * [523, 1241, 2087].reduce((s, f, i) => s + sin(f, t) * Math.exp(-t * (10 + i * 6)), 0) + 0.4 * noise() * Math.exp(-t * 80)),
  // In a suit on the Moon there's no air to carry a sound: you hear your boots only through your own body, a dull thud.
  thud: takes(4, 0.25, () => {
    const body = lowpass(0.04, noise), hz = between(55, 75)
    return t => (1.1 * body(t) + 0.25 * sin(hz, t)) * Math.min(1, t / 0.01) * Math.exp(-t * 24)
  }),
  hiss: make(1.4, t => 0.3 * hissy() * Math.min(1, t * 12) * Math.exp(-t * 2.2) + 0.12 * sin(880, t) * Math.exp(-t * 30)), // seals, valves: a suit on, an airlock
  // The story's helicopter (story.ts): the rotor's thwop five times a second (loops, 1 s; only till Kenney's turbine is
  // in, see engine()), the fuel cutoff's click, the engine dying with a bang, the warning beeps (loops), hitting the
  // trees, and your ears ringing.
  rotor: make(1, t => 0.9 * chop(t) * Math.exp(-((t * 5) % 1) * 7) + 0.2 * sin(45, t) * Math.exp(-((t * 5) % 1) * 4)),
  cutoff: make(0.2, t => 0.5 * noise() * Math.exp(-t * 150) + 0.15 * sin(1400, t) * Math.exp(-t * 40)),
  bang: make(2, t => 0.7 * noise() * Math.exp(-t * 14) + 0.5 * Math.sin(sweep(140, 2, t)) * Math.exp(-t * 2) + 3 * crash(t) * Math.exp(-t * 1.5)),
  warn: make(1, t => ((t * 2) % 1 < 0.3 ? 0.12 * square(2 * Math.PI * 1100 * t) : 0)),
  impact: (() => {
    const debris = litter()
    return make(2.5, t => (4 * crash(t) + 0.6 * sin(48, t)) * Math.exp(-t * 2.5) + 1.2 * debris() * Math.exp(-t * 4))
  })(),
  ring: make(5, t => 0.05 * sin(3400, t) * Math.min(1, t * 2) * Math.exp(-t * 0.5)),
  // The town's balloon: its burner, a deep tearing roar of gas that cuts off with a puff; the basket's wicker creaking
  // as it's set down.
  burner: (() => {
    const deep = lowpass(0.035, noise), tear = lowpass(0.25, noise)
    return make(2.2, t => (2.4 * deep(t) + 0.5 * tear(t) * (0.8 + 0.2 * Math.sin(t * 91))) * Math.min(1, t * 14) * (t < 1.8 ? 1 : Math.exp(-(t - 1.8) * 16)))
  })(),
  creak: (() => {
    const strand = [resonator(310, 0.992), resonator(720, 0.988), resonator(1150, 0.98)]
    let wait = 0
    return make(1.1, t => {
      const snap = (wait -= 1 / RATE) <= 0 ? ((wait = between(0.006, 0.03)), 1 + Math.random()) : 0
      return strand.reduce((s, f, i) => s + (1 - i * 0.22) * f(snap), 0) * Math.sin((Math.PI * t) / 1.1) ** 2
    })
  })(),
  // The suit radio's squelch: a click as a channel opens or closes, a breath of hiss after it.
  click: make(0.18, t => (t < 0.004 ? noise() : 0) + 0.35 * hissy() * Math.exp(-t * 28)),
  // Task rigs: a key's blip, a wrong move's buzz, a crank's ratchet, the pager's chirp, a riddle cache's sonar ping.
  beep: make(0.09, t => 0.16 * sin(1760, t) * Math.min(1, t * 400, (0.09 - t) * 60)),
  buzz: make(0.32, t => 0.2 * square(2 * Math.PI * 110 * t) * Math.min(1, t * 200) * Math.exp(-t * 5)),
  ratchet: make(0.05, t => (t < 0.002 ? 0.6 * noise() : 0) + 0.18 * sin(2600, t) * Math.exp(-t * 160)),
  chirp: make(0.42, t => 0.13 * notes([1800, 2400, 1800, 2400], 0.09, t)),
  ping: make(0.9, t => 0.22 * sin(1320, t) * Math.exp(-t * 6) + 0.07 * sin(1980, t) * Math.exp(-t * 11)),
  // Visual tasks, seen and heard by everyone near: a beacon's light leaping into the sky; a body scanner's sweep.
  beam: make(2.6, t => (0.22 * Math.sin(2 * Math.PI * (180 * t + 260 * t * t)) + 0.1 * hissy()) * Math.min(1, t * 5) * Math.exp(-t * 1.1)),
  scan: make(2.4, t => 0.11 * Math.sin(2 * Math.PI * (520 * t + 9 * Math.sin(t * 7.5))) * Math.min(1, t * 6, (2.4 - t) * 4)),
  // A geiger counter's tick: in a solar flare, out on the regolith, faster as it comes.
  tick: make(0.03, t => (t < 0.0015 ? 1 : 0) * noise() + 0.5 * sin(3200, t) * Math.exp(-t * 400)),
  // The flare warning: a slow rising whoop, twice.
  siren: make(3.2, t => {
    const u = t % 1.6
    return 0.22 * square(2 * Math.PI * (420 * u + 260 * u * u)) * Math.min(1, u * 20, (1.6 - u) * 10)
  }),
  // A heartbeat: lub-dub, low and dull, felt more than heard.
  beat: make(0.6, t => {
    const thump = (u: number, k: number) => (u < 0 ? 0 : k * (sin(48, u) + 0.4 * sin(72, u)) * Math.exp(-u * 22) * Math.min(1, u * 400))
    return 0.9 * (thump(t, 1) + thump(t - 0.26, 0.65)) + 0.15 * thump(t, 1) * noise()
  }),
  // A rocket: the engines lighting (a roar that builds), for the moon's ejection.
  roar: make(5, t => {
    const k = Math.min(1, t / 1.2) * Math.min(1, (5 - t) * 2)
    return k * (2.2 * rumble(t) + 0.12 * noise() * (0.6 + 0.4 * Math.sin(t * 37))) * (0.7 + 0.3 * sin(9, t))
  }),
}
export type Sound = keyof typeof SOUNDS

// 8 s loops; every rhythm and pitch fits a whole number of times in 8 s, so the seam is silent.
const AMBIENT: Record<Exclude<MapId, 'moon' | 'jungle' | 'town'>, () => AudioBuffer> = { // the moon's, the jungle's and the town's are whole soundscapes: below
  cyberpunk: () => {
    const rain = lowpass(0.12, noise) // soft patter, not a hiss
    const rumble = lowpass(0.01, noise)
    return make(8, t => 0.1 * rain(t) + 0.3 * rumble(t) + 0.05 * sin(55, t) + 0.025 * sin(110, t) + 0.012 * sin(165, t))
  },
  desert: () => {
    // the wind over the dunes in two slow gusts, sand hissing along in them, and far off a jackal: two yips and a howl
    const wind = lowpass(0.005, noise)
    let prev = 0
    const hiss = () => {
      const n = noise()
      const d = n - prev
      prev = n
      return d
    }
    return make(8, t => {
      const gust = 0.7 + 0.3 * Math.sin(2 * Math.PI * 0.25 * t) ** 2
      const j = t - 3
      const yips = [0, 0.32].reduce((s, at) => s + (j > at && j < at + 0.14 ? sin(900 + 600 * (j - at), j) * Math.sin((Math.PI * (j - at)) / 0.14) : 0), 0)
      const h = j - 0.7
      const howl = h > 0 && h < 1.6 ? Math.sin(2 * Math.PI * (620 * h + 160 * h * h - 110 * h * h * h) + 0.6 * Math.sin(2 * Math.PI * 6 * h)) * Math.sin((Math.PI * h) / 1.6) ** 2 : 0
      return 0.7 * wind(t) * gust + 0.025 * hiss() * gust ** 3 + 0.012 * yips + 0.016 * howl
    })
  },
}
// Under a roof of stone: the wind outside dies away, water drips in the dark and comes back off the walls.
const INSIDE: Partial<Record<MapId, () => AudioBuffer>> = {
  desert: () => {
    const air = lowpass(0.003, noise)
    const drip = (t: number) => (t > 0 ? Math.sin(sweep(1900, 9, t)) * Math.exp(-t * 35) : 0) // a bead hitting a pool: the pitch drops as it rings
    return make(8, t => 0.35 * air(t) + [0.9, 3.4, 4.1, 6.6].reduce((s, at, i) => s + (0.05 - i * 0.006) * (drip(t - at) + 0.3 * drip(t - at - 0.13) + 0.1 * drip(t - at - 0.27)), 0))
  },
}

function start(buffer: AudioBuffer, volume: number, at?: { x: number; z: number }, loop = false, to: AudioNode = sfxBus) {
  const src = new AudioBufferSourceNode(ctx, { buffer, loop, playbackRate: loop ? 1 : 0.92 + Math.random() * 0.16 }) // no two steps alike
  const gain = new GainNode(ctx, { gain: volume })
  src.connect(gain)
  if (at)
    gain
      .connect(new PannerNode(ctx, { panningModel: 'HRTF', distanceModel: 'linear', refDistance: 1, maxDistance: 14, positionX: at.x, positionY: 0.3, positionZ: at.z }))
      .connect(to)
  else gain.connect(to)
  src.start()
  return src
}

// The radio's static: a loop of band-limited noise (voice.ts plays it under transmissions, louder with comms down).
let staticLoop: AudioBuffer | undefined
export const radioStatic = () =>
  (staticLoop ??= make(3, (() => {
    const lo = lowpass(0.5, noise), hi = lowpass(0.08, noise)
    return () => (lo(0) - hi(0)) * (Math.random() < 0.002 ? 4 : 1)
  })()))

// A one-shot, optionally from a spot in the world. Skipped until audio is unlocked, so nothing piles up and plays at once.
export function play(s: Sound, at?: { x: number; z: number }, volume = 1, loop = false) {
  const b: AudioBuffer | AudioBuffer[] = SOUNDS[s]
  return ctx.state === 'running' ? start(Array.isArray(b) ? b[(Math.random() * b.length) | 0] : b, volume, at, loop) : undefined
}

// ---- Selene Station: a soundscape that doesn't loop ---------------------------------------------------------------
// Inside: the station (air handlers, the reactor's pumps, mains hum) in stereo on a 13 s loop, and over it, every few
// seconds, something from somewhere else: the hull ticking as it cools, a creak, a far clunk, consoles, each from its
// own side and in the module's echo. Under it all a slow pad drifts between four chords. Outside, in vacuum, it goes
// quiet: no air, so no sound but the station's rumble through your boots, faint, the pad softer, and now and then a
// moonquake. No made-up voices: the only voices are the players'. The sounds are made once, the first time you land on
// the Moon.

// Stereo and seamless: each channel gets its own voice (own noise); the last half second is mixed back over the start.
const make2 = (secs: number, voice: (ch: number) => (t: number) => number) => {
  const n = Math.ceil(secs * RATE), F = Math.ceil(0.5 * RATE)
  const b = ctx.createBuffer(2, n, RATE)
  for (let ch = 0; ch < 2; ch++) {
    const f = voice(ch), d = b.getChannelData(ch)
    for (let i = 0; i < n; i++) d[i] = f(i / RATE)
    for (let i = 0; i < F; i++) {
      const k = (i / F) * (Math.PI / 2)
      d[i] = d[i] * Math.sin(k) + f((n + i) / RATE) * Math.cos(k)
    }
  }
  return b
}
// Scale to a peak, so each sound's level is set where it's played.
const normalize = (b: AudioBuffer, to: number) => {
  let m = 0
  for (let c = 0; c < b.numberOfChannels; c++) for (const v of b.getChannelData(c)) m = Math.max(m, Math.abs(v))
  for (let c = 0; c < b.numberOfChannels && m > 0; c++) {
    const d = b.getChannelData(c)
    for (let i = 0; i < d.length; i++) d[i] *= to / m
  }
  return b
}
const pick = <T>(xs: T[]) => xs[(Math.random() * xs.length) | 0]

function moonSounds() {
  // the hull ticking as it cools: a struck plate's partials (not a bell's harmonics), the high ones dying first
  const ping = (f0: number) =>
    normalize(make(1.5, t => [1, 2.76, 5.4, 8.93].reduce((s, k, i) => s + (Math.sin(2 * Math.PI * f0 * k * t + i) * Math.exp(-t * (4 + i * 7))) / (1 + i), 0) * Math.min(1, t * 3000) + 0.4 * noise() * Math.exp(-t * 500)), 0.5)
  // a creak: stick-slip, a run of tiny jolts at a wandering rate, each ringing the panel's two modes
  const creak = (secs: number, rate: number) => {
    const a = resonator(between(420, 650), 0.996), b = resonator(between(1100, 1500), 0.994)
    let phase = 0, r = rate
    return normalize(make(secs, t => {
      r = Math.min(rate * 1.6, Math.max(rate * 0.5, r + (Math.random() - 0.5) * 4))
      phase += r / RATE
      const jolt = phase >= 1 ? (phase--, 0.4 + Math.random()) : 0
      return (a(jolt) + 0.7 * b(jolt)) * Math.sin((Math.PI * t) / secs) ** 1.5
    }), 0.5)
  }
  // a far clunk: a latch or a valve somewhere down the module, and a smaller one after it
  const clunk = () => {
    const low = lowpass(0.04, noise)
    const hit = (t: number, at: number, k: number) => (t < at ? 0 : k * (0.9 * Math.sin(2 * Math.PI * 52 * (t - at)) * Math.exp(-(t - at) * 9) + 3 * low(t) * Math.exp(-(t - at) * 14) + 0.25 * noise() * Math.exp(-(t - at) * 40)))
    return normalize(make(1.4, t => hit(t, 0, 1) + hit(t, 0.21, 0.45)), 0.5)
  }
  // a console: a soft two- or three-note chirp
  const beeps = (hz: number[]) => normalize(make(0.13 * hz.length + 0.3, t => notes(hz, 0.13, t)), 0.35)
  // outside, now and then: a moonquake, felt through your boots
  const quake = () => {
    const lo = lowpass(0.003, noise)
    return normalize(make(4, t => lo(t) * Math.sin((Math.PI * t) / 4) ** 2 * (1 + 0.5 * Math.sin(2 * Math.PI * 1.7 * t))), 0.9)
  }
  // The station: the air handlers' broad hush swelling and easing, the reactor's pumps throbbing low (the mains hum is
  // live: moonScape). Every rate goes a whole number of times into 13 s.
  const station = make2(13, ch => {
    const air = lowpass(0.05, noise), pumps = lowpass(0.006, noise)
    return t => 0.5 * air(t) * (0.85 + 0.15 * Math.sin((2 * Math.PI * 2 * t) / 13 + ch * 2)) + 0.9 * pumps(t) * (0.7 + 0.3 * Math.sin((2 * Math.PI * 7 * t) / 13 + ch))
  })
  // The module's echo: two seconds of noise dying away, darker as it goes (metal rooms keep the lows).
  const room = ctx.createBuffer(2, Math.ceil(2.2 * RATE), RATE)
  for (let ch = 0; ch < 2; ch++) {
    const d = room.getChannelData(ch)
    let y = 0
    for (let i = 0; i < d.length; i++) {
      const t = i / RATE
      y += (noise() - y) * (0.9 - 0.8 * Math.min(1, t / 2.2))
      d[i] = y * Math.exp(-t * 3.2) * Math.min(1, t / 0.012)
    }
  }
  normalize(room, 0.25)
  return {
    station, room,
    inside: [
      ...[1900, 2600, 3400].map(f => [ping(f), 0.07] as const),
      ...[[1.6, 60], [2.4, 45], [1.2, 85]].map(([s, r]) => [creak(s, r), 0.09] as const),
      [clunk(), 0.14], [clunk(), 0.1],
      ...[[1568, 2093], [2093, 1568, 2093], [1175, 1568], [2637, 2349]].map(hz => [beeps(hz), 0.05] as const),
    ] as [AudioBuffer, number][],
    outside: [[quake(), 0.2]] as [AudioBuffer, number][],
  }
}
let moonBuffers: ReturnType<typeof moonSounds> | undefined

// A slow pad: four chords, each held 24 s and crossfading into the next; every note two detuned triangles spread across
// the stereo, under a lowpass that opens and closes once a minute.
const CHORDS = [[73.42, 110, 164.81, 174.61, 261.63], [58.27, 87.31, 146.83, 220, 261.63], [87.31, 130.81, 196, 220, 329.63], [98, 146.83, 220, 233.08, 349.23]]
function pad(to: AudioNode) {
  const filter = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 650, Q: 0.5 })
  const lfo = new OscillatorNode(ctx, { frequency: 1 / 60 })
  lfo.connect(new GainNode(ctx, { gain: 300 })).connect(filter.frequency)
  filter.connect(to)
  const banks = [0, 1].map(() => {
    const level = new GainNode(ctx, { gain: 0 })
    level.connect(filter)
    const oscs = CHORDS[0].flatMap((hz, i) =>
      [-1, 1].map(side => {
        const o = new OscillatorNode(ctx, { type: 'triangle', frequency: hz, detune: side * (3 + i * 1.5) })
        o.connect(new GainNode(ctx, { gain: 0.03 / (1 + i * 0.35) })).connect(new StereoPannerNode(ctx, { pan: side * (0.15 + 0.15 * i) })).connect(level)
        return o
      }),
    )
    return { level, oscs }
  })
  const oscs = [lfo, ...banks.flatMap(b => b.oscs)]
  let n = 0
  const next = () => {
    const [bank, other] = n % 2 ? [banks[1], banks[0]] : banks, t = ctx.currentTime
    bank.oscs.forEach((o, k) => o.frequency.setValueAtTime(CHORDS[n % CHORDS.length][k >> 1], t)) // it's silent: the last fade-out was 24 s ago
    bank.level.gain.setTargetAtTime(1, t, 3)
    other.level.gain.setTargetAtTime(0, t, 3)
    n++
  }
  for (const o of oscs) o.start()
  next()
  const timer = setInterval(next, 24000)
  return () => {
    clearInterval(timer)
    for (const o of oscs) o.stop()
    filter.disconnect()
  }
}

// The helicopter in flight: Kenney's engine loop (sounds/LICENSE.txt), fetched at load. Its last 50 ms are faded into
// its first, so the loop has no click. It replaces the synthesized rotor, which is heard only till it's in (or if it
// fails).
let turbine: AudioBuffer | undefined
fetch(new URL('./sounds/engineCircular_000.ogg', import.meta.url))
  .then(r => r.arrayBuffer())
  .then(a => ctx.decodeAudioData(a))
  .then(b => {
    const d = b.getChannelData(0), f = Math.round(0.05 * b.sampleRate), n = d.length - f
    turbine = ctx.createBuffer(1, n, b.sampleRate)
    const o = turbine.getChannelData(0)
    for (let i = 0; i < n; i++) o[i] = i < f ? d[i] * Math.sqrt(i / f) + d[n + i] * Math.sqrt(1 - i / f) : d[i]
  })
  .catch(e => console.warn('turbine:', e))

// The buttons' click: Kenney's (sounds/LICENSE.txt), short and soft, fetched at load. A click is what unlocks audio, so
// it waits for that instead of being skipped: the very first button you press clicks too.
let tick: AudioBuffer | undefined
fetch(new URL('./sounds/click1.ogg', import.meta.url))
  .then(r => r.arrayBuffer())
  .then(a => ctx.decodeAudioData(a))
  .then(b => (tick = b))
  .catch(e => console.warn('click:', e))
export const uiClick = () => void ctx.resume().then(() => uiClickOn && tick && start(tick, 0.35))

// Landing from a jump: Kenney's soft footfall (sounds/LICENSE.txt), fetched at load. Till it's in, the synthesized step.
let touchdown: AudioBuffer | undefined
fetch(new URL('./sounds/footstep_carpet_000.ogg', import.meta.url))
  .then(r => r.arrayBuffer())
  .then(a => ctx.decodeAudioData(a))
  .then(b => (touchdown = b))
  .catch(e => console.warn('land:', e))
export function land(volume: number) {
  if (ctx.state !== 'running') return
  if (!touchdown) return play('step', undefined, volume)
  start(touchdown, volume)
}

// A loop whose pitch and volume the caller rides: the helicopter's rotor spinning up or dying.
export function engine(s: Sound, volume: number, pitch = 1) {
  if (ctx.state !== 'running') return
  const gain = new GainNode(ctx, { gain: volume })
  const b: AudioBuffer | AudioBuffer[] = s === 'rotor' && turbine ? turbine : SOUNDS[s]
  const src = new AudioBufferSourceNode(ctx, { buffer: Array.isArray(b) ? b[0] : b, loop: true, playbackRate: pitch })
  src.connect(gain).connect(sfxBus)
  src.start()
  return {
    pitch: (k: number, secs = 0.3) => src.playbackRate.setTargetAtTime(k, ctx.currentTime, secs),
    volume: (v: number, secs = 0.3) => gain.gain.setTargetAtTime(v, ctx.currentTime, secs),
    stop: () => src.stop(),
  }
}

// The map's background. Silent until a round starts (not in the menu, lobby or meetings).
const bedVolume = new GainNode(ctx, { gain: 0 })
bedVolume.connect(ambientBus)
const above = new GainNode(ctx, { gain: 1 })
const below = new GainNode(ctx, { gain: 0 }) // the map's INSIDE loop, if it has one
above.connect(bedVolume)
below.connect(bedVolume)
let bed: AudioBufferSourceNode | undefined
let cellar: AudioBufferSourceNode | undefined
let scape: { stop: () => void; out: (on: boolean) => void } | undefined
let playing = false, isOut = false

function moonScape() {
  const s = (moonBuffers ??= moonSounds())
  const station = new GainNode(ctx), muffle = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 20000 })
  const padLevel = new GainNode(ctx), quakes = new GainNode(ctx, { gain: 0 })
  const echo = new ConvolverNode(ctx, { buffer: s.room }), send = new GainNode(ctx, { gain: 0.6 })
  station.connect(muffle).connect(bedVolume)
  padLevel.connect(bedVolume)
  quakes.connect(bedVolume)
  send.connect(echo).connect(station)
  const loops = [s.station].map(buffer => {
    const src = new AudioBufferSourceNode(ctx, { buffer, loop: true })
    src.connect(station)
    src.start()
    return src
  })
  const stopPad = pad(padLevel)
  // the mains hum, beating slowly between left and right
  const hum = [[60, -0.6, 0.016], [60.08, 0.6, 0.016], [120, 0, 0.008], [180, 0, 0.004]].map(([frequency, pan, gain]) => {
    const o = new OscillatorNode(ctx, { frequency })
    o.connect(new GainNode(ctx, { gain })).connect(new StereoPannerNode(ctx, { pan })).connect(station)
    o.start()
    return o
  })
  // Something every few seconds inside, from anywhere about the module, in its echo; outside, rarely, a quake.
  let timer = 0
  const next = () => (timer = window.setTimeout(() => (fire(), next()), between(2.5, 9) * 1000))
  const fire = () => {
    if (!playing || ctx.state !== 'running' || (isOut && Math.random() > 0.1)) return
    const [buffer, volume] = pick(isOut ? s.outside : s.inside)
    const src = new AudioBufferSourceNode(ctx, { buffer, playbackRate: between(0.9, 1.1) })
    const panned = src.connect(new GainNode(ctx, { gain: volume })).connect(new StereoPannerNode(ctx, { pan: isOut ? 0 : between(-0.9, 0.9) }))
    panned.connect(isOut ? quakes : station)
    if (!isOut) panned.connect(send)
    src.start()
  }
  next()
  return {
    stop() {
      clearTimeout(timer)
      for (const l of [...loops, ...hum]) l.stop()
      stopPad()
      for (const n of [station, muffle, padLevel, quakes, echo, send]) n.disconnect()
    },
    out(on: boolean) {
      const t = ctx.currentTime
      muffle.frequency.setTargetAtTime(on ? 180 : 20000, t, 0.4) // through your boots: only the low throb
      station.gain.setTargetAtTime(on ? 0.3 : 1, t, 0.4)
      padLevel.gain.setTargetAtTime(on ? 0.3 : 0.55, t, 0.8)
      quakes.gain.setTargetAtTime(on ? 1 : 0, t, 0.3)
    },
  }
}

// ---- Jungle Outpost by day: a soundscape that doesn't loop ----------------------------------------------------------
// A bed (the breeze in the leaves, rising and falling in gusts; insects shrilling in the trees, swelling and fading) in
// stereo on a 12 s loop; over it, every second or two, a bird from somewhere round you, one of six kinds, never the same
// call twice. The river and the waterfall are loops of their own that come up as you near them (jungle.ts says how
// near). Made once, the first time you land in the jungle.
function jungleSounds() {
  const bed = make2(12, ch => {
    const leaves = lowpass(0.08, noise), body = lowpass(0.006, noise)
    let buzz = 0
    return t => {
      const gust = 0.55 + 0.45 * Math.sin((2 * Math.PI * 2 * t) / 12 + ch * 0.7) ** 2 * (0.6 + 0.4 * Math.sin((2 * Math.PI * 3 * t) / 12))
      buzz += (noise() - buzz) * 0.9 // the shrill part of a cicada: bright noise, pulsing fast
      const cicada = buzz * (0.5 + 0.5 * Math.sin(2 * Math.PI * 90 * t)) * Math.sin((2 * Math.PI * (ch ? 1 : 2) * t) / 12) ** 4
      return 0.5 * leaves(t) * gust + 0.6 * body(t) * gust + 0.025 * cicada
    }
  })
  // Birds. Each is a function of time drawn fresh every call, so no two are the same.
  const tone = (secs: number, hz: (t: number) => number, amp: (t: number) => number) => {
    let ph = 0
    return normalize(make(secs, t => ((ph += (2 * Math.PI * hz(t)) / RATE), Math.sin(ph) * amp(t))), 0.5)
  }
  const env = (t: number, a: number, b: number) => (t < a || t > b ? 0 : Math.sin((Math.PI * (t - a)) / (b - a)) ** 2)
  const birds = [
    // a warbler: a quick run of falling and rising chirps
    () => {
      const n = (3 + Math.random() * 5) | 0, gap = between(0.07, 0.12), f = between(2800, 4200), slope = between(-9000, 9000)
      return tone(n * gap + 0.1, t => f + slope * ((t % gap) - gap / 2) + 300 * Math.sin(t * 9), t => env(t % gap, 0, gap * 0.8) * (t < n * gap ? 1 : 0))
    },
    // two whistled notes, high then lower: "fee-bee"
    () => {
      const hi = between(2900, 3500), lo = hi * between(0.78, 0.86)
      return tone(0.75, t => (t < 0.3 ? hi : lo) + 40 * Math.sin(t * 60), t => env(t, 0, 0.28) + env(t, 0.36, 0.72))
    },
    // a dove somewhere in the trees: soft and low, three hoots
    () => {
      const f = between(420, 520)
      return tone(1.6, t => f * (1 + 0.06 * Math.sin(t * 7)), t => 0.8 * env(t, 0, 0.35) + env(t, 0.5, 1.05) + 0.7 * env(t, 1.15, 1.55))
    },
    // a trill: one note, rattled fast
    () => {
      const f = between(3600, 4800), rate = between(18, 30), secs = between(0.6, 1.3)
      return tone(secs, t => f - 300 * (t / secs), t => (0.5 + 0.5 * Math.sin(2 * Math.PI * rate * t)) * env(t, 0, secs))
    },
    // a long rising whistle, the kind that carries across a valley
    () => {
      const f = between(1600, 2200), secs = between(0.6, 0.9)
      return tone(secs, t => f * (1 + 0.6 * (t / secs) ** 2), t => env(t, 0, secs))
    },
    // a parrot's squawk, off in the canopy: harsh and nasal
    () => normalize(make(0.35, (() => {
      const f = between(900, 1300), r = resonator(between(1800, 2600), 0.98)
      let ph = 0
      return (t: number) => ((ph += (2 * Math.PI * f * (1 - 0.4 * t)) / RATE), r(Math.sign(Math.sin(ph)) * 0.5 + 0.2 * noise()) * env(t, 0, 0.35))
    })()), 0.5),
  ]
  // The river: the water's hush and its chatter over the stones, little bubbles popping up through it.
  const river = make2(9, () => {
    const hush = lowpass(0.25, noise), low = lowpass(0.02, noise)
    const pops: [number, number, number][] = Array.from({ length: 140 }, () => [Math.random() * 9, between(500, 1600), between(0.6, 1)])
    pops.sort((a, b) => a[0] - b[0])
    let first = 0 // t only grows: the pops already over are skipped for good
    return t => {
      let bubble = 0
      while (first < pops.length && t - pops[first][0] > 0.06) first++
      for (let i = first; i < pops.length && pops[i][0] <= t; i++) {
        const [at, f, k] = pops[i], u = t - at
        bubble += k * Math.sin(2 * Math.PI * f * u * (1 + 18 * u)) * Math.exp(-u * 70)
      }
      return 0.25 * hush(t) + 0.8 * low(t) + 0.07 * bubble
    }
  })
  // The waterfall: a broad roar, its weight low, churning slowly.
  const fall = make2(7, ch => {
    const roar = lowpass(0.15, noise), weight = lowpass(0.02, noise)
    return t => (0.35 * roar(t) + 1.2 * weight(t)) * (0.85 + 0.15 * Math.sin((2 * Math.PI * (3 + ch) * t) / 7))
  })
  return { bed: normalize(bed, 0.5), birds, river: normalize(river, 0.6), fall: normalize(fall, 0.7) }
}
let jungleBuffers: ReturnType<typeof jungleSounds> | undefined
const water = {
  river: undefined as GainNode | undefined,
  fall: undefined as GainNode | undefined,
  riverPan: undefined as PannerNode | undefined,
  fallPan: undefined as PannerNode | undefined,
  at: [-1, -1],
}

function jungleScape() {
  const s = (jungleBuffers ??= jungleSounds())
  const loop = (buffer: AudioBuffer, gain: number, pan?: PannerNode) => {
    const level = new GainNode(ctx, { gain })
    const src = new AudioBufferSourceNode(ctx, { buffer, loop: true })
    if (pan) src.connect(level).connect(pan).connect(above)
    else src.connect(level).connect(above)
    src.start()
    return { level, src }
  }
  const riverPan = new PannerNode(ctx, { panningModel: 'HRTF', distanceModel: 'linear', rolloffFactor: 0 })
  const fallPan = new PannerNode(ctx, { panningModel: 'HRTF', distanceModel: 'linear', rolloffFactor: 0 })
  const bed = loop(s.bed, 0.55), river = loop(s.river, 0, riverPan), fall = loop(s.fall, 0, fallPan)
  water.river = river.level
  water.fall = fall.level
  water.riverPan = riverPan
  water.fallPan = fallPan
  water.at = [-1, -1]
  const echo = new ConvolverNode(ctx, { buffer: forest() }), wet = new GainNode(ctx, { gain: 0.35 })
  echo.connect(wet).connect(above)
  // A bird every second or two, from anywhere round you, some near, most further off (quieter, duller, more echo).
  let timer = 0
  const next = () => (timer = window.setTimeout(() => (sing(), next()), between(0.8, 3.2) * 1000))
  const sing = () => {
    if (!playing || ctx.state !== 'running') return
    const far = Math.random(), src = new AudioBufferSourceNode(ctx, { buffer: pick(s.birds)(), playbackRate: between(0.94, 1.06) })
    const dull = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 9000 - far * 6000 })
    const panned = src.connect(dull).connect(new GainNode(ctx, { gain: 0.09 * (1 - far * 0.75) })).connect(new StereoPannerNode(ctx, { pan: between(-1, 1) }))
    panned.connect(above)
    panned.connect(echo)
    src.start()
  }
  next()
  return {
    stop() {
      clearTimeout(timer)
      for (const l of [bed, river, fall]) l.src.stop(), l.level.disconnect()
      riverPan.disconnect()
      fallPan.disconnect()
      echo.disconnect()
      wet.disconnect()
      water.river = water.fall = water.riverPan = water.fallPan = undefined
    },
    out() {},
  }
}
// The trees' echo: a second and a half of soft, darkening noise.
let forestEcho: AudioBuffer | undefined
function forest() {
  if (forestEcho) return forestEcho
  const b = ctx.createBuffer(2, Math.ceil(1.5 * RATE), RATE)
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch)
    let y = 0
    for (let i = 0; i < d.length; i++) {
      const t = i / RATE
      y += (noise() - y) * (0.6 - 0.5 * Math.min(1, t / 1.5))
      d[i] = y * Math.exp(-t * 3.5) * Math.min(1, t / 0.02)
    }
  }
  return (forestEcho = normalize(b, 0.2))
}
// How near you are to the river and to the falls, 0 (out of earshot) to 1 (at the water), plus their nearest world spot for HRTF panning.
export function nature(river: number, fall: number, riverAt?: { x: number; z: number }, fallAt?: { x: number; z: number }) {
  if (!water.river || !water.fall) return
  const t = ctx.currentTime
  if (Math.abs(river - water.at[0]) > 0.02) water.river.gain.setTargetAtTime(0.5 * river ** 1.5, t, 0.3), (water.at[0] = river)
  if (Math.abs(fall - water.at[1]) > 0.02) water.fall.gain.setTargetAtTime(0.8 * fall ** 1.6, t, 0.3), (water.at[1] = fall)
  if (riverAt && river > 0 && water.riverPan) {
    water.riverPan.positionX.setTargetAtTime(riverAt.x, t, 0.05)
    water.riverPan.positionZ.setTargetAtTime(riverAt.z, t, 0.05)
  }
  if (fallAt && fall > 0 && water.fallPan) {
    water.fallPan.positionX.setTargetAtTime(fallAt.x, t, 0.05)
    water.fallPan.positionZ.setTargetAtTime(fallAt.z, t, 0.05)
  }
}

export function ambient(map: MapId) {
  bed?.stop()
  cellar?.stop()
  scape?.stop()
  bed = cellar = scape = undefined
  if (map === 'moon') return (scape = moonScape()).out(isOut)
  if (map === 'jungle' || map === 'town') return void (scape = jungleScape()) // the town's birds and water are the jungle's
  bed = new AudioBufferSourceNode(ctx, { buffer: AMBIENT[map](), loop: true })
  bed.connect(above)
  bed.start()
  const inside = INSIDE[map]
  if (inside) (cellar = new AudioBufferSourceNode(ctx, { buffer: inside(), loop: true })).connect(below), cellar.start()
}
export const ambientOn = (on: boolean) => ((playing = on), bedVolume.gain.setTargetAtTime(on ? 0.6 : 0, ctx.currentTime, 0.4)) // ~1 s fade
export const thunder = () => ctx.state === 'running' && start(SOUNDS.thunder, Math.random() * 0.6 + 0.4, undefined, false, bedVolume) // part of the background

// Out on the regolith, in vacuum (the moon): it goes quiet, the station only a faint rumble through your boots.
export const outside = (on: boolean) => ((isOut = on), scape?.out(on))
// In the tombs (the desert): the wind fades to a murmur and the drips come up.
export function underground(on: boolean) {
  above.gain.setTargetAtTime(on ? 0.12 : 1, ctx.currentTime, 0.6)
  below.gain.setTargetAtTime(on ? 1 : 0, ctx.currentTime, 0.6)
}

// Your breathing in the helmet, for the visor's mist (main.ts): in through the nose, out a little longer; three breaths,
// no two the same length. Not heard: a breath looped in your ears the whole time you're out was too much.
const BREATHS = [4, 4.4, 3.7]
// How hard you're breathing out right now, 0..1.
export function exhale() {
  let u = (performance.now() / 1000) % (BREATHS[0] + BREATHS[1] + BREATHS[2])
  let k = 0
  while (k < 2 && u >= BREATHS[k]) u -= BREATHS[k++]
  const c = BREATHS[k]
  return u > 0.4 * c && u < 0.9 * c ? Math.sin((Math.PI * (u - 0.4 * c)) / (0.5 * c)) ** 2 : 0
}

// Your heartbeat, alone in the dark: main.ts calls it once a beat.
export const heartbeat = (volume: number) => play('beat', undefined, volume)

export const toggleMute = () => {
  muted = !muted
  listener.setMasterVolume(muted ? 0 : vols.master)
  radioBus.gain.setTargetAtTime(muted ? 0 : vols.radio * vols.master, ctx.currentTime, 0.05)
}
