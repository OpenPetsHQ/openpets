"""Everything he can do, as poses over time. He moves like clockwork: quick to start, and a small wobble when he stops."""
import numpy as np
from rig import ORDER, PARENT, REST, STAND, quaternion, solve

FPS = 30
sin, cos, pi = np.sin, np.cos, np.pi


def P(base=STAND, **changes):
    pose = dict(base)
    for key, value in changes.items():
        value = value if isinstance(value, tuple) else (value,)
        for name in {"arms": ("armL", "armR"), "elbows": ("elbL", "elbR"), "hands": ("hndL", "hndR"), "legs": ("legL", "legR"), "feet": ("footL", "footR")}.get(key, (key,)):
            pose[name] = value + (0,) * (len(STAND[name]) - len(value))
    return pose


def add(pose, **changes):
    out = dict(pose)
    for key, value in P({}, **changes).items():
        out[key] = tuple(a + b for a, b in zip(pose[key], value))
    return out


def blend(a, b, k):
    return {n: tuple(np.array(a[n]) * (1 - k) + np.array(b[n]) * k) for n in a}


def ease(u):
    u = np.clip(u, 0, 1)
    return u * u * (3 - 2 * u)


def click(u):
    """0 to 1 like a part driven by a spring: there early, slightly past it, then still."""
    u = np.clip(u, 0, 1)
    v = u * (.35 + .65 * u) if u < .5 else u - .1625 * (1 - u) * 2
    return 1 - (1 - v) ** 3 * cos(v * pi * 1.55)


def pulse(t, start, length):
    return sin(pi * np.clip((t - start) / length, 0, 1)) ** 2


def hold(t, a, b, ramp=.25):
    return float(ease((t - a) / ramp) * (1 - ease((t - b + ramp) / ramp)))


# The eyes go first and the head comes after them. Lids and light do not wobble.
LAG = {"head": .03, "elbL": .03, "elbR": .03, "look": -.05, "antenna": .05}
STEADY = {"lids", "wink", "voice", "ball", "key", "lift", "root"}

CLIPS = {}


def clip(name, keys=None, length=None, motion=None, soft=False):
    """`keys` give the poses; `motion(pose, t)` adds rhythm on top. `soft` leaves the clockwork out."""
    def at(t):
        out = {}
        for channel in STAND:
            when = np.clip(t - LAG.get(channel, 0), keys[0][0], keys[-1][0])
            i = next((i for i in range(len(keys) - 1) if when < keys[i + 1][0]), len(keys) - 2)
            (t0, a), (t1, b) = keys[i], keys[i + 1]
            u = (when - t0) / (t1 - t0)
            k = ease(u) if soft or channel in STEADY else .45 * ease(u) + .55 * click(u)
            out[channel] = tuple(np.array(a[channel], float) * (1 - k) + np.array(b[channel], float) * k)
        return out
    if keys is not None:
        length = length or keys[-1][0] + .1
    CLIPS[name] = (length, (lambda t: motion(at(t) if keys else None, t)) if motion else at)


# --- Hanging around -------------------------------------------------------
def hum(pose, t, depth=1.0):
    """The works inside him never stand quite still."""
    return add(pose, body=(.5 * depth * sin(2 * pi * t), 0, .5 * depth * sin(2 * pi * t / 2)), arms=(1.2 * depth * sin(2 * pi * t + .6), 0))


clip("idle", length=6.0, motion=lambda _, t: add(hum(STAND, t), head=(0, 2 * sin(2 * pi * t / 6), 1.5 * sin(2 * pi * t / 6))))
clip("idle-look", [(0, STAND), (.3, STAND), (.7, P(head=(3, 42, 3), look=(.7, .1), lids=.02)), (1.6, P(head=(3, 42, 3), look=(.7, .1), lids=.02)),
                   (2.1, P(head=(8, -34, -5), look=(-.8, .3), lids=.02, body=(0, -6, 0))), (3.1, P(head=(8, -34, -5), look=(-.8, .3), lids=.02, body=(0, -6, 0))), (3.6, STAND), (4.0, STAND)], 4.0, hum)
