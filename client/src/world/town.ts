import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { height, mainRects, type Area } from '../../../shared/maps'
import { nature } from '../sound'
import { balloon } from './balloon'
import { meadow } from './grass'
import { CAVE_H, canvasTexture, glow, hash, instances, seeded, skybox, slats, tiled, type Kit, type Theme } from './kit'
import { dabCrown, dabMaterial, paintLights } from './painted'
import { Builder, LOOK, fence, house, lookMaterial, pieceMaterial, townUniforms } from './pieces'
import { vale } from './vale'

type P = [number, number]
type XYZ = [number, number, number]
type List = Parameters<typeof instances>[2]
type Col = THREE.ColorRepresentation
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
const FOG = '#76a2c6' // the morning's air over the valley, the sky's own colour at the horizon: what's past your sight melts into it
const SUN = new THREE.Vector3(-0.5, 0.42, 0.76).normalize() // low in the south-west, over the mere: the cliffs face it
const SUNLIGHT = new THREE.Color(0xffefd8).multiplyScalar(3)
const LOW_AIR = new THREE.Color(0.86, 0.94, 0.86) // the haze low down, against the meadows and woods: a little greener (painted.ts)
const IRON = '#2a2c2c'
const FLOWERS = ['#e8506a', '#f2c84a', '#f4f0f0', '#c86ad8', '#f08a3a', '#5a8ae8']
const smooth = THREE.MathUtils.smoothstep
// value noise, 0 to 1, about a unit across
const vnoise = (x: number, z: number) => {
  const i = Math.floor(x), j = Math.floor(z)
  let u = x - i, v = z - j
  u = u * u * (3 - 2 * u)
  v = v * v * (3 - 2 * v)
  const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1)
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
}
// The village: hedges and cobbles round the green and the market. Past it the lanes are field tracks between stretches
// of dry-stone wall and hedgerow.
const village = (x: number, z: number) => Math.hypot(x - 52, z - 42) < 23 || Math.hypot(x - 51, z - 62) < 16
// What stands along a room's edge
const DRESS: Record<string, string> = { Windmill: 'rails', Orchard: 'rails', Allotments: 'picket', Chapel: 'chapel', Cemetery: 'cemetery', Watermill: 'drystone', Lakeside: 'reeds', Island: 'reeds', Castle: 'castle', Grotto: 'none' }
// The rooms under a roof of their own: their walls outside (the ground floor; over it, boards, plaster or more stone), the
// roof's tiles
const HALLS: Record<string, { low: string; up: number; upper: string; beams?: string; tiles: string; ridge: string }> = {
  Inn: { low: '#a49a86', up: LOOK.plaster, upper: '#e8decb', beams: '#4a3322', tiles: '#8a4a30', ridge: '#6e3a26' },
  School: { low: '#b4a88e', up: LOOK.brick, upper: '#9a5a44', tiles: '#5a6068', ridge: '#484e56' },
  Smithy: { low: '#8e877a', up: LOOK.boards, upper: '#5e4c3a', beams: '#3a2c20', tiles: '#6a4a38', ridge: '#523828' },
}
const boarded = (a: Area) => a.kind === 'bridge' && !(a.path ?? [[0, 0, a.y]]).some(p => p[2] > 1) // a jetty or a boardwalk, not the tower
// A frame turned by yaw about (x, z): local (u, y, v) to the world, its front toward -v (as house() turns its own)
const frame = (x: number, z: number, yaw: number) => {
  const c = Math.cos(yaw), s = Math.sin(yaw)
  return (u: number, y: number, v: number): XYZ => [x + u * c + v * s, y, z - u * s + v * c]
}

// The corners of a footprint w × d at (x, z), turned by yaw (as a box turned by rotateY)
const corners = (x: number, z: number, w: number, d: number, yaw: number) => {
  const c = Math.cos(yaw), s = Math.sin(yaw)
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]): P => [x + (u * w * c + v * d * s) / 2, z + (-u * w * s + v * d * c) / 2])
}
// How far apart two footprints (convex, their corners in order) stand: 0 if they overlap
const apart = (a: P[], b: P[]) => {
  const edges = (q: P[]) => q.map((p, i): [P, P] => [p, q[(i + 1) % q.length]])
  // they overlap unless, seen across some edge of either, the two don't
  const across = ([p, r]: [P, P]) => (t: P) => (r[1] - p[1]) * t[0] - (r[0] - p[0]) * t[1]
  const split = (e: [P, P]) => {
    const f = across(e), fa = a.map(f), fb = b.map(f)
    return Math.max(...fa) < Math.min(...fb) || Math.max(...fb) < Math.min(...fa)
  }
  if (![...edges(a), ...edges(b)].some(split)) return 0
  const toEdge = ([x, z]: P, [p, r]: [P, P]) => {
    const dx = r[0] - p[0], dz = r[1] - p[1], t = Math.max(0, Math.min(1, ((x - p[0]) * dx + (z - p[1]) * dz) / (dx * dx + dz * dz)))
    return Math.hypot(p[0] + t * dx - x, p[1] + t * dz - z)
  }
  return Math.min(...a.flatMap(p => edges(b).map(e => toEdge(p, e))), ...b.flatMap(p => edges(a).map(e => toEdge(p, e))))
}

