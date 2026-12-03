import { MAPS, covers, grid, mainRects, type Area, type GameMap } from '../../../shared/maps'

// Dynamic 2.5D architectural & elemental floor-plan renderer shared by:
// 1. Lobby map cards (`plan`)
// 2. In-game top-right minimap & Tab full-size map (`showMap`)
// 3. Admin table (`adminMap`)
const NS = 'http://www.w3.org/2000/svg'
export const svg = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}) => {
  const e = document.createElementNS(NS, tag)
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v))
  return e
}
const hex = (c: number) => '#' + c.toString(16).padStart(6, '0')
const shade = (c: number, f: number) => {
  const r = Math.round(((c >> 16) & 255) * f)
  const g = Math.round(((c >> 8) & 255) * f)
  const b = Math.round((c & 255) * f)
  return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)
}

let uid = 0

// Deterministic pseudo-random helper for consistent procedural terrain details
const hash = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return x - Math.floor(x)
}

type Theme = 'cyberpunk' | 'jungle' | 'moon' | 'desert' | 'town'
const detectTheme = (m: GameMap): Theme =>
  m === MAPS.desert ? 'desert' // its oasis pool would pass for the jungle's
  : m === MAPS.town ? 'town' // and the town's millpond
  : m.areas.some(a => a.zone === 'vacuum') ? 'moon'
  : m.areas.some(a => a.kind === 'water' && a.oval) ? 'jungle'
  : 'cyberpunk'

function makeDefs(id: number, theme: Theme) {
  const defs = svg('defs')

  // Tactical 4m / 16m coordinate grid
  const gridPat = svg('pattern', { id: `mm-grid-${id}`, width: 16, height: 16, patternUnits: 'userSpaceOnUse' })
  const gridColor = theme === 'jungle' ? '#a8e6b8' : theme === 'town' ? '#e0c8a0' : theme === 'moon' ? '#b4ccff' : theme === 'desert' ? '#f0d090' : '#70d6ff'
  for (let i = 4; i < 16; i += 4) {
    gridPat.append(
      svg('line', { x1: i, y1: 0, x2: i, y2: 16, stroke: gridColor, 'stroke-opacity': 0.045, 'stroke-width': 0.14 }),
      svg('line', { x1: 0, y1: i, x2: 16, y2: i, stroke: gridColor, 'stroke-opacity': 0.045, 'stroke-width': 0.14 }),
    )
  }
  gridPat.append(svg('path', { d: 'M 16 0 L 0 0 0 16', fill: 'none', stroke: gridColor, 'stroke-opacity': 0.09, 'stroke-width': 0.2 }))

  // Diagonal hatch for water / abyss
  const hatchPat = svg('pattern', { id: `mm-hatch-${id}`, width: 2.2, height: 2.2, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' })
  hatchPat.append(svg('line', { x1: 0, y1: 0, x2: 0, y2: 2.2, stroke: '#ffffff', 'stroke-opacity': 0.15, 'stroke-width': 0.35 }))

  // Soft FOV cone gradient for the player marker
  const fovGrad = svg('linearGradient', { id: `mm-fov-${id}`, x1: '0%', y1: '100%', x2: '0%', y2: '0%' })
  fovGrad.append(
    svg('stop', { offset: '0%', 'stop-color': '#ffffff', 'stop-opacity': 0.3 }),
    svg('stop', { offset: '100%', 'stop-color': '#ffffff', 'stop-opacity': 0 }),
  )

  // Subtle edge vignette
  const vig = svg('radialGradient', { id: `mm-vig-${id}`, cx: '50%', cy: '50%', r: '72%' })
  vig.append(
    svg('stop', { offset: '62%', 'stop-color': '#000000', 'stop-opacity': 0 }),
    svg('stop', { offset: '100%', 'stop-color': '#000000', 'stop-opacity': 0.5 }),
  )

  defs.append(gridPat, hatchPat, fovGrad, vig)
  return defs
}

const shapeEl = (a: Area, attrs: Record<string, string | number>, dx = 0, dy = 0) =>
  a.oval
    ? svg('ellipse', { cx: a.x + a.w / 2 + dx, cy: a.z + a.d / 2 + dy, rx: a.w / 2, ry: a.d / 2, ...attrs })
    : svg('rect', { x: a.x + dx, y: a.z + dy, width: a.w, height: a.d, ...attrs })

const ground = (theme: Theme) => (theme === 'jungle' ? '#1b2417' : theme === 'town' ? '#0c0b09' : theme === 'moon' ? '#2b2c30' : theme === 'desert' ? '#0e0a06' : '#05080f')

// A tree seen from above: a shadow, three lobes of leaves, a lit top
function crown(g: SVGGElement, x: number, z: number, r: number, i: number) {
  const leaf = hash(i * 5 + 4) > 0.5 ? '#2c4526' : '#35512c'
  const turn = hash(i * 5 + 5) * Math.PI * 2
  const lobes = [0, 1, 2].map(k => [x + Math.cos(turn + k * 2.1) * r * 0.42, z + Math.sin(turn + k * 2.1) * r * 0.42])
  g.append(svg('circle', { cx: x + 0.7, cy: z + 0.9, r: r * 1.05, fill: '#000000', 'fill-opacity': 0.4 }))
  for (const [cx, cz] of lobes) g.append(svg('circle', { cx, cy: cz, r: r * 0.68, fill: leaf, stroke: INK, 'stroke-width': 0.22 }))
  g.append(svg('circle', { cx: x - r * 0.22, cy: z - r * 0.22, r: r * 0.36, fill: '#58763f', 'fill-opacity': 0.7 }))
}

function drawBiome(g: SVGGElement, m: GameMap, theme: Theme, W: number, D: number) {
  const { at } = grid(m)
  g.append(svg('rect', { x: 0, y: 0, width: W, height: D, fill: ground(theme) }))

  if (theme === 'cyberpunk') return

  if (theme === 'jungle') {
    // Topographic contour rings around the mountain & mesa
    for (const a of m.areas) {
      if (a.kind !== 'land') continue
      for (const s of [0.85, 0.65, 0.45]) {
        g.append(
          a.oval
            ? svg('ellipse', { cx: a.x + a.w / 2, cy: a.z + a.d / 2, rx: (a.w / 2) * s, ry: (a.d / 2) * s, fill: '#0c1810', 'fill-opacity': 0.35, stroke: '#2c5438', 'stroke-opacity': 0.35, 'stroke-width': 0.22 })
            : svg('rect', { x: a.x + a.w * (1 - s) / 2, y: a.z + a.d * (1 - s) / 2, width: a.w * s, height: a.d * s, fill: 'none', stroke: '#2c5438', 'stroke-opacity': 0.28, 'stroke-width': 0.22 }),
        )
      }
    }
    // Tree crowns in the open jungle
    for (let i = 0; i < 65; i++) {
      const tx = 2 + hash(i * 5 + 1) * (W - 4)
      const tz = 2 + hash(i * 5 + 2) * (D - 4)
      if (at(Math.floor(tx), Math.floor(tz))) continue
      crown(g, tx, tz, 1.4 + hash(i * 5 + 3) * 2.1, i)
    }
    return
  }

  if (theme === 'desert') {
    // Contour rings round the pyramid's mound and the dunes, and wind-blown crests out on the open sand
    for (const a of m.areas) {
      if (a.kind !== 'land') continue
      for (const s of [0.85, 0.6, 0.35])
        g.append(
          a.oval
            ? svg('ellipse', { cx: a.x + a.w / 2, cy: a.z + a.d / 2, rx: (a.w / 2) * s, ry: (a.d / 2) * s, fill: '#1a1208', 'fill-opacity': 0.3, stroke: '#6a5430', 'stroke-opacity': 0.35, 'stroke-width': 0.22 })
            : svg('rect', { x: a.x + a.w * (1 - s) / 2, y: a.z + a.d * (1 - s) / 2, width: a.w * s, height: a.d * s, fill: 'none', stroke: '#6a5430', 'stroke-opacity': 0.3, 'stroke-width': 0.22 }),
        )
    }
    for (let i = 0; i < 50; i++) {
      const cx = 2 + hash(i * 13 + 1) * (W - 4)
      const cz = 2 + hash(i * 13 + 2) * (D - 4)
      if (at(Math.floor(cx), Math.floor(cz))) continue
      const r = 1.2 + hash(i * 13 + 3) * 2
      g.append(svg('path', { d: `M${(cx - r).toFixed(2)},${cz.toFixed(2)} Q${cx.toFixed(2)},${(cz - r * 0.6).toFixed(2)} ${(cx + r).toFixed(2)},${cz.toFixed(2)}`, fill: 'none', stroke: '#8a6c3a', 'stroke-opacity': 0.4, 'stroke-width': 0.25 }))
    }
    return
  }

  // Moon: starfield specks + lunar craters in open regolith
  for (let i = 0; i < 40; i++) {
    const sx = hash(i * 7 + 1) * W
    const sz = hash(i * 7 + 2) * D
    if (at(Math.floor(sx), Math.floor(sz))) continue
    g.append(svg('circle', { cx: sx, cy: sz, r: 0.12 + hash(i * 7 + 3) * 0.14, fill: '#b4ccff', 'fill-opacity': 0.28 }))
  }
  for (let i = 0; i < 24; i++) {
    const cx = 4 + hash(i * 11 + 1) * (W - 8)
    const cz = 4 + hash(i * 11 + 2) * (D - 8)
    if (at(Math.floor(cx), Math.floor(cz))) continue
    const r = 1.5 + hash(i * 11 + 3) * 3.2
    g.append(
      svg('circle', { cx, cy: cz, r, fill: '#040509', stroke: '#323c52', 'stroke-opacity': 0.55, 'stroke-width': 0.25 }),
      svg('circle', { cx: cx + 0.25, cy: cz + 0.25, r: r * 0.72, fill: 'none', stroke: '#151a26', 'stroke-width': 0.2 }),
    )
  }
}

function appendTicks(parent: SVGGElement, ax: number, az: number, bx: number, bz: number, step: number, halfWidth: number, attrs: Record<string, string | number>) {
  const dx = bx - ax, dz = bz - az
  const len = Math.hypot(dx, dz)
  if (len < 0.2) return
  const nx = -dz / len, nz = dx / len
  const count = Math.floor(len / step)
  for (let i = 1; i < count; i++) {
    const t = i / count
    const cx = ax + dx * t, cz = az + dz * t
    parent.append(svg('line', {
      x1: (cx - nx * halfWidth).toFixed(2),
      y1: (cz - nz * halfWidth).toFixed(2),
      x2: (cx + nx * halfWidth).toFixed(2),
      y2: (cz + nz * halfWidth).toFixed(2),
      ...attrs,
    }))
  }
}

function drawLand(g: SVGGElement, a: Area, hatchId: string) {
  if (a.y < 0) {
    g.append(
      shapeEl(a, { fill: '#020305', 'fill-opacity': 0.9 }),
      shapeEl(a, { fill: `url(#${hatchId})`, opacity: 0.4 }),
      shapeEl(a, { fill: 'none', stroke: '#ffffff', 'stroke-opacity': 0.16, 'stroke-width': 0.25, 'stroke-dasharray': '1.2 1.2' }),
    )
  } else {
    g.append(
      shapeEl(a, { fill: '#000000', 'fill-opacity': 0.45 }, 0.8, 1.0),
      shapeEl(a, { fill: '#101520', 'fill-opacity': 0.45, stroke: '#ffffff', 'stroke-opacity': 0.18, 'stroke-width': 0.28 }),
    )
  }
}

function drawWater(g: SVGGElement, a: Area, hatchId: string) {
  const fill = hex(a.color)
  if (a.path) {
    const pts = a.path.map(p => p.slice(0, 2).join(',')).join(' ')
    const w = a.r! * 2
    g.append(
      svg('polyline', { points: pts, fill: 'none', stroke: fill, 'stroke-opacity': 0.25, 'stroke-width': w + 1.4, 'stroke-linecap': 'round' }),
      svg('polyline', { points: pts, fill: 'none', stroke: fill, 'stroke-opacity': 0.65, 'stroke-width': w, 'stroke-linecap': 'round' }),
      svg('polyline', { points: pts, fill: 'none', stroke: '#b8f0ff', 'stroke-opacity': 0.28, 'stroke-width': w * 0.26, 'stroke-dasharray': '2.4 1.8', 'stroke-linecap': 'round' }),
    )
    return
  }
  g.append(
    shapeEl(a, { fill, 'fill-opacity': 0.55 }),
    shapeEl(a, { fill: `url(#${hatchId})`, opacity: 0.65 }),
    shapeEl(a, { fill: 'none', stroke: '#9ad8ff', 'stroke-opacity': 0.55, 'stroke-width': 0.32 }),
  )
}

function drawTrail(g: SVGGElement, a: Area, theme: Theme) {
  const path = a.path!
  const pts = path.map(p => p.slice(0, 2).join(',')).join(' ')
  const r = a.r!
  const w = r * 2
  const isBridge = a.kind === 'bridge'
  const isCave = a.kind === 'cave'
  const isTube = theme === 'moon' && a.zone !== 'vacuum'
  const surface = isCave ? '#141821' : isBridge ? '#2e2922' : isTube ? '#1a2434' : '#1e2532'
  const border = isBridge ? '#d6b688' : isTube ? '#8eb8ff' : isCave ? '#7c8ca8' : '#7084a4'

  if (isBridge || path.some(p => (p[2] ?? 0) >= 2)) {
    const shPts = path.map(p => `${p[0] + 0.6},${p[1] + 0.8}`).join(' ')
    g.append(svg('polyline', { points: shPts, fill: 'none', stroke: '#000000', 'stroke-opacity': 0.55, 'stroke-width': w + 0.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }))
  }

  g.append(svg('polyline', { points: pts, fill: 'none', stroke: '#04060a', 'stroke-width': w + 0.7, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }))

  g.append(svg('polyline', {
    points: pts,
    fill: 'none',
    stroke: border,
    'stroke-opacity': isCave ? 0.45 : isTube ? 0.75 : 0.65,
    'stroke-width': w + 0.24,
    'stroke-linecap': isCave ? 'butt' : 'round',
    'stroke-linejoin': 'round',
    ...(isCave ? { 'stroke-dasharray': '1.2 0.9' } : {}),
  }))

  g.append(svg('polyline', { points: pts, fill: 'none', stroke: surface, 'stroke-width': Math.max(0.4, w - 0.34), 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }))

  for (let i = 1; i < path.length; i++) {
    const [ax, az, ay = 0] = path[i - 1]
    const [bx, bz, by = 0] = path[i]
    const sloped = Math.abs(by - ay) > 0.5
    if (isBridge) {
      appendTicks(g, ax, az, bx, bz, 1.15, r * 0.85, { stroke: '#ead8b6', 'stroke-opacity': sloped ? 0.5 : 0.3, 'stroke-width': 0.22 })
    } else if (isTube) {
      appendTicks(g, ax, az, bx, bz, 2.2, r * 0.85, { stroke: '#b4ccff', 'stroke-opacity': 0.28, 'stroke-width': 0.18 })
    } else if (sloped) {
      appendTicks(g, ax, az, bx, bz, 1.0, r * 0.72, { stroke: '#ffffff', 'stroke-opacity': 0.42, 'stroke-width': 0.22 })
    }
  }

  if (isCave) {
    g.append(svg('polyline', { points: pts, fill: 'none', stroke: '#ffffff', 'stroke-opacity': 0.2, 'stroke-width': 0.22, 'stroke-dasharray': '0.9 1.1' }))
  }
}

function drawRoomInterior(g: SVGGElement, a: Area) {
  if (!a.name) return
  const n = a.name.toLowerCase()
  const cx = a.x + a.w / 2
  const cz = a.z + a.d / 2
  const minR = Math.min(a.w, a.d) / 2
  const c = hex(a.color)

  if (n.includes('helipad')) {
    const r = minR * 0.72
    g.append(
      svg('circle', { cx, cy: cz, r, fill: 'none', stroke: '#ffd166', 'stroke-opacity': 0.55, 'stroke-width': 0.3, 'stroke-dasharray': '1.4 0.8' }),
      svg('path', { d: `M${cx - 1.3},${cz - 1.8} V${cz + 1.8} M${cx + 1.3},${cz - 1.8} V${cz + 1.8} M${cx - 1.3},${cz} H${cx + 1.3}`, fill: 'none', stroke: '#ffd166', 'stroke-opacity': 0.7, 'stroke-width': 0.42 }),
    )
    return
  }

  if (n.includes('launch pad')) {
    g.append(
      svg('circle', { cx, cy: cz - 1, r: minR * 0.58, fill: '#12151e', stroke: '#ffd080', 'stroke-opacity': 0.45, 'stroke-width': 0.28, 'stroke-dasharray': '2 1' }),
      svg('circle', { cx, cy: cz - 1, r: minR * 0.3, fill: 'none', stroke: '#ff6b4a', 'stroke-opacity': 0.45, 'stroke-width': 0.25 }),
    )
    return
  }

  if (n.includes('rocket')) {
    g.append(
      svg('circle', { cx, cy: cz, r: minR * 0.6, fill: '#182234', stroke: '#ffffff', 'stroke-opacity': 0.6, 'stroke-width': 0.28 }),
      svg('path', { d: `M${cx},${cz - minR * 0.75} L${cx + 1.2},${cz + 1} L${cx - 1.2},${cz + 1} Z`, fill: '#e8eef8', 'fill-opacity': 0.45 }),
    )
    return
  }

  if (n.includes('reactor') || n.includes('generator')) {
    g.append(
      svg('circle', { cx, cy: cz, r: minR * 0.5, fill: c, 'fill-opacity': 0.16, stroke: c, 'stroke-opacity': 0.7, 'stroke-width': 0.3 }),
      svg('circle', { cx, cy: cz, r: minR * 0.24, fill: c, 'fill-opacity': 0.55 }),
      svg('line', { x1: cx - minR * 0.7, y1: cz, x2: cx + minR * 0.7, y2: cz, stroke: c, 'stroke-opacity': 0.35, 'stroke-width': 0.2 }),
      svg('line', { x1: cx, y1: cz - minR * 0.7, x2: cx, y2: cz + minR * 0.7, stroke: c, 'stroke-opacity': 0.35, 'stroke-width': 0.2 }),
    )
    return
  }

  if (n.includes('server') || n.includes('lab')) {
    const cols = Math.max(2, Math.floor(a.w / 4))
    for (let i = 0; i < cols; i++) {
      const rx = a.x + 2.2 + (i * (a.w - 4.4)) / Math.max(1, cols - 1) - 0.8
      g.append(svg('rect', { x: rx, y: a.z + 2, width: 1.6, height: a.d - 4, rx: 0.2, fill: c, 'fill-opacity': 0.18, stroke: c, 'stroke-opacity': 0.45, 'stroke-width': 0.18 }))
    }
    return
  }

  if (n.includes('solar')) {
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 3; col++) {
        g.append(svg('rect', {
          x: a.x + 2.5 + col * 6.8,
          y: a.z + 2.5 + row * 5.5,
          width: 4.8,
          height: 3.2,
          fill: '#1a2f52',
          stroke: '#ffd070',
          'stroke-opacity': 0.55,
          'stroke-width': 0.2,
        }))
      }
    }
    return
  }

  if (n.includes('temple')) {
    for (const s of [0.76, 0.52, 0.28]) {
      g.append(svg('rect', {
        x: cx - (a.w * s) / 2,
        y: cz - (a.d * s) / 2,
        width: a.w * s,
        height: a.d * s,
        fill: 'none',
        stroke: '#e0c070',
        'stroke-opacity': 0.45,
        'stroke-width': 0.24,
      }))
    }
    return
  }

  if (n.includes('clinic') || n.includes('medbay')) {
    g.append(svg('path', {
      d: `M${cx - 1.6},${cz - 0.55} H${cx - 0.55} V${cz - 1.6} H${cx + 0.55} V${cz - 0.55} H${cx + 1.6} V${cz + 0.55} H${cx + 0.55} V${cz + 1.6} H${cx - 0.55} V${cz + 0.55} H${cx - 1.6} Z`,
      fill: '#ff7a8a',
      'fill-opacity': 0.32,
    }))
    return
  }

  if (n.includes('market') || n.includes('greenhouse') || n.includes('arcade')) {
    const count = 3
    for (let i = 0; i < count; i++) {
      const bx = a.x + 2.5 + (i * (a.w - 5)) / Math.max(1, count - 1) - 1.4
      g.append(svg('rect', {
        x: bx,
        y: cz - 1.2,
        width: 2.8,
        height: 2.4,
        rx: 0.3,
        fill: n.includes('greenhouse') ? '#3ddc84' : c,
        'fill-opacity': 0.24,
        stroke: n.includes('greenhouse') ? '#3ddc84' : c,
        'stroke-opacity': 0.45,
        'stroke-width': 0.18,
      }))
    }
    return
  }

  if (n.includes('docks') || n.includes('boathouse')) {
    g.append(
      svg('rect', { x: a.x + 2, y: a.z + 2, width: 3.6, height: 1.8, fill: c, 'fill-opacity': 0.25, stroke: c, 'stroke-opacity': 0.5, 'stroke-width': 0.18 }),
      svg('rect', { x: a.x + a.w - 5.6, y: a.z + 2, width: 3.6, height: 1.8, fill: c, 'fill-opacity': 0.25, stroke: c, 'stroke-opacity': 0.5, 'stroke-width': 0.18 }),
    )
    return
  }

  if (n.includes('observatory') || n.includes('radio') || n.includes('comms') || n.includes('security')) {
    for (const s of [0.65, 0.35]) {
      g.append(svg('circle', { cx, cy: cz, r: minR * s, fill: 'none', stroke: c, 'stroke-opacity': 0.42, 'stroke-width': 0.2, 'stroke-dasharray': '1.1 0.8' }))
    }
    return
  }

  if (n.includes('crystal') || n.includes('ice mine')) {
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2 + 0.4
      const px = cx + Math.cos(ang) * minR * 0.45
      const py = cz + Math.sin(ang) * minR * 0.45
      g.append(svg('polygon', { points: `${px},${py - 1.1} ${px + 0.9},${py + 0.7} ${px - 0.9},${py + 0.7}`, fill: '#8ce8ff', 'fill-opacity': 0.35 }))
    }
    return
  }

  if (n.includes('hub') || n.includes('plaza') || n.includes('camp')) {
    for (let i = 0; i < 6; i++) {
      const ang = (i * Math.PI) / 3
      g.append(svg('line', {
        x1: cx + Math.cos(ang) * 2.6,
        y1: cz + Math.sin(ang) * 2.6,
        x2: cx + Math.cos(ang) * minR * 0.8,
        y2: cz + Math.sin(ang) * minR * 0.8,
        stroke: c,
        'stroke-opacity': 0.24,
        'stroke-width': 0.2,
      }))
    }
  }
}

function drawRoom(g: SVGGElement, a: Area) {
  const color = hex(a.color)
  const vacuum = a.zone === 'vacuum' && !!a.name
  const sunken = a.y < 0
  const elevated = !!a.name && a.y >= 2
  const ext = sunken ? 0 : a.y >= 15 ? 3.2 : a.y >= 2 ? 2.0 : vacuum ? 0.6 : 1.0
  const shape = a.oval ? 'auto' : 'crispEdges'

  if (ext > 0.6) {
    g.append(shapeEl(a, { fill: '#000000', 'fill-opacity': 0.6 }, ext * 0.55, ext * 0.95))
  }

  if (ext > 0) {
    g.append(shapeEl(a, {
      fill: vacuum ? '#121620' : shade(a.color, 0.32),
      stroke: vacuum ? '#ffffff' : shade(a.color, 0.5),
      'stroke-opacity': vacuum ? 0.25 : 0.75,
      'stroke-width': 0.25,
    }, 0, ext))
  }

  g.append(
    shapeEl(a, { fill: sunken ? '#060a12' : '#0c1018', 'shape-rendering': shape }),
    shapeEl(a, { fill: color, 'fill-opacity': elevated ? 0.26 : 0.18, 'shape-rendering': shape }),
  )

  if (sunken) {
    g.append(shapeEl(a, { fill: 'none', stroke: '#000000', 'stroke-opacity': 0.7, 'stroke-width': 0.9 }))
  }

  drawRoomInterior(g, a)

  g.append(shapeEl(a, {
    fill: 'none',
    stroke: vacuum ? '#dce6ff' : color,
    'stroke-opacity': vacuum ? 0.6 : elevated ? 0.95 : 0.8,
    'stroke-width': elevated ? 0.48 : 0.38,
    ...(vacuum ? { 'stroke-dasharray': '1.3 0.8' } : {}),
  }))

  if (a.zone === 'lock' && a.name) {
    g.append(shapeEl(a, { fill: 'none', stroke: '#ff9f43', 'stroke-opacity': 0.75, 'stroke-width': 0.22, 'stroke-dasharray': '0.9 0.7' }))
  } else if (elevated && !vacuum) {
    g.append(shapeEl(a, { fill: 'none', stroke: '#ffffff', 'stroke-opacity': 0.35, 'stroke-width': 0.16 }))
  }
}

function drawProps(g: SVGGElement, m: GameMap) {
  for (const st of m.stations) {
    g.append(svg('rect', {
      x: st.x - 0.42, y: st.z - 0.42, width: 0.84, height: 0.84, rx: 0.15,
      fill: '#ffffff', 'fill-opacity': 0.15, stroke: '#ffffff', 'stroke-opacity': 0.38, 'stroke-width': 0.14,
    }))
  }

  for (const v of m.vents) {
    const vg = svg('g', { transform: `translate(${v.x} ${v.z})`, opacity: 0.6, class: 'vent' })
    vg.append(
      svg('rect', { x: -0.6, y: -0.6, width: 1.2, height: 1.2, rx: 0.15, fill: '#080b10', stroke: '#9aa8bd', 'stroke-width': 0.16 }),
      svg('line', { x1: -0.35, y1: -0.2, x2: 0.35, y2: -0.2, stroke: '#9aa8bd', 'stroke-width': 0.14 }),
      svg('line', { x1: -0.35, y1: 0.2, x2: 0.35, y2: 0.2, stroke: '#9aa8bd', 'stroke-width': 0.14 }),
    )
    g.append(vg)
  }

  for (const sc of m.screens) {
    const col = sc.kind === 'cams' ? '#00e5ff' : '#3ddc84'
    g.append(svg('rect', {
      x: sc.x - 0.65, y: sc.z - 0.45, width: 1.3, height: 0.9, rx: 0.15,
      fill: col, 'fill-opacity': 0.28, stroke: col, 'stroke-opacity': 0.85, 'stroke-width': 0.18,
    }))
  }

  if (m.lift) {
    const { x, z, stops } = m.lift
    for (const [sx, sz] of stops) {
      g.append(svg('line', { x1: x, y1: z, x2: sx, y2: sz, stroke: '#9ad8ff', 'stroke-opacity': 0.5, 'stroke-width': 0.2, 'stroke-dasharray': '0.5 0.4' }))
    }
    const lg = svg('g', { transform: `translate(${x} ${z})` })
    lg.append(
      svg('rect', { x: -0.9, y: -0.9, width: 1.8, height: 1.8, fill: '#0c1824', stroke: '#9ad8ff', 'stroke-width': 0.24 }),
      svg('line', { x1: -0.7, y1: -0.7, x2: 0.7, y2: 0.7, stroke: '#9ad8ff', 'stroke-opacity': 0.7, 'stroke-width': 0.16 }),
      svg('line', { x1: 0.7, y1: -0.7, x2: -0.7, y2: 0.7, stroke: '#9ad8ff', 'stroke-opacity': 0.7, 'stroke-width': 0.16 }),
    )
    g.append(lg)
  }

  const sp = svg('g', { transform: `translate(${m.spawn.x} ${m.spawn.z})` })
  sp.append(
    svg('circle', { r: 2.3, fill: 'none', stroke: '#ffffff', 'stroke-opacity': 0.28, 'stroke-width': 0.2, 'stroke-dasharray': '0.6 0.5' }),
    svg('circle', { r: 1.45, fill: '#18202c', stroke: '#f1efe9', 'stroke-opacity': 0.9, 'stroke-width': 0.28 }),
    svg('circle', { r: 0.48, fill: '#8a6bff' }),
  )
  g.append(sp)
}

