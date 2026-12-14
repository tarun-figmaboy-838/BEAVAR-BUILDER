"""Automated play-through of the Triangle Workshop (the learning section) with real mouse input.

Run:  python3 tools/qa/learning.py [output-dir] [STOP_AT=screen-id]
Opens the game, presses Play, watches the opening (I01-I05), then plays every lesson screen with real mouse input:
  questions and classifiers: a wrong answer first (spoken feedback, the option stays out), then the right one;
  drags: L07 and CFU04 fail three times on purpose (the worked answer: the help moves a corner and explains; marked
         helped); on L07 a gesture the device cancels first (not counted, the corner goes back),
         L09 fails once then succeeds (cheered, not helped), L15 gets a wild drag off the board first;
  the sort: a wrong tray, a tap-then-tap placement and drags; the multi-select: a wrong set and an incomplete set;
  the labelling board: a wrong triangle first; the handoff: the call to action into the game.
Checks the one-geometry rule (a kept triangle never changes between screens; the camera may), the attempt
records, overlapping UI and design rules at every screenshot, resizes mid-lesson, and fails on any console error.
After the lesson: no Learn again, the D key does nothing for a learner, and a reload carries on at the saved screen.
Screenshots go to test-results/learning/.
"""
import json
import os
import shutil
import sys
import tempfile
import time

sys.path.insert(0, os.path.dirname(__file__))
from cdp import launch_chrome, connect_page, start_static_server  # noqa: E402
from flash import FlashWatch  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = sys.argv[1] if len(sys.argv) > 1 and "=" not in sys.argv[1] else os.path.join(ROOT, "test-results", "learning")
STOP_AT = next((a.split("=", 1)[1] for a in sys.argv[1:] if a.startswith("STOP_AT=")), None)
os.makedirs(OUT, exist_ok=True)
PORT, DEBUG_PORT = int(os.environ.get("PORT", 8795)), int(os.environ.get("DEBUG_PORT", 9339))
GAME_URL = os.environ.get("GAME_URL") or f"http://127.0.0.1:{PORT}/?vo=0&vorate=4&qa=1"
PROGRESS_KEY = "bridge-builder.progress.v1"

# The answer keys, typed in again here so the content map is checked against a second source.
CORRECT = {
    "L05": ["All three are different"], "L12": ["All are acute angles"], "L19": ["Isosceles"], "L20": ["Right-Angled"],
    "CFU05": ["Scalene", "Obtuse-Angled"],
}
WRONG = {"L05": "Two sides are equal", "L12": "One angle is a right angle", "L19": "Scalene", "L20": "Acute-Angled", "CFU05": "Isosceles"}
SORT_ANSWERS = {"A": "isosceles", "B": "scalene", "C": "equilateral", "D": "isosceles", "E": "scalene", "F": "equilateral"}
MULTI_CORRECT = ["A", "D"]
LABEL_ANSWERS = {"scalene": "P", "right": "P", "isosceles": "Q", "obtuse": "Q"}
TEACH_KINDS = {"draw", "count", "types", "measureSides", "bridgeAngles", "measureAngles", "compare90", "discover", "recall", "dualTags", "recap"}
def _arg_set(name, default):
    """FAIL_THREE=L09,L15 on the command line replaces a default set (a second pass covers the other drags)."""
    raw = next((a.split("=", 1)[1] for a in sys.argv[1:] if a.startswith(name + "=")), None)
    return default if raw is None else {x for x in raw.split(",") if x}


FAIL_THREE = _arg_set("FAIL_THREE", {"L07", "CFU04"})   # drags missed until the help takes over (three misses)
DRAG_HELP_AFTER = 3
FAIL_ONCE = _arg_set("FAIL_ONCE", {"L09"})              # one wrong drag, then the learner's own success
# The same triangle carries over between these screens: its corners must not change (the camera may move).
KEEP_PAIRS = {("L03", "L04"), ("L04", "L05"), ("L05", "L06"), ("L06", "L07"), ("L08", "L09"), ("T01", "L11"), ("L11", "L12"), ("L12", "L13"), ("L13", "L14"), ("L14", "L15"), ("L19", "L20"), ("L20", "L21"), ("L21", "L22")}
FORBIDDEN_WORDS = ["Great choice", "Compare the three", "TRIANGLE WORKSHOP", "MEASURE MODE", "ANGLE MEASURE", "reference", "By sides", "By angles", "\u2192"]

failures = []

