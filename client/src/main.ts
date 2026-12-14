import '@fontsource-variable/saira/wght.css' // the one typeface, everywhere: the interface, and the screens and name tags in the world
import * as THREE from 'three'
import { inject } from '@vercel/analytics'
import { Octree } from 'three/addons/math/Octree.js'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { FXAAPass } from 'three/addons/postprocessing/FXAAPass.js'
import { LUNAR_G, MAPS, breachRooms, carrying, grid, hasAirlocks, roomsOf, type Area, type MapId } from '../../shared/maps'
import { AIRLOCKS, CODE_LEN, COLORS, DEFAULTS, DISGUISE_MS, PICKABLE, DOORS_MS, FLARE_MS, GUARD_MS, HACK_MS, WARN_MS, LOCKOUT_MS, REACH, TICK_HZ, TRAIL_MS, saboteurCount, suspects, type PlayerInfo, type RoomState, type Sabotage } from '../../shared/types'
import { STRIDE, character, ghostly, hands, look as dress } from './character'
import { ASTRONAUT, figureSkins, hasFigure, onFigure, person, want } from './figures'
import { avatarTargets, bodyTargets, highlightTarget, nearest, seen, socket, syncAvatars, syncBodies, updateAvatars, veil } from './net'
import { GRAVITY, HOP, JUMP, Player } from './player'
import { GRADES, adaptive, detail, finishPass, tameBloom, type FpsCap, type Pick, type ResScale } from './post'
import { ambient, ambientOn, exhale, heartbeat, land, listener, outside, play, uiClick, underground } from './sound'
import { Dock } from './dock'
import { Touch, handheld, tap } from './touch'
import { applyLayout, editLayout } from './layout'
import { arrival, intro, outro, skipStory, stopStory, storyAloft, storyFrame, storyOn } from './story'
import { RIGS, type Ctx } from './rigs'
import { beaconFx, cacheObject, scanFx, type Effect } from './world/fx'
import { renderPager } from './ui/pager'
import { icon, renderHud, splash, taskLabel } from './ui/hud'
import { chat, flipVoice, inGame, onLeave, onPick, renderRoom, toastIt, unveil, veil as cover } from './ui/lobby'
import { closeMeeting, ejection, renderMeeting, setCluesOpener } from './ui/meeting'
import { closeClues, isCluesOpen, openClues, tickClues } from './clues'
import { closeReplay, hasReplay, openReplay, replayOpen, replayRoom, setReplay } from './ui/replay'
import { closeTask, el, openTask, taskOpen } from './ui/minigames'
import { adminMap, closeMap, mapFlag, mapMarks, mapOpen, mapPoint, mapVent, mapYou, showMap, toggleMap } from './ui/minimap'
import { ensureRadioMic, micBadge, updateMicBadges, updateVoice, voiceOn } from './voice'
import { buildWorld, dispose, type World } from './world/world'
import { hash, useRenderer } from './world/kit'
import { launch, type Launch } from './world/launch'
import { bootPrints } from './world/prints'
void document.fonts?.load('600 16px "Saira Variable"') // fetch it now: the world's screens and name tags are drawn on canvases, which don't wait for it
// Vercel Web Analytics: page views on the deployed site only (its script lives at /_vercel/insights). An invite link's
// room code is swapped for "code", so the codes stay out of the log and invite visits count as one page.
if (import.meta.env.PROD) inject({ mode: 'production', beforeSend: e => ({ ...e, url: e.url.replace(/([?&]room=)[^&#]*/i, '$1code') }) })

const VISION = { ghost: 30, dark: 3 } // m of fog; dark = living crew with the lights out. Crew and saboteur vision are host settings.

const renderer = new THREE.WebGLRenderer({ powerPreference: 'high-performance' }) // the screen only gets a full-screen copy: its own multisampling would be wasted
renderer.domElement.addEventListener('webglcontextrestored', () => void load(mapId))
renderer.setSize(innerWidth, innerHeight)
renderer.toneMapping = THREE.ACESFilmicToneMapping // film-like highlights: neon blooms to white instead of clipping
renderer.toneMappingExposure = 1.6
renderer.shadowMap.enabled = true
renderer.shadowMap.type = THREE.PCFShadowMap
// The world stands still and the moon with it, so its shadows are drawn once per map (and again when the wreck changes,
// or in a cutscene, where things fly about), not every frame: that pass drew the whole map again each frame. What moves
// casts no shadow (people have a soft blob at their feet instead).
renderer.shadowMap.autoUpdate = false
const shadowsChanged = () => (renderer.shadowMap.needsUpdate = true)
// The room lights only reach so far (their range is capped), but three shades every pixel for every light in the scene,
// twenty-odd of them, reach or not. Past its reach a light adds nothing: skip it there. Most pixels are in reach of one
// or two, so this is most of the lighting's cost gone.
THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin.replaceAll('RE_Direct( directLight,', 'if ( directLight.visible ) RE_Direct( directLight,')
// The black flashes: a normal of zero length, made a unit vector, is NaN, and so is everything lit with it. Merged
// geometry has a few slivers whose normals are zero, and flat shading takes its normal from how the surface moves across
// the pixel, which on a far, thin triangle can come out zero too. One such pixel is black; bloom spread it into a black
// square, there for a frame or two. A zero normal now faces you instead.
THREE.ShaderChunk.common += '\nvec3 normalizeSafe( vec3 v ) { float l = dot( v, v ); return l > 1e-24 ? v * inversesqrt( l ) : vec3( 0.0, 0.0, 1.0 ); }\n'
THREE.ShaderChunk.normal_vertex = THREE.ShaderChunk.normal_vertex.replace('vNormal = normalize( transformedNormal );', 'vNormal = normalizeSafe( transformedNormal );')
THREE.ShaderChunk.normal_fragment_begin = THREE.ShaderChunk.normal_fragment_begin.replace('vec3 normal = normalize( cross( fdx, fdy ) );', 'vec3 normal = normalizeSafe( cross( fdx, fdy ) );').replace('vec3 normal = normalize( vNormal );', 'vec3 normal = normalizeSafe( vNormal );')
// Past the fog's far end a pixel comes out the fog's colour however it's lit, and the camera sees well past it (up to
// 100 m): give it that colour at once and skip its lighting, its shadow and the rest. After the cut-outs, so leaves and
// fences keep their outline against the sky. FAR_AIR is the fog's colour there (painted.ts warms it toward the sun).
THREE.ShaderChunk.alphahash_fragment += /* glsl */ `
#if defined( USE_FOG ) && ! defined( FOG_EXP2 )
  if ( vFogDepth >= fogFar ) {
    #ifdef OPAQUE
      diffuseColor.a = 1.0;
    #endif
    #ifdef FAR_AIR
      gl_FragColor = vec4( FAR_AIR, diffuseColor.a );
    #else
      gl_FragColor = vec4( fogColor, diffuseColor.a );
    #endif
    #include <premultiplied_alpha_fragment>
    #include <dithering_fragment>
    return;
  }
#endif
`
document.body.append(renderer.domElement)
useRenderer(renderer)

const scene = new THREE.Scene()
const fog = (scene.fog = new THREE.Fog(0, 2, DEFAULTS.crewVision))
let vision = DEFAULTS.crewVision // your fog, m; the frame loop opens it up when you're high over the map
let visionGoal = vision // what it's easing to (lights out closes it in over a second or so)
const haze = new THREE.Color() // and the fog's color, likewise
const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.05, 100)
camera.add(listener)
const player = new Player(camera, renderer.domElement, MAPS.cyberpunk.spawn)
const dock = new Dock(scene, camera, player.controls) // at a console, working its rig
const touch = new Touch(player, renderer.domElement, dock) // a phone or a tablet: a stick, a finger to look, buttons
applyLayout(touch) // where the player put them

// The frame: the world and what you carry into an HDR buffer, bloom off the bright parts, then the finish (tone mapping, the
// map's grade, vignette, grain), and last FXAA to the screen for smooth edges. No multisampling: on Metal a multisampled
// half-float buffer flickered black, and it was most of the frame's cost.
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 0 }))
const scenePass = new RenderPass(scene, camera)
composer.addPass(scenePass)
const handsScene = new THREE.Scene()
const handsPass = new RenderPass(handsScene, camera)
handsPass.clear = false
handsPass.clearDepth = true
composer.addPass(handsPass)
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.5, 0.2, 0.9)
tameBloom(bloom)
composer.addPass(bloom)
const finish = finishPass(renderer.toneMappingExposure)
finish.needsSwap = true // into the second buffer, for FXAA (two swaps a frame: the scene's buffer stays the scene's)
composer.addPass(finish)
composer.addPass(new FXAAPass())
const quality = adaptive(renderer, composer)
// A painted map (the jungle) has no bloom: its glow comes from the scene's own mip levels, in the finish (post.ts). The
// scene's buffer keeps its mip levels only then (the GPU makes them each time it's drawn into).
function painted(on: boolean) {
  bloom.enabled = !on
  const t = composer.readBuffer.texture // the scene's, at the start of a frame
  if (t.generateMipmaps === on) return
  t.generateMipmaps = on
  t.minFilter = on ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter
  composer.readBuffer.dispose() // made again, with or without room for them, when next drawn into
}
const sunAt = new THREE.Vector3()
const levels = detail(level => (world.detail(level), shadowsChanged(), showDetail()), handheld ? 2 : 0) // the grass and leaves; their shadows with them

let exertion = 0 // 0..1: how hard you're breathing in the suit
let wasAloft = false
let frost = 0 // 0..1 on the visor
let flaring = 0 // 0..1: the flare's light, eased
let alone = 0 // s alone in the dark
let beatIn = 0 // s to the next heartbeat
let beat = 0 // 1 on a heartbeat, fading
let launching = false // the ejection shot is running
let hissAt = 0 // ms: the breach's next hiss
const effects: Effect[] = [] // visual tasks playing out
// A riddle's cache, for you alone: where it hangs, and the sonar ping that quickens as you close in.
let cache: (ReturnType<typeof cacheObject> & { station: number }) | undefined
let pingIn = 0
const hide = () => (cache?.dispose(), (cache = undefined))

// A breached module fills with vapour (its air, freezing as it goes): drifting, rising, round the room.
let vapour: THREE.Points | undefined
const puff = (() => {
  const c = Object.assign(document.createElement('canvas'), { width: 64, height: 64 })
  const g = c.getContext('2d')!
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  grad.addColorStop(0, 'rgba(255,255,255,0.9)')
  grad.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, 64, 64)
  return new THREE.CanvasTexture(c)
})()
function breachVapour(room?: string) {
  if (vapour) scene.remove(vapour), vapour.geometry.dispose(), (vapour.material as THREE.Material).dispose(), (vapour = undefined)
  const a = room && map.areas.find(a => a.name === room)
  if (!a) return
  const { at, h } = grid(map)
  const base: number[] = []
  for (let i = 0; base.length < 160 * 3 && i < 4000; i++) {
    const x = a.x + Math.random() * a.w, z = a.z + Math.random() * a.d
    if (at(Math.floor(x), Math.floor(z))?.name === room) base.push(x, (h(x, z) ?? a.y) + 0.2 + Math.random() * 2.2, z)
  }
  const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(base), 3))
  vapour = new THREE.Points(geo, new THREE.PointsMaterial({ map: puff, size: 1.8, color: 0xdde8f0, transparent: true, opacity: 0.16, depthWrite: false }))
  vapour.userData = { base: new Float32Array(base), x: a.x + a.w / 2, z: a.z + a.d / 2 }
  vapour.frustumCulled = false
  scene.add(vapour)
}

