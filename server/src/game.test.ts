import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULTS, DOORS_MS, INTRO_MS, MELTDOWN_MS, RESULT_MS, SAB_COOLDOWN } from '../../shared/types'
import { MAPS } from '../../shared/maps'
import { Room } from './game'

const DISCUSS_MS = DEFAULTS.discuss * 1000
const KILL_COOLDOWN = DEFAULTS.killCooldown * 1000
const TASKS_PER_PLAYER = DEFAULTS.tasks
const { stations: STATIONS, vents: VENTS, fixes: FIXES, spawn: SPAWN } = MAPS.cyberpunk // a new Room's map

test('join: unique colors, first player hosts, host passes on leave, full room rejected', () => {
  const r = new Room('ABCD', 4)
  for (let i = 0; i < 10; i++) assert.equal(r.join(`p${i}`, `  name${i}  `, 0), undefined)
  assert.equal(new Set(r.state('p0', 0).players.map(p => p.color)).size, 10)
  assert.equal(r.state('p0', 0).players[0].name, 'name0')
  assert.equal(r.hostId, 'p0')
  assert.equal(r.join('p10', 'late', 0), 'Room is full')
  r.leave('p0')
  assert.equal(r.hostId, 'p1')
  r.setColor('p1', r.players.get('p2')!.color) // taken: ignored
  assert.notEqual(r.players.get('p1')!.color, r.players.get('p2')!.color)
})

test('start: host only, needs min players, closes the room to new joins', () => {
  const r = new Room('ABCD', 2)
  r.join('a', 'A', 0)
  assert.match(r.start('a', 0)!, /at least 2/)
  r.join('b', 'B', 0)
  assert.equal(r.start('b', 0), 'Only the host can start')
  assert.equal(r.start('a', 0), undefined)
  assert.equal(r.phase, 'playing')
  assert.match(r.join('c', 'C', 0)!, /already started/)
})

test('move: walking speed passes, teleports and garbage are rejected', () => {
  const r = new Room('ABCD', 1)
  r.join('a', 'A', 0)
  const p = r.players.get('a')!
  let { x, z } = p
  // walk at full speed for 2 s at 20 Hz
  for (let t = 50; t <= 2000; t += 50) assert.ok(r.move('a', (x += 0.2), z, 0, t), `step at ${t}ms`)
  assert.equal(r.move('a', x + 6, z, 0, 2050), false) // teleport hack
  assert.equal(r.move('a', NaN, z, 0, 2100), false)
  assert.equal(r.move('a', 'x' as any, z, 0, 2150), false)
  assert.equal(p.x, x) // position unchanged after rejections
})

test('move: a moon hop and a space suit are passed on to the others, within reason', () => {
  const r = new Room('ABCD', 1)
  r.join('a', 'A', 0)
  const { x, z } = r.players.get('a')!
  const seen = () => r.moves(false).find(([id]) => id === 'a')!.slice(4)
  assert.deepEqual(seen(), [0, 0]) // an old client sends neither: on the ground, no suit
  r.move('a', x, z, 0, 50, 1.4, true)
  assert.deepEqual(seen(), [1.4, 1])
  r.move('a', x, z, 0, 100, 500, 'yes')
  assert.deepEqual(seen(), [3, 0]) // a hacked hop is drawn at the cap; only true is a suit
  r.move('a', x, z, 0, 150, NaN, true)
  assert.deepEqual(seen(), [0, 1])
})

test('move: a lag spike is followed at the speed cap, not snapped back', () => {
  const r = new Room('ABCD', 1)
  r.join('a', 'A', 0)
  const p = r.players.get('a')!
  const x0 = p.x
  let x = x0
  for (let t = 50; t <= 1000; t += 50) r.move('a', (x += 0.2), p.z, 0, t)
  // 0.6 s without a packet, then the 12 queued up arrive at once: 2.4 m in no time
  for (let i = 0; i < 12; i++) assert.ok(r.move('a', (x += 0.2), p.z, 0, 1600), `queued move ${i}`)
  assert.ok(p.x < x && p.x - x0 <= 4 * 1.25 * 1.6 + 1, 'never faster than the cap allows')
  // walking on, the server catches up
  for (let t = 1650; t <= 4000; t += 50) assert.ok(r.move('a', (x += 0.2), p.z, 0, t))
  assert.ok(Math.abs(p.x - x) < 1e-9, 'caught up')
})

