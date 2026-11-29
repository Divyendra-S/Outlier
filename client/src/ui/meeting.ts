import { COLORS, type RoomState } from '../../../shared/types'
import { socket } from '../net'
import { splash } from './hud'
import { hex } from './lobby'

// Meeting panel: who called it, the stage timer, vote cards, chat. The server runs the stages.
const $ = (id: string) => document.getElementById(id)!
const box = $('meeting')
const log = $('m-log')
const skip = $('m-skip') as HTMLButtonElement
const input = $('m-input') as HTMLInputElement
const EJECT_MS = 5000 // the end of the result stage is the ejection screen
let room: RoomState | undefined
let endAt = 0 // this stage's end, on the local clock

const player = (id?: string) => room?.players.find(p => p.id === id)
const name = (id?: string) => player(id)?.name ?? 'Someone'
const ejecting = () => room?.meeting?.stage === 'result' && endAt - performance.now() < EJECT_MS
const dots = (ids: string[]) =>
  ids.map(id => Object.assign(document.createElement('i'), { title: name(id), style: `background:${hex(COLORS[player(id)?.color ?? 8])}` }))

$('m-form').onsubmit = e => {
  e.preventDefault()
  socket.emit('chat', input.value)
  input.value = ''
}
skip.onclick = () => socket.emit('vote', null)

socket.on('chat', (from, text, ghost) => {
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
  splash(out ? `${out} was ejected` : 'No one was ejected', !out ? 'Tie or skipped.' : m.saboteur === undefined ? 'Their role stays secret.' : `${out} was ${m.saboteur ? '' : 'not '}a saboteur.`, m.saboteur ? 'sab' : '', EJECT_MS)
}, 250)

export function renderMeeting(r: RoomState) {
  const m = r.meeting
  if (m && !room?.meeting) log.replaceChildren(), setTimeout(() => input.focus()) // a new meeting
  room = r
  endAt = performance.now() + (m?.endIn ?? 0)
  box.hidden = !m || ejecting()
  if (!m) return
  const me = player(r.you)
  const canVote = m.stage === 'vote' && !me?.dead && !m.voted.includes(r.you)
  const votersFor = (t: string) => Object.keys(m.votes ?? {}).filter(v => m.votes![v] === t)
  $('m-title').textContent = m.body ? `${name(m.caller)} found ${name(m.body)}'s body` : `${name(m.caller)} called an emergency meeting`
  $('m-cards').replaceChildren(
    ...r.players.map(p => {
      const b = Object.assign(document.createElement('button'), { className: (p.dead ? 'dead' : '') + (p.id === m.ejected ? ' out' : '') })
      b.style.setProperty('--c', hex(COLORS[p.color]))
      b.disabled = !canVote || !!p.dead
      b.onclick = () => socket.emit('vote', p.id)
      b.append(p.name + (p.id === r.you ? ' (you)' : ''), m.voted.includes(p.id) ? ' ✓' : '', ...dots(votersFor(p.id)))
      return b
    }),
  )
  skip.disabled = !canVote
  skip.replaceChildren('Skip vote', ...dots(votersFor('')))
  input.placeholder = me?.dead ? 'Ghost chat: only ghosts see this' : 'Chat'
}
