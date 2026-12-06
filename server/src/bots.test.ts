import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MAPS, type MapId } from '../../shared/maps'
import { DEFAULTS } from '../../shared/types'
import { stepBots } from './bots'
import { Room } from './game'

const TICK = 50 // ms, as the server runs them
// A round of one idle person ('h') and n bots on a map; `sab` picks who the saboteur is ('h', a bot, or leave it to chance).
function round(map: MapId, n: number, sab?: 'h' | 'bot') {
  const r = new Room('ABCD', 1)
  r.join('h', 'Person', 0)
  r.setMap('h', map)
  r.setSettings('h', { bots: n })
  r.start('h', 0)
  if (sab) r.saboteurs = new Set([sab === 'h' ? 'h' : 'bot:0'])
  for (const p of r.players.values()) p.killAt = 10_000
  return r
}
// The server's loop: bots, then the room's clock, then the win check.
function run(r: Room, from: number, until: (now: number) => boolean, limit = 40 * 60_000) {
  let now = from
  for (; now < from + limit && !until(now); now += TICK) {
    stepBots(r, now)
    r.tick(now)
    r.checkWin(now)
  }
  return now
}

for (const map of Object.keys(MAPS) as MapId[])
  test(`bots on ${map}: crew bots finish every task they can (the person is an idle saboteur)`, () => {
    const r = round(map, 3, 'h')
    // An idle partner never does their half of a team task: that one's stuck (it's how the crew would know).
    const d = r.duoOf('h')
    const stuck = d && (d.a === 'h' ? `${d.b}:${d.sb}` : `${d.a}:${d.sa}`)
    const left = () => [...r.players.values()].filter(p => p.id !== 'h').flatMap(p => [...p.todo].map(i => `${p.id}:${i}`))
    run(r, 0, () => r.phase !== 'playing' || left().every(t => t === stuck))
    if (!stuck) assert.equal(r.winner, 'crew')
    assert.deepEqual(left(), stuck ? [stuck] : [])
    assert.ok(r.duos.filter(x => x !== d).every(x => x.done), 'every other duo got done: keys turned together, codes paged and entered')
  })

test('bots: a saboteur bot never kills in front of a witness', () => {
  const r = round('cyberpunk', 1, 'bot')
  const bot = r.players.get('bot:0')!
  const { x, z } = MAPS.cyberpunk.spawn
  const witness = { id: 'w', name: 'W', color: 9, skin: 0, x: x + 3, z, past: [], yaw: 0, budget: 0, t: 0, alive: true, todo: new Set<number>(), killAt: 0, revealed: false, button: true, chatAt: 0, voice: false, cam: false, air: 0, suit: false, dealt: 0, pageAt: -Infinity, enterAt: -Infinity, dry: 0, plain: 0 }
  r.players.set('w', witness)
  Object.assign(r.players.get('h')!, { x: x + 1, z })
  Object.assign(bot, { x: x + 1.5, z, killAt: 0 })
  let now = run(r, 20_000, () => false, 5000)
  assert.ok(r.players.get('h')!.alive && witness.alive, 'not with someone watching')
  Object.assign(witness, { x: 8, z: 50 }) // away up in Security, out of sight
  now = run(r, now, () => !r.players.get('h')!.alive, 10_000)
  assert.equal(r.players.get('h')!.alive, false, 'alone: the kill')
  assert.ok(r.bodies.some(b => b.id === 'h'))
})

test('bots: every living bot votes (or skips) before the vote closes', () => {
  const r = round('jungle', 5)
  Object.assign(r.players.get('h')!, MAPS.jungle.spawn)
  assert.equal(r.callMeeting('h', null, 25_000), undefined)
  const voteAt = 25_000 + DEFAULTS.discuss * 1000
  run(r, 25_000, now => now >= voteAt + DEFAULTS.vote * 1000 - TICK || r.meeting?.stage === 'result')
  const votes = r.meeting!.votes
  for (const p of r.players.values()) if (p.bot && p.alive) assert.ok(votes.has(p.id), `${p.name} voted`)
})

for (const map of Object.keys(MAPS) as MapId[])
  test(`bots on ${map}: one person and five bots play a round to a result`, () => {
    const r = round(map, 5)
    run(r, 0, () => r.phase === 'over')
    assert.equal(r.phase, 'over')
    assert.ok(r.winner)
  })
