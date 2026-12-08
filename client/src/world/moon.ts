import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { LUNAR_G, height, isFloor, mainRects, type Area } from '../../../shared/maps'
import { WALL_H, box, canvasTexture, cyl, floorMat, glow, instances, paint, rand, seeded, skybox, slats, solids, surfaces, type Kit, type Theme } from './kit'
import { MOON_SKY } from './moonsky'
import { barkTexture, dabCrown, dabMaterial, frondGeo } from './painted'

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
const FOG = '#05070b' // the dark: past your lamp and the station's lights the regolith fades into it, under a black sky
const UP = V(0, 1, 0)
// The sky at the lunar south pole, in the long night. Earth hangs low over the launch pad (north), nearly full: the Sun
// is just under the horizon in the south-west, so only the highest peaks catch it. The Milky Way arches high over the
// south with its core; the Large and Small Magellanic Clouds sit nearly overhead (the Moon's south pole points close to them).
const EARTH = V(0.3, 0.42, -1).normalize()
const SUN = V(-0.72, -0.035, 0.7).normalize()
const GALAXY = V(-0.25, 0.68, 0.69).normalize() // the Milky Way's pole: the band is the great circle round it, arching over the north
const BAND_A = new THREE.Vector3().crossVectors(UP, GALAXY).normalize()
const BAND_B = new THREE.Vector3().crossVectors(GALAXY, BAND_A)
const band = (a: number, off = 0) => BAND_A.clone().multiplyScalar(Math.cos(a)).addScaledVector(BAND_B, Math.sin(a)).addScaledVector(GALAXY, off).normalize()
const CORE = (() => {
  const t = V(-0.85, 0.3, -0.45).normalize() // low in the north-west, left of the ship from the hub
  const p = t.addScaledVector(GALAXY, -t.dot(GALAXY))
  return Math.atan2(p.dot(BAND_B), p.dot(BAND_A))
})()
const SKY = 160 // m: the sky's things hang this far out, inside the camera's far plane (main.ts: 190 m here) and past the ship
const S = SKY / 92 // their sizes, as designed at 92 m
type List = Parameters<typeof instances>[2]
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) * 2 // about a standard normal
const smooth = THREE.MathUtils.smoothstep
// Draw something on a tiling canvas of size s: again on the far side of any edge it crosses.
const wrap = (s: number, x: number, y: number, r: number, draw: (x: number, y: number) => void) => {
  for (const ox of [0, -s, s]) for (const oy of [0, -s, s]) if (x + ox > -r && x + ox < s + r && y + oy > -r && y + oy < s + r) draw(x + ox, y + oy)
}
const flat = (g: THREE.BufferGeometry) => (g.index ? g.toNonIndexed() : g)
// A box from a to b: a strut, a rib, a rail.
const strut = (list: THREE.BufferGeometry[], a: THREE.Vector3, b: THREE.Vector3, w: number, d = w) => {
  const o = new THREE.Object3D()
  o.position.copy(a).add(b).multiplyScalar(0.5)
  o.lookAt(b)
  o.updateMatrix()
  list.push(new THREE.BoxGeometry(w, d, a.distanceTo(b)).applyMatrix4(o.matrix))
}
// A dark plate with lettering: wayfinding signs, labels, screens.
const plate = (text: string, color = '#e8eef8', w = 512, h = 112, sub = '') =>
  canvasTexture(w, h, g => {
    g.fillStyle = '#0b0e14f0'
    g.fillRect(0, 0, w, h)
    g.fillStyle = color
    g.fillRect(0, 0, 10, h)
    g.font = `600 ${Math.round(h * (sub ? 0.36 : 0.46))}px system-ui, sans-serif`
    g.textBaseline = 'middle'
    g.fillText(text, 30, sub ? h * 0.36 : h / 2, w - 44)
    if (sub) (g.font = `500 ${Math.round(h * 0.2)}px ui-monospace, monospace`), (g.globalAlpha = 0.6), g.fillText(sub, 30, h * 0.74, w - 44)
  })

