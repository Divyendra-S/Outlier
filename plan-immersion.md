# Plan: more immersive, more interesting rounds

This follows on from `plan.md` (the original build, which is done). It adds ten features in six phases. The order is by how much each one changes how a round *plays*: gameplay first, then polish.

## 0. What's missing today

- **Most of a round is standing at a console.** There are 67 task stations across the three maps, and 20 of them are the same "hold" game. Every task is a single stop, so crew have no reason to cross the map.
- **The world remembers nothing.** The only evidence is what someone happened to see.
- **Voice ignores the vacuum.** Outside on the Moon, proximity voice works as if there were air.
- **Nobody learns how the round went.** After 8 seconds everyone is back in the lobby, and nobody sees who did what.
- **Fewer than 3 people can't play.**

## 1. Rules for every feature

- **The server is authoritative.** Anything that counts as evidence (prints, deaths, replays) comes from the server, so every client sees the same thing.
- **No information leaks.** Nothing may react to hidden roles, or to positions you couldn't see. The replay is sent only once the round is over.
- **Performance budget.** No view may get more than 0.5 ms per frame slower. Measure with the same GPU A/B check used for the Moon sky (hub with 10 crew, EVA, looking up through the dome), and fix anything over budget before merging.
- **Tests.** New server rules go in `server/src/game.test.ts`, against the pure `Room` class. New map data must pass `maps.test.ts`: stations on floor, reachable.
- **Every phase ships on its own.** Each ends with a "Done when" checked in a 4-tab playtest.

| Phase | Features | Estimate |
|---|---|---|
| 1 | Boot prints, multi-step tasks, new minigames | 4–5 days |
| 2 | Moon sabotages: solar flare, airlock lockout, hull breach | 3 days |
| 3 | Suit radio | 2 days |
| 4 | Post-game replay | 2–3 days |
| 5 | Ejection cinematic, helmet visor, blackout heartbeat | 3 days |
| 6 | Bots | 4–5 days |

About **3–4 weeks** in total. Phases 1–2 are the ones that make rounds feel different, so playtest after them before going further.

---

## Phase 1: Evidence and movement (4–5 days)

### 1a. Boot prints that stay (Moon)

There's no wind on the Moon, so a print in the regolith stays put. Tracks outside become evidence: "someone walked from the body to Airlock W".

**Rules**
- Living players in a `vacuum` area leave a print every 0.7 m, alternating left and right and pointing the way they walked. A hop leaves prints where you land, not mid-air.
- No prints from ghosts, or from anyone inside the base or in an airlock.
- Every boot looks the same (no colour), so prints show **where and which way, not who**.
- Prints last the whole round, through meetings, and clear when the round resets.
- At most 6000 per round; past that, the oldest go. In practice the ground near the airlocks gets trampled into a mess anyway, which is realistic and limits how much prints give away.

**Server (`game.ts`)**
- `prints: number[]`, as flat `[x, z, yaw, …]`, plus each player's last print position.
- In `move()`: if the player is alive, `air < 0.05`, `grid(m).at(x, z)?.zone === 'vacuum'`, and they've moved ≥ 0.7 m since their last print, add one, offset ±0.12 m sideways for the foot.
- New prints go out in the existing 20 Hz tick as a `prints(list, from)` event, only when there are new ones. A reconnect gets the full list (`from = 0`). They stay out of `room` state, which is sent often.
- **Bandwidth:** worst case, 10 people walking outside, is about 1 KB/s.

**Client (new `client/src/world/prints.ts`)**
- One `InstancedMesh`, preallocated for 6000 prints, of a 0.12 × 0.3 m quad.
- Boot tread drawn once on a canvas, as an alpha texture plus a normal map, so the ridges catch low sunlight and earthlight.
- Material settings: `depthWrite: false` and polygon offset. Height comes from the floor height `h()` + 0.01 m, tilted to the trail's slope.
- **Cost:** one draw call and at most about 12k triangles, mostly hidden by the fog.

**Tests:** prints are made only in vacuum, only by the living, and never in a vent. The spacing is right, the cap holds, and reset clears them.

**Done when:** a lap outside leaves a trail you can follow back from a body, and a second tab sees exactly the same prints.

### 1b. Multi-step tasks

Chains send crew across the map and through the airlocks, which is what makes kills, alibis and lies.

