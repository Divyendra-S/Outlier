import { MAPS, type MapId } from '../../../shared/maps'
import { COLORS, MAX_PLAYERS, PICKABLE, SETTINGS, SKINS, type RoomState, type Settings } from '../../../shared/types'
import { SKIN_NAMES } from '../figures'
import { socket } from '../net'
import { getAudioVolumes, getUiClick, setAudioVolume, setUiClick, type AudioCategory } from '../sound'
import { isSpeakerOn, listDevices, micBadge, setDevices, toggleSpeaker, toggleVoice, updateMicBadges, voiceOn } from '../voice'
import { splash } from './hud'
import { plan } from './minimap'
import { dropdown } from './pick'
import { hasReplay, openReplay } from './replay'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const nameInput = $<HTMLInputElement>('name')
const codeInput = $<HTMLInputElement>('code')
const error = $('error')
const startBtn = $<HTMLButtonElement>('start')
const BLURB: Record<MapId, string> = {
  cyberpunk: 'Acid rain under the megablocks. Streets, sky decks, a toxic canal, a glass lift up the spire, over the air traffic.',
  jungle: 'Your chopper went down in a misty river valley. Fix it and fly out, if the saboteur lets you. Meadows, a waterfall, rope bridges, a treehouse.',
  moon: 'A base on the lunar south pole. Glass tunnels under the Milky Way, a ship on the pad, an ice mine. Suit up to go outside.',
  town: 'Hollowmere, a village in a green valley on a summer morning. You come in by hot-air balloon. Roam the whole valley, meadows and all: the watermill under the falls, a stone circle, the beacon tower, and past the crag a farm, a castle, a steam train in at the halt, an island in the mere.',
  desert: "An expedition camp on the Nile at dusk. Climb inside the Great Pyramid, find the pharaoh's gold, and get lost in the catacombs under the dunes.",
}
export const hex = (c: number) => '#' + c.toString(16).padStart(6, '0')
const COLOR_NAMES = 'red blue green yellow purple orange cyan pink white brown'.split(' ') // same order as COLORS

// Your character: remembered on this browser, and asked for again in every room you join.
const store = (k: string, v?: string) => {
  try {
    return v === undefined ? localStorage.getItem(k) : (localStorage.setItem(k, v), v)
  } catch {
    return null
  }
}
const stored = SKINS.indexOf(store('skin') as (typeof SKINS)[number])
let mySkin = PICKABLE.includes(stored) ? stored : PICKABLE[0]
let asked = '' // the room and skin we last asked the server for
const skinBtns = PICKABLE.map(i => {
  const id = SKINS[i]
  const b = document.createElement('button')
  const img = Object.assign(document.createElement('img'), { src: new URL(`../people/${id}.webp`, import.meta.url).href, alt: '', loading: 'lazy' })
  b.append(img, SKIN_NAMES[id])
  b.title = SKIN_NAMES[id]
  b.onclick = () => ((mySkin = i), store('skin', id), socket.emit('skin', i))
  return b
})
$('skins').append(...skinBtns)

const joinBtn = $<HTMLButtonElement>('join')
const createBtn = $<HTMLButtonElement>('create')
const leaveBtn = $<HTMLButtonElement>('leave')
const rulesEl = $<HTMLDetailsElement>('rules')

function applyMenuMode(sharedCode: string) {
  codeInput.value = sharedCode
  const shared = !!sharedCode
  createBtn.hidden = shared
  codeInput.hidden = shared
  $('code-label').textContent = shared ? `Room ${sharedCode}` : 'Got a code?'
  joinBtn.classList.toggle('solid', shared)
  joinBtn.replaceChildren(shared ? `Join room ${sharedCode} ` : 'Join ', Object.assign(document.createElement('i'), { textContent: '→' }))
}

applyMenuMode(new URLSearchParams(location.search).get('room')?.trim().toUpperCase() ?? '')

function join(code: string | null) {
  socket.emit('join', code, nameInput.value, err => (error.textContent = err ?? ''))
}
function backToMenu(msg = '') {
  $('lobby').hidden = true
  $('menu').hidden = false
  error.textContent = msg
  history.replaceState(null, '', location.pathname)
  applyMenuMode('')
}
createBtn.onclick = () => join(null)
joinBtn.onclick = () => join(codeInput.value.trim())
leaveBtn.onclick = () => (socket.emit('leave'), backToMenu())
socket.on('kicked', () => backToMenu('You were removed from the room'))
const cards = Object.entries(MAPS).map(([id, m]) => {
  const b = Object.assign(document.createElement('button'), { className: 'map-card', onclick: () => socket.emit('map', id as MapId) })
  b.dataset.id = id
  const text = document.createElement('div')
  text.append(Object.assign(document.createElement('b'), { textContent: m.title }), Object.assign(document.createElement('span'), { textContent: BLURB[id as MapId] }))
  b.append(plan(m), text)
  return b
})
$('maps').append(...cards)
$('watch').onclick = () => openReplay()
$('copy').onclick = e => navigator.clipboard?.writeText(location.href).then(() => ((e.target as HTMLElement).textContent = 'Copied')) // the ?room= link
startBtn.onclick = () => socket.emit('start', err => (error.textContent = err ?? ''))

