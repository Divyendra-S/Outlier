// Map layouts, shared by client (geometry) and server (where tasks, vents and panels are).
import type { Minigame, Sabotage } from './types'

// A rect of 1 m floor cells [x, x+w) × [z, z+d). Overlapping rects open into each other; every
// empty cell touching a floor cell becomes a wall. Rooms come first: where a hall overlaps a room,
// the room owns the cell. Rooms are named (an L-shaped room is two touching rects with one name,
// the first being the main one); corridors are all named 'Hall'.
export interface Area { name: string; color: number; x: number; z: number; w: number; d: number }
export interface GameMap {
  title: string
  spawn: { x: number; z: number } // the meeting table; players spawn and are seated in a ring around it
  areas: Area[]
  stations: { room: string; name: string; game: Minigame; x: number; z: number }[] // task panels
  vents: { room: string; x: number; z: number; group: number }[] // saboteurs hop between vents of one group
  fixes: { kind: Sabotage; room: string; name: string; game?: Minigame; x: number; z: number }[] // meltdown: two panels, held at once
  screens: { kind: 'cams' | 'admin'; room: string; x: number; z: number }[] // the security camera monitor and the admin map table
  cams: { name: string; x: number; z: number; lx: number; lz: number }[] // 4 ceiling cameras: where they hang, what they look at
}

const HALL = 0x2b6cff
const TRAIL = 0x2f8f4f