**Data (`shared/maps.ts`)**
- A station can have `next?: number`, the station it leads to, and the first station of a chain names what you carry: `carry?: string`.
- Later steps of a chain are never dealt on their own.

**Server**
- `start()`: deal only chain heads (stations no other station points at). Each player gets one chain if the map has any, and single tasks for the rest of their `tasks` setting.
- `task()`: finishing a station with `next` swaps it for `next` in your `todo`. The set stays the same size, so the task bar moves only when the whole chain is done, and `taskBar()` needs no change.
- You can't do step 2 first, because it isn't in your `todo` until step 1 is done.
- **Carrying:** the server already knows when you're mid-chain, so `moves()` adds a carried-item field to `Move`. It's derived on the server, so it can't be faked.

**Client**
- **HUD:** the chain's progress, e.g. "Ice core (1/2): melt it in the Greenhouse".
- **Carried item:** between steps you hold the item (ice core canister, sample bag, data drive) in your first-person hands, and others see it on your avatar.
- **It proves nothing:** saboteurs' fake chains carry too, so carrying is a read, not a clear.

**Moon chains (new stations marked \*)**

| Chain | Steps |
|---|---|
| Ice core | Drill an ice core (Ice Mine, outside) → Melt it for water\* (Greenhouse) |
| Regolith | Collect a regolith sample\* (Launch Pad, outside) → Analyze a regolith sample (Biolab) |
| Earth link | Re-aim the comms dish\* (outside, by Airlock N) → Confirm the Earth link\* (Comms) |
| Star charts | Calibrate the telescope → Download the star charts (both Observatory) → Upload them to Earth\* (Comms) |
| Power | Dust the solar panels (Solar Farm) → Balance the power grid\* (Reactor) |

- **New stations cost little:** `world.ts` already builds a console for every station from the map data, so a new station is just a position in the right room.
- **Other maps:** cyberpunk and jungle each get two chains made from their existing stations.

### 1c. New minigames

These go in `client/src/ui/minigames.ts` and work like the current ones (DOM or canvas), with no 3D cost. They take over about half of the "hold" stations.

| Game | How it plays | Used for |
|---|---|---|
| `aim` | Drag a reticle onto a drifting target and hold it there for 2 s | Comms dish, telescope, solar arrays |
| `scrub` | Wipe dust off a panel with the mouse (a canvas you erase) | Dust the solar panels, clean the observatory lens |
| `valve` | Turn a dial so a needle stays in a wandering green band | Coolant, oxygen, melting the ice |
| `sample` | Pick the rock whose spectrum matches the target | Analyze regolith, test water |

**Tests:** only chain heads are dealt, each player gets one chain, step 2 replaces step 1, the task bar moves only at the end of a chain, and saboteurs' fake chains never count.

**Done when:** a Moon round sends every player through an airlock at least once on average, and no map has more than 1 in 5 stations using `hold`.

---

## Phase 2: Moon sabotages (3 days)

**Shared changes**
- `Sabotage` gains `'flare' | 'breach'`. Airlock lockout is a kind of door lock.
- Maps list which sabotages they have (`sabotages?: Sabotage[]` on `GameMap`). The sabotage menu shows only those, and the server rejects the rest.
- **Watch out:** `checkWin()` gives the saboteurs the win whenever `broken.endAt` passes. That's right for meltdown, but must be limited to it, or a flare running out would hand them the round. `callMeeting()` blocks the emergency button only during meltdown, and must block it during a flare or breach too.
- `RoomState.sabotage` gets `endIn` for every timed sabotage, and the room for a breach.

### 2a. Solar flare (critical)

- **Warning:** siren, a 30 s countdown in the HUD, and a geiger crackle in your suit if you're outside. While it's on, the colour grade shifts harsh and white.
- **At zero:** every living player in a `vacuum` area dies, saboteurs included, leaving a body where they stood. Airlocks count as shelter.
- **No fix:** you outrun it. A meeting ends it, since everyone is seated inside.
- **Cooldown:** a flare sets the shared sabotage cooldown to 60 s instead of 30, because it can kill several people at once.
- **Server:** `tick()` at the deadline kills the players outside (zone from `grid`), adds their bodies, clears the sabotage, and returns true so `checkWin()` runs.

### 2b. Airlock lockout

