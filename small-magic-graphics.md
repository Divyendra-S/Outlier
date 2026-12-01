# How Small Magic draws its meadow (and what the jungle can take from it)

Notes from taking apart **Small Magic** by @blendi, the featured game on patch.gg (78K plays), whose painted-meadow
look is what the jungle map is reaching for. Looked at on 2026-12-01: the live build (its bundles, downloaded and read)
and its source on Patch's own git server.

- Play: https://patch.gg/play/blendi/small-magic
- Page: https://patch.gg/games/blendi/small-magic
- Source: https://patch.gg/games/blendi/small-magic/source (git: `https://git.patch.gg/blendi/small-magic`)
- The X post that started this (https://x.com/rehan_shei/status/2119855388988518794) is Patch's launch video: a
  montage of its tools (rigging, animation, textures), a wall of its "50,000 open-source assets" and mods of PC games.
  It says nothing about how any game draws; Small Magic is where the look is.

## What Patch is

A site and a Windows app to play browser games and mod PC games, and to build games with a coding agent (a CLI and an
MCP server, an asset library). Each game is a git repo on `git.patch.gg`, open to read and to remix by default. A game
runs in a sandboxed iframe on its own origin (`<hash>-production.patchusercontent.com`), with a small script of
Patch's injected for keys, pointer lock, sign-in and rooms (WebRTC only through Patch's relay).

## Licence: what we may use

| What | Licence | Can we copy it into our repo? |
| --- | --- | --- |
| Small Magic now (2.3.0 on) | "Patch licence": read and remix **on Patch**, credit the maker; nothing taken off Patch without permission | No. Read it, learn the ideas, write our own |
| **Small Magic 2.2.1 and earlier** (last: commit `5a8fc4b`, 27 Nov 2026) | **MIT** | **Yes**, keeping the MIT notice. Already has `src/grass.js`, `src/air.js`, `src/meadow/world.js`: the whole meadow look |
| three-avbd (its physics, `vendor/three-avbd`) | MIT (Steven Bobyn) | Yes |
| The wizard (Mixamo) and the recorded sounds (Sonniss) | Not in the repo; their own terms | No |
| Patch the platform | No public repo found | n/a |

To read the MIT version:

```sh
git clone https://git.patch.gg/blendi/small-magic && cd small-magic && git checkout 5a8fc4b
```

## The stack

- three.js **0.186**, `WebGLRenderer` (WebGL2), no engine, no React. Vite build. One 1.7 MB bundle.
- **No textures for the world at all.** Its licence notes: "there are no models or textures in the repo". Grass,
  leaves, flowers, ground, stone, clouds and sky are drawn by shader code. The only files loaded are the wizard
  (`wizard.glb`, 4 MB), UI pictures (webp) and sounds (ogg).
- Physics for the breaking buildings runs on **WebGPU compute** (AVBD solver, `three-avbd`); drawing stays WebGL. With
  no WebGPU the game just leaves the buildings out.
- On a software renderer (SwiftShader, llvmpipe) it stops and asks the player to turn on hardware acceleration.

## 1. Grass: hundreds of thousands of blades, placed by the GPU

From `src/grass.js` (MIT version):

> There are some hundreds of thousands of them, and they are not planted anywhere: each has a place in a square tile,
> and the tile is laid again and again round the eye, so that wherever one stands the grass is thick underfoot and
> thins with distance into the painted ground, which is the colour the grass was.

- Two layers, each **one draw call** (`InstancedBufferGeometry`, `frustumCulled = false`):
  - near: 300,000 blades, 4 segments, a 30 m tile, fading out 10 to 15 m away;
  - far: 420,000 blades, 2 segments, a 104 m tile, fading 34 to 52 m away;
  - plus 110,000 flowers (an 84 m tile), a stem and a head that faces the eye.
- Each instance has only a random `vec4 seed`. The vertex shader does everything else:
  - **where:** `gW = cell + floor((cameraPosition.xz - cell) / tile + 0.5) * tile`. The tile wraps round the camera,
    so there is always grass underfoot and the JS never places or moves a blade.
  - **height of the ground:** read from a heightmap texture (`tHeight`); what grows there from a "kind" map (`tKind`);
    burnt, frozen, dug from a "state" map (`tState`).
  - **fade:** each blade fades at its own distance (seeded), so there is no line where grass stops; past it, the
    ground is painted the grass's colour.
  - **wind:** gusts from moving noise (`aNoise(gW * 0.055 - wind * time)`, squared), plus a flutter per blade.
  - **bending away from players:** up to 4 pushers in a uniform array.
  - **facing:** a blade's width is turned mostly square to the eye, so it is never seen edge-on.
