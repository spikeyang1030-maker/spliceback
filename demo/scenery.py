"""Paint the distant planes of the three landscapes in the road trip."""

from functools import lru_cache
from math import cos, sin
from random import Random

from PIL import Image, ImageDraw

WIDTH, HEIGHT, SCALE = 640, 360, 3


@lru_cache(None)
def rgb(ink):
    return bytes.fromhex(ink)


@lru_cache(3)
def gradient(top, bottom):
    sky = Image.new("RGB", (WIDTH * SCALE, HEIGHT * SCALE))
    brush = ImageDraw.Draw(sky)
    for row in range(sky.height):
        u = min(1, row / (200 * SCALE))
        color = tuple(round(a + (b-a)*u) for a, b in zip(rgb(top), rgb(bottom)))
        brush.line((0, row, sky.width, row), color)
    return sky


class Canvas:
    def __init__(self, t, top, bottom):
        self.t = t
        self.image = gradient(top, bottom).copy()
        self.brush = ImageDraw.Draw(self.image, "RGBA")

    def poly(self, color, *points):
        self.brush.polygon([(round(x*SCALE), round(y*SCALE)) for x, y in points], "#" + color)

    def line(self, color, width, *points):
        self.brush.line([(round(x*SCALE), round(y*SCALE)) for x, y in points],
                        "#" + color, max(1, round(width*SCALE)), "curve")

    def rect(self, color, x, y, w, h, r=0):
        box = (round(x*SCALE), round(y*SCALE), round((x+w)*SCALE), round((y+h)*SCALE))
        self.brush.rounded_rectangle(box, r*SCALE, "#" + color)

    def disc(self, color, x, y, r):
        self.brush.ellipse((round((x-r)*SCALE), round((y-r)*SCALE),
                            round((x+r)*SCALE), round((y+r)*SCALE)), "#" + color)

    def shape(self, color, x, y, size, points):
        self.poly(color, *((x+a*size, y+b*size) for a, b in points))


def clouds(p, seed, ink, high):
    rng = Random(seed)
    for i in range(15):
        x = rng.uniform(-110, 810) - p.t*(6 + i % 5)
        y = rng.uniform(26, 131)
        w = rng.uniform(30, 134)
        h = min(w*.17, rng.uniform(2, high))
        p.poly(ink, (x, y), (x+w*.13, y-h*.2), (x+w*.37, y-h*.22),
               (x+w*.43, y-h*.7), (x+w*.63, y-h), (x+w*.8, y-h*.32),
               (x+w*1.14, y-h*.08), (x+w, y), (x+w*.53, y+h*.14))
        p.line(ink, 1, (x+w*.55, y+3), (x+w*1.37, y+3))


def birds(p, x, y, color):
    for i, (a, b) in enumerate([(0, 0), (-19, 9), (-33, 4), (18, -7), (29, -2)]):
        u = x+a+20*p.t
        v = y+b+5*cos(p.t*1.7+i*.44)
        d = 1.6 + 2.3*sin(p.t*5+i)
        p.poly(color, (u-6, v-d), (u-2, v-1.8), (u, v), (u+3, v-2),
               (u+7, v-d-1), (u+3, v-.5), (u, v+1.3), (u-3, v-.4))


def ridge(p, seed, ink, speed, y, amp, spacing):
    rng = Random(seed)
    edge = [(i - speed*p.t, y + amp*(sin(i/55)+rng.uniform(-.7, .7)))
            for i in range(-spacing, 700 + int(speed*7), spacing)]
    p.poly(ink, *edge, (660, 360), (-10, 360))


def butte(p, x, y, s, sunlit, shade, ink, width=1):
    # Eroded cap, vertical scree channels and sloping talus.
    def face(color, points):
        p.shape(color, x, y, s, [(a*width, b) for a, b in points])

    face(sunlit, [
        (-123, 0), (-78, -17), (-57, -35), (-47, -36), (-44, -71), (-40, -74),
        (-39, -99), (-22, -99), (-21, -103), (9, -103), (15, -101), (15, -96),
        (27, -95), (29, -62), (32, -62), (35, -47), (39, -48), (40, -76),
        (49, -76), (51, -34), (65, -28), (67, -22), (108, -4), (123, 0)])
    face(shade, [
        (-123, 0), (-78, -17), (-57, -35), (-47, -36), (-44, -71), (-40, -74),
        (-39, -99), (-22, -99), (-21, -103), (4, -103), (-2, -62), (-7, -53),
        (-9, -33), (-25, -30), (-26, -25), (-61, -12), (-31, -14), (-82, 0)])
    face(shade, [
        (5, -70), (8, -39), (0, -30), (17, -30), (46, -16), (8, -20), (-12, -15),
        (-10, -25), (2, -34)])
    face(shade, [(40, -76), (45, -76), (43, -40), (22, -33), (37, -46)])
    for a, b, c, d in [(-35, -94, -41, -31), (-29, -83, -33, -42), (-22, -63, -24, -35),
                       (-10, -99, -13, -55), (-50, -29, -86, -9), (19, -94, 23, -51)]:
        face(ink, [(a, b), (c, d), (c+3, d)])
    for a, b, w in [(7, -89, 19), (11, -85, 17), (0, -56, 20), (33, -27, 21),
                    (-65, -7, 85), (-76, -4, 48)]:
        face("ffbe7654", [(a, b), (a+w, b), (a, b+1.7)])


