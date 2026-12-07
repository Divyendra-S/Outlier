import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULTS, DISGUISE_MS, DOORS_MS, GUARD_COOLDOWN, GUARD_MS, HACK_MS, INTRO_MS, JESTER_FROM, LIVE_MS, PING_MS, WARN_MS, MELTDOWN_MS, RESULT_MS, SAB_COOLDOWN, SPRINT, TRAIL_MS } from '../../shared/types'
import { MAPS } from '../../shared/maps'
import { Room } from './game'

const DISCUSS_MS = DEFAULTS.discuss * 1000
const KILL_COOLDOWN = DEFAULTS.killCooldown * 1000
const TASKS_PER_PLAYER = DEFAULTS.tasks
const { stations: STATIONS, vents: VENTS, fixes: FIXES, spawn: SPAWN } = MAPS.cyberpunk // the map these tests play on
const room = (max: number) => Object.assign(new Room('ABCD', max), { map: 'cyberpunk' as const }) // a new Room starts on Hollowmere

test('join: unique colors, first player hosts, host passes on leave, full room rejected', () => {
  const r = room(4)
  for (let i = 0; i < 10; i++) assert.equal(r.join(`p${i}`, `  name${i}  `, 0), undefined)
  assert.equal(new Set(r.state('p0', 0).players.map(p => p.color)).size, 10)
  assert.equal(r.state('p0', 0).players[0].name, 'name0')
  assert.equal(r.hostId, 'p0')
  assert.equal(r.join('p10', 'late', 0), 'Room is full')
  r.leave('p0')
  assert.equal(r.hostId, 'p1')
  assert.equal(r.kick('p2', 'p3'), false, 'only host can kick')
  assert.equal(r.kick('p1', 'p1'), false, 'host cannot kick self')
  assert.equal(r.kick('p1', 'p3'), true)
  assert.equal(r.players.has('p3'), false)
  r.setColor('p1', r.players.get('p2')!.color) // taken: ignored
  assert.notEqual(r.players.get('p1')!.color, r.players.get('p2')!.color)
})

test('start: host only, needs min players, closes the room to new joins', () => {
  const r = room(2)
  r.join('a', 'A', 0)
  assert.match(r.start('a', 0)!, /at least 2/)
  r.join('b', 'B', 0)
  assert.equal(r.start('b', 0), 'Only the host can start')
  assert.equal(r.start('a', 0), undefined)
  assert.equal(r.phase, 'playing')
  assert.match(r.join('c', 'C', 0)!, /already started/)
})

test('move: walking speed passes, teleports and garbage are rejected', () => {
  const r = room(1)
  r.join('a', 'A', 0)
  const p = r.players.get('a')!
  let { x, z } = p
  // walk at full speed for 2 s at 20 Hz
  for (let t = 50; t <= 2000; t += 50) assert.ok(r.move('a', (x += 0.2), z, 0, t), `step at ${t}ms`)
  assert.equal(r.move('a', x + 20, z, 0, 2050), false) // teleport hack
  assert.equal(r.move('a', NaN, z, 0, 2100), false)
  assert.equal(r.move('a', 'x' as any, z, 0, 2150), false)
  assert.equal(p.x, x) // position unchanged after rejections
})

test('move: a moon hop and a space suit are passed on to the others, within reason', () => {
  const r = room(1)
  r.join('a', 'A', 0)
  const { x, z } = r.players.get('a')!
  const seen = () => r.moves(false).find(([id]) => id === 'a')!.slice(4, 6)
  assert.deepEqual(seen(), [0, 0]) // an old client sends neither: on the ground, no suit
  r.move('a', x, z, 0, 50, 1.4, true)
  assert.deepEqual(seen(), [1.4, 1])
  r.move('a', x, z, 0, 100, 500, 'yes')
  assert.deepEqual(seen(), [3, 0]) // a hacked hop is drawn at the cap; only true is a suit
  r.move('a', x, z, 0, 150, NaN, true)
  assert.deepEqual(seen(), [0, 1])
})

test('move: a lag spike is followed at the speed cap, not snapped back', () => {
  const r = room(1)
  r.join('a', 'A', 0)
  const p = r.players.get('a')!
  const x0 = p.x
  let x = x0
  for (let t = 50; t <= 1000; t += 50) r.move('a', (x += 0.2), p.z, 0, t)
  // 0.6 s without a packet, then the 12 queued up arrive at once: 2.4 m in no time
  for (let i = 0; i < 12; i++) assert.ok(r.move('a', (x += 0.2), p.z, 0, 1600), `queued move ${i}`)
  assert.ok(p.x - x0 <= 4 * SPRINT * (1.25 * 1.6 + 0.6), 'never faster than the cap allows')
  // walking on, the server catches up
  for (let t = 1650; t <= 4000; t += 50) assert.ok(r.move('a', (x += 0.2), p.z, 0, t))
  assert.ok(Math.abs(p.x - x) < 1e-9, 'caught up')
})

test('move: running over a long link that loses packets, you are never pulled back', () => {
  for (const speed of [3, 4, 6]) {
    const r = room(1)
    r.join('a', 'A', 0)
    r.setSettings('a', { speed })
    const p = r.players.get('a')!
    let x = p.x
    // a minute of running, 20 packets a second; every 3 s one is lost, and it and all behind it come 0.4 to 0.9 s late
    for (let t = 50, late = 0; t <= 60_000; t += 50) {
      if (t % 3000 === 0) late = t + 400 + ((t / 3000) % 6) * 100
      assert.ok(r.move('a', (x += speed * SPRINT * 0.05), p.z, 0, Math.max(t, late)), `${speed} m/s at ${t} ms`)
    }
    for (let t = 60_900; t <= 64_000; t += 50) r.move('a', x, p.z, 0, t)
    assert.ok(Math.abs(p.x - x) < 1e-9, 'caught up')
  }
})

test('move: put somewhere, what you sent before you heard of it neither moves you nor has you put there again', () => {
  const r = room(1)
  r.join('a', 'A', 0)
  const p = r.players.get('a')!
  const { x, z } = p
  r.placed('a', 1000)
  for (let t = 1050; t <= 1400; t += 50) assert.ok(r.move('a', x + 9 + t / 200, z, 0, t), 'ignored')
  assert.equal(p.x, x)
  assert.ok(r.move('a', x + 0.3, z, 0, 1450)) // there now, and walking on
  assert.ok(r.move('a', x + 0.6, z, 0, 1500))
  assert.equal(p.x, x + 0.6)
  r.placed('a', 2000)
  assert.equal(r.move('a', x + 40, z, 0, 2000 + 1500), false) // never heard: told again
})

