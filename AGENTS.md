# Notes for anyone changing this game (people and coding agents)

Coding agents load this file on every change (Claude Code reads it through `CLAUDE.md`). Keep it short and keep it true:
if you change something it describes, update it in the same commit.

## Performance comes first

The game has to hold a steady 60 fps without heating up a MacBook. It used to lag, flash black and run hot, and getting
it smooth took several rounds of fixes. Most of the damage came from small changes that each looked harmless. Before
you add anything that draws, lights or runs every frame, check it against the rules below, and test it on all five maps
(cyberpunk, jungle, moon, desert, town).

### The frame (`client/src/main.ts`, `client/src/post.ts`)

Each frame goes: scene → what you carry → bloom → finish (tone mapping, the map's colour grade, vignette, grain) → FXAA → screen,
through one half-float buffer.

The jungle, the town and the desert are drawn the painted way (`world/painted.ts`, after Small Magic's meadow): no bloom pass. Their
glow comes from the scene buffer's own mip levels, read in the finish, along with shafts of sunlight (`post` on the
theme; `painted()` in `main.ts` turns the mip levels on for those maps only).

- No multisampling: no `antialias: true` on the renderer, no `samples` on the composer's targets. On Metal a
  multisampled half-float buffer flickers black, and it was most of the frame's cost. FXAA does the edges.
- No `OutputPass`: the finish pass already tone-maps, so adding one would tone-map twice.
- Don't add full-screen passes lightly: each one reads and writes every pixel. Fold a new screen effect into the finish
  shader instead.
- Only the resize handler and `adaptive()` in `post.ts` call `setPixelRatio` / `setSize`. `adaptive()` lowers the
  resolution when frames run long; resizing anywhere else flickers.
- `detail()` in `post.ts` sets a detail level (high, medium, low). The menu's Detail button picks Auto or a fixed level
  (`?q=high|medium|low` picks for one visit). Auto judges the first second of play, steps down if frames stay slow, and
  tries a step up after ~20 s at a steady 60 (waiting longer each time a step up proves too much). A phone or a tablet
  (`handheld` in `touch.ts`) starts Auto at low. The map's `detail(level)` thins what it can do without (the grass and
  leaves; the moon's pebbles).
- Keep the 60 fps cap at the top of the animation loop (otherwise a 120 Hz screen draws twice as often, for twice the
  heat). Don't start a second `requestAnimationFrame` loop; hook into the existing one.
- A phone or a tablet is capped at 30 (Graphics → FPS Cap: Auto picks Low (30) there): half the heat and the battery.
  `adaptive()` and `detail()` judge frame times against 60 a second, so the loop halves them under the 30 cap (`pace`).
  Anything new that judges frame times does the same, or the cap looks like a slow GPU.
- The camera's projection is rebuilt only when its far plane moves (`main.ts`), not every frame. Whatever changes
  `camera.fov` or `camera.near` calls `updateProjectionMatrix()` itself, when it changes (as `zoom()` in `dock.ts` does),
  or the change never shows.

### Shadows are drawn once

`renderer.shadowMap.autoUpdate` is `false`. The shadow map is drawn when a map loads and when `shadowsChanged()` is called.

- Anything that moves must not cast a shadow, or its shadow stays behind where it started. Set `userData.noShadow = true`
  on it or on a group around it (children inherit it). People don't cast shadows; they have a soft blob at their feet.
- If you change still geometry after load (like the wreck repairs), call `shadowsChanged()` once afterwards.
- Never redraw shadows every frame: no `autoUpdate = true`, no `needsUpdate` in the loop. (Cutscenes already do this
  while they play.)
- No new shadow-casting lights. Each map has one directional light that casts; every extra one renders the whole map again.

### Lights

Every light in the scene is evaluated in the shader of every lit material.

- Give every `PointLight` / `SpotLight` a range (the `distance` argument). Pixels beyond it skip the light entirely (a
  shader patch in `main.ts`). A light with range 0 reaches everything, so it costs everywhere.
- Don't add or remove lights mid-game: changing the number of lights recompiles every material, which freezes the game.
  Change `intensity` instead (0 costs nothing).
- For things that glow (neon, screens, lamps), use an emissive or `MeshBasicMaterial` with a `glow()` colour from
  `world/kit.ts`, and bloom makes it read as light. Add a real light only where a room needs lighting.
- Maps have 12–19 point lights now. Don't push that much higher.
- The jungle, the town and the desert have none: their room lights and fires are `lamps()` in their shaders (`paintLights()` in `world/painted.ts`,
  `shade` on the theme), up to 32 (the town uses 27, the desert 18 with its torches, the jungle 12), read back from the same `PointLight` objects each frame (so `main.ts` dims and
  flickers them as usual) but never added to the scene. A new light on those maps goes in that list, not into the scene.

### Shaders and materials

Each new kind of material (its type, flags, textures, defines) is a new shader program. A program is compiled the first
time it's drawn, which shows up as a visible freeze.

- Create materials when the map loads, not on first use mid-game. `load()` in `main.ts` precompiles everything in the
  scene, plus a crew member, with `compileAsync`. Something that only appears later (an effect, a prop) should be added
  to the scene at load with `visible = false`; it's compiled with the rest and never drawn.
- Share materials between meshes. Don't make one per mesh, and never one per frame.
- At runtime, change uniforms and colours, not what the program is built from: no `material.needsUpdate`, no adding a
  `map`, no toggling `transparent` / `flatShading`, no turning fog on or off.
- Maps compile 32–76 programs now.
- The town's houses and props are all one material (`world/pieces.ts`, after spacify's town): each look (stone,
  timber, tile...) is a vertex attribute, not a material, and everything still is merged into a few meshes. Add to
  the `Builder`, don't make materials for new props. (Its task props are the jungle's, in `world.ts`: three shared
  materials.)

