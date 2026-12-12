import { MAPS, type MapId } from '../../../shared/maps'
import { COLORS, MAX_PLAYERS, PICKABLE, SETTINGS, SKINS, type PublicRoom, type RoomState, type Settings } from '../../../shared/types'
import { onPortraits, portraitOf, SKIN_NAMES } from '../figures'
import { socket } from '../net'
import { getAudioVolumes, getUiClick, setAudioVolume, setUiClick, type AudioCategory } from '../sound'
import { isSpeakerOn, listDevices, micBadge, setDevices, toggleSpeaker, toggleVoice, updateMicBadges, voiceOn } from '../voice'
import { splash } from './hud'
import { plan } from './minimap'
import { dropdown } from './pick'
import { hasReplay, openReplay } from './replay'
import { initLanding } from './landing'

document.documentElement.classList.add('js')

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
const LOCALE: Record<MapId, string> = {
  cyberpunk: 'Megacity · night, acid rain',
  jungle: 'River valley · the crash site',
  moon: 'Lunar south pole',
  desert: 'Giza · dusk on the Nile',
  town: 'Village · summer morning',
}
const STORY = { crash: 'The crash', balloon: 'By balloon' } as const
export const hex = (c: number) => '#' + c.toString(16).padStart(6, '0')
export const keyHint = (text: string) => Object.assign(document.createElement('span'), { className: 'keys-only', textContent: text }) // " (T)": not by touch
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
let myColor: number | undefined // the colour just picked, shown before the server says yes (it's 350 ms away)
let colorWait: ReturnType<typeof setTimeout> | undefined
const skinBtns = PICKABLE.map(i => {
  const id = SKINS[i]
  const b = document.createElement('button')
  const img = Object.assign(document.createElement('img'), { src: new URL(`../people/${id}.webp`, import.meta.url).href, alt: '', loading: 'lazy' })
  b.append(img, SKIN_NAMES[id])
  b.title = SKIN_NAMES[id]
  b.onclick = () => ((mySkin = i), store('skin', id), curRoom ? renderRoom(curRoom) : socket.emit('skin', i)) // the room shows it at once and asks
  return b
})
$('skins').append(...skinBtns)
$('skins').hidden = $('skins-label').hidden = skinBtns.length < 2 // nothing to choose yet: the card above shows who you are

const joinBtn = $<HTMLButtonElement>('join')
const createBtn = $<HTMLButtonElement>('create')
const leaveBtn = $<HTMLButtonElement>('leave')
const lobbyEl = $('lobby')

// The lobby's views, picked from the bar along the top: Play (the crew), Map, Look, Rules, and Settings (the cog)
type View = 'play' | 'map' | 'look' | 'rules' | 'settings'
const views = [...lobbyEl.querySelectorAll<HTMLElement>('.view')]
const gos = [...lobbyEl.querySelectorAll<HTMLButtonElement>('[data-go]')]
let view: View = 'play'
function go(v: View) {
  if (view === 'map' && v !== 'map') commit() // leaving the Map tab: the room goes to the map picked there
  if (v === 'map' && view !== 'map' && current) preview(asking ?? current, false) // the tab opens on the room's map (or the one on its way)
  view = v
  lobbyEl.dataset.view = v
  for (const el of views) el.hidden = el.dataset.view !== v
  for (const b of gos)
    if (b.getAttribute('role') === 'tab') b.ariaSelected = String(b.dataset.go === v)
    else if (b.classList.contains('icon')) b.ariaPressed = String(b.dataset.go === v)
}
for (const b of gos) b.onclick = () => go(b.classList.contains('icon') && view === b.dataset.go ? 'play' : (b.dataset.go as View)) // the cog again: back
addEventListener('keydown', e => {
  if (lobbyEl.hidden || $('overlay').hidden || !$('graphics-modal').hidden || e.target instanceof HTMLInputElement) return
  if (e.key === '?') return showControls(controls.hidden === true)
  if (e.code !== 'Escape') return
  if (!controls.hidden) showControls(false)
  else if (view !== 'play') go('play')
})
// Controls: every key, in a window over the menu (the keyboard in the top bar, All controls on the Play tab, or ?)
const controls = $('controls')
const showControls = (on: boolean) => (controls.hidden = !on)
for (const b of document.querySelectorAll<HTMLElement>('[data-controls]')) b.onclick = () => showControls(true)
$('controls-close').onclick = () => showControls(false)
controls.onclick = e => e.target === controls && showControls(false) // a click outside the card

