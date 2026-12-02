import { MAPS, grid, mainRects, type Area, type GameMap } from '../../../shared/maps'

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

const ground = (theme: Theme) => (theme === 'jungle' ? '#1b2417' : theme === 'town' ? '#0c0b09' : theme === 'moon' ? '#07080e' : theme === 'desert' ? '#0e0a06' : '#05080f')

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
  const tiles = svg('pattern', { id: `tt-tiles-${id}`, width: 4, height: 4, patternUnits: 'userSpaceOnUse' })
  tiles.append(
    svg('rect', { width: 4, height: 4, fill: FLOOR }),
    svg('rect', { x: 2, y: 0, width: 2, height: 2, fill: '#cfba8e' }),
    svg('rect', { x: 0, y: 2, width: 2, height: 2, fill: '#e0cfa8' }),
    svg('path', { d: 'M0,0 H4 M0,2 H4 M0,0 V4 M2,0 V4', fill: 'none', stroke: FLOOR_LINE, 'stroke-width': 0.12 }),
  )
  // Planks, their ends staggered
  const planks = svg('pattern', { id: `tt-planks-${id}`, width: 3, height: 1.6, patternUnits: 'userSpaceOnUse' })
  planks.append(
    svg('rect', { width: 3, height: 1.6, fill: PLANK }),
    svg('rect', { x: 0, y: 0.8, width: 3, height: 0.8, fill: '#996d40' }),
    svg('path', { d: 'M0,0 H3 M0,0.8 H3 M1.9,0 V0.8 M0.6,0.8 V1.6', fill: 'none', stroke: PLANK_LINE, 'stroke-width': 0.1 }),
  )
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
  // A lamp's light on the floor, and a crystal's
  const glow = (key: string, c: string) => {
    const g = svg('radialGradient', { id: `tt-${key}-${id}` })
    g.append(
      svg('stop', { offset: '0%', 'stop-color': c, 'stop-opacity': 0.7 }),
      svg('stop', { offset: '35%', 'stop-color': c, 'stop-opacity': 0.3 }),
      svg('stop', { offset: '100%', 'stop-color': c, 'stop-opacity': 0 }),
    )
    return g
  }
  // The doorways: rooms' walls are left out where a corridor's floor crosses them
  const doors = svg('mask', { id: `tt-doors-${id}`, maskUnits: 'userSpaceOnUse', x: -100, y: -100, width: W + 200, height: D + 200 })
  doors.append(svg('rect', { x: -100, y: -100, width: W + 200, height: D + 200, fill: '#ffffff' }))
  for (const a of trails)
    doors.append(svg('polyline', { points: a.path!.map(p => p.slice(0, 2).join(',')).join(' '), fill: 'none', stroke: '#000000', 'stroke-width': a.r! * 2 - 0.3, 'stroke-linejoin': 'round' }))
  defs.append(tiles, planks, cobble, moss, glow('lamp', '#ffa646'), glow('crystal', '#7fd8ff'), doors)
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

function ttTrailFloor(g: SVGGElement, a: Area, id: number) {
  const path = a.path!
  const r = a.r!
  g.append(svg('polyline', { points: pts(a), fill: 'none', stroke: floorOf(a, id), 'stroke-width': r * 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'butt' }))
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

function ttWater(g: SVGGElement, a: Area) {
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
    shapeEl(a, { fill: 'none', stroke: STONE, 'stroke-width': 0.95, 'stroke-dasharray': '0.9 0.25' }),
  )
}

// Lamps along a place's walls (crystals in the cave), each a flame in a pool of warm light
function ttLamps(g: SVGGElement, a: Area, id: number) {
  const crystal = a.kind === 'cave'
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
    g.append(svg('circle', { cx: x, cy: z, r: crystal ? 2.4 : 3, fill: `url(#tt-${crystal ? 'crystal' : 'lamp'}-${id})` }))
    if (crystal) g.append(svg('path', { d: `M${x},${z - 0.6} L${x + 0.35},${z} L${x},${z + 0.6} L${x - 0.35},${z} Z`, fill: '#bfefff', stroke: INK, 'stroke-width': 0.08 }))
    else g.append(svg('circle', { cx: x, cy: z, r: 0.3, fill: '#ffe3a3', stroke: INK, 'stroke-width': 0.1 }))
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

export function plan(m: GameMap) {
  const id = ++uid
  const theme = detectTheme(m)
  const { W, D } = grid(m)
  const s = svg('svg', { viewBox: `0 0 ${W} ${D}`, 'aria-hidden': 'true' })
  s.dataset.mapUid = String(id)

  s.append(makeDefs(id, theme))
  if (theme === 'jungle') {
    tabletop(s, m, id, W, D)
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
const RADAR = new Set<Theme>(['jungle'])
const RADAR_K = 4.2

// The land round the base, out past the plan's edge: the round minimap shows past it when you're near the edge.
function outskirts(theme: Theme, W: number, D: number) {
  const g = svg('g')
  const M = 40
  g.append(svg('rect', { x: -M, y: -M, width: W + 2 * M, height: D + 2 * M, fill: ground(theme) }))
  if (theme === 'jungle')
    for (let i = 0; i < 90; i++) {
      const x = -M + hash(i * 7 + 101) * (W + 2 * M)
      const z = -M + hash(i * 7 + 102) * (D + 2 * M)
      if (x > -2 && x < W + 2 && z > -2 && z < D + 2) continue
      crown(g, x, z, 1.6 + hash(i * 7 + 103) * 2.2, i + 200)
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
  if (radar) s.firstElementChild!.after(outskirts(theme, W, D))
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
  marks = svg('g')
  you = svg('g')
  // You: an arrow the way you face, in a soft pulsing halo. Drawn bigger on the corner minimap (the whole base in 256 px:
  // map-sized, it'd be a speck) than on the full-size map.
  me = svg('g')
  me.append(svg('circle', { cx: 0, cy: 0, r: 2.2, class: 'halo' }), svg('path', { d: 'M0,-1.8 L1.35,1.35 L0,0.6 L-1.35,1.35 Z', class: 'you' }))
  you.append(svg('path', { d: 'M0,0 L-3.2,-6.5 A7,7 0 0,1 3.2,-6.5 Z', fill: `url(#mm-fov-${id})`, class: 'fov' }), me)
  top.append(marks, pick, you)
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
let me: SVGGElement
let meScale = ''
let seen = NaN, seenZ = 0, seenYaw = 0 // where you were last drawn: standing still, nothing's redrawn
const mapEl = document.getElementById('map')!
export const mapYou = (x: number, z: number, yaw: number) => {
  const k = mapEl.classList.contains('big') ? 'scale(1.2)' : radar ? 'scale(1.5)' : 'scale(2.4)'
  if (k !== meScale) me.setAttribute('transform', (meScale = k))
  if (Math.abs(x - seen) + Math.abs(z - seenZ) < 0.02 && Math.abs(yaw - seenYaw) < 0.002) return
  ;(seen = x), (seenZ = z), (seenYaw = yaw)
  you.setAttribute('transform', `translate(${x} ${z}) rotate(${(-yaw * 180) / Math.PI})`)
  // The round minimap: slid so you're in its middle, turned so the way you face is up (the CSS in index.html)
  if (radar) mapEl.style.setProperty('--x', x.toFixed(2)), mapEl.style.setProperty('--z', z.toFixed(2)), mapEl.style.setProperty('--yaw', yaw.toFixed(4))
}
export function mapMarks(tasks: { x: number; z: number }[], fixes: { x: number; z: number }[]) {
  marks.replaceChildren(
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
