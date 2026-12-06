import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Item, MapId } from '../../shared/maps'

// The crew: original stylised people, chunky and readable from across a room. A round helmet in the player's color with
// a dark glass faceplate and two glowing eyes that blink and look about; a padded suit, chest plate, backpack, gloves and
// big boots. Feet at y 0, facing -z. Each map dresses them: the city's crew wear an antenna and crest, the jungle's a
// bush hat, headlamp and bedroll, the Moon's a comms headset, and outside a white space suit over it.
//
// Every part of a body shares one material: its geometry carries what each part is (vertex color, or `tint` for the
// player's color; roughness and metalness; glow), so a whole person is seven draw calls whatever they wear.

const HIP = 0.84 // m: the legs swing from here, and the body leans from here
const NECK = 1.44
const SHOULDER = 1.38
const H = 0.2 // the helmet's centre over the neck
const EYES = new THREE.Vector3(0, H + 0.01, -0.232) // in the head: the eyes' centre (they blink about it)

// Per map: the glow of eyes and lights, and the rim light that picks people out of the dark
// (and the light on your own arms: sky, ground, intensity)
const LOOK: Record<MapId, { eyes: number; accent: number; rim: number; rimK: number; trim: number; arms: [number, number, number] }> = {
  cyberpunk: { eyes: 0x7ff6ff, accent: 0xff3cac, rim: 0xff5ad0, rimK: 0.12, trim: 0x252a35, arms: [0xb4bcff, 0x46203e, 1.7] },
  jungle: { eyes: 0xffcf7a, accent: 0xffb050, rim: 0xffd2a0, rimK: 0.05, trim: 0x2e2b26, arms: [0xffe6c0, 0x2a3a20, 1.8] },
  moon: { eyes: 0xc8ecff, accent: 0x8fd0ff, rim: 0x9ab8ff, rimK: 0.08, trim: 0x2b303b, arms: [0xe8eeff, 0x40485a, 2.4] },
  desert: { eyes: 0xffd890, accent: 0xe8b860, rim: 0xffc890, rimK: 0.11, trim: 0x3a3026, arms: [0x9aa0d8, 0x6a4a30, 2] },
  town: { eyes: 0xffd890, accent: 0xe8b860, rim: 0xfff0d8, rimK: 0.05, trim: 0x3a3428, arms: [0xfff0d8, 0x3a4a2a, 1.8] },
}

type Paint = { c?: number; s?: number; r?: number; m?: number; e?: number } // c: a fixed color (else the player's, times s); r, m: roughness, metalness; e: glow
// A shape painted for the crew material. Non-indexed with just the attributes the material reads, so any parts merge.
function part(geo: THREE.BufferGeometry, { c, s = 1, r = 0.55, m = 0.04, e = 0 }: Paint = {}) {
  const g = geo.index ? geo.toNonIndexed() : geo
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k)
  const n = g.attributes.position.count
  const col = c === undefined ? new THREE.Color(s, s, s) : new THREE.Color(c)
  const fill = (size: number, v: number[]) => {
    const a = new Float32Array(n * size)
    for (let i = 0; i < a.length; i++) a[i] = v[i % size]
    return new THREE.BufferAttribute(a, size)
  }
  g.setAttribute('color', fill(3, col.toArray()))
  g.setAttribute('tint', fill(1, [c === undefined ? 1 : 0]))
  g.setAttribute('pbr', fill(2, [r, m]))
  g.setAttribute('emit', fill(1, [e]))
  return g
}
const rbox = (w: number, h: number, d: number, r: number, seg = 1) => new RoundedBoxGeometry(w, h, d, seg, r)
const sphere = (r: number, w = 16, h = 10) => new THREE.SphereGeometry(r, w, h)
const cyl = (r: number, h: number, n = 14, r2 = r) => new THREE.CylinderGeometry(r, r2, h, n)

