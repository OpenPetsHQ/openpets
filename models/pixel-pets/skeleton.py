"""Rattle the skeleton. He is built from loose bones, so he can lose some."""
COLOURS = {"W": "#fffdf5", "w": "#b9c0dc", "K": "#2b2136", "S": "#ff6a3d", "s": "#b8324a"}
X, Y, FLOOR = 6, 7, 20   # where his first column and row are on the canvas
SKULL = [".wwWWWWW.", "wwwWWWWWW", "wwwWWWWWW", "wwwKKWKKW", "wwwKKWKKW", "wwwWWWWWW", "wwwWWKWWW", ".wwWWWWWW", ".wwKWKWKW"]
RIBS = ["wWWWWW", "wKKWKK", "wWWWWW"]
ARM = {
    "down": [(0, 0), (0, 1), (0, 2)], "in": [(0, 0), (0, 1), (-1, 2)], "swing": [(0, 0), (0, 1), (1, 2)],
    "out": [(0, 0), (1, 0), (2, 0)], "up": [(0, 0), (1, -1), (1, -2), (1, -3)], "wave": [(0, 0), (1, -1), (2, -2), (2, -3)],
    "low": [(0, 0), (1, 1), (2, 1)],
}


def skull(at, eyes="ahead", look=(1, 0), turn=0, jaw=0):
    rows = [list(row) for row in SKULL]
    down = eyes == "ahead" and look[1]   # he looks down by lowering both eyes
    for left in (3, 6):
        if eyes == "shut":
            rows[3][left] = rows[3][left + 1] = "W"
        elif eyes == "happy":
            rows[4][left] = rows[4][left + 1] = "W"
        elif down:
            rows[3][left] = rows[3][left + 1] = "W"
            rows[5][left] = rows[5][left + 1] = "K"
    if turn:
        for _ in range(turn % 4):
            rows = [list(row) for row in zip(*rows[::-1])]
    rise = lambda y: jaw if not turn and y < 8 else 0
    out = {(at[0] + x, at[1] + y - rise(y)): c for y, row in enumerate(rows) for x, c in enumerate(row) if c != "."}
    if jaw and not turn:   # the skull opens upwards, over a dark mouth
        out.update({(at[0] + x, at[1] + 7): "K" if x > 2 else "w" for x in range(1, 9)})
    return out


def bones(dx=0, dy=0, arms=("down", "down"), legs=(0, 0), scarf=0, trail=0):
    out = {}
    left, top = X + dx, Y + dy
    for side, x in ((0, 5), (1, 8)):
        out[(left + x, FLOOR if legs[side] == 0 and dy <= 0 and dy > -2 else top + 13 - legs[side])] = "wW"[side]
        if dy == -1 and legs[side] == 0:
            out[(left + x, FLOOR - 1)] = "wW"[side]
    for y, row in enumerate(RIBS):
        for x, c in enumerate(row):
            out[(left + 4 + x + (trail if y == 2 else 0), top + 10 + y)] = c
    for side, (x, way) in enumerate(((2, -1), (11, 1))):
        for ax, ay in ARM[arms[side]]:
            out[(left + x + ax * way, top + 10 + ay)] = "wW"[side]
    for x in range(3, 10):
        out[(left + x, top + 9)] = "s" if x < 5 else "S"
    for x, y in (((2, 10), (2, 11)), ((2, 9), (1, 10)), ((2, 9), (1, 9)))[scarf]:
        out[(left + x, top + y)] = "s"
    return out


def whole(dx=0, dy=0, head=(0, 0), eyes="ahead", look=(1, 0), jaw=0, turn=0, **body):
    under = bones(dx, dy, **body)
    scarf = {p: c for p, c in under.items() if c in "Ss"}   # stays in front of a sinking chin
    return {**under, **skull((X + 2 + dx + head[0], Y + dy + head[1]), eyes, look, turn, jaw), **scarf}


HEAP = ["..wWW..WWw..", ".wWsSSSSWWWw", "wWWwWKWWwWWW"]