def desert(p):
    t = p.t
    x, y = 482-4*t, 110-3*t
    p.disc("ffd37544", x, y, 70)
    p.disc("ffdc7d77", x, y, 60)
    p.disc("fff0ae", x, y, 50)
    clouds(p, 12, "ffeca983", 8)
    birds(p, 229, 62, "834043")
    ridge(p, 3, "ed9160", 8, 157, 16, 21)
    for a, b, s, w in [(358, 193, .51, .43), (550, 190, .49, 1.74), (620, 196, .74, .47)]:
        butte(p, a-12*t, b, s, "ed8950", "d86548", "ba4a42", w)
    ridge(p, 4, "cd5741", 17, 191, 9, 28)
    p.rect("ffa74f", 0, 198, 640, 160)
    for a, b, s, w in [(5, 205, 1.05, 1.43), (161, 211, 1.38, .87),
                       (259, 206, .9, .42), (817, 213, 1.57, 1.65)]:
        butte(p, a-32*t, b, s, "ef6a32", "a03436", "752538", w)
    rng = Random(134)
    for i in range(103):
        v = rng.uniform(206, 237)
        u = rng.uniform(-107, 1150) - t*(40 + (v-206))
        p.rect(rng.choice(["d05534", "ffdb77", "f58b37"]), u, v, rng.uniform(4, 107), 1.5)
    ridge(p, 5, "ce5031", 73, 239, 6, 17)


def peak(p, x, y, s, skew):
    # Ridge and glacier facets share vertices across the light and dark faces.
    def face(color, points):
        p.shape(color, x, y, s, [(a + skew*(129+b), b) for a, b in points])

    face("c9ebe0", [
        (-136, 3), (-88, -41), (-68, -50), (-44, -82), (-34, -84), (-9, -122),
        (0, -129), (28, -94), (36, -93), (47, -68), (63, -56), (69, -60), (138, 3)])
    face("fffad6", [
        (-136, 3), (-88, -41), (-68, -50), (-44, -82), (-34, -84), (-9, -122),
        (0, -129), (-8, -96), (6, -57), (0, -48), (14, -15)])
    face("66a7b1", [
        (0, -129), (8, -103), (26, -88), (27, -77), (69, -36), (47, -65), (63, -56),
        (69, -60), (138, 3), (-19, 3), (-43, -24), (-13, -57), (5, -63), (-11, -92)])
    face("316d89", [
        (-96, 2), (-73, -29), (-46, -39), (-37, -61), (-22, -74), (-9, -95),
        (-17, -63), (-26, -53), (-29, -32), (-18, -42), (-11, -39), (4, -51),
        (-3, -85), (11, -69), (21, -50), (54, -34), (68, -23), (58, -39), (113, 2)])
    face("e7f4da", [
        (-9, -95), (-22, -60), (-52, -24), (-40, -48), (-65, -31), (-36, -65)])
    for a, b, c, d in [(0, -129, -31, -78), (-40, -81, -69, -33), (7, -110, 25, -71),
                       (10, -75, 55, -30), (-16, -55, -34, -18), (69, -60, 79, -30)]:
        face("b6dbd7", [(a, b), (c, d), ((a+c)*.5+1, (b+d)*.5+6)])


def pine(p, x, y, h, ink):
    p.rect(ink, x-.024*h, y-.53*h, .048*h, .55*h)
    p.shape(ink, x, y, h, [
        (0, -1), (-.10, -.69), (-.055, -.70), (-.16, -.48), (-.095, -.50),
        (-.22, -.24), (-.13, -.27), (-.26, -.09), (.24, -.10), (.15, -.24),
        (.21, -.21), (.09, -.48), (.15, -.45), (.05, -.72), (.10, -.67)])


def water(p, night):
    rng = Random(27)
    for i in range(164):
        v = rng.uniform(181, 300)
        z = (v-166)/100
        x = (rng.uniform(0, 750) - p.t*95*z) % 750 - 72
        ink = rng.choice(["84dbfa85", "15325c"]) if night else rng.choice(["bcfff4ab", "0d8590"])
        p.rect(ink, x, v+z*sin(2*p.t + i), z*rng.uniform(7, 65), z+0.25)


