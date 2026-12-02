import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { mainRects, type Area } from '../../../shared/maps'
import { nature } from '../sound'
import { meadow } from './grass'
import { ENGINE, helicopter, heliSolid } from './heli'
import { CAVE_H, box, canvasTexture, cyl, floorMat, glow, instances, paint, rand, skybox, slats, solids, tiled, type Kit, type Theme } from './kit'
import { dabCrown, dabMaterial, paintLights } from './painted'

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
const FOG = '#87a7ac' // morning haze in the valley: far trees fade into it, as the treeline on the sky does
const SUN = new THREE.Vector3(0.55, 0.62, 0.45).normalize() // where the sun hangs in the backdrop, and where the sunlight comes from
const SUNLIGHT = new THREE.Color(0xfff0d8).multiplyScalar(3)
const LOW_AIR = new THREE.Color(0.6, 0.74, 0.62) // the haze low down, against the forest: deeper and greener (painted.ts)
type List = Parameters<typeof instances>[2]
const PALM_LEAN = 0.9 // m a palm's crown leans out over its foot, before its own bend

// Jungle Outpost: a river valley in the morning sun, ringed by mountains. No walls, only jungle: hedges of leaves, palms
// and big trees along every trail, meadows of long grass and wildflowers, reeds and boulders along the river, rock
// cliffs up to the ridge and the mesa, caves through the mountain, a waterfall, rope bridges, a treehouse, crystals in
// the caves where the neon would be.
export function jungle({ m, W, D, M: margin, at, cell, h, ground: land, walls, edges, group, colliders, spots, rng }: Kit): Theme {
  // The sky, painted once on the GPU into a cube map (kit.ts skybox; JUNGLE_SKY below). In front of it, the ridges and
  // the treeline, painted on a canvas (equirect: u = atan2(z, x) / 2π + 0.5 across, v = asin(y) / π + 0.5 up; y = 1024
  // is the horizon), clear above them.
  const ridges = canvasTexture(4096, 2048, g => {
    // Ridges, far to near, bluer and paler with distance: mountains, forested hills, then the treeline in the haze color
    // (so far walls melt into it). Whole-number frequencies across the width, so the seam at the back joins up.
    for (const [base, amp, color, ks] of [[250, 140, '#7d9cb4', [2, 5, 13]], [120, 70, '#6a8c86', [3, 8, 19]], [40, 20, '#7f9f9e', [11, 29, 71]]] as const) {
      const ph = ks.map(() => rand(0, 6))
      g.fillStyle = color
      g.beginPath()
      g.moveTo(0, 1100)
      for (let x = 0; x <= 4096; x += 8) g.lineTo(x, 1024 - base - amp * ks.reduce((h, k, i) => h + Math.sin((2 * Math.PI * k * x) / 4096 + ph[i]) / (i + 1.5), 0))
      g.lineTo(4096, 1100)
      g.fill()
    }
    g.fillStyle = FOG
    for (let x = 0; x < 4096; x += rand(5, 14)) {
      const r = rand(8, 24)
      g.beginPath()
      g.arc(x, 1004 - r * 0.6, r, 0, Math.PI * 2)
      g.fill() // rounded treetops
    }
    g.fillRect(0, 1000, 4096, 30)
    g.fillRect(0, 1024, 4096, 1024)
  })
  ridges.premultiplyAlpha = true // no dark fringe where they meet the sky
  const backdrop = skybox(1024, JUNGLE_SKY, { sun: { value: SUN }, ridges: { value: ridges }, airLow: { value: LOW_AIR } })
  ridges.dispose()

  // Rock: weathered stone out of layered noise (each layer wraps at the edges, so it tiles), faint bedding warped through
  // it, cracks, pale lichen and moss in patches. The same bumps make a normal map, so a cliff catches the light like
  // stone instead of reading as a painted wall. Tiles every 4 m along and up a cliff.
  const N = 256
  const smooth = (t: number) => t * t * (3 - 2 * t)
  const layer = (p: number) => {
    const g = Array.from({ length: p * p }, Math.random), at = (i: number, j: number) => g[(((j % p) + p) % p) * p + (((i % p) + p) % p)]
    return (x: number, y: number) => {
      const u = (x / N) * p, v = (y / N) * p, i = Math.floor(u), j = Math.floor(v), su = smooth(u - i), sv = smooth(v - j)
      return (at(i, j) * (1 - su) + at(i + 1, j) * su) * (1 - sv) + (at(i, j + 1) * (1 - su) + at(i + 1, j + 1) * su) * sv
    }
  }
  const fbm = (...ps: number[]) => {
    const ls = ps.map(layer)
    return (x: number, y: number) => ls.reduce((v, l, i) => v + l(x, y) / 2 ** i, 0) / ls.reduce((t, _, i) => t + 1 / 2 ** i, 0)
  }
  const grain = fbm(4, 8, 16, 32, 64), warp = fbm(4, 8), mossy = fbm(4, 8, 16), cracks = [layer(5), layer(9)], specks = layer(64)
  const ridge = (x: number, y: number) => Math.max(...cracks.map((l, i) => 1 - Math.abs(2 * l(x + 40 * warp(y, x + i * 50), y + 40 * warp(x + i * 90, y)) - 1)))
  const H = new Float32Array(N * N), rgb = new Uint8ClampedArray(N * N * 4)
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const i = y * N + x, n = grain(x, y), band = Math.sin(((y / N) * 6 + warp(x, y) * 3) * Math.PI * 2)
      const crack = THREE.MathUtils.smoothstep(ridge(x, y), 0.95, 0.99)
      H[i] = n + 0.04 * band - 0.3 * crack
      let k = (0.72 + 2.2 * (n - 0.5) + 0.06 * band) * (1 - 0.6 * crack), c = [56 * k, 57 * k, 50 * k]
      const lichen = THREE.MathUtils.smoothstep(specks(x, y) * grain(y, x), 0.42, 0.5) * (1 - crack)
      c = c.map((v, j) => v + ([88, 92, 78][j] - v) * lichen * 0.4)
      const m = THREE.MathUtils.smoothstep(mossy(x, y) + 0.1 * (1 - y / N) + 0.1 * crack, 0.6, 0.72) * 0.85
      c = c.map((v, j) => v + ([36, 52, 22][j] * (0.6 + n * 0.8) - v) * m)
      rgb.set([...c, 255], i * 4)
    }
  const rockTex = canvasTexture(N, N, g => g.putImageData(new ImageData(rgb, N, N), 0, 0))
  const rockBump = canvasTexture(N, N, g => {
    const d = new Uint8ClampedArray(N * N * 4), h = (x: number, y: number) => H[(((y + N) % N) * N + ((x + N) % N))]
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const nx = (h(x - 1, y) - h(x + 1, y)) * 6, ny = (h(x, y + 1) - h(x, y - 1)) * 6, l = Math.hypot(nx, ny, 1) // canvas y runs down the texture
        d.set([(nx / l) * 127.5 + 127.5, (ny / l) * 127.5 + 127.5, 127.5 / l + 127.5, 255], (y * N + x) * 4)
      }
    g.putImageData(new ImageData(d, N, N), 0, 0)
  }, false)
  for (const t of [rockTex, rockBump]) t.repeat.set(0.25, 0.25) // v counts up in metres
  const rock = new THREE.MeshStandardMaterial({ map: rockTex, normalMap: rockBump, roughness: 1 })
  // In the caves the same stone, lighter (the texture is dark for cliffs in full sun; here only the sky light and a lamp
  // reach it) and earthier, and a little light bounced in from the mouths.
  const caveRock = new THREE.MeshStandardMaterial({ map: rockTex, normalMap: rockBump, color: new THREE.Color(3.4, 3, 2.4), emissive: 0x0b0c08, roughness: 0.9 })
  // Loose rocks and boulders: the same stone, laid on in the world's own metres from all three sides (a rock has no
  // seams to unwrap it along, and this way it matches the cliff it fell from), moss on whatever faces the sky, and
  // dark in its hollows and where it sits in the ground (the rock's vertex colours). One program for both kinds.
  const stone = (moss: number, params: THREE.MeshStandardMaterialParameters) => {
    const mat = new THREE.MeshStandardMaterial({ map: rockTex, vertexColors: true, roughness: 0.95, ...params })
    mat.onBeforeCompile = s => {
      s.uniforms.moss = { value: moss }
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vStoneP;\nvarying vec3 vStoneN;')
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
          vec4 stoneP = vec4(transformed, 1.0);
          vec3 stoneN = objectNormal;
          #ifdef USE_INSTANCING
            stoneP = instanceMatrix * stoneP;
            stoneN = mat3(instanceMatrix) * stoneN;
          #endif
          vStoneP = (modelMatrix * stoneP).xyz;
          vStoneN = mat3(modelMatrix) * stoneN;`,
        )
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float moss;\nvarying vec3 vStoneP;\nvarying vec3 vStoneN;')
        .replace(
          '#include <map_fragment>',
          `vec3 sn = vStoneN;
          float sl = length(sn);
          sn = sl > 1e-4 ? sn / sl : vec3(0.0, 1.0, 0.0);
          vec3 sw = sn * sn;
          sw *= sw;
          sw /= sw.x + sw.y + sw.z + 1e-4;
          vec3 sp = vStoneP * 0.45;
          vec3 st = texture2D(map, sp.zy).rgb * sw.x + texture2D(map, sp.xz).rgb * sw.y + texture2D(map, sp.xy).rgb * sw.z;
          float lump = sin(vStoneP.x * 5.3 + sin(vStoneP.z * 4.1) * 2.0) * sin(vStoneP.z * 3.7 + vStoneP.y * 2.3);
          float sm = smoothstep(0.6, 0.95, sn.y + 0.3 * lump) * moss;
          diffuseColor.rgb = mix(diffuseColor.rgb * st, vec3(0.05, 0.075, 0.025) * clamp(0.4 + 25.0 * st.g, 0.5, 1.4), sm);`,
        )
    }
    return mat
  }
  // The ground between the trees: grass, short and thick, with clover and bare earth showing through.
  const soil = canvasTexture(256, 256, g => {
    g.fillStyle = '#3a5222'
    g.fillRect(0, 0, 256, 256)
    for (let i = 0; i < 40; i++) {
      const [x, y, r] = [rand(0, 256), rand(0, 256), rand(10, 40)]
      const patch = g.createRadialGradient(x, y, 0, x, y, r)
      patch.addColorStop(0, Math.random() < 0.3 ? '#5a4a2a60' : '#4f6e2a60')
      patch.addColorStop(1, '#0000')
      g.fillStyle = patch
      g.fillRect(x - r, y - r, r * 2, r * 2)
    }
    for (let i = 0; i < 6000; i++) (g.fillStyle = `hsl(${rand(70, 115)} ${rand(35, 60)}% ${rand(14, 34)}%)`), g.fillRect(rand(0, 256), rand(0, 256), 1, rand(2, 5))
  })
  soil.repeat.set(0.25, 0.25)
  const plankTex = canvasTexture(128, 128, g => paint.planks('#6a4e30', 6)(g))
  plankTex.repeat.set(0.5, 0.5)
  const planks = new THREE.MeshStandardMaterial({ map: plankTex, roughness: 0.9 })

  // Water: green-brown and clear, mirroring the sky at a glance (the sky is its reflection: no extra pass), ripples
  // running downstream in its normals, flecks of foam on top. The waterfall pours down its face.
  const ripples = canvasTexture(256, 256, g => {
    // a normal map, tileable: the slope of a sum of waves with whole numbers of crests across the tile
    const img = g.createImageData(256, 256), waves = Array.from({ length: 7 }, () => [Math.round(rand(-5, 5)), Math.round(rand(2, 9)), rand(0, 6), rand(0.4, 1)])
    for (let y = 0; y < 256; y++)
      for (let x = 0; x < 256; x++) {
        let dx = 0, dy = 0
        for (const [kx, ky, ph, a] of waves) {
          const c = Math.cos((2 * Math.PI * (kx * x + ky * y)) / 256 + ph) * a
          ;(dx += c * kx), (dy += c * ky)
        }
        const l = Math.hypot(dx * 0.03, dy * 0.03, 1), o = (y * 256 + x) * 4
        img.data.set([128 + (-dx * 0.03 / l) * 127, 128 + (-dy * 0.03 / l) * 127, 128 + (1 / l) * 127, 255], o)
      }
    g.putImageData(img, 0, 0)
  }, false)
  ripples.repeat.set(0.3, 0.2)
  const waves = canvasTexture(64, 256, g => {
    for (let i = 0; i < 30; i++) (g.fillStyle = `rgba(235,245,240,${rand(0.2, 0.7)})`), g.fillRect(rand(0, 64), rand(0, 256), rand(4, 16), rand(1, 3))
  })
  waves.repeat.set(0.25, 0.125)
  const water = new THREE.MeshStandardMaterial({ color: 0x1f4a3e, roughness: 0.06, metalness: 0, normalMap: ripples, normalScale: new THREE.Vector2(0.7, 0.7), envMap: backdrop, envMapIntensity: 1.1, emissive: 0xffffff, emissiveMap: waves, emissiveIntensity: 0.18 })
  const streaks = canvasTexture(64, 256, g => {
    g.fillStyle = '#a8cad6'
    g.fillRect(0, 0, 64, 256)
    for (let i = 0; i < 110; i++) (g.fillStyle = `rgba(250,253,255,${rand(0.4, 1)})`), g.fillRect(rand(0, 64), rand(0, 256), rand(1, 4), rand(20, 90))
  })
  streaks.repeat.set(0.5, 0.25)
  const fall = new THREE.MeshStandardMaterial({ map: streaks, emissive: 0x405560, emissiveMap: streaks, roughness: 0.25, transparent: true, opacity: 0.92 })

  // Foliage sways in the wind, a little: the tops of crowns and fronds, each plant on its own beat (only the time
  // changes per frame). A few cm, so their shadows, drawn once, still sit under them.
  const wind = { value: 0 }
  const sway = <T extends THREE.Material>(mat: T, key: string, k: number) => {
    mat.onBeforeCompile = shader => {
      shader.uniforms.wind = wind
      shader.vertexShader = 'uniform float wind;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec2 root = instanceMatrix[3].xz;
        float lift = max( position.y, 0.0 );
        transformed.xz += vec2( sin( wind * 1.3 + root.x * 0.4 + root.y * 0.3 ), cos( wind * 1.1 + root.x * 0.3 - root.y * 0.5 ) ) * ${k.toFixed(3)} * lift;`,
      )
    }
    mat.customProgramCacheKey = () => key
    return mat
  }
  const leaves = new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.9 })
  const frondMat = sway(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide }), 'frond', 0.05)
  // Crowns and bushes of leaf dabs (painted.ts), lit as soft round masses; each crown's own green tints them.
  const dabs = dabMaterial(wind, SUN, SUNLIGHT)
  const foliage = dabs.material
  const lump = new THREE.IcosahedronGeometry(1.15, 0) // a crown or a bush lost in the haze: only its outline shows
  lump.setAttribute('color', new THREE.Float32BufferAttribute(new Array(lump.attributes.position.count * 3).fill(0.8), 3))
  // A crown is lopsided: a big mass of leaves and smaller ones round it, a little higher on one side.
  const crownLumps = [[0, 0.15, 0, 0.85], [0.7, -0.1, 0.25, 0.6], [-0.55, -0.05, -0.45, 0.62], [-0.2, -0.2, 0.65, 0.5], [0.3, 0.45, -0.35, 0.5]]
  const bushLumps = [[0, 0, 0, 0.72], [0.5, -0.12, 0.3, 0.5], [-0.45, -0.15, 0.1, 0.45]]
  const crownLeaves = dabCrown(crownLumps, 64), bushLeaves = dabCrown(bushLumps, 26)
  // A bough, reaching up and out from the trunk to a lower crown (1 m out, 1 m up; scaled to fit).
  const limb = new THREE.CylinderGeometry(0.05, 0.1, Math.SQRT2, 6).translate(0, Math.SQRT2 / 2, 0).rotateZ(-Math.PI / 4)
  // A frond: a stalk arching out and drooping, leaflets hanging off both sides, shorter toward the tip (a palm's,
  // and small, a fern's). Light at the tips, dark at the stalk.
  const frondGeo = (n: number, len: number, rise: number, drop: number) => {
    const pos: number[] = [], col: number[] = []
    const at = (t: number) => [0, rise * t - drop * t * t, len * t]
    for (let f = 0; f < n; f++) {
      const turn = (f / n) * Math.PI * 2 + rand(-0.2, 0.2), cs = Math.cos(turn), sn = Math.sin(turn), up = rand(-0.15, 0.15)
      const put = (x: number, y: number, z: number, c: number) => (pos.push(x * cs + z * sn, y + up * z, -x * sn + z * cs), col.push(c, c, c))
      for (let i = 0; i < 10; i++) {
        const [, y0, z0] = at(i / 10), [, y1, z1] = at((i + 1) / 10), wide = len * 0.2 * (1 - (i / 10) * 0.75)
        for (const side of [-1, 1]) {
          put(0, y0, z0, 0.5), put(0, y1, z1, 0.6), put(side * wide, y0 - wide * 0.45, z0 + wide * 0.6, 1)
        }
      }
    }
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)).setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
    g.computeVertexNormals()
    return g
  }
  // Undergrowth: big leaves on two crossed cards, cut out of a painted texture (what makes it read as jungle, not blobs).
  const leafTex = canvasTexture(256, 256, g => {
    for (let i = 0; i < 16; i++) {
      const a = rand(-1.25, 1.25), len = rand(90, 125), wide = rand(18, 30)
      g.save()
      g.translate(128 + rand(-20, 20), 256)
      g.rotate(a)
      g.fillStyle = `hsl(${rand(85, 125)} ${rand(45, 65)}% ${rand(26, 44)}%)`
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
  // Bark: ridges running up the trunk, lichen in pale flecks.
  const barkTex = canvasTexture(64, 256, g => {
    g.fillStyle = '#4a3a2a'
    g.fillRect(0, 0, 64, 256)
    for (let i = 0; i < 70; i++) (g.fillStyle = Math.random() < 0.5 ? '#2a1e14a0' : '#6a584270'), g.fillRect(rand(0, 64), rand(0, 256), rand(1, 4), rand(30, 140))
    for (let i = 0; i < 60; i++) (g.fillStyle = `hsla(${rand(70, 110)}, 25%, ${rand(45, 65)}%, 0.5)`), g.fillRect(rand(0, 64), rand(0, 256), rand(2, 6), rand(2, 6))
  })
  barkTex.repeat.set(2, 3)
  const card = mergeGeometries([0, Math.PI / 2].map(r => new THREE.PlaneGeometry(1.8, 1.8).translate(0, 0.9, 0).rotateY(r)))
  const plants: List = []
  const plant = (x: number, y: number, z: number, k = 1) => plants.push({ p: V(x, y, z), s: V(1, rand(0.8, 1.5), 1).multiplyScalar(rand(0.7, 1.2) * k), r: rand(0, 6), c: new THREE.Color().setHSL(rand(0.2, 0.33), 0.45, rand(0.5, 0.75)) })
  const bark = new THREE.MeshStandardMaterial({ map: barkTex, roughness: 1 })
  const green = (l = 0.17) => new THREE.Color().setHSL(rand(0.22, 0.33), rand(0.45, 0.65), l * rand(0.75, 1.25))
  const bushes: List = [], trunks: List = [], limbs: List = [], crowns: List = [], palms: List = [], fronds: List = [], ferns: List = [], vines: List = []
  const look = mainRects(m).find(a => a.name === 'Lookout')!
  const far = (x: number, z: number) => Math.hypot(x - look.x - look.w / 2, z - look.z - look.d / 2)
  const pad = mainRects(m).find(a => a.name === 'Helipad')!
  const mast = { x: pad.x + 5.7, z: pad.z + 5.7 } // where the helicopter's stands (below): you can run all the way round it
  const clear = (x: number, z: number) => far(x, z) > 9 && Math.hypot(x - mast.x, z - mast.z) > 8.5 // the lookout tree stands alone, and nothing's in reach of the rotor
  const tree = (x: number, z: number, y: number, big = 1) => {
    if (!clear(x, z)) return
    const t = Math.min(rand(6, 11) * big, far(x, z) < 26 ? look.y - 6 - y : 99) // round it, the canopy stays below the deck: the view is over the treetops
    trunks.push({ p: V(x, y, z), s: V(big, t, big), r: rand(0, 6) })
    const k = rand(1.5, 2.4) * big
    crowns.push({ p: V(x, y + t, z), s: V(1, rand(0.55, 0.75), 1).multiplyScalar(k), r: rand(0, 6), c: green(0.26) })
    // a lower bough or two, off to the sides
    for (let i = big > 1.2 ? 2 : Math.random() < 0.5 ? 1 : 0; i > 0; i--) {
      const a = rand(0, 6), d = k * 0.6, high = y + t * rand(0.65, 0.8)
      crowns.push({ p: V(x + Math.cos(a) * d, high, z + Math.sin(a) * d), s: V(1, 0.6, 1).multiplyScalar(k * rand(0.5, 0.7)), r: rand(0, 6), c: green(0.28) })
      limbs.push({ p: V(x, high - d, z), s: V(d, d, d), r: -a })
    }
  }
  const palm = (x: number, z: number, y: number) => {
    if (!clear(x, z)) return
    const t = rand(4, 7.5), turn = rand(0, Math.PI * 2), bend = rand(0.75, 1.25)
    palms.push({ p: V(x, y, z), s: V(bend, t, 1), r: turn })
    fronds.push({ p: V(x + Math.cos(turn) * bend * PALM_LEAN, y + t, z - Math.sin(turn) * bend * PALM_LEAN), s: V(1, 1, 1).multiplyScalar(rand(0.85, 1.2)), r: rand(0, 6), c: green(0.3) })
  }
  const cliffRocks: List = [], caveRocks: List = [], pebbles: List = [], cavePebbles: List = []
  // A few stones broken off around a rock, on the floor at (x, y, z), up to `r` m out
  const scree = (to: List, x: number, y: number, z: number, r: number, n: number) => {
    for (let i = 0; i < n; i++) {
      const a = rand(0, 6.3), d = rand(0.2, 1) * r
      to.push({ p: V(x + Math.cos(a) * d, y - 0.01, z + Math.sin(a) * d), s: V(rand(0.8, 1.3), rand(0.5, 0.8), rand(0.8, 1.3)).multiplyScalar(rand(0.05, 0.15)), r: rand(0, 6) })
    }
  }
  const SIDES8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]
  // Along every edge of the floor that isn't floor: a hedge of leaves where the ground is level with it (the walls of
  // the trails), bushes and vines along the tops of cliffs, and trees and palms leaning in.
  for (const w of walls) {
    const x = w.x + 0.5 + w.away[0] * 0.25, z = w.z + 0.5 + w.away[1] * 0.25
    if (cell(w.x, w.z)?.kind === 'water') continue
    const level = w.y < w.hi + 1 && w.y > w.lo - 1
    if (level) {
      // a dark mass of leaves behind (it's what stops the eye), big leaves in front of it
      bushes.push({ p: V(x + w.away[0] * 0.2, w.y + 0.6, z + w.away[1] * 0.2), s: V(1, 1.1, 1).multiplyScalar(rand(0.7, 0.9)), r: rand(0, 6), c: green(0.2) })
      bushes.push({ p: V(x + w.away[0] * 0.4, w.y + rand(1.6, 2.2), z + w.away[1] * 0.4), s: V(1, 0.9, 1).multiplyScalar(rand(0.7, 1.05)), r: rand(0, 6), c: green(0.19) })
      plant(x - w.away[0] * 0.15, w.y, z - w.away[1] * 0.15)
      if (Math.random() < 0.5) plant(x + w.away[0] * 0.3, w.y + 0.6, z + w.away[1] * 0.3, 1.4)
      const r = Math.random()
      if (r < 0.08) tree(x + w.away[0] * 0.4, z + w.away[1] * 0.4, w.y, rand(1, 1.6))
      else if (r < 0.16) palm(x + w.away[0] * 0.3, z + w.away[1] * 0.3, w.y)
    } else if (w.y > w.hi) {
      // the top of a cliff over the floor: bushes on the rim, vines down the face, rocks jutting out of it and fallen at
      // its foot (set into the face, so they stick out no further than you can come up to it: you don't walk into them)
      const fx = w.x + 0.5 - w.away[0] * 0.5, fz = w.z + 0.5 - w.away[1] * 0.5
      if (!SIDES8.some(([dx, dz]) => at(w.x + dx, w.z + dz)?.kind === 'cave')) {
        const k = rand(0.45, 0.7), d = k * 0.85 // the caves have their own (below)
        const fy = h(fx - w.away[0] * 0.4, fz - w.away[1] * 0.4) ?? w.lo
        if (Math.random() < 0.55) cliffRocks.push({ p: V(fx + w.away[0] * d, fy - 0.05, fz + w.away[1] * d), s: V(rand(0.9, 1.3), rand(0.6, 0.9), rand(0.9, 1.3)).multiplyScalar(k), r: rand(0, 6) })
        if (Math.random() < 0.7) scree(pebbles, fx - w.away[0] * 0.3, fy, fz - w.away[1] * 0.3, 0.4, 3)
        if (w.y - w.lo > 1.6 && Math.random() < 0.5) cliffRocks.push({ p: V(fx + w.away[0] * 0.5, rand(w.lo + 1, w.y - 0.4), fz + w.away[1] * 0.5), s: V(rand(0.8, 1.3), rand(0.4, 0.7), rand(0.8, 1.3)).multiplyScalar(rand(0.5, 0.8)), r: rand(0, 6) })
      }
      if (Math.random() < 0.6) bushes.push({ p: V(x + w.away[0] * 0.3, w.y + 0.4, z + w.away[1] * 0.3), s: V(1, 0.7, 1).multiplyScalar(rand(0.8, 1.5)), r: rand(0, 6), c: green(0.24) })
      if (Math.random() < 0.45) vines.push({ p: V(w.x + 0.5 - w.away[0] * 0.45, w.y, w.z + 0.5 - w.away[1] * 0.45), s: V(1, Math.min(w.y - w.lo, rand(1.2, 3.5)), 1), c: green(0.3) })
      if (Math.random() < 0.06) tree(x + w.away[0], z + w.away[1], w.y)
    } else if (Math.random() < 0.3) {
      // the ground far below a bridge or the treehouse: undergrowth, and trees growing up past it
      bushes.push({ p: V(x, w.y + 0.6, z), s: V(1, 1.5, 1).multiplyScalar(rand(0.8, 1.3)), r: rand(0, 6), c: green(0.22) })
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

  // The river's banks: boulders half in the water, and reeds (planted with the meadow, below).
  const boulders: List = []
  const bank = new Set<number>()
  const wet = (x: number, z: number) => cell(x, z)?.kind === 'water'
  for (let z = -8; z < D + 8; z++)
    for (let x = -8; x < W + 8; x++) {
      if (wet(x, z) || (x >= 0 && z >= 0 && x < W && z < D && at(x, z))) continue
      const side = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([dx, dz]) => wet(x + dx, z + dz))
      if (!side) continue
      bank.add(x + z * 1000)
      const y = cell(x + side[0], z + side[1])!.y
      if (Math.random() < 0.45) boulders.push({ p: V(x + 0.5 + side[0] * rand(0.3, 0.7), y + rand(-0.15, 0.1), z + 0.5 + side[1] * rand(0.3, 0.7)), s: V(rand(0.7, 1.6), rand(0.5, 0.9), rand(0.7, 1.4)).multiplyScalar(0.5), r: rand(0, 6) })
    }

  // Along the foot of the walls: ferns and mushrooms (in caves, crystals that glow in the color of the area). On a drop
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
      // Heaped with rock: boulders along the foot, ledges up the face, and overhangs where it meets the roof, so it isn't
      // a square tunnel. Set into the wall: at body height they stick out no further than you can come up to it.
      for (const [lo, hi, chance, k, deep] of [[0, 0.1, 0.8, 0.5, 0.85], [1, 2.2, 0.4, 0.45, 0.9], [CAVE_H - 0.35, CAVE_H - 0.1, 0.85, 0.75, 0.6]]) {
        if (Math.random() > chance) continue
        const size = k * rand(0.8, 1.2), p = pt(rand(0.1, 0.9), -size * deep)
        caveRocks.push({ p: V(p.x, p.y + rand(lo, hi), p.z), s: V(rand(0.8, 1.3), rand(0.6, 1), rand(0.8, 1.3)).multiplyScalar(size), r: rand(0, 6) })
      }
      if (Math.random() < 0.6) {
        const p = pt(rand(0.1, 0.9), 0.2)
        scree(cavePebbles, p.x, p.y, p.z, 0.3, 3)
      }
      if (Math.random() < 0.35) {
        const p = pt(Math.random(), 0.15)
        for (let i = 0; i < 4; i++) crystals.push({ p: V(p.x + rand(-0.2, 0.2), p.y, p.z + rand(-0.2, 0.2)), s: V(1, rand(1, 3.5), 1).multiplyScalar(rand(0.5, 1.2)), r: rand(0, 6), c: glow(e.area.color, rand(0.7, 1.3)) })
      }
      continue
    }
    if (Math.random() < 0.25) {
      const p = pt(Math.random(), 0.1)
      ferns.push({ p: V(p.x, p.y + 0.02, p.z), s: V(1, rand(0.7, 1.3), 1).multiplyScalar(rand(0.8, 1.4)), r: rand(0, 6), c: green(0.3) })
    }
    if (Math.random() < 0.3)
      for (let i = 0; i < 3; i++) {
        const p = pt(Math.random(), rand(0.03, 0.12))
        shrooms.push({ p: V(p.x, p.y, p.z), s: V(1, 0.6, 1).multiplyScalar(rand(0.6, 1.4)) })
      }
  }
  // Caves: stalactites hanging from the roof; near a mouth, where the forest gets in, roots and creepers hanging through
  // it (kept over your head).
  const drips: List = []
  const root = () => new THREE.Color().setHSL(rand(0.07, 0.11), rand(0.25, 0.4), rand(0.12, 0.2))
  for (let z = 0; z < D; z++)
    for (let x = 0; x < W; x++) {
      if (at(x, z)?.kind !== 'cave') continue
      const roof = h(x + 0.5, z + 0.5)! + CAVE_H
      if (Math.random() < 0.3) drips.push({ p: V(x + rand(0, 1), roof, z + rand(0, 1)), s: V(1, rand(0.4, 1.6), 1).multiplyScalar(rand(0.6, 1.3)) })
      const mouth = [1, 2].some(r => SIDES8.some(([dx, dz]) => { const b = at(x + dx * r, z + dz * r); return b && b.kind !== 'cave' }))
      // the mouth itself: rocks hanging over it, so it isn't a square doorway, and set into the face above it
      for (const [dx, dz] of SIDES8.slice(0, 4)) {
        const b = at(x + dx, z + dz)
        if (!b || b.kind === 'cave') continue
        for (const [lo, hi] of [[-0.05, 0.15], [-0.05, 0.15], [0.5, 2.2]]) caveRocks.push({ p: V(x + 0.5 + dx * 0.5 + (dz ? rand(-0.5, 0.5) : 0), roof + rand(lo, hi), z + 0.5 + dz * 0.5 + (dx ? rand(-0.5, 0.5) : 0)), s: V(rand(0.8, 1.3), rand(0.6, 0.9), rand(0.8, 1.3)).multiplyScalar(rand(0.55, 0.8)), r: rand(0, 6) })
        // and outside, on each side of the opening where the cliff face goes on: boulders fallen from it, stones round them
        for (const s of [1, -1]) {
          const [px, pz] = [dz * s, dx * s]
          if (at(x + px, z + pz) || !at(x + dx + px, z + dz + pz)) continue
          const k = rand(0.45, 0.8), ox = x + 0.5 + dx * (0.5 + k * 0.6) + px * rand(0.6, 1), oz = z + 0.5 + dz * (0.5 + k * 0.6) + pz * rand(0.6, 1)
          const oy = h(ox, oz) ?? roof - CAVE_H
          cliffRocks.push({ p: V(ox, oy - 0.1 * k, oz), s: V(rand(0.9, 1.3), rand(0.6, 0.9), rand(0.9, 1.3)).multiplyScalar(k), r: rand(0, 6) })
          scree(pebbles, ox - px * 0.4, oy, oz - pz * 0.4, 0.6, 4)
        }
      }
      if (mouth) for (let i = 0; i < 3; i++) if (Math.random() < 0.6) vines.push({ p: V(x + rand(0, 1), roof, z + rand(0, 1)), s: V(rand(0.6, 1.4), rand(0.4, 1.3), 1), c: Math.random() < 0.6 ? root() : green(0.3) })
    }

  // Trunks flare at the foot; a palm's curves out over its foot as it rises, ringed where its old fronds fell.
  const trunk = new THREE.CylinderGeometry(0.2, 0.38, 1, 9, 4).translate(0, 0.5, 0)
  const palmTrunk = new THREE.CylinderGeometry(0.13, 0.19, 1, 8, 10).translate(0, 0.5, 0)
  for (const [g, flare] of [[trunk, 1.5], [palmTrunk, 1.25]] as const) {
    const p = g.attributes.position
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i), k = y < 0.01 ? flare : 1
      p.setXYZ(i, p.getX(i) * k + (g === palmTrunk ? PALM_LEAN * y * y : 0), y, p.getZ(i) * k)
    }
    g.computeVertexNormals()
  }
  const palmBark = new THREE.MeshStandardMaterial({
    roughness: 1,
    map: canvasTexture(64, 256, g => {
      g.fillStyle = '#7a6a52'
      g.fillRect(0, 0, 64, 256)
      for (let y = 0; y < 256; y += 16) (g.fillStyle = '#4a3e2e'), g.fillRect(0, y + rand(-1, 1), 64, rand(2, 4)), (g.fillStyle = '#9a8a6a50'), g.fillRect(0, y + 5, 64, 3)
    }),
  })
  palmBark.map!.repeat.set(1, 3)
  // A rock: a ball split along a few flat planes, as stone breaks, and weathered lumpy between them; smooth-shaded, so
  // the breaks read as worn edges, not facets. Its hollows and its foot are darker (vertex colours: the dirt and shade
  // that collect there). Flat underneath, to sit on the ground.
  const rockGeo = (detail: number) => {
    const g = mergeVertices(new THREE.IcosahedronGeometry(1, detail).deleteAttribute('normal').deleteAttribute('uv'))
    const p = g.attributes.position, v = new THREE.Vector3(), seed = rand(0, 100)
    const cuts = Array.from({ length: 5 }, () => [new THREE.Vector3(rand(-1, 1), rand(-0.3, 1), rand(-1, 1)).normalize(), rand(0.55, 0.85)] as const)
    const shade = new Float32Array(p.count * 3)
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i)
      const k = 1 + 0.16 * Math.sin(v.x * 2.3 + seed) * Math.sin(v.y * 2.9 + seed * 1.7) + 0.08 * Math.sin(v.z * 6.1 + v.x * 3.3 - seed) + 0.04 * Math.sin(v.y * 11 + v.z * 7 + seed)
      v.multiplyScalar(k)
      for (const [n, d] of cuts) {
        const o = v.dot(n) - d
        if (o > 0) v.addScaledVector(n, -o)
      }
      v.y = Math.max(v.y, -0.45)
      p.setXYZ(i, v.x, v.y, v.z)
      shade.fill(THREE.MathUtils.clamp(0.75 + (k - 1) * 2.2, 0.45, 1.1) * (0.4 + 0.6 * THREE.MathUtils.smoothstep(v.y, -0.45, 0.25)), i * 3, i * 3 + 3)
    }
    g.setAttribute('color', new THREE.BufferAttribute(shade, 3))
    g.computeVertexNormals()
    return g
  }
  const boulder = stone(1, { color: new THREE.Color(6, 5.8, 5.2) }), caveStone = stone(0.35, { color: caveRock.color, emissive: caveRock.emissive })
  // Mushrooms in the leaf litter, in the colours of real ones: tan, cream, a red cap here and there.
  const caps = [0xc8b088, 0xe8dcc0, 0xa8382a, 0x8a6a4a].map(c => new THREE.Color(c))
  for (const s of shrooms) s.c = caps[(Math.random() * caps.length) | 0]
  group.add(
    tiled(bushLeaves, foliage, bushes, 16, lump, leaves),
    tiled(card, undergrowth, plants),
    tiled(trunk, bark, trunks, 16, new THREE.CylinderGeometry(0.2, 0.38, 1, 5).translate(0, 0.5, 0)),
    tiled(limb, bark, limbs),
    tiled(crownLeaves, foliage, crowns, 16, lump, leaves),
    tiled(palmTrunk, palmBark, palms, 16, new THREE.CylinderGeometry(0.13, 0.19, 1, 5).translate(0, 0.5, 0)),
    tiled(frondGeo(9, 2.8, 1.1, 2), frondMat, fronds, 16, frondGeo(5, 2.6, 1.1, 2)),
    tiled(frondGeo(7, 0.75, 0.55, 0.75), frondMat, ferns),
    instances(new THREE.CylinderGeometry(0.03, 0.03, 1, 4).translate(0, -0.5, 0), leaves, vines),
    instances(new THREE.SphereGeometry(0.06, 8, 3, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.03, 0), new THREE.MeshStandardMaterial({ roughness: 0.7 }), shrooms),
    instances(new THREE.OctahedronGeometry(0.12, 0).scale(1, 2.5, 1).translate(0, 0.25, 0), new THREE.MeshBasicMaterial(), crystals),
    instances(new THREE.ConeGeometry(0.15, 0.8, 6).rotateX(Math.PI).translate(0, -0.4, 0), caveRock, drips),
    instances(new THREE.CylinderGeometry(0.06, 0.07, 1, 6).translate(0, 0.5, 0), bark, posts),
    tiled(rockGeo(3), boulder, [...boulders, ...cliffRocks]),
    tiled(rockGeo(2), caveStone, caveRocks), // mostly in the walls: fewer faces
    tiled(rockGeo(1), boulder, pebbles),
    tiled(rockGeo(1), caveStone, cavePebbles),
  )
  // Foliage past the haze can't be seen: it moves to layer 1, which only the sun's shadow camera (and the security
  // cameras) look at, so it isn't drawn for you but keeps its shadow.
  // Trees and bushes keep their outline there, as a cheap stand-in (the far tiles of tiled()): the sky isn't fogged, and
  // shows through anywhere they're missing.
  const hidden: { mesh: THREE.Object3D; far?: THREE.Object3D; x: number; z: number }[] = []
  for (const g of group.children)
    if (g.type === 'Group' && g.children.every(c => (c as THREE.InstancedMesh).isInstancedMesh))
      for (const c of g.children as THREE.InstancedMesh[]) if (c.layers.isEnabled(0)) hidden.push({ mesh: c, far: c.userData.far, x: c.boundingSphere!.center.x, z: c.boundingSphere!.center.z })
  if (rails.length) group.add(new THREE.Mesh(mergeGeometries(rails), new THREE.MeshStandardMaterial({ color: 0x8a6a40, roughness: 1 })))

  // The waterfall: mist where the gorge pours into the pool.
  const mist: THREE.Vector3[] = []
  for (let z = 0; z < D; z++)
    for (let x = 0; x < W; x++) {
      const c = cell(x, z)
      if (c?.kind === 'water' && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => cell(x + dx, z + dz)?.kind === 'water' && cell(x + dx, z + dz)!.y > c.y + 1))
        for (let i = 0; i < 16; i++) mist.push(V(x + rand(0, 1), c.y + rand(0, 1.8), z + rand(0, 1)))
    }
  const puff = canvasTexture(64, 64, g => {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32)
    r.addColorStop(0, '#ffffff')
    r.addColorStop(1, '#ffffff00')
    g.fillStyle = r
    g.fillRect(0, 0, 64, 64)
  })
  const spray = new THREE.Points(new THREE.BufferGeometry().setFromPoints(mist), new THREE.PointsMaterial({ size: 1.6, map: puff, color: 0xf0f6fa, transparent: true, opacity: 0.3, depthWrite: false }))
  group.add(spray)

  // How near the river and the falls you are, for their sound (sound.ts): a map of the distance to each, made once.
  const river = (() => {
    const R = 24, w = W + 2 * R, d = D + 2 * R
    const map = (source: (x: number, z: number) => boolean) => {
      const f = new Float32Array(w * d)
      for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) f[x + z * w] = source(x - R, z - R) ? 0 : 1e6
      for (const dir of [1, -1]) // chamfer: a pass down and one back up
        for (let k = 0; k < w * d; k++) {
          const i = dir > 0 ? k : w * d - 1 - k, x = i % w
          for (const [o, c] of [[-dir, 1], [-dir * w, 1], [-dir * (w + 1), 1.41], [-dir * (w - 1), 1.41]]) {
            const j = i + o, jx = j % w
            if (j >= 0 && j < w * d && Math.abs(jx - x) <= 1) f[i] = Math.min(f[i], f[j] + c)
          }
        }
      return (px: number, pz: number) => f[Math.min(w - 1, Math.max(0, Math.floor(px) + R)) + Math.min(d - 1, Math.max(0, Math.floor(pz) + R)) * w]
    }
    const wet = map((x, z) => cell(x, z)?.kind === 'water')
    const falls = map((x, z) => {
      const c = cell(x, z)
      return c?.kind === 'water' && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => cell(x + dx, z + dz)?.kind === 'water' && cell(x + dx, z + dz)!.y > c.y + 1)
    })
    return { update: (eye: THREE.Vector3) => nature(Math.max(0, 1 - wet(eye.x, eye.z) / 16), Math.max(0, 1 - falls(eye.x, eye.z) / 24)) }
  })()

  // Butterflies flit about over the grass in loose loops, wings beating: their flight and their wings are worked out in
  // the shader from the time (the same wind clock as the leaves), so nothing about them changes per frame but that.
  const fly = new THREE.BufferGeometry()
  fly.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.03, 0, 0, -0.03, -0.1, 0, 0.06, -0.08, 0, -0.07, 0.1, 0, 0.06, 0.08, 0, -0.07], 3))
  fly.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from({ length: 6 }, () => [0, 1, 0]).flat(), 3))
  const wings = [0, 2, 1, 1, 2, 3, 0, 1, 4, 1, 5, 4]
  fly.setIndex([...wings, ...wings.slice().reverse()])
  const flutter = new THREE.MeshLambertMaterial()
  flutter.onBeforeCompile = shader => {
    shader.uniforms.wind = wind
    shader.vertexShader = 'uniform float wind;\n' + shader.vertexShader.replace(
      '#include <project_vertex>',
      `vec3 wingtip = transformed;
      float ph = instanceMatrix[3].x * 1.7 + instanceMatrix[3].z * 2.3;
      wingtip.y += abs( position.x ) * sin( wind * 24.0 + ph ) * 1.4;
      wingtip.x *= 0.75 + 0.25 * cos( wind * 24.0 + ph );
      vec4 mvPosition = instanceMatrix * vec4( wingtip, 1.0 );
      mvPosition.xyz += vec3( sin( wind * 0.45 + ph ) * 1.8 + sin( wind * 1.3 + ph * 3.0 ) * 0.3, sin( wind * 1.7 + ph * 2.0 ) * 0.3 + sin( wind * 5.0 + ph ) * 0.06, cos( wind * 0.38 + ph * 1.3 ) * 1.8 );
      mvPosition = modelViewMatrix * mvPosition;
      gl_Position = projectionMatrix * mvPosition;`,
    )
  }
  flutter.customProgramCacheKey = () => 'flutter'
  const flitting: List = []
  const wingColors = [0xffd23a, 0xff8a2a, 0xffffff, 0x5ab0ff, 0xff6ab0].map(c => new THREE.Color(c))
  for (let i = 0; i < 400 && flitting.length < 70; i++) {
    const x = rand(0, W), z = rand(0, D), a = at(Math.floor(x), Math.floor(z))
    if (a && (a.name === 'Camp' || a.name === 'Waterfall' || (a.path && a.kind !== 'bridge' && a.kind !== 'cave'))) flitting.push({ p: V(x, h(x, z)! + rand(0.5, 1.4), z), r: rand(0, 6), s: V(1, 1, 1).multiplyScalar(rand(0.8, 1.3)), c: wingColors[(Math.random() * wingColors.length) | 0] })
  }
  const butterflies = instances(fly, flutter, flitting)
  butterflies.frustumCulled = false // they wander off their spots
  butterflies.userData.noShadow = true
  group.add(butterflies, new THREE.HemisphereLight(0xc4dcf4, 0x4e5e32, 1.6))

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
    rocks(put, r) {
      put(boulder, rockGeo(3).scale(0.6 + r * 0.25, 0.45 + r * 0.35, 0.6).rotateY(r * 9).translate(0, 0.12, 0))
      for (let i = 0; i < 4; i++) {
        const k = rand(0.06, 0.16) // and a few stones broken off it
        put(boulder, rockGeo(1).scale(k, k * 0.6, k).translate(Math.cos(i * 1.7 + r) * rand(0.6, 1), 0, Math.sin(i * 1.7 + r) * rand(0.6, 1)))
      }
    },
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
    Camp: { kit: ['tent', 'logs', 'crates'], floor: floorMat(3, paint.concrete('#1c2412', 40)) }, // earth under the meadow
    Helipad: { kit: ['drums', 'crates'], floor: floorMat(4, paint.tiles('#4a4a46', '#2a2a28', 1, 4)) },
    Radio: { kit: ['equipment', 'crates'], floor: floorMat(2, paint.tiles('#3d4448', '#1e2224', 2, 6), { metalness: 0.5, roughness: 0.5 }) },
    Waterfall: { kit: ['rocks'], floor: floorMat(3, paint.concrete('#262a26', 40), { roughness: 0.4 }) }, // wet stone
    'Crystal Cave': { kit: ['rocks', 'timber'], floor: floorMat(3, paint.concrete('#2c2a22', 30)) },
    Treehouse: { kit: [], floor: planks },
    Lookout: { kit: [], floor: planks },
    Generator: { kit: ['drums', 'crates'], floor: floorMat(4, paint.concrete('#3b3936', 22)) },
    Boathouse: { kit: ['canoe', 'drums'], floor: floorMat(2, paint.planks('#4e3b28', 6)) },
    Temple: { kit: ['statue', 'rocks'], floor: floorMat(4, paint.tiles('#4c4b3e', '#26261e', 2, 10)) },
    Lab: { kit: ['bench'], floor: floorMat(1, paint.tiles('#c4ccc9', '#8a9490', 2, 4), { roughness: 0.3 }) },
  }
  const trail = floorMat(3, paint.concrete('#2a2216', 30))
  const tunnel = floorMat(3, paint.concrete('#2e2a20', 30)) // packed earth and grit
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
  // Helicopter on a painted pad: the crew's way out (see Wreck, and heli.ts). It stands slantwise, its tail over the empty
  // corner, so no way in is blocked. Its hull stays solid as it was whatever state it's in.
  const wreck = (() => {
    const { x, z } = mast, y = h(x, z)!
    const yaw = 2.1 // nose to the south-west
    decal(8.4, 8.4, x, z, g => {
      g.strokeStyle = '#d8b020'
      g.lineWidth = 9
      g.beginPath()
      g.arc(128, 128, 118, 0, Math.PI * 2)
      g.stroke()
      g.fillStyle = '#e8e4d8'
      g.fillRect(72, 60, 24, 136), g.fillRect(160, 60, 24, 136), g.fillRect(72, 116, 112, 24)
      g.globalCompositeOperation = 'destination-out' // worn by skids and rain
      for (let i = 0; i < 900; i++) (g.fillStyle = `rgba(0,0,0,${rand(0.05, 0.3)})`), g.fillRect(rand(0, 256), rand(0, 256), rand(1, 9), rand(0.5, 2))
    })
    const hull = solids(h)
    const solid = hull.at(x, z, [Math.sin(yaw), Math.cos(yaw)])
    for (const geo of heliSolid(0.3)) solid(new THREE.MeshBasicMaterial(), geo)
    for (const mesh of hull.meshes()) (mesh.visible = false), colliders.add(mesh)

    const craft = helicopter(backdrop)
    const { group: heli, body, blades, stubs, windows, lamp, running } = craft
    group.add(heli)
    // What came off it, lying about the pad: both blades, snapped, and the port door.
    const debris = ([['snapA', 1.5, 5.5, 1.2], ['snapB', -3.4, -3.4, 0.1]] as const).map(([name, dx, dz, turn]) => {
      const b = craft.snapped(name, heli)
      b.position.set(dx, -0.34, dz)
      b.rotation.set(0, turn, 0)
      return b
    })
    const torn = new THREE.Group()
    craft.door('slideL', torn).position.set(1.05, -1.25, 0.84) // its middle on the group's
    torn.rotation.set(0, 0.6, Math.PI / 2 - 0.06)
    torn.position.set(-1.2, 0.06, -4.8)
    heli.add(torn)
    // Smoke from the engine behind the mast (dark, against the bright haze), and sparks. On its way out of here, the dust
    // its rotor blows off the pad instead.
    const billow = canvasTexture(128, 128, g => { // a cluster of soft lumps, darker underneath
      for (let i = 0; i < 46; i++) {
        const a = rand(0, 7), d = 34 * Math.sqrt(Math.random()), r = rand(10, 27), bx = 64 + Math.cos(a) * d, by = 64 + Math.sin(a) * d
        const lump = g.createRadialGradient(bx, by, 0, bx, by, r), v = Math.round(rand(190, 255) - by * 0.5)
        lump.addColorStop(0, `rgba(${v},${v},${v},0.5)`), lump.addColorStop(1, `rgba(${v},${v},${v},0)`)
        g.fillStyle = lump
        g.fillRect(0, 0, 128, 128)
      }
    })
    const smoke = Array.from({ length: 24 }, (_, i) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: billow, transparent: true, depthWrite: false, rotation: i * 1.9 }))
      group.add(s)
      return s
    })
    const SMOKE = new THREE.Color(0x24211e), DUST = new THREE.Color(0xc8bea4)
    const sparks = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(30), 3)), new THREE.PointsMaterial({ size: 0.08, color: glow(0xffa030, 3), blending: THREE.AdditiveBlending, depthWrite: false }))
    sparks.frustumCulled = false
    group.add(sparks)
    const vent = new THREE.Vector3()
    let stage = 2
    let last = 0
    const self = {
      heli,
      ready: craft.ready,
      spin: 0,
      open: craft.open,
      repair(n: number) {
        stage = n
        // Come down on its starboard side: that skid gone under it, the belly on the pad, nose down.
        body.rotation.set(n ? 0 : -0.05, 0, n ? 0 : -0.33)
        body.position.y = n ? 0 : -0.14
        blades.forEach((b, i) => (b.visible = n >= 2 || (n === 1 && i === 0)))
        stubs.forEach((b, i) => (b.visible = !blades[i].visible))
        debris.forEach((b, i) => (b.visible = !blades[i].visible))
        torn.visible = n === 0
        craft.slides[0].visible = n > 0
        windows.visible = n > 0 // smashed
        craft.open(1, n ? 0 : 0.3)
        craft.soot.value = [1, 0.62, 0.2, 0][n]
        lamp.visible = n >= 2
      },
      park() {
        heli.position.set(x, y, z)
        heli.rotation.set(0, yaw, 0)
        heli.scale.setScalar(1)
        self.spin = 0
        craft.rotor.rotation.y = Math.PI / 2 - yaw // the blades along the clearing, clear of the trees
      },
      update(t: number) {
        const dt = Math.min(t - last, 0.1)
        last = t
        craft.turn(self.spin, dt)
        for (let i = 0; i < running.length; i++) running[i].visible = stage === 3 && (t * (i === 2 ? 1.5 : 1)) % 1 < (i === 2 ? 0.12 : 0.5)
        const blown = stage === 3 && self.spin > 8 ? THREE.MathUtils.smoothstep(self.spin, 8, 26) * (1 - THREE.MathUtils.smoothstep(heli.position.y - y, 2, 9)) : 0
        const thick = stage === 0 ? 1 : stage === 1 ? 0.4 : 0
        body.localToWorld(vent.copy(ENGINE))
        for (let i = 0; i < smoke.length; i++) {
          const s = smoke[i]
          s.visible = thick > 0 || blown > 0
          if (blown) { // out along the ground, all ways
            const age = (t * 0.9 + i / smoke.length) % 1, a = i * 2.4, r = 2.5 + age * 8, size = 1 + age * 2.8
            s.position.set(x + Math.cos(a) * r, y + size * 0.5, z + Math.sin(a) * r) // standing on it: sunk in, they'd end in a line
            s.scale.setScalar(size)
            s.material.color.copy(DUST)
            s.material.opacity = blown * 0.3 * Math.min(1, age * 5) * (1 - age)
          } else if (thick) {
            const age = (t * 0.3 + i / smoke.length) % 1
            s.position.set(vent.x + age * 2 + Math.sin(i * 2.4) * 0.3 * (0.3 + age), vent.y - 0.2 + age * 9, vent.z + Math.cos(i * 1.7) * 0.6 * age)
            s.scale.setScalar(0.9 + age * 4)
            s.material.color.copy(SMOKE)
            s.material.opacity = thick * 0.95 * Math.min(1, age * 8) * (1 - age)
          }
        }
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
  // Campfire: a ring of stones, crossed logs with coals glowing under them, flames licking up off them and sparks
  // rising, and its light. The flames are soft tongues of fire, each on three crossed cards (so it has body from any
  // side), added onto what's behind them (no sorting) and moved in the shader like the grass: each tongue sways, stretches
  // and shrinks on its own beat, a ripple runs up it, and only the time changes per frame. Neither casts a shadow.
  const fire = new THREE.PointLight(0xff8030, 4, 7, 1), flameTime = { value: 0 }
  {
    const x = 42, z = 42.5, y = h(x, z) ?? 0
    for (let i = 0; i < 9; i++) props.at(x + Math.cos(i * 0.7) * 0.6, z + Math.sin(i * 0.7) * 0.6)(M.stone, new THREE.DodecahedronGeometry(0.16).translate(0, 0.1, 0))
    for (const turn of [0, 1.2, 2.3]) props.at(x, z, [0, 1], turn)(M.wood, new THREE.CylinderGeometry(0.07, 0.07, 0.95, 6).rotateZ(Math.PI / 2), 0, 0.12)
    const coal = M.glow(0xff4a10)
    for (let i = 0; i < 7; i++) props.at(x + rand(-0.22, 0.22), z + rand(-0.22, 0.22))(coal, new THREE.DodecahedronGeometry(rand(0.05, 0.09)).translate(0, 0.04, 0)) // coals

    // A tongue of flame: white-hot at the root, yellow, orange, a dark red wisp at the tip; soft at its edges.
    const flameTex = canvasTexture(64, 128, g => {
      g.fillStyle = '#000'
      g.fillRect(0, 0, 64, 128)
      const up = g.createLinearGradient(0, 128, 0, 0)
      up.addColorStop(0, '#ffe8a8'), up.addColorStop(0.2, '#ffb040'), up.addColorStop(0.5, '#e85a10'), up.addColorStop(0.8, '#701804'), up.addColorStop(1, '#000')
      g.fillStyle = up
      g.beginPath()
      g.moveTo(32, 0)
      g.bezierCurveTo(44, 40, 62, 80, 52, 112)
      g.quadraticCurveTo(32, 132, 12, 112)
      g.bezierCurveTo(2, 80, 20, 40, 32, 0)
      g.fill()
      g.globalCompositeOperation = 'multiply' // fade the edges
      const side = g.createLinearGradient(0, 0, 64, 0)
      side.addColorStop(0, '#000'), side.addColorStop(0.3, '#fff'), side.addColorStop(0.7, '#fff'), side.addColorStop(1, '#000')
      g.fillStyle = side
      g.fillRect(0, 0, 64, 128)
    })
    const flameMat = new THREE.MeshBasicMaterial({ map: flameTex, color: new THREE.Color(1.5, 1.1, 0.8), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })
    flameMat.onBeforeCompile = shader => {
      shader.uniforms.time = flameTime
      shader.vertexShader = 'uniform float time;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>',
        /* glsl */ `
        vec3 transformed = position;
        float beat = dot( instanceMatrix[3].xz, vec2( 37.1, 61.7 ) );
        float up = clamp( position.y, 0.0, 1.0 ); // the root stays on the logs, the tip flickers most
        transformed.y *= 0.88 + 0.14 * sin( time * 8.0 + beat ) + 0.08 * sin( time * 19.0 + beat * 1.7 ); // it leaps and falls back
        transformed.x += ( sin( time * 6.0 - up * 5.0 + beat ) * 0.14 + sin( time * 14.0 - up * 9.0 + beat * 2.3 ) * 0.05 ) * up * up;
        transformed.z += ( cos( time * 5.3 - up * 4.0 + beat ) * 0.12 + sin( time * 12.0 - up * 8.0 + beat * 1.3 ) * 0.04 ) * up * up;`,
      )
      shader.fragmentShader = 'uniform float time;\n' + shader.fragmentShader.replace(
        '#include <map_fragment>',
        /* glsl */ `
        vec2 fuv = vMapUv;
        fuv.x += sin( fuv.y * 11.0 - time * 9.0 ) * 0.06 * fuv.y; // a ripple running up it
        diffuseColor *= texture2D( map, fuv );`,
      )
    }
    flameMat.customProgramCacheKey = () => 'flame'
    // Three crossed cards, 1 m tall (scaled per tongue), cut into rows so they can bend.
    const tongue = mergeGeometries([0, 1, 2].map(i => new THREE.PlaneGeometry(0.34, 1, 1, 6).translate(0, 0.5, 0).rotateY((i * Math.PI) / 3)))
    const tongues = [{ p: V(x, y + 0.1, z), s: V(1.25, 1.4, 1.25) }]
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + rand(-0.3, 0.3), d = rand(0.08, 0.26), k = rand(0.55, 0.95)
      tongues.push({ p: V(x + Math.cos(a) * d, y + 0.08, z + Math.sin(a) * d), s: V(k, k * rand(0.7, 1), k) })
    }
    const flame = instances(tongue, flameMat, tongues)

    // Sparks: each rises from the fire, drifting, and burns out on the way up, then starts again.
    const sparkMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 1.6, 0.4), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })
    sparkMat.onBeforeCompile = shader => {
      shader.uniforms.time = flameTime
      shader.vertexShader = 'uniform float time;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>',
        /* glsl */ `
        float seed = fract( sin( dot( instanceMatrix[3].xz, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
        float k = fract( time * ( 0.3 + seed * 0.35 ) + seed ); // how far up it's got, 0 to 1
        vec3 transformed = position * ( 1.0 - k );
        transformed += vec3( sin( k * 9.0 + seed * 20.0 ) * 0.3 * k, k * 2.8, cos( k * 7.0 + seed * 31.0 ) * 0.3 * k );`,
      )
    }
    sparkMat.customProgramCacheKey = () => 'spark'
    const sparks = instances(new THREE.OctahedronGeometry(0.018, 0), sparkMat, Array.from({ length: 22 }, () => ({ p: V(x + rand(-0.2, 0.2), y + 0.25, z + rand(-0.2, 0.2)) })))

    const blaze = new THREE.Group()
    blaze.userData.noShadow = true
    for (const mesh of [flame, sparks]) (mesh.frustumCulled = false), blaze.add(mesh) // moved in the shader, past their bounds
    fire.position.set(x, y + 0.8, z) // a lamp in the shaders (shade, below), not in the scene
    group.add(blaze)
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
    const crown = [{ p: V(x, y + 9.5, z), s: V(3.3, 1.9, 3.3), c: green(0.24) }, { p: V(x + 1.5, y + 8, z - 1), s: V(2.2, 1.2, 2.2), c: green(0.27) }]
    group.add(instances(crownLeaves, foliage, crown))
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
    const crown = [{ p: V(x, y + 9, z), s: V(4.7, 2.3, 4.7), c: green(0.24) }]
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + rand(-0.3, 0.3)
      crown.push({ p: ring(a, 4, y + rand(7, 8.5)), s: V(2.5, 1.35, 2.5).multiplyScalar(rand(0.8, 1.1)), c: green(0.27) })
      beam(ring(a, 0.8, y + 5.5), ring(a, 3.8, y + 7.4), 0.3, 0.3) // its boughs
    }
    group.add(instances(crownLeaves, foliage, crown), new THREE.Mesh(mergeGeometries(wood), bark))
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

  // Meadows: long grass and wildflowers in the wind, parting as you walk through. The camp and the waterfall's clearing
  // are deep in it; the trails have it along both sides, a path worn down the middle; the paved and planked camps only
  // in tufts along their edges; reeds stand along the river and round the pool. Kept clear round the fire, the table,
  // every console and vent, and the props.
  const grass = (() => {
    const HARD = new Set(['Helipad', 'Radio', 'Generator', 'Boathouse', 'Temple', 'Lab'])
    const keep = [
      [42, 42.5, 1.3], [m.spawn.x, m.spawn.z, 1.35], [...centre(room('Generator')), 1.8],
      ...[...m.stations, ...m.fixes, ...m.screens, ...m.vents].map(s => [s.x, s.z, 1]),
      ...spots.map(s => [s.x, s.z, 1.1]),
    ]
    const floorAt = (x: number, z: number) => (x < 0 || z < 0 || x >= W || z >= D ? undefined : at(Math.floor(x), Math.floor(z)))
    const toLine = (a: Area, x: number, z: number) => {
      let best = Infinity
      for (let i = 1; i < a.path!.length; i++) {
        const [ax, az] = a.path![i - 1], [bx, bz] = a.path![i], dx = bx - ax, dz = bz - az
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)))
        best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t))
      }
      return best
    }
    const near = (x: number, z: number, r: number, test: (x: number, z: number) => boolean) => [[r, 0], [-r, 0], [0, r], [0, -r]].some(([dx, dz]) => test(x + dx, z + dz))
    return meadow({
      tall(x, z) {
        const a = floorAt(x, z)
        if (!a) return bank.has(Math.floor(x) + Math.floor(z) * 1000) ? 2.3 : 0
        if (a.kind === 'cave' || a.kind === 'bridge' || !keep.every(([kx, kz, r]) => Math.hypot(x - kx, z - kz) > r)) return 0
        const k = a.path ? 1.1 * THREE.MathUtils.smoothstep(toLine(a, x, z), a.r! * 0.35, a.r! * 0.95) : HARD.has(a.name) ? (near(x, z, 1.3, (x, z) => floorAt(x, z) !== a) ? 0.7 : 0) : a.name === 'Waterfall' ? 0.85 : 1
        return near(x, z, 1.2, (x, z) => cell(Math.floor(x), Math.floor(z))?.kind === 'water') ? Math.max(k, 1.9) : k
      },
      floor: (x, z) => h(x, z) ?? land(Math.floor(x), Math.floor(z)),
      box: [-8, -8, W + 8, D + 8],
    })
  })()
  group.add(grass.group)

  // The crowns' shadows take the shape of their leaves.
  group.traverse(o => (o as THREE.Mesh).material === foliage && (o.customDepthMaterial = dabs.depth))
  // The sun itself, bright enough to glow (the sky can't be: it's stored 8-bit), hung far off where the sky has it and
  // kept there as you move. Trees in front of it hide it.
  const sun = new THREE.Sprite(new THREE.SpriteMaterial({ map: puff, color: glow(0xfff0d0, 4), fog: false, depthWrite: false, blending: THREE.AdditiveBlending }))
  sun.scale.setScalar(9)
  sun.userData.noShadow = true
  group.add(sun)

  let lamps: ReturnType<typeof paintLights> | undefined
  const floors = new Map<Area, THREE.Material>()
  // The meeting table: a giant's stump, sawn flat, the emergency button bolted to it.
  const table = (x: number, y: number, z: number): THREE.Mesh[] => {
    const deco = solids(h), put = deco.at(x, z, [0, 1], 0, y) // what's on and round it, not solid
    // The emergency button: a red dome on a yellow-and-black striped collar, both pressed to call a meeting.
    const stripes = canvasTexture(64, 16, g => {
      g.fillStyle = '#e0b020'
      g.fillRect(0, 0, 64, 16)
      g.fillStyle = '#16120c'
      for (let i = -1; i < 5; i++) g.beginPath(), g.moveTo(i * 16, 16), g.lineTo(i * 16 + 8, 16), g.lineTo(i * 16 + 16, 0), g.lineTo(i * 16 + 8, 0), g.fill()
    })
    stripes.repeat.set(6, 1)
    // Growth rings on top, bark round it flaring out into roots, a machete left in it.
    const rings = canvasTexture(256, 256, g => {
      g.fillStyle = '#3a2a1a'
      g.fillRect(0, 0, 256, 256)
      const disc = g.createRadialGradient(128, 128, 0, 128, 128, 120)
      disc.addColorStop(0, '#8a5e36'), disc.addColorStop(0.15, '#b88a56'), disc.addColorStop(0.8, '#c99c64'), disc.addColorStop(0.93, '#d8b27a'), disc.addColorStop(1, '#a07648')
      g.fillStyle = disc
      g.beginPath(), g.arc(128, 128, 120, 0, Math.PI * 2), g.fill()
      for (let r = 4; r < 116; r += rand(3, 7)) {
        g.strokeStyle = `rgba(90, 56, 28, ${rand(0.25, 0.6)})`
        g.lineWidth = rand(0.8, 2)
        g.beginPath()
        for (let a = 0; a <= 72; a++) {
          const t = (a / 72) * Math.PI * 2, rr = r * (1 + 0.03 * Math.sin(t * 3 + r * 0.2) + 0.015 * Math.sin(t * 7 + r))
          g.lineTo(128 + Math.cos(t) * rr, 128 + Math.sin(t) * rr)
        }
        g.stroke()
      }
      g.strokeStyle = '#2a1a0ca0' // checks: cracks running out from the heart
      for (let i = 0; i < 5; i++) {
        const t = rand(0, Math.PI * 2), a = rand(10, 40), b = a + rand(30, 70)
        g.lineWidth = rand(1.5, 3)
        g.beginPath(), g.moveTo(128 + Math.cos(t) * a, 128 + Math.sin(t) * a), g.lineTo(128 + Math.cos(t + 0.05) * b, 128 + Math.sin(t + 0.05) * b), g.stroke()
      }
      for (let i = 0; i < 40; i++) (g.fillStyle = '#ffffff10'), g.fillRect(0, rand(0, 256), 256, 1) // saw marks
    })
    const T = 0.78, geo = new THREE.CylinderGeometry(1.1, 1.1, T, 40, 3)
    const p = geo.attributes.position, uv = geo.attributes.uv
    for (let i = 0; i < p.count; i++) {
      const px = p.getX(i), py = p.getY(i), pz = p.getZ(i)
      if (Math.hypot(px, pz) < 1e-3) continue
      const a = Math.atan2(pz, px), k = 1 + 0.045 * Math.sin(a * 5 + 1.3) + 0.025 * Math.sin(a * 13) + 0.25 * ((T / 2 - py) / T) ** 3
      p.setXYZ(i, px * k, py, pz * k)
      if (i < 41 * 4) uv.setXY(i, uv.getX(i) * 5, uv.getY(i) * 0.35) // bark ridges the size of a tree's
    }
    geo.computeVertexNormals()
    const stump = new THREE.Mesh(geo.translate(x, y + T / 2, z), [bark, new THREE.MeshStandardMaterial({ map: rings, roughness: 0.85 }), bark])
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.3, 0.09, 28).translate(x, y + T + 0.045, z), [new THREE.MeshStandardMaterial({ map: stripes, roughness: 0.6 }), M.metal, M.metal])
    const button = new THREE.Mesh(new THREE.SphereGeometry(0.2, 28, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.55, 1).translate(x, y + T + 0.09, z), new THREE.MeshBasicMaterial({ color: glow(0xff1030, 1.3) }))
    collar.userData.button = button.userData.button = true
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + rand(-0.3, 0.3), len = rand(0.55, 0.8), dip = 0.5
      const root = new THREE.CylinderGeometry(0.04, 0.17, len, 7).translate(0, len / 2, 0).rotateZ(-(Math.PI / 2 + dip)).rotateY(-a)
      put(bark, root, Math.cos(a) * 0.98, 0.34, Math.sin(a) * 0.98)
    }
    put(new THREE.MeshStandardMaterial({ color: 0xb4bcc0, metalness: 0.2, roughness: 0.4 }), new THREE.BoxGeometry(0.56, 0.1, 0.012).translate(-0.28, 0, 0).rotateZ(0.55).rotateY(0.6), 0.55, T + 0.14, 0.35) // the machete's blade, bitten in
    put(M.wood, new THREE.CylinderGeometry(0.024, 0.026, 0.17, 6).rotateZ(Math.PI / 2 + 0.55).translate(0.075, 0.045, 0).rotateY(0.6), 0.55, T + 0.14, 0.35)
    // A storm lantern: its flame shows through the glass by day too.
    const [lx, lz] = [-0.6, -0.35]
    put(M.metal, cyl(0.075, 0.03, 10), lx, T, lz)
    put(amber, cyl(0.055, 0.14, 10), lx, T + 0.03, lz)
    for (const dx of [0.06, -0.06]) put(M.metal, cyl(0.008, 0.14, 4), lx + dx, T + 0.03, lz)
    put(M.metal, new THREE.ConeGeometry(0.08, 0.07, 10).translate(0, 0.035, 0), lx, T + 0.17, lz)
    put(M.metal, new THREE.TorusGeometry(0.05, 0.006, 4, 12, Math.PI), lx, T + 0.24, lz)
    group.add(...deco.meshes())
    return [stump, collar, button]
  }

  return {
    sky: parseInt(FOG.slice(1), 16),
    mist: 0x9aa6a2, // lights out: a thick white fog rolls in over the valley
    clear: 0.45, // a morning haze, not a pea-souper: clear for the first few metres, thickening out to the edge of your vision
    backdrop,
    moon: { color: 0xfff0d8, intensity: 3, dir: SUN.toArray() }, // the sun
    floor: a => floors.get(a) ?? floors.set(a, ROOMS[a.name]?.floor ?? (a.kind === 'bridge' ? planks : a.kind === 'cave' ? tunnel : trail)).get(a)!,
    ground: new THREE.MeshStandardMaterial({ map: soil, roughness: 1 }),
    water,
    side: top => (top.water ? fall : top.cave ? caveRock : top.area?.kind === 'bridge' ? null : rock),
    roof: caveRock,
    metal: new THREE.MeshStandardMaterial({ color: 0x46524a, roughness: 0.7, metalness: 0.3 }),
    hatch: new THREE.MeshStandardMaterial({ map: slats('#5a4430', '#1a120a'), roughness: 0.9 }), // wooden trapdoors
    table,
    light: 3, // by day the camps' lamps only warm them a little
    wreck,
    // The painted look (painted.ts): the camps' lamps and the fire lit in the shaders, the haze warmer toward the sun,
    // glow from the frame's mip levels instead of bloom, shafts of sunlight through the leaves.
    shade: (world, lights) => void (lamps = paintLights(world, [...lights, fire], SUN, new THREE.Color(1.3, 1.1, 0.82), LOW_AIR)),
    post: { glow: 1, shafts: 0.5, sun: SUN },
    // Less detail: fewer blades of grass and leaves, bigger to make up for them.
    detail(level) {
      grass.detail(level)
      for (const [geo, n] of [[crownLeaves, 64], [bushLeaves, 26]] as const) geo.setDrawRange(0, Math.round(n * [1, 0.5, 0.33][level]) * 6)
      dabs.uniforms.leafScale.value = [1, 1.3, 1.5][level]
    },
    update(t, eye, look) {
      const reach = ((group.parent as THREE.Scene | null)?.fog as THREE.Fog | undefined)?.far ?? 100
      for (const { mesh, far, x, z } of hidden) {
        const near = Math.hypot(x - eye.x, z - eye.z) < reach + 14
        mesh.layers.set(near ? 0 : 1)
        far?.layers.set(near ? 2 : 0)
      }
      wreck.update(t)
      grass.update(t, eye, look, reach)
      wind.value = t
      ripples.offset.y = -t * 0.12
      waves.offset.y = -t * 0.2
      streaks.offset.y = t * 0.9
      beacon.visible = t % 1.6 < 0.4
      fire.intensity = 3.5 + Math.sin(t * 8) * 0.6 + Math.sin(t * 19) * 0.4 + Math.sin(t * 31) * 0.3 // with the flames
      flameTime.value = t
      lamps?.update()
      sun.position.copy(SUN).multiplyScalar(90).add(eye)
      river.update(eye)
    },
  }
}