# Every screenshot also checks that no two visible pieces of UI on the card sit on top of each other
# (numbers, corners, the narration strip, widgets), except pairs that belong together.
OVERLAP_JS = """
(() => {
  const card = document.querySelector('.workshop__card');
  if (!card) return [];
  const visible = (el) => {
    if (el.closest('[hidden], .ws-hidden')) return false;
    // A board still playing its entrance (the sort deck is dealt up past the bottom tray as it fades in) is not a
    // layout: it is checked once it has settled, on the next shot.
    if (el.closest('.is-entering')) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.05) return false;
    }
    return true;
  };
  const items = [];
  const add = (sel, kind) => card.querySelectorAll(sel).forEach((el, i) => {
    if (!visible(el)) return;
    const r = el.getBoundingClientRect();
    items.push({ el, kind, tag: `${kind}${i}`, text: (el.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 24), l: r.left, t: r.top, r: r.right, b: r.bottom });
  });
  add('.ws-narration', 'narration');
  add('.ws-tri .ws-side-label__text', 'cm');
  add('.ws-tri .ws-angle__label', 'deg');
  add('.ws-tri .ws-angle__query', 'query');
  add('.ws-tri .ws-vertex__point', 'corner');
  add('.ws-coin', 'count');
  add('.ws-example .ws-figure__label', 'figlabel');
  const overlay = card.querySelector('.ws-overlay');
  const ob = overlay ? overlay.getBoundingClientRect() : null;
  const isWrapper = (el) => { const r = el.getBoundingClientRect(); return ob && r.width > ob.width * 0.85 && r.height > ob.height * 0.85; };
  const leaves = (el) => (isWrapper(el) ? [...el.children].flatMap(leaves) : [el]);
  card.querySelectorAll('.ws-overlay > *').forEach((el) => {
    if (el.matches('.ws-bridge, .ws-ghost, .ws-bit, .ws-focus, .ws-focus__flyer')) return;   // confetti and a kind's piece fly over everything; the focus card stands over a blurred sheet
    leaves(el).forEach((x) => {
      if (!visible(x) || x.matches('.ws-ghost')) return;
      const b = x.getBoundingClientRect();
      items.push({ el: x, kind: 'widget', tag: `widget${items.length}`, text: (x.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 24), l: b.left, t: b.top, r: b.right, b: b.bottom });
    });
  });
  const hits = [];
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
    const a = items[i], b = items[j];
    if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
    const sorted = (x, y) => x.el.matches('.ws-sort-card.is-sorted') && y.el.matches('.ws-tray');      // a sorted card sits in its tray
    if (sorted(a, b) || sorted(b, a)) continue;
    const deck = (x) => x.el.matches('.ws-sort-card:not(.is-sorted)');                                  // the deck is a stack by design
    if (deck(a) && deck(b)) continue;
    if (a.el.matches('.ws-sort-card.is-dragging, .ws-tag.is-dragging') || b.el.matches('.ws-sort-card.is-dragging, .ws-tag.is-dragging')) continue;
    const w = Math.min(a.r, b.r) - Math.max(a.l, b.l), h = Math.min(a.b, b.b) - Math.max(a.t, b.t);
    if (w > 4 && h > 4) hits.push(`${a.tag}"${a.text}" x ${b.tag}"${b.text}" ${Math.round(w)}x${Math.round(h)}px`);
  }
  // Line work (sides, dimension lines, example figures, the bridge plan) must stay clear of the narration banner:
  // points along each line, in screen px, against the banner's box (with its rim) plus a 6 px margin.
  const strip = card.querySelector('.ws-narration');
  if (strip && visible(strip)) {
    const sr = strip.getBoundingClientRect();
    const box = { l: sr.left - 14, t: sr.top - 14, r: sr.right + 14, b: sr.bottom + 14 };
    const lineSel = '.ws-tri .ws-side__body, .ws-tri .ws-dim__line, .ws-tri .ws-dim__ext, .ws-tri .ws-dim__head, .ws-example .ws-figure__sides line, .ws-bridge__member, .ws-pen';
    card.querySelectorAll(lineSel).forEach((el, i) => {
      if (!visible(el) || typeof el.getTotalLength !== 'function' && !el.matches('.ws-pen')) return;
      const m = el.getScreenCTM();
      if (!m) return;
      if (el.matches('.ws-pen')) {
        const r = el.getBoundingClientRect();
        if (r.right > box.l && r.left < box.r && r.bottom > box.t && r.top < box.b) hits.push(`pencil x narration`);
        return;
      }
      const total = el.getTotalLength();
      for (let k = 0; k <= 24; k++) {
        const p = el.getPointAtLength((total * k) / 24);
        const x = m.a * p.x + m.c * p.y + m.e, y = m.b * p.x + m.d * p.y + m.f;
        if (x > box.l && x < box.r && y > box.t && y < box.b) { hits.push(`line ${el.getAttribute('class')}#${i} x narration at ${Math.round(x)},${Math.round(y)}`); break; }
      }
    });
  }
  return hits;
})()
"""


def check(condition, message):
    print(("  ok   " if condition else "  FAIL ") + message)
    if not condition:
        failures.append(message)


# Design QA: run at every screenshot. Each rule names the design parameter it guards.
DESIGN_JS = """
(() => {
  const card = document.querySelector('.workshop__card');
  if (!card) return [];
  const out = [];
  const shown = (el) => { if (el.closest('[hidden], .ws-hidden')) return false; const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false;
    for (let n = el; n && n !== document.body; n = n.parentElement) { const cs = getComputedStyle(n); if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.05) return false; } return true; };
  const surface = card.querySelector('.workshop__surface').getBoundingClientRect();
  const k = surface.width / 1560;                          // client px per surface px
  const cardRect = card.getBoundingClientRect();
  const state = window.__learning?.state?.() ?? {};
  // 1. the live shape is big, and centred unless it stands beside a column of answers
  const corners = [...card.querySelectorAll('.ws-tri .ws-vertex__point')].filter(shown).map((el) => { const r = el.getBoundingClientRect(); return [(r.left + r.width / 2 - surface.left) / k, (r.top + r.height / 2 - surface.top) / k]; });
  if (corners.length === 3 && !['INTERACTING', 'FEEDBACK', 'CHECKING'].includes(state.state)) {
    const xs = corners.map((p) => p[0]); const ys = corners.map((p) => p[1]);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
    const side = !!card.querySelector('.ws-options--column, .ws-dock:not(.ws-dock--row), .ws-dock--split');
    if (!side && Math.abs(cx - 780) > 40) out.push(`shape off-centre by ${Math.round(cx - 780)}px`);
    if (Math.max(w, h) < 300) out.push(`shape small (${Math.round(Math.max(w, h))}px)`);
  }
  // 2. everything inside the card
  card.querySelectorAll('.ws-overlay > *, .ws-option, .ws-badge, .ws-tag, .ws-btn, .ws-tri .ws-side-label__text, .ws-tri .ws-angle__label').forEach((el) => {
    if (!shown(el) || el.matches('.ws-ghost, .ws-sort, .ws-grid, .ws-label, .ws-bridge, .ws-bit')) return;
    const r = el.getBoundingClientRect();
    if (r.left < cardRect.left + 8 || r.right > cardRect.right - 8 || r.top < cardRect.top + 8 || r.bottom > cardRect.bottom - 8) out.push(`outside the card: ${(el.textContent || '').toString().trim().slice(0, 24)}`);
  });
  // 3. readable text: size and contrast against what it sits on
  const lum = (c) => { const m = c.match(/[\\d.]+/g); if (!m) return 1; const [r, g, b] = m.slice(0, 3).map((v) => { v = +v / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  // The blueprint is blue paper with white lines (styles/learning.css --bp-paper); picture cards are cream drafting
  // cards (rgb 251 244 226) with dark ink; the sort bins' names sit on a navy plate.
  // Name plates are brass (the kind plate's mid tone, #ffcf4f).
  const PAPER = 'rgb(29, 90, 165)', LIGHT = 'rgb(251, 244, 226)', NAVY = 'rgb(35, 63, 84)', GOLD = 'rgb(240, 170, 40)', TAG = 'rgb(250, 242, 222)', BRASS = 'rgb(255, 207, 79)';
  const textChecks = [
    ['.ws-narration__text .w', NAVY], ['.ws-option:not(.is-selected):not(.is-correct):not(.is-incorrect)', GOLD], ['.ws-badge', BRASS], ['.ws-tag:not(.ws-tag--loose)', BRASS],
    ['.ws-tray__label', NAVY], ['.ws-tri .ws-side-label__text', PAPER], ['.ws-tri .ws-angle__label', PAPER], ['.ws-pick .ws-figure__label', LIGHT], ['.ws-recap-card .ws-figure__label', LIGHT], ['.ws-sort-card .ws-figure__label', LIGHT], ['.ws-label-card .ws-figure__label', LIGHT], ['.ws-example .ws-figure__label', PAPER],
  ];
  for (const [sel, bg] of textChecks) card.querySelectorAll(sel).forEach((el) => {
    if (!shown(el) || el.closest('.is-sorted, .is-dimmed') || el.matches(':disabled')) return;
    const cs = getComputedStyle(el);
    const svg = el.closest('svg');
    const scale = svg ? (svg.getBoundingClientRect().width / (svg.viewBox.baseVal.width || svg.getBoundingClientRect().width)) : 1;
    const cam = el.closest('.ws-camera');
    const camK = cam ? (cam.getCTM()?.a ?? 1) : 1;
    const size = parseFloat(cs.fontSize) * (svg ? scale * camK : k) / k;
    const color = svg ? cs.fill : cs.color;
    if (size < 16) out.push(`text too small (${size.toFixed(0)}px): ${el.textContent.trim().slice(0, 18)}`);
    const need = size >= 24 ? 3 : 4.5;
    const c = ratio(color, bg);
    if (c < need) out.push(`low contrast ${c.toFixed(1)}:1 ${sel} "${el.textContent.trim().slice(0, 18)}"`);
  });
  // 4. tags hug their words
  card.querySelectorAll('.ws-badge, .ws-dock .ws-tag').forEach((el) => {
    if (!shown(el)) return;
    const range = document.createRange(); range.selectNodeContents(el); const text = range.getBoundingClientRect().width;
    const spare = el.getBoundingClientRect().width - text;
    if (spare > 80 * k) out.push(`tag has empty space (${Math.round(spare / k)}px): ${el.textContent.trim()}`);
  });
  // 5. definitions read whole, on one line (QA rows 06, 08, 10, 14, 16, 18)
  const nar = card.querySelector('.ws-narration');
  if (nar && shown(nar) && state.kind === 'discover' && nar.getBoundingClientRect().height > 100 * k) out.push('a definition wraps');
  // 6. corner marks share one size on the live triangle
  const radii = new Set([...card.querySelectorAll('.ws-tri .ws-angle__arc')].filter(shown).map((el) => (el.getAttribute('d').match(/A ([\\d.]+)/) || [])[1]).filter(Boolean).map((r) => Math.round(+r)));
  if (radii.size > 1) out.push(`corner marks differ in size: ${[...radii].join(', ')}`);
  // 7. CHECK / CONTINUE / the call to action at the card's foot
  card.querySelectorAll('.ws-btn').forEach((el) => {
    if (!shown(el)) return;
    const y = (el.getBoundingClientRect().top - surface.top) / k;
    // The sort board (CFU01) is the one exception: its trays fill the foot, so Continue takes the emptied bench (300).
    const spots = card.querySelector('.ws-sort') ? [544, 300] : [544];
    if (!spots.some((spot) => Math.abs(y - spot) <= 8)) out.push(`button not at the foot (${Math.round(y)}px): ${el.textContent.trim()}`);
  });
  // 7b. a row of answers sits in the answers' lane at the foot: the same place on every question screen (the
  // container's top: its buttons may still be rising in)
  card.querySelectorAll('.ws-options--row').forEach((el) => {
    if (!shown(el)) return;
    const y = (el.getBoundingClientRect().top - surface.top) / k;
    if (Math.abs(y - 544) > 8) out.push(`answers not in the foot lane (${Math.round(y)}px)`);
  });
  // 8. corner marks are drawn under the sides (QA row 20)
  const tri = card.querySelector('.ws-tri');
  if (tri) { const kids = [...tri.children].map((c) => c.getAttribute('class')); if (kids.indexOf('ws-marks') > kids.indexOf('ws-sides')) out.push('corner marks drawn over the sides'); }
  return out;
})()
"""


