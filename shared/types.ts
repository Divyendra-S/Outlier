// Constants, rules and socket.io event maps shared by client and server. Map layouts: maps.ts.
import type { MapId } from './maps'
export const SPEED = 4 // m/s walk speed; the server's speed cap is derived from it
export const TICK_HZ = 20 // position updates per second, both directions
export const MAX_PLAYERS = 10
export const MIN_PLAYERS = 3 // override on the server with MIN_PLAYERS=1 for solo testing
// red, blue, green, yellow, purple, orange, cyan, pink, white, brown
export const COLORS = [0xe53935, 0x1e88e5, 0x43a047, 0xfdd835, 0x8e24aa, 0xfb8c00, 0x00acc1, 0xf06292, 0xeeeeee, 0x6d4c41]

export const REACH = 2 // m along your aim, to use a panel
export const END_MS = 8000 // game-over screen, then everyone is back in the lobby
export const RESULT_MS = 8000 // votes revealed, then the ejection screen; then play resumes
export const SAB_COOLDOWN = 30_000 // ms between sabotages, shared by all saboteurs (the first is ready 10 s in)
export const MELTDOWN_MS = 45_000 // fix the reactor in time or the saboteurs win
export const DOORS_MS = 10_000 // a locked room stays shut this long
// wanted 0 = auto (1, or 2 from 7 players). Always fewer than half, and 0 below 3 players, so a solo test round doesn't end instantly.
export const saboteurCount = (players: number, wanted = 0) => Math.min(wanted || (players >= 7 ? 2 : 1), Math.floor((players - 1) / 2))

// Host settings, picked in the lobby: [label, default, min, max, step, unit]. The server clamps whatever it's sent.
export const SETTINGS = {
  saboteurs: ['Saboteurs', 0, 0, 3, 1, ''], // 0 = auto
  killCooldown: ['Kill cooldown', 20, 10, 60, 5, 's'], // the first kill is ready 10 s into the round
  killRange: ['Kill range', 2, 1, 3, 0.5, 'm'],
  speed: ['Walk speed', 4, 3, 6, 0.5, 'm/s'],
  tasks: ['Tasks each', 4, 2, 8, 1, ''],
  crewVision: ['Crew vision', 10, 5, 20, 1, 'm'],
  saboteurVision: ['Saboteur vision', 14, 5, 25, 1, 'm'],
  discuss: ['Discussion', 15, 0, 60, 5, 's'], // meeting: talk first, voting opens after this
  vote: ['Voting', 30, 10, 120, 5, 's'], // closes early once every living player has voted
  reveal: ['Eject reveals role', 1, 0, 1, 1, ''],
} as const
export type Settings = Record<keyof typeof SETTINGS, number>
export const DEFAULTS = Object.fromEntries(Object.entries(SETTINGS).map(([k, v]) => [k, v[1]])) as Settings

export type Minigame = 'wires' | 'swipe' | 'hold' | 'simon' | 'switches' | 'glyphs' | 'order'
export type Sabotage = 'lights' | 'comms' | 'meltdown'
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
  // Only set when the viewer is allowed to know: saboteurs see each other, ghosts see ghosts, everyone at game over.
  saboteur?: boolean
  dead?: boolean
  voice?: boolean // has voice chat on
  cam?: boolean // has webcam on (VHS video meet)
}
export type ClueMove = [color: number, x: number, z: number, yaw: number, air: number, suit: 0 | 1]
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
}
// Each player gets their own copy: the server leaves out what they mustn't know.
export interface RoomState {
  code: string
  you: string // your player id: kept when you reconnect, unlike socket.id
  hostId: string
  phase: 'lobby' | 'playing' | 'meeting' | 'over'
  map: MapId // the host picks it in the lobby
  minPlayers: number
  settings: Settings
  players: PlayerInfo[]
  tasks: number[] // your unfinished stations (fake ones if you're a saboteur)
  taskBar: number // crew progress, 0..1
  bodies: Body[]
  killIn: number // ms until your kill is ready
  button: boolean // you still have your emergency meeting
  meeting?: Meeting
  sabotage?: { kind: Sabotage; endIn?: number; held?: number } // meltdown: ms left, panels held (of 2)
  doors?: { room: string; endIn: number } // locked by the saboteurs
  sabIn: number // saboteurs: ms until the next sabotage
  vent?: number // the vent you're hiding in
  winner?: 'crew' | 'saboteurs'
  clues?: ClueClip[] // overhead CCTV clue clips shown during meetings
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
}
export type Move = [id: string, x: number, z: number, yaw: number, air: number, suit: 0 | 1] // air: m off the floor (a moon hop); suit: in a space suit

export interface ServerToClient {
  room: (state: RoomState) => void
  moves: (moves: Move[], at: number) => void // at: the server's clock (ms, monotonic), for smooth interpolation
  teleport: (x: number, z: number) => void
  killed: (by: string) => void
  chat: (from: string, text: string, ghost: boolean) => void
  signal: (from: string, data: unknown) => void // voice chat handshake, relayed from another player
  lost: () => void // you have no seat (server restarted, or you were gone over 30 s)
}
export interface ClientToServer {
  join: (code: string | null, name: string, ack: (error?: string) => void) => void // null code = create a room
  color: (color: number) => void
  map: (map: MapId) => void // host, in the lobby
  settings: (s: Partial<Settings>) => void // host, in the lobby
  move: (x: number, z: number, yaw: number, air?: number, suit?: boolean) => void
  start: (ack: (error?: string) => void) => void
  kill: (target: string) => void
  task: (station: number) => void
  meeting: (body: string | null) => void // report this body, or null = press the emergency button
  vote: (target: string | null) => void // null = skip
  chat: (text: string) => void
  vent: (vent: number | null) => void // saboteurs: hide in or hop to this vent, null = climb out
  sabotage: (kind: Sabotage | 'doors', room?: string) => void
  fix: (panel: number | null) => void // index into FIXES: finished its panel; meltdown: holding it (null = let go)
  voice: (on: boolean) => void
  cam: (on: boolean) => void
  signal: (to: string, data: unknown) => void // WebRTC offer/answer/ICE for one player in your room
}
