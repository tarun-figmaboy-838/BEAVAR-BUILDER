"""Measures when each word is spoken in every narration clip, for word-by-word captions in sync with
the voice (dual coding). Writes js/data/vo-word-times.js: { clipId: [startMs, ...] } (one per word).

How: the clip is decoded to 16 kHz mono PCM (macOS afconvert); a 10 ms loudness envelope marks where
the voice is speaking; the words are laid along that spoken time in proportion to their syllables, so
a word never starts inside a pause and the pauses after commas and full stops land where they are.
Run after recording or replacing clips:  python3 tools/vo_word_times.py
"""
import array
import json
import math
import os
import re
import subprocess
import tempfile
import wave

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
VO_DIR = os.path.join(ROOT, "assets/audio/vo")
LINES = os.path.join(ROOT, "js/data/vo-lines.js")
OUT = os.path.join(ROOT, "js/data/vo-word-times.js")
FRAME_MS = 10
MIN_GAP_MS = 90        # quieter stretches shorter than this are inside a word, not a pause
MIN_VOICED_MS = 40     # louder blips shorter than this are clicks, not speech


def syllables(word):
    word = re.sub(r"[^a-z0-9°]", "", word.lower())
    if not word:
        return 1
    if word.isdigit() or "°" in word:
        return {"2": 1, "3": 1, "90": 2, "90°": 4}.get(word, 2)
    groups = re.findall(r"[aeiouy]+", word)
    count = len(groups) - (1 if word.endswith("e") and len(groups) > 1 and not word.endswith("le") else 0)
    return max(1, count)


def envelope(path):
    with tempfile.TemporaryDirectory() as tmp:
        # Raw 16-bit little-endian PCM ("caff" container, read past its header): works for MP3 and AAC clips
        # alike (AAC otherwise decodes to WAVE_FORMAT_EXTENSIBLE, which the wave module cannot read).
        raw_path = os.path.join(tmp, "clip.caf")
        subprocess.run(["afconvert", path, raw_path, "-f", "caff", "-d", "LEI16@16000", "-c", "1"], check=True, capture_output=True)
        rate = 16000
        data = open(raw_path, "rb").read()
        at = data.find(b"data")                  # CAF: 'data' chunk = 4-byte type, 8-byte size, 4-byte edit count, then samples
        samples = array.array("h", data[at + 16:at + 16 + ((len(data) - at - 16) // 2) * 2])
    step = rate * FRAME_MS // 1000
    return [math.sqrt(sum(s * s for s in samples[i:i + step]) / max(1, len(samples[i:i + step]))) for i in range(0, len(samples), step)]


def voiced_regions(env):
    peak = max(env) or 1
    floor = sorted(env)[len(env) // 10]
    threshold = floor + (peak - floor) * 0.08
    regions, start = [], None
    for i, value in enumerate(env + [0]):
        if value >= threshold and start is None:
            start = i
        elif value < threshold and start is not None:
            regions.append([start, i])
            start = None
    merged = []
    for region in regions:
        if merged and (region[0] - merged[-1][1]) * FRAME_MS < MIN_GAP_MS:
            merged[-1][1] = region[1]
        else:
            merged.append(region)
    return [(a * FRAME_MS, b * FRAME_MS) for a, b in merged if (b - a) * FRAME_MS >= MIN_VOICED_MS]


def lay(weights, regions, start, end):
    """Lays words (by syllable weight) along the voiced time between start and end ms."""
    runs = [(max(a, start), min(b, end)) for a, b in regions if b > start and a < end] or [(start, end)]
    spoken = sum(b - a for a, b in runs) or 1
    def clock(position):
        for a, b in runs:
            if position <= b - a:
                return a + position
            position -= b - a
        return runs[-1][1]
    total, acc, times = sum(weights), 0.0, []
    for weight in weights:
        times.append(clock(spoken * acc / total))
        acc += weight
    return times


def word_times(text, regions):
    words = text.split()
    weights = [syllables(word) for word in words]
    # 1. Where each sentence or clause starts: a word after a comma or full stop opens a run of speech that
    #    follows a real pause (250 ms or more), never inside the pause. Of the pauses near the even estimate,
    #    a full stop takes the longest, a comma the nearest. (Always taking the next run skipped ahead past
    #    speech when the estimate was already inside a later run, and bunched the rest of the line at the end.)
    even = lay(weights, regions, regions[0][0], regions[-1][1])
    starts, last = {0: regions[0][0]}, regions[0][0]
    for i in range(1, len(words)):
        if not re.search(r"[,.!?]$", words[i - 1]):
            continue
        estimate = even[i]
        near = [(a, a - regions[k - 1][1]) for k, (a, _) in enumerate(regions)
                if k and a >= last + 90 * i and a - regions[k - 1][1] >= 250 and estimate - 700 <= a <= estimate + 1500]
        if near:
            if re.search(r"[.!?]$", words[i - 1]):
                at = max(near, key=lambda c: (c[1], -abs(c[0] - estimate)))[0]
            else:
                at = min(near, key=lambda c: abs(c[0] - estimate))[0]
        else:
            at = max(estimate, last + 90)
        starts[i] = last = at
    # 2. Each clause's words are laid along its own spoken time, so a snap never bunches the words after it.
    keys = sorted(starts)
    times = []
    for n, first in enumerate(keys):
        stop = keys[n + 1] if n + 1 < len(keys) else len(words)
        end = starts[keys[n + 1]] if n + 1 < len(keys) else regions[-1][1]
        times += lay(weights[first:stop], regions, starts[first], end)
    out = []
    for t in times:
        out.append(int(round(max(t, out[-1] + 90) if out else t)))   # always forward, a short beat apart
    return out


def main():
    source = open(LINES, encoding="utf-8").read()
    entries = re.findall(r'"([^"]+)":\s*\{\s*id:\s*"([^"]+)",\s*file:\s*"([^"]+)"', source)
    result = {}
    for text, clip_id, filename in entries:
        path = os.path.join(VO_DIR, filename)
        if not os.path.isfile(path):
            continue
        regions = voiced_regions(envelope(path))
        if not regions:
            continue
        result[clip_id] = word_times(text, regions)
        print(f"{clip_id}: {len(text.split())} words, speech {regions[0][0]}..{regions[-1][1]} ms in {len(regions)} runs -> {result[clip_id]}")
    with open(OUT, "w", encoding="utf-8") as handle:
        handle.write("/** Generated by tools/vo_word_times.py: when each word starts in each narration clip (ms, at 1x). */\n")
        handle.write("export const VO_WORD_TIMES = Object.freeze(" + json.dumps(result, indent=2) + ");\n")


if __name__ == "__main__":
    main()
