import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { COLORS, PICKABLE } from '../../../shared/types'
import { pose, rim, type Character } from '../character'
import { hasFigure, person } from '../figures'

export type RoleKey = 'crew' | 'saboteur' | 'sheriff' | 'medic' | 'detective' | 'hacker' | 'jester'

const NINJA_SKIN = PICKABLE[0]
const ROLE_META: Record<RoleKey, { ring: number; rim: number; label: string }> = {
  crew: { ring: 0x9fcbef, rim: 0x3b6fa0, label: 'Work cell' },
  saboteur: { ring: 0xff3355, rim: 0x941b35, label: 'Sabotage vent' },
  sheriff: { ring: 0xffc43d, rim: 0x8f6b18, label: 'Sheriff star' },
  medic: { ring: 0x3ddc84, rim: 0x1a7846, label: 'Field medkit' },
  detective: { ring: 0x7bd4ff, rim: 0x24678f, label: 'Evidence lens' },
  hacker: { ring: 0xb794f4, rim: 0x523494, label: 'Cam feed' },
  jester: { ring: 0xff9f43, rim: 0x8f4c16, label: 'Jester crown' },
}

const wasRim = new THREE.Color()

interface StageHandle {
  tick: (dt: number, elapsedSec: number) => void
  onNinjaReady: () => void
  setRole: (role: RoleKey) => void
  setColor: (colorIdx: number) => void
  visible: () => boolean
}

let activeStage: StageHandle | undefined
let pendingRole: RoleKey = 'crew'
let pendingColor = 6 // cyan

const place = <T extends THREE.Object3D>(obj: T, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): T => {
  obj.position.set(x, y, z)
  obj.rotation.set(rx, ry, rz)
  return obj
}