// Selene Station: a moon base on a crater rim at the south pole, in the 14-day night, lit by Earth. Pressurized modules
// (3D-printed regolith domes, a geodesic glass hub and greenhouse, vaulted labs) joined by glass tunnels you can see the
// sky through; outside, the regolith in a sixth of Earth's gravity: berms and path lights, a steel ship on a sintered
// pad, solar towers catching the sun on the horizon, the observatory on its mesa, the ice mine in the dark crater floor.
export function moon({ m, W, D, M: margin, at, cell, h, edges, group, colliders, spots, rng }: Kit): Theme {
  // ---- The sky -------------------------------------------------------------------------------------------------
  // Painted once on the GPU (moonsky.ts): the Milky Way and its dust, the galaxies, faint stars by the million, the
  // corona and zodiacal light, the far massifs and their sunlit peaks. Live over it: the bright stars (crisp, no
  // twinkle: there's no air), Earth, the relay satellite.
  const backdrop = skybox(1536, MOON_SKY, {
    pole: { value: GALAXY },
    bandA: { value: BAND_A },
    bandB: { value: BAND_B },
    core: { value: CORE },
    sun: { value: SUN },
    earth: { value: EARTH },
    lmc: { value: V(-0.3, 0.93, -0.15).normalize() },
    smc: { value: V(-0.05, 0.9, -0.42).normalize() },
    spiral: { value: V(0.86, 0.42, 0.22).normalize() },
    fog: { value: new THREE.Color(FOG) },
  })
  const sky = new THREE.Group() // follows your eye: the stars, Earth, the galaxies are infinitely far
  sky.userData.noShadow = true
  const dot = canvasTexture(32, 32, g => {
    const r = g.createRadialGradient(16, 16, 0, 16, 16, 16)
    r.addColorStop(0, '#fff')
    r.addColorStop(0.35, '#ffffffb0')
    r.addColorStop(1, '#fff0')
    g.fillStyle = r
    g.fillRect(0, 0, 32, 32)
  })
  const TEMPS = ['#9bb0ff', '#aabfff', '#cad7ff', '#f2f4ff', '#fff4ea', '#ffe1b8', '#ffcc8f']
  for (const [n, size, bright] of [[2200, 1.9, 0.55], [1100, 2.4, 0.95], [240, 3.4, 1.75]] as const) {
    const p = new Float32Array(n * 3)
    const c = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) {
      let d: THREE.Vector3
      do d = Math.random() < 0.45 ? band(rand(0, Math.PI * 2), gauss() * 0.12) : V(gauss(), gauss(), gauss()).normalize()
      while (d.y < 0.22) // none down by the horizon: the far hills would show them through (the faint ones there are painted, behind the hills)
      p.set(d.multiplyScalar(SKY + 3).toArray(), i * 3)
      const col = new THREE.Color(TEMPS[(Math.random() ** 1.5 * TEMPS.length) | 0]).multiplyScalar(bright * rand(0.35, 1))
      c.set([col.r, col.g, col.b], i * 3)
    }
    const stars = new THREE.Points(
      new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(p, 3)).setAttribute('color', new THREE.BufferAttribute(c, 3)),
      new THREE.PointsMaterial({ size, sizeAttenuation: false, map: dot, vertexColors: true, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }),
    )
    stars.frustumCulled = false
    sky.add(stars)
  }

  // Earth: procedural (no map of anywhere real): continents, deserts, ice caps, drifting weather, the glint of the Sun on
  // the sea, city lights on the night side, and the thin blue atmosphere at the limb.
  const NOISE = `
    float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
    float noise(vec3 x) {
      vec3 i = floor(x), f = fract(x);
      f = f * f * (3.0 - 2.0 * f);
      return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
                 mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
    }
    float fbm(vec3 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 6; i++) { s += a * noise(p); p *= 2.03; a *= 0.5; } return s; }`
  const earthMat = new THREE.ShaderMaterial({
    uniforms: { sun: { value: SUN }, time: { value: 0 } },
    vertexShader: `
      varying vec3 vP; varying vec3 vN; varying vec3 vW;
      void main() {
        vP = position;
        vN = normalize(mat3(modelMatrix) * normal);
        vec4 w = modelMatrix * vec4(position, 1.0);
        vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: `
      uniform vec3 sun; uniform float time;
      varying vec3 vP; varying vec3 vN; varying vec3 vW;
      ${NOISE}
      void main() {
        vec3 p = normalize(vP);
        float lat = abs(p.y);
        float h = fbm(p * 1.7 + vec3(3.1, 1.7, 5.3)) + 0.14 * fbm(p * 7.0);
        float land = smoothstep(0.56, 0.575, h);
        float shelf = smoothstep(0.5, 0.56, h) * (1.0 - land);
        float dry = smoothstep(0.42, 0.62, fbm(p * 3.0 + 9.0)) * (1.0 - smoothstep(0.22, 0.5, lat));
        vec3 ground = mix(vec3(0.07, 0.16, 0.05), vec3(0.55, 0.43, 0.25), dry);
        ground = mix(ground, vec3(0.3, 0.28, 0.25), smoothstep(0.66, 0.74, h));
        vec3 col = mix(mix(vec3(0.01, 0.035, 0.12), vec3(0.03, 0.16, 0.3), shelf), ground, land);
        float ice = smoothstep(0.8, 0.88, lat + 0.07 * fbm(p * 9.0));
        col = mix(col, vec3(0.92, 0.95, 1.0), ice);
        float ct = time * 0.004;
        vec3 q = vec3(p.x * cos(ct) - p.z * sin(ct), p.y, p.x * sin(ct) + p.z * cos(ct));
        float c = fbm(q * 3.0 + vec3(0.0, 0.0, time * 0.002) + 0.7 * fbm(q * 6.5));
        c = smoothstep(0.5, 0.74, c) * (0.6 + 0.4 * sin(p.y * 10.0 + 1.3));
        col = mix(col, vec3(1.0), c * 0.92);
        vec3 N = normalize(vN), V = normalize(cameraPosition - vW);
        float d = dot(N, sun);
        float day = smoothstep(-0.12, 0.2, d);
        vec3 lit = col * (max(d, 0.0) * 2.6 + 0.012);
        lit += vec3(1.0, 0.86, 0.66) * pow(max(dot(N, normalize(sun + V)), 0.0), 90.0) * (1.0 - land) * (1.0 - c) * day * 2.0;
        lit += vec3(1.0, 0.6, 0.26) * land * (1.0 - ice) * smoothstep(0.62, 0.8, fbm(p * 40.0)) * (1.0 - day) * (1.0 - 0.85 * c) * 1.4;
        lit += vec3(0.25, 0.5, 1.0) * pow(1.0 - max(dot(N, V), 0.0), 3.0) * smoothstep(-0.25, 0.35, d) * 1.6;
        gl_FragColor = vec4(lit, 1.0);
      }`,
  })
  const earth = new THREE.Mesh(new THREE.SphereGeometry(5.2 * S, 96, 64), earthMat)
  const atmosphere = new THREE.Mesh(
    new THREE.SphereGeometry(5.2 * S * 1.075, 64, 48),
    new THREE.ShaderMaterial({
      uniforms: { sun: { value: SUN } },
      vertexShader: `varying vec3 vV; varying vec3 vN;
        void main() { vV = normalize(normalMatrix * normal); vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform vec3 sun; varying vec3 vV; varying vec3 vN;
        void main() { float k = smoothstep(0.0, 0.36, -vV.z); gl_FragColor = vec4(vec3(0.28, 0.55, 1.0) * k * k * (0.12 + smoothstep(-0.3, 0.6, dot(normalize(vN), sun))) * 1.5, 1.0); }`,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  )
  const spin = new THREE.Group() // Earth's axis, tilted; it turns once every ten minutes
  spin.add(earth)
  spin.rotation.set(0.25, 0, -0.41)
  const planet = new THREE.Group().add(spin, atmosphere)
  planet.position.copy(EARTH).multiplyScalar(SKY - 2 * S)
  sky.add(planet)

  // A satellite (the relay that carries the base's link round to Earth) slides across now and then, catching the Sun.
  const satellite = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, color: new THREE.Color(1.6, 1.55, 1.45), transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }))
  satellite.scale.setScalar(0.55 * S)
  // Impact flashes: a meteoroid hitting the regolith out on the plain, a spark and gone.
  const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, color: new THREE.Color(3, 2.7, 2.2), transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }))
  flash.visible = false
  let nextFlash = 12, flashAt = -9
  sky.add(satellite)
  group.add(sky, flash)

  // ---- The ground ------------------------------------------------------------------------------------------------
  // Open ground (no area) takes relief: a berm of bulldozed regolith along every path and pad (as real lunar
  // bases pile it, against blast and radiation), craters and rolling ground further out, the crater wall rising at the edge
  // of the world. Nothing next to an area, and flat round the pressurized modules.
  const CW = W + 2 * margin, CD = D + 2 * margin
  const distance = (seed: (c: Area | undefined) => boolean) => {
    const d = new Float32Array(CW * CD)
    for (let j = 0; j < CD; j++) for (let i = 0; i < CW; i++) d[i + j * CW] = seed(cell(i - margin, j - margin)) ? 0 : 1e9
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
    // at grid corners: the nearest of the (up to) four cells round it, so a corner touching an area is 0
    const c = new Float32Array((CW + 1) * (CD + 1))
    for (let j = 0; j <= CD; j++)
      for (let i = 0; i <= CW; i++) {
        let v = 1e9
        for (const [a, b] of [[i - 1, j - 1], [i, j - 1], [i - 1, j], [i, j]]) if (a >= 0 && b >= 0 && a < CW && b < CD) v = Math.min(v, d[a + b * CW])
        c[i + j * (CW + 1)] = v
      }
    return c
  }
  const nearAny = distance(c => !!c)
  const nearOut = distance(c => isFloor(c) && c!.zone === 'vacuum')
  const nearIn = distance(c => isFloor(c) && c!.zone !== 'vacuum')
  const rr = seeded(1969)
  const craters: [number, number, number][] = []
  for (let n = 0; n < 900 && craters.length < 90; n++) {
    const R = rr() < 0.72 ? 1.5 + rr() * 4 : rr() < 0.8 ? 6 + rr() * 8 : 14 + rr() * 16
    const x = -margin + rr() * CW, z = -margin + rr() * CD
    const k = Math.round(x) + margin + (Math.round(z) + margin) * (CW + 1)
    if (nearAny[k] > R * 0.7 + 4) craters.push([x, z, R])
  }
  const far = (x: number, z: number) => {
    let y = 1.3 * Math.sin(x * 0.043 + 1.1) * Math.sin(z * 0.051 + 2.3) + 0.6 * Math.sin((x + z) * 0.09 + 0.5)
    for (const [cx, cz, R] of craters) {
      const r = Math.hypot(x - cx, z - cz)
      if (r < R) y += 0.2 * R * ((r / R) ** 2 - 1) + 0.05 * R
      else if (r < 2.2 * R) y += 0.05 * R * Math.exp(-(((r - R) / (0.42 * R)) ** 2))
    }
    const out = Math.max(-x, x - W, -z, z - D, 0)
    return y + 11 * smooth(out, margin * 0.45, margin * 0.98) // the crater wall all round, hiding the end of the world
  }
  const relief = (x: number, z: number) => {
    const i = Math.round(x) + margin, j = Math.round(z) + margin
    if (i < 0 || j < 0 || i > CW || j > CD) return 0
    const k = i + j * (CW + 1)
    if (nearAny[k] === 0) return 0
    return 1.5 * Math.exp(-(((nearOut[k] - 2.2) / 1.25) ** 2)) * smooth(nearIn[k], 1.5, 4) + far(x, z) * smooth(nearAny[k], 2, 10)
  }
  // The ground's height anywhere off the floor (for boulders and things standing on it).
  const groundAt = (x: number, z: number) => {
    const i = Math.floor(x), j = Math.floor(z), fx = x - i, fz = z - j
    const r = (a: number, b: number) => relief(a, b)
    return (cell(i, j)?.kind === 'land' ? cell(i, j)!.y : 0) + (r(i, j) * (1 - fx) + r(i + 1, j) * fx) * (1 - fz) + (r(i, j + 1) * (1 - fx) + r(i + 1, j + 1) * fx) * fz
  }

  // Regolith: grey dust, pebbles, little craters lit from up the texture. Bump from the same picture.
  const regolithTex = canvasTexture(512, 512, g => {
    g.fillStyle = '#7f7c76'
    g.fillRect(0, 0, 512, 512)
    for (let i = 0; i < 12000; i++) (g.fillStyle = Math.random() < 0.5 ? `rgba(255,255,255,${rand(0.02, 0.08)})` : `rgba(0,0,0,${rand(0.04, 0.13)})`), g.fillRect(rand(0, 512), rand(0, 512), rand(1, 3), rand(1, 3))
    for (let i = 0; i < 90; i++) {
      const r = rand(3, 14) * (Math.random() < 0.85 ? 1 : 2.4)
      wrap(512, rand(0, 512), rand(0, 512), r * 1.3, (x, y) => {
        const bowl = g.createRadialGradient(x, y - r * 0.25, 0, x, y, r)
        bowl.addColorStop(0, 'rgba(20,20,22,0.45)')
        bowl.addColorStop(0.75, 'rgba(20,20,22,0.18)')
        bowl.addColorStop(1, 'rgba(20,20,22,0)')
        g.fillStyle = bowl
        g.beginPath()
        g.arc(x, y, r, 0, Math.PI * 2)
        g.fill()
        g.strokeStyle = 'rgba(235,232,225,0.28)'
        g.lineWidth = Math.max(1, r * 0.18)
        g.beginPath()
        g.arc(x, y, r, Math.PI * 0.15, Math.PI * 0.85) // the far rim, catching the light
        g.stroke()
      })
    }
    for (let i = 0; i < 260; i++) (g.fillStyle = `rgb(${rand(60, 140) | 0},${rand(58, 134) | 0},${rand(54, 128) | 0})`), g.fillRect(rand(0, 512), rand(0, 512), rand(2, 5), rand(2, 4))
  })
  regolithTex.repeat.set(1 / 8, 1 / 8)
  const regolith = new THREE.MeshStandardMaterial({ map: regolithTex, bumpMap: regolithTex, bumpScale: 1.2, roughness: 1, color: 0xc4c0b8 })
  // No tile repeating every 8 m: the same dust twice more, turned and scaled, shades it (a 21 m copy breaks the repeat,
  // a 2.6 m one adds grit at your boots), and broad patches of lighter and darker ground (fresher ejecta, older dust)
  // come and go over tens of metres. Three more texture reads, on the ground only.
  regolith.onBeforeCompile = sh => {
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      vec3 third = vec3(1.0 / 3.0);
      float mid = dot(texture2D(map, mat2(0.8, -0.6, 0.6, 0.8) * vMapUv * 0.37 + vec2(0.13, 0.41)).rgb, third);
      float grit = dot(texture2D(map, mat2(0.8, 0.6, -0.6, 0.8) * vMapUv * 3.1 + vec2(0.31, 0.67)).rgb, third);
      float broad = dot(texture2D(map, vMapUv * 0.043 + vec2(0.5, 0.2)).rgb, third);
      diffuseColor.rgb *= (0.6 + 1.9 * mid) * (0.7 + 1.4 * grit) * (0.8 + 0.45 * smoothstep(0.13, 0.27, broad));`,
    )
  }
  regolith.customProgramCacheKey = () => 'regolith'
  const rockTex = canvasTexture(256, 256, g => {
    g.fillStyle = '#56544f'
    g.fillRect(0, 0, 256, 256)
    for (let y = 0; y < 256; y += rand(8, 22)) (g.fillStyle = `hsl(40 ${rand(2, 8)}% ${rand(22, 36)}%)`), g.fillRect(0, y, 256, rand(5, 16))
    for (let i = 0; i < 1400; i++) (g.fillStyle = Math.random() < 0.5 ? '#ffffff10' : '#00000024'), g.fillRect(rand(0, 256), rand(0, 256), rand(2, 7), 2)
    for (let i = 0; i < 40; i++) (g.fillStyle = `rgba(150,220,255,${rand(0.15, 0.5)})`), g.fillRect(rand(0, 256), rand(0, 256), rand(3, 12), 1) // frost in the cracks: ice, in the shadowed crater
  })
  rockTex.repeat.set(0.25, 0.25)
  const rock = new THREE.MeshStandardMaterial({ map: rockTex, bumpMap: rockTex, bumpScale: 2, roughness: 1 })

  // ---- Materials ---------------------------------------------------------------------------------------------------
  const glass = new THREE.MeshBasicMaterial({ color: 0x9cc4ec, transparent: true, opacity: 0.09, side: THREE.DoubleSide, depthWrite: false, envMap: backdrop, combine: THREE.AddOperation, reflectivity: 0.45 })
  const steel = new THREE.MeshStandardMaterial({ color: 0x9aa0a8, roughness: 0.35, metalness: 0.75, envMap: backdrop, envMapIntensity: 1.5 })
  const panelTex = canvasTexture(256, 256, g => {
    g.fillStyle = '#d4d8de'
    g.fillRect(0, 0, 256, 256)
    g.fillStyle = '#9ca2aa'
    g.fillRect(0, 0, 3, 256), g.fillRect(0, 0, 256, 3), g.fillRect(0, 126, 256, 2)
    g.fillStyle = '#00000010'
    for (let i = 0; i < 6; i++) g.fillRect(20, 150 + i * 14, 70, 5) // a vent
    g.fillStyle = '#b9bec6'
    g.fillRect(180, 30, 50, 22) // a label
  })
  panelTex.repeat.set(1, 1 / 3)
  const panel = new THREE.MeshStandardMaterial({ map: panelTex, roughness: 0.5, metalness: 0.1, side: THREE.DoubleSide })
  const shellTex = canvasTexture(512, 256, g => {
    // a 3D-printed regolith shell: the printer's layers, one over another
    g.fillStyle = '#9a958d'
    g.fillRect(0, 0, 512, 256)
    for (let y = 0; y < 256; y += 4) (g.fillStyle = `rgba(0,0,0,${rand(0.08, 0.2)})`), g.fillRect(0, y, 512, 1.5)
    for (let i = 0; i < 3000; i++) (g.fillStyle = Math.random() < 0.5 ? '#ffffff0c' : '#00000016'), g.fillRect(rand(0, 512), rand(0, 256), rand(1, 4), rand(1, 2))
  })
  shellTex.repeat.set(6, 1)
  const shell = new THREE.MeshStandardMaterial({ map: shellTex, bumpMap: shellTex, bumpScale: 1, roughness: 0.95, side: THREE.DoubleSide, emissive: 0x16181c })
  const white = new THREE.MeshStandardMaterial({ color: 0xe2e6ec, roughness: 0.45, metalness: 0.05 })
  const dark = new THREE.MeshStandardMaterial({ color: 0x23272e, roughness: 0.5, metalness: 0.4, envMap: backdrop, envMapIntensity: 0.6 })
  const gold = new THREE.MeshStandardMaterial({ color: 0xd8a640, roughness: 0.28, metalness: 1, envMap: backdrop, envMapIntensity: 2.5, emissive: 0x3a2604 })
  const orange = new THREE.MeshStandardMaterial({ color: 0xe0782a, roughness: 0.55 })
  const lamps = new Map<number, THREE.MeshBasicMaterial>()
  const lit = (color: number, k = 1.6) => lamps.get(color * 10 + k) ?? lamps.set(color * 10 + k, new THREE.MeshBasicMaterial({ color: glow(color, k) })).get(color * 10 + k)!
  const holo = (color: number, opacity = 0.5) => new THREE.MeshBasicMaterial({ color: glow(color, 1.2), transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })

  // Floors (UVs in metres).
  const trodden = floorMat(4, g => {
    paint.concrete('#6e6b65', 8)(g)
    for (let i = 0; i < 70; i++) {
      // boot prints, every which way, and the odd rover tread
      wrap(256, rand(0, 256), rand(0, 256), 14, (x, y) => {
        g.save()
        g.translate(x, y)
        g.rotate(rand(0, Math.PI * 2))
        g.fillStyle = '#00000030'
        g.beginPath()
        g.ellipse(0, 0, 11, 4.5, 0, 0, Math.PI * 2)
        g.fill()
        g.fillStyle = '#ffffff12'
        for (let k = -8; k < 9; k += 3) g.fillRect(k, -4, 1, 8)
        g.restore()
      })
    }
  }, { bumpScale: 1, roughness: 1 })
  ;(trodden as THREE.MeshStandardMaterial).bumpMap = (trodden as THREE.MeshStandardMaterial).map
  const hexTex = canvasTexture(240, 208, g => {
    // sintered regolith pavers, laid by robots: the pad a landing plume can't scour
    g.fillStyle = '#3a3936'
    g.fillRect(0, 0, 240, 208)
    const s = 40, hh = (Math.sqrt(3) / 2) * s
    for (let col = -1; col < 8; col++)
      for (let row = -1; row < 5; row++) {
        const cx = col * 1.5 * s, cy = row * 2 * hh + (col % 2 ? hh : 0)
        g.fillStyle = `hsl(35 ${rand(3, 7)}% ${rand(40, 50)}%)`
        g.beginPath()
        for (let k = 0; k < 6; k++) g.lineTo(cx + Math.cos((k * Math.PI) / 3) * (s - 2.5), cy + Math.sin((k * Math.PI) / 3) * (s - 2.5))
        g.fill()
      }
    for (let i = 0; i < 1500; i++) (g.fillStyle = Math.random() < 0.5 ? '#ffffff0a' : '#00000018'), g.fillRect(rand(0, 240), rand(0, 208), 2, 2)
  })
  hexTex.repeat.set(1 / 4.8, 1 / 4.16)
  const pavers = new THREE.MeshStandardMaterial({ map: hexTex, bumpMap: hexTex, bumpScale: 1.5, roughness: 0.9 })
  const grate = floorMat(1, g => {
    g.fillStyle = '#3a3f47'
    g.fillRect(0, 0, 256, 256)
    g.fillStyle = '#1c2026'
    for (let i = 0; i < 256; i += 32) g.fillRect(i, 0, 8, 256), g.fillRect(0, i + 12, 256, 5)
  }, { metalness: 0.6, roughness: 0.45, envMap: backdrop, envMapIntensity: 0.5 })
  const deck = floorMat(1, g => {
    g.fillStyle = '#5c626b'
    g.fillRect(0, 0, 256, 256)
    g.fillStyle = '#3b4048'
    for (let i = 0; i < 256; i += 16) g.fillRect(0, i, 256, 3)
    g.fillStyle = '#7a8088'
    g.fillRect(0, 0, 256, 4)
  }, { metalness: 0.5, roughness: 0.4, envMap: backdrop, envMapIntensity: 0.6 })

  // Every room has its floor, its own kind of props along the walls, and whether it has windows.
  const ROOMS: Record<string, { kit: string[]; floor: THREE.Material; windows?: boolean }> = {
    Hub: { kit: ['desk', 'planter'], floor: floorMat(2, paint.tiles('#262a32', '#14171c', 2, 3), { roughness: 0.5, metalness: 0.2, envMap: backdrop, envMapIntensity: 0.7 }), windows: true }, // satin: a glossier floor flares white in the earthlight under the glass
    Comms: { kit: ['desk', 'rack'], floor: floorMat(1, paint.tiles('#2c3238', '#1d2226', 4, 4)), windows: true },
    'Polaris Dorm': { kit: ['pod', 'locker'], floor: floorMat(2, paint.tiles('#3a4458', '#2a3242', 4, 5), { roughness: 0.95 }), windows: true },
    'Terra Dorm': { kit: ['pod', 'planter'], floor: floorMat(2, paint.planks('#7a5a3a', 8)), windows: true },
    'Nova Dorm': { kit: ['pod', 'locker'], floor: floorMat(2, paint.tiles('#3c3048', '#2a2234', 2, 6), { roughness: 0.8 }), windows: true },
    Greenhouse: { kit: ['planter'], floor: grate, windows: true },
    Biolab: { kit: ['bench', 'tank'], floor: floorMat(1, paint.tiles('#d8dde2', '#aab2ba', 2, 3), { roughness: 0.25 }), windows: true },
    Medbay: { kit: ['cabinet', 'bench'], floor: floorMat(1, g => (paint.tiles('#dfe4e8', '#b0b8be', 2, 3)(g), (g.fillStyle = '#4ab0a0'), g.fillRect(0, 120, 256, 10)), { roughness: 0.25 }), windows: true },
    'Quantum Lab': { kit: ['rack', 'desk'], floor: floorMat(1, paint.tiles('#1e2026', '#3a3220', 2, 2), { roughness: 0.5, metalness: 0.3 }), windows: true },
    Reactor: { kit: ['pipes', 'cylinders'], floor: floorMat(1, g => (paint.tiles('#34383e', '#202328', 1, 4)(g), (g.fillStyle = '#b08a20'), g.fillRect(0, 0, 256, 12)), { metalness: 0.5, roughness: 0.5 }) },
    'Airlock N': { kit: [], floor: grate },
    'Airlock W': { kit: [], floor: grate },
    'Airlock E': { kit: [], floor: grate },
    Rocket: { kit: [], floor: floorMat(1, paint.tiles('#2e3136', '#1c1e22', 4, 3), { roughness: 0.9 }) },
    'Launch Pad': { kit: ['cargo', 'bags'], floor: pavers },
    'Solar Farm': { kit: ['bags', 'cargo'], floor: trodden },
    Observatory: { kit: ['cargo'], floor: floorMat(2, paint.tiles('#62666c', '#3e4248', 2, 4), { metalness: 0.4, roughness: 0.6 }) },
    'Ice Mine': { kit: ['cargo', 'bags'], floor: floorMat(3, g => (paint.concrete('#4c5660', 30)(g), Array.from({ length: 60 }, () => ((g.fillStyle = '#9adcff'), g.fillRect(rand(0, 256), rand(0, 256), 2, 2)))), { emissive: 0x204050, roughness: 0.6 }) },
  }
  const inside = (a: Area) => a.zone !== 'vacuum' && a.kind !== 'cave' && a.name !== 'Rocket' // a module, with walls and a roof

  // ---- Modules: walls with a band of windows, domes and vaults --------------------------------------------------------
  const walls = surfaces()
  const decor = solids(h)
  const put = decor.at(0, 0, [0, 1], 0, 0) // in world coordinates, not solid
  const props = solids(h)
  const solid = props.at(0, 0, [0, 1], 0, 0) // in world coordinates, solid
  for (const e of edges) {
    if (!inside(e.area)) continue
    const [ax, az] = e.a, [bx, bz] = e.b, len = Math.hypot(bx - ax, bz - az)
    const band = (y0: number, y1: number, mat: THREE.Material) => walls.quad(mat, [[ax, e.ya + y0, az], [bx, e.yb + y0, bz], [bx, e.yb + y1, bz], [ax, e.ya + y1, az]], [[0, y0], [len, y0], [len, y1], [0, y1]])
    if (ROOMS[e.area.name]?.windows) {
      band(0, 0.95, panel), band(0.95, 2.25, glass), band(2.25, WALL_H, panel)
      put(steel, new THREE.BoxGeometry(0.07, 1.3, 0.07).translate(ax, e.ya + 1.6, az)) // a mullion
      const sill: THREE.BufferGeometry[] = []
      strut(sill, V(ax, e.ya + 0.95, az), V(bx, e.yb + 0.95, bz), 0.1, 0.06)
      strut(sill, V(ax, e.ya + 2.25, az), V(bx, e.yb + 2.25, bz), 0.08, 0.08)
      for (const s of sill) put(steel, s)
    } else band(0, WALL_H, panel)
    walls.quad(lit(e.area.color, 1.3), [[ax + e.n[0] * 0.03, e.ya + 0.04, az + e.n[1] * 0.03], [bx + e.n[0] * 0.03, e.yb + 0.04, bz + e.n[1] * 0.03], [bx + e.n[0] * 0.03, e.yb + 0.09, bz + e.n[1] * 0.03], [ax + e.n[0] * 0.03, e.ya + 0.09, az + e.n[1] * 0.03]], [[0, 0], [1, 0], [1, 1], [0, 1]]) // the glow along the foot of the wall
  }
  group.add(...walls.meshes())
  const room = (name: string) => mainRects(m).find(a => a.name === name)!
  const centre = (a: Area) => [a.x + a.w / 2, a.z + a.d / 2] as const
  const geodesic: number[] = []
  for (const a of mainRects(m).filter(inside)) {
    const [cx, cz] = centre(a), y = a.y + WALL_H
    const clear = a.name === 'Hub' || a.name === 'Greenhouse' // geodesic glass: the sky overhead
    if (a.oval) {
      const rx = a.w / 2 + 0.35, rz = a.d / 2 + 0.35, H = Math.min(rx, rz) * (clear ? 0.8 : 0.6)
      put(clear ? glass : shell, new THREE.SphereGeometry(1, 48, 16, 0, Math.PI * 2, 0, Math.PI / 2).scale(rx, H, rz).translate(cx, y, cz))
      const k = Math.min(rx, rz)
      put(panel, new THREE.RingGeometry(1 - 1.1 / k, 1 + 0.1 / k, 64).rotateX(Math.PI / 2).scale(rx, 1, rz).translate(cx, y, cz)) // the cornice, over the wall tops
      put(lit(a.color, 1.4), new THREE.RingGeometry(1 - 1.12 / k, 1 - 1.06 / k, 64).rotateX(Math.PI / 2).scale(rx, 1, rz).translate(cx, y - 0.02, cz)) // cove light along its edge
      if (clear) {
        const ico = new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(1, 3)).attributes.position
        for (let i = 0; i < ico.count; i += 2) {
          if (ico.getY(i) < -0.01 || ico.getY(i + 1) < -0.01) continue
          geodesic.push(cx + ico.getX(i) * rx, y + ico.getY(i) * H, cz + ico.getZ(i) * rz, cx + ico.getX(i + 1) * rx, y + ico.getY(i + 1) * H, cz + ico.getZ(i + 1) * rz)
        }
      } else
        for (let i = 0; i < 5; i++) {
          // portholes in the shell, glowing with the light inside
          const t = (i / 5) * Math.PI * 2 + 0.4, e = 0.55
          const p = V(cx + Math.cos(t) * rx * Math.cos(e), y + H * Math.sin(e), cz + Math.sin(t) * rz * Math.cos(e))
          const disc = new THREE.Mesh(new THREE.CircleGeometry(0.32, 20), lit(a.color, 0.9))
          disc.position.copy(p).add(V(Math.cos(t) * 0.04, 0.02, Math.sin(t) * 0.04))
          disc.lookAt(p.clone().add(V(Math.cos(t) * Math.cos(e) / rx, Math.sin(e) / H, Math.sin(t) * Math.cos(e) / rz)))
          group.add(disc)
        }
    } else {
      // a vault along the long side, the ends closed with half-discs; a frame over the wall tops
      const long = a.w >= a.d, L = (long ? a.w : a.d) + 0.4, r = (long ? a.d : a.w) / 2 + 0.3, H = Math.min(r * 0.62, 3)
      const turn = (g: THREE.BufferGeometry) => (long ? g : g.rotateY(Math.PI / 2))
      put(shell, turn(new THREE.CylinderGeometry(r, r, L, 28, 1, true, 0, Math.PI).rotateZ(Math.PI / 2).scale(1, H / r, 1)).translate(cx, y, cz))
      for (const s of [-1, 1]) put(shell, turn(new THREE.CircleGeometry(r, 28, 0, Math.PI).rotateY(Math.PI / 2).scale(1, H / r, 1).translate((s * L) / 2, 0, 0)).translate(cx, y, cz))
      for (const [w, d, ox, oz] of [[a.w + 0.6, 0.9, 0, a.d / 2], [a.w + 0.6, 0.9, 0, -a.d / 2], [0.9, a.d + 0.6, a.w / 2, 0], [0.9, a.d + 0.6, -a.w / 2, 0]]) put(panel, new THREE.BoxGeometry(w, 0.08, d).translate(cx + ox, y, cz + oz))
      for (let s = -L / 2 + 1.5; s < L / 2 - 1; s += 2.5) put(steel, turn(new THREE.TorusGeometry(r + 0.05, 0.05, 6, 28, Math.PI).rotateY(Math.PI / 2).scale(1, H / r, 1).translate(s, 0, 0)).translate(cx, y, cz)) // ribs
    }
  }
  group.add(new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(geodesic, 3)), new THREE.LineBasicMaterial({ color: 0x8a96a8, transparent: true, opacity: 0.55 })))

  // ---- Glass tunnels -------------------------------------------------------------------------------------------------
  // Each a tube along its trail where it runs in its own cells: a grated deck wider than the walkway (covering the
  // cell edges), low glass walls and an arch overhead, steel ribs every few metres and heavy collars at the mouths,
  // light strips along the deck. Over each mouth, on the room's side, a sign: where the tunnel goes.
  const glassP: number[] = [], deckP: number[] = [], deckUV: number[] = [], stripP: number[] = []
  const ribs: THREE.BufferGeometry[] = []
  const pushQuad = (arr: number[], a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3) => arr.push(...a.toArray(), ...b.toArray(), ...c.toArray(), ...a.toArray(), ...c.toArray(), ...d.toArray())
  for (const t of m.areas.filter(a => a.kind === 'cave')) {
    const path = t.path!, hw = t.r! + 0.55, LOW = 1
    const prof: [number, number][] = [[-hw, 0], [-hw, LOW]]
    for (let k = 1; k < 14; k++) prof.push([Math.cos(Math.PI - (k / 14) * Math.PI) * hw, LOW + Math.sin(Math.PI - (k / 14) * Math.PI) * hw])
    prof.push([hw, LOW], [hw, 0])
    const own = (x: number, z: number) => at(Math.floor(x), Math.floor(z)) === t
    const [ax, az] = path[0], [bx, bz] = path[path.length - 1]
    const len = Math.hypot(bx - ax, bz - az), dx = (bx - ax) / len, dz = (bz - az) / len, nx = -dz, nz = dx
    const P = (s: number) => [ax + dx * s, az + dz * s] as const
    const N = Math.ceil((len + 4) / 0.2), samples = Array.from({ length: N + 1 }, (_, k) => -2 + (k / N) * (len + 4))
    const first = samples.findIndex(s => own(...P(s))), last = samples.length - 1 - [...samples].reverse().findIndex(s => own(...P(s)))
    if (first < 0) continue
    const edgeAt = (inS: number, outS: number) => {
      for (let k = 0; k < 14; k++) {
        const mid = (inS + outS) / 2
        if (own(...P(mid))) inS = mid
        else outS = mid
      }
      return inS
    }
    const s0 = edgeAt(samples[first], samples[Math.max(0, first - 1)]), s1 = edgeAt(samples[last], samples[Math.min(N, last + 1)])
    const ring = (s: number, grow = 0) => {
      const [x, z] = P(s), y = height(t, x, z)
      return prof.map(([u, v]) => V(x + nx * u * (1 + grow / hw), y + v + (v > 0 ? grow : 0), z + nz * u * (1 + grow / hw)))
    }
    const stations = [s0]
    for (let s = s0 + 0.5; s < s1 - 0.25; s += 0.5) stations.push(s)
    stations.push(s1)
    for (let i = 1; i < stations.length; i++) {
      const A = ring(stations[i - 1]), B = ring(stations[i])
      for (let k = 1; k < A.length; k++) pushQuad(glassP, A[k - 1], B[k - 1], B[k], A[k])
      const [x0, z0] = P(stations[i - 1]), [x1, z1] = P(stations[i]), y0 = height(t, x0, z0) + 0.035, y1 = height(t, x1, z1) + 0.035
      const c = [V(x0 - nx * hw, y0, z0 - nz * hw), V(x1 - nx * hw, y1, z1 - nz * hw), V(x1 + nx * hw, y1, z1 + nz * hw), V(x0 + nx * hw, y0, z0 + nz * hw)]
      pushQuad(deckP, c[0], c[1], c[2], c[3])
      deckUV.push(-hw, stations[i - 1], -hw, stations[i], hw, stations[i], -hw, stations[i - 1], hw, stations[i], hw, stations[i - 1])
      for (const side of [-1, 1]) {
        const o = side * (hw - 0.14)
        pushQuad(stripP, V(x0 + nx * (o - 0.03), y0 + 0.01, z0 + nz * (o - 0.03)), V(x1 + nx * (o - 0.03), y1 + 0.01, z1 + nz * (o - 0.03)), V(x1 + nx * (o + 0.03), y1 + 0.01, z1 + nz * (o + 0.03)), V(x0 + nx * (o + 0.03), y0 + 0.01, z0 + nz * (o + 0.03)))
      }
    }
    const rib = (s: number, w: number, grow: number) => {
      const r = ring(s, grow)
      for (let k = 1; k < r.length; k++) strut(ribs, r[k - 1], r[k], w, w)
    }
    for (let s = s0 + 2.5; s < s1 - 1.5; s += 2.5) rib(s, 0.09, 0.04)
    // the mouths: a collar, and over it, facing into the room, a sign for the room at the other end
    const ends = [[s0, -1], [s1, 1]] as const
    for (const [s, dir] of ends) {
      rib(s, 0.26, 0.12)
      const [x, z] = P(s - dir * 0.15)
      const there = at(...(P(ends[dir < 0 ? 1 : 0][0] - dir * 0.8).map(Math.floor) as [number, number])) // past the far end
      const here = at(...(P(s + dir * 0.8).map(Math.floor) as [number, number]))
      if (!there?.name || !here?.name || here.name === 'Hall') continue
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.42), new THREE.MeshBasicMaterial({ map: plate(there.name.toUpperCase(), '#' + there.color.toString(16).padStart(6, '0')), color: new THREE.Color(1.1, 1.1, 1.1) }))
      sign.position.set(x + dx * dir * 0.45, height(t, x, z) + 2.62, z + dz * dir * 0.45)
      sign.rotation.y = Math.atan2(dx * dir, dz * dir)
      group.add(sign)
    }
  }
  const tri = (p: number[], uv?: number[]) => {
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3))
    if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    g.computeVertexNormals()
    return g
  }
  group.add(new THREE.Mesh(tri(glassP), glass), new THREE.Mesh(tri(deckP, deckUV), deck), new THREE.Mesh(tri(stripP), lit(0xa8e0ff, 1.5)))
  if (ribs.length) group.add(new THREE.Mesh(mergeGeometries(ribs.map(flat)), steel))

  // ---- Outside: berms, path lights, boulders ----------------------------------------------------------------------------
  // Path lights on short posts along every outdoor edge, blinking slowly in turn; boulders on the berms and out on the
  // plain, standing on the relief.
  const posts: List = [], beacons: List = [], boulders: List = []
  for (const e of edges) {
    if (e.area.zone !== 'vacuum' || e.out > Math.max(e.ya, e.yb) + 1) continue // not along cliff feet
    const x = (e.a[0] + e.b[0]) / 2 - e.n[0] * 0.35, z = (e.a[1] + e.b[1]) / 2 - e.n[1] * 0.35, y = (e.ya + e.yb) / 2
    if (Math.random() < 0.16) posts.push({ p: V(x, y, z) }), beacons.push({ p: V(x, y + 1.05, z), c: new THREE.Color(Math.random() < 0.7 ? 0xffb040 : 0x50ff9a).multiplyScalar(2) })
    if (Math.random() < 0.28) {
      const d = rand(0.9, 3), bx = x - e.n[0] * d, bz = z - e.n[1] * d
      boulders.push({ p: V(bx, groundAt(bx, bz), bz), s: V(1, rand(0.45, 0.8), 1).multiplyScalar(rand(0.25, 0.7)), r: rand(0, 6) })
    }
  }
  const open = (x: number, z: number) => !cell(Math.floor(x), Math.floor(z)) || cell(Math.floor(x), Math.floor(z))!.kind === 'land' // regolith, no path or pad
  for (let i = 0; i < 700; i++) {
    const x = rand(-margin, W + margin), z = rand(-margin, D + margin)
    if (!open(x, z)) continue
    const s = rand(0, 1) ** 4 * 2.6 + 0.15
    boulders.push({ p: V(x, groundAt(x, z) - s * 0.2, z), s: V(1, rand(0.5, 0.9), 1).multiplyScalar(s), r: rand(0, 6) })
  }
  // Pebbles and cobbles strewn over the open ground round the base (the paths and pads are swept), too small to throw
  // a shadow worth drawing.
  const pebbles: List = []
  for (let i = 0; i < 7000; i++) {
    const x = rand(-14, W + 14), z = rand(-14, D + 14)
    if (!open(x, z)) continue
    const s = rand(0, 1) ** 3 * 0.2 + 0.035
    pebbles.push({ p: V(x, groundAt(x, z) - s * 0.2, z), s: V(1, rand(0.45, 0.8), 1).multiplyScalar(s), r: rand(0, 6) })
  }
  // A rock: a lumpy icosphere cut by a few planes into the flat faces of broken stone, its underside sunk flat into the
  // dust. Moved by position only, so the copies of a vertex on its faces stay together.
  const rockShape = (seed: number, detail: number) => {
    const r = seeded(seed)
    const g = new THREE.IcosahedronGeometry(1, detail)
    const p = g.attributes.position, v = new THREE.Vector3()
    const cuts = Array.from({ length: 5 }, () => [V(r() * 2 - 1, r() * 1.4 - 0.4, r() * 2 - 1).normalize(), 0.55 + r() * 0.3] as const)
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i)
      v.multiplyScalar(1 + 0.2 * Math.sin(v.x * 3.1 + seed) * Math.sin(v.y * 2.7 + seed * 1.7) * Math.sin(v.z * 3.3 + seed * 2.3))
      for (const [n, d] of cuts) v.addScaledVector(n, -Math.max(0, v.dot(n) - d))
      p.setXYZ(i, v.x, Math.max(v.y, -0.35), v.z)
    }
    g.computeVertexNormals()
    return g
  }
  const rockMat = new THREE.MeshStandardMaterial({ map: rockTex, color: 0xb0aca4, roughness: 1, flatShading: true })
  const pebbleMesh = instances(rockShape(7, 0), rockMat, pebbles)
  pebbleMesh.userData.noShadow = true
  const beaconMesh = instances(new THREE.SphereGeometry(0.06, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), beacons)
  group.add(
    instances(new THREE.CylinderGeometry(0.035, 0.05, 1, 6).translate(0, 0.5, 0), steel, posts),
    beaconMesh,
    ...[3, 11, 29].map((seed, k) => instances(rockShape(seed, 1), rockMat, boulders.filter((_, i) => i % 3 === k))), // three shapes: no two neighbours alike
    pebbleMesh,
  )

  // ---- Props along the walls ------------------------------------------------------------------------------------------
  type Put = ReturnType<typeof props.at>
  const SCREENS = ['#5ac8ff', '#5aff9a', '#ffb050', '#c08aff'].map(c => lit(new THREE.Color(c).getHex(), 1))
  const crossTex = canvasTexture(64, 128, g => {
    g.fillStyle = '#e4e8ec'
    g.fillRect(0, 0, 64, 128)
    g.fillStyle = '#e04a5a'
    g.fillRect(26, 30, 12, 36), g.fillRect(14, 42, 36, 12)
  })
  const cargoTex = canvasTexture(128, 128, g => {
    g.fillStyle = '#dfe2e6'
    g.fillRect(0, 0, 128, 128)
    g.fillStyle = '#e0782a'
    g.fillRect(0, 96, 128, 14)
    g.fillStyle = '#5a6068'
    g.font = 'bold 20px system-ui, sans-serif'
    g.fillText('SELENE', 12, 34)
    g.font = '13px ui-monospace, monospace'
    g.fillText(`CARGO ${(Math.random() * 900 + 100) | 0}`, 12, 56)
  })
  const bag = new THREE.MeshStandardMaterial({ color: 0x8c8880, roughness: 1, flatShading: true })
  // Greens, as the jungle's ferns are drawn (painted.ts): a rosette of small fronds, light at the tips, each plant its
  // own green; one in five a red lettuce. In the racks here and the greenhouse's towers.
  const greens = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide, emissive: 0x08200a })
  const lettuce = () => (Math.random() < 0.2 ? new THREE.Color().setHSL(rand(0.95, 1), 0.45, rand(0.25, 0.32)) : new THREE.Color().setHSL(rand(0.26, 0.33), rand(0.55, 0.75), rand(0.3, 0.45)))
  const rosette = () => frondGeo(9, 0.34, 0.36, 0.26, 4)
  const KIT: Record<string, (put: Put, r: number, soft: Put) => void> = {
    pod(put, r) {
      // a crew quarter: astronauts sleep standing, zipped into a bag on the wall
      put(white, box(1, 0.1, 0.85), 0, 2.15, 0.05)
      for (const x of [-0.47, 0.47]) put(white, box(0.06, 2.2, 0.85), x, 0, 0.05)
      put(white, box(1, 2.2, 0.06), 0, 0, 0.45)
      put(new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(r, 0.45, 0.42), roughness: 0.9 }), new THREE.CapsuleGeometry(0.24, 1.2, 4, 8).translate(0, 1.05, 0.25))
      put(lit(0xffe2b0, 1.4), box(0.3, 0.04, 0.12), 0, 2.08, 0.3)
      put(SCREENS[(r * 4) | 0], box(0.32, 0.22, 0.02), 0.28, 1.4, 0.4)
    },
    locker(put, r) {
      put(white, box(0.9, 2.05, 0.55), 0, 0, 0.12)
      put(SCREENS[(r * 4) | 0], box(0.06, 1.6, 0.01), -0.3, 0.2, -0.16)
      put(dark, box(0.05, 0.3, 0.04), 0.3, 1, -0.17)
    },
    planter(put, _r, soft) {
      // a hydroponic rack: three trays of greens under magenta grow lights
      for (const y of [0.35, 1.05, 1.75]) {
        put(white, box(0.95, 0.08, 0.5), 0, y, 0.15)
        for (const x of [-0.3, 0, 0.3]) {
          const g = rosette().scale(1, rand(0.85, 1.15), 1).rotateY(rand(0, 6)), c = g.attributes.color as THREE.BufferAttribute, k = lettuce()
          for (let i = 0; i < c.count; i++) c.setXYZ(i, c.getX(i) * k.r, c.getY(i) * k.g, c.getZ(i) * k.b)
          soft(greens, g, x, y + 0.08, 0.15)
        }
        put(lit(0xff4ad8, 1.5), box(0.85, 0.03, 0.05), 0, y + 0.62, 0.15)
      }
      for (const x of [-0.46, 0.46]) put(dark, box(0.04, 2.35, 0.5), x, 0, 0.15)
    },
    tank(put, r) {
      put(steel, cyl(0.42, 0.35, 16))
      put(holo(r > 0.5 ? 0x40ff90 : 0x40d0ff, 0.55), cyl(0.34, 1.4, 16), 0, 0.35)
      put(steel, cyl(0.42, 0.12, 16), 0, 1.75)
    },
    bench(put, r) {
      put(white, box(1, 0.9, 0.6))
      for (const x of [-0.3, -0.15, 0, 0.15]) put(holo(r > 0.5 ? 0x5aff9a : 0x5ac8ff, 0.8), cyl(0.03, 0.18, 6), x, 0.9, -0.1)
      put(dark, cyl(0.06, 0.45, 8), 0.32, 0.9, 0.05) // a microscope
      put(dark, box(0.22, 0.05, 0.22), 0.32, 0.9, 0.05)
    },
    rack(put) {
      put(dark, box(0.8, 2.1, 0.8))
      for (let y = 0.25; y < 2; y += 0.22) put(SCREENS[(y * 7) & 3], box(0.6, 0.02, 0.01), 0, y, -0.41)
    },
    cabinet(put) {
      put(new THREE.MeshStandardMaterial({ map: crossTex, roughness: 0.4 }), box(0.9, 1.7, 0.5), 0, 0, 0.15)
    },
    pipes(put) {
      for (const x of [-0.3, 0, 0.3]) put(steel, cyl(0.12, 3), x, 0, 0.3)
      put(lit(0xffb020, 1.2), new THREE.TorusGeometry(0.2, 0.03, 6, 16), 0, 1.3, 0.12)
    },
    cylinders(put, r) {
      for (const [x, c] of [[-0.3, 0x3a8a50], [0, 0xd8dde4], [0.3, r > 0.5 ? 0x3a8a50 : 0x3a5aa8]] as const) {
        put(new THREE.MeshStandardMaterial({ color: c, roughness: 0.4, metalness: 0.3 }), cyl(0.13, 1.25, 10), x, 0, 0.2)
        put(steel, cyl(0.05, 0.15, 6), x, 1.25, 0.2)
      }
    },
    desk(put, r) {
      put(white, box(1, 0.76, 0.6))
      put(SCREENS[(r * 4) | 0], box(0.55, 0.34, 0.03), -0.18, 0.88, 0.12)
      put(SCREENS[((r * 4) | 0) ^ 1], box(0.4, 0.3, 0.03).rotateY(0.3), 0.3, 0.86, 0.1)
    },
    cargo(put, r) {
      const s = 0.95 + r * 0.25
      put(new THREE.MeshStandardMaterial({ map: cargoTex, roughness: 0.6 }), box(s * 1.2, s, s))
      if (r > 0.6) put(new THREE.MeshStandardMaterial({ map: cargoTex, roughness: 0.6 }), box(0.8, 0.7, 0.7).rotateY(0.3), 0, s)
    },
    bags(put, r) {
      // sandbags of regolith: radiation shielding, waiting to be piled
      for (const [x, y, z] of [[-0.3, 0, 0], [0.3, 0, 0], [0, 0.26, 0], ...(r > 0.5 ? [[0, 0, -0.5]] : [])]) put(bag, new THREE.CapsuleGeometry(0.17, 0.42, 3, 8).rotateZ(Math.PI / 2).scale(1, 0.75, 1).translate(0, 0.13, 0), x, y, z + 0.1)
    },
  }
  // Kept clear of the tunnel mouths: a locker or a rack beside one narrows it to a corner you snag on, walking in.
  const mouth = (x: number, z: number) => {
    for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) if (at(Math.floor(x) + dx, Math.floor(z) + dz)?.name === 'Hall') return true
    return false
  }
  for (const { x, z, area, wall } of spots) {
    if (mouth(x, z)) continue
    const kit = ROOMS[area.name]?.kit ?? ['cargo']
    if (kit.length) KIT[kit[(rng() * kit.length) | 0]](props.at(x, z, wall), rng(), decor.at(x, z, wall))
  }

  // ---- Airlocks: suit racks and the outer doors ------------------------------------------------------------------------
  // Racks of space suits along the closed walls (aim at one to suit up: main.ts), and on the side that opens onto the
  // regolith a pair of sliding doors that part for you once you're suited, a red or green lamp over them.
  const suitBody = new THREE.MeshStandardMaterial({ color: 0xeef0f2, roughness: 0.8 })
  const visorMat = new THREE.MeshStandardMaterial({ color: 0xd8a640, metalness: 1, roughness: 0.2, envMap: backdrop, envMapIntensity: 3, emissive: 0x2a1a04 })
  const doorMat = new THREE.MeshStandardMaterial({ color: 0xb4b8c0, roughness: 0.45, metalness: 0.3, map: canvasTexture(128, 256, g => {
    g.fillStyle = '#c9ced5'
    g.fillRect(0, 0, 128, 256)
    g.fillStyle = '#9aa1aa'
    g.fillRect(0, 0, 128, 4), g.fillRect(0, 0, 4, 256), g.fillRect(124, 0, 4, 256)
    g.fillRect(14, 120, 100, 2)
    g.fillStyle = '#16181c'
    g.fillRect(0, 212, 128, 44)
    g.fillStyle = '#e0b020'
    for (let i = -48; i < 128; i += 26) g.beginPath(), g.moveTo(i, 256), g.lineTo(i + 13, 256), g.lineTo(i + 35, 212), g.lineTo(i + 22, 212), g.fill()
    g.fillStyle = '#5a6068'
    g.beginPath(), g.arc(64, 62, 22, 0, Math.PI * 2), g.fill()
    g.fillStyle = '#0c1420'
    g.beginPath(), g.arc(64, 62, 17, 0, Math.PI * 2), g.fill()
    g.fillStyle = '#e0782a'
    g.fillRect(4, 150, 120, 8)
  }) })
  const doors: { l: THREE.Mesh; r: THREE.Mesh; lamp: THREE.Mesh; x: number; z: number; y: number; ax: number; az: number; span: number; open: number }[] = []
  for (const a of mainRects(m).filter(a => a.zone === 'lock' && !a.oval)) {
    const y = a.y
    for (const [dx, dz] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
      // along this side, the cells just outside: which are the regolith (a door), whether any are floor at all
      const cells: number[] = []
      let open = false
      const n = dx ? a.d : a.w
      for (let k = 0; k < n; k++) {
        const ox = dx ? (dx < 0 ? a.x - 1 : a.x + a.w) : a.x + k, oz = dz ? (dz < 0 ? a.z - 1 : a.z + a.d) : a.z + k
        const o = at(ox, oz)
        if (o) open = true
        if (o?.zone === 'vacuum') cells.push(k)
      }
      const along = (k: number) => (dx ? [dx < 0 ? a.x : a.x + a.w, a.z + k] : [a.x + k, dz < 0 ? a.z : a.z + a.d]) as [number, number]
      const tx = dx ? 0 : 1, tz = dx ? 1 : 0 // along the wall
      if (cells.length) {
        const [x0, z0] = along(Math.min(...cells)), [x1, z1] = along(Math.max(...cells) + 1)
        const span = Math.hypot(x1 - x0, z1 - z0), x = (x0 + x1) / 2, z = (z0 + z1) / 2
        const turn = dx ? Math.PI / 2 : 0
        for (const s of [-1, 1]) put(steel, box(0.3, WALL_H, 0.4).rotateY(turn).translate(x + tx * s * (span / 2 + 0.15), y, z + tz * s * (span / 2 + 0.15))) // the jambs: not solid, or sliding along the wall you'd catch on them (the seal is what shuts the doorway)
        put(steel, new THREE.BoxGeometry(span + 0.9, 0.35, 0.42).rotateY(turn).translate(x, y + WALL_H - 0.17, z))
        const leaf = (s: number) => {
          const d = new THREE.Mesh(new THREE.BoxGeometry(span / 2, WALL_H - 0.4, 0.1).rotateY(turn), doorMat)
          d.userData.noShadow = true // it slides
          d.position.set(x + (tx * s * span) / 4, y + (WALL_H - 0.4) / 2, z + (tz * s * span) / 4)
          group.add(d)
          return d
        }
        const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), new THREE.MeshBasicMaterial({ color: glow(0xff3040, 2) }))
        lamp.position.set(x + tx * (span / 2 + 0.15) - dx * 0.25, y + 2.1, z + tz * (span / 2 + 0.15) - dz * 0.25) // on the jamb
        group.add(lamp)
        doors.push({ l: leaf(-1), r: leaf(1), lamp, x, z, y, ax: tx, az: tz, span, open: 0 })
        const warn = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.5), new THREE.MeshBasicMaterial({ map: plate('VACUUM BEYOND', '#ff4050', 512, 112, 'SUIT UP AT THE RACK'), color: new THREE.Color(1.05, 1.05, 1.05) }))
        warn.position.set(x - dx * 0.25, y + 2.45, z - dz * 0.25)
        warn.rotation.y = Math.atan2(-dx, -dz)
        group.add(warn)
        const name = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.4), new THREE.MeshBasicMaterial({ map: plate(a.name.toUpperCase(), '#e8eef8'), color: new THREE.Color(1.1, 1.1, 1.1) }))
        name.position.set(x + dx * 0.24, y + WALL_H + 0.25, z + dz * 0.24)
        name.rotation.y = Math.atan2(dx, dz)
        group.add(name)
        // hazard chevrons on the floor at the threshold, inside
        const chev = new THREE.Mesh(new THREE.PlaneGeometry(span, 0.6).rotateX(-Math.PI / 2).rotateY(turn), new THREE.MeshStandardMaterial({ map: canvasTexture(256, 64, g => {
          g.fillStyle = '#16181c'
          g.fillRect(0, 0, 256, 64)
          g.fillStyle = '#e0b020'
          for (let i = -64; i < 256; i += 40) g.beginPath(), g.moveTo(i, 64), g.lineTo(i + 20, 64), g.lineTo(i + 44, 0), g.lineTo(i + 24, 0), g.fill()
        }), roughness: 0.7 }))
        chev.position.set(x - dx * 0.4, y + 0.012, z - dz * 0.4)
        group.add(chev)
      } else if (!open) {
        // a closed wall: the suit rack
        const k = n / 2, [x, z] = along(k), wx = x - dx * 0.4, wz = z - dz * 0.4
        const rack = new THREE.Group()
        const parts: [THREE.Material, THREE.BufferGeometry][] = [[steel, box(2.6, 0.08, 0.5).translate(0, 2.3, 0)], [dark, box(2.6, 0.12, 0.55)]]
        for (const s of [-0.75, 0.75]) {
          parts.push([suitBody, new THREE.CapsuleGeometry(0.26, 0.7, 4, 10).translate(s, 1.15, 0)], [suitBody, new THREE.SphereGeometry(0.24, 14, 10).translate(s, 1.86, 0)])
          parts.push([visorMat, new THREE.SphereGeometry(0.245, 14, 8, Math.PI * 1.5 - 1, 2, 0.75, 1.05).translate(s, 1.86, 0)], [suitBody, box(0.5, 0.62, 0.22).translate(s, 1.1, 0.24)], [dark, box(0.12, 0.12, 0.02).translate(s - 0.06, 1.3, -0.27)])
          for (const sx of [-0.34, 0.34]) parts.push([suitBody, new THREE.CapsuleGeometry(0.09, 0.55, 3, 8).translate(s + sx, 1.05, 0)])
          for (const sx of [-0.12, 0.12]) parts.push([suitBody, new THREE.CapsuleGeometry(0.11, 0.55, 3, 8).translate(s + sx, 0.45, 0)])
          parts.push([lit(0x50ff9a, 1.5), box(0.08, 0.08, 0.02).translate(s, 2.12, -0.26)])
        }
        for (const [mat, geo] of parts) {
          const mesh = new THREE.Mesh(geo, mat)
          mesh.userData.suit = true // aim at it to put a suit on, or hang yours back
          rack.add(mesh)
        }
        rack.position.set(wx, y, wz)
        rack.rotation.y = Math.atan2(dx, dz)
        colliders.add(rack)
      }
    }
  }

  // ---- Landmarks ------------------------------------------------------------------------------------------------------
  // The hub: under the geodesic dome, a hologram of the Moon turning over the meeting table, the base marked on it.
  const hub = room('Hub'), [HX, HZ] = centre(hub)
  const globe = new THREE.Group()
  globe.userData.noShadow = true // it turns
  {
    const lines: number[] = []
    const R = 0.75
    for (let k = 0; k < 12; k++)
      for (let i = 0; i < 24; i++) {
        const a = (k / 12) * Math.PI, t0 = (i / 24) * Math.PI * 2, t1 = ((i + 1) / 24) * Math.PI * 2
        lines.push(R * Math.sin(t0) * Math.cos(a), R * Math.cos(t0), R * Math.sin(t0) * Math.sin(a), R * Math.sin(t1) * Math.cos(a), R * Math.cos(t1), R * Math.sin(t1) * Math.sin(a))
      }
    for (const lat of [-0.6, -0.3, 0, 0.3, 0.6])
      for (let i = 0; i < 32; i++) {
        const r = R * Math.cos(lat), t0 = (i / 32) * Math.PI * 2, t1 = ((i + 1) / 32) * Math.PI * 2
        lines.push(r * Math.cos(t0), R * Math.sin(lat), r * Math.sin(t0), r * Math.cos(t1), R * Math.sin(lat), r * Math.sin(t1))
      }
    globe.add(
      new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(lines, 3)), new THREE.LineBasicMaterial({ color: glow(0x7ad8ff, 1.1), transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false })),
      new THREE.Mesh(new THREE.SphereGeometry(R * 0.97, 32, 20), holo(0x2a6a9a, 0.18)),
      new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6).translate(0, -R, 0), lit(0xff5050, 2.5)), // you are here: the south pole
      new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.006, 4, 64).rotateX(1.2), holo(0x7ad8ff, 0.5)),
    )
    globe.position.set(HX, hub.y + 2.25, HZ)
    group.add(globe, new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.55, 1.2, 24, 1, true).translate(HX, hub.y + 1.45, HZ), holo(0x7ad8ff, 0.07)))
    // the station's mark inlaid in the floor round the table
    const inlay = new THREE.Mesh(new THREE.PlaneGeometry(7, 7).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ transparent: true, roughness: 0.2, metalness: 0.5, map: canvasTexture(512, 512, g => {
      g.translate(256, 256)
      g.strokeStyle = '#a8b8d0'
      g.globalAlpha = 0.55
      for (const [r, w] of [[250, 3], [236, 1], [150, 2]]) (g.lineWidth = w), g.beginPath(), g.arc(0, 0, r, 0, Math.PI * 2), g.stroke()
      g.fillStyle = '#c8d4e8'
      g.font = '600 26px system-ui, sans-serif'
      g.textAlign = 'center'
      const text = 'SELENE STATION  ·  89.9° S  ·  SHACKLETON RIM  ·  '
      for (let i = 0; i < text.length; i++) {
        g.save()
        g.rotate((i / text.length) * Math.PI * 2)
        g.fillText(text[i], 0, -200)
        g.restore()
      }
    }) }))
    inlay.position.set(HX, hub.y + 0.012, HZ)
    group.add(inlay)
  }

  // Terra Dorm: a glowing Earth for a lamp over the common table. Polaris: an aquarium of glowing fish (they came up as
  // an experiment and stayed). Nova: a curved couch round a low table, a lava lamp of a nebula.
  const fish: { mesh: THREE.InstancedMesh; x: number; z: number; y: number } [] = []
  {
    const t = room('Terra Dorm'), [x, z] = centre(t)
    solid(white, cyl(0.7, 0.75, 24).translate(x, t.y, z))
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.38, 48, 32), earthMat)
    lamp.position.set(x, t.y + 2.25, z)
    group.add(lamp)
    put(steel, cyl(0.01, 0.6, 4).translate(x, t.y + 2.6, z))
    const p = room('Polaris Dorm'), [px2, pz] = centre(p)
    solid(steel, cyl(0.85, 0.3, 32).translate(px2, p.y, pz))
    put(holo(0x2a7aff, 0.22), cyl(0.75, 1.9, 32).translate(px2, p.y + 0.3, pz))
    put(steel, cyl(0.85, 0.12, 32).translate(px2, p.y + 2.2, pz))
    const school = new THREE.InstancedMesh(new THREE.ConeGeometry(0.035, 0.13, 5).rotateZ(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: glow(0xffb060, 1.6) }), 14)
    group.add(school)
    fish.push({ mesh: school, x: px2, z: pz, y: p.y + 1.2 })
    const n = room('Nova Dorm'), [nx, nz] = centre(n)
    solid(new THREE.MeshStandardMaterial({ color: 0x5a3a7a, roughness: 0.9 }), new THREE.TorusGeometry(1.6, 0.32, 8, 32, Math.PI * 1.2).rotateX(Math.PI / 2).rotateY(0.6 * Math.PI).translate(nx, n.y + 0.32, nz))
    solid(white, cyl(0.5, 0.4, 20).translate(nx, n.y, nz))
    put(holo(0xc078ff, 0.7), new THREE.SphereGeometry(0.16, 16, 12).translate(nx, n.y + 0.62, nz))
  }

  // Comms: a wall of screens (Earth, the link, the base) and outside, the big dish pointing home.
  {
    const c = room('Comms'), [cx, cz] = centre(c)
    const screen = (draw: (g: CanvasRenderingContext2D) => void) => new THREE.MeshBasicMaterial({ map: canvasTexture(256, 160, draw), color: new THREE.Color(1.05, 1.05, 1.05) })
    const faces = [
      screen(g => {
        g.fillStyle = '#02040a'
        g.fillRect(0, 0, 256, 160)
        const e = g.createRadialGradient(118, 74, 4, 128, 80, 56)
        e.addColorStop(0, '#9fd0ff'), e.addColorStop(0.6, '#2a6ab0'), e.addColorStop(1, '#0a1a30')
        g.fillStyle = e
        g.beginPath(), g.arc(128, 80, 54, 0, Math.PI * 2), g.fill()
        g.fillStyle = '#7ad8ff'
        g.font = '12px ui-monospace, monospace'
        g.fillText('EARTH  384 400 km  1.28 s', 12, 152)
      }),
      screen(g => {
        g.fillStyle = '#04100c'
        g.fillRect(0, 0, 256, 160)
        g.strokeStyle = '#5aff9a'
        g.lineWidth = 2
        for (let k = 0; k < 3; k++) {
          g.beginPath()
          for (let x = 0; x < 256; x += 4) g.lineTo(x, 30 + k * 45 + Math.sin(x * 0.05 + k) * 12 + rand(-4, 4))
          g.stroke()
        }
      }),
      screen(g => {
        g.fillStyle = '#0a0812'
        g.fillRect(0, 0, 256, 160)
        g.fillStyle = '#ffb050'
        g.font = 'bold 18px system-ui, sans-serif'
        g.fillText('UPLINK', 16, 36)
        g.font = '12px ui-monospace, monospace'
        for (let i = 0; i < 6; i++) g.fillText(`${['DSN', 'RELAY', 'LASER', 'S-BAND', 'KA', 'TLM'][i]}  ${(rand(0.6, 1) * 100).toFixed(1)}%`, 16, 64 + i * 15)
      }),
    ]
    faces.forEach((f, i) => {
      const s = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.82), f)
      s.position.set(cx - 5.2 + 0.02, c.y + 1.75, cz - 1.4 + i * 1.4)
      s.rotation.y = Math.PI / 2
      group.add(s)
      solid(dark, box(0.12, 0.95, 1.4).translate(cx - 5.27, c.y + 1.3, cz - 1.4 + i * 1.4))
    })
    solid(dark, box(0.3, 1.3, 4.3).translate(cx - 5.35, c.y, cz))
    // the dish, out on the regolith north-east of comms, looking at Earth
    const dish = new THREE.Group()
    dish.add(
      new THREE.Mesh(new THREE.SphereGeometry(3.2, 32, 8, 0, Math.PI * 2, 0, 0.62).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xdfe2e6, roughness: 0.5, metalness: 0.3, side: THREE.DoubleSide })),
      new THREE.Mesh(cyl(0.12, 2.6, 8).rotateX(-Math.PI / 2).translate(0, 0, -0.1), steel),
      new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8).translate(0, 0, -2.7), lit(0xff4040, 1.5)),
    )
    const dx = 72, dz = 33, gy = groundAt(dx, dz)
    dish.position.set(dx, gy + 4.6, dz)
    dish.lookAt(dish.position.clone().sub(EARTH))
    group.add(dish, new THREE.Mesh(cyl(0.35, 4.6, 10).translate(dx, gy, dz), steel))
  }

  // Greenhouse: hydroponic towers round a little lemon tree (the only tree on the Moon), a ring of magenta grow lights.
  // Grown as the jungle's are: a crown of leaf dabs (painted.ts) on a barked trunk, ferns in its bed, greens bursting
  // in the towers' pockets. The station's fans stir the leaves a little.
  const growRing = new THREE.Mesh()
  const fans = { value: 0 }
  {
    const gh = room('Greenhouse'), [gx, gz] = centre(gh), bed = gh.y + 0.55
    solid(white, cyl(1.15, 0.55, 28).translate(gx, gh.y, gz))
    put(new THREE.MeshStandardMaterial({ color: 0x2e2218, roughness: 1 }), cyl(1.07, 0.02, 28).translate(gx, bed, gz)) // soil
    // The tree: a trunk flaring at its foot, two boughs reaching out to lower crowns, lemons hanging under the leaves.
    const trunk = new THREE.CylinderGeometry(0.2, 0.38, 1, 9, 4).translate(0, 0.5, 0)
    const tp = trunk.attributes.position
    for (let i = 0; i < tp.count; i++) if (tp.getY(i) < 0.01) tp.setXYZ(i, tp.getX(i) * 1.5, tp.getY(i), tp.getZ(i) * 1.5)
    trunk.computeVertexNormals()
    const limb = new THREE.CylinderGeometry(0.05, 0.1, Math.SQRT2, 6).translate(0, Math.SQRT2 / 2, 0).rotateZ(-Math.PI / 4) // 1 m out, 1 m up
    const bark = new THREE.MeshStandardMaterial({ map: barkTexture(), roughness: 1 })
    const green = (l: number) => new THREE.Color().setHSL(rand(0.3, 0.34), rand(0.6, 0.75), l * rand(0.85, 1.15)) // hardly any red in it: under the magenta lights a yellower green turns salmon
    const t = 2.35, k = 1.25
    const crowns: List = [{ p: V(gx, bed + t, gz), s: V(1, 0.75, 1).multiplyScalar(k), r: rand(0, 6), c: green(0.3) }], limbs: List = []
    for (const a of [0.7, 3.6]) {
      const d = k * 0.6, high = bed + t * rand(0.62, 0.72)
      crowns.push({ p: V(gx + Math.cos(a) * d, high, gz + Math.sin(a) * d), s: V(1, 0.65, 1).multiplyScalar(k * rand(0.5, 0.6)), r: rand(0, 6), c: green(0.28) })
      limbs.push({ p: V(gx, high - d, gz), s: V(d, d, d), r: -a })
    }
    const lemons: List = []
    for (const { p, s = UP } of crowns)
      for (let i = 0; i < 6; i++) {
        const a = rand(0, Math.PI * 2), r = s.x * rand(0.55, 0.75)
        lemons.push({ p: V(p.x + Math.cos(a) * r, p.y - s.y * rand(0.1, 0.45), p.z + Math.sin(a) * r), s: V(1, 1.3, 1).multiplyScalar(rand(0.85, 1.15)), r: rand(0, 6) })
      }
    const dabs = dabMaterial(fans, SUN, new THREE.Color(0, 0, 0)) // no sun to shine through them
    dabs.material.emissive.setHex(0x061a08) // a little of the grow lights' green, under the magenta
    const crown = instances(dabCrown([[0, 0.15, 0, 0.85], [0.7, -0.1, 0.25, 0.6], [-0.55, -0.05, -0.45, 0.62], [-0.2, -0.2, 0.65, 0.5], [0.3, 0.45, -0.35, 0.5]], 90), dabs.material, crowns)
    crown.customDepthMaterial = dabs.depth
    group.add(
      instances(trunk, bark, [{ p: V(gx, bed, gz), s: V(0.5, t, 0.5), r: rand(0, 6) }]),
      instances(limb, bark, limbs),
      crown,
      instances(new THREE.SphereGeometry(0.05, 8, 6), new THREE.MeshStandardMaterial({ color: 0xf0c41c, roughness: 0.45, emissive: 0x3a2a00 }), lemons),
    )
    // ferns round its foot, and the towers' greens: a bush of leaf dabs in every pocket, each its own
    const ferns: List = [], pockets: List = []
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + rand(-0.2, 0.2), r = rand(0.55, 0.85)
      ferns.push({ p: V(gx + Math.cos(a) * r, bed + 0.01, gz + Math.sin(a) * r), s: V(1, rand(0.8, 1.2), 1).multiplyScalar(rand(0.55, 0.75)), r: rand(0, 6), c: green(0.36) })
    }
    for (const deg of [35, 70, 110, 145, 215, 325]) {
      const a = (deg * Math.PI) / 180, x = gx + Math.cos(a) * 5.5, z = gz + Math.sin(a) * 3.8
      solid(white, cyl(0.28, 2.5, 12).translate(x, gh.y, z))
      for (let y = 0.4; y < 2.4; y += 0.32)
        for (let j = 0; j < 4; j++) {
          const b = j * 1.57 + y * 3
          put(dark, cyl(0.07, 0.06, 8).translate(x + Math.cos(b) * 0.29, gh.y + y - 0.04, z + Math.sin(b) * 0.29)) // the pocket's cup
          pockets.push({ p: V(x + Math.cos(b) * 0.36, gh.y + y + 0.06, z + Math.sin(b) * 0.36), s: V(1, 0.8, 1).multiplyScalar(rand(0.2, 0.26)), r: rand(0, 6), c: lettuce() })
        }
      put(lit(0xff4ad8, 1.8), cyl(0.03, 2.4, 6).translate(x, gh.y, z - 0.3))
    }
    const bushes = instances(dabCrown([[0, 0, 0, 0.72], [0.5, -0.12, 0.3, 0.5], [-0.45, -0.15, 0.1, 0.45]], 24), dabs.material, pockets)
    bushes.customDepthMaterial = dabs.depth
    group.add(instances(frondGeo(7, 0.75, 0.55, 0.75), greens, ferns), bushes)
    growRing.geometry = new THREE.TorusGeometry(1, 0.035, 6, 80).rotateX(Math.PI / 2).scale(gh.w / 2 - 1.5, 1, gh.d / 2 - 1.5)
    growRing.material = new THREE.MeshBasicMaterial({ color: glow(0xff4ad8, 2) })
    growRing.position.set(gx, gh.y + 3.35, gz)
    group.add(growRing)
  }

  // Biolab: a column of glowing culture with bubbles rising, and a hologram of a tardigrade (they survive vacuum; we're
  // finding out how) turning over its projector.
  const bubbles: number[][] = []
  const bubbleGeo = new THREE.BufferGeometry()
  const tardigrade = new THREE.Group()
  tardigrade.userData.noShadow = true
  {
    const b = room('Biolab'), [bx, bz] = [b.x + 7, b.z + 5]
    solid(steel, cyl(0.75, 0.3, 24).translate(bx, b.y, bz))
    put(holo(0x40ff90, 0.32), cyl(0.62, 2.3, 24).translate(bx, b.y + 0.3, bz))
    solid(steel, cyl(0.75, 0.2, 24).translate(bx, b.y + 2.6, bz))
    for (let i = 0; i < 40; i++) bubbles.push([bx + rand(-0.45, 0.45), rand(0, 2.2), bz + rand(-0.45, 0.45), rand(0.3, 0.8)])
    bubbleGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(bubbles.length * 3), 3))
    group.add(new THREE.Points(bubbleGeo, new THREE.PointsMaterial({ size: 0.06, map: dot, color: glow(0xb0ffd0, 1.4), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })))
    const px3 = b.x + 3.5, pz3 = b.z + 7.5
    solid(dark, cyl(0.4, 0.9, 16).translate(px3, b.y, pz3))
    put(lit(0x5aff9a, 1.2), cyl(0.3, 0.02, 16).translate(px3, b.y + 0.9, pz3))
    const skin = new THREE.LineBasicMaterial({ color: glow(0x5aff9a, 1.2), transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false })
    const body = new THREE.WireframeGeometry(new THREE.CapsuleGeometry(0.17, 0.42, 3, 10).rotateZ(Math.PI / 2))
    tardigrade.add(new THREE.LineSegments(body, skin))
    for (let i = 0; i < 4; i++) for (const s of [-1, 1]) tardigrade.add(new THREE.LineSegments(new THREE.WireframeGeometry(new THREE.CapsuleGeometry(0.05, 0.08, 2, 6).translate(-0.3 + i * 0.2, -0.17, s * 0.1)), skin))
    tardigrade.position.set(px3, b.y + 1.45, pz3)
    group.add(tardigrade)
  }

  // Medbay: a bed, and a scanning ring of light that sweeps along whoever's on it.
  const scan = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.025, 6, 40).rotateY(Math.PI / 2), new THREE.MeshBasicMaterial({ color: glow(0x5affd8, 2) }))
  const BED = { x: 85, z: 41.6 }
  {
    const y = room('Medbay').y
    solid(white, box(2.1, 0.7, 0.9).translate(BED.x, y, BED.z))
    put(new THREE.MeshStandardMaterial({ color: 0x9adcd0, roughness: 0.8 }), box(1.9, 0.1, 0.8).translate(BED.x, y + 0.7, BED.z))
    scan.position.set(BED.x, y + 0.9, BED.z)
    group.add(scan)
  }

  // Quantum lab: the gold chandelier of a dilution refrigerator hanging over the qubit chip (colder than space out
  // there), a rail round it, entangled photons racing round in a ring.
  const photons = new THREE.Group()
  photons.userData.noShadow = true
  {
    const q = room('Quantum Lab'), [qx, qz] = centre(q), y = q.y
    const tiers = [[3.3, 0.8], [2.75, 0.66], [2.25, 0.52], [1.8, 0.4], [1.45, 0.28]]
    for (const [ty, r] of tiers) put(gold, new THREE.CylinderGeometry(r, r, 0.07, 40).translate(qx, y + ty, qz))
    for (let i = 1; i < tiers.length; i++)
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + i * 0.3, r = tiers[i][1] * 0.8
        put(gold, new THREE.CylinderGeometry(0.018, 0.018, tiers[i - 1][0] - tiers[i][0], 6).translate(qx + Math.cos(a) * r, y + (tiers[i - 1][0] + tiers[i][0]) / 2, qz + Math.sin(a) * r))
        put(steel, new THREE.CylinderGeometry(0.008, 0.008, tiers[i - 1][0] - tiers[i][0], 4).translate(qx + Math.cos(a + 0.5) * r * 0.6, y + (tiers[i - 1][0] + tiers[i][0]) / 2, qz + Math.sin(a + 0.5) * r * 0.6)) // the coax
      }
    put(gold, new THREE.CylinderGeometry(0.06, 0.06, 2, 8).translate(qx, y + 4.3, qz))
    put(lit(0x7ae8ff, 2.5), box(0.14, 0.03, 0.14).translate(qx, y + 1.3, qz))
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2
      solid(steel, cyl(0.035, 1, 6).translate(qx + Math.cos(a) * 1.5, y, qz + Math.sin(a) * 1.5))
    }
    solid(steel, new THREE.TorusGeometry(1.5, 0.04, 6, 40).rotateX(Math.PI / 2).translate(qx, y + 1, qz))
    for (let k = 0; k < 24; k++) photons.add(new THREE.Mesh(new THREE.SphereGeometry(0.022, 6, 4).translate(Math.cos((k / 24) * Math.PI * 2) * 1.1, 0, Math.sin((k / 24) * Math.PI * 2) * 1.1), lit(k % 2 ? 0xffd060 : 0x7ae8ff, 2.2)))
    photons.position.set(qx, y + 1.3, qz)
    group.add(photons)
  }

  // Reactor: the core down in a pool of water, glowing Cherenkov blue; pipes up the walls.
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 3.6).rotateX(-Math.PI / 2), holo(0x2a8aff, 0.85))
  {
    const r = room('Reactor'), x = r.x + 7, z = r.z + 5.5, y = r.y
    for (const [w, d, ox, oz] of [[5.2, 0.3, 0, 1.95], [5.2, 0.3, 0, -1.95], [0.3, 4.2, 2.45, 0], [0.3, 4.2, -2.45, 0]]) solid(steel, box(w, 0.95, d).translate(x + ox, y, z + oz))
    for (let i = 0; i < 4; i++) for (let k = 0; k < 3; k++) put(dark, cyl(0.16, 0.6, 10).translate(x - 1.5 + i, y + 0.05, z - 1 + k))
    put(lit(0x2a8aff, 0.5), box(4.6, 0.02, 3.6).translate(x, y + 0.02, z))
    pool.position.set(x, y + 0.75, z)
    group.add(pool)
    for (const [ox, oz] of [[-2.5, -1.9], [2.5, -1.9], [-2.5, 1.9], [2.5, 1.9]]) put(lit(0xffb020, 1.2), box(0.06, 0.06, 0.06).translate(x + ox, y + 1.0, z + oz))
  }

  // ---- The ship --------------------------------------------------------------------------------------------------------
  // A stainless-steel ship standing on the pad on six legs: black heat tiles down its west side, the station's name down
  // its east, the crew cabin's windows glowing high in the nose at 42 m. A glass lift runs up beside the hull to a
  // gantry at the hatch (main.ts rides it). Floodlights wash it from below; red lights blink at the top.
  const ship = room('Rocket'), [SX, SZ] = centre(ship), R = 4.5, FL = ship.y, TOP = 58
  const reds: List = []
  const shipParts: THREE.Mesh[] = [] // its outside: main.ts films it lifting off when someone's voted out
  const hull$ = <T extends THREE.Mesh>(mesh: T) => (shipParts.push(mesh), mesh)
  {
    const hullTex = canvasTexture(1024, 2048, g => {
      const base = g.createLinearGradient(0, 0, 1024, 0)
      for (let i = 0; i <= 8; i++) base.addColorStop(i / 8, i % 2 ? '#b9bec6' : '#cdd2d8')
      g.fillStyle = base
      g.fillRect(0, 0, 1024, 2048)
      for (let i = 0; i < 900; i++) (g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},${rand(0.02, 0.06)})`), g.fillRect(rand(0, 1024), rand(0, 2048), 1, rand(20, 120)) // brushed
      g.fillStyle = '#8e939a'
      for (let y = 0; y < 2048; y += 64) g.fillRect(0, y, 1024, 2) // weld rings every 1.8 m
      for (let x = 0; x < 1024; x += 86) g.fillRect(x, 0, 2, 2048)
      // heat tiles over the west half
      const s = 7
      for (let x = 512; x < 1024 + s; x += s * 1.5)
        for (let y = 0; y < 2048; y += s * Math.sqrt(3)) {
          const cy = y + ((x / (s * 1.5)) % 2 ? (s * Math.sqrt(3)) / 2 : 0)
          g.fillStyle = `hsl(220 6% ${rand(7, 12)}%)`
          g.beginPath()
          for (let k = 0; k < 6; k++) g.lineTo(x + Math.cos((k * Math.PI) / 3) * (s - 0.8), cy + Math.sin((k * Math.PI) / 3) * (s - 0.8))
          g.fill()
        }
      // the name, down the east side, and the mark under the cabin
      g.fillStyle = '#16181c'
      g.font = '900 108px system-ui, sans-serif'
      g.textAlign = 'center'
      ;[...'SELENE'].forEach((c, i) => g.fillText(c, 128, 2048 - ((40 - i * 3.6) / TOP) * 2048))
      g.font = '700 30px system-ui, sans-serif'
      g.fillText('S-07', 128, 2048 - (16 / TOP) * 2048)
    })
    // the floodlights' wash: the hull's own colors (dark tiles stay dark, the name shows), bright at the foot, fading up
    const flood = canvasTexture(512, 1024, g => {
      g.drawImage(hullTex.image as HTMLCanvasElement, 0, 0, 512, 1024)
      g.globalCompositeOperation = 'multiply'
      const k = g.createLinearGradient(0, 1024, 0, 0)
      k.addColorStop(0, '#ffffff')
      k.addColorStop(0.2, '#9a9a9a')
      k.addColorStop(0.55, '#2a2a2a')
      k.addColorStop(0.75, '#000000')
      k.addColorStop(1, '#141414')
      g.fillStyle = k
      g.fillRect(0, 0, 512, 1024)
    })
    const hull = new THREE.MeshStandardMaterial({ map: hullTex, emissiveMap: flood, emissive: 0xfff0dc, emissiveIntensity: 0.75, metalness: 0.55, roughness: 0.36, envMap: backdrop, envMapIntensity: 1.2, fog: false })
    const black = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.7, metalness: 0.2, fog: false })
    const part = (geo: THREE.BufferGeometry, y0: number, y1: number, t0 = 0, tl = Math.PI * 2) => {
      // the hull's texture runs on continuously from section to section, round and up
      const uv = geo.attributes.uv
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (t0 + uv.getX(i) * tl) / (Math.PI * 2), (y0 + uv.getY(i) * (y1 - y0)) / TOP)
      return geo
    }
    const section = (y0: number, y1: number, t0 = 0, tl = Math.PI * 2) => part(new THREE.CylinderGeometry(R, R, y1 - y0, Math.max(4, Math.round((48 * tl) / (Math.PI * 2))), 1, true, t0, tl).translate(SX, (y0 + y1) / 2, SZ), y0, y1, t0, tl)
    // The cabin is an observation deck in a glass nose: from knee height up, the whole nose is clear glass (walls and
    // roof), on eight slim ribs running up to the tip, so from inside it's all sky.
    const G0 = FL + 0.45
    const ring: THREE.BufferGeometry[] = [section(2.4, FL), section(FL, G0)]
    group.add(hull$(new THREE.Mesh(mergeGeometries(ring.map(flat)), hull)))
    // the nose's profile, an ogive up to the tip: radius at each height
    const nose = Array.from({ length: 17 }, (_, i) => new THREE.Vector2(Math.max(R * (1 - (i / 16) ** 2.1) ** 0.55, 0.001), 50 + (i / 16) * (TOP - 50)))
    const profile = [new THREE.Vector2(R, G0), ...nose]
    const panes = new THREE.LatheGeometry(profile.map(v => new THREE.Vector2(v.x + 0.01, v.y)), 64).translate(SX, 0, SZ)
    const ribs: THREE.BufferGeometry[] = [new THREE.TorusGeometry(R - 0.03, 0.045, 6, 64).rotateX(Math.PI / 2).translate(SX, 50, SZ)]
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + Math.PI / 8
      const pts = [...Array.from({ length: 8 }, (_, i) => new THREE.Vector2(R, G0 + ((50 - G0) * i) / 8)), ...nose.slice(0, 16)]
      const path = new THREE.CatmullRomCurve3(pts.map(v => V(SX + Math.cos(a) * Math.max(v.x - 0.03, 0.05), v.y, SZ + Math.sin(a) * Math.max(v.x - 0.03, 0.05))), false, 'centripetal')
      ribs.push(new THREE.TubeGeometry(path, 48, 0.04, 5))
    }
    group.add(
      // outside: glass, a sheen of the sky on it, the cabin showing through
      hull$(new THREE.Mesh(panes, new THREE.MeshBasicMaterial({ color: 0xdcecff, transparent: true, opacity: 0.05, depthWrite: false, fog: false, envMap: backdrop, combine: THREE.AddOperation, reflectivity: 0.22 }))),
      // inside: as near nothing as glass gets, the faintest sheen so it isn't quite thin air
      new THREE.Mesh(panes, new THREE.MeshBasicMaterial({ color: 0xdcecff, transparent: true, opacity: 0.012, side: THREE.BackSide, depthWrite: false, fog: false, envMap: backdrop, combine: THREE.AddOperation, reflectivity: 0.03 })),
      hull$(new THREE.Mesh(mergeGeometries(ribs.map(flat)), new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.5, metalness: 0.6, fog: false }))),
    )
    // flaps: two big aft, two small forward, black; the engine skirt and three bells
    const flap = (y0: number, y1: number, w0: number, w1: number, a: number) => {
      const shape = new THREE.Shape([new THREE.Vector2(0, y0), new THREE.Vector2(w0, y0 + 0.6), new THREE.Vector2(w1, y1), new THREE.Vector2(0, y1)])
      return new THREE.ExtrudeGeometry(shape, { depth: 0.28, bevelEnabled: false }).translate(R - 0.1, 0, -0.14).rotateY(-a).translate(SX, 0, SZ)
    }
    group.add(hull$(new THREE.Mesh(mergeGeometries([flap(4, 14, 2.6, 1.3, 0.1), flap(4, 14, 2.6, 1.3, Math.PI + 0.1), flap(47, 52, 1.7, 0.6, 0.15), flap(47, 52, 1.7, 0.6, Math.PI + 0.15)].map(flat)), black)))
    const engine: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(R, R * 0.85, 1.2, 48).translate(SX, 1.8, SZ)]
    for (let k = 0; k < 3; k++) engine.push(new THREE.CylinderGeometry(0.45, 1.05, 1.5, 20, 1, true).translate(SX + Math.cos((k * Math.PI * 2) / 3) * 1.6, 0.55, SZ + Math.sin((k * Math.PI * 2) / 3) * 1.6))
    group.add(hull$(new THREE.Mesh(mergeGeometries(engine.map(flat)), new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.6, metalness: 0.6, side: THREE.DoubleSide, fog: false }))))
    // six legs splayed out to footpads on the pad
    const legs: THREE.BufferGeometry[] = []
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + Math.PI / 6, c = Math.cos(a), s = Math.sin(a)
      const foot = V(SX + c * 6.5, 0.3, SZ + s * 6.5)
      strut(legs, V(SX + c * (R - 0.2), 9, SZ + s * (R - 0.2)), foot, 0.32)
      strut(legs, V(SX + c * (R - 0.2), 3.5, SZ + s * (R - 0.2)), foot, 0.2)
      solid(steel, cyl(0.6, 0.3, 16).translate(foot.x, 0, foot.z))
    }
    group.add(hull$(new THREE.Mesh(mergeGeometries(legs), new THREE.MeshStandardMaterial({ color: 0x5a5e66, roughness: 0.4, metalness: 0.8, envMap: backdrop, fog: false }))))
    reds.push({ p: V(SX, TOP + 0.1, SZ) }, { p: V(SX + R, 50, SZ) }, { p: V(SX - R, 50, SZ) })

    // Inside the cabin: a liner up to the sill, four couches facing out at the view, and in the middle a low plinth (the
    // ladder well's head) with a ring of light round its top: nothing overhead but glass and sky.
    const liner: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(R - 0.15, R - 0.15, G0 - FL, 48, 1, true).translate(SX, (FL + G0) / 2, SZ)]
    liner.push(new THREE.RingGeometry(R - 0.15, R + 0.01, 48).rotateX(Math.PI / 2).translate(SX, G0, SZ)) // the sill
    group.add(new THREE.Mesh(mergeGeometries(liner.map(flat)), new THREE.MeshStandardMaterial({ map: panelTex, side: THREE.BackSide, roughness: 0.6 })))
    solid(steel, cyl(0.38, 1.0, 16).translate(SX, FL, SZ))
    put(lit(0xdde8ff, 0.9), new THREE.TorusGeometry(0.39, 0.025, 4, 32).rotateX(Math.PI / 2).translate(SX, FL + 1.0, SZ))
    for (const deg of [30, 150, 210, 330]) {
      const a = (deg * Math.PI) / 180, x = SX + Math.cos(a) * 2.7, z = SZ + Math.sin(a) * 2.7
      const seat = props.at(x, z, [Math.cos(a), Math.sin(a)], Math.PI, FL)
      seat(dark, box(0.7, 0.45, 0.8))
      seat(new THREE.MeshStandardMaterial({ color: 0x3a4a6a, roughness: 0.9 }), box(0.66, 0.12, 0.76), 0, 0.45)
      seat(new THREE.MeshStandardMaterial({ color: 0x3a4a6a, roughness: 0.9 }), box(0.66, 0.9, 0.12).rotateX(-0.35), 0, 0.5, -0.4)
    }
  }
  // The lift: a glass tube from the pad to the gantry at the hatch, and a call panel inside the cabin.
  {
    const L = m.lift!, top = FL + 2.6
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, top, 24, 1, true).translate(L.x, top / 2, L.z), new THREE.MeshBasicMaterial({ color: 0x8ab8e0, transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false, fog: false }))
    tube.userData.lift = true // solid, and what you aim at to ride
    colliders.add(tube)
    const frame: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(0.85, 0.85, 0.15, 24).translate(L.x, top, L.z), new THREE.BoxGeometry(1.5, 0.15, L.z - SZ - R + 0.4).translate(L.x, FL - 0.08, (L.z + SZ + R) / 2)]
    for (let y = 0.05; y < top; y += 3) frame.push(new THREE.TorusGeometry(0.77, 0.04, 6, 24).rotateX(Math.PI / 2).translate(L.x, y, L.z))
    for (const a of [0.6, 2.7, 4.8]) frame.push(new THREE.BoxGeometry(0.07, top, 0.07).translate(L.x + Math.cos(a) * 0.77, top / 2, L.z + Math.sin(a) * 0.77))
    for (const s of [-0.72, 0.72]) frame.push(new THREE.BoxGeometry(0.05, 1, L.z - SZ - R + 0.4).translate(L.x + s, FL + 0.5, (L.z + SZ + R) / 2))
    group.add(new THREE.Mesh(mergeGeometries(frame.map(flat)), new THREE.MeshStandardMaterial({ color: 0x9aa0a8, roughness: 0.35, metalness: 0.75, envMap: backdrop, fog: false })))
    group.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, top, 0.04).translate(L.x, top / 2, L.z - 0.7), new THREE.MeshBasicMaterial({ color: glow(0xffb060, 0.9), fog: false }))) // up its hull side: the way up, seen from all over the base
    const hatch = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 2.2), new THREE.MeshBasicMaterial({ color: glow(0xfff0d0, 1.1), fog: false }))
    hatch.position.set(L.x, FL + 1.15, SZ + R + 0.02)
    group.add(hatch)
    // The call panel, on the glass beside the hatch, where you step out of the lift. Inside the cabin floor's last cell
    // line: the invisible fence along it would catch your aim before a panel behind it.
    const edge = Math.floor(L.stops[1][1]) + 1 // that line, just behind where the lift lets you off
    const call = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.4, 0.08), new THREE.MeshStandardMaterial({ map: plate('LIFT', '#ffb060', 128, 256, '▼ PAD'), roughness: 0.5, emissive: 0xffb060, emissiveIntensity: 0.08 }))
    call.position.set(L.x, FL + 1.25, edge - 0.06)
    call.userData.lift = true // ride down from the cabin
    colliders.add(call)
  }
  // Floodlight masts round the pad, aimed at the ship (in vacuum the beams themselves don't show: no air to light).
  for (const [x, z] of [[46.5, 10], [44.6, 18], [72, 21.5], [72, 6.5]]) {
    solid(steel, cyl(0.15, 9, 8).translate(x, 0, z))
    const head = props.at(x, z, [SX - x, SZ - z], Math.PI)
    head(dark, box(1.4, 0.8, 0.35).rotateX(0.5), 0, 9, 0)
    head(lit(0xfff4e0, 2.2), box(1.2, 0.6, 0.02).rotateX(0.5), 0, 9.05, -0.19)
  }
  // The pad: scorched round the mount, a landing ring painted round it, the pad's name.
  {
    const decal = new THREE.Mesh(new THREE.PlaneGeometry(30, 30).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ transparent: true, depthWrite: false, roughness: 0.9, map: canvasTexture(1024, 1024, g => { // paint: no depth, or it'd hide the boot prints
      g.translate(512, 512)
      const burn = g.createRadialGradient(0, 0, 200, 0, 0, 470)
      burn.addColorStop(0, '#0c0b0aee')
      burn.addColorStop(0.5, '#1a1714a0')
      burn.addColorStop(1, '#1a171400')
      g.fillStyle = burn
      g.fillRect(-512, -512, 1024, 1024)
      g.strokeStyle = '#e0b020c0'
      for (const [r, w] of [[352, 10], [372, 4]]) (g.lineWidth = w), g.beginPath(), g.arc(0, 0, r, 0, Math.PI * 2), g.stroke()
      g.fillStyle = '#e8e4d8b0'
      g.font = '700 46px system-ui, sans-serif'
      g.textAlign = 'center'
      g.fillText('PAD 1  ·  SELENE', 0, 450)
    }) }))
    decal.position.set(SX, 0.015, SZ)
    group.add(decal)
  }
  // The propellant farm west of the pad: oxygen and methane cracked from the crater's ice, in white spheres.
  for (const [x, z, r] of [[39.5, 5, 2.2], [35, 2.5, 1.8], [37, 9.5, 2]]) {
    const y = groundAt(x, z)
    put(new THREE.MeshStandardMaterial({ color: 0xeceef0, roughness: 0.35, metalness: 0.2, envMap: backdrop, envMapIntensity: 0.5 }), new THREE.SphereGeometry(r, 28, 20).translate(x, y + r + 1.1, z))
    for (let k = 0; k < 4; k++) put(steel, cyl(0.1, r + 1.2, 6).translate(x + Math.cos(k * 1.57 + 0.78) * r * 0.75, y, z + Math.sin(k * 1.57 + 0.78) * r * 0.75))
    put(orange, new THREE.TorusGeometry(r * 1.002, 0.06, 6, 40).rotateX(Math.PI / 2).translate(x, y + r + 1.1, z))
  }
  put(steel, new THREE.CylinderGeometry(0.12, 0.12, 9.2, 8).rotateZ(Math.PI / 2).translate(44.6, 0.2, 7.2)) // the fuel line to the pad
  // The pressurized rover, parked on the apron: six wheels, a lit cabin, headlights on.
  {
    const rv = props.at(50.5, 21, [0, 1], Math.PI / 2)
    rv(white, new THREE.CapsuleGeometry(1.05, 2.6, 6, 16).rotateZ(Math.PI / 2).scale(1, 0.85, 1).translate(0, 1.45, 0).rotateY(Math.PI / 2))
    rv(new THREE.MeshBasicMaterial({ color: glow(0xffe6b0, 0.7) }), box(1.6, 0.4, 0.02).translate(0, 1.6, -2.3).rotateY(Math.PI))
    rv(lit(0xffffff, 2), box(0.25, 0.12, 0.05), -0.65, 0.95, 2.28), rv(lit(0xffffff, 2), box(0.25, 0.12, 0.05), 0.65, 0.95, 2.28)
    for (const z of [-1.5, 0, 1.5]) for (const x of [-1.05, 1.05]) rv(dark, new THREE.CylinderGeometry(0.45, 0.45, 0.35, 16).rotateZ(Math.PI / 2), x, 0.45, z)
    rv(orange, box(2.12, 0.1, 4.2), 0, 0.75, 0)
  }

  // ---- The solar farm: vertical arrays catching the sun on the horizon ---------------------------------------------------
  // Masts 16 m tall with two tall wings each, turned to face the Sun skimming the south-west horizon: their tops in
  // sunlight (gold), the rest in the dark. A few in the farm, many more marching off to the west and north.
  const cellsTex = canvasTexture(128, 512, g => {
    g.fillStyle = '#0c1220'
    g.fillRect(0, 0, 128, 512)
    g.fillStyle = '#1a2a48'
    for (let y = 2; y < 512; y += 16) for (let x = 2; x < 128; x += 16) g.fillRect(x, y, 13, 13)
  })
  const sunlit = canvasTexture(4, 256, g => {
    const k = g.createLinearGradient(0, 0, 0, 256)
    k.addColorStop(0, '#ffc070')
    k.addColorStop(0.18, '#a06020')
    k.addColorStop(0.32, '#000000')
    g.fillStyle = k
    g.fillRect(0, 0, 4, 256)
  })
  const solarMat = new THREE.MeshStandardMaterial({ map: cellsTex, emissiveMap: sunlit, emissive: 0xffffff, emissiveIntensity: 1.1, metalness: 0.6, roughness: 0.25, envMap: backdrop, side: THREE.DoubleSide, fog: false })
  const facing = Math.atan2(SUN.x, SUN.z)
  const tower = (x: number, z: number, inFarm: boolean) => {
    const y = inFarm ? (h(x, z) ?? 0) : groundAt(x, z)
    ;(inFarm ? solid : put)(steel, cyl(0.2, 16.5, 8).translate(x, y, z))
    for (const s of [-1, 1]) put(solarMat, new THREE.PlaneGeometry(2.7, 11).translate(s * 1.6, 0, 0).rotateY(facing).translate(x, y + 9.3, z))
    put(steel, box(6.2, 0.12, 0.12).rotateY(facing).translate(x, y + 14.8, z))
    reds.push({ p: V(x, y + 16.6, z) })
  }
  for (const [x, z] of [[9, 16.5], [15, 9], [21, 15], [27, 9], [9, 23], [27, 18.5]]) tower(x, z, true)
  for (let k = 0; k < 26; k++) {
    const x = -14 + (k % 6) * 7 + ((k / 6) | 0) * 1.5, z = -20 + ((k / 6) | 0) * 9 + (k % 2) * 2
    if (!cell(Math.floor(x), Math.floor(z))) tower(x, z, false)
  }

  // ---- The observatory: a dome turning on the mesa, its slit open, a telescope inside; a radio dish at the edge ----------
  const dome = new THREE.Group()
  dome.userData.noShadow = true
  {
    const o = room('Observatory'), [ox, oz] = [o.x + o.w / 2, o.z + o.d / 2 + 0.5], y = o.y
    solid(white, cyl(2.4, 2.2, 32).translate(ox, y, oz))
    const SLIT = 0.55
    dome.add(
      new THREE.Mesh(new THREE.SphereGeometry(2.5, 40, 16, SLIT / 2, Math.PI * 2 - SLIT, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xeef0f2, roughness: 0.4, metalness: 0.3, side: THREE.DoubleSide, envMap: backdrop })),
      new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, 4, 20).rotateX(-0.75).translate(1, 1.2, 0).rotateY(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x1a1d24, roughness: 0.4, metalness: 0.6 })),
      new THREE.Mesh(new THREE.CircleGeometry(0.4, 20).rotateX(-0.75 - Math.PI / 2).translate(1, 1.2, 0).rotateY(-Math.PI / 2), lit(0x8aa0ff, 0.6)),
    )
    dome.position.set(ox, y + 2.2, oz)
    group.add(dome)
    const dx = 107.5, dz = 16, gy = groundAt(dx, dz)
    const radio = new THREE.Group().add(
      new THREE.Mesh(new THREE.SphereGeometry(2.4, 28, 8, 0, Math.PI * 2, 0, 0.6).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xdfe2e6, roughness: 0.5, side: THREE.DoubleSide })),
      new THREE.Mesh(cyl(0.08, 2, 6).rotateX(-Math.PI / 2), steel),
    )
    radio.position.set(dx, gy + 3.6, dz)
    radio.lookAt(dx + 0.3, gy + 10, dz - 0.6)
    group.add(radio, new THREE.Mesh(cyl(0.3, 3.6, 10).translate(dx, gy, dz), steel))
  }

  // ---- The ice mine: a drill rig over the ice, cut blocks glowing blue, the excavator, frost hanging in the floodlight ------
  const drill = new THREE.Group()
  drill.userData.noShadow = true
  const mist: number[][] = []
  const mistGeo = new THREE.BufferGeometry()
  {
    const mi = room('Ice Mine'), y = mi.y, rx = 109, rz = 97.5
    const rig: THREE.BufferGeometry[] = []
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      strut(rig, V(rx + sx * 1.1, y, rz + sz * 1.1), V(rx + sx * 0.4, y + 6.5, rz + sz * 0.4), 0.14)
      solid(steel, cyl(0.16, 0.3, 8).translate(rx + sx * 1.1, y, rz + sz * 1.1))
    }
    for (let k = 1; k < 4; k++) {
      const t = k / 4, r = 1.1 - 0.7 * t
      for (const [a, b] of [[[-1, -1], [1, -1]], [[1, -1], [1, 1]], [[1, 1], [-1, 1]], [[-1, 1], [-1, -1]]]) strut(rig, V(rx + a[0] * r, y + 6.5 * t, rz + a[1] * r), V(rx + b[0] * r, y + 6.5 * t, rz + b[1] * r), 0.07)
    }
    group.add(new THREE.Mesh(mergeGeometries(rig), new THREE.MeshStandardMaterial({ color: 0xe0a020, roughness: 0.5, metalness: 0.4 })))
    put(white, box(1.2, 0.9, 1.2).translate(rx, y + 6.4, rz))
    drill.add(new THREE.Mesh(cyl(0.09, 6, 8), steel), new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.6, 8).rotateX(Math.PI).translate(0, 0.3, 0), steel))
    for (let k = 0; k < 10; k++) drill.add(new THREE.Mesh(box(0.42, 0.04, 0.06).translate(0, 0.8 + k * 0.45, 0).rotateY(k * 0.6), steel)) // the auger's flights
    drill.position.set(rx, y, rz)
    group.add(drill)
    put(lit(0x6ae0ff, 2.2), new THREE.CircleGeometry(0.5, 24).rotateX(-Math.PI / 2).translate(rx, y + 0.02, rz))
    const ice = new THREE.MeshStandardMaterial({ color: 0x9adcff, emissive: 0x2a8ac0, emissiveIntensity: 0.6, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.82 })
    for (const [x, z, s, yy] of [[102.5, 91.5, 0.8, 0], [103.4, 91.4, 0.7, 0], [102.9, 91.6, 0.6, 0.8], [101.8, 92.6, 0.7, 0], [102.8, 92.7, 0.5, 0]]) solid(ice, box(s, s, s).rotateY(x).translate(x, y + yy, z))
    // the excavator: a low robot with a bucket, headlights on
    const ex = props.at(114.5, 96, [0, 1], -0.6)
    ex(new THREE.MeshStandardMaterial({ color: 0xe8e8e4, roughness: 0.5 }), box(1.6, 0.8, 2.4), 0, 0.45)
    ex(orange, box(1.62, 0.12, 2.42), 0, 1.05)
    for (const sx of [-0.85, 0.85]) for (const sz of [-0.8, 0.8]) ex(dark, new THREE.CylinderGeometry(0.4, 0.4, 0.3, 14).rotateZ(Math.PI / 2), sx, 0.4, sz)
    ex(steel, box(0.15, 0.15, 1.2).rotateX(-0.5), 0, 1.0, -1.6)
    ex(dark, box(1.5, 0.5, 0.6), 0, 0.3, -2.3)
    ex(lit(0xffffff, 2), box(0.2, 0.1, 0.03), -0.5, 0.75, -1.21), ex(lit(0xffffff, 2), box(0.2, 0.1, 0.03), 0.5, 0.75, -1.21)
    // floodlight on the rim
    put(steel, cyl(0.12, 6, 8).translate(116.5, groundAt(116.5, 88.5), 88.5))
    put(lit(0xd0f0ff, 2.4), box(1, 0.5, 0.1).rotateY(0.8).rotateX(0.6).translate(116.2, groundAt(116.5, 88.5) + 6, 88.8))
    for (let i = 0; i < 90; i++) mist.push([rand(mi.x + 2, mi.x + mi.w - 2), y + rand(0.05, 1.6), rand(mi.z + 2, mi.z + mi.d - 2), rand(0, 6)])
    mistGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(mist.length * 3), 3))
    const frost = new THREE.Points(mistGeo, new THREE.PointsMaterial({ size: 0.9, map: dot, color: 0x5a8aa8, transparent: true, opacity: 0.16, depthWrite: false }))
    frost.frustumCulled = false
    group.add(frost)
  }

  colliders.add(...props.meshes())
  group.add(...decor.meshes())
  const aviation = instances(new THREE.SphereGeometry(0.14, 8, 6), new THREE.MeshBasicMaterial({ color: glow(0xff2a2a, 1.8), fog: false }), reds)
  group.add(aviation)

  // ---- You: a lamp on your helmet, dust kicked up from your boots -------------------------------------------------------
  // The lamp lights only outside (in a suit). Lunar dust has no air to hang in: each grain flies a clean arc and drops,
  // a sixth as fast as on Earth.
  const lamp = new THREE.SpotLight(0xfff0dc, 0, 24, 0.5, 0.55, 1) // decay 1: no glare on someone a metre off, the same light a few metres out
  group.add(lamp, lamp.target)
  const DUST = 360
  const dust = new Float32Array(DUST * 3).fill(-999)
  const vel = new Float32Array(DUST * 3)
  const rest = new Float32Array(DUST)
  const dustGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(dust, 3))
  const dustCloud = new THREE.Points(dustGeo, new THREE.PointsMaterial({ size: 0.045, map: dot, color: 0x7d7a74, alphaTest: 0.4 }))
  dustCloud.frustumCulled = false
  group.add(dustCloud)
  let next = 0, kick = 0, wasUp = false, last = 0
  const prev = new THREE.Vector3()
  const emit = (x: number, y: number, z: number, n: number, speed: number) => {
    for (let k = 0; k < n; k++, next = (next + 1) % DUST) {
      const a = rand(0, Math.PI * 2), v = rand(0.2, speed)
      dust.set([x + rand(-0.15, 0.15), y + 0.03, z + rand(-0.15, 0.15)], next * 3)
      vel.set([Math.cos(a) * v, rand(0.5, 1.5) * speed, Math.sin(a) * v], next * 3)
      rest[next] = 0
    }
  }

  const floors = new Map<Area, THREE.Material>()
  const hidden = new THREE.MeshBasicMaterial({ visible: false })
  const sat = new THREE.Vector3()
  return {
    sky: 0x05070b,
    backdrop,
    moon: { color: 0xc4d4ff, intensity: 2.6, dir: EARTH.toArray() }, // earthshine: Earth, nearly full, lights the night
    floor: a => floors.get(a) ?? floors.set(a, ROOMS[a.name]?.floor ?? (a.kind === 'cave' ? regolith : a.zone === 'vacuum' ? trodden : panel)).get(a)!,
    ground: regolith,
    water: new THREE.MeshStandardMaterial({ color: 0x9adcff, emissive: 0x2a8ac0, roughness: 0.1 }),
    side: top => (top.cave || top.area?.name === 'Rocket' ? null : rock), // the tunnels draw their own glass, the ship its own hull
    roof: hidden,
    metal: new THREE.MeshStandardMaterial({ color: 0xc8ccd2, roughness: 0.6, metalness: 0.35, envMap: backdrop, envMapIntensity: 0.6 }), // brushed: the table sits under the glass, in the earthlight
    hatch: new THREE.MeshStandardMaterial({ map: slats('#8a9098', '#1a1d22'), roughness: 0.5, metalness: 0.5 }),
    light: 7,
    relief,
    cine: { ship: shipParts, sky, pad: [SX, SZ], ground: regolith, earth: EARTH.clone() },
    // Less detail: fewer pebbles (one draw for the whole map, 130k triangles in all; they cast no shadow)
    detail(level) {
      pebbleMesh.count = Math.round(pebbles.length * [1, 0.6, 0.35][level])
    },
    update(t, eye, look, suited) {
      const dt = Math.min(0.05, Math.max(0, t - last))
      last = t
      sky.position.copy(eye)
      spin.rotation.y = t * ((Math.PI * 2) / 600)
      earthMat.uniforms.time.value = t
      // the relay: forty seconds across the sky, every ninety-five
      const s = (t % 95) / 40
      satellite.visible = s < 1
      if (satellite.visible) satellite.position.copy(sat.set(Math.cos(s * Math.PI) * 0.8, 0.25 + Math.sin(s * Math.PI) * 0.85, -0.5 + s * 0.9).normalize().multiplyScalar(SKY))
      if (t > nextFlash) {
        flashAt = t
        nextFlash = t + rand(14, 40)
        const a = rand(0, Math.PI * 2), r = rand(40, 70)
        flash.position.set(eye.x + Math.cos(a) * r, 0, eye.z + Math.sin(a) * r)
        flash.position.y = groundAt(flash.position.x, flash.position.z) + 0.3
      }
      const age = (t - flashAt) / 0.4 // a spark, gone in under half a second
      flash.visible = age < 1
      if (flash.visible) flash.scale.setScalar(2.4 * (1 - age) ** 2 + 0.2)
      globe.rotation.y = t * 0.25
      photons.rotation.y = t * 2.4
      photons.rotation.x = Math.sin(t * 0.7) * 0.25
      tardigrade.rotation.y = t * 0.6
      tardigrade.position.y = room('Biolab').y + 1.45 + Math.sin(t * 1.3) * 0.05
      scan.position.x = BED.x + Math.sin(t * 0.8) * 0.85
      dome.rotation.y = t * 0.04
      drill.rotation.y = t * 5
      fans.value = t * 0.6
      ;(growRing.material as THREE.MeshBasicMaterial).color.copy(glow(0xff4ad8, 1.7 + Math.sin(t * 0.8) * 0.3))
      ;(pool.material as THREE.MeshBasicMaterial).opacity = 0.75 + Math.sin(t * 2.1) * 0.08 + Math.sin(t * 5.3) * 0.04
      aviation.visible = t % 1.6 < 0.25
      beaconMesh.visible = t % 3 < 2.2
      for (const { mesh, x, z, y } of fish)
        for (let i = 0; i < mesh.count; i++) {
          const a = t * (0.5 + (i % 3) * 0.15) + i * 0.9, r = 0.3 + (i % 4) * 0.1
          mesh.setMatrixAt(i, new THREE.Matrix4().makeRotationY(-a - Math.PI / 2).setPosition(x + Math.cos(a) * r, y + Math.sin(t * 0.6 + i) * 0.5, z + Math.sin(a) * r))
        }
      for (const { mesh } of fish) mesh.instanceMatrix.needsUpdate = true
      const bp = bubbleGeo.attributes.position as THREE.BufferAttribute
      bubbles.forEach(([x, y0, z, v], i) => bp.setXYZ(i, x + Math.sin(t * 3 + i) * 0.03, room('Biolab').y + 0.3 + ((y0 + t * v) % 2.2), z))
      bp.needsUpdate = true
      const mp = mistGeo.attributes.position as THREE.BufferAttribute
      mist.forEach(([x, y, z, p], i) => mp.setXYZ(i, x + Math.sin(t * 0.1 + p) * 1.2, y + Math.sin(t * 0.2 + p * 2) * 0.2, z + Math.cos(t * 0.08 + p) * 1.2))
      mp.needsUpdate = true
      // the airlock doors part for you once you're suited
      for (const d of doors) {
        const near = Math.hypot(eye.x - d.x, eye.z - d.z) < 3.4 && Math.abs(eye.y - d.y - 1.6) < 2
        d.open += ((near && suited ? 1 : 0) - d.open) * Math.min(1, dt * 5)
        const o = (d.open * d.span) / 2
        d.l.position.set(d.x - d.ax * (d.span / 4 + o), d.l.position.y, d.z - d.az * (d.span / 4 + o))
        d.r.position.set(d.x + d.ax * (d.span / 4 + o), d.r.position.y, d.z + d.az * (d.span / 4 + o))
        ;(d.lamp.material as THREE.MeshBasicMaterial).color.copy(glow(d.open > 0.5 ? 0x40ff80 : near && !suited ? (t % 0.6 < 0.3 ? 0xff3040 : 0x401010) : 0xff3040, 2))
      }
      // your helmet lamp and the dust at your boots, outside
      const here = at(Math.floor(eye.x), Math.floor(eye.z))
      const out = here?.zone === 'vacuum'
      lamp.intensity += ((out ? 9 : 0) - lamp.intensity) * Math.min(1, dt * 6) // about the earthlight on a wall a few metres off
      lamp.position.copy(eye).addScaledVector(look, 0.2)
      lamp.position.y -= 0.1
      lamp.target.position.copy(eye).addScaledVector(look, 8)
      lamp.target.updateMatrixWorld()
      const floor = h(eye.x, eye.z)
      if (out && floor !== undefined && dt > 0) {
        const up = eye.y - floor - 1.6 > 0.3
        const speed = Math.hypot(eye.x - prev.x, eye.z - prev.z) / dt
        if (!up && speed > 1 && speed < 20) for (kick += dt; kick > 0.08; kick -= 0.08) emit(eye.x - look.x * 0.25, floor, eye.z - look.z * 0.25, 2, 0.9)
        if (wasUp && !up) emit(eye.x, floor, eye.z, 34, 1.5) // landing from a hop
        wasUp = up
      }
      prev.copy(eye)
      for (let i = 0; i < DUST; i++) {
        const o = i * 3
        if (dust[o + 1] < -900) continue
        if (rest[i] > 0) {
          if ((rest[i] += dt) > 1.4) dust[o + 1] = -999
          continue
        }
        vel[o + 1] -= LUNAR_G * dt
        dust[o] += vel[o] * dt
        dust[o + 1] += vel[o + 1] * dt
        dust[o + 2] += vel[o + 2] * dt
        const g = h(dust[o], dust[o + 2]) ?? -999
        if (dust[o + 1] <= g + 0.01) (dust[o + 1] = g + 0.01), (rest[i] = dt)
      }
      dustGeo.attributes.position.needsUpdate = true
    },
  }
}
