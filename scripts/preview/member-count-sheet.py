"""Contact sheet for confirming band member counts (docs/plans/faces/face-detection-plan.md §2.1).

Each photo in a saved project's photo pool gets a number, its name, and the faces the detector found
(yellow boxes) with their count. The user says how many band members each photo really has; that is the
yardstick for every face-detection step.

    python scripts/preview/member-count-sheet.py reference/test-shows/braille/output/braille.flyer
"""
import base64
import io
import json
import os
import sys

from PIL import Image, ImageDraw, ImageFont

PER_SHEET = 18
COLS = 6
TW, TH = 360, 360
LABEL = 54


def font(size):
    for name in ("arialbd.ttf", "arial.ttf", "DejaVuSans-Bold.ttf"):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            pass
    return ImageFont.load_default()


def load(asset, project_path):
    src = asset.get("src")
    if src and src.startswith("data:"):
        return Image.open(io.BytesIO(base64.b64decode(src.split(",", 1)[1])))
    folder = os.path.splitext(project_path)[0] + ".assets"
    return Image.open(os.path.join(folder, asset["file"]))


def main(path):
    p = json.load(open(path, encoding="utf8"))
    ids = p["show"]["photoIds"]
    out_dir = os.path.dirname(path)
    big, small = font(22), font(15)
    sheets = []
    for start in range(0, len(ids), PER_SHEET):
        chunk = ids[start : start + PER_SHEET]
        rows = (len(chunk) + COLS - 1) // COLS
        sheet = Image.new("RGB", (COLS * TW, rows * (TH + LABEL)), "#202020")
        d = ImageDraw.Draw(sheet)
        for k, aid in enumerate(chunk):
            a = p["assets"][aid]
            im = load(a, path).convert("RGB")
            im.thumbnail((TW - 8, TH - 8))
            ox = (k % COLS) * TW + (TW - im.width) // 2
            oy = (k // COLS) * (TH + LABEL) + (TH - im.height) // 2
            sheet.paste(im, (ox, oy))
            an = a.get("analysis") or {}
            faces = an.get("faces") or []
            for f in faces:
                x0, y0 = ox + f["x"] * im.width, oy + f["y"] * im.height
                d.rectangle([x0, y0, x0 + f["w"] * im.width, y0 + f["h"] * im.height], outline="#ffd400", width=2)
            lx, ly = (k % COLS) * TW + 6, (k // COLS) * (TH + LABEL) + TH + 2
            d.text((lx, ly), f"{start + k + 1}", fill="#ffffff", font=big)
            d.text((lx + 44, ly + 3), f"faces found: {len(faces)}" + ("  (you marked)" if an.get("facesManual") else ""), fill="#ffd400", font=small)
            d.text((lx, ly + 28), a["name"][:44], fill="#bbbbbb", font=small)
        name = os.path.join(out_dir, f"member-count-sheet-{start // PER_SHEET + 1}.png")
        sheet.save(name)
        sheets.append(name)
    print("\n".join(sheets))


if __name__ == "__main__":
    main(sys.argv[1])
