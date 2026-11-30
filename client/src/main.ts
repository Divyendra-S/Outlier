import '@fontsource-variable/big-shoulders-display/wght'
import '@fontsource/ibm-plex-mono/400.css'
import '@fontsource/ibm-plex-mono/500.css'
import '@fontsource/ibm-plex-mono/600.css'
import * as THREE from 'three'
import { Octree } from 'three/addons/math/Octree.js'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { FilmPass } from 'three/addons/postprocessing/FilmPass.js'
import { VignetteShader } from 'three/addons/shaders/VignetteShader.js'
import { LUNAR_G, MAPS, grid, roomsOf, type Area, type MapId } from '../../shared/maps'
import { COLORS, DEFAULTS, DOORS_MS, END_MS, REACH, TICK_HZ, saboteurCount, type PlayerInfo, type RoomState, type Sabotage } from '../../shared/types'
import { STRIDE, ghostly, hands } from './character'
import { avatarTargets, bodyTargets, seen, socket, syncAvatars, syncBodies, updateAvatars } from './net'
import { GRAVITY, Player } from './player'
import { ambient, ambientOn, breathe, listener, outside, play, toggleMute, underground } from './sound'
import { intro, outro, skipStory, stopStory, storyFrame, storyOn } from './story'
import { renderHud, splash, taskLabel } from './ui/hud'
import { flipVoice, renderRoom } from './ui/lobby'
import { renderMeeting } from './ui/meeting'
import { closeTask, el, openTask, taskOpen } from './ui/minigames'
import { adminMap, mapMarks, mapYou, showMap, toggleMap } from './ui/minimap'
import { updateVoice, voiceOn } from './voice'
import { buildWorld, dispose, type World } from './world/world'

const VISION = { ghost: 30, dark: 3 } // m of fog; dark = living crew with the lights out. Crew and saboteur vision are host settings.

const renderer = new THREE.WebGLRenderer({ antialias: true })
renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
renderer.setSize(innerWidth, innerHeight)
renderer.toneMapping = THREE.ACESFilmicToneMapping // film-like highlights: neon blooms to white instead of clipping
renderer.toneMappingExposure = 1.6
renderer.shadowMap.enabled = true
renderer.shadowMap.type = THREE.PCFShadowMap
document.body.append(renderer.domElement)

const scene = new THREE.Scene()
const fog = (scene.fog = new THREE.Fog(0, 2, DEFAULTS.crewVision))
let vision = DEFAULTS.crewVision // your fog, m; the frame loop opens it up when you're high over the map
const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.05, 100)
camera.add(listener)
const player = new Player(camera, renderer.domElement, MAPS.cyberpunk.spawn)

// The map: built at load, rebuilt when the host picks another one in the lobby.
let mapId: MapId
let map = MAPS.cyberpunk
let world: World
let doorTrees = new Map<string, Octree>()
let sealTree: Octree | undefined // the airlocks' outer doors (the moon): shut to you without a space suit
let suited = false // in a space suit
let camViews: THREE.PerspectiveCamera[] = [] // the security cameras
function load(id: MapId) {
  if (world) scene.remove(world.group), dispose(world.group), world.backdrop.dispose()
  mapId = id
  map = MAPS[id]
  world = buildWorld(id)
  scene.add(world.group)
  scene.background = world.backdrop
  fog.color.setHex(world.sky)
  document.body.dataset.map = id // UI accent colors
  player.octree = new Octree().fromGraphNode(world.colliders)
  player.ground = grid(map).h
  doorTrees = new Map([...world.doors].map(([room, mesh]) => [room, new Octree().fromGraphNode(mesh)]))
  sealTree = world.seal && new Octree().fromGraphNode(world.seal)
  suited = false
  ambient(id)
  showMap(map)
  const { h } = grid(map)
  camViews = map.cams.map(c => {
    const v = new THREE.PerspectiveCamera(80, 1, 0.05, 60)
    v.position.set(c.x, h(c.x, c.z)! + 2.7, c.z)
    v.lookAt(c.lx, h(c.lx, c.lz)! + 0.6, c.lz)
    return v
  })
}
load('cyberpunk')

