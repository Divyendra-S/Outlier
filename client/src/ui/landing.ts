import type { GameMap, MapId } from '../../../shared/maps'
import { COLORS, DISGUISE_MS, GUARD_MS, HACK_MS, JESTER_FROM, TRAIL_MS } from '../../../shared/types'
import { setStageColor, setStageRole, type RoleKey } from './landing3d'
import { pokeSticker, STICKERS } from './stickers'

interface LandingConfig {
  ids: MapId[]
  maps: Record<MapId, GameMap>
  locale: Record<MapId, string>
  art: Record<MapId, string>
  story: Record<string, string>
  onPreview: (id: MapId) => void
}

const SHORT_BLURB: Record<MapId, string> = {
  town: 'Green valley village. Arrive by hot-air balloon, guard the sluice gates.',
  jungle: 'Misty crash site. Repair the downed chopper and boost the radio tower.',
  moon: 'Lunar south pole. Suit up outside airlocks and dodge solar flares.',
  cyberpunk: 'Acid-rain megablocks. Ride the glass spire lift over neon traffic.',
  desert: 'Nile expedition camp. Cross the dunes into the tomb tunnels under Giza.',
}

interface RoleEntry {
  id: RoleKey
  name: string
  side: 'crew' | 'saboteur' | 'solo'
  sideLabel: string
  colorIdx: number
  keys: string[]
  hook: string
  facts: [string, string][]
}

const ROLES: RoleEntry[] = [
  {
    id: 'crew',
    name: 'Crewmate',
    side: 'crew',
    sideLabel: 'Crew',
    colorIdx: 6, // cyan
    keys: ['E', 'R'],
    hook: 'Finish 3D tasks, pair up on duo rigs, and catch contradictions at the vote.',
    facts: [
      ['Win by', 'Tasks or ejections'],
      ['Tools', 'Cams & duo pager'],
    ],
  },
  {
    id: 'saboteur',
    name: 'Saboteur',
    side: 'saboteur',
    sideLabel: 'Killer',
    colorIdx: 0, // red
    keys: ['Q', 'V', 'F'],
    hook: `Drop lights, slip through vents, and mirror another look for ${DISGUISE_MS / 1000} s.`,
    facts: [
      ['Disguise', `${DISGUISE_MS / 1000} s swap`],
      ['Crises', 'Meltdown, flare, flood'],
    ],
  },
  {
    id: 'sheriff',
    name: 'Sheriff',
    side: 'crew',
    sideLabel: 'Crew',
    colorIdx: 3, // gold
    keys: ['Q'],
    hook: 'One live shot per round. Drop a killer, or fall on a wrong guess.',
    facts: [
      ['Ammo', '1 live shot'],
      ['Misfire', 'Both fall'],
    ],
  },
  {
    id: 'medic',
    name: 'Medic',
    side: 'crew',
    sideLabel: 'Crew',
    colorIdx: 2, // green
    keys: ['Q', 'F'],
    hook: `Shield one ally from an ambush, or raise Guard for ${GUARD_MS / 1000} s to catch an attacker.`,
    facts: [
      ['Shield', 'Blocks 1 kill'],
      ['Guard', `${GUARD_MS / 1000} s counter reveal`],
    ],
  },
  {
    id: 'detective',
    name: 'Detective',
    side: 'crew',
    sideLabel: 'Crew',
    colorIdx: 1, // blue
    keys: ['Q'],
    hook: `Inspect a fresh body within ${TRAIL_MS / 1000} s to pull a suspect shortlist.`,
    facts: [
      ['Window', `${TRAIL_MS / 1000} s trail`],
      ['Clue', '2–3 suspects'],
    ],
  },
  {
    id: 'hacker',
    name: 'Hacker',
    side: 'crew',
    sideLabel: 'Crew',
    colorIdx: 4, // purple
    keys: ['Q'],
    hook: `Every completed task banks ${HACK_MS / 1000} s of portable security camera feed.`,
    facts: [
      ['Feed', `${HACK_MS / 1000} s per task`],
      ['Access', 'Live cams anywhere'],
    ],
  },
  {
    id: 'jester',
    name: 'Jester',
    side: 'solo',
    sideLabel: `Solo, ${JESTER_FROM}+`,
    colorIdx: 5, // orange
    keys: ['Vote'],
    hook: 'Neither crew nor killer. Draw enough heat and win alone if the room ejects you.',
    facts: [
      ['Goal', 'Get voted out'],
      ['Unlocks', `${JESTER_FROM}+ players`],
    ],
  },
]

