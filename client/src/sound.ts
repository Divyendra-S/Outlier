import * as THREE from 'three'
import type { MapId } from '../../shared/maps'

// Every sound is synthesized here at load: no audio files. Positional ones use the listener on the camera.
export const listener = new THREE.AudioListener()
const ctx = listener.context
export const audioCtx = ctx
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
const thump = lowpass(0.05, noise)
let hissPrev = 0
const hissy = () => {
  const n = noise()
  const out = n - hissPrev // high-passed: a hiss, no roar
  hissPrev = n
  return out
}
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
  // In a suit on the Moon there's no air to carry a sound: you hear your boots only through your own body, a dull thud.
  thud: make(0.3, t => (0.9 * thump(t) + 0.5 * sin(70, t)) * Math.exp(-t * 18)),
  hiss: make(1.4, t => 0.3 * hissy() * Math.min(1, t * 12) * Math.exp(-t * 2.2) + 0.12 * sin(880, t) * Math.exp(-t * 30)), // seals, valves: a suit on, an airlock
  // The suit radio's squelch: a click as a channel opens or closes, a breath of hiss after it.
  click: make(0.18, t => (t < 0.004 ? noise() : 0) + 0.35 * hissy() * Math.exp(-t * 28)),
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
const AMBIENT: Record<Exclude<MapId, 'moon'>, () => AudioBuffer> = { // the moon's is a whole soundscape: below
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

// The radio's static: a loop of band-limited noise (voice.ts plays it under transmissions, louder with comms down).
let staticLoop: AudioBuffer | undefined
export const radioStatic = () =>
  (staticLoop ??= make(3, (() => {
    const lo = lowpass(0.5, noise), hi = lowpass(0.08, noise)
    return () => (lo(0) - hi(0)) * (Math.random() < 0.002 ? 4 : 1)
  })()))

// A one-shot, optionally from a spot in the world. Skipped until audio is unlocked, so nothing piles up and plays at once.
export function play(s: Sound, at?: { x: number; z: number }, volume = 1, loop = false) {
  return ctx.state === 'running' ? start(SOUNDS[s], volume, at, loop) : undefined
}

// ---- Selene Station: a soundscape that doesn't loop ---------------------------------------------------------------
// Inside: the station (air handlers, the reactor's pumps, mains hum) in stereo on a 13 s loop, and over it, every few
// seconds, something from somewhere else: the hull ticking as it cools, a creak, a far clunk, consoles, someone on the
// intercom, each from its own side and in the module's echo. Under it all a slow pad drifts between four chords. Outside,
// in vacuum, the station is only a rumble through your boots: you hear your suit (its fan, the radio's hiss, squelch and
// chatter) and the pad, louder. The sounds are made once, the first time you land on the Moon.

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
const between = (a: number, b: number) => a + Math.random() * (b - a)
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
  // The radio: someone talking, words you can't make out. A buzz (the voice) through two formants that move every
  // syllable, squeezed into a radio's narrow band and clipped a little; the squelch's click before, its hiss after.
  const chatter = (secs: number) => {
    const f1 = resonator(500, 0.985), f2 = resonator(1500, 0.98)
    let phase = 0, pitch = between(105, 150), syl = 0, sylEnd = 0, F1 = 500, F2 = 1500, T1 = 500, T2 = 1500, gap = false, low = 0
    const end = secs - 0.35
    return normalize(make(secs, t => {
      if (t >= sylEnd) {
        gap = Math.random() < 0.22
        syl = t
        sylEnd = t + (gap ? between(0.08, 0.3) : between(0.09, 0.22))
        T1 = between(300, 850)
        T2 = between(900, 2300)
        pitch = Math.min(170, Math.max(95, pitch * between(0.94, 1.06)))
      }
      F1 += (T1 - F1) * 0.002
      F2 += (T2 - F2) * 0.002
      phase += pitch / RATE
      const buzz = phase >= 1 ? (phase--, 1) : 0
      const env = gap || t > end ? 0 : Math.sin((Math.PI * (t - syl)) / (sylEnd - syl)) ** 0.7
      let v = (f1(buzz, F1) + 0.6 * f2(buzz, F2) + 0.02 * noise()) * env
      low += (v - low) * 0.05
      v = Math.tanh((v - low) * 8) // the radio's low cut, and its clipping
      return 0.8 * v + (t < 0.015 ? 0.6 * noise() : 0) + (t > end ? 0.5 * noise() * Math.exp(-(t - end) * 12) : 0) + 0.04 * noise()
    }), 0.4)
  }
  // in the suit: the radio's squelch, its status chirp, and (rarely) a moonquake, felt through your boots
  const squelch = () => normalize(make(0.35, t => (t < 0.01 ? noise() : 0) + 0.5 * hissy() * Math.exp(-t * 10)), 0.35)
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
  // The suit: its fan (a band of noise, and the motor's whine), the radio's open hiss with a crackle now and then.
  const suit = make2(9, ch => {
    const a = lowpass(0.15, noise), b = lowpass(0.03, noise), h = lowpass(0.9, noise)
    let prev = 0
    return t => {
      const x = h(t), hiss = x - prev
      prev = x
      return 0.35 * (a(t) - b(t)) + 0.006 * sin(234 + ch / 9, t) + 0.012 * hiss + (Math.random() < 0.0003 ? 0.15 * noise() : 0)
    }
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
    station, suit, room,
    inside: [
      ...[1900, 2600, 3400].map(f => [ping(f), 0.07] as const),
      ...[[1.6, 60], [2.4, 45], [1.2, 85]].map(([s, r]) => [creak(s, r), 0.09] as const),
      [clunk(), 0.14], [clunk(), 0.1],
      ...[[1568, 2093], [2093, 1568, 2093], [1175, 1568], [2637, 2349]].map(hz => [beeps(hz), 0.05] as const),
      [chatter(2.2), 0.05], [chatter(3.1), 0.05],
    ] as [AudioBuffer, number][],
    outside: [[squelch(), 0.05], [squelch(), 0.05], [chatter(2.6), 0.07], [chatter(1.8), 0.07], [beeps([2637, 3520]), 0.035], [quake(), 0.3]] as [AudioBuffer, number][],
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

// The map's background. Silent until a round starts (not in the menu, lobby or meetings).
const bedVolume = new GainNode(ctx, { gain: 0 })
bedVolume.connect(out)
let bed: AudioBufferSourceNode | undefined
let scape: { stop: () => void; out: (on: boolean) => void } | undefined
let playing = false, isOut = false

function moonScape() {
  const s = (moonBuffers ??= moonSounds())
  const station = new GainNode(ctx), muffle = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 20000 })
  const padLevel = new GainNode(ctx), suit = new GainNode(ctx, { gain: 0 })
  const echo = new ConvolverNode(ctx, { buffer: s.room }), send = new GainNode(ctx, { gain: 0.6 })
  station.connect(muffle).connect(bedVolume)
  padLevel.connect(bedVolume)
  suit.connect(bedVolume)
  send.connect(echo).connect(station)
  const loops = [s.station, s.suit].map((buffer, i) => {
    const src = new AudioBufferSourceNode(ctx, { buffer, loop: true })
    src.connect(i ? suit : station)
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
  // Something every few seconds: inside, from anywhere about the module, in its echo; outside, in your helmet.
  let timer = 0
  const next = () => (timer = window.setTimeout(() => (fire(), next()), between(2.5, 9) * 1000))
  const fire = () => {
    if (!playing || ctx.state !== 'running') return
    const [buffer, volume] = pick(isOut ? s.outside : s.inside)
    const src = new AudioBufferSourceNode(ctx, { buffer, playbackRate: between(0.9, 1.1) })
    const panned = src.connect(new GainNode(ctx, { gain: volume })).connect(new StereoPannerNode(ctx, { pan: isOut ? 0 : between(-0.9, 0.9) }))
    panned.connect(isOut ? suit : station)
    if (!isOut) panned.connect(send)
    src.start()
  }
  next()
  return {
    stop() {
      clearTimeout(timer)
      for (const l of [...loops, ...hum]) l.stop()
      stopPad()
      for (const n of [station, muffle, padLevel, suit, echo, send]) n.disconnect()
    },
    out(on: boolean) {
      const t = ctx.currentTime
      muffle.frequency.setTargetAtTime(on ? 180 : 20000, t, 0.4) // through your boots: only the low throb
      station.gain.setTargetAtTime(on ? 0.6 : 1, t, 0.4)
      padLevel.gain.setTargetAtTime(on ? 1 : 0.55, t, 0.8)
      suit.gain.setTargetAtTime(on ? 1 : 0, t, 0.3)
    },
  }
}

export function ambient(map: MapId) {
  bed?.stop()
  scape?.stop()
  bed = scape = undefined
  if (map === 'moon') (scape = moonScape()).out(isOut)
  else (bed = new AudioBufferSourceNode(ctx, { buffer: AMBIENT[map](), loop: true })).connect(bedVolume), bed.start()
}
export const ambientOn = (on: boolean) => ((playing = on), bedVolume.gain.setTargetAtTime(on ? 0.6 : 0, ctx.currentTime, 0.4)) // ~1 s fade
export const thunder = () => ctx.state === 'running' && start(SOUNDS.thunder, Math.random() * 0.6 + 0.4, undefined, false, bedVolume) // part of the background

// Out on the regolith, in vacuum (the moon): the station falls to a rumble, your suit and the pad come up.
export const outside = (on: boolean) => ((isOut = on), scape?.out(on))

// Your breathing inside the helmet: in through the nose, out a little longer; three breaths, no two the same length
// or depth, so the loop doesn't tick like a clock.
const breath = (() => {
  const air = lowpass(0.08, noise)
  const lengths = [4, 4.4, 3.7], depths = [1, 0.85, 1.1]
  return make(lengths[0] + lengths[1] + lengths[2], t => {
    let k = 0, at = 0
    while (k < 2 && t >= at + lengths[k]) at += lengths[k++]
    const c = lengths[k], u = t - at
    const inhale = u < 0.35 * c ? Math.sin((Math.PI * u) / (0.35 * c)) ** 2 : 0
    const exhale = u > 0.4 * c && u < 0.9 * c ? Math.sin((Math.PI * (u - 0.4 * c)) / (0.5 * c)) ** 2 : 0
    return air(t) * (0.5 * inhale + 0.7 * exhale) * depths[k]
  })
})()
const breathVolume = new GainNode(ctx, { gain: 0 })
breathVolume.connect(out)
let breathing: AudioBufferSourceNode | undefined
let breathFrom = 0 // ctx time the loop started
export function breathe(on: boolean) {
  if (on && !breathing && ctx.state === 'running') (breathing = new AudioBufferSourceNode(ctx, { buffer: breath, loop: true })).connect(breathVolume), breathing.start(), (breathFrom = ctx.currentTime)
  breathVolume.gain.setTargetAtTime(on ? 0.5 : 0, ctx.currentTime, 0.3)
}
// How hard you're breathing out right now, 0..1, in step with the breath you hear (the visor mists as you do).
export function exhale() {
  const lengths = [4, 4.4, 3.7]
  let u = breathing ? (ctx.currentTime - breathFrom) % 12.1 : (performance.now() / 1000) % 12.1
  let k = 0
  while (k < 2 && u >= lengths[k]) u -= lengths[k++]
  const c = lengths[k]
  return u > 0.4 * c && u < 0.9 * c ? Math.sin((Math.PI * (u - 0.4 * c)) / (0.5 * c)) ** 2 : 0
}

// Your heartbeat, alone in the dark: main.ts calls it once a beat.
export const heartbeat = (volume: number) => play('beat', undefined, volume)

export const toggleMute = () => listener.setMasterVolume(listener.getMasterVolume() ? 0 : 1)
