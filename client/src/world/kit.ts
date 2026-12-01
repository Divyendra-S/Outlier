import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Area, GameMap, Grid } from '../../../shared/maps'

export const WALL_H = 3
export const CAVE_H = 3.4 // cave and tunnel ceilings, over the floor

type P = [x: number, z: number]
// What a theme decorates: the grid, the floor's outline, the cells along it.
export interface Kit extends Omit<Grid, 'W' | 'D'> {
  m: GameMap
  W: number
  D: number
  M: number // the world is drawn M cells past the grid each way (cell() answers out there too: land and water)
  corner: (i: number, j: number) => P // a grid corner, smoothed as the floors are drawn: a cell's ring is (i, j), (i, j + 1), (i + 1, j + 1), (i + 1, j)
  ground: (x: number, z: number) => number // the surface of a cell that isn't floor: land, rooftops, water
  walls: { x: number; z: number; y: number; lo: number; hi: number; away: P }[] // cells that aren't floor but touch it: their own surface, the floor heights next to them, the way away from the floor
  edges: { a: P; b: P; ya: number; yb: number; n: P; area: Area; out: number }[] // the floor's (smoothed) outline: floor heights at a and b, n points into the floor, out = the surface on the far side
  group: THREE.Group // decoration
  colliders: THREE.Group // solid props
  spots: { x: number; z: number; area: Area; wall: P }[] // free cells along room walls (not by a panel, vent or doorway): props go here, backs to `wall`
  rng: () => number // seeded per map: anything solid must come out the same on every client
}
export interface Theme {
  sky: number // fog, and the backdrop's horizon
  mist?: number // the haze with the lights out (black if not given)
  clear?: number // how much of your vision is clear before the haze starts thickening (0: it starts at 2 m)
  backdrop: THREE.Texture // the sky past the fog (equirect, or a cube map: skybox): skyline, mountains
  moon: { color: number; intensity: number; dir: [number, number, number] } // the one shadow-casting light
  floor: (a: Area) => THREE.Material // UVs are in metres
  ground: THREE.Material // land and rooftops
  water: THREE.Material
  side: (top: { area?: Area; room?: Area; y: number; water: boolean; cave: boolean; lintel?: boolean }) => THREE.Material | null // the face below a higher cell (cliff, facade, ledge, waterfall; cave: a cave or tunnel wall; lintel: over a cave's mouth; room: the floor at its foot); UVs: metres along, height
  roof: THREE.Material | ((a: Area) => THREE.Material) // cave and tunnel ceilings, or each cave its own
  metal: THREE.Material // consoles (and the meeting table, if the theme doesn't make its own)
  table?: (x: number, y: number, z: number) => THREE.Mesh[] // the meeting table, standing on (x, y, z): what's solid, the parts you press to call a meeting marked userData.button
  hatch: THREE.Material // vent covers
  light: number // room light intensity
  relief?: (x: number, z: number) => number // m added to the ground at a grid corner where no area is: hills and craters (0 next to any area)
  update?: (t: number, eye: THREE.Vector3, look: THREE.Vector3, suited: boolean) => void // animation, every frame: where you are and look, whether you're in a space suit
  // The theme lights its rooms in its own shaders (painted.ts lamps()): world.ts hands it the finished world and the
  // room lights, and doesn't add those to the scene. main.ts still dims and flickers them; the theme reads them back.
  shade?: (group: THREE.Group, lights: THREE.PointLight[]) => void
  // A painted map's after-pass (main.ts, post.ts): glow from the frame's own mip levels instead of bloom, and shafts of
  // light from the sun (a unit vector toward it), each this strong.
  post?: { glow: number; shafts: number; sun: THREE.Vector3 }
  detail?: (level: number) => void // how much to draw that the map can do without: 0 all of it, 1, 2 the least (main.ts redraws the shadows after)
  wreck?: Wreck // a story map's helicopter
  cine?: { ship: THREE.Mesh[]; sky: THREE.Object3D; pad: [number, number]; ground: THREE.Material; earth: THREE.Vector3 } // the moon: what the ejection's launch shot reuses (launch.ts); earth: which way it hangs
}
// A story map's helicopter (the jungle). story.ts crashes it at the start of every round; it stands wrecked on its pad
// and comes back together as the crew's tasks fill, and if the crew win they fly out in it.
export interface Wreck {
  heli: THREE.Group // on its pad unless an outro is flying it
  spin: number // rad/s the rotor turns
  repair: (stage: number) => void // 0 crashed and smoking, 1 upright with a blade back, 2 whole, 3 running lights on
  park: () => void // back on its pad, rotor still
}