export type MapId = 'cyberpunk' | 'jungle'
export const MAPS: Record<MapId, GameMap> = {
  // ~72 x 57 m, no grid: a long market street along the top, a zigzag skyway down to the Plaza, back alleys that bend,
  // an L-shaped arcade and medbay. Every room has two ways in (loops, no dead ends to get cornered in).
  cyberpunk: {
    title: 'Neon Station',
    spawn: { x: 36, z: 29.5 },
    areas: [
      { name: 'Plaza', color: 0x00e5ff, x: 28, z: 24, w: 17, d: 12 },
      { name: 'Market', color: 0xff7a1a, x: 12, z: 3, w: 34, d: 7 },
      { name: 'Arcade', color: 0xffe14d, x: 2, z: 2, w: 8, d: 15 },
      { name: 'Arcade', color: 0xffe14d, x: 10, z: 11, w: 6, d: 6 }, // the back room
      { name: 'Comms', color: 0xb14dff, x: 52, z: 2, w: 11, d: 9 },
      { name: 'Data Core', color: 0x00ffc8, x: 60, z: 16, w: 11, d: 19 },
      { name: 'Medbay', color: 0x39ff88, x: 58, z: 42, w: 13, d: 8 },
      { name: 'Medbay', color: 0x39ff88, x: 63, z: 50, w: 8, d: 6 }, // the ward
      { name: 'Storage', color: 0xc8d8ff, x: 33, z: 44, w: 20, d: 12 },
      { name: 'Reactor', color: 0xff3355, x: 2, z: 24, w: 14, d: 15 },
      { name: 'Security', color: 0xff2bd6, x: 17, z: 45, w: 10, d: 8 },
      { name: 'Hall', color: HALL, x: 9, z: 5, w: 4, d: 3 }, // arcade - market
      { name: 'Hall', color: HALL, x: 45, z: 4, w: 8, d: 2 }, // market - comms, a narrow alley
      { name: 'Hall', color: HALL, x: 18, z: 8, w: 5, d: 5 }, // the skyway, zigzagging down from the market to the plaza
      { name: 'Hall', color: HALL, x: 21, z: 11, w: 5, d: 5 },
      { name: 'Hall', color: HALL, x: 24, z: 14, w: 5, d: 5 },
      { name: 'Hall', color: HALL, x: 27, z: 17, w: 5, d: 5 },
      { name: 'Hall', color: HALL, x: 30, z: 20, w: 5, d: 5 },
      { name: 'Hall', color: HALL, x: 61, z: 10, w: 3, d: 7 }, // comms - data core
      { name: 'Hall', color: HALL, x: 44, z: 28, w: 8, d: 3 }, // plaza - data core, a Z bend
      { name: 'Hall', color: HALL, x: 49, z: 20, w: 3, d: 11 },
      { name: 'Hall', color: HALL, x: 49, z: 20, w: 12, d: 3 },
      { name: 'Hall', color: HALL, x: 5, z: 16, w: 2, d: 9 }, // arcade - reactor, a narrow alley
      { name: 'Hall', color: HALL, x: 15, z: 30, w: 8, d: 3 }, // reactor - plaza, with a kink
      { name: 'Hall', color: HALL, x: 21, z: 32, w: 8, d: 3 },
      { name: 'Hall', color: HALL, x: 8, z: 38, w: 3, d: 10 }, // reactor - security
      { name: 'Hall', color: HALL, x: 8, z: 46, w: 10, d: 3 },
      { name: 'Hall', color: HALL, x: 26, z: 48, w: 8, d: 3 }, // security - storage
      { name: 'Hall', color: HALL, x: 37, z: 35, w: 4, d: 10 }, // plaza - storage, the wide one
      { name: 'Hall', color: HALL, x: 52, z: 46, w: 7, d: 3 }, // storage - medbay
      { name: 'Hall', color: HALL, x: 64, z: 34, w: 3, d: 9 }, // data core - medbay
    ],
    stations: [
      { room: 'Plaza', name: 'Reboot terminal', game: 'simon', x: 41, z: 24.6 },
      { room: 'Plaza', name: 'Check in ID', game: 'swipe', x: 31, z: 35.4 },
      { room: 'Market', name: 'Restock vendor', game: 'order', x: 15, z: 3.6 },
      { room: 'Market', name: 'Fix neon sign', game: 'wires', x: 40, z: 3.6 },
      { room: 'Arcade', name: 'Reset cabinets', game: 'simon', x: 5, z: 2.6 },
      { room: 'Arcade', name: 'Empty token box', game: 'hold', x: 13, z: 16.4 },
      { room: 'Comms', name: 'Sync uplink', game: 'hold', x: 57, z: 2.6 },
      { room: 'Comms', name: 'Patch relay', game: 'wires', x: 62.3, z: 6 },
      { room: 'Data Core', name: 'Defrag servers', game: 'order', x: 67, z: 16.6 },
      { room: 'Data Core', name: 'Cool the core', game: 'hold', x: 70.3, z: 26 },
      { room: 'Medbay', name: 'Run bio-scan', game: 'hold', x: 67, z: 55.4 },
      { room: 'Storage', name: 'Pump coolant', game: 'hold', x: 36, z: 55.4 },
      { room: 'Storage', name: 'Rewire cargo lift', game: 'wires', x: 49, z: 55.4 },
      { room: 'Reactor', name: 'Calibrate core', game: 'simon', x: 10, z: 24.6 },
      { room: 'Reactor', name: 'Splice power line', game: 'wires', x: 2.7, z: 30 },
      { room: 'Security', name: 'Badge in', game: 'swipe', x: 22, z: 52.4 },
    ],
    vents: [
      { room: 'Comms', x: 53.5, z: 9.5, group: 0 },
      { room: 'Data Core', x: 69.5, z: 33.5, group: 0 },
      { room: 'Medbay', x: 59.5, z: 48.5, group: 0 },
      { room: 'Market', x: 44.5, z: 8.5, group: 1 },
      { room: 'Plaza', x: 43.5, z: 34.5, group: 1 },
      { room: 'Storage', x: 51.5, z: 44.5, group: 1 },
      { room: 'Arcade', x: 2.5, z: 15.5, group: 2 },
      { room: 'Reactor', x: 14.5, z: 25.5, group: 2 },
      { room: 'Security', x: 25.5, z: 51.5, group: 2 },
    ],
    fixes: [
      { kind: 'lights', room: 'Storage', name: 'Reset breakers', game: 'switches', x: 47, z: 44.6 },
      { kind: 'comms', room: 'Comms', name: 'Reboot comms', game: 'wires', x: 56, z: 10.4 },
      { kind: 'meltdown', room: 'Reactor', name: 'Hold reactor panel', x: 3, z: 24.6 },
      { kind: 'meltdown', room: 'Reactor', name: 'Hold reactor panel', x: 14, z: 38.4 },
    ],
    screens: [
      { kind: 'cams', room: 'Security', x: 21, z: 45.6 },
      { kind: 'admin', room: 'Data Core', x: 60.7, z: 30 },
    ],
    cams: [
      { name: 'Market street', x: 45.5, z: 3.5, lx: 14, lz: 9 },
      { name: 'Skyway', x: 18.5, z: 8.5, lx: 33, lz: 23 },
      { name: 'Reactor tunnel', x: 15.5, z: 30.5, lx: 28, lz: 34 },
      { name: 'Storage', x: 33.5, z: 44.5, lx: 52, lz: 55 },
    ],
  },
  // ~71 x 56 m: camps in clearings joined by winding trails; the river cuts off the east bank and three bridges cross it.
  jungle: {
    title: 'Jungle Outpost',
    spawn: { x: 28, z: 25.5 },
    areas: [
      { name: 'Camp', color: 0xffa040, x: 20, z: 20, w: 15, d: 12 },
      { name: 'Helipad', color: 0x40c8ff, x: 18, z: 2, w: 16, d: 10 },
      { name: 'Greenhouse', color: 0x60ff70, x: 2, z: 4, w: 11, d: 13 },
      { name: 'Radio', color: 0xc080ff, x: 56, z: 2, w: 10, d: 10 },
      { name: 'Generator', color: 0xff4040, x: 3, z: 24, w: 11, d: 10 },
      { name: 'Boathouse', color: 0xff70c0, x: 49, z: 20, w: 12, d: 10 },
      { name: 'Mine', color: 0x9fd0ff, x: 2, z: 42, w: 9, d: 13 },
      { name: 'Mine', color: 0x9fd0ff, x: 11, z: 49, w: 9, d: 6 }, // the side tunnel
      { name: 'Temple', color: 0xffe070, x: 24, z: 40, w: 17, d: 14 },
      { name: 'Lab', color: 0x40ffd0, x: 58, z: 38, w: 12, d: 12 },
      { name: 'Hall', color: TRAIL, x: 12, z: 6, w: 7, d: 3 }, // greenhouse - helipad
      { name: 'Hall', color: TRAIL, x: 28, z: 10, w: 4, d: 4 }, // helipad - camp, stepping down the hill
      { name: 'Hall', color: TRAIL, x: 26, z: 12, w: 4, d: 4 },
      { name: 'Hall', color: TRAIL, x: 24, z: 14, w: 4, d: 4 },
      { name: 'Hall', color: TRAIL, x: 22, z: 16, w: 4, d: 5 },
      { name: 'Hall', color: TRAIL, x: 33, z: 7, w: 10, d: 3 }, // helipad - radio, jogging north onto the bridge
      { name: 'Hall', color: TRAIL, x: 40, z: 3, w: 3, d: 7 },
      { name: 'Hall', color: TRAIL, x: 40, z: 3, w: 17, d: 3 },
      { name: 'Hall', color: TRAIL, x: 6, z: 16, w: 3, d: 9 }, // greenhouse - generator
      { name: 'Hall', color: TRAIL, x: 13, z: 27, w: 8, d: 3 }, // generator - camp
      { name: 'Hall', color: TRAIL, x: 34, z: 22, w: 16, d: 3 }, // camp - boathouse (bridge)
      { name: 'Hall', color: TRAIL, x: 57, z: 11, w: 3, d: 10 }, // radio - boathouse
      { name: 'Hall', color: TRAIL, x: 59, z: 29, w: 3, d: 10 }, // boathouse - lab
      { name: 'Hall', color: TRAIL, x: 28, z: 31, w: 3, d: 5 }, // camp - temple, a dogleg
      { name: 'Hall', color: TRAIL, x: 28, z: 34, w: 8, d: 3 },
      { name: 'Hall', color: TRAIL, x: 33, z: 34, w: 3, d: 7 },
      { name: 'Hall', color: TRAIL, x: 5, z: 33, w: 3, d: 10 }, // generator - mine
      { name: 'Hall', color: TRAIL, x: 19, z: 50, w: 6, d: 3 }, // mine - temple
      { name: 'Hall', color: TRAIL, x: 40, z: 45, w: 19, d: 3 }, // temple - lab (bridge)
    ],
    stations: [
      { room: 'Camp', name: 'Log samples', game: 'order', x: 31, z: 20.6 },
      { room: 'Camp', name: 'Cook rations', game: 'hold', x: 25, z: 31.4 },
      { room: 'Helipad', name: 'Refuel chopper', game: 'hold', x: 21, z: 2.6 },
      { room: 'Helipad', name: 'Check rotors', game: 'simon', x: 21, z: 11.4 },
      { room: 'Greenhouse', name: 'Water seedlings', game: 'hold', x: 5, z: 4.6 },
      { room: 'Greenhouse', name: 'Sort seeds', game: 'order', x: 11, z: 16.4 },
      { room: 'Radio', name: 'Tune radio', game: 'wires', x: 62, z: 2.6 },
      { room: 'Radio', name: 'Send report', game: 'swipe', x: 65.3, z: 8 },
      { room: 'Generator', name: 'Prime generator', game: 'wires', x: 10, z: 33.4 },
      { room: 'Boathouse', name: 'Patch the boat', game: 'wires', x: 53, z: 29.4 },
      { room: 'Boathouse', name: 'Fill fuel cans', game: 'hold', x: 60.3, z: 25 },
      { room: 'Mine', name: 'Drill core', game: 'hold', x: 15, z: 54.4 },
      { room: 'Mine', name: 'Sort ore', game: 'order', x: 2.7, z: 46 },
      { room: 'Temple', name: 'Decode glyphs', game: 'glyphs', x: 32, z: 53.4 },
      { room: 'Lab', name: 'Analyze sample', game: 'hold', x: 64, z: 49.4 },
      { room: 'Lab', name: 'Scan ID', game: 'swipe', x: 69.3, z: 42 },
    ],
    vents: [
      { room: 'Radio', x: 65.5, z: 11.5, group: 0 },
      { room: 'Boathouse', x: 49.5, z: 29.5, group: 0 },
      { room: 'Lab', x: 58.5, z: 49.5, group: 0 },
      { room: 'Helipad', x: 18.5, z: 11.5, group: 1 },
      { room: 'Camp', x: 34.5, z: 31.5, group: 1 },
      { room: 'Temple', x: 40.5, z: 53.5, group: 1 },
      { room: 'Greenhouse', x: 2.5, z: 16.5, group: 2 },
      { room: 'Generator', x: 13.5, z: 24.5, group: 2 },
      { room: 'Mine', x: 19.5, z: 54.5, group: 2 },
    ],
    fixes: [
      { kind: 'lights', room: 'Greenhouse', name: 'Reset floodlights', game: 'switches', x: 2.7, z: 10 },
      { kind: 'comms', room: 'Radio', name: 'Reboot radio', game: 'wires', x: 62, z: 11.4 },
      { kind: 'meltdown', room: 'Generator', name: 'Hold generator valve', x: 3.7, z: 24.6 },
      { kind: 'meltdown', room: 'Generator', name: 'Hold generator valve', x: 13.3, z: 33.4 },
    ],
    screens: [
      { kind: 'cams', room: 'Radio', x: 56.7, z: 8 },
      { kind: 'admin', room: 'Lab', x: 66, z: 38.6 },
    ],
    cams: [
      { name: 'Helipad', x: 33.5, z: 2.5, lx: 19, lz: 11 },
      { name: 'East bridge', x: 34.5, z: 22.5, lx: 50, lz: 24.5 },
      { name: 'Temple', x: 24.5, z: 40.5, lx: 40, lz: 53 },
      { name: 'Mine', x: 2.5, z: 42.5, lx: 10, lz: 54 },
    ],
  },
}
export const isMap = (id: unknown): id is MapId => typeof id === 'string' && Object.hasOwn(MAPS, id)
export const mainRects = (m: GameMap) => m.areas.filter((a, i) => a.name !== 'Hall' && m.areas.findIndex(b => b.name === a.name) === i)
export const roomsOf = (m: GameMap) => [...new Set(m.stations.map(s => s.room))] // every room has a task: the doors you can lock

export function grid(areas: Area[]) {
  const W = Math.max(...areas.map(a => a.x + a.w)) + 1
  const D = Math.max(...areas.map(a => a.z + a.d)) + 1
  const cells: (Area | undefined)[] = new Array(W * D)
  for (const a of areas) for (let z = a.z; z < a.z + a.d; z++) for (let x = a.x; x < a.x + a.w; x++) cells[x + z * W] ??= a
  const at = (x: number, z: number) => (x < 0 || z < 0 || x >= W || z >= D ? undefined : cells[x + z * W])
  return { W, D, at }
}
