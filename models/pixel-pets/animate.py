"""Brings the pixel characters to life and packs each one as a pet.

    animate.py <out folder> [names]          the pets, to try with `pet install --from-folder`
    animate.py --store <out folder> [names]  what publishing needs: a ZIP, previews and catalog entries

Everything is drawn looking right, where drawing is easiest, and turned to the
left at the end, which is how OpenPets expects Pixel pets.
"""
import hashlib
import json
import shutil
import sys
import zipfile
from datetime import datetime, timezone
from functools import cached_property
from pathlib import Path
from types import SimpleNamespace

from PIL import Image, ImageOps

import knight
import skeleton
import tricks
from characters import CHARACTERS, LIDS

TINY_SIZE, FLOOR, LEFT = (25, 22), 20, 6   # canvas, the row the feet stand on, and where a drawing starts
CREW = {
    "cat": ("Mittens", "A tuxedo cat in a blue jumper."), "penguin": ("Pip", "A penguin who never takes the red scarf off."),
    "fox": ("Maple", "A little fox with a green scarf and a big tail."), "frog": ("Puddle", "A frog in a yellow raincoat, hoping for rain."),
    "astronaut": ("Nova", "A tiny astronaut, a long way from home."), "wizard": ("Merle", "A wizard who is almost entirely beard."),
    "pirate": ("Salty", "A pirate who buried the treasure and forgot where."), "knight": ("Tin", "A brave little knight. The eyes glow a bit."),
    "viking": ("Bjorn", "A viking with a soft heart and a loud beard."), "mushroom": ("Morel", "A mushroom kid from the damp part of the forest."),
    "ghost": ("Boo", "A friendly ghost. Says boo, means hello."), "skeleton": ("Rattle", "A cheerful skeleton in a warm scarf. Comes apart easily."),
    "builder": ("Gus", "Fixes everything. Mostly with a hammer."), "owl": ("Hoot", "Guards the city until well past bedtime."),
    "captain": ("Captain Ember", "Saves the day before lunch."), "rocker": ("Axel", "Never takes the sunglasses off. Never."),
    "lumberjack": ("Woody", "All beard and checked shirts."), "bunny": ("Milo", "Lives in a bunny hood and will not be told otherwise."),
    "explorer": ("Dusty", "Looking for a lost temple, or at least the keys."), "robot": ("Unit 7", "Follows every rule, including the silly ones."),
    "chef": ("Basil", "Says every meal needs a bit more butter."), "skater": ("Robin", "Red hair, green hoodie, always up for a ride."),
    "sir-bones": ("Sir Bones", "A skeleton knight who still takes the job seriously."),
}
SKELETON_TRICKS = {"burst": "Fall to pieces", "lose-head": "Lose his head", "toss-head": "Toss his head"}
KNIGHT_TRICKS = {"fight": "Sword fight", "bang": "Bang his shield"}
# The gallery's buttons for trying a pet out: name on the button and group.
PREVIEWS = {"idle": ("Idle", "idle"), "walk-left": ("Walk", "movement"), "held": ("Held", "movement"), "greet": ("Greet", "actions"), "hop": ("Celebrate", "actions"),
            "happy": ("Petted", "actions"), "eat": ("Eat", "actions"), "read": ("Focus", "actions"), "sleep": ("Sleep", "actions")}
LOOPS = ("idle", "walk-right", "walk-left", "sleep", "held", "read")


class Body:
    """One tiny character and the small ways every one of them can move."""

    def __init__(self, name):
        self.colors, art = CHARACTERS[name]
        rows = art.strip("\n").split("\n")
        self.top = FLOOR - len(rows) + 1
        self.body = FLOOR - 4   # the head ends here
        self.still = {(x + LEFT, y + self.top): c for y, row in enumerate(rows) for x, c in enumerate(row) if c != "."}
        self.shut = {**self.still, **{(x + LEFT, y + self.top): c for (x, y), c in LIDS.get(name, {}).items()}}

    def nod(self, pixels):
        """The head sinks over the body, which reads as breathing or squashing."""
        return {**{q: c for q, c in pixels.items() if q[1] >= self.body}, **{(x, y + 1): c for (x, y), c in pixels.items() if y < self.body}}

    @cached_property
    def low(self):
        return self.nod(self.still)

    def up(self, height):
        return tricks.shift(self.still, dy=-height)

    def tilt(self, by, pixels=None):
        return {(x + (by if y < self.body else 0), y): c for (x, y), c in (pixels or self.still).items()}

    def step(self, is_left_down):
        """One foot stays on the floor while everything else rises, which makes a proper waddle."""
        return {**self.up(1), **{(x, y): c for (x, y), c in self.still.items() if y == FLOOR and (x < LEFT + 6.5) == is_left_down}}

    def dangle(self, by, is_left_up):
        return {(x + (by if y >= self.body else 0), y - 1 - (y == FLOOR and (x < LEFT + 6.5) == is_left_up)): c for (x, y), c in self.still.items()}

    def top_at(self, x):
        return min(y for (px, y) in self.still if px == x)