class Lesson:
    def __init__(self, page):
        self.page = page
        self.shots = 0

    def state(self):
        return self.page.evaluate("window.__learning ? window.__learning.state() : null", await_promise=False)

    def wait(self, predicate, timeout, label):
        deadline = time.time() + timeout
        last = None
        while time.time() < deadline:
            last = self.state()
            if last and predicate(last):
                return last
            self.page.pump(0.15)
        raise TimeoutError(f"{label}; last state: {json.dumps(last)[:600]}")

    def shot(self, name):
        self.shots += 1
        self.page.screenshot(os.path.join(OUT, f"{self.shots:02d}-{name}.png"))
        hits = self.page.evaluate(OVERLAP_JS, await_promise=False) or []
        check(not hits, f"{name}: no overlapping UI" + (f" -> {hits}" if hits else ""))
        design = self.page.evaluate(DESIGN_JS, await_promise=False) or []
        check(not design, f"{name}: design QA" + (f" -> {design}" if design else ""))

    def buttons(self):
        return self.page.evaluate("window.__learning.buttons()", await_promise=False) or []

    def click_button(self, match, label):
        for button in self.buttons():
            if match(button) and not button["disabled"]:
                self.page.click(button["x"], button["y"])
                return button
        raise RuntimeError(f"no button for {label}: {[(b['text'], b['disabled']) for b in self.buttons()]}")

    def click_option(self, text):
        return self.click_button(lambda b: b.get("option") == text and "ws-option" in b["cls"], text)

    def drag(self, start, end, steps=14, fast=False):
        p = self.page
        p.send("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": start["x"], "y": start["y"], "button": "none"})
        p.send("Input.dispatchMouseEvent", {"type": "mousePressed", "x": start["x"], "y": start["y"], "button": "left", "clickCount": 1})
        for i in range(1, steps + 1):
            t = i / steps
            p.send("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": start["x"] + (end["x"] - start["x"]) * t, "y": start["y"] + (end["y"] - start["y"]) * t, "button": "left", "buttons": 1})
            if not fast:
                p.pump(0.03)
        p.send("Input.dispatchMouseEvent", {"type": "mouseReleased", "x": end["x"], "y": end["y"], "button": "left", "clickCount": 1})

    def next(self, state):
        """Teaching screens move on by themselves once their line has been read."""
        before = state["id"]
        self.wait(lambda s: s["state"] in ("REINFORCING", "TRANSITIONING") or s["id"] != before, 120, f"{before} read out")
        if self.state()["id"] == before:
            self.page.pump(0.4)
            self.shot(f"{before}-done")
        return self.wait(lambda s: s["id"] != before, 60, f"advance from {before}")

    def wait_continue(self, state):
        """A checkpoint celebrates, then moves on by itself (there is no CONTINUE button any more)."""
        before = state["id"]
        self.wait(lambda s: s["id"] != before or s["state"] in ("REINFORCING", "TRANSITIONING"), 90, f"{before} success")
        self.page.pump(0.3)
        self.shot(f"{before}-success")
        check(not any(b["text"].lower() == "continue" for b in self.buttons()), f"{before}: no CONTINUE button")
        after = self.wait(lambda s: s["id"] != before, 60, f"advance from {before}")
        check(after["index"] == state["index"] + 1, f"{before}: moved on by itself to the next screen (now {after['id']})")
        return after

    def result(self, sid):
        return (self.state() or {}).get("results", {}).get(sid, {})


