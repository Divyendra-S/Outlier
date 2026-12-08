import { MAPS, grid } from '../../shared/maps'
import type { RoomState } from '../../shared/types'
import { seen, socket } from './net'
import { audioCtx as ctx, play, radioBus, radioStatic } from './sound'
import { splash } from './ui/hud'

// Proximity voice + optional VHS meeting webcam over a WebRTC mesh (fine for 10 players); the server only relays the handshake.
// Who you hear: everyone in the lobby; in play, only people you can see, fading out with distance
// (so the living never hear ghosts or a saboteur in a vent); in meetings the living hear the living, ghosts hear everyone.
// On the Moon sound doesn't carry in vacuum: outside, nobody hears you near them. Anyone in a space suit is on the suit
// radio instead, wherever they are: a narrow, crackly band, a squelch click as each transmission opens and closes,
// static under it; the comms sabotage leaves only the static.
// The relay (Cloudflare TURN): without it, players whose networks can't reach each other directly (mobile data,
// hotspots, CGNAT, IPv6-only next to IPv4-only) never connect, so some pairs hear each other and others don't. The game
// server sends it, with a short-lived login, as we connect.
// ponytail: muting is done by the listener, so a hacked client could hear everyone.
const STUN: RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }]
let relay: RTCIceServer[] = []
socket.on('ice', s => (relay = s))
const DEFAULT_RANGE = 15 // m (host-adjustable 5..25 m)
const GHOST_RANGE = 9 // m (ghost whispers to living saboteurs)
const HAUNT_COOLDOWN = 25_000 // ms between haunt warning prompts
// The radio & proximity voice through Web Audio (the <audio> element stays on, at volume 0 when Web Audio plays it:
// Chrome only feeds a remote WebRTC stream to Web Audio while a media element plays it).
type Radio = { level: AnalyserNode; voice: GainNode; open: boolean; quiet: number; buf: Float32Array<ArrayBuffer> }
type Prox = { panner: PannerNode; hi: BiquadFilterNode; filter: BiquadFilterNode; voice: GainNode; wet: GainNode }
// Everyone in the room is on a call with everyone else, whether they talk or not: mic, speaker and distance only set what's
// sent and how loud it plays. Each call carries one audio and one video channel from the start, so turning the mic or cam
// on later only swaps the track, never a new handshake. The lower id calls; a call that breaks is hung up on both ends
// and the lower id calls again.
type Peer = {
  pc: RTCPeerConnection
  sid: string // this call's id: both ends tag their signals with it, so a stale call is told from a fresh one
  audio: HTMLAudioElement
  videoStream?: MediaStream
  chain: Promise<unknown>
  makingOffer: boolean
  ignoreOffer: boolean
  born: number
  deadline: number // hang up if it isn't connected by then (0: it is)
  src?: MediaStreamAudioSourceNode
  level?: AnalyserNode
  audible: boolean
  radio?: Radio
  prox?: Prox
  on: boolean // on the suit radio
}
const peers = new Map<string, Peer>()
// A voice the browser wouldn't play unasked (an iPhone, till you've turned your own mic on) plays on your next tap or key
for (const e of ['pointerup', 'keydown'])
  addEventListener(e, () => {
    for (const p of peers.values()) if (p.audio.paused && p.audio.srcObject) void p.audio.play().catch(() => {})
  })
const want = new Set<string>()
const retry = new Map<string, number>() // the lower id calls them again no sooner than this
const lonely = new Map<string, number>() // since when the lower id hasn't called us
const speech = new Map<string, number>() // smoothed 0..1 speaking level per player id
const levelBuf = new Float32Array(256)
let micSrc: MediaStreamAudioSourceNode | undefined
let micLevel: AnalyserNode | undefined
let micSending = false
const ghostsNear = new Map<string, { x: number; z: number }>() // ghosts within GHOST_RANGE of you (living saboteur only)
socket.on('whispers', list => {
  ghostsNear.clear()
  for (const [id, x, z] of list) ghostsNear.set(id, { x, z })
})
let hauntWarnAt = 0
let ghostWarnAt = 0
let room: RoomState | undefined
let housekeep = 0
let myId = ''
let mic: MediaStream | undefined
let asking: Promise<MediaStream> | undefined
let camStream: MediaStream | undefined
let globalVoice = false // [T] mic toggle (independent of speaker & Jungle radio)
let speakerOn = true // incoming voice speaker toggle (like BGMI: hear even with mic off)
let micId = ''
let camId = ''
let outId = ''

