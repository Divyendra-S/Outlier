# Plan: the desert map (Sands of Giza)

**The idea:** An expedition camp at an oasis on the Nile, in the last light of dusk, under a rising full moon. The Great Pyramid stands over the valley, with the Sphinx in front of it. You can walk **inside the pyramid**: up the Grand Gallery to the King's Chamber, and down a sloping passage to a buried **treasury** full of gold. From the treasury, the **catacombs** run under the dunes to the dig site. A well at the oasis drops straight down into them.

It is a normal round: same roles, tasks, kills, meetings, votes, sabotage and vents. There is no story cutscene (that stays a jungle thing for now). It becomes the fourth map in the lobby.

---

## 1. Layout

About 96 x 80 m. North is the top (low z). The Nile runs along the north edge, and a ridge of dunes runs across the south. The pyramid is in the west and faces east to the Sphinx, as at Giza.

```
 N  ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~ THE NILE ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
        [Pump House]--------[ Dock ]--------------------[Dig Office]
             |                  |                             |
        north ramp          [ OASIS ]------------------- [ Temple ]
         /\  |  /\          (spawn, the well)                 |
        /  Antechamber \        |                             |
       / Grand  |  desc. \   [Sphinx]                    [Dig Site]  (open pit)
      /  Gallery | passage\     |                             |
     / King's    Treasury  \----+                             |
     \ Chamber  (below)    /                                  |
      \__________|________/                                   |
     scaffold    \~~~~~~~~ catacombs, under the dunes ~~~~~~~~/
     down the       |
     south face  [Catacombs]--- the well hoist, up to the Oasis
 S  ............................ dune ridge ................................
```

### Levels
| Level | Height | Where |
|---|---|---|
| King's Chamber | 9 m | High inside the pyramid. |
| Antechamber and pyramid entrance | 3 m | Partway up the north face. A stone ramp goes up to it from the ground. |
| Ground | 0 m | Oasis, Dock, Pump House, Temple, Sphinx, Dig Office. |
| Dig Site | -2.5 m | An open excavation pit. |
| Catacombs | -3 m | Under the dunes. |
| Treasury | -4 m | Under the pyramid. |

**Why it works with our engine:** the world is a heightfield, with one floor per 1 m cell, so floors can't stack. Everything underground therefore sits under **land** (the pyramid's mass and the dune ridge) and never under another floor. This is the same trick the jungle uses for the caves through the mountain and the city uses for its underpass. Inside the pyramid, each chamber and passage has its own cells. The pyramid's sloped outside is just a mesh drawn over its land.

---

## 2. Rooms

Eleven rooms, the same count as the jungle. Each one has at least two ways in.

| Room | Height | What it is | Ways in |
|---|---|---|---|
| **Oasis** (spawn) | 0 | Palm trees round a pool, the expedition tents, the meeting table under a canvas awning, a stone well with a rope hoist. | Dock, Sphinx, Temple, **well hoist** down to the Catacombs |
| **Dock** | 0 | A wooden jetty on the Nile with feluccas (sail boats) and crates. | Oasis, Pump House, Dig Office (river path) |
| **Pump House** | 0 | A brick shed of diesel pumps that drain the tomb. | Dock, the pyramid's north ramp |
| **Dig Office** | 0 | A canvas HQ: maps, a radio mast, the camera monitors. | Dock, Temple |
| **Temple** | 0 | A hypostyle hall: rows of fat painted columns under a stone roof (roofed, like a cave), an obelisk outside, the stone map table. | Oasis, Dig Office, Dig Site |
| **Sphinx** | 0 | Between the great lion's paws, with a small stele (an inscribed stone) between them. | Oasis, the causeway to the pyramid's north ramp |
| **Dig Site** | -2.5 | An open pit with scaffolding, sieves, rope lines and half-dug statues. | Temple (a ramp down), the Catacombs tunnel |
| **Antechamber** | 3 | Just inside the pyramid's entrance, lit by work lamps. | The north ramp (outside), the Grand Gallery up, the passage down |
| **King's Chamber** | 9 | Granite walls and the pharaoh's sarcophagus. | The Grand Gallery, the **robbers' hole** out of the south face, with a scaffold stair down it |
| **Treasury** | -4 | The "money": piles of gold, chests, statues and a golden mask, lit gold. | The sloping passage down from the Antechamber, the Catacombs tunnel |
| **Catacombs** | -3 | Rock-cut corridors with mummies in wall niches and painted coffins. | The Treasury tunnel, the Dig Site tunnel, the **well hoist** up to the Oasis |

