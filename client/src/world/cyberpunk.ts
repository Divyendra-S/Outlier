import * as THREE from 'three'
import { mainRects } from '../../../shared/maps'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { thunder } from '../sound'
import { box, canvasTexture, cyl, equirect, glow, paint, rand, roomFloor, slats, solids, type Kit, type Theme } from './kit'

const FOG = '#1a1030' // rainy haze: far walls fade into it, in front of the darker towers
const NEON = ['#00e5ff', '#ff2bd6', '#ffb000', '#b14dff', '#39ff88']
const pick = <T>(a: T[]) => a[(Math.random() * a.length) | 0]

// Neon Station: an open-air block in a megacity at night. Panelled walls, neon trim and signs, holograms,
// rain on a wet floor, towers all round, flying traffic overhead, the odd lightning strike.
export function cyberpunk({ m, W, D, faces, group, colliders, spots, rng }: Kit): Theme {
  // ponytail: a painted skyline (also what the puddles reflect), not real buildings: it can't parallax, but costs one texture.
  const city = equirect(g => {
    const sky = g.createLinearGradient(0, 0, 0, 1024)
    sky.addColorStop(0, '#010106')
    sky.addColorStop(0.75, '#0c0820')
    sky.addColorStop(1, '#3a1650') // city glow on the low clouds
    g.fillStyle = sky
    g.fillRect(0, 0, 4096, 1024)
    g.fillStyle = FOG
    g.fillRect(0, 1024, 4096, 1024)
    // Far towers in the haze, then near ones: dark, lit windows, a neon band, an aircraft light on the roof.
    for (const [n, lo, hi, shade, lit] of [[160, 40, 220, '#1d1338', 0.12], [80, 100, 560, '#07060f', 0.3]] as const)
      for (let i = 0; i < n; i++) {
        const w = rand(40, 150), h = rand(lo, hi), x0 = rand(0, 4096), y = 1024 - h
        const band = Math.random() < 0.35 && pick(NEON)
        for (const x of [x0, x0 - 4096]) {
          g.fillStyle = shade
          g.fillRect(x, y, w, h)
          for (let wy = y + 8; wy < 1018; wy += 11)
            for (let wx = x + 5; wx < x + w - 6; wx += 9)
              if (Math.random() < lit) (g.fillStyle = Math.random() < 0.8 ? '#ffd9a0' : pick(NEON)), (g.globalAlpha = rand(0.3, 1)), g.fillRect(wx, wy, 4, 6)
          g.globalAlpha = 1
          if (band) (g.shadowColor = g.fillStyle = band), (g.shadowBlur = 20), g.fillRect(x + 4, y + 14, w - 8, 5), (g.shadowBlur = 0)
          if (h > 300) (g.fillStyle = '#ff3030'), g.fillRect(x + w / 2 - 2, y - 6, 4, 4)
        }
      }
    const haze = g.createLinearGradient(0, 860, 0, 1024)
    haze.addColorStop(0, '#2a124000')
    haze.addColorStop(1, '#2a1240aa')
    g.fillStyle = haze
    g.fillRect(0, 860, 4096, 164)
  })

  // Wall panels, one per 1 x 3 m face: seams, bolts, a vent slot, grime toward the floor.
  const panel = canvasTexture(128, 384, g => {
    g.fillStyle = '#323a5c'
    g.fillRect(0, 0, 128, 384)
    const grime = g.createLinearGradient(0, 0, 0, 384)
    grime.addColorStop(0.5, '#0000')
    grime.addColorStop(1, '#000a')
    g.fillStyle = grime
    g.fillRect(0, 0, 128, 384)
    g.fillStyle = '#141a30'
    for (const y of [0, 110, 270]) g.fillRect(0, y, 128, 4)
    g.fillRect(0, 0, 3, 384)
    g.fillStyle = '#5a6690'
    for (const y of [12, 98, 122, 258, 282, 370]) for (const x of [10, 114]) g.fillRect(x, y, 4, 4)
    g.fillStyle = '#0a0d1a'
    for (let y = 150; y < 240; y += 14) g.fillRect(28, y, 72, 6)
  })
  const wall = new THREE.MeshStandardMaterial({ map: panel, roughness: 0.55, metalness: 0.3, envMap: city, envMapIntensity: 0.4 })

  // Wet floor: 2 m tiles; puddles (smooth patches in the roughness map) catch the neon.
  const tiles = canvasTexture(256, 256, g => {
    g.fillStyle = '#10141f'
    g.fillRect(0, 0, 256, 256)
    g.fillStyle = '#070910'
    g.fillRect(0, 0, 256, 3)
    g.fillRect(0, 0, 3, 256)
    for (let i = 0; i < 300; i++) g.fillStyle = `#ffffff0${(i % 4) + 3}`, g.fillRect(rand(0, 256), rand(0, 256), 2, 2)
  })
  tiles.repeat.set(0.5, 0.5)
  const puddles = canvasTexture(
    512,
    512,
    g => {
      g.fillStyle = '#c8c8c8' // rough
      g.fillRect(0, 0, 512, 512)
      for (let i = 0; i < 14; i++) {
        const [x, y, r] = [rand(0, 512), rand(0, 512), rand(20, 70)]
        for (const [ox, oy] of [[0, 0], [512, 0], [-512, 0], [0, 512], [0, -512]]) {
          const p = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r)
          p.addColorStop(0.6, '#202020') // nearly mirror-smooth
          p.addColorStop(1, '#c8c8c800')
          g.fillStyle = p
          g.beginPath()
          g.ellipse(x + ox, y + oy, r, r * 0.6, 0, 0, Math.PI * 2)
          g.fill()
        }
      }
    },
    false,
  )
  puddles.repeat.set(1 / 12, 1 / 12)
  const floor = new THREE.MeshStandardMaterial({ map: tiles, roughnessMap: puddles, metalness: 0.4, envMap: city, envMapIntensity: 1.5 })

  // Neon trim at the floor and head height on every wall face, in the color of the area it faces.
  const strips = new Map<number, THREE.BufferGeometry[]>()
  for (const { x, z, dx, dz, area } of faces) {
    const list = strips.get(area.color) ?? strips.set(area.color, []).get(area.color)!
    for (const y of [0.1, 2.5]) list.push(new THREE.BoxGeometry(dx ? 0.04 : 1, 0.06, dz ? 0.04 : 1).translate(x + 0.5 + dx * 0.52, y, z + 0.5 + dz * 0.52))
  }
  for (const [color, list] of strips) group.add(new THREE.Mesh(mergeGeometries(list), new THREE.MeshBasicMaterial({ color: glow(color, 3) })))

  // A neon sign over each room's north wall, and a slow hologram over the middle of the room.
  const shapes = [
    new THREE.IcosahedronGeometry(0.45, 1),
    new THREE.TorusKnotGeometry(0.3, 0.08, 64, 8),
    new THREE.OctahedronGeometry(0.5),
    new THREE.TorusGeometry(0.35, 0.1, 8, 24),
    new THREE.DodecahedronGeometry(0.42),
  ]
  const holos: THREE.Mesh[] = []
  for (const [i, a] of mainRects(m).entries()) {
    const sign = canvasTexture(512, 128, g => {
      g.font = 'bold 72px system-ui, sans-serif'
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.shadowColor = g.fillStyle = '#' + a.color.toString(16).padStart(6, '0')
      g.shadowBlur = 18
      g.fillText(a.name.toUpperCase().split('').join(' '), 256, 64, 490)
    })
    const s = new THREE.Mesh(
      new THREE.PlaneGeometry(3, 0.75),
      new THREE.MeshBasicMaterial({ map: sign, color: glow(0xffffff, 2.5), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
    )
    s.position.set(a.x + a.w / 2, 2.4, a.z + 0.03)
    const holo = new THREE.Mesh(
      shapes[i % shapes.length],
      new THREE.MeshBasicMaterial({ color: glow(a.color, 1.6), wireframe: true, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }),
    )
    holo.position.set(a.x + a.w / 2, 2.3, a.z + a.d / 2)
    holos.push(holo)
    group.add(s, holo)
  }

  // Rain: streaks in a box that follows you; each drop stays put in the world until it wraps round.
  const N = 1500, R = 12, H = 8
  const seeds = Array.from({ length: N }, () => [rand(0, 2 * R), rand(0, 2 * R), rand(0, H)])
  const drops = new Float32Array(N * 6)
  const rainGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(drops, 3))
  const rain = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: 0x9ab8ff, transparent: true, opacity: 0.3 }))
  rain.frustumCulled = false
  const wrap = (v: number, n: number) => ((v % n) + n) % n

  // Every room has its own floor and its own kind of props along the walls (solid cover to hide behind),
  // and the big rooms a landmark you can see over the walls: the reactor core, the comms dish, the data column.
  const crateTex = canvasTexture(128, 128, g => {
    g.fillStyle = '#2b3350'
    g.fillRect(0, 0, 128, 128)
    g.strokeStyle = '#141a30'
    g.lineWidth = 8
    g.strokeRect(4, 4, 120, 120)
    for (let x = -128; x < 128; x += 24) (g.fillStyle = '#ffb000'), g.beginPath(), g.moveTo(x, 104), g.lineTo(x + 12, 104), g.lineTo(x + 24, 92), g.lineTo(x + 12, 92), g.fill() // hazard stripe
    g.fillStyle = '#8a96c0'
    g.font = 'bold 18px monospace'
    g.fillText(`BLK-${(Math.random() * 90 + 10) | 0}`, 14, 34)
  })
  const leds = canvasTexture(64, 192, g => {
    g.fillStyle = '#000'
    g.fillRect(0, 0, 64, 192)
    for (let y = 8; y < 186; y += 9) for (let x = 8; x < 58; x += 8) if (Math.random() < 0.45) (g.fillStyle = pick(['#39ff88', '#00e5ff', '#ffb000', '#ff3355'])), g.fillRect(x, y, 3, 2)
  })
  const cross = canvasTexture(64, 128, g => {
    g.fillStyle = '#d8e4e0'
    g.fillRect(0, 0, 64, 128)
    g.fillStyle = '#20c070'
    g.fillRect(26, 30, 12, 36)
    g.fillRect(14, 42, 36, 12)
  })
  const M = {
    crate: new THREE.MeshStandardMaterial({ map: crateTex, roughness: 0.6, metalness: 0.4, envMap: city, envMapIntensity: 0.4 }),
    rack: new THREE.MeshStandardMaterial({ color: 0x151a28, roughness: 0.4, metalness: 0.6, emissive: 0xffffff, emissiveMap: leds, emissiveIntensity: 2.5 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x3d4a6a, roughness: 0.35, metalness: 0.7, envMap: city }),
    dark: new THREE.MeshStandardMaterial({ color: 0x1a1d2a, roughness: 0.5, metalness: 0.5, envMap: city, envMapIntensity: 0.5 }),
    white: new THREE.MeshStandardMaterial({ map: cross, roughness: 0.4 }),
    plant: new THREE.MeshStandardMaterial({ color: 0x1f7a4a, roughness: 0.8, flatShading: true }),
    hazard: new THREE.MeshStandardMaterial({ color: 0xc89a10, roughness: 0.5, metalness: 0.4 }),
    screen: (c: number) => new THREE.MeshBasicMaterial({ color: glow(c, 1.4) }),
  }
  const screens = NEON.map(c => M.screen(parseInt(c.slice(1), 16)))
  const props = solids()
  type Put = ReturnType<typeof props.at>
  const KIT: Record<string, (put: Put, r: number) => void> = {
    crates(put, r) {
      const s = 0.75 + r * 0.3
      put(M.crate, box(s, s, s))
      if (r > 0.5) put(M.crate, box(0.55, 0.55, 0.55).rotateY(0.4), 0, s)
    },
    rack: put => put(M.rack, box(0.8, 2.2, 0.8)),
    barrel: put => put(M.metal, cyl(0.32, 0.95)),
    cabinet(put, r) { // arcade machine
      put(M.dark, box(0.75, 1.75, 0.7))
      put(screens[(r * screens.length) | 0], box(0.6, 0.45, 0.04).rotateX(-0.25), 0, 1.15, -0.37)
      put(screens[((r * 7) % 1) * screens.length | 0], box(0.75, 0.16, 0.05), 0, 1.62, -0.37)
    },
    medical(put, r) {
      put(M.white, box(0.9, 1.6, 0.5), 0, 0, 0.15)
      if (r > 0.5) put(M.white, box(0.5, 0.8, 0.5), 0.75, 0, 0.15)
    },
    shelf(put, r) {
      put(M.dark, box(0.95, 0.05, 0.5), 0, 0.4, 0.2), put(M.dark, box(0.95, 0.05, 0.5), 0, 1.2, 0.2), put(M.dark, box(0.95, 0.05, 0.5), 0, 2, 0.2)
      for (const x of [-0.45, 0.45]) put(M.dark, box(0.05, 2.1, 0.5), x, 0, 0.2)
      for (const y of [0.45, 1.25]) put(M.crate, box(0.4, 0.4, 0.4), r > 0.5 ? -0.2 : 0.2, y, 0.2)
    },
    pipes(put) {
      for (const x of [-0.25, 0.2]) put(M.metal, cyl(0.14, 3), x, 0, 0.25)
      put(M.hazard, cyl(0.34, 0.9), 0, 0, -0.15)
    },
    desk(put, r) {
      put(M.dark, box(1, 0.75, 0.6))
      put(screens[1], box(0.5, 0.32, 0.03), -0.2, 0.85, 0.05)
      if (r > 0.4) put(screens[0], box(0.4, 0.28, 0.03).rotateY(0.3), 0.28, 0.85, 0.05)
    },
    stall(put, r) {
      put(M.crate, box(0.9, 0.95, 0.55))
      put(screens[(r * screens.length) | 0], box(1, 0.04, 0.7).rotateX(0.35), 0, 2, -0.1) // neon awning
      for (const x of [-0.45, 0.45]) put(M.dark, box(0.04, 2, 0.04), x, 0, -0.4)
    },
    planter(put) {
      put(M.dark, box(0.9, 0.5, 0.9))
      put(M.plant, new THREE.IcosahedronGeometry(0.55, 0).scale(1, 1.3, 1), 0, 1.1)
    },
  }
  const ROOMS: Record<string, { kit: (keyof typeof KIT)[]; floor: (g: CanvasRenderingContext2D) => void; size: number; opts?: THREE.MeshStandardMaterialParameters }> = {
    Plaza: { kit: ['planter', 'barrel'], size: 4, floor: paint.tiles('#22273a', '#0c0e16', 2, 4) },
    Market: { kit: ['stall', 'crates'], size: 6, floor: g => (paint.concrete('#18181d', 30)(g), (g.fillStyle = '#d8b02088'), [16, 80, 144, 208].forEach(x => g.fillRect(x, 124, 40, 8))) },
    Arcade: { kit: ['cabinet'], size: 2, floor: g => { g.fillStyle = '#1a0c2c'; g.fillRect(0, 0, 256, 256); for (let i = 0; i < 60; i++) (g.strokeStyle = pick(NEON) + '99'), (g.lineWidth = 3), g.strokeRect(rand(0, 256), rand(0, 256), rand(6, 18), rand(6, 18)) } },
    Comms: { kit: ['rack', 'crates'], size: 1, floor: g => { g.fillStyle = '#353c4c'; g.fillRect(0, 0, 256, 256); g.fillStyle = '#4a5368'; for (let y = 0; y < 256; y += 32) for (let x = (y / 32) % 2 ? 16 : 0; x < 256; x += 32) g.fillRect(x, y, 14, 5) }, opts: { metalness: 0.6, roughness: 0.4, envMap: city } },
    'Data Core': { kit: ['rack'], size: 1.2, floor: paint.tiles('#2a303e', '#0f6f80', 2, 3), opts: { metalness: 0.3, roughness: 0.3, envMap: city } },
    Medbay: { kit: ['medical'], size: 1, floor: paint.tiles('#b9c8c4', '#7d918d', 2, 4), opts: { roughness: 0.25, envMap: city, envMapIntensity: 0.3 } },
    Storage: { kit: ['shelf', 'crates'], size: 4, floor: g => (paint.concrete('#38383c')(g), (g.fillStyle = '#c89a10'), g.fillRect(0, 0, 256, 6), g.fillRect(0, 0, 6, 256)) },
    Reactor: { kit: ['pipes', 'barrel'], size: 1, floor: g => { g.fillStyle = '#ff3a1a'; g.fillRect(0, 0, 256, 256); g.fillStyle = '#121214'; for (let i = 0; i < 256; i += 32) g.fillRect(i, 0, 10, 256), g.fillRect(0, i, 256, 10) }, opts: { emissive: 0xffffff, emissiveIntensity: 0.08, metalness: 0.6, roughness: 0.5 } },
    Security: { kit: ['desk'], size: 1, floor: g => { g.fillStyle = '#17131c'; g.fillRect(0, 0, 256, 256); g.fillStyle = '#ff2bd633'; g.fillRect(0, 0, 256, 2); g.fillRect(0, 0, 2, 256) } },
  }
  for (const a of m.areas) {
    const r = ROOMS[a.name]
    if (r) group.add(roomFloor(a, r.size, r.floor, r.opts))
  }
  for (const { x, z, area, wall } of spots) {
    const kit = ROOMS[area.name]?.kit ?? ['crates']
    KIT[kit[(rng() * kit.length) | 0]](props.at(x, z, wall), rng())
  }

  // Landmarks, placed relative to their room.
  const room = (name: string) => m.areas.find(a => a.name === name)!
  const core = glow(0xff3355, 2)
  {
    const a = room('Reactor')
    const put = props.at(a.x + a.w / 2, a.z + a.d * 0.68)
    put(M.dark, cyl(1.1, 0.5, 24))
    put(new THREE.MeshBasicMaterial({ color: core }), cyl(0.7, 4.5, 24), 0, 0.5) // glows over the walls
    for (const y of [1.2, 2.4, 3.6]) put(M.metal, new THREE.TorusGeometry(0.85, 0.08, 8, 24).rotateX(Math.PI / 2), 0, y)
  }
  {
    const a = room('Comms')
    const put = props.at(a.x + a.w / 2, a.z + a.d * 0.55)
    put(M.metal, cyl(0.18, 5.5))
    put(M.metal, new THREE.SphereGeometry(1.6, 20, 8, 0, Math.PI * 2, 0, Math.PI / 3).rotateX(-0.9), 0, 5.2, 0.6) // the dish, tilted at the sky
    put(M.screen(0xff3030), new THREE.SphereGeometry(0.12, 8, 6), 0, 5.6)
  }
  {
    const a = room('Data Core')
    const put = props.at(a.x + a.w * 0.46, a.z + a.d / 2)
    put(M.dark, cyl(0.9, 0.3, 24))
    put(new THREE.MeshBasicMaterial({ color: glow(0x00ffc8, 1.6), transparent: true, opacity: 0.55, depthWrite: false }), cyl(0.5, 6, 24), 0, 0.3)
  }
  colliders.add(...props.meshes())

  // Flying traffic: glowing cars on lanes high over the block, past the fog.
  const CARS = 36
  const cars = Array.from({ length: CARS }, (_, i) => ({ alongX: i % 2 === 0, lane: rand(-20, Math.max(W, D) + 20), y: rand(16, 34), speed: rand(10, 24) * (Math.random() < 0.5 ? 1 : -1), at: rand(0, 200) }))
  const carMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.6, 0.25, 2), new THREE.MeshBasicMaterial({ fog: false }), CARS)
  cars.forEach((_, i) => carMesh.setColorAt(i, glow(pick([0xffffff, 0xff4060, 0x00e5ff, 0xffb000]), 1.6)))
  carMesh.frustumCulled = false
  const carM = new THREE.Matrix4()
  const turnX = new THREE.Matrix4().makeRotationY(Math.PI / 2)

  // Lightning: a flash on the sky light, thunder a moment later (quieter the further off).
  const skyLight = new THREE.HemisphereLight(0x6070a0, 0x101020, 3)
  let bolt = 8 + Math.random() * 20 // next strike, s
  group.add(rain, skyLight, carMesh)

  return {
    sky: 0x1a1030,
    backdrop: city,
    moon: { color: 0x8a9cff, intensity: 0.7, dir: [-0.5, 1, 0.35] },
    wall,
    floor,
    metal: new THREE.MeshStandardMaterial({ color: 0x2a3048, roughness: 0.4, metalness: 0.6, envMap: city }),
    hatch: new THREE.MeshStandardMaterial({ map: slats('#4a5578', '#05060a'), roughness: 0.5, metalness: 0.4 }),
    light: 6,
    update(t, eye) {
      for (const [i, h] of holos.entries()) {
        h.rotation.set(t * 0.3, t * 0.5 + i, 0)
        h.position.y = 2.3 + Math.sin(t * 1.3 + i) * 0.08
        ;(h.material as THREE.MeshBasicMaterial).opacity = Math.sin(t * 23 + i) > 0.97 ? 0.2 : 0.7 // the odd flicker
      }
      for (let i = 0; i < N; i++) {
        const [sx, sz, sy] = seeds[i]
        const x = eye.x - R + wrap(sx - eye.x, 2 * R)
        const z = eye.z - R + wrap(sz - eye.z, 2 * R)
        const y = H - wrap(sy + t * 14, H)
        drops.set([x, y, z, x + 0.03, y + 0.4, z], i * 6)
      }
      rainGeo.attributes.position.needsUpdate = true
      for (const [i, c] of cars.entries()) {
        const along = wrap(c.at + t * c.speed, 200) - 40
        carM.makeTranslation(c.alongX ? along : c.lane, c.y, c.alongX ? c.lane : along)
        carMesh.setMatrixAt(i, c.alongX ? carM.multiply(turnX) : carM)
      }
      carMesh.instanceMatrix.needsUpdate = true
      if (t > bolt + 0.5) {
        bolt = t + 15 + Math.random() * 30
        setTimeout(thunder, 400 + Math.random() * 2000)
      }
      const since = t - bolt
      skyLight.intensity = since > 0 && since < 0.5 ? 3 + 14 * Math.max(0, Math.sin(since * 40)) * (1 - since * 2) : 3 // two or three flickers
    },
  }
}