- Seals all three airlocks' outer doors for 15 s, for everyone, suited or not: nobody can go out or come in.
- Reuses `doors`, with a pseudo-room `Airlocks` on maps that have airlocks. On the client, `world.seals` blocks everyone while it's locked, and the door lights go red.
- **Lockout and flare can't overlap** in either order, or a flare would be a guaranteed kill.

### 2c. Hull breach (critical, one room)

- **What happens:** one of a few modules (Greenhouse, Biolab, Polaris Dorm) springs a leak. Its doors lock, vapour and a hiss fill it, and a 40 s countdown starts.
- **At zero:** anyone inside without a space suit dies.
- **Fix:** patch the hull at that room's breach panel (a new `fixes` entry of kind `breach`, using the `scrub` or `valve` game).
- **Suits matter:** the locked doors open for someone in a suit, so crew outside can suit up and come in to help.
- **Afterwards:** the room reopens when the breach is fixed or the time runs out.
- **Known weakness:** the server takes the suit flag from the client, so a hacked client could survive a breach. That's acceptable for a game among friends; make the server check suits if it ever matters.

**Tests:**
- The flare kills only the living outside, not people in airlocks, and doesn't by itself give the saboteurs the win.
- A meeting ends a flare.
- Lockout and flare exclude each other.
- A breach kills only unsuited players in that room, and fixing it clears it.
- The map's sabotage list is enforced.

**Done when:** each sabotage can be triggered from the menu, survived with the right counterplay, and is covered by tests.

---

## Phase 3: Suit radio (2 days)

Sound doesn't carry in a vacuum.

**Rules**
- **Outside:** proximity voice is off. Players in suits talk over the radio wherever they are, with no fall-off with distance.
- **Inside the base:** proximity voice works as now, suit or not. People in suits also hear the radio.
- **Radio sound:** band-passed to 300–3000 Hz, lightly saturated, a quiet static bed while someone transmits, and a squelch click at the start and end of each transmission.
- **Comms sabotage** turns the radio into static.
- The living still never hear ghosts, and meetings are unchanged.

**Client (`voice.ts`)**
- Each voice currently uses `HTMLAudioElement.volume`. Move each peer onto Web Audio: the stream goes through a `MediaStreamAudioSourceNode`, then splits into a proximity gain and a radio chain (bandpass, waveshaper, gain).
- **Chrome quirk:** a remote WebRTC stream is silent in Web Audio unless it's also attached to an `<audio>` element, so keep the element, muted.
- **Detecting transmissions:** a level gate on an `AnalyserNode` spots the start and end of each transmission, for the clicks.
- Other players' suit flags already arrive in `moves`.
- **Cost:** a few audio nodes per peer, at most 9 peers: negligible.

**Limit:** this only matters for groups using the in-game voice. Groups on Discord won't notice it.

**Done when:** two suited players at opposite ends of the map hear each other over a crackly radio, comms sabotage cuts it, and unsuited players inside hear only those near them.

---

## Phase 4: Post-game replay (2–3 days)

**Rules**
- **What it shows:** after the round, everyone watches it back on the floor plan: every player's dot and trail, kills, vents, sabotages, meetings, and who was ejected.
- **When it's sent:** only once the round is over, so nothing leaks during play.

**Server**
- **Positions:** while `playing`, record every player's position every 500 ms (x, z to 0.1 m, alive, in a vent).
- **Events:** kill (who, whom, where), vent hops, sabotage started or fixed, flare and breach deaths, meeting called (by whom, which body), ejection.
- **Size:** 10 players × 2 samples a second × 15 minutes is about 18k samples. Packed as integers that's well under 200 KB, sent once.
- **Delivery:** a new `replay` event at game over, and again on reconnect while still in the lobby.

**Client (new `client/src/ui/replay.ts`)**
- **Floor plan:** reuses `plan(m)` from `minimap.ts`, with dots in player colours and fading trails.
- **Timeline:** event marks you can click to jump to, play/pause, and 5×/10×/20× speed. Meetings are skipped.
- **Flow change:** the game-over screen opens the replay straight away, and the host returns everyone to the lobby with a button (or automatically after 90 s) instead of the fixed 8 s `END_MS`. The last round's replay stays viewable from the lobby until the next one starts.

**Tests:** samples are recorded only during play, every event kind is recorded, and the replay is never sent before the round ends.

**Done when:** after a round, everyone can scrub through it and see who killed whom and how they got there.

---

## Phase 5: Immersion polish (3 days)

### 5a. Ejection cinematic (Moon)

