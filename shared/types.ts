// Constants, rules and socket.io event maps shared by client and server. Map layouts: maps.ts.
import type { Item, MapId } from './maps'
export const SPEED = 4 // m/s walk speed; the server's speed cap is derived from it
export const SPRINT = 1.5 // Shift runs at this times the walk speed
export const TICK_HZ = 20 // position updates per second, both directions
export const MAX_PLAYERS = 10
export const MIN_PLAYERS = 3 // override on the server with MIN_PLAYERS=1 for solo testing
// red, blue, green, yellow, purple, orange, cyan, pink, white, brown
export const COLORS = [0xe53935, 0x1e88e5, 0x43a047, 0xfdd835, 0x8e24aa, 0xfb8c00, 0x00acc1, 0xf06292, 0xeeeeee, 0x6d4c41]
// Who you look like to the others: the crew (built in code, client/src/character.ts) or one of the figures in
// client/src/people/. Any number of players can be the same one.
export const SKINS = ['crew', 'astronaut', 'wizard', 'ninja', 'knight', 'cyborg'] as const
// What the lobby offers (everyone starts as the first): just the ninja for now. The rest stay in SKINS, ready to offer again.
export const PICKABLE = [SKINS.indexOf('ninja')]

export const REACH = 2 // m along your aim, to use a panel
export const INTRO_MS = 9000 // a story map's opening cutscene (the crash, the balloon): nobody moves, kills or calls a meeting till it's over
export const OVER_MS = 90_000 // game over: the replay plays until the host takes everyone back to the lobby, or this long
export const RESULT_MS = 8000 // votes revealed, then the ejection screen; then play resumes
export const SAB_COOLDOWN = 30_000 // ms between sabotages, shared by all saboteurs (the first is ready 10 s in)
export const MELTDOWN_MS = 45_000 // fix the reactor in time or the saboteurs win
export const DOORS_MS = 10_000 // a locked room stays shut this long
export const LOCKOUT_MS = 15_000 // the moon: every airlock's outer door sealed this long, suit or not
export const FLARE_MS = 30_000 // the moon: get indoors (or into an airlock) before the solar flare hits
export const FLARE_COOLDOWN = 60_000 // a flare can kill several at once: the next sabotage waits longer
export const BREACH_MS = 40_000 // the moon: patch the hull before the module's air is gone
export const AIRLOCKS = 'Airlocks' // the doors sabotage's pseudo-room on maps with airlocks: the lockout
export const PRINT_CAP = 6000 // boot prints kept per round; past it the oldest go
export const DISGUISE_MS = 10_000 // a saboteur wears someone else's look this long (it takes a sabotage's cooldown)
export const TRAIL_MS = 45_000 // the detective reads a body only this soon after the kill
// How many names the detective's reading gives (the killer's look among them): more in a bigger room.
export const suspects = (players: number) => (players >= 8 ? 3 : 2)
export const GUARD_MS = 10_000 // the medic on guard: a kill on them fails, and they see who tried
export const GUARD_COOLDOWN = 30_000 // after a guard runs out, before the next
export const JESTER_FROM = 6 // players: fewer, and a jester leaves too few crew
export const HACK_MS = 30_000 // the hacker: each task done banks this long on the cameras, watched from anywhere
export const WARN_MS = 30_000 // a saboteur who hasn't killed past the host's limit is warned this long before everyone sees where they are
export const LIVE_MS = 3000 // then everyone sees where they are, as they move, this long
export const PING_MS = 15_000 // and then where they were last, this long
// wanted 0 = auto (1, or 2 from 7 players). Always fewer than half, and 0 below 3 players, so a solo test round doesn't end instantly.
export const saboteurCount = (players: number, wanted = 0) => Math.min(wanted || (players >= 7 ? 2 : 1), Math.floor((players - 1) / 2))

