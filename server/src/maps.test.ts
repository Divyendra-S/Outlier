import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MAPS, STEP, breachRooms, chains, duos, grid, height, mainRects, roomsOf } from '../../shared/maps'

// Catches layout typos: a panel inside a wall, a room you can't walk to, a ledge in the only way there.
for (const [id, m] of Object.entries(MAPS))
  test(`map ${id}: everything is on reachable floor`, () => {
    const { W, at, h } = grid(m)
    // Flood fill from the table, crossing only edges you can walk up (no ledges): every room has to be reachable on foot.
    // An edge is a ledge if the two floors are more than STEP apart at either end of it (as world.ts builds them).
    const seen = new Set([(m.spawn.x | 0) + (m.spawn.z | 0) * W])
    const lift = (m.lift?.stops ?? []).map(([x, z]) => (x | 0) + (z | 0) * W) // the lift joins its stops
    for (const c of seen) {
      if (lift.includes(c)) for (const s of lift) seen.add(s)
      const x = c % W, z = (c / W) | 0
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const b = at(x + dx, z + dz)
        const ends = [-0.5, 0.5].map(s => [x + 0.5 + dx / 2 + dz * s, z + 0.5 + dz / 2 + dx * s]) // the shared edge's corners
        if (b && ends.every(([ex, ez]) => Math.abs(height(at(x, z)!, ex, ez) - height(b, ex, ez)) <= STEP)) seen.add(x + dx + (z + dz) * W)
      }
    }
    const floor = (x: number, z: number) => !!at(Math.floor(x), Math.floor(z)) && seen.has(Math.floor(x) + Math.floor(z) * W)
    for (const a of m.areas.filter(a => a.name)) {
      let ok = false
      for (let z = Math.floor(a.z); z < a.z + a.d && !ok; z++) for (let x = Math.floor(a.x); x < a.x + a.w && !ok; x++) ok = at(x, z) === a && floor(x, z)
      assert.ok(ok, `${a.name} at ${a.x},${a.z} unreachable (or entirely hidden under another area)`)
    }
    // consoles are 1.2 x 0.7 m: all four corners on floor, and level
    for (const p of [...m.stations, ...m.fixes, ...m.screens])
      for (const [dx, dz] of [[-0.6, -0.35], [0.6, -0.35], [-0.6, 0.35], [0.6, 0.35]]) {
        assert.ok(floor(p.x + dx, p.z + dz), `${p.room} panel at ${p.x},${p.z} pokes into a wall`)
        assert.ok(Math.abs(h(p.x + dx, p.z + dz)! - h(p.x, p.z)!) < 0.3, `${p.room} panel at ${p.x},${p.z} isn't level`)
      }
    for (const v of m.vents) assert.ok(floor(v.x, v.z), `vent at ${v.x},${v.z}`)
    for (const c of m.cams) assert.ok(floor(c.x, c.z) && floor(c.lx, c.lz), `camera ${c.name}`)
    for (let i = 0; i < 10; i++) {
      const x = m.spawn.x + 2 * Math.cos((i * Math.PI) / 5), z = m.spawn.z + 2 * Math.sin((i * Math.PI) / 5) // game.ts spawnAt
      assert.ok(floor(x, z) && h(x, z) === h(m.spawn.x, m.spawn.z), `seat ${i} round the table`)
    }
    assert.deepEqual(m.screens.map(s => s.kind).sort(), ['admin', 'cams'])
    for (const p of [...m.stations, ...m.fixes, ...m.vents, ...m.screens]) assert.equal(at(Math.floor(p.x), Math.floor(p.z))!.name, p.room, `${p.x},${p.z} is not in ${p.room}`)

    assert.ok(m.stations.length >= 10)
    assert.ok(roomsOf(m).length >= 5)
    assert.ok(m.vents.length >= 2, 'nowhere to vent to')
    const [p1, p2] = m.fixes.filter(f => f.kind === 'meltdown')
    assert.ok(Math.hypot(p1.x - p2.x, p1.z - p2.z) > 7, 'one player could hold both meltdown panels')
    for (const k of ['lights', 'comms'] as const) assert.ok(m.fixes.some(f => f.kind === k && f.game))
  })

