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

- [ ] **Landscape only.** In portrait, show a "Turn your phone sideways" screen.
- [ ] **Notches and the home bar.** Add `viewport-fit=cover` to the viewport tag in `client/index.html`, and pad the
      HUD and buttons with `env(safe-area-inset-*)`.
- [ ] **Full height.** Use `100dvh`, so Safari's toolbar doesn't cut off the bottom of the screen.
- [x] **Stop the browser fighting the game.** Set `touch-action: none` on the canvas. Block pinch-zoom, double-tap zoom,
      text selection and the long-press menu during play. (Done in Phase 1, for the canvas and the touch buttons.)
- [ ] **Title screen and lobby, held sideways.** Today they're 2–2.5 screens tall: fit **Create room** and **Join**,
      and the lobby's tabs and **Start game**, on one screen.
- [ ] **The in-game HUD on a phone.** Shrink or fold away the task list, the minimap and the pager, so they don't
      cover the screen or each other, and leave room for the touch buttons. On a small phone the round minimap sits
      under the button cluster, and the task list under the stick. Maybe smaller buttons on short screens: the cluster
      is 256 × 172 px, and looking works anywhere off it. Walking round, the pager sits on the stick (at a console it
      moves out of the way).
- [ ] **Role reveal and meeting.** The reveal panel fits; the meeting's chat box is on screen.
- [ ] **Bigger tap targets** (at least about 44 px) in each of these:
  - the menu and the lobby (colour, character, map, settings)
  - the meeting and voting screen
  - text chat (the keyboard opening mustn't push the screen around)
  - the minimap and its marking
  - the security cameras and the CCTV tapes
  - the replay
  - the role reveal and the end screen
- [ ] The key hints on screen read as button names in touch mode. Done in Phases 1 and 2: the prompt and the action
      buttons (their keys are hidden), cutscenes, panels, the cameras, the consoles' hints and the pager. Left: the big
      map's key ("Tab / M map · click to mark a spot"), the lobby chat's "[Enter] Chat", the menu's key list and the
      Controls window.
- [ ] **Typing by touch.** The lobby's walk-around chat (Enter) only opens from a keyboard: give it a button. (The
      pager got its Page button in Phase 2.) Check the phone's keyboard doesn't push the screen around while typing.

**Done when:** every screen fits and works on a small phone (iPhone SE size) and on a tablet.

---

## Phase 4: speed and heat

Phones are much weaker than laptops and slow down once they get hot. This is the biggest risk.

- [ ] Phones start at **Low** detail. Auto can still step up if the phone holds 60 fps.
- [ ] Check the pixel ratio cap in `adaptive()` (`client/src/post.ts`, top is 1.25 today) on phones.
- [ ] Turn the **30 fps** cap on by default on phones. The option already exists (Graphics → FPS Cap → Low (30)). It
      halves heat and battery use. Say so in the 60 fps rule in `AGENTS.md`, in the same commit.
- [ ] Cut **draw calls and triangles**, not just pixels: a Jungle frame at camp is ~400 draw calls and ~0.9M
      triangles on High (see **Findings**).
- [ ] Thin the grass and leaves further on phones (each map's `detail(level)`).
- [ ] **The town is the problem.** It draws 0.7–1.05M triangles a frame with no fog. Decide whether phones get:
  - a lighter town, or
  - the Jungle or Desert by default.
- [ ] Check memory: loading a map, then another, mustn't crash a phone's tab.
- [ ] Play each map for 10 minutes on a **mid-range Android phone** and an **iPhone**. Note the frame rate at the start
      and at the end, and how hot the phone gets.

**Done when:** every map we allow on phones holds a steady frame rate for a 10-minute round without the phone getting
too hot.

---

## Phase 5: full screen, home screen and voice

- [ ] **Android (Chrome).** The menu already has a Full screen button. In touch mode, go full screen when the player
      taps Play, then `screen.orientation.lock('landscape')`.
- [ ] **iPhone.** Safari can't take a page full screen.
  - The way to full screen is **Add to Home Screen**. Since iOS 26, any site added there opens as a full-screen web
    app by default.
  - Add a web app manifest: name, icons, `display: fullscreen`, `orientation: landscape`.
  - Add the Apple web app tags to `client/index.html`.
  - Show iPhone players a one-time tip: "Add to Home Screen to play full screen".
- [ ] **Sound and voice.**
  - iOS only starts audio after a tap, so the Play tap starts the sound and asks for the mic.
  - Proximity voice works on mobile browsers over HTTPS. Test it with a phone on speaker, and with earphones.
- [ ] **Leaving and coming back.** Switching apps or locking the phone pauses the game. Coming back reconnects to the
      room and puts the player back in.
- [ ] Mixed rooms (phones and laptops together) play a full round.
- [ ] Update the README and the game brief: "plays on phones and tablets".

**Done when:** a phone player can join a friend's room from a link, play a full round with voice, and come back after
switching apps.

---

## Order and progress

| Phase | What | Status |
| --- | --- | --- |
| 0 | Try it on real phones | In progress: emulator pass done, real phones next |
| 1 | Touch controls | Built, passes in Chrome pretending to be a phone; try on a real phone |
| 2 | Tasks on touch | Built, passes in Chrome pretending to be a phone; try on a real phone |
| 3 | Screens at phone size | Not started |
| 4 | Speed and heat | Not started |
| 5 | Full screen, home screen, voice | Not started |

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
