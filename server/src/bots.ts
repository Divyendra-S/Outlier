// Bots: server-run players that fill out a round, so one to three people can play or practise. They walk the map's
// 1 m grid (A*, the same walkable edges as maps.test.ts), do their tasks, fix what's broken, report bodies they see,
// and vote for whoever they saw near the victim. Saboteur bots shadow a crewmate and kill only unwitnessed, then vent
// away; now and then they cut the lights. Kept simple on purpose: bots fill space, people drive the game.
// They act through the Room's own methods (move, task, kill, vote…), so every rule and the speed cap hold for them too.
import { STEP, grid, height, type GameMap } from '../../shared/maps'
import { REACH } from '../../shared/types'
import type { Room } from './game'

type P = { x: number; z: number }
type Brain = {
  path: P[] // waypoints still to walk
  goal?: string // what the path leads to ('task:3', 'body:id', 'fix:2', 'hunt:id', 'shelter', 'wander')
  planned: number // ms timestamp of the last plan (a moving target is re-planned now and then)
  busy: number // ms timestamp: at a task (or in a vent) until then; 0 = not started
  hopped: boolean // in a vent: hopped once already
  last: number // ms timestamp of the last step
  vote?: number // ms timestamp to cast this meeting's vote
  suspect?: string // who they'll vote for
  skip: Set<number> // stations they couldn't find a way to
}
type Snap = { t: number; at: Map<string, P & { alive: boolean }> }
type Mind = { phase: Room['phase']; stage?: string; brains: Map<string, Brain>; history: Snap[]; bodies: Set<string> }
export type Effects = { sync: boolean; snap: boolean; killed: [victim: string, by: string][] }

const minds = new WeakMap<Room, Mind>()
const WITNESS = 8 // m from the victim: who a bot remembers being there
const MEMORY = 10_000 // ms before a kill that a bot remembers
const DARK = 3 // m: crew vision with the lights out (main.ts VISION.dark)
const rand = (a: number, b: number) => a + Math.random() * (b - a)
const dist = (a: P, b: P) => Math.hypot(a.x - b.x, a.z - b.z)

