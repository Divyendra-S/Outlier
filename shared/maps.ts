// Map layouts, shared by client (geometry) and server (where tasks, vents and panels are, and how high the floor is there).
import { AIRLOCKS, type Minigame, type Sabotage } from './types'

// The world is a grid of 1 m cells. Each cell belongs to the first area in the list whose shape covers its centre:
// a rect, an oval, or a trail (everything within r of a line of points). Rooms and trails are floor; water and land
// are not, and the floor's edge against them is a wall. Rooms are flat at `y`; a trail's height runs along its points,
// so trails are the ramps and stairs between levels. Where two floors meet more than STEP apart there's a ledge:
// you can drop off it but not climb it. On an open map the ground between the lanes is floor too (a field, last in the
// list, so everything else wins): you walk where you like, round the walls, houses and trees that stand on it (makeGrid).
export interface Area {
  name: string // rooms by name (an L-shaped room is two areas with one name, the first being the main one); 'Hall' for trails; '' for water and land
  color: number
  x: number; z: number; w: number; d: number // bounds
  y: number // floor height; for water and land, their surface
  oval?: boolean
  path?: number[][] // a trail's points, [x, z, y]
  r?: number // a trail's half-width
  kind?: 'cave' | 'bridge' | 'water' | 'land' | 'field' // cave: roofed over; bridge: planks on posts; water and land: not floor; field: open ground
  hills?: number[][] // hills under it, [x, z, r, R, h]: h m up for r m round the middle, sloping down to nothing by R
  walled?: number // how much of its edge on a field is walled off, a stretch at a time (1: all of it, but at the map's gates). None: you walk on and off it anywhere
  over?: number // a cave inside a hill: how high the hill's top is over it
  // vacuum: outside on the Moon (a suit on, lunar gravity, you can hop); lock: an airlock, the one way between vacuum
  // and the pressurized base, where the suits hang. No zone: pressurized, with gravity plating underfoot.
  zone?: 'vacuum' | 'lock'
}
// What you carry between the steps of a task chain: between them it's in your hand, for everyone to see.
export type Item = 'ice' | 'sample' | 'drive' | 'cell' | 'canister'
export const ITEMS: Record<Item, string> = { ice: 'ice core', sample: 'sample bag', drive: 'data drive', cell: 'power cell', canister: 'canister' }
// A task panel. A chain is a run of them: the first names what you carry (`carry`) and the next step (`next`, a station
// name on this map), and so on. Only the first is ever dealt; finishing a step deals you the next.
// A duo is two stations naming each other (`duo`): two players are dealt one half each and must do it together (game
// key: both keys held at once; readout and keypad: one reads a code, the other enters it). A visual task is seen by
// everyone when a crewmate finishes it (scan: a hologram sweeps them; beacon: a light shoots into the sky), never when a
// saboteur fakes it.
export interface Station {
  room: string
  name: string
  game: Minigame
  x: number
  z: number
  next?: string
  carry?: Item
  duo?: string
  visual?: 'scan' | 'beacon'
}
export interface GameMap {
  title: string
  spawn: { x: number; z: number } // the meeting table; players spawn and are seated in a ring around it
  land: [base: number, vary: number] // height of the ground where no area is (in the city: rooftops, base + up to `vary`)
  areas: Area[]
  stations: Station[] // task panels
  vents: { room: string; x: number; z: number }[] // saboteurs hop between any of them
  fixes: { kind: Sabotage; room: string; name: string; game?: Minigame; x: number; z: number }[] // meltdown: two panels, held at once; breach: one per module that can spring a leak
  sabotages: Sabotage[] // the systems saboteurs can break here
  screens: { kind: 'cams' | 'admin'; room: string; x: number; z: number }[] // the security camera monitor and the admin map table
  cams: { name: string; x: number; z: number; lx: number; lz: number }[] // 4 cameras: where they hang, what they look at
  lift?: { x: number; z: number; stops: [number, number][]; to?: string } // a glass lift: its shaft at x,z; it carries you to the stop on the other level (`to`: what's up there)
  // Every round opens with a cutscene (INTRO_MS; story.ts). crash: the helicopter goes down, and the tasks repair it.
  // balloon: everyone arrives by hot-air balloon.
  story?: 'crash' | 'balloon'
  sight?: number // m: clear air, no fog: you see this far whoever you are, not as far as the host's vision settings say (lights out still closes in)
  riddles: { room: string; text: string }[] // the riddle stations' bank: each answer is a room, where the cache is hidden
  // What stands on a field (kind 'field'), and stops you there:
  houses?: number[][] // [x, z, w, d, facing, storeys]: its middle, how wide (along its front) and deep; which way its front looks, degrees (0 north, 90 west, 180 south, 270 east)
  gates?: number[][] // ways through the walls of the rooms walled all round, [x, z]
  woods?: number[][] // where trees stand thick, [x, z, rx, rz, share]: an oval, how much of it they fill (0: nothing grows there)
}
export const STEP = 0.5 // m: the highest step you can walk up
export const LUNAR_G = 1.62 // m/s², outside on the Moon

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
const walled = (a: Area, walled = 1): Area => ({ ...a, walled })
// The town's hills, under its field and its lanes (the stone circle stands on the first), and its lanes: field walls or
// hedges along `wall` of them.
const HILLS = [[32, 22, 7, 13, 2], [66, 13, 1, 9, 1.4], [73, 22, 0, 9, 1.6], [34, 74, 0, 8, 1.5], [6, 46, 0, 9, 1.6], [100, 92, 0, 1, 0], [146, 50, 0, 8, 1.2], [116, 72, 0, 8, 1.4], [158, 34, 0, 7, 1.2], [5, 26, 0, 8, 1.4]]
const lane = (r: number, points: number[][], wall = 0.45, kind?: Area['kind']): Area => ({ ...street(r, points, kind), hills: HILLS, walled: wall })
const outside = (a: Area): Area => ({ ...a, zone: 'vacuum' })
const airlock = (a: Area): Area => ({ ...a, zone: 'lock' })
const tube = (r: number, points: number[][]) => line('Hall', 0x9ab8d8, r, points, 'cave') // a glass tunnel between modules
const track = (r: number, points: number[][]) => outside(line('Hall', 0x8a8780, r, points)) // a trodden path over the regolith