// A started room with n players; returns it plus one saboteur and the crew ids.
// only: the crew roles to deal (the rest off), so a test of one is sure to have it
function game(n: number, only?: string[]) {
  const r = room(1)
  for (let i = 0; i < n; i++) r.join(`p${i}`, `P${i}`, 0)
  if (only) r.setSettings('p0', Object.fromEntries(['sheriff', 'medic', 'detective', 'hacker', 'jester'].map(k => [k, +only.includes(k)])))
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
  assert.deepEqual(r.bodies, [{ id: a, x: 11, z: 10, color: r.players.get(a)!.color, skin: r.players.get(a)!.skin }])
  assert.equal(r.kill(sab, a, 60_000), 'Bad target') // already dead
  Object.assign(other, { x: 11, z: 10 })
  assert.equal(r.kill(sab, b, 21_000), 'Kill not ready') // cooldown restarted
  // hidden information: the living don't learn who died or see ghosts move; ghosts do
  assert.ok(!r.state(b, 0).players.some(p => p.dead))
  assert.ok(r.state(a, 0).players.find(p => p.id === a)!.dead)
  assert.ok(!r.moves(false).some(([id]) => id === a))
  assert.ok(r.moves(true).some(([id]) => id === a))
})

test('kill: reaches back to where a runner was in the last half second, no further', () => {
  const { r, sab, crew } = game(4)
  const [a, b] = crew
  Object.assign(r.players.get(sab)!, { x: 10, z: 10 })
  Object.assign(r.players.get(a)!, { x: 11, z: 10 })
  Object.assign(r.players.get(b)!, { x: 12, z: 10 })
  r.move(b, 12.5, 10, 0, 20_000)
  r.move(b, 15.5, 10, 0, 20_200)
  r.move(a, 11, 10, 0, 20_300)
  r.move(a, 14, 10, 0, 20_500)
  assert.equal(r.kill(sab, b, 20_600), 'Too far', 'in reach 600 ms ago: too long')
  assert.equal(r.kill(sab, a, 20_600), undefined, 'in reach 300 ms ago, 4 m off now')
})

test('tasks: must be yours and you must be standing at it; fake tasks never fill the bar', () => {
  const { r, sab, crew } = game(3)
  const p = r.players.get(crew[0])!
  const i = [...p.todo].find(i => !STATIONS[i].next && !STATIONS[i].duo && STATIONS[i].game !== 'riddle')! // a plain single task: not a chain's first step, a team half or a riddle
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
  assert.equal(r.callMeeting(b, null, 15_000), 'Too far') // the button is on the table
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
  const meeting = (id: string, at: number) => {
    assert.equal(r.callMeeting(id, null, at), undefined)
    r.tick(at + DISCUSS_MS)
  }
  meeting(crew[0], 20_000)
  r.vote(crew[0], crew[1])
  r.vote(crew[1], crew[0])
  r.vote(crew[2], null)
  r.vote(sab, null) // skip 2, crew[0] 1, crew[1] 1: skip wins
  r.tick(20_000 + DISCUSS_MS)
  assert.equal(r.state(sab, 20_000).meeting!.ejected, undefined)
  r.tick(100_000)
  assert.equal(r.players.get(sab)!.killAt, 100_000 + KILL_COOLDOWN)
  assert.equal(r.callMeeting(crew[0], null, 120_000), 'Emergency meeting already used')
  assert.equal(r.state(crew[0], 120_000).button, false)
  meeting(crew[1], 120_000)
  r.vote(crew[0], crew[1])
  r.vote(crew[1], crew[0]) // 1-1 tie, the rest don't vote and time runs out
  r.tick(120_000 + DISCUSS_MS + 100_000)
  assert.equal(r.state(sab, 0).meeting!.ejected, undefined)
  assert.ok([...r.players.values()].every(p => p.alive))
})

test('vents: saboteurs only, hop anywhere, hidden from the living, no kills from inside', () => {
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
  assert.ok(r.vent(sab, 3), 'any vent on the map')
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
  r.settings.idle = 0 // a long round with no kill: not what's tested here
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
  const r = room(2)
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
    const r = room(1)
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
  const r = room(1)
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
  r.callMeeting(crew[1], null, 20_000)
  r.tick(20_000 + DISCUSS_MS)
  for (const id of r.players.keys()) r.vote(id, sab)
  r.tick(20_000 + DISCUSS_MS)
  const m = r.state(crew[1], 0).meeting!
  assert.deepEqual([m.ejected, m.saboteur], [sab, undefined], 'reveal off: the role stays secret')
})

test('story: the jungle opens with the crash; no moves, meetings, kills or sabotage till it is over', () => {
  const r = room(1)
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
  assert.equal(r.callMeeting(crew, null, INTRO_MS + 15_000), undefined)
  r.reset()
  assert.equal(r.state(crew, 0).introIn, 0)
})

test('story: the town opens with everyone coming in by balloon, as long as the crash', () => {
  const r = room(1)
  for (const id of ['a', 'b', 'c', 'd']) r.join(id, id, 0)
  r.setMap('a', 'town')
  r.start('a', 0)
  const p = r.players.get('a')!, { x } = p
  assert.equal(r.state('a', 0).introIn, INTRO_MS)
  assert.ok(r.move('a', x + 0.2, p.z, 0, INTRO_MS - 100))
  assert.equal(p.x, x, 'still aboard')
  assert.ok(r.move('a', x + 0.2, p.z, 0, INTRO_MS + 50))
  assert.notEqual(p.x, x)
})

test('story: maps without one start at once', () => {
  const { r, sab, crew } = game(4)
  assert.equal(r.state(crew[0], 0).introIn, 0)
  assert.equal(r.state(sab, 0).killIn, 10_000)
})

test('clues: records movement, redacts corrupted skip window on server, clears after meeting', () => {
  const r = room(4)
  for (const id of ['a', 'b', 'c', 'd']) r.join(id, id, 0)
  assert.equal(r.start('a', 0), undefined)
  const sab = [...r.saboteurs][0]
  const crew = [...r.players.keys()].filter(id => id !== sab)
  const cam = r.m.cams[0]
  Object.assign(r.players.get(sab)!, { x: cam.lx, z: cam.lz })
  Object.assign(r.players.get(crew[0])!, { x: cam.lx + 1, z: cam.lz })
  for (let t = 1_000; t <= 12_000; t += 250) r.tick(t)
  assert.equal(r.kill(sab, crew[0], 11_000), undefined)
  assert.equal(r.callMeeting(crew[1], null, 15_000), undefined)

  const st = r.state(crew[1], 15_000)
  assert.ok(st.clues && st.clues.length >= 1, 'clues generated at meeting start')
  const clip = st.clues[0]
  assert.equal(clip.skips.length, 1, 'corrupted skip window created')
  const [skip] = clip.skips
  assert.ok(
    clip.frames.every(f => f.t < skip.at || f.t >= skip.to),
    'frames inside corrupted skip window are redacted on the server',
  )

  // End meeting: clues and cam flags reset
  r.players.get(crew[1])!.cam = true
  r.tick(15_000 + DISCUSS_MS)
  for (const id of r.players.keys()) r.vote(id, null)
  r.tick(15_000 + DISCUSS_MS)
  r.tick(15_000 + DISCUSS_MS + RESULT_MS)
  assert.equal(r.phase, 'playing')
  assert.equal(r.state(crew[1], 0).clues, undefined)
  assert.equal(r.players.get(crew[1])!.cam, false)
})

