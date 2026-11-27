# Naphian piksel tema görselleri (Pillow ile). Bütün çizimler bu dosyada ve
# scripts/pixgen.py içinde tanımlı desenlerden üretilir; başka bir yerden alınmış
# görsel yoktur.
#
#   python3 scripts/pixart.py            -> src/assets/pixel/*.png
#
# Üretilenler (tema başına, 1 birim = 1 PNG pikseli, CSS'te 2 kat büyütülür):
#   <t>-frame.png    kenarlık döşemesi 48x48 (köşe 8, kenar 32x8), gölgeli ve dış hatlı
#   <t>-frame-s.png  küçük kutular için ince kenarlık 12x12 (köşe 4)
#   <t>-orn-a.png    köşe süsü 24x24 (dış hatlı)
#   <t>-orn-b.png    köşe süsü 24x24
#   <t>-banner.png   sayfa üstü manzara 240x72, yatayda kesintisiz tekrar eder
#   <t>-div.png      başlık altı süs şeridi 32x6
#   <t>-bg.png       arka plan dokusu 32x32
#   <t>-fx.png       hareketli parçacıklar 64x64
import math
import os
import random
import sys

from PIL import Image

sys.path.insert(0, os.path.dirname(__file__))
import pixgen  # noqa: E402

OUT = sys.argv[1] if len(sys.argv) > 1 else "src/assets/pixel"
os.makedirs(OUT, exist_ok=True)


def hex2rgba(c):
    c = c.lstrip("#")
    if len(c) == 6:
        c += "ff"
    return tuple(int(c[i : i + 2], 16) for i in (0, 2, 4, 6))


def grid_to_img(g):
    im = Image.new("RGBA", (g.w, g.h), (0, 0, 0, 0))
    px = im.load()
    for y in range(g.h):
        for x in range(g.w):
            if g.p[y][x]:
                px[x, y] = hex2rgba(g.p[y][x])
    return im


def shade(c, k):
    r, g, b, a = c
    if k > 0:
        return (min(255, int(r + (255 - r) * k)), min(255, int(g + (255 - g) * k)), min(255, int(b + (255 - b) * k)), a)
    k = -k
    return (int(r * (1 - k)), int(g * (1 - k)), int(b * (1 - k)), a)


def outline(im, color=(10, 8, 14, 255), light=True):
    """Dolu piksellerin çevresine koyu dış hat, üst-sol kenarlara hafif ışık."""
    w, h = im.size
    src = im.load()
    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    dst = out.load()
    for y in range(h):
        for x in range(w):
            if src[x, y][3]:
                c = src[x, y]
                if light and ((y > 0 and not src[x, y - 1][3]) or (x > 0 and not src[x - 1, y][3])):
                    c = shade(c, 0.22)
                elif (y < h - 1 and not src[x, y + 1][3]) or (x < w - 1 and not src[x + 1, y][3]):
                    c = shade(c, -0.25)
                dst[x, y] = c
            else:
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    xx, yy = x + dx, y + dy
                    if 0 <= xx < w and 0 <= yy < h and src[xx, yy][3] and src[xx, yy][3] > 200:
                        dst[x, y] = color
                        break
    return out


