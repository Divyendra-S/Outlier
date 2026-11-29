import { grid, mainRects, type GameMap } from '../../../shared/maps'

// The floor plan, drawn from the map's own layout: rooms in their colors, halls grey, the table as a dot.
// Used small in the lobby's map cards, and in game as the minimap (Tab: full size, with room names).
const NS = 'http://www.w3.org/2000/svg'
export const svg = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}) => {
  const e = document.createElementNS(NS, tag)
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v))
  return e
}
const hex = (c: number) => '#' + c.toString(16).padStart(6, '0')

export function plan(m: GameMap) {
  const { W, D } = grid(m.areas)
  const s = svg('svg', { viewBox: `0 0 ${W} ${D}`, 'aria-hidden': 'true' })
  for (const a of m.areas)
    s.append(svg('rect', { x: a.x, y: a.z, width: a.w, height: a.d, fill: a.name === 'Hall' ? '#ffffff30' : hex(a.color), 'fill-opacity': a.name === 'Hall' ? 1 : 0.55, 'shape-rendering': 'crispEdges' })) // no seam inside an L-shaped room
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
  const { at } = grid(m.areas)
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
