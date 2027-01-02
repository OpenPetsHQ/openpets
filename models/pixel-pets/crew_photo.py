"""The whole crew in one picture, everybody doing their own trick in turn.

    crew_photo.py <out folder>

It writes crew.webp and crew-film.webp. Their copies in the app are `whats-new/5.1.0-pixel.webp` and `5.1.0-pixel-film.webp`.
"""
import sys
from pathlib import Path

from PIL import Image, ImageOps

from animate import CREW, load, paint

WIDTH, HEIGHT, SCALE = 224, 52, 6   # drawn pixels, and how big each one becomes
STEP, LENGTH = 90, 7200             # milliseconds; everybody's idle fits twice
BACK = ["astronaut", "lumberjack", "owl", "chef", "sir-bones", "explorer", "captain", "rocker", "ghost"]
FRONT = [name for name in ["penguin", "builder", "cat", "robot", "mushroom", "skater", "wizard", "skeleton", "frog", "viking", "bunny", "fox", "knight", "pirate"]]
SKY, CLOUD, HILL, HILL_EDGE, GRASS, GRASS_EDGE, TUFT = "#78d7fc", "#c4f0ff", "#8ddb7a", "#a9ea92", "#58b85c", "#74cf70", "#46a150"


def scenery():
    picture = Image.new("RGB", (WIDTH * SCALE, HEIGHT * SCALE), SKY)
    def block(x, y, w, h, color):
        picture.paste(color, (x * SCALE, y * SCALE, (x + w) * SCALE, (y + h) * SCALE))
    for x, y in ((18, 5), (88, 3), (158, 7), (202, 3)):
        block(x, y, 14, 2, CLOUD)
        block(x + 3, y - 2, 7, 2, CLOUD)
    block(0, 29, WIDTH, HEIGHT - 29, HILL)
    block(0, 29, WIDTH, 1, HILL_EDGE)
    block(0, 46, WIDTH, HEIGHT - 46, GRASS)
    block(0, 46, WIDTH, 1, GRASS_EDGE)
    for x in range(5, WIDTH, 23):
        block(x, 49, 2, 1, TUFT)
        block(x + 11, 36, 2, 1, "#79c968")
    return picture


class Performer:
    def __init__(self, name, middle, floor, starts_at):
        colors, clips, own_tricks, size, self.foot, units = load(name)
        self.scale = SCALE * units // 12
        looks_left = middle > WIDTH / 2
        def film(clip):
            frames, pace = clips[clip]
            art = [paint(frame, colors, size) for frame in frames]
            art = [ImageOps.mirror(a) for a in art] if looks_left else art
            return [a.resize((a.width * self.scale, a.height * self.scale), Image.NEAREST) for a in art], pace
        self.idle, self.trick = film("idle"), film(next(iter(own_tricks)))
        self.starts_at = starts_at
        self.at = (middle * SCALE - size[0] * self.scale // 2, floor * SCALE - (self.foot + 1) * self.scale)

    def picture(self, time):
        art, pace = self.trick
        since = (time - self.starts_at) % LENGTH
        if since < len(art) * pace:
            return art[since // pace]
        art, pace = self.idle
        return art[(time + self.starts_at) // pace % len(art)]


target = Path(sys.argv[1])
assert sorted(BACK + FRONT) == sorted(CREW)
back = [Performer(name, 14 + round(i * 24.5), 37, i * 2900 % LENGTH) for i, name in enumerate(BACK)]
front = [Performer(name, 9 + round(i * 15.85), 50, (i * 4300 + 700) % LENGTH) for i, name in enumerate(FRONT)]
ground = scenery()
frames = []
for time in range(0, LENGTH, STEP):
    frame = ground.copy()
    for performer in back + front:
        picture = performer.picture(time)
        frame.paste(picture, performer.at, picture)
    frames.append(frame)
frames[0].save(target / "crew.webp", lossless=True, method=6)
frames[0].save(target / "crew-film.webp", save_all=True, append_images=frames[1:], duration=STEP, loop=0, lossless=True, method=4)
