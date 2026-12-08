import type { Touch } from './touch'

// Where the touch controls sit (touch.ts's stick, the action bar's buttons), as the player arranged them in the layout
// editor (Settings → Edit touch layout): each one's centre, as a share of the screen's width and height, its size and how
// see-through it is. Kept on this device. With nothing saved, the buttons keep the action bar's own grid (index.html),
// which fits itself to the screen, and the stick rests low on the left.
const KEY = 'outlier.touch.layout'
export const CONTROLS = {
  stick: 'Move',
  'a-menu': 'Menu',
  'a-voice': 'Mic',
  'a-map': 'Map',
  'a-radio': 'Radio',
  'a-vent': 'Vent',
  'a-sab': 'Sabotage',
  'a-kill': 'Kill',
  'a-report': 'Report',
  'a-jump': 'Jump',
  'a-use': 'Use',
} as const
type Id = keyof typeof CONTROLS
const IDS = Object.keys(CONTROLS) as Id[]
const BUTTONS = IDS.filter(id => id !== 'stick')
export type Spot = { x: number; y: number; s: number; o: number }
type Layout = Record<Id, Spot>
const SIZE = [0.8, 1.6] // index.html's sliders have the same
const SEE = [0.3, 1]

const $ = (id: string) => document.getElementById(id)!
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const ok = (v: unknown, lo: number, hi: number) => typeof v === 'number' && v >= lo && v <= hi

let layout = load()
function load(): Layout | undefined {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Record<string, Partial<Spot>> | null
    if (!raw || !IDS.every(id => ok(raw[id]?.x, 0, 1) && ok(raw[id]?.y, 0, 1) && ok(raw[id]?.s, SIZE[0], SIZE[1]) && ok(raw[id]?.o, SEE[0], SEE[1]))) return
    return raw as Layout
  } catch {
    return // storage blocked (a private window): the default layout
  }
}

// Put the controls where the layout says (or back in the grid). By touch the lobby's Chat takes the Kill button's place
// (index.html), so it takes its spot too.
export function applyLayout(touch: Touch) {
  document.body.classList.toggle('laid', !!layout)
  for (const id of [...IDS, 'a-chat'] as const) {
    const el = $(id), at = layout?.[id === 'a-chat' ? 'a-kill' : id]
    for (const k of ['x', 'y', 's', 'o'] as const) at ? el.style.setProperty(`--${k}`, String(at[k])) : el.style.removeProperty(`--${k}`)
  }
  touch.spot = layout?.stick
  touch.place()
}

// Where everything sits with nothing saved: the grid's places, measured. The bar is shown, as it is in the game, for as
// long as that takes (no frame is drawn meanwhile).
function defaults(touch: Touch): Layout {
  const bar = $('actions'), body = document.body
  const was = { hidden: bar.hidden, lobby: bar.classList.contains('lobby'), laid: body.classList.contains('laid'), docked: body.classList.contains('docked') }
  const hid = BUTTONS.map(id => $(id).hidden)
  bar.hidden = false
  bar.classList.remove('lobby')
  body.classList.remove('laid', 'docked')
  for (const id of BUTTONS) $(id).hidden = false
  const out = {} as Layout
  for (const id of BUTTONS) {
    const r = $(id).getBoundingClientRect()
    out[id] = { x: (r.left + r.width / 2) / innerWidth, y: (r.top + r.height / 2) / innerHeight, s: 1, o: 1 }
  }
  const home = touch.home()
  out.stick = { x: home.x / innerWidth, y: home.y / innerHeight, s: 1, o: 1 }
  BUTTONS.forEach((id, i) => ($(id).hidden = hid[i]))
  bar.hidden = was.hidden
  bar.classList.toggle('lobby', was.lobby)
  body.classList.toggle('laid', was.laid)
  body.classList.toggle('docked', was.docked)
  return out
}

// The editor: a copy of every control over the screen. Drag one to move it; tap one to pick it, and the sliders size it
// and fade it. Save keeps it; Reset goes back to the grid (saved, it saves nothing: the grid fits any screen).
const pad = $('lay-pad'), size = $('lay-size') as HTMLInputElement, see = $('lay-see') as HTMLInputElement
let draft: Layout | undefined
let custom = false // the draft differs from the grid
let picked: Id | undefined
let editing: Touch | undefined
const items = new Map<Id, HTMLElement>()

