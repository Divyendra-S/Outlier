import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { canvasTexture, glow } from './kit'

// The helicopter: a UH-1B (vehicles/huey.glb, LICENSE.txt), on the jungle's pad and in its story. One of them a map: the
// crash flies the same one that's then found wrecked (story.ts). In metres, its skids on y 0, the mast on the y axis,
// nose to -z.
//
// Everything's built at once with blank textures and nothing to draw, so its shaders compile with the map's; the model is
// fetched the first time a map wants it and slips into the same meshes and materials when it arrives (`ready`).
export const MAST = new THREE.Vector3(0, 3.129, 0) // the rotor's hub
export const ENGINE = new THREE.Vector3(0, 2.3, 1.1) // under the cowling behind it: where it smokes
// The cabin: the floor, the benches' tops, their middles (facing each other), and the doorways' middle, out at the side.
export const CABIN = { floor: 0.65, seat: 0.95, aft: -0.4, fore: -1.6, door: [1.15, -0.84] } as const
export const DISC = 18 // rad/s: from here on the blades are too fast to see, and a blur stands in for them
const BLADE = 6.31 // m, from the hub to the tip

type Part = 'hull' | 'cabin' | 'doors' | 'slideL' | 'slideR' | 'rotor' | 'bladeA' | 'bladeB' | 'stubA' | 'stubB' | 'snapA' | 'snapB' | 'tail' | 'glass' | 'glassL' | 'glassR'
type Model = { geo: Map<string, THREE.BufferGeometry>; mat: Map<string, THREE.MeshStandardMaterial> }
let model: Promise<Model> | undefined
// Fetch the model (once; again if that failed).
function fetchModel() {
  return (model ??= new GLTFLoader().loadAsync(new URL('../vehicles/huey.glb', import.meta.url).href).then(
    gltf => {
      const m: Model = { geo: new Map(), mat: new Map() }
      gltf.scene.traverse(o => {
        if (!(o instanceof THREE.Mesh)) return
        m.geo.set(o.name, o.geometry)
        m.mat.set(o.material.name, o.material)
      })
      return m
    },
    e => {
      model = undefined
      throw e
    },
  ))
}

const pixel = (...rgba: number[]) => {
  const t = new THREE.DataTexture(new Uint8Array(rgba), 1, 1)
  t.needsUpdate = true
  return t
}
// Scorched and sooty round the engine and in patches all over, as far as `soot` says (0 clean, 1 burnt out); and its
// paint always a little uneven, so it holds up close to.
const SOOT_PARS = /* glsl */ `
  uniform float soot;
  varying vec3 vHeli;
  float sootHash(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
  float sootNoise(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(sootHash(i), sootHash(i + vec3(1, 0, 0)), f.x), mix(sootHash(i + vec3(0, 1, 0)), sootHash(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(sootHash(i + vec3(0, 0, 1)), sootHash(i + vec3(1, 0, 1)), f.x), mix(sootHash(i + vec3(0, 1, 1)), sootHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }`
const SOOT = /* glsl */ `
  float grain = sootNoise(vHeli * 17.0);
  diffuseColor.rgb *= 0.86 + 0.28 * mix(sootNoise(vHeli * vec3(3.0, 1.6, 3.0)), grain, 0.45);
  float burnt = 0.0;
  if (soot > 0.0) {
    float fire = 1.0 - smoothstep(0.5, 3.4, distance(vHeli, vec3(0.0, 2.3, 1.1)));
    float patchy = 0.65 * sootNoise(vHeli * 2.1 + 4.0) + 0.25 * sootNoise(vHeli * 6.3) + 0.1 * grain;
    burnt = soot * smoothstep(0.42, 0.78, patchy + 0.55 * fire);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.016, 0.014, 0.012), 0.93 * burnt);
  }`

