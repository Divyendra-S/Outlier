import * as THREE from 'three'
import type { MapId } from '../../shared/maps'

// Original low-poly people from primitives, tinted with the player's color. Feet at y 0, facing -z.
// Cyberpunk: visor-helmet operatives. Jungle: explorers with a hat, goggles, headlamp and bedroll. Moon: crew in jumpsuits
// with a headset; outside (`eva`), a white space suit's helmet and pack over it, still in their color.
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
  // the moon: a headset over the crew jumpsuit; outside, a space suit's bubble helmet, gold visor, life-support pack
  headset: new THREE.TorusGeometry(0.215, 0.022, 4, 16, Math.PI).rotateY(Math.PI / 2).translate(0, 1.7, 0),
  mic: new THREE.BoxGeometry(0.03, 0.03, 0.16).translate(-0.19, 1.6, -0.12),
  helmet: new THREE.SphereGeometry(0.3, 20, 14).translate(0, 1.68, -0.02),
  visorGold: new THREE.SphereGeometry(0.305, 20, 10, Math.PI * 1.5 - 0.95, 1.9, 0.62, 1.15).translate(0, 1.68, -0.02),
  collar: new THREE.TorusGeometry(0.22, 0.05, 6, 16).rotateX(Math.PI / 2).translate(0, 1.43, 0),
  plss: new THREE.BoxGeometry(0.46, 0.62, 0.24).translate(0, 1.2, 0.26),
  lamps: new THREE.BoxGeometry(0.5, 0.05, 0.06).translate(0, 1.93, -0.12),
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
    return mesh
  }
  const eva = new THREE.Group() // the space suit, on outside
  eva.visible = false
  group.add(eva)
  const shell = new THREE.MeshStandardMaterial({ color: 0xeceef0, roughness: 0.75 })
  const bubble = new THREE.MeshStandardMaterial({ color: 0xcfe0ee, transparent: true, opacity: 0.28, roughness: 0.05, metalness: 0.4, depthWrite: false })
  const gold = new THREE.MeshStandardMaterial({ color: 0xd8a640, metalness: 1, roughness: 0.22, emissive: 0x2a1a04 })
  const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfff2dc).multiplyScalar(1.4) })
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
  add(G.head, suit)
  const plain = [add(G.pack, trim)] // hidden under the space suit
  if (style === 'jungle') add(G.visor, trim), add(G.brim, hat), add(G.crown, hat), add(G.lamp, light), add(G.roll, hat)
  else if (style === 'moon') {
    plain.push(add(G.headset, trim), add(G.mic, trim))
    add(G.helmet, bubble, eva), add(G.visorGold, gold, eva), add(G.collar, shell, eva), add(G.plss, shell, eva), add(G.lamps, lamp, eva)
  } else add(G.visor, light)
  const suited = (on: boolean) => {
    eva.visible = on
    for (const p of plain) p.visible = !on
  }
  return { group, legs, arms, suit, suited, mats: [suit, trim, light, hat, shell, bubble, gold, lamp] }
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
  for (const m of c.mats) {
    const glass = (m.userData.opacity ??= m.transparent ? m.opacity : 1) < 1 // the helmet bubble: always see-through
    Object.assign(m, { transparent: on || glass, opacity: m.userData.opacity * (on ? 0.35 : 1), depthWrite: !on && !glass })
  }
}

// Your own forearms in first person, in camera space. main.ts draws them over the world so they never sink into walls.
export function hands() {
  const suit = new THREE.MeshStandardMaterial({ ...flat })
  const trim = new THREE.MeshStandardMaterial({ color: 0x1c2030, ...flat })
  const group = new THREE.Group()
  const fists: THREE.Mesh[] = []
  const arms = [-1, 1].map(side => {
    const fist = new THREE.Mesh(G.hand, trim)
    fists.push(fist)
    const a = new THREE.Group().add(new THREE.Mesh(G.arm, suit), fist)
    a.rotation.set(1.85, 0, side * -0.06) // from below the screen edge, reaching ahead
    group.add(a)
    return a
  })
  // a space suit's big white gloves
  const gloves = (on: boolean) => {
    trim.color.setHex(on ? 0xe4e6ea : 0x1c2030)
    for (const f of fists) f.scale.setScalar(on ? 1.35 : 1), f.position.y = on ? 0.2 : 0 // scaled round the shoulder: keep the hand at the wrist
  }
  return { group, arms, suit, gloves, mats: [suit, trim] }
}