// The map: built at load, rebuilt when the host picks another one in the lobby.
let mapId: MapId
let map = MAPS.cyberpunk
let flag: { x: number; z: number; y: number } | undefined // the spot marked on the big map
let world: World
let doorTrees = new Map<string, Octree>()
let sealTree: Octree | undefined // the airlocks' outer doors (the moon): shut to you without a space suit
let suited = false // in a space suit
let camViews: THREE.PerspectiveCamera[] = [] // the security cameras
let markers: THREE.Mesh[] = [] // cached console + fix meshes for bobbing markers
let prints: ReturnType<typeof bootPrints> | undefined // boot prints in the regolith (maps with an outside)
let cine: Launch | undefined // the moon's ejection shot, made the first time it's needed
function load(id: MapId) {
  if (world) unhang(), scene.remove(world.group), dispose(world.group), world.backdrop.dispose()
  if (prints) scene.remove(prints.mesh), prints.dispose(), (prints = undefined)
  cine?.dispose()
  cine = undefined
  breachVapour()
  dock.stop()
  hide()
  for (const e of effects.splice(0)) while (e.update(99));
  mapId = id
  map = MAPS[id]
  world = buildWorld(id)
  markers = [...world.consoles, ...world.fixes]
  scene.add(world.group)
  const { wreck } = world
  wreck?.ready.then(() => wreck === world.wreck && shadowsChanged())
  scene.background = world.backdrop
  if (MAPS[id].areas.some(a => a.zone === 'vacuum')) scene.add((prints = bootPrints(grid(MAPS[id]).h)).mesh), want(ASTRONAUT) // whoever suits up is drawn as it
  hang()
  dress(id, world.backdrop) // the crew's helmets reflect this sky
  const g = GRADES[id]
  finish.uniforms.lift.value.set(...g.lift)
  finish.uniforms.gain.value.set(...g.gain)
  finish.uniforms.saturation.value = g.saturation
  finish.uniforms.contrast.value = g.contrast
  finish.uniforms.grain.value = g.grain ?? 0
  painted(!!world.post)
  finish.uniforms.glow.value = world.post?.glow ?? 0
  finish.uniforms.shafts.value = 0
  world.detail(levels.level)
  levels.reset()
  fog.color.setHex(world.sky)
  haze.setHex(world.sky)
  document.body.dataset.map = id // UI accent colors
  player.octree = new Octree().fromGraphNode(world.colliders)
  player.ground = grid(map).h
  doorTrees = new Map([...world.doors].map(([room, mesh]) => [room, new Octree().fromGraphNode(mesh)]))
  sealTree = world.seal && new Octree().fromGraphNode(world.seal)
  suited = false
  ambient(id)
  showMap(map)
  flag = undefined
  const { h } = grid(map)
  camViews = map.cams.map(c => {
    const v = new THREE.PerspectiveCamera(80, 1, 0.05, map.sight ? 200 : 60)
    v.layers.enable(1) // what's set aside past your own haze (the jungle's far trees) is still there on camera
    v.position.set(c.x, h(c.x, c.z)! + 2.7, c.z)
    v.lookAt(c.lx, h(c.lx, c.lz)! + 0.6, c.lz)
    return v
  })
  shadowsChanged()
  // Build every shader the map needs now, off the main thread where the browser can, rather than the first time each
  // thing comes into view (a frozen frame, every time you turn a new corner). The crew's too: someone always walks in.
  // (Into the composer's buffer, as they'll be drawn: a shader for the screen is another shader.) And the figures
  // anyone has picked, so far.
  return warm([character(id, 0xffffff, {}), ...figureSkins().map(s => person(id, 0xffffff, {}, s))])
}
function warm(people: { group: THREE.Object3D }[]) {
  for (const c of people) (c.group.visible = false), scene.add(c.group) // compiled all the same, never drawn
  renderer.setRenderTarget(composer.readBuffer)
  const ready = renderer.compileAsync(scene, camera)
  renderer.setRenderTarget(null)
  return ready.catch(() => {}).finally(() => people.forEach(c => scene.remove(c.group)))
}
// The suits on the moon's racks are the astronaut figure, standing still: hung once it's in (it's fetched with the map).
// No shadow (they come after the shadows are drawn) and never hit by a ray: the rack's own unseen boxes take the aim.
// Taken down before the map is disposed: they share the figure's geometry and textures with everyone wearing it.
function hang() {
  if (!hasFigure(ASTRONAUT)) return
  for (const h of world.racks) {
    if (h.children.length) continue
    const c = person(mapId, 0xffffff, {}, ASTRONAUT)
    c.blob.visible = false
    c.anim?.(0, 0, 0)
    c.group.traverse(o => (o.raycast = () => {}))
    h.add(c.group)
  }
}
const unhang = () => world.racks.forEach(h => h.clear())
// A map changing in the lobby: the lobby puts its picture up at once, and it fades into the world once that's built,
// its shaders ready and a frame or two drawn. The host's pick is built at once, not when the server says so (a second
// or so later, over the live server); the room's word on it only lifts the picture.
let picked: MapId | undefined
let built: Promise<unknown> = Promise.resolve()
const reveal = (id: MapId) =>
  void Promise.race([built, new Promise(r => setTimeout(r, 4000))]).then(() => setTimeout(() => mapId === id && unveil(), 120))
const change = (id: MapId) => void (built = load(id))
// Out of the room (Leave, Back, removed), maybe from the middle of the game: whatever's open closes, and the menu shows
onLeave(() => {
  fixOpen = undefined
  sabOpen = false
  unwatch()
  closeTask()
  closeReplay()
  closeMeeting()
  relocking = 0
  player.controls.unlock()
  overlay.hidden = false
})
onPick(id => {
  picked = id
  if (id !== mapId) change(id)
  setTimeout(() => {
    if (picked !== id) return
    picked = undefined // the server said no: back to the room's map
    if (state && state.map !== mapId) change(state.map)
    reveal(mapId)
  }, 5000)
})
// A figure someone picked has arrived: its shader built, then whoever picked it is drawn as it.
onFigure(skin => {
  warm([person(mapId, 0xffffff, {}, skin)])
  if (skin === ASTRONAUT) hang()
  if (state) syncAvatars(scene, state.players, state.map, state.you)
})
want(PICKABLE[0]) // everyone's look to start with: fetch it now, not when the first player turns up
load('town')

// What you carry, drawn after the world over a cleared depth buffer so it never sinks into walls. Your forearms are
// hidden but for the saboteur's glimpse in the crash story; built here all the same (compiled now, shown then).
const arms = hands()
handsScene.add(arms.group, arms.light)
renderer.setRenderTarget(composer.readBuffer)
arms.shown(true)
renderer.compileAsync(handsScene, camera).catch(() => {}) // gathers what to build at once: they can hide again
arms.shown(false)
renderer.setRenderTarget(null)
let punch = 0 // 1 right after a kill, eases back to 0
let reach = 0 // 1 while pressing at a console

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
  renderer.setSize(innerWidth, innerHeight)
  composer.setSize(innerWidth, innerHeight) // at the adaptive pixel ratio
})

