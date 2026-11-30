import * as THREE from 'three'

// Visual tasks, seen by everyone: proof a crewmate did one (the server never sends a saboteur's). A scan: a hologram
// sweeps up and down round them. A beacon: a column of light leaps from the console into the sky, seen from across
// the map, over the fog. And the riddle's cache: a crystal turning slowly in the air, for its finder's eyes only.

// A soft vertical fade, bright at the foot: the beam and the scan's column.
let fade: THREE.Texture | undefined
function fadeTexture() {
  if (fade) return fade
  const c = Object.assign(document.createElement('canvas'), { width: 4, height: 128 })
  const g = c.getContext('2d')!
  const grad = g.createLinearGradient(0, 0, 0, 128)
  grad.addColorStop(0, 'rgba(255,255,255,0)')
  grad.addColorStop(0.7, 'rgba(255,255,255,0.35)')
  grad.addColorStop(1, 'rgba(255,255,255,1)')
  g.fillStyle = grad
  g.fillRect(0, 0, 4, 128)
  return (fade = new THREE.CanvasTexture(c))
}
const glowMat = (color: number, o: THREE.MeshBasicMaterialParameters = {}) =>
  new THREE.MeshBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, ...o })

export type Effect = { update(dt: number): boolean } // false once it's over (and gone)

export function scanFx(scene: THREE.Scene, at: { x: number; y: number; z: number }, color: number): Effect {
  const g = new THREE.Group()
  g.position.set(at.x, at.y, at.z)
  const column = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 2.1, 32, 1, true).translate(0, 1.05, 0), glowMat(color, { map: fadeTexture(), opacity: 0 }))
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.018, 8, 48).rotateX(Math.PI / 2), glowMat(color, { opacity: 0 }))
  const disc = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.62, 48).rotateX(-Math.PI / 2).translate(0, 0.02, 0), glowMat(color, { opacity: 0 }))
  g.add(column, ring, disc)
  scene.add(g)
  const LIFE = 3
  let t = 0
  return {
    update(dt) {
      t += dt
      const k = Math.min(1, t * 3, (LIFE - t) * 2)
      ;(column.material as THREE.MeshBasicMaterial).opacity = 0.35 * k
      ;(disc.material as THREE.MeshBasicMaterial).opacity = 0.6 * k
      ;(ring.material as THREE.MeshBasicMaterial).opacity = k
      ring.position.y = 0.05 + 2 * (0.5 - 0.5 * Math.cos(t * Math.PI * 1.3))
      column.rotation.y += dt * 2
      if (t < LIFE) return true
      g.removeFromParent()
      for (const m of [column, ring, disc]) m.geometry.dispose(), (m.material as THREE.Material).dispose()
      return false
    },
  }
}

export function beaconFx(scene: THREE.Scene, at: { x: number; y: number; z: number }, color: number): Effect {
  const g = new THREE.Group()
  g.position.set(at.x, at.y, at.z)
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.45, 90, 20, 1, true).translate(0, 45, 0), glowMat(color, { map: fadeTexture(), opacity: 0, fog: false }))
  beam.material.map!.repeat.set(1, 1)
  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.12, 90, 12, 1, true).translate(0, 45, 0), glowMat(0xffffff, { map: fadeTexture(), opacity: 0, fog: false }))
  const flash = new THREE.Mesh(new THREE.RingGeometry(0.1, 1.6, 48).rotateX(-Math.PI / 2).translate(0, 0.03, 0), glowMat(color, { opacity: 0 }))
  g.add(beam, core, flash)
  scene.add(g)
  const LIFE = 7
  let t = 0
  return {
    update(dt) {
      t += dt
      const rise = Math.min(1, t / 0.7)
      const k = Math.min(1, (LIFE - t) / 2.5)
      beam.scale.y = core.scale.y = Math.max(0.001, rise * rise)
      ;(beam.material as THREE.MeshBasicMaterial).opacity = 0.75 * k
      ;(core.material as THREE.MeshBasicMaterial).opacity = k
      ;(flash.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - t / 1.2)
      flash.scale.setScalar(1 + t * 1.5)
      if (t < LIFE) return true
      g.removeFromParent()
      for (const m of [beam, core, flash]) m.geometry.dispose(), (m.material as THREE.Material).dispose()
      return false
    },
  }
}

// The cache a riddle hides: a crystal hanging in the air, turning, with a faint glow. Pointable (userData.cache).
export function cacheObject(color: number) {
  const g = new THREE.Group()
  const crystal = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.14, 0).scale(1, 1.6, 1),
    new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.4, roughness: 0.15, metalness: 0.2, flatShading: true }),
  )
  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.008, 8, 40).rotateX(Math.PI / 2), glowMat(color, { opacity: 0.7 }))
  const light = new THREE.Mesh(new THREE.SphereGeometry(0.4, 16, 12), glowMat(color, { opacity: 0.08 }))
  g.add(crystal, halo, light)
  let t = Math.random() * 10
  return {
    group: g,
    pick: crystal, // what the crosshair finds
    update(dt: number) {
      t += dt
      crystal.rotation.y += dt * 1.2
      crystal.position.y = Math.sin(t * 1.6) * 0.06
      halo.position.y = crystal.position.y
      halo.scale.setScalar(1 + Math.sin(t * 3) * 0.08)
    },
    dispose() {
      g.removeFromParent()
      for (const m of [crystal, halo, light]) m.geometry.dispose(), (m.material as THREE.Material).dispose()
    },
  }
}
