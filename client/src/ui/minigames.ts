import { shuffle, type Minigame } from '../../../shared/types'

// Task minigames (and the other small panels: sabotage menu, reactor panel): plain DOM over the game.
// The mouse is released while one is open, so you stand still (and exposed) until it's done.
const box = document.getElementById('task')!
const root = document.getElementById('game')!
let current = 0 // bumps on open/close, so a late `done` from a closed game is ignored

export const taskOpen = () => !box.hidden

// A minigame (done fires when it's won), or just some nodes.
export function openTask(title: string, game: Minigame | Node[], done = () => {}) {
  const id = ++current
  box.querySelector('h2')!.textContent = title
  root.replaceChildren()
  if (Array.isArray(game)) root.append(...game)
  else GAMES[game](() => id === current && done())
  box.hidden = false
}

export function closeTask() {
  current++
  box.hidden = true
  root.replaceChildren() // detached nodes also stop the hold game's timer
}

export const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: object = {}): HTMLElementTagNameMap[K] =>
  Object.assign(document.createElement(tag), props)

const GAMES: Record<Minigame, (done: () => void) => void> = {
  // Click a wire on the left, then the same color on the right.
  wires(done) {
    const colors = ['#ff3355', '#2b6cff', '#ffd400', '#ff2bd6']
    const names = ['red', 'blue', 'yellow', 'pink']
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    const y = (row: number) => 20 + row * 60
    let picked: number | undefined
    let left = colors.length
    const wire = (side: 'l' | 'r', c: number, row: number, onclick: () => void) => {
      const b = el('button', { className: 'wire ' + side, ariaLabel: `${names[c]} wire`, onclick })
      b.style.cssText = `background:${colors[c]};top:${y(row)}px`
      root.append(b)
      return b
    }
    const lefts = colors.map((_, c) =>
      wire('l', c, c, () => {
        lefts.forEach(b => b.classList.remove('on'))
        lefts[c].classList.add('on')
        picked = c
      }),
    )
    shuffle([0, 1, 2, 3]).forEach((c, row) => {
      const b = wire('r', c, row, () => {
        if (picked !== c) return
        const line = document.createElementNS(svg.namespaceURI, 'line')
        const attrs = { x1: 40, y1: y(c) + 15, x2: 340, y2: y(row) + 15, stroke: colors[c], 'stroke-width': 8 }
        for (const [k, v] of Object.entries(attrs)) line.setAttribute(k, String(v))
        svg.append(line)
        lefts[c].disabled = b.disabled = true
        lefts[c].classList.remove('on')
        picked = undefined
        if (!--left) setTimeout(done, 300)
      })
    })
    root.append(svg)
  },

  // Drag the card through the reader in 0.3–1.5 s.
  swipe(done) {
    const card = el('input', { type: 'range', className: 'card', value: '0', ariaLabel: 'Swipe card' })
    const msg = el('p', { textContent: 'Drag the card across at a steady pace' })
    let t0 = 0
    card.oninput = () => (t0 ||= performance.now())
    card.onchange = () => {
      const ms = performance.now() - t0
      if (card.value === '100' && ms >= 300 && ms <= 1500) return (msg.textContent = 'Accepted'), setTimeout(done, 300)
      msg.textContent = card.value !== '100' ? 'Swipe all the way. Try again' : ms < 300 ? 'Too fast. Try again' : 'Too slow. Try again'
      card.value = '0'
      t0 = 0
    }
    root.append(card, msg)
  },

  // Hold the button until the bar fills (3 s). Letting go pauses it.
  hold(done) {
    const bar = el('progress', { max: 1, value: 0 })
    const btn = el('button', { textContent: 'Hold' })
    let held = false
    btn.onpointerdown = () => (held = true)
    btn.onpointerup = btn.onpointerleave = () => (held = false)
    const tick = setInterval(() => {
      if (!bar.isConnected) return clearInterval(tick)
      if (held && (bar.value += 0.05 / 3) >= 1) clearInterval(tick), done()
    }, 50)
    root.append(bar, btn)
  },

  // Flip every breaker back on.
  switches(done) {
    const flips = Array.from({ length: 5 }, (_, i) => el('input', { type: 'checkbox', checked: Math.random() < 0.5, ariaLabel: `Breaker ${i + 1}` }))
    flips[(Math.random() * 5) | 0].checked = false // at least one is off
    for (const f of flips) f.onchange = () => flips.every(f => f.checked) && setTimeout(done, 300)
    const row = el('div', { className: 'switches' })
    row.append(...flips)
    root.append(row, el('p', { textContent: 'Flip every breaker on' }))
  },

  // Watch the pads flash, then repeat. Two rounds: 3, then 4 flashes. A mistake replays the round.
  simon(done) {
    const seq = Array.from({ length: 4 }, () => (Math.random() * 9) | 0)
    const grid = el('div', { className: 'grid' })
    const msg = el('p')
    const pads = Array.from({ length: 9 }, (_, i) => grid.appendChild(el('button', { ariaLabel: `pad ${i + 1}` })))
    let round = 3
    let pos = 0
    let busy = true
    const flash = (i: number, cls = 'on') => {
      pads[i].classList.add(cls)
      setTimeout(() => pads[i].classList.remove(cls), 300)
    }
    const play = () => {
      busy = true
      pos = 0
      msg.textContent = 'Watch…'
      seq.slice(0, round).forEach((p, k) => setTimeout(() => flash(p), 700 + k * 650))
      setTimeout(() => ((busy = false), (msg.textContent = `Repeat the pattern (${round - 2}/2)`)), 700 + round * 650)
    }
    pads.forEach((b, i) => {
      b.onclick = () => {
        if (busy) return
        if (i !== seq[pos]) return flash(i, 'bad'), play()
        flash(i)
        if (++pos < round) return
        if (++round > seq.length) return void setTimeout(done, 300)
        play()
      }
    })
    root.append(grid, msg)
    play()
  },

  // Find the carved glyph among six. Three in a row; a wrong pick just flashes.
  glyphs(done) {
    const target = el('div', { className: 'carving' })
    const grid = el('div', { className: 'grid glyphs' })
    const msg = el('p')
    let round = 0
    const next = () => {
      if (++round > 3) return void setTimeout(done, 300)
      const set = new Map<string, string>()
      while (set.size < 6) {
        const d = glyph()
        set.set(d, d)
      }
      const options = [...set.keys()]
      const answer = options[(Math.random() * 6) | 0]
      target.replaceChildren(drawGlyph(answer))
      msg.textContent = `Find this glyph (${round}/3)`
      grid.replaceChildren(
        ...options.map(d => {
          const b = el('button', { ariaLabel: d === answer ? 'matching glyph' : 'glyph' })
          b.append(drawGlyph(d))
          b.onclick = () => (d === answer ? next() : (b.classList.add('bad'), setTimeout(() => b.classList.remove('bad'), 300)))
          return b
        }),
      )
    }
    root.append(target, grid, msg)
    next()
  },

  // Drag the crosshair onto the drifting target (a star, a satellite, Earth) and keep it there for 2 s. Off it, the
  // lock drains away again, a little slower than it built.
  aim(done) {
    const [c, g] = canvas(340, 220)
    const bar = el('progress', { max: 1, value: 0 })
    const msg = el('p', { textContent: 'Keep the crosshair on the target' })
    const stars = Array.from({ length: 70 }, () => [Math.random() * 340, Math.random() * 220, Math.random()])
    let mx = 170, my = 110, held = 0, last = performance.now(), won = false
    const t0 = Math.random() * 100
    c.onpointermove = e => {
      const r = c.getBoundingClientRect()
      ;[mx, my] = [((e.clientX - r.left) * 340) / r.width, ((e.clientY - r.top) * 220) / r.height]
    }
    const frame = (now: number) => {
      if (!c.isConnected || won) return
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const t = t0 + now / 1000
      const tx = 170 + Math.sin(t * 0.7) * 105 + Math.sin(t * 1.9) * 18, ty = 110 + Math.sin(t * 0.9 + 1) * 62 + Math.cos(t * 2.3) * 12
      const on = Math.hypot(mx - tx, my - ty) < 20
      held = on ? held + dt : Math.max(0, held - dt * 0.8)
      bar.value = held / 2
      g.fillStyle = '#05070c'
      g.fillRect(0, 0, 340, 220)
      for (const [x, y, b] of stars) (g.fillStyle = `rgba(220,230,255,${0.25 + b * 0.6})`), g.fillRect(x, y, 1.2, 1.2)
      const accent = getComputedStyle(document.body).getPropertyValue('--accent').trim() || '#00e5ff'
      g.strokeStyle = accent
      g.fillStyle = accent
      g.lineWidth = 2
      g.beginPath()
      g.arc(tx, ty, 20, 0, Math.PI * 2)
      g.stroke()
      g.beginPath()
      g.arc(tx, ty, 4, 0, Math.PI * 2)
      g.fill()
      g.strokeStyle = on ? '#3ddc84' : '#ffffffcc'
      g.beginPath()
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) g.moveTo(mx + dx * 6, my + dy * 6), g.lineTo(mx + dx * 16, my + dy * 16)
      g.stroke()
      g.beginPath()
      g.arc(mx, my, 24, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * held) / 2)
      g.stroke()
      if (held >= 2) return void ((won = true), (msg.textContent = 'Locked on'), setTimeout(done, 300))
      requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
    root.append(c, bar, msg)
  },

  // Wipe the dust off the panel: hold the mouse button down and scrub till it's clean.
  scrub(done) {
    const box = el('div', { className: 'scrub' })
    const [under, u] = canvas(320, 190)
    const [dust, d] = canvas(320, 190)
    // the panel: a grid of dark blue cells with silver lines, catching the light at one corner
    const sheen = u.createLinearGradient(0, 0, 320, 190)
    sheen.addColorStop(0, '#2a4a8a')
    sheen.addColorStop(0.5, '#0e1f44')
    sheen.addColorStop(1, '#16306a')
    u.fillStyle = sheen
    u.fillRect(0, 0, 320, 190)
    u.strokeStyle = '#b8c4d8'
    u.lineWidth = 1.5
    for (let x = 0; x <= 320; x += 40) u.strokeRect(x, 0, 0.5, 190)
    for (let y = 0; y <= 190; y += 38) u.strokeRect(0, y, 320, 0.5)
    // the dust: grey, grainy, thicker in places
    d.fillStyle = '#8a8478'
    d.fillRect(0, 0, 320, 190)
    for (let i = 0; i < 2500; i++) (d.fillStyle = `rgba(${Math.random() < 0.5 ? '60,56,50' : '170,164,150'},0.5)`), d.fillRect(Math.random() * 320, Math.random() * 190, 2, 2)
    d.globalCompositeOperation = 'destination-out'
    const msg = el('p', { textContent: 'Drag to scrub off the dust' })
    let down = false, px = 0, py = 0, won = false
    const at = (e: PointerEvent) => {
      const r = dust.getBoundingClientRect()
      return [((e.clientX - r.left) * 320) / r.width, ((e.clientY - r.top) * 190) / r.height]
    }
    dust.onpointerdown = e => ((down = true), ([px, py] = at(e)), dust.setPointerCapture(e.pointerId))
    dust.onpointerup = dust.onpointercancel = () => (down = false)
    dust.onpointermove = e => {
      if (!down || won) return
      const [x, y] = at(e)
      d.lineWidth = 34
      d.lineCap = 'round'
      d.beginPath()
      d.moveTo(px, py)
      d.lineTo(x, y)
      d.stroke()
      ;[px, py] = [x, y]
    }
    const check = setInterval(() => {
      if (!dust.isConnected) return clearInterval(check)
      const a = d.getImageData(0, 0, 640, 380).data
      let left = 0, n = 0
      for (let i = 3; i < a.length; i += 4 * 37) (n += 1), (left += a[i] > 60 ? 1 : 0)
      msg.textContent = `Drag to scrub off the dust (${Math.round(100 - (100 * left) / n)}% clean)`
      if (left / n < 0.05) clearInterval(check), (won = true), (msg.textContent = 'Clean'), setTimeout(done, 300)
    }, 200)
    box.append(under, dust)
    root.append(box, msg)
  },

  // Turn the valve to keep the needle in the green band, which wanders. 3 s in the band fills it; out of it, it drains.
  valve(done) {
    const [c, g] = canvas(320, 170)
    const knob = el('input', { type: 'range', className: 'dial', min: '-1', max: '1', step: '0.01', value: '0', ariaLabel: 'Valve' })
    const bar = el('progress', { max: 1, value: 0 })
    const msg = el('p', { textContent: 'Turn the valve: keep the needle in the green' })
    let needle = 0, fill = 0, last = performance.now(), won = false
    const t0 = Math.random() * 100
    const A = 1.15 // the dial's sweep either side of straight up, radians
    const frame = (now: number) => {
      if (!c.isConnected || won) return
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const t = t0 + now / 1000
      const band = 0.55 * Math.sin(t * 0.45) + 0.22 * Math.sin(t * 1.3 + 1), half = 0.17
      needle += (+knob.value + 0.22 * Math.sin(t * 0.8 + 2) - needle) * Math.min(1, dt * 2.5) // pressure lags the valve, and surges
      needle = Math.max(-1, Math.min(1, needle))
      const ok = Math.abs(needle - band) < half
      fill = ok ? fill + dt / 3 : Math.max(0, fill - dt * 0.25)
      bar.value = fill
      g.clearRect(0, 0, 320, 170)
      const cx = 160, cy = 150, R = 120
      g.lineWidth = 18
      g.strokeStyle = '#ffffff14'
      g.beginPath()
      g.arc(cx, cy, R, -Math.PI / 2 - A, -Math.PI / 2 + A)
      g.stroke()
      g.strokeStyle = '#3ddc84'
      g.beginPath()
      g.arc(cx, cy, R, -Math.PI / 2 + (band - half) * A, -Math.PI / 2 + (band + half) * A)
      g.stroke()
      g.lineWidth = 3
      g.strokeStyle = ok ? '#3ddc84' : '#ff3355'
      g.beginPath()
      g.moveTo(cx, cy)
      g.lineTo(cx + Math.sin(needle * A) * (R + 12), cy - Math.cos(needle * A) * (R + 12))
      g.stroke()
      g.fillStyle = '#d8dce4'
      g.beginPath()
      g.arc(cx, cy, 7, 0, Math.PI * 2)
      g.fill()
      if (fill >= 1) return void ((won = true), (msg.textContent = 'Steady'), setTimeout(done, 300))
      requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
    root.append(c, knob, bar, msg)
  },

  // Pick the rock whose spectrum matches the target's. Two rounds; a wrong pick just flashes.
  sample(done) {
    const target = el('div', { className: 'spectrum target' })
    const rocks = el('div', { className: 'spectra' })
    const msg = el('p')
    let round = 0
    const next = () => {
      if (++round > 2) return void setTimeout(done, 300)
      const peaks = Array.from({ length: 3 }, () => [0.1 + Math.random() * 0.8, 0.5 + Math.random() * 0.5, 0.03 + Math.random() * 0.04])
      // the others: the same rock with one or two peaks moved well over
      const variants = Array.from({ length: 3 }, (_, k) =>
        peaks.map((p, i) => (i === k || (k === 2 && i === 0) ? [Math.min(0.92, Math.max(0.08, p[0] + (Math.random() < 0.5 ? -1 : 1) * (0.14 + Math.random() * 0.12))), p[1], p[2]] : p)),
      )
      const options = shuffle([peaks, ...variants])
      target.replaceChildren(spectrum(peaks, 300, 64))
      msg.textContent = `Find the rock that matches (${round}/2)`
      rocks.replaceChildren(
        ...options.map((o, i) => {
          const b = el('button', { ariaLabel: `Rock ${'ABCD'[i]}` })
          b.append(spectrum(o, 150, 44), `Rock ${'ABCD'[i]}`)
          b.onclick = () => (o === peaks ? next() : (b.classList.add('bad'), setTimeout(() => b.classList.remove('bad'), 300)))
          return b
        }),
      )
    }
    root.append(target, rocks, msg)
    next()
  },

  // Tap the numbers 1 to 9 in order. A wrong tap starts over.
  order(done) {
    const grid = el('div', { className: 'grid' })
    const msg = el('p', { textContent: 'Tap 1 to 9 in order' })
    let at = 1
    const pads = shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9]).map(n =>
      el('button', {
        textContent: String(n),
        onclick: () => {
          if (n !== at) return (at = 1), pads.forEach(p => p.classList.remove('on')), (msg.textContent = 'Wrong one. Start again from 1')
          pads.find(p => p.textContent === String(n))!.classList.add('on')
          if (++at > 9) setTimeout(done, 300)
        },
      }),
    )
    grid.append(...pads)
    root.append(grid, msg)
  },
}