### No NaNs (the black flashes)

A single NaN or infinite pixel becomes a black square once bloom blurs it. The usual cause is normalizing a
zero-length vector.

- Geometry needs nonzero normals. World geometry is cleaned in `buildWorld()` (`world.ts`), and `main.ts` patches three's
  shaders to survive zero normals. Geometry built outside the world (characters, effects) isn't cleaned: give it proper
  normals (`computeVertexNormals()`) and no zero-area triangles.
- In custom GLSL, guard `normalize`, division, `pow`, `log` and `sqrt` against zero or negative inputs.
- The shader patches in `main.ts` (`THREE.ShaderChunk.… .replace(…)`) and `tameBloom()` in `post.ts` match three's
  source text. If three is upgraded and that text changes, they silently do nothing. After upgrading three, check that
  each one still matches.

### Geometry and draw calls

- The meadow grass (`world/grass.ts`, jungle and town) is placed on the GPU: a tile of seeded blades laid round the eye, heights from a
  map baked at load. Every blade in the tile runs the vertex shader each frame, so keep its counts down; the shader
  drops blades out of view or past their fade before the costly part.
- Many copies of one thing: `instances()` (one draw call). Many hand-built quads in the same material: `surfaces()`
  (one mesh per material). Both are in `world/kit.ts`.
- Copies spread over the whole map (trees, bushes): `tiled()` cuts them into tiles, so tiles off screen are skipped.
  The jungle and the town move tiles past your haze to layer 1, which only the sun's shadow camera and the security cameras see
  (their shadows survive a redraw), and show cheap stand-ins in their place so the sky doesn't show through. Use
  layers for this, not `visible = false`: a hidden mesh drops out of the next shadow redraw.
- The town and the desert have no fog (`sight` on their maps in `shared/maps.ts`; only "lights out" brings one in), so
  most of the town is in view from the green, its trees in full: 0.7–1.05M triangles a frame. Nothing there is
  hidden by distance, so check what you add from across the map, and from the lookout.
