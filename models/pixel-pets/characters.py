"""Tiny pixel characters: big head, no outline, the back in shade. One letter is one pixel; '.' is empty.

They are drawn looking right; `animate.py` turns the finished pictures to the left.
"""
C = {  # shared colours, light and shade
    "ink": "#2b2136", "white": "#fdfaf3", "cream": "#c9cfe0", "skin": "#f6b27a", "skinD": "#d9805f",
}
CHARACTERS = {
"cat": ({"K": "#3b3350", "k": "#251d35", "G": "#ffd23f", "W": C["white"], "w": C["cream"], "P": "#ff8fa3", "B": "#3f8cff", "b": "#2259c9"}, """
..k.......K..
..kk.....KK..
..kkkKKKKKK..
..kkkKKKKKK..
..kkkKGKKGK..
..kkkKGKKGK..
..kkkWWPPWW..
...kkWWWWWW..
k...bBBBBB...
k..bbBBWBBb..
kk.bbBBWBBb..
.kkwbBBBBBw..
....kk.KK....
"""),
"penguin": ({"N": "#33508f", "n": "#22315f", "W": C["white"], "w": C["cream"], "K": C["ink"], "O": "#ffa02e", "o": "#dd6f1e", "S": "#ff5a5f", "s": "#c9314e"}, """
...nnNNNNN...
..nnnNNNNNN..
..nnnNNNNNN..
..nnnWWNNWW..
..nnnWKWWKW..
..nnwWKOOKW..
..nnwWWOOWW..
..sssSSSSSS..
..sssSSSSSS..
.nnnwWWWSSNN.
.nnnwWWWSSNN.
..nnwWWWWWN..
....oo.OO....
"""),
"fox": ({"O": "#ff8b3d", "o": "#d9562b", "D": "#4a2b3a", "d": "#33202e", "W": C["white"], "w": "#e3cfd0", "K": C["ink"], "G": "#2fbf8f", "g": "#1c8a74"}, """
..d........D.
..oo......OO.
..oooOOOOOOO.
..oooOOOOOO..
..oooOKOOKO..
..oooOKOOKO..
..owwWWKKWW..
...wwWWWWWW..
w..gggGGGGG..
ww.oooOWWOo..
ooooooOWWOo..
.ooodoOWWOd..
....dd.DD....
"""),
"frog": ({"G": "#7ed957", "g": "#41a854", "W": C["white"], "K": C["ink"], "P": "#ff9aa8", "m": "#2c7a4b", "Y": "#ffd23f", "y": "#e59a2b", "R": "#ff5a5f", "r": "#c9314e", "B": "#fff3b8"}, """
..ggg..GGG...
..gWK..GWK...
..gWKGGGWKG..
..gggGGGGGG..
..gggPGGGGP..
..gggmmmmmm..
...ggGGGGGG..
..yyyYYYYYY..
..yyyYYBYYYy.
.yyyyYYYYYYy.
.gyyyYYBYYYg.
..yyyYYYYYY..
....rr.RR....
"""),
"astronaut": ({"W": C["white"], "e": "#b9bfdb", "V": "#2f3f8f", "v": "#1f2860", "C": "#7fe0ff", "R": "#ff5a5f", "O": "#ffa02e", "x": "#8a8fb5"}, """
...eeWWWWW...
..eeeWWWWWW..
..eeeVVVVVV..
..eevVVVVCV..
..eevVVVCCV..
..eevVVVVVV..
..eeeWWWWWW..
...eeWWWWW...
.xxeeOWWWWe..
.xxeeWWRCWe..
.xxeeWWWWWe..
...eeWWWWW...
....ee.WW....
"""),
"wizard": ({"P": "#8a5cf6", "p": "#5b37b7", "Y": "#ffd23f", "F": C["skin"], "f": C["skinD"], "K": C["ink"], "W": C["white"], "w": C["cream"], "B": "#3a2a5c"}, """
......pP.....
.....ppPP....
....ppPPYP...
...pppPPPPP..
.pppppPPPPPPP
..wffFFFFFF..
..wffFKFFKF..
..wwwFKFFKF..
..wwwWWWWWW..
..wwwWWWWWW..
..pppPWWWPp..
..fppPPWPPf..
...ppPPPPP...
....BB.BB....
"""),
"pirate": ({"R": "#ff4d5a", "r": "#b9284a", "W": C["white"], "w": C["cream"], "F": C["skin"], "f": C["skinD"], "K": C["ink"], "B": "#6b3f3a", "b": "#472a30", "N": "#3f6fd9", "n": "#2a479c", "Y": "#ffd23f"}, """
...rrRRRRR...
..rrrRRWRRR..
.rrrrRWRRRW..
rr.ffFFFFKK..
r..ffFKFKKK..
..YffFKFKKK..
..bbbFFFFFF..
..bbbBBBBBB..
...bbBFFBBB..
...wwWWWWWw..
..nnnNNNNNn..
..fwwWWWWWY..
....bb.BB....
"""),
"knight": ({"G": "#d5dcea", "g": "#949fc0", "K": C["ink"], "C": "#8ff0ff", "R": "#ff4d5a", "r": "#b9284a", "B": "#3f8cff", "b": "#2259c9", "Y": "#ffd23f"}, """
...rrRRR.....
..rrrRRRR....
..rggGGGGG...
..gggGGGGGG..
..gggGGGGGG..
..gggKKKKKK..
..gggKCKKCK..
..gggKKKKKK..
...ggGGGGGG..
..ggbBBYBBg..
..ggbBYYYBg..
..ggbBBYBBg..
....gg.GG....
"""),
"viking": ({"W": "#fff3d6", "w": "#d8bfa6", "G": "#b8c2da", "g": "#7d88ad", "Y": "#ffd23f", "y": "#d9922b", "F": C["skin"], "f": C["skinD"], "K": C["ink"], "O": "#ff8b3d", "o": "#c9502b", "N": "#3aa384", "n": "#23706a", "b": "#4a2b3a"}, """
.w.........W.
.ww.......WW.
..wggGGGGGW..
..gggGGGGGG..
..yyyYYYYYY..
..offFKFFKF..
..ooffKFFKF..
..oooOFFFFO..
..oooOOOOOO..
...ooOOOOOO..
..nnnNOOONn..
..fnnNNONNf..
....bb.bb....
"""),
"mushroom": ({"R": "#ff4d5a", "r": "#b9284a", "W": C["white"], "w": "#f0b6bd", "F": "#ffe3c2", "f": "#dfaf9b", "K": C["ink"], "P": "#ff9aa8", "T": "#8fcf5f", "t": "#569a50"}, """
....rrRRR....
..rrrRWWRRR..
.rrwrRWWRRRR.
.rwwrRRRRRWR.
.rrrrRRRRRRR.
..fffFFFFFF..
..fffFKFFKF..
..fffFKFFKF..
..fffPFFFFP..
...ttTTTTT...
..tttTTTTTt..
..fttTTTTTf..
....ff.FF....
"""),
"ghost": ({"W": C["white"], "w": "#bfc6ec", "K": C["ink"], "P": "#ffb3c4", "x": "#9ba3d8"}, """
....wWWWW....
..wwwWWWWWW..
..wwwWWWWWW..
..wwwWKWWKW..
..wwwWKWWKW..
..wwwPWKKWP..
..wwwWWKKWW..
.wwwwWWWWWWW.
.wwwwWWWWWWW.
..wwwWWWWWW..
..wwwWWWWWW..
..w.wW.WW.W..
"""),
}

