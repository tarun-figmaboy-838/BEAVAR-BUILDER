"""End-to-end play-through with real mouse input: wrong answers first, then every right answer.

Run:  python3 tools/qa/playthrough.py [output-dir]
Needs the bundled Chromium (see cdp.DEFAULT_CHROME or set CHROME=/path/to/chrome).
Starts from Play like a player: the opening (the operator's two lines), how to play, the six tasks, the ending.
The game has no lesson (that is its own site): the test checks none appears.
PORT=8796 serves on another port (8787 is the usual local server).
"""
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(__file__))
from cdp import launch_chrome, connect_page, start_static_server  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "test-results")
os.makedirs(OUT, exist_ok=True)
PORT, DEBUG_PORT = int(os.environ.get("PORT", 8787)), 9333
GAME_URL = os.environ.get("GAME_URL") or f"http://127.0.0.1:{PORT}/?vo=0&vorate=4"
OPENING = ["We've got a bridge to build!", "We'll use these triangular frames to build it."]
CORRECT = ["isosceles", "equilateral", "scalene", "acute", "right", "obtuse"]
GROUPS = {"sides": ["isosceles", "scalene", "equilateral"], "angles": ["acute", "obtuse", "right"]}
INSTRUCTIONS = [
    "Choose the isosceles triangle.",                     # bug sheet C2-04
    "Choose an equilateral triangle.",
    "Choose a triangle where all 3 sides have different lengths.",
    "Choose an acute-angled triangle.",
    "Choose a triangle with one 90° angle.",
    "Choose a triangle with one angle greater than 90°.",
]

STATE_JS = """(() => {
  const text = (sel) => document.querySelector(sel)?.textContent?.replace(/\\s+/g, ' ').trim() ?? null;
  const crane = document.getElementById('crane');
  return {
    instruction: document.getElementById('instruction')?.hidden ? null : text('#instruction .visually-hidden') ?? text('#instruction'),
    crane: crane?.dataset.state ?? null,
    craneX: Math.round(parseFloat(crane?.querySelector('.trolley-rig')?.style.transform.match(/translate(?:X|3d)\\(([-\\d.]+)px/)?.[1] ?? '0')),
    hoistY: Math.round(parseFloat(crane?.querySelector('.hoist')?.style.transform.match(/translateY\\(([-\\d.]+)px\\)/)?.[1] ?? '0')),
    overBridge: /translate3d/.test(crane?.querySelector('.trolley-rig')?.style.transform ?? ''),
    options: [...document.querySelectorAll('.platform .triangle--option')].map((e) => e.dataset.triangleId),
    carried: document.querySelector('.claw-cargo .triangle')?.dataset.triangleId ?? null,
    hovered: document.querySelector('.triangle--option.is-hovered')?.dataset.triangleId ?? null,
    socketVisible: !!document.querySelector('.socket.is-visible'),
    socketAligned: !!document.querySelector('.socket.is-aligned'),
    actionMode: document.getElementById('action-button')?.dataset.mode ?? null,
    // The action button is never `disabled` (it stays focusable): aria-disabled says if it does anything, data-ready
    // says DROP would set the frame on the spot (bug sheet C2-09: the button and the spot turn green together).
    pickEnabled: document.getElementById('action-button')?.dataset.mode === 'pick' && document.getElementById('action-button').getAttribute('aria-disabled') === 'false',
    dropEnabled: document.getElementById('action-button')?.dataset.mode === 'drop' && document.getElementById('action-button').getAttribute('aria-disabled') === 'false',
    dropReady: document.getElementById('action-button')?.dataset.ready === 'true',
    pressedKeys: [...document.querySelectorAll('.dpad__key.is-pressed')].map((k) => k.dataset.direction),
    stageInView: (() => { const r = document.getElementById('stage').getBoundingClientRect(); return r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1; })(),
    builtMembers: document.querySelectorAll('#bridge .member.is-built').length,
    cta: [...document.querySelectorAll('.cta-button')].map((b) => b.textContent.trim()).pop() ?? null,
    ctaCount: document.querySelectorAll('.cta-button').length,
    completion: !!document.querySelector('.completion'),
    bubble: text('.speech-bubble__text .visually-hidden'),
    builderInCab: !!document.querySelector('#crane .builder:not([hidden])'),
    platformAway: ['is-away', 'is-receding'].some((c) => document.getElementById('platform').classList.contains(c)),
    start: !!document.querySelector('.start-button'),
    hotspotVisible: !!document.querySelector('.socket.is-visible'),
    litPanels: document.querySelectorAll('.panel.is-lit').length,
    bolts: document.querySelectorAll('#bridge .truss-node.is-built').length,
    placed: document.querySelectorAll('.placed-layer .triangle').length,
    controlsVisible: !document.getElementById('controls').hidden,
    worldScale: parseFloat(document.getElementById('world')?.style.transform.match(/scale\\(([\\d.]+)\\)/)?.[1] ?? '1'),
    cars: document.querySelectorAll('.townie').length,
  };
})()"""