// Hollowmere: a village in a green hollow on a summer morning, after spacify's old town under its dome (its houses
// and their painted look: pieces.ts; its meadow rolling into wooded hills; its sky). Limestone cliffs wall it in to the
// north and east, a beck pouring off them into the millpond; meadows and woods roll away up the hills to the west; the
// mere lies along the south. Half-timbered houses round the green and the market, cobbles, flower boxes, bunting; past
// them field tracks between dry-stone walls and hedgerows, wildflowers in the grass. Each place its own: the market
// cross and the fountain, the windmill, the watermill under the falls, the quarry cut into the cliffs, the abbey ruin
// and its churchyard, the inn, the orchard and its hives, the allotments, the lakeside and its jetty, and the old beacon
// tower over the mere, from whose top the whole valley shows. The rest is vale.ts: the stone circle, the school, the
// smithy, and the next vale's farm, station, castle, grotto, woods and island.
// The meadows are floor (the map's field). Where its houses, walls and trees stand is the map's too (shared/maps.ts
// stands, plants): the same for the server and its bots. They're only drawn here.
export function town({ m, W, D, M: margin, at, cell, h, stands, plants, edges, group, colliders, spots, rng }: Kit): Theme {
  const vr = seeded(4242) // for what's only looked at: the same village on every screen
  const R = (a: number, b: number) => a + vr() * (b - a)
  const pick = <T,>(a: readonly T[]) => a[Math.floor(vr() * a.length)]
  const room = (name: string) => mainRects(m).find(a => a.name === name)!
  const mid = (a: Area): P => [a.x + a.w / 2, a.z + a.d / 2]

  // The sky (kit.ts skybox; TOWN_SKY below): a morning's, with the land far off round its horizon
  const backdrop = skybox(1024, TOWN_SKY, { sun: { value: SUN }, airLow: { value: LOW_AIR }, haze: { value: new THREE.Color(FOG) } })
  const u = townUniforms
  u.tSun.value.copy(SUN)
  u.tSunCol.value.set(0xffefd8)
  u.tSky.value.setRGB(0.42, 0.56, 0.74)
  u.tHaze.value.set(FOG)
  u.tDay.value = 1
  u.tMoss.value.setRGB(0.07, 0.13, 0.035)
  u.tMoss2.value.setRGB(0.2, 0.31, 0.07)

  // ---- Materials. Every piece of the village is one material (pieces.ts); floors and cliffs share another program,
  // each its look.
  const pieces = pieceMaterial()
  const B = new Builder() // everything that stands still
  const cobbles = lookMaterial(LOOK.cobbles, '#9a9284')
  const track = lookMaterial(LOOK.earth, '#a08a6a') // the field tracks
  const paving = lookMaterial(LOOK.paving, '#aca492')
  const turf = lookMaterial(LOOK.turf, '#ffffff')
  const FLOORS: Record<string, THREE.Material> = {
    Square: lookMaterial(LOOK.cobbles, '#a49a88'),
    Market: lookMaterial(LOOK.cobbles, '#9e927e'),
    Watermill: paving,
    Windmill: lookMaterial(LOOK.earth, '#9a8264'),
    Quarry: lookMaterial(LOOK.earth, '#beb39c'), // limestone dust
    Chapel: lookMaterial(LOOK.paving, '#a29a88'),
    Inn: lookMaterial(LOOK.boards, '#7a5a3c'),
    Allotments: lookMaterial(LOOK.earth, '#6e5238'),
    Cemetery: turf,
    Orchard: turf,
    Lakeside: turf,
    Stones: turf,
    School: lookMaterial(LOOK.boards, '#8a6a4a'),
    Smithy: lookMaterial(LOOK.paving, '#6e675c'),
    Grotto: lookMaterial(LOOK.earth, '#7e8684'),
    Farm: lookMaterial(LOOK.earth, '#8e7656'),
    Castle: lookMaterial(LOOK.paving, '#9c968a'),
    Station: lookMaterial(LOOK.paving, '#a8a294'),
    Woods: lookMaterial(LOOK.earth, '#6a5a42'),
    Island: turf,
  }
  const deck = lookMaterial(LOOK.boards, '#7a6448') // the jetty, the boardwalks
  const cliff = lookMaterial(LOOK.rock, '#b4ac98')
  const cut = lookMaterial(LOOK.rock, '#d2cab4') // the quarry's faces, freshly cut
  const bank = lookMaterial(LOOK.rock, '#8a8474')
  const limewash = lookMaterial(LOOK.stone, '#d8d0c0') // the inn's and the school's walls inside
  const sooty = lookMaterial(LOOK.stone, '#7e7468') // the smithy's
  const damp = lookMaterial(LOOK.rock, '#7c8684') // the grotto's
  const FRONTS = Object.fromEntries(Object.entries(HALLS).map(([name, S]) => [name, lookMaterial(S.up, S.upper)])) // over the halls' doors, outside
  const ceiling = lookMaterial(LOOK.boards, '#8a6a4a')
  // Water: clear and green-blue, the sky in it at a glance (the backdrop is its reflection: no extra pass), ripples
  // drifting in its normals. A normal map that tiles: the slope of a sum of waves with whole numbers of crests across.
  const ripples = canvasTexture(256, 256, g => {
    const img = g.createImageData(256, 256), waves = Array.from({ length: 7 }, () => [Math.round(R(-5, 5)), Math.round(R(2, 9)), R(0, 6), R(0.4, 1)])
    for (let y = 0; y < 256; y++)
      for (let x = 0; x < 256; x++) {
        let dx = 0, dy = 0
        for (const [kx, ky, ph, a] of waves) {
          const c = Math.cos((2 * Math.PI * (kx * x + ky * y)) / 256 + ph) * a
          ;(dx += c * kx), (dy += c * ky)
        }
        const l = Math.hypot(dx * 0.03, dy * 0.03, 1), o = (y * 256 + x) * 4
        img.data.set([128 + ((-dx * 0.03) / l) * 127, 128 + ((-dy * 0.03) / l) * 127, 128 + (1 / l) * 127, 255], o)
      }
    g.putImageData(img, 0, 0)
  }, false)
  ripples.repeat.set(0.15, 0.12)
  const water = new THREE.MeshStandardMaterial({ color: 0x2a5458, roughness: 0.28, normalMap: ripples, normalScale: new THREE.Vector2(0.45, 0.45), envMap: backdrop, envMapIntensity: 1.1 })
  // The falls: white water streaming down the face (scrolled every frame)
  const streaks = canvasTexture(64, 256, g => {
    g.fillStyle = '#b4d0d8'
    g.fillRect(0, 0, 64, 256)
    for (let i = 0; i < 120; i++) (g.fillStyle = `rgba(250,253,255,${R(0.4, 1)})`), g.fillRect(R(0, 64), R(0, 256), R(1, 4), R(20, 90))
  })
  streaks.repeat.set(0.5, 0.2)
  const fall = new THREE.MeshStandardMaterial({ map: streaks, emissive: 0x506670, emissiveMap: streaks, roughness: 0.25, transparent: true, opacity: 0.94 })

  // Solids among the props: invisible boxes, one mesh, in the colliders (from `rng` or fixed: the same for everyone)
  const solids: THREE.BufferGeometry[] = []
  const feet: P[][] = [] // and their footprints, each its four corners
  const solid = (x: number, z: number, w: number, d: number, hh: number, yaw = 0, y = 0) => {
    solids.push(new THREE.BoxGeometry(w, hh, d).rotateY(yaw).translate(x, y + hh / 2, z))
    feet.push(corners(x, z, w, d, yaw))
  }
  // a round one, r out to its flats: eight sides, a flat facing each way along the axes
  const pillar = (x: number, z: number, r: number, hh: number) => {
    solids.push(new THREE.CylinderGeometry(r / Math.cos(Math.PI / 8), r / Math.cos(Math.PI / 8), hh, 8).rotateY(Math.PI / 8).translate(x, hh / 2, z))
    feet.push(corners(x, z, 2 * r, 2 * r, 0))
  }
  // How far a footprint w × d at (x, z), turned by yaw, would stand from the nearest solid so far (0: it overlaps one).
  // What's placed by chance keeps a walk's width from the rest, so there's no gap between two things too narrow to pass.
  const gap = (x: number, z: number, w: number, d: number, yaw = 0) => {
    const a = corners(x, z, w, d, yaw)
    return feet.reduce((best, b) => (Math.abs(b[0][0] - x) > best + 9 || Math.abs(b[0][1] - z) > best + 9 ? best : Math.min(best, apart(a, b))), Infinity)
  }

  // ---- The plan round the floors, out past the grid. Cells (i, j) from -margin. Steps (4-way) from each to the nearest
  // anything (floor, water, cliff), up to 60.
  const GW = W + 2 * margin, GD = D + 2 * margin, N = GW * GD
  const idx = (i: number, j: number) => (i < -margin || j < -margin || i >= W + margin || j >= D + margin ? -1 : i + margin + (j + margin) * GW)
  const away = new Uint8Array(N).fill(255)
  {
    const queue: number[] = []
    for (let j = -margin; j < D + margin; j++) for (let i = -margin; i < W + margin; i++) if (cell(i, j)) (away[idx(i, j)] = 0), queue.push(i, j)
    for (let q = 0; q < queue.length; q += 2) {
      const i = queue[q], j = queue[q + 1], s = away[idx(i, j)]
      if (s >= 60) continue
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const k = idx(i + di, j + dj)
        if (k >= 0 && away[k] > s + 1) (away[k] = s + 1), queue.push(i + di, j + dj)
      }
    }
  }

  // ---- The lie of the land (the theme's relief, which world.ts lifts open ground by): level for a few metres round
  // everything (floors, water, the cliffs' feet: the kit's rule), then rolling up into hills, higher to the west.
  // Worked out at every grid corner once; and the field's own hills with it.
  const CW = GW + 1
  const lift = new Float32Array(CW * (GD + 1)), swell = new Float32Array(CW * (GD + 1))
  const field = m.areas.find(a => a.kind === 'field')!
  for (let j = -margin; j <= D + margin; j++)
    for (let i = -margin; i <= W + margin; i++) {
      const q = i + margin + (j + margin) * CW
      swell[q] = height(field, i, j)
      let d = 255
      for (const [a, b] of [[i - 1, j - 1], [i, j - 1], [i - 1, j], [i, j]]) {
        const k = idx(a, b)
        if (k >= 0) d = Math.min(d, away[k])
      }
      if (d < 5) continue
      const roll = 1.6 + 4.6 * vnoise(i * 0.021 + 3.1, j * 0.021 + 0.7) + 1.8 * vnoise(i * 0.07 + 9, j * 0.07)
      lift[q] = smooth(d, 5, 30) * (roll + 9 * smooth(-i + 0.35 * j, -10, 55))
    }
  const corner = (of: Float32Array, i: number, j: number) => (i < -margin || j < -margin || i > W + margin || j > D + margin ? 0 : of[i + margin + (j + margin) * CW])
  const relief = (x: number, z: number) => corner(lift, Math.round(x), Math.round(z))
  // The ground's height anywhere: a floor's, the water's or a cliff's top, or open ground (as world.ts draws it)
  const groundAt = (x: number, z: number) => {
    const i = Math.floor(x), j = Math.floor(z), a = cell(i, j)
    if (a && (!a.hills || a.path)) return h(x, z) ?? a.y
    const of = a ? swell : lift, fx = x - i, fz = z - j
    return corner(of, i, j) * (1 - fx) * (1 - fz) + corner(of, i + 1, j) * fx * (1 - fz) + corner(of, i, j + 1) * (1 - fx) * fz + corner(of, i + 1, j + 1) * fx * fz
  }

  // ---- The houses, where the map has them, all lived in: lamps by the doors, flowers in the window boxes and (below)
  // the front gardens
  const doorLamps: THREE.Vector3[] = []
  const [mx, mz] = mid(room('Market'))
  for (const [x, z, w, d, facing, floors] of m.houses!) house(B, doorLamps, vr, x, z, w, d, -facing / 90, 0, floors, 'lived')

  // ---- What stands along the floor's edge. The edges are chained into straight runs (the same
  // way, the same room, the same dressing), so a wall's courses carry on along it.
  type Seg = Kit['edges'][number] & { kind: string }
  const kindOf = (e: Kit['edges'][number]) => {
    const cxm = (e.a[0] + e.b[0]) / 2, czm = (e.a[1] + e.b[1]) / 2
    const i = Math.floor(cxm - e.n[0] * 0.5), j = Math.floor(czm - e.n[1] * 0.5), c = cell(i, j), s = stands(i, j)
    if (e.area.kind === 'cave') return HALLS[e.area.name] ? 'hall' : 'none'
    if (e.area.kind === 'bridge') return boarded(e.area) ? 'jetty' : 'parapet'
    if (c?.kind === 'water') return e.area.name === 'Watermill' || c.oval && c.z < 20 ? 'bank' : 'reeds'
    if (e.area.kind === 'field') return !c ? 'drystone' : c.kind === 'land' && c.y > 1 ? 'scree' : 'none' // out at the parish's edge, or under a cliff; what stands on it is dressed from its other side
    if (e.area.name === 'Castle') return 'castle'
    if (s === 'house' || (c?.kind === 'land' && !s)) return e.area.name === 'Station' || (c && c.y > 1 && e.area.name !== 'Quarry') ? 'none' : 'kerb' // a house's garden, a landmark: it's wall enough
    if (e.area.name === 'Hall') return village(cxm, czm) ? 'hedge' : hash(Math.floor(cxm / 9), Math.floor(czm / 9)) < 0.55 ? 'drystone' : 'hedgerow'
    return DRESS[e.area.name] ?? 'kerb'
  }
  const segs: Seg[] = edges.map(e => {
    const flip = e.b[0] - e.a[0] < -1e-6 || (Math.abs(e.b[0] - e.a[0]) < 1e-6 && e.b[1] < e.a[1]) // every run the same way along its line
    const s = flip ? { ...e, a: e.b, b: e.a, ya: e.yb, yb: e.ya } : { ...e }
    return { ...s, kind: kindOf(s) }
  })
  const key = (p: P) => `${Math.round(p[0] * 100)},${Math.round(p[1] * 100)}`
  const from = new Map<string, number[]>()
  segs.forEach((e, i) => (from.get(key(e.a)) ?? from.set(key(e.a), []).get(key(e.a))!).push(i))
  const way = (e: Seg) => {
    const l = Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]) || 1
    return [(e.b[0] - e.a[0]) / l, (e.b[1] - e.a[1]) / l]
  }
  const nexts = segs.map(e => {
    const w = way(e)
    return from.get(key(e.b))?.find(j => {
      const f = segs[j], v = way(f)
      return f.kind === e.kind && f.area === e.area && f.n[0] === e.n[0] && f.n[1] === e.n[1] && Math.abs(w[0] - v[0]) + Math.abs(w[1] - v[1]) < 1e-3
    })
  })
  const followed = new Set(nexts.filter((j): j is number => j !== undefined))
  const used = new Set<number>(), runs: Seg[] = []
  const walk = (i: number) => {
    let j: number | undefined = i, last = i
    while (j !== undefined && !used.has(j)) used.add(j), (last = j), (j = nexts[j])
    runs.push({ ...segs[i], b: segs[last].b, yb: segs[last].yb })
  }
  segs.forEach((_, i) => !followed.has(i) && walk(i))
  segs.forEach((_, i) => !used.has(i) && walk(i))

  const lerp = (a: P, b: P, t: number): P => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
  const yawOf = (a: P, b: P) => Math.atan2(-(b[1] - a[1]), b[0] - a[0])
  // A box along a run from a to b, `off` m out from the floor's edge, its foot at ya (at a) to yb, hh tall, t thick
  const along = (look: number, col: Col, a: P, b: P, n: P, off: number, ya: number, yb: number, hh: number, t: number, ext = 0) => {
    const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz), rise = yb - ya
    if (L < 0.05) return
    B.block(look, col, Math.hypot(L, rise) + ext, hh, t, [(a[0] + b[0]) / 2 - n[0] * off, (ya + yb) / 2 + hh / 2, (a[1] + b[1]) / 2 - n[1] * off], Math.atan2(-dz, dx), 0, Math.atan2(rise, L))
  }
  // Points along a run every `step` m, with the floor's height there
  const every = (r: Seg, step: number, f: (x: number, z: number, y: number) => void) => {
    const n = Math.max(1, Math.round(Math.hypot(r.b[0] - r.a[0], r.b[1] - r.a[1]) / step))
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n
      f(r.a[0] + (r.b[0] - r.a[0]) * t, r.a[1] + (r.b[1] - r.a[1]) * t, r.ya + (r.yb - r.ya) * t)
    }
  }
  const leafy = (l: number) => new THREE.Color().setHSL(R(0.22, 0.3), R(0.38, 0.52), l * R(0.85, 1.2))
  const bushes: List = []
  const bush = (x: number, y: number, z: number, k: number) => bushes.push({ p: V(x, y, z), s: V(k, k * R(0.7, 0.95), k), r: R(0, 6), c: leafy(0.24) })
  const blooms: List = [] // flowers in the hedge bottoms, on graves, in tubs: one draw of little blobs
  const bloom = (x: number, y: number, z: number, col = pick(FLOWERS)) => blooms.push({ p: V(x, y, z), s: V(1, 0.8, 1).multiplyScalar(R(0.7, 1.2)), r: R(0, 6), c: new THREE.Color(col) })
  for (const r of runs) {
    const { a, b, n, ya, yb } = r, yaw = yawOf(a, b), L = Math.hypot(b[0] - a[0], b[1] - a[1])
    const foot = r.out - 0.2
    switch (r.kind) {
      case 'scree': // what's come off the cliffs, at their foot
        every(r, 1.5, (x, z) => {
          if (vr() < 0.55) return
          const k = R(0.3, 0.9), o = R(-0.1, 0.45)
          B.shape(LOOK.rock, pick(['#b4ac98', '#a8a08c', '#beb6a2']), new THREE.DodecahedronGeometry(k, 0).scale(1, R(0.5, 0.8), 1), x + n[0] * (o - k * 0.5), k * 0.15, z + n[1] * (o - k * 0.5), R(0, 6))
          if (vr() < 0.3) bush(x - n[0] * 0.2, 0, z - n[1] * 0.2, R(0.5, 0.8))
        })
        break
      case 'castle': {
        // The castle's curtain wall: its walk and battlements, broken down in places; arrow slits
        const nb = Math.max(1, Math.round(L / 3)), C = '#9a9488'
        for (let k = 0; k < nb; k++) {
          const p0 = lerp(a, b, k / nb), p1 = lerp(a, b, (k + 1) / nb), H = vr() < 0.22 ? R(1.6, 2.6) : R(3.6, 4)
          along(vr() < 0.3 ? LOOK.ivy : LOOK.stone, C, p0, p1, n, 0.65, ya - 1, yb - 1, H + 1, 1.2, 0.06)
          if (H < 3) {
            for (let q = 0; q < 3; q++) B.block(LOOK.stone, C, R(0.4, 0.8), R(0.3, 0.5), R(0.4, 0.7), [p0[0] - n[0] * R(0.4, 1) + (p1[0] - p0[0]) * R(0.2, 0.8), ya + H + R(0, 0.15), p0[1] - n[1] * R(0.4, 1) + (p1[1] - p0[1]) * R(0.2, 0.8)], yaw + R(-0.3, 0.3), 0, R(-0.15, 0.15))
            continue
          }
          for (const t of [0.22, 0.72]) {
            const c = lerp(p0, p1, t)
            B.block(LOOK.stone, C, 0.8, 0.75, 0.5, [c[0] - n[0] * 1.0, ya + H + 0.35, c[1] - n[1] * 1.0], yaw)
          }
          const c = lerp(p0, p1, 0.5)
          B.block(LOOK.plain, '#1e1c1a', 0.16, 1.1, 1.26, [c[0] - n[0] * 0.65, ya + 1.9, c[1] - n[1] * 0.65], yaw)
        }
        break
      }
      case 'kerb':
        along(LOOK.stone, '#9a9284', a, b, n, 0.15, foot, foot, ya + 0.3 - r.out + 0.2, 0.3, 0.3)
        break
      case 'bank': // rocks along the water's edge
        along(LOOK.stone, '#8e887a', a, b, n, 0.2, foot - 0.05, foot - 0.05, ya + 0.35 - r.out + 0.25, 0.42, 0.42)
        break
      case 'hedge': // a dry-stone wall, a hedge grown up behind it, flowers at its foot
        along(LOOK.stone, '#9a9080', a, b, n, 0.3, foot, foot, 0.9, 0.42, 0.42)
        along(LOOK.stone, '#a8a090', a, b, n, 0.3, 0.68, 0.68, 0.12, 0.52, 0.52)
        every(r, 1.3, (x, z) => bush(x - n[0] * 1.05, groundAt(x - n[0] * 1.05, z - n[1] * 1.05), z - n[1] * 1.05, R(0.9, 1.3)))
        every(r, 0.9, (x, z, y) => vr() < 0.35 && bloom(x + n[0] * 0.05, y + 0.12, z + n[1] * 0.05))
        break
      case 'drystone': // a field wall: rough stone, no mortar, a coping of stones on edge
        along(LOOK.stone, '#a39a88', a, b, n, 0.3, foot - 0.05, foot - 0.05, 0.8, 0.5, 0.5)
        every(r, 0.3, (x, z) => B.block(LOOK.stone, '#ada593', 0.14, R(0.18, 0.26), 0.42, [x - n[0] * 0.3, 0.62, z - n[1] * 0.3], yaw + R(-0.12, 0.12), 0, R(-0.15, 0.15)))
        every(r, 2.6, (x, z) => vr() < 0.3 && bush(x - n[0] * 0.9, groundAt(x - n[0] * 0.9, z - n[1] * 0.9), z - n[1] * 0.9, R(0.8, 1.2)))
        break
      case 'hedgerow': // a low hedge, hawthorn and hazel, wildflowers at its foot
        every(r, 1.05, (x, z) => bush(x - n[0] * 0.7, groundAt(x - n[0] * 0.7, z - n[1] * 0.7) - 0.1, z - n[1] * 0.7, R(0.8, 1.15)))
        every(r, 0.8, (x, z, y) => vr() < 0.3 && bloom(x - n[0] * 0.1, y + 0.1, z - n[1] * 0.1))
        break
      case 'railing': // iron railings on a stone plinth
        along(LOOK.stone, '#a09888', a, b, n, 0.2, foot, foot, ya + 0.55 - foot, 0.4, 0.4)
        for (const y of [0.52, 1.35]) along(LOOK.iron, IRON, a, b, n, 0.2, ya + y, yb + y, 0.04, 0.04)
        every(r, 0.22, (x, z, y) => B.block(LOOK.iron, IRON, 0.03, 1.0, 0.03, [x - n[0] * 0.2, y + 0.92, z - n[1] * 0.2], yaw))
        break
      case 'rails': // a post-and-rail fence, weathered silver
        every(r, 2.2, (x, z, y) => B.block(LOOK.timber, '#8a8070', 0.13, 1.25, 0.13, [x - n[0] * 0.25, y + 0.5, z - n[1] * 0.25], yaw + R(-0.05, 0.05)))
        for (const y of [0.5, 0.95]) along(LOOK.timber, '#9a8e7c', a, b, n, 0.25, ya + y, yb + y, 0.1, 0.06, 0.1)
        every(r, 1.6, (x, z) => vr() < 0.25 && bush(x - n[0] * 0.9, groundAt(x - n[0] * 0.9, z - n[1] * 0.9), z - n[1] * 0.9, R(0.7, 1.0)))
        break
      case 'picket':
        fence(B, a[0] - n[0] * 0.2, a[1] - n[1] * 0.2, b[0] - n[0] * 0.2, b[1] - n[1] * 0.2, r.out, '#e4dccc')
        break
      case 'reeds': // the shore: stones, and the reeds grow up through them (the grass, below)
        every(r, 0.9, (x, z) => B.block(LOOK.stone, pick(['#8e887a', '#9a9484', '#857f72']), R(0.3, 0.55), R(0.2, 0.35), R(0.3, 0.5), [x - n[0] * R(0.2, 0.6), 0.05, z - n[1] * R(0.2, 0.6)], R(0, 3), R(-0.2, 0.2)))
        break
      case 'cemetery': // a churchyard wall, ivy up it
        along(LOOK.ivy, '#9a9284', a, b, n, 0.32, foot, foot, 1.25, 0.5, 0.5)
        along(LOOK.stone, '#a8a090', a, b, n, 0.32, 1.05, 1.05, 0.14, 0.62, 0.62)
        break
      case 'chapel': {
        // The abbey's walls, roofless: bays of lancets, fallen to stumps in places, buttressed outside; rubble below
        const nb = Math.max(1, Math.round(L / 3.2)), bl = L / nb, off = 0.45, t = 0.8, C = '#a8a090'
        const look = () => (vr() < 0.35 ? LOOK.ivy : LOOK.stone)
        for (let k = 0; k < nb; k++) {
          const p0 = lerp(a, b, k / nb), p1 = lerp(a, b, (k + 1) / nb), H = vr() < 0.25 ? R(2.2, 3.6) : R(4.6, 6.8)
          if (bl > 2.3 && H > 4.4 && vr() < 0.8) {
            const pw = (bl - 1.1) / 2, q0 = lerp(p0, p1, pw / bl), q1 = lerp(p0, p1, 1 - pw / bl)
            along(look(), C, p0, p1, n, off, foot, foot, 1.5, t, 0.1)
            along(look(), C, p0, q0, n, off, 1.3, 1.3, H - 1.3, t)
            along(look(), C, q1, p1, n, off, 1.3, 1.3, H - 1.3, t)
            along(look(), C, q0, q1, n, off, 3.9, 3.9, H - 3.9, t)
            const c = lerp(p0, p1, 0.5) // the lancet's point: two stones leaning together
            for (const sg of [-1, 1]) B.block(LOOK.stone, C, 0.5, 0.2, t, [c[0] - n[0] * off + (sg * 0.28 * (b[0] - a[0])) / L, 3.68, c[1] - n[1] * off + (sg * 0.28 * (b[1] - a[1])) / L], yaw, 0, -sg * 0.7)
          } else along(look(), C, p0, p1, n, off, foot, foot, H + 0.2, t, 0.1)
          if (k < nb - 1 || vr() < 0.5) B.block(LOOK.stone, C, 0.7, H * 0.75, 1.1, [p1[0] - n[0] * (off + t / 2 + 0.55), H * 0.375 - 0.1, p1[1] - n[1] * (off + t / 2 + 0.55)], yaw)
          if (vr() < 0.6) B.block(LOOK.stone, C, R(0.3, 0.6), R(0.2, 0.4), R(0.3, 0.6), [p0[0] - n[0] * R(1.6, 2.6), 0.1, p0[1] - n[1] * R(1.6, 2.6)], R(0, 3), R(-0.3, 0.3))
        }
        break
      }
      case 'jetty': // posts down into the water, a board along its edge
        along(LOOK.boards, '#6a5640', a, b, n, -0.03, ya - 0.28, yb - 0.28, 0.26, 0.05, 0.05)
        every(r, 1.6, (x, z, y) => B.block(LOOK.timber, '#5a4834', 0.18, 1.6, 0.18, [x + n[0] * 0.08, y - 0.6, z + n[1] * 0.08], yaw))
        break
      case 'parapet':
        // the beacon tower: a stone parapet up its stair, and round its top, battlements
        along(LOOK.stone, '#ada592', a, b, n, 0.25, ya - 0.3, yb - 0.3, 1.35, 0.5, 0.5)
        if (Math.abs(yb - ya) < 0.05 && ya > 19) every(r, 1.3, (x, z, y) => B.block(LOOK.stone, '#b4ac98', 0.65, 0.6, 0.5, [x - n[0] * 0.25, y + 1.35, z - n[1] * 0.25], yaw))
        break
      case 'hall': {
        // a hall from outside: stone to the first floor, what's over it, windows down every wall. Just clear of the walls
        // world.ts draws inside, so the two don't fight.
        const S = HALLS[r.area.name], top = ya + CAVE_H + 2.5, o = 0.38
        along(LOOK.stone, S.low, a, b, n, o, foot, foot, CAVE_H + 0.3 - foot, 0.7, 0.7)
        along(S.up, S.upper, a, b, n, o, ya + CAVE_H + 0.1, yb + CAVE_H + 0.1, top - CAVE_H - 0.1, 0.62, 0.62)
        if (S.beams) {
          for (const y of [CAVE_H + 0.1, top - 0.12]) along(LOOK.timber, S.beams, a, b, n, o + 0.33, ya + y - 0.1, yb + y - 0.1, 0.2, 0.08, 0.08)
          every(r, 1.4, (x, z) => B.block(LOOK.timber, S.beams!, 0.16, top - CAVE_H - 0.2, 0.06, [x - n[0] * (o + 0.33), (CAVE_H + top) / 2, z - n[1] * (o + 0.33)], yaw))
        }
        if (L > 1.7) every(r, 3.2, (x, z) => { // (none on the corners)
          B.block(LOOK.glass, '#e4dccb', 1.0, 1.3, 0.12, [x - n[0] * (o + 0.35), 1.75, z - n[1] * (o + 0.35)], yaw)
          B.block(LOOK.stone, '#c0b8a6', 1.2, 0.1, 0.24, [x - n[0] * (o + 0.41), 1.05, z - n[1] * (o + 0.41)], yaw)
          if (r.area.name === 'Inn' && vr() < 0.6) B.block(LOOK.glass, '#e4dccb', 0.8, 0.9, 0.12, [x - n[0] * (o + 0.35), CAVE_H + 1.25, z - n[1] * (o + 0.35)], yaw)
        })
        break
      }
    }
  }

  // The front gardens: flowers either side of the door, a shrub or two
  for (const [x, z, w, d, facing] of m.houses!) {
    const F = frame(x, z, (facing * Math.PI) / 180)
    for (let u = -w / 2 + 0.4; u < w / 2 - 0.3; u += 0.5) {
      const p = F(u, 0, -d / 2 - R(0.35, 0.95))
      if (vr() < 0.16) bush(p[0], 0.05, p[2], R(0.35, 0.55))
      else for (let k = 0; k < 2; k++) bloom(p[0] + R(-0.2, 0.2), R(0.15, 0.32), p[2] + R(-0.2, 0.2))
    }
  }

  // ---- The green: the market cross on its steps, tubs of flowers round it, the clock on its post
  {
    const x = 45.6, z = 46.4
    for (const [r, y] of [[1.6, 0.15], [1.25, 0.45], [0.9, 0.75]]) B.shape(LOOK.stone, '#a8a090', new THREE.CylinderGeometry(r, r + 0.05, 0.3, 8), x, y, z, Math.PI / 8)
    B.shape(LOOK.stone, '#b0a896', new THREE.CylinderGeometry(0.42, 0.5, 0.5, 8), x, 1.15, z, Math.PI / 8)
    B.shape(LOOK.stone, '#b8b09e', new THREE.CylinderGeometry(0.2, 0.26, 3.4, 8), x, 3.1, z)
    B.shape(LOOK.stone, '#a8a090', new THREE.CylinderGeometry(0.36, 0.24, 0.3, 8), x, 4.95, z)
    B.block(LOOK.stone, '#b8b09e', 0.14, 0.8, 0.14, [x, 5.5, z])
    B.block(LOOK.stone, '#b8b09e', 0.55, 0.14, 0.14, [x, 5.6, z])
    pillar(x, z, 1.55, 5.8)
    for (const [tx, tz] of [[43.4, 48.3], [47.8, 48.3], [43.4, 44.5]]) {
      B.shape(LOOK.boards, '#6a4e34', new THREE.CylinderGeometry(0.42, 0.36, 0.5, 10), tx, 0.25, tz)
      B.shape(LOOK.earth, '#3e2e20', new THREE.CylinderGeometry(0.39, 0.39, 0.02, 10), tx, 0.48, tz)
      for (let k = 0; k < 9; k++) bloom(tx + R(-0.25, 0.25), 0.55 + R(0, 0.12), tz + R(-0.25, 0.25))
      bush(tx, 0.45, tz, 0.45)
      pillar(tx, tz, 0.42, 0.6)
    }
    const cx = 61, cz = 47.2
    B.shape(LOOK.iron, IRON, new THREE.CylinderGeometry(0.08, 0.12, 3.4, 8), cx, 1.7, cz)
    B.shape(LOOK.iron, '#3a4a40', new THREE.CylinderGeometry(0.42, 0.42, 0.2, 20).rotateX(Math.PI / 2), cx, 3.7, cz)
    for (const s of [-1, 1]) {
      B.shape(LOOK.plain, '#f2ece0', new THREE.CircleGeometry(0.36, 20).rotateY(s < 0 ? Math.PI : 0), cx, 3.7, cz + s * 0.105)
      B.block(LOOK.plain, '#1a1a1a', 0.03, 0.26, 0.01, [cx + 0.05, 3.79, cz + s * 0.112], 0, 0, -0.4)
      B.block(LOOK.plain, '#1a1a1a', 0.03, 0.18, 0.01, [cx - 0.05, 3.66, cz + s * 0.112], 0, 0, 2.2)
    }
    solid(cx, cz, 0.3, 0.3, 3.5)
  }
  // Bunting: strings of little flags across the green and the market, sagging in the middle
  const flags: THREE.BufferGeometry[] = []
  for (const [x0, z0, x1, z1] of [[42.6, 37, 61.4, 37], [42.6, 47.6, 61.4, 47.6], [52, 34.4, 52, 49.6], [40.6, 59.5, 61.4, 59.5], [40.6, 64.5, 61.4, 64.5]]) {
    const L = Math.hypot(x1 - x0, z1 - z0), n = Math.round(L / 0.45), yaw = Math.atan2(-(z1 - z0), x1 - x0)
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n, y = 5.4 - 1.3 * Math.sin(Math.PI * t), c = new THREE.Color(FLOWERS[k % FLOWERS.length])
      const tri = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-0.16, 0, 0, 0.16, 0, 0, 0, -0.32, 0], 3))
      tri.setAttribute('color', new THREE.Float32BufferAttribute([c.r, c.g, c.b, c.r, c.g, c.b, c.r, c.g, c.b], 3))
      tri.computeVertexNormals()
      flags.push(tri.rotateY(yaw).translate(x0 + (x1 - x0) * t, y, z0 + (z1 - z0) * t))
    }
  }
  const bunting = new THREE.Mesh(mergeGeometries(flags), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }))

  // ---- The windmill: a whitewashed tower on a stone plinth, its cap, its four sails turning slowly in the breeze
  const sails = new THREE.Group()
  {
    const x = 17, z = 0.2, H = 10, r = (y: number) => 2.75 - (0.8 * (y - 0.9)) / (H - 0.9)
    ring(B, LOOK.stone, '#9e9684', x, z, 3.0, 3.0, -0.3, 0.9, 12, 1.2)
    B.shape(LOOK.plaster, '#ece6da', new THREE.CylinderGeometry(1.95, 2.75, H - 0.9, 16), x, (H + 0.9) / 2, z)
    B.shape(LOOK.boards, '#3e4a3a', new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(2.25, 1.6, 2.6), x, H, z)
    B.block(LOOK.boards, '#4a3626', 0.9, 1.9, 0.12, [x, 1.85, z + r(1.85) + 0.02], 0, -0.09) // the door
    for (const y of [4.4, 7.4]) B.block(LOOK.glass, '#ece6da', 0.6, 0.8, 0.12, [x, y, z + r(y) + 0.02], 0, -0.09)
    solid(x, z, 5.8, 5.8, H)
    const S = new Builder()
    S.shape(LOOK.iron, '#3a3a36', new THREE.CylinderGeometry(0.3, 0.3, 0.9, 12).rotateX(Math.PI / 2), 0, 0, 0)
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2, c = Math.cos(a), s = Math.sin(a)
      const at = (r: number, side: number, dz = 0): XYZ => [c * r - s * side, s * r + c * side, dz]
      S.block(LOOK.timber, '#6a5a46', 7.6, 0.2, 0.16, at(3.8, 0), 0, 0, a) // the stock
      for (let i = 0; i <= 8; i++) S.block(LOOK.timber, '#7a6a54', 0.07, 1.6, 0.06, at(1.6 + i * 0.72, 0.85, -0.02), 0, 0, a) // the bars
      S.block(LOOK.timber, '#7a6a54', 5.9, 0.08, 0.06, at(4.5, 1.6, -0.02), 0, 0, a)
      if (k % 2 === 0) S.block(LOOK.canvas, '#efe6d2', 5.7, 1.45, 0.02, at(4.5, 0.85, -0.05), 0, 0, a) // canvas on two
    }
    sails.add(...S.meshes(pieces))
    sails.position.set(x, H + 0.4, z + 2.75)
    sails.userData.noShadow = true
  }

  // ---- The watermill: its house on the millpond's bank, its wheel turning in the water by the falls
  const wheel = new THREE.Group()
  {
    house(B, doorLamps, vr, 61.8, 4.6, 7, 6, 2, 0, 2, 'lived')
    const Wb = new Builder(), r = 2.3
    for (const sx of [-0.55, 0.55]) {
      Wb.shape(LOOK.timber, '#5a4834', new THREE.TorusGeometry(r, 0.09, 6, 28).rotateY(Math.PI / 2), sx, 0, 0)
      for (let k = 0; k < 8; k++) Wb.block(LOOK.timber, '#5a4834', 0.08, r * 2, 0.1, [sx, 0, 0], 0, (k * Math.PI) / 8)
    }
    for (let k = 0; k < 20; k++) {
      const a = (k / 20) * Math.PI * 2
      Wb.block(LOOK.boards, '#6a5640', 1.2, 0.42, 0.05, [0, Math.cos(a) * (r - 0.2), Math.sin(a) * (r - 0.2)], 0, a)
    }
    Wb.shape(LOOK.iron, '#3a3836', new THREE.CylinderGeometry(0.16, 0.16, 1.6, 10).rotateZ(Math.PI / 2), 0, 0, 0)
    wheel.add(...Wb.meshes(pieces))
    wheel.position.set(57.3, 1.3, 4.4)
    wheel.userData.noShadow = true
    B.box(LOOK.timber, '#4a3a2a', 57.9, 0, 3.4, 58.3, 1.6, 3.6)
    B.box(LOOK.timber, '#4a3a2a', 57.9, 0, 5.2, 58.3, 1.6, 5.4)
  }

  // ---- The quarry: blocks cut and stacked, a timber crane over them, the lime kiln against the bench, a cart on its rails
  const glass: List = [] // lamp glass: lanterns, the inn's lamps
  const LIT = glow(0xffc070, 1.6), DIM = new THREE.Color(0.55, 0.5, 0.42) // a lamp by day: out, its glass pale
  {
    const block = (x: number, y: number, z: number, yaw: number) => B.block(LOOK.stone, pick(['#d8d0bc', '#ccc4ae', '#e0d8c4']), R(1.1, 1.5), R(0.7, 0.9), R(0.75, 0.95), [x, y, z], yaw)
    for (const [x, z] of [[91.2, 12.8], [94.2, 12.4], [91.8, 15.6]]) { // a walk apart
      const yaw = R(-0.1, 0.1)
      block(x, 0.4, z, yaw)
      if (vr() < 0.7) block(x + R(-0.15, 0.15), 1.2, z + R(-0.1, 0.1), yaw + R(-0.15, 0.15))
      solid(x, z, 1.6, 1.1, 1.6, yaw)
    }
    // the crane: a mast, guyed, its jib out over the blocks, a stone hanging on its chain
    const cx = 86.5, cz = 13.2
    B.block(LOOK.timber, '#5a4834', 0.32, 8.4, 0.32, [cx, 4.2, cz])
    B.beam(LOOK.timber, '#5a4834', V(cx, 0.8, cz), V(cx + 5.4, 6.4, cz - 0.3), 0.22)
    B.beam(LOOK.iron, IRON, V(cx, 8.3, cz), V(cx + 5.4, 6.4, cz - 0.3), 0.04)
    B.beam(LOOK.iron, IRON, V(cx + 5.3, 6.3, cz - 0.3), V(cx + 5.3, 2.4, cz - 0.3), 0.03)
    B.block(LOOK.stone, '#d8d0bc', 1.1, 0.7, 0.8, [cx + 5.3, 2.0, cz - 0.3], 0.3)
    for (const [gx, gz] of [[cx - 3, cz + 3], [cx - 3, cz - 3]]) B.beam(LOOK.iron, IRON, V(cx, 8.2, cz), V(gx, 0, gz), 0.025)
    B.box(LOOK.timber, '#4a3a2a', cx - 0.9, 0, cz - 0.9, cx + 0.9, 0.3, cz + 0.9)
    solid(cx, cz, 1.8, 1.8, 8.4)
    // the kiln: a squat stone tower against the bench, a fire in its draw-arch
    B.box(LOOK.stone, '#a89e8a', 73.6, -0.2, -0.5, 78.4, 5.2, 2.7)
    B.box(LOOK.stone, '#9a907c', 73.4, 4.9, -0.7, 78.6, 5.4, 2.9)
    B.box(LOOK.plain, '#1a1410', 75.3, 0, 2.68, 76.7, 1.4, 2.74)
    // the rails and a cart on them, loaded
    for (const s of [-0.45, 0.45]) B.box(LOOK.iron, '#4a4642', 75.6, 0.02, 13.6 + s - 0.03, 84.4, 0.1, 13.6 + s + 0.03)
    for (let x = 76; x < 84.4; x += 0.8) B.box(LOOK.timber, '#5a4834', x - 0.1, 0, 13.6 - 0.7, x + 0.1, 0.04, 13.6 + 0.7)
    B.box(LOOK.boards, '#6a5440', 79, 0.4, 13.0, 81, 1.2, 14.2)
    for (const [wx, wz] of [[79.4, 12.95], [80.6, 12.95], [79.4, 14.25], [80.6, 14.25]]) B.shape(LOOK.iron, '#3a3836', new THREE.CylinderGeometry(0.26, 0.26, 0.08, 12).rotateX(Math.PI / 2), wx, 0.3, wz)
    for (let k = 0; k < 4; k++) B.block(LOOK.stone, '#d8d0bc', R(0.4, 0.6), R(0.3, 0.4), R(0.4, 0.5), [79.5 + k * 0.35, 1.35, 13.6 + R(-0.2, 0.2)], R(0, 3))
    solid(80, 13.6, 2.2, 1.4, 1.6)
    // the saw bench
    B.box(LOOK.boards, '#6a5440', 93.6, 0, 9.6, 95.6, 0.9, 10.6)
    B.shape(LOOK.iron, '#8a8a86', new THREE.CylinderGeometry(0.45, 0.45, 0.02, 20).rotateX(Math.PI / 2), 94.6, 1.1, 10.1)
    solid(94.6, 10.1, 2.1, 1.1, 1.2)
  }

  // ---- The abbey: its bell tower's stump at its corner, the altar, pews (the walls are its edges, above)
  {
    B.box(LOOK.ivy, '#a39b8a', 9.4, -0.2, 25.8, 12.6, 4.5, 29)
    B.box(LOOK.stone, '#a8a090', 9.4, 4.5, 25.8, 12.6, 8.5, 29)
    B.box(LOOK.plain, '#2a2824', 10.4, 6.8, 25.75, 11.6, 8.1, 29.05)
    B.box(LOOK.plain, '#2a2824', 9.35, 6.8, 26.8, 12.65, 8.1, 28)
    for (const [x0, z0, hh] of [[9.4, 25.8, 1.1], [11.8, 25.8, 0.6], [9.4, 28.2, 0.8]]) B.box(LOOK.stone, '#a8a090', x0, 8.5, z0, x0 + 0.8, 8.5 + hh, z0 + 0.8)
    B.box(LOOK.stone, '#b4ac9c', 13.2, 0, 38.2, 14.2, 1.0, 40.6)
    B.box(LOOK.stone, '#bcb4a4', 13.1, 1.0, 38.1, 14.3, 1.1, 40.7)
    for (let k = 0; k < 6; k++) bloom(13.7 + R(-0.3, 0.3), 1.16, 38.6 + k * 0.34)
    solid(13.7, 39.4, 1.1, 2.6, 1.1)
    for (const z of [35.2, 37.4])
      for (const [x0, x1] of [[15.6, 18.2], [20, 22.6]]) {
        B.box(LOOK.boards, '#6a5038', x0, 0.42, z - 0.22, x1, 0.48, z + 0.22)
        B.box(LOOK.boards, '#6a5038', x0, 0.48, z + 0.18, x1, 0.95, z + 0.24)
        for (const x of [x0, x1 - 0.06]) B.box(LOOK.timber, '#5a4430', x, 0, z - 0.25, x + 0.06, 0.95, z + 0.25)
        solid((x0 + x1) / 2, z, x1 - x0, 0.5, 0.95)
      }
  }

  // ---- The inn: its roof over the hall world.ts ceilings, a beamed hall inside (long tables, the bar, barrels, the
  // hearth), its sign out over the lane
  const chimneys: XYZ[] = []
  {
    // A hall's roof, over its walls' tops, and its two gables; a chimney where asked
    const roofed = (name: string, stacks: number[], pitch = THREE.MathUtils.degToRad(32)) => {
      const S = HALLS[name], r = room(name), x0 = r.x - 0.76, x1 = r.x + r.w + 0.76, z0 = r.z - 0.76, z1 = r.z + r.d + 0.76, top = CAVE_H + 2.5
      const zc = (z0 + z1) / 2, half = (z1 - z0) / 2 + 0.5, rise = half * Math.tan(pitch), L = half / Math.cos(pitch)
      for (const s of [-1, 1]) B.block(LOOK.tile, S.tiles, x1 - x0 + 1.0, 0.18, L, [(x0 + x1) / 2, top + rise / 2, zc + (s * half) / 2], s < 0 ? Math.PI : 0, pitch)
      B.box(LOOK.tile, S.ridge, x0 - 0.5, top + rise - 0.05, zc - 0.22, x1 + 0.5, top + rise + 0.2, zc + 0.22)
      const tri = new THREE.Shape([new THREE.Vector2(-(z1 - z0) / 2, 0), new THREE.Vector2((z1 - z0) / 2, 0), new THREE.Vector2(0, rise - 0.3)])
      for (const gx of [x0 + 0.1, x1 - 0.1]) B.shape(S.up, S.upper, new THREE.ExtrudeGeometry(tri, { depth: 0.2, bevelEnabled: false }).translate(0, 0, -0.1), gx, top, zc, Math.PI / 2)
      for (const cx of stacks) {
        B.box(LOOK.brick, '#8a4a38', cx - 0.45, top + rise * 0.4, zc + 1.2, cx + 0.45, top + rise + 1.2, zc + 2.1)
        B.box(LOOK.stone, '#8a8274', cx - 0.55, top + rise + 1.2, zc + 1.1, cx + 0.55, top + rise + 1.35, zc + 2.2)
        chimneys.push([cx, top + rise + 1.4, zc + 1.65])
      }
    }
    const r = room('Inn'), x0 = r.x - 0.76
    roofed('Inn', [x0 + 3, r.x + r.w - 2.24])
    roofed('Smithy', [73])
    roofed('School', [], THREE.MathUtils.degToRad(40))
    for (let x = r.x + 1; x < r.x + r.w; x += 2) B.box(LOOK.timber, '#4a3322', x - 0.12, CAVE_H - 0.22, r.z, x + 0.12, CAVE_H, r.z + r.d)
    for (const z of [29.6, 34.4]) {
      B.box(LOOK.boards, '#6a4a30', 79.4, 0.74, z - 0.45, 84.6, 0.8, z + 0.45)
      for (const [dx, dz] of [[0.2, -0.3], [4.8, -0.3], [0.2, 0.3], [4.8, 0.3]]) B.box(LOOK.timber, '#4a3322', 79.4 + dx - 0.05, 0, z + dz - 0.05, 79.4 + dx + 0.05, 0.74, z + dz + 0.05)
      for (const s of [-1, 1]) B.box(LOOK.boards, '#5a3e28', 79.6, 0.42, z + s * 0.75 - 0.15, 84.4, 0.47, z + s * 0.75 + 0.15)
      for (let k = 0; k < 4; k++) B.shape(LOOK.boards, '#c8a060', new THREE.CylinderGeometry(0.05, 0.045, 0.14, 8), 80.2 + k * 1.3, 0.87, z + R(-0.2, 0.2))
      solid(82, z, 5.4, 2.0, 0.85)
    }
    // the bar, along the east wall in two lengths either side of the yard door (z 31 to 33), its flap up
    for (const [z0, z1] of [[28.2, 30.6], [33.4, 35.8]]) {
      B.box(LOOK.boards, '#5a3e28', 92.8, 0, z0 + 0.1, 93.9, 1.1, z1 - 0.1)
      B.box(LOOK.boards, '#6a4a30', 92.7, 1.1, z0, 94, 1.18, z1)
      solid(93.35, (z0 + z1) / 2, 1.3, z1 - z0, 1.2)
    }
    for (let k = 0; k < 4; k++) {
      const bx = 89.4 + k * 0.85
      B.shape(LOOK.boards, '#6a4a2e', new THREE.CylinderGeometry(0.36, 0.36, 0.8, 12).rotateX(Math.PI / 2), bx, 0.4, 38.45)
      B.shape(LOOK.iron, '#3a3836', new THREE.CylinderGeometry(0.37, 0.37, 0.05, 12).rotateX(Math.PI / 2), bx, 0.4, 38.2)
    }
    solid(90.7, 38.45, 3.5, 0.8, 0.8)
    // the hearth: an open fireplace in the north wall, its chimney breast up to the ceiling
    B.box(LOOK.stone, '#8a8070', 89.3, 0, 25, 91.7, CAVE_H, 25.3)
    for (const xx of [89.3, 91.25]) B.box(LOOK.stone, '#9a9080', xx, 0, 25.3, xx + 0.45, 1.4, 25.9)
    B.box(LOOK.stone, '#a8a090', 89.1, 1.4, 25, 91.9, 1.55, 26.1)
    B.box(LOOK.stone, '#9a9080', 89.3, 1.55, 25, 91.7, CAVE_H, 25.9)
    solid(90.5, 25.45, 2.6, 0.9, 2.4)
    glass.push({ p: V(80.2, 2.9, 32), s: V(0.6, 0.5, 0.6), c: LIT }, { p: V(83.8, 2.9, 32), s: V(0.6, 0.5, 0.6), c: LIT })
    B.block(LOOK.iron, IRON, 1.3, 0.06, 0.06, [x0 - 0.6, 3.9, 29.4])
    B.block(LOOK.boards, '#2e4a3a', 0.06, 0.9, 0.7, [x0 - 0.95, 3.3, 29.4])
    B.block(LOOK.plain, '#c89a3a', 0.07, 0.36, 0.42, [x0 - 0.95, 3.3, 29.4])
  }

  // ---- The churchyard: rows of headstones, the old ones leaning, flowers on some, the one fallen over; the mausoleum;
  // the lych gate from the abbey
  {
    const c = room('Cemetery'), [cx, cz] = mid(c), keepOut = [...m.stations, ...m.fixes, ...m.screens, ...m.vents]
    const grave = (x: number, z: number, k: number) => {
      const lean = (rng() - 0.5) * 0.12, turn = (rng() - 0.5) * 0.2, col = pick(['#a29c90', '#b0aa9c', '#968f82', '#bab4a6'])
      if (k < 0.5) B.block(LOOK.stone, col, 0.6, 0.85, 0.12, [x, 0.38, z], turn, lean)
      else if (k < 0.8) {
        B.block(LOOK.stone, col, 0.14, 1.1, 0.14, [x, 0.5, z], turn, lean)
        B.block(LOOK.stone, col, 0.55, 0.13, 0.13, [x, 0.78, z], turn, lean)
      } else {
        B.block(LOOK.stone, col, 0.7, 0.95, 0.16, [x, 0.42, z], turn, lean * 0.5)
        for (const s of [-1, 1]) B.block(LOOK.stone, col, 0.1, 0.16, 1.7, [x + s * 0.36, 0.06, z + 0.95], turn)
        B.block(LOOK.stone, col, 0.82, 0.16, 0.1, [x, 0.06, z + 1.8], turn)
      }
      if (vr() < 0.35) for (let i = 0; i < 4; i++) bloom(x + R(-0.25, 0.25), 0.08, z + 0.3 + R(0, 0.3))
      solid(x, z, 0.75, 0.35, 0.95, turn)
    }
    for (let z = c.z + 2.1; z < c.z + c.d - 1; z += 2.3)
      for (let x = c.x + 1.8; x < c.x + c.w - 1; x += 1.8) { // room to walk between any two
        if (Math.abs(x - cx - 0.6) < 2.1 || Math.abs(z - 61.4) < 1.3) continue // the paths through: north to south, and east to the market
        if (((x - cx) / (c.w / 2 - 1)) ** 2 + ((z - cz) / (c.d / 2 - 1)) ** 2 > 1 || keepOut.some(p => Math.hypot(p.x - x, p.z - z) < 1.8)) continue
        if (rng() < 0.2) continue
        grave(x + (rng() - 0.5) * 0.2, z + (rng() - 0.5) * 0.3, rng())
      }
    B.block(LOOK.stone, '#a29c90', 0.62, 0.12, 0.88, [10.2, 0.06, 59.6], 0.4) // the fallen one
    B.box(LOOK.stone, '#9e9686', -0.2, -0.2, 57.2, 3.2, 0.4, 61.8)
    B.box(LOOK.ivy, '#aaa292', 0, 0.4, 57.5, 3, 3.4, 61.5)
    for (const s of [-1, 1]) B.block(LOOK.stone, '#968e80', 3.6, 0.16, 2.47, [1.5, 3.82, 59.5 + s * 1.05], 0, s * 0.4)
    const tri = new THREE.Shape([new THREE.Vector2(-2, 0), new THREE.Vector2(2, 0), new THREE.Vector2(0, 0.85)])
    for (const gx of [-0.05, 3.05]) B.shape(LOOK.stone, '#aaa292', new THREE.ExtrudeGeometry(tri, { depth: 0.2, bevelEnabled: false }).translate(0, 0, -0.1), gx, 3.4, 59.5, Math.PI / 2)
    for (const z of [58.2, 60.8]) B.shape(LOOK.stone, '#b3ab9b', new THREE.CylinderGeometry(0.16, 0.18, 3.0, 10), 3.5, 1.9, z)
    B.box(LOOK.iron, '#2a2e2a', 3.0, 0.4, 58.9, 3.06, 2.6, 60.1)
    const d = [15 - 18, 53 - 45.6], l = Math.hypot(d[0], d[1]), gy = Math.atan2(d[0] / l, d[1] / l), F = frame(15.35, 52.1, gy)
    for (const uu of [-1.75, 1.75]) for (const v of [-0.6, 0.6]) B.block(LOOK.timber, '#4a3624', 0.2, 2.75, 0.2, F(uu, 1.375, v), gy)
    for (const v of [-0.6, 0.6]) B.block(LOOK.timber, '#4a3624', 3.9, 0.2, 0.18, F(0, 2.75, v), gy)
    for (const s of [-1, 1]) B.block(LOOK.tile, '#8a4a30', 2.0, 0.1, 2.45, F(s * 1.05, 3.2, 0), gy + Math.PI / 2 + (s < 0 ? Math.PI : 0), 0.385)
  }

  // ---- The market: stalls under striped awnings, their counters heaped with apples, pears, cabbages and bread
  const fruit: List = []
  for (const [x, z] of [[56.5, 58.8], [56.5, 65.6], [45.5, 65.4]]) { // the first a walk out from the house behind it
    const yaw = Math.round(Math.atan2(x - mx, z - mz) / (Math.PI / 2)) * (Math.PI / 2), F = frame(x, z, yaw) // its front to the market's middle
    for (const [uu, v, hh] of [[-1.45, -0.75, 2.12], [1.45, -0.75, 2.12], [-1.45, 0.75, 2.36], [1.45, 0.75, 2.36]]) B.block(LOOK.timber, '#5a4632', 0.1, hh, 0.1, F(uu, hh / 2, v), yaw)
    B.block(LOOK.awning, pick(['#c83a32', '#3a6a9a', '#d8a830', '#3a8a5a']), 3.3, 0.04, 1.95, F(0, 2.25, -0.05), yaw, -0.15)
    B.block(LOOK.boards, '#7a5a3a', 3.0, 0.9, 0.7, F(0, 0.45, -0.45), yaw)
    for (let k = 0; k < 4; k++) {
      const p = F(-1.1 + k * 0.72, 0.98, -0.45), col = pick(['#c8302a', '#d8b838', '#6aa83a', '#e07a2a', '#b07848'])
      B.block(LOOK.boards, '#8a6a44', 0.56, 0.14, 0.5, p, yaw)
      for (let i = 0; i < 7; i++) fruit.push({ p: V(p[0] + R(-0.2, 0.2), p[1] + 0.12 + R(0, 0.06), p[2] + R(-0.18, 0.18)), s: V(1, 1, 1).multiplyScalar(R(0.85, 1.15)), c: new THREE.Color(col).multiplyScalar(R(0.85, 1.1)) })
    }
    B.block(LOOK.boards, '#6a5038', 3.0, 1.6, 0.05, F(0, 1.0, 0.78), yaw)
    solid(x, z, 3.2, 1.8, 2.2, yaw)
  }

  // ---- The orchard's hives, along its edge (its apple trees: below, with the other trees)
  for (const [x, z] of [[92.6, 49.6], [93.4, 51.2]]) {
    B.box(LOOK.boards, '#6a5440', x - 0.3, 0, z - 0.3, x + 0.3, 0.3, z + 0.3)
    for (let k = 0; k < 3; k++) B.box(LOOK.boards, '#ece6d8', x - 0.27, 0.3 + k * 0.24, z - 0.27, x + 0.27, 0.52 + k * 0.24, z + 0.27)
    B.block(LOOK.boards, '#8a7a64', 0.72, 0.08, 0.72, [x, 1.06, z], 0, 0.12)
    solid(x, z, 0.65, 0.65, 1.1)
  }

  // ---- The allotments: raised beds of cabbages and lettuces, bean poles, the scarecrow, the shed, a water butt
  const cabbages: List = []
  {
    for (const x of [10, 13, 19, 22]) {
      B.box(LOOK.boards, '#6a5440', x - 0.6, -0.1, 74.8, x + 0.6, 0.2, 80.8)
      B.box(LOOK.earth, '#4a3424', x - 0.52, 0.2, 74.9, x + 0.52, 0.22, 80.7)
      const hue = vr() < 0.5 ? R(0.26, 0.3) : R(0.18, 0.22)
      for (let z = 75.3; z < 80.5; z += 0.6) for (const s of [-1, 1]) cabbages.push({ p: V(x + s * 0.25, 0.25, z + R(-0.08, 0.08)), s: V(1, 0.8, 1).multiplyScalar(R(0.24, 0.32)), r: R(0, 6), c: new THREE.Color().setHSL(hue + R(-0.02, 0.02), 0.5, R(0.16, 0.24)) })
      solid(x, 77.8, 1.2, 6, 0.3)
    }
    for (const x of [13, 19]) {
      for (const [dx, dz] of [[-0.4, -0.4], [0.4, -0.4], [0.4, 0.4], [-0.4, 0.4]]) B.beam(LOOK.timber, '#7a6a50', V(x + dx, 0, 81.6 + dz), V(x, 2.2, 81.6), 0.03)
      solid(x, 81.6, 0.9, 0.9, 2)
    }
    B.block(LOOK.timber, '#5a4630', 0.1, 2.4, 0.1, [20.6, 1.2, 85])
    B.block(LOOK.timber, '#5a4630', 1.6, 0.08, 0.08, [20.6, 1.75, 85])
    B.block(LOOK.canvas, '#7a4a3a', 0.6, 0.8, 0.3, [20.6, 1.4, 85])
    B.shape(LOOK.canvas, '#d8c088', new THREE.SphereGeometry(0.2, 8, 6), 20.6, 2.05, 85)
    B.shape(LOOK.canvas, '#c8a048', new THREE.CylinderGeometry(0.12, 0.34, 0.16, 10), 20.6, 2.26, 85)
    B.box(LOOK.boards, '#4e6a52', 1.6, -0.1, 74.2, 4.8, 2.3, 78.4)
    B.block(LOOK.sheet, '#7a6e5e', 3.8, 0.05, 4.8, [3.2, 2.45, 76.3], 0, 0, -0.12)
    B.box(LOOK.boards, '#3e5a44', 4.8, 0, 75.6, 4.86, 2.0, 76.6)
    B.box(LOOK.glass, '#e4dccb', 4.78, 1.1, 77.2, 4.88, 1.8, 77.9)
    B.shape(LOOK.boards, '#5a4430', new THREE.CylinderGeometry(0.38, 0.34, 0.95, 12), 6.6, 0.475, 73.2)
    solid(6.6, 73.2, 0.8, 0.8, 1)
  }

  // ---- Benches (the lakeside's, looking out over the mere, and along the rooms' walls)
  const bench = (x: number, z: number, yaw: number, y = 0) => {
    const F = frame(x, z, yaw)
    B.block(LOOK.boards, '#7a5a3e', 1.6, 0.06, 0.45, F(0, y + 0.45, 0), yaw)
    B.block(LOOK.boards, '#7a5a3e', 1.6, 0.4, 0.05, F(0, y + 0.75, 0.22), yaw)
    for (const s of [-1, 1]) B.block(LOOK.iron, IRON, 0.06, 0.9, 0.5, F(s * 0.75, y + 0.45, 0), yaw)
    solid(x, z, 1.7, 0.6, 0.9, yaw, y)
  }
  // ---- The lakeside: benches, rowing boats (one drawn up on the bank, two at the jetty)
  {
    bench(50.5, 84.8, Math.PI)
    bench(61.5, 85.2, Math.PI)
    const boat = (x: number, y: number, z: number, yaw: number, col: string) => {
      // half a pipe along z, open side up, its ends drawn in to a bow and a stern; and its inside, facing in
      const hull = new THREE.CylinderGeometry(0.62, 0.62, 3.0, 14, 1, true, Math.PI / 2, Math.PI).rotateZ(Math.PI / 2).rotateY(Math.PI / 2).rotateZ(Math.PI / 2).scale(1, 0.62, 1)
      const pos = hull.getAttribute('position')
      for (let i = 0; i < pos.count; i++) pos.setX(i, pos.getX(i) * (1 - 0.55 * (Math.abs(pos.getZ(i)) / 1.5) ** 2))
      const inside = hull.clone(), ix = inside.index!.array
      for (let i = 0; i < ix.length; i += 3) [ix[i + 1], ix[i + 2]] = [ix[i + 2], ix[i + 1]]
      hull.computeVertexNormals()
      inside.computeVertexNormals()
      B.shape(LOOK.boards, col, mergeGeometries([hull, inside]), x, y + 0.4, z, yaw)
      const F = frame(x, z, yaw)
      for (const v of [-0.7, 0.5]) B.block(LOOK.boards, '#8a6a48', 1.0, 0.05, 0.28, F(0, y + 0.26, v), yaw)
      B.block(LOOK.boards, '#5a4430', 0.05, 0.05, 1.8, F(0.5, y + 0.33, 0), yaw + 0.05)
    }
    boat(66.4, 0, 86.4, Math.PI / 2 + 0.2, '#4a7a9a')
    boat(59.1, -0.55, 91.5, 0.08, '#b84a3a')
    boat(54.9, -0.55, 94.2, -0.05, '#e8e0cc')
    for (const z of [90.5, 94.8]) B.shape(LOOK.timber, '#4a3a2a', new THREE.CylinderGeometry(0.1, 0.1, 0.5, 8), 57.9, 0.2, z)
  }
  // the mere under the jetty's and the boardwalks' boards (the cells under them are theirs, so nothing else draws there)
  const underBoards = new THREE.Mesh(mergeGeometries(m.areas.filter(a => a.path && boarded(a)).map(a => {
    const [[ax, az], [bx, bz]] = a.path!, L = Math.hypot(bx - ax, bz - az)
    return new THREE.PlaneGeometry(L + 1, a.r! * 2 + 1.2).rotateX(-Math.PI / 2).rotateY(Math.atan2(-(bz - az), bx - ax)).translate((ax + bx) / 2, -0.4, (az + bz) / 2)
  })), water)

  // ---- The beacon tower: rings of stone up to its top, a stair of stone wound round it (each step masonry down to the
  // ground, so it's solid all the way round), the beacon's iron basket on top (the telescope is
  // the task's, world.ts)
  {
    const t = room('Lookout'), [cx, cz] = mid(t), top = t.y
    ring(B, LOOK.stone, '#a8a090', cx, cz, 4.7, 4.5, -0.3, top - 0.05, 18, 1.4)
    B.shape(LOOK.stone, '#b4ac9a', new THREE.CylinderGeometry(4.95, 4.55, 0.7, 28), cx, top - 0.4, cz)
    // arrow slits, where the stair doesn't cover them (it climbs from 180° round to -100°)
    for (const [a, y] of [[150, 5], [90, 9.5], [20, 14], [-150, 6], [-150, 12]]) {
      const r = THREE.MathUtils.degToRad(a)
      B.block(LOOK.plain, '#1e1c1a', 0.22, 1.1, 0.4, [cx + Math.cos(r) * 4.62, y, cz + Math.sin(r) * 4.62], -r)
    }
    const dr = THREE.MathUtils.degToRad(200)
    B.block(LOOK.boards, '#4a3626', 0.12, 2.1, 1.0, [cx + Math.cos(dr) * 4.72, 1.05, cz + Math.sin(dr) * 4.72], -dr)
    const path = m.areas.find(a => a.path && a.kind === 'bridge' && a.name === 'Hall')!.path!, steps = 74
    const lens = path.slice(1).map((p, i) => Math.hypot(p[0] - path[i][0], p[1] - path[i][1])), total = lens.reduce((s, l) => s + l, 0)
    for (let k = 0; k < steps; k++) {
      let d = ((k + 1) / steps) * total, i = 0
      while (i < lens.length - 1 && d > lens[i]) (d -= lens[i]), i++
      const f = d / lens[i], p0 = path[i], p1 = path[i + 1]
      const x = p0[0] + (p1[0] - p0[0]) * f, z = p0[1] + (p1[1] - p0[1]) * f, y = p0[2] + (p1[2] - p0[2]) * f - 0.1, a = Math.atan2(z - cz, x - cx)
      if (y < 0.1) continue
      B.block(LOOK.stone, '#a8a090', (total / steps) * 1.35, y + 0.3, 2.55, [cx + Math.cos(a) * 5.7, (y - 0.3) / 2, cz + Math.sin(a) * 5.7], -a + Math.PI / 2)
    }
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2
      B.beam(LOOK.iron, IRON, V(cx + Math.cos(a) * 0.6, top, cz + Math.sin(a) * 0.6), V(cx + Math.cos(a) * 0.3, top + 1.1, cz + Math.sin(a) * 0.3), 0.05)
    }
    B.shape(LOOK.iron, IRON, new THREE.CylinderGeometry(0.5, 0.3, 0.45, 10, 1, true), cx, top + 1.3, cz)
    B.shape(LOOK.earth, '#2a2420', new THREE.CylinderGeometry(0.45, 0.45, 0.05, 10), cx, top + 1.4, cz)
    solid(cx, cz, 1.2, 1.2, 1.6, 0, top)
    B.beam(LOOK.timber, '#6a5a46', V(cx + 3.6, top, cz + 2.6), V(cx + 3.6, top + 6, cz + 2.6), 0.1)
    B.block(LOOK.canvas, '#c83a32', 1.4, 0.8, 0.02, [cx + 4.3, top + 5.5, cz + 2.6])
  }

  // ---- Fires: the inn's hearth, the lime kiln, the beacon on the tower. Lit in the shaders, with the rooms.
  const fires: { light: THREE.PointLight; base: number; flame: THREE.Mesh }[] = []
  const flameMat = new THREE.MeshBasicMaterial({ color: glow(0xff8a30, 3) })
  const fire = (x: number, y: number, z: number, size: number, base: number, range: number) => {
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.22 * size, 0.7 * size, 7).translate(0, 0.35 * size, 0), flameMat)
    flame.position.set(x, y, z)
    flame.userData.noShadow = true
    group.add(flame)
    const light = new THREE.PointLight(0xff8a40, base, range, 1)
    light.position.set(x, y + 0.6, z)
    fires.push({ light, base, flame })
  }
  fire(90.5, 0.05, 25.6, 0.8, 2.5, 6)
  fire(76, 0.05, 2.9, 0.9, 3, 7)
  const beacon = room('Lookout')
  fire(beacon.x + beacon.w / 2, beacon.y + 1.4, beacon.z + beacon.d / 2, 1.5, 3, 9)

  // ---- The rest of the places (vale.ts)
  const crystals: List = [], puffs: [number, number, number, number, number, number][] = []
  vale({ B, vr, R, pick, frame, solid, gap, bush, bloom, bench, ring, fire, glass, crystals, puffs, lit: LIT, dim: DIM, keep: [...m.stations, ...m.fixes, ...m.screens, ...m.vents], groundAt, cell })

  // ---- Props along the rooms' walls (Kit spots: the same for everyone, and solid)
  const KITS: Record<string, string[]> = { Square: ['bench', 'tub'], Market: ['crates', 'sacks', 'baskets'], Quarry: ['blocks', 'crates', 'blocks'], Inn: ['barrels', 'crates'], Watermill: ['sacks', 'millstone'], Windmill: ['sacks', 'hay', 'millstone'], Allotments: ['barrels', 'sacks'], Lakeside: ['bench'], Orchard: ['baskets'], Chapel: ['rubble'], Smithy: ['barrels', 'crates'], Farm: ['hay', 'sacks', 'hay'], Castle: ['rubble', 'barrels'], School: ['crates'] }
  // their footprints (their solids, below), to keep each a walk from everything placed before it (vale.ts's places too)
  const FOOT: Record<string, P> = { crates: [1, 1], barrels: [1.2, 1.2], sacks: [1.9, 0.6], bench: [1.7, 0.6], tub: [1.3, 0.8], baskets: [1.3, 0.8], blocks: [1.3, 1], millstone: [1.5, 0.6], hay: [1.8, 0.6], rubble: [1.2, 1.1] }
  for (const s of spots) {
    const kit = KITS[s.area.name]
    if (!kit) continue
    const kind = kit[Math.floor(rng() * kit.length)], yaw = Math.atan2(s.wall[0], s.wall[1]), base = s.area.y, G = frame(s.x, s.z, yaw), F = (u: number, y: number, v: number) => G(u, base + y, v)
    if (gap(s.x, s.z, ...FOOT[kind], yaw) < 1) continue
    if (kind === 'crates') {
      B.block(LOOK.boards, '#8a7050', 0.8, 0.8, 0.8, F(0, 0.4, 0), yaw + R(-0.2, 0.2))
      if (vr() < 0.5) B.block(LOOK.boards, '#7a6244', 0.6, 0.6, 0.6, F(0.05, 1.1, 0.05), yaw + R(-0.4, 0.4))
      solid(s.x, s.z, 1, 1, 1.4, yaw, base)
    } else if (kind === 'barrels') {
      for (const [uu, v] of [[-0.3, 0.1], [0.32, 0.05], [0, -0.42]].slice(0, 2 + (vr() < 0.5 ? 1 : 0))) B.shape(LOOK.boards, pick(['#6a4a2e', '#7a5636']), new THREE.CylinderGeometry(0.29, 0.29, 0.9, 12), ...F(uu, 0.45, v))
      solid(s.x, s.z, 1.2, 1.2, 0.95, yaw, base)
    } else if (kind === 'sacks') {
      for (let k = 0; k < 5; k++) B.block(LOOK.canvas, '#d8ccac', 0.6, 0.24, 0.38, F(k < 3 ? -0.62 + k * 0.62 : -0.31 + (k - 3) * 0.62, 0.12 + (k < 3 ? 0 : 0.22), 0), yaw + R(-0.1, 0.1))
      solid(s.x, s.z, 1.9, 0.6, 0.6, yaw, base)
    } else if (kind === 'bench') bench(s.x, s.z, yaw, base)
    else if (kind === 'tub' || kind === 'baskets') {
      const n = kind === 'tub' ? 1 : 2
      for (let k = 0; k < n; k++) {
        const p = F(n > 1 ? (k - 0.5) * 0.7 : 0, 0, 0), col = pick(['#c8302a', '#d8b838', '#6aa83a'])
        B.shape(LOOK.boards, kind === 'tub' ? '#6a4e34' : '#a08050', new THREE.CylinderGeometry(0.32, 0.26, 0.4, 10), p[0], p[1] + 0.2, p[2])
        for (let i = 0; i < 7; i++) kind === 'tub' ? bloom(p[0] + R(-0.2, 0.2), p[1] + 0.45, p[2] + R(-0.2, 0.2)) : fruit.push({ p: V(p[0] + R(-0.15, 0.15), p[1] + 0.42, p[2] + R(-0.15, 0.15)), c: new THREE.Color(col) })
      }
      solid(s.x, s.z, 1.3, 0.8, 0.5, yaw, base)
    } else if (kind === 'blocks') {
      B.block(LOOK.stone, pick(['#d8d0bc', '#ccc4ae']), 1.2, 0.8, 0.8, F(0, 0.4, 0), yaw + R(-0.1, 0.1))
      solid(s.x, s.z, 1.3, 1, 0.85, yaw, base)
    } else if (kind === 'millstone') {
      B.shape(LOOK.stone, '#b0a898', new THREE.CylinderGeometry(0.7, 0.7, 0.25, 18).rotateX(Math.PI / 2), ...F(0, 0.68, 0.1), yaw, -0.15)
      solid(s.x, s.z, 1.5, 0.6, 1.4, yaw, base)
    } else if (kind === 'hay') {
      for (const [uu, y] of [[-0.45, 0.3], [0.45, 0.3], [0, 0.9]]) B.block(LOOK.canvas, '#d8c070', 0.85, 0.55, 0.5, F(uu, y, 0), yaw + R(-0.08, 0.08))
      solid(s.x, s.z, 1.8, 0.6, 1.2, yaw, base)
    } else if (kind === 'rubble') {
      for (let k = 0; k < 6; k++) B.block(LOOK.stone, '#a8a090', R(0.25, 0.55), R(0.15, 0.35), R(0.25, 0.55), F(R(-0.5, 0.5), R(0.05, 0.25), R(-0.4, 0.4)), R(0, 3), R(-0.3, 0.3), R(-0.3, 0.3))
      solid(s.x, s.z, 1.2, 1.1, 0.45, yaw, base)
    }
  }

  // Smoke from the inn's chimneys and the kiln, and the spray at the foot of the falls: soft puffs, pale
  const puff = canvasTexture(64, 64, g => {
    const s = g.createRadialGradient(32, 32, 0, 32, 32, 32)
    s.addColorStop(0, 'rgba(255,255,255,1)')
    s.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = s
    g.fillRect(0, 0, 64, 64)
  })
  const smoke: { s: THREE.Sprite; x: number; y: number; z: number; rate: number; phase: number; k: number; rise: number }[] = []
  const smokeMat = new THREE.SpriteMaterial({ map: puff, color: 0xe8e6e0, transparent: true, depthWrite: false, opacity: 0 })
  for (const [x, y, z, k, n, rise] of [[...chimneys[0], 0.7, 5, 1], [...chimneys[2], 0.8, 5, 1], [76, 5.4, 1.1, 1, 6, 1], [52, 0.2, 2.6, 1.2, 6, 0.25], ...puffs]) {
    for (let i = 0; i < n; i++) {
      const s = new THREE.Sprite(smokeMat.clone())
      group.add(s)
      smoke.push({ s, x, y, z, rate: 0.08 / k, phase: i / n, k, rise })
    }
  }

  // ---- Iron lanterns along the village's lanes (by day, out)
  const lantern = (x: number, z: number) => {
    B.shape(LOOK.iron, IRON, new THREE.CylinderGeometry(0.11, 0.17, 0.5, 8), x, 0.25, z)
    B.shape(LOOK.iron, IRON, new THREE.CylinderGeometry(0.05, 0.06, 2.9, 8), x, 1.95, z)
    B.shape(LOOK.iron, IRON, new THREE.CylinderGeometry(0.09, 0.07, 0.12, 8), x, 3.42, z)
    for (const [dx, dz] of [[-0.16, -0.16], [0.16, -0.16], [0.16, 0.16], [-0.16, 0.16]]) B.block(LOOK.iron, IRON, 0.03, 0.5, 0.03, [x + dx, 3.73, z + dz])
    B.shape(LOOK.iron, IRON, new THREE.ConeGeometry(0.28, 0.28, 4), x, 4.12, z, Math.PI / 4)
    glass.push({ p: V(x, 3.73, z), c: DIM })
  }
  for (const a of m.areas) {
    if (a.name !== 'Hall' || !a.path || a.kind) continue
    let next = 4, side = vr() < 0.5 ? 1 : -1
    for (let i = 1; i < a.path.length; i++) {
      const [x0, z0] = a.path[i - 1], [x1, z1] = a.path[i], L = Math.hypot(x1 - x0, z1 - z0)
      for (; next < L; next += 9) {
        const t = next / L, px = x0 + (x1 - x0) * t, pz = z0 + (z1 - z0) * t, nx = -(z1 - z0) / L, nz = (x1 - x0) / L
        if (!village(px, pz)) continue
        for (const s of [side, -side]) {
          const x = px + nx * (a.r! + 0.55) * s, z = pz + nz * (a.r! + 0.55) * s
          const c = cell(Math.floor(x), Math.floor(z))
          if (!c?.hills || c.path || stands(Math.floor(x), Math.floor(z)) === 'house') continue
          lantern(x, z)
          solid(x, z, 0.3, 0.3, 3.5)
          side = -s
          break
        }
      }
      next -= L
    }
  }

  // ---- Trees. Round the gardens and along the field tracks, wherever no house is close: yews in the churchyard,
  // willows along the shore, apples in the orchard; and out past the walls, woods up the hills and along the cliffs'
  // tops. Near trees' trunks are pieces (bark); the woods' are one instanced draw. Crowns are leaf dabs (painted.ts).
  const crowns = { broad: [] as List, pine: [] as List, yew: [] as List, willow: [] as List, apple: [] as List }
  const trunks: List = []
  const tree = (x: number, z: number, kind: keyof typeof crowns, wood = false, y = groundAt(x, z)) => {
    const k = kind === 'apple' ? R(1.1, 1.4) : R(1.6, 2.4)
    const t = kind === 'yew' ? R(1, 1.4) : kind === 'willow' ? R(2.6, 3.4) : kind === 'apple' ? R(1.7, 2.0) : kind === 'pine' ? R(2.2, 3.4) : R(3, 5.5)
    const w = kind === 'willow' ? 1.5 : kind === 'apple' ? 0.75 : k / 2
    if (wood) trunks.push({ p: V(x, y - 0.2, z), s: V(w, t + 0.4, w), r: R(0, 6) })
    else {
      B.shape(LOOK.bark, '#5a4c3e', new THREE.CylinderGeometry(0.15 * w, 0.26 * w, t + 0.4, 7), x, y + t / 2 - 0.2, z, R(0, 6), R(-0.04, 0.04), R(-0.04, 0.04))
      for (let i = 0; kind === 'broad' && i < 2; i++) {
        const a = R(0, 6.3)
        B.beam(LOOK.bark, '#5a4c3e', V(x, y + t * R(0.55, 0.75), z), V(x + Math.cos(a) * k * 0.6, y + t + 0.2, z + Math.sin(a) * k * 0.6), 0.11)
      }
    }
    if (kind === 'yew') crowns.yew.push({ p: V(x, y + t + 0.75 * k, z), s: V(0.6, 0.75, 0.6).multiplyScalar(k), r: R(0, 6), c: new THREE.Color().setHSL(R(0.3, 0.36), 0.38, R(0.11, 0.15)) })
    else if (kind === 'pine') crowns.pine.push({ p: V(x, y + t + 0.96 * k, z), s: V(0.7, 1.1, 0.7).multiplyScalar(k), r: R(0, 6), c: new THREE.Color().setHSL(R(0.33, 0.4), 0.36, R(0.12, 0.17)) })
    else if (kind === 'willow') crowns.willow.push({ p: V(x, y + t + 0.5 * k, z), s: V(1, 0.9, 1).multiplyScalar(k), r: R(0, 6), c: new THREE.Color().setHSL(R(0.18, 0.23), 0.45, R(0.3, 0.36)) })
    else if (kind === 'apple') crowns.apple.push({ p: V(x, y + t + k * 0.45, z), s: V(1, 0.75, 1).multiplyScalar(k), r: R(0, 6), c: new THREE.Color().setHSL(R(0.23, 0.28), 0.5, R(0.26, 0.31)) })
    else crowns.broad.push({ p: V(x, y + t + k * 0.25, z), s: V(1, R(0.6, 0.8), 1).multiplyScalar(k), r: R(0, 6), c: leafy(0.26) })
    if (kind === 'apple')
      for (let i = 0; i < 14; i++) {
        const a = R(0, 6.3), e = R(-0.4, 0.5)
        fruit.push({ p: V(x + Math.cos(a) * k * 0.85 * Math.cos(e), y + t + k * 0.45 + k * 0.6 * Math.sin(e), z + Math.sin(a) * k * 0.85 * Math.cos(e)), c: new THREE.Color(vr() < 0.75 ? '#c8302a' : '#d8b838') })
      }
  }
  {
    const [cx, cz] = mid(room('Cemetery'))
    const lattice = (step: number, f: (x: number, z: number) => void) => {
      for (let z = -margin + 1; z < D + margin - 1; z += step) for (let x = -margin + 1; x < W + margin - 1; x += step) f(x + R(-0.4, 0.4) * step, z + R(-0.4, 0.4) * step)
    }
    // on the field, where the map has them: yews by the churchyard, willows and alders by the water, pines in the woods
    for (const t of plants) {
      if (!t.tree) bush(t.x, groundAt(t.x, t.z) - 0.1, t.z, R(0.9, 1.4))
      else tree(t.x, t.z, Math.hypot(t.x - cx, t.z - cz) < 15 ? 'yew' : t.z > 84 ? 'willow' : t.wood && vr() < (t.x > 110 ? 0.4 : 0.1) ? 'pine' : 'broad')
    }
    // past it, the woods: up the hills to the west, and along the cliffs' tops where they show from below
    lattice(3.3, (x, z) => {
      const i = Math.floor(x), j = Math.floor(z), k = idx(i, j)
      if (k < 0) return
      const c = cell(i, j)
      if (c) {
        if (c.kind !== 'land' || c.y < 12 || c.hills) return
        let edge = 99
        for (let d = 1; d < 14 && edge === 99; d++)
          for (const [di, dj] of [[d, 0], [-d, 0], [0, d], [0, -d]]) {
            const o = cell(i + di, j + dj)
            if (o?.over === undefined && (o?.kind !== 'land' || o.y !== c.y)) edge = d
          }
        if (edge >= 2 && edge <= 12 && vr() < 0.55) tree(x, z, vr() < 0.45 ? 'pine' : 'broad', true, c.y)
        return
      }
      if (away[k] < 2 || vnoise(x * 0.045 + 2, z * 0.045 + 5) + 0.3 * smooth(away[k], 2, 24) < 0.55 || vr() > 0.8) return
      tree(x, z, vr() < 0.3 ? 'pine' : 'broad', true)
    })
    for (const [x, z] of [[45.5, 82.2], [66.8, 79], [44.4, 76.4]]) {
      tree(x, z, 'willow')
      solid(x, z, 0.7, 0.7, 3)
    }
    for (const [x, z] of [[82.6, 50], [86.8, 53.6], [90.8, 51.4], [89.6, 56.6], [81.8, 57.6]]) {
      tree(x, z, 'apple')
      solid(x, z, 0.5, 0.5, 2)
    }
  }
  const wind = { value: 0 }
  const dabs = dabMaterial(wind, SUN, SUNLIGHT)
  const crownLumps = [[0, 0.15, 0, 0.85], [0.7, -0.1, 0.25, 0.6], [-0.55, -0.05, -0.45, 0.62], [-0.2, -0.2, 0.65, 0.5], [0.3, 0.45, -0.35, 0.5]]
  const pineLumps = [[0, -0.7, 0, 0.72], [0, -0.1, 0, 0.6], [0, 0.45, 0, 0.45], [0, 0.9, 0, 0.3], [0, 1.25, 0, 0.16]]
  const yewLumps = [[0, -0.5, 0, 0.75], [0, 0.15, 0, 0.62], [0, 0.7, 0, 0.44], [0, 1.1, 0, 0.26]]
  const willowLumps = [[0, 0.3, 0, 0.8], [0.75, -0.35, 0, 0.55], [-0.75, -0.35, 0, 0.55], [0, -0.35, 0.75, 0.55], [0, -0.35, -0.75, 0.55], [0.5, -0.9, 0.5, 0.4], [-0.5, -0.9, -0.5, 0.4], [-0.5, -0.9, 0.5, 0.4], [0.5, -0.9, -0.5, 0.4]]
  const bushLumps = [[0, 0, 0, 0.72], [0.5, -0.12, 0.3, 0.5], [-0.45, -0.15, 0.1, 0.45]]
  const leaves: [THREE.BufferGeometry, number][] = [[dabCrown(crownLumps, 64), 64], [dabCrown(pineLumps, 52), 52], [dabCrown(yewLumps, 56), 56], [dabCrown(willowLumps, 72), 72], [dabCrown(bushLumps, 26), 26], [dabCrown(crownLumps, 44), 44]]
  // a crown or bush lost in the haze: only its outline shows, so a lump of a few faces stands in for it (kit.ts tiled)
  const lump = new THREE.IcosahedronGeometry(1.15, 0)
  const standIn = new THREE.MeshStandardMaterial({ flatShading: true, roughness: 1 })
  group.add(
    tiled(leaves[0][0], dabs.material, crowns.broad, 20, lump, standIn),
    tiled(leaves[1][0], dabs.material, crowns.pine, 20, lump, standIn),
    tiled(leaves[2][0], dabs.material, crowns.yew),
    tiled(leaves[3][0], dabs.material, crowns.willow),
    tiled(leaves[4][0], dabs.material, [...bushes, ...cabbages], 20, lump, standIn),
    tiled(leaves[5][0], dabs.material, crowns.apple),
    tiled(new THREE.CylinderGeometry(0.15, 0.26, 1, 6).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: 0x4e4236, roughness: 1 }), trunks, 20),
    instances(new THREE.IcosahedronGeometry(0.075, 1), new THREE.MeshStandardMaterial({ roughness: 0.45 }), fruit),
    instances(new THREE.IcosahedronGeometry(0.06, 0), new THREE.MeshLambertMaterial(), blooms),
  )
  // When the fog's in (lights out), foliage past it can't be seen: it moves to layer 1, which only the sun's shadow
  // camera (and the security cameras) look at, so it isn't drawn for you but keeps its shadow; its stand-in shows instead
  // (as the jungle's).
  const hidden: { mesh: THREE.Object3D; far?: THREE.Object3D; x: number; z: number }[] = []
  for (const g of group.children)
    if (g.type === 'Group' && g.children.length && g.children.every(c => (c as THREE.InstancedMesh).isInstancedMesh))
      for (const c of g.children as THREE.InstancedMesh[]) if (c.layers.isEnabled(0)) hidden.push({ mesh: c, far: c.userData.far, x: c.boundingSphere!.center.x, z: c.boundingSphere!.center.z })

  // Lamp glass: the lanterns', the inn's, and every house's by its door
  for (const p of doorLamps) glass.push({ p, s: V(0.5, 0.45, 0.5), c: DIM })
  const lit = instances(new THREE.BoxGeometry(0.3, 0.46, 0.3), new THREE.MeshBasicMaterial({ color: 0xffffff }), glass)
  if (solids.length) {
    const s = new THREE.Mesh(mergeGeometries(solids), new THREE.MeshBasicMaterial())
    s.visible = false
    colliders.add(s)
  }
  group.add(instances(new THREE.ConeGeometry(0.16, 1, 5).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ color: 0xffffff }), crystals), ...B.meshes(pieces, 16), sails, wheel, bunting, underBoards, lit, new THREE.HemisphereLight(0xb4cce4, 0x5e6a40, 1.6))

  // ---- Meadow grass over all the open ground and the cliffs' tops, the gardens, the churchyard, the orchard and the
  // lakeside; tufts along the tracks and in the paved rooms' corners; reeds along the shore. Kept clear round the table,
  // consoles, vents and props.
  const grass = (() => {
    const keep = [[m.spawn.x, m.spawn.z, 2.6], ...[...m.stations, ...m.fixes, ...m.screens, ...m.vents].map(s => [s.x, s.z, 1]), ...spots.map(s => [s.x, s.z, 1.1]), ...fires.map(f => [f.light.position.x, f.light.position.z, 1.3])]
    const toLine = (a: Area, x: number, z: number) => {
      let best = Infinity
      for (let i = 1; i < a.path!.length; i++) {
        const [ax, az] = a.path![i - 1], [bx, bz] = a.path![i], dx = bx - ax, dz = bz - az
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)))
        best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t))
      }
      return best
    }
    const around = (x: number, z: number, r: number, test: (x: number, z: number) => boolean) => [[r, 0], [-r, 0], [0, r], [0, -r]].some(([dx, dz]) => test(x + dx, z + dz))
    const line = (x: number, z: number) => x > 123 && x < 164 && z > 63.2 && z < 66.6 // the railway
    const wet = (x: number, z: number) => cell(Math.floor(x), Math.floor(z))?.kind === 'water'
    const floorAt = (x: number, z: number) => at(Math.floor(x), Math.floor(z))
    return meadow({
      tall(x, z) {
        const i = Math.floor(x), j = Math.floor(z), c = cell(i, j)
        if (!c) return around(x, z, 1.4, wet) ? 1.9 : 1
        if (c.hills && !c.path) {
          // the field: longer in patches, worn thin in the woods' shade, reeds by the water; none under the train or where you work
          if (around(x, z, 1.1, wet)) return 1.7
          if (!keep.every(([kx, kz, r]) => Math.hypot(x - kx, z - kz) > r) || line(x, z)) return 0
          return (0.5 + 0.6 * vnoise(x * 0.13 + 4, z * 0.13 + 8)) * (stands(i, j) === 'wall' ? 1.4 : 1)
        }
        if (c.kind === 'land') return c.y > 12 ? 0.9 : c.y > 1 ? 0.5 : line(x, z) ? 0 : 0.6
        const a = floorAt(x, z)
        if (!a || a.kind || a.name === 'Station' || !keep.every(([kx, kz, r]) => Math.hypot(x - kx, z - kz) > r)) return 0
        if (a.name === 'Lakeside' || a.name === 'Orchard' || a.name === 'Island') return 0.8
        if (a.name === 'Cemetery' || a.name === 'Stones') return 0.4 // mown, or grazed
        if (a.name === 'Woods') return around(x, z, 1.3, (x, z) => !floorAt(x, z) || floorAt(x, z)!.kind === 'field') ? 0.5 : 0
        if (a.path) return 1.1 * smooth(toLine(a, x, z), a.r! * 0.55, a.r! * 0.98)
        return around(x, z, 0.9, (x, z) => !floorAt(x, z) || floorAt(x, z)!.kind === 'field') ? 0.5 : 0
      },
      floor: groundAt,
      box: [-30, -30, W + 30, D + 30],
      colors: [0xf06a9a, 0xfaf6ee, 0xf6d24a, 0xb48ae8, 0xf05a4a],
      greens: [new THREE.Color().setHSL(0.27, 0.55, 0.2), new THREE.Color().setHSL(0.22, 0.58, 0.27), new THREE.Color().setHSL(0.17, 0.4, 0.3)],
    })
  })()
  group.add(grass.group)
  group.traverse(o => (o as THREE.Mesh).material === dabs.material && (o.customDepthMaterial = dabs.depth))

  // The sun, low and warm, kept far off where the sky has it
  const sun = new THREE.Sprite(new THREE.SpriteMaterial({ map: puff, color: glow(0xfff0d0, 3), fog: false, depthWrite: false, blending: THREE.AdditiveBlending }))
  sun.scale.setScalar(9)
  sun.userData.noShadow = true
  group.add(sun)

  // The meeting table: the green's fountain, water in its basin, the bell-push on a pedestal in the middle
  const table = (x: number, y: number, z: number): THREE.Mesh[] => {
    const T = new Builder()
    T.shape(LOOK.stone, '#aaa290', new THREE.CylinderGeometry(1.15, 1.22, 0.5, 8), x, y + 0.25, z, Math.PI / 8)
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + Math.PI / 8
      T.block(LOOK.stone, '#b8b09e', 0.95, 0.2, 0.24, [x + Math.cos(a) * 1.12, y + 0.6, z + Math.sin(a) * 1.12], -a + Math.PI / 2)
    }
    T.shape(LOOK.stone, '#b3ab9b', new THREE.CylinderGeometry(0.26, 0.34, 0.36, 8), x, y + 0.68, z)
    T.shape(LOOK.iron, '#8a6a2a', new THREE.CylinderGeometry(0.3, 0.3, 0.06, 16), x, y + 0.84, z)
    const pool = new THREE.Mesh(new THREE.CircleGeometry(1.0, 16).rotateX(-Math.PI / 2).translate(x, y + 0.53, z), water)
    const button = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 0.12, 24).translate(x, y + 0.93, z), new THREE.MeshBasicMaterial({ color: glow(0xff1030, 1.2) }))
    button.userData.button = true
    return [...T.meshes(pieces), pool, button]
  }

  // The balloon everyone came in by, drifting to and fro high over the mere, from the south-west round to the south-east
  const aloft = balloon(backdrop, SUN, SUNLIGHT, (t, p) => {
    const a = 1.35 + 0.75 * Math.sin(t / 140)
    return p.set(52 + Math.cos(a) * 190, 84 + 5 * Math.sin(t / 37), 42 + Math.sin(a) * 190)
  })
  group.add(aloft.group)

  let lamps: ReturnType<typeof paintLights> | undefined
  const mereAt = { x: 0, z: 87 }, townFallsAt = { x: 52, z: 3 }
  return {
    sky: parseInt(FOG.slice(1), 16),
    mist: 0x9aa6a8, // lights out: a thick white fog rolls in off the mere
    clear: 0.65, // no haze anywhere in the valley (`sight` in shared/maps.ts), but when the fog rolls in
    backdrop,
    moon: { color: 0xffefd8, intensity: 3, dir: SUN.toArray() as [number, number, number] }, // the sun
    floor: a => (a.kind === 'field' ? turf : boarded(a) ? deck : a.kind === 'bridge' ? paving : a.over !== undefined ? FLOORS.Grotto : a.name === 'Hall' ? (village(...mid(a)) ? cobbles : track) : FLOORS[a.name] ?? cobbles),
    ground: turf,
    water,
    side: top => (top.water ? fall : top.area?.kind === 'bridge' ? null : top.lintel && FRONTS[top.room?.name ?? ''] ? FRONTS[top.room!.name] : top.cave || top.lintel ? (top.room?.name === 'Smithy' ? sooty : top.room?.over !== undefined ? damp : limewash) : top.area?.kind === 'land' ? (top.y < 10 && !top.area.oval ? cut : cliff) : top.area?.name === 'Station' ? paving : bank),
    roof: a => (a.over !== undefined ? FLOORS.Grotto : ceiling),
    metal: lookMaterial(LOOK.iron, '#3e4a40', { metalness: 0.35 }),
    hatch: new THREE.MeshStandardMaterial({ map: slats('#5a5448', '#14120e'), roughness: 0.6, metalness: 0.4 }), // drain grates
    table,
    light: 3, // by day the rooms' lamps only warm them a little
    relief,
    shade: (world, lights) => void (lamps = paintLights(world, [...lights, ...fires.map(f => f.light)], SUN, new THREE.Color(1.3, 1.1, 0.85), LOW_AIR)),
    post: { glow: 1, shafts: 0.35, sun: SUN },
    balloon: aloft,
    detail(level) {
      grass.detail(level)
      for (const [geo, n] of leaves) geo.setDrawRange(0, Math.round(n * [1, 0.5, 0.33][level]) * 6)
      dabs.uniforms.leafScale.value = [1, 1.3, 1.5][level]
    },
    update(t, eye, look) {
      const reach = ((group.parent as THREE.Scene | null)?.fog as THREE.Fog | undefined)?.far ?? 100
      for (const { mesh, far, x, z } of hidden) {
        const close = Math.hypot(x - eye.x, z - eye.z) < reach + 16
        mesh.layers.set(close ? 0 : 1)
        far?.layers.set(close ? 2 : 0)
      }
      grass.update(t, eye, look, reach)
      wind.value = t
      townUniforms.tTime.value = t
      ripples.offset.set(t * 0.006, -t * 0.009)
      streaks.offset.y = t * 0.9
      sails.rotation.z = -t * 0.45
      wheel.rotation.x = t * 0.8
      for (let i = 0; i < fires.length; i++) {
        const f = fires[i], k = 1 + Math.sin(t * 9 + i * 2) * 0.12 + Math.sin(t * 23 + i) * 0.08
        f.light.intensity = f.base * k
        f.flame.scale.set(1, k * (1 + Math.sin(t * 17 + i * 5) * 0.15), 1)
      }
      for (const p of smoke) {
        const q = (t * p.rate + p.phase) % 1
        p.s.position.set(p.x + q * 3 * p.k, p.y + q * 6 * p.k * p.rise, p.z + q * 2 * p.k)
        p.s.scale.setScalar((0.8 + q * 3.5) * p.k)
        p.s.material.opacity = 0.32 * (1 - q) * Math.min(1, q * 6)
      }
      lamps?.update()
      sun.position.copy(SUN).multiplyScalar(90).add(eye)
      aloft.update(t, eye)
      // the waves on the mere's shore, and the falls
      mereAt.x = eye.x
      mereAt.z = Math.max(87, eye.z)
      nature(Math.max(0, 1 - Math.max(0, 87 - eye.z) / 14), Math.max(0, 1 - Math.hypot(eye.x - 52, eye.z - 3) / 26), mereAt, townFallsAt)
    },
  }
}

