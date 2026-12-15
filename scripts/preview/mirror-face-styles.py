"""Style samples for the face copies in a mirrored floor reflection (docs/plans/mirror/mirror-guards-plan.md).

The user asked (2026-12-13) whether the blurred faces could look more "artsy", like a glitch. This draws
every frame that has floor faces to hide (cases.json `blur` boxes) once per style, as it would print,
plus a close-up of the floor, so the user can pick one. Samples only: nothing in the engine changes.

    python scripts/preview/mirror-face-styles.py reference/test-shows/braille/output/braille.flyer

Writes mirror-guards-preview/styles-NN-<photo>.png. Deterministic (seeded per box).
"""
import base64, io, json, os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageOps

sys.path.insert(0, os.path.dirname(__file__))
from importlib import import_module

prev = import_module('mirror-preview')  # mosaic(), render()

TILE = 900   # bigger than the before/after sheets: the effects need pixels to be judged
H = 640


def soft_mask(size, oval, feather):
    m = Image.new('L', size, 0)
    d = ImageDraw.Draw(m)
    inset = (size[0] * 0.1, size[1] * 0.1) if oval else (size[0] * 0.06, size[1] * 0.06)
    shape = [inset[0], inset[1], size[0] - inset[0], size[1] - inset[1]]
    (d.ellipse if oval else d.rectangle)(shape, fill=255)
    return m.filter(ImageFilter.GaussianBlur(radius=max(2, feather)))


def fx_blur(region, rng, s=1.0):
    return region.filter(ImageFilter.GaussianBlur(radius=max(2, region.width * 0.15 * s))), True