export type MapId = 'cyberpunk' | 'jungle' | 'moon' | 'desert' | 'town'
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
      { room: 'Plaza', name: 'Upload plaza virus', game: 'breach', x: 31, z: 33.4 },
      { room: 'Plaza', name: 'Spoof the Plaza Eye', game: 'wires', x: 41, z: 22.6 },
      { room: 'Market', name: "Read the smuggler's PIN", game: 'readout', x: 14, z: 3.6, duo: 'Open the black-market fridge' },
      { room: 'Market', name: 'Fix the neon sign', game: 'wires', x: 28, z: 9.4 },
      { room: 'Arcade', name: 'Crack arcade passkey', game: 'breach', x: 5, z: 12.6 },
      { room: 'Arcade', name: 'Read the high-score riddle', game: 'riddle', x: 10.8, z: 18 },
      { room: 'Maglev', name: 'Enter the grid override code', game: 'keypad', x: 52, z: 2.6, duo: 'Read the grid override code' },
      { room: 'Maglev', name: 'Switch track rails', game: 'switches', x: 66, z: 6 },
      { room: 'Server Farm', name: 'Turn the server vault key', game: 'key', x: 67, z: 16.6, duo: 'Turn the dock vault key' },
      { room: 'Server Farm', name: 'Cool the server rack', game: 'fuel', x: 69.2, z: 23 },
      { room: 'Clinic', name: 'Calibrate cyber-eye', game: 'tune', x: 66, z: 54.4, visual: 'scan' },
      { room: 'Clinic', name: 'Open the black-market fridge', game: 'keypad', x: 56, z: 54.4, duo: "Read the smuggler's PIN" },
      { room: 'Docks', name: 'Pump canal coolant', game: 'pump', x: 31, z: 55.4, next: 'Cool the server rack', carry: 'canister' },
      { room: 'Docks', name: 'Turn the dock vault key', game: 'key', x: 43, z: 55.4, duo: 'Turn the server vault key' },
      { room: 'Reactor', name: 'Open coolant baffle', game: 'sluice', x: 10, z: 24.6 },
      { room: 'Reactor', name: 'Read the grid override code', game: 'readout', x: 3.7, z: 30, duo: 'Enter the grid override code' },
      { room: 'Security', name: 'Siphon security logs', game: 'breach', x: 11, z: 54.4, next: 'Spoof the Plaza Eye', carry: 'drive' },
      { room: 'Spire', name: 'Beam stolen data', game: 'aim', x: 51.6, z: 17.6, visual: 'beacon' },
    ],
    riddles: [
      { room: 'Arcade', text: 'Coins go in, high scores live forever, and nobody ever really wins.' },
      { room: 'Maglev', text: 'Trains float here on magnets and never touch the rail.' },
      { room: 'Server Farm', text: 'A farm where nothing grows but heat and data.' },
      { room: 'Clinic', text: 'They fix your chrome and stitch your skin, no questions asked.' },
      { room: 'Docks', text: 'Where the canal brings the crates in from the sea.' },
      { room: 'Market', text: 'Noodles, neon and knock-offs: everything here has a price.' },
      { room: 'Reactor', text: "The city's heart beats here, hot enough to melt you." },
      { room: 'Security', text: 'I watch everyone, and nobody watches me.' },
      { room: 'Plaza', text: 'Where everyone gathers when somebody screams.' },
    ],
    vents: [
      { room: 'Maglev', x: 46.5, z: 3.5 },
      { room: 'Server Farm', x: 69.5, z: 29.5 },
      { room: 'Clinic', x: 53.5, z: 47.5 },
      { room: 'Market', x: 32.5, z: 3.5 },
      { room: 'Plaza', x: 28.5, z: 25.5 },
      { room: 'Docks', x: 45.5, z: 46.5 },
      { room: 'Arcade', x: 2.5, z: 20.5 },
      { room: 'Reactor', x: 15.5, z: 24.5 },
      { room: 'Security', x: 16.5, z: 54.5 },
    ],
    fixes: [
      { kind: 'lights', room: 'Docks', name: 'Reset breakers', game: 'switches', x: 41, z: 46.6 },
      { kind: 'comms', room: 'Maglev', name: 'Reboot uplink', game: 'wires', x: 58, z: 2.6 },
      { kind: 'meltdown', room: 'Reactor', name: 'Hold reactor panel', x: 4, z: 24.6 },
      { kind: 'meltdown', room: 'Reactor', name: 'Hold reactor panel', x: 14.8, z: 35.4 },
    ],
    sabotages: ['lights', 'comms', 'meltdown'],
    screens: [
      { kind: 'cams', room: 'Security', x: 7, z: 46.6 },
      { kind: 'admin', room: 'Server Farm', x: 66, z: 29.4 },
    ],
    cams: [
      { name: 'Market street', x: 21.5, z: 4.5, lx: 22.5, lz: 10.5 },
      { name: 'Server Farm', x: 61.5, z: 20.5, lx: 58.5, lz: 16.5 },
      { name: 'Reactor', x: 6.5, z: 25.5, lx: 15.5, lz: 25.5 },
      { name: 'Canal bridge', x: 37.5, z: 48.5, lx: 37.5, lz: 43.5 },
    ],
    lift: { x: 48.5, z: 12, stops: [[50.2, 12], [48.5, 14.3]] }, // up the spire's north face, from the top of the stair to the roof
  },
  // ~80 x 66 m of river valley: a ridge along the north (helipad and radio, a rope bridge over the gorge between them),
  // the waterfall where the gorge drops into the valley, caves through the western mountain, a treehouse with a canopy
  // walk, the temple up on its mesa in the south-east. Every camp has at least two ways in.
  jungle: {
    title: 'Jungle Outpost',
    spawn: { x: 38, z: 38 },
    story: 'crash',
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
      trail(1.3, [[37, 20, 0], [33.5, 16.5, 2.3], [30.3, 13.3, 4.5], [29, 12, 4.5]]), // waterfall - helipad, up the cliff, level with the pad before it gets there
      trail(1.2, [[33.5, 32.5, 0], [33.5, 27.5, 2.5], [29.5, 26, 4.5]], 'bridge'), // camp - treehouse, the ladder ramp, from the camp's edge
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
      trail(1.4, [[52, 57.5, 0.3], [53.2, 56.9, 0.3], [57.4, 54.6, 2.5], [60, 53.4, 2.5]]), // ...and up the temple steps, level with the temple before they reach it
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
      { room: 'Camp', name: 'Read the supply drop code', game: 'readout', x: 38, z: 33, duo: 'Unlock the supply crate' },
      { room: 'Camp', name: 'Boil rations & water', game: 'stoke', x: 33, z: 42 },
      { room: 'Helipad', name: 'Refuel chopper', game: 'fuel', x: 18, z: 3.6 },
      { room: 'Helipad', name: 'Unlock the supply crate', game: 'keypad', x: 27, z: 12.4, duo: 'Read the supply drop code' },
      { room: 'Radio', name: 'Copy the rescue frequency', game: 'readout', x: 65, z: 3.6, duo: 'Tune the boat radio' },
      { room: 'Radio', name: 'Boost rescue transmitter', game: 'tune', x: 69, z: 11 },
      { room: 'Waterfall', name: 'Open the water sluice', game: 'sluice', x: 39, z: 26 },
      { room: 'Waterfall', name: 'Filter stream water', game: 'scrub', x: 37.5, z: 20.5, next: 'Test water sample', carry: 'sample' },
      { room: 'Crystal Cave', name: 'Chip power crystal', game: 'chisel', x: 7, z: 33, next: 'Boost rescue transmitter', carry: 'cell' },
      { room: 'Crystal Cave', name: "Read the explorer's journal", game: 'riddle', x: 12, z: 36.5 },
      { room: 'Treehouse', name: 'Scan the valley for smoke', game: 'aim', x: 26, z: 23.8 },
      { room: 'Generator', name: 'Turn the generator key', game: 'key', x: 20.5, z: 48.6, duo: 'Turn the lab power key' },
      { room: 'Boathouse', name: 'Tune the boat radio', game: 'keypad', x: 40, z: 61.4, duo: 'Copy the rescue frequency' },
      { room: 'Boathouse', name: 'Siphon aviation fuel', game: 'pump', x: 44.8, z: 55, next: 'Refuel chopper', carry: 'canister' },
      { room: 'Temple', name: 'Decode stone glyphs', game: 'glyphs', x: 66, z: 57.4 },
      { room: 'Temple', name: 'Light the signal brazier', game: 'stoke', x: 61, z: 45.6, visual: 'beacon' },
      { room: 'Lab', name: 'Test water sample', game: 'sample', x: 62, z: 34.4 },
      { room: 'Lab', name: 'Turn the lab power key', game: 'key', x: 70.2, z: 30, duo: 'Turn the generator key' },
      { room: 'Lookout', name: 'Align the rescue beacon', game: 'aim', x: 80, z: 11.6, visual: 'beacon' },
    ],
    riddles: [
      { room: 'Waterfall', text: 'I fall all day and never get hurt. Something waits beside my roar.' },
      { room: 'Crystal Cave', text: 'Deep inside the mountain, stones shine where the sun never reaches.' },
      { room: 'Treehouse', text: 'A house with no foundation, held up by something that grows.' },
      { room: 'Temple', text: 'Built by hands long gone, watched over by faces of stone.' },
      { room: 'Boathouse', text: 'A shelter for things that would rather float than walk.' },
      { room: 'Helipad', text: 'An H marks the spot where the loud bird lands.' },
      { room: 'Generator', text: 'I drink fuel and breathe out light for the whole camp.' },
      { room: 'Lookout', text: 'Higher than the canopy, where even the eagles look up at you.' },
      { room: 'Lab', text: 'Glass, microscopes and jars of things that once were living.' },
    ],
    vents: [
      { room: 'Radio', x: 61.5, z: 6.5 },
      { room: 'Lab', x: 59.5, z: 34.5 },
      { room: 'Temple', x: 72.5, z: 56.5 },
      { room: 'Waterfall', x: 44.5, z: 25.5 },
      { room: 'Camp', x: 44.5, z: 40.5 },
      { room: 'Boathouse', x: 37.5, z: 61.5 },
      { room: 'Helipad', x: 16.5, z: 12.5 },
      { room: 'Crystal Cave', x: 13.5, z: 30.5 },
      { room: 'Generator', x: 24.5, z: 56.5 },
    ],
    fixes: [
      { kind: 'lights', room: 'Boathouse', name: 'Reset floodlights', game: 'switches', x: 37, z: 54 },
      { kind: 'comms', room: 'Radio', name: 'Reboot radio', game: 'wires', x: 63, z: 12 },
      { kind: 'meltdown', room: 'Generator', name: 'Hold generator valve', x: 16, z: 55.5 },
      { kind: 'meltdown', room: 'Generator', name: 'Hold generator valve', x: 25, z: 49 },
    ],
    sabotages: ['lights', 'comms', 'meltdown'],
    screens: [
      { kind: 'cams', room: 'Treehouse', x: 26, z: 28.2 },
      { kind: 'admin', room: 'Lab', x: 64.5, z: 26.6 },
    ],
    cams: [
      { name: 'Camp', x: 37.5, z: 36.5, lx: 37.5, lz: 31.5 },
      { name: 'Lab', x: 65.5, z: 26.5, lx: 64.5, lz: 32.5 },
      { name: 'Radio', x: 70.5, z: 10.5, lx: 63.5, lz: 6.5 },
      { name: 'Boathouse path', x: 39.5, z: 56.5, lx: 31.5, lz: 55.5 },
    ],
  },
  // ~110 x 100 m on the rim of a crater at the lunar south pole, in the long night. Ten pressurized modules (domes and
  // vaults) joined by glass tunnels: the hub, three dorms round the west, the labs east, the greenhouse and reactor south.
  // Three airlocks lead out onto the regolith, where you need a suit and gravity is a sixth: the launch pad north with
  // the steel ship (a lift up its hull to the crew cabin at 42 m), the solar farm, the observatory up on its mesa, and
  // the ice mine sunk in the permanently shadowed crater floor.
  moon: {
    title: 'Selene Station',
    spawn: { x: 60, z: 62 },
    land: [0, 0],
    areas: [
      oval('Hub', 0xbcd4ff, 60, 62, 9.5, 8),
      oval('Comms', 0x5ad8c0, 60, 43, 6.5, 4.5),
      oval('Polaris Dorm', 0x6a8cff, 36, 50, 6.5, 5.5),
      oval('Terra Dorm', 0xffa860, 22, 68, 6.5, 5.5),
      oval('Nova Dorm', 0xc078ff, 38, 86, 6.5, 5.5),
      oval('Greenhouse', 0xff5ac8, 60, 89, 10, 7),
      rect('Biolab', 0x70ff9a, 78, 52, 14, 10),
      oval('Medbay', 0xff7a8a, 86, 40, 6, 4.5),
      oval('Quantum Lab', 0xffc850, 98, 76, 7, 6),
      rect('Reactor', 0x3aa8ff, 76, 86, 14, 11),
      airlock(rect('Airlock N', 0xe8eef8, 56, 29, 8, 6)),
      airlock(rect('Airlock W', 0xe8eef8, 14, 44, 7, 6)),
      airlock(rect('Airlock E', 0xe8eef8, 104, 54, 7, 6)),
      airlock(oval('Rocket', 0xe0e8ff, 60, 12, 4.5, 4.5, 42)), // the crew cabin, high in the ship's nose: pressurized
      land(oval('', 0, 60, 12, 6.2, 6.2, 0)), // the launch mount, under the ship's legs (and round the cabin: its wall)
      outside(oval('Launch Pad', 0xfff0d8, 60, 14, 18, 11.5)),
      outside(rect('Solar Farm', 0xffd070, 6, 6, 24, 20)),
      outside(oval('Observatory', 0x8a9aff, 98, 22, 8, 6.5, 3)),
      outside(oval('Ice Mine', 0x6ae0ff, 108, 94, 9, 7, -5)), // down in the crater, where the sun never reaches
      // The tunnels' ends are set so no lone wall cell is left jutting into the corner where a tunnel meets its room:
      // you'd snag on it walking in along the wall (the odd half metres).
      tube(1.5, [[60, 34.5], [60, 39]]), // airlock N - comms
      tube(1.5, [[60, 47], [60, 54.5]]), // comms - hub
      tube(1.5, [[60, 69.5], [60, 82.5]]), // hub - greenhouse, the long tunnel
      tube(1.4, [[52, 59.5], [41.5, 52.5]]), // hub - polaris
      tube(1.5, [[30.5, 48], [20.5, 48]]), // polaris - airlock W
      tube(1.4, [[32.5, 54.5], [25.5, 63.5]]), // polaris - terra
      tube(1.4, [[25.5, 72.5], [33.5, 82]]), // terra - nova
      tube(1.5, [[44, 87], [50.5, 88]]), // nova - greenhouse
      tube(1.5, [[69, 60], [78.5, 57]]), // hub - biolab
      tube(1.4, [[66, 42], [80.5, 40]]), // comms - medbay
      tube(1.5, [[86, 44], [86, 52.5]]), // medbay - biolab
      tube(1.5, [[91.5, 57], [104.5, 57]]), // biolab - airlock E
      tube(1.4, [[90.5, 61.5], [94.5, 70.5]]), // biolab - quantum lab
      tube(1.4, [[95, 81.5], [88.5, 86.5]]), // quantum lab - reactor
      tube(1.5, [[69.5, 90], [76.5, 90]]), // greenhouse - reactor
      track(1.5, [[60, 25], [60, 29.5]]), // launch pad - airlock N
      track(1.5, [[29.5, 15], [43, 15]]), // launch pad - solar farm
      track(1.5, [[18, 25.5], [18, 44.5]]), // solar farm - airlock W
      track(1.5, [[77, 15, 0], [84, 17.5, 1.5], [90.5, 20, 3]]), // launch pad - observatory, up the mesa
      track(1.5, [[101, 27.5, 3], [105, 40, 1], [107.5, 54.5, 0]]), // observatory - airlock E, down off it
      track(1.5, [[108, 59.5, 0], [112.5, 72, 0], [111.5, 80, -2.5], [108.5, 88, -5]]), // airlock E - ice mine, down into the crater
      land(oval('', 0, 98, 22, 12.5, 10, 3)), // the observatory's mesa
    ],
    stations: [
      { room: 'Hub', name: 'Sync flight computer', game: 'breach', x: 65, z: 66.5 },
      { room: 'Comms', name: 'Read the launch code', game: 'readout', x: 62.5, z: 40.4, duo: 'Enter the launch code' }, // clear of the corner: the walk behind it, out of the airlock tunnel, isn't a dead end
      { room: 'Comms', name: 'Lock Earth carrier', game: 'tune', x: 58.2, z: 43 },
      { room: 'Comms', name: 'Upload the star charts to Earth', game: 'wires', x: 61.8, z: 43 },
      { room: 'Polaris Dorm', name: "Read the old astronaut's journal", game: 'riddle', x: 36, z: 45.8 },
      { room: 'Terra Dorm', name: 'Open irrigation gate', game: 'sluice', x: 17.6, z: 68 },
      { room: 'Terra Dorm', name: 'Fix the bunk lights', game: 'wires', x: 22, z: 63.8 },
      { room: 'Nova Dorm', name: 'Cycle cryo-bunks', game: 'switches', x: 38, z: 90.2 },
      { room: 'Greenhouse', name: 'Trim & harvest lettuce', game: 'chisel', x: 55, z: 94 },
      { room: 'Greenhouse', name: 'Tune the grow lights', game: 'switches', x: 65, z: 84 },
      { room: 'Greenhouse', name: 'Pump meltwater', game: 'pump', x: 60, z: 95 },
      { room: 'Biolab', name: 'Analyze a regolith sample', game: 'sample', x: 81, z: 52.6 },
      { room: 'Biolab', name: 'Turn the left quarantine key', game: 'key', x: 83, z: 61.4, duo: 'Turn the right quarantine key' },
      { room: 'Medbay', name: 'Calibrate med-scanner', game: 'tune', x: 86, z: 36.6, visual: 'scan' },
      { room: 'Medbay', name: 'Turn the right quarantine key', game: 'key', x: 90.2, z: 41, duo: 'Turn the left quarantine key' },
      { room: 'Quantum Lab', name: 'Align quantum qubits', game: 'breach', x: 103, z: 76 },
      { room: 'Quantum Lab', name: 'Enter the coolant code', game: 'keypad', x: 98, z: 71, duo: 'Read the coolant code' },
      { room: 'Reactor', name: 'Read the coolant code', game: 'readout', x: 81, z: 86.6, duo: 'Enter the coolant code' },
      { room: 'Reactor', name: 'Route reactor bus', game: 'switches', x: 84, z: 86.6 },
      { room: 'Launch Pad', name: 'Refuel the ship', game: 'fuel', x: 49, z: 8.5 },
      { room: 'Launch Pad', name: 'Light the landing beacon', game: 'switches', x: 70, z: 20, visual: 'beacon' },
      { room: 'Launch Pad', name: 'Chip regolith core', game: 'chisel', x: 47, z: 20.5, next: 'Analyze a regolith sample', carry: 'sample' },
      { room: 'Launch Pad', name: 'Re-aim the comms dish', game: 'aim', x: 54, z: 22.5, next: 'Lock Earth carrier', carry: 'drive' },
      { room: 'Rocket', name: 'Enter the launch code', game: 'keypad', x: 60, z: 9.4, duo: 'Read the launch code' },
      { room: 'Solar Farm', name: 'Unlatch solar louver', game: 'sluice', x: 11, z: 10, next: 'Route reactor bus', carry: 'cell' },
      { room: 'Solar Farm', name: 'Re-aim the arrays', game: 'aim', x: 25, z: 22 },
      { room: 'Observatory', name: 'Calibrate the telescope', game: 'aim', x: 98, z: 16.9, next: 'Extract star charts', carry: 'drive' },
      { room: 'Observatory', name: 'Extract star charts', game: 'breach', x: 103, z: 25, next: 'Upload the star charts to Earth' },
      { room: 'Ice Mine', name: 'Drill an ice core', game: 'drill', x: 104, z: 97, next: 'Pump meltwater', carry: 'ice' },
      { room: 'Ice Mine', name: 'Restart the excavator', game: 'wires', x: 113, z: 92 },
    ],
    riddles: [
      { room: 'Greenhouse', text: 'Rain has never fallen here, yet green things grow under a glass sky.' },
      { room: 'Ice Mine', text: 'The sun has not touched me in two billion years. Dig, and I will give you water.' },
      { room: 'Observatory', text: 'Up on the mesa, one eye that never blinks counts the stars all night.' },
      { room: 'Medbay', text: 'I can see your bones without breaking your skin.' },
      { room: 'Quantum Lab', text: 'Here a thing can be in two places at once, as long as nobody looks.' },
      { room: 'Terra Dorm', text: 'Named for the world you left behind: here you sleep, and dream of it.' },
      { room: 'Solar Farm', text: 'Rows of black mirrors drinking the light, in a field with no air.' },
      { room: 'Reactor', text: 'A small sun lives in my belly. Keep me cool, or we all go up.' },
      { room: 'Launch Pad', text: 'Our only way home stands here on its legs, pointing at the sky.' },
    ],
    vents: [ // in the pressurized ducts only: nobody vents out onto the regolith
      { room: 'Polaris Dorm', x: 38.5, z: 53.5 },
      { room: 'Terra Dorm', x: 22.5, z: 71.5 },
      { room: 'Nova Dorm', x: 35.5, z: 85.5 },
      { room: 'Hub', x: 55.5, z: 57.5 },
      { room: 'Greenhouse', x: 55.5, z: 84.5 },
      { room: 'Reactor', x: 77.5, z: 87.5 },
      { room: 'Comms', x: 63.5, z: 45.5 },
      { room: 'Medbay', x: 82.5, z: 38.5 },
      { room: 'Biolab', x: 89.5, z: 53.5 },
      { room: 'Quantum Lab', x: 100.5, z: 80.5 },
    ],
    fixes: [
      { kind: 'lights', room: 'Greenhouse', name: 'Reset the power breakers', game: 'switches', x: 65, z: 94 },
      { kind: 'comms', room: 'Comms', name: 'Reboot the Earth uplink', game: 'wires', x: 57, z: 45.6 },
      { kind: 'meltdown', room: 'Reactor', name: 'Hold the SCRAM lever', x: 78.5, z: 96.4 },
      { kind: 'meltdown', room: 'Reactor', name: 'Hold the SCRAM lever', x: 89.2, z: 94 },
      { kind: 'breach', room: 'Greenhouse', name: 'Patch the hull', game: 'valve', x: 68, z: 86.5 },
      { kind: 'breach', room: 'Biolab', name: 'Patch the hull', game: 'valve', x: 79, z: 61.4 },
      { kind: 'breach', room: 'Polaris Dorm', name: 'Patch the hull', game: 'valve', x: 40.5, z: 47.8 },
    ],
    sabotages: ['lights', 'comms', 'meltdown', 'flare', 'breach'],
    screens: [
      { kind: 'cams', room: 'Comms', x: 57.5, z: 40.4 }, // clear of the corner, as the launch code's
      { kind: 'admin', room: 'Hub', x: 55, z: 66.5 },
    ],
    cams: [
      { name: 'Hub', x: 58.5, z: 57.5, lx: 60.5, lz: 53.5 },
      { name: 'Biolab', x: 87.5, z: 54.5, lx: 86.5, lz: 50.5 },
      { name: 'Launch pad', x: 58.5, z: 23.5, lx: 56.5, lz: 19.5 },
      { name: 'Greenhouse', x: 58.5, z: 87.5, lx: 64.5, lz: 84.5 },
    ],
    lift: { x: 60, z: 18.7, stops: [[60, 20.5], [60, 15.2]], to: 'the crew cabin' }, // up the ship's hull from the pad
  },
  // ~96 x 80 m: an expedition camp on the Nile at dusk. The river runs along the north; the Great Pyramid stands in the
  // west and faces east to the Sphinx. Inside it, a ramp up the north face to the Antechamber, the Grand Gallery up to the
  // King's Chamber, and a passage down to the Treasury under it. The catacombs run on under the sand to the dig site, and
  // a hoist in the oasis well drops into them. The pyramid's mass is a mesh over plain ground: nothing walks on its faces,
  // and the chambers inside are caves, high enough that their roofs stay under its slopes (desert.ts).
  desert: {
    title: 'Sands of Giza',
    sight: 160, // all of it, and the dunes round it
    spawn: { x: 60, z: 28 },
    land: [0, 0],
    areas: [
      oval('', WATER, 66.5, 24, 2.5, 2, -0.4, 'water'), // the oasis pool
      oval('Oasis', 0xe0b060, 62, 27, 9, 7),
      rect('Pump House', 0xd07050, 6, 5, 11, 9),
      rect('Dock', 0xc09060, 38, 1, 12, 10), // the jetty reaches out over the river
      rect('Dig Office', 0x80b0d0, 80, 5, 12, 9),
      rect('Temple', 0xe0c070, 80, 22, 15, 13, 0, 'cave'), // a hypostyle hall under a stone roof
      rect('Sphinx', 0xd0a080, 54, 42, 9, 8), // between the paws; the lion lies south of here, its head to the oasis
      rect('Dig Site', 0xb09070, 76, 54, 14, 10, -2.5), // an open pit
      rect('Antechamber', 0xb090d0, 22, 33, 9, 6, 3, 'cave'),
      rect("King's Chamber", 0xd07090, 19, 51, 11, 5, 9, 'cave'),
      rect('Treasury', 0xf0c040, 31, 56, 10, 7, -4, 'cave'),
      rect('Catacombs', 0x80a0c0, 50, 62, 16, 8, -3.6, 'cave'),
      trail(1.5, [[26.5, 17, 0], [26.5, 28.5, 3]]), // the north ramp, up the face...
      trail(1.2, [[26.5, 28.5, 3], [26.5, 34, 3]], 'cave'), // ...and in at the entrance
      trail(2.5, [[22, 16], [31, 16]]), // the square at the foot of the pyramid (after the ramp: it would bury the ramp's foot)
      trail(1.2, [[24.5, 38.5, 3], [24.5, 50.5, 9]], 'cave'), // the Grand Gallery, up to the King's Chamber
      trail(1.2, [[29.5, 38.5, 3], [34, 56.5, -4]], 'cave'), // the descending passage, down to the Treasury
      trail(1.2, [[22.5, 55.5, 9], [22.5, 58.5, 9]], 'cave'), // the robbers' hole, out of the south face...
      trail(1, [[22.5, 58.5, 9], [22.5, 60.5, 9], [22.5, 78, 0]], 'bridge'), // ...and the scaffold stair down it
      trail(1.4, [[22.5, 78], [60, 77.5], [80, 76], [84, 70, 0], [84, 64.5, -2.5]]), // behind the pyramid to the dig site
      trail(1.2, [[40.5, 60, -4], [51, 65, -3.6]], 'cave'), // treasury - catacombs
      trail(1.2, [[66.5, 36.5, -3.6], [66.5, 62, -3.6], [64, 65, -3.6]], 'cave'), // catacombs - the well shaft under the oasis
      trail(1.2, [[65.5, 69, -3.6], [72, 66, -3.2], [77, 61, -2.5]], 'cave'), // catacombs - dig site, out through the pit wall
      line('Hall', 0xb8a888, 1.6, [[56, 42.5], [47, 24], [31, 16.5]]), // the causeway, sphinx - pyramid
      trail(1.4, [[16, 11], [22, 15]]), // pump house - pyramid
      trail(1.4, [[16, 8], [38, 6]]), // pump house - dock, along the river
      trail(1.4, [[50, 6], [80, 9]]), // dock - dig office
      trail(1.5, [[46, 10], [56, 22]]), // dock - oasis
      trail(1.4, [[86, 13], [87, 23]]), // dig office - temple
      trail(1.6, [[70, 28], [81, 28]]), // oasis - temple
      trail(1.6, [[59, 33], [59, 43]]), // oasis - sphinx
      trail(1.4, [[87, 35, 0], [87, 47, 0], [85, 54.5, -2.5]]), // temple - dig site, down into the pit
      rect('', WATER, -60, -60, 220, 63, -0.4, 'water'), // the Nile
    ],
    stations: [
      { room: 'Oasis', name: 'Draw water', game: 'hold', x: 63, z: 23 },
      { room: 'Oasis', name: 'Pack the camel bags', game: 'order', x: 55.5, z: 27 },
      { room: 'Dock', name: 'Unlock the cargo chest', game: 'keypad', x: 40, z: 3.6, duo: 'Read the cargo code' },
      { room: 'Dock', name: 'Fill a fuel can', game: 'valve', x: 47, z: 9.4, next: 'Prime the pumps', carry: 'canister' },
      { room: 'Pump House', name: 'Prime the pumps', game: 'valve', x: 11, z: 5.6 },
      { room: 'Dig Office', name: 'Read the cargo code', game: 'readout', x: 90.6, z: 9, duo: 'Unlock the cargo chest' },
      { room: 'Temple', name: 'Read the riddle on the wall', game: 'riddle', x: 94, z: 28 },
      { room: 'Temple', name: 'Light the oil lamps', game: 'simon', x: 84, z: 22.6 },
      { room: 'Sphinx', name: 'Translate the stele', game: 'glyphs', x: 55.2, z: 46 },
      { room: 'Sphinx', name: 'Brush sand off the paws', game: 'scrub', x: 61, z: 49.4 },
      { room: 'Dig Site', name: 'Sift the sand', game: 'hold', x: 88, z: 58 },
      { room: 'Dig Site', name: 'Label the finds', game: 'order', x: 80, z: 63.4 },
      { room: 'Antechamber', name: 'Check the work lamps', game: 'wires', x: 30.2, z: 35 },
      { room: "King's Chamber", name: 'Turn the sarcophagus key', game: 'key', x: 27, z: 54, duo: 'Turn the treasury key' },
      { room: "King's Chamber", name: 'Match the cartouches', game: 'glyphs', x: 20, z: 53 },
      { room: 'Treasury', name: 'Count the gold', game: 'order', x: 38, z: 62.4 },
      { room: 'Treasury', name: 'Turn the treasury key', game: 'key', x: 32, z: 59, duo: 'Turn the sarcophagus key' },
      { room: 'Catacombs', name: 'X-ray a mummy', game: 'hold', x: 55, z: 69.4, visual: 'scan' },
      { room: 'Catacombs', name: 'Map the tunnels', game: 'simon', x: 58, z: 62.6 },
    ],
    riddles: [
      { room: 'Oasis', text: 'Palms round a well in the middle of the sand: the one place nobody goes thirsty.' },
      { room: 'Dock', text: 'Boats with one big sail tie up here to rest from the river.' },
      { room: 'Sphinx', text: "A lion with a man's face, lying in the sand for four thousand years." },
      { room: "King's Chamber", text: 'Red granite, a stone coffin, and a king who left long ago.' },
      { room: 'Treasury', text: 'Gold nobody has counted since the pharaoh closed the door.' },
      { room: 'Catacombs', text: 'Long halls under the dunes, where the wrapped ones sleep.' },
      { room: 'Dig Site', text: 'A hole dug on purpose, to find what the sand was hiding.' },
      { room: 'Pump House', text: 'It keeps the river out, so the tombs stay dry.' },
    ],
    vents: [
      { room: "King's Chamber", x: 28.5, z: 52 },
      { room: 'Temple', x: 81.5, z: 33.5 },
      { room: 'Dig Office', x: 90.5, z: 12.5 },
      { room: 'Treasury', x: 39.5, z: 57.5 },
      { room: 'Oasis', x: 61, z: 32.5 },
      { room: 'Dock', x: 48.5, z: 3.5 },
      { room: 'Catacombs', x: 51.5, z: 68.5 },
      { room: 'Sphinx', x: 55.5, z: 43.5 },
      { room: 'Pump House', x: 15.5, z: 12.5 },
    ],
    fixes: [
      { kind: 'lights', room: 'Antechamber', name: 'Reset floodlights', game: 'switches', x: 23, z: 35 },
      { kind: 'comms', room: 'Dig Office', name: 'Reboot radio', game: 'wires', x: 82, z: 5.6 },
      { kind: 'meltdown', room: 'Pump House', name: 'Hold pump valve', x: 7, z: 12.6 },
      { kind: 'meltdown', room: 'Pump House', name: 'Hold pump valve', x: 15.6, z: 6 },
    ],
    sabotages: ['lights', 'comms', 'meltdown'],
    screens: [
      { kind: 'cams', room: 'Dig Office', x: 83, z: 12.6 },
      { kind: 'admin', room: 'Temple', x: 87.5, z: 30 },
    ],
    cams: [
      { name: 'Oasis', x: 60.5, z: 41.5, lx: 60.5, lz: 35.5 },
      { name: "King's Chamber", x: 33.5, z: 56.5, lx: 32.5, lz: 48.5 },
      { name: 'Catacombs', x: 64.5, z: 68.5, lx: 58.5, lz: 62.5 },
      { name: 'Temple', x: 85.5, z: 25.5, lx: 86.5, lz: 21.5 },
    ],
    lift: { x: 66.5, z: 34, stops: [[66.5, 31.9], [66.5, 35.8]], to: 'the oasis' }, // the well hoist, down into the catacombs
  },
  // ~165 x 115 m: Hollowmere, a village in a green hollow on a summer morning, and the vale next to it. All open: the
  // meadows between the lanes are a field, walked wherever the walls, houses and trees leave room. Limestone cliffs
  // wall it in to the north and east (a beck pours off them into the millpond); wooded hills roll away west; the mere
  // lies along the south, with an island in it. The village: the green, the market, the school and the smithy; round
  // it the windmill on its rise, the watermill under the falls, the quarry in the cliffs' corner, a stone circle on its
  // hill, the abbey ruin and its churchyard, the inn, the orchard, the allotments, the lakeside and its jetty, and the old
  // beacon tower, high enough to see it all from. A crag stands between the two vales: go round it by the farm lane or
  // the shore, or through it by the grotto. Past it: the farm, the railway halt (its train in), the woods and the
  // charcoal burners' camp, and the castle on its own crag. The cliffs are land (after the floors, so the floors win);
  // the hills past the field are the theme's relief (town.ts).
  town: {
    title: 'Hollowmere',
    story: 'balloon',
    sight: 400, // all of it
    spawn: { x: 52, z: 42 },
    land: [0, 0],
    areas: [
      oval('', WATER, 52, 4.6, 5.6, 2.7, -0.4, 'water'), // the millpond, under the falls
      line('', WATER, 1.6, [[52, -60, 15.8], [52, 1.2, 15.8]], 'water'), // the beck on the cliff top, pouring over into it
      oval('', WATER, 154, 43, 5, 3.6, -0.4, 'water'), // the farm's duck pond
      rect('Square', 0xe8c878, 42, 34, 20, 16),
      walled(oval('Watermill', 0x70b8d8, 52, 14, 7, 5)),
      walled(rect('Windmill', 0xf0d878, 8, 4, 18, 12)),
      rect('Quarry', 0xd8c0a0, 74, 3, 22, 15),
      walled(rect('Chapel', 0xb8a8f0, 13, 29, 12, 17)),
      walled(rect('Inn', 0xf0a060, 76, 25, 18, 14, 0, 'cave')), // a beamed hall under its own roof
      walled(oval('Cemetery', 0xa8c8b8, 14, 60, 10, 7.5)),
      rect('Market', 0xf0a878, 40, 56, 22, 12),
      walled(rect('Orchard', 0xc8e070, 80, 47, 14, 12)),
      walled(rect('Allotments', 0xa8d870, 6, 72, 22, 12)),
      oval('Lakeside', 0x88c8e8, 56, 80, 13, 7),
      oval('Lookout', 0xd8d8e0, 90, 76, 4.5, 4.5, 19.5, 'bridge'), // the beacon tower's top
      oval('Stones', 0xb8d0a0, 32, 22, 6, 6, 2), // the stone circle, on the level top of its hill
      walled(rect('School', 0xe8a0a0, 69, 42, 10, 8, 0, 'cave')),
      walled(rect('Smithy', 0xf08850, 68, 68, 10, 8, 0, 'cave')),
      { ...walled(oval('Grotto', 0x80e0d8, 107, 32, 6, 5, 0, 'cave')), over: 14 }, // in the crag between the vales
      rect('Farm', 0xe0c060, 118, 41, 18, 11),
      rect('Castle', 0xc0b0d0, 128, 5, 18, 13, 9), // on its crag
      rect('Station', 0xd08890, 128, 57, 20, 6, 0.9), // the platform; the line's along the south of it
      oval('Woods', 0x90b060, 142, 79, 7.5, 5), // the charcoal burners' camp
      oval('Island', 0xa0d8b0, 100, 108, 10, 7.5),
      street(1, [...arc(90, 76, 5.5, 180, -100, 0, 19.5, 28), ...arc(90, 76, 5.5, -100, -130, 19.5, 19.5, 3).slice(1)], 'bridge'), // the stair wound round the tower, to a landing
      line('Lakeside', 0x88c8e8, 1.1, [[57, 86.6], [57, 96.5]], 'bridge'), // the jetty, out over the mere
      { ...walled(street(1.3, [[100.6, 32], [103, 32]], 'cave')), over: 14 }, // the grotto's mouths: to the village...
      { ...walled(street(1.3, [[111, 32], [114.4, 32]], 'cave')), over: 14 }, // ...and to the farm
      lane(1.6, [[52, 33.6], [52, 18.6]]), // square - watermill
      lane(1.6, [[42.4, 42], [24.6, 40]]), // square - chapel
      lane(1.6, [[61.6, 38], [76.4, 32]]), // square - inn
      lane(1.5, [[61.6, 45], [69.4, 46]]), // square - school
      lane(2, [[51, 49.6], [51, 56.4]]), // square - market
      lane(1.5, [[45.4, 13], [25.6, 10]]), // watermill - windmill
      lane(1.5, [[58.6, 13], [74.4, 10]]), // watermill - quarry
      lane(1.4, [[17, 15.6], [19, 29.4]]), // windmill - chapel
      lane(1.4, [[86, 17.6], [86, 25.4]]), // quarry - inn
      lane(1.4, [[18, 45.6], [15, 53]]), // chapel - cemetery, under the lych gate
      lane(1.4, [[14, 67.4], [16, 72.4]]), // cemetery - allotments
      lane(1.5, [[27.6, 79], [43.4, 80]]), // allotments - lakeside
      lane(1.6, [[52, 67.6], [52, 73.4]]), // market - lakeside
      lane(1.3, [[23.6, 61], [40.4, 62]]), // cemetery - market, the back lane
      lane(1.5, [[61.6, 62], [80.4, 54]]), // market - orchard
      lane(1.4, [[61.6, 65.4], [68.4, 71]]), // market - smithy
      lane(1.4, [[77.6, 73], [82, 74]]), // smithy - the tower's foot
      lane(1.3, [[78.6, 48], [80.4, 49.4]]), // school - orchard
      lane(1.4, [[87, 38.6], [87, 47.4]]), // inn - orchard
      lane(1.4, [[84, 58.6], [81.5, 77.4]]), // orchard - the tower's foot
      lane(1.5, [[68.6, 80], [84.6, 76.6]]), // lakeside - the tower's foot
      lane(1.3, [[93.6, 32], [100.8, 32]], 0), // inn - grotto
      lane(1.3, [[114, 32], [117, 39], [119, 42]], 0), // grotto - farm
      lane(1.5, [[93.6, 56], [104, 52], [118.4, 47]]), // orchard - farm, through the gap
      lane(1.4, [[79.6, 80.4], [85, 85.4], [100, 85.4], [116, 83], [134.8, 80]], 0.2), // the tower's foot - woods, along the shore
      lane(1.4, [[127, 51.6], [124, 56], [124, 60]]), // farm - station, to the ramp up its platform...
      lane(1.4, [[124, 60, 0], [128.4, 60, 0.9]], 0), // ...and up it
      lane(1.4, [[138, 51, 0], [139, 54.6, 0], [139, 57.4, 0.9]], 0), // the steps up the back of it
      lane(1.4, [[151.6, 60, 0], [147.6, 60, 0.9]], 0), // and the ramp at its far end, down to...
      lane(1.4, [[151.6, 60], [155, 63], [155, 68], [147, 76]], 0), // ...the crossing, and over the line to the woods
      lane(1.4, [[124, 60], [124, 69], [122, 82]], 0.2), // station - the shore path, past the buffers
      lane(1.6, [[135.4, 43, 0], [146, 37, 1], [153, 28, 3.4], [153, 17, 6.4], [147, 12, 9], [145.4, 12, 9]], 0), // farm - castle, the track up its crag
      lane(1.2, [[118, 27, 0], [119.6, 17, 4.6], [124, 12, 7.6], [128.4, 11, 9]], 0), // grotto - castle, the steep way up
      lane(1.2, [[97, 86], [99, 101]], 0, 'bridge'), // the shore - the island, two boardwalks over the mere
      lane(1.2, [[125, 86], [108.6, 106.6]], 0, 'bridge'),
      // Landmarks on the field (flat land: the theme puts something solid on each)
      land(rect('', 0, 13.5, -1, 7, 4.8)), // the windmill
      land(rect('', 0, 55.4, 0, 10.6, 8.4)), // the watermill's house and wheel
      land(rect('', 0, 73.4, 0, 5.2, 3)), // the lime kiln
      land(oval('', 0, 90, 76, 6.9, 6.9)), // the beacon tower and its stair
      land(rect('', 0, -1, 56, 5, 7)), // the mausoleum
      land(rect('', 0, 1, 74, 4.5, 5)), // the shed
      land(rect('', 0, 9, 25.4, 4, 3.6)), // the abbey's bell tower
      land(rect('', 0, 64.6, 85, 4, 3)), // the boat on the bank
      land(rect('', 0, 128, 33, 10, 7)), // the barn
      land(rect('', 0, 129, 63, 22, 3.4)), // the train
      land(rect('', 0, 125, 63, 2, 3.4)), // the buffers
      land(rect('', 0, 152.6, 55, 3.6, 3.6)), // the signal box
      // The cliffs: limestone, in bays and buttresses, a step lower where the quarry has cut into them
      land(rect('', 0, 70, -6, 36, 6.6, 4.5)), // the quarry's lower bench...
      land(rect('', 0, 96.6, -6, 9, 26, 4.5)),
      land(rect('', 0, 72, -10, 36, 5, 9)), // ...and its upper one
      land(rect('', 0, 99, -10, 9, 31, 9)),
      land(oval('', 0, 52, -2.2, 7.5, 4.2, 16)), // round the falls
      land(oval('', 0, 40, -3.5, 9, 4.8, 16)),
      land(oval('', 0, 63, -4, 8, 5, 16)),
      land(rect('', 0, 106, -60, 8, 80, 14)), // the crag between the vales, out from the north cliffs...
      land(oval('', 0, 107.5, 31, 8.5, 12.5, 14)), // ...the grotto under this end of it
      land(oval('', 0, 107, 67, 5.5, 8, 12.5)), // and the rest of it, across the gap
      land(oval('', 0, 137, 11.5, 16, 13.5, 9)), // the castle's crag
      land(oval('', 0, 124, -4, 9, 5, 16)),
      land(oval('', 0, 156, -3, 8, 6, 16)),
      land(rect('', 0, 28, -60, 260, 54.5, 16)), // the north cliffs
      land(oval('', 0, 165, 27, 5.5, 11, 14)),
      land(oval('', 0, 166, 52, 4.6, 8, 14)),
      land(oval('', 0, 165, 78, 5, 9, 14)),
      land(rect('', 0, 163, -60, 130, 152, 14)), // the east cliffs...
      land(oval('', 0, 173, 92, 9, 10, 14)), // ...down into the mere in steps, a stack off their end
      land(oval('', 0, 166.5, 95, 5, 6.5, 9)),
      land(oval('', 0, 168, 104, 4, 3.5, 5)),
      land(oval('', 0, 160.5, 105, 1.7, 1.7, 6)),
      rect('', WATER, -60, 88, 340, 160, -0.4, 'water'), // the mere
      { ...rect('Hall', TRAIL, 1, 1, 162, 87, 0, 'field'), hills: HILLS },
    ],
    houses: [
      [45.7, 29.9, 7, 5.8, 180, 2], [58.6, 29.9, 7.4, 5.8, 180, 3], // round the green: north...
      [37.9, 36.1, 5.8, 5.8, 270, 3], [37.9, 47.1, 6.2, 5.8, 270, 2], // ...west...
      [66.1, 51.2, 5.8, 5.6, 90, 2], [67.6, 29.2, 6.8, 5.4, 180, 2], // ...east...
      [44.8, 53.1, 6.4, 4.4, 0, 2], [58, 53.1, 7.6, 4.4, 0, 2], // ...and between it and the market
      [35.9, 57.1, 5.4, 5.8, 270, 2], [35.9, 67.1, 5.8, 5.8, 270, 3], [44.6, 71.8, 6.6, 4.8, 0, 2], // round the market
      [46.1, 23, 5.8, 5.6, 270, 1], [58, 22.8, 6, 5.6, 90, 2], // up the lane to the watermill
      [31.2, 35.2, 6, 5.2, 180, 1], [31.4, 46.4, 6.4, 5.4, 0, 2], // along the lane to the abbey
      [73.4, 62.7, 6.6, 5.2, 0, 1], // on the orchard lane
      [123.4, 36.8, 7.6, 5.8, 180, 2], // the farmhouse
      [132.8, 54.2, 7, 4.4, 180, 1], // the station house, its front on the platform
    ],
    gates: [
      [26.5, 14], [15, 16.5], [7.5, 9], // the windmill's yard
      [46.5, 18], [58, 17.6], // the watermill's
      [12.5, 43], [25.5, 35.5], // breaches in the abbey's walls
      [7, 66.4], [21.8, 54], // the churchyard
      [83, 46.5], [94.5, 49], [88, 59.5], // the orchard
      [28.5, 75], [10, 84.5], [5.5, 82], // the allotments
    ],
    woods: [
      [141, 78, 25, 11, 0.8], // round the burners' camp
      [157, 26, 7, 10, 0.5], [118, 12, 7, 12, 0.5], // under the castle's crag
      [5, 33, 6, 12, 0.55], [28, 70, 8, 5, 0.45], [70, 20, 8, 4, 0.45], // copses round the village
      [100, 108, 10, 8, 0.3], // the island
      [97, 66, 4, 6, 0.6],
      [160, 64.9, 8, 2.8, 0], // the line, to its tunnel
    ],
    // Village work, each game what the job really is. No card swipes or crank wheels (the fiddly ones). The team
    // tasks' halves are neighbours (a short walk, not across the valley); the chains are a walk with something in hand.
    stations: [
      { room: 'Square', name: 'Fix the lights round the green', game: 'wires', x: 45, z: 34.6 },
      { room: 'Square', name: "Set the town clock's chimes", game: 'simon', x: 59, z: 49.4 },
      { room: 'Watermill', name: 'Open the mill race', game: 'sluice', x: 55.5, z: 17.4 },
      { room: 'Watermill', name: "Read the combination off the miller's slate", game: 'readout', x: 52, z: 10.2, duo: 'Open the granary padlock' },
      { room: 'Windmill', name: 'Open the granary padlock', game: 'keypad', x: 21, z: 4.6, duo: "Read the combination off the miller's slate" },
      { room: 'Windmill', name: "Oil the windmill's gears", game: 'fuel', x: 11, z: 10 },
      { room: 'Quarry', name: 'Chip a quartz crystal from the rock face', game: 'chisel', x: 78, z: 3.6, next: 'Tune the crystal wireless', carry: 'sample' },
      { room: 'Quarry', name: "Match the mason's marks", game: 'glyphs', x: 90, z: 3.6 },
      { room: 'Chapel', name: "Read the hymn-book's riddle", game: 'riddle', x: 14, z: 33 },
      { room: 'Chapel', name: "Turn the abbot's key to the crypt", game: 'key', x: 23.8, z: 33, duo: "Turn the sexton's key to the crypt" },
      { room: 'Cemetery', name: "Turn the sexton's key to the crypt", game: 'key', x: 9, z: 58, duo: "Turn the abbot's key to the crypt" },
      { room: 'Cemetery', name: 'Clean the moss off the old names', game: 'scrub', x: 19, z: 64 },
      { room: 'Inn', name: 'Tune the crystal wireless', game: 'tune', x: 79, z: 25.6 },
      { room: 'Inn', name: "Read the cider-store code off the landlord's slate", game: 'readout', x: 93.2, z: 27, duo: 'Open the cider store' },
      { room: 'Inn', name: 'Sort the post by house number', game: 'order', x: 82, z: 38.4 },
      { room: 'Orchard', name: 'Open the cider store', game: 'keypad', x: 93.2, z: 53, duo: "Read the cider-store code off the landlord's slate" },
      { room: 'Orchard', name: 'Smoke the beehives', game: 'hold', x: 90, z: 47.6 },
      { room: 'Market', name: 'Draw a can of lamp oil', game: 'pump', x: 44, z: 56.6, next: 'Fill the lantern on the jetty', carry: 'canister' },
      { room: 'Market', name: "Fire up the baker's oven", game: 'stoke', x: 60, z: 67.4 },
      { room: 'Allotments', name: 'Fill the watering can at the pump', game: 'pump', x: 8, z: 72.6 },
      { room: 'Allotments', name: 'Dig up the potatoes', game: 'scrub', x: 20, z: 83.4 },
      { room: 'Lakeside', name: 'Fill the lantern on the jetty', game: 'fuel', x: 57, z: 95.6 },
      { room: 'Lookout', name: 'Spot the balloon through the telescope', game: 'aim', x: 86.6, z: 76 },
      { room: 'Lookout', name: 'Light the beacon fire', game: 'stoke', x: 90, z: 72.8, visual: 'beacon' },
      { room: 'Stones', name: 'Match the marks on the standing stones', game: 'glyphs', x: 32, z: 17.8 },
      { room: 'Stones', name: 'Read the riddle on the fallen stone', game: 'riddle', x: 28.6, z: 25 },
      { room: 'School', name: 'Read the safe code off the blackboard', game: 'readout', x: 72, z: 42.6, duo: "Open the smith's safe" },
      { room: 'School', name: 'Put the class register in order', game: 'order', x: 76, z: 49.4 },
      { room: 'Smithy', name: "Open the smith's safe", game: 'keypad', x: 72, z: 75.4, duo: 'Read the safe code off the blackboard' },
      { room: 'Smithy', name: 'Work the forge bellows', game: 'stoke', x: 73, z: 68.6 },
      { room: 'Farm', name: 'Fill the horse trough', game: 'pump', x: 120, z: 51.4 },
      { room: 'Farm', name: 'Hold the gate while the sheep come in', game: 'hold', x: 130, z: 41.6 },
      { room: 'Station', name: 'Signal the up train on the block bell', game: 'simon', x: 143, z: 57.6 },
      { room: 'Station', name: 'Set the points for the siding', game: 'switches', x: 145, z: 62.4 },
      { room: 'Castle', name: "Clean the moss off the founders' stone", game: 'scrub', x: 137, z: 5.6 },
      { room: 'Castle', name: "Turn the constable's key to the treasury", game: 'key', x: 130, z: 17.4, duo: "Turn the smugglers' key to the treasury" },
      { room: 'Grotto', name: "Turn the smugglers' key to the treasury", game: 'key', x: 107, z: 36, duo: "Turn the constable's key to the treasury" },
      { room: 'Grotto', name: 'Chip a geode out of the grotto wall', game: 'chisel', x: 107, z: 28 },
      { room: 'Woods', name: 'Draw a can of pine tar', game: 'pump', x: 145, z: 82, next: "Tar the old ferry's hull", carry: 'canister' },
      { room: 'Woods', name: 'Keep the charcoal kiln burning', game: 'stoke', x: 142, z: 75 },
      { room: 'Island', name: "Tar the old ferry's hull", game: 'fuel', x: 105, z: 111 },
      { room: 'Island', name: 'Lift the gate on the eel trap', game: 'sluice', x: 93, z: 110 },
    ],
    riddles: [
      { room: 'Chapel', text: 'No roof and no monks, yet the faithful still come: only the ivy kneels at the altar.' },
      { room: 'Cemetery', text: 'Everyone in the village ends up here in the end, under a stone with their name on it.' },
      { room: 'Quarry', text: 'Every wall in the village was cut from me, and I am still being cut.' },
      { room: 'Lookout', text: 'Climb my stair to the top and you can see the whole valley, the mere and the cliffs.' },
      { room: 'Allotments', text: 'Cabbages in rows and a scarecrow on guard, and the crows know better.' },
      { room: 'Market', text: 'Come at dawn for bread and apples, before the best of it is gone.' },
      { room: 'Inn', text: 'A fire, a pint and a song, and the oldest sign in the valley over the door.' },
      { room: 'Watermill', text: 'The falls turn my wheel and my wheel grinds the corn.' },
      { room: 'Windmill', text: 'Four arms and no hands, I turn all day in the wind on the edge of the meadow.' },
      { room: 'Orchard', text: 'Apples on the boughs and bees in their boxes, humming in the grass.' },
      { room: 'Lakeside', text: 'Boats on the shingle and willows in the water, where the jetty runs out over the mere.' },
      { room: 'Stones', text: 'Older than the abbey and the mill, we stand in a ring on the hill and have never once danced.' },
      { room: 'School', text: 'Chalk and slates and a bell at nine: half the valley learned its letters in me.' },
      { room: 'Smithy', text: 'Iron goes in cold and comes out ringing, and every horse in the valley knows my door.' },
      { room: 'Farm', text: 'Hens in the yard and hay to the rafters, and I am up before the sun.' },
      { room: 'Station', text: 'The iron road ends here, and the kettle on wheels sits and sighs.' },
      { room: 'Castle', text: 'I kept two valleys safe for five hundred years, and now only the jackdaws keep me.' },
      { room: 'Grotto', text: 'Walk in under the hill, where the walls glitter and the water drips in the dark.' },
      { room: 'Woods', text: 'Smoke among the trees and nothing on fire: we burn it slow, and we burn it black.' },
      { room: 'Island', text: 'Two ways over the planks to me, or else you would have to swim.' },
    ],
    vents: [ // the old drains and culverts
      { room: 'Square', x: 60.5, z: 35.5 },
      { room: 'Watermill', x: 47.5, z: 12.5 },
      { room: 'Windmill', x: 9.5, z: 14.5 },
      { room: 'Quarry', x: 82.5, z: 4.5 },
      { room: 'Chapel', x: 23.5, z: 44.5 },
      { room: 'Inn', x: 78.5, z: 37.5 },
      { room: 'Cemetery', x: 8.5, z: 63.5 },
      { room: 'Market', x: 41.5, z: 66.5 },
      { room: 'Orchard', x: 92.5, z: 57.5 },
      { room: 'Allotments', x: 26.5, z: 73.5 },
      { room: 'Lakeside', x: 47.5, z: 77.5 },
      { room: 'Stones', x: 35.5, z: 19.5 },
      { room: 'School', x: 69.5, z: 49.5 },
      { room: 'Smithy', x: 77.5, z: 68.5 },
      { room: 'Farm', x: 135.5, z: 50.5 },
      { room: 'Station', x: 128.5, z: 62.5 },
      { room: 'Castle', x: 144.5, z: 16.5 },
      { room: 'Grotto', x: 103.5, z: 30.5 },
      { room: 'Woods', x: 137.5, z: 81.5 },
      { room: 'Island', x: 100.5, z: 113.5 },
    ],
    fixes: [
      { kind: 'lights', room: 'Inn', name: 'Reset the lamp switches', game: 'switches', x: 93.2, z: 37 },
      { kind: 'comms', room: 'Watermill', name: 'Splice the telegraph wire', game: 'wires', x: 56, z: 11.6 },
      { kind: 'meltdown', room: 'Quarry', name: "Hold the crane's brake", x: 76, z: 17.4 },
      { kind: 'meltdown', room: 'Quarry', name: "Hold the crane's brake", x: 94, z: 17.4 },
      // the flood: the beck's in spate, and both sluices must be opened (anyone, one at a time) before the valley's under
      { kind: 'flood', room: 'Watermill', name: 'Open the millpond sluice', game: 'sluice', x: 48.5, z: 16.6 },
      { kind: 'flood', room: 'Lakeside', name: 'Open the weir sluice', game: 'sluice', x: 62, z: 82.4 },
    ],
    sabotages: ['lights', 'comms', 'meltdown', 'flood'],
    screens: [
      { kind: 'cams', room: 'Lookout', x: 93, z: 76 },
      { kind: 'admin', room: 'Inn', x: 90, z: 32 },
    ],
    cams: [
      { name: 'Orchard', x: 86.5, z: 50.5, lx: 82.5, lz: 49.5 },
      { name: 'Smithy lane', x: 80.5, z: 74.5, lx: 84.5, lz: 75.5 },
      { name: 'Village green', x: 51.5, z: 49.5, lx: 52.5, lz: 45.5 },
      { name: 'Grotto', x: 112.5, z: 33.5, lx: 104.5, lz: 34.5 },
    ],
  },
}
export const isMap = (id: unknown): id is MapId => typeof id === 'string' && Object.hasOwn(MAPS, id)
export const isFloor = (a?: Area) => !!a && a.kind !== 'water' && a.kind !== 'land'
export const mainRects = (m: GameMap) => m.areas.filter((a, i) => a.name && a.name !== 'Hall' && m.areas.findIndex(b => b.name === a.name) === i)
export const roomsOf = (m: GameMap) => [...new Set(m.stations.map(s => s.room))] // every room has a task: the doors you can lock
export const hasAirlocks = (m: GameMap) => m.areas.some(a => a.zone === 'lock')
export const doorRooms = (m: GameMap) => [...roomsOf(m), ...(hasAirlocks(m) ? [AIRLOCKS] : [])] // the doors sabotage: a room, or the airlocks (lockout)
export const breachRooms = (m: GameMap) => (m.sabotages.includes('breach') ? m.fixes.filter(f => f.kind === 'breach').map(f => f.room) : [])

