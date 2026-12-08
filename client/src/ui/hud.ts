import { ITEMS, MAPS, chains, type GameMap } from '../../../shared/maps'
import type { PlayerInfo, RoomState } from '../../../shared/types'

const $ = (id: string) => document.getElementById(id)!
// A button's icon, by touch (index.html's sprite): set only when it changes
export const icon = (use: SVGUseElement, name: string) => use.getAttribute('href') !== `#i-${name}` && use.setAttribute('href', `#i-${name}`)
// A step of a chain says which: "Melt the ice core for water (2/2)".
const step = (m: GameMap, i: number) => {
  const l = chains(m)[i]
  return l && l.steps > 1 ? ` (${l.step + 1}/${l.steps})` : ''
}
export const taskLabel = (m: GameMap, i: number) => `${m.stations[i].room}: ${m.stations[i].name}${step(m, i)}`
// What you're carrying, if you're partway along a chain: "with the ice core".
export const carryLabel = (m: GameMap, i: number) => {
  const l = chains(m)[i]
  return l?.step && l.carry ? `with the ${ITEMS[l.carry]}` : ''
}
const li = (...kids: (string | Node)[]) => {
  const el = document.createElement('li')
  el.append(...kids)
  return el
}
const small = (text: string, cls = '') => Object.assign(document.createElement('small'), { textContent: text, className: cls })
// A team task says who with, where their half is and how it's going; a riddle you've read shows the riddle itself; a
// visual task says so (to a saboteur: that faking it shows nothing).
const task = (r: RoomState, me: PlayerInfo, i: number) => {
  const m = MAPS[r.map]
  const s = m.stations[i]
  const hunt = r.hunt?.station === i ? r.hunt : undefined
  const item = hunt ? li(Object.assign(document.createElement('b'), { textContent: 'Riddle' }), `“${hunt.riddle}”`) : li(Object.assign(document.createElement('b'), { textContent: s.room }), s.name + step(m, i))
  if (hunt) item.append(small('find what it hides there', 'duo'))
  const d = r.duo?.station === i ? r.duo : undefined
  if (d) {
    const who = r.players.find(p => p.id === d.partner)?.name ?? 'your partner'
    const where = m.stations[d.other].room
    const text =
      d.solo ? `${who} is gone: finish it alone`
      : d.kind === 'key' ? `with ${who} (key in ${where})${d.held ? ' · holding now!' : ''}`
      : s.game === 'readout' ? `${who} enters it in ${where}${d.wrong ? ` · ${d.wrong} wrong` : ''}`
      : d.read ? `${who} has the code (in ${where})${d.wrong ? ` · ${d.wrong} wrong` : ''}`
      : `${who} must read it first (in ${where})`
    item.append(small(text, 'duo'))
  }
  if (s.visual) item.append(small(me.saboteur || me.role === 'jester' ? 'visual · a fake shows nothing' : 'visual · others see it done', 'visual'))
  const what = carryLabel(m, i)
  if (what) item.append(small(what))
  return item
}

