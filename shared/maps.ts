// Map layouts, shared by client (geometry) and server (where tasks, vents and panels are, and how high the floor is there).
import type { Minigame, Sabotage } from './types'

// The world is a grid of 1 m cells. Each cell belongs to the first area in the list whose shape covers its centre:
// a rect, an oval, or a trail (everything within r of a line of points). Rooms and trails are floor; water and land
// are not, and the floor's edge against them is a wall. Rooms are flat at `y`; a trail's height runs along its points,
// so trails are the ramps and stairs between levels. Where two floors meet more than STEP apart there's a ledge:
// you can drop off it but not climb it.
export interface Area {
  name: string // rooms by name (an L-shaped room is two areas with one name, the first being the main one); 'Hall' for trails; '' for water and land
  color: number
  x: number; z: number; w: number; d: number // bounds
  y: number // floor height; for water and land, their surface
  oval?: boolean
  path?: number[][] // a trail's points, [x, z, y]
  r?: number // a trail's half-width
  kind?: 'cave' | 'bridge' | 'water' | 'land' // cave: roofed over; bridge: planks on posts; water and land: not floor
}
export interface GameMap {
  title: string
  spawn: { x: number; z: number } // the meeting table; players spawn and are seated in a ring around it
  land: [base: number, vary: number] // height of the ground where no area is (in the city: rooftops, base + up to `vary`)
  areas: Area[]
  stations: { room: string; name: string; game: Minigame; x: number; z: number }[] // task panels
  vents: { room: string; x: number; z: number; group: number }[] // saboteurs hop between vents of one group
  fixes: { kind: Sabotage; room: string; name: string; game?: Minigame; x: number; z: number }[] // meltdown: two panels, held at once
  screens: { kind: 'cams' | 'admin'; room: string; x: number; z: number }[] // the security camera monitor and the admin map table
  cams: { name: string; x: number; z: number; lx: number; lz: number }[] // 4 cameras: where they hang, what they look at
  lift?: { x: number; z: number; stops: [number, number][] } // a glass lift: its shaft at x,z; it carries you to the stop on the other level
}
export const STEP = 0.5 // m: the highest step you can walk up

const rect = (name: string, color: number, x: number, z: number, w: number, d: number, y = 0, kind?: Area['kind']): Area => ({ name, color, x, z, w, d, y, kind })
const oval = (name: string, color: number, cx: number, cz: number, rx: number, rz: number, y = 0, kind?: Area['kind']): Area => ({ ...rect(name, color, cx - rx, cz - rz, 2 * rx, 2 * rz, y, kind), oval: true })
const line = (name: string, color: number, r: number, points: number[][], kind?: Area['kind']): Area => {
  const path = points.map(([x, z, y = 0]) => [x, z, y])
  const xs = path.map(p => p[0]), zs = path.map(p => p[1])
  const x = Math.min(...xs) - r, z = Math.min(...zs) - r
  return { name, color, x, z, w: Math.max(...xs) + r - x, d: Math.max(...zs) + r - z, y: path[0][2], path, r, kind }
}
const land = (a: Area): Area => ({ ...a, name: '', kind: 'land' })

const HALL = 0x5a6a80
const TRAIL = 0x6a7a4a
const WATER = 0x2a6a8a
const ACID = 0x4a8a3a
const trail = (r: number, points: number[][], kind?: Area['kind']) => line('Hall', TRAIL, r, points, kind)
// Points round a circle from angle a0 to a1 (degrees; 90 is +z), climbing from y0 to y1: a stair spiralling round a
// tower or a trunk. One turn at most, less a gap: the heightfield can't stack a stair over itself.
const arc = (cx: number, cz: number, R: number, a0: number, a1: number, y0: number, y1: number, n = 20) =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180
    return [cx + R * Math.cos(a), cz + R * Math.sin(a), y0 + ((y1 - y0) * i) / n]
  })
const street = (r: number, points: number[][], kind?: Area['kind']) => line('Hall', HALL, r, points, kind)