// Host settings, picked in the lobby: [label, default, min, max, step, unit]. The server clamps whatever it's sent.
export const SETTINGS = {
  saboteurs: ['Saboteurs', 0, 0, 3, 1, ''], // 0 = auto
  killCooldown: ['Kill cooldown', 40, 10, 60, 5, 's'], // the first kill is ready 10 s into the round
  killRange: ['Kill range', 2, 1, 3, 0.5, 'm'],
  speed: ['Walk speed', 4, 3, 6, 0.5, 'm/s'],
  tasks: ['Tasks each', 4, 2, 8, 1, ''],
  crewVision: ['Crew vision', 10, 5, 20, 1, 'm'],
  saboteurVision: ['Saboteur vision', 14, 5, 25, 1, 'm'],
  voiceRange: ['Proximity voice', 15, 5, 25, 1, 'm'],
  ghostWhispers: ['Ghost whispers', 1, 0, 1, 1, ''],
  discuss: ['Discussion', 15, 0, 60, 5, 's'], // meeting: talk first, voting opens after this
  vote: ['Voting', 30, 10, 120, 5, 's'], // closes early once every living player has voted
  meetings: ['Meetings each', 1, 0, 5, 1, ''],
  emergencyCooldown: ['Emergency cooldown', 15, 0, 60, 5, 's'],
  reveal: ['Eject reveals role', 1, 0, 1, 1, ''],
  sheriff: ['Sheriff', 1, 0, 1, 1, ''], // a crewmate with one shot: a saboteur dies, a crewmate costs the sheriff their life
  medic: ['Medic', 1, 0, 1, 1, ''], // a crewmate who shields someone between meetings: it stops one kill
  detective: ['Detective', 1, 0, 1, 1, ''], // a crewmate who reads a fresh body once between meetings: a few names, the killer's look among them
  jester: ['Jester', 1, 0, 1, 1, ''], // neither side (from JESTER_FROM players): wins alone if voted out
  hacker: ['Hacker', 1, 0, 1, 1, ''], // a crewmate whose every task banks HACK_MS on the cameras, from anywhere
  idle: ['Warn idle killer after', 20, 0, 120, 5, 's'], // no kill this long after it's ready: warned, WARN_MS later everyone sees where (0 = off)
  bots: ['Bots', 0, 0, 6, 1, ''], // fill seats at the start: play or practise with fewer people
} as const
export type Settings = Record<keyof typeof SETTINGS, number>
export const DEFAULTS = Object.fromEntries(Object.entries(SETTINGS).map(([k, v]) => [k, v[1]])) as Settings

// Every task is done in the world, at a 3D rig on its console (client/src/rigs.ts). key, readout and keypad are the two
// halves of a duo task (two players, two stations); riddle reads a riddle whose answer is a room, with a cache hidden in it.
export type Minigame = 'wires' | 'swipe' | 'hold' | 'simon' | 'switches' | 'glyphs' | 'order' | 'aim' | 'scrub' | 'valve' | 'sample' | 'key' | 'readout' | 'keypad' | 'riddle' | 'chisel' | 'tune' | 'stoke' | 'pump' | 'fuel' | 'sluice' | 'breach' | 'drill'
export const KEY_MS = 2000 // a duo's keys: both held this long
export const CODE_LEN = 4 // a duo's code: this many digits, 1-9
export const PAGE_LEN = 60 // a pager message's most characters
// lights and comms stay broken till fixed; meltdown, flare, breach and flood are timed (critical). Maps list theirs (sabotages).
// flood (Hollowmere): open every sluice before time's up, or the valley floods and the saboteurs win.
export type Sabotage = 'lights' | 'comms' | 'meltdown' | 'flare' | 'breach' | 'flood'
export type Death = 'flare' | 'breach' | 'shot' | 'misfire' // not a saboteur's kill: the station, or the sheriff's shot (misfire: the sheriff's own)
export type Role = 'sheriff' | 'medic' | 'detective' | 'jester' | 'hacker' // a crewmate's (the jester: on no side), if the host has them on
export type Winner = 'crew' | 'saboteurs' | 'jester'
export function shuffle<T>(a: T[]): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = (Math.random() * (i + 1)) | 0
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

