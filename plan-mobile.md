# Plan: playing Outlier on phones and tablets

Goal: anyone can open **play.outlier.site** on a phone or tablet and play a full round. It uses the same URL, with no app
store and no download. On a touchscreen the game shows a joystick and buttons. Laptops keep mouse and keyboard, unchanged.

We go one phase at a time, in order, and tick each box as it's done.

---

## Why it doesn't work on a phone today

The game assumes a mouse it can capture (pointer lock) and a keyboard:

- **You can't move.** `player.update()` reads the keys only while the mouse is captured
  (`client/src/player.ts:73`). A phone has no mouse to capture, so the player never walks or turns.
- **Every action is a key.** Most are handled in `client/src/main.ts:892-951`:

  | Key | Action |
  | --- | --- |
  | E | Use, fix, button |
  | Q | Kill, examine, hack |
  | R | Report |
  | V | Vent |
  | F | Sabotage, guard |
  | Tab / M | Map |
  | G | Radio |
  | T | Voice |
  | Shift | Run |
  | Space | Jump |

- **Tasks aim with the mouse.** A task panel casts its ray from the screen centre (`ray.setFromCamera(CENTER, cam)` in
  `client/src/dock.ts`). Some panels also grab mouse movement (`dx`, `dy`).
- **Play captures the mouse.** The Play button calls `player.controls.lock()` (`main.ts:451`). On a phone that fails,
  and the game never starts properly.

---

## Phase 0: try it on real phones and write down what breaks

Before changing anything, see the real problems.

- [x] **In Chrome, pretending to be a phone** (done 2026-12-07): headless Chrome with touch on, at the sizes of a small
      phone, a big phone, a tablet and a phone held upright. It tapped through the menu, the lobby, a Jungle round with
      bots and a meeting, took screenshots and checked what's cut off or too small. See **Findings**.
- [ ] Open it on an **Android phone** (Chrome).
- [ ] Open it on an **iPhone** (Safari).
- [ ] Open it on a **tablet** (iPad or Android).
- [ ] For each device, check and write down:
  - Does the menu fit? Does the lobby fit?
  - Does the map load, and how long does it take? What frame rate does it hold (Jungle first)? You can't walk yet,
    so stand at camp; try `?q=low` too.
  - Does it get hot after 5 minutes?
  - Does sound play? Does the mic or voice chat work in the lobby?
- [ ] Add what we find to the bottom of this file, under **Findings**.

**Done when:** we have a list of what's broken on each device.

### How to open the game on a phone

- **Easiest: the live site.** Open **play.outlier.site** on the phone. It runs the same code as this branch today
  (`main` at `82e40f5`), it's HTTPS so the mic works, and the iPhone needs nothing set up.
