import * as THREE from 'three'
import type { MapId } from '../../shared/maps'
import { CODE_LEN, KEY_MS, shuffle, type DuoView, type Hunt, type Minigame } from '../../shared/types'
import type { Sound } from './sound'

// Task rigs: every task is done in the world, at its console. Press E and you step up to it: a panel rises on the
// console, tilted toward you, and you work it with the crosshair (click or E: wires to plug, keys to press, a card to
// swipe, a wheel to crank, a dusty panel to wipe), or you look through a scope at something real in the sky. dock.ts
// moves the camera and feeds the input; a rig only builds its parts and plays its game.
//
// Panel space: the face is the XY plane, W x H metres round the origin, facing +z; parts stand on it (z >= 0).

export type Input = {
  part?: THREE.Object3D // the pointable part under the crosshair (by touch, under the finger)
  uv?: THREE.Vector2 // where on that part (its texture coordinates)
  face?: THREE.Vector2 // where the crosshair's ray meets the face plane, m from its centre
  down: boolean // mouse button or E held (or a finger on the panel)
  pressed: boolean // went down this frame
  released: boolean // came up this frame
  dx: number // mouse movement this frame (px), only while the rig has grabbed the mouse (by touch: the finger's drag)
  dy: number
}
export type Ctx = {
  map: MapId
  title: string
  station: number
  touch: boolean // played by touch: no keys to name
  duo: () => DuoView | undefined // live, from the room
  hunt: () => Hunt | undefined
  name: (id: string) => string
  room: (station: number) => string
  hold: (on: boolean) => void
  read: () => void
  enter: (code: number[]) => void
  sound: (s: Sound) => void
  scene: THREE.Scene // the scope's targets go here, round the eye
  eye: THREE.Vector3 // where you look from (live)
  look: (into: THREE.Vector3) => THREE.Vector3 // which way you look
  earth?: THREE.Vector3 // the Moon: which way Earth hangs in the sky
  balloon?: THREE.Object3D // the town: the balloon over the mere, as you see it
}
export interface Rig {
  group: THREE.Group
  parts: THREE.Object3D[] // what the crosshair can point at
  scope?: () => { signal: number; lock: number; label: string } // looked through, not stood at: dock.ts zooms
  grab?: boolean // the mouse turns a part (a crank), not the view
  tick(dt: number, i: Input): void
  hint(): string
  dispose(): void
}
type Make = (c: Ctx, done: () => void) => Rig

export const W = 0.8
export const H = 0.5

// ---- Look ----------------------------------------------------------------------------------------------------------
type Pal = { body: number; face: number; trim: number; glow: number; bg: string; ink: string; warn: string; ok: string; bad: string; dim: string }
const PAL: Record<MapId, Pal> = {
  cyberpunk: { body: 0x2a2f3c, face: 0x121620, trim: 0xff2bd6, glow: 0x00e5ff, bg: '#02090d', ink: '#5ff6ff', warn: '#ff4fe0', ok: '#3dff9a', bad: '#ff3355', dim: '#2a6a78' },
  jungle: { body: 0x5a4028, face: 0x2b2117, trim: 0xd0a050, glow: 0xffb050, bg: '#1d150b', ink: '#ffd88a', warn: '#ff9a40', ok: '#9be36a', bad: '#ff5a3d', dim: '#7a5a30' },
  moon: { body: 0xdfe3ea, face: 0x262b33, trim: 0xff8a1e, glow: 0x7fd4ff, bg: '#030c14', ink: '#a6e4ff', warn: '#ffae4a', ok: '#5dffa8', bad: '#ff4a5a', dim: '#2f5a74' },
  town: { body: 0x6e5a3c, face: 0x2a2116, trim: 0x4a7a5a, glow: 0xffc070, bg: '#16130c', ink: '#f4e0b0', warn: '#ff9a40', ok: '#a8e070', bad: '#ff5a3d', dim: '#7a6a48' },
  desert: { body: 0x8a6a44, face: 0x2a2016, trim: 0xe8b860, glow: 0xffc060, bg: '#1a1209', ink: '#ffe0a0', warn: '#ff9a40', ok: '#b8e36a', bad: '#ff5a3d', dim: '#7a6034' },
}
const FONT = '"Saira Variable", Arial, sans-serif' // the interface's face, on the screens in the world too
const DISPLAY = FONT
const hex = (c: number) => '#' + c.toString(16).padStart(6, '0')
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))

function write(g: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, color: string, o: { align?: CanvasTextAlign; font?: string; weight?: number; max?: number } = {}) {
  g.font = `${o.weight ?? 600} ${size}px ${o.font ?? FONT}`
  if (o.max && g.measureText(s).width > o.max) g.font = `${o.weight ?? 600} ${(size * o.max) / g.measureText(s).width}px ${o.font ?? FONT}`
  g.fillStyle = color
  g.textAlign = o.align ?? 'center'
  g.textBaseline = 'middle'
  g.fillText(s, x, y)
}
function lines(g: CanvasRenderingContext2D, text: string, max: number) {
  const out: string[] = []
  let line = ''
  for (const w of text.split(' ')) {
    const next = line ? `${line} ${w}` : w
    if (g.measureText(next).width > max && line) out.push(line), (line = w)
    else line = next
  }
  return line ? [...out, line] : out
}

// Everything a rig makes, so it can all be freed when you step away.
function kit(map: MapId) {
  const pal = PAL[map]
  const trash: { dispose(): void }[] = []
  const keep = <T extends { dispose(): void }>(x: T) => (trash.push(x), x)
  const std = (color: number, o: THREE.MeshStandardMaterialParameters = {}) =>
    // a little self-light (a rig is readable in a dark room) and dim reflections (nor blinding in the lunar sun)
    keep(new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.25, emissive: color, emissiveIntensity: 0.16, envMapIntensity: 0.3, ...o }))
  const flat = (color: number, o: THREE.MeshBasicMaterialParameters = {}) => keep(new THREE.MeshBasicMaterial({ color, ...o }))
  const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(keep(geo), mat)
    m.position.set(x, y, z)
    return m
  }
  // A screen: a canvas on a plane, `px` wide; draw(f) repaints it.
  const screen = (w: number, h: number, x: number, y: number, px = 640) => {
    const c = Object.assign(document.createElement('canvas'), { width: px, height: Math.round((px * h) / w) })
    const g = c.getContext('2d')!
    const tex = keep(new THREE.CanvasTexture(c))
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = 4
    const m = mesh(new THREE.PlaneGeometry(w, h), flat(0xffffff, { map: tex, toneMapped: false }), x, y, 0.003)
    const draw = (f: (g: CanvasRenderingContext2D, w: number, h: number) => void) => {
      g.save()
      g.clearRect(0, 0, c.width, c.height)
      f(g, c.width, c.height)
      g.restore()
      tex.needsUpdate = true
    }
    return { mesh: m, draw, canvas: c, g, tex }
  }
  // A lamp: a glass dome that lights up (bloom does the glow).
  const lamp = (color: number, r: number, x: number, y: number) => {
    const mat = std(0x202020, { emissive: color, emissiveIntensity: 0.06, roughness: 0.25 })
    const m = mesh(new THREE.SphereGeometry(r, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2), mat, x, y, 0)
    return { mesh: m, set: (k: number, c = color) => (mat.emissive.setHex(c), (mat.emissiveIntensity = 0.06 + k * 1.7)) }
  }
  // A key on the face: a box with a printed label (a digit, a word), pointable.
  const key = (w: number, h: number, x: number, y: number, label = '', color = pal.face) => {
    const mat = std(color, { emissiveIntensity: 0.2, roughness: 0.45 })
    const m = mesh(new THREE.BoxGeometry(w, h, 0.022), mat, x, y, 0.011)
    let face: ReturnType<typeof screen> | undefined
    if (label) {
      face = screen(w * 0.9, h * 0.9, 0, 0, 160)
      face.mesh.position.z = 0.0115
      face.draw((g, cw, ch) => write(g, label, cw / 2, ch / 2, ch * 0.62, pal.ink, { font: DISPLAY, weight: 800, max: cw * 0.86 }))
      m.add(face.mesh)
    }
    return { mesh: m, mat, glow: (c: number, k: number) => (mat.emissive.setHex(c), (mat.emissiveIntensity = k)), rest: () => (mat.emissive.setHex(color), (mat.emissiveIntensity = 0.2)) }
  }
  return { pal, keep, std, flat, mesh, screen, lamp, key, dispose: () => trash.forEach(t => t.dispose()) }
}
type Kit = ReturnType<typeof kit>

// The housing, the face, a glowing trim and a title strip. Every panel rig starts here.
function panel(c: Ctx, k: Kit) {
  const { pal } = k
  const group = new THREE.Group()
  group.add(k.mesh(new THREE.BoxGeometry(W + 0.06, H + 0.06, 0.07), k.std(pal.body, { emissiveIntensity: 0.05, metalness: 0.5 }), 0, 0, -0.0355))
  group.add(k.mesh(new THREE.PlaneGeometry(W, H), k.std(pal.face, { emissiveIntensity: 0.12, roughness: 0.85, metalness: 0.1 }), 0, 0, 0.0005))
  group.add(k.mesh(new THREE.BoxGeometry(W + 0.06, 0.008, 0.01), k.flat(pal.trim, { toneMapped: false }), 0, H / 2 + 0.03, 0.002))
  const title = k.screen(0.62, 0.04, -0.07, H / 2 - 0.028, 1000)
  title.draw((g, w, h) => {
    g.fillStyle = pal.bg
    g.fillRect(0, 0, w, h)
    write(g, c.title.toUpperCase(), 16, h / 2, h * 0.62, pal.ink, { align: 'left', max: w - 32 })
  })
  group.add(title.mesh)
  return group
}
// A status screen: a few lines of text on the panel, redrawn when they change.
function status(k: Kit, w: number, h: number, x: number, y: number) {
  const s = k.screen(w, h, x, y, 720)
  let was = ''
  const show = (top: string, big = '', color = k.pal.ink, sub = '') => {
    const key = top + big + color + sub
    if (key === was) return
    was = key
    s.draw((g, cw, ch) => {
      g.fillStyle = k.pal.bg
      g.fillRect(0, 0, cw, ch)
      if (!big) {
        // as big as fits: one line on a strip, wrapped on a taller screen
        let size = ch * 0.56, ls: string[] = []
        for (; size > ch * 0.08; size *= 0.9) {
          g.font = `600 ${size}px ${FONT}`
          ls = lines(g, top, cw * 0.92)
          if (ls.length * size * 1.25 <= ch * 0.9 && ls.every(l => g.measureText(l).width <= cw * 0.92)) break
        }
        ls.forEach((l, i) => write(g, l, cw / 2, ch / 2 + (i - (ls.length - 1) / 2) * size * 1.25, size, color))
        return
      }
      write(g, top, cw / 2, ch * 0.2, ch * 0.13, k.pal.ink, { max: cw * 0.92 })
      write(g, big, cw / 2, ch * 0.55, ch * 0.36, color, { font: DISPLAY, weight: 800, max: cw * 0.92 })
      if (sub) write(g, sub, cw / 2, ch * 0.86, ch * 0.11, k.pal.ink, { max: cw * 0.92 })
    })
  }
  return { mesh: s.mesh, show }
}
// Timed steps without timers: a rig's clock runs in tick, so nothing fires after it's gone.
function clock() {
  let t = 0
  const due: { at: number; f: () => void }[] = []
  return {
    get t() {
      return t
    },
    after: (s: number, f: () => void) => void due.push({ at: t + s, f }),
    clear: () => (due.length = 0),
    tick(dt: number) {
      t += dt
      for (const e of due.filter(e => e.at <= t)) due.splice(due.indexOf(e), 1), e.f()
    },
  }
}
const rig = (k: Kit, group: THREE.Group, parts: THREE.Object3D[], tick: Rig['tick'], hint: () => string, extra: Partial<Rig> = {}): Rig => ({
  group,
  parts,
  tick,
  hint,
  dispose: () => k.dispose(),
  ...extra,
})