// A started room with n players; returns it plus one saboteur and the crew ids.
function game(n: number) {
  const r = new Room('ABCD', 1)
  for (let i = 0; i < n; i++) r.join(`p${i}`, `P${i}`, 0)
  r.start('p0', 0)
  const sab = [...r.saboteurs][0]
  const crew = [...r.players.keys()].filter(id => !r.saboteurs.has(id))
  return { r, sab, crew }
}

test('roles: saboteur count, tasks, and only saboteurs learn who the saboteurs are', () => {
  for (const [n, sabs] of [[1, 0], [2, 0], [3, 1], [6, 1], [7, 2], [10, 2]]) assert.equal(game(n).r.saboteurs.size, sabs, `${n} players`)
  const { r, sab, crew } = game(7)
  for (const p of r.players.values()) {
    assert.equal(p.todo.size, TASKS_PER_PLAYER)
    assert.ok([...p.todo].every(i => STATIONS[i]))
  }
  assert.ok(!r.state(crew[0], 0).players.some(p => p.saboteur), 'crew sees no roles')
  assert.equal(r.state(sab, 0).players.filter(p => p.saboteur).length, 2, 'saboteurs see each other')
})

test('kill: only a living saboteur, in range, off cooldown, on living crew', () => {
  const { r, sab, crew } = game(4)
  const [a, b] = crew
  const other = r.players.get(b)!
  Object.assign(r.players.get(sab)!, { x: 10, z: 10 })
  Object.assign(r.players.get(a)!, { x: 11, z: 10 })
  Object.assign(other, { x: 30, z: 10 })
  assert.equal(r.kill(sab, a, 5000), 'Kill not ready') // first kill is ready at 10 s
  assert.equal(r.kill(a, b, 20_000), 'Not a living saboteur')
  assert.equal(r.kill(sab, sab, 20_000), 'Bad target')
  assert.equal(r.kill(sab, b, 20_000), 'Too far')
  assert.equal(r.kill(sab, a, 20_000), undefined)
  assert.equal(r.players.get(a)!.alive, false)
  assert.deepEqual(r.bodies, [{ id: a, x: 11, z: 10, color: r.players.get(a)!.color }])
  assert.equal(r.kill(sab, a, 60_000), 'Bad target') // already dead
  Object.assign(other, { x: 11, z: 10 })
  assert.equal(r.kill(sab, b, 21_000), 'Kill not ready') // cooldown restarted
  // hidden information: the living don't learn who died or see ghosts move; ghosts do
  assert.ok(!r.state(b, 0).players.some(p => p.dead))
  assert.ok(r.state(a, 0).players.find(p => p.id === a)!.dead)
  assert.ok(!r.moves(false).some(([id]) => id === a))
  assert.ok(r.moves(true).some(([id]) => id === a))
})

test('tasks: must be yours and you must be standing at it; fake tasks never fill the bar', () => {
  const { r, sab, crew } = game(3)
  const p = r.players.get(crew[0])!
  const i = [...p.todo][0]
  const notMine = STATIONS.findIndex((_, j) => !p.todo.has(j))
  Object.assign(p, { x: STATIONS[i].x + 20, z: STATIONS[i].z })
  assert.equal(r.task(p.id, i), false, 'too far')
  Object.assign(p, { x: STATIONS[i].x, z: STATIONS[i].z }) // at it (1 m east is through the wall for some panels)
  assert.equal(r.task(p.id, notMine), false, 'not assigned')
  assert.equal(r.task(p.id, 'x' as any), false)
  assert.equal(r.task(p.id, i), true)
  assert.equal(r.task(p.id, i), false, 'already done')
  const s = r.players.get(sab)!
  for (const j of s.todo) Object.assign(s, { x: STATIONS[j].x, z: STATIONS[j].z }), r.task(sab, j)
  assert.equal(r.taskBar(), 1 / (2 * TASKS_PER_PLAYER))
})

