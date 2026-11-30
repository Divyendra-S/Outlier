import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { mainRects, type Area } from '../../../shared/maps'
import { CAVE_H, box, canvasTexture, cyl, equirect, floorMat, glow, instances, paint, rand, slats, solids, type Kit, type Theme } from './kit'

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
const FOG = '#0d1a1c' // night mist: far walls fade into it, in front of the darker treeline
const MOON = new THREE.Vector3(0.6, 0.55, 0.55).normalize() // where the moon hangs in the backdrop, and where the moonlight comes from
type List = Parameters<typeof instances>[2]

// Jungle Outpost: a river valley at night, ringed by mountains. No walls, only jungle: hedges of leaves, palms and
// big trees along every trail, rock cliffs up to the ridge and the mesa, caves through the mountain, a waterfall,
// rope bridges, a treehouse, glowing mushrooms and crystals where the neon would be, fireflies.
export function jungle({ m, W, D, M: margin, at, cell, h, walls, edges, group, colliders, spots, rng }: Kit): Theme {
  const backdrop = equirect(g => {
    const sky = g.createLinearGradient(0, 0, 0, 1024)
    sky.addColorStop(0, '#000208')
    sky.addColorStop(0.6, '#061428')
    sky.addColorStop(1, '#16344c')
    g.fillStyle = sky
    g.fillRect(0, 0, 4096, 1024)
    g.fillStyle = FOG
    g.fillRect(0, 1024, 4096, 1024)
    for (let i = 0; i < 2500; i++) (g.fillStyle = `rgba(220,230,255,${rand(0.15, 0.9)})`), g.fillRect(rand(0, 4096), rand(0, 1) ** 1.5 * 900, rand(1, 3), rand(1, 3))
    // equirect: u = atan2(z, x) / 2π + 0.5 across, v = asin(y) / π + 0.5 up
    const mx = (Math.atan2(MOON.z, MOON.x) / (2 * Math.PI) + 0.5) * 4096
    const my = (0.5 - Math.asin(MOON.y) / Math.PI) * 2048
    const halo = g.createRadialGradient(mx, my, 30, mx, my, 300)
    halo.addColorStop(0, '#cfe0ff40')
    halo.addColorStop(1, '#cfe0ff00')
    g.fillStyle = halo
    g.fillRect(mx - 300, my - 300, 600, 600)
    g.fillStyle = '#f2eedc'
    g.beginPath()
    g.arc(mx, my, 36, 0, Math.PI * 2)
    g.fill()
    // Ridges, far to near: blue mountains, dark hills, then the treeline in the fog color (so far walls melt into it).
    // Whole-number frequencies across the width, so the seam at the back joins up.
    for (const [base, amp, color, ks] of [[250, 140, '#0f2438', [2, 5, 13]], [120, 70, '#081416', [3, 8, 19]], [40, 20, '#030806', [11, 29, 71]]] as const) {
      const ph = ks.map(() => rand(0, 6))
      g.fillStyle = color
      g.beginPath()
      g.moveTo(0, 1100)
      for (let x = 0; x <= 4096; x += 8) g.lineTo(x, 1024 - base - amp * ks.reduce((h, k, i) => h + Math.sin((2 * Math.PI * k * x) / 4096 + ph[i]) / (i + 1.5), 0))
      g.lineTo(4096, 1100)
      g.fill()
    }
    for (let x = 0; x < 4096; x += rand(5, 14)) {
      const h = rand(20, 80)
      g.beginPath()
      g.moveTo(x - h * 0.25, 1000)
      g.lineTo(x, 1000 - h)
      g.lineTo(x + h * 0.25, 1000)
      g.fill() // treetops
    }
  })

  // Rock: strata, cracks, moss creeping down from the top. Tiles every 4 m along and up a cliff.
  const rockTex = canvasTexture(256, 256, g => {
    g.fillStyle = '#2b2d28'
    g.fillRect(0, 0, 256, 256)
    for (let y = 0; y < 256; y += rand(10, 26)) (g.fillStyle = `hsl(${rand(60, 110)} ${rand(4, 12)}% ${rand(14, 26)}%)`), g.fillRect(0, y, 256, rand(6, 20))
    for (let i = 0; i < 900; i++) (g.fillStyle = Math.random() < 0.5 ? '#ffffff0c' : '#00000022'), g.fillRect(rand(0, 256), rand(0, 256), rand(2, 8), 2)
    g.strokeStyle = '#0c0d0a'
    for (let i = 0; i < 10; i++) {
      g.lineWidth = rand(1, 3)
      g.beginPath()
      let x = rand(0, 256), y = 0
      g.moveTo(x, y)
      while (y < 256) g.lineTo((x += rand(-14, 14)), (y += rand(8, 24)))
      g.stroke()
    }
    for (let i = 0; i < 260; i++) (g.fillStyle = `hsla(${rand(85, 125)}, 45%, ${rand(14, 26)}%, ${rand(0.3, 0.8)})`), g.fillRect(rand(0, 256), rand(0, 256) ** 1.4 / 4, rand(3, 9), rand(3, 9)) // moss, thickest at the top
  })
  rockTex.repeat.set(0.25, 0.25) // v counts up in metres
  const rock = new THREE.MeshStandardMaterial({ map: rockTex, roughness: 1 })
  const caveRock = new THREE.MeshStandardMaterial({ map: rockTex, color: 0x8a8aa0, roughness: 0.9 })
  const soil = canvasTexture(256, 256, g => {
    g.fillStyle = '#1e1a12'
    g.fillRect(0, 0, 256, 256)
    for (let i = 0; i < 2500; i++) {
      g.fillStyle = Math.random() < 0.4 ? `hsl(${rand(80, 130)} 40% ${rand(12, 24)}%)` : `hsl(30 30% ${rand(8, 20)}%)`
      g.fillRect(rand(0, 256), rand(0, 256), rand(1, 4), rand(1, 4))
    }
  })
  soil.repeat.set(0.25, 0.25)
  const plankTex = canvasTexture(128, 128, g => paint.planks('#5a4126', 6)(g))
  plankTex.repeat.set(0.5, 0.5)
  const planks = new THREE.MeshStandardMaterial({ map: plankTex, roughness: 0.9 })

  // Water: the river and pool scroll; the waterfall pours down its face.
  const waves = canvasTexture(64, 256, g => {
    g.fillStyle = '#8fd8ff'
    for (let i = 0; i < 40; i++) g.fillRect(rand(0, 64), rand(0, 256), rand(6, 20), 2)
  })
  waves.repeat.set(0.25, 0.125)
  const water = new THREE.MeshStandardMaterial({ color: 0x0e3a4a, emissive: 0x0b3040, emissiveMap: waves, roughness: 0.1, metalness: 0.2 })
  const streaks = canvasTexture(64, 256, g => {
    g.fillStyle = '#6aa8c8'
    g.fillRect(0, 0, 64, 256)
    for (let i = 0; i < 90; i++) (g.fillStyle = `rgba(230,245,255,${rand(0.3, 0.9)})`), g.fillRect(rand(0, 64), rand(0, 256), rand(1, 4), rand(20, 90))
  })
  streaks.repeat.set(0.5, 0.25)
  const fall = new THREE.MeshStandardMaterial({ map: streaks, emissive: 0x4a7a90, emissiveMap: streaks, roughness: 0.2, transparent: true, opacity: 0.9 })

  const leaves = new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.9 })
  // Undergrowth: big leaves on two crossed cards, cut out of a painted texture (what makes it read as jungle, not blobs).
  const leafTex = canvasTexture(256, 256, g => {
    for (let i = 0; i < 16; i++) {
      const a = rand(-1.25, 1.25), len = rand(90, 125), wide = rand(18, 30)
      g.save()
      g.translate(128 + rand(-20, 20), 256)
      g.rotate(a)
      g.fillStyle = `hsl(${rand(95, 135)} ${rand(40, 60)}% ${rand(22, 40)}%)`
      g.beginPath()
      g.moveTo(0, 0)
      g.quadraticCurveTo(wide, -len * 0.5, 0, -len)
      g.quadraticCurveTo(-wide, -len * 0.5, 0, 0)
      g.fill()
      g.strokeStyle = '#ffffff30'
      g.lineWidth = 2
      g.beginPath(), g.moveTo(0, 0), g.lineTo(0, -len * 0.95), g.stroke() // midrib
      g.restore()
    }
  })
  const undergrowth = new THREE.MeshStandardMaterial({ map: leafTex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8 })
  const card = mergeGeometries([0, Math.PI / 2].map(r => new THREE.PlaneGeometry(1.8, 1.8).translate(0, 0.9, 0).rotateY(r)))
  const plants: List = []
  const plant = (x: number, y: number, z: number, k = 1) => plants.push({ p: V(x, y, z), s: V(1, rand(0.8, 1.5), 1).multiplyScalar(rand(0.7, 1.2) * k), r: rand(0, 6), c: new THREE.Color().setHSL(rand(0.22, 0.36), 0.5, rand(0.45, 0.7)) })
  const bark = new THREE.MeshStandardMaterial({ color: 0x3a2a1c, flatShading: true, roughness: 1 })
  const green = (l = 0.17) => new THREE.Color().setHSL(rand(0.24, 0.37), 0.55, l * rand(0.7, 1.3))
  const bushes: List = [], trunks: List = [], crowns: List = [], palms: List = [], fronds: List = [], ferns: List = [], vines: List = []
  const look = mainRects(m).find(a => a.name === 'Lookout')!
  const far = (x: number, z: number) => Math.hypot(x - look.x - look.w / 2, z - look.z - look.d / 2)
  const clear = (x: number, z: number) => far(x, z) > 9 // the lookout tree stands alone
  const tree = (x: number, z: number, y: number, big = 1) => {
    if (!clear(x, z)) return
    const t = Math.min(rand(6, 11) * big, far(x, z) < 26 ? look.y - 6 - y : 99) // round it, the canopy stays below the deck: the view is over the treetops
    trunks.push({ p: V(x, y, z), s: V(big, t, big) })
    crowns.push({ p: V(x, y + t, z), s: V(1, 0.6, 1).multiplyScalar(rand(2, 3.4) * big), r: rand(0, 6), c: green(0.14) })
    if (big > 1) crowns.push({ p: V(x + rand(-1.5, 1.5), y + t * 0.75, z + rand(-1.5, 1.5)), s: V(1, 0.5, 1).multiplyScalar(rand(1.8, 2.6)), r: rand(0, 6), c: green(0.16) })
  }
  const palm = (x: number, z: number, y: number) => {
    if (!clear(x, z)) return
    const t = rand(4, 7), lean = rand(-0.25, 0.25)
    palms.push({ p: V(x, y, z), s: V(1, t, 1), r: lean })
    fronds.push({ p: V(x + Math.sin(lean) * t * 0.2, y + t, z), s: V(1, 1, 1).multiplyScalar(rand(0.8, 1.2)), r: rand(0, 6), c: green(0.2) })
  }

  // Along every edge of the floor that isn't floor: a hedge of leaves where the ground is level with it (the walls of
  // the trails), bushes and vines along the tops of cliffs, and trees and palms leaning in.
  for (const w of walls) {
    const x = w.x + 0.5 + w.away[0] * 0.25, z = w.z + 0.5 + w.away[1] * 0.25
    if (cell(w.x, w.z)?.kind === 'water') continue
    const level = w.y < w.hi + 1 && w.y > w.lo - 1
    if (level) {
      // a dark mass of leaves behind (it's what stops the eye), big leaves in front of it
      bushes.push({ p: V(x + w.away[0] * 0.2, w.y + 0.6, z + w.away[1] * 0.2), s: V(1, 1.1, 1).multiplyScalar(rand(0.7, 0.9)), r: rand(0, 6), c: green(0.12) })
      bushes.push({ p: V(x + w.away[0] * 0.4, w.y + rand(1.6, 2.2), z + w.away[1] * 0.4), s: V(1, 0.9, 1).multiplyScalar(rand(0.7, 1.05)), r: rand(0, 6), c: green(0.11) })
      plant(x - w.away[0] * 0.15, w.y, z - w.away[1] * 0.15)
      if (Math.random() < 0.5) plant(x + w.away[0] * 0.3, w.y + 0.6, z + w.away[1] * 0.3, 1.4)
      const r = Math.random()
      if (r < 0.08) tree(x + w.away[0] * 0.4, z + w.away[1] * 0.4, w.y, rand(1, 1.6))
      else if (r < 0.16) palm(x + w.away[0] * 0.3, z + w.away[1] * 0.3, w.y)
    } else if (w.y > w.hi) {
      // the top of a cliff over the floor: bushes on the rim, vines down the face
      if (Math.random() < 0.6) bushes.push({ p: V(x + w.away[0] * 0.3, w.y + 0.4, z + w.away[1] * 0.3), s: V(1, 0.7, 1).multiplyScalar(rand(0.8, 1.5)), r: rand(0, 6), c: green() })
      if (Math.random() < 0.45) vines.push({ p: V(w.x + 0.5 - w.away[0] * 0.45, w.y, w.z + 0.5 - w.away[1] * 0.45), s: V(1, Math.min(w.y - w.lo, rand(1.2, 3.5)), 1), c: green(0.22) })
      if (Math.random() < 0.06) tree(x + w.away[0], z + w.away[1], w.y)
    } else if (Math.random() < 0.3) {
      // the ground far below a bridge or the treehouse: undergrowth, and trees growing up past it
      bushes.push({ p: V(x, w.y + 0.6, z), s: V(1, 1.5, 1).multiplyScalar(rand(0.8, 1.3)), r: rand(0, 6), c: green() })
      if (Math.random() < 0.25) tree(x + w.away[0] * 1.5, z + w.away[1] * 1.5, w.y, rand(1, 1.4))
    }
  }
  // The rest of the land, away from the floor: forest (over the fog, it's what you see from up on the ridge).
  const touching = new Set(walls.map(w => w.x + w.z * W))
  for (let z = -margin; z < D + margin; z += 2)
    for (let x = -margin; x < W + margin; x += 2) {
      const c = cell(x, z)
      if (at(x, z) || (x >= 0 && x < W && touching.has(x + z * W)) || c?.kind === 'water' || Math.random() > 0.35) continue
      const y = c?.y ?? 0
      if (Math.random() < 0.75) tree(x + rand(0, 2), z + rand(0, 2), y, rand(1, 1.5))
      else palm(x + rand(0, 2), z + rand(0, 2), y)
    }

  // Along the foot of the walls: ferns, and mushrooms (in caves, crystals) that glow in the color of the area. On a drop
  // (a bridge, the treehouse, a ramp above the jungle floor): a rope rail on posts.
  const shrooms: List = [], crystals: List = []
  const rails: THREE.BufferGeometry[] = [], posts: List = []
  for (const e of edges) {
    const len = Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1])
    const pt = (t: number, inset: number) => V(e.a[0] + (e.b[0] - e.a[0]) * t + e.n[0] * inset, e.ya + (e.yb - e.ya) * t, e.a[1] + (e.b[1] - e.a[1]) * t + e.n[1] * inset)
    const floor = (e.ya + e.yb) / 2
    if (e.out < floor - 0.8) {
      const p = pt(0.5, 0.08)
      const rope = new THREE.BoxGeometry(len + 0.05, 0.04, 0.04).rotateY(-Math.atan2(e.b[1] - e.a[1], e.b[0] - e.a[0]))
      for (const y of [0.55, 1]) rails.push(rope.clone().translate(p.x, p.y + y, p.z))
      if (e.area.kind === 'bridge') rails.push(new THREE.BoxGeometry(len + 0.05, 0.3, 0.12).rotateY(-Math.atan2(e.b[1] - e.a[1], e.b[0] - e.a[0])).translate(p.x, p.y - 0.15, p.z)) // the deck's edge
      if (Math.random() < 0.6) {
        const q = pt(0, 0.08)
        const foot = q.y - e.out > 6 ? q.y - 0.4 : e.out // from the ground (or water) below, up through the rail; too high for that, a rail post
        posts.push({ p: V(q.x, foot, q.z), s: V(1, q.y + 1.1 - foot, 1) })
      }
      continue
    }
    if (e.area.kind === 'cave') {
      if (Math.random() < 0.35) {
        const p = pt(Math.random(), 0.15)
        for (let i = 0; i < 4; i++) crystals.push({ p: V(p.x + rand(-0.2, 0.2), p.y, p.z + rand(-0.2, 0.2)), s: V(1, rand(1, 3.5), 1).multiplyScalar(rand(0.5, 1.2)), r: rand(0, 6), c: glow(e.area.color, rand(0.7, 1.3)) })
      }
      continue
    }
    if (Math.random() < 0.25) {
      const p = pt(Math.random(), 0.1)
      ferns.push({ p: V(p.x, p.y + 0.25, p.z), s: V(1, rand(0.6, 1.4), 1), r: rand(0, 6), c: green(0.2) })
    }
    if (Math.random() < 0.3)
      for (let i = 0; i < 3; i++) {
        const p = pt(Math.random(), rand(0.03, 0.12))
        shrooms.push({ p: V(p.x, p.y + 0.04, p.z), s: V(1, 0.6, 1).multiplyScalar(rand(0.6, 1.4)), c: glow(e.area.color, 2.2) })
      }
  }
  // Caves: stalactites hanging from the roof.
  const drips: List = []
  for (let z = 0; z < D; z++)
    for (let x = 0; x < W; x++)
      if (at(x, z)?.kind === 'cave' && Math.random() < 0.3) drips.push({ p: V(x + rand(0, 1), h(x + 0.5, z + 0.5)! + CAVE_H, z + rand(0, 1)), s: V(1, rand(0.4, 1.6), 1).multiplyScalar(rand(0.6, 1.3)) })

  const frond = mergeGeometries(Array.from({ length: 7 }, (_, i) => new THREE.BoxGeometry(0.35, 0.03, 2.2).translate(0, 0, 1.1).rotateX(0.45).rotateY((i / 7) * Math.PI * 2)))
  group.add(
    instances(new THREE.IcosahedronGeometry(0.8, 1), leaves, bushes),
    instances(card, undergrowth, plants),
    instances(new THREE.CylinderGeometry(0.22, 0.4, 1, 7).translate(0, 0.5, 0), bark, trunks),
    instances(new THREE.IcosahedronGeometry(1, 0), leaves, crowns),
    instances(new THREE.CylinderGeometry(0.12, 0.2, 1, 6).translate(0, 0.5, 0).rotateZ(0.12), bark, palms),
    instances(frond, leaves, fronds),
    instances(new THREE.ConeGeometry(0.3, 0.6, 5), leaves, ferns),
    instances(new THREE.CylinderGeometry(0.03, 0.03, 1, 4).translate(0, -0.5, 0), leaves, vines),
    instances(new THREE.SphereGeometry(0.06, 6, 3, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshBasicMaterial(), shrooms),
    instances(new THREE.OctahedronGeometry(0.12, 0).scale(1, 2.5, 1).translate(0, 0.25, 0), new THREE.MeshBasicMaterial(), crystals),
    instances(new THREE.ConeGeometry(0.15, 0.8, 6).rotateX(Math.PI).translate(0, -0.4, 0), caveRock, drips),
    instances(new THREE.CylinderGeometry(0.06, 0.07, 1, 6).translate(0, 0.5, 0), bark, posts),
  )
  if (rails.length) group.add(new THREE.Mesh(mergeGeometries(rails), new THREE.MeshStandardMaterial({ color: 0x8a6a40, roughness: 1 })))

  // The waterfall: mist where the gorge pours into the pool.
  const mist: THREE.Vector3[] = []
  for (let z = 0; z < D; z++)
    for (let x = 0; x < W; x++) {
      const c = cell(x, z)
      if (c?.kind === 'water' && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => cell(x + dx, z + dz)?.kind === 'water' && cell(x + dx, z + dz)!.y > c.y + 1))
        for (let i = 0; i < 12; i++) mist.push(V(x + rand(0, 1), c.y + rand(0, 1.8), z + rand(0, 1)))
    }
  const puff = canvasTexture(64, 64, g => {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32)
    r.addColorStop(0, '#ffffff')
    r.addColorStop(1, '#ffffff00')
    g.fillStyle = r
    g.fillRect(0, 0, 64, 64)
  })
  const spray = new THREE.Points(new THREE.BufferGeometry().setFromPoints(mist), new THREE.PointsMaterial({ size: 1.4, map: puff, color: 0x9ab8c8, transparent: true, opacity: 0.22, depthWrite: false }))
  group.add(spray)

  // Fireflies drift and blink.
  const N = 320
  const flies = Array.from({ length: N }, () => [rand(0, W), rand(0.4, 2.6), rand(0, D), rand(0, 6)])
  for (const f of flies) f[1] += h(f[0], f[2]) ?? 0
  const pos = new Float32Array(N * 3)
  const col = new Float32Array(N * 3)
  const fliesGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(pos, 3)).setAttribute('color', new THREE.BufferAttribute(col, 3))
  const fireflies = new THREE.Points(fliesGeo, new THREE.PointsMaterial({ size: 0.15, map: puff, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }))
  fireflies.frustumCulled = false
  group.add(fireflies, new THREE.HemisphereLight(0x4a6a7a, 0x0a140a, 3.5))

  // Every camp has its own ground and its own kind of props along the edges (solid cover to hide behind),
  // and some a landmark: the radio mast (over the trees), the helicopter, the campfire, the generator, the treehouse, the altar.
  const crateTex = canvasTexture(128, 128, g => {
    g.fillStyle = '#6b4a2a'
    g.fillRect(0, 0, 128, 128)
    g.fillStyle = '#3d2a16'
    for (let y = 0; y < 128; y += 32) g.fillRect(0, y, 128, 3)
    g.strokeStyle = '#4a3220'
    g.lineWidth = 12
    g.strokeRect(0, 0, 128, 128)
    g.beginPath()
    g.moveTo(8, 120)
    g.lineTo(120, 8)
    g.stroke()
  })
  const drum = canvasTexture(64, 64, g => {
    g.fillStyle = '#7a3b1c'
    g.fillRect(0, 0, 64, 64)
    g.fillStyle = '#4a2410'
    for (const y of [10, 50]) g.fillRect(0, y, 64, 4)
    for (let i = 0; i < 60; i++) (g.fillStyle = `rgba(30,15,5,${rand(0.2, 0.6)})`), g.fillRect(rand(0, 64), rand(0, 64), rand(2, 6), rand(2, 6)) // rust
  })
  const M = {
    crate: new THREE.MeshStandardMaterial({ map: crateTex, roughness: 0.9 }),
    drum: new THREE.MeshStandardMaterial({ map: drum, roughness: 0.7, metalness: 0.4 }),
    stone: new THREE.MeshStandardMaterial({ map: rockTex, roughness: 1, flatShading: true }),
    wood: new THREE.MeshStandardMaterial({ color: 0x5a3d24, roughness: 0.9 }),
    canvas: new THREE.MeshStandardMaterial({ color: 0x6b6a3a, roughness: 1, side: THREE.DoubleSide }),
    leaf: new THREE.MeshStandardMaterial({ color: 0x2f8a3a, roughness: 0.9, flatShading: true }),
    metal: new THREE.MeshStandardMaterial({ color: 0x55605a, roughness: 0.5, metalness: 0.6 }),
    paint: new THREE.MeshStandardMaterial({ color: 0x4a5a3a, roughness: 0.6, metalness: 0.3 }), // army green
    white: new THREE.MeshStandardMaterial({ color: 0xd8dedb, roughness: 0.4 }),
    glow: (c: number) => new THREE.MeshBasicMaterial({ color: glow(c, 1.8) }),
  }
  const lamp = M.glow(0x6dff8e), amber = M.glow(0xffb020)
  const props = solids(h)
  type Put = ReturnType<typeof props.at>
  const KIT: Record<string, (put: Put, r: number) => void> = {
    crates(put, r) {
      const s = 0.75 + r * 0.3
      put(M.crate, box(s, s, s))
      if (r > 0.6) put(M.crate, box(0.55, 0.55, 0.55).rotateY(0.5), 0, s)
    },
    drums: (put, r) => (put(M.drum, cyl(0.33, 0.95)), r > 0.5 && put(M.drum, cyl(0.33, 0.95), 0.7, 0, 0.05)),
    rocks: (put, r) => put(M.stone, new THREE.DodecahedronGeometry(0.55).scale(1 + r * 0.4, 0.7 + r * 0.6, 1).translate(0, 0.3, 0)),
    tent: (put, r) => put(r > 0.5 ? M.canvas : M.paint, new THREE.CylinderGeometry(0.8, 0.8, 1.9, 3).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2).translate(0, 0.4, 0)),
    logs(put) {
      for (const [y, x] of [[0.18, 0], [0.18, 0.38], [0.5, 0.19]]) put(M.wood, new THREE.CylinderGeometry(0.18, 0.18, 1.3, 8).rotateZ(Math.PI / 2), 0, y, x - 0.1)
    },
    bed(put) { // planter bed
      put(M.wood, box(0.95, 0.35, 0.95))
      for (const x of [-0.25, 0.25]) put(M.leaf, new THREE.IcosahedronGeometry(0.28, 0), x, 0.55, 0)
    },
    equipment(put, r) {
      put(M.paint, box(0.8, 1.1, 0.5), 0, 0, 0.1)
      put(r > 0.5 ? lamp : amber, box(0.5, 0.12, 0.03), 0, 0.8, -0.16)
    },
    canoe: put => put(M.wood, new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI).scale(1, 0.3, 0.32).translate(0, 0.3, 0)),
    timber(put) { // pit props
      for (const x of [-0.5, 0.5]) put(M.wood, box(0.22, 3, 0.22), x, 0, 0.3)
      put(M.wood, box(1.3, 0.25, 0.3), 0, 2.75, 0.3)
    },
    statue(put) {
      put(M.stone, box(0.8, 0.5, 0.8))
      put(M.stone, box(0.5, 1.1, 0.4), 0, 0.5)
      put(M.stone, box(0.45, 0.45, 0.45), 0, 1.6)
      for (const x of [-0.1, 0.1]) put(amber, box(0.07, 0.05, 0.02), x, 1.85, -0.23)
    },
    bench(put, r) { // lab bench with glowing samples
      put(M.white, box(1, 0.9, 0.6))
      for (const x of [-0.3, 0, 0.3]) put(r > 0.5 ? lamp : M.glow(0x40ffd0), cyl(0.05, 0.22, 8), x, 0.9, 0)
    },
  }
  const ROOMS: Record<string, { kit: (keyof typeof KIT)[]; floor: THREE.Material }> = {
    Camp: { kit: ['tent', 'logs', 'crates'], floor: floorMat(3, paint.concrete('#30261a', 24)) },
    Helipad: { kit: ['drums', 'crates'], floor: floorMat(4, paint.tiles('#4a4a46', '#2a2a28', 1, 4)) },
    Radio: { kit: ['equipment', 'crates'], floor: floorMat(2, paint.tiles('#3d4448', '#1e2224', 2, 6), { metalness: 0.5, roughness: 0.5 }) },
    Waterfall: { kit: ['rocks'], floor: floorMat(3, paint.concrete('#262a26', 40), { roughness: 0.4 }) }, // wet stone
    'Crystal Cave': { kit: ['rocks', 'timber'], floor: floorMat(3, paint.concrete('#24222a', 30)) },
    Treehouse: { kit: [], floor: planks },
    Lookout: { kit: [], floor: planks },
    Generator: { kit: ['drums', 'crates'], floor: floorMat(4, paint.concrete('#3b3936', 22)) },
    Boathouse: { kit: ['canoe', 'drums'], floor: floorMat(2, paint.planks('#4e3b28', 6)) },
    Temple: { kit: ['statue', 'rocks'], floor: floorMat(4, paint.tiles('#4c4b3e', '#26261e', 2, 10)) },
    Lab: { kit: ['bench'], floor: floorMat(1, paint.tiles('#c4ccc9', '#8a9490', 2, 4), { roughness: 0.3 }) },
  }
  const trail = floorMat(3, paint.concrete('#2a2216', 30))
  const tunnel = floorMat(3, paint.concrete('#1e1c22', 30))
  for (const { x, z, area, wall } of spots) {
    const kit = ROOMS[area.name]?.kit ?? ['crates']
    if (kit.length) KIT[kit[(rng() * kit.length) | 0]](props.at(x, z, wall), rng())
  }

  // Landmarks, placed relative to their camp.
  const room = (name: string) => mainRects(m).find(a => a.name === name)!
  const centre = (a: Area) => [a.x + a.w / 2, a.z + a.d / 2]
  const decal = (w: number, d: number, x: number, z: number, draw: (g: CanvasRenderingContext2D) => void) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: canvasTexture(256, 256, draw), transparent: true, roughness: 0.9 }))
    mesh.position.set(x, (h(x, z) ?? 0) + 0.012, z)
    group.add(mesh)
  }
  // Radio mast: four legs leaning in, cross braces, a blinking light on top.
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6), new THREE.MeshBasicMaterial({ color: glow(0xff2020, 3), fog: false }))
  {
    const [cx, cz] = centre(room('Radio')), H = 11, y = h(cx, cz)!
    const half = (y: number) => 0.7 - (0.55 * y) / H
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) props.at(cx, cz)(M.metal, new THREE.BoxGeometry(0.1, H, 0.1).translate(0, H / 2, 0).rotateZ((sx * 0.55) / H).rotateX((-sz * 0.55) / H), sx * 0.7, 0, sz * 0.7)
    for (let y = 2; y < H; y += 2) for (const turn of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) props.at(cx, cz, [0, 1], turn)(M.metal, new THREE.BoxGeometry(half(y) * 2, 0.06, 0.06), 0, y, half(y))
    beacon.position.set(cx, y + H + 0.1, cz)
    group.add(beacon)
  }
  // Helicopter on a painted pad: the crew's way out (see Wreck). Its own group, so it can change; its hull, the parked
  // helicopter's shape, stays solid as it was whatever state it's in.
  const wreck = (() => {
    const a = room('Helipad')
    const x = a.x + a.w * 0.42, z = a.z + a.d / 2
    decal(6.5, 6.5, x, z, g => {
      g.strokeStyle = '#d8b020'
      g.lineWidth = 12
      g.beginPath()
      g.arc(128, 128, 112, 0, Math.PI * 2)
      g.stroke()
      g.fillStyle = '#e8e4d8'
      g.fillRect(78, 64, 24, 128), g.fillRect(154, 64, 24, 128), g.fillRect(78, 116, 100, 24)
    })
    const fuselage = () => new THREE.SphereGeometry(1, 16, 12).scale(0.85, 0.9, 2)
    const boom = () => new THREE.CylinderGeometry(0.12, 0.25, 3, 8).rotateX(Math.PI / 2)
    const hull = solids(h)
    const solid = hull.at(x, z, [1, 0])
    const unseen = new THREE.MeshBasicMaterial()
    solid(unseen, fuselage(), 0, 1.15), solid(unseen, boom(), 0, 1.35, 3.2), solid(unseen, box(0.06, 1, 0.6), 0, 1.2, 4.6)
    for (const sx of [-0.7, 0.7]) solid(unseen, box(0.08, 0.08, 3), sx, 0.05, 0)
    for (const mesh of hull.meshes()) (mesh.visible = false), colliders.add(mesh)

    const heli = new THREE.Group()
    heli.rotation.order = 'YXZ' // turned, then pitched (nose down, flying off)
    const body = new THREE.Group() // pivots round the fuselage's middle, to tip over
    body.position.y = 1.15
    heli.add(body)
    group.add(heli)
    const part = (mat: THREE.Material, geo: THREE.BufferGeometry, px = 0, py = 0, pz = 0, parent: THREE.Object3D = body) => {
      const mesh = new THREE.Mesh(geo, mat)
      mesh.position.set(px, py, pz)
      parent.add(mesh)
      return mesh
    }
    const glass = new THREE.MeshStandardMaterial({ color: 0x8aa8b8, roughness: 0.1, metalness: 0.3, transparent: true, opacity: 0.6 })
    part(M.paint, fuselage())
    part(glass, new THREE.SphereGeometry(0.7, 12, 8).scale(0.9, 0.7, 0.8), 0, 0.2, -1.3) // canopy
    part(M.paint, boom(), 0, 0.2, 3.2)
    part(M.paint, box(0.06, 1, 0.6), 0, 0.05, 4.6)
    for (const sx of [-0.7, 0.7]) part(M.metal, box(0.08, 0.08, 3), sx, -1.1, 0), part(M.metal, box(0.06, 0.35, 0.06), sx, -1.05, 0)
    part(M.metal, cyl(0.08, 0.35), 0, 0.9)
    const cabin = part(M.glow(0xffe0a0), new THREE.SphereGeometry(0.12, 8, 6), 0, 0.15, -1.2) // its light, through the canopy
    const running = [part(M.glow(0xff2020), new THREE.SphereGeometry(0.07, 6, 4), -0.86, 0, 0), part(M.glow(0x20ff40), new THREE.SphereGeometry(0.07, 6, 4), 0.86, 0, 0), part(M.glow(0xffffff), new THREE.SphereGeometry(0.07, 6, 4), 0, 0.6, 4.6)]
    const rotor = new THREE.Group() // over everyone's heads
    rotor.position.set(0, 1.23, 0)
    body.add(rotor)
    const blade = (length: number) => box(length, 0.04, 0.22).translate(length / 2, 0, 0)
    const blades = [0, 1, 2, 3].map(i => part(M.metal, blade(3.5).rotateY(0.4 + (i * Math.PI) / 2), 0, 0, 0, rotor))
    // the blades it lost, snapped off and lying on the pad
    const debris = ([[2.6, -1.4, 0.3], [-2.3, 1.8, 1.2], [1.4, 3.1, -0.6]] as const).map(([dx, dz, turn]) => part(M.metal, blade(2.2).rotateZ(0.04).rotateY(turn), dx, 0.04, dz, heli))
    // Smoke from the engine behind the mast (grey: black smoke is lost in the night), and sparks.
    const smoke = Array.from({ length: 24 }, () => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puff, color: 0x6a6660, transparent: true, depthWrite: false }))
      group.add(s)
      return s
    })
    const sparks = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(30), 3)), new THREE.PointsMaterial({ size: 0.08, color: glow(0xffa030, 3), blending: THREE.AdditiveBlending, depthWrite: false }))
    sparks.frustumCulled = false
    group.add(sparks)
    const engine = V(0, 0.95, 0.7)
    const vent = new THREE.Vector3()
    let stage = 2
    let last = 0
    const self = {
      heli,
      spin: 0,
      repair(n: number) {
        stage = n
        body.rotation.set(n ? 0 : 0.08, 0, n ? 0 : 1.3) // on its side
        body.position.y = n ? 1.15 : 0.95
        blades.forEach((b, i) => (b.visible = n >= 2 || (n === 1 && i === 0)))
        debris.forEach((d, i) => (d.visible = n === 0 || (n === 1 && i > 0)))
        cabin.visible = n >= 2
      },
      park() {
        heli.position.set(x, h(x, z)!, z)
        heli.rotation.set(0, Math.PI / 2, 0) // nose to the west, as props.at's wall [1, 0]
        self.spin = 0
      },
      update(t: number) {
        const dt = Math.min(t - last, 0.1)
        last = t
        rotor.rotation.y += self.spin * dt
        for (const [i, l] of running.entries()) l.visible = stage === 3 && (t * (i === 2 ? 1.5 : 1)) % 1 < (i === 2 ? 0.12 : 0.5)
        const thick = stage === 0 ? 1 : stage === 1 ? 0.4 : 0
        body.localToWorld(vent.copy(engine))
        smoke.forEach((s, i) => {
          const age = (t * 0.3 + i / smoke.length) % 1
          s.visible = thick > 0
          s.position.set(vent.x + age * 1.5 + Math.sin(i * 2.4) * 0.3, vent.y + age * 7, vent.z + Math.cos(i * 1.7) * 0.4 * age)
          s.scale.setScalar(0.5 + age * 3.5)
          s.material.opacity = thick * 0.6 * Math.min(1, age * 6) * (1 - age)
        })
        sparks.visible = stage === 0 && Math.random() < 0.25
        if (sparks.visible) {
          const p = sparks.geometry.attributes.position
          for (let k = 0; k < p.count; k++) p.setXYZ(k, vent.x + rand(-0.4, 0.4), vent.y + rand(-0.2, 0.5), vent.z + rand(-0.4, 0.4))
          p.needsUpdate = true
        }
      },
    }
    self.park()
    self.repair(2)
    return self
  })()
  // Campfire: a ring of stones, crossed logs, a flickering flame and its light.
  const fire = new THREE.PointLight(0xff8030, 8, 9, 1)
  {
    const x = 42, z = 42.5
    for (let i = 0; i < 9; i++) props.at(x + Math.cos(i * 0.7) * 0.6, z + Math.sin(i * 0.7) * 0.6)(M.stone, new THREE.DodecahedronGeometry(0.16).translate(0, 0.1, 0))
    for (const turn of [0, 1.2]) props.at(x, z, [0, 1], turn)(M.wood, new THREE.CylinderGeometry(0.07, 0.07, 1, 6).rotateZ(Math.PI / 2), 0, 0.12)
    props.at(x, z)(M.glow(0xff7020), new THREE.ConeGeometry(0.28, 0.7, 6).translate(0, 0.45, 0))
    fire.position.set(x, 0.8, z)
    group.add(fire)
  }
  // Generator: a big humming box with an exhaust stack.
  {
    const [x, z] = centre(room('Generator'))
    const put = props.at(x, z)
    put(M.paint, box(2.4, 1.5, 1.4))
    put(M.metal, cyl(0.13, 3.2), 0.9, 0, 0.4)
    for (const x of [-0.6, -0.2]) put(amber, box(0.18, 0.1, 0.02), x, 1.1, -0.71)
  }
  // The treehouse: a great tree through the middle of the deck, and a thatched roof round its trunk.
  {
    const [x, z] = centre(room('Treehouse'))
    const y = h(x, z)!
    props.at(x, z, [0, 1], 0, 0)(bark, new THREE.CylinderGeometry(0.45, 0.8, y + 9, 9).translate(0, (y + 9) / 2, 0))
    group.add(instances(new THREE.IcosahedronGeometry(1, 1), leaves, [{ p: V(x, y + 9.5, z), s: V(4.5, 2.5, 4.5), c: green(0.13) }, { p: V(x + 1.5, y + 8, z - 1), s: V(3, 1.5, 3), c: green(0.16) }]))
    group.add(new THREE.Mesh(new THREE.ConeGeometry(3.2, 1.4, 10, 1, true).translate(x, y + 3.4, z), M.canvas))
  }
  // The lookout: a giant on the ridge, its stair spiralling up the trunk on brackets to a treehouse deck over the
  // canopy: a thatched roof round the trunk, lanterns, a telescope, and a rail all round but for the top of the stair.
  {
    const [x, z] = centre(look), y = look.y
    const stair = m.areas.find(a => a.path && Math.hypot(a.path[a.path.length - 1][0] - x, a.path[a.path.length - 1][1] - z) < 6)!.path!.slice(1)
    const foot = stair[0][2] // the ridge
    const angle = (p: number[]) => Math.atan2(p[1] - z, p[0] - x)
    const lanterns: THREE.Vector3[] = []
    const put = props.at(0, 0, [0, 1], 0, 0) // solid, in world coordinates
    const tall = y + 10 - foot
    put(bark, new THREE.CylinderGeometry(1, 1.7, tall, 12).translate(x, foot + tall / 2, z))
    const wood: THREE.BufferGeometry[] = []
    const beam = (a: THREE.Vector3, b: THREE.Vector3, w: number, t: number) => {
      const o = new THREE.Object3D()
      o.position.copy(a).add(b).multiplyScalar(0.5)
      o.lookAt(b)
      o.updateMatrix()
      wood.push(new THREE.BoxGeometry(w, t, a.distanceTo(b)).applyMatrix4(o.matrix))
    }
    const ring = (a: number, r: number, yy: number) => V(x + Math.cos(a) * r, yy, z + Math.sin(a) * r)
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3
      beam(ring(a, 1.4, foot + 3), ring(a, 3.6, foot - 0.3), 0.5, 0.6) // buttress roots
    }
    stair.forEach((p, i) => {
      const a = angle(p)
      beam(ring(a, 1.3, p[2] - 0.15), ring(a, 6, p[2] - 0.15), 0.16, 0.22) // a bracket under the steps
      if (i % 2 === 0) beam(ring(a, 1.4, p[2] - 2.4), ring(a, 4.6, p[2] - 0.25), 0.12, 0.14) // and its strut
      const q = stair[i + 1]
      if (!q || q[2] > y - 1.2) return // the inner rope, up to where the stair meets the deck
      for (const yy of [0.55, 1]) beam(ring(a, 4.1, p[2] + yy), ring(angle(q), 4.1, q[2] + yy), 0.04, 0.04)
      beam(ring(a, 4.1, p[2]), ring(a, 4.1, p[2] + 1.1), 0.08, 0.08)
      if (i % 4 === 2) lanterns.push(ring(a, 4.1, p[2] + 1.25)) // a lantern on every fourth post: the way up, seen from below
    })
    for (let i = 0; i < 8; i++) beam(ring((i / 8) * Math.PI * 2, 1.2, y - 2.6), ring((i / 8) * Math.PI * 2, 3.9, y - 0.12), 0.2, 0.24) // under the deck
    group.add(new THREE.Mesh(mergeGeometries(wood.splice(0)), M.wood))

    // The rail round the deck (solid), open where the stair comes up; six posts hold the roof.
    const top = stair.filter(p => p[2] > y - 0.6).map(angle)
    const open = (a: number) => top.some(t => Math.abs(Math.atan2(Math.sin(a - t), Math.cos(a - t))) < 0.3)
    const rail = (a: THREE.Vector3, b: THREE.Vector3, w: number) => {
      const o = new THREE.Object3D()
      o.position.copy(a).add(b).multiplyScalar(0.5)
      o.lookAt(b)
      o.updateMatrix()
      put(M.wood, new THREE.BoxGeometry(w, w, a.distanceTo(b)).applyMatrix4(o.matrix))
    }
    for (let k = 0; k < 36; k++) {
      const a0 = (k / 36) * Math.PI * 2, a1 = ((k + 1) / 36) * Math.PI * 2
      if (open(a0) || open(a1)) continue
      for (const yy of [0.5, 1.05]) rail(ring(a0, 3.8, y + yy), ring(a1, 3.8, y + yy), 0.07)
      if (k % 3 === 0) rail(ring(a0, 3.8, y), ring(a0, 3.8, y + 1.1), 0.09)
    }
    const posts = Array.from({ length: 6 }, (_, i) => (i / 6) * Math.PI * 2 + 0.5).filter(a => !open(a))
    for (const a of posts) rail(ring(a, 3.6, y), ring(a, 3.6, y + 3), 0.14)
    const roof = new THREE.Mesh(new THREE.ConeGeometry(5.4, 2.6, 14, 1, true).translate(x, y + 4.2, z), new THREE.MeshStandardMaterial({ color: 0x6e5a30, roughness: 1, flatShading: true, side: THREE.DoubleSide }))
    const lamp = new THREE.MeshBasicMaterial({ color: glow(0xffb050, 1.6) })
    for (const p of [...posts.map(a => ring(a, 3.3, y + 2.45)), ...lanterns]) {
      const l = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.28, 0.2), lamp)
      l.position.copy(p)
      group.add(l)
    }
    // A brass telescope on a tripod, aimed out over the valley.
    const scope = ring(Math.PI * 0.75, 2.6, y)
    for (let i = 0; i < 3; i++) beam(V(scope.x, y + 1.2, scope.z), ring(Math.PI * 0.75 + (i - 1) * 0.5, 2.9, y), 0.04, 0.04)
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 1, 10).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xb08a40, metalness: 0.8, roughness: 0.35 }))
    tube.position.set(scope.x, y + 1.3, scope.z)
    tube.lookAt(ring(Math.PI * 0.75, 20, y + 4))
    group.add(roof, tube, new THREE.Mesh(mergeGeometries(wood.splice(0)), M.wood))
    // The crown, high over the roof.
    const crown = [{ p: V(x, y + 9, z), s: V(6.5, 3, 6.5), c: green(0.13) }]
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + rand(-0.3, 0.3)
      crown.push({ p: ring(a, 4, y + rand(7, 8.5)), s: V(3.5, 1.8, 3.5).multiplyScalar(rand(0.8, 1.1)), c: green(0.15) })
      beam(ring(a, 0.8, y + 5.5), ring(a, 3.8, y + 7.4), 0.3, 0.3) // its boughs
    }
    group.add(instances(new THREE.IcosahedronGeometry(1, 1), leaves, crown), new THREE.Mesh(mergeGeometries(wood), bark))
  }
  // Temple: broken pillars at the corners, the altar with a glowing glyph.
  {
    const t = room('Temple')
    for (const [x, z] of [[t.x + 3, t.z + 3.5], [t.x + t.w - 3, t.z + 3.5], [t.x + 3, t.z + t.d - 3.5], [t.x + t.w - 3, t.z + t.d - 3.5]])
      props.at(x, z)(M.stone, new THREE.CylinderGeometry(0.4, 0.45, 1.2 + rng() * 1.6, 8).translate(0, 0.7 + rng() * 0.4, 0))
    const put = props.at(t.x + t.w / 2, t.z + t.d / 2)
    put(M.stone, box(1.6, 0.9, 1))
    put(amber, box(0.6, 0.02, 0.6), 0, 0.9)
  }
  colliders.add(...props.meshes())
  const firefly = glow(0xd8ff6a, 2.5)

  const floors = new Map<Area, THREE.Material>()
  return {
    sky: 0x0d1a1c,
    backdrop,
    moon: { color: 0x9fb4e0, intensity: 2.2, dir: MOON.toArray() },
    floor: a => floors.get(a) ?? floors.set(a, ROOMS[a.name]?.floor ?? (a.kind === 'bridge' ? planks : a.kind === 'cave' ? tunnel : trail)).get(a)!,
    ground: new THREE.MeshStandardMaterial({ map: soil, roughness: 1 }),
    water,
    side: top => (top.water ? fall : top.cave ? caveRock : top.area?.kind === 'bridge' ? null : rock),
    roof: caveRock,
    metal: new THREE.MeshStandardMaterial({ color: 0x46524a, roughness: 0.7, metalness: 0.3 }),
    hatch: new THREE.MeshStandardMaterial({ map: slats('#4a3420', '#120c06'), roughness: 0.9 }), // wooden trapdoors
    light: 9,
    wreck,
    update(t) {
      wreck.update(t)
      waves.offset.y = -t * 0.15
      streaks.offset.y = t * 0.9
      beacon.visible = t % 1.6 < 0.4
      fire.intensity = 7 + Math.sin(t * 13) * 1.5 + Math.sin(t * 31) * 1
      for (let i = 0; i < N; i++) {
        // written in place: two arrays per fly per frame is garbage that stalls a frame when it's collected
        const [x, y, z, p] = flies[i], o = i * 3, b = Math.max(0, Math.sin(t * 1.5 + p * 3))
        ;(pos[o] = x + Math.sin(t * 0.3 + p) * 1.5), (pos[o + 1] = y + Math.sin(t * 0.7 + p * 2) * 0.3), (pos[o + 2] = z + Math.cos(t * 0.25 + p) * 1.5)
        ;(col[o] = firefly.r * b), (col[o + 1] = firefly.g * b), (col[o + 2] = firefly.b * b)
      }
      fliesGeo.attributes.position.needsUpdate = fliesGeo.attributes.color.needsUpdate = true
    },
  }
}