// ---- Wires: plug each colored lead into its socket -------------------------------------------------------------------
const WIRE = [0xff3355, 0x2b6cff, 0xffd400, 0x3ddc84]
const WIRE_NAMES = ['red', 'blue', 'yellow', 'green']
const wires: Make = (c, done) => {
  const k = kit(c.map), group = panel(c, k), parts: THREE.Object3D[] = []
  const ys = [0.13, 0.045, -0.04, -0.125]
  const leads = WIRE.map(col => k.std(col, { emissiveIntensity: 0.3, roughness: 0.4 }))
  const plugs = WIRE.map((_, i) => {
    group.add(k.mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.07, 8).rotateZ(Math.PI / 2), leads[i], -0.365, ys[i], 0.012)) // off the edge, to the plug
    const m = k.mesh(new THREE.CylinderGeometry(0.017, 0.02, 0.045, 18).rotateX(Math.PI / 2), leads[i], -0.31, ys[i], 0.0225)
    m.userData.plug = i
    group.add(m)
    parts.push(m)
    return m
  })
  const order = shuffle([0, 1, 2, 3])
  const hole = k.std(0x050505, { emissiveIntensity: 0 })
  const sockets = order.map((col, row) => {
    const m = k.mesh(new THREE.TorusGeometry(0.024, 0.008, 10, 24), leads[col], 0.31, ys[row], 0.006)
    m.add(k.mesh(new THREE.CircleGeometry(0.018, 20), hole, 0, 0, -0.004))
    m.userData.socket = col
    group.add(m)
    parts.push(m)
    return m
  })
  const s = status(k, 0.4, 0.07, 0, -0.205)
  group.add(s.mesh)
  let held: number | undefined, live: THREE.Mesh | undefined, left = 4, spark = 0
  const done$ = new Set<number>()
  const cable = (i: number, to: THREE.Vector3) => {
    const from = new THREE.Vector3(-0.31, ys[i], 0.045)
    const mid = from.clone().lerp(to, 0.5).add(new THREE.Vector3(0, -0.04, 0.07))
    return new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(from, mid, to), 28, 0.0075, 8), leads[i])
  }
  const drop = () => {
    if (live) group.remove(live), live.geometry.dispose()
    live = undefined
  }
  return rig(k, group, parts, (dt, inp) => {
    spark = Math.max(0, spark - dt * 3)
    for (const m of sockets) (m.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.3 + spark * 2
    if (held !== undefined && inp.face) {
      drop()
      live = cable(held, new THREE.Vector3(clamp(inp.face.x, -0.38, 0.38), clamp(inp.face.y, -0.24, 0.24), 0.04))
      group.add(live)
    }
    const u = inp.part?.userData
    if (inp.pressed && u?.plug !== undefined && !done$.has(u.plug)) return void ((held = u.plug), c.sound('click'))
    if ((inp.pressed || inp.released) && held !== undefined && u?.socket !== undefined) {
      if (u.socket !== held) return void (inp.pressed && (drop(), (held = undefined), (spark = 1), c.sound('buzz')))
      drop()
      const at = sockets.find(m => m.userData.socket === held)!.position
      group.add(cable(held, new THREE.Vector3(at.x, at.y, 0.02)))
      done$.add(held)
      held = undefined
      c.sound('ratchet')
      if (!--left) s.show('ALL LEADS CONNECTED', '', k.pal.ok), setTimeout(done, 450)
    } else if (inp.pressed && held !== undefined) drop(), (held = undefined)
    if (left) s.show(held === undefined ? 'Pick up a lead' : `Plug the ${WIRE_NAMES[held]} lead into its socket`)
  }, () => (held === undefined ? '[Click] a plug, then its socket' : `[Click] the ${WIRE_NAMES[held]} socket`))
}

// ---- Simon: watch the lamps, then press them in the same order (3, then 4) --------------------------------------------
const simon: Make = (c, done) => {
  const k = kit(c.map), group = panel(c, k), parts: THREE.Object3D[] = []
  const seq = Array.from({ length: 4 }, () => (Math.random() * 9) | 0)
  const pads = Array.from({ length: 9 }, (_, i) => {
    const p = k.key(0.085, 0.085, -0.17 + ((i % 3) - 1) * 0.105, -0.03 + (1 - ((i / 3) | 0)) * 0.105, '', k.pal.face)
    p.mesh.userData.pad = i
    group.add(p.mesh)
    parts.push(p.mesh)
    return p
  })
  const s = status(k, 0.26, 0.26, 0.22, -0.03)
  group.add(s.mesh)
  const t = clock()
  let round = 3, pos = 0, busy = true, won = false
  const flash = (i: number, col = k.pal.glow, secs = 0.32) => {
    pads[i].glow(col, 2.6)
    t.after(secs, () => pads[i].rest())
  }
  const play = () => {
    busy = true
    pos = 0
    s.show('WATCH', '…', k.pal.warn)
    seq.slice(0, round).forEach((p, n) => t.after(0.8 + n * 0.62, () => (flash(p), c.sound('beep'))))
    t.after(0.8 + round * 0.62, () => ((busy = false), s.show('REPEAT', `${round - 2}/2`)))
  }
  play()
  return rig(k, group, parts, (dt, inp) => {
    t.tick(dt)
    const i = inp.part?.userData.pad
    if (!inp.pressed || i === undefined || busy || won) return
    if (i !== seq[pos]) {
      c.sound('buzz')
      pads.forEach((_, n) => flash(n, 0xff2030, 0.5))
      return void t.after(0.6, play)
    }
    flash(i)
    c.sound('beep')
    if (++pos < round) return
    if (++round > seq.length) return void ((won = true), s.show('SEQUENCE', 'OK', k.pal.ok), setTimeout(done, 500))
    busy = true
    t.after(0.5, play)
  }, () => (busy ? 'Watch the lamps…' : '[Click] the lamps in the same order'))
}

// ---- Order: press 1 to 9 ----------------------------------------------------------------------------------------------
const order: Make = (c, done) => {
  const k = kit(c.map), group = panel(c, k), parts: THREE.Object3D[] = []
  const keys = shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9]).map((n, i) => {
    const p = k.key(0.085, 0.085, -0.17 + ((i % 3) - 1) * 0.105, -0.03 + (1 - ((i / 3) | 0)) * 0.105, String(n))
    p.mesh.userData.n = n
    group.add(p.mesh)
    parts.push(p.mesh)
    return p
  })
  const s = status(k, 0.26, 0.26, 0.22, -0.03)
  group.add(s.mesh)
  const t = clock()
  let at = 1
  s.show('NEXT', '1')
  return rig(k, group, parts, (dt, inp) => {
    t.tick(dt)
    const n = inp.part?.userData.n
    if (!inp.pressed || n === undefined || at > 9) return
    if (n !== at) {
      at = 1
      c.sound('buzz')
      keys.forEach(p => p.glow(0xff2030, 2))
      t.after(0.4, () => keys.forEach(p => p.rest()))
      return s.show('WRONG', 'FROM 1', k.pal.bad)
    }
    keys.find(p => p.mesh.userData.n === n)!.glow(0x30ff90, 1.4)
    c.sound('beep')
    if (++at > 9) return void (s.show('IN ORDER', 'OK', k.pal.ok), setTimeout(done, 450))
    s.show('NEXT', String(at))
  }, () => `[Click] ${at > 9 ? '' : at} : the numbers 1 to 9 in order`)
}

// ---- Glyphs: find the carving that matches (three in a row) ----------------------------------------------------------
const POINTS = [0, 1, 2].flatMap(y => [0, 1, 2].map(x => [x, y]))
function glyph() {
  const strokes = new Set<string>()
  while (strokes.size < 4) {
    const [a, b] = shuffle([...POINTS]).slice(0, 2)
    if (Math.abs(a[0] - b[0]) > 1 || Math.abs(a[1] - b[1]) > 1) continue
    strokes.add(JSON.stringify([a, b].sort()))
  }
  return [...strokes].sort()
}
function carve(g: CanvasRenderingContext2D, w: number, d: string[], stone: string, groove: string) {
  g.fillStyle = stone
  g.fillRect(0, 0, w, w)
  for (let i = 0; i < 260; i++) (g.fillStyle = `rgba(0,0,0,${Math.random() * 0.12})`), g.fillRect(Math.random() * w, Math.random() * w, 3, 3)
  const at = (p: number[]) => [w * 0.2 + p[0] * w * 0.3, w * 0.2 + p[1] * w * 0.3]
  g.lineCap = 'round'
  for (const [col, off, lw] of [['rgba(255,255,255,0.18)', 3, 0.11], [groove, 0, 0.09]] as const) {
    g.strokeStyle = col
    g.lineWidth = w * lw
    g.beginPath()
    for (const s of d) {
      const [a, b] = JSON.parse(s) as number[][]
      g.moveTo(at(a)[0] + off, at(a)[1] + off)
      g.lineTo(at(b)[0] + off, at(b)[1] + off)
    }
    g.stroke()
  }
}
const glyphs: Make = (c, done) => {
  const k = kit(c.map), group = panel(c, k), parts: THREE.Object3D[] = []
  const stone = c.map === 'jungle' ? '#8a7a5c' : c.map === 'desert' ? '#b0905e' : c.map === 'moon' ? '#6a6e78' : c.map === 'town' ? '#b4ab94' : '#3a3f4c'
  const groove = c.map === 'jungle' ? '#2a1c0c' : c.map === 'desert' ? '#3a2610' : c.map === 'town' ? '#3a3024' : '#0a0c10'
  const tile = (size: number, x: number, y: number) => {
    const s = k.screen(size, size, x, y, 192)
    const m = k.mesh(new THREE.BoxGeometry(size + 0.012, size + 0.012, 0.03), k.std(0x3a3328, { emissiveIntensity: 0.1 }), x, y, 0.015)
    s.mesh.position.set(0, 0, 0.0155)
    m.add(s.mesh)
    group.add(m)
    return { m, s }
  }
  const target = tile(0.15, 0.24, 0.04)
  const frame = k.mesh(new THREE.BoxGeometry(0.19, 0.19, 0.012), k.flat(k.pal.trim, { toneMapped: false }), 0.24, 0.04, 0.003)
  group.add(frame)
  const tiles = Array.from({ length: 6 }, (_, i) => {
    const t = tile(0.105, -0.25 + (i % 3) * 0.13, 0.07 - ((i / 3) | 0) * 0.13)
    t.m.userData.tile = i
    parts.push(t.m)
    return t
  })
  const s = status(k, 0.2, 0.07, 0.24, -0.15)
  group.add(s.mesh)
  const t = clock()
  let round = 0, answer = 0
  const next = () => {
    if (++round > 3) return void (s.show('MATCHED', '', k.pal.ok), setTimeout(done, 450))
    const set = new Map<string, string[]>()
    while (set.size < 6) {
      const d = glyph()
      set.set(d.join(), d)
    }
    const options = [...set.values()]
    answer = (Math.random() * 6) | 0
    target.s.draw((g, w) => carve(g, w, options[answer], stone, groove))
    tiles.forEach((tl, i) => tl.s.draw((g, w) => carve(g, w, options[i], stone, groove)))
    s.show(`Find this one · ${round}/3`)
  }
  next()
  return rig(k, group, parts, (dt, inp) => {
    t.tick(dt)
    const i = inp.part?.userData.tile
    if (!inp.pressed || i === undefined || round > 3) return
    if (i === answer) return void (c.sound('ratchet'), next())
    c.sound('buzz')
    tiles[i].m.position.z = 0.03
    t.after(0.25, () => (tiles[i].m.position.z = 0.015))
  }, () => '[Click] the carving that matches the one in the frame')
}