export type MapId = 'cyberpunk' | 'jungle'
export const MAPS: Record<MapId, GameMap> = {
  // ~76 x 60 m, three levels: streets, sky decks at 5 m on the north, east and west, and a toxic canal sunk across the south.
  // Ramps and bridges join the levels; two covered tunnels; every room has two ways in.
  cyberpunk: {
    title: 'Undercity',
    spawn: { x: 36, z: 28 },
    land: [9, 15],
    areas: [
      rect('Plaza', 0x5ab4c8, 28, 22, 16, 12),
      rect('Market', 0xe0a050, 6, 3, 28, 7),
      rect('Arcade', 0xb08ad0, 2, 12, 10, 9),
      rect('Maglev', 0x8ab0e0, 44, 2, 24, 8, 5),
      rect('Server Farm', 0x5ac8a8, 56, 16, 14, 14, 5),
      rect('Reactor', 0xd06050, 3, 24, 13, 12),
      rect('Security', 0xc07090, 5, 46, 12, 9, 5),
      rect('Docks', 0xa0a890, 28, 46, 18, 10),
      rect('Clinic', 0x80c890, 52, 46, 16, 9),
      rect('Spire', 0x8098c0, 47, 13, 6, 6, 62), // the roof of a tower standing in the abyss, over the air traffic: the stair goes to 21 m, a lift the rest
      street(1, [[46, 9.6, 5], [46, 20, 10.57], [54, 20, 14.85], [54, 12, 19.13], [50.5, 12, 21], [48.5, 12, 21]], 'bridge'), // maglev - spire, a steel stair wound round the tower to a landing
      street(1.5, [[8, 9], [8, 13]]), // market - arcade
      street(1.5, [[24, 9], [24, 16], [30, 22]], 'cave'), // market - plaza, the underpass
      street(1.5, [[33.5, 6.5, 0], [44.5, 6.5, 5]]), // market - maglev, the stairs up
      street(1.3, [[62, 9.5, 5], [62, 16.5, 5]], 'bridge'), // maglev - server farm, over the abyss
      street(1.5, [[43.5, 27, 0], [52, 24, 3.4], [56.5, 23, 5]]), // plaza - server farm, a ramp up the tower
      street(1.5, [[15.5, 30], [28.5, 30]], 'cave'), // reactor - plaza, the tunnel
      street(1.4, [[7, 20.5], [7, 24.5]]), // arcade - reactor
      street(2, [[36, 33.5], [36, 46.5]], 'bridge'), // plaza - docks, over the canal
      street(1.3, [[10, 35.5, 0], [10, 46.5, 5]], 'bridge'), // reactor - security, climbing over the canal
      street(1.4, [[16.5, 50, 5], [28.5, 51, 0]]), // security - docks, a ramp down
      street(1.5, [[45.5, 51], [52.5, 51]]), // docks - clinic
      street(1.3, [[62, 46.5, 0], [62, 29.5, 5]], 'bridge'), // clinic - server farm, climbing over the canal
      line('', ACID, 2, [[-60, 41, -1.5], [140, 41, -1.5]], 'water'), // the canal, on through the city
      land(rect('', 0, 43, 10, 33, 12, -40)), // the abyss between the megablocks, round the spire
    ],
    stations: [
      { room: 'Plaza', name: 'Check in ID', game: 'swipe', x: 31, z: 33.4 },
      { room: 'Plaza', name: 'Reboot terminal', game: 'simon', x: 41, z: 22.6 },
      { room: 'Market', name: 'Restock vendor', game: 'order', x: 14, z: 3.6 },
      { room: 'Market', name: 'Fix the sign', game: 'wires', x: 28, z: 9.4 },
      { room: 'Arcade', name: 'Reset cabinets', game: 'simon', x: 5, z: 12.6 },
      { room: 'Arcade', name: 'Empty token box', game: 'hold', x: 10.8, z: 18 },
      { room: 'Maglev', name: 'Sync timetable', game: 'order', x: 52, z: 2.6 },
      { room: 'Maglev', name: 'Scan ticket', game: 'swipe', x: 66, z: 6 },
      { room: 'Server Farm', name: 'Defrag servers', game: 'order', x: 67, z: 16.6 },
      { room: 'Server Farm', name: 'Cool the core', game: 'hold', x: 69.2, z: 23 },
      { room: 'Clinic', name: 'Run bio-scan', game: 'hold', x: 66, z: 54.4 },
      { room: 'Clinic', name: 'Sort implants', game: 'order', x: 56, z: 54.4 },
      { room: 'Docks', name: 'Pump coolant', game: 'hold', x: 31, z: 55.4 },
      { room: 'Docks', name: 'Rewire cargo lift', game: 'wires', x: 43, z: 55.4 },
      { room: 'Reactor', name: 'Calibrate core', game: 'simon', x: 10, z: 24.6 },
      { room: 'Reactor', name: 'Splice power line', game: 'wires', x: 3.7, z: 30 },
      { room: 'Security', name: 'Badge in', game: 'swipe', x: 11, z: 54.4 },
      { room: 'Spire', name: 'Align the dish', game: 'order', x: 51.6, z: 17.6 },
    ],
    vents: [
      { room: 'Maglev', x: 46.5, z: 3.5, group: 0 },
      { room: 'Server Farm', x: 69.5, z: 29.5, group: 0 },
      { room: 'Clinic', x: 53.5, z: 47.5, group: 0 },
      { room: 'Market', x: 32.5, z: 3.5, group: 1 },
      { room: 'Plaza', x: 28.5, z: 25.5, group: 1 },
      { room: 'Docks', x: 45.5, z: 46.5, group: 1 },
      { room: 'Arcade', x: 2.5, z: 20.5, group: 2 },
      { room: 'Reactor', x: 15.5, z: 24.5, group: 2 },
      { room: 'Security', x: 16.5, z: 54.5, group: 2 },
    ],
    fixes: [
      { kind: 'lights', room: 'Docks', name: 'Reset breakers', game: 'switches', x: 41, z: 46.6 },
      { kind: 'comms', room: 'Maglev', name: 'Reboot uplink', game: 'wires', x: 58, z: 2.6 },
      { kind: 'meltdown', room: 'Reactor', name: 'Hold reactor panel', x: 4, z: 24.6 },
      { kind: 'meltdown', room: 'Reactor', name: 'Hold reactor panel', x: 14.8, z: 35.4 },
    ],
    screens: [
      { kind: 'cams', room: 'Security', x: 7, z: 46.6 },
      { kind: 'admin', room: 'Server Farm', x: 66, z: 29.4 },
    ],
    cams: [
      { name: 'Market street', x: 33, z: 4, lx: 9, lz: 9 },
      { name: 'Maglev stairs', x: 45, z: 9, lx: 34, lz: 6 },
      { name: 'Reactor tunnel', x: 16, z: 31, lx: 28, lz: 30 },
      { name: 'Canal bridge', x: 36, z: 34.5, lx: 36, lz: 46 },
    ],
    lift: { x: 48.5, z: 12, stops: [[50.2, 12], [48.5, 14.3]] }, // up the spire's north face, from the top of the stair to the roof
  },
  // ~80 x 66 m of river valley: a ridge along the north (helipad and radio, a rope bridge over the gorge between them),
  // the waterfall where the gorge drops into the valley, caves through the western mountain, a treehouse with a canopy
  // walk, the temple up on its mesa in the south-east. Every camp has at least two ways in.
  jungle: {
    title: 'Jungle Outpost',
    spawn: { x: 38, z: 38 },
    land: [0, 0],
    areas: [
      oval('', WATER, 45, 19, 3.4, 2.4, -0.4, 'water'), // the waterfall pool
      oval('Camp', 0xe0a060, 38, 38, 8.5, 6.5),
      rect('Helipad', 0x80b0d0, 15, 3, 15, 10, 4.5),
      oval('Radio', 0xb090d0, 65, 8, 7, 5.5, 4.5),
      oval('Waterfall', 0x70c0d0, 42, 22.5, 6.5, 5),
      oval('Crystal Cave', 0x80a0ff, 10, 33, 5.5, 4.5, 0, 'cave'),
      oval('Treehouse', 0xc0a070, 26, 26, 3.5, 3, 4.5, 'bridge'),
      rect('Generator', 0xd07050, 15, 48, 11, 9),
      rect('Boathouse', 0xd090b0, 36, 53, 10, 9),
      rect('Temple', 0xe0c070, 58, 45, 16, 13, 2.5),
      rect('Lab', 0x70d0b0, 58, 26, 13, 9),
      oval('Lookout', 0xe0b070, 80, 8.5, 4, 4, 18.5, 'bridge'), // a treehouse deck round a giant's trunk, over the canopy
      trail(1, [[71.6, 8.5, 4.5], ...arc(80, 8.5, 5, 180, -100, 4.5, 18.5, 18), ...arc(80, 8.5, 5, -100, -130, 18.5, 18.5, 3).slice(1)], 'bridge'), // radio - lookout, a stair spiralling up the trunk to a landing
      trail(1.6, [[38, 32], [39, 27]]), // camp - waterfall
      trail(1.3, [[37, 20, 0], [33, 16, 2.5], [29, 11, 4.5]]), // waterfall - helipad, up the cliff
      trail(1.2, [[33.5, 33, 0], [33.5, 28, 2.5], [29.5, 26, 4.5]], 'bridge'), // camp - treehouse, the ladder ramp
      trail(1.2, [[26, 23, 4.5], [25, 13, 4.5]], 'bridge'), // treehouse - helipad, the canopy walk
      trail(1.4, [[15, 34], [21, 37]], 'cave'), // crystal cave - camp, through the mountain...
      trail(1.5, [[21, 37], [30, 38]]), // ...and out
      trail(1.3, [[8, 29, 0], [6, 20, 1.5], [9, 14, 3.5]], 'cave'), // crystal cave - helipad, climbing inside the mountain...
      trail(1.3, [[9, 14, 3.5], [15.5, 11, 4.5]]), // ...and out onto the ridge
      trail(1.4, [[10, 37.5], [11, 45], [15.5, 51]], 'cave'), // crystal cave - generator, the old mine
      trail(1.5, [[25, 50], [33, 43]]), // generator - camp
      trail(1.4, [[25, 55], [36, 57]]), // generator - boathouse
      trail(1.6, [[40, 44], [41, 53]]), // camp - boathouse
      trail(1.3, [[46, 37, 0], [52, 34.5, 0.4], [58.5, 32, 0]], 'bridge'), // camp - lab, over the river
      trail(1.3, [[46, 58, 0], [52, 57.5, 0.3]], 'bridge'), // boathouse - temple, over the river...
      trail(1.4, [[52, 57.5, 0.3], [58.5, 54, 2.5]]), // ...and up the temple steps
      trail(1.4, [[65, 35, 0], [65, 45, 2.5]]), // lab - temple, the north steps
      trail(1.4, [[66, 26, 0], [66, 20, 2], [64, 13.5, 4.5]]), // lab - radio, up the ridge
      trail(1.2, [[30, 7, 4.5], [58.5, 7.5, 4.5]], 'bridge'), // helipad - radio, the ridge boardwalk and the rope bridge
      line('', WATER, 1.6, [[46, -60, 3.3], [46, 16, 3.3]], 'water'), // the gorge, falling into the pool
      line('', WATER, 1.4, [[48, 21, -0.4], [52, 27, -0.4], [52.5, 36, -0.4], [51, 46, -0.4], [50, 56, -0.4], [50, 120, -0.4]], 'water'), // the river
      land(oval('', 0, 6, 34, 15, 22, 9)), // the western mountain
      land(rect('', 0, -60, -60, 160, 75, 4.5)), // the ridge
      land(oval('', 0, 68, 54, 16, 13, 2.5)), // the temple mesa
    ],
    stations: [
      { room: 'Camp', name: 'Log samples', game: 'order', x: 38, z: 33 },
      { room: 'Camp', name: 'Cook rations', game: 'hold', x: 33, z: 42 },
      { room: 'Helipad', name: 'Refuel chopper', game: 'hold', x: 18, z: 3.6 },
      { room: 'Helipad', name: 'Check rotors', game: 'simon', x: 27, z: 12.4 },
      { room: 'Radio', name: 'Tune radio', game: 'wires', x: 65, z: 3.6 },
      { room: 'Radio', name: 'Send report', game: 'swipe', x: 69, z: 11 },
      { room: 'Waterfall', name: 'Filter water', game: 'hold', x: 39, z: 26 },
      { room: 'Waterfall', name: 'Collect samples', game: 'order', x: 37.5, z: 20.5 },
      { room: 'Crystal Cave', name: 'Mine crystals', game: 'hold', x: 7, z: 33 },
      { room: 'Crystal Cave', name: 'Chart the cave', game: 'simon', x: 12, z: 36.5 },
      { room: 'Treehouse', name: 'Spot wildlife', game: 'simon', x: 26, z: 23.8 },
      { room: 'Generator', name: 'Prime generator', game: 'wires', x: 20.5, z: 48.6 },
      { room: 'Boathouse', name: 'Patch the boat', game: 'wires', x: 40, z: 61.4 },
      { room: 'Boathouse', name: 'Fill fuel cans', game: 'hold', x: 44.8, z: 55 },
      { room: 'Temple', name: 'Decode glyphs', game: 'glyphs', x: 66, z: 57.4 },
      { room: 'Temple', name: 'Light the braziers', game: 'hold', x: 61, z: 45.6 },
      { room: 'Lab', name: 'Analyze sample', game: 'hold', x: 62, z: 34.4 },
      { room: 'Lab', name: 'Scan ID', game: 'swipe', x: 70.2, z: 30 },
      { room: 'Lookout', name: 'Signal with the lantern', game: 'simon', x: 80, z: 11.6 },
    ],
    vents: [
      { room: 'Radio', x: 61.5, z: 6.5, group: 0 },
      { room: 'Lab', x: 59.5, z: 34.5, group: 0 },
      { room: 'Temple', x: 72.5, z: 56.5, group: 0 },
      { room: 'Waterfall', x: 44.5, z: 25.5, group: 1 },
      { room: 'Camp', x: 44.5, z: 40.5, group: 1 },
      { room: 'Boathouse', x: 37.5, z: 61.5, group: 1 },
      { room: 'Helipad', x: 16.5, z: 12.5, group: 2 },
      { room: 'Crystal Cave', x: 13.5, z: 30.5, group: 2 },
      { room: 'Generator', x: 24.5, z: 56.5, group: 2 },
    ],
    fixes: [
      { kind: 'lights', room: 'Boathouse', name: 'Reset floodlights', game: 'switches', x: 37, z: 54 },
      { kind: 'comms', room: 'Radio', name: 'Reboot radio', game: 'wires', x: 63, z: 12 },
      { kind: 'meltdown', room: 'Generator', name: 'Hold generator valve', x: 16, z: 55.5 },
      { kind: 'meltdown', room: 'Generator', name: 'Hold generator valve', x: 25, z: 49 },
    ],
    screens: [
      { kind: 'cams', room: 'Treehouse', x: 26, z: 28.2 },
      { kind: 'admin', room: 'Lab', x: 64.5, z: 26.6 },
    ],
    cams: [
      { name: 'Rope bridge', x: 38, z: 7, lx: 52, lz: 8 },
      { name: 'Camp', x: 31, z: 36, lx: 44, lz: 40 },
      { name: 'Temple steps', x: 59, z: 52, lx: 52, lz: 57.5 },
      { name: 'Cave mouth', x: 28, z: 38, lx: 20, lz: 37 },
    ],
  },
}
export const isMap = (id: unknown): id is MapId => typeof id === 'string' && Object.hasOwn(MAPS, id)
export const isFloor = (a?: Area) => !!a && a.kind !== 'water' && a.kind !== 'land'
export const mainRects = (m: GameMap) => m.areas.filter((a, i) => a.name && a.name !== 'Hall' && m.areas.findIndex(b => b.name === a.name) === i)
export const roomsOf = (m: GameMap) => [...new Set(m.stations.map(s => s.room))] // every room has a task: the doors you can lock