// Voice & Speaker + device selection in the lobby.
const speakerBtn = $<HTMLButtonElement>('speaker')
const voiceBtn = $<HTMLButtonElement>('voice')
const micSel = $<HTMLSelectElement>('dev-mic')
const outSel = $<HTMLSelectElement>('dev-out')
const camSel = $<HTMLSelectElement>('dev-cam')
const detectBtn = $<HTMLButtonElement>('dev-detect')
speakerBtn.onclick = () => {
  const on = toggleSpeaker()
  speakerBtn.textContent = on ? 'Speaker: On' : 'Speaker: Off'
}
for (const sel of [micSel, outSel, camSel]) dropdown(sel)
async function refreshDevices() {
  const { mics, outs, cams } = await listDevices()
  const hasLabels = [...mics, ...outs, ...cams].some(d => !!d.label)
  detectBtn.hidden = hasLabels
  const fill = (sel: HTMLSelectElement, list: MediaDeviceInfo[], fallback: string) => {
    const cur = sel.value
    sel.replaceChildren(
      Object.assign(document.createElement('option'), { value: '', textContent: 'Default' }),
      ...list.filter(d => d.deviceId !== 'default' && d.deviceId !== 'communications').map((d, i) => Object.assign(document.createElement('option'), { value: d.deviceId, textContent: d.label || `${fallback} ${i + 1}` })),
    )
    if ([...sel.options].some(o => o.value === cur)) sel.value = cur
  }
  fill(micSel, mics, 'Mic')
  fill(outSel, outs, 'Speaker')
  fill(camSel, cams, 'Cam')
}
detectBtn.onclick = async () => {
  try {
    const s = await navigator.mediaDevices.getUserMedia({ audio: true, video: true }).catch(() => navigator.mediaDevices.getUserMedia({ audio: true }))
    for (const t of s.getTracks()) t.stop()
    await refreshDevices()
  } catch {
    splash('NO MIC', 'Allow mic/cam permission in your browser to list device names', 'sab', 3500)
  }
}
micSel.onchange = () => void setDevices({ micId: micSel.value })
outSel.onchange = () => void setDevices({ outId: outSel.value })
camSel.onchange = () => void setDevices({ camId: camSel.value })
navigator.mediaDevices?.addEventListener?.('devicechange', () => void refreshDevices())
export const flipVoice = () =>
  toggleVoice().then(
    () => {
      const on = voiceOn()
      voiceBtn.textContent = on ? 'Mic: On (T)' : 'Mic: Off (T)'
      const mMic = document.getElementById('m-mic')
      if (mMic) (mMic.textContent = voiceBtn.textContent), mMic.classList.toggle('on', on)
      void refreshDevices()
    },
    () => splash('NO MIC', 'Voice needs microphone access, and the https link (or localhost)', 'sab', 3500),
  )
voiceBtn.onclick = flipVoice

// Room chat before the game starts
const lobbyLog = $('lobby-log')
const lobbyChatInput = $<HTMLInputElement>('lobby-chat-input')
const quickBox = $('quick-chat')
const QUICK_TEXTS = ['Ready up!', 'Start the round!', 'Trust nobody 👀', "I'm innocent!", 'Voice on!', 'Switch map?', 'Hold on, 1 sec', 'GG']
quickBox.append(
  ...QUICK_TEXTS.map(t => Object.assign(document.createElement('button'), { type: 'button', textContent: t, onclick: () => (socket.emit('chat', t), (quickBox.hidden = true)) })),
)
$('quick-btn').onclick = () => (quickBox.hidden = !quickBox.hidden)
lobbyLog.onclick = () => lobbyChatInput.focus()
let curRoom: RoomState | undefined
let knownPlayers = new Map<string, string>()
const sysLine = (msg: string) => {
  const line = Object.assign(document.createElement('p'), { className: 'sys', textContent: `• ${msg}` })
  lobbyLog.append(line)
  lobbyLog.scrollTop = lobbyLog.scrollHeight
}
$<HTMLFormElement>('lobby-chat-form').onsubmit = e => {
  e.preventDefault()
  const msg = lobbyChatInput.value.trim()
  if (msg) socket.emit('chat', msg)
  lobbyChatInput.value = ''
}
socket.on('chat', (from, text) => {
  if (!curRoom || (curRoom.phase !== 'lobby' && curRoom.phase !== 'over')) return
  const p = curRoom.players.find(o => o.id === from)
  const name = `${p?.name ?? 'Player'}: `
  const color = hex(COLORS[p?.color ?? 8])
  const who = Object.assign(document.createElement('b'), { textContent: name })
  who.style.color = color
  const line = document.createElement('p')
  line.append(who, text)
  lobbyLog.append(line)
  lobbyLog.scrollTop = lobbyLog.scrollHeight
  addWalkLine(name, color, text)
})

