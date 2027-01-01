"""The wind-up robot's parts, in his own axes: +X his left, +Y up, +Z forward. One unit is about 1000 px of the drawing."""
import math

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

TO_BLENDER = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
# Every joint rests unrotated. The lids and the voice have no shape of their own: the live code reads how far they moved.
JOINTS = {
    "root": (None, (0, 0, 0)), "body": ("root", (0, .30, 0)), "head": ("body", (0, .655, 0)),
    "antenna": ("head", (0, .985, 0)), "needle": ("body", (0, .452, .158)), "key": ("body", (.050, .505, -.136)),
    "eyeL": ("head", (.126, .845, .147)), "eyeR": ("head", (-.126, .845, .147)),
    "lidL": ("head", (.126, .845, .150)), "lidR": ("head", (-.126, .845, .150)), "voice": ("head", (0, .757, .118)),
    "armL": ("body", (.196, .565, 0)), "armR": ("body", (-.196, .565, 0)),
    "foreL": ("armL", (.250, .462, .006)), "foreR": ("armR", (-.250, .462, .006)),
    "handL": ("foreL", (.285, .350, .012)), "handR": ("foreR", (-.285, .350, .012)),
    "legL": ("root", (.113, .30, 0)), "legR": ("root", (-.113, .30, 0)),
    "footL": ("legL", (.113, .165, 0)), "footR": ("legR", (-.113, .165, 0)),
    "ball": ("root", (0, .068, .40)), "lamp": ("head", (0, .952, .140)), "cap": ("head", (0, .985, 0)), "bow": ("body", (0, .598, .140)),
}
PARTS = []
# The key leaves his back a little to the left, so it shows beside him when he faces us.
KEY_AT, KEY_OUT = Vector((.050, .505, -.136)), Vector((math.sin(.50), 0, -math.cos(.50)))


def part(name, joint, material, verts, faces, along=None):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(v) for v in verts], [], [tuple(f) for f in faces])
    if along is not None:
        mesh.attributes.new("along", "FLOAT", "POINT").data.foreach_set("value", np.asarray(along, np.float32))
    return register(bpy.data.objects.new(name, mesh), joint, material)


def register(obj, joint, material):
    """Gives a finished mesh clean outward normals and weighted shading, so flat tin stays flat beside its rounded edges."""
    if obj.name not in bpy.context.scene.collection.objects:
        bpy.context.scene.collection.objects.link(obj)
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for face in bm.faces:
        face.smooth = True
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.transform(TO_BLENDER)
    modifier = obj.modifiers.new("shade", "WEIGHTED_NORMAL")
    modifier.keep_sharp = True
    modifier.weight = 80
    obj["joint"], obj["surface"] = joint, material
    PARTS.append(obj)
    return obj


def sweep(rings, close=False):
    rings = [np.asarray(r, float) for r in rings]
    n = len(rings[0])
    verts = np.concatenate(rings)
    faces = []
    for i in range(len(rings) - (0 if close else 1)):
        a, b = i * n, ((i + 1) % len(rings)) * n
        faces += [(a + j, a + (j + 1) % n, b + (j + 1) % n, b + j) for j in range(n)]
    if not close:
        faces += [tuple(range(n)), tuple(range((len(rings) - 1) * n, len(rings) * n))]
    return verts, faces


def rounded(hw, hh, r, corner=12, side=6):
    """A rounded rectangle, anticlockwise, with the same points every time so sections can be joined."""
    r = min(r, hw, hh)
    points = []
    for k, (sx, sy) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
        arc = [(sx * (hw - r) + r * math.cos(a), sy * (hh - r) + r * math.sin(a)) for a in np.linspace(k * math.pi / 2, (k + 1) * math.pi / 2, corner + 1)]
        points += arc
        nx, ny = ((-1, 1), (-1, -1), (1, -1), (1, 1))[k]
        after = (nx * hw, ny * (hh - r)) if k % 2 else (nx * (hw - r), ny * hh)
        points += [tuple(np.array(arc[-1]) * (1 - t) + np.array(after) * t) for t in np.linspace(0, 1, side + 2)[1:-1]]
    return np.array(points)


