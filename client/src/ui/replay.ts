import { MAPS, mainRects } from '../../../shared/maps'
import { COLORS, unpack, type Replay, type ReplayEvent, type RoomState } from '../../../shared/types'
import { socket } from '../net'
import { plan, svg } from './minimap'

// After a round: the whole of it played back on the floor plan. Everyone's dot and a fading trail, kills marked where
// they happened, a timeline of what happened when (click to jump), play/pause and 5×/10×/20×. Meetings are cut out:
// the clock is the round's playing time. The host takes everyone back to the lobby from here; the last round's replay
// can be watched again from the lobby till the next one starts.
const box = document.getElementById('replay')!
const hex = (c: number) => '#' + c.toString(16).padStart(6, '0')
const TRAIL = 20 // samples of trail behind each dot (10 s)
let data: Replay | undefined
let t = 0 // ms of play shown
let speed = 10
let playing = true
let last = 0
let room: RoomState | undefined
let raf = 0
let view: ReturnType<typeof build> | undefined

export const replayOpen = () => !box.hidden
export const hasReplay = () => !!data
export function setReplay(r: Replay | undefined) {
  data = r
  view = undefined
  if (!r) closeReplay()
}

const clock = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: object = {}, ...kids: (string | Node)[]) => {
  const e = Object.assign(document.createElement(tag), props)
  e.append(...kids)
  return e
}

function describe(r: Replay, e: ReplayEvent) {
  const name = (id?: string) => r.players.find(p => p.id === id)?.name ?? 'Someone'
  const what = (w?: string, room?: string) =>
    ({ lights: 'the lights', comms: 'comms', meltdown: 'the reactor', flood: 'the sluices', flare: 'a solar flare', breach: `a hull breach in ${room}`, doors: `the ${room} doors`, lockout: 'the airlocks' })[w ?? ''] ?? w
  switch (e.kind) {
    case 'kill': return `${name(e.a)} killed ${name(e.b)}${e.what ? ' in disguise' : ''}`
    case 'death': return `${name(e.b)} died in the ${e.what === 'flare' ? 'solar flare' : 'hull breach'}`
    case 'shoot': return e.what === 'hit' ? `${name(e.a)} shot ${name(e.b)}, a saboteur` : `${name(e.a)} shot at ${name(e.b)}, a crewmate, and died for it`
    case 'shield': return e.what === 'guard' ? `${name(e.b)}, the medic, was on guard: ${name(e.a)}'s kill failed` : `The medic's shield saved ${name(e.b)} from ${name(e.a)}`
    case 'vent': return `${name(e.a)} ${e.what === 'in' ? 'went into a vent' : e.what === 'hop' ? 'crawled to another vent' : 'came out of a vent'}`
    case 'sabotage': return e.what === 'disguise' ? `${name(e.a)} disguised as ${name(e.b)}` : `${name(e.a)} sabotaged ${what(e.what, e.room)}`
    case 'fix': return `${name(e.a)} fixed ${what(e.what, e.room)}`
    case 'meeting': return e.b ? `${name(e.a)} reported ${name(e.b)}'s body` : `${name(e.a)} called an emergency meeting`
    case 'eject': return e.b ? `${name(e.b)} was voted out` : 'Nobody was voted out'
    case 'expose': return `${name(e.a)} lay low too long, and everyone was shown where`
  }
}

// A few titles for the round, from what happened in it: [title, who, why].
function awards(r: Replay) {
  const p = (id?: string) => r.players.find(q => q.id === id)
  const name = (id?: string) => p(id)?.name ?? 'Someone'
  const out = new Map<string, [string, string, string]>() // one of each title per player
  const add = (title: string, who: string, why: string) => out.has(title + who) || out.set(title + who, [title, who, why])
  const kills = new Map<string, number>(), fixes = new Map<string, number>()
  let caller: string | undefined
  for (const e of r.events) {
    if (e.kind === 'kill') kills.set(e.a!, (kills.get(e.a!) ?? 0) + 1)
    if (e.kind === 'kill' && e.what) add('Master of Disguise', name(e.a), `killed ${name(e.b)} in someone else's colour`)
    if (e.kind === 'fix') fixes.set(e.a!, (fixes.get(e.a!) ?? 0) + 1)
    if (e.kind === 'meeting') caller = e.a
    if (e.kind === 'eject' && p(e.b)?.saboteur && caller && !p(caller)?.saboteur) add('Sharp Eye', name(caller), `called the meeting that caught ${name(e.b)}`)
    if (e.kind === 'shoot') e.what === 'hit' ? add('Dead Shot', name(e.a), `shot ${name(e.b)}, a saboteur`) : add('Wrong Call', name(e.a), `shot ${name(e.b)}, who was crew`)
    if (e.kind === 'eject' && p(e.b)?.role === 'jester') add('Last Laugh', name(e.b), 'got voted out, as planned')
    if (e.kind === 'shield' && e.what) add('Caught Red-Handed', name(e.b), `was on guard when ${name(e.a)} struck`)
    else if (e.kind === 'shield') add('Guardian Angel', name(r.players.find(q => q.role === 'medic')?.id), `shielded ${name(e.b)} from a kill`)
  }
  const top = (m: Map<string, number>) => [...m].sort((a, b) => b[1] - a[1])[0] ?? ['', 0]
  const [killer, k] = top(kills), [fixer, f] = top(fixes)
  if (k >= 2) add('Cold Blooded', name(killer), `${k} kills`)
  if (f) add('Handyman', name(fixer), `fixed ${f} sabotage${f > 1 ? 's' : ''}`)
  const worker = r.players.filter(q => q.tasks).sort((a, b) => b.tasks! - a.tasks!)[0]
  if (worker) add('Workhorse', worker.name, `${worker.tasks} task${worker.tasks === 1 ? '' : 's'} done`)
  return [...out.values()].slice(0, 6)
}

