import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { canvasTexture, glow, type Balloon } from './kit'
import { blankGeometry, fetchModel, pixel } from './model'

// The hot-air balloon (vehicles/balloon.glb, LICENSE.txt): the town's. It brings everyone in over the valley (story.ts),
// sets them down on the green, and drifts away to hang over the mere, where the telescope finds it (rigs.ts): one of
// them a map, the same one throughout. In metres, the basket's floor on y 0, its long way along z; 25 m to the crown.
export const BASKET = { x: 1.1, z: 1.75, rim: 1.14, burner: 2.42 } as const // half its width and length, its rim's height, the burner's
const MOUTH = 4.1, CROWN = 24.7 // the envelope's
const GORES = 16
const BALLOON = new URL('../vehicles/balloon.glb', import.meta.url).href
const FAR = 78 // m: it's drawn no further off than this (you see 100), smaller to match

// Two gores of the envelope, its mouth at the bottom, eight times round it: crimson and cream, a teal band of gold suns
// over swags, a teal crown. 28 m of cloth up the canvas, 7.7 m across it at the widest.
function livery() {
  const W = 512, H = 2048, G = W / 2
  const y = (v: number) => H * (1 - v) // v: how far up the cloth
  const CREAM = '#f3dca2', RED = '#a3261e', TEAL = '#12505a', GOLD = '#e6a42a', DARK = '#3a1512'
  return canvasTexture(W, H, g => {
    const band = (v0: number, v1: number, c: string) => ((g.fillStyle = c), g.fillRect(0, y(v1), W, y(v0) - y(v1)))
    ;[RED, CREAM].forEach((c, i) => ((g.fillStyle = c), g.fillRect(i * G, 0, G, H)))
    // the foot: a scorch cloth round the mouth, a gold hem
    band(0, 0.03, DARK), band(0.03, 0.037, GOLD), band(0.075, 0.1, TEAL), band(0.07, 0.076, GOLD), band(0.1, 0.106, GOLD)
    // the swags: a drape hung from seam to seam under the band, its folds, a gold fringe
    const [b0, b1] = [0.4, 0.545], gather = 26
    const drape = (x0: number, dip: number) => {
      g.beginPath(), g.moveTo(x0, y(b0)), g.lineTo(x0 + G, y(b0)), g.lineTo(x0 + G, y(b0) + gather)
      g.quadraticCurveTo(x0 + G / 2, y(b0) + dip * 2, x0, y(b0) + gather), g.closePath()
    }
    for (const x0 of [0, G]) {
      g.fillStyle = GOLD, drape(x0, 108), g.fill()
      g.save(), (g.fillStyle = x0 ? RED : CREAM), drape(x0, 96), g.fill(), drape(x0, 96), g.clip()
      g.lineWidth = 5
      for (let k = 1; k < 6; k++) (g.strokeStyle = `rgba(60,10,10,${0.07 + (k % 2) * 0.09})`), g.beginPath(), g.moveTo(x0, y(b0) + k * 4), g.quadraticCurveTo(x0 + G / 2, y(b0) + k * 36, x0 + G, y(b0) + k * 4), g.stroke()
      g.restore()
    }
    for (const x of [0, G, W]) { // a tassel at each seam
      g.fillStyle = GOLD
      g.beginPath(), g.arc(x, y(b0) + 20, 15, 0, 7), g.fill()
      g.beginPath(), g.moveTo(x - 9, y(b0) + 26), g.lineTo(x + 9, y(b0) + 26), g.lineTo(x + 16, y(b0) + 92), g.lineTo(x - 16, y(b0) + 92), g.fill()
      g.strokeStyle = 'rgba(90,50,0,0.5)', g.lineWidth = 2
      for (const d of [-8, -3, 3, 8]) g.beginPath(), g.moveTo(x + d * 0.6, y(b0) + 30), g.lineTo(x + d * 1.5, y(b0) + 90), g.stroke()
    }
    // the band: teal between gold braids, a sun on every gore
    band(b0, b1, TEAL), band(b0 - 0.003, b0 + 0.007, GOLD), band(b1 - 0.007, b1 + 0.003, GOLD), band(b0 + 0.011, b0 + 0.0135, GOLD), band(b1 - 0.0135, b1 - 0.011, GOLD)
    for (const x of [G / 2, G * 1.5]) {
      const cy = y((b0 + b1) / 2)
      g.fillStyle = GOLD
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2, r = k % 2 ? 78 : 104, w = k % 2 ? 0.16 : 0.2
        g.beginPath(), g.moveTo(x + Math.cos(a - w) * 46, cy + Math.sin(a - w) * 46), g.lineTo(x + Math.cos(a) * r, cy + Math.sin(a) * r), g.lineTo(x + Math.cos(a + w) * 46, cy + Math.sin(a + w) * 46), g.fill()
      }
      g.fillStyle = TEAL, g.beginPath(), g.arc(x, cy, 47, 0, 7), g.fill()
      g.fillStyle = GOLD, g.beginPath(), g.arc(x, cy, 41, 0, 7), g.fill()
      g.fillStyle = '#f4c862', g.beginPath(), g.arc(x - 5, cy - 6, 30, 0, 7), g.fill()
    }
    for (const x of [0, G, W]) for (const s of [-1, 1]) (g.fillStyle = CREAM), star(g, x, y((b0 + b1) / 2) + s * 62, 15), (g.fillStyle = CREAM), star(g, x, y((b0 + b1) / 2), 9)
    // the crown: teal, its edge cut in scallops, a ring of gold round the vent
    for (const [d, c] of [[0.013, GOLD], [0, TEAL]] as const) {
      g.fillStyle = c
      for (const x0 of [0, G]) g.beginPath(), g.moveTo(x0, y(0.85 - d)), g.quadraticCurveTo(x0 + G / 2, y(0.79 - d * 1.6), x0 + G, y(0.85 - d)), g.lineTo(x0 + G, 0), g.lineTo(x0, 0), g.fill()
    }
    band(0.925, 0.935, GOLD), band(0.955, 1, CREAM)
    // cloth: soft wear, the panels' seams across it, the load tapes up each gore's edge with the shade they gather in
    for (let k = 0; k < 900; k++) {
      const x = Math.random() * W, yy = Math.random() * H, r = 20 + Math.random() * 70
      g.fillStyle = Math.random() < 0.5 ? 'rgba(255,245,220,0.016)' : 'rgba(50,25,10,0.02)'
      for (const dx of [-W, 0, W]) g.beginPath(), g.ellipse(x + dx, yy, r * 0.5, r, 0, 0, 7), g.fill()
    }
    for (let v = 0.037; v < 0.95; v += 0.0365) (g.fillStyle = 'rgba(40,15,10,0.2)'), g.fillRect(0, y(v), W, 2), (g.fillStyle = 'rgba(255,240,210,0.1)'), g.fillRect(0, y(v) + 2, W, 2)
    for (const x of [0, G, W]) {
      const s = g.createLinearGradient(x - 34, 0, x + 34, 0)
      s.addColorStop(0, 'rgba(50,15,10,0)'), s.addColorStop(0.5, 'rgba(50,15,10,0.34)'), s.addColorStop(1, 'rgba(50,15,10,0)')
      g.fillStyle = s, g.fillRect(x - 34, 0, 68, H)
      g.fillStyle = 'rgba(30,12,8,0.62)', g.fillRect(x - 3, 0, 6, H)
    }
  })
}
function star(g: CanvasRenderingContext2D, x: number, y: number, r: number) {
  g.beginPath()
  for (let k = 0; k < 8; k++) g.lineTo(x + Math.sin((k / 8) * Math.PI * 2) * (k % 2 ? r * 0.38 : r), y - Math.cos((k / 8) * Math.PI * 2) * (k % 2 ? r * 0.38 : r))
  g.fill()
}

