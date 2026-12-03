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
// Without TURN, two players behind strict NATs (mobile data, hotspots, CGNAT, IPv6-only next to IPv4-only) can never
// connect: some pairs hear each other and others don't. VITE_TURN_URL takes a comma-separated list, so give it UDP and
// TCP/TLS on 443 (the only way out of networks that block UDP).
// ponytail: muting is done by the listener, so a hacked client could hear everyone.
const ICE: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  ...(import.meta.env.VITE_TURN_URL
    ? [{
        urls: (import.meta.env.VITE_TURN_URL as string).split(',').map(u => u.trim()),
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
  radio?: Radio
  on: boolean // on the suit radio
}
const peers = new Map<string, Peer>()
const want = new Set<string>()
const retry = new Map<string, number>() // the lower id calls them again no sooner than this
const lonely = new Map<string, number>() // since when the lower id hasn't called us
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
      m => ((mic = m), send('audio', micTrack()), m),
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
  const pc = new RTCPeerConnection({ iceServers: ICE })
  const audio = new Audio() // a media element (not Web Audio), so the browser's echo cancellation works on speakers
  audio.autoplay = true
  if (outId) (audio as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }).setSinkId?.(outId).catch(() => {})
  const now = performance.now()
  const p: Peer = { pc, sid, audio, chain: Promise.resolve(), makingOffer: false, ignoreOffer: false, born: now, deadline: now + 15_000, on: false }
  pc.ontrack = e => {
    const stream = e.streams[0] ?? new MediaStream([e.track])
    if (e.track.kind === 'audio') {
      p.audio.srcObject = stream
      void p.audio.play().catch(() => {})
      p.radio?.voice.disconnect() // a new stream: plug the radio into it afresh
      p.radio = undefined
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
    console.info('[voice] my mic', globalVoice ? 'on' : 'off', '· speaker', speakerOn ? 'on' : 'off', '· TURN', ICE.length > 1 ? 'set' : 'none')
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
      else if (p.audio.paused && p.audio.srcObject && p.audio.volume > 0) void p.audio.play().catch(() => {}) // autoplay was blocked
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
