// Bots: server-run players that fill out a round, so one to three people can play or practise. They walk the map's
// 1 m grid (A*, the same walkable edges as maps.test.ts), do their tasks, fix what's broken, report bodies they see,
// and vote for whoever they saw near the victim. Saboteur bots shadow a crewmate and kill only unwitnessed, then vent
// away; now and then they cut the lights. Kept simple on purpose: bots fill space, people drive the game.
// Team tasks: a bot holds its key till its partner turns theirs; reads a code and pages it; enters the first code its
// partner pages it (digits anywhere in the message). A saboteur bot helps half the time; otherwise it stays away from
// its key, or pages and enters wrong codes. A crew bot left waiting a minute on a partner who never does their half
// suspects them: it presses the emergency button (if it still can) and votes them out. Riddles: a bot reads it and
// walks straight to the cache.
const STUCK = 90_000 // ms waiting on a partner before a crew bot suspects them
const AGAIN = 90_000 // ms after a meeting over it before an idle crew bot calls another, if the named one's still about
// They act through the Room's own methods (move, task, kill, vote…), so every rule and the speed cap hold for them too.
import { MAPS, STEP, grid, height, type GameMap } from '../../shared/maps'
import { CODE_LEN, REACH } from '../../shared/types'
import type { Room } from './game'

type P = { x: number; z: number }
type Brain = {
  path: P[] // waypoints still to walk
  goal?: string // what the path leads to ('task:3', 'body:id', 'fix:2', 'hunt:id', 'shelter', 'detour', 'wander')
  planned: number // ms timestamp of the last plan (a moving target is re-planned now and then)
  busy: number // ms timestamp: at a task (or in a vent) until then; 0 = not started
  hopped: boolean // in a vent: hopped once already
  last: number // ms timestamp of the last step
  pace: number // per-bot movement speed factor (variation so bots don't march in lockstep)
  pauseUntil: number // ms timestamp: brief human-like pause / reaction delay
  nextPause: number // ms timestamp: earliest time for next occasional mid-walk hesitation
  lookAt: number // ms timestamp: next idle look-around turn
  lookYaw: number // current idle facing angle
  detourEnd: number // ms timestamp: stop detouring and resume tasks
  vote?: number // ms timestamp to cast this meeting's vote
  suspect?: string // who they'll vote for
  skip: Set<number> // stations they couldn't find a way to
  wait: Map<number, number> // station -> ms timestamp: not before then (a key whose partner didn't come)
  paged: number // ms timestamp of the last page with the code (a reader pages it again now and then)
  tried?: string // the code last entered at the keypad: wait for another page
  coop: boolean // a saboteur bot this round: does its half of a team task (or right, at least)
  stuck?: number // ms timestamp since when its team task is all that's left and the partner hasn't done theirs
}
type Snap = { t: number; at: Map<string, P & { alive: boolean }> }
type Mind = { phase: Room['phase']; stage?: string; brains: Map<string, Brain>; history: Snap[]; bodies: Set<string>; accused?: string; accusedAt: number }
// snap: a meeting was called, so everyone's been seated and has to be told where. Nothing else: it pulls whoever's running
// back to where the server last heard they were.
export type Effects = { sync: boolean; snap: boolean; killed: [victim: string, by: string][]; pages: [to: string, from: string, text: string][] }

const minds = new WeakMap<Room, Mind>()
const WITNESS = 8 // m from the victim: who a bot remembers being there
const MEMORY = 10_000 // ms before a kill that a bot remembers
const DARK = 3 // m: crew vision with the lights out (main.ts VISION.dark)
const CLEAR = 25 // m: how far they make someone out where there's no fog (a map's `sight`)
const rand = (a: number, b: number) => a + Math.random() * (b - a)
const dist = (a: P, b: P) => Math.hypot(a.x - b.x, a.z - b.z)
// Pick among the top few nearest candidates with decaying weights (Brawl Stars-style: favors close, not purely greedy).
function pickWeighted<T>(items: T[]): T | undefined {
  if (!items.length) return
  const n = Math.min(3, items.length)
  const r = Math.random()
  if (n === 1 || r < 0.55) return items[0]
  if (n === 2 || r < 0.85) return items[1]
  return items[2]
}