// Your own forearms, drawn after the world over a cleared depth buffer so they never sink into walls.
const arms = hands()
const handsScene = new THREE.Scene().add(arms.group, new THREE.HemisphereLight(0xffffff, 0x404050, 2.5))
let punch = 0 // 1 right after a kill, eases back to 0

const composer = new EffectComposer(renderer)
composer.addPass(new RenderPass(scene, camera))
const handsPass = new RenderPass(handsScene, camera)
handsPass.clear = false
handsPass.clearDepth = true
composer.addPass(handsPass)
composer.addPass(new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.5, 0.2, 0.9))
composer.addPass(new OutputPass())
const vignette = new ShaderPass(VignetteShader)
vignette.uniforms.darkness.value = 1.25
composer.addPass(vignette)
composer.addPass(new FilmPass(0.12)) // grain

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
  renderer.setSize(innerWidth, innerHeight)
  composer.setSize(innerWidth, innerHeight)
})

// HUD
const $ = (id: string) => document.getElementById(id)!
const overlay = $('overlay')
const prompt = $('prompt')
const crosshair = $('crosshair')
// Called every frame: only touch the DOM on a change, or the page re-lays out the HUD each frame.
const setText = (e: Element, s: string) => e.textContent !== s && (e.textContent = s)
const act = (id: string, on: boolean, wait = 0) => {
  const a = $(id)
  a.classList.toggle('on', on)
  const b = a.querySelector('b')
  if (b) setText(b, wait > 0 ? String(wait) : '')
}
// "[E] Use" -> keycaps, built as DOM nodes (names in it are player input, never HTML)
let shown = ''
const showPrompt = (text: string) => {
  if (text === shown) return
  shown = text
  prompt.replaceChildren(...text.split(/\[([^\]]+)\]/).map((part, i) => (i % 2 ? Object.assign(document.createElement('kbd'), { textContent: part }) : part)))
  prompt.hidden = !text
}
const alertBox = $('alert')
$('play').onclick = () => player.controls.lock()
player.controls.addEventListener('lock', () => (overlay.hidden = true))
player.controls.addEventListener('unlock', () => (storyOn() ? skipStory() : (overlay.hidden = busy() || state?.phase === 'meeting'))) // panels and meetings free the mouse too; Esc skips a cutscene
document.addEventListener('pointerlockerror', () => (overlay.hidden = false))

// What the server has told this player (only what they're allowed to know)
let state: RoomState | undefined
let me: PlayerInfo | undefined
let todo = new Set<number>()
let killReadyAt = 0
let sabReadyAt = 0
let meltdownAt = 0
let doorsAt = 0
let introEnd = 0 // a story map's opening cutscene: nobody walks till then (skipped or not, or rejoined during it)
let fixOpen: number | undefined // the fix panel on screen
let watching: 'cams' | 'admin' | undefined // at the security monitor or the admin table
let admin: ReturnType<typeof adminMap> | undefined
const camsBox = $('cams')
const busy = () => taskOpen() || !!watching
const secsTo = (t: number) => Math.max(0, Math.ceil((t - performance.now()) / 1000))