### The connecting passages (trails)
- **North ramp:** stone steps up the pyramid's north face, from 0 to 3 m, out in the open.
- **Grand Gallery:** a tall corridor inside the pyramid (roofed) that climbs from 3 to 9 m to the King's Chamber.
- **Descending passage:** a narrow roofed slope from 3 down to -4 m, to the Treasury.
- **Robbers' hole and scaffold:** a short tunnel from the King's Chamber out to the south face, then a wooden scaffold stair down the face from 9 to 0 m. It is the second way out, and it looks out over the whole valley.
- **Catacombs tunnels:** Treasury to Catacombs (-4 to -3 m) and Catacombs to the Dig Site (-3 to -2.5 m), all roofed, under the dunes.
- **Causeway:** a stone road from the Sphinx to the foot of the north ramp.
- Sand paths for everything else.

### The well hoist
This reuses the existing `lift` (the moon's ship lift and the city's spire lift). The shaft stands at the well in the Oasis, with one stop at the Oasis (0 m) and one at the Catacombs (-3 m). It is labelled *the catacombs* going down. It is a fast but exposed shortcut between the spawn and the underground.

---

## 3. Tasks, vents, sabotage

### Tasks (about 20, all using our existing minigames)
| Room | Task | Minigame |
|---|---|---|
| Oasis | Draw water from the well | hold |
| Oasis | Pack the camel bags | order |
| Dock | Load the felucca | order |
| Dock | Mend the sail rigging | wires |
| Pump House | Prime the pumps | wires |
| Dig Office | Sign the dig permit | swipe |
| Temple | Read the wall carvings | glyphs |
| Temple | Light the oil lamps | simon |
| Sphinx | Translate the stele | glyphs |
| Sphinx | Brush sand off the paws | hold |
| Dig Site | Sift the sand | hold |
| Dig Site | Label the finds | order |
| Antechamber | Check the work lamps | wires |
| King's Chamber | Open the sarcophagus | hold |
| King's Chamber | Match the cartouches | glyphs |
| Treasury | Count the gold | order |
| Treasury | Photograph the mask | simon |
| Catacombs | Rewrap a mummy | hold |
| Catacombs | Map the tunnels | simon |

### Vents: the pyramid's "air shafts" and old burial shafts
| Group | Rooms |
|---|---|
| 0 | King's Chamber, Temple, Dig Office |
| 1 | Treasury, Oasis, Dock |
| 2 | Catacombs, Sphinx, Pump House |

Each group links the underground or inside of the pyramid with the surface, so a saboteur can strike deep in the tomb and come up somewhere else.

### Sabotage
| Kind | Fix | Where | Flavour |
|---|---|---|---|
| Lights | Reset the floodlights (switches) | Antechamber | The work lights die all over the dig. Inside the pyramid it goes pitch black. |
| Comms | Reboot the radio (wires) | Dig Office | |
| Meltdown | Hold the pump valve (2 panels at once) | Pump House | "The tomb is flooding": the pumps fail and the Nile is coming in. Same timer and rules as the generator. |
| Doors | Stone slabs grind down over the doorways | Any room | Same as today, with a stone look. |

### Screens and cameras
- Camera monitor: in the **Dig Office**. Admin map table: in the **Temple** (carved stone).
- The four cameras:
  - Oasis: the well and the way to the Sphinx's paws.
  - King's Chamber: up the gallery from the Treasury.
  - Catacombs junction.
  - Temple.

---

## 4. How it looks and sounds

