import * as THREE from 'three'
import { WALL_H, box, canvasTexture, cyl, equirect, glow, instances, paint, rand, roomFloor, slats, solids, type Kit, type Theme } from './kit'

const RIVER = { x: 46, w: 2 } // runs north-south through the whole map; the trails that cross it have bridges
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
const FOG = '#0d1a1c' // night mist: far walls fade into it, in front of the darker treeline
const MOON = new THREE.Vector3(0.6, 0.55, 0.55).normalize() // where the moon hangs in the backdrop, and where the moonlight comes from

// Jungle Outpost: an overgrown research base at night, ringed by mountains. Mossy ruin walls under hedges and trees,
// glowing mushrooms where the neon would be, a river, temple pillars, fireflies.
export function jungle({ m, W, D, at, walls, faces, group, colliders, spots, rng }: Kit): Theme {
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

  const stone = canvasTexture(128, 384, g => {
    g.fillStyle = '#2a2f2a'
    g.fillRect(0, 0, 128, 384)
    for (let y = 0; y < 384; y += 32)
      for (let x = (y / 32) % 2 ? -24 : 0; x < 128; x += 48) {
        g.fillStyle = `hsl(100 ${rand(4, 14)}% ${rand(18, 30)}%)`
        g.fillRect(x + 2, y + 2, 44, 28)
      }
    const moss = g.createLinearGradient(0, 160, 0, 384)
    moss.addColorStop(0, '#2f5a2000')
    moss.addColorStop(1, '#2f5a20dd')
    g.fillStyle = moss
    g.fillRect(0, 0, 128, 384)
    g.fillStyle = '#3d7a2a'
    for (let i = 0; i < 12; i++) g.fillRect(rand(0, 128), 0, rand(2, 5), rand(40, 200)) // vines from the top
  })
  const ground = canvasTexture(256, 256, g => {
    g.fillStyle = '#1e1a12'
    g.fillRect(0, 0, 256, 256)
    for (let i = 0; i < 2500; i++) {
      g.fillStyle = Math.random() < 0.4 ? `hsl(${rand(80, 130)} 40% ${rand(12, 24)}%)` : `hsl(30 30% ${rand(8, 20)}%)`
      g.fillRect(rand(0, 256), rand(0, 256), rand(1, 4), rand(1, 4))
    }
  })
  ground.repeat.set(0.25, 0.25)

  const leaves = new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.9 })
  const bark = new THREE.MeshStandardMaterial({ color: 0x3a2a1c, flatShading: true, roughness: 1 })
  const green = () => new THREE.Color().setHSL(rand(0.25, 0.36), 0.55, rand(0.12, 0.22))

  // Hedge on top of every wall cell, and a tree on some of them, leaning over the trails.
  group.add(instances(new THREE.IcosahedronGeometry(0.8, 0), leaves, walls.map(([x, z]) => ({ p: V(x + 0.5, WALL_H + rand(0, 0.3), z + 0.5), s: V(1, rand(0.6, 1.1), 1).multiplyScalar(rand(0.9, 1.3)), r: rand(0, 6), c: green() }))))
  const trees = walls.filter(() => Math.random() < 0.1).map(([x, z]) => ({ x: x + 0.5, z: z + 0.5, h: rand(6, 9) }))
  group.add(
    instances(new THREE.CylinderGeometry(0.2, 0.3, 1, 6).translate(0, 0.5, 0), bark, trees.map(t => ({ p: V(t.x, 0, t.z), s: V(1, t.h, 1) }))),
    instances(new THREE.IcosahedronGeometry(1, 0), leaves, trees.map(t => ({ p: V(t.x, t.h, t.z), s: V(1, 0.6, 1).multiplyScalar(rand(2, 3)), r: rand(0, 6), c: green() }))),
  )

  // Along the foot of the walls: ferns, and mushrooms that glow in the color of the area (they do the neon's job).
  const ferns: Parameters<typeof instances>[2] = []
  const shrooms: typeof ferns = []
  for (const { x, z, dx, dz, area } of faces) {
    const along = () => rand(-0.45, 0.45)
    const spot = (out: number) => [x + 0.5 + dx * out + (dz ? along() : 0), z + 0.5 + dz * out + (dx ? along() : 0)]
    if (Math.random() < 0.4) {
      const [fx, fz] = spot(0.55)
      ferns.push({ p: V(fx, 0.25, fz), s: V(1, rand(0.6, 1.4), 1), r: rand(0, 6), c: green() })
    }
    if (Math.random() < 0.3)
      for (let i = 0; i < 3; i++) {
        const [sx, sz] = spot(rand(0.52, 0.6))
        shrooms.push({ p: V(sx, 0.04, sz), s: V(1, 0.6, 1).multiplyScalar(rand(0.6, 1.4)), c: glow(area.color, 2.5) })
      }
  }
  group.add(
    instances(new THREE.ConeGeometry(0.3, 0.6, 5), leaves, ferns),
    instances(new THREE.SphereGeometry(0.06, 6, 3, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshBasicMaterial(), shrooms),
  )

  // The river, and a plank footbridge where a trail crosses it (narrower than the trail, so you see the water).
  const waves = canvasTexture(64, 256, g => {
    g.fillStyle = '#8fd8ff'
    for (let i = 0; i < 40; i++) g.fillRect(rand(0, 64), rand(0, 256), rand(6, 20), 2)
  })
  waves.repeat.set(1, D / 8)
  const river = new THREE.Mesh(
    new THREE.PlaneGeometry(RIVER.w, D).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x0e3a4a, emissive: 0x0b3040, emissiveMap: waves, roughness: 0.1, metalness: 0.2 }),
  )
  river.position.set(RIVER.x + RIVER.w / 2, 0.02, D / 2)
  const crossing = Array.from({ length: D }, (_, z) => z).filter(z => [0, 1, 2].some(i => at(Math.floor(RIVER.x) + i, z)))
  const boards = []
  for (const z of crossing.filter(z => !crossing.includes(z - 1))) {
    let n = 1
    while (crossing.includes(z + n)) n++
    for (let x = RIVER.x - 0.4; x < RIVER.x + RIVER.w + 0.4; x += 0.3) boards.push({ p: V(x, 0.05, z + n / 2), r: rand(-0.04, 0.04) })
  }
  group.add(river, instances(new THREE.BoxGeometry(0.25, 0.08, 1.6), new THREE.MeshStandardMaterial({ color: 0x5a3d24, roughness: 0.9 }), boards))

  // Broken temple pillars (solid).
  const pillar = new THREE.MeshStandardMaterial({ map: stone, roughness: 0.95 })
  const t = m.areas.find(a => a.name === 'Temple')!
  for (const [x, z] of [[t.x + 3, t.z + 3.5], [t.x + t.w - 3, t.z + 3.5], [t.x + 3, t.z + t.d - 3.5], [t.x + t.w - 3, t.z + t.d - 3.5]]) {
    const h = 1.2 + rng() * 1.6
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.45, h, 8).translate(0, h / 2, 0), pillar)
    p.position.set(x, 0, z)
    colliders.add(p)
  }

  // Fireflies drift and blink.
  const N = 320
  const flies = Array.from({ length: N }, () => [rand(0, W), rand(0.4, 2.6), rand(0, D), rand(0, 6)])
  const pos = new Float32Array(N * 3)
  const col = new Float32Array(N * 3)
  const fliesGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(pos, 3)).setAttribute('color', new THREE.BufferAttribute(col, 3))
  const dot = canvasTexture(32, 32, g => {
    const r = g.createRadialGradient(16, 16, 0, 16, 16, 16)
    r.addColorStop(0, '#fff')
    r.addColorStop(1, '#0000')
    g.fillStyle = r
    g.fillRect(0, 0, 32, 32)
  })
  const fireflies = new THREE.Points(fliesGeo, new THREE.PointsMaterial({ size: 0.15, map: dot, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }))
  fireflies.frustumCulled = false
  group.add(fireflies, new THREE.HemisphereLight(0x4a6a7a, 0x0a140a, 3.5))

  // Every camp has its own ground and its own kind of props along the walls (solid cover to hide behind),
  // and some a landmark: the radio mast (over the trees), the helicopter, the campfire, the generator, mine rails, the altar.
  const planks = canvasTexture(128, 128, g => {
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
    crate: new THREE.MeshStandardMaterial({ map: planks, roughness: 0.9 }),
    drum: new THREE.MeshStandardMaterial({ map: drum, roughness: 0.7, metalness: 0.4 }),
    stone: new THREE.MeshStandardMaterial({ map: stone, roughness: 1, flatShading: true }),
    wood: new THREE.MeshStandardMaterial({ color: 0x5a3d24, roughness: 0.9 }),
    canvas: new THREE.MeshStandardMaterial({ color: 0x6b6a3a, roughness: 1, side: THREE.DoubleSide }),
    leaf: new THREE.MeshStandardMaterial({ color: 0x2f8a3a, roughness: 0.9, flatShading: true }),
    metal: new THREE.MeshStandardMaterial({ color: 0x55605a, roughness: 0.5, metalness: 0.6 }),
    paint: new THREE.MeshStandardMaterial({ color: 0x4a5a3a, roughness: 0.6, metalness: 0.3 }), // army green
    white: new THREE.MeshStandardMaterial({ color: 0xd8dedb, roughness: 0.4 }),
    glow: (c: number) => new THREE.MeshBasicMaterial({ color: glow(c, 1.8) }),
  }
  const lamp = M.glow(0x6dff8e), amber = M.glow(0xffb020)
  const props = solids()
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
    timber(put) {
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
  const ROOMS: Record<string, { kit: (keyof typeof KIT)[]; floor: (g: CanvasRenderingContext2D) => void; size: number; opts?: THREE.MeshStandardMaterialParameters }> = {
    Camp: { kit: ['tent', 'logs', 'crates'], size: 3, floor: paint.concrete('#30261a', 24) },
    Helipad: { kit: ['drums', 'crates'], size: 4, floor: paint.tiles('#4a4a46', '#2a2a28', 1, 4) },
    Greenhouse: { kit: ['bed'], size: 2, floor: paint.planks('#5a4126', 8) },
    Radio: { kit: ['equipment', 'crates'], size: 2, floor: paint.tiles('#3d4448', '#1e2224', 2, 6), opts: { metalness: 0.5, roughness: 0.5 } },
    Generator: { kit: ['drums', 'crates'], size: 4, floor: paint.concrete('#3b3936', 22) },
    Boathouse: { kit: ['canoe', 'drums'], size: 2, floor: paint.planks('#4e3b28', 6) },
    Mine: { kit: ['timber', 'rocks'], size: 2, floor: paint.concrete('#2a2622', 30) },
    Temple: { kit: ['statue', 'rocks'], size: 4, floor: paint.tiles('#4c4b3e', '#26261e', 2, 10) },
    Lab: { kit: ['bench'], size: 1, floor: paint.tiles('#c4ccc9', '#8a9490', 2, 4), opts: { roughness: 0.3 } },
  }
  for (const a of m.areas) {
    const r = ROOMS[a.name]
    if (r) group.add(roomFloor(a, r.size, r.floor, r.opts))
  }
  for (const { x, z, area, wall } of spots) {
    const kit = ROOMS[area.name]?.kit ?? ['crates']
    KIT[kit[(rng() * kit.length) | 0]](props.at(x, z, wall), rng())
  }

  // Landmarks, placed relative to their camp.
  const room = (name: string) => m.areas.find(a => a.name === name)!
  const decal = (w: number, d: number, x: number, z: number, draw: (g: CanvasRenderingContext2D) => void) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: canvasTexture(256, 256, draw), transparent: true, roughness: 0.9 }))
    mesh.position.set(x, 0.012, z)
    group.add(mesh)
  }
  // Radio mast: four legs leaning in, cross braces, a blinking light on top.
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6), new THREE.MeshBasicMaterial({ color: glow(0xff2020, 3), fog: false }))
  {
    const a = room('Radio'), H = 11
    const cx = a.x + a.w / 2, cz = a.z + a.d * 0.45
    const half = (y: number) => 0.7 - (0.55 * y) / H
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) props.at(cx, cz)(M.metal, new THREE.BoxGeometry(0.1, H, 0.1).translate(0, H / 2, 0).rotateZ((sx * 0.55) / H).rotateX((-sz * 0.55) / H), sx * 0.7, 0, sz * 0.7)
    for (let y = 2; y < H; y += 2) for (const turn of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) props.at(cx, cz, [0, 1], turn)(M.metal, new THREE.BoxGeometry(half(y) * 2, 0.06, 0.06), 0, y, half(y))
    beacon.position.set(cx, H + 0.1, cz)
    group.add(beacon)
  }
  // Helicopter on a painted pad.
  {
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
    const put = props.at(x, z, [1, 0])
    put(M.paint, new THREE.SphereGeometry(1, 16, 12).scale(0.85, 0.9, 2), 0, 1.15)
    put(M.white, new THREE.SphereGeometry(0.7, 12, 8).scale(0.9, 0.7, 0.8), 0, 1.35, -1.3) // canopy
    put(M.paint, new THREE.CylinderGeometry(0.12, 0.25, 3, 8).rotateX(Math.PI / 2), 0, 1.35, 3.2) // tail boom
    put(M.paint, box(0.06, 1, 0.6), 0, 1.2, 4.6)
    for (const sx of [-0.7, 0.7]) put(M.metal, box(0.08, 0.08, 3), sx, 0.05, 0), put(M.metal, box(0.06, 0.35, 0.06), sx, 0.1, 0)
    put(M.metal, cyl(0.08, 0.35), 0, 2.05)
    for (const turn of [0.4, 0.4 + Math.PI / 2]) put(M.metal, box(7, 0.04, 0.22).rotateY(turn), 0, 2.38) // rotor, over everyone's heads
  }
  // Campfire: a ring of stones, crossed logs, a flickering flame and its light.
  const fire = new THREE.PointLight(0xff8030, 8, 9, 1)
  {
    const a = room('Camp')
    const x = a.x + 3, z = a.z + a.d * 0.78
    for (let i = 0; i < 9; i++) props.at(x + Math.cos(i * 0.7) * 0.6, z + Math.sin(i * 0.7) * 0.6)(M.stone, new THREE.DodecahedronGeometry(0.16).translate(0, 0.1, 0))
    for (const turn of [0, 1.2]) props.at(x, z, [0, 1], turn)(M.wood, new THREE.CylinderGeometry(0.07, 0.07, 1, 6).rotateZ(Math.PI / 2), 0, 0.12)
    props.at(x, z)(M.glow(0xff7020), new THREE.ConeGeometry(0.28, 0.7, 6).translate(0, 0.45, 0))
    fire.position.set(x, 0.8, z)
    group.add(fire)
  }
  // Generator: a big humming box with an exhaust stack.
  {
    const a = room('Generator')
    const put = props.at(a.x + a.w / 2, a.z + a.d / 2)
    put(M.paint, box(2.4, 1.5, 1.4))
    put(M.metal, cyl(0.13, 3.2), 0.9, 0, 0.4)
    for (const x of [-0.6, -0.2]) put(amber, box(0.18, 0.1, 0.02), x, 1.1, -0.71)
  }
  // Mine: rails down the middle and an ore cart on them.
  {
    const a = room('Mine')
    const x = a.x + a.w / 2
    decal(1.4, a.d, x, a.z + a.d / 2, g => {
      g.fillStyle = '#3a2818'
      for (let y = 0; y < 256; y += 22) g.fillRect(8, y, 240, 10) // sleepers
      g.fillStyle = '#8a8a8a'
      g.fillRect(40, 0, 14, 256), g.fillRect(202, 0, 14, 256)
    })
    const put = props.at(x, a.z + a.d * 0.6)
    put(M.metal, box(0.9, 0.6, 1.3), 0, 0.2)
    put(M.stone, new THREE.DodecahedronGeometry(0.35).scale(1, 0.6, 1.3), 0, 0.85)
    for (const [sx, sz] of [[-0.45, -0.4], [0.45, -0.4], [-0.45, 0.4], [0.45, 0.4]]) put(M.metal, new THREE.CylinderGeometry(0.14, 0.14, 0.08, 10).rotateZ(Math.PI / 2), sx, 0.14, sz)
  }
  // Temple altar with a glowing glyph.
  {
    const a = room('Temple')
    const put = props.at(a.x + a.w / 2, a.z + a.d / 2)
    put(M.stone, box(1.6, 0.9, 1))
    put(amber, box(0.6, 0.02, 0.6), 0, 0.9)
  }
  colliders.add(...props.meshes())
  const firefly = glow(0xd8ff6a, 2.5)

  return {
    sky: 0x0d1a1c,
    backdrop,
    moon: { color: 0x9fb4e0, intensity: 2.2, dir: MOON.toArray() },
    wall: new THREE.MeshStandardMaterial({ map: stone, roughness: 0.95 }),
    floor: new THREE.MeshStandardMaterial({ map: ground, roughness: 1 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x46524a, roughness: 0.7, metalness: 0.3 }),
    hatch: new THREE.MeshStandardMaterial({ map: slats('#4a3420', '#120c06'), roughness: 0.9 }), // wooden trapdoors
    light: 9,
    update(t) {
      waves.offset.y = -t * 0.15
      beacon.visible = t % 1.6 < 0.4
      fire.intensity = 7 + Math.sin(t * 13) * 1.5 + Math.sin(t * 31) * 1
      for (const [i, [x, y, z, p]] of flies.entries()) {
        pos.set([x + Math.sin(t * 0.3 + p) * 1.5, y + Math.sin(t * 0.7 + p * 2) * 0.3, z + Math.cos(t * 0.25 + p) * 1.5], i * 3)
        const b = Math.max(0, Math.sin(t * 1.5 + p * 3))
        col.set([firefly.r * b, firefly.g * b, firefly.b * b], i * 3)
      }
      fliesGeo.attributes.position.needsUpdate = fliesGeo.attributes.color.needsUpdate = true
    },
  }
}