- **The dev build on Android, over USB** (for later phases, to test changes before they're live):
  1. On the phone, turn on Developer options → USB debugging, and plug it into the laptop.
  2. On the laptop: `npm run dev`, then `~/Android/Sdk/platform-tools/adb reverse tcp:5173 tcp:5173`.
  3. On the phone, open `http://localhost:5173`. It counts as a secure page, so the mic works.
  4. On the laptop, open `chrome://inspect` in Chrome to see the phone's console and performance.
- **The dev build on the same Wi-Fi** (any phone): open `http://192.168.1.22:5173` (the laptop's address today). It
  plays, but it isn't HTTPS, so the mic and voice won't work this way.
- **Frame rate on a phone.** There's no Web Inspector for an iPhone without a Mac. Save this as a bookmark (any page),
  edit the bookmark's address to be this text, then tap the bookmark while in the game. It shows frames a second
  and the slowest frame at the top of the screen:

  ```
  javascript:(()=>{const d=document.createElement('div');d.style.cssText='position:fixed;left:50%;top:0;transform:translateX(-50%);z-index:99999;background:#000c;color:#0f0;font:12px monospace;padding:2px 6px;pointer-events:none';document.body.appendChild(d);let n=0,t=performance.now(),w=0,l=t;const f=x=>{n++;w=Math.max(w,x-l);l=x;if(x-t>=1000){d.textContent=Math.round(n*1000/(x-t))+' fps, slowest '+Math.round(w)+' ms';n=0;t=x;w=0}requestAnimationFrame(f)};requestAnimationFrame(f)})()
  ```

---

## Phase 1: touch controls

The main piece of work. A phone player can walk, look, run, jump and press every action.

- [x] **Split actions out of the keys.** The big `keydown` handler in `main.ts` is now named actions in `does`: `use`,
      `kill`, `report`, `vent`, `sabotage`, `map`, `radio`, `talk`, plus `jump` and `menu` for touch. Each checks for
      itself whether it can be done now. Keys and touch buttons call the same functions.
- [x] **Touch mode** (`client/src/touch.ts`).
  - It's on from the start on a phone or tablet (`pointer: coarse`), and comes on with any touch.
  - It goes off as soon as a real mouse moves: the game lets go, and a click takes the mouse the laptop way.
  - In touch mode nothing captures the mouse. `Controls` in `player.ts` counts itself captured while you play, a moment
    after it's asked, as the browser would, so every existing `isLocked` check and lock event still works.
  - No "Click to continue" after a cutscene, a panel, the map or a meeting. The lobby's **Walk around** works too.
  - A **Skip** button on cutscenes, in place of "Space skip". Panels get a **Close** button in place of "Esc to close",
    and the cameras close with a tap anywhere.
- [x] **Left stick: walk.** A thumb anywhere on the left 40% of the screen is the stick; the ring jumps to where it lands.
      The further you push, the faster you walk (a little push walks slowly); at the rim you run. Past the rim the ring
      follows the thumb, so pulling back a little walks again.
- [x] **Look: drag anywhere else.** It turns the camera the way the mouse does (yaw and pitch, never past straight up or
      down), about 200° for a drag the width of the screen.
- [x] **Multi-touch.** Each finger keeps its job till it lifts: one walks while another looks.
- [x] **Buttons.** They're the action bar's own buttons, laid out as a cluster under the right thumb:
  - Always there: **Use**, **Jump**, **Map**, **Mic** and **Menu**. Walking round the lobby, that's all there is.
  - By role, as on a laptop: **Report**, **Kill** (or **Shoot**, **Shield**, **Examine**, **Cams**), **Vent**,
    **Sabotage** or **Guard**, and **Radio** on the Jungle once it's boosted (hold to talk).
  - They light up when they can be used, with the cooldown on them, as on a laptop. They stay in place rather than
    appearing and disappearing, so a thumb learns where they are.
  - **Use** says what it will do: Task, Fix, Meeting, Cams, Admin, Suit, Lift or Take. The prompt in the middle still
    gives the whole line (for example "Fix wiring"), without the keys.
  - At a console, holding **Use** is a press (as holding E is). Pushing the stick steps away, but not the thumb that
    walked you there: it has to lift and come down again.
- [x] **Follow AGENTS.md:** no `backdrop-filter`; no layout reads; the stick moves on touch events, not in the frame
      loop; `Use`'s label is written only when it changes; nothing allocated in the frame loop.
- [x] Update `AGENTS.md` (new "Keys and touch" section) and the README's controls section.

**Done when:** on a phone you can walk around the Jungle, look, run, jump, and press Use, Report and Kill. Laptops play
exactly as before.

**Where it stands (2026-12-07):** done in Chrome pretending to be a phone; a real phone is still to try. See
**Findings → Phase 1 in Chrome**.

---

## Phase 2: tasks on touch

- [x] In a task panel, **aim from your finger**: the ray is cast from where the finger is (`dock.point()`, fed by
      `touch.ts`), not from the screen's centre. A tap is a press and a release, a held finger is "down", and a tap
      shorter than a frame still counts. At a panel the whole screen is the panel: no stick, no looking round.
- [x] **Fingers are bigger than crosshairs.** A touch that misses every part by up to 24 px gets the nearest one, so
      the wire plugs (16 px across on a small phone), the breakers and the sluice pegs are easy to hit.
- [x] Panels that grab the mouse (`rig.grab`: the valve, the knobs, the pump, the sluice gate) take their `dx` and `dy`
      from the finger's drag across the panel, scaled to what the mouse would move. The valve's wheel follows a finger
      circled round it.
- [x] **Back**, not a Step away button: at a console by touch, Use reads **Back** and steps away. (The stick is gone
      at a panel, since the whole screen is the panel; at a scope it's still there and still steps away.)
- [x] Use doesn't light over a part: by touch the finger presses the part itself, and on a laptop the crosshair already
      lights up over one. Hints by touch say Tap, Hold, Drag and "circle your finger", and never name a key, the mouse or
      the crosshair (`HAND` in `dock.ts`).
- [x] **The console's screen by touch:** the panel fills two thirds of the screen's height, the task list, minimap and
      compass step aside, the prompt sits under the panel, and only Mic, Radio and Back stay, down the right side. The
      pager goes up into the top left corner, off the panel. At a scope, its meter says what the prompt would, so the
      prompt goes.
- [x] Every task (`client/src/rigs.ts`), all 23 kinds, opened on a small phone, a big phone and a tablet: each fits
      between the prompt and the buttons, and a tap on its smallest part presses that part. Finished by finger: wires
      (one lead dragged to its socket), order, switches, the card swipe, hold, pump, sluice, drill, fuel, chisel, stoke
      and scrub. The valve, the knobs and the keypad answer the finger; the scope looks round as you drag.
- [x] Two-person tasks and the code keypad work by touch. The pager (moved here from Phase 3) has a **Page** button by
      touch, and the two-person tasks' screens say "page them" instead of "[Y] page".

**Done when:** a phone player can finish every task on every map.

**Where it stands (2026-12-08):** done in Chrome pretending to be a phone; a real phone is still to try. See
**Findings → Phase 2 in Chrome**.

**Fixed on the way, for laptops too:** since 2026-11-30 (`d8606d5`) a console's zoom never showed. The camera's
projection was only rebuilt when its far plane moved, so the panel stayed at the walking view's 75° instead of
58°, and the scope never zoomed to 12° or cut off the trees round its lens. `dock.ts` now rebuilds it as it zooms.

---

## Phase 3: screens and menus at phone size

- [x] **Landscape only.** By touch, held upright, a **Turn sideways** screen covers everything (`#turn`): "Outlier plays
      with your phone or tablet held sideways." It goes as soon as it's turned. (Phase 5 locks it sideways on Android.)
- [x] **Notches and the home bar.** `viewport-fit=cover` in the viewport tag. Everything at an edge keeps clear of the
      safe-area insets (`--sl`, `--sr`, `--st`, `--sb` in `index.html`): the HUD, the buttons, the stick where it rests,
      the pager, the menus, and the meeting, replay, tapes and controls windows.
- [x] **Full height.** The big map, the replay and the windows that fill the screen size themselves by `dvh`, so
      Safari's toolbar doesn't cut off their bottom.
- [x] **Stop the browser fighting the game.** Set `touch-action: none` on the canvas. Block pinch-zoom, double-tap zoom,
      text selection and the long-press menu during play. (Done in Phase 1, for the canvas and the touch buttons.)
- [x] **Title screen and lobby, held sideways.** On a short screen (under 540 px tall) the title screen is two columns:
      the name and the pitch on the left, the name box, **Create room** and **Join** on the right, the credits under,
      all on one screen. The lobby keeps its tabs along the top and **Walk around** / **Start game** along the bottom; the
      tab between them scrolls. It drops the big title, the tabs' numbers and Leave's word to fit.
- [x] **The in-game HUD on a phone.** On a short screen by touch:
  - the buttons are 50 px (the top row 40), so the cluster is 218 × 152 px;
  - the task list is narrower, and stops short of where the stick rests;
  - the minimap shrinks into the top right corner (to 0.48 of its size on a small phone, 0.62 on a big one), over the
    buttons; its key is on the big map;
  - the compass narrows to fit between them; who's talking is left out.
  The pager sits at the bottom, between the stick and the buttons, and goes up top while you type in it. The big map
  keeps left of the buttons (Map shuts it; in a vent, Vent climbs out). A panel (the sabotages, the radio, the admin
  map) takes the screen to itself, and its Close stays in view as it scrolls.
- [x] **Role reveal and meeting.** The meeting fills the screen: the votes on the left (scrolling), the chat on the
      right with its box above it, Skip vote at the bottom. The "reveal" in Phase 0's findings was really the crash
      cutscene's letterbox, whose bottom bar holds Skip; the role splash itself fits.
- [x] **Bigger tap targets** (at least 44 px, by touch): the menu and lobby (the top bar's icons, the tabs, Leave, Copy
      invite, the chat, the dropdowns, the sliders, the switches' rows, a host's × on a crewmate), the meeting, the
      graphics window, the panels' buttons, the tapes, the replay (its event list, play and speed buttons, the timeline:
      the ticks on it are left to the list), the pager's Page and box, the Skip button. The links in the credits stay
      inline text.
- [x] The key hints on screen read as button names in touch mode:
  - the big map says "Tap to mark a spot", with no keys;
  - the splash lines say the button: "One shot [Shoot]", "Press [Radio] to tune in";
  - the menu's and the lobby's key lists give the touch controls ("Left thumb Move · Drag Look");
  - the Controls window lists the touch controls;
  - the meeting's mic and the graphics window drop "(T)" and "(Esc)".
- [x] **Typing by touch.**
  - Walking round the lobby, a **Chat** button (in Kill's place) opens the room's chat. A tap anywhere else closes it.
    It's in `does.chat`, with Enter.
  - The pager, and that chat, go up top while you type, out from under the keyboard. The meeting's box is above its chat.
  - Text boxes have 16 px type by touch, so an iPhone doesn't zoom in to type.
  - A new meeting no longer puts the cursor in its chat by touch, which would bring the keyboard up over the votes.

**Done when:** every screen fits and works on a small phone (iPhone SE size) and on a tablet.

**Where it stands (2026-12-08):** done in Chrome pretending to be a phone; a real phone is still to try. See
**Findings → Phase 3 in Chrome**. What a real keyboard does to the screen is still to see, on an iPhone and an Android.

**Fixed on the way, for laptops too:** the pager no longer shows over the crash cutscene. A splash line's keys are
keycaps now ("[Q]" was plain text).

---

## Phase 4: speed and heat

Phones are much weaker than laptops and slow down once they get hot. This is the biggest risk.

- [x] Phones start at **Low** detail. Auto on a phone or a tablet (`handheld` in `touch.ts`: its main pointer is a
      finger) starts at Low, and still steps up when the phone keeps up: in Chrome it went to Medium after 35 s.
- [x] **The pixel ratio cap** stays at 1.25×. On the small phone that's 833 × 412 px (0.34 million pixels), on the big
      phone 1144 × 445, on the tablet 1475 × 975. The phones' own 3× screens would be about 6 times as many. Auto still
      lowers it when frames run slow.
- [x] **30 fps on phones by default.** Graphics → FPS Cap: Auto picks Low (30) on a phone or a tablet; a player can
      still pick 60. The 60 fps rule in `AGENTS.md` says so.
  - Fixed on the way, for laptops too: at 30, the resolution and the detail judged every frame as late (33 ms against
    60's 17). The resolution dipped every half minute, and Auto detail sank to Low. Under the 30 cap the frame times
    are halved first now.
- [x] **Draw calls and triangles**, measured on every map (**Findings → Phase 4**):
  - At Low, the jungle draws 43% fewer triangles than at High and the town 56% fewer.
  - The moon's pebbles thin with the detail now (130k triangles, one draw for the whole map): 17% fewer at Low.
  - At Low every map is at 220–400k triangles a frame.
  - The detail doesn't change the draw calls: about 350 a frame in the jungle (up to 520) and 310 in the town (up to
    670); the moon about 220 (up to 450), the desert and the cyberpunk map under 100. Whether those need cutting
    (bigger tiles, merging) waits for a real phone's numbers.
- [ ] Thin the grass and leaves further on phones. Not yet: at Low the jungle and the town are no heavier than the moon.
      Do it if a phone's numbers show the grass is the cost.
- [ ] **The town is the problem.** At Low it's still the most of any map: about 400k triangles a frame (up to 500k)
      and 310 draw calls (up to 670), with no fog to hide anything. It's also the slowest to build: 7–13 s on the
      laptop, longer on a phone. To decide:
  - a lighter town on phones (a haze would hide its far side, but then a phone sees less than a laptop in the same
    round), or
  - the Jungle or the Desert by default, or
  - wait for a real phone's numbers on the town at Low.
- [x] **Memory.** The maps loaded in turn, three times over: the JS heap, the geometries and the shader programs held
      steady (after the first round, 115–210 MB of JS depending on the map). One leak, fixed: every load of the jungle,
      the town or the moon left three's blurred copy of its sky behind, 65 MB of GPU memory (150 MB on the moon). A few
      map changes would have crashed a phone's tab. `skybox()` in `world/kit.ts` lets it go with the sky now.
- [ ] Play each map for 10 minutes on a **mid-range Android phone** and an **iPhone**. Note the frame rate at the start
      and at the end, and how hot the phone gets. Add `?fps` to the address: the corner shows the frames a second, the
      longest gap, the resolution and the detail.

**Done when:** every map we allow on phones holds a steady frame rate for a 10-minute round without the phone getting
too hot.

**Where it stands (2026-12-08):** what Chrome can show is done. The town is to decide, and the frame rates and heat
are for real phones.

**Seen along the way:**
- Set to 60, a 90 Hz screen (a Pixel 7's, many Androids') draws 90 a second: the cap only skips a frame that comes
  within 10 ms of the last. At the phones' 30 it's 30. Worth fixing if phones set to 60 run hot.
- From Phase 2: a kind of task compiles its materials the first time it's opened, a short pause. Not looked at yet; a
  phone will pause longer.

---

## Phase 5: full screen, home screen and voice

- [x] **Android (Chrome).** By touch, Create room, Join, Walk around and Start go full screen and hold the screen
      sideways (`goFull()` in `main.ts`). A player who leaves full screen stays out of it till they press the button
      again. A laptop is unchanged.
- [x] **iPhone.** Safari can't take a page full screen.
  - [x] A web app manifest (`client/public/manifest.webmanifest`): name, icons, `display: fullscreen`,
        `orientation: landscape`.
  - [x] An icon: eight squares, the ninth stepped out of line in the game's blue (`client/public/icon.svg`, drawn as
        PNGs at 192 and 512 px, and Apple's 180). It's the browser tab's icon now too; the game had none.
  - [x] The Apple web app tags in `client/index.html`.
  - [x] A tip on the title screen, once, on a phone that can't go full screen and wasn't opened from the Home Screen:
        "To play full screen, tap Share, then Add to Home Screen." It takes the tagline's place, so the title screen
        still fits on one screen at 667 × 330.
  - [ ] On a real iPhone: add it to the Home Screen, open it from there, check it's full screen and sideways, and play
        a round.
- **Sound and voice.**
  - [x] The sound starts on the first tap. To a browser a finger is a click only as it lifts, and the game started its
        sound as a finger landed, so a phone's first tap on the game started nothing. It starts on the lift now too.
        That also brings it back after an iPhone mutes it (a call, another app).
  - [x] A voice an iPhone won't play unasked (till you turn on your own mic) plays on your next tap.
  - [x] The mic stays the player's choice: the Mic button, a tap, which an iPhone accepts. Play doesn't ask for it
        (that would ask every laptop player too).
  - [ ] Voice on real phones, over HTTPS: on speaker and with earphones; after switching apps and back, does the mic
        still carry?
  - An iPhone's silent switch mutes the game's sounds (Web Audio) but not the voices (media elements). Left as it is;
    `navigator.audioSession` could change it.
- [x] **Leaving and coming back.**
  - Hiding the page (another app, the screen locked) lets go of whatever's held, as losing focus does: the stick, keys,
    a console's part, the radio.
  - A dropped link says "Reconnecting…" up top till it's back.
  - The server keeps a dropped player's seat for 90 s (it was 30: `GRACE` in `server/src/index.ts`), so a phone put
    away for a minute comes back as the same player, in the round.
  - Past that, the menu says why ("You lost your place in the room…"), with the invite still filled in.
  - [ ] On real phones: switch apps mid-round for 20 s and for 2 minutes; lock the screen.
- [x] **Mixed rooms**, in Chrome: a laptop hosts, a phone joins from the invite link, and they play a round with bots
      through to the end (**Findings → Phase 5**). [ ] On real devices.
- [ ] Update the README and the game brief.
  - [x] The README: "on a computer, a phone or a tablet", and how to play full screen.
  - [ ] The brief (`outlier-game-brief.md`, for posts about the live site) still says desktop browsers and "don't
        claim mobile". Change it once this is live and a real phone has played a round.

**Done when:** a phone player can join a friend's room from a link, play a full round with voice, and come back after
switching apps.

**Where it stands (2026-12-08):** built and passing in Chrome pretending to be a phone. Real phones next: the Home
Screen on an iPhone, voice, and coming back after switching apps.

---

## Order and progress

| Phase | What | Status |
| --- | --- | --- |
| 0 | Try it on real phones | In progress: emulator pass done, real phones next |
| 1 | Touch controls | Built, passes in Chrome pretending to be a phone; try on a real phone |
| 2 | Tasks on touch | Built, passes in Chrome pretending to be a phone; try on a real phone |
| 3 | Screens at phone size | Built, passes in Chrome pretending to be a phone; try on a real phone |
| 4 | Speed and heat | Done as far as Chrome can show: phone defaults, a GPU leak fixed, costs measured; the town to decide; real phones next |
| 5 | Full screen, home screen, voice | Built, passes in Chrome pretending to be a phone; real phones next |

Do phases 0–2 on **Android with the Jungle** first: that's the quickest way to someone playing on a phone. Then 3 and
4, then the iPhone and full-screen polish in 5. Until phase 4 is done, posts keep saying "desktop browsers".

---

## Findings

### In Chrome, pretending to be a phone (2026-12-07)

Headless Chrome on the laptop, touch on, phone user agents, with the pointer lock refused the way it is without a mouse.
The sizes are what's left of each screen once the browser's bars are drawn:

| Device | Size (CSS px) | Stands in for |
| --- | --- | --- |
| Small phone | 667 × 330, landscape | iPhone SE in Safari |
| Big phone | 915 × 356, landscape | Pixel 7 in Chrome |
| Tablet | 1180 × 780, landscape | iPad in Safari |
| Phone upright | 393 × 740, portrait | iPhone 15 in Safari |

**The blocker: once the round starts, a phone player is stuck.**

- The menu, the lobby, the role reveal and the cutscene all work by tap.
- After the cutscene the game shows **"Click to continue"** (`main.ts:647`). A tap asks for the pointer lock, the phone
  refuses ("THREE.PointerLockControls: Unable to use Pointer Lock API"), and the prompt stays. The lobby's **Walk
  around** is stuck the same way.
- Dragging on the right half didn't turn the camera, and dragging on the left didn't walk: both stayed exactly where
  they were. This is the same on every size, tablet included.
- The cutscene says **"Space skip"**. A tap doesn't skip it.

**Screens that don't fit** (phase 3):

- **Title screen, phones held sideways.** It's about twice the screen's height (625 px in 356). **Create room**,
  the room code and **Join** are below the bottom edge; you have to scroll to find them. Held upright, it fits.
- **Lobby, phones held sideways.** About 2.5 screens tall (886 px in 330 on the small phone). The tabs, mic and
  settings scroll off the top, and **Start game** is at the very bottom. Held upright it's 1.4–2.5 screens, and the
  Rules tab is the longest.
- **In the game, small phone.** The task list (left), the minimap (right) and the action bar (bottom) cover most of
  the screen. The pager sits on top of the action bar. Upright, the minimap covers the task list and the action bar
  is cut off at the left edge. The tablet looks right.
- **Role reveal.** Its panel is a little taller than the screen on every size, so its edge is clipped (312 px in 292
  on the big phone).
- **Meeting, phones.** The players' list fills the screen. The chat box and **Send** are below the bottom edge.
- **Small tap targets.** 6 on the title screen, 14 in the lobby, up to 31 on the Rules tab. The worst: the role
  switches (40 × 20 px), the audio-devices button (26 × 40), the meeting's Mic, VHS Cam and CCTV buttons (30 px tall),
  "All controls" (25 px), and the credit links (17 px).

**What a Jungle frame costs** (standing at camp, from `renderer.info`; phase 4). The frame rate in the emulator means
nothing, since it ran on the laptop's GPU, but these numbers are what a phone's GPU is asked to draw:

| Device | Detail | Draw calls a frame | Triangles a frame | Shader programs | JS memory |
| --- | --- | --- | --- | --- | --- |
| Small phone | High | 399 | 865k | 56 | 143 MB |
| Big phone | High | 428 | 892k | 56 | 136 MB |
| Tablet | Medium | 367 | 525k | 55 | 125 MB |
| Phone upright | High | 215 | 534k | 56 | 143 MB |

- That's a lot for a phone. Phase 4 has to cut draw calls and triangles, not just pixels.
- Auto detail picked **High** on the phones because it judges the laptop's GPU here; a real phone will judge its own.
- Auto also lowered the resolution (to 0.63–0.9 of the screen) on this laptop. Its cap is 1.25×, so a phone's 3×
  screen is never drawn at full size, which is good.

**Already in the game, so later phases are smaller:**

- A **30 fps** option: Graphics → FPS Cap → Low (30). Phase 4 only has to turn it on by default for phones.
- A **Full screen** button on the menu (and L). It hides itself where full screen isn't allowed (the iPhone).
  Phase 5 adds the landscape lock.
- `?q=low|medium|high` to force a detail level for one visit.

**Notes for phase 1:**

- An iPad's Safari says it's a Mac, so don't detect phones by the user agent. Use `pointer: coarse` or the first
  touch, as planned.
- Seen by the way: as the saboteur, "Kill or be seen" came up over the meeting screen. Check whether that happens on a
  laptop too.

Screenshots, the script and the full report are in the session's scratchpad
(`/tmp/claude-1000/-home-yash-orca-workspaces-OtherKind-graphics/0312bd53-79fa-4cc1-8e21-3162c1d9a201/scratchpad/phone/`); they're
not kept.

### Phase 1 in Chrome (2026-12-07)

Headless Chrome with touch on, at the big phone's size (915 × 356) and the small phone's (667 × 330). The page was
made unable to capture the mouse, as on a phone. A script touched its way through:

- the lobby's Walk around
- a Jungle round with bots, the crash cutscene and an emergency meeting

Then it checked a laptop (no touch) the same way.

| Check | Big phone | Small phone |
| --- | --- | --- |
| Walk around, after the cutscene, the map and the meeting: back in with no "Click to continue" | ✓ | ✓ |
| Look: a drag turns the view (1.53 rad for 0.44 of the width), and tilts it | ✓ | ✓ |
| Stick: the rim runs (full ahead, running); halfway walks at 0.43 | ✓ | ✓ |
| One 0.1 s step: W 0.4 m, W+D 0.4, Shift 0.6, stick rim 0.6, stick half 0.17, diagonal 0.4 | ✓ | ✓ |
| Two fingers: walk and look at once | ✓ | ✓ |
| Jump, Map (open and shut), Menu (out and back) | ✓ | ✓ |
| Skip ends the cutscene; Skip is 69 × 39 px | ✓ | ✓ |
| Use at the emergency button: labelled Meeting, calls the meeting | ✓ | ✓ |
| At a console, holding Use presses; the stick steps away | ✓ | ✓ |
| Kill and Report buttons call the same action as Q and R | ✓ | ✓ |
| A mouse moving switches to the laptop way; a touch switches back | ✓ | ✓ |

On the laptop:

- No touch buttons show, and walking round the lobby has no action bar, as before.
- The in-game bar is the old row of six with their keys.
- W walks, and Tab opens and shuts the map (when headless Chrome gave the mouse).
- E, Q, R, V, F and G each reach their action once.

No page errors, other than a missing favicon and a Canvas2D warning from the grime task's `getImageData`
(`rigs.ts:813`), which was there before.

Not covered yet:

- A real kill and a real report. Those need a victim or a body in range, so on a phone they're part of trying it for
  real; the buttons are proven to call the same code as Q and R.
- Walking speeds measured in real time. Around the camp's table, Shift+W and the stick snag on the same benches
  (0–0.5 m in 0.7 s from the same spot, and the server never pulled the player back). So the speeds were checked with
  one step of the game, walls off (the table above).

The script is in the scratchpad: `phone/phase1.mjs`, not kept.

Seen along the way: the pager shows over the crash cutscene's letterbox (laptops too).

### Phase 2 in Chrome (2026-12-08)

Headless Chrome with touch on, unable to capture the mouse, in a Jungle round alone (no saboteur, so nothing ends it
mid-test). Every kind of task was opened at a real console, by touch, at three sizes; then they were played by finger
on the small phone. Then a laptop, the same way.

| Check | Small phone (667 × 330) | Big phone (915 × 356) | Tablet (1180 × 780) |
| --- | --- | --- | --- |
| All 23 kinds fit: on screen, clear of the prompt, the buttons and the pager | ✓ | ✓ | ✓ |
| No keys, mouse or crosshair named; only Mic, Radio and Back; the HUD aside | ✓ | ✓ | ✓ |
| The panel's share of the screen's height | 66% | 66% | 66% |
| Back steps away; the HUD and the buttons come back | ✓ | ✓ | ✓ |

On the small phone:

- A tap on each kind's smallest part presses that part (all 20 kinds that have parts).
- The smallest parts: the breakers 12 px across, the fuel nozzle's trigger 15, the wire plugs 16, the sluice pegs 17.
  A tap 14 px off a plug still picks it up.
- Finished by finger: wires, order, switches, swipe, hold, pump, sluice, drill, fuel, chisel, stoke and scrub.
- The valve's wheel follows a finger circled round it, about 10% ahead of it. The tune knobs turn as they're dragged.
  The keypad takes 4 7 1 9 OK in turn.
- At the scope a drag looks round, slowly, as the mouse does there. The stick shows, and Back reads Back.
- Page by touch opens the pager for typing, and a tap anywhere else closes it.

On the laptop: a console as before (keys named, "WASD Step away", the HUD and crosshair up, a click presses the key
under the crosshair), now at its 58° again. No page errors on either.

The Phase 1 checks still pass (44/44 on the big phone and the laptop, 35/35 on the small phone). Two changed:
- at a console a finger on the panel presses, where Use held did;
- Back steps away, where the stick did.

Not covered yet:
- The phone's own keyboard while paging: there's none in headless Chrome.
- Glyphs, sample, simon and breach played to the end. Those need what the screen shows (which carving, which
  rock), and the taps themselves were checked.
- The two-person tasks with a real partner. A stand-in partner was fed to the page.

Seen along the way: the first time each kind of task opens, its materials compile and the game pauses for a moment
(AGENTS.md: "Create materials when the map loads"). Worth a look in Phase 4: rigs are built when you step up.

The script is in the scratchpad: `phone/phase2.mjs`, not kept.

### Phase 3 in Chrome (2026-12-08)

Headless Chrome with touch on, unable to capture the mouse. Sizes: the small and big phones as before, the same two
with the browser's bars gone (667 × 375, 915 × 412, as full screen will be in Phase 5), the tablet, the phone upright,
and a laptop (no touch).

The menu and the lobby, every tab, the Controls and Graphics windows:

| | Small phone | Big phone | Tablet |
| --- | --- | --- | --- |
| Create room and Join on the first screen, no scrolling | ✓ | ✓ | ✓ |
| The lobby's tabs and Start game on screen; the tab between scrolls | ✓ | ✓ | ✓ |
| Nothing cut off that can't be scrolled to | ✓ | ✓ | ✓ |
| Tap targets under 44 px | only the credits' links | only the credits' links | only the credits' links |

In a Jungle round with bots (`phone/p3game.mjs`), 26 checks at each of the five sideways sizes:

- walking round the lobby, Chat (in Kill's place) opens the room's chat up top with 16 px type; it sends, and a tap on
  the game closes it;
- the HUD: on screen, the task list clear of the stick, the minimap clear of the buttons, the compass between them,
  the buttons 50 px (40 on the top row);
- the pager between the stick and the buttons, and up top while typing;
- the big map left of the buttons, "Tap to mark a spot", the task list and compass out of its way;
- a panel taller than the screen scrolls inside, its Close in view, the HUD and buttons out of its way;
- a meeting fills the screen: its chat box, Send and Skip vote in view, no keyboard brought up unasked, no "(T)";
- the CCTV tapes: the picture, Play, the scrubber and Close in view, side by side;
- the replay: its map, the timeline and its button in view;
- held upright, "Turn sideways" covers the screen; turned back, it's gone;
- no page errors.

All 26 passed at each of the five sizes. A 27th, added after, passes on both phones: a tap on the game shuts the pager
while typing.

The small things (`phone/p3bits.mjs`), by touch and by keys: a splash line names the button by touch and the key
otherwise, a name in it stays plain text, the pager hides in a cutscene, the meeting's mic and the graphics window's
Close drop "(T)" and "(Esc)" by touch only, the lobby's hints, no "Turn sideways" held sideways: 14 of 14.

The earlier phases' checks, run again on top of Phase 3 (and again on top of Phase 4's 30 a second):
- Phase 1: 44 of 44 on the big phone and on the small phone. One run missed the emergency button walking back to it
  by stick; it passed on the next two.
- Phase 2: 37 of 37. Its pager test tapped where the pager now sits while you type (up top), so the tap didn't shut it;
  the test taps lower now.

On the laptop, nothing changed size: the same 40 px icons and tabs, the same lobby, the old keys in every hint.

Not covered yet:
- The phone's own keyboard: whether it pushes the screen about while typing (on an iPhone especially), and the
  lobby's room chat, which stays at the bottom of the lobby. There's no keyboard in headless Chrome.
- The notch: the insets are 0 in Chrome. The padding is in, but an iPhone with a notch or an island has to show it.
- The real role reveal and end screen of a round played out (the replay was fed made-up rounds).

The scripts are in the scratchpad: `phone/p3look.mjs`, `phone/p3game.mjs`, `phone/p3bits.mjs`, not kept.

### Phase 4 in Chrome (2026-12-08)

Headless Chrome as the small phone (667 × 330, a 3× screen, touch), walking round the lobby alone. Each map was
looked at from four places (where you start, and the middle of three rooms or fields spread over the map), four ways
from each, at each detail level. The frame rates here are the laptop's and mean nothing; the counts are what a phone's
GPU would be asked to draw.

| Map | Detail | Draw calls a frame (worst) | Triangles a frame (worst) |
| --- | --- | --- | --- |
| Jungle | High | 354 (522) | 535k (602k) |
| | Medium | 345 (522) | 368k (445k) |
| | Low | 354 (521) | 306k (366k) |
| Town | High | 312 (671) | 908k (1,034k) |
| | Medium | 311 (671) | 575k (682k) |
| | Low | 312 (671) | 396k (500k) |
| Moon | High | 219 (452) | 420k (470k) |
| | Medium | 219 (452) | 375k (426k) |
| | Low | 219 (452) | 347k (399k) |
| Desert | any | 71 (151) | 269k (301k) |
| Cyberpunk | any | 95 (142) | 216k (247k) |

- The detail level changes the triangles, not the draw calls. Most of the jungle's and the town's draw calls are
  things drawn tile by tile: the plants (`tiled()`, a draw for each kind of plant in each 16 m tile in view) and the
  grass's chunks round you.
- The moon and the cyberpunk map also draw bloom: 13 passes over the screen, at shrinking sizes. The painted maps
  (jungle, town, desert) make their glow from the frame's mip levels instead.
- At 30 a second, on the small phone, a minute of a Jungle round at the new defaults: 30 a second throughout, the
  longest gap 33–34 ms, the resolution never lowered, Auto from Low to Medium after 35 s. A laptop starts as before
  (60, Auto at High).
- Building a map (on the laptop): the jungle 4 s, cyberpunk 3–5, the desert 5–9, the moon 7–10, the town 7–13.

**Memory**, each map loaded in turn, three times over, garbage collected after each:

| After loading | JS heap | Geometries | Textures | Shader programs |
| --- | --- | --- | --- | --- |
| Jungle | 131 → 132 MB | 200 → 200 | 61 → 64 | 82 → 82 |
| Town | 205 → 206 MB | 303 → 303 | 30 → 33 | 71 → 71 |
| Desert | 185 → 185 MB | 91 → 92 | 53 → 56 | 59 → 59 |
| Moon | 207 → 208 MB | 343 → 343 | 67 → 70 | 95 → 95 |
| Cyberpunk | 120 → 120 MB | 107 → 122 | 69 → 74 | 70 → 70 |

(second round → third.) The textures crept up by one a load of the jungle, the town or the moon: each a cube of
half-float, 1024 px a side (1536 on the moon), three's blurred copy of the sky for reflections. Three frees that copy
with its texture, except for a render target's texture, which it takes to change every frame: the sky painted by
`skybox()` is one. Fixed (`world/kit.ts`); jungle, town and moon in turn, three times over, now hold flat. The
cyberpunk map's geometries go up and down with what's moving in it; they're freed with the map.

The scripts are in the scratchpad: `phone/p4cost.mjs`, `phone/p4leak.mjs`, `phone/p4tex.mjs`, `phone/p4pace.mjs`,
not kept.

### Phase 5 in Chrome (2026-12-08)

Headless Chrome as the small phone (667 × 330, touch), holding sound back till a tap, as a phone does. The Android
phone is Chrome itself. The iPhone is Chrome pretending: it calls itself Safari, can't go full screen, and for one
check says it was opened from the Home Screen. Each page has a window of its own.

- **The page's head:** the manifest (Outlier, full screen, sideways, dark), the icons (192, 512 and a maskable 512,
  Apple's 180, all PNG), the SVG in the tab, Apple's tags. 4 of 4.
- **Android:**
  - the full-screen button shows, the Home Screen tip doesn't;
  - the sound is off till the first tap, and starts as the finger lifts, not as it lands;
  - Create room goes full screen and asks to hold the screen sideways;
  - once the player leaves full screen, Walk around leaves it so, and the button brings it back;
  - no page errors.

  6 of 6.
- **iPhone:**
  - the tip shows on the title screen, clear of the menu, the title and the words, all still on the one screen;
  - its × is 44 px, and it says Share, then Add to Home Screen;
  - × puts it away, and it's not there on the next visit;
  - the lobby hides it, and Create room asks for no full screen;
  - opened from the Home Screen, there's no tip;
  - no page errors.

  8 of 8.

**A mixed room.** A laptop (1280 × 800, keys) creates a Jungle room with one bot, and the Android phone opens the
invite link:
- the phone joins from the link (its button reads "Join room …") and goes full screen; the laptop doesn't;
- both are in the round, both on screen;
- the phone calls a meeting, and it shows on both; the phone votes by tapping a card, the laptop skips;
- each sees the other walk, the phone by its stick, the laptop by W, as far as the walker went on their own screen;
- the phone put away with a thumb on the stick: the stick lets go;
- its link dropped: "Reconnecting…" up top; a minute later its seat is still there, and back, it's the same player, in
  the round, the notice gone;
- meetings till the round's over (both vote out the saboteur), the ending's cutscene, then the replay, on both; then
  both back in the lobby;
- its link dropped for 95 s: the seat is given up; back, the menu says "You lost your place in the room: away too long,
  or the server restarted.", the invite still filled in;
- no page errors on either.

17 of 17, and the whole Phase 5 run (head, Android, iPhone, the room) 35 of 35 in one go. The round ended on the first
meeting, the crew winning.

The earlier phases again, on top of Phase 5:
- Phase 1: 44 of 44 on the small phone and on the big one. One run on the big phone missed the emergency button: a
  bot stood between it and the player, who was the saboteur that time, so the button said Kill. The next run passed.
- Phase 2: 37 of 37.
- Phase 3: 27 of 27 on each phone, and the small things 14 of 14.

What the test runs taught:
- A headless Chrome left over from a stopped run, on the same port, takes the next run's pages, and its own keep
  drawing beside them. Frames slow to a crawl, and nobody walks far. The script now won't start while one's there.
- A page in a tab behind another counts as hidden and draws nothing: each needs a window of its own.
- Headless Chrome plays sound without a tap unless it's told to hold it back (`--autoplay-policy=document-user-activation-required`).
- In a vote, a skip counts: two players voting one way and two bots skipping is a tie, and a tie puts nobody out. The
  test round has one bot.
- After a meeting you stand at the table, and walking one way may go nowhere. The emergency button is pressed within
  3.5 m of the table, so the test walks back to it before calling another meeting.

Not covered yet:
- A real iPhone: adding it to the Home Screen, the icon there, opening full screen and sideways.
- Full screen on a real Android phone: headless Chrome goes full screen, but it has no bars to hide and no screen to
  turn.
- Voice: nothing was said between the two. The mic is a fake one in headless Chrome.
- Really switching apps: the test told the page it was hidden and dropped its link by hand. A real phone may freeze
  the page, or drop it altogether (an iPhone does, in time).
- An iPhone's silent switch.

The scripts are in the scratchpad: `phone/p5.mjs` (with `phone/cdp.mjs`), not kept.

### On real phones

*(Fill in: one line per device: model, browser, what fit, load time, fps at camp on High and on `?q=low`, how hot
after 5 minutes, sound, mic.)*

---

## Sources

- three.js forum: [first-person camera on touch devices](https://discourse.threejs.org/t/how-to-control-a-first-person-camera-on-touch-devices/19080/5),
  [PointerLockControls for touchscreens](https://discourse.threejs.org/t/pointerlockcontrols-for-mobiles-touchscreens/91947),
  [a joystick blocking the camera look](https://discourse.threejs.org/t/orbit-controls-custom-joystick/28187)
- iPhone full screen: [WebKit bug 310661](https://bugs.webkit.org/show_bug.cgi?id=310661),
  [Apple developer forums](https://developer.apple.com/forums/thread/770080)
- Home Screen web apps in iOS 26: [WebKit, News from WWDC25](https://webkit.org/?p=16993),
  [heise](https://heise.de/-10749652)
- [W3C Screen Orientation API](https://www.w3.org/TR/screen-orientation/)
- Performance: [MDN WebGL best practices](https://developer.mozilla.org/en-US/docs/WebGL/WebGL_best_practices),
  [PlayCanvas optimization guidelines](https://developer.playcanvas.com/user-manual/optimization/guidelines/)