def heap(eyes="shut", look=(1, 0), lift=0, jaw=0, spread=0):
    out = {(X + x + 1, FLOOR - 2 + y): c for y, row in enumerate(HEAP) for x, c in enumerate(row) if c != "."}
    return {**out, **skull((X + 2, FLOOR - 10 - lift), eyes, look, 0, jaw)}


def fall_and_rebuild():
    """Bones drop from the feet up, wait in a heap, then pop back into place."""
    out = [whole(), whole(look=(1, 1)), whole(dx=1, look=(1, 1)), whole(dx=-1, look=(1, 1)), whole(dx=1, look=(1, 1)), whole(dx=-1, jaw=1)]
    standing = bones()
    lying = {(X + x + 1, FLOOR - 2 + y): c for y, row in enumerate(HEAP) for x, c in enumerate(row) if c != "."}
    for i, (drop, top) in enumerate(((1, 8), (3, 9), (4, 9), (2, 10), (3, 10))):
        falling = {(x + (x - X - 6) * i // 6, min(FLOOR, y + drop)): c for (x, y), c in standing.items()} if i < 2 else lying
        out.append({**falling, **skull((X + 2, top), look=(1, 0), jaw=i == 1)})
    out += [heap("ahead", (1, 1))] * 4 + [heap("ahead", (0, 0))] * 5 + [heap("ahead", (1, 0))] * 5 + [heap("shut")] * 2 + [heap("ahead", (1, 0), jaw=1), heap("ahead", (1, 0))] * 3
    out += [heap("ahead", (1, 1)), heap("ahead", (1, 1), lift=-1), heap("ahead", lift=3), heap("ahead", lift=6)]
    for rows in (13, 11, 10, 9):   # feet, ribs, arms, scarf
        part = {p: c for p, c in standing.items() if p[1] >= Y + rows}
        out.append({**part, **skull((X + 2, 2), look=(1, 1))})
    return out + [whole(head=(0, -3), look=(1, 1)), whole(head=(0, 1), eyes="shut"), whole(), whole(eyes="happy"), whole(eyes="happy"), whole(eyes="happy", arms=("up", "up")), whole(eyes="happy", arms=("up", "up")), whole()]


def lose_head():
    out = [whole(), whole(head=(1, 0)), whole(head=(-1, 0)), whole(head=(1, 0), look=(1, 1)), whole(head=(2, 0), look=(1, 1), arms=("up", "up"))]
    at = lambda x, y, turn, **face: skull((X + 2 + x, Y + y), turn=turn, **face)
    for i, (x, y, turn) in enumerate(((4, -1, 1), (6, 1, 1), (7, 4, 2), (8, 5, 2), (8, 3, 3), (8, 2, 3), (8, 4, 0), (8, 5, 0))):
        out.append({**bones(-min(4, i), arms=("up", "up") if i < 4 else ("down", "down")), **at(x, y, turn)})
    for i in range(14):       # the body feels around on the wrong side while the skull looks on
        arms = (("out", "down"), ("low", "down"))[i // 2 % 2]
        shout = {"jaw": 0, "look": (0, 0)} if i % 4 < 2 or i < 5 else {"look": (0, 1)}
        out.append({**bones(-4 - (i // 2 % 2), arms=arms, legs=((0, 1), (1, 0))[i // 2 % 2], scarf=i // 2 % 2), **at(8, 5 - (i >= 5 and i % 4 < 2), 0, **shout)})
    for i in range(6):
        out.append({**bones(-4 + i // 2, arms=("down", ("out", "low")[i // 2 % 2])), **at(8, 5, 0, look=(0, 0))})
    for x, y, turn in ((8, 2, 0), (6, -2, 3), (4, -5, 2), (1, -5, 1), (-1, -3, 0), (-1, 1, 0)):
        out.append({**bones(-1, arms=("up", "up")), **at(x, y, turn)})
    return out + [whole(-1, head=(0, 0), eyes="shut"), whole(look=(0, 0)), whole(look=(1, 1)), whole(look=(0, 1)), whole(look=(1, 0)), whole(eyes="happy"), whole(eyes="happy"), whole(eyes="happy"), whole()]


def toss_head():
    out = [whole(), whole(head=(0, 1), arms=("in", "in"), look=(1, 1))]
    for spin in (1, -1):
        for i, y in enumerate((-2, -4, -6, -7, -7, -6, -4, -2)):
            out.append({**bones(arms=("up", "up") if i in (0, 1, 6, 7) else ("out", "out"), scarf=1 if i < 4 else 0), **skull((X + 2, Y + y), turn=(spin * ((i + 1) // 2)) % 4)})
        out += [whole(head=(0, 1), arms=("in", "in"), eyes="happy")] * 2
    return out + [whole(arms=("out", "out"), eyes="happy")] * 5 + [whole()]


def clips():
    idle = []
    for i in range(40):
        low = {"head": (0, 1)} if i % 10 >= 5 else {}
        look = (0, 0) if 12 <= i < 19 else (1, 1) if 30 <= i < 34 else (1, 0)
        idle.append(whole(eyes="shut" if i in (8, 20, 35) else "ahead", look=look, jaw=1 if i in (24, 26) else 0, scarf=1 if i % 20 in (6, 7, 8) else 0, **({} if i in (24, 26) else low)))
    walk = [whole(arms=("swing", "in"), scarf=1), whole(dy=-1, legs=(1, 0), arms=("down", "down"), scarf=2), whole(arms=("in", "swing"), scarf=1), whole(dy=-1, legs=(0, 1), arms=("down", "down"), scarf=2)]
    asleep = [heap(lift=1 if i < 6 else 0) for i in range(12)]
    hang = lambda trail, legs: {(x, y - 1): c for (x, y), c in whole(look=(1, 1), arms=("out", "out") if trail else ("low", "low"), legs=legs, trail=trail, jaw=abs(trail)).items()}
    tip = [whole(eyes="happy"), whole(arms=("down", "up"), eyes="happy")] + [whole(head=(0, y), arms=("down", "up"), eyes="happy") for y in (-1, -3, -4, -4, -4, -3, -1)] + [whole(head=(0, 1), eyes="shut"), whole(eyes="happy")]
    jump = [whole(head=(0, 1)), whole(dy=-2, arms=("out", "out")), whole(dy=-4, head=(0, -1), arms=("up", "up"), eyes="happy"), whole(dy=-4, head=(0, -2), arms=("up", "up"), eyes="happy"), whole(dy=-2, head=(0, -3), arms=("up", "up"), eyes="happy"), whole(head=(0, -3), arms=("out", "out"), eyes="happy"), whole(head=(0, 1), eyes="shut"), whole(eyes="happy")]
    shiver = [whole(dx=(-1, 1)[i % 2], jaw=i % 2, eyes="happy", head=((1, -1)[i % 2], 0)) for i in range(14)] + [whole(eyes="happy")] * 3
    oops = [whole(look=(1, 1)), whole(jaw=1, look=(1, 1))] + [whole(jaw=1, arms=("out", "out"), look=look) for look in ((0, 0), (0, 0), (1, 0), (1, 0), (0, 0), (0, 0))] + [whole(head=(0, 1), eyes="shut")] * 5 + [whole()]
    return {
        "idle": (idle, 130), "walk-right": (walk, 125), "walk-left": (walk, 125), "sleep": (asleep, 160),
        "held": ([hang(1, (0, 1)), hang(0, (0, 0)), hang(-1, (1, 0)), hang(0, (0, 0))], 120),
        "greet": (tip, 110), "hop": (jump * 2, 75), "happy": (shiver, 70), "oops": (oops, 120),
        "burst": (fall_and_rebuild(), 90), "lose-head": (lose_head(), 90), "toss-head": (toss_head(), 70),
    }