export const voiceOn = () => globalVoice
export const isSpeakerOn = () => speakerOn
export const toggleSpeaker = () => (speakerOn = !speakerOn)
export const camOn = () => !!camStream
export const getLocalVideo = () => camStream
export const getRemoteVideo = (id: string) => peers.get(id)?.videoStream
export const speakingLevel = (id: string) => speech.get(id) ?? 0

const MIC_ON_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="5.5" y="1.5" width="5" height="8" rx="2.5" fill="currentColor"/><path d="M3.5 7.5a4.5 4.5 0 0 0 9 0M8 12v2.5M5.5 14.5h5" stroke="currentColor" stroke-width="1.4" fill="none" stroke-linecap="round"/></svg>'
const MIC_OFF_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="5.5" y="1.5" width="5" height="8" rx="2.5" fill="currentColor" opacity="0.45"/><path d="M3.5 7.5a4.5 4.5 0 0 0 9 0M8 12v2.5M5.5 14.5h5M2.5 2.5l11 11" stroke="currentColor" stroke-width="1.4" fill="none" stroke-linecap="round"/></svg>'

export function micBadge(id: string, on: boolean) {
  const el = document.createElement('span')
  el.className = `spk ${on ? 'on' : 'off'}`
  el.dataset.spk = id
  el.title = on ? 'Mic on' : 'Mic off'
  el.innerHTML = (on ? MIC_ON_SVG : MIC_OFF_SVG) + (on ? '<span class="bars"><span></span><span></span><span></span></span>' : '')
  return el
}

export function updateMicBadges(root: ParentNode) {
  for (const el of root.querySelectorAll<HTMLElement>('[data-spk]')) {
    const lv = speakingLevel(el.dataset.spk!)
    el.classList.toggle('live', lv > 0.04)
    el.style.setProperty('--lv', lv.toFixed(2))
  }
}

function attachLocalAnalyser(stream: MediaStream) {
  micSrc?.disconnect()
  micSrc = micLevel = undefined
  if (!stream.getAudioTracks().length) return
  micSrc = ctx.createMediaStreamSource(stream)
  micLevel = new AnalyserNode(ctx, { fftSize: 256 })
  micSrc.connect(micLevel)
}

const micTrack = () => mic?.getAudioTracks()[0] ?? null
const camTrack = () => camStream?.getVideoTracks()[0] ?? null
const send = (kind: 'audio' | 'video', track: MediaStreamTrack | null) => {
  for (const p of peers.values())
    for (const t of p.pc.getTransceivers()) if (t.receiver.track.kind === kind) t.sender.replaceTrack(track).catch(() => {})
}
const who = (id: string) => room?.players.find(p => p.id === id)?.name ?? id

export async function listDevices() {
  if (!navigator.mediaDevices?.enumerateDevices) return { mics: [], outs: [], cams: [] }
  const all = await navigator.mediaDevices.enumerateDevices()
  return {
    mics: all.filter(d => d.kind === 'audioinput'),
    outs: all.filter(d => d.kind === 'audiooutput'),
    cams: all.filter(d => d.kind === 'videoinput'),
  }
}