def tiny_clips(name):
    b = Body(name)
    hop = [b.low, b.up(2), b.up(4), b.up(5), b.up(4), b.up(2), b.low, b.still]
    sitting = {(x, y + 1): c for (x, y), c in b.shut.items() if y < FLOOR}
    breathing_out = {**{q: c for q, c in sitting.items() if q[1] > b.body}, **{(x, y + 1): c for (x, y), c in sitting.items() if y <= b.body}}
    if name == "ghost":
        floating = [1, 1, 2, 2, 2, 1, 1, 0, 0, 0] * 2
        idle = [tricks.shift(b.shut, dy=-2) if i in (13, 14) else b.up(height) for i, height in enumerate(floating)]
        walk = [b.up(n) for n in (1, 2, 2, 1)]
    else:
        idle = [b.shut if i in (8, 19) else b.still if i % 10 < 5 else b.low for i in range(24)]
        walk = [b.still, b.step(False), b.still, b.step(True)]
    wiggle = [b.tilt(-1), b.still, b.tilt(1), b.still]
    clips = {
        "idle": (idle, 150), "walk-right": (walk, 130), "walk-left": (walk, 130),
        "sleep": ([sitting] * 6 + [breathing_out] * 6, 160),
        "held": ([b.dangle(1, False), b.dangle(0, True), b.dangle(-1, False), b.dangle(0, True)], 130),
        "greet": (wiggle * 2 + hop, 90), "hop": (hop * 2, 75), "happy": ([b.tilt(-1), b.low, b.tilt(1), b.low] * 3, 110),
        "nod": ([b.still, b.low, b.low, b.still, b.low, b.low, b.still, b.still, b.up(1), b.still], 110),
        "oops": ([b.still, b.up(2), b.up(1), b.still] + [b.tilt(d, b.shut) for d in (-1, -1, 1, 1, -1, -1, 1, 1)] + [b.nod(b.shut)] * 5 + [b.low, b.still], 90),
        "eat": (tricks.eat_cookie(b), 100), "read": (tricks.read_book(b), 130),
    }
    trick, label, draw = tricks.TRICKS[name]
    clips[trick] = (draw(b), 85)
    return b.colors, clips, {trick: label}


def load(name):
    """Colors, clips and tricks, then the canvas, the floor row and how many screen units a pixel covers."""
    if name == "sir-bones":
        return knight.COLOURS, knight.clips(), KNIGHT_TRICKS, knight.SIZE, knight.FLOOR, knight.UNITS
    if name == "skeleton":
        bones = SimpleNamespace(still=skeleton.whole(), low=skeleton.whole(head=(0, 1)), shut=skeleton.whole(eyes="shut"), body=FLOOR - 4)
        clips = {**skeleton.clips(), "eat": (tricks.eat_cookie(bones), 100), "read": (tricks.read_book(bones), 130)}
        return skeleton.COLOURS, clips, SKELETON_TRICKS, TINY_SIZE, FLOOR, 12
    return *tiny_clips(name), TINY_SIZE, FLOOR, 12


def paint(pixels, colors, size):
    picture = Image.new("RGBA", size)
    for (x, y), c in pixels.items():
        if 0 <= x < size[0] and 0 <= y < size[1]:
            value = colors.get(c, c)
            picture.putpixel((x, y), (*(int(value[i:i + 2], 16) for i in (1, 3, 5)), 255))
    return picture


def pet_id(name):
    return name if name == "sir-bones" else f"tiny-{name}"


def bindings(clips):
    play = lambda *names: next(([{"animation": n}] for n in names if n in clips))
    actions = {"greet": play("greet"), "celebrate": play("hop"), "petted": play("happy"), "error": play("oops"), "acknowledge": play("nod", "greet")}
    if "eat" in clips:
        actions["eat"] = play("eat")
    states = {"resting": play("sleep")}
    if "read" in clips:
        states["focusing"] = play("read")
    return {"idle": play("idle"), "movement": {"left": "walk-left", "right": "walk-right"}, "held": "held", "states": states, "actions": actions}


