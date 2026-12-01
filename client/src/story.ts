import * as THREE from 'three'
import type { MapId } from '../../shared/maps'
import { COLORS, INTRO_MS, type PlayerInfo } from '../../shared/types'
import { STRIDE, pose, type Character, type hands } from './character'
import { person } from './figures'
import { engine, play } from './sound'
import { canvasTexture, type Wreck } from './world/kit'

// The crash story, on a map with `story` (the jungle). Every round opens in a helicopter over the jungle in the morning haze; it
// goes down by itself, and everyone wakes up at the camp's table. Only the saboteur sees, a second before the engine
// dies, their own hand pulling the fuel cutoff: it plays on its own, nobody presses anything, and the crew's screens
// stay on the cabin. At the end the crew fly out in the helicopter they fixed, or the saboteurs stand by the wreck.
// It's camera work: main.ts hands over the camera while a cutscene runs, and nobody can walk. Space or Esc skips.

type Arms = ReturnType<typeof hands>
interface Cut {
  start: number // performance.now() at its 0 s
  frame: (s: number) => boolean // s since the start; false when it's over
  skip: () => void
  end: () => void // tidy up, whenever and however it stops
}
let cut: Cut | undefined
const $ = (id: string) => document.getElementById(id)!
const fade = (to: number, secs = 0) => {
  const f = $('fade')
  f.style.transition = secs ? `opacity ${secs}s` : 'none'
  f.style.opacity = String(to)
}

export const storyOn = () => !!cut
export const skipStory = () => cut?.skip()
// Every frame: drives the camera while a cutscene runs. Returns whether one is running.
export function storyFrame(now: number) {
  if (cut?.frame((now - cut.start) / 1000)) return true
  stopStory()
  return false
}
export function stopStory() {
  const c = cut
  cut = undefined
  c?.end()
}
function run(c: Cut) {
  stopStory()
  cut = c
  document.body.classList.add('cinema')
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z)
const ease = (k: number) => THREE.MathUtils.smoothstep(k, 0, 1)
const sitDown = (c: Character) => {
  if (c.sit) return c.sit()
  for (const l of c.legs) l.rotation.x = 1.25 // legs out over the floor
  for (const a of c.arms) a.rotation.x = 0.55 // hands on the knees
}
const facing = (dx: number, dz: number) => Math.atan2(-dx, -dz) // a character's yaw to face this way (they face -z)

