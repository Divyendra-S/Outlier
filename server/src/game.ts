import {
  AIRLOCKS,
  BREACH_MS,
  COLORS,
  DEFAULTS,
  DOORS_MS,
  FLARE_COOLDOWN,
  FLARE_MS,
  LOCKOUT_MS,
  MAX_PLAYERS,
  MELTDOWN_MS,
  PRINT_CAP,
  REACH,
  RESULT_MS,
  SAB_COOLDOWN,
  SETTINGS,
  pack,
  saboteurCount,
  shuffle,
  type Body,
  type ClueClip,
  type ClueMove,
  type Death,
  type Meeting,
  type Move,
  type PlayerInfo,
  type Replay,
  type ReplayEvent,
  type RoomState,
  type Sabotage,
  type Settings,
} from '../../shared/types'
import { MAPS, breachRooms, carrying, chains, doorRooms, grid, isMap, type MapId } from '../../shared/maps'

interface Player {
  id: string
  name: string
  color: number
  x: number
  z: number
  yaw: number
  budget: number // metres this player may still move (token bucket for the speed cap)
  t: number // ms timestamp of the last budget refill
  alive: boolean
  todo: Set<number> // unfinished task stations (fake ones for saboteurs)
  killAt: number // ms timestamp when this saboteur's next kill is ready
  revealed: boolean // dead and everyone knows it (found at a meeting, or ejected)
  button: boolean // emergency meeting not used yet this round
  chatAt: number // ms timestamp of the last chat message (spam limit)
  vent?: number // hiding in this vent (saboteurs)
  voice: boolean // voice chat on
  cam: boolean // webcam on (VHS video meet)
  air: number // m off the floor, mid-hop (only for drawing them: the server keeps to the map's floor)
  suit: boolean // wearing a space suit (the moon); also only for drawing them. ponytail: trusted from the client, so a
  // hacked one survives a hull breach; check suits on the server (racks, airlocks) if that ever matters
  dealt: number // tasks dealt this round (a chain counts once): the task bar's share
  print?: { x: number; z: number; left: boolean } // where their last boot print is, and which foot made it
  bot?: boolean // run by the server (bots.ts)
}

const BURST = 1 // m; absorbs network jitter (bunched packets) without allowing real speed hacks
// m a client may report beyond what its budget allows before it's snapped back. Within it the server follows as far as
// the budget lets it and catches up as the budget refills. After a lag spike the packets queued up arrive together,
// faster than walking pace: without the leash a quarter-second hiccup snapped the player back (rubber-banding).
const LEASH = 4
const MAX_AIR = 3 // m: the highest a moon hop goes, with room to spare; more is a hacked client, drawn at this
const SLACK = 1.5 // m between centres beyond your aim reach: target size + the lag of server positions
const RANGE = REACH + SLACK
const FIRST_KILL = 10_000 // ms into the round
const CHAT_GAP = 500 // ms between one player's chat messages
const CLUE_SAMPLE_MS = 200 // 5 Hz movement sampling for overhead CCTV clues
const CLUE_WINDOW_MS = 30_000 // keep last 30 s of footage
const CLUE_SKIP_MS = 4_000 // corrupted tape skip duration
const CLUE_CAM_RADIUS = 14 // m around camera target
const spawnAt = (s: { x: number; z: number }, i: number) => ({ x: s.x + 2 * Math.cos((i * Math.PI) / 5), z: s.z + 2 * Math.sin((i * Math.PI) / 5) })
const PRINT_GAP = 0.7 // m between boot prints
const FOOT = 0.12 // m either side of the line you walk
export const REPLAY_STEP = 500 // ms of play between the replay's samples
export const BOT_NAMES = ['Ada', 'Kit', 'Rex', 'Ivy', 'Max', 'Zoe']