// Aim: the nearest wall, console, player or body under the crosshair, within reach.
const ray = new THREE.Raycaster(undefined, undefined, 0, REACH)
const CENTER = new THREE.Vector2()
let station: number | undefined // one of my unfinished tasks
let victim: PlayerInfo | undefined // someone I can kill right now
let report: string | undefined // a body I can report
let button = false // the emergency button
let fix: number | undefined // a panel that fixes the current sabotage
let vent = -1 // the vent I'm standing on (saboteurs)
let screen: 'cams' | 'admin' | undefined // a monitor
let ride: number[][] | undefined // the lift, and where it would carry me
let rack = false // a rack of space suits
// The lift: from where you stand into the shaft, up or down to the stop on the other level, and out.
// ponytail: others see you by your x,z on the heightfield: standing at the foot of the shaft till you step out at the top.
function liftRide() {
  const { h } = grid(map), { x, z, stops } = map.lift!, y = h(camera.position.x, camera.position.z) ?? 0
  const [sx, sz] = stops.reduce((a, b) => (Math.abs(h(...b)! - y) > Math.abs(h(...a)! - y) ? b : a))
  const to = h(sx, sz)!
  return [[x, y, z], [x, to, z], [sx, to, sz]]
}
function aim() {
  const killRange = state?.settings.killRange ?? REACH
  ray.far = Math.max(REACH, killRange)
  ray.setFromCamera(CENTER, camera)
  const targets = [...world.colliders.children, ...avatarTargets(), ...bodyTargets()]
  const hit = player.controls.isLocked ? ray.intersectObjects(targets, true)[0] : undefined
  const data = hit && hit.distance <= REACH ? hit.object.userData : {} // panels, bodies, the button: within reach
  const target = hit && hit.distance <= killRange ? state?.players.find(p => p.id === hit.object.userData.id) : undefined
  const killIn = Math.ceil((killReadyAt - performance.now()) / 1000)
  const playing = state?.phase === 'playing'
  const living = playing && !me?.dead && performance.now() >= introEnd
  station = playing && todo.has(data.station) ? data.station : undefined
  victim = living && me?.saboteur && killIn <= 0 && target && !target.saboteur ? target : undefined
  report = living ? data.body : undefined
  button = living && !!data.button
  const s = state?.sabotage
  fix = living && data.fix !== undefined && map.fixes[data.fix].kind === s?.kind ? data.fix : undefined
  screen = state && state.phase !== 'meeting' ? data.watch : undefined
  ride = data.lift && state?.phase !== 'meeting' && !player.lift.length ? liftRide() : undefined
  rack = !!data.suit && !player.ghost && state?.phase !== 'meeting'
  // In an airlock without a suit, at the outer door: say why it won't open.
  const { at } = grid(map), p = camera.position
  const shut = !suited && !player.ghost && at(Math.floor(p.x), Math.floor(p.z))?.zone === 'lock' && world.seals.some(([x, z]) => Math.hypot(x - p.x, z - p.z) < 2.2)
  const hiding = state?.vent
  vent = living && me?.saboteur && hiding === undefined ? map.vents.findIndex(v => Math.hypot(v.x - camera.position.x, v.z - camera.position.z) < 0.8) : -1
  showPrompt(
    playing && performance.now() < introEnd ? `On your feet in ${secsTo(introEnd)}s` // skipped the intro: the others are still in it
    : hiding !== undefined ? `${map.vents[hiding].room} vent · [A/D] Next vent · [V] Climb out`
    : victim ? `[Q] Kill ${victim.name}`
    : report ? '[R] Report body'
    : fix !== undefined ? `[E] ${map.fixes[fix].name}`
    : button ? (s?.kind === 'meltdown' ? 'No meetings during a meltdown' : state?.button ? '[E] Emergency meeting' : 'Emergency meeting already used')
    : vent >= 0 ? '[V] Vent'
    : station !== undefined ? `[E] ${taskLabel(map, station)}`
    : screen ? `[E] ${screen === 'cams' ? 'Security cameras' : 'Admin map'}`
    : rack ? `[E] ${suited ? 'Hang up your space suit' : 'Put on a space suit'}`
    : ride ? `[E] Lift ${ride[1][1] > ride[0][1] ? `up to ${map.lift?.to ?? 'the sky deck'}` : 'down'}`
    : shut ? 'Vacuum outside: put on a space suit at the rack'
    : '',
  )
  crosshair.classList.toggle('kill', !!victim)
  const sabIn = secsTo(sabReadyAt)
  act('a-use', station !== undefined || fix !== undefined || !!screen || !!ride || rack || (button && !!state?.button && s?.kind !== 'meltdown'))
  act('a-voice', voiceOn())
  act('a-report', !!report)
  act('a-kill', !!victim, killIn)
  act('a-vent', vent >= 0 || hiding !== undefined)
  act('a-sab', playing && sabIn <= 0, sabIn)

  // Top banner: what's broken, for everyone
  const d = state?.doors
  const where = (k: Sabotage) => map.fixes.find(f => f.kind === k)!.room
  setText(alertBox, [
    s?.kind === 'lights' && `Lights out: reset the breakers in ${where('lights')}`,
    s?.kind === 'comms' && `Comms down: reboot them in ${where('comms')}`,
    s?.kind === 'meltdown' && `MELTDOWN in ${secsTo(meltdownAt)}s: hold both ${where('meltdown')} panels at once (${s.held}/2)`,
    d && `${d.room} doors locked (${secsTo(doorsAt)}s)`,
  ].filter(Boolean).join(' · '))
  alertBox.hidden = !playing || !alertBox.textContent
}