const COLOR_LABELS = ['Red', 'Blue', 'Green', 'Yellow', 'Purple', 'Orange', 'Cyan', 'Pink', 'White', 'Brown']
const QUIPS = ['Not me!', 'Check cams.', 'Who vented?', 'Scan me!', 'I was on tasks.']

const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const hexCss = (c: number) => '#' + c.toString(16).padStart(6, '0')

function softSwap(el: HTMLElement, dx = 0) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  for (const a of el.getAnimations()) a.cancel()
  el.animate(
    [{ opacity: 0.35, transform: dx ? `translateX(${dx}px)` : 'none' }, { opacity: 1, transform: 'none' }],
    { duration: 220, easing: 'cubic-bezier(0.23, 1, 0.32, 1)', fill: 'backwards' },
  )
}

/** Initialize the hero world strip, interactive 3D role diorama, Trazo stickers, and smooth navigation. */
export function initLanding({ ids, maps, locale, art, story, onPreview }: LandingConfig) {
  const overlayEl = byId('overlay')
  const worldSwitch = byId('world-switch')
  const worldList = byId('dossier-world-list')
  const worldArt = byId<HTMLImageElement>('dossier-map-art')
  const worldTitle = byId('dossier-map-title')
  const worldLocale = byId('dossier-map-locale')
  const worldBlurb = byId('dossier-map-blurb')
  const worldStats = byId('dossier-map-stats')
  const worldFlyBtn = byId<HTMLButtonElement>('dossier-map-fly')

  let activeWorld: MapId = ids[0]

  const heroBtns = ids.map((id, k) => {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'world-pick'
    btn.ariaPressed = String(k === 0)
    const img = Object.assign(document.createElement('img'), { src: art[id], alt: '', decoding: 'async', draggable: false })
    const name = Object.assign(document.createElement('span'), { textContent: maps[id].title })
    btn.append(img, name)
    btn.onclick = () => selectWorld(id, true)
    return btn
  })
  worldSwitch.append(...heroBtns)

  const dossierRows = ids.map((id, k) => {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'dossier-world-row'
    btn.ariaPressed = String(k === 0)
    const thumb = Object.assign(document.createElement('img'), { src: art[id], alt: '', loading: 'lazy', decoding: 'async', draggable: false })
    const text = document.createElement('div')
    text.append(
      Object.assign(document.createElement('b'), { textContent: maps[id].title }),
      Object.assign(document.createElement('span'), { textContent: locale[id] }),
    )
    btn.append(thumb, text)
    btn.onclick = () => selectWorld(id, false)
    return btn
  })
  worldList.append(...dossierRows)

  const renderWorld = (id: MapId, animate: boolean) => {
    const m = maps[id]
    byId('world-now-name').textContent = m.title
    byId('world-now-locale').textContent = locale[id]
    byId('world-now-specs').textContent = `${m.stations.length} tasks, ${m.vents.length} vents`

    worldArt.src = art[id]
    worldArt.alt = `${m.title}: ${locale[id]}`
    worldLocale.textContent = locale[id]
    worldTitle.textContent = m.title
    worldBlurb.textContent = SHORT_BLURB[id]

    const facts: [string, string | number][] = [
      ['Tasks', m.stations.length],
      ['Vents', m.vents.length],
      ['Cams', m.cams.length],
      ['Sabotages', m.sabotages.length],
    ]
    if (m.story && story[m.story]) facts.push(['Intro', story[m.story]])
    worldStats.replaceChildren(
      ...facts.map(([k, v]) => {
        const d = document.createElement('div')
        d.append(
          Object.assign(document.createElement('dt'), { textContent: k }),
          Object.assign(document.createElement('dd'), { textContent: String(v) }),
        )
        return d
      }),
    )

    if (animate) {
      softSwap(worldArt)
      softSwap(byId('dossier-map-copy'), -8)
    }
  }

  function selectWorld(id: MapId, live3d: boolean) {
    activeWorld = id
    ids.forEach((entryId, idx) => {
      const active = entryId === id
      heroBtns[idx].ariaPressed = String(active)
      dossierRows[idx].ariaPressed = String(active)
    })
    renderWorld(id, true)
    if (live3d) onPreview(id)
  }

  worldFlyBtn.onclick = () => {
    selectWorld(activeWorld, true)
    jumpTo('hero')
  }

  renderWorld(activeWorld, false)

  // Fallback ninja image if WebGL stage is unavailable
  const fallback = byId<HTMLImageElement>('role-fallback')
  fallback.src = new URL('../people/ninja.webp', import.meta.url).href

  const roleTabs = byId('role-tabs')
  const roleDetail = byId('role-detail')
  const roleSide = byId('role-side')
  const roleTitle = byId('role-title')
  const roleHook = byId('role-hook')
  const roleKeys = byId('role-keys')
  const roleFacts = byId('role-facts')
  const swatchesEl = byId('role-swatches')

  let colorPickedManually = false
  let activeColor = ROLES[0].colorIdx

  const swatchBtns = COLORS.map((c, idx) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'role-swatch'
    b.style.background = hexCss(c)
    b.title = COLOR_LABELS[idx] ?? `Color ${idx + 1}`
    b.ariaLabel = `Dye ninja ${b.title}`
    b.ariaPressed = String(idx === activeColor)
    b.onclick = () => {
      colorPickedManually = true
      pickColor(idx)
    }
    return b
  })
  swatchesEl.append(...swatchBtns)

  function pickColor(idx: number) {
    activeColor = idx
    swatchBtns.forEach((b, k) => (b.ariaPressed = String(k === idx)))
    setStageColor(idx)
  }

  const roleBtns = ROLES.map((role, k) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'role-tab'
    b.setAttribute('role', 'tab')
    b.ariaSelected = String(k === 0)
    b.dataset.side = role.side
    b.textContent = role.name
    b.onclick = () => selectRole(k, true)
    return b
  })
  roleTabs.append(...roleBtns)

  function selectRole(index: number, animate: boolean) {
    const r = ROLES[index]
    roleBtns.forEach((b, k) => (b.ariaSelected = String(k === index)))
    roleDetail.dataset.side = r.side
    roleSide.textContent = r.sideLabel
    roleTitle.textContent = r.name
    roleHook.textContent = r.hook
    roleKeys.replaceChildren(...r.keys.map(k => Object.assign(document.createElement('kbd'), { textContent: k })))
    roleFacts.replaceChildren(
      ...r.facts.map(([k, v]) => {
        const div = document.createElement('div')
        div.append(
          Object.assign(document.createElement('dt'), { textContent: k }),
          Object.assign(document.createElement('dd'), { textContent: v }),
        )
        return div
      }),
    )
    setStageRole(r.id)
    if (!colorPickedManually) pickColor(r.colorIdx)
    if (animate) softSwap(roleDetail, -8)
  }
  selectRole(0, false)
  setStageColor(activeColor)

  // Mount Trazo-style die-cut stickers on menu corner & how-to-play cards
  const menuSticker = document.getElementById('menu-sticker') as HTMLButtonElement | null
  const quipEl = document.getElementById('menu-quip')
  if (menuSticker) {
    menuSticker.innerHTML = STICKERS.menuNinja
    let quipIdx = 0
    menuSticker.onclick = () => {
      pokeSticker(menuSticker, 14)
      if (!quipEl) return
      quipEl.textContent = QUIPS[quipIdx % QUIPS.length]
      quipIdx++
      quipEl.hidden = false
      softSwap(quipEl, 6)
    }
  }

  for (const el of document.querySelectorAll<HTMLElement>('[data-sticker]')) {
    const kind = el.dataset.sticker as keyof typeof STICKERS | undefined
    if (!kind || !(kind in STICKERS)) continue
    el.innerHTML = STICKERS[kind]
    const card = el.closest<HTMLElement>('.play-step') ?? el
    card.addEventListener('click', () => pokeSticker(el, kind === 'bluff' ? -12 : 11))
  }

  // Smooth jump navigation inside #overlay without mutating location.hash
  const revealAllBefore = (target: HTMLElement) => {
    target.classList.add('is-in')
    target.querySelectorAll<HTMLElement>('[data-reveal]').forEach(el => el.classList.add('is-in'))
  }

  function jumpTo(id: string) {
    const target = document.getElementById(id)
    if (!target) return
    revealAllBefore(target)
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' })
    if (id === 'hero') {
      const nameInput = document.getElementById('name') as HTMLInputElement | null
      setTimeout(() => nameInput?.focus(), reduced ? 0 : 280)
    }
  }

  for (const el of document.querySelectorAll<HTMLElement>('[data-jump]')) {
    el.addEventListener('click', e => {
      e.preventDefault()
      if (el.dataset.jump) jumpTo(el.dataset.jump)
    })
  }

  // One-shot intersection reveals inside the fixed #overlay scroll container
  const reveals = [...document.querySelectorAll<HTMLElement>('[data-reveal]')]
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    for (const el of reveals) el.classList.add('is-in')
  } else {
    const io = new IntersectionObserver(
      entries => {
        for (const e of entries) {
          if (!e.isIntersecting) continue
          e.target.classList.add('is-in')
          io.unobserve(e.target)
        }
      },
      { root: overlayEl, rootMargin: '80px 0px -4% 0px', threshold: 0.01 },
    )
    for (const el of reveals) io.observe(el)
  }
}
