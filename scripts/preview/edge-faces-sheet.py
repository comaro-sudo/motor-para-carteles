"""Sheet of what the edge face search finds (docs/plans/faces/edge-faces-plan.md).

Reads bench/tmp/edge-faces.json (written by `node tests/e2e/run.mjs edge-faces-report`). Green: faces the user
marked. Yellow: the detector's own finds. Red: every new edge find (score >= SCORE) with its score.

    python scripts/preview/edge-faces-sheet.py <out.png> [photo numbers, e.g. 1,8,26] [tiles|mirrored|...]
"""
import json, sys
from PIL import Image, ImageDraw, ImageFont

SCORE, T, COLS = 0.75, 460, 3
KIND = sys.argv[3] if len(sys.argv) > 3 else 'tiles'
photos = json.load(open('bench/tmp/edge-faces.json', encoding='utf8'))
pick = [int(n) for n in sys.argv[2].split(',')] if len(sys.argv) > 2 else [p['n'] for p in photos]
photos = [p for p in photos if p['n'] in pick]
font = ImageFont.truetype('arialbd.ttf', 17)
rows = (len(photos) + COLS - 1) // COLS
sheet = Image.new('RGB', (COLS * T, rows * (T + 28)), '#202020')
for i, p in enumerate(photos):
    im = Image.open(p['file']).convert('RGB')
    im.thumbnail((T - 8, T - 8))
    d = ImageDraw.Draw(im)

    def box(b, colour, width, label=''):
        x, y = b['x'] * im.width, b['y'] * im.height
        d.rectangle([x, y, x + b['w'] * im.width, y + b['h'] * im.height], outline=colour, width=width)
        if label:
            d.text((x + 3, y + 2), label, fill=colour, font=font)

    for b in p['truth'] or []:
        box(b, '#19e019', 5)
    for b in p['known']:
        box(b, '#ffd400', 2)
    for f in p['found'][KIND]:
        if f['score'] >= SCORE:
            box(f['box'], '#ff3030', 2, f"{f['score']:.2f}")
    x, y = (i % COLS) * T, (i // COLS) * (T + 28)
    sheet.paste(im, (x + 4, y + 4))
    ImageDraw.Draw(sheet).text((x + 6, y + T + 2), f"{p['n']} {p['name'][:34]}", fill='white', font=font)
sheet.save(sys.argv[1])
print(sys.argv[1])
