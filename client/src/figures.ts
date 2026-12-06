import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js'
import type { MapId } from '../../shared/maps'
import { COLORS, SKINS } from '../../shared/types'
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
const DYED = new Set<number>([SKINS.indexOf('ninja')]) // whose clothes are dyed the player's colour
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
      if (DYED.has(skin)) gltf.scene.traverse(o => (o as THREE.SkinnedMesh).isSkinnedMesh && parts((o as THREE.SkinnedMesh).geometry))
      templates.set(skin, { scene: gltf.scene, mat, walk, run, still: [walk.clone(), walk.clone()] })
      ready(skin)
      if (DYED.has(skin)) void paint(skin)
    },
    err => (loading.delete(skin), console.warn(`figure ${SKINS[skin]}:`, err)),
  )
}

// A dyed figure is black but for its gloves, the bands wound round its forearms and its sword's hilt, in the player's
// colour. The `arm` attribute is how much a vertex follows the forearms and hands (ARM), worked out once when the figure
// arrives; what isn't part of the body (the ninja's sword, a separate piece once the seams are closed) is -1.
const ARM = new Set([13, 14, 15, 21, 22, 23])
function parts(g: THREE.BufferGeometry) {
  const pos = g.attributes.position, joint = g.attributes.skinIndex, weight = g.attributes.skinWeight, index = g.index
  if (!index || !joint || !weight) return
  const up = Array.from({ length: pos.count }, (_, i) => i)
  const find = (i: number) => {
    while (up[i] !== i) i = up[i] = up[up[i]]
    return i
  }
  const join = (a: number, b: number) => void (up[find(a)] = find(b))
  const at = new Map<string, number>() // the same point either side of a seam
  for (let i = 0; i < pos.count; i++) {
    const key = `${pos.getX(i).toFixed(4)} ${pos.getY(i).toFixed(4)} ${pos.getZ(i).toFixed(4)}`
    const j = at.get(key)
    if (j === undefined) at.set(key, i)
    else join(i, j)
  }
  for (let t = 0; t < index.count; t += 3) join(index.getX(t), index.getX(t + 1)), join(index.getX(t), index.getX(t + 2))
  const size = new Map<number, number>()
  for (let i = 0; i < pos.count; i++) size.set(find(i), (size.get(find(i)) ?? 0) + 1)
  const body = [...size].reduce((a, b) => (b[1] > a[1] ? b : a))[0]
  const arm = new Float32Array(pos.count)
  for (let i = 0; i < pos.count; i++) {
    if (find(i) !== body) arm[i] = -1
    else for (let k = 0; k < 4; k++) if (ARM.has(joint.getComponent(i, k))) arm[i] += weight.getComponent(i, k)
  }
  g.setAttribute('arm', new THREE.BufferAttribute(arm, 1))
}

