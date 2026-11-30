import { grid, mainRects, type Area, type GameMap } from '../../../shared/maps'

// The floor plan, drawn from the map's own shapes: rooms in their colors (outlined if up a level, dashed if out in
// vacuum), trails grey, water
// blue, the table as a dot. Drawn lowest priority first, as the grid resolves them: a pool in a room shows over it.
// Used small in the lobby's map cards, and in game as the minimap (Tab: full size, with room names).
const NS = 'http://www.w3.org/2000/svg'
export const svg = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}) => {
  const e = document.createElementNS(NS, tag)
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v))
  return e
}
const hex = (c: number) => '#' + c.toString(16).padStart(6, '0')

const shape = (a: Area) => {
  const fill = a.kind === 'water' ? '#3a7a9a' : a.name === 'Hall' ? '#ffffff' : hex(a.color)
  const opacity = a.kind === 'water' ? 0.6 : a.name === 'Hall' ? 0.2 : 0.55
  if (a.path) return svg('polyline', { points: a.path.map(p => p.slice(0, 2).join(',')).join(' '), fill: 'none', stroke: fill, 'stroke-opacity': opacity, 'stroke-width': a.r! * 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })
  const up: Record<string, string | number> =
    a.zone === 'vacuum' && a.name ? { stroke: '#fff', 'stroke-opacity': 0.55, 'stroke-width': 0.4, 'stroke-dasharray': '1.2 0.8' } // outside: you need a space suit
    : a.name && a.y >= 2 ? { stroke: '#fff', 'stroke-opacity': 0.5, 'stroke-width': 0.4 } : {}
  if (a.oval) return svg('ellipse', { cx: a.x + a.w / 2, cy: a.z + a.d / 2, rx: a.w / 2, ry: a.d / 2, fill, 'fill-opacity': opacity, ...up })
  return svg('rect', { x: a.x, y: a.z, width: a.w, height: a.d, fill, 'fill-opacity': opacity, 'shape-rendering': 'crispEdges', ...up }) // no seam inside an L-shaped room
}
export function plan(m: GameMap) {
  const { W, D } = grid(m)
  const s = svg('svg', { viewBox: `0 0 ${W} ${D}`, 'aria-hidden': 'true' })
  for (const a of [...m.areas].reverse()) if (a.kind !== 'land') s.append(shape(a))
  s.append(svg('circle', { cx: m.spawn.x, cy: m.spawn.z, r: 1.6, fill: '#fff' }))
  return s
}

const box = document.getElementById('map-plan')!
let you: SVGPathElement
let marks: SVGGElement
export function showMap(m: GameMap) {
  const s = plan(m)
  for (const a of mainRects(m)) {
    const t = svg('text', { x: a.x + a.w / 2, y: a.z + a.d / 2 })
    t.textContent = a.name
    s.append(t)
  }
  marks = svg('g')
  you = svg('path', { d: 'M0,-2 L1.4,1.5 L0,0.7 L-1.4,1.5 Z', class: 'you' }) // points the way you face
  s.append(marks, you)
  box.replaceChildren(s)
}
export const mapYou = (x: number, z: number, yaw: number) => you.setAttribute('transform', `translate(${x} ${z}) rotate(${(-yaw * 180) / Math.PI})`)
export function mapMarks(tasks: { x: number; z: number }[], fixes: { x: number; z: number }[]) {
  marks.replaceChildren(
    ...tasks.map(p => svg('circle', { cx: p.x, cy: p.z, r: 1.1, class: 'task' })),
    ...fixes.map(p => svg('circle', { cx: p.x, cy: p.z, r: 1.3, class: 'fix' })),
  )
}
export const toggleMap = () => document.getElementById('map')!.classList.toggle('big')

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