// HUD
const $ = (id: string) => document.getElementById(id)!
const overlay = $('overlay')
// Graphics modal: Master Auto/Custom, Resolution Scale, FPS Cap, and Detail. Saved on this browser. Auto caps a phone or
// a tablet at 30 frames a second: half the heat and the battery.
const LEVELS = ['High', 'Medium', 'Low']
const GFX_KEY = 'outlier.graphics'
const AUTO_FPS: FpsCap = handheld ? 'low' : 'high'
const gfx = (() => {
  try {
    const raw = JSON.parse(localStorage.getItem(GFX_KEY) ?? '{}') as { scale?: unknown; fps?: unknown }
    const scale: ResScale = raw.scale === 0.5 || raw.scale === 0.75 || raw.scale === 1 || raw.scale === 1.25 ? raw.scale : 'auto'
    const fps: FpsCap = raw.fps === 'low' || raw.fps === 'high' ? raw.fps : AUTO_FPS
    return { scale, fps }
  } catch {
    return { scale: 'auto' as ResScale, fps: AUTO_FPS }
  }
})()
const saveGfx = () => {
  try {
    localStorage.setItem(GFX_KEY, JSON.stringify(gfx))
  } catch {}
}
quality.setScale(gfx.scale)
const gfxModal = $('graphics-modal')
function seg(id: string, value: string) {
  for (const b of $(id).querySelectorAll('button')) b.classList.toggle('on', b.dataset.v === value)
}
function showDetail() {
  const isAuto = gfx.scale === 'auto' && gfx.fps === AUTO_FPS && levels.pick === 'auto'
  seg('gfx-master', isAuto ? 'auto' : 'custom')
  seg('gfx-scale', String(gfx.scale))
  seg('gfx-fps', gfx.fps)
  seg('gfx-detail', String(levels.pick))
  $('gfx-scale-note').textContent = gfx.scale === 'auto' ? `Auto (${Math.round(quality.ratio * 100)}%)` : `${Math.round(quality.ratio * 100)}%`
  $('gfx-detail-note').textContent = levels.pick === 'auto' ? `Auto (${LEVELS[levels.level]})` : LEVELS[levels.pick]
}
$('graphics').onclick = () => (showDetail(), (gfxModal.hidden = false))
$('gfx-close').onclick = () => (gfxModal.hidden = true)
$('edit-layout').onclick = () => editLayout(touch)
$('gfx-master').onclick = e => {
  const v = (e.target as HTMLElement).closest('button')?.dataset.v
  if (v !== 'auto') return
  gfx.scale = 'auto'
  gfx.fps = AUTO_FPS
  saveGfx()
  quality.setScale('auto')
  levels.choose('auto')
  showDetail()
}
$('gfx-scale').onclick = e => {
  const v = (e.target as HTMLElement).closest('button')?.dataset.v
  if (!v) return
  gfx.scale = v === 'auto' ? 'auto' : (Number(v) as Exclude<ResScale, 'auto'>)
  saveGfx()
  quality.setScale(gfx.scale)
  showDetail()
}
$('gfx-fps').onclick = e => {
  const v = (e.target as HTMLElement).closest('button')?.dataset.v
  if (v !== 'high' && v !== 'low') return
  gfx.fps = v
  saveGfx()
  showDetail()
}
$('gfx-detail').onclick = e => {
  const v = (e.target as HTMLElement).closest('button')?.dataset.v
  if (!v) return
  levels.choose(v === 'auto' ? 'auto' : (Number(v) as Exclude<Pick, 'auto'>))
  showDetail()
}
addEventListener(
  'keydown',
  e => {
    if (e.code === 'Escape' && !gfxModal.hidden) (e.stopImmediatePropagation(), (gfxModal.hidden = true))
  },
  true,
)
showDetail()
// Full screen, if you want it (a browser only allows it on a user gesture). L or the button toggles it. By touch it comes
// on with a touch, held sideways where the browser can (Android), and again with the next touch whenever the phone took
// it away (another app, the screen locked), till you leave it yourself (the button, or Back): then it's yours to turn back
// on. Where it's refused (an app's own browser, opened from a link), it says so and stops asking.
const fullBtn = $('fullscreen')
const FULL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg>'
let leftFull = false
let refused = false
let leftAt = -1e9
let hiddenAt = -1e9
const goFull = () =>
  document.documentElement.requestFullscreen({ navigationUI: 'hide' }).then(
    () => (window.screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape').catch(() => {}),
    () => touch.on && ((refused = true), toastIt(FULL, 'This browser won’t go full screen', 'Open the game in Chrome for it', 4000)),
  )
const toggleFullscreen = () => {
  if (!document.fullscreenEnabled) return
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
  else (leftFull = false), void goFull()
}
fullBtn.hidden = !document.fullscreenEnabled
fullBtn.onclick = toggleFullscreen
document.addEventListener('fullscreenchange', () => {
  fullBtn.title = fullBtn.ariaLabel = document.fullscreenElement ? 'Exit full screen (L)' : 'Full screen (L)' // an icon: the words are its tooltip
  if (!document.fullscreenElement && !document.hidden && performance.now() - hiddenAt > 1000) (leftFull = true), (leftAt = performance.now())
})
// A phone drops full screen as the page goes away, sometimes just before it says so: that wasn't the player
document.addEventListener('visibilitychange', () => document.hidden && ((hiddenAt = performance.now()), hiddenAt - leftAt < 1000 && (leftFull = false)))
const fullIn = () => touch.on && !leftFull && !refused && document.fullscreenEnabled && !document.fullscreenElement && void goFull()
addEventListener('pointerup', e => e.pointerType === 'touch' && !(e.target as Element).closest?.('#fullscreen') && fullIn(), true) // a finger counts as it lifts
// An iPhone can't take a page full screen; a game added to its Home Screen opens full screen (the manifest, index.html).
// Say so, once.
const homeTip = $('home-tip')
const standalone = matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
try {
  if (handheld && !document.fullscreenEnabled && !standalone && !localStorage.getItem('outlier.tip.home')) {
    homeTip.hidden = false
    localStorage.setItem('outlier.tip.home', '1')
  }
} catch {} // no storage (private window): no tip, rather than the same one every visit
$('home-tip-close').onclick = () => (homeTip.hidden = true)
addEventListener('keydown', e => {
  if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
  if (e.code === 'KeyL' || e.code === 'F11') (e.preventDefault(), toggleFullscreen())
})
// Every button clicks when pressed: the menus, the lobby, maps, dropdowns, votes, tasks.
addEventListener('click', e => (e.target as Element).closest?.('button') && uiClick(), true)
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
const useLabel = $('a-use').querySelector('span')!
const useIcon = $('a-use').querySelector('use')!
const USE_ICON: Record<string, string> = { Use: 'use', Back: 'back', Fix: 'fix', Meeting: 'bell', Cams: 'cams', Admin: 'admin', Suit: 'suit', Lift: 'lift', Take: 'take', Task: 'task' }
// "[E] Use" -> keycaps, built as DOM nodes (names in it are player input, never HTML)
let shown = ''
const showPrompt = (text: string) => {
  if (text === shown) return
  shown = text
  prompt.replaceChildren(...text.split(/\[([^\]]+)\]/).map((part, i) => (i % 2 ? Object.assign(document.createElement('kbd'), { textContent: part }) : part)))
  prompt.hidden = !text
}
const alertBox = $('alert')
const compassTrack = $('compass-track')
const compassDeg = $('compass-deg')
const CARD: Record<number, string> = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' }
for (let a = -180; a <= 540; a += 15) {
  const d = ((a % 360) + 360) % 360
  const m = document.createElement('div')
  m.className = 'c-mark'
  const lbl = CARD[d] ?? (d % 30 === 0 ? String(d) : '')
  if (lbl) {
    const s = document.createElement('span')
    s.className = CARD[d] ? 'c-lbl card' : 'c-lbl'
    s.textContent = lbl
    m.appendChild(s)
  }
  const t = document.createElement('div')
  t.className = d % 45 === 0 ? 'c-tick major' : 'c-tick'
  m.appendChild(t)
  compassTrack.appendChild(m)
}
let lastDeg = -1, lastHalf = -1
// The spot marked on the map, with the map closed: a pin on screen over it (held at the screen's edge when it's off
// screen or behind you) with how far it is, and a pip on the compass. Close enough, and it's done with.
const pin = $('waypoint'), pinDist = pin.querySelector('span')!, pip = $('compass-flag'), compass = $('compass')
const toPin = new THREE.Vector3()
let pinAt = '', pinM = -1, pipAt = '', pinEdge = false
function showFlag(deg: number) {
  const p = camera.position
  if (flag && Math.hypot(flag.x - p.x, flag.z - p.z) < 2.5) mark()
  const on = !!flag && !mapOpen() && !compass.hidden && state?.phase !== 'meeting'
  if (pin.hidden === on) pin.hidden = pip.hidden = !on
  if (!flag || !on) return
  const m = Math.round(Math.hypot(flag.x - p.x, flag.z - p.z))
  if (m !== pinM) (pinM = m), (pinDist.textContent = `${m} m`)
  // The compass: its track runs 1.6 px a degree, 160 px either side of the way you face
  const turn = ((((Math.atan2(flag.x - p.x, -(flag.z - p.z)) * 180) / Math.PI - deg) % 360) + 540) % 360 - 180
  const c = `translateX(${Math.round(160 + Math.max(-120, Math.min(120, turn * 1.6)))}px)`
  if (c !== pipAt) pip.style.transform = pipAt = c
  // The screen: ahead of you, where it is (kept inside the edges); behind you, at the side you'd turn to
  toPin.set(flag.x, flag.y, flag.z).applyMatrix4(camera.matrixWorldInverse)
  const ahead = toPin.z < -0.1, side = toPin.x
  toPin.applyMatrix4(camera.projectionMatrix)
  let sx = ahead ? toPin.x : side < 0 ? -1 : 1, sy = ahead ? toPin.y : 0
  const k = Math.max(1, Math.abs(sx) / 0.92, Math.abs(sy) / 0.82)
  ;(sx /= k), (sy /= k)
  const s = `translate(${((sx + 1) * 50).toFixed(1)}vw, ${((1 - sy) * 50).toFixed(1)}vh)`
  if (s !== pinAt) pin.style.transform = pinAt = s
  if (pinEdge !== (k > 1 || !ahead)) pin.classList.toggle('edge', (pinEdge = !pinEdge))
}
$('play').onclick = () => player.controls.lock()
player.controls.addEventListener('lock', () => ((overlay.hidden = true), (relocking = 0), marking() && closeMap()))
player.controls.addEventListener('lock', () => inGame(true)) // walking round the lobby, its chat
player.controls.addEventListener('unlock', () => inGame(false))
player.controls.addEventListener('unlock', () => {
  if (storyOn()) return skipStory() // Esc skips a cutscene
  if (mapOpen()) return // we freed it, to pick a vent or mark a spot on the big map
  // Esc at a console closes that, not the game: no pause menu, a click takes the mouse back
  const closing = dock.active
  leaveDock()
  closeMap()
  if (closing && ingame()) return relock()
  overlay.hidden = !!relocking || busy() || state?.phase === 'meeting' || replayOpen() // panels, meetings and the replay free the mouse too
})
document.addEventListener('pointerlockerror', () => (overlay.hidden = !!relocking || storyOn() || busy() || state?.phase === 'meeting' || replayOpen()))
// Back into the game after a panel, the cameras or the map closes. Chrome turns down a lock for ~1.25 s after any Esc,
// and without a click at all if it was the player who let go (Esc while locked): so try now, again once that's
// passed, and till then "Click to continue" and a click anywhere on the game takes it.
let relocking = 0 // when we started waiting for the mouse back, 0 if we're not
const ingame = () => (state?.phase === 'playing' || state?.phase === 'lobby') && !busy() && !replayOpen()
function relock() {
  relocking = ingame() ? performance.now() : 0
  player.controls.lock()
  setTimeout(() => relocking && ingame() && !player.controls.isLocked && player.controls.lock(), 1400)
}
// A click on the game while we're waiting for the mouse (or during the crash cutscene, so you're in as it ends)
renderer.domElement.addEventListener('mousedown', () => {
  if (!player.controls.isLocked && overlay.hidden && (relocking || storyOn()) && ingame()) player.controls.lock()
})

// What the server has told this player (only what they're allowed to know)
let state: RoomState | undefined
let radioStageSeen = 0
let me: PlayerInfo | undefined
let todo = new Set<number>()
let killReadyAt = 0
let meetReadyAt = 0
let sabReadyAt = 0
let sabEndAt = 0 // a timed sabotage's deadline: meltdown, flare, breach, flood
let surgeEndAt = 0 // undercity: grid surge deadline
let surgeSplash = false
let preCoolSplash = false
let disguiseEnd = 0 // a saboteur's disguise wears off
let guardEnd = 0 // the medic's guard runs out
let hackEnd = 0 // the hacker's watch runs out
let hacking = false // the cameras are open on the hacker's bank, not at a monitor
let exposeEnd = 0 // a saboteur: everyone's shown where you are, unless you kill first
let warned = false // and it's close: the warning's up
let doorsAt = 0
let introEnd = 0 // a story map's opening cutscene: nobody walks till then (skipped or not, or rejoined during it)
let fixOpen: number | undefined // the fix panel on screen
let watching: 'cams' | 'admin' | undefined // at the security monitor or the admin table
let admin: ReturnType<typeof adminMap> | undefined
const camsBox = $('cams')
const busy = () => taskOpen() || !!watching
const secsTo = (t: number) => Math.max(0, Math.ceil((t - performance.now()) / 1000))

