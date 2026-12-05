import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { height, type Area } from '../../../shared/maps'
import { CAVE_H, box, canvasTexture, cyl, equirect, floorMat, glow, paint, rand, slats, solids, surfaces, type Kit, type Theme } from './kit'
import { paintLights } from './painted'

type P = [number, number]
type Put = ReturnType<ReturnType<typeof solids>['at']>
const FOG = '#6e6084' // the haze at dusk: violet over the sand, light enough that people stand out dark against it
const MOON = new THREE.Vector3(0.8, 0.45, 0.25).normalize() // rising in the east, over the dig; the moonlight comes from it
// The painted look (painted.ts): the afterglow in the west, where the sun went down, warms the haze that way and streams
// shafts of light past the palms; low down, against the sand, the haze is rosier.
const GLOW = new THREE.Vector3(-1, 0.1, 0).normalize()
const LOW_AIR = new THREE.Color(1.0, 0.86, 0.84)
const smooth = THREE.MathUtils.smoothstep
// The Great Pyramid: its centre, half its width and its height. A mesh over plain ground: nobody walks its faces, and
// its chambers and passages are caves inside it, every ceiling under the stone.
const PYR = { x: 24, z: 46, r: 20, top: 26 }
const shell = (x: number, z: number) => PYR.top * Math.max(0, 1 - Math.max(Math.abs(x - PYR.x), Math.abs(z - PYR.z)) / PYR.r)
// The Sphinx lies south of its court, head to the north: its middle line, and the ground it covers (paws to tail).
const SPH = { x: 58.5, x0: 51.5, x1: 65.5, z0: 41.8, z1: 69.2 }
// The queens' pyramids, south of the great one along the path behind it: decoration, their tops fallen in.
const QUEENS = [{ x: 31, z: 71.5, r: 3.6, top: 4.7 }, { x: 40.5, z: 71.5, r: 3.6, top: 4.7 }]

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
const ball = (rx: number, ry: number, rz: number, x: number, y: number, z: number) => new THREE.SphereGeometry(1, 20, 14).scale(rx, ry, rz).translate(x, y, z)
// narrowing to k of its width at the top (everything over y 0): the Sphinx's chest and headcloth, an obelisk
const taper = (geo: THREE.BufferGeometry, k: number, both = false) => {
  const p = geo.attributes.position
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setX(i, p.getX(i) * k), both && p.setZ(i, p.getZ(i) * k)
  geo.computeVertexNormals()
  return geo
}
// a pole from a to b
const rod = (a: THREE.Vector3, b: THREE.Vector3, r: number, n = 6) => {
  const d = b.clone().sub(a), l = d.length()
  return new THREE.CylinderGeometry(r, r, l, n).translate(0, l / 2, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize())).translate(a.x, a.y, a.z)
}
// a storage jar, s m tall, standing on y 0
const jar = (s: number) => new THREE.LatheGeometry([[0, 0], [0.15, 0.01], [0.24, 0.15], [0.28, 0.42], [0.23, 0.66], [0.12, 0.76], [0.1, 0.86], [0.13, 0.88], [0.12, 0.9], [0, 0.9]].map(([x, y]) => new THREE.Vector2(x * s, y * s)), 12)

