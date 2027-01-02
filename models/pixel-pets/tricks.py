"""What each tiny character does that nobody else does.

A trick is a function that gets a Body and returns its pictures. A picture is a
dictionary of pixels; a value is a letter of the character's own palette or a
color such as "#ffd23f" for anything he holds.
"""
import math
import random

INK, WHITE, GOLD, AMBER, ORANGE, RED = "#2b2136", "#fdfaf3", "#ffd23f", "#e59a2b", "#ff8b3d", "#ff4d5a"
WOOD, BARK, STEEL, IRON, SKY, GREEN = "#b9743f", "#7a4630", "#dfe6f2", "#98a4c2", "#7fe0ff", "#58b947"
FLOOR, LEFT = 20, 6


def sprite(art, x, y, **colors):
    return {(x + i, y + j): colors[c] for j, row in enumerate(art.split("/")) for i, c in enumerate(row) if c != "."}


def shift(pixels, dx=0, dy=0):
    return {(x + dx, y + dy): c for (x, y), c in pixels.items()}


def flip(pixels, middle=LEFT + 6):
    return {(2 * middle - x, y): c for (x, y), c in pixels.items()}


def turn(pixels, times, cx=LEFT + 6, cy=FLOOR - 6):
    for _ in range(times % 4):
        pixels = {(cx - (y - cy), cy + (x - cx)): c for (x, y), c in pixels.items()}
    return pixels


def rest_on_floor(pixels):
    return shift(pixels, dy=FLOOR - max(y for _, y in pixels))


def puff(x, y, size, color=WHITE):
    """A ring of smoke or dust that opens up."""
    return {(round(x + math.cos(a) * size), round(y + math.sin(a) * size * .8)): color for a in [i * math.pi / 5 + size for i in range(10)]}


def star(x, y, size, color=GOLD):
    return {(x + dx * r, y + dy * r): color for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)) for r in range(size + 1)}


