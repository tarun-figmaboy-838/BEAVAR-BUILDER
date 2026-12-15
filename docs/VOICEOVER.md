# Voice-over

Every line the game speaks has a recorded clip in `assets/audio/vo/`, all recorded on this Mac with the lesson's local voice tool (`tools/vo/clone.py` in the lesson repo: Chatterbox, open source, no online service, no account). Since 15 Dec 2026 the whole game uses **one narrator voice and one beaver voice** (review: "some VO style looks different in the narration"): the studio MP3s (Ai Wala Human By Aamir) are gone, because a cloned line next to a studio line always sounded like a different speaker.

- Narrator: cloned from the studio narrator's own clips (`tools/vo/reference/narrator-*.mp3` in the lesson repo).
- Beaver (builder): the lesson's beaver voice, so he sounds the same in the lesson and in the game.
- Pauses longer than about 150 ms inside a phrase (the hyphen in "acute-angled", "obtuse-angled") are cut with the lesson's `tools/vo/tighten.py`.
- A changed clip gets a new id and file name: browsers keep `/assets` for 7 days.

The clips are AAC (`.m4a`) with an Ogg Opus twin, listed in `js/data/vo-lines.js` by hand (`vo-record.py` is not used any more); `python3 tools/vo_word_times.py` measures the word timings; `tools/build_dist.py` copies the clips as they are.

| File | What it is |
|---|---|
| `js/data/vo-lines.js` | line as shown → clip, Ogg twin, seconds, speaker |
| `js/data/vo-word-times.js` | when each word starts, for the word-by-word captions |
| `js/core/voice-manager.js` | the player |

How the game uses them: one reused `<audio>` element, unlocked by the Start tap; a line is looked up by the exact text on screen; the words type at the voice's pace; sound effects duck under the voice; a new line stops the previous one; every clip is prefetched after Start. Without a clip (or with `?vo=0`) the device's speech voice reads the line, and without that the line simply shows.

## All clips

<!-- table:start -->
| Clip | Speaker | Line | s |
|---|---|---|---|
| vo021 | narrator | Choose the isosceles triangle. | 2.33 |
| vo115 | builder | We've got a bridge to build! | 1.88 |
| vo116 | builder | We'll use these triangular frames to build it. | 4.13 |
| vo117 | narrator | Choose a scalene triangle. | 2.36 |
| vo118 | narrator | Choose a right-angled triangle. | 2.6 |
| vo119 | narrator | Choose an obtuse-angled triangle. | 3.24 |
| vo120 | narrator | This is an equilateral triangle. | 2.76 |
| vo121 | narrator | This is an isosceles triangle. | 2.81 |
| vo122 | narrator | This is a scalene triangle. | 2.31 |
| vo123 | narrator | This is an acute-angled triangle. | 3.27 |
| vo124 | narrator | This is a right-angled triangle. | 2.56 |
| vo125 | narrator | This is an obtuse-angled triangle. | 3.13 |
| vo126 | narrator | We need an isosceles triangle. | 2.35 |
| vo127 | narrator | We need an equilateral triangle. | 2.88 |
| vo128 | narrator | We need a scalene triangle. | 2.5 |
| vo129 | narrator | We need an acute-angled triangle. | 2.8 |
| vo130 | narrator | We need a right-angled triangle. | 2.44 |
| vo131 | narrator | We need an obtuse-angled triangle. | 3.43 |
| vo132 | narrator | Use the crane to pick the triangle we need and place it on the bridge. | 5.0 |
| vo133 | narrator | Move the crane | 1.37 |
| vo134 | narrator | Pick the triangle | 1.51 |
| vo135 | narrator | Place it on the bridge | 1.7 |
| vo136 | builder | Let's do a practice round first! | 2.87 |
| vo137 | narrator | Choose an equilateral triangle. | 2.77 |
| vo138 | narrator | Choose an acute-angled triangle. | 3.1 |
| vo139 | narrator | Great choice! | 1.39 |
| vo140 | narrator | That frame does not fit. | 2.25 |
| vo141 | narrator | Excellent work! Our bridge is complete. | 3.47 |
| vo142 | narrator | BRIDGE BUILT! Great work, Engineer! | 2.98 |
| vo143 | builder | The bridge is complete! Now the people of both towns can visit each other! | 6.69 |
<!-- table:end -->