test('win: saboteurs at parity, crew by tasks or when the saboteurs are gone; reset to lobby', () => {
  let { r, sab, crew } = game(3) // 1 saboteur, 2 crew
  const { x, z } = r.players.get(sab)!
  Object.assign(r.players.get(crew[0])!, { x, z })
  r.kill(sab, crew[0], 10_000)
  assert.ok(r.checkWin())
  assert.equal(r.winner, 'saboteurs')
  assert.ok(r.state(crew[1], 0).players.find(p => p.id === sab)!.saboteur, 'roles revealed at game over')
  r.reset()
  assert.equal(r.phase, 'lobby')
  assert.ok([...r.players.values()].every(p => p.alive && !p.todo.size) && !r.bodies.length && !r.saboteurs.size)

  ;({ r, crew } = game(3))
  assert.equal(r.checkWin(), false)
  for (const id of crew) r.players.get(id)!.todo.clear()
  assert.ok(r.checkWin())
  assert.equal(r.winner, 'crew')

  ;({ r, sab } = game(4))
  r.leave(sab)
  assert.ok(r.checkWin())
  assert.equal(r.winner, 'crew')

  ;({ r } = game(1)) // solo test round: no saboteurs, doesn't end on its own
  assert.equal(r.checkWin(), false)
})

test('meeting: report or button, seats, votes, ejection, chat', () => {
  const { r, sab, crew } = game(5) // 1 saboteur, 4 crew
  const [a, b, c, d] = crew
  const P = (id: string) => r.players.get(id)!
  Object.assign(P(sab), { x: 10, z: 10 })
  Object.assign(P(a), { x: 11, z: 10 })
  r.kill(sab, a, 10_000)
  Object.assign(P(b), { x: 30, z: 30 })
  assert.equal(r.callMeeting(a, a, 10_000), 'Not a living player') // ghosts can't report
  assert.equal(r.callMeeting(b, a, 10_000), 'Too far')
  assert.equal(r.callMeeting(b, 'nobody', 10_000), 'No such body')
  assert.equal(r.callMeeting(b, null, 10_000), 'Too far') // the button is on the table
  Object.assign(P(b), { x: 12, z: 10 })
  assert.equal(r.callMeeting(b, a, 10_000), undefined)
  assert.equal(r.phase, 'meeting')
  assert.equal(r.bodies.length, 0)
  assert.ok([...r.players.values()].every(p => Math.hypot(p.x - SPAWN.x, p.z - SPAWN.z) < 2.1), 'seated at the table')
  assert.ok(r.state(c, 0).players.find(p => p.id === a)!.dead, 'the living learn who died')
  const seat = P(b).x
  assert.ok(r.move(b, seat + 0.1, P(b).z, 0, 10_100))
  assert.equal(P(b).x, seat, 'moves ignored while seated')
  assert.equal(r.kill(sab, b, 60_000), 'Not a living saboteur')

  // chat: the living reach everyone, ghosts only ghosts; trimmed, capped, rate limited
  assert.deepEqual(r.chat(b, '  hi  ', 10_000), { to: [...r.players.keys()], text: 'hi', ghost: false })
  assert.equal(r.chat(b, 'again', 10_100), undefined)
  assert.deepEqual(r.chat(a, 'boo', 10_000)!.to, [a])
  assert.equal(r.chat(c, 'x'.repeat(500), 10_000)!.text.length, 200)
  assert.equal(r.chat(c, '   ', 11_000), undefined)

  // voting opens after the discussion; once per living player
  assert.equal(r.vote(b, sab), false)
  assert.equal(r.tick(10_000 + DISCUSS_MS - 1), false)
  assert.equal(r.tick(10_000 + DISCUSS_MS), true)
  assert.equal(r.vote(a, sab), false, 'ghosts cannot vote')
  assert.equal(r.vote(b, a), false, 'cannot vote for the dead')
  assert.equal(r.vote(b, sab), true)
  assert.equal(r.vote(b, c), false, 'one vote each')
  r.vote(c, sab)
  r.vote(d, null)
  assert.deepEqual(r.state(c, 0).meeting!.voted, [b, c, d])
  assert.equal(r.state(c, 0).meeting!.votes, undefined, 'votes hidden until the result')
  assert.equal(r.tick(30_000), false, 'saboteur has not voted yet')
  r.vote(sab, b)
  assert.equal(r.tick(30_000), true, 'everyone voted: tally now')
  const m = r.state(c, 0).meeting!
  assert.equal(m.stage, 'result')
  assert.deepEqual([m.ejected, m.saboteur, m.votes![b]], [sab, true, sab])
  assert.equal(P(sab).alive, false)
  assert.equal(r.checkWin(), false, 'no win until the ejection screen is over')
  assert.ok(r.tick(30_000 + RESULT_MS))
  assert.equal(r.phase, 'playing')
  assert.ok(r.checkWin())
  assert.equal(r.winner, 'crew')
})

