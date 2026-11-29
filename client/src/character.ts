import * as THREE from 'three'
import type { MapId } from '../../shared/maps'

// Original low-poly people from primitives, tinted with the player's color. Feet at y 0, facing -z.
// Cyberpunk: visor-helmet operatives. Jungle: explorers with a hat, goggles, headlamp and bedroll.
const G = {
  leg: new THREE.CapsuleGeometry(0.1, 0.55, 2, 6).translate(0, -0.4, 0), // hangs from the hip joint
  boot: new THREE.BoxGeometry(0.17, 0.12, 0.28).translate(0, -0.79, -0.04),
  torso: new THREE.CylinderGeometry(0.25, 0.2, 0.62, 8).scale(1, 1, 0.7).translate(0, 1.15, 0),
  belt: new THREE.CylinderGeometry(0.21, 0.21, 0.08, 8).scale(1, 1, 0.7).translate(0, 0.86, 0),
  pack: new THREE.BoxGeometry(0.36, 0.42, 0.18).translate(0, 1.18, 0.2),
  arm: new THREE.CapsuleGeometry(0.075, 0.45, 2, 6).translate(0, -0.3, 0), // hangs from the shoulder joint
  hand: new THREE.IcosahedronGeometry(0.08, 0).translate(0, -0.62, 0),
  head: new THREE.IcosahedronGeometry(0.21, 1).translate(0, 1.66, 0),
  visor: new THREE.BoxGeometry(0.34, 0.11, 0.1).translate(0, 1.68, -0.16),
  brim: new THREE.CylinderGeometry(0.34, 0.34, 0.03, 10).translate(0, 1.8, 0),
  crown: new THREE.SphereGeometry(0.2, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 1.8, 0),
  lamp: new THREE.BoxGeometry(0.08, 0.06, 0.05).translate(0, 1.84, -0.21),
  roll: new THREE.CylinderGeometry(0.08, 0.08, 0.4, 8).rotateZ(Math.PI / 2).translate(0, 1.45, 0.24),
}
const flat = { flatShading: true, roughness: 0.7 }

export type Character = ReturnType<typeof character>
export const STRIDE = 2.25 // walk-cycle radians per metre: a footstep every 1.4 m, about 3 a second at full speed

// `data` becomes every mesh's userData, so a raycast hit on any part finds who (or whose body) it is.
export function character(style: MapId, color: number, data: object) {
  const suit = new THREE.MeshStandardMaterial({ color, ...flat })
  const trim = new THREE.MeshStandardMaterial({ color: 0x1c2030, ...flat })
  const light = new THREE.MeshBasicMaterial({ color: new THREE.Color(style === 'jungle' ? 0xfff0b0 : 0x99ffff).multiplyScalar(2) })
  const hat = new THREE.MeshStandardMaterial({ color: 0xb8a27a, ...flat })
  const group = new THREE.Group()
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D = group) => {
    const mesh = new THREE.Mesh(geo, mat)
    mesh.userData = data
    mesh.castShadow = true
    parent.add(mesh)
  }
  const joint = (x: number, y: number) => {
    const j = new THREE.Group()
    j.position.set(x, y, 0)
    group.add(j)
    return j
  }
  const legs = [joint(-0.11, 0.85), joint(0.11, 0.85)]
  const arms = [joint(-0.3, 1.42), joint(0.3, 1.42)]
  for (const l of legs) add(G.leg, suit, l), add(G.boot, trim, l)
  for (const a of arms) add(G.arm, suit, a), add(G.hand, trim, a)
  add(G.torso, suit)
  add(G.belt, trim)
  add(G.pack, trim)
  add(G.head, suit)
  if (style === 'jungle') add(G.visor, trim), add(G.brim, hat), add(G.crown, hat), add(G.lamp, light), add(G.roll, hat)
  else add(G.visor, light)
  return { group, legs, arms, suit, mats: [suit, trim, light, hat] }
}

// Walk cycle: `phase` advances with distance walked, `amount` (0..1) is how fast. Arms breathe a little at rest.
export function pose(c: Character, phase: number, amount: number, t: number) {
  const s = Math.sin(phase) * 0.6 * amount
  c.legs[0].rotation.x = s
  c.legs[1].rotation.x = -s
  c.arms[0].rotation.x = -s * 0.8
  c.arms[1].rotation.x = s * 0.8
  const out = 0.12 + Math.sin(t * 1.5) * 0.03
  c.arms[0].rotation.z = -out
  c.arms[1].rotation.z = out
}

export function ghostly(c: { mats: THREE.Material[] }, on: boolean) {
  for (const m of c.mats) Object.assign(m, { transparent: on, opacity: on ? 0.35 : 1, depthWrite: !on })
}

// Your own forearms in first person, in camera space. main.ts draws them over the world so they never sink into walls.
export function hands() {
  const suit = new THREE.MeshStandardMaterial({ ...flat })
  const trim = new THREE.MeshStandardMaterial({ color: 0x1c2030, ...flat })
  const group = new THREE.Group()
  const arms = [-1, 1].map(side => {
    const a = new THREE.Group().add(new THREE.Mesh(G.arm, suit), new THREE.Mesh(G.hand, trim))
    a.rotation.set(1.85, 0, side * -0.06) // from below the screen edge, reaching ahead
    group.add(a)
    return a
  })
  return { group, arms, suit, mats: [suit, trim] }
}
