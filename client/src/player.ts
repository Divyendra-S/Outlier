import * as THREE from 'three'
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js'
import { Capsule } from 'three/addons/math/Capsule.js'
import type { Octree } from 'three/addons/math/Octree.js'
import { SPEED } from '../../shared/types'

const RADIUS = 0.35
const EYE = 1.6

const forward = new THREE.Vector3()
const right = new THREE.Vector3()
const move = new THREE.Vector3()

// Walk-only FPP controller: no gravity or jumping, the floor is flat and not in the octree,
// so collisions only ever push us sideways out of walls and consoles. Ghosts skip collision.
export class Player {
  controls: PointerLockControls
  collider: Capsule
  keys = new Set<string>()
  ghost = false
  speed = SPEED // the host can change it
  octree?: Octree // the map's walls and props
  door?: Octree // a locked room's doors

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
    const k = this.keys
    const f = +k.has('KeyW') - +k.has('KeyS')
    const s = +k.has('KeyD') - +k.has('KeyA')
    if (f || s) {
      this.camera.getWorldDirection(forward).setY(0).normalize()
      right.crossVectors(forward, this.camera.up)
      move.set(0, 0, 0).addScaledVector(forward, f).addScaledVector(right, s).setLength(this.speed * dt)
      this.collider.translate(move)
    }
    if (!this.ghost)
      for (const tree of [this.octree, this.door]) {
        const hit = tree?.capsuleIntersect(this.collider)
        if (hit) this.collider.translate(hit.normal.setY(0).multiplyScalar(hit.depth))
      }
    this.camera.position.copy(this.collider.end)
  }

  teleport(x: number, z: number) {
    this.collider.translate(move.set(x - this.collider.end.x, 0, z - this.collider.end.z))
    this.camera.position.copy(this.collider.end)
  }
}