failures = []
# The spot takes the frame by its centroid: the mean of its three corner plates (frame-shapes.js, one per corner).
SOCKET_OFFSET_JS = '(() => { const ps = [...document.querySelectorAll(\'.claw-cargo .triangle .frame__plate\')].map((p) => p.getBoundingClientRect()); const cx = ps.reduce((a, r) => a + r.left + r.width / 2, 0) / ps.length; const s = document.querySelector(\'.socket.is-visible\').getBoundingClientRect(); return (s.left + s.width / 2) - cx; })()'
# The claw takes a frame by its highest corner, the left one on a tie (frame-shapes.js frameGeometry `top`).
OPTION_OFFSET_JS = '(() => { const c = document.querySelector(\'.claw\').getBoundingClientRect(); const o = document.querySelector(\'.triangle--option[data-triangle-id="%s"]\'); const top = [...o.querySelectorAll(\'.frame__plate\')].map((p) => p.getBoundingClientRect()).sort((a, b) => (Math.abs(a.top - b.top) > 2 ? a.top - b.top : a.left - b.left))[0]; return (top.left + top.width / 2) - (c.left + c.width / 2); })()'


def check(condition, message):
    print(("  ok   " if condition else "  FAIL ") + message)
    if not condition:
        failures.append(message)


class Game:
    def __init__(self, page):
        self.page = page
        self.shots = 0

    def state(self):
        return self.page.evaluate(STATE_JS, await_promise=False)

    def wait(self, predicate, timeout, label):
        deadline = time.time() + timeout
        last = None
        while time.time() < deadline:
            last = self.state()
            if predicate(last):
                return last
            self.page.pump(0.15)
        raise TimeoutError(f"{label}; last state: {json.dumps(last)}")

    def shot(self, name):
        self.shots += 1
        self.page.screenshot(os.path.join(OUT, f"{self.shots:02d}-{name}.png"))

    def click(self, selector):
        return self.page.click_selector(selector)

    def steer(self, done, offset_js, timeout, label):
        """Drive the crane with the arrow keys (frames and the drop spot are not tappable) until done(state)."""
        deadline = time.time() + timeout
        while time.time() < deadline:
            state = self.state()
            if done(state):
                return state
            dx = self.page.evaluate(offset_js, await_promise=False) or 0
            key = "ArrowRight" if dx > 0 else "ArrowLeft"
            self.page.key(key, key, hold=max(0.04, min(0.25, abs(dx) * 0.0012)))
            self.page.pump(0.12)
        raise TimeoutError(f"{label}; last state: {json.dumps(self.state())}")

    def lower_until(self, done, timeout, label):
        """Hold DOWN in short presses (the claw stops on whatever is below it) until done(state)."""
        deadline = time.time() + timeout
        while time.time() < deadline:
            state = self.state()
            if done(state):
                return state
            self.page.key("ArrowDown", "ArrowDown", hold=0.18)
            self.page.pump(0.1)
        raise TimeoutError(f"{label}; last state: {json.dumps(self.state())}")

    def align_x(self, offset_js, label, tol=8):
        """Steer until the offset is within tol px and stays there once the trolley has coasted to a stop."""
        near = lambda: abs(self.page.evaluate(offset_js, await_promise=False) or 99) <= tol
        for _ in range(6):
            self.steer(lambda s: near(), offset_js, 15, label)
            self.page.pump(0.6)
            if near() and self.state()["crane"] != "moving":
                return self.state()
        raise TimeoutError(f"{label}; last state: {json.dumps(self.state())}")

    def over(self, triangle_id):
        """Sideways over the frame's top corner, the claw still up: nothing lights until it is lowered (C2-05)."""
        return self.align_x(OPTION_OFFSET_JS % triangle_id, f"over {triangle_id}", tol=30)   # the game allows 60 stage px; a tap nudges ~25 px (tapMs)

    def hover(self, triangle_id):
        """Over the frame, then DOWN until the claw sits on its top corner (PICK goes live)."""
        self.over(triangle_id)
        return self.lower_until(lambda s: s["pickEnabled"] and s["hovered"] == triangle_id, 10, f"claw lowered onto {triangle_id}")

    def pick(self, triangle_id):
        self.hover(triangle_id)
        self.click("#action-button")
        return self.wait(lambda s: s["carried"] == triangle_id and s["crane"] == "carrying" and s["overBridge"], 15, f"carrying {triangle_id} out over the bridge")

    def carry_to_socket(self):
        """Over the glowing spot, then DOWN until the frame stands on the deck (DROP is ready: it would set it there).
        The spot is not green before the frame is down on it (C2-07), so the steering follows the frame's centroid."""
        self.align_x(SOCKET_OFFSET_JS, "over the spot", tol=24)                               # the game allows 40 stage px (more on screen: the camera zooms in)
        return self.lower_until(lambda s: s["dropReady"] and s["socketAligned"], 10, "frame lowered onto the spot")

    def drop(self):
        self.click("#action-button")


