import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { MAPS, STEP, covers, grid, height, isFloor, mainRects, type Area, type MapId } from '../../../shared/maps'
import { cyberpunk } from './cyberpunk'
import { desert } from './desert'
import { jungle } from './jungle'
import { CAVE_H, WALL_H, canvasTexture, glow, hash, seeded, surfaces, type Kit } from './kit'
import { moon } from './moon'
import { town } from './town'

const THEMES = { cyberpunk, jungle, moon, desert, town }
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]]
type P = [number, number]
export type World = ReturnType<typeof buildWorld>

// The layout is the same for every map: a heightfield of floor, water and land cells, with the floor's outline smoothed
// (45° staircases become straight diagonals) and walls along it, consoles, vents, doors, the table. The theme dresses it.
export function buildWorld(id: MapId) {
  const m = MAPS[id]
  const g = grid(m)
  const { W, D, at, h } = g
  // Past the play area the world goes on, M cells each way: land and water only, for the view from up high.
  const M = id === 'cyberpunk' ? 75 : id === 'moon' ? 70 : id === 'desert' ? 60 : 45 // the city's sky deck and the ship's cabin see further than the treehouse; the valley is open
  const outer: (Area | undefined)[] = []
  for (let j = -M; j < D + M; j++)
    for (let i = -M; i < W + M; i++) {
      const a = g.cell(i, j) ?? m.areas.find(a => covers(a, i + 0.5, j + 0.5))
      outer.push(isFloor(a) && !g.cell(i, j) ? undefined : a)
    }
  const cell = (i: number, j: number) => (i < -M || j < -M || i >= W + M || j >= D + M ? undefined : outer[i + M + (j + M) * (W + 2 * M)])
  const group = new THREE.Group()
  const colliders = new THREE.Group() // walls, consoles, props: collision and interaction raycasts
  group.add(colliders)
  const rng = seeded([...id].reduce((h, c) => h * 31 + c.charCodeAt(0), 7))

  // Where no area is, the ground: flat, or (in the city) blocks of rooftops 6 m square, in whole 3 m storeys.
  const [base, vary] = m.land
  const ground = (i: number, j: number) => cell(i, j)?.y ?? base + Math.floor(hash(Math.floor(i / 6), Math.floor(j / 6)) * (vary / 3 + 1)) * 3
  const surface = (i: number, j: number, x: number, z: number) => {
    const a = cell(i, j)
    return a && (isFloor(a) || a.hills) ? height(a, x, z) : ground(i, j) // hills: what stands on a field (a house, a tree), the ground carrying on under it
  }

  // Grid corners, smoothed: where three of the four cells round a corner are one kind (floor, water, land) and the
  // fourth another, the corner moves halfway toward the odd one's centre.
  const kind = (i: number, j: number) => (at(i, j) ? 0 : cell(i, j)?.kind === 'water' ? 1 : 2)
  const corners: P[] = []
  for (let j = -M; j <= D + M; j++)
    for (let i = -M; i <= W + M; i++) {
      const ks = [kind(i - 1, j - 1), kind(i, j - 1), kind(i - 1, j), kind(i, j)]
      const odd = new Set(ks).size === 2 ? ks.findIndex(k => ks.filter(o => o === k).length === 1) : -1
      corners.push(odd < 0 ? [i, j] : [i + ((odd % 2) - 0.5) * 0.5, j + ((odd >> 1) - 0.5) * 0.5])
    }
  const corner = (i: number, j: number) => corners[i + M + (j + M) * (W + 2 * M + 1)]

  // Every edge between two cells: the floor's outline (walls), ledges between floors, and faces wherever surfaces differ.
  const edges: Kit['edges'] = []
  const drops: { a: P; b: P; lo: P; hi: P; n: P }[] = []
  const faces: { a: P; b: P; lo: P; hi: P; n: P; top: { area?: Area; room?: Area; y: number; water: boolean; cave: boolean; lintel?: boolean } }[] = []
  const land: Area = { name: '', color: 0, x: 0, z: 0, w: 0, d: 0, y: 99, kind: 'land' } // whatever a cave's hill is
  const caveTop = (a: Area | undefined, x: number, z: number) => (a?.kind === 'cave' ? height(a, x, z) + CAVE_H : -Infinity)
  const pair = (i: number, j: number, i2: number, j2: number, a: P, b: P, n: P) => {
    const A = at(i, j), B = at(i2, j2)
    const sA: P = [surface(i, j, ...a), surface(i, j, ...b)]
    const sB: P = [surface(i2, j2, ...a), surface(i2, j2, ...b)]
    if (!!A !== !!B) {
      const F = (A ?? B)!
      const out = A ? sB : sA
      edges.push({ a, b, ya: height(F, ...a), yb: height(F, ...b), n: A ? [-n[0], -n[1]] : n, area: F, out: (out[0] + out[1]) / 2 })
      // A cave is walled up to its ceiling, whatever's outside.
      out[0] = Math.max(out[0], caveTop(F, ...a))
      out[1] = Math.max(out[1], caveTop(F, ...b))
    } else if (A && B && A !== B && Math.max(Math.abs(sA[0] - sB[0]), Math.abs(sA[1] - sB[1])) > STEP) {
      drops.push({ a, b, lo: [Math.min(sA[0], sB[0]), Math.min(sA[1], sB[1])], hi: [Math.max(sA[0], sB[0]), Math.max(sA[1], sB[1])], n: sA[0] + sA[1] > sB[0] + sB[1] ? n : [-n[0], -n[1]] })
    }
    // The lintel over a cave mouth
    if (A && B && (A.kind === 'cave') !== (B.kind === 'cave') && (A.over ?? B.over) === undefined) {
      const c = A.kind === 'cave' ? A : B
      const lo: P = [height(c, ...a) + CAVE_H, height(c, ...b) + CAVE_H]
      faces.push({ a, b, lo, hi: [lo[0] + 2.5, lo[1] + 2.5], n: c === A ? n : [-n[0], -n[1]], top: { room: c, y: lo[0] + 2.5, water: false, cave: true, lintel: true } })
    }
    // A cave inside a hill: the hill's face over its mouth (and wherever the ground round it is lower)
    const lid = A?.over !== undefined ? A : B
    if (lid?.over !== undefined && A?.over !== B?.over) {
      const by = lid === A ? sB : sA, y = lid.over
      const lo: P = [Math.max(by[0], height(lid, ...a) + CAVE_H), Math.max(by[1], height(lid, ...b) + CAVE_H)]
      if (Math.min(...lo) < y - 0.02) faces.push({ a, b, lo, hi: [y, y], n: lid === A ? n : [-n[0], -n[1]], top: { area: land, y, water: false, cave: false } })
    }
    const up = sA[0] + sA[1] > sB[0] + sB[1] // A is the higher side
    const cave = A?.kind === 'cave' || B?.kind === 'cave'
    if (Math.max(Math.abs(sA[0] - sB[0]), Math.abs(sA[1] - sB[1])) < 0.02) return
    faces.push({
      a, b, n: up ? n : [-n[0], -n[1]],
      lo: [Math.min(sA[0], sB[0]), Math.min(sA[1], sB[1])],
      hi: [Math.max(sA[0], sB[0]), Math.max(sA[1], sB[1])],
      top: up ? { area: A, room: B, y: sA[0], water: cell(i, j)?.kind === 'water', cave } : { area: B, room: A, y: sB[0], water: cell(i2, j2)?.kind === 'water', cave },
    })
  }
  for (let j = -M; j < D + M; j++)
    for (let i = -M; i < W + M; i++) {
      if (i + 1 < W + M) pair(i, j, i + 1, j, corner(i + 1, j), corner(i + 1, j + 1), [1, 0]) // n: from A toward B
      if (j + 1 < D + M) pair(i, j, i, j + 1, corner(i, j + 1), corner(i + 1, j + 1), [0, 1])
    }

  // Cells along the floor that aren't floor: hedges, cliff tops, building fronts.
  const walls: Kit['walls'] = []
  for (let z = 0; z < D; z++)
    for (let x = 0; x < W; x++) {
      if (at(x, z)) continue
      const ys: number[] = []
      let ax = 0, az = 0
      for (let dz = -1; dz <= 1; dz++)
        for (let dx = -1; dx <= 1; dx++) if (at(x + dx, z + dz)) ys.push(h(x + dx + 0.5, z + dz + 0.5)!), (ax -= dx), (az -= dz)
      if (!ys.length) continue
      const l = Math.hypot(ax, az) || 1
      walls.push({ x, z, y: ground(x, z), lo: Math.min(...ys), hi: Math.max(...ys), away: [ax / l, az / l] })
    }
  // Prop spots: room cells against a wall, clear of panels, vents, the table and doorways. Seeded, so props block the same cells for everyone.
  const keep = [...m.stations, ...m.fixes, ...m.screens, ...m.vents, m.spawn, ...(m.lift?.stops.map(([x, z]) => ({ x, z })) ?? [])]
  const spots: Kit['spots'] = []
  for (let z = 0; z < D; z++)
    for (let x = 0; x < W; x++) {
      const a = at(x, z)
      if (!a || a.name === 'Hall' || a.kind === 'bridge' || SIDES.every(([dx, dz]) => at(x + dx, z + dz))) continue
      let doorway = false
      for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) doorway ||= at(x + dx, z + dz)?.name === 'Hall'
      const wall = SIDES.find(([dx, dz]) => !at(x + dx, z + dz))! as P
      if (!doorway && keep.every(p => Math.hypot(p.x - x - 0.5, p.z - z - 0.5) > 2.2) && rng() < 0.3) spots.push({ x: x + 0.5 + wall[0] * 0.1, z: z + 0.5 + wall[1] * 0.1, area: a, wall })
    }
  const theme = THEMES[id]({ m, ...g, cell, M, corner, ground, walls, edges, group, colliders, spots, rng })

  // Tops: every cell's floor, water or ground, UVs in metres.
  // Open ground (no area at all) can take the theme's relief: craters and hills, nothing next to an area.
  const tops = surfaces()
  const roofs = surfaces()
  const relief = theme.relief ?? (() => 0)
  const roof = (a: Area) => (typeof theme.roof === 'function' ? theme.roof(a) : theme.roof)
  for (let j = -M; j < D + M; j++)
    for (let i = -M; i < W + M; i++) {
      const a = at(i, j)
      const ring = [corner(i, j), corner(i, j + 1), corner(i + 1, j + 1), corner(i + 1, j)]
      const pts = ring.map(([x, z]) => [x, surface(i, j, x, z) + (cell(i, j) ? 0 : relief(x, z)), z])
      const uvs = ring.map(([x, z]) => [x, z])
      tops.quad(a ? theme.floor(a) : cell(i, j)?.kind === 'water' ? theme.water : theme.ground, pts, uvs)
      if (a?.over !== undefined) tops.quad(theme.ground, ring.map(([x, z]) => [x, a.over!, z]), uvs) // the hill over it
      if (a?.kind === 'cave') roofs.quad(roof(a), pts.map(([x, y, z]) => [x, y + CAVE_H, z]).reverse(), uvs.reverse()) // facing down
    }
  // Sides: cliffs, banks, building fronts, ledges, the waterfall. Wound to face the lower side.
  const sides = surfaces()
  const wall = (s: ReturnType<typeof surfaces>, mat: THREE.Material, a: P, b: P, lo: P, hi: P, n?: P) => {
    if (n && (b[0] - a[0]) * n[1] - (b[1] - a[1]) * n[0] < 0) [a, b, lo, hi] = [b, a, [lo[1], lo[0]], [hi[1], hi[0]]] // face n
    const u = Math.abs(b[0] - a[0]) > Math.abs(b[1] - a[1]) ? 0 : 1 // metres along whichever axis the face runs
    s.quad(mat, [[a[0], lo[0], a[1]], [b[0], lo[1], b[1]], [b[0], hi[1], b[1]], [a[0], hi[0], a[1]]], [[a[u], lo[0]], [b[u], lo[1]], [b[u], hi[1]], [a[u], hi[0]]])
  }
  for (const f of faces) {
    const mat = theme.side(f.top)
    if (mat) wall(sides, mat, f.a, f.b, f.lo, f.hi, f.n)
  }
  group.add(...tops.meshes(), ...roofs.meshes(), ...sides.meshes())
  // Collision: an invisible fence along the floor's outline (whatever the theme draws there), and the face of every ledge.
  // Octree triangles are one-sided (from behind, one pushes you through), so the fence faces the floor, a ledge its foot.
  // ponytail: ledges only stop you from below; walking off one drops you, there's no climbing.
  const fence = surfaces()
  const solid = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })
  for (const e of edges) wall(fence, solid, e.a, e.b, [e.ya - 0.5, e.yb - 0.5], [e.ya + WALL_H + 0.5, e.yb + WALL_H + 0.5], e.n)
  for (const d of drops) wall(fence, solid, d.a, d.b, d.lo, [d.hi[0] - 0.05, d.hi[1] - 0.05], d.n)
  for (const f of fence.meshes()) (f.visible = false), colliders.add(f)

  // Room lights (main.ts kills them in a blackout and turns them red in a meltdown), and the moon: the one light with shadows.
  const lights = mainRects(m).map(a => {
    const light = new THREE.PointLight(a.color, theme.light, Math.max(a.w, a.d), 1) // range-capped: no shadows, so keep light from leaking through walls; decay 1 reaches the walls of a big room
    light.position.set(a.x + a.w / 2, a.y + (a.kind === 'cave' ? 2.4 : 2.8), a.z + a.d / 2)
    light.userData = { color: a.color, intensity: theme.light, room: a.name, lock: a.zone === 'lock' }
    if (!theme.shade) group.add(light) // else the theme draws it itself
    return light
  })
  // and the theme's own lamps that go out with them: any light it gave a color and intensity to go back to
  group.traverse(o => o instanceof THREE.PointLight && o.userData.intensity !== undefined && !lights.includes(o) && lights.push(o))
  const moon = new THREE.DirectionalLight(theme.moon.color, theme.moon.intensity)
  moon.target.position.set(W / 2, 0, D / 2)
  const r = Math.hypot(W, D) / 2 + 2 // the whole map, whichever way the light comes from
  const big = r > 90 // (the town) its light further off, its shadow map sharper, to take it all in
  const off = big ? r + 25 : 80
  moon.position.set(...theme.moon.dir).multiplyScalar(off).add(moon.target.position)
  moon.castShadow = true
  const s = moon.shadow
  s.mapSize.setScalar(big ? 3072 : 2048) // drawn once per map, so the sharper map costs nothing per frame
  Object.assign(s.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: big ? off + r + 25 : 200 })
  s.camera.updateProjectionMatrix()
  s.camera.layers.enableAll() // and everything on other layers (set aside past the haze, as the jungle's far trees): a redraw keeps their shadows
  s.bias = -0.0005
  s.normalBias = 0.03
  s.radius = 2.5 // soft edges: the same five taps, spread wider
  group.add(moon, moon.target)

  // A console: a cabinet on a recessed plinth, a deck with a lip round the screen, grips at the ends and vent slats
  // front and back, all in the map's metal (one mesh, which is also what you bump into).
  const part = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z)
  const consoleGeo = mergeGeometries([
    part(1, 0.1, 0.5, 0, 0, 0), // plinth
    part(1.2, 0.8, 0.7, 0, 0.1, 0), // cabinet
    part(1.28, 0.07, 0.78, 0, 0.9, 0), // deck
    ...[-1, 1].flatMap(s => [part(1.1, 0.05, 0.05, 0, 0.97, s * 0.3), part(0.05, 0.05, 0.55, s * 0.575, 0.97, 0)]), // lip round the screen
    ...[-1, 1].map(s => part(0.04, 0.05, 0.4, s * 0.63, 0.62, 0)), // grips
    ...[-1, 1].flatMap(s => [0.3, 0.38, 0.46, 0.54].map(y => part(0.7, 0.025, 0.02, 0, y, s * 0.355))), // vents
  ])
  // A chevron floating over a console you should use; past the fog, so you can spot it down a hall.
  const chevron = canvasTexture(64, 64, g => {
    g.fillStyle = '#fff'
    g.beginPath()
    g.moveTo(8, 14)
    g.lineTo(32, 50)
    g.lineTo(56, 14)
    g.lineTo(32, 26)
    g.fill()
  })
  // Its screen, and a light strip round the foot of the cabinet in the same colour (both lit up for your own tasks): a
  // readout of a grid, a trace and level bars, brightest at the frame. The strip takes the frame's colour.
  const screenTex = canvasTexture(256, 128, g => {
    g.fillStyle = '#8c8c8c'
    g.fillRect(0, 0, 256, 128)
    g.fillStyle = '#ffffff40'
    for (let x = 24; x < 160; x += 16) g.fillRect(x, 16, 1, 96)
    for (let y = 24; y < 112; y += 16) g.fillRect(16, y, 148, 1)
    g.strokeStyle = '#fff'
    g.lineWidth = 3
    g.beginPath()
    for (let x = 16; x <= 164; x += 4) g.lineTo(x, 64 - Math.sin(x / 9) * 22 * Math.sin(x / 41))
    g.stroke()
    g.fillStyle = '#fff'
    for (let i = 0; i < 4; i++) g.fillRect(180 + i * 16, 108 - [60, 36, 76, 48][i], 10, [60, 36, 76, 48][i])
    g.lineWidth = 8
    g.strokeRect(4, 4, 248, 120)
  })
  const strip = (w: number, d: number, x: number, z: number) => {
    const b = new THREE.BoxGeometry(w, 0.025, d).translate(x, 0.13, z)
    b.attributes.uv.array.fill(0.012) // in the frame
    return b
  }
  const screenGeo = mergeGeometries([
    new THREE.BoxGeometry(1.05, 0.03, 0.55).translate(0, -0.035, 0), // the screen sits on the deck (it's placed 1.02 up)
    ...[-1, 1].flatMap(s => [strip(1.21, 0.01, 0, s * 0.352), strip(0.01, 0.71, s * 0.602, 0)].map(b => b.translate(0, -1.02, 0))),
  ])
  const addConsole = (x: number, z: number, color: number, data: object) => {
    const y = h(x, z) ?? 0
    const screen = new THREE.Mesh(screenGeo, new THREE.MeshBasicMaterial({ color, map: screenTex }))
    screen.position.set(x, y + 1.02, z)
    const body = new THREE.Mesh(consoleGeo, theme.metal)
    body.position.set(x, y, z)
    const marker = new THREE.Sprite(new THREE.SpriteMaterial({ map: chevron, color: 'fix' in data ? 0xff3355 : 0xffc43d, fog: false, depthWrite: false }))
    marker.position.set(x, y + 2.1, z)
    marker.scale.setScalar(0.5)
    marker.visible = false
    body.userData = { ...data, screen, color, marker, y }
    colliders.add(body)
    group.add(screen, marker)
    return body
  }
  // Over a body that's lain there a while (net.ts), seen through walls. One material for them all, made here so it's
  // compiled with the map (the consoles' chevrons share its program) and disposed with it.
  const bodyMark = new THREE.Sprite(new THREE.SpriteMaterial({ map: chevron, color: 0xff3355, fog: false, depthWrite: false, depthTest: false }))
  bodyMark.visible = false
  group.add(bodyMark)
  // Where an idle saboteur stood when everyone was shown (main.ts): one each, at most three saboteurs.
  const pingMat = new THREE.SpriteMaterial({ map: chevron, color: 0xb04dff, fog: false, depthWrite: false, depthTest: false })
  const pings = [0, 1, 2].map(() => Object.assign(new THREE.Sprite(pingMat), { visible: false, renderOrder: 1 }))
  for (const p of pings) p.scale.setScalar(1.1), group.add(p)
  // Task consoles; main.ts brightens the screens of your own unfinished tasks.
  // The jungle and the town have props for their tasks (a pump, a sluice, a fire pit...), not consoles.
  const themed = id === 'jungle' || id === 'town'
  const propMat = themed ? new THREE.MeshStandardMaterial({ color: 0x6b4c2e, roughness: 0.85, metalness: 0.1 }) : theme.metal
  const stoneMat = themed ? new THREE.MeshStandardMaterial({ color: id === 'town' ? 0xa89e88 : 0x646058, roughness: 0.92, metalness: 0.05 }) : theme.metal // the town's limestone
  const metalMat = themed ? new THREE.MeshStandardMaterial({ color: 0x4d5650, roughness: 0.55, metalness: 0.55 }) : theme.metal
  const flat = (g: THREE.BufferGeometry) => (g.index ? g.toNonIndexed() : g)
  const cyl = (rt: number, rb: number, h: number, x: number, y: number, z: number, seg = 10) =>
    flat(new THREE.CylinderGeometry(rt, rb, h, seg).translate(x, y + h / 2, z))
  const bx = (w: number, h: number, d: number, x: number, y: number, z: number) => flat(part(w, h, d, x, y, z))
  const props = themed ? (() => {
    const cache = new Map<string, { body: THREE.BufferGeometry; accent: THREE.BufferGeometry; mat: THREE.Material }>()
    const make = (key: string, body: THREE.BufferGeometry[], accent: THREE.BufferGeometry[], mat: THREE.Material) =>
      cache.set(key, { body: mergeGeometries(body)!, accent: mergeGeometries(accent)!, mat }).get(key)!
    return (game: string) => {
      const k = game === 'stoke' || game === 'pump' || game === 'fuel' || game === 'sluice' || game === 'chisel' || game === 'aim' || game === 'glyphs' || game === 'riddle' ? game : 'crate'
      const hit = cache.get(k)
      if (hit) return hit
      if (k === 'stoke') return make(k, [
        cyl(0.55, 0.62, 0.24, 0, 0, 0, 12),
        cyl(0.06, 0.06, 0.7, -0.35, 0.2, 0, 6),
        cyl(0.06, 0.06, 0.7, 0.35, 0.2, 0, 6),
        bx(0.8, 0.06, 0.06, 0, 0.86, 0),
        cyl(0.22, 0.16, 0.22, 0, 0.55, 0, 10),
      ], [cyl(0.32, 0.38, 0.06, 0, 0.24, 0, 10)], stoneMat)
      if (k === 'pump') return make(k, [
        cyl(0.34, 0.34, 0.92, -0.18, 0, 0, 12),
        bx(0.36, 0.48, 0.24, 0.28, 0, 0.05),
        cyl(0.04, 0.04, 0.42, -0.18, 0.92, 0, 8),
        bx(0.3, 0.05, 0.06, -0.05, 1.24, 0),
      ], [bx(0.2, 0.06, 0.18, 0.28, 0.48, 0.05)], metalMat)
      if (k === 'fuel') return make(k, [
        bx(0.9, 0.88, 0.55, 0, 0, 0),
        cyl(0.14, 0.16, 0.12, -0.1, 0.88, 0.06, 12),
        bx(0.24, 0.08, 0.14, 0.25, 0.88, 0),
      ], [cyl(0.1, 0.1, 0.04, -0.1, 0.98, 0.06, 12)], metalMat)
      if (k === 'sluice') return make(k, [
        bx(0.14, 1.1, 0.3, -0.42, 0, 0),
        bx(0.14, 1.1, 0.3, 0.42, 0, 0),
        bx(0.98, 0.12, 0.26, 0, 1.04, 0),
        bx(0.7, 0.65, 0.12, 0, 0.1, 0),
      ], [bx(0.54, 0.1, 0.16, 0, 0.78, 0)], propMat)
      if (k === 'chisel') return make(k, [
        cyl(0.45, 0.65, 0.88, 0, 0, 0, 7),
        cyl(0.28, 0.42, 0.55, 0.32, 0, 0.15, 6),
      ], [
        flat(new THREE.ConeGeometry(0.1, 0.38, 5).rotateZ(-0.4).translate(-0.15, 0.95, 0.08)),
        flat(new THREE.ConeGeometry(0.09, 0.34, 5).rotateZ(0.35).translate(0.14, 0.92, -0.05)),
        flat(new THREE.ConeGeometry(0.08, 0.3, 5).rotateX(0.4).translate(0.02, 0.9, 0.18)),
      ], stoneMat)
      if (k === 'aim') return make(k, [
        cyl(0.06, 0.08, 1.05, 0, 0, 0, 8),
        bx(0.55, 0.06, 0.55, 0, 0.02, 0),
        flat(new THREE.CylinderGeometry(0.07, 0.09, 0.68, 10).rotateX(Math.PI / 2 - 0.25).translate(0, 1.12, 0)),
      ], [cyl(0.08, 0.08, 0.08, 0, 1.16, 0.28, 10)], metalMat)
      if (k === 'glyphs') return make(k, [
        bx(0.85, 0.2, 0.55, 0, 0, 0),
        bx(0.65, 0.98, 0.32, 0, 0.2, 0),
      ], [bx(0.52, 0.44, 0.34, 0, 0.62, 0)], stoneMat)
      if (k === 'riddle') return make(k, [
        bx(0.95, 0.72, 0.65, 0, 0, 0),
        bx(1.02, 0.08, 0.72, 0, 0.72, 0),
      ], [bx(0.46, 0.06, 0.34, 0, 0.8, 0)], propMat)
      return make(k, [
        bx(1.05, 0.76, 0.68, 0, 0, 0),
        bx(1.12, 0.08, 0.74, 0, 0.76, 0),
        bx(0.75, 0.2, 0.38, 0, 0.84, -0.08),
      ], [bx(0.62, 0.08, 0.26, 0, 0.85, 0.16)], propMat)
    }
  })() : undefined
  const cyberProps = id === 'cyberpunk' ? (() => {
    const cache = new Map<string, { body: THREE.BufferGeometry; accent: THREE.BufferGeometry; mat: THREE.Material }>()
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x222632, roughness: 0.45, metalness: 0.65 })
    const make = (key: string, body: THREE.BufferGeometry[], accent: THREE.BufferGeometry[]) =>
      cache.set(key, { body: mergeGeometries(body)!, accent: mergeGeometries(accent)!, mat: darkMat }).get(key)!
    return (game: string) => {
      const k = game === 'breach' || game === 'pump' || game === 'fuel' || game === 'sluice' || game === 'tune' || game === 'aim' || game === 'wires' || game === 'switches' || game === 'key' ? game : 'deck'
      const hit = cache.get(k)
      if (hit) return hit
      if (k === 'breach') return make(k, [
        bx(0.85, 0.85, 0.65, 0, 0, 0),
        bx(0.78, 0.62, 0.45, 0, 0.85, -0.06),
        bx(0.88, 0.08, 0.35, 0, 0.78, 0.22),
      ], [bx(0.64, 0.44, 0.04, 0, 1.14, 0.16)])
      if (k === 'pump') return make(k, [
        cyl(0.32, 0.32, 0.9, -0.18, 0, 0, 12),
        bx(0.34, 0.46, 0.24, 0.26, 0, 0.04),
        cyl(0.04, 0.04, 0.4, -0.18, 0.9, 0, 8),
        bx(0.28, 0.05, 0.06, -0.05, 1.2, 0),
      ], [bx(0.2, 0.06, 0.16, 0.26, 0.46, 0.04)])
      if (k === 'fuel') return make(k, [
        bx(0.95, 0.92, 0.56, 0, 0, 0),
        cyl(0.14, 0.16, 0.12, -0.1, 0.92, 0.06, 12),
        bx(0.24, 0.08, 0.14, 0.24, 0.92, 0),
      ], [cyl(0.1, 0.1, 0.04, -0.1, 1.02, 0.06, 12)])
      if (k === 'sluice') return make(k, [
        bx(0.16, 1.12, 0.32, -0.44, 0, 0),
        bx(0.16, 1.12, 0.32, 0.44, 0, 0),
        bx(1.04, 0.12, 0.28, 0, 1.06, 0),
        bx(0.72, 0.68, 0.14, 0, 0.1, 0),
      ], [bx(0.56, 0.1, 0.18, 0, 0.8, 0)])
      if (k === 'tune') return make(k, [
        bx(0.9, 0.82, 0.55, 0, 0, 0),
        bx(0.1, 0.5, 0.1, -0.35, 0.82, 0),
        bx(0.1, 0.5, 0.1, 0.35, 0.82, 0),
        bx(0.8, 0.1, 0.16, 0, 1.28, 0),
      ], [bx(0.58, 0.06, 0.24, 0, 0.84, 0.1)])
      if (k === 'aim') return make(k, [
        cyl(0.12, 0.18, 0.9, 0, 0, 0, 10),
        bx(0.55, 0.06, 0.55, 0, 0.02, 0),
        flat(new THREE.CylinderGeometry(0.42, 0.08, 0.25, 14).rotateX(Math.PI / 2 - 0.4).translate(0, 1.12, 0)),
      ], [cyl(0.08, 0.08, 0.06, 0, 1.14, 0.18, 10)])
      if (k === 'wires' || k === 'switches' || k === 'key') return make(k, [
        bx(0.82, 1.18, 0.46, 0, 0, 0),
        bx(0.9, 0.08, 0.52, 0, 1.18, 0),
      ], [bx(0.6, 0.38, 0.04, 0, 0.86, 0.23)])
      return make(k, [
        bx(1.05, 0.8, 0.65, 0, 0, 0),
        bx(1.12, 0.07, 0.72, 0, 0.8, 0),
        bx(0.7, 0.22, 0.34, 0, 0.87, -0.1),
      ], [bx(0.62, 0.06, 0.24, 0, 0.88, 0.16)])
    }
  })() : undefined
  const moonProps = id === 'moon' ? (() => {
    const cache = new Map<string, { body: THREE.BufferGeometry; accent: THREE.BufferGeometry; mat: THREE.Material }>()
    const hullMat = new THREE.MeshStandardMaterial({ color: 0xd0d6e0, roughness: 0.45, metalness: 0.35 })
    const make = (key: string, body: THREE.BufferGeometry[], accent: THREE.BufferGeometry[]) =>
      cache.set(key, { body: mergeGeometries(body)!, accent: mergeGeometries(accent)!, mat: hullMat }).get(key)!
    return (game: string) => {
      const k = game === 'drill' || game === 'fuel' || game === 'pump' || game === 'sluice' || game === 'chisel' || game === 'aim' || game === 'tune' || game === 'breach' || game === 'switches' || game === 'wires' || game === 'key' ? game : 'console'
      const hit = cache.get(k)
      if (hit) return hit
      if (k === 'drill') return make(k, [
        bx(0.85, 0.14, 0.65, 0, 0, 0),
        bx(0.1, 1.15, 0.1, -0.32, 0.14, -0.22),
        bx(0.1, 1.15, 0.1, 0.32, 0.14, -0.22),
        bx(0.74, 0.12, 0.24, 0, 1.2, -0.14),
        cyl(0.14, 0.14, 0.4, 0, 0.72, 0.04, 10),
        flat(new THREE.ConeGeometry(0.08, 0.45, 8).rotateX(Math.PI).translate(0, 0.45, 0.04)),
      ], [bx(0.45, 0.14, 0.32, 0, 0.14, 0.04)])
      if (k === 'fuel') return make(k, [
        bx(0.95, 0.92, 0.56, 0, 0, 0),
        cyl(0.14, 0.16, 0.12, -0.1, 0.92, 0.06, 12),
        bx(0.24, 0.08, 0.14, 0.24, 0.92, 0),
      ], [cyl(0.1, 0.1, 0.04, -0.1, 1.02, 0.06, 12)])
      if (k === 'pump') return make(k, [
        cyl(0.32, 0.32, 0.9, -0.18, 0, 0, 12),
        bx(0.34, 0.46, 0.24, 0.26, 0, 0.04),
        cyl(0.04, 0.04, 0.4, -0.18, 0.9, 0, 8),
        bx(0.28, 0.05, 0.06, -0.05, 1.2, 0),
      ], [bx(0.2, 0.06, 0.16, 0.26, 0.46, 0.04)])
      if (k === 'sluice') return make(k, [
        bx(0.14, 1.1, 0.28, -0.42, 0, 0),
        bx(0.14, 1.1, 0.28, 0.42, 0, 0),
        bx(0.98, 0.12, 0.26, 0, 1.04, 0),
        bx(0.7, 0.65, 0.12, 0, 0.1, 0),
      ], [bx(0.54, 0.1, 0.16, 0, 0.78, 0)])
      if (k === 'chisel') return make(k, [
        bx(0.95, 0.78, 0.62, 0, 0, 0),
        cyl(0.22, 0.28, 0.2, 0, 0.78, 0, 8),
      ], [bx(0.52, 0.08, 0.28, 0, 0.86, 0.12)])
      if (k === 'aim') return make(k, [
        cyl(0.12, 0.18, 0.92, 0, 0, 0, 10),
        bx(0.55, 0.06, 0.55, 0, 0.02, 0),
        flat(new THREE.CylinderGeometry(0.42, 0.08, 0.25, 14).rotateX(Math.PI / 2 - 0.4).translate(0, 1.14, 0)),
      ], [cyl(0.08, 0.08, 0.06, 0, 1.16, 0.18, 10)])
      if (k === 'tune') return make(k, [
        bx(0.9, 0.82, 0.55, 0, 0, 0),
        bx(0.1, 0.5, 0.1, -0.35, 0.82, 0),
        bx(0.1, 0.5, 0.1, 0.35, 0.82, 0),
        bx(0.8, 0.1, 0.16, 0, 1.28, 0),
      ], [bx(0.58, 0.06, 0.24, 0, 0.84, 0.1)])
      if (k === 'breach') return make(k, [
        bx(0.9, 0.88, 0.62, 0, 0, 0),
        bx(0.8, 0.54, 0.38, 0, 0.88, -0.08),
      ], [bx(0.64, 0.38, 0.04, 0, 1.12, 0.12)])
      if (k === 'switches' || k === 'wires' || k === 'key') return make(k, [
        bx(0.82, 1.15, 0.46, 0, 0, 0),
        bx(0.9, 0.08, 0.52, 0, 1.15, 0),
      ], [bx(0.6, 0.38, 0.04, 0, 0.84, 0.23)])
      return make(k, [
        bx(1.05, 0.8, 0.65, 0, 0, 0),
        bx(1.12, 0.07, 0.72, 0, 0.8, 0),
        bx(0.7, 0.22, 0.34, 0, 0.87, -0.1),
      ], [bx(0.62, 0.06, 0.24, 0, 0.88, 0.16)])
    }
  })() : undefined
  const consoles = m.stations.map(({ x, z, game }, station) => {
    const custom = props ?? cyberProps ?? moonProps
    if (!custom) return addConsole(x, z, at(x | 0, z | 0)!.color, { station })
    const y = h(x, z) ?? 0
    const p = custom(game)
    const color = at(x | 0, z | 0)!.color
    const screen = new THREE.Mesh(p.accent, new THREE.MeshBasicMaterial({ color }))
    screen.position.set(x, y, z)
    const body = new THREE.Mesh(p.body, p.mat)
    body.position.set(x, y, z)
    const marker = new THREE.Sprite(new THREE.SpriteMaterial({ map: chevron, color: 0xffc43d, fog: false, depthWrite: false }))
    marker.position.set(x, y + 2.0, z)
    marker.scale.setScalar(0.5)
    marker.visible = false
    body.userData = { station, screen, color, marker, y }
    colliders.add(body)
    group.add(screen, marker)
    return body
  })
  // Sabotage fix panels; main.ts lights a panel up red while its system is down.
  const fixes = m.fixes.map(({ x, z }, fix) => addConsole(x, z, 0xff3355, { fix }))
  // The security camera monitor and the admin map table.
  for (const { x, z, kind } of m.screens) addConsole(x, z, kind === 'cams' ? 0x4da6ff : 0x3ddc84, { watch: kind }).userData.screen.material.color.multiplyScalar(1.5)

  // Vent covers, flush with the floor: everyone walks over them, saboteurs climb in.
  const ventGeo = new THREE.BoxGeometry(1, 0.04, 1)
  for (const v of m.vents) {
    const cover = new THREE.Mesh(ventGeo, theme.hatch)
    cover.position.set(v.x, (h(v.x, v.z) ?? 0) + 0.02, v.z)
    group.add(cover)
  }

  // Doors: the hall cells touching each room. main.ts shows (and collides with) a room's doors while locked.
  const doors = new Map<string, THREE.Mesh>()
  for (const a of mainRects(m)) {
    const slabs: THREE.BufferGeometry[] = []
    for (let z = 0; z < D; z++)
      for (let x = 0; x < W; x++)
        if (at(x, z)?.name === 'Hall' && SIDES.some(([dx, dz]) => at(x + dx, z + dz)?.name === a.name && Math.abs(h(x + dx + 0.5, z + dz + 0.5)! - h(x + 0.5, z + 0.5)!) <= STEP))
          slabs.push(new THREE.BoxGeometry(1, WALL_H, 1).translate(x + 0.5, h(x + 0.5, z + 0.5)! + WALL_H / 2, z + 0.5))
    if (!slabs.length) continue
    const door = new THREE.Mesh(mergeGeometries(slabs), new THREE.MeshBasicMaterial({ color: glow(a.color, 1.2), transparent: true, opacity: 0.3 }))
    door.visible = false
    doors.set(a.name, door)
    group.add(door)
  }

  // Airlocks' outer doors: the vacuum cells just outside an airlock. main.ts makes them solid for anyone not in a suit.
  const seals: P[] = []
  for (let z = 0; z < D; z++)
    for (let x = 0; x < W; x++)
      if (at(x, z)?.zone === 'vacuum' && SIDES.some(([dx, dz]) => at(x + dx, z + dz)?.zone === 'lock' && Math.abs(h(x + dx + 0.5, z + dz + 0.5)! - h(x + 0.5, z + 0.5)!) <= STEP))
        seals.push([x + 0.5, z + 0.5])
  const seal = seals.length ? new THREE.Mesh(mergeGeometries(seals.map(([x, z]) => new THREE.BoxGeometry(1, WALL_H + 1, 1).translate(x, h(x, z)! + WALL_H / 2, z)))) : undefined

  // Meeting table with the emergency button; everyone spawns and is seated in a ring around it.
  const { x, z } = m.spawn
  const y = h(x, z) ?? 0
  const table = theme.table?.(x, y, z) ?? (() => {
    const button = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.15, 24).translate(x, y + 0.87, z), new THREE.MeshBasicMaterial({ color: glow(0xff1030, 1.2) }))
    button.userData.button = true
    return [new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 0.8, 32).translate(x, y + 0.4, z), theme.metal), button]
  })()
  colliders.add(...table)

  // Degenerate (0,0,0) or NaN normals from pinched heightfield and cave quads: point them up, so lighting never turns
  // them into NaN (black, and bloom spreads it). The shaders guard against zero normals too (main.ts); this is the source.
  group.traverse(o => {
    const n = o instanceof THREE.Mesh ? o.geometry?.attributes?.normal : undefined
    if (!n) return
    for (let i = 0; i < n.count; i++) {
      const x = n.getX(i), y = n.getY(i), z = n.getZ(i)
      if (!Number.isFinite(x + y + z) || x * x + y * y + z * z < 1e-6) n.setXYZ(i, 0, 1, 0)
    }
    n.needsUpdate = true
  })
  // Lit surfaces cast and catch the moon's shadows; glowing ones (neon, screens, doors) don't, nor what's too small to,
  // nor what moves (noShadow, on it or on a group it's in): the shadows are drawn once, and would stay behind.
  const cast = (o: THREE.Object3D, off: boolean) => {
    off ||= !!o.userData.noShadow
    if (o instanceof THREE.Mesh && !(o.material instanceof THREE.MeshBasicMaterial)) (o.receiveShadow = true), (o.castShadow = !off)
    for (const c of o.children) cast(c, off)
  }
  cast(group, false)
  theme.shade?.(group, lights)

  return { group, colliders, bodyMark: bodyMark.material, pings, consoles, fixes, doors, lights, seal, seals, sky: theme.sky, mist: theme.mist ?? 0, clear: theme.clear ?? 0, backdrop: theme.backdrop, update: theme.update ?? (() => {}), wreck: theme.wreck, balloon: theme.balloon, cine: theme.cine, racks: theme.racks ?? [], post: theme.post, detail: theme.detail ?? (() => {}) }
}

// Free the GPU side of a world we're leaving.
export function dispose(o: THREE.Object3D) {
  o.traverse(c => {
    if (c instanceof THREE.DirectionalLight) c.dispose() // its shadow map
    if (c instanceof THREE.Sprite) c.material.map?.dispose(), c.material.dispose() // (every sprite shares three's one quad)
    if (!(c instanceof THREE.Mesh || c instanceof THREE.Points || c instanceof THREE.LineSegments)) return
    c.geometry.dispose()
    for (const mat of [c.material, c.customDepthMaterial ?? []].flat() as THREE.Material[]) {
      for (const v of [...Object.values(mat), ...(mat.userData.dispose ?? [])]) if (v instanceof THREE.Texture) v.dispose() // and textures only a shader reads (uniforms)
      mat.dispose()
    }
  })
}
