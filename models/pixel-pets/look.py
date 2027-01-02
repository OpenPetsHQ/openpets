"""Every picture of some clips on one sheet: look.py <pet folder> <out.png> <clip[:every nth]> ..."""
import sys

from PIL import Image

PER_ROW = 14
folder, target, *wanted = sys.argv[1:]
rows = []
for item in wanted:
    clip, _, every = item.partition(":")
    film = Image.open(f"{folder}/clips/{clip}.webp")
    pictures = []
    for i in range(0, film.n_frames, int(every or 1)):
        film.seek(i)
        pictures.append(film.convert("RGBA"))
    rows += [pictures[a:a + PER_ROW] for a in range(0, len(pictures), PER_ROW)]
width, height = (side + 1 for side in rows[0][0].size)
sheet = Image.new("RGB", (PER_ROW * width, len(rows) * height), "#78d7fc")
for y, row in enumerate(rows):
    for x, picture in enumerate(row):
        sheet.paste(picture, (x * width, y * height), picture)
scale = max(1, 1500 // sheet.width)
sheet.resize((sheet.width * scale, sheet.height * scale), Image.NEAREST).save(target)