- Keep transparent surfaces few and small: they're sorted, drawn back to front, and overdraw.
- Only one map exists at a time; the old one goes through `dispose()`. Anything created outside the map's group
  (textures, materials, render targets) has to be disposed on a map change too.
- A sky or anything else used for reflections (`envMap`) gets a blurred copy from three, which three frees with it only
  if it takes it for a still texture. A render target's texture counts as changing, and its copy stays till the page
  closes, unless its `pmremVersion` goes back to 0 (as `skybox()` in `world/kit.ts` does): 65–150 MB a map load.
- Moon and the town are the heaviest maps (about 620 and 980 meshes, 300 and 460 shadow casters; most of the town's
  are its woods' tiles and their stand-ins). Test on both.

### The town's open ground

The town is open: its last area (`kind: 'field'`, named Hall) makes floor of all the ground nothing else takes. What
stands on it is data in `shared/maps.ts` (`houses`, `gates`, `woods`, lane walls, `hills`), and `grid()` works out from
that alone which cells are blocked (`stands`) and where each tree grows (`plants`). The server, the bots, the 3D world
and the minimap all read the same answer, so nobody walks through a house on one screen that's there on another.

- Put a house, wall or tree there, not just in `town.ts`: what's only drawn isn't in the bots' way.
- Small solid props (`solid()` in `world/vale.ts`, where the outlying places are built) do block players but not bots:
  keep them off the lanes and don't close a gap with one.
- `maps.test.ts` checks that all the ground can be reached and that no house overlaps a place.
- The sun's shadow map is 3072 px for a map this size (`big` in `world.ts`), 2048 for the others.

### Per-frame code

The animation loop and every `update()` run 60 times a second.

- Don't allocate in them: no `new THREE.Vector3()`, arrays or closures per frame. Reuse temporaries made once, at
  module level.
- No `scene.traverse` per frame. Keep a list of the things to update.
- No DOM layout reads (`getBoundingClientRect`, `offsetWidth`) per frame. Update DOM text only when it changes.
- No `backdrop-filter` on UI panels over the canvas: the browser re-blurs the game behind them every frame.

### Other players

Remote players are drawn 130 ms behind the server and interpolated, position and facing (`net.ts`). Don't set an
avatar's position or rotation straight from a server update; it will stutter at the server's 20 Hz. Feed the targets
the interpolation reads.

The live server is far away (350 ms there and back), so one lost packet holds up half a second or more of them, which
then arrive together. Test anything about movement over a link like that, at a run (Shift), not only on localhost.

- The server's slack (`BURST`, `LEASH` in `game.ts`) is in seconds of running, not metres: anything that makes people
  faster has to keep it so, or they're pulled back.
- Don't send `teleport` to people who weren't moved: it puts a runner back where the server last heard they were, 2 m or
  more behind. Send it through `snapBack()`, so packets already on their way are ignored (`placed()`).
- A slow tick freezes every room on the server. Bots' ways are worked out in `bots.ts`: `warm()` does the one-off part
  at startup (after `listen`, in slices: the deploy fails if the server doesn't answer within 2 s), and a route on the biggest map takes up to ~4 ms.

Players can look like one of the figures in `client/src/people/` (picked in the lobby, `figures.ts`): skinned glTF,
fetched when someone in the room picks one, its shader warmed when it arrives (`onFigure` in `main.ts`). They came at
300k triangles and 2048 px maps and were cut to 12–30k and 1024 px; keep any new one that light. A figure's skin is
never raycast (an invisible capsule stands in), and its walk is its own clip, set from the stride, one `mixer.update(0)`
a frame.
The ninja's lobby pictures are painted from the figure itself, in each colour, once when it arrives (`paint()` in
`figures.ts`), by a small renderer of their own that's thrown away after: never by the game's renderer.

### The helicopter

The jungle's helicopter is a model (`client/src/vehicles/huey.glb`, 13k triangles; built by `world/heli.ts`), and there's
one a map: the same group stands on the pad, flies the intro and the ending (`story.ts`), and is found wrecked in
between. Don't make a second one for a cutscene.

- Its meshes and materials are made with the map, with blank textures and nothing to draw, so its shaders compile with
  the rest; the model's geometry and textures slip into them when it's fetched (`ready`, then `shadowsChanged()`). A new
  part goes in there too (`part()`), before `ready`.
- Damage is the `soot` uniform and which parts show (`repair()` in `jungle.ts`), never another material. Above `DISC`
  rad/s a blur disc stands in for the blades.
- No trees in reach of its rotor (`clear()` in `jungle.ts`); `park()` leaves the blades along the clearing.
- It's CC BY 4.0: the Credits line in the menu (`client/index.html`) has to stay as long as the model ships
  (`vehicles/LICENSE.txt`).

### The balloon

The town's hot-air balloon is a model too (`client/src/vehicles/balloon.glb`, 13k triangles; built by
`world/balloon.ts`): it flies everyone in (`arrival()` in `story.ts`), then drifts over the mere, where the telescope
task looks for it. Both vehicles come in through `world/model.ts`; what's said above about the helicopter's meshes,
`ready` and the Credits line goes for this one too.

