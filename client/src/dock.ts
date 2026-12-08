import * as THREE from 'three'
import type { PointerLockControls } from 'three/addons/controls/PointerLockControls.js'
import type { Input, Rig } from './rigs'

// Docked at a console: the rig's panel rises on it, tilted toward you, and the camera glides in to look at it. The
// mouse still looks round (a little way: the panel stays in view) and the crosshair works the panel's parts; click or
// E presses. A crank grabs the mouse while you turn it. A scope rig keeps you where you stand and zooms right in.
// main.ts freezes you meanwhile (others see you standing at the console) and calls stop() when you step away.
const PANEL_FOV = 58
const SCOPE_FOV = 12
const SCOPE_NEAR = 30 // m: past the treetops round the lens (the jungle's reach 20 m), short of the targets (70 m out)
const REACH = 1.6 // m from the eye: the panel's parts
const LEAN = 0.5 // rad the panel leans back
const ray = new THREE.Raycaster(undefined, undefined, 0, REACH)
const CENTER = new THREE.Vector2()
const plane = new THREE.Plane()
const n = new THREE.Vector3()
const o = new THREE.Vector3()
const hit = new THREE.Vector3()
const euler = new THREE.Euler(0, 0, 0, 'YXZ')
const look = new THREE.Matrix4()
const ease = (k: number) => k * k * (3 - 2 * k)

export class Dock {
  rig?: Rig
  over = false // the crosshair is on a part
  at = new THREE.Vector3() // the panel, in the world (for veiling whoever's standing in its way)
  private holder = new THREE.Group() // at the console, turned to face you
  private tilt = new THREE.Group() // the panel, leaning back
  private from = new THREE.Vector3()
  private fromQ = new THREE.Quaternion()
  private to = new THREE.Vector3()
  private toQ = new THREE.Quaternion()
  private yaw = 0
  private pitch = 0
  private glide = 1
  private down = false
  private was = false
  private dx = 0
  private dy = 0
  private fov = 75
  private near = 0.05

  constructor(
    private scene: THREE.Scene,
    private camera: THREE.PerspectiveCamera,
    private controls: PointerLockControls,
  ) {
    this.holder.add(this.tilt)
    document.addEventListener('mousedown', e => e.button === 0 && this.rig && controls.isLocked && (this.down = true))
    document.addEventListener('mouseup', e => e.button === 0 && (this.down = false))
    document.addEventListener('mousemove', e => this.rig && ((this.dx += e.movementX), (this.dy += e.movementY)))
    addEventListener('keydown', e => e.code === 'KeyE' && !e.repeat && this.rig && !(e.target instanceof HTMLInputElement) && (this.down = true))
    addEventListener('keyup', e => e.code === 'KeyE' && (this.down = false))
    addEventListener('blur', () => (this.down = false))
  }
  get active() {
    return !!this.rig
  }
  get scoping() {
    return !!this.rig?.scope
  }
  get pressing() {
    return !!this.rig && this.down
  }
  // The Use button held on a touchscreen: a press, as E is
  press(on: boolean) {
    this.down = on && !!this.rig
  }
  hint() {
    const h = this.rig?.hint() ?? ''
    return [h, '[WASD] Step away'].filter(Boolean).join(' · ')
  }

  // Step up to the console at x, z (its floor at y). It's a box 1.2 m along x and 0.7 along z: the panel goes on the
  // side you're standing at. `solid` is the console's own meshes: whatever of them stands above the 1 m deck (a
  // screen, a hood) pushes the panel out, so it doesn't come through the panel.
  start(rig: Rig, x: number, y: number, z: number, solid: THREE.Mesh[] = []) {
    this.stop()
    this.rig = rig
    this.down = this.was = false // the E that docked you isn't a press
    this.dx = this.dy = 0
    this.fov = this.camera.fov
    this.near = this.camera.near
    const p = this.camera.position
    this.from.copy(p)
    this.fromQ.copy(this.camera.quaternion)
    if (rig.scope) {
      // A scope looks out through the dish's own camera, up on the roof: the sky, over every wall.
      this.to.set(x, y + 16, z)
      this.glide = 1
      return void this.scene.add(rig.group)
    }
    const side = Math.abs(p.x - x) / 0.6 > Math.abs(p.z - z) / 0.35 ? (p.x > x ? 1 : 3) : p.z > z ? 0 : 2 // +z, +x, -z, -x
    const e = side % 2 ? 0.6 : 0.35 // the box's half-depth that way
    let out = e - 0.12 // the console's top is at 1 m: the panel stands up off it, leaning back
    for (const m of solid) {
      const v = m.geometry.attributes.position
      for (let i = 0; i < v.count; i++) {
        const h = m.position.y - y + v.getY(i)
        if (h < 1.03) continue
        const dx = m.position.x - x + v.getX(i), dz = m.position.z - z + v.getZ(i)
        const d = side === 0 ? dz : side === 1 ? dx : side === 2 ? -dz : -dx // toward you
        out = Math.max(out, d + 0.09 + Math.tan(LEAN) * (Math.min(h, 1.52) - 1.3)) // in front of the panel's back at that height
      }
    }
    this.holder.position.set(x, y, z)
    this.holder.rotation.set(0, (side * Math.PI) / 2, 0)
    this.tilt.position.set(0, 1.3, out)
    this.tilt.rotation.set(-LEAN, 0, 0)
    this.tilt.add(rig.group)
    this.scene.add(this.holder)
    this.holder.updateMatrixWorld(true)
    this.holder.localToWorld(this.to.set(0, 1.64, out + 0.7))
    const at = this.tilt.getWorldPosition(this.at)
    this.toQ.setFromRotationMatrix(look.lookAt(this.to, at, this.camera.up))
    euler.setFromQuaternion(this.toQ)
    this.yaw = euler.y
    this.pitch = euler.x
    this.glide = 0
  }

