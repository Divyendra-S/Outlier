// The small panels over the game: the sabotage menu, the admin map, the reactor's hold. (Tasks are done in the world:
// rigs.ts.) The mouse is released while one is open, so you stand still (and exposed) until it's closed.
const box = document.getElementById('task')!
const root = document.getElementById('game')!

export const taskOpen = () => !box.hidden

export function openTask(title: string, nodes: Node[]) {
  box.querySelector('h2')!.textContent = title
  root.replaceChildren(...nodes)
  box.hidden = false
}

export function closeTask() {
  box.hidden = true
  root.replaceChildren()
}

export const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: object = {}): HTMLElementTagNameMap[K] =>
  Object.assign(document.createElement(tag), props)