- Its burner is no light: it's the `burn` uniform in its own materials (and `rim` on the people aboard, put back after).
  The sun through the cloth is in there as well.
- It never casts a shadow (`noShadow`), so its cutscene doesn't redraw them, unlike the helicopter's.
- It's drawn at most 78 m off, smaller to match, so it fits in `camera.far`; the map's haze is switched off in its
  shaders for a light one of its own (`veil`). `fog: false` won't compile on the painted maps' lit materials.
- Where it drifts goes by the clock (`Date.now()`), so it's in the same place on every screen.

### Checking a change

In the dev build (`npm run dev`), the browser console has `renderer`, `scene`, `composer` and `quality`:

```js
renderer.info.programs.length // shader programs: should grow only when a map loads
let m = 0, c = 0, l = 0; scene.traverse(o => { if (o.isMesh) m++, o.castShadow && c++; if (o.isLight) l++ }); ({ meshes: m, casters: c, lights: l })
```

Then walk each map for a minute with Chrome DevTools open (Performance, or Rendering → Frame Rendering Stats). Look
for frames over 17 ms, and for stutters when turning a corner or opening a task. If the Mac's fans spin up where they
didn't before, something per-frame got expensive.

On a phone, with no DevTools, add `?fps` to the address: the corner shows the frames drawn a second, the longest gap
between two, the resolution and the detail level, once a second.

## Keys and touch

The game plays with a keyboard and mouse, or by touch on a phone or tablet (`touch.ts`). Touch mode comes on with the
first touch and goes off when a real mouse moves.

- What each key does is a function in `does` (`main.ts`), and the touch buttons call the same ones. A new action goes in
  `does`, with its key and its button, never only in the keydown handler: otherwise the two drift apart.
- A touchscreen has no pointer lock. `Controls` (`player.ts`) counts itself locked while you play, so
  `player.controls.isLocked` and its lock and unlock events still mean "in the game, not in a menu or a panel". Wait on
  those, not on `document.pointerLockElement`, which a touchscreen never sets. (Only the pager's Y still reads it: by
  touch the pager has a Page button.)
- The stick and the look are moved by pointer events, not in the frame. The buttons are the action bar's own (`#actions`),
  lit by the same `act()` calls. Anything only for touch gets the `touch-only` class, anything only for keys `keys-only`.
- By touch the buttons are icons (the sprite before `#actions` in `index.html`); their words stay in a `span`, for the
  prompt and `splash()` to name them by. A new button gets an icon there too. Use's icon follows what it'll do
  (`USE_ICON` in `main.ts`), Q's and F's the role (`hud.ts`).