// One room's state. Pure (no sockets, time passed in) so it can be unit-tested.
export class Room {
  hostId = ''
  phase: RoomState['phase'] = 'lobby'
  map: MapId = 'cyberpunk'
  players = new Map<string, Player>()
  saboteurs = new Set<string>() // kept after they leave, so "every saboteur is gone" is checkable
  bodies: Body[] = []
  meeting?: { caller: string; body?: string; stage: Meeting['stage']; endAt: number; votes: Map<string, string>; ejected?: string }
  broken?: { kind: Sabotage; endAt: number; room?: string } // endAt: the deadline of a timed one (meltdown, flare, breach), Infinity for the others; room: the breach
  deaths: { id: string; cause: Death }[] = [] // flare and breach victims since the server last sent `killed` (index.ts drains it)
  // Boot prints on the regolith, [x, z, yaw, foot, …] (foot: 1 = left), the newest PRINT_CAP of them; `dropped` older ones are gone.
  prints: number[] = []
  dropped = 0
  // The round so far, for the replay; `replay` is set when it ends and kept till the next round starts.
  rec?: { players: Replay['players']; frames: number[]; events: ReplayEvent[]; clock: number; last: number }
  replay?: Replay
  holding = new Map<string, number>() // meltdown: player -> reactor panel they hold
  doors?: { room: string; endAt: number }
  sabAt = 0 // ms timestamp when the next sabotage is ready
  overAt = 0 // game over: ms timestamp when everyone goes back to the lobby
  winner: RoomState['winner']
  settings: Settings = { ...DEFAULTS }
  private clueFrames: { at: number; moves: ClueMove[] }[] = []
  private clueEvents: { at: number; x: number; z: number }[] = []
  private lastClueAt = 0
  clues: ClueClip[] = []

  constructor(
    public code: string,
    public minPlayers: number,
  ) {}

  get m() {
    return MAPS[this.map]
  }
  // Apart in 3D: someone on the deck right over your head is out of reach.
  private dist(a: { x: number; z: number }, b: { x: number; z: number }) {
    const { h } = grid(this.m)
    return Math.hypot(a.x - b.x, a.z - b.z, (h(a.x, a.z) ?? 0) - (h(b.x, b.z) ?? 0))
  }

  join(id: string, name: string, now: number): string | undefined {
    if (this.phase !== 'lobby') return 'That game has already started'
    if (this.players.size >= MAX_PLAYERS) return 'Room is full'
    const taken = new Set([...this.players.values()].map(p => p.color))
    const color = COLORS.findIndex((_, i) => !taken.has(i))
    name = name.trim().slice(0, 16) || 'Player'
    const p = { id, name, color, yaw: 0, budget: 0, t: now, alive: true, todo: new Set<number>(), killAt: 0, revealed: false, button: true, chatAt: 0, voice: false, cam: false, air: 0, suit: false, dealt: 0 }
    this.players.set(id, { ...p, ...spawnAt(this.m.spawn, this.players.size) })
    this.hostId ||= id
  }

  leave(id: string) {
    this.players.delete(id)
    if (this.hostId === id) this.hostId = [...this.players.values()].find(p => !p.bot)?.id ?? ''
  }
  get humans() {
    return [...this.players.values()].filter(p => !p.bot).length
  }

  setColor(id: string, color: number) {
    const p = this.players.get(id)
    if (!p || this.phase !== 'lobby' || !Number.isInteger(color) || color < 0 || color >= COLORS.length) return
    if (![...this.players.values()].some(o => o.color === color)) p.color = color
  }

  // Host, in the lobby. Everyone moves to the new map's table.
  setMap(id: string, map: unknown): boolean {
    if (id !== this.hostId || this.phase !== 'lobby' || !isMap(map)) return false
    this.map = map
    this.seat()
    return true
  }

  // Host, in the lobby. Unknown keys and non-numbers are ignored; numbers are clamped and snapped to the step.
  setSettings(id: string, s: unknown): boolean {
    if (id !== this.hostId || this.phase !== 'lobby' || typeof s !== 'object' || !s) return false
    for (const [k, [, , min, max, step]] of Object.entries(SETTINGS)) {
      const v = (s as Record<string, unknown>)[k]
      if (typeof v === 'number' && Number.isFinite(v)) this.settings[k as keyof Settings] = Math.min(max, Math.max(min, Math.round(v / step) * step))
    }
    return true
  }