def play_drag(lesson, state):
    page = lesson.page
    sid = state["id"]
    lesson.wait(lambda s: s["state"] == "INTERACTING", 90, f"{sid} draggable")
    page.pump(0.6)
    lesson.shot(f"{sid}-interact")
    # Every corner can be picked up (QA: "drag any vertex").
    if sid == "CFU02":
        for i in range(3):
            v = page.evaluate(f"window.__learning.vertexClient({i})", await_promise=False)
            page.send("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": v["x"], "y": v["y"], "button": "none"})
            page.send("Input.dispatchMouseEvent", {"type": "mousePressed", "x": v["x"], "y": v["y"], "button": "left", "clickCount": 1})
            page.pump(0.1)
            grabbed = page.evaluate("!!document.querySelector('.ws-vertex.is-dragging')", await_promise=False)
            page.send("Input.dispatchMouseEvent", {"type": "mouseReleased", "x": v["x"], "y": v["y"], "button": "left", "clickCount": 1})
            page.pump(0.2)
            check(grabbed, f"{sid}: corner {i} can be picked up")
        check(lesson.result(sid).get("attempts", 0) == 0, f"{sid}: a tap without a move is not counted as a try")
    if sid == "L15":
        # Stress: a fast drag far outside the board; the triangle must stay valid and the screen interactive.
        target = page.evaluate("window.__learning.dragTarget()", await_promise=False)
        stage = page.rect("#stage")
        lesson.drag(target["from"], {"x": stage["x"] - stage["w"] / 2 - 40, "y": stage["y"] - stage["h"] / 2 - 40}, steps=4, fast=True)
        page.pump(0.3)
        after = lesson.wait(lambda s: s["state"] in ("INTERACTING", "FEEDBACK", "NARRATING"), 20, f"{sid} after a wild drag")
        m = after["measured"]
        check(min(m["cm"]) > 1.0 and min(m["deg"]) > 9, f"{sid}: a wild drag off the board leaves a usable triangle (sides {[round(v, 1) for v in m['cm']]} cm, angles {[round(v) for v in m['deg']]}°)")
        lesson.wait(lambda s: s["state"] == "INTERACTING", 30, f"{sid} interactive again after a counted miss")
    if sid == "L07":
        # A gesture the device breaks off (pointercancel) is not a try (L-04): nothing counted, the corner goes back.
        lesson.wait(lambda s: s["state"] == "INTERACTING", 30, f"{sid} ready for a cancelled gesture")
        before = lesson.state()
        miss = page.evaluate("window.__learning.missTarget(0)", await_promise=False)
        page.send("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": miss["from"]["x"], "y": miss["from"]["y"], "button": "none"})
        page.send("Input.dispatchMouseEvent", {"type": "mousePressed", "x": miss["from"]["x"], "y": miss["from"]["y"], "button": "left", "clickCount": 1})
        for i in range(1, 9):
            page.send("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": miss["from"]["x"] + (miss["to"]["x"] - miss["from"]["x"]) * i / 8, "y": miss["from"]["y"] + (miss["to"]["y"] - miss["from"]["y"]) * i / 8, "button": "left", "buttons": 1})
            page.pump(0.03)
        page.evaluate("(() => { const g = document.querySelector('g.is-dragging'); g && g.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1, bubbles: true })); })()", await_promise=False)
        page.send("Input.dispatchMouseEvent", {"type": "mouseReleased", "x": miss["to"]["x"], "y": miss["to"]["y"], "button": "left", "clickCount": 1})
        page.pump(0.8)
        after = lesson.state()
        back = all(abs(before["points"][i][j] - after["points"][i][j]) < 0.01 for i in range(3) for j in range(2))
        check(lesson.result(sid).get("attempts", 0) == before["results"].get(sid, {}).get("attempts", 0) and after["feedback"] != "incorrect" and back,
              f"{sid}: a cancelled gesture is not a try and the corner goes back (attempts {lesson.result(sid).get('attempts', 0)}, feedback {after['feedback']})")
    prior = lesson.result(sid).get("attempts", 0)          # L15's wild drag is a real, counted try
    misses = max(0, (DRAG_HELP_AFTER if sid in FAIL_THREE else 1 if sid in FAIL_ONCE else 0) - prior)
    for n in range(misses):
        lesson.wait(lambda s: s["state"] == "INTERACTING", 30, f"{sid} ready for try {n + 1}")
        miss = page.evaluate("window.__learning.missTarget(0)", await_promise=False)
        lesson.drag(miss["from"], miss["to"], steps=10)
        fb = lesson.wait(lambda s: s["feedback"] in ("incorrect", "retry", "assisted"), 20, f"{sid} feedback for miss {n + 1}")
        page.pump(0.4)
        if n == 0:
            lesson.shot(f"{sid}-miss")
            st = lesson.state()
            check(st["tone"] in ("retry", None) and lesson.result(sid).get("attempts") == prior + 1, f"{sid}: a wrong drag is spoken to and counted (attempts {lesson.result(sid).get('attempts')})")
    if sid in FAIL_THREE:
        helped = lesson.wait(lambda s: s["feedback"] == "assisted", 30, f"{sid} help after three tries")
        page.pump(1.2)
        lesson.shot(f"{sid}-help")
        done = lesson.wait(lambda s: s["state"] in ("NARRATING", "REINFORCING", "WAITING_FOR_INPUT", "TRANSITIONING") and s["feedback"] == "assisted" and s["results"].get(sid, {}).get("correct"), 40, f"{sid} helped result")
        r = done["results"][sid]
        check(r.get("assisted") is True and r.get("attempts") == DRAG_HELP_AFTER, f"{sid}: the third miss brings the worked answer; recorded as helped after 3 tries ({r})")
        lesson.wait(lambda s: "vertex" in (s.get("narration") or "") or s["id"] != sid, 30, f"{sid} the explanation")
        page.pump(1.6)
        lesson.shot(f"{sid}-explained")
        check(not done["praise"], f"{sid}: a helped answer is not praised")
        return done
    lesson.wait(lambda s: s["state"] == "INTERACTING", 30, f"{sid} interactive again for the real try")   # input is locked while feedback is spoken
    target = page.evaluate("window.__learning.dragTarget()", await_promise=False)
    lesson.drag(target["from"], target["to"], steps=18)
    done = lesson.wait(lambda s: s["results"].get(sid, {}).get("correct"), 30, f"{sid} goal reached")
    page.pump(0.8)
    lesson.shot(f"{sid}-achieved")
    r = lesson.result(sid)
    check(r.get("assisted") is False and r.get("attempts") == prior + misses + 1, f"{sid}: solved by the learner in {prior + misses + 1} tries, not helped ({r})")
    if sid in ("L07", "L09", "L15", "L17"):
        st = lesson.wait(lambda s: s["feedback"] == "correct" or s["id"] != sid, 20, f"{sid} cheered")
        page.pump(0.8)
        st = lesson.state()
        check(st["feedback"] == "correct" and not st["praise"], f"{sid}: cheered by confetti and chime, no praise tag (feedback {st['feedback']}, tags {st['praise']})")
    return done


