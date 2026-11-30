import * as THREE from 'three'
import type { World } from './world'

// The moon's ejection: for its five seconds everyone sees the same shot from out on the regolith. The ship on the pad
// lights its engines in a storm of dust and climbs away past Earth, with the one voted out aboard. It's a scene of its
// own (the ship's own meshes, the sky, the ground), so the station's ship stays on its pad and nothing of the game moves.
// Built the first time it's needed; nothing of it runs during play.
const LIGHT = 600 // ms: the engines light
const LIFT = 1500 // ms: and it rises
const ACCEL = 9 // m/s², climbing
const DUST = 600

export type Launch = ReturnType<typeof launch>
export function launch(world: World) {
  const c = world.cine!
  const [SX, SZ] = c.pad
  const scene = new THREE.Scene()
  scene.background = world.backdrop
  const camera = new THREE.PerspectiveCamera(48, 1, 0.5, 3000)
  const ship = new THREE.Group()
  for (const m of c.ship) ship.add(m.clone()) // the same geometry and materials, built at the pad
  const sky = c.sky.clone()
  // the ground, a wide disc of regolith (its UVs in metres, like the map's)
  const R = 900
  const disc = new THREE.CircleGeometry(R, 64).rotateX(-Math.PI / 2)
  const uv = disc.attributes.uv as THREE.BufferAttribute
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2 * R, uv.getY(i) * 2 * R)
  const ground = new THREE.Mesh(disc, c.ground)
  ground.position.set(SX, -0.02, SZ)
  // the exhaust: a white-hot core in an orange plume, three engines' worth, narrow at the bells and spreading
  const plume = (r: number, h: number, color: THREE.Color, opacity: number) =>
    new THREE.Mesh(new THREE.ConeGeometry(r, h, 24, 1, true).translate(0, -h / 2, 0), new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }))
  const flame = new THREE.Group().add(plume(2.6, 16, new THREE.Color(3, 1.3, 0.4), 0.45), plume(1.3, 9, new THREE.Color(6, 4.5, 3), 0.7))
  flame.position.set(SX, 0.1, SZ)
  const glare = new THREE.PointLight(0xffa050, 0, 0, 1.6)
  glare.position.set(SX, 1, SZ)
  // dust thrown out across the pad, low and fast, settling (no air to hold it up)
  const dot = document.createElement('canvas')
  dot.width = dot.height = 64
  const g = dot.getContext('2d')!
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  grad.addColorStop(0, 'rgba(255,255,255,1)')
  grad.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, 64, 64)
  const dustMap = new THREE.CanvasTexture(dot)
  const seeds = Array.from({ length: DUST }, () => [Math.random() * Math.PI * 2, 3 + Math.random() * 4, 10 + Math.random() * 28, 0.5 + Math.random() * 2.5, LIGHT + Math.random() * 2600])
  const dustGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(DUST * 3), 3))
  const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({ map: dustMap, color: 0xb8b0a4, size: 5, transparent: true, opacity: 0.5, depthWrite: false }))
  dust.frustumCulled = false
  const shine = new THREE.DirectionalLight(0xc4d4ff, 2.4) // earthshine
  shine.position.copy(c.earth).multiplyScalar(100).add(new THREE.Vector3(SX, 0, SZ))
  shine.target.position.set(SX, 0, SZ)
  scene.add(ship, sky, ground, flame, glare, dust, shine, shine.target, new THREE.HemisphereLight(0x8a98c0, 0x202024, 0.5))
  // From out on the regolith, Earth behind the ship: the climb goes past it.
  const back = new THREE.Vector3(-c.earth.x, 0, -c.earth.z).normalize()
  const side = new THREE.Vector3(-back.z, 0, back.x)
  const eye = new THREE.Vector3(SX, 1.8, SZ).addScaledVector(back, 52).addScaledVector(side, 12)
  const look = new THREE.Vector3(), toward = new THREE.Vector3()
  const p = dustGeo.attributes.position as THREE.BufferAttribute
  return {
    scene,
    camera,
    // ms into the shot
    update(ms: number, aspect: number) {
      const s = Math.max(0, ms - LIFT) / 1000
      const y = 0.5 * ACCEL * s * s
      ship.position.y = y
      const lit = THREE.MathUtils.smoothstep(ms, LIGHT, LIGHT + 600)
      const flicker = 0.85 + 0.15 * Math.sin(ms * 0.09) * Math.sin(ms * 0.031)
      flame.visible = lit > 0
      flame.position.y = y + 0.1
      flame.scale.set(lit * (1 + 0.6 * Math.max(0, 1 - y / 12)), lit * flicker * (1 + Math.min(1, y / 20)), lit * (1 + 0.6 * Math.max(0, 1 - y / 12))) // spreads against the pad, stretches out once clear
      glare.intensity = lit * flicker * 6000
      glare.position.y = y + 1
      for (let i = 0; i < DUST; i++) {
        const [a, r0, v, up, t0] = seeds[i]
        const age = (ms - t0) / 1000
        if (age < 0 || y > 30) {
          p.setXYZ(i, 0, -999, 0)
          continue
        }
        const r = r0 + (v * (1 - Math.exp(-age * 0.9))) / 0.9
        p.setXYZ(i, SX + Math.cos(a) * r, Math.max(0.3, 0.3 + up * age - 0.81 * age * age), SZ + Math.sin(a) * r)
      }
      p.needsUpdate = true
      // the camera: shaken as the engines light, then tilting up after the ship, toward Earth at the end
      const shake = lit * Math.max(0, 1 - s / 2) * 0.08
      camera.position.copy(eye).add(toward.set(Math.sin(ms * 0.07), Math.sin(ms * 0.11), 0).multiplyScalar(shake))
      look.set(SX, 22 + y, SZ)
      camera.lookAt(look)
      camera.fov = 48 - Math.min(10, s * 3) // a slow push in as it climbs
      camera.aspect = aspect
      camera.updateProjectionMatrix()
      sky.position.copy(camera.position)
    },
    dispose() {
      disc.dispose()
      dustGeo.dispose()
      dustMap.dispose()
      ;(dust.material as THREE.Material).dispose()
      flame.traverse(o => o instanceof THREE.Mesh && (o.geometry.dispose(), o.material.dispose()))
    },
  }
}