export function editLayout(touch: Touch) {
  editing = touch
  draft = structuredClone(layout ?? defaults(touch))
  custom = !!layout
  items.clear()
  pad.replaceChildren(
    ...IDS.map(id => {
      const item = document.createElement('div')
      item.className = 'lay-item'
      item.dataset.id = id
      if (id === 'stick') item.append(Object.assign(document.createElement('div'), { className: 'lay-stick', innerHTML: `<i></i><small>${CONTROLS[id]}</small>` }))
      else {
        const b = $(id).cloneNode(true) as HTMLElement // its icon, and its name under it
        b.removeAttribute('id')
        b.hidden = false
        b.className = 'act'
        b.querySelector('b')?.remove()
        b.querySelector('kbd')?.remove()
        b.querySelector('.slash')?.remove()
        b.querySelector('span')!.textContent = CONTROLS[id]
        b.querySelector('use')!.setAttribute('href', `#i-${CONTROLS[id].toLowerCase()}`) // as it starts, whatever the role
        item.append(b)
      }
      items.set(id, item)
      return item
    }),
  )
  for (const id of IDS) put(id)
  pick(undefined)
  $('lay').hidden = false
}

function put(id: Id) {
  const at = draft![id], item = items.get(id)!
  for (const k of ['x', 'y', 's', 'o'] as const) item.style.setProperty(`--${k}`, String(at[k]))
}
// Kept on the screen, all of it
function fit(id: Id) {
  const at = draft![id], r = items.get(id)!.firstElementChild!.getBoundingClientRect()
  const w = r.width / 2 / innerWidth, h = r.height / 2 / innerHeight
  at.x = clamp(at.x, w, 1 - w)
  at.y = clamp(at.y, h, 1 - h)
  put(id)
}
function pick(id: Id | undefined) {
  picked = id
  for (const [k, item] of items) item.classList.toggle('picked', k === id)
  size.disabled = see.disabled = !id
  if (id) (size.value = String(draft![id].s)), (see.value = String(draft![id].o))
  $('lay-hint').hidden = !!id
}

let drag: { id: number; x: number; y: number; ax: number; ay: number } | undefined
pad.addEventListener('pointerdown', e => {
  const item = (e.target as Element).closest<HTMLElement>('.lay-item')
  if (!item) return pick(undefined)
  e.preventDefault()
  item.setPointerCapture(e.pointerId)
  const id = item.dataset.id as Id
  pick(id)
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY, ax: draft![id].x, ay: draft![id].y }
  $('lay').classList.add('dragging')
})
pad.addEventListener('pointermove', e => {
  if (!picked || e.pointerId !== drag?.id) return
  const at = draft![picked]
  at.x = drag.ax + (e.clientX - drag.x) / innerWidth
  at.y = drag.ay + (e.clientY - drag.y) / innerHeight
  custom = true
  fit(picked)
})
const drop = (e: PointerEvent) => e.pointerId === drag?.id && ((drag = undefined), $('lay').classList.remove('dragging'))
pad.addEventListener('pointerup', drop)
pad.addEventListener('pointercancel', drop)
for (const [input, k] of [[size, 's'], [see, 'o']] as const)
  input.addEventListener('input', () => {
    if (!picked) return
    draft![picked][k] = Number(input.value)
    custom = true
    put(picked)
    if (k === 's') fit(picked) // grown, it may reach off the edge
  })
// The tools act as the finger lifts, not on a click: a tap straight after a quick drag may never become one. The click it
// may make after would land on whatever's under the editor once it's gone (the menu): that's swallowed.
const eat = (e: Event) => (e.stopPropagation(), e.preventDefault())
const press = (id: string, f: () => void) =>
  $(id).addEventListener('pointerup', e => {
    if (e.button > 0) return
    f()
    addEventListener('click', eat, { capture: true, once: true })
    setTimeout(() => removeEventListener('click', eat, { capture: true }), 500)
  })
press('lay-reset', () => {
  draft = defaults(editing!)
  custom = false
  for (const id of IDS) put(id)
  pick(undefined)
})
press('lay-cancel', () => ($('lay').hidden = true))
press('lay-save', () => {
  layout = custom ? draft : undefined
  try {
    if (layout) localStorage.setItem(KEY, JSON.stringify(layout))
    else localStorage.removeItem(KEY)
  } catch {
    // storage blocked: it holds till the page closes
  }
  applyLayout(editing!)
  $('lay').hidden = true
})
