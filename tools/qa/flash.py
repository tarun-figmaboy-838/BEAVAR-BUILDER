"""Flash and glitch watch for a QA run: records every frame the browser paints (CDP screencast) and flags blips, where
part of the screen changes for one short frame and then changes straight back (something shown for a frame before its
entrance, a frame of empty board between two screens, an image missing for a frame). Each blip is saved as the frame
before, the blip and the frame after, side by side, named by the screen it happened on.

    watch = FlashWatch(page, out_dir)      # page: cdp.CDP; starts recording
    watch.label = "L19"                   # the screen now on (names the saved blips)
    watch.stop()                          # -> list of blips

Local only: reads the browser it is given, nothing else.
"""
import base64
import io
import json
import os
import sys

sys.path.append("/Users/tarundiwedi/Library/Python/3.9/lib/python/site-packages")
import numpy as np  # noqa: E402
from PIL import Image  # noqa: E402

SIZE = (192, 108)          # frames are compared small: a blip must cover a real area, not a few pixels
LEVEL = 60                 # a pixel changed if its colour moved this far (RGB distance)
EXCESS = 110               # ... and the middle frame is this far off the way between the frames round it
MIN_AREA = 60              # this many small pixels (about 0.3% of the screen)
MAX_SHOWN = 0.07           # seconds: a frame on screen this briefly (about 4 frames at 60 fps), gone again, is a blip


class FlashWatch:
    def __init__(self, page, out_dir, width=960):
        self.page, self.out = page, out_dir
        os.makedirs(out_dir, exist_ok=True)
        self.label = "start"
        self.blips, self.frames = [], 0
        self.history = []          # (time, small RGB array, jpeg bytes, label) of the last three frames
        self.ack_id = 10 ** 7
        page.event_handlers.append(self._on_event)
        page.send("Page.startScreencast", {"format": "jpeg", "quality": 70, "maxWidth": width, "maxHeight": width * 9 // 16, "everyNthFrame": 1})

    def _on_event(self, msg):
        if msg.get("method") != "Page.screencastFrame":
            return
        params = msg["params"]
        self.ack_id += 1                    # ack at once (no wait for the reply), or the browser stops sending
        self.page.ws.send_text(json.dumps({"id": self.ack_id, "method": "Page.screencastFrameAck", "params": {"sessionId": params["sessionId"]}}))
        data = base64.b64decode(params.pop("data"))
        if self.page.events and self.page.events[-1] is msg:
            self.page.events.pop()          # keep the event log small
        at = params.get("metadata", {}).get("timestamp", 0.0)
        small = np.asarray(Image.open(io.BytesIO(data)).convert("RGB").resize(SIZE, Image.BILINEAR), dtype=np.float32)
        self.frames += 1
        self.history.append((at, small, data, self.label))
        if len(self.history) > 3:
            self.history.pop(0)
        if len(self.history) == 3:
            self._check()

    def _check(self):
        (t0, a, ja, _), (t1, b, jb, label), (t2, c, jc, _) = self.history
        if not 0 < t2 - t1 <= MAX_SHOWN or t1 <= t0:
            return                          # shown too long to be a blip, or frames that came out of order
        far = lambda p, q: np.sqrt(((p - q) ** 2).sum(axis=2))
        ab, bc, ac = far(a, b), far(b, c), far(a, c)
        # A blip: the middle frame is far from both frames round it and not on the way from one to the other (a
        # fade or a colour change passes between them; yellow -> blank -> red does not).
        blip = (ab > LEVEL) & (bc > LEVEL) & (ab + bc - ac > EXCESS)
        area = int(blip.sum())
        if area < MIN_AREA:
            return
        ys, xs = np.nonzero(blip)
        # Motion is not a blip: a thing moving past also changes the frames round the spot (it was there, now it
        # is here); a blip changes only the spot itself.
        y0, y1, x0, x1 = max(0, ys.min() - 3), ys.max() + 4, max(0, xs.min() - 3), xs.max() + 4
        if int(((ac > LEVEL) & ~blip)[y0:y1, x0:x1].sum()) > area * 0.4:
            return
        box = [int(xs.min() * 100 / SIZE[0]), int(ys.min() * 100 / SIZE[1]), int(xs.max() * 100 / SIZE[0]), int(ys.max() * 100 / SIZE[1])]
        name = f"{len(self.blips):03d}-{label}"
        frames = [Image.open(io.BytesIO(j)).convert("RGB") for j in (ja, jb, jc)]
        w, h = frames[0].size
        strip = Image.new("RGB", (w * 3, h), "white")
        for i, im in enumerate(frames):
            strip.paste(im, (i * w, 0))
        strip.save(os.path.join(self.out, name + ".jpg"), quality=80)
        self.blips.append({"name": name, "screen": label, "shown_ms": round((t2 - t1) * 1000), "area": area, "box_pct": box})

    def stop(self):
        try:
            self.page.send("Page.stopScreencast")
        except Exception:
            pass
        if self._on_event in self.page.event_handlers:
            self.page.event_handlers.remove(self._on_event)
        with open(os.path.join(self.out, "blips.json"), "w") as handle:
            json.dump({"frames": self.frames, "blips": self.blips}, handle, indent=1)
        return self.blips