// Aim: the nearest wall, console, player or body under the crosshair, within reach. A kill needs no aim: the nearest
// crewmate within kill range, all round you, with no wall between you (a clear line to their head, chest or knees: a
// console or a crate between you hides only part of them).
const ray = new THREE.Raycaster(undefined, undefined, 0, REACH)
const sight = new THREE.Raycaster()
const toThem = new THREE.Vector3(), toward = new THREE.Vector3()
const SEEN = [1, 1.5, 0.4] // m up them: chest, head, knees
const blocked: THREE.Intersection[] = []
function inSight(at: THREE.Vector3) {
  for (const y of SEEN) {
    toThem.set(at.x, at.y + y, at.z).sub(camera.position)
    sight.set(camera.position, toward.copy(toThem).normalize())
    sight.far = toThem.length()
    blocked.length = 0
    if (!sight.intersectObjects(world.colliders.children, true, blocked).length) return true
  }
  return false
}
const CENTER = new THREE.Vector2()
let station: number | undefined // one of my unfinished tasks
let found: number | undefined // a riddle's cache, under the crosshair
let victim: PlayerInfo | undefined // someone I can kill right now (the sheriff: shoot; the medic: shield)
let report: string | undefined // a body I can report
let examine = false // the detective, at that body, with a reading left
let button = false // the emergency button
let fix: number | undefined // a panel that fixes the current sabotage
let vent = -1 // the vent I'm standing on (saboteurs)
let pick: number | undefined // in a vent: the vent under the cursor on the map
// In a vent the big map opens with the mouse free: point at a room and its vent lights up, click and you're there (the
// map closes, you're still in the vent). Tab opens it again; V climbs out.
const choosing = () => state?.vent !== undefined && mapOpen()
function chooseVent() {
  if (state?.vent === undefined) return
  if (!mapOpen()) toggleMap()
  relocking = 0 // not the mouse back now: the map has it
  pick = undefined
  mapVent(map.vents[state.vent])
  player.controls.unlock()
}
// The big map anywhere else: the mouse is freed too, to click a spot and mark it (click it again, or right-click, to
// clear it). Closed, the mark shows the way: on the minimap, on the compass and on screen, with how far; it clears
// when you get there. It's yours alone: nobody else sees it.
const marking = () => state?.vent === undefined && mapOpen()
function openMap() {
  toggleMap()
  relocking = 0
  player.controls.unlock()
}
function mark(p?: { x: number; z: number }) {
  flag = p && { ...p, y: (grid(map).h(p.x, p.z) ?? 0) + 1.2 }
  mapFlag(flag)
  play('click')
}
function doneChoosing() {
  closeMap()
  if (!player.controls.isLocked && ingame()) relock()
}
// The vent in the room at a point on the map (or the nearest, a few metres off)
function ventNear(p: { x: number; z: number }) {
  const room = map.areas.find(a => a.name && a.name !== 'Hall' && !a.path && (!a.kind || a.kind === 'cave') && p.x >= a.x && p.x <= a.x + a.w && p.z >= a.z && p.z <= a.z + a.d)
  const there = room ? map.vents.findIndex(v => v.room === room.name) : -1
  if (there >= 0) return there
  let best: number | undefined, near = 5
  map.vents.forEach((v, i) => Math.hypot(v.x - p.x, v.z - p.z) < near && ((near = Math.hypot(v.x - p.x, v.z - p.z)), (best = i)))
  return best
}
const mapBox = $('map-plan')
mapBox.addEventListener('mousemove', e => {
  if (!choosing()) return
  const p = mapPoint(e.clientX, e.clientY)
  const i = p && ventNear(p)
  if (i === pick) return
  pick = i === state!.vent ? undefined : i
  mapVent(map.vents[state!.vent!], pick === undefined ? undefined : map.vents[pick])
})
mapBox.addEventListener('contextmenu', e => marking() && (e.preventDefault(), flag && mark()))
mapBox.addEventListener('mouseleave', () => choosing() && ((pick = undefined), mapVent(map.vents[state!.vent!])))
mapBox.addEventListener('click', e => {
  const p = mapPoint(e.clientX, e.clientY)
  if (marking() && p) return mark(flag && Math.hypot(flag.x - p.x, flag.z - p.z) < 3 ? undefined : p)
  if (!choosing()) return
  const i = p && ventNear(p)
  if (i === undefined || i === state!.vent) return
  socket.emit('vent', i)
  doneChoosing()
})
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
const aimDir = new THREE.Vector3()
function aim() {
  const killRange = state?.settings.killRange ?? REACH
  ray.far = Math.max(REACH, killRange)
  ray.setFromCamera(CENTER, camera)
  const targets = [...world.colliders.children, ...avatarTargets(), ...bodyTargets()]
  if (cache) targets.push(cache.pick)
  const free = player.controls.isLocked && !dock.active
  const hit = free ? ray.intersectObjects(targets, true)[0] : undefined
  const data = hit && hit.distance <= REACH ? hit.object.userData : {} // panels, bodies, the button: within reach
  const killIn = Math.ceil((killReadyAt - performance.now()) / 1000)
  const playing = state?.phase === 'playing'
  const living = playing && !me?.dead && performance.now() >= introEnd
  const prey = (id: string, at: THREE.Vector3) => {
    const p = state?.players.find(o => o.id === id)
    if (!p || p.dead || (me?.saboteur && p.saboteur)) return false
    return inSight(at)
  }
  const role = me?.role
  const killer = free && living && ((me?.saboteur && killIn <= 0) || (role === 'sheriff' && !state?.shot && killIn <= 0) || (role === 'medic' && state?.shield === undefined))
  camera.getWorldDirection(aimDir)
  const fl = Math.hypot(aimDir.x, aimDir.z) || 1
  const targetId = killer ? nearest(camera.position.x, camera.position.z, aimDir.x / fl, aimDir.z / fl, killRange, prey, victim?.id) : undefined
  highlightTarget(targetId, role === 'medic' ? '#44e5a0' : '#ff3b5c')
  const target = targetId ? state?.players.find(p => p.id === targetId) : undefined
  station = playing && todo.has(data.station) && state?.hunt?.station !== data.station ? data.station : undefined
  found = playing && cache && hit?.object === cache.pick ? cache.station : undefined
  victim = target
  report = living ? data.body : undefined
  examine = !!report && role === 'detective' && !state?.examined
  button = living && !!data.button
  const s = state?.sabotage
  fix = living && data.fix !== undefined && fixes(map.fixes[data.fix], data.fix) ? data.fix : undefined
  const critical = s?.endIn !== undefined // a timed one
  const meetIn = secsTo(meetReadyAt)
  screen = state && state.phase !== 'meeting' ? data.watch : undefined
  ride = data.lift && state?.phase !== 'meeting' && !player.lift.length ? liftRide() : undefined
  rack = !!data.suit && !player.ghost && state?.phase !== 'meeting'
  // In an airlock without a suit, at the outer door: say why it won't open.
  const { at } = grid(map), p = camera.position
  const shut = (!suited || lockout()) && !player.ghost && at(Math.floor(p.x), Math.floor(p.z))?.zone === 'lock' && world.seals.some(([x, z]) => Math.hypot(x - p.x, z - p.z) < 2.2)
  const hiding = state?.vent
  vent = living && me?.saboteur && hiding === undefined && !dock.active ? map.vents.findIndex(v => Math.hypot(v.x - camera.position.x, v.z - camera.position.z) < 0.8) : -1
  showPrompt(
    relocking && !player.controls.isLocked ? 'Click to continue'
    : playing && performance.now() < introEnd ? `On your feet in ${secsTo(introEnd)}s` // skipped the intro: the others are still in it
    : dock.active ? dock.hint()
    : hiding !== undefined ? (!mapOpen() ? `${map.vents[hiding].room} vent · [Tab] Map · [V] Climb out` : `${touch.on ? 'Tap' : 'Click'}${pick !== undefined ? `: go to ${map.vents[pick].room}` : ' a room to go there'} · [V] Climb out`)
    : victim ? `[Q] ${role === 'sheriff' ? 'Shoot' : role === 'medic' ? 'Shield' : 'Kill'} ${victim.name}`
    : report ? (examine ? '[R] Report body · [Q] Examine it' : '[R] Report body')
    : fix !== undefined ? `[E] ${map.fixes[fix].name}`
    : button ? (critical ? `No meetings during a ${s.kind === 'flare' ? 'solar flare' : s.kind === 'breach' ? 'hull breach' : s.kind}` : !state?.button ? 'No emergency meetings left' : meetIn > 0 ? `Emergency meeting in ${meetIn}s` : `[E] Emergency meeting (${state.buttons ?? 1} left)`)
    : vent >= 0 ? '[V] Vent'
    : found !== undefined ? '[E] Take what the riddle hid'
    : station !== undefined ? `[E] ${taskLabel(map, station)}`
    : screen ? `[E] ${screen === 'cams' ? 'Security cameras' : 'Admin map'}`
    : rack ? `[E] ${suited ? 'Hang up your space suit' : 'Put on a space suit'}`
    : ride ? `[E] Lift ${ride[1][1] > ride[0][1] ? `up to ${map.lift?.to ?? 'the sky deck'}` : 'down'}`
    : shut ? (lockout() ? 'Outer doors sealed: airlock lockout' : 'Vacuum outside: put on a space suit at the rack')
    : state?.radio && playing && !me?.dead
      ? s?.kind === 'comms'
        ? 'RADIO · STATIC (comms down)'
        : state.radio.deaf
          ? 'RADIO · DEAD ZONE (no signal)'
          : !state.radio.tuned
            ? `RADIO BOOSTED (${state.radio.freq?.join('') ?? '----'}) · [G] Open radio to tune in`
            : state.radio.tx === state.you
              ? 'RADIO · TRANSMITTING [G] — say "OVER" before releasing'
              : state.radio.tx
                ? `RADIO · ${state.players.find(p => p.id === state!.radio!.tx)?.name ?? 'Someone'} broadcasting · say "OVER"`
                : `RADIO · [G] Hold to talk (${state.radio.stage === 1 ? 'Duo · noisy' : 'Crew'}) · say "OVER" at end`
    : '',
  )
  crosshair.classList.toggle('kill', !!victim && role !== 'medic')
  crosshair.classList.toggle('over', dock.over)
  const sc = dock.rig?.scope?.()
  if (sc) {
    ;($('scope-signal') as HTMLProgressElement).value = sc.signal
    ;($('scope-lock') as HTMLProgressElement).value = sc.lock
    $('scope-label').textContent = sc.lock >= 1 ? `Locked on ${sc.label}` : sc.signal > 0.9 ? `${sc.label} · hold steady` : `Searching for ${sc.label}`
    $('scope-ring').classList.toggle('lock', sc.signal > 0.97)
  }
  const sabIn = secsTo(sabReadyAt)
  const warn = !!exposeEnd && exposeEnd - performance.now() <= WARN_MS
  if (warn !== warned && (warned = warn)) splash('KILL OR BE SEEN', `Your location will be revealed to everyone if you don't kill in the next ${WARN_MS / 1000}s.`, 'sab', 4000), play('clank')
  const meet = button && !!state?.button && !critical && meetIn <= 0
  act('a-use', station !== undefined || found !== undefined || fix !== undefined || !!screen || !!ride || rack || meet || (touch.on && dock.active))
  // By hand, the button says what it'll do (in the order `does.use` tries them); the prompt says the rest. At a console
  // it steps away.
  const use = !touch.on ? 'Use' : dock.active ? 'Back' : fix !== undefined ? 'Fix' : meet ? 'Meeting' : screen === 'cams' ? 'Cams' : screen ? 'Admin' : rack ? 'Suit' : ride ? 'Lift' : found !== undefined ? 'Take' : station !== undefined ? 'Task' : 'Use'
  setText(useLabel, use)
  icon(useIcon, USE_ICON[use])
  act('a-voice', voiceOn())
  act('a-report', !!report)
  act('a-kill', !!victim || examine || (role === 'hacker' && living && !!state?.hack), me?.saboteur || role === 'sheriff' ? killIn : 0)
  act('a-vent', vent >= 0 || hiding !== undefined)
  if (role === 'medic') act('a-sab', living && killIn <= 0, killIn) // the medic's guard: its cooldown is the kill's
  else act('a-sab', playing && sabIn <= 0, sabIn)

  // Top banner: what's broken, for everyone
  const d = state?.doors
  const where = (k: Sabotage) => map.fixes.find(f => f.kind === k)!.room
  setText(alertBox, [
    s?.kind === 'lights' && `Lights out: reset the breakers in ${where('lights')}`,
    s?.kind === 'comms' && `Comms down: reboot them in ${where('comms')}`,
    s?.kind === 'meltdown' && `MELTDOWN in ${secsTo(sabEndAt)}s: hold both ${where('meltdown')} panels at once (${s.held}/2)`,
    s?.kind === 'flare' && `SOLAR FLARE in ${secsTo(sabEndAt)}s: get inside, or into an airlock`,
    s?.kind === 'breach' && `HULL BREACH in ${s.room}: patch it in ${secsTo(sabEndAt)}s, or get out (a space suit protects you)`,
    s?.kind === 'flood' && `FLOOD in ${secsTo(sabEndAt)}s: open the sluices at the ${map.fixes.filter(f => f.kind === 'flood').map(f => f.room).join(' and the ')} (${s.done?.length ?? 0}/2)`,
    hacking && `Hacked cameras: ${secsTo(hackEnd)}s left · [Esc] stop and keep the rest`,
    warned && `Kill in the next ${secsTo(exposeEnd)}s, or your location is revealed to everyone`,
    guardEnd > performance.now() && `On guard (${secsTo(guardEnd)}s): a kill on you fails, and you see who tried`,
    state?.disguise && `Disguised as ${state.players.find(p => p.id === state!.disguise!.as)?.name} (${secsTo(disguiseEnd)}s)`,
    d && (d.room === AIRLOCKS ? `Airlocks sealed (${secsTo(doorsAt)}s)` : `${d.room} doors locked (${secsTo(doorsAt)}s)`),
    surgeEndAt > performance.now() && `GRID SURGE: doors unlocked · visibility boosted (${secsTo(surgeEndAt)}s)`,
  ].filter(Boolean).join(' · '))
  alertBox.hidden = !playing || !alertBox.textContent
}

// A fix panel for what's broken right now (a breach: that module's panel; a flood: the sluices not yet opened).
const fixes = (f: (typeof map.fixes)[number], i: number) => {
  const s = state?.sabotage
  return f.kind === s?.kind && (!s.room || f.room === s.room) && !s.done?.includes(i)
}
const lockout = () => state?.phase === 'playing' && state.doors?.room === AIRLOCKS

function openRadioTuner(freq: number[]) {
  player.controls.unlock()
  const typed: number[] = []
  const readout = el('div', { style: 'font: 700 24px var(--display); letter-spacing: 6px; color: var(--ink);' })
  const info = el('p', { textContent: `Target frequency: ${freq.join('')} · Say "OVER" after each sentence`, style: 'margin:0; font-size:12px; color: var(--dim);' })
  const update = () => (readout.textContent = Array.from({ length: CODE_LEN }, (_, i) => typed[i] ?? '·').join(' '))
  update()
  const gridEl = el('div', { style: 'display:grid; grid-template-columns: repeat(3, 52px); gap: 6px;' })
  for (let n = 1; n <= 9; n++) {
    const b = el('button', { textContent: String(n), className: 'link', style: 'padding: 10px 0; text-align:center;' })
    b.onclick = () => typed.length < CODE_LEN && (typed.push(n), update())
    gridEl.append(b)
  }
  const clr = el('button', { textContent: 'CLR', className: 'link' })
  clr.onclick = () => ((typed.length = 0), update())
  const ok = el('button', { textContent: 'TUNE IN', className: 'link' })
  ok.onclick = () => {
    if (typed.length !== CODE_LEN || !typed.every((v, i) => v === freq[i])) {
      play('buzz', undefined, 0.4)
      typed.length = 0
      update()
      return
    }
    void ensureRadioMic()
    socket.emit('radioTune', [...typed])
    play('ratchet', undefined, 0.5)
    resume()
  }
  const row = el('div', { style: 'display:flex; gap:8px;' })
  row.append(clr, ok)
  openTask('Handheld Radio', [info, readout, gridEl, row])
}

// Lights and comms: a minigame at the panel. Reactor: keep the panel open (that's holding it) until both are held.
function useFix(i: number) {
  const f = map.fixes[i]
  fixOpen = i
  if (f.game) return dockAt(RIGS[f.game](rigCtx(-1, f.name), () => (socket.emit('fix', i), play('task'), leaveDock())), f)
  socket.emit('fix', i) // holding it
  openTask(f.name, [el('p', { textContent: 'Keep your hand on the panel. Someone must hold the other one at the same time.' })])
  player.controls.unlock()
}