def alpine(p):
    t = p.t
    clouds(p, 3, "fffae2de", 30)
    ridge(p, 13, "b5dcdc", 6, 114, 28, 23)
    for a, b, skew in [(5, .78, .45), (185, .9, -.58), (489, .75, .38),
                       (673, .94, -.5), (327, 1.16, .08)]:
        peak(p, a-t*14, 180, b, skew)
    ridge(p, 23, "26677a", 28, 137, 22, 15)
    ridge(p, 24, "165d65", 42, 169, 13, 12)
    p.rect("38bfc0", 0, 180, 640, 180)
    p.rect("a1ecdc", 0, 180, 640, 3)
    # Refract the mountain silhouettes into strips of light.
    for i in range(18):
        u = 327-t*14 + 6*cos(i*21 + t*2)
        p.rect("bff1de7f", u-81+4*i, 186+3*i, 185-9*i, 2)
    rng = Random(32)
    for a in [0, 220, 724, 890]:
        x = a - 50*t
        p.poly("144f53", (x-80, 197), (x, 181), (x+71, 197))
        p.poly("06848a", (x-80, 197), (x, 207), (x+71, 197))
        for _ in range(25):
            dx = rng.uniform(-58, 58)
            h = rng.uniform(7, 36) * (1-abs(dx)/80)
            pine(p, x+dx, 187+abs(dx)*.15, h, "144f53")
    water(p, False)
    x, y = 581-42*t, 223 + sin(t*4)
    p.poly("feefb9", (x+1, y-48), (x+2, y-7), (x+23, y-7))
    p.poly("ee4825", (x-2, y-43), (x-2, y-7), (x-23, y-7))
    p.poly("264259", (x-23, y-4), (x+21, y-4), (x+15, y+1), (x-17, y+1))
    p.line("fff8c7", 1, (x-28, y+1), (x+48, y+1))
    for i in range(5):
        p.rect("ffceb5", x-14+2*i+sin(i+t*4)*4, y+4+i*4, 22-3*i, 1)
    birds(p, 57, 62, "215567")


def coast(p):
    t = p.t
    rng = Random(23)
    for i in range(106):
        x = rng.uniform(0, 690) - t*3
        y = rng.uniform(3, 153)
        r = .65+.39*sin(i*23 + t*2)
        p.disc("fff7c9", x, y, r)
        if i % 11 == 0:
            p.line("c2dbff", .7, (x-2.4, y), (x+2.4, y))
            p.line("ffffce", .7, (x, y-2.8), (x, y+2.8))
    x = 202 - 4*t
    for r, color in [(70, "ffcd8614"), (53, "ffe18a22"), (42, "ffeba4")]:
        p.disc(color, x, 93-t*2, r)
    clouds(p, 77, "8bb3eb50", 6)
    ridge(p, 19, "345998", 10, 164, 13, 27)
    ridge(p, 31, "264686", 22, 176, 8, 13)
    p.rect("296cb1", 0, 182, 640, 178)
    p.rect("5fa6d3", 0, 182, 640, 5)
    for i in range(66):
        y = rng.uniform(182, 273)
        u = x + rng.uniform(-22, 22) + 7*sin(i+t*2)
        p.rect("ffdc90bb", u-14, y, rng.uniform(8, 43), rng.uniform(.6, 2))
    water(p, True)
    x = 592 - 42*t
    v = cos(t*1.17)
    for i in range(8):
        length = 166 + i*47
        p.poly("ffeb990b", (x, 96), (x+v*length, 96-.08*length),
               (x+v*length, 96+.13*length))
    p.poly("162351", (x-144, 232), (x-92, 210), (x-78, 173), (x-42, 170),
           (x-30, 161), (x+27, 161), (x+54, 172), (x+61, 194), (x+120, 214),
           (x+128, 224), (x+185, 232))
    p.poly("244075", (x-144, 232), (x-92, 210), (x-78, 173), (x-42, 170), (x-30, 161),
           (x-11, 161), (x-32, 199), (x-28, 179), (x-72, 211), (x-63, 194))
    p.poly("d3cbad", (x-13, 165), (x+13, 165), (x+7, 106), (x-7, 106))
    p.poly("b13544", (x-11, 145), (x-9, 128), (x+9, 128), (x+11, 145))
    p.poly("131b4c9f", (x+1, 106), (x+7, 106), (x+13, 165), (x+2, 165))
    p.rect("101b45", x-12, 102, 24, 6)
    p.rect("ffcf6d", x-7, 90, 14, 12)
    p.poly("161e46", (x-12, 91), (x, 79), (x+12, 91))
    p.disc("ffc45744", x, 96, 19)
    p.disc("fff8ac", x, 96, 6)
    p.rect("a3a6ac", x+12, 153, 19, 12)
    p.poly("9d3e4b", (x+12, 153), (x+20, 145), (x+35, 153))
    p.rect("ffbc68", x+16, 155, 5, 7)
    p.rect("70b7de", x-148, 232, 346, 1.7)
