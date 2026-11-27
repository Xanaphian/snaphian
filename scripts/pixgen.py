# Naphian piksel tema çizimleri. Hepsi bu dosyada elle tanımlanmış piksel desenlerinden
# üretilir (başka bir uygulamadan alınmış görsel yok).
#
#   python3 scripts/pixgen.py src/assets/pixel
#
# Her tema için:
#   <t>-frame.svg  kenarlık döşemesi: 48x48 birim, köşe 8, kenar parçası 32x8 (border-image)
#   <t>-orn-a.svg  sol üst köşe süsü 16x16
#   <t>-orn-b.svg  sağ alt köşe süsü 16x16
#   <t>-bg.svg     arka plan dokusu 32x32
#   <t>-fx.svg     hareketli parçacık katmanı 64x64 (kar, ateş böceği, yıldız, ışıltı)
# Bir birim = 2 CSS pikseli.
import os
import random
import sys

OUT = sys.argv[1] if len(sys.argv) > 1 and __name__ == "__main__" else "src/assets/pixel"


class G:
    def __init__(s, w, h):
        s.w, s.h = w, h
        s.p = [[None] * w for _ in range(h)]

    def set(s, x, y, c):
        if 0 <= x < s.w and 0 <= y < s.h and c:
            s.p[y][x] = c

    def get(s, x, y):
        return s.p[y][x] if 0 <= x < s.w and 0 <= y < s.h else None

    def sprite(s, x0, y0, rows, pal):
        for y, row in enumerate(rows):
            for x, ch in enumerate(row):
                if ch != ".":
                    s.set(x0 + x, y0 + y, pal[ch])

    def rect(s, x0, y0, w, h, c):
        for y in range(y0, y0 + h):
            for x in range(x0, x0 + w):
                s.set(x, y, c)

    def svg(s, scale=2):
        out = []
        for y in range(s.h):
            x = 0
            while x < s.w:
                c = s.p[y][x]
                if c is None:
                    x += 1
                    continue
                x1 = x
                while x1 < s.w and s.p[y][x1] == c:
                    x1 += 1
                out.append(f'<rect x="{x}" y="{y}" width="{x1 - x}" height="1" fill="{c}"/>')
                x = x1
        return (
            f'<svg xmlns="http://www.w3.org/2000/svg" width="{s.w * scale}" height="{s.h * scale}" '
            f'viewBox="0 0 {s.w} {s.h}" shape-rendering="crispEdges">{"".join(out)}</svg>'
        )


def rot_cw(g):
    n = G(g.h, g.w)
    for y in range(g.h):
        for x in range(g.w):
            n.p[x][g.h - 1 - y] = g.p[y][x]
    return n


def flip_v(g):
    n = G(g.w, g.h)
    n.p = [row[:] for row in g.p[::-1]]
    return n


def flip_h(g):
    n = G(g.w, g.h)
    n.p = [row[::-1] for row in g.p]
    return n


def paste(dst, src, x0, y0):
    for y in range(src.h):
        for x in range(src.w):
            if src.p[y][x]:
                dst.set(x0 + x, y0 + y, src.p[y][x])


def frame(edge, corner):
    """edge: 32x8 üst kenar (satır 0 dışarısı). corner: 8x8 sol üst köşe."""
    t = G(48, 48)
    paste(t, edge, 8, 0)
    paste(t, flip_v(edge), 8, 40)
    left = G(8, 32)  # sol kenar: x=0 dışarısı
    for y in range(32):
        for x in range(8):
            left.p[y][x] = edge.p[x][y]
    paste(t, left, 0, 8)
    paste(t, flip_h(left), 40, 8)
    paste(t, corner, 0, 0)
    paste(t, flip_h(corner), 40, 0)
    paste(t, flip_v(corner), 0, 40)
    paste(t, flip_h(flip_v(corner)), 40, 40)
    return t


def save(name, g, scale=2):
    with open(os.path.join(OUT, name), "w") as f:
        f.write(g.svg(scale))