// The jungle, drawn like a hand-inked tabletop map: stone-walled places on flagstone floors lit by lamps at their walls,
// corridors walled the same way and opening into them, plank walkways on rope rails, stone-rimmed pools, cliffs edged
// with hachures, all on dark moss under the trees.
const INK = '#16120c'
const STONE = '#9a968b', MORTAR = '#4d4a43'
const FLOOR = '#d9c69c', FLOOR_LINE = '#9a8460'
const PLANK = '#8f6438', PLANK_LINE = '#4a2f17'
const ROCK = '#4b4640', ROCK_LINE = '#2a2622'
const POOL = '#3f8d92'

function tabletopDefs(defs: SVGDefsElement, id: number, W: number, D: number, trails: Area[]) {
  // Flagstones, 2 m square, every other one a shade off
  const tiles = tilePat(`tt-tiles-${id}`, FLOOR, '#cfba8e', '#e0cfa8', FLOOR_LINE)
  // Cave floor: dark cobbles
  const cobble = svg('pattern', { id: `tt-cobble-${id}`, width: 3, height: 3, patternUnits: 'userSpaceOnUse' })
  cobble.append(
    svg('rect', { width: 3, height: 3, fill: ROCK }),
    svg('path', { d: 'M0,0 H3 M0,1.5 H3 M1.2,0 V1.5 M2.4,1.5 V3', fill: 'none', stroke: ROCK_LINE, 'stroke-width': 0.14 }),
  )
  // The ground: moss with darker and lighter patches
  const moss = svg('pattern', { id: `tt-moss-${id}`, width: 7, height: 7, patternUnits: 'userSpaceOnUse' })
  moss.append(
    svg('rect', { width: 7, height: 7, fill: ground('jungle') }),
    svg('circle', { cx: 1.6, cy: 2, r: 1.3, fill: '#222d1c' }),
    svg('circle', { cx: 5.2, cy: 5, r: 1.6, fill: '#161e13' }),
    svg('circle', { cx: 5.6, cy: 1.2, r: 0.6, fill: '#26331f' }),
  )
  defs.append(tiles, planks(id), cobble, moss, glow('lamp', '#ffa646', id), glow('crystal', '#7fd8ff', id), doorways(id, W, D, trails))
}

// Square tiles 2 m across, in three tones, lined
function tilePat(id: string, a: string, b: string, c: string, line: string) {
  const p = svg('pattern', { id, width: 4, height: 4, patternUnits: 'userSpaceOnUse' })
  p.append(
    svg('rect', { width: 4, height: 4, fill: a }),
    svg('rect', { x: 2, y: 0, width: 2, height: 2, fill: b }),
    svg('rect', { x: 0, y: 2, width: 2, height: 2, fill: c }),
    svg('path', { d: 'M0,0 H4 M0,2 H4 M0,0 V4 M2,0 V4', fill: 'none', stroke: line, 'stroke-width': 0.12 }),
  )
  return p
}

// Planks, their ends staggered
function planks(id: number) {
  const p = svg('pattern', { id: `tt-planks-${id}`, width: 3, height: 1.6, patternUnits: 'userSpaceOnUse' })
  p.append(
    svg('rect', { width: 3, height: 1.6, fill: PLANK }),
    svg('rect', { x: 0, y: 0.8, width: 3, height: 0.8, fill: '#996d40' }),
    svg('path', { d: 'M0,0 H3 M0,0.8 H3 M1.9,0 V0.8 M0.6,0.8 V1.6', fill: 'none', stroke: PLANK_LINE, 'stroke-width': 0.1 }),
  )
  return p
}

// A light's pool on the floor
function glow(key: string, c: string, id: number) {
  const g = svg('radialGradient', { id: `tt-${key}-${id}` })
  g.append(
    svg('stop', { offset: '0%', 'stop-color': c, 'stop-opacity': 0.7 }),
    svg('stop', { offset: '35%', 'stop-color': c, 'stop-opacity': 0.3 }),
    svg('stop', { offset: '100%', 'stop-color': c, 'stop-opacity': 0 }),
  )
  return g
}

// The doorways: rooms' walls are left out where a corridor's floor crosses them
function doorways(id: number, W: number, D: number, trails: Area[]) {
  const doors = svg('mask', { id: `tt-doors-${id}`, maskUnits: 'userSpaceOnUse', x: -100, y: -100, width: W + 200, height: D + 200 })
  doors.append(svg('rect', { x: -100, y: -100, width: W + 200, height: D + 200, fill: '#ffffff' }))
  for (const a of trails) doors.append(svg('polyline', { points: pts(a), fill: 'none', stroke: '#000000', 'stroke-width': a.r! * 2 - 0.3, 'stroke-linejoin': 'round' }))
  return doors
}

const floorOf = (a: Area, id: number) => `url(#tt-${a.kind === 'bridge' ? 'planks' : a.kind === 'cave' ? 'cobble' : 'tiles'}-${id})`
const pts = (a: Area) => a.path!.map(p => p.slice(0, 2).join(',')).join(' ')

// The walls round a place, a band of ink with stone blocks along it; a deck has a rope rail on posts instead
function ttWall(g: SVGGElement, a: Area) {
  if (a.kind === 'bridge') {
    g.append(
      shapeEl(a, { fill: 'none', stroke: INK, 'stroke-width': 0.75 }),
      shapeEl(a, { fill: 'none', stroke: '#c9a86e', 'stroke-width': 0.35, 'stroke-dasharray': '1.6 0.5' }),
    )
    return
  }
  const rock = a.kind === 'cave'
  g.append(
    shapeEl(a, { fill: 'none', stroke: INK, 'stroke-width': 2 }),
    shapeEl(a, { fill: 'none', stroke: rock ? ROCK_LINE : MORTAR, 'stroke-width': 1.5 }),
    shapeEl(a, { fill: 'none', stroke: rock ? '#6a645b' : STONE, 'stroke-width': 1.25, 'stroke-dasharray': rock ? '0.7 0.35 1.3 0.3' : '1.15 0.22' }),
    shapeEl(a, { fill: 'none', stroke: '#ffffff', 'stroke-opacity': 0.18, 'stroke-width': 0.3, 'stroke-dasharray': rock ? '0.7 0.35 1.3 0.3' : '1.15 0.22' }, -0.25, -0.25),
  )
}

// A corridor: the same walls either side of its floor, treads across it where it climbs; a walkway has planks on a rope rail
function ttTrailWall(g: SVGGElement, a: Area) {
  const w = a.r! * 2
  const p = pts(a)
  const line = (stroke: string, width: number, more: Record<string, string | number> = {}) =>
    svg('polyline', { points: p, fill: 'none', stroke, 'stroke-width': width, 'stroke-linejoin': 'round', 'stroke-linecap': 'butt', ...more })
  if (a.kind === 'bridge') g.append(line(INK, w + 0.7), line('#c9a86e', w + 0.35, { 'stroke-dasharray': '1.6 0.5' }))
  else if (a.kind === 'cave') g.append(line(INK, w + 2), line(ROCK_LINE, w + 1.5), line('#6a645b', w + 1.25, { 'stroke-dasharray': '0.7 0.35 1.3 0.3' }))
  else g.append(line(INK, w + 2), line(MORTAR, w + 1.5), line(STONE, w + 1.25, { 'stroke-dasharray': '1.15 0.22' }))
}

function ttTrailFloor(g: SVGGElement, a: Area, id: number, floor = floorOf(a, id)) {
  const path = a.path!
  const r = a.r!
  g.append(svg('polyline', { points: pts(a), fill: 'none', stroke: floor, 'stroke-width': r * 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'butt' }))
  if (a.kind === 'bridge') {
    for (let i = 1; i < path.length; i++) appendTicks(g, path[i - 1][0], path[i - 1][1], path[i][0], path[i][1], 0.8, r, { stroke: PLANK_LINE, 'stroke-width': 0.12 })
    return
  }
  // Stairs where the floor climbs, as on the reference sheets: treads across, a shadow toward the low end
  for (let i = 1; i < path.length; i++) {
    const [ax, az, ay = 0] = path[i - 1]
    const [bx, bz, by = 0] = path[i]
    if (Math.abs(by - ay) > 0.5) appendTicks(g, ax, az, bx, bz, 0.6, r * 0.95, { stroke: INK, 'stroke-opacity': 0.75, 'stroke-width': 0.16 })
  }
}

// High ground: a darker shelf edged by an inked cliff and the short strokes old maps draw down a slope
function ttLand(g: SVGGElement, a: Area) {
  g.append(
    shapeEl(a, { fill: '#000000', 'fill-opacity': 0.35 }, 0.9, 1.3),
    shapeEl(a, { fill: '#26311f' }),
    shapeEl(a, { fill: 'none', stroke: '#0d110b', 'stroke-width': 1.6, 'stroke-dasharray': '0.16 0.5' }),
    shapeEl(a, { fill: 'none', stroke: INK, 'stroke-width': 0.4 }),
  )
}

function ttWater(g: SVGGElement, a: Area, stone = STONE) {
  if (a.path) {
    const w = a.r! * 2
    const line = (stroke: string, width: number, more: Record<string, string | number> = {}) =>
      svg('polyline', { points: pts(a), fill: 'none', stroke, 'stroke-width': width, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', ...more })
    g.append(line(INK, w + 0.9), line('#4d5a3a', w + 0.55), line(POOL, w), line('#bfeef0', w * 0.22, { 'stroke-opacity': 0.45, 'stroke-dasharray': '1.8 2.2' }))
    return
  }
  // A pool in a ring of stones, ripples on it
  const ring = (s: number, attrs: Record<string, string | number>) =>
    svg('ellipse', { cx: a.x + a.w / 2, cy: a.z + a.d / 2, rx: (a.w / 2) * s, ry: (a.d / 2) * s, ...attrs })
  g.append(
    shapeEl(a, { fill: POOL }),
    ring(0.62, { fill: 'none', stroke: '#bfeef0', 'stroke-opacity': 0.35, 'stroke-width': 0.18 }),
    ring(0.3, { fill: 'none', stroke: '#bfeef0', 'stroke-opacity': 0.3, 'stroke-width': 0.16 }),
    shapeEl(a, { fill: 'none', stroke: INK, 'stroke-width': 1.3 }),
    shapeEl(a, { fill: 'none', stroke: stone, 'stroke-width': 0.95, 'stroke-dasharray': '0.9 0.25' }),
  )
}

// Lamps along a place's walls (crystals in the cave), each a flame in a pool of warm light; on the Moon, cool lamps (grow
// lights in the greenhouse)
const LAMP_CORE: Record<string, string> = { lamp: '#ffe3a3', light: '#eef7ff', grow: '#ffd6f2' }
function ttLamps(g: SVGGElement, a: Area, id: number, light = a.kind === 'cave' ? 'crystal' : 'lamp') {
  const crystal = light === 'crystal'
  const spots: number[][] = []
  if (a.oval) {
    const rx = a.w / 2 - 1.3, rz = a.d / 2 - 1.3
    for (const t of [0.785, 2.356, 3.927, 5.498]) spots.push([a.x + a.w / 2 + Math.cos(t) * rx, a.z + a.d / 2 + Math.sin(t) * rz])
  } else {
    const i = 1.4
    for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]]) spots.push([a.x + i + u * (a.w - 2 * i), a.z + i + v * (a.d - 2 * i)])
    if (a.w > 13) spots.push([a.x + a.w / 2, a.z + i], [a.x + a.w / 2, a.z + a.d - i])
  }
  for (const [x, z] of spots) {
    g.append(svg('circle', { cx: x, cy: z, r: crystal ? 2.4 : 3, fill: `url(#tt-${light}-${id})` }))
    if (crystal) g.append(svg('path', { d: `M${x},${z - 0.6} L${x + 0.35},${z} L${x},${z + 0.6} L${x - 0.35},${z} Z`, fill: '#bfefff', stroke: INK, 'stroke-width': 0.08 }))
    else g.append(svg('circle', { cx: x, cy: z, r: 0.3, fill: LAMP_CORE[light], stroke: INK, 'stroke-width': 0.1 }))
  }
}

// What stands about: a crate at each task, an iron grate over each vent, a desk at each screen, the campfire where you start
function ttProps(g: SVGGElement, m: GameMap, id: number) {
  for (const st of m.stations)
    g.append(
      svg('rect', { x: st.x - 0.55 + 0.25, y: st.z - 0.55 + 0.3, width: 1.1, height: 1.1, fill: '#000000', 'fill-opacity': 0.35 }),
      svg('rect', { x: st.x - 0.55, y: st.z - 0.55, width: 1.1, height: 1.1, fill: '#a0733f', stroke: INK, 'stroke-width': 0.14 }),
      svg('path', { d: `M${st.x - 0.55},${st.z - 0.55} L${st.x + 0.55},${st.z + 0.55} M${st.x + 0.55},${st.z - 0.55} L${st.x - 0.55},${st.z + 0.55}`, stroke: PLANK_LINE, 'stroke-width': 0.1 }),
    )
  for (const v of m.vents) {
    const vg = svg('g', { transform: `translate(${v.x} ${v.z})`, class: 'vent', opacity: 0.85 })
    vg.append(
      svg('rect', { x: -0.65, y: -0.65, width: 1.3, height: 1.3, fill: '#22201d', stroke: INK, 'stroke-width': 0.16 }),
      svg('path', { d: 'M-0.35,-0.6 V0.6 M0,-0.6 V0.6 M0.35,-0.6 V0.6', stroke: '#6e6a62', 'stroke-width': 0.12 }),
    )
    g.append(vg)
  }
  for (const sc of m.screens)
    g.append(svg('rect', { x: sc.x - 0.8, y: sc.z - 0.5, width: 1.6, height: 1, fill: '#7a5230', stroke: INK, 'stroke-width': 0.14 }))

  const { x, z } = m.spawn
  g.append(svg('circle', { cx: x, cy: z, r: 3.4, fill: `url(#tt-lamp-${id})` }))
  for (let i = 0; i < 9; i++) {
    const t = (i / 9) * Math.PI * 2
    g.append(svg('circle', { cx: x + Math.cos(t) * 1.05, cy: z + Math.sin(t) * 1.05, r: 0.32, fill: STONE, stroke: INK, 'stroke-width': 0.1 }))
  }
  g.append(
    svg('circle', { cx: x, cy: z, r: 0.75, fill: '#3a2a1a' }),
    svg('path', { d: `M${x - 0.5},${z + 0.3} L${x + 0.5},${z - 0.3} M${x - 0.5},${z - 0.3} L${x + 0.5},${z + 0.3}`, stroke: '#6b4523', 'stroke-width': 0.2 }),
    svg('circle', { cx: x, cy: z, r: 0.4, fill: '#ffb347' }),
    svg('circle', { cx: x, cy: z, r: 0.18, fill: '#fff0c0' }),
  )
}

function tabletop(s: SVGSVGElement, m: GameMap, id: number, W: number, D: number) {
  const { at } = grid(m)
  const trails = m.areas.filter(a => a.path && a.kind !== 'water')
  const rooms = m.areas.filter(a => !a.path && a.kind !== 'land' && a.kind !== 'water')
  tabletopDefs(s.firstElementChild as SVGDefsElement, id, W, D, trails)

  const ground = svg('g')
  ground.append(svg('rect', { x: 0, y: 0, width: W, height: D, fill: `url(#tt-moss-${id})` }))
  for (const a of [...m.areas].reverse()) if (a.kind === 'land') ttLand(ground, a)
  for (let i = 0; i < 65; i++) {
    const tx = 2 + hash(i * 5 + 1) * (W - 4)
    const tz = 2 + hash(i * 5 + 2) * (D - 4)
    if (at(Math.floor(tx), Math.floor(tz))) continue
    crown(ground, tx, tz, 1.4 + hash(i * 5 + 3) * 2.1, i)
  }
  for (const a of m.areas) if (a.kind === 'water' && a.path) ttWater(ground, a)

  // Everything built casts a shadow down and to the right, longer the higher it stands
  const shadows = svg('g', { fill: '#000000', 'fill-opacity': 0.3 })
  for (const a of rooms) {
    const h = a.y >= 15 ? 3.2 : a.y >= 2 ? 1.9 : 1.1
    shadows.append(shapeEl(a, {}, h * 0.6, h), shapeEl(a, {}, h * 0.3, h * 0.5))
  }

  const halls = svg('g')
  for (const a of trails) ttTrailWall(halls, a)
  for (const a of trails) ttTrailFloor(halls, a, id)

  const floors = svg('g', { class: 'rooms' })
  for (const a of [...rooms].reverse()) {
    floors.append(shapeEl(a, { fill: floorOf(a, id) }), shapeEl(a, { fill: hex(a.color), 'fill-opacity': 0.12 }))
    // The light falls off toward the walls
    floors.append(shapeEl(a, { fill: 'none', stroke: '#000000', 'stroke-opacity': 0.18, 'stroke-width': 3.6 }))
    if (a.name === 'Helipad') {
      const cx = a.x + a.w / 2, cz = a.z + a.d / 2
      floors.append(
        svg('circle', { cx, cy: cz, r: Math.min(a.w, a.d) * 0.33, fill: 'none', stroke: '#f4eedd', 'stroke-opacity': 0.8, 'stroke-width': 0.4 }),
        svg('path', { d: `M${cx - 1.2},${cz - 1.7} V${cz + 1.7} M${cx + 1.2},${cz - 1.7} V${cz + 1.7} M${cx - 1.2},${cz} H${cx + 1.2}`, fill: 'none', stroke: '#f4eedd', 'stroke-opacity': 0.85, 'stroke-width': 0.5 }),
      )
    }
  }
  const walls = svg('g', { mask: `url(#tt-doors-${id})` })
  for (const a of rooms) ttWall(walls, a)
  // A pool comes before the place round it (the waterfall's), so it's drawn over its floor and wall
  for (const a of m.areas) if (a.kind === 'water' && !a.path) ttWater(walls, a)
  const lamps = svg('g')
  for (const a of rooms) if (a.name) ttLamps(lamps, a, id)
  const props = svg('g')
  ttProps(props, m, id)

  s.append(ground, shadows, halls, floors, walls, lamps, props, svg('rect', { x: 0, y: 0, width: W, height: D, fill: `url(#mm-vig-${id})`, 'pointer-events': 'none', class: 'vig' }))
}

// The Moon base, drawn the same way: modules walled in hull plates on riveted deck, glass tunnels ribbed between them,
// airlocks striped for danger, and outside, grey regolith pocked with craters, the launch pad's concrete with the ship
// on it, rows of solar panels, the observatory's dome up on its mesa and the ice mine down in its crater.
const MINK = '#0b0d12'
const HULL = '#c3cbd6', HULL_SEAM = '#394150'
const DECK_SEAM = '#6b7482'
const GLASS = '#a9d4ee', GLASS_EDGE = '#5d89a8'
const DUST = '#46474c'