CHECK = P(body=(5, 0, 0), head=(-26, 0, 6), look=(0, -.9), lids=.2, armR=(44, -20), elbR=(44, 62))
clip("idle-dial", [(0, STAND), (.5, CHECK), (2.3, CHECK), (2.7, P(head=(6, 0, 4), lids=(.1, .5, 0))), (3.3, P(head=(4, 0, 4), lids=(.1, .5, 0))), (3.7, STAND)], 4.0,
     lambda p, t: add(hum(p, t), armR=(7 * (sin(2 * pi * t / .36) > .5) * hold(t, .7, 2.0, .1), 0)))
clip("idle-twitch", [(0, STAND), (2.0, STAND)], 2.0,
     lambda p, t: add(hum(p, t), antenna=(0, 24 * sin(2 * pi * t / .22) * hold(t, .4, 1.0, .1)), head=(0, 0, -7 * hold(t, .35, 1.6, .15)), look=(0, .9 * hold(t, .4, 1.4, .12))))

# --- Walking: stiff legs, rocking from one boot to the other --------------
WALK, SWING = .48, 19


def walk_pose(t, size=1.0):
    w = 2 * pi * t / WALK
    a = SWING * size
    rock = sin(w + pi / 2)
    return P(legL=(a * sin(w), 0), legR=(-a * sin(w), 0), footL=-.45 * a * sin(w), footR=.45 * a * sin(w),
             root=(0, 0, 0, 0, 0, -5.5 * size * rock), body=(3, -5 * size * sin(w), 2.5 * size * rock), head=(1, 4 * size * sin(w), 3 * size * rock),
             armL=(-24 * size * sin(w), 3), armR=(24 * size * sin(w), 3), elbows=(12, 0), antenna=(6 * sin(2 * w), 5 * size * rock), lids=.06)


clip("walk", length=WALK, motion=lambda _, t: walk_pose(t))
clip("walk-in", length=WALK, motion=lambda _, t: blend(STAND, walk_pose(t), ease(t / (WALK * .7))))
clip("walk-out", [(0, STAND), (WALK, STAND), (WALK + .35, STAND)], WALK + .4,
     lambda p, t: add(blend(walk_pose(t), p, ease(t / (WALK * .8))), root=(0, 0, 0, 0, 0, 3.5 * sin(2 * pi * t / .3) * hold(t, .3, .85, .15))))
CARRY = dict(armR=(62, -4), elbR=(38, 10))
for _name in ("walk-in", "walk", "walk-out"):
    _length, _at = CLIPS[_name]
    CLIPS[_name.replace("walk", "carry")] = (_length, lambda t, at=_at: P(at(t), ball=(0, 0, 0, 1, -100), lids=(.04, .35, 0), **CARRY))

# --- Keeping you company --------------------------------------------------
LISTEN = P(body=(7, 0, 0), head=(4, 8, 15), lids=(0, 0, 0), armR=(140, 48), elbR=(0, 46), antenna=(8, 0))
clip("listen", [(0, STAND), (.45, LISTEN), (2.1, LISTEN), (2.5, P(LISTEN, head=(4, 2, 8))), (3.5, P(LISTEN, head=(4, 2, 8))), (4.0, STAND)], 4.0, hum)
THINK = P(head=(12, 20, 10), look=(.6, .9), lids=(.26, 0, .25), armR=(84, 2), elbR=(66, 28), armL=(26, -14), elbL=(70, 40))
clip("think", [(0, STAND), (.5, THINK), (1.9, THINK), (2.3, P(THINK, head=(12, -18, -8), look=(-.6, .9))), (3.4, P(THINK, head=(12, -18, -8), look=(-.6, .9))), (4.0, STAND)], 4.0,
     lambda p, t: add(hum(p, t), antenna=(0, 20 * sin(2 * pi * t) * hold(t, .5, 3.6))))
WORK = P(body=(12, 0, 0), head=(-14, 0, 0), lids=(.30, 0, -.16), look=(0, -.5), arms=(44, -2), elbows=(48, 8))


def _focus(p, t):
    k = hold(t, .6, 4.5, .3)
    return add(hum(p, t), armL=(8 * max(0, sin(2 * pi * t / .5)) * k, 0), armR=(8 * max(0, -sin(2 * pi * t / .5)) * k, 0), head=(0, 8 * sin(2 * pi * t / 2.5) * k, 0), look=(.7 * sin(2 * pi * t / 2.5 + .5) * k, 0))


clip("focus", [(0, STAND), (.5, WORK), (4.5, WORK), (5.0, STAND)], 5.0, _focus)