function applyMenuMode(sharedCode: string) {
  codeInput.value = sharedCode
  const shared = !!sharedCode
  createBtn.hidden = shared
  codeInput.hidden = shared
  $('public-field').hidden = shared
  $('code-label').textContent = shared ? `Invited to room ${sharedCode}` : 'Got a code?'
  joinBtn.classList.toggle('solid', shared)
  joinBtn.textContent = shared ? `Join room ${sharedCode}` : 'Join' // its arrow is index.html's (#join::after)
}

function renderPublicRooms(list: PublicRoom[]) {
  const box = $('public-rooms')
  if (!list.length) {
    box.replaceChildren(Object.assign(document.createElement('p'), { className: 'public-empty', textContent: 'No open public rooms right now.' }))
    return
  }
  box.replaceChildren(
    ...list.map(r => {
      const b = Object.assign(document.createElement('button'), { type: 'button', className: 'public-row', onclick: () => join(r.code) })
      const info = document.createElement('div')
      info.append(
        Object.assign(document.createElement('b'), { textContent: `${r.host}'s room` }),
        Object.assign(document.createElement('span'), { textContent: `${MAPS[r.map]?.title ?? r.map} — ${r.code}` }),
      )
      b.append(
        info,
        Object.assign(document.createElement('em'), { textContent: `${r.players}/${r.max}` }),
        Object.assign(document.createElement('i'), { textContent: 'Join' }),
      )
      return b
    }),
  )
}
socket.on('rooms', renderPublicRooms)
socket.on('stats', ({ games }) => {
  $('games-count').textContent = games.toLocaleString()
  $('games-label').textContent = `${games === 1 ? 'game' : 'games'} played`
  $('games-stat').hidden = false
})

applyMenuMode(new URLSearchParams(location.search).get('room')?.trim().toUpperCase() ?? '')

function join(code: string | null) {
  socket.emit('join', code, nameInput.value, err => (error.textContent = err ?? ''))
}
function backToMenu(msg = '') {
  lobbyEl.hidden = true
  $('menu').hidden = false
  $('overlay').scrollTop = 0
  error.textContent = msg
  left()
  if (history.state?.guard) (dropping = true), history.back() // the spare entry goes with the room
  history.replaceState(null, '', location.pathname)
  applyMenuMode('')
}
function leaveRoom() {
  socket.emit('leave')
  curRoom = undefined // back in, even to the same room: a fresh start
  backToMenu()
}

// Back (a phone's back button or swipe, the browser's) in a room: the first press stays and says so, a second within 3 s
// leaves, as Leave's second click does. A spare history entry, pushed as you go in (renderRoom), takes the first press.
let backed: ReturnType<typeof setTimeout> | undefined
let dropping = false // backToMenu() stepping off the spare entry itself
addEventListener('popstate', () => {
  if (dropping) return (dropping = false), history.replaceState(null, '', location.pathname)
  if (!curRoom) return
  if (backed) return clearTimeout(backed), (backed = undefined), (toast.hidden = true), unsure(), leaveRoom()
  history.pushState({ guard: true }, '', location.href)
  backed = setTimeout(() => (backed = undefined), 3000)
  const round = curRoom.phase === 'playing' || curRoom.phase === 'meeting'
  toastIt(BACK, 'Press back again to leave', round ? 'You’ll leave the round' : 'You’ll leave the room', 3000)
})
createBtn.onclick = () => join(null)
joinBtn.onclick = () => join(codeInput.value.trim())
// Enter in the name or the code does what the button below it does: create (or join, when invited), or join that code
$('menu').addEventListener('keydown', e => {
  if (e.key !== 'Enter' || e.isComposing || !(e.target instanceof HTMLInputElement)) return
  e.preventDefault()
  ;(e.target === codeInput || createBtn.hidden ? joinBtn : createBtn).click()
})
// Leave: the first click asks, the second leaves (a stray click shouldn't drop you out of a room)
const leaveText = leaveBtn.querySelector('span')!
let sure: ReturnType<typeof setTimeout> | undefined
const unsure = () => (clearTimeout(sure), (sure = undefined), leaveBtn.classList.remove('sure'), (leaveText.textContent = 'Leave'))
leaveBtn.onclick = () => {
  if (!sure) {
    leaveBtn.classList.add('sure')
    leaveText.textContent = curRoom?.phase === 'playing' || curRoom?.phase === 'meeting' ? 'Leave the round?' : 'Leave room?'
    sure = setTimeout(unsure, 3000)
    return
  }
  unsure()
  leaveRoom()
}
socket.on('kicked', () => backToMenu('You were removed from the room'))