/** Build the low-poly cute floating role toys once at startup (zero per-frame heap allocations). */
function buildRoleToys(): Record<RoleKey, THREE.Group> {
  const std = (color: number, roughness = 0.42, metalness = 0.2, emissive = 0, emissiveIntensity = 0) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, emissive, emissiveIntensity })

  // Crewmate: chunky sparkling power cell + brass ring gear
  const crew = new THREE.Group()
  crew.add(
    new THREE.Mesh(new RoundedBoxGeometry(0.32, 0.44, 0.24, 2, 0.05), std(0x212936, 0.5, 0.3)),
    place(new THREE.Mesh(new RoundedBoxGeometry(0.24, 0.14, 0.255, 2, 0.03), std(0x9fcbef, 0.25, 0.1, 0x9fcbef, 0.9)), 0, 0.04, 0),
    place(new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.08, 14), std(0xffc43d, 0.3, 0.6)), 0, 0.25, 0),
    place(new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.03, 8, 16), std(0x9fcbef, 0.3, 0.5)), 0.22, -0.14, -0.06, 0.3, -0.5, 0),
  )

  // Saboteur: tilted red vent grate with two mischievous crimson eyes peeking out
  const saboteur = new THREE.Group()
  const baseBox = new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.26, 0.42, 2, 0.04), std(0x16171d, 0.7, 0.2))
  const lid = new THREE.Group()
  lid.position.set(0, 0.12, 0.18)
  lid.rotation.x = -0.38
  const lidPlate = place(new THREE.Mesh(new RoundedBoxGeometry(0.48, 0.05, 0.44, 2, 0.02), std(0x4b5162, 0.45, 0.55)), 0, 0.02, -0.18)
  lid.add(lidPlate)
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xff3355 })
  const eyeGeo = new THREE.SphereGeometry(0.045, 10, 8)
  const eyeL = place(new THREE.Mesh(eyeGeo, eyeMat), -0.09, 0.1, -0.14)
  const eyeR = place(new THREE.Mesh(eyeGeo, eyeMat), 0.09, 0.1, -0.14)
  saboteur.add(baseBox, lid, eyeL, eyeR)
  saboteur.rotation.y = 0.35

  // Sheriff: chunky 5-point gold star badge
  const sheriff = new THREE.Group()
  const goldMat = std(0xffc43d, 0.26, 0.78, 0xffa800, 0.2)
  const starGeo = new THREE.ConeGeometry(0.12, 0.28, 4)
  for (let i = 0; i < 5; i++) {
    const arm = new THREE.Mesh(starGeo, goldMat)
    const a = (i / 5) * Math.PI * 2
    arm.position.set(Math.sin(a) * 0.15, Math.cos(a) * 0.15, 0)
    arm.rotation.z = -a
    sheriff.add(arm)
  }
  sheriff.add(new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.1, 18).rotateX(Math.PI / 2), goldMat))
  sheriff.add(new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.024, 8, 24), std(0xfff0c0, 0.2, 0.8)))

  // Medic: chunky rounded medkit cube with glowing green + cross
  const medic = new THREE.Group()
  const crossMat = std(0x3ddc84, 0.25, 0.1, 0x3ddc84, 0.75)
  medic.add(
    new THREE.Mesh(new RoundedBoxGeometry(0.4, 0.34, 0.28, 2, 0.06), std(0xf2f2ef, 0.35, 0.08)),
    place(new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.026, 8, 16, Math.PI), std(0x28303c, 0.5, 0.4)), 0, 0.17, 0),
    new THREE.Mesh(new RoundedBoxGeometry(0.22, 0.07, 0.3, 1, 0.02), crossMat),
    new THREE.Mesh(new RoundedBoxGeometry(0.07, 0.22, 0.3, 1, 0.02), crossMat),
  )

  // Detective: glossy angled magnifying lens
  const detective = new THREE.Group()
  detective.add(
    new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.042, 10, 26), std(0xd8a84e, 0.25, 0.78)),
    new THREE.Mesh(
      new THREE.CylinderGeometry(0.2, 0.2, 0.03, 24).rotateX(Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x9fcbef, roughness: 0.08, metalness: 0.15, transparent: true, opacity: 0.5 }),
    ),
    place(new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.048, 0.3, 12), std(0x2b241d, 0.6, 0.15)), -0.24, -0.24, 0, 0, 0, -Math.PI / 4),
  )
  detective.rotation.set(0.15, -0.3, 0.1)

  // Hacker: sleek portable security camera box + glowing cyan eye
  const hacker = new THREE.Group()
  hacker.add(
    new THREE.Mesh(new RoundedBoxGeometry(0.38, 0.3, 0.36, 2, 0.05), std(0x1f2230, 0.4, 0.45)),
    place(new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.12, 18).rotateX(Math.PI / 2), std(0x0b0d14, 0.3, 0.7)), 0, 0, -0.18),
    place(new THREE.Mesh(new THREE.SphereGeometry(0.075, 14, 10), std(0x00e5ff, 0.1, 0.1, 0x00e5ff, 1.3)), 0, 0, -0.22),
    place(new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 8), new THREE.MeshBasicMaterial({ color: 0xff3355 })), -0.12, 0.1, -0.18),
  )

  // Jester: jaunty 3-pronged tipped crown with bright bells
  const jester = new THREE.Group()
  const crownMat = std(0x8e24aa, 0.45, 0.2)
  const bellMat = std(0xffc43d, 0.25, 0.75, 0xffa800, 0.25)
  jester.add(new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.05, 8, 22).rotateX(Math.PI / 2), crownMat))
  for (const [ang, col] of [[-0.55, 0xff9f43], [0, 0xff3355], [0.55, 0x9fcbef]] as const) {
    const spike = place(new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.3, 8), std(col, 0.4, 0.2)), Math.sin(ang) * 0.18, 0.14, 0, 0, 0, -ang * 0.9)
    const bell = place(new THREE.Mesh(new THREE.SphereGeometry(0.048, 10, 8), bellMat), Math.sin(ang) * 0.28, 0.28 - Math.abs(ang) * 0.05, 0)
    jester.add(spike, bell)
  }

  return { crew, saboteur, sheriff, medic, detective, hacker, jester }
}