// Task chains: for each station, which chain it's in (its first station), its step (0 = the first), how many steps
// the chain has, and what you carry along it. Single tasks are chains of one.
export type Link = { head: number; step: number; steps: number; carry?: Item }
const links = new WeakMap<GameMap, Link[]>()
export const chains = (m: GameMap) => links.get(m) ?? links.set(m, makeLinks(m)).get(m)!
function makeLinks(m: GameMap): Link[] {
  const index = new Map(m.stations.map((s, i) => [s.name, i]))
  const out: Link[] = []
  const pointed = new Set(m.stations.flatMap(s => (s.next === undefined ? [] : [index.get(s.next)])))
  m.stations.forEach((s, head) => {
    if (pointed.has(head)) return
    const run = [head]
    for (let n = s.next; n !== undefined && run.length < 10; n = m.stations[run.at(-1)!].next) run.push(index.get(n) ?? -1)
    run.forEach((i, step) => i >= 0 && (out[i] = { head, step, steps: run.length, carry: s.carry }))
  })
  return out
}
// The map's duos: each pair of stations naming each other, once, [key or readout, key or keypad].
const pairs = new WeakMap<GameMap, [number, number][]>()
export const duos = (m: GameMap) =>
  pairs.get(m) ??
  pairs.set(m, m.stations.flatMap((s, a) => {
    const b = m.stations.findIndex(o => o.name === s.duo)
    return b >= 0 && m.stations[b].duo === s.name && (s.game === 'readout' || (s.game === 'key' && a < b)) ? [[a, b] as [number, number]] : []
  })).get(m)!