export interface PlayerInfo {
  id: string
  name: string
  color: number // index into COLORS
  skin?: number // index into SKINS (none: the crew)
  // Only set when the viewer is allowed to know: saboteurs see each other, ghosts see ghosts, everyone at game over.
  saboteur?: boolean
  role?: Role // yours; everyone's at game over
  dead?: boolean
  voice?: boolean // has voice chat on
  cam?: boolean // has webcam on (VHS video meet)
  bot?: boolean // run by the server
}
export type ClueMove = [color: number, x: number, z: number, yaw: number, air: number, suit: 0 | 1, skin?: number]
export interface ClueFrame {
  t: number // ms offset from clip start
  moves: ClueMove[]
}
export interface ClueSkip {
  at: number // ms offset where VHS tape glitches/skips
  to: number // ms offset it jumps to
}
export interface ClueClip {
  id: string
  cam: number // index into map.cams
  duration: number // total tape length in ms
  frames: ClueFrame[] // redacted: frames inside [skip.at, skip.to) removed on server
  skips: ClueSkip[]
}
export interface Body {
  id: string
  x: number
  z: number
  color: number
  skin?: number // index into SKINS: the body looks like they did
  cause?: Death // not a kill: caught out in a flare, or in a breached module without a suit
}
export interface RadioState {
  stage: 1 | 2 // 1: duo frequency matched (noisy); 2: boosted to crew (1 random player dead-zoned)
  freq?: number[] // stage 2: 4-digit frequency to tune into (omitted if deafened)
  tuned?: boolean // true once you have tuned your handheld radio to the channel
  tx?: string // player currently holding the one-way push-to-talk lock
  deaf?: string // set to your id if you are the dead-zoned player who cannot hear stage 2
}
export interface PublicRoom {
  code: string
  host: string
  map: MapId
  players: number
  max: number
}
// Each player gets their own copy: the server leaves out what they mustn't know.
export interface RoomState {
  code: string
  you: string // your player id: kept when you reconnect, unlike socket.id
  hostId: string
  public?: boolean // listed on the homepage so solo players can join
  phase: 'lobby' | 'playing' | 'meeting' | 'over'
  map: MapId // the host picks it in the lobby
  minPlayers: number
  settings: Settings
  players: PlayerInfo[]
  tasks: number[] // your unfinished stations (fake ones if you're a saboteur)
  taskBar: number // crew progress, 0..1
  bodies: Body[]
  killIn: number // ms until your kill is ready
  button: boolean // you still have an emergency meeting
  buttons?: number // emergency meetings left
  meetingIn?: number // ms until emergency button cooldown ends
  meeting?: Meeting
  sabotage?: { kind: Sabotage; endIn?: number; held?: number; room?: string; done?: number[] } // timed ones: ms left; meltdown: panels held (of 2); breach: which module; flood: the sluices opened (fix indices)
  doors?: { room: string; endIn: number } // locked by the saboteurs
  sabIn: number // saboteurs: ms until the next sabotage
  introIn: number // ms until the opening cutscene ends (a story map; 0 = none, or over)
  vent?: number // the vent you're hiding in
  disguise?: { as: string; endIn: number } // a saboteur: whose look you're wearing, for how long
  shot?: boolean // the sheriff: your shot is spent
  shield?: string // the medic: who you're shielding ('' = it saved someone; a new one after the next meeting)
  guardIn?: number // the medic: ms left on guard (killIn: till the next guard)
  hack?: number // the hacker: ms on the cameras banked
  hackIn?: number // the hacker: ms left of the watch you're on
  exposeIn?: number // a living saboteur: ms till everyone's shown where you are, unless you kill first
  pings?: { x: number; z: number }[] // idle saboteurs shown: where they are (LIVE_MS), then where they were last (PING_MS)
  examined?: boolean // the detective: you've read a body since the last meeting
  clue?: string[] // the detective: the names your last reading gave, shuffled (one looked like the killer); the medic: who tried to kill you
  winner?: Winner
  clues?: ClueClip[] // overhead CCTV clue clips shown during meetings
  duo?: DuoView // your team task, till it's done
  hunt?: Hunt // a riddle you've read, till you find its cache
  radio?: RadioState // jungle radio channel (stage 1 duo, stage 2 crew)
  surgeIn?: number // undercity: ms left of the 30 s grid surge (doors unlocked + boosted vision)
  preCool?: boolean // selene: reactor pre-cooled (+15 s sab cooldown)
  overIn?: number // game over: ms until everyone is back in the lobby (the host can go sooner)
}
// A team task: you and a partner at two stations. key: both hold your keys at once. code: the reader sees a code at
// theirs (readout) and must get it to the other, who enters it at the keypad. The partner may be a saboteur, who can
// help (it counts for the crew) or not: stay away, or lie about the code. Gone (left, or known to be dead): you finish it alone.
export interface DuoView {
  station: number // yours
  other: number // theirs
  partner: string // their id
  kind: 'key' | 'code'
  held?: boolean // key: they're holding theirs now
  read?: boolean // code: the reader has seen it
  code?: number[] // code: the reader, once read; the keypad, if the reader's gone
  wrong: number // code: wrong entries so far
  solo?: boolean // they're gone: yours alone does it
}
// A riddle read at its station: its answer is a room, where a cache is hidden (you alone see it) at x, z.
// ponytail: x, z are sent with the riddle, so a hacked client can skip solving it; send them on arrival if that matters.
export interface Hunt {
  station: number
  riddle: string
  x: number
  z: number
}
export interface Meeting {
  caller: string
  body?: string // whose body was reported; none = emergency button
  stage: 'discuss' | 'vote' | 'result'
  endIn: number // ms until this stage ends
  voted: string[] // who has voted (not for whom, until the result)
  votes?: Record<string, string> // result: voter -> target id, '' = skip
  ejected?: string // result: who was voted out; none = nobody (tie or skip)
  saboteur?: boolean // result: whether they were a saboteur
  jester?: boolean // result: they were the jester (always told: it ends the round)
}
// air: m off the floor (a jump or a moon hop); suit: in a space suit; carry: what they're carrying between two steps of a task
export type Move = [id: string, x: number, z: number, yaw: number, air: number, suit: 0 | 1, carry: Item | '']