// Tasks are done at their console's rig (rigs.ts): you step up to it and work it in the world. A team task's halves and
// a riddle report to the server as they go (key held, code read or entered, riddle read); the rest send `task` when won.
const rigCtx = (station: number, title: string): Ctx => ({
  map: mapId,
  title,
  station,
  touch: touch.on,
  duo: () => state?.duo,
  hunt: () => state?.hunt,
  name: id => state?.players.find(p => p.id === id)?.name ?? 'your partner',
  room: i => map.stations[i].room,
  hold: on => socket.emit('hold', on ? station : null),
  read: () => socket.emit('read', station),
  enter: code => socket.emit('enter', station, code),
  sound: s => play(s, undefined, 0.45),
  scene,
  eye: camera.position,
  look: v => camera.getWorldDirection(v),
  earth: world.cine?.earth,
  balloon: world.balloon?.group,
})
const TOGETHER = new Set(['key', 'readout', 'keypad', 'riddle'])
function useStation(i: number) {
  const s = map.stations[i]
  dockAt(RIGS[s.game](rigCtx(i, s.name), () => {
    if (!TOGETHER.has(s.game)) socket.emit('task', i)
    play('task')
    leaveDock()
  }), s)
}
function dockAt(rig: ReturnType<(typeof RIGS)['wires']>, at: { x: number; z: number }) {
  const c = markers.find(c => c.position.x === at.x && c.position.z === at.z)
  dock.start(rig, at.x, grid(map).h(at.x, at.z) ?? 0, at.z, c ? [c, c.userData.screen] : [])
  player.keys.clear()
  touch.release() // the thumb that walked you here doesn't walk you off again
}
function leaveDock() {
  if (!dock.active) return
  dock.stop()
  fixOpen = undefined
}

// The map's sabotages: one system at a time, or a room's doors (on the Moon, every airlock: the lockout). A flare and a
// lockout never overlap, or the flare would be a sure kill.
let sabOpen = false
function openSabotage() {
  sabOpen = true
  const wait = secsTo(sabReadyAt)
  const s = state?.sabotage
  const pick = (text: string, kind: Sabotage | 'doors' | 'disguise', room?: string) =>
    el('button', {
      textContent: text,
      disabled: wait > 0 || (kind !== 'doors' && kind !== 'disguise' && !!s) || (kind === 'flare' && lockout()) || (room === AIRLOCKS && s?.kind === 'flare'),
      onclick: () => (socket.emit('sabotage', kind, room), resume()),
    })
  const row = (...kids: Node[]) => {
    const d = el('div', { className: 'row' })
    d.append(...kids)
    return d
  }
  const has = (k: Sabotage) => map.sabotages.includes(k)
  const systems: [Sabotage, string][] = [['lights', 'Lights out'], ['meltdown', `${map.fixes.find(f => f.kind === 'meltdown')!.room} meltdown`], ['comms', 'Comms down'], ['flare', 'Solar flare'], ['flood', 'Flood the valley']]
  const breach = breachRooms(map)
  const others = me?.dead ? [] : state!.players.filter(p => !p.dead && p.id !== state!.you) // a ghost wears nobody's look
  openTask(wait > 0 ? `Sabotage (ready in ${wait}s)` : 'Sabotage', [
    row(...systems.filter(([k]) => has(k)).map(([k, label]) => pick(label, k))),
    ...(breach.length ? [el('p', { textContent: 'Hull breach: a module loses its air (unsuited, get out or patch it)' }), row(...breach.map(r => pick(r, 'breach', r)))] : []),
    el('p', { textContent: `Lock a room's doors for ${DOORS_MS / 1000}s` + (hasAirlocks(map) ? `, or every airlock for ${LOCKOUT_MS / 1000}s` : '') }),
    row(...roomsOf(map).map(r => pick(r, 'doors', r)), ...(hasAirlocks(map) ? [pick('All airlocks', 'doors', AIRLOCKS)] : [])),
    ...(others.length ? [el('p', { textContent: `Disguise: look like someone else for ${DISGUISE_MS / 1000}s (on the cameras too)` }), row(...others.map(p => pick(p.name, 'disguise', p.id)))] : []),
  ])
  player.controls.unlock()
}

// Security cameras: four feeds over the whole screen. Admin: a live count of people per room.
function watch(kind: 'cams' | 'admin') {
  watching = kind
  if (kind === 'cams') {
    camsBox.querySelectorAll('div').forEach((d, i) => (d.textContent = `CAM ${i + 1} · ${map.cams[i].name}`))
    camsBox.querySelector('small')!.textContent = touch.on ? 'Tap to close' : hacking || state?.hackIn ? 'Q / Esc to close' : 'E / Esc to close'
    camsBox.hidden = false
  } else {
    admin = adminMap(map)
    openTask('Admin map', [admin.node, el('p', { textContent: 'Each dot is someone in that room right now' })])
    watchTick()
  }
  player.controls.unlock()
}
const unwatch = () => {
  if (hacking) socket.emit('hack', false), (hacking = false) // the rest stays banked
  watching = admin = undefined
  camsBox.hidden = true
}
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
  fog.far = map.sight ?? 40
  renderer.setScissorTest(true)
  camViews.forEach((v, i) => {
    const x = (i % 2) * w
    const y = i < 2 ? h : 0 // GL counts from the bottom: the first two on top
    v.aspect = w / h
    v.updateProjectionMatrix()
    renderer.setViewport(x, y, w, h)
    renderer.setScissor(x, y, w, h)
    renderer.render(scene, v)
  })
  renderer.setScissorTest(false)
  renderer.setViewport(0, 0, innerWidth, innerHeight)
  fog.far = far
}

const resume = () => {
  if (fixOpen !== undefined) socket.emit('fix', null) // let go of a reactor panel
  fixOpen = undefined
  sabOpen = false
  unwatch()
  closeTask()
  relock() // no click needed, since we released the mouse ourselves (but not right after an Esc: Chrome waits a second)
}
// What each key does, and each button on a touchscreen: the same functions, so the two can't drift apart. Each checks
// for itself whether it can be done now.
const afoot = () => player.controls.isLocked && !dock.active && state?.vent === undefined // out in the world, hands free
// The map opens locked or not: if the mouse didn't come back when it last closed, it still works
const mapReady = () => player.controls.isLocked || (!!relocking && overlay.hidden && ingame() && !storyOn())
const does = {
  // E: a fix, the emergency button, a monitor, the suits, the lift, a riddle's cache, a task. Again: close what it opened.
  use(repeat = false) {
    if (busy()) return void (!repeat && (watching || !sabOpen) && resume())
    if (!afoot()) return
    if (fix !== undefined) useFix(fix)
    else if (button && state?.button && meetReadyAt <= performance.now()) socket.emit('meeting', null)
    else if (screen) watch(screen)
    else if (rack) suit(!suited)
    else if (ride) player.ride(ride)
    else if (found !== undefined) socket.emit('task', found), play('task'), hide()
    else if (station !== undefined) useStation(station)
  },
  // Q: kill. The sheriff shoots, the medic shields, the detective examines a body, the hacker opens the cameras (and
  // again, closes them).
  kill(repeat = false) {
    if (busy()) return void (!repeat && watching === 'cams' && resume())
    if (!afoot()) return
    if (examine && report) socket.emit('examine', report)
    if (me?.role === 'hacker' && !me.dead && state?.phase === 'playing' && state.hack) socket.emit('hack', true), play('click')
    if (victim) {
      if (me?.role === 'medic') socket.emit('shield', victim.id), play('click')
      else socket.emit(me?.role === 'sheriff' ? 'shoot' : 'kill', victim.id), (punch = 1)
    }
  },
  // R: report the body
  report() {
    if (afoot() && report) socket.emit('meeting', report)
  },
  // V: into the vent you're standing on, or out of the one you're in (its map open or not)
  vent() {
    if (mapOpen() && !player.controls.isLocked) return void (choosing() && socket.emit('vent', null))
    if (!player.controls.isLocked || dock.active) return
    if (state?.vent !== undefined) socket.emit('vent', null)
    else if (vent >= 0) socket.emit('vent', vent)
  },
  // F: the saboteur's sabotages (again: shut them); the medic goes on guard
  sabotage(repeat = false) {
    if (busy()) return void (!repeat && sabOpen && resume())
    if (!afoot() || state?.phase !== 'playing') return
    if (me?.saboteur) openSabotage()
    else if (me?.role === 'medic' && !me.dead) socket.emit('guard'), play('click')
  },
  // Tab or M: the big map (in a vent, to pick where to go); again, shut
  map() {
    if (mapOpen() && !player.controls.isLocked) doneChoosing()
    else if (mapReady()) state?.vent !== undefined ? chooseVent() : openMap()
  },
  // G, held: talk on the radio. Before it's tuned, tune it.
  radio(on: boolean) {
    if (!on) return void (state?.radio && socket.emit('radioTx', false))
    if (!player.controls.isLocked || !state?.radio || state.phase !== 'playing') return
    if (state.radio.tuned) void ensureRadioMic(), socket.emit('radioTx', true)
    else if (state.radio.stage === 2 && !state.radio.deaf) openRadioTuner(state.radio.freq ?? [])
  },
  talk: flipVoice, // T: your mic on or off
  chat, // Enter, walking round the lobby: its chat (a tap or a click anywhere else closes it)
  // Space, by hand (the keyboard's goes straight to player.ts): at a console, step away first
  jump() {
    if (dock.active && player.controls.isLocked) leaveDock()
    player.pressed = performance.now()
  },
  // Esc, by hand: close what's open, step away from a console, or the menu
  menu() {
    if (busy()) return resume()
    if (mapOpen() && !player.controls.isLocked) return doneChoosing()
    player.controls.unlock()
  },
}
const STEP = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space'] // at a console, these step away
addEventListener('keydown', e => {
  if (storyOn() && (e.code === 'Space' || e.code === 'Escape')) return e.preventDefault(), skipStory() // Space counts as a click: the lock takes
  if (mapOpen() && !player.controls.isLocked) {
    // the big map, the mouse free: Tab or Esc closes it; in a vent, V climbs out (and closing it, you're still in the vent)
    if (e.code === 'KeyV') does.vent()
    // (a held Tab repeats: only the press counts, or the map flaps open and shut and Chrome stops giving the mouse back)
    if (e.code === 'Tab' || e.code === 'KeyM' || e.code === 'Escape') e.preventDefault(), e.repeat || doneChoosing()
    return
  }
  if (e.code === 'Escape' && !e.repeat && relocking && performance.now() - relocking > 500 && !player.controls.isLocked && !busy() && !isCluesOpen()) return (relocking = 0), (overlay.hidden = false) // a second Esc: the menu
  if (e.code === 'Escape' && isCluesOpen()) return e.preventDefault(), closeClues()
  if (e.code === 'Escape' && busy() && !(e.target instanceof HTMLInputElement)) return e.preventDefault(), e.stopImmediatePropagation(), resume()
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
  if ((e.code === 'Tab' || e.code === 'KeyM') && mapReady()) return e.preventDefault(), e.repeat || does.map()
  if (e.code === 'KeyT') e.repeat || does.talk()
  if (e.code === 'Enter' && !e.repeat && does.chat()) e.preventDefault() // not into the box it opens
  if (e.code === 'KeyG') e.repeat || does.radio(true)
  if (e.code === 'KeyE') does.use(e.repeat)
  if (e.code === 'KeyQ') does.kill(e.repeat)
  if (e.code === 'KeyR') does.report()
  if (e.code === 'KeyV') does.vent()
  if (e.code === 'KeyF') does.sabotage(e.repeat)
  if (dock.active && player.controls.isLocked && STEP.includes(e.code)) leaveDock()
})
addEventListener('keyup', e => e.code === 'KeyG' && does.radio(false))
// The same by hand: the action bar's buttons, on a touchscreen. At a console a finger works the panel itself, and Use
// is Back.
tap($('a-use'), () => (dock.active ? leaveDock() : does.use()))
tap($('a-kill'), () => does.kill())
tap($('a-report'), () => does.report())
tap($('a-vent'), () => does.vent())
tap($('a-sab'), () => does.sabotage())
tap($('a-radio'), () => does.radio(true), () => does.radio(false))
tap($('a-voice'), () => does.talk())
tap($('a-jump'), () => does.jump())
tap($('a-map'), () => does.map())
tap($('a-menu'), () => does.menu())
$('a-chat').addEventListener('click', () => does.chat()) // a click, not a tap's first touch: only then will an iPhone bring up its keyboard
tap($('skip'), skipStory) // a cutscene's
tap($('task-close'), resume) // a panel's, in place of Esc
camsBox.addEventListener('click', () => touch.on && resume()) // the cameras, anywhere on them
addEventListener('blur', () => {
  if (state?.radio?.tx === state?.you) socket.emit('radioTx', false)
})
// A phone switching apps or locking hides the page, and needn't blur it first: let go of whatever's held (keys, the
// stick, a console's part, the radio) as a blur does
document.addEventListener('visibilitychange', () => document.hidden && dispatchEvent(new Event('blur')))

