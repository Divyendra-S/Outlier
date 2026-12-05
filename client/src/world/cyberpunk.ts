import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { STEP, mainRects, type Area } from '../../../shared/maps'
import { thunder } from '../sound'
import { CAVE_H, box, canvasTexture, cyl, equirect, floorMat, glow, instances, paint, rand, slats, solids, type Kit, type Theme } from './kit'

const FOG = '#2a2d38' // smog, lit from below by the city: far walls fade into it, but people still stand out against it
const SIGN = ['#8fc8d0', '#d8a060', '#b890b0', '#a0c090', '#c8c0a0'] // washed-out, not neon: nothing here should sting the eyes
const pick = <T>(a: T[]) => a[(Math.random() * a.length) | 0]
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
type List = Parameters<typeof instances>[2]

// Undercity: the bottom of a megacity, under smog and acid rain. Streets in canyons of concrete megablocks with a few
// lit windows, sky decks and bridges at 5 m, an abyss between the towers, a toxic canal. Cables sag over the streets,
// signs and propaganda hang off the walls, drones sweep searchlights, a giant eye watches the plaza, the maglev roars past.
export function cyberpunk({ m, W, D, M: margin, at, cell, h, ground, edges, group, colliders, spots, rng }: Kit): Theme {
  // ponytail: a painted skyline (also what the wet floor reflects), not real buildings: it can't parallax, but costs one texture.
  const city = equirect(g => {
    const sky = g.createLinearGradient(0, 0, 0, 1024)
    sky.addColorStop(0, '#040507')
    sky.addColorStop(0.7, '#14161c')
    sky.addColorStop(1, '#3a302c') // the city's sodium glow on the smog
    g.fillStyle = sky
    g.fillRect(0, 0, 4096, 1024)
    g.fillStyle = FOG
    g.fillRect(0, 1024, 4096, 1024)
    // Below the horizon, only seen from the sky deck past the drawn city: the city going on for miles, avenues of lights
    // and scattered windows, hazing together toward the horizon.
    const below = g.createLinearGradient(0, 1024, 0, 1400)
    below.addColorStop(0, '#3a302c')
    below.addColorStop(1, '#3a302c00')
    g.fillStyle = below
    g.fillRect(0, 1024, 4096, 376)
    const dot = (x: number, y: number, a: number) => {
      const d = (y - 1024) / 560 // 0 at the horizon
      g.globalAlpha = a * Math.min(1, d * 10) * (1 - d) // lost in the haze at the horizon; nearer, the drawn city covers it
      g.fillRect(x, y, rand(1, 2.5), rand(1, 2))
    }
    for (let i = 0; i < 300; i++) {
      const y0 = 1024 + rand(0, 1) ** 2 * 520, x0 = rand(0, 4096), d = (y0 - 1024) / 520, tilt = rand(-0.35, 0.35) * d // flatter toward the horizon
      g.fillStyle = Math.random() < 0.75 ? '#c8a070' : pick(SIGN)
      for (let t = 0, len = rand(60, 420) * (1 - d * 0.6); t < len; t += rand(3, 8)) dot(x0 + t, y0 + t * tilt, rand(0.15, 0.55))
    }
    g.fillStyle = '#c8a070'
    for (let i = 0; i < 5000; i++) dot(rand(0, 4096), 1024 + rand(0, 1) ** 2 * 560, rand(0.06, 0.3))
    g.globalAlpha = 1
    // Stars, where the smog thins overhead; none down in the glow
    for (let i = 0; i < 1600; i++) {
      const y = rand(0, 1) ** 1.7 * 760
      g.fillStyle = `rgba(215,222,255,${(rand(0.15, 0.85) * (1 - y / 800)).toFixed(2)})`
      g.fillRect(rand(0, 4096), y, rand(1, 2.5), rand(1, 2.5))
    }
    // Searchlights raking the clouds
    for (let i = 0; i < 7; i++) {
      const x = rand(0, 4096), lean = rand(-260, 260)
      const beam = g.createLinearGradient(0, 1024, 0, 300)
      beam.addColorStop(0, '#c8d8e01c')
      beam.addColorStop(1, '#c8d8e000')
      g.fillStyle = beam
      g.beginPath()
      g.moveTo(x - 6, 1024), g.lineTo(x + 6, 1024), g.lineTo(x + lean + 60, 300), g.lineTo(x + lean - 60, 300)
      g.fill()
    }
    // Far towers in the haze, then near ones, then two arcologies: dark, a few windows, red aircraft lights on the tall ones.
    for (const [n, lo, hi, shade, lit] of [[150, 60, 300, '#1e2128', 0.05], [70, 150, 620, '#0c0d11', 0.09], [2, 800, 980, '#08090c', 0.05]] as const)
      for (let i = 0; i < n; i++) {
        const w = n === 2 ? rand(260, 360) : rand(40, 150), h = rand(lo, hi), x0 = rand(0, 4096), y = 1024 - h
        for (const x of [x0, x0 - 4096]) {
          g.fillStyle = shade
          if (n === 2) g.fillRect(x + w * 0.2, y - 120, w * 0.6, 120), g.fillRect(x + w * 0.45, y - 220, w * 0.1, 100) // stepped crown, spire
          g.fillRect(x, y, w, h)
          for (let wy = y + 8; wy < 1018; wy += 10)
            for (let wx = x + 5; wx < x + w - 6; wx += 8)
              if (Math.random() < lit) (g.fillStyle = Math.random() < 0.85 ? '#c8a070' : '#7aa0a8'), (g.globalAlpha = rand(0.2, 0.7)), g.fillRect(wx, wy, 3, 5)
          g.globalAlpha = 1
          if (h > 400) (g.fillStyle = '#b03030'), g.fillRect(x + w / 2 - 2, y - (n === 2 ? 226 : 6), 4, 4)
          if (Math.random() < 0.08) (g.fillStyle = pick(SIGN)), (g.globalAlpha = 0.35), g.fillRect(x + 6, y + rand(20, h * 0.5), w - 12, rand(14, 30)), (g.globalAlpha = 1) // a far billboard
        }
      }
    const haze = g.createLinearGradient(0, 800, 0, 1024)
    haze.addColorStop(0, '#3a302c00')
    haze.addColorStop(1, '#3a302cf0') // the towers' feet lost in the glow, as the city below the horizon starts
    g.fillStyle = haze
    g.fillRect(0, 800, 4096, 224)
  })

  // Megablock fronts, 16 m x 12 m per repeat (32 px a metre, v counts up in metres): concrete storeys streaked by rain,
  // rows of windows, a few lit (in runs, like lived-in flats). The lit ones go into the emissive map too, dimly.
  const facade = (base: string, band: string, lit: number) => {
    const on = Array.from({ length: 4 * 11 }, () => false)
    for (let i = 0; i < on.length; i++) on[i] = Math.random() < (i % 11 && on[i - 1] ? 0.55 : lit)
    const draw = (g: CanvasRenderingContext2D, glowOnly: boolean) => {
      g.fillStyle = glowOnly ? '#000' : base
      g.fillRect(0, 0, 512, 384)
      if (!glowOnly) {
        for (let i = 0; i < 300; i++) (g.fillStyle = `rgba(0,0,0,${rand(0.04, 0.14)})`), g.fillRect(rand(0, 512), rand(0, 384), rand(1, 3), rand(30, 160)) // rain streaks
        g.fillStyle = band
        for (let y = 90; y < 384; y += 96) g.fillRect(0, y, 512, 6) // floor slabs, every 3 m
        for (let x = 0; x < 512; x += 128) g.fillRect(x, 0, 6, 384) // pilasters, every 4 m
      }
      for (let st = 0; st < 4; st++)
        for (let k = 0; k < 11; k++) {
          const x = 14 + k * 46, y = st * 96 + 26
          if (glowOnly && !on[st * 11 + k]) continue
          if (!glowOnly) (g.fillStyle = band), g.fillRect(x - 3, y - 3, 34, 48) // frame
          g.fillStyle = on[st * 11 + k] ? (Math.random() < 0.75 ? '#c89860' : '#7898a0') : '#11141a'
          g.fillRect(x, y, 28, 42)
          if (on[st * 11 + k] && Math.random() < 0.5) (g.fillStyle = '#00000088'), g.fillRect(x, y + rand(0, 20), 28, rand(8, 22)) // a blind half down
        }
    }
    const map = canvasTexture(512, 384, g => draw(g, false))
    const emissiveMap = canvasTexture(512, 384, g => draw(g, true))
    for (const t of [map, emissiveMap]) t.repeat.set(1 / 16, 1 / 12)
    return new THREE.MeshStandardMaterial({ map, emissiveMap, emissive: 0xffffff, emissiveIntensity: 0.35, roughness: 0.85, metalness: 0.1 })
  }
  const facades = [facade('#5a5d64', '#3e4046', 0.08), facade('#57534d', '#3d3a35', 0.06), facade('#4c5058', '#34373e', 0.1), facade('#615b54', '#46413b', 0.05)]
  // Retaining walls under the decks: bare concrete, a hazard band along the top.
  const retaining = canvasTexture(256, 256, g => {
    paint.concrete('#3a3a3c', 20)(g)
    for (let i = 0; i < 120; i++) (g.fillStyle = 'rgba(0,0,0,0.12)'), g.fillRect(rand(0, 256), rand(0, 256), 2, rand(10, 60))
  })
  retaining.repeat.set(0.25, 0.25)
  const ledge = new THREE.MeshStandardMaterial({ map: retaining, roughness: 0.9 })

  // Wet floor: tiles; puddles (smooth patches in the roughness map) catch the city's glow.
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
          p.addColorStop(0.6, '#5a5a5a') // smooth, not a mirror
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
  const wet = (size: number, draw: (g: CanvasRenderingContext2D) => void, opts: THREE.MeshStandardMaterialParameters = {}) =>
    floorMat(size, draw, { roughnessMap: puddles, metalness: 0.2, envMap: city, envMapIntensity: 0.6, ...opts })
  const asphalt = wet(4, g => (paint.concrete('#1a1b1e', 30)(g), (g.fillStyle = '#5a5030'), g.fillRect(0, 124, 256, 6)))
  const grating = floorMat(1, g => {
    g.fillStyle = '#25282d'
    g.fillRect(0, 0, 256, 256)
    g.fillStyle = '#121418'
    for (let i = 0; i < 256; i += 32) g.fillRect(i, 0, 6, 256), g.fillRect(0, i + 14, 256, 4)
  }, { metalness: 0.4, roughness: 0.7, envMap: city, envMapIntensity: 0.4 })

  // Toxic canal water.
  const sludge = canvasTexture(128, 128, g => {
    g.fillStyle = '#000'
    g.fillRect(0, 0, 128, 128)
    for (let i = 0; i < 70; i++) (g.fillStyle = `rgba(120,200,90,${rand(0.2, 0.7)})`), g.fillRect(rand(0, 128), rand(0, 128), rand(4, 18), 2)
  })
  sludge.repeat.set(0.2, 0.2)
  const water = new THREE.MeshStandardMaterial({ color: 0x0e1a10, emissive: 0x5a8a40, emissiveMap: sludge, emissiveIntensity: 0.5, roughness: 0.15, metalness: 0.3, envMap: city })

  // Tunnel roofs: concrete, and a fluorescent tube every few metres (some of them dying).
  const roof = new THREE.MeshStandardMaterial({ map: retaining, color: 0x77777a, roughness: 0.9 })
  const tubes: List = []
  const tubeLights: THREE.PointLight[] = []
  for (let z = 0; z < D; z++)
    for (let x = 0; x < W; x++)
      if (at(x, z)?.kind === 'cave' && (x * 7 + z * 3) % 5 === 0) {
        const y = h(x + 0.5, z + 0.5)! + CAVE_H - 0.05
        tubes.push({ p: V(x + 0.5, y, z + 0.5), r: x % 2 ? 0 : Math.PI / 2, c: glow(0xd8ffe8, Math.random() < 0.2 ? 0.25 : 0.75) })
        if ((x + z) % 4 === 0) {
          const l = new THREE.PointLight(0xc8e8d8, 3, 7, 1.2)
          l.position.set(x + 0.5, y - 0.3, z + 0.5)
          tubeLights.push(l)
        }
      }
  group.add(instances(new THREE.BoxGeometry(1.2, 0.05, 0.08), new THREE.MeshBasicMaterial(), tubes), ...tubeLights)

  // Rain: streaks in a box that follows you; each drop stays put in the world until it wraps round.
  const N = 1500, R = 12, H = 10
  const seeds = Array.from({ length: N }, () => [rand(0, 2 * R), rand(0, 2 * R), rand(0, H)])
  const drops = new Float32Array(N * 6)
  const rainGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(drops, 3))
  const rain = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: 0x8a98a8, transparent: true, opacity: 0.25 }))
  rain.frustumCulled = false
  const wrap = (v: number, n: number) => ((v % n) + n) % n

  // The street furniture along the floor's edge. Against a building: lamps, pipes, air-con boxes, signs and cables.
  // At a drop (a bridge, a deck over the street): a rail.
  const fronts = edges.filter(e => e.out > Math.max(e.ya, e.yb) + 4 && e.area.kind !== 'cave')
  const rails: THREE.BufferGeometry[] = [], posts: List = [], pipes: List = [], units: List = [], poles: List = [], heads: List = []
  const turn = (e: Kit['edges'][number]) => -Math.atan2(e.b[1] - e.a[1], e.b[0] - e.a[0])
  const pt = (e: Kit['edges'][number], t: number, inset: number) => V(e.a[0] + (e.b[0] - e.a[0]) * t + e.n[0] * inset, e.ya + (e.yb - e.ya) * t, e.a[1] + (e.b[1] - e.a[1]) * t + e.n[1] * inset)
  for (const e of edges) {
    const len = Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1])
    if (e.out < Math.min(e.ya, e.yb) - 0.8) {
      const p = pt(e, 0.5, 0.06)
      for (const y of [0.5, 1.05]) rails.push(new THREE.BoxGeometry(len + 0.04, 0.05, 0.05).rotateY(turn(e)).translate(p.x, p.y + y, p.z))
      if (e.area.kind === 'bridge') rails.push(new THREE.BoxGeometry(len + 0.04, 0.5, 0.15).rotateY(turn(e)).translate(p.x, p.y - 0.25, p.z)) // the girder
      if (Math.random() < 0.5) {
        const q = pt(e, 0, 0.06)
        posts.push({ p: V(q.x, q.y, q.z), s: V(1, 1.1, 1) })
        if (e.area.kind === 'bridge' && Math.random() < 0.3) posts.push({ p: V(q.x, e.out, q.z), s: V(4, q.y - e.out, 4) }) // a pier, down to the canal or the abyss
      }
    }
  }
  for (const e of fronts) {
    const r = Math.random()
    const p = pt(e, Math.random(), -0.02)
    if (r < 0.06) pipes.push({ p: V(p.x + e.n[0] * 0.15, p.y, p.z + e.n[1] * 0.15), s: V(1, rand(6, 14), 1) })
    else if (r < 0.14) units.push({ p: V(p.x + e.n[0] * 0.3, p.y + rand(2.8, 7), p.z + e.n[1] * 0.3), r: turn(e) })
    else if (r < 0.18 && e.area.name === 'Hall' && e.area.kind !== 'bridge') {
      poles.push({ p: V(p.x + e.n[0] * 0.2, p.y, p.z + e.n[1] * 0.2) }) // a street lamp, leaning out over the street
      heads.push({ p: V(p.x + e.n[0] * 0.9, p.y + 3.9, p.z + e.n[1] * 0.9), r: turn(e) })
    }
  }
  if (rails.length) group.add(new THREE.Mesh(mergeGeometries(rails), new THREE.MeshStandardMaterial({ color: 0x3a3f48, roughness: 0.4, metalness: 0.8, envMap: city })))
  const steel = new THREE.MeshStandardMaterial({ color: 0x30343c, roughness: 0.5, metalness: 0.7, envMap: city })
  group.add(
    instances(new THREE.BoxGeometry(0.08, 1, 0.08).translate(0, 0.5, 0), steel, posts),
    instances(cyl(0.09, 1, 8), steel, pipes),
    instances(new THREE.BoxGeometry(0.9, 0.6, 0.5), steel, units),
    instances(new THREE.CylinderGeometry(0.06, 0.08, 4, 6).translate(0, 2, 0), steel, poles),
    instances(new THREE.BoxGeometry(0.5, 0.1, 0.25), new THREE.MeshBasicMaterial({ color: glow(0xffb060, 1.1) }), heads),
  )

  // Cables sagging across the streets, from one building front to one facing it.
  const cables: number[] = []
  for (let i = 0; i < 90 && fronts.length; i++) {
    const e = pick(fronts)
    const p = pt(e, Math.random(), 0)
    const facing = fronts.filter(f => f.n[0] * e.n[0] + f.n[1] * e.n[1] < -0.7 && Math.hypot(f.a[0] - p.x, f.a[1] - p.z) < 14 && Math.hypot(f.a[0] - p.x, f.a[1] - p.z) > 3)
    if (!facing.length) continue
    const f = pick(facing)
    const q = pt(f, Math.random(), 0)
    const y0 = p.y + rand(4.5, 9), y1 = q.y + rand(4.5, 9), sag = rand(0.5, 1.8)
    for (let k = 0; k < 12; k++)
      for (const t of [k / 12, (k + 1) / 12]) cables.push(p.x + (q.x - p.x) * t, y0 + (y1 - y0) * t - sag * 4 * t * (1 - t), p.z + (q.z - p.z) * t)
  }
  group.add(new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(cables, 3)), new THREE.LineBasicMaterial({ color: 0x0c0d10 })))

  // Signs: narrow ones sticking out over the street, big propaganda boards flat on the walls higher up. Soft light only.
  const signs: { mesh: THREE.Mesh; flicker: number }[] = []
  const lettering = (text: string, color: string, tall: boolean) =>
    canvasTexture(tall ? 128 : 512, tall ? 384 : 256, g => {
      const [w, hh] = tall ? [128, 384] : [512, 256]
      g.fillStyle = '#05070acc'
      g.fillRect(0, 0, w, hh)
      g.strokeStyle = color
      g.globalAlpha = 0.5
      g.lineWidth = 4
      g.strokeRect(6, 6, w - 12, hh - 12)
      g.globalAlpha = 1
      g.fillStyle = color
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      if (tall) {
        g.font = 'bold 56px system-ui, sans-serif'
        const letters = text.split('')
        letters.forEach((c, i) => g.fillText(c, 64, ((i + 0.5) * hh) / letters.length))
      } else {
        const [big, small] = text.split('|')
        g.font = 'bold 84px system-ui, sans-serif'
        g.fillText(big, 256, small ? 100 : 128, 470)
        if (small) (g.font = '500 30px system-ui, sans-serif'), (g.globalAlpha = 0.7), g.fillText(small, 256, 190, 470)
      }
      g.globalAlpha = 0.12
      g.fillStyle = '#000'
      for (let y = 0; y < hh; y += 4) g.fillRect(0, y, w, 2) // scanlines
    })
  const SHOPS = ['BAR', 'HOTEL', 'NOODLE', 'PAWN', '24H', 'RATION', 'CHROME', 'SYNTH', 'REPAIR', 'CLINIC', 'TOBACCO', 'KARAOKE']
  const SLOGANS = ['OBEY|COMPLIANCE IS FREEDOM', 'CURFEW 22:00|STAY IN YOUR SECTOR', 'YOU ARE SEEN|REPORT ANOMALIES', 'WORK  SLEEP  REPEAT', 'KAIRO CORP|WE OWN TOMORROW', 'NEXIS|BREATHE BETTER AIR', 'ID REQUIRED|BEYOND THIS POINT', 'TRUST THE SYSTEM']
  const sign = (mat: THREE.MeshBasicMaterial, w: number, hh: number, p: THREE.Vector3, rot: number, both = false) => {
    const geo = new THREE.PlaneGeometry(w, hh)
    const mesh = new THREE.Mesh(both ? mergeGeometries([geo, geo.clone().rotateY(Math.PI)]) : geo, mat)
    mesh.position.copy(p)
    mesh.rotation.y = rot
    group.add(mesh)
    signs.push({ mesh, flicker: Math.random() < 0.25 ? rand(5, 30) : 0 })
  }
  const bright = (c: string, k: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color(k, k, k), side: THREE.DoubleSide, transparent: true, map: lettering(c, pick(SIGN), false) })
  for (const e of fronts) {
    const r = Math.random()
    if (r < 0.035) {
      const p = pt(e, 0.5, 0.75)
      const text = pick(SHOPS)
      sign(new THREE.MeshBasicMaterial({ map: lettering(text, pick(SIGN), true), color: new THREE.Color(1.1, 1.1, 1.1), transparent: true }), 0.7, 2.1, p.setY(p.y + rand(3.2, 5.5)), Math.atan2(e.b[0] - e.a[0], e.b[1] - e.a[1]), true) // edge-on to the wall: you read it down the street
    } else if (r < 0.05 && e.out > Math.max(e.ya, e.yb) + 10) {
      const p = pt(e, 0.5, 0.05)
      sign(bright(pick(SLOGANS), 1), 6, 3, p.setY(p.y + rand(7, 10)), Math.atan2(e.n[0], e.n[1])) // flat on the wall
    }
  }

  // Every room has its own floor and its own kind of props along the walls (solid cover to hide behind),
  // and some a landmark: the reactor core, the data column, the eye over the plaza, the maglev line.
  const crateTex = canvasTexture(128, 128, g => {
    g.fillStyle = '#2e3138'
    g.fillRect(0, 0, 128, 128)
    g.strokeStyle = '#17191d'
    g.lineWidth = 8
    g.strokeRect(4, 4, 120, 120)
    for (let x = -128; x < 128; x += 24) (g.fillStyle = '#9a7a20'), g.beginPath(), g.moveTo(x, 104), g.lineTo(x + 12, 104), g.lineTo(x + 24, 92), g.lineTo(x + 12, 92), g.fill() // hazard stripe
    g.fillStyle = '#6a7080'
    g.font = 'bold 18px monospace'
    g.fillText(`BLK-${(Math.random() * 90 + 10) | 0}`, 14, 34)
  })
  const leds = canvasTexture(64, 192, g => {
    g.fillStyle = '#000'
    g.fillRect(0, 0, 64, 192)
    for (let y = 8; y < 186; y += 9) for (let x = 8; x < 58; x += 8) if (Math.random() < 0.35) (g.fillStyle = pick(['#5ac890', '#5aa8c0', '#c0a050', '#c05050'])), g.fillRect(x, y, 3, 2)
  })
  const cross = canvasTexture(64, 128, g => {
    g.fillStyle = '#b8c0bc'
    g.fillRect(0, 0, 64, 128)
    g.fillStyle = '#3a8a60'
    g.fillRect(26, 30, 12, 36)
    g.fillRect(14, 42, 36, 12)
  })
  const M = {
    crate: new THREE.MeshStandardMaterial({ map: crateTex, roughness: 0.6, metalness: 0.4, envMap: city, envMapIntensity: 0.4 }),
    rack: new THREE.MeshStandardMaterial({ color: 0x15171c, roughness: 0.4, metalness: 0.6, emissive: 0xffffff, emissiveMap: leds, emissiveIntensity: 1.2 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x3a3e46, roughness: 0.35, metalness: 0.7, envMap: city }),
    dark: new THREE.MeshStandardMaterial({ color: 0x1a1c22, roughness: 0.5, metalness: 0.5, envMap: city, envMapIntensity: 0.5 }),
    concrete: new THREE.MeshStandardMaterial({ map: retaining, roughness: 0.9 }),
    white: new THREE.MeshStandardMaterial({ map: cross, roughness: 0.4 }),
    dead: new THREE.MeshStandardMaterial({ color: 0x2a2622, roughness: 1, flatShading: true }),
    hazard: new THREE.MeshStandardMaterial({ color: 0x8a6a1a, roughness: 0.5, metalness: 0.4 }),
    screen: (c: string) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(1.1) }),
  }
  const screens = SIGN.map(M.screen)
  const tarps = SIGN.map(c => new THREE.MeshStandardMaterial({ color: new THREE.Color(c).multiplyScalar(0.5), roughness: 0.9, side: THREE.DoubleSide }))
  const props = solids(h)
  type Put = ReturnType<typeof props.at>
  const KIT: Record<string, (put: Put, r: number) => void> = {
    crates(put, r) {
      const s = 0.75 + r * 0.3
      put(M.crate, box(s, s, s))
      if (r > 0.5) put(M.crate, box(0.55, 0.55, 0.55).rotateY(0.4), 0, s)
    },
    rack: put => put(M.rack, box(0.8, 2.2, 0.8)),
    barrel: put => put(M.metal, cyl(0.32, 0.95)),
    cabinet(put, r) { // arcade machine, its attract screen on
      put(M.dark, box(0.75, 1.75, 0.7))
      put(screens[(r * screens.length) | 0], box(0.6, 0.45, 0.04).rotateX(-0.25), 0, 1.15, -0.37)
    },
    medical(put, r) {
      put(M.white, box(0.9, 1.6, 0.5), 0, 0, 0.15)
      if (r > 0.5) put(M.white, box(0.5, 0.8, 0.5), 0.75, 0, 0.15)
    },
    shelf(put, r) {
      for (const y of [0.4, 1.2, 2]) put(M.dark, box(0.95, 0.05, 0.5), 0, y, 0.2)
      for (const x of [-0.45, 0.45]) put(M.dark, box(0.05, 2.1, 0.5), x, 0, 0.2)
      for (const y of [0.45, 1.25]) put(M.crate, box(0.4, 0.4, 0.4), r > 0.5 ? -0.2 : 0.2, y, 0.2)
    },
    pipes(put) {
      for (const x of [-0.25, 0.2]) put(M.metal, cyl(0.14, 3), x, 0, 0.25)
      put(M.hazard, cyl(0.34, 0.9), 0, 0, -0.15)
    },
    desk(put, r) {
      put(M.dark, box(1, 0.75, 0.6))
      put(screens[0], box(0.5, 0.32, 0.03), -0.2, 0.85, 0.05)
      if (r > 0.4) put(screens[1], box(0.4, 0.28, 0.03).rotateY(0.3), 0.28, 0.85, 0.05)
    },
    stall(put, r) { // a food stall under a tarp
      put(M.crate, box(0.9, 0.95, 0.55))
      put(tarps[(r * 9) % tarps.length | 0], box(1.1, 0.03, 0.9).rotateX(0.3), 0, 2.1, -0.1)
      for (const x of [-0.45, 0.45]) put(M.dark, box(0.04, 2.1, 0.04), x, 0, -0.45)
      if (r > 0.5) put(screens[1], box(0.3, 0.2, 0.03), 0, 1.6, -0.45) // a menu screen
    },
    barrier: (put, r) => put(M.concrete, new THREE.CylinderGeometry(0.2, 0.4, 0.85, 4, 1).rotateY(Math.PI / 4).scale(r > 0.5 ? 2.6 : 1.8, 1, 0.6).translate(0, 0.42, 0)), // a jersey barrier
    tree(put) { // a dead tree in a planter
      put(M.concrete, box(0.9, 0.5, 0.9))
      put(M.dead, new THREE.CylinderGeometry(0.04, 0.1, 2.2, 5).translate(0, 1.6, 0))
      for (const a of [0.6, 2.6, 4.4]) put(M.dead, new THREE.CylinderGeometry(0.02, 0.04, 0.9, 4).translate(0, 0.45, 0).rotateZ(0.9).rotateY(a), 0, 2)
    },
    kiosk(put, r) { // a ticket or ID machine
      put(M.metal, box(0.6, 1.6, 0.4))
      put(screens[r > 0.5 ? 0 : 4], box(0.42, 0.5, 0.03), 0, 1.0, -0.21)
    },
  }
  const ROOMS: Record<string, { kit: (keyof typeof KIT)[]; floor: THREE.Material }> = {
    Plaza: { kit: ['barrier', 'tree', 'kiosk'], floor: wet(4, paint.tiles('#24262c', '#121318', 2, 4)) },
    Market: { kit: ['stall', 'crates'], floor: wet(6, g => (paint.concrete('#1c1c20', 30)(g), (g.fillStyle = '#6a5a3088'), [16, 80, 144, 208].forEach(x => g.fillRect(x, 124, 40, 8)))) },
    Arcade: { kit: ['cabinet'], floor: floorMat(2, g => { g.fillStyle = '#1c1820'; g.fillRect(0, 0, 256, 256); for (let i = 0; i < 50; i++) (g.strokeStyle = '#3a3044'), (g.lineWidth = 3), g.strokeRect(rand(0, 256), rand(0, 256), rand(6, 18), rand(6, 18)) }) },
    Maglev: { kit: ['kiosk', 'tree'], floor: wet(2, g => (paint.tiles('#34363c', '#1e2024', 2, 3)(g), (g.fillStyle = '#8a7a3a'), g.fillRect(0, 0, 256, 10))) },
    'Server Farm': { kit: ['rack'], floor: floorMat(1.2, paint.tiles('#2a2e36', '#1a3a40', 2, 3), { metalness: 0.3, roughness: 0.3, envMap: city }) },
    Clinic: { kit: ['medical'], floor: floorMat(1, paint.tiles('#9aa4a0', '#6a7470', 2, 6), { roughness: 0.3, envMap: city, envMapIntensity: 0.3 }) },
    Docks: { kit: ['shelf', 'crates', 'barrel'], floor: wet(4, g => (paint.concrete('#2e2e30')(g), (g.fillStyle = '#7a6a20'), g.fillRect(0, 0, 256, 6), g.fillRect(0, 0, 6, 256))) },
    Reactor: { kit: ['pipes', 'barrel'], floor: floorMat(1, g => { g.fillStyle = '#3a2a24'; g.fillRect(0, 0, 256, 256); g.fillStyle = '#141416'; for (let i = 0; i < 256; i += 32) g.fillRect(i, 0, 10, 256), g.fillRect(0, i, 256, 10) }, { metalness: 0.6, roughness: 0.5 }) },
    Spire: { kit: ['crates'], floor: floorMat(3, g => (paint.tiles('#2c2e34', '#17181c', 1, 4)(g), (g.fillStyle = '#7a6a2a'), g.fillRect(0, 0, 256, 8), g.fillRect(0, 0, 8, 256)), { roughness: 0.5, metalness: 0.4, envMap: city }) },
    Security: { kit: ['desk'], floor: floorMat(1, g => { g.fillStyle = '#18171c'; g.fillRect(0, 0, 256, 256); g.fillStyle = '#2a2830'; g.fillRect(0, 0, 256, 2); g.fillRect(0, 0, 2, 256) }) },
  }
  for (const { x, z, area, wall } of spots) {
    const kit = ROOMS[area.name]?.kit ?? ['crates']
    KIT[kit[(rng() * kit.length) | 0]](props.at(x, z, wall), rng())
  }

  // Landmarks, placed relative to their room.
  const room = (name: string) => mainRects(m).find(a => a.name === name)!
  const centre = (a: Area) => [a.x + a.w / 2, a.z + a.d / 2] as const
  {
    const a = room('Reactor')
    const put = props.at(a.x + a.w / 2, a.z + a.d * 0.62)
    put(M.dark, cyl(1.1, 0.5, 24))
    // the core: a dark casing, heat showing through its slits
    const slits = canvasTexture(64, 64, g => {
      g.fillStyle = '#1a1412'
      g.fillRect(0, 0, 64, 64)
      g.fillStyle = '#d87048'
      for (let x = 5; x < 64; x += 16) g.fillRect(x, 4, 5, 56)
    })
    slits.repeat.set(6, 3)
    put(new THREE.MeshBasicMaterial({ map: slits, color: glow(0xffffff, 0.8) }), cyl(0.7, 4.5, 24), 0, 0.5)
    for (const y of [1.2, 2.4, 3.6]) put(M.metal, new THREE.TorusGeometry(0.85, 0.08, 8, 24).rotateX(Math.PI / 2), 0, y)
  }
  {
    const [x, z] = centre(room('Server Farm'))
    const put = props.at(x - 1, z)
    put(M.dark, cyl(0.9, 0.3, 24))
    put(new THREE.MeshBasicMaterial({ color: glow(0x5ac8a8, 0.65), transparent: true, opacity: 0.45, depthWrite: false }), cyl(0.5, 6, 24), 0, 0.3)
  }
  // The spire: a tower standing in the abyss, a steel stair wound round it to 21 m and a glass lift on up to the roof at
  // 62, over the air traffic. On the roof an aerial mast with red lights, a dish, a rail round the edge but for the lift's
  // door; below, all the undercity and the city past it.
  const spire = room('Spire')
  const [SX, SZ] = centre(spire)
  const reds: List = [] // aircraft warning lights: they blink together
  const strut = (list: THREE.BufferGeometry[], a: THREE.Vector3, b: THREE.Vector3, w: number) => {
    const o = new THREE.Object3D()
    o.position.copy(a).add(b).multiplyScalar(0.5)
    o.lookAt(b)
    o.updateMatrix()
    list.push(new THREE.BoxGeometry(w, w, a.distanceTo(b)).applyMatrix4(o.matrix))
  }
  {
    const s = spire, bottom = -40, tall = s.y - 0.05 - bottom
    const shaft = new THREE.BoxGeometry(s.w, tall, s.d)
    const uv = shaft.attributes.uv
    const span = [[s.d, tall], [s.d, tall], [s.w, s.d], [s.w, s.d], [s.w, tall], [s.w, tall]] // metres across and up each face, so the windows are storey-sized
    for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) uv.setXY(f * 4 + k, uv.getX(f * 4 + k) * span[f][0], uv.getY(f * 4 + k) * span[f][1])
    group.add(new THREE.Mesh(shaft.translate(SX, bottom + tall / 2, SZ), facades[2]))
    sign(bright('KAIRO CORP|WE OWN TOMORROW', 1), 5, 2.5, V(SX, 6, s.z + s.d + 0.06), 0)
    sign(new THREE.MeshBasicMaterial({ map: lettering('KAIRO', '#e07ad0', true), color: new THREE.Color(0.9, 0.9, 0.9), transparent: true }), 1.6, 4.8, V(SX, 44, s.z + s.d + 0.06), 0)
    // Above the stair (head height clear of it), floor bands, a crown under the roof and faint light down the corners.
    const trim: THREE.BufferGeometry[] = []
    for (let y = 27; y < s.y - 4; y += 7) trim.push(new THREE.BoxGeometry(s.w + 0.3, 0.3, s.d + 0.3).translate(SX, y, SZ))
    trim.push(new THREE.BoxGeometry(s.w + 0.4, 1, s.d + 0.4).translate(SX, s.y - 0.55, SZ))
    group.add(new THREE.Mesh(mergeGeometries(trim), steel))
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, k]) => new THREE.BoxGeometry(0.08, s.y - 26, 0.08).translate(SX + i * (s.w / 2 + 0.02), (s.y + 24) / 2, SZ + k * (s.d / 2 + 0.02)))
    group.add(new THREE.Mesh(mergeGeometries(corners), new THREE.MeshBasicMaterial({ color: glow(0x9ab8e0, 0.45) })))

    // The lift: a glass tube up the north face, from the top of the stair to the roof. main.ts rides it.
    const L = m.lift!, lo = h(L.stops[0][0], L.stops[0][1])!, top = s.y + 2.6
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, top - lo, 24, 1, true).translate(L.x, (lo + top) / 2, L.z), new THREE.MeshBasicMaterial({ color: 0x5a88a8, transparent: true, opacity: 0.07, side: THREE.DoubleSide, depthWrite: false }))
    tube.userData.lift = true // solid, and what you aim at to ride
    colliders.add(tube)
    const frame: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(0.8, 0.8, 0.15, 24).translate(L.x, top, L.z)]
    for (let y = lo + 0.05; y < top; y += 2.5) frame.push(new THREE.TorusGeometry(0.72, 0.035, 6, 24).rotateX(Math.PI / 2).translate(L.x, y, L.z))
    for (const a of [0, 2.1, 4.2]) frame.push(new THREE.BoxGeometry(0.06, top - lo, 0.06).translate(L.x + Math.cos(a) * 0.72, (lo + top) / 2, L.z - Math.sin(a) * 0.72))
    group.add(new THREE.Mesh(mergeGeometries(frame), steel))
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.1, top - lo, 0.04).translate(L.x, (lo + top) / 2, L.z + 0.62), new THREE.MeshBasicMaterial({ color: glow(0xffb060, 0.9) })) // up the back of the tube: the way up, seen across the city
    group.add(strip)

    // The rail round the roof's edge (solid), in half-metre lengths, left out where the stair comes up level.
    const put = props.at(0, 0, [0, 1], 0, 0)
    for (const [x0, z0, dx, dz, nx, nz] of [[s.x, s.z, 1, 0, 0, -1], [s.x + s.w, s.z, 0, 1, 1, 0], [s.x + s.w, s.z + s.d, -1, 0, 0, 1], [s.x, s.z + s.d, 0, -1, -1, 0]])
      for (let t = 0; t < (dx ? s.w : s.d); t += 0.5) {
        const px = x0 + dx * (t + 0.25) - nx * 0.12, pz = z0 + dz * (t + 0.25) - nz * 0.12
        if (Math.abs((h(px + nx * 0.7, pz + nz * 0.7) ?? -99) - s.y) <= STEP) continue
        if (Math.abs(px - L.x) < 0.5 && Math.abs(pz - L.z) < 1.5) continue // the lift's door: the tube itself blocks the gap
        for (const yy of [0.5, 1.05]) put(steel, new THREE.BoxGeometry(dx ? 0.52 : 0.06, 0.06, dz ? 0.52 : 0.06).translate(px, s.y + yy, pz))
        if (t % 1.5 === 0) put(steel, new THREE.BoxGeometry(0.07, 1.1, 0.07).translate(px, s.y + 0.55, pz))
      }
    // The mast: three legs leaning in, rungs, a dish, red lights halfway and on top.
    const lattice: THREE.BufferGeometry[] = []
    const leg = (a: number, r: number, yy: number) => V(SX + Math.cos(a) * r, s.y + yy, SZ + Math.sin(a) * r)
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2
      strut(lattice, leg(a, 0.7, 0), leg(a, 0.12, 15), 0.09)
      for (let yy = 1.5; yy < 14; yy += 1.5) strut(lattice, leg(a, 0.7 - (0.58 * yy) / 15, yy), leg(a + (Math.PI * 2) / 3, 0.7 - (0.58 * yy) / 15, yy), 0.04)
    }
    group.add(new THREE.Mesh(mergeGeometries(lattice), steel))
    put(steel, new THREE.BoxGeometry(1.4, 0.4, 1.4).translate(SX, s.y + 0.2, SZ)) // its footing, solid
    reds.push({ p: V(SX, s.y + 15.1, SZ) }, { p: V(SX + 0.4, s.y + 8, SZ) })
    // Lamps on the tower wall over the stair, every 3 m, and a warm light at three of its corners.
    const stair = m.areas.find(a => a.path && a.path.some(p => Math.hypot(p[0] - SX, p[1] - SZ) < 6))!.path!
    const lamps: List = []
    for (let i = 1; i < stair.length; i++) {
      const [ax, az, ay] = stair[i - 1], [bx, bz, by] = stair[i], len = Math.hypot(bx - ax, bz - az)
      const [nx, nz] = Math.abs(bx - ax) > Math.abs(bz - az) ? [0, Math.sign(SZ - az)] : [Math.sign(SX - ax), 0] // toward the tower
      for (let d = 1.5; d < len; d += 3) {
        const t = d / len
        lamps.push({ p: V(ax + (bx - ax) * t + nx * 0.93, ay + (by - ay) * t + 2.3, az + (bz - az) * t + nz * 0.93), r: Math.atan2(nx, nz) })
      }
      if (i >= 1 && i <= 3) {
        const light = new THREE.PointLight(0xffb070, 4, 9, 1)
        light.position.set(bx - nx * 0.2, by + 2.6, bz - nz * 0.2)
        group.add(light)
      }
    }
    group.add(instances(new THREE.BoxGeometry(0.35, 0.12, 0.22), new THREE.MeshBasicMaterial({ color: glow(0xffb060, 1.1) }), lamps))
    // Over the stair's head, turned toward the market stairs: the way up.
    const [hx, hz, hy] = stair[0]
    sign(new THREE.MeshBasicMaterial({ map: lettering('SPIRE ↑|STAIR & LIFT TO THE SKY DECK', '#ffb060', false), color: new THREE.Color(1.2, 1.2, 1.2), transparent: true }), 3.2, 1.6, V(hx, hy + 2.9, hz + 0.3), -0.75 * Math.PI, true)
    const dish = new THREE.Mesh(new THREE.SphereGeometry(1.1, 18, 6, 0, Math.PI * 2, 0, 0.7).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x8a8e96, roughness: 0.5, metalness: 0.6, side: THREE.DoubleSide }))
    dish.position.copy(leg(-2.2, 0.9, 5.5))
    dish.lookAt(dish.position.clone().add(V(-0.6, 0.35, -1)))
    group.add(dish)
  }

  // Rooftops (along the streets and on past them, as far as you can see from the spire): air-con, water tanks, stair
  // huts with a lit door, and on the tall blocks an aerial with a red light.
  const acs: List = [], tanks: List = [], huts: List = [], aerials: List = []
  const roofAt = (x: number, z: number) => (at(Math.floor(x), Math.floor(z)) || cell(Math.floor(x), Math.floor(z)) ? undefined : ground(Math.floor(x), Math.floor(z)))
  for (let bz = Math.floor(-margin / 6); bz * 6 < D + margin; bz++)
    for (let bx = Math.floor(-margin / 6); bx * 6 < W + margin; bx++) {
      const y = roofAt(bx * 6 + 3, bz * 6 + 3)
      if (y === undefined) continue
      const spot = () => {
        const x = bx * 6 + rand(1, 5), z = bz * 6 + rand(1, 5)
        return roofAt(x, z) === y ? V(x, y, z) : undefined
      }
      const add = (list: List, k = 1, extra = {}) => {
        if (Math.random() > k) return
        const p = spot()
        if (p) list.push({ p, r: ((Math.random() * 4) | 0) * (Math.PI / 2), ...extra })
        return p
      }
      for (let i = 0; i < 3; i++) add(acs)
      add(tanks, 0.3)
      add(huts, 0.35)
      if (y >= 18) {
        const t = rand(4, 8), p = add(aerials, 0.6, { s: V(1, t, 1) })
        if (p) reds.push({ p: V(p.x, y + t, p.z) })
      }
    }
  const aviation = instances(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshBasicMaterial({ color: glow(0xff2a2a, 1.6), fog: false }), reds)
  group.add(
    instances(new THREE.BoxGeometry(1.2, 0.8, 1).translate(0, 0.4, 0), steel, acs),
    instances(cyl(0.9, 1.8, 12).translate(0, 0.5, 0), M.dark, tanks),
    instances(new THREE.BoxGeometry(1.6, 2.3, 1.8).translate(0, 1.15, 0), M.concrete, huts),
    instances(new THREE.PlaneGeometry(0.8, 1.8).translate(0, 0.95, 0.91), new THREE.MeshBasicMaterial({ color: glow(0xffb070, 0.8) }), huts), // the lit doorway
    instances(cyl(0.05, 1, 6), steel, aerials),
    aviation,
  )
  colliders.add(...props.meshes())

  // The eye: a hologram over the plaza that turns to watch you.
  const eye = new THREE.Group()
  eye.userData.noShadow = true // it turns to watch you
  {
    const iris = canvasTexture(256, 256, g => {
      const r = g.createRadialGradient(128, 128, 10, 128, 128, 128)
      r.addColorStop(0, '#000')
      r.addColorStop(0.18, '#000')
      r.addColorStop(0.2, '#9ad8e0')
      r.addColorStop(0.45, '#3a7a88')
      r.addColorStop(0.5, '#0000')
      g.fillStyle = r
      g.fillRect(0, 0, 256, 256)
      g.strokeStyle = '#9ad8e080'
      for (let i = 0; i < 40; i++) {
        const a = (i / 40) * Math.PI * 2
        g.beginPath(), g.moveTo(128 + Math.cos(a) * 28, 128 + Math.sin(a) * 28), g.lineTo(128 + Math.cos(a) * 58, 128 + Math.sin(a) * 58), g.stroke()
      }
    })
    const holo = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide } as const
    eye.add(
      new THREE.Mesh(new THREE.CircleGeometry(1.6, 48), new THREE.MeshBasicMaterial({ map: iris, color: new THREE.Color(0.9, 0.9, 0.9), ...holo })),
      new THREE.Mesh(new THREE.TorusGeometry(2.1, 0.04, 6, 64), new THREE.MeshBasicMaterial({ color: 0x5a9aa8, opacity: 0.6, ...holo })),
      new THREE.Mesh(new THREE.TorusGeometry(2.5, 0.02, 6, 64), new THREE.MeshBasicMaterial({ color: 0x5a9aa8, opacity: 0.35, ...holo })),
    )
    const [x, z] = centre(room('Plaza'))
    eye.position.set(x, 7.5, z)
    group.add(eye)
  }

  // The maglev: an overhead line across the platform, a train out of one tower and into another every half minute.
  const line = room('Maglev')
  const lineY = line.y + 6.5, lineZ = line.z + 3.5
  const beam = new THREE.Mesh(new THREE.BoxGeometry(line.w + 16, 0.5, 0.8).translate(line.x + line.w / 2, lineY + 0.25, lineZ), steel)
  const train = new THREE.Group()
  train.userData.noShadow = true
  for (let i = 0; i < 4; i++) {
    train.add(new THREE.Mesh(new THREE.BoxGeometry(9.5, 2.3, 2.6).translate(i * 10, -1.4, 0), new THREE.MeshStandardMaterial({ color: 0x4a4e56, roughness: 0.3, metalness: 0.8, envMap: city })))
    for (const s of [-1, 1]) train.add(new THREE.Mesh(new THREE.PlaneGeometry(8.6, 0.6).rotateY(s > 0 ? 0 : Math.PI).translate(i * 10, -1.1, s * 1.31), new THREE.MeshBasicMaterial({ color: glow(0xe8d8b0, 0.9) })))
  }
  train.position.set(-100, lineY, lineZ)
  group.add(beam, train)

  // Drones on patrol, each with a searchlight cone.
  const drones = Array.from({ length: 4 }, (_, i) => {
    const d = new THREE.Group()
    d.userData.noShadow = true
    d.add(
      new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.25, 0.9), M.dark),
      new THREE.Mesh(new THREE.SphereGeometry(0.08, 6, 4).translate(0, -0.15, 0.4), new THREE.MeshBasicMaterial({ color: glow(0xff3030, 2) })),
      new THREE.Mesh(new THREE.ConeGeometry(2.4, 12, 24, 1, true).translate(0, -6, 0), new THREE.MeshBasicMaterial({ color: 0xc8d8e0, transparent: true, opacity: 0.012, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })),
    )
    group.add(d)
    return { d, phase: i * 1.7, speed: rand(0.04, 0.07) }
  })

  // Steam from grates in the street.
  const vents = Array.from({ length: 8 }, () => {
    for (;;) {
      const x = rand(2, W - 2), z = rand(2, D - 2), a = at(x | 0, z | 0)
      if (a && a.kind !== 'bridge' && a.kind !== 'cave' && a.y === 0) return V(x, 0, z)
    }
  })
  const PUFFS = 14
  const steamPos = new Float32Array(vents.length * PUFFS * 3)
  const steamGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(steamPos, 3))
  const puff = canvasTexture(64, 64, g => {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32)
    r.addColorStop(0, '#ffffff')
    r.addColorStop(1, '#ffffff00')
    g.fillStyle = r
    g.fillRect(0, 0, 64, 64)
  })
  const steam = new THREE.Points(steamGeo, new THREE.PointsMaterial({ size: 1.3, map: puff, color: 0x8a909a, transparent: true, opacity: 0.07, depthWrite: false }))
  steam.frustumCulled = false

  // Air traffic: lanes of lights high between the towers, headlights one way and tail-lights the other. You only see
  // it from up the spire; down in the streets it's lost in the smog.
  const lanes = Array.from({ length: 7 }, () => {
    for (;;) {
      const a = rand(0, Math.PI), dx = Math.cos(a), dz = Math.sin(a), ox = rand(0, W), oz = rand(0, D)
      if (Math.abs((SX - ox) * dz - (SZ - oz) * dx) > 12) return { ox, oz, dx, dz, y: rand(28, 44), speed: rand(12, 22) * (Math.random() < 0.5 ? 1 : -1) }
    }
  })
  const CARS = 9, SPAN = 2 * (Math.max(W, D) + margin)
  const carPos = new Float32Array(lanes.length * CARS * 3)
  const carCol = new Float32Array(lanes.length * CARS * 3)
  lanes.forEach((l, i) => { for (let k = 0; k < CARS; k++) carCol.set(l.speed > 0 ? [1.1, 1.05, 0.9] : [1.4, 0.25, 0.2], (i * CARS + k) * 3) })
  const carGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(carPos, 3)).setAttribute('color', new THREE.BufferAttribute(carCol, 3))
  const traffic = new THREE.Points(carGeo, new THREE.PointsMaterial({ size: 0.8, map: puff, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }))
  traffic.frustumCulled = false
  group.add(traffic)

  // Lightning: a flash on the sky light, thunder a moment later.
  const SKY = 5.6 // enough glow off the smog to make out the street, not daylight
  const skyLight = new THREE.HemisphereLight(0x8090ac, 0x342e2c, SKY)
  let bolt = 8 + Math.random() * 20 // next strike, s
  group.add(rain, skyLight, steam)

  const floors = new Map<Area, THREE.Material>()
  const lookAt = new THREE.Vector3()
  return {
    sky: 0x2a2d38,
    clear: 0.4, // the smog thins near you: clear for the first few metres, thickening out to the edge of your vision
    backdrop: city,
    moon: { color: 0x8a94b0, intensity: 1, dir: [-0.5, 1, 0.35] },
    floor: a => floors.get(a) ?? floors.set(a, ROOMS[a.name]?.floor ?? (a.kind === 'bridge' ? grating : asphalt)).get(a)!,
    ground: new THREE.MeshStandardMaterial({ color: 0x1e2024, roughness: 0.9 }), // rooftops, the abyss floor
    water,
    side: top => (top.cave ? roof : top.area?.kind === 'bridge' || top.area?.name === 'Spire' ? null : top.area ? ledge : facades[Math.floor(top.y / 3) % facades.length]), // the spire draws its own shaft
    roof,
    metal: new THREE.MeshStandardMaterial({ color: 0x2a2e36, roughness: 0.4, metalness: 0.6, envMap: city }),
    hatch: new THREE.MeshStandardMaterial({ map: slats('#3a3e48', '#05060a'), roughness: 0.5, metalness: 0.4 }),
    light: 8,
    update(t, cam) {
      sludge.offset.x = t * 0.02
      eye.lookAt(lookAt.copy(cam))
      eye.children[1].rotation.z = t * 0.2
      for (const s of signs) if (s.flicker) s.mesh.visible = Math.sin(t * s.flicker) > -0.92 // the odd dying sign
      for (const tube of tubeLights) tube.intensity = Math.sin(t * 37 + tube.position.x) > 0.97 ? 0.5 : 3
      for (let i = 0; i < N; i++) {
        const [sx, sz, sy] = seeds[i]
        const x = cam.x - R + wrap(sx - cam.x, 2 * R)
        const z = cam.z - R + wrap(sz - cam.z, 2 * R)
        const y = at(Math.floor(x), Math.floor(z))?.kind === 'cave' ? -99 : cam.y + 6 - wrap(sy + t * 14, H) // none under a roof
        const o = i * 6 // written in place: an array per drop per frame is garbage that stalls a frame when it's collected
        ;(drops[o] = x), (drops[o + 1] = y), (drops[o + 2] = z), (drops[o + 3] = x + 0.03), (drops[o + 4] = y + 0.4), (drops[o + 5] = z)
      }
      rainGeo.attributes.position.needsUpdate = true
      train.position.x = line.x - 60 + ((t * 35) % 1050) // ~3 s across, then off in the towers for half a minute
      aviation.visible = t % 2 < 0.5
      lanes.forEach((l, i) => {
        for (let k = 0; k < CARS; k++) {
          const d = wrap(t * l.speed + (k * SPAN) / CARS + i * 17, SPAN) - SPAN / 2
          carPos.set([l.ox + l.dx * d, l.y + Math.sin(k * 3.1) * 0.6, l.oz + l.dz * d], (i * CARS + k) * 3)
        }
      })
      carGeo.attributes.position.needsUpdate = true
      for (const { d, phase, speed } of drones) {
        const a = t * speed + phase
        let x = W / 2 + Math.sin(a * 2.1) * W * 0.4, z = D / 2 + Math.cos(a * 1.3) * D * 0.4
        const r = Math.hypot(x - SX, z - SZ) || 1
        if (r < 8) (x = SX + ((x - SX) / r) * 8), (z = SZ + ((z - SZ) / r) * 8) // round the spire and its stair
        d.position.set(x, 14 + Math.sin(a * 3) * 2, z)
        d.rotation.set(Math.sin(a * 5) * 0.25, a, Math.cos(a * 4) * 0.25)
      }
      vents.forEach((v, i) => {
        for (let k = 0; k < PUFFS; k++) {
          const age = (t * 0.5 + k / PUFFS) % 1
          steamPos.set([v.x + Math.sin(k * 7 + t) * 0.3 * age, age * 3, v.z + Math.cos(k * 5 + t) * 0.3 * age], (i * PUFFS + k) * 3)
        }
      })
      steamGeo.attributes.position.needsUpdate = true
      if (t > bolt + 0.5) {
        bolt = t + 15 + Math.random() * 30
        setTimeout(thunder, 400 + Math.random() * 2000)
      }
      const since = t - bolt
      skyLight.intensity = since > 0 && since < 0.5 ? SKY + 12 * Math.max(0, Math.sin(since * 40)) * (1 - since * 2) : SKY // two or three flickers
    },
  }
}
