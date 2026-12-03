import { MAPS, grid } from '../../shared/maps'
import type { RoomState } from '../../shared/types'
import { seen, socket } from './net'
import { audioCtx as ctx, play, radioBus, radioStatic } from './sound'

// Proximity voice + optional VHS meeting webcam over a WebRTC mesh (fine for 10 players); the server only relays the handshake.
// Who you hear: everyone in the lobby; in play, only people you can see, fading out with distance
// (so the living never hear ghosts or a saboteur in a vent); in meetings the living hear the living, ghosts hear everyone.
// On the Moon sound doesn't carry in vacuum: outside, nobody hears you near them. Anyone in a space suit is on the suit
// radio instead, wherever they are: a narrow, crackly band, a squelch click as each transmission opens and closes,
// static under it; the comms sabotage leaves only the static.
// ponytail: STUN only, no TURN server, so a strict NAT (some phone hotspots, offices) can't connect; add TURN if someone can't hear.
// ponytail: muting is done by the listener, so a hacked client could hear everyone.
const ICE: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  ...(import.meta.env.VITE_TURN_URL
    ? [{
        urls: import.meta.env.VITE_TURN_URL as string,
        ...(import.meta.env.VITE_TURN_USER && { username: import.meta.env.VITE_TURN_USER as string }),
        ...(import.meta.env.VITE_TURN_PASS && { credential: import.meta.env.VITE_TURN_PASS as string }),
      }]
    : []),
]
const RANGE = 9 // m
// The radio: the voice through Web Audio (the <audio> element stays on, at volume 0: Chrome only feeds a remote
// WebRTC stream to Web Audio while a media element plays it), band-limited and clipped, with a level gate to hear
// when they start and stop talking. Made the first time it's needed.
type Radio = { level: AnalyserNode; voice: GainNode; open: boolean; quiet: number; buf: Float32Array<ArrayBuffer> }
type Peer = {
  pc: RTCPeerConnection
  audio: HTMLAudioElement
  videoStream?: MediaStream
  videoSender?: RTCRtpSender
  chain: Promise<unknown>
  makingOffer: boolean
  ignoreOffer: boolean
  radio?: Radio
  on: boolean // on the suit radio
}
const peers = new Map<string, Peer>()
let myId = ''
let mic: MediaStream | undefined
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
      const track = fresh.getAudioTracks()[0]
      for (const t of mic.getTracks()) t.stop()
      mic = fresh
      if (track) for (const [id, p] of peers) {
        const sender = p.pc.getSenders().find(s => s.track?.kind === 'audio')
        if (sender) await sender.replaceTrack(track)
        else (p.pc.addTrack(track, mic), renegotiate(id, p))
      }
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