function lunarDefs(defs: SVGDefsElement, id: number, W: number, D: number, trails: Area[]) {
  // Deck plates, 2 m square, riveted at the corners
  const deck = svg('pattern', { id: `mn-deck-${id}`, width: 4, height: 4, patternUnits: 'userSpaceOnUse' })
  deck.append(
    svg('rect', { width: 4, height: 4, fill: '#aab3bf' }),
    svg('rect', { x: 2, y: 0, width: 2, height: 2, fill: '#a1aab7' }),
    svg('rect', { x: 0, y: 2, width: 2, height: 2, fill: '#b3bbc6' }),
    svg('path', { d: 'M0,0 H4 M0,2 H4 M0,0 V4 M2,0 V4', fill: 'none', stroke: DECK_SEAM, 'stroke-width': 0.1 }),
  )
  for (const x of [0.3, 1.7, 2.3, 3.7]) for (const z of [0.3, 1.7, 2.3, 3.7]) deck.append(svg('circle', { cx: x, cy: z, r: 0.08, fill: DECK_SEAM }))
  // Concrete slabs, stained
  const slab = svg('pattern', { id: `mn-slab-${id}`, width: 5, height: 5, patternUnits: 'userSpaceOnUse' })
  slab.append(
    svg('rect', { width: 5, height: 5, fill: '#7d7f84' }),
    svg('circle', { cx: 3.4, cy: 1.4, r: 0.9, fill: '#74767b' }),
    svg('path', { d: 'M0,0 H5 M0,0 V5', fill: 'none', stroke: '#55575c', 'stroke-width': 0.12 }),
  )
  // The regolith, pocked with little craters
  const dust = svg('pattern', { id: `mn-dust-${id}`, width: 9, height: 9, patternUnits: 'userSpaceOnUse' })
  dust.append(
    svg('rect', { width: 9, height: 9, fill: ground('moon') }),
    svg('circle', { cx: 2, cy: 2.4, r: 1.6, fill: '#2f3035' }),
    svg('circle', { cx: 6.6, cy: 6.4, r: 0.55, fill: '#202125' }),
    svg('circle', { cx: 6.75, cy: 6.55, r: 0.42, fill: '#2e2f34' }),
    svg('circle', { cx: 7.2, cy: 1.6, r: 0.3, fill: '#202125' }),
    svg('circle', { cx: 2.6, cy: 7.4, r: 0.2, fill: '#3a3b40' }),
  )
  // Solar panels in rows, their cells lined
  const solar = svg('pattern', { id: `mn-solar-${id}`, width: 6, height: 3.2, patternUnits: 'userSpaceOnUse' })
  solar.append(
    svg('rect', { width: 6, height: 3.2, fill: '#3c3d42' }),
    svg('rect', { x: 0.55, y: 0.6, width: 5.2, height: 2.2, fill: '#000000', 'fill-opacity': 0.35 }),
    svg('rect', { x: 0.4, y: 0.4, width: 5.2, height: 2.2, fill: '#1f3a6e', stroke: MINK, 'stroke-width': 0.1 }),
    svg('path', { d: 'M1.05,0.4 V2.6 M1.7,0.4 V2.6 M2.35,0.4 V2.6 M3,0.4 V2.6 M3.65,0.4 V2.6 M4.3,0.4 V2.6 M4.95,0.4 V2.6 M0.4,1.5 H5.6', stroke: '#3f63a8', 'stroke-width': 0.06 }),
    svg('rect', { x: 0.6, y: 0.55, width: 1.6, height: 0.5, fill: '#ffffff', 'fill-opacity': 0.12 }),
  )
  // Hazard stripes, round an airlock's floor
  const hazard = svg('pattern', { id: `mn-hazard-${id}`, width: 1.2, height: 1.2, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' })
  hazard.append(svg('rect', { width: 1.2, height: 1.2, fill: '#e8b830' }), svg('rect', { width: 0.6, height: 1.2, fill: '#1a1a1a' }))
  // Blast scorch under the ship
  const scorch = svg('radialGradient', { id: `mn-scorch-${id}` })
  scorch.append(svg('stop', { offset: '0%', 'stop-color': '#000000', 'stop-opacity': 0.55 }), svg('stop', { offset: '100%', 'stop-color': '#000000', 'stop-opacity': 0 }))
  defs.append(deck, slab, dust, solar, hazard, scorch, glow('light', '#7cc4ff', id), glow('grow', '#ff7ad0', id), glow('core', '#58b8ff', id), doorways(id, W, D, trails))
}

// A crater: a dark bowl, its sunward wall in shadow, an inked rim
function crater(g: SVGGElement, x: number, z: number, r: number) {
  g.append(
    svg('circle', { cx: x, cy: z, r: r + 0.35, fill: '#36373c' }),
    svg('circle', { cx: x, cy: z, r, fill: '#1b1c20', stroke: MINK, 'stroke-width': 0.18 }),
    svg('circle', { cx: x + r * 0.2, cy: z + r * 0.22, r: r * 0.78, fill: '#2a2b30' }),
  )
}

// A module's walls: a band of ink with hull plates along it, seamed
function mnWall(g: SVGGElement, a: Area) {
  g.append(
    shapeEl(a, { fill: 'none', stroke: MINK, 'stroke-width': 2 }),
    shapeEl(a, { fill: 'none', stroke: HULL_SEAM, 'stroke-width': 1.5 }),
    shapeEl(a, { fill: 'none', stroke: HULL, 'stroke-width': 1.25, 'stroke-dasharray': '2.2 0.2' }),
    shapeEl(a, { fill: 'none', stroke: '#ffffff', 'stroke-opacity': 0.3, 'stroke-width': 0.3, 'stroke-dasharray': '2.2 0.2' }, -0.25, -0.25),
  )
}

// A glass tunnel: thin glass walls either side of its deck, ribs across it; a track out on the regolith: trodden dust
// between faint edges, boot prints down it, treads where it climbs
function mnTrailWall(g: SVGGElement, a: Area) {
  if (a.zone === 'vacuum') return
  const w = a.r! * 2
  const line = (stroke: string, width: number) => svg('polyline', { points: pts(a), fill: 'none', stroke, 'stroke-width': width, 'stroke-linejoin': 'round', 'stroke-linecap': 'butt' })
  g.append(line(MINK, w + 1.2), line(GLASS_EDGE, w + 0.95), line(GLASS, w + 0.7))
}

function mnTrailFloor(g: SVGGElement, a: Area, id: number) {
  const path = a.path!
  const r = a.r!
  const p = pts(a)
  if (a.zone === 'vacuum') {
    g.append(
      svg('polyline', { points: p, fill: 'none', stroke: '#1f2024', 'stroke-width': r * 2 + 0.3, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }),
      svg('polyline', { points: p, fill: 'none', stroke: DUST, 'stroke-width': r * 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }),
      svg('polyline', { points: p, fill: 'none', stroke: '#5c5d63', 'stroke-width': r * 0.5, 'stroke-dasharray': '0.35 0.55', 'stroke-linejoin': 'round' }),
    )
    for (let i = 1; i < path.length; i++) {
      const [ax, az, ay = 0] = path[i - 1]
      const [bx, bz, by = 0] = path[i]
      if (Math.abs(by - ay) > 0.5) appendTicks(g, ax, az, bx, bz, 0.7, r * 0.95, { stroke: MINK, 'stroke-opacity': 0.6, 'stroke-width': 0.14 })
    }
    return
  }
  g.append(svg('polyline', { points: p, fill: 'none', stroke: `url(#mn-deck-${id})`, 'stroke-width': r * 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'butt' }))
  for (let i = 1; i < path.length; i++) appendTicks(g, path[i - 1][0], path[i - 1][1], path[i][0], path[i][1], 1.8, r, { stroke: GLASS_EDGE, 'stroke-width': 0.2 })
}

// High ground (the observatory's mesa, the ship's launch mount): a shelf edged by an inked cliff and its hachures
function mnLand(g: SVGGElement, a: Area) {
  g.append(
    shapeEl(a, { fill: '#000000', 'fill-opacity': 0.35 }, 0.9, 1.3),
    shapeEl(a, { fill: '#3a3b40' }),
    shapeEl(a, { fill: 'none', stroke: '#16171b', 'stroke-width': 1.6, 'stroke-dasharray': '0.16 0.5' }),
    shapeEl(a, { fill: 'none', stroke: MINK, 'stroke-width': 0.4 }),
  )
}

// Out on the surface, places have no walls: the launch pad's concrete, the solar farm, the observatory's pad and dome,
// the ice mine sunk in its crater with ice showing through
function mnOutside(g: SVGGElement, a: Area, id: number) {
  const cx = a.x + a.w / 2, cz = a.z + a.d / 2
  if (a.y < 0) {
    g.append(shapeEl(a, { fill: '#1a2229' }))
    for (let i = 0; i < 9; i++) {
      const t = hash(i * 3 + 501) * Math.PI * 2, f = Math.sqrt(hash(i * 3 + 502)) * 0.7
      g.append(svg('ellipse', { cx: cx + Math.cos(t) * f * a.w / 2, cy: cz + Math.sin(t) * f * a.d / 2, rx: 0.8 + hash(i * 3 + 503) * 1.3, ry: 0.6 + hash(i * 3 + 504) * 0.8, fill: '#a8dcef', 'fill-opacity': 0.75, stroke: MINK, 'stroke-width': 0.1 }))
    }
    g.append(
      shapeEl(a, { fill: 'none', stroke: '#000000', 'stroke-opacity': 0.45, 'stroke-width': 3 }),
      shapeEl(a, { fill: 'none', stroke: '#5a5b60', 'stroke-width': 1.6, 'stroke-dasharray': '0.16 0.5' }),
      shapeEl(a, { fill: 'none', stroke: MINK, 'stroke-width': 0.4 }),
    )
    return
  }
  g.append(shapeEl(a, { fill: `url(#mn-${a.name === 'Solar Farm' ? 'solar' : 'slab'}-${id})` }), shapeEl(a, { fill: hex(a.color), 'fill-opacity': 0.06 }))
  if (a.name === 'Launch Pad') {
    g.append(svg('circle', { cx, cy: cz - 2, r: 10, fill: `url(#mn-scorch-${id})` }))
    g.append(svg('circle', { cx, cy: cz - 2, r: 8.2, fill: 'none', stroke: '#e8b830', 'stroke-opacity': 0.8, 'stroke-width': 0.35, 'stroke-dasharray': '1.4 0.8' }))
  }
  if (a.name === 'Observatory') {
    const r = Math.min(a.w, a.d) * 0.3
    g.append(
      svg('circle', { cx: cx + 0.5, cy: cz + 0.7, r, fill: '#000000', 'fill-opacity': 0.35 }),
      svg('circle', { cx, cy: cz, r, fill: '#d5dbe4', stroke: MINK, 'stroke-width': 0.25 }),
      svg('circle', { cx: cx - r * 0.25, cy: cz - r * 0.25, r: r * 0.45, fill: '#ffffff', 'fill-opacity': 0.4 }),
      svg('rect', { x: cx - 0.4, y: cz - r, width: 0.8, height: r, fill: '#1a1d24' }),
    )
  }
  g.append(shapeEl(a, { fill: 'none', stroke: MINK, 'stroke-width': 0.4 }))
}

// The ship on its pad, seen from above: a long shadow, four fins, the hull, the red nose
function mnRocket(g: SVGGElement, a: Area) {
  const cx = a.x + a.w / 2, cz = a.z + a.d / 2, r = a.w / 2
  g.append(svg('rect', { x: cx, y: cz - r * 0.75, width: 16, height: r * 1.5, fill: '#000000', 'fill-opacity': 0.3, transform: `rotate(55 ${cx} ${cz})` }))
  for (const t of [45, 135, 225, 315]) {
    const k = (t * Math.PI) / 180, s = 0.32
    const p = (d: number, o: number) => `${(cx + Math.cos(k + o) * d).toFixed(2)},${(cz + Math.sin(k + o) * d).toFixed(2)}`
    g.append(svg('polygon', { points: `${p(r * 0.8, -s)} ${p(r * 1.55, 0)} ${p(r * 0.8, s)}`, fill: '#9aa3b0', stroke: MINK, 'stroke-width': 0.2 }))
  }
  g.append(
    svg('circle', { cx, cy: cz, r, fill: '#e9edf3', stroke: MINK, 'stroke-width': 0.3 }),
    svg('circle', { cx, cy: cz, r: r * 0.7, fill: 'none', stroke: '#b9c1cd', 'stroke-width': 0.25 }),
    svg('circle', { cx, cy: cz, r: r * 0.4, fill: '#d23b3b', stroke: MINK, 'stroke-width': 0.2 }),
    svg('circle', { cx: cx - r * 0.12, cy: cz - r * 0.12, r: r * 0.14, fill: '#ffffff', 'fill-opacity': 0.55 }),
  )
}

// What stands about inside: a console at each task, a grate over each vent, a monitor desk at each screen, the round
// table where you start, the glass lift up the ship
function mnProps(g: SVGGElement, m: GameMap, id: number) {
  for (const st of m.stations)
    g.append(
      svg('rect', { x: st.x - 0.55 + 0.25, y: st.z - 0.55 + 0.3, width: 1.1, height: 1.1, fill: '#000000', 'fill-opacity': 0.35 }),
      svg('rect', { x: st.x - 0.55, y: st.z - 0.55, width: 1.1, height: 1.1, rx: 0.12, fill: '#5b6472', stroke: MINK, 'stroke-width': 0.14 }),
      svg('rect', { x: st.x - 0.35, y: st.z - 0.35, width: 0.7, height: 0.4, fill: '#7fe0ff', 'fill-opacity': 0.85 }),
    )
  for (const v of m.vents) {
    const vg = svg('g', { transform: `translate(${v.x} ${v.z})`, class: 'vent', opacity: 0.85 })
    vg.append(
      svg('rect', { x: -0.65, y: -0.65, width: 1.3, height: 1.3, fill: '#22252b', stroke: MINK, 'stroke-width': 0.16 }),
      svg('path', { d: 'M-0.35,-0.6 V0.6 M0,-0.6 V0.6 M0.35,-0.6 V0.6', stroke: '#7a828e', 'stroke-width': 0.12 }),
    )
    g.append(vg)
  }
  for (const sc of m.screens)
    g.append(
      svg('rect', { x: sc.x - 0.8, y: sc.z - 0.5, width: 1.6, height: 1, fill: '#2a3240', stroke: MINK, 'stroke-width': 0.14 }),
      svg('rect', { x: sc.x - 0.6, y: sc.z - 0.32, width: 1.2, height: 0.5, fill: sc.kind === 'cams' ? '#00e5ff' : '#3ddc84', 'fill-opacity': 0.8 }),
    )
  if (m.lift) {
    const { x, z } = m.lift
    g.append(
      svg('rect', { x: x - 0.9, y: z - 0.9, width: 1.8, height: 1.8, fill: GLASS, 'fill-opacity': 0.5, stroke: MINK, 'stroke-width': 0.2 }),
      svg('path', { d: `M${x - 0.7},${z - 0.7} L${x + 0.7},${z + 0.7} M${x + 0.7},${z - 0.7} L${x - 0.7},${z + 0.7}`, stroke: GLASS_EDGE, 'stroke-width': 0.14 }),
    )
  }
  const { x, z } = m.spawn
  g.append(
    svg('circle', { cx: x, cy: z, r: 4, fill: `url(#tt-light-${id})` }),
    svg('circle', { cx: x + 0.3, cy: z + 0.4, r: 2.3, fill: '#000000', 'fill-opacity': 0.3 }),
    svg('circle', { cx: x, cy: z, r: 2.3, fill: '#cfd6e0', stroke: MINK, 'stroke-width': 0.2 }),
    svg('circle', { cx: x, cy: z, r: 1.5, fill: 'none', stroke: '#8a93a0', 'stroke-width': 0.15 }),
    svg('circle', { cx: x, cy: z, r: 0.5, fill: '#8a6bff' }),
  )
}

function lunar(s: SVGSVGElement, m: GameMap, id: number, W: number, D: number) {
  const { at } = grid(m)
  const trails = m.areas.filter(a => a.path)
  const rocket = m.areas.find(a => a.name === 'Rocket')
  const rooms = m.areas.filter(a => !a.path && !a.kind && !a.zone)
  const locks = m.areas.filter(a => !a.path && a.zone === 'lock' && a !== rocket)
  lunarDefs(s.firstElementChild as SVGDefsElement, id, W, D, trails)

  // The surface, and what's on it: the list's later areas lie under its earlier ones
  const surface = svg('g')
  surface.append(svg('rect', { x: 0, y: 0, width: W, height: D, fill: `url(#mn-dust-${id})` }))
  for (let i = 0; i < 26; i++) {
    const x = 3 + hash(i * 11 + 1) * (W - 6)
    const z = 3 + hash(i * 11 + 2) * (D - 6)
    if (at(Math.floor(x), Math.floor(z))) continue
    crater(surface, x, z, 1.2 + hash(i * 11 + 3) * 2.6)
  }
  for (const a of [...m.areas].reverse()) {
    if (a.kind === 'land') mnLand(surface, a)
    else if (a.zone === 'vacuum' && !a.path) mnOutside(surface, a, id)
  }
  if (rocket) mnRocket(surface, rocket)

  // The modules cast their shadows down and to the right
  const shadows = svg('g', { fill: '#000000', 'fill-opacity': 0.3 })
  for (const a of [...rooms, ...locks]) shadows.append(shapeEl(a, {}, 0.66, 1.1), shapeEl(a, {}, 0.33, 0.55))

  const halls = svg('g')
  for (const a of trails) mnTrailWall(halls, a)
  for (const a of trails) mnTrailFloor(halls, a, id)

  const floors = svg('g', { class: 'rooms' })
  for (const a of [...rooms, ...locks].reverse()) {
    floors.append(shapeEl(a, { fill: `url(#mn-deck-${id})` }), shapeEl(a, { fill: hex(a.color), 'fill-opacity': 0.16 }))
    floors.append(shapeEl(a, { fill: 'none', stroke: '#000000', 'stroke-opacity': 0.18, 'stroke-width': 3.6 }))
    if (a.zone === 'lock') floors.append(svg('rect', { x: a.x + 1.45, y: a.z + 1.45, width: a.w - 2.9, height: a.d - 2.9, fill: 'none', stroke: `url(#mn-hazard-${id})`, 'stroke-width': 0.7 }))
    const cx = a.x + a.w / 2, cz = a.z + a.d / 2
    // The greenhouse's planters in rows, the reactor's glowing core
    if (a.name === 'Greenhouse')
      for (let dz = -4.4; dz <= 4.5; dz += 2.2) {
        const hw = (a.w / 2) * Math.sqrt(1 - (dz / (a.d / 2)) ** 2) - 2.6
        if (hw > 1) floors.append(svg('rect', { x: cx - hw, y: cz + dz - 0.5, width: 2 * hw, height: 1, rx: 0.2, fill: '#3f7a34', stroke: MINK, 'stroke-width': 0.12, 'stroke-dasharray': '0.5 0.15' }))
      }
    if (a.name === 'Reactor')
      floors.append(
        svg('circle', { cx, cy: cz, r: 4.5, fill: `url(#tt-core-${id})` }),
        svg('circle', { cx, cy: cz, r: 1.8, fill: '#1d2a3a', stroke: MINK, 'stroke-width': 0.2 }),
        svg('circle', { cx, cy: cz, r: 1.1, fill: '#58b8ff', stroke: '#bfe6ff', 'stroke-width': 0.2 }),
      )
  }
  const walls = svg('g', { mask: `url(#tt-doors-${id})` })
  for (const a of [...rooms, ...locks]) mnWall(walls, a)
  const lamps = svg('g')
  for (const a of rooms) if (a.name) ttLamps(lamps, a, id, a.name === 'Greenhouse' ? 'grow' : 'light')
  const props = svg('g')
  mnProps(props, m, id)

  s.append(surface, shadows, halls, floors, walls, lamps, props, svg('rect', { x: 0, y: 0, width: W, height: D, fill: `url(#mm-vig-${id})`, 'pointer-events': 'none', class: 'vig' }))
}

// Giza at dusk, drawn the same way: wind-rippled sand with the Nile along the north and palms on its bank, the Great
// Pyramid seen from above with its chambers and passages cut open inside it, the Sphinx lying south of its court, the
// queens' pyramids, the obelisks at the temple door. Sandstone walls round the tombs and under the temple's roof, a low
// mud-brick kerb round everything out in the open, a timber rail round the jetty.
const SAND = '#8f7049'
const SANDSTONE = '#c2a070', SAND_MORTAR = '#6a4e2e'
const BRICK = '#9a6a42', BRICK_MORTAR = '#4e321c'
const LION = '#c8a878', LION_LINE = '#9a7a50'
const GOLD = '#e8c050'

// Rough ground: a base with blotches a shade either way
function roughPat(id: string, base: string, dark: string, light: string, n = 6) {
  const p = svg('pattern', { id, width: n, height: n, patternUnits: 'userSpaceOnUse' })
  p.append(
    svg('rect', { width: n, height: n, fill: base }),
    svg('circle', { cx: n * 0.25, cy: n * 0.3, r: n * 0.18, fill: dark }),
    svg('circle', { cx: n * 0.72, cy: n * 0.7, r: n * 0.13, fill: light }),
    svg('circle', { cx: n * 0.8, cy: n * 0.18, r: n * 0.06, fill: dark }),
  )
  return p
}

function gizaDefs(defs: SVGDefsElement, id: number, W: number, D: number, trails: Area[]) {
  // The sand, rippled by the wind
  const sand = svg('pattern', { id: `ds-sand-${id}`, width: 12, height: 5, patternUnits: 'userSpaceOnUse' })
  sand.append(
    svg('rect', { width: 12, height: 5, fill: SAND }),
    svg('path', { d: 'M0,1.4 Q3,0.7 6,1.4 T12,1.4 M-3,3.9 Q0,3.2 3,3.9 T9,3.9 T15,3.9', fill: 'none', stroke: '#7d603d', 'stroke-width': 0.16 }),
    svg('path', { d: 'M0,1.65 Q3,0.95 6,1.65 T12,1.65 M-3,4.15 Q0,3.45 3,4.15 T9,4.15 T15,4.15', fill: 'none', stroke: '#a0815a', 'stroke-width': 0.1 }),
  )
  // The Nile, glinting
  const ripple = svg('pattern', { id: `ds-ripple-${id}`, width: 9, height: 3, patternUnits: 'userSpaceOnUse' })
  ripple.append(
    svg('rect', { width: 9, height: 3, fill: '#2b6475' }),
    svg('path', { d: 'M1,1 h2.6 M5.5,2.4 h2.2', stroke: '#8cc4cc', 'stroke-opacity': 0.4, 'stroke-width': 0.14, 'stroke-linecap': 'round' }),
  )
  defs.append(
    sand, ripple, planks(id),
    tilePat(`ds-slabs-${id}`, '#cdb58c', '#c4ab80', '#d6c098', '#7a6448'),
    tilePat(`ds-tomb-${id}`, '#a88a62', '#9e8058', '#b2946a', '#4a3a28'),
    tilePat(`ds-terra-${id}`, '#9a6444', '#8e5a3c', '#a46c4a', '#4a2c1c'),
    tilePat(`ds-granite-${id}`, '#6a5a60', '#625258', '#74646a', '#2a2028'),
    tilePat(`ds-gold-${id}`, '#a88440', '#9e7a38', '#b48e48', '#4a3818'),
    roughPat(`ds-rock-${id}`, '#6e6050', '#625546', '#7a6c5a'),
    roughPat(`ds-dirt-${id}`, '#8a6a48', '#7c5e3e', '#987854'),
    roughPat(`ds-packed-${id}`, '#b48c5c', '#a88052', '#c09a68', 5),
    glow('lamp', '#ffa646', id), doorways(id, W, D, trails),
  )
}

// The floors, as in the game: slabs on the paths, the causeway and the temple, worn stone in the tombs, planks on the
// jetty and the scaffold
const GIZA_FLOOR: Record<string, string> = { Dock: 'tt-planks', 'Dig Office': 'tt-planks', 'Pump House': 'ds-terra', "King's Chamber": 'ds-granite', Treasury: 'ds-gold', Catacombs: 'ds-rock', 'Dig Site': 'ds-dirt', Oasis: 'ds-packed' }
const gizaFloor = (a: Area, id: number) => `url(#${GIZA_FLOOR[a.name] ?? (a.kind === 'bridge' ? 'tt-planks' : a.kind === 'cave' ? 'ds-tomb' : 'ds-slabs')}-${id})`

const band = (draw: (stroke: string, width: number, more?: Record<string, string | number>) => SVGElement, w: number, kind: Area['kind']) =>
  kind === 'bridge' ? [draw(INK, w + 0.75), draw('#c9a86e', w + 0.35, { 'stroke-dasharray': '1.6 0.5' })]
  : kind === 'cave' ? [draw(INK, w + 2), draw(SAND_MORTAR, w + 1.5), draw(SANDSTONE, w + 1.25, { 'stroke-dasharray': '1.15 0.22' })]
  : [draw(INK, w + 1.2), draw(BRICK_MORTAR, w + 0.9), draw(BRICK, w + 0.75, { 'stroke-dasharray': '0.7 0.12' })]

function gizaWall(g: SVGGElement, a: Area) {
  g.append(...band((stroke, width, more = {}) => shapeEl(a, { fill: 'none', stroke, 'stroke-width': width, ...more }), 0, a.name === 'Dock' ? 'bridge' : a.kind))
  if (a.kind === 'cave') g.append(shapeEl(a, { fill: 'none', stroke: '#ffffff', 'stroke-opacity': 0.18, 'stroke-width': 0.3, 'stroke-dasharray': '1.15 0.22' }, -0.25, -0.25))
}

function gizaTrailWall(g: SVGGElement, a: Area) {
  g.append(...band((stroke, width, more = {}) => svg('polyline', { points: pts(a), fill: 'none', stroke, 'stroke-width': width, 'stroke-linejoin': 'round', 'stroke-linecap': 'butt', ...more }), a.r! * 2, a.kind))
}

// A pyramid from above, lit low from the west: four faces with courses stepping up them, the ridges inked, a gilded cap
// (the queens': their tops fallen in, flat)
function pyramid(g: SVGGElement, x: number, z: number, r: number, cap: boolean) {
  const lid = cap ? 0 : r * 0.2
  const c = (sx: number, sz: number, k = r) => `${(x + sx * k).toFixed(2)},${(z + sz * k).toFixed(2)}`
  g.append(svg('polygon', { points: `${c(1, -1)} ${c(1.1, 1.16)} ${c(-1, 1)}`, fill: '#000000', 'fill-opacity': 0.35 }))
  const faces: [number[], number[], string][] = [[[-1, -1], [1, -1], '#ccad74'], [[1, -1], [1, 1], '#957548'], [[1, 1], [-1, 1], '#a98b58'], [[-1, 1], [-1, -1], '#e0c38c']]
  for (const [[ax, az], [bx, bz], fill] of faces) g.append(svg('polygon', { points: `${c(ax, az)} ${c(bx, bz)} ${c(bx, bz, lid)} ${c(ax, az, lid)}`, fill }))
  for (let k = r - 1.6; k > lid + 0.3; k -= 1.6) g.append(svg('rect', { x: x - k, y: z - k, width: 2 * k, height: 2 * k, fill: 'none', stroke: '#4a3820', 'stroke-opacity': 0.3, 'stroke-width': 0.09 }))
  g.append(svg('path', { d: `M${c(-1, -1)} L${c(-1, -1, lid)} M${c(1, -1)} L${c(1, -1, lid)} M${c(1, 1)} L${c(1, 1, lid)} M${c(-1, 1)} L${c(-1, 1, lid)}`, stroke: INK, 'stroke-width': 0.22 }))
  g.append(svg('rect', { x: x - r, y: z - r, width: 2 * r, height: 2 * r, fill: 'none', stroke: INK, 'stroke-width': 0.4 }))
  if (cap) g.append(svg('rect', { x: x - 1.5, y: z - 1.5, width: 3, height: 3, fill: GOLD, stroke: INK, 'stroke-width': 0.15 }), svg('path', { d: `M${c(-1, -1, 1.5)} L${c(1, 1, 1.5)} M${c(1, -1, 1.5)} L${c(-1, 1, 1.5)}`, stroke: '#a8801c', 'stroke-width': 0.12 }))
  else g.append(svg('rect', { x: x - lid, y: z - lid, width: 2 * lid, height: 2 * lid, fill: '#bfa06e', stroke: INK, 'stroke-width': 0.2 }))
}

// The Sphinx from above, head to the north: forepaws reaching out either side of its court, the headcloth striped, a
// long back, haunches and hind paws along its flanks, the tail curled round
function sphinx(g: SVGGElement) {
  const cx = 58.5
  const shape = () => {
    const s: SVGElement[] = [svg('ellipse', { cx, cy: 59.5, rx: 4.6, ry: 7.6 }), svg('ellipse', { cx, cy: 65.8, rx: 4.6, ry: 3.3 }), svg('ellipse', { cx, cy: 52.4, rx: 5.2, ry: 2.4 })]
    for (const k of [-1, 1])
      s.push(
        svg('rect', { x: cx + k * 5.75 - 1.2, y: 42.6, width: 2.4, height: 10, rx: 1.1 }),
        svg('ellipse', { cx: cx + k * 4.3, cy: 63, rx: 1.6, ry: 3.4 }),
        svg('rect', { x: cx + k * 5 - 0.75, y: 56.4, width: 1.5, height: 5.4, rx: 0.7 }),
      )
    return s
  }
  const tail = (stroke: string, w: number) => svg('path', { d: `M${cx + 2.5},68.8 Q${cx + 6.4},66.8 ${cx + 5.9},61.5`, fill: 'none', stroke, 'stroke-width': w, 'stroke-linecap': 'round' })
  // its shadow, then the whole outline inked, then the stone over it: one outline round the lot
  const shadow = svg('g', { transform: 'translate(0.8 1.2)', fill: '#000000', 'fill-opacity': 0.3 })
  shadow.append(...shape())
  const outline = svg('g', { fill: INK, stroke: INK, 'stroke-width': 0.45 })
  outline.append(...shape())
  const stone = svg('g', { fill: LION })
  stone.append(...shape())
  g.append(shadow, tail(INK, 0.7), tail(LION, 0.4), outline, stone)
  // the strata across its back, the toes, the head under its striped headcloth, the cobra on the brow
  let d = ''
  for (const z of [55.5, 58.5, 61.5, 64.5]) d += `M${cx - 3.4},${z} H${cx + 3.4}`
  for (let x = cx - 2.25; x <= cx + 2.3; x += 0.75) d += `M${x.toFixed(2)},50.7 V54`
  g.append(svg('path', { d, stroke: LION_LINE, 'stroke-width': 0.14 }))
  for (const k of [-1, 1]) for (const t of [-0.8, -0.27, 0.27, 0.8]) g.append(svg('circle', { cx: cx + k * 5.75 + t, cy: 43, r: 0.3, fill: '#d4b484', stroke: INK, 'stroke-width': 0.08 }))
  g.append(
    svg('rect', { x: cx - 3.1, y: 50.1, width: 6.2, height: 4.4, rx: 1.3, fill: 'none', stroke: INK, 'stroke-width': 0.2 }),
    svg('rect', { x: cx - 1.9, y: 49.2, width: 3.8, height: 1.3, rx: 0.4, fill: '#d4b484', stroke: INK, 'stroke-width': 0.15 }),
    svg('circle', { cx, cy: 49.4, r: 0.22, fill: GOLD, stroke: INK, 'stroke-width': 0.06 }),
  )
}

// A date palm from above: its shadow, the fronds fanned round a dark heart
function palm(g: SVGGElement, x: number, z: number, r: number, i: number) {
  g.append(svg('circle', { cx: x + 0.8, cy: z + 1.1, r: r * 0.8, fill: '#000000', 'fill-opacity': 0.3 }))
  const turn = hash(i * 3 + 7) * Math.PI
  let d = ''
  for (let k = 0; k < 8; k++) {
    const t = turn + (k / 8) * Math.PI * 2, l = r * (k % 2 ? 0.8 : 1)
    const f = (u: number, v: number) => `${(x + Math.cos(t) * u - Math.sin(t) * v).toFixed(2)},${(z + Math.sin(t) * u + Math.cos(t) * v).toFixed(2)}`
    d += `M${f(0, 0)} Q${f(l * 0.5, l * 0.22)} ${f(l, 0)} Q${f(l * 0.5, -l * 0.22)} ${f(0, 0)}Z`
  }
  g.append(
    svg('path', { d, fill: hash(i * 3 + 8) > 0.5 ? '#4f6a2c' : '#5b7632', stroke: INK, 'stroke-width': 0.1 }),
    svg('circle', { cx: x, cy: z, r: r * 0.16, fill: '#6a4a28', stroke: INK, 'stroke-width': 0.08 }),
  )
}

// Where the palms stand (round the oasis, along the river bank, in groves) and the dunes lie, on open sand: the round
// minimap's outskirts draw the ones past the plan's edge
function gizaScatter(m: GameMap, W: number, D: number) {
  const { cell } = grid(m)
  const open = (x: number, z: number, r: number) => {
    if (z < 3.6 + r * 0.4) return false // the river
    for (let j = Math.floor(z - r); j <= z + r; j++) for (let i = Math.floor(x - r); i <= x + r; i++) if (cell(i, j)) return false
    return true
  }
  const palms: number[][] = []
  for (let k = 0; k < 14; k++) {
    const t = (k / 14) * Math.PI * 2 + hash(k + 40) * 0.3
    palms.push([62 + Math.cos(t) * 10.6, 27 + Math.sin(t) * 8.4])
  }
  for (let x = -40, k = 0; x < W + 40; x += 2.4 + hash(k * 2 + 60) * 2.6, k++) palms.push([x, 4.3 + hash(k * 2 + 61) * 4.2])
  for (const [x0, z0, n] of [[-6, 10, 8], [98, 8, 6], [70, 14, 4]]) for (let k = 0; k < n; k++) palms.push([x0 + (hash(x0 + k * 3) - 0.5) * 12, z0 + (hash(z0 + k * 5) - 0.5) * 10])
  const dunes: number[][] = []
  for (let k = 0; k < 140; k++) {
    const x = -40 + hash(k * 7 + 401) * (W + 80), z = 4 + hash(k * 7 + 402) * (D + 36), r = 2 + hash(k * 7 + 403) * 3.5
    if (Math.max(Math.abs(x - 24), Math.abs(z - 46)) < 22 || (x > 50 && x < 67 && z > 40 && z < 71)) continue // the pyramid, the Sphinx
    if (open(x, z, r * 0.6)) dunes.push([x, z, r])
  }
  return { palms: palms.filter(([x, z]) => open(x, z, 1)).map(([x, z], i) => [x, z, 2 + hash(i * 3 + 9) * 0.9, i]), dunes }
}
const inPlan = (x: number, z: number, W: number, D: number) => x > 0 && x < W && z > 0 && z < D

// A dune's crest, the lee side shadowed below it
function dune(g: SVGGElement, x: number, z: number, r: number) {
  g.append(
    svg('path', { d: `M${x - r},${z} Q${x},${z - r * 0.5} ${x + r},${z} Q${x},${z + r * 0.12} ${x - r},${z}Z`, fill: '#6f5434', 'fill-opacity': 0.4 }),
    svg('path', { d: `M${x - r},${z} Q${x},${z - r * 0.5} ${x + r},${z}`, fill: 'none', stroke: '#b29168', 'stroke-width': 0.2 }),
  )
}

// What's left standing on the sand: the obelisks, the well hoist over the shaft to the catacombs
function obelisk(g: SVGGElement, x: number, z: number) {
  g.append(
    svg('rect', { x, y: z - 0.4, width: 9, height: 0.8, fill: '#000000', 'fill-opacity': 0.3, transform: `rotate(35 ${x} ${z})` }),
    svg('rect', { x: x - 0.85, y: z - 0.85, width: 1.7, height: 1.7, fill: '#a88a5a', stroke: INK, 'stroke-width': 0.14 }),
    svg('rect', { x: x - 0.48, y: z - 0.48, width: 0.96, height: 0.96, fill: '#c4a070', stroke: INK, 'stroke-width': 0.12 }),
    svg('path', { d: `M${x - 0.48},${z - 0.48} L${x + 0.48},${z + 0.48} M${x + 0.48},${z - 0.48} L${x - 0.48},${z + 0.48}`, stroke: GOLD, 'stroke-width': 0.14 }),
  )
}
function well(g: SVGGElement, x: number, z: number) {
  const post = (px: number) => svg('circle', { cx: px, cy: z, r: 0.25, fill: '#7a5230', stroke: INK, 'stroke-width': 0.08 })
  g.append(
    svg('circle', { cx: x + 0.3, cy: z + 0.4, r: 1.3, fill: '#000000', 'fill-opacity': 0.35 }),
    svg('circle', { cx: x, cy: z, r: 1.3, fill: SANDSTONE, stroke: INK, 'stroke-width': 0.18 }),
    svg('circle', { cx: x, cy: z, r: 0.8, fill: '#0e1a20', stroke: INK, 'stroke-width': 0.12 }),
    svg('rect', { x: x - 1.7, y: z - 0.14, width: 3.4, height: 0.28, fill: '#7a5230', stroke: INK, 'stroke-width': 0.08 }),
    post(x - 1.7), post(x + 1.7),
  )
}

// What's in each place: the temple's forest of columns, the sarcophagus, the treasure, the dead in their niches, the
// dig's pegged strings and trenches
function gizaInterior(g: SVGGElement, a: Area, m: GameMap) {
  const busy = (x: number, z: number) => [...m.stations, ...m.vents, ...m.screens].some(p => Math.hypot(p.x - x, p.z - z) < 1.6)
  const cx = a.x + a.w / 2, cz = a.z + a.d / 2
  if (a.name === 'Temple')
    for (let x = a.x + 3; x < a.x + a.w - 2; x += 3)
      for (let z = a.z + 3; z < a.z + a.d - 2; z += 3.4)
        if (!busy(x, z))
          g.append(
            svg('circle', { cx: x + 0.25, cy: z + 0.35, r: 0.62, fill: '#000000', 'fill-opacity': 0.3 }),
            svg('circle', { cx: x, cy: z, r: 0.62, fill: '#d8bf8e', stroke: INK, 'stroke-width': 0.14 }),
            svg('circle', { cx: x, cy: z, r: 0.32, fill: 'none', stroke: LION_LINE, 'stroke-width': 0.08 }),
          )
  if (a.name === "King's Chamber")
    g.append(
      svg('rect', { x: cx - 1.3 + 0.2, y: cz + 0.2, width: 2.6, height: 1.2, fill: '#000000', 'fill-opacity': 0.35 }),
      svg('rect', { x: cx - 1.3, y: cz, width: 2.6, height: 1.2, fill: '#4a3c44', stroke: INK, 'stroke-width': 0.14 }),
      svg('rect', { x: cx - 1, y: cz + 0.25, width: 2, height: 0.7, fill: 'none', stroke: '#7a6a72', 'stroke-width': 0.08 }),
    )
  if (a.name === 'Treasury')
    for (const [hx, hz] of [[a.x + 5.5, a.z + a.d - 1.6], [a.x + a.w - 2.2, a.z + 4]])
      for (let k = 0; k < 6; k++)
        g.append(svg('circle', { cx: hx + (hash(k + hx) - 0.5) * 1.6, cy: hz + (hash(k + hz) - 0.5) * 1.2, r: 0.3 + hash(k * 2 + hx) * 0.25, fill: GOLD, stroke: INK, 'stroke-width': 0.07 }))
  if (a.name === 'Catacombs')
    for (let x = a.x + 2; x < a.x + a.w - 1.5; x += 2.4)
      for (const z of [a.z + 1.3, a.z + a.d - 1.3])
        if (!busy(x, z))
          g.append(
            svg('rect', { x: x - 0.85, y: z - 0.45, width: 1.7, height: 0.9, fill: '#3a3028', stroke: INK, 'stroke-width': 0.08 }),
            svg('ellipse', { cx: x, cy: z, rx: 0.65, ry: 0.24, fill: '#d8c8a0', stroke: INK, 'stroke-width': 0.06 }),
          )
  if (a.name === 'Dig Site') {
    g.append(shapeEl(a, { fill: 'none', stroke: '#000000', 'stroke-opacity': 0.35, 'stroke-width': 3 }))
    for (const [tx, tz, tw, td] of [[a.x + 3, a.z + 2.6, 4.6, 2], [a.x + 8.6, a.z + 5.4, 2.6, 2.4]])
      g.append(svg('rect', { x: tx, y: tz, width: tw, height: td, fill: '#5e4630', stroke: INK, 'stroke-width': 0.1 }))
    let d = ''
    for (let x = a.x + 2.5; x < a.x + a.w - 1; x += 2.5) d += `M${x},${a.z + 1.2} V${a.z + a.d - 1.2}`
    for (let z = a.z + 2.5; z < a.z + a.d - 1; z += 2.5) d += `M${a.x + 1.2},${z} H${a.x + a.w - 1.2}`
    g.append(svg('path', { d, stroke: '#efe4c8', 'stroke-opacity': 0.55, 'stroke-width': 0.08 }))
  }
}

function giza(s: SVGSVGElement, m: GameMap, id: number, W: number, D: number) {
  const trails = m.areas.filter(a => a.path && a.kind !== 'water')
  const rooms = m.areas.filter(a => !a.path && a.kind !== 'land' && a.kind !== 'water')
  gizaDefs(s.firstElementChild as SVGDefsElement, id, W, D, trails)
  // Underground: the treasury, the catacombs and the tunnels to them, drawn over the Sphinx lying on top of them
  const deep = (a: Area) => a.kind === 'cave' && (a.path ? a.path.some(p => (p[2] ?? 0) < 0) : a.y < 0)

  const surface = svg('g')
  surface.append(svg('rect', { x: 0, y: 0, width: W, height: D, fill: `url(#ds-sand-${id})` }))
  const { palms, dunes } = gizaScatter(m, W, D)
  for (const [x, z, r] of dunes) if (inPlan(x, z, W, D)) dune(surface, x, z, r)
  for (const a of m.areas)
    if (a.kind === 'water' && !a.oval)
      surface.append(
        shapeEl(a, { fill: `url(#ds-ripple-${id})` }),
        // the bank: mud and reeds, inked
        svg('rect', { x: a.x, y: a.z + a.d, width: a.w, height: 0.9, fill: '#5e5a34' }),
        svg('line', { x1: a.x, y1: a.z + a.d + 0.5, x2: a.x + a.w, y2: a.z + a.d + 0.5, stroke: '#7d7a40', 'stroke-width': 0.7, 'stroke-dasharray': '0.15 0.3' }),
        svg('line', { x1: a.x, y1: a.z + a.d, x2: a.x + a.w, y2: a.z + a.d, stroke: INK, 'stroke-width': 0.35 }),
      )
  pyramid(surface, 24, 46, 20, true)
  for (const x of [31, 40.5]) pyramid(surface, x, 71.5, 3.6, false)
  for (const z of [24.6, 31.4]) obelisk(surface, 78.4, z)
  for (const [x, z, r, i] of palms) if (inPlan(x, z, W, D)) palm(surface, x, z, r, i)

  const shadows = svg('g', { fill: '#000000', 'fill-opacity': 0.3 })
  for (const a of rooms) {
    if (deep(a) || a.y < 0 || a.name === 'Sphinx') continue
    const h = a.kind === 'cave' ? 1.9 : 0.8
    shadows.append(shapeEl(a, {}, h * 0.6, h), shapeEl(a, {}, h * 0.3, h * 0.5))
  }

  // Above ground, the Sphinx, then underground, each in the same layers: walls then floors of the passages, the places'
  // floors, their walls with doorways left where the passages come in
  const built = (under: boolean) => {
    const halls = svg('g'), floors = svg('g', { class: 'rooms' }), walls = svg('g', { mask: `url(#tt-doors-${id})` })
    const ts = trails.filter(a => deep(a) === under), rs = rooms.filter(a => deep(a) === under)
    for (const a of ts) gizaTrailWall(halls, a)
    for (const a of ts) ttTrailFloor(halls, a, id, gizaFloor(a, id))
    for (const a of [...rs].reverse()) {
      floors.append(shapeEl(a, { fill: gizaFloor(a, id) }), shapeEl(a, { fill: hex(a.color), 'fill-opacity': 0.1 }))
      floors.append(shapeEl(a, { fill: 'none', stroke: '#000000', 'stroke-opacity': 0.18, 'stroke-width': 3.6 }))
      gizaInterior(floors, a, m)
    }
    for (const a of rs) if (a.name !== 'Sphinx') gizaWall(walls, a) // the lion's paws close its court
    // the oasis pool, over its floor
    if (!under) for (const a of m.areas) if (a.kind === 'water' && a.oval) ttWater(walls, a, SANDSTONE)
    return [halls, floors, walls]
  }
  const lion = svg('g')
  sphinx(lion)
  const lamps = svg('g')
  for (const a of rooms) if (a.name) ttLamps(lamps, a, id, 'lamp')
  const props = svg('g')
  ttProps(props, m, id)
  if (m.lift) well(props, m.lift.x, m.lift.z)

  s.append(surface, shadows, ...built(false), lion, ...built(true), lamps, props, svg('rect', { x: 0, y: 0, width: W, height: D, fill: `url(#mm-vig-${id})`, 'pointer-events': 'none', class: 'vig' }))
}

// Undercity by night, drawn the same way from high over the rooftops: the megablocks' flat roofs in 6 m blocks (higher,
// lighter, each throwing its shadow down and to the right) with air-con, tanks, stair huts and red-lit aerials on them,
// and down in the canyons between, the wet streets under amber lamps, signs sticking out over them, each place's floor
// ringed in its own neon. The toxic canal glows across the south, the abyss drops away round the spire with the towers'
// lit windows far down it, and the spire's roof stands over it all.
const CINK = '#07080b'
const SIGNS = ['#8fc8d0', '#d8a060', '#b890b0', '#a0c090', '#c8c0a0'] // the game's: washed out, not neon
const ROOFS = ['#1d1f24', '#212329', '#25282e', '#2a2d33', '#2f3239', '#34373e'] // a storey apart, 9 m to 24 m
const AMBER = '#ffb060', SLUDGE = '#8ad860', RED = '#ff3030'
const CM = 56 // how far out past the plan the roofs go, for the round minimap
const f2 = (n: number) => +n.toFixed(2)
const blockHash = (x: number, z: number) => (((Math.sin(x * 127.1 + z * 311.7) * 43758.5453) % 1) + 1) % 1 // the game's (world/kit.ts), so they're its towers

// Each cell's roof, in storeys over the lowest (0-5), or -1 where something else is (a street, a place, the canal, the
// abyss): the game's blocks (world.ts), out past the plan's edge too
const towerCache = new WeakMap<GameMap, Int8Array>()
function towers(m: GameMap) {
  const done = towerCache.get(m)
  if (done) return done
  const { W, D, cell } = grid(m)
  const vary = m.land[1]
  const t = new Int8Array((W + 2 * CM) * (D + 2 * CM))
  for (let j = -CM; j < D + CM; j++)
    for (let i = -CM; i < W + CM; i++) {
      const a = i >= 0 && j >= 0 && i < W && j < D ? cell(i, j) : m.areas.find(a => covers(a, i + 0.5, j + 0.5))
      t[i + CM + (j + CM) * (W + 2 * CM)] = a ? -1 : Math.floor(blockHash(Math.floor(i / 6), Math.floor(j / 6)) * (vary / 3 + 1))
    }
  towerCache.set(m, t)
  return t
}

function cityDefs(defs: SVGDefsElement, id: number, W: number, D: number, trails: Area[], m: GameMap) {
  const pat = (key: string, n: number, fill: string, ...els: SVGElement[]) => {
    const p = svg('pattern', { id: `cp-${key}-${id}`, width: n, height: n, patternUnits: 'userSpaceOnUse' })
    p.append(svg('rect', { width: n, height: n, fill }), ...els)
    return p
  }
  // Roofs: concrete slabs 3 m across, stained
  defs.append(...ROOFS.map((c, k) => pat(`roof${k}`, 6, c, svg('circle', { cx: 4.3, cy: 1.7, r: 1, fill: '#000000', 'fill-opacity': 0.14 }), svg('path', { d: 'M0,3 H6 M3,0 V6', stroke: '#000000', 'stroke-opacity': 0.3, 'stroke-width': 0.07 }))))
  defs.append(
    // wet asphalt, puddles catching the light; steel grating on the bridges
    pat('asphalt', 8, '#303237', svg('ellipse', { cx: 2, cy: 3, rx: 1.7, ry: 0.9, fill: '#3a3d44' }), svg('ellipse', { cx: 6.2, cy: 6.6, rx: 1.1, ry: 0.55, fill: '#3a3d44' }), svg('circle', { cx: 6, cy: 1.5, r: 0.5, fill: '#2a2c30' })),
    pat('grate', 1, '#3d424a', svg('path', { d: 'M0,0.5 H1', stroke: '#22262c', 'stroke-width': 0.2 }), svg('path', { d: 'M0.5,0 V1', stroke: '#22262c', 'stroke-width': 0.06 })),
    roughPat(`cp-tunnel-${id}`, '#3a3c41', '#34363b', '#424449', 4),
    roughPat(`cp-market-${id}`, '#413f44', '#3a383d', '#48464b', 5),
    tilePat(`cp-plaza-${id}`, '#4b4e56', '#44474f', '#52555d', '#2a2c32'),
    tilePat(`cp-platform-${id}`, '#565960', '#4e5158', '#5d6067', '#2e3035'),
    tilePat(`cp-server-${id}`, '#34504f', '#2e4847', '#3a5857', '#16292b'),
    tilePat(`cp-clinic-${id}`, '#a9b3af', '#9fa9a5', '#b3bdb9', '#6a7470'),
    tilePat(`cp-spire-${id}`, '#46484f', '#3f4148', '#4d4f56', '#222428'),
    pat('docks', 4, '#47484c', svg('path', { d: 'M0,0 H4 M0,0 V4', stroke: '#8a7a2a', 'stroke-width': 0.12 })),
    pat('arcade', 3, '#3a3046', svg('rect', { x: 0.5, y: 0.5, width: 0.9, height: 0.9, fill: 'none', stroke: '#584a6e', 'stroke-width': 0.1 }), svg('rect', { x: 1.9, y: 1.8, width: 0.6, height: 0.6, fill: 'none', stroke: '#4c3f60', 'stroke-width': 0.1 })),
    pat('reactor', 1, '#5a3c30', svg('path', { d: 'M0,0 H1 M0,0 V1', stroke: '#261b17', 'stroke-width': 0.16 })),
    pat('security', 2, '#302e37', svg('path', { d: 'M0,0 H2 M0,0 V2', stroke: '#3e3c47', 'stroke-width': 0.07 })),
  )
  // The abyss, darker the deeper you look; the eye's iris; a glow for every neon
  const deep = svg('radialGradient', { id: `cp-deep-${id}` })
  deep.append(svg('stop', { offset: '0%', 'stop-color': '#020304' }), svg('stop', { offset: '100%', 'stop-color': '#16181e' }))
  const iris = svg('radialGradient', { id: `cp-iris-${id}` })
  iris.append(
    svg('stop', { offset: '36%', 'stop-color': '#000000' }),
    svg('stop', { offset: '40%', 'stop-color': '#9ad8e0' }),
    svg('stop', { offset: '88%', 'stop-color': '#3a7a88' }),
    svg('stop', { offset: '100%', 'stop-color': '#3a7a88', 'stop-opacity': 0 }),
  )
  defs.append(deep, iris, doorways(id, W, D, trails))
  for (const c of new Set([...m.areas.filter(a => a.name && !a.path).map(a => hex(a.color)), AMBER, SLUDGE, RED, '#ff8a40', '#5ad0e0', '#5ac8a8', ...SIGNS])) defs.append(glow(c.slice(1), c, id))
}
const neon = (c: string, id: number) => `url(#tt-${c.slice(1)}-${id})`

const CITY_FLOOR: Record<string, string> = { Plaza: 'plaza', Market: 'market', Arcade: 'arcade', Maglev: 'platform', 'Server Farm': 'server', Clinic: 'clinic', Docks: 'docks', Reactor: 'reactor', Security: 'security', Spire: 'spire' }
const cityFloor = (a: Area, id: number) => `url(#cp-${CITY_FLOOR[a.name] ?? (a.kind === 'bridge' ? 'grate' : a.kind === 'cave' ? 'tunnel' : 'asphalt')}-${id})`

// The roofs, inside the plan or (for the round minimap) out past it: each storey's roofs in one path with its shadow, the
// parapets inked where a roof drops to a lower one or to the street, what stands on them, and (inside) the signs
// sticking out over the streets
function cityRoofs(g: SVGGElement, m: GameMap, id: number | string, inside: boolean) {
  const { W, D, at } = grid(m)
  const t = towers(m), S = W + 2 * CM
  const k = (i: number, j: number) => (i < -CM || j < -CM || i >= W + CM || j >= D + CM ? -1 : t[i + CM + (j + CM) * S])
  const mine = (i: number, j: number) => (i >= 0 && j >= 0 && i < W && j < D) === inside
  const level = ROOFS.map(() => '')
  let edge = '', lip = ''
  for (let j = -CM; j < D + CM; j++)
    for (let i = -CM; i < W + CM; ) {
      const h = k(i, j)
      if (h < 0 || !mine(i, j)) {
        i++
        continue
      }
      let e = i + 1
      while (e < W + CM && k(e, j) === h && mine(e, j)) e++
      level[h] += `M${i},${j}h${e - i}v1h${i - e}z`
      for (const [dj, y, ly] of [[-1, j, j + 0.25], [1, j + 1, j + 0.75]]) {
        let s = -1
        for (let x = i; x <= e; x++) {
          const drop = x < e && k(x, j + dj) < h
          if (drop && s < 0) s = x
          if (!drop && s >= 0) (edge += `M${s},${y}H${x}`), (lip += `M${s},${ly}H${x}`), (s = -1)
        }
      }
      if (k(i - 1, j) < h) (edge += `M${i},${j}v1`), (lip += `M${i + 0.25},${j}v1`)
      if (k(e, j) < h) (edge += `M${e},${j}v1`), (lip += `M${e - 0.25},${j}v1`)
      i = e
    }
  const base = m.land[0]
  ROOFS.forEach((c, h) => {
    if (!level[h]) return
    const up = base + h * 3
    g.append(
      svg('path', { d: level[h], transform: `translate(${f2(up * 0.045)} ${f2(up * 0.075)})`, fill: '#000000', 'fill-opacity': 0.35 }),
      svg('path', { d: level[h], fill: `url(#cp-roof${h}-${id})` }),
    )
  })
  g.append(svg('path', { d: lip, fill: 'none', stroke: '#5a5f6a', 'stroke-opacity': 0.55, 'stroke-width': 0.14 }), svg('path', { d: edge, fill: 'none', stroke: CINK, 'stroke-width': 0.4, 'stroke-linecap': 'square' }))

  // On the roofs: air-con, water tanks, stair huts with a lit door, and on the tall blocks an aerial with a red light
  let ac = '', fan = '', tank = '', hut = '', door = '', shade = '', reds = ''
  const box = (x: number, z: number, w: number, d: number) => `M${f2(x)},${f2(z)}h${w}v${d}h${-w}z`
  const ring = (x: number, z: number, r: number) => `M${f2(x - r)},${f2(z)}a${r},${r} 0 1,0 ${2 * r},0a${r},${r} 0 1,0 ${-2 * r},0`
  for (let bj = Math.floor(-CM / 6); bj * 6 < D + CM; bj++)
    for (let bi = Math.floor(-CM / 6); bi * 6 < W + CM; bi++) {
      const r = (n: number) => hash(bi * 7.3 + bj * 131.9 + n)
      const fits = (x: number, z: number, s: number) => {
        const h = k(Math.floor(x), Math.floor(z))
        for (const [u, v] of [[-s, -s], [s, -s], [-s, s], [s, s]]) if (k(Math.floor(x + u), Math.floor(z + v)) !== h || !mine(Math.floor(x + u), Math.floor(z + v))) return -1
        return h
      }
      const spot = (n: number) => [bi * 6 + 1.2 + r(n) * 3.6, bj * 6 + 1.2 + r(n + 1) * 3.6]
      for (const n of [0, 3]) {
        const [x, z] = spot(n)
        if (fits(x, z, 0.75) < 0) continue
        ac += box(x - 0.6, z - 0.5, 1.2, 1)
        fan += ring(x + 0.22, z, 0.3)
        shade += box(x - 0.35, z - 0.1, 1.2, 1)
      }
      if (r(10) < 0.3) {
        const [x, z] = spot(11)
        if (fits(x, z, 1) >= 0) (tank += ring(x, z, 0.9)), (shade += ring(x + 0.35, z + 0.55, 0.9))
      }
      if (r(20) < 0.35) {
        const [x, z] = spot(21)
        if (fits(x, z, 1.1) >= 0) (hut += box(x - 0.8, z - 0.9, 1.6, 1.8)), (door += box(x - 0.4, z + 0.84, 0.8, 0.16)), (shade += box(x - 0.3, z - 0.1, 1.6, 1.8))
      }
      if (r(30) < 0.6) {
        const [x, z] = spot(31)
        if (fits(x, z, 0.4) >= 3) reds += ring(x, z, 0.16)
      }
    }
  g.append(
    svg('path', { d: shade, fill: '#000000', 'fill-opacity': 0.35 }),
    svg('path', { d: ac, fill: '#454951', stroke: CINK, 'stroke-width': 0.08 }),
    svg('path', { d: fan, fill: '#24272d' }),
    svg('path', { d: tank, fill: '#2e3138', stroke: CINK, 'stroke-width': 0.1 }),
    svg('path', { d: hut, fill: '#3c3e44', stroke: CINK, 'stroke-width': 0.1 }),
    svg('path', { d: door, fill: AMBER }),
    svg('path', { d: reds, fill: RED, stroke: RED, 'stroke-opacity': 0.3, 'stroke-width': 0.5 }),
  )
  if (!inside) return
  // Signs over the streets, out from the building fronts, each in its own glow
  for (let j = 0; j < D; j++)
    for (let i = 0; i < W; i++) {
      if (k(i, j) < 0 || hash(i * 13.7 + j * 71.3) > 0.05) continue
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = at(i + di, j + dj)
        if (a?.name !== 'Hall' || a.kind) continue
        const c = SIGNS[Math.floor(hash(i * 3.1 + j * 5.7) * 5)]
        const x = i + 0.5 + di * 1.2, z = j + 0.5 + dj * 1.2
        g.append(
          svg('circle', { cx: x, cy: z, r: 1.8, fill: neon(c, +id) }),
          svg('rect', { x: x - (di ? 0.6 : 0.15), y: z - (dj ? 0.6 : 0.15), width: di ? 1.2 : 0.3, height: dj ? 1.2 : 0.3, fill: c, stroke: CINK, 'stroke-width': 0.06 }),
        )
        break
      }
    }
}

// The streets: wet asphalt with a dashed line down the middle; the tunnels under cover, a fluorescent tube every 2 m;
// the bridges steel grating between rails, their shadows on the canal or down the abyss; treads where they climb
function cityTrail(g: SVGGElement, a: Area, id: number) {
  const path = a.path!, r = a.r!, w = r * 2
  const line = (stroke: string, width: number, more: Record<string, string | number> = {}) =>
    svg('polyline', { points: pts(a), fill: 'none', stroke, 'stroke-width': width, 'stroke-linejoin': 'round', 'stroke-linecap': 'butt', ...more })
  const each = (fn: (ax: number, az: number, bx: number, bz: number, sloped: boolean) => void) => {
    for (let i = 1; i < path.length; i++) fn(path[i - 1][0], path[i - 1][1], path[i][0], path[i][1], Math.abs((path[i][2] ?? 0) - (path[i - 1][2] ?? 0)) > 0.5)
  }
  if (a.kind === 'bridge') g.append(line('#000000', w + 0.5, { 'stroke-opacity': 0.45, transform: 'translate(0.8 1.3)' }), line(CINK, w + 0.55), line('#6a707a', w + 0.3), line(cityFloor(a, id), w - 0.05))
  else g.append(line(cityFloor(a, id), w))
  if (a.kind === 'cave') {
    g.append(line(`url(#mm-hatch-${id})`, w))
    each((ax, az, bx, bz) => appendTicks(g, ax, az, bx, bz, 2, r * 0.35, { stroke: '#d8ffe8', 'stroke-opacity': 0.85, 'stroke-width': 0.16 }))
  } else if (!a.kind && path.every(p => (p[2] ?? 0) === (path[0][2] ?? 0))) g.append(line('#8a7a3a', 0.12, { 'stroke-dasharray': '1 1.2' }))
  each((ax, az, bx, bz, sloped) => sloped && appendTicks(g, ax, az, bx, bz, 0.6, r * 0.95, { stroke: CINK, 'stroke-opacity': 0.7, 'stroke-width': 0.16 }))
}

// The toxic canal between its concrete banks, sludge streaking it; the abyss, the lit windows of the towers far down
// its sides
function canal(g: SVGGElement, a: Area) {
  const w = a.r! * 2
  const line = (stroke: string, width: number, more: Record<string, string | number> = {}) =>
    svg('polyline', { points: pts(a), fill: 'none', stroke, 'stroke-width': width, 'stroke-linejoin': 'round', 'stroke-linecap': 'butt', ...more })
  g.append(line(CINK, w + 0.9), line('#4a4b4f', w + 0.6), line('#1f3418', w), line('#4a7a30', w * 0.7, { 'stroke-opacity': 0.3, 'stroke-dasharray': '6 2 3 5 9 3' }), line('#8ac860', w * 0.3, { 'stroke-opacity': 0.25, 'stroke-dasharray': '2.5 4 1.2 6' }), line('#c8f0a0', w * 0.06, { 'stroke-opacity': 0.45, 'stroke-dasharray': '0.8 3.4 1.6 5' }))
}
function abyss(g: SVGGElement, a: Area, id: number) {
  g.append(shapeEl(a, { fill: `url(#cp-deep-${id})` }))
  let warm = '', cool = ''
  for (let i = 0; i < 160; i++) {
    const x = a.x + hash(i * 5 + 700) * a.w, z = a.z + hash(i * 5 + 701) * a.d
    if (Math.min(x - a.x, a.x + a.w - x, z - a.z, a.z + a.d - z) > 3) continue
    const win = `M${f2(x)},${f2(z)}h0.22v0.3h-0.22z`
    if (hash(i * 5 + 702) < 0.8) warm += win
    else cool += win
  }
  g.append(svg('path', { d: warm, fill: '#c89860', 'fill-opacity': 0.5 }), svg('path', { d: cool, fill: '#7898a0', 'fill-opacity': 0.5 }))
}

// What's in each place: the plaza's dead trees in their planters, the market's stalls under their tarps, the arcade's
// cabinets, the platform's yellow edges, rows of server racks round the data column, the reactor's core, the security
// desks, crates on the docks, the clinic's beds
function cityInterior(g: SVGGElement, a: Area, m: GameMap, id: number) {
  const busy = (x: number, z: number) =>
    [...m.stations, ...m.vents, ...m.screens, ...m.fixes].some(p => Math.hypot(p.x - x, p.z - z) < 1.6) || Math.hypot(m.spawn.x - x, m.spawn.z - z) < 3 || m.areas.some(t => t.path && t.kind !== 'water' && covers(t, x, z))
  const shadowed = (x: number, z: number, w: number, d: number, fill: string, more: Record<string, string | number> = {}) => [
    svg('rect', { x: x + 0.2, y: z + 0.3, width: w, height: d, fill: '#000000', 'fill-opacity': 0.35 }),
    svg('rect', { x, y: z, width: w, height: d, fill, stroke: CINK, 'stroke-width': 0.08, ...more }),
  ]
  const cx = a.x + a.w / 2, cz = a.z + a.d / 2
  if (a.name === 'Plaza')
    for (const [x, z] of [[a.x + 2.5, a.z + 2.5], [a.x + a.w - 2.5, a.z + 2.5], [a.x + 2.5, a.z + a.d - 2.5], [a.x + a.w - 2.5, a.z + a.d - 2.5]])
      if (!busy(x, z))
        g.append(
          ...shadowed(x - 0.45, z - 0.45, 0.9, 0.9, '#55555a'),
          svg('path', { d: `M${x},${z} l0.6,-0.5 M${x},${z} l-0.55,-0.35 M${x},${z} l0.1,0.65`, stroke: '#2a2622', 'stroke-width': 0.12, 'stroke-linecap': 'round' }),
        )
  if (a.name === 'Market') {
    g.append(svg('path', { d: `M${a.x + 0.8},${a.z + 1.4} H${a.x + a.w - 0.8} M${a.x + 0.8},${a.z + a.d - 1.4} H${a.x + a.w - 0.8}`, stroke: '#8a7a40', 'stroke-opacity': 0.6, 'stroke-width': 0.25, 'stroke-dasharray': '0.9 0.6' }))
    for (let x = a.x + 2.5, i = 0; x < a.x + a.w - 2; x += 3.4, i++)
      if (!busy(x, cz)) g.append(...shadowed(x - 0.8, cz - 0.7, 1.6, 1.4, SIGNS[i % 5], { 'fill-opacity': 0.75 }), svg('line', { x1: x - 0.8, y1: cz, x2: x + 0.8, y2: cz, stroke: CINK, 'stroke-opacity': 0.5, 'stroke-width': 0.08 }))
  }
  if (a.name === 'Arcade')
    for (const z of [a.z + 2.5, a.z + a.d - 2.5])
      for (let x = a.x + 1.6, i = 0; x < a.x + a.w - 1; x += 1.2, i++)
        if (!busy(x, z)) g.append(...shadowed(x - 0.45, z - 0.4, 0.9, 0.8, '#1d1f25'), svg('rect', { x: x - 0.35, y: z < cz ? z + 0.15 : z - 0.35, width: 0.7, height: 0.2, fill: SIGNS[(i + (z < cz ? 0 : 2)) % 5] }))
  if (a.name === 'Maglev') {
    const lz = a.z + 3.5
    g.append(
      svg('rect', { x: a.x, y: lz - 1.1, width: a.w, height: 2.2, fill: '#000000', 'fill-opacity': 0.3 }),
      svg('path', { d: `M${a.x + 0.4},${lz - 1.3} H${a.x + a.w - 0.4} M${a.x + 0.4},${lz + 1.3} H${a.x + a.w - 0.4}`, stroke: '#c8a830', 'stroke-width': 0.25, 'stroke-dasharray': '0.8 0.4' }),
    )
  }
  if (a.name === 'Server Farm') {
    const [qx, qz] = [cx - 1, cz]
    for (const z of [a.z + 2.5, a.z + 5, a.z + a.d - 5, a.z + a.d - 2.5])
      for (let x = a.x + 2, i = 0; x < a.x + a.w - 1.5; x += 1, i++)
        if (!busy(x, z) && Math.hypot(x - qx, z - qz) > 2.5)
          g.append(...shadowed(x - 0.42, z - 0.7, 0.84, 1.4, '#15171c'), svg('circle', { cx: x - 0.15, cy: z - 0.3, r: 0.08, fill: i % 3 ? '#5ac890' : '#5aa8c0' }), svg('circle', { cx: x + 0.15, cy: z + 0.25, r: 0.08, fill: i % 4 ? '#5aa8c0' : '#c0a050' }))
    g.append(
      svg('circle', { cx: qx, cy: qz, r: 3.5, fill: neon('#5ac8a8', id) }),
      svg('circle', { cx: qx, cy: qz, r: 0.9, fill: '#1a1c22', stroke: CINK, 'stroke-width': 0.12 }),
      svg('circle', { cx: qx, cy: qz, r: 0.5, fill: '#5ac8a8', 'fill-opacity': 0.85 }),
      svg('circle', { cx: qx, cy: qz, r: 0.22, fill: '#d8fff0' }),
    )
  }
  if (a.name === 'Reactor') {
    const z = a.z + a.d * 0.62
    let slits = ''
    for (let i = 0; i < 8; i++) {
      const t = (i / 8) * Math.PI * 2
      slits += `M${f2(cx + Math.cos(t) * 0.28)},${f2(z + Math.sin(t) * 0.28)}L${f2(cx + Math.cos(t) * 0.62)},${f2(z + Math.sin(t) * 0.62)}`
    }
    g.append(
      svg('circle', { cx, cy: z, r: 4.5, fill: neon('#ff8a40', id) }),
      svg('circle', { cx, cy: z, r: 2.2, fill: 'none', stroke: '#b8901c', 'stroke-width': 0.35, 'stroke-dasharray': '0.5 0.5' }),
      svg('circle', { cx: cx + 0.3, cy: z + 0.45, r: 1.1, fill: '#000000', 'fill-opacity': 0.35 }),
      svg('circle', { cx, cy: z, r: 1.1, fill: '#1a1c22', stroke: CINK, 'stroke-width': 0.15 }),
      svg('circle', { cx, cy: z, r: 0.85, fill: 'none', stroke: '#5a606a', 'stroke-width': 0.12 }),
      svg('circle', { cx, cy: z, r: 0.7, fill: '#1a1412' }),
      svg('path', { d: slits, stroke: '#e07a48', 'stroke-width': 0.14 }),
      svg('circle', { cx, cy: z, r: 0.16, fill: '#ffb070' }),
    )
  }
  if (a.name === 'Security')
    for (const z of [a.z + 3, a.z + 6])
      for (let x = a.x + 2, i = 0; x < a.x + a.w - 1.5; x += 2.6, i++) if (!busy(x, z)) g.append(...shadowed(x - 0.6, z - 0.3, 1.2, 0.6, '#25272d'), svg('rect', { x: x - 0.45, y: z - 0.25, width: 0.9, height: 0.15, fill: SIGNS[0] }))
  if (a.name === 'Docks')
    for (let i = 0; i < 14; i++) {
      const x = a.x + 1.5 + hash(i * 3 + 801) * (a.w - 3), z = a.z + 1.5 + hash(i * 3 + 802) * (a.d - 3), s = 0.85 + hash(i * 3 + 803) * 0.35
      if (busy(x, z)) continue
      g.append(...shadowed(x - s / 2, z - s / 2, s, s, '#3a3e46'), svg('path', { d: `M${f2(x - s / 2)},${f2(z + s / 2 - 0.12)} h${f2(s)}`, stroke: '#9a7a20', 'stroke-width': 0.14 }))
    }
  if (a.name === 'Clinic') {
    g.append(svg('path', { d: `M${cx - 0.35},${cz - 1.2} h0.7 v0.85 h0.85 v0.7 h-0.85 v0.85 h-0.7 v-0.85 h-0.85 v-0.7 h0.85z`, fill: '#3a8a60', 'fill-opacity': 0.4 }))
    for (let x = a.x + 2.5; x < a.x + a.w - 2; x += 3)
      if (!busy(x, a.z + a.d - 2.6)) g.append(...shadowed(x - 0.55, a.z + a.d - 3.7, 1.1, 2.2, '#d8dedb'), svg('rect', { x: x - 0.4, y: a.z + a.d - 3.55, width: 0.8, height: 0.4, fill: '#ffffff' }), svg('rect', { x: x - 0.55, y: a.z + a.d - 2.5, width: 1.1, height: 1, fill: '#3a8a60', 'fill-opacity': 0.8 }))
  }
}

// The spire's roof, 62 m up over the abyss: its long shadow, the yellow edge and the rail round it, the aerial mast's
// three legs with its red light, the dish
function spireTop(g: SVGGElement, a: Area, id: number) {
  const [x0, z0, x1, z1] = [a.x, a.z, a.x + a.w, a.z + a.d], sx = 3, sz = 5
  const cx = a.x + a.w / 2, cz = a.z + a.d / 2
  g.append(
    svg('polygon', { points: `${x0},${z0} ${x1},${z0} ${x1 + sx},${z0 + sz} ${x1 + sx},${z1 + sz} ${x0 + sx},${z1 + sz} ${x0},${z1}`, fill: '#000000', 'fill-opacity': 0.4 }),
    shapeEl(a, { fill: `url(#cp-spire-${id})`, stroke: CINK, 'stroke-width': 0.4 }),
    svg('rect', { x: x0 + 0.45, y: z0 + 0.45, width: a.w - 0.9, height: a.d - 0.9, fill: 'none', stroke: '#9a8a3a', 'stroke-width': 0.3, 'stroke-dasharray': '0.6 0.3' }),
    svg('rect', { x: x0 + 0.15, y: z0 + 0.15, width: a.w - 0.3, height: a.d - 0.3, fill: 'none', stroke: '#8a909a', 'stroke-width': 0.1 }),
  )
  const leg = (t: number, r: number) => `${f2(cx + Math.cos(t) * r)},${f2(cz + Math.sin(t) * r)}`
  const legs = [0, 1, 2].map(i => leg((i / 3) * Math.PI * 2, 0.7))
  const dx = cx + Math.cos(-2.2) * 0.9, dz = cz + Math.sin(-2.2) * 0.9
  g.append(
    svg('rect', { x: cx - 0.7, y: cz - 0.7, width: 1.4, height: 1.4, fill: '#30343c', stroke: CINK, 'stroke-width': 0.1 }),
    svg('path', { d: `M${legs[0]} L${legs[1]} L${legs[2]} Z M${legs[0]} L${cx},${cz} M${legs[1]} L${cx},${cz} M${legs[2]} L${cx},${cz}`, fill: 'none', stroke: '#8a909a', 'stroke-width': 0.1 }),
    svg('ellipse', { cx: dx, cy: dz, rx: 1.1, ry: 0.7, transform: `rotate(-30 ${f2(dx)} ${f2(dz)})`, fill: '#8a8e96', stroke: CINK, 'stroke-width': 0.1 }),
    svg('ellipse', { cx: dx, cy: dz, rx: 0.6, ry: 0.35, transform: `rotate(-30 ${f2(dx)} ${f2(dz)})`, fill: '#a8acb4' }),
    svg('circle', { cx, cy: cz, r: 1.6, fill: neon(RED, id) }),
    svg('circle', { cx, cy: cz, r: 0.2, fill: RED }),
  )
}

// What stands about: a console at each task (its screen lit), a grate over each vent, a monitor desk at each screen, the
// glass lift up the spire, and over the plaza where you start, the eye
function cityProps(g: SVGGElement, m: GameMap, id: number) {
  m.stations.forEach((st, i) =>
    g.append(
      svg('rect', { x: st.x - 0.55 + 0.25, y: st.z - 0.55 + 0.3, width: 1.1, height: 1.1, fill: '#000000', 'fill-opacity': 0.35 }),
      svg('rect', { x: st.x - 0.55, y: st.z - 0.55, width: 1.1, height: 1.1, rx: 0.12, fill: '#2b2e35', stroke: CINK, 'stroke-width': 0.14 }),
      svg('rect', { x: st.x - 0.35, y: st.z - 0.35, width: 0.7, height: 0.4, fill: SIGNS[i % 5] }),
    ),
  )
  for (const v of m.vents) {
    const vg = svg('g', { transform: `translate(${v.x} ${v.z})`, class: 'vent', opacity: 0.85 })
    vg.append(
      svg('rect', { x: -0.65, y: -0.65, width: 1.3, height: 1.3, fill: '#1c1e22', stroke: CINK, 'stroke-width': 0.16 }),
      svg('path', { d: 'M-0.35,-0.6 V0.6 M0,-0.6 V0.6 M0.35,-0.6 V0.6', stroke: '#6a707a', 'stroke-width': 0.12 }),
    )
    g.append(vg)
  }
  for (const sc of m.screens)
    g.append(
      svg('rect', { x: sc.x - 0.8, y: sc.z - 0.5, width: 1.6, height: 1, fill: '#24262c', stroke: CINK, 'stroke-width': 0.14 }),
      svg('rect', { x: sc.x - 0.6, y: sc.z - 0.32, width: 1.2, height: 0.5, fill: sc.kind === 'cams' ? '#00e5ff' : '#3ddc84', 'fill-opacity': 0.8 }),
    )
  if (m.lift)
    g.append(
      svg('circle', { cx: m.lift.x, cy: m.lift.z, r: 0.75, fill: '#5a88a8', 'fill-opacity': 0.45, stroke: CINK, 'stroke-width': 0.14 }),
      svg('circle', { cx: m.lift.x, cy: m.lift.z, r: 0.5, fill: 'none', stroke: '#a9d4ee', 'stroke-width': 0.08 }),
      svg('circle', { cx: m.lift.x, cy: m.lift.z + 0.62, r: 0.1, fill: AMBER }),
    )
  const { x, z } = m.spawn
  g.append(
    svg('circle', { cx: x, cy: z, r: 4.2, fill: neon('#5ad0e0', id) }),
    svg('circle', { cx: x, cy: z, r: 2.5, fill: 'none', stroke: '#5a9aa8', 'stroke-opacity': 0.4, 'stroke-width': 0.08 }),
    svg('circle', { cx: x, cy: z, r: 2.1, fill: 'none', stroke: '#5a9aa8', 'stroke-opacity': 0.7, 'stroke-width': 0.14 }),
    svg('circle', { cx: x, cy: z, r: 1.6, fill: `url(#cp-iris-${id})` }),
  )
}

function city(s: SVGSVGElement, m: GameMap, id: number, W: number, D: number) {
  const trails = m.areas.filter(a => a.path && a.kind !== 'water')
  const spire = m.areas.find(a => a.name === 'Spire')
  const rooms = m.areas.filter(a => !a.path && a.kind !== 'land' && a.kind !== 'water' && a !== spire)
  cityDefs(s.firstElementChild as SVGDefsElement, id, W, D, trails, m)

  // Down the abyss, the canal
  const under = svg('g')
  under.append(svg('rect', { x: 0, y: 0, width: W, height: D, fill: '#0b0c0f' }))
  for (const a of m.areas) if (a.kind === 'land') abyss(under, a, id)
  for (const a of m.areas) if (a.kind === 'water') canal(under, a)

  // The streets and places, down in the canyons
  const halls = svg('g')
  for (const a of trails) cityTrail(halls, a, id)
  const floors = svg('g', { class: 'rooms' })
  for (const a of [...rooms].reverse()) {
    floors.append(shapeEl(a, { fill: cityFloor(a, id) }), shapeEl(a, { fill: hex(a.color), 'fill-opacity': 0.1 }))
    floors.append(shapeEl(a, { fill: 'none', stroke: '#000000', 'stroke-opacity': 0.25, 'stroke-width': 3.6 }))
    cityInterior(floors, a, m, id)
  }
  // The maglev's line, overhead across the platform and on into the towers either side
  const beam = svg('g')
  const line = rooms.find(a => a.name === 'Maglev')
  if (line) {
    const z = line.z + 3.5, x0 = line.x - 8, x1 = Math.min(line.x + line.w + 8, W)
    let ties = ''
    for (let x = x0 + 0.75; x < x1; x += 1.5) ties += `M${x},${z - 0.4}v0.8`
    beam.append(
      svg('rect', { x: x0 + 0.5, y: z - 0.4 + 0.9, width: x1 - x0, height: 0.8, fill: '#000000', 'fill-opacity': 0.35 }),
      svg('rect', { x: x0, y: z - 0.4, width: x1 - x0, height: 0.8, fill: '#3a3e46', stroke: CINK, 'stroke-width': 0.12 }),
      svg('path', { d: ties, stroke: '#22252b', 'stroke-width': 0.1 }),
    )
  }

  // The roofs over it all, the spire's over them
  const tops = svg('g')
  cityRoofs(tops, m, id, true)
  const tower = svg('g')
  if (spire) spireTop(tower, spire, id)

  // Each place ringed in its neon (broken where a street comes in), lamps, the canal's glow on what's round it
  const trims = svg('g', { mask: `url(#tt-doors-${id})` })
  for (const a of rooms) {
    const c = hex(a.color)
    const r = (inset: number, more: Record<string, string | number>) => svg('rect', { x: a.x + inset, y: a.z + inset, width: a.w - 2 * inset, height: a.d - 2 * inset, fill: 'none', stroke: c, ...more })
    trims.append(r(0.45, { 'stroke-opacity': 0.2, 'stroke-width': 0.6 }), r(0.45, { 'stroke-opacity': 0.9, 'stroke-width': 0.16 }))
  }
  const lamps = svg('g')
  for (const a of m.areas) if (a.kind === 'water') lamps.append(svg('polyline', { points: pts(a), fill: 'none', stroke: SLUDGE, 'stroke-opacity': 0.08, 'stroke-width': a.r! * 2 + 3 }))
  for (const a of rooms) {
    const i = 1.4, spots = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([u, v]) => [a.x + i + u * (a.w - 2 * i), a.z + i + v * (a.d - 2 * i)])
    if (a.w > 13) spots.push([a.x + a.w / 2, a.z + i], [a.x + a.w / 2, a.z + a.d - i])
    for (const [x, z] of spots) lamps.append(svg('circle', { cx: x, cy: z, r: 2.6, fill: neon(hex(a.color), id) }), svg('circle', { cx: x, cy: z, r: 0.2, fill: '#f4f8ff' }))
  }
  // street lamps along the open streets, either side by turns
  for (const a of trails) {
    if (a.kind) continue
    const p = a.path!
    let side = 1
    for (let i = 1; i < p.length; i++) {
      const [ax, az] = p[i - 1], [bx, bz] = p[i], len = Math.hypot(bx - ax, bz - az)
      for (let d = 2; d < len - 1; d += 6.5, side = -side) {
        const t = d / len, x = ax + (bx - ax) * t - ((bz - az) / len) * (a.r! - 0.35) * side, z = az + (bz - az) * t + ((bx - ax) / len) * (a.r! - 0.35) * side
        lamps.append(svg('circle', { cx: f2(x), cy: f2(z), r: 2.2, fill: neon(AMBER, id) }), svg('circle', { cx: f2(x), cy: f2(z), r: 0.18, fill: '#ffe2b0' }))
      }
    }
  }
  const props = svg('g')
  cityProps(props, m, id)

  s.append(under, halls, floors, beam, tops, tower, trims, lamps, props, svg('rect', { x: 0, y: 0, width: W, height: D, fill: `url(#mm-vig-${id})`, 'pointer-events': 'none', class: 'vig' }))
}