// Walkaround chat: faded overlay messages while roaming in the lobby before the game starts
const walkChat = $('walk-chat')
const walkLog = $('walk-chat-log')
const walkForm = $<HTMLFormElement>('walk-chat-form')
const walkInput = $<HTMLInputElement>('walk-chat-input')
function openWalkChat() {
  walkForm.hidden = false
  walkChat.classList.add('typing')
  walkInput.value = ''
  walkInput.focus()
}
function closeWalkChat() {
  walkForm.hidden = true
  walkChat.classList.remove('typing')
  walkInput.blur()
}
function syncWalkChat() {
  const active = !!curRoom && (curRoom.phase === 'lobby' || curRoom.phase === 'over') && !!document.pointerLockElement
  walkChat.hidden = !active
  if (!active) closeWalkChat()
}
function addWalkLine(whoText: string, whoColor: string | null, msg: string) {
  const line = document.createElement('p')
  if (whoColor) {
    const who = Object.assign(document.createElement('b'), { textContent: whoText })
    who.style.color = whoColor
    line.append(who, msg)
  } else line.textContent = msg
  walkLog.append(line)
  while (walkLog.children.length > 5) walkLog.firstElementChild!.remove()
  setTimeout(() => line.classList.add('fade'), 7000)
  setTimeout(() => line.remove(), 8300)
}
walkForm.onsubmit = e => {
  e.preventDefault()
  const msg = walkInput.value.trim()
  if (msg) socket.emit('chat', msg)
  closeWalkChat()
}
walkInput.addEventListener('keydown', e => {
  e.stopPropagation() // typing isn't walking
  if (e.code === 'Escape') (e.stopImmediatePropagation(), closeWalkChat())
})
addEventListener('keydown', e => {
  if (e.code !== 'Enter' || e.target instanceof HTMLInputElement || walkChat.hidden || !walkForm.hidden || !document.pointerLockElement) return
  e.preventDefault()
  openWalkChat()
})
document.addEventListener('pointerlockchange', syncWalkChat)

// Host settings: sliders for the host, the same sliders locked for everyone else. The server clamps them.
const show = (k: keyof Settings, v: number) => (k === 'saboteurs' && !v ? 'Auto' : k === 'idle' && !v ? 'Off' : SETTINGS[k][3] === 1 ? (v ? 'On' : 'Off') : `${v} ${SETTINGS[k][5]}`.trim())
const sliders = Object.entries(SETTINGS).map(([k, [label, , min, max, step]]) => {
  const key = k as keyof Settings
  const input = Object.assign(document.createElement('input'), { type: 'range', min: String(min), max: String(max), step: String(step), ariaLabel: label })
  const value = document.createElement('b')
  input.oninput = () => (value.textContent = show(key, +input.value))
  input.onchange = () => socket.emit('settings', { [key]: +input.value })
  const row = Object.assign(document.createElement('label'), { className: 'set' })
  row.append(label, value, input)
  $('settings').append(row)
  return { key, row, input, value }
})

const AUDIO_CATS: [AudioCategory, string][] = [
  ['master', 'Master'],
  ['ambient', 'Ambient / Water'],
  ['sfx', 'SFX'],
  ['radio', 'Radio / Static'],
]
const curAudio = getAudioVolumes()
for (const [cat, label] of AUDIO_CATS) {
  const pct = Math.round(curAudio[cat] * 100)
  const input = Object.assign(document.createElement('input'), { type: 'range', min: '0', max: '100', step: '5', value: String(pct), ariaLabel: label })
  const value = Object.assign(document.createElement('b'), { textContent: `${pct}%` })
  input.oninput = () => {
    const v = +input.value
    value.textContent = `${v}%`
    setAudioVolume(cat, v / 100)
  }
  const row = Object.assign(document.createElement('label'), { className: 'set' })
  row.append(label, value, input)
  $('audio-settings').append(row)
}
const clickBtn = Object.assign(document.createElement('button'), {
  type: 'button',
  className: 'link',
  textContent: `UI Clicks: ${getUiClick() ? 'On' : 'Off'}`,
})
clickBtn.onclick = () => {
  const next = !getUiClick()
  setUiClick(next)
  clickBtn.textContent = `UI Clicks: ${next ? 'On' : 'Off'}`
}
$('audio-settings').append(clickBtn)