// In every part's shader: the burner's light on it when it's lit, and its own haze in place of the map's. The map's is
// your vision, a few metres on a bad day; this is out over the valley in clear air, and you can see it.
const BURNER_PARS = /* glsl */ `
  uniform float burn, veil;
  uniform vec3 sunAt, sunCol;
  varying vec3 vRig, vOut;`
const VEIL = /* glsl */ `#include <fog_fragment>
  #ifdef FAR_AIR
    gl_FragColor.rgb = mix( gl_FragColor.rgb, FAR_AIR, veil );
  #endif`
const FIRELIGHT = /* glsl */ `#include <lights_fragment_end>
  {
    vec3 toFire = vec3( 0.0, ${(BASKET.burner + 0.5).toFixed(2)}, 0.0 ) - vRig;
    float far2 = dot( toFire, toFire ) + 0.9;
    vec3 facing = normalizeSafe( gl_FrontFacing ? vOut : -vOut );
    totalEmissiveRadiance += material.diffuseColor * vec3( 1.0, 0.5, 0.18 ) * burn * 1.8 * ( 0.35 + 0.65 * max( dot( facing, toFire / sqrt( far2 ) ), 0.0 ) ) / far2;
  }`
// The cloth is thin: where the sun falls on it outside, it shows through, glowing, to whoever looks up inside; a little of
// it comes back out on the shaded side; and the burner lights it up from within like a lantern, most near its mouth.
const CLOTH = /* glsl */ `#include <lights_fragment_end>
  {
    float lit = max( dot( normalizeSafe( vOut ), sunAt ), 0.0 );
    vec3 through = gl_FrontFacing ? sunCol * 0.09 : sunCol * ( 0.1 + 0.42 * lit );
    if ( ! gl_FrontFacing ) reflectedLight.directDiffuse *= 0.2; // the near side's in the way of the sun
    float up = ( vRig.y - ${MOUTH.toFixed(1)} ) / ${(CROWN - MOUTH).toFixed(1)};
    through += vec3( 1.0, 0.56, 0.22 ) * burn * ( gl_FrontFacing ? 0.75 : 1.5 ) * exp( -2.6 * max( up, 0.0 ) );
    totalEmissiveRadiance += diffuseColor.rgb * through;
  }`

