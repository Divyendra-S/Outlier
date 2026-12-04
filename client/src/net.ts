import * as THREE from 'three'
import { io, type Socket } from 'socket.io-client'
import { MAPS, grid, type MapId } from '../../shared/maps'
import { COLORS, SPEED, type Body, type ClientToServer, type PlayerInfo, type ServerToClient } from '../../shared/types'
import { STRIDE, ghostly, pose, type Character } from './character'
import { ASTRONAUT, hasFigure, person, want } from './figures'
import { play } from './sound'
import { speakingLevel } from './voice'

// A secret per tab (survives a refresh, not a new tab): the server gives you your seat back for 30 s after a drop.
const token = (sessionStorage.token ||= [...crypto.getRandomValues(new Uint32Array(4))].map(n => n.toString(36)).join(''))
const serverUrl = import.meta.env.VITE_SERVER_URL?.trim() || undefined
export const socket: Socket<ServerToClient, ClientToServer> = io(serverUrl, { auth: { token } })

// Other players: a character in their color, with a name tag. All normal scene objects, so walls and fog hide them.
// An avatar is shown only while the server sends its position, so the living never see ghosts.
// They're drawn a little in the past, between the two updates from the server either side of that moment: an even glide
// at any frame rate, and through network jitter (updates bunching up, or one arriving late) too.
const DELAY = 180 // ms behind the server: absorbs 3-4 ticks of jitter without feeling laggy
let clock: number | undefined // our clock minus the server's, smoothed against jitter
type Snap = { t: number; x: number; z: number; yaw: number; air: number } // t: server time; air: m off the floor (a jump or a moon hop)
// skin: the look drawn (c), pick: the one they chose; looks: each one built so far, kept to swap back in; look: the name and
// colour on their tag.
type Avatar = { c: Character; skin: number; pick: number; looks: Map<number, Character>; tag: THREE.Sprite; drawTag: (level: number, t: number) => void; tagAt: number; talking: boolean; look: string; data: { id: string }; color: number; style: MapId; x: number; y: number; z: number; yaw: number; ghost: boolean; phase: number; speed: number; seed: number; snaps: Snap[]; suit: boolean }
// Outside on the Moon: a suit on, lunar gravity; and no air, so no footsteps.
const vacuum = (style: MapId, x: number, z: number) => grid(MAPS[style]).at(Math.floor(x), Math.floor(z))?.zone === 'vacuum'
const avatars = new Map<string, Avatar>()

// Who they're drawn as: in a space suit, the astronaut; else the figure they picked. Either only once it has arrived
// (till then the crew, in the crew's own space suit).
const lookOf = (a: Avatar) => (a.suit && hasFigure(ASTRONAUT) ? ASTRONAUT : hasFigure(a.pick) ? a.pick : 0)
// Into the look they should have now (suiting up, coming back in, their figure arriving), in the old one's place.
function dress(a: Avatar) {
  const skin = lookOf(a)
  if (skin === a.skin) return
  let c = a.looks.get(skin)
  if (!c) a.looks.set(skin, (c = person(a.style, a.color, a.data, skin)))
  const old = a.c.group
  c.group.position.copy(old.position), c.group.rotation.copy(old.rotation), (c.group.visible = old.visible)
  c.group.add(a.tag)
  c.suit.color.setHex(a.color)
  c.suited(a.suit)
  ghostly(c, a.ghost)
  const layer = veiled.has(a.data.id) ? 1 : 0
  c.group.traverse(o => o.layers.set(layer))
  old.parent?.add(c.group)
  old.removeFromParent()
  Object.assign(a, { c, skin })
}

