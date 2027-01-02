"""Sir Bones: a skeleton knight, turned a little to his left but facing you.

Skull, ribs, hips and shield are drawn by hand below. Arms, legs and sword are
worked out from a pose, which says where his hips, hands and feet are; elbows and
knees follow. Light comes from the upper right, so every bone is darker on its left.
"""
import math

COLOURS = {
    "W": "#fbf6e9", "w": "#c9bfd0", "d": "#8d83a3", "K": "#1b1526",   # bone: light, shade, deep; ink
    "E": "#ffb02e", "L": "#f2f6fc", "M": "#a3b3cc", "m": "#6c7b99",   # eye glow; steel
    "B": "#f0b540", "b": "#a9701f", "R": "#c23a46", "r": "#861f38",   # brass; the red of his shield
    "G": "#6b4230", "S": "#fff3c4",                                   # grip; sparks
}
SIZE, FLOOR, MIDDLE = (76, 66), 63, 36
UNITS = 4   # screen units a pixel: whole pixels at Small, Medium, Large and Huge

SKULL = [
    "....wWWWWWW...",
    "..wwWWWWWWdWW.",
    ".wwWWWWWWdWWW.",
    ".wWWWWWWWWdWWW",
    "wwWWWWWWWWWWWW",
    "wwWWWWWWWWWWWW",
    "wwWKKKKWWKKKKW",
    "wwWKKKKWWKKKKW",
    "dwWKKKKWWKKKKW",
    ".dwWKKWWWWKKW.",
    "..dwWWWKKWWWW.",
    "...dwWWWWWWW..",
    "...wKWKWKWKW..",
]
JAW = ["...wWWWWWWWW..", "....dwWWWWW..."]
RIBS = [
    "..wWWWWWWWWW..",
    "wWWKKKWWKKKWWW",
    "wWWWWWWWWWWWWW",
    ".wKKKKWWKKKKW.",
    ".wWWWWWWWWWWW.",
    ".dwKKKWWKKKWW.",
    "..wWWWWWWWWW..",
    "..dwKKKKKKWW..",
    "...dwW..WWW...",
]
HIPS = ["dwW.wW.WWW", "dwWWWWWWWW", ".dwKWWKWW.", "..dwWWWW.."]
SHIELD = [
    "bBBBBBBBBBBBBBB",
    "bKKKKKKKKKKKKKB",
    "bKrrRRRRRRRRRKB",
    "bKrrRWWRWWRRRKB",
    "bKrrRWWRWWRRRKB",
    "bKrWWRRRRRWWRKB",
    "bKrWWRWWWRWWRKB",
    "bKrrRWWWWWRRRKB",
    "bKrrRWWWWWRRRKB",
    ".bKrrRRRRRRRKB.",
    ".bKrrRRRRRRRKB.",
    "..bKrrRRRRRKB..",
    "...bKKrRRKKB...",
    "....bbKKKBB....",
    "......bBB......",
]
FOOT = [".wWWW", "dwWWWW"]
STAND = dict(x=0, y=0, lean=0, hx=0, hy=0, sx=-12, sy=-3, blade=86, gx=7, gy=8, bx=-5, by=0, fx=5, fy=0, jaw=0, eyes=0, lx=0, ly=0, front=0)
#            blade: 0 points to the right, 90 up. eyes: 0 open, 1 shut, 2 happy. front: the sword passes before his face.
STEPPED = ("eyes", "lx", "ly", "front", "jaw")


def stamp(rows, x, y):
    return {(round(x) + i, round(y) + j): c for j, row in enumerate(rows) for i, c in enumerate(row) if c != "."}


def joint(a, b, first, second, way):
    """Where the elbow or knee goes between two ends, and the end it can really reach."""
    dx, dy = b[0] - a[0], b[1] - a[1]
    far = max(.01, math.hypot(dx, dy))
    reach = min(far, first + second - .05)
    along = (first ** 2 - second ** 2 + reach ** 2) / (2 * reach)
    off = math.sqrt(max(0, first ** 2 - along ** 2)) * way
    ux, uy = dx / far, dy / far
    return (a[0] + ux * along - uy * off, a[1] + uy * along + ux * off), (a[0] + ux * reach, a[1] + uy * reach)