// A round tower of stone in rings of blocks, each ring half a block round from the last so the joints break: r0 at its
// foot, r1 at its top, from y0 to y1, `n` blocks round, each ring `ringH` tall; a core inside so no gap shows.
function ring(b: Builder, look: number, col: Col, x: number, z: number, r0: number, r1: number, y0: number, y1: number, n: number, ringH: number) {
  const rings = Math.max(1, Math.round((y1 - y0) / ringH)), hh = (y1 - y0) / rings, t = 0.6
  for (let k = 0; k < rings; k++) {
    const y = y0 + (k + 0.5) * hh, r = r0 + ((r1 - r0) * (k + 0.5)) / rings
    for (let i = 0; i < n; i++) {
      const a = ((i + 0.5 * (k % 2)) / n) * Math.PI * 2
      b.block(look, col, 2 * r * Math.tan(Math.PI / n) + 0.04, hh, t, [x + Math.cos(a) * (r - t / 2), y, z + Math.sin(a) * (r - t / 2)], -a + Math.PI / 2)
    }
  }
  b.shape(look, col, new THREE.CylinderGeometry(r1 - 0.3, r0 - 0.3, y1 - y0, n), x, (y0 + y1) / 2, z)
}

// The town's sky (kit.ts skybox: vec3 sky(vec3 d), linear, d a unit direction, y up), a summer morning's after spacify's
// dome (Small Magic's sky): deep blue overhead paling to the horizon, warm round the low sun; heaped clouds with level
// bottoms, painted in three tones, lit toward the sun, blue underneath. Round the horizon the land far off, each layer
// paler and bluer than the one in front: mountains (snow on the highest), limestone scarps and downs, woods; their
// outlines are noise of the bearing only. Every layer fades at its foot into the valley's haze (the fog's colour),
// which is where the real land beyond your sight meets it, and below eye level the haze deepens as the fog's does.
const TOWN_SKY = /* glsl */ `
  uniform vec3 sun, airLow, haze;
  float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
  float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * n2(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }
  float n1(float x) { float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(h2(vec2(i, 0.37)), h2(vec2(i + 1.0, 0.37)), f); }
  float ridge(float x, int oct) { float s = 0.0, a = 0.5; for (int i = 0; i < 6; i++) { if (i >= oct) break; s += a * n1(x); x = x * 2.1 + 3.7; a *= 0.5; } return s; }
  vec3 lin(vec3 c) { return pow(c, vec3(2.2)); }
  float cloud(vec3 d) {
    if (d.y <= 0.0) return 0.0;
    vec2 p = d.xz / (d.y + 0.2) * 1.35 + vec2(4.0, 1.5);
    float m = fbm(p * 0.62 + 3.0);
    if (m < 0.316) return 0.0;
    m += 0.22 * fbm(p * 2.4);
    return smoothstep(0.53, 0.7, m) * smoothstep(0.0, 0.07, d.y);
  }
  vec3 sky(vec3 d) {
    float up = clamp(d.y, -1.0, 1.0), el = asin(up), az = atan(d.z, d.x + 1e-7);
    float toSun = max(dot(d, sun), 0.0), a = acos(clamp(dot(d, sun), -1.0, 1.0));
    float sunSide = 0.5 + 0.5 * cos(az - atan(sun.z, sun.x));
    vec3 warm = lin(vec3(1.0, 0.9, 0.74));
    vec3 c = mix(haze, lin(vec3(0.24, 0.48, 0.84)), pow(max(up, 0.0), 0.6));
    c = mix(c, warm * 1.05, pow(toSun, 5.0) * 0.4);
    c += warm * (0.7 * smoothstep(0.1, 0.0, a) + 0.22 * pow(max(1.0 - a / 1.1, 0.0), 2.5));
    float cl = cloud(d);
    if (cl > 0.0) {
      vec3 toS = sun - d * dot(sun, d);
      toS /= max(length(toS), 1e-4);
      float c2 = cloud(normalize(d + toS * 0.045)), c3 = cloud(normalize(d - vec3(0.0, 0.05, 0.0)));
      float light = clamp((cl - c2) * 2.2 + 0.55, 0.0, 1.0), under = clamp((c3 - cl) * 1.5 + 0.2, 0.0, 1.0);
      vec3 shade = lin(vec3(0.6, 0.67, 0.82)), body = lin(vec3(0.95, 0.9, 0.92)), lit = lin(vec3(1.0, 0.98, 0.94)) * 1.12;
      vec3 cc = mix(shade, body, smoothstep(0.15, 0.5, light));
      cc = mix(cc, lit, smoothstep(0.5, 0.85, light));
      cc = mix(cc, shade * 0.92, under * 0.5);
      cc += warm * 0.35 * pow(toSun, 8.0);
      c = mix(c, cc, cl * 0.96);
    }
    c = mix(c, lin(vec3(1.0, 0.98, 0.92)) * 1.5, smoothstep(0.036, 0.03, a)); // the sun's disc
    // the land far off: mountains, scarps and downs, woods
    float mtn = 0.02 + 0.19 * pow(ridge(az * 1.6 + 11.0, 6), 2.0) * (0.4 + 0.6 * n1(az * 0.8 + 2.0));
    float scarp = 0.03 + 0.05 * smoothstep(0.42, 0.5, n1(az * 2.6 + 5.0)) + 0.008 * ridge(az * 30.0, 3);
    float dwn = 0.014 + 0.045 * ridge(az * 4.0 + 3.0, 4);
    float wod = 0.008 + 0.02 * ridge(az * 9.0 + 7.0, 3) + 0.004 * n1(az * 160.0);
    if (el < mtn) {
      float k = (mtn - el) / max(mtn, 1e-3), sh = 0.5 + 0.5 * sin(az * 23.0 + ridge(az * 6.0, 3) * 9.0);
      vec3 m = mix(lin(vec3(0.42, 0.5, 0.66)), lin(vec3(0.72, 0.76, 0.86)), sh * sunSide);
      m = mix(m, lin(vec3(0.96, 0.97, 1.0)), smoothstep(0.78, 0.92, 1.0 - k) * step(0.09, mtn)); // snow on the peaks
      c = mix(m, haze, 0.5 + 0.3 * k);
    }
    if (el < scarp) {
      vec3 s = mix(lin(vec3(0.62, 0.62, 0.6)), lin(vec3(0.86, 0.82, 0.72)), sunSide) * (0.85 + 0.15 * n1(az * 40.0));
      c = mix(s, haze, 0.38 + 0.4 * (1.0 - el / scarp));
    }
    if (el < dwn) c = mix(mix(lin(vec3(0.3, 0.46, 0.3)), lin(vec3(0.5, 0.62, 0.36)), sunSide * 0.7), haze, 0.45 + 0.4 * (1.0 - el / dwn));
    if (el < wod) c = mix(lin(vec3(0.16, 0.3, 0.2)) * (0.8 + 0.4 * n1(az * 300.0)), haze, 0.5 + 0.5 * (1.0 - el / wod));
    if (up < 0.0) c = haze;
    return c * mix(airLow, vec3(1.0), smoothstep(-0.25, 0.05, up));
  }`