def fillet(at, inset, r, steps=7, into=1):
    """A quarter round from the flat end to the side wall: (position, inset) pairs."""
    return [(at + into * r * (1 - math.cos(a)), inset + r * (1 - math.sin(a))) for a in np.linspace(0, math.pi / 2, steps)]


def lathe(name, joint, material, profile, centre, axis, segments=72):
    """Turns (distance along axis, radius) pairs around an axis."""
    axis = Vector(axis).normalized()
    side = axis.orthogonal().normalized()
    other = axis.cross(side)
    rings = []
    for along, radius in profile:
        rings.append([Vector(centre) + axis * along + (side * math.cos(t) + other * math.sin(t)) * max(radius, 1e-4) for t in np.linspace(0, 2 * math.pi, segments, endpoint=False)])
    return part(name, joint, material, *sweep(rings))


def smooth(points, steps=6):
    """A soft line through a few hand-placed profile points."""
    p = np.array(points, float)
    p = np.vstack([p[:1], p, p[-1:]])
    out = []
    for i in range(1, len(p) - 2):
        for t in np.linspace(0, 1, steps, endpoint=False):
            out.append(.5 * (2 * p[i] + (p[i + 1] - p[i - 1]) * t + (2 * p[i - 1] - 5 * p[i] + 4 * p[i + 1] - p[i + 2]) * t ** 2 + (3 * p[i] - p[i - 1] - 3 * p[i + 1] + p[i + 2]) * t ** 3))
    return [tuple(q) for q in out] + [tuple(p[-1])]


