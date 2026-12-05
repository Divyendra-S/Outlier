import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js'
import type { MapId } from '../../shared/maps'
import { SKINS } from '../../shared/types'
import { character, holder, rim, shadowBlob, sky, type Character } from './character'

// Who else you can be (picked in the lobby, SKINS in shared/types.ts): Grab3D's figures in people/ (LICENSE.txt), all
// on one 24-bone rig with a walk clip. A figure is fetched the first time someone in the room has picked it, and till
// it's in they're drawn as the crew. Every copy shares its geometry and textures; each has its own material (a ghost
// fades its own) and its own skeleton.
//
// The walk is their own clip, its time led by the distance walked (the crew's stride phase), so the feet keep up with
// the ground at any speed; standing still is two of its frames half a step apart, mixed: left and right even out. No root motion, no clips playing
// on their own: one mixer.update(0) per person a frame.

export const SKIN_NAMES: Record<(typeof SKINS)[number], string> = { crew: 'Crew', astronaut: 'Astronaut', wizard: 'Wizard', ninja: 'Ninja', knight: 'Knight', cyborg: 'Cyborg' }
const URLS: Partial<Record<(typeof SKINS)[number], string>> = {
  astronaut: new URL('./people/astronaut.glb', import.meta.url).href,
  wizard: new URL('./people/wizard.glb', import.meta.url).href,
  ninja: new URL('./people/ninja.glb', import.meta.url).href,
  knight: new URL('./people/knight.glb', import.meta.url).href,
  cyborg: new URL('./people/cyborg.glb', import.meta.url).href,
}
const TAU = Math.PI * 2
export const ASTRONAUT = SKINS.indexOf('astronaut') // anyone in a space suit, outside on the Moon, is drawn as this
export let STAND = 0 // standing: this frame of the walk's cycle and the one half a cycle on, half each

type Template = { scene: THREE.Object3D; mat: THREE.MeshStandardMaterial; walk: THREE.AnimationClip; run?: THREE.AnimationClip; still: THREE.AnimationClip[] }
const templates = new Map<number, Template>()
const loading = new Set<number>()
const loader = new GLTFLoader()
let ready: (skin: number) => void = () => {}
// Called when a figure has arrived: build anyone waiting for it.
export const onFigure = (f: (skin: number) => void) => void (ready = f)
export const hasFigure = (skin: number) => skin === 0 || templates.has(skin)
export const figureSkins = () => [...templates.keys()]

// Fetch a figure (once). Unknown or the crew: nothing to fetch.
export function want(skin = 0) {
  const url = URLS[SKINS[skin]]
  if (!url || templates.has(skin) || loading.has(skin)) return
  loading.add(skin)
  loader.loadAsync(url).then(
    gltf => {
      let mat: THREE.MeshStandardMaterial | undefined
      gltf.scene.traverse(o => {
        if ((o as THREE.SkinnedMesh).isSkinnedMesh) mat = (o as THREE.SkinnedMesh).material as THREE.MeshStandardMaterial
      })
      const walk = gltf.animations.find(a => a.name === 'walk')
      const run = gltf.animations.find(a => a.name === 'run')
      if (!mat || !walk) return console.warn(`figure ${SKINS[skin]}: no skinned mesh or walk clip`)
      templates.set(skin, { scene: gltf.scene, mat, walk, run, still: [walk.clone(), walk.clone()] })
      ready(skin)
    },
    err => (loading.delete(skin), console.warn(`figure ${SKINS[skin]}:`, err)),
  )
}

// Their edges catch the map's rim light, as the crew's do: people stand out against a dark room.
function rimLight(s: THREE.WebGLProgramParametersWithUniforms) {
  s.uniforms.rim = rim
  s.fragmentShader = s.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform vec3 rim;')
    .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\ntotalEmissiveRadiance += rim * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 4.0);')
}

// What you aim at to kill or report them: skinned meshes test every triangle as posed, so they test none, and this
// stands in. Never drawn, but rays still meet it.
const hitGeo = new THREE.CapsuleGeometry(0.3, 1.15, 2, 8).translate(0, 0.88, 0)
const hitMat = new THREE.MeshBasicMaterial({ visible: false })
const SIT_HIP = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -1.5)
const SIT_KNEE = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 1.5)
const nobody = new THREE.MeshStandardMaterial() // takes the player's color, as the crew's suit would: unused