- For the 5 s ejection screen (`EJECT_MS` in `meeting.ts`), everyone sees the same shot from the launch pad. The ship lifts off with the ejected player in a dust cloud and flame, and climbs into the stars past Earth.
- **Text:** the same text as now sits over it ("X was ejected", and the role if the setting reveals it).
- **Rendering:** its own camera through the existing post-processing. The ship goes back on its pad afterwards, since it's only a cinematic.
- **Cost:** none during play.
- **Other maps:** they keep the current splash for now.

### 5b. Helmet visor

- **Mist:** when you breathe hard (after hopping or a long walk), mist creeps up from the bottom of the visor and clears between breaths, following the existing breathing cycle.
- **Frost:** down in the Ice Mine crater, where the sun never reaches, frost grows in from the visor's edges over about 10 s and melts back once you leave.
- **Comms sabotage:** the visor's HUD text flickers and drops out.
- **Implementation:** visor uniforms in `FinishShader` (`post.ts`): a radial mask with noise, mist as a 4-tap blur toward cold grey, and frost from a crystal texture drawn once on a canvas.
- **Cost:** skipped when you're not in a suit. Budget +0.3 ms on the EVA view.

### 5c. Blackout heartbeat

- **When:** the lights are out and you haven't seen another living player for 8 s.
- **Effect:** you hear your heartbeat, slowly speeding up, and the screen edges pulse very slightly.
- **Stops:** the moment you see anyone, or the lights come back.
- **No leak:** it uses only what you can see, never where saboteurs are.
- **Sound:** synthesized in `sound.ts` like the rest (two low, lowpassed thumps); no audio files.

**Done when:** all three are in, and the A/B check shows no view slower by more than the budget.

---

## Phase 6: Bots (4–5 days)

Lets 1–3 people play a real round, practise, or test.

- **Setup:** a host setting, `bots: 0–6`. Bots take seats, colours and names, and are marked as bots in the player list.
- **Where they run:** a new `server/src/bots.ts`, inside the existing 20 Hz tick. Bots move through `Room.move()` like a player, so the speed cap applies to them too.
- **Navigation:** A* over the map's 1 m grid (`grid(m)` already knows floors, step heights and zones), once per goal. Bots put on a suit at an airlock when the path goes outside.
- **Crew bots:**
  - Walk to their tasks, stand there 3–8 s, and finish them.
  - Report a body they see. The server has no walls, so "see" means within vision range and either in the same room or along a clear line of floor cells.
- **Saboteur bots:**
  - Shadow a crewmate and kill only when no other living player is within vision, then vent away if a vent is near.
  - Sabotage the lights now and then.
- **Meetings:** bots don't chat. They vote for whoever they saw within 8 m of the victim in the 10 s before the kill, or skip.
- **Scope:** kept simple on purpose. Bots fill space; people still drive the game.

**Tests:** bots finish their tasks, a saboteur bot never kills in front of a witness, and bots always vote or skip before the timer ends.

**Done when:** one person and 5 bots can play a full round to a result on every map.

---

## 2. Performance budget at a glance

| Feature | Cost in play |
|---|---|
| Boot prints | 1 draw call, ≤ 6000 instances (≤ 12k triangles), mostly fogged out |
| Multi-step tasks | 1 small mesh per player carrying something |
| Minigames | DOM/canvas only, while open |
| Sabotages | Flare: a grade change. Breach: one vapour effect in one room |
| Suit radio | A few audio nodes per voice |
| Replay | Only on the game-over screen and in the lobby (SVG) |
| Ejection cinematic | Only during the 5 s shot |
| Helmet visor | About 4 extra texture reads per pixel, only in a suit |
| Heartbeat | One synthesized sound |
| Bots | Server: one A* search per goal |

## 3. Open decisions (defaults chosen; change if you disagree)

1. **Boot prints show direction, not who** (default). Different treads per player would make them too strong.
2. **The solar flare kills saboteurs who are outside too** (default). It keeps the flare from being a free kill.
3. **Carried items prove nothing**, because saboteurs carry fakes (default). The alternative is a host setting where only real crew can carry, which makes carrying a hard clear.
4. **Ejection on the Moon is a rocket launch** (default). The alternative is out through an airlock, which is darker.
5. **Replay:** the host returns everyone to the lobby (default), instead of the fixed 8 s game-over.
6. **Bots are clearly marked** as bots (default).