export async function setDevices(next: { micId?: string; camId?: string; outId?: string }) {
  if (next.micId !== undefined && next.micId !== micId) {
    micId = next.micId
    if (mic) {
      const fresh = await navigator.mediaDevices.getUserMedia({ audio: { ...(micId && { deviceId: { exact: micId } }), echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
      for (const t of mic.getTracks()) t.stop()
      mic = fresh
      attachLocalAnalyser(mic)
      send('audio', micTrack())
    }
  }
  if (next.camId !== undefined && next.camId !== camId) {
    camId = next.camId
    if (camStream) {
      stopCamStream()
      await toggleCam()
    }
  }
  if (next.outId !== undefined && next.outId !== outId) {
    outId = next.outId
    for (const p of peers.values()) (p.audio as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }).setSinkId?.(outId).catch(() => {})
  }
}

function acquireMic() {
  return (asking ??= navigator.mediaDevices
    .getUserMedia({ audio: { ...(micId && { deviceId: { exact: micId } }), echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
    .then(
      m => ((mic = m), attachLocalAnalyser(m), send('audio', micTrack()), m),
      e => ((asking = undefined), Promise.reject(e)), // refused: ask again next time
    ))
}

export async function ensureRadioMic() {
  await acquireMic().catch(() => {})
}

export async function toggleVoice() {
  if (globalVoice) {
    globalVoice = false
  } else {
    await acquireMic()
    globalVoice = true
  }
  socket.emit('voice', globalVoice)
}

export async function toggleCam() {
  if (camStream) {
    stopCamStream()
  } else {
    camStream = await navigator.mediaDevices.getUserMedia({
      video: { ...(camId && { deviceId: { exact: camId } }), width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 15, max: 15 } },
      audio: false,
    })
    send('video', camTrack())
  }
  socket.emit('cam', !!camStream)
}

export function stopCam() {
  if (!camStream) return
  stopCamStream()
  socket.emit('cam', false)
}

function stopCamStream() {
  if (!camStream) return
  for (const t of camStream.getTracks()) t.stop()
  camStream = undefined
  send('video', null)
}

// caller: we're the lower id, so we open the channels and make the offer; the other end fills its side in on answering.
function peer(id: string, sid: string, caller: boolean): Peer {
  const pc = new RTCPeerConnection({ iceServers: [...STUN, ...relay] })
  const audio = new Audio() // a media element (not Web Audio), so the browser's echo cancellation works on speakers
  audio.autoplay = true
  if (outId) (audio as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }).setSinkId?.(outId).catch(() => {})
  const now = performance.now()
  const p: Peer = { pc, sid, audio, chain: Promise.resolve(), makingOffer: false, ignoreOffer: false, born: now, deadline: now + 15_000, audible: false, on: false }
  pc.ontrack = e => {
    const stream = e.streams[0] ?? new MediaStream([e.track])
    if (e.track.kind === 'audio') {
      p.audio.srcObject = stream
      void p.audio.play().catch(() => {})
      p.src?.disconnect()
      p.radio?.voice.disconnect() // a new stream: plug the radio & proximity into it afresh
      p.prox?.voice.disconnect()
      p.src = p.level = p.radio = p.prox = undefined
      streamSrc(p)
    } else if (e.track.kind === 'video') p.videoStream = stream
  }
  pc.onicecandidate = e => e.candidate && socket.emit('signal', id, { sid, candidate: e.candidate.toJSON() })
  pc.onconnectionstatechange = () => {
    const s = pc.connectionState
    if (peers.get(id) !== p) return
    console.info('[voice]', who(id), s)
    p.deadline = s === 'connected' ? 0 : s === 'disconnected' ? performance.now() + 6_000 : p.deadline // a blip often mends itself
    if (s === 'failed') hangUp(id)
  }
  pc.onnegotiationneeded = () =>
    queue(p, async () => {
      if (pc.signalingState !== 'stable') return // asked again once it is
      p.makingOffer = true
      try {
        await pc.setLocalDescription()
        socket.emit('signal', id, { sid, sdp: pc.localDescription!.toJSON() })
      } finally {
        p.makingOffer = false
      }
    })
  peers.set(id, p)
  if (caller) pc.addTransceiver(micTrack() ?? 'audio', { direction: 'sendrecv' }), pc.addTransceiver(camTrack() ?? 'video', { direction: 'sendrecv' })
  return p
}

// Give up on a call that broke, and tell them, so both ends start clean and the lower id calls again.
function hangUp(id: string) {
  const p = peers.get(id)
  if (!p) return
  socket.emit('signal', id, { sid: p.sid, bye: true })
  drop(id)
  retry.set(id, performance.now() + 2_000)
}

function drop(id: string) {
  const p = peers.get(id)
  if (!p) return
  p.pc.close()
  p.audio.srcObject = null
  p.videoStream = undefined
  p.src?.disconnect()
  p.radio?.voice.disconnect()
  p.prox?.voice.disconnect()
  speech.delete(id)
  peers.delete(id)
}

function streamSrc(p: Peer): MediaStreamAudioSourceNode | undefined {
  if (p.src) return p.src
  const stream = p.audio.srcObject
  if (!(stream instanceof MediaStream) || !stream.getAudioTracks().length) return undefined
  p.src = ctx.createMediaStreamSource(stream)
  p.level = new AnalyserNode(ctx, { fftSize: 256 })
  p.src.connect(p.level)
  return p.src
}

// The radio's band: 300-3000 Hz, a little overdriven.
const curve = new Float32Array(Array.from({ length: 257 }, (_, i) => Math.tanh(((i - 128) / 128) * 2.2) / Math.tanh(2.2)))
function radio(p: Peer): Radio | undefined {
  if (p.radio) return p.radio
  const src = streamSrc(p)
  if (!src || !p.level) return undefined
  const level = p.level
  const voice = new GainNode(ctx, { gain: 0 })
  src
    .connect(new BiquadFilterNode(ctx, { type: 'highpass', frequency: 300, Q: 0.7 }))
    .connect(new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 3000, Q: 0.7 }))
    .connect(new GainNode(ctx, { gain: 2.5 }))
    .connect(new WaveShaperNode(ctx, { curve, oversample: '2x' }))
    .connect(voice)
    .connect(radioBus)
  return (p.radio = { level, voice, open: false, quiet: 0, buf: new Float32Array(512) })
}

// Shared room reverb for proximity voice: a short, natural decay so voices sit in the space.
let reverbSend: GainNode | undefined
function proxReverb() {
  if (reverbSend) return reverbSend
  const rate = ctx.sampleRate
  const len = Math.ceil(0.8 * rate)
  const buf = ctx.createBuffer(2, len, rate)
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch)
    let y = 0
    for (let i = 0; i < len; i++) {
      const t = i / rate
      y += (Math.random() * 2 - 1 - y) * 0.45
      d[i] = y * Math.exp(-t * 5.5) * Math.min(1, t / 0.015) * 0.25
    }
  }
  const conv = new ConvolverNode(ctx, { buffer: buf })
  reverbSend = new GainNode(ctx, { gain: 1 })
  reverbSend.connect(conv).connect(ctx.destination)
  return reverbSend
}