  // Returns false if the move is rejected (a teleport or garbage); the caller snaps the client back. A move a little
  // too far is followed as far as the speed budget allows: the server's position never outruns the speed cap.
  move(id: string, x: number, z: number, yaw: number, now: number, air: unknown = 0, suit: unknown = false): boolean {
    const p = this.players.get(id)
    if (!p || this.phase === 'meeting' || p.vent !== undefined) return true // seated or in a vent: ignore moves (the client is frozen too)
    if (![x, z, yaw].every(Number.isFinite)) return false
    p.air = typeof air === 'number' && Number.isFinite(air) ? Math.min(Math.max(air, 0), MAX_AIR) : 0
    p.suit = suit === true
    p.budget = Math.min(p.budget + (this.settings.speed * 1.25 * (now - p.t)) / 1000, BURST)
    p.t = now
    const d = Math.hypot(x - p.x, z - p.z)
    if (d > p.budget + LEASH) return false
    const k = d > p.budget ? p.budget / d : 1
    Object.assign(p, { x: p.x + (x - p.x) * k, z: p.z + (z - p.z) * k, yaw, budget: p.budget - d * k })
    this.step(p)
    return true
  }

  // A boot print every PRINT_GAP m for the living out on the regolith, on the ground (a hop prints where it lands),
  // pointing the way they walked; left and right feet in turn. Every boot is the same: prints say where, not who.
  private step(p: Player) {
    const out = this.phase === 'playing' && p.alive && p.air < 0.05 && grid(this.m).at(Math.floor(p.x), Math.floor(p.z))?.zone === 'vacuum'
    if (!out) return void (p.print = undefined)
    const last = p.print
    if (!last) return void (p.print = { x: p.x, z: p.z, left: false }) // just stepped out: the next stride prints
    const dx = p.x - last.x, dz = p.z - last.z, d = Math.hypot(dx, dz)
    if (d < PRINT_GAP) return
    const left = !last.left, side = left ? -FOOT : FOOT // a step to the right of the line is the right foot
    const yaw = Math.atan2(-dx, -dz) // like the camera's: 0 faces -z
    const r = (v: number) => Math.round(v * 100) / 100
    this.prints.push(r(p.x - (dz / d) * side), r(p.z + (dx / d) * side), r(yaw), left ? 1 : 0)
    p.print = { x: p.x, z: p.z, left }
    if (this.prints.length > PRINT_CAP * 4) this.prints.splice(0, 4), this.dropped++
  }
  get printCount() {
    return this.dropped + this.prints.length / 4
  }

  start(id: string, now: number): string | undefined {
    if (id !== this.hostId) return 'Only the host can start'
    if (this.phase !== 'lobby') return 'Already started'
    const bots = Math.min(this.settings.bots, MAX_PLAYERS - this.players.size)
    if (this.players.size + bots < this.minPlayers) return `Need at least ${this.minPlayers} players`
    const taken = new Set([...this.players.values()].map(p => p.name))
    for (let i = 0, n = 0; n < bots; i++) {
      const name = BOT_NAMES[i % BOT_NAMES.length] + (i < BOT_NAMES.length ? '' : ` ${(i / BOT_NAMES.length) | 0}`)
      if (taken.has(name)) continue
      this.join(`bot:${n++}`, name, now)
      this.players.get(`bot:${n - 1}`)!.bot = true
    }
    this.phase = 'playing'
    const ids = shuffle([...this.players.keys()])
    this.saboteurs = new Set(ids.slice(0, saboteurCount(ids.length, this.settings.saboteurs)))
    this.respawn()
    // Deal the first station of chains only: one chain each if the map has any, single tasks for the rest.
    const links = chains(this.m)
    const heads = [...this.m.stations.keys()].filter(i => links[i]?.step === 0)
    const multi = heads.filter(i => links[i].steps > 1)
    const single = heads.filter(i => links[i].steps === 1)
    for (const p of this.players.values()) {
      const chain = multi.length ? [multi[(Math.random() * multi.length) | 0]] : []
      p.todo = new Set([...chain, ...shuffle([...single]).slice(0, this.settings.tasks - chain.length)])
      p.dealt = p.todo.size
      p.killAt = now + FIRST_KILL
    }
    this.sabAt = now + FIRST_KILL
    this.prints = []
    this.dropped = 0
    this.replay = undefined
    this.rec = { players: [...this.players.values()].map(p => ({ id: p.id, name: p.name, color: p.color, saboteur: this.saboteurs.has(p.id), ...(p.bot && { bot: true }) })), frames: [], events: [], clock: 0, last: now }
  }