// Walking a trail (a ramp, a stair round a tower) the floor never jumps: a jump snaps the view up or drops you.
// A map with open ground (a field): all of it can be walked to, what stands on it is out of the way, and it's the same
// for the server, its bots and every screen (grid).
for (const [id, m] of Object.entries(MAPS).filter(([, m]) => m.areas.some(a => a.kind === 'field')))
  test(`map ${id}: the open ground is open, and its houses, walls and trees stand clear`, () => {
    const { W, D, at, cell, stands, plants } = grid(m)
    const seen = new Set([(m.spawn.x | 0) + (m.spawn.z | 0) * W])
    for (const c of seen) {
      const x = c % W, z = (c / W) | 0
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = at(x, z)!, b = at(x + dx, z + dz)
        const ends = [-0.5, 0.5].map(s => [x + 0.5 + dx / 2 + dz * s, z + 0.5 + dz / 2 + dx * s])
        if (b && ends.every(([ex, ez]) => Math.abs(height(a, ex, ez) - height(b, ex, ez)) <= STEP)) seen.add(x + dx + (z + dz) * W)
      }
    }
    let open = 0, floor = 0
    const lost: string[] = []
    for (let z = 0; z < D; z++)
      for (let x = 0; x < W; x++) {
        if (stands(x, z)) assert.equal(at(x, z), undefined, `${stands(x, z)} at ${x},${z}: nobody walks through it`)
        if (!at(x, z)) continue
        floor++
        if (at(x, z)!.kind === 'field') open++
        if (!seen.has(x + z * W)) lost.push(`${x},${z}`)
      }
    assert.deepEqual(lost, [], 'walled in: no way out of it')
    assert.ok(open > floor / 2, 'most of it is open ground')
    for (const [x, z, w, d, facing] of m.houses ?? []) {
      const [hx, hz] = facing % 180 ? [d / 2, w / 2] : [w / 2, d / 2]
      for (let j = Math.floor(z - hz); j < z + hz; j++)
        for (let i = Math.floor(x - hx); i < x + hx; i++) assert.ok(!at(i, j), `the house at ${x},${z} stands in ${at(i, j)?.name}`)
    }
    for (const [x, z] of m.gates ?? []) assert.ok(at(Math.floor(x), Math.floor(z)), `the gate at ${x},${z} is shut`)
    for (const p of plants) assert.equal(cell(Math.floor(p.x), Math.floor(p.z))?.kind, 'land', `${p.x},${p.z}: a tree in the way`)
  })

for (const [id, m] of Object.entries(MAPS))
  test(`map ${id}: trails are smooth underfoot, round their bends too`, () => {
    const { W, D, at } = grid(m)
    const S = 0.1
    for (let z = 0; z < D; z += S)
      for (let x = 0; x < W; x += S) {
        const a = at(Math.floor(x), Math.floor(z))
        if (!a?.path) continue
        for (const [dx, dz] of [[S, 0], [0, S]])
          if (at(Math.floor(x + dx), Math.floor(z + dz)) === a)
            assert.ok(Math.abs(height(a, x, z) - height(a, x + dx, z + dz)) < 0.4, `floor jumps at ${x.toFixed(1)},${z.toFixed(1)}`)
      }
  })

// On the Moon the base holds air and the outside doesn't: you can only step between the two through an airlock (where
// the suits hang, and whose outer door won't open for you without one). A tunnel opening onto the regolith would let
// you walk out unsuited.
for (const [id, m] of Object.entries(MAPS).filter(([, m]) => m.areas.some(a => a.zone)))
  test(`map ${id}: airlocks are the only way between air and vacuum`, () => {
    const { W, D, at } = grid(m)
    const locks = new Map<string, Set<string>>() // airlock -> what's on either side of it
    for (let z = 0; z < D; z++)
      for (let x = 0; x < W; x++) {
        const a = at(x, z)
        if (!a) continue
        for (const [dx, dz] of [[1, 0], [0, 1]]) {
          const b = at(x + dx, z + dz)
          if (!b || b === a || Math.abs(height(a, x + 0.5, z + 0.5) - height(b, x + dx + 0.5, z + dz + 0.5)) > STEP) continue
          const air: boolean = !a.zone || !b.zone, out: boolean = a.zone === 'vacuum' || b.zone === 'vacuum'
          assert.ok(!(air && out), `${a.name || 'a path'} at ${x},${z} opens straight onto ${b.name || 'a path'}`)
          for (const [l, o] of [[a, b], [b, a]]) if (l.zone === 'lock' && o.zone !== 'lock') (locks.get(l.name) ?? locks.set(l.name, new Set()).get(l.name)!).add(o.zone ?? 'air')
        }
      }
    for (const [name, sides] of locks) assert.deepEqual([...sides].sort(), ['air', 'vacuum'], `${name} doesn't lead from the base outside`)
    assert.ok(locks.size >= 2, 'at least two airlocks')
  })