// The shapes of one map's crew, built once and shared by everyone.
type Rig = { leg: THREE.BufferGeometry; spine: THREE.BufferGeometry; arm: THREE.BufferGeometry; head: THREE.BufferGeometry; eyes: THREE.BufferGeometry; dead: THREE.BufferGeometry; eva?: THREE.BufferGeometry; bubble?: THREE.BufferGeometry }
const rigs = new Map<MapId, Rig>()
function rig(style: MapId): Rig {
  const old = rigs.get(style)
  if (old) return old
  const L = LOOK[style]
  const trim: Paint = { c: L.trim, r: 0.42, m: 0.35 }
  const rubber: Paint = { c: 0x17191f, r: 0.75, m: 0 }
  const metal: Paint = { c: 0xc4c8d0, r: 0.25, m: 0.9 }
  const glass: Paint = { c: 0x05070b, r: 0.06, m: 0.7 }
  const lit: Paint = { c: L.eyes, r: 0.5, m: 0, e: 1.1 }
  const hot: Paint = { c: L.accent, r: 0.5, m: 0, e: 1.3 }
  const Y = (y: number) => y - HIP // spine space, from the body's height
  const merge = (parts: THREE.BufferGeometry[]) => mergeGeometries(parts)!

  // Legs, from the hip: a padded leg, knee pad, chunky boot on a pale sole
  const leg = [
    part(new THREE.CapsuleGeometry(0.105, 0.44, 3, 12).translate(0, -0.36, 0)),
    part(rbox(0.13, 0.12, 0.06, 0.025).translate(0, -0.42, -0.095), trim),
    part(rbox(0.2, 0.17, 0.3, 0.07, 2).translate(0, -0.74, -0.035), rubber),
    part(rbox(0.21, 0.05, 0.31, 0.02).translate(0, -0.815, -0.035), { c: 0xd2ccc0, r: 0.8 }),
  ]
  // The body, from the waist: a rounded torso, shorts, belt and buckle, chest plate with a status light, shoulder pads,
  // collar, and a backpack with two light strips
  const profile = [[0, 0.8], [0.17, 0.81], [0.205, 0.86], [0.225, 0.98], [0.25, 1.14], [0.255, 1.24], [0.235, 1.34], [0.19, 1.41], [0.1, 1.46], [0, 1.47]]
  const spine = [
    part(new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, Y(y))), 22).scale(1, 1, 0.74)),
    part(sphere(0.2).scale(1, 0.62, 0.8).translate(0, Y(0.83), 0), { s: 0.78 }),
    part(cyl(0.216, 0.07, 22).scale(1, 1, 0.76).translate(0, Y(0.9), 0), trim),
    part(rbox(0.1, 0.065, 0.03, 0.01).translate(0, Y(0.9), -0.166), metal),
    part(rbox(0.3, 0.17, 0.07, 0.025).translate(0, Y(1.2), -0.168), trim),
    part(rbox(0.075, 0.028, 0.02, 0.008).translate(0.072, Y(1.235), -0.204), lit),
    part(rbox(0.03, 0.028, 0.02, 0.008).translate(-0.02, Y(1.235), -0.204), hot),
    part(sphere(0.115, 14, 9).scale(1, 0.8, 1).translate(-0.27, Y(1.37), 0), { s: 0.86 }),
    part(sphere(0.115, 14, 9).scale(1, 0.8, 1).translate(0.27, Y(1.37), 0), { s: 0.86 }),
    part(new THREE.TorusGeometry(0.115, 0.04, 6, 20).rotateX(Math.PI / 2).translate(0, Y(1.45), 0), trim),
    part(rbox(0.34, 0.42, 0.15, 0.05, 2).translate(0, Y(1.16), 0.2), { c: 0x3a404c, r: 0.5, m: 0.3 }),
    part(rbox(0.035, 0.28, 0.02, 0.01).translate(-0.09, Y(1.16), 0.278), lit),
    part(rbox(0.035, 0.28, 0.02, 0.01).translate(0.09, Y(1.16), 0.278), lit),
  ]
  // Arms, from the shoulder: sleeve, cuff, a rounded glove with its thumb forward
  const arm = [
    part(new THREE.CapsuleGeometry(0.074, 0.4, 3, 10).translate(0, -0.29, 0)),
    part(cyl(0.086, 0.06, 18).translate(0, -0.5, 0), trim),
    part(sphere(0.075, 12, 9).scale(1, 1.2, 0.85).translate(0, -0.6, 0), rubber),
    part(new THREE.CapsuleGeometry(0.026, 0.04, 2, 6).rotateX(0.5).translate(0, -0.575, -0.06), rubber),
  ]
  // The head, from the neck: helmet, faceplate, ear pods with glowing rings
  const head = [
    part(sphere(0.245, 26, 18).scale(1, 0.96, 1).translate(0, H, 0), { r: 0.38 }),
    part(new THREE.SphereGeometry(0.251, 22, 12, Math.PI * 1.5 - 1.1, 2.2, Math.PI / 2 - 0.62, 1.22).scale(1, 0.96, 1).translate(0, H, 0), glass),
    ...[-1, 1].flatMap(x => [
      part(cyl(0.07, 0.07, 16).rotateZ(Math.PI / 2).translate(x * 0.238, H - 0.01, 0.01), trim),
      part(new THREE.TorusGeometry(0.045, 0.01, 4, 14).rotateY(Math.PI / 2).translate(x * 0.274, H - 0.01, 0.01), hot),
    ]),
  ]
  // Two glowing pills on the glass, turned to follow its curve; a body's are crosses
  const eyes = mergeGeometries([-1, 1].map(x => new THREE.CapsuleGeometry(0.026, 0.05, 3, 8).scale(1, 1, 0.45).rotateY(-x * 0.33).translate(x * 0.08, 0, 0)))!
  const dead = mergeGeometries([-1, 1].flatMap(x => [1, -1].map(k => new THREE.BoxGeometry(0.085, 0.02, 0.012).rotateZ((k * Math.PI) / 4).rotateY(-x * 0.33).translate(x * 0.08, 0, 0))))!
  let eva: THREE.BufferGeometry[] | undefined, bubble: THREE.BufferGeometry | undefined

  if (style === 'cyberpunk') {
    // an antenna with a hot tip, a crest along the helmet, a neon strip round the belt
    head.push(
      part(cyl(0.008, 0.22, 6, 0.011).translate(0.16, H + 0.25, 0.08), metal),
      part(sphere(0.02, 10, 8).translate(0.16, H + 0.37, 0.08), hot),
      part(rbox(0.04, 0.07, 0.34, 0.015).translate(0, H + 0.222, 0.03), trim),
    )
    spine.push(part(cyl(0.219, 0.014, 28).scale(1, 1, 0.76).translate(0, Y(0.875), 0), hot))
  } else if (style === 'jungle') {
    // a bush hat with a headlamp, a bedroll on the pack, a canteen on the belt
    const hat: Paint = { c: 0xb39a6e, r: 0.9 }
    head.push(
      part(new THREE.SphereGeometry(0.255, 20, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.62, 1).translate(0, H + 0.1, 0), hat),
      part(cyl(0.258, 0.05, 20).translate(0, H + 0.125, 0), { c: 0x4a3626, r: 0.8 }),
      part(cyl(0.37, 0.022, 22, 0.39).translate(0, H + 0.1, 0), hat),
      part(cyl(0.042, 0.05, 14).rotateX(Math.PI / 2).translate(0, H + 0.15, -0.255), trim),
      part(cyl(0.03, 0.01, 14).rotateX(Math.PI / 2).translate(0, H + 0.15, -0.282), { c: 0xfff0b0, e: 1.6 }),
    )
    spine.push(
      part(cyl(0.075, 0.42, 16).rotateZ(Math.PI / 2).translate(0, Y(1.42), 0.22), { c: 0x6b7a45, r: 0.9 }),
      ...[-1, 1].map(x => part(new THREE.TorusGeometry(0.078, 0.012, 6, 16).rotateY(Math.PI / 2).translate(x * 0.12, Y(1.42), 0.22), { c: 0x3a2a1a, r: 0.8 })),
      part(cyl(0.055, 0.13, 14).translate(0.215, Y(0.86), 0.06), { c: 0x56603a, r: 0.6, m: 0.3 }),
    )
  } else if (style === 'town') {
    // a straw hat against the summer sun, a ribbon round it
    const straw: Paint = { c: 0xd8bc78, r: 0.95 }
    head.push(
      part(cyl(0.262, 0.17, 20).translate(0, H + 0.18, 0), straw),
      part(cyl(0.268, 0.045, 20).translate(0, H + 0.13, 0), { c: 0x3a5a8a, r: 0.8 }),
      part(cyl(0.37, 0.02, 24, 0.39).translate(0, H + 0.1, 0), straw),
    )
  } else {
    // a comms headset's mic; outside, a space suit: a glass bubble (the head turns inside it), the gold sun visor half
    // down (the eyes show under it), a collar ring, the life-support pack, two lamps
    head.push(part(rbox(0.016, 0.016, 0.15, 0.006).translate(-0.255, H - 0.06, -0.1), trim), part(sphere(0.02, 10, 8).translate(-0.255, H - 0.06, -0.175), rubber))
    const shell: Paint = { c: 0xe8eaee, r: 0.6, m: 0.05 }
    const c = new THREE.Vector3(0, Y(1.64), -0.01)
    eva = [
      part(new THREE.SphereGeometry(0.336, 24, 8, Math.PI * 1.5 - 0.95, 1.9, 0.42, 0.72).translate(c.x, c.y, c.z), { c: 0xd8a640, r: 0.2, m: 1, e: 0.18 }),
      part(new THREE.TorusGeometry(0.21, 0.05, 8, 24).rotateX(Math.PI / 2).translate(0, Y(1.45), 0), shell),
      part(rbox(0.46, 0.6, 0.24, 0.06, 2).translate(0, Y(1.18), 0.27), shell),
      ...[-1, 1].map(x => part(rbox(0.07, 0.05, 0.06, 0.015).translate(x * 0.22, Y(1.82), -0.16), { c: 0xfff2dc, e: 1.8 })),
    ]
    bubble = new THREE.SphereGeometry(0.33, 24, 16).translate(c.x, c.y, c.z)
  }
  const r: Rig = { leg: merge(leg), spine: merge(spine), arm: merge(arm), head: merge(head), eyes, dead, eva: eva && merge(eva), bubble }
  rigs.set(style, r)
  return r
}