# ------------------------------------------------------------------ BAHÇE
def bahce():
    r = random.Random(7)
    D1, D2, M, L, H = "#1d4a22", "#2a6a2e", "#3f8f3a", "#6cc04a", "#9be36b"
    pal = {"p": "#ff6fae", "P": "#d93b84", "y": "#ffd23f", "Y": "#f0a020", "w": "#f6f2e8", "W": "#cfc8b4",
           "b": "#8fa8ff", "B": "#5a6fe0", "o": "#ff9a3c", "g": M, "l": L, "d": D2, "h": H, "k": "#1a1a1a", "r": "#e8453c"}
    daisy = [".w.", "wyw", ".w."]
    rose = [".pp.", "pPpp", "ppPp", ".pp."]
    tulip = ["y.y", "yYy", "yyy"]
    bell = [".b.", "bBb", "b.b"]
    bud = ["o"]

    e = G(32, 8)
    # yaprak tabanı: dalgalı sarmaşık
    for x in range(32):
        base = 4 + (1 if (x // 4) % 2 else 0)
        e.set(x, base, D2)
        e.set(x, base + 1, D1)
        if r.random() < 0.55:
            e.set(x, base - 1, M)
        if r.random() < 0.35:
            e.set(x, base + 2, D1)
    # yaprak kümeleri
    for x in range(1, 32, 5):
        xx = x + r.randint(-1, 1)
        e.sprite(xx, 2, [".l.", "lhl", "gl."][: 3], pal)
    # çiçekler
    spots = [(1, 0, daisy), (8, 0, rose), (15, 1, tulip), (21, 0, bell), (27, 0, daisy)]
    for x, y, spr in spots:
        e.sprite(x, y, spr, pal)
    for x in (5, 13, 19, 25, 31):
        e.set(x, 1 + r.randint(0, 2), pal["o"] if r.random() < 0.5 else pal["w"])

    c = G(8, 8)
    c.rect(0, 0, 8, 8, None)
    c.sprite(0, 0, [
        "..dd....",
        ".dgldd..",
        "dglhlgd.",
        "dlh.wwd.",
        ".dlwywwd",
        ".dgwwwld",
        "..dgwgd.",
        "...dd...",
    ], pal)

    oa = G(16, 16)  # büyük çiçek demeti + arı
    oa.sprite(0, 0, [
        "....pp..........",
        "...pPpp...ww....",
        "...ppPp..wyyw...",
        "....pp...wyyw...",
        "..l..l....ww..k.",
        ".lhl.dl..l..kyk.",
        "..lddgl.lhl.yky.",
        "....dgdldl...k..",
        "..yy.dggd.......",
        ".yYyy.dgd..bb...",
        "..yy..dgd.bBbb..",
        "...l.ddgd..bb...",
        "..lhldgd....l...",
        "...ldgdd...lhl..",
        "....dgd.....l...",
        ".....d..........",
    ], pal)
    ob = G(16, 16)  # salyangozlu sarmaşık
    ob.sprite(0, 0, [
        "................",
        "...........ww...",
        "..........wyyw..",
        "...........ww...",
        "............l...",
        "..pp.......lhl..",
        ".pPpp.......l...",
        "..pp....dd..d...",
        "...l...dgld.d...",
        "..lhl.dg..gdd...",
        "...ldgl.oo.gd...",
        "....dg.oYYo.d...",
        "...dgl.oYoo.d...",
        "..dgdl..oo..dd..",
        ".dgd..ddddddd...",
        "dgd.............",
    ], pal)

    bg = G(32, 32)  # koyu çimen dokusu
    for _ in range(46):
        x, y = r.randrange(32), r.randrange(32)
        bg.set(x, y, "#13301a")
        if r.random() < 0.4:
            bg.set(x, y - 1, "#173a1f")
    for _ in range(6):
        x, y = r.randrange(32), r.randrange(32)
        bg.set(x, y, "#1f4a26")

    fx = G(64, 64)  # ateş böcekleri
    for _ in range(9):
        x, y = r.randrange(1, 63), r.randrange(1, 63)
        fx.set(x, y, "#f4ff8a")
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            fx.set(x + dx, y + dy, "#b8e04a")
    for _ in range(5):  # uçuşan yapraklar
        x, y = r.randrange(64), r.randrange(64)
        fx.set(x, y, "#ff9cc6")
        fx.set(x + 1, y, "#ff6fae")
    return frame(e, c), oa, ob, bg, fx


# ------------------------------------------------------------------ KIŞ
def kis():
    r = random.Random(11)
    W, S, I, B, D = "#ffffff", "#dcefff", "#a9dcff", "#5aa7e0", "#2b5d8f"
    pal = {"w": W, "s": S, "i": I, "b": B, "d": D, "g": "#2f7a4a", "G": "#1f5a36", "t": "#7a4a2a", "y": "#ffe27a", "r": "#e8453c"}

    e = G(32, 8)
    # kar örtüsü: düzensiz üst kenar
    for x in range(32):
        top = r.choice([0, 0, 1])
        for y in range(top, 3):
            e.set(x, y, W if y < 2 else S)
        e.set(x, 3, I)
    # buz sarkıtları
    x = 0
    while x < 32:
        ln = r.choice([1, 2, 2, 3, 4, 3])
        for y in range(4, 4 + ln):
            e.set(x, y, I if y < 3 + ln else W)
        if ln >= 3:
            e.set(x, 4, B)
        x += r.choice([2, 3, 3, 4])
    # parıltılar
    for x in (6, 17, 27):
        e.set(x, 1, "#bfe6ff")

    c = G(8, 8)
    c.sprite(0, 0, [
        "wwwwwwww",
        "wwswwsww",
        "wsiwswsi",
        "wwi.isii",
        "wsi.w.i.",
        "wwiw.wb.",
        "wsi.w.i.",
        "wwbi.i..",
    ], pal)

    oa = G(16, 16)  # büyük kar tanesi
    oa.sprite(0, 0, [
        "................",
        ".......w........",
        "....w..w..w.....",
        ".....w.w.w......",
        "..w...wsw...w...",
        "...w..sis..w....",
        "....wwsisww.....",
        ".wwwssi.issswww.",
        "....wwsisww.....",
        "...w..sis..w....",
        "..w...wsw...w...",
        ".....w.w.w......",
        "....w..w..w.....",
        ".......w........",
        "................",
        "................",
    ], pal)
    ob = G(16, 16)  # karlı çam
    ob.sprite(0, 0, [
        ".......y........",
        "......yyy.......",
        ".......g........",
        "......wgg.......",
        ".....wwgGg......",
        "......gGg.......",
        ".....wwgGgg.....",
        "....wwgGgGgg....",
        ".....gGgGg......",
        "....wwwgGgGg....",
        "...wwgGgGgGgg...",
        "..wwgGgrgGgGgg..",
        "......ttt.......",
        "....wwtttwww....",
        "..wwwwwwwwwwwww.",
        "wwswwwwswwwwwsww",
    ], pal)

    bg = G(32, 32)  # buzlu cam dokusu
    for _ in range(30):
        x, y = r.randrange(32), r.randrange(32)
        bg.set(x, y, "#0f2440")
    for i in range(0, 32, 8):
        bg.set((i + 3) % 32, i, "#14304f")
        bg.set((i + 4) % 32, i + 1, "#14304f")

    fx = G(64, 64)  # kar taneleri
    for _ in range(14):
        x, y = r.randrange(1, 63), r.randrange(1, 63)
        if r.random() < 0.3:
            for dx, dy in ((0, 0), (1, 0), (-1, 0), (0, 1), (0, -1)):
                fx.set(x + dx, y + dy, W if (dx, dy) == (0, 0) else S)
        else:
            fx.set(x, y, W)
            if r.random() < 0.5:
                fx.set(x + 1, y, S)
    return frame(e, c), oa, ob, bg, fx


# ------------------------------------------------------------------ ATARİ
def atari():
    r = random.Random(3)
    K, F, F2 = "#120830", "#3b1d6e", "#5a2ea0"
    pal = {"k": K, "f": F, "F": F2, "y": "#ffe14d", "Y": "#d9a400", "m": "#ff3fa4", "M": "#b0186c", "c": "#39e6ff", "C": "#1a8fb0",
           "g": "#6dff7a", "w": "#ffffff", "r": "#ff4d3d", "o": "#ff9a3c", "n": "#8a8a9a", "N": "#4a4a5a"}
    e = G(32, 8)
    e.rect(0, 0, 32, 1, K)
    e.rect(0, 1, 32, 5, F)
    e.rect(0, 1, 32, 1, F2)
    # sıralı ampuller (renk sırasıyla)
    cols = ["#ffe14d", "#ff3fa4", "#39e6ff", "#6dff7a"]
    for i, x in enumerate(range(1, 32, 4)):
        col = cols[i % 4]
        e.set(x, 2, col)
        e.set(x + 1, 2, col)
        e.set(x, 3, col)
        e.set(x + 1, 3, "#ffffff")
        e.set(x, 4, "#00000055")
    e.rect(0, 6, 32, 1, "#39e6ff")
    e.rect(0, 7, 32, 1, "#1a8fb066")
    # perçinler
    for x in (3, 11, 19, 27):
        e.set(x, 5, "#8a7ab8")

    c = G(8, 8)
    c.sprite(0, 0, [
        "kkkkkkkk",
        "kFFFFFFF",
        "kFmmmmFf",
        "kFmyymFf",
        "kFmyymFf",
        "kFmmmmFf",
        "kFFffffc",
        "kfffffcC",
    ], pal)

    oa = G(16, 16)  # oyun kolu
    oa.sprite(0, 0, [
        "......mmm.......",
        ".....mmwmm......",
        ".....mmmmm......",
        "......mMm.......",
        ".......n........",
        ".......n........",
        ".......n........",
        "......NnN.......",
        "..ffffffffffff..",
        ".fFFFFFFFFFFFFf.",
        ".fFccFFFFyyFFFf.",
        ".fFCCFFFFYYFrrf.",
        ".fFFFFFFFFFFrrf.",
        ".fffffffffffffff",
        "..kkkkkkkkkkkk..",
        "................",
    ], pal)
    ob = G(16, 16)  # para yığını + yıldız
    ob.sprite(0, 0, [
        "..........y.....",
        ".........yyy....",
        "......yyyyyyyyy.",
        ".......yyyyyyy..",
        "........yyyyy...",
        ".......yyy.yyy..",
        ".......y.....y..",
        "................",
        "...yyyy.........",
        "..yYYYYy........",
        "..yyyyyy..yyyy..",
        "..yYYYYy.yYYYYy.",
        "..yyyyyy.yyyyyy.",
        "..yYYYYy.yYYYYy.",
        "..yyyyyy.yyyyyy.",
        "...YYYY...YYYY..",
    ], pal)

    bg = G(32, 32)  # tarama ızgarası
    for y in range(0, 32, 4):
        for x in range(32):
            bg.set(x, y, "#0e0626")
    for x in range(0, 32, 8):
        for y in range(32):
            bg.set(x, y, "#0e0626")

    fx = G(64, 64)  # parlayan yıldızlar
    for _ in range(16):
        x, y = r.randrange(1, 63), r.randrange(1, 63)
        col = r.choice(["#ffffff", "#39e6ff", "#ff3fa4", "#ffe14d"])
        fx.set(x, y, col)
        if r.random() < 0.3:
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                fx.set(x + dx, y + dy, col + "88")
    return frame(e, c), oa, ob, bg, fx


# ------------------------------------------------------------------ KUMSAL
def kumsal():
    r = random.Random(5)
    T, T2, D, W, S, S2 = "#2ec4b6", "#5fe0d2", "#0f6e7a", "#fff4e0", "#f2c27b", "#d9a35c"
    pal = {"t": T, "T": T2, "d": D, "w": W, "s": S, "S": S2, "o": "#ff7a59", "O": "#c94a30", "y": "#ffd36b", "p": "#ffb3c7",
           "P": "#e07a98", "k": "#3a1a10", "g": "#3f8f3a", "G": "#2a6a2e", "b": "#8a5a3a"}
    e = G(32, 8)
    # dalgalar: köpüklü kıvrımlar
    for x in range(32):
        ph = x % 8
        crest = [1, 0, 0, 1, 2, 2, 2, 1][ph]
        for y in range(crest, 4):
            e.set(x, y, T if y > crest else T2)
        if ph in (1, 2):
            e.set(x, crest, W)
        if ph == 3:
            e.set(x, crest, W)
            e.set(x, crest + 1, W)
        e.set(x, 4, D)
    # kum
    for x in range(32):
        e.set(x, 5, S)
        e.set(x, 6, S if r.random() < 0.7 else S2)
        if r.random() < 0.5:
            e.set(x, 7, S2)
    for x in (4, 13, 22, 29):
        e.set(x, 6, r.choice(["#ffb3c7", "#fff4e0", "#ff7a59"]))

    c = G(8, 8)
    c.sprite(0, 0, [
        "TTtttttd",
        "Twwttttd",
        "tw..pp.d",
        "tt.pPpp.",
        "tt.pPPp.",
        "td..pp..",
        "tdd.....",
        "ddd.....",
    ], pal)

    oa = G(16, 16)  # deniz yıldızı
    oa.sprite(0, 0, [
        "................",
        ".......o........",
        "......ooo.......",
        "......oyo.......",
        "......ooo.......",
        ".oooooOyOooooo..",
        "..ooyoOOOoyoo...",
        "...oooOyOooo....",
        "....ooOOOoo.....",
        "....ooo.ooo.....",
        "...ooy...yoo....",
        "...oo.....oo....",
        "..oo.......oo...",
        "................",
        "................",
        "................",
    ], pal)
    ob = G(16, 16)  # yengeç
    ob.sprite(0, 0, [
        "................",
        "..oo........oo..",
        ".o..o......o..o.",
        ".oo.o......o.oo.",
        "..oo........oo..",
        "...o..k..k..o...",
        "....o.k..k.o....",
        ".....oooooo.....",
        "...ooOooooOoo...",
        "..oOoooooooooO..",
        "..ooooooooooooo.",
        "...oOoooooooOo..",
        "..o.o.o..o.o.o..",
        ".o..o..o.o..o..o",
        "................",
        "................",
    ], pal)

    bg = G(32, 32)  # akşam kumu benekleri
    for _ in range(34):
        x, y = r.randrange(32), r.randrange(32)
        bg.set(x, y, "#2a1530")
    for _ in range(8):
        x, y = r.randrange(32), r.randrange(32)
        bg.set(x, y, "#3a1f3c")

    fx = G(64, 64)  # su ışıltısı
    for _ in range(12):
        x, y = r.randrange(1, 63), r.randrange(1, 63)
        fx.set(x, y, "#fff4e0")
        if r.random() < 0.4:
            fx.set(x + 1, y, "#ffd36b")
            fx.set(x - 1, y, "#ffd36b")
    return frame(e, c), oa, ob, bg, fx


THEMES = {"bahce": bahce, "kis": kis, "atari": atari, "kumsal": kumsal}

if __name__ == "__main__":
  for name, fn in THEMES.items():
    fr, oa, ob, bg, fx = fn()
    save(f"{name}-frame.svg", fr)
    save(f"{name}-orn-a.svg", oa)
    save(f"{name}-orn-b.svg", ob)
    save(f"{name}-bg.svg", bg)
    save(f"{name}-fx.svg", fx)
  print("ok")