// ---- Sample: pick the rock whose spectrum matches (two rounds) ----------------------------------------------------------
function spectrum(g: CanvasRenderingContext2D, w: number, h: number, peaks: number[][], color: string, bg: string) {
  g.fillStyle = bg
  g.fillRect(0, 0, w, h)
  g.strokeStyle = '#ffffff14'
  g.lineWidth = 1
  for (let x = 0; x <= w; x += w / 8) g.strokeRect(x, 0, 0.5, h)
  g.strokeStyle = color
  g.lineWidth = Math.max(2, h * 0.05)
  g.lineJoin = 'round'
  g.beginPath()
  for (let i = 0; i <= 80; i++) {
    const x = i / 80
    const y = peaks.reduce((v, [at, depth, width]) => v - depth * Math.exp(-(((x - at) / width) ** 2)), 1)
    g.lineTo(x * w, h * 0.12 + (1 - y) * h * 0.76)
  }
  g.stroke()
}
const sample: Make = (c, done) => {
  const k = kit(c.map), group = panel(c, k), parts: THREE.Object3D[] = []
  const target = k.screen(0.56, 0.1, 0, 0.13, 720)
  group.add(target.mesh)
  const xs = [-0.27, -0.09, 0.09, 0.27]
  const dish = k.std(0x8a8f98, { metalness: 0.7, roughness: 0.3, emissiveIntensity: 0.05 })
  const rocks = xs.map((x, i) => {
    const geo = new THREE.IcosahedronGeometry(0.034, 1)
    const p = geo.attributes.position
    for (let v = 0; v < p.count; v++) p.setXYZ(v, p.getX(v) * (0.8 + Math.random() * 0.4), p.getY(v) * (0.7 + Math.random() * 0.4), p.getZ(v) * (0.75 + Math.random() * 0.3))
    geo.computeVertexNormals()
    const shade = [0x6a6058, 0x857a6c, 0x5a5a62, 0x9a8a72][i]
    const rock = k.mesh(geo, k.std(shade, { roughness: 0.95, metalness: 0, emissiveIntensity: 0.12, flatShading: true }), x, -0.04, 0.04)
    rock.userData.rock = i
    group.add(k.mesh(new THREE.CylinderGeometry(0.05, 0.042, 0.012, 24).rotateX(Math.PI / 2), dish, x, -0.04, 0.006), rock)
    parts.push(rock)
    const scr = k.screen(0.15, 0.07, x, -0.17, 360)
    group.add(scr.mesh)
    return { rock, scr }
  })
  const t = clock()
  let round = 0, right = 0
  const next = () => {
    if (++round > 2) return void (target.draw((g, w, h) => ((g.fillStyle = k.pal.bg), g.fillRect(0, 0, w, h), write(g, 'MATCH CONFIRMED', w / 2, h / 2, h * 0.4, k.pal.ok))), setTimeout(done, 450))
    const peaks = Array.from({ length: 3 }, () => [0.1 + Math.random() * 0.8, 0.5 + Math.random() * 0.5, 0.03 + Math.random() * 0.04])
    const variants = Array.from({ length: 3 }, (_, n) =>
      peaks.map((p, i) => (i === n || (n === 2 && i === 0) ? [clamp(p[0] + (Math.random() < 0.5 ? -1 : 1) * (0.14 + Math.random() * 0.12), 0.08, 0.92), p[1], p[2]] : p)),
    )
    const options = shuffle([peaks, ...variants])
    right = options.indexOf(peaks)
    target.draw((g, w, h) => spectrum(g, w, h, peaks, k.pal.warn, k.pal.bg))
    rocks.forEach((r, i) => r.scr.draw((g, w, h) => spectrum(g, w, h, options[i], k.pal.ink, k.pal.bg)))
  }
  next()
  return rig(k, group, parts, (dt, inp) => {
    t.tick(dt)
    for (const r of rocks) r.rock.rotation.y += dt * 0.4
    const i = inp.part?.userData.rock
    if (!inp.pressed || i === undefined || round > 2) return
    if (i === right) return void (c.sound('ratchet'), next())
    c.sound('buzz')
    rocks[i].scr.draw((g, w, h) => ((g.fillStyle = '#400810'), g.fillRect(0, 0, w, h), write(g, 'NO MATCH', w / 2, h / 2, h * 0.36, k.pal.bad)))
  }, () => `[Click] the rock whose spectrum matches the top one (${Math.min(round, 2)}/2)`)
}

// ---- Switches: flip every breaker up ----------------------------------------------------------------------------------
const switches: Make = (c, done) => {
  const k = kit(c.map), group = panel(c, k), parts: THREE.Object3D[] = []
  const plate = k.std(0x2a2d34, { metalness: 0.6, emissiveIntensity: 0.08 })
  const handle = k.std(k.pal.body === 0xdfe3ea ? 0xffffff : 0xd8d8d8, { emissiveIntensity: 0.2 })
  const on = Array.from({ length: 5 }, () => Math.random() < 0.5)
  on[(Math.random() * 5) | 0] = false
  const levers = on.map((_, i) => {
    const x = -0.28 + i * 0.14
    group.add(k.mesh(new THREE.BoxGeometry(0.07, 0.17, 0.012), plate, x, 0.01, 0.006))
    const pivot = new THREE.Group()
    pivot.position.set(x, 0.01, 0.014)
    const arm = k.mesh(new THREE.BoxGeometry(0.03, 0.085, 0.03), handle, 0, 0.04, 0.012)
    arm.userData.lever = i
    pivot.add(arm)
    group.add(pivot)
    parts.push(arm)
    const lamp = k.lamp(0xff2030, 0.014, x, -0.12)
    group.add(lamp.mesh)
    return { pivot, lamp, angle: 0 }
  })
  const s = status(k, 0.5, 0.06, 0, -0.195)
  group.add(s.mesh)
  let won = false
  return rig(k, group, parts, (dt, inp) => {
    levers.forEach((l, i) => {
      const to = on[i] ? -0.55 : 0.55 + Math.PI // up, or down (flipped round the pivot)
      l.angle += (to - l.angle) * Math.min(1, dt * 18)
      l.pivot.rotation.x = l.angle
      l.lamp.set(1, on[i] ? 0x30ff70 : 0xff2030)
      parts[i].userData.on = on[i]
    })
    const i = inp.part?.userData.lever
    if (inp.pressed && i !== undefined && !won) {
      on[i] = !on[i]
      c.sound('clank')
      if (on.every(Boolean)) (won = true), s.show('ALL BREAKERS ON', '', k.pal.ok), setTimeout(done, 500)
    }
    if (!won) s.show(`${on.filter(Boolean).length}/5 on · flip every one up`)
  }, () => '[Click] a breaker to flip it')
}

// ---- Swipe: drag the card through the reader at a steady pace ----------------------------------------------------------
const swipe: Make = (c, done) => {
  const k = kit(c.map), group = panel(c, k), parts: THREE.Object3D[] = []
  const X0 = -0.28, X1 = 0.26
  const dim = parseInt(k.pal.dim.slice(1), 16)
  group.add(k.mesh(new THREE.BoxGeometry(0.66, 0.012, 0.03), k.std(dim, { emissiveIntensity: 0.35 }), -0.01, -0.06, 0.015)) // the rail
  const reader = k.mesh(new THREE.BoxGeometry(0.1, 0.12, 0.05), k.std(k.pal.body, { emissiveIntensity: 0.08, metalness: 0.5 }), 0.32, -0.02, 0.025)
  group.add(reader)
  // its rim and the slot the card goes into glow, so the reader reads against a dark face
  group.add(k.mesh(new THREE.BoxGeometry(0.104, 0.124, 0.002), k.flat(k.pal.trim), 0.32, -0.02, 0.0005))
  group.add(k.mesh(new THREE.PlaneGeometry(0.006, 0.09), k.flat(k.pal.glow), 0.271, -0.03, 0.035).rotateY(-Math.PI / 2))
  group.add(k.mesh(new THREE.PlaneGeometry(0.07, 0.006), k.flat(k.pal.glow), 0.32, -0.03, 0.0505))
  const led = k.lamp(0xff2030, 0.01, 0.32, 0.05)
  led.mesh.position.z = 0.051
  group.add(led.mesh)
  const tex = k.screen(0.086, 0.054, 0, 0, 256)
  tex.draw((g, w, h) => {
    g.fillStyle = hex(k.pal.trim)
    g.fillRect(0, 0, w, h)
    g.fillStyle = '#0008'
    g.fillRect(0, h * 0.62, w, h * 0.16) // the stripe
    g.fillStyle = '#fff'
    g.fillRect(w * 0.08, h * 0.12, w * 0.24, h * 0.34) // photo
    write(g, 'CREW ID', w * 0.65, h * 0.25, h * 0.16, '#fff')
  })
  const card = k.mesh(new THREE.BoxGeometry(0.09, 0.058, 0.005), k.std(0xffffff, { emissiveIntensity: 0.1 }), X0, -0.03, 0.034)
  tex.mesh.position.z = 0.0031
  card.add(tex.mesh)
  card.userData.card = true
  group.add(card)
  parts.push(card)
  const s = status(k, 0.42, 0.1, -0.08, 0.1)
  group.add(s.mesh)
  let drag = false, t0 = 0, now = 0, back = 0, won = false
  s.show('Swipe your ID through the reader', '', k.pal.ink)
  return rig(k, group, parts, (dt, inp) => {
    now += dt
    if (won) return
    if (inp.pressed && inp.part === card) (drag = true), (t0 = 0)
    if (drag && inp.face) {
      card.position.x = clamp(inp.face.x, X0, X1)
      if (!t0 && card.position.x > X0 + 0.02) t0 = now
      if (card.position.x >= X1) {
        const ms = (now - t0) * 1000
        drag = false
        if (ms >= 250 && ms <= 1400) {
          won = true
          led.set(1, 0x30ff70)
          s.show('ACCEPTED', '', k.pal.ok)
          c.sound('beep')
          return void setTimeout(done, 450)
        }
        led.set(1, 0xff2030)
        s.show(ms < 250 ? 'TOO FAST · try again' : 'TOO SLOW · try again', '', k.pal.bad)
        c.sound('buzz')
        back = 1
      }
    }
    if (drag && !inp.down) {
      drag = false
      if (card.position.x < X1) s.show('Swipe all the way through', '', k.pal.warn), (back = 1)
    }
    if (back && !drag) card.position.x += (X0 - card.position.x) * Math.min(1, dt * 10)
    if (Math.abs(card.position.x - X0) < 0.002) back = 0
  }, () => (drag ? 'Keep it moving, steady…' : 'Hold [Click] on the card and drag it through the reader'))
}

// ---- Hold: press and hold the big button; the machine runs while you do ---------------------------------------------
const hold: Make = (c, done) => {
  const k = kit(c.map), group = panel(c, k), parts: THREE.Object3D[] = []
  const glass = k.std(0x99aabb, { transparent: true, opacity: 0.25, roughness: 0.1, emissiveIntensity: 0.05 })
  group.add(k.mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.3, 20), glass, -0.28, -0.02, 0.035))
  const fill = k.mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.3, 16).translate(0, 0.15, 0), k.flat(k.pal.glow, { toneMapped: false }), -0.28, -0.17, 0.035)
  fill.scale.y = 0.001
  group.add(fill)
  // the works: a piston that pumps, throwing sparks
  const piston = k.mesh(new THREE.BoxGeometry(0.1, 0.14, 0.05), k.std(0x6a7080, { metalness: 0.8, roughness: 0.3, emissiveIntensity: 0.06 }), -0.08, 0.05, 0.04)
  group.add(k.mesh(new THREE.BoxGeometry(0.16, 0.02, 0.06), k.std(0x2a2d34, { metalness: 0.7 }), -0.08, -0.06, 0.03), piston)
  const sparks = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(30 * 3), 3))
  k.keep(sparks)
  const vel = Array.from({ length: 30 }, () => new THREE.Vector3())
  const dots = new THREE.Points(sparks, k.keep(new THREE.PointsMaterial({ color: k.pal.glow, size: 0.008, toneMapped: false })))
  group.add(dots)
  const cap = k.std(0xd02030, { emissiveIntensity: 0.4, roughness: 0.35 })
  const button = k.mesh(new THREE.CylinderGeometry(0.06, 0.065, 0.05, 32).rotateX(Math.PI / 2), cap, 0.2, -0.02, 0.025)
  group.add(k.mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.012, 32).rotateX(Math.PI / 2), k.std(0xffc020, { emissiveIntensity: 0.15 }), 0.2, -0.02, 0.006), button)
  button.userData.button = true
  button.userData.still = true
  parts.push(button)
  const s = status(k, 0.3, 0.07, 0.2, 0.13)
  group.add(s.mesh)
  let on = false, p = 0, t = 0, won = false
  return rig(k, group, parts, (dt, inp) => {
    t += dt
    if (inp.pressed && inp.part === button) on = true
    if (!inp.down) on = false
    if (won) on = false
    if (on) p = Math.min(1, p + dt / 3)
    fill.scale.y = Math.max(0.001, p)
    button.position.z = on ? 0.012 : 0.025
    cap.emissiveIntensity = on ? 1.6 : 0.4
    piston.position.y = 0.05 - (on ? 0.035 * Math.abs(Math.sin(t * 12)) : 0)
    const pos = sparks.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < vel.length; i++) {
      if (on && Math.random() < dt * 8) pos.setXYZ(i, -0.08 + (Math.random() - 0.5) * 0.08, -0.05, 0.07), vel[i].set((Math.random() - 0.5) * 0.4, Math.random() * 0.35, Math.random() * 0.25)
      vel[i].y -= dt * 1.2
      pos.setXYZ(i, pos.getX(i) + vel[i].x * dt, pos.getY(i) + vel[i].y * dt, pos.getZ(i) + vel[i].z * dt)
    }
    pos.needsUpdate = true
    if (on && Math.random() < dt * 9) c.sound('ratchet')
    s.show(won ? 'DONE' : `${Math.round(p * 100)}%`, '', won ? k.pal.ok : on ? k.pal.ink : k.pal.dim)
    if (p >= 1 && !won) (won = true), setTimeout(done, 400)
  }, () => (on ? 'Keep holding…' : 'Hold [Click] on the red button'))
}

