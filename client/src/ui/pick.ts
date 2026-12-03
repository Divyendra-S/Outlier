// A dropdown in the game's look over a native <select>, which stays hidden and keeps the truth: its options (refilled
// whenever devices change), its value and its change event all work as before. Arrows move through the list, Esc or a
// click elsewhere closes it.
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}) => Object.assign(document.createElement(tag), props)

export function dropdown(sel: HTMLSelectElement) {
  const text = el('span')
  const btn = el('button', { type: 'button', ariaHasPopup: 'listbox', ariaExpanded: 'false' })
  const list = el('span', { className: 'pick-list', role: 'listbox', hidden: true })
  const box = el('span', { className: 'pick' })
  btn.append(text)
  box.append(btn, list)
  sel.before(box) // first in its <label>, so the label names the button
  sel.hidden = true
  const show = () => (text.textContent = btn.title = sel.selectedOptions[0]?.textContent ?? '')
  new MutationObserver(show).observe(sel, { childList: true })
  show()

  const items = () => [...list.children] as HTMLButtonElement[]
  const close = (focus = false) => {
    if (list.hidden) return
    list.hidden = true
    btn.ariaExpanded = 'false'
    if (focus) btn.focus()
  }
  const open = () => {
    list.replaceChildren(
      ...[...sel.options].map(o => {
        const b = el('button', { type: 'button', role: 'option', textContent: o.textContent, title: o.textContent ?? '', ariaSelected: String(o.selected) })
        b.onclick = () => {
          if (sel.value !== o.value) (sel.value = o.value), sel.dispatchEvent(new Event('change')), show()
          close(true)
        }
        return b
      }),
    )
    list.hidden = false
    btn.ariaExpanded = 'true'
    ;(items().find(b => b.ariaSelected === 'true') ?? items()[0])?.focus()
  }
  btn.onclick = () => (list.hidden ? open() : close(true))
  btn.onkeydown = e => {
    if (e.code === 'ArrowDown' || e.code === 'ArrowUp') e.preventDefault(), open()
  }
  list.onkeydown = e => {
    const all = items(), i = all.indexOf(document.activeElement as HTMLButtonElement)
    if (e.code === 'ArrowDown' || e.code === 'ArrowUp') e.preventDefault(), all[(i + (e.code === 'ArrowDown' ? 1 : all.length - 1)) % all.length]?.focus()
    else if (e.code === 'Home' || e.code === 'End') e.preventDefault(), all[e.code === 'Home' ? 0 : all.length - 1]?.focus()
    else if (e.code === 'Escape') e.stopPropagation(), close(true)
  }
  box.addEventListener('focusout', e => e.relatedTarget && !box.contains(e.relatedTarget as Node) && close()) // tabbed away
  addEventListener('pointerdown', e => !box.contains(e.target as Node) && close())
}
