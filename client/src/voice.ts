import type { RoomState } from '../../shared/types'
import { seen, socket } from './net'

// Proximity voice + optional VHS meeting webcam over a WebRTC mesh (fine for 10 players); the server only relays the handshake.
// Who you hear: everyone in the lobby; in play, only people you can see, fading out with distance
// (so the living never hear ghosts or a saboteur in a vent); in meetings the living hear the living, ghosts hear everyone.
const ICE = [{ urls: 'stun:stun.l.google.com:19302' }]
const RANGE = 9 // m
type Peer = {
  pc: RTCPeerConnection
  audio: HTMLAudioElement
  videoStream?: MediaStream
  videoSender?: RTCRtpSender
  chain: Promise<unknown>
}
const peers = new Map<string, Peer>()
let mic: MediaStream | undefined
let camStream: MediaStream | undefined

export const voiceOn = () => !!mic
export const camOn = () => !!camStream
export const getLocalVideo = () => camStream
export const getRemoteVideo = (id: string) => peers.get(id)?.videoStream

export async function toggleVoice() {
  if (mic) {
    for (const t of mic.getTracks()) t.stop()
    mic = undefined
    if (!camStream) for (const id of peers.keys()) drop(id)
  } else {
    mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
    for (const [id, p] of peers) {
      for (const t of mic.getTracks()) p.pc.addTrack(t, mic)
      renegotiate(id, p)
    }
  }
  socket.emit('voice', !!mic)
}

export async function toggleCam() {
  if (camStream) {
    stopCamStream()
  } else {
    camStream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 15, max: 15 } },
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
    await p.pc.setLocalDescription()
    socket.emit('signal', id, { sdp: p.pc.localDescription!.toJSON() })
  })
}

function peer(id: string): Peer {
  let p = peers.get(id)
  if (p) return p
  const pc = new RTCPeerConnection({ iceServers: ICE })
  const audio = new Audio() // a media element (not Web Audio), so the browser's echo cancellation works on speakers
  audio.autoplay = true
  p = { pc, audio, chain: Promise.resolve() }
  pc.ontrack = e => {
    const stream = e.streams[0] ?? new MediaStream([e.track])
    if (e.track.kind === 'audio') p!.audio.srcObject = stream
    else if (e.track.kind === 'video') p!.videoStream = stream
  }
  pc.onicecandidate = e => e.candidate && socket.emit('signal', id, { candidate: e.candidate.toJSON() })
  pc.onconnectionstatechange = () => pc.connectionState === 'failed' && drop(id) // the lower id calls again on the next update
  if (mic) for (const t of mic.getTracks()) pc.addTrack(t, mic)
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
  peers.delete(id)
}

// Signals are handled one at a time per peer, in order: a candidate must not land before its offer.
const queue = (p: Peer, f: () => Promise<unknown>) => (p.chain = p.chain.then(f).catch(() => {}))

socket.on('signal', (from, data) => {
  if (typeof data !== 'object' || !data) return
  const { sdp, candidate } = data as { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit }
  const p = peer(from)
  queue(p, async () => {
    if (candidate) return p.pc.addIceCandidate(candidate)
    if (!sdp) return
    await p.pc.setRemoteDescription(sdp)
    if (sdp.type !== 'offer') return
    await p.pc.setLocalDescription()
    socket.emit('signal', from, { sdp: p.pc.localDescription!.toJSON() })
  })
})

// A few times a second: call whoever turned voice or meeting cam on (the lower id calls, so two never call each other),
// hang up on whoever turned it off, and set each voice's volume.
export function updateVoice(r: RoomState | undefined, x: number, z: number) {
  if (r && r.phase !== 'meeting' && camStream) stopCam()
  const me = r?.players.find(p => p.id === r.you)
  const inMeeting = r?.phase === 'meeting'
  const myCam = inMeeting && !!camStream
  const myVoice = !!mic
  const want = new Set<string>()
  if (r) {
    for (const p of r.players) {
      if (p.id === r.you) continue
      const theirCam = inMeeting && !!p.cam
      const bothVoice = myVoice && !!p.voice
      if (bothVoice || myCam || theirCam) want.add(p.id)
    }
  }
  for (const id of peers.keys()) if (!want.has(id)) drop(id)
  for (const id of want)
    if (!peers.has(id) && r!.you < id) {
      const p = peer(id)
      queue(p, async () => {
        await p.pc.setLocalDescription()
        socket.emit('signal', id, { sdp: p.pc.localDescription!.toJSON() })
      })
    }
  if (!r) return
  const near = new Map(seen().map(p => [p.id, Math.hypot(p.x - x, p.z - z)]))
  for (const [id, p] of peers) {
    const them = r.players.find(o => o.id === id)
    p.audio.volume =
      !mic ? 0
      : r.phase === 'lobby' || r.phase === 'over' ? 1
      : r.phase === 'meeting' ? (me?.dead || !them?.dead ? 1 : 0)
      : Math.max(0, 1 - (near.get(id) ?? Infinity) / RANGE)
  }
}
