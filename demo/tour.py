"""Side-tracking camera and the near planes of the road trip."""

from math import cos, pi, sin
from random import Random

from PIL import Image

from scenery import HEIGHT, WIDTH, Canvas, alpine, coast, desert, pine

# Sky colors, road height, camera speed in projected pixels per second,
# pixel scale of the van, horizontal start and finish.
SCENES = {
    "mesa": (desert, "ed604d", "ffd566", 295, 164, 1.05, 104, 524),
    "alpine": (alpine, "249ec4", "b8f9e7", 286, 125, .78, 83, 510),
    "moonrise": (coast, "09113d", "777ec4", 295, 196, 1.13, 73, 480),
}


def camper(p, x, y, scale, travel, night):
    """Paint the body with separate suspension and rolling wheels."""
    body = "ed6133" if not night else "a73840"
    shadow = "b9392c" if not night else "602645"
    cream = "fff1bb" if not night else "d9ab85"
    band = "efac42" if not night else "e47140"
    navy = "152839" if not night else "0b1130"
    glass = "265069" if not night else "11244c"
    sky = "529499" if not night else "e9924a"
    roof = "077b7b" if not night else "1f4761"
    lemon = "fff4a7"
    s = scale
    t = p.t
    base = y - 0.57*sin(t*8) - 0.29*cos(t*11)

    def rect(c, a, b, w, h, r=0):
        p.rect(c, x+a*s, base+b*s, w*s, h*s, r*s)

    def shape(c, *points):
        p.shape(c, x, base, s, points)

    def line(c, w, *points):
        p.line(c, w*s, *((x+a*s, base+b*s) for a, b in points))

    p.rect("101122ac", x-75*s, y-5*s, 148*s, 8*s, 4*s)
    if night:
        shape("ffde7540", (65, -22), (228, -10), (223, 10), (65, -15))
        shape("ffcf6736", (65, -21), (206, 0), (226, 7), (125, 5), (65, -16))
        shape("ffc85b5b", (102, 1), (236, 4), (157, 7), (75, 4))
        shape("e935393f", (-60, -25), (-87, -23), (-107, -18), (-60, -20))

    # Floor, engine case, painted metal and two-tone roof.
    rect(navy, -59, -19, 118, 12, 5)
    rect(cream, -63, -59, 114, 48, 9)
    shape(cream, (43, -58), (53, -56), (65, -34), (65, -15), (42, -15))
    rect(body, -63, -33, 129, 21, 3)
    rect(shadow, -63, -17, 129, 6, 2)
    rect(band, -63, -32, 129, 4)
    rect(cream, -64, -34, 129, 2)
    rect(cream, -60, -62, 111, 5, 2)
    rect(navy, -61, -58, 113, 2, 1)
    line(navy, 1.2, (53, -55), (64, -35), (65, -29))

    # Reflected sky on three passenger windows, curtain, door and driver.
    for a in (-58, -31, -4):
        rect(navy, a, -54, 25, 18, 3)
        rect(glass, a+1, -53, 23, 16, 2)
        shape(sky, (a+1, -52), (a+18, -52), (a+8, -44), (a+1, -42))
        shape("fffac533", (a+10, -37), (a+22, -52), (a+24, -52), (a+14, -37))
    for a in [-57, -30]:
        shape(cream, (a, -53), (a+7, -53), (a+3, -42), (a+6, -37), (a, -37))
    shape(navy, (24, -36), (24, -54), (51, -54), (61, -36))
    shape(sky, (26, -37), (26, -52), (49, -52), (58, -37))
    shape(glass, (41, -52), (49, -52), (56, -39), (55, -37), (33, -37))
    p.disc(navy, x+37*s, base-45*s, 4*s)
    shape(navy, (30, -36), (34, -43), (39, -42), (42, -39), (49, -40), (49, -36))
    line(navy, 2, (52, -41), (48, -36))
    line(navy, 1, (22, -55), (22, -16), (29, -16))
    line(shadow, 1, (-31, -27), (-31, -16), (17, -16))
    rect(navy, 26, -31, 6, 1.6, .6)
    rect(navy, 11, -31, 6, 1.6, .6)
    rect(navy, 55, -43, 5, 7, 2)
    for i in range(3):
        rect(shadow, -61, -26+i*2, 8, 1)
    rect(navy, -66, -27, 4, 10, 1)
    rect("ff4313", -66, -26, 3, 6, 1)
    rect(lemon, 63, -24, 4, 8, 2)
    rect(cream, -67, -15, 12, 5, 2)
    rect(cream, 56, -15, 13, 5, 2)
    rect(navy, -27, -13, 53, 4, 1)
    p.disc(cream, x-5*s, base-22*s, 6*s)
    shape(roof, (-10, -20), (-6, -25), (-4, -23), (-3, -24), (0, -20))

    # Roof bars, striped hard case, rolled mat and a canoe strapped down.
    rect(navy, -52, -66, 86, 2)
    for a in [-44, -15, 27]:
        rect(navy, a, -65, 3, 4)
    rect(band, -46, -76, 28, 10, 2)
    rect(shadow, -45, -71, 26, 1)
    rect(roof, -16, -74, 36, 8, 4)
    for a in [-41, -24, 12]:
        rect(navy, a, -76, 2, 11)
    shape(roof, (-70, -85), (-44, -81), (25, -81), (57, -85), (43, -77),
          (36, -75), (-50, -75), (-59, -77))
    line(cream, 1.3, (-68, -85), (-43, -81), (25, -81), (56, -85))
    for a in [-37, 18]:
        line(navy, 2.2, (a, -81), (a+4, -66))

    # Tire axes stay on the road. The angle follows distance / radius.
    for a in (-41, 41):
        cx, cy = x+a*s, y-11*s
        p.disc(navy, cx, cy-2*s, 12.4*s)
        for radius, color in [(11, navy), (7.4, cream), (6.2, glass), (3.5, cream)]:
            p.disc(color, cx, cy, radius*s)
        for i in range(3):
            angle = travel/(11*s) + i*2*pi/3
            p.disc(cream, cx+4.5*s*cos(angle), cy+4.5*s*sin(angle), 1*s)


