# Naphian piksel kenarlık döşemeleri (24x24 birim, köşe 6, kenar 12x6). Kendi çizimimiz.
import sys, os
OUT = sys.argv[1]
T = {
 "bahce": dict(
  pal={"P":"#ff6fae","Y":"#ffd23f","W":"#f6f2e8","G":"#3f8f3a","L":"#6cc04a","D":"#23502a","R":"#e8453c"},
  edge=["....D.......",
        "..PPD...W...",
        ".PYPGL.WYW.G",
        "GLPLGLGLWGLG",
        "LGLGGLLGLGGL",
        ".G.L..G..L.."],
  corner=[".WWW..",
          "WWYWWL",
          "WYYYWG",
          "WWYWWL",
          ".WWWLG",
          ".LGLGL"]),
 "atari": dict(
  pal={"F":"#3b1d6e","Y":"#ffe14d","M":"#ff3fa4","C":"#39e6ff","K":"#1a0b33"},
  edge=["KKKKKKKKKKKK",
        "FYFFFMFFFYFF",
        "FFFFFFFFFFFF",
        "CCCCCCCCCCCC",
        "............",
        "............"],
  corner=["KKKKKK",
          "KMMMMF",
          "KMYYMF",
          "KMYYMC",
          "KMMMMC",
          "KFFCC."]),
 "kis": dict(
  pal={"W":"#ffffff","I":"#bfe6ff","B":"#5aa7e0","D":"#2b5d8f"},
  edge=["WWWWWWWWWWWW",
        "IWWIIWWIIWWI",
        "BIIBBIIBBIIB",
        ".B..I..B..I.",
        ".I.....B....",
        "............"],
  corner=["WWWWWW",
          "WIWIWI",
          "WWDWWB",
          "WIWIW.",
          "WWBW..",
          "WI.I.."]),
 "kumsal": dict(
  pal={"T":"#2ec4b6","W":"#fff4e0","D":"#0f6e7a","O":"#ff7a59","S":"#f2c27b","Y":"#ffd36b"},
  edge=["TTTTTTTTTTTT",
        "TWWTTTTTWWTT",
        "WDDWTTTWDDWT",
        "DDDDWWWDDDDW",
        "D..DDDDD..DD",
        "............"],
  corner=["TTTTTT",
          "TTOTTW",
          "TOOOTD",
          "OOYOOD",
          "TOOODD",
          "TO.OD."]),
}
def rot(g):  # saat yönünde 90 derece
    h=len(g); w=len(g[0]); return ["".join(g[h-1-r][c] for r in range(h)) for c in range(w)]
def flipv(g): return g[::-1]
def fliph(g): return [r[::-1] for r in g]
for name,t in T.items():
    N=24; grid=[["."]*N for _ in range(N)]
    def put(g,x0,y0):
        for y,row in enumerate(g):
            for x,ch in enumerate(row): grid[y0+y][x0+x]=ch
    e=t["edge"]; c=t["corner"]
    put(e,6,0)                       # üst
    put(flipv(e),6,18)               # alt
    left=[ "".join(e[x][y] for x in range(6)) for y in range(12)]  # dışa bakan sol
    put(left,0,6); put(fliph(left),18,6)
    put(c,0,0); put(fliph(c),18,0); put(flipv(c),0,18); put(fliph(flipv(c)),18,18)
    rects=[]
    for y in range(N):
        for x in range(N):
            ch=grid[y][x]
            if ch!=".": rects.append(f'<rect x="{x}" y="{y}" width="1" height="1" fill="{t["pal"][ch]}"/>')
    svg=f'<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24" shape-rendering="crispEdges">{"".join(rects)}</svg>'
    open(os.path.join(OUT,name+".svg"),"w").write(svg)
print("ok")