// Top-left: role, crew task bar, your task list. Bottom-right: the action buttons (main.ts lights them up as you aim).
export function renderHud(r: RoomState, me: PlayerInfo | undefined) {
  $('hud').hidden = r.phase !== 'playing' || !me
  $('actions').hidden = (r.phase !== 'playing' && r.phase !== 'lobby') || !me
  $('actions').classList.toggle('lobby', r.phase === 'lobby') // walking round the lobby, only by touch: the stick and a few buttons (index.html)
  $('compass').hidden = (r.phase !== 'playing' && r.phase !== 'lobby') || !me // the lobby walk-around gets the compass too
  $('map').hidden = (r.phase !== 'playing' && r.phase !== 'lobby') || !me
  $('map').classList.toggle('lobby', r.phase === 'lobby') // the walk-around has the big map (Tab), not the corner one
  if (!me) return
  const role = $('role')
  const shielding = r.players.find(p => p.id === r.shield)?.name
  const power = me.role === 'sheriff' && r.shot ? ' · SHOT SPENT' : shielding ? ` · SHIELDING ${shielding}` : r.shield === '' ? ' · SHIELD SPENT' : r.examined ? ' · CLUE USED' : ''
  role.textContent = (me.saboteur ? 'SABOTEUR' : (me.role?.toUpperCase() ?? 'CREW')) + (me.dead ? ' · GHOST' : power)
  role.className = me.saboteur ? 'sab' : ''
  ;($('bar') as HTMLProgressElement).value = r.taskBar
  $('tasks-title').textContent = me.saboteur || me.role === 'jester' ? 'Fake tasks (blend in)' : 'Tasks'
  const list = r.sabotage?.kind === 'comms' ? [li('Comms down: task list offline')] : r.tasks.length ? r.tasks.map(i => task(r, me, i)) : [li('All done ✓')]
  if (r.clue) list.unshift(li(Object.assign(document.createElement('b'), { textContent: 'Clue' }), r.clue.join(' or '), small(me.role === 'medic' ? 'tried to kill you' : 'one looked like the killer', 'duo'))) // the detective's last reading; who went for the medic
  $('tasks').replaceChildren(...list)
  $('a-vent').hidden = !me.saboteur || !!me.dead
  $('a-kill').hidden = !(me.saboteur || (me.role && me.role !== 'jester')) || !!me.dead
  $('a-kill').classList.toggle('sab', !!me.saboteur) // the sheriff and the medic use Q too
  $('a-kill').querySelector('span')!.textContent = me.role === 'sheriff' ? 'Shoot' : me.role === 'medic' ? 'Shield' : me.role === 'detective' ? 'Examine' : me.role === 'hacker' ? `Cams ${Math.round((r.hack ?? 0) / 1000)}s` : 'Kill'
  icon($('a-kill').querySelector('use')!, me.role === 'sheriff' ? 'shoot' : me.role === 'medic' ? 'shield' : me.role === 'detective' ? 'examine' : me.role === 'hacker' ? 'cams' : 'kill')
  $('a-sab').hidden = !(me.saboteur || (me.role === 'medic' && !me.dead)) // the medic's F: on guard
  $('a-sab').classList.toggle('sab', !!me.saboteur)
  $('a-sab').querySelector('span')!.textContent = me.saboteur ? 'Sabotage' : 'Guard'
  icon($('a-sab').querySelector('use')!, me.saboteur ? 'sabotage' : 'guard')
  $('a-report').hidden = !!me.dead
  $('a-radio').hidden = r.phase !== 'playing' || !r.radio || !!me.dead // by touch; on a keyboard, G
}

// "[Q]" in a line: a keycap, or by touch the button that does it, by the name it has now ("Shoot", for the sheriff).
const BUTTONS: Record<string, string> = { E: 'a-use', Q: 'a-kill', R: 'a-report', V: 'a-vent', F: 'a-sab', G: 'a-radio', T: 'a-voice', Tab: 'a-map' }
const named = (key: string) => {
  const b = document.body.classList.contains('touch') && document.getElementById(BUTTONS[key] ?? '')
  return (b && (b.querySelector('span') ?? [...b.childNodes].find(n => n.nodeType === Node.TEXT_NODE))?.textContent?.trim()) || key
}
const caps = (text: string) => text.split(/\[([^\]]+)\]/).map((part, i) => (i % 2 ? Object.assign(document.createElement('kbd'), { textContent: named(part) }) : part))

// Big centre message: role reveal, kill screen, game over.
let timer: ReturnType<typeof setTimeout>
export function splash(title: string, sub: string, cls: '' | 'sab', ms: number) {
  const el = $('splash')
  el.className = cls
  const p = document.createElement('p')
  p.append(...caps(sub)) // names in it are player input: text nodes, never HTML
  el.replaceChildren(Object.assign(document.createElement('h1'), { textContent: title }), p)
  el.hidden = false
  clearTimeout(timer)
  timer = setTimeout(() => (el.hidden = true), ms)
}