// Lights and comms: a minigame at the panel. Reactor: keep the panel open (that's holding it) until both are held.
function useFix(i: number) {
  const f = map.fixes[i]
  fixOpen = i
  if (f.game) openTask(f.name, f.game, () => (socket.emit('fix', i), resume()))
  else {
    socket.emit('fix', i) // holding it
    openTask(f.name, [el('p', { textContent: 'Keep your hand on the panel. Someone must hold the other one at the same time.' })])
  }
  player.controls.unlock()
}

function openSabotage() {
  const wait = secsTo(sabReadyAt)
  const pick = (text: string, kind: Sabotage | 'doors', room?: string) =>
    el('button', { textContent: text, disabled: wait > 0 || (kind !== 'doors' && !!state?.sabotage), onclick: () => (socket.emit('sabotage', kind, room), resume()) })
  const row = (...kids: Node[]) => {
    const d = el('div', { className: 'row' })
    d.append(...kids)
    return d
  }
  openTask(wait > 0 ? `Sabotage (ready in ${wait}s)` : 'Sabotage', [
    row(pick('Lights out', 'lights'), pick(`${map.fixes.find(f => f.kind === 'meltdown')!.room} meltdown`, 'meltdown'), pick('Comms down', 'comms')),
    el('p', { textContent: `Lock a room's doors for ${DOORS_MS / 1000}s` }),
    row(...roomsOf(map).map(r => pick(r, 'doors', r))),
  ])
  player.controls.unlock()
}

// Security cameras: four feeds over the whole screen. Admin: a live count of people per room.
function watch(kind: 'cams' | 'admin') {
  watching = kind
  if (kind === 'cams') {
    camsBox.querySelectorAll('div').forEach((d, i) => (d.textContent = `CAM ${i + 1} · ${map.cams[i].name}`))
    camsBox.hidden = false
  } else {
    admin = adminMap(map)
    openTask('Admin map', [admin.node, el('p', { textContent: 'Each dot is someone in that room right now' })])
    watchTick()
  }
  player.controls.unlock()
}
const unwatch = () => ((watching = admin = undefined), (camsBox.hidden = true))
function watchTick() {
  const comms = state?.sabotage?.kind === 'comms' // no signal
  camsBox.classList.toggle('off', comms)
  const dead = (id: string) => state?.players.find(p => p.id === id)?.dead
  admin?.update(comms ? [] : [...seen().filter(p => !dead(p.id)), ...(me?.dead || state?.vent !== undefined ? [] : [camera.position])])
}
// The four feeds drawn straight to the screen, a quarter each: no bloom or grain, so it looks like CCTV.
function renderCams() {
  const w = innerWidth / 2
  const h = innerHeight / 2
  const far = fog.far
  fog.far = 40
  renderer.setScissorTest(true)
  camViews.forEach((v, i) => {
    const x = (i % 2) * w
    const y = i < 2 ? h : 0 // GL counts from the bottom: the first two on top
    v.aspect = w / h
    v.updateProjectionMatrix()
    renderer.setViewport(x, y, w, h)
    renderer.setScissor(x, y, w, h)
    renderer.render(scene, v)
    renderer.shadowMap.autoUpdate = false // one shadow pass serves all four
  })
  renderer.shadowMap.autoUpdate = true
  renderer.setScissorTest(false)
  renderer.setViewport(0, 0, innerWidth, innerHeight)
  fog.far = far
}

