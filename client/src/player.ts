import * as THREE from 'three'
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js'
import { Capsule } from 'three/addons/math/Capsule.js'
import type { Octree } from 'three/addons/math/Octree.js'
import { STEP } from '../../shared/maps'
import { SPEED, SPRINT } from '../../shared/types'

const RADIUS = 0.35
const EYE = 1.6
export const GRAVITY = 25 // m/s², a bit more than real: drops feel snappy
export const JUMP = 5 // m/s up: half a metre, a step's height, so a jump lands nowhere you couldn't walk up to
export const HOP = 2.2 // m/s up off the regolith: in lunar gravity, a 1.5 m hop that hangs nearly three seconds

const forward = new THREE.Vector3()
const right = new THREE.Vector3()
const move = new THREE.Vector3()
const BODY = 4 // spheres from ankles to head, 0.42 m apart: overlapping, so a rail or ledge can't slip between them
const ball = new THREE.Sphere(new THREE.Vector3(), RADIUS)
const view = new THREE.Euler(0, 0, 0, 'YXZ')
// rad/s, turning with the arrow keys. A laptop's touchpad goes dead while a key is held (palm rejection: macOS has no
// switch for it), so walking with WASD you can't steer with it.
const TURN = 2.4
const BUFFER = 150 // ms a press of Space waits for the ground
const NONE = new Set<string>() // the keys, with the mouse freed (a map, a task, chat): you don't walk, but you still fall
const LOCK = { type: 'lock' } as const
const UNLOCK = { type: 'unlock' } as const
const CHANGE = { type: 'change' } as const

// The mouse, captured. A touchscreen has none to capture (touch.ts): there the game counts itself captured while it's
// played, a moment after it asks, as the browser would, so everything that waits on the lock works the same. A finger
// turns the view instead of the mouse.
export class Controls extends PointerLockControls {
  private touched = false
  get touch() {
    return this.touched
  }
  set touch(on: boolean) {
    if (on === this.touched) return
    if (!on && this.isLocked) this.unlock() // a mouse turned up: let go, and a click takes it
    this.touched = on
    if (on) this.disconnect() // the mouse events a tap makes would turn the view
    else this.connect(this.domElement!)
  }
  lock(unadjustedMovement?: boolean) {
    if (!this.touched) return super.lock(unadjustedMovement)
    queueMicrotask(() => this.locked(true))
  }
  unlock() {
    if (!this.touched) return super.unlock()
    queueMicrotask(() => this.locked(false))
  }
  private locked(on: boolean) {
    if (on === this.isLocked) return
    this.dispatchEvent(on ? LOCK : UNLOCK) // in that order, as three does
    this.isLocked = on
  }
  // Turn by (dx, dy) rad, as the mouse would: not past straight up or down.
  turn(dx: number, dy: number) {
    if (!this.enabled || !this.isLocked) return
    view.setFromQuaternion(this.object.quaternion)
    view.y -= dx * this.pointerSpeed
    view.x = THREE.MathUtils.clamp(view.x - dy * this.pointerSpeed, Math.PI / 2 - this.maxPolarAngle, Math.PI / 2 - this.minPolarAngle)
    this.object.quaternion.setFromEuler(view)
    this.dispatchEvent(CHANGE)
  }
}

// Walking FPP controller; Space jumps (outside on the Moon, a long hop). The floor isn't in the octree: its height comes
// from the map (`ground`), so we glide up ramps and steps, and fall off ledges (hopping, you can land up on one). Walls
// are fenced well over a hop's height. Collisions only ever push us sideways out of walls, ledges and consoles. Ghosts
// skip collision.
export class Player {
  controls: Controls
  collider: Capsule
  keys = new Set<string>()
  stick = new THREE.Vector2() // the touch stick (touch.ts): x right, y ahead, up to 1 (a little push walks slowly)
  sprint = false // and pushed all the way: run
  ghost = false
  speed = SPEED // the host can change it
  octree?: Octree // the map's walls and props
  door?: Octree // a locked room's doors
  seal?: Octree // airlocks' outer doors, shut to you without a space suit
  breach?: Octree // a breached module's doors, shut to you without a space suit
  ground?: (x: number, z: number) => number | undefined // floor height, if there's floor here
  gravity = GRAVITY // m/s², where you are
  jump = JUMP // m/s up when Space is pressed (outside on the Moon, a hop)
  vy = 0 // m/s, up
  air = 0 // m your feet are off the floor
  // ms when Space was pressed, till it's jumped on. A press jumps once: held down, you don't bounce at every landing;
  // pressed just before you land, you jump as you touch down.
  pressed = -Infinity
  landed = 0 // m/s you came down at, the frame you land (else 0)
  lift: THREE.Vector3[] = [] // riding the lift: the points still to pass; no walking, walls or floor till the last
  // m the eye is behind the body, easing out. The body takes a step (a kerb where two areas meet, a ghost gliding up a
  // ledge) in one frame; a view that jumped with it would jolt, so the eye follows smoothly.
  dip = 0

  // Where the eye is: the top of the capsule, less the step still being eased out.
  get eye() {
    return this.collider.end.y + this.dip
  }

  constructor(
    private camera: THREE.Camera,
    dom: HTMLElement,
    spawn: { x: number; z: number },
  ) {
    this.controls = new Controls(camera, dom)
    this.collider = new Capsule(new THREE.Vector3(spawn.x, RADIUS, spawn.z), new THREE.Vector3(spawn.x, EYE, spawn.z), RADIUS)
    addEventListener('keydown', e => (this.keys.add(e.code), e.code === 'Space' && !e.repeat && (this.pressed = performance.now())))
    addEventListener('keyup', e => this.keys.delete(e.code))
    addEventListener('blur', () => this.keys.clear())
    camera.position.copy(this.collider.end)
  }