function build(r: Replay) {
  const m = MAPS[r.map]
  const n = r.players.length
  const frames = r.frames.length / n
  const duration = Math.max(0, (frames - 1) * r.step)
  const map = plan(m)
  map.classList.add('replay-plan')
  const placed: [number, number][] = []
  for (const a of mainRects(m)) {
    let x = a.x + a.w / 2, z = a.z + a.d / 2
    while (placed.some(([px, pz]) => Math.abs(px - x) < 8 && Math.abs(pz - z) < 2.6)) z += 2.6 // a room inside another (the rocket on its pad): the next line down
    placed.push([x, z])
    map.append(Object.assign(svg('text', { x, y: z }), { textContent: a.name }))
  }
  const marks = svg('g')
  const trails = r.players.map(p => svg('polyline', { fill: 'none', stroke: hex(COLORS[p.color]), 'stroke-width': 0.5, 'stroke-opacity': 0.55, 'stroke-linejoin': 'round' }))
  const dots = r.players.map(p => svg('circle', { r: 1.3, fill: hex(COLORS[p.color]), stroke: '#000', 'stroke-width': 0.35 }))
  map.append(marks, ...trails, ...dots)
  // what happened, where: kills and deaths stay marked; vents show a ring for a few seconds
  const spots = r.events.filter(e => e.x !== undefined).map(e => {
    const g = svg('g', { transform: `translate(${e.x} ${e.z})`, class: `mark ${e.kind}` })
    if (e.kind === 'vent') g.append(svg('circle', { r: 1.6 }))
    else g.append(svg('path', { d: 'M-1.2,-1.2 L1.2,1.2 M1.2,-1.2 L-1.2,1.2' }))
    marks.append(g)
    return { e, g }
  })
  const legend = r.players.map(p => {
    const li = el('li', {}, el('i'), p.name + (p.bot ? ' (bot)' : ''), el('small', { textContent: p.saboteur ? 'Saboteur' : (p.role ?? '') }))
    li.style.setProperty('--c', hex(COLORS[p.color]))
    if (p.saboteur) li.classList.add('sab')
    return li
  })
  const log = r.events.map(e => {
    const b = el('button', { onclick: () => seek(e.t - 3000) }, el('b', { textContent: clock(e.t) }), describe(r, e))
    b.className = e.kind
    return el('li', {}, b)
  })
  const time = el('input', { type: 'range', min: '0', max: String(duration), step: '100', ariaLabel: 'Replay time' })
  time.oninput = () => seek(+time.value)
  const ticks = el('div', { className: 'r-ticks' })
  for (const e of r.events) {
    if (e.kind === 'vent' && e.what !== 'in') continue
    const k = el('button', { className: e.kind, title: `${clock(e.t)} ${describe(r, e)}`, onclick: () => seek(e.t - 3000) })
    k.style.left = `${duration ? (100 * e.t) / duration : 0}%`
    ticks.append(k)
  }
  const pause = el('button', { onclick: () => ((playing = !playing), playing && t >= duration && (t = 0)) })
  const speeds = [5, 10, 20].map(s => el('button', { textContent: `${s}×`, onclick: () => (speed = s) }))
  const shown = el('span', { className: 'r-clock' })
  const foot = el('span', { className: 'label' })
  const action = el('button', { className: 'btn solid' })
  const winner = r.winner === 'crew' ? 'Crew win' : r.winner === 'saboteurs' ? 'Saboteurs win' : r.winner === 'jester' ? 'Jester wins' : 'Round over'
  box.replaceChildren(
    el('div', { className: 'r-head' }, el('h2', { textContent: `Replay · ${winner}` }), el('p', { className: 'label', textContent: `${m.title} · ${clock(duration)} of play, meetings cut` }),
      el('ul', { className: 'r-awards' }, ...awards(r).map(([title, who, why]) => el('li', {}, el('b', { textContent: title }), el('span', { textContent: who }), el('small', { textContent: why }))))),
    el('div', { className: 'r-body' }, el('div', { className: 'r-map' }, map), el('div', { className: 'r-side' }, el('ol', { className: 'r-players' }, ...legend), el('ol', { className: 'r-events' }, ...log))),
    el('div', { className: 'r-bar' }, pause, el('div', { className: 'r-track' }, ticks, time), shown, el('div', { className: 'r-speed' }, ...speeds)),
    el('div', { className: 'r-foot' }, foot, action),
  )
  return { r, n, frames, duration, trails, dots, spots, legend, log, time, pause, speeds, shown, foot, action }
}