// ---- Boot prints, task chains, the Moon's sabotages, the replay --------------------------------------------------------
import { AIRLOCKS, BREACH_MS, FLARE_COOLDOWN, FLARE_MS, LOCKOUT_MS, PRINT_CAP, unpack } from '../../shared/types'
import { chains, grid } from '../../shared/maps'
import { REPLAY_STEP } from './game'

// A started moon round with n players (all crew if n < 3).
function moon(n: number) {
  const r = room(1)
  for (let i = 0; i < n; i++) r.join(`p${i}`, `P${i}`, 0)
  r.setMap('p0', 'moon')
  r.start('p0', 0)
  const sab = [...r.saboteurs][0]
  const crew = [...r.players.keys()].filter(id => !r.saboteurs.has(id))
  return { r, sab, crew, P: (id: string) => r.players.get(id)! }
}
const M = MAPS.moon
const place = (r: Room, id: string, x: number, z: number) => Object.assign(r.players.get(id)!, { x, z, budget: 0, t: 0, print: undefined })
// Walk in a straight line at walking pace (20 Hz), from where they are.
function walk(r: Room, id: string, dx: number, dz: number, t0: number, air = 0) {
  const p = r.players.get(id)!
  const n = Math.ceil(Math.hypot(dx, dz) / 0.18)
  let t = t0
  for (let i = 1; i <= n; i++) r.move(id, p.x + dx / n, p.z + dz / n, 0, (t += 50), air)
  return t
}

test('prints: on the regolith only, by the living on the ground, 0.7 m apart, the same for all; reset clears', () => {
  const { r, crew, P } = moon(2)
  const [a, b] = crew
  place(r, a, 60, 62) // in the hub: no prints
  let t = walk(r, a, 3, 0, 0)
  assert.equal(r.prints.length, 0, 'none indoors')
  place(r, a, 50, 22) // out on the launch pad
  t = walk(r, a, 7, 0, t)
  const n = r.printCount
  assert.ok(n >= 8 && n <= 10, `about one per 0.7 m: ${n}`)
  for (let i = 0; i < n; i++) {
    const [x, z, yaw, left] = r.prints.slice(i * 4, i * 4 + 4)
    assert.equal(grid(M).at(Math.floor(x), Math.floor(z))?.zone, 'vacuum')
    assert.ok(Math.abs(Math.abs(z - 22) - 0.12) < 0.02, 'either side of the line walked')
    assert.ok(Math.abs(yaw + Math.PI / 2) < 0.01, 'pointing the way they walked (+x)')
    if (i) assert.notEqual(left, r.prints[(i - 1) * 4 + 3], 'left, right, left…')
  }
  t = walk(r, a, 4, 0, t, 1.2) // mid-hop: nothing
  assert.equal(r.printCount, n)
  P(b).alive = false
  place(r, b, 52, 24)
  walk(r, b, 5, 0, t)
  assert.equal(r.printCount, n, 'ghosts leave none')
  r.reset()
  assert.equal(r.printCount, 0)
})

test('prints: the oldest go past the cap', () => {
  const { r, crew } = moon(1)
  for (let i = 0; i < PRINT_CAP + 5; i++) place(r, crew[0], 50 + (i % 2) * 0.8, 22), r.players.get(crew[0])!.print = { x: 50 + ((i + 1) % 2) * 0.8, z: 22, left: false }, r.move(crew[0], 50 + (i % 2) * 0.8, 22, 0, 0)
  assert.equal(r.prints.length, PRINT_CAP * 4)
  assert.equal(r.printCount, PRINT_CAP + 5)
  assert.equal(r.dropped, 5)
})

test('chains: only first steps are dealt, one chain each; step 2 replaces step 1; the bar moves at the end', () => {
  const { r, sab, crew, P } = moon(5)
  const links = chains(M)
  for (const p of r.players.values()) {
    assert.equal(p.todo.size, TASKS_PER_PLAYER)
    assert.ok([...p.todo].every(i => links[i].step === 0), 'never a later step on its own')
    assert.equal([...p.todo].filter(i => links[i].steps > 1).length, 1, 'one chain each')
  }
  const c = P(crew[0])
  const head = [...c.todo].find(i => links[i].steps > 1)!
  const next = M.stations.findIndex(s => s.name === M.stations[head].next)
  Object.assign(c, { x: M.stations[next].x, z: M.stations[next].z })
  assert.equal(r.task(c.id, next), false, 'not step 2 first')
  Object.assign(c, { x: M.stations[head].x, z: M.stations[head].z })
  const bar = r.taskBar()
  assert.ok(r.task(c.id, head))
  assert.ok(c.todo.has(next) && !c.todo.has(head) && c.todo.size === TASKS_PER_PLAYER)
  assert.equal(r.taskBar(), bar, 'the bar waits for the whole chain')
  assert.equal(r.moves(false).find(([id]) => id === c.id)![6], links[head].carry, 'carrying it, for all to see')
  // finish the chain (the star charts run three steps)
  for (let i = next; i >= 0; ) {
    Object.assign(c, { x: M.stations[i].x, z: M.stations[i].z })
    assert.ok(r.task(c.id, i))
    const n = M.stations[i].next
    i = n === undefined ? -1 : M.stations.findIndex(s => s.name === n)
  }
  assert.equal(c.todo.size, TASKS_PER_PLAYER - 1)
  assert.equal(r.taskBar(), bar + 1 / (4 * TASKS_PER_PLAYER))
  assert.equal(r.moves(false).find(([id]) => id === c.id)![6], '', 'empty-handed again')
  // a saboteur's fake chain carries too, and never counts
  const s = P(sab)
  const fake = [...s.todo].find(i => links[i].steps > 1)!
  Object.assign(s, { x: M.stations[fake].x, z: M.stations[fake].z })
  assert.ok(r.task(sab, fake))
  assert.equal(r.moves(false).find(([id]) => id === sab)![6], links[fake].carry)
  assert.equal(r.taskBar(), bar + 1 / (4 * TASKS_PER_PLAYER))
})