// The cabin set, flying high over the map. Floor at y 0, nose to -z, 5.6 m long and 2.6 wide. Open doors both sides
// at the front, so from your seat you see down into the jungle; five seats down each side behind them, facing across.
const SEATS = Array.from({ length: 10 }, (_, i) => ({ x: i % 2 ? 1 : -1, z: -0.6 + Math.floor(i / 2) * 0.78 }))
function cabin(players: PlayerInfo[], you: string, style: MapId) {
  const set = new THREE.Group()
  const paint = new THREE.MeshStandardMaterial({ color: 0x4a5a3a, roughness: 0.6, metalness: 0.3, side: THREE.DoubleSide })
  const metal = new THREE.MeshStandardMaterial({ color: 0x3a403c, roughness: 0.5, metalness: 0.6 })
  const seat = new THREE.MeshStandardMaterial({ color: 0x5a4a32, roughness: 0.9 })
  const glass = new THREE.MeshStandardMaterial({ color: 0x8aa8b8, roughness: 0.1, metalness: 0.3, transparent: true, opacity: 0.55 })
  const add = (mat: THREE.Material, geo: THREE.BufferGeometry, parent: THREE.Object3D = set) => {
    const m = new THREE.Mesh(geo, mat)
    parent.add(m)
    return m
  }
  add(metal, box(2.6, 0.08, 5.2, 0, -0.04, 0.2)) // floor
  add(paint, box(2.5, 0.08, 4.6, 0, 1.99, 0.2)) // roof
  add(paint, box(2.6, 2, 0.08, 0, 1, -2.5)) // the cockpit bulkhead
  add(paint, box(2.5, 2, 0.08, 0, 1, 2.5)) // back wall
  for (const sx of [-1, 1]) {
    add(paint, box(0.08, 1, 3.2, sx * 1.3, 0.5, 0.9)) // side wall, open above
    for (const z of [-2.5, -1, 0.9, 2.5]) add(metal, box(0.08, 2, 0.08, sx * 1.3, 1, z)) // posts, the door frames
    add(seat, box(0.5, 0.45, 3.4, sx * 1, 0.225, 0.95)) // bench
    add(paint, box(0.08, 0.5, 0.08, sx * 0.9, -0.35, -0.9)) // front skid strut
    add(paint, box(0.08, 0.5, 0.08, sx * 0.9, -0.35, 1.2)) // rear skid strut
    add(metal, box(0.1, 0.1, 4.6, sx * 0.9, -0.6, 0.1)) // skids
  }
  // Exterior: rounded fuselage nose, canopy, fairing, tapered tail boom, fin, and running lights matching the Helipad chopper.
  add(paint, new THREE.SphereGeometry(1, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(-Math.PI / 2).scale(1.38, 1.12, 1.9).translate(0, 0.98, -2.45)) // nose
  add(glass, new THREE.SphereGeometry(0.95, 14, 8, 0, Math.PI * 2, Math.PI * 0.12, Math.PI * 0.34).rotateX(-Math.PI / 2).scale(1.32, 1.08, 1.85).translate(0, 1.05, -2.45)) // canopy
  add(paint, new THREE.SphereGeometry(1, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).scale(1.38, 1.12, 1.7).translate(0, 0.98, 2.45)) // rear cone
  add(paint, new THREE.CylinderGeometry(0.28, 1.15, 1.4, 12).scale(1.1, 1, 2.2).translate(0, 1.85, 0.1)) // engine fairing
  add(paint, new THREE.CylinderGeometry(0.2, 0.48, 5.4, 10).rotateX(Math.PI / 2).translate(0, 1.35, 5.4)) // tail boom
  add(paint, box(0.1, 1.7, 0.95, 0, 2.1, 7.8)) // tail fin
  add(new THREE.MeshBasicMaterial({ color: 0xff2020 }), new THREE.SphereGeometry(0.1, 8, 6).translate(-1.42, 0.95, 0.2))
  add(new THREE.MeshBasicMaterial({ color: 0x20ff40 }), new THREE.SphereGeometry(0.1, 8, 6).translate(1.42, 0.95, 0.2))
  add(new THREE.MeshBasicMaterial({ color: 0xffffff }), new THREE.SphereGeometry(0.1, 8, 6).translate(0, 2.95, 7.9))
  add(metal, new THREE.CylinderGeometry(0.12, 0.12, 0.45, 10).translate(0, 2.35, 0))
  const rotor = new THREE.Group()
  rotor.position.y = 2.58
  set.add(rotor)
  for (let i = 0; i < 4; i++) add(metal, new THREE.BoxGeometry(5.2, 0.05, 0.28).translate(2.6, 0, 0).rotateY(0.4 + (i * Math.PI) / 2), rotor)
  // The red warning lamp on the roof, and the fuel cutoff on the bulkhead: a red lever on a striped plate.
  const lamp = add(new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff1010).multiplyScalar(3) }), box(0.18, 0.06, 0.18, 0, 1.93, -0.5))
  lamp.visible = false
  const plate = canvasTexture(128, 128, g => {
    g.fillStyle = '#d8b020'
    g.fillRect(0, 0, 128, 128)
    g.fillStyle = '#111'
    for (let i = -128; i < 128; i += 32) g.beginPath(), g.moveTo(i, 128), g.lineTo(i + 16, 128), g.lineTo(i + 144, 0), g.lineTo(i + 128, 0), g.fill()
    g.fillRect(12, 12, 104, 104)
    g.fillStyle = '#ff4040'
    g.font = 'bold 15px monospace'
    g.textAlign = 'center'
    g.fillText('FUEL CUTOFF', 64, 32) // over the lever
  })
  add(new THREE.MeshStandardMaterial({ map: plate, roughness: 0.7 }), box(0.5, 0.5, 0.03, 0.62, 1.15, -2.44))
  const lever = new THREE.Group()
  lever.position.set(0.62, 0.96, -2.4)
  set.add(lever)
  const red = new THREE.MeshStandardMaterial({ color: 0xd01818, roughness: 0.4, emissive: 0x400000 })
  add(metal, box(0.035, 0.22, 0.035, 0, 0.11, 0), lever)
  add(red, new THREE.CylinderGeometry(0.03, 0.03, 0.16, 8).rotateZ(Math.PI / 2).translate(0, 0.22, 0), lever)
  // Everyone else in their seats, in seat order (the same for everyone).
  const crew = players.flatMap((p, i) => {
    if (p.id === you || i >= SEATS.length) return []
    const c = person(style, COLORS[p.color], {}, p.skin)
    sitDown(c)
    c.group.position.set(SEATS[i].x, -0.32, SEATS[i].z)
    c.group.rotation.y = facing(-SEATS[i].x, 0)
    set.add(c.group)
    return [c]
  })
  const mine = SEATS[Math.max(0, players.findIndex(p => p.id === you))] ?? SEATS[0]
  return { set, rotor, lamp, lever, crew, mine }
}