def _speak(p, t):
    words = max(0, sin(2 * pi * t / .32)) * (.45 + .55 * abs(sin(2 * pi * t / 1.6 + .6)))
    return add(hum(p, t), voice=words, head=(3 * words, 7 * sin(2 * pi * t / 3.2), 4 * sin(2 * pi * t / 1.6)), armR=(10 * sin(2 * pi * t / .8), 0), armL=(-8 * sin(2 * pi * t / 1.6), 0))


TALK = P(head=(4, 0, 0), lids=(.05, .15, 0), arms=(34, 8), elbows=(46, 0))
clip("speak", [(0, TALK), (3.2, TALK)], 3.2, _speak)

SIT = P(legs=(97, 21), feet=-24, body=(0, 0, 0), arms=(20, 8), elbows=(8, 0), lids=(.3, 0, 0))
SLEEP = P(SIT, body=(5, 0, 4), head=(-5, 8, 19), lids=(1, 0, 0), antenna=(4, 50), arms=(24, 2), elbows=(4, 0))
clip("sleep", length=4.0, motion=lambda _, t: add(SLEEP, body=(-3.0 * (1 - cos(2 * pi * t / 4)) * .5, 0, 0), head=(2.5 * (1 - cos(2 * pi * t / 4 - .3)) * .5, 0, 0), antenna=(0, 4 * sin(2 * pi * t / 4))))
_HALF = P(legs=(54, 6), body=(18, 0, 0), arms=(30, 20), elbows=(20, 0), head=(-8, 0, 0), lids=.35)
clip("sleep-in", [(0, STAND), (.45, P(head=(4, 0, 4), lids=(.7, 0, 0))), (.8, P(head=(-6, 0, 2), lids=(.45, 0, 0), body=(5, 0, 0))), (1.15, _HALF), (1.45, SIT), (1.9, P(SIT, head=(-6, 4, 4), lids=(.6, 0, 0))), (2.8, SLEEP)], 2.9)
clip("sleep-out", [(0, SLEEP), (.4, P(SIT, head=(-8, 4, 4), lids=(.55, 0, 0))), (.8, P(SIT, head=(6, 0, 0), lids=(0, 0, 0), antenna=(0, 0))), (1.15, P(_HALF, lids=.05)), (1.5, STAND)], 1.8)

# --- His spring -----------------------------------------------------------
SLUMP = P(body=(17, 0, 2), head=(-19, 6, 11), lids=(.84, 0, 0), look=(0, -.8), arms=(25, 1), elbows=(4, 0), antenna=(20, 26))


def _slow(p, t):
    """Every tick moves him a little less."""
    beat = (t * 2.2) ** .72
    return add(p, root=(0, 0, 0, 0, 0, 2.2 * sin(beat * 2 * pi) * (1 - ease(t / 3.2))))


clip("wind-down", [(0, STAND), (.5, P(head=(3, 0, 3), lids=.35)), (1.0, P(head=(-4, 0, 3), body=(5, 0, 0), lids=.5)), (1.5, P(head=(-6, 3, 4), body=(8, 0, 1), lids=.45, arms=(8, 0))), (2.3, P(SLUMP, body=(13, 0, 1), head=(-12, 4, 6), lids=.70)),
                   (2.7, P(SLUMP, body=(13, 0, 1), head=(-10, 4, 6), lids=.60)), (3.4, SLUMP)], 3.6, _slow, soft=True)
clip("wound-down", length=4.0, motion=lambda _, t: add(SLUMP, arms=(1.2 * sin(2 * pi * t / 4), 0), antenna=(0, 2 * sin(2 * pi * t / 4))))


def _wind(p, t):
    """Five half turns of the key. Each one shakes him awake a little more."""
    turns, shake = 0, 0
    for i in range(5):
        u = (t - .15 - i * .30) / .30
        turns += 180 * ease(u / .75)
        shake += pulse(t, .15 + i * .30, .26) * (.5 + i * .12)
    thrill = sin(2 * pi * t / .09) * hold(t, 1.55, 2.15, .12)
    return add(p, key=turns, body=(-4 * shake, -4 * shake, 2.5 * shake), arms=(9 * shake, 7 * shake), head=(3 * shake, 0, -4 * shake + 1.6 * thrill), antenna=(0, 14 * thrill))


