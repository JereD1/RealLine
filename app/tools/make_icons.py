"""Draw the RealLine "RT" icon and write every size the app needs.

Usage:  python tools/make_icons.py

Recreates the RT mark: a dark circle with an indigo glow on the upper-right and
lower-left rims, fine grain, white bold "RT" and a white dot. Proportions are
measured from the original 1920x1080 artwork (circle radius 293 px).
To use the original artwork instead, run with  --from path/to/square.png
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

APP = Path(__file__).resolve().parent.parent
ICONS = APP / "src-tauri" / "icons"


def draw_mark(size: int, fill: float) -> Image.Image:
    """The mark on a transparent square; `fill` = circle diameter / canvas size."""
    ss = 4  # supersample for smooth edges
    S = size * ss
    cx = cy = S / 2
    r = S * fill / 2

    # Background gradient: black core, indigo glow near the rim (upper right, fainter lower left).
    y, x = np.mgrid[0:S, 0:S].astype(np.float32)
    dx, dy = (x - cx) / r, (y - cy) / r
    dist = np.sqrt(dx * dx + dy * dy)

    def glow(px, py, radius, strength):
        d = np.sqrt((dx - px) ** 2 + (dy - py) ** 2)
        return strength * np.clip(1 - d / radius, 0, 1) ** 1.8

    g = glow(0.95, -0.55, 1.15, 1.0) + glow(-1.0, 0.45, 0.75, 0.55)
    rim = np.clip((dist - 0.35) / 0.65, 0, 1)  # glow stays near the edge
    t = np.clip(g * rim, 0, 1)[..., None]
    core = np.array([2, 2, 8], np.float32)
    indigo = np.array([46, 44, 150], np.float32)
    rgb = core + (indigo - core) * t
    rng = np.random.default_rng(7)
    rgb += rng.normal(0, 5.0, (S, S, 1)).astype(np.float32) * (0.3 + t)  # grain, stronger in the glow
    rgb = np.clip(rgb, 0, 255).astype(np.uint8)

    alpha = (np.clip((r - dist * r) + 0.5, 0, 1) * 255).astype(np.uint8)
    img = Image.fromarray(np.dstack([rgb, alpha]), "RGBA")

    # Letters, drawn as shapes in the original artwork's pixel coordinates
    # (circle centre 960,540, radius 293) and scaled onto this canvas.
    def P(x, y_):
        return (cx + (x - 960) / 293 * r, cy + (y_ - 540) / 293 * r)

    def box(x0, y0, x1, y1):
        a, b = P(x0, y0), P(x1, y1)
        return (a[0], a[1], b[0], b[1])

    k = r / 293
    mask = Image.new("L", (S, S), 0)
    m = ImageDraw.Draw(mask)
    # R: stem, bowl with its counter cut out, straight diagonal leg
    m.rectangle(box(766, 432, 811, 683), fill=255)
    m.rounded_rectangle(box(766, 432, 918, 578), radius=70 * k, fill=255, corners=(False, True, True, False))
    m.rounded_rectangle(box(811, 469, 873, 542), radius=35 * k, fill=0, corners=(False, True, True, False))
    m.rectangle(box(766, 469, 811, 542), fill=255)
    m.polygon([P(867, 548), P(915, 548), P(961, 683), P(913, 683)], fill=255)
    # T: crossbar and stem
    m.rectangle(box(951, 432, 1131, 470), fill=255)
    m.rectangle(box(1017, 432, 1065, 683), fill=255)
    # dot
    m.ellipse(box(1149, 428, 1205, 484), fill=255)
    img.paste(Image.new("RGBA", (S, S), (255, 255, 255, 255)), (0, 0), mask)

    return img.resize((size, size), Image.LANCZOS)


def from_artwork(path: str, size: int, fill: float) -> Image.Image:
    src = Image.open(path).convert("RGBA")
    side = min(src.size)
    src = src.crop(((src.width - side) // 2, (src.height - side) // 2,
                    (src.width + side) // 2, (src.height + side) // 2))
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    inner = int(size * fill)
    canvas.paste(src.resize((inner, inner), Image.LANCZOS), ((size - inner) // 2,) * 2)
    return canvas


def main() -> None:
    src = sys.argv[sys.argv.index("--from") + 1] if "--from" in sys.argv else None
    make = (lambda n, f: from_artwork(src, n, f)) if src else draw_mark

    full = make(1024, 0.96)   # Windows: the circle fills the icon
    mac = make(1024, 0.80)    # macOS: Apple's icon grid leaves a margin

    full.save(ICONS / "icon.ico", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
    full.resize((512, 512), Image.LANCZOS).save(ICONS / "icon.png")
    full.resize((32, 32), Image.LANCZOS).save(ICONS / "32x32.png")
    full.resize((128, 128), Image.LANCZOS).save(ICONS / "128x128.png")
    full.resize((256, 256), Image.LANCZOS).save(ICONS / "128x128@2x.png")
    mac.save(ICONS / "icon.icns")
    full.resize((96, 96), Image.LANCZOS).save(APP / "ui" / "logo.png")
    full.resize((128, 128), Image.LANCZOS).save(APP / "overlay" / "icons" / "realline.png")
    print("icons written to", ICONS)


if __name__ == "__main__":
    main()
