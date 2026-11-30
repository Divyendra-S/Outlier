import * as THREE from 'three'
import type { MapId } from '../../shared/maps'

// Every sound is synthesized here at load: no audio files. Positional ones use the listener on the camera.
export const listener = new THREE.AudioListener()
const ctx = listener.context
const out = listener.getInput()
const RATE = ctx.sampleRate
for (const e of ['pointerdown', 'keydown']) addEventListener(e, () => ctx.resume()) // browsers start audio muted until a click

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
const sweep = (from: number, k: number, t: number) => (2 * Math.PI * from * (1 - Math.exp(-k * t))) / k // phase of a pitch falling from `from` Hz
const notes = (hz: number[], gap: number, t: number) => hz.reduce((s, f, i) => (t < i * gap ? s : s + sin(f, t - i * gap) * Math.exp(-(t - i * gap) * 8)), 0)

// Footsteps: a soft heel-then-toe scuff on hard floor; a dry crunch of leaf litter in the jungle; a soft, gritty hush in sand.
const scuff = lowpass(0.3, noise)
const heelToe = (t: number) => Math.exp(-t * 60) + (t > 0.06 ? 0.5 * Math.exp(-(t - 0.06) * 70) : 0)
let litter = 0
const crunch = () => {
  const n = noise() * (Math.random() < 0.3 ? 1 : 0.15) // crackles
  litter += (n - litter) * 0.25
  return n - litter // keep the crackle, drop the rumble
}
let grit = 0
const sandy = () => (grit += (noise() * (Math.random() < 0.4 ? 1 : 0.3) - grit) * 0.35) // grains: muffled, a little crackle
const rumble = lowpass(0.02, noise)
const thump = lowpass(0.05, noise)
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
  step: make(0.16, t => 0.5 * scuff(t) * heelToe(t)),
  leaves: make(0.22, t => 0.35 * crunch() * heelToe(t * 0.6)),
  sand: make(0.26, t => 0.9 * sandy() * heelToe(t * 0.5) * Math.min(1, t * 60)),
  task: make(0.6, t => 0.25 * notes([660, 880, 1320], 0.08, t)),
  kill: make(0.7, t => 0.6 * noise() * Math.exp(-t * 20) + 0.35 * square(sweep(320, 4, t)) * Math.exp(-t * 3)),
  alarm: make(1.6, t => 0.3 * square(2 * Math.PI * ((t * 4) % 2 < 1 ? 800 : 600) * t) * Math.min(1, (1.6 - t) * 10)),
  klaxon: make(1, t => (t < 0.5 ? 0.25 * square(2 * Math.PI * 220 * t) * Math.min(1, t * 50, (0.5 - t) * 50) : 0)), // loops while the reactor melts
  down: make(1.2, t => 0.4 * Math.sin(sweep(300, 2, t)) * Math.exp(-t * 1.5)), // lights out
  thunder: make(3.5, t => (5 * rumble(t) * (0.7 + 0.3 * sin(1.3, t)) + 0.25 * noise() * Math.exp(-t * 12)) * Math.min(1, t * 8) * Math.exp(-t * 1.1)),
  clank: make(0.5, t => 0.25 * [523, 1241, 2087].reduce((s, f, i) => s + sin(f, t) * Math.exp(-t * (10 + i * 6)), 0) + 0.4 * noise() * Math.exp(-t * 80)),
  // In a suit on the Moon there's no air to carry a sound: you hear your boots only through your own body, a dull thud.
  thud: make(0.3, t => (0.9 * thump(t) + 0.5 * sin(70, t)) * Math.exp(-t * 18)),
  hiss: make(1.4, t => 0.3 * hissy() * Math.min(1, t * 12) * Math.exp(-t * 2.2) + 0.12 * sin(880, t) * Math.exp(-t * 30)), // seals, valves: a suit on, an airlock
  // The story's helicopter (story.ts): the rotor's thwop five times a second over the turbine's whine (loops, 1 s), the
  // fuel cutoff's click, the engine dying with a bang, the warning beeps (loops), hitting the trees, and your ears ringing.
  rotor: make(1, t => 0.9 * chop(t) * Math.exp(-((t * 5) % 1) * 7) + 0.2 * sin(45, t) * Math.exp(-((t * 5) % 1) * 4) + 0.015 * sin(1800, t) + 0.01 * sin(2700, t)),
  click: make(0.2, t => 0.5 * noise() * Math.exp(-t * 150) + 0.15 * sin(1400, t) * Math.exp(-t * 40)),
  bang: make(2, t => 0.7 * noise() * Math.exp(-t * 14) + 0.5 * Math.sin(sweep(140, 2, t)) * Math.exp(-t * 2) + 3 * crash(t) * Math.exp(-t * 1.5)),
  warn: make(1, t => ((t * 2) % 1 < 0.3 ? 0.12 * square(2 * Math.PI * 1100 * t) : 0)),
  impact: make(2.5, t => (4 * crash(t) + 0.6 * sin(48, t)) * Math.exp(-t * 2.5) + 0.5 * crunch() * Math.exp(-t * 4)),
  ring: make(5, t => 0.05 * sin(3400, t) * Math.min(1, t * 2) * Math.exp(-t * 0.5)),
}
export type Sound = keyof typeof SOUNDS