AWAKE = P(head=(9, 0, 0), lids=(0, 0, 0), arms=(18, 26), elbows=(30, 0), neck=.022)
GLAD = P(head=(6, 0, 6), lids=(.05, .75, 0), arms=(12, 16), elbows=(24, 0))
clip("wind-up", [(0, SLUMP), (.15, SLUMP), (.9, P(body=(13, 0, 0), head=(-15, 0, 4), lids=.55, arms=(13, 2))), (1.55, P(body=(3, 0, 0), head=(0, 0, 0), lids=.12)), (1.75, AWAKE), (2.1, AWAKE), (2.35, GLAD), (3.0, GLAD), (3.4, STAND)], 3.5, _wind)

# --- Reactions ------------------------------------------------------------
HELLO = P(armR=(166, 46), elbR=(0, 8), head=(5, 0, -8), lids=(0, .45, 0), body=(-2, 0, -3))
clip("greet", [(0, STAND), (.14, P(body=(4, 0, 0), armR=(-10, 0))), (.5, HELLO), (1.9, HELLO), (2.35, STAND)], 2.5,
     lambda p, t: add(p, armR=(0, 17 * sin(2 * pi * t / .40) * hold(t, .45, 1.95, .15)), elbR=(0, -14 * sin(2 * pi * t / .40 - .5) * hold(t, .45, 1.95, .15))))
SALUTE = P(armR=(150, 52), elbR=(0, 62), head=(3, 0, 0), lids=(.06, .2, 0), body=(-3, 0, 0))
clip("nod", [(0, STAND), (.35, SALUTE), (.75, SALUTE), (1.0, P(SALUTE, head=(-15, 0, 0), lids=(.9, 0, 0))), (1.3, P(SALUTE, head=(4, 0, 0))), (1.75, STAND)], 1.9)


def _party(p, t):
    """Two stiff little jumps."""
    up = .16 * np.clip(4 * ((t - .32) / .42) * (1 - (t - .32) / .42), 0, None) * (.32 < t < .74) + .19 * np.clip(4 * ((t - .92) / .46) * (1 - (t - .92) / .46), 0, None) * (.92 < t < 1.38)
    return add(p, lift=up, legs=(0, 60 * up), feet=-120 * up, key=180 * ease((t - .3) / 1.1), arms=(0, 14 * sin(2 * pi * t / .16) * hold(t, .35, 1.9, .15)), antenna=(0, 20 * sin(2 * pi * t / .2) * hold(t, .3, 2.0, .2)))


YES = P(arms=(172, 26), elbows=(0, 0), head=(14, 0, 0), lids=(0, .8, 0), neck=.018)
clip("celebrate", [(0, STAND), (.28, P(body=(14, 0, 0), arms=(-24, 8), head=(-8, 0, 0))), (.5, YES), (.8, P(YES, body=(7, 0, 0))), (.92, P(YES, body=(9, 0, 0))), (1.1, P(YES, head=(14, 0, 10))), (1.5, YES), (1.95, YES), (2.4, STAND)], 2.6, _party)
OUCH = P(head=(-15, 0, 0), lids=(.16, 0, .34), body=(7, 0, 0), arms=(12, -4), antenna=(34, 0), look=(0, -.5))
clip("oops", [(0, STAND), (.14, P(head=(7, 0, 0), lids=0, neck=.045, arms=(8, 26))), (.42, P(head=(7, 0, 0), lids=0, neck=.045, arms=(8, 26))), (.75, OUCH), (1.1, P(OUCH, head=(-15, -16, 0))), (1.35, P(OUCH, head=(-15, 16, 0))), (1.6, P(OUCH, head=(-15, -14, 0))), (1.9, OUCH), (2.3, OUCH), (2.7, STAND)], 2.8,
     lambda p, t: add(p, key=-180 * ease((t - .1) / .5)))


def _eat(p, t):
    """He is fed oil, and rattles when it arrives."""
    gulp = hold(t, .55, 2.1, .15)
    joy = sin(2 * pi * t / .1) * hold(t, 2.2, 2.75, .15)
    return add(p, voice=.9 * max(0, sin(2 * pi * t / .36)) * gulp, head=(3 * sin(2 * pi * t / .36) * gulp, 0, 2 * joy), antenna=(0, 16 * joy), arms=(0, 3 * joy), key=180 * ease((t - 2.1) / .5))