def bone(a, b, back=False):
    """A shaft two pixels thick with a knob at each end, shaded on its left and underneath."""
    mask = set()
    for x in range(int(min(a[0], b[0])) - 3, int(max(a[0], b[0])) + 4):
        for y in range(int(min(a[1], b[1])) - 3, int(max(a[1], b[1])) + 4):
            px, py = b[0] - a[0], b[1] - a[1]
            t = max(0, min(1, ((x - a[0]) * px + (y - a[1]) * py) / max(.01, px * px + py * py)))
            if math.hypot(x - a[0] - t * px, y - a[1] - t * py) <= (1.5 if t < .12 or t > .88 else .95):
                mask.add((x, y))
    light, shade = ("w", "d") if back else ("W", "w")
    return {(x, y): shade if (x - 1, y) not in mask or ((x, y + 1) not in mask and (x + 1, y) in mask) else light for x, y in mask}


def sword(hand, degrees):
    a = math.radians(degrees)
    ux, uy = math.cos(a), -math.sin(a)
    out = {}
    for x in range(int(hand[0]) - 25, int(hand[0]) + 26):
        for y in range(int(hand[1]) - 25, int(hand[1]) + 26):
            dx, dy = x - hand[0], y - hand[1]
            along, aside = dx * ux + dy * uy, -dx * uy + dy * ux
            lit = aside * (1 if ux - uy > 0 else -1)
            if 4.5 < along <= 20 and abs(aside) <= max(.5, min(1.6, (20 - along) * .42)):
                out[(x, y)] = "M" if lit > .5 else "L"
            elif 3 <= along <= 4.5 and abs(aside) <= 4:
                out[(x, y)] = "B" if lit < 1 else "b"
            elif -3.4 <= along < 3 and abs(aside) <= 1:
                out[(x, y)] = "G"
            elif -5.4 <= along < -3.4 and abs(aside) <= 1.5:
                out[(x, y)] = "B"
    return out


def fist(hand, degrees):
    """Four fingers wrapped around the grip, whichever way the sword points."""
    a = math.radians(degrees)
    ux, uy = math.cos(a), -math.sin(a)
    out = {}
    for x in range(int(hand[0]) - 5, int(hand[0]) + 6):
        for y in range(int(hand[1]) - 5, int(hand[1]) + 6):
            dx, dy = x - hand[0], y - hand[1]
            along, aside = dx * ux + dy * uy, -dx * uy + dy * ux
            if abs(along) <= 2 and abs(aside) <= (2.4 if abs(along) < 1.5 else 2):
                out[(x, y)] = "W" if round(along) % 2 == 0 else "d"   # the gaps between the fingers are dark
    left = min(x for x, _ in out)
    return {(x, y): "w" if c == "W" and x == left else c for (x, y), c in out.items()}


def face(p):
    """Both eye sockets are holes with a small light in them; closing fills them with bone."""
    rows = [list(row) for row in SKULL]
    for left in (3, 9):
        if p["eyes"]:
            for y in (6, 7, 8, 9):
                for x in range(left, left + 4):
                    rows[y][x] = "W"
            for x, y in (((0, 8), (1, 8), (2, 8), (3, 8)) if p["eyes"] == 1 else ((0, 8), (1, 7), (2, 7), (3, 8))):
                rows[y][left + x] = "K"
        else:
            for x in (1, 2):
                rows[7][left + x] = rows[8][left + x] = "E"
    if p["lx"] < 0:   # turning his head moves the whole face across the skull
        for y in range(6, 13):
            row = rows[y]
            at = next(x for x, c in enumerate(row) if c != ".")
            rows[y] = row[:at + 1] + row[at + 2:13] + ["W" if row[12] != "." else "."] + row[13:]
    if p["ly"]:
        rows[6:12] = [list(SKULL[5])] + rows[6:11]
    return ["".join(row) for row in rows]


