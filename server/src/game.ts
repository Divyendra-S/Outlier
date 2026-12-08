import {
  AIRLOCKS,
  BREACH_MS,
  CODE_LEN,
  COLORS,
  PICKABLE,
  DEFAULTS,
  DISGUISE_MS,
  DOORS_MS,
  INTRO_MS,
  FLARE_COOLDOWN,
  FLARE_MS,
  GUARD_COOLDOWN,
  GUARD_MS,
  HACK_MS,
  JESTER_FROM,
  KEY_MS,
  LOCKOUT_MS,
  MAX_PLAYERS,
  MELTDOWN_MS,
  PAGE_LEN,
  LIVE_MS,
  PING_MS,
  PRINT_CAP,
  REACH,
  RESULT_MS,
  SAB_COOLDOWN,
  SETTINGS,
  SPRINT,
  TRAIL_MS,
  WARN_MS,
  pack,
  saboteurCount,
  shuffle,
  suspects,
  type Body,
  type ClueClip,
  type ClueMove,
  type Death,
  type DuoView,
  type Hunt,
  type Meeting,
  type Move,
  type PlayerInfo,
  type Replay,
  type Role,
  type ReplayEvent,
  type RoomState,
  type Sabotage,
  type Settings,
} from '../../shared/types'
import { MAPS, breachRooms, carrying, chains, doorRooms, duos, grid, isMap, type MapId } from '../../shared/maps'

interface Player {
  id: string
  name: string
  color: number
  skin: number // index into SKINS
  x: number
  z: number
  past: number[] // where they've been lately, as ms, x, z (the last REWIND ms of moves): a kill reaches back to it
  yaw: number
  budget: number // metres this player may still move (token bucket for the speed cap)
  t: number // ms timestamp of the last budget refill
  settle?: number // just put somewhere by the server: until this ms timestamp, or till they're there, old packets are ignored
  alive: boolean
  todo: Set<number> // unfinished task stations (fake ones for saboteurs)
  killAt: number // ms timestamp when this saboteur's next kill is ready
  revealed: boolean // dead and everyone knows it (found at a meeting, or ejected)
  button: boolean // emergency meeting not used yet this round
  buttons?: number // emergency meetings left this match
  chatAt: number // ms timestamp of the last chat message (spam limit)
  vent?: number // hiding in this vent (saboteurs)
  voice: boolean // voice chat on
  cam: boolean // webcam on (VHS video meet)
  air: number // m off the floor, mid-jump (only for drawing them: the server keeps to the map's floor)
  suit: boolean // wearing a space suit (the moon); also only for drawing them. ponytail: trusted from the client, so a
  // hacked one survives a hull breach; check suits on the server (racks, airlocks) if that ever matters
  dealt: number // tasks dealt this round (a chain counts once): the task bar's share
  print?: { x: number; z: number; left: boolean } // where their last boot print is, and which foot made it
  bot?: boolean // run by the server (bots.ts)
  hunt?: Hunt // a riddle they've read: its cache is at hunt.x, hunt.z
  inbox?: string // the last page from their duo partner (bots read the code off it)
  pageAt: number // ms timestamp of their last page (spam limit)
  enterAt: number // ms timestamp of their last try at a keypad
  role?: Role
  shot?: boolean // the sheriff's shot is spent
  shield?: string // the medic's: who they shield ('' = it saved someone; undefined = ready, after each meeting)
  disguise?: { as: string; endAt: number } // a saboteur in someone else's look
  examined?: boolean // the detective has read a body since the last meeting
  clue?: string[] // the detective's last reading; the medic: who tried to kill them
  guard?: number // the medic: on guard till this ms timestamp
  hack?: number // the hacker: ms on the cameras banked
  hackEnd?: number // the hacker: watching till this ms timestamp
  exposeAt?: number // a saboteur: shown to everyone at this ms timestamp, unless they kill first
  dry: number // rounds since they were last a saboteur (the draw favours a long wait)
  plain: number // rounds since they last had a role
}
// Two players, one task: a key at each station (both held at once for KEY_MS), or a code read at one (a, sa) and entered
// at the other (b, sb). Their halves leave both lists when it's done.
type Duo = { kind: 'key' | 'code'; a: string; b: string; sa: number; sb: number; code: number[]; read: boolean; wrong: number; done: boolean }

// How far someone may move at once, and how far from where the server has them they may say they are, as seconds of
// running at the host's speed (so a run is given as much room as a walk). One packet lost between here and a far server
// holds up the rest for half a second or more, and then they all arrive together.
const BURST = 0.6
const LEASH = 2 // s; within it the server follows at the speed cap and catches up; beyond it they're put back
const SETTLE = 1500 // ms after we move someone that packets sent before they heard of it are ignored, not answered with another
const MAX_AIR = 3 // m: the highest a moon hop goes, with room to spare; more is a hacked client, drawn at this
const SLACK = 1.5 // m between centres beyond your aim reach: target size + the lag of server positions
const RANGE = REACH + SLACK
const REWIND = 500 // ms: a killer sees the others this far behind the server (drawn 130 ms back, plus the trip both ways)
const FIRST_KILL = 10_000 // ms into the round
const CHAT_GAP = 500 // ms between one player's chat messages
const PAGE_GAP = 1200 // ms between one player's pages
const ENTER_GAP = 1500 // ms between tries at a keypad: no guessing the code
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]]
const LIVE_STEP = 250 // ms between updates of an idle saboteur's live spot (each one a sync for everyone)
const CLUE_SAMPLE_MS = 200 // 5 Hz movement sampling for overhead CCTV clues
const CLUE_WINDOW_MS = 30_000 // keep last 30 s of footage
const CLUE_SKIP_MS = 4_000 // corrupted tape skip duration
const CLUE_CAM_RADIUS = 14 // m around camera target
const spawnAt = (s: { x: number; z: number }, i: number) => ({ x: s.x + 2 * Math.cos((i * Math.PI) / 5), z: s.z + 2 * Math.sin((i * Math.PI) / 5) })
const PRINT_GAP = 0.7 // m between boot prints
const FOOT = 0.12 // m either side of the line you walk
export const REPLAY_STEP = 500 // ms of play between the replay's samples
export const BOT_NAMES = ['Ada', 'Kit', 'Rex', 'Ivy', 'Max', 'Zoe']
// n of ids, drawn one at a time in proportion to (rounds waited + 1)²: whoever had it last round is the least likely to
// again, and nobody waits long. (Among Us draws flat, so the same person can get it round after round.)
function draw(ids: string[], waited: (id: string) => number, n: number) {
  const pool = [...ids], out: string[] = []
  const w = (id: string) => (waited(id) + 1) ** 2
  while (out.length < n && pool.length) {
    let r = Math.random() * pool.reduce((s, id) => s + w(id), 0)
    const i = pool.findIndex(id => (r -= w(id)) < 0)
    out.push(...pool.splice(i < 0 ? pool.length - 1 : i, 1))
  }
  return out
}

