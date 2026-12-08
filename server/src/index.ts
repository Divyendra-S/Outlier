import { readFileSync, writeFile } from 'node:fs'
import { createServer } from 'node:http'
import { Server } from 'socket.io'
import { MAX_PLAYERS, MIN_PLAYERS, OVER_MS, TICK_HZ, type ClientToServer, type IceServer, type PublicRoom, type ServerToClient } from '../../shared/types'
import { stepBots, warm } from './bots'
import { Room } from './game'

const DEV = process.env.NODE_ENV !== 'production'
const PORT = Number(process.env.PORT) || (DEV ? 5173 : 3000)
const MIN = Number(process.env.MIN_PLAYERS) || MIN_PLAYERS
const http = createServer()

if (DEV) {
  // Dev: Vite runs inside this process, so one command and one port serve both.
  // allowedHosts: friends play through `cloudflared tunnel --url http://localhost:5173` (a random *.trycloudflare.com address).
  const { createServer: createVite } = await import('vite')
  const vite = await createVite({ root: 'client', server: { middlewareMode: true, hmr: { server: http }, allowedHosts: ['.trycloudflare.com'] } })
  http.on('request', vite.middlewares) // must be registered before socket.io wraps the request listeners
} else {
  http.on('request', (req, res) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'content-type': 'text/plain' })
      res.end('ok')
      return
    }
    res.writeHead(404, { 'content-type': 'text/plain' })
    res.end('Not found')
  })
}