// Spatial proximity chain: highpass -> lowpass (occlusion + air absorption) -> HRTF 3D panner -> gain -> dry + reverb.
function prox(p: Peer): Prox | undefined {
  if (p.prox) return p.prox
  const src = streamSrc(p)
  if (!src) return undefined
  const hi = new BiquadFilterNode(ctx, { type: 'highpass', frequency: 20, Q: 0.7 })
  const filter = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 16000, Q: 0.7 })
  const panner = new PannerNode(ctx, { panningModel: 'HRTF', distanceModel: 'linear', rolloffFactor: 0 })
  const voice = new GainNode(ctx, { gain: 0 })
  const wet = new GainNode(ctx, { gain: 0.18 })
  src.connect(hi).connect(filter).connect(panner).connect(voice)
  voice.connect(ctx.destination)
  voice.connect(wet).connect(proxReverb())
  return (p.prox = { panner, hi, filter, voice, wet })
}

// 2D grid step check for walls and closed doors between listener (x0, z0) and speaker (x1, z1).
function occluded(at: (x: number, z: number) => { name?: string } | undefined, x0: number, z0: number, x1: number, z1: number, doorRoom?: string) {
  if (doorRoom) {
    const a0 = at(Math.floor(x0), Math.floor(z0))?.name ?? ''
    const a1 = at(Math.floor(x1), Math.floor(z1))?.name ?? ''
    if (a0 !== a1 && (a0 === doorRoom || a1 === doorRoom)) return true
  }
  const dx = x1 - x0, dz = z1 - z0
  const dist = Math.hypot(dx, dz)
  const steps = Math.floor(dist * 2)
  for (let i = 1; i < steps; i++) {
    const k = i / steps
    if (!at(Math.floor(x0 + dx * k), Math.floor(z0 + dz * k))) return true
  }
  return false
}
// The static under transmissions: one loop for everyone, up while anyone's on air.
let hiss: GainNode | undefined
const staticBed = () => {
  if (hiss) return hiss
  hiss = new GainNode(ctx, { gain: 0 })
  const src = new AudioBufferSourceNode(ctx, { buffer: radioStatic(), loop: true })
  src.connect(new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 1800, Q: 0.6 })).connect(hiss).connect(radioBus)
  src.start()
  return hiss
}
let jammed = false // comms down: static only
let radioStage = 0 // 1: duo noisy, 2: boosted clearer
let lastTx: string | undefined
function rms(a: AnalyserNode) {
  a.getFloatTimeDomainData(levelBuf)
  let sum = 0
  for (let i = 0; i < levelBuf.length; i++) sum += levelBuf[i] * levelBuf[i]
  return Math.sqrt(sum / levelBuf.length)
}

