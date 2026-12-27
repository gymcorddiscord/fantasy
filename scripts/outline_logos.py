"""Draws the white outline around every school logo.

Reads frontend/public/logos/*.png and writes frontend/public/logos/outlined/*.png,
which is what the site shows. Run it after adding or changing a logo:
    python3 scripts/outline_logos.py        (needs Pillow and numpy)

Why not CSS: it was four 1px drop-shadow filters, one per side. On screens at 150%, 1px is
one and a half dots, and all four rounded the same way, so the left and top came out thicker.
A finished picture has nothing to round, and long lists scroll without any filters to draw.
"""
from pathlib import Path

import numpy as np
from PIL import Image

LOGOS = Path(__file__).resolve().parent.parent / "frontend/public/logos"
CANVAS = 140  # a 128px logo plus 6px on each side
OUTLINE = 6  # 1px when the logo is shown at 24px
FINE = 4  # work this many times larger, so the edge comes out smooth


def outlined(logo):
    logo = logo.convert("RGBA")
    page = Image.new("RGBA", (CANVAS, CANVAS))
    # Centre what you can see, not the file: some files have more empty space on one side.
    box = logo.getchannel("A").point(lambda a: 255 if a >= 128 else 0).getbbox()
    page.paste(logo, (round((CANVAS - box[0] - box[2]) / 2), round((CANVAS - box[1] - box[3]) / 2)))

    big = page.getchannel("A").resize((CANVAS * FINE,) * 2, Image.Resampling.BICUBIC)
    shape = np.asarray(big) >= 128
    r = round(OUTLINE * FINE)
    grown = np.zeros_like(shape)
    n = CANVAS * FINE
    for dy in range(-r, r + 1):  # a round brush, one row at a time
        half = int((r * r - dy * dy) ** 0.5)
        rows = shape[max(0, -dy) : n - max(0, dy)]
        sums = np.pad(np.cumsum(np.pad(rows, ((0, 0), (half, half))), axis=1, dtype=np.int32), ((0, 0), (1, 0)))
        grown[max(0, dy) : n - max(0, -dy)] |= sums[:, 2 * half + 1 :] > sums[:, : -(2 * half + 1)]

    white = Image.new("RGBA", page.size, "white")
    white.putalpha(Image.fromarray(grown.astype(np.uint8) * 255).resize(page.size, Image.Resampling.BOX))
    white.alpha_composite(page)
    return white


if __name__ == "__main__":
    out = LOGOS / "outlined"
    out.mkdir(exist_ok=True)
    files = sorted(LOGOS.glob("*.png"))
    for f in files:
        outlined(Image.open(f)).quantize(256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE).save(out / f.name, optimize=True)
    print(f"{len(files)} logos outlined")