test('flare: kills the living outside (not in an airlock), saboteurs too; no win by itself; a report ends it', () => {
  const { r, sab, crew, P } = moon(5)
  const [a, b, c, d] = crew
  place(r, a, 60, 22) // launch pad
  place(r, sab, 62, 22)
  place(r, b, 60, 32) // airlock N
  place(r, c, 60, 62) // hub
  assert.ok(r.sabotage(sab, 'flare', undefined, 20_000))
  assert.equal(r.state(c, 21_000).sabotage!.endIn, FLARE_MS - 1000)
  assert.equal(r.state(sab, 20_000).sabIn, FLARE_COOLDOWN)
  Object.assign(P(d), M.spawn)
  assert.equal(r.callMeeting(d, null, 21_000), 'Not during a solar flare')
  assert.equal(r.tick(20_000 + FLARE_MS - 1), false)
  assert.ok(r.tick(20_000 + FLARE_MS))
  assert.deepEqual([a, sab, b, c].map(id => P(id).alive), [false, false, true, true])
  assert.deepEqual(r.deaths.map(x => x.id).sort(), [a, sab].sort())
  assert.ok(r.bodies.every(x => x.cause === 'flare'))
  assert.equal(r.broken, undefined)
  assert.ok(r.checkWin(20_000 + FLARE_MS), 'the only saboteur died: crew win')
  assert.equal(r.winner, 'crew')

  const g = moon(5)
  place(g.r, g.crew[0], 60, 22)
  place(g.r, g.sab, 60, 62) // indoors
  assert.ok(g.r.sabotage(g.sab, 'flare', undefined, 20_000))
  g.r.tick(20_000 + FLARE_MS)
  assert.equal(g.r.checkWin(20_000 + FLARE_MS), false, 'a flare running out is not a saboteur win')
  // a report stops one
  assert.ok(g.r.sabotage(g.sab, 'flare', undefined, 200_000))
  const [x, y] = g.crew.slice(1)
  place(g.r, x, 60, 62)
  place(g.r, y, 60, 62)
  const body = g.crew[0]
  place(g.r, x, g.r.bodies[0].x, g.r.bodies[0].z)
  assert.equal(g.r.callMeeting(x, body, 201_000), undefined)
  assert.equal(g.r.broken, undefined)
})

test('lockout: every airlock for 15 s; never at the same time as a flare', () => {
  const { r, sab } = moon(5)
  assert.equal(r.sabotage(sab, 'doors', AIRLOCKS, 20_000), true)
  assert.equal(r.state(sab, 20_000).doors!.endIn, LOCKOUT_MS)
  assert.equal(r.sabotage(sab, 'flare', undefined, 60_000), false, 'not during a lockout')
  r.tick(20_000 + LOCKOUT_MS)
  assert.ok(r.sabotage(sab, 'flare', undefined, 60_000))
  assert.equal(r.sabotage(sab, 'doors', AIRLOCKS, 200_000), false, 'not during a flare')
  const c = game(5)
  assert.equal(c.r.sabotage(c.sab, 'doors', AIRLOCKS, 20_000), false, 'no airlocks in the city')
})

test('breach: kills only the unsuited in that module; patched at its panel; the map lists its sabotages', () => {
  const { r, sab, crew, P } = moon(5)
  const [a, b, c, d] = crew
  assert.equal(r.sabotage(sab, 'breach', 'Hub', 20_000), false, 'not a module that can breach')
  assert.ok(r.sabotage(sab, 'breach', 'Biolab', 20_000))
  assert.deepEqual(r.state(a, 20_000).sabotage, { kind: 'breach', endIn: BREACH_MS, room: 'Biolab' })
  place(r, a, 84, 57)
  place(r, b, 85, 58)
  P(b).suit = true
  place(r, c, 60, 62)
  const panel = M.fixes.findIndex(f => f.kind === 'breach' && f.room === 'Biolab')
  const other = M.fixes.findIndex(f => f.kind === 'breach' && f.room === 'Greenhouse')
  place(r, d, M.fixes[other].x, M.fixes[other].z)
  assert.equal(r.fix(d, other), false, "another module's panel")
  r.tick(20_000 + BREACH_MS)
  assert.deepEqual([a, b, c].map(id => P(id).alive), [false, true, true])
  assert.deepEqual(r.deaths, [{ id: a, cause: 'breach' }])

  const g = moon(5)
  assert.ok(g.r.sabotage(g.sab, 'breach', 'Biolab', 20_000))
  place(g.r, g.crew[0], M.fixes[panel].x, M.fixes[panel].z)
  assert.ok(g.r.fix(g.crew[0], panel))
  assert.equal(g.r.broken, undefined, 'patched')
  const city = game(5)
  for (const k of ['flare', 'breach'] as const) assert.equal(city.r.sabotage(city.sab, k, 'Docks', 20_000), false, `no ${k} in the city`)
})

test('replay: positions only while playing, every kind of event, and nothing until the round is over', () => {
  const { r, sab, crew, P } = moon(5)
  const [a, b] = crew
  r.tick(0)
  place(r, sab, 60, 62)
  place(r, a, 61, 62)
  r.tick(10_000)
  const frames = r.rec!.frames.length
  assert.equal(frames, (10_000 / REPLAY_STEP + 1) * 5)
  r.kill(sab, a, 10_000)
  const v = M.vents.findIndex(v => v.room === 'Hub')
  place(r, sab, M.vents[v].x, M.vents[v].z)
  r.vent(sab, v)
  r.vent(sab, null)
  r.sabotage(sab, 'lights', undefined, 10_000)
  place(r, b, M.fixes[0].x, M.fixes[0].z)
  r.fix(b, 0)
  place(r, b, 61, 62)
  r.callMeeting(b, a, 11_000)
  r.tick(100_000) // the meeting's clock doesn't count
  r.tick(100_000 + DISCUSS_MS)
  for (const id of r.players.keys()) r.vote(id, sab)
  r.tick(200_000)
  assert.equal(r.replay, undefined, 'nothing sent mid-round')
  r.tick(200_000 + RESULT_MS)
  assert.ok(r.checkWin(200_000 + RESULT_MS))
  const rp = r.replay!
  assert.equal(rp.winner, 'crew')
  assert.deepEqual(rp.events.map(e => e.kind), ['kill', 'vent', 'vent', 'sabotage', 'fix', 'meeting', 'eject'])
  assert.equal(rp.frames.length, (11_000 / REPLAY_STEP + 1) * 5, 'the meeting is skipped')
  const i = rp.players.findIndex(p => p.id === a)
  const last = unpack(rp.frames[rp.frames.length - 5 + i])
  assert.ok(last.dead)
  assert.ok(rp.players.find(p => p.id === sab)!.saboteur)
  r.reset()
  assert.ok(r.replay, 'kept for the lobby')
  r.start('p0', 0)
  assert.equal(r.replay, undefined, 'gone with the next round')
})

test('bots: join at the start, marked, count toward the minimum, leave with the round', () => {
  const r = room(4)
  r.join('h', 'Ada', 0)
  r.setSettings('h', { bots: 5 })
  assert.equal(r.start('h', 0), undefined)
  assert.equal(r.players.size, 6)
  assert.ok(r.state('h', 0).players.filter(p => p.bot).length === 5)
  assert.ok(!r.state('h', 0).players.some(p => p.bot && p.name === 'Ada'), 'no clash with a person')
  assert.equal(r.humans, 1)
  r.checkWin()
  r.reset()
  assert.equal(r.players.size, 1)
})