// Twenty times a second: who's talking on the radio & speaking levels for UI/nameplates.
setInterval(() => {
  let live = 0
  if (myId) {
    const raw = micSending && micLevel ? Math.min(1, Math.max(0, (rms(micLevel) - 0.012) / 0.14)) : 0
    speech.set(myId, (speech.get(myId) ?? 0) * 0.5 + raw * 0.5)
  }
  for (const [id, p] of peers) {
    const a = p.level ?? p.radio?.level
    const raw = p.audible && a ? Math.min(1, Math.max(0, (rms(a) - 0.012) / 0.14)) : 0
    speech.set(id, (speech.get(id) ?? 0) * 0.5 + raw * 0.5)
    const r = p.radio
    if (!r) continue
    if (!p.on) {
      if (r.open) r.open = false
      continue
    }
    const loud = rms(r.level) > 0.02
    r.quiet = loud ? 0 : r.quiet + 50
    const open = loud || (r.open && r.quiet < 400)
    if (open !== r.open) (r.open = open), play('click', undefined, jammed ? 0.5 : 0.3)
    if (open) live++
  }
  if (hiss || live) staticBed().gain.setTargetAtTime(live ? (jammed ? 0.35 : radioStage === 1 ? 0.14 : 0.04) : 0, ctx.currentTime, 0.05)
}, 50)

// Signals are handled one at a time per peer, in order: a candidate must not land before its offer.
const queue = (p: Peer, f: () => Promise<unknown>) => (p.chain = p.chain.then(f).catch(e => console.warn('[voice]', e)))

type Signal = { sid?: string; sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit; bye?: boolean; ring?: boolean }
socket.on('signal', (from, data) => {
  if (typeof data !== 'object' || !data) return
  const { sid, sdp, candidate, bye, ring } = data as Signal
  let p = peers.get(from)
  if (ring) {
    // They have no call with us, so whatever we hold is stale (unless we only just rang them): call afresh.
    if (!p || performance.now() - p.born > 3_000) drop(from), retry.delete(from)
    return
  }
  if (typeof sid !== 'string') return
  if (p && p.sid !== sid) {
    if (sdp?.type !== 'offer') return // the tail of a call that's over
    drop(from) // they're calling afresh: ours is stale (it would turn their new offer down)
    p = undefined
  }
  if (bye) return void (p && (drop(from), retry.set(from, performance.now() + 500)))
  if (!p) {
    if (sdp?.type !== 'offer') return
    p = peer(from, sid, false)
  }
  const q = p
  queue(q, async () => {
    if (candidate) {
      try {
        await q.pc.addIceCandidate(candidate)
      } catch (e) {
        if (!q.ignoreOffer) throw e
      }
      return
    }
    if (!sdp) return
    const polite = myId < from
    const offerCollision = sdp.type === 'offer' && (q.makingOffer || q.pc.signalingState !== 'stable')
    q.ignoreOffer = !polite && offerCollision
    if (q.ignoreOffer) return
    try {
      await q.pc.setRemoteDescription(sdp)
      if (sdp.type !== 'offer') return
      // Their offer opened our channels: send down them whatever we have.
      for (const t of q.pc.getTransceivers())
        if (t.direction === 'recvonly') (t.direction = 'sendrecv'), await t.sender.replaceTrack(t.receiver.track.kind === 'audio' ? micTrack() : camTrack())
      await q.pc.setLocalDescription()
      socket.emit('signal', from, { sid, sdp: q.pc.localDescription!.toJSON() })
    } catch (e) {
      console.warn('[voice]', who(from), e)
      if (peers.get(from) === q) hangUp(from)
    }
  })
})