async function acquireMic() {
  if (mic) return mic
  mic = await navigator.mediaDevices.getUserMedia({ audio: { ...(micId && { deviceId: { exact: micId } }), echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
  const track = mic.getAudioTracks()[0]
  if (track) {
    for (const [id, p] of peers) {
      const tr = p.pc.getTransceivers().find(t => t.receiver.track?.kind === 'audio')
      if (tr) {
        tr.direction = 'sendrecv'
        await tr.sender.replaceTrack(track)
      } else {
        p.pc.addTrack(track, mic)
      }
      renegotiate(id, p)
    }
  }
  return mic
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
    const track = camStream.getVideoTracks()[0]
    for (const [id, p] of peers) {
      if (p.videoSender) await p.videoSender.replaceTrack(track)
      else {
        p.videoSender = p.pc.addTrack(track, camStream)
        renegotiate(id, p)
      }
    }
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
  for (const p of peers.values()) {
    if (p.videoSender) p.videoSender.replaceTrack(null).catch(() => {})
  }
}

function renegotiate(id: string, p: Peer) {
  queue(p, async () => {
    if (p.pc.signalingState !== 'stable') return
    p.makingOffer = true
    try {
      await p.pc.setLocalDescription()
      socket.emit('signal', id, { sdp: p.pc.localDescription!.toJSON() })
    } finally {
      p.makingOffer = false
    }
  })
}

function peer(id: string): Peer {
  let p = peers.get(id)
  if (p) return p
  const pc = new RTCPeerConnection({ iceServers: ICE })
  const audio = new Audio() // a media element (not Web Audio), so the browser's echo cancellation works on speakers
  audio.autoplay = true
  if (outId) (audio as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }).setSinkId?.(outId).catch(() => {})
  p = { pc, audio, chain: Promise.resolve(), makingOffer: false, ignoreOffer: false, on: false }
  pc.ontrack = e => {
    const stream = e.streams[0] ?? new MediaStream([e.track])
    if (e.track.kind === 'audio') {
      p!.audio.srcObject = stream
      void p!.audio.play().catch(() => {})
      p!.radio?.voice.disconnect() // a new stream: plug the radio into it afresh
      p!.radio = undefined
    } else if (e.track.kind === 'video') p!.videoStream = stream
  }
  pc.onicecandidate = e => e.candidate && socket.emit('signal', id, { candidate: e.candidate.toJSON() })
  pc.oniceconnectionstatechange = () => pc.iceConnectionState === 'failed' && pc.restartIce?.()
  pc.onconnectionstatechange = () => pc.connectionState === 'failed' && drop(id) // the lower id calls again on the next update
  if (mic) for (const t of mic.getTracks()) pc.addTrack(t, mic)
  else pc.addTransceiver('audio', { direction: 'recvonly' })
  if (camStream) {
    const vt = camStream.getVideoTracks()[0]
    if (vt) p.videoSender = pc.addTrack(vt, camStream)
  }
  peers.set(id, p)
  return p
}

function drop(id: string) {
  const p = peers.get(id)
  if (!p) return
  p.pc.close()
  p.audio.srcObject = null
  p.videoStream = undefined
  p.radio?.voice.disconnect()
  peers.delete(id)
}

// The radio's band: 300-3000 Hz, a little overdriven.
const curve = new Float32Array(Array.from({ length: 257 }, (_, i) => Math.tanh(((i - 128) / 128) * 2.2) / Math.tanh(2.2)))
function radio(p: Peer): Radio | undefined {
  const stream = p.audio.srcObject
  if (p.radio || !(stream instanceof MediaStream) || !stream.getAudioTracks().length) return p.radio
  const src = ctx.createMediaStreamSource(stream)
  const level = new AnalyserNode(ctx, { fftSize: 512 })
  const voice = new GainNode(ctx, { gain: 0 })
  src.connect(level)
  src
    .connect(new BiquadFilterNode(ctx, { type: 'highpass', frequency: 300, Q: 0.7 }))
    .connect(new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 3000, Q: 0.7 }))
    .connect(new GainNode(ctx, { gain: 2.5 }))
    .connect(new WaveShaperNode(ctx, { curve, oversample: '2x' }))
    .connect(voice)
    .connect(radioBus)
  return (p.radio = { level, voice, open: false, quiet: 0, buf: new Float32Array(512) })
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
// Twenty times a second: who's talking on the radio (a level gate, held open through the gaps between words).
setInterval(() => {
  let live = 0
  for (const p of peers.values()) {
    const r = p.radio
    if (!r) continue
    if (!p.on) {
      if (r.open) r.open = false
      continue
    }
    r.level.getFloatTimeDomainData(r.buf)
    let sum = 0
    for (const v of r.buf) sum += v * v
    const loud = Math.sqrt(sum / r.buf.length) > 0.02
    r.quiet = loud ? 0 : r.quiet + 50
    const open = loud || (r.open && r.quiet < 400)
    if (open !== r.open) (r.open = open), play('click', undefined, jammed ? 0.5 : 0.3)
    if (open) live++
  }
  if (hiss || live) staticBed().gain.setTargetAtTime(live ? (jammed ? 0.35 : radioStage === 1 ? 0.14 : 0.04) : 0, ctx.currentTime, 0.05)
}, 50)

// Signals are handled one at a time per peer, in order: a candidate must not land before its offer.
const queue = (p: Peer, f: () => Promise<unknown>) => (p.chain = p.chain.then(f).catch(() => {}))

socket.on('signal', (from, data) => {
  if (typeof data !== 'object' || !data) return
  const { sdp, candidate } = data as { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit }
  const p = peer(from)
  queue(p, async () => {
    if (candidate) {
      if (!p.ignoreOffer) await p.pc.addIceCandidate(candidate)
      return
    }
    if (!sdp) return
    const polite = myId < from
    const offerCollision = sdp.type === 'offer' && (p.makingOffer || p.pc.signalingState !== 'stable')
    p.ignoreOffer = !polite && offerCollision
    if (p.ignoreOffer) return
    await p.pc.setRemoteDescription(sdp)
    if (sdp.type !== 'offer') return
    await p.pc.setLocalDescription()
    socket.emit('signal', from, { sdp: p.pc.localDescription!.toJSON() })
  })
})

// A few times a second: call whoever turned voice or meeting cam on (the lower id calls, so two never call each other),
// hang up on whoever turned it off, and set each voice's volume. suit: you're in a space suit (so on the radio).
export function updateVoice(r: RoomState | undefined, x: number, z: number, suit = false) {
  if (r) myId = r.you
  if (r && r.phase !== 'meeting' && camStream) stopCam()
  const me = r?.players.find(p => p.id === r.you)
  const inMeeting = r?.phase === 'meeting'
  const myCam = inMeeting && !!camStream
  const myVoice = globalVoice
  const rad = r?.phase === 'playing' ? r.radio : undefined
  const onJungleRadio = !!rad?.tuned && !me?.dead && !rad.deaf
  const want = new Set<string>()
  if (r) {
    for (const p of r.players) {
      if (p.id === r.you) continue
      const theirCam = inMeeting && !!p.cam
      const needAudio = myVoice || (speakerOn && !!p.voice)
      if (needAudio || myCam || theirCam || (onJungleRadio && !p.dead)) want.add(p.id)
    }
  }
  for (const id of peers.keys()) if (!want.has(id)) drop(id)
  for (const id of want)
    if (!peers.has(id) && r!.you < id) {
      const p = peer(id)
      renegotiate(id, p)
    }
  if (!r) return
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
  if (mic) {
    const sendAudio = globalVoice || (onJungleRadio && rad!.tx === r.you)
    for (const t of mic.getTracks()) t.enabled = sendAudio
  }
  for (const [id, p] of peers) {
    const them = r.players.find(o => o.id === id)
    const o = others.get(id)
    // On the radio: in play, suited on the Moon (when speaker is on), or tuned into Jungle's one-way radio.
    p.on = speakerOn && r.phase === 'playing' && !me?.dead && !o?.ghost && ((suit && !!o?.suit && !!them?.voice) || (onJungleRadio && rad!.tx === id))
    const near = speakerOn && !!them?.voice && o && !out && !vacuum(o.x, o.z) ? Math.max(0, 1 - Math.hypot(o.x - x, o.z - z) / RANGE) : 0 // no air, no sound
    p.audio.volume =
      !speakerOn ? 0
      : r.phase === 'lobby' || r.phase === 'over' ? (them?.voice ? 1 : 0)
      : r.phase === 'meeting' ? (them?.voice && (me?.dead || !them?.dead) ? 1 : 0)
      : p.on ? 0 // the radio carries it (both at once would echo)
      : near
    const set = p.on ? radio(p) : p.radio
    set?.voice.gain.setTargetAtTime(p.on && !jammed ? 1 : 0, ctx.currentTime, 0.05)
  }
}
