import * as THREE from 'three'
import { MAPS, grid, type MapId } from '../../shared/maps'
type MapDef = (typeof MAPS)[MapId]
import { COLORS, type ClueClip } from '../../shared/types'
import { pose, type Character } from './character'
import { ASTRONAUT, hasFigure, person } from './figures'
import { drawVhsFrame, formatTimecode } from './vhs'

const W = 320
const H = 240
const SKIP_GLITCH_MS = 500 // how long the static snow burst plays when hitting a corrupted gap
const SAMPLE_INTERVAL_MS = 66 // ~15 fps VHS tape playback

const $ = (id: string) => document.getElementById(id)!
const box = $('clue-box')
const canvas = $('clue-canvas') as HTMLCanvasElement
const ctx = canvas.getContext('2d')!
const statusEl = $('clue-status')
const camEl = $('clue-cam')
const tcEl = $('clue-tc')
const playBtn = $('clue-play') as HTMLButtonElement
const scrub = $('clue-scrub') as HTMLInputElement
const tabs = $('clue-tabs')

const rt = new THREE.WebGLRenderTarget(W, H)
const pixels = new Uint8Array(W * H * 4)
const tmpCanvas = Object.assign(document.createElement('canvas'), { width: W, height: H })
const tmpCtx = tmpCanvas.getContext('2d')!
const imgData = tmpCtx.createImageData(W, H)

interface ReplayContext {
  clips: ClueClip[]
  map: MapDef
  style: MapId
  scene: THREE.Scene
  renderer: THREE.WebGLRenderer
  camViews: THREE.PerspectiveCamera[]
  group: THREE.Group
  actors: Map<string, { c: Character; phase: number; x: number; z: number }>
}

let active: ReplayContext | undefined
let clipIdx = 0
let playMs = 0
let playing = true
let glitchLeft = 0
let lastSkipAt = -1
let drawAccum = 0

export const isCluesOpen = () => !box.hidden && !!active

$('clue-close').onclick = () => closeClues()
playBtn.onclick = () => {
  playing = !playing
  playBtn.textContent = playing ? 'Pause' : 'Play'
  if (!glitchLeft) {
    statusEl.textContent = playing ? 'PLAY ▶' : 'PAUSE ❚❚'
    statusEl.classList.remove('skip')
  }
}
scrub.oninput = () => {
  if (!active) return
  const clip = active.clips[clipIdx]
  let t = (Number(scrub.value) / 1000) * clip.duration
  const hit = clip.skips.find(s => t >= s.at && t < s.to)
  if (hit) {
    t = hit.to
    glitchLeft = 350
  }
  playMs = t
  lastSkipAt = -1
  drawAccum = SAMPLE_INTERVAL_MS
}

function selectClip(i: number) {
  clipIdx = i
  playMs = 0
  playing = true
  glitchLeft = 0
  lastSkipAt = -1
  drawAccum = SAMPLE_INTERVAL_MS
  playBtn.textContent = 'Pause'
  statusEl.textContent = 'PLAY ▶'
  statusEl.classList.remove('skip')
  tabs.querySelectorAll('button').forEach((b, idx) => b.classList.toggle('on', idx === i))
}

export function openClues(
  clips: ClueClip[],
  map: MapDef,
  style: MapId,
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  camViews: THREE.PerspectiveCamera[],
) {
  closeClues()
  if (!clips.length) return
  const group = new THREE.Group()
  group.visible = false
  scene.add(group)
  active = { clips, map, style, scene, renderer, camViews, group, actors: new Map() }
  tabs.replaceChildren(
    ...clips.map((c, i) => {
      const b = document.createElement('button')
      b.type = 'button'
      b.textContent = `TAPE ${i + 1}`
      b.onclick = () => selectClip(i)
      return b
    }),
  )
  selectClip(0)
  box.hidden = false
}

export function closeClues() {
  box.hidden = true
  if (!active) return
  active.scene.remove(active.group)
  active = undefined
}

function getActor(ctx: ReplayContext, color: number, skin: number) {
  const key = `${color}|${skin}`
  let a = ctx.actors.get(key)
  if (!a) {
    const c = person(ctx.style, COLORS[color] ?? 0xeeeeee, {}, skin)
    ctx.group.add(c.group)
    ctx.actors.set(key, (a = { c, phase: 0, x: 0, z: 0 }))
  }
  return a
}