- The player can move, size and fade the stick and each button (Settings → Edit touch layout, `layout.ts`), kept on the
  device. With nothing saved the bar keeps its grid; saved, each button sits on its own (`body.laid`), except at a
  console, where they go down the side as ever. A new button goes in `CONTROLS` there, or it can't be moved.
- Name keys as `[Q]` in the prompt and in `splash()` lines: by touch the prompt drops them, and a splash names the button
  instead ("Shoot", for the sheriff). Anywhere else, a key's name goes in a `keys-only` span, with a `touch-only` twin
  if the line needs one.
- At a console by touch there's no crosshair: the first finger on the screen is the pointer (`dock.point()`). The ray is
  cast from it, a touch that just misses gets the nearest part, and its drag across the panel reaches a rig as `dx`/`dy`,
  as the mouse's would. Use reads Back. A rig's hint is reworded for touch in `dock.hint()` (`HAND`): write hints with
  `[Click]`, `[Drag]` and `Hold [Click] on`, and anything else that names a key or the mouse goes in that list.
- A phone is held sideways: by touch, held upright, a "Turn sideways" screen covers the lobby and the game (`#turn`; the title
  screen stays readable upright so visitors can join or create a room first). Short screens (`max-height: 540px`, a phone held sideways) have their own layout in `index.html` (the title screen's and the lobby's
  beside their styles, the rest at the end): the title screen in two columns; the lobby's tabs and its Start stay on
  screen and the view between them scrolls; the meeting, the replay, the tapes and the panels fill the screen and scroll
  inside; in the game the buttons, the task list and the minimap shrink. Check
  anything new that's a window, a panel or a row of buttons at 667 × 330 (an iPhone SE held sideways, in Safari).
- By touch, anything to press is at least 44 px. The page runs under a phone's notch and home bar
  (`viewport-fit=cover`): anything at an edge stays clear of them with `max(16px, var(--sl))` and the like (`--sl`,
  `--sr`, `--st`, `--sb`: the safe-area insets). A text box by touch has 16 px type (smaller, and an iPhone zooms in to
  type). In the game, keep one high on the screen while it's typed in, out from under the keyboard: the pager and the
  walk-round chat go up top, and the meeting's sits above its chat.
- A finger counts as a click as it lifts, not as it lands: whatever a browser allows only on a click (sound, a voice
  playing, full screen) waits for `pointerup` or `click` by touch. A `tap()` button fires as the finger lands, too early.
- By touch, full screen comes on with a touch, held sideways where the browser can (Android), and with the next touch
  again when the phone takes it away (another app, the screen locked), till the player leaves it (the button, or Back:
  `goFull()` in `main.ts`). Each time, the browser shows its own note on how to leave it, bottom centre; no page can shorten or move
  that, so by touch the lobby's Walk around and Start sit in the bottom corners, clear of it (keep anything vital there
  out of the middle).
  Where it's refused (an app's own browser, opened from a link), the game says so and stops asking. An iPhone can't take a
  page full screen: added to its Home Screen, the game opens full screen (`client/public/manifest.webmanifest` and the
  tags beside it in `index.html`), and the title screen says so once. The icons are `icon.svg` drawn as PNGs; change one, redraw the rest.
- A phone puts the game away often (another app, the screen locked). Hiding the page lets go of whatever's held, as a
  blur does (`main.ts`); a dropped link says Reconnecting…; the server keeps a dropped player's seat for 90 s (`GRACE`
  in `server/src/index.ts`), and past that, the menu says why.
- Back (a phone's back button or swipe, the browser's) in a room doesn't drop you out: a spare history entry, pushed as
  you go in (`renderRoom()` in `lobby.ts`), takes the first press, which says so; a second within 3 s leaves, as Leave's
  second click does. Whatever changes the address in a room keeps `history.state`, or the spare entry is lost. Leaving
  from mid-game (Back, or being removed) closes whatever's open through `onLeave` (`main.ts`).
- Test it in Chrome's device toolbar with a phone selected: touch is emulated there.