// For testers: type voice() in the browser console to see each call, its route (host/srflx: direct, relay: through
// TURN) and whether sound is arriving. Wanted calls with no row are ones not set up yet.
Object.assign(window, {
  voice: async () => {
    const kind = (stats: RTCStatsReport, id?: string) => (id && stats.get(id)?.candidateType) || '?'
    const rows: Record<string, unknown>[] = []
    for (const [id, p] of peers) {
      const stats = await p.pc.getStats()
      let pair: RTCIceCandidatePairStats | undefined
      let heard = 0
      stats.forEach(s => {
        if (s.type === 'transport' && s.selectedCandidatePairId) pair = stats.get(s.selectedCandidatePairId)
        if (s.type === 'candidate-pair' && !pair && (s.selected || (s.nominated && s.state === 'succeeded'))) pair = s
        if (s.type === 'inbound-rtp' && s.kind === 'audio') heard = s.bytesReceived ?? 0
      })
      rows.push({
        name: who(id),
        call: p.pc.connectionState,
        ice: p.pc.iceConnectionState,
        route: pair ? `${kind(stats, pair.localCandidateId)} → ${kind(stats, pair.remoteCandidateId)}` : '-',
        'audio in kB': Math.round(heard / 1000),
        volume: +p.audio.volume.toFixed(2),
        'their mic': !!room?.players.find(o => o.id === id)?.voice,
      })
    }
    console.table(rows)
    const missing = [...want].filter(id => !peers.has(id)).map(who)
    if (missing.length) console.info('[voice] no call yet with', missing.join(', '))
    console.info('[voice] my mic', globalVoice ? 'on' : 'off', '· speaker', speakerOn ? 'on' : 'off', '· TURN', relay.length ? 'set' : 'none')
  },
})

