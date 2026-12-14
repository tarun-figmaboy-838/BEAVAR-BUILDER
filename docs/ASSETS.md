# Assets

The scenery and mechanical crane parts are cut from the supplied sheets. The enlarged three-quarter cabin is newly generated raster artwork; the cab operator is the learning section's beaver. The triangle frames are drawn in code from exact vertices (`js/gameplay/frame-shapes.js`, on request), so the shape on screen is exactly the shape the maths tests check, with the PDF's tick marks, angle arcs and right-angle square. Otherwise nothing is redrawn as vectors except the truss: navy 3D steel tubes and gold-bolted joint plates laid on a camelback truss (`js/data/bridge-geometry.js`: Warren triangles and verticals under a five-sided top chord, quay to quay), with a darker copy of the outer frame standing behind it for depth (the far side of a through-truss), and the yellow joystick and the PICK / DROP button, which were redesigned on request.

The source sheets were removed from the working tree to keep the project small; they are still in git history (`git checkout 0ca8ab7 -- ASSET assets/images/bever.png "assets/images/crane kit.png"` brings them back).

| Used as | File(s) | Source sheet |
|---|---|---|
| Canal construction site (city skyline, quays with site machinery and fences) | `images/background/canal.png` | Figma AI, fitted to the bridge with one uniform scale; the road slab is painted on across both abutments so the deck runs straight onto land |
| Option platform | `images/bridge/yard-platform.png` | `Glossy Yellow Hazard Stripe Platform.png` (supplied) |
| Road deck: the road's top face and a pale concrete slab face, one repeating tile from abutment to abutment | `images/bridge/deck-tile.png` | road face from the supplied deck art; the slab face drawn procedurally (it was a navy girder, which merged with the navy truss) |
| Piers: three square concrete columns pressed to the slab, under the bottom-chord nodes B1, the centre and B4 | `images/bridge/pier.png` (side face showing, mirrored for the right pier), `pier-front.png` (the middle one, head-on) | drawn procedurally: concrete grain, formwork joints, the deck's shadow, a wet foot |
| Water ripples | `images/fx/ripple-*.png` (the moving water itself is drawn by the GPU (WebGL, with a 2D-canvas fallback): soft highlights on a perspective plane, `js/gameplay/environment.js`) | `ASSET/image copy.png` |
| Tower crane, jib tiles, trolley, cable, claw states, beacons | `images/crane-kit/*` | `assets/images/crane kit.png` |
| Claw icons on the PICK / DROP button | `images/crane-kit/claw-open.png`, `claw-closed.png` | `assets/images/crane kit.png` |
| Cab operator: the lesson's beaver, five 2 × 2 atlases (idle, talk, happy, sad, actions) | `images/characters/operator/beaver-*-atlas.png` | the learning section's operator art (Figma AI), so the lesson and the game show one character |
| Enlarged angled operator cabin | `images/crane-v2/operator-cabin.png` | Generated with built-in image generation, using the original crane kit as style reference |
| Truss joint plates: navy plates, gold bolts (navy bolts disappeared on the navy steel) | `images/kit/joint-plate.png` | recoloured from the supplied plate |
| Ending sign: BRIDGE BUILT! on a navy steel girder, in the title logo's style, dropped onto the crane jib | `images/ui/ending-sign-v1.webp` | Figma AI, cut out by its measured outline |
| Replay button: the title's yellow Play disc without its triangle (the replay arrow is drawn in code) | `images/ui/round-button-v1.webp` | the lesson's `play-button-v3` |
| Ending cast (side view only, bug sheet C2-12): the car, scooter, cyclist and hedgehog walkers crossing the finished bridge | `images/celebration/*-side.png` | Figma AI 3D cast sheet, cut by its alpha; the car is a 4-frame strip with turning hubcaps |
| Wildlife: a dog on each quay walkway, a duck family, jumping fish | `images/wildlife/*.png` | a Figma AI sheet cut into frames (`js/gameplay/wildlife.js`) |

Frames were sliced with a small CoreGraphics tool: component detection, exact-rectangle crops for seamless tiles, faint-alpha clean-up, and registration of the beaver frames on the top of the hard hat so they do not jitter.

Sound effects are synthesised at run time (`js/core/audio-manager.js`). Narration clips are in `assets/audio/vo/` (see `docs/VOICEOVER.md`).

## Operator animation

The operator is the learning section's beaver, so the lesson and the game show one character. Five 2 × 2 atlases (idle, talk, happy, sad, actions) are framed alike and aligned to the first idle frame, so poses swap without the beaver jumping. `builder-character.js` picks the pose: idle blinks, talk moves only the mouth in a speech-like rhythm, cheer and worry react to the game, and the actions sheet covers driving (upright, paw on the joystick, leaning in while the stick moves), dropping and the thumbs-up at completion. Reduced motion disables sprite loops and body movement.

No generated vector character or cabin is used.

Generation briefs (built-in image tool):
- Cabin: a large golden-yellow, navy-trimmed, three-quarter right-facing crane cabin, broad unobstructed cyan window, dark operator chair, low right-side console, silver bolts, amber roof beacon, richly shaded raster game art, transparent exterior, no character or text.