// The crew material: a MeshStandardMaterial whose color, roughness, metalness and glow come from the geometry (parts
// marked `tint` take the material's color: the player's), plus a rim light.
export const rim = { value: new THREE.Color() }
let env: THREE.Texture | null = null
export const sky = () => env // the map's sky, for the figures' sheen (figures.ts)
function crewMat(color: number) {
  const m = new THREE.MeshStandardMaterial({ color, vertexColors: true, envMap: env, envMapIntensity: 0.3 })
  m.onBeforeCompile = s => {
    s.uniforms.rim = rim
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float tint;\nattribute vec2 pbr;\nattribute float emit;\nvarying float vTint;\nvarying vec2 vPbr;\nvarying float vEmit;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTint = tint; vPbr = pbr; vEmit = emit;')
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 rim;\nvarying float vTint;\nvarying vec2 vPbr;\nvarying float vEmit;')
      .replace('#include <color_fragment>', 'diffuseColor.rgb = mix(vColor.rgb, diffuse * vColor.rgb, vTint);')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vPbr.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vPbr.y;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * vEmit;')
      // edges facing away from you catch a little light: people stand out against a dark room
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\ntotalEmissiveRadiance += rim * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 4.0) * step(vEmit, 0.0);')
  }
  m.customProgramCacheKey = () => 'crew'
  return m
}