test('meeting: tie or skip ejects nobody; button once per round; kill cooldown resets', () => {
  const { r, sab, crew } = game(4)
  const meeting = (id: string) => {
    assert.equal(r.callMeeting(id, null, 0), undefined)
    r.tick(DISCUSS_MS)
  }
  meeting(crew[0])
  r.vote(crew[0], crew[1])
  r.vote(crew[1], crew[0])
  r.vote(crew[2], null)
  r.vote(sab, null) // skip 2, crew[0] 1, crew[1] 1: skip wins
  r.tick(DISCUSS_MS)
  assert.equal(r.state(sab, 0).meeting!.ejected, undefined)
  r.tick(100_000)
  assert.equal(r.players.get(sab)!.killAt, 100_000 + KILL_COOLDOWN)
  assert.equal(r.callMeeting(crew[0], null, 0), 'Emergency meeting already used')
  assert.equal(r.state(crew[0], 0).button, false)
  meeting(crew[1])
  r.vote(crew[0], crew[1])
  r.vote(crew[1], crew[0]) // 1-1 tie, the rest don't vote and time runs out
  r.tick(DISCUSS_MS + 100_000)
  assert.equal(r.state(sab, 0).meeting!.ejected, undefined)
  assert.ok([...r.players.values()].every(p => p.alive))
})

test('vents: saboteurs only, hop within a group, hidden from the living, no kills from inside', () => {
  const { r, sab, crew } = game(4)
  const P = (id: string) => r.players.get(id)!
  Object.assign(P(sab), { x: VENTS[0].x + 1, z: VENTS[0].z })
  Object.assign(P(crew[0]), { x: VENTS[0].x, z: VENTS[0].z })
  assert.equal(r.vent(crew[0], 0), false, 'crew cannot vent')
  assert.equal(r.vent(sab, 3), false, 'too far')
  assert.equal(r.vent(sab, '0' as any), false)
  assert.ok(r.vent(sab, 0))
  assert.ok(!r.moves(false).some(([id]) => id === sab), 'hidden from the living')
  assert.equal(r.state(sab, 0).vent, 0)
  assert.equal(r.vent(sab, 3), false, 'other group')
  assert.ok(r.vent(sab, 1))
  assert.deepEqual([P(sab).x, P(sab).z], [VENTS[1].x, VENTS[1].z])
  assert.ok(r.move(sab, VENTS[1].x + 0.1, VENTS[1].z, 0, 100))
  assert.equal(P(sab).x, VENTS[1].x, 'frozen in the vent')
  Object.assign(P(crew[0]), { x: VENTS[1].x, z: VENTS[1].z })
  assert.equal(r.kill(sab, crew[0], 60_000), 'In a vent')
  assert.ok(r.vent(sab, null))
  assert.equal(r.vent(sab, null), false)
  assert.equal(r.kill(sab, crew[0], 60_000), undefined)
})