// One room's state. Pure (no sockets, time passed in) so it can be unit-tested.
export class Room {
  hostId = ''
  isPublic = true
  phase: RoomState['phase'] = 'lobby'
  map: MapId = 'town' // Hollowmere till the host picks another
  players = new Map<string, Player>()
  saboteurs = new Set<string>() // kept after they leave, so "every saboteur is gone" is checkable
  bodies: Body[] = []
  meeting?: { caller: string; body?: string; stage: Meeting['stage']; endAt: number; votes: Map<string, string>; ejected?: string }
  broken?: { kind: Sabotage; endAt: number; room?: string; done?: Set<number> } // endAt: the deadline of a timed one (meltdown, flare, breach, flood), Infinity for the others; room: the breach; done: the flood's sluices opened
  deaths: { id: string; cause: Death; by?: string }[] = [] // flare, breach and sheriff's victims since the server last sent `killed` (index.ts drains it)
  notes: [to: string, title: string, text: string][] = [] // a word for one player (index.ts drains it)
  private trails = new Map<string, { at: number; by: string }>() // a saboteur's kill: body id -> when, and whose look the killer wore
  // Boot prints on the regolith, [x, z, yaw, foot, …] (foot: 1 = left), the newest PRINT_CAP of them; `dropped` older ones are gone.
  prints: number[] = []
  dropped = 0
  // The round so far, for the replay; `replay` is set when it ends and kept till the next round starts.
  rec?: { players: Replay['players']; frames: number[]; events: ReplayEvent[]; clock: number; last: number }
  replay?: Replay
  holding = new Map<string, number>() // meltdown: player -> reactor panel they hold
  doors?: { room: string; endAt: number }
  sabAt = 0 // ms timestamp when the next sabotage is ready
  meetAt = 0 // ms timestamp when the emergency button is next ready
  introAt = 0 // ms timestamp when the opening cutscene ends (a story map)
  overAt = 0 // game over: ms timestamp when everyone goes back to the lobby
  winner: RoomState['winner']
  settings: Settings = { ...DEFAULTS }
  private clueFrames: { at: number; moves: ClueMove[] }[] = []
  private clueEvents: { at: number; x: number; z: number; kind: 'kill' | 'vent' | 'fix' }[] = []
  private lastClueAt = 0
  clues: ClueClip[] = []
  duos: Duo[] = []
  keys = new Map<string, { i: number; at: number }>() // duo keys being held: player -> station, since when
  radio?: { stage: 1 | 2; peers: string[]; freq?: number[]; tuned: Set<string>; deaf?: string; tx?: string } // jungle radio channel
  surgeAt = 0 // undercity: ms timestamp when the 30 s grid surge ends
  preCoolAt = 0 // selene: ms timestamp until pre-cool notice expires
  fxs: { station: number; by: string }[] = [] // visual tasks the crew just finished, for everyone to see (index.ts drains it)
  pings: { x: number; z: number; endAt: number; live?: { id: string; until: number; at: number } }[] = [] // idle saboteurs shown: followed while live, then where they were last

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
  // In kill range now, or anywhere they've been in the last REWIND ms: that's where the killer's screen shows them, and
  // a runner is metres on by the time the key press gets here.
  private inReach(a: Player, t: Player, now: number) {
    const r = this.settings.killRange + SLACK
    if (this.dist(a, t) <= r) return true
    for (let i = 0; i < t.past.length; i += 3) if (now - t.past[i] <= REWIND && this.dist(a, { x: t.past[i + 1], z: t.past[i + 2] }) <= r) return true
    return false
  }

  join(id: string, name: string, now: number): string | undefined {
    if (this.phase !== 'lobby') return 'That game has already started'
    if (this.players.size >= MAX_PLAYERS) return 'Room is full'
    const taken = new Set([...this.players.values()].map(p => p.color))
    const color = COLORS.findIndex((_, i) => !taken.has(i))
    name = name.trim().slice(0, 16) || 'Player'
    const p = { id, name, color, skin: PICKABLE[0], past: [], yaw: 0, budget: 0, t: now, alive: true, todo: new Set<number>(), killAt: 0, revealed: false, button: true, chatAt: 0, voice: false, cam: false, air: 0, suit: false, dealt: 0, pageAt: -Infinity, enterAt: -Infinity, dry: 0, plain: 0 }
    this.players.set(id, { ...p, ...spawnAt(this.m.spawn, this.players.size) })
    this.hostId ||= id
  }

  leave(id: string) {
    this.players.delete(id)
    if (this.hostId === id) this.hostId = [...this.players.values()].find(p => !p.bot)?.id ?? ''
  }

  kick(by: string, target: string): boolean {
    if (by !== this.hostId || by === target || !this.players.has(target)) return false
    this.leave(target)
    return true
  }
  get humans() {
    return [...this.players.values()].filter(p => !p.bot).length
  }

  setColor(id: string, color: number) {
    const p = this.players.get(id)
    if (!p || this.phase !== 'lobby' || !Number.isInteger(color) || color < 0 || color >= COLORS.length) return
    if (![...this.players.values()].some(o => o.color === color)) p.color = color
  }
  setSkin(id: string, skin: number) {
    const p = this.players.get(id)
    if (p && this.phase === 'lobby' && PICKABLE.includes(skin)) p.skin = skin
  }

  // Host, in the lobby. Everyone moves to the new map's table.
  setMap(id: string, map: unknown): boolean {
    if (id !== this.hostId || this.phase !== 'lobby' || !isMap(map)) return false
    this.map = map
    this.seat()
    return true
  }

  // Host: list or unlist the room on the homepage.
  setPublic(id: string, on: unknown): boolean {
    if (id !== this.hostId || typeof on !== 'boolean' || this.isPublic === on) return false
    this.isPublic = on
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
    if (!p || this.phase === 'meeting' || p.vent !== undefined || now < this.introAt) return true // seated, in a vent or the cutscene: ignore moves (the client is frozen too)
    if (![x, z, yaw].every(Number.isFinite)) return false
    p.air = typeof air === 'number' && Number.isFinite(air) ? Math.min(Math.max(air, 0), MAX_AIR) : 0
    p.suit = suit === true
    const run = this.settings.speed * SPRINT // m/s
    p.budget = Math.min(p.budget + (run * 1.25 * (now - p.t)) / 1000, run * BURST)
    p.t = now
    const d = Math.hypot(x - p.x, z - p.z)
    if (p.settle !== undefined) {
      if (d > 1 && now < p.settle) return true
      p.settle = undefined
    }
    if (d > p.budget + run * LEASH) return false
    const k = d > p.budget ? p.budget / d : 1
    Object.assign(p, { x: p.x + (x - p.x) * k, z: p.z + (z - p.z) * k, yaw, budget: p.budget - d * k })
    p.past.push(now, p.x, p.z)
    while (now - p.past[0] > REWIND) p.past.splice(0, 3)
    this.step(p)
    return true
  }

