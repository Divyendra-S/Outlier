import { COLORS, type ClueClip, type RoomState } from '../../../shared/types'
import { socket } from '../net'
import { drawVhsFrame } from '../vhs'
import { camOn, getLocalVideo, getRemoteVideo, micBadge, toggleCam, updateMicBadges, voiceOn } from '../voice'
import { splash } from './hud'
import { flipVoice, hex, keyHint } from './lobby'

// Meeting panel: who called it, the stage timer, vote cards, VHS webcam feeds, clue tape launcher, chat.
const $ = (id: string) => document.getElementById(id)!
const box = $('meeting')
const log = $('m-log')
const skip = $('m-skip') as HTMLButtonElement
const input = $('m-input') as HTMLInputElement
const micBtn = $('m-mic') as HTMLButtonElement
const camBtn = $('m-cam') as HTMLButtonElement
const cluesBtn = $('m-clues') as HTMLButtonElement
export const EJECT_MS = 5000 // the end of the result stage is the ejection screen
let room: RoomState | undefined
let endAt = 0 // this stage's end, on the local clock
let openCluesCb: ((clips: ClueClip[]) => void) | undefined

const videoEls = new Map<string, HTMLVideoElement>()
const feedCanvases = new Map<string, HTMLCanvasElement>()

export function setCluesOpener(cb: (clips: ClueClip[]) => void) {
  openCluesCb = cb
}
// Out of the room mid-meeting (main.ts): no word comes to end it
export function closeMeeting() {
  box.hidden = true
  room = undefined
  feedCanvases.clear()
}

const touching = () => document.body.classList.contains('touch') // touch.ts
const player = (id?: string) => room?.players.find(p => p.id === id)
const name = (id?: string) => player(id)?.name ?? 'Someone'
const ejecting = () => room?.meeting?.stage === 'result' && endAt - performance.now() < EJECT_MS
// The ejection screen, while it's up and someone was voted out: who, and ms into it (main.ts films the launch).
export function ejection() {
  const m = room?.meeting
  if (!m?.ejected || !ejecting()) return
  const p = player(m.ejected)
  return { name: p?.name ?? 'Someone', color: p?.color ?? 8, ms: EJECT_MS - (endAt - performance.now()) }
}
const dots = (ids: string[]) =>
  ids.map(id => Object.assign(document.createElement('i'), { title: name(id), style: `background:${hex(COLORS[player(id)?.color ?? 8])}` }))

camBtn.onclick = async () => {
  camBtn.disabled = true
  try {
    await toggleCam()
  } catch {
    camBtn.textContent = 'VHS Cam: Blocked'
  } finally {
    camBtn.disabled = false
    syncMicBtn()
  syncCamBtn()
  }
}

cluesBtn.onclick = () => {
  if (room?.clues?.length) openCluesCb?.(room.clues)
}

micBtn.onclick = () => void flipVoice()

function syncMicBtn() {
  const on = voiceOn()
  micBtn.replaceChildren(on ? 'Mic: On' : 'Mic: Off', keyHint(' (T)'))
  micBtn.classList.toggle('on', on)
}

function syncCamBtn() {
  const on = camOn()
  camBtn.textContent = on ? 'VHS Cam: On' : 'VHS Cam: Off'
  camBtn.classList.toggle('on', on)
}

function videoFor(id: string, stream: MediaStream): HTMLVideoElement {
  let v = videoEls.get(id)
  if (!v) {
    v = document.createElement('video')
    v.muted = true
    v.playsInline = true
    v.autoplay = true
    videoEls.set(id, v)
  }
  if (v.srcObject !== stream) {
    v.srcObject = stream
    v.play().catch(() => {})
  }
  return v
}

$('m-form').onsubmit = e => {
  e.preventDefault()
  socket.emit('chat', input.value)
  input.value = ''
}
skip.onclick = () => socket.emit('vote', null)

socket.on('chat', (from, text, ghost) => {
  if (room?.phase !== 'meeting') return
  const who = Object.assign(document.createElement('b'), { textContent: `${name(from)}${ghost ? ' (ghost)' : ''}: ` })
  who.style.color = hex(COLORS[player(from)?.color ?? 8])
  const line = Object.assign(document.createElement('p'), { className: ghost ? 'ghost' : '' })
  line.append(who, text) // text node: chat is never parsed as HTML
  log.append(line)
  log.scrollTop = log.scrollHeight
})