test('sabotage: shared cooldown, one system at a time, doors, fixes, meltdown', () => {
  const { r, sab, crew } = game(5)
  const [a, b] = crew
  const P = (id: string) => r.players.get(id)!
  const at = (id: string, i: number) => Object.assign(P(id), { x: FIXES[i].x, z: FIXES[i].z })
  assert.equal(r.sabotage(sab, 'lights', undefined, 5000), false, 'first one ready at 10 s')
  assert.equal(r.sabotage(a, 'lights', undefined, 20_000), false, 'crew cannot')
  assert.ok(r.sabotage(sab, 'lights', undefined, 20_000))
  assert.deepEqual(r.state(a, 20_000).sabotage, { kind: 'lights' })
  assert.equal(r.state(a, 20_000).sabIn, 0, 'crew never learns the cooldown')
  assert.equal(r.state(sab, 20_000).sabIn, SAB_COOLDOWN)
  assert.equal(r.sabotage(sab, 'doors', 'Plaza', 30_000), false, 'cooldown')
  assert.equal(r.sabotage(sab, 'comms', undefined, 60_000), false, 'lights still out')
  assert.equal(r.sabotage(sab, 'doors', 'Nowhere', 60_000), false)
  assert.ok(r.sabotage(sab, 'doors', 'Plaza', 60_000))
  assert.equal(r.tick(60_000 + DOORS_MS - 1), false)
  assert.ok(r.tick(60_000 + DOORS_MS))
  assert.equal(r.doors, undefined, 'doors open again')
  assert.equal(r.fix(a, 1), false, 'wrong panel')
  assert.equal(r.fix(a, 0), false, 'not standing at it')
  at(a, 0)
  assert.ok(r.fix(a, 0))
  assert.equal(r.state(a, 0).sabotage, undefined, 'lights back on')

  // meltdown: both reactor panels at once, and no emergency button meanwhile
  assert.ok(r.sabotage(sab, 'meltdown', undefined, 100_000))
  Object.assign(P(b), SPAWN)
  assert.equal(r.callMeeting(b, null, 100_000), 'Not during a meltdown')
  at(a, 2)
  assert.ok(r.fix(a, 2))
  assert.ok(r.fix(a, 3), 'reaching for the far panel lets go of this one')
  assert.equal(r.state(a, 100_000).sabotage!.held, 0, 'one player cannot hold both')
  r.fix(a, 2)
  at(b, 3)
  assert.equal(r.state(b, 101_000).sabotage!.held, 1)
  assert.equal(r.state(b, 101_000).sabotage!.endIn, MELTDOWN_MS - 1000)
  assert.ok(r.fix(b, 3))
  assert.equal(r.broken, undefined, 'fixed')

  // a second meltdown nobody fixes: saboteurs win
  assert.ok(r.sabotage(sab, 'meltdown', undefined, 200_000))
  r.fix(a, 2)
  r.fix(a, null) // let go
  assert.ok(r.fix(b, 3))
  assert.equal(r.state(b, 0).sabotage!.held, 1)
  assert.equal(r.tick(200_000 + MELTDOWN_MS - 1), false)
  assert.equal(r.checkWin(200_000 + MELTDOWN_MS - 1), false)
  assert.ok(r.tick(200_000 + MELTDOWN_MS))
  assert.ok(r.checkWin(200_000 + MELTDOWN_MS))
  assert.equal(r.winner, 'saboteurs')
})

test('sabotage: a report stops a meltdown, lights stay out through the meeting', () => {
  const { r, sab, crew } = game(5)
  const P = (id: string) => r.players.get(id)!
  Object.assign(P(sab), { x: 10, z: 10 })
  Object.assign(P(crew[0]), { x: 10, z: 10 })
  Object.assign(P(crew[1]), { x: 10, z: 10 })
  r.kill(sab, crew[0], 20_000)
  r.sabotage(sab, 'meltdown', undefined, 20_000)
  r.fix(crew[1], 2) // too far, ignored
  assert.equal(r.callMeeting(crew[1], crew[0], 21_000), undefined)
  assert.equal(r.broken, undefined)
  r.tick(21_000 + DISCUSS_MS)
  r.tick(21_000 + DISCUSS_MS) // nobody voted, time runs out below
  r.tick(1e6)
  r.tick(1e6 + RESULT_MS)
  assert.equal(r.phase, 'playing')
  assert.ok(r.sabotage(sab, 'lights', undefined, 2e6))
  assert.equal(r.callMeeting(sab, null, 2e6), undefined)
  assert.equal(r.state(sab, 0).sabotage?.kind, 'lights')
})

test('map: host picks it in the lobby, everyone moves to its table, bad ids ignored', () => {
  const r = new Room('ABCD', 2)
  r.join('a', 'A', 0)
  r.join('b', 'B', 0)
  assert.equal(r.setMap('b', 'jungle'), false, 'host only')
  assert.equal(r.setMap('a', 'toString'), false)
  assert.ok(r.setMap('a', 'jungle'))
  const { x, z } = MAPS.jungle.spawn
  assert.ok([...r.players.values()].every(p => Math.hypot(p.x - x, p.z - z) < 2.1))
  assert.equal(r.state('b', 0).map, 'jungle')
  r.start('a', 0)
  assert.ok([...r.players.get('a')!.todo].every(i => MAPS.jungle.stations[i]))
  assert.equal(r.setMap('a', 'cyberpunk'), false, 'not mid-game')
})