def pad(im, w, h):
    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    out.paste(im, ((w - im.width) // 2, (h - im.height) // 2))
    return out


def dither_band(px, x, y, a, b, t):
    """t: 0..1 arası geçiş, 4x4 Bayer düzeniyle iki renk arasında."""
    bayer = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]
    px[x, y] = b if t * 16 > bayer[y % 4][x % 4] else a


def sky(px, W, H, stops):
    """stops: [(y_oranı, renk)] dikey degrade, dither ile."""
    for y in range(H):
        f = y / (H - 1)
        for i in range(len(stops) - 1):
            if stops[i][0] <= f <= stops[i + 1][0]:
                t = (f - stops[i][0]) / max(1e-6, stops[i + 1][0] - stops[i][0])
                a, b = hex2rgba(stops[i][1]), hex2rgba(stops[i + 1][1])
                for x in range(W):
                    dither_band(px, x, y, a, b, t)
                break


def ridge(W, base, amps, seed):
    """Yatayda W ile periyodik dağ/tepe hattı."""
    r = random.Random(seed)
    ph = [r.random() * 6.28 for _ in amps]
    return [int(base + sum(a * math.sin(2 * math.pi * (k + 1) * x / W + p) for k, (a, p) in enumerate(zip(amps, ph)))) for x in range(W)]


def fill_below(px, W, H, line, col, col2=None, rnd=None, speck=0.0):
    c = hex2rgba(col)
    c2 = hex2rgba(col2) if col2 else c
    for x in range(W):
        for y in range(max(0, line[x]), H):
            px[x, y] = c2 if (rnd and rnd.random() < speck) else c
        if 0 <= line[x] < H:
            px[x, line[x]] = shade(c, 0.18)


# ------------------------------------------------------------- manzaralar
def banner_bahce(W=240, H=72):
    im = Image.new("RGBA", (W, H))
    px = im.load()
    r = random.Random(1)
    sky(px, W, H, [(0, "#0b1e24"), (0.45, "#12352d"), (1, "#1a4a2c")])
    for _ in range(26):
        x, y = r.randrange(W), r.randrange(int(H * 0.4))
        px[x, y] = hex2rgba("#cfe8c0")
    # ay
    for y in range(6, 16):
        for x in range(200, 212):
            if (x - 205.5) ** 2 + (y - 10.5) ** 2 < 25:
                px[x, y] = hex2rgba("#f6f2d0" if (x - 207) ** 2 + (y - 9) ** 2 > 9 else "#fffbe6")
    fill_below(px, W, H, ridge(W, 40, [5, 3, 1.5], 2), "#1d4a2a", "#1a4426", r, 0.1)
    fill_below(px, W, H, ridge(W, 52, [4, 2, 1], 3), "#2a6a2e", "#256128", r, 0.15)
    near = ridge(W, 62, [3, 1.5], 4)
    fill_below(px, W, H, near, "#3f8f3a", "#367d33", r, 0.2)
    # çiçek tarlası
    cols = ["#ff6fae", "#ffd23f", "#f6f2e8", "#8fa8ff", "#ff9a3c"]
    for x in range(0, W, 3):
        y = near[x] + r.randint(1, 8)
        if y < H:
            c = hex2rgba(r.choice(cols))
            px[x, y] = c
            if y + 1 < H:
                px[x, y + 1] = hex2rgba("#2a6a2e")
    # çit
    for x in range(0, W):
        y = near[x] - 3
        if x % 8 in (0, 1):
            for yy in range(y - 5, y + 1):
                if 0 <= yy < H:
                    px[x, yy] = hex2rgba("#8a5a3a" if x % 8 == 0 else "#6a4028")
        if 0 <= y - 4 < H:
            px[x, y - 4] = hex2rgba("#a06a44")
        if 0 <= y - 1 < H:
            px[x, y - 1] = hex2rgba("#a06a44")
    return im


def banner_kis(W=240, H=72):
    im = Image.new("RGBA", (W, H))
    px = im.load()
    r = random.Random(2)
    sky(px, W, H, [(0, "#050c1c"), (0.5, "#10264a"), (1, "#1c3d66")])
    for _ in range(40):
        x, y = r.randrange(W), r.randrange(int(H * 0.5))
        px[x, y] = hex2rgba(r.choice(["#ffffff", "#bfe6ff", "#8fb2cf"]))
    # kuzey ışığı
    for x in range(W):
        y0 = int(14 + 5 * math.sin(2 * math.pi * x / W * 2) + 3 * math.sin(2 * math.pi * x / W * 5))
        for k in range(6):
            if r.random() < 0.6 - k * 0.09:
                px[x, y0 + k] = hex2rgba(["#6dffc0", "#4ad8b0", "#3ab0a0", "#2a8090", "#205a78", "#18406a"][k])
    # dağlar (karlı tepe)
    m = [0] * W
    peaks = [(20, 26), (70, 20), (120, 30), (170, 22), (215, 27)]
    for x in range(W):
        best = H
        for px0, ph in peaks:
            for off in (-W, 0, W):
                d = abs(x - (px0 + off))
                best = min(best, ph + d * 0.75)
        m[x] = int(best)
    for x in range(W):
        for y in range(m[x], H):
            snow = y < m[x] + 4 + (x * 7 % 3)
            px[x, y] = hex2rgba("#eaf6ff" if snow else ("#2b5d8f" if (x + y) % 5 else "#245080"))
    # çamlar
    ground = ridge(W, 60, [2, 1], 5)
    for tx in range(4, W, 13):
        h = r.randint(10, 16)
        base = ground[tx]
        for k in range(h):
            half = (k * 4) // h + (k % 3 == 0)
            y = base - h + k
            for dx in range(-half, half + 1):
                xx = (tx + dx) % W
                c = "#1f5a36" if dx < 0 else "#2f7a4a"
                if k % 3 == 0 and abs(dx) == half:
                    c = "#eaf6ff"
                px[xx, y] = hex2rgba(c)
        px[tx % W, base] = hex2rgba("#5a3a22")
    fill_below(px, W, H, ground, "#eaf6ff", "#cfe8ff", r, 0.25)
    return im


def banner_atari(W=240, H=72):
    im = Image.new("RGBA", (W, H))
    px = im.load()
    r = random.Random(3)
    horizon = 44
    sky(px, W, horizon, [(0, "#08041a"), (0.55, "#2a0d4e"), (1, "#7a1a6a")])
    for _ in range(30):
        x, y = r.randrange(W), r.randrange(horizon - 14)
        px[x, y] = hex2rgba(r.choice(["#ffffff", "#39e6ff", "#ff3fa4"]))
    # çizgili güneş (her 120 pikselde bir, kesintisiz)
    for cx in (60, 180):
        for y in range(horizon - 22, horizon):
            for x in range(cx - 18, cx + 18):
                if (x - cx) ** 2 + (y - horizon + 2) ** 2 < 18 * 18:
                    band = (horizon - y)
                    if band < 12 and band % 3 == 0:
                        continue
                    t = (y - (horizon - 22)) / 22
                    px[x % W, y] = hex2rgba("#ffe14d" if t < 0.4 else ("#ff9a3c" if t < 0.7 else "#ff3fa4"))
    # şehir silueti, ışıklı pencereler
    x = 0
    while x < W:
        bw, bh = r.randint(6, 14), r.randint(8, 24)
        for xx in range(x, min(W, x + bw)):
            for y in range(horizon - bh, horizon):
                px[xx, y] = hex2rgba("#140a2e")
        for wy in range(horizon - bh + 2, horizon - 1, 3):
            for wx in range(x + 1, min(W, x + bw) - 1, 2):
                if r.random() < 0.35:
                    px[wx, wy] = hex2rgba(r.choice(["#ffe14d", "#39e6ff", "#ff3fa4"]))
        x += bw + r.randint(0, 3)
    # neon ızgara zemin
    for y in range(horizon, H):
        for x in range(W):
            px[x, y] = hex2rgba("#12062a")
    yy, step = horizon, 1
    while yy < H:
        for x in range(W):
            px[x, yy] = hex2rgba("#ff3fa4")
        yy += step
        step += 1
    for k in range(-24, 25):
        for y in range(horizon, H):
            x = int(W / 2 + k * 10 * (1 + (y - horizon) * 0.18))
            if 0 <= x < W:
                px[x, y] = hex2rgba("#39e6ff")
    for x in range(W):
        px[x, horizon] = hex2rgba("#ffe14d")
    return im


def banner_kumsal(W=240, H=72):
    im = Image.new("RGBA", (W, H))
    px = im.load()
    r = random.Random(4)
    horizon = 40
    sky(px, W, horizon, [(0, "#2a1040"), (0.5, "#a03a6a"), (0.85, "#ff7a59"), (1, "#ffb85c")])
    # güneş
    for cx in (90, 210):
        for y in range(horizon - 16, horizon):
            for x in range(cx - 16, cx + 16):
                if (x - cx) ** 2 + (y - horizon) ** 2 < 16 * 16:
                    px[x % W, y] = hex2rgba("#ffd36b" if y < horizon - 6 or (horizon - y) % 3 else "#ff9a3c")
    # bulutlar
    for _ in range(5):
        cx, cy = r.randrange(W), r.randrange(6, 20)
        for k in range(r.randint(10, 18)):
            px[(cx + k) % W, cy] = hex2rgba("#ff9ab0")
            if 2 < k < 12:
                px[(cx + k) % W, cy - 1] = hex2rgba("#ffc0c8")
    # deniz ve ışıltılar
    for y in range(horizon, 58):
        for x in range(W):
            t = (y - horizon) / 18
            px[x, y] = hex2rgba("#1a6a80" if t < 0.3 else ("#0f5a6e" if t < 0.7 else "#0a4a5a"))
        for x in range(W):
            if r.random() < 0.06:
                px[x, y] = hex2rgba(r.choice(["#ffd36b", "#ff9a3c", "#5fe0d2"]))
    # kıyı köpüğü + kum
    shore = ridge(W, 59, [2, 1], 6)
    for x in range(W):
        for y in range(shore[x], H):
            px[x, y] = hex2rgba("#f2c27b" if (x * 3 + y) % 7 else "#d9a35c")
        px[x, shore[x] - 1] = hex2rgba("#fff4e0")
    # palmiyeler
    for tx in (30, 150):
        base = shore[tx] + 4
        for k in range(26):
            x = tx + int(3 * math.sin(k / 9))
            px[x % W, base - k] = hex2rgba("#4a2a2a" if k % 3 else "#3a1f20")
            px[(x + 1) % W, base - k] = hex2rgba("#5a3430")
        top = base - 26
        for ang in range(0, 360, 40):
            a = math.radians(ang)
            for d in range(1, 12):
                xx = int(tx + 3 * math.sin(26 / 9) + math.cos(a) * d)
                yy = int(top + math.sin(a) * d * 0.55 + (d * d) / 18)
                if 0 <= yy < H:
                    px[xx % W, yy] = hex2rgba("#2a6a2e" if d % 3 else "#1f5a26")
    return im


BANNERS = {"bahce": banner_bahce, "kis": banner_kis, "atari": banner_atari, "kumsal": banner_kumsal}

DIV = {
    "bahce": ["..p...........y.........w.......", ".pyp...l.....yYy...l...wyw...l..", "lgplgllglgllgylglgllgglwglgllgll", "ggdggddggdggddgdggddggdggddggdgg", "..d.....d.....d......d.....d....", "................................"],
    "kis": ["wwwwwwwwwwwwwwwwwwwwwwwwwwwwwwww", "swsswsswsswsswsswsswsswsswsswssw", "iiiiiiiiiiiiiiiiiiiiiiiiiiiiiiii", ".i..b...i..i...b..i...i..b...i..", ".b......b......b......b......b..", "................................"],
    "atari": ["kkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkk", "fyfffmfffcfffgfffyfffmfffcfffgff", "kkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkk", "cccccccccccccccccccccccccccccccc", "................................", "................................"],
    "kumsal": ["..tt......tt......tt......tt....", ".twwt....twwt....twwt....twwt...", "twddwttttwddwttttwddwttttwddwttt", "ddddddddddddddddddddddddddddddddd"[:32], "s.s.p.s.s.s.o.s.s.s.w.s.s.s.p.s.", "................................"],
}
DIVPAL = {
    "bahce": {"p": "#ff6fae", "y": "#ffd23f", "Y": "#f0a020", "w": "#f6f2e8", "l": "#6cc04a", "g": "#3f8f3a", "d": "#1d4a22"},
    "kis": {"w": "#ffffff", "s": "#dcefff", "i": "#a9dcff", "b": "#5aa7e0"},
    "atari": {"k": "#120830", "f": "#3b1d6e", "y": "#ffe14d", "m": "#ff3fa4", "c": "#39e6ff", "g": "#6dff7a"},
    "kumsal": {"t": "#2ec4b6", "w": "#fff4e0", "d": "#0f6e7a", "s": "#f2c27b", "p": "#ffb3c7", "o": "#ff7a59"},
}


def small_frame(edge_img):
    """Büyük kenarlığın orta şeridinden ince (4 birim) bir kenarlık üretir."""
    W = 12
    im = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    strip = edge_img.crop((8, 0, 12, 8)).resize((4, 4), Image.NEAREST)
    top = Image.new("RGBA", (4, 4))
    top.paste(strip)
    for i in range(3):
        im.paste(top, (i * 4, 0))
        im.paste(top.transpose(Image.FLIP_TOP_BOTTOM), (i * 4, 8))
        im.paste(top.rotate(90, expand=True), (0, i * 4))
        im.paste(top.rotate(-90, expand=True), (8, i * 4))
    corner = edge_img.crop((0, 0, 8, 8)).resize((4, 4), Image.NEAREST)
    im.paste(corner, (0, 0))
    im.paste(corner.transpose(Image.FLIP_LEFT_RIGHT), (8, 0))
    im.paste(corner.transpose(Image.FLIP_TOP_BOTTOM), (0, 8))
    im.paste(corner.transpose(Image.ROTATE_180), (8, 8))
    return im


for name, fn in pixgen.THEMES.items():
    fr, oa, ob, bg, fx = fn()
    frame = grid_to_img(fr)
    # kenarlığa hafif derinlik: dolu piksellerin altına gölge
    frame = outline(frame, color=(0, 0, 0, 90))
    frame.save(os.path.join(OUT, f"{name}-frame.png"))
    small_frame(frame).save(os.path.join(OUT, f"{name}-frame-s.png"))
    outline(pad(grid_to_img(oa), 24, 24)).save(os.path.join(OUT, f"{name}-orn-a.png"))
    outline(pad(grid_to_img(ob), 24, 24)).save(os.path.join(OUT, f"{name}-orn-b.png"))
    grid_to_img(bg).save(os.path.join(OUT, f"{name}-bg.png"))
    grid_to_img(fx).save(os.path.join(OUT, f"{name}-fx.png"))
    BANNERS[name]().save(os.path.join(OUT, f"{name}-banner.png"))
    d = pixgen.G(32, 6)
    d.sprite(0, 0, DIV[name], DIVPAL[name])
    outline(grid_to_img(d), color=(0, 0, 0, 120), light=False).save(os.path.join(OUT, f"{name}-div.png"))
print("ok")