// ---- Valve: crank the wheel round at the right speed to keep the needle in the wandering green band --------------------
const valve: Make = (c, done) => {
  const k = kit(c.map), group = panel(c, k), parts: THREE.Object3D[] = []
  const CX = -0.15, CY = -0.03, R = 0.125
  const wheel = new THREE.Group()
  wheel.position.set(CX, CY, 0.03)
  const metal = k.std(c.map === 'jungle' ? 0x9a5a2a : 0xc83030, { metalness: 0.6, roughness: 0.35, emissiveIntensity: 0.18 })
  wheel.add(k.mesh(new THREE.TorusGeometry(R, 0.013, 12, 48), metal))
  for (let i = 0; i < 4; i++) wheel.add(k.mesh(new THREE.BoxGeometry(R * 2, 0.012, 0.01).rotateZ((i * Math.PI) / 4), metal))
  wheel.add(k.mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.03, 20).rotateX(Math.PI / 2), metal))
  wheel.add(k.mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.06, 12).rotateX(Math.PI / 2), k.std(0x222222), R, 0, 0.03)) // the handle
  const grip = k.mesh(new THREE.CircleGeometry(R + 0.03, 32), k.flat(0, { transparent: true, opacity: 0, depthWrite: false }), 0, 0, 0.02)
  grip.userData.still = true
  wheel.add(grip)
  group.add(k.mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.03, 12).rotateX(Math.PI / 2), k.std(0x444444), CX, CY, 0.015), wheel)
  parts.push(grip)
  const gauge = k.screen(0.3, 0.3, 0.21, -0.02, 600)
  group.add(gauge.mesh)
  const t0 = Math.random() * 100
  let angle = 0, speed = 0, needle = -1, fill = 0, t = 0, won = false, last = 0
  const vc = new THREE.Vector2(R, 0)
  const r: Rig = rig(k, group, parts, (dt, inp) => {
    t += dt
    if (inp.pressed && inp.part === grip && inp.face) (r.grab = true), vc.set(inp.face.x - CX, inp.face.y - CY).setLength(R)
    if (!inp.down) r.grab = false
    let turn = 0
    if (r.grab) {
      vc.x += inp.dx * 0.0011
      vc.y -= inp.dy * 0.0011
      vc.setLength(R)
      const a = Math.atan2(vc.y, vc.x)
      turn = Math.atan2(Math.sin(a - angle), Math.cos(a - angle))
      angle = a
    } else vc.set(Math.cos(angle) * R, Math.sin(angle) * R)
    wheel.rotation.z = angle
    if (Math.abs(angle - last) > 0.5) (last = angle), c.sound('ratchet')
    speed += (Math.abs(turn) / Math.max(dt, 1e-3) - speed) * Math.min(1, dt * 4)
    const tt = t0 + t
    const band = 0.05 + 0.45 * Math.sin(tt * 0.45) + 0.15 * Math.sin(tt * 1.3 + 1), half = 0.18
    needle += (clamp((speed / 9) * 2 - 1, -1, 1) - needle) * Math.min(1, dt * 3)
    const ok = Math.abs(needle - band) < half
    if (!won) fill = ok ? Math.min(1, fill + dt / 3) : Math.max(0, fill - dt * 0.25)
    gauge.draw((g, w, h) => {
      g.fillStyle = k.pal.bg
      g.fillRect(0, 0, w, h)
      const cx = w / 2, cy = h * 0.72, rr = w * 0.38, A = 1.15
      g.lineWidth = w * 0.06
      g.strokeStyle = '#ffffff18'
      g.beginPath()
      g.arc(cx, cy, rr, -Math.PI / 2 - A, -Math.PI / 2 + A)
      g.stroke()
      g.strokeStyle = k.pal.ok
      g.beginPath()
      g.arc(cx, cy, rr, -Math.PI / 2 + (band - half) * A, -Math.PI / 2 + (band + half) * A)
      g.stroke()
      g.lineWidth = w * 0.014
      g.strokeStyle = ok ? k.pal.ok : k.pal.bad
      g.beginPath()
      g.moveTo(cx, cy)
      g.lineTo(cx + Math.sin(needle * A) * rr * 1.08, cy - Math.cos(needle * A) * rr * 1.08)
      g.stroke()
      g.fillStyle = '#ccd'
      g.beginPath()
      g.arc(cx, cy, w * 0.025, 0, Math.PI * 2)
      g.fill()
      g.fillStyle = '#ffffff18'
      g.fillRect(w * 0.1, h * 0.86, w * 0.8, h * 0.05)
      g.fillStyle = k.pal.ok
      g.fillRect(w * 0.1, h * 0.86, w * 0.8 * fill, h * 0.05)
      write(g, won ? 'STEADY' : needle < band - half ? 'FASTER' : needle > band + half ? 'SLOWER' : 'HOLD IT THERE', cx, h * 0.12, h * 0.08, won ? k.pal.ok : k.pal.ink)
    })
    if (fill >= 1 && !won) (won = true), (r.grab = false), setTimeout(done, 450)
  }, () => (r.grab ? 'Circle the mouse to turn it: keep the needle in the green' : 'Hold [Click] on the wheel and circle the mouse to crank it'))
  return r
}

// ---- Scrub: wipe the dust off the panel in front of you --------------------------------------------------------------
const scrub: Make = (c, done) => {
  const k = kit(c.map), group = panel(c, k), parts: THREE.Object3D[] = []
  const PW = 0.74, PH = 0.36
  const potatoes = /potato/i.test(c.title)
  const under = k.screen(PW, PH, 0, -0.005, 512)
  under.draw((g, w, h) => {
    if (c.map === 'moon' && /sample/i.test(c.title)) {
      // a slab of anorthosite: pale grey, glinting crystals
      g.fillStyle = '#8f8c86'
      g.fillRect(0, 0, w, h)
      for (let i = 0; i < 900; i++) (g.fillStyle = Math.random() < 0.2 ? '#e8ecf2' : `rgba(40,38,34,${Math.random() * 0.4})`), g.fillRect(Math.random() * w, Math.random() * h, 3, 3)
      return
    }
    if (c.map === 'town' && potatoes) {
      // a bed of dark soil, potatoes in it
      g.fillStyle = '#4a3422'
      g.fillRect(0, 0, w, h)
      for (let i = 0; i < 700; i++) (g.fillStyle = `rgba(20,12,6,${Math.random() * 0.4})`), g.fillRect(Math.random() * w, Math.random() * h, 3, 3)
      for (let i = 0; i < 12; i++) {
        const x = w * (0.1 + (i % 6) * 0.16 + (Math.random() - 0.5) * 0.04), y = h * (0.3 + ((i / 6) | 0) * 0.42 + (Math.random() - 0.5) * 0.1), a = Math.random() * 3
        for (const [dx, dy, k, col] of [[0, 0, 1, '#8a6436'], [-0.006, -0.012, 0.72, '#b48a52'], [-0.01, -0.02, 0.4, '#cba268']] as const) {
          g.fillStyle = col
          g.beginPath()
          g.ellipse(x + dx * w, y + dy * h, w * 0.058 * k, h * 0.085 * k, a, 0, Math.PI * 2)
          g.fill()
        }
        g.fillStyle = '#5a3e20' // eyes
        for (let e = 0; e < 3; e++) g.fillRect(x + (Math.random() - 0.5) * w * 0.07, y + (Math.random() - 0.5) * h * 0.1, 3, 3)
      }
      return
    }
    if (c.map === 'town') {
      // a headstone: pale limestone, the names cut in it
      g.fillStyle = '#c8c0ac'
      g.fillRect(0, 0, w, h)
      for (let i = 0; i < 900; i++) (g.fillStyle = `rgba(80,70,56,${Math.random() * 0.18})`), g.fillRect(Math.random() * w, Math.random() * h, 3, 3)
      ;['IN LOVING MEMORY OF', 'AGNES & THOMAS HALE', 'OF THIS PARISH', '1802 · 1871'].forEach((t, i) => write(g, t, w / 2, h * (0.2 + i * 0.2), h * (i === 1 ? 0.13 : 0.09), '#4a4034', { font: 'Georgia, serif' }))
      return
    }
    // a solar cell or a sight glass: deep blue, silver lines, a sheen
    const sheen = g.createLinearGradient(0, 0, w, h)
    sheen.addColorStop(0, c.map === 'jungle' ? '#3a8ab0' : '#2a4a8a')
    sheen.addColorStop(0.5, c.map === 'jungle' ? '#0e3a50' : '#0e1f44')
    sheen.addColorStop(1, c.map === 'jungle' ? '#1a6a8a' : '#16306a')
    g.fillStyle = sheen
    g.fillRect(0, 0, w, h)
    g.strokeStyle = '#b8c4d8'
    g.lineWidth = 2
    for (let x = 0; x <= w; x += w / 8) g.strokeRect(x, 0, 0.5, h)
    for (let y = 0; y <= h; y += h / 5) g.strokeRect(0, y, w, 0.5)
  })
  under.mesh.position.z = 0.002
  const dust = k.screen(PW, PH, 0, -0.005, 512)
  const d = dust.g
  ;(dust.mesh.material as THREE.MeshBasicMaterial).transparent = true
  dust.mesh.position.z = 0.004
  const grime = c.map === 'jungle' ? ['#5a5a3a', '42,46,24', '120,120,80'] : c.map === 'cyberpunk' ? ['#3a3530', '20,18,16', '90,80,70'] : c.map === 'desert' ? ['#b89868', '120,90,50', '226,200,150'] : c.map === 'town' ? (potatoes ? ['#3a2a1c', '30,20,12', '96,70,46'] : ['#4a5a2a', '36,52,18', '120,140,60']) : ['#8a8478', '60,56,50', '170,164,150']
  dust.draw((g, w, h) => {
    g.fillStyle = grime[0]
    g.fillRect(0, 0, w, h)
    for (let i = 0; i < 3000; i++) (g.fillStyle = `rgba(${Math.random() < 0.5 ? grime[1] : grime[2]},0.5)`), g.fillRect(Math.random() * w, Math.random() * h, 2, 2)
  })
  d.globalCompositeOperation = 'destination-out'
  d.lineCap = 'round'
  d.lineWidth = 46
  dust.mesh.userData.still = true
  group.add(under.mesh, dust.mesh)
  parts.push(dust.mesh)
  const s = status(k, 0.3, 0.032, 0.2, -0.218)
  group.add(s.mesh)
  let prev: THREE.Vector2 | undefined, check = 0, clean = 0, won = false
  return rig(k, group, parts, (dt, inp) => {
    if (won) return
    if (inp.down && inp.part === dust.mesh && inp.uv) {
      const p = new THREE.Vector2(inp.uv.x * dust.canvas.width, (1 - inp.uv.y) * dust.canvas.height)
      d.beginPath()
      d.moveTo((prev ?? p).x, (prev ?? p).y)
      d.lineTo(p.x, p.y)
      d.stroke()
      dust.tex.needsUpdate = true
      if (prev && prev.distanceTo(p) > 30 && Math.random() < 0.3) c.sound('ratchet')
      prev = p
    } else prev = undefined
    if ((check += dt) < 0.2) return
    check = 0
    const a = d.getImageData(0, 0, dust.canvas.width, dust.canvas.height).data
    let left = 0, n = 0
    for (let i = 3; i < a.length; i += 4 * 37) (n += 1), (left += a[i] > 60 ? 1 : 0)
    clean = 1 - left / n
    s.show(`${Math.round(clean * 100)}% ${potatoes ? 'DUG' : 'CLEAN'}`, '', clean > 0.95 ? k.pal.ok : k.pal.ink)
    if (clean > 0.95) (won = true), s.show(potatoes ? 'ALL DUG UP' : 'CLEAN', '', k.pal.ok), setTimeout(done, 450)
  }, () => `Hold [Click] and sweep the crosshair over it to ${potatoes ? 'dig the soil away' : c.map === 'town' ? 'scrub the moss off' : 'wipe the grime off'}`)
}

