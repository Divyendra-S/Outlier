import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { MAPS, grid, mainRects, type MapId } from '../../../shared/maps'
import { cyberpunk } from './cyberpunk'
import { jungle } from './jungle'
import { WALL_H, canvasTexture, glow, seeded, type Kit } from './kit'

const THEMES = { cyberpunk, jungle }
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]]
export type World = ReturnType<typeof buildWorld>

// The layout is the same for every map (walls round the floor grid, consoles, vents, doors, table); the theme dresses it.
export function buildWorld(id: MapId) {
  const m = MAPS[id]
  const { W, D, at } = grid(m.areas)
  const group = new THREE.Group()
  const colliders = new THREE.Group() // walls, consoles, props: collision and interaction raycasts
  group.add(colliders)

  const walls: Kit['walls'] = []
  const faces: Kit['faces'] = []
  for (let z = 0; z < D; z++)
    for (let x = 0; x < W; x++) {
      if (at(x, z)) continue
      // 8-neighbour check so room corners have no diagonal gaps
      let touches = false
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) touches ||= !!at(x + dx, z + dz)
      if (!touches) continue
      walls.push([x, z])
      for (const [dx, dz] of SIDES) {
        const area = at(x + dx, z + dz)
        if (area) faces.push({ x, z, dx, dz, area })
      }
    }
  // Prop spots: room cells against a wall, clear of panels, vents, the table and doorways. Seeded, so props block the same cells for everyone.
  const rng = seeded([...id].reduce((h, c) => h * 31 + c.charCodeAt(0), 7))
  const keep = [...m.stations, ...m.fixes, ...m.screens, ...m.vents, m.spawn]
  const spots: Kit['spots'] = []
  for (let z = 0; z < D; z++)
    for (let x = 0; x < W; x++) {
      const a = at(x, z)
      if (!a || a.name === 'Hall' || SIDES.every(([dx, dz]) => at(x + dx, z + dz))) continue
      let doorway = false
      for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) doorway ||= at(x + dx, z + dz)?.name === 'Hall'
      const wall = SIDES.find(([dx, dz]) => !at(x + dx, z + dz))! as [number, number]
      if (!doorway && keep.every(p => Math.hypot(p.x - x - 0.5, p.z - z - 0.5) > 2.2) && rng() < 0.3) spots.push({ x: x + 0.5 + wall[0] * 0.1, z: z + 0.5 + wall[1] * 0.1, area: a, wall })
    }
  const theme = THEMES[id]({ m, W, D, at, walls, faces, group, colliders, spots, rng })

  colliders.add(new THREE.Mesh(mergeGeometries(walls.map(([x, z]) => new THREE.BoxGeometry(1, WALL_H, 1).translate(x + 0.5, WALL_H / 2, z + 0.5))), theme.wall))

  const floorGeo = new THREE.PlaneGeometry(W, D).rotateX(-Math.PI / 2).translate(W / 2, 0, D / 2)
  const uv = floorGeo.attributes.uv
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * W, uv.getY(i) * D) // UVs in metres
  group.add(new THREE.Mesh(floorGeo, theme.floor))

  // Room lights (main.ts kills them in a blackout and turns them red in a meltdown), and the moon: the one light with shadows.
  const lights = m.areas.flatMap(a => {
    if (a.name === 'Hall') return []
    const light = new THREE.PointLight(a.color, theme.light, Math.max(a.w, a.d), 1) // range-capped: no shadows, so keep light from leaking through walls; decay 1 reaches the walls of a big room
    light.position.set(a.x + a.w / 2, 2.8, a.z + a.d / 2)
    light.userData = { color: a.color, intensity: theme.light }
    group.add(light)
    return [light]
  })
  const moon = new THREE.DirectionalLight(theme.moon.color, theme.moon.intensity)
  moon.target.position.set(W / 2, 0, D / 2)
  moon.position.set(...theme.moon.dir).multiplyScalar(60).add(moon.target.position)
  moon.castShadow = true
  const s = moon.shadow
  s.mapSize.set(2048, 2048)
  const r = Math.hypot(W, D) / 2 + 2 // the whole map, whichever way the light comes from
  Object.assign(s.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 140 })
  s.camera.updateProjectionMatrix()
  s.bias = -0.0005
  s.normalBias = 0.03
  group.add(moon, moon.target)

  const consoleGeo = new THREE.BoxGeometry(1.2, 1, 0.7).translate(0, 0.5, 0)
  // A chevron floating over a console you should use; past the fog, so you can spot it down a hall.
  const chevron = canvasTexture(64, 64, g => {
    g.fillStyle = '#fff'
    g.beginPath()
    g.moveTo(8, 14)
    g.lineTo(32, 50)
    g.lineTo(56, 14)
    g.lineTo(32, 26)
    g.fill()
  })
  const screenGeo = new THREE.BoxGeometry(1, 0.04, 0.5)
  const addConsole = (x: number, z: number, color: number, data: object) => {
    const screen = new THREE.Mesh(screenGeo, new THREE.MeshBasicMaterial({ color }))
    screen.position.set(x, 1.02, z)
    const body = new THREE.Mesh(consoleGeo, theme.metal)
    body.position.set(x, 0, z)
    const marker = new THREE.Sprite(new THREE.SpriteMaterial({ map: chevron, color: 'fix' in data ? 0xff3355 : 0xffc43d, fog: false, depthWrite: false }))
    marker.position.set(x, 2.1, z)
    marker.scale.setScalar(0.5)
    marker.visible = false
    body.userData = { ...data, screen, color, marker }
    colliders.add(body)
    group.add(screen, marker)
    return body
  }
  // Task consoles; main.ts brightens the screens of your own unfinished tasks.
  const consoles = m.stations.map(({ x, z }, station) => addConsole(x, z, at(x | 0, z | 0)!.color, { station }))
  // Sabotage fix panels; main.ts lights a panel up red while its system is down.
  const fixes = m.fixes.map(({ x, z }, fix) => addConsole(x, z, 0xff3355, { fix }))
  // The security camera monitor and the admin map table.
  for (const { x, z, kind } of m.screens) addConsole(x, z, kind === 'cams' ? 0x4da6ff : 0x3ddc84, { watch: kind }).userData.screen.material.color.multiplyScalar(1.5)

  // Vent covers, flush with the floor: everyone walks over them, saboteurs climb in.
  const ventGeo = new THREE.BoxGeometry(1, 0.04, 1)
  for (const v of m.vents) {
    const cover = new THREE.Mesh(ventGeo, theme.hatch)
    cover.position.set(v.x, 0.02, v.z)
    group.add(cover)
  }

  // Doors: the hall cells touching each room. main.ts shows (and collides with) a room's doors while locked.
  const doors = new Map<string, THREE.Mesh>()
  for (const a of mainRects(m)) {
    const slabs: THREE.BufferGeometry[] = []
    for (let z = 0; z < D; z++)
      for (let x = 0; x < W; x++)
        if (at(x, z)?.name === 'Hall' && SIDES.some(([dx, dz]) => at(x + dx, z + dz)?.name === a.name))
          slabs.push(new THREE.BoxGeometry(1, WALL_H, 1).translate(x + 0.5, WALL_H / 2, z + 0.5))
    if (!slabs.length) continue
    const door = new THREE.Mesh(mergeGeometries(slabs), new THREE.MeshBasicMaterial({ color: glow(a.color, 1.5), transparent: true, opacity: 0.35 }))
    door.visible = false
    doors.set(a.name, door)
    group.add(door)
  }

  // Meeting table with the emergency button; everyone spawns and is seated in a ring around it.
  const { x, z } = m.spawn
  const table = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 0.8, 32).translate(x, 0.4, z), theme.metal)
  const button = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.15, 24).translate(x, 0.87, z), new THREE.MeshBasicMaterial({ color: glow(0xff1030, 1.2) }))
  button.userData.button = true
  colliders.add(table, button)

  // Lit surfaces cast and catch the moon's shadows; glowing ones (neon, screens, doors) don't.
  group.traverse(o => {
    if (o instanceof THREE.Mesh && !(o.material instanceof THREE.MeshBasicMaterial)) o.castShadow = o.receiveShadow = true
  })

  return { group, colliders, consoles, fixes, doors, lights, sky: theme.sky, backdrop: theme.backdrop, update: theme.update ?? (() => {}) }
}

// Free the GPU side of a world we're leaving.
export function dispose(o: THREE.Object3D) {
  o.traverse(c => {
    if (c instanceof THREE.DirectionalLight) c.dispose() // its shadow map
    if (!(c instanceof THREE.Mesh || c instanceof THREE.Points || c instanceof THREE.LineSegments)) return
    c.geometry.dispose()
    for (const mat of [c.material].flat() as THREE.Material[]) {
      for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose()
      mat.dispose()
    }
  })
}
