import * as THREE from 'three'
import type { MapId } from '../../shared/maps'
import { COLORS, INTRO_MS, type PlayerInfo } from '../../shared/types'
import { STRIDE, pose, rim, type Character, type hands } from './character'
import { hasFigure, person } from './figures'
import { engine, play } from './sound'
import { BASKET } from './world/balloon'
import { CABIN } from './world/heli'
import { canvasTexture, type Balloon, type Wreck } from './world/kit'

// The cutscenes, on a map with a `story`. It's camera work: main.ts hands over the camera while one runs, and nobody can
// walk. Space or Esc skips.
//
// The crash (the jungle). Every round opens in a helicopter over the jungle in the morning haze; it goes down by itself,
// and everyone wakes up at the camp's table. It's the one on the map's pad (world/heli.ts), taken up and put back as the
// wreck you find there. Only the saboteur sees, a second before the engine dies, their own hand pulling the fuel cutoff:
// it plays on its own, nobody presses anything, and the crew's screens stay on the cabin. At the end the crew fly out in
// the helicopter they fixed, or the saboteurs stand by the wreck.
//
// The arrival (the town). Every round opens over the mere on a summer morning, everyone in the basket of a hot-air
// balloon (world/balloon.ts); it brings them down to the green, and they look up from the fountain as it leaves them
// there. It drifts over the mere for the rest of the round. The same on every screen: nothing in it says who's who.

