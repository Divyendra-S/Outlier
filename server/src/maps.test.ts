import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MAPS, grid, roomsOf } from '../../shared/maps'

// Catches layout typos: a panel inside a wall, a dead-end hall, a room you can't walk to.
for (const [id, m] of Object.entries(MAPS))
  test(`map ${id}: everything is on reachable floor`, () => {
    const { W, at } = grid(m.areas)
    const overlap = (a: (typeof m.areas)[number], b: typeof a) => a.x < b.x + b.w && b.x < a.x + a.w && a.z < b.z + b.d && b.z < a.z + a.d
    for (const h of m.areas.filter(a => a.name === 'Hall'))
      assert.ok(m.areas.filter(b => b !== h && overlap(h, b)).length >= 2, `hall at ${h.x},${h.z} is a dead end`)

    // flood fill from the table
    const seen = new Set([(m.spawn.x | 0) + (m.spawn.z | 0) * W])
    for (const c of seen) {
      const x = c % W, z = (c / W) | 0
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (at(x + dx, z + dz)) seen.add(x + dx + (z + dz) * W)
    }
    const floor = (x: number, z: number) => !!at(Math.floor(x), Math.floor(z)) && seen.has(Math.floor(x) + Math.floor(z) * W)
    for (const a of m.areas) assert.ok(floor(a.x, a.z), `${a.name} at ${a.x},${a.z} unreachable`)
    // consoles are 1.2 x 0.7 m: all four corners on floor
    for (const p of [...m.stations, ...m.fixes, ...m.screens])
      for (const [dx, dz] of [[-0.6, -0.35], [0.6, -0.35], [-0.6, 0.35], [0.6, 0.35]])
        assert.ok(floor(p.x + dx, p.z + dz), `${p.room} panel at ${p.x},${p.z} pokes into a wall`)
    for (const v of m.vents) assert.ok(floor(v.x, v.z), `vent at ${v.x},${v.z}`)
    for (const c of m.cams) assert.ok(floor(c.x, c.z) && floor(c.lx, c.lz), `camera ${c.name}`)
    assert.deepEqual(m.screens.map(s => s.kind).sort(), ['admin', 'cams'])
    for (const p of [...m.stations, ...m.fixes, ...m.vents, ...m.screens]) assert.equal(at(Math.floor(p.x), Math.floor(p.z))!.name, p.room, `${p.x},${p.z} is not in ${p.room}`)

    assert.ok(m.stations.length >= 10)
    assert.ok(roomsOf(m).length >= 5)
    for (const g of new Set(m.vents.map(v => v.group))) assert.ok(m.vents.filter(v => v.group === g).length >= 2, `vent group ${g} has one vent`)
    const [p1, p2] = m.fixes.filter(f => f.kind === 'meltdown')
    assert.ok(Math.hypot(p1.x - p2.x, p1.z - p2.z) > 7, 'one player could hold both meltdown panels')
    for (const k of ['lights', 'comms'] as const) assert.ok(m.fixes.some(f => f.kind === k && f.game))
  })