// Free a set's GPU side. Characters share their geometry with every other character: that stays.
function scrap(set: THREE.Object3D, crew: Character[]) {
  set.removeFromParent()
  const shared = new Set<THREE.Object3D>()
  for (const c of crew) c.group.traverse(o => shared.add(o))
  set.traverse(o => {
    if (!(o instanceof THREE.Mesh) || shared.has(o)) return
    o.geometry.dispose()
    for (const v of Object.values(o.material)) if (v instanceof THREE.Texture) v.dispose()
    o.material.dispose()
  })
  for (const c of crew) for (const m of c.mats) m.dispose()
}

// The intro (INTRO_MS long). `left`: ms until it ends on the server, so a late start catches up. `seat` puts the camera
// back in your seat at the table; `wake` is the moment you come to there (the role splash); `done`, when it's over.
const A = 2.2, GLIMPSE = 4, BANG = 5, HIT = 7.5, WAKE = 8.2, END = INTRO_MS / 1000
export function intro(o: {
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  arms: Arms
  players: PlayerInfo[]
  you: string
  saboteur: boolean
  style: MapId
  left: number
  seat: () => void
  wake: () => void
  done: () => void
}) {
  const { set, rotor, lamp, lever, crew, mine } = cabin(o.players, o.you, o.style)
  o.scene.add(set)
  // From the south-east over the valley toward the helipad, at 44 m; it goes down past the waterfall.
  const from = V(95, 44, 80)
  const dir = V(21 - 95, 0, 8 - 80).normalize()
  const heading = facing(dir.x, dir.z)
  const cam = o.camera
  const eye = V(mine.x * 0.95, 1.25, mine.z)
  const across = V(-mine.x * 1.4, 0.2, -2.2) // the open door on the far side, and the jungle under it
  const look = new THREE.Vector3()
  const hand = V(0.12, -0.15, -0.65) // where your right fist is in front of the camera, reaching out: the lever's handle goes there
  const q = new THREE.Quaternion()
  let rotorSound = engine('rotor', 0.45)
  let warn: AudioBufferSourceNode | undefined
  let fired = 0 // events passed: 1 click, 2 bang, 3 hit, 4 wake
  let tidy = false
  const once = (n: number, s: number, from: number, to: number, f: () => void) => {
    if (fired < n && s >= from) {
      fired = n
      if (s < to) f() // a skip jumps past it
    }
  }
  const glimpse = (on: boolean) => {
    o.arms.group.visible = on
    o.arms.arms[0].visible = !on
  }
  fade(0)
  run({
    start: performance.now() - (INTRO_MS - o.left),
    frame(s) {
      if (s >= END) return false
      once(1, s, 4.6, BANG, () => o.saboteur && play('cutoff', undefined, 0.8))
      once(2, s, BANG, HIT, () => {
        play('bang')
        warn = play('warn', undefined, 0.5, true)
        rotorSound?.pitch(0.55, 1)
        document.body.classList.add('alarm')
      })
      once(3, s, HIT, WAKE, () => {
        fade(1)
        play('impact')
      })
      once(4, s, WAKE, Infinity, () => {
        cleanup()
        fade(1)
        o.seat()
        play('ring', undefined, 0.8)
        requestAnimationFrame(() => fade(0, 1.4))
        document.body.classList.remove('cinema')
        o.wake()
      })
      if (s >= HIT) return true // black, then the table: the camera's back with the player
      // The flight, then the fall: losing speed, dropping, spinning faster and faster, rolled over.
      const u = Math.max(0, s - BANG)
      set.position.copy(from).addScaledVector(dir, 18 * Math.min(s, BANG) + 18 * u - 3 * u * u)
      set.position.y = 44 + Math.sin(s * 1.3) * 0.3 - 3.85 * u * u
      set.rotation.set(0, heading + 1.2 * u * u, Math.sin(s * 0.9) * 0.03 + 0.35 * Math.min(1, u), 'YXZ')
      rotor.rotation.y = s * (u ? 30 - 6 * u : 30)
      set.updateMatrixWorld()
      lamp.visible = u > 0 && s % 0.5 < 0.25
      const pull = o.saboteur ? ease((s - 4.3) / 0.4) : 0
      lever.rotation.x = 0.9 * pull
      const shake = u ? 0.02 + 0.08 * Math.min(1, u) : 0.006
      if (s < A) {
        // Outside, flying alongside: the helicopter over the canopy, everyone in it.
        cam.position.copy(set.localToWorld(look.set(6, 4, 3 - s)))
        cam.lookAt(set.localToWorld(look.set(0, 0.2, -0.5)))
      } else if (o.saboteur && s >= GLIMPSE && s < BANG) {
        // The saboteur's glimpse: close on the fuel cutoff, your own hand on the lever, pulling it.
        q.setFromEuler(new THREE.Euler(-0.2, heading, 0, 'YXZ'))
        cam.quaternion.copy(q)
        cam.position.copy(set.localToWorld(look.set(0.62, 1.18, -2.4))).sub(hand.clone().applyQuaternion(q))
        o.arms.group.position.copy(cam.position)
        o.arms.group.quaternion.copy(cam.quaternion)
        o.arms.arms[1].position.set(0.12, -0.32, -0.05)
        o.arms.arms[1].rotation.x = 1.85 - 0.2 * pull
      } else {
        // Your seat, looking across and out of the door: the others, and the jungle going by below.
        cam.position.copy(set.localToWorld(look.copy(eye)))
        cam.lookAt(set.localToWorld(look.copy(across)))
      }
      glimpse(o.saboteur && s >= GLIMPSE && s < BANG)
      cam.position.x += (Math.random() - 0.5) * shake
      cam.position.y += (Math.random() - 0.5) * shake
      for (const [i, c] of crew.entries()) c.arms[i % 2].rotation.x = 0.55 + (u ? Math.sin(s * 9 + i) * 0.6 : 0) // grabbing for something
      return true
    },
    skip() {
      if (fired < 4) this.start = performance.now() - WAKE * 1000
    },
    end() {
      cleanup()
      if (fired < 4) o.seat() // stopped early: the camera's back with the player anyway
      fade(0, fired < 4 ? 0 : 1.4)
      document.body.classList.remove('cinema')
      o.done()
    },
  })
  function cleanup() {
    if (tidy) return
    tidy = true
    rotorSound?.stop()
    rotorSound = undefined
    warn?.stop()
    document.body.classList.remove('alarm')
    glimpse(false)
    o.arms.arms[1].rotation.x = 1.85
    scrap(set, crew)
  }
}