  // They're being told where they now are: what they send till they've heard is from before.
  placed(id: string, now: number) {
    const p = this.players.get(id)
    if (p) p.settle = now + SETTLE
    return p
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
      Object.assign(this.players.get(`bot:${n - 1}`)!, { bot: true, skin: PICKABLE[(Math.random() * PICKABLE.length) | 0] })
    }
    this.phase = 'playing'
    // Only human players can be saboteurs (bots are always crew); then the host's roles, a crewmate each (the jester
    // in a big enough room), always leaving one crewmate with none. A bot never uses its role.
    const ids = shuffle([...this.players.keys()])
    const P = (id: string) => this.players.get(id)!
    const humans = ids.filter(id => !P(id).bot)
    this.saboteurs = new Set(draw(humans, id => P(id).dry, Math.min(humans.length, saboteurCount(ids.length, this.settings.saboteurs))))
    this.respawn()
    const roles = shuffle((['sheriff', 'medic', 'detective', 'hacker', 'jester'] as const).filter(k => this.settings[k] && (k !== 'jester' || ids.length >= JESTER_FROM)))
    const crew = ids.filter(id => !this.saboteurs.has(id))
    draw(crew, id => P(id).plain, Math.min(roles.length, crew.length - 1)).forEach((id, i) => (P(id).role = roles[i]))
    for (const p of this.players.values()) (p.dry = this.saboteurs.has(p.id) ? 0 : p.dry + 1), (p.plain = p.role ? 0 : p.plain + 1)
    // Deal the first station of chains only: one chain each if the map has any, a duo half if you're paired, single
    // tasks for the rest. Pairs: each saboteur with a crewmate (so they have to choose: help, or be noticed not helping),
    // then the crew two by two; an odd one out gets a single task instead.
    this.introAt = now + (this.m.story ? INTRO_MS : 0) // the first kill and sabotage count from the end of it
    const links = chains(this.m)
    const pairs = duos(this.m)
    const paired = new Set(pairs.flat())
    const heads = [...this.m.stations.keys()].filter(i => links[i]?.step === 0 && !paired.has(i))
    const multi = heads.filter(i => links[i].steps > 1)
    const single = heads.filter(i => links[i].steps === 1)
    this.duos = []
    this.radio = undefined
    this.surgeAt = 0
    this.preCoolAt = 0
    if (pairs.length) {
      const crew = ids.filter(id => !this.saboteurs.has(id))
      const two: [string, string][] = []
      for (const id of ids) if (this.saboteurs.has(id) && crew.length) two.push([id, crew.pop()!])
      while (crew.length >= 2) two.push([crew.pop()!, crew.pop()!])
      for (const pair of two) {
        const [sa, sb] = pairs[(Math.random() * pairs.length) | 0]
        const [a, b] = Math.random() < 0.5 ? pair : [pair[1], pair[0]]
        const code = Array.from({ length: CODE_LEN }, () => 1 + ((Math.random() * 9) | 0))
        this.duos.push({ kind: this.m.stations[sa].game === 'key' ? 'key' : 'code', a, b, sa, sb, code, read: false, wrong: 0, done: false })
      }
    }
    for (const p of this.players.values()) {
      const chain = multi.length ? [multi[(Math.random() * multi.length) | 0]] : []
      const d = this.duoOf(p.id)
      const duo = d ? [d.a === p.id ? d.sa : d.sb] : []
      p.todo = new Set([...chain, ...duo, ...shuffle([...single]).slice(0, Math.max(0, this.settings.tasks - chain.length - duo.length))])
      p.dealt = p.todo.size
      p.killAt = this.introAt + FIRST_KILL
      p.buttons = this.settings.meetings
      p.button = p.buttons > 0
      this.idle(p, now)
    }
    this.sabAt = this.introAt + FIRST_KILL
    this.meetAt = this.introAt + this.settings.emergencyCooldown * 1000
    this.prints = []
    this.dropped = 0
    this.replay = undefined
    this.rec = { players: [...this.players.values()].map(p => ({ id: p.id, name: p.name, color: p.color, saboteur: this.saboteurs.has(p.id), ...(p.role && { role: p.role }), ...(p.bot && { bot: true }) })), frames: [], events: [], clock: 0, last: now }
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
    if (!this.inReach(a, t, now)) return 'Too far'
    a.killAt = now + this.settings.killCooldown * 1000
    this.idle(a, now) // a try counts, even one that's stopped
    // The medic on guard: the kill fails, and the medic sees who tried (whose look: a disguise fools it)
    if (t.guard !== undefined && now < t.guard) {
      const who = this.look(a).name
      Object.assign(t, { guard: undefined, clue: [who] })
      this.notes.push([targetId, 'ATTACKED', `${who} just tried to kill you, or someone in their look. Your guard held.`], [id, 'BLOCKED', `${t.name} was on guard: your kill is spent, and they saw you.`])
      this.log('shield', { a: id, b: targetId, x: t.x, z: t.z, what: 'guard' })
      return 'Shielded'
    }
    // The medic's shield takes the blow, once: the kill is spent, and all three hear of it (who tried, nobody says)
    const medic = [...this.players.values()].find(m => m.alive && m.shield === targetId)
    if (medic) {
      medic.shield = ''
      this.notes.push([targetId, 'SHIELDED', "Someone just tried to kill you. The medic's shield saved you."], [medic.id, 'SHIELD HELD', `Your shield saved ${t.name} from a kill.`], [id, 'BLOCKED', `${t.name} was shielded. Your kill is spent.`])
      this.log('shield', { a: id, b: targetId, x: t.x, z: t.z })
      return 'Shielded'
    }
    t.alive = false
    this.bodies.push({ id: t.id, x: t.x, z: t.z, color: t.color, skin: t.skin })
    this.clueEvents.push({ at: now, x: t.x, z: t.z, kind: 'kill' })
    this.trails.set(t.id, { at: now, by: this.look(a).id })
    this.log('kill', { a: id, b: targetId, x: t.x, z: t.z, ...(a.disguise && { what: 'disguised' }) })
  }

  // The detective reads a body they're at, once between meetings: a few names, shuffled, one of them whoever the killer
  // looked like (a disguise fools it). Only a saboteur's kill, and only for TRAIL_MS; a cold one doesn't use the reading.
  examine(id: string, bodyId: string, now: number): boolean {
    const p = this.players.get(id)
    const body = this.bodies.find(b => b.id === bodyId)
    if (this.phase !== 'playing' || !p?.alive || p.role !== 'detective' || p.examined || !body || this.dist(p, body) > RANGE) return false
    const trail = this.trails.get(bodyId)
    if (!trail || now - trail.at > TRAIL_MS) return void this.notes.push([id, 'COLD TRAIL', `Too long since this kill (over ${TRAIL_MS / 1000}s): nothing to read.`]), false
    const killer = this.players.get(trail.by)
    const others = [...this.players.values()].filter(o => o.alive && o !== p && o !== killer && o.id !== bodyId)
    const names = shuffle([...(killer ? [killer.name] : []), ...shuffle(others).slice(0, suspects(this.players.size) - 1).map(o => o.name)])
    Object.assign(p, { examined: true, clue: names })
    this.notes.push([id, 'CLUE', `${this.players.get(bodyId)?.name ?? 'They'} died ${Math.round((now - trail.at) / 1000)}s ago. One of them did it, or looked like it: ${names.join(', ')}.`])
    return true
  }

  // The sheriff's one shot, in kill range: a saboteur dies; a crewmate lives, and the sheriff dies instead.
  shoot(id: string, targetId: string, now: number): string | undefined {
    const a = this.players.get(id)
    const t = this.players.get(targetId)
    if (this.phase !== 'playing' || !a?.alive || a.role !== 'sheriff' || a.shot) return 'Not a sheriff with a shot'
    if (!t?.alive || t === a || t.vent !== undefined) return 'Bad target'
    if (now < a.killAt) return 'Not ready'
    if (!this.inReach(a, t, now)) return 'Too far'
    a.shot = true
    const hit = this.saboteurs.has(targetId)
    const dead = hit ? t : a
    Object.assign(dead, { alive: false, vent: undefined, disguise: undefined })
    this.bodies.push({ id: dead.id, x: dead.x, z: dead.z, color: dead.color, skin: dead.skin })
    this.clueEvents.push({ at: now, x: dead.x, z: dead.z, kind: 'kill' })
    this.deaths.push({ id: dead.id, cause: hit ? 'shot' : 'misfire', by: hit ? id : targetId })
    this.log('shoot', { a: id, b: targetId, x: dead.x, z: dead.z, what: hit ? 'hit' : 'miss' })
  }

  // The medic shields a living player in reach, once between meetings.
  protect(id: string, targetId: string, now: number): boolean {
    const a = this.players.get(id)
    const t = this.players.get(targetId)
    if (this.phase !== 'playing' || now < this.introAt || !a?.alive || a.role !== 'medic' || a.shield !== undefined) return false
    if (!t?.alive || t === a || !this.inReach(a, t, now)) return false
    a.shield = targetId
    return true
  }

  // The medic goes on guard for GUARD_MS, once the cooldown's run (killAt: like everyone's, it restarts at a meeting).
  guard(id: string, now: number): boolean {
    const p = this.players.get(id)
    if (this.phase !== 'playing' || now < this.introAt || !p?.alive || p.role !== 'medic' || now < p.killAt) return false
    p.guard = now + GUARD_MS
    p.killAt = p.guard + GUARD_COOLDOWN
    return true
  }

  // The hacker's watch: on, on everything banked (not with comms down); or off, the rest banked again.
  hack(id: string, on: unknown, now: number): boolean {
    const p = this.players.get(id)
    if (p?.role !== 'hacker') return false
    if (on !== true) return p.hackEnd !== undefined && ((p.hack = Math.max(0, p.hackEnd - now)), (p.hackEnd = undefined), true)
    if (this.phase !== 'playing' || !p.alive || p.hackEnd !== undefined || !p.hack || this.broken?.kind === 'comms') return false
    p.hackEnd = now + p.hack
    p.hack = 0
    return true
  }
  // A task done by the living hacker: HACK_MS more, banked, or onto the watch they're on.
  private charge(p?: Player) {
    if (p?.role !== 'hacker' || !p.alive) return
    if (p.hackEnd !== undefined) p.hackEnd += HACK_MS
    else p.hack = (p.hack ?? 0) + HACK_MS
  }

  // A saboteur's clock: the host's idle limit, counted from when their kill is next ready (or now, if it is), plus the
  // warning. A kill (even one a shield stops) winds it back.
  private idle(p: Player, now: number) {
    p.exposeAt = Math.max(now, p.killAt) + this.settings.idle * 1000 + WARN_MS
  }
  // Past it: everyone's shown where they are (not who) for LIVE_MS as they move, then that last spot for PING_MS; then
  // the clock starts again.
  private expose(now: number): boolean {
    const left = this.pings.filter(p => p.endAt > now)
    let changed = left.length !== this.pings.length
    this.pings = left
    for (const g of this.pings) {
      const p = g.live && this.players.get(g.live.id)
      if (!g.live) continue
      const over = now >= g.live.until || !p?.alive
      if (p && (over || now - g.live.at >= LIVE_STEP) && (p.x !== g.x || p.z !== g.z)) Object.assign(g, { x: p.x, z: p.z }), (g.live.at = now), (changed = true)
      if (over) g.live = undefined // frozen where they were last
    }
    if (this.phase !== 'playing' || !this.settings.idle) return changed
    for (const p of this.players.values()) {
      if (!p.alive || !this.saboteurs.has(p.id) || p.exposeAt === undefined || now < p.exposeAt) continue
      this.pings.push({ x: p.x, z: p.z, endAt: now + LIVE_MS + PING_MS, live: { id: p.id, until: now + LIVE_MS, at: now } })
      this.notes.push([p.id, 'EXPOSED', `You lay low too long: everyone can see where you are for ${LIVE_MS / 1000}s, then where you were.`])
      this.log('expose', { a: p.id, x: p.x, z: p.z })
      this.idle(p, now)
      changed = true
    }
    return changed
  }

  // The station kills (a flare outside, a breached module): a body where they stood, and `killed` sent to them.
  private die(p: Player, cause: Death) {
    p.alive = false
    p.vent = undefined
    this.bodies.push({ id: p.id, x: p.x, z: p.z, color: p.color, skin: p.skin, cause })
    this.deaths.push({ id: p.id, cause })
    this.log('death', { b: p.id, x: p.x, z: p.z, what: cause })
  }

  // Report a body you're standing at, or (body null) press the emergency button at the table, once per round.
  callMeeting(id: string, body: string | null, now: number): string | undefined {
    const p = this.players.get(id)
    if (this.phase !== 'playing' || !p?.alive) return 'Not a living player'
    if (now < this.introAt) return 'Not yet'
    const found = this.bodies.find(b => b.id === body)
    if (body !== null && !found) return 'No such body'
    if (body === null && !p.button) return 'Emergency meeting already used'
    if (body === null && now < this.meetAt) return 'Emergency cooldown'
    if (body === null && this.critical) return `Not during a ${this.broken!.kind === 'breach' ? 'hull breach' : this.broken!.kind === 'flare' ? 'solar flare' : this.broken!.kind}`
    if (this.dist(p, found ?? this.m.spawn) > RANGE) return 'Too far'
    if (body === null) (p.buttons = Math.max(0, (p.buttons ?? 1) - 1)), (p.button = p.buttons > 0)
    this.keys.clear()
    if (this.radio) this.radio.tx = undefined
    this.record(now)
    this.recordClue(now, true)
    this.clues = this.buildClues(now, found)
    this.phase = 'meeting'
    this.meeting = { caller: id, body: found?.id, stage: 'discuss', endAt: now + this.settings.discuss * 1000, votes: new Map() }
    this.log('meeting', { a: id, b: found?.id })
    this.bodies = []
    this.pings = []
    this.trails.clear()
    this.doors = undefined
    if (this.critical) this.broken = undefined // a report stops a meltdown (everyone's seated inside: a flare or a breach too); lights and comms stay broken
    this.holding.clear()
    for (const o of this.players.values()) if (o.hackEnd !== undefined) this.hack(o.id, false, now) // the hacker's watch stops; the rest stays banked
    for (const o of this.players.values()) Object.assign(o, { revealed: o.revealed || !o.alive, disguise: undefined, shield: undefined, examined: undefined, guard: undefined }) // everyone learns who's dead; disguises off; the medic shields, the detective reads anew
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
    const keys = this.turnKeys(now)
    let worn = false // disguises wearing off, or on someone dead
    for (const p of this.players.values()) if (p.disguise && (now >= p.disguise.endAt || !p.alive)) (p.disguise = undefined), (worn = true)
    for (const p of this.players.values()) if (p.hackEnd !== undefined && now >= p.hackEnd) (p.hackEnd = undefined), (worn = true) // the hacker's watch ran out
    const shown = this.expose(now)
    return this.stages(now) || keys || worn || shown
  }
  private stages(now: number): boolean {
    this.record(now)
    if (this.phase === 'playing') this.recordClue(now)
    if (this.doors && now >= this.doors.endAt) return (this.doors = undefined), true
    const b = this.broken
    if (this.phase === 'playing' && b && b.endAt <= now) {
      if (b.kind === 'meltdown' || b.kind === 'flood') return true // checkWin ends the round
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
      if (m.ejected && this.players.get(m.ejected)?.role === 'jester') this.winner = 'jester' // checkWin ends the round
      this.meeting = undefined
      this.clues = []
      this.phase = 'playing'
      if (this.rec) this.rec.last = now
      this.meetAt = now + this.settings.emergencyCooldown * 1000
      for (const p of this.players.values()) (p.killAt = now + this.settings.killCooldown * 1000), (p.cam = false), this.idle(p, now)
    } else return false
    return true
  }

  // Meeting chat. The living talk to everyone; ghosts only to ghosts.
  // ponytail: no ghost chat between meetings; add a chat box to the in-game HUD if ghosts want it.
  chat(id: string, text: unknown, now: number): { to: string[]; text: string; ghost: boolean } | undefined {
    const p = this.players.get(id)
    const msg = String(text ?? '').trim().slice(0, 200)
    if ((this.phase !== 'meeting' && this.phase !== 'lobby' && this.phase !== 'over') || !p || !msg || now - p.chatAt < CHAT_GAP) return
    p.chatAt = now
    const to = [...this.players.values()].filter(o => p.alive || !o.alive).map(o => o.id)
    return { to, text: msg, ghost: !p.alive }
  }

  // Saboteurs: hide in a vent you're standing on, hop to any other vent on the map, or (null) climb out.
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
    if (!v || i === p.vent || (!from && this.dist(p, v) > RANGE)) return false
    Object.assign(p, { vent: i, x: v.x, z: v.z, past: [] })
    this.clueEvents.push({ at: now, x: v.x, z: v.z, kind: 'vent' })
    p.print = undefined
    this.log('vent', { a: id, x: v.x, z: v.z, what: from ? 'hop' : 'in' })
    return true
  }

  // Saboteurs (ghosts too) break one of the map's systems at a time, or lock a room's doors (on the Moon, or every
  // airlock: the lockout). One shared cooldown. A flare can't overlap a lockout either way: that'd be a sure kill.
  sabotage(id: string, kind: unknown, room: unknown, now: number): boolean {
    if (this.phase !== 'playing' || !this.players.has(id) || !this.saboteurs.has(id) || now < this.sabAt) return false
    const lockout = room === AIRLOCKS
    if (kind === 'disguise') {
      const p = this.players.get(id)!, t = this.players.get(room as string)
      if (!p.alive || !t?.alive || t === p) return false
      p.disguise = { as: t.id, endAt: now + DISGUISE_MS }
      this.log('sabotage', { a: id, b: t.id, what: 'disguise' })
    } else if (kind === 'doors') {
      if (!doorRooms(this.m).includes(room as string) || (lockout && this.broken?.kind === 'flare')) return false
      this.doors = { room: room as string, endAt: now + (lockout ? LOCKOUT_MS : DOORS_MS) }
      this.log('sabotage', { a: id, what: lockout ? 'lockout' : 'doors', room: room as string })
    } else {
      const k = kind as Sabotage
      if (this.broken || !this.m.sabotages.includes(k)) return false
      if (k === 'flare' && this.doors?.room === AIRLOCKS) return false
      if (k === 'breach' && !breachRooms(this.m).includes(room as string)) return false
      const ms = { meltdown: MELTDOWN_MS, flood: MELTDOWN_MS, flare: FLARE_MS, breach: BREACH_MS, lights: Infinity, comms: Infinity }[k]
      this.broken = { kind: k, endAt: now + ms, ...(k === 'breach' && { room: room as string }), ...(k === 'flood' && { done: new Set<number>() }) }
      this.log('sabotage', { a: id, what: k, ...(k === 'breach' && { room: room as string }) })
    }
    this.sabAt = now + (kind === 'flare' ? FLARE_COOLDOWN : SAB_COOLDOWN)
    return true
  }

  // Living players fix the active sabotage at its panel. Meltdown: both panels held at the same time.
  // Returns true if anything changed (fixed, or a panel grabbed or let go).
  fix(id: string, panel: number | null, now = Date.now()): boolean {
    const p = this.players.get(id)
    const f = Number.isInteger(panel) ? this.m.fixes[panel!] : undefined
    const letGo = this.holding.delete(id)
    const b = this.broken
    if (this.phase !== 'playing' || !p?.alive || !f || f.kind !== b?.kind || (b.room && f.room !== b.room) || this.dist(p, f) > RANGE) return letGo
    if (f.kind === 'meltdown') {
      this.holding.set(id, panel!)
      if (this.held() < 2) return true
    }
    if (b.done) {
      // the flood: every sluice opened, one at a time, by anyone
      if (b.done.has(panel!)) return letGo
      b.done.add(panel!)
      if (b.done.size < this.m.fixes.filter(o => o.kind === 'flood').length) return true
    }
    this.clueEvents.push({ at: now, x: f.x, z: f.z, kind: 'fix' })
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
  // place: the task bar moves when the whole chain is done. A riddle is finished at its cache, not its station. A duo
  // half is never finished here: see hold, read and enter. A visual task done by a living crewmate goes out to everyone.
  task(id: string, i: number): boolean {
    const p = this.players.get(id)
    if (this.phase !== 'playing' || !p?.todo.has(i)) return false
    const s = this.m.stations[i]
    if (s.game === 'key' || s.game === 'readout' || s.game === 'keypad') return false
    if (s.game === 'riddle') {
      if (p.hunt?.station !== i || this.dist(p, p.hunt) > RANGE) return false
      p.hunt = undefined
    } else if (this.dist(p, s) > RANGE) return false
    p.todo.delete(i)
    this.charge(p)
    if (s.next !== undefined) p.todo.add(this.m.stations.findIndex(o => o.name === s.next))
    if (s.visual && p.alive && !this.saboteurs.has(id) && p.role !== 'jester') this.fxs.push({ station: i, by: id })
    if (this.map === 'jungle' && s.game === 'tune') this.boostRadio()
    return true
  }

  // ---- Team tasks --------------------------------------------------------------------------------------------------
  duoOf(id: string) {
    return this.duos.find(d => !d.done && (d.a === id || d.b === id))
  }
  // Your partner can't help any more: they left, or everyone knows they're dead. Then your half does it alone.
  gone(id: string) {
    const q = this.players.get(id)
    return !q || (!q.alive && q.revealed)
  }
  private finish(d: Duo) {
    d.done = true
    for (const [id, i] of [[d.a, d.sa], [d.b, d.sb]] as const) this.players.get(id)?.todo.delete(i), this.keys.delete(id), this.charge(this.players.get(id))
  }
  // A duo's key: holding it (i), or letting go (null). Returns true if anything changed.
  hold(id: string, i: number | null, now: number): boolean {
    const was = this.keys.delete(id)
    const p = this.players.get(id)
    const d = this.duoOf(id)
    if (i === null || this.phase !== 'playing' || !p || d?.kind !== 'key' || (d.a === id ? d.sa : d.sb) !== i) return was
    if (this.dist(p, this.m.stations[i]) > RANGE) return was
    this.keys.set(id, { i, at: now })
    return true
  }
  // Both keys held KEY_MS by players still standing at them (a partner who's gone counts as holding): done.
  private turnKeys(now: number): boolean {
    if (this.phase !== 'playing') return false
    const since = (id: string, i: number) => {
      if (this.gone(id)) return -Infinity
      const k = this.keys.get(id), p = this.players.get(id)
      return k?.i === i && p && this.dist(p, this.m.stations[i]) <= RANGE ? k.at : undefined
    }
    let done = false
    for (const d of this.duos) {
      if (d.done || d.kind !== 'key') continue
      const a = since(d.a, d.sa), b = since(d.b, d.sb)
      if (a === undefined || b === undefined || now - Math.max(a, b) < KEY_MS) continue
      this.finish(d)
      done = true
    }
    return done
  }
  // At a station that shows you something: a duo's readout (its code; with the keypad's player gone, that does it), or
  // a riddle (one about another room, and a cache hidden in that room for you alone). Returns true if anything changed.
  read(id: string, i: number): boolean {
    const p = this.players.get(id)
    if (this.phase !== 'playing' || !p?.todo.has(i) || this.dist(p, this.m.stations[i]) > RANGE) return false
    const s = this.m.stations[i]
    if (s.game === 'riddle') {
      if (p.hunt?.station === i) return false
      const bank = this.m.riddles.filter(r => r.room !== s.room)
      for (const r of shuffle([...bank])) {
        const spot = this.cacheSpot(r.room)
        if (spot) return (p.hunt = { station: i, riddle: r.text, ...spot }), true
      }
      return false
    }
    const d = this.duoOf(id)
    if (s.game !== 'readout' || d?.a !== id || d.sa !== i || (d.read && !this.gone(d.b))) return false
    d.read = true
    if (this.gone(d.b)) this.finish(d)
    return true
  }
  // A floor cell in the room, clear of panels and vents; inside it (not against a wall) if it has any such cell.
  private cacheSpot(room: string) {
    const { W, D, at } = grid(this.m)
    const m = this.m
    const keep = [...m.stations, ...m.fixes, ...m.vents, ...m.screens, m.spawn, ...(m.lift ? [m.lift] : [])]
    const inner: { x: number; z: number }[] = [], any: { x: number; z: number }[] = []
    for (let z = 0; z < D; z++)
      for (let x = 0; x < W; x++) {
        if (at(x, z)?.name !== room) continue
        const c = { x: x + 0.5, z: z + 0.5 }
        if (keep.some(k => Math.hypot(k.x - c.x, k.z - c.z) < 1.6)) continue
        any.push(c)
        if (SIDES.every(([dx, dz]) => at(x + dx, z + dz)?.name === room)) inner.push(c)
      }
    const pool = inner.length ? inner : any
    return pool[(Math.random() * pool.length) | 0]
  }
  private boostRadio() {
    const living = [...this.players.values()].filter(p => p.alive).map(p => p.id)
    const deaf = living.length > 1 ? living[(Math.random() * living.length) | 0] : undefined
    const freq = Array.from({ length: CODE_LEN }, () => 1 + ((Math.random() * 9) | 0))
    this.radio = { stage: 2, peers: this.radio?.peers ?? [], freq, tuned: new Set(), deaf, tx: undefined }
  }
  radioTune(id: string, freq: unknown): boolean {
    const r = this.radio
    const p = this.players.get(id)
    if (this.phase !== 'playing' || !r || r.stage !== 2 || !p?.alive || r.deaf === id || !r.freq) return false
    if (!Array.isArray(freq) || freq.length !== CODE_LEN || !freq.every((n, i) => n === r.freq![i])) return false
    if (r.tuned.has(id)) return false
    r.tuned.add(id)
    return true
  }
  radioTx(id: string, on: boolean): boolean {
    const r = this.radio
    const p = this.players.get(id)
    if (this.phase !== 'playing' || !r || !p?.alive || this.broken?.kind === 'comms') return false
    if (!r.tuned.has(id) || r.deaf === id) return false
    if (on) {
      if (r.tx) return false
      r.tx = id
      return true
    }
    if (r.tx !== id) return false
    r.tx = undefined
    return true
  }
  // A duo's keypad: the code once its reader has seen it (or with the reader gone). A wrong one is counted, and both
  // keypad and readout show it. Returns true if anything changed.
  enter(id: string, i: number, code: unknown, now: number): boolean {
    const p = this.players.get(id)
    const d = this.duoOf(id)
    if (this.phase !== 'playing' || !p || d?.kind !== 'code' || d.b !== id || d.sb !== i || now - p.enterAt < ENTER_GAP) return false
    if (!Array.isArray(code) || code.length !== CODE_LEN || this.dist(p, this.m.stations[i]) > RANGE) return false
    if (!d.read && !this.gone(d.a)) return false // nothing sent to this keypad yet
    p.enterAt = now
    if (code.every((c, k) => c === d.code[k])) {
      this.finish(d)
      if (this.map === 'jungle' && this.m.stations[i].name === 'Tune the boat radio' && !this.radio) {
        this.radio = { stage: 1, peers: [d.a, d.b], tuned: new Set([d.a, d.b]) }
      }
      if (this.map === 'cyberpunk' && this.m.stations[i].name === 'Enter the grid override code') {
        this.doors = undefined
        this.surgeAt = now + 30_000
      }
      if (this.map === 'moon' && this.m.stations[i].name === 'Enter the coolant code') {
        if (this.broken?.kind === 'meltdown') (this.broken = undefined), this.holding.clear()
        this.sabAt = Math.max(this.sabAt, now) + 15_000
        this.preCoolAt = now + 4000
      }
    } else d.wrong++
    return true
  }
  // The pager: a line to your duo partner. The living only (a ghost's page would tell them who's dead); not with comms down.
  page(id: string, text: unknown, now: number): { to: string; text: string } | string {
    const p = this.players.get(id)
    const msg = String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, PAGE_LEN)
    const d = this.duoOf(id)
    if (this.phase !== 'playing' || !p || !msg) return 'Nothing to send'
    if (!d) return 'No partner to page'
    if (!p.alive) return 'No signal'
    if (this.broken?.kind === 'comms') return 'No signal: comms are down'
    if (now - p.pageAt < PAGE_GAP) return 'Too fast'
    p.pageAt = now
    const to = d.a === id ? d.b : d.a
    const q = this.players.get(to)
    if (q) q.inbox = msg
    return { to, text: msg }
  }
  private duoView(id: string): DuoView | undefined {
    const d = this.duoOf(id)
    if (!d) return
    const mine = d.a === id
    const partner = mine ? d.b : d.a
    const solo = this.gone(partner)
    const other = mine ? d.sb : d.sa
    return {
      station: mine ? d.sa : d.sb,
      other,
      partner,
      kind: d.kind,
      ...(d.kind === 'key' && { held: this.keys.get(partner)?.i === other }),
      ...(d.kind === 'code' && { read: d.read, ...((mine ? d.read : solo) && { code: d.code }) }),
      wrong: d.wrong,
      ...(solo && { solo: true }),
    }
  }

  // Crew progress; a crewmate who leaves takes their tasks out of the total. The jester's tasks are fake.
  taskBar(): number {
    const crew = [...this.players.values()].filter(p => !this.saboteurs.has(p.id) && p.role !== 'jester')
    const total = crew.reduce((n, p) => n + p.dealt, 0)
    const left = crew.reduce((n, p) => n + p.todo.size, 0)
    return total ? (total - left) / total : 0
  }

  // Call after anything that can end the round. Returns true if it just ended.
  checkWin(now = 0): boolean {
    if (this.phase !== 'playing') return false
    const alive = [...this.players.values()].filter(p => p.alive)
    const sabs = alive.filter(p => this.saboteurs.has(p.id)).length
    const meltdown = (this.broken?.kind === 'meltdown' || this.broken?.kind === 'flood') && this.broken.endAt <= now // only the reactor going up (or the valley flooding) wins it: a flare or breach running out kills, and that's all
    this.winner ??= (sabs && sabs >= alive.length - sabs) || meltdown ? 'saboteurs' : this.taskBar() === 1 || (this.saboteurs.size && !sabs) ? 'crew' : undefined // already set: the jester, voted out
    if (!this.winner) return false
    this.record(now)
    this.phase = 'over'
    const done = (id: string) => (q => q && !this.saboteurs.has(id) && q.role !== 'jester' && { tasks: q.dealt - q.todo.size })(this.players.get(id)) // a chain counts once
    if (this.rec) this.replay = { map: this.map, winner: this.winner, step: REPLAY_STEP, players: this.rec.players.map(p => ({ ...p, ...done(p.id) })), frames: this.rec.frames, events: this.rec.events }
    this.rec = undefined
    return true
  }

  reset() {
    this.phase = 'lobby'
    this.introAt = 0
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
    ;[...this.players.values()].forEach((p, i) => Object.assign(p, spawnAt(this.m.spawn, i), { budget: 0, vent: undefined, past: [], air: 0 }))
  }

  private respawn() {
    this.seat()
    this.trails.clear()
    this.clueFrames = []
    this.clueEvents = []
    this.clues = []
    this.lastClueAt = 0
    this.duos = []
    this.radio = undefined
    this.surgeAt = 0
    this.preCoolAt = 0
    this.keys.clear()
    this.fxs = []
    this.pings = []
    for (const p of this.players.values()) Object.assign(p, { alive: true, revealed: false, button: true, buttons: undefined, cam: false, todo: new Set(), dealt: 0, print: undefined, suit: false, air: 0, hunt: undefined, inbox: undefined, role: undefined, shot: undefined, shield: undefined, disguise: undefined, examined: undefined, clue: undefined, guard: undefined, hack: undefined, hackEnd: undefined, exposeAt: undefined })
  }

  private recordClue(now: number, force = false) {
    if (!force && now - this.lastClueAt < CLUE_SAMPLE_MS) return
    this.lastClueAt = now
    const moves: ClueMove[] = [...this.players.values()]
      .filter(p => p.alive && p.vent === undefined)
      .map(p => {
        const l = this.look(p)
        return [l.color, p.x, p.z, p.yaw, p.air, p.suit ? 1 : 0, l.skin ?? 0]
      })
    this.clueFrames.push({ at: now, moves })
    const cutoff = now - CLUE_WINDOW_MS
    while (this.clueFrames.length && this.clueFrames[0].at < cutoff) this.clueFrames.shift()
    while (this.clueEvents.length && this.clueEvents[0].at < cutoff) this.clueEvents.shift()
  }

  private buildClues(now: number, body?: Body): ClueClip[] {
    if (this.clueFrames.length < 2 || !this.m.cams.length) return []
    const start = this.clueFrames[0].at
    const duration = Math.max(1000, now - start)
    const g = grid(this.m)
    const areaAt = (x: number, z: number) => g.at(Math.floor(x), Math.floor(z))
    const sameZone = (camArea: ReturnType<typeof areaAt>, x: number, z: number) => {
      const a = areaAt(x, z)
      if (!camArea || !a || camArea === a) return true
      if (!camArea.name || !a.name) return true
      return camArea.name === a.name
    }
    const WEIGHT = { kill: 500, vent: 200, fix: 80 } as const
    const PRIO = { kill: 4, vent: 2, fix: 1 } as const
    const scored = this.m.cams.map((c, cam) => {
      const camArea = areaAt(c.lx, c.lz)
      let score = 0
      let hotAt = start + duration * 0.5
      let bestFrameScore = -1
      let bestPrio = 0
      for (const f of this.clueFrames) {
        const near = f.moves.filter(([, x, z]) => Math.hypot(x - c.lx, z - c.lz) <= CLUE_CAM_RADIUS && sameZone(camArea, x, z)).length
        score += near
        if (bestPrio === 0 && near > bestFrameScore) {
          bestFrameScore = near
          hotAt = f.at
        }
      }
      if (body && Math.hypot(body.x - c.lx, body.z - c.lz) <= CLUE_CAM_RADIUS && sameZone(camArea, body.x, body.z)) {
        score += 300
        if (3 > bestPrio) {
          bestPrio = 3
          hotAt = now
        }
      }
      for (const ev of this.clueEvents) {
        if (Math.hypot(ev.x - c.lx, ev.z - c.lz) <= CLUE_CAM_RADIUS && sameZone(camArea, ev.x, ev.z)) {
          score += WEIGHT[ev.kind]
          const p = PRIO[ev.kind]
          if (p >= bestPrio) {
            bestPrio = p
            hotAt = ev.at
          }
        }
      }
      return { cam, score, hotAt, hasCrime: bestPrio >= 2 }
    })
    scored.sort((a, b) => b.score - a.score)
    const picked = scored.filter(s => s.score > 0).slice(0, 2)
    if (!picked.length) picked.push(scored[0])

    return picked.map(({ cam, hotAt, hasCrime }, idx) => {
      const skips =
        hasCrime && duration >= 8_000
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

  // Who someone looks like: themselves, or whoever they're disguised as (if they're still here).
  private look(p: Player) {
    return (p.disguise && this.players.get(p.disguise.as)) || p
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
      const l = p === me ? p : this.look(p) // a disguise fools everyone else
      const info: PlayerInfo = { id: p.id, name: l.name, color: l.color, skin: l.skin, voice: p.voice, cam: p.cam, ...(p.bot && { bot: true }) }
      if (seesRoles && this.saboteurs.has(p.id)) info.saboteur = true
      if (p.role && (over || p === me)) info.role = p.role
      if ((seesDead || p === me || p.revealed) && !p.alive) info.dead = true
      return info
    })
    return {
      code: this.code,
      you: viewer,
      hostId: this.hostId,
      ...(this.isPublic && { public: true }),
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
      buttons: me?.buttons ?? (me?.button ? 1 : 0),
      meetingIn: Math.max(0, this.meetAt - now),
      meeting: m && {
        caller: m.caller,
        body: m.body,
        stage: m.stage,
        endIn: Math.max(0, m.endAt - now),
        voted: [...m.votes.keys()],
        ...(result && { votes: Object.fromEntries(m.votes), ejected: m.ejected, saboteur: this.settings.reveal ? this.saboteurs.has(m.ejected!) : undefined, ...(this.players.get(m.ejected!)?.role === 'jester' && { jester: true }) }),
      },
      sabotage: s && { kind: s.kind, ...(s.endAt < Infinity && { endIn: Math.max(0, s.endAt - now) }), ...(s.kind === 'meltdown' && { held: this.held() }), ...(s.room && { room: s.room }), ...(s.done && { done: [...s.done] }) },
      doors: this.doors && { room: this.doors.room, endIn: Math.max(0, this.doors.endAt - now) },
      sabIn: this.saboteurs.has(viewer) ? Math.max(0, this.sabAt - now) : 0,
      introIn: Math.max(0, this.introAt - now),
      vent: me?.vent,
      ...(me?.disguise && { disguise: { as: me.disguise.as, endIn: Math.max(0, me.disguise.endAt - now) } }),
      ...(me?.shot && { shot: true }),
      ...(me?.shield !== undefined && { shield: me.shield }),
      ...(me?.guard !== undefined && me.guard > now && { guardIn: me.guard - now }),
      ...(me?.role === 'hacker' && { hack: me.hack ?? 0, ...(me.hackEnd !== undefined && { hackIn: Math.max(0, me.hackEnd - now) }) }),
      ...(this.phase === 'playing' && this.settings.idle && me?.alive && me.exposeAt !== undefined && this.saboteurs.has(viewer) && { exposeIn: Math.max(0, me.exposeAt - now) }),
      ...(this.phase === 'playing' && this.pings.length && { pings: this.pings.map(({ x, z }) => ({ x, z })) }),
      ...(me?.examined && { examined: true }),
      ...(me?.clue && { clue: me.clue }),
      winner: this.winner,
      clues: this.phase === 'meeting' ? this.clues : undefined,
      duo: this.phase === 'playing' ? this.duoView(viewer) : undefined,
      hunt: this.phase === 'playing' ? me?.hunt : undefined,
      radio:
        this.phase === 'playing' && this.radio && (this.radio.stage === 2 || this.radio.peers.includes(viewer))
          ? {
              stage: this.radio.stage,
              tuned: this.radio.tuned.has(viewer),
              ...(this.radio.stage === 2 && this.radio.deaf !== viewer && { freq: this.radio.freq }),
              ...(this.radio.tx && this.radio.tuned.has(viewer) && { tx: this.radio.tx }),
              ...(this.radio.deaf === viewer && { deaf: viewer }),
            }
          : undefined,
      ...(this.phase === 'playing' && this.surgeAt > now && { surgeIn: this.surgeAt - now }),
      ...(this.phase === 'playing' && this.preCoolAt > now && { preCool: true }),
      ...(over && { overIn: Math.max(0, this.overAt - now) }),
    }
  }

  // The living never see ghosts, or saboteurs hiding in vents.
  // ponytail: every living player is sent to everyone (wallhack-able); cull by distance if cheating matters.
  moves(withGhosts: boolean): Move[] {
    return [...this.players.values()].filter(p => withGhosts || (p.alive && p.vent === undefined)).map(p => [p.id, p.x, p.z, p.yaw, p.air, p.suit ? 1 : 0, (this.phase === 'playing' && carrying(this.m, p.todo)) || ''])
  }
}
