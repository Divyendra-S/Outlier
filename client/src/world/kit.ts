import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Area, GameMap } from '../../../shared/maps'

export const WALL_H = 3

// What a theme decorates: the floor grid and every wall face that looks into an area.
export interface Kit {
  m: GameMap
  W: number
  D: number
  at: (x: number, z: number) => Area | undefined
  walls: [x: number, z: number][] // wall cells
  faces: { x: number; z: number; dx: number; dz: number; area: Area }[] // a wall cell; (dx, dz) points into the area
  group: THREE.Group // decoration
  colliders: THREE.Group // solid props
  spots: { x: number; z: number; area: Area; wall: [number, number] }[] // free cells along room walls (not by a panel, vent or doorway): props go here, backs to `wall`
  rng: () => number // seeded per map: anything solid must come out the same on every client
}
export interface Theme {
  sky: number // fog, and the backdrop's horizon
  backdrop: THREE.Texture // equirect sky past the fog: skyline, mountains
  moon: { color: number; intensity: number; dir: [number, number, number] } // the one shadow-casting light
  wall: THREE.Material // on 1 x 3 x 1 m boxes, the texture spans one 1 x 3 face
  floor: THREE.Material // UVs are in metres
  metal: THREE.Material // consoles and the meeting table
  hatch: THREE.Material // vent covers
  light: number // room light intensity
  update?: (t: number, eye: THREE.Vector3) => void // animation, every frame
}

export function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, color = true) {
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h })
  draw(c.getContext('2d')!)
  const t = new THREE.CanvasTexture(c)
  if (color) t.colorSpace = THREE.SRGBColorSpace // data maps (roughness) stay linear
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.anisotropy = 8
  return t
}

export const rand = (a: number, b: number) => a + Math.random() * (b - a)
export const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647 // Park-Miller

// A 360° sky: x is the compass, y = 1024 is the horizon. Draw anything that crosses the right edge twice (x and x - 4096).
export function equirect(draw: (g: CanvasRenderingContext2D) => void) {
  const t = canvasTexture(4096, 2048, draw)
  t.mapping = THREE.EquirectangularReflectionMapping
  return t
}

// Solid props: shapes grouped by material and merged into one mesh each (the octree can't see instanced copies).
// `at(x, z, wall)` places shapes in a prop's own frame: x across, y up, +z toward the wall behind it.
export function solids() {
  const lists = new Map<THREE.Material, THREE.BufferGeometry[]>()
  const add = (mat: THREE.Material, geo: THREE.BufferGeometry) => (lists.get(mat) ?? lists.set(mat, []).get(mat)!).push(geo.index ? geo.toNonIndexed() : geo)
  const at = (x: number, z: number, wall: readonly number[] = [0, 1], turn = 0) => {
    const m = new THREE.Matrix4().makeRotationY(Math.atan2(wall[0], wall[1]) + turn).setPosition(x, 0, z)
    return (mat: THREE.Material, geo: THREE.BufferGeometry, ox = 0, oy = 0, oz = 0) => add(mat, geo.translate(ox, oy, oz).applyMatrix4(m))
  }
  const meshes = () => [...lists].map(([mat, list]) => new THREE.Mesh(mergeGeometries(list), mat))
  return { at, meshes }
}
export const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0) // standing on y 0
export const cyl = (r: number, h: number, n = 12) => new THREE.CylinderGeometry(r, r, h, n).translate(0, h / 2, 0)

// A room's own floor: a plane over the room, UVs in metres. `size` m of floor per texture repeat.
export function roomFloor(a: Area, size: number, draw: (g: CanvasRenderingContext2D) => void, opts: THREE.MeshStandardMaterialParameters = {}) {
  const map = canvasTexture(256, 256, draw)
  map.repeat.set(1 / size, 1 / size)
  const geo = new THREE.PlaneGeometry(a.w, a.d).rotateX(-Math.PI / 2)
  const uv = geo.attributes.uv
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * a.w, uv.getY(i) * a.d)
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map, roughness: 0.8, ...opts, emissiveMap: opts.emissive === undefined ? null : map })) // emissive: the bright parts of the floor glow
  mesh.position.set(a.x + a.w / 2, 0.006, a.z + a.d / 2)
  return mesh
}
// Floor painters, on a 256 px tile.
export const paint = {
  // Square tiles: n per side, grout lines, a little shade variation.
  tiles: (base: string, grout: string, n: number, vary = 6) => (g: CanvasRenderingContext2D) => {
    const s = 256 / n
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) (g.fillStyle = shade(base, rand(-vary, vary))), g.fillRect(x * s, y * s, s, s)
    g.fillStyle = grout
    for (let i = 0; i < n; i++) g.fillRect(i * s, 0, 3, 256), g.fillRect(0, i * s, 256, 3)
  },
  // Boards running one way, staggered joints, wood grain.
  planks: (base: string, n: number) => (g: CanvasRenderingContext2D) => {
    const s = 256 / n
    for (let i = 0; i < n; i++) {
      g.fillStyle = shade(base, rand(-10, 10))
      g.fillRect(0, i * s, 256, s)
      g.fillStyle = '#0006'
      g.fillRect(0, i * s, 256, 3)
      g.fillRect(rand(0, 256), i * s, 3, s)
      for (let k = 0; k < 6; k++) (g.fillStyle = '#00000018'), g.fillRect(0, i * s + rand(4, s - 2), 256, 1)
    }
  },
  // Poured concrete with stains.
  concrete: (base: string, stains = 12) => (g: CanvasRenderingContext2D) => {
    g.fillStyle = base
    g.fillRect(0, 0, 256, 256)
    for (let i = 0; i < 1500; i++) (g.fillStyle = Math.random() < 0.5 ? '#ffffff08' : '#00000012'), g.fillRect(rand(0, 256), rand(0, 256), 2, 2)
    for (let i = 0; i < stains; i++) {
      const [x, y, r] = [rand(0, 256), rand(0, 256), rand(10, 40)]
      const st = g.createRadialGradient(x, y, 0, x, y, r)
      st.addColorStop(0, '#00000040')
      st.addColorStop(1, '#0000')
      g.fillStyle = st
      g.fillRect(x - r, y - r, r * 2, r * 2)
    }
  },
}
// A hex color, lighter or darker by `k` (0-255 steps).
const shade = (hex: string, k: number) => '#' + [1, 3, 5].map(i => Math.max(0, Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) + k))).toString(16).padStart(2, '0')).join('')
export const glow = (color: number, k = 2) => new THREE.Color(color).multiplyScalar(k) // HDR: only this passes the bloom threshold

// Vent covers: dark slats on a plate.
export const slats = (plate: string, gap: string) =>
  canvasTexture(64, 64, g => {
    g.fillStyle = plate
    g.fillRect(0, 0, 64, 64)
    g.fillStyle = gap
    for (let y = 6; y < 64; y += 13) g.fillRect(5, y, 54, 7)
  })

// Many copies of one mesh: one draw call.
export function instances(geo: THREE.BufferGeometry, mat: THREE.Material, list: { p: THREE.Vector3; s?: THREE.Vector3; r?: number; c?: THREE.Color }[]) {
  const mesh = new THREE.InstancedMesh(geo, mat, list.length)
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const up = new THREE.Vector3(0, 1, 0)
  list.forEach(({ p, s = new THREE.Vector3(1, 1, 1), r = 0, c }, i) => {
    mesh.setMatrixAt(i, m.compose(p, q.setFromAxisAngle(up, r), s))
    if (c) mesh.setColorAt(i, c)
  })
  return mesh
}