// Hand-built surfaces, one mesh per material: quads from four [x, y, z] corners, counter-clockwise seen from the front.
export function surfaces() {
  const lists = new Map<THREE.Material, { p: number[]; uv: number[] }>()
  const quad = (mat: THREE.Material, pts: number[][], uvs: number[][]) => {
    const l = lists.get(mat) ?? lists.set(mat, { p: [], uv: [] }).get(mat)!
    for (const k of [0, 1, 2, 0, 2, 3]) l.p.push(...pts[k]), l.uv.push(...uvs[k])
  }
  const meshes = () =>
    [...lists].map(([mat, l]) => {
      const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(l.p, 3)).setAttribute('uv', new THREE.Float32BufferAttribute(l.uv, 2))
      g.computeVertexNormals()
      return new THREE.Mesh(g, mat)
    })
  return { quad, meshes }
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
export const hash = (x: number, z: number) => (((Math.sin(x * 127.1 + z * 311.7) * 43758.5453) % 1) + 1) % 1 // the same 0-1 for the same cell, everywhere

// A 360° sky: x is the compass, y = 1024 is the horizon. Draw anything that crosses the right edge twice (x and x - 4096).
export function equirect(draw: (g: CanvasRenderingContext2D) => void) {
  const t = canvasTexture(4096, 2048, draw)
  t.mapping = THREE.EquirectangularReflectionMapping
  return t
}

// The renderer, for textures painted on the GPU (skybox): main.ts hands it over before the first map is built.
let gpu: THREE.WebGLRenderer | undefined
export const useRenderer = (r: THREE.WebGLRenderer) => void (gpu = r)