  stop() {
    const rig = this.rig
    if (!rig) return
    this.rig = undefined
    this.over = false
    rig.group.removeFromParent()
    this.holder.removeFromParent()
    rig.dispose()
    this.controls.enabled = true
    this.controls.pointerSpeed = 1
    this.camera.fov = this.fov
    this.camera.near = this.near
    this.camera.position.copy(this.from) // back where you stood (the next step moves you on from there)
    this.camera.updateProjectionMatrix()
  }

  // Every frame while docked: the camera, then the crosshair on the rig, then the rig's own turn.
  update(dt: number) {
    const rig = this.rig
    if (!rig) return
    const cam = this.camera
    if (rig.scope) {
      this.controls.pointerSpeed = 0.18
      cam.position.copy(this.to)
      cam.fov += (SCOPE_FOV - cam.fov) * Math.min(1, dt * 7)
      cam.near = SCOPE_NEAR // the dish's mast, a tree it's up in, a roof edge: not in the picture
    } else {
      cam.fov += (PANEL_FOV - cam.fov) * Math.min(1, dt * 7)
      if (this.glide < 1) {
        this.glide = Math.min(1, this.glide + dt / 0.3)
        const k = ease(this.glide)
        cam.position.lerpVectors(this.from, this.to, k)
        cam.quaternion.slerpQuaternions(this.fromQ, this.toQ, k)
        this.controls.enabled = false
      } else {
        cam.position.copy(this.to)
        this.controls.enabled = !rig.grab
        // look round a little, never off the panel
        euler.setFromQuaternion(cam.quaternion)
        const dy = Math.atan2(Math.sin(euler.y - this.yaw), Math.cos(euler.y - this.yaw))
        euler.y = this.yaw + THREE.MathUtils.clamp(dy, -0.5, 0.5)
        euler.x = THREE.MathUtils.clamp(euler.x, this.pitch - 0.42, this.pitch + 0.3)
        euler.z = 0
        cam.quaternion.setFromEuler(euler)
      }
    }
    cam.updateMatrixWorld()
    ray.setFromCamera(CENTER, cam)
    const parts = rig.parts
    const h = parts.length && this.glide >= 1 ? ray.intersectObjects(parts, true)[0] : undefined
    let part: THREE.Object3D | undefined = h?.object
    while (part && !parts.includes(part)) part = part.parent ?? undefined
    let face: THREE.Vector2 | undefined
    if (!rig.scope) {
      rig.group.updateMatrixWorld()
      plane.setFromNormalAndCoplanarPoint(n.set(0, 0, 1).transformDirection(rig.group.matrixWorld), rig.group.getWorldPosition(o))
      if (ray.ray.intersectPlane(plane, hit)) {
        const l = rig.group.worldToLocal(hit)
        face = new THREE.Vector2(l.x, l.y)
      }
    }
    const input: Input = { part, uv: h?.uv?.clone(), face, down: this.down, pressed: this.down && !this.was, released: !this.down && this.was, dx: this.dx, dy: this.dy }
    this.was = this.down
    this.dx = this.dy = 0
    // What you point at stands up a touch; a press pushes it in.
    for (const p of parts) {
      const u = p.userData
      if (u.still) continue
      u.z0 ??= p.position.z
      u.poke = Math.max(0, (u.poke ?? 0) - dt * 7)
      if (input.pressed && p === part) u.poke = 1
      p.position.z = u.z0 + (p === part ? 0.005 : 0) - u.poke * 0.012
    }
    this.over = !!part
    rig.tick(dt, input)
  }
}