// Every frame: be on a call with everyone in the room (the lower id calls, so two never call each other), mend broken
// calls, and set each voice's volume. suit: you're in a space suit (so on the radio).
export function updateVoice(r: RoomState | undefined, x: number, z: number, suit = false) {
  room = r
  if (r) myId = r.you
  if (r && r.phase !== 'meeting' && camStream) stopCam()
  const me = r?.players.find(p => p.id === r.you)
  const rad = r?.phase === 'playing' ? r.radio : undefined
  const onJungleRadio = !!rad?.tuned && !me?.dead && !rad.deaf
  want.clear()
  if (r) for (const p of r.players) if (p.id !== r.you && !p.bot) want.add(p.id)
  for (const id of peers.keys()) if (!want.has(id)) drop(id)
  const now = performance.now()
  for (const id of want)
    if (!peers.has(id) && r!.you < id && now >= (retry.get(id) ?? 0)) peer(id, Math.random().toString(36).slice(2, 10), true)
  if (!r) return void (retry.clear(), lonely.clear())
  if (now > housekeep) {
    housekeep = now + 1_000
    for (const [id, p] of peers) {
      if (p.deadline && now > p.deadline) hangUp(id) // never connected, or dropped and didn't come back
      else if (p.audio.paused && p.audio.srcObject) void p.audio.play().catch(() => {}) // autoplay was blocked
    }
    // The lower id should have called us: if it hasn't for a while, ring it (its side of the call is stale or lost).
    for (const id of want) {
      if (id > r.you || peers.has(id)) lonely.delete(id)
      else if (!lonely.has(id)) lonely.set(id, now)
      else if (now - lonely.get(id)! > 5_000) socket.emit('signal', id, { ring: true }), lonely.set(id, now)
    }
  }
  const { at } = grid(MAPS[r.map])
  const vacuum = (x: number, z: number) => at(Math.floor(x), Math.floor(z))?.zone === 'vacuum'
  const out = vacuum(x, z)
  const others = new Map(seen().map(p => [p.id, p]))
  jammed = r.sabotage?.kind === 'comms'
  radioStage = rad?.stage ?? 0
  if (rad?.tx !== lastTx) {
    if (rad?.tuned && !rad.deaf && (rad.tx || lastTx)) play('click', undefined, 0.35)
    lastTx = rad?.tx
  }
  micSending = globalVoice || (onJungleRadio && rad!.tx === r.you)
  if (mic) for (const t of mic.getTracks()) t.enabled = micSending
  if (!r || r.phase !== 'playing') {
    ghostsNear.clear()
    hauntWarnAt = 0
    ghostWarnAt = 0
  } else if (!r.settings.ghostWhispers) {
    ghostsNear.clear()
  }
  const range = r.settings.voiceRange ?? DEFAULT_RANGE
  const t = ctx.currentTime
  const whispersOn = r.phase === 'playing' && !!r.settings.ghostWhispers
  if (whispersOn && !me?.dead && me?.saboteur && ghostsNear.size > 0 && now > hauntWarnAt) {
    hauntWarnAt = now + HAUNT_COOLDOWN
    splash('A COLD PRESENCE', 'Ghosts are whispering in your ear. Answer at your own risk — the living only hear you talking to yourself.', 'sab', 4500)
  }
  if (whispersOn && !!me?.dead && now > ghostWarnAt) {
    for (const o of others.values()) {
      if (o.ghost) continue
      const pl = r.players.find(q => q.id === o.id)
      if (pl?.saboteur && Math.hypot(o.x - x, o.z - z) < GHOST_RANGE) {
        ghostWarnAt = now + HAUNT_COOLDOWN
        splash('IN THEIR EAR', 'The killer can hear you now. Bait them into replying — nearby crew only hear them talking to thin air.', '', 4500)
        break
      }
    }
  }
  for (const [id, p] of peers) {
    const them = r.players.find(o => o.id === id)
    const o = others.get(id)
    // On the radio: in play, suited on the Moon (when speaker is on), or tuned into Jungle's one-way radio.
    p.on = speakerOn && r.phase === 'playing' && !me?.dead && !o?.ghost && ((suit && !!o?.suit && !!them?.voice) || (onJungleRadio && rad!.tx === id))
    const d = o ? Math.hypot(o.x - x, o.z - z) : Infinity
    const ghostChat = speakerOn && r.phase === 'playing' && !!me?.dead && !!them?.dead && !!them?.voice
    const gPos = !ghostChat && speakerOn && whispersOn && !me?.dead && !!me?.saboteur && !!them?.dead && !!them?.voice ? ghostsNear.get(id) : undefined
    const near = !ghostChat && !gPos && speakerOn && r.phase === 'playing' && !p.on && !!them?.voice && o && d < range && !out && !vacuum(o.x, o.z)
    p.audible =
      !!them?.voice &&
      (r.phase === 'lobby' || r.phase === 'over'
        ? true
        : r.phase === 'meeting'
          ? !!me?.dead || !them?.dead
          : p.on || ghostChat || !!gPos || !!near)
    p.audio.volume =
      !speakerOn ? 0
      : r.phase === 'lobby' || r.phase === 'over' ? (them?.voice ? 1 : 0)
      : r.phase === 'meeting' ? (them?.voice && (me?.dead || !them?.dead) ? 1 : 0)
      : ghostChat ? 1
      : 0 // in play: proximity, whispers & radio run through Web Audio (p.audio stays silent at 0)
    const set = p.on ? radio(p) : p.radio
    set?.voice.gain.setTargetAtTime(p.on && !jammed ? 1 : 0, t, 0.05)
    const pr = gPos || near ? prox(p) : p.prox
    if (pr) {
      if (gPos) {
        const gd = Math.hypot(gPos.x - x, gPos.z - z)
        if (gd < GHOST_RANGE) {
          const far = gd / GHOST_RANGE
          const occ = occluded(at, x, z, gPos.x, gPos.z, r.doors?.room)
          const gain = (1 - far) ** 1.6 * 0.65 * (occ ? 0.45 : 1)
          pr.panner.positionX.setTargetAtTime(gPos.x, t, 0.03)
          pr.panner.positionY.setTargetAtTime(1.5, t, 0.03)
          pr.panner.positionZ.setTargetAtTime(gPos.z, t, 0.03)
          pr.hi.frequency.setTargetAtTime(550, t, 0.05)
          pr.filter.frequency.setTargetAtTime(occ ? 650 : 2400 - far * 1000, t, 0.05)
          pr.wet.gain.setTargetAtTime(0.48, t, 0.05)
          pr.voice.gain.setTargetAtTime(gain, t, 0.05)
        } else {
          pr.voice.gain.setTargetAtTime(0, t, 0.05)
        }
      } else if (near && o) {
        const far = d / range
        const occ = occluded(at, x, z, o.x, o.z, r.doors?.room)
        const gain = (1 - far) ** 1.6 * (occ ? 0.38 : 1)
        const cutoff = occ ? 550 : 16000 - far * 11000
        pr.panner.positionX.setTargetAtTime(o.x, t, 0.03)
        pr.panner.positionY.setTargetAtTime(1.5, t, 0.03)
        pr.panner.positionZ.setTargetAtTime(o.z, t, 0.03)
        pr.hi.frequency.setTargetAtTime(20, t, 0.05)
        pr.filter.frequency.setTargetAtTime(cutoff, t, 0.05)
        pr.wet.gain.setTargetAtTime(0.18, t, 0.05)
        pr.voice.gain.setTargetAtTime(gain, t, 0.05)
      } else {
        pr.voice.gain.setTargetAtTime(0, t, 0.05)
      }
    }
  }
}
