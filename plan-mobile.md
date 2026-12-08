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

- [ ] **Split actions out of the keys.** Turn the big `keydown` handler in `main.ts` into named actions: `use()`,
      `kill()`, `report()`, `vent()`, `sabotage()`, `openMap()`, `talk()` and so on. Keys and touch buttons call the
      same functions, so they can't drift apart.
- [ ] **Touch mode.**
  - Turn it on when the first input is a touch (`pointer: coarse`, or the first `pointerdown` has
    `pointerType === 'touch'`).
  - Turn it off again as soon as a real mouse moves, so an iPad with a keyboard and mouse plays the laptop way.
  - In touch mode, "Play" doesn't capture the mouse. The game counts itself as captured, so the existing `isLocked`
    checks still pass.
  - No "Click to continue" after a cutscene, a panel or the map in touch mode: the game just carries on. The lobby's
    **Walk around** works too.
  - A **Skip** button on cutscenes, in place of "Space skip".
- [ ] **Left joystick: walk.** Drag in the bottom-left area. Push it all the way to run. It feeds `player.update()` in
      place of WASD, with an analog speed (a small push walks slowly).
- [ ] **Right half: look.** Drag anywhere on the right half to turn the camera, the same way `PointerLockControls` does
      (yaw and pitch, clamped so you can't look past straight up or down).
- [ ] **Multi-touch.** Track each finger by its pointer id. One finger moves while another looks, and the joystick
      never takes the look finger.
- [ ] **Buttons.**
  - Always shown: **Use**, **Jump**, **Map**, **Talk**, and **Menu**.
  - Shown only when they can be used: **Report**, **Kill**, **Vent**, **Sabotage** or **Guard**, **Examine** and
    **Hack**.
  - Each button is labelled with what it will do now (for example "Fix wiring" or "Report Blue"). Reuse what the HUD
    hint already works out.
- [ ] **Follow AGENTS.md:**
  - No `backdrop-filter` on the buttons.
  - No layout reads each frame.
  - Change a button's DOM only when its state changes.
  - No allocations in the frame loop.
- [ ] Update `AGENTS.md` and the README's controls section in the same commit.

**Done when:** on a phone you can walk around the Jungle, look, run, jump, and press Use, Report and Kill. Laptops play
exactly as before.

---

## Phase 2: tasks on touch

- [ ] In a task panel, **aim from your finger**: cast the ray from the touch point instead of `CENTER` in `dock.ts`.
      A tap is a press and release, and a held finger is "down".
- [ ] Panels that grab the mouse (`rig.grab`) take their `dx` and `dy` from the finger's drag.
- [ ] A **Step away** button stands in for "WASD to step away".
- [ ] Go through every task (`client/src/rigs.ts`) on a phone. Each one has to work with a finger and be big enough to
      hit. The card swipe and the sluice drag should feel natural.
- [ ] Two-person tasks and the code keypad work by touch.

**Done when:** a phone player can finish every task on every map.

---

## Phase 3: screens and menus at phone size

- [ ] **Landscape only.** In portrait, show a "Turn your phone sideways" screen.
- [ ] **Notches and the home bar.** Add `viewport-fit=cover` to the viewport tag in `client/index.html`, and pad the
      HUD and buttons with `env(safe-area-inset-*)`.
- [ ] **Full height.** Use `100dvh`, so Safari's toolbar doesn't cut off the bottom of the screen.
- [ ] **Stop the browser fighting the game.** Set `touch-action: none` on the canvas. Block pinch-zoom, double-tap zoom,
      text selection and the long-press menu during play.
- [ ] **Title screen and lobby, held sideways.** Today they're 2–2.5 screens tall: fit **Create room** and **Join**,
      and the lobby's tabs and **Start game**, on one screen.
- [ ] **The in-game HUD on a phone.** Shrink or fold away the task list, the minimap and the pager, so they don't
      cover the screen or each other, and leave room for the touch buttons.
- [ ] **Role reveal and meeting.** The reveal panel fits; the meeting's chat box is on screen.
- [ ] **Bigger tap targets** (at least about 44 px) in each of these:
  - the menu and the lobby (colour, character, map, settings)
  - the meeting and voting screen
  - text chat (the keyboard opening mustn't push the screen around)
  - the minimap and its marking
  - the security cameras and the CCTV tapes
  - the replay
  - the role reveal and the end screen
- [ ] The key hints on screen ("[E] Use", "[R] Report") read as button names in touch mode.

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
| 1 | Touch controls | Not started |
| 2 | Tasks on touch | Not started |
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
