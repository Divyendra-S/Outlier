import {
  COLORS,
  DEFAULTS,
  DOORS_MS,
  MAX_PLAYERS,
  MELTDOWN_MS,
  REACH,
  RESULT_MS,
  SAB_COOLDOWN,
  SETTINGS,
  saboteurCount,
  shuffle,
  type Body,
  type ClueClip,
  type ClueMove,
  type Meeting,
  type Move,
  type PlayerInfo,
  type RoomState,
  type Sabotage,
  type Settings,
} from '../../shared/types'
import { MAPS, grid, isMap, roomsOf, type MapId } from '../../shared/maps'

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
  suit: boolean // wearing a space suit (the moon); also only for drawing them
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

// One room's state. Pure (no sockets, time passed in) so it can be unit-tested.
export class Room {
  hostId = ''
  phase: RoomState['phase'] = 'lobby'
  map: MapId = 'cyberpunk'
  players = new Map<string, Player>()
  saboteurs = new Set<string>() // kept after they leave, so "every saboteur is gone" is checkable
  bodies: Body[] = []
  meeting?: { caller: string; body?: string; stage: Meeting['stage']; endAt: number; votes: Map<string, string>; ejected?: string }
  broken?: { kind: Sabotage; endAt: number } // endAt: meltdown deadline, Infinity for the others
  holding = new Map<string, number>() // meltdown: player -> reactor panel they hold
  doors?: { room: string; endAt: number }
  sabAt = 0 // ms timestamp when the next sabotage is ready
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
    const p = { id, name, color, yaw: 0, budget: 0, t: now, alive: true, todo: new Set<number>(), killAt: 0, revealed: false, button: true, chatAt: 0, voice: false, cam: false, air: 0, suit: false }
    this.players.set(id, { ...p, ...spawnAt(this.m.spawn, this.players.size) })
    this.hostId ||= id
  }

  leave(id: string) {
    this.players.delete(id)
    if (this.hostId === id) this.hostId = this.players.keys().next().value ?? ''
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
    return true
  }

  start(id: string, now: number): string | undefined {
    if (id !== this.hostId) return 'Only the host can start'
    if (this.phase !== 'lobby') return 'Already started'
    if (this.players.size < this.minPlayers) return `Need at least ${this.minPlayers} players`
    this.phase = 'playing'
    const ids = shuffle([...this.players.keys()])
    this.saboteurs = new Set(ids.slice(0, saboteurCount(ids.length, this.settings.saboteurs)))
    this.respawn()
    for (const p of this.players.values()) {
      p.todo = new Set(shuffle([...this.m.stations.keys()]).slice(0, this.settings.tasks))
      p.killAt = now + FIRST_KILL
    }
    this.sabAt = now + FIRST_KILL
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
  }

  // Report a body you're standing at, or (body null) press the emergency button at the table, once per round.
  callMeeting(id: string, body: string | null, now: number): string | undefined {
    const p = this.players.get(id)
    if (this.phase !== 'playing' || !p?.alive) return 'Not a living player'
    const found = this.bodies.find(b => b.id === body)
    if (body !== null && !found) return 'No such body'
    if (body === null && !p.button) return 'Emergency meeting already used'
    if (body === null && this.broken?.kind === 'meltdown') return 'Not during a meltdown'
    if (this.dist(p, found ?? this.m.spawn) > RANGE) return 'Too far'
    if (body === null) p.button = false
    this.recordClue(now, true)
    this.clues = this.buildClues(now)
    this.phase = 'meeting'
    this.meeting = { caller: id, body: found?.id, stage: 'discuss', endAt: now + this.settings.discuss * 1000, votes: new Map() }
    this.bodies = []
    this.doors = undefined
    if (this.broken?.kind === 'meltdown') this.broken = undefined // a report stops it; lights and comms stay broken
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

  // Moves a meeting through its stages. Returns true when the stage changed (sync, then check for a win).
  tick(now: number): boolean {
    if (this.phase === 'playing') this.recordClue(now)
    if (this.doors && now >= this.doors.endAt) return (this.doors = undefined), true
    if (this.phase === 'playing' && (this.broken?.endAt ?? Infinity) <= now) return true // meltdown: checkWin ends the round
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
    } else if (m.stage === 'result' && now >= m.endAt) {
      this.meeting = undefined
      this.clues = []
      this.phase = 'playing'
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
      p.vent = undefined
      return was
    }
    const v = Number.isInteger(i) ? this.m.vents[i] : undefined
    const from = p.vent === undefined ? undefined : this.m.vents[p.vent]
    if (!v || i === p.vent || (from ? from.group !== v.group : this.dist(p, v) > RANGE)) return false
    Object.assign(p, { vent: i, x: v.x, z: v.z })
    this.clueEvents.push({ at: now, x: v.x, z: v.z })
    return true
  }

  // Saboteurs (ghosts too) break one system at a time, or lock a room's doors. One shared cooldown.
  sabotage(id: string, kind: unknown, room: unknown, now: number): boolean {
    if (this.phase !== 'playing' || !this.players.has(id) || !this.saboteurs.has(id) || now < this.sabAt) return false
    if (kind === 'doors' && roomsOf(this.m).includes(room as string)) this.doors = { room: room as string, endAt: now + DOORS_MS }
    else if ((kind === 'lights' || kind === 'comms' || kind === 'meltdown') && !this.broken)
      this.broken = { kind, endAt: kind === 'meltdown' ? now + MELTDOWN_MS : Infinity }
    else return false
    this.sabAt = now + SAB_COOLDOWN
    return true
  }

  // Living players fix the active sabotage at its panel. Meltdown: both panels held at the same time.
  // Returns true if anything changed (fixed, or a panel grabbed or let go).
  fix(id: string, panel: number | null): boolean {
    const p = this.players.get(id)
    const f = Number.isInteger(panel) ? this.m.fixes[panel!] : undefined
    const letGo = this.holding.delete(id)
    if (this.phase !== 'playing' || !p?.alive || !f || f.kind !== this.broken?.kind || this.dist(p, f) > RANGE) return letGo
    if (f.kind === 'meltdown') {
      this.holding.set(id, panel!)
      if (this.held() < 2) return true
    }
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

  // Ghosts can finish tasks too. Returns true if the task counted.
  task(id: string, i: number): boolean {
    const p = this.players.get(id)
    if (this.phase !== 'playing' || !p?.todo.has(i)) return false
    if (this.dist(p, this.m.stations[i]) > RANGE) return false
    return p.todo.delete(i)
  }

  // Crew progress; a crewmate who leaves takes their tasks out of the total.
  taskBar(): number {
    const crew = [...this.players.values()].filter(p => !this.saboteurs.has(p.id))
    const total = crew.length * this.settings.tasks
    const left = crew.reduce((n, p) => n + p.todo.size, 0)
    return total ? (total - left) / total : 0
  }

  // Call after anything that can end the round. Returns true if it just ended.
  checkWin(now = 0): boolean {
    if (this.phase !== 'playing') return false
    const alive = [...this.players.values()].filter(p => p.alive)
    const sabs = alive.filter(p => this.saboteurs.has(p.id)).length
    if ((sabs && sabs >= alive.length - sabs) || (this.broken?.endAt ?? Infinity) <= now) this.winner = 'saboteurs'
    else if (this.taskBar() === 1 || (this.saboteurs.size && !sabs)) this.winner = 'crew'
    if (this.winner) this.phase = 'over'
    return !!this.winner
  }

  reset() {
    this.phase = 'lobby'
    this.winner = undefined
    this.saboteurs.clear()
    this.bodies = []
    this.meeting = undefined
    this.broken = this.doors = undefined
    this.holding.clear()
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
    for (const p of this.players.values()) Object.assign(p, { alive: true, revealed: false, button: true, cam: false, todo: new Set() })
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
      const info: PlayerInfo = { id: p.id, name: p.name, color: p.color, voice: p.voice, cam: p.cam }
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
      sabotage: s && { kind: s.kind, ...(s.kind === 'meltdown' && { endIn: Math.max(0, s.endAt - now), held: this.held() }) },
      doors: this.doors && { room: this.doors.room, endIn: Math.max(0, this.doors.endAt - now) },
      sabIn: this.saboteurs.has(viewer) ? Math.max(0, this.sabAt - now) : 0,
      vent: me?.vent,
      winner: this.winner,
      clues: this.phase === 'meeting' ? this.clues : undefined,
    }
  }

  // The living never see ghosts, or saboteurs hiding in vents.
  // ponytail: every living player is sent to everyone (wallhack-able); cull by distance if cheating matters.
  moves(withGhosts: boolean): Move[] {
    return [...this.players.values()].filter(p => withGhosts || (p.alive && p.vent === undefined)).map(p => [p.id, p.x, p.z, p.yaw, p.air, p.suit ? 1 : 0])
  }
}