// ---- Aim: look through the scope and hold the crosshair on something real in the sky --------------------------------
// The Moon's dish finds Earth itself, the town's telescope the balloon everyone came in by; the rest find a thing that's
// put up there for you (a satellite, a comet, a plane, a drone), drifting. Far off (70 m) and past the fog, so only the
// zoom shows it.
function target(c: Ctx, k: Kit): { obj?: THREE.Object3D; label: string; dir: (t: number) => THREE.Vector3 } {
  const az0 = Math.random() * Math.PI * 2
  const el = 0.32 + Math.random() * 0.4
  const D = 70
  const at = (az: number, e: number) => new THREE.Vector3(Math.sin(az) * Math.cos(e), Math.sin(e), -Math.cos(az) * Math.cos(e))
  if (c.map === 'moon' && /dish/i.test(c.title) && c.earth) return { label: 'Earth', dir: () => c.earth!.clone().normalize() }
  const { balloon } = c, to = new THREE.Vector3()
  if (balloon) return { label: 'the balloon', dir: () => balloon.localToWorld(to.set(0, 9, 0)).sub(c.eye).normalize() }
  const g = new THREE.Group()
  const glow = (col: number, size: number) => {
    const sp = new THREE.Sprite(k.keep(new THREE.SpriteMaterial({ color: col, fog: false, depthWrite: false, blending: THREE.AdditiveBlending, map: dotTexture(), toneMapped: false })))
    sp.scale.setScalar(size)
    return sp
  }
  let label: string
  let move = (t: number) => at(az0 + t * 0.012, el)
  if (c.map === 'jungle') {
    const isSmoke = /smoke/i.test(c.title)
    if (isSmoke) {
      label = 'the rescue flare'
      const core = glow(0xff6a1a, 3.2)
      const smoke = glow(0xd8d0c8, 5.5)
      smoke.position.y = 2.4
      g.add(smoke, core)
      g.userData.flap = (t: number) => {
        core.scale.setScalar(2.8 + Math.sin(t * 7) * 0.5)
        smoke.position.y = 2 + Math.sin(t * 1.5) * 0.6
      }
      move = t => at(az0, 0.14 + Math.sin(t * 0.4) * 0.015)
    } else {
      label = 'the rescue plane'
      const body = k.flat(0xd8dce4, { fog: false })
      g.add(k.mesh(new THREE.BoxGeometry(0.45, 0.35, 1.8), body))
      g.add(k.mesh(new THREE.BoxGeometry(2.8, 0.06, 0.55), body, 0, 0.12, -0.15))
      g.add(k.mesh(new THREE.BoxGeometry(0.95, 0.05, 0.3), body, 0, 0.08, 0.75))
      const blink = glow(0xff3828, 1.4)
      blink.position.set(0, 0.25, 0)
      g.add(blink)
      g.userData.flap = (t: number) => (blink.visible = Math.sin(t * 7) > 0)
      move = t => at(az0 + t * 0.04, 0.34 + Math.sin(t * 0.3) * 0.04)
    }
  } else if (c.map === 'moon' && /telescope/i.test(c.title)) {
    label = 'the comet'
    g.add(glow(0xe8f4ff, 2.4))
    const tail = glow(0x8ac8ff, 1)
    tail.scale.set(9, 1.6, 1)
    tail.position.x = 4
    g.add(tail)
    move = t => at(az0 + t * 0.004, el)
  } else {
    label = c.map === 'cyberpunk' ? 'the relay drone' : 'the relay satellite'
    const metal = k.flat(0x9aa4b4, { fog: false })
    g.add(k.mesh(new THREE.BoxGeometry(0.7, 0.7, 1.1), metal))
    for (const s of [-1, 1]) g.add(k.mesh(new THREE.BoxGeometry(2.4, 0.04, 0.8), k.flat(0x1a3a8a, { fog: false }), s * 1.6, 0, 0))
    const blink = glow(0xff3030, 1.2)
    g.add(blink)
    g.userData.flap = (t: number) => (blink.visible = Math.sin(t * 6) > 0)
  }
  g.userData.move = move
  g.userData.D = D
  // Drawn over whatever's between (a tower, a ridge): the scope's view is the dish's, and it's found it.
  g.traverse(o => {
    o.renderOrder = 10
    const m = (o as THREE.Mesh).material as THREE.Material | undefined
    if (m) m.depthTest = false
  })
  return { obj: g, label, dir: move }
}
let dot: THREE.Texture | undefined
function dotTexture() {
  if (dot) return dot
  const c = Object.assign(document.createElement('canvas'), { width: 64, height: 64 })
  const g = c.getContext('2d')!
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  grad.addColorStop(0, '#fff')
  grad.addColorStop(0.3, 'rgba(255,255,255,0.6)')
  grad.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, 64, 64)
  return (dot = new THREE.CanvasTexture(c))
}
const aim: Make = (c, done) => {
  const k = kit(c.map)
  const group = new THREE.Group()
  const tg = target(c, k)
  if (tg.obj) c.scene.add(tg.obj)
  const fwd = new THREE.Vector3()
  let t = 0, held = 0, signal = 0, won = false, ping = 0
  return rig(k, group, [], (dt, inp) => {
    t += dt
    const dir = tg.dir(t)
    if (tg.obj) {
      tg.obj.position.copy(c.eye).addScaledVector(dir, tg.obj.userData.D)
      tg.obj.lookAt(c.eye)
      tg.obj.userData.flap?.(t)
    }
    void inp
    const off = c.look(fwd).angleTo(dir)
    signal = clamp(1 - off / 0.7, 0, 1)
    held = off < 0.026 ? held + dt : Math.max(0, held - dt * 0.8)
    if ((ping -= dt) <= 0 && signal > 0) (ping = 1.1 - signal), c.sound(signal > 0.97 ? 'beep' : 'tick')
    if (held >= 2 && !won) (won = true), c.sound('ratchet'), setTimeout(done, 350)
  }, () => (won ? `Locked on ${tg.label}` : held > 0 ? `Hold it on ${tg.label}…` : `Find ${tg.label}: follow the signal`), {
    scope: () => ({ signal, lock: Math.min(1, held / 2), label: tg.label }),
    dispose: () => {
      if (tg.obj) c.scene.remove(tg.obj)
      k.dispose()
    },
  })
}

// ---- Key (team task): hold your key turned while your partner holds theirs ---------------------------------------------
const key: Make = (c, done) => {
  const k = kit(c.map), group = panel(c, k), parts: THREE.Object3D[] = []
  const barrel = k.mesh(new THREE.CylinderGeometry(0.06, 0.065, 0.04, 32).rotateX(Math.PI / 2), k.std(0xb8bcc4, { metalness: 0.9, roughness: 0.25, emissiveIntensity: 0.08 }), -0.16, -0.03, 0.02)
  group.add(barrel)
  const turn = new THREE.Group()
  turn.position.set(-0.16, -0.03, 0.04)
  const brass = k.std(0xd8a838, { metalness: 0.9, roughness: 0.3, emissiveIntensity: 0.15 })
  const blade = k.mesh(new THREE.BoxGeometry(0.014, 0.05, 0.03), brass, 0, 0, 0.015)
  const bow = k.mesh(new THREE.TorusGeometry(0.028, 0.009, 10, 24), brass, 0, 0.06, 0.03)
  const grip = k.mesh(new THREE.CircleGeometry(0.09, 24), k.flat(0, { transparent: true, opacity: 0, depthWrite: false }), 0, 0.02, 0.04)
  grip.userData.still = true
  turn.add(blade, bow, grip)
  group.add(turn)
  parts.push(grip)
  // two lamps: yours and theirs, named
  const mine = k.lamp(0xffb020, 0.022, 0.1, 0.06)
  const theirs = k.lamp(0x30ff80, 0.022, 0.27, 0.06)
  const tag = (x: number, text: string) => {
    const s = k.screen(0.15, 0.03, x, 0.115, 300)
    s.draw((g, w, h) => write(g, text.toUpperCase(), w / 2, h / 2, h * 0.7, k.pal.ink, { max: w * 0.95 }))
    group.add(s.mesh)
  }
  const d0 = c.duo()
  tag(0.1, 'You')
  tag(0.27, d0 ? c.name(d0.partner) : 'Partner')
  group.add(mine.mesh, theirs.mesh)
  const s = status(k, 0.36, 0.13, 0.185, -0.08)
  group.add(s.mesh)
  let on = false, angle = 0, both = 0, won = false
  const page = c.touch ? 'page them' : '[Y] page'
  const r = rig(k, group, parts, (dt, inp) => {
    const d = c.duo()
    if (!d || d.station !== c.station) {
      if (!won) (won = true), (on = false), s.show('KEYS TURNED', 'DONE', k.pal.ok), c.sound('ratchet'), setTimeout(done, 700)
    } else {
      const want = !won && (on ? inp.down : inp.pressed && inp.part === grip)
      if (want !== on) (on = want), c.hold(on), c.sound('clank')
      const them = !!d.held || !!d.solo
      mine.set(on ? 1 : 0)
      theirs.set(them ? 1 : 0)
      both = on && them ? both + dt : 0
      const where = c.room(d.other)
      if (on && them) s.show('BOTH KEYS TURNED', `${Math.min(100, Math.round((both * 1000 * 100) / KEY_MS))}%`, k.pal.ok, 'keep holding')
      else if (on) s.show(`WAITING FOR ${c.name(d.partner).toUpperCase()}`, 'HOLD', k.pal.warn, `their key is in ${where} · ${page}`)
      else if (them) s.show(`${c.name(d.partner).toUpperCase()} IS HOLDING`, 'TURN NOW', k.pal.ok, 'hold your key')
      else s.show(`TURN WITH ${c.name(d.partner).toUpperCase()}`, 'AT ONCE', k.pal.ink, `their key is in ${where} · ${page}`)
    }
    angle += ((on || won ? -Math.PI / 2 : 0) - angle) * Math.min(1, dt * 14)
    turn.rotation.z = angle
  }, () => (won ? '' : on ? 'Keep holding [Click] till both keys have turned' : 'Hold [Click] on the key to turn it'), {
    dispose: () => {
      if (on) c.hold(false)
      k.dispose()
    },
  })
  return r
}