// The maps: a screenshot of each. A click in the Map tab shows that one at once and, for the host, picks it; nothing is
// rebuilt while you look. The room moves there when the host leaves the tab (Play, Walk around, Start), so the world
// is built once, not for every map clicked past.
const ART = Object.fromEntries(Object.keys(MAPS).map(id => [id, new URL(`./art/${id}.webp`, import.meta.url).href])) as Record<MapId, string>
for (const src of Object.values(ART)) void Object.assign(new Image(), { src }).decode().catch(() => {}) // decoded up front: a swap is instant
const ids: MapId[] = ['town', 'jungle', 'moon', 'cyberpunk', 'desert']
let current: MapId | undefined // the room's map
let shown: MapId | undefined // the one the Map tab shows
let asking: MapId | undefined // asked the server for, not there yet
let canPick = false
let locked = '' // why you can't pick: not the host, or a round is on
const pickBtn = $<HTMLButtonElement>('map-pick')
const rows = ids.map(id => {
  const b = Object.assign(document.createElement('button'), { type: 'button', className: 'map-row', title: `Show ${MAPS[id].title}`, onclick: () => preview(id), ondblclick: () => canPick && go('play') })
  b.dataset.id = id
  const text = document.createElement('div')
  text.append(Object.assign(document.createElement('b'), { textContent: MAPS[id].title }), Object.assign(document.createElement('span'), { textContent: LOCALE[id] }))
  b.append(Object.assign(document.createElement('img'), { src: ART[id], alt: '', draggable: false }), text, Object.assign(document.createElement('em'), { textContent: 'Current' }))
  return b
})
$('maps').append(...rows)
let previewed = (_id: MapId) => {}
export const onPreview = (fn: (id: MapId) => void) => void (previewed = fn) // title screen: switch the live 3D backdrop

initLanding({ ids, maps: MAPS, locale: LOCALE, art: ART, story: STORY, onPreview: id => previewed(id) })