// The space suit: its helmet's visor at the edges of your view (misting as you breathe), big gloves. The airlock doors open for it.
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
// ?fps: frames drawn a second, the longest gap between two, the resolution and the detail, once a second in the corner
const meter = new URLSearchParams(location.search).has('fps') ? Object.assign($('fps'), { hidden: false }) : undefined
let drawn = 0, longest = 0, counted = performance.now()
let stride = 0 // walk-cycle phase: footsteps, head and arm bob
let walking = 0 // eases to 1 while moving: how much the head bobs
const lastEye = new THREE.Vector3()
const gaze = new THREE.Vector3()
// The title screen: a slow crane shot over the map, high up where it looks its best, swinging a little either way. Round
// a middle (x, z) at r metres and y up, from bearing a (radians, 0 = from the south), swinging by `swing` either way.
const TITLE: Record<MapId, { x: number; z: number; r: number; y: number; a: number; swing: number }> = {
  town: { x: 54, z: 42, r: 50, y: 24, a: -0.25, swing: 0.36 }, // over the rooftops to the cliffs and the falls
  desert: { x: 32, z: 28, r: 47, y: 22, a: 1.97, swing: 0.4 }, // the pyramid, the camp and the Nile
  jungle: { x: 40, z: 32, r: 43, y: 24, a: 0.48, swing: 0.35 }, // the canopy, the valley in its mist
  moon: { x: 60, z: 40, r: 35, y: 24, a: 0, swing: 0.4 }, // the domes and the ship
  cyberpunk: { x: 30, z: 35, r: 50, y: 22, a: 2.5, swing: 0.2 }, // across the rooftops (not far: the towers stand taller)
}
const menuEl = $('menu')
function titleShot(t: number) {
  const s = TITLE[mapId]
  const a = s.a + s.swing * Math.sin(t / 26000)
  const cx = s.x + Math.sin(a) * s.r
  const cz = s.z + Math.cos(a) * s.r
  camera.position.set(cx, s.y + Math.sin(t / 17000) * 1.2, cz)
  // aimed a little left of the middle, so the map sits to the right of the title
  const d = Math.hypot(s.x - cx, s.z - cz) || 1
  camera.lookAt(s.x + ((s.z - cz) / d) * 12, 3, s.z - ((s.x - cx) / d) * 12)
}
renderer.setAnimationLoop(t => {
  // At most 60 frames a second: a 120 Hz screen would have us draw every frame twice as often, for twice the heat and
  // nothing you'd see. In the menus (the map turning slowly behind them) half that does.
  const menus = !overlay.hidden && state?.phase !== 'playing' && state?.phase !== 'meeting'
  if (last && t - last < (menus ? 30 : gfx.fps === 'low' ? 30 : 10)) return
  // How long frames take, against 60 a second: capped at 30, a frame on time took two of 60's (judged as they come,
  // the cap would look like a slow GPU, and the resolution and detail would drop for nothing)
  const pace = gfx.fps === 'low' ? 2 : 1
  if (last && !menus) quality.tick((t - last) / pace) // in the menus frames are held to 30 a second: that's not the game running slow
  if (last && state?.phase === 'playing' && overlay.hidden) levels.tick((t - last) / pace)
  finish.uniforms.time.value = (t / 1000) % 100
  const dt = Math.min((t - last) / 1000, 0.05)
  if (meter && last) {
    drawn++
    longest = Math.max(longest, t - last)
    if (t - counted >= 1000) {
      meter.textContent = `${Math.round((drawn * 1000) / (t - counted))} fps · ${Math.round(longest)} ms · ${Math.round(quality.ratio * 100)}% · ${LEVELS[levels.level]}`
      drawn = longest = 0
      counted = t
    }
  }
  last = t
  const hiding = state?.vent !== undefined
  // Outside on the Moon: a sixth of Earth's gravity, so a jump is a long slow hop (inside, the station's grav plating
  // holds you to the floor and you jump as anywhere else). The suit: you can't get out without one (the airlock's outer
  // door stays shut), and you leave it on the rack as you go back in (stepping out of the airlock into the station, it's
  // hung up for you).
  const here = grid(map).at(Math.floor(camera.position.x), Math.floor(camera.position.z))
  const out = here?.zone === 'vacuum'
  if (!player.ghost && out) suit(true) // only a teleport could get you out here bare: it's on
  const breach = state?.phase === 'playing' && state.sabotage?.kind === 'breach' ? state.sabotage.room : undefined
  if (!player.ghost && here && !here.zone && suited && !breach) suit(false) // in a breach you keep it on: you may be going in to help
  player.gravity = out ? LUNAR_G : GRAVITY
  player.jump = out ? HOP : JUMP
  player.seal = player.ghost || (suited && !lockout()) ? undefined : sealTree // the lockout seals them, suit or not
  player.breach = breach && !suited && !player.ghost ? doorTrees.get(breach) : undefined // its doors open for a suit
  arms.group.visible = false // shown below, or by a cutscene (the saboteur's glimpse)
  const cutscene = storyFrame(performance.now()) // the story's camera, not yours
  if (cutscene && world.wreck) shadowsChanged() // the helicopter flies
  if (dock.active && player.controls.isLocked && (player.stick.x || player.stick.y)) leaveDock() // the touch stick pushed afresh, as WASD: step away
  if (!hiding && !dock.active && !cutscene && performance.now() >= introEnd) player.update(dt) // frozen in a vent, at a console, or for the intro
  else player.land()
  dock.update(dt)
  const moved = dock.active || cutscene ? 0 : Math.hypot(camera.position.x - lastEye.x, camera.position.z - lastEye.z) // a cutscene's camera doesn't walk
  lastEye.copy(camera.position)
  const step = Math.floor(stride / Math.PI)
  if (moved < 1) stride += moved * STRIDE * (out ? 0.55 : 1) // not a teleport; on the Moon, long slow strides
  const under = here?.kind
  const aloft = player.air > 0.05
  // Breathing hard in the suit: hops and long walks outside, easing off at rest. The visor mists as you breathe out.
  if (aloft && !wasAloft) exertion += 0.12
  wasAloft = aloft
  exertion = Math.min(1, Math.max(0, exertion + (out && moved > 0.001 ? dt * 0.03 : -dt * 0.05) + (player.landed > 1 ? 0.08 : 0)))
  if (Math.floor(stride / Math.PI) !== step && !player.ghost && !aloft)
    play(out ? 'thud' : mapId === 'jungle' && under !== 'bridge' && under !== 'cave' ? 'leaves' : sandy(here) ? 'sand' : 'step', undefined, out ? 0.14 : 0.08) // leaf litter; sand; planks and rock knock; in a suit, just a thud through your body. Quiet: you take a lot of steps
  if (player.landed > 1 && !player.ghost) {
    if (out) play('thud', undefined, Math.min(1, player.landed / 2.5)) // in a suit, you hear it through your body
    else land(Math.min(0.6, player.landed / 8))
  }
  walking += ((moved > 0.001 && !aloft ? 1 : 0) - walking) * Math.min(1, dt * 8)
  if (!dock.active && !cutscene) camera.position.y = player.eye + (Math.abs(Math.sin(stride)) - 0.5) * (out ? 0.1 : 0.06) * walking // the foot lands at the bottom of the bob
  const helmet = suited && !player.ghost
  if (helmet !== wasSuited) (wasSuited = helmet), document.body.classList.toggle('suited', helmet), arms.gloves(helmet)
  if (out !== wasOut) (wasOut = out), outside(out)
  const deep = mapId === 'desert' && under === 'cave' && here?.name !== 'Temple' // in the pyramid and the tombs under the sand (the temple's doors stand open)
  if (deep !== wasDeep) (wasDeep = deep), underground(deep)

  // The visor: mist with each breath out (more the harder you're breathing); frost creeping in down in the ice mine,
  // where the sun never reaches, melting back once you're out of it.
  frost = helmet ? Math.min(1, Math.max(0, frost + (here?.name === 'Ice Mine' ? dt / 10 : -dt / 6))) : 0
  finish.uniforms.mist.value = helmet ? exhale() * (0.08 + 0.6 * exertion) : 0
  finish.uniforms.frost.value = frost
  finish.uniforms.aspect.value = innerWidth / innerHeight

  document.body.classList.toggle('docked', dock.active)
  document.body.classList.toggle('scoping', dock.scoping)
  if (!state || !menuEl.hidden) titleShot(t) // the title screen (and back on it after leaving a room)
  if (!cutscene) {
    arms.group.visible = !hiding && overlay.hidden === true && !dock.scoping
    arms.group.position.copy(camera.position)
    arms.group.quaternion.copy(camera.quaternion)
    reach += ((dock.pressing ? 1 : 0) - reach) * Math.min(1, dt * 14) // at a console: the right hand reaches in to press
    for (const [i, a] of arms.arms.entries()) a.position.set(i ? 0.22 - reach * 0.08 : -0.22, -0.5 + Math.sin(stride + i * Math.PI) * 0.012 + (i ? reach * 0.1 : 0), -0.05 - (i ? punch * 0.3 + reach * 0.18 : 0))
  }
  punch = Math.max(0, punch - dt * 4)

  // Sabotage you can see: lights out kills the room lights (a dying flicker), a meltdown pulses them red.
  // A lockout turns the airlocks' lights red; a breached module's lights stutter, tinged red.
  const s = state?.phase === 'playing' ? state.sabotage?.kind : undefined
  const pulse = 0.55 + 0.45 * Math.sin(t / 150)
  const sealed = lockout()
  // The flicker holds for 70 ms at a time, whatever the frame rate: a light catching, not a strobe.
  for (const [i, l] of world.lights.entries()) {
    const leak = l.userData.room === breach
    const flick = hash(Math.floor(t / 70), i)
    l.color.setHex(s === 'meltdown' || (sealed && l.userData.lock) || leak ? 0xff2020 : l.userData.color)
    l.intensity = l.userData.intensity * (s === 'lights' ? (flick < 0.025 ? 0.5 : 0.04) : s === 'meltdown' || (sealed && l.userData.lock) ? pulse : leak ? (flick < 0.1 ? 0.15 : 0.7) : 1)
  }
  arms.light.intensity = arms.light.userData.intensity * (s === 'lights' ? 0.25 : 1) // your own arms go dark with the room

  // A solar flare: the light goes harsh and white as it comes (most of all out on the regolith), and outside your suit's
  // geiger counter ticks, faster and faster.
  const flareLeft = s === 'flare' ? Math.max(0, sabEndAt - performance.now()) / FLARE_MS : 1
  flaring += ((s === 'flare' ? (out ? 0.55 : 0.25) + (out ? 0.45 : 0.15) * (1 - flareLeft) : 0) - flaring) * Math.min(1, dt * 2)
  const g = GRADES[mapId], k = flaring
  finish.uniforms.saturation.value = g.saturation * (1 - 0.5 * k)
  finish.uniforms.contrast.value = g.contrast * (1 + 0.3 * k)
  finish.uniforms.gain.value.set(g.gain[0] + 0.3 * k, g.gain[1] + 0.28 * k, g.gain[2] + 0.2 * k)
  if (s === 'flare' && out && !player.ghost && Math.random() < dt * (3 + 30 * (1 - flareLeft))) play('tick', undefined, 0.3)
  if (vapour) {
    const p = vapour.geometry.attributes.position as THREE.BufferAttribute, base = vapour.userData.base as Float32Array
    for (let i = 0; i < p.count; i++) p.setXYZ(i, base[i * 3] + Math.sin(t / 1300 + i) * 0.5, base[i * 3 + 1] + ((t / 2500 + i * 0.37) % 1) * 1.2, base[i * 3 + 2] + Math.cos(t / 1700 + i * 1.3) * 0.5)
    p.needsUpdate = true
    if (t > hissAt && Math.hypot(camera.position.x - vapour.userData.x, camera.position.z - vapour.userData.z) < 16) (hissAt = t + 1400), play('hiss', { x: vapour.userData.x, z: vapour.userData.z }, 0.7)
  }

  // Alone in the dark: the lights out and nobody alive in sight for a while, you hear your heart, quickening, and the
  // edges of your view pulse with it. Only what you can see counts: it never knows where anyone else is.
  const dark = state?.phase === 'playing' && s === 'lights' && !me?.dead && !hiding
  alone = dark && !seen().some(o => !o.ghost && Math.hypot(o.x - camera.position.x, o.z - camera.position.z) < fog.far + 1) ? alone + dt : 0
  if (alone > 8 && (beatIn -= dt) <= 0) heartbeat(0.5 + Math.min(0.4, (alone - 8) / 40)), (beatIn = 60 / (62 + Math.min(48, (alone - 8) * 2.5))), (beat = 1)
  beat = Math.max(0, beat - dt * 3)
  finish.uniforms.darkness.value = 1.25 + beat * 0.4

  mapYou(camera.position.x, camera.position.z, look.setFromQuaternion(camera.quaternion).y)
  for (const c of markers) c.userData.marker.position.y = c.userData.y + 2.1 + Math.sin(t / 250) * 0.08 // bobbing task markers
  for (let i = effects.length - 1; i >= 0; i--) if (!effects[i].update(dt)) effects.splice(i, 1)
  if (cache) {
    cache.update(dt)
    // the sonar: within 12 m it pings, quicker and higher as you close in
    const d = Math.hypot(cache.group.position.x - camera.position.x, cache.group.position.z - camera.position.z)
    if (d < 12 && (pingIn -= dt) <= 0) (pingIn = 0.35 + (d / 12) * 1.6), play('ping', { x: cache.group.position.x, z: cache.group.position.z }, 0.25 + 0.5 * (1 - d / 12))
  }

  // Up a lookout (over the canopy, over the rooftops) the haze thins: you see seven times as far; from the sky deck,
  // thirteen, and the haze only starts a good way out.
  // Lights out closes in over a second or so, and opens up again the same: a cut straight to black looked like a glitch.
  const ease = Math.min(1, dt * 2.5)
  vision += (map.sight ? Math.min(visionGoal - vision, vision) : visionGoal - vision) * ease // with no fog to go back to it lifts as it rolled in, not all at once
  fog.color.lerp(haze, ease)
  const high = THREE.MathUtils.smoothstep(camera.position.y, 30, 60)
  fog.far = Math.min(vision * (1 + 6 * THREE.MathUtils.smoothstep(camera.position.y, 11, 19) + 6 * high), map.sight ?? Infinity)
  fog.near = Math.max(2, fog.far * world.clear) + fog.far * 0.4 * high // where it starts: the map's own (only its far end is your vision)
  if (storyAloft()) (fog.far = Math.max(fog.far, 160)), (fog.near = Math.max(fog.near, 20)) // over the jungle, the valley: see down to it
  const nextFar = Math.max(mapId === 'moon' ? 190 : 100, fog.far * 1.05) // the moon: its sky hangs at 160 m, past the ship
  if (Math.abs(nextFar - camera.far) > 0.5) (camera.far = nextFar), camera.updateProjectionMatrix()

  // The sun on the screen, for the shafts of light streaming from it (only while you're looking its way).
  if (world.post) {
    const sunDot = camera.getWorldDirection(gaze).dot(world.post.sun)
    const strength = world.post.shafts * THREE.MathUtils.smoothstep(sunDot, 0.25, 0.8)
    if (strength > 0.001) {
      sunAt.copy(world.post.sun).multiplyScalar(1000).add(camera.position).project(camera)
      if (Number.isFinite(sunAt.x) && Number.isFinite(sunAt.y)) {
        finish.uniforms.sun.value.set(sunAt.x * 0.5 + 0.5, sunAt.y * 0.5 + 0.5)
        finish.uniforms.shafts.value = strength
      } else {
        finish.uniforms.shafts.value = 0
      }
    } else {
      finish.uniforms.shafts.value = 0
    }
  }
  updateAvatars(dt, t / 1000)
  if (world.balloon && storyAloft()) veil(camera.position, Infinity) // everyone's in the basket, not down on the green yet
  else veil(dock.active && !dock.scoping ? dock.at : undefined)
  world.update(t / 1000, camera.position, camera.getWorldDirection(gaze), suited && !player.ghost && !sealed)
  const rawDeg = (((Math.atan2(gaze.x, -gaze.z) * 180) / Math.PI) + 360) % 360
  const half = Math.round(rawDeg * 2)
  if (half !== lastHalf) (lastHalf = half), (compassTrack.style.transform = `translateX(${(-140 - rawDeg * 1.6).toFixed(1)}px)`)
  const whole = Math.round(rawDeg) % 360
  if (whole !== lastDeg) (lastDeg = whole), (compassDeg.textContent = `${whole}°`)
  showFlag(rawDeg)
  aim()
  // Voted out on the Moon: everyone watches the ship launch with them aboard, in its own little scene.
  const ej = mapId === 'moon' && state?.phase === 'meeting' && world.cine ? ejection() : undefined
  if (ej) {
    cine ??= launch(world)
    if (!launching) (launching = true), play('roar', undefined, 0.9)
    cine.update(ej.ms, innerWidth / innerHeight)
    scenePass.scene = cine.scene
    scenePass.camera = cine.camera
    handsPass.enabled = false
    composer.render()
    scenePass.scene = scene
    scenePass.camera = camera
    handsPass.enabled = true
  } else if (watching === 'cams' && !camsBox.classList.contains('off')) renderCams()
  else composer.render()
  if (isCluesOpen()) tickClues(dt)
  if (!ej) launching = false
  if (!!ej !== document.body.classList.contains('cine')) document.body.classList.toggle('cine', !!ej) // no crosshair or visor on the shot
})

