# Plan: 3D first-person social deduction game

Title: **Outlier**.

A first-person (FPP) 3D game of hidden traitors for 4–10 friends, playable in a browser. The crew walks a jungle outpost or a cyberpunk station doing tasks. One or two hidden **saboteurs** try to eliminate them. Players report bodies, argue in meetings, and vote someone out.

> We borrow the *genre mechanics* (hidden roles, tasks, meetings, voting). We do **not** copy Among Us: no bean-shaped crewmates, no copied maps, names, art, or sounds. Characters and maps are our own, built from CC0 assets.

---

## 1. Features of the genre we're adapting

| Feature | How it works | What changes in first person |
|---|---|---|
| Hidden roles | Server secretly picks 1–3 saboteurs. Everyone else is crew. | Same. Your role is shown on a splash screen and in the HUD. |
| Tasks | Crew walks to stations and finishes minigames. A shared task bar fills up. | You walk up to a panel, aim at it, and press **E**. A 2D minigame opens over the screen. |
| Fake tasks | Saboteurs get a fake task list so they can blend in. | Same. They can stand at a panel, but finishing it does nothing. |
| Kill | A saboteur kills a crewmate in range. There is a cooldown. | You have to **look at** the target, within about 2 m. The crosshair turns red. The victim sees a kill screen. |
| Bodies | A body stays where the kill happened. | Bodies are real 3D objects, so you can trip over one around a dark corner. |
| Ghosts | Dead players float through walls, see other ghosts, and dead crew can still do tasks. | Ghosts fly with noclip, look translucent, and are invisible to the living. |
| Report / Emergency | Report a body you're looking at, or press the emergency button (limited uses). | Both are aim-and-press-E. |
| Meeting | Discussion timer, then voting. Text chat. Skip vote. On a tie, nobody is ejected. | Everyone is teleported around a meeting table so you see faces in 3D. Voting is an overlay. |
| Ejection | Show who was ejected, and whether they were a saboteur (a lobby setting). | Short cinematic camera shot. |
| Vision | Crew sees a limited radius. Saboteurs see further. | Distance fog (`scene.fog`). Walls already block line of sight in first person, which is a free horror bonus. |
| Sabotage | Lights (crew vision shrinks), Reactor/Meltdown (countdown, two players must fix it), Doors (lock a room), Comms (hide the task list). | Lights sabotage makes the fog much tighter. |
| Vents | Saboteurs jump between connected vents. | Short crawl-cam transition, then you pop out at the other vent. |
| Win conditions | Crew wins if all tasks are done or all saboteurs are ejected. Saboteurs win if they are ≥ the crew, or a critical sabotage runs out. | Same. |
| Lobby | Room code, player color and name, host settings. | You walk around a small lobby room in first person before the match starts. |
| Security cams / Admin map | Watch cameras, or see how many people are in each room. | Cameras render the scene to a texture on a monitor. This is natively easy in Three.js. |

---

## 2. Tech stack (boring on purpose)

| Concern | Choice | Why |
|---|---|---|
| Platform | Desktop browser | Friends join with a link. Nothing to install. |
| 3D | **Three.js** + TypeScript + **Vite** | Biggest ecosystem and a fast dev loop. |
| FPP controls | `PointerLockControls` (three/addons) | Built in. |
| Collision | `Octree` + `Capsule` (three/addons, as in the `games_fps` example) | Built in. No physics engine needed for walking. |
| UI / minigames | Plain HTML/CSS overlays | Menus and minigames are 2D anyway. |
| Server | **Node + TypeScript + socket.io** | Rooms are built in. Hidden information stays hidden simply because the server never sends it. |
| Authority | Server is authoritative for roles, kills, tasks, votes, sabotage, and win checks | Clients can't be trusted with any of these. |
| Movement sync | Each client sends its position at 20 Hz. The server checks a speed cap and broadcasts. Other clients interpolate. | Good enough for a friends game. No client prediction or rollback. |
| Assets | CC0: Quaternius (sci-fi kit, nature kit, characters), Kenney; Mixamo animations | Free and allowed in a commercial game. |
| Post-FX | `EffectComposer` + `UnrealBloomPass` (three/addons) | Neon glow for cyberpunk. |
| Voice (later) | WebRTC peer mesh, volume falls off with distance | Works with ≤10 players without a media server. |
| Deploy | One Node process serves both the built client and socket.io (Fly.io / Render) | One thing to deploy. |
| Tests | `node:test` on pure server logic (role assignment, win checks, vote tally) | No test framework. |

### Repo layout
```
client/          Vite + three
  src/main.ts        boot, render loop
  src/player.ts      FPP controller + collision
  src/net.ts         socket.io client, interpolation
  src/world/         map loading (cyberpunk.ts, jungle.ts)
  src/ui/            HUD, lobby, meeting, minigames
server/
  src/index.ts       http + socket.io + static files
  src/game.ts        game state machine (pure, tested)
  src/game.test.ts
shared/
  types.ts           message shapes, settings, constants
```

### Game state machine (server)
```
LOBBY → STARTING (role reveal) → PLAYING ⇄ MEETING → (EJECT) → PLAYING … → GAME_OVER → LOBBY
```

---

## 3. Phases

Every phase ends with something playable. We don't start a phase until the previous one meets its "Done when".

### Phase 0: Setup (½ day)
- Init `client/` (Vite vanilla-ts + three) and `server/` (tsx + socket.io).
- Add a `shared/types.ts` that both sides import.
- One `npm run dev` script at the root that runs both.
- **Done when:** the browser shows a spinning cube and logs "connected" from the server.

