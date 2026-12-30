// Sürükleyip bırakma: şarkılar soldaki listelere, Beğenilenler'e ya da sıraya; listeler klasörlere.
// Tarayıcının kendi sürükle-bırakı kullanılmaz: Windows'ta uygulama penceresine dosya bırakma açıkken
// (kasetler için gerekli) sayfa içi "drop" olayları gelmez. Fare hareketi burada izlenir.
//
// Bırakılabilen yerler `data-drop` taşır: "pl:<id>", "liked", "queue", "folder:<id>", "nofolder", "row:<n>".
import { folderOf, moveToFolder } from "./folders";
import { isKasetUri } from "./kasetLikes";
import { library } from "./library";
import { addToSpotifyQueue, setLiked } from "./player";
import { addToList } from "./playlistAdd";

export interface DragItem {
  kind: "songs" | "list";
  /** Fareyle birlikte gelen yazı */
  label: string;
  /** songs */
  uris?: string[];
  /** list: çalma listesinin kimliği */
  id?: string;
  /** Aynı listede yer değiştirme: `from` satırı `list` içindeki başka satıra bırakılınca */
  move?: { list: HTMLElement; from: number; to: (from: number, to: number) => void };
}

const START = 6;
const EDGE = 44;

function accepts(it: DragItem, el: HTMLElement): boolean {
  const d = el.dataset.drop ?? "";
  if (d.startsWith("row:")) return !!it.move?.list.contains(el) && Number(d.slice(4)) !== it.move.from;
  if (it.kind === "list") return (d.startsWith("folder:") && d.slice(7) !== folderOf(it.id!)?.id) || (d === "nofolder" && !!folderOf(it.id!));
  // Kaset yalnız Beğenilenler'e bırakılabilir: Spotify listesine ve sırasına giremez
  if (it.uris?.some(isKasetUri)) return d === "liked";
  return !!it.uris?.length && (d.startsWith("pl:") || d === "liked" || d === "queue");
}

function drop(it: DragItem, el: HTMLElement) {
  const d = el.dataset.drop!;
  if (d.startsWith("row:")) return it.move!.to(it.move!.from, Number(d.slice(4)));
  if (it.kind === "list") return moveToFolder(it.id!, d.startsWith("folder:") ? d.slice(7) : null);
  if (d === "liked") return void setLiked(it.uris!, true);
  if (d === "queue") return void addToSpotifyQueue(it.uris!);
  const p = library.get().playlists.find((x) => x.id === d.slice(3));
  if (p) void addToList(p.id, p.name, it.uris!);
}

const scroller = (el: Element | null): HTMLElement | null => {
  for (let x = el as HTMLElement | null; x; x = x.parentElement) if (x.scrollHeight > x.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(x).overflowY)) return x;
  return null;
};

/** `onPointerDown`dan çağrılır. Fare biraz oynayınca sürükleme başlar; oynamazsa normal tıklama olur. */
export function dragStart(e: PointerEvent, item: () => DragItem | null) {
  if (e.button !== 0 || e.pointerType === "touch") return;
  const src = e.currentTarget as HTMLElement;
  const inner = (e.target as HTMLElement).closest("button, a, input, select");
  if (inner && inner !== src) return;
  let it: DragItem | null = null;
  let ghost: HTMLElement | null = null;
  let over: HTMLElement | null = null;
  let x = e.clientX;
  let y = e.clientY;
  let raf = 0;
  const [x0, y0] = [x, y];

  const mark = (el: HTMLElement | null) => {
    if (el === over) return;
    over?.classList.remove("drop-on");
    over = el;
    over?.classList.add("drop-on");
    ghost?.classList.toggle("ok", !!over);
  };
  const look = () => {
    // En içteki yer uymuyorsa dıştakine bakılır (liste, klasör dışındaki boşluğa bırakılabilsin)
    let el = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-drop]") ?? null;
    const home = it!.kind === "list" ? folderOf(it!.id!) : undefined;
    // Kendi klasörünün içine bırakılan liste yerinde kalır (klasörden çıkmış sayılmaz)
    while (el && !accepts(it!, el)) el = home && el.dataset.drop === `folder:${home.id}` ? null : el.parentElement?.closest<HTMLElement>("[data-drop]") ?? null;
    mark(el);
  };
  // Uzun listede kenara yaklaşınca kaydır
  const tick = () => {
    const s = scroller(document.elementFromPoint(x, y));
    if (s) {
      const r = s.getBoundingClientRect();
      const dy = y < r.top + EDGE ? -10 : y > r.bottom - EDGE ? 10 : 0;
      if (dy) {
        s.scrollTop += dy;
        look();
      }
    }
    raf = requestAnimationFrame(tick);
  };
  const move = (ev: PointerEvent) => {
    x = ev.clientX;
    y = ev.clientY;
    if (!it) {
      if (Math.hypot(x - x0, y - y0) < START) return;
      it = item();
      if (!it) return end();
      ghost = document.createElement("div");
      ghost.className = "dnd-ghost";
      ghost.textContent = it.label;
      document.body.append(ghost);
      document.body.classList.add("dnd");
      getSelection()?.removeAllRanges();
      raf = requestAnimationFrame(tick);
    }
    ghost!.style.transform = `translate(${Math.min(x + 14, innerWidth - ghost!.offsetWidth - 6)}px, ${Math.min(y + 12, innerHeight - 40)}px)`;
    look();
  };
  const up = () => {
    const target = over;
    const got = it;
    end();
    if (!got) return;
    // Bıraktıktan sonra gelen tıklama satırı seçmesin ya da sayfa açmasın
    const eat = (ev: Event) => (ev.stopPropagation(), ev.preventDefault());
    window.addEventListener("click", eat, { capture: true, once: true });
    setTimeout(() => window.removeEventListener("click", eat, { capture: true }), 0);
    if (target) drop(got, target);
  };
  const key = (ev: KeyboardEvent) => {
    if (ev.key !== "Escape" || !it) return;
    ev.stopPropagation();
    ev.preventDefault();
    end();
  };
  function end() {
    mark(null);
    cancelAnimationFrame(raf);
    ghost?.remove();
    ghost = null;
    it = null;
    document.body.classList.remove("dnd");
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", end);
    window.removeEventListener("blur", end);
    window.removeEventListener("keydown", key, true);
  }
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", end);
  window.addEventListener("blur", end);
  window.addEventListener("keydown", key, true);
}