// The flame: two tongues of it, blue at the jets, white-hot, then orange and torn at the top.
const FLAME_VERTEX = /* glsl */ `
  uniform float t, burn;
  varying vec2 vUv;
  varying vec3 vN, vV;
  void main() {
    vUv = uv;
    vec3 p = position;
    float sway = uv.y * uv.y;
    p.x += sin( t * 23.0 + uv.y * 5.0 + position.z * 9.0 ) * 0.05 * sway;
    p.z += cos( t * 19.0 + uv.y * 6.0 ) * 0.05 * sway;
    p.y *= 0.35 + 0.65 * burn;
    vec4 mv = modelViewMatrix * vec4( p, 1.0 );
    vN = normalMatrix * normal;
    vV = -mv.xyz;
    gl_Position = projectionMatrix * mv;
  }`
const FLAME_FRAGMENT = /* glsl */ `
  uniform float t, burn;
  varying vec2 vUv;
  varying vec3 vN, vV;
  float h( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
  float n( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( h( i ), h( i + vec2( 1, 0 ) ), f.x ), mix( h( i + vec2( 0, 1 ) ), h( i + vec2( 1, 1 ) ), f.x ), f.y ); }
  void main() {
    float v = vUv.y, torn = n( vec2( vUv.x * 10.0, v * 4.0 - t * 11.0 ) ) * 0.65 + n( vec2( vUv.x * 22.0, v * 9.0 - t * 17.0 ) ) * 0.35;
    float face = abs( dot( vN, vV ) ) / max( length( vN ) * length( vV ), 1e-4 );
    float a = smoothstep( 0.05, 0.75, face ) * ( 1.0 - smoothstep( 0.4 + 0.5 * torn, 0.62 + 0.45 * torn, v ) ) * smoothstep( 0.0, 0.03, v );
    vec3 hot = mix( vec3( 2.4, 1.25, 0.34 ), vec3( 1.9, 0.4, 0.03 ), smoothstep( 0.15, 0.7, v ) );
    vec3 col = mix( vec3( 0.08, 0.3, 1.5 ), hot, smoothstep( 0.02, 0.16, v ) );
    gl_FragColor = vec4( col * ( 0.6 + 0.7 * torn ), 0.85 ) * a * burn; // a little solid: against a bright sky, light alone only whitens
  }`