- **Light:** dusk. A deep blue sky with an orange band low in the west, and a big moon rising in the east as the one shadow-casting light. Torches and work lamps light the inside of the pyramid and the catacombs.
- **Ground:** pale sand with low dune hills (`relief`) between the areas. The dune ridge in the south is tall, and the catacombs run under it.
- **Great Pyramid:** about 36 x 36 m and 22 m tall. Limestone blocks, with the north ramp cut into the face and the scaffold on the south face. Two small queens' pyramids beside it are decoration only.
- **Sphinx:** a big blocky lion lying down, about 27 m long, with its head facing north to the oasis (the paths into its court all come from the north).
- **Inside the pyramid:**
  - Sandstone blocks with painted hieroglyph bands, drawn on canvas like our other textures.
  - The King's Chamber is in granite.
  - The Treasury glows gold.
- **Catacombs:** rough-cut rock, niches with wrapped mummies, painted coffins, cobwebs.
- **Backdrop:** a ring of dunes and far-off pyramids on the horizon, plus palms along the Nile.
- **Props:** palms, tents, camels lying down (static), crates, amphorae, obelisks, feluccas, columns, scaffolding, sieves.
- **Lobby blurb:** *"An expedition camp on the Nile at dusk. Climb inside the Great Pyramid, find the pharaoh's gold, and get lost in the catacombs under the dunes."*
- **Accent colour:** sand gold (`#e8b860`).
- **Sound:**
  - Ambience: a dry desert wind with sand hissing and the odd distant camel or jackal. Underground it is quieter, with dripping.
  - Footsteps: a soft sand crunch outside, and the stone "step" inside (like the jungle's leaves against its caves and bridges).

---

## 5. What we build

| File | Change |
|---|---|
| `shared/maps.ts` | `'desert'` added to `MapId`. The `desert` map: areas, trails, land (pyramid, dunes, river), stations, vents, fixes, screens, cams, `lift` (the well). |
| `client/src/world/desert.ts` (new) | The theme: sky, materials, pyramid and sphinx meshes, the inside of the tomb, props, backdrop, torch flicker in `update`. |
| `client/src/world/world.ts` | Register `desert` in `THEMES`, and set how far it draws (`M`). |
| `client/src/sound.ts` | Desert ambience, and sand footsteps. |
| `client/src/main.ts` | Sand footsteps outside (like the jungle's leaves). |
| `client/src/ui/lobby.ts` | Desert blurb. The four cards sit 2 x 2 in the existing grid. |
| `client/index.html` | `body[data-map='desert']` accent colour. |
| `server/src/maps.test.ts` | Nothing new: the existing tests already run over every map (reachable floor, smooth trails). |
| `server/src/game.test.ts` | One check that the host can pick the desert. |

### Things to watch while building
1. **The pyramid's land and its mesh.** Land is drawn as a flat top at its height. Inside the pyramid footprint, that top has to be hidden (or the land stepped) so it doesn't poke through the sloped faces. The land must also stand higher than every chamber ceiling (9 m plus the cave height) so the chambers have proper walls and roofs.
2. **Tunnel roofs under the dunes.** A cave's roof sits 3.4 m above its floor, so every tunnel and the Catacombs must run under land that is tall enough (the dune ridge) for the roof to stay hidden.
3. **Dead ends.** No room has only one way in. The King's Chamber has the robbers' hole for that reason.
4. **The scaffold stair on the south face** must not cross any chamber's cells (one floor per cell).
5. **Performance:** keep torches to a few real lights, and fake the rest with glowing sprites.

---

## 6. What does NOT change
- Roles, tasks (only new task names), kills, meetings, votes, sabotage rules, vents, win rules.
- The other three maps.
- No story intro or outro for this map (it could get one later, like the jungle's crash).

## 7. Order of work
1. The map data in `shared/maps.ts`, with the tests passing (reachable floor, smooth trails).
2. A plain theme first: sand, walls, the pyramid's mass, to walk the layout and fix the flow.
3. The pyramid and Sphinx meshes, and the inside of the tomb.
4. Props, backdrop and lighting.
5. Sound, the lobby card and the blurb.

## 8. Open questions
1. **Name:** *Sands of Giza*.
2. **Time of day:** dusk is planned, so it looks different from the three night maps. Should it be full daylight instead?
3. **Climbing to the top of the pyramid:** not possible with one floor per cell, because the chambers are under it. The scaffold on the south face is the highest point you can stand on.