def open_game(profile):
    last_error = None
    for attempt in range(3):
        chrome = launch_chrome(DEBUG_PORT, profile)
        try:
            page = connect_page(DEBUG_PORT, timeout=20)
            page.navigate("data:text/html,warm-up", timeout=20)
            page.navigate(GAME_URL, timeout=40)
            page.wait_for("!document.getElementById('loader')", timeout=40, label="loader removed")
            return chrome, page
        except Exception as error:  # flaky first launch of the bundled Chromium
            last_error = error
            chrome.terminate()
            time.sleep(1)
    raise RuntimeError(f"could not open the game: {last_error}")


def run():
    server = start_static_server(ROOT, PORT)
    time.sleep(0.8)
    chrome, page = open_game(os.path.join(OUT, "chrome-profile"))
    game = Game(page)
    try:
        # ---- Title ----
        page.pump(1.3)
        game.shot("title-mid")
        state = game.wait(lambda s: s["start"], 15, "Start button")
        game.shot("title-settled")
        check(state["start"], "title screen offers one Start button")
        page.pump(2.5)                                    # the sign's drop, bounce and settle (title-sign.js)
        sign = page.evaluate("(() => { const r = document.querySelector('.title-mark').getBoundingClientRect(); const s = document.getElementById('stage').getBoundingClientRect(); const k = s.width / 1920; return [Math.round((r.left - s.left) / k), Math.round((r.bottom - s.top) / k), document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.target?.closest?.('.title-mark')).length, document.querySelectorAll('.title-dust').length]; })()", await_promise=False)
        check(abs(sign[0] - 480) <= 4 and abs(sign[1] - 510) <= 6 and sign[2] == 0 and sign[3] == 0, f"the title sign has landed on the deck and is still (left, bottom, running animations, dust): {sign}")
        check(not page.evaluate("!!document.querySelector('.title-mark__name, .title-banner')", await_promise=False), "the title is the logo art (no text wordmark)")

        # ---- Play goes to the opening, then how to play; never a lesson ----
        # The card's closing line and the opening's bubbles can come and go between two polls (narration off), so a
        # recorder keeps them.
        page.evaluate("window.__lines = []; new MutationObserver(() => { const f = document.querySelector('.howto-card__footer'); if (f) window.__howtoFooter = f.textContent; const b = document.querySelector('.speech-bubble__text .visually-hidden'); const t = b && b.textContent.trim(); if (t && window.__lines[window.__lines.length - 1] !== t) window.__lines.push(t); if (document.querySelector('.workshop, .learning-backdrop, .ws-narration')) window.__lesson = true; }).observe(document.body, { subtree: true, childList: true, characterData: true })", await_promise=False)
        game.click(".start-button")
        game.wait(lambda s: not s["start"], 20, "title screen left after Play")
        check(not page.evaluate("!!document.querySelector('.title-scene')", await_promise=False), "title scene removed after Play")
        game.wait(lambda s: len(page.evaluate("window.__lines", await_promise=False)) >= 1, 30, "the opening's first line")
        page.pump(1.0)
        game.shot("opening")

        # ---- How to play (advances on its own) ----
        state = game.wait(lambda s: page.evaluate("!!document.querySelector('.howto-card')", await_promise=False), 60, "G0.3 card")
        lines = page.evaluate("window.__lines", await_promise=False)
        check(lines[:2] == OPENING, f"the opening: the operator's two lines, then how to play ({lines})")
        check(not page.evaluate("!!window.__lesson", await_promise=False), "no lesson in the game (blueprint, worktable or lesson strip never shown)")
        page.pump(3.5)
        game.shot("how-to-play-demo-move")
        page.pump(4.0)
        game.shot("how-to-play-demo-pick")
        footer = game.wait(lambda s: page.evaluate("window.__howtoFooter || null", await_promise=False), 60, "practice-round line after the demos")
        game.shot("how-to-play-done")
        check(page.evaluate("window.__howtoFooter", await_promise=False) == "Let's do a practice round first!", "PDF practice-round line, shown as text")
        check(not page.evaluate("[...document.querySelectorAll('.cta-button')].some(b => b.textContent.includes('practice'))", await_promise=False), "no practice-round button")

        # ---- Gameplay: task 1 (starts on its own after the line) ----
        state = game.wait(lambda s: s["controlsVisible"] and s["instruction"] == INSTRUCTIONS[0] and s["crane"] in ("idle", "moving", "alignedWithTriangle") and len(s["options"]) == 3, 40, "task 1 ready")
        game.shot("task1-ready")
        check(state["options"] == GROUPS["sides"], f"task 1 options: {state['options']}")
        check(state["socketVisible"], "drop socket visible at task 1")
        check(state["builderInCab"], "the beaver operator stays in the crane cab during play")
        check(not page.evaluate("!!document.querySelector('.progress, .screen-label, .control-hint, .toast')", await_promise=False), "no task panel, labels, hints or toasts on screen")

        # Input safety: hold the pad, drop disabled while not aligned, pick spam.
        check(game.state()["stageInView"], "whole 16:9 stage is inside the window")
        before = game.state()["craneX"]
        page.drag_hold(".dpad__key--left", 0, 0, 0.5)
        page.pump(0.4)
        after = game.state()["craneX"]
        check(after < before, f"holding the LEFT key moves the crane ({before} -> {after})")
        check(game.state()["actionMode"] == "pick" and not game.state()["dropEnabled"], "the action button reads PICK while the hook is empty (no DROP before a pickup)")
        check(not game.state()["pickEnabled"] and not page.evaluate("!!document.querySelector('.triangle--option.is-hovered')", await_promise=False), "C2-05: no frame lit and PICK off while the hook is away from the frames")
        page.key("ArrowRight", "ArrowRight", hold=0.4)
        page.pump(0.4)
        check(game.state()["craneX"] > after, "keyboard arrow moves the crane")

        # Wrong answer at task 1 (nothing built yet): collapse path with an empty bridge.
        check(page.evaluate("getComputedStyle(document.querySelector('.triangle--option')).pointerEvents === 'none' && document.querySelector('.socket').tagName !== 'BUTTON'", await_promise=False), "frames and the drop spot are not tappable (arrow pad, PICK and DROP only)")
        game.over("equilateral")
        page.pump(0.6)                                    # the trolley coasts to a stop after the last nudge
        state = game.state()
        check(not state["pickEnabled"], "over a frame with the claw up, PICK is not live yet")
        x_before, y_before = state["craneX"], state["hoistY"]
        state = game.lower_until(lambda s: s["pickEnabled"] and s["hovered"] == "equilateral", 10, "claw lowered onto equilateral")
        check(state["hoistY"] > y_before and abs(state["craneX"] - x_before) <= 3 and not state["overBridge"], f"DOWN lowers the claw (it does not move the crane in or out): y {y_before} -> {state['hoistY']}, x {x_before} -> {state['craneX']}")
        check(state["pickEnabled"] and state["hovered"] == "equilateral", "C2-05/06: PICK goes live and the frame lights together, as the claw comes into the corridor above it")
        for _ in range(12):                               # all the way down: DOWN until the claw no longer moves
            y = game.state()["hoistY"]
            page.key("ArrowDown", "ArrowDown", hold=0.3)
            page.pump(0.2)
            if abs(game.state()["hoistY"] - y) <= 2:
                break
        floor_y = game.state()["hoistY"]
        page.key("ArrowDown", "ArrowDown", hold=0.4)
        page.pump(0.2)
        state = game.state()
        check(abs(state["hoistY"] - floor_y) <= 3 and state["pickEnabled"], f"the claw stops on the frame (it cannot go through it) and PICK stays live there (y {floor_y} -> {state['hoistY']})")
        page.key("ArrowUp", "ArrowUp", hold=1.2)
        page.pump(0.3)
        state = game.state()
        check(state["hoistY"] < floor_y and not state["pickEnabled"] and state["hovered"] is None, "UP raises the claw out of the corridor; PICK goes out and the frame stops glowing")
        game.hover("equilateral")
        for _ in range(4):
            game.click("#action-button")
        state = game.wait(lambda s: s["carried"] == "equilateral" and s["crane"] == "carrying" and s["overBridge"], 15, "carrying equilateral over the bridge")
        page.pump(0.3)
        check(game.state()["carried"] == "equilateral", "PICK spam during the pick sequence is ignored")
        check(game.state()["platformAway"], "after a pick the other frames and the platform leave")
        state = game.state()
        check(state["actionMode"] == "drop" and state["dropEnabled"] and not state["dropReady"] and not state["socketAligned"], "C2-08/09: the button flips to DROP (it works anywhere while carrying); neither it nor the spot is green before the frame is on the spot")
        game.shot("task1-carrying-wrong")
        state = game.carry_to_socket()
        check(state["dropReady"] and state["socketAligned"], "C2-07/09: on the spot, the spot and DROP turn green together (for a wrong frame too: readiness gives no answer away)")
        game.drop()
        page.pump(1.6)
        game.shot("task1-wrong-reaction")
        state = game.wait(lambda s: s["instruction"] == INSTRUCTIONS[0] and s["crane"] in ("idle", "moving", "alignedWithTriangle") and len(s["options"]) == 3 and s["placed"] == 0 and not s["platformAway"], 40, "task 1 restarts after the wrong frame")
        check(state["builtMembers"] == 0, "nothing built after a wrong answer")
        check(state["carried"] is None, "claw is empty after the reset")

        # Carrying: the pad still moves the crane (the load swings), DROP stays live, PICK does nothing.
        game.wait(lambda s: not s["platformAway"] and len(s["options"]) == 3, 15, "platform back after the reset")
        game.pick("isosceles")
        before = game.state()["craneX"]
        page.drag_hold(".dpad__key--left", 0, 0, 0.55)
        page.pump(0.5)
        state = game.state()
        check(state["craneX"] < before and state["carried"] == "isosceles", "carrying: the pad moves the crane along the bridge")


        # Correct answer at task 1.
        game.carry_to_socket()
        game.shot("task1-aligned")
        game.drop()
        page.pump(2.0)
        game.shot("task1-construction")
        # C2-02: the crew walk on and fasten the frame, boots on the deck. Shot while one of them is at work.
        game.wait(lambda s: page.evaluate("[...document.querySelectorAll('.site-worker')].some((w) => w.style.backgroundImage.includes('-work.'))", await_promise=False), 30, "the crew at work on the frame")
        page.pump(0.4)
        game.shot("task1-crew")
        state = game.wait(lambda s: s["instruction"] == INSTRUCTIONS[1] and s["crane"] in ("idle", "moving", "alignedWithTriangle"), 45, "task 2 ready")
        built_1 = state["builtMembers"]
        check(built_1 > 0, f"task 1 builds its panel ({built_1} beams)")
        game.shot("task2-ready")

        # Task 2: DROP away from the spot (the user's rule: drop anywhere; the wrong place drops it in the water). The
        # claw lets go where it is, the frame falls into the canal, nothing is built or judged, and task 2 starts again
        # with that frame back in the yard; then it is set on its spot as usual.
        game.wait(lambda s: not s["platformAway"] and len(s["options"]) == 3, 15, "task 2 platform")
        game.pick(CORRECT[1])
        state = game.state()
        check(state["dropEnabled"] and not state["dropReady"] and not state["socketAligned"], "carrying away from the spot: DROP works there, not green")
        game.drop()
        page.pump(0.9)
        game.shot("task2-drop-off-spot")
        state = game.state()
        check(state["carried"] is None and state["builtMembers"] == built_1, "DROP away from the spot: the claw lets go and the frame falls toward the water, nothing built")
        page.pump(0.5)
        game.shot("task2-splash")
        state = game.wait(lambda s: s["instruction"] == INSTRUCTIONS[1] and s["crane"] in ("idle", "moving", "alignedWithTriangle") and len(s["options"]) == 3 and not s["platformAway"], 30, "task 2 asked again with the frame back in the yard")
        check(state["builtMembers"] == built_1 and state["carried"] is None, f"off the spot nothing is built or judged; task 2 starts again ({state['builtMembers']} beams)")
        game.pick(CORRECT[1])
        game.carry_to_socket()
        game.drop()
        state = game.wait(lambda s: s["instruction"] == INSTRUCTIONS[2] and s["crane"] in ("idle", "moving", "alignedWithTriangle"), 60, "task 3 ready")
        built_2, bolts_2 = state["builtMembers"], state["bolts"]
        check(built_2 > built_1, f"on its spot the frame is placed: task 2 builds its panel ({built_1} -> {built_2} beams)")
        game.shot("task3-ready")

        # Task 3, a wrong frame set on the spot after two installed panels (bug sheet C2-11 / QA-02): the bridge is
        # not touched, only the frame is rejected, and task 3 (not task 1) is asked again.
        game.pick("isosceles")
        game.carry_to_socket()
        game.drop()
        page.pump(2.4)
        game.shot("task3-wrong-reaction")
        state = game.wait(lambda s: s["instruction"] == INSTRUCTIONS[2] and s["crane"] in ("idle", "moving", "alignedWithTriangle") and len(s["options"]) == 3 and not s["platformAway"], 60, "task 3 asked again after the wrong frame")
        check(state["builtMembers"] == built_2 and state["bolts"] == bolts_2, f"C2-11: both installed panels stay after a wrong frame and task 3 is asked again ({built_2} beams, {bolts_2} joints), got {state['builtMembers']}, {state['bolts']}")
        check(state["carried"] is None, "claw is empty after the wrong frame")
        game.shot("task3-after-wrong")

        # The rest correct.
        for index, correct in enumerate(CORRECT):
            if index < 2:
                continue
            game.pick(correct)
            game.carry_to_socket()
            game.drop()
            if index == 3:
                page.pump(1.5)
                game.shot("task4-construction")
            if index < 5:
                state = game.wait(lambda s, i=index: s["instruction"] == INSTRUCTIONS[i + 1] and s["crane"] in ("idle", "moving", "alignedWithTriangle"), 45, f"task {index + 2} ready")
                if index == 2:
                    check(state["options"] == GROUPS["angles"], f"angle group appears at level 4: {state['options']}")
                    game.shot("task4-ready")
            else:
                state = game.wait(lambda s: s["completion"], 60, "completion overlay")
        total = page.evaluate("document.querySelectorAll('#bridge .member').length", await_promise=False)
        check(state["builtMembers"] == total and total > built_2, f"the whole bridge is built ({state['builtMembers']} of {total} beams)")
        page.pump(1.5)
        game.shot("completion")
        # Bug sheet C2-12: the ending stays in the side view (no road-level shot): the camera is back at its standard
        # shot, the sign is up and a car drives across the finished bridge.
        state = game.wait(lambda s: s["cars"] > 0, 15, "a car on the finished bridge")
        check(abs(state["worldScale"] - 1) < 0.01, f"the ending is in the side view (camera scale {state['worldScale']})")
        check(page.evaluate("(() => { const a = document.querySelector('.completion__sign .ending-sign__art'); return !!a && a.complete && a.naturalWidth > 0 && a.alt === 'BRIDGE BUILT!'; })()", await_promise=False), "BRIDGE BUILT! sign is up (the title-style art, loaded)")
        page.pump(2.0)
        game.shot("completion-car")
        state = game.wait(lambda s: page.evaluate("!!document.querySelector('.completion__replay')", await_promise=False), 30, "replay button")
        check(abs(game.state()["worldScale"] - 1) < 0.01, "still the side view when the replay key appears")
        check(page.evaluate("(() => { const b = document.querySelector('.completion__replay'); return !b.textContent.trim() && b.getAttribute('aria-label') === 'Build it again' && getComputedStyle(b).backgroundImage.includes('round-button-v1'); })()", await_promise=False), "replay is an icon button on the Play disc (no text, no ring)")
        game.shot("completion-final")
        game.click(".completion__replay")
        state = game.wait(lambda s: s["instruction"] == INSTRUCTIONS[0] and s["crane"] in ("idle", "moving", "alignedWithTriangle") and len(s["options"]) == 3 and s["builtMembers"] == 0, 45, "replay returns to task 1")
        check(not state["completion"], "completion overlay removed on replay")
        game.shot("replay-task1")

        # Responsive scaling
        for width, height in ((1280, 720), (1024, 1366)):
            page.send("Emulation.setDeviceMetricsOverride", {"width": width, "height": height, "deviceScaleFactor": 1, "mobile": False})
            page.pump(0.6)
            overflow = page.evaluate("document.documentElement.scrollWidth > window.innerWidth || document.documentElement.scrollHeight > window.innerHeight", await_promise=False)
            scale = page.evaluate("getComputedStyle(document.getElementById('stage')).getPropertyValue('--stage-scale')", await_promise=False)
            check(not overflow, f"no page overflow at {width}x{height} (stage scale {scale.strip()})")
            check(game.state()["stageInView"], f"whole stage visible at {width}x{height}")
            game.shot(f"resize-{width}x{height}")
        page.send("Emulation.clearDeviceMetricsOverride")
    except Exception as error:
        failures.append(f"exception: {error}")
        print("  EXCEPTION", error)
        try:
            game.shot("failure")
        except Exception:
            pass
    finally:
        problems = [c for c in page.console if c[0] in ("error", "warning")]
        print("console errors/warnings:", problems)
        print("exceptions:", page.errors)
        check(not problems and not page.errors, "no console errors or warnings")
        chrome.terminate()
        server.terminate()
    print(f"\n{len(failures)} failure(s)")
    for failure in failures:
        print(" -", failure)
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(run())