// Hollowmere on a summer morning, drawn the same way: meadows round a village of red-tiled and slate roofs on the green
// and the market, cobbled lanes in it and field tracks out past it, hedges and stretches of dry-stone wall along them
// where the map has them, limestone cliffs along the north and east with woods on their tops and the falls pouring off
// them into the millpond, the quarry cut into their corner, the mere along the south with its jetty and boats, the
// beacon tower over it with its stair wound round it, and woods rolling away up the hills to the west. Past the crag, the
// next vale: the farm, the castle on its rock, the train in at the halt, the charcoal burners' camp, the island out in the
// mere. By day the only lights are the fires'.
const HINK = '#1a1610'
const MEADOW = '#5b7a38'
const TILES = ['#9a4e30', '#8a4430', '#a05a34', '#80392c', '#565961', '#4a4d50'] // the roofs' (pieces.ts)
const BLOOMS = ['#e8506a', '#f2c84a', '#f4f0f0', '#c86ad8', '#f08a3a', '#5a8ae8'] // the window boxes' and the bunting's (town.ts)
const IRON = '#2a2c2c'
const f1 = (n: number) => +n.toFixed(1)
const dCirc = (x: number, z: number, r: number, f = f2) => `M${f(x - r)},${f(z)}a${f(r)},${f(r)} 0 1,0 ${f(2 * r)},0a${f(r)},${f(r)} 0 1,0 ${f(-2 * r)},0`
const dRect = (x0: number, z0: number, x1: number, z1: number) => `M${f2(x0)},${f2(z0)}H${f2(x1)}V${f2(z1)}H${f2(x0)}Z`
const dLine = (x0: number, z0: number, x1: number, z1: number) => `M${f2(x0)},${f2(z0)}L${f2(x1)},${f2(z1)}`
const smooth = (x: number, a: number, b: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
// value noise, 0 to 1, about a unit across (the game's, town.ts)
const vnoise = (x: number, z: number) => {
  const i = Math.floor(x), j = Math.floor(z)
  let u = x - i, v = z - j
  u = u * u * (3 - 2 * u)
  v = v * v * (3 - 2 * v)
  const a = blockHash(i, j), b = blockHash(i + 1, j), c = blockHash(i, j + 1), d = blockHash(i + 1, j + 1)
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
}

// Shapes merged by their look into one path each, so a whole valley is a few dozen elements
function sheet() {
  const parts = new Map<string, [Record<string, string | number>, string]>()
  return {
    add(attrs: Record<string, string | number>, d: string) {
      const k = JSON.stringify(attrs), p = parts.get(k)
      if (p) p[1] += d
      else parts.set(k, [attrs, d])
    },
    into(g: SVGGElement) {
      for (const [attrs, d] of parts.values()) g.append(svg('path', { d, ...attrs }))
    },
  }
}

// The village (town.ts): cobbles in it, field tracks past it
const village = (x: number, z: number) => Math.hypot(x - 52, z - 42) < 23 || Math.hypot(x - 51, z - 62) < 16
const boarded = (a: Area) => a.kind === 'bridge' && !(a.path ?? [[0, 0, a.y]]).some(p => p[2] > 1) // a jetty or a boardwalk, not the tower (town.ts)
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]]
const BROAD = 0, PINE = 1, YEW = 2, WILLOW = 3, APPLE = 4, BUSH = 5
// Each kind of tree: its crown's radius (least, and how much more), its leaves, their lit top, how far its shadow falls
const TREES: [number, number, string, string, number][] = [
  [1.7, 0.9, '#3f6a2a', '#5f8a3a', 1],
  [1.3, 0.6, '#2c4c2e', '#3e6440', 1.1],
  [1.0, 0.4, '#263f2a', '#36553a', 0.7],
  [2.2, 0.6, '#7a9a3c', '#9cba5a', 1],
  [1.1, 0.3, '#4e7a2e', '#6a9a40', 0.6],
  [0.6, 0.4, '#3c5e2a', '#4e7434', 0.35],
]
type House = { x0: number; z0: number; x1: number; z1: number; ridgeX: boolean; roof: string; up: number; garden: number[]; h: number }