// The jungle's sky (kit.ts skybox: vec3 sky(vec3 d), linear, d a unit direction, y up). Blue overhead, paler and hazier
// down to the horizon, brighter round the sun. Clouds: noise on a level layer overhead, so toward the horizon they're
// smaller and closer together and their bottoms line up; more of them low down, thinning into the haze. Three tones:
// lit white where they face the sun, rose in their bodies, blue-grey underneath where they're thick. Then the ridges
// and the treeline (premultiplied) over it, and below eye level the haze deepening as the fog's does (painted.ts).
// Uniforms: sun (toward it), ridges (the canvas), airLow (the haze low down).
const JUNGLE_SKY = /* glsl */ `
  #define PI 3.14159265
  uniform vec3 sun, airLow;
  uniform sampler2D ridges;
  // hashes without sin(): the same pattern on every GPU
  float h12(vec2 p) { vec3 q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float vnoise(vec2 x) {
    vec2 i = floor(x), f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h12(i), h12(i + vec2(1.0, 0.0)), f.x), mix(h12(i + vec2(0.0, 1.0)), h12(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float s = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) {
      s += a * vnoise(p);
      p = p * 2.03 + vec2(1.7, 9.2);
      a *= 0.5;
    }
    return s / 0.96875;
  }
  vec3 lin(vec3 c) { return pow(c, vec3(2.2)); }
  vec3 sky(vec3 d) {
    float up = clamp(d.y, -1.0, 1.0);
    float g = 1.0 - asin(max(up, 0.0)) / (PI * 0.5); // 0 overhead, 1 at the horizon
    vec3 top = lin(vec3(0.133, 0.361, 0.612)), mid = lin(vec3(0.353, 0.561, 0.769)), low = lin(vec3(0.576, 0.714, 0.784)), haze = lin(vec3(0.529, 0.655, 0.675));
    vec3 c = g < 0.55 ? mix(top, mid, g / 0.55) : g < 0.9 ? mix(mid, low, (g - 0.55) / 0.35) : mix(low, haze, (g - 0.9) / 0.1);
    if (up < 0.0) c = haze;
    float a = acos(clamp(dot(d, sun), -1.0, 1.0)); // radians from the sun
    vec3 warm = lin(vec3(1.0, 0.95, 0.82));
    c += warm * (0.75 * smoothstep(0.09, 0.0, a) + 0.3 * pow(max(1.0 - a / 1.06, 0.0), 2.5));
    if (up > 0.015) {
      vec2 q = d.xz / up * 0.4 + vec2(3.1, 7.7); // where the view meets the cloud layer
      float n = fbm(q);
      float cover = mix(0.6, 0.47, smoothstep(0.45, 0.04, up));
      float body = smoothstep(cover, cover + 0.16, n);
      if (body > 0.0) {
        vec2 toSun = sun.xz / max(length(sun.xz), 1e-4);
        float lit = clamp((n - fbm(q + toSun * 0.12)) * 7.0 + 0.45, 0.0, 1.0); // thinning toward the sun: its lit side
        float thick = smoothstep(cover + 0.05, cover + 0.4, n);
        vec3 cc = mix(lin(vec3(0.96, 0.86, 0.84)), lin(vec3(0.62, 0.68, 0.8)), thick * (1.0 - lit));
        cc = mix(cc, lin(vec3(1.0, 0.99, 0.95)), lit * lit);
        cc += warm * 0.25 * pow(max(dot(d, sun), 0.0), 8.0); // lined with light round the sun
        c = mix(c, cc, body * smoothstep(0.015, 0.12, up) * 0.95);
      }
    }
    c = mix(c, lin(vec3(1.0, 0.99, 0.95)), smoothstep(0.036, 0.03, a)); // the sun's disc
    vec4 r = textureLod(ridges, vec2(atan(d.z, d.x + 1e-7) / (2.0 * PI) + 0.5, asin(up) / PI + 0.5), 0.0);
    return ( c * ( 1.0 - r.a ) + r.rgb ) * mix( airLow, vec3( 1.0 ), smoothstep( -0.25, 0.05, up ) );
  }`