def cactus(p, x, y, h, color):
    w = h*.105
    p.rect(color, x-w*.5, y-h, w, h, w*.5)
    for sign, b, length in [(-1, .43, .31), (1, .33, .25)]:
        a = x + sign*h*.21
        p.line(color, w*.77, (x, y-b*h), (x+sign*h*.16, y-b*h),
               (a, y-(b+.08)*h), (a, y-(b+length)*h))
        p.disc(color, a, y-(b+length)*h, .38*w)


def shoulder(p, scene, speed, y):
    t = p.t
    if scene == "mesa":
        for a, h in [(15, 90), (353, 52), (424, 36), (678, 102),
                     (748, 53), (1042, 87), (1225, 46), (1288, 72)]:
            cactus(p, a-t*speed*.68, y-37, h, "682d38")
        rng = Random(444)
        for _ in range(80):
            x = rng.uniform(0, 1430) - t*speed*.77
            v = y-rng.uniform(20, 42)
            h = rng.uniform(4, 19)
            p.shape("903233", x, v, h, [(-1.6, 0), (-.7, -.87), (.2, -1), (1, 0)])
        p.rect("e28236", 0, y-34, 640, 27)
    elif scene == "alpine":
        rng = Random(239)
        for a in [0, 289, 690, 1050]:
            for _ in range(11):
                dx = rng.uniform(-48, 48)
                h = rng.uniform(24, 88)*(1-abs(dx)/65)
                pine(p, a+dx-t*speed*.71, y-30, h, rng.choice(["0c4345", "165c52"]))
        p.rect("5d921e", 0, y-31, 640, 27)
        p.rect("eabc50", 0, y-24, 640, 27)
    else:
        # Bridge piers, each flaring where it meets the deck.
        for i in range(13):
            x = i*182 - speed*1.15*t
            p.poly("0c1533", (x-80, y+21), (x+80, y+21), (x+34, y+36),
                   (x+14, y+50), (x+13, 360), (x-13, 360), (x-14, y+50), (x-34, y+36))
            p.poly("313466", (x-67, y+26), (x-43, y+27), (x-8, y+49),
                   (x-8, 360), (x-13, 360), (x-14, y+50), (x-34, y+36))
    if scene != "mesa":
        wood = "0e1632" if scene == "moonrise" else "473533"
        for i in range(34):
            x = i*57 - speed*.81*t
            p.rect(wood, x, y-36, 5, 26)
            p.rect("fba94a", x, y-36, 5, 3)
        p.rect(wood, 0, y-32, 640, 4)
        p.rect(wood, 0, y-24, 640, 2)


def road(p, scene, y, speed):
    night = scene == "moonrise"
    p.rect("0c1533" if night else "432e34", 0, y-15, 640, 38)
    p.rect("1c2248" if night else "594049", 0, y-12, 640, 24)
    p.rect("475587" if night else "ffda84", 0, y-12, 640, 1.5)
    for i in range(26):
        x = 96*i - 1.067*speed*p.t
        p.rect("d28155" if night else "fff5c7", x, y+8, 56, 2)
    if night:
        p.rect("585582", 0, y+12, 640, 2)


def verge(p, scene, y, speed):
    if scene == "moonrise":
        return
    warm = scene == "mesa"
    ink = "472339" if warm else "093740"
    p.rect("ef7e32" if warm else "9ca938", 0, y+13, 640, 80)
    rng = Random(223)
    for i in range(100):
        x = rng.uniform(0, 2200) - speed*1.24*p.t
        p.rect("ffd867", x, y+rng.uniform(13, 24), rng.uniform(7, 85), 2)
    for i in range(58):
        x = 50*i - speed*1.44*p.t
        v = y+rng.uniform(30, 58)
        h = rng.uniform(13, 36)
        p.shape(ink, x, v, h, [(-3, 3), (-2, .3), (-.8, -.32), (.25, -.51),
                               (1, 0), (3, .4), (3, 3)])
        if i % 4 == 0:
            for j in range(-3, 4):
                p.shape(ink, x, v, h, [(-.22, 0), (.55*j, -1.95+.43*abs(j)), (.22, 0)])
    for i in range(23):
        x = 124*i - speed*1.25*p.t
        p.rect(ink, x, y-6, 6, 34, 1)
        p.rect("ffdfa7", x, y-4, 6, 6)


def frame(scene, t):
    backdrop, top, bottom, y, speed, scale, start, end = SCENES[scene]
    p = Canvas(t, top, bottom)
    backdrop(p)
    shoulder(p, scene, speed, y)
    road(p, scene, y, speed)
    # A smooth overtake, with nonzero velocity throughout the take.
    u = t/7
    offset = (end-start)*(.65*u + .35*u*u*(3-2*u))
    camper(p, start+offset, y, scale, speed*t+offset, scene == "moonrise")
    verge(p, scene, y, speed)
    return p.image.resize((WIDTH, HEIGHT), Image.Resampling.LANCZOS)