setCluesOpener(clips => openClues(clips, map, mapId, scene, renderer, camViews))

const voiceHud = $('voice-hud')
function renderVoiceHud(r: RoomState, me: PlayerInfo | undefined) {
  const show = !!me && (r.phase === 'lobby' || r.phase === 'playing')
  const list = show ? r.players.filter(p => !p.bot && (r.phase === 'lobby' || me?.dead || !p.dead)) : []
  voiceHud.hidden = !show || !list.length
  if (voiceHud.hidden) return
  voiceHud.replaceChildren(
    ...list.map(p => {
      const li = document.createElement('li')
      if (p.dead) li.className = 'dead'
      li.style.setProperty('--c', `#${COLORS[p.color].toString(16).padStart(6, '0')}`)
      const dot = document.createElement('i')
      const name = Object.assign(document.createElement('span'), { className: 'vn', textContent: p.name + (p.id === r.you ? ' (you)' : '') })
      li.append(dot, name, micBadge(p.id, !!p.voice))
      return li
    }),
  )
}
setInterval(() => !voiceHud.hidden && overlay.hidden && updateMicBadges(voiceHud), 75)

if (import.meta.env.DEV) Object.assign(window, { player, camera, scene, socket, renderer, composer, quality, levels, dock, touch, does, useStation, debug: () => ({ map, state, world }) }) // console debugging

// Multiplayer
let klaxon: AudioBufferSourceNode | undefined // meltdown alarm loop
socket.on('room', r => {
  const old = state
  const prev = old?.phase
  state = r
  if (picked && r.map === picked) (picked = undefined), reveal(r.map) // the room's there too: show it
  else if (r.map !== mapId && !picked) cover(r.map), change(r.map), reveal(r.map) // (while one's picked, a word sent before it is old news)
  me = r.players.find(p => p.id === r.you)
  todo = new Set(r.tasks)
  killReadyAt = performance.now() + r.killIn
  meetReadyAt = performance.now() + (r.meetingIn ?? 0)
  sabReadyAt = performance.now() + r.sabIn
  sabEndAt = performance.now() + (r.sabotage?.endIn ?? 0)
  surgeEndAt = r.surgeIn ? performance.now() + r.surgeIn : 0
  const surging = r.phase === 'playing' && !!r.surgeIn
  if (surging && !surgeSplash) splash('GRID SURGE', 'Doors unlocked · Crew visibility increased for 30s', '', 4000)
  surgeSplash = surging
  const preCooled = r.phase === 'playing' && !!r.preCool
  if (preCooled && !preCoolSplash) splash('REACTOR PRE-COOLED', 'Meltdown cleared · Sabotage delayed +15s', '', 4000)
  preCoolSplash = preCooled
  disguiseEnd = performance.now() + (r.disguise?.endIn ?? 0)
  guardEnd = performance.now() + (r.guardIn ?? 0)
  hackEnd = performance.now() + (r.hackIn ?? 0)
  exposeEnd = r.exposeIn === undefined ? 0 : performance.now() + r.exposeIn
  // The hacker's watch: the cameras open when the server starts it, and close when it runs out (a meeting: announce)
  if (r.phase === 'playing' && r.hackIn && !watching) watch('cams'), (hacking = true)
  else if (r.phase === 'playing' && !r.hackIn && hacking) (hacking = false), watching === 'cams' && resume()
  world.pings.forEach((s, i) => {
    const p = r.pings?.[i]
    s.visible = !!p
    if (p) s.position.set(p.x, (grid(map).h(p.x, p.z) ?? 0) + 2.6, p.z)
  })
  doorsAt = performance.now() + (r.doors?.endIn ?? 0)
  introEnd = performance.now() + r.introIn
  renderRoom(r)
  renderHud(r, me)
  renderVoiceHud(r, me)
  renderMeeting(r)
  syncAvatars(scene, r.players, r.map, r.you)
  // Bots pick their figures as the round starts, when its cutscene begins: have them all in by then
  if (r.phase === 'lobby' && MAPS[r.map].story && r.settings.bots) PICKABLE.forEach(s => want(s))
  for (const b of syncBodies(scene, r.bodies, r.map, world.bodyMark)) if (Math.hypot(b.x - camera.position.x, b.z - camera.position.z) < 10) play('kill', b), hit() // killer, victim, witnesses
  player.ghost = !!me?.dead
  player.speed = r.settings.speed
  ghostly(arms, player.ghost)
  if (me) arms.suit.color.setHex(COLORS[me.color])
  document.body.classList.toggle('ghost', player.ghost)
  const s = r.sabotage?.kind
  haze.setHex(s === 'lights' ? world.mist : world.sky) // lights out: the haze goes black too (in the jungle by day, a thick fog rolls in)
  const boost = surging && !me?.saboteur && !me?.dead && s !== 'lights' ? 6 : 0
  visionGoal = s === 'lights' && !me?.dead && !me?.saboteur ? VISION.dark : (map.sight ?? (me?.dead ? VISION.ghost : me?.saboteur ? r.settings.saboteurVision : r.settings.crewVision) + boost)
  const lit = (c: THREE.Object3D, on: boolean, k = 1.5) => c.userData.screen.material.color.setHex(c.userData.color).multiplyScalar(on ? k : 0.3)
  // Task hints: bright screens, a marker floating over each console, dots on the map. Comms down: none of them.
  const hint = (i: number) => todo.has(i) && s !== 'comms' && r.phase === 'playing' && r.hunt?.station !== i // a read riddle: its answer's the way
  for (const c of world.consoles) lit(c, hint(c.userData.station)), (c.userData.marker.visible = hint(c.userData.station))
  for (const c of world.fixes) lit(c, fixes(map.fixes[c.userData.fix], c.userData.fix), 3), (c.userData.marker.visible = fixes(map.fixes[c.userData.fix], c.userData.fix))
  mapMarks(map.stations.filter((_, i) => hint(i)), map.fixes.filter(fixes), r.pings)
  const leak = r.phase === 'playing' && s === 'breach' ? r.sabotage?.room : undefined
  for (const [room, mesh] of world.doors) mesh.visible = r.doors?.room === room || leak === room
  player.door = r.doors && doorTrees.get(r.doors.room)
  if (leak !== old?.sabotage?.room || (leak && !vapour)) breachVapour(leak)
  arms.carry(r.phase === 'playing' ? carrying(map, todo) : undefined)
  // The riddle's cache: hanging in its room, for you alone, till you take it.
  const h = r.phase === 'playing' ? r.hunt : undefined
  if (!h || cache?.station !== h.station) hide()
  if (h && !cache) {
    cache = Object.assign(cacheObject(mapId === 'jungle' || mapId === 'town' ? 0xffc060 : mapId === 'cyberpunk' ? 0xff40e0 : mapId === 'desert' ? 0xffd070 : 0x9fe0ff), { station: h.station })
    cache.group.position.set(h.x, (grid(map).h(h.x, h.z) ?? 0) + 1.1, h.z)
    scene.add(cache.group)
  }
  renderPager(r)
  // Off the console when it's no longer yours to work: a meeting, your task done by someone else's half, a fix made.
  if (dock.active && r.phase !== 'playing') leaveDock()
  replayRoom(r)
  ambientOn(r.phase === 'playing' && !(storyOn() && map.story === 'crash'))
  mend(r)
  document.body.classList.toggle('comms', r.phase === 'playing' && s === 'comms') // the visor's readouts flicker out
  const alarm = r.phase === 'playing' && r.sabotage?.endIn !== undefined // a timed one
  document.body.classList.toggle('alarm', alarm)
  if (alarm && !klaxon) klaxon = play('klaxon', undefined, 0.6, true)
  if (!alarm && klaxon) klaxon.stop(), (klaxon = undefined)
  const was = old?.sabotage?.kind
  if (s !== was && (s === 'lights' || s === 'comms')) play('down')
  if (s !== was && s === 'flare') play('siren', undefined, 0.7)
  if (s !== was && s === 'breach') play('alarm')
  if (was && !s && r.phase === 'playing') play('task') // fixed
  if ((r.doors && !old?.doors) || (old && r.vent !== old.vent)) play('clank') // doors slam; your vent lid
  if (r.vent !== old?.vent) {
    // Into a vent: the big map opens to pick where to go. Out of one: it closes.
    document.body.classList.toggle('venting', r.vent !== undefined)
    if (r.vent !== undefined && old?.vent === undefined) chooseVent()
    if (r.vent === undefined && old?.vent !== undefined) doneChoosing(), mapVent()
    if (r.vent !== undefined && old?.vent !== undefined) (pick = undefined), mapVent(map.vents[r.vent]) // arrived
  }
  if (fixOpen !== undefined && !fixes(map.fixes[fixOpen], fixOpen)) dock.active ? leaveDock() : taskOpen() && resume() // someone else fixed it
  if (r.phase !== prev) announce(r, prev)
})
socket.on('prints', (list, from) => prints?.add(list, from))
// A crewmate finished a visual task: a scan sweeps round them, or a beacon lights the sky over its console.
socket.on('fx', (i, by) => {
  const s = map.stations[i]
  if (!s?.visual) return
  const who = by === state?.you ? camera.position : seen().find(p => p.id === by)
  const at = s.visual === 'scan' && who ? who : s
  const y = grid(map).h(at.x, at.z) ?? 0
  const color = s.visual === 'scan' ? 0x40ffb0 : mapId === 'jungle' || mapId === 'desert' || mapId === 'town' ? 0xffa040 : mapId === 'cyberpunk' ? 0xff40e0 : 0x9fd8ff
  effects.push((s.visual === 'scan' ? scanFx : beaconFx)(scene, { x: at.x, y, z: at.z }, color))
  play(s.visual === 'scan' ? 'scan' : 'beam', at, s.visual === 'scan' ? 0.8 : 1)
})
socket.on('replay', r => {
  setReplay(r)
  if (state) renderRoom(state) // "watch last round" in the lobby
})