function poseClipAt(ctx: ReplayContext, clip: ClueClip, tMs: number) {
  const frames = clip.frames
  if (!frames.length) return
  let A = frames[0]
  let B = frames[frames.length - 1]
  for (let i = 0; i < frames.length; i++) {
    if (frames[i].t <= tMs) A = frames[i]
    if (frames[i].t >= tMs) {
      B = frames[i]
      break
    }
  }
  // Don't interpolate across a corrupted skip gap
  const crossesSkip = clip.skips.some(s => A.t < s.at && B.t >= s.to)
  const f = crossesSkip || A === B ? 0 : Math.max(0, Math.min(1, (tMs - A.t) / (B.t - A.t || 1)))
  const { h } = grid(ctx.map)
  const seenKeys = new Set<string>()
  for (const [color, ax, az, ayaw, aair, asuit, askin] of A.moves) {
    const rawSkin = askin ?? 0
    const skinKey = asuit && hasFigure(ASTRONAUT) ? ASTRONAUT : hasFigure(rawSkin) ? rawSkin : 0
    seenKeys.add(`${color}|${skinKey}`)
    const b = B.moves.find(m => m[0] === color)
    const x = b ? ax + (b[1] - ax) * f : ax
    const z = b ? az + (b[2] - az) * f : az
    const turn = b ? b[3] - ayaw : 0
    const yaw = ayaw + Math.atan2(Math.sin(turn), Math.cos(turn)) * f
    const air = b ? aair + (b[4] - aair) * f : aair
    const actor = getActor(ctx, color, skinKey)
    const dist = Math.hypot(x - actor.x, z - actor.z)
    actor.x = x
    actor.z = z
    actor.phase += dist * 2.2
    actor.c.suited(!!asuit)
    const y = h(x, z) ?? 0
    actor.c.group.position.set(x, y + air, z)
    actor.c.group.rotation.set(0, yaw, 0)
    actor.c.group.visible = true
    pose(actor.c, actor.phase, dist > 0.01 ? 0.8 : 0, tMs / 1000)
  }
  for (const [key, actor] of ctx.actors) {
    if (!seenKeys.has(key)) actor.c.group.visible = false
  }
}

export function tickClues(dt: number) {
  if (!active || box.hidden) return
  const clip = active.clips[clipIdx]
  if (!clip) return

  if (glitchLeft > 0) {
    glitchLeft = Math.max(0, glitchLeft - dt * 1000)
    if (glitchLeft === 0) {
      statusEl.textContent = playing ? 'PLAY ▶' : 'PAUSE ❚❚'
      statusEl.classList.remove('skip')
    }
  } else if (playing) {
    playMs += dt * 1000
    const hit = clip.skips.find(s => playMs >= s.at && playMs < s.to && lastSkipAt !== s.at)
    if (hit) {
      lastSkipAt = hit.at
      playMs = hit.to
      glitchLeft = SKIP_GLITCH_MS
      statusEl.textContent = 'TAPE SKIP · SIGNAL LOST'
      statusEl.classList.add('skip')
    } else if (playMs >= clip.duration) {
      playMs = 0
      lastSkipAt = -1
    }
  }

  scrub.value = String(Math.round((playMs / Math.max(1, clip.duration)) * 1000))
  const camInfo = active.map.cams[clip.cam]
  camEl.textContent = `CAM 0${clip.cam + 1}${camInfo ? ` · ${camInfo.name.toUpperCase()}` : ''}`
  tcEl.textContent = glitchLeft > 0 ? '--:--:--:--' : formatTimecode(playMs)

  drawAccum += dt * 1000
  if (drawAccum < SAMPLE_INTERVAL_MS) return
  drawAccum = 0

  if (glitchLeft > 0) {
    drawVhsFrame(ctx, null, { glitch: 1 })
    return
  }

  const cam = active.camViews[clip.cam] ?? active.camViews[0]
  if (!cam) return
  poseClipAt(active, clip, playMs)

  const prevTarget = active.renderer.getRenderTarget()
  const prevAspect = cam.aspect
  cam.aspect = W / H
  cam.updateProjectionMatrix()
  active.group.visible = true
  active.renderer.setRenderTarget(rt)
  active.renderer.render(active.scene, cam)
  active.renderer.readRenderTargetPixels(rt, 0, 0, W, H, pixels)
  active.renderer.setRenderTarget(prevTarget)
  active.group.visible = false
  cam.aspect = prevAspect
  cam.updateProjectionMatrix()

  // Flip WebGL pixels vertically into tmpCanvas
  const dst = imgData.data
  const rowBytes = W * 4
  for (let y = 0; y < H; y++) {
    const srcOff = (H - 1 - y) * rowBytes
    dst.set(pixels.subarray(srcOff, srcOff + rowBytes), y * rowBytes)
  }
  tmpCtx.putImageData(imgData, 0, 0)
  drawVhsFrame(ctx, tmpCanvas, { glitch: 0 })
}