def answer(lesson, sid, prompt_index=0):
    """One question: a wrong option first (where the screen has one), then the right one."""
    page = lesson.page
    lesson.wait(lambda s: s["state"] == "WAITING_FOR_INPUT" and any("ws-option" in b["cls"] and not b["disabled"] for b in lesson.buttons()), 90, f"{sid} options")
    page.pump(0.3)
    if prompt_index == 0 and sid in WRONG:
        lesson.shot(f"{sid}-ready")
        lesson.click_option(WRONG[sid])
        lesson.wait(lambda s: s["feedback"] in ("incorrect", "retry"), 20, f"{sid} wrong feedback")
        page.pump(0.5)
        lesson.shot(f"{sid}-wrong")
        st = lesson.wait(lambda s: s["state"] == "WAITING_FOR_INPUT", 30, f"{sid} ready again")
        out = [b for b in lesson.buttons() if b.get("option") == WRONG[sid]]
        check(st["id"] == sid and out and out[0]["disabled"] and "is-incorrect" in out[0]["cls"], f"{sid}: a wrong answer is shown wrong, spoken to, and stays out")
    right = CORRECT[sid][prompt_index]
    for _ in range(3):      # double/triple taps on the right option must not break anything
        try:
            lesson.click_option(right)
        except RuntimeError:
            break
    lesson.wait(lambda s: s["feedback"] in ("correct", "assisted"), 30, f"{sid} correct feedback")