// After a round: everyone's path and what happened, for the replay. Only sent once the round is over.
// frames: every STEP ms of play (meetings skipped), one number per player in `players` order: -1 if they'd left, else
// ((round(x * 10) * 2000 + round(z * 10)) * 4 + flags), flags: 1 dead, 2 in a vent.
export interface Replay {
  map: MapId
  winner?: Winner
  step: number
  players: { id: string; name: string; color: number; saboteur: boolean; role?: Role; tasks?: number; bot?: boolean }[] // tasks: done (the crew's)
  frames: number[]
  events: ReplayEvent[]
}
// t: ms of play. kill: a killed b (what 'disguised': in someone else's look); death: b died of `what` (flare/breach);
// shoot: the sheriff a shot b (what 'hit': a saboteur; 'miss': a crewmate, and a died); shield: the medic's shield saved b
// from a (what 'guard': b is the medic, on guard); vent: a went in, hopped or (what 'out') came out at x,z; sabotage: a broke `what` (room: where; 'disguise': as
// b); fix: a fixed `what`; meeting: a called it (b: whose body); eject: b was voted out (none: nobody); expose: a sat idle
// too long, and everyone was shown x,z.
export interface ReplayEvent {
  t: number
  kind: 'kill' | 'death' | 'shoot' | 'shield' | 'vent' | 'sabotage' | 'fix' | 'meeting' | 'eject' | 'expose'
  a?: string
  b?: string
  x?: number
  z?: number
  what?: string
  room?: string
}
export const pack = (x: number, z: number, dead: boolean, vent: boolean) => (Math.round(x * 10) * 2000 + Math.round(z * 10)) * 4 + (dead ? 1 : 0) + (vent ? 2 : 0)
export const unpack = (v: number) => ({ x: Math.floor(v / 8000) / 10, z: (Math.floor(v / 4) % 2000) / 10, dead: !!(v & 1), vent: !!(v & 2) })