// Their edges catch the map's rim light, as the crew's do: people stand out against a dark room. A dyed figure's cloth
// is the texels that aren't warm (skin, the sash, the leather are): black, but for the gloves (the hands, up to the
// wrist) and thin bands wound round the forearm below the elbow, in a dark shade of the player's colour (dimmed and a
// little greyed, so it reads without glaring), the texture's folds kept but evened out. The sash is black too, and the
// hilt (the sword above its guard, in the rest pose) is the player's colour, at full strength. Placed by the rest pose,
// not the UVs: the texture is scanned in fragments. One program for every figure: `dyed` is 0 for the rest, which have no `arm`.
const look = (dye: THREE.Color, dyed: number) => (s: THREE.WebGLProgramParametersWithUniforms) => {
  Object.assign(s.uniforms, { rim, dye: { value: dye }, dyed: { value: dyed } })
  s.vertexShader = s.vertexShader
    .replace('#include <common>', '#include <common>\nattribute float arm;\nvarying float vArm;\nvarying vec3 vRest;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvArm = arm;\nvRest = position;')
  s.fragmentShader = s.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform vec3 rim;\nuniform vec3 dye;\nuniform float dyed;\nvarying float vArm;\nvarying vec3 vRest;')
    .replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      vec3 p = vRest;
      float body = dyed * step(-0.5, vArm);
      float lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
      float cloth = body * (1.0 - smoothstep(0.008, 0.03, diffuseColor.r - diffuseColor.b));
      float sash = body * (1.0 - smoothstep(0.18, 0.3, diffuseColor.g / max(diffuseColor.r, 0.001))) * step(0.02, diffuseColor.r);
      float d = length(p.xy - vec2(sign(p.x) * 0.2, 1.42));
      float hilt = dyed * (1.0 - step(-0.5, vArm)) * smoothstep(0.13, 0.15, dot(p.xy - vec2(-0.087, 1.331), vec2(-0.469, 0.883)));
      float s = fract(d * 26.0 + p.z * 6.0 + p.x * 4.0);
      float band = smoothstep(0.0, 0.06, s) * (1.0 - smoothstep(0.3, 0.36, s)) * smoothstep(0.34, 0.36, d);
      float dip = vArm * max(smoothstep(0.5, 0.515, d), band);
      vec3 tint = mix(dye, vec3(dot(dye, vec3(0.2126, 0.7152, 0.0722))), 0.15) * (0.075 + 0.17 * sqrt(lum / 0.02));
      diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(lum * 0.9), tint, dip), cloth);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(diffuseColor.r * 0.15), sash);
      diffuseColor.rgb = mix(diffuseColor.rgb, dye * (0.25 + 0.6 * sqrt(lum / 0.05)), hilt);`,
    )
    .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\ntotalEmissiveRadiance += rim * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 4.0);')
}

// What you aim at to kill or report them: skinned meshes test every triangle as posed, so they test none, and this
// stands in. Never drawn, but rays still meet it.
const hitGeo = new THREE.CapsuleGeometry(0.3, 1.15, 2, 8).translate(0, 0.88, 0)
const hitMat = new THREE.MeshBasicMaterial({ visible: false })
const SIT_HIP = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -1.5)
const SIT_KNEE = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 1.5)

function figure(t: Template, skin: number, color: number, data: object): Character {
  const group = new THREE.Group()
  const root = new THREE.Group()
  group.add(root)
  const model = SkeletonUtils.clone(t.scene)
  model.rotation.y = Math.PI // they face +z, the crew -z
  root.add(model)
  const mat = t.mat.clone()
  const suit = new THREE.MeshStandardMaterial({ color }) // takes the player's color, as the crew's suit does: never drawn, its colour is the dye
  Object.assign(mat, { envMap: sky(), envMapIntensity: 0.65, onBeforeCompile: look(suit.color, DYED.has(skin) ? 1 : 0), customProgramCacheKey: () => 'figure' })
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
    group, root, spine: joint(), head: joint(), legs: [joint(), joint()], arms: [joint(), joint()], eyes: new THREE.Mesh(), blob, suit, mats: [mat],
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

// The lobby's pictures of a dyed figure, one in each colour (and a grey one for a bot, who has none yet): the pictures in
// people/ show it undyed. Painted once, when it arrives, in a renderer of their own that's thrown away after.
const painted = new Map<string, string>()
let repaint: () => void = () => {}
export const onPortraits = (f: () => void) => void (repaint = f)
export const portraitOf = (skin: number, color?: number) => painted.get(`${skin} ${color ?? -1}`)
async function paint(skin: number) {
  const W = 480, H = 640 // twice the pictures in people/, framed as they are
  const renderer = new THREE.WebGLRenderer({ preserveDrawingBuffer: true, alpha: true })
  renderer.setSize(W, H, false)
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.setClearColor(0x000000, 0) // clear: the card's colour shows through behind them
  const scene = new THREE.Scene()
  const key = new THREE.DirectionalLight(0xfff4e8, 2.6)
  key.position.set(-1.6, 3, -3) // in front of them, up to the left
  const back = new THREE.DirectionalLight(0x9277ff, 1.6)
  back.position.set(2, 2.5, 3)
  scene.add(new THREE.HemisphereLight(0xc8d4ff, 0x1a1410, 1.1), key, back)
  const c = figure(templates.get(skin)!, skin, 0, {})
  ;(c.mats[0] as THREE.MeshStandardMaterial).envMap = null // the map's sky belongs to the game's renderer
  c.blob.visible = false
  c.anim!(0, 0, 0)
  c.group.rotation.y = -0.3 // a little turned, as in the pictures
  scene.add(c.group)
  scene.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(c.root.children[0], true)
  const tall = box.max.y - box.min.y, frame = tall / 0.82 // head to foot, 82% of the height
  const camera = new THREE.PerspectiveCamera(30, W / H, 0.1, 20)
  const y = (box.min.y + box.max.y) / 2 + frame * 0.03
  camera.position.set(0, y, -frame / 2 / Math.tan(THREE.MathUtils.degToRad(15)))
  camera.lookAt(0, y, 0)
  const was = rim.value.clone()
  for (const i of [-1, ...COLORS.keys()]) {
    c.suit.color.setHex(i < 0 ? 0x8c95a4 : COLORS[i])
    rim.value.set(0x2a2058) // the map's rim light, whatever it is now, would tint the picture
    renderer.render(scene, camera)
    rim.value.copy(was)
    const blob = await new Promise<Blob | null>(r => renderer.domElement.toBlob(r, 'image/webp', 0.9))
    if (blob) painted.set(`${skin} ${i}`, URL.createObjectURL(blob))
  }
  renderer.dispose()
  renderer.forceContextLoss()
  repaint()
}

// Someone: as the figure they picked if it's here, else the crew.
export function person(style: MapId, color: number, data: object, skin = 0): Character {
  const t = templates.get(skin)
  return t ? figure(t, skin, color, data) : character(style, color, data)
}