- Fragment: colour from root to tip ("the meadow's two greens"), lit through when the sun is behind it
  (`pow(max(dot(-view, sun), 0), 2)`), a little sun added where a gust is passing.
- Quality just changes `instanceCount` (grass 1, 0.5, 0.3) and widens blades to make up for fewer of them.

**Ours** (`client/src/world/grass.ts`): blades placed on the CPU into fixed 12 m patches of `InstancedMesh`
(an `instanceMatrix` each), 90 per m², sinking into the ground by 34 m; sway from sines. Theirs puts far more blades
on screen for the same cost, and grass everywhere, not only in the patches we planted.

## 2. Lighting: one sun, its shadow, and its own simple formula

The trick in their shared material factory:

- Every world material is a `MeshLambertMaterial` patched in `onBeforeCompile`, and the patch sets
  `normal = directionalLights[0].direction`. Lambert's result is then nothing but **how much the sun's shadow lets
  through**, read as `outgoingLight.g`.
- Then its own lighting, the same for everything:

  ```glsl
  // a thing's colour under so much sun (0 to 1) and so much open sky (0 to 1)
  vec3 lit(vec3 albedo, float sun, float sky) { return albedo * (uSunCol * sun + uSkyCol * (0.42 + 0.58 * sky)); }
  ```

  "Sun" is the shadow times its own idea of facing (for a leaf, the round crown's normal; for grass, how far up the
  blade). "Sky" is its own ambient occlusion (deep in a crown, the foot of a blade, the floor of a hole).
- Each material type gets `customProgramCacheKey` set by name, so programs are shared and few.
- **One `DirectionalLight`**, casting shadows: 4096² on high, a box of ±84 m. **No point lights at all.**
- Fires light the world through a shader function, not three's lights:

  ```glsl
  // the light of whatever is burning or aglow nearby, at a place
  vec3 lamps(vec3 world) { ... for (int i = 0; i < 4; i++) { ... uLamp[i], uLampCol[i] ... } }
  ```

  Four lamps in a uniform array, switched by a uniform: nothing ever recompiles, and a pixel far from them costs almost
  nothing.
- Shadows are redrawn every frame on high, every 2nd on medium, every 3rd on low.

**Ours:** 12 to 19 `PointLight`s per map, each costing in every lit material's shader, and adding or removing one
recompiles everything (AGENTS.md). Their `lamps()` uniform array is the cheaper way to do our fires, lamps and screens.

## 3. Trees: painted crowns from leaf "dabs"

- Leaves are instanced quads turned to face the camera ("dabs"), each with a seed, a size and the centre of its
  **crown**.
- The fragment shader draws the leaves into the quad: "four to seven of them, each pointed at both ends and a little
  bent" (a shape in maths, no texture). Two other kinds: a spray of needles (pines) and a soft ragged blob.
- Edges: `alphaToCoverage: true` with MSAA, plus `fwidth` smoothing; anything nearly clear is discarded. No alpha
  blending, so no sorting.
- **Lit as the round crown it is part of:** the normal is the direction from the crown's centre, so a whole tree
  shades like a soft ball, darker deep inside and on a bough in another's shadow. With the sun behind, the crown's edge
  glows (`pow(max(dot(-view, sun), 0), 3)`).
- They move: the bough sways, each leaf stirs on it, a gust throws the boughs over.
- Quality: leaf count 1, 0.45, 0.3 with leaves 1, 1.3, 1.5 times larger.

This is most of the "painted" look: soft round masses of colour instead of hard leaf cards.

## 4. Air and sky

- Distance haze, applied in every material:

  ```glsl
  // the air between the eye and a place
  vec3 air(vec3 col, vec3 world) {
    vec3 v = world - cameraPosition; float d = length(v);
    float f = (1.0 - exp(-d * uAirK)) * 0.97;
    vec3 haze = mix(uHaze, uHazeSun, pow(max(dot(v / max(d, 1e-3), uSun), 0.0), 3.0) * 0.6);
    return mix(col, haze, f);
  }
  ```

  Exponential fog, warmer toward the sun.