// 8 s loops; every rhythm and pitch fits a whole number of times in 8 s, so the seam is silent.
const AMBIENT: Record<MapId, () => AudioBuffer> = {
  cyberpunk: () => {
    const rain = lowpass(0.12, noise) // soft patter, not a hiss
    const rumble = lowpass(0.01, noise)
    return make(8, t => 0.1 * rain(t) + 0.3 * rumble(t) + 0.05 * sin(55, t) + 0.025 * sin(110, t) + 0.012 * sin(165, t))
  },
  jungle: () => {
    const wind = lowpass(0.005, noise)
    const gate = (hz: number, duty: number, t: number) => ((t * hz) % 1 < duty ? 1 : 0)
    return make(8, t => {
      const crickets = 0.03 * sin(4400, t) * gate(30, 0.5, t) * gate(1.25, 0.4, t) + 0.02 * sin(5200, t) * gate(24, 0.5, t) * gate(0.875, 0.3, t + 0.4)
      const f = t % 4
      const frog = f > 1 && f < 1.35 ? 0.12 * sin(180, t) * gate(16, 0.5, t) : 0
      const b = t - 5.5
      const bird = b > 0 && b < 0.3 ? 0.05 * Math.sin(2 * Math.PI * (2000 * b + 1600 * b * b)) * Math.sin((Math.PI * b) / 0.3) : 0
      return crickets + frog + bird + 0.6 * wind(t)
    })
  },
  moon: () => {
    // the station: air handlers, the deep hum of the reactor's pumps, a console chirping now and then
    const fans = lowpass(0.04, noise)
    const pumps = lowpass(0.008, noise)
    return make(8, t => {
      const chirp = [1.2, 4.7].reduce((s, at) => s + (t > at && t < at + 0.12 ? 0.02 * sin(2400, t) * Math.sin((Math.PI * (t - at)) / 0.12) : 0), 0)
      return 0.05 * fans(t) * (0.8 + 0.2 * sin(0.25, t)) + 0.4 * pumps(t) + 0.04 * sin(60, t) + 0.02 * sin(120, t) + 0.008 * sin(180, t) * sin(0.5, t) + chirp
    })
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

function start(buffer: AudioBuffer, volume: number, at?: { x: number; z: number }, loop = false, to: AudioNode = out) {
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

// A one-shot, optionally from a spot in the world. Skipped until audio is unlocked, so nothing piles up and plays at once.
export function play(s: Sound, at?: { x: number; z: number }, volume = 1, loop = false) {
  return ctx.state === 'running' ? start(SOUNDS[s], volume, at, loop) : undefined
}

// A loop whose pitch and volume the caller rides: the helicopter's rotor spinning up or dying.
export function engine(s: Sound, volume: number, pitch = 1) {
  if (ctx.state !== 'running') return
  const gain = new GainNode(ctx, { gain: volume })
  const src = new AudioBufferSourceNode(ctx, { buffer: SOUNDS[s], loop: true, playbackRate: pitch })
  src.connect(gain).connect(out)
  src.start()
  return {
    pitch: (k: number, secs = 0.3) => src.playbackRate.setTargetAtTime(k, ctx.currentTime, secs),
    volume: (v: number, secs = 0.3) => gain.gain.setTargetAtTime(v, ctx.currentTime, secs),
    stop: () => src.stop(),
  }
}

// The map's background loop. Silent until a round starts (not in the menu, lobby or meetings).
const bedVolume = new GainNode(ctx, { gain: 0 })
const hush = new GainNode(ctx, { gain: 1 }) // outside, in vacuum: the station's hum fades away
bedVolume.connect(hush).connect(out)
const above = new GainNode(ctx, { gain: 1 })
const below = new GainNode(ctx, { gain: 0 }) // the map's INSIDE loop, if it has one
above.connect(bedVolume)
below.connect(bedVolume)
let bed: AudioBufferSourceNode | undefined
let cellar: AudioBufferSourceNode | undefined
export function ambient(map: MapId) {
  bed?.stop()
  cellar?.stop()
  bed = new AudioBufferSourceNode(ctx, { buffer: AMBIENT[map](), loop: true })
  bed.connect(above)
  bed.start()
  const inside = INSIDE[map]
  cellar = inside && new AudioBufferSourceNode(ctx, { buffer: inside(), loop: true })
  cellar?.connect(below)
  cellar?.start()
}
export const ambientOn = (on: boolean) => bedVolume.gain.setTargetAtTime(on ? 0.6 : 0, ctx.currentTime, 0.4) // ~1 s fade
export const thunder = () => ctx.state === 'running' && start(SOUNDS.thunder, Math.random() * 0.6 + 0.4, undefined, false, bedVolume) // part of the background

export const outside = (on: boolean) => hush.gain.setTargetAtTime(on ? 0.05 : 1, ctx.currentTime, 0.5)
// In the tombs: the wind fades to a murmur and the drips come up.
export function underground(on: boolean) {
  above.gain.setTargetAtTime(on ? 0.12 : 1, ctx.currentTime, 0.6)
  below.gain.setTargetAtTime(on ? 1 : 0, ctx.currentTime, 0.6)
}

// Your breathing inside the helmet: in through the nose, out a little longer, every four seconds.
const breath = (() => {
  const air = lowpass(0.08, noise)
  return make(4, t => {
    const inhale = t < 1.4 ? Math.sin((Math.PI * t) / 1.4) ** 2 : 0
    const exhale = t > 1.6 && t < 3.6 ? Math.sin((Math.PI * (t - 1.6)) / 2) ** 2 : 0
    return air(t) * (0.5 * inhale + 0.7 * exhale)
  })
})()
const breathVolume = new GainNode(ctx, { gain: 0 })
breathVolume.connect(out)
let breathing: AudioBufferSourceNode | undefined
export function breathe(on: boolean) {
  if (on && !breathing && ctx.state === 'running') (breathing = new AudioBufferSourceNode(ctx, { buffer: breath, loop: true })).connect(breathVolume), breathing.start()
  breathVolume.gain.setTargetAtTime(on ? 0.15 : 0, ctx.currentTime, 0.3)
}

export const toggleMute = () => listener.setMasterVolume(listener.getMasterVolume() ? 0 : 1)