export function renderRoom(r: RoomState) {
  if (curRoom?.code !== r.code) (lobbyLog.replaceChildren(), (knownPlayers = new Map()))
  else {
    for (const p of r.players) if (!knownPlayers.has(p.id)) sysLine(`${p.name} joined`)
    const nowIds = new Set(r.players.map(p => p.id))
    for (const [id, name] of knownPlayers) if (!nowIds.has(id)) sysLine(`${name} left`)
  }
  knownPlayers = new Map(r.players.map(p => [p.id, p.name]))
  curRoom = r
  $('menu').hidden = true // also when a refresh rejoins without the menu
  $('lobby').hidden = false
  void refreshDevices()
  history.replaceState(null, '', `?room=${r.code}`) // shareable link
  $('room-code').textContent = r.code
  const lobby = r.phase === 'lobby'
  $('status').textContent = lobby ? `${r.players.length} / ${MAX_PLAYERS}` : r.phase === 'over' ? 'Game over' : 'In game'
  const host = r.hostId === r.you
  const row = (name: string, tag: string, color?: number, kickId?: string, pid?: string, voice?: boolean) => {
    const li = document.createElement('li')
    const small = Object.assign(document.createElement('small'), { textContent: tag })
    if (pid) small.prepend(micBadge(pid, !!voice))
    if (kickId) {
      const k = Object.assign(document.createElement('button'), { className: 'kick', textContent: '×', title: `Remove ${name}`, ariaLabel: `Remove ${name}` })
      k.onclick = () => socket.emit('kick', kickId)
      small.append(k)
    }
    li.append(document.createElement('i'), name, small)
    if (color === undefined) li.className = 'open'
    else li.style.setProperty('--c', hex(COLORS[color]))
    return li
  }
  const bots = lobby ? Math.min(r.settings.bots, MAX_PLAYERS - r.players.length) : 0 // they take their seats at the start
  const open = lobby ? Math.max(0, r.minPlayers - r.players.length - bots) : 0 // empty seats until there are enough to start
  $('players').replaceChildren(
    ...r.players.map(p =>
      row(
        p.name,
        [p.id === r.hostId && 'host', p.id === r.you && 'you', p.bot && 'bot'].filter(Boolean).join(' · '),
        p.color,
        host && p.id !== r.you && !p.bot ? p.id : undefined,
        p.bot ? undefined : p.id,
        p.voice,
      ),
    ),
    ...Array.from({ length: bots }, () => row('Bot', 'joins at the start')),
    ...Array.from({ length: open }, () => row('Waiting for a player…', '')),
  )
  $('watch').hidden = !lobby || !hasReplay()
  $('colors').replaceChildren(
    ...COLORS.map((c, i) => {
      const b = document.createElement('button')
      b.style.background = hex(c)
      b.title = b.ariaLabel = COLOR_NAMES[i]
      b.disabled = r.phase !== 'lobby' || r.players.some(p => p.color === i)
      b.classList.toggle('mine', r.players.some(p => p.id === r.you && p.color === i))
      b.onclick = () => socket.emit('color', i)
      return b
    }),
  )
  const mine = r.players.find(p => p.id === r.you)
  if (lobby && mine && (mine.skin ?? 0) !== mySkin && asked !== r.code + mySkin) (asked = r.code + mySkin), socket.emit('skin', mySkin)
  skinBtns.forEach((b, k) => {
    b.disabled = !lobby
    b.classList.toggle('mine', mine?.skin === PICKABLE[k])
    b.ariaPressed = String(mine?.skin === PICKABLE[k])
  })
  for (const c of cards) {
    c.ariaPressed = String(c.dataset.id === r.map)
    c.disabled = r.hostId !== r.you || r.phase !== 'lobby' // only the host picks
  }
  for (const { key, row, input, value } of sliders) {
    row.hidden = !!MAPS[r.map].sight && (key === 'crewVision' || key === 'saboteurVision') // no fog there to set
    input.disabled = r.hostId !== r.you || r.phase !== 'lobby'
    if (document.activeElement !== input) input.value = String(r.settings[key]) // don't yank a slider the host is dragging
    value.textContent = show(key, r.settings[key])
  }
  rulesEl.hidden = !host
  leaveBtn.hidden = host
  const need = r.minPlayers - r.players.length - bots
  startBtn.hidden = !lobby
  startBtn.disabled = !host || need > 0
  startBtn.textContent = !host ? 'Host starts' : need > 0 ? `Need ${need} more` : 'Start game'
  if (!startBtn.disabled) startBtn.append(Object.assign(document.createElement('i'), { textContent: '→' }))
  $('play').textContent = lobby ? 'Walk around' : 'Resume'
  syncWalkChat()
}

setInterval(() => !$('lobby').hidden && updateMicBadges($('players')), 75)