const resume = () => {
  if (fixOpen !== undefined) socket.emit('fix', null) // let go of a reactor panel
  fixOpen = undefined
  unwatch()
  closeTask()
  player.controls.lock() // allowed without a click, since we released the mouse ourselves
}
addEventListener('keydown', e => {
  if (storyOn() && (e.code === 'Space' || e.code === 'Escape')) return e.preventDefault(), skipStory()
  if (e.code === 'Escape' && busy()) return resume()
  if (e.code === 'KeyM' && !(e.target instanceof HTMLInputElement)) toggleMute()
  if (!player.controls.isLocked) return
  if (e.code === 'Tab') return e.preventDefault(), toggleMap()
  if (e.code === 'KeyT') flipVoice()
  const hiding = state?.vent
  if (hiding !== undefined) {
    if (e.code === 'KeyV') socket.emit('vent', null)
    if (e.code === 'KeyA' || e.code === 'KeyD') {
      const ring = map.vents.flatMap((v, i) => (v.group === map.vents[hiding].group ? [i] : []))
      socket.emit('vent', ring[(ring.indexOf(hiding) + (e.code === 'KeyD' ? 1 : ring.length - 1)) % ring.length])
    }
    return
  }
  if (e.code === 'KeyV' && vent >= 0) socket.emit('vent', vent)
  if (e.code === 'KeyF' && me?.saboteur && state?.phase === 'playing') openSabotage()
  if (e.code === 'KeyE' && fix !== undefined) useFix(fix)
  else if (e.code === 'KeyE' && button && state?.button) socket.emit('meeting', null)
  else if (e.code === 'KeyE' && screen) watch(screen)
  else if (e.code === 'KeyE' && rack) suit(!suited)
  else if (e.code === 'KeyE' && ride) player.ride(ride)
  else if (e.code === 'KeyE' && station !== undefined) {
    const i = station
    openTask(taskLabel(map, i), map.stations[i].game, () => (socket.emit('task', i), play('task'), resume()))
    player.controls.unlock()
  }
  if (e.code === 'KeyQ' && victim) socket.emit('kill', victim.id), (punch = 1)
  if (e.code === 'KeyR' && report) socket.emit('meeting', report)
})

// The space suit: its helmet's visor at the edges of your view, your breathing, big gloves. The airlock doors open for it.
function suit(on: boolean) {
  if (on === suited) return
  suited = on
  play('hiss', undefined, 0.5)
}
let wasSuited = false
let wasOut = false
let wasDeep = false
// The desert's sand: its paths, the oasis and the dig. The rest is boards, tiles and stone.
const HARD = new Set(['Dock', 'Dig Office', 'Pump House', 'Temple', 'Sphinx', 'Hall'])
const sandy = (a?: Area) => mapId === 'desert' && !!a && !a.kind && !HARD.has(a.name)