### Phase 1: Walk around in first person (1–2 days)
- Pointer lock, WASD, mouse look, sprint off, jump off. You walk; you don't parkour.
- Capsule-vs-octree collision against a **greybox cyberpunk map**: boxes for rooms and corridors, emissive neon strips, bloom.
- Distance fog for vision radius. Crosshair.
- Interaction raycast: look at an object and get a "Press E" prompt.
- **Done when:** you can walk a greybox map with 5–6 rooms, collide with walls, and get a prompt on a test panel.

### Phase 2: Multiplayer presence (2–3 days)
- Lobby: create or join a room by a 4-letter code, pick a name and color.
- Other players show up as colored capsules with name tags, and their movement is interpolated.
- Server speed-cap check. Players drop out on disconnect.
- Host gets a "Start" button that needs at least 4 players. For testing alone, add a dev flag that allows 1.
- **Done when:** 4 browser tabs see each other walking around the map smoothly.

### Phase 3: Core loop (4–5 days). The game becomes a game here.
- Role assignment and a role reveal screen. Only the saboteurs learn who the saboteurs are.
- **Tasks:** 8–10 stations on the map, with 4 HTML minigames to start: wires, card swipe, hold-to-download, a Simon-style pattern. Each player gets N tasks. Task list in the HUD. Global task bar. Saboteurs get fake tasks.
- **Kill:** aim plus range check, cooldown, and server validation (attacker is a saboteur, both alive, within distance, cooldown ready). Kill screen for the victim.
- **Bodies:** spawn at the kill position.
- **Ghosts:** noclip, translucent, invisible to the living, can still do tasks.
- **Win checks:** all tasks done, or saboteurs ≥ crew. Game-over screen, then back to the lobby.
- `game.test.ts` covers role assignment, kill validation, and win checks.
- **Done when:** a full round can be won by either side, without meetings yet.

### Phase 4: Meetings and voting (2–3 days)
- Report a body you're looking at. Emergency button at the meeting table, one use per player.
- Teleport everyone to seats around the table. Clear bodies.
- Discussion timer, then voting timer. Vote UI shows player cards and a skip option. Votes stay hidden until they're revealed.
- Text chat. Ghosts get their own chat and can't vote.
- Tally: most votes gets ejected. A tie or a skip win means nobody is ejected. Then an ejection screen and a win check.
- **Done when:** a real 4-player social deduction round works end to end.

### Phase 5: Saboteur kit (2–3 days)
- **Vents:** only saboteurs can use them. Inside one, the big map opens with the mouse free: click a room to travel to its vent (the map closes, you stay in the vent), Tab opens the map again, V climbs out.
- **Sabotage menu**, with a cooldown:
  - Lights: crew fog drops to about 3 m until someone fixes the switch panel.
  - Meltdown: a 45 s countdown. Two players have to hold two separate panels at the same time, or the saboteurs win.
  - Doors: lock one room's doors for 10 s.
  - Comms: hide the task list until someone fixes it.
- You can't call an emergency meeting while a critical sabotage is active.
- **Done when:** saboteurs have real tools and the crew has real counterplay.

### Phase 6: Art and theme pass (4–6 days)
- **Characters:** original low-poly characters, such as visor-helmet operatives for cyberpunk and explorers in gear for jungle, with color tinting. Animations: idle, walk, death, and a ghost float. In first person you only see your own hands, or nothing at all.
- **Cyberpunk station:** replace the greybox with modular sci-fi kit pieces, neon signs, rain/puddle shader, holograms, and bloom.
- **Jungle outpost** as the second map: an overgrown research base with foliage (instanced), rivers, ruins, and fireflies. Fog works well here.
- Sound: footsteps (hearing someone behind you is the scariest part in first person), task sounds, kill sound, meeting alarm, ambient loops.
- The host picks the map in the lobby.
- **Done when:** it looks and sounds like a real game on both maps.

### Phase 7: Settings, extras, ship (3–4 days)
- Host settings: saboteur count, kill cooldown, kill range, player speed, task count, vision radii, meeting and vote timers, whether ejection reveals the role.
- Security cameras (render target on monitors) and an admin map.
- Optional **proximity voice chat** over a WebRTC mesh. Volume follows distance, and everyone is muted outside meetings except for nearby players.
- Reconnect on page refresh within 30 s.
- ~~Deploy to Fly.io or Render~~ For now: play from the dev machine through a Cloudflare quick tunnel (`cloudflared tunnel --url http://localhost:5173`) and share that link. Deploy later only if wanted.
- **Done when:** strangers can play it from a URL.

### Later, only if wanted
Extra roles (detective, medic, jester), cosmetics/hats, mobile touch controls, matchmaking or public lobbies, and anti-cheat beyond the server checks.

---

## 4. Rough timeline
About **3–4 weeks** of focused work gets a deployed, playable game through Phase 7. Phases 0–4 (about 10 days) already make a fun greybox game, so playtest with friends there before investing in art.

## 5. Open decisions (defaults chosen; change if you disagree)
1. **Platform:** desktop browser (default). Alternatives are Godot or Unity if you want a downloadable app.
2. **First map:** cyberpunk (default), because neon on boxes looks good with no art assets. Jungle comes in Phase 6.
3. **Player count:** 4–10.
4. **Voice chat:** optional, Phase 7. Most groups use Discord anyway.
5. **Your own hands in first person:** none to start, with hands added in Phase 6.