// A sky painted once on the GPU into a cube map, for skies too fine for a canvas: `glsl` defines vec3 sky(vec3 d), the
// linear color along unit direction d (y up), and may read `texel` (radians a texel spans). Nothing to pay per frame
// after. Stored 8-bit sRGB, where the bits go to the darks, and dithered, so a night sky's gradients don't band.
// Disposing the texture frees its target.
export function skybox(size: number, glsl: string, uniforms: Record<string, THREE.IUniform>) {
  const target = new THREE.WebGLCubeRenderTarget(size, { colorSpace: THREE.SRGBColorSpace, generateMipmaps: false, minFilter: THREE.LinearFilter, depthBuffer: false })
  const material = new THREE.ShaderMaterial({
    uniforms: { ...uniforms, texel: { value: Math.PI / 2 / size } },
    vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 vDir;
      uniform float texel;
      ${glsl}
      void main() {
        vec3 s = pow(max(sky(normalize(vDir)), 0.0), vec3(1.0 / 2.2)) + (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
        gl_FragColor = vec4(pow(max(s, 0.0), vec3(2.2)), 1.0);
      }`,
    side: THREE.BackSide,
    depthTest: false,
    depthWrite: false,
  })
  const box = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), material)
  const prevTarget = gpu!.getRenderTarget()
  new THREE.CubeCamera(0.1, 10, target).update(gpu!, box)
  gpu!.setRenderTarget(prevTarget)
  box.geometry.dispose()
  material.dispose()
  const texture = target.texture
  let live = true
  texture.dispose = () => {
    if (!live) return
    live = false
    THREE.Texture.prototype.dispose.call(texture) // lets go of what was made from it (the reflections' blurred copy)
    target.dispose()
  }
  return texture
}

// Solid props: shapes grouped by material and merged into one mesh each (the octree can't see instanced copies).
// `at(x, z, wall)` places shapes in a prop's own frame, standing on the floor: x across, y up, +z toward the wall behind it.
export function solids(h: (x: number, z: number) => number | undefined) {
  const lists = new Map<THREE.Material, THREE.BufferGeometry[]>()
  const add = (mat: THREE.Material, geo: THREE.BufferGeometry) => (lists.get(mat) ?? lists.set(mat, []).get(mat)!).push(geo.index ? geo.toNonIndexed() : geo)
  const at = (x: number, z: number, wall: readonly number[] = [0, 1], turn = 0, y = h(x, z) ?? 0) => {
    const m = new THREE.Matrix4().makeRotationY(Math.atan2(wall[0], wall[1]) + turn).setPosition(x, y, z)
    return (mat: THREE.Material, geo: THREE.BufferGeometry, ox = 0, oy = 0, oz = 0) => add(mat, geo.translate(ox, oy, oz).applyMatrix4(m))
  }
  const meshes = () => [...lists].map(([mat, list]) => new THREE.Mesh(mergeGeometries(list), mat))
  return { at, meshes }
}
export const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0) // standing on y 0
export const cyl = (r: number, h: number, n = 12) => new THREE.CylinderGeometry(r, r, h, n).translate(0, h / 2, 0)

// The jungle's helicopter, on its pad and in the crash story: its body, pivoting round the fuselage's middle with the
// skids 1.15 m below, nose to -z. The story flies it from inside, twice the size: `open` says which of the fuselage's
// faces to leave out (by where their middles are), and a wall closes off the cockpit behind the canopy.
export const heliFuselage = (n = 16) => new THREE.SphereGeometry(1, n, (n * 3) / 4).scale(0.85, 0.9, 2)
export const heliBoom = () => new THREE.CylinderGeometry(0.12, 0.25, 3, 8).rotateX(Math.PI / 2)
export function chopper(m: { paint: THREE.Material; metal: THREE.Material; glass: THREE.Material; glow: (c: number) => THREE.Material }, open?: (p: THREE.Vector3) => boolean) {
  const body = new THREE.Group()
  const part = (mat: THREE.Material, geo: THREE.BufferGeometry, px = 0, py = 0, pz = 0, parent: THREE.Object3D = body) => {
    const mesh = new THREE.Mesh(geo, mat)
    mesh.position.set(px, py, pz)
    parent.add(mesh)
    return mesh
  }
  part(m.paint, open ? cut(heliFuselage(48), open) : heliFuselage())
  part(m.glass, new THREE.SphereGeometry(0.7, 12, 8, open ? Math.PI : 0, open ? Math.PI : Math.PI * 2).scale(0.9, 0.7, 0.8), 0, 0.2, -1.3) // canopy (its front half's all that shows)
  if (open) part(m.paint, new THREE.CircleGeometry(1, 24).scale(0.646, 0.684, 1), 0, 0, -1.3) // the fuselage's section there
  part(m.paint, heliBoom(), 0, 0.2, 3.2)
  part(m.paint, box(0.06, 1, 0.6), 0, 0.05, 4.6)
  for (const sx of [-0.7, 0.7]) part(m.metal, box(0.08, 0.08, 3), sx, -1.1, 0), part(m.metal, box(0.06, 0.35, 0.06), sx, -1.05, 0)
  part(m.metal, cyl(0.08, 0.35), 0, 0.9)
  const cabin = part(m.glow(0xffe0a0), new THREE.SphereGeometry(0.12, 8, 6), 0, 0.15, open ? -1.45 : -1.2) // its light, through the canopy
  const running = [part(m.glow(0xff2020), new THREE.SphereGeometry(0.07, 6, 4), -0.86, 0, 0), part(m.glow(0x20ff40), new THREE.SphereGeometry(0.07, 6, 4), 0.86, 0, 0), part(m.glow(0xffffff), new THREE.SphereGeometry(0.07, 6, 4), 0, 0.6, 4.6)]
  const rotor = new THREE.Group() // over everyone's heads
  rotor.position.set(0, 1.23, 0)
  body.add(rotor)
  const blade = (length: number) => box(length, 0.04, 0.22).translate(length / 2, 0, 0)
  const blades = [0, 1, 2, 3].map(i => part(m.metal, blade(3.5).rotateY(0.4 + (i * Math.PI) / 2), 0, 0, 0, rotor))
  return { body, part, blade, rotor, blades, cabin, running }
}
// A mesh's faces but those `drop` picks, by their middles.
function cut(geo: THREE.BufferGeometry, drop: (p: THREE.Vector3) => boolean) {
  const pos = geo.getAttribute('position'), index = geo.index!.array, keep: number[] = []
  const v = new THREE.Vector3(), mid = new THREE.Vector3()
  for (let i = 0; i < index.length; i += 3) {
    mid.set(0, 0, 0)
    for (let k = 0; k < 3; k++) mid.add(v.fromBufferAttribute(pos, index[i + k]))
    if (!drop(mid.divideScalar(3))) keep.push(index[i], index[i + 1], index[i + 2])
  }
  return geo.setIndex(keep)
}

// A room's own floor material (UVs are in metres): `size` m of floor per texture repeat.
export function floorMat(size: number, draw: (g: CanvasRenderingContext2D) => void, opts: THREE.MeshStandardMaterialParameters = {}) {
  const map = canvasTexture(256, 256, draw)
  map.repeat.set(1 / size, 1 / size)
  return new THREE.MeshStandardMaterial({ map, roughness: 0.8, ...opts, emissiveMap: opts.emissive === undefined ? null : map }) // emissive: the bright parts of the floor glow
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
// The same, cut into square tiles `size` m on a side, one draw call each: a tile off screen is skipped (one mesh over a
// whole map is always drawn, every copy of it, wherever you look). With `far`, each tile also gets a cheap stand-in of
// the same copies (userData.far), casting no shadow, for the theme to show instead when the tile is lost in the haze
// (in `farMat`, if the copies' own material wouldn't do for it).
export function tiled(geo: THREE.BufferGeometry, mat: THREE.Material, list: Parameters<typeof instances>[2], size = 16, far?: THREE.BufferGeometry, farMat = mat) {
  const tiles = new Map<string, typeof list>()
  for (const it of list) {
    const k = `${Math.floor(it.p.x / size)},${Math.floor(it.p.z / size)}`
    ;(tiles.get(k) ?? tiles.set(k, []).get(k)!).push(it)
  }
  const group = new THREE.Group()
  for (const part of tiles.values()) {
    const mesh = instances(geo, mat, part)
    mesh.computeBoundingSphere()
    group.add(mesh)
    if (!far) continue
    const stand = instances(far, farMat, part)
    stand.computeBoundingSphere()
    stand.userData.noShadow = true
    stand.layers.set(2) // seen by nothing until the theme says so
    mesh.userData.far = stand
    group.add(stand)
  }
  return group
}