// ---- Navigation ------------------------------------------------------------------------------------------------------
type Nav = { W: number; n: number; links: (c: number) => [number, number][]; cell: (p: P) => number; centre: (c: number) => P; walkable: (a: P, b: P) => boolean }
const navs = new WeakMap<GameMap, Nav>()
const nav = (m: GameMap) => navs.get(m) ?? navs.set(m, makeNav(m)).get(m)!
function makeNav(m: GameMap): Nav {
  const { W, D, at } = grid(m)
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
  return { W, n: W * D, links, cell, centre, walkable }
}
// Work out every map's links before anyone plays: done on a bot's first steps, it held up the whole server (every room on
// it) for a good part of a second, and everyone on screen froze and then jumped. A few ms at a time, once the server is
// listening: the deploy gives it 2 s to answer, and this takes longer than that on the live one.
export async function warm() {
  let since = performance.now()
  const rest = async () => {
    if (performance.now() - since < 5) return
    await new Promise(r => setImmediate(r))
    since = performance.now()
  }
  for (const m of Object.values(MAPS)) {
    const { n, W, links } = nav(m), { at } = grid(m)
    for (let c = 0; c < n; c++) {
      if (at(c % W, (c / W) | 0)) links(c)
      if (c % 50 === 0) await rest()
    }
    for (const s of m.stations) route(m, m.spawn, s), await rest()
  }
}

// The cell a point is on: its own, or, for a point just off the grid (a floor's edge: a cell is in only if its middle
// is, so someone can stand where no cell is), the nearest cell within 2 m that is.
function anchor(m: GameMap, p: P) {
  const { at } = grid(m), { cell } = nav(m)
  const x0 = Math.floor(p.x), z0 = Math.floor(p.z)
  if (at(x0, z0)) return cell(p)
  let best: number | undefined, d = Infinity
  for (let z = z0 - 2; z <= z0 + 2; z++)
    for (let x = x0 - 2; x <= x0 + 2; x++) {
      const e = dist(p, { x: x + 0.5, z: z + 0.5 })
      if (at(x, z) && e < d) (d = e), (best = cell({ x: x + 0.5, z: z + 0.5 }))
    }
  return best
}