def pack(name, out):
    colors, made, own_tricks, size, floor, units = load(name)
    title, about = CREW[name]
    pet = out / pet_id(name)
    shutil.rmtree(pet, ignore_errors=True)
    (pet / "clips").mkdir(parents=True)
    clips = {}
    for clip, (frames, pace) in made.items():
        art = [paint(frame, colors, size) for frame in frames]
        if clip != "walk-right":
            art = [ImageOps.mirror(picture) for picture in art]
        file = pet / "clips" / f"{clip}.webp"
        art[0].save(file, save_all=True, append_images=art[1:], duration=pace, loop=0, lossless=True, exact=True)
        clips[clip] = {"file": f"clips/{clip}.webp", "frames": Image.open(file).n_frames}   # equal neighbors were merged
    (pet / "pet.json").write_text(json.dumps({
        "format": "motion", "version": 2, "id": pet_id(name), "displayName": title, "description": about,
        "geometry": {"width": size[0], "height": size[1], "pixelsPerUnit": 1 / units, "footAnchor": {"x": size[0] / 2, "y": floor + 1}},
        "clips": clips,
        "animations": {c: {"play": "loop", "loop": c} if c in LOOPS else {"play": "once", "clip": c} for c in clips},
        "bindings": bindings(clips),
        "activities": [{"id": c, "displayName": label, "outfitId": "default", "animation": c} for c, label in own_tricks.items()],
    }, indent=2) + "\n")
    return pet, own_tricks


def stock(name, out):
    """A ZIP that is the same every time, previews at the size they were drawn, and the catalog entry."""
    pet, own_tricks = pack(name, out / "pets")
    previews = out / "previews" / pet.name
    shutil.rmtree(previews, ignore_errors=True)
    previews.mkdir(parents=True)
    Image.open(pet / "clips" / "idle.webp").convert("RGBA").save(previews / "thumbnail.webp", lossless=True, exact=True)
    shown = {c: look for c, look in PREVIEWS.items() if (pet / "clips" / f"{c}.webp").exists()} | {c: (label, "tricks") for c, label in own_tricks.items()}
    for clip in shown:
        shutil.copy(pet / "clips" / f"{clip}.webp", previews)
    archive = out / "zips" / f"{pet.name}.zip"
    archive.parent.mkdir(exist_ok=True)
    with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as packed:
        for file in sorted(q for q in pet.rglob("*") if q.is_file()):
            packed.writestr(zipfile.ZipInfo(str(file.relative_to(pet))), file.read_bytes(), zipfile.ZIP_DEFLATED)
    metadata = json.loads((pet / "pet.json").read_text())
    url = f"https://openpets.dev/pets/motion/{pet.name}"
    return {
        "id": pet.name, "displayName": metadata["displayName"], "description": metadata["description"],
        "thumbnail": f"{url}/thumbnail.webp", "previewClip": f"{url}/idle.webp",
        "previewClips": [{"id": c, "label": label, "url": f"{url}/{c}.webp", "group": group} for c, (label, group) in shown.items()],
        "isPixel": True, "previewWidth": metadata["geometry"]["width"], "previewHeight": metadata["geometry"]["height"],
        "zip": f"https://zip.openpets.dev/pets/{pet.name}/{pet.name}.zip", "zipBytes": archive.stat().st_size,
        "zipSha256": hashlib.sha256(archive.read_bytes()).hexdigest(),
        # Before 5.1.0 pixels are smoothed into a blur and nobody looks into the screen.
        "minOpenPetsVersion": "5.1.0", "revision": 1, "original": True, "author": "OpenPets",
        "createdAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT00:00:00.000Z"),
        "capabilities": {"outfitsCount": 1, "fetch": False, "tricksCount": len(own_tricks), "care": True},
    }


if __name__ == "__main__":
    for_store = "--store" in sys.argv
    target, *names = [a for a in sys.argv[1:] if a != "--store"]
    target = Path(target)
    target.mkdir(parents=True, exist_ok=True)
    if for_store:
        entries = [stock(name, target) for name in names or CREW]
        (target / "catalog-entries.json").write_text(json.dumps(entries, indent=2, ensure_ascii=False) + "\n")
    else:
        for name in names or CREW:
            pack(name, target)
    print(f"{len(names or CREW)} pets in {target}")