def draw(p, flash=(), over=()):
    """One picture of a pose, back to front. Every part brings its own dark edge."""
    hips = (round(MIDDLE + p["x"]), round(FLOOR - 13 + p["y"]))
    chest = (round(hips[0] + p["lean"]), hips[1] - 15)
    picture = {}

    def put(part):
        for x, y in part:
            for dx, dy in ((0, 1), (1, 0), (0, -1), (-1, 0)):
                if (x + dx, y + dy) not in part:
                    picture[(x + dx, y + dy)] = "K"
        picture.update(part)

    def leg(foot, root, back):
        knee, ankle = joint(root, foot, 6.2, 6.2, -1 if not back else 1)
        put(bone(root, knee, back))
        put(bone(knee, ankle, back))
        put({q: {"W": "w", "w": "d"}.get(c, c) if back else c for q, c in stamp(FOOT, ankle[0] - 2, ankle[1]).items()})

    def sword_arm():
        shoulder = (chest[0] - 7, chest[1] + 2)
        elbow, hand = joint(shoulder, (chest[0] + p["sx"] - 4, chest[1] + p["sy"]), 6.5, 6.5, 1 if p["sy"] > 5 and not p["front"] else -1)   # a raised hand has its elbow below it
        put(bone(shoulder, elbow))
        hand = (round(hand[0]), round(hand[1]))
        put(bone(elbow, hand))
        put(sword(hand, p["blade"]))
        put(fist(hand, p["blade"]))

    picture.update(flash)
    leg((MIDDLE + p["bx"] - 1, FLOOR - 1 - p["by"]), (hips[0] - 3, hips[1]), True)
    leg((MIDDLE + p["fx"] - 1, FLOOR - 1 - p["fy"]), (hips[0] + 3, hips[1]), False)
    for i in range(4):   # the spine, a knuckle at a time
        x = round(hips[0] + p["lean"] * i / 4)
        put({(x - 1, hips[1] - 3 - i): "w", (x, hips[1] - 3 - i): "W"} if i % 2 else {(x - 1, hips[1] - 3 - i): "d", (x, hips[1] - 3 - i): "w"})
    put(stamp(HIPS, hips[0] - 5, hips[1] - 2))
    if not p["front"]:
        sword_arm()
    put(stamp(RIBS, chest[0] - 7, chest[1]))
    left, top, jaw = chest[0] - 6 + round(p["hx"]), chest[1] - 14 + round(p["hy"]), p["jaw"]
    put(stamp(JAW, left, top + 13))
    if jaw:   # the head tips back and the mouth opens under it
        picture.update({(left + x, top + 13 - j): "K" for x in range(4, 12) for j in range(jaw + 1)})
    put(stamp(face(p), left, top - jaw))
    shoulder = (chest[0] + 6, chest[1] + 2)
    grip = (chest[0] + p["gx"] + 5, chest[1] + p["gy"])
    elbow, grip = joint(shoulder, grip, 6, 6, 1)
    put(bone(shoulder, elbow))
    put(bone(elbow, grip))
    put(stamp(SHIELD, grip[0] - 7, grip[1] - 6))
    if p["front"]:
        sword_arm()
    picture.update(over)
    return picture


def pose(**changes):
    return {**STAND, **changes}


def tween(*keys):
    """(steps, pose) pairs: each pose is reached in that many pictures, easing in and out."""
    out, before = [], keys[0][1]
    for steps, after in keys:
        for i in range(1, steps + 1):
            t = i / steps
            t = t * t * (3 - 2 * t)
            out.append({k: after[k] if k in STEPPED else before[k] + (after[k] - before[k]) * t for k in after})
        before = after
    return out


def hand_of(p):
    return MIDDLE + p["x"] + p["lean"] + p["sx"] - 4, FLOOR - 28 + p["y"] + p["sy"]


def swoosh(p, start, end, thick=6):
    """The bright crescent a fast blade leaves: thin where it began, wide at the blade."""
    cx, cy = hand_of(p)
    out = {}
    for x in range(SIZE[0]):
        for y in range(SIZE[1]):
            r, a = math.hypot(x - cx, y - cy), math.degrees(math.atan2(cy - y, x - cx))
            t = (a - start) / (end - start)
            if 0 <= t <= 1 and 20.5 - thick * t <= r <= 20.5:
                out[(x, y)] = "L" if r > 20.5 - thick * t * .55 else "M"
    return out