// Whatever covers a cell, out past the plan too (the cliffs and the mere run on past it)
function areaAt(m: GameMap, i: number, j: number) {
  const { W, D, cell } = grid(m)
  if (i >= 0 && j >= 0 && i < W && j < D) return cell(i, j)
  const x = i + 0.5, z = j + 0.5
  return m.areas.find(a => x >= a.x && x < a.x + a.w && z >= a.z && z < a.z + a.d && covers(a, x, z))
}

// The houses (where the map has them) and the trees: the field's are the map's too (grid's plants); the woods past it
// are laid out as the game does (town.ts), out to CM past the plan, for the round minimap
const hamlets = new WeakMap<GameMap, { houses: House[]; trees: number[][] }>()
const hamlet = (m: GameMap) => hamlets.get(m) ?? hamlets.set(m, makeHamlet(m)).get(m)!
function makeHamlet(m: GameMap) {
  const { W, D, plants } = grid(m)
  const houses = (m.houses ?? []).map(([x, z, w, d, facing, up], k): House => {
    const [nx, nz] = { 0: [0, -1], 90: [-1, 0], 180: [0, 1] }[facing] ?? [1, 0], ridgeX = !nx // its front's way out
    const hx = (ridgeX ? w : d) / 2, hz = (ridgeX ? d : w) / 2, x0 = x - hx, x1 = x + hx, z0 = z - hz, z1 = z + hz
    const garden = ridgeX ? (nz < 0 ? [x0, z0 - 1.2, x1, z0] : [x0, z1, x1, z1 + 1.2]) : nx < 0 ? [x0 - 1.2, z0, x0, z1] : [x1, z0, x1 + 1.2, z1]
    return { x0, z0, x1, z1, ridgeX, roof: TILES[Math.floor(blockHash(x, z) * TILES.length)], up, garden, h: hash(k + 5) }
  })

  const GW = W + 2 * CM, N = GW * (D + 2 * CM)
  const idx = (i: number, j: number) => (i < -CM || j < -CM || i >= W + CM || j >= D + CM ? -1 : i + CM + (j + CM) * GW)
  const cells: (Area | undefined)[] = []
  for (let j = -CM; j < D + CM; j++) for (let i = -CM; i < W + CM; i++) cells.push(areaAt(m, i, j))
  const C = (i: number, j: number) => cells[idx(i, j)]
  // Steps (4-way) from each cell to the nearest anything (floor, water, cliff), up to 30
  const away = new Uint8Array(N).fill(255), queue: number[] = []
  for (let j = -CM; j < D + CM; j++) for (let i = -CM; i < W + CM; i++) if (C(i, j)) (away[idx(i, j)] = 0), queue.push(i, j)
  for (let q = 0; q < queue.length; q += 2) {
    const i = queue[q], j = queue[q + 1], s = away[idx(i, j)]
    if (s >= 30) continue
    for (const [di, dj] of SIDES) {
      const k = idx(i + di, j + dj)
      if (k >= 0 && away[k] > s + 1) (away[k] = s + 1), queue.push(i + di, j + dj)
    }
  }

  // Yews in the churchyard, willows by the water, pines and broad trees in the woods; up the hills and along the cliffs'
  // tops, more of them; the willows on the lakeside and the orchard's apple trees
  const trees: number[][] = []
  const tree = (x: number, z: number, kind: number, h: number) => trees.push([x, z, TREES[kind][0] + h * TREES[kind][1], kind])
  for (const t of plants) tree(t.x, t.z, !t.tree ? BUSH : Math.hypot(t.x - 14, t.z - 60) < 15 ? YEW : t.z > 84 ? WILLOW : t.wood && blockHash(t.x, t.z) < (t.x > 110 ? 0.4 : 0.1) ? PINE : BROAD, blockHash(t.z, t.x))
  for (let z = -CM + 1; z < D + CM - 1; z += 3.3)
    for (let x = -CM + 1; x < W + CM - 1; x += 3.3) {
      const h = (k: number) => blockHash(x * 1.7 + 23 + k * 3.3, z * 2.9 + k * 7.1)
      const tx = x + (h(0) - 0.5) * 2.64, tz = z + (h(1) - 0.5) * 2.64, i = Math.floor(tx), j = Math.floor(tz), k = idx(i, j)
      if (k < 0) continue
      const c = cells[k]
      if (c) {
        if (c.kind !== 'land' || c.y < 12) continue
        let edge = 99
        for (let d = 1; d < 14 && edge === 99; d++)
          for (const [di, dj] of SIDES) {
            const o = C(i + di * d, j + dj * d)
            if (o?.over === undefined && (o?.kind !== 'land' || o.y !== c.y)) edge = d
          }
        if (edge >= 2 && edge <= 12 && h(2) < 0.55) tree(tx, tz, h(3) < 0.45 ? PINE : BROAD, h(4))
      } else if (away[k] >= 2 && vnoise(tx * 0.045 + 2, tz * 0.045 + 5) + 0.3 * smooth(away[k], 2, 24) >= 0.55 && h(2) < 0.8) tree(tx, tz, h(3) < 0.3 ? PINE : BROAD, h(4))
    }
  for (const [x, z] of [[45.5, 82.2], [66.8, 79], [44.4, 76.4]]) tree(x, z, WILLOW, 0.5)
  for (const [x, z] of [[82.6, 50], [86.8, 53.6], [90.8, 51.4], [89.6, 56.6], [81.8, 57.6]]) tree(x, z, APPLE, 0.5)
  return { houses, trees }
}

