"""Before/after sheets for docs/plans/mirror/mirror-guards-plan.md.

Reads <project>.flyer and mirror-guards-preview/cases.json (written by
src/model/__tests__/mirrorGuards.preview.test.ts) and draws, for every frame whose crop would change,
today's crop next to the guarded one. Green boxes: the band's faces. Red boxes: their mirrored copies
(with the hair/edge margins the guard uses). Magenta: outside the 3x3 grid (smeared pixels today).

    python scripts/preview/mirror-preview.py reference/test-shows/braille/output/braille.flyer
"""
import base64, io, json, os, sys
from PIL import Image, ImageDraw, ImageFilter, ImageOps

HAIR, EDGE = 0.6, 0.02
TILE = 420  # photo tile size (long side) in the preview
H = 520     # height of each rendered frame


def mosaic(img):
    """3x3 mirror grid with a magenta border of one tile (outside the grid)."""
    w, h = img.size
    fx = ImageOps.mirror(img)
    fy = ImageOps.flip(img)
    fxy = ImageOps.flip(fx)
    grid = Image.new('RGB', (w * 5, h * 5), (255, 0, 255))
    tiles = {(-1, -1): fxy, (0, -1): fy, (1, -1): fxy, (-1, 0): fx, (0, 0): img, (1, 0): fx, (-1, 1): fxy, (0, 1): fy, (1, 1): fxy}
    for (tx, ty), t in tiles.items():
        grid.paste(t, ((tx + 2) * w, (ty + 2) * h))
    return grid


def boxes(draw, faces, w, h):
    def rect(x, y, bw, bh, colour, width):
        draw.rectangle([(x + 2) * w, (y + 2) * h, (x + bw + 2) * w, (y + bh + 2) * h], outline=colour, width=width)

    for f in faces:
        rect(f['x'], f['y'], f['w'], f['h'], (0, 230, 0), 3)
        top = f['h'] * HAIR
        p = {'x': f['x'] - EDGE, 'y': f['y'] - top, 'w': f['w'] + 2 * EDGE, 'h': f['h'] + top + EDGE}
        flip = lambda a, n, t: a if t == 0 else (-(a + n) if t < 0 else 2 - (a + n))
        for tx in (-1, 0, 1):
            for ty in (-1, 0, 1):
                if tx == 0 and ty == 0:
                    continue
                rect(flip(p['x'], p['w'], tx), flip(p['y'], p['h'], ty), p['w'], p['h'], (255, 40, 40), 3)


def blur_floor(grid, w, h, blur):
    """Soft oval blur over each face copy in the floor reflection (photo coordinates, as from floorBlurBoxes)."""
    out = grid.copy()
    for b in blur:
        bw, bh = b['w'] * w, b['h'] * h
        x0, y0 = (b['x'] + 2) * w - bw * 0.25, (b['y'] + 2) * h - bh * 0.25
        x1, y1 = x0 + bw * 1.5, y0 + bh * 1.5
        r = tuple(round(v) for v in (x0, y0, x1, y1))
        region = out.crop(r)
        soft = region.filter(ImageFilter.GaussianBlur(radius=max(3, bw * 0.22)))
        mask = Image.new('L', region.size, 0)
        ImageDraw.Draw(mask).ellipse([region.width * 0.12, region.height * 0.12, region.width * 0.88, region.height * 0.88], fill=255)
        mask = mask.filter(ImageFilter.GaussianBlur(radius=max(2, bw * 0.12)))
        out.paste(soft, r[:2], mask)
    return out


def render(grid, w, h, crop, frame_aspect):
    x0, y0 = (crop['x'] + 2) * w, (crop['y'] + 2) * h
    part = grid.crop((round(x0), round(y0), round(x0 + crop['w'] * w), round(y0 + crop['h'] * h)))
    return part.resize((max(1, round(H / frame_aspect)), H))


def main(project):
    out = os.path.join(os.path.dirname(project), 'mirror-guards-preview')
    cases = json.load(open(os.path.join(out, 'cases.json'), encoding='utf8'))
    assets = json.load(open(project, encoding='utf8'))['assets']
    changed = [c for c in cases if c['status'] != 'same']
    for f in os.listdir(out):
        if f.endswith('.png'):
            os.remove(os.path.join(out, f))  # this folder only holds sheets made by this script
    photos = {}
    for i, c in enumerate(changed):
        a = assets[c['assetId']]
        if a['id'] not in photos:
            raw = base64.b64decode(a['src'].split(',', 1)[1])
            img = Image.open(io.BytesIO(raw)).convert('RGB')
            img.thumbnail((TILE, TILE))
            photos[a['id']] = (mosaic(img), *img.size)
        clean, w, h = photos[a['id']]
        marked = clean.copy()
        boxes(ImageDraw.Draw(marked), c['faces'], w, h)
        blurred = blur_floor(clean, w, h, c.get('blur', []))
        blurred_marked = blurred.copy()
        boxes(ImageDraw.Draw(blurred_marked), c['faces'], w, h)
        panels = [
            render(marked, w, h, c['old'], c['frameAspect']),
            render(blurred_marked, w, h, c['next'], c['frameAspect']),
            render(blurred, w, h, c['next'], c['frameAspect']),
        ]
        pad, head = 24, 70
        sheet = Image.new('RGB', (sum(p.width for p in panels) + pad * 4, H + head + pad), (30, 30, 30))
        x = pad
        for p in panels:
            sheet.paste(p, (x, head))
            x += p.width + pad
        d = ImageDraw.Draw(sheet)
        d.text((pad, 8), f"{c['name'][:60]}  frame h/w {c['frameAspect']:.2f}  ({len(c['flyers'])} flyers)", fill=(255, 255, 255))
        problems = ', '.join(p for p, on in (('shows face copies', c['oldCopies']), ('leaves the grid', c['oldOutside']), ('cuts a member', c['oldCuts'])) if on) or 'ok'
        d.text((pad, 30), f"TODAY: {'mirror' if c['oldMirror'] else 'normal crop'} - {problems}", fill=(255, 200, 120))
        x2 = panels[0].width + pad * 2
        d.text((x2, 30), f"GUARDED: {c['status']}{' - cuts a member' if c['nextCuts'] else ''}", fill=(140, 220, 255))
        d.text((x2, 48), f"{len(c.get('blur', []))} floor face(s) blurred", fill=(140, 220, 255))
        d.text((x2 + panels[1].width + pad, 30), 'GUARDED, as it would print', fill=(200, 200, 200))
        sheet.save(os.path.join(out, f"{i + 1:02d}-{c['name'][:40].strip()}-{c['frameAspect']:.2f}.png"))
    print(f'{len(changed)} sheets in {out}')


if __name__ == '__main__':
    main(sys.argv[1])