  // The replay: everyone's position every REPLAY_STEP ms of play (meetings don't count), and what happened when.
  private record(now: number) {
    const r = this.rec
    if (!r) return
    if (this.phase === 'playing') {
      r.clock += now - r.last
      for (let n = r.frames.length / r.players.length; n * REPLAY_STEP <= r.clock; n++)
        for (const { id } of r.players) {
          const p = this.players.get(id)
          r.frames.push(p ? pack(p.x, p.z, !p.alive, p.vent !== undefined) : -1)
        }
    }
    r.last = now
  }
  log(kind: ReplayEvent['kind'], e: Omit<ReplayEvent, 't' | 'kind'> = {}) {
    this.rec?.events.push({ t: Math.round(this.rec.clock), kind, ...e })
  }

  // ponytail: no line-of-sight check (the server has no map geometry), so a hacked client
  // can kill through a thin wall within RANGE; send wall boxes to the server if that matters.
  kill(id: string, targetId: string, now: number): string | undefined {
    const a = this.players.get(id)
    const t = this.players.get(targetId)
    if (this.phase !== 'playing' || !a?.alive || !this.saboteurs.has(id)) return 'Not a living saboteur'
    if (!t?.alive || this.saboteurs.has(targetId)) return 'Bad target'
    if (now < a.killAt) return 'Kill not ready'
    if (a.vent !== undefined) return 'In a vent'
    if (this.dist(a, t) > this.settings.killRange + SLACK) return 'Too far'
    t.alive = false
    a.killAt = now + this.settings.killCooldown * 1000
    this.bodies.push({ id: t.id, x: t.x, z: t.z, color: t.color })
    this.clueEvents.push({ at: now, x: t.x, z: t.z })
    this.log('kill', { a: id, b: targetId, x: t.x, z: t.z })
  }

  // The station kills (a flare outside, a breached module): a body where they stood, and `killed` sent to them.
  private die(p: Player, cause: Death) {
    p.alive = false
    p.vent = undefined
    this.bodies.push({ id: p.id, x: p.x, z: p.z, color: p.color, cause })
    this.deaths.push({ id: p.id, cause })
    this.log('death', { b: p.id, x: p.x, z: p.z, what: cause })
  }

  // Report a body you're standing at, or (body null) press the emergency button at the table, once per round.
  callMeeting(id: string, body: string | null, now: number): string | undefined {
    const p = this.players.get(id)
    if (this.phase !== 'playing' || !p?.alive) return 'Not a living player'
    const found = this.bodies.find(b => b.id === body)
    if (body !== null && !found) return 'No such body'
    if (body === null && !p.button) return 'Emergency meeting already used'
    if (body === null && this.critical) return `Not during a ${this.broken!.kind === 'breach' ? 'hull breach' : this.broken!.kind === 'flare' ? 'solar flare' : 'meltdown'}`
    if (this.dist(p, found ?? this.m.spawn) > RANGE) return 'Too far'
    if (body === null) p.button = false
    this.record(now)
    this.recordClue(now, true)
    this.clues = this.buildClues(now)
    this.phase = 'meeting'
    this.meeting = { caller: id, body: found?.id, stage: 'discuss', endAt: now + this.settings.discuss * 1000, votes: new Map() }
    this.log('meeting', { a: id, b: found?.id })
    this.bodies = []
    this.doors = undefined
    if (this.critical) this.broken = undefined // a report stops a meltdown (everyone's seated inside: a flare or a breach too); lights and comms stay broken
    this.holding.clear()
    for (const o of this.players.values()) o.revealed ||= !o.alive // everyone learns who's dead
    this.seat()
  }

