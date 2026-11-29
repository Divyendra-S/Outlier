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