// ---- Readout (team task): read the code here, and get it to your partner at the keypad -------------------------------
const readout: Make = (c, done) => {
  const k = kit(c.map), group = panel(c, k)
  const scr = k.screen(0.74, 0.4, 0, -0.025, 900)
  group.add(scr.mesh)
  c.read()
  const slate = c.map === 'town' // chalked on a slate, not sent
  let t = 0, won = false, was = ''
  return rig(k, group, [], dt => {
    t += dt
    const d = c.duo()
    const gone = !d || d.station !== c.station
    if (gone && !won) (won = true), c.sound('ratchet'), setTimeout(done, 900)
    const name = d ? c.name(d.partner) : ''
    const code = d?.code?.join(' ') ?? ''
    const key = `${gone}|${code}|${d?.wrong}|${d?.solo}|${Math.floor(t * 3) % 4}`
    if (key === was) return
    was = key
    scr.draw((g, w, h) => {
      g.fillStyle = k.pal.bg
      g.fillRect(0, 0, w, h)
      for (let y = 0; y < h; y += 4) (g.fillStyle = '#ffffff06'), g.fillRect(0, y, w, 1) // scanlines
      if (gone) return write(g, 'CODE ACCEPTED', w / 2, h / 2, h * 0.14, k.pal.ok, { font: DISPLAY, weight: 800 })
      write(g, slate ? 'CHALKED ON THE SLATE' : 'TRANSMISSION', w / 2, h * 0.11, h * 0.07, k.pal.dim)
      if (!code) write(g, (slate ? 'READING' : 'DECRYPTING') + '.'.repeat(Math.floor(t * 3) % 4), w / 2, h * 0.42, h * 0.11, k.pal.warn)
      else write(g, code, w / 2, h * 0.42, h * 0.3, k.pal.ink, { font: DISPLAY, weight: 800 })
      const tell = d!.solo ? `${name} is gone: the code went through on its own` : `Tell ${name}: their ${slate ? 'lock' : 'keypad'} is in ${c.room(d!.other)}`
      write(g, tell, w / 2, h * 0.73, h * 0.055, k.pal.ink, { max: w * 0.92 })
      if (d!.wrong) write(g, `⚠ A WRONG CODE WAS ENTERED ×${d!.wrong}`, w / 2, h * 0.87, h * 0.06, k.pal.bad, { max: w * 0.92 })
      else write(g, c.touch ? 'talk, or page them' : 'talk, or press [Y] to page them', w / 2, h * 0.87, h * 0.05, k.pal.dim)
    })
  }, () => {
    const d = c.duo()
    return d?.code ? `Read it to ${c.name(d.partner)}: talk, or [Y] to page` : ''
  })
}

// ---- Keypad (team task): enter the code your partner reads you ---------------------------------------------------------
const keypad: Make = (c, done) => {
  const k = kit(c.map), group = panel(c, k), parts: THREE.Object3D[] = []
  const typed: number[] = []
  const keys = Array.from({ length: 9 }, (_, i) => {
    const p = k.key(0.07, 0.062, -0.235 + (i % 3) * 0.085, 0.13 - ((i / 3) | 0) * 0.075, String(i + 1))
    p.mesh.userData.n = i + 1
    group.add(p.mesh)
    parts.push(p.mesh)
    return p
  })
  const clr = k.key(0.07, 0.062, -0.235, -0.095, 'CLR', 0x5a2020)
  const ok = k.key(0.155, 0.062, -0.1075, -0.095, 'OK', 0x1f5a30)
  ;[clr.mesh, ok.mesh].forEach(m => ((m.userData.cmd = m === ok.mesh ? 'ok' : 'clr'), group.add(m), parts.push(m)))
  const scr = k.screen(0.4, 0.36, 0.17, -0.005, 720)
  group.add(scr.mesh)
  let wrongSeen = c.duo()?.wrong ?? 0, flash = 0, won = false, t = 0, was = '', note = ''
  return rig(k, group, parts, (dt, inp) => {
    t += dt
    flash = Math.max(0, flash - dt)
    const d = c.duo()
    const gone = !d || d.station !== c.station
    if (gone && !won) (won = true), c.sound('ratchet'), setTimeout(done, 800)
    if (d && d.wrong > wrongSeen) (wrongSeen = d.wrong), (flash = 1.6), (typed.length = 0), c.sound('buzz')
    const ready = !!d && (d.read || !!d.solo)
    const u = inp.part?.userData
    if (inp.pressed) note = '' // a note stays up till the next press
    if (inp.pressed && u && !gone) {
      if (u.n && typed.length < CODE_LEN) typed.push(u.n), c.sound('beep')
      if (u.cmd === 'clr') (typed.length = 0), c.sound('beep')
      if (u.cmd === 'ok') {
        if (!ready) (note = 'nothing to check it against yet'), c.sound('buzz')
        else if (typed.length < CODE_LEN) (note = `${CODE_LEN} digits`), c.sound('buzz')
        else c.enter([...typed]), (note = 'checking…')
      }
    }
    const name = d ? c.name(d.partner) : ''
    const key = [gone, typed.join(''), flash > 0, ready, d?.solo, note, Math.floor(t * 2) % 2].join('|')
    if (key === was) return
    was = key
    scr.draw((g, w, h) => {
      g.fillStyle = flash > 0 ? '#3a0610' : k.pal.bg
      g.fillRect(0, 0, w, h)
      if (gone) return write(g, 'CODE ACCEPTED', w / 2, h / 2, h * 0.13, k.pal.ok, { font: DISPLAY, weight: 800 })
      const slots = Array.from({ length: CODE_LEN }, (_, i) => (typed[i] ?? (i === typed.length && Math.floor(t * 2) % 2 ? '_' : '·'))).join(' ')
      write(g, flash > 0 ? 'WRONG CODE' : slots, w / 2, h * 0.3, h * 0.2, flash > 0 ? k.pal.bad : k.pal.ink, { font: DISPLAY, weight: 800 })
      const info = d!.solo ? `${name} is gone. The code is ${d!.code?.join('')}` : ready ? `Enter the code ${name} gives you` : `${name} hasn't read the code yet (it's in ${c.room(d!.other)})`
      g.font = `600 ${h * 0.065}px ${FONT}`
      lines(g, info, w * 0.9).forEach((l, i) => write(g, l, w / 2, h * 0.6 + i * h * 0.09, h * 0.065, ready || d!.solo ? k.pal.ink : k.pal.warn))
      if (note) write(g, note, w / 2, h * 0.9, h * 0.055, k.pal.dim)
    })
  }, () => {
    const d = c.duo()
    return d && !d.read && !d.solo
      ? `Waiting for ${c.name(d.partner)} to read the code: [Y] page them`
      : c.map === 'jungle' && c.title === 'Tune the boat radio'
        ? '[Click] digits, then OK · opens noisy 2-way radio'
        : c.map === 'cyberpunk' && c.title === 'Enter the grid override code'
          ? '[Click] digits, then OK · unlocks doors & boosts vision 30s'
          : c.map === 'moon' && c.title === 'Enter the coolant code'
            ? '[Click] digits, then OK · cools reactor (+15s sab cooldown)'
            : '[Click] the digits, then OK'
  })
}

// ---- Riddle: read it here; its answer is a room, where something waits for you alone ----------------------------------
const riddle: Make = (c, done) => {
  void done
  const k = kit(c.map), group = panel(c, k)
  const scr = k.screen(0.74, 0.42, 0, -0.025, 900)
  group.add(scr.mesh)
  if (!c.hunt()) c.read()
  const paper = c.map === 'jungle' || c.map === 'town'
  let was: string | undefined
  return rig(k, group, [], () => {
    const h0 = c.hunt()
    const text = h0?.station === c.station ? h0.riddle : ''
    if (text === was) return
    was = text
    scr.draw((g, w, h) => {
      g.fillStyle = paper ? '#d8c49a' : k.pal.bg
      g.fillRect(0, 0, w, h)
      if (paper) for (let i = 0; i < 1400; i++) (g.fillStyle = `rgba(90,60,20,${Math.random() * 0.08})`), g.fillRect(Math.random() * w, Math.random() * h, 4, 4)
      const ink = paper ? '#3a2410' : k.pal.ink
      write(g, paper ? '— a page, torn out —' : c.map === 'moon' ? 'PERSONAL LOG · ENCRYPTED' : 'DEAD DROP · DECRYPTED', w / 2, h * 0.1, h * 0.055, paper ? '#6a4a20' : k.pal.dim)
      if (!text) return write(g, 'decoding…', w / 2, h / 2, h * 0.08, ink)
      g.font = `italic 500 ${h * 0.085}px ${paper ? 'Georgia, serif' : FONT}`
      const ls = lines(g, `"${text}"`, w * 0.84)
      ls.forEach((l, i) => {
        g.fillStyle = ink
        g.textAlign = 'center'
        g.textBaseline = 'middle'
        g.fillText(l, w / 2, h * 0.45 + (i - (ls.length - 1) / 2) * h * 0.11)
      })
      write(g, 'The answer is a room. Something is hidden there, for you alone.', w / 2, h * 0.88, h * 0.048, paper ? '#6a4a20' : k.pal.warn, { max: w * 0.9 })
    })
  }, () => (was ? 'Solve it, then go and find what it hides ([WASD] to leave)' : ''))
}

// ---- Chisel: chip the glowing crystals out of the rock face --------------------------------------------------------
const chisel: Make = (c, done) => {
  const k = kit(c.map), group = panel(c, k), parts: THREE.Object3D[] = []
  const rock = k.mesh(new THREE.BoxGeometry(0.74, 0.36, 0.02), k.std(0x3a322c, { roughness: 0.95 }), 0, -0.04, 0.01)
  group.add(rock)
  const spots = [[-0.22, 0.04], [-0.07, -0.1], [0.09, 0.03], [0.23, -0.09]] as const
  const order = shuffle([0, 1, 2, 3])
  const mats = spots.map(() => k.std(0x66ccff, { emissive: 0x3399ff, emissiveIntensity: 0.15, roughness: 0.2, metalness: 0.1 }))
  const shards = spots.map(([x, y], i) => {
    const m = k.mesh(new THREE.ConeGeometry(0.055, 0.14, 5).rotateX(Math.PI / 2), mats[i], x, y, 0.05)
    m.rotation.z = i * 1.1
    m.userData.idx = i
    group.add(m)
    parts.push(m)
    return m
  })
  const scr = k.screen(0.7, 0.07, 0, 0.175, 700)
  group.add(scr.mesh)
  let step = 0, t = 0, bad = 0, won = false, was = ''
  return rig(k, group, parts, (dt, inp) => {
    t += dt
    bad = Math.max(0, bad - dt)
    const target = order[step]
    for (let i = 0; i < shards.length; i++) {
      const active = i === target && !won
      mats[i].emissiveIntensity = active ? 0.55 + 0.45 * Math.sin(t * 7) : 0.08
      const s = shards[i].visible ? (active ? 1.08 + 0.06 * Math.sin(t * 7) : 1) : 0
      shards[i].scale.setScalar(s)
    }
    if (inp.pressed && !won) {
      if (inp.part?.userData.idx === target) {
        shards[target].visible = false
        step++
        c.sound('ratchet')
        if (step >= order.length) (won = true), setTimeout(done, 450)
      } else if (inp.part) {
        bad = 0.5
        c.sound('buzz')
      }
    }
    const key = `${step}|${bad > 0}|${won}`
    if (key === was) return
    was = key
    scr.draw((g, w, h) => {
      g.fillStyle = bad > 0 ? '#3a0610' : k.pal.bg
      g.fillRect(0, 0, w, h)
      write(g, won ? 'CRYSTAL HARVESTED' : bad > 0 ? 'WRONG FRACTURE' : `CHIP THE GLOWING CRYSTAL (${step}/${order.length})`, w / 2, h / 2, h * 0.46, won ? k.pal.ok : bad > 0 ? k.pal.bad : k.pal.ink, { max: w * 0.92 })
    })
  }, () => '[Click] the glowing crystal to chip it loose')
}