type Arms = ReturnType<typeof hands>
interface Cut {
  start: number // performance.now() at its 0 s
  frame: (s: number) => boolean // s since the start; false when it's over
  aloft: () => boolean // up in the air, where the haze thins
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
export const storyAloft = () => !!cut?.aloft()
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

// Where everyone sits in the cabin, in seat order (the same for everyone): on two benches facing each other, from the
// middle out, the aft one first. In the helicopter's own frame, drawn `k` times its size on the pad.
const seat = (i: number, k: number) => {
  const aft = i % 2 === 0, n = Math.floor(i / 2)
  return { x: (n % 2 ? -1 : 1) * Math.ceil(n / 2) * 0.4 * k, y: CABIN.seat * k, z: (aft ? CABIN.aft : CABIN.fore) * k, yaw: aft ? 0 : Math.PI }
}
const SEATS = 10
const SIT = 0.77 // m from a seated person's feet, as they're drawn, up to the seat
const put = (c: Character, at: { x: number; y: number; z: number; yaw: number }) => {
  sitDown(c)
  c.group.position.set(at.x, at.y - SIT, at.z)
  c.group.rotation.y = at.yaw
  c.blob.visible = false // no ground under them to be dark
}

// What the intro needs aboard, in the helicopter's frame: it goes wherever the helicopter does. Five people on a bench,
// so for this it's a size larger than on the pad.
const K = 1.4
function cabin(players: PlayerInfo[], you: string, style: MapId) {
  const set = new THREE.Group()
  set.rotation.order = 'YXZ'
  const metal = new THREE.MeshStandardMaterial({ color: 0x55605a, roughness: 0.5, metalness: 0.6 })
  const add = (mat: THREE.Material, geo: THREE.BufferGeometry, parent: THREE.Object3D = set) => {
    const m = new THREE.Mesh(geo, mat)
    parent.add(m)
    return m
  }
  // The red warning lamp on the roof, and the fuel cutoff hung from it behind the pilots: a red lever on a striped plate.
  const lamp = add(new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff1010).multiplyScalar(3) }), box(0.16, 0.06, 0.16, 0, 2.68, -1.15))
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
  const [lx, ly, lz] = [0.28, 2.42, -2.16]
  add(new THREE.MeshStandardMaterial({ map: plate, roughness: 0.7 }), box(0.38, 0.38, 0.03, lx, ly, lz))
  for (const dx of [-0.15, 0.15]) add(metal, box(0.03, 0.3, 0.03, lx + dx, ly + 0.2, lz - 0.02))
  const lever = new THREE.Group()
  lever.position.set(lx, ly - 0.15, lz + 0.03)
  set.add(lever)
  const red = new THREE.MeshStandardMaterial({ color: 0xd01818, roughness: 0.4, emissive: 0x400000 })
  add(metal, box(0.03, 0.18, 0.03, 0, 0.09, 0), lever)
  add(red, new THREE.CylinderGeometry(0.026, 0.026, 0.14, 8).rotateZ(Math.PI / 2).translate(0, 0.18, 0), lever)
  // Everyone else in their seats, as the figure they picked, and two pilots up front.
  const sit = (p: PlayerInfo, i: number) => {
    const c = person(style, COLORS[p.color], {}, p.skin)
    put(c, seat(i, K))
    set.add(c.group)
    return c
  }
  const aboard = players.flatMap((p, i) => (p.id === you || i >= SEATS ? [] : [{ p, i }]))
  const crew = aboard.map(({ p, i }) => sit(p, i))
  const pilots = [-0.5, 0.5].map(x => {
    const c = person('moon', 0x3c4232, {}) // in a headset
    put(c, { x: x * K, y: 0.9 * K, z: -2.02 * K, yaw: 0 })
    for (const a of c.arms) a.rotation.x = 0.9 // on the stick
    set.add(c.group)
    return c
  })
  // One whose figure is still on its way sits in as the crew till it's in.
  let late = aboard.flatMap(({ p }, k) => (hasFigure(p.skin ?? 0) ? [] : [k]))
  const arrive = () => {
    if (!late.length) return
    late = late.filter(k => {
      const { p, i } = aboard[k]
      if (!hasFigure(p.skin ?? 0)) return true
      set.remove(crew[k].group)
      for (const m of crew[k].mats) m.dispose()
      crew[k] = sit(p, i)
      return false
    })
  }
  return { set, lamp, lever, crew, pilots, arrive, mine: seat(Math.min(SEATS - 1, Math.max(0, players.findIndex(p => p.id === you))), K) }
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
  wreck: Wreck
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
  const { set, lamp, lever, crew, pilots, arrive, mine } = cabin(o.players, o.you, o.style)
  o.scene.add(set)
  const { heli } = o.wreck
  o.wreck.repair(3)
  o.wreck.open(1, 1)
  heli.scale.setScalar(K)
  // From the south-east over the valley toward the helipad, at 44 m; it goes down past the waterfall.
  const from = V(95, 44, 80)
  const dir = V(21 - 95, 0, 8 - 80).normalize()
  const heading = facing(dir.x, dir.z)
  const cam = o.camera
  const out = mine.x > 0.1 ? -1 : 1, ahead = mine.yaw ? 1 : -1 // the side you look to, the way you face
  const eye = V(mine.x, mine.y + 0.8, mine.z + ahead * 0.34) // leaning out past whoever's next to you
  const across = V(out * 1.5, mine.y + 0.25, mine.z + ahead * 2) // the others, and past them the open door on the far side, with the jungle under it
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
    o.arms.shown(on)
    o.arms.arms[0].visible = !on
  }
  fade(0)
  run({
    start: performance.now() - (INTRO_MS - o.left),
    aloft: () => true,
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
      set.rotation.set(-0.07, heading + 1.2 * u * u, Math.sin(s * 0.9) * 0.03 + 0.35 * Math.min(1, u)) // a little nose down, as they fly
      set.updateMatrixWorld()
      heli.position.copy(set.position)
      heli.rotation.copy(set.rotation)
      o.wreck.spin = 30 - 6 * u
      lamp.visible = u > 0 && s % 0.5 < 0.25
      const pull = o.saboteur ? ease((s - 4.3) / 0.4) : 0
      lever.rotation.x = 0.9 * pull
      const shake = u ? 0.02 + 0.08 * Math.min(1, u) : 0.006
      if (s < A) {
        // Outside, flying alongside: it comes past over the canopy, its doors open, everyone sitting in them.
        cam.position.copy(set.localToWorld(look.set(10.6 - 1.1 * s, 3.6 - 0.6 * s, 4.5 - 3.4 * s)))
        cam.lookAt(set.localToWorld(look.set(0, 2.2, 2.2 - 1.2 * s)))
      } else if (o.saboteur && s >= GLIMPSE && s < BANG) {
        // The saboteur's glimpse: close on the fuel cutoff, your own hand on the lever, pulling it.
        q.setFromEuler(new THREE.Euler(-0.2, heading, 0, 'YXZ'))
        cam.quaternion.copy(q)
        cam.position.copy(set.localToWorld(look.copy(lever.position).setY(lever.position.y + 0.18))).sub(hand.clone().applyQuaternion(q))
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
      arrive()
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
    o.wreck.park()
    scrap(set, [...crew, ...pilots])
  }
}

// The town's arrival (INTRO_MS long, as the crash). `seat` puts the camera in your place by the fountain; `wake` is the
// role splash; `done`, when it's over.
const BOARD = 2.7, DOWN = 7, ROLE = 8.1 // s: aboard; set down, on the green; your role
export function arrival(o: {
  camera: THREE.PerspectiveCamera
  balloon: Balloon
  green: THREE.Vector3 // the fountain's foot
  players: PlayerInfo[]
  you: string
  style: MapId
  left: number
  seat: () => void
  wake: () => void
  done: () => void
}) {
  const { group } = o.balloon
  const cam = o.camera
  // Everyone along the basket's two sides looking out over the rim, the pilot between them under the burner. Your place
  // is the aft end on the port side, the sunny one, whoever you are.
  const set = new THREE.Group()
  const place = (i: number) => ({ side: i % 2 ? 1 : -1, z: [1.25, 0.62, 0, -0.62, -1.25][Math.floor(i / 2)] })
  const stand = (p: PlayerInfo, i: number) => {
    const c = person(o.style, COLORS[p.color], {}, p.skin), { side, z } = place(i)
    c.group.position.set(side * (BASKET.x - 0.4), 0.05, z)
    c.group.rotation.y = facing(side, i % 4 < 2 ? -0.25 : 0.2)
    c.blob.visible = false
    set.add(c.group)
    return c
  }
  const aboard = o.players.filter(p => p.id !== o.you).slice(0, SEATS - 1)
  const crew = aboard.map((p, i) => stand(p, i + 1))
  let late = aboard.flatMap((p, k) => (hasFigure(p.skin ?? 0) ? [] : [k])) // their figure's still on its way
  const pilot = person('town', 0x6a4a2a, {})
  pilot.group.position.set(0.1, 0.05, 0)
  pilot.blob.visible = false
  set.add(pilot.group)
  group.add(set)

  // In from the south over the mere, past the market's roofs to the green, coming down all the way.
  const from = V(66, 37, 112), to = V(58.5, 13.5, 63)
  const fly = (s: number) => {
    const k = s / DOWN
    group.position.lerpVectors(from, to, k)
    group.position.y = THREE.MathUtils.lerp(from.y, to.y, k * k * (1.6 - 0.6 * k)) + Math.sin(s * 1.1) * 0.15
    group.rotation.set(Math.sin(s * 0.9) * 0.012, 0.12 + s * 0.02, Math.sin(s * 0.7 + 1) * 0.014)
  }
  const eye = V(-BASKET.x - 0.3, 1.72, 1.2) // leaning out over the rim
  const at = new THREE.Vector3(), up = V(1.15, 4.7, -1.75), down = V(-4.2, -2.6, -8) // the burner over your head, then along the side: the others, and the village under them
  const glowing = rim.value.clone()
  const burst = (s: number, a: number, b: number) => ease((s - a) / 0.15) * (1 - ease((s - b) / 0.35))
  const seated = new THREE.Quaternion(), skyward = new THREE.Quaternion(), tilt = V(1, 0, 0)
  let fired = 0 // events passed: 1 the burner, 2 aboard, 3 the basket touches, 4 on the green, 5 your role
  const once = (n: number, s: number, from: number, to: number, f: () => void) => {
    if (fired < n && s >= from) {
      fired = n
      if (s < to) f() // a skip jumps past it
    }
  }
  o.balloon.flown = true
  group.scale.setScalar(1)
  fade(1)
  requestAnimationFrame(() => fade(0, 0.7))
  run({
    start: performance.now() - (INTRO_MS - o.left),
    aloft: () => fired < 4,
    frame(s) {
      if (s >= END) return false
      once(1, s, 0.5, BOARD, () => play('burner', undefined, 0.3))
      once(2, s, BOARD, DOWN, () => play('burner', undefined, 0.6))
      once(3, s, DOWN - 0.3, DOWN, () => {
        fade(1, 0.25)
        play('creak', undefined, 0.8)
        play('thud', undefined, 0.8)
      })
      once(4, s, DOWN, Infinity, () => {
        // By the fountain, the balloon going up from behind it.
        land()
        o.seat()
        seated.copy(cam.quaternion)
        skyward.setFromAxisAngle(tilt, 0.85).premultiply(seated)
        cam.getWorldDirection(at).setY(0).normalize()
        o.balloon.leave(at.multiplyScalar(16).add(o.green).setY(o.green.y + 10))
        play('burner', undefined, 0.35)
        requestAnimationFrame(() => fade(0, 0.5))
      })
      once(5, s, ROLE, Infinity, () => {
        document.body.classList.remove('cinema')
        o.wake()
      })
      if (s >= DOWN) {
        cam.quaternion.slerpQuaternions(skyward, seated, ease((s - DOWN - 0.7) / (END - DOWN - 0.8)))
        return true
      }
      fly(s)
      group.updateMatrixWorld()
      const burn = (o.balloon.burn = Math.max(burst(s, 0.5, 1.7), burst(s, BOARD, 4.1)))
      rim.value.setRGB(1, 0.5, 0.16).multiplyScalar(0.5 * burn).add(glowing) // the fire on everyone under it
      if (s < BOARD) {
        // Outside, off its sunny side: all of it against the valley, then closing on the basket.
        const k = ease(s / (BOARD + 0.4))
        cam.position.copy(group.position).add(at.set(-16 + 11.5 * k, 11 - 8 * k, 36 - 28.5 * k))
        cam.lookAt(at.copy(group.position).setY(group.position.y + 9 - 6.9 * k))
      } else {
        const k = ease((s - BOARD - 0.9) / 1.3)
        cam.position.copy(group.localToWorld(at.copy(eye)))
        cam.lookAt(group.localToWorld(at.lerpVectors(up, down, k).add(eye)))
      }
      if (late.length)
        late = late.filter(k => {
          if (!hasFigure(aboard[k].skin ?? 0)) return true
          set.remove(crew[k].group)
          for (const m of crew[k].mats) m.dispose()
          crew[k] = stand(aboard[k], k + 1)
          return false
        })
      for (const [i, c] of crew.entries()) {
        pose(c, 0, 0, s + i * 1.7)
        if (i % 3 === 0 && s < 4.5) (c.arms[1].rotation.x = 2.6), (c.arms[1].rotation.z = 0.25 + Math.sin(s * 8 + i) * 0.3) // waving
      }
      pose(pilot, 0, 0, s)
      pilot.arms[1].rotation.x = 1 + 1.9 * Math.min(1, burn * 1.4) // up to the valve
      pilot.head.rotation.x = 0.5 * burn
      return true
    },
    skip() {
      if (fired < 4) this.start = performance.now() - DOWN * 1000
    },
    end() {
      land()
      if (fired < 4) o.balloon.leave(to)
      o.seat()
      fade(0, fired < 4 ? 0 : 0.3)
      document.body.classList.remove('cinema')
      o.done()
    },
  })
  let landed = false
  function land() {
    if (landed) return
    landed = true
    rim.value.copy(glowing)
    scrap(set, [...crew, pilot])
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
  const home = heli.position.clone(), yaw = heli.rotation.y
  const port = V(-Math.cos(yaw), 0, Math.sin(yaw)), aft = V(Math.sin(yaw), 0, Math.cos(yaw)) // its port side, the open door's, the way the camera sees it from
  const door = home.clone().addScaledVector(port, CABIN.door[0] + 0.15).addScaledVector(aft, CABIN.door[1])
  const cast = o.players.filter(p => (o.crewWon ? !p.saboteur && !p.dead : p.saboteur)).slice(0, SEATS)
  const set = new THREE.Group()
  const inside = new THREE.Group() // who's climbed in, flying with it
  inside.rotation.order = 'YXZ'
  set.add(inside)
  o.scene.add(set)
  const people = cast.map((p, i) => {
    const c = person(o.style, COLORS[p.color], {}, p.skin)
    const a = 0.25 + (2.2 * i) / Math.max(1, cast.length - 1) - (o.crewWon ? 0 : 0.35), r = o.crewWon ? 2 + (i % 2) * 0.7 : 1.5
    c.group.position.copy(door).addScaledVector(port, r * Math.sin(a) * (o.crewWon ? 0.8 : 1)).addScaledVector(aft, -r * Math.cos(a) + (o.crewWon ? 0 : 0.6)).setY(home.y)
    c.group.rotation.y = facing(door.x - c.group.position.x, door.z - c.group.position.z)
    if (!o.crewWon) c.group.rotation.y = facing(port.x, port.z) // facing out, toward the camera
    set.add(c.group)
    return { c, phase: 0, in: false }
  })
  const cam = o.camera
  const at = V(0, 0, 0)
  let rotor: ReturnType<typeof engine>
  let spun = false
  let last = 0
  run({
    start: performance.now(),
    aloft: () => true,
    frame(s) {
      if (s > 9) return false
      const dt = Math.min(s - last, 0.1)
      last = s
      if (!o.crewWon) {
        // Up off the wreck into the haze, looking down at it.
        const k = ease(s / 7.5)
        cam.position.copy(home).addScaledVector(port, 5.2 - 3 * k).addScaledVector(aft, 0.6 - 1.2 * k) // straight up out of the clearing, so no leaves are in the way
        cam.position.y += 1.7 + 19 * k
        cam.lookAt(home.x, home.y + 1.1, home.z)
        for (const [i, { c }] of people.entries()) pose(c, 0, 0, s + i)
        return true
      }
      // Aboard, one after another, to their seats; the rotor spins up; it lifts off, noses down and flies off west over
      // the ridge.
      for (const [i, p] of people.entries()) {
        const g = p.c.group
        if (p.in || s < i * 0.2) continue
        const to = at.copy(door).sub(g.position).setY(0)
        const d = to.length()
        if (d < 0.35) {
          p.in = true
          inside.add(g)
          put(p.c, seat(i, 1))
          continue
        }
        const step = Math.min(d, 2.6 * dt)
        g.position.addScaledVector(to.normalize(), step)
        g.rotation.y = facing(to.x, to.z)
        pose(p.c, (p.phase += step * STRIDE), 1, s)
      }
      if (s > 1.2 && !spun) (spun = true), (rotor = engine('rotor', 0.5, 0.35)), rotor?.pitch(1, 0.8)
      o.wreck.spin = 30 * ease((s - 1.2) / 2.3)
      const u = Math.max(0, s - 3.5)
      heli.position.set(home.x - 2 * Math.max(0, u - 1) ** 2, home.y + 1.2 * u * u, home.z)
      heli.rotation.set(-0.22 * ease((u - 0.4) / 1.5), yaw + (Math.PI / 2 - yaw) * ease((u - 0.5) / 2), 0.05 * Math.sin(u * 2.1) * Math.min(1, u))
      inside.position.copy(heli.position)
      inside.rotation.copy(heli.rotation)
      if (u > 2) rotor?.volume(0.12, 1)
      cam.position.copy(home).addScaledVector(port, 5.9).addScaledVector(aft, 2) // the corner of the pad
      cam.position.y += 2
      cam.lookAt(at.copy(heli.position).setY(heli.position.y + 1.5))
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