setInterval(() => {
  const m = room?.meeting
  if (!m) return
  const s = Math.max(0, Math.ceil((endAt - performance.now()) / 1000))
  $('m-timer').textContent = m.stage === 'discuss' ? `Discuss. Voting opens in ${s}s` : m.stage === 'vote' ? `Vote! ${s}s left${player(room?.you)?.dead ? ' (ghosts can\'t vote)' : ''}` : 'Votes are in'
  if (!ejecting() || box.hidden) return
  box.hidden = true
  const out = m.ejected && name(m.ejected)
  splash(out ? `${out} was ejected` : 'No one was ejected', !out ? 'Tie or skipped.' : m.jester ? `${out} was the Jester. That's what they wanted.` : m.saboteur === undefined ? 'Their role stays secret.' : `${out} was ${m.saboteur ? '' : 'not '}a saboteur.`, m.saboteur ? 'sab' : '', EJECT_MS)
}, 250)

// Render live WebRTC webcams through the VHS filter at ~15 fps while the meeting panel is visible
setInterval(() => {
  if (box.hidden || !room?.meeting) return
  for (const [id, canvas] of feedCanvases) {
    const stream = id === room.you ? getLocalVideo() : getRemoteVideo(id)
    const ctx = canvas.getContext('2d')
    if (!ctx) continue
    if (!stream) {
      drawVhsFrame(ctx, null, { glitch: 0.75, stamp: 'NO SIGNAL' })
      continue
    }
    const v = videoFor(id, stream)
    if (v.readyState >= 2) drawVhsFrame(ctx, v, { glitch: 0, stamp: id === room.you ? 'LIVE · YOU' : 'LIVE' })
    else drawVhsFrame(ctx, null, { glitch: 0.5, stamp: 'SYNC...' })
  }
}, 66)

export function renderMeeting(r: RoomState) {
  const m = r.meeting
  if (m && !room?.meeting) log.replaceChildren(), touching() || setTimeout(() => input.focus()) // a new meeting (by touch, no keyboard over it unasked)
  room = r
  endAt = performance.now() + (m?.endIn ?? 0)
  box.hidden = !m || ejecting()
  if (!m) {
    feedCanvases.clear()
    return
  }
  syncMicBtn()
  syncCamBtn()
  cluesBtn.hidden = !r.clues?.length
  cluesBtn.textContent = `CCTV Clues (${r.clues?.length ?? 0})`

  const me = player(r.you)
  const canVote = m.stage === 'vote' && !me?.dead && !m.voted.includes(r.you)
  const votersFor = (t: string) => Object.keys(m.votes ?? {}).filter(v => m.votes![v] === t)
  $('m-title').textContent = m.body ? `${name(m.caller)} found ${name(m.body)}'s body` : `${name(m.caller)} called an emergency meeting`

  const nextIds = new Set<string>()
  $('m-cards').replaceChildren(
    ...r.players.map(p => {
      const b = Object.assign(document.createElement('button'), { className: (p.dead ? 'dead' : '') + (p.id === m.ejected ? ' out' : '') })
      b.style.setProperty('--c', hex(COLORS[p.color]))
      b.disabled = !canVote || !!p.dead
      b.onclick = () => socket.emit('vote', p.id)

      const row = Object.assign(document.createElement('span'), { className: 'card-row' })
      row.append(p.name + (p.id === r.you ? ' (you)' : p.bot ? ' (bot)' : ''), ...(p.bot ? [] : [micBadge(p.id, !!p.voice)]), m.voted.includes(p.id) ? ' ✓' : '', ...dots(votersFor(p.id)))
      b.append(row)

      const showCam = !!p.cam && (me?.dead || !p.dead)
      if (showCam) {
        nextIds.add(p.id)
        let canvas = feedCanvases.get(p.id)
        if (!canvas) {
          canvas = Object.assign(document.createElement('canvas'), { className: 'vhs-feed', width: 180, height: 135 })
          feedCanvases.set(p.id, canvas)
        }
        b.append(canvas)
      }
      return b
    }),
  )
  for (const id of feedCanvases.keys()) if (!nextIds.has(id)) feedCanvases.delete(id)

  skip.disabled = !canVote
  skip.replaceChildren('Skip vote', ...dots(votersFor('')))
  input.placeholder = me?.dead ? 'Ghost chat: only ghosts see this' : 'Chat'
}

setInterval(() => !$('meeting').hidden && updateMicBadges($('m-cards')), 75)