// A name tag: the name on a pill of their chosen room color, a mic on/off icon, and a waving border while speaking.
function nameTag(text: string, color: number, data: object, voice: boolean) {
  const canvas = Object.assign(document.createElement('canvas'), { width: 512, height: 96 })
  const g = canvas.getContext('2d')!
  g.font = '600 38px "IBM Plex Mono", ui-monospace, monospace'
  const name = text.length > 15 ? text.slice(0, 14) + '…' : text
  const tw = g.measureText(name).width
  const w = Math.min(484, tw + 86)
  const x = (512 - w) / 2
  const r = (color >> 16) & 255, gr = (color >> 8) & 255, b = color & 255
  const ink = 0.299 * r + 0.587 * gr + 0.114 * b > 145 ? '#0c0e14' : '#f4f6fa'
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthWrite: false }))
  tag.scale.set(1.2, 0.225, 1)
  tag.position.y = 2.28
  tag.userData = data

  const draw = (level: number, t: number) => {
    g.clearRect(0, 0, 512, 96)
    g.fillStyle = `rgba(${r}, ${gr}, ${b}, 0.86)`
    g.beginPath()
    g.roundRect(x, 14, w, 68, 34)
    g.fill()
    if (level > 0.04) {
      const amp = 1.6 + level * 5.2
      const rad = 34
      const straight = Math.max(0, w - 2 * rad)
      const perim = 2 * straight + 2 * Math.PI * rad
      const N = 72
      g.beginPath()
      for (let i = 0; i <= N; i++) {
        let d = (i / N) * perim
        let px = 0, py = 0, nx = 0, ny = 0
        if (d < straight) {
          px = x + rad + d; py = 14; nx = 0; ny = -1
        } else if ((d -= straight) < Math.PI * rad) {
          const a = -Math.PI / 2 + d / rad
          nx = Math.cos(a); ny = Math.sin(a)
          px = x + w - rad + nx * rad; py = 48 + ny * rad
        } else if ((d -= Math.PI * rad) < straight) {
          px = x + w - rad - d; py = 82; nx = 0; ny = 1
        } else {
          d -= straight
          const a = Math.PI / 2 + d / rad
          nx = Math.cos(a); ny = Math.sin(a)
          px = x + rad + nx * rad; py = 48 + ny * rad
        }
        const wave = Math.sin((i / N) * Math.PI * 10 - t * 14) * amp
        const vx = px + nx * wave, vy = py + ny * wave
        if (i === 0) g.moveTo(vx, vy)
        else g.lineTo(vx, vy)
      }
      g.closePath()
      g.strokeStyle = 'rgba(92, 240, 168, 0.95)'
      g.lineWidth = 4
      g.stroke()
    } else {
      g.strokeStyle = 'rgba(8, 10, 16, 0.55)'
      g.lineWidth = 3
      g.stroke()
    }
    g.fillStyle = ink
    g.font = '600 38px "IBM Plex Mono", ui-monospace, monospace'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(name, 256 - 14, 50)
    const mx = x + w - 28, my = 48
    g.save()
    g.strokeStyle = ink
    g.fillStyle = ink
    g.globalAlpha = voice ? 0.95 : 0.45
    g.lineWidth = 2.6
    g.lineCap = 'round'
    g.beginPath()
    g.roundRect(mx - 4.5, my - 11, 9, 14, 4.5)
    g.fill()
    g.beginPath()
    g.arc(mx, my - 1, 8.5, 0, Math.PI)
    g.moveTo(mx, my + 7.5)
    g.lineTo(mx, my + 12)
    g.moveTo(mx - 4.5, my + 12)
    g.lineTo(mx + 4.5, my + 12)
    g.stroke()
    if (!voice) {
      g.globalAlpha = 0.9
      g.beginPath()
      g.moveTo(mx - 10, my - 10)
      g.lineTo(mx + 10, my + 10)
      g.stroke()
    }
    g.restore()
    map.needsUpdate = true
  }
  draw(0, 0)
  return { tag, draw }
}

export function syncAvatars(scene: THREE.Scene, players: PlayerInfo[], style: MapId, you: string) {
  const ids = new Set(players.map(p => p.id))
  for (const [id, a] of avatars) if (!ids.has(id) || a.style !== style) scene.remove(a.c.group), avatars.delete(id)
  for (const p of players) {
    want(p.skin) // yours too: you're in the ending
    if (p.id === you) continue
    let a = avatars.get(p.id)
    if (!a) {
      const data = { id: p.id } // for aiming (kills)
      const pick = p.skin ?? 0
      const skin = hasFigure(pick) ? pick : 0 // the crew till their figure has arrived
      const c = person(style, COLORS[p.color], data, skin)
      const built = nameTag(p.name, COLORS[p.color], data, !!p.voice)
      c.group.add(built.tag)
      c.group.visible = false // until its first position arrives
      scene.add(c.group)
      a = { c, skin, pick, looks: new Map([[skin, c]]), tag: built.tag, drawTag: built.draw, tagAt: 0, talking: false, look: `${p.name}|${p.color}|${p.voice ? 1 : 0}`, data, color: COLORS[p.color], style, x: 0, y: 0, z: 0, yaw: 0, ghost: false, phase: 0, speed: 0, seed: Math.random() * 6, snaps: [], suit: false }
      avatars.set(p.id, a)
    }
    // A new tag when their name, colour, or mic state changes
    const look = `${p.name}|${p.color}|${p.voice ? 1 : 0}`
    if (a.look !== look) {
      a.tag.removeFromParent(), a.tag.material.map?.dispose(), a.tag.material.dispose()
      const built = nameTag(p.name, COLORS[p.color], a.data, !!p.voice)
      a.tag = built.tag
      a.drawTag = built.draw
      a.talking = false
      a.c.group.add(a.tag)
      a.tag.layers.set(veiled.has(a.data.id) ? 1 : 0)
      a.look = look
    }
    Object.assign(a, { pick: p.skin ?? 0, color: COLORS[p.color], ghost: !!p.dead }) // ghost: other ghosts, as seen by a ghost
    dress(a) // their figure came in, or they picked another
    a.c.suit.color.setHex(a.color)
    ghostly(a.c, a.ghost)
  }
}