// ---- Team tasks, riddles, visual tasks ---------------------------------------------------------------------------------
import { CODE_LEN, KEY_MS, type DuoView } from '../../shared/types'
import { duos } from '../../shared/maps'
// A moon round where the first duo is set to `kind` between players a and b (a reads the code, b enters it).
function duo(kind: 'key' | 'code', n = 4) {
  const g = moon(n)
  const [sa, sb] = duos(M).find(([x]) => (M.stations[x].game === 'key') === (kind === 'key'))!
  const d = g.r.duos[0]
  for (const [id, i] of [[d.a, d.sa], [d.b, d.sb]] as const) g.P(id).todo.delete(i)
  Object.assign(d, { kind, sa, sb, read: false, wrong: 0, done: false })
  g.P(d.a).todo.add(sa)
  g.P(d.b).todo.add(sb)
  const at = (id: string, i: number) => place(g.r, id, M.stations[i].x, M.stations[i].z)
  const view = (id: string) => g.r.state(id, 0).duo as DuoView
  return { ...g, d, sa, sb, at, view }
}

test('duos: everyone paired (a saboteur always with a crewmate), one half each, never finished as a plain task', () => {
  const { r, sab, P } = moon(7)
  const two = new Set(r.duos.flatMap(d => [d.a, d.b]))
  assert.equal(r.duos.length, 3, '7 players: three pairs, one odd one out')
  for (const d of r.duos) assert.ok(!(r.saboteurs.has(d.a) && r.saboteurs.has(d.b)), 'never two saboteurs together')
  assert.ok(two.has(sab), 'every saboteur has a partner')
  for (const p of r.players.values()) {
    assert.equal(p.todo.size, TASKS_PER_PLAYER)
    const d = r.duoOf(p.id)
    assert.equal(!!d, two.has(p.id))
    if (!d) continue
    const mine = d.a === p.id ? d.sa : d.sb
    assert.ok(p.todo.has(mine))
    Object.assign(p, { x: M.stations[mine].x, z: M.stations[mine].z })
    assert.equal(r.task(p.id, mine), false, 'a duo half is done together, not alone')
  }
})

test('duo keys: both held at once for KEY_MS by players at them; letting go or walking off resets; it counts for the crew', () => {
  const { r, d, sa, sb, at, view, P } = duo('key')
  at(d.a, sa)
  at(d.b, sb)
  assert.equal(r.hold(d.a, sb, 0), false, "not your partner's key")
  assert.ok(r.hold(d.a, sa, 0))
  assert.equal(view(d.b).held, true, 'the partner sees it held')
  assert.equal(r.tick(KEY_MS * 2), false, 'one key alone does nothing')
  assert.ok(r.hold(d.b, sb, 5000))
  assert.equal(r.tick(5000 + KEY_MS - 1), false)
  assert.ok(r.hold(d.b, null, 5000 + KEY_MS - 1), 'let go just before')
  assert.ok(r.hold(d.b, sb, 8000))
  place(r, d.b, M.spawn.x, M.spawn.z)
  assert.equal(r.tick(8000 + KEY_MS), false, 'walked off holding it')
  at(d.b, sb)
  assert.ok(r.hold(d.b, sb, 9000))
  const bar = r.taskBar()
  assert.ok(r.tick(9000 + KEY_MS))
  assert.ok(d.done && !P(d.a).todo.has(sa) && !P(d.b).todo.has(sb) && !r.keys.size)
  assert.equal(r.duoOf(d.a), undefined)
  const crew = [d.a, d.b].filter(id => !r.saboteurs.has(id)).length
  assert.equal(r.taskBar(), bar + crew / (3 * TASKS_PER_PLAYER), "each crewmate's half counts, a saboteur's never")
})

test('duo code: the keypad waits for the reader; only the reader sees it; a wrong code shows on both; the right one does both', () => {
  const { r, d, sa, sb, at, view, P } = duo('code')
  at(d.a, sa)
  at(d.b, sb)
  const right = d.code
  assert.equal(right.length, CODE_LEN)
  assert.equal(r.enter(d.b, sb, right, 0), false, 'nothing to enter: the reader has not read it')
  assert.equal(view(d.a).code, undefined)
  assert.ok(r.read(d.a, sa))
  assert.equal(r.read(d.a, sa), false, 'once is enough')
  assert.deepEqual(view(d.a).code, right, 'the reader sees it')
  assert.equal(view(d.b).code, undefined, 'the keypad never shows it')
  assert.equal(view(d.b).read, true)
  const wrong = right.map(c => (c % 9) + 1)
  assert.ok(r.enter(d.b, sb, wrong, 10_000))
  assert.equal(view(d.a).wrong, 1, 'the reader sees it went in wrong')
  assert.equal(r.enter(d.b, sb, right, 10_500), false, 'no guessing: a pause between tries')
  assert.equal(r.enter(d.b, sb, ['x'], 12_000), false, 'garbage')
  assert.ok(r.enter(d.b, sb, right, 12_000))
  assert.ok(d.done && !P(d.a).todo.has(sa) && !P(d.b).todo.has(sb))
})

test('duo code: a partner who has gone (left, or known dead) leaves the other to finish it alone', () => {
  const g = duo('code')
  g.at(g.d.a, g.sa)
  g.at(g.d.b, g.sb)
  Object.assign(g.P(g.d.a), { alive: false })
  assert.equal(g.view(g.d.b).solo, undefined, 'dead but not found: nobody knows')
  Object.assign(g.P(g.d.a), { revealed: true })
  assert.equal(g.view(g.d.b).solo, true)
  assert.deepEqual(g.view(g.d.b).code, g.d.code, 'the keypad shows the code now')
  assert.ok(g.r.enter(g.d.b, g.sb, g.d.code, 0))
  assert.ok(g.d.done)
  // the reader alone: reading it is enough once the keypad's player has left
  const h = duo('code')
  h.at(h.d.a, h.sa)
  h.r.leave(h.d.b)
  assert.ok(h.r.read(h.d.a, h.sa))
  assert.ok(h.d.done)
  // keys: a partner gone counts as holding
  const k = duo('key')
  k.at(k.d.a, k.sa)
  k.r.leave(k.d.b)
  assert.ok(k.r.hold(k.d.a, k.sa, 0))
  assert.ok(k.r.tick(KEY_MS))
})

test('pager: to your duo partner only; the living only; not with comms down; not too fast', () => {
  const { r, d, P } = duo('code')
  const sent = r.page(d.a, '  4  7 1 9 ', 0)
  assert.deepEqual(sent, { to: d.b, text: '4 7 1 9' })
  assert.equal(P(d.b).inbox, '4 7 1 9')
  assert.equal(r.page(d.a, 'again', 100), 'Too fast')
  assert.equal(typeof r.page(d.a, 'x'.repeat(200), 5000), 'object')
  assert.equal(P(d.b).inbox!.length, 60)
  const loner = [...r.players.keys()].find(id => !r.duoOf(id))
  if (loner) assert.equal(r.page(loner, 'hi', 9000), 'No partner to page')
  r.broken = { kind: 'comms', endAt: Infinity }
  assert.equal(r.page(d.b, 'hi', 9000), 'No signal: comms are down')
  r.broken = undefined
  P(d.b).alive = false
  assert.equal(r.page(d.b, 'it was them', 9000), 'No signal', 'a ghost cannot tell')
})