function figure(t: Template, data: object): Character {
  const group = new THREE.Group()
  const root = new THREE.Group()
  group.add(root)
  const model = SkeletonUtils.clone(t.scene)
  model.rotation.y = Math.PI // they face +z, the crew -z
  root.add(model)
  const mat = t.mat.clone()
  Object.assign(mat, { envMap: sky(), envMapIntensity: 0.65, onBeforeCompile: rimLight, customProgramCacheKey: () => 'figure' })
  let hand: THREE.Object3D = model
  const arms: THREE.Object3D[] = []
  const knees: THREE.Object3D[] = []
  const hips: THREE.Object3D[] = []
  model.traverse(o => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) Object.assign(o, { material: mat, raycast: () => {}, userData: data })
    if (o.name === 'RightHand') hand = o
    if (o.name === 'LeftArm' || o.name === 'RightArm') arms.push(o)
    if (o.name.endsWith('UpLeg')) hips.push(o)
    else if (o.name === 'LeftLeg' || o.name === 'RightLeg') knees.push(o)
  })
  const hit = new THREE.Mesh(hitGeo, hitMat)
  hit.userData = data
  root.add(hit)
  // The bones are in centimetres (the armature is scaled down): hold things in metres
  model.updateMatrixWorld(true)
  const grip = new THREE.Group()
  grip.scale.setScalar(1 / hand.getWorldScale(new THREE.Vector3()).x)
  hand.add(grip)
  const mixer = new THREE.AnimationMixer(model)
  const walk = mixer.clipAction(t.walk).play()
  const run = t.run ? mixer.clipAction(t.run).play() : undefined
  const still = t.still.map((c, i) => Object.assign(mixer.clipAction(c).play(), { time: c.duration * ((STAND + i / 2) % 1) }))
  const blob = shadowBlob()
  group.add(blob)
  const seed = Math.random() * 10
  const joint = () => new THREE.Group() // the crew's joints, which a figure doesn't have: posed for nothing
  const anim = (phase: number, amount: number, time = 0, sprint = 0, air = 0) => {
    const cyc = (((phase / TAU) % 1) + 1) % 1
    const runW = run ? sprint : 0
    walk.time = cyc * t.walk.duration
    walk.weight = amount * (1 - runW)
    if (run) {
      run.time = cyc * t.run!.duration
      run.weight = amount * runW
    }
    still[0].weight = still[1].weight = (1 - amount) / 2
    mixer.update(0)
    // Gentle vertical breathing at rest (no torso leaning)
    const rest = (1 - amount) * (1 - air)
    root.position.y = rest > 0.01 ? Math.sin(time * 2 + seed) * 0.006 * rest : 0
    // Airborne tuck when jumping / hopping
    if (air > 0.02) {
      for (const h of hips) h.rotation.x -= 0.45 * air
      for (const kn of knees) kn.rotation.x += 0.75 * air
      for (const a of arms) a.rotation.x -= 0.35 * air
    }
  }
  return {
    group, root, spine: joint(), head: joint(), legs: [joint(), joint()], arms: [joint(), joint()], eyes: new THREE.Mesh(), blob, suit: nobody, mats: [mat],
    anim,
    // In a seat: thighs out level, shins down, the hips lowered to the crew's seat height and forward to the seat's front
    // edge, so the shins hang in front of it, not through it. Held till they're posed again.
    sit: () => {
      anim(0, 0)
      for (const b of hips) b.quaternion.multiply(SIT_HIP)
      for (const b of knees) b.quaternion.multiply(SIT_KNEE)
      root.position.set(0, -0.16, -0.2)
    },
    lie: 0.14,
    carry: holder(grip, new THREE.Vector3(0, 0.1, 0.04)),
    seed: Math.random() * 10,
    suited: (_on: boolean) => {},
    dead: () => void (blob.visible = false),
  }
}

// Someone: as the figure they picked if it's here, else the crew.
const FH_Q1 = new THREE.Quaternion()
const FH_X = new THREE.Vector3(1, 0, 0)
const FH_Z = new THREE.Vector3(0, 0, -1)

function localAxis(bone: THREE.Object3D, camAxis: THREE.Vector3) {
  bone.getWorldQuaternion(FH_Q1)
  return camAxis.clone().applyQuaternion(FH_Q1.invert()).normalize()
}