// ---- Tune: turn the frequency and gain dials to match the rescue waveform ------------------------------------------
const tune: Make = (c, done) => {
  const k = kit(c.map), group = panel(c, k), parts: THREE.Object3D[] = []
  const makeKnob = (y: number, label: string) => {
    const g = new THREE.Group()
    g.position.set(-0.24, y, 0.025)
    const cap = k.mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.035, 24).rotateX(Math.PI / 2), k.std(0xb8863a, { metalness: 0.6, roughness: 0.35 }))
    const mark = k.mesh(new THREE.BoxGeometry(0.01, 0.04, 0.012), k.flat(0x111111), 0, 0.022, 0.018)
    const hit = k.mesh(new THREE.CircleGeometry(0.07, 20), k.flat(0, { transparent: true, opacity: 0, depthWrite: false }), 0, 0, 0.02)
    hit.userData.still = true
    g.add(cap, mark, hit)
    group.add(g)
    parts.push(hit)
    const tag = k.screen(0.14, 0.036, -0.24, y - 0.075, 220)
    tag.draw((ctx, w, h) => {
      ctx.fillStyle = k.pal.bg
      ctx.fillRect(0, 0, w, h)
      write(ctx, label, w / 2, h / 2, h * 0.65, k.pal.ink)
    })
    group.add(tag.mesh)
    return { g, hit }
  }
  const fKnob = makeKnob(0.09, 'FREQ')
  const aKnob = makeKnob(-0.08, 'GAIN')
  const scr = k.screen(0.46, 0.36, 0.13, -0.01, 640)
  group.add(scr.mesh)
  const tf = 1.6 + Math.random() * 2.4, ta = 0.45 + Math.random() * 0.4
  let freq = 1 + Math.random() * 3, amp = 0.25 + Math.random() * 0.65
  while (Math.abs(freq - tf) < 0.6) freq = 1 + Math.random() * 3
  let lock = 0, t = 0, won = false, active: 'f' | 'a' | undefined
  const r: Rig = rig(k, group, parts, (dt, inp) => {
    t += dt
    if (inp.pressed) active = inp.part === fKnob.hit ? 'f' : inp.part === aKnob.hit ? 'a' : undefined
    if (!inp.down) active = undefined
    r.grab = !!active
    if (active === 'f') freq = clamp(freq + (inp.dx - inp.dy) * 0.008, 1, 4.5)
    if (active === 'a') amp = clamp(amp + (inp.dx - inp.dy) * 0.003, 0.2, 0.95)
    fKnob.g.rotation.z = -(freq - 1) * 1.1
    aKnob.g.rotation.z = -(amp - 0.2) * 3.2
    const aligned = Math.abs(freq - tf) < 0.28 && Math.abs(amp - ta) < 0.1
    if (!won) lock = aligned ? Math.min(1, lock + dt / 0.9) : Math.max(0, lock - dt * 0.6)
    if (lock >= 1 && !won) (won = true), c.sound('ratchet'), setTimeout(done, 400)
    scr.draw((g, w, h) => {
      g.fillStyle = k.pal.bg
      g.fillRect(0, 0, w, h)
      const cy = h * 0.48
      g.setLineDash([8, 6])
      g.strokeStyle = k.pal.dim
      g.lineWidth = 3
      g.beginPath()
      for (let x = 20; x <= w - 20; x += 6) {
        const u = ((x - 20) / (w - 40)) * Math.PI * 2
        const y = cy - Math.sin(u * tf + t * 2) * ta * h * 0.3
        x === 20 ? g.moveTo(x, y) : g.lineTo(x, y)
      }
      g.stroke()
      g.setLineDash([])
      g.strokeStyle = aligned || won ? k.pal.ok : k.pal.warn
      g.lineWidth = 4
      g.beginPath()
      for (let x = 20; x <= w - 20; x += 6) {
        const u = ((x - 20) / (w - 40)) * Math.PI * 2
        const y = cy - Math.sin(u * freq + t * 2) * amp * h * 0.3
        x === 20 ? g.moveTo(x, y) : g.lineTo(x, y)
      }
      g.stroke()
      g.fillStyle = '#ffffff1c'
      g.fillRect(24, h * 0.84, w - 48, 14)
      g.fillStyle = aligned || won ? k.pal.ok : k.pal.ink
      g.fillRect(24, h * 0.84, (w - 48) * lock, 14)
      write(g, won ? 'SIGNAL LOCKED' : aligned ? 'HOLD STEADY…' : c.map === 'town' ? 'FIND THE BROADCAST' : 'MATCH RESCUE WAVEFORM', w / 2, h * 0.1, h * 0.08, won || aligned ? k.pal.ok : k.pal.ink)
    })
  }, () => (c.map === 'jungle' ? '[Drag] FREQ & GAIN · boosts radio to all (1 random player misses it)' : '[Drag] FREQ and GAIN knobs until the waves match'))
  return r
}

// ---- Stoke: pump the bellows to keep the flame in the green band -----------------------------------------------------
const stoke: Make = (c, done) => {
  const k = kit(c.map), group = panel(c, k), parts: THREE.Object3D[] = []
  const bellows = k.mesh(new THREE.BoxGeometry(0.18, 0.22, 0.05), k.std(0x8a4824, { roughness: 0.7 }), -0.22, -0.02, 0.025)
  group.add(bellows)
  parts.push(bellows)
  const f1 = k.mesh(new THREE.ConeGeometry(0.08, 0.18, 7), k.flat(0xff5518), 0.02, -0.06, 0.03)
  const f2 = k.mesh(new THREE.ConeGeometry(0.05, 0.13, 7), k.flat(0xffcc33), 0.02, -0.07, 0.05)
  group.add(k.mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.04, 12).rotateX(Math.PI / 2), k.std(0x3a2a1d), 0.02, -0.14, 0.015), f1, f2)
  const scr = k.screen(0.24, 0.36, 0.24, -0.01, 400)
  group.add(scr.mesh)
  let heat = 0.22, fill = 0, squash = 0, t = 0, won = false
  return rig(k, group, parts, (dt, inp) => {
    t += dt
    squash = Math.max(0, squash - dt * 5)
    if (inp.pressed && inp.part === bellows && !won) {
      heat = Math.min(1, heat + 0.17)
      squash = 1
      c.sound('click')
    }
    heat = Math.max(0, heat - dt * 0.16)
    const ok = heat >= 0.5 && heat <= 0.85
    const hot = heat > 0.85
    if (!won) fill = ok ? Math.min(1, fill + dt / 2.8) : Math.max(0, fill - dt * 0.12)
    if (fill >= 1 && !won) (won = true), c.sound('ratchet'), setTimeout(done, 400)
    bellows.scale.z = 1 - squash * 0.45
    const pulse = 0.92 + 0.1 * Math.sin(t * 14)
    f1.scale.set(0.4 + heat * 0.8, (0.3 + heat * 1.1) * pulse, 0.5)
    f2.scale.set(0.35 + heat * 0.75, (0.25 + heat * 1.1) * pulse, 0.5)
    scr.draw((g, w, h) => {
      g.fillStyle = k.pal.bg
      g.fillRect(0, 0, w, h)
      const bx = w * 0.24, bw = w * 0.2, by = h * 0.16, bh = h * 0.72
      g.fillStyle = '#ffffff18'
      g.fillRect(bx, by, bw, bh)
      g.fillStyle = '#3dff9a40'
      g.fillRect(bx, by + bh * (1 - 0.85), bw, bh * 0.35)
      g.fillStyle = hot ? k.pal.bad : ok ? k.pal.ok : k.pal.warn
      g.fillRect(bx, by + bh * (1 - heat), bw, bh * heat)
      const px = w * 0.62
      g.fillStyle = '#ffffff18'
      g.fillRect(px, by, bw, bh)
      g.fillStyle = k.pal.ok
      g.fillRect(px, by + bh * (1 - fill), bw, bh * fill)
      write(g, won ? 'LIT!' : hot ? 'TOO HOT' : ok ? 'GOOD' : 'PUMP', w / 2, h * 0.08, h * 0.085, hot ? k.pal.bad : ok || won ? k.pal.ok : k.pal.ink)
    })
  }, () => '[Click] the bellows to keep heat in the green band')
}

// ---- Pump: stroke the drum hand-pump handle up and down to fill the jerrycan ---------------------------------------
const pump: Make = (c, done) => {
  const k = kit(c.map), group = panel(c, k), parts: THREE.Object3D[] = []
  const drum = k.mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.28, 16), k.std(0x3a5440, { roughness: 0.6 }), -0.22, -0.05, 0.04)
  const lever = new THREE.Group()
  lever.position.set(-0.22, 0.08, 0.06)
  const rod = k.mesh(new THREE.BoxGeometry(0.025, 0.2, 0.025), k.std(0x555555, { metalness: 0.6 }), 0, 0.08, 0)
  const grip = k.mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.14, 12).rotateZ(Math.PI / 2), k.std(0xc83828), 0, 0.18, 0.01)
  const hit = k.mesh(new THREE.PlaneGeometry(0.24, 0.34), k.flat(0, { transparent: true, opacity: 0, depthWrite: false }), 0, 0.08, 0.03)
  hit.userData.still = true
  lever.add(rod, grip, hit)
  group.add(drum, lever)
  parts.push(hit)
  const scr = k.screen(0.38, 0.36, 0.16, -0.01, 600)
  group.add(scr.mesh)
  let pos = 0.9, armed = true, fill = 0, spill = 0, settle = 0, won = false, was = ''
  const r: Rig = rig(k, group, parts, (dt, inp) => {
    spill = Math.max(0, spill - dt)
    if (inp.pressed && inp.part === hit && !won) r.grab = true
    if (!inp.down) r.grab = false
    if (r.grab) pos = clamp(pos - inp.dy * 0.0045, 0, 1)
    if (pos > 0.78) armed = true
    if (armed && pos < 0.18 && !won) {
      armed = false
      fill += 0.22
      if (fill > 0.94) {
        fill = 0.62
        spill = 0.8
        c.sound('buzz')
      } else {
        c.sound('ratchet')
      }
    }
    lever.rotation.x = 0.45 - pos * 0.85
    const inBand = fill >= 0.78 && fill <= 0.94
    settle = inBand && !r.grab && !won ? settle + dt : 0
    if (settle > 0.35 && !won) (won = true), c.sound('click'), setTimeout(done, 400)
    const key = `${Math.round(fill * 50)}|${spill > 0}|${inBand}|${won}`
    if (key === was) return
    was = key
    scr.draw((g, w, h) => {
      g.fillStyle = spill > 0 ? '#3a0610' : k.pal.bg
      g.fillRect(0, 0, w, h)
      const bx = w * 0.34, bw = w * 0.32, by = h * 0.18, bh = h * 0.68
      g.fillStyle = '#ffffff18'
      g.fillRect(bx, by, bw, bh)
      g.fillStyle = '#3dff9a45'
      g.fillRect(bx, by + bh * (1 - 0.94), bw, bh * 0.16)
      g.fillStyle = '#ff335540'
      g.fillRect(bx, by, bw, bh * 0.06)
      g.fillStyle = spill > 0 ? k.pal.bad : inBand || won ? k.pal.ok : k.pal.warn
      g.fillRect(bx, by + bh * (1 - fill), bw, bh * fill)
      write(g, won ? 'CANISTER FULL' : spill > 0 ? 'OVERFLOW!' : inBand ? 'STOP — FULL!' : 'STROKE HANDLE DOWN', w / 2, h * 0.09, h * 0.075, won || inBand ? k.pal.ok : spill > 0 ? k.pal.bad : k.pal.ink)
    })
  }, () => '[Drag] pump handle up & down to fill to the green mark')
  return r
}