test('riddle: read at its station, about another room; its cache is in that room; finished there, not at the station', () => {
  const { r, crew, P } = moon(4)
  const i = M.stations.findIndex(s => s.game === 'riddle')
  const c = P(crew[0])
  c.todo.add(i)
  place(r, c.id, M.spawn.x, M.spawn.z)
  assert.equal(r.read(c.id, i), false, 'too far')
  place(r, c.id, M.stations[i].x, M.stations[i].z)
  assert.equal(r.task(c.id, i), false, 'not at the station')
  assert.ok(r.read(c.id, i))
  const h = c.hunt!
  const answer = M.riddles.find(x => x.text === h.riddle)!
  assert.notEqual(answer.room, M.stations[i].room)
  assert.equal(grid(M).at(Math.floor(h.x), Math.floor(h.z))!.name, answer.room, 'the cache is in the room the riddle names')
  assert.deepEqual(r.state(c.id, 0).hunt, h)
  assert.equal(r.state(crew[1], 0).hunt, undefined, 'nobody else knows')
  assert.equal(r.read(c.id, i), false, 'one riddle at a time')
  assert.equal(r.task(c.id, i), false, 'still at the station')
  place(r, c.id, h.x, h.z)
  assert.ok(r.task(c.id, i))
  assert.ok(!c.todo.has(i) && !c.hunt)
})

test('visual tasks: seen by everyone when a living crewmate does one; never when a saboteur fakes it, or a ghost does it', () => {
  const { r, sab, crew, P } = moon(4)
  const i = M.stations.findIndex(s => s.visual === 'scan')
  for (const id of [sab, ...crew.slice(0, 2)]) P(id).todo.add(i), place(r, id, M.stations[i].x, M.stations[i].z)
  assert.ok(r.task(sab, i))
  assert.deepEqual(r.fxs, [], "a saboteur's fake shows nothing")
  assert.ok(r.task(crew[0], i))
  assert.deepEqual(r.fxs, [{ station: i, by: crew[0] }])
  P(crew[1]).alive = false
  assert.ok(r.task(crew[1], i))
  assert.equal(r.fxs.length, 1, 'ghosts are unseen')
})

test('sheriff: one shot in kill range; a saboteur dies, a crewmate costs the sheriff their life', () => {
  for (const hit of [true, false]) {
    const { r, sab, crew } = game(5, ['sheriff', 'medic'])
    const P = (id: string) => r.players.get(id)!
    const sheriff = crew.find(id => P(id).role === 'sheriff')!
    const other = crew.find(id => !P(id).role)!
    assert.ok(sheriff && crew.some(id => P(id).role === 'medic'), 'a sheriff and a medic, both crew')
    assert.equal(r.state(sheriff, 0).players.find(p => p.id === sheriff)!.role, 'sheriff')
    assert.ok(!r.state(sab, 0).players.some(p => p.role), 'nobody else learns the roles')
    Object.assign(P(sheriff), { x: 10, z: 10 })
    Object.assign(P(other), { x: 11, z: 10 })
    Object.assign(P(sab), { x: 10, z: 11 })
    const target = hit ? sab : other
    assert.equal(r.shoot(other, sab, 20_000), 'Not a sheriff with a shot')
    assert.equal(r.shoot(sheriff, target, 5000), 'Not ready')
    assert.equal(r.shoot(sheriff, target, 20_000), undefined)
    assert.deepEqual([P(sab).alive, P(other).alive, P(sheriff).alive], hit ? [false, true, true] : [true, true, false])
    assert.deepEqual(r.deaths, [hit ? { id: sab, cause: 'shot', by: sheriff } : { id: sheriff, cause: 'misfire', by: other }])
    assert.equal(r.shoot(sheriff, other, 30_000), 'Not a sheriff with a shot', 'one shot')
    if (!hit) continue
    assert.ok(r.checkWin(20_000))
    assert.equal(r.winner, 'crew')
    const rp = r.replay!
    assert.equal(rp.players.find(p => p.id === sheriff)!.role, 'sheriff')
    assert.equal(rp.players.find(p => p.id === other)!.tasks, 0)
    assert.equal(rp.players.find(p => p.id === sab)!.tasks, undefined, "a saboteur's tasks are fake")
    assert.deepEqual(rp.events.map(e => [e.kind, e.what]), [['shoot', 'hit']])
  }
})

test('medic: a shield stops one kill (the kill is spent) and all three hear of it; a new one after each meeting', () => {
  const { r, sab, crew } = game(5, ['medic'])
  const P = (id: string) => r.players.get(id)!
  const medic = crew.find(id => P(id).role === 'medic')!
  const target = crew.find(id => !P(id).role)!
  Object.assign(P(medic), { x: 10, z: 10 })
  Object.assign(P(target), { x: 11, z: 10 })
  Object.assign(P(sab), { x: 10, z: 11 })
  assert.equal(r.protect(medic, medic, 20_000), false, 'not yourself')
  assert.equal(r.protect(target, medic, 20_000), false, 'the medic only')
  assert.ok(r.protect(medic, target, 20_000))
  assert.equal(r.protect(medic, sab, 20_000), false, 'one at a time')
  assert.equal(r.state(medic, 20_000).shield, target)
  assert.equal(r.kill(sab, target, 20_000), 'Shielded')
  assert.ok(P(target).alive)
  assert.deepEqual(r.notes.map(([to]) => to), [target, medic, sab])
  assert.equal(r.state(medic, 20_000).shield, '', 'spent')
  assert.equal(r.kill(sab, target, 21_000), 'Kill not ready', 'the kill is spent too')
  assert.equal(r.kill(sab, target, 20_000 + KILL_COOLDOWN), undefined, 'no shield left')
  Object.assign(P(medic), SPAWN)
  r.callMeeting(medic, null, 50_000)
  assert.equal(r.state(medic, 50_000).shield, undefined, 'ready again')
})

test('disguise: a saboteur looks like someone else to everyone else for a while, and not past a meeting', () => {
  const { r, sab, crew } = game(5)
  const [a, b] = crew
  const P = (id: string) => r.players.get(id)!
  const seen = (by: string) => r.state(by, 0).players.find(p => p.id === sab)!
  assert.equal(r.sabotage(sab, 'disguise', a, 5000), false, "a sabotage's cooldown")
  assert.equal(r.sabotage(a, 'disguise', b, 20_000), false, 'crew cannot')
  assert.equal(r.sabotage(sab, 'disguise', sab, 20_000), false, 'not as yourself')
  assert.ok(r.sabotage(sab, 'disguise', a, 20_000))
  assert.deepEqual([seen(b).name, seen(b).color], [P(a).name, P(a).color])
  assert.equal(seen(sab).name, P(sab).name, 'you know who you are')
  assert.deepEqual(r.state(sab, 21_000).disguise, { as: a, endIn: DISGUISE_MS - 1000 })
  assert.equal(r.tick(20_000 + DISGUISE_MS - 1), false)
  assert.ok(r.tick(20_000 + DISGUISE_MS))
  assert.equal(seen(b).name, P(sab).name, 'worn off')
  assert.ok(r.sabotage(sab, 'disguise', a, 20_000 + SAB_COOLDOWN))
  Object.assign(P(b), SPAWN)
  r.callMeeting(b, null, 20_000 + SAB_COOLDOWN)
  assert.equal(seen(b).name, P(sab).name, 'off at a meeting')
})