// Task chains, minigame variety and each map's sabotages.
for (const [id, m] of Object.entries(MAPS))
  test(`map ${id}: chains lead somewhere, few "hold" tasks, the sabotages it lists can be fixed`, () => {
    const names = new Set(m.stations.map(s => s.name))
    assert.equal(names.size, m.stations.length, 'station names are unique (chains name the next step)')
    const links = chains(m)
    m.stations.forEach((s, i) => {
      if (s.next !== undefined) assert.ok(names.has(s.next), `${s.name} leads to ${s.next}, which isn't a station`)
      assert.ok(links[i], `${s.name} is in a loop`)
      if (links[i].steps > 1 && links[i].step === 0) assert.ok(s.carry, `${s.name} starts a chain but carries nothing`)
    })
    const paired = new Set(duos(m).flat())
    assert.ok(m.stations.filter((_, i) => links[i].steps === 1 && !paired.has(i)).length >= 7, 'enough single tasks for the most a player can be dealt')
    // Team tasks: halves name each other, a key with a key, a readout with a keypad; none is part of a chain.
    for (const [i, s] of m.stations.entries()) {
      if (!s.duo) continue
      const o = m.stations.find(x => x.name === s.duo)
      assert.ok(o && o.duo === s.name, `${s.name} and ${s.duo} must name each other`)
      assert.ok(s.game === 'key' ? o.game === 'key' : (s.game === 'readout' && o.game === 'keypad') || (s.game === 'keypad' && o.game === 'readout'), `${s.name}: a key pairs with a key, a readout with a keypad`)
      assert.ok(links[i].steps === 1 && !s.next, `${s.name}: a duo half is not part of a chain`)
      assert.notEqual(s.room, o.room, `${s.name}: the halves are in different rooms`)
    }
    for (const s of m.stations) if (s.game === 'key' || s.game === 'readout' || s.game === 'keypad') assert.ok(s.duo, `${s.name} needs a partner station`)
    assert.ok(duos(m).length >= 2, 'at least two team tasks')
    assert.ok(m.stations.some(s => s.visual), 'at least one visual task')
    // Riddles: each answer a room with floor; more than one, so the riddle station's own room can be left out.
    assert.ok(m.stations.some(s => s.game === 'riddle'))
    const { W, D, at } = grid(m)
    for (const r of m.riddles) {
      let cells = 0
      for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) cells += at(x, z)?.name === r.room ? 1 : 0
      assert.ok(cells >= 4, `${r.room}: a riddle's answer must be a room on this map`)
    }
    assert.ok(m.riddles.length >= 6)
    assert.ok(m.stations.some(s => s.next), 'at least one chain')
    assert.ok(m.stations.filter(s => s.game === 'hold').length <= m.stations.length / 5, 'at most 1 in 5 stations is the hold game')
    const out = m.areas.some(a => a.zone === 'vacuum')
    assert.ok(m.sabotages.includes('lights') && m.sabotages.includes('comms') && m.sabotages.includes('meltdown'))
    assert.equal(m.sabotages.includes('flare'), out, 'a solar flare needs somewhere outside')
    const sluices = m.fixes.filter(f => f.kind === 'flood')
    assert.equal(m.sabotages.includes('flood'), sluices.length > 0, 'a flood lists its sluices, and they flood')
    if (sluices.length) assert.ok(sluices.length === 2 && sluices[0].room !== sluices[1].room && sluices.every(f => f.game), 'two sluices, in two rooms, each a game')
    if (m.sabotages.includes('breach')) {
      const rooms = breachRooms(m)
      assert.ok(rooms.length >= 2)
      for (const f of m.fixes.filter(f => f.kind === 'breach')) assert.ok(f.game, `${f.room}'s breach panel needs a game`)
      for (const r of rooms) assert.ok(mainRects(m).some(a => a.name === r && !a.zone), `${r} is a pressurized module`)
    }
  })
