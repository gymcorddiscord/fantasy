"""Writes where each school's logo is inside its square picture, and how much of that it fills.

The pictures are all 140 by 140, but a wide logo like LSU's fills only a third of that. The cloud of
logos on All teams goes by this, so schools with equal picks look equally big. Run it after
outline_logos.py when a logo is added or changed:
    python3 scripts/logo_bounds.py        (needs Pillow and numpy)
"""
from pathlib import Path

import numpy as np
from PIL import Image

FRONTEND = Path(__file__).resolve().parent.parent / "frontend"

rows = []
for file in sorted((FRONTEND / "public/logos/outlined").glob("*.png")):
    seen = np.asarray(Image.open(file).convert("RGBA"))[:, :, 3] > 40
    size = len(seen)
    down, across = np.flatnonzero(seen.any(axis=1)), np.flatnonzero(seen.any(axis=0))
    left, top = across[0], down[0]
    w, h = across[-1] + 1 - left, down[-1] + 1 - top
    values = [*(round(100 * v / size) for v in (left, top, w, h)), round(100 * seen.sum() / (w * h))]
    rows.append(f"    '{file.stem}': [{', '.join(map(str, values))}]")

(FRONTEND / "src/lib/logoBounds.ts").write_text(
    "/** For each school's outlined logo, in percent: left, top, width and height inside its square picture, and how much of that box it fills.\n"
    " * Made by scripts/logo_bounds.py. */\n"
    "export const LOGO_BOUNDS: Record<string, [number, number, number, number, number]> = {\n" + ",\n".join(rows) + "\n};\n"
)