const AHEAD = 40 // cells: how far along the way to look for a spot to walk straight to
// The way from a to b: cell centres, then straightened (a waypoint is dropped wherever you can walk straight past it).
// The search's notes are kept in arrays shared by all searches (a cell's are only good if `of` has this search's number):
// on the town's 11,000 cells, a fresh Map for each search was most of its cost.
let g = new Float64Array(0), from = new Int32Array(0), of = new Int32Array(0), search = 0
function route(m: GameMap, a: P, b: P): P[] | undefined {
  const { W, n, links, cell, centre, walkable } = nav(m)
  const start = anchor(m, a), goal = anchor(m, b)
  if (start === undefined || goal === undefined) return
  if (n > of.length) (g = new Float64Array(n)), (from = new Int32Array(n)), (of = new Int32Array(n))
  const now = ++search
  ;(g[start] = 0), (of[start] = now)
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
      const d = g[c] + cost
      if (of[to] === now && d >= g[to]) continue
      ;(g[to] = d), (from[to] = c), (of[to] = now)
      const dx = (to % W) + 0.5 - b.x, dz = ((to / W) | 0) + 0.5 - b.z
      push([d + Math.sqrt(dx * dx + dz * dz), to])
    }
  }
  if (of[goal] !== now) return
  const cells: P[] = []
  for (let c = goal; c !== start; c = from[c]) cells.unshift(centre(c))
  if (start !== cell(a)) cells.unshift(centre(start)) // off the grid: step onto it first
  const path = [...cells.slice(0, -1), b]
  const out: P[] = []
  for (let i = -1, here = a; i < path.length - 1; ) {
    let j = Math.min(path.length - 1, i + AHEAD)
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
  const fx: Effects = { sync: false, snap: false, killed: [], pages: [] }
  const bots = [...r.players.values()].filter(p => p.bot)
  if (!bots.length) return fx
  let mind = minds.get(r)
  if (!mind) minds.set(r, (mind = { phase: r.phase, brains: new Map(), history: [], bodies: new Set(), accusedAt: 0 }))
  const brain = (id: string) =>
    mind.brains.get(id) ??
    mind.brains
      .set(id, {
        path: [],
        planned: 0,
        busy: 0,
        hopped: false,
        last: now,
        pace: rand(0.84, 0.96),
        pauseUntil: 0,
        nextPause: now + rand(5000, 14000),
        lookAt: now + rand(1000, 3000),
        lookYaw: rand(-Math.PI, Math.PI),
        detourEnd: 0,
        skip: new Set(),
        wait: new Map(),
        paged: 0,
        coop: Math.random() < 0.5,
      })
      .get(id)!
  const stage = r.meeting?.stage
  if (r.phase !== mind.phase || stage !== mind.stage) {
    // Everyone's been moved (seated, or a new round): start every plan afresh. A new round forgets everything.
    if (r.phase === 'playing' && mind.phase !== 'meeting') (mind.history = []), mind.bodies.clear(), mind.brains.clear(), (mind.accused = undefined)
    for (const b of mind.brains.values()) Object.assign(b, { path: [], goal: undefined, busy: 0, hopped: false, last: now, pauseUntil: 0, detourEnd: 0 })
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
      // No suspect of its own: a crew bot mostly goes along with whoever was named for not doing their team task.
      if (!b.suspect && !r.saboteurs.has(p.id) && mind.accused !== p.id && Math.random() < 0.75) b.suspect = mind.accused
      const s = b.suspect && r.players.get(b.suspect)?.alive ? b.suspect : null
      if (r.vote(p.id, s)) fx.sync = true
    }
    return fx
  }
  if (r.phase !== 'playing') return fx
  const m = r.m
  const { at } = grid(m)
  const zone = (p: P) => at(Math.floor(p.x), Math.floor(p.z))?.zone
  const vision = (id: string) => (r.broken?.kind === 'lights' && !r.saboteurs.has(id) ? DARK : m.sight ? CLEAR : r.saboteurs.has(id) ? r.settings.saboteurVision : r.settings.crewVision)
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

  // Who fixes what: the nearest living crew bot takes each panel of the broken system (both, for a meltdown); one already
  // on its way keeps it (two walking side by side would otherwise swap it every step, and neither get anywhere).
  const fixer = new Map<string, number>()
  const broken = r.broken
  if (broken && broken.kind !== 'flare') {
    const crew = bots.filter(p => p.alive && !r.saboteurs.has(p.id))
    m.fixes.forEach((f, i) => {
      if (f.kind !== broken.kind || (broken.room && f.room !== broken.room) || broken.done?.has(i)) return
      const free = crew.filter(p => !fixer.has(p.id)).sort((a, b) => dist(a, f) - dist(b, f))
      const who = free.find(p => mind.brains.get(p.id)?.goal === `fix:${i}`) ?? free[0]
      if (who) fixer.set(who.id, i)
    })
  }

  for (const p of bots) {
    const b = brain(p.id)
    const dt = Math.min(250, Math.max(0, now - b.last))
    b.last = now
    const sab = r.saboteurs.has(p.id)
    // Walk the path one tick's worth, with per-bot pace variation and occasional brief hesitations.
    const go = (goal: string, to: P, every = Infinity) => {
      const urgent = goal.startsWith('body:') || goal.startsWith('fix:') || goal.startsWith('hunt:') || goal === 'shelter'
      if (b.goal !== goal || now - b.planned > every) {
        const path = route(m, p, to)
        if (b.goal !== goal) {
          b.busy = 0
          if (goal.startsWith('fix:')) b.pauseUntil = now + rand(350, 1100) // human reaction delay to a sabotage
        }
        b.goal = goal
        b.planned = now
        b.path = path ?? []
        if (!path) return false
      }
      if (now < b.pauseUntil) {
        if (now >= b.lookAt) {
          b.lookYaw += rand(-1.1, 1.1)
          b.lookAt = now + rand(700, 1800)
          const z0 = zone(p)
          r.move(p.id, p.x, p.z, b.lookYaw, now, 0, z0 === 'lock' || z0 === 'vacuum')
        }
        return true
      }
      if (!urgent && b.path.length && now >= b.nextPause) {
        b.nextPause = now + rand(6500, 15000)
        if (Math.random() < 0.45) {
          b.pauseUntil = now + rand(350, 900)
          b.lookYaw = p.yaw
          b.lookAt = now + rand(300, 700)
          return true
        }
      }
      let left = (r.settings.speed * b.pace * dt) / 1000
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
    const done = (mayDetour = false) => {
      Object.assign(b, { goal: undefined, path: [], busy: 0 })
      b.pauseUntil = now + rand(400, 1200)
      b.lookYaw = p.yaw
      b.lookAt = now + rand(350, 900)
      if (mayDetour && p.alive && p.todo.size > 0 && !r.broken && Math.random() < 0.25) {
        const s = m.stations[(Math.random() * m.stations.length) | 0]
        if (s) {
          b.detourEnd = now + rand(2500, 5500)
          go('detour', s)
        }
      }
    }

    // In a vent: one hop along it, then climb out.
    if (p.vent !== undefined) {
      if (now < b.busy) continue
      const ring = m.vents.flatMap((_, i) => (i !== p.vent ? [i] : []))
      if (!b.hopped && ring.length) r.vent(p.id, ring[(Math.random() * ring.length) | 0]), (b.hopped = true), (b.busy = now + rand(800, 1600))
      else r.vent(p.id, null), (b.hopped = false), done()
      fx.sync = true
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
        // A body in sight: walk up to it and report it (once on the way, see it through: a corner can hide it a step later).
        const body = r.bodies.find(x => b.goal === `body:${x.id}`) ?? r.bodies.find(x => sees(m, p, x, vision(p.id)))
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
            const witness = crew.some(o => o !== t && (sees(m, p, o, vision(p.id)) || sees(m, o, p, vision(o.id))))
            if (dist(p, t) <= range && !witness) {
              if (!r.kill(p.id, t.id, now)) {
                fx.killed.push([t.id, p.id])
                fx.sync = true
                const v = m.vents.findIndex(v => dist(v, p) <= REACH)
                if (v >= 0 && r.vent(p.id, v)) b.busy = now + rand(800, 1500)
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

    // A reader whose partner hasn't entered the code yet pages it again now and then.
    const duo = r.duoOf(p.id)
    const helps = !sab || b.coop
    const code = (wrong: boolean) => (wrong ? duo!.code.map(c => 1 + ((c + (Math.random() * 8) | 0) % 9)) : duo!.code).join(' ')
    const page = (text: string) => {
      const sent = r.page(p.id, text, now)
      if (typeof sent !== 'string') fx.pages.push([sent.to, p.id, sent.text]), (b.paged = now)
    }
    if (duo?.kind === 'code' && duo.a === p.id && duo.read && p.alive && now - b.paged > 30_000) page(`Code: ${code(!helps)}`)
    // The code to enter at my keypad: shown on it if the reader's gone, else the first digits in my partner's last page.
    const entry = () => {
      if (duo?.kind !== 'code' || duo.b !== p.id) return
      if (r.gone(duo.a)) return duo.code
      const digits = p.inbox?.match(/[1-9]/g)
      const got = digits && digits.length >= CODE_LEN ? digits.slice(0, CODE_LEN).map(Number) : undefined
      return got && got.join('') !== b.tried ? got : undefined
    }
    // All that's left is a team task the partner hasn't done (and any it can't get to): after a while, suspect them and
    // call everyone together; most of the other crew bots take its word for it.
    const mine = duo && (duo.a === p.id ? duo.sa : duo.sb)
    if (!sab && p.alive && duo && mine !== undefined && p.todo.has(mine) && [...p.todo].every(i => i === mine || b.skip.has(i))) {
      b.stuck ??= now
      const partner = duo.a === p.id ? duo.b : duo.a
      if (now - b.stuck >= STUCK) {
        b.suspect = partner
        if (p.button && !r.critical && now >= r.meetAt) {
          if (r.keys.has(p.id)) r.hold(p.id, null, now), (fx.sync = true)
          if (dist(p, m.spawn) > REACH) go('button', m.spawn)
          else if (!r.callMeeting(p.id, null, now)) (fx.sync = fx.snap = true), (mind.accused = partner), (mind.accusedAt = now)
          continue
        }
      }
    } else b.stuck = undefined
    // Done with everything, and someone was named and is still about: call it again (once per bot).
    const named = mind.accused ? r.players.get(mind.accused) : undefined
    if (!sab && p.alive && !p.todo.size && named?.alive && p.button && !r.critical && now >= r.meetAt && now - mind.accusedAt > AGAIN) {
      if (dist(p, m.spawn) > REACH) go('button', m.spawn)
      else if (!r.callMeeting(p.id, null, now)) (fx.sync = fx.snap = true), (mind.accusedAt = now)
      continue
    }
    // Where each task is done now: its station; a riddle's cache once read; nowhere for a half that's waiting on the partner.
    const where = (i: number): P | undefined => {
      const s = m.stations[i]
      if (b.skip.has(i) || (b.wait.get(i) ?? 0) > now || (r.broken?.kind === 'flare' && zone(s) === 'vacuum')) return
      if (s.game === 'riddle' && p.hunt?.station === i) return p.hunt
      if (s.game === 'keypad' && !entry()) return
      if (s.game === 'readout' && duo?.read && !r.gone(duo.b)) return
      if (s.game === 'key' && !helps) return
      return s
    }
    // Occasional between-task detour: roam partway toward a random room before picking the next task.
    if (b.goal === 'detour') {
      if (now < b.detourEnd && b.path.length && !r.broken) {
        go('detour', b.path.at(-1)!)
        continue
      }
      done(false)
    }
    // Tasks (fake ones for saboteurs; ghosts finish theirs too): team halves first, then weighted random among nearest.
    // A team half is never left to chance: its partner is waiting on it, and one left waiting long enough (STUCK) calls a
    // meeting on this bot and votes it out.
    const half = (i: number) => (m.stations[i].duo ? 0 : 1)
    const todo = [...p.todo].filter(i => where(i)).sort((a, c) => half(a) - half(c) || dist(p, where(a)!) - dist(p, where(c)!))
    const i = b.goal?.startsWith('task:') && todo.includes(+b.goal.slice(5)) ? +b.goal.slice(5) : todo.length && !half(todo[0]) ? todo[0] : pickWeighted(todo)
    if (i !== undefined) {
      const s = m.stations[i], to = where(i)!
      if (!arrived(to, 1.5)) {
        if (r.keys.has(p.id)) r.hold(p.id, null, now), (fx.sync = true)
        if (!go(`task:${i}`, to)) b.skip.add(i), done()
        continue
      }
      if (s.game === 'key') {
        // Hold it till the partner turns theirs (the duo's done and it leaves the list), or give up for a while.
        if (!r.keys.has(p.id)) {
          if (r.hold(p.id, i, now)) fx.sync = true
          b.busy = now + 45_000
        } else if (now >= b.busy && p.todo.size > 1) {
          if (r.hold(p.id, null, now)) fx.sync = true
          b.wait.set(i, now + rand(20_000, 40_000))
          done()
        }
        continue
      }
      if (!b.busy) b.busy = now + (s.game === 'riddle' && p.hunt ? rand(600, 1500) : rand(3000, 8000))
      else if (now >= b.busy) {
        if (s.game === 'readout') {
          if (r.read(p.id, i)) fx.sync = true
          if (r.duoOf(p.id)?.read) page(`Code: ${code(!helps)}`)
        } else if (s.game === 'keypad') {
          const c = entry()!
          b.tried = c.join('')
          if (r.enter(p.id, i, helps ? c : c.map(d => (d % 9) + 1), now)) fx.sync = true // a saboteur bot not helping enters it wrong, once
          if (!helps) b.skip.add(i)
        } else if (s.game === 'riddle' && p.hunt?.station !== i) {
          if (r.read(p.id, i)) fx.sync = true
        } else if (r.task(p.id, i)) fx.sync = true
        done(true)
      }
      continue
    }
    if (r.keys.has(p.id)) r.hold(p.id, null, now), (fx.sync = true)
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