  // Living players vote once, during the vote stage. null = skip.
  vote(id: string, target: string | null): boolean {
    const m = this.meeting
    if (m?.stage !== 'vote' || !this.players.get(id)?.alive || m.votes.has(id)) return false
    if (target !== null && !this.players.get(target)?.alive) return false
    m.votes.set(id, target ?? '')
    return true
  }

  // A timed sabotage is running: no emergency meetings meanwhile.
  get critical() {
    return this.broken?.endAt !== undefined && this.broken.endAt < Infinity
  }

  // Moves a meeting through its stages, opens locked doors, runs out timed sabotages. Returns true when anything
  // changed (sync, then check for a win).
  tick(now: number): boolean {
    this.record(now)
    if (this.phase === 'playing') this.recordClue(now)
    if (this.doors && now >= this.doors.endAt) return (this.doors = undefined), true
    const b = this.broken
    if (this.phase === 'playing' && b && b.endAt <= now) {
      if (b.kind === 'meltdown') return true // checkWin ends the round
      // The flare hits everyone out on the regolith (an airlock is shelter); a breached module's air runs out on
      // whoever's in it without a suit.
      const { at } = grid(this.m)
      for (const p of this.players.values()) {
        const a = p.alive && p.vent === undefined && at(Math.floor(p.x), Math.floor(p.z))
        if (a && (b.kind === 'flare' ? a.zone === 'vacuum' : a.name === b.room && !p.suit)) this.die(p, b.kind as Death)
      }
      this.broken = undefined
      return true
    }
    const m = this.meeting
    if (!m) return false
    if (m.stage === 'discuss' && now >= m.endAt) Object.assign(m, { stage: 'vote', endAt: now + this.settings.vote * 1000 })
    else if (m.stage === 'vote' && (now >= m.endAt || [...this.players.values()].every(p => !p.alive || m.votes.has(p.id)))) {
      // Most votes is ejected; a tie or skip on top ejects nobody. Not voting counts for nothing.
      const count = new Map<string, number>()
      for (const t of m.votes.values()) count.set(t, (count.get(t) ?? 0) + 1)
      const [top, next] = [...count].sort((a, b) => b[1] - a[1])
      const out = top && top[1] !== next?.[1] ? this.players.get(top[0]) : undefined
      if (out) Object.assign(out, { alive: false, revealed: true })
      Object.assign(m, { stage: 'result', endAt: now + RESULT_MS, ejected: out?.id })
      this.log('eject', { b: out?.id })
    } else if (m.stage === 'result' && now >= m.endAt) {
      this.meeting = undefined
      this.clues = []
      this.phase = 'playing'
      if (this.rec) this.rec.last = now
      for (const p of this.players.values()) (p.killAt = now + this.settings.killCooldown * 1000), (p.cam = false)
    } else return false
    return true
  }

  // Meeting chat. The living talk to everyone; ghosts only to ghosts.
  // ponytail: no ghost chat between meetings; add a chat box to the in-game HUD if ghosts want it.
  chat(id: string, text: unknown, now: number): { to: string[]; text: string; ghost: boolean } | undefined {
    const p = this.players.get(id)
    const msg = String(text ?? '').trim().slice(0, 200)
    if (this.phase !== 'meeting' || !p || !msg || now - p.chatAt < CHAT_GAP) return
    p.chatAt = now
    const to = [...this.players.values()].filter(o => p.alive || !o.alive).map(o => o.id)
    return { to, text: msg, ghost: !p.alive }
  }