test('flood: Hollowmere only; both sluices opened (anyone, one at a time) in time, or the saboteurs win', () => {
  const g = game(5)
  assert.equal(g.r.sabotage(g.sab, 'flood', undefined, 20_000), false, 'not on a map without sluices')
  assert.ok(g.r.sabotage(g.sab, 'lights', undefined, 20_000), 'but ready to sabotage')
  const r = room(1)
  for (let i = 0; i < 5; i++) r.join(`p${i}`, `P${i}`, 0)
  r.setMap('p0', 'town')
  r.setSettings('p0', { idle: 0 })
  r.start('p0', 0)
  const sab = [...r.saboteurs][0]
  const a = [...r.players.keys()].find(id => id !== sab)!
  const fixes = MAPS.town.fixes
  const [s1, s2] = fixes.flatMap((f, i) => (f.kind === 'flood' ? [i] : []))
  const at = (i: number) => Object.assign(r.players.get(a)!, { x: fixes[i].x, z: fixes[i].z })
  assert.ok(r.sabotage(sab, 'flood', undefined, 20_000))
  assert.deepEqual(r.state(a, 20_000).sabotage, { kind: 'flood', endIn: MELTDOWN_MS, done: [] })
  assert.equal(r.fix(a, s1), false, 'not standing at it')
  at(s1)
  assert.ok(r.fix(a, s1))
  assert.equal(r.fix(a, s1), false, 'already open')
  assert.deepEqual(r.state(a, 20_000).sabotage!.done, [s1])
  at(s2)
  assert.ok(r.fix(a, s2))
  assert.equal(r.broken, undefined, 'both open: the valley is safe')
  assert.ok(r.sabotage(sab, 'flood', undefined, 100_000))
  at(s1)
  r.fix(a, s1)
  assert.equal(r.tick(100_000 + MELTDOWN_MS - 1), false)
  assert.ok(r.tick(100_000 + MELTDOWN_MS))
  assert.ok(r.checkWin(100_000 + MELTDOWN_MS))
  assert.equal(r.winner, 'saboteurs')
})

test('detective: a fresh body gives 2 names (3 from 8 players), the killer\'s look among them; once between meetings', () => {
  for (const [n, names] of [[5, 2], [8, 3]]) {
    const { r, sab, crew } = game(n, ['detective'])
    const P = (id: string) => r.players.get(id)!
    const det = crew.find(id => P(id).role === 'detective')!
    const [a, b] = crew.filter(id => !P(id).role)
    for (const id of r.players.keys()) Object.assign(P(id), { x: 10, z: 10 })
    r.kill(sab, a, 20_000)
    assert.equal(r.examine(b, a, 20_000), false, 'the detective only')
    assert.ok(r.examine(det, a, 20_000 + TRAIL_MS))
    const clue = r.state(det, 0).clue!
    assert.equal(clue.length, names)
    assert.ok(clue.includes(P(sab).name) && !clue.includes(P(det).name) && !clue.includes(P(a).name), 'the killer, never you or the body')
    assert.equal(r.notes.at(-1)![1], 'CLUE')
    assert.equal(r.examine(det, a, 20_000 + TRAIL_MS), false, 'once between meetings')
    Object.assign(P(det), SPAWN)
    r.callMeeting(det, null, 60_000)
    assert.equal(r.state(det, 0).examined, undefined, 'a fresh reading after the meeting')
  }
})

test('detective: a cold body reads nothing (and keeps the reading); a disguise fools it', () => {
  const { r, sab, crew } = game(5, ['detective'])
  const P = (id: string) => r.players.get(id)!
  const det = crew.find(id => P(id).role === 'detective')!
  const [a, b, c] = crew.filter(id => id !== det)
  for (const id of r.players.keys()) Object.assign(P(id), { x: 10, z: 10 })
  r.kill(sab, a, 20_000)
  assert.equal(r.examine(det, a, 20_001 + TRAIL_MS), false)
  assert.equal(r.notes.at(-1)![1], 'COLD TRAIL')
  assert.ok(!r.state(det, 0).examined, 'not used up')
  r.sabotage(sab, 'disguise', b, 20_000 + KILL_COOLDOWN)
  r.kill(sab, c, 20_000 + KILL_COOLDOWN)
  assert.ok(r.examine(det, c, 20_000 + KILL_COOLDOWN))
  assert.ok(r.state(det, 0).clue!.includes(P(b).name), 'whose look the killer wore')
})

test('medic: on guard a while, a kill on them fails and they learn who tried; then a cooldown', () => {
  const { r, sab, crew } = game(5, ['medic'])
  const P = (id: string) => r.players.get(id)!
  const medic = crew.find(id => P(id).role === 'medic')!
  for (const id of r.players.keys()) Object.assign(P(id), { x: 10, z: 10 })
  assert.equal(r.guard(medic, 5000), false, 'not before the first kill would be ready')
  assert.equal(r.guard(crew.find(id => id !== medic)!, 20_000), false, 'the medic only')
  assert.ok(r.guard(medic, 20_000))
  assert.equal(r.state(medic, 21_000).guardIn, GUARD_MS - 1000)
  assert.equal(r.kill(sab, medic, 21_000), 'Shielded')
  assert.ok(P(medic).alive)
  assert.deepEqual(r.state(medic, 21_000).clue, [P(sab).name], 'they saw who')
  assert.deepEqual(r.notes.map(([to, title]) => [to, title]), [[medic, 'ATTACKED'], [sab, 'BLOCKED']])
  assert.equal(r.guard(medic, 20_000 + GUARD_MS), false, 'cooling down')
  assert.ok(r.guard(medic, 20_000 + GUARD_MS + GUARD_COOLDOWN))
  assert.equal(r.kill(sab, medic, 20_000 + GUARD_MS * 2 + GUARD_COOLDOWN), undefined, 'run out: no guard')
})

test('jester: from JESTER_FROM players, fake tasks, and wins alone when voted out', () => {
  assert.ok(![...game(JESTER_FROM - 1).r.players.values()].some(p => p.role === 'jester'))
  const { r, sab, crew } = game(JESTER_FROM, ['jester'])
  const P = (id: string) => r.players.get(id)!
  const jester = crew.find(id => P(id).role === 'jester')!
  assert.ok(jester)
  for (const id of crew) if (id !== jester) P(id).todo.clear()
  assert.equal(r.taskBar(), 1, "the jester's tasks don't count")
  r.players.get(crew.find(id => id !== jester)!)!.todo.add(0) // the round goes on
  Object.assign(P(sab), SPAWN)
  r.callMeeting(sab, null, 20_000)
  r.tick(20_000 + DISCUSS_MS)
  for (const id of r.players.keys()) r.vote(id, jester)
  r.tick(20_000 + DISCUSS_MS)
  assert.equal(r.state(sab, 0).meeting!.jester, true)
  assert.ok(r.tick(20_000 + DISCUSS_MS + RESULT_MS))
  assert.ok(r.checkWin(20_000 + DISCUSS_MS + RESULT_MS))
  assert.equal(r.winner, 'jester')
})