// First-person viewmodel arms built from a loaded figure's own SkinnedMesh.
// Tilts the standing model forward in camera space so only the forearms & hands reach into view.
export function figureHands(skin: number) {
  const t = templates.get(skin)
  if (!t) return undefined
  const group = new THREE.Group()
  const model = SkeletonUtils.clone(t.scene)
  model.rotation.order = 'YXZ'
  model.rotation.y = Math.PI
  const mat = t.mat.clone()
  Object.assign(mat, { envMap: sky(), envMapIntensity: 0.65, onBeforeCompile: rimLight, customProgramCacheKey: () => 'figure' })
  let hand: THREE.Object3D = model
  let leftArm: THREE.Object3D | undefined
  let rightArm: THREE.Object3D | undefined
  let leftFore: THREE.Object3D | undefined
  let rightFore: THREE.Object3D | undefined
  const armNames = new Set(['LeftForeArm', 'LeftHand', 'RightForeArm', 'RightHand'])
  model.traverse(o => {
    const sm = o as THREE.SkinnedMesh
    if (sm.isSkinnedMesh) {
      // Keep only triangles weighted to the arms/hands so torso, scarf, head, and legs are never drawn in FPP.
      const geo = sm.geometry.clone()
      const idx = geo.getIndex()
      const si = geo.getAttribute('skinIndex')
      const sw = geo.getAttribute('skinWeight')
      const bones = sm.skeleton.bones
      if (idx && si && sw) {
        const isArm = (v: number) => {
          for (let k = 0; k < 4; k++) if (sw.getComponent(v, k) > 0.2 && armNames.has(bones[si.getComponent(v, k)]?.name ?? '')) return true
          return false
        }
        const kept: number[] = []
        for (let i = 0; i < idx.count; i += 3) {
          const a = idx.getX(i), b = idx.getX(i + 1), c = idx.getX(i + 2)
          if (isArm(a) && isArm(b) && isArm(c)) kept.push(a, b, c)
        }
        geo.setIndex(kept)
      }
      Object.assign(sm, { geometry: geo, material: mat, raycast: () => {}, frustumCulled: false })
    }
    if (o.name === 'RightHand') hand = o
    if (o.name === 'LeftArm') leftArm = o
    if (o.name === 'RightArm') rightArm = o
    if (o.name === 'LeftForeArm') leftFore = o
    if (o.name === 'RightForeArm') rightFore = o
  })
  const baseRightY = rightArm?.position.y ?? 0
  const pivot = new THREE.Group()
  pivot.rotation.x = 1.44
  pivot.scale.set(0.36, 1, 1)
  pivot.position.set(0, -0.34, -1.14)
  pivot.add(model)
  group.add(pivot)
  const mixer = new THREE.AnimationMixer(model)
  const still = t.still.map((c, i) => Object.assign(mixer.clipAction(c).play(), { time: c.duration * ((STAND + i / 2) % 1) }))
  still[0].weight = still[1].weight = 0.5
  mixer.update(0)
  group.updateMatrixWorld(true)

  // Drop upper arms slightly and bend elbows (ForeArm) upward into a natural ready stance
  if (leftArm) leftArm.quaternion.multiply(FH_Q1.setFromAxisAngle(localAxis(leftArm, FH_X), 0.4))
  if (rightArm) rightArm.quaternion.multiply(FH_Q1.setFromAxisAngle(localAxis(rightArm, FH_X), 0.4))
  group.updateMatrixWorld(true)
  if (leftFore) leftFore.quaternion.multiply(FH_Q1.setFromAxisAngle(localAxis(leftFore, FH_X), -0.65))
  if (rightFore) {
    rightFore.quaternion.multiply(FH_Q1.setFromAxisAngle(localAxis(rightFore, FH_X), -0.65))
    rightFore.quaternion.multiply(FH_Q1.setFromAxisAngle(localAxis(rightFore, FH_Z), -0.22))
  }
  group.updateMatrixWorld(true)
  if (hand !== model) {
    hand.quaternion.multiply(FH_Q1.setFromAxisAngle(localAxis(hand, FH_Z), -0.22))
    hand.quaternion.multiply(FH_Q1.setFromAxisAngle(localAxis(hand, FH_X), -0.15))
  }
  group.updateMatrixWorld(true)
  const grip = new THREE.Group()
  grip.scale.setScalar(1 / hand.getWorldScale(new THREE.Vector3()).x)
  hand.add(grip)

  const rQ = rightArm?.quaternion.clone()
  const rPitch = rightArm ? localAxis(rightArm, FH_X) : undefined
  let lastStride = 0
  let sprint = 0

  return {
    group,
    mats: [mat],
    carry: holder(grip, new THREE.Vector3(0, 0, 0)),
    update(stride: number, walking: number, reach: number, punch: number) {
      const ds = Math.abs(stride - lastStride)
      lastStride = stride
      const fast = walking > 0.2 && ds > 0.14 ? 1 : 0
      sprint += (fast - sprint) * 0.12

      const s = Math.sin(stride)
      const c = Math.cos(stride)
      if (rightArm && rQ && rPitch) {
        rightArm.quaternion.copy(rQ).multiply(FH_Q1.setFromAxisAngle(rPitch, -reach * 0.14 - punch * 0.3))
        rightArm.position.y = baseRightY + reach * 18 + punch * 30
      }
      // Natural FPS viewmodel sway & step bob (no alternating zombie arm-reach)
      pivot.rotation.z = c * (0.008 + sprint * 0.008) * walking
      pivot.rotation.x = 1.44 + sprint * 0.04 * walking
      pivot.position.x = c * (0.005 + sprint * 0.004) * walking
      pivot.position.y = -0.34 + Math.abs(s) * (0.006 + sprint * 0.005) * walking
    },
  }
}

export function person(style: MapId, color: number, data: object, skin = 0): Character {
  const t = templates.get(skin)
  return t ? figure(t, data) : character(style, color, data)
}