DRINK = P(armR=(104, -4), elbR=(66, 24), head=(14, 0, 0), lids=(.55, 0, 0), body=(-5, 0, 0))
clip("eat", [(0, STAND), (.5, DRINK), (2.0, DRINK), (2.3, P(head=(4, 0, 0), lids=(0, .9, 0), arms=(14, 18))), (3.0, P(head=(6, 0, 7), lids=(.05, .85, 0), arms=(10, 10))), (3.5, STAND)], 3.6, _eat)


def _loved(p, t):
    k = hold(t, .3, 2.4, .25)
    return add(p, head=(0, 6 * sin(2 * pi * t / 1.0) * k, 7 * sin(2 * pi * t / 1.0 + .7) * k), key=(540 * ease((t - .2) / 2.3)), antenna=(0, 12 * sin(2 * pi * t / .5) * k), arms=(0, 3 * sin(2 * pi * t / .5) * k))


LOVE = P(head=(9, 0, 6), lids=(.30, 1, 0), arms=(8, 10), elbows=(22, 0), body=(-2, 0, 2))
clip("petted", [(0, STAND), (.3, LOVE), (2.35, LOVE), (2.75, STAND)], 2.9, _loved)


def _held(_, t):
    w = 2 * pi * t / 1.2
    return P(legL=(11 * sin(w), 5), legR=(-11 * sin(w), 5), footL=-18, footR=-18, armL=(26 + 10 * sin(w + .6), 34), armR=(26 - 10 * sin(w + .6), 34), elbows=(18, 0), head=(5, 0, 1.5 * sin(w)), lids=0, antenna=(5 * sin(w), 0), lift=.06, key=180 * t / 1.2)


clip("held", length=2.4, motion=_held)

# --- Ball -----------------------------------------------------------------
def reach(**changes):
    """Bent over with his claw at the ball. The bow is solved so that the ball just lies on the floor."""
    low, high = 20., 100.
    for _ in range(40):
        bow = (low + high) / 2
        pose = P(body=(bow, 0, 0), head=(24, 0, 0), armR=(bow + 2, -14), elbR=(0, 8), armL=(-16, 14), ball=(0, 0, 0, 1, 0), lids=.1, **changes)
        height = solve(pose)[1]["ball"][1]
        low, high = (bow, high) if height > .068 else (low, bow)
    return pose, solve(pose)[1]["ball"]


REACH, PICKUP = reach()
HOLD = P(armR=(74, -2), elbR=(44, 12), ball=(0, 0, 0, 1, -118), head=(-4, -6, 0), look=(-.3, -.5), lids=(.04, .6, 0))
LIES = (float(PICKUP[0]), .068, float(PICKUP[2]), 0, 0)
AWAY = (LIES[0], .068, LIES[2] + .16, 0, 150)
clip("ball-take", [(0, P(ball=LIES)), (.3, P(ball=LIES, head=(-16, -6, 0), look=(0, -.8), lids=0, body=(6, 0, 0))), (.72, P(REACH, ball=LIES)), (.86, P(REACH, ball=LIES)), (.90, REACH), (1.3, HOLD), (1.8, HOLD)], 1.95)
clip("ball-give", [(0, HOLD), (.5, REACH), (.62, REACH), (.66, P(REACH, ball=LIES)), (.95, P(body=(20, 0, 0), head=(4, 0, 0), ball=AWAY, lids=0)), (1.35, P(head=(-10, 0, 6), ball=AWAY, lids=(0, .4, 0), look=(0, -.7))), (1.85, P(head=(4, 0, 0), ball=AWAY))], 1.95)

# --- Tricks ---------------------------------------------------------------
_L = dict(armL=(90, 62), elbL=(86, 0), armR=(-14, 62), elbR=(-86, 0))
_R = dict(armR=(90, 62), elbR=(86, 0), armL=(-14, 62), elbL=(-86, 0))
clip("robot-dance", [(0, STAND), (.35, P(**_L, head=(0, 34, 0), lids=.2)), (.75, P(**_L, head=(0, 34, 0), body=(0, 14, 0), lids=.2)), (1.1, P(**_R, head=(0, -34, 0), lids=.2)), (1.5, P(**_R, head=(0, -34, 0), body=(0, -14, 0), lids=.2)),
                     (1.8, P(arms=(90, 0), head=(0, 0, 14), lids=.1)), (2.15, P(arms=(90, 0), elbows=(-60, 0), head=(0, 0, -14), lids=.1)), (2.5, P(armL=(168, 10), armR=(10, 40), head=(8, 20, 0), body=(0, 0, -7), lids=(0, .5, 0))),
                     (2.85, P(armR=(168, 10), armL=(10, 40), head=(8, -20, 0), body=(0, 0, 7), lids=(0, .5, 0))), (3.2, P(armL=(168, 10), armR=(10, 40), head=(8, 20, 0), body=(0, 0, -7), lids=(0, .5, 0))), (3.55, P(armR=(168, 10), armL=(10, 40), head=(8, -20, 0), body=(0, 0, 7), lids=(0, .5, 0))), (4.0, STAND)], 4.2,
     lambda p, t: add(p, root=(0, 0, 0, 0, 0, 4 * sin(2 * pi * t / .7) * hold(t, 2.3, 3.7, .2))))