def butterfly(b):
    path = [(22, 4), (21, 5), (20, 4), (18, 5), (17, 4), (16, 3), (15, 4), (14, 3), (13, 4), (12, 4)]
    wings = lambda x, y, i: sprite("a.a/aka/a.a" if i % 2 else ".a./.k./.a.", x - 1, y - 1, a="#ff9ad5", k=INK)
    out = [{**b.still, **wings(*p, i)} for i, p in enumerate(path[:4])]
    for i in range(4):   # two leaps at it, both too late
        high = (2, 4, 4, 2)[i]
        out.append({**b.up(high), **wings(18 - i, 1 + i % 2, i)})
    out += [{**b.low, **wings(13, 3, 0)}, {**b.still, **wings(12, 4, 1)}]
    top = b.top_at(LEFT + 6)
    landed = [{**(b.shut if i in (3, 4, 9) else b.still), **wings(LEFT + 6, top - 2, i // 3)} for i in range(13)]   # and then it sits on his head
    return out + landed + [{**b.still, **wings(12 + i * 2, top - 2 - i, i)} for i in range(1, 5)] + [b.still]


def belly_slide(b):
    flat = rest_on_floor(turn(b.still, 1))
    out = [b.low, b.up(2), shift(b.up(4), 1)]
    for i, dx in enumerate((-5, -3, -1, 1, 3, 4, 5, 5, 4, 2, 0, -2, -4, -5)):
        body = flat if i < 7 else flip(flat)
        trail = {(LEFT + 6 + dx + (-7 - j * 2 if i < 7 else 7 + j * 2), FLOOR - j % 2): WHITE for j in range(3)}
        out.append({**trail, **shift(body, dx)})
    return out + [shift(b.up(3), -3), shift(b.up(4), -1), b.up(2), b.low, b.still, b.still]


def chase_tail(b):
    out = [b.still, flip(b.still), flip(b.still), b.still]
    for i in range(14):
        out.append(shift(b.still if i % 2 else flip(b.still), (1, -1)[i // 2 % 2], -(i % 4 == 1)))
    for i in range(10):   # dizzy
        a = i * .9
        out.append({**b.tilt((-1, 0, 1, 0)[i // 2 % 4]), **star(round(LEFT + 6 + math.cos(a) * 6), round(5 + math.sin(a) * 1.5), 0), **star(round(LEFT + 6 - math.cos(a) * 6), round(5 - math.sin(a) * 1.5), 0)})
    return out + [b.shut, b.still]


def catch_fly(b):
    fly = lambda x, y, i: {(x, y): INK, (x + (-1 if i % 2 else 1), y - 1): "#cfd8ea"}
    out = [{**b.still, **fly(23 - i // 2, 6 + round(math.sin(i) * 1.6), i)} for i in range(10)]
    mouth = (LEFT + 9, b.body - 2)
    for n in (2, 4, 4):
        out.append({**b.still, **{(mouth[0] + i, mouth[1]): "#ff7d95" for i in range(n + 1)}, **(fly(19, 7, 0) if n == 2 else {(mouth[0] + n, mouth[1]): INK})})
    return out + [{**b.still, **{mouth: "#ff7d95"}}, b.low, b.still, b.low, b.still, b.shut, b.shut, b.up(2), b.up(3), b.up(1), b.still]


def float_away(b):
    out = [b.low, b.low]
    jets = lambda i: {(LEFT + 1 + i % 2, FLOOR - 1 + j): (WHITE, SKY)[(i + j) % 2] for j in range(2)}
    heights = [1, 2, 3, 4, 5, 5, 5, 5, 5, 5, 5, 5, 4, 3, 2, 1]
    for i, h in enumerate(heights):
        body = turn(b.still, max(0, min(4, (i - 4) // 2)))
        out.append({**(shift(jets(i), 0, -h) if i < 5 else {}), **shift(body, 0, -h if i < 5 or i > 11 else -3 - i % 2)})
    return out + [{**b.low, **puff(LEFT + 6, FLOOR, 7, "#e7ebf5")}, b.low, b.still, b.still]


def cast_spell(b):
    wand = lambda up, glow: {**{(LEFT + 12 + i, FLOOR - 3 - i - up): WOOD for i in range(3)}, **star(LEFT + 15, FLOOR - 6 - up, glow)}
    out = [{**b.still, **wand(0, 0)}, {**b.still, **wand(1, 0)}, {**b.still, **wand(2, 1)}, {**b.still, **wand(3, 1)}, {**b.still, **wand(3, 0)}, {**b.still, **wand(1, 2)}]
    smoke = lambda size: {**puff(LEFT + 6, FLOOR - 5, size), **puff(LEFT + 6, FLOOR - 5, size * .6, "#d9c9ff")}
    frog = sprite("..gg..GG./..wk.Gwk./..ggGGGGG/..ggmmmmm/.gggGGGGG/.gggGGGGG/..gg..GG.", LEFT + 2, FLOOR - 6, g="#41a854", G="#7ed957", w=WHITE, k=INK, m="#2c7a4b")
    out += [{**b.still, **smoke(3)}, {**b.still, **smoke(5)}, smoke(6), {**frog, **smoke(7)}]
    out += [frog, frog, frog, shift(frog, dy=-2), shift(frog, dy=-4), shift(frog, dy=-2), frog, frog, frog, {**frog, **smoke(3)}, {**frog, **smoke(5)}, {**b.still, **smoke(6)}, {**b.still, **smoke(8)}]
    return out + [b.still, b.shut, b.still, b.still]


def dig_treasure(b):
    out = []
    heap = lambda n: {(LEFT + 12 + i, FLOOR - j): BARK for i in range(5) for j in range(n) if abs(i - 2) <= 2 - j}
    for i in range(12):
        down = i % 4 in (1, 2)
        spade = {**{(LEFT + 13, FLOOR - 7 + j + 2 * down): WOOD for j in range(5)}, **sprite("sss/sss/.s.", LEFT + 12, FLOOR - 2 + 2 * down - 1, s=STEEL)}
        dirt = {(LEFT + 15 + i % 3, FLOOR - 4 - i % 2): BARK, (LEFT + 16, FLOOR - 6): BARK} if i % 4 == 3 else {}
        out.append({**(b.low if down else b.still), **{q: c for q, c in spade.items() if q[1] <= FLOOR}, **dirt, **heap(1 + i // 6)})
    chest = sprite("bbbbbb/wwggww/wwwwww", LEFT + 12, FLOOR - 2, b=BARK, w=WOOD, g=GOLD)
    opened = sprite("bbbbbb/bbbbbb/gGgGgg/wwggww/wwwwww", LEFT + 12, FLOOR - 4, b=BARK, w=WOOD, g=GOLD, G=AMBER)
    out += [{**b.still, **{q: c for q, c in shift(chest, dy=3 - i).items() if q[1] <= FLOOR}} for i in range(4)] + [{**b.still, **chest}] * 2
    for i in range(14):
        shine = star(LEFT + 13 + i * 2 % 5, FLOOR - 7 - i % 3, i % 2, "#fff3b8")
        out.append({**(b.up((0, 2, 3, 2)[i % 4]) if 3 < i < 12 else b.still), **opened, **shine})
    return out + [b.still, b.still]


def swing_sword(b):
    x, y = LEFT + 12, FLOOR - 4
    blades = {0: [(i, 0) for i in range(6)], 45: [(i, -i) for i in range(5)], 90: [(0, -i) for i in range(6)], 135: [(-i, -i) for i in range(5)], -45: [(i, i) for i in range(4)]}
    def held(angle, trail=()):
        blade = {(x + dx, y + dy): (GOLD if i == 0 else STEEL) for i, (dx, dy) in enumerate(blades[angle])}
        streak = {(round(x + math.cos(math.radians(a)) * r), round(y - math.sin(math.radians(a)) * r)): WHITE for a in range(*trail, 9) for r in (5, 5.6)} if trail else {}
        return {**{q: c for q, c in streak.items()}, **blade}
    out = [{**b.still, **held(90)}] * 3 + [{**b.tilt(-1), **held(135)}] * 3
    for _ in range(2):
        out += [{**shift(b.still, 1), **held(0, (0, 110))}, {**shift(b.low, 1), **held(-45, (-40, 40))}, {**shift(b.low, 1), **held(-45)}, {**b.still, **held(45)}, {**b.tilt(-1), **held(135)}]
    out += [{**b.still, **held(90)}] * 2 + [{**b.still, **held(90), **star(x, y - 6, n)} for n in (0, 1, 2, 1, 0)] + [{**b.still, **held(90)}] * 3
    return out


def toast(b):
    mug = lambda dx, dy, full=True: sprite("fff./wwwh/wwwh/www.", LEFT + 12 + dx, FLOOR - 6 + dy, f=WHITE if full else BARK, w=WOOD, h=BARK)
    out = [{**b.still, **mug(0, 0)}] * 3 + [{**b.up(1), **mug(0, -4)}, {**b.up(2), **mug(0, -6)}, {**b.up(2), **mug(0, -6), **star(LEFT + 13, FLOOR - 15, 1)}, {**b.up(1), **mug(0, -5)}]
    out += [{**(b.shut if i < 10 else b.still), **mug(-2, -5 + i % 2, False)} for i in range(10)]
    foam = {(LEFT + 6 + i, b.body - 1): WHITE for i in range(5)}
    return out + [{**b.still, **mug(0, 0, False), **foam}] * 6 + [{**b.tilt((-1, 1)[i // 2 % 2]), **mug(0, 0, False)} for i in range(8)] + [b.still]


def hide_under_cap(b):
    cap = {q: c for q, c in b.still.items() if q[1] < b.top + 5}
    out = [b.still, b.low]
    drop = FLOOR - (b.top + 4)
    face = {q: c for q, c in b.still.items() if b.top + 5 <= q[1] < b.top + 9}
    out += [{**{q: c for q, c in shift(face, dy=d).items() if q[1] <= FLOOR}, **shift(cap, dy=d)} for d in (2, 4, 6, drop)]
    out += [shift(cap, dy=drop)] * 5 + [shift(cap, (1, -1)[i % 2], drop) for i in range(4)] + [shift(cap, dy=drop)] * 2
    out += [{**{q: c for q, c in shift(face, dy=drop - 3).items() if q[1] <= FLOOR}, **shift(cap, dy=drop - 3)}] * 6
    spores = lambda i: {(LEFT + 6 + round(math.cos(a) * (5 + i)), 9 - round(math.sin(a) * (2 + i))): "#ffe9a8" for a in (.4, 1.1, 1.9, 2.7)}
    return out + [shift(cap, dy=drop), b.up(3)] + [{**b.up(h), **spores(i)} for i, h in enumerate((5, 4, 2))] + [b.low, b.still, b.still]


def vanish(b):
    order = [(x * 7 + y * 13 + x * y * 3) % 16 for x in range(30) for y in range(24)]
    fade = lambda pixels, t: {(x, y): c for (x, y), c in pixels.items() if order[(x % 30) * 24 + y % 24] < t}
    out = [b.still, b.up(1)] + [fade(b.up(1 + i // 3), 16 - i * 2) for i in range(1, 9)] + [{}] * 4
    eyes = {q: c for q, c in b.still.items() if c == "K"}
    out += [eyes] * 3 + [{}] + [shift(flip(eyes), 2)] * 3 + [{}] * 2
    boo = flip(b.still)
    out += [fade(boo, t) for t in (4, 8, 12)] + [shift(boo, (1, -1)[i % 2], -2) for i in range(6)]
    return out + [flip(b.up(1)), b.still, b.still]


def hammer_nail(b):
    out, x = [], LEFT + 14
    for hit in range(4):
        depth = hit
        plank = {**sprite("wwwwww/bbbbbb", x - 2, FLOOR - 1, w=WOOD, b=BARK), **{(x + 1, FLOOR - 5 + j): IRON for j in range(depth, 4)}}
        raised = {**{(LEFT + 12, FLOOR - 4 - j): WOOD for j in range(4)}, **sprite("sssi/sssi", LEFT + 11, FLOOR - 9, s=STEEL, i=IRON)}
        landed = {**{(LEFT + 11 + j, FLOOR - 6 + depth): WOOD for j in range(3)}, **sprite("ss/ss/ii", x, FLOOR - 7 + depth, s=STEEL, i=IRON)}
        sparks = {(x - 1, FLOOR - 8 + depth): GOLD, (x + 3, FLOOR - 8 + depth): GOLD, (x + 4, FLOOR - 6 + depth): AMBER}
        out += [{**b.still, **plank, **raised}] * 3 + [{**b.low, **plank, **landed, **sparks}, {**b.low, **plank, **landed}]
    plank = sprite("wwwwww/bbbbbb", x - 2, FLOOR - 1, w=WOOD, b=BARK)
    return out + [{**b.up(h), **plank} for h in (0, 0, 2, 3, 2, 0)] + [{**b.shut, **plank}] * 2 + [{**b.still, **plank}] * 2


def swoop(b):
    cape = lambda i: {(LEFT + 6 + s * k, FLOOR - 8 + k // 3 + (i % 2 if k > 7 else 0) + j): "C" if j else "p" for s in (-1, 1) for k in range(4, 11) for j in range(3 - k // 5)}
    out = [b.low, b.low, b.up(2)]
    for i, (dx, up) in enumerate(((0, 4), (2, 5), (3, 5), (4, 4), (4, 3), (3, 3), (1, 4), (-1, 5), (-3, 5), (-4, 4), (-4, 3), (-2, 4), (0, 5), (0, 3))):
        body = b.still if i < 5 or i > 10 else flip(b.still)
        out.append({**shift(cape(i), dx, -up), **shift(body, dx, -up)})
    return out + [b.up(1), {**b.low, **puff(LEFT + 6, FLOOR, 7, "#dcd3f2")}, b.low, b.low, b.still, b.shut, b.still]


def take_off(b):
    out = [b.low, b.low, {**b.up(1), **puff(LEFT + 6, FLOOR, 5)}]
    flame = lambda i: {(LEFT + 5 + j, FLOOR + 1 + k): (GOLD, ORANGE, RED)[k] for j in range(3) for k in range(3 - (j != 1) - (i + j) % 2)}
    for i in range(16):
        dx, up = round(math.sin(i * .6) * 4), 4 + round(math.cos(i * .6))
        fist = {(LEFT + 12, FLOOR - 5): "T", (LEFT + 13, FLOOR - 6): "F", (LEFT + 13, FLOOR - 7): "F"}
        out.append({**shift(flame(i), dx, -up), **shift({**b.still, **fist}, dx, -up)})
    return out + [b.up(3), b.up(1), {**b.low, **puff(LEFT + 6, FLOOR, 7)}, b.low, b.still, b.still]


def guitar_solo(b):
    y = FLOOR - 4
    def guitar(i):
        neck = {(LEFT + 11 + j, y - 1 - j // 2): BARK for j in range(6)}
        return {**neck, **{(LEFT + 17, y - 4): WOOD, (LEFT + 17, y - 5): WOOD}, **sprite(".rrr./rrwrr/rrwrr/.rrr.", LEFT + 6, y - 1, r="#ffb02e", w=INK), (LEFT + 8, y + i % 2): "F"}
    def note(i, k):
        x, up = LEFT + 15 + k * 3 + i // 3 % 2, 8 - (i + k * 4) % 9
        return {} if up < 0 else sprite(".bb/.b./bb.", x, up, b=(SKY, "#f0458a", GOLD)[k])
    out = [{**b.still, **guitar(0)}] * 2
    for i in range(24):
        body = (b.low, b.still, b.tilt(1), b.still)[i % 4] if i < 16 else b.up((0, 2, 3, 2)[i % 4])
        held = shift(guitar(i), dy=-(0, 2, 3, 2)[i % 4]) if i >= 16 else guitar(i)
        out.append({**note(i, 0), **note(i + 2, 1), **body, **held})
    return out + [{**b.still, **guitar(0)}] * 3 + [b.still]


def chop_wood(b):
    x = LEFT + 14
    log, stump = sprite("www/wWw/www", x - 1, FLOOR - 4, w=WOOD, W="#e0a468"), sprite("bbbbb/bbbbb", x - 2, FLOOR - 1, b=BARK)
    raised = {**{(LEFT + 11, FLOOR - 5 - j): BARK for j in range(6)}, **sprite("ss/ss/ii", LEFT + 12, FLOOR - 11, s=STEEL, i=IRON)}
    landed = {**{(LEFT + 10 + j, FLOOR - 6): BARK for j in range(4)}, **sprite("ii/ss/ss", x - 1, FLOOR - 6, s=STEEL, i=IRON)}
    out = [{**b.still, **stump, **log}] * 3 + [{**b.still, **stump, **log, **raised}] * 3 + [{**b.low, **stump, **log, **landed}] * 2
    out += [{**b.still, **stump, **log, **raised}] * 3 + [{**b.up(1), **stump, **log, **raised}] * 2
    half = lambda side, i: shift(sprite("w/W/w", x, FLOOR - 4, w=WOOD, W="#e0a468"), side * (1 + i), min(3, round(-1.5 * i + .55 * i * i)))
    for i in range(6):
        out.append({**b.low, **stump, **half(-1, 0 if i < 1 else 0), **half(1, i), **landed} if i < 3 else {**b.low, **stump, **half(1, min(i, 4)), **landed})
    return out + [{**b.still, **stump}] * 2 + [{**b.up(h), **stump} for h in (2, 3, 2, 0)] + [{**b.shut, **stump}] * 2 + [b.still]


def munch_carrot(b):
    def carrot(bites):
        y = b.body - 2
        whole = [(LEFT + 10 + i, y) for i in range(6)] + [(LEFT + 12 + i, y + 1) for i in range(4)] + [(LEFT + 13 + i, y - 1) for i in range(3)]
        out = {q: ORANGE if q[1] <= y else "#dd6f1e" for q in whole if q[0] >= LEFT + 10 + bites}
        return {**out, (LEFT + 16, y): GREEN, (LEFT + 17, y - 1): GREEN, (LEFT + 17, y + 1): GREEN, (LEFT + 18, y): "#2f7a46"}
    out = [{**b.still, **carrot(0)}] * 4
    for bites in (1, 3, 5, 6):
        for i in range(5):
            crumbs = {(LEFT + 10 + i, b.body + i): ORANGE, (LEFT + 12, b.body + 1 + i): "#dd6f1e"} if i < 3 else {}
            out.append({**(b.low if i % 2 else b.still), **shift(carrot(bites), -bites // 2 - 1 if bites > 2 else 0), **crumbs})
    return out + [b.shut, b.shut] + [b.up(h) for h in (2, 4, 4, 2, 0, 2, 4, 4, 2, 0)] + [b.still]


def read_map(b):
    def sheet(width):
        rows = ["p" * width, "p" + "q" * (width - 2) + "p", "p" * width, "p" * width, "q" * width]
        out = sprite("/".join(rows), LEFT + 13 - width // 2, FLOOR - 7, p="#ffe9bd", q="#d9b67a")
        if width > 6:
            out.update({(LEFT + 11, FLOOR - 4): BARK, (LEFT + 12, FLOOR - 5): BARK, (LEFT + 13, FLOOR - 4): BARK, (LEFT + 15, FLOOR - 5): RED})
        return out
    out = [{**b.still, **sheet(w)} for w in (3, 5, 9, 9, 9)]
    out += [{**b.low, **sheet(9)} for _ in range(4)] + [{**flip(b.still), **sheet(9)} for _ in range(5)] + [{**b.low, **sheet(9)} for _ in range(5)]
    upside = {(x, 2 * FLOOR - 10 - y): c for (x, y), c in sheet(9).items()}
    out += [{**b.low, **upside} for _ in range(6)]   # it was upside down
    return out + [b.up(h) for h in (2, 4, 4, 2, 0)] + [shift(b.step(i % 2 == 0), (0, 1, 2, 3, 3, 2, 1, 0)[i]) if i < 4 else shift(flip(b.step(i % 2 == 0)), (0, 1, 2, 3, 3, 2, 1, 0)[i]) for i in range(8)] + [b.still, b.still]


def reboot(b):
    face = [q for q, c in b.still.items() if c == "C" and q[1] < b.body]
    off = {**b.still, **{q: "k" for q in face}}
    slump = b.nod(off)
    y, x = min(q[1] for q in face), LEFT + 5
    bar = lambda n: {(x + i, y + 1): (GREEN if i < n else "#3a3048") for i in range(6)}
    out = [b.still, off, b.still, off, off, slump, slump, slump, slump]
    for n in range(7):
        out += [{**slump, **shift(bar(n), dy=1)}] * 2
    return out + [off, b.still, off, b.still, b.still] + [b.tilt(d) for d in (-1, 0, 1, 0)] + [b.up(h) for h in (2, 3, 2, 0)] + [b.still]


def flip_pancake(b):
    x, y = LEFT + 13, FLOOR - 4
    pan = lambda dy=0: {**{(x - 1 + i, y + dy): INK for i in range(2)}, **{(x + 1 + i, y + dy): "#4b5068" for i in range(5)}}
    cake = lambda dx, dy, thin=False: sprite("g/g/b" if thin else "gggg/bbbb", x + (3 if thin else 2) + dx, y - 2 + dy, g=GOLD, b="#c9822f")
    out = [{**b.still, **pan(), **cake(0, 0)}] * 4
    for top in (6, 9):
        out += [{**b.low, **pan(1), **cake(0, 1)}] * 2
        for i in range(9):
            up = round(top * math.sin((i + 1) / 10 * math.pi))
            out.append({**(b.up(1) if i < 2 else b.still), **pan(-1 if i < 2 else 0), **cake(0, -up, i % 4 in (1, 2))})
    out += [{**b.low, **pan(1), **cake(0, 1)}] * 2
    for i in range(8):   # the last one flies too far back
        t = (i + 1) / 8
        out.append({**b.still, **pan(), **shift(cake(0, 0, i % 4 in (1, 2)), round(-9 * t), round(-11 * math.sin(t * 2.2)) + 0)})
    hat = b.top_at(LEFT + 7)
    worn = {(LEFT + 3 + i, hat - 1): GOLD for i in range(8)} | {(LEFT + 2, hat): "#c9822f", (LEFT + 11, hat): "#c9822f"}
    return out + [{**b.nod(b.still), **shift(worn, dy=1), **pan()}] * 2 + [{**(b.shut if i in (3, 4) else b.still), **worn, **pan()} for i in range(10)] + [b.still]


def skateboard(b):
    def board(dx, dy, tail=0):
        deck = {(LEFT + 2 + i + dx, FLOOR - 1 + dy - (1 if i in (0, 9) else 0)): "#f0458a" for i in range(10)}
        return {**deck, (LEFT + 4 + dx, FLOOR + dy): INK, (LEFT + 9 + dx, FLOOR + dy): INK}
    ride = lambda dx, dy=0, body=None: {**shift(body or b.still, dx, -2 + dy), **board(dx, dy)}
    out = [b.still, {**b.up(2), **board(0, 0)}, ride(0)] + [ride(dx, 0, b.tilt(1)) for dx in (-1, -3, -4, -4)]
    out += [ride(dx) for dx in (-3, -1, 1)]
    turned = {0: board(0, 0), 1: {(LEFT + 6 + j, FLOOR - 4 + i): "#f0458a" if j == 0 else INK for i in range(5) for j in (0, 1) if j == 0 or i in (1, 3)}}
    for i, up in enumerate((2, 4, 5, 5, 4, 2)):   # the board flips under him
        out.append({**shift(turned[i % 2], 2, -max(0, up - 2)), **shift(b.up(2), 2, -min(3, up))})
    out += [ride(3, 0, b.low), ride(4, 0, b.low), ride(4)] + [ride(dx, 0, flip(b.still)) for dx in (4, 3, 1, 0, 0)]
    return out + [flip(b.up(2)), b.still, b.still]


TRICKS = {
    "cat": ("butterfly", "Chase a butterfly", butterfly), "penguin": ("slide", "Slide on his belly", belly_slide),
    "fox": ("tail", "Chase her tail", chase_tail), "frog": ("fly", "Catch a fly", catch_fly),
    "astronaut": ("float", "Float away", float_away), "wizard": ("spell", "Cast a spell", cast_spell),
    "pirate": ("dig", "Dig up treasure", dig_treasure), "knight": ("sword", "Swing his sword", swing_sword),
    "viking": ("toast", "Raise a toast", toast), "mushroom": ("hide", "Hide under the cap", hide_under_cap),
    "ghost": ("vanish", "Disappear", vanish), "builder": ("hammer", "Hammer a nail", hammer_nail),
    "owl": ("swoop", "Swoop", swoop), "captain": ("take-off", "Take off", take_off),
    "rocker": ("solo", "Play a solo", guitar_solo), "lumberjack": ("chop", "Chop wood", chop_wood),
    "bunny": ("carrot", "Munch a carrot", munch_carrot), "explorer": ("map", "Read the map", read_map),
    "robot": ("reboot", "Reboot", reboot), "chef": ("pancake", "Flip a pancake", flip_pancake),
    "skater": ("skate", "Skateboard", skateboard),
}


def eat_cookie(b):
    """Everybody likes a cookie."""
    y, out = b.body - 3, []
    bites = (".ccd./cckcd/ccccd/ckccd/.ccd.", "..cd./..kcd/.cccd/..ccd/..cd.", "...../...cd/...cd/...cd/.....", None)
    for n, art in enumerate(bites):
        cookie = {} if art is None else sprite(art, LEFT + 11 - n, y - 1, c="#d99a55", d="#b06f35", k=BARK)
        for i in range(4):
            crumbs = {(LEFT + 11 + i, y + 3 + i): "#d99a55"} if n and i < 3 else {}
            out.append({**(b.low if i % 2 and n else b.still), **shift(cookie, dy=1 if i % 2 and n else 0), **crumbs})
    return out + [b.shut, b.shut, b.still]


def read_book(b):
    """Something to do while the user concentrates."""
    out = []
    for i in range(28):
        leaf = {20: (1, -1), 21: (0, -2), 22: (-1, -1)}.get(i)
        book = sprite("rrr.sss/rrrrsss/rrrrsss/rrrrsss", LEFT + 7, FLOOR - 6, r="#c9405a", s="#e8606f")
        book.update({(LEFT + 8 + k, FLOOR - 7): WHITE for k in range(5) if k != 2})
        if leaf:
            book[(LEFT + 10 + leaf[0], FLOOR - 7 + leaf[1])] = WHITE
            book[(LEFT + 10, FLOOR - 7)] = WHITE
        body = b.shut if i in (9, 10) else b.low
        out.append({**body, **(shift(book, dy=1) if i % 14 >= 7 else book)})
    return out