// What a player with these unfinished stations is carrying: they're partway along a chain.
export const carrying = (m: GameMap, todo: Iterable<number>): Item | undefined => {
  const l = chains(m)
  for (const i of todo) if (l[i]?.step) return l[i].carry
}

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
  x < a.x || z < a.z || x > a.x + a.w || z > a.z + a.d ? false
  : a.path ? near(a.path, x, z).d <= a.r!
  : a.oval ? ((x - a.x - a.w / 2) / (a.w / 2)) ** 2 + ((z - a.z - a.d / 2) / (a.d / 2)) ** 2 <= 1
  : x >= a.x && x < a.x + a.w && z >= a.z && z < a.z + a.d
// An area's floor (or surface) height at a point: flat, or along the trail, and up over any hills.
export const height = (a: Area, x: number, z: number) => (a.path ? near(a.path, x, z).y : a.y) + (a.hills ? rise(a.hills, x, z) : 0)
function rise(hills: number[][], x: number, z: number) {
  let y = 0
  for (const [hx, hz, r, R, h] of hills) {
    const d = Math.hypot(x - hx, z - hz)
    if (d >= R) continue
    const t = Math.min(1, (R - d) / (R - r))
    y += h * t * t * (3 - 2 * t)
  }
  return y
}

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
  const field = m.areas.find(a => a.kind === 'field')
  return { W, D, cell, at, h, ...(field ? stand(m, field, cells, W, D) : { stands: () => undefined, plants: [] }) }
}