// The ending, as the round ends, before the replay. Crew: the living crew climb into the helicopter they fixed and
// it lifts off over the ridge. Saboteurs: the camera rises off the smoking wreck into the haze, the saboteurs beside it.
export function outro(o: {
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  wreck: Wreck
  players: PlayerInfo[]
  crewWon: boolean
  style: MapId
  done: () => void
}) {
  const { heli } = o.wreck
  o.wreck.park()
  o.wreck.repair(o.crewWon ? 3 : 0)
  const home = heli.position.clone()
  const door = home.clone().add(V(0, 0, 1.1)) // the south side, the one facing the camera
  const cast = o.players.filter(p => (o.crewWon ? !p.saboteur && !p.dead : p.saboteur)).slice(0, 10)
  const set = new THREE.Group()
  o.scene.add(set)
  const people = cast.map((p, i) => {
    const c = person(o.style, COLORS[p.color], {}, p.skin)
    const a = 0.2 + (1.3 * i) / Math.max(1, cast.length - 1), r = o.crewWon ? 1.8 + (i % 2) * 0.7 : 2.6
    c.group.position.set(door.x + 0.6 + r * Math.cos(a), home.y, door.z + r * Math.sin(a) * 0.75)
    c.group.rotation.y = facing(door.x - c.group.position.x, door.z - c.group.position.z)
    if (!o.crewWon) c.group.rotation.y += Math.PI // facing out, toward the camera
    set.add(c.group)
    return { c, phase: 0 }
  })
  const cam = o.camera
  const at = V(0, 0, 0)
  let rotor: ReturnType<typeof engine>
  let spun = false
  let last = 0
  run({
    start: performance.now(),
    frame(s) {
      if (s > 9) return false
      const dt = Math.min(s - last, 0.1)
      last = s
      if (!o.crewWon) {
        // Up off the wreck into the haze, looking down at it.
        const k = ease(s / 7.5)
        cam.position.set(home.x + 5 + 6 * k, home.y + 1.7 + 26 * k, home.z + 4 + 8 * k)
        cam.lookAt(home.x, home.y + 0.8, home.z)
        for (const [i, { c }] of people.entries()) pose(c, 0, 0, s + i)
        return true
      }
      // Aboard, one after another; the rotor spins up; it lifts off, noses down and flies off west over the ridge.
      for (const [i, p] of people.entries()) {
        const g = p.c.group
        const to = at.copy(door).sub(g.position).setY(0)
        const d = to.length()
        if (!g.visible || s < i * 0.2) continue
        if (d < 0.5) g.visible = false
        const step = Math.min(d, 2.6 * dt)
        g.position.addScaledVector(to.normalize(), step)
        g.rotation.y = facing(to.x, to.z)
        pose(p.c, (p.phase += step * STRIDE), 1, s)
      }
      if (s > 1.2 && !spun) (spun = true), (rotor = engine('rotor', 0.5, 0.35)), rotor?.pitch(1, 0.8)
      o.wreck.spin = 30 * ease((s - 1.2) / 2.3)
      const u = Math.max(0, s - 3.5)
      heli.position.set(home.x - 2 * Math.max(0, u - 1) ** 2, home.y + 1.2 * u * u, home.z)
      heli.rotation.x = -0.25 * ease(u / 1.5)
      if (u > 2) rotor?.volume(0.12, 1)
      cam.position.set(home.x + 8, home.y + 3, home.z + 4.5)
      cam.lookAt(at.copy(heli.position).setY(heli.position.y + 1.4))
      return true
    },
    skip() {
      this.start = -Infinity // done next frame
    },
    end() {
      rotor?.stop()
      o.wreck.park()
      scrap(set, people.map(p => p.c))
      document.body.classList.remove('cinema')
      o.done()
    },
  })
}
