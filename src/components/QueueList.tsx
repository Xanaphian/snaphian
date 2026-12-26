// Sıra listesi: basılı tutup (ya da tutamaktan) sürükleyerek yer değiştirme,
// şarkı adından albüme, sanatçı adından sanatçıya gitme, sağ tık menüsü.
import { useEffect, useRef, useState } from "preact/hooks";
import { Cover } from "./common";
import { Icon } from "./Icon";
import { fmtTime } from "../lib/format";
import { useStore } from "../lib/store";
import { player, setLiked } from "../lib/player";
import { idFromUri, openLink } from "../lib/spotify";
import { closeMenu, go, openMenu, toast, ui, type MenuItem } from "../lib/ui";
import { hideItems } from "../lib/trackMenu";

export interface QItem {
  key: string;
  name: string;
  artists: { name: string; uri?: string }[];
  album?: { name: string; uri?: string };
  cover?: string;
  durationMs: number;
  badge?: string;
  /** Spotify URI (beğen, listeye ekle, bağlantı için) */
  uri?: string;
}

export interface QueueNav {
  artist: (uri: string, name: string) => void;
  album: (uri: string, name: string) => void;
}

/** spotify:artist / album / show URI'sinden ilgili sayfaya git. */
export const pageNav: QueueNav = {
  artist: (uri) => uri.startsWith("spotify:artist:") && go({ page: "artist", id: idFromUri(uri) }),
  album: (uri) => {
    if (uri.startsWith("spotify:album:")) go({ page: "album", id: idFromUri(uri) });
    else if (uri.startsWith("spotify:show:")) go({ page: "show", id: idFromUri(uri) });
  },
};

const HOLD_MS = 260;

/**
 * Sağ tık menüsü açıkken şarkı değişirse satırlar kayar: menüdeki "Sıradan çıkar" yanlış şarkıyı
 * çıkarmasın diye menü kapanır. Menü açılınca dönen işlev satır numarasıyla çağrılır.
 */
export function useQueueMenuGuard(keys: string[]) {
  const open = useRef<{ menu: unknown; i: number; key: string } | null>(null);
  useEffect(() => {
    const o = open.current;
    if (o && ui.get().menu === o.menu && keys[o.i] !== o.key) closeMenu();
  }, [keys.join("|")]);
  return (i: number) => {
    open.current = { menu: ui.get().menu, i, key: keys[i] };
  };
}