const origins = process.env.CLIENT_ORIGIN?.split(',').map(s => s.trim()).filter(Boolean)
const io = new Server<ClientToServer, ServerToClient>(http, {
  cors: origins?.length ? { origin: origins.length === 1 && origins[0] === '*' ? '*' : origins } : undefined,
})
const rooms = new Map<string, Room>()
const STATS_FILE = new URL('../../.stats.json', import.meta.url)
let totalRooms = (() => {
  try {
    return Math.max(0, Number(JSON.parse(readFileSync(STATS_FILE, 'utf8')).rooms) || 0)
  } catch {
    return 0
  }
})()
const bumpRooms = () => {
  totalRooms++
  writeFile(STATS_FILE, JSON.stringify({ rooms: totalRooms }), () => {})
  io.emit('stats', { games: totalRooms })
}
// Voice relay (Cloudflare TURN), for players whose networks can't reach each other directly (mobile data, CGNAT):
// without it some pairs never hear each other. Its key is in .turn.json (the deploy writes it from GitHub secrets),
// never in the browser: we fetch a login good for a day, share it for half of that, and hand it to each player.
const TURN = (() => {
  try {
    return JSON.parse(readFileSync(new URL('../../.turn.json', import.meta.url), 'utf8')) as { key: string; token: string }
  } catch {
    return undefined
  }
})()
let turn: Promise<IceServer[]> | undefined
let turnAt = 0
const iceServers = () => {
  if (!TURN?.key || !TURN.token) return Promise.resolve([])
  if (!turn || Date.now() - turnAt > 12 * 3600_000) {
    turnAt = Date.now()
    turn = fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${TURN.key}/credentials/generate-ice-servers`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${TURN.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: 86_400 }),
    }).then(async res => {
      if (!res.ok) throw new Error(`Cloudflare TURN: ${res.status} ${await res.text()}`)
      const servers = [(await res.json()).iceServers].flat() as IceServer[]
      // Port 53 (DNS) stalls in browsers: Cloudflare says leave it out.
      return servers.map(s => ({ ...s, urls: [s.urls].flat().filter(u => !/:53(\?|$)/.test(u)) }))
    })
    turn.catch(e => (console.warn(String(e)), (turn = undefined))) // try again on the next connection
  }
  return turn
}
// ms a dropped player keeps their seat: a page refresh, a wifi blip or a phone put away for a minute (another app, the
// screen locked) rejoins as the same player
const GRACE = 90_000
// Secret per-tab token -> seat. Not the player id: ids are sent to everyone, so they can't be what proves who you are.
const seats = new Map<string, { room: Room; id: string; drop?: ReturnType<typeof setTimeout> }>()
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ' // no I/O, easy to read out loud
const newCode = () => {
  let code
  do code = Array.from({ length: 4 }, () => LETTERS[(Math.random() * LETTERS.length) | 0]).join('')
  while (rooms.has(code))
  return code
}

const publicRooms = (): PublicRoom[] =>
  [...rooms.values()]
    .filter(r => r.isPublic && r.phase === 'lobby' && r.players.size < MAX_PLAYERS && r.humans > 0)
    .map(r => ({
      code: r.code,
      host: r.players.get(r.hostId)?.name ?? 'Host',
      map: r.map,
      players: r.players.size,
      max: MAX_PLAYERS,
    }))
let lastRoomsJson = '[]'
const broadcastRooms = () => {
  const list = publicRooms()
  const json = JSON.stringify(list)
  if (json === lastRoomsJson) return
  lastRoomsJson = json
  io.emit('rooms', list)
}

// Each player gets their own view: roles and deaths are hidden information. Bots have no socket.
const sync = (r: Room) => {
  for (const p of r.players.values()) if (!p.bot) io.to(p.id).emit('room', r.state(p.id, Date.now()))
  broadcastRooms()
}
const snapBack = (r: Room, id: string) => {
  const p = r.placed(id, Date.now())
  if (p) io.to(id).emit('teleport', p.x, p.z)
}
const snapAll = (r: Room) => {
  for (const id of r.players.keys()) snapBack(r, id)
}
// After anything that can end the round (call before sync, so the result goes out with it). Game over: everyone gets
// the replay, and goes back to the lobby when the host says so (or after OVER_MS).
const overs = new Map<Room, ReturnType<typeof setTimeout>>()
const toLobby = (r: Room) => {
  clearTimeout(overs.get(r))
  overs.delete(r)
  if (r.phase !== 'over') return
  r.reset()
  io.to(r.code).emit('prints', [], 0)
  sync(r)
  snapAll(r)
}
const checkWin = (r: Room) => {
  if (!r.checkWin(Date.now())) return
  r.overAt = Date.now() + OVER_MS
  overs.set(r, setTimeout(() => toLobby(r), OVER_MS))
  if (r.replay) io.to(r.code).emit('replay', r.replay)
}
// Flare, breach and the sheriff's victims: told they're dead, like a kill. And a word for one player (the medic's shield).
const deaths = (r: Room) => {
  for (const d of r.deaths.splice(0)) io.to(d.id).emit('killed', d.by ?? '', d.cause)
  for (const [to, title, text] of r.notes.splice(0)) io.to(to).emit('note', title, text)
}
// Visual tasks the crew just finished: everyone in the room sees them happen.
const visuals = (r: Room) => {
  for (const f of r.fxs.splice(0)) io.to(r.code).emit('fx', f.station, f.by)
}

io.on('connection', socket => {
  const token = String(socket.handshake.auth?.token ?? '').slice(0, 64)
  let room: Room | undefined
  let me = socket.id // player id; a reconnect takes over the old one
  iceServers().then(s => s.length && socket.emit('ice', s), () => {})
  const seat = token ? seats.get(token) : undefined
  // ponytail: a duplicated tab copies the token, so two tabs drive one player; fine for friends
  if (seat) {
    clearTimeout(seat.drop)
    ;({ room, id: me } = seat)
    socket.join(me) // io.to(me) reaches this socket now
    socket.join(room.code)
    sync(room)
    snapBack(room, me)
    socket.emit('prints', room.prints, room.dropped)
    if (room.replay && room.phase !== 'playing' && room.phase !== 'meeting') socket.emit('replay', room.replay)
  } else socket.emit('lost')
  socket.emit('rooms', publicRooms())
  socket.emit('stats', { games: totalRooms })

  // Everything below is untrusted client input: check types before use.
  socket.on('join', (code, name, ack) => {
    if (typeof ack !== 'function' || room) return
    const r = code === null ? new Room(newCode(), MIN) : rooms.get(String(code).toUpperCase())
    if (!r) return ack('No room with that code')
    const err = r.join(me, String(name ?? ''), Date.now())
    if (err) return ack(err)
    rooms.set(r.code, r)
    if (code === null) bumpRooms()
    if (token) seats.set(token, { room: r, id: me })
    room = r
    socket.join(r.code)
    ack()
    sync(r)
    snapBack(r, me)
  })

  socket.on('color', color => {
    if (!room) return
    room.setColor(me, color)
    sync(room)
  })

  socket.on('skin', skin => {
    if (!room) return
    room.setSkin(me, skin)
    sync(room)
  })

  socket.on('settings', s => {
    if (room?.setSettings(me, s)) sync(room)
  })

  socket.on('public', on => {
    if (room?.setPublic(me, on)) sync(room)
  })

  socket.on('voice', on => {
    const p = room?.players.get(me)
    if (!p) return
    p.voice = on === true
    sync(room!)
  })

  socket.on('cam', on => {
    const p = room?.players.get(me)
    if (!p) return
    p.cam = on === true && room!.phase === 'meeting'
    sync(room!)
  })

  // Voice handshake between two players of one room; the audio itself goes peer to peer.
  socket.on('signal', (to, data) => {
    to = String(to)
    if (room?.players.has(to) && to !== me && JSON.stringify(data ?? null).length < 20_000) io.to(to).emit('signal', me, data)
  })

  socket.on('map', map => {
    if (room?.setMap(me, map)) sync(room), snapAll(room)
  })

  socket.on('move', (x, z, yaw, air, suit) => {
    if (room && !room.move(me, x, z, yaw, Date.now(), air, suit)) snapBack(room, me)
  })

  socket.on('start', ack => {
    if (typeof ack !== 'function' || !room) return
    const err = room.start(me, Date.now())
    ack(err)
    if (err) return
    io.to(room.code).emit('prints', [], 0)
    sync(room)
    snapAll(room)
  })

  socket.on('lobby', () => {
    if (room && me === room.hostId) toLobby(room)
  })

  socket.on('leave', () => {
    if (!room) return // the host too: hosting passes to the next person (Room.leave)
    const r = room
    if (token) seats.delete(token)
    socket.leave(r.code)
    r.leave(me)
    room = undefined
    if (!r.humans) return void (rooms.delete(r.code), clearTimeout(overs.get(r)), overs.delete(r), broadcastRooms())
    checkWin(r)
    sync(r)
    socket.emit('rooms', publicRooms())
  })

  socket.on('kick', target => {
    const id = String(target)
    if (!room || !room.kick(me, id)) return
    for (const [tok, s] of seats) if (s.id === id) clearTimeout(s.drop), seats.delete(tok)
    io.to(id).emit('kicked')
    io.in(id).socketsLeave(room.code)
    checkWin(room)
    sync(room)
  })

  socket.on('kill', target => {
    if (!room) return
    const err = room.kill(me, String(target), Date.now())
    if (err === 'Shielded') deaths(room), sync(room) // the kill is spent
    if (err) return
    io.to(String(target)).emit('killed', me)
    checkWin(room)
    sync(room)
  })
  socket.on('shoot', target => {
    if (!room || room.shoot(me, String(target), Date.now())) return
    deaths(room)
    checkWin(room)
    sync(room)
  })
  socket.on('shield', target => {
    if (room?.protect(me, String(target), Date.now())) sync(room)
  })
  socket.on('guard', () => {
    if (room?.guard(me, Date.now())) sync(room)
  })
  socket.on('hack', on => {
    if (room?.hack(me, on, Date.now())) sync(room)
  })
  socket.on('examine', body => {
    if (!room) return
    if (room.examine(me, String(body), Date.now())) sync(room)
    deaths(room) // the clue, or a cold trail
  })

  socket.on('task', i => {
    if (!room?.task(me, i)) return
    visuals(room)
    checkWin(room)
    sync(room)
  })

  // Team tasks and riddles: a duo's key held or let go, a readout or riddle read, a code entered, a page to your partner.
  socket.on('hold', i => {
    if (room?.hold(me, i === null ? null : Number(i), Date.now())) sync(room)
  })
  socket.on('radioTune', freq => {
    if (room?.radioTune(me, freq)) sync(room)
  })
  socket.on('radioTx', on => {
    if (room?.radioTx(me, !!on)) sync(room)
  })
  socket.on('read', i => {
    if (room?.read(me, Number(i))) checkWin(room), sync(room)
  })
  socket.on('enter', (i, code) => {
    if (room?.enter(me, Number(i), code, Date.now())) checkWin(room), sync(room)
  })
  socket.on('page', (text, ack) => {
    if (typeof ack !== 'function' || !room) return
    const sent = room.page(me, text, Date.now())
    if (typeof sent === 'string') return ack(sent)
    ack()
    io.to(sent.to).emit('page', me, sent.text)
  })

  socket.on('meeting', body => {
    if (!room || room.callMeeting(me, body === null ? null : String(body), Date.now())) return
    sync(room)
    snapAll(room) // to the seats
  })

  socket.on('vote', target => {
    if (room?.vote(me, target)) sync(room)
  })

  socket.on('chat', text => {
    const msg = room?.chat(me, text, Date.now())
    if (msg) for (const id of msg.to) io.to(id).emit('chat', me, msg.text, msg.ghost)
  })

  socket.on('vent', i => {
    if (room?.vent(me, i)) sync(room), snapBack(room, me)
  })

  socket.on('sabotage', (kind, where) => {
    if (room?.sabotage(me, kind, where, Date.now())) sync(room)
  })

  socket.on('fix', panel => {
    if (room?.fix(me, panel)) sync(room)
  })

  socket.on('disconnect', () => {
    const r = room
    if (!r || io.sockets.adapter.rooms.get(me)?.size) return // already back on a new socket (the old one timed out late)
    const leave = () => {
      if (token) seats.delete(token)
      r.leave(me)
      if (!r.humans) return void (rooms.delete(r.code), clearTimeout(overs.get(r)), overs.delete(r), broadcastRooms())
      checkWin(r)
      sync(r)
    }
    const p = r.players.get(me)
    if (p) (p.voice = false), (p.cam = false), sync(r) // others hang up; voice comes back when you turn it on again
    const s = seats.get(token)
    if (s?.id === me) s.drop = setTimeout(leave, GRACE)
    else leave()
  })
})

const printsSent = new WeakMap<Room, number>()
const haunted = new Set<string>()
setInterval(() => {
  for (const r of rooms.values()) {
    const now = Date.now()
    if (r.tick(now)) deaths(r), checkWin(r), sync(r) // meeting stages, doors opening, timed sabotages running out
    const fx = stepBots(r, now)
    for (const [victim, by] of fx.killed) io.to(victim).emit('killed', by)
    for (const [to, from, text] of fx.pages) io.to(to).emit('page', from, text)
    deaths(r) // a bot's kill the medic's shield took
    visuals(r)
    if (fx.sync) checkWin(r), sync(r)
    if (fx.snap) snapAll(r)
    const living = r.moves(false)
    const all = r.moves(true)
    const at = performance.now()
    for (const p of r.players.values()) if (!p.bot) io.to(p.id).emit('moves', p.alive ? living : all, at)
    if (r.phase === 'playing' && r.settings.ghostWhispers) {
      const ghosts = [...r.players.values()].filter(g => !g.alive && !g.bot)
      for (const p of r.players.values()) {
        if (!p.alive || !r.saboteurs.has(p.id) || p.bot) continue
        const near: [string, number, number][] = []
        for (const g of ghosts) if (Math.hypot(g.x - p.x, g.z - p.z) <= 9) near.push([g.id, g.x, g.z])
        if (near.length || haunted.has(p.id)) {
          io.to(p.id).emit('whispers', near)
          if (near.length) haunted.add(p.id)
          else haunted.delete(p.id)
        }
      }
    }
    // New boot prints, to everyone in the room (evidence: every client sees the same ones).
    const sent = Math.max(printsSent.get(r) ?? 0, r.dropped), count = r.printCount
    if (count < sent) printsSent.set(r, count) // a new round: start counts again
    else if (count > sent) io.to(r.code).emit('prints', r.prints.slice((sent - r.dropped) * 4), sent), printsSent.set(r, count)
  }
}, 1000 / TICK_HZ)

http.listen(PORT, () => {
  console.log(`http://localhost:${PORT}${MIN < MIN_PLAYERS ? ` (MIN_PLAYERS=${MIN})` : ''}`)
  warm()
})