test('map: every map can be picked and played, its tasks all on it', () => {
  for (const id of Object.keys(MAPS) as (keyof typeof MAPS)[]) {
    const r = new Room('ABCD', 1)
    for (const p of ['a', 'b', 'c', 'd']) r.join(p, p, 0)
    assert.ok(r.setMap('a', id), id)
    const { x, z } = MAPS[id].spawn
    assert.ok([...r.players.values()].every(p => Math.hypot(p.x - x, p.z - z) < 2.1), `${id}: spawn`)
    r.start('a', 0)
    assert.equal(r.state('b', 0).map, id)
    assert.ok([...r.players.values()].every(p => [...p.todo].every(i => MAPS[id].stations[i])), `${id}: tasks`)
  }
})

test('settings: host only, lobby only, clamped and snapped; they change the round', () => {
  const r = new Room('ABCD', 1)
  for (const id of ['a', 'b', 'c', 'd']) r.join(id, id, 0)
  assert.equal(r.setSettings('b', { tasks: 2 }), false, 'not the host')
  assert.ok(r.setSettings('a', { tasks: 99, killRange: 1.2, speed: 'fast', vote: NaN, nope: 1, reveal: 0, saboteurs: 2 }))
  assert.deepEqual([r.settings.tasks, r.settings.killRange, r.settings.speed, r.settings.vote, r.settings.reveal], [8, 1, 4, 30, 0])
  assert.equal('nope' in r.settings, false)
  r.start('a', 0)
  assert.equal(r.setSettings('a', { tasks: 2 }), false, 'locked once the round starts')
  assert.equal(r.saboteurs.size, 1, '2 wanted, but 4 players allow only 1')
  for (const p of r.players.values()) assert.equal(p.todo.size, 8)
  const sab = [...r.saboteurs][0]
  const crew = [...r.players.keys()].filter(id => id !== sab)
  Object.assign(r.players.get(sab)!, { x: 10, z: 10 })
  Object.assign(r.players.get(crew[0])!, { x: 13, z: 10 })
  assert.equal(r.kill(sab, crew[0], 20_000), 'Too far', '3 m is past a 1 m kill range')
  r.callMeeting(crew[1], null, 0)
  r.tick(DISCUSS_MS)
  for (const id of r.players.keys()) r.vote(id, sab)
  r.tick(DISCUSS_MS)
  const m = r.state(crew[1], 0).meeting!
  assert.deepEqual([m.ejected, m.saboteur], [sab, undefined], 'reveal off: the role stays secret')
})

test('story: the jungle opens with the crash; no moves, meetings, kills or sabotage till it is over', () => {
  const r = new Room('ABCD', 1)
  for (const id of ['a', 'b', 'c', 'd']) r.join(id, id, 0)
  r.setMap('a', 'jungle')
  r.start('a', 0)
  const sab = [...r.saboteurs][0]
  const [crew] = [...r.players.keys()].filter(id => id !== sab)
  assert.equal(r.state(crew, 1000).introIn, INTRO_MS - 1000)
  const p = r.players.get(crew)!
  const { x, z } = p
  assert.ok(r.move(crew, x + 0.2, z, 0, 1000), 'ignored, not snapped back')
  assert.deepEqual([p.x, p.z], [x, z])
  assert.equal(r.callMeeting(crew, null, 1000), 'Not yet')
  Object.assign(r.players.get(sab)!, { x: p.x + 1, z: p.z })
  assert.equal(r.kill(sab, crew, INTRO_MS + 5000), 'Kill not ready', 'the first kill counts from the end of the intro')
  assert.equal(r.sabotage(sab, 'lights', undefined, INTRO_MS + 5000), false)
  assert.equal(r.state(sab, 0).killIn, INTRO_MS + 10_000)
  assert.equal(r.state(crew, INTRO_MS).introIn, 0)
  assert.ok(r.move(crew, x + 0.2, z, 0, INTRO_MS + 50))
  assert.notEqual(p.x, x, 'moving after the intro')
  assert.equal(r.callMeeting(crew, null, INTRO_MS + 100), undefined)
  r.reset()
  assert.equal(r.state(crew, 0).introIn, 0)
})

test('story: maps without one start at once', () => {
  const { r, sab, crew } = game(4)
  assert.equal(r.state(crew[0], 0).introIn, 0)
  assert.equal(r.state(sab, 0).killIn, 10_000)
})