def plate(name, joint, material, outlines, depth, bevel, place, resolution=5):
    """Cuts a flat shape with holes from thick metal and rounds every edge. `place` maps (x, y, z) of the cut to his axes."""
    curve = bpy.data.curves.new(name, "CURVE")
    curve.dimensions, curve.fill_mode = "2D", "BOTH"
    curve.extrude, curve.bevel_depth, curve.bevel_resolution, curve.offset = depth / 2 - bevel, bevel, resolution, -bevel
    for outline in outlines:
        spline = curve.splines.new("POLY")
        spline.points.add(len(outline) - 1)
        for point, (x, y) in zip(spline.points, outline):
            point.co = (x, y, 0, 1)
        spline.use_cyclic_u = True
    shape = bpy.data.objects.new(name + "-cut", curve)
    bpy.context.scene.collection.objects.link(shape)
    mesh = bpy.data.meshes.new_from_object(shape.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(shape)
    mesh.transform(place)
    mesh.materials.clear()
    return register(bpy.data.objects.new(name, mesh), joint, material)


def frame(x_axis, y_axis, z_axis, origin):
    m = Matrix.Identity(4)
    for i, v in enumerate((x_axis, y_axis, z_axis, origin)):
        for j in range(3):
            m[j][i] = v[j]
    return m


def tube(name, joint, material, path, radius, squash=1.0, segments=14):
    """A bead of metal along a closed line in the XY plane."""
    path = np.asarray(path, float)
    ahead, behind = np.roll(path, -1, 0), np.roll(path, 1, 0)
    along = ahead - behind
    along /= np.linalg.norm(along, axis=1)[:, None]
    out = np.column_stack([along[:, 1], -along[:, 0], np.zeros(len(path))])
    rings = [p + radius * (math.cos(a) * o + squash * math.sin(a) * np.array([0, 0, 1])) for p, o in zip(path, out) for a in [0]]
    rings = [[p + radius * (math.cos(a) * o + squash * math.sin(a) * np.array([0, 0, 1.])) for a in np.linspace(0, 2 * math.pi, segments, endpoint=False)] for p, o in zip(path, out)]
    return part(name, joint, material, *sweep(rings, close=True))


def tin_box(name, joint, centre, half, r):
    """A pressed tin box: a shell with a rolled lip at the front and a separate face plate set into it."""
    hw, hh, hd = half
    cx, cy, cz = centre
    profile = fillet(-hd, 0, .026)
    profile += [(-hd + .05, 0), (hd - .060, 0), (hd - .052, 0), (hd - .047, .0045), (hd - .042, .0045), (hd - .037, 0)]
    profile += [(hd - .022, -.001), (hd - .010, .002), (hd - .002, .008), (hd, .014), (hd - .003, .019), (hd - .012, .021), (hd - .040, .021)]
    rings = []
    for z, inset in profile:
        ring = rounded(hw - inset, hh - inset, max(r - inset, .006))
        rings.append(np.column_stack([ring[:, 0] + cx, ring[:, 1] + cy, np.full(len(ring), z + cz)]))
    return part(name, joint, "red", *sweep(rings))


def crescent(width, drop, thick, n=40):
    """A smile with soft round corners."""
    a = np.linspace(-math.pi / 2, math.pi / 2, n)
    low = np.column_stack([np.sin(a) * width, -drop * np.cos(a)])
    high = np.column_stack([np.sin(a[::-1]) * width * .97, -(drop - thick) * np.cos(a[::-1]) + .005])
    return np.vstack([low, high])


def half_disc(rx, ry, base=.0, corner=.016, n=48):
    arc = [(rx * math.cos(a), base + ry * math.sin(a)) for a in np.linspace(0, math.pi, n)]
    left = [(-rx + corner * (1 - math.cos(a)), base - .004 - corner * math.sin(a)) for a in np.linspace(0, math.pi / 2, 8)]
    right = [(-x, y) for x, y in reversed(left)]
    base_line = [(x, base - .004 - corner) for x in np.linspace(left[-1][0], right[0][0], 20)[1:-1]]
    return arc + left + base_line + right


def build_head():
    tin_box("head-shell", "head", (0, .82, 0), (.238, .165, .140), .034)
    face = [rounded(.219, .146, .020), crescent(.062, .044, .031) + np.array([0, -.064])]
    place = Matrix.Translation((0, .82, .128))
    plate("head-face", "head", "red", face, .020, .0035, place)
    plate("mouth", "head", "mouth", [rounded(.085, .045, .02)], .006, .001, Matrix.Translation((0, .738, .112)))
    plate("voice", "voice", "glow", [crescent(.060, .042, .029) + np.array([0, .757])], .003, .0004, Matrix.Translation((0, 0, .1175)))
    for side, s in (("L", 1), ("R", -1)):
        x, y = .126 * s, .845
        lathe(f"eye-ring{side}", "head", "brass", [(-.004, .056), (.004, .0575), (.012, .0600), (.0165, .0640), (.0165, .0680), (.012, .0720), (.004, .0735), (-.004, .0735)], (x, y, .138), (0, 0, 1), 96)
        lathe(f"eye-dish{side}", "head", "cream", [(.0, .0585), (.0055, .057), (.0055, .045), (.0055, .025), (.0055, 0)], (x, y, .138), (0, 0, 1), 96)
        lathe(f"pupil{side}", f"eye{side}", "black", [(.014 * math.sin(a), .0345 * math.cos(a)) for a in np.linspace(0, math.pi / 2, 14)], (x, y, .1435), (0, 0, 1), 64)
        lathe(f"lid{side}", "head", "lid", [(.0175 * math.sin(a), .0583 * math.cos(a)) for a in np.linspace(0, math.pi / 2, 20)], (x, y, .1452), (0, 0, 1), 72)
        lathe(f"glass{side}", "head", "glass", [(.0215 * math.sin(a), .0605 * math.cos(a)) for a in np.linspace(0, math.pi / 2, 20)], (x, y, .1465), (0, 0, 1), 64)
        lathe(f"ear-post{side}", "head", "brass", [(-.01, .040), (.012, .040)], (.238 * s, .825, 0), (s, 0, 0))
        lathe(f"ear{side}", "head", "brass", smooth([(.008, .030), (.0085, .050), (.013, .0575), (.024, .0585), (.034, .0565), (.0405, .049), (.0435, .034), (.0445, .016), (.0448, 0)]), (.238 * s, .825, 0), (s, 0, 0), 96)
    lathe("antenna-base", "head", "brass", [(-.01, .0555), (.006, .0555), (.0115, .054), (.0145, .050), (.0155, .045), (.0165, .0435), (.0235, .0425), (.0275, .039), (.0295, .030), (.030, .018), (.0305, 0)], (0, .985, 0), (0, 1, 0), 96)
    lathe("antenna-stem", "antenna", "brass", [(.02, .0175), (.030, .0165), (.034, .0135), (.060, .0118), (.085, .0118), (.0905, .0155), (.097, .0165), (.103, .0155), (.106, .012)], (0, .985, 0), (0, 1, 0), 48)
    lathe("antenna-ball", "antenna", "red", [(.0365 * math.sin(a) + .137, .0365 * math.cos(a)) for a in np.linspace(-math.pi / 2, math.pi / 2, 40)], (0, .985, 0), (0, 1, 0), 72)


def build_body():
    tin_box("body-shell", "body", (0, .46, 0), (.178, .162, .140), .030)
    plate("body-face", "body", "red", [rounded(.159, .143, .016)], .020, .0035, Matrix.Translation((0, .46, .128)))
    lathe("neck", "body", "brass", [(-.01, .100), (.004, .100), (.009, .0985), (.011, .0955), (.012, .0925), (.022, .0925), (.030, .0925), (.033, .090), (.034, .080)], (0, .622, 0), (0, 1, 0), 96)
    lathe("neck-joint", "head", "dark", [(0, .066), (.085, .066)], (0, .590, 0), (0, 1, 0))
    gauge = half_disc(.108, .112)
    tube("gauge-rim", "body", "brass", [(x, y + .452, .1395) for x, y in gauge], .0085, 1.15)
    plate("gauge-dial", "body", "cream", [half_disc(.106, .110)], .006, .0005, Matrix.Translation((0, .452, .1375)))
    for i, a in enumerate(np.linspace(math.radians(28), math.radians(152), 7)):
        direction = Vector((math.cos(a), math.sin(a), 0))
        across = Vector((-direction.y, direction.x, 0))
        length = .0105 if i % 3 else .014
        place = frame(direction, across, (0, 0, 1), Vector((0, .452, .1408)) + direction * .081)
        plate(f"tick{i}", "body", "ink", [[(-length, -.0022), (length, -.0022), (length, .0022), (-length, .0022)]], .0012, .0002, place, 1)
    needle = [(-.012, -.006), (.030, -.0085), (.084, -.0012), (.088, 0), (.084, .0012), (.030, .0085), (-.012, .006)]
    a = math.radians(56)
    plate("needle", "needle", "needle", [needle], .0045, .0012, frame((math.cos(a), math.sin(a), 0), (-math.sin(a), math.cos(a), 0), (0, 0, 1), (0, .452, .1475)), 3)
    lathe("needle-cap", "body", "brass", smooth([(0, .0145), (.006, .0145), (.011, .0125), (.0145, .0075), (.0155, 0)]), (0, .452, .1455), (0, 0, 1), 48)
    for sx in (-1, 1):
        for y in (.46 - .128, .46 + .128):
            lathe(f"rivet{sx}{y:.2f}", "body", "brass", [(.0042 * math.sin(a), .0066 * math.cos(a)) for a in np.linspace(0, math.pi / 2, 7)], (.144 * sx, y, .1378), (0, 0, 1), 24)
        for y in (.82 - .131, .82 + .131):
            lathe(f"rivet-h{sx}{y:.2f}", "head", "brass", [(.0042 * math.sin(a), .0066 * math.cos(a)) for a in np.linspace(0, math.pi / 2, 7)], (.204 * sx, y, .1378), (0, 0, 1), 24)


def build_key():
    lathe("key-plate", "body", "brass", smooth([(-.004, .060), (.004, .060), (.008, .057), (.010, .052)], 4), KEY_AT, (0, 0, -1), 72)
    lathe("key-socket", "body", "brass", [(.046 * math.sin(a), .047 * math.cos(a)) for a in np.linspace(0, math.pi / 2, 20)], KEY_AT, (0, 0, -1), 72)
    lathe("key-post", "key", "brass", [(.02, .0245), (.056, .0245), (.0565, .0245), (.0535, .031), (.058, .0335), (.066, .0335), (.0705, .031), (.072, .0275), (.080, .0265), (.158, .0265), (.168, .024), (.174, .018)], KEY_AT, KEY_OUT, 64)
    lobe, spread, hole = .092, .097, .043
    outline = []
    reach = math.acos(.30)
    for s in (1, -1):
        arc = np.linspace(-math.pi / 2 + .62, 1.5 * math.pi - .62, 64) if s == 1 else np.linspace(math.pi / 2 + .62, 2.5 * math.pi - .62, 64)
        outline += [(lobe * math.cos(a), s * spread + lobe * math.sin(a)) for a in arc]
    points = np.array(outline)
    waist = lambda a, b, depth: [tuple((1 - t) ** 2 * np.array(a) + 2 * t * (1 - t) * np.array(depth) + t ** 2 * np.array(b)) for t in np.linspace(0, 1, 14)[1:-1]]
    first, second = points[:64], points[64:]
    shape = list(map(tuple, first)) + waist(first[-1], second[0], (-.030, 0)) + list(map(tuple, second)) + waist(second[-1], first[0], (.030, 0))
    ring = lambda s: [(hole * math.cos(a), s * spread + hole * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 56, endpoint=False)]
    place = frame(KEY_OUT, (0, 1, 0), KEY_OUT.cross(Vector((0, 1, 0))), KEY_AT + KEY_OUT * .212)
    plate("key-bow", "key", "brass", [shape, ring(1), ring(-1)], .030, .0055, place, 6)


def build_arm(side, s):
    shoulder, hand = Vector(JOINTS[f"arm{side}"][1]), Vector(JOINTS[f"hand{side}"][1])
    shoulder.x = .176 * s
    # The dome stays on his body and the sleeve turns inside it, so no pose can open it.
    lathe(f"shoulder{side}", "body", "brass", smooth([(-.004, .050), (.006, .051), (.018, .049), (.034, .042), (.046, .030), (.052, .014), (.053, 0)]), shoulder, (s, .18, 0), 72)
    start, bend = shoulder + Vector((.030 * s, -.004, .0)), shoulder + Vector((.085 * s, -.055, .004))
    line = [(1 - t) ** 2 * start + 2 * t * (1 - t) * bend + t ** 2 * hand for t in (i / 144 for i in range(145))]
    rings, folds = [], 9
    for i, p in enumerate(line):
        t = i / 144
        along = (line[min(i + 1, 144)] - line[max(i - 1, 0)]).normalized()
        across = along.cross(Vector((0, 0, 1))).normalized()
        up = across.cross(along)
        wave = abs(math.sin(t * folds * math.pi)) ** .62
        radius = (.0335 - .002 * t) + .0098 * wave
        rings.append([p + radius * (across * math.cos(a) + up * math.sin(a)) for a in (k * math.pi / 28 for k in range(56))])
    along = np.repeat(np.linspace(0, 1, 145), 56)
    part(f"sleeve{side}", f"arm{side}", "navy", *sweep(rings), along=along)
    down = (line[-1] - line[-6]).normalized()
    lathe(f"cuff{side}", f"hand{side}", "brass", smooth([(-.006, .033), (-.004, .0385), (.003, .0405), (.010, .0395), (.014, .036), (.022, .034), (.030, .027)], 5), hand, down, 64)
    outer, inner, gap = .057, .0255, math.radians(38)
    ends = np.linspace(-math.pi / 2 + gap, 1.5 * math.pi - gap, 60)
    claw = [(outer * math.cos(a), outer * math.sin(a) * .98) for a in ends]
    inner_ends = np.linspace(1.5 * math.pi - gap * 1.25, -math.pi / 2 + gap * 1.25, 44)
    def tip(a, b, away):
        """A round finger end between two points."""
        a, b = np.array(a), np.array(b)
        middle, half = (a + b) / 2, (b - a) / 2
        normal = np.array([-half[1], half[0]])
        normal *= np.sign(normal @ np.array(away)) * .8
        return [tuple(middle - half * math.cos(t) + normal * math.sin(t)) for t in np.linspace(0, math.pi, 12)[1:-1]]
    inside = [(inner * math.cos(a), inner * math.sin(a)) for a in inner_ends]
    claw = claw + tip(claw[-1], inside[0], (1, -1)) + inside + tip(inside[-1], claw[0], (-1, -1))
    facing = Vector((.30 * s, 0, 1)).normalized()
    across = (-down).cross(facing).normalized()
    facing = across.cross(-down).normalized()
    plate(f"claw{side}", f"hand{side}", "brass", [claw], .046, .0085, frame(across, -down, facing, hand + down * .068), 6)


def build_leg(side, s):
    x = .113 * s
    sections = [(.318, .056, .060, .020, 0), (.20, .060, .063, .020, 0), (.168, .061, .064, .020, 0)]
    rings = [np.column_stack([r[:, 0] + x, np.full(len(r), y), r[:, 1]]) for y, hw, hd, rad, _ in sections for r in [rounded(hw, hd, rad)]]
    part(f"leg{side}", f"leg{side}", "red", *sweep(rings))
    lathe(f"ankle{side}", f"leg{side}", "dark", [(0, .05), (.02, .05)], (x, .186, 0), (0, 1, 0))
    line = smooth([
        (.1860, .066, .0745, .024, 0), (.1905, .0675, .0760, .025, 0), (.1915, .0700, .0785, .026, 0), (.1895, .0730, .0810, .028, 0), (.183, .0745, .0825, .030, 0), (.165, .0745, .0825, .032, .001), (.140, .0750, .0840, .034, .003),
        (.122, .0765, .087, .040, .010), (.108, .085, .107, .052, .024), (.092, .096, .127, .064, .037), (.070, .1055, .141, .074, .044), (.045, .1105, .148, .080, .047), (.026, .111, .149, .081, .048), (.020, .1095, .1475, .080, .048)], 7)
    rings = [np.column_stack([r[:, 0] + x, np.full(len(r), y), r[:, 1] + z * .74]) for y, hw, hd, rad, z in line for r in [rounded(hw * .93, hd * .87, rad * .90, 16, 6)]]
    part(f"boot{side}", f"foot{side}", "navy", *sweep(rings))
    sole = [(.0225, .105, .143), (.0225, .113, .151), (.0205, .1160, .154), (.0165, .1175, .1555), (.0085, .1175, .1555), (.0035, .1160, .154), (.001, .112, .150), (.001, .09, .13)]
    rings = [np.column_stack([r[:, 0] + x, np.full(len(r), y), r[:, 1] + .0355]) for y, hw, hd in sole for r in [rounded(hw - .0085, hd - .0195, .0745 - (.1175 - hw), 16, 6)]]
    part(f"sole{side}", f"foot{side}", "brass", *sweep(rings))


def dome(radius, n=20):
    return [(radius * math.sin(a), radius * math.cos(a)) for a in np.linspace(-math.pi / 2, math.pi / 2, n)]


def build_extras():
    """What he can hold or wear. Each belongs to a named set the live code shows and hides."""
    wear = lambda name, *things: [t.__setitem__("set", name) for t in things]
    centre = JOINTS["ball"][1]
    ball = dome(.068, 56)
    wear("ball", lathe("ball", "ball", "ball", ball, centre, (0, 1, 0), 72))

    front = (0, .952, .1420)
    strap = [rounded(.2400 + o, .1420 + o, .036) for o in (-.006, .0042, .0042, -.006)]
    strap = [np.column_stack([p[:, 0], np.full(len(p), y), p[:, 1]]) for p, y in zip(strap, (.938, .9395, .9645, .966))]
    wear("lamp", part("lamp-strap", "lamp", "leather", *sweep(strap, close=True)),
         lathe("lamp-body", "lamp", "brass", smooth([(-.002, .030), (.004, .034), (.012, .0345), (.020, .0385), (.034, .0425), (.041, .0435), (.0435, .0420), (.0435, .0385), (.039, .0365)], 5), front, (0, -.10, 1), 72))
    wear("lamp-light", lathe("lamp-lens", "lamp", "glow", [(.0385 + .010 * math.sin(a), .0372 * math.cos(a)) for a in np.linspace(0, math.pi / 2, 12)], front, (0, -.10, 1), 56))

    # The nightcap ends just under the antenna's ball, which becomes its pom-pom and bends it over.
    top, rim = 1.094, .990
    cone = lambda t: .082 * (1 - t) ** .9 + .0175
    for i in range(5):
        ts = np.linspace(i / 5, (i + 1) / 5, 9)
        puff = lambda t: .0035 * math.sin((t * 5 - i) * math.pi)
        wear("cap", lathe(f"cap{i}", "cap", "wool-navy" if i % 2 == 0 else "wool-cream", [((top - rim) * t, cone(t) + puff(t)) for t in ts], (0, rim, 0), (0, 1, 0), 96))
    circle = [(.093 * math.cos(a), .093 * math.sin(a), 0) for a in np.linspace(0, 2 * math.pi, 96, endpoint=False)]
    roll = [[Vector((x + .0205 * math.cos(b) * x / .093, rim + .008 + .0205 * math.sin(b), y + .0205 * math.cos(b) * y / .093)) for b in np.linspace(0, 2 * math.pi, 18, endpoint=False)] for x, y, _ in circle]
    wear("cap", part("cap-rim", "cap", "wool-cream", *sweep(roll, close=True)))

    y, z = .598, .1580
    for side, s in (("L", 1), ("R", -1)):
        rings = []
        for t in np.linspace(0, 1, 26):
            end = math.sqrt(max(0, 1 - max(0, (t - .90) / .10) ** 2))
            high, deep = (.0125 + .0315 * t ** .8) * (.55 + .45 * end), (.0105 + .0060 * math.sin(t * math.pi * .8)) * (.25 + .75 * end)
            fold = lambda a: 1 + .10 * (1 - t) * math.cos(a * 5)
            rings.append([(s * (.006 + .088 * t), y + high * math.sin(a), z - .006 * t + deep * math.cos(a) * fold(a)) for a in np.linspace(0, 2 * math.pi, 40, endpoint=False)])
        wear("bow", part(f"bow{side}", "bow", "dotted", *sweep(rings)))
    knot = [np.column_stack([np.full(len(p), x), p[:, 0] + y, p[:, 1] + z + .002]) for x, k in ((-.0155, .55), (-.0140, .84), (-.0095, 1), (.0095, 1), (.0140, .84), (.0155, .55)) for p in [rounded(.0190 * k, .0155 * k, .010)]]
    wear("bow", part("bow-knot", "bow", "dotted", *sweep(knot)))


def build():
    build_head()
    build_body()
    build_key()
    for side, s in (("L", 1), ("R", -1)):
        build_arm(side, s)
        build_leg(side, s)
    build_extras()
    return PARTS