function hmDefs(defs: SVGDefsElement, id: number, m: GameMap, W: number, D: number, trails: Area[]) {
  const pat = (key: string, w: number, h: number, ...kids: SVGElement[]) => {
    const p = svg('pattern', { id: `hm-${key}-${id}`, width: w, height: h, patternUnits: 'userSpaceOnUse' })
    p.append(...kids)
    return p
  }
  const dot = (cx: number, cy: number, fill: string) => svg('circle', { cx, cy, r: 0.13, fill })
  // Cobbles, in staggered rows
  const cobbles = (key: string, base: string, stone: string, line: string) =>
    pat(key, 1.5, 1.5,
      svg('rect', { width: 1.5, height: 1.5, fill: base }),
      svg('path', { d: 'M0.08,0.08h0.6v0.6h-0.6zM0.83,0.08h0.6v0.6h-0.6zM-0.3,0.83h0.6v0.6h-0.6zM0.45,0.83h0.6v0.6h-0.6zM1.2,0.83h0.6v0.6h-0.6z', fill: stone, stroke: line, 'stroke-width': 0.05, 'stroke-linejoin': 'round' }),
    )
  const doors = doorways(id, W, D, trails) // and the gates out onto the meadows
  for (const [x, z] of m.gates ?? []) doors.append(svg('circle', { cx: x, cy: z, r: 1.6, fill: '#000000' }))
  const awning = (k: number, c: string) => pat(`aw${k}`, 0.6, 0.6, svg('rect', { width: 0.6, height: 0.6, fill: '#efe6d2' }), svg('rect', { width: 0.3, height: 0.6, fill: c }))
  defs.append(
    // The meadow: grass in patches, wildflowers in it
    pat('meadow', 10, 10,
      svg('rect', { width: 10, height: 10, fill: MEADOW }),
      svg('circle', { cx: 2.5, cy: 3, r: 2, fill: '#55733a' }),
      svg('circle', { cx: 7, cy: 7.5, r: 1.6, fill: '#64843f' }),
      svg('circle', { cx: 8.2, cy: 1.8, r: 0.9, fill: '#53703a' }),
      dot(4.6, 6.2, BLOOMS[1]), dot(1.2, 8.4, BLOOMS[2]), dot(6.4, 1.1, BLOOMS[0]), dot(9.1, 4.6, BLOOMS[3]), dot(3.3, 0.6, BLOOMS[2]),
    ),
    // Mown grass, striped
    pat('turf', 4, 4, svg('rect', { width: 4, height: 4, fill: '#68893f' }), svg('rect', { width: 2, height: 4, fill: '#6f9245' })),
    roughPat(`hm-down-${id}`, '#5a763a', '#526c35', '#648240', 8), // the cliffs' tops
    // The quarry's benches, cut in blocks
    pat('bench', 5, 3,
      svg('rect', { width: 5, height: 3, fill: '#cbc2aa' }),
      svg('rect', { x: 2.2, y: 0.2, width: 1.6, height: 1.1, fill: '#d4cbb4' }),
      svg('path', { d: 'M0,0H5M0,1.5H5M2,0V1.5M4.2,1.5V3M0.9,1.5V3', fill: 'none', stroke: '#9c937c', 'stroke-width': 0.1 }),
    ),
    // Water, clear and green-blue, glinting
    pat('water', 9, 4,
      svg('rect', { width: 9, height: 4, fill: '#33666a' }),
      svg('path', { d: 'M1,1h2.4M5.4,2.8h2', stroke: '#a8d4cc', 'stroke-opacity': 0.35, 'stroke-width': 0.14, 'stroke-linecap': 'round' }),
      svg('path', { d: 'M3.6,3.4h1.4M7.4,0.8h1', stroke: '#24555a', 'stroke-width': 0.14, 'stroke-linecap': 'round' }),
    ),
    cobbles('cobble', '#7e7668', '#a49a88', '#5e584c'),
    cobbles('cobble2', '#7a7062', '#9e927e', '#5a5246'),
    cobbles('lane', '#767068', '#9a9284', '#5a564e'),
    tilePat(`hm-paving-${id}`, '#aca492', '#a49c8a', '#b4ac9a', '#7a7262'),
    tilePat(`hm-flags-${id}`, '#a29a88', '#99917f', '#aaa290', '#6e6656'),
    roughPat(`hm-earth-${id}`, '#9a8264', '#8e7658', '#a68e70'),
    roughPat(`hm-dust-${id}`, '#beb39c', '#b2a790', '#c8bea8'),
    roughPat(`hm-soil-${id}`, '#6e5238', '#62482f', '#7a5e42'),
    roughPat(`hm-track-${id}`, '#a08a6a', '#94805f', '#ab9676', 4),
    roughPat(`hm-cave-${id}`, '#4e6266', '#465a5e', '#5a7074', 4),
    awning(0, '#c8302a'), awning(1, '#3a7a4a'), awning(2, '#344e8a'),
    planks(id), glow('fire', '#ff8a40', id), glow('bell', '#ff3040', id), glow('lit', '#ffc070', id), glow('crystal', '#60e0e8', id), doors,
  )
}

// The floors, as in the game: cobbles on the green, the market and the village's lanes, earth on the field tracks,
// flags in the abbey and up the tower, boards in the inn and on the jetties, turf in the churchyard, the orchard and by
// the mere
const HM_FLOOR: Record<string, string> = { Square: 'hm-cobble', Market: 'hm-cobble2', Watermill: 'hm-paving', Windmill: 'hm-earth', Quarry: 'hm-dust', Chapel: 'hm-flags', Inn: 'tt-planks', Allotments: 'hm-soil', Cemetery: 'hm-turf', Orchard: 'hm-turf', Lakeside: 'hm-turf', Lookout: 'hm-flags', Stones: 'hm-turf', School: 'tt-planks', Smithy: 'hm-flags', Grotto: 'hm-cave', Farm: 'hm-earth', Castle: 'hm-flags', Station: 'hm-paving', Woods: 'hm-soil', Island: 'hm-turf' }
const hmFloor = (a: Area, id: number) =>
  `url(#${a.kind === 'bridge' ? (boarded(a) ? 'tt-planks' : 'hm-flags') : a.over !== undefined ? 'hm-cave' : a.path ? (village(a.x + a.w / 2, a.z + a.d / 2) ? 'hm-lane' : 'hm-track') : HM_FLOOR[a.name] ?? 'hm-paving'}-${id})`

// What runs along a lane, where the map has it walled: hedges in the village; past it dry-stone walls or hedgerows, a
// stretch at a time. Each a few strokes, one over the other, as wide as it says.
const LANE_EDGE: Record<string, [string, number, Record<string, string | number>?][]> = {
  hedge: [[HINK, 0.95], ['#36532a', 0.75], ['#4b6e34', 0.4, { 'stroke-dasharray': '0.7 0.3 0.4 0.35' }]],
  wall: [[HINK, 0.6], ['#7e786a', 0.45], ['#a29a88', 0.3, { 'stroke-dasharray': '0.45 0.1 0.7 0.1 0.3 0.1' }]],
  row: [[HINK, 1.1], ['#33502a', 0.9], ['#44663a', 0.5, { 'stroke-dasharray': '0.9 0.4 0.5 0.3' }]],
}
function hmLanes(g: SVGGElement, m: GameMap, trails: Area[], id: number) {
  const { stands } = grid(m)
  const layers = [sheet(), sheet(), sheet()]
  for (const a of trails) {
    if (a.kind) continue
    const p = a.path!
    for (let k = 1; k < p.length; k++) {
      const [ax, az] = p[k - 1], [bx, bz] = p[k], L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L)), nx = -(bz - az) / L, nz = (bx - ax) / L
      for (const side of [-1, 1]) {
        // stretches of it: from where it starts until it changes
        let from = 0, kind = ''
        for (let q = 0; q <= n; q++) {
          const mx = ax + ((bx - ax) * (q + 0.5)) / n, mz = az + ((bz - az) * (q + 0.5)) / n, o = (a.r! + 0.6) * side
          const now = q < n && stands(Math.floor(mx + nx * o), Math.floor(mz + nz * o)) === 'wall' ? (village(mx, mz) ? 'hedge' : blockHash(Math.floor(mx / 9), Math.floor(mz / 9)) < 0.55 ? 'wall' : 'row') : ''
          if (now === kind) continue
          const e = (a.r! + 0.4) * side, P = (t: number) => [ax + ((bx - ax) * t) / n + nx * e, az + ((bz - az) * t) / n + nz * e] as const
          if (kind) LANE_EDGE[kind].forEach(([stroke, width, more], l) => layers[l].add({ fill: 'none', stroke, 'stroke-width': width, 'stroke-linecap': l ? 'butt' : 'round', ...more }, dLine(...P(from), ...P(q))))
          ;(from = q), (kind = now)
        }
      }
    }
  }
  for (const l of layers) l.into(g)
  for (const a of trails) {
    const w = a.r! * 2
    const line = (stroke: string, width: number, more: Record<string, string | number> = {}) =>
      svg('polyline', { points: pts(a), fill: 'none', stroke, 'stroke-width': f2(width), 'stroke-linejoin': 'round', ...more })
    if (a.kind === 'bridge') {
      // the jetty's and the boardwalks' boards out over the mere, their shadow on the water; the tower's stone stair, a tread at each step
      const jetty = boarded(a)
      if (jetty) g.append(svg('polyline', { points: pts(a), fill: 'none', stroke: '#000000', 'stroke-opacity': 0.3, 'stroke-width': w, transform: 'translate(0.35 0.5)' }))
      g.append(line(HINK, w + 0.4), line(jetty ? '#5a4430' : '#8e8676', w + 0.25), line(hmFloor(a, id), w))
      const p = a.path!
      for (let i = 1; i < p.length; i++) appendTicks(g, p[i - 1][0], p[i - 1][1], p[i][0], p[i][1], jetty ? 0.8 : 0.5, a.r!, { stroke: jetty ? PLANK_LINE : HINK, 'stroke-opacity': jetty ? 1 : 0.55, 'stroke-width': jetty ? 0.1 : 0.08 })
      if (a.name === 'Lakeside') for (const z of [90.5, 94.8]) g.append(svg('circle', { cx: 57.9, cy: z, r: 0.14, fill: '#4a3a2a', stroke: HINK, 'stroke-width': 0.05 }))
    } else g.append(...(a.over !== undefined ? [line(HINK, w + 0.9)] : []), line(hmFloor(a, id), w, { 'stroke-linecap': 'butt' }))
  }
}

// What stands along a place's edge: a kerb round the green and the market, post and rail round the windmill's yard and the
// orchard, a white picket round the allotments, the abbey's broken walls with ivy on them, dry-stone walls round the
// churchyard and the mill, reeds round the lakeside and the island, the halls' walls, the castle's, the grotto's rock
function hmEdge(g: SVGGElement, a: Area) {
  const s = (stroke: string, width: number, more: Record<string, string | number> = {}) => g.append(shapeEl(a, { fill: 'none', stroke, 'stroke-width': width, ...more }))
  const ruin = { 'stroke-dasharray': '5 0.6 2.4 1.6 3.2 0.5 4 2.2' }
  const dry = { 'stroke-dasharray': '0.45 0.1 0.7 0.1 0.3 0.1' }
  if (a.name === 'Square' || a.name === 'Market') s('#6e6858', 0.6), s('#9a9284', 0.4)
  else if (a.name === 'Windmill' || a.name === 'Orchard') s('#5a4430', 0.14), s('#4a3626', 0.38, { 'stroke-dasharray': '0.22 1.8' })
  else if (a.name === 'Allotments') s(HINK, 0.34), s('#e8e2d4', 0.22, { 'stroke-dasharray': '0.14 0.16' })
  else if (a.name === 'Chapel') s(HINK, 1.5, ruin), s('#a8a090', 1.2, ruin), s('#4a6a30', 1.3, { 'stroke-dasharray': '1.2 2.6 0.8 4.4' })
  else if (a.name === 'Cemetery' || a.name === 'Watermill') s(HINK, 1.1), s('#7e786a', 0.9), s('#a29a88', 0.7, dry)
  else if (a.name === 'Lakeside' || a.name === 'Island') s('#4e6e2e', 1.2, { 'stroke-dasharray': '0.15 0.25 0.1 0.3' }), s('#7a9a44', 0.8, { 'stroke-dasharray': '0.1 0.45', 'stroke-dashoffset': 0.2 })
  else if (a.name === 'Inn') s(HINK, 1.1), s('#e0d6c2', 0.85), s('#4a3322', 0.85, { 'stroke-dasharray': '0.22 1.6' })
  else if (a.name === 'School') s(HINK, 1.1), s('#9a5a44', 0.85), s('#b8745c', 0.85, { 'stroke-dasharray': '0.5 0.1' })
  else if (a.name === 'Smithy') s(HINK, 1.1), s('#8e877a', 0.85), s('#a8a194', 0.6, dry)
  else if (a.name === 'Castle') s(HINK, 2), s('#9a9488', 1.7), s('#b8b2a4', 1.7, { 'stroke-dasharray': '0.8 0.7' }), s('#8a8478', 0.8)
  else if (a.name === 'Grotto') s(HINK, 1.4), s('#6e7876', 1.1), s('#8a9492', 0.8, { 'stroke-dasharray': '1.1 0.3 0.6 0.4' })
  else if (a.name === 'Station') s(HINK, 0.5), s('#c8c0ae', 0.34)
  else if (a.name === 'Farm') s('#7a6244', 0.4, { 'stroke-dasharray': '1.4 0.5 0.7 0.9' })
}

// A rect clipped to CM past the plan (the north cliffs and the mere run on for a hundred metres)
const clampA = (a: Area, W: number, D: number): Area => {
  if (a.oval || a.path) return a
  const x0 = Math.max(a.x, -CM - 2), z0 = Math.max(a.z, -CM - 2), x1 = Math.min(a.x + a.w, W + CM + 2), z1 = Math.min(a.z + a.d, D + CM + 2)
  return { ...a, x: x0, z: z0, w: Math.max(0, x1 - x0), d: Math.max(0, z1 - z0) }
}

// The water: the mere along the south, a shingle shore and reeds along it; the millpond in its ring of stones
function hmWater(g: SVGGElement, m: GameMap, id: number, W: number, D: number) {
  for (const a of m.areas) {
    if (a.kind !== 'water' || a.path) continue
    if (a.oval) {
      g.append(
        shapeEl(a, { fill: `url(#hm-water-${id})` }),
        shapeEl(a, { fill: 'none', stroke: HINK, 'stroke-width': 1.3 }),
        shapeEl(a, { fill: 'none', stroke: '#8a8474', 'stroke-width': 1, 'stroke-dasharray': '0.8 0.22 0.5 0.2' }),
      )
      continue
    }
    const b = clampA(a, W, D)
    g.append(
      svg('rect', { x: b.x, y: b.z - 1, width: b.w, height: 1.2, fill: '#b5aa8e' }),
      svg('line', { x1: b.x, y1: b.z - 0.45, x2: b.x + b.w, y2: b.z - 0.45, stroke: '#8e846c', 'stroke-width': 0.5, 'stroke-dasharray': '0.18 0.35 0.12 0.5' }),
      shapeEl(b, { fill: `url(#hm-water-${id})` }),
      svg('rect', { x: b.x, y: b.z, width: b.w, height: 1.8, fill: '#5a9a92', 'fill-opacity': 0.3 }),
      svg('line', { x1: b.x, y1: b.z, x2: b.x + b.w, y2: b.z, stroke: HINK, 'stroke-width': 0.16 }),
      svg('line', { x1: b.x, y1: b.z - 1.1, x2: b.x + b.w, y2: b.z - 1.1, stroke: '#4e6e2e', 'stroke-width': 0.6, 'stroke-dasharray': '0.12 0.3 0.1 1.4 0.14 0.25 0.1 2.2' }),
    )
  }
}

// The cliffs: limestone, a face inked round each shelf and hatched down it, their tops grassy (the quarry's benches bare
// cut stone), each height in turn from the lowest drawn first, its shadow thrown down and to the right
function hmCliffs(g: SVGGElement, m: GameMap, id: number, W: number, D: number) {
  const lands = m.areas.filter(a => a.kind === 'land' && a.y > 1).reverse().map(a => ({ ...clampA(a, W, D), cut: a.y < 10 && !a.oval })) // (the rest: landmarks' ground)
  for (const key of [...new Set(lands.map(a => a.y * 2 + +a.cut))].sort((p, q) => p - q)) {
    const ls = lands.filter(a => a.y * 2 + +a.cut === key), { cut, y } = ls[0]
    const shadow = svg('g', { opacity: 0.32 })
    for (const a of ls) shadow.append(shapeEl(a, { fill: '#000000' }, f2(0.5 + y * 0.1), f2(0.8 + y * 0.14)))
    g.append(shadow)
    for (const a of ls) g.append(shapeEl(a, { fill: 'none', stroke: HINK, 'stroke-width': 2.9 }))
    for (const a of ls) g.append(shapeEl(a, { fill: 'none', stroke: cut ? '#d2cab4' : '#aaa28c', 'stroke-width': 2.5 }))
    for (const a of ls) g.append(shapeEl(a, { fill: 'none', stroke: cut ? '#8e866e' : '#6e675a', 'stroke-width': 2.5, 'stroke-dasharray': '0.12 0.5' }))
    for (const a of ls) g.append(shapeEl(a, { fill: `url(#hm-${cut ? 'bench' : 'down'}-${id})` }))
  }
  // the beck on the cliffs' top, pouring over into the millpond: white water down the face, foam at its foot
  for (const a of m.areas) {
    if (a.kind !== 'water' || !a.path) continue
    const p = a.path.map(q => [q[0], Math.max(q[1], -CM - 2)]), w = a.r! * 2
    const line = (stroke: string, width: number, more: Record<string, string | number> = {}) =>
      svg('polyline', { points: p.map(q => q.join(',')).join(' '), fill: 'none', stroke, 'stroke-width': width, ...more })
    g.append(line(HINK, w + 0.9), line('#8a8474', w + 0.6), line(`url(#hm-water-${id})`, w), line('#cfe8e4', w * 0.3, { 'stroke-opacity': 0.4, 'stroke-dasharray': '1.6 2' }))
    const [x, z] = p[p.length - 1]
    let streaks = ''
    for (let k = 0; k < 7; k++) streaks += dLine(x - 1.35 + k * 0.45, z - 0.6 + hash(k + 3) * 0.4, x - 1.35 + k * 0.45, z + 1.2 + hash(k + 9) * 0.5)
    g.append(
      svg('rect', { x: x - 1.6, y: z - 0.6, width: 3.2, height: 2, fill: '#b4d0d8' }),
      svg('path', { d: streaks, stroke: '#f8fcff', 'stroke-width': 0.18, 'stroke-linecap': 'round' }),
      svg('ellipse', { cx: x, cy: z + 1.6, rx: 2.2, ry: 0.8, fill: '#eef6f8', 'fill-opacity': 0.55 }),
    )
  }
}

// A house from above, as the game builds them: its two roof pitches (the one toward the light paler) under a ridge
// along the street, the courses of tiles, a chimney at one end; its front garden down to the street with flowers in it
// and a path to the door; its shadow down and to the right, longer for each storey
function hmHouses(g: SVGGElement, houses: House[]) {
  const shadows = sheet(), roofs = sheet(), lines = sheet(), gardens = sheet(), ink = sheet()
  for (const h of houses) {
    const [gx0, gz0, gx1, gz1] = h.garden
    if (gx1 - gx0 > 0.5 && gz1 - gz0 > 0.5) {
      gardens.add({ fill: '#5f8a3c' }, dRect(gx0, gz0, gx1, gz1))
      const mx = (gx0 + gx1) / 2, mz = (gz0 + gz1) / 2
      if (h.ridgeX) gardens.add({ fill: 'none', stroke: '#b0a690', 'stroke-width': 0.7 }, dLine(mx, gz0, mx, gz1))
      else gardens.add({ fill: 'none', stroke: '#b0a690', 'stroke-width': 0.7 }, dLine(gx0, mz, gx1, mz))
      for (let k = 0; k < 6; k++) {
        const t = hash(h.h * 97 + k), u = hash(h.h * 53 + k * 7)
        const x = h.ridgeX ? gx0 + 0.4 + t * (gx1 - gx0 - 0.8) : gx0 + 0.25 + u * (gx1 - gx0 - 0.5)
        const z = h.ridgeX ? gz0 + 0.25 + u * (gz1 - gz0 - 0.5) : gz0 + 0.4 + t * (gz1 - gz0 - 0.8)
        if (Math.abs(h.ridgeX ? x - mx : z - mz) > 0.6) gardens.add({ fill: BLOOMS[k % BLOOMS.length] }, dCirc(x, z, 0.16))
      }
    }
    const e = 0.3, x0 = h.x0 - e, z0 = h.z0 - e, x1 = h.x1 + e, z1 = h.z1 + e
    const dx = 0.3 + h.up * 0.45, dz = 0.45 + h.up * 0.7
    shadows.add({ fill: '#000000', 'fill-opacity': 0.32 }, `M${f2(x0)},${f2(z0)}H${f2(x1)}L${f2(x1 + dx)},${f2(z0 + dz)}V${f2(z1 + dz)}H${f2(x0 + dx)}L${f2(x0)},${f2(z1)}Z`)
    const c = parseInt(h.roof.slice(1), 16), lit = shade(c, 1.15), dim = shade(c, 0.8)
    let courses = ''
    if (h.ridgeX) {
      const zm = (z0 + z1) / 2
      roofs.add({ fill: lit }, dRect(x0, z0, x1, zm)), roofs.add({ fill: dim }, dRect(x0, zm, x1, z1))
      for (let z = z0 + 0.45; z < z1 - 0.2; z += 0.45) courses += dLine(x0, z, x1, z)
      ink.add({ fill: 'none', stroke: HINK, 'stroke-width': 0.14 }, dLine(x0, zm, x1, zm))
      const cx = h.h < 0.5 ? x0 + 1.2 : x1 - 1.2
      ink.add({ fill: '#000000', 'fill-opacity': 0.3 }, dRect(cx - 0.35 + 0.25, zm - 0.35 + 0.4, cx + 0.35 + 0.25, zm + 0.35 + 0.4))
      ink.add({ fill: '#7a6a5a', stroke: HINK, 'stroke-width': 0.1 }, dRect(cx - 0.35, zm - 0.35, cx + 0.35, zm + 0.35))
    } else {
      const xm = (x0 + x1) / 2
      roofs.add({ fill: lit }, dRect(x0, z0, xm, z1)), roofs.add({ fill: dim }, dRect(xm, z0, x1, z1))
      for (let x = x0 + 0.45; x < x1 - 0.2; x += 0.45) courses += dLine(x, z0, x, z1)
      ink.add({ fill: 'none', stroke: HINK, 'stroke-width': 0.14 }, dLine(xm, z0, xm, z1))
      const cz = h.h < 0.5 ? z0 + 1.2 : z1 - 1.2
      ink.add({ fill: '#000000', 'fill-opacity': 0.3 }, dRect(xm - 0.35 + 0.25, cz - 0.35 + 0.4, xm + 0.35 + 0.25, cz + 0.35 + 0.4))
      ink.add({ fill: '#7a6a5a', stroke: HINK, 'stroke-width': 0.1 }, dRect(xm - 0.35, cz - 0.35, xm + 0.35, cz + 0.35))
    }
    lines.add({ fill: 'none', stroke: '#000000', 'stroke-opacity': 0.2, 'stroke-width': 0.06 }, courses)
    lines.add({ fill: 'none', stroke: HINK, 'stroke-width': 0.18 }, dRect(x0, z0, x1, z1))
  }
  for (const s of [gardens, shadows, roofs, lines, ink]) s.into(g)
}

// The trees from above: their shadows, then each crown's ink outline under its leaves (so a wood's canopy reads as one),
// then the leaves (three lobes on the big ones), their lit tops, the apples
function hmTrees(g: SVGGElement, trees: number[][]) {
  const shadows = sheet(), ink = sheet(), leaves = sheet(), tops = sheet()
  for (const [x, z, r, k] of trees) {
    const [, , leaf, lit, s] = TREES[k]
    shadows.add({ fill: '#000000', 'fill-opacity': 0.3 }, dCirc(x + 0.3 + r * 0.35 * s, z + 0.45 + r * 0.5 * s, r * 1.02, f1))
    const lobes = k === BROAD || k === WILLOW || k === BUSH
      ? [0, 1, 2].map(n => {
          const t = hash(x * 3 + z) * 6.3 + n * 2.1
          return [x + Math.cos(t) * r * 0.4, z + Math.sin(t) * r * 0.4, r * 0.66]
        })
      : [[x, z, r]]
    const tone = k === BROAD && hash(x + z * 7) > 0.5 ? '#46722e' : leaf
    for (const [lx, lz, lr] of lobes) ink.add({ fill: HINK }, dCirc(lx, lz, lr + 0.16, f1)), leaves.add({ fill: tone }, dCirc(lx, lz, lr, f1))
    tops.add({ fill: lit, 'fill-opacity': 0.75 }, dCirc(x - r * 0.24, z - r * 0.24, r * 0.36, f1))
    if (k === APPLE) for (let n = 0; n < 6; n++) tops.add({ fill: n % 4 ? '#c8302a' : '#d8b838' }, dCirc(x + Math.cos(n * 1.7 + x) * r * 0.62, z + Math.sin(n * 1.7 + x) * r * 0.62, 0.13))
  }
  for (const s of [shadows, ink, leaves, tops]) s.into(g)
}