const look = new THREE.Euler(0, 0, 0, 'YXZ') // camera yaw
let last = 0
let stride = 0 // walk-cycle phase: footsteps, head and arm bob
let walking = 0 // eases to 1 while moving: how much the head bobs
const lastEye = new THREE.Vector3()
const gaze = new THREE.Vector3()
renderer.setAnimationLoop(t => {
  const dt = Math.min((t - last) / 1000, 0.05)
  last = t
  const hiding = state?.vent !== undefined
  // Outside on the Moon: a sixth of Earth's gravity, so you can hop (inside, the station's grav plating holds you to the
  // floor). The suit: you can't get out without one (the airlock's outer door stays shut), and you leave it on the rack
  // as you go back in (stepping out of the airlock into the station, it's hung up for you).
  const here = grid(map).at(Math.floor(camera.position.x), Math.floor(camera.position.z))
  const out = here?.zone === 'vacuum'
  if (!player.ghost && out) suit(true) // only a teleport could get you out here bare: it's on
  if (!player.ghost && here && !here.zone && suited) suit(false)
  player.gravity = out ? LUNAR_G : GRAVITY
  player.hop = out
  player.seal = suited || player.ghost ? undefined : sealTree
  arms.group.visible = false // shown below, or by a cutscene (the saboteur's glimpse)
  const cutscene = storyFrame(performance.now()) // the story's camera, not yours
  if (!hiding && !cutscene && performance.now() >= introEnd) player.update(dt) // frozen in a vent, or for the intro
  const moved = cutscene ? 1 : Math.hypot(camera.position.x - lastEye.x, camera.position.z - lastEye.z) // a cutscene's camera doesn't walk
  lastEye.copy(camera.position)
  const step = Math.floor(stride / Math.PI)
  if (moved < 1) stride += moved * STRIDE * (out ? 0.55 : 1) // not a teleport; on the Moon, long slow strides
  const under = here?.kind
  const aloft = player.air > 0.05
  if (Math.floor(stride / Math.PI) !== step && !player.ghost && !aloft)
    play(out ? 'thud' : mapId === 'jungle' && under !== 'bridge' && under !== 'cave' ? 'leaves' : sandy(here) ? 'sand' : 'step', undefined, out ? 0.35 : 0.15) // leaf litter; sand; planks and stone knock; in a suit, just a thud through your body
  if (player.landed > 1 && !player.ghost) play('thud', undefined, Math.min(1, player.landed / 2.5))
  walking += ((moved > 0.001 && moved < 1 && !aloft ? 1 : 0) - walking) * Math.min(1, dt * 8)
  if (!cutscene) camera.position.y = player.eye + (Math.abs(Math.sin(stride)) - 0.5) * (out ? 0.1 : 0.06) * walking // the foot lands at the bottom of the bob
  const helmet = suited && !player.ghost
  if (helmet !== wasSuited) (wasSuited = helmet), document.body.classList.toggle('suited', helmet), breathe(helmet), arms.gloves(helmet)
  if (out !== wasOut) (wasOut = out), outside(out)
  const deep = mapId === 'desert' && under === 'cave' && here?.name !== 'Temple' // in the pyramid and the tombs under the sand (the temple's doors stand open)
  if (deep !== wasDeep) (wasDeep = deep), underground(deep)

  if (!state) camera.rotation.set(0.12, t / 40000, 0, 'YXZ') // title screen: a slow look round the map
  if (!cutscene) {
    arms.group.visible = !hiding && overlay.hidden === true
    arms.group.position.copy(camera.position)
    arms.group.quaternion.copy(camera.quaternion)
    for (const [i, a] of arms.arms.entries()) a.position.set(i ? 0.22 : -0.22, -0.5 + Math.sin(stride + i * Math.PI) * 0.012, -0.05 - (i ? punch * 0.3 : 0))
  }
  punch = Math.max(0, punch - dt * 4)

  // Sabotage you can see: lights out kills the room lights (a dying flicker), a meltdown pulses them red.
  const s = state?.phase === 'playing' ? state.sabotage?.kind : undefined
  const pulse = 0.55 + 0.45 * Math.sin(t / 150)
  for (const l of world.lights) {
    l.color.setHex(s === 'meltdown' ? 0xff2020 : l.userData.color)
    l.intensity = l.userData.intensity * (s === 'lights' ? (Math.random() < 0.02 ? 0.5 : 0.04) : s === 'meltdown' ? pulse : 1)
  }

  mapYou(camera.position.x, camera.position.z, look.setFromQuaternion(camera.quaternion).y)
  for (const c of [...world.consoles, ...world.fixes]) c.userData.marker.position.y = c.userData.y + 2.1 + Math.sin(t / 250) * 0.08 // bobbing task markers

  // Up a lookout (over the canopy, over the rooftops) the haze thins: you see seven times as far; from the sky deck,
  // thirteen, and the haze only starts a good way out.
  const high = THREE.MathUtils.smoothstep(camera.position.y, 30, 60)
  fog.far = vision * (1 + 6 * THREE.MathUtils.smoothstep(camera.position.y, 11, 19) + 6 * high)
  fog.near = 2 + fog.far * 0.4 * high
  if (cutscene) (fog.far = Math.max(fog.far, 160)), (fog.near = Math.max(fog.near, 20)) // over the jungle: see down to it
  camera.far = Math.max(mapId === 'moon' ? 190 : 100, fog.far * 1.05) // the moon: its sky hangs at 160 m, past the ship
  camera.updateProjectionMatrix()

  updateAvatars(dt, t / 1000)
  world.update(t / 1000, camera.position, camera.getWorldDirection(gaze), suited && !player.ghost)
  aim()
  if (watching === 'cams' && !camsBox.classList.contains('off')) renderCams()
  else composer.render()
})