// ---- Fuel: seat the nozzle, then squeeze the trigger and release in the green FULL zone ----------------------------
const fuel: Make = (c, done) => {
  const k = kit(c.map), group = panel(c, k), parts: THREE.Object3D[] = []
  const port = k.mesh(new THREE.CylinderGeometry(0.065, 0.075, 0.04, 16).rotateX(Math.PI / 2), k.std(0x444444, { metalness: 0.6 }), -0.05, -0.04, 0.02)
  const capHole = k.mesh(new THREE.CircleGeometry(0.045, 16), k.flat(0x111111), -0.05, -0.04, 0.042)
  const nozzle = new THREE.Group()
  nozzle.position.set(-0.26, -0.08, 0.05)
  const body = k.mesh(new THREE.BoxGeometry(0.07, 0.14, 0.05), k.std(0xc83828), 0, 0, 0)
  const spout = k.mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.1, 10), k.std(0x888888, { metalness: 0.7 }), 0, 0.1, 0)
  const trigger = k.mesh(new THREE.BoxGeometry(0.025, 0.07, 0.03), k.std(0x222222), 0.035, -0.01, 0.01)
  nozzle.add(body, spout, trigger)
  group.add(port, capHole, nozzle)
  parts.push(body, spout, trigger)
  const scr = k.screen(0.32, 0.36, 0.2, -0.01, 520)
  group.add(scr.mesh)
  let seated = false, level = 0, spill = 0, won = false, was = ''
  return rig(k, group, parts, (dt, inp) => {
    spill = Math.max(0, spill - dt)
    if (!seated && inp.pressed && inp.part) {
      seated = true
      nozzle.position.set(-0.05, -0.11, 0.06)
      c.sound('click')
    } else if (seated && !won) {
      const squeezing = inp.down && !!inp.part
      trigger.position.x = squeezing ? 0.02 : 0.035
      if (squeezing) {
        level += dt * 0.44
        if (level > 0.93) {
          level = 0.55
          spill = 0.8
          c.sound('buzz')
        }
      } else if (inp.released && level >= 0.75 && level <= 0.93) {
        won = true
        c.sound('ratchet')
        setTimeout(done, 400)
      }
    }
    const inBand = level >= 0.75 && level <= 0.93
    const key = `${seated}|${Math.round(level * 60)}|${spill > 0}|${won}`
    if (key === was) return
    was = key
    scr.draw((g, w, h) => {
      g.fillStyle = spill > 0 ? '#3a0610' : k.pal.bg
      g.fillRect(0, 0, w, h)
      const bx = w * 0.34, bw = w * 0.32, by = h * 0.18, bh = h * 0.68
      g.fillStyle = '#ffffff18'
      g.fillRect(bx, by, bw, bh)
      g.fillStyle = '#3dff9a45'
      g.fillRect(bx, by + bh * (1 - 0.93), bw, bh * 0.18)
      g.fillStyle = '#ff335540'
      g.fillRect(bx, by, bw, bh * 0.07)
      g.fillStyle = spill > 0 ? k.pal.bad : inBand || won ? k.pal.ok : k.pal.warn
      g.fillRect(bx, by + bh * (1 - level), bw, bh * level)
      write(g, won ? 'TANK FULL' : !seated ? 'INSERT NOZZLE' : spill > 0 ? 'SPILLED!' : inBand ? 'RELEASE NOW!' : 'SQUEEZE TRIGGER', w / 2, h * 0.09, h * 0.08, won || inBand ? k.pal.ok : spill > 0 ? k.pal.bad : k.pal.ink)
    })
  }, () => (seated ? 'Hold [Click] on nozzle to fill, release in green' : '[Click] the red nozzle to insert it'))
}

// ---- Sluice: knock out the 3 locking pegs, then drag the wooden gate up ---------------------------------------------
const sluice: Make = (c, done) => {
  const k = kit(c.map), group = panel(c, k), parts: THREE.Object3D[] = []
  const frame = k.mesh(new THREE.BoxGeometry(0.46, 0.38, 0.02), k.std(0x3a2a1a), -0.12, -0.02, 0.01)
  const gate = new THREE.Group()
  gate.position.set(-0.12, -0.08, 0.03)
  const board = k.mesh(new THREE.BoxGeometry(0.36, 0.22, 0.025), k.std(0x6e4b2a, { roughness: 0.85 }))
  const handle = k.mesh(new THREE.BoxGeometry(0.18, 0.035, 0.045), k.std(0xb8863a, { metalness: 0.4 }), 0, 0.06, 0.025)
  const dragHit = k.mesh(new THREE.PlaneGeometry(0.36, 0.22), k.flat(0, { transparent: true, opacity: 0, depthWrite: false }), 0, 0, 0.05)
  dragHit.userData.still = true
  gate.add(board, handle, dragHit)
  group.add(frame, gate)
  parts.push(dragHit)
  const pegs = [-0.11, 0, 0.11].map((x, i) => {
    const p = k.mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.07, 10).rotateX(Math.PI / 2), k.std(0xd8a84a), -0.12 + x, -0.14, 0.05)
    p.userData.peg = i
    group.add(p)
    parts.push(p)
    return p
  })
  const scr = k.screen(0.24, 0.36, 0.24, -0.01, 420)
  group.add(scr.mesh)
  let cleared = 0, lift = 0, won = false, was = ''
  const r: Rig = rig(k, group, parts, (dt, inp) => {
    void dt
    if (inp.pressed && inp.part?.userData.peg !== undefined && !won) {
      inp.part.visible = false
      cleared++
      c.sound('click')
    }
    const unlocked = cleared >= pegs.length
    if (unlocked && inp.pressed && inp.part === dragHit && !won) r.grab = true
    if (!inp.down) r.grab = false
    if (r.grab && unlocked && !won) {
      lift = clamp(lift - inp.dy * 0.004, 0, 1)
      if (lift >= 0.92) {
        lift = 1
        won = true
        r.grab = false
        c.sound('ratchet')
        setTimeout(done, 400)
      }
    }
    gate.position.y = -0.08 + lift * 0.16
    const key = `${cleared}|${Math.round(lift * 40)}|${won}`
    if (key === was) return
    was = key
    scr.draw((g, w, h) => {
      g.fillStyle = k.pal.bg
      g.fillRect(0, 0, w, h)
      const bx = w * 0.38, bw = w * 0.24, by = h * 0.2, bh = h * 0.66
      g.fillStyle = '#ffffff18'
      g.fillRect(bx, by, bw, bh)
      g.fillStyle = won ? k.pal.ok : k.pal.ink
      g.fillRect(bx, by + bh * (1 - lift), bw, bh * lift)
      write(g, won ? 'SLUICE OPEN' : unlocked ? 'DRAG GATE UP' : `PULL PEGS (${cleared}/3)`, w / 2, h * 0.1, h * 0.085, won ? k.pal.ok : unlocked ? k.pal.warn : k.pal.ink, { max: w * 0.92 })
    })
  }, () => (cleared < 3 ? '[Click] the 3 locking pegs to remove them' : '[Drag] the wooden gate upward'))
  return r
}

// ---- Breach: click the matching hex packet nodes in sequence (two rounds) -----------------------------------------
const HEX_POOL = ['A7', 'F3', '0E', '9C', '4B', 'D2', '7A', 'C5', '1F', '8D', 'E4', '39']
const breach: Make = (c, done) => {
  const k = kit(c.map), group = panel(c, k), parts: THREE.Object3D[] = []
  const cells = shuffle([...HEX_POOL])
  const keys = cells.map((code, i) => {
    const col = i % 4, row = (i / 4) | 0
    const p = k.key(0.14, 0.078, -0.255 + col * 0.17, 0.045 - row * 0.095, code)
    p.mesh.userData.idx = i
    group.add(p.mesh)
    parts.push(p.mesh)
    return p
  })
  const scr = k.screen(0.7, 0.085, 0, 0.165, 700)
  group.add(scr.mesh)
  let round = 0, step = 0, bad = 0, won = false, was = ''
  let seq = shuffle([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]).slice(0, 3)
  const resetRound = () => {
    step = 0
    seq = shuffle([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]).slice(0, 3)
    for (const p of keys) p.rest()
  }
  return rig(k, group, parts, (dt, inp) => {
    bad = Math.max(0, bad - dt)
    if (inp.pressed && inp.part?.userData.idx !== undefined && !won) {
      const idx = inp.part.userData.idx as number
      if (idx === seq[step]) {
        keys[idx].glow(0x3dff9a, 0.7)
        step++
        c.sound('click')
        if (step >= seq.length) {
          round++
          c.sound('ratchet')
          if (round >= 2) (won = true), setTimeout(done, 400)
          else resetRound()
        }
      } else {
        bad = 0.45
        c.sound('buzz')
      }
    }
    const key = `${round}|${step}|${bad > 0}|${won}`
    if (key === was) return
    was = key
    scr.draw((g, w, h) => {
      g.fillStyle = bad > 0 ? '#3a0610' : k.pal.bg
      g.fillRect(0, 0, w, h)
      if (won) return write(g, 'BREACH COMPLETE', w / 2, h / 2, h * 0.48, k.pal.ok)
      const seqStr = seq.map((idx, i) => (i < step ? `[${cells[idx]}]` : cells[idx])).join('  →  ')
      write(g, `${round + 1}/2 · ${seqStr}`, w / 2, h / 2, h * 0.44, bad > 0 ? k.pal.bad : k.pal.ink, { max: w * 0.92 })
    })
  }, () => '[Click] the matching hex nodes in order')
}

// ---- Drill: pulse the rotary drill without overheating to extract an ice core ----------------------------------------
const drill: Make = (c, done) => {
  const k = kit(c.map), group = panel(c, k), parts: THREE.Object3D[] = []
  const ice = k.mesh(new THREE.BoxGeometry(0.28, 0.16, 0.08), k.std(0x6ae0ff, { roughness: 0.2, metalness: 0.1 }), -0.14, -0.1, 0.03)
  const bit = new THREE.Group()
  bit.position.set(-0.14, 0.08, 0.05)
  const motor = k.mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.12, 12), k.std(0xff8a1e, { metalness: 0.4 }), 0, 0.06, 0)
  const auger = k.mesh(new THREE.ConeGeometry(0.035, 0.14, 8).rotateX(Math.PI), k.std(0x9aa4b4, { metalness: 0.7 }), 0, -0.06, 0)
  const hit = k.mesh(new THREE.PlaneGeometry(0.32, 0.36), k.flat(0, { transparent: true, opacity: 0, depthWrite: false }), 0, -0.02, 0.04)
  hit.userData.still = true
  bit.add(motor, auger, hit)
  group.add(ice, bit)
  parts.push(hit)
  const scr = k.screen(0.32, 0.36, 0.2, -0.01, 520)
  group.add(scr.mesh)
  let depth = 0, heat = 0, jam = 0, won = false, was = ''
  return rig(k, group, parts, (dt, inp) => {
    jam = Math.max(0, jam - dt)
    const drilling = inp.down && !!inp.part && !won && jam <= 0
    if (drilling) {
      bit.rotation.y += dt * 18
      depth = Math.min(1, depth + dt * 0.36)
      heat = Math.min(1, heat + dt * 0.42)
      if (heat >= 0.92) {
        jam = 0.7
        heat = 0.55
        depth = Math.max(0, depth - 0.08)
        c.sound('buzz')
      }
      if (depth >= 1 && !won) (won = true), c.sound('ratchet'), setTimeout(done, 400)
    } else {
      heat = Math.max(0, heat - dt * 0.55)
    }
    bit.position.y = 0.08 - depth * 0.09
    const key = `${Math.round(depth * 50)}|${Math.round(heat * 40)}|${jam > 0}|${won}`
    if (key === was) return
    was = key
    scr.draw((g, w, h) => {
      g.fillStyle = jam > 0 ? '#3a0610' : k.pal.bg
      g.fillRect(0, 0, w, h)
      const by = h * 0.18, bh = h * 0.68, bw = w * 0.2
      g.fillStyle = '#ffffff18'
      g.fillRect(w * 0.24, by, bw, bh)
      g.fillStyle = k.pal.ok
      g.fillRect(w * 0.24, by + bh * (1 - depth), bw, bh * depth)
      g.fillStyle = '#ffffff18'
      g.fillRect(w * 0.58, by, bw, bh)
      g.fillStyle = '#ff335540'
      g.fillRect(w * 0.58, by, bw, bh * 0.12)
      g.fillStyle = heat > 0.75 ? k.pal.bad : k.pal.warn
      g.fillRect(w * 0.58, by + bh * (1 - heat), bw, bh * heat)
      write(g, won ? 'CORE EXTRACTED' : jam > 0 ? 'OVERHEATED!' : 'DEPTH     HEAT', w / 2, h * 0.09, h * 0.075, won ? k.pal.ok : jam > 0 ? k.pal.bad : k.pal.ink)
    })
  }, () => 'Hold [Click] on the drill to bore; release before HEAT hits red')
}

export const RIGS: Record<Minigame, Make> = { wires, swipe, hold, simon, switches, glyphs, order, aim, scrub, valve, sample, key, readout, keypad, riddle, chisel, tune, stoke, pump, fuel, sluice, breach, drill }