- Sky: a sphere (radius 3000) with a shader. Clouds from 5 octaves of value noise projected onto a flat layer
  ("heaped clouds with level bottoms, bigger and closer together toward the horizon"), painted in three tones: lit
  where they face the sun, rose in their bodies, blue underneath.
- Far hills: one mesh, "wooded: darker in drifts".
- Stone: moss where it faces the sky, in patches; in shade "grey with a little of the sky in it, and takes some
  warmth up from the grass". Walls are damp and green at their foot.

## 5. After the scene: one pass

- The scene renders into **one multisampled render target** (4 samples on high and medium, 2 on low) with a depth
  texture and **mipmaps**.
- One full-screen shader does the rest, in this order:
  - spell effects (lensing, shock rings, colour splits);
  - **sun shafts**: 24 samples toward the sun, counting where the depth buffer is open sky;
  - **glow without a bloom chain**: it adds mip levels 2 to 6 of the scene's own image, only the part over 0.95:

    ```glsl
    for (int i = 2; i <= 6; i++) glow += max(textureLod(tDrawn, vUv, float(i)).rgb - 0.95, 0.0) * (i < 4 ? 0.14 : 0.22);
    ```

  - grading: near a fire everything is darker and redder; a few spells tint the world;
  - its own tone curve, saturation and gamma:

    ```glsl
    c *= 1.02;
    c *= (1.0 + l / 9.0) / (1.0 + l * 0.62);   // l: luminance
    c = mix(vec3(l), c, 1.16);                 // a little more colour
    c = pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
    ```

- No FXAA, no `UnrealBloomPass`, no `OutputPass`.

**Ours:** scene, arms, UnrealBloom (about 10 passes), finish, FXAA. Their mip-level glow replaces the bloom chain
with a few texture reads in a pass we already have.

**Caution:** AGENTS.md bans multisampling, because a multisampled half-float buffer flickered black on Metal and was
most of the frame's cost. Small Magic depends on MSAA for its leaf edges (alpha to coverage). Before taking that, test
it on a MacBook; without MSAA, use a hard or dithered cut-out for leaves instead.

## 6. Quality that sets itself

| Preset | Pixel ratio | MSAA | Leaves (size) | Shadow map | Shadow redraw | Grass (width) |
| --- | --- | --- | --- | --- | --- | --- |
| high | up to 1.5 | 4 | 1 (1) | 4096 | every frame | 1 (1) |
| medium | 1 | 4 | 0.45 (1.3) | 2048 | every 2nd | 0.5 (1.35) |
| low | 0.75 | 2 | 0.3 (1.5) | 1024 | every 3rd | 0.3 (1.6) |

- **At load** it draws 10 frames (each forced to finish with a 1-pixel `readPixels`), takes the fastest after the first
  two, and steps down while that is over 11.5 ms (high) or 15 ms (medium); far over, it goes straight to low. The
  result is remembered in `localStorage`.
- **While playing** it collects 50 frame times; if the median is over 24 ms twice running, it steps down once more.
- It says so on screen ("Quality: medium · change in Settings"), and `?q=` / `?qv=` in the URL force or tweak it.
- Materials are compiled before play with `compileAsync`.

## 7. What to take for the jungle, in order

1. **Fires, lamps and screens as a `lamps()` uniform array instead of `PointLight`s.** The biggest saving, and no more
   recompiles. Keep one shadow-casting sun.
2. **GPU grass on a tile wrapped round the camera** (two layers, near and far), heights and kinds from textures
   baked at map load, replacing the CPU patches in `grass.ts`.
3. **Canopies as leaf dabs lit as round crowns**, with the sun-shadow-only Lambert trick and a shared `lit()` /
   `air()` chunk for every jungle material.
4. **Glow from mip levels in the finish pass** instead of UnrealBloom.
5. **A load-time benchmark and quality presets** that scale grass, leaves, shadow size and pixel ratio.
6. Sky with flat-bottomed three-tone clouds; haze warmer toward the sun.

Each of these must still follow AGENTS.md (no allocation per frame, shared materials, test all four maps) and be
measured on the moon map and a MacBook.
