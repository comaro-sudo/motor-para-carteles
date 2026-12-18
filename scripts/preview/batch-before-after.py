"""Before/after sheets of two BRAILLE batches (e.g. FLYER_OUT=faces-before / faces-after).

Pairs flyers by photo name + recipe style (ids and seeds differ between runs) and shows only what changed:
moved photo or text, new flyers, flyers that are gone.

    python scripts/preview/batch-before-after.py <before dir> <after dir> <out prefix>
"""
import collections, json, os, sys
from PIL import Image, ImageDraw, ImageFont

before, after, prefix = sys.argv[1:4]
T, PER_ROW, PER_SHEET = (240, 320), 3, 12
font = ImageFont.truetype('arialbd.ttf', 14)


def load(d):
    p = json.load(open(os.path.join(d, 'braille.flyer'), encoding='utf8'))
    files = sorted(f for f in os.listdir(d) if f.split('-')[0].isdigit() and f.endswith('.png'))
    assert len(files) == len(p['variants']), (d, len(files), len(p['variants']))
    out, seen = {}, collections.Counter()
    for f, v in zip(files, p['variants']):
        r = v['recipe']
        name = p['assets'][r['photoId']]['name']
        key = json.dumps([name, r['templateId'], r.get('format'), r.get('style')], sort_keys=True)
        seen[key] += 1
        geo = []
        for e in v['elements']:
            c = e.get('crop') or {}
            geo.append([e.get('bind') or e['name'], *(round(e.get(k) or 0, 3) for k in ('x', 'y', 'w', 'fontSize')), *(round(c.get(k, 0), 3) for k in 'xywh')])
        out[key, seen[key]] = dict(file=os.path.join(d, f), geo=geo, name=name, layout=r['templateId'], no=f.split('-')[0])
    faces = {a['name']: len((a.get('analysis') or {}).get('faces') or []) for a in p['assets'].values()}
    return out, faces, len(p.get('heldBack') or [])


(b, fb, hb), (a, fa, ha) = load(before), load(after)
pairs = [(b.get(k), a.get(k)) for k in sorted(set(a) | set(b), key=lambda k: (a.get(k) or b.get(k))['name'])]
pairs = [(x, y) for x, y in pairs if not x or not y or x['geo'] != y['geo']]
print(f'flyers {len(b)} -> {len(a)}, held back {hb} -> {ha}; changed {sum(1 for x, y in pairs if x and y)}, new {sum(1 for x, y in pairs if not x)}, gone {sum(1 for x, y in pairs if not y)}')
print('faces per photo:', {n[:26]: f'{fb.get(n)} -> {c}' for n, c in fa.items() if fb.get(n) != c})
by = collections.defaultdict(lambda: [0, 0, 0])
for x, y in pairs:
    by[(y or x)['name'][:26]][0 if x and y else 1 if y else 2] += 1
print('per photo [changed, new, gone]:', dict(by))
for s in range(0, len(pairs), PER_SHEET):
    part = pairs[s:s + PER_SHEET]
    cw, ch = 2 * T[0] + 14, T[1] + 24
    sheet = Image.new('RGB', (PER_ROW * cw, -(-len(part) // PER_ROW) * ch), '#1c1c1c')
    d = ImageDraw.Draw(sheet)
    for i, (x, y) in enumerate(part):
        ox, oy = (i % PER_ROW) * cw, (i // PER_ROW) * ch
        for j, (v, none) in enumerate(((x, '(no flyer)'), (y, '(gone)'))):
            if v:
                im = Image.open(v['file']).convert('RGB')
                im.thumbnail((T[0] - 4, T[1]))
                sheet.paste(im, (ox + j * T[0], oy))
            else:
                d.text((ox + j * T[0] + 70, oy + 150), none, fill='#999', font=font)
        v = y or x
        d.text((ox + 2, oy + T[1] + 3), f"{(x or {}).get('no', '-')} > {(y or {}).get('no', '-')} {v['layout']} {v['name'][:26]}", fill='#ffd400', font=font)
    f = f'{prefix}-{s // PER_SHEET + 1}.png'
    sheet.save(f)
    print(f)