// What stands on a field, in its cells: they stop being floor (the ground carries on under them), so nobody (no bot
// either) walks through. Houses and their front gardens; walls along the edges of the floors that have them; trees and
// bushes, with room to walk between any two. Worked out from the map alone, so it's the same for everyone.
export type Stands = 'house' | 'wall' | 'tree'
export interface Plant { x: number; z: number; tree: boolean; wood: boolean } // tree: or a bush; wood: one of a wood's
const noise = (x: number, z: number, k: number) => {
  let n = Math.imul(x, 374761393) + Math.imul(z, 668265263) + Math.imul(k, 1442695041)
  n = Math.imul(n ^ (n >>> 13), 1274126177)
  return ((n ^ (n >>> 16)) >>> 0) / 2 ** 32
}
function stand(m: GameMap, field: Area, cells: (Area | undefined)[], W: number, D: number) {
  const what = new Map<number, Stands>()
  const ground: Area = { ...field, name: '', kind: 'land' }
  const open = (x: number, z: number) => x >= 0 && z >= 0 && x < W && z < D && cells[x + z * W] === field
  const round = (x: number, z: number, r: number, f: (x: number, z: number) => boolean | undefined) => {
    for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) if ((dx || dz) && f(x + dx, z + dz)) return true
    return false
  }
  const each = (f: (x: number, z: number) => Stands | false | undefined) => {
    const put: [number, Stands][] = []
    for (let z = 0; z < D; z++)
      for (let x = 0; x < W; x++) {
        const s = open(x, z) && f(x, z)
        if (s) put.push([x + z * W, s])
      }
    for (const [c, s] of put) (cells[c] = ground), what.set(c, s)
  }
  const houses = (m.houses ?? []).map(([x, z, w, d, facing]) => ({ x, z, w, d, c: Math.cos((facing * Math.PI) / 180), s: Math.sin((facing * Math.PI) / 180) }))
  each((x, z) => {
    for (const o of houses) {
      const dx = x + 0.5 - o.x, dz = z + 0.5 - o.z, u = dx * o.c - dz * o.s, v = dx * o.s + dz * o.c // v: back from its front
      if (Math.abs(u) < o.w / 2 + 0.55 && v < o.d / 2 + 0.55 && v > -o.d / 2 - 1.3) return 'house'
    }
  })
  const gate = (x: number, z: number) => m.gates?.some(([gx, gz]) => Math.hypot(x + 0.5 - gx, z + 0.5 - gz) < 1.8)
  each((x, z) => {
    const by = (nx: number, nz: number) => {
      const a = nx < 0 || nz < 0 || nx >= W || nz >= D ? undefined : cells[nx + nz * W]
      return !!a?.walled && isFloor(a) && (a.walled === 1 ? !gate(x, z) : noise(Math.floor(x / 5), Math.floor(z / 5), 1) < a.walled)
    }
    return !rise(field.hills ?? [], x + 0.5, z + 0.5) && round(x, z, 1, by) && 'wall'
  })
  // Trees and bushes: one to a 3 m square at most, off the middle of it
  const plants: Plant[] = []
  const keep = [...m.stations, ...m.fixes, ...m.vents, ...m.screens, ...(m.gates ?? []).map(([x, z]) => ({ x, z }))]
  for (let j = 0; j < D; j += 3)
    for (let i = 0; i < W; i += 3) {
      const x = i + Math.floor(noise(i, j, 2) * 3), z = j + Math.floor(noise(i, j, 3) * 3)
      if (!open(x, z) || round(x, z, 1, (a, b) => !open(a, b)) || keep.some(p => Math.hypot(p.x - x - 0.5, p.z - z - 0.5) < 3)) continue
      const shares = (m.woods ?? []).filter(([wx, wz, rx, rz]) => ((x + 0.5 - wx) / rx) ** 2 + ((z + 0.5 - wz) / rz) ** 2 < 1).map(w => w[4])
      if (shares.includes(0)) continue
      const wood = Math.max(0, ...shares)
      const n = noise(i, j, 4), tree = n < (wood || 0.035)
      if (!tree && n > (wood || 0.035) + 0.04) continue
      cells[x + z * W] = ground
      what.set(x + z * W, 'tree')
      plants.push({ x: x + 0.5, z: z + 0.5, tree, wood: tree && wood > 0 })
    }
  return { stands: (x: number, z: number) => (x < 0 || z < 0 || x >= W ? undefined : what.get(x + z * W)), plants }
}
