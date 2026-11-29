import type { RoomState } from '../../shared/types'
import { seen, socket } from './net'

// Proximity voice over a WebRTC mesh (fine for 10 players); the server only relays the handshake.
// Who you hear: everyone in the lobby; in play, only people you can see, fading out with distance
// (so the living never hear ghosts or a saboteur in a vent); in meetings the living hear the living, ghosts hear everyone.
// ponytail: STUN only, no TURN server, so a strict NAT (some phone hotspots, offices) can't connect; add TURN if someone can't hear.
// ponytail: muting is done by the listener, so a hacked client could hear everyone.
const ICE = [{ urls: 'stun:stun.l.google.com:19302' }]
const RANGE = 9 // m
type Peer = { pc: RTCPeerConnection; audio: HTMLAudioElement; chain: Promise<unknown> }
const peers = new Map<string, Peer>()
let mic: MediaStream | undefined

export const voiceOn = () => !!mic

export async function toggleVoice() {
  if (mic) {
    for (const t of mic.getTracks()) t.stop()
    mic = undefined
    for (const id of peers.keys()) drop(id)
  } else mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
  socket.emit('voice', !!mic)
}

function peer(id: string): Peer {
  let p = peers.get(id)
  if (p) return p
  const pc = new RTCPeerConnection({ iceServers: ICE })
  const audio = new Audio() // a media element (not Web Audio), so the browser's echo cancellation works on speakers
  audio.autoplay = true
  pc.ontrack = e => (audio.srcObject = e.streams[0])
  pc.onicecandidate = e => e.candidate && socket.emit('signal', id, { candidate: e.candidate.toJSON() })
  pc.onconnectionstatechange = () => pc.connectionState === 'failed' && drop(id) // the lower id calls again on the next update
  for (const t of mic!.getTracks()) pc.addTrack(t, mic!)
  peers.set(id, (p = { pc, audio, chain: Promise.resolve() }))
  return p
}

function drop(id: string) {
  const p = peers.get(id)
  if (!p) return
  p.pc.close()
  p.audio.srcObject = null
  peers.delete(id)
}

// Signals are handled one at a time per peer, in order: a candidate must not land before its offer.
const queue = (p: Peer, f: () => Promise<unknown>) => (p.chain = p.chain.then(f).catch(() => {}))

socket.on('signal', (from, data) => {
  if (!mic || typeof data !== 'object' || !data) return
  const { sdp, candidate } = data as { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit }
  if (sdp?.type === 'offer') drop(from) // a fresh call: start clean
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

// A few times a second: call whoever turned voice on (the lower id calls, so two never call each other), hang up on
// whoever turned it off, and set each voice's volume.
export function updateVoice(r: RoomState | undefined, x: number, z: number) {
  const want = new Set(mic && r ? r.players.filter(p => p.voice && p.id !== r.you).map(p => p.id) : [])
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
  const me = r.players.find(p => p.id === r.you)
  const near = new Map(seen().map(p => [p.id, Math.hypot(p.x - x, p.z - z)]))
  for (const [id, p] of peers) {
    const them = r.players.find(o => o.id === id)
    p.audio.volume =
      r.phase === 'lobby' || r.phase === 'over' ? 1
      : r.phase === 'meeting' ? (me?.dead || !them?.dead ? 1 : 0)
      : Math.max(0, 1 - (near.get(id) ?? Infinity) / RANGE)
  }
}