SKIN = {"F": "#f5a65f", "f": "#cf6653", "K": "#1d3f7a"}
PEOPLE = {
"builder": ({**SKIN, "Y": "#ffc62e", "y": "#d98a1e", "L": "#fff6c9", "M": "#8a8fa6", "m": "#666b85", "O": "#ff7a2e", "o": "#cf4f22", "S": "#e9f06a", "N": "#3a4f8f", "n": "#2b2136"}, """
....yYYYY....
...yyYYYYY...
..yyyYYYYLL..
..yyyYYYYYY..
.yyyyYYYYYYY.
..mffFKFFKF..
..mffFKFFKF..
..mmfFFFFFF..
...mMMMMMMM..
...ffFMMMFF..
...ooOSOSOO..
..oooOSOSOo..
..ffoSSSSSf..
.....NNNNN...
.....n..n....
"""),
"owl": ({"F": "#f5a65f", "f": "#cf6653", "P": "#5a3d8f", "p": "#342358", "Y": "#ffe14a", "K": "#20162f", "O": "#ff9a2e", "T": "#8f7bd1", "t": "#5f4f9c", "C": "#342358", "c": "#241840"}, """
..p.......P..
..ppPPPPPPP..
..pppPPPPPP..
..pppPPPPPP..
..pppYYPPYY..
..pppYKPPYK..
..pppPPOOPP..
..pffFFOOFF..
...ffFFFFFF..
..cctTTTTT...
.ccctTYYTTt..
.ccctTTYTTt..
.cccpTTTTTp..
.cc..p..p....
"""),
"captain": ({**SKIN, "R": "#ff5b3a", "r": "#a82a3c", "M": "#14776f", "m": "#0e504f", "W": "#ffffff", "P": "#c9405a", "T": "#1fb5a8", "t": "#14776f", "Y": "#ffe14a", "y": "#e29a2c", "b": "#ffe14a"}, """
...rrRRRRR...
..rrrRRRRRR..
..rrrRRRRRR..
..rrrRRFFRR..
..rrfFFFFFF..
..rrmMWMMWM..
..rrmMWMMWM..
..rrfFFFFFF..
.rrrfFFPPFF..
.rryytTTTTT..
.yyytTYYYTt..
.yyytTTYTTt..
.yyyfTTTTTf..
.yy..b..b....
"""),
"rocker": ({**SKIN, "H": "#3a2c49", "h": "#211628", "K": "#15101d", "C": "#7fe0ff", "W": "#ffffff", "J": "#f0458a", "j": "#a32468", "N": "#3a4f8f", "n": "#1f2c58"}, """
.....HHHHHHH.
..hhhHHHHHHH.
.hhhhHHHHHH..
..hhhHHHHHF..
.hhhfFFFFFF..
..hffKKKKKK..
..hffKCKKCK..
..hffFFFFFF..
...ffFFWWFF..
...jjJWWJJ...
..jjjJWWJJj..
..jjjJWWJJj..
..ff.NNNNNF..
.....n..n....
"""),
"lumberjack": ({**SKIN, "G": "#58b947", "g": "#2f7a46", "D": "#2f7a46", "d": "#1f5537", "B": "#7a3b25", "b": "#4a2020", "R": "#e8383f", "r": "#9c1f3c", "X": "#9c1f3c", "N": "#2f5fb3", "n": "#4a2020"}, """
....gGGGG....
..gggGGGGGG..
..gggGGGGGG..
..dddDDDDDD..
..bffFFFFFF..
..bffFKFFKF..
..bffFKFFKF..
..bbbBBFFBB..
..bbbBBBBBB..
...rrBBBBB...
..rrrRXBXRr..
..rrrXRXRXr..
..ff.NNNNNF..
.....n..n....
"""),
"bunny": ({**SKIN, "K": "#2b2136", "W": "#ffffff", "w": "#c6d3e2", "P": "#ff8fa3", "B": "#4a8ee0", "b": "#1f4f9c", "Y": "#ffe14a", "G": "#ff9a2e", "g": "#c9622b", "N": "#1f3a70"}, """
...ww..WW....
...wP..WP....
...wP..WP....
..wwwWWWWWW..
..wwwWWWWWW..
..wwwFFFFFF..
..wwwFKFFKF..
..wwwFKFFKF..
..wwwFFFFFF..
...wwWWWWWW..
..ggbBBBBB...
.gggbBYYBBb..
.gggbBBBBBb..
....fNNNNNF..
.....N..N....
"""),
"explorer": ({**SKIN, "H": "#a8683a", "h": "#6b3a2a", "D": "#4a2528", "d": "#33181f", "b": "#4a2528", "S": "#d98a55", "T": "#ffe0a3", "t": "#c99a6b", "W": "#ffffff", "N": "#7a5a3a", "n": "#33181f"}, """
....hHHHH....
...hhHHHHH...
...ddDDDDD...
.hhhhHHHHHHH.
..bffFFFFFF..
..bffFKFFKF..
..bffFKFFKF..
..bbfSSSSSS..
...ffSSFFSS..
...ttTWWTT...
..tttDTTTTt..
..tttTDTTTt..
..ff.NNDNNF..
.....n..n....
"""),
"robot": ({"B": "#4fc3b0", "b": "#2c8585", "G": "#dbe3ee", "g": "#98a4c2", "k": "#1d2440", "K": "#1d2440", "C": "#8ff5ff", "R": "#ff6b5e", "Y": "#ffd23f", "y": "#e59a2b"}, """
......R......
......g......
..bbbBBBBBB..
..bbbBBBBBB..
..bbkKKKKKK..
.ybbkKCKKCK..
.ybbkKCKKCK..
..bbkKKKKKK..
..bbbBBBBBB..
....gGGGG....
..bbbBBBBBb..
..gbbBRYBBg..
..gbbBBBBBg..
.....g..g....
"""),
"chef": ({**SKIN, "K": "#2b2136", "W": "#ffffff", "w": "#c6d3e2", "b": "#4a2528", "M": "#4a2528", "R": "#e8383f", "r": "#9c1f3c", "X": "#8b96ad", "N": "#3a4f8f", "n": "#2b2136"}, """
...wwWWWWW...
..wwwWWWWWW..
..wwwWWWWWW..
...wwWWWWW...
...wwWWWWW...
..bffFFFFFF..
..bffFKFFKF..
..bffFKFFKF..
...ffMMMMMM..
...ffMFFFFM..
...wrRRRRW...
..wwwWWXWWw..
..wwwWWXWWw..
..ff.NNNNNF..
.....n..n....
"""),
"skater": ({"H": "#d9562b", "h": "#a33a1c", "F": "#f6c6a4", "f": "#d99a75", "K": "#2b2136", "G": "#35b070", "g": "#1f7a4d", "W": "#f4f1e8", "B": "#4459a0", "b": "#2f3b66"}, """
..hhHHHHHHH..
.hhhHHHHHHHH.
.hhhHHHHHHHH.
.hhhHHFFFFFF.
.hhhfFKFFKFF.
.hhffFKFFKFF.
..hffFFFFFFF.
...ffFFFFFF..
...ggGGWGGG..
..gggGGWGGGg.
..gggGGGGGGg.
..f.gGGGGG.f.
....bbBBBB...
....bb..BB...
"""),
}
CHARACTERS.update(PEOPLE)


def lids(row, cover, *columns):
    return {(column, row): cover for column in columns}


# What covers the upper half of each eye in a blink: column and row in the drawing, and a letter.
# The astronaut and the rocker keep theirs behind glass.
LIDS = {
    "cat": lids(4, "K", 6, 9), "penguin": lids(4, "W", 6, 9), "fox": lids(4, "O", 6, 9),
    "frog": {**lids(1, "g", 3, 4), **lids(1, "G", 8, 9), **lids(2, "K", 3, 4, 8, 9)},
    "wizard": lids(6, "F", 6, 9), "pirate": lids(4, "F", 6), "knight": lids(6, "K", 6, 9), "viking": lids(5, "F", 6, 9),
    "mushroom": lids(6, "F", 6, 9), "ghost": lids(3, "W", 6, 9), "builder": lids(5, "F", 6, 9), "owl": lids(4, "P", 5, 6, 9, 10),
    "captain": lids(5, "M", 6, 9), "lumberjack": lids(4, "F", 6, 9), "bunny": lids(6, "F", 6, 9), "explorer": lids(5, "F", 6, 9),
    "robot": lids(5, "K", 6, 9), "chef": lids(6, "F", 6, 9), "skater": lids(4, "F", 6, 9),
}