// A canvas drawn at twice its size, for sharp lines on a high-DPI screen.
function canvas(w: number, h: number) {
  const c = el('canvas', { width: w * 2, height: h * 2 })
  c.style.cssText = `width:${w}px;height:${h}px;touch-action:none`
  const g = c.getContext('2d')!
  g.scale(2, 2)
  return [c, g] as const
}
// An absorption spectrum: a baseline with dips at the peaks ([where 0..1, depth, width]).
function spectrum(peaks: number[][], w: number, h: number) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  s.setAttribute('viewBox', `0 0 ${w} ${h}`)
  s.setAttribute('width', String(w))
  s.setAttribute('height', String(h))
  const pts = Array.from({ length: 61 }, (_, i) => {
    const x = i / 60
    const y = peaks.reduce((v, [at, depth, width]) => v - depth * Math.exp(-(((x - at) / width) ** 2)), 1)
    return `${(x * w).toFixed(1)},${(h * 0.12 + (1 - y) * h * 0.76).toFixed(1)}`
  })
  const p = document.createElementNS(s.namespaceURI, 'polyline')
  p.setAttribute('points', pts.join(' '))
  s.append(p)
  return s
}

// A glyph: four strokes between the points of a 3 x 3 grid, as an SVG path ("M x y L x y ...").
const POINTS = [0, 1, 2].flatMap(y => [0, 1, 2].map(x => [x, y]))
function glyph() {
  const strokes = new Set<string>()
  while (strokes.size < 4) {
    const [a, b] = shuffle([...POINTS]).slice(0, 2)
    if (Math.abs(a[0] - b[0]) > 1 || Math.abs(a[1] - b[1]) > 1) continue // neighbours only
    strokes.add([a, b].sort().map(p => p.join(' ')).join(' L '))
  }
  return [...strokes].sort().map(s => 'M ' + s).join(' ')
}
function drawGlyph(d: string) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  s.setAttribute('viewBox', '-0.5 -0.5 3 3')
  const p = document.createElementNS(s.namespaceURI, 'path')
  p.setAttribute('d', d)
  s.append(p)
  return s
}
