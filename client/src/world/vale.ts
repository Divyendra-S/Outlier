import * as THREE from 'three'
import type { Area } from '../../../shared/maps'
import { CAVE_H, glow, type instances } from './kit'
import { LOOK, type Builder } from './pieces'

// The rest of Hollowmere's places (town.ts has the old ones): the stone circle on its hill, the school, the smithy; and
// in the next vale the farm, the railway halt with its train in, the castle on its crag, the grotto under the crag
// between, the charcoal burners' camp in the woods, and the island in the mere. All of it goes into the village's one
// material (its Builder); what moves, glows or smokes goes into town.ts's lists.

type XYZ = [number, number, number]
type List = Parameters<typeof instances>[2]
type Col = THREE.ColorRepresentation
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
const IRON = '#2a2c2c', BRASS = '#b08a3a', GREEN = '#2f6a48', RED = '#a83228'

export function vale(o: {
  B: Builder
  vr: () => number // seeded: the same on every screen
  R: (a: number, b: number) => number
  pick: <T>(a: readonly T[]) => T
  frame: (x: number, z: number, yaw: number) => (u: number, y: number, v: number) => XYZ
  solid: (x: number, z: number, w: number, d: number, h: number, yaw?: number, y?: number) => void
  gap: (x: number, z: number, w: number, d: number, yaw?: number) => number // how far a footprint would stand from the nearest solid so far
  bush: (x: number, y: number, z: number, k: number) => void
  bloom: (x: number, y: number, z: number, col?: string) => void
  bench: (x: number, z: number, yaw: number) => void
  ring: (b: Builder, look: number, col: Col, x: number, z: number, r0: number, r1: number, y0: number, y1: number, n: number, ringH: number) => void
  fire: (x: number, y: number, z: number, size: number, base: number, range: number) => void
  glass: List // lamp glass
  crystals: List // cones that glow
  puffs: [x: number, y: number, z: number, size: number, n: number, rise: number][] // smoke
  lit: THREE.Color // a lamp that's on
  dim: THREE.Color // and one that isn't
  keep: { x: number; z: number }[] // tasks and vents, to stay clear of
  groundAt: (x: number, z: number) => number
  cell: (i: number, j: number) => Area | undefined
}) {
  const { B, vr, R, pick, frame, solid, bush, bloom, bench, ring, fire, glass, crystals, puffs, keep, groundAt } = o
  const clear = (x: number, z: number, r: number) => keep.every(p => Math.hypot(p.x - x, p.z - z) > r)
  const cyl = (look: number, col: Col, r0: number, r1: number, hh: number, x: number, y: number, z: number, n = 10) => B.shape(look, col, new THREE.CylinderGeometry(r1, r0, hh, n), x, y + hh / 2, z) // standing on y
  const drum = (look: number, col: Col, r: number, len: number, x: number, y: number, z: number, n = 16) => B.shape(look, col, new THREE.CylinderGeometry(r, r, len, n).rotateZ(Math.PI / 2), x, y, z) // lying along x
  const rock = (col: Col, k: number, x: number, y: number, z: number, flat = 0.7) => B.shape(LOOK.rock, col, new THREE.DodecahedronGeometry(k, 0).scale(1, flat, 1), x, y, z, R(0, 6), R(-0.2, 0.2))
  // a vault: half a cylinder along x, from x0 to x1, `half` wide each side, `rise` high
  const vault = (look: number, col: Col, x0: number, x1: number, y: number, z: number, half: number, rise: number) =>
    B.shape(look, col, new THREE.CylinderGeometry(1, 1, x1 - x0, 14, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).scale(1, rise, half), (x0 + x1) / 2, y, z)
  // a gabled roof over a box from (x0, z0) to (x1, z1), its eaves at y, its ridge along x, and the gables under it
  const gabled = (x0: number, z0: number, x1: number, z1: number, y: number, pitch: number, tiles: string, look: number, gable: string) => {
    const zc = (z0 + z1) / 2, half = (z1 - z0) / 2 + 0.4, rise = half * Math.tan(pitch), L = half / Math.cos(pitch)
    for (const s of [-1, 1]) B.block(LOOK.tile, tiles, x1 - x0 + 0.8, 0.16, L, [(x0 + x1) / 2, y + rise / 2, zc + (s * half) / 2], s < 0 ? Math.PI : 0, pitch)
    const tri = new THREE.Shape([new THREE.Vector2(-(z1 - z0) / 2, 0), new THREE.Vector2((z1 - z0) / 2, 0), new THREE.Vector2(0, rise - 0.25)])
    for (const gx of [x0 + 0.1, x1 - 0.1]) B.shape(look, gable, new THREE.ExtrudeGeometry(tri, { depth: 0.2, bevelEnabled: false }).translate(0, 0, -0.1), gx, y, zc, Math.PI / 2)
    return y + rise
  }
  const post = (x: number, z: number, y = 0) => {
    cyl(LOOK.iron, IRON, 0.16, 0.11, 0.4, x, y, z, 8)
    cyl(LOOK.iron, IRON, 0.05, 0.045, 2.7, x, y + 0.4, z, 8)
    B.block(LOOK.iron, IRON, 0.4, 0.06, 0.4, [x, y + 3.6, z])
    glass.push({ p: V(x, y + 3.35, z), s: V(0.8, 0.8, 0.8), c: o.dim })
    solid(x, z, 0.3, 0.3, 3, 0, y)
  }

  // a rough-hewn stone, w × h × t, narrower at its top by `taper`: a box with every corner knocked about, its facets flat
  const slab = (w: number, hh: number, t: number, taper = 1) => {
    const g = new THREE.BoxGeometry(w, hh, t, 2, Math.max(1, Math.round(hh / 0.8)), 1), p = g.getAttribute('position'), off = new Map<string, number[]>()
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), key = `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`
      const d = off.get(key) ?? off.set(key, [R(-0.1, 0.1), R(-0.08, 0.08), R(-0.1, 0.1)]).get(key)!, k = 1 + (taper - 1) * (y / hh + 0.5)
      p.setXYZ(i, x * k + d[0], y + d[1], z * k + d[2])
    }
    const flat = g.toNonIndexed()
    flat.computeVertexNormals()
    return flat
  }

  // ---- The stone circle: nine great stones in a ring on the hill, two of them still with their lintel; the fallen one; a
  // slab in the middle
  {
    const cx = 32, cz = 22, y = 2, at = (deg: number, r: number) => [cx + r * Math.cos((deg * Math.PI) / 180), cz + r * Math.sin((deg * Math.PI) / 180)]
    const stone = (x: number, z: number, hh: number, yaw: number, w = 1.15) => {
      B.shape(LOOK.rock, pick(['#b4ae9e', '#beb8a8', '#a8a294']), slab(1.15 * w, hh, 0.72, 0.7), x, y + hh / 2 - 0.25, z, yaw, R(-0.06, 0.06), R(-0.07, 0.07))
      solid(x, z, 1.15 * w + 0.15, 0.85, hh, yaw, y)
    }
    for (let k = 0; k < 10; k++) {
      const a = k * 36 + 10, [x, z] = at(a, 4.9)
      if (clear(x, z, 1.5)) stone(x, z, R(2.3, 3.4), Math.PI / 2 - (a * Math.PI) / 180)
    }
    // the trilithon: two tall ones, a third across them, wide enough apart to walk through
    const T = frame(...(at(0, 2.4) as [number, number]), Math.PI / 2)
    for (const u of [-1.25, 1.25]) {
      const p = T(u, 0, 0)
      stone(p[0], p[2], 3.5, Math.PI / 2, 0.95)
    }
    B.shape(LOOK.rock, '#b4ae9e', slab(3.9, 0.6, 0.9), ...T(0, y + 3.45, 0), Math.PI / 2, 0.02, 0.015)
    B.shape(LOOK.rock, '#beb8a8', slab(2.8, 0.55, 1.1), 29.2, y + 0.18, 26.1, 0.35, 0.06) // the fallen one
    solid(29.2, 26.1, 2.6, 0.9, 0.6, 0.35, y)
    B.shape(LOOK.rock, '#b4ae9e', slab(2, 0.5, 1.2), cx - 1.4, y + 0.2, cz, 0.5) // the slab
    solid(cx - 1.4, cz, 1.9, 1.1, 0.5, 0.5, y)
    for (let k = 0; k < 16; k++) {
      const [x, z] = at(R(0, 360), R(3.2, 5.6))
      bloom(x, y + 0.12, z)
    }
  }

  // ---- The school: rows of desks, a blackboard with the day's sums on it, the stove; a bell over the roof
  {
    B.box(LOOK.timber, '#5a4632', 73.5, 0.95, 42.02, 77.5, 2.6, 42.1)
    B.box(LOOK.plain, '#222c28', 73.6, 1.05, 42.1, 77.4, 2.5, 42.13)
    for (let r = 0; r < 4; r++) for (let x = 73.9, w = 0; x < 76.8; x += w + 0.12) (w = R(0.12, 0.5)), B.box(LOOK.plain, '#d8d8d0', x, 2.25 - r * 0.3, 42.13, x + w, 2.29 - r * 0.3, 42.14)
    B.box(LOOK.boards, '#6e4e34', 74.6, 0.72, 43.6, 76.4, 0.8, 44.3) // the teacher's
    for (const x of [74.65, 76.05]) B.box(LOOK.boards, '#5a3e28', x, 0, 43.65, x + 0.3, 0.72, 44.25)
    B.block(LOOK.canvas, '#8a3a32', 0.3, 0.06, 0.22, [75.1, 0.84, 43.95], 0.3)
    B.shape(LOOK.plain, RED, new THREE.SphereGeometry(0.06, 8, 6), 76, 0.86, 43.9) // an apple
    solid(75.5, 43.95, 1.8, 0.7, 0.85)
    for (const z of [45.4, 47.6]) // a walk between the rows, and between the desks
      for (const x of [71.8, 74.2, 76.6]) {
        B.block(LOOK.boards, '#8a6444', 1.3, 0.05, 0.46, [x, 0.72, z], 0, 0.12)
        B.box(LOOK.boards, '#6e4e34', x - 0.6, 0.36, z + 0.45, x + 0.6, 0.41, z + 0.7)
        for (const s of [-0.58, 0.54]) B.box(LOOK.iron, IRON, x + s, 0, z - 0.2, x + s + 0.04, 0.7, z + 0.2), B.box(LOOK.iron, IRON, x + s, 0, z + 0.5, x + s + 0.04, 0.36, z + 0.65)
        if (vr() < 0.7) B.block(LOOK.plain, '#30363a', 0.24, 0.015, 0.18, [x + R(-0.3, 0.3), 0.77, z], R(-0.3, 0.3), 0.12)
        solid(x, z + 0.2, 1.3, 1, 0.8)
      }
    cyl(LOOK.iron, '#2e3030', 0.28, 0.26, 0.95, 70.2, 0.1, 43.1, 12)
    cyl(LOOK.iron, '#2e3030', 0.08, 0.08, CAVE_H - 1, 70.2, 1, 43.1, 8)
    solid(70.2, 43.1, 0.6, 0.6, 1.2)
    for (const y of [0.3, 0.8, 1.3, 1.8]) B.box(LOOK.boards, '#6e4e34', 78.5, y, 43, 78.95, y + 0.05, 45.4)
    for (const y of [0.35, 0.85, 1.35]) for (let z = 43.1, t = 0; z < 45.2; z += t + 0.01) (t = R(0.05, 0.11)), B.box(LOOK.plain, pick(['#7a2e2a', '#2e4a6a', '#3a5a3a', '#a8863a', '#5a3a5a']), 78.6, y, z, 78.85, y + R(0.24, 0.34), z + t)
    solid(78.75, 44.2, 0.5, 2.5, 2)
    glass.push({ p: V(72, 2.9, 46), s: V(0.6, 0.5, 0.6), c: o.lit }, { p: V(76, 2.9, 46), s: V(0.6, 0.5, 0.6), c: o.lit })
    // the bell, in its cote on the ridge
    const y = 10.2, x = 70.4, z = 46
    for (const [dx, dz] of [[-0.42, -0.42], [0.42, -0.42], [0.42, 0.42], [-0.42, 0.42]]) B.block(LOOK.timber, '#e4dccb', 0.14, 1.6, 0.14, [x + dx, y + 0.5, z + dz])
    B.block(LOOK.boards, '#d8d0be', 1.1, 0.5, 1.1, [x, y - 0.1, z])
    B.shape(LOOK.tile, '#5a6068', new THREE.ConeGeometry(0.95, 1.1, 4), x, y + 1.85, z, Math.PI / 4)
    B.shape(LOOK.plain, BRASS, new THREE.CylinderGeometry(0.12, 0.3, 0.42, 12), x, y + 0.85, z)
  }

  // ---- The smithy: the forge under its hood, the anvil, the quenching trough, tools and horseshoes on the wall
  {
    B.box(LOOK.brick, '#8a4e3c', 74.3, 0, 68, 76.7, 0.85, 69.7)
    B.box(LOOK.stone, '#6a645a', 74.2, 0.85, 68, 76.8, 0.95, 69.8)
    B.box(LOOK.soot, '#1a1512', 74.8, 0.95, 68.3, 76.2, 1.02, 69.4)
    for (let k = 0; k < 14; k++) B.shape(LOOK.soot, '#201a16', new THREE.DodecahedronGeometry(R(0.06, 0.12), 0), 75.5 + R(-0.55, 0.55), 1.05, 68.85 + R(-0.4, 0.4))
    B.shape(LOOK.brick, '#7e4636', new THREE.CylinderGeometry(0.5, 1.6, 1.4, 4, 1).rotateY(Math.PI / 4).scale(0.95, 1, 0.75), 75.5, CAVE_H - 0.7, 68.95) // the hood
    solid(75.5, 68.9, 2.5, 1.8, 3)
    fire(75.5, 0.98, 68.85, 0.7, 4, 8)
    cyl(LOOK.bark, '#5a4632', 0.34, 0.3, 0.55, 73, 0, 71.6, 10) // the anvil on its block
    B.box(LOOK.iron, '#4a4c4e', 72.8, 0.55, 71.45, 73.2, 0.68, 71.75)
    B.box(LOOK.iron, '#56585a', 72.65, 0.68, 71.48, 73.25, 0.86, 71.72)
    B.shape(LOOK.iron, '#56585a', new THREE.ConeGeometry(0.1, 0.4, 8).rotateZ(Math.PI / 2), 72.48, 0.79, 71.6)
    B.block(LOOK.timber, '#8a6a48', 0.5, 0.04, 0.04, [73.05, 0.9, 71.6], 0.6)
    B.block(LOOK.iron, '#3a3c3e', 0.1, 0.1, 0.2, [72.88, 0.92, 71.72], 0.6)
    solid(73, 71.6, 0.9, 0.7, 0.95)
    B.box(LOOK.stone, '#7e776a', 75, 0, 71.2, 76.6, 0.6, 71.9) // the trough
    B.box(LOOK.plain, '#1e3436', 75.1, 0.5, 71.3, 76.5, 0.61, 71.8)
    solid(75.8, 71.55, 1.6, 0.7, 0.65)
    B.box(LOOK.boards, '#6a4a30', 74.2, 0.85, 75.2, 77.4, 0.93, 75.95) // the bench
    for (const x of [74.3, 77.2]) B.box(LOOK.timber, '#4a3626', x, 0, 75.3, x + 0.12, 0.85, 75.9)
    solid(75.8, 75.6, 3.2, 0.8, 1)
    B.box(LOOK.timber, '#4a3626', 69, 1.85, 68.02, 71.6, 1.97, 68.12) // tools, hung up
    for (let k = 0; k < 8; k++) {
      const x = 69.2 + k * 0.31, l = R(0.5, 0.85)
      B.box(LOOK.timber, '#7a5c3e', x - 0.02, 1.9 - l, 68.12, x + 0.02, 1.9, 68.16)
      B.box(LOOK.iron, '#4a4c4e', x - R(0.04, 0.1), 1.82 - l, 68.1, x + R(0.04, 0.1), 1.95 - l, 68.2)
    }
    for (let k = 0; k < 5; k++) B.shape(LOOK.iron, '#6a6660', new THREE.TorusGeometry(0.13, 0.028, 5, 12, Math.PI * 1.45).rotateZ(-Math.PI * 0.225 + Math.PI).rotateY(Math.PI / 2), 68.06, 1.7 + (k % 2) * 0.35, 69 + k * 0.33)
    B.shape(LOOK.timber, '#7a5c3e', new THREE.TorusGeometry(0.62, 0.06, 5, 20).rotateY(Math.PI / 2), 68.35, 0.66, 74.6, 0, 0, 0.25) // a cartwheel, against the wall
    for (let k = 0; k < 4; k++) B.block(LOOK.timber, '#7a5c3e', 0.05, 1.2, 0.05, [68.35, 0.66, 74.6], 0, (k * Math.PI) / 4, 0)
    solid(68.4, 74.6, 0.5, 1.4, 1.2)
    glass.push({ p: V(71, 2.9, 72), s: V(0.6, 0.5, 0.6), c: o.lit })
  }

  // ---- The farm: the barn, its doors ajar, the hay wagon, the hen house and its hens, the pigs, the sheep out on the grass
  {
    const x0 = 128.7, z0 = 33.6, x1 = 137.3, z1 = 39.3
    B.box(LOOK.stone, '#a39986', x0 - 0.05, -0.3, z0 - 0.05, x1 + 0.05, 1.1, z1 + 0.05)
    B.box(LOOK.boards, '#4a3a2e', x0, 1.1, z0, x1, 4.2, z1)
    gabled(x0, z0, x1, z1, 4.2, THREE.MathUtils.degToRad(46), '#8e4c34', LOOK.boards, '#4a3a2e')
    B.box(LOOK.plain, '#14100c', 131.6, 0, z1 + 0.02, 134.6, 3.3, z1 + 0.08) // the doorway
    for (const [x, yaw] of [[130.95, 0], [135.6, -0.55]]) {
      const F = frame(x, z1 + (yaw ? 0.55 : 0.16), yaw)
      B.block(LOOK.boards, '#7a4434', 1.5, 3.2, 0.08, F(0, 1.62, 0), yaw)
      for (const y of [0.5, 2.8]) B.block(LOOK.timber, '#e0d6c2', 1.5, 0.16, 0.06, F(0, y, 0.06), yaw), B.block(LOOK.timber, '#e0d6c2', 1.5, 0.16, 0.06, F(0, y, -0.06), yaw)
      B.block(LOOK.timber, '#e0d6c2', 0.14, 2.7, 0.05, F(0, 1.65, 0.06), yaw, 0, 0.5)
    }
    B.box(LOOK.boards, '#7a4434', 132.4, 4.5, z1 - 0.02, 133.8, 4.7, z1 + 0.06)
    B.beam(LOOK.timber, '#4a3626', V(137.2, 7, 36.45), V(138.6, 7, 36.45), 0.14) // the hoist
    B.beam(LOOK.iron, IRON, V(138.5, 7, 36.45), V(138.5, 4.4, 36.45), 0.03)
    // hay by the door
    const bale = (x: number, y: number, z: number, yaw: number) => B.shape(LOOK.canvas, pick(['#d8c070', '#ccb262', '#e0ca80']), new THREE.CylinderGeometry(0.62, 0.62, 1.1, 14).rotateZ(Math.PI / 2), x, y + 0.6, z, yaw)
    for (const [x, z, yaw] of [[148, 40, 0.4], [141, 46.6, 1.2], [143.6, 52.2, 2.2], [112, 46.2, 0.5], [27, 52, 1], [66, 8.5, 2], [67.8, 64.2, 0.2]]) bale(x, groundAt(x, z), z, yaw), solid(x, z, 1.3, 1.3, 1.2, yaw, groundAt(x, z))
    // the wagon, loaded
    const W = frame(125, 45.4, 0.25)
    B.block(LOOK.boards, '#7a5a3c', 3.4, 0.12, 1.6, W(0, 0.85, 0), 0.25)
    for (const v of [-0.82, 0.82]) B.block(LOOK.boards, '#3a6a8a', 3.4, 0.4, 0.06, W(0, 1.08, v), 0.25)
    for (const u of [-1.1, 1.1])
      for (const v of [-0.98, 0.98]) {
        const p = W(u, 0.55, v)
        B.shape(LOOK.timber, '#a83a2c', new THREE.TorusGeometry(0.5, 0.05, 5, 18), ...p, 0.25)
        for (let k = 0; k < 4; k++) B.block(LOOK.timber, '#a83a2c', 0.05, 0.96, 0.05, p, 0.25, 0, (k * Math.PI) / 4)
      }
    B.shape(LOOK.canvas, '#d8c070', new THREE.SphereGeometry(1, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.6, 1.0, 0.8), ...W(0, 0.95, 0), 0.25)
    B.beam(LOOK.timber, '#7a5a3c', V(...W(1.7, 0.8, 0)), V(...W(3.3, 0.15, 0)), 0.1)
    solid(125, 45.4, 3.6, 2.2, 1.9, 0.25)
    // the horse trough, by its pump
    B.box(LOOK.stone, '#9a9282', 121.4, 0, 50.9, 123.6, 0.55, 51.7)
    B.box(LOOK.plain, '#24464a', 121.5, 0.45, 51, 123.5, 0.56, 51.6)
    solid(122.5, 51.3, 2.2, 0.8, 0.6)
    // the hen house on its legs, a ramp down from it; hens
    const H = frame(133.4, 48.6, Math.PI / 2)
    for (const [u, v] of [[-0.8, -0.5], [0.8, -0.5], [0.8, 0.5], [-0.8, 0.5]]) B.block(LOOK.timber, '#5a4430', 0.1, 0.6, 0.1, H(u, 0.3, v), Math.PI / 2)
    B.block(LOOK.boards, '#4e7a6a', 1.9, 1.0, 1.3, H(0, 1.05, 0), Math.PI / 2)
    for (const s of [-1, 1]) B.block(LOOK.sheet, '#8a7e6e', 2.1, 0.05, 0.95, H(0, 1.72, s * 0.4), Math.PI / 2 + (s < 0 ? Math.PI : 0), 0.42)
    B.block(LOOK.plain, '#1a1612', 0.36, 0.5, 0.02, H(0, 0.85, -0.66), Math.PI / 2)
    B.beam(LOOK.boards, '#6a5038', V(...H(0, 0.6, -0.65)), V(...H(0, 0.04, -1.6)), 0.34, 0.04)
    solid(133.4, 48.6, 1.4, 2, 1.8)
    for (let k = 0; k < 9; k++) {
      const x = R(127.5, 132), z = R(44.5, 50.5), yaw = R(0, 6), c = pick(['#e8e0d0', '#8a5230', '#c8a060', '#3a3230']), F = frame(x, z, yaw)
      if (!clear(x, z, 1)) continue
      B.shape(LOOK.canvas, c, new THREE.SphereGeometry(0.15, 8, 6).scale(1.25, 0.95, 0.85), ...F(0, 0.24, 0), yaw)
      B.shape(LOOK.canvas, c, new THREE.SphereGeometry(0.07, 6, 5), ...F(0.19, 0.4, 0), yaw)
      B.shape(LOOK.plain, RED, new THREE.SphereGeometry(0.035, 5, 4), ...F(0.2, 0.48, 0), yaw)
      B.shape(LOOK.plain, '#d89a30', new THREE.ConeGeometry(0.02, 0.07, 4).rotateZ(-Math.PI / 2), ...F(0.28, 0.39, 0), yaw)
      B.shape(LOOK.canvas, c, new THREE.ConeGeometry(0.08, 0.22, 5).rotateZ(0.9), ...F(-0.2, 0.32, 0), yaw)
      B.block(LOOK.plain, '#d89a30', 0.02, 0.14, 0.1, F(0, 0.07, 0), yaw)
    }
    // the sty, two pigs in it
    const rail = (ax: number, az: number, bx: number, bz: number) => {
      for (const y of [0.35, 0.7]) B.beam(LOOK.timber, '#9a8e7c', V(ax, y, az), V(bx, y, bz), 0.05, 0.1)
      for (const t of [0, 0.5, 1]) B.block(LOOK.timber, '#8a8070', 0.12, 0.95, 0.12, [ax + (bx - ax) * t, 0.45, az + (bz - az) * t])
    }
    rail(122.6, 41.4, 122.6, 43.8), rail(122.6, 43.8, 126.6, 43.8), rail(126.6, 43.8, 126.6, 41.4), rail(122.6, 41.4, 126.6, 41.4)
    solid(124.6, 42.6, 4.15, 2.55, 1) // the whole pen, rails and all: thin rails alone let you squeeze through and get shut in
    B.box(LOOK.earth, '#4a3828', 122.7, 0, 41.5, 126.5, 0.03, 43.7)
    for (const [x, z, yaw] of [[123.8, 42.5, 0.4], [125.5, 42.9, 2.6]]) {
      const F = frame(x, z, yaw), c = '#d8a090'
      B.shape(LOOK.canvas, c, new THREE.SphereGeometry(0.36, 10, 8).scale(1.5, 0.95, 0.95), ...F(0, 0.48, 0), yaw)
      B.shape(LOOK.canvas, c, new THREE.SphereGeometry(0.22, 8, 6), ...F(0.58, 0.5, 0), yaw)
      B.shape(LOOK.canvas, '#c88a7c', new THREE.CylinderGeometry(0.09, 0.1, 0.12, 8).rotateZ(Math.PI / 2), ...F(0.8, 0.46, 0), yaw)
      for (const u of [-0.3, 0.3]) for (const v of [-0.18, 0.18]) B.block(LOOK.canvas, c, 0.1, 0.28, 0.1, F(u, 0.14, v), yaw)
      for (const v of [-0.12, 0.12]) B.block(LOOK.canvas, c, 0.03, 0.14, 0.1, F(0.6, 0.72, v), yaw, 0, -0.4)
    }
    // sheep, grazing: a flock by the farm, one under the old hills
    const sheep = (x: number, z: number) => {
      const c = o.cell(Math.floor(x), Math.floor(z))
      if (c?.kind !== 'field' || !clear(x, z, 2) || o.gap(x, z, 1.1, 1.1) < 1) return // a walk apart from the rest of the flock, and whatever else stands there
      const yaw = R(0, 6.3), y = groundAt(x, z), k = R(0.85, 1.1), F = frame(x, z, yaw), wool = pick(['#ece6d8', '#e2dac8', '#f0ebe0']), face = vr() < 0.6 ? '#2e2a28' : '#d8cfc0', down = vr() < 0.6
      B.shape(LOOK.canvas, wool, new THREE.IcosahedronGeometry(0.42 * k, 1).scale(1.35, 0.95, 0.95), ...F(0, y + 0.68 * k, 0), yaw)
      B.shape(LOOK.canvas, face, new THREE.SphereGeometry(0.15 * k, 7, 6).scale(1.35, 1, 0.8), ...F(0.66 * k, y + (down ? 0.36 : 0.86) * k, 0), yaw, 0, down ? -0.9 : -0.2)
      B.beam(LOOK.canvas, wool, V(...F(0.4 * k, y + 0.72 * k, 0)), V(...F(0.6 * k, y + (down ? 0.46 : 0.84) * k, 0)), 0.2 * k)
      for (const u of [-0.3, 0.3]) for (const v of [-0.16, 0.16]) B.block(LOOK.plain, face, 0.07 * k, 0.4 * k, 0.07 * k, F(u * k, y + 0.2 * k, v * k), yaw)
      solid(x, z, 1.1, 0.7, 1, yaw, y)
    }
    for (const [x, z, n, r] of [[146, 50, 9, 4.5], [156, 33, 5, 3.5], [9, 22, 6, 4], [68, 20, 6, 4]]) for (let k = 0; k < n; k++) sheep(x + R(-r, r), z + R(-r, r))
  }

  // ---- The castle: round towers at its corners, the keep's shell, a gate at each end of it, the well, its flag
  {
    const C = '#9a9488', y = 9
    for (const [x, z, top, roof] of [[126.9, 3.9, 15.5, 1], [147.1, 3.9, 13.6, 0], [126.9, 19.1, 13, 0], [147.1, 19.1, 16.5, 1]]) {
      ring(B, LOOK.stone, C, x, z, 2.3, 2.15, y - 3.5, top, 12, 1.1)
      ring(B, LOOK.stone, '#a8a294', x, z, 2.4, 2.4, top, top + 0.4, 12, 0.4)
      if (roof) {
        B.shape(LOOK.tile, '#5a5e68', new THREE.ConeGeometry(2.75, 3.6, 16), x, top + 2.2, z)
        B.beam(LOOK.iron, IRON, V(x, top + 3.8, z), V(x, top + 5.4, z), 0.05)
        B.block(LOOK.canvas, pick(['#b8382e', '#3a5a9a']), 1.0, 0.5, 0.02, [x + 0.52, top + 5.1, z])
      } else for (let k = 0; k < 8; k++) vr() < 0.8 && B.block(LOOK.stone, C, 0.75, 0.75, 0.45, [x + Math.cos((k * Math.PI) / 4) * 2.15, top + 0.75, z + Math.sin((k * Math.PI) / 4) * 2.15], Math.PI / 2 - (k * Math.PI) / 4)
      for (const a of [0.6, 2.2, 3.9, 5.4]) B.block(LOOK.plain, '#1e1c1a', 0.16, 1.1, 0.3, [x + Math.cos(a) * 2.2, y + 2.6, z + Math.sin(a) * 2.2], Math.PI / 2 - a)
    }
    // the keep: three storeys of it left, its corner fallen in
    const K = [139.4, 5.7, 144.8, 9.6]
    B.box(LOOK.stone, C, K[0], y - 0.2, K[1], K[2], y + 6.2, K[3])
    B.box(LOOK.ivy, C, K[0], y + 6.2, K[1], K[0] + 3.2, y + 8.6, K[3])
    B.box(LOOK.stone, C, K[0] + 3.2, y + 6.2, K[1], K[2], y + 7.2, K[1] + 1.3)
    for (let x = K[0] + 0.1; x < K[0] + 3; x += 1.05) for (const z of [K[1] + 0.25, K[3] - 0.25]) B.block(LOOK.stone, '#a8a294', 0.65, 0.7, 0.5, [x + 0.3, y + 8.95, z])
    for (const [x, yy] of [[140.6, 2.6], [143.2, 2.6], [141, 5.2]]) B.box(LOOK.plain, '#1a1816', x - 0.35, y + yy, K[3] - 0.1, x + 0.35, y + yy + 1.3, K[3] + 0.03), B.box(LOOK.stone, '#b0aa9c', x - 0.5, y + yy + 1.3, K[3] - 0.1, x + 0.5, y + yy + 1.5, K[3] + 0.07)
    B.box(LOOK.boards, '#4a3626', 141.6, y, K[3], 142.8, y + 2.1, K[3] + 0.05)
    B.beam(LOOK.timber, '#6a5a46', V(140.6, y + 8.6, 7.6), V(140.6, y + 14, 7.6), 0.12)
    B.block(LOOK.canvas, '#b8382e', 1.8, 1.0, 0.02, [141.55, y + 13.4, 7.6])
    solid(142.1, 7.65, 5.4, 3.9, 8, 0, y)
    for (let k = 0; k < 7; k++) rock(C, R(0.25, 0.55), R(144.6, 145.6), y + 0.1, R(6, 9.4))
    // the gates: two piers and what's over them
    for (const [x, z, r] of [[127.4, 11, 1.2], [146.6, 12, 1.6]]) {
      for (const s of [-1, 1]) B.box(LOOK.stone, '#a8a294', x - 1, y - 2, z + s * (r + 0.3), x + 1, y + 4.6, z + s * (r + 1.9)), solid(x, z + s * (r + 1.1), 2, 1.6, 4.6, 0, y)
      B.box(LOOK.stone, '#a8a294', x - 1, y + 3.1, z - r - 0.3, x + 1, y + 4.6, z + r + 0.3)
      for (let k = -2; k <= 2; k++) B.box(LOOK.stone, '#a8a294', x - 1, y + 4.6, z + k * 1.1 - 0.3, x - 0.5, y + 5.3, z + k * 1.1 + 0.3), B.box(LOOK.stone, '#a8a294', x + 0.5, y + 4.6, z + k * 1.1 - 0.3, x + 1, y + 5.3, z + k * 1.1 + 0.3)
      for (let k = -3; k <= 3; k++) B.box(LOOK.iron, IRON, x - 0.04, y + 2.5, z + (k * r) / 3 - 0.04, x + 0.04, y + 3.2, z + (k * r) / 3 + 0.04) // the portcullis, up
    }
    // the well
    ring(B, LOOK.stone, '#a39c8e', 135, 13, 0.95, 0.95, y - 0.1, y + 0.8, 10, 0.45)
    B.shape(LOOK.plain, '#101818', new THREE.CylinderGeometry(0.66, 0.66, 0.02, 14), 135, y + 0.82, 13)
    for (const s of [-1, 1]) B.block(LOOK.timber, '#5a4430', 0.14, 2.1, 0.14, [135 + s * 0.95, y + 1.05, 13])
    B.beam(LOOK.timber, '#6a5038', V(134, y + 1.7, 13), V(136, y + 1.7, 13), 0.12)
    for (const s of [-1, 1]) B.block(LOOK.tile, '#5a5e68', 2.5, 0.08, 1.0, [135, y + 2.35, 13 + s * 0.42], s < 0 ? Math.PI : 0, 0.5)
    solid(135, 13, 2.1, 2, 2.2, 0, y)
  }

  // ---- The halt: the line in from its tunnel to the buffers, the train standing in it, the platform's canopy, lamps,
  // milk churns and name board; the signal box, the signal, the crossing
  {
    const zc = 64.85, gauge = 0.72
    B.box(LOOK.earth, '#8a8275', 123.4, -0.1, 63.35, 163.4, 0.05, 66.35)
    for (let x = 124; x < 163; x += 0.78) B.box(LOOK.timber, '#4a3c30', x - 0.12, 0, zc - 1.2, x + 0.12, 0.09, zc + 1.2)
    for (const s of [-gauge, gauge]) B.box(LOOK.iron, '#7a7672', 124.6, 0.09, zc + s - 0.035, 163.4, 0.2, zc + s + 0.035)
    for (const s of [-0.36, 0.36]) B.box(LOOK.boards, '#6a5844', 153.4, 0.05, zc + s * 1.0 - 0.3, 156.6, 0.17, zc + s * 1.0 + 0.3) // the crossing
    for (const z of [63.2, 66.5]) B.box(LOOK.boards, '#6a5844', 153.4, -0.02, z - 0.3, 156.6, 0.12, z + 0.35)
    // the tunnel
    B.box(LOOK.stone, '#a39a88', 162.4, -0.3, 61, 163.8, 6.4, 68.7)
    B.box(LOOK.stone, '#b4ab98', 162.2, 6.2, 60.7, 163.8, 6.7, 69)
    B.box(LOOK.plain, '#080808', 162.34, 0, zc - 1.8, 162.5, 3, zc + 1.8)
    B.shape(LOOK.plain, '#080808', new THREE.CylinderGeometry(1.8, 1.8, 0.16, 20, 1, false, 0, Math.PI).rotateZ(Math.PI / 2), 162.42, 3, zc)
    for (let k = 0; k <= 8; k++) {
      const a = (k / 8) * Math.PI
      B.block(LOOK.stone, '#bcb3a0', 0.3, 0.62, 0.55, [162.32, 3 + Math.sin(a) * 2.05, zc + Math.cos(a) * 2.05], 0, Math.PI / 2 - a)
    }
    solid(162.9, zc, 1.2, 7.8, 6)
    // the buffers
    for (const s of [-0.75, 0.75]) B.beam(LOOK.timber, '#5a4430', V(124.6, 0, zc + s), V(126, 1.3, zc + s), 0.2), B.beam(LOOK.timber, '#5a4430', V(126, 0, zc + s), V(126, 1.4, zc + s), 0.22), drum(LOOK.iron, '#4a4c4e', 0.16, 0.5, 126.4, 1.05, zc + s, 10)
    B.box(LOOK.timber, RED, 125.9, 0.85, zc - 1.2, 126.15, 1.25, zc + 1.2)

    const wheels = (xs: number[], r: number, col: string) => {
      for (const x of xs)
        for (const s of [-1, 1]) {
          const z = zc + s * gauge
          B.shape(LOOK.iron, '#3a3c3e', new THREE.CylinderGeometry(r, r, 0.12, 22).rotateX(Math.PI / 2), x, r + 0.2, z)
          B.shape(LOOK.iron, col, new THREE.CylinderGeometry(r * 0.82, r * 0.82, 0.15, 22).rotateX(Math.PI / 2), x, r + 0.2, z)
          B.shape(LOOK.iron, '#3a3c3e', new THREE.CylinderGeometry(r * 0.2, r * 0.2, 0.22, 10).rotateX(Math.PI / 2), x, r + 0.2, z)
        }
    }
    // the engine, facing the buffers
    wheels([132.5, 134.3, 136.1], 0.64, RED), wheels([130.9], 0.4, RED)
    B.box(LOOK.plain, '#26282a', 130.2, 0.75, zc - 0.62, 137.4, 1.15, zc + 0.62)
    for (const s of [-1, 1]) {
      B.box(LOOK.plain, GREEN, 130.3, 1.35, zc + s * 0.6, 137.5, 1.42, zc + s * 1.25) // the running plate, and splashers over the wheels
      B.box(LOOK.plain, '#9a9894', 132.3, 0.6, zc + s * 0.86, 136.3, 0.72, zc + s * 0.92) // the rods
      B.box(LOOK.plain, '#26282a', 130.4, 0.7, zc + s * 0.68, 131.7, 1.25, zc + s * 1.08) // the cylinder
      B.beam(LOOK.plain, '#9a9894', V(131.7, 0.95, zc + s * 0.9), V(134.3, 0.66, zc + s * 0.9), 0.08)
      B.beam(LOOK.plain, BRASS, V(130.6, 2.5, zc + s * 0.86), V(135.6, 2.5, zc + s * 0.86), 0.035) // the handrail
      for (const x of [129.7]) drum(LOOK.iron, '#4a4c4e', 0.13, 0.5, x + 0.1, 1.12, zc + s * 0.85, 10), drum(LOOK.iron, '#5a5c5e', 0.22, 0.06, x - 0.16, 1.12, zc + s * 0.85, 14)
    }
    drum(LOOK.plain, GREEN, 0.8, 4.4, 133.6, 2.2, zc, 24)
    drum(LOOK.plain, '#232526', 0.84, 1.1, 130.9, 2.2, zc, 24)
    drum(LOOK.plain, '#2c2e30', 0.62, 0.1, 130.3, 2.2, zc, 22)
    B.block(LOOK.plain, '#9a9894', 0.06, 0.6, 0.06, [130.22, 2.2, zc], 0, 0.5)
    for (const x of [131.5, 132.9, 134.3, 135.5]) drum(LOOK.plain, BRASS, 0.815, 0.06, x, 2.2, zc, 24)
    cyl(LOOK.plain, '#232526', 0.24, 0.2, 0.8, 130.9, 2.95, zc, 14), cyl(LOOK.plain, BRASS, 0.21, 0.31, 0.2, 130.9, 3.72, zc, 14)
    B.shape(LOOK.plain, BRASS, new THREE.SphereGeometry(0.36, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 1.5, 1), 133.3, 2.92, zc)
    cyl(LOOK.plain, BRASS, 0.1, 0.07, 0.4, 135, 2.95, zc, 10)
    B.box(LOOK.plain, RED, 130.05, 0.9, zc - 1.2, 130.2, 1.35, zc + 1.2)
    glass.push({ p: V(130.1, 1.62, zc - 0.7), s: V(0.6, 0.5, 0.6), c: o.lit }, { p: V(130.1, 1.62, zc + 0.7), s: V(0.6, 0.5, 0.6), c: o.lit })
    for (const s of [-1, 1]) B.box(LOOK.plain, GREEN, 135.9, 1.42, zc + s * 1.13, 137.6, 2.35, zc + s * 1.2), B.box(LOOK.plain, GREEN, 135.9, 2.35, zc + s * 1.13, 136.15, 3.3, zc + s * 1.2), B.box(LOOK.plain, GREEN, 137.35, 2.35, zc + s * 1.13, 137.6, 3.3, zc + s * 1.2), B.box(LOOK.plain, BRASS, 135.9, 2.33, zc + s * 1.12, 137.6, 2.38, zc + s * 1.22)
    B.box(LOOK.plain, GREEN, 135.85, 1.42, zc - 1.18, 135.95, 3.3, zc + 1.18)
    for (const s of [-1, 1]) B.box(LOOK.glass, '#b08a3a', 135.8, 2.55, zc + s * 0.75 - 0.28, 135.86, 3.1, zc + s * 0.75 + 0.28)
    vault(LOOK.plain, '#2e3032', 135.6, 138, 3.28, zc, 1.32, 0.34), B.box(LOOK.plain, '#2e3032', 135.6, 3.24, zc - 1.32, 138, 3.3, zc + 1.32)
    // the tender, heaped with coal
    wheels([138.7, 139.9, 141.1], 0.45, RED)
    B.box(LOOK.plain, '#26282a', 138, 0.75, zc - 0.95, 141.8, 1.2, zc + 0.95)
    B.box(LOOK.plain, GREEN, 138.1, 1.2, zc - 1.15, 141.7, 2.4, zc + 1.15)
    for (const yy of [1.3, 2.3]) for (const s of [-1, 1]) B.box(LOOK.plain, BRASS, 138.2, yy, zc + s * 1.15, 141.6, yy + 0.04, zc + s * 1.17)
    for (let k = 0; k < 26; k++) B.shape(LOOK.soot, '#1c1a1a', new THREE.DodecahedronGeometry(R(0.16, 0.32), 0), R(138.4, 141.4), 2.4 + R(0, 0.25), zc + R(-0.85, 0.85), R(0, 6))
    // the carriage
    wheels([143, 144, 148.6, 149.6], 0.42, '#3a3432')
    B.box(LOOK.plain, '#26282a', 142.2, 0.75, zc - 1, 150.4, 1.05, zc + 1)
    B.box(LOOK.boards, '#6e2a26', 142.1, 1.05, zc - 1.28, 150.5, 2.0, zc + 1.28)
    B.box(LOOK.boards, '#e6dabe', 142.1, 2.0, zc - 1.28, 150.5, 3.1, zc + 1.28)
    vault(LOOK.sheet, '#5a5c5e', 141.9, 150.7, 3.1, zc, 1.42, 0.46)
    for (const s of [-1, 1])
      for (let k = 0; k < 6; k++) {
        const x = 142.95 + k * 1.34
        B.box(LOOK.glass, '#6e2a26', x - 0.42, 2.12, zc + s * 1.24, x + 0.42, 2.9, zc + s * 1.33)
        if (k % 2) B.box(LOOK.timber, '#4e1e1c', x - 0.52, 1.1, zc + s * 1.26, x - 0.48, 3.05, zc + s * 1.31), B.box(LOOK.timber, '#4e1e1c', x + 0.48, 1.1, zc + s * 1.26, x + 0.52, 3.05, zc + s * 1.31), B.box(LOOK.plain, BRASS, x + 0.3, 1.75, zc + s * 1.28, x + 0.36, 1.9, zc + s * 1.35)
      }
    puffs.push([130.9, 4, zc, 0.8, 7, 1])

    // the platform: its edge, the canopy on iron columns, lamps, benches, churns
    const y = 0.9
    B.box(LOOK.stone, '#c8c0ae', 128, y - 0.25, 62.6, 148, y + 0.02, 63.06)
    B.box(LOOK.plain, '#e8e4d8', 128.2, y + 0.02, 62.5, 147.8, y + 0.03, 62.62)
    for (let x = 130.4; x < 147; x += 3.9) {
      cyl(LOOK.plain, GREEN, 0.14, 0.14, 0.3, x, y, 60.6, 8), cyl(LOOK.plain, GREEN, 0.07, 0.07, 2.7, x, y + 0.3, 60.6, 8)
      for (const s of [-1, 1]) B.beam(LOOK.plain, GREEN, V(x, y + 2.3, 60.6), V(x + s * 0.7, y + 3, 60.6), 0.05)
      solid(x, 60.6, 0.3, 0.3, 3, 0, y)
    }
    B.box(LOOK.timber, '#e6dabe', 129.4, y + 3, 60.5, 147, y + 3.16, 60.7)
    B.block(LOOK.sheet, '#6e7672', 18, 0.06, 4.6, [138.2, y + 3.42, 59.4], 0, 0.09)
    B.block(LOOK.boards, '#fff4dc', 17.8, 0.04, 4.5, [138.2, y + 3.35, 59.4], 0, 0.09) // lined with boards
    for (let x = 129.3; x < 147.1; x += 0.2) B.box(LOOK.plain, Math.round(x * 5) % 2 ? '#e6dabe' : GREEN, x, y + 2.82 - (Math.round(x * 5) % 2 ? 0.06 : 0), 61.62, x + 0.19, y + 3.2, 61.65) // the valance
    B.box(LOOK.timber, '#e6dabe', 129.2, y + 3.18, 57.2, 147.2, y + 3.3, 57.35)
    for (const x of [129.4, 135.2, 141, 146.9]) B.box(LOOK.timber, '#d8ccb0', x - 0.08, y, 57.2, x + 0.08, y + 3.2, 57.36), solid(x, 57.28, 0.2, 0.2, 3, 0, y)
    post(147.4, 61.6, y)
    const seat = (x: number) => {
      B.box(LOOK.boards, '#4e7a5a', x - 0.9, y + 0.42, 58, x + 0.9, y + 0.48, 58.45), B.box(LOOK.boards, '#4e7a5a', x - 0.9, y + 0.6, 57.95, x + 0.9, y + 0.95, 58.02)
      for (const s of [-0.8, 0.8]) B.box(LOOK.iron, IRON, x + s - 0.03, y, 58, x + s + 0.03, y + 0.9, 58.4)
      solid(x, 58.2, 1.8, 0.5, 0.9, 0, y)
    }
    seat(133.2), seat(136.4)
    for (const [x, z] of [[131.4, 58], [131.9, 58.3], [131.5, 58.6], [140.9, 57.9]]) cyl(LOOK.iron, '#a8a8a4', 0.2, 0.17, 0.62, x, y, z, 12), cyl(LOOK.iron, '#b8b8b4', 0.11, 0.14, 0.14, x, y + 0.62, z, 12), solid(x, z, 0.4, 0.4, 0.8, 0, y)
    // the name board
    for (const x of [137.9, 142.1]) if (x > 140) B.box(LOOK.timber, '#e6dabe', x - 0.05, y, 57.3, x + 0.05, y + 2.7, 57.4)
    sign(B, 'HOLLOWMERE', 144.2, y + 2.35, 57.46, 3.6)
    // the signal box: windows all round over a brick base, its steps up
    const sx = 152.8, sz = 55.2, w = 3.2
    B.box(LOOK.brick, '#8e4c3a', sx, -0.2, sz, sx + w, 1.9, sz + w)
    B.box(LOOK.boards, '#e6dabe', sx - 0.1, 1.9, sz - 0.1, sx + w + 0.1, 2.6, sz + w + 0.1)
    for (let k = 0; k < 3; k++) {
      const c = 0.55 + k * 1.05
      for (const e of [-0.06, w - 0.06]) B.box(LOOK.glass, '#e6dabe', sx + c - 0.48, 2.6, sz + e, sx + c + 0.48, 3.8, sz + e + 0.12), B.box(LOOK.glass, '#e6dabe', sx + e, 2.6, sz + c - 0.48, sx + e + 0.12, 3.8, sz + c + 0.48)
    }
    B.box(LOOK.boards, '#c8bca0', sx + 0.1, 2.6, sz + 0.1, sx + w - 0.1, 3.8, sz + w - 0.1)
    B.box(LOOK.timber, '#e6dabe', sx - 0.1, 3.8, sz - 0.1, sx + w + 0.1, 4, sz + w + 0.1)
    gabled(sx, sz, sx + w, sz + w, 4, 0.55, '#5a6068', LOOK.boards, '#e6dabe')
    for (let k = 0; k < 8; k++) B.box(LOOK.boards, '#7a6248', sx - 0.75, k * 0.24, sz + 3 - k * 0.3, sx - 0.05, k * 0.24 + 0.06, sz + 3.3 - k * 0.3)
    B.beam(LOOK.timber, '#6a543e', V(sx - 0.75, 0, sz + 3.3), V(sx - 0.75, 1.9, sz + 0.8), 0.08, 0.2)
    solid(sx + 1.2, sz + 1.6, 4, 3.4, 5)
    // the signal, off for the up train
    B.block(LOOK.timber, '#e8e4d8', 0.2, 6.6, 0.2, [157.8, 3.3, 67.6])
    B.block(LOOK.plain, RED, 0.04, 0.3, 1.4, [157.68, 6, 66.95], 0, -0.6)
    B.block(LOOK.plain, '#e8e4d8', 0.05, 0.3, 0.2, [157.67, 5.75, 66.58], 0, -0.6)
    cyl(LOOK.iron, IRON, 0.13, 0.02, 0.3, 157.8, 6.6, 67.6, 8)
    solid(157.8, 67.6, 0.3, 0.3, 6)
  }

  // ---- The grotto: crystals in the walls, glowing; stalactites; what the smugglers left
  {
    const cx = 107, cz = 32, col = ['#8a9290', '#7e8684', '#969c98']
    for (let k = 0; k < 22; k++) {
      const a = (k / 22) * Math.PI * 2 + R(-0.1, 0.1), x = cx + Math.cos(a) * 5.75, z = cz + Math.sin(a) * 4.75
      if (Math.abs(z - 32) < 1.9 || !clear(x, z, 1.5)) continue // the ways in
      rock(pick(col), R(0.45, 0.85), x, R(0, 0.3), z, 0.8)
      if (vr() < 0.5) rock(pick(col), R(0.4, 0.8), x, R(1.6, 3.2), z, 0.8)
      if (k % 2 || !clear(x, z, 1.9)) continue
      const tint = pick([0x40e0d0, 0x60b8ff, 0xc880ff]), ux = Math.cos(a), uz = Math.sin(a)
      for (let q = 0; q < 8; q++) {
        const t = R(-0.75, 0.75), e = R(0.05, 0.8), k2 = R(0.7, 1.7) * (1 - 0.6 * Math.abs(t))
        crystals.push({ p: V(x - ux * e - uz * t, -0.05, z - uz * e + ux * t), s: V(k2 * 0.75, k2 * R(0.8, 1.2), k2 * 0.75), r: R(0, 6), c: glow(tint, R(0.35, 0.8)) })
      }
    }
    for (let k = 0; k < 26; k++) {
      const a = R(0, 6.3), r = Math.sqrt(vr()) * 0.92, l = R(0.25, 0.9)
      B.shape(LOOK.rock, pick(col), new THREE.ConeGeometry(R(0.08, 0.2), l, 6).rotateX(Math.PI), cx + Math.cos(a) * r * 5.6, CAVE_H - l / 2 + 0.03, cz + Math.sin(a) * r * 4.6)
    }
    for (const [x, z, n] of [[110.3, 34.9, 3], [103.7, 34.6, 2]]) {
      for (let k = 0; k < n; k++) cyl(LOOK.boards, pick(['#6a4a2e', '#7a5636']), 0.3, 0.3, 0.85, x + k * 0.5 - 0.5, 0, z + (k % 2) * 0.45, 12)
      solid(x, z + 0.2, 1.6, 1, 0.9)
    }
    B.block(LOOK.boards, '#7a6244', 0.9, 0.5, 0.6, [110, 0.25, 29.2], 0.4)
    B.block(LOOK.boards, '#8a7050', 0.9, 0.08, 0.6, [110.1, 0.62, 28.95], 0.4, -0.7)
    for (let k = 0; k < 9; k++) B.shape(LOOK.plain, BRASS, new THREE.CylinderGeometry(0.06, 0.06, 0.02, 8), 110 + R(-0.3, 0.3), 0.52, 29.25 + R(-0.15, 0.15), 0, R(-0.4, 0.4))
    solid(110, 29.2, 1, 0.8, 0.8, 0.4)
    // boulders round its mouths, outside
    for (const [x, s] of [[99, -1], [116.2, 1]]) for (const z of [29.6, 30, 34, 34.5]) rock(pick(['#b4ac98', '#a8a08c']), R(0.6, 1.1), x + s * R(-0.3, 0.2), R(0.1, 0.5), z + (z < 32 ? -0.3 : 0.3))
  }

  // ---- The charcoal burners' camp: turfed mounds smoking, cordwood, the tent, the fire and its log seats
  {
    for (const [x, z, r] of [[138.4, 76.9, 1.45], [140.2, 83, 1.15]]) {
      B.shape(LOOK.earth, '#4a3c2c', new THREE.SphereGeometry(r, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 1.05, 1), x, -0.02, z)
      cyl(LOOK.soot, '#1c1612', 0.2, 0.16, 0.2, x, r * 1.02, z, 8)
      for (let k = 0; k < 10; k++) B.beam(LOOK.bark, '#5a4a38', V(x + Math.cos(k * 0.63) * (r + 0.12), 0, z + Math.sin(k * 0.63) * (r + 0.12)), V(x + Math.cos(k * 0.63) * r * 0.75, r * 0.72, z + Math.sin(k * 0.63) * r * 0.75), 0.09)
      puffs.push([x, r * 1.1, z, 0.8, 6, 1])
      solid(x, z, r * 1.8, r * 1.8, 1.6)
    }
    const stack = (x: number, z: number, yaw: number, n: number) => { // cordwood
      const F = frame(x, z, yaw)
      for (let row = 0; row < n; row++) for (let k = 0; k < 7 - (row % 2); k++) B.shape(LOOK.bark, pick(['#6a5640', '#5c4a36', '#776148']), new THREE.CylinderGeometry(0.13, 0.13, 1.3, 7).rotateX(Math.PI / 2), ...F(-0.84 + k * 0.28 + (row % 2) * 0.14, 0.13 + row * 0.23, 0), yaw)
      for (const s of [-1, 1]) B.block(LOOK.timber, '#5a4630', 0.07, n * 0.25 + 0.2, 0.07, F(s * 1.08, n * 0.12, 0), yaw)
      solid(x, z, 2.2, 1.3, n * 0.24, yaw)
    }
    stack(147.2, 81.1, 0.9, 5), stack(135.4, 78.2, 1.57, 4)
    const T = frame(146.4, 77.6, 2.4) // the tent
    for (const s of [-1, 1]) B.block(LOOK.canvas, '#c8b88e', 2.6, 0.04, 1.75, T(0, 0.78, s * 0.52), 2.4 + (s < 0 ? Math.PI : 0), 0.98)
    for (const u of [-1.28, 1.28]) B.beam(LOOK.timber, '#6a543e', V(...T(u, 0, 0)), V(...T(u, 1.65, 0)), 0.06)
    solid(146.4, 77.6, 2.6, 1.9, 1.5, 2.4)
    fire(142.2, 0.05, 79.2, 0.8, 3, 8)
    for (let k = 0; k < 9; k++) rock('#7e786c', 0.16, 142.2 + Math.cos(k * 0.7) * 0.6, 0.04, 79.2 + Math.sin(k * 0.7) * 0.6)
    for (let k = 0; k < 5; k++) B.beam(LOOK.soot, '#2a201a', V(142.2 + Math.cos(k * 1.26) * 0.5, 0.06, 79.2 + Math.sin(k * 1.26) * 0.5), V(142.2, 0.4, 79.2), 0.09)
    solid(142.2, 79.2, 1.1, 1.1, 0.7)
    for (const [x, z, yaw] of [[142.2, 80.9, 0], [143.9, 78.7, 1.4], [140.5, 79.4, 1.8]]) B.shape(LOOK.bark, '#6a5640', new THREE.CylinderGeometry(0.2, 0.2, 1.4, 9).rotateZ(Math.PI / 2), x, 0.2, z, yaw), solid(x, z, 1.4, 0.4, 0.4, yaw)
    cyl(LOOK.bark, '#7a6248', 0.3, 0.28, 0.5, 144.2, 0, 74.9, 10) // the chopping block, the axe in it, out of the tent's way
    B.block(LOOK.timber, '#a8845a', 0.05, 0.7, 0.05, [144.35, 0.8, 74.9], 0, 0, -0.5)
    B.block(LOOK.iron, '#8a8c8e', 0.24, 0.14, 0.04, [144.22, 0.54, 74.9], 0, 0, -0.5)
    solid(144.2, 74.9, 0.6, 0.6, 0.8)
  }

  // ---- The island: the ferryman's hut, the old ferry turned over on its trestles, his fire, nets and eel traps
  {
    const x0 = 93.8, z0 = 103.4, x1 = 97, z1 = 105.9
    B.box(LOOK.stone, '#8e887a', x0 - 0.1, -0.2, z0 - 0.1, x1 + 0.1, 0.35, z1 + 0.1)
    B.box(LOOK.boards, '#5e7a80', x0, 0.35, z0, x1, 2.4, z1)
    gabled(x0, z0, x1, z1, 2.4, 0.75, '#6e5e4a', LOOK.boards, '#5e7a80')
    B.box(LOOK.boards, '#e0d6c2', 95.6, 0.35, z1, 96.5, 2.2, z1 + 0.06)
    B.box(LOOK.glass, '#e0d6c2', 94.1, 1.1, z1 - 0.02, 95, 1.9, z1 + 0.08)
    B.box(LOOK.brick, '#8a4a38', x0 + 0.3, 2.4, 104.1, x0 + 0.8, 4.6, 104.6)
    puffs.push([x0 + 0.55, 4.7, 104.35, 0.6, 4, 1])
    solid(95.4, 104.65, 3.4, 2.7, 3)
    // the ferry, its bottom half tarred
    const hull = new THREE.CylinderGeometry(0.95, 0.95, 4.6, 14, 4, false, 0, Math.PI).rotateZ(Math.PI / 2).scale(1, 0.75, 1), p = hull.getAttribute('position')
    for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) * (1 - 0.6 * (Math.abs(p.getX(i)) / 2.3) ** 2.5))
    hull.computeVertexNormals()
    B.shape(LOOK.boards, '#3e342c', hull, 103.4, 0.62, 109, 0.5)
    const F = frame(103.4, 109, 0.5)
    for (const u of [-1.3, 1.3]) for (const s of [-1, 1]) B.beam(LOOK.timber, '#7a6248', V(...F(u - 0.25, 0, s * 0.6)), V(...F(u, 0.66, s * 0.5)), 0.08), B.beam(LOOK.timber, '#7a6248', V(...F(u + 0.25, 0, s * 0.6)), V(...F(u, 0.66, s * 0.5)), 0.08)
    for (const u of [-1.3, 1.3]) B.beam(LOOK.timber, '#7a6248', V(...F(u, 0.64, -0.9)), V(...F(u, 0.64, 0.9)), 0.1)
    solid(103.4, 109, 4.6, 1.8, 1.3, 0.5)
    fire(99.4, 0.05, 108.4, 0.7, 2.5, 7)
    for (let k = 0; k < 8; k++) rock('#8e887a', 0.15, 99.4 + Math.cos(k * 0.785) * 0.55, 0.04, 108.4 + Math.sin(k * 0.785) * 0.55)
    solid(99.4, 108.4, 1, 1, 0.6)
    bench(99.4, 110.2, 0)
    // nets, drying
    for (const x of [96.4, 98.6]) B.beam(LOOK.timber, '#7a6248', V(x, 0, 112.6), V(x, 2, 112.6), 0.08)
    B.beam(LOOK.timber, '#7a6248', V(96.2, 1.9, 112.6), V(98.8, 1.9, 112.6), 0.06)
    for (let k = 0; k < 9; k++) B.beam(LOOK.canvas, '#8a9a8a', V(96.5 + k * 0.25, 1.88, 112.6), V(96.6 + k * 0.23, 0.5 + R(0, 0.3), 112.65), 0.02)
    for (let k = 0; k < 5; k++) B.beam(LOOK.canvas, '#8a9a8a', V(96.5, 1.6 - k * 0.24, 112.62), V(98.5, 1.6 - k * 0.24 + R(-0.1, 0.1), 112.64), 0.02)
    solid(97.5, 112.6, 2.4, 0.3, 2)
    for (const [x, z] of [[91.6, 107.6], [92.2, 108]]) B.shape(LOOK.canvas, '#9a7e50', new THREE.CylinderGeometry(0.16, 0.26, 0.9, 10).rotateZ(Math.PI / 2), x, 0.25, z, R(0, 1)) // eel traps
    solid(91.9, 107.8, 1.1, 0.8, 0.5)
    for (let k = 0; k < 10; k++) {
      const a = R(0, 6.3)
      rock(pick(['#8e887a', '#9a9484']), R(0.3, 0.6), 100 + Math.cos(a) * 9.9, -0.05, 108 + Math.sin(a) * 7.4)
    }
  }

  // ---- By the farm's pond: ducks on it, and by the walls here and there a few flowers
  for (const [x, z] of [[153, 42.6], [154.2, 43.6], [155.6, 42.2]]) {
    const yaw = R(0, 6.3), F = frame(x, z, yaw)
    B.shape(LOOK.canvas, '#f0ece0', new THREE.SphereGeometry(0.16, 8, 6).scale(1.5, 0.8, 0.9), ...F(0, -0.32, 0), yaw)
    B.shape(LOOK.canvas, '#f0ece0', new THREE.SphereGeometry(0.08, 7, 5), ...F(0.2, -0.12, 0), yaw)
    B.shape(LOOK.plain, '#d89a30', new THREE.ConeGeometry(0.03, 0.1, 5).rotateZ(-Math.PI / 2), ...F(0.32, -0.13, 0), yaw)
  }
  bush(150.2, -0.1, 40, 1)
}