test('draw: only human players are picked as saboteurs, and the same player rarely twice in a row', () => {
  const r = new Room('ABCD', 1)
  for (let i = 0; i < 3; i++) r.join(`p${i}`, `P${i}`, 0)
  r.setSettings('p0', { bots: 3 })
  let last = '', again = 0, bots = 0
  for (let i = 0; i < 300; i++) {
    r.start('p0', 0)
    const [s] = r.saboteurs
    if (s === last) again++
    if (s.startsWith('bot:')) bots++
    last = s
    r.phase = 'over'
    r.reset()
  }
  assert.equal(bots, 0, 'bots are never saboteurs')
  assert.ok(again < 300 / 10, `${again} repeats in 300 rounds (flat odds: ~100)`)
})

test('roles: always one crewmate with none', () => {
  for (const n of [3, 4, 5, 6, 10]) {
    const { r, crew } = game(n)
    assert.ok(crew.some(id => !r.players.get(id)!.role), `${n} players`)
  }
})

test('hacker: each task banks time on the cameras; watch it from anywhere, stop and keep the rest', () => {
  const { r, sab, crew } = game(5, ['hacker'])
  const P = (id: string) => r.players.get(id)!
  const h = crew.find(id => P(id).role === 'hacker')!
  const [a, b] = [...P(h).todo].filter(i => !STATIONS[i].game.match(/key|readout|keypad|riddle/))
  assert.equal(r.hack(h, true, 20_000), false, 'nothing banked')
  for (const i of [a, b]) Object.assign(P(h), { x: STATIONS[i].x, z: STATIONS[i].z }), assert.ok(r.task(h, i))
  assert.equal(r.state(h, 20_000).hack, HACK_MS * 2, 'stacked')
  assert.ok(r.hack(h, true, 20_000))
  assert.equal(r.state(h, 25_000).hackIn, HACK_MS * 2 - 5000)
  assert.ok(r.hack(h, false, 25_000))
  assert.equal(r.state(h, 25_000).hack, HACK_MS * 2 - 5000, 'the rest kept')
  assert.ok(r.hack(h, true, 30_000))
  assert.ok(r.tick(30_000 + HACK_MS * 2 - 5000), 'runs out')
  assert.deepEqual([r.state(h, 0).hack, r.state(h, 0).hackIn], [0, undefined])
  assert.equal(r.hack(sab, true, 30_000), false, 'the hacker only')
})

test('idle saboteur: no kill a while after it is ready, warned, then everyone is shown where they stood', () => {
  const { r, sab, crew } = game(5, [])
  const P = (id: string) => r.players.get(id)!
  const limit = DEFAULTS.idle * 1000 + WARN_MS // after the kill's ready: 10 s in, then the cooldown after each
  for (const id of r.players.keys()) Object.assign(P(id), { x: 12, z: 13 })
  assert.equal(r.state(sab, 10_000).exposeIn, limit)
  assert.equal(r.state(crew[0], 10_000).exposeIn, undefined, 'the saboteur only')
  assert.ok(r.sabotage(sab, 'lights', undefined, 30_000))
  assert.equal(r.kill(sab, crew[1], 30_000), undefined)
  const next = 30_000 + KILL_COOLDOWN + limit
  r.tick(10_000 + limit)
  assert.equal(r.pings.length, 0, 'the kill wound it back (a sabotage alone would not have)')
  r.tick(next)
  assert.deepEqual(r.state(crew[0], next).pings, [{ x: 12, z: 13 }], 'shown to everyone')
  assert.equal(r.notes.at(-1)![1], 'EXPOSED')
  Object.assign(P(sab), { x: 20, z: 13 })
  assert.equal(r.tick(next + 100), false, 'a few times a second, not every tick')
  assert.ok(r.tick(next + 250))
  assert.deepEqual(r.state(crew[0], 0).pings, [{ x: 20, z: 13 }], 'followed, live')
  Object.assign(P(sab), { x: 25, z: 13 })
  r.tick(next + LIVE_MS)
  Object.assign(P(sab), { x: 30, z: 13 })
  r.tick(next + LIVE_MS + 1000)
  assert.deepEqual(r.state(crew[0], 0).pings, [{ x: 25, z: 13 }], 'then frozen where they were last')
  r.tick(next + LIVE_MS + PING_MS - 1)
  assert.ok(r.pings.length)
  r.tick(next + LIVE_MS + PING_MS)
  assert.equal(r.state(crew[0], 0).pings, undefined, 'and gone again')
})

test('emergency cooldown and per-player meeting limit', () => {
  const r = room(3)
  const ids = ['a', 'b', 'c', 'd']
  ids.forEach(id => r.join(id, id, 0))
  r.setSettings('a', { meetings: 2, emergencyCooldown: 15 })
  r.start('a', 0)
  for (const id of ids) Object.assign(r.players.get(id)!, SPAWN)
  assert.equal(r.callMeeting('a', null, 5_000), 'Emergency cooldown')
  assert.equal(r.state('a', 5_000).meetingIn, 10_000)
  assert.equal(r.state('a', 5_000).buttons, 2)
  assert.equal(r.callMeeting('a', null, 15_000), undefined)
  assert.equal(r.state('a', 15_000).buttons, 1)
  r.tick(15_000 + DISCUSS_MS)
  for (const id of ids) r.vote(id, null)
  r.tick(15_000 + DISCUSS_MS)
  const back = 15_000 + DISCUSS_MS + RESULT_MS
  r.tick(back)
  assert.equal(r.phase, 'playing')
  assert.equal(r.callMeeting('a', null, back + 5_000), 'Emergency cooldown')
  assert.equal(r.callMeeting('a', null, back + 15_000), undefined)
  assert.equal(r.state('a', back + 15_000).buttons, 0)
  assert.equal(r.state('a', back + 15_000).button, false)
})

test('public room: defaults to public, host can toggle visibility and state reflects it', () => {
  const r = room(3)
  r.join('a', 'Alice', 0)
  r.join('b', 'Bob', 0)
  assert.equal(r.state('a', 0).public, true)
  assert.equal(r.setPublic('b', false), false, 'non-host cannot make private')
  assert.equal(r.setPublic('a', false), true)
  assert.equal(r.setPublic('a', false), false, 'no-op when already private')
  assert.equal(r.state('b', 0).public, undefined)
  assert.equal(r.setPublic('a', true), true)
  assert.equal(r.state('a', 0).public, true)
})