/** Initialize the interactive 3D role diorama inside #role-canvas, driven cleanly by main.ts's frame loop. */
export function initRoleStage(): StageHandle {
  if (activeStage) return activeStage
  const canvas = document.getElementById('role-canvas') as HTMLCanvasElement | null
  const fallback = document.getElementById('role-fallback') as HTMLImageElement | null
  const stageWrap = document.getElementById('role-stage')
  const badgeEl = document.getElementById('role-toy-label')

  const noop: StageHandle = {
    tick() {},
    onNinjaReady() {},
    setRole(r) {
      pendingRole = r
    },
    setColor(i) {
      pendingColor = i
    },
    visible: () => false,
  }
  if (!canvas || !stageWrap) return noop

  let renderer: THREE.WebGLRenderer
  let scene: THREE.Scene
  let camera: THREE.PerspectiveCamera
  let ringMat: THREE.MeshBasicMaterial
  let toys: Record<RoleKey, THREE.Group>
  try {
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false, powerPreference: 'low-power' })
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.15
    renderer.setClearColor(0x000000, 0)

    scene = new THREE.Scene()
    // Framed generously so head, sword hilt, boots, and hops stay well inside bounds
    camera = new THREE.PerspectiveCamera(34, 1, 0.1, 30)
    camera.position.set(0, 1.06, -4.35)
    camera.lookAt(0, 0.94, 0)

    const hemi = new THREE.HemisphereLight(0xd8e4ff, 0x161412, 1.2)
    const key = place(new THREE.DirectionalLight(0xfff4e8, 2.5), -1.8, 3.2, -3.2)
    const rimLight = place(new THREE.DirectionalLight(0x9fcbef, 1.5), 2.2, 2.2, 2.8)
    scene.add(hemi, key, rimLight)

    const padGroup = new THREE.Group()
    const padBase = place(
      new THREE.Mesh(
        new THREE.CylinderGeometry(0.64, 0.72, 0.08, 32),
        new THREE.MeshStandardMaterial({ color: 0x171920, roughness: 0.65, metalness: 0.35 }),
      ),
      0,
      -0.05,
      0,
    )
    ringMat = new THREE.MeshBasicMaterial({ color: ROLE_META.crew.ring })
    const ringMesh = place(new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.018, 8, 48).rotateX(Math.PI / 2), ringMat), 0, -0.015, 0)
    padGroup.add(padBase, ringMesh)
    padGroup.position.set(0.2, 0, 0)
    scene.add(padGroup)

    toys = buildRoleToys()
  } catch {
    if (fallback) fallback.hidden = false
    canvas.hidden = true
    return noop
  }

  const charRig = new THREE.Group()
  charRig.rotation.order = 'YXZ'
  charRig.position.set(0.2, 0, 0)
  scene.add(charRig)

  let curColor = pendingColor
  let curRole: RoleKey = pendingRole
  let isNinja = false
  let char: Character

  const mountChar = () => {
    const usingNinja = hasFigure(NINJA_SKIN)
    if (char && isNinja === usingNinja) return
    if (char) {
      charRig.remove(char.group)
      for (const m of char.mats) m.dispose()
    }
    isNinja = usingNinja
    char = person('town', COLORS[curColor] ?? COLORS[0], {}, usingNinja ? NINJA_SKIN : 0)
    char.group.remove(char.blob)
    for (const m of char.mats) {
      if ('envMap' in m) (m as THREE.MeshStandardMaterial).envMap = null
    }
    charRig.add(char.group)
  }
  mountChar()

  const toyRig = new THREE.Group()
  toyRig.position.set(-0.62, 1.24, 0.08)
  scene.add(toyRig)
  for (const [id, g] of Object.entries(toys) as [RoleKey, THREE.Group][]) {
    g.visible = id === curRole
    toyRig.add(g)
  }

  // Interaction & smooth spring motion state
  let inView = false
  let hoverYaw = 0
  let curHoverYaw = 0
  let hoverPitch = 0
  let curPitch = 0
  let orbitYaw = -0.24 // persistent drag-adjusted angle
  let dragVel = 0
  let dragging = false
  let dragStartX = 0
  let dragLastX = 0
  let dragDist = 0

  let hop = 0
  let landSquash = 0
  let spin = 0
  let toyPop = 0
  let stride = 0
  let walkAmt = 0
  let sprintAmt = 0
  let roleAct = 0 // 1..0 role reaction timer

  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches

  const syncSize = (w: number, h: number) => {
    if (w < 2 || h < 2) return
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
  }
  const initialRect = canvas.getBoundingClientRect()
  syncSize(initialRect.width, initialRect.height)

  const ro = new ResizeObserver(entries => {
    const r = entries[0]?.contentRect
    if (r) syncSize(r.width, r.height)
  })
  ro.observe(canvas)

  const io = new IntersectionObserver(
    entries => {
      inView = !!entries[0]?.isIntersecting
    },
    { root: document.getElementById('overlay'), threshold: 0.02 },
  )
  io.observe(stageWrap)

  stageWrap.addEventListener('pointerdown', e => {
    dragging = true
    dragVel = 0
    dragStartX = dragLastX = e.clientX
    dragDist = 0
    stageWrap.setPointerCapture(e.pointerId)
  })
  stageWrap.addEventListener('pointermove', e => {
    if (dragging) {
      const dx = e.clientX - dragLastX
      dragLastX = e.clientX
      dragDist += Math.abs(e.clientX - dragStartX) > 4 ? Math.abs(dx) : 0
      orbitYaw -= dx * 0.012
      dragVel = -dx * 0.25
      return
    }
    const rect = stageWrap.getBoundingClientRect()
    const nx = ((e.clientX - rect.left) / Math.max(rect.width, 1)) * 2 - 1
    const ny = ((e.clientY - rect.top) / Math.max(rect.height, 1)) * 2 - 1
    hoverYaw = -nx * 0.28
    hoverPitch = ny * 0.08
  })
  const releasePointer = (e: PointerEvent) => {
    if (!dragging) return
    dragging = false
    if (stageWrap.hasPointerCapture(e.pointerId)) stageWrap.releasePointerCapture(e.pointerId)
    if (dragDist < 6 && !reduced()) {
      hop = 1
      spin += Math.PI * 2
      walkAmt = 0.9
      sprintAmt = 0.8
    }
  }
  stageWrap.addEventListener('pointerup', releasePointer)
  stageWrap.addEventListener('pointercancel', releasePointer)
  stageWrap.addEventListener('pointerleave', () => {
    hoverYaw = 0
    hoverPitch = 0
  })

  const syncRoleMeta = () => {
    const meta = ROLE_META[curRole]
    ringMat.color.setHex(meta.ring)
    if (badgeEl) badgeEl.textContent = meta.label
    for (const [id, g] of Object.entries(toys) as [RoleKey, THREE.Group][]) g.visible = id === curRole
  }

  /** Perform a clean role-matched flourish using the GLB's walk/run clips and spring transforms. */
  const triggerRoleAction = (role: RoleKey) => {
    if (reduced()) return
    toyPop = 1
    roleAct = 1
    if (role === 'crew') {
      walkAmt = 0.85
      sprintAmt = 0
      hop = 0.55
    } else if (role === 'saboteur') {
      walkAmt = 0.7
      sprintAmt = 1
      hop = 0
    } else if (role === 'sheriff') {
      spin += Math.PI * 2
      hop = 0.7
      walkAmt = 0.5
      sprintAmt = 0.5
    } else if (role === 'medic') {
      hop = 0.65
      walkAmt = 0.45
      sprintAmt = 0
    } else if (role === 'detective') {
      walkAmt = 0.6
      sprintAmt = 0
    } else if (role === 'hacker') {
      walkAmt = 0.55
      sprintAmt = 0.3
    } else {
      // jester: bouncy jog & spin
      spin += Math.PI * 2
      hop = 0.95
      walkAmt = 1
      sprintAmt = 0.9
    }
  }
  syncRoleMeta()

  activeStage = {
    visible: () => inView,
    onNinjaReady: () => {
      mountChar()
      if (!reduced()) hop = 0.55
    },
    setRole: role => {
      pendingRole = role
      const changed = role !== curRole
      curRole = role
      if (changed) syncRoleMeta()
      triggerRoleAction(role)
    },
    setColor: idx => {
      pendingColor = idx
      curColor = idx
      const hex = COLORS[idx] ?? COLORS[0]
      char.suit.color.setHex(hex)
      if (!reduced()) {
        hop = Math.max(hop, 0.72)
        walkAmt = Math.max(walkAmt, 0.75)
        sprintAmt = Math.max(sprintAmt, 0.4)
      }
    },
    tick: (dt, t) => {
      if (!inView) return
      const calm = reduced()
      const k = Math.min(1, dt * 8)
      curHoverYaw += (hoverYaw - curHoverYaw) * k
      curPitch += (hoverPitch - curPitch) * k

      if (!dragging && Math.abs(dragVel) > 0.002) {
        orbitYaw += dragVel * dt
        dragVel *= Math.exp(-5 * dt)
      } else if (!dragging) {
        dragVel = 0
      }

      if (spin > 0.005) {
        const step = spin * Math.min(1, dt * 7.5)
        spin -= step
      } else spin = 0

      if (hop > 0.005) {
        hop = Math.max(0, hop - dt * 2.2)
        if (hop <= 0.005) {
          hop = 0
          landSquash = 1
        }
      } else hop = 0

      if (landSquash > 0.005) landSquash = Math.max(0, landSquash - dt * 5.5)
      else landSquash = 0

      if (walkAmt > 0.005) {
        walkAmt = Math.max(0, walkAmt - dt * 1.15)
        stride += dt * (8.5 + sprintAmt * 3.5)
      } else {
        walkAmt = 0
        sprintAmt = 0
      }

      if (toyPop > 0.005) toyPop = Math.max(0, toyPop - dt * 3.2)
      else toyPop = 0

      if (roleAct > 0.005) roleAct = Math.max(0, roleAct - dt * 1.3)
      else roleAct = 0

      // Role-specific silhouette gesture (zero bone-axis breaking)
      let peekYaw = 0
      let leanX = 0
      let tiltZ = 0
      if (!calm && roleAct > 0.01) {
        const pulse = Math.sin(roleAct * Math.PI)
        if (curRole === 'saboteur') leanX = -0.16 * pulse
        else if (curRole === 'detective' || curRole === 'hacker') peekYaw = Math.sin(roleAct * Math.PI * 2) * 0.42
        else if (curRole === 'jester') tiltZ = Math.sin(roleAct * Math.PI * 4) * 0.12
      }

      const arc = Math.sin(hop * Math.PI)
      charRig.position.y = calm ? 0 : arc * 0.22
      const sy = calm ? 1 : 1 + arc * 0.04 - landSquash * 0.07
      const sxz = calm ? 1 : 1 / Math.sqrt(Math.max(0.8, sy))
      charRig.scale.set(sxz, sy, sxz)
      charRig.rotation.set(curPitch + leanX, orbitYaw + curHoverYaw + spin + peekYaw, tiltZ)

      // Always keep air = 0 so Ninja's GLB walk/run animations drive limbs natively without axis kinks
      pose(char, stride, walkAmt, t, sprintAmt, 0)

      const toyScale = calm ? 1 : 1 + Math.sin(toyPop * Math.PI) * 0.28
      toyRig.scale.setScalar(toyScale)
      toyRig.position.y = calm ? 1.24 : 1.24 + Math.sin(t * 2.2) * 0.075
      toyRig.rotation.set(Math.sin(t * 1.4) * 0.1 + curPitch * 0.6, calm ? 0.4 : t * 0.9 - curHoverYaw * 0.5, Math.cos(t * 1.1) * 0.06)

      wasRim.copy(rim.value)
      rim.value.setHex(ROLE_META[curRole].rim)
      renderer.render(scene, camera)
      rim.value.copy(wasRim)
    },
  }
  return activeStage
}

export const setStageRole = (role: RoleKey) => {
  pendingRole = role
  activeStage?.setRole(role)
}
export const setStageColor = (idx: number) => {
  pendingColor = idx
  activeStage?.setColor(idx)
}
export const tickRoleStage = (dt: number, elapsedSec: number) => activeStage?.tick(dt, elapsedSec)
export const onRoleNinjaReady = () => activeStage?.onNinjaReady()
export const isRoleStageVisible = () => !!activeStage?.visible()
