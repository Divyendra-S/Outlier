import { ITEMS, MAPS, chains, type GameMap } from '../../../shared/maps'
import type { PlayerInfo, RoomState } from '../../../shared/types'

const $ = (id: string) => document.getElementById(id)!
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
const task = (m: GameMap, i: number) => {
  const item = li(Object.assign(document.createElement('b'), { textContent: m.stations[i].room }), m.stations[i].name + step(m, i))
  const what = carryLabel(m, i)
  if (what) item.append(Object.assign(document.createElement('small'), { textContent: what }))
  return item
}

// Top-left: role, crew task bar, your task list. Bottom-right: the action buttons (main.ts lights them up as you aim).
export function renderHud(r: RoomState, me: PlayerInfo | undefined) {
  $('hud').hidden = $('actions').hidden = r.phase !== 'playing' || !me
  $('map').hidden = (r.phase !== 'playing' && r.phase !== 'lobby') || !me // the lobby walk-around gets the map too
  if (!me) return
  const role = $('role')
  role.textContent = (me.saboteur ? 'SABOTEUR' : 'CREW') + (me.dead ? ' · GHOST' : '')
  role.className = me.saboteur ? 'sab' : ''
  ;($('bar') as HTMLProgressElement).value = r.taskBar
  $('tasks-title').textContent = me.saboteur ? 'Fake tasks (blend in)' : 'Tasks'
  const list = r.sabotage?.kind === 'comms' ? [li('Comms down: task list offline')] : r.tasks.length ? r.tasks.map(i => task(MAPS[r.map], i)) : [li('All done ✓')]
  $('tasks').replaceChildren(...list)
  $('a-kill').hidden = $('a-vent').hidden = !me.saboteur || !!me.dead
  $('a-sab').hidden = !me.saboteur
  $('a-report').hidden = !!me.dead
}

// Big centre message: role reveal, kill screen, game over.
let timer: ReturnType<typeof setTimeout>
export function splash(title: string, sub: string, cls: '' | 'sab', ms: number) {
  const el = $('splash')
  el.className = cls
  el.replaceChildren(Object.assign(document.createElement('h1'), { textContent: title }), Object.assign(document.createElement('p'), { textContent: sub }))
  el.hidden = false
  clearTimeout(timer)
  timer = setTimeout(() => (el.hidden = true), ms)
}