export function QueueList({
  items,
  onMove,
  onPlay,
  onRemove,
  past = false,
  nav = pageNav,
  numbered = false,
  compact = false,
}: {
  items: QItem[];
  onMove?: (from: number, to: number) => void;
  onPlay?: (index: number) => void;
  /** Sıradan çıkar (satırdaki çarpı ve sağ tık) */
  onRemove?: (index: number) => void;
  past?: boolean;
  nav?: QueueNav;
  numbered?: boolean;
  compact?: boolean;
}) {
  const liked = useStore(player, (s) => s.liked);
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const hold = useRef<{ timer: number; x: number; y: number; i: number; id: number } | null>(null);
  const dragRef = useRef(drag);
  dragRef.current = drag;
  // sıra basılı tutulurken kapanırsa (Esc) sürükleme sonradan başlamasın
  useEffect(() => () => clearTimeout(hold.current?.timer), []);
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;

  // Sürüklerken sıra değişirse (şarkı bitti, yeni şarkı eklendi) satır numaraları kayar:
  // yanlış şarkıyı taşımamak için sürüklemeyi bırak.
  const sig = items.map((x) => x.key).join("|");
  useEffect(() => {
    if (!dragRef.current) return;
    setDrag(null);
    document.body.classList.remove("q-dragging");
  }, [sig]);

  const targetAt = (y: number) => {
    const rows = [...(box.current?.querySelectorAll<HTMLElement>(":scope > .q-row") ?? [])];
    let t = rows.length - 1;
    for (let k = 0; k < rows.length; k++) {
      const r = rows[k].getBoundingClientRect();
      if (y < r.top + r.height / 2) {
        t = k;
        break;
      }
    }
    return Math.max(0, t);
  };

  const begin = (i: number) => {
    hold.current = null;
    setDrag({ from: i, to: i });
    document.body.classList.add("q-dragging");
  };

  useEffect(() => {
    if (!drag) return;
    const move = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const to = targetAt(e.clientY);
      if (to !== d.to) setDrag({ from: d.from, to });
      // kenara yaklaşınca kaydır
      const sc = box.current?.closest(".main-scroll, .wl, .q-scroll") as HTMLElement | null;
      if (sc) {
        const r = sc.getBoundingClientRect();
        if (e.clientY < r.top + 40) sc.scrollTop -= 12;
        else if (e.clientY > r.bottom - 40) sc.scrollTop += 12;
      }
    };
    const end = (commit: boolean) => {
      const d = dragRef.current;
      setDrag(null);
      document.body.classList.remove("q-dragging");
      if (commit && d && d.from !== d.to) onMoveRef.current?.(d.from, d.to);
    };
    const up = () => end(true);
    const cancel = () => end(false);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
    window.addEventListener("pointercancel", cancel, { once: true });
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      document.body.classList.remove("q-dragging");
    };
  }, [!!drag]);

  const down = (e: PointerEvent, i: number) => {
    if (!onMove || e.button !== 0) return;
    const t = e.target as HTMLElement;
    if (t.closest(".q-grip")) {
      e.preventDefault();
      begin(i);
      return;
    }
    if (t.closest("a, .q-link, .q-play, .q-del")) return;
    const timer = window.setTimeout(() => begin(i), HOLD_MS);
    hold.current = { timer, x: e.clientX, y: e.clientY, i, id: e.pointerId };
  };
  const moveEarly = (e: PointerEvent) => {
    const h = hold.current;
    if (!h) return;
    if (Math.abs(e.clientX - h.x) > 6 || Math.abs(e.clientY - h.y) > 6) {
      clearTimeout(h.timer);
      hold.current = null;
    }
  };
  const cancelHold = () => {
    if (hold.current) clearTimeout(hold.current.timer);
    hold.current = null;
  };

  const guard = useQueueMenuGuard(items.map((x) => x.key));
  const menu = (e: MouseEvent, i: number) => {
    e.preventDefault();
    const q = items[i];
    const its: MenuItem[] = [];
    if (onPlay) its.push({ label: "BURADAN ÇAL", run: () => onPlay(i) });
    if (onMove) {
      if (i > 0) its.push({ label: "EN ÜSTE TAŞI", run: () => onMove(i, 0) });
      if (i > 0) its.push({ label: "BİR YUKARI", run: () => onMove(i, i - 1) });
      if (i < items.length - 1) its.push({ label: "BİR AŞAĞI", run: () => onMove(i, i + 1) });
      if (i < items.length - 1) its.push({ label: "EN ALTA TAŞI", run: () => onMove(i, items.length - 1) });
    }
    if (onRemove) its.push({ label: "SIRADAN ÇIKAR", run: () => onRemove(i) });
    if (its.length) its.push({ label: "", sep: true });
    const ar = q.artists.find((a) => a.uri?.startsWith("spotify:artist:"));
    if (ar) its.push({ label: "SANATÇIYA GİT", run: () => nav.artist(ar.uri!, ar.name) });
    if (q.album?.uri?.startsWith("spotify:album:")) its.push({ label: "ALBÜME GİT", run: () => nav.album(q.album!.uri!, q.album!.name) });
    if (q.album?.uri?.startsWith("spotify:show:")) its.push({ label: "PODCAST'E GİT", run: () => nav.album(q.album!.uri!, q.album!.name) });
    if (q.uri?.startsWith("spotify:")) {
      const on = !!liked[q.uri];
      its.push({ label: on ? "BEĞENİLENLERDEN ÇIKAR" : "BEĞEN", run: () => setLiked([q.uri!], !on) });
      its.push({ label: "LİSTEYE EKLE…", run: () => ui.set({ dialog: { kind: "addToPlaylist", uris: [q.uri!] } }) });
      its.push({ label: "BAĞLANTIYI KOPYALA", run: () => navigator.clipboard.writeText(openLink(q.uri!)).then(() => toast("BAĞLANTI KOPYALANDI", "ok")) });
    }
    if (q.uri) its.push(...hideItems({ uri: q.uri, name: q.name, artists: q.artists }).map((x) => ({ ...x, icon: undefined })));
    if (its.length) (openMenu(e, its), guard(i));
  };

  // Sürüklerken listeyi yeni düzende göster
  const order = items.map((_, i) => i);
  if (drag) {
    const [x] = order.splice(drag.from, 1);
    order.splice(drag.to, 0, x);
  }

  return (
    <div class={`queue-list q-dnd ${compact ? "compact" : ""} ${drag ? "dragging" : ""}`} ref={box}>
      {order.map((i, pos) => {
        const q = items[i];
        const albumLink = q.album?.uri && /^spotify:(album|show):/.test(q.album.uri);
        return (
          <div
            key={q.key}
            class={`q-row ${past ? "past" : ""} ${drag && drag.from === i ? "lift" : ""} ${onPlay ? "playable" : ""}`}
            onPointerDown={(e) => down(e, i)}
            onPointerMove={moveEarly}
            onPointerUp={cancelHold}
            onPointerLeave={cancelHold}
            onDblClick={() => onPlay?.(i)}
            onContextMenu={(e) => menu(e, i)}
            title={onMove ? "Basılı tutup sürükle: yerini değiştir · ▶ ya da çift tıkla: bu şarkıya geç" : undefined}
          >
            {onMove ? (
              <span class="q-grip" title="Sürükle">
                <Icon name="drag" size={14} />
              </span>
            ) : null}
            {numbered ? (
              <span class={`lcd n ${onPlay ? "q-num" : ""}`}>
                <span class="q-n">{String(pos + 1).padStart(2, "0")}</span>
                {onPlay ? (
                  <button
                    class="q-play"
                    title="Bu şarkıya geç (öncekileri atla)"
                    onClick={(e) => {
                      e.stopPropagation();
                      onPlay(i);
                    }}
                  >
                    <Icon name="play" size={12} />
                  </button>
                ) : null}
              </span>
            ) : null}
            {q.cover !== undefined || !numbered ? <Cover src={q.cover} size={compact ? 32 : 40} label={q.name} /> : null}
            <div class="tt">
              {albumLink ? (
                <button class="q-link t-name" onClick={() => nav.album(q.album!.uri!, q.album!.name)} title={`${q.album!.name} albümüne git`}>
                  {q.name}
                </button>
              ) : (
                <span class="t-name">{q.name}</span>
              )}
              <span class="t-artist">
                {q.artists.map((a, k) => (
                  <>
                    {k ? ", " : ""}
                    {a.uri?.startsWith("spotify:artist:") ? (
                      <button class="q-link" onClick={() => nav.artist(a.uri!, a.name)}>
                        {a.name}
                      </button>
                    ) : (
                      a.name
                    )}
                  </>
                ))}
                {q.album?.name && albumLink ? (
                  <>
                    {" · "}
                    <button class="q-link dim" onClick={() => nav.album(q.album!.uri!, q.album!.name)}>
                      {q.album.name}
                    </button>
                  </>
                ) : null}
              </span>
            </div>
            {q.badge ? <span class="badge src">{q.badge}</span> : null}
            {!compact ? <span class="lcd">{fmtTime(q.durationMs)}</span> : null}
            {onRemove ? (
              <button
                class="q-del"
                title="Sıradan çıkar"
                onClick={(e) => {
                  e.stopPropagation();
                  onRemove(i);
                }}
              >
                <Icon name="close" size={12} />
              </button>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