def sparks(x, y, size):
    out = {}
    for dx, dy in ((1, 0), (.75, -.75), (0, -1), (-.75, -.75), (.75, .75), (-1, 0), (0, 1)):
        for r in range(size, size + (4 if size < 5 else 2)):
            out[(round(x + dx * r), round(y + dy * r))] = "S" if r < size + 2 else "B"
    if size < 4:
        out.update({(round(x) + i, round(y) + j): "S" for i in (-1, 0, 1) for j in (-1, 0, 1)})
    return out


def clips():
    show = lambda poses: [draw(p) for p in poses]
    stand = pose()
    breath = pose(y=1, sy=-3.6, gy=8.4, blade=81)
    idle = tween((1, stand), (7, breath), (7, stand), (7, breath), (7, stand))
    for i in (10, 11):
        idle[i]["eyes"] = 1
    left, down = pose(lx=-1, hx=-1, blade=90), pose(ly=1, hy=1, blade=78, gy=7)
    idle += tween((1, stand), (3, left), (8, left), (3, stand), (3, down), (6, down), (4, stand))
    idle[-5]["eyes"] = idle[-6]["eyes"] = 1
    chatter = [pose(jaw=j, y=0) for j in (1, 0, 1, 0, 1, 0)]
    idle += chatter + [stand] * 4

    def stride(t):
        """One foot pushes back along the floor while the other swings over it."""
        t %= 1
        return (6 - 24 * t, 0) if t < .5 else (-6 + 24 * (t - .5), 4.5 * math.sin((t - .5) * 2 * math.pi))
    walk = []
    for i in range(8):
        t = i / 8
        (fx, fy), (bx, by) = stride(t), stride(t + .5)
        bob = abs(math.sin(t * 2 * math.pi)) * 1.5
        sway = math.cos(t * 2 * math.pi)
        walk.append(draw(pose(y=1 - bob, lean=1, hx=1, fx=fx + 1, fy=fy, bx=bx - 1, by=by, sx=-12 + sway * .6, sy=-3 - bob / 2, blade=82 + 6 * sway, gx=7 - sway * .7, gy=8 + bob / 2)))

    sit = pose(y=10, hx=1, hy=3, sx=-8, sy=13, blade=176, gx=5, gy=9, bx=-9, fx=9, eyes=1)
    nap = []
    for i in range(20):
        up = (1 - math.cos(i / 10 * math.pi)) / 2
        nap.append(draw({**sit, "hy": 3 - up * 1.4}))

    held = []
    for i in range(8):
        s = math.sin(i / 8 * 2 * math.pi)
        held.append(draw(pose(y=-5, lean=-s, hx=-s, sx=-9 - s, sy=9 + s, blade=-112 + 12 * s, gx=8 + s, gy=9 - s, bx=-4 + 3 * s, by=4 + s, fx=4 + 3 * s, fy=4 - s, jaw=1, ly=1 if i % 8 < 5 else 0)))

    salute = pose(sx=-1, sy=6, blade=90, gx=8, gy=9, front=1)
    nod = pose(sx=-1, sy=6, blade=90, gx=8, gy=9, hy=2, y=1, eyes=1, front=1)
    high = pose(sx=-11, sy=-7, blade=90, hy=-1, jaw=1, eyes=2)
    greet = show(tween((1, stand), (4, salute), (3, nod), (4, nod), (3, salute), (3, high), (6, high), (4, stand)))

    crouch = pose(y=4, sy=-1, gy=9)
    leap = pose(y=-6, by=8, fy=8, bx=-8, fx=8, sx=-12, sy=-5, blade=100, gx=11, gy=4, jaw=1, eyes=2)
    cheer = show(tween((1, stand), (2, crouch), (3, leap), (2, leap), (2, crouch), (3, leap), (2, leap), (2, crouch), (2, stand)))

    happy = [draw(pose(x=(-1, 1)[i % 2], hx=(1, -1)[i % 2], sy=-2, gy=9, jaw=i % 2, eyes=2)) for i in range(16)] + show([pose(eyes=2)] * 3)

    hide = pose(y=7, hy=3, gx=-3, gy=-3, sx=-10, sy=9, blade=200, bx=-8, fx=7)
    peek = {**hide, "hy": -3, "gy": 1, "y": 6}
    oops = show(tween((1, stand), (1, pose(jaw=1, hy=-1)), (3, pose(jaw=1, hy=-1)), (3, hide)))
    oops += [draw({**hide, "x": i % 2}) for i in range(8)]
    oops += show(tween((1, hide), (3, peek), (2, {**peek, "lx": -1}), (4, {**peek, "lx": -1}), (1, peek), (4, peek), (4, stand)))

    wind = pose(x=-3, y=2, lean=-2, sx=-8, sy=-3, blade=150, gx=8, gy=7, bx=-9, fx=6)
    cut = pose(x=3, y=4, lean=3, sx=10, sy=9, blade=-25, gx=8, gy=7, bx=-10, fx=10, jaw=1, front=1)
    low = pose(x=2, y=4, lean=2, sx=8, sy=11, blade=-60, gx=8, gy=6, bx=-10, fx=9, front=1)
    rise = pose(x=0, y=1, sx=5, sy=-1, blade=100, gx=8, gy=6, bx=-9, fx=8, jaw=1, front=1)
    back = pose(x=-4, y=4, lean=-2, sx=-7, sy=7, blade=5, gx=10, gy=5, bx=-10, fx=6, front=1)
    stab = pose(x=3, y=5, lean=3, sx=13, sy=7, blade=0, gx=8, gy=10, bx=-11, fx=11, jaw=1, front=1)
    fight = show(tween((1, stand), (4, wind), (3, wind)))
    fight += [draw(cut, over=swoosh(cut, 120, -18)), draw(cut, over=swoosh(cut, 60, -18, 4)), draw(cut)] + show(tween((1, cut), (2, low)))
    fight += [draw(rise, over=swoosh(rise, -35, 92)), draw(rise, over=swoosh(rise, 30, 92, 4)), draw(rise)] + show(tween((1, rise), (3, back), (3, back)))
    tip = hand_of(stab)[0] + 20, hand_of(stab)[1]
    fight += [draw(stab, over=sparks(*tip, 1)), draw(stab, over=sparks(*tip, 3)), draw(stab, over=sparks(*tip, 5)), draw(stab)]
    twirl = pose(sx=-7, sy=8, blade=90, gx=9, gy=9, front=1)
    fight += show(tween((1, stab), (4, twirl))) + [draw({**twirl, "blade": 90 - a, "lx": -1}) for a in range(36, 721, 36)]
    fight += show(tween((1, twirl), (4, pose(eyes=2, jaw=1)), (6, pose(eyes=2, jaw=1)), (1, stand)))

    ready = pose(x=-1, sx=-6, sy=0, blade=80, gx=7, gy=6, ly=1, front=1)
    hit = pose(x=1, y=1, sx=3, sy=3, blade=8, gx=7, gy=8, jaw=1, front=1)
    at = MIDDLE + 15, FLOOR - 26
    bang = show(tween((1, stand), (3, ready), (2, ready)))
    for _ in range(4):
        bang += [draw(hit, over=sparks(*at, 1)), draw({**hit, "gx": 8, "gy": 9}, over=sparks(*at, 4)), draw(hit, over=sparks(*at, 6)), draw(hit)] + show(tween((1, hit), (3, ready), (1, ready)))
    bang += show(tween((1, ready), (3, high), (7, high), (4, stand)))

    return {"idle": (show(idle), 95), "walk-right": (walk, 90), "walk-left": (walk, 90), "sleep": (nap, 140), "held": (held, 90), "greet": (greet, 80),
            "hop": (cheer, 65), "happy": (happy, 70), "oops": (oops, 85), "fight": (fight, 65), "bang": (bang, 65)}