// A board with a name on it, its letters cut from bars (five rows of them, joined along), facing +z: its middle at (x, y, z)
const LETTERS: Record<string, string[]> = { H: ['101', '101', '111', '101', '101'], O: ['111', '101', '101', '101', '111'], L: ['100', '100', '100', '100', '111'], W: ['10101', '10101', '10101', '10101', '11111'], M: ['11111', '10101', '10101', '10101', '10101'], E: ['111', '100', '110', '100', '111'], R: ['111', '101', '110', '101', '101'] }
function sign(B: Builder, text: string, x: number, y: number, z: number, w: number) {
  const cols = [...text].reduce((n, c) => n + LETTERS[c][0].length + 1, -1), k = (w - 0.4) / cols, hh = k * 5
  B.block(LOOK.timber, '#e8e0cc', w + 0.16, hh + 0.46, 0.05, [x, y, z - 0.02])
  B.block(LOOK.boards, '#2a4a6a', w, hh + 0.3, 0.06, [x, y, z - 0.01])
  let left = x - (w - 0.4) / 2
  for (const c of text) {
    LETTERS[c].forEach((row, r) => {
      for (const run of row.matchAll(/1+/g)) B.block(LOOK.plain, '#f0ead8', run[0].length * k, k * 1.02, 0.03, [left + (run.index + run[0].length / 2) * k, y + hh / 2 - (r + 0.5) * k, z + 0.03])
    })
    left += (LETTERS[c][0].length + 1) * k
  }
}