def play(lesson):
    page = lesson.page
    seen = set()
    resized = False
    last = {}            # the last points / camera seen on each screen
    prev = None
    while True:
        state = lesson.wait(lambda s: s["id"] is not None, 30, "lesson state")
        sid, kind = state["id"], state["kind"]
        if sid not in seen:
            seen.add(sid)
            print(f"-- {sid} ({kind})")
            if WATCH:
                WATCH.label = sid
            if prev and (prev, sid) in KEEP_PAIRS:
                st = lesson.wait(lambda s: s["state"] not in ("ENTERING",), 30, f"{sid} prepared")
                a, b = last[prev]["points"], st["points"]
                same = all(abs(a[i][j] - b[i][j]) < 0.01 for i in range(3) for j in range(2))
                # Never reshaped between screens, whatever the framing needs (L-03: L08 -> L09 kept 5 / 5 / 6).
                check(same and st.get("prepared") == "kept", f"{prev} -> {sid}: the same triangle carries over, corners unchanged (one geometry; {st.get('prepared')})")
                if (prev, sid) == ("L11", "L12"):
                    page.pump(1.2)
                    k1, k2 = last[prev]["camera"]["k"], lesson.state()["camera"]["k"]
                    check(k2 < k1 - 0.01, f"L12: the camera zooms out ({k1:.2f} -> {k2:.2f}) and the shape is unchanged")
            page.pump(0.4)
            lesson.shot(f"{sid}-{kind}")
            words = page.evaluate("document.querySelector('.workshop')?.innerText || ''", await_promise=False)
            bad = [w for w in FORBIDDEN_WORDS if w in words]
            check(not bad, f"{sid}: only the lesson's wording on the card (found {bad})" if bad else f"{sid}: only the lesson's wording on the card")
        if STOP_AT and sid == STOP_AT:
            print("stopping at", sid)
            return
        if kind in TEACH_KINDS:
            if sid == "L02" and not resized:
                lesson.wait(lambda s: s["state"] in ("REINFORCING", "TRANSITIONING"), 60, "L02 read out")
                for width, height in ((1280, 720), (1366, 768), (1024, 768), (1440, 900), (1920, 1080)):
                    page.send("Emulation.setDeviceMetricsOverride", {"width": width, "height": height, "deviceScaleFactor": 1, "mobile": False})
                    page.pump(0.5)
                    overflow = page.evaluate("document.documentElement.scrollWidth > window.innerWidth || document.documentElement.scrollHeight > window.innerHeight", await_promise=False)
                    inside = page.evaluate("(() => { const r = document.getElementById('stage').getBoundingClientRect(); return r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1; })()", await_promise=False)
                    check(not overflow and inside, f"whole stage visible, no overflow at {width}x{height}")
                    lesson.shot(f"resize-{width}x{height}")
                page.send("Emulation.clearDeviceMetricsOverride")
                page.pump(0.4)
                resized = True
            if kind == "measureSides":
                lesson.wait(lambda s: page.evaluate("!!document.querySelector('.ws-tape.is-locked')", await_promise=False), 60, f"{sid}: the tape measure locked along a side")
                lesson.shot(f"{sid}-tape")
            if kind == "measureAngles":
                lesson.wait(lambda s: page.evaluate("!!document.querySelector('.ws-protractor')", await_promise=False), 60, f"{sid}: the protractor on a corner")
                page.pump(0.9)
                lesson.shot(f"{sid}-protractor")
            if kind == "types":
                lesson.wait(lambda s: page.evaluate("document.querySelectorAll('.ws-example.is-drawn').length === 3", await_promise=False), 60, "L03: three triangles drawn")
                lesson.shot("L03-three-drawn")
            if kind == "bridgeAngles":
                lesson.wait(lambda s: page.evaluate("document.querySelectorAll('.ws-tri .ws-angle__query:not(.ws-hidden)').length === 3", await_promise=False), 60, "T01: a ? in each corner")
                lesson.shot("T01-question-marks")
            if kind == "recap":
                # Kind by kind, in focus: the sheet blurs, the card stands big in the middle with its name plate and its
                # triangle's values; the rule is said and written in the narration strip, clear over the blur; then the
                # triangle sets on the bridge and the card goes to its place in the row.
                lesson.wait(lambda s: page.evaluate("!!document.querySelector('.ws-focus .ws-focus__name.is-shown') && !!document.querySelector('.ws-focus .ws-note-part.is-shown')", await_promise=False), 60, "RECAP: a kind explained on its card, in focus")
                check(page.evaluate("(() => { const n = document.querySelector('.ws-narration'); const plate = document.querySelector('.ws-focus .ws-focus__name'); return !!n && !n.hidden && !!plate && n.textContent.includes(plate.textContent.trim()); })()", await_promise=False), "RECAP: the rule is in the narration strip while the card is in focus")
                page.pump(0.6)
                lesson.shot("RECAP-explained-in-focus")
                check(page.evaluate("(() => { const c = document.querySelector('.ws-focus__card').getBoundingClientRect(), o = document.querySelector('.ws-overlay').getBoundingClientRect(); return Math.abs((c.left + c.right) / 2 - (o.left + o.right) / 2) < 4; })()", await_promise=False), "RECAP: the card in focus stands in the middle")
                lesson.wait(lambda s: page.evaluate("!!document.querySelector('.ws-bridge__panel.is-lit')", await_promise=False), 60, "RECAP: the triangle set on the bridge")
                lesson.wait(lambda s: page.evaluate("document.querySelectorAll('.ws-recap-card.is-collected').length === 6", await_promise=False), 180, "RECAP: all six cards collected")
                page.pump(0.8)
                lesson.shot("RECAP-collected")
                check(page.evaluate("document.querySelectorAll('.ws-recap-card:not([hidden])').length === 6", await_promise=False), "RECAP: six cards in the row over the bridge plan")
                check(page.evaluate("(() => { const cards = [...document.querySelectorAll('.ws-recap-card')].map((c) => c.getBoundingClientRect().bottom); const b = document.querySelector('.ws-bridge__members').getBoundingClientRect(); return Math.max(...cards) < b.top; })()", await_promise=False), "RECAP: the bridge plan below the cards")
            check(page.evaluate("!document.querySelector('.guide, .ws-next, .workshop__header, .ws-reference')", await_promise=False), f"{sid}: no beaver, next button, header or reference card on the blueprint")
            final = lesson.wait(lambda s: s["state"] in ("REINFORCING", "TRANSITIONING") or s["id"] != sid, 120, f"{sid} read out")
            if final["id"] == sid:
                last[sid] = final
            after = lesson.next(state)
        elif kind == "question":
            answer(lesson, sid)
            last[sid] = lesson.state()
            lesson.wait(lambda s: s["id"] != sid, 60, f"{sid} advances after the right answer")
        elif kind == "classify":
            prompts = len(CORRECT[sid])
            for q in range(prompts):
                answer(lesson, sid, q)
                if q + 1 < prompts:
                    lesson.wait(lambda s, n=q + 1: len(s["tags"]) >= n, 30, f"{sid} tag {q + 1}")
            st = lesson.wait(lambda s: len(s["tags"]) >= (2 if sid in ("L20", "CFU05") else 1), 40, f"{sid} answers kept as tags")
            page.pump(0.6)
            lesson.shot(f"{sid}-tagged")
            check(st["tags"] == {"L19": ["Isosceles"], "L20": ["Isosceles", "Right-Angled"], "CFU05": ["Scalene", "Obtuse-Angled"]}[sid], f"{sid}: the chosen answers stay as tags {st['tags']}")
            check(page.evaluate("document.querySelectorAll('.ws-options .ws-option').length === 0", await_promise=False), f"{sid}: the other options have left")
            last[sid] = lesson.state()
            if sid == "CFU05":
                lesson.wait_continue(state)
            else:
                lesson.wait(lambda s: s["id"] != sid, 60, f"{sid} moves on")
        elif kind == "drag":
            play_drag(lesson, state)
            if sid.startswith("CFU"):
                after = lesson.wait(lambda s: s["badges"], 60, f"{sid} name tag")
                check(len(after["badges"]) == 1, f"{sid}: name tag {after['badges']}")
                lesson.wait_continue(state)
            else:
                lesson.wait(lambda s: s["id"] != sid, 90, f"{sid} moves on to the discovery")
        elif kind == "sort":
            lesson.wait(lambda s: s["state"] == "INTERACTING", 60, "sort board")
            page.pump(1.0)
            lesson.shot("CFU01-ready")
            targets = page.evaluate("window.__learning.sortTargets()", await_promise=False)
            first = targets["cards"][0]
            wrong = next(b for b in targets["bins"] if b != SORT_ANSWERS[first["id"]])
            lesson.drag(first, targets["bins"][wrong], steps=12)
            lesson.wait(lambda s: s["feedback"] in ("incorrect", "retry"), 20, "CFU01 wrong-tray feedback")
            page.pump(0.4)
            lesson.shot("CFU01-wrong-drop")
            check(page.evaluate("!document.querySelector('.ws-sort-card.is-sorted')", await_promise=False), "CFU01: a wrong tray does not take the card; it goes back to its place")
            lesson.wait(lambda s: s["state"] == "INTERACTING", 30, "CFU01 open again")
            # One card by tap-then-tap, the rest by dragging.
            targets = page.evaluate("window.__learning.sortTargets()", await_promise=False)
            card = targets["cards"][0]
            page.click(card["x"], card["y"])
            page.pump(0.3)
            tray = targets["bins"][SORT_ANSWERS[card["id"]]]
            page.click(tray["x"], tray["y"])
            page.pump(0.8)
            check(page.evaluate(f"!!document.querySelector('.ws-sort-card.is-sorted[data-card={card['id']}]')", await_promise=False), "CFU01: tap a card, then its tray, also sorts it")
            while True:
                targets = page.evaluate("window.__learning.sortTargets()", await_promise=False)
                if not targets or not targets["cards"]:
                    break
                c = targets["cards"][0]
                lesson.drag(c, targets["bins"][SORT_ANSWERS[c["id"]]], steps=12)
                page.pump(0.9)
            lesson.shot("CFU01-sorted")
            check(lesson.result("CFU01").get("attempts") == 1, f"CFU01: one wrong drop recorded ({lesson.result('CFU01')})")
            lesson.wait_continue(state)
        elif kind == "multi":
            lesson.wait(lambda s: s["state"] == "INTERACTING", 60, "multi grid")
            page.pump(1.0)
            lesson.shot("CFU03-ready")
            check(all(b["disabled"] for b in lesson.buttons() if b["text"].lower() == "check"), "CFU03: CHECK is disabled until something is picked")
            lesson.click_button(lambda b: b.get("option") == "B", "card B")
            page.pump(0.3)
            lesson.click_button(lambda b: b["text"].lower() == "check", "CHECK")
            lesson.wait(lambda s: s["feedback"] in ("incorrect", "retry"), 20, "CFU03 wrong feedback")
            page.pump(0.2)
            lesson.shot("CFU03-wrong")
            lesson.wait(lambda s: s["state"] == "INTERACTING", 30, "CFU03 open again")
            check(page.evaluate("!document.querySelector('.ws-pick.is-selected')", await_promise=False), "CFU03: a wrong pick is cleared and the learner tries again")
            # An incomplete set (one right card only) is also not enough.
            lesson.click_button(lambda b: b.get("option") == "A", "card A")
            page.pump(0.2)
            lesson.click_button(lambda b: b["text"].lower() == "check", "CHECK")
            lesson.wait(lambda s: s["feedback"] in ("incorrect", "retry"), 20, "CFU03 incomplete feedback")
            lesson.wait(lambda s: s["state"] == "INTERACTING", 30, "CFU03 open again")
            check(page.evaluate("!!document.querySelector('.ws-pick.is-selected[data-card=A]')", await_promise=False), "CFU03: after an incomplete set the right pick stays picked")
            lesson.click_button(lambda b: b.get("option") == "D", "card D")
            page.pump(0.2)
            lesson.click_button(lambda b: b["text"].lower() == "check", "CHECK")
            st = lesson.wait(lambda s: s["results"].get("CFU03", {}).get("correct"), 30, "CFU03 correct")
            check(st["results"]["CFU03"] == {"attempts": 3, "assisted": False, "correct": True}, f"CFU03: recorded {st['results']['CFU03']}")
            lesson.wait_continue(state)
        elif kind == "label":
            lesson.wait(lambda s: s["state"] == "INTERACTING", 60, "label board")
            page.pump(1.0)
            lesson.shot("CFU06-ready")
            t = page.evaluate("window.__learning.labelTargets()", await_promise=False)
            tag = t["tags"][0]
            wrong_shape = next(sh for sh in t["shapes"] if sh["id"] != LABEL_ANSWERS[tag["id"]])
            lesson.drag(tag, wrong_shape, steps=12)
            lesson.wait(lambda s: s["feedback"] in ("incorrect", "retry"), 20, "CFU06 wrong feedback")
            page.pump(0.3)
            lesson.shot("CFU06-wrong")
            lesson.wait(lambda s: s["state"] == "INTERACTING", 30, "CFU06 open again")
            while True:
                t = page.evaluate("window.__learning.labelTargets()", await_promise=False)
                if not t or not t["tags"]:
                    break
                tag = t["tags"][0]
                shape = next(sh for sh in t["shapes"] if sh["id"] == LABEL_ANSWERS[tag["id"]])
                lesson.drag(tag, shape, steps=12)
                page.pump(0.8)
            placed = page.evaluate("[...document.querySelectorAll('.ws-label-card')].map((c) => [c.dataset.shape, [...c.querySelectorAll('.ws-slot .ws-tag')].map((t) => t.dataset.tag)])", await_promise=False)
            check(dict((k, sorted(v)) for k, v in placed) == {"P": ["right", "scalene"], "Q": ["isosceles", "obtuse"]}, f"CFU06: two tags on each triangle {placed}")
            lesson.wait_continue(state)
        elif kind == "handoff":
            lesson.wait(lambda s: page.evaluate("!!document.querySelector('.ws-bridge.is-drawn')", await_promise=False), 60, "the bridge drawn on the blueprint")
            page.pump(0.8)
            lesson.shot("SUMMARY-bridge")
            lesson.wait(lambda s: s["state"] == "WAITING_FOR_INPUT", 60, "the call to action")
            page.pump(0.4)
            lesson.shot("SUMMARY-cta")
            # A collected card tapped: its explanation again, on the bridge and in the beaver's voice.
            card = page.evaluate("(() => { const c = document.querySelector('.ws-recap-card--isosceles'); if (!c || c.disabled) return null; const r = c.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()", await_promise=False)
            check(card is not None, "SUMMARY: the collected cards can be tapped")
            if card:
                page.click(card["x"], card["y"])
                lesson.wait(lambda s: "isosceles. two sides are equal" in (s.get("narration") or "").lower() and page.evaluate("!!document.querySelector('.ws-focus.ws-recap-card--isosceles .ws-figure__label.is-shown')", await_promise=False), 30, "SUMMARY: the tapped card explained again, in focus")
                page.pump(0.6)
                lesson.shot("SUMMARY-card-replay")
                check(page.evaluate("[...document.querySelectorAll('.ws-focus .ws-figure__label')].map((t) => t.textContent).sort().join(',') === '5 cm,5 cm,6 cm'", await_promise=False), "SUMMARY: the isosceles example's lengths on its card (5 cm, 5 cm, 6 cm)")
                lesson.wait(lambda s: page.evaluate("!document.querySelector('.ws-focus')", await_promise=False), 30, "SUMMARY: the replay ends and the card is back in its place")
            lesson.click_button(lambda b: "build the bridge" in b["text"].lower(), "Build the bridge")
            # The sheet and the table fade and the site comes back: the crane's how-to-play in the game, the
            # operator's closing line on its own. Never the lesson again (L-02).
            page.wait_for("!!document.querySelector('.howto-card') || (document.querySelector('.speech-bubble__text .visually-hidden')?.textContent || '').includes('Great work')", timeout=60, label="the game (or the closing line) after the workshop")
            page.pump(1.2)
            lesson.shot("back-to-game")
            check(page.evaluate("!document.querySelector('.learning-replay') && ![...document.querySelectorAll('button')].some((b) => /learn again/i.test(b.textContent))", await_promise=False), "L-02: no Learn again after the lesson")
            saved = page.evaluate(f"localStorage.getItem('{PROGRESS_KEY}')", await_promise=False)
            check(saved is None or json.loads(saved) == {"stage": "crane", "task": 0}, f"L-02: the lesson is done in the saved place ({saved})")
            check(page.evaluate("!document.querySelector('.workshop') && !document.querySelector('.learning-backdrop')", await_promise=False), "the blueprint and the worktable are gone once the scene resumes")
            check(page.evaluate("!!document.querySelector('#crane .builder:not([hidden])')", await_promise=False), "the beaver is back in the cab")
            after_lesson(lesson)
            return
        else:
            raise RuntimeError(f"unhandled kind {kind}")
        prev = sid
        if sid not in last:
            last[sid] = lesson.state()