if (import.meta.env.DEV) Object.assign(window, { player, camera, scene, socket, renderer }) // console debugging

// Multiplayer
let klaxon: AudioBufferSourceNode | undefined // meltdown alarm loop
socket.on('room', r => {
  const old = state
  const prev = old?.phase
  state = r
  if (r.map !== mapId) load(r.map)
  me = r.players.find(p => p.id === r.you)
  todo = new Set(r.tasks)
  killReadyAt = performance.now() + r.killIn
  sabReadyAt = performance.now() + r.sabIn
  meltdownAt = performance.now() + (r.sabotage?.endIn ?? 0)
  doorsAt = performance.now() + (r.doors?.endIn ?? 0)
  introEnd = performance.now() + r.introIn
  renderRoom(r)
  renderHud(r, me)
  renderMeeting(r)
  syncAvatars(scene, r.players, r.map, r.you)
  for (const b of syncBodies(scene, r.bodies, r.map)) if (Math.hypot(b.x - camera.position.x, b.z - camera.position.z) < 10) play('kill', b), hit() // killer, victim, witnesses
  player.ghost = !!me?.dead
  player.speed = r.settings.speed
  ghostly(arms, player.ghost)
  if (me) arms.suit.color.setHex(COLORS[me.color])
  document.body.classList.toggle('ghost', player.ghost)
  const s = r.sabotage?.kind
  fog.color.setHex(s === 'lights' ? 0x000000 : world.sky) // lights out: the haze goes black too
  vision = me?.dead ? VISION.ghost : me?.saboteur ? r.settings.saboteurVision : s === 'lights' ? VISION.dark : r.settings.crewVision
  const lit = (c: THREE.Object3D, on: boolean, k = 1.5) => c.userData.screen.material.color.setHex(c.userData.color).multiplyScalar(on ? k : 0.3)
  // Task hints: bright screens, a marker floating over each console, dots on the map. Comms down: none of them.
  const hint = (i: number) => todo.has(i) && s !== 'comms' && r.phase === 'playing'
  for (const c of world.consoles) lit(c, hint(c.userData.station)), (c.userData.marker.visible = hint(c.userData.station))
  for (const c of world.fixes) lit(c, map.fixes[c.userData.fix].kind === s, 3), (c.userData.marker.visible = map.fixes[c.userData.fix].kind === s)
  mapMarks(map.stations.filter((_, i) => hint(i)), map.fixes.filter(f => f.kind === s))
  for (const [room, mesh] of world.doors) mesh.visible = r.doors?.room === room
  player.door = r.doors && doorTrees.get(r.doors.room)
  ambientOn(r.phase === 'playing' && !storyOn())
  // The story's helicopter: whole in the lobby, wrecked when the round starts, repaired as the task bar fills. The
  // ending sets it itself.
  const bar = r.taskBar
  if (r.phase !== 'over') world.wreck?.repair(r.phase === 'lobby' ? 2 : bar >= 1 ? 3 : Math.floor(bar * 3))
  else if (!storyOn()) world.wreck?.repair(r.winner === 'crew' ? 3 : 0)
  const alarm = r.phase === 'playing' && s === 'meltdown'
  document.body.classList.toggle('alarm', alarm)
  if (alarm && !klaxon) klaxon = play('klaxon', undefined, 0.6, true)
  if (!alarm && klaxon) klaxon.stop(), (klaxon = undefined)
  const was = old?.sabotage?.kind
  if (s !== was && (s === 'lights' || s === 'comms')) play('down')
  if (was && !s && r.phase === 'playing') play('task') // fixed
  if ((r.doors && !old?.doors) || (old && r.vent !== old.vent)) play('clank') // doors slam; your vent lid
  if (fixOpen !== undefined && map.fixes[fixOpen].kind !== s && taskOpen()) resume() // someone else fixed it
  if (r.phase !== prev) announce(r, prev)
})