// A soft dark patch under each person's feet: their shadow (the moon's shadows are drawn once per map, and people move).
const blobGeo = new THREE.PlaneGeometry(0.95, 0.95).rotateX(-Math.PI / 2).translate(0, 0.015, 0)
const blobMat = (() => {
  const c = Object.assign(document.createElement('canvas'), { width: 64, height: 64 })
  const g = c.getContext('2d')!
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  grad.addColorStop(0, 'rgba(0,0,0,0.75)')
  grad.addColorStop(0.5, 'rgba(0,0,0,0.4)')
  grad.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, 64, 64)
  return new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
})()
export function shadowBlob() {
  const blob = new THREE.Mesh(blobGeo, blobMat)
  blob.raycast = () => {} // not something to aim at
  return blob
}

// Your own arms (made once) follow the map: its sky in their sheen, its colors on the wrist screen, its light on them.
const wrists: THREE.MeshBasicMaterial[] = []
const sleeves: THREE.MeshStandardMaterial[] = []
const armLights: THREE.HemisphereLight[] = []
const glow = (c: number, k: number) => new THREE.Color(c).multiplyScalar(k)
// Set up for a map: its sky in the helmets' glass, its rim light. Call before building anyone for it.
let dressed: [MapId, THREE.Texture] | undefined
export function look(style: MapId, sky: THREE.Texture) {
  dressed = [style, sky]
  const L = LOOK[style]
  env = sky
  rim.value.setHex(L.rim).multiplyScalar(L.rimK)
  for (const w of wrists) w.color.setHex(L.eyes)
  for (const m of sleeves) (m.envMap = sky), (m.needsUpdate = true)
  for (const l of armLights) l.color.setHex(L.arms[0]), l.groundColor.setHex(L.arms[1]), (l.userData.intensity = l.intensity = L.arms[2])
}

