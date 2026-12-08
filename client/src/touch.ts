import type { Dock } from './dock'
import type { Spot } from './layout'
import type { Player } from './player'

// Playing by touch: a phone or a tablet, which has no mouse to capture and no keys. A thumb down on the stick's side of
// the screen is a stick, wherever it lands (the ring jumps there): push to walk, the further the faster, and all the way
// to the rim to run. A finger anywhere else turns the view as you drag. The buttons (the action bar, main.ts) are pressed by hand.
// Each finger keeps its job till it lifts, so one walks while another looks. At a console's panel the whole screen is
// the panel: the first finger down works it, where it is (dock.ts).
// Touch mode comes on with the first touch (or at once on a phone) and goes off as soon as a real mouse moves: an iPad
// with a trackpad plays the laptop way.
const R = 56 // px: how far the stick's knob goes from where the thumb came down (at the size the layout gives it); past
// it, the ring follows the thumb
const DEAD = 0.18 // of R: a thumb resting on the stick doesn't creep
const RUN = 0.95 // of R: run
const TURN = 3.5 // rad turned by a drag the width of the screen
const SIDE = 0.4 // of the screen's width, from the edge the stick rests by: where a thumb comes down on the stick
const HOME = 28 // px in from the corner the stick rests in

// A phone or a tablet: its main pointer is a finger. It starts in touch mode, and at 30 frames a second and the least
// detail (main.ts): it's weaker than a laptop, and slows down once it's hot.
export const handheld = matchMedia('(pointer: coarse)').matches

export class Touch {
  on = false
  private id = -1 // the stick's finger
  private ox = 0 // where it came down (or where the ring's been dragged to)
  private oy = 0
  private r = R // the ring's radius, at its size
  spot?: Spot // where the player put the stick (layout.ts); else low on the left
  private looks = new Map<number, { x: number; y: number }>() // the fingers turning the view, where each was last
  private hand = -1 // the finger working a panel
  private ring = document.getElementById('stick')!
  private knob = this.ring.firstElementChild as HTMLElement

  constructor(
    private player: Player,
    surface: HTMLElement,
    dock: Dock,
  ) {
    this.set(handheld)
    addEventListener('pointerdown', e => e.pointerType === 'touch' && !document.pointerLockElement && this.set(true), true)
    addEventListener('pointermove', e => e.pointerType === 'mouse' && (e.movementX || e.movementY) && this.set(false), true)
    addEventListener('resize', () => this.place())
    surface.addEventListener('pointerdown', e => {
      if (e.pointerType !== 'touch') return
      e.preventDefault() // no mouse events after it (a click would ask for the mouse, or press at a console), no zoom
      if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur() // ...nor a click's letting go of a text box
      surface.setPointerCapture(e.pointerId)
      if (dock.touching) {
        if (this.hand < 0) (this.hand = e.pointerId), dock.point(e.clientX, e.clientY, true)
      } else if (this.id < 0 && this.side(e.clientX)) {
        this.id = e.pointerId
        this.ox = e.clientX
        this.oy = e.clientY
        this.ring.classList.add('held')
        this.show(0, 0)
      } else this.looks.set(e.pointerId, { x: e.clientX, y: e.clientY })
    })
    surface.addEventListener('pointermove', e => {
      const l = this.looks.get(e.pointerId)
      if (e.pointerId === this.hand) dock.point(e.clientX, e.clientY, true)
      else if (l) {
        const k = TURN / innerWidth
        player.controls.turn((e.clientX - l.x) * k, (e.clientY - l.y) * k)
        l.x = e.clientX
        l.y = e.clientY
      } else if (e.pointerId === this.id) this.push(e.clientX, e.clientY)
    })
    const up = (e: PointerEvent) => {
      if (e.pointerId === this.hand) (this.hand = -1), dock.point(e.clientX, e.clientY, false)
      else if (e.pointerId === this.id) this.release()
      else this.looks.delete(e.pointerId)
    }
    surface.addEventListener('pointerup', up)
    surface.addEventListener('pointercancel', up)
    surface.addEventListener('contextmenu', e => this.on && e.preventDefault()) // a long press
    addEventListener('blur', () => this.drop())
    this.place()
  }

  // A thumb down here takes the stick: the stick's side of the screen, and wherever it rests
  private side(x: number) {
    const at = (this.spot?.x ?? 0) * innerWidth
    return at < innerWidth / 2 ? x < Math.max(innerWidth * SIDE, at + 2 * this.r) : x > Math.min(innerWidth * (1 - SIDE), at - 2 * this.r)
  }

  private set(on: boolean) {
    if (on === this.on) return
    this.on = on
    this.player.controls.touch = on
    document.body.classList.toggle('touch', on)
    if (!on) this.drop()
  }
  // Every finger's job, gone (the dock lets go of its own on a blur)
  private drop() {
    this.release()
    this.looks.clear()
    this.hand = -1
  }

  private push(x: number, y: number) {
    const r = this.r
    let dx = x - this.ox, dy = y - this.oy
    const d = Math.hypot(dx, dy)
    if (d > r) (dx *= r / d), (dy *= r / d), (this.ox = x - dx), (this.oy = y - dy) // the ring follows: pull back a little and you walk again
    const m = Math.min(d, r) / r
    const k = m < DEAD ? 0 : (m - DEAD) / (1 - DEAD) / (m * r) // which way, times how fast
    this.player.stick.set(dx * k, -dy * k)
    this.player.sprint = m >= RUN
    this.ring.classList.toggle('run', this.player.sprint)
    this.show(dx, dy)
  }

  // Let go of the stick. Also when you step up to a console: the thumb still on it doesn't walk you off again till it
  // lifts and comes down afresh.
  release() {
    this.id = -1
    this.player.stick.set(0, 0)
    this.player.sprint = false
    this.ring.classList.remove('held', 'run')
    this.place()
  }

  // The ring where the thumb came down, the knob pushed (dx, dy) from it
  private show(dx: number, dy: number) {
    this.ring.style.transform = `translate(${Math.round(this.ox - this.r)}px, ${Math.round(this.oy - this.r)}px)`
    this.knob.style.transform = `translate(${Math.round(dx)}px, ${Math.round(dy)}px)`
  }
  // Waiting where the player put it, or low on the left, where a thumb would come down
  place() {
    if (this.id >= 0) return // held: once it's let go
    const at = this.spot
    this.r = R * (at?.s ?? 1)
    this.ox = at ? at.x * innerWidth : HOME + R
    this.oy = at ? at.y * innerHeight : innerHeight - HOME - R
    this.show(0, 0)
  }
  // Where it rests with nothing put anywhere: its centre, clear of the notch and the home bar (index.html)
  home() {
    const s = getComputedStyle(this.ring)
    return { x: HOME + R + parseFloat(s.marginLeft), y: innerHeight - HOME - R + parseFloat(s.marginTop) }
  }
}

// A button pressed by hand: `down` as the finger lands, `up` when it lifts (or the press is lost).
export function tap(el: HTMLElement, down: () => void, up?: () => void) {
  let held = false
  el.addEventListener('pointerdown', e => {
    e.preventDefault() // no mouse events after it, no zoom, no text selection
    el.setPointerCapture(e.pointerId)
    held = true
    el.classList.add('down')
    down()
  })
  const end = () => held && ((held = false), el.classList.remove('down'), up?.())
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(t, end)
}