function announce(r: RoomState, prev?: RoomState['phase']) {
  if (r.phase !== 'playing') stopStory() // a cutscene ends with the phase it's for
  if (r.phase === 'meeting') {
    play('alarm')
    unwatch()
    closeTask()
    player.controls.unlock() // free the mouse for voting and chat; you're frozen in your seat
    overlay.hidden = true
    return
  }
  if (prev === 'meeting' || busy()) resume() // back in the game: grab the mouse again
  if (r.phase === 'playing' && prev === 'meeting') return
  if (r.phase === 'playing' && prev === 'lobby' && map.story && r.introIn > 0) {
    // The crash: in the helicopter over the jungle, then you come to at the camp's table and learn your role.
    intro({
      scene, camera, arms, players: r.players, you: r.you, saboteur: !!me?.saboteur, style: mapId, left: r.introIn,
      seat: () => {
        camera.position.set(player.collider.end.x, player.eye, player.collider.end.z)
        camera.lookAt(map.spawn.x, (grid(map).h(map.spawn.x, map.spawn.z) ?? 0) + 1, map.spawn.z)
      },
      wake: () => state && roleSplash(state),
      done: () => ((overlay.hidden = player.controls.isLocked), ambientOn(state?.phase === 'playing')),
    })
    overlay.hidden = true
    ambientOn(false)
  } else if (r.phase === 'playing') roleSplash(r)
  else if (r.phase === 'over') {
    const sabs = r.players.filter(p => p.saboteur).map(p => p.name)
    const crew = r.winner === 'crew'
    const story = map.story
    splash(crew ? (story ? 'CREW ESCAPED' : 'CREW WINS') : story ? 'STRANDED' : 'SABOTEURS WIN', `${story && !crew ? 'The jungle keeps you. ' : ''}Saboteurs: ${sabs.join(', ') || 'left the game'}`, crew ? '' : 'sab', END_MS)
    // The ending: the crew fly out in the helicopter they fixed, or the saboteurs stand by the wreck.
    if (story && world.wreck && prev) {
      outro({ scene, camera, wreck: world.wreck, players: r.players, crewWon: crew, style: mapId, done: () => (overlay.hidden = player.controls.isLocked) })
      overlay.hidden = true
    }
  }
}

function roleSplash(r: RoomState) {
  const story = MAPS[r.map].story // the crash: the saboteur brought the helicopter down
  if (me?.saboteur) {
    const allies = r.players.filter(p => p.saboteur && p !== me).map(p => p.name)
    const why = story ? 'You brought it down. Make sure nobody leaves.' : 'Eliminate the crew. Fake tasks help you blend in.'
    splash('SABOTEUR', allies.length ? `${story ? 'You brought it down. ' : ''}Your partner: ${allies.join(', ')}` : why, 'sab', 4000)
  } else {
    const n = saboteurCount(r.players.length, r.settings.saboteurs)
    splash('CREW', `${story ? 'The chopper is wrecked. Fix it to get out.' : 'Finish your tasks.'} ${n} saboteur${n === 1 ? ' is' : 's are'} among you.`, '', 4000)
  }
}

// A red flash at the edges of the screen when a kill happens near you.
function hit() {
  document.body.classList.remove('hit')
  void document.body.offsetWidth // restart the animation
  document.body.classList.add('hit')
  setTimeout(() => document.body.classList.remove('hit'), 600) // it shares ::after with the ghost tint
}

socket.on('killed', by => {
  if (busy()) resume()
  splash('KILLED', `by ${state?.players.find(p => p.id === by)?.name}. Finish your tasks as a ghost.`, 'sab', 4000)
})
socket.on('teleport', (x, z) => {
  player.teleport(x, z)
  if (state?.phase === 'meeting' || state?.phase === 'lobby') camera.lookAt(map.spawn.x, 1, map.spawn.z) // seated: face the table
})
socket.on('lost', () => state && location.reload()) // back after the server restarted: to the menu (the ?room= link survives)
setInterval(() => {
  updateVoice(state, camera.position.x, camera.position.z)
  if (watching) watchTick()
}, 250)
setInterval(() => {
  if (state && !storyOn()) socket.emit('move', camera.position.x, camera.position.z, look.setFromQuaternion(camera.quaternion).y, player.air, suited && !player.ghost)
}, 1000 / TICK_HZ)