// What you carry between the steps of a task: small, simple, and each with a lit part so it reads in the dark.
const items = new Map<Item, () => THREE.Object3D>()
function itemMesh(kind: Item): THREE.Object3D {
  if (!items.has(kind)) {
    const std = (color: number, roughness = 0.5, metalness = 0.3) => new THREE.MeshStandardMaterial({ color, roughness, metalness })
    const glowing = (color: number, k = 1.6) => new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k) })
    const parts: [THREE.BufferGeometry, THREE.Material][] =
      kind === 'ice' ? [[cyl(0.055, 0.26, 16), std(0xc8ccd2, 0.35, 0.7)], [cyl(0.058, 0.14, 16), glowing(0x8ae8ff, 1.3)], [cyl(0.06, 0.03, 16).translate(0, 0.13, 0), std(0x30343a)]] // a steel canister, the core glowing through a window
      : kind === 'canister' ? [[cyl(0.07, 0.24, 16), std(0xd04a2a, 0.5, 0.4)], [cyl(0.072, 0.03, 16), std(0xf0e8d8)], [cyl(0.02, 0.04, 8).translate(0, 0.14, 0), std(0x30343a)]]
      : kind === 'sample' ? [[sphere(0.08, 14, 10).scale(1, 1.3, 0.8), new THREE.MeshStandardMaterial({ color: 0xe8eef2, roughness: 0.2, transparent: true, opacity: 0.55 })], [new THREE.DodecahedronGeometry(0.045), std(0x6a665e, 1, 0)], [rbox(0.06, 0.02, 0.012, 0.004).translate(0, 0.09, -0.06), glowing(0xffc43d)]] // a sealed bag with a rock in it, a tag
      : kind === 'drive' ? [[rbox(0.09, 0.14, 0.03, 0.008), std(0x1c1f25, 0.4, 0.5)], [rbox(0.06, 0.012, 0.032, 0.004).translate(0, 0.04, 0), glowing(0x40e0ff)]]
      : [[rbox(0.09, 0.17, 0.07, 0.01), std(0x2a2c30, 0.5, 0.4)], [rbox(0.092, 0.05, 0.072, 0.008), glowing(0xffd040, 1.2)]] // cell: a battery, its charge band lit
    items.set(kind, () => {
      const g = new THREE.Group()
      for (const [geo, mat] of parts) g.add(Object.assign(new THREE.Mesh(geo, mat), { castShadow: false }))
      return g
    })
  }
  return items.get(kind)!()
}
// Put an item in a hand (the joint it hangs from), or take it away.
export function holder(hand: THREE.Object3D, at: THREE.Vector3) {
  let kind: Item | undefined, held: THREE.Object3D | undefined
  return (k?: Item) => {
    if (k === kind) return
    kind = k
    if (held) hand.remove(held)
    held = k && itemMesh(k)
    if (held) held.position.copy(at), hand.add(held)
  }
}

export type Character = ReturnType<typeof character>
export const STRIDE = 2.25 // walk-cycle radians per metre: a footstep every 1.4 m, about 3 a second at full speed