// What's in each place: the market cross, the flower tubs and the clock on the green; the market's stalls under striped
// awnings; the quarry's blocks, crane, cart on its rails and saw bench; the abbey's altar and pews; the inn's long
// tables, bar, barrels and hearth; the churchyard's graves on either side of its paths; the allotments' beds of
// cabbages, bean poles and scarecrow; the orchard's hives; the lakeside's benches and boats
function hmInterior(g: SVGGElement, a: Area, m: GameMap, id: number) {
  const busy = (x: number, z: number) => [...m.stations, ...m.vents, ...m.screens, ...m.fixes].some(p => Math.hypot(p.x - x, p.z - z) < 1.4)
  const S = sheet()
  const item = (fill: string, d: string, line = 0.08) => S.add({ fill, stroke: HINK, 'stroke-width': line }, d)
  const shadow = (d: string) => S.add({ fill: '#000000', 'fill-opacity': 0.3 }, d)
  const cx = a.x + a.w / 2, cz = a.z + a.d / 2
  if (a.name === 'Square') {
    const x = 45.6, z = 46.4
    shadow(dCirc(x + 0.4, z + 0.6, 1.6))
    for (const [r, c] of [[1.6, '#a8a090'], [1.25, '#b0a896'], [0.9, '#b8b09e']] as const) item(c, dCirc(x, z, r))
    item('#c4bcaa', dRect(x - 0.4, z - 0.12, x + 0.4, z + 0.12)), item('#c4bcaa', dRect(x - 0.12, z - 0.4, x + 0.12, z + 0.4))
    for (const [tx, tz] of [[43.4, 48.3], [47.8, 48.3], [43.4, 44.5]]) {
      item('#6a4e34', dCirc(tx, tz, 0.45))
      for (let k = 0; k < 5; k++) S.add({ fill: BLOOMS[(k + tx) % BLOOMS.length | 0] }, dCirc(tx + Math.cos(k * 1.26) * 0.22, tz + Math.sin(k * 1.26) * 0.22, 0.13))
    }
    S.add({ fill: 'none', stroke: '#000000', 'stroke-opacity': 0.3, 'stroke-width': 0.2 }, dLine(61, 47.2, 62.2, 49)), item('#3a4a40', dRect(60.6, 47.1, 61.4, 47.3)), item(IRON, dCirc(61, 47.2, 0.12))
  }
  if (a.name === 'Market')
    [[56.5, 58.2], [56.5, 65.6], [45.5, 65.4]].forEach(([x, z], k) => {
      const yaw = Math.round(Math.atan2(x - cx, z - cz) / (Math.PI / 2)) * (Math.PI / 2)
      const st = svg('g', { transform: `translate(${x} ${z}) rotate(${f2((-yaw * 180) / Math.PI)})` })
      st.append(
        svg('rect', { x: -1.6 + 0.6, y: -1 + 0.9, width: 3.2, height: 2, fill: '#000000', 'fill-opacity': 0.3 }),
        svg('rect', { x: -1.6, y: -1, width: 3.2, height: 2, fill: `url(#hm-aw${k}-${id})`, stroke: HINK, 'stroke-width': 0.1 }),
        svg('line', { x1: -1.6, y1: -1, x2: 1.6, y2: -1, stroke: HINK, 'stroke-width': 0.2 }),
        svg('line', { x1: -1.6, y1: 0, x2: 1.6, y2: 0, stroke: '#000000', 'stroke-opacity': 0.25, 'stroke-width': 0.08 }),
      )
      for (let n = 0; n < 4; n++) for (let q = 0; q < 3; q++) st.append(svg('circle', { cx: f2(-1.1 + n * 0.72 + (q - 1) * 0.18), cy: f2(-1.35 + (q % 2) * 0.14), r: 0.13, fill: ['#c8302a', '#d8b838', '#6aa83a', '#b07848'][n] }))
      g.append(st)
    })
  if (a.name === 'Quarry') {
    for (const [x, z] of [[91.5, 13], [93.8, 12.6], [92.4, 15.4]]) {
      shadow(dRect(x - 0.65 + 0.4, z - 0.42 + 0.6, x + 0.65 + 0.4, z + 0.42 + 0.6))
      item('#ccc4ae', dRect(x - 0.65, z - 0.42, x + 0.65, z + 0.42))
      if (hash(x) < 0.7) item('#e0d8c4', dRect(x - 0.5, z - 0.32, x + 0.5, z + 0.36))
    }
    // the rails, the cart on them loaded with stone
    let ties = ''
    for (let x = 76; x < 84.4; x += 0.8) ties += dLine(x, 12.9, x, 14.3)
    S.add({ fill: 'none', stroke: '#5a4834', 'stroke-width': 0.2 }, ties)
    S.add({ fill: 'none', stroke: '#4a4642', 'stroke-width': 0.08 }, dLine(75.6, 13.15, 84.4, 13.15) + dLine(75.6, 14.05, 84.4, 14.05))
    shadow(dRect(79.4, 13.5, 81.4, 14.7)), item('#6a5440', dRect(79, 13, 81, 14.2))
    for (let k = 0; k < 4; k++) item('#d8d0bc', dRect(79.3 + k * 0.38, 13.3 + hash(k) * 0.3, 79.6 + k * 0.38, 13.7 + hash(k) * 0.3), 0.05)
    // the saw bench, its blade
    shadow(dRect(94, 10.2, 96, 11.2)), item('#6a5440', dRect(93.6, 9.6, 95.6, 10.6)), S.add({ fill: 'none', stroke: '#c4c4c0', 'stroke-width': 0.08 }, dLine(94.15, 10.1, 95.05, 10.1))
  }
  if (a.name === 'Chapel') {
    // grass growing up between the flags, the altar with flowers on it, the pews
    for (let k = 0; k < 9; k++) S.add({ fill: '#6a8a44', 'fill-opacity': 0.55 }, dCirc(a.x + 1.5 + hash(k * 3 + 1) * (a.w - 3), a.z + 1.5 + hash(k * 3 + 2) * (a.d - 3), 0.5 + hash(k * 3) * 0.9))
    shadow(dRect(13.5, 38.6, 14.5, 41)), item('#bcb4a4', dRect(13.2, 38.2, 14.2, 40.6))
    for (let k = 0; k < 6; k++) S.add({ fill: BLOOMS[k % 3] }, dCirc(13.7, 38.6 + k * 0.34, 0.12))
    for (const z of [35.2, 37.4]) for (const [x0, x1] of [[15.6, 18.2], [20, 22.6]]) item('#6a5038', dRect(x0, z - 0.22, x1, z + 0.24)), S.add({ fill: '#4a3626' }, dRect(x0, z + 0.14, x1, z + 0.24))
  }
  if (a.name === 'Inn') {
    for (const z of [29.6, 34.4]) {
      item('#5a3e28', dRect(79.6, z - 0.9, 84.4, z - 0.6)), item('#5a3e28', dRect(79.6, z + 0.6, 84.4, z + 0.9))
      item('#6a4a30', dRect(79.4, z - 0.45, 84.6, z + 0.45))
      for (let k = 0; k < 4; k++) S.add({ fill: '#c8a060', stroke: HINK, 'stroke-width': 0.03 }, dCirc(80.2 + k * 1.3, z + (hash(k + z) - 0.5) * 0.4, 0.08))
    }
    item('#6a4a30', dRect(92.7, 29.3, 94, 34.7)) // the bar
    for (let k = 0; k < 4; k++) item('#6a4a2e', dRect(89.4 + k * 0.85 - 0.36, 38.05, 89.4 + k * 0.85 + 0.36, 38.85)), S.add({ fill: 'none', stroke: '#3a3836', 'stroke-width': 0.05 }, dLine(89.04 + k * 0.85, 38.2, 89.76 + k * 0.85, 38.2) + dLine(89.04 + k * 0.85, 38.7, 89.76 + k * 0.85, 38.7))
    item('#8a8070', dRect(89.3, 25, 91.7, 25.9)), S.add({ fill: '#1a1410' }, dRect(89.75, 25.3, 91.25, 25.9)) // the hearth
    for (const x of [80.2, 83.8]) g.append(svg('circle', { cx: x, cy: 32, r: 1.8, fill: `url(#tt-lit-${id})` }))
  }
  if (a.name === 'Cemetery') {
    S.add({ fill: 'none', stroke: '#a89e88', 'stroke-width': 2 }, dLine(14.6, 52.8, 14.6, 67.2))
    S.add({ fill: 'none', stroke: '#a89e88', 'stroke-width': 1.4 }, dLine(14.6, 61.4, 23.6, 61.4))
    const rx = a.w / 2, rz = a.d / 2
    for (let z = a.z + 2.1; z < a.z + a.d - 1; z += 2.3)
      for (let x = a.x + 1.8; x < a.x + a.w - 1; x += 1.7) {
        if (Math.abs(x - cx - 0.6) < 2.1 || Math.abs(z - 61.4) < 1.3 || ((x - cx) / (rx - 1)) ** 2 + ((z + 0.9 - cz) / (rz - 1)) ** 2 > 1 || busy(x, z + 0.8)) continue
        S.add({ fill: '#557236', 'fill-opacity': 0.7 }, dRect(x - 0.4, z + 0.15, x + 0.4, z + 1.8))
        item(['#a29c90', '#b0aa9c', '#968f82', '#bab4a6'][(x * 7 + z) % 4 | 0], dRect(x - 0.36, z - 0.1, x + 0.36, z + 0.12), 0.06)
        if (hash(x * 3 + z) < 0.35) S.add({ fill: BLOOMS[(x + z) % BLOOMS.length | 0] }, dCirc(x, z + 0.5, 0.14))
      }
    const fallen = svg('rect', { x: 9.86, y: 59.16, width: 0.68, height: 0.88, fill: '#a29c90', stroke: HINK, 'stroke-width': 0.06, transform: 'rotate(-23 10.2 59.6)' })
    g.append(fallen)
  }
  if (a.name === 'Allotments') {
    for (const x of [10, 13, 19, 22]) {
      shadow(dRect(x - 0.45, 75.1, x + 0.75, 81.1)), item('#6a5440', dRect(x - 0.6, 74.8, x + 0.6, 80.8)), S.add({ fill: '#4a3424' }, dRect(x - 0.48, 74.92, x + 0.48, 80.68))
      for (let z = 75.3; z < 80.5; z += 0.6) for (const s of [-1, 1]) S.add({ fill: x % 2 ? '#5a8a30' : '#7a9a34', stroke: '#2a3a18', 'stroke-width': 0.04 }, dCirc(x + s * 0.25, z, 0.17))
    }
    for (const x of [13, 19]) item('#7a6a50', dCirc(x, 81.6, 0.45)), S.add({ fill: 'none', stroke: '#5a4a34', 'stroke-width': 0.06 }, dLine(x - 0.4, 81.2, x + 0.4, 82) + dLine(x + 0.4, 81.2, x - 0.4, 82)), S.add({ fill: '#5a8a30' }, dCirc(x, 81.6, 0.2))
    // the scarecrow, its arms out
    shadow(dRect(20.1, 85.3, 21.9, 85.5)), item('#5a4630', dRect(19.8, 84.96, 21.4, 85.04), 0.04), item('#7a4a3a', dRect(20.3, 84.85, 20.9, 85.15), 0.05), item('#c8a048', dCirc(20.6, 85, 0.3), 0.05)
    // the shed's tin roof, the water butt
    shadow(dRect(1.9, 74.5, 5.7, 79.3)), item('#7a6e5e', dRect(1.3, 73.9, 5.1, 78.7), 0.14)
    let ribs = ''
    for (let x = 1.6; x < 5.1; x += 0.35) ribs += dLine(x, 73.9, x, 78.7)
    S.add({ fill: 'none', stroke: '#5e5446', 'stroke-width': 0.05 }, ribs)
    item('#5a4430', dCirc(6.6, 73.2, 0.38)), S.add({ fill: '#2a3a3a' }, dCirc(6.6, 73.2, 0.26))
  }
  if (a.name === 'Orchard') for (const [x, z] of [[92.6, 49.6], [93.4, 51.2]]) shadow(dRect(x - 0.15, z, x + 0.45, z + 0.6)), item('#ece6d8', dRect(x - 0.3, z - 0.3, x + 0.3, z + 0.3), 0.06), S.add({ fill: 'none', stroke: '#b8b0a0', 'stroke-width': 0.05 }, dRect(x - 0.18, z - 0.18, x + 0.18, z + 0.18))
  if (a.name === 'Lakeside' && !a.path) {
    for (const [x, z] of [[50.5, 84.8], [61.5, 85.2]]) item('#7a5a3e', dRect(x - 0.8, z - 0.22, x + 0.8, z + 0.22), 0.06), S.add({ fill: '#5a3e28' }, dRect(x - 0.8, z - 0.24, x + 0.8, z - 0.14))
  }
  S.into(g)
}

// A rowing boat from above, bow to stern along its yaw: its hull, the inside darker, two thwarts, an oar
function boat(g: SVGGElement, x: number, z: number, yaw: number, c: number) {
  const b = svg('g', { transform: `translate(${x} ${z}) rotate(${f2((-yaw * 180) / Math.PI)})` })
  const hull = 'M-0.28,-1.5C-0.62,-1.05 -0.66,0.95 -0.28,1.5H0.28C0.66,0.95 0.62,-1.05 0.28,-1.5Z'
  b.append(
    svg('path', { d: hull, fill: '#000000', 'fill-opacity': 0.3, transform: 'translate(0.25 0.35)' }),
    svg('path', { d: hull, fill: hex(c), stroke: HINK, 'stroke-width': 0.08 }),
    svg('path', { d: hull, fill: shade(c, 0.6), transform: 'scale(0.75 0.88)' }),
    svg('path', { d: 'M-0.5,-0.7H0.5M-0.55,0.5H0.55', stroke: '#8a6a48', 'stroke-width': 0.22 }),
    svg('line', { x1: 0.5, y1: -0.9, x2: 0.55, y2: 0.9, stroke: '#5a4430', 'stroke-width': 0.07 }),
  )
  g.append(b)
}

// The landmarks: the windmill's tower and cap (its sails go over everything, later), the watermill's house and its
// wheel in the pond, the lime kiln with its fire, the crane over the quarry, the abbey's bell tower, the mausoleum and
// the lych gate, the boats, the inn's sign out over the lane, the beacon tower's top with the beacon and the telescope
function hmLandmarks(g: SVGGElement, m: GameMap, id: number, tower?: Area) {
  const S = sheet()
  const shadow = (d: string) => S.add({ fill: '#000000', 'fill-opacity': 0.3 }, d)
  const item = (fill: string, d: string, line = 0.14) => S.add({ fill, stroke: HINK, 'stroke-width': line }, d)
  // the windmill
  shadow(dCirc(18.8, 2.9, 3) + dCirc(17.9, 1.55, 3))
  item('#9e9684', dCirc(17, 0.2, 3)), item('#e4ded2', dCirc(17, 0.2, 2.6))
  S.add({ fill: '#3e4a3a', stroke: HINK, 'stroke-width': 0.14 }, `M14.75,0.2a2.25,2.6 0 1,0 4.5,0a2.25,2.6 0 1,0 -4.5,0`)
  S.add({ fill: '#56664e', 'fill-opacity': 0.8 }, `M15.5,-0.6a0.9,1.1 0 1,0 1.8,0a0.9,1.1 0 1,0 -1.8,0`)
  // the watermill's house, its wheel turning in the pond by the falls, the posts it turns between
  hmHouses(g, [{ x0: 58.3, z0: 1.6, x1: 65.3, z1: 7.6, ridgeX: true, roof: TILES[0], up: 2, garden: [65.3, 1.6, 65.3, 7.6], h: 0.2 }])
  shadow(dRect(57.1, 2.6, 58.3, 7.3)), item('#5a4834', dRect(56.7, 2.1, 57.9, 6.7), 0.12)
  let paddles = ''
  for (let z = 2.35; z < 6.7; z += 0.46) paddles += dLine(56.7, z, 57.9, z)
  S.add({ fill: 'none', stroke: '#3a2c20', 'stroke-width': 0.1 }, paddles)
  item('#4a3a2a', dRect(57.9, 3.4, 58.3, 3.6), 0.05), item('#4a3a2a', dRect(57.9, 5.2, 58.3, 5.4), 0.05)
  // the lime kiln, its fire in the draw-arch
  shadow(dRect(74.4, 0.3, 79.6, 4.3)), item('#9a907c', dRect(73.4, -0.7, 78.6, 2.9)), item('#a89e8a', dRect(73.9, -0.2, 78.1, 2.4), 0.06), item('#2a2420', dCirc(76, 1.1, 1.1), 0.1)
  // the crane: its base, the jib out over the blocks, the guys, the stone on its chain
  S.add({ fill: 'none', stroke: '#000000', 'stroke-opacity': 0.3, 'stroke-width': 0.3 }, dLine(87.7, 15, 92.9, 14.4))
  item('#4a3a2a', dRect(85.6, 12.3, 87.4, 14.1), 0.1)
  S.add({ fill: 'none', stroke: IRON, 'stroke-width': 0.05 }, dLine(86.5, 13.2, 83.5, 16.2) + dLine(86.5, 13.2, 83.5, 10.2))
  S.add({ fill: 'none', stroke: HINK, 'stroke-width': 0.42, 'stroke-linecap': 'round' }, dLine(86.5, 13.2, 91.9, 12.9))
  S.add({ fill: 'none', stroke: '#6a5640', 'stroke-width': 0.26, 'stroke-linecap': 'round' }, dLine(86.5, 13.2, 91.9, 12.9))
  item('#5a4834', dRect(86.34, 13.04, 86.66, 13.36), 0.06)
  // the abbey's bell tower, ivy up it, its broken top
  shadow(`M9.4,25.8H12.6L14,27.9V31.1H10.8L9.4,29Z`), item('#a8a090', dRect(9.4, 25.8, 12.6, 29), 0.18)
  for (const [x, z] of [[9.4, 25.8], [11.8, 25.8], [9.4, 28.2]]) item('#bcb4a4', dRect(x, z, x + 0.8, z + 0.8), 0.06)
  S.add({ fill: '#4a6a30', 'fill-opacity': 0.85 }, dCirc(12.3, 28.6, 0.7) + dCirc(9.8, 27, 0.45) + dCirc(12.4, 26.4, 0.4))
  // the mausoleum, its portico to the east; the lych gate on the path from the abbey
  shadow(`M-0.3,57.3H3.4L4.4,58.8V63.2H0.7L-0.3,61.7Z`)
  item('#a29a8a', dRect(-0.3, 57.3, 3.4, 59.5)), item('#8e8676', dRect(-0.3, 59.5, 3.4, 61.7))
  for (const z of [58.2, 60.8]) item('#b3ab9b', dCirc(3.6, z, 0.2), 0.05)
  const gate = svg('g', { transform: 'translate(15.35 52.1) rotate(22)' })
  gate.append(
    svg('rect', { x: -1.7, y: -0.9, width: 4.1, height: 2.4, fill: '#000000', 'fill-opacity': 0.3 }),
    svg('rect', { x: -2.05, y: -1.2, width: 4.1, height: 1.2, fill: shade(0x8a4a30, 1.15), stroke: HINK, 'stroke-width': 0.1 }),
    svg('rect', { x: -2.05, y: 0, width: 4.1, height: 1.2, fill: shade(0x8a4a30, 0.8), stroke: HINK, 'stroke-width': 0.1 }),
  )
  // the boats: one drawn up on the bank, two at the jetty
  const boats = svg('g')
  boat(boats, 66.4, 86.4, Math.PI / 2 + 0.2, 0x4a7a9a)
  boat(boats, 59.1, 91.5, 0.08, 0xb84a3a)
  boat(boats, 54.9, 94.2, -0.05, 0xe8e0cc)
  // the inn's sign, out over the lane
  const inn = m.areas.find(a => a.name === 'Inn')
  if (inn) S.add({ fill: 'none', stroke: IRON, 'stroke-width': 0.08 }, dLine(inn.x - 0.76, 29.4, inn.x - 1.6, 29.4)), item('#2e4a3a', dRect(inn.x - 1.06, 29.05, inn.x - 0.84, 29.75), 0.05), S.add({ fill: '#c89a3a' }, dRect(inn.x - 1.0, 29.2, inn.x - 0.9, 29.6))
  S.into(g)
  g.append(gate, boats)
  // the beacon tower: its rings of stone, the flagged top in its parapet (open where the stair comes up), the beacon's
  // iron basket, the telescope on its tripod
  if (tower) {
    const x = tower.x + tower.w / 2, z = tower.z + tower.d / 2, r = tower.w / 2
    const at = (deg: number, rr: number) => `${f2(x + Math.cos((deg * Math.PI) / 180) * rr)},${f2(z + Math.sin((deg * Math.PI) / 180) * rr)}`
    g.append(
      svg('circle', { cx: x, cy: z, r: r + 0.3, fill: '#a8a090', stroke: HINK, 'stroke-width': 0.3 }),
      svg('circle', { cx: x, cy: z, r, fill: hmFloor(tower, id), class: 'rooms' }),
      svg('path', { d: `M${at(-100, r - 0.3)}A${r - 0.3},${r - 0.3} 0 1,1 ${at(230, r - 0.3)}`, fill: 'none', stroke: HINK, 'stroke-width': 0.75 }),
      svg('path', { d: `M${at(-100, r - 0.3)}A${r - 0.3},${r - 0.3} 0 1,1 ${at(230, r - 0.3)}`, fill: 'none', stroke: '#b8b09e', 'stroke-width': 0.55, 'stroke-dasharray': '0.7 0.25' }),
      svg('circle', { cx: x, cy: z, r: 0.75, fill: '#2a2420', stroke: IRON, 'stroke-width': 0.22 }),
      svg('path', { d: `M87.6,74.6L87.1,74.2M87.6,74.6L88.1,74.2M87.6,74.6L87.6,75.2`, stroke: '#4a3a2a', 'stroke-width': 0.08 }),
      svg('line', { x1: 87.2, y1: 74.9, x2: 88.3, y2: 74.2, stroke: '#8a6a2a', 'stroke-width': 0.18, 'stroke-linecap': 'round' }),
    )
  }
}

// The rest of the places, as vale.ts builds them: the standing stones, the school's desks, the forge; the farm's barn, wagon
// and flock; the castle's towers, keep and well; the grotto's crystals; the train in at the halt, the signal box and the
// tunnel; the burners' mounds; the ferryman's hut and his boat turned over
function hmVale(g: SVGGElement, m: GameMap, id: number) {
  const S = sheet(), T = sheet() // T: over the rest
  const shadow = (d: string) => S.add({ fill: '#000000', 'fill-opacity': 0.3 }, d)
  const item = (fill: string, d: string, line = 0.1) => S.add({ fill, stroke: HINK, 'stroke-width': line }, d)
  const stroke = (c: string, w: number, d: string, more: Record<string, string | number> = {}) => S.add({ fill: 'none', stroke: c, 'stroke-width': w, ...more }, d)
  const free = (x: number, z: number, r: number) => [...m.stations, ...m.vents, ...m.screens, ...m.fixes].every(p => Math.hypot(p.x - x, p.z - z) > r)
  // a box turned by yaw about its middle, as the game's are
  const turned = (x: number, z: number, w: number, d: number, yaw: number) => {
    const c = Math.cos(yaw), s = Math.sin(yaw)
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v], k) => `${k ? 'L' : 'M'}${f2(x + (u * w * c + v * d * s) / 2)},${f2(z + (-u * w * s + v * d * c) / 2)}`).join('') + 'Z'
  }
  // a pitched roof from above, its ridge along x, the courses of its tiles
  const roof = (x0: number, z0: number, x1: number, z1: number, tiles: number, up: number) => {
    const zm = (z0 + z1) / 2
    shadow(`M${f2(x0)},${f2(z0)}H${f2(x1)}L${f2(x1 + 0.3 + up * 0.45)},${f2(z0 + 0.45 + up * 0.7)}V${f2(z1 + 0.45 + up * 0.7)}H${f2(x0 + 0.3 + up * 0.45)}L${f2(x0)},${f2(z1)}Z`)
    S.add({ fill: shade(tiles, 1.15) }, dRect(x0, z0, x1, zm)), S.add({ fill: shade(tiles, 0.8) }, dRect(x0, zm, x1, z1))
    let courses = ''
    for (let z = z0 + 0.45; z < z1 - 0.2; z += 0.45) courses += dLine(x0, z, x1, z)
    stroke('#000000', 0.06, courses, { 'stroke-opacity': 0.2 }), stroke(HINK, 0.16, dRect(x0, z0, x1, z1) + dLine(x0, zm, x1, zm))
  }

  // the stones
  for (let k = 0; k < 10; k++) {
    const a = ((k * 36 + 10) * Math.PI) / 180, x = 32 + Math.cos(a) * 4.9, z = 22 + Math.sin(a) * 4.9
    if (free(x, z, 1.5)) shadow(turned(x + 0.8, z + 1.2, 1.4, 1, Math.PI / 2 - a)), item('#b8b2a2', turned(x, z, 1.3, 0.8, Math.PI / 2 - a))
  }
  shadow(dRect(34.8, 21.6, 35.8, 24.9)), item('#c4beae', dRect(33.95, 20.25, 34.85, 23.75)), item('#a8a294', turned(29.2, 26.1, 2.8, 1.1, 0.35)), item('#b4ae9e', turned(30.6, 22, 2, 1.2, 0.5))

  // the school and the smithy
  item('#222c28', dRect(73.5, 42, 77.5, 42.25), 0.06), item('#6e4e34', dRect(74.6, 43.6, 76.4, 44.3)), item('#2e3030', dCirc(70.2, 43.1, 0.3))
  for (const z of [45.5, 47.1]) for (const x of [72, 74.2, 76.4]) item('#8a6444', dRect(x - 0.65, z - 0.23, x + 0.65, z + 0.23), 0.06), item('#6e4e34', dRect(x - 0.6, z + 0.45, x + 0.6, z + 0.7), 0.05)
  item('#8a4e3c', dRect(74.3, 68, 76.7, 69.7)), item('#1a1512', dRect(74.8, 68.3, 76.2, 69.4), 0.05), item('#56585a', dRect(72.5, 71.45, 73.25, 71.75), 0.06), item('#7e776a', dRect(75, 71.2, 76.6, 71.9)), S.add({ fill: '#2a5458' }, dRect(75.15, 71.35, 76.45, 71.75)), item('#6a4a30', dRect(74.2, 75.2, 77.4, 75.95))

  // the farm
  roof(128.3, 33.2, 137.7, 39.7, 0x8e4c34, 2.5)
  item('#3a6a8a', turned(125, 45.4, 3.5, 1.75, 0.25)), item('#d8c070', turned(125, 45.4, 2.9, 1.3, 0.25), 0.05), item('#9a9282', dRect(121.4, 50.9, 123.6, 51.7)), S.add({ fill: '#3a7478' }, dRect(121.55, 51.05, 123.45, 51.55))
  S.add({ fill: '#4a3828', stroke: '#9a8e7c', 'stroke-width': 0.18 }, dRect(122.6, 41.4, 126.6, 43.8))
  for (const [x, z] of [[123.8, 42.5], [125.5, 42.9]]) item('#d8a090', dCirc(x, z, 0.38), 0.05)
  shadow(dRect(133, 48, 134.5, 50.3)), item('#8a7e6e', dRect(132.6, 47.5, 134.2, 49.7))
  for (const [x, z, yaw] of [[148, 40, 0.4], [141, 46.6, 1.2], [143.6, 52.2, 2.2], [112, 46.2, 0.5], [27, 52, 1], [66, 8.5, 2], [67.6, 64.2, 0.2]]) shadow(dCirc(x + 0.35, z + 0.5, 0.7)), item('#d8c070', turned(x, z, 1.1, 1.24, yaw), 0.08)
  for (const [x, z, n, r] of [[146, 50, 9, 4.5], [156, 33, 5, 3.5], [9, 22, 6, 4], [68, 20, 6, 4]])
    for (let k = 0; k < n; k++) {
      const sx = x + (hash(x + k * 3) - 0.5) * 2 * r, sz = z + (hash(z + k * 5) - 0.5) * 2 * r, t = hash(k + x) * 6.3
      if (areaAt(m, Math.floor(sx), Math.floor(sz))?.kind === 'field') shadow(dCirc(sx + 0.2, sz + 0.3, 0.45)), item('#ece6d8', dCirc(sx, sz, 0.42), 0.06), S.add({ fill: '#2e2a28' }, dCirc(sx + Math.cos(t) * 0.45, sz + Math.sin(t) * 0.45, 0.16))
    }

  // the castle: its towers (two still roofed), the keep's shell, the gatehouses, the well
  for (const [x, z, tiled] of [[126.9, 3.9, 1], [147.1, 3.9, 0], [126.9, 19.1, 0], [147.1, 19.1, 1]]) {
    shadow(dCirc(x + 1.5, z + 2.3, 2.5)), item('#a8a294', dCirc(x, z, 2.45), 0.18)
    if (tiled) item('#5a5e68', dCirc(x, z, 2.2)), S.add({ fill: '#767b88', 'fill-opacity': 0.7 }, dCirc(x - 0.5, z - 0.5, 1.1)), item('#c83a32', dCirc(x, z, 0.2), 0.04)
    else item('#7e786c', dCirc(x, z, 1.5)), stroke('#c0baac', 0.4, dCirc(x, z, 2.05), { 'stroke-dasharray': '0.8 0.8' })
  }
  shadow('M139.4,5.7H144.8L147.6,10V13.9H142.2L139.4,9.6Z'), item('#9a9488', dRect(139.4, 5.7, 144.8, 9.6), 0.18), item('#6e685e', dRect(140.2, 6.5, 144, 8.8), 0.06), item('#b0aa9c', dRect(139.4, 5.7, 142.6, 9.6)), item('#827c70', dRect(140, 6.3, 142, 9), 0.06)
  for (const [x, z, r] of [[127.4, 11, 1.2], [146.6, 12, 1.6]]) shadow(dRect(x - 0.4, z - r - 1, x + 1.6, z + r + 2.9)), item('#a8a294', dRect(x - 1, z - r - 1.9, x + 1, z + r + 1.9)), stroke('#c4beb0', 0.4, dLine(x - 0.75, z - r - 1.8, x - 0.75, z + r + 1.8) + dLine(x + 0.75, z - r - 1.8, x + 0.75, z + r + 1.8), { 'stroke-dasharray': '0.6 0.5' })
  shadow(dCirc(135.5, 13.7, 1)), item('#a39c8e', dCirc(135, 13, 0.95)), S.add({ fill: '#16302f' }, dCirc(135, 13, 0.62)), item('#5a5e68', dRect(133.8, 12.6, 136.2, 13.4), 0.06)

  // the grotto: crystals round its walls, the smugglers' barrels
  for (let k = 0; k < 22; k += 2) {
    const a = (k / 22) * Math.PI * 2, x = 107 + Math.cos(a) * 5.1, z = 32 + Math.sin(a) * 4.1
    if (Math.abs(z - 32) < 1.9 || !free(x, z, 1.9)) continue
    g.append(svg('circle', { cx: x, cy: z, r: 1.7, fill: `url(#tt-crystal-${id})` }))
    for (let q = 0; q < 4; q++) T.add({ fill: ['#7ff0e4', '#8cc8ff', '#d4a0ff'][(k / 2) % 3], stroke: '#12383c', 'stroke-width': 0.05 }, turned(x + (hash(k + q) - 0.5) * 1.2, z + (hash(k * 3 + q) - 0.5) * 0.9, 0.3, 0.3, 0.78))
  }
  for (const [x, z] of [[110, 35], [110.6, 35.3], [103.5, 34.7]]) item('#6a4a2e', dCirc(x, z, 0.32), 0.06)
  item('#7a6244', turned(110, 29.2, 0.95, 0.65, 0.4), 0.06), S.add({ fill: '#e0b040' }, turned(110, 29.2, 0.6, 0.3, 0.4))

  // the halt: ballast, sleepers and rails; the train; the platform's canopy; the crossing, the signal box, the tunnel
  S.add({ fill: '#8a8275' }, dRect(123.4, 63.4, 163.2, 66.3))
  let ties = ''
  for (let x = 124; x < 163; x += 0.78) ties += dLine(x, 63.65, x, 66.05)
  stroke('#4a3c30', 0.28, ties), stroke('#b4b0aa', 0.12, dLine(124.6, 64.13, 163.2, 64.13) + dLine(124.6, 65.57, 163.2, 65.57))
  item('#8a7250', dRect(153.4, 63.2, 156.6, 66.5)), stroke('#b4b0aa', 0.12, dLine(153.4, 64.13, 156.6, 64.13) + dLine(153.4, 65.57, 156.6, 65.57))
  item('#a83228', dRect(125.9, 63.6, 126.2, 66.1))
  shadow(dRect(130.6, 64.1, 142.3, 66.9) + dRect(142.7, 64.2, 151.2, 67))
  item('#2f6a48', dRect(130.2, 63.65, 137.6, 66.05)), item('#3a7e56', dRect(130.3, 64.1, 136, 65.6)), item('#232526', dRect(130.3, 64.05, 131.5, 65.65), 0.06), item('#2e3032', dRect(135.6, 63.55, 138, 66.15)), item('#a83228', dRect(130, 63.7, 130.25, 66), 0.05)
  item('#111212', dCirc(130.9, 64.85, 0.26), 0.06), item('#c89a3a', dCirc(133.3, 64.85, 0.34), 0.06), stroke('#c89a3a', 0.08, dLine(132.9, 64.1, 132.9, 65.6) + dLine(134.3, 64.1, 134.3, 65.6))
  item('#2f6a48', dRect(138.1, 63.7, 141.7, 66)), item('#1c1a1a', dRect(138.4, 63.95, 141.4, 65.75), 0.05)
  item('#6e2a26', dRect(142.1, 63.5, 150.5, 66.2)), item('#6a6c6e', dRect(142.1, 63.8, 150.5, 65.9), 0.05), stroke('#8a8c8e', 0.2, dLine(142.3, 64.85, 150.3, 64.85))
  shadow(dRect(129.8, 57.8, 147.7, 62.1)), item('#6e7672', dRect(129.2, 57.2, 147.2, 61.6))
  let ribs = ''
  for (let x = 129.6; x < 147.2; x += 0.5) ribs += dLine(x, 57.2, x, 61.6)
  stroke('#545c58', 0.06, ribs), stroke('#e6dabe', 0.2, dLine(129.2, 61.6, 147.2, 61.6), { 'stroke-dasharray': '0.4 0.4' })
  roof(152.4, 54.8, 156.4, 58.8, 0x5a6068, 1.6)
  item('#a39a88', dRect(162.2, 61, 163.8, 68.7)), S.add({ fill: '#080808' }, dRect(162, 63.1, 163.3, 66.6))
  item('#e8e4d8', dCirc(157.8, 67.6, 0.18), 0.05), stroke('#a83228', 0.26, dLine(157.8, 67.4, 157.8, 66.3))

  // the burners' camp: the mounds smoking, the tent, the cordwood, logs round the fire
  for (const [x, z, r] of [[138.4, 76.9, 1.45], [140.6, 82.3, 1.15]]) {
    shadow(dCirc(x + 0.4, z + 0.6, r)), item('#4a3c2c', dCirc(x, z, r)), S.add({ fill: '#66543e' }, dCirc(x - r * 0.3, z - r * 0.3, r * 0.4)), S.add({ fill: '#100c0a' }, dCirc(x, z, 0.22))
    for (let q = 0; q < 3; q++) T.add({ fill: '#e8e6e0', 'fill-opacity': 0.3 }, dCirc(x + 0.5 + q * 0.7, z + 0.3 + q * 0.5, 0.35 + q * 0.22))
  }
  item('#c8b88e', turned(146.4, 77.6, 2.6, 1.9, 2.4)), stroke('#8a7c58', 0.1, dLine(147.36, 78.48, 145.44, 76.72))
  for (const [x, z, yaw] of [[147.2, 81.1, 0.9], [136, 78.2, 1.57]]) item('#6a5640', turned(x, z, 2.1, 1.3, yaw))
  for (const [x, z, yaw] of [[142.2, 80.9, 0], [143.9, 78.7, 1.4], [140.5, 79.4, 1.8]]) item('#776148', turned(x, z, 1.4, 0.4, yaw), 0.06)

  // the island: the ferryman's hut, his boat turned over on its trestles, his bench and nets
  roof(93.4, 103, 97.4, 106.3, 0x6e5e4a, 1.2)
  const ferry = svg('g', { transform: 'translate(103.4 109) rotate(-28.6)' }), hull = 'M-2.3,-0.35C-1.4,-1.05 1.4,-1.05 2.3,-0.35V0.35C1.4,1.05 -1.4,1.05 -2.3,0.35Z'
  ferry.append(svg('path', { d: hull, fill: '#000000', 'fill-opacity': 0.3, transform: 'translate(0.1 0.7)' }), svg('path', { d: hull, fill: '#3e342c', stroke: HINK, 'stroke-width': 0.12 }), svg('line', { x1: -2.2, y1: 0, x2: 2.2, y2: 0, stroke: '#6a5a4a', 'stroke-width': 0.16 }))
  item('#7a5a3e', dRect(98.6, 109.98, 100.2, 110.42), 0.06), stroke('#8a9a8a', 0.3, dLine(96.4, 112.6, 98.6, 112.6), { 'stroke-dasharray': '0.1 0.12' })
  S.into(g), T.into(g)
  g.append(ferry)
}