def after_lesson(lesson):
    """The gates after the lesson: mute, replay, and the review panel's navigation (D key, list, Back, Next)."""
    page = lesson.page
    mute = "(() => { const b = document.getElementById('mute'); return b ? b.getAttribute('aria-pressed') : null; })()"
    before = page.evaluate(mute, await_promise=False)
    page.click_selector("#mute")
    page.pump(0.3)
    toggled = page.evaluate(mute, await_promise=False)
    page.click_selector("#mute")
    page.pump(0.3)
    back = page.evaluate(mute, await_promise=False)
    check(before == "false" and toggled == "true" and back == "false", f"mute: the sound button mutes and unmutes ({before} -> {toggled} -> {back})")
    # Carrying on after a reload (L-02): a learner on L08 reloads and presses Play; the lesson opens on L08, no opening.
    jump = GAME_URL + ("&" if "?" in GAME_URL else "?") + "start=learning&lesson=L08"
    open_at(page, jump)
    page.click_selector(".start-button")
    lesson.wait(lambda s: s["id"] == "L08" and s["state"] in ("NARRATING", "WAITING_FOR_INPUT", "INTERACTING", "DEMONSTRATING"), 60, "L08 by its review link")
    page.pump(1.0)
    # The review panel is a reviewer's aid only (A-06): the D key does nothing for a learner.
    page.key("d", "KeyD")
    page.pump(0.4)
    check(page.evaluate("!document.querySelector('.ws-debug')", await_promise=False), "A-06: the D key opens no review panel without ?debug=1")
    # The stage never scrolls inside its frame (L-05): nothing is clipped at the top.
    check(page.evaluate("document.getElementById('stage').scrollTop === 0 && document.scrollingElement.scrollTop === 0", await_promise=False), "L-05: the stage is not scrolled")
    saved = page.evaluate(f"localStorage.getItem('{PROGRESS_KEY}')", await_promise=False)
    check(saved and json.loads(saved) == {"stage": "lesson", "lesson": "L08"}, f"the screen the learner is on is saved ({saved})")
    open_at(page, GAME_URL)
    page.click_selector(".start-button")
    page.wait_for("!!document.querySelector('.workshop.is-up')", timeout=40, label="the blueprint after the reload")
    bubble = page.evaluate("document.querySelector('.speech-bubble__text .visually-hidden')?.textContent || ''", await_promise=False)
    lesson.wait(lambda s: s["id"] is not None, 30, "the lesson after the reload")
    check(lesson.state()["id"] == "L08" and "bridge to build" not in bubble, f"L-02: after a reload Play carries on at L08, not the opening ({lesson.state()['id']})")
    page.pump(0.8)
    lesson.shot("resumed-L08")