  // Saboteurs: hide in a vent you're standing on, hop to another vent of its group, or (null) climb out.
  vent(id: string, i: number | null, now = Date.now()): boolean {
    const p = this.players.get(id)
    if (this.phase !== 'playing' || !p?.alive || !this.saboteurs.has(id)) return false
    if (i === null) {
      const was = p.vent !== undefined
      if (was) this.log('vent', { a: id, x: p.x, z: p.z, what: 'out' })
      p.vent = undefined
      return was
    }
    const v = Number.isInteger(i) ? this.m.vents[i] : undefined
    const from = p.vent === undefined ? undefined : this.m.vents[p.vent]
    if (!v || i === p.vent || (from ? from.group !== v.group : this.dist(p, v) > RANGE)) return false
    Object.assign(p, { vent: i, x: v.x, z: v.z })
    this.clueEvents.push({ at: now, x: v.x, z: v.z })
    p.print = undefined
    this.log('vent', { a: id, x: v.x, z: v.z, what: from ? 'hop' : 'in' })
    return true
  }

  // Saboteurs (ghosts too) break one of the map's systems at a time, or lock a room's doors (on the Moon, or every
  // airlock: the lockout). One shared cooldown. A flare can't overlap a lockout either way: that'd be a sure kill.
  sabotage(id: string, kind: unknown, room: unknown, now: number): boolean {
    if (this.phase !== 'playing' || !this.players.has(id) || !this.saboteurs.has(id) || now < this.sabAt) return false
    const lockout = room === AIRLOCKS
    if (kind === 'doors') {
      if (!doorRooms(this.m).includes(room as string) || (lockout && this.broken?.kind === 'flare')) return false
      this.doors = { room: room as string, endAt: now + (lockout ? LOCKOUT_MS : DOORS_MS) }
      this.log('sabotage', { a: id, what: lockout ? 'lockout' : 'doors', room: room as string })
    } else {
      const k = kind as Sabotage
      if (this.broken || !this.m.sabotages.includes(k)) return false
      if (k === 'flare' && this.doors?.room === AIRLOCKS) return false
      if (k === 'breach' && !breachRooms(this.m).includes(room as string)) return false
      const ms = { meltdown: MELTDOWN_MS, flare: FLARE_MS, breach: BREACH_MS, lights: Infinity, comms: Infinity }[k]
      this.broken = { kind: k, endAt: now + ms, ...(k === 'breach' && { room: room as string }) }
      this.log('sabotage', { a: id, what: k, ...(k === 'breach' && { room: room as string }) })
    }
    this.sabAt = now + (kind === 'flare' ? FLARE_COOLDOWN : SAB_COOLDOWN)
    return true
  }

  // Living players fix the active sabotage at its panel. Meltdown: both panels held at the same time.
  // Returns true if anything changed (fixed, or a panel grabbed or let go).
  fix(id: string, panel: number | null): boolean {
    const p = this.players.get(id)
    const f = Number.isInteger(panel) ? this.m.fixes[panel!] : undefined
    const letGo = this.holding.delete(id)
    const b = this.broken
    if (this.phase !== 'playing' || !p?.alive || !f || f.kind !== b?.kind || (b.room && f.room !== b.room) || this.dist(p, f) > RANGE) return letGo
    if (f.kind === 'meltdown') {
      this.holding.set(id, panel!)
      if (this.held() < 2) return true
    }
    this.log('fix', { a: id, what: b.kind, room: b.room })
    this.broken = undefined
    this.holding.clear()
    return true
  }

  // Reactor panels held by living players still standing at them.
  private held(): number {
    const ok = [...this.holding].filter(([id, i]) => {
      const p = this.players.get(id)
      return p?.alive && this.dist(p, this.m.fixes[i]) <= RANGE
    })
    return new Set(ok.map(([, i]) => i)).size
  }

