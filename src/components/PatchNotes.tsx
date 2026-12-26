// Yama notları penceresi: geniş pencerede sürümler solda liste, dar pencerede (Çark) üstte şerit;
// seçili sürümün yenilikleri numaralı kartlar halinde, ekran görüntüleriyle.
// Bütün görünümlerde (Standart, Retro, Çark, DJ) aynı pencere açılır; Çark'ta cihazın üstüne oturur.
import { useEffect, useRef, useState } from "preact/hooks";
import { useStore } from "../lib/store";
import { settings } from "../lib/settings";
import { ui } from "../lib/ui";
import { APP_VERSION, hasUnseenNotes, noteVersion, openPatchNotes, patchImg, visibleNotes } from "../lib/patchNotes";
import { Icon } from "./Icon";

const MONTHS = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
function trDate(d?: string): string {
  const m = d ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(d) : null;
  return m ? `${+m[3]} ${MONTHS[+m[2] - 1]} ${m[1]}` : "";
}

export function PatchNotesDialog() {
  const notes = visibleNotes();
  const [i, setI] = useState(0);
  const [zoom, setZoom] = useState<{ src: string; cap?: string } | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const close = () => ui.set({ dialog: null });
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const pick = (n: number) => {
    const k = Math.max(0, Math.min(notes.length - 1, n));
    setI(k);
    bodyRef.current?.scrollTo({ top: 0 });
    tabsRef.current?.querySelectorAll<HTMLElement>(".patch-tab")[k]?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };
  const pickRef = useRef(pick);
  pickRef.current = pick;
  const iRef = useRef(i);
  iRef.current = i;
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (ui.get().palette) return; // üstte komut paleti açık: tuşlar onun
      if (e.key === "Escape") {
        e.preventDefault();
        if (zoomRef.current) setZoom(null);
        else close();
      } else if (!zoomRef.current && e.key === "ArrowRight") pickRef.current(iRef.current + 1);
      else if (!zoomRef.current && e.key === "ArrowLeft") pickRef.current(iRef.current - 1);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);
  const n = notes[i];
  const ver = n ? noteVersion(n) : "";
  return (
    <div class="modal-back" onPointerDown={close}>
      <div class="modal panel patch-modal" onPointerDown={(e) => e.stopPropagation()} role="dialog" aria-label="Yama notları">
        <header class="modal-head">
          <span>YAMA NOTLARI</span>
          <button class="icon-btn" onClick={close} title="Kapat (Esc)">
            <Icon name="close" />
          </button>
        </header>
        <div class="patch-wrap">
          <nav class="patch-tabs" role="tablist" aria-label="Sürümler" ref={tabsRef}>
            {notes.map((x, k) => {
              const v = noteVersion(x);
              return (
                <button key={x.version} role="tab" aria-selected={k === i} class={`patch-tab ${k === i ? "on" : ""}`} onClick={() => pick(k)} title={x.title}>
                  <span class="patch-tab-top">
                    <b class="patch-tab-ver">{v}</b>
                    {k === 0 ? <span class="patch-tab-new">YENİ</span> : v === APP_VERSION ? <span class="patch-tab-cur" title="Kurulu sürüm" /> : null}
                  </span>
                  <span class="patch-tab-title">{x.title}</span>
                  {x.date ? <small class="patch-tab-date">{trDate(x.date)}</small> : null}
                </button>
              );
            })}
          </nav>
          {n ? (
            <div class="patch-main">
              <div class="patch-body" ref={bodyRef}>
                <div class="patch-head">
                  <span class="patch-ver">
                    <span>Naphian {ver}</span>
                    {ver === APP_VERSION ? <span class="patch-cur">Kurulu sürüm</span> : null}
                  </span>
                  <h3 class="patch-title">{n.title}</h3>
                  <span class="patch-meta">
                    {n.date ? <span>{trDate(n.date)}</span> : null}
                    <span>{n.items.length} yenilik</span>
                  </span>
                </div>
                <ol class="patch-list">
                  {n.items.map((it, k) => {
                    const src = patchImg(it.img);
                    return (
                      <li key={k} class="patch-item">
                        <span class="patch-num" aria-hidden="true">
                          {String(k + 1).padStart(2, "0")}
                        </span>
                        <div class="patch-item-body">
                          <h4>{it.title}</h4>
                          {it.text ? <p>{it.text}</p> : null}
                          {src ? (
                            <figure class="patch-fig">
                              <button class="patch-shot" onClick={() => setZoom({ src, cap: it.cap })} title="Büyüt">
                                <img src={src} alt={it.cap ?? it.title} loading="lazy" />
                                <span class="patch-shot-zoom" aria-hidden="true">
                                  <Icon name="search" size={13} />
                                </span>
                              </button>
                              {it.cap ? <figcaption>{it.cap}</figcaption> : null}
                            </figure>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </div>
              <footer class="patch-nav">
                <button class="btn sm" disabled={i <= 0} onClick={() => pick(i - 1)} title="Daha yeni (←)">
                  <Icon name="back" size={12} />
                  <span class="patch-nav-long">Daha</span>yeni
                </button>
                <span class="patch-count">
                  {i + 1} / {notes.length}
                </span>
                <button class="btn sm" disabled={i >= notes.length - 1} onClick={() => pick(i + 1)} title="Daha eski (→)">
                  <span class="patch-nav-long">Daha</span>eski
                  <Icon name="forward" size={12} />
                </button>
              </footer>
            </div>
          ) : (
            <div class="patch-main patch-empty">Henüz not yok.</div>
          )}
        </div>
      </div>
      {zoom ? (
        <div
          class="patch-zoom"
          onPointerDown={(e) => {
            e.stopPropagation();
            setZoom(null);
          }}
          role="dialog"
          aria-label={zoom.cap ?? "Ekran görüntüsü"}
        >
          <img src={zoom.src} alt={zoom.cap ?? ""} />
          {zoom.cap ? <span>{zoom.cap}</span> : null}
        </div>
      ) : null}
    </div>
  );
}

/** Okunmamış yenilik varken yanan nokta için */
export function useUnseenNotes(): boolean {
  const seen = useStore(settings, (s) => s.patchSeen);
  return hasUnseenNotes(seen);
}

/** Üst çubuktaki (Standart, Retro, DJ) yama notları düğmesi */
export function PatchNotesButton({ class: cls = "tb-gear tb-patch", size = 18 }: { class?: string; size?: number }) {
  const unseen = useUnseenNotes();
  const open = useStore(ui, (s) => s.dialog?.kind === "patchNotes");
  return (
    <button type="button" class={`${cls} ${open ? "on" : ""}`} onClick={openPatchNotes} title={unseen ? "Yama notları: yenilikler var" : "Yama notları"}>
      <Icon name="spark" size={size} />
      {unseen ? <span class="patch-dot" /> : null}
    </button>
  );
}