  update(dt: number) {
    const live = this.controls.isLocked
    const k = live ? this.keys : NONE
    const yaw = +k.has('ArrowLeft') - +k.has('ArrowRight')
    const pitch = +k.has('ArrowUp') - +k.has('ArrowDown')
    if (yaw || pitch) {
      view.setFromQuaternion(this.camera.quaternion)
      view.y += yaw * TURN * dt
      view.x = THREE.MathUtils.clamp(view.x + pitch * TURN * 0.6 * dt, -1.5, 1.5) // not past straight up or down
      this.camera.quaternion.setFromEuler(view)
    }
    this.dip *= Math.exp(-14 * dt) // ~0.2 s to ease out a step
    if (this.lift.length) {
      move.subVectors(this.lift[0], this.collider.start)
      const v = (Math.abs(move.y) > 0.01 ? 7 : 2) * dt // m/s: up or down the shaft, or in and out of it
      if (move.length() > v) move.setLength(v)
      else this.lift.shift()
      this.collider.translate(move)
      this.vy = this.air = 0
      this.camera.position.copy(this.collider.end).y = this.eye
      return
    }
    this.landed = 0
    const x0 = this.collider.end.x, z0 = this.collider.end.z
    const f = +k.has('KeyW') - +k.has('KeyS') + (live ? this.stick.y : 0)
    const s = +k.has('KeyD') - +k.has('KeyA') + (live ? this.stick.x : 0)
    if (f || s) {
      this.camera.getWorldDirection(forward).setY(0).normalize()
      right.crossVectors(forward, this.camera.up)
      const run = k.has('ShiftLeft') || k.has('ShiftRight') || (live && this.sprint) ? SPRINT : 1
      move.set(0, 0, 0).addScaledVector(forward, f).addScaledVector(right, s)
      move.setLength(this.speed * run * dt * Math.min(1, move.length())) // keys: full speed, diagonals too; the stick: as far as it's pushed
      this.collider.translate(move)
    }
    // The body is a stack of spheres up the capsule, each pushed out of whatever it overlaps. (The octree's capsule test
    // misjudges a tilted face that cuts across the capsule's axis, like the helicopter's rounded belly: it reports nearly
    // the whole radius as the overlap, shoving us back a quarter metre, and walking on we'd shake against it at 10 Hz.
    // A sphere's overlap is measured to the nearest point, so it's right.) We only push sideways, the floor being the
    // heightfield's; against a tilted face that takes further than the overlap itself (up to 3x, for a near-flat one).
    if (!this.ghost)
      for (let pass = 0, hit = true; pass < 4 && hit; pass++) {
        hit = false
        for (let k = 0; k < BODY; k++)
          for (const tree of [this.octree, this.door, this.seal, this.breach]) {
            ball.center.lerpVectors(this.collider.start, this.collider.end, k / (BODY - 1))
            const h = tree?.sphereIntersect(ball)
            if (!h) continue
            const side = Math.hypot(h.normal.x, h.normal.z)
            if (side < 1e-3) continue
            hit = true
            this.collider.translate(h.normal.setY(0).multiplyScalar(h.depth / (side * Math.max(side, 0.33))))
          }
      }
    const feet = this.collider.start.y - RADIUS
    const floor = this.ground?.(this.collider.end.x, this.collider.end.z)
    if (floor !== undefined) {
      if (!this.ghost && this.vy === 0 && feet - floor <= STEP && k === this.keys && performance.now() - this.pressed < BUFFER) (this.vy = this.jump), (this.pressed = -Infinity) // only from the ground
      // On the ground (vy 0), stick to the floor a step below: walking down a ramp. Off it, rise and fall till the feet
      // touch down (a jump coming down near the floor mustn't snap the last half metre), or meet a floor rising under them.
      const stick = this.ghost || (this.vy <= 0 && (feet <= floor || (this.vy === 0 && feet - floor <= STEP)))
      this.vy = stick ? 0 : this.vy - this.gravity * dt
      const dy = stick ? floor - feet : Math.max(floor - feet, this.vy * dt)
      if (!stick && feet + dy <= floor + 1e-6) (this.landed = -Math.min(this.vy, 0)), (this.vy = 0) // touchdown: the view stays level, no dip
      // The steepest ramps climb about half as far as you walk: more than that in one frame is a step, so the eye eases it
      if (stick && Math.abs(dy) > Math.hypot(this.collider.end.x - x0, this.collider.end.z - z0) + 0.02) this.dip -= dy
      this.collider.translate(move.set(0, dy, 0))
      this.air = Math.max(0, feet + dy - floor)
    }
    this.camera.position.copy(this.collider.end).y = this.eye
  }

  // Frozen (in a vent, at a console, in a cutscene): down on the floor at once, or the others see you hang mid-jump.
  // The camera is someone else's meanwhile, so it's left where it is.
  land() {
    if (!this.vy && !this.air) return
    const floor = this.ground?.(this.collider.end.x, this.collider.end.z)
    if (floor !== undefined) this.collider.translate(move.set(0, floor + RADIUS - this.collider.start.y, 0))
    this.vy = this.air = 0
  }

  // Ride the lift through these points ([x, floor height, z]).
  ride(points: number[][]) {
    this.lift = points.map(([x, y, z]) => new THREE.Vector3(x, y + RADIUS, z))
  }

  teleport(x: number, z: number) {
    this.lift = []
    const y = this.ground?.(x, z) ?? this.collider.start.y - RADIUS
    this.collider.translate(move.set(x - this.collider.end.x, y + RADIUS - this.collider.start.y, z - this.collider.end.z))
    this.vy = this.air = 0
    this.dip = 0
    this.camera.position.copy(this.collider.end)
  }
}