export interface ServerToClient {
  room: (state: RoomState) => void
  moves: (moves: Move[], at: number) => void // at: the server's clock (ms, monotonic), for smooth interpolation
  teleport: (x: number, z: number) => void
  killed: (by: string, cause?: Death) => void // by: the saboteur, or the sheriff (shot), or who they shot (misfire); '' for a flare or a breach
  note: (title: string, text: string) => void // something only you should hear about (the medic's shield at work)
  prints: (list: number[], from: number) => void // boot prints [x, z, yaw, foot, …]; from: the first one's number this round (0: start afresh)
  replay: (r: Replay) => void // at game over, and on rejoining before the next round
  fx: (station: number, by: string) => void // a crewmate finished a visual task there: everyone sees it (never a saboteur's)
  page: (from: string, text: string) => void // your duo partner paged you
  chat: (from: string, text: string, ghost: boolean) => void
  signal: (from: string, data: unknown) => void // voice chat handshake, relayed from another player
  whispers: (list: [id: string, x: number, z: number][]) => void // ghosts within 9 m of a living saboteur
  kicked: () => void // removed from the room by the host
  lost: () => void // you have no seat (server restarted, or you were gone over 30 s)
  ice: (servers: IceServer[]) => void // the voice relay (TURN) and a short-lived login for it, on connecting
  rooms: (list: PublicRoom[]) => void // open public rooms, for the homepage
  stats: (s: { games: number }) => void // total rooms ever created, shown as games played
}
export type IceServer = { urls: string | string[]; username?: string; credential?: string }
export interface ClientToServer {
  join: (code: string | null, name: string, ack: (error?: string) => void) => void // null code = create a room
  public: (on: boolean) => void // host: list or unlist this room on the homepage
  color: (color: number) => void
  skin: (skin: number) => void // index into SKINS, in the lobby
  map: (map: MapId) => void // host, in the lobby
  settings: (s: Partial<Settings>) => void // host, in the lobby
  move: (x: number, z: number, yaw: number, air?: number, suit?: boolean) => void
  start: (ack: (error?: string) => void) => void
  leave: () => void // non-host: leave the room
  kick: (target: string) => void // host: remove a player from the room
  lobby: () => void // host, at game over: everyone back to the lobby now
  kill: (target: string) => void
  shoot: (target: string) => void // the sheriff
  shield: (target: string) => void // the medic
  guard: () => void // the medic: on guard for GUARD_MS
  hack: (on: boolean) => void // the hacker: watch the cameras on what's banked, or stop (the rest stays banked)
  examine: (body: string) => void // the detective
  task: (station: number) => void
  meeting: (body: string | null) => void // report this body, or null = press the emergency button
  vote: (target: string | null) => void // null = skip
  chat: (text: string) => void
  vent: (vent: number | null) => void // saboteurs: hide in or hop to this vent, null = climb out
  sabotage: (kind: Sabotage | 'doors' | 'disguise', room?: string) => void // disguise: room is whose look
  fix: (panel: number | null) => void // index into the map's fixes: finished its panel; meltdown: holding it (null = let go)
  hold: (station: number | null) => void // a duo's key: holding it (null = let go)
  radioTune: (freq: number[]) => void // tune your handheld radio to the boosted frequency
  radioTx: (on: boolean) => void // hold/release the one-way radio push-to-talk lock
  read: (station: number) => void // a duo's readout (see the code) or a riddle (get it, and its cache)
  enter: (station: number, code: number[]) => void // a duo's keypad
  page: (text: string, ack: (error?: string) => void) => void // a short message to your duo partner
  voice: (on: boolean) => void
  cam: (on: boolean) => void
  signal: (to: string, data: unknown) => void // WebRTC offer/answer/ICE for one player in your room
}