// The nearest point of a trail: how far it is, and the trail's height there. On the inside of a bend two legs are about
// equally near at different heights along the trail (a metre apart at the spire stair's corners): taking the nearer
// one's height puts a cliff along the bisector. So each leg within BLEND m of the nearest counts too, fading out with
// distance: the floor ramps across the bend instead, and is the same as before on straight runs and outside bends.
// ponytail: BLEND has to stay under the gap to any other part of the same trail (0.6 m round the spire, whose legs
// pass 2 m apart at very different heights), or that part's height leaks in; maps.test.ts checks the floor is smooth.
const BLEND = 0.5
function near(path: number[][], x: number, z: number) {
  let d = Infinity
  for (let i = 1; i < path.length; i++) d = Math.min(d, leg(path, i, x, z)[0])
  let w = 0, wy = 0
  for (let i = 1; i < path.length; i++) {
    const [e, y] = leg(path, i, x, z)
    const k = Math.max(0, 1 - (e - d) / BLEND)
    ;(w += k), (wy += k * y)
  }
  return { d, y: wy / w }
}
// How far a point is from leg i of a trail (from point i-1 to point i), and the leg's height at its nearest point.
function leg(path: number[][], i: number, x: number, z: number) {
  const [ax, az, ay] = path[i - 1], [bx, bz, by] = path[i]
  const dx = bx - ax, dz = bz - az
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)))
  return [Math.hypot(ax + t * dx - x, az + t * dz - z), ay + t * (by - ay)] as const
}
export const covers = (a: Area, x: number, z: number) =>
  a.path ? near(a.path, x, z).d <= a.r!
  : a.oval ? ((x - a.x - a.w / 2) / (a.w / 2)) ** 2 + ((z - a.z - a.d / 2) / (a.d / 2)) ** 2 <= 1
  : x >= a.x && x < a.x + a.w && z >= a.z && z < a.z + a.d
