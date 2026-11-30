import * as THREE from 'three'
import { PRINT_CAP } from '../../../shared/types'

// Boot prints in the regolith (the moon): with no wind they stay all round, so a trail outside is evidence. The server
// sends them ([x, z, yaw, foot, …], numbered from the round's start); here they're one instanced mesh, a slot per print,
// the newest PRINT_CAP of them (a ring: print n goes in slot n % PRINT_CAP). Every boot is the same tread.
const W = 0.13, L = 0.31 // m: a suit boot's sole

// The sole, drawn once: its outline (the alpha) and the tread's ridges, turned into a normal map so the low earthlight
// and your helmet lamp catch them. The print is a pressed-in copy: the ridges' grooves.
function tread() {
  const w = 64, h = 152
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h })
  const g = c.getContext('2d')!
  const sole = new Path2D()
  sole.ellipse(w / 2, h * 0.27, w * 0.44, h * 0.25, 0, 0, Math.PI * 2) // the ball of the foot (toe toward the top: -z)
  sole.ellipse(w / 2, h * 0.76, w * 0.36, h * 0.2, 0, 0, Math.PI * 2) // the heel
  sole.rect(w * 0.16, h * 0.3, w * 0.68, h * 0.45)
  const alpha = Object.assign(document.createElement('canvas'), { width: w, height: h })
  const a = alpha.getContext('2d')!
  a.fillStyle = '#000'
  a.fillRect(0, 0, w, h)
  a.filter = 'blur(2px)' // soft crumbling edges
  a.fillStyle = '#fff'
  a.fill(sole)
  // height: chevron lugs across the sole
  g.fillStyle = '#808080'
  g.fillRect(0, 0, w, h)
  g.save()
  g.clip(sole)
  g.strokeStyle = '#fff'
  g.lineWidth = 6
  for (let y = 6; y < h; y += 13) {
    g.beginPath()
    g.moveTo(2, y + 6)
    g.lineTo(w / 2, y)
    g.lineTo(w - 2, y + 6)
    g.stroke()
  }
  g.restore()
  const px = g.getImageData(0, 0, w, h).data
  const height = (x: number, y: number) => px[(Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))) * 4] / 255
  const n = g.createImageData(w, h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const dx = height(x + 1, y) - height(x - 1, y), dy = height(x, y + 1) - height(x, y - 1)
      const v = new THREE.Vector3(dx * 3, -dy * 3, 1).normalize() // grooves: pressed in, so the slope is reversed
      const i = (y * w + x) * 4
      ;[n.data[i], n.data[i + 1], n.data[i + 2], n.data[i + 3]] = [(v.x * 0.5 + 0.5) * 255, (v.y * 0.5 + 0.5) * 255, (v.z * 0.5 + 0.5) * 255, 255]
    }
  g.putImageData(n, 0, 0)
  return [new THREE.CanvasTexture(alpha), new THREE.CanvasTexture(c)] as const
}

export function bootPrints(ground: (x: number, z: number) => number | undefined) {
  const [alphaMap, normalMap] = tread()
  const geo = new THREE.PlaneGeometry(W, L).rotateX(-Math.PI / 2) // flat, toe toward -z
  const mat = new THREE.MeshStandardMaterial({
    color: 0x4a4744, // the darker, finer dust under the bright crust
    roughness: 1,
    alphaMap,
    normalMap,
    normalScale: new THREE.Vector2(1.6, 1.6),
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  })
  const mesh = new THREE.InstancedMesh(geo, mat, PRINT_CAP)
  mesh.count = 0
  mesh.frustumCulled = false // spread over the whole map; one draw call, and the fog hides the far ones anyway
  mesh.receiveShadow = true
  mesh.renderOrder = 1
  let total = 0 // prints this round
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ'), p = new THREE.Vector3(), s = new THREE.Vector3()
  return {
    mesh,
    // [x, z, yaw, foot, …], the first being print number `from` of the round. from 0: a new round, start afresh.
    add(list: number[], from: number) {
      if (from === 0) total = 0
      for (let k = 0; k + 3 < list.length; k += 4) {
        const [x, z, yaw] = list.slice(k, k + 3)
        const y = ground(x, z)
        if (y === undefined) continue
        // tilted to the slope it was walked up: the floor's height a little ahead and behind
        const fx = -Math.sin(yaw) * 0.2, fz = -Math.cos(yaw) * 0.2
        const pitch = Math.atan2((ground(x + fx, z + fz) ?? y) - (ground(x - fx, z - fz) ?? y), 0.4)
        e.set(pitch, yaw, 0)
        m.compose(p.set(x, y + 0.012, z), q.setFromEuler(e), s.set(1, 1, 1)) // the tread is symmetric: left and right boots alike
        mesh.setMatrixAt((from + k / 4) % PRINT_CAP, m)
      }
      total = Math.max(total, from + list.length / 4)
      mesh.count = Math.min(total, PRINT_CAP)
      mesh.instanceMatrix.needsUpdate = true
    },
    dispose() {
      geo.dispose()
      mat.dispose()
      alphaMap.dispose()
      normalMap.dispose()
      mesh.dispose()
    },
  }
}