export function helicopter(sky: THREE.Texture) {
  const group = new THREE.Group()
  group.rotation.order = 'YXZ' // turned, then pitched, then rolled
  const body = new THREE.Group() // tips over in the wreck
  group.add(body)

  const soot = { value: 0 }
  const white = pixel(255, 255, 255, 255), flat = pixel(128, 128, 255, 255)
  white.colorSpace = THREE.SRGBColorSpace
  const rough = pixel(255, 200, 0, 255) // ambient occlusion, roughness, metalness
  const skins = new Map<string, THREE.MeshStandardMaterial>()
  for (const name of ['body', 'cabin', 'door']) {
    const m = new THREE.MeshStandardMaterial({ map: white, normalMap: flat, aoMap: rough, roughnessMap: rough, metalnessMap: rough, metalness: 1, envMap: sky, envMapIntensity: name === 'cabin' ? 0.3 : 0.5 }) // less sky gets into the cabin
    m.onBeforeCompile = s => {
      s.uniforms.soot = soot
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vHeli;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvHeli = position;')
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>\n${SOOT_PARS}`)
        .replace('#include <map_fragment>', `#include <map_fragment>\n${SOOT}`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.95, burnt);')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - burnt;')
        .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularColor *= 1.0 - 0.8 * burnt;\nmaterial.specularColorBlended *= 1.0 - 0.8 * burnt;') // soot's dead black
    }
    m.customProgramCacheKey = () => 'heli'
    skins.set(name, m)
  }
  const glass = new THREE.MeshStandardMaterial({ color: 0x1c2624, roughness: 0.06, metalness: 0.1, transparent: true, opacity: 0.38, envMap: sky, envMapIntensity: 1.3, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false })

  // Nothing to draw yet, but with what the shaders ask for.
  const blank = new THREE.BufferGeometry()
  for (const [k, n] of [['position', 3], ['normal', 3], ['uv', 2]] as const) blank.setAttribute(k, new THREE.Float32BufferAttribute(new Float32Array(3 * n), n))
  const filled: [THREE.Mesh, Part][] = []
  const part = (name: Part, mat: THREE.Material, parent: THREE.Object3D = body) => {
    const mesh = new THREE.Mesh(blank, mat)
    filled.push([mesh, name])
    parent.add(mesh)
    return mesh
  }
  const paint = skins.get('body')!, door = skins.get('door')!
  part('hull', paint), part('cabin', skins.get('cabin')!), part('doors', door)
  const pane = (name: Part, parent?: THREE.Object3D) => {
    const mesh = part(name, glass, parent)
    mesh.userData.noShadow = true
    return mesh
  }
  const windows = pane('glass')
  const slides = (['L', 'R'] as const).map(k => {
    const g = new THREE.Group()
    body.add(g)
    part(`slide${k}`, door, g), pane(`glass${k}`, g)
    return g
  })
  const rotor = new THREE.Group() // over everyone's heads
  rotor.position.copy(MAST)
  body.add(rotor)
  part('rotor', paint, rotor)
  const still = new THREE.Group() // the blades, while you can see them
  rotor.add(still)
  const blades = [part('bladeA', paint, still), part('bladeB', paint, still)]
  const stubs = [part('stubA', paint, rotor), part('stubB', paint, rotor)] // what's left of a snapped one
  const tail = new THREE.Group()
  tail.position.set(-0.167, 3.107, 7.527)
  body.add(tail)
  const tailBlades = part('tail', door, tail)

  // The blades at speed: a smear following each of them round, and the pale ring their painted tips draw.
  const smear = canvasTexture(256, 256, g => {
    const c = g.createConicGradient(0, 128, 128)
    for (const [at, a] of [[0, 0.62], [0.06, 0.42], [0.22, 0.16], [0.44, 0.1], [0.49, 0.3], [0.5, 0.62], [0.56, 0.42], [0.72, 0.16], [0.94, 0.1], [0.99, 0.3], [1, 0.62]]) c.addColorStop(at, `rgba(22, 24, 22, ${a})`)
    g.fillStyle = c
    g.beginPath(), g.arc(128, 128, 127, 0, Math.PI * 2), g.fill()
    g.strokeStyle = 'rgba(190, 186, 170, 0.14)'
    g.lineWidth = 9
    g.beginPath(), g.arc(128, 128, 96, 0, Math.PI * 2), g.stroke()
  })
  const blur = new THREE.MeshBasicMaterial({ map: smear, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true })
  const disc = new THREE.Mesh(new THREE.CircleGeometry(BLADE, 48).rotateX(-Math.PI / 2).translate(0, 0.4, 0), blur)
  rotor.add(disc)
  const tailDisc = new THREE.Mesh(new THREE.CircleGeometry(1.1, 24).rotateY(Math.PI / 2), blur)
  tail.add(tailDisc)

  // The instruments, which the model hasn't got: lit dials across the panel in front of the pilots.
  const dials = canvasTexture(512, 216, g => {
    g.fillStyle = '#17191a'
    g.fillRect(0, 0, 512, 216)
    for (let j = 0; j < 3; j++)
      for (let i = 0; i < 8; i++) {
        const x = 32 + i * 64, y = 38 + j * 70, r = i === 2 || i === 5 ? 30 : 25
        g.fillStyle = '#2c3032', g.beginPath(), g.arc(x, y, r + 3, 0, 7), g.fill()
        g.fillStyle = '#060707', g.beginPath(), g.arc(x, y, r, 0, 7), g.fill()
        if (j === 0 && (i === 2 || i === 5)) { // the horizon
          g.save(), g.beginPath(), g.arc(x, y, r - 3, 0, 7), g.clip()
          g.fillStyle = '#4a86a8', g.fillRect(x - r, y - r, 2 * r, r), g.fillStyle = '#6a4a2a', g.fillRect(x - r, y, 2 * r, r)
          g.restore()
        }
        g.strokeStyle = '#d8e0d0', g.lineWidth = 1.5
        for (let k = 0; k < 10; k++) {
          const a = 2.4 + (k / 9) * 4.6
          g.beginPath(), g.moveTo(x + Math.cos(a) * (r - 6), y + Math.sin(a) * (r - 6)), g.lineTo(x + Math.cos(a) * (r - 2), y + Math.sin(a) * (r - 2)), g.stroke()
        }
        const a = 2.4 + ((i * 7 + j * 5) % 9) * 0.5
        g.strokeStyle = '#ffd890', g.lineWidth = 2.5
        g.beginPath(), g.moveTo(x, y), g.lineTo(x + Math.cos(a) * (r - 7), y + Math.sin(a) * (r - 7)), g.stroke()
      }
  })
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 0.35).translate(0.14, 1.235, -2.54), new THREE.MeshStandardMaterial({ map: dials, roughness: 0.5, emissive: 0xffffff, emissiveMap: dials, emissiveIntensity: 0.35 }))
  panel.userData.noShadow = true
  body.add(panel)

  // Lights: one in the cabin, red and green at its sides, white on its tail.
  const light = (color: number, r: number, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8).translate(x, y, z), new THREE.MeshBasicMaterial({ color: glow(color, 1.4) }))
    body.add(m)
    return m
  }
  const lamp = light(0xffc878, 0.035, 0, 1.93, -1.0)
  const running = [light(0xff1818, 0.05, -1.01, 1.87, -1.55), light(0x18ff38, 0.05, 1.01, 1.87, -1.55), light(0xffffff, 0.05, 0, 3.27, 7.83)]

  const ready = fetchModel().then(
    m => {
      for (const [mesh, name] of filled) mesh.geometry = m.geo.get(name) ?? blank
      for (const [name, mat] of skins) {
        const from = m.mat.get(name)
        if (from) Object.assign(mat, { map: from.map, normalMap: from.normalMap, aoMap: from.aoMap, roughnessMap: from.roughnessMap, metalnessMap: from.metalnessMap })
      }
      for (const t of [white, flat, rough, blank]) t.dispose()
    },
    e => console.warn('helicopter:', e),
  )

  const self = {
    group, body, rotor, blades, stubs, slides, windows, lamp, running, soot, ready,
    // For the wreckage: what snapped off each blade, and a door.
    snapped: (name: 'snapA' | 'snapB', parent: THREE.Object3D) => part(name, paint, parent),
    door: (name: 'slideL' | 'slideR', parent: THREE.Object3D) => part(name, door, parent),
    // The sliding doors, port and starboard: 0 shut, 1 all the way back along the hull.
    open(port: number, starboard: number) {
      slides[0].position.set(-0.06 * Math.min(1, port * 5), 0, 1.22 * port)
      slides[1].position.set(0.06 * Math.min(1, starboard * 5), 0, 1.22 * starboard)
    },
    // Every frame: both rotors on by `dt` s at `spin` rad/s (the tail's five times as fast).
    turn(spin: number, dt: number) {
      const fast = spin > DISC
      disc.visible = tailDisc.visible = fast
      still.visible = tailBlades.visible = !fast
      if (!spin) return
      rotor.rotation.y = (rotor.rotation.y + spin * dt) % (Math.PI * 2)
      tail.rotation.x = (tail.rotation.x + spin * 5 * dt) % (Math.PI * 2)
    },
  }
  self.turn(0, 0)
  return self
}

// What's solid of it, as plain shapes in its own frame: upright walls the shape of the fuselage seen from above, from the
// ground up, so nobody gets wedged under its belly or its tail, and tapering straight into the boom (in a sharp corner
// you'd shake). `lean` (m) more on the starboard side, where the wreck leans over.
export function heliSolid(lean = 0) {
  const side: [z: number, half: number][] = [[-3.36, 0.25], [-3.15, 0.6], [-2.75, 0.9], [-2.2, 1.08], [-1.5, 1.17], [0.1, 1.17], [3, 0.3], [7.4, 0.12]]
  const shape = new THREE.Shape([...side.map(([z, w]) => new THREE.Vector2(-w, -z)), ...side.map(([z, w]) => new THREE.Vector2(w + lean * Math.min(1, w), -z)).reverse()])
  return [
    new THREE.ExtrudeGeometry(shape, { depth: 2.3, bevelEnabled: false }).rotateX(-Math.PI / 2),
    new THREE.BoxGeometry(2.6, 0.5, 0.72).translate(0, 1.5, 4.85), // the tailplane, at head height
  ]
}