function seek(to: number) {
  if (!view) return
  t = Math.max(0, Math.min(view.duration, to))
  draw()
}

// Where player j is at frame f (fractional), if they're still in the round.
function at(v: NonNullable<typeof view>, f: number, j: number) {
  const i = Math.min(v.frames - 1, Math.floor(f)), k = f - i
  const a = v.r.frames[i * v.n + j]
  if (a < 0) return
  const p = unpack(a)
  const b = i + 1 < v.frames ? v.r.frames[(i + 1) * v.n + j] : -1
  if (b < 0 || k === 0) return p
  const q = unpack(b)
  if (Math.hypot(q.x - p.x, q.z - p.z) > 5) return p // a vent hop or being seated: a jump, not a glide
  return { ...p, x: p.x + (q.x - p.x) * k, z: p.z + (q.z - p.z) * k }
}

function draw() {
  const v = view
  if (!v) return
  const f = t / v.r.step
  v.r.players.forEach((_, j) => {
    const p = at(v, f, j)
    const dot = v.dots[j], trail = v.trails[j]
    dot.style.display = trail.style.display = p ? '' : 'none'
    if (!p) return
    dot.setAttribute('cx', p.x.toFixed(2))
    dot.setAttribute('cy', p.z.toFixed(2))
    dot.setAttribute('class', (p.dead ? 'dead' : '') + (p.vent ? ' vent' : ''))
    const pts: string[] = []
    let prev: { x: number; z: number } | undefined
    for (let i = Math.max(0, Math.floor(f) - TRAIL); i <= Math.floor(f); i++) {
      const q = at(v, i, j)
      if (!q || q.dead || (prev && Math.hypot(q.x - prev.x, q.z - prev.z) > 5)) pts.length = 0 // dead, or a jump (a vent hop, seated): the trail starts again
      if (q && !q.dead) pts.push(`${q.x},${q.z}`)
      prev = q
    }
    if (!p.dead) pts.push(`${p.x},${p.z}`)
    trail.setAttribute('points', pts.join(' '))
    v.legend[j].classList.toggle('dead', p.dead)
  })
  for (const { e, g } of v.spots) g.style.display = e.t <= t && (e.kind !== 'vent' || t - e.t < 4000) ? '' : 'none'
  let now = -1
  v.r.events.forEach((e, i) => e.t <= t && (now = i))
  v.log.forEach((li, i) => li.classList.toggle('past', i <= now))
  if (now >= 0 && v.log[now].dataset.now !== '1') {
    v.log.forEach(li => delete li.dataset.now)
    v.log[now].dataset.now = '1'
    v.log[now].scrollIntoView({ block: 'nearest' })
  }
  if (document.activeElement !== v.time) v.time.value = String(t)
  v.shown.textContent = `${clock(t)} / ${clock(v.duration)}`
  v.pause.textContent = playing ? 'Pause' : 'Play'
  v.speeds.forEach(b => b.classList.toggle('on', b.textContent === `${speed}×`))
  // the way out: the host ends the game-over screen; everyone else waits (or, from the lobby, just closes it)
  const over = room?.phase === 'over', host = room?.hostId === room?.you
  v.foot.textContent = over ? (host ? '' : `Back to the lobby when the host is ready (or in ${Math.ceil((overAt - performance.now()) / 1000)}s)`) : ''
  v.action.hidden = over && !host
  v.action.textContent = over ? 'Back to lobby' : 'Close'
  v.action.onclick = () => (over ? socket.emit('lobby') : closeReplay())
}

let overAt = 0
export function replayRoom(r: RoomState) {
  room = r
  if (r.phase === 'over') overAt = performance.now() + (r.overIn ?? 0)
  if (r.phase === 'playing') setReplay(undefined) // a new round
  if (replayOpen()) draw()
}

export function openReplay() {
  if (!data) return
  view ??= build(data)
  t = 0
  playing = true
  box.hidden = false
  last = performance.now()
  cancelAnimationFrame(raf)
  const frame = (now: number) => {
    if (box.hidden) return
    if (playing && view) {
      t = Math.min(view.duration, t + (now - last) * speed)
      if (t >= view.duration) playing = false
    }
    last = now
    draw()
    raf = requestAnimationFrame(frame)
  }
  raf = requestAnimationFrame(frame)
}

export function closeReplay() {
  box.hidden = true
  cancelAnimationFrame(raf)
}

addEventListener('keydown', e => {
  if (box.hidden || e.target instanceof HTMLInputElement) return
  if (e.code === 'Space') e.preventDefault(), view?.pause.click()
  if (e.code === 'Escape' && room?.phase !== 'over') (e.stopImmediatePropagation(), closeReplay())
})