clip("head-spin", [(0, STAND), (.3, P(head=(0, -30, 0), arms=(6, 10))), (2.3, P(head=(0, 1080, 0), neck=.03, arms=(10, 26), lids=(.1, 0, 0))), (2.5, P(head=(0, 1080, 14), lids=.5, arms=(10, 20))), (2.8, P(head=(0, 1080, -12), lids=.4)), (3.1, P(head=(0, 1080, 8), lids=(.3, .3, 0))), (3.6, P(head=(0, 1080, 0)))], 3.8,
     lambda p, t: add(p, look=(.7 * sin(2 * pi * t / .3) * hold(t, 2.3, 3.3, .2), .6 * cos(2 * pi * t / .3) * hold(t, 2.3, 3.3, .2)), antenna=(0, 30 * hold(t, .5, 2.3, .4))), soft=True)


def _march(p, t):
    k, w = hold(t, .3, 2.9, .2), 2 * pi * t / .62
    l, r = max(0, sin(w)) ** .7, max(0, -sin(w)) ** .7
    return add(p, legL=(48 * l * k, 0), legR=(48 * r * k, 0), footL=-20 * l * k, footR=-20 * r * k, armL=(54 * (r - l) * k, 0), armR=(54 * (l - r) * k, 0), root=(0, 0, 0, 0, 0, 4 * (r - l) * k))


clip("march", [(0, STAND), (.3, P(head=(7, 0, 0), body=(-4, 0, 0), lids=(.18, 0, -.1))), (2.9, P(head=(7, 0, 0), body=(-4, 0, 0), lids=(.18, 0, -.1))), (3.2, SALUTE), (3.8, SALUTE), (4.2, STAND)], 4.4, _march)
SHINE = P(armR=(46, -20), elbR=(44, 62), head=(-24, 0, 4), look=(0, -.8), lids=(.28, .2, 0), body=(-3, 0, 0))
clip("polish", [(0, STAND), (.45, SHINE), (2.3, SHINE), (2.6, P(head=(-18, 0, -10), look=(0, -.8), lids=.05, armR=(20, 20))), (3.0, P(head=(-18, 0, -10), look=(0, -.8), lids=.05, armR=(20, 20))), (3.3, P(head=(8, 0, 6), lids=(.2, .8, 0), arms=(-10, 30), elbows=(54, 40), body=(-5, 0, 0))), (3.9, P(head=(8, 0, 6), lids=(.2, .8, 0), arms=(-10, 30), elbows=(54, 40), body=(-5, 0, 0))), (4.3, STAND)], 4.5,
     lambda p, t: add(p, armR=(8 * sin(2 * pi * t / .34) * hold(t, .5, 2.3, .15), 0), elbR=(0, 12 * cos(2 * pi * t / .34) * hold(t, .5, 2.3, .15))))


def _topple(p, t):
    """Over backwards onto his own key, a little rocking, and a kick that brings him back."""
    rock = 5 * sin(2 * pi * (t - 1.15) / .7) * hold(t, 1.1, 2.9, .25)
    kick = sin(2 * pi * t / .32) * hold(t, 1.3, 2.9, .2)
    return add(p, root=(0, 0, 0, 0, rock, 0), legL=(20 * kick, 0), legR=(-20 * kick, 0), armL=(18 * kick, 0), armR=(-18 * kick, 0))


