"""Cuts the pigeon sheet (Figma AI, tools/art/pigeon-sheet.png: six poses, transparent) into one sprite strip.

Writes assets/images/wildlife/pigeon.png: six frames of one size, left to right
    0 perched   1 pecking   2 landing (wings up, feet forward)   3 wings up   4 gliding   5 wings down
Every frame is pasted so the bird's anchor sits on the same point of its cell, so the game places any frame
at one point with no per-frame offsets:
    perched, pecking, landing: the anchor is between the feet, where they touch the perch;
    flying: the anchor is where the feet would be, measured from the eye as on the perched pose,
            so the head stays steady while the wings beat.
Prints the cell size and the anchor for js/gameplay/wildlife.js (ART.pigeon). Run after changing the sheet.
"""
import os

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
SRC = os.path.join(ROOT, "tools/art/pigeon-sheet.png")
OUT = os.path.join(ROOT, "assets/images/wildlife/pigeon.png")
SCALE = 0.2          # sheet px -> sprite px (a perched bird about 70 px tall: sharp at the size it is shown)
PAD = 2              # sprite px of clear space around the largest pose

# The sheet's poses, read left to right, top row first; the strip's order is the same.
POSES = ("perched", "pecking", "landing", "up", "glide", "down")
STANDING = {"perched", "pecking", "landing"}


def poses(rgba):
    """The six birds as (box, mask), in reading order (largest six blobs; wing tips that cross cells stay whole)."""
    alpha = np.asarray(rgba)[:, :, 3] > 16
    labels, count = ndimage.label(alpha)
    sizes = ndimage.sum(alpha, labels, range(1, count + 1))
    keep = [i + 1 for i in np.argsort(sizes)[::-1][:6]]
    birds = []
    for label in keep:
        ys, xs = np.nonzero(labels == label)
        birds.append(((xs.min(), ys.min(), xs.max() + 1, ys.max() + 1), labels == label))
    # Reading order: row by the box's vertical centre (two rows), then left to right.
    mid = rgba.height / 2
    birds.sort(key=lambda b: (0 if (b[0][1] + b[0][3]) / 2 < mid else 1, b[0][0]))
    return birds


def colour_mask(px, mask, test):
    r, g, b = px[:, :, 0].astype(int), px[:, :, 1].astype(int), px[:, :, 2].astype(int)
    return mask & test(r, g, b) & (px[:, :, 3] > 200)


def eye(px, mask):
    """Centre of the orange iris."""
    ys, xs = np.nonzero(colour_mask(px, mask, lambda r, g, b: (r > 200) & (g > 90) & (g < 185) & (b < 70)))
    return xs.mean(), ys.mean()


def feet(px, mask):
    """Between the feet, at their lowest point (pink toes)."""
    ys, xs = np.nonzero(colour_mask(px, mask, lambda r, g, b: (r > 190) & (g < 150) & (b > 80) & (r - g > 70)))
    low = ys.max()
    near = ys > low - 25
    return xs[near].mean(), float(low)


def main():
    sheet = Image.open(SRC).convert("RGBA")
    px = np.asarray(sheet)
    birds = poses(sheet)
    found = dict(zip(POSES, birds))
    ex, ey = eye(px, found["perched"][1])
    fx, fy = feet(px, found["perched"][1])
    to_feet = (fx - ex, fy - ey)

    cuts = []
    for name in POSES:
        box, mask = found[name]
        if name in STANDING:
            ax, ay = feet(px, mask)
        else:
            x, y = eye(px, mask)
            ax, ay = x + to_feet[0], y + to_feet[1]
        art = sheet.copy()
        art.putalpha(Image.fromarray(np.where(mask, px[:, :, 3], 0).astype(np.uint8)))
        cuts.append((name, art.crop(box), box[0] - ax, box[1] - ay))   # the crop's top-left from the anchor

    # One cell for all: the union of every pose around its anchor (sprite px).
    left = min(dx for _, _, dx, _ in cuts) * SCALE - PAD
    top = min(dy for _, _, _, dy in cuts) * SCALE - PAD
    right = max(dx + art.width for _, art, dx, _ in cuts) * SCALE + PAD
    bottom = max(dy + art.height for _, art, _, dy in cuts) * SCALE + PAD
    cell_w, cell_h = int(np.ceil(right - left)), int(np.ceil(bottom - top))
    anchor = (-left, -top)

    strip = Image.new("RGBA", (cell_w * len(cuts), cell_h), (0, 0, 0, 0))
    for i, (name, art, dx, dy) in enumerate(cuts):
        # Resample with premultiplied alpha (no dark fringe), on a sub-pixel exact offset.
        w, h = max(1, round(art.width * SCALE)), max(1, round(art.height * SCALE))
        small = art.convert("RGBa").resize((w, h), Image.LANCZOS).convert("RGBA")
        strip.alpha_composite(small, (i * cell_w + round(anchor[0] + dx * SCALE), round(anchor[1] + dy * SCALE)))
    strip.save(OUT, optimize=True)
    print(f"{os.path.relpath(OUT, ROOT)}: {len(cuts)} frames of {cell_w} x {cell_h}, anchor ({anchor[0]:.1f}, {anchor[1]:.1f})")


if __name__ == "__main__":
    main()