// sun: the way to it, and its light. `home(t, into)`: where it drifts when nobody's flying it, t in seconds.
export function balloon(sky: THREE.Texture, sun: THREE.Vector3, sunCol: THREE.Color, home: (t: number, into: THREE.Vector3) => THREE.Vector3): Balloon {
  const group = new THREE.Group()
  group.userData.noShadow = true // it's never still
  const uniforms = { burn: { value: 0 }, veil: { value: 0 }, t: { value: 0 }, sunAt: { value: sun }, sunCol: { value: sunCol.clone().multiplyScalar(1 / Math.PI) } }

  const flat = pixel(128, 128, 255, 255), tan = pixel(168, 124, 72, 255)
  tan.colorSpace = THREE.SRGBColorSpace
  const dress = (m: THREE.MeshStandardMaterial, cloth = false) => {
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, uniforms)
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vRig, vOut;')
        .replace('#include <fog_vertex>', '#ifdef USE_FOG\n  vFogDepth = 0.0;\n#endif\nvRig = position; vOut = mat3( modelMatrix ) * normal;') // none of the map's haze
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>\n${BURNER_PARS}`)
        .replace('#include <lights_fragment_end>', cloth ? CLOTH : FIRELIGHT)
        .replace('#include <fog_fragment>', VEIL)
    }
    m.customProgramCacheKey = () => (cloth ? 'balloon cloth' : 'balloon')
    return m
  }
  const cloth = dress(new THREE.MeshStandardMaterial({ map: livery(), roughness: 0.66, envMap: sky, envMapIntensity: 0.25, side: THREE.DoubleSide }), true)
  const wicker = dress(new THREE.MeshStandardMaterial({ map: tan, normalMap: flat, roughness: 0.62, side: THREE.DoubleSide }))
  const leather = dress(new THREE.MeshStandardMaterial({ color: 0x4a2815, roughness: 0.55 }))
  const steel = dress(new THREE.MeshStandardMaterial({ color: 0x9aa0a4, roughness: 0.3, metalness: 0.9, envMap: sky, envMapIntensity: 0.9 }))

  const blank = blankGeometry()
  const parts = ([['envelope', cloth], ['basket', wicker], ['leather', leather], ['wires', steel]] as const).map(([name, mat]) => {
    const mesh = new THREE.Mesh(blank, mat)
    group.add(mesh)
    return [mesh, name] as const
  })

  // What the model hasn't got: a pair of burners on a bar across the frame, the pipes coiled round each; the gas in its
  // bottles between the two rows of people; and on the basket a rawhide hem, and the belts its weight hangs by.
  const at = (g: THREE.BufferGeometry, x: number, y: number, z: number) => g.translate(x, y, z)
  const metal: THREE.BufferGeometry[] = [], Y = BASKET.burner
  for (const x of [-0.12, 0.12]) metal.push(at(new THREE.CylinderGeometry(0.022, 0.022, 1.3, 8).rotateX(Math.PI / 2), x, Y - 0.08, 0))
  for (const z of [-0.24, 0.24]) {
    for (let k = 0; k < 5; k++) metal.push(at(new THREE.TorusGeometry(0.15 + k * 0.004, 0.017, 7, 22).rotateX(Math.PI / 2), 0, Y + 0.08 + k * 0.05, z))
    metal.push(at(new THREE.CylinderGeometry(0.11, 0.07, 0.1, 14), 0, Y, z), at(new THREE.CylinderGeometry(0.035, 0.035, 0.22, 8), 0, Y - 0.14, z))
    metal.push(at(new THREE.CylinderGeometry(0.012, 0.012, 0.3, 6).rotateZ(Math.PI / 2), 0.12, Y - 0.22, z)) // its blast valve
  }
  const hide: THREE.BufferGeometry[] = []
  for (const z of [-0.95, 0.95]) {
    metal.push(at(new THREE.CylinderGeometry(0.17, 0.17, 0.86, 18), 0, 0.46, z), at(new THREE.SphereGeometry(0.17, 18, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.5, 1), 0, 0.89, z), at(new THREE.CylinderGeometry(0.04, 0.04, 0.1, 8), 0, 1, z))
    for (const y of [0.2, 0.7]) hide.push(at(new THREE.CylinderGeometry(0.178, 0.178, 0.07, 18, 1, true), 0, y, z))
  }
  for (const z of [-1.15, -0.4, 0.4, 1.15]) for (const x of [-1, 1]) hide.push(at(new THREE.BoxGeometry(0.016, BASKET.rim - 0.1, 0.07), x * BASKET.x, (BASKET.rim - 0.1) / 2, z))
  for (const x of [-0.5, 0.5]) for (const z of [-1, 1]) hide.push(at(new THREE.BoxGeometry(0.07, BASKET.rim - 0.1, 0.016), x, (BASKET.rim - 0.1) / 2, z * BASKET.z))
  const hem = new THREE.Shape(), [hx, hz, r] = [BASKET.x + 0.012, BASKET.z + 0.012, 0.2]
  hem.moveTo(hx - r, hz).absarc(hx - r, hz - r, r, Math.PI / 2, 0, true).absarc(hx - r, r - hz, r, 0, -Math.PI / 2, true).absarc(r - hx, r - hz, r, -Math.PI / 2, -Math.PI, true).absarc(r - hx, hz - r, r, Math.PI, Math.PI / 2, true)
  hide.push(at(new THREE.ExtrudeGeometry(hem, { depth: 0.13, bevelEnabled: false, curveSegments: 5 }).rotateX(-Math.PI / 2), 0, -0.012, 0))
  const merge = (list: THREE.BufferGeometry[]) => mergeGeometries(list.map(g => (g.index ? g.toNonIndexed() : g)))!
  group.add(new THREE.Mesh(merge(metal), steel), new THREE.Mesh(merge(hide), leather))

  const tongue = new THREE.LatheGeometry([[0.05, 0], [0.1, 0.12], [0.17, 0.5], [0.2, 0.95], [0.17, 1.6], [0.1, 2.3], [0.02, 2.9]].map(([r, y]) => new THREE.Vector2(r, y)), 14)
  // The flap over the vent in its crown, let into the cloth
  const flap = new THREE.LatheGeometry([[1.6, 24.6], [1.1, 24.78], [0.5, 24.86], [0, 24.88]].map(([r, y]) => new THREE.Vector2(r, y)), 32)
  const { uv } = flap.attributes
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 8, 0.9)
  group.add(new THREE.Mesh(flap, cloth))

  const flame = new THREE.Mesh(
    merge([-0.24, 0.24].map(z => tongue.clone().translate(0, Y + 0.26, z))),
    new THREE.ShaderMaterial({ uniforms, vertexShader: FLAME_VERTEX, fragmentShader: FLAME_FRAGMENT, transparent: true, premultipliedAlpha: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }),
  )
  tongue.dispose()
  const pilotLight = new THREE.Mesh(merge([-0.24, 0.24].map(z => at(new THREE.SphereGeometry(0.03, 8, 6), 0, Y + 0.3, z))), new THREE.MeshBasicMaterial({ color: glow(0x4a8aff, 1.6), fog: false }))
  for (const m of [flame, pilotLight]) (m.userData.noShadow = true), group.add(m)

  const ready = fetchModel(BALLOON).then(
    m => {
      for (const [mesh, name] of parts) mesh.geometry = m.geo.get(name) ?? blank
      const from = m.mat.get('wicker')
      if (from) Object.assign(wicker, { map: from.map, normalMap: from.normalMap })
      for (const t of [flat, tan, blank]) t.dispose()
    },
    e => console.warn('balloon:', e),
  )

  const where = new THREE.Vector3() // where it is; it's drawn nearer, smaller, when that's further off than you see
  const start = new THREE.Vector3()
  let left = -Infinity // when it was let go from `start`, s
  const self: Balloon = {
    group, ready, burn: 0, flown: false,
    leave(at) {
      start.copy(at)
      left = Date.now() / 1000
      self.flown = false
    },
    update(t, eye) {
      uniforms.t.value = t % 100
      if (!self.flown) {
        const now = Date.now() / 1000, u = now - left // the same for everyone
        home(now, where)
        if (u < 100) {
          // Up off the green, over the roofs, then away to where it drifts.
          const k = THREE.MathUtils.smoothstep(u, 0, 100), climb = (where.y - start.y) * (k + 0.55 * Math.sin(Math.PI * Math.sqrt(k)) * (1 - k)) // most of it first
          where.lerpVectors(start, where, k).y = start.y + climb
        }
        const d = where.distanceTo(eye), near = Math.min(1, FAR / Math.max(d, 1))
        group.position.copy(eye).lerp(where, near)
        group.scale.setScalar(near)
        group.rotation.set(0, now * 0.02, 0)
        uniforms.veil.value = 0.32 * THREE.MathUtils.smoothstep(d, 30, 230)
        const puff = now % 11 // a burst of the burner now and then, and one as it leaves
        self.burn = u < 4 ? 1 - THREE.MathUtils.smoothstep(u, 2.5, 4) : THREE.MathUtils.smoothstep(puff, 0, 0.3) * (1 - THREE.MathUtils.smoothstep(puff, 1.6, 2.2))
      } else uniforms.veil.value = 0
      const b = self.burn * (0.9 + 0.1 * Math.sin(t * 31) * Math.sin(t * 17.3))
      uniforms.burn.value = b
      flame.visible = b > 0.02
    },
  }
  return self
}
