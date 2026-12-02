# Plan: the crash story for Jungle Outpost

**The story:** The crew is flying over the jungle when the helicopter goes down. The saboteur crashed it. To get out, the survivors have to fix the helicopter (the tasks) and fly it home. If the saboteurs win, nobody leaves the jungle.

The crash is pure story. Nobody presses anything: it plays by itself every round. The saboteur has no button or control for it.

The one difference is a **glimpse only the saboteur sees**: a second before the engine fails, their camera cuts to a close-up of their own hand (in their colour) pulling the fuel cutoff on the cabin wall. It plays automatically, not on any input. The crew never sees that shot, so their cutscene gives nothing away.

This only changes the **jungle** map. Cyberpunk and Moon keep the normal flow.

---

## 1. The flow

| Step | What players see | How long |
|---|---|---|
| 1. Lobby | Same as today. The jungle map card's blurb mentions the crash. | — |
| 2. **Intro: in the air** | Host presses Start. Everyone sits in the helicopter cabin, side by side in their colours, in the morning haze over the canopy. Rotor noise, the cabin shaking a little, the jungle passing below. | ~4 s |
| 3. **Intro: the crash** | It happens by itself. **Saboteurs only:** a ~1 s close-up of their own hand pulling the fuel cutoff (the crew's camera stays on the window). Then, for everyone, an engine bang, a red warning light, the cabin spins, the camera shakes, the ground rushes up. Cut to black on impact. | ~3 s |
| 4. **Wake up** | Fade in from black with a ringing sound. Everyone is gathered around the meeting table at the camp, exactly as a round starts today (no change to the spawn). Then the role splash: *CREW: "The chopper is wrecked. Fix it to get out."* / *SABOTEUR: "You brought it down. Make sure nobody leaves."* | ~2 s |
| 5. **Play** | The normal game. The helicopter on the helipad is now a **wreck**, and it gets more repaired as the task bar fills. | — |
| 6a. **Crew wins** | Cut to the helipad. The fixed helicopter spins up and lifts off over the trees with the surviving crew. Splash: *CREW ESCAPED*. | ~6 s |
| 6b. **Saboteurs win** | The camera pulls back over the dark jungle, past the wreck that is still smoking. Splash: *STRANDED: the jungle keeps you*. | ~6 s |
| 7. Back to the lobby | Same as today. | — |

---

## 2. What we build

### 2.1 Intro cutscene (client only)
- A new `client/src/story.ts` holds a small timeline that runs the camera along a path and plays sounds, then hands control back.
- It's flown in the map's own helicopter (`client/src/world/heli.ts`), taken up off its pad and put back as the wreck: two benches facing each other, the other players' avatars sitting in their colours, two pilots up front, both side doors open with the canopy going by below (the jungle's trees, which are already in the scene).
- The crash is camera work: spin, shake, fall, cut to black. No physics.
- The crash is automatic and on a fixed timer, with no player input at all.
- **Saboteur glimpse:** if `me.saboteur`, the timeline adds a ~1 s shot just before the bang. The camera is close on the cabin's roof behind the pilots, a first-person arm in the saboteur's colour (reuse the `arms` model) pulls a red fuel-cutoff lever, and a click is heard. It's purely local, so the crew's screens are unchanged. Both versions take the same total time, so everyone still lands at once.
- With two saboteurs, each sees only their own hand. Their partner's name still comes from the role splash.
- The player can't move or open panels during it, and the HUD is hidden.
- Anyone who presses **Space/Esc** skips it locally.
- Anyone who rejoins mid-game (refresh, reconnect) does **not** see it.

### 2.2 Server timing
- Add `INTRO_MS` (~9 s) in `shared/types.ts`, used only when the map has a story (`MAPS.jungle.story = true`).
- `start()` in `server/src/game.ts` pushes the first kill and first sabotage back by `INTRO_MS` (`killAt`, `sabAt`), so nobody can be killed while the cutscene is playing.
- Send `introIn` (ms) in `RoomState` so every client ends the intro at the same moment, even if they started late.
- The server ignores `move` events and refuses meetings until the intro ends, so a hacked client can't walk early.

### 2.3 The wrecked helicopter grows back
- Pull the helicopter out of the merged static props in `client/src/world/jungle.ts` into its own group, so it can change.
- Four stages, keyed off `taskBar`:

| Task bar | The helicopter |
|---|---|
| 0–33% | Slumped on its starboard side, scorched, windscreen gone, rotor blades snapped and a door torn off and lying on the pad, black smoke, sparks. |
| 33–66% | Upright, one blade back, less smoke. |
| 66–99% | All blades on, no smoke, cabin light on. |
| 100% | Running lights blink, ready to fly (only seen in the outro). |

- The collider stays the same shape (the fuselage seen from above) so walking around it doesn't change. **Check:** the tipped stage's collider, so nobody gets stuck on the helipad tasks (*Refuel chopper*, *Check rotors*).

### 2.4 Outros
- When `phase` becomes `over` on the jungle map, `story.ts` takes the camera:
  - **Crew wins:** the camera is set at the edge of the helipad. The surviving crew's avatars are seated in the cabin, the rotor spins up, and the helicopter climbs and flies out over the ridge. Rotor sound fades.
  - **Saboteurs win:** a slow crane shot up from the wreck into the fog, with the jungle's birdsong. The saboteurs' avatars stand by the wreck.
- The existing win splash shows over it with the new words.
- `END_MS` (8 s) stays as it is. The outro fits inside it.

### 2.5 Words and sound
- New splash text in `announce()` (`client/src/main.ts`), only for the jungle.
- New sounds in `client/src/sound.ts`, all generated like the others: rotor loop, engine bang, warning beeps, impact thud, ear ringing.
- Lobby blurb for the jungle: *"Your chopper went down in a misty river valley. Fix it and fly out, if the saboteur lets you."*
- The jungle tasks stay as they are for now. Repair-themed tasks will be added later.

---

## 3. What does NOT change
- Roles, tasks, kills, meetings, votes, sabotage, vents, win rules.
- The spawn point (camp) and the meeting table.
- Cyberpunk and Moon.

---

## 4. Files touched

| File | Change |
|---|---|
| `shared/maps.ts` | `story: true` on the jungle map. Tasks unchanged. |
| `shared/types.ts` | `INTRO_MS`, `introIn` in `RoomState`. |
| `server/src/game.ts` | Delay the first kill and sabotage, block moves during the intro, send `introEndsIn`. |
| `server/src/game.test.ts` | Tests: no kill or move during the intro; the other maps have no intro. |
| `client/src/story.ts` (new) | Cabin set, intro timeline, both outros. |
| `client/src/world/jungle.ts` | Helicopter as its own group with damage stages. |
| `client/src/main.ts` | Run the intro on start and the outro on game over; freeze input; new splash words. |
| `client/src/sound.ts` | Rotor, bang, warning, impact, ringing. |
| `client/src/ui/lobby.ts` | New jungle blurb. |

---

## 5. Decisions made while building
1. **Intro length:** 9 s (`INTRO_MS`). Skipping jumps to the wake-up; you stay frozen at the table, with a countdown, until the others' intro ends.
2. **Crew-win outro:** only the living crew board and fly out.

## 6. Order of work
1. Server timing and tests (small, safe).
2. Helicopter damage stages (visible right away while playing).
3. Intro cutscene.
4. Outros.
5. Sounds and words.