// What stands about: a crate at each task, an iron drain cover over each vent, a desk at each screen, and on the green
// where you start the fountain, the bell-push glowing red in its middle
function hmProps(g: SVGGElement, m: GameMap, id: number) {
  const S = sheet()
  for (const st of m.stations) {
    S.add({ fill: '#000000', 'fill-opacity': 0.3 }, dRect(st.x - 0.3, st.z - 0.25, st.x + 0.8, st.z + 0.85))
    S.add({ fill: '#9a7448', stroke: HINK, 'stroke-width': 0.12 }, dRect(st.x - 0.55, st.z - 0.55, st.x + 0.55, st.z + 0.55))
    S.add({ fill: 'none', stroke: PLANK_LINE, 'stroke-width': 0.09 }, dLine(st.x - 0.55, st.z - 0.55, st.x + 0.55, st.z + 0.55) + dLine(st.x + 0.55, st.z - 0.55, st.x - 0.55, st.z + 0.55))
  }
  for (const sc of m.screens) S.add({ fill: '#6a4a30', stroke: HINK, 'stroke-width': 0.12 }, dRect(sc.x - 0.8, sc.z - 0.5, sc.x + 0.8, sc.z + 0.5))
  S.into(g)
  for (const v of m.vents) {
    const vg = svg('g', { transform: `translate(${v.x} ${v.z})`, class: 'vent', opacity: 0.9 })
    vg.append(
      svg('circle', { r: 0.7, fill: '#2a2826', stroke: HINK, 'stroke-width': 0.14 }),
      svg('path', { d: 'M-0.45,-0.25H0.45M-0.55,0H0.55M-0.45,0.25H0.45', stroke: '#6e6a62', 'stroke-width': 0.1 }),
    )
    g.append(vg)
  }
  const { x, z } = m.spawn
  const oct = (r: number) => Array.from({ length: 8 }, (_, k) => `${f2(x + Math.cos(((k + 0.5) * Math.PI) / 4) * r)},${f2(z + Math.sin(((k + 0.5) * Math.PI) / 4) * r)}`).join(' ')
  g.append(
    svg('polygon', { points: oct(1.3), fill: '#000000', 'fill-opacity': 0.35, transform: 'translate(0.3 0.45)' }),
    svg('polygon', { points: oct(1.3), fill: '#aaa290', stroke: HINK, 'stroke-width': 0.12 }),
    svg('circle', { cx: x, cy: z, r: 1.0, fill: '#4a8a8c' }),
    svg('circle', { cx: x, cy: z, r: 0.7, fill: 'none', stroke: '#bfe6e0', 'stroke-opacity': 0.4, 'stroke-width': 0.08 }),
    svg('polygon', { points: oct(1.15), fill: 'none', stroke: '#c4bcaa', 'stroke-width': 0.24 }),
    svg('circle', { cx: x, cy: z, r: 1.4, fill: `url(#tt-bell-${id})` }),
    svg('circle', { cx: x, cy: z, r: 0.34, fill: '#8a6a2a', stroke: HINK, 'stroke-width': 0.08 }),
    svg('circle', { cx: x, cy: z, r: 0.22, fill: '#ff2a40' }),
  )
}

function hollowmere(s: SVGSVGElement, m: GameMap, id: number, W: number, D: number) {
  const trails = m.areas.filter(a => a.path && a.kind !== 'water')
  const tower = m.areas.find(a => a.name === 'Lookout' && !a.path)
  const rooms = m.areas.filter(a => !a.path && a.kind !== 'land' && a.kind !== 'water' && a.kind !== 'field' && a !== tower)
  hmDefs(s.firstElementChild as SVGDefsElement, id, m, W, D, trails)
  const { houses, trees } = hamlet(m)

  // The meadows, the water, the cliffs over them with the falls coming off them; the long shadows of what stands tall
  const ground = svg('g')
  ground.append(svg('rect', { x: -CM, y: -CM, width: W + 2 * CM, height: D + 2 * CM, fill: `url(#hm-meadow-${id})` }))
  hmWater(ground, m, id, W, D)
  hmCliffs(ground, m, id, W, D)
  if (tower) {
    const x = tower.x + tower.w / 2, z = tower.z + tower.d / 2
    ground.append(svg('line', { x1: x, y1: z, x2: x + 3.6, y2: z + 5.2, stroke: '#000000', 'stroke-opacity': 0.3, 'stroke-width': tower.w + 0.6, 'stroke-linecap': 'round' }))
  }

  // The lanes and tracks, then the places' floors and what's in them, their edges (open where a lane comes in)
  const halls = svg('g')
  hmLanes(halls, m, trails, id)
  const floors = svg('g', { class: 'rooms' })
  for (const a of [...rooms].reverse()) {
    floors.append(shapeEl(a, { fill: hmFloor(a, id) }), shapeEl(a, { fill: hex(a.color), 'fill-opacity': 0.08 }))
    hmInterior(floors, a, m, id)
  }
  const edges = svg('g', { mask: `url(#tt-doors-${id})` })
  for (const a of rooms) hmEdge(edges, a)

  // The houses, the landmarks, the trees; over them the bunting, the windmill's sails, the fires, what stands about
  const built = svg('g')
  hmHouses(built, houses)
  hmLandmarks(built, m, id, tower)
  hmVale(built, m, id)
  const woods = svg('g')
  hmTrees(woods, trees)

  const over = svg('g')
  const flags = sheet()
  for (const [x0, z0, x1, z1] of [[42.6, 37, 61.4, 37], [42.6, 47.6, 61.4, 47.6], [52, 34.4, 52, 49.6], [40.6, 59.5, 61.4, 59.5], [40.6, 64.5, 61.4, 64.5]]) {
    const L = Math.hypot(x1 - x0, z1 - z0), n = Math.round(L / 0.45), ux = (x1 - x0) / L, uz = (z1 - z0) / L
    flags.add({ fill: 'none', stroke: '#efe6d2', 'stroke-opacity': 0.7, 'stroke-width': 0.05 }, dLine(x0, z0, x1, z1))
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t
      flags.add({ fill: BLOOMS[k % BLOOMS.length] }, `M${f2(x - ux * 0.16)},${f2(z - uz * 0.16)}L${f2(x + ux * 0.16)},${f2(z + uz * 0.16)}L${f2(x - uz * 0.3)},${f2(z + ux * 0.3)}Z`)
    }
  }
  flags.into(over)
  // the windmill's sails, the canvas on two of them, their shadow on the meadow
  const sails = sheet()
  for (let k = 0; k < 4; k++) {
    const t = ((k * 90 + 45) * Math.PI) / 180, ux = Math.cos(t), uz = Math.sin(t), hx = 17, hz = 2.95
    const P = (u: number, v: number, dx = 0, dz = 0) => `${f2(hx + ux * u - uz * v + dx)},${f2(hz + uz * u + ux * v + dz)}`
    const blade = (dx: number, dz: number) => `M${P(1.6, 0, dx, dz)}L${P(7.4, 0, dx, dz)}L${P(7.4, 1.6, dx, dz)}L${P(1.6, 1.6, dx, dz)}Z`
    sails.add({ fill: '#000000', 'fill-opacity': 0.22 }, blade(2.2, 3.3))
    sails.add({ fill: k % 2 ? 'none' : '#efe6d2', 'fill-opacity': 0.92, stroke: '#7a6a54', 'stroke-width': 0.08 }, blade(0, 0))
    let bars = ''
    for (let u = 1.6; u <= 7.4; u += 0.72) bars += `M${P(u, 0)}L${P(u, 1.6)}`
    sails.add({ fill: 'none', stroke: '#7a6a54', 'stroke-width': 0.07 }, bars)
    sails.add({ fill: 'none', stroke: '#5a4a36', 'stroke-width': 0.22, 'stroke-linecap': 'round' }, `M${P(0, 0)}L${P(7.6, 0)}`)
  }
  sails.add({ fill: '#3a3a36', stroke: HINK, 'stroke-width': 0.08 }, dCirc(17, 2.95, 0.35))
  sails.into(over)
  // the fires: the inn's hearth, the lime kiln, the forge, the burners' camp, the ferryman's, the beacon
  const fires = [[90.5, 25.6, 2.2], [76, 2.9, 2.4], [75.5, 68.85, 2.2], [142.2, 79.2, 2.2], [99.4, 108.4, 2], ...(tower ? [[tower.x + tower.w / 2, tower.z + tower.d / 2, 3.2]] : [])]
  for (const [x, z, r] of fires) over.append(svg('circle', { cx: x, cy: z, r, fill: `url(#tt-fire-${id})` }), svg('circle', { cx: x, cy: z, r: 0.34, fill: '#ffb347' }), svg('circle', { cx: x, cy: z, r: 0.15, fill: '#fff0c0' }))
  hmProps(over, m, id)

  s.append(ground, halls, floors, edges, built, woods, over, svg('rect', { x: 0, y: 0, width: W, height: D, fill: `url(#mm-vig-${id})`, 'pointer-events': 'none', class: 'vig' }))
}

export function plan(m: GameMap) {
  const id = ++uid
  const theme = detectTheme(m)
  const { W, D } = grid(m)
  const s = svg('svg', { viewBox: `0 0 ${W} ${D}`, 'aria-hidden': 'true' })
  s.dataset.mapUid = String(id)

  s.append(makeDefs(id, theme))
  const tabletops = { jungle: tabletop, moon: lunar, desert: giza, cyberpunk: city, town: hollowmere } as const
  if (theme in tabletops) {
    tabletops[theme as keyof typeof tabletops](s, m, id, W, D)
    return s
  }

  const biomeLayer = svg('g')
  drawBiome(biomeLayer, m, theme, W, D)
  biomeLayer.append(svg('rect', { x: 0, y: 0, width: W, height: D, fill: `url(#mm-grid-${id})` }))

  const terrainLayer = svg('g')
  const trailLayer = svg('g')
  const roomLayer = svg('g', { class: 'rooms' })
  const propLayer = svg('g')

  for (const a of [...m.areas].reverse()) {
    if (a.kind === 'land') drawLand(terrainLayer, a, `mm-hatch-${id}`)
    else if (a.kind === 'water') drawWater(terrainLayer, a, `mm-hatch-${id}`)
    else if (a.path) drawTrail(trailLayer, a, theme)
    else drawRoom(roomLayer, a)
  }

  drawProps(propLayer, m)

  s.append(
    biomeLayer,
    terrainLayer,
    trailLayer,
    roomLayer,
    propLayer,
    svg('rect', { x: 0, y: 0, width: W, height: D, fill: `url(#mm-vig-${id})`, 'pointer-events': 'none', class: 'vig' }),
  )
  return s
}

// The round minimap: where it's tried out so far (the others keep the whole plan in a box), and its zoom in px per m.
// Facing up, it turns as you do, centred on you; the map fades out softly toward its rim.
const RADAR = new Set<Theme>(['jungle', 'moon', 'desert', 'cyberpunk', 'town'])
const RADAR_K = 2.8 // about 54 m round you, out to its rim

// The land round the base, out past the plan's edge: the round minimap shows past it when you're near the edge.
function outskirts(m: GameMap, theme: Theme, id: string, W: number, D: number) {
  const g = svg('g')
  const M = 56 // past the round minimap's rim, wherever you stand on the plan
  g.append(svg('rect', { x: -M, y: -M, width: W + 2 * M, height: D + 2 * M, fill: theme === 'desert' ? `url(#ds-sand-${id})` : ground(theme) }))
  if (theme === 'desert') {
    const { palms, dunes } = gizaScatter(m, W, D)
    for (const [x, z, r] of dunes) if (!inPlan(x, z, W, D)) dune(g, x, z, r)
    for (const [x, z, r, i] of palms) if (!inPlan(x, z, W, D)) palm(g, x, z, r, i)
  }
  if (theme === 'cyberpunk') cityRoofs(g, m, id, false)
  if (theme === 'jungle')
    for (let i = 0; i < 125; i++) {
      const x = -M + hash(i * 7 + 101) * (W + 2 * M)
      const z = -M + hash(i * 7 + 102) * (D + 2 * M)
      if (x > -2 && x < W + 2 && z > -2 && z < D + 2) continue
      crown(g, x, z, 1.6 + hash(i * 7 + 103) * 2.2, i + 200)
    }
  if (theme === 'moon')
    for (let i = 0; i < 98; i++) {
      const x = -M + hash(i * 7 + 301) * (W + 2 * M)
      const z = -M + hash(i * 7 + 302) * (D + 2 * M)
      if (x > -4 && x < W + 4 && z > -4 && z < D + 4) continue
      crater(g, x, z, 1.2 + hash(i * 7 + 303) * 3)
    }
  return g
}

const box = document.getElementById('map-plan')!
const mapName = document.getElementById('map-name')
let you: SVGGElement
let marks: SVGGElement
export function showMap(m: GameMap) {
  const theme = detectTheme(m)
  radar = RADAR.has(theme)
  mapEl.classList.toggle('radar', radar)
  const s = plan(m)
  const id = s.dataset.mapUid
  if (mapName) mapName.textContent = m.title
  const { W, D } = grid(m)
  mapEl.style.setProperty('--aspect', String(W / D)) // the open map is sized by it, so a square map isn't cut off top and bottom
  mapEl.style.setProperty('--W', String(W)), mapEl.style.setProperty('--D', String(D)), mapEl.style.setProperty('--k', `${RADAR_K}px`)
  if (radar) s.firstElementChild!.after(outskirts(m, theme, id!, W, D))
  // What moves (you, the marks, the names turning upright) is drawn on a second sheet over the plan, so the plan
  // itself is drawn once and only turned and slid.
  const top = svg('svg', { viewBox: `0 0 ${W} ${D}`, 'aria-hidden': 'true' })

  const camsLayer = svg('g', { opacity: 0.65 })
  for (const c of m.cams) {
    const a = Math.atan2(c.lz - c.z, c.lx - c.x)
    camsLayer.append(
      svg('line', { x1: c.x, y1: c.z, x2: c.x + Math.cos(a) * 2.2, y2: c.z + Math.sin(a) * 2.2, stroke: '#00e5ff', 'stroke-width': 0.28 }),
      svg('circle', { cx: c.x, cy: c.z, r: 0.52, fill: '#00e5ff' }),
    )
  }
  s.append(camsLayer)

  // Each place's name, at its middle; on the round minimap it's turned back upright as the map turns
  labels.clear()
  const names = svg('g', { class: 'names' })
  for (const a of mainRects(m)) {
    const at = svg('g', { transform: `translate(${a.x + a.w / 2} ${a.z + a.d / 2})` })
    const spin = svg('g', { class: 'spin' })
    const t = svg('text')
    t.textContent = a.name
    labels.set(a.name, t)
    spin.append(t)
    at.append(spin)
    names.append(at)
  }
  top.append(names)

  // The vent you'd travel to (saboteurs in a vent): a ring round it and a line from the one you're in.
  pick = svg('g', { class: 'pick' })
  pick.append(svg('line', { 'stroke-dasharray': '0.8 0.6' }), svg('circle', { r: 2.4 }), svg('circle', { r: 1.1, class: 'dot' }))
  pick.style.display = 'none'
  // The spot you marked on the big map
  flag = svg('g', { class: 'flag' })
  flag.append(svg('circle', { r: 2.6, class: 'ring' }), svg('circle', { r: 1.1 }))
  flag.style.display = 'none'
  flagAt = undefined
  marks = svg('g')
  you = svg('g')
  // You: an arrow the way you face, in a soft pulsing halo. Drawn bigger on the corner minimap (the whole base in 256 px:
  // map-sized, it'd be a speck) than on the full-size map.
  me = svg('g')
  me.append(svg('circle', { cx: 0, cy: 0, r: 2.2, class: 'halo' }), svg('path', { d: 'M0,-1.8 L1.35,1.35 L0,0.6 L-1.35,1.35 Z', class: 'you' }))
  you.append(svg('path', { d: 'M0,0 L-3.2,-6.5 A7,7 0 0,1 3.2,-6.5 Z', fill: `url(#mm-fov-${id})`, class: 'fov' }), me)
  top.append(marks, flag, pick, you)
  // The map is drawn north up (north is -z, as on the compass at the top of the screen); the round one turns, and its
  // letters go round its rim
  const compass = (['N', 'E', 'S', 'W'] as const).map(d => Object.assign(document.createElement('span'), { className: `cmp ${d}`, textContent: d }))
  const sheets = Object.assign(document.createElement('div'), { className: 'sheets' })
  sheets.append(s, top)
  box.replaceChildren(sheets, ...compass)
  meScale = ''
  seen = NaN
  picked = undefined
}
let radar = false
const labels = new Map<string, SVGTextElement>()
let pick: SVGGElement
let picked: SVGTextElement | undefined
// Saboteurs picking a vent to travel to: from the vent they're in, to the one under the cursor (none: stop showing it)
export function mapVent(from?: { x: number; z: number }, to?: { x: number; z: number; room: string }) {
  mapEl.classList.toggle('venting', !!from)
  picked?.classList.remove('picked')
  picked = to && labels.get(to.room)
  picked?.classList.add('picked')
  pick.style.display = from && to ? '' : 'none'
  if (!from || !to) return
  pick.firstElementChild!.setAttribute('x1', String(from.x)), pick.firstElementChild!.setAttribute('y1', String(from.z))
  pick.firstElementChild!.setAttribute('x2', String(to.x)), pick.firstElementChild!.setAttribute('y2', String(to.z))
  for (const c of pick.querySelectorAll('circle')) c.setAttribute('cx', String(to.x)), c.setAttribute('cy', String(to.z))
}
let flag: SVGGElement
let flagAt: { x: number; z: number } | undefined
const RIM = 38 // m from you: a mark farther off sits here on the round minimap, the way to go
// The spot you marked (none: clear it)
export function mapFlag(p?: { x: number; z: number }) {
  flagAt = p
  flag.style.display = p ? '' : 'none'
  seen = NaN
}
let me: SVGGElement
let meScale = ''
let seen = NaN, seenZ = 0, seenYaw = 0 // where you were last drawn: standing still, nothing's redrawn
const mapEl = document.getElementById('map')!
export const mapYou = (x: number, z: number, yaw: number) => {
  const big = mapEl.classList.contains('big')
  const k = big ? 'scale(1.2)' : radar ? 'scale(2.25)' : 'scale(2.4)'
  if (k !== meScale) me.setAttribute('transform', (meScale = k)), (seen = NaN) // opened or closed: the mark moves
  if (Math.abs(x - seen) + Math.abs(z - seenZ) < 0.02 && Math.abs(yaw - seenYaw) < 0.002) return
  ;(seen = x), (seenZ = z), (seenYaw = yaw)
  you.setAttribute('transform', `translate(${x} ${z}) rotate(${(-yaw * 180) / Math.PI})`)
  if (flagAt) {
    const d = Math.hypot(flagAt.x - x, flagAt.z - z), f = radar && !big && d > RIM ? RIM / d : 1
    flag.setAttribute('transform', `translate(${x + (flagAt.x - x) * f} ${z + (flagAt.z - z) * f})`)
  }
  // The round minimap: slid so you're in its middle, turned so the way you face is up (the CSS in index.html)
  if (radar) mapEl.style.setProperty('--x', x.toFixed(2)), mapEl.style.setProperty('--z', z.toFixed(2)), mapEl.style.setProperty('--yaw', yaw.toFixed(4))
}
export function mapMarks(tasks: { x: number; z: number }[], fixes: { x: number; z: number }[], pings: { x: number; z: number }[] = []) {
  marks.replaceChildren(
    ...pings.map(p => svg('circle', { cx: p.x, cy: p.z, r: 2, class: 'seen' })), // an idle saboteur was here
    ...tasks.map(p => svg('circle', { cx: p.x, cy: p.z, r: 1.1, class: 'task' })),
    ...fixes.map(p => svg('circle', { cx: p.x, cy: p.z, r: 1.3, class: 'fix' })),
  )
}
// Where on the ground a point on the screen is, over the full-size map (none: off it)
export function mapPoint(clientX: number, clientY: number) {
  const s = box.querySelector('svg')
  const m = s?.getScreenCTM()
  if (!s || !m) return
  const p = new DOMPoint(clientX, clientY).matrixTransform(m.inverse())
  const { width, height } = s.viewBox.baseVal
  return p.x >= 0 && p.y >= 0 && p.x <= width && p.y <= height ? { x: p.x, z: p.y } : undefined
}
export const toggleMap = () => document.getElementById('map')!.classList.toggle('big')
export const mapOpen = () => document.getElementById('map')!.classList.contains('big')
export const closeMap = () => document.getElementById('map')!.classList.remove('big')

// The admin table: how many people are in each room right now. Not who, and not exactly where; nothing for the halls.
export function adminMap(m: GameMap) {
  const { at } = grid(m)
  const s = plan(m)
  s.classList.add('admin')
  const rooms = mainRects(m)
  for (const a of rooms) s.append(Object.assign(svg('text', { x: a.x + a.w / 2, y: a.z + a.d / 2 - 2 }), { textContent: a.name }))
  const dots = svg('g')
  s.append(dots)
  const update = (people: { x: number; z: number }[]) =>
    dots.replaceChildren(
      ...rooms.flatMap(a => {
        const n = people.filter(p => at(Math.floor(p.x), Math.floor(p.z))?.name === a.name).length
        return Array.from({ length: n }, (_, i) => svg('circle', { cx: a.x + a.w / 2 + (i - (n - 1) / 2) * 1.8, cy: a.z + a.d / 2 + 1, r: 0.85 }))
      }),
    )
  return { node: s, update }
}