  // Ghosts can finish tasks too. Returns true if the task counted. A step of a chain deals you the next one in its
  // place: the task bar moves when the whole chain is done.
  task(id: string, i: number): boolean {
    const p = this.players.get(id)
    if (this.phase !== 'playing' || !p?.todo.has(i)) return false
    if (this.dist(p, this.m.stations[i]) > RANGE) return false
    p.todo.delete(i)
    const next = this.m.stations[i].next
    if (next !== undefined) p.todo.add(this.m.stations.findIndex(s => s.name === next))
    return true
  }

  // Crew progress; a crewmate who leaves takes their tasks out of the total.
  taskBar(): number {
    const crew = [...this.players.values()].filter(p => !this.saboteurs.has(p.id))
    const total = crew.reduce((n, p) => n + p.dealt, 0)
    const left = crew.reduce((n, p) => n + p.todo.size, 0)
    return total ? (total - left) / total : 0
  }

  // Call after anything that can end the round. Returns true if it just ended.
  checkWin(now = 0): boolean {
    if (this.phase !== 'playing') return false
    const alive = [...this.players.values()].filter(p => p.alive)
    const sabs = alive.filter(p => this.saboteurs.has(p.id)).length
    const meltdown = this.broken?.kind === 'meltdown' && this.broken.endAt <= now // only the reactor going up wins it: a flare or breach running out kills, and that's all
    if ((sabs && sabs >= alive.length - sabs) || meltdown) this.winner = 'saboteurs'
    else if (this.taskBar() === 1 || (this.saboteurs.size && !sabs)) this.winner = 'crew'
    if (!this.winner) return false
    this.record(now)
    this.phase = 'over'
    if (this.rec) this.replay = { map: this.map, winner: this.winner, step: REPLAY_STEP, players: this.rec.players, frames: this.rec.frames, events: this.rec.events }
    this.rec = undefined
    return true
  }

  reset() {
    this.phase = 'lobby'
    this.winner = undefined
    this.saboteurs.clear()
    this.bodies = []
    this.meeting = undefined
    this.broken = this.doors = undefined
    this.holding.clear()
    this.deaths = []
    this.prints = []
    this.dropped = 0
    this.rec = undefined
    for (const p of this.players.values()) if (p.bot) this.players.delete(p.id) // bots only play rounds
    this.respawn()
  }

  // Everyone to the ring of seats around the meeting table.
  private seat() {
    ;[...this.players.values()].forEach((p, i) => Object.assign(p, spawnAt(this.m.spawn, i), { budget: 0, vent: undefined }))
  }

  private respawn() {
    this.seat()
    this.clueFrames = []
    this.clueEvents = []
    this.clues = []
    this.lastClueAt = 0
    for (const p of this.players.values()) Object.assign(p, { alive: true, revealed: false, button: true, cam: false, todo: new Set(), dealt: 0, print: undefined, suit: false, air: 0 })
  }

  private recordClue(now: number, force = false) {
    if (!force && now - this.lastClueAt < CLUE_SAMPLE_MS) return
    this.lastClueAt = now
    const moves: ClueMove[] = [...this.players.values()]
      .filter(p => p.alive && p.vent === undefined)
      .map(p => [p.color, p.x, p.z, p.yaw, p.air, p.suit ? 1 : 0])
    this.clueFrames.push({ at: now, moves })
    const cutoff = now - CLUE_WINDOW_MS
    while (this.clueFrames.length && this.clueFrames[0].at < cutoff) this.clueFrames.shift()
    while (this.clueEvents.length && this.clueEvents[0].at < cutoff) this.clueEvents.shift()
  }

