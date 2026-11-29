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

// Footsteps: a soft heel-then-toe scuff on hard floor; a dry crunch of leaf litter in the jungle.
const scuff = lowpass(0.3, noise)
const heelToe = (t: number) => Math.exp(-t * 60) + (t > 0.06 ? 0.5 * Math.exp(-(t - 0.06) * 70) : 0)
let litter = 0
const crunch = () => {
  const n = noise() * (Math.random() < 0.3 ? 1 : 0.15) // crackles
  litter += (n - litter) * 0.25
  return n - litter // keep the crackle, drop the rumble
}
const rumble = lowpass(0.02, noise)
const SOUNDS = {
  step: make(0.16, t => 0.5 * scuff(t) * heelToe(t)),
  leaves: make(0.22, t => 0.35 * crunch() * heelToe(t * 0.6)),
  task: make(0.6, t => 0.25 * notes([660, 880, 1320], 0.08, t)),
  kill: make(0.7, t => 0.6 * noise() * Math.exp(-t * 20) + 0.35 * square(sweep(320, 4, t)) * Math.exp(-t * 3)),
  alarm: make(1.6, t => 0.3 * square(2 * Math.PI * ((t * 4) % 2 < 1 ? 800 : 600) * t) * Math.min(1, (1.6 - t) * 10)),
  klaxon: make(1, t => (t < 0.5 ? 0.25 * square(2 * Math.PI * 220 * t) * Math.min(1, t * 50, (0.5 - t) * 50) : 0)), // loops while the reactor melts
  down: make(1.2, t => 0.4 * Math.sin(sweep(300, 2, t)) * Math.exp(-t * 1.5)), // lights out
  thunder: make(3.5, t => (5 * rumble(t) * (0.7 + 0.3 * sin(1.3, t)) + 0.25 * noise() * Math.exp(-t * 12)) * Math.min(1, t * 8) * Math.exp(-t * 1.1)),
  clank: make(0.5, t => 0.25 * [523, 1241, 2087].reduce((s, f, i) => s + sin(f, t) * Math.exp(-t * (10 + i * 6)), 0) + 0.4 * noise() * Math.exp(-t * 80)),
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

// The map's background loop. Silent until a round starts (not in the menu, lobby or meetings).
const bedVolume = new GainNode(ctx, { gain: 0 })
bedVolume.connect(out)
let bed: AudioBufferSourceNode | undefined
export function ambient(map: MapId) {
  bed?.stop()
  bed = new AudioBufferSourceNode(ctx, { buffer: AMBIENT[map](), loop: true })
  bed.connect(bedVolume)
  bed.start()
}
export const ambientOn = (on: boolean) => bedVolume.gain.setTargetAtTime(on ? 0.6 : 0, ctx.currentTime, 0.4) // ~1 s fade
export const thunder = () => ctx.state === 'running' && start(SOUNDS.thunder, Math.random() * 0.6 + 0.4, undefined, false, bedVolume) // part of the background

export const toggleMute = () => listener.setMasterVolume(listener.getMasterVolume() ? 0 : 1)
