import * as THREE from 'three'
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js'
import { Capsule } from 'three/addons/math/Capsule.js'
import type { Octree } from 'three/addons/math/Octree.js'
import { STEP } from '../../shared/maps'
import { SPEED } from '../../shared/types'

const RADIUS = 0.35
const EYE = 1.6
const GRAVITY = 25 // m/s², a bit more than real: drops feel snappy

const forward = new THREE.Vector3()
const right = new THREE.Vector3()
const move = new THREE.Vector3()

// Walk-only FPP controller, no jumping. The floor isn't in the octree: its height comes from the map (`ground`), so
// we glide up ramps and steps, and fall off ledges. Collisions only ever push us sideways out of walls, ledges and
// consoles. Ghosts skip collision.
export class Player {
  controls: PointerLockControls
  collider: Capsule
  keys = new Set<string>()
  ghost = false
  speed = SPEED // the host can change it
  octree?: Octree // the map's walls and props
  door?: Octree // a locked room's doors
  ground?: (x: number, z: number) => number | undefined // floor height, if there's floor here
  fall = 0 // m/s
  lift: THREE.Vector3[] = [] // riding the lift: the points still to pass; no walking, walls or floor till the last

  constructor(
    private camera: THREE.Camera,
    dom: HTMLElement,
    spawn: { x: number; z: number },
  ) {
    this.controls = new PointerLockControls(camera, dom)
    this.collider = new Capsule(new THREE.Vector3(spawn.x, RADIUS, spawn.z), new THREE.Vector3(spawn.x, EYE, spawn.z), RADIUS)
    addEventListener('keydown', e => this.keys.add(e.code))
    addEventListener('keyup', e => this.keys.delete(e.code))
    addEventListener('blur', () => this.keys.clear())
    camera.position.copy(this.collider.end)
  }

  update(dt: number) {
    if (!this.controls.isLocked) return
    if (this.lift.length) {
      move.subVectors(this.lift[0], this.collider.start)
      const v = (Math.abs(move.y) > 0.01 ? 7 : 2) * dt // m/s: up or down the shaft, or in and out of it
      if (move.length() > v) move.setLength(v)
      else this.lift.shift()
      this.collider.translate(move)
      this.fall = 0
      this.camera.position.copy(this.collider.end)
      return
    }
    const k = this.keys
    const f = +k.has('KeyW') - +k.has('KeyS')
    const s = +k.has('KeyD') - +k.has('KeyA')
    if (f || s) {
      this.camera.getWorldDirection(forward).setY(0).normalize()
      right.crossVectors(forward, this.camera.up)
      move.set(0, 0, 0).addScaledVector(forward, f).addScaledVector(right, s).setLength(this.speed * dt)
      this.collider.translate(move)
    }
    // capsuleIntersect gives only the deepest hit: a few passes, or in a corner one wall lets us creep through the other
    if (!this.ghost)
      for (let i = 0; i < 4; i++)
        for (const tree of [this.octree, this.door]) {
          const hit = tree?.capsuleIntersect(this.collider)
          if (hit) this.collider.translate(hit.normal.setY(0).multiplyScalar(hit.depth))
        }
    const feet = this.collider.start.y - RADIUS
    const floor = this.ground?.(this.collider.end.x, this.collider.end.z)
    if (floor !== undefined) {
      // stick to the floor a step below (walking down a ramp), fall from higher
      const stick = this.ghost || feet - floor <= STEP
      this.fall = stick ? 0 : this.fall + GRAVITY * dt
      this.collider.translate(move.set(0, stick ? floor - feet : Math.max(floor - feet, -this.fall * dt), 0))
    }
    this.camera.position.copy(this.collider.end)
  }

  // Ride the lift through these points ([x, floor height, z]).
  ride(points: number[][]) {
    this.lift = points.map(([x, y, z]) => new THREE.Vector3(x, y + RADIUS, z))
  }

  teleport(x: number, z: number) {
    this.lift = []
    const y = this.ground?.(x, z) ?? this.collider.start.y - RADIUS
    this.collider.translate(move.set(x - this.collider.end.x, y + RADIUS - this.collider.start.y, z - this.collider.end.z))
    this.fall = 0
    this.camera.position.copy(this.collider.end)
  }
}