// Where the people you can see are (the server only sends you those): for voice and the admin map. suit: in a space
// suit, so on the radio.
export const seen = () => [...avatars].filter(([, a]) => a.c.group.visible).map(([id, a]) => ({ id, x: a.x, z: a.z, suit: a.suit, ghost: a.ghost }))
// The nearest person drawn within r of a point that `ok` lets through (a kill: anyone close enough, whichever way you face).
export function nearest(x: number, z: number, r: number, ok: (id: string, at: THREE.Vector3) => boolean) {
  let best: string | undefined
  for (const [id, a] of avatars) {
    const at = a.c.group.position
    const d = Math.hypot(at.x - x, at.z - z)
    if (a.c.group.visible && d <= r && ok(id, at)) (r = d), (best = id)
  }
  return best
}
export const avatarTargets = () => [...avatars.values()].filter(a => a.c.group.visible).map(a => a.c.group)

// Bodies fall where the kill happened and lie there until the next meeting. MARK_MS after one is first seen, a marker
// floats over it, seen through walls, so a body nobody finds still gets found.
const MARK_MS = 10_000
type Corpse = { pivot: THREE.Group; fall: number; y: number; lie: number; at: number; mark: THREE.Sprite }
const bodies = new Map<string, Corpse>()
export function syncBodies(scene: THREE.Scene, list: Body[], style: MapId, mark: THREE.SpriteMaterial): Body[] {
  const ids = new Set(list.map(b => b.id))
  for (const [id, b] of bodies) if (!ids.has(id)) scene.remove(b.pivot, b.mark), bodies.delete(id)
  const added = list.filter(b => !bodies.has(b.id))
  for (const b of added) {
    want(b.skin)
    const out = vacuum(style, b.x, b.z) // killed outside: in their space suit
    const c = person(style, COLORS[b.color], { body: b.id }, out && hasFigure(ASTRONAUT) ? ASTRONAUT : b.skin) // for aiming (reports)
    c.anim?.(1.3, 0.8, 0) // a figure: mid-stride, sprawled
    c.dead()
    c.legs[0].rotation.x = 0.3 // a knee up, one arm flung over the head, the other out to the side
    c.arms[1].rotation.x = 2.9
    c.arms[0].rotation.z = -0.7
    c.group.position.y = -0.9 // pivot round the waist, so it falls onto the spot
    const pivot = new THREE.Group().add(c.group)
    pivot.rotation.order = 'YXZ' // fall over backward first (face up: you see the crossed-out eyes), then face a random way
    pivot.rotation.y = Math.random() * Math.PI * 2
    c.suited(out)
    const y = grid(MAPS[style]).h(b.x, b.z) ?? 0
    pivot.position.set(b.x, y + 0.9, b.z)
    const sign = new THREE.Sprite(mark)
    sign.position.set(b.x, y + 2.2, b.z)
    sign.scale.setScalar(0.7)
    sign.visible = false
    sign.renderOrder = 1 // over the rest of the see-through things
    scene.add(pivot, sign)
    bodies.set(b.id, { pivot, fall: 0, y, lie: c.lie, at: performance.now(), mark: sign })
  }
  return added
}

export const bodyTargets = () => [...bodies.values()].map(b => b.pivot)

socket.on('moves', (moves, at) => {
  const now = performance.now()
  const sample = now - at
  if (clock === undefined || Math.abs(sample - clock) > 1000) clock = sample
  else if (sample < clock) clock += (sample - clock) * 0.08 // ease down smoothly instead of snapping `then` forward
  else clock += Math.min(2, (sample - clock) * 0.04)
  const seen = new Set<string>()
  for (const [id, x, z, yaw, air = 0, suit = 0, carry = ''] of moves) {
    const a = avatars.get(id)
    if (!a) continue
    seen.add(id)
    Object.assign(a, { x, z, yaw, suit: !!suit })
    dress(a) // suited up to go out, or back in
    a.c.suited(a.suit)
    a.c.carry(carry || undefined)
    const g = a.c.group
    const last = a.snaps.at(-1)
    if (!g.visible || !last || Math.hypot(x - last.x, z - last.z) > 6) {
      // appeared, or teleported (seated): there at once, not gliding over
      a.snaps = []
      g.position.set(x, (a.y = grid(MAPS[a.style]).h(x, z) ?? 0), z), g.rotation.set(0, yaw, 0), (g.visible = true)
    }
    a.snaps.push({ t: at, x, z, yaw, air })
    if (a.snaps.length > 30) a.snaps.shift()
  }
  for (const [id, a] of avatars) if (!seen.has(id)) a.c.group.visible = false
})