const SWAP = ['map-art', 'map-locale', 'map-title', 'map-blurb', 'map-stats', 'map-go'].map(k => $(k))
function preview(id: MapId, animate = true) {
  if (shown === id) return
  shown = id
  const m = MAPS[id]
  $<HTMLImageElement>('map-art').src = ART[id]
  $('map-locale').textContent = LOCALE[id]
  $('map-title').textContent = m.title
  $('map-blurb').textContent = BLURB[id]
  const facts: [string, string | number][] = [['Tasks', m.stations.length], ['Vents', m.vents.length], ['Sabotages', m.sabotages.length]]
  if (m.story) facts.push(['Opening', STORY[m.story]])
  $('map-stats').replaceChildren(
    ...facts.map(([k, v]) => {
      const d = document.createElement('div')
      d.append(Object.assign(document.createElement('dt'), { className: 'label', textContent: k }), Object.assign(document.createElement('dd'), { textContent: String(v) }))
      return d
    }),
  )
  for (const r of rows) r.ariaPressed = String(r.dataset.id === id)
  action()
  if (!animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  for (const [k, el] of SWAP.entries()) {
    for (const a of el.getAnimations()) a.cancel() // clicking down the list: each picture replaces the last at once
    el.animate(k ? [{ opacity: 0, transform: 'translateX(-10px)' }, { opacity: 1, transform: 'none' }] : [{ opacity: 0.35 }, { opacity: 1 }], { duration: k ? 260 : 200, delay: k * 22, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'backwards' })
  }
}
// Under the map shown: Select map (the host), or why not
function action() {
  const here = shown === current
  pickBtn.hidden = here || !canPick
  pickBtn.replaceChildren('Select map', document.createElement('i'))
  $('map-state').textContent = here ? 'Current map' : canPick ? '' : locked
  $('map-state').classList.toggle('here', here)
  $('map-chip-hint').textContent = asking ? 'Loading…' : canPick ? 'Change' : 'About'
}
// A map changing: its picture covers the screen at once (main.ts builds the world behind it, then calls unveil()).
const veilEl = $('veil')
const veilImg = veilEl.querySelector('img')!
export function veil(id: MapId) {
  veilImg.src = ART[id]
  veilEl.classList.remove('off')
}
export const unveil = () => veilEl.classList.add('off')
let built: (id: MapId) => void = () => {}
export const onPick = (fn: (id: MapId) => void) => void (built = fn) // main.ts: build the picked map now, not on the server's word
let left = () => {}
export const onLeave = (fn: () => void) => void (left = fn) // main.ts: out of the room (by Back, mid-game too), let go of the game
function chip(id: MapId) {
  $<HTMLImageElement>('map-chip-art').src = ART[id]
  $('map-chip-name').textContent = MAPS[id].title
}
// Move the room to the map the host picked: on screen at once (the chip, the picture over everything), then, once
// that's shown (building a map holds the page a moment), up to the server and built here, without waiting to hear
// back. What has to follow it (the start) waits its turn.
let queue: (() => void)[] | undefined
function commit(then?: () => void) {
  const id = shown
  if (canPick && id && id !== current && asking !== id) {
    asking = id
    chip(id)
    action()
    veil(id)
    const q: (() => void)[] = (queue = [])
    requestAnimationFrame(() =>
      setTimeout(() => {
        socket.emit('map', id)
        queue = undefined
        for (const f of q) f()
        built(id)
      }),
    )
    setTimeout(() => asking === id && ((asking = undefined), current && chip(current), action()), 6000) // the server said no
  }
  if (then) queue ? queue.push(then) : then()
}
pickBtn.onclick = () => go('play')
$('play').addEventListener('click', () => commit()) // Walk around: into the map you picked
// Up and down the list with the arrow keys
addEventListener('keydown', e => {
  if (view !== 'map' || lobbyEl.hidden || $('overlay').hidden || e.target instanceof HTMLInputElement || (e.code !== 'ArrowDown' && e.code !== 'ArrowUp')) return
  e.preventDefault()
  const k = (ids.indexOf(shown ?? ids[0]) + (e.code === 'ArrowDown' ? 1 : ids.length - 1)) % ids.length
  preview(ids[k])
  rows[k].focus()
})
$('watch').onclick = () => openReplay()
const copyText = $('copy').querySelector('span')!
let copied: ReturnType<typeof setTimeout> | undefined
const copyInvite = () =>
  navigator.clipboard?.writeText(location.href).then(() => {
    // the ?room= link
    copyText.textContent = 'Link copied'
    clearTimeout(copied)
    copied = setTimeout(() => (copyText.textContent = 'Copy invite'), 1800)
  })
$('copy').onclick = copyInvite
// A copied link (or a press of Back, or full screen refused: main.ts): a violet slab drops in at the foot of the screen
const CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M4.5 12.5l5 5 10-11"/></svg>'
const BACK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M14.5 5.5l-6.5 6.5 6.5 6.5"/></svg>'
const toast = $('toast')
let toasted: ReturnType<typeof setTimeout> | undefined
const toastCopied = () => toastIt(CHECK, 'Invite link copied', 'Send it to your crew', 1800)
export function toastIt(icon: string, title: string, sub: string, ms: number) {
  toast.innerHTML = `<i>${icon}</i><span><b>${title}</b><small>${sub}</small></span>`
  toast.hidden = false
  toast.classList.remove('out')
  void toast.offsetWidth // restart the drop-in on a second click
  clearTimeout(toasted)
  toasted = setTimeout(() => {
    toast.classList.add('out')
    toasted = setTimeout(() => (toast.hidden = true), 250)
  }, ms)
}
startBtn.onclick = () => commit(() => socket.emit('start', err => (error.textContent = err ?? ''))) // the map picked first, then the round

// A player as a tall banner: their figure, their colour along the top, their name across the foot
// (a dyed figure in their colour, once it's painted)
const portrait = (skin = 0, color?: number) => portraitOf(skin, color) ?? new URL(`../people/${SKINS[skin]}.webp`, import.meta.url).href
const PLUS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M5 12h14"/></svg>'
type Who = { name: string; tags: string[]; color?: number; skin?: number; kick?: string; pid?: string; voice?: boolean; me?: boolean; bot?: boolean }
function banner(w: Who, tag: 'li' | 'div' = 'li') {
  const el = document.createElement(tag)
  el.className = `banner${w.me ? ' me' : ''}${w.bot ? ' bot' : ''}`
  if (w.color !== undefined) el.style.setProperty('--c', hex(COLORS[w.color]))
  const plate = Object.assign(document.createElement('div'), { className: 'plate' })
  const small = document.createElement('small')
  if (w.pid) small.append(micBadge(w.pid, !!w.voice))
  for (const t of w.tags) small.append(Object.assign(document.createElement('span'), { className: `tag ${t.toLowerCase()}`, textContent: t }))
  plate.append(Object.assign(document.createElement('b'), { textContent: w.name, title: w.name }), small)
  el.append(Object.assign(document.createElement('img'), { src: portrait(w.skin, w.color), alt: '', draggable: false }), plate)
  if (w.kick) {
    const k = Object.assign(document.createElement('button'), { type: 'button', className: 'kick', textContent: '×', title: `Remove ${w.name}`, ariaLabel: `Remove ${w.name}` })
    k.onclick = () => socket.emit('kick', w.kick!)
    el.append(k)
  }
  return el
}
// An empty seat: click to copy the invite link. The ones the round needs say so; of the rest, only the first says Invite.
function seat(needed: boolean, first: boolean) {
  const li = Object.assign(document.createElement('li'), { className: `banner open${needed ? ' need' : ''}` })
  const b = Object.assign(document.createElement('button'), { type: 'button', innerHTML: PLUS, title: 'Copy the invite link', ariaLabel: 'Copy the invite link' })
  if (needed || first) b.append(needed ? 'Needed' : 'Invite')
  b.onclick = () => copyInvite()?.then(toastCopied)
  li.append(b)
  return li
}

// Voice & Speaker + device selection in the lobby.
const speakerBtn = $<HTMLButtonElement>('speaker')
const voiceBtn = $<HTMLButtonElement>('voice')
const devWrap = $('dev-wrap')
const devBtn = $<HTMLButtonElement>('dev-btn')
const devPop = $('dev-pop')
const micSel = $<HTMLSelectElement>('dev-mic')
const outSel = $<HTMLSelectElement>('dev-out')
const camSel = $<HTMLSelectElement>('dev-cam')
const detectBtn = $<HTMLButtonElement>('dev-detect')
const setDevOpen = (open: boolean) => {
  devPop.hidden = !open
  devBtn.ariaExpanded = String(open)
  if (open) void refreshDevices()
}
devBtn.onclick = () => setDevOpen(Boolean(devPop.hidden))
addEventListener('pointerdown', e => !devPop.hidden && !devWrap.contains(e.target as Node) && setDevOpen(false))
addEventListener('keydown', e => e.code === 'Escape' && !devPop.hidden && (setDevOpen(false), devBtn.focus()))
// An icon in the top bar: struck through when it's off, a green light when it's on
const toggle = (b: HTMLButtonElement, name: string, on: boolean, key?: string) => {
  b.ariaPressed = String(on)
  b.title = b.ariaLabel = `${name} ${on ? 'on' : 'off'}${key ? ` (${key})` : ''}`
}
toggle(speakerBtn, 'Speaker', isSpeakerOn())
speakerBtn.onclick = () => toggle(speakerBtn, 'Speaker', toggleSpeaker())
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
      toggle(voiceBtn, 'Mic', on, 'T')
      const mMic = document.getElementById('m-mic') // the meeting's own mic button
      if (mMic) mMic.replaceChildren(on ? 'Mic: On' : 'Mic: Off', keyHint(' (T)')), mMic.classList.toggle('on', on)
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

// Walkaround chat: faded overlay messages while roaming in the lobby before the game starts. Enter opens it, or Chat by
// touch (`does.chat`, main.ts); a tap or a click anywhere else closes it.
let walking = false // in the game, not in a menu: the controls' lock (main.ts)
export const inGame = (on: boolean) => ((walking = on), syncWalkChat())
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
  const active = !!curRoom && (curRoom.phase === 'lobby' || curRoom.phase === 'over') && walking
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
walkInput.addEventListener('blur', () => !walkForm.hidden && closeWalkChat())
export const chat = () => walking && !walkChat.hidden && walkForm.hidden && (openWalkChat(), true)

// A row of the options: a slider, or a switch for what's on or off
const fill = (input: HTMLInputElement) => input.style.setProperty('--p', `${((+input.value - +input.min) / (+input.max - +input.min || 1)) * 100}%`)
function slider(label: string, min: number, max: number, step: number, change: (v: number) => void, live?: (v: number) => void) {
  const input = Object.assign(document.createElement('input'), { type: 'range', min: String(min), max: String(max), step: String(step), ariaLabel: label })
  const value = document.createElement('b')
  input.oninput = () => (fill(input), live?.(+input.value))
  input.onchange = () => change(+input.value)
  const row = Object.assign(document.createElement('label'), { className: 'set' })
  row.append(label, value, input)
  return { row, input, value }
}
function swtch(label: string, flip: () => void) {
  const sw = Object.assign(document.createElement('input'), { type: 'checkbox', role: 'switch', ariaLabel: label, className: 'switch' })
  sw.onchange = flip
  const value = document.createElement('b')
  const row = Object.assign(document.createElement('label'), { className: 'set bool' })
  row.append(label, value, sw)
  return { row, sw, value }
}

// Host settings, in groups: the host changes them, everyone else sees them locked. The server clamps them.
const show = (k: keyof Settings, v: number) => (k === 'saboteurs' && !v ? 'Auto' : k === 'idle' && !v ? 'Off' : SETTINGS[k][3] === 1 ? (v ? 'On' : 'Off') : `${v} ${SETTINGS[k][5]}`.trim())
const GROUPS: [string, (keyof Settings)[]][] = [
  ['Match', ['saboteurs', 'bots', 'tasks', 'speed', 'killCooldown', 'killRange', 'idle']],
  ['Meetings', ['meetings', 'emergencyCooldown', 'discuss', 'vote', 'reveal']],
  ['Vision and voice', ['crewVision', 'saboteurVision', 'voiceRange', 'ghostWhispers']],
  ['Roles', ['sheriff', 'medic', 'detective', 'jester', 'hacker']],
]
for (const k of Object.keys(SETTINGS) as (keyof Settings)[]) if (!GROUPS.some(([, ks]) => ks.includes(k))) GROUPS[0][1].push(k) // a new setting shows up somewhere
type Ctl = { key: keyof Settings; row: HTMLElement; set: (v: number) => void; lock: (off: boolean) => void }
const sliders: Ctl[] = []
for (const [title, keys] of GROUPS) {
  const sect = document.createElement('section')
  sect.append(Object.assign(document.createElement('h3'), { className: 'sect', textContent: title }))
  for (const key of keys) {
    const [label, , min, max, step] = SETTINGS[key]
    if (min === 0 && max === 1) {
      const { row, sw, value } = swtch(label, () => socket.emit('settings', { [key]: sw.checked ? 1 : 0 }))
      sliders.push({ key, row, set: v => ((sw.checked = !!v), (value.textContent = show(key, v))), lock: off => (sw.disabled = off) })
      sect.append(row)
    } else {
      const { row, input, value } = slider(label, min, max, step, v => socket.emit('settings', { [key]: v }), v => (value.textContent = show(key, v)))
      sliders.push({
        key,
        row,
        set: v => {
          if (document.activeElement !== input) (input.value = String(v)), fill(input) // don't yank a slider the host is dragging
          value.textContent = show(key, v)
        },
        lock: off => (input.disabled = off),
      })
      sect.append(row)
    }
  }
  $('settings').append(sect)
}

const AUDIO_CATS: [AudioCategory, string][] = [
  ['master', 'Master'],
  ['ambient', 'Ambient and water'],
  ['sfx', 'Effects'],
  ['radio', 'Radio and static'],
]
const curAudio = getAudioVolumes()
for (const [cat, label] of AUDIO_CATS) {
  const { row, input, value } = slider(label, 0, 100, 5, () => {}, v => ((value.textContent = `${v}%`), setAudioVolume(cat, v / 100)))
  input.value = String(Math.round(curAudio[cat] * 100))
  value.textContent = `${input.value}%`
  fill(input)
  $('audio-settings').append(row)
}
{
  const { row, sw, value } = swtch('Interface clicks', () => (setUiClick(sw.checked), (value.textContent = sw.checked ? 'On' : 'Off')))
  sw.checked = getUiClick()
  value.textContent = sw.checked ? 'On' : 'Off'
  $('audio-settings').append(row)
}

const publicBtn = $<HTMLButtonElement>('room-public')
publicBtn.onclick = () => {
  if (curRoom && curRoom.hostId === curRoom.you) socket.emit('public', !curRoom.public)
}

onPortraits(() => curRoom && renderRoom(curRoom))
export function renderRoom(r: RoomState) {
  if (curRoom?.code !== r.code) (lobbyLog.replaceChildren(), (knownPlayers = new Map()), go('play'))
  else {
    for (const p of r.players) if (!knownPlayers.has(p.id)) sysLine(`${p.name} joined`)
    const nowIds = new Set(r.players.map(p => p.id))
    for (const [id, name] of knownPlayers) if (!nowIds.has(id)) sysLine(`${name} left`)
  }
  knownPlayers = new Map(r.players.map(p => [p.id, p.name]))
  curRoom = r
  $('menu').hidden = true // also when a refresh rejoins without the menu
  lobbyEl.hidden = false
  if ($('overlay').scrollTop > 0) $('overlay').scrollTop = 0
  void refreshDevices()
  history.replaceState(history.state, '', `?room=${r.code}`) // shareable link (kept on the spare entry, if it's that)
  if (!history.state?.guard) history.pushState({ guard: true }, '', location.href) // for Back to take (popstate above)
  $('room-code').textContent = r.code
  const lobby = r.phase === 'lobby'
  const host = r.hostId === r.you
  const isPub = !!r.public
  publicBtn.hidden = !host && !isPub
  publicBtn.disabled = !host
  publicBtn.ariaPressed = String(isPub)
  publicBtn.textContent = isPub ? 'Public: On' : 'Public: Off'
  const bots = lobby ? Math.min(r.settings.bots, MAX_PLAYERS - r.players.length) : 0 // they take their seats at the start
  const need = Math.max(0, r.minPlayers - r.players.length - bots) // empty seats until there are enough to start
  $('status').textContent = ` ${r.players.length + bots}/${MAX_PLAYERS}`
  $('crew-note').textContent = !lobby
    ? r.phase === 'over'
      ? 'The round is over.'
      : 'A round is on.'
    : need > 0
      ? `${need} more to start. Share the code${host ? ', or add bots under Rules' : ''}.`
      : host
        ? 'Everyone in? Start when you are ready.'
        : 'Waiting for the host to start.'
  const mine = r.players.find(p => p.id === r.you)
  const skinOf = (p: RoomState['players'][number]) => (p.id === r.you && lobby ? mySkin : p.skin)
  if (myColor !== undefined && (!lobby || mine?.color === myColor || r.players.some(p => p.id !== r.you && p.color === myColor))) myColor = undefined // yes, or someone got there first
  const colorOf = (p: RoomState['players'][number]) => (p.id === r.you && myColor !== undefined ? myColor : p.color)
  $('players').replaceChildren(
    ...r.players.map(p =>
      banner({
        name: p.name,
        tags: [p.id === r.hostId && 'Host', p.id === r.you && 'You', p.bot && 'Bot'].filter((t): t is string => !!t),
        color: colorOf(p),
        skin: skinOf(p),
        kick: host && lobby && p.id !== r.you && !p.bot ? p.id : undefined,
        pid: p.bot ? undefined : p.id,
        voice: p.voice,
        me: p.id === r.you,
        bot: p.bot,
      }),
    ),
    ...Array.from({ length: bots }, () => banner({ name: 'Bot', tags: ['Joins at the start'], skin: PICKABLE[0], bot: true })),
    ...(lobby ? Array.from({ length: MAX_PLAYERS - r.players.length - bots }, (_, i) => seat(i < need, i === need)) : []),
  )
  $('watch').hidden = !lobby || !hasReplay()
  $('colors').replaceChildren(
    ...COLORS.map((c, i) => {
      const b = document.createElement('button')
      b.style.background = hex(c)
      b.title = b.ariaLabel = COLOR_NAMES[i]
      b.disabled = r.phase !== 'lobby' || r.players.some(p => colorOf(p) === i)
      b.classList.toggle('mine', r.players.some(p => p.id === r.you && colorOf(p) === i))
      b.classList.toggle('taken', r.players.some(p => p.id !== r.you && p.color === i))
      b.onclick = () => {
        myColor = i
        socket.emit('color', i)
        clearTimeout(colorWait)
        colorWait = setTimeout(() => myColor === i && ((myColor = undefined), curRoom && renderRoom(curRoom)), 2000) // no answer: the server said no
        if (curRoom) renderRoom(curRoom)
      }
      return b
    }),
  )
  if (mine) $('me').replaceChildren(banner({ name: mine.name, tags: [COLOR_NAMES[colorOf(mine)] ?? '', SKIN_NAMES[SKINS[skinOf(mine) ?? 0]]], color: colorOf(mine), skin: skinOf(mine) }, 'div'))
  if (lobby && mine && (mine.skin ?? 0) !== mySkin && asked !== r.code + mySkin) (asked = r.code + mySkin), socket.emit('skin', mySkin)
  skinBtns.forEach((b, k) => {
    b.disabled = !lobby
    b.classList.toggle('mine', !!mine && skinOf(mine) === PICKABLE[k])
    b.ariaPressed = String(!!mine && skinOf(mine) === PICKABLE[k])
  })
  const moved = r.map !== current
  current = r.map
  canPick = host && lobby // only the host picks
  locked = !lobby ? 'Locked while a round is on' : host ? '' : 'The host picks the map'
  if (asking === r.map || !canPick) asking = undefined
  for (const c of rows) c.classList.toggle('current', c.dataset.id === r.map)
  if (moved) {
    chip(r.map)
    preview(r.map, !!shown) // the host moved the room: everyone's Map tab follows
  }
  action()
  $('map-note').textContent = !lobby ? 'Locked in a round' : host ? 'You pick' : 'The host picks'
  for (const { key, row, set, lock } of sliders) {
    row.hidden = !!MAPS[r.map].sight && (key === 'crewVision' || key === 'saboteurVision') // no fog there to set
    lock(!host || !lobby)
    set(r.settings[key])
  }
  $('rules-note').textContent = !lobby ? 'Locked while a round is on.' : host ? 'You host this room: these apply to everyone in it.' : 'The host sets these.'
  leaveBtn.title = host && r.players.some(p => !p.bot && p.id !== r.you) ? 'Leave this room (someone else hosts)' : 'Leave this room'
  startBtn.hidden = !lobby
  startBtn.disabled = !host || need > 0
  startBtn.textContent = !host ? 'Waiting for host' : need > 0 ? `Need ${need} more` : 'Start game'
  if (!startBtn.disabled) startBtn.append(document.createElement('i'))
  $('play').textContent = lobby ? 'Walk around' : 'Resume'
  syncWalkChat()
}

setInterval(() => !$('lobby').hidden && updateMicBadges($('players')), 75)