// Sands of Giza: an expedition camp on the Nile at dusk. The Great Pyramid over the valley, a temple, the dig, and
// tunnels under the sand. The plain build: sand and dunes, kerbs along the paths, the pyramid's mass, the tombs roofed.
export function desert({ m, W, D, M: margin, at, cell, h, walls, edges, group, colliders, corner, spots, rng }: Kit): Theme {
  const backdrop = equirect(g => {
    const sky = g.createLinearGradient(0, 0, 0, 1024)
    sky.addColorStop(0, '#121a42')
    sky.addColorStop(0.55, '#3a4074')
    sky.addColorStop(1, '#7e6688')
    g.fillStyle = sky
    g.fillRect(0, 0, 4096, 1024)
    for (let i = 0; i < 900; i++) (g.fillStyle = `rgba(230,235,255,${rand(0.1, 0.7)})`), g.fillRect(rand(0, 4096), rand(0, 1) ** 2 * 600, rand(1, 2.5), rand(1, 2.5))
    // The afterglow in the west, where the sun went down: u = 0 (and 1) is -x. Drawn at both ends, across the seam.
    for (const x of [0, 4096]) {
      const glow = g.createRadialGradient(x, 1024, 0, x, 1024, 1200)
      glow.addColorStop(0, '#ffa050e0')
      glow.addColorStop(0.3, '#e0705090')
      glow.addColorStop(1, '#c0606000')
      g.fillStyle = glow
      g.fillRect(x - 1200, 0, 2400, 1024)
    }
    // equirect: u = atan2(z, x) / 2π + 0.5 across, v = asin(y) / π + 0.5 up
    const mx = (Math.atan2(MOON.z, MOON.x) / (2 * Math.PI) + 0.5) * 4096
    const my = (0.5 - Math.asin(MOON.y) / Math.PI) * 2048
    const halo = g.createRadialGradient(mx, my, 40, mx, my, 360)
    halo.addColorStop(0, '#ffe8c840')
    halo.addColorStop(1, '#ffe8c800')
    g.fillStyle = halo
    g.fillRect(mx - 360, my - 360, 720, 720)
    g.fillStyle = '#fff2d8'
    g.beginPath()
    g.arc(mx, my, 54, 0, Math.PI * 2)
    g.fill()
    // Below the horizon the haze, deepening rosier as it goes down, as the haze over the sand does (painted.ts)
    const below = g.createLinearGradient(0, 1000, 0, 1190)
    below.addColorStop(0, FOG)
    below.addColorStop(1, new THREE.Color(FOG).multiply(LOW_AIR).getStyle())
    g.fillStyle = below
    g.fillRect(0, 1024, 4096, 1024)
    // Far pyramids, dark against the afterglow, their moonlit east faces a shade lighter. The dunes bury their feet.
    for (const [x, w, top] of [[260, 150, 72], [470, 95, 44], [3930, 120, 56], [3790, 55, 24]]) {
      g.fillStyle = '#4a3e5e'
      g.beginPath(), g.moveTo(x - w, 1010), g.lineTo(x, 1010 - top), g.lineTo(x + w, 1010), g.fill()
      g.fillStyle = '#5a4c6c'
      g.beginPath(), g.moveTo(x, 1010), g.lineTo(x, 1010 - top), g.lineTo(x + w * 0.55, 1010), g.fill()
    }
    // Far dunes, in the haze's colour so the end of the world melts into them. Whole frequencies: the seam joins up.
    const ph = [rand(0, 6), rand(0, 6)]
    const dune = (x: number) => 1024 - 30 - 25 * Math.sin((2 * Math.PI * 7 * x) / 4096 + ph[0]) - 12 * Math.sin((2 * Math.PI * 23 * x) / 4096 + ph[1])
    g.beginPath()
    g.moveTo(0, 1100)
    for (let x = 0; x <= 4096; x += 8) g.lineTo(x, dune(x))
    g.lineTo(4096, 1100)
    g.fill()
    // Palms along the far bank of the Nile, to the north (u = 0.25), in the haze like the dunes they stand on.
    g.strokeStyle = FOG
    g.lineCap = 'round'
    for (let i = 0; i < 70; i++) {
      const x = rand(560, 1500), y = dune(x) + 3, t = rand(14, 38), lean = rand(-5, 5)
      g.lineWidth = 2.5
      g.beginPath(), g.moveTo(x, y), g.quadraticCurveTo(x, y - t / 2, x + lean, y - t), g.stroke()
      g.lineWidth = 1.5
      for (let k = 0; k < 8; k++) {
        const a = (k / 7) * Math.PI, dx = -Math.cos(a) * t * 0.45
        g.beginPath(), g.moveTo(x + lean, y - t), g.quadraticCurveTo(x + lean + dx * 0.6, y - t - t * 0.14 * Math.sin(a), x + lean + dx, y - t + t * 0.16), g.stroke()
      }
    }
  })

  // Sand: grains and wind ripples. Tiles every 4 m.
  const sandTex = canvasTexture(256, 256, g => {
    g.fillStyle = '#c49a68'
    g.fillRect(0, 0, 256, 256)
    for (let i = 0; i < 5000; i++) (g.fillStyle = Math.random() < 0.5 ? '#ffffff12' : '#00000016'), g.fillRect(rand(0, 256), rand(0, 256), rand(1, 3), 1)
    g.strokeStyle = '#6a40200f'
    g.lineWidth = 3
    for (let k = 0; k < 16; k++) {
      g.beginPath()
      for (let x = 0; x <= 256; x += 4) g.lineTo(x, k * 16 + 4 * Math.sin((2 * Math.PI * 2 * x) / 256 + k))
      g.stroke()
    }
  })
  sandTex.repeat.set(0.25, 0.25)
  const sand = new THREE.MeshStandardMaterial({ map: sandTex, roughness: 1 })
  // Dressed stone in courses, a metre high, the joints staggered: the pyramid, the temple, the tombs. UVs: metres along, up.
  const blockTex = canvasTexture(256, 256, g => {
    g.fillStyle = '#b89a70'
    g.fillRect(0, 0, 256, 256)
    for (let row = 0; row < 4; row++)
      for (let x = row % 2 ? -32 : 0; x < 256; x += 64) {
        g.fillStyle = `hsl(${rand(30, 40)} ${rand(25, 35)}% ${rand(52, 62)}%)`
        g.fillRect(x + 2, row * 64 + 2, 60, 60)
        for (let i = 0; i < 60; i++) (g.fillStyle = Math.random() < 0.5 ? '#ffffff10' : '#00000018'), g.fillRect(x + rand(2, 60), row * 64 + rand(2, 60), rand(1, 4), rand(1, 3))
      }
  })
  blockTex.repeat.set(0.25, 0.25)
  const blocks = new THREE.MeshStandardMaterial({ map: blockTex, roughness: 0.95 })
  const ceiling = new THREE.MeshStandardMaterial({ map: blockTex, color: 0x9a8a7a, roughness: 0.95 })
  const brick = new THREE.MeshStandardMaterial({ color: 0xa07a58, roughness: 1 }) // mud brick, the kerbs along the paths
  const wood = new THREE.MeshStandardMaterial({ color: 0x6a4a2c, roughness: 0.9 })
  const water = new THREE.MeshStandardMaterial({ color: 0x1e3a4a, roughness: 0.12, metalness: 0.3, envMap: backdrop, envMapIntensity: 0.8 }) // the dusk sky in the Nile
  // The pyramid's faces: stepped courses 0.8 m high, each lit along its tread and shadowed under its lip. The face's UVs
  // run 1.25 to the metre up (the slope's length), so a tile is 4 m along by 3.2 m up.
  const casingTex = canvasTexture(256, 256, g => {
    g.fillStyle = '#a88c64'
    g.fillRect(0, 0, 256, 256)
    for (let row = 0; row < 4; row++) {
      const y = row * 64
      for (let x = 0; x < 256; ) {
        const w = Math.min(256 - x, rand(40, 96))
        g.fillStyle = `hsl(${rand(30, 38)} ${rand(22, 32)}% ${rand(46, 58)}%)`
        g.fillRect(x + 1, y, w - 2, 64)
        for (let i = 0; i < 40; i++) (g.fillStyle = Math.random() < 0.5 ? '#ffffff12' : '#0000001c'), g.fillRect(x + rand(0, w), y + rand(0, 64), rand(1, 5), rand(1, 3))
        x += w
      }
      g.fillStyle = '#ffffff30' // the tread, catching the light
      g.fillRect(0, y, 256, 9)
      g.fillStyle = '#00000060' // under the next course's lip
      g.fillRect(0, y + 56, 256, 8)
    }
  })
  casingTex.repeat.set(0.25, 0.25)
  const casing = new THREE.MeshStandardMaterial({ map: casingTex, roughness: 1 })
  const gold = new THREE.MeshStandardMaterial({ color: 0xe0b050, metalness: 0.6, roughness: 0.3, emissive: 0x4a3010, envMap: backdrop, envMapIntensity: 1.4, flatShading: true })

  // ---- The tombs' walls and ceilings ----------------------------------------------------------------------------------
  // A painted wall, 4 m along by 4 m up from the floor: a dark dado, dressed courses, a register of hieroglyph columns
  // between coloured bands, a khekher frieze over it, plain stone to the ceiling. Each room lifts it to its own floor.
  const glyph = (g: CanvasRenderingContext2D, x: number, y: number, s: number, k: number) => {
    g.beginPath()
    if (k === 0) g.arc(x, y, s * 0.4, 0, Math.PI * 2), g.fill(), g.beginPath(), g.arc(x, y, s * 0.12, 0, Math.PI * 2), (g.fillStyle = '#0008') // the sun
    else if (k === 1) for (let i = 0; i <= 6; i++) g.lineTo(x - s * 0.45 + (i * s * 0.9) / 6, y + (i % 2 ? -s * 0.12 : s * 0.12)) // water
    else if (k === 2) g.ellipse(x, y, s * 0.12, s * 0.45, 0.2, 0, Math.PI * 2) // a reed leaf
    else if (k === 3) g.ellipse(x, y, s * 0.42, s * 0.18, 0, 0, Math.PI * 2), g.fill(), g.beginPath(), g.arc(x, y, s * 0.1, 0, Math.PI * 2), (g.fillStyle = '#000a') // an eye
    else if (k === 4) g.ellipse(x, y - s * 0.25, s * 0.15, s * 0.2, 0, 0, Math.PI * 2), g.rect(x - s * 0.35, y - s * 0.05, s * 0.7, s * 0.1), g.rect(x - s * 0.05, y, s * 0.1, s * 0.45) // an ankh
    else if (k === 5) g.ellipse(x, y, s * 0.3, s * 0.18, -0.3, 0, Math.PI * 2), g.arc(x + s * 0.3, y - s * 0.25, s * 0.1, 0, Math.PI * 2), g.rect(x - s * 0.05, y + s * 0.1, s * 0.06, s * 0.3) // a bird
    else if (k === 6) g.arc(x, y + s * 0.15, s * 0.35, Math.PI, 0) // bread
    else g.rect(x - s * 0.4, y - s * 0.08, s * 0.8, s * 0.16) // an arm
    if (k === 1) (g.lineWidth = s * 0.08), g.stroke()
    else g.fill()
  }
  const painted = (stone: string, ground: string, ink: string[]) => {
    const t = canvasTexture(512, 512, g => {
      const Y = (h: number) => 512 - h * 128 // the canvas row h m over the floor
      g.fillStyle = stone
      g.fillRect(0, 0, 512, 512)
      for (let row = 0; row < 6; row++)
        for (let x = row % 2 ? -64 : 0; x < 512; x += 128) {
          g.fillStyle = Math.random() < 0.5 ? '#ffffff10' : '#00000014'
          g.fillRect(x + 2, Y((row + 1) * 0.7) + 2, 124, 0.7 * 128 - 4)
          g.fillStyle = '#00000040'
          g.fillRect(x, Y((row + 1) * 0.7), 2, 0.7 * 128)
          g.fillRect(x, Y(row * 0.7) - 2, 128, 2)
        }
      const band = (lo: number, hi: number, color: string) => ((g.fillStyle = color), g.fillRect(0, Y(hi), 512, (hi - lo) * 128))
      band(0, 0.3, '#4a2418') // the dado
      band(1.72, 1.8, ink[1])
      band(1.8, 1.82, '#1a1410')
      band(1.82, 2.6, ground)
      band(2.6, 2.62, '#1a1410')
      band(2.62, 2.7, ink[2])
      // the register: columns of glyphs a quarter metre wide, and every 2 m a cartouche across two of them
      for (let c = 0; c < 16; c++) {
        const x = c * 32, cartouche = c % 8 === 5
        g.fillStyle = '#1a141080'
        g.fillRect(x, Y(2.6), 2, 0.78 * 128)
        if (cartouche) {
          g.strokeStyle = ink[0]
          g.lineWidth = 3
          g.beginPath()
          g.roundRect(x + 6, Y(2.52), 52, 0.64 * 128, 24)
          g.stroke()
        }
        for (let k = 0; k < 3; k++) {
          g.fillStyle = g.strokeStyle = ink[Math.floor(rand(0, ink.length))]
          glyph(g, x + (cartouche ? 32 : 16), Y(2.46 - k * 0.24), 24, Math.floor(rand(0, 8)))
        }
        if (cartouche) c++ // it fills the next column too
      }
      // the khekher frieze: knotted reeds standing in a row
      for (let x = 0; x < 512; x += 16) {
        g.fillStyle = ink[(x / 16) % ink.length]
        g.fillRect(x + 3, Y(2.92), 10, 0.2 * 128)
        g.beginPath()
        g.arc(x + 8, Y(2.92), 5, 0, Math.PI * 2)
        g.fill()
      }
      // worn: flaked paint and grime
      for (let i = 0; i < 2500; i++) (g.fillStyle = Math.random() < 0.5 ? '#ffffff14' : '#0000001c'), g.fillRect(rand(0, 512), rand(0, 512), rand(1, 4), rand(1, 3))
      for (let i = 0; i < 30; i++) (g.fillStyle = stone + '90'), g.fillRect(rand(0, 512), Y(rand(1.8, 2.9)), rand(4, 18), rand(3, 10))
    })
    t.repeat.set(0.25, 0.25)
    return t
  }
  const paintTex = painted('#c8a878', '#e0cc98', ['#1a1410', '#2a5a9a', '#a83a2a', '#3a7a5a'])
  const gildTex = painted('#b08838', '#e0b050', ['#2a1a08', '#1a4a8a', '#8a2a1a', '#2a6a4a'])
  const lift = (t: THREE.Texture, y: number) => Object.assign(t.clone(), { offset: new THREE.Vector2(0, -y / 4) }) // its floor at y
  // Granite (the King's Chamber), speckled, in metre courses; 2 m to a tile.
  const graniteTex = canvasTexture(256, 256, g => {
    g.fillStyle = '#6a5458'
    g.fillRect(0, 0, 256, 256)
    for (let i = 0; i < 7000; i++) (g.fillStyle = ['#c09a9a50', '#00000060', '#ffffff30', '#3a2a2e80'][i % 4]), g.fillRect(rand(0, 256), rand(0, 256), rand(1, 3), rand(1, 3))
    g.fillStyle = '#1a1014'
    for (const y of [0, 128]) g.fillRect(0, y, 256, 2), g.fillRect(y ? 64 : 0, y, 2, 128), g.fillRect(y ? 192 : 128, y, 2, 128)
  })
  graniteTex.repeat.set(0.5, 0.5)
  const granite = new THREE.MeshStandardMaterial({ map: graniteTex, roughness: 0.55 })
  // Rock, rough-cut with picks: the catacombs and every tunnel dug under the dunes. 4 m to a tile.
  const rockTex = canvasTexture(256, 256, g => {
    g.fillStyle = '#7a6650'
    g.fillRect(0, 0, 256, 256)
    for (let i = 0; i < 40; i++) {
      const [x, y, r] = [rand(0, 256), rand(0, 256), rand(10, 40)]
      const b = g.createRadialGradient(x, y, 0, x, y, r)
      b.addColorStop(0, Math.random() < 0.5 ? '#00000030' : '#ffffff18')
      b.addColorStop(1, '#0000')
      g.fillStyle = b
      g.fillRect(x - r, y - r, r * 2, r * 2)
    }
    g.strokeStyle = '#00000038'
    g.lineWidth = 2
    for (let i = 0; i < 260; i++) {
      const [x, y, l] = [rand(0, 256), rand(0, 256), rand(4, 12)]
      g.beginPath()
      g.moveTo(x, y)
      g.lineTo(x + l * 0.6, y + l)
      g.stroke()
    }
    g.strokeStyle = '#2a1e1480'
    for (let i = 0; i < 6; i++) {
      let [x, y] = [rand(0, 256), rand(0, 256)]
      g.beginPath()
      g.moveTo(x, y)
      for (let k = 0; k < 8; k++) g.lineTo((x += rand(-14, 14)), (y += rand(4, 14)))
      g.stroke()
    }
  })
  rockTex.repeat.set(0.25, 0.25)
  const rock = new THREE.MeshStandardMaterial({ map: rockTex, roughness: 1 })
  // A tomb's night sky: yellow stars in rows on blue. 2 m to a tile.
  const stars = (blue: string, star: string) => {
    const t = canvasTexture(256, 256, g => {
      g.fillStyle = blue
      g.fillRect(0, 0, 256, 256)
      for (let i = 0; i < 1200; i++) (g.fillStyle = Math.random() < 0.5 ? '#ffffff0c' : '#00000018'), g.fillRect(rand(0, 256), rand(0, 256), rand(2, 6), rand(2, 6))
      g.fillStyle = star
      for (let row = 0; row < 4; row++)
        for (let col = 0; col < 4; col++) {
          const [cx, cy] = [col * 64 + (row % 2 ? 48 : 16), row * 64 + 32]
          g.beginPath()
          for (let k = 0; k < 10; k++) g.lineTo(cx + Math.sin((k * Math.PI) / 5) * (k % 2 ? 5 : 13), cy - Math.cos((k * Math.PI) / 5) * (k % 2 ? 5 : 13))
          g.fill()
        }
    })
    t.repeat.set(0.5, 0.5)
    return new THREE.MeshStandardMaterial({ map: t, roughness: 0.9 })
  }
  const starry = stars('#1c2a5e', '#e8c050')
  const inside = (x: number, z: number) => Math.max(Math.abs(x - PYR.x), Math.abs(z - PYR.z)) < PYR.r
  // Rough-cut: the catacombs, the tunnels out under the dunes, and the robbers' hole hacked out through the south face.
  const rough = (a: Area) => a.name === 'Catacombs' || (a.name === 'Hall' && a.path!.some(([x, z]) => !inside(x, z) || z > 57))
  const wallMats = new Map<Area, THREE.Material>()
  const wallOf = (a?: Area): THREE.Material => {
    if (a?.kind !== 'cave') return blocks
    if (!wallMats.has(a)) {
      const map = a.name === 'Treasury' ? lift(gildTex, a.y) : lift(paintTex, a.y)
      wallMats.set(
        a,
        a.name === "King's Chamber" ? granite
        : a.name === 'Treasury' ? new THREE.MeshStandardMaterial({ map, emissive: 0x8a6420, emissiveMap: map, emissiveIntensity: 0.35, metalness: 0.3, roughness: 0.5 }) // gilded, glowing in its lamplight
        : a.name === 'Antechamber' || a.name === 'Temple' ? new THREE.MeshStandardMaterial({ map, roughness: 0.9 })
        : rough(a) ? rock : blocks,
      )
    }
    return wallMats.get(a)!
  }
  const ROOFS: Record<string, THREE.Material> = {
    Antechamber: starry,
    Temple: starry,
    Treasury: stars('#142050', '#ffd060'),
    "King's Chamber": new THREE.MeshStandardMaterial({ map: graniteTex, color: 0xb0a0a0, roughness: 0.55 }),
  }

  // ---- The ground ------------------------------------------------------------------------------------------------
  // Open ground takes dunes: a low bank along every path and room, rolling dunes further out, a ridge along the south,
  // and higher sand all round the edge of the world. Nothing next to an area, and none under the pyramid; the Sphinx
  // lies in a hollow dug clear round it.
  const CW = W + 2 * margin, CD = D + 2 * margin
  const near = (() => {
    // cells from the nearest area (chamfer distance), then at grid corners: the nearest of the four cells round it
    const d = new Float32Array(CW * CD)
    for (let j = 0; j < CD; j++) for (let i = 0; i < CW; i++) d[i + j * CW] = cell(i - margin, j - margin) ? 0 : 1e9
    const S = Math.SQRT2
    for (let j = 0; j < CD; j++)
      for (let i = 0; i < CW; i++) {
        const k = i + j * CW
        if (i > 0) d[k] = Math.min(d[k], d[k - 1] + 1)
        if (j > 0) d[k] = Math.min(d[k], d[k - CW] + 1, i > 0 ? d[k - CW - 1] + S : 1e9, i < CW - 1 ? d[k - CW + 1] + S : 1e9)
      }
    for (let j = CD - 1; j >= 0; j--)
      for (let i = CW - 1; i >= 0; i--) {
        const k = i + j * CW
        if (i < CW - 1) d[k] = Math.min(d[k], d[k + 1] + 1)
        if (j < CD - 1) d[k] = Math.min(d[k], d[k + CW] + 1, i < CW - 1 ? d[k + CW + 1] + S : 1e9, i > 0 ? d[k + CW - 1] + S : 1e9)
      }
    const c = new Float32Array((CW + 1) * (CD + 1))
    for (let j = 0; j <= CD; j++)
      for (let i = 0; i <= CW; i++) {
        let v = 1e9
        for (const [a, b] of [[i - 1, j - 1], [i, j - 1], [i - 1, j], [i, j]]) if (a >= 0 && b >= 0 && a < CW && b < CD) v = Math.min(v, d[a + b * CW])
        c[i + j * (CW + 1)] = v
      }
    // softened, or the banks along a diagonal path come out in steps; still 0 at every corner touching an area
    for (let pass = 0; pass < 3; pass++) {
      const b = c.slice()
      for (let j = 1; j < CD; j++)
        for (let i = 1; i < CW; i++) {
          const k = i + j * (CW + 1)
          if (b[k]) c[k] = (b[k] * 2 + b[k - 1] + b[k + 1] + b[k - CW - 1] + b[k + CW + 1]) / 6
        }
    }
    return c
  })()
  const relief = (x: number, z: number) => {
    const i = Math.round(x) + margin, j = Math.round(z) + margin
    if (i < 0 || j < 0 || i > CW || j > CD) return 0
    const d = near[i + j * (CW + 1)]
    if (d === 0 || Math.max(Math.abs(x - PYR.x), Math.abs(z - PYR.z)) < PYR.r + 1) return 0
    const bank = 0.9 * Math.exp(-(((d - 2.4) / 1.2) ** 2))
    const dunes = smooth(d, 2, 9) * (1.8 + 1.4 * Math.sin(x * 0.11 + 1.3) * Math.sin(z * 0.08 + 0.4) + 0.7 * Math.sin((x - z) * 0.17))
    const out = Math.max(-x, x - W, -z, z - D, 0)
    const dug = smooth(Math.hypot(Math.max(SPH.x0 - x, x - SPH.x1, 0), Math.max(SPH.z0 - z, z - SPH.z1, 0)), 1.5, 7)
    const pads = Math.min(...QUEENS.map(q => smooth(Math.max(Math.abs(x - q.x), Math.abs(z - q.z)), q.r + 0.5, q.r + 4))) // level sand round the queens
    return ((bank + dunes) * dug + 6 * smooth(z, D - 8, D + 12)) * pads + 10 * smooth(out, margin * 0.4, margin * 0.95)
  }
  // The sand's surface off the floor, as world.ts draws it (relief at the grid corners, and between them, blended).
  const sandAt = (x: number, z: number) => {
    const i = Math.floor(x), j = Math.floor(z), c = cell(i, j)
    if (c) return height(c, x, z)
    const [fx, fz] = [x - i, z - j]
    return relief(i, j) * (1 - fx) * (1 - fz) + relief(i + 1, j) * fx * (1 - fz) + relief(i, j + 1) * (1 - fx) * fz + relief(i + 1, j + 1) * fx * fz
  }

  // ---- The tombs and the temple: caves, roofed over -----------------------------------------------------------------
  // A cave's roof faces down only, so from above it's a hole: lid every cave cell, at its ceiling or, underground, at the
  // sand; and where a ceiling stands above the sand (the temple, the pyramid's doorways), wall it in from outside.
  const lids = surfaces()
  const face = (s: ReturnType<typeof surfaces>, mat: THREE.Material, a: P, b: P, lo: P, hi: P, n: P) => {
    if ((b[0] - a[0]) * n[1] - (b[1] - a[1]) * n[0] < 0) [a, b, lo, hi] = [b, a, [lo[1], lo[0]], [hi[1], hi[0]]] // face n
    const u = Math.abs(b[0] - a[0]) > Math.abs(b[1] - a[1]) ? 0 : 1
    s.quad(mat, [[a[0], lo[0], a[1]], [b[0], lo[1], b[1]], [b[0], hi[1], b[1]], [a[0], hi[0], a[1]]], [[a[u], lo[0]], [b[u], lo[1]], [b[u], hi[1]], [a[u], hi[0]]])
  }
  for (let j = 0; j < D; j++)
    for (let i = 0; i < W; i++) {
      const a = at(i, j)
      if (a?.kind === 'bridge') {
        // sand under the scaffold's planks (a bridge cell has no ground of its own)
        const ring: P[] = [[i, j], [i, j + 1], [i + 1, j + 1], [i + 1, j]]
        lids.quad(sand, ring.map(([x, z]) => [x, 0, z]), ring)
      }
      if (a?.kind !== 'cave') continue
      const ring = [corner(i, j), corner(i, j + 1), corner(i + 1, j + 1), corner(i + 1, j)]
      const ys = ring.map(([x, z]) => Math.max(0, height(a, x, z) + CAVE_H))
      lids.quad(ys.some(y => y > 0) ? blocks : sand, ring.map(([x, z], k) => [x, ys[k], z]), ring.map(([x, z]) => [x, z]))
      // Where the ceiling steps between two caves (a passage dropping away from a chamber), close the step, facing the higher.
      for (const [di, dj] of [[1, 0], [0, 1]]) {
        const b = at(i + di, j + dj)
        if (b?.kind !== 'cave' || b === a) continue
        const ends: P[] = di ? [corner(i + 1, j), corner(i + 1, j + 1)] : [corner(i, j + 1), corner(i + 1, j + 1)]
        const ra = ends.map(p => height(a, ...p)), rb = ends.map(p => height(b, ...p))
        if (Math.max(Math.abs(ra[0] - rb[0]), Math.abs(ra[1] - rb[1])) < 0.02) continue
        const up = ra[0] + ra[1] > rb[0] + rb[1] ? -1 : 1 // toward a, or toward b
        face(lids, blocks, ends[0], ends[1], [Math.min(ra[0], rb[0]) + CAVE_H, Math.min(ra[1], rb[1]) + CAVE_H], [Math.max(ra[0], rb[0]) + CAVE_H, Math.max(ra[1], rb[1]) + CAVE_H], [up * di, up * dj])
      }
    }
  for (const e of edges) {
    if (e.area.kind !== 'cave') continue
    const hi: P = [e.ya + CAVE_H, e.yb + CAVE_H]
    if (Math.max(...hi) > e.out + 0.01) face(lids, blocks, e.a, e.b, [e.out, e.out], [Math.max(e.out, hi[0]), Math.max(e.out, hi[1])], [-e.n[0], -e.n[1]])
  }

  // ---- The Great Pyramid ----------------------------------------------------------------------------------------------
  // Its faces, cell by cell, over everything inside it. Left open where something comes out through them: a cave whose
  // ceiling stands proud of the stone (the doorways), a ramp or stair lower than the face. A cut face lines each opening.
  const P0 = PYR.x - PYR.r, P1 = PYR.x + PYR.r, Q0 = PYR.z - PYR.r, Q1 = PYR.z + PYR.r
  const open = (i: number, j: number) => {
    const a = at(i, j)
    if (!a) return false
    const cs: P[] = [[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]]
    return a.kind === 'cave' ? cs.some(([x, z]) => height(a, x, z) + CAVE_H > shell(x, z) - 0.05) : cs.some(([x, z]) => height(a, x, z) < shell(x, z) + 0.05)
  }
  const stone = surfaces()
  for (let j = Q0; j < Q1; j++)
    for (let i = P0; i < P1; i++) {
      if (open(i, j)) {
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const ni = i + dx, nj = j + dz
          if (ni < P0 || nj < Q0 || ni >= P1 || nj >= Q1 || open(ni, nj)) continue
          // the shared side, nudged back into the stone so a cave's own wall wins where they overlap
          const x = dx ? i + (dx > 0 ? 1 : 0) + dx * 0.02 : i, z = dz ? j + (dz > 0 ? 1 : 0) + dz * 0.02 : j
          const a: P = [x, z], b: P = dx ? [x, z + 1] : [x + 1, z]
          // from the ground, or where a passage runs on in under the stone, from its ceiling
          const under = at(ni, nj), lo = (p: P) => (under?.kind === 'cave' ? Math.max(0, height(under, ...p) + CAVE_H) : 0)
          face(stone, blocks, a, b, [lo(a), lo(b)], [shell(...a), shell(...b)], [-dx, -dz])
        }
        continue
      }
      // Split along the ridge where one crosses the cell, so the arrises run straight.
      const ridge = Math.sign(i + 0.5 - PYR.x) === Math.sign(j + 0.5 - PYR.z)
      const ring: P[] = ridge ? [[i, j], [i, j + 1], [i + 1, j + 1], [i + 1, j]] : [[i, j + 1], [i + 1, j + 1], [i + 1, j], [i, j]]
      const ew = Math.abs(i + 0.5 - PYR.x) > Math.abs(j + 0.5 - PYR.z) // on the east or west face: courses run along z
      stone.quad(casing, ring.map(([x, z]) => [x, shell(x, z), z]), ring.map(([x, z]) => [ew ? z : x, shell(x, z) * 1.25]))
    }
  group.add(...lids.meshes(), ...stone.meshes())
  {
    // The capstone, gilded, a hand's breadth proud of the faces under it.
    const w = 2.45, h = (PYR.top / PYR.r) * w
    group.add(new THREE.Mesh(new THREE.ConeGeometry(w * Math.SQRT2, h, 4).rotateY(Math.PI / 4).translate(PYR.x, PYR.top - h / 2 + 0.05, PYR.z), gold))
    // The entrance: a lintel over the doorway and two pairs of chevron slabs leaning together over it, back into the face.
    const [x, z, y] = [26.5, 28.5, 3 + CAVE_H]
    const slabs = [box(3.6, 0.7, 0.7).translate(x, y - 0.45, z + 0.1)]
    for (const k of [0, 1])
      for (const s of [-1, 1]) {
        const run = 1.75 + 0.3 * k, up = 1.3 + 0.3 * k, depth = 4.2 - 0.6 * k
        slabs.push(new THREE.BoxGeometry(Math.hypot(run, up) + 0.4, 0.55, depth).rotateZ(-s * Math.atan2(up, run)).translate(x + (s * run) / 2, y + 0.75 * k + up / 2 + 0.1, z + 0.6 * k + depth / 2))
      }
    // Rubble the robbers threw down the south face, either side of the scaffold.
    const rubble: THREE.BufferGeometry[] = []
    for (let k = 0; k < 16; k++) {
      const [rx, rz, r] = [22.5 + (k % 2 ? 1 : -1) * rand(1.7, 4.5), rand(58.6, 63), rand(0.25, 0.6)]
      rubble.push(new THREE.DodecahedronGeometry(r).scale(1, 0.7, 1.2).rotateY(rand(0, 6)).translate(rx, shell(rx, rz) + r * 0.3, rz))
    }
    group.add(new THREE.Mesh(mergeGeometries(slabs), blocks), new THREE.Mesh(mergeGeometries(rubble), casing))
  }

  // ---- The Sphinx ---------------------------------------------------------------------------------------------------
  // A lion lying south of its court, forepaws either side of it, its chest and head over the far end. Cut from the
  // bedrock, so the strata run level all over it: world UVs, taken from whichever way each triangle faces.
  {
    const strataTex = canvasTexture(256, 512, g => {
      // 4 m along by 8 m up: beds of limestone, the softer ones weathered back into grooves
      const tones = ['#c8a878', '#b89468', '#d4b484', '#a88458', '#c0a070']
      for (let y = 0; y < 512; ) {
        const t = Math.min(512 - y, rand(10, 45))
        g.fillStyle = tones[Math.floor(rand(0, tones.length))]
        g.fillRect(0, y, 256, t)
        if (Math.random() < 0.4) (g.fillStyle = '#5a402860'), g.fillRect(0, y + t - 4, 256, 4), (g.fillStyle = '#ffffff20'), g.fillRect(0, y + t, 256, 2)
        y += t
      }
      for (let i = 0; i < 3000; i++) (g.fillStyle = Math.random() < 0.5 ? '#ffffff12' : '#0000001c'), g.fillRect(rand(0, 256), rand(0, 512), rand(1, 4), rand(1, 3))
      g.strokeStyle = '#3a281860'
      for (let i = 0; i < 8; i++) {
        let [x, y] = [rand(0, 256), rand(0, 512)]
        g.beginPath()
        g.moveTo(x, y)
        for (let k = 0; k < 6; k++) g.lineTo((x += rand(-5, 5)), (y += rand(6, 16)))
        g.stroke()
      }
    })
    strataTex.repeat.set(1 / 4, 1 / 8)
    const limestone = new THREE.MeshStandardMaterial({ map: strataTex, roughness: 1 })
    const dark = new THREE.MeshStandardMaterial({ color: 0x2a1e14, roughness: 1 })
    // Flattened at the sand (the catacombs' ceiling is just under it), then UVs.
    const carve = (geo: THREE.BufferGeometry) => {
      const g = geo.index ? geo.toNonIndexed() : geo
      const p = g.attributes.position, uv = new Float32Array(p.count * 2)
      for (let i = 0; i < p.count; i++) p.setY(i, Math.max(-0.1, p.getY(i)))
      const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]
      for (let i = 0; i < p.count; i += 3) {
        a.fromBufferAttribute(p, i), b.fromBufferAttribute(p, i + 1), c.fromBufferAttribute(p, i + 2)
        const n = c.sub(b).cross(a.sub(b)), [nx, ny, nz] = [Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)]
        for (let k = i; k < i + 3; k++) {
          const [x, y, z] = [p.getX(k), p.getY(k), p.getZ(k)]
          uv.set(ny >= nx && ny >= nz ? [x, z] : nx >= nz ? [z, y] : [x, y], k * 2)
        }
      }
      return g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
    }
    const cx = SPH.x
    const parts: THREE.BufferGeometry[] = []
    for (const s of [-1, 1]) {
      // the forepaws, reaching out either side of the court, toes and all, and the legs back up into the chest
      const px = cx + s * 5.75
      parts.push(box(2.4, 1.8, 8.6).translate(px, -0.3, 47.6), ball(1.2, 1.5, 1.3, px, 0, 43.4))
      for (const t of [-0.8, -0.27, 0.27, 0.8]) parts.push(ball(0.32, 0.3, 0.4, px + t, 0.25, 42.25))
      parts.push(box(2.4, 3.6, 3.2).translate(px, -0.3, 52.2), ball(1.2, 1.2, 1.6, px, 3.2, 52.2))
      // the haunches, and the hind paws tucked forward along the flanks
      parts.push(ball(1.4, 2, 3.2, cx + s * 4.3, 1.2, 63))
      parts.push(box(1.5, 1, 4.4).translate(cx + s * 5, -0.3, 59.4), ball(0.75, 0.7, 0.8, cx + s * 5, 0.2, 57.2))
    }
    // the chest, the shoulders and a long low back, the rump sunk in the sand
    parts.push(taper(new THREE.BoxGeometry(10.4, 5.8, 4), 0.7).translate(cx, 2.6, 52.1), ball(4.6, 3.6, 1.4, cx, 2.8, 51.5)) // the breast, up to the chin
    parts.push(box(4.4, 2.4, 3.4).translate(cx, 5, 52.2), ball(4.8, 2.4, 3, cx, 3.6, 54.5))
    parts.push(box(9.2, 2.9, 13).translate(cx, -0.3, 59.5), new THREE.CylinderGeometry(1, 1, 13, 28).rotateX(Math.PI / 2).scale(4.6, 2.6, 1).translate(cx, 2.6, 59.5))
    parts.push(ball(4.6, 3.2, 3.2, cx, 1.8, 66))
    const tail = new THREE.CatmullRomCurve3([[2.5, 0.8, 68.8], [4.6, 0.5, 67.4], [5.7, 0.4, 64.5], [5.9, 0.35, 61.5]].map(([x, y, z]) => new THREE.Vector3(cx + x, y, z)))
    parts.push(new THREE.TubeGeometry(tail, 24, 0.22, 8))
    // the head: a face under the nemes headcloth, its lappets hanging either side onto the chest, the nose long gone
    parts.push(taper(new THREE.BoxGeometry(6.2, 5.2, 4.4), 0.62).translate(cx, 8.4, 52.3), ball(2.3, 0.9, 2.4, cx, 10.9, 52))
    parts.push(box(3.8, 4.2, 2.2).translate(cx, 6.6, 50.3), box(3.4, 0.3, 0.4).translate(cx, 9.2, 49.15), box(0.55, 0.75, 0.4).translate(cx, 7.6, 49))
    for (const s of [-1, 1]) parts.push(box(1.1, 4.2, 0.8).translate(cx + s * 2.55, 4.4, 50.5), box(0.35, 1.2, 0.6).translate(cx + s * 2.05, 7.5, 49.9))
    parts.push(box(0.3, 0.7, 0.3).translate(cx, 10.4, 49.25)) // the cobra on the brow
    const features = [box(0.75, 0.26, 0.12).translate(cx - 0.85, 8.9, 49.17), box(0.75, 0.26, 0.12).translate(cx + 0.85, 8.9, 49.17), box(1.3, 0.12, 0.12).translate(cx, 7.3, 49.17)]
    group.add(new THREE.Mesh(mergeGeometries(parts.map(carve)), limestone), new THREE.Mesh(mergeGeometries(features), dark))
  }

  // ---- Kerbs and rails ------------------------------------------------------------------------------------------------
  // Along the floor's outline (the fence there is invisible): a mud-brick kerb where the sand is about level, a timber
  // rail where the floor stands over a drop (the ramp, the scaffold, the jetty's end).
  const kerbs: THREE.BufferGeometry[] = [], rails: THREE.BufferGeometry[] = []
  for (const e of edges) {
    if (e.area.kind === 'cave') continue
    const [dx, dz] = [e.b[0] - e.a[0], e.b[1] - e.a[1]], len = Math.hypot(dx, dz), turn = -Math.atan2(dz, dx)
    const floor = (e.ya + e.yb) / 2, mx = (e.a[0] + e.b[0]) / 2, mz = (e.a[1] + e.b[1]) / 2
    if (e.area.kind === 'bridge' || e.out < floor - 0.6) {
      const bar = new THREE.BoxGeometry(len + 0.06, 0.08, 0.08).rotateZ(Math.atan2(e.yb - e.ya, len)).rotateY(turn)
      for (const y of [0.5, 1]) rails.push(bar.clone().translate(mx + e.n[0] * 0.06, floor + y, mz + e.n[1] * 0.06))
      rails.push(new THREE.BoxGeometry(0.1, 1.05, 0.1).translate(e.a[0] + e.n[0] * 0.06, e.ya + 0.52, e.a[1] + e.n[1] * 0.06))
      continue
    }
    if (Math.hypot(mx - m.lift!.x, mz - m.lift!.z + 0.6) < 1.3) continue // the well stands in the gap
    if (e.area.name === 'Sphinx' && e.n[1] < 0.5) continue // the paws and the chest close the court but for its north side
    const lo = e.out, top = Math.max(e.out, floor) + (e.area.name === 'Hall' || !e.area.name ? 0.6 : 1.1) // round a pit: on the sand at its rim
    kerbs.push(new THREE.BoxGeometry(len + 0.1, top - lo, 0.35).rotateY(turn).translate(mx - e.n[0] * 0.17, (lo + top) / 2, mz - e.n[1] * 0.17))
  }
  group.add(new THREE.Mesh(mergeGeometries(kerbs), brick), new THREE.Mesh(mergeGeometries(rails), wood))

  // ---- The well hoist ---------------------------------------------------------------------------------------------------
  // A stone well at the edge of the oasis, its shaft dropping into the catacombs' branch tunnel, a timber frame over it.
  // main.ts rides it. Both ends stand proud of the floor's (invisible) fence, which would otherwise catch the aim first.
  {
    const L = m.lift!
    const well = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.95, 0.9, 20).translate(L.x, 0.45, L.z - 0.6), blocks)
    well.userData.lift = true
    const cage = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.4, 0.8).translate(L.x, -3.6 + 1.2, L.z + 0.9), wood) // at the foot of the shaft
    cage.userData.lift = true
    colliders.add(well, cage)
    const frame = [-0.8, 0.8].map(s => new THREE.BoxGeometry(0.12, 2.6, 0.12).translate(L.x + s, 1.3, L.z - 0.6))
    frame.push(new THREE.BoxGeometry(1.8, 0.14, 0.14).translate(L.x, 2.55, L.z - 0.6))
    group.add(new THREE.Mesh(mergeGeometries(frame), wood))
  }

  // ---- The queens' pyramids and the obelisks --------------------------------------------------------------------------
  {
    const s = surfaces()
    for (const q of QUEENS) {
      const k = 0.8, top = q.top * k, ring: P[] = [[-1, -1], [-1, 1], [1, 1], [1, -1]] // counter-clockwise up each face, seen from outside
      const pt = ([sx, sz]: P, r: number, y: number) => [q.x + sx * r, y, q.z + sz * r]
      for (let f = 0; f < 4; f++) {
        const a = ring[f], b = ring[(f + 1) % 4], u = a[0] === b[0] ? 2 : 0 // metres along z on the west and east faces
        const pts = [pt(a, q.r, -0.3), pt(b, q.r, -0.3), pt(b, q.r * (1 - k), top), pt(a, q.r * (1 - k), top)]
        s.quad(casing, pts, pts.map(p => [p[u], p[1] * 1.25]))
      }
      const lid = ring.map(c => pt(c, q.r * (1 - k), top))
      s.quad(casing, lid, lid.map(p => [p[0], p[2]]))
    }
    group.add(...s.meshes())
    // A pair of obelisks before the temple's west door, glyphs down every face, their tips gilded.
    const tex = canvasTexture(64, 512, g => {
      g.fillStyle = '#c4a070'
      g.fillRect(0, 0, 64, 512)
      for (let i = 0; i < 500; i++) (g.fillStyle = Math.random() < 0.5 ? '#ffffff14' : '#0000001c'), g.fillRect(rand(0, 64), rand(0, 512), rand(1, 4), rand(1, 3))
      g.strokeStyle = '#5a3c20'
      g.lineWidth = 2
      g.strokeRect(14, 10, 36, 492)
      for (let y = 36; y < 490; y += 40) (g.fillStyle = g.strokeStyle = '#5a3c20'), glyph(g, 32, y, 28, Math.floor(rand(0, 8)))
    })
    const obelisk = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 })
    for (const z of [24.6, 31.4]) {
      const x = 78.4, y = sandAt(x, z) - 0.3, w = 0.95, k = 0.65
      group.add(
        new THREE.Mesh(box(1.7, 1.1, 1.7).translate(x, y, z), blocks),
        new THREE.Mesh(taper(box(w, 8.6, w), k, true).translate(x, y + 1.1, z), obelisk),
        new THREE.Mesh(new THREE.ConeGeometry((w * k * Math.SQRT2) / 2, 0.6, 4).rotateY(Math.PI / 4).translate(x, y + 1.1 + 8.6 + 0.3, z), gold),
      )
    }
  }

  // ---- Palms ------------------------------------------------------------------------------------------------------------
  // Date palms round the oasis and along the river: a ringed trunk, curving, and a crown of drooping fronds.
  const frondTex = canvasTexture(64, 256, g => {
    // base at the bottom, tip at the top: leaflets angled out along a midrib, longest a third of the way out
    for (let y = 250; y > 4; y -= 5) {
      const l = 28 * Math.sin(Math.PI * (0.15 + (0.8 * (256 - y)) / 256))
      g.strokeStyle = `hsl(${rand(70, 95)} ${rand(30, 45)}% ${rand(24, 38)}%)`
      g.lineWidth = 3
      for (const s of [-1, 1]) g.beginPath(), g.moveTo(32, y), g.lineTo(32 + s * l, y - l * 0.7), g.stroke()
    }
    g.strokeStyle = '#6a6430'
    g.beginPath(), g.moveTo(32, 256), g.lineTo(32, 0), g.stroke()
  })
  const trunkTex = canvasTexture(64, 64, g => {
    // the stubs of old fronds, in rings, overlapping like scales
    g.fillStyle = '#5a4430'
    g.fillRect(0, 0, 64, 64)
    for (const y of [0, 32])
      for (let x = y ? -8 : 0; x < 64; x += 16) {
        g.fillStyle = `hsl(28 ${rand(20, 30)}% ${rand(26, 36)}%)`
        g.beginPath(), g.moveTo(x, y + 30), g.lineTo(x + 8, y + 4), g.lineTo(x + 16, y + 30), g.fill()
      }
  })
  trunkTex.repeat.set(2, 1)
  const frond = (len: number, lift: number) => {
    const g = new THREE.PlaneGeometry(1.3, len, 1, 8).translate(0, len / 2, 0).rotateX(Math.PI / 2) // out along +z
    const p = g.attributes.position
    for (let i = 0; i < p.count; i++) {
      const z = p.getZ(i)
      p.setY(i, lift * z - 0.22 * z * z + Math.abs(p.getX(i)) * 0.3) // arching up and over, the leaflets in a shallow V
    }
    g.computeVertexNormals()
    return g
  }
  const trunks: THREE.BufferGeometry[] = [], crowns: THREE.BufferGeometry[] = [], hearts: THREE.BufferGeometry[] = [], dates: THREE.BufferGeometry[] = []
  const palm = (x: number, z: number, y = sandAt(x, z) - 0.2, t = rand(5, 9)) => {
    const bend = rand(0.3, 1.4), dir = rand(0, Math.PI * 2)
    const trunk = new THREE.CylinderGeometry(0.17, 0.27, t, 8, 8, true).translate(0, t / 2, 0)
    const p = trunk.attributes.position, uv = trunk.attributes.uv
    for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) + bend * (p.getY(i) / t) ** 2), uv.setY(i, uv.getY(i) * t * 2)
    trunk.computeVertexNormals()
    trunks.push(trunk.rotateY(dir).translate(x, y, z))
    const top = V(bend, t, 0).applyAxisAngle(V(0, 1, 0), dir).add(V(x, y, z))
    hearts.push(ball(0.3, 0.4, 0.3, top.x, top.y - 0.1, top.z))
    for (let i = 0; i < 14; i++) crowns.push(frond(rand(2.6, 3.4), i % 2 ? rand(0.7, 1.1) : rand(0.1, 0.4)).rotateY((i / 14) * Math.PI * 2 + rand(-0.15, 0.15)).translate(top.x, top.y, top.z))
    for (let i = 0; i < 3; i++) {
      const a = rand(0, 6)
      if (Math.random() < 0.6) dates.push(ball(0.13, 0.28, 0.13, top.x + Math.cos(a) * 0.35, top.y - 0.45, top.z + Math.sin(a) * 0.35))
    }
  }
  // clear of the floor and the water, r m round
  const clear = (x: number, z: number, r: number) => {
    for (let j = Math.floor(z - r); j <= z + r; j++) for (let i = Math.floor(x - r); i <= x + r; i++) if (at(i, j) || cell(i, j)?.kind === 'water') return false
    return true
  }
  for (const w of walls) {
    const x = w.x + 0.5 + w.away[0] * 0.5, z = w.z + 0.5 + w.away[1] * 0.5
    if (Math.hypot((x - 62) / 9, (z - 27) / 7) < 1.45 && cell(w.x, w.z)?.kind !== 'water' && Math.random() < 0.4) palm(x, z)
  }
  for (let x = -55; x < W + 55; x += rand(2, 6)) {
    const z = rand(3.8, 9)
    if (clear(x, z, 1.2)) palm(x, z) // the river bank
  }
  for (const [x0, z0, n] of [[-6, 10, 8], [98, 8, 6], [70, 14, 4]]) // groves: behind the pump house, past the dig office, between the dock and the oasis
    for (let i = 0; i < n; i++) {
      const x = x0 + rand(-6, 6), z = z0 + rand(-5, 5)
      if (clear(x, z, 1.5)) palm(x, z)
    }
  group.add(
    new THREE.Mesh(mergeGeometries(trunks), new THREE.MeshStandardMaterial({ map: trunkTex, roughness: 1 })),
    new THREE.Mesh(mergeGeometries(crowns), new THREE.MeshStandardMaterial({ map: frondTex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.85 })),
    new THREE.Mesh(mergeGeometries(hearts), new THREE.MeshStandardMaterial({ color: 0x4a5028, roughness: 1 })),
    new THREE.Mesh(mergeGeometries(dates), new THREE.MeshStandardMaterial({ color: 0xb05a20, roughness: 0.8, flatShading: true })),
  )

  // ---- Props ------------------------------------------------------------------------------------------------------------
  // Solid ones along the rooms' walls (cover to hide behind), each room its own kind; decoration out on the sand.
  const crateTex = canvasTexture(128, 128, g => {
    g.fillStyle = '#9a7448'
    g.fillRect(0, 0, 128, 128)
    g.fillStyle = '#6a4a2a'
    for (let y = 0; y < 128; y += 32) g.fillRect(0, y, 128, 3)
    g.strokeStyle = '#5a3e22'
    g.lineWidth = 12
    g.strokeRect(0, 0, 128, 128)
    g.fillStyle = '#2a1e14c0'
    g.font = 'bold 22px monospace'
    g.fillText('CAIRO', 30, 62)
    g.fillText('↑ ↑', 44, 90)
  })
  const linenTex = canvasTexture(64, 64, g => {
    g.fillStyle = '#d4c4a0'
    g.fillRect(0, 0, 64, 64)
    g.strokeStyle = '#8a7a5a'
    g.lineWidth = 2
    for (let k = -64; k < 128; k += 9) g.beginPath(), g.moveTo(k, 0), g.lineTo(k + 40, 64), g.stroke()
    g.strokeStyle = '#a8987460'
    for (let k = -64; k < 128; k += 13) g.beginPath(), g.moveTo(k + 40, 0), g.lineTo(k, 64), g.stroke()
  })
  linenTex.repeat.set(3, 2)
  // A coffin, wrapped round a capsule: u 0.75 is its front, v runs up. A gold face in a striped headcloth, a broad
  // collar, a column of glyphs down the lid, feathers either side.
  const coffinTex = canvasTexture(128, 256, g => {
    g.fillStyle = '#c89838'
    g.fillRect(0, 0, 128, 256)
    for (let x = 0; x < 128; x += 8) (g.fillStyle = (x / 8) % 2 ? '#1a3a7a' : '#d8a840'), g.fillRect(x, 0, 8, 70)
    g.fillStyle = '#e0b058'
    g.beginPath(), g.ellipse(96, 40, 14, 20, 0, 0, Math.PI * 2), g.fill()
    g.fillStyle = '#1a1410'
    for (const x of [90, 102]) g.fillRect(x - 3, 34, 6, 3)
    ;['#a83a2a', '#1a3a7a', '#3a7a5a', '#d8a840', '#a83a2a'].forEach((c, i) => ((g.fillStyle = c), g.fillRect(0, 70 + i * 6, 128, 6)))
    for (let y = 108; y < 250; y += 10) for (let x = 0; x < 128; x += 12) (g.strokeStyle = '#1a3a7a'), g.beginPath(), g.moveTo(x, y), g.lineTo(x + 6, y + 6), g.lineTo(x + 12, y), g.stroke()
    g.fillStyle = '#e0cc98'
    g.fillRect(86, 106, 20, 146)
    for (let y = 120; y < 250; y += 22) (g.fillStyle = g.strokeStyle = '#1a1410'), glyph(g, 96, y, 16, Math.floor(rand(0, 8)))
  })
  const M = {
    crate: new THREE.MeshStandardMaterial({ map: crateTex, roughness: 0.9 }),
    clay: new THREE.MeshStandardMaterial({ color: 0xa8603c, roughness: 0.9 }),
    sack: new THREE.MeshStandardMaterial({ color: 0x7a6448, roughness: 1, flatShading: true }),
    drum: new THREE.MeshStandardMaterial({ color: 0x3a5a6a, roughness: 0.6, metalness: 0.4 }),
    canvas: new THREE.MeshStandardMaterial({ color: 0xd8c8a0, roughness: 1, side: THREE.DoubleSide }),
    paper: new THREE.MeshStandardMaterial({ color: 0xe8e0cc, roughness: 1 }),
    iron: new THREE.MeshStandardMaterial({ color: 0x3a3836, roughness: 0.6, metalness: 0.6 }),
    bronze: new THREE.MeshStandardMaterial({ color: 0x8a6030, roughness: 0.4, metalness: 0.7, side: THREE.DoubleSide }),
    basalt: new THREE.MeshStandardMaterial({ color: 0x2e2a2a, roughness: 0.5 }),
    hide: new THREE.MeshStandardMaterial({ color: 0xb08a5c, roughness: 1 }),
    rug: new THREE.MeshStandardMaterial({ color: 0x9a2a1c, roughness: 1 }),
    linen: new THREE.MeshStandardMaterial({ map: linenTex, roughness: 1 }),
    coffin: new THREE.MeshStandardMaterial({ map: coffinTex, roughness: 0.6 }),
    lamp: new THREE.MeshBasicMaterial({ color: glow(0xffe6b0, 2) }),
  }
  const props = solids(h)
  const decor = solids(sandAt) // out on the sand, where nobody walks: not solid
  const KIT: Record<string, (put: Put, r: number) => void> = {
    crates(put, r) {
      const s = 0.7 + r * 0.3
      put(M.crate, box(s, s, s))
      if (r > 0.55) put(M.crate, box(0.5, 0.5, 0.5).rotateY(0.4), 0.1, s)
    },
    jars(put, r) {
      put(M.clay, jar(0.9 + r * 0.3), -0.3, 0, 0)
      put(M.clay, jar(0.7), 0.3, 0, 0.1)
      if (r > 0.5) put(M.clay, jar(0.55), 0.05, 0, -0.35)
    },
    sacks(put, r) {
      for (const [x, z, s] of [[-0.35, 0, 1], [0.35, 0.05, 0.9], [0, -0.3, 0.8]].slice(0, r > 0.5 ? 3 : 2)) put(M.sack, ball(0.35 * s, 0.27 * s, 0.3 * s, x, 0.2 * s, z))
    },
    drums: (put, r) => (put(M.drum, cyl(0.3, 0.9)), r > 0.5 && put(M.drum, cyl(0.3, 0.9), 0.65, 0, 0.05)),
    desk(put) { // a camp table of papers, and a stool
      put(wood, box(1.4, 0.75, 0.7))
      put(M.paper, box(0.5, 0.01, 0.35).rotateY(0.2), -0.2, 0.75)
      put(M.lamp, cyl(0.06, 0.18, 8), 0.45, 0.75, 0.15)
      put(wood, box(0.42, 0.45, 0.42), 0.1, 0, -0.75)
    },
    sieve(put) { // a sieve on legs, the sifted sand heaped under it
      for (const x of [-0.5, 0.5]) for (const z of [-0.3, 0.3]) put(wood, box(0.07, 0.8, 0.07), x, 0, z)
      put(wood, box(1.2, 0.1, 0.8), 0, 0.8)
      put(M.iron, box(1.05, 0.02, 0.65), 0, 0.86)
      put(sand, ball(0.5, 0.25, 0.4, 0, 0, 0))
    },
    trays(put, r) { // a trestle table of finds: potsherds laid out in trays
      put(wood, box(1.5, 0.08, 0.7), 0, 0.75)
      for (const x of [-0.65, 0.65]) put(wood, box(0.08, 0.75, 0.6), x)
      for (const x of [-0.4, 0.35]) put(wood, box(0.55, 0.06, 0.45), x, 0.83)
      for (let i = 0; i < 6; i++) put(M.clay, new THREE.DodecahedronGeometry(0.06 + 0.03 * ((i * 7 + Math.floor(r * 10)) % 3)).scale(1, 0.4, 1), -0.55 + i * 0.2, 0.9, ((i * 0.37 + r) % 0.3) - 0.15)
    },
    scaffold(put) { // shoring: posts, a beam, a brace and a plank
      for (const x of [-0.7, 0.7]) put(wood, box(0.16, 2.6, 0.16), x, 0, 0.2)
      put(wood, box(1.7, 0.16, 0.2), 0, 2.4, 0.2)
      put(wood, rod(V(-0.7, 0.2, 0.2), V(0.7, 2.3, 0.2), 0.06))
      put(wood, box(1.6, 0.06, 0.8), 0, 1.4, 0.1)
    },
    lamp(put) { // a work lamp on a tripod, shining out into the room
      for (let k = 0; k < 3; k++) put(M.iron, rod(V(Math.cos((k * 2 * Math.PI) / 3) * 0.4, 0, Math.sin((k * 2 * Math.PI) / 3) * 0.4), V(0, 1.6, 0), 0.025))
      put(M.iron, box(0.4, 0.3, 0.25), 0, 1.5)
      put(M.lamp, box(0.32, 0.22, 0.02), 0, 1.54, -0.13)
    },
    gold(put, r) { // a heap of gold, and ingots stacked by it
      put(gold, new THREE.SphereGeometry(1, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(0.5 + r * 0.3, 0.3 + r * 0.15, 0.45))
      for (let i = 0; i < 3; i++) put(gold, box(0.28, 0.09, 0.13), 0.6 + (i % 2) * 0.04, 0.09 * i, -0.1)
    },
    chest(put, r) {
      put(wood, box(0.9, 0.5, 0.55))
      put(wood, new THREE.CylinderGeometry(0.275, 0.275, 0.9, 12, 1, false, 0, Math.PI).rotateZ(Math.PI / 2), 0, 0.5)
      put(gold, box(0.92, 0.06, 0.57), 0, 0.44)
      put(gold, box(0.12, 0.14, 0.04), 0, 0.38, -0.29)
      if (r > 0.5) put(gold, jar(0.5), 0.75)
    },
    statue(put, r) { // a seated king, black stone and gold (or all gold)
      const stone = r > 0.6 ? gold : M.basalt
      put(stone, box(0.62, 0.25, 0.8))
      put(stone, box(0.5, 0.55, 0.5), 0, 0.25, 0.1) // the throne
      put(stone, box(0.42, 0.14, 0.45), 0, 0.68, -0.15) // the lap
      put(stone, box(0.4, 0.45, 0.14), 0, 0.25, -0.33) // the shins
      put(stone, taper(new THREE.BoxGeometry(0.44, 0.6, 0.24), 0.8), 0, 1.1, 0.12)
      put(gold, box(0.38, 0.07, 0.27), 0, 1.3, 0.12) // the collar
      put(stone, box(0.2, 0.24, 0.2), 0, 1.4, 0.1)
      put(gold, taper(new THREE.BoxGeometry(0.36, 0.34, 0.26), 0.6), 0, 1.6, 0.13) // the headcloth
    },
    mummy(put) { // in a niche cut in the rock: a bench, and the wrapped dead on it
      for (const x of [-1.1, 1.1]) put(rock, box(0.3, 1.7, 0.45), x, 0, 0.15)
      put(rock, box(2.5, 0.3, 0.45), 0, 1.7, 0.15)
      put(rock, box(1.95, 0.45, 0.7), 0, 0, 0.05)
      put(M.linen, new THREE.CapsuleGeometry(0.2, 1.3, 4, 10).rotateZ(Math.PI / 2).scale(1, 0.8, 1), 0, 0.6, 0.05)
    },
    coffin(put, r) { // a painted coffin stood against the wall
      put(M.coffin, new THREE.CapsuleGeometry(0.3, 1.25, 6, 16).scale(1, 1, 0.6), 0, 0.93, 0.1)
      if (r > 0.5) put(M.clay, jar(0.45), 0.55, 0, -0.1)
    },
  }
  const KITS: Record<string, string[]> = {
    Oasis: ['jars', 'sacks'],
    Dock: ['crates', 'sacks', 'jars'],
    'Pump House': ['drums', 'crates'],
    'Dig Office': ['desk', 'crates', 'lamp'],
    Temple: ['jars', 'statue'],
    'Dig Site': ['sieve', 'trays', 'crates', 'scaffold', 'lamp'],
    Antechamber: ['crates', 'lamp', 'jars'],
    Treasury: ['gold', 'chest', 'statue', 'gold'],
    Catacombs: ['mummy', 'coffin', 'jars'],
    Sphinx: [],
    "King's Chamber": [],
  }
  for (const { x, z, area, wall } of spots) {
    const kit = KITS[area.name] ?? ['crates']
    if (kit.length) KIT[kit[(rng() * kit.length) | 0]](props.at(x, z, wall), rng())
  }

  // Camels lying down, the length of them along x, their heads to +x.
  const camel = (put: Put) => {
    put(M.hide, ball(1, 0.48, 0.5, 0, 0.55, 0))
    put(M.hide, ball(0.45, 0.4, 0.36, -0.05, 0.95, 0)) // the hump
    put(M.rug, ball(0.62, 0.3, 0.54, -0.05, 0.78, 0)) // a blanket over it
    put(M.hide, box(1.8, 0.24, 1.15)) // the legs folded under
    for (const [x, z] of [[0.75, -0.55], [0.75, 0.55], [-0.75, -0.55], [-0.75, 0.55]]) put(M.hide, ball(0.17, 0.14, 0.2, x, 0.14, z)) // knees
    put(M.hide, ball(0.4, 0.4, 0.34, 0.8, 0.62, 0)) // the chest
    put(M.hide, rod(V(0.75, 0.75, 0), V(1.3, 0.85, 0), 0.15, 8)) // the neck, low and forward, then up
    put(M.hide, rod(V(1.3, 0.85, 0), V(1.42, 1.45, 0), 0.11, 8))
    put(M.hide, ball(0.34, 0.14, 0.13, 1.6, 1.48, 0))
    for (const z of [-0.07, 0.07]) put(M.hide, ball(0.04, 0.07, 0.03, 1.3, 1.62, z)) // ears
    put(M.hide, rod(V(-0.98, 0.7, 0), V(-1.1, 0.25, 0), 0.04)) // the tail
  }
  camel(props.at(55, 30.6, [0, 1], 0.35))
  camel(props.at(69.2, 30.6, [0, 1], -0.3))
  camel(decor.at(93.8, 20.2, [0, 1], 2.5))
  // The expedition's tents, past the dig office: ridge tents of canvas on poles.
  for (const [x, z, turn, s] of [[82, 17.8, 0.1, 1.4], [91.5, 17.8, -0.15, 1.2], [95.5, 9, Math.PI / 2, 1.4]]) {
    const put = decor.at(x, z, [0, 1], turn, sandAt(x, z) - 0.05)
    put(M.canvas, new THREE.CylinderGeometry(s, s, 3, 3).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2), 0, s / 2)
    for (const x of [-1.6, 1.6]) put(wood, box(0.06, s * 1.5 + 0.3, 0.06), x)
  }

  // The Temple: a hall of papyrus columns, painted, and braziers in the corners (the oil lamps the crew light).
  const colTex = canvasTexture(256, 256, g => {
    g.fillStyle = '#c8a878'
    g.fillRect(0, 0, 256, 256)
    ;['#2a5a9a', '#e0cc98', '#a83a2a', '#e0cc98', '#3a7a5a', '#e0cc98'].forEach((c, i) => ((g.fillStyle = c), g.fillRect(0, 6 + i * 7, 256, 7)))
    for (let c = 0; c < 4; c++)
      for (let k = 0; k < 4; k++) (g.fillStyle = g.strokeStyle = ['#1a1410', '#2a5a9a', '#a83a2a'][(c + k) % 3]), glyph(g, 32 + c * 64, 84 + k * 36, 26, Math.floor(rand(0, 8)))
    g.fillStyle = '#4a2418'
    g.fillRect(0, 236, 256, 20)
    for (let i = 0; i < 1500; i++) (g.fillStyle = Math.random() < 0.5 ? '#ffffff12' : '#0000001a'), g.fillRect(rand(0, 256), rand(0, 256), rand(1, 4), rand(1, 3))
  })
  const pillar = new THREE.MeshStandardMaterial({ map: colTex, roughness: 0.9 })
  const lotus = new THREE.MeshStandardMaterial({ color: 0x4a8a72, roughness: 0.9 }) // the capitals, painted green
  const column = (put: Put) => {
    put(blocks, cyl(0.78, 0.18, 16))
    put(pillar, new THREE.CylinderGeometry(0.56, 0.62, 2.5, 16).translate(0, 1.25, 0), 0, 0.18)
    put(lotus, new THREE.CylinderGeometry(0.82, 0.56, 0.45, 16).translate(0, 0.225, 0), 0, 2.68)
    put(blocks, box(1.3, 0.27, 1.3), 0, 3.13)
  }
  for (const [x, z] of [[83.5, 25.5], [91.5, 25.5], [83.5, 30.5], [91.5, 30.5]]) column(props.at(x, z))
  const fires: THREE.Vector3[] = [] // where a flame burns: braziers, then torches
  for (const [x, z] of [[81.3, 23.3], [93.7, 23.3], [93.7, 33.7], [81.3, 31.2]]) {
    const put = props.at(x, z)
    for (let k = 0; k < 3; k++) put(M.bronze, rod(V(Math.cos((k * 2 * Math.PI) / 3) * 0.3, 0, Math.sin((k * 2 * Math.PI) / 3) * 0.3), V(0, 0.95, 0), 0.03))
    put(M.bronze, new THREE.SphereGeometry(0.3, 12, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), 0, 1.15)
    fires.push(V(x, h(x, z)! + 1.25, z))
  }
  // The King's Chamber: the granite sarcophagus, its lid pushed askew.
  {
    const put = props.at(24.4, 53.6)
    put(granite, box(2.4, 0.95, 1.1))
    put(granite, box(2.45, 0.18, 1.15).rotateY(0.18), 0.35, 0.95, -0.12)
  }
  // The Sphinx's court: a stele between the paws, against its breast: a winged sun, two sphinxes, rows of text.
  {
    const tex = canvasTexture(256, 512, g => {
      // 1.8 m across by 3.1 m up, from the ground
      g.fillStyle = '#c8aa80'
      g.fillRect(0, 0, 256, 512)
      for (let i = 0; i < 2000; i++) (g.fillStyle = Math.random() < 0.5 ? '#ffffff14' : '#0000001c'), g.fillRect(rand(0, 256), rand(0, 512), rand(1, 4), rand(1, 3))
      g.fillStyle = g.strokeStyle = '#6a4a2a'
      g.beginPath(), g.arc(128, 70, 14, 0, Math.PI * 2), g.fill()
      for (const s of [-1, 1]) g.beginPath(), g.moveTo(128 + s * 14, 66), g.quadraticCurveTo(128 + s * 60, 50, 128 + s * 96, 70), g.lineTo(128 + s * 14, 76), g.fill() // its wings
      g.fillRect(16, 110, 224, 3)
      for (const s of [-1, 1]) {
        const inner = 128 + s * 20 // two sphinxes lying face to face
        g.fillRect(s < 0 ? inner - 70 : inner, 170, 70, 22)
        g.fillRect(s < 0 ? inner - 14 : inner, 140, 14, 32)
      }
      g.fillRect(16, 210, 224, 3)
      for (let row = 0; row < 7; row++) for (let c = 0; c < 9; c++) glyph(g, 28 + c * 25, 236 + row * 30, 18, Math.floor(rand(0, 8)))
    })
    tex.repeat.set(1 / 1.8, 1 / 3.1)
    tex.offset.x = 0.5
    const shape = new THREE.Shape().moveTo(-0.9, 0).lineTo(0.9, 0).lineTo(0.9, 2.2).absarc(0, 2.2, 0.9, 0, Math.PI, false).lineTo(-0.9, 0)
    props.at(58.5, 49.45)(new THREE.MeshStandardMaterial({ map: tex, roughness: 1 }), new THREE.ExtrudeGeometry(shape, { depth: 0.35, bevelEnabled: false }).translate(0, 0, -0.175))
  }
  // The dig site: a fallen column, in drums.
  {
    const put = props.at(80.5, 56.6)
    for (const [x, z, turn] of [[-1.15, 0, 0], [0, 0.08, 0.06], [1.2, -0.1, -0.1]]) put(pillar, new THREE.CylinderGeometry(0.55, 0.55, 1, 14).rotateZ(Math.PI / 2).rotateY(turn), x, 0.55, z)
  }
  colliders.add(...props.meshes())
  group.add(...decor.meshes())

  // ---- Torches and cobwebs ------------------------------------------------------------------------------------------------
  // On the walls of the tombs and the tunnels, a torch in an iron bracket every few metres. The flames are glowing
  // points; a few of them along the passages (the rooms have their own lights) light the walls round them, flickering.
  const brackets: THREE.BufferGeometry[] = [], webs = surfaces(), lamps: THREE.PointLight[] = []
  const webMat = new THREE.MeshStandardMaterial({
    map: canvasTexture(128, 128, g => {
      // spun out from the corner (top left): spokes, and threads sagging between them
      g.strokeStyle = '#ffffffb0'
      const spoke = (k: number) => (k / 6) * (Math.PI / 2)
      for (let k = 0; k <= 6; k++) g.beginPath(), g.moveTo(0, 0), g.lineTo(Math.cos(spoke(k)) * 180, Math.sin(spoke(k)) * 180), g.stroke()
      for (let r = 14; r < 125; r += rand(8, 14)) {
        g.beginPath()
        g.moveTo(r, 0)
        for (let k = 1; k <= 6; k++) g.quadraticCurveTo(Math.cos((spoke(k) + spoke(k - 1)) / 2) * r * 0.85, Math.sin((spoke(k) + spoke(k - 1)) / 2) * r * 0.85, Math.cos(spoke(k)) * r, Math.sin(spoke(k)) * r)
        g.stroke()
      }
    }),
    color: 0xd0c8b8,
    alphaTest: 0.3,
    side: THREE.DoubleSide,
    roughness: 1,
  })
  const torches: { p: THREE.Vector3; n: P; area: Area }[] = []
  for (const e of edges) {
    if (e.area.kind !== 'cave' || e.area.name === 'Temple') continue
    const mx = (e.a[0] + e.b[0]) / 2, mz = (e.a[1] + e.b[1]) / 2, floor = (e.ya + e.yb) / 2, n = V(e.n[0], 0, e.n[1])
    if (rough(e.area) && Math.random() < 0.12) {
      // a web across the corner where the wall meets the roof
      const j = V(mx, floor + CAVE_H - 0.03, mz).addScaledVector(n, 0.03), w = j.clone().add(V(0, -0.9, 0)), c = j.clone().addScaledVector(n, 0.9)
      webs.quad(webMat, [j, w, w.clone().addScaledVector(n, 0.9), c].map(p => p.toArray()), [[0, 1], [0, 0], [1, 0], [1, 1]])
    }
    const base = V(mx, floor + 1.7, mz)
    if (torches.some(t => t.p.distanceTo(base) < 4.5)) continue
    const tip = base.clone().addScaledVector(n, 0.3).add(V(0, 0.3, 0))
    brackets.push(rod(base, tip, 0.035), new THREE.CylinderGeometry(0.075, 0.045, 0.14, 8).translate(tip.x, tip.y + 0.05, tip.z))
    torches.push({ p: V(tip.x, tip.y + 0.22, tip.z), n: e.n, area: e.area })
  }
  for (const t of torches) {
    if (t.area.name !== 'Hall' || lamps.length >= 8 || lamps.some(l => l.position.distanceTo(t.p) < 10)) continue
    const l = new THREE.PointLight(0xff9040, 4, 9, 1.2)
    l.position.copy(t.p).add(V(t.n[0] * 0.3, 0, t.n[1] * 0.3))
    l.userData = { color: 0xff9040, intensity: 4 } // world.ts hands it to main.ts with the room lights: it dies in a blackout
    lamps.push(l)
  }
  fires.push(...torches.map(t => t.p))
  // a soft blob, gone by `r` of the way out: the glow round a flame fades before the wall cuts its square off
  const blob = (r: number) =>
    canvasTexture(64, 64, g => {
      const s = g.createRadialGradient(32, 34, 0, 32, 34, 32 * r)
      s.addColorStop(0, '#ffffff')
      s.addColorStop(0.3, '#ffffffa0')
      s.addColorStop(1, '#ffffff00')
      g.fillStyle = s
      g.fillRect(0, 0, 64, 64)
    })
  const fireCol = new Float32Array(fires.length * 3)
  const flameGeo = new THREE.BufferGeometry().setFromPoints(fires).setAttribute('color', new THREE.BufferAttribute(fireCol, 3))
  const flame = (size: number, map: THREE.Texture, opacity: number) => new THREE.Points(flameGeo, new THREE.PointsMaterial({ size, map, vertexColors: true, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false }))
  group.add(new THREE.Mesh(mergeGeometries(brackets), M.iron), ...webs.meshes(), flame(0.45, blob(0.95), 1), flame(1, blob(0.6), 0.35), ...lamps)

  // ---- The Nile -----------------------------------------------------------------------------------------------------------
  // Feluccas: one moored by the jetty, its sail furled on the yard; others sailing slowly by under their lateen sails.
  const boats: { g: THREE.Group; x: number; v: number; p: number }[] = []
  {
    const hull = new THREE.MeshStandardMaterial({ color: 0x4a3220, roughness: 0.9, side: THREE.DoubleSide })
    const sail = new THREE.MeshStandardMaterial({ color: 0xe8dcc0, roughness: 1, side: THREE.DoubleSide })
    const felucca = (rigged: boolean) => {
      const b = new THREE.Group()
      b.add(new THREE.Mesh(new THREE.SphereGeometry(1, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI).scale(0.95, 0.7, 3.3).translate(0, 0.45, 0), hull))
      b.add(new THREE.Mesh(rod(V(0, 0, -0.9), V(0, 6.5, -0.9), 0.07), wood))
      if (rigged) {
        const lo = V(0, 1.3, -3.6), hi = V(0, 8.6, 2.8), clew = V(0, 1.4, 2.6), belly = lo.clone().add(hi).add(clew).divideScalar(3).add(V(0.6, 0, 0))
        const canvas = new THREE.BufferGeometry().setFromPoints([lo, hi, belly, hi, clew, belly, clew, lo, belly]) // bellying out to one side
        canvas.computeVertexNormals()
        b.add(new THREE.Mesh(rod(lo, hi, 0.05), wood), new THREE.Mesh(canvas, sail))
      } else b.add(new THREE.Mesh(rod(V(0, 1.1, -3), V(0, 1.4, 2.8), 0.06), wood), new THREE.Mesh(ball(0.18, 0.18, 2.6, 0, 1.4, -0.1), sail))
      group.add(b)
      return b
    }
    felucca(false).position.set(36.2, -0.25, -0.4)
    for (const [x, z, v] of [[10, -8, 0.5], [70, -15, -0.35], [110, -6, 0.25]]) {
      const g = felucca(true)
      g.userData.noShadow = true // sailing
      g.position.set(x, -0.25, z)
      g.rotation.y = (Math.sign(v) * Math.PI) / 2
      boats.push({ g, x, v, p: rand(0, 6) })
    }
  }

  group.add(new THREE.HemisphereLight(0x9aa0d8, 0x8a6040, 2.6)) // the sky's last light, and the warm sand

  // Floors: packed sand on the paths, stone slabs on the causeway and in the tombs, planks on the jetty and the scaffold.
  const path = floorMat(4, paint.concrete('#b48c5c', 8), { roughness: 1 })
  const slabs = floorMat(2, paint.tiles('#c8b088', '#7a6448', 2))
  const tomb = floorMat(2, paint.tiles('#a88a62', '#4a3a28', 3))
  const planks = floorMat(3, paint.planks('#7a5a38', 6))
  const ROOMS: Record<string, THREE.Material> = {
    Dock: planks,
    'Dig Office': planks,
    'Pump House': floorMat(2, paint.tiles('#9a6444', '#4a2c1c', 4)),
    Temple: slabs,
    Sphinx: slabs,
    "King's Chamber": floorMat(2, paint.tiles('#6a5a60', '#2a2028', 2)), // granite
    Treasury: floorMat(2, paint.tiles('#a88440', '#4a3818', 3)),
    Catacombs: floorMat(4, paint.concrete('#6e6050', 16)),
    'Dig Site': floorMat(4, paint.concrete('#8a6a48', 20)),
  }
  const floors = new Map<Area, THREE.Material>()
  let shading: ReturnType<typeof paintLights> | undefined
  return {
    sky: parseInt(FOG.slice(1), 16),
    backdrop,
    clear: 0.45, // no haze over the camp (`sight` in shared/maps.ts), but when the lights go out it closes in from here
    moon: { color: 0xd0d8ff, intensity: 3, dir: MOON.toArray() },
    floor: a => floors.get(a) ?? floors.set(a, ROOMS[a.name] ?? (a.kind === 'bridge' ? planks : a.kind === 'cave' ? tomb : a.name === 'Hall' ? slabs : path)).get(a)!,
    ground: sand,
    water,
    side: top => (top.lintel || top.area?.kind === 'bridge' ? null : top.cave ? wallOf(top.room) : top.area ? blocks : sand), // lintels: the lids close the caves over
    roof: a => ROOFS[a.name] ?? (rough(a) ? rock : ceiling),
    metal: new THREE.MeshStandardMaterial({ color: 0x8a7a68, roughness: 0.6, metalness: 0.3 }),
    hatch: new THREE.MeshStandardMaterial({ map: slats('#8a7458', '#241a10'), roughness: 0.9 }),
    light: 6,
    relief,
    // The painted look (painted.ts): the rooms' lights and the passages' torches lit in the shaders (the torches are
    // among the room lights, world.ts found them in the group, so they still die in a blackout; out of the scene now),
    // the haze warmer toward the afterglow, glow from the frame's mip levels instead of bloom, shafts from the afterglow.
    shade: (world, lights) => {
      for (const l of lamps) l.removeFromParent()
      shading = paintLights(world, lights, GLOW, new THREE.Color(1.4, 1.0, 0.72), LOW_AIR)
    },
    post: { glow: 1, shafts: 0.35, sun: GLOW },
    update(t) {
      for (let i = 0; i < fires.length; i++) {
        const f = 0.75 + 0.25 * Math.sin(t * 13 + i * 2.1) * Math.sin(t * 7.7 + i), o = i * 3
        ;(fireCol[o] = 2.4 * f), (fireCol[o + 1] = 1.25 * f * f), (fireCol[o + 2] = 0.35 * f)
      }
      flameGeo.attributes.color.needsUpdate = true
      lamps.forEach((l, i) => (l.userData.intensity = 4 * (0.85 + 0.15 * Math.sin(t * 11 + i * 3) * Math.sin(t * 4.3 + i))))
      shading?.update()
      for (const b of boats) {
        b.g.position.x = -60 + ((((b.x + 60 + t * b.v) % 220) + 220) % 220) // down the river and round again
        b.g.position.y = -0.25 + Math.sin(t * 0.9 + b.p) * 0.05
        b.g.rotation.z = Math.sin(t * 0.7 + b.p) * 0.03
      }
    },
  }
}
