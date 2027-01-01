"""Turns a readable pose (how far an arm is raised, where he looks) into joint transforms. Angles are in degrees."""
import numpy as np
from robot import JOINTS, KEY_OUT

REST = {name: np.array(at, float) for name, (_, at) in JOINTS.items()}
PARENT = {name: parent for name, (parent, _) in JOINTS.items()}
ORDER = list(JOINTS)
SIDES = (("L", 1), ("R", -1))
# How far the live code moves a lid joint for fully shut, a full smile and a full tilt.
LID_TRAVEL = .1

STAND = dict(
    root=(0, 0, 0, 0, 0, 0), lift=(0,), body=(0, 0, 0), neck=(0,), head=(0, 0, 0), antenna=(0, 0),
    armL=(0, 0), armR=(0, 0), elbL=(0, 0), elbR=(0, 0), hndL=(0,), hndR=(0,),
    legL=(0, 0), legR=(0, 0), footL=(0,), footR=(0,),
    lids=(.13, 0, 0), wink=(0, 0), look=(0, 0), key=(0,), voice=(0,), ball=(0, .068, .40, 0, 0),
)


def rx(a):
    c, s = np.cos(np.radians(a)), np.sin(np.radians(a))
    return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])


def ry(a):
    c, s = np.cos(np.radians(a)), np.sin(np.radians(a))
    return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])


def rz(a):
    c, s = np.cos(np.radians(a)), np.sin(np.radians(a))
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])


def around(axis, a):
    x, y, z = axis
    k = np.array([[0, -z, y], [z, 0, -x], [-y, x, 0]])
    return np.eye(3) + np.sin(np.radians(a)) * k + (1 - np.cos(np.radians(a))) * k @ k


# What may touch the ground: boots, both boxes, the ears, the claws and the key's two rings.
SOLID = [(f"foot{s}", (m * (.113 + x), y, z)) for s, m in SIDES for x in (-.085, .085) for y, z in ((0, -.088), (0, .160), (.07, -.080), (.06, .165))]
SOLID += [("body", (x, y, z)) for x in (-.172, .172) for y in (.302, .618) for z in (-.136, .136)]
SOLID += [("head", (x, y, z)) for x in (-.232, .232) for y in (.660, .980) for z in (-.136, .136)]
SOLID += [("head", (x, .825, 0)) for x in (-.28, .28)] + [(f"hand{s}", (m * .32, .225, .02)) for s, m in SIDES]
SOLID += [("key", tuple(REST["key"] + np.array(KEY_OUT) * out + (0, high, 0))) for out, tall in ((.258, .19), (.300, .12)) for high in (-tall, tall)]


def solve(pose, on_floor=True):
    """Local rotation and position of every joint. He stands on whatever part reaches lowest, plus `lift`."""
    p = pose
    turn = {"root": ry(p["root"][3]) @ rx(-p["root"][4]) @ rz(-p["root"][5])}
    move = {"root": np.array(p["root"][:3], float)}
    bow, twist, lean = p["body"]
    turn["body"] = ry(twist) @ rx(bow) @ rz(-lean)
    up, left, tilt = p["head"]
    turn["head"] = ry(left) @ rx(-up) @ rz(-tilt)
    move["head"] = np.array([0, p["neck"][0], 0])
    turn["antenna"] = rx(p["antenna"][0]) @ rz(-p["antenna"][1])
    turn["key"] = around(np.array(KEY_OUT), p["key"][0])
    move["voice"] = np.zeros(3)
    for i, (s, m) in enumerate(SIDES):
        raised, out = p[f"arm{s}"]
        turn[f"arm{s}"] = rx(-raised) @ rz(m * out)
        bend, inward = p[f"elb{s}"]
        turn[f"fore{s}"] = rx(-bend) @ rz(-m * inward)
        turn[f"hand{s}"] = ry(m * p[f"hnd{s}"][0])
        raised, out = p[f"leg{s}"]
        turn[f"leg{s}"] = rx(-raised) @ rz(m * out)
        turn[f"foot{s}"] = rx(-p[f"foot{s}"][0])
        move[f"eye{s}"] = np.array([p["look"][0] * .019, p["look"][1] * .017, 0])
        shut = np.clip(p["lids"][0] + p["wink"][i], 0, 1)
        move[f"lid{s}"] = np.array([m * p["lids"][2], -shut, p["lids"][1]]) * LID_TRAVEL
    place, face = {}, {}
    for name in ORDER:
        parent = PARENT[name]
        r, d = turn.get(name, np.eye(3)), move.get(name, np.zeros(3))
        if parent is None:
            face[name], place[name] = r, d
        else:
            face[name], place[name] = face[parent] @ r, place[parent] + face[parent] @ (REST[name] - REST[parent] + d)
    if on_floor:
        lowest = min((place[b] + face[b] @ (np.array(q) - REST[b]))[1] for b, q in SOLID)
        move["root"] = move["root"] - (0, lowest - p["lift"][0], 0)
        for name in ORDER:
            place[name] = place[name] - (0, lowest - p["lift"][0], 0)
    x, y, z, held, spin = p["ball"]
    down = REST["handR"] - REST["foreR"]
    grip = place["handR"] + face["handR"] @ (down / np.linalg.norm(down) * .135 + np.array([0, 0, .012]))
    place["ball"] = np.array([x, y, z]) * (1 - held) + grip * held
    face["ball"] = rx(spin) * (1 - held) + face["handR"] @ rx(spin) * held
    u, _, vt = np.linalg.svd(face["ball"])
    face["ball"] = u @ vt
    local = {}
    for name in ORDER:
        parent = PARENT[name]
        if parent is None:
            local[name] = (face[name], place[name])
        else:
            local[name] = (face[parent].T @ face[name], face[parent].T @ (place[name] - place[parent]))
    return local, place, {"voice": np.array([.55 + .45 * p["voice"][0], max(.01, p["voice"][0]), max(.01, min(1, p["voice"][0] * 4))])}


def quaternion(m):
    t = np.trace(m)
    if t > 0:
        s = np.sqrt(t + 1) * 2
        q = [(m[2, 1] - m[1, 2]) / s, (m[0, 2] - m[2, 0]) / s, (m[1, 0] - m[0, 1]) / s, s / 4]
    else:
        i = int(np.argmax(np.diag(m)))
        j, k = (i + 1) % 3, (i + 2) % 3
        s = np.sqrt(max(m[i, i] - m[j, j] - m[k, k] + 1, 1e-12)) * 2
        q = [0, 0, 0, (m[k, j] - m[j, k]) / s]
        q[i], q[j], q[k] = s / 4, (m[j, i] + m[i, j]) / s, (m[k, i] + m[i, k]) / s
    q = np.array(q)
    return q / np.sqrt(q @ q)