// `data` becomes every mesh's userData, so a raycast hit on any part finds who (or whose body) it is.
export function character(style: MapId, color: number, data: object) {
  const r = rig(style)
  const body = crewMat(color)
  const eyeMat = new THREE.MeshBasicMaterial({ color: glow(LOOK[style].eyes, 1.3) })
  const mats: THREE.Material[] = [body, eyeMat]
  const group = new THREE.Group()
  const root = new THREE.Group() // the walk drops the hips: everything but the blob moves with it
  group.add(root)
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D) => {
    const mesh = new THREE.Mesh(geo, mat)
    mesh.userData = data // casts no shadow: the world's are drawn once (people move), so the blob at their feet does it
    parent.add(mesh)
    return mesh
  }
  const joint = (parent: THREE.Object3D, x: number, y: number) => {
    const j = new THREE.Group()
    j.position.set(x, y, 0)
    parent.add(j)
    return j
  }
  const legs = [joint(root, -0.1, HIP), joint(root, 0.1, HIP)]
  for (const l of legs) add(r.leg, body, l)
  const spine = joint(root, 0, HIP)
  add(r.spine, body, spine)
  const arms = [joint(spine, -0.3, SHOULDER - HIP), joint(spine, 0.3, SHOULDER - HIP)]
  for (const a of arms) add(r.arm, body, a)
  const head = joint(spine, 0, NECK - HIP)
  add(r.head, body, head)
  const eyes = add(r.eyes, eyeMat, head)
  eyes.position.copy(EYES)
  eyes.castShadow = false
  const eva = new THREE.Group() // the space suit, on outside
  eva.visible = false
  spine.add(eva)
  if (r.eva && r.bubble) {
    const bubble = new THREE.MeshStandardMaterial({ color: 0xcfe0ee, transparent: true, opacity: 0.22, roughness: 0.04, metalness: 0.5, depthWrite: false, envMap: env, envMapIntensity: 1.4 })
    add(r.eva, body, eva)
    add(r.bubble, bubble, eva).castShadow = false
    mats.push(bubble)
  }
  const blob = shadowBlob()
  group.add(blob)
  return {
    group, root, spine, head, legs, arms, eyes, blob, suit: body, mats,
    anim: undefined as ((phase: number, amount: number, t: number, sprint?: number, air?: number) => void) | undefined, // a figure's own walk/run (figures.ts)
    sit: undefined as (() => void) | undefined, // a figure sitting down (the crew bend their legs: story.ts)
    lie: 0.28, // m: how high a body's middle lies off the floor (on the backpack)
    carry: holder(arms[1], new THREE.Vector3(0, -0.66, -0.07)), // in the right hand
    seed: Math.random() * 10,
    suited: (on: boolean) => void (eva.visible = on),
    // A body: crosses for eyes, the head lolled to one side, no blob (it lies flat)
    dead: () => void ((eyes.geometry = r.dead), (head.rotation.z = 0.35), (blob.visible = false)),
  }
}

// Walk cycle: `phase` advances with distance walked, `amount` (0..1) is how fast. At rest they breathe, look about and
// blink. Straight legs swinging out would lift the feet off the floor, so the hips drop by as much: the walk's bob.
export function pose(c: Character, phase: number, amount: number, t: number, sprint = 0, air = 0) {
  if (c.anim) return c.anim(phase, amount, t, sprint, air)
  const s = Math.sin(phase) * 0.55 * amount
  c.legs[0].rotation.x = s
  c.legs[1].rotation.x = -s
  c.arms[0].rotation.x = -s * 0.9
  c.arms[1].rotation.x = s * 0.9
  c.root.position.y = -HIP * (1 - Math.cos(s))
  const rest = 1 - amount
  c.spine.rotation.x = 0.08 * amount + Math.sin(t * 1.7 + c.seed) * 0.015 * rest // lean into the walk; breathe at rest
  c.spine.rotation.y = Math.sin(phase) * 0.12 * amount // the shoulders turn against the hips
  c.head.rotation.y = -c.spine.rotation.y + (Math.sin(t * 0.37 + c.seed * 3) * 0.6 + Math.sin(t * 0.91 + c.seed) * 0.4) * 0.4 * rest
  c.head.rotation.x = -0.06 * amount + Math.sin(t * 0.53 + c.seed * 2) * 0.06 * rest
  const out = 0.1 + Math.sin(t * 1.5 + c.seed) * 0.025
  c.arms[0].rotation.z = -out
  c.arms[1].rotation.z = out
  const b = (t + c.seed * 7) % (2.6 + (c.seed % 2)) // a blink every 3 s or so
  c.eyes.scale.y = b < 0.12 ? 0.12 : 1
}

export function ghostly(c: { mats: THREE.Material[] }, on: boolean) {
  for (const m of c.mats) {
    const glass = (m.userData.opacity ??= m.transparent ? m.opacity : 1) < 1 // the helmet bubble: always see-through
    Object.assign(m, { transparent: on || glass, opacity: m.userData.opacity * (on ? 0.35 : 1), depthWrite: !on && !glass })
  }
}

