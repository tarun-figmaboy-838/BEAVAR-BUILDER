# Bridge Builder: Triangles

A crane game for grade 8. The beaver builder runs a tower crane over a canal. The learner picks the triangle frame each task asks for and drops it on the glowing spot under the place it fits. The frame resizes in place to fill that panel, a copy grows into every other panel of the same type, and the panels keep their PDF p7 colour (green equilateral, blue isosceles, purple scalene, red right, yellow obtuse, orange acute). DROP works anywhere over the canal: on the glowing spot the frame is set down and checked; anywhere else the claw lets go, the frame falls into the water with a splash, and the same task starts again with that frame back in the yard. A wrong frame on the spot is shaken off into the canal and the same task is asked again; what is built stays built.

## Play

Double-click `index.html`. The game runs straight from disk (no server needed) because `index.html` loads one bundled script, `js/game.bundle.js`.

`Play Game.command` serves the folder on http://localhost:8787 and opens the browser. Narration clips are prefetched when served this way.

## Deploy (production build)

```sh
python3 tools/build_dist.py
```

writes `dist/`, the compressed copy to put online (about 2.8 MB instead of about 7 MB): sprites as WebP, the canal backdrop as AVIF with a WebP fallback, narration as Ogg Opus with the MP3 kept for browsers that cannot play Ogg (older iPhones and iPads), and one minified stylesheet. `vercel.json` tells Vercel to serve `dist/`, so commit `dist/` after each build. The build needs Pillow (`pip3 install pillow`) and macOS `afconvert`.

## Beaver and cabin artwork

The operator now sits in an enlarged three-quarter cabin. Illustrated raster sprites cover idle blinking, talking toward the player, happiness, disappointment and recovery, side-console joystick operation, picking, carrying, dropping and completion. Joystick direction changes the operator's grip; narration drives the talking loop. Reduced-motion preferences stop repeated animation.

Run `python3 tools/qa/builder_animation.py` for animation-state and reduced-motion checks. See `docs/ASSETS.md` for asset paths and generation briefs.

## Controls

- **Joystick (bottom-left):** drag it, or use the arrow keys / WASD. Left and right move the trolley; up and down raise and lower the hook.
- Each correct frame is drawn in code as an exact smaller copy of the bridge panel it fits (same shape and orientation), so after the drop it only grows in place. Frames are riveted steel girders like the bridge's own members. Tick marks show which sides are equal (the same number of ticks) and which are not (a different number), and angle frames show their angles in degrees. When a frame fits, each corner is welded in with a flash, a shockwave ring and flying sparks.
- **Action button (bottom-right):** reads PICK when the claw is empty and flips to DROP while a frame is carried. It lights up only when it can be used: orange for PICK and DROP, green when the frame is over its spot, grey while it can do nothing. The keys are flat CSS caps with navy icons (no images). Space presses it.
- Frames and the glowing spot are not tappable: the crane is driven only with the joystick and the action button.
- The ♪ button mutes all sound, music included. The background music is a cheerful looping tune synthesised in `js/core/audio-manager.js` (no music file ships); it starts with the Start tap, sits under the narration and pauses in a hidden tab.

## Flow (from the PDF)

Title (BRIDGE BUILDER, ▶ Play) → the opening on site (the operator: "We've got a bridge to build!", "We'll use these triangular frames to build it.") → G0.3 How to Play (the real crane demonstrates move, pick, place) → levels 1–6 → "Excellent work! Our bridge is complete." → BRIDGE BUILT! / Great work, Engineer! in the side view, a car crossing, light confetti → ↻ replay. There are no text buttons: the story screens move on by themselves once each line has been read. Nothing is saved between visits: a reload starts from the beginning. This is the game only: the triangles lesson is its own site (beaver-learning.vercel.app) and is not part of this build.

| Level | Instruction (PDF wording) | Frames offered | Correct | What gets built (PDF page) |
|---|---|---|---|---|
| 1 | Choose a triangle with exactly 2 equal sides. | isosceles, scalene, equilateral | isosceles | outer frame (p12) |
| 2 | Choose an equilateral triangle. | same | equilateral | both apex diagonals (p13) |
| 3 | Choose a triangle where all 3 sides have different lengths. | same | scalene | side struts (p15) |
| 4 | Choose an acute-angled triangle. | acute, obtuse, right | acute | the crown bar and the middle bar (p16) |
| 5 | Choose a triangle with one 90° angle. | same | right | centre posts and end braces (p17) |
| 6 | Choose a triangle with one angle greater than 90°. | same | obtuse | upper diagonals (p18) |

Six levels, one for each triangle type of the PDF p7 legend. The deck repeats the equilateral task on p13 without adding a beam, so it is played once.

The frames are the PDF's, arranged so the correct frame never starts under its own drop spot (in the PDF order the answer sat right under the drop spot in tasks 1 and 5). `tests/level-data.test.js` checks all of this, including that every task needs the hook to travel: wording, order, answers, that exactly one frame fits each task (classified from the measured sprite corners), and that every bridge panel a task lights up really is that triangle type.

## Develop

Edit the ES modules in `js/`, then rebuild the bundle:

```sh
python3 tools/build.py
```

Tests and QA (no Node needed):

```sh
/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc -m tests/level-data.test.js   # maths QA
python3 tools/qa/playthrough.py                                                                                  # full play-through in headless Chrome, screenshots in test-results/
python3 tools/qa/devices.py                                                                                      # laptops, tablets, phones in Chromium + WebKit (Safari); GAME_ROOT=dist to test the build
```

The play-through drives the real controls: wrong answers first, a full collapse, then all six levels, replay, and resizing. It fails on any console error.

Set `DEBUG_MODE = true` in `js/config.js` for a live state overlay and `window.__bridgeGame`. URL options: `?vo=0` turns narration off; `?vorate=2` plays it faster.

**Developer mode: `?dev=1`.** Players never see it. A panel at the foot of the stage jumps to any screen (Title, Opening, How to play), to any of the six tasks (the tasks before it are built at once) or to the Ending; ◀ / ▶ step one task. "Skip to end" builds the whole bridge and plays the ending. `?dev=1&start=gameplay&task=4` opens task 4 right after Play.

## Structure

```
index.html            stage markup, controls
styles/               tokens, base, layout, components, gameplay, animations, responsive
js/app.js             boot: preload, wire modules, register screens
js/core/              game state, loop, motion helpers, camera, input, audio (synthesised SFX), voice (narration), screens
js/gameplay/          crane (state machine), claw, triangles, placement, bridge, level engine, builder, environment, FX
js/screens/           title, intro (the opening), how-to-play, gameplay, completion
js/data/              copy (PDF text), levels, triangles (measured sprites), triangle geometry, bridge geometry, layout, vo-lines
tools/                build.py (bundle), build_dist.py (compressed production build), qa/ (play-through, cross-device screenshots), vo/ (narration recorder + script)
assets/               images (see docs/ASSETS.md), audio/vo (narration clips)
dist/                 production build (generated by tools/build_dist.py)
```