// ---- Navigation ------------------------------------------------------------------------------------------------------
type Nav = { W: number; links: (c: number) => [number, number][]; cell: (p: P) => number; centre: (c: number) => P; walkable: (a: P, b: P) => boolean }
const navs = new WeakMap<GameMap, Nav>()
const nav = (m: GameMap) => navs.get(m) ?? navs.set(m, makeNav(m)).get(m)!
function makeNav(m: GameMap): Nav {
  const { W, at } = grid(m)
  // Can you walk from cell x,z one step dx,dz? Floor there, and no ledge (more than STEP up or down) along the edge.
  const edge = (x: number, z: number, dx: number, dz: number) => {
    const a = at(x, z), b = at(x + dx, z + dz)
    if (!a || !b) return false
    const ends = [-0.5, 0.5].map(s => [x + 0.5 + dx / 2 + dz * s, z + 0.5 + dz / 2 + dx * s])
    return ends.every(([ex, ez]) => Math.abs(height(a, ex, ez) - height(b, ex, ez)) <= STEP)
  }
  const lift = (m.lift?.stops ?? []).map(([x, z]) => Math.floor(x) + Math.floor(z) * W)
  const memo: [number, number][][] = []
  const links = (c: number) => (memo[c] ??= linksOf(c))
  const linksOf = (c: number) => {
    const x = c % W, z = (c / W) | 0
    const out: [number, number][] = []
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (edge(x, z, dx, dz)) out.push([c + dx + dz * W, 1])
    for (const [dx, dz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) // diagonals: only where both sides are open, so no corner is cut
      if (edge(x, z, dx, 0) && edge(x + dx, z, 0, dz) && edge(x, z, 0, dz) && edge(x, z + dz, dx, 0)) out.push([c + dx + dz * W, Math.SQRT2])
    if (lift.includes(c)) for (const s of lift) if (s !== c) out.push([s, 4]) // the lift joins its stops
    return out
  }
  const cell = (p: P) => Math.floor(p.x) + Math.floor(p.z) * W
  const centre = (c: number) => ({ x: (c % W) + 0.5, z: ((c / W) | 0) + 0.5 })
  // A straight walk from a to b crosses only floor, one connected cell to the next (no wall, no ledge in the way).
  const walkable = (a: P, b: P) => {
    const n = Math.ceil(dist(a, b) / 0.25)
    let was = cell(a)
    for (let i = 1; i <= n; i++) {
      const c = cell({ x: a.x + ((b.x - a.x) * i) / n, z: a.z + ((b.z - a.z) * i) / n })
      if (c === was) continue
      if (!links(was).some(([to]) => to === c)) return false
      was = c
    }
    return true
  }
  return { W, links, cell, centre, walkable }
}

// The way from a to b: cell centres, then straightened (a waypoint is dropped wherever you can walk straight past it).
function route(m: GameMap, a: P, b: P): P[] | undefined {
  const { links, cell, centre, walkable } = nav(m)
  const start = cell(a), goal = cell(b)
  if (!grid(m).at(Math.floor(b.x), Math.floor(b.z))) return
  const g = new Map([[start, 0]])
  const from = new Map<number, number>()
  const open: [number, number][] = [[dist(a, b), start]] // a binary heap of [estimate, cell]
  const push = (e: [number, number]) => {
    open.push(e)
    for (let i = open.length - 1; i > 0; ) {
      const j = (i - 1) >> 1
      if (open[j][0] <= open[i][0]) break
      ;[open[i], open[j]] = [open[j], open[i]]
      i = j
    }
  }
  const pop = () => {
    const top = open[0], end = open.pop()!
    if (open.length) {
      open[0] = end
      for (let i = 0; ; ) {
        const l = 2 * i + 1, r = l + 1
        let k = i
        if (l < open.length && open[l][0] < open[k][0]) k = l
        if (r < open.length && open[r][0] < open[k][0]) k = r
        if (k === i) break
        ;[open[i], open[k]] = [open[k], open[i]]
        i = k
      }
    }
    return top
  }
  while (open.length) {
    const [, c] = pop()
    if (c === goal) break
    for (const [to, cost] of links(c)) {
      const d = g.get(c)! + cost
      if (d >= (g.get(to) ?? Infinity)) continue
      g.set(to, d)
      from.set(to, c)
      push([d + dist(centre(to), b), to])
    }
  }
  if (!g.has(goal)) return
  const cells: P[] = []
  for (let c = goal; c !== start; c = from.get(c)!) cells.unshift(centre(c))
  const path = [...cells.slice(0, -1), b]
  const out: P[] = []
  for (let i = -1, here = a; i < path.length - 1; ) {
    let j = path.length - 1
    while (j > i + 1 && !walkable(here, path[j])) j--
    out.push((here = path[j]))
    i = j
  }
  return out
}

// What a bot can see: near enough, about level, and nothing between (a straight walk would get there, or the same room).
function sees(m: GameMap, a: P, b: P, range: number) {
  if (dist(a, b) > range) return false
  const { at, h } = grid(m)
  const ha = h(a.x, a.z), hb = h(b.x, b.z)
  if (ha === undefined || hb === undefined || Math.abs(ha - hb) > 2.5) return false
  const ra = at(Math.floor(a.x), Math.floor(a.z)), rb = at(Math.floor(b.x), Math.floor(b.z))
  return (ra?.name && ra.name !== 'Hall' && ra.name === rb?.name) || nav(m).walkable(a, b)
}

// ---- The bots' turn, every server tick ---------------------------------------------------------------------------------
export function stepBots(r: Room, now: number): Effects {
  const fx: Effects = { sync: false, snap: false, killed: [] }
  const bots = [...r.players.values()].filter(p => p.bot)
  if (!bots.length) return fx
  let mind = minds.get(r)
  if (!mind) minds.set(r, (mind = { phase: r.phase, brains: new Map(), history: [], bodies: new Set() }))
  const brain = (id: string) => mind.brains.get(id) ?? mind.brains.set(id, { path: [], planned: 0, busy: 0, hopped: false, last: now, skip: new Set() }).get(id)!
  const stage = r.meeting?.stage
  if (r.phase !== mind.phase || stage !== mind.stage) {
    // Everyone's been moved (seated, or a new round): start every plan afresh. A new round forgets everything.
    if (r.phase === 'playing' && mind.phase !== 'meeting') (mind.history = []), mind.bodies.clear(), mind.brains.clear()
    for (const b of mind.brains.values()) Object.assign(b, { path: [], goal: undefined, busy: 0, hopped: false, last: now })
    if (stage === 'vote') for (const p of bots) if (p.alive) brain(p.id).vote = now + rand(2000, Math.min(8000, r.settings.vote * 1000 - 1500))
    if (r.phase === 'playing' && mind.phase === 'meeting') for (const b of mind.brains.values()) b.suspect = undefined
    mind.phase = r.phase
    mind.stage = stage
  }
  if (r.phase === 'meeting') {
    for (const p of bots) {
      const b = brain(p.id)
      if (stage !== 'vote' || !p.alive || b.vote === undefined || now < b.vote) continue
      b.vote = undefined
      const s = b.suspect && r.players.get(b.suspect)?.alive ? b.suspect : null
      if (r.vote(p.id, s)) fx.sync = true
    }
    return fx
  }
  if (r.phase !== 'playing') return fx
  const m = r.m
  const { at } = grid(m)
  const zone = (p: P) => at(Math.floor(p.x), Math.floor(p.z))?.zone
  const vision = (id: string) => (r.saboteurs.has(id) ? r.settings.saboteurVision : r.broken?.kind === 'lights' ? DARK : r.settings.crewVision)
  const living = [...r.players.values()].filter(p => p.alive && p.vent === undefined)

  // Remember where everyone was, twice a second, for the last ten seconds: who was near a body when it fell.
  if (!mind.history.length || now - mind.history.at(-1)!.t >= 500) {
    mind.history.push({ t: now, at: new Map([...r.players.values()].filter(p => p.vent === undefined).map(p => [p.id, { x: p.x, z: p.z, alive: p.alive }])) })
    while (mind.history[0].t < now - MEMORY) mind.history.shift()
  }
  for (const body of r.bodies) {
    if (mind.bodies.has(body.id)) continue
    mind.bodies.add(body.id)
    if (body.cause) continue // the station killed them: nobody to blame
    for (const p of bots) {
      if (!p.alive || p.id === body.id) continue
      const score = new Map<string, number>()
      for (const snap of [...mind.history, { t: now, at: new Map(living.map(o => [o.id, { x: o.x, z: o.z, alive: true }])) }]) {
        const me = snap.at.get(p.id), v = snap.at.get(body.id)
        if (!me || !v || !sees(m, me, v, vision(p.id))) continue
        for (const [id, q] of snap.at) if (id !== p.id && id !== body.id && q.alive && dist(q, v) <= WITNESS && sees(m, me, q, vision(p.id))) score.set(id, (score.get(id) ?? 0) + 1)
      }
      const b = brain(p.id)
      const top = [...score].sort((a, c) => c[1] - a[1])[0]
      if (r.saboteurs.has(p.id)) {
        // a saboteur bot points at a crewmate who was about, half the time; never at a partner
        const crew = [...score.keys()].filter(id => !r.saboteurs.has(id))
        b.suspect = crew.length && Math.random() < 0.5 ? crew[(Math.random() * crew.length) | 0] : undefined
      } else if (top) b.suspect = top[0]
    }
  }

  // Who fixes what: the nearest living crew bot takes each panel of the broken system (both, for a meltdown).
  const fixer = new Map<string, number>()
  const broken = r.broken
  if (broken && broken.kind !== 'flare') {
    const crew = bots.filter(p => p.alive && !r.saboteurs.has(p.id))
    m.fixes.forEach((f, i) => {
      if (f.kind !== broken.kind || (broken.room && f.room !== broken.room)) return
      const free = crew.filter(p => !fixer.has(p.id)).sort((a, b) => dist(a, f) - dist(b, f))[0]
      if (free) fixer.set(free.id, i)
    })
  }

  for (const p of bots) {
    const b = brain(p.id)
    const dt = Math.min(250, Math.max(0, now - b.last))
    b.last = now
    const sab = r.saboteurs.has(p.id)
    // Walk the path one tick's worth, a little under the speed cap.
    const go = (goal: string, to: P, every = Infinity) => {
      if (b.goal !== goal || now - b.planned > every) {
        const path = route(m, p, to)
        if (b.goal !== goal) b.busy = 0
        b.goal = goal
        b.planned = now
        b.path = path ?? []
        if (!path) return false
      }
      let left = (r.settings.speed * 0.9 * dt) / 1000
      let x = p.x, z = p.z
      while (left > 0 && b.path.length) {
        const w = b.path[0], d = dist({ x, z }, w)
        if (d <= left) (x = w.x), (z = w.z), (left -= d), b.path.shift()
        else (x += ((w.x - x) / d) * left), (z += ((w.z - z) / d) * left), (left = 0)
      }
      const z0 = zone({ x, z })
      if (x !== p.x || z !== p.z) if (!r.move(p.id, x, z, Math.atan2(p.x - x, p.z - z), now, 0, z0 === 'lock' || z0 === 'vacuum')) b.path = []
      return true
    }
    const arrived = (to: P, within = 1.2) => dist(p, to) <= within && !b.path.length
    const done = () => Object.assign(b, { goal: undefined, path: [], busy: 0 })

    // In a vent: one hop along it, then climb out.
    if (p.vent !== undefined) {
      if (now < b.busy) continue
      const ring = m.vents.flatMap((v, i) => (v.group === m.vents[p.vent!].group && i !== p.vent ? [i] : []))
      if (!b.hopped && ring.length) r.vent(p.id, ring[(Math.random() * ring.length) | 0]), (b.hopped = true), (b.busy = now + rand(800, 1600))
      else r.vent(p.id, null), (b.hopped = false), done()
      fx.sync = fx.snap = true
      continue
    }

    if (p.alive) {
      // A flare coming: off the regolith, into the nearest airlock or module.
      if (r.broken?.kind === 'flare' && zone(p) === 'vacuum') {
        const { links, centre, cell } = nav(m)
        const seen = new Set([cell(p)]), queue = [cell(p)]
        let shelter: P | undefined
        for (let i = 0; i < queue.length && !shelter && i < 20000; i++)
          for (const [to] of links(queue[i]))
            if (!seen.has(to)) {
              seen.add(to)
              queue.push(to)
              if (zone(centre(to)) !== 'vacuum') shelter = centre(to)
            }
        if (shelter && go('shelter', shelter)) continue
      }
      if (!sab) {
        // A body in sight: walk up to it and report it.
        const body = r.bodies.find(x => sees(m, p, x, vision(p.id)))
        if (body) {
          if (dist(p, body) <= REACH) {
            if (!r.callMeeting(p.id, body.id, now)) fx.sync = fx.snap = true
            continue
          }
          if (go(`body:${body.id}`, body)) continue
        }
        // Something to fix.
        const i = fixer.get(p.id)
        if (i !== undefined) {
          const f = m.fixes[i]
          if (!arrived(f, 1.5)) {
            if (go(`fix:${i}`, f)) continue
          } else if (f.kind === 'meltdown') {
            if (r.holding.get(p.id) !== i && r.fix(p.id, i)) fx.sync = true
            continue
          } else if (!b.busy) {
            b.busy = now + rand(2500, 4500)
            continue
          } else if (now >= b.busy) {
            if (r.fix(p.id, i)) fx.sync = true
            done()
            continue
          } else continue
        }
      } else {
        // Saboteur: cut the lights now and then, lock a room's doors once in a while.
        if (now >= r.sabAt && Math.random() < 0.004) {
          const rooms = m.stations.map(s => s.room)
          if (r.sabotage(p.id, r.broken ? 'doors' : 'lights', rooms[(Math.random() * rooms.length) | 0], now)) fx.sync = true
        }
        // Kill ready: shadow the nearest crewmate; strike only when nobody else alive could see it.
        if (now >= p.killAt) {
          const crew = living.filter(o => !r.saboteurs.has(o.id)).sort((a, c) => dist(p, a) - dist(p, c))
          const t = crew[0]
          if (t) {
            const range = r.settings.killRange + 1
            const witness = crew.some(o => o !== t && (sees(m, p, o, r.settings.saboteurVision) || sees(m, o, p, vision(o.id))))
            if (dist(p, t) <= range && !witness) {
              if (!r.kill(p.id, t.id, now)) {
                fx.killed.push([t.id, p.id])
                fx.sync = true
                const v = m.vents.findIndex(v => dist(v, p) <= REACH)
                if (v >= 0 && r.vent(p.id, v)) (b.busy = now + rand(800, 1500)), (fx.snap = true)
                else done()
                continue
              }
            }
            if (dist(p, t) > 1.5 && go(`hunt:${t.id}`, t, 1500)) continue
            if (dist(p, t) <= 1.5) continue // close enough: wait for the witness to go
          }
        }
      }
    } else if (sab && now >= r.sabAt && !r.broken && Math.random() < 0.004 && r.sabotage(p.id, 'lights', undefined, now)) fx.sync = true // a ghost saboteur still sabotages

    // Tasks (fake ones for saboteurs; ghosts finish theirs too): the nearest first. None outside during a flare.
    const todo = [...p.todo].filter(i => !b.skip.has(i) && !(r.broken?.kind === 'flare' && zone(m.stations[i]) === 'vacuum')).sort((a, c) => dist(p, m.stations[a]) - dist(p, m.stations[c]))
    const i = b.goal?.startsWith('task:') && todo.includes(+b.goal.slice(5)) ? +b.goal.slice(5) : todo[0]
    if (i !== undefined) {
      const s = m.stations[i]
      if (!arrived(s, 1.5)) {
        if (!go(`task:${i}`, s)) b.skip.add(i), done()
        continue
      }
      if (!b.busy) b.busy = now + rand(3000, 8000)
      else if (now >= b.busy) {
        if (r.task(p.id, i)) fx.sync = true
        done()
      }
      continue
    }
    // Nothing to do: drift about between the task panels.
    if (b.goal === 'wander' && b.path.length) {
      go('wander', b.path.at(-1)!)
      continue
    }
    if (!b.busy) b.busy = now + rand(2000, 6000)
    else if (now >= b.busy) {
      const s = m.stations[(Math.random() * m.stations.length) | 0]
      b.busy = 0
      b.goal = undefined
      go('wander', s)
    }
  }
  return fx
}