BACK = P(root=(0, 0, -.06, 0, 62, 0), legs=(26, 6), arms=(70, 30), head=(10, 0, 0), lids=0)
clip("topple", [(0, STAND), (.3, P(root=(0, 0, 0, 0, -6, 0), arms=(-10, 10), lids=0)), (.62, P(root=(0, 0, 0, 0, 10, 0), arms=(80, 40), lids=0, neck=.02)), (1.05, BACK), (1.5, P(BACK, head=(18, 20, 0), lids=.1)), (2.1, P(BACK, head=(18, -20, 0), lids=.1)), (2.7, P(BACK, head=(16, 0, 0), lids=(.2, .4, 0))), (3.0, P(BACK, legs=(70, 6), arms=(30, 10))),
                (3.35, P(root=(0, 0, 0, 0, -9, 0), arms=(40, 20), lids=0)), (3.6, P(root=(0, 0, 0, 0, 4, 0), arms=(10, 30))), (3.85, STAND), (4.2, STAND)], 4.3, _topple)
clip("scan", [(0, STAND), (.35, P(head=(4, -58, 0), look=(-.9, 0), lids=(.34, 0, -.1))), (1.6, P(head=(4, 58, 0), look=(.9, 0), lids=(.34, 0, -.1))), (2.5, P(head=(4, -10, 0), look=(-.2, 0), lids=(.34, 0, -.1))), (2.75, P(head=(8, 0, 0), lids=0, neck=.03)), (3.3, P(head=(8, 0, 0), lids=(0, .5, 0), neck=.01)), (3.7, STAND)], 3.9,
     lambda p, t: add(p, antenna=(26 * sin(2 * pi * t / .5) * hold(t, .2, 2.6, .2), 26 * cos(2 * pi * t / .5) * hold(t, .2, 2.6, .2)), voice=.8 * (sin(2 * pi * t / .25) > .3) * hold(t, 2.7, 3.2, .05)), soft=True)


def _seat(p, t):
    k, w = hold(t, 1.2, 4.0, .3), 2 * pi * t / 1.1
    return add(p, footL=16 * sin(w) * k, footR=-16 * sin(w) * k, head=(0, 6 * sin(w / 2) * k, 5 * sin(w / 2) * k), voice=.5 * max(0, sin(2 * pi * t / .55)) * hold(t, 1.6, 3.8, .2) * (sin(2 * pi * t / 2.2) > -.3))


HAPPY_SIT = P(SIT, body=(-9, 0, 0), arms=(-26, 14), elbows=(-6, 0), head=(9, 0, 0), lids=(.14, .7, 0))
clip("sit", [(0, STAND), (.35, _HALF), (.7, SIT), (1.1, HAPPY_SIT), (4.0, HAPPY_SIT), (4.3, P(SIT, lids=.05)), (4.6, P(_HALF, lids=.05)), (4.95, STAND)], 5.2, _seat)


def _pirouette(p, t):
    k = np.clip((t - .55) / 1.9, 0, 1)
    dizzy = hold(t, 2.5, 3.4, .25)
    return add(p, root=(0, 0, 0, -1080 * (1 - (1 - ease(k)) ** 1.4), 0, 5 * sin(2 * pi * t / .5) * dizzy), look=(.7 * sin(2 * pi * t / .34) * dizzy, .6 * cos(2 * pi * t / .34) * dizzy), antenna=(0, 26 * hold(t, .6, 2.4, .4)))


TWIRL = P(arms=(168, 6), elbows=(0, 14), legR=(44, -6), footR=-36, head=(6, 0, 0), lids=(.9, .4, 0))
clip("pirouette", [(0, STAND), (.45, P(body=(8, -24, 0), armL=(60, 40), armR=(-20, 40), lids=.1)), (.8, TWIRL), (2.3, TWIRL), (2.55, P(arms=(40, 50), lids=.3)), (3.3, P(arms=(20, 26), lids=(.25, .2, 0))), (3.7, STAND)], 3.9, _pirouette)

# --- Played by the live code when he is thrown ----------------------------
FLY = P(legs=(6, 16), feet=-14, arms=(96, 66), elbows=(10, 0), head=(4, 0, 0), lids=0, lift=.10)


def _flail(pose, t):
    w = 2 * pi * t / .42
    return add(pose, legL=(24 * sin(w), 0), legR=(-24 * sin(w), 0), armL=(26 * cos(w), 10 * sin(w)), armR=(-26 * cos(w), -10 * sin(w)), antenna=(0, 16 * sin(w)), key=180 * t / .42)