def fx_glitch(region, rng, s=1.0):
    """Horizontal slices shifted sideways + red/blue channel split (digital glitch)."""
    a = np.asarray(region).copy()
    h, w, _ = a.shape
    y = 0
    while y < h:
        bh = int(rng.integers(max(2, h // 16), max(3, h // 5)))
        shift = int(rng.uniform(-0.35, 0.35) * s * w)
        a[y:y + bh] = np.roll(a[y:y + bh], shift, axis=1)
        y += bh
    k = max(1, int(w * 0.05 * s))
    a[..., 0] = np.roll(a[..., 0], k, axis=1)
    a[..., 2] = np.roll(a[..., 2], -k, axis=1)
    return Image.fromarray(a), False


def fx_pixelsort(region, rng, s=1.0):
    """Each column's pixels sorted by brightness: the face melts into vertical streaks."""
    a = np.asarray(region).copy()
    h = a.shape[0]
    seg = max(1, int(h / (4 if s < 0.8 else 2 if s < 1.5 else 1)))  # light: short streaks, strong: whole column
    for y0 in range(0, h, seg):
        part = a[y0:y0 + seg]
        luma = part @ np.array([0.299, 0.587, 0.114])
        order = np.argsort(-luma, axis=0)  # bright on top, like light dripping down the floor
        a[y0:y0 + seg] = np.take_along_axis(part, order[..., None], axis=0)
    return Image.fromarray(a.astype(np.uint8)), False


def fx_ripple(region, rng, s=1.0):
    """Rows pushed sideways by a wave, then softened: a reflection on water."""
    a = np.asarray(region)
    h, w, _ = a.shape
    out = np.empty_like(a)
    amp, period, phase = w * 0.12 * s, max(6, h / 3.2), rng.uniform(0, 6.28)
    for yy in range(h):
        out[yy] = np.roll(a[yy], int(amp * np.sin(2 * np.pi * yy / period + phase)), axis=0)
    return Image.fromarray(out).filter(ImageFilter.GaussianBlur(radius=max(1, w * 0.04 * s))), True


def fx_mosaic(region, rng, s=1.0):
    """Big square pixels (censor mosaic)."""
    bw = max(1, int(region.width / (7 / s)))
    small = region.resize((max(1, region.width // bw), max(1, region.height // bw)), Image.BILINEAR)
    return small.resize(region.size, Image.NEAREST), True


def fx_scanline(region, rng, s=1.0):
    """VHS: every other row dropped dark, sideways jitter per row, colour bleed."""
    a = np.asarray(region).astype(np.int16).copy()
    h, w, _ = a.shape
    for yy in range(h):
        a[yy] = np.roll(a[yy], int(rng.normal(0, w * 0.04 * s)), axis=0)
    a[::2] = a[::2] * max(0.2, 1 - 0.55 * s)
    a[..., 0] = np.roll(a[..., 0], max(2, int(w * 0.04)), axis=1)
    img = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    return img.filter(ImageFilter.GaussianBlur(radius=max(1, w * 0.015 * s))), False


STYLES = [
    ('blur (current)', fx_blur),
    ('glitch slices', fx_glitch),
    ('pixel sort', fx_pixelsort),
    ('water ripple', fx_ripple),
    ('mosaic', fx_mosaic),
    ('VHS scanlines', fx_scanline),
]


STRENGTHS = [('light', 0.5), ('medium', 1.0), ('strong', 1.8)]


def fx_soft_blur(k, feather):
    """Blur even softer than 'light' (user, 2026-12-13): radius k × box width, extra-wide feathered oval."""
    def fx(region, rng, s=1.0):
        return region.filter(ImageFilter.GaussianBlur(radius=max(1, region.width * k))), ('soft', feather)
    return fx


# The user's picks (2026-12-13): light VHS = default, medium VHS + blur = variations; blur "even softer".
PICKED = [
    ('DEFAULT: light VHS', fx_scanline, 0.5),
    ('variation: medium VHS', fx_scanline, 1.0),
    ('blur light (liked)', fx_blur, 0.5),
    ('blur softer A (r 0.05, soft edge)', fx_soft_blur(0.05, 0.16), 1.0),
    ('blur softer B (r 0.035, soft edge)', fx_soft_blur(0.035, 0.2), 1.0),
    ('blur softer C (r 0.025, very soft edge)', fx_soft_blur(0.025, 0.26), 1.0),
]


def apply(grid, w, h, boxes, fx, seed, s=1.0):
    out = grid.copy()
    for n, b in enumerate(boxes):
        bw, bh = b['w'] * w, b['h'] * h
        x0, y0 = (b['x'] + 2) * w - bw * 0.35, (b['y'] + 2) * h - bh * 0.25
        r = tuple(round(v) for v in (x0, y0, x0 + bw * 1.7, y0 + bh * 1.5))
        region = out.crop(r)
        done, oval = fx(region, np.random.default_rng(seed * 101 + n), s)
        if isinstance(oval, tuple):  # ('soft', feather): oval with an extra-wide feather
            mask = soft_mask(region.size, True, region.width * oval[1])
        else:
            mask = soft_mask(region.size, oval, region.width * (0.08 if oval else 0.04))
        out.paste(done, r[:2], mask)
    return out


def floor_zoom(img, crop, boxes, frame_aspect, w, h, width):
    """Close-up of the floor faces inside the rendered panel (with the reflected bodies above for context)."""
    ys = [b['y'] for b in boxes] + [b['y'] + b['h'] for b in boxes]
    top = max(crop['y'], min(ys) - 0.18)
    bot = min(crop['y'] + crop['h'], max(ys) + 0.06)
    x0, y0 = (crop['x'] + 2) * w, (top + 2) * h
    part = img.crop((round(x0), round(y0), round(x0 + crop['w'] * w), round((bot + 2) * h)))
    return part.resize((width, max(1, round(width * part.height / part.width))))


def main(project):
    out = os.path.join(os.path.dirname(project), 'mirror-guards-preview')
    cases = [c for c in json.load(open(os.path.join(out, 'cases.json'), encoding='utf8')) if c.get('blur')]
    assets = json.load(open(project, encoding='utf8'))['assets']
    for f in os.listdir(out):
        if (f.startswith('styles-') or f.startswith('picked-')) and f.endswith('.png'):
            os.remove(os.path.join(out, f))  # only sheets this script made
    for i, c in enumerate(cases):
        a = assets[c['assetId']]
        img = Image.open(io.BytesIO(base64.b64decode(a['src'].split(',', 1)[1]))).convert('RGB')
        img.thumbnail((TILE, TILE))
        w, h = img.size
        grid = prev.mosaic(img)
        panels, zooms = [], []
        old_h = prev.H
        prev.H = H
        for s, (name, fx) in enumerate(STYLES):
            g = apply(grid, w, h, c['blur'], fx, i * 10 + s)
            p = prev.render(g, w, h, c['next'], c['frameAspect'])
            panels.append((name, p))
            zooms.append(floor_zoom(g, c['next'], c['blur'], c['frameAspect'], w, h, p.width))
        prev.H = old_h
        pad, head = 20, 56
        zh = max(z.height for z in zooms)
        sheet = Image.new('RGB', (sum(p.width for _, p in panels) + pad * (len(panels) + 1), head + H + pad + zh + pad), (30, 30, 30))
        d = ImageDraw.Draw(sheet)
        d.text((pad, 8), f"{c['name'][:70]}  frame h/w {c['frameAspect']:.2f}  - floor-reflection face styles (bottom row: close-up)", fill=(255, 255, 255))
        x = pad
        for (name, p), z in zip(panels, zooms):
            d.text((x, 32), name, fill=(140, 220, 255))
            sheet.paste(p, (x, head))
            sheet.paste(z, (x, head + H + pad))
            x += p.width + pad
        sheet.save(os.path.join(out, f"styles-{i + 1:02d}-{c['name'][:40].strip()}.png"))

        # Strength grid: one row per style, light / medium / strong across; floor close-ups.
        cell_w, label_w = 620, 150
        rows = []
        for si, (name, fx) in enumerate(STYLES):
            cells = [floor_zoom(apply(grid, w, h, c['blur'], fx, i * 10 + si, s), c['next'], c['blur'], c['frameAspect'], w, h, cell_w)
                     for _, s in STRENGTHS]
            rows.append((name, cells))
        row_h = max(cell.height for _, cells in rows for cell in cells)
        gsheet = Image.new('RGB', (label_w + (cell_w + pad) * len(STRENGTHS) + pad, head + (row_h + pad) * len(rows)), (30, 30, 30))
        d = ImageDraw.Draw(gsheet)
        d.text((pad, 8), f"{c['name'][:70]}  frame h/w {c['frameAspect']:.2f}  - floor faces: style x strength (close-ups)", fill=(255, 255, 255))
        for k, (sname, _) in enumerate(STRENGTHS):
            d.text((label_w + k * (cell_w + pad), 32), sname, fill=(140, 220, 255))
        for r, (name, cells) in enumerate(rows):
            y = head + r * (row_h + pad)
            d.text((pad, y + row_h // 2 - 6), name, fill=(140, 220, 255))
            for k, cell in enumerate(cells):
                gsheet.paste(cell, (label_w + k * (cell_w + pad), y))
        gsheet.save(os.path.join(out, f"styles-{i + 1:02d}-grid-{c['name'][:40].strip()}.png"))

        # The user's picks + softer blur candidates: close-ups in a 3 x 2 grid.
        cols = 3
        cells = [(name, floor_zoom(apply(grid, w, h, c['blur'], fx, i * 10 + 7, s), c['next'], c['blur'], c['frameAspect'], w, h, cell_w))
                 for name, fx, s in PICKED]
        ch = max(cell.height for _, cell in cells)
        nrows = (len(cells) + cols - 1) // cols
        psheet = Image.new('RGB', ((cell_w + pad) * cols + pad, head + (ch + 26 + pad) * nrows), (30, 30, 30))
        d = ImageDraw.Draw(psheet)
        d.text((pad, 8), f"{c['name'][:70]}  - your picks + softer blur options (close-ups)", fill=(255, 255, 255))
        for k, (name, cell) in enumerate(cells):
            x, y = pad + (k % cols) * (cell_w + pad), head + (k // cols) * (ch + 26 + pad)
            d.text((x, y), name, fill=(140, 220, 255))
            psheet.paste(cell, (x, y + 22))
        psheet.save(os.path.join(out, f"picked-{i + 1:02d}-{c['name'][:40].strip()}.png"))
    print(f'{len(cases)} x 2 style sheets in {out}')


if __name__ == '__main__':
    main(sys.argv[1])
