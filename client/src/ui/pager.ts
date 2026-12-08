import { PAGE_LEN, type RoomState } from '../../../shared/types'
import { socket } from '../net'
import { play } from '../sound'

// The pager: a line of text to your team-task partner, for when you can't talk (no mic, or too far apart on proximity
// voice). [Y] opens it (by touch, its Page button), Enter sends, Esc closes. Anything can be sent, true or not: a
// saboteur partner can page a wrong code. Comms down: no signal. You stay in the game while you type (and can be caught
// at it).
const $ = (id: string) => document.getElementById(id)!
const box = $('pager')
const log = $('pager-log')
const form = $('pager-form') as HTMLFormElement
const input = $('pager-input') as HTMLInputElement
const help = $('pager-help')
const page = $('pager-page')
input.maxLength = PAGE_LEN
let room: RoomState | undefined
const name = (id: string) => room?.players.find(p => p.id === id)?.name ?? 'Partner'

export const pagerOpen = () => !form.hidden
export function renderPager(r: RoomState) {
  room = r
  const d = r.phase === 'playing' ? r.duo : undefined
  box.hidden = !d && !log.children.length
  if (r.phase !== 'playing') (log.replaceChildren(), (box.hidden = true))
  if (!d) return closePager()
  help.textContent = `[Y] page ${name(d.partner)}`
  page.textContent = `Page ${name(d.partner)}`
}
function openPager() {
  form.hidden = false
  input.value = ''
  input.focus()
}
function closePager() {
  form.hidden = true
  input.blur()
}
input.addEventListener('blur', closePager) // a tap or a click anywhere else
page.addEventListener('click', () => room?.phase === 'playing' && room.duo && openPager()) // a click: the keyboard only comes up for one
function line(text: string, cls: 'me' | 'them' | 'err') {
  const el = Object.assign(document.createElement('div'), { className: cls, textContent: text })
  log.append(el)
  while (log.children.length > 4) log.firstElementChild!.remove()
  setTimeout(() => el.classList.add('old'), 20_000)
  box.hidden = false
}
form.onsubmit = e => {
  e.preventDefault()
  const text = input.value.trim()
  closePager()
  if (!text) return
  socket.emit('page', text, err => line(err ? `⚠ ${err}` : `› ${text}`, err ? 'err' : 'me'))
}
input.addEventListener('keydown', e => {
  e.stopPropagation() // typing isn't walking (or using, or killing)
  if (e.code === 'Escape') (e.stopImmediatePropagation(), closePager())
})
addEventListener('keydown', e => {
  if (e.code !== 'KeyY' || e.target instanceof HTMLInputElement || !document.pointerLockElement || room?.phase !== 'playing' || !room.duo) return
  e.preventDefault()
  openPager()
})
socket.on('page', (from, text) => {
  line(`${name(from)}: ${text}`, 'them')
  play('chirp')
})