def _somersault(_, t):
    """One backward roll in the air, around his own middle."""
    a = 360 * ease(t / .55)
    middle = .55
    s, c = sin(np.radians(a)), cos(np.radians(a))
    return add(_flail(FLY, t), root=(0, middle * (1 - c), middle * s, 0, a, 0))


clip("twist", length=.55, motion=_somersault)
clip("fall", length=.42, motion=lambda _, t: _flail(FLY, t))
clip("land", [(0, P(FLY, lift=0, legs=(0, 15), feet=0, body=(20, 0, 0), arms=(20, 50), lids=.3)), (.20, P(body=(10, 0, 0), arms=(-16, 34), legs=(0, 8), head=(-8, 0, 0), lids=.1)), (.5, P(body=(-4, 0, 0), arms=(12, 22), head=(5, 0, 0), lids=0)), (.9, P(head=(4, 0, 6), lids=(.05, .4, 0))), (1.3, STAND)], 1.4,
     lambda p, t: add(p, root=(0, 0, 0, 0, 0, 4 * sin(2 * pi * t / .18) * (1 - ease(t / .7))), antenna=(0, 24 * sin(2 * pi * t / .16) * (1 - ease(t / .8)))))

# How far he may still look around while a clip plays, and what the live code should know about it.
LOOK = {"idle": 1, "idle-twitch": .8, "idle-look": .2, "idle-dial": .1, "walk": .3, "walk-in": .3, "walk-out": .4, "listen": .6, "think": .15, "speak": .9, "greet": .7, "nod": .4, "celebrate": .25, "oops": .15, "held": .35, "petted": .4,
        "ball-give": .3, "land": .3, "fall": .2, "carry": .3, "sit": .5, "march": .2}
WITH_BALL = {"ball-take", "ball-give", "carry", "carry-in", "carry-out"}


def notes(name):
    out = {"look": LOOK.get(name, 0)}
    if name.startswith("idle"):
        out["resting"] = True
    if name in WITH_BALL:
        out["parts"] = ["ball"]
    if name in ("sleep", "wound-down"):
        out["calm"] = True
    if name in ("held", "fall", "twist"):
        out["airborne"] = True
    if name in ("held", "petted"):
        out["hand"] = name
    if name in ("petted", "wind-up"):
        out["winds"] = True
    return out


IN_THE_AIR = {"twist", "fall", "held"}


def write(glb, index):
    animations = []
    for name, (length, at) in CLIPS.items():
        count = max(2, int(round(length * FPS)) + 1)
        times = np.linspace(0, length, count)
        spins, moves, voice = {b: [] for b in ORDER}, {b: [] for b in ORDER}, []
        for t in times:
            pose = at(float(t))
            # In the air nothing stands on anything, so the floor must not pull him about.
            if name in IN_THE_AIR:
                pose = add(pose, root=(0, pose["lift"][0], 0, 0, 0, 0))
            bones, _, scale = solve(pose, name not in IN_THE_AIR)
            for b, (r, p) in bones.items():
                spins[b].append(quaternion(r))
                moves[b].append(p)
            voice.append(scale["voice"])
        clock = glb.add(times.astype(np.float32), "SCALAR", bounds=True)
        samplers, channels = [], []

        def put(bone, path, values, kind, normalized=False):
            samplers.append({"input": clock, "output": glb.add(values, kind, normalized=normalized), "interpolation": "LINEAR"})
            channels.append({"sampler": len(samplers) - 1, "target": {"node": index[bone], "path": path}})

        for b in ORDER:
            q = np.array(spins[b])
            for i in range(1, len(q)):
                if q[i] @ q[i - 1] < 0:
                    q[i] = -q[i]
            if np.abs(q - (0, 0, 0, 1)).max() > 1e-5:
                put(b, "rotation", np.round(q * 32767).astype(np.int16), "VEC4", True)
            rest = REST[b] - (REST[PARENT[b]] if PARENT[b] else 0)
            if np.abs(np.array(moves[b]) - rest).max() > 1e-4:
                put(b, "translation", np.array(moves[b]).astype(np.float32), "VEC3")
        put("voice", "scale", np.array(voice).astype(np.float32), "VEC3")
        animations.append({"name": name, "extras": notes(name), "samplers": samplers, "channels": channels})
    print(f"  {len(animations)} animations, {sum(l for l, _ in CLIPS.values()):.0f} seconds; the ball is taken at {np.round(LIES[:3], 3)} and left at {np.round(AWAY[:3], 3)}")
    return animations