def open_at(page, url):
    page.navigate("data:text/html,next", timeout=20)
    page.navigate(url, timeout=40)
    page.wait_for("!document.getElementById('loader')", timeout=40, label="loader removed")
    page.wait_for("!!document.querySelector('.title-scene .start-button')", timeout=20, label="Play")
    page.pump(1.2)


def open_game(profile):
    last_error = None
    for _ in range(3):
        chrome = launch_chrome(DEBUG_PORT, profile)
        try:
            page = connect_page(DEBUG_PORT, timeout=20)
            page.navigate("data:text/html,warm-up", timeout=20)
            page.navigate(GAME_URL, timeout=40)
            page.wait_for("!document.getElementById('loader')", timeout=40, label="loader removed")
            return chrome, page
        except Exception as error:
            last_error = error
            chrome.terminate()
            time.sleep(1)
    raise RuntimeError(f"could not open the game: {last_error}")


WATCH = None


def run():
    server = start_static_server(ROOT, PORT)
    time.sleep(0.8)
    profile = tempfile.mkdtemp(prefix="learning-qa-")      # a throwaway browser profile, outside the screenshots
    chrome, page = open_game(profile)
    lesson = Lesson(page)
    started = time.time()
    global WATCH
    # FLASH=<dir>: every painted frame is watched for blips (a frame that flashes and is gone), saved there.
    WATCH = FlashWatch(page, os.environ["FLASH"]) if os.environ.get("FLASH") else None
    try:
        page.wait_for("!!document.querySelector('.title-scene .start-button')", timeout=20, label="Play")
        page.pump(1.6)
        lesson.shot("00-title")
        check(page.evaluate("(() => { const s = document.querySelector('.title-mark').getBoundingClientRect(); const p = document.querySelector('.start-button').getBoundingClientRect(); return Math.abs((s.left + s.right) / 2 - (p.left + p.right) / 2) < 2; })()", await_promise=False), "title: the sign and Play share one centre line")
        page.click_selector(".start-button")
        page.pump(0.6)
        lesson.shot("00-title-push-in")
        # The opening (L-01): four lines from the cab, each over its moment, moving on by itself; no frame is tried.
        said = "(document.querySelector('.speech-bubble__text .visually-hidden')?.textContent || '')"
        for key, words in (("I01", "bridge to build"), ("I02", "triangular frames"), ("I03", "look different"), ("I04", "tell them apart")):
            page.wait_for(f"{said}.includes({json.dumps(words)})", timeout=40, label=f"the opening, {key}")
            page.pump(0.9)
            lesson.shot(f"00-{key}")
            check(page.evaluate("!document.querySelector('.triangle.is-rejected, .triangle.is-falling, .claw-cargo .triangle')", await_promise=False), f"{key}: no frame is tried or dropped")
        # I05 on the blueprint, then L01.
        page.wait_for("!!document.querySelector('.workshop.is-up')", timeout=40, label="the board is up")
        page.wait_for("(document.querySelector('.ws-narration__text')?.textContent || '').includes('closer look')", timeout=30, label="the opening, I05 on the sheet")
        page.pump(0.6)
        lesson.shot("00-I05")
        check(page.evaluate("!!document.querySelector('#crane .builder[hidden]') && !!document.querySelector('.learning-backdrop.is-on')", await_promise=False), "the scene settles on the worktable: cab empty, worktable on")
        play(lesson)
    except Exception as error:
        failures.append(f"exception: {error}")
        print("  EXCEPTION", error)
        try:
            lesson.shot("failure")
        except Exception:
            pass
    finally:
        if WATCH:
            blips = WATCH.stop()
            print(f"flash watch: {WATCH.frames} frames, {len(blips)} blip(s)")
            for blip in blips:
                print("  blip", blip)
        problems = [c for c in page.console if c[0] in ("error", "warning")]
        print("console errors/warnings:", problems)
        print("exceptions:", page.errors)
        check(not problems and not page.errors, "no console errors or warnings")
        chrome.terminate()
        server.terminate()
        time.sleep(0.5)
        shutil.rmtree(profile, ignore_errors=True)
    print(f"\n{len(failures)} failure(s) in {time.time() - started:.0f}s")
    for failure in failures:
        print(" -", failure)
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(run())