  private buildClues(now: number): ClueClip[] {
    if (this.clueFrames.length < 2 || !this.m.cams.length) return []
    const start = this.clueFrames[0].at
    const duration = Math.max(1000, now - start)
    const scored = this.m.cams.map((c, cam) => {
      let score = 0
      let hotAt = start + duration * 0.5
      let bestFrameScore = -1
      for (const f of this.clueFrames) {
        const near = f.moves.filter(([, x, z]) => Math.hypot(x - c.lx, z - c.lz) <= CLUE_CAM_RADIUS).length
        score += near
        if (near > bestFrameScore) {
          bestFrameScore = near
          hotAt = f.at
        }
      }
      for (const ev of this.clueEvents) {
        if (Math.hypot(ev.x - c.lx, ev.z - c.lz) <= CLUE_CAM_RADIUS) {
          score += 25
          hotAt = ev.at
        }
      }
      return { cam, score, hotAt }
    })
    scored.sort((a, b) => b.score - a.score)
    const picked = scored.filter(s => s.score > 0).slice(0, 2)
    if (!picked.length) picked.push(scored[0])

    return picked.map(({ cam, hotAt }, idx) => {
      const skips =
        duration >= 8_000
          ? (() => {
              const at = Math.round(Math.min(Math.max(hotAt - start - CLUE_SKIP_MS * 0.4, 2000), duration - CLUE_SKIP_MS - 1500))
              return [{ at, to: at + CLUE_SKIP_MS }]
            })()
          : []
      const frames = this.clueFrames
        .map(f => ({ t: Math.round(f.at - start), moves: f.moves }))
        .filter(f => !skips.some(s => f.t >= s.at && f.t < s.to))
      return { id: `clue-${idx + 1}`, cam, duration: Math.round(duration), frames, skips }
    })
  }

  // What one player is allowed to know.
  state(viewer: string, now: number): RoomState {
    const me = this.players.get(viewer)
    const over = this.phase === 'over'
    const seesRoles = over || this.saboteurs.has(viewer)
    const seesDead = over || me?.alive === false
    const m = this.meeting
    const result = m?.stage === 'result'
    const s = this.broken
    const players = [...this.players.values()].map(p => {
      const info: PlayerInfo = { id: p.id, name: p.name, color: p.color, voice: p.voice, cam: p.cam, ...(p.bot && { bot: true }) }
      if (seesRoles && this.saboteurs.has(p.id)) info.saboteur = true
      if ((seesDead || p === me || p.revealed) && !p.alive) info.dead = true
      return info
    })
    return {
      code: this.code,
      you: viewer,
      hostId: this.hostId,
      phase: this.phase,
      map: this.map,
      minPlayers: this.minPlayers,
      settings: this.settings,
      players,
      tasks: [...(me?.todo ?? [])],
      taskBar: this.taskBar(),
      bodies: this.bodies,
      killIn: Math.max(0, (me?.killAt ?? 0) - now),
      button: !!me?.button,
      meeting: m && {
        caller: m.caller,
        body: m.body,
        stage: m.stage,
        endIn: Math.max(0, m.endAt - now),
        voted: [...m.votes.keys()],
        ...(result && { votes: Object.fromEntries(m.votes), ejected: m.ejected, saboteur: this.settings.reveal ? this.saboteurs.has(m.ejected!) : undefined }),
      },
      sabotage: s && { kind: s.kind, ...(s.endAt < Infinity && { endIn: Math.max(0, s.endAt - now) }), ...(s.kind === 'meltdown' && { held: this.held() }), ...(s.room && { room: s.room }) },
      doors: this.doors && { room: this.doors.room, endIn: Math.max(0, this.doors.endAt - now) },
      sabIn: this.saboteurs.has(viewer) ? Math.max(0, this.sabAt - now) : 0,
      vent: me?.vent,
      winner: this.winner,
      clues: this.phase === 'meeting' ? this.clues : undefined,
      ...(over && { overIn: Math.max(0, this.overAt - now) }),
    }
  }

  // The living never see ghosts, or saboteurs hiding in vents.
  // ponytail: every living player is sent to everyone (wallhack-able); cull by distance if cheating matters.
  moves(withGhosts: boolean): Move[] {
    return [...this.players.values()].filter(p => withGhosts || (p.alive && p.vent === undefined)).map(p => [p.id, p.x, p.z, p.yaw, p.air, p.suit ? 1 : 0, (this.phase === 'playing' && carrying(this.m, p.todo)) || ''])
  }
}