// At a console the camera leans in over it: anyone standing right there (at your elbow, or in the panel's way) is
// veiled from your view meanwhile, on another layer, so they still count as seen and can still be aimed at after.
const veiled = new Set<string>()
export function veil(near?: { x: number; z: number }, r = 1.1) {
  for (const [id, a] of avatars) {
    const g = a.c.group
    const hide = !!near && Math.hypot(g.position.x - near.x, g.position.z - near.z) < r
    if (hide === veiled.has(id)) continue
    hide ? veiled.add(id) : veiled.delete(id)
    g.traverse(o => o.layers.set(hide ? 1 : 0))
  }
}

export function updateAvatars(dt: number, t: number) {
  const k = 1 - Math.exp(-12 * dt)
  const then = clock === undefined ? 0 : performance.now() - clock - DELAY // the server time to draw
  const nowMs = performance.now()
  for (const a of avatars.values()) {
    const g = a.c.group
    const lv = g.visible ? speakingLevel(a.data.id) : 0
    if (lv > 0.04) {
      if (nowMs - a.tagAt > 65) a.drawTag(lv, t), (a.tagAt = nowMs), (a.talking = true)
    } else if (a.talking) {
      a.drawTag(0, t)
      a.talking = false
    }
    const s = a.snaps
    while (s.length > 2 && s[1].t <= then) s.shift() // s[0] at or before then, s[1] after it (or the newest two)
    const [A, B = A] = s
    if (!A) continue
    const f = THREE.MathUtils.clamp((then - A.t) / (B.t - A.t || 1), 0, 1) // holds the newest when updates run late
    const tx = A.x + (B.x - A.x) * f
    const tz = A.z + (B.z - A.z) * f
    const glide = 1 - Math.exp(-12 * dt)
    const dx = (tx - g.position.x) * glide
    const dz = (tz - g.position.z) * glide
    g.position.x += dx
    g.position.z += dz
    const floor = grid(MAPS[a.style]).h(g.position.x, g.position.z) ?? g.position.y
    a.y += (floor - a.y) * Math.min(1, dt * 15) // up ramps, down off ledges
    const turn = B.yaw - A.yaw
    const yaw = A.yaw + Math.atan2(Math.sin(turn), Math.cos(turn)) * f // shortest way round
    // The body comes round to it over a fraction of a second: a bot turns a corner in one update (and a flick of the
    // mouse is about as quick), which on screen was a twitch.
    const left = yaw - g.rotation.y
    g.rotation.y += Math.atan2(Math.sin(left), Math.cos(left)) * (1 - Math.exp(-14 * dt))
    a.c.blob.visible = !a.ghost
    if (a.ghost) {
      g.position.y = a.y + 0.3 + Math.sin(t * 2 + a.seed) * 0.1 // ghosts float, silently
      pose(a.c, 0, 0, t)
      continue
    }
    const air = A.air + (B.air - A.air) * f
    g.position.y = a.y + air
    a.c.blob.position.y = -air // stays on the floor under a hop, fading as they rise
    a.c.blob.scale.setScalar(1 / (1 + air))
    const moved = Math.hypot(dx, dz)
    a.speed += (moved / Math.max(dt, 1e-3) - a.speed) * k
    const step = Math.floor(a.phase / Math.PI)
    const out = vacuum(a.style, g.position.x, g.position.z)
    a.phase += moved * STRIDE * (out ? 0.55 : 1) // in a sixth of the gravity: long, slow, bounding strides
    pose(a.c, a.phase, Math.min(a.speed / SPEED, 1) * (air > 0.05 ? 0.3 : 1), t)
    if (g.visible && !out && Math.floor(a.phase / Math.PI) !== step) play(a.style === 'jungle' ? 'leaves' : 'step', g.position, 0.3) // footsteps behind you are the scary part (but five bots about shouldn't be a racket)
  }
  const now = performance.now()
  for (const b of bodies.values()) {
    b.mark.visible = now - b.at >= MARK_MS
    if (b.mark.visible) b.mark.position.y = b.y + 2.2 + Math.sin(t * 3) * 0.1
    if (b.fall >= 1) continue
    b.fall = Math.min(1, b.fall + dt * 2.5)
    const e = b.fall * b.fall // falls faster and faster
    b.pivot.rotation.x = (Math.PI / 2) * e
    b.pivot.position.y = b.y + 0.9 - (0.9 - b.lie) * e // lying on their back (the crew on the backpack)
  }
}