// An area's floor (or surface) height at a point: flat, or along the trail.
export const height = (a: Area, x: number, z: number) => (a.path ? near(a.path, x, z).y : a.y)

export type Grid = ReturnType<typeof makeGrid>
const grids = new WeakMap<GameMap, Grid>()
export const grid = (m: GameMap) => grids.get(m) ?? grids.set(m, makeGrid(m)).get(m)!
function makeGrid(m: GameMap) {
  const floors = m.areas.filter(a => isFloor(a))
  const W = Math.ceil(Math.max(...floors.map(a => a.x + a.w))) + 3
  const D = Math.ceil(Math.max(...floors.map(a => a.z + a.d))) + 3
  const cells: (Area | undefined)[] = []
  for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) cells.push(m.areas.find(a => covers(a, x + 0.5, z + 0.5)))
  const cell = (x: number, z: number) => (x < 0 || z < 0 || x >= W || z >= D ? undefined : cells[x + z * W]) // whatever the cell is
  const at = (x: number, z: number) => (isFloor(cell(x, z)) ? cell(x, z) : undefined) // the floor area there, if it's floor
  // The floor height at a point, if it's on floor.
  const h = (x: number, z: number) => {
    const a = at(Math.floor(x), Math.floor(z))
    return a && height(a, x, z)
  }
  return { W, D, cell, at, h }
}