// Your own forearms in first person, in camera space. main.ts draws them over the world so they never sink into walls.
// Sleeves in your color, cuffs, rounded gloves (the knuckles toward you), a glowing screen on the left wrist.
export function hands() {
  const suit = crewMat(0xffffff)
  const glove = crewMat(0x262a33)
  // the wrist screen: a pulse trace and a few readouts, white, tinted the map's color
  const c = Object.assign(document.createElement('canvas'), { width: 64, height: 56 })
  const g = c.getContext('2d')!
  g.fillStyle = '#0a0d12'
  g.fillRect(0, 0, 64, 56)
  g.strokeStyle = '#fff'
  g.lineWidth = 2.5
  g.beginPath()
  for (const [x, y] of [[4, 30], [20, 30], [25, 18], [31, 42], [36, 24], [40, 30], [60, 30]]) g.lineTo(x, y)
  g.stroke()
  g.fillStyle = '#fff'
  for (let i = 0; i < 5; i++) g.fillRect(6 + i * 11, 46, 7, 4 - (i % 2) * 2)
  g.fillRect(6, 7, 22, 4)
  g.fillRect(48, 6, 9, 6)
  const map = new THREE.CanvasTexture(c)
  map.colorSpace = THREE.SRGBColorSpace
  const screen = new THREE.MeshBasicMaterial({ map, color: 0x7ff6ff })
  const light = new THREE.HemisphereLight(0xffffff, 0x404050, 2.5) // main.ts dims it with the lights out
  wrists.push(screen)
  sleeves.push(suit, glove)
  armLights.push(light)
  const sleeve = mergeGeometries([
    part(new THREE.CapsuleGeometry(0.07, 0.42, 4, 16).translate(0, -0.3, 0)),
    part(cyl(0.082, 0.07, 24).translate(0, -0.52, 0), { c: 0x2b303b, r: 0.42, m: 0.35 }),
  ])!
  const housing = part(rbox(0.075, 0.068, 0.03, 0.01).translate(0, -0.465, -0.078), { c: 0x14161b, r: 0.3, m: 0.4 })
  const display = new THREE.PlaneGeometry(0.06, 0.052).rotateY(Math.PI).translate(0, -0.465, -0.0935) // facing -z: up, toward you
  const group = new THREE.Group()
  const fists: THREE.Mesh[] = []
  const skin: THREE.Mesh[] = [] // the arms themselves, not what's in the hand
  const arms = [-1, 1].map(side => {
    // the glove's own frame: its centre at the origin, so it can grow (a space suit's) without leaving the wrist
    const mitt = mergeGeometries([
      part(sphere(0.07, 24, 18).scale(1.05, 1.22, 0.82)),
      part(rbox(0.12, 0.045, 0.045, 0.018).translate(0, -0.04, -0.035)), // knuckles
      part(new THREE.CapsuleGeometry(0.026, 0.05, 4, 10).rotateZ(side * 0.5).rotateX(0.4).translate(-side * 0.06, 0.01, 0.01)), // thumb, inward
    ])!
    const fist = new THREE.Mesh(mitt, glove)
    fist.position.y = -0.6
    fists.push(fist)
    const a = new THREE.Group().add(new THREE.Mesh(sleeve, suit), fist)
    if (side < 0) a.add(new THREE.Mesh(housing, suit), new THREE.Mesh(display, screen))
    skin.push(...(a.children as THREE.Mesh[]))
    a.rotation.set(1.85, 0, side * -0.06) // from below the screen edge, reaching ahead
    group.add(a)
    return a
  })
  // a space suit's big white gloves
  const gloves = (on: boolean) => {
    glove.color.setHex(on ? 0xe8eaee : 0x262a33)
    for (const f of fists) f.scale.setScalar(on ? 1.35 : 1)
  }
  // Out of sight while you play (only what you carry shows, where your hand would be); a cutscene shows them.
  const shown = (on: boolean) => skin.forEach(m => (m.visible = on))
  shown(false)
  if (dressed) look(...dressed) // made after the map was: dress them for it now
  return { group, arms, suit, gloves, shown, light, mats: [suit, glove, screen], carry: holder(arms[1], new THREE.Vector3(0, -0.6, -0.11)) }
}