// The story's helicopter: whole in the lobby, wrecked when the round starts, repaired as the task bar fills. A cutscene
// sets it itself, while it's on.
function mend(r: RoomState, now = !storyOn()) {
  if (!world.wreck || !now) return
  const bar = r.taskBar
  world.wreck.repair(r.phase === 'lobby' ? 2 : r.phase === 'over' ? (r.winner === 'crew' ? 3 : 0) : bar >= 1 ? 3 : Math.floor(bar * 3))
  shadowsChanged() // its parts come and go
}

function announce(r: RoomState, prev?: RoomState['phase']) {
  if (r.phase !== 'playing') radioStageSeen = 0
  const rs = r.phase === 'playing' ? (r.radio?.stage ?? 0) : 0
  if (rs === 2 && radioStageSeen < 2 && !r.radio?.deaf) {
    splash('RADIO BOOSTED', `Freq ${r.radio?.freq?.join('') ?? ''} · Press [G] to tune in. Say "OVER" when done.`, '', 4500)
  }
  radioStageSeen = rs
  if (r.phase !== 'playing') stopStory() // a cutscene ends with the phase it's for
  if (marking() && r.phase !== 'playing' && r.phase !== 'lobby') closeMap() // the map's gone with the HUD
  if (r.phase === 'meeting') {
    play('alarm')
    unwatch()
    closeTask()
    player.controls.unlock() // free the mouse for voting and chat; you're frozen in your seat
    overlay.hidden = true
    return
  }
  if (prev === 'meeting' || busy()) closeClues(), resume() // back in the game: grab the mouse again
  if (r.phase === 'playing' && prev === 'meeting') return
  if (r.phase === 'playing' && prev === 'lobby' && map.story && r.introIn > 0) {
    // The crash: in the helicopter over the jungle, then you come to at the camp's table and learn your role. The
    // balloon: down over the valley to the village green, and it leaves you there.
    const { wreck, balloon } = world, { x, z } = map.spawn, y = grid(map).h(x, z) ?? 0
    const opening = {
      camera, players: r.players, you: r.you, style: mapId, left: r.introIn,
      seat: () => {
        camera.position.set(player.collider.end.x, player.eye, player.collider.end.z)
        camera.lookAt(x, y + 1, z)
      },
      wake: () => state && (mend(state, true), roleSplash(state)), // the wreck's on its pad
      done: () => (state && mend(state), player.controls.isLocked || relock(), ambientOn(state?.phase === 'playing')), // straight into the game, no menu
    }
    if (wreck) intro({ ...opening, scene, wreck, arms, saboteur: !!me?.saboteur }), ambientOn(false)
    else if (balloon) arrival({ ...opening, balloon, green: new THREE.Vector3(x, y, z) })
    overlay.hidden = true
  } else if (r.phase === 'playing') roleSplash(r)
  else if (r.phase === 'over') {
    const sabs = r.players.filter(p => p.saboteur).map(p => p.name)
    const crew = r.winner === 'crew'
    const jester = r.winner === 'jester' && r.players.find(p => p.role === 'jester')?.name
    const story = world.wreck && prev && !jester // the ending: the crew fly out in the helicopter they fixed, or the saboteurs stand by the wreck
    // then the replay, till the host takes everyone back to the lobby
    const replay = () => {
      if (state?.phase !== 'over' || !hasReplay()) return
      openReplay()
      overlay.hidden = true
      player.controls.unlock()
    }
    if (jester) splash('JESTER WINS', `${jester} wanted to be voted out, and you obliged. Saboteurs: ${sabs.join(', ') || 'left the game'}`, 'sab', 3500)
    else splash(crew ? (world.wreck ? 'CREW ESCAPED' : 'CREW WINS') : world.wreck ? 'STRANDED' : 'SABOTEURS WIN', `${world.wreck && !crew ? 'The jungle keeps you. ' : ''}Saboteurs: ${sabs.join(', ') || 'left the game'}`, crew ? '' : 'sab', story ? 8000 : 3500)
    if (story) {
      outro({ scene, camera, wreck: world.wreck!, players: r.players, crewWon: crew, style: mapId, done: () => (state && mend(state), (overlay.hidden = player.controls.isLocked), replay()) })
      overlay.hidden = true
    } else setTimeout(replay, 3500)
  } else if (r.phase === 'lobby' && prev === 'over') {
    closeReplay()
    if (!player.controls.isLocked) overlay.hidden = false
  }
}

function roleSplash(r: RoomState) {
  const story = MAPS[r.map].story === 'crash' // the saboteur brought the helicopter down
  if (me?.saboteur) {
    const allies = r.players.filter(p => p.saboteur && p !== me).map(p => p.name)
    const why = story ? 'You brought it down. Make sure nobody leaves.' : 'Eliminate the crew. Fake tasks help you blend in.'
    splash('SABOTEUR', allies.length ? `${story ? 'You brought it down. ' : ''}Your partner: ${allies.join(', ')}` : why, 'sab', 4000)
  } else {
    const n = saboteurCount(r.players.length, r.settings.saboteurs)
    const among = `${n} saboteur${n === 1 ? ' is' : 's are'} among you.`
    if (me?.role === 'sheriff') splash('SHERIFF', `One shot [Q]. Hit a saboteur and they're out; hit a crewmate and you die instead. ${among}`, '', 5000)
    else if (me?.role === 'medic') splash('MEDIC', `Shield someone [Q]: it stops one kill, a fresh one after every meeting. Go on guard [F] for ${GUARD_MS / 1000}s: a kill on you fails, and you see who tried. ${among}`, '', 6000)
    else if (me?.role === 'hacker') splash('HACKER', `Every task you finish banks ${HACK_MS / 1000}s on the security cameras, watched from anywhere [Q]. Save them up or spend them now. ${among}`, '', 6000)
    else if (me?.role === 'jester') splash('JESTER', `You're on nobody's side. Get yourself voted out and you win alone. Your tasks are fake. ${among}`, '', 6000)
    else if (me?.role === 'detective') splash('DETECTIVE', `Examine a body [Q] within ${TRAIL_MS / 1000}s of the kill: when they died, and ${suspects(r.players.length)} names, one of them the killer's look. Once between meetings. ${among}`, '', 6000)
    else splash('CREW', `${story ? 'The chopper is wrecked. Fix it to get out.' : 'Finish your tasks.'} ${among}`, '', 4000)
  }
}

// A red flash at the edges of the screen when a kill happens near you.
function hit() {
  document.body.classList.remove('hit')
  void document.body.offsetWidth // restart the animation
  document.body.classList.add('hit')
  setTimeout(() => document.body.classList.remove('hit'), 600) // it shares ::after with the ghost tint
}

socket.on('killed', (by, cause) => {
  if (busy()) resume()
  leaveDock()
  if (cause === 'flare') splash('CAUGHT IN THE FLARE', 'The radiation got you out on the regolith. Finish your tasks as a ghost.', 'sab', 4000)
  else if (cause === 'breach') splash('NO AIR', `${state?.sabotage?.room ?? 'The module'} lost its air with you in it. Finish your tasks as a ghost.`, 'sab', 4000)
  else if (cause === 'shot') splash('SHOT', `${state?.players.find(p => p.id === by)?.name} was the sheriff.`, 'sab', 4000)
  else if (cause === 'misfire') splash('WRONG CALL', `${state?.players.find(p => p.id === by)?.name} was crew, and the shot cost you your life. Finish your tasks as a ghost.`, 'sab', 4500)
  else splash('KILLED', `by ${state?.players.find(p => p.id === by)?.name}. Finish your tasks as a ghost.`, 'sab', 4000)
})
socket.on('note', (title, text) => (splash(title, text, title === 'BLOCKED' ? 'sab' : '', title === 'CLUE' ? 6000 : 3500), play('clank')))
socket.on('teleport', (x, z) => {
  player.teleport(x, z)
  if (state?.phase === 'meeting' || state?.phase === 'lobby') camera.lookAt(map.spawn.x, 1, map.spawn.z) // seated: face the table
})
// Back after the server restarted, or after too long away (GRACE in server/src/index.ts): to the menu (the ?room= link
// survives), saying why
socket.on('lost', () => state && ((sessionStorage.lost = '1'), location.reload()))
if (sessionStorage.lost) ($('error').textContent = 'You lost your place in the room: away too long, or the server restarted.'), delete sessionStorage.lost
// The link dropped (a phone's signal, another app): say so till it's back, with your seat
const net = $('net')
socket.on('disconnect', () => (net.hidden = !state))
socket.on('connect', () => (net.hidden = true))
setInterval(() => {
  updateVoice(state, camera.position.x, camera.position.z, suited && !player.ghost)
  if (watching) watchTick()
}, 250)
setInterval(() => {
  const at = dock.active ? player.collider.end : camera.position // at a console the camera leans in; you stand where you were
  if (state && !storyOn()) socket.emit('move', at.x, at.z, look.setFromQuaternion(camera.quaternion).y, player.air, suited && !player.ghost)
}, 1000 / TICK_HZ)
