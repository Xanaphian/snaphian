// Bağlam menüsü, bildirimler, diyaloglar ve komut paleti.
import { LyricShare } from "./LyricShare";
import { togglePrivate } from "../lib/privacy";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { useStore } from "../lib/store";
import { sentence, stripHtml } from "../lib/format";
import { closeMenu, go, toast, toastError, ui, type MenuItem, type MenuSlider, type Route, focusOnMount } from "../lib/ui";
import { library, loadLibrary, ownPlaylists, signedIn } from "../lib/library";
import { clearApiCache, sp } from "../lib/spotify";
import { Icon } from "./Icon";
import { PatchNotesDialog } from "./PatchNotes";
import { openPatchNotes } from "../lib/patchNotes";
import { Cover } from "./common";
import { bestImage } from "../lib/spotify";
import { addToList, dropFromList, inList, peekLists } from "../lib/playlistAdd";
import { MIXES } from "../lib/discover";
import { Equalizer } from "./Equalizer";
import { HiddenList } from "./HiddenList";
import { ShareCard } from "./ShareImage";
import { CoverMaker } from "./CoverMaker";
import { ListImport } from "./ListImport";
import { MixMaker } from "./MixMaker";
import { KeysList } from "./SettingBits";
import { player, playSpotify, setSleep, SLEEP_MINUTES, sleepEndLabel, togglePlay, next, prev } from "../lib/player";
import { setAutostart } from "../lib/autostart";
import { invoke, openUrl } from "../lib/tauri";
import { setSetting, settings } from "../lib/settings";
import { resetRateLimit } from "../lib/spotify";
import { DEFAULT_REDIRECT, DEV_CREATE_URL, authErrorText, clientIdFromClipboard, looksLikeClientId, ownApi, type AuthStatus } from "../pages/Setup";

/** "● LO-FI" → "● Lo-fi": baştaki işaretleri koru, gerisini cümle düzenine çevir. */
function menuLabel(l: string): string {
  const m = /^([^\p{L}]*)(.*)$/su.exec(l);
  return m ? m[1] + sentence(m[2]) : l;
}

/** "alt+a" → "Alt A" (menüde sağda görünen kısayol). */
const keyHint = (k: string) => k.split("+").map((p) => p.charAt(0).toLocaleUpperCase("tr-TR") + p.slice(1)).join(" ");

/** Basılan tuş satırın kısayoluna uyuyor mu. */
const keyMatches = (k: string, e: KeyboardEvent) => {
  const parts = k.toLowerCase().split("+");
  const main = parts[parts.length - 1];
  return e.key.toLowerCase() === main && e.altKey === parts.includes("alt") && !e.ctrlKey && !e.metaKey;
};

function MenuRows({ items, openSub, onSub }: { items: MenuItem[]; openSub?: number | null; onSub?: (i: number | null, el?: HTMLElement) => void }) {
  const icons = items.some((it) => it.icon);
  return (
    <>
      {items.map((it, i) =>
        it.sep ? (
          <div class="ctx-sep" key={i} />
        ) : it.slider ? (
          <MenuSliderRow key={i} label={it.raw ? it.label : menuLabel(it.label)} s={it.slider} />
        ) : (
          <button
            key={i}
            class={`ctx-item ${it.danger ? "danger" : ""} ${icons ? "has-ico" : ""} ${it.sub ? "has-sub" : ""} ${openSub === i ? "open" : ""}`}
            disabled={it.disabled}
            onMouseEnter={(e) => onSub?.(it.sub ? i : null, e.currentTarget as HTMLElement)}
            onClick={(e) => {
              if (it.sub) return onSub?.(i, e.currentTarget as HTMLElement);
              if (!it.stay) closeMenu();
              it.run?.();
            }}
          >
            {icons ? <span class="ctx-ico">{it.icon ? <Icon name={it.icon} size={16} /> : null}</span> : null}
            <span class="ctx-label">{it.raw ? it.label : menuLabel(it.label)}</span>
            {it.key ? <span class="ctx-key">{keyHint(it.key)}</span> : null}
            {it.sub ? <span class="ctx-arrow">▸</span> : null}
          </button>
        ),
      )}
    </>
  );
}

export function ContextMenu() {
  const menu = useStore(ui, (s) => s.menu);
  const ref = useRef<HTMLDivElement>(null);
  const subRef = useRef<HTMLDivElement>(null);
  // Konum, ait olduğu menüyle birlikte tutulur: yeni menü bir an eskisinin yerinde görünmesin.
  const [pos, setPos] = useState<{ of: unknown; x: number; y: number } | null>(null);
  // Açık alt menü: hangi satırın, satırın ekrandaki yeri ve hesaplanan konumu
  const [sub, setSub] = useState<{ of: unknown; i: number; r: DOMRect } | null>(null);
  const [subPos, setSubPos] = useState<{ of: unknown; x: number; y: number } | null>(null);
  const openSub = (i: number | null, el?: HTMLElement) => {
    if (i === null || !el) return setSub(null);
    if (sub && sub.of === menu && sub.i === i) return;
    setSub({ of: menu, i, r: el.getBoundingClientRect() });
  };
  const curSub = sub && sub.of === menu ? sub : null;
  const subItems = curSub ? menu?.items[curSub.i]?.sub ?? null : null;
  useEffect(() => {
    if (!menu) return;
    const close = () => closeMenu();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") return e.preventDefault(), closeMenu();
      // Kısayollar: önce açık alt menüde, sonra ana menüde ara
      const rows = [...(subItems ?? []), ...menu.items];
      const hit = rows.find((it) => it.key && !it.disabled && keyMatches(it.key, e));
      if (!hit) return;
      e.preventDefault();
      e.stopPropagation();
      if (hit.sub) {
        const i = menu.items.indexOf(hit);
        const el = ref.current?.querySelectorAll<HTMLElement>(":scope > .ctx-item, :scope > .ctx-sep, :scope > .ctx-slider")[i];
        if (el) setSub({ of: menu, i, r: el.getBoundingClientRect() });
        return;
      }
      if (!hit.stay) closeMenu();
      hit.run?.();
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("blur", close);
    window.addEventListener("keydown", key, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("blur", close);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("resize", close);
    };
  }, [menu, subItems]);
  // Ekrana sığdırma çizimden önce yapılır (kenardaki menü titremesin).
  useLayoutEffect(() => {
    if (!menu || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    setPos({ of: menu, x: Math.min(menu.x, window.innerWidth - r.width - 8), y: Math.min(menu.y, window.innerHeight - r.height - 8) });
  }, [menu]);
  // Alt menü satırın sağında açılır; sığmazsa solunda.
  useLayoutEffect(() => {
    if (!curSub || !subRef.current) return;
    const r = subRef.current.getBoundingClientRect();
    const right = curSub.r.right + 2;
    const x = right + r.width > window.innerWidth - 8 ? curSub.r.left - r.width - 2 : right;
    const y = Math.min(curSub.r.top - 4, window.innerHeight - r.height - 8);
    setSubPos({ of: curSub, x: Math.max(4, x), y: Math.max(4, y) });
  }, [curSub]);
  if (!menu) return null;
  const at = pos && pos.of === menu ? pos : menu;
  const spos = subPos && subPos.of === curSub ? subPos : null;
  return (
    <>
      <div class="ctx-menu panel" ref={ref} style={`left:${Math.max(4, at.x)}px;top:${Math.max(4, at.y)}px`} onPointerDown={(e) => e.stopPropagation()}>
        <MenuRows items={menu.items} openSub={curSub?.i ?? null} onSub={openSub} />
      </div>
      {subItems ? (
        <div
          class="ctx-menu ctx-submenu panel"
          ref={subRef}
          style={spos ? `left:${spos.x}px;top:${spos.y}px` : `left:${curSub!.r.right}px;top:${curSub!.r.top}px;visibility:hidden`}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <MenuRows items={subItems} />
        </div>
      ) : null}
    </>
  );
}

/** Menü içinde sürüklenebilir kaydırma çubuğu (ör. efekt etkisi). */
function MenuSliderRow({ label, s }: { label: string; s: MenuSlider }) {
  const value = useStore(settings, s.select);
  const off = useStore(settings, (x) => !!s.disabledWhen?.(x));
  return (
    <div class={`ctx-slider ${off ? "off" : ""}`} title={off ? s.hint : undefined}>
      <div class="ctx-slider-top">
        <span>{label}</span>
        <output>{s.format(value)}</output>
      </div>
      <input
        type="range"
        min={s.min}
        max={s.max}
        step={s.step}
        value={value}
        disabled={off}
        aria-label={label}
        style={{ "--p": `${((value - s.min) / (s.max - s.min)) * 100}%` }}
        onInput={(e) => s.onChange(Number((e.target as HTMLInputElement).value))}
        onKeyDown={(e) => e.stopPropagation()}
      />
    </div>
  );
}

export function Toasts() {
  const toasts = useStore(ui, (s) => s.toasts);
  return (
    <div class="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} class={`toast ${t.kind}`}>
          <span>{t.text}</span>
          {t.action ? (
            <button
              class="btn sm"
              onClick={() => {
                t.action!.run();
                ui.set((s) => ({ toasts: s.toasts.filter((x) => x.id !== t.id) }));
              }}
            >
              {t.action.label}
            </button>
          ) : null}
        </div>
      ))}
    </div>
  );
}

/** Tab, açık pencerenin içinde döner; arkadaki sayfanın düğmelerine kaçmaz. */
function keepTab(e: KeyboardEvent, box: HTMLElement) {
  const els = [...box.querySelectorAll<HTMLElement>("button, input, select, textarea, a[href], [tabindex]")].filter((x) => !(x as HTMLButtonElement).disabled && x.tabIndex >= 0 && x.offsetParent !== null);
  if (!els.length) return e.preventDefault();
  const at = els.indexOf(document.activeElement as HTMLElement);
  const edge = e.shiftKey ? at <= 0 : at === -1 || at === els.length - 1;
  if (!edge) return;
  e.preventDefault();
  els[e.shiftKey ? els.length - 1 : 0].focus();
}

function Modal({ title, children, onClose }: { title: string; children: any; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  // Yazı kutusu olmayan pencerede odak arkadaki düğmede kalmasın (Boşluk onu yeniden tıklardı)
  useEffect(() => {
    if (!box.current?.contains(document.activeElement)) box.current?.focus();
  }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (ui.get().palette) return; // üstte komut paleti açık: Esc yalnız onu kapatsın
      // preventDefault: aynı Esc alttaki ekranı (DJ, dinleme modu) da kapatmasın
      if (e.key === "Escape") (e.preventDefault(), onClose());
      else if (e.key === "Tab" && box.current) keepTab(e, box.current);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div class="modal-back" onPointerDown={onClose}>
      <div class="modal panel" ref={box} tabIndex={-1} onPointerDown={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
        <header class="modal-head">
          <span>{title}</span>
          <button class="icon-btn" onClick={onClose} title="Kapat (Esc)">
            <Icon name="close" />
          </button>
        </header>
        <div class="modal-body">{children}</div>
      </div>
    </div>
  );
}

const close = () => ui.set({ dialog: null });

function AddToPlaylist({ uris }: { uris: string[] }) {
  const lib = useStore(library, (s) => s.playlists);
  const own = useMemo(() => ownPlaylists(), [lib]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  // Bu pencerede yapılan ekleme ve çıkarmalar; diğer listeler için bilinen içeriğe bakılır
  const [mine, setMine] = useState<Record<string, boolean>>({});
  const [, redraw] = useState(0);
  useEffect(() => {
    let live = true;
    peekLists(own.map((p) => p.id), () => live && redraw((n) => n + 1), () => live);
    return () => {
      live = false;
    };
  }, []);
  const has = (id: string) => mine[id] ?? inList(id, uris) ?? false;
  /** Pencere açık kalır: aynı şarkı art arda birkaç listeye eklenebilir ya da listeden çıkarılabilir. */
  const toggle = async (id: string, name: string) => {
    setBusy(true);
    try {
      if (!has(id)) {
        if (await addToList(id, name, uris)) setMine((m) => ({ ...m, [id]: true }));
      } else {
        await dropFromList(id, uris);
        setMine((m) => ({ ...m, [id]: false }));
        toast(`"${name.toLocaleUpperCase("tr-TR")}" LİSTESİNDEN ÇIKARILDI`, "ok");
      }
    } catch (e) {
      toastError(e);
    }
    setBusy(false);
  };
  const list = own.filter((p) => p.name.toLocaleLowerCase("tr-TR").includes(q.toLocaleLowerCase("tr-TR")));
  const add = async (id: string, name: string) => {
    setBusy(true);
    try {
      if (await addToList(id, name, uris)) close();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title={uris.length > 1 ? `${uris.length} ŞARKIYI LİSTEYE EKLE` : "LİSTEYE EKLE"} onClose={close}>
      <input class="input" ref={focusOnMount} placeholder="Liste ara…" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
      <button class="pick-row new" onClick={() => ui.set({ dialog: { kind: "newPlaylist", uris } })}>
        <Icon name="plus" /> YENİ LİSTE OLUŞTUR
      </button>
      <div class="pick-list">
        {list.map((p) => (
          <div class="pick-line" key={p.id}>
            <button class="pick-row" disabled={busy} title={`${p.name}: ekle ve kapat`} onClick={() => add(p.id, p.name)}>
              <Cover src={bestImage(p.images, 40)} size={32} label={p.name} />
              <span>{p.name}</span>
              <span class="dim">{p.total ?? ""}</span>
            </button>
            <button class={`pick-tick ${has(p.id) ? "on" : ""}`} disabled={busy} aria-pressed={has(p.id)} title={has(p.id) ? "Bu listede. Çıkarmak için bas" : "Ekle, pencere açık kalsın"} onClick={() => toggle(p.id, p.name)}>
              <Icon name={has(p.id) ? "check" : "plus"} size={12} />
            </button>
          </div>
        ))}
        {list.length === 0 ? <div class="dim pad">DÜZENLEYEBİLECEĞİN LİSTE YOK</div> : null}
      </div>
    </Modal>
  );
}

function PlaylistForm({ id, uris, suggest }: { id?: string; uris?: string[]; suggest?: string }) {
  const existing = useStore(library, (s) => (id ? s.playlists.find((p) => p.id === id) : undefined));
  const [name, setName] = useState(existing?.name ?? suggest ?? "");
  const [desc, setDesc] = useState(stripHtml(existing?.description));
  const [pub, setPub] = useState(existing?.public ?? false);
  const [busy, setBusy] = useState(false);
  /** Liste oluştu ama şarkılar eklenemediyse yeniden denemede ikinci bir liste açılmasın. */
  const made = useRef<{ id: string } | null>(null);
  const save = async (e: Event) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      if (id) {
        await sp.updatePlaylist(id, { name: name.trim(), description: desc.trim(), public: pub });
        toast("LİSTE GÜNCELLENDİ", "ok");
        await loadLibrary(true);
      } else {
        if (made.current) await sp.updatePlaylist(made.current.id, { name: name.trim(), description: desc.trim(), public: pub });
        const p = (made.current ??= await sp.createPlaylist(name.trim(), desc.trim(), pub));
        if (uris?.length) await sp.addToPlaylist(p.id, uris);
        toast("LİSTE OLUŞTURULDU", "ok");
        await loadLibrary(true);
        go({ page: "playlist", id: p.id });
      }
      close();
    } catch (err) {
      toastError(err);
      setBusy(false);
    }
  };
  return (
    <Modal title={id ? "LİSTEYİ DÜZENLE" : "YENİ LİSTE"} onClose={close}>
      <form class="form" onSubmit={save}>
        <label>
          AD
          <input class="input" ref={focusOnMount} maxLength={100} value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
        </label>
        <label>
          AÇIKLAMA
          <textarea class="input" rows={3} maxLength={300} value={desc} onInput={(e) => setDesc((e.target as HTMLTextAreaElement).value)} />
        </label>
        <label class="row">
          <input type="checkbox" checked={pub} onChange={(e) => setPub((e.target as HTMLInputElement).checked)} /> PROFİLİMDE HERKESE AÇIK
        </label>
        {uris?.length ? <div class="dim">{uris.length} ŞARKI EKLENECEK</div> : null}
        <div class="form-actions">
          <button type="button" class="btn" onClick={close}>
            VAZGEÇ
          </button>
          <button type="submit" class="btn primary" disabled={busy || !name.trim()}>
            {busy ? "KAYDEDİLİYOR…" : id ? "KAYDET" : "OLUŞTUR"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function SleepDialog() {
  const s = useStore(player, (x) => ({ at: x.sleepAt, end: x.sleepEndOfTrack }));
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const left = s.at ? Math.max(0, s.at - Date.now()) : 0;
  return (
    <Modal title="UYKU ZAMANLAYICISI" onClose={close}>
      {s.at ? <div class="lcd big center">{`${Math.floor(left / 60000)}:${String(Math.floor((left % 60000) / 1000)).padStart(2, "0")}`} KALDI</div> : null}
      {s.end ? <div class="lcd center">{sleepEndLabel()} DURACAK</div> : null}
      <div class="btn-grid">
        {SLEEP_MINUTES.map((m) => (
          <button
            class="btn"
            key={m}
            onClick={() => {
              setSleep(m);
              close();
            }}
          >
            {m} DK
          </button>
        ))}
        <button
          class="btn"
          onClick={() => {
            setSleep("end");
            close();
          }}
        >
          {sleepEndLabel()}
        </button>
        {s.at ? (
          <button class="btn" onClick={() => setSleep(Math.ceil((s.at! - Date.now()) / 60000) + 10)}>
            10 DK UZAT
          </button>
        ) : null}
        {s.at || s.end ? (
          <button
            class="btn danger"
            onClick={() => {
              setSleep(null);
              close();
            }}
          >
            İPTAL ET
          </button>
        ) : null}
      </div>
    </Modal>
  );
}

export function Dialogs() {
  const d = useStore(ui, (s) => s.dialog);
  if (!d) return null;
  if (d.kind === "addToPlaylist") return <AddToPlaylist uris={d.uris} />;
  if (d.kind === "newPlaylist") return <PlaylistForm uris={d.uris} suggest={d.name} />;
  if (d.kind === "editPlaylist") return <PlaylistForm id={d.id} />;
  if (d.kind === "sleep") return <SleepDialog />;
  if (d.kind === "eq")
    return (
      <Modal title="EKOLAYZER" onClose={close}>
        <Equalizer />
      </Modal>
    );
  if (d.kind === "hidden")
    return (
      <Modal title="GİZLENENLER" onClose={close}>
        <HiddenList />
      </Modal>
    );
  if (d.kind === "lyricShare")
    return (
      <Modal title="SÖZLERİ PAYLAŞ" onClose={close}>
        <LyricShare />
      </Modal>
    );
  if (d.kind === "mixMaker")
    return (
      <Modal title="KARIŞIM KUR" onClose={close}>
        <MixMaker from={d.from} onDone={close} />
      </Modal>
    );
  if (d.kind === "listImport")
    return (
      <Modal title="LİSTE TAŞI" onClose={close}>
        <ListImport />
      </Modal>
    );
  if (d.kind === "coverMaker")
    return (
      <Modal title="KAPAK YAP" onClose={close}>
        <CoverMaker id={d.id} onDone={close} />
      </Modal>
    );
  if (d.kind === "shareCard")
    return (
      <Modal title="GÖRSEL OLARAK PAYLAŞ" onClose={close}>
        <ShareCard uri={d.uri} />
      </Modal>
    );
  if (d.kind === "keys")
    return (
      <Modal title="KLAVYE KISAYOLLARI" onClose={close}>
        <KeysList />
      </Modal>
    );
  if (d.kind === "autostart") return <AutostartDialog />;
  if (d.kind === "ownApi") return <OwnApiDialog />;
  if (d.kind === "patchNotes") return <PatchNotesDialog />;
  if (d.kind === "confirm") return <ConfirmDialog text={d.text} ok={d.ok} danger={d.danger} done={d.done} />;
  if (d.kind === "prompt") return <PromptDialog title={d.title} value={d.value} done={d.done} />;
  return null;
}

/** İlk açılışta bir kez: Windows açılınca Naphian başlasın mı? Seçenek işaretli gelir. */
function AutostartDialog() {
  const [on, setOn] = useState(true);
  const [busy, setBusy] = useState(false);
  const finish = async (apply: boolean) => {
    if (busy) return;
    setBusy(true);
    if (apply && on) await setAutostart(true, true);
    ui.set({ dialog: null });
  };
  return (
    <Modal title="AÇILIŞTA BAŞLAT" onClose={() => finish(false)}>
      <p class="lead" style="margin:0">Bilgisayarın açılınca Naphian kendiliğinden başlasın mı? Pencere açılmaz, sağ alttaki simgede hazır bekler.</p>
      <label class="row">
        <input type="checkbox" checked={on} onChange={(e) => setOn((e.target as HTMLInputElement).checked)} /> BİLGİSAYAR AÇILINCA BAŞLAT
      </label>
      <div class="dim">Sonradan Ayarlar &gt; Görünüm'den ya da Windows'un Başlangıç uygulamaları listesinden değiştirebilirsin.</div>
      <div class="form-actions">
        <button class="btn primary" ref={focusOnMount} disabled={busy} onClick={() => finish(true)}>TAMAM</button>
      </div>
    </Modal>
  );
}

/**
 * Kurulu uygulamalarda bir kez: kendi Spotify API'ni bağla. Adım adım: uygulama aç, Redirect
 * URI'yi ekle, Web API'yi seç, Client ID'yi yapıştır, giriş yap.
 */
function OwnApiDialog() {
  const [auth, setAuth] = useState<AuthStatus | null>(null);
  const [cid, setCid] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [opened, setOpened] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    invoke<AuthStatus>("auth_status").then(setAuth).catch(() => {});
  }, []);
  const mine = ownApi(auth);
  const done = mine && !!auth?.logged_in;
  const redirect = auth?.redirect_uri ?? DEFAULT_REDIRECT;
  const close = (decided: boolean | null) => {
    if (busy === "login") invoke("auth_cancel").catch(() => {});
    if (decided) setSetting("ownApiAsked", true);
    ui.set({ dialog: null });
  };
  const apply = async (f: () => Promise<AuthStatus>) => {
    setBusy("cid");
    setErr(null);
    try {
      const st = await f();
      if (st.client_id !== auth?.client_id) (resetRateLimit(), clearApiCache());
      setAuth(st);
      setCid(st.client_id ?? "");
    } catch (e) {
      setErr(authErrorText(e));
    }
    setBusy(null);
  };
  const login = async () => {
    setBusy("login");
    setErr(null);
    try {
      const st = await invoke<AuthStatus>("auth_login");
      setAuth(st);
      setSetting("ownApiAsked", true);
      signedIn();
      toast("KENDİ API'NLE BAĞLANDIN", "ok");
    } catch (e) {
      setErr(authErrorText(e));
    }
    setBusy(null);
  };
  const steps: { n: number; ok: boolean; title: string; body: any }[] = [
    {
      n: 1,
      ok: opened || mine,
      title: "Spotify for Developers'ta uygulama aç",
      body: (
        <>
          <span>Spotify hesabınla gir, <b>Create app</b>'e bas. Ad ve açıklama serbest (ör. Naphian).</span>
          <button class="btn sm" onClick={() => (openUrl(DEV_CREATE_URL), setOpened(true))}>
            SAYFAYI AÇ ↗
          </button>
        </>
      ),
    },
    {
      n: 2,
      ok: copied || mine,
      title: "Redirect URI'yi ekle",
      body: (
        <>
          <span>
            <b>Redirect URIs</b> kutusuna yapıştır, <b>Add</b>'e bas:
          </span>
          <span class="copy">
            <code>{redirect}</code>
            <button class="btn sm" onClick={() => navigator.clipboard.writeText(redirect).then(() => (setCopied(true), toast("KOPYALANDI", "ok")))}>
              KOPYALA
            </button>
          </span>
        </>
      ),
    },
    {
      n: 3,
      ok: mine,
      title: "Web API'yi seç, kaydet",
      body: (
        <span>
          "Which API/SDKs…" kısmında <b>Web API</b>'yi işaretle, şartları kabul et, <b>Save</b>.
        </span>
      ),
    },
    {
      n: 4,
      ok: mine,
      title: "Client ID'yi yapıştır",
      body: (
        <>
          <span>Açılan sayfadaki <b>Client ID</b>'yi kopyala.</span>
          <div class="row gap wrap">
            <input class="input mono" placeholder="Client ID (32 karakter)" value={cid} onInput={(e) => setCid((e.target as HTMLInputElement).value)} spellcheck={false} />
            <button class="btn" disabled={!!busy} onClick={() => apply(clientIdFromClipboard)}>
              PANODAN
            </button>
            <button class="btn primary" disabled={!!busy || !looksLikeClientId(cid) || cid.trim() === auth?.client_id} onClick={() => apply(() => invoke<AuthStatus>("auth_set_client_id", { clientId: cid.trim() }))}>
              KAYDET
            </button>
          </div>
        </>
      ),
    },
    {
      n: 5,
      ok: done,
      title: "Spotify ile giriş yap",
      body: (
        <>
          <span>Tarayıcıda "Kabul et"e bas, buraya dön. "Kullanıcı listesinde yok" dersen: uygulama sayfasında <b>User Management</b>'a e-postanı ekle.</span>
          <button class="btn primary" disabled={!mine || !!busy} onClick={login}>
            {busy === "login" ? "TARAYICIDA ONAY BEKLENİYOR…" : "GİRİŞ YAP"}
          </button>
        </>
      ),
    },
  ];
  return (
    <Modal title={done ? "KENDİ SPOTIFY API'N" : "KENDİ SPOTIFY API'Nİ BAĞLA"} onClose={() => close(done)}>
      <div class="oa">
        {done ? (
          <div class="oa-done">
            <Icon name="check" size={28} />
            <div>
              <b>Hazır.</b> Artık kendi API'nle bağlısın, istek sınırın yalnız sana ait.
            </div>
          </div>
        ) : (
          <>
            <p class="oa-lead">
              <b>Ortak Spotify bağlantısı kaldırıldı.</b> Spotify istek sınırını <b>geliştirici hesabı başına</b> sayıyor; ortak bağlantıda biri sınırı doldurunca herkes saatlerce bekliyordu ("ÇOK FAZLA İSTEK" hatası). Artık herkes kendi Spotify API'siyle çalışıyor: sınır yalnız sana ait. Spotify'a bağlanmak için aşağıdaki adımları yap; bağlayana kadar bu ekran her açılışta çıkar.
            </p>
            <div class="oa-need">Bir kereye mahsus, yaklaşık 5 dakika. Spotify <b>Premium</b> gerekir.</div>
            <ol class="oa-steps">
              {steps.map((st) => (
                <li key={st.n} class={st.ok ? "ok" : ""}>
                  <span class="oa-n">{st.ok ? <Icon name="check" size={14} /> : st.n}</span>
                  <div class="oa-body">
                    <b class="oa-title">{st.title}</b>
                    {st.body}
                  </div>
                </li>
              ))}
            </ol>
          </>
        )}
        {err ? <div class="err-line">{err}</div> : null}
        <div class="form-actions">
          {done ? (
            <button class="btn primary" ref={focusOnMount} onClick={() => close(true)}>
              BİTTİ
            </button>
          ) : (
            <>
              <span class="grow" />
              <button class="btn" onClick={() => close(false)} title="Spotify olmadan yalnız bilgisayardaki dosyalar (kasetler) çalar; bir dahaki açılışta yeniden çıkar">
                ŞİMDİLİK SADECE KASETLER
              </button>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}

function ConfirmDialog({ text, ok, danger, done }: { text: string; ok: string; danger?: boolean; done: (v: boolean) => void }) {
  const finish = (v: boolean) => {
    ui.set({ dialog: null });
    done(v);
  };
  return (
    <Modal title="ONAY" onClose={() => finish(false)}>
      <p class="lead" style="margin:0">{text}</p>
      <div class="form-actions">
        <button class="btn" onClick={() => finish(false)}>VAZGEÇ</button>
        <button class={`btn ${danger ? "danger" : "primary"}`} ref={focusOnMount} onClick={() => finish(true)}>{ok}</button>
      </div>
    </Modal>
  );
}

function PromptDialog({ title, value, done }: { title: string; value: string; done: (v: string | null) => void }) {
  const [v, setV] = useState(value);
  const finish = (r: string | null) => {
    ui.set({ dialog: null });
    done(r);
  };
  return (
    <Modal title={title} onClose={() => finish(null)}>
      <form
        class="form"
        onSubmit={(e) => {
          e.preventDefault();
          if (v.trim()) finish(v.trim());
        }}
      >
        <input class="input" ref={focusOnMount} value={v} maxLength={80} onInput={(e) => setV((e.target as HTMLInputElement).value)} />
        <div class="form-actions">
          <button type="button" class="btn" onClick={() => finish(null)}>VAZGEÇ</button>
          <button type="submit" class="btn primary" disabled={!v.trim()}>KAYDET</button>
        </div>
      </form>
    </Modal>
  );
}

interface Cmd {
  label: string;
  hint?: string;
  run: () => void;
}

export function CommandPalette() {
  const open = useStore(ui, (s) => s.palette);
  const pls = useStore(library, (s) => s.playlists);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const inp = useRef<HTMLInputElement>(null);
  const listEl = useRef<HTMLDivElement>(null);
  const keyAt = useRef(0);
  useEffect(() => {
    if (!open) return;
    setQ("");
    setSel(0);
    // autoFocus her zaman tutmuyor (odak başka bir düğmedeyken); elle odakla.
    requestAnimationFrame(() => inp.current?.focus());
    const esc = (e: KeyboardEvent) => e.key === "Escape" && (e.preventDefault(), ui.set({ palette: false }));
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open]);
  // Çark ve DJ görünümünde sayfalar yok: orada listeler doğrudan çalınır, sayfa komutları gösterilmez
  const alone = useStore(settings, (s) => (s.djMode ? "dj" : s.wheelMode ? "wheel" : ""));
  const cmds: Cmd[] = useMemo(() => {
    const pages: [string, Route][] = [
      ["Ana sayfa", { page: "home" }],
      ["Ara", { page: "search" }],
      ["Kitaplık", { page: "library" }],
      ["Beğenilen Şarkılar", { page: "liked" }],
      ["Kasetler", { page: "kaset" }],
      ["Sıradakiler", { page: "queue" }],
      ["Sözler", { page: "lyrics" }],
      ["Son dinlediklerin", { page: "recent" }],
      ["Yenilikler", { page: "news" }],
      ["Podcast bölümlerin", { page: "episodes" }],
      ["İstatistikler", { page: "stats" }],
      ...MIXES.map((m): [string, Route] => [m.title(), { page: "mix", id: m.id }]),
      ["Yıl özeti", { page: "recap" }],
      ["Ayarlar", { page: "settings" }],
    ];
    return [
      ...(alone ? [] : pages.map(([l, r]) => ({ label: l, hint: "Sayfa", run: () => go(r) }))),
      ...pls.map((p) => (alone ? { label: p.name, hint: "Listeyi çal", run: () => playSpotify({ contextUri: p.uri }) } : { label: p.name, hint: "Çalma listesi", run: () => go({ page: "playlist", id: p.id }) })),
      ...(alone ? [] : [{ label: "Hi-Fi görünümü", hint: "Ctrl+D", run: () => ui.set({ view: "deck" }) }]),
      { label: "Mini oynatıcı", hint: "Ctrl+Shift+M", run: () => import("../lib/window").then((m) => m.enterMini()) },
      ...(alone === "dj" ? [] : [{ label: "Hızlı ayarlar", hint: "Ctrl+,", run: () => ui.set({ quick: true }) }]),
      { label: "Çal / duraklat", hint: "Boşluk", run: togglePlay },
      { label: "Sonraki şarkı", hint: "Ctrl+→", run: next },
      { label: "Önceki şarkı", hint: "Ctrl+←", run: prev },
      { label: "Yeni çalma listesi", hint: "Komut", run: () => ui.set({ dialog: { kind: "newPlaylist" } }) },
      { label: "Uyku zamanlayıcısı", hint: "Komut", run: () => ui.set({ dialog: { kind: "sleep" } }) },
      { label: "Ekolayzer", hint: "Ses", run: () => ui.set({ dialog: { kind: "eq" } }) },
      { label: "Liste taşı (başka uygulamadan)", hint: "Komut", run: () => ui.set({ dialog: { kind: "listImport" } }) },
      { label: "Karışım kur", hint: "Komut", run: () => ui.set({ dialog: { kind: "mixMaker" } }) },
      { label: "Sözleri paylaş", hint: "Komut", run: () => ui.set({ dialog: { kind: "lyricShare" } }) },
      { label: "Gizli oturum aç / kapat", hint: "Komut", run: togglePrivate },
      { label: "Gizlenen şarkılar", hint: "Komut", run: () => ui.set({ dialog: { kind: "hidden" } }) },
      { label: "Klavye kısayolları", hint: "Ctrl+/", run: () => ui.set({ dialog: { kind: "keys" } }) },
      { label: "Yama notları", hint: "Yenilikler", run: openPatchNotes },
      { label: "Kitaplığı yenile", hint: "Komut", run: () => loadLibrary(true) },
    ];
  }, [pls, alone]);
  const norm = (s: string) => s.toLocaleLowerCase("tr-TR");
  const list = useMemo(() => {
    const n = norm(q.trim());
    if (!n) return cmds.slice(0, 40);
    return cmds
      .map((c) => ({ c, i: norm(c.label).indexOf(n) }))
      .filter((x) => x.i >= 0)
      .sort((a, b) => a.i - b.i)
      .slice(0, 40)
      .map((x) => x.c);
  }, [q, cmds]);
  if (!open) return null;
  const run = (c?: Cmd) => {
    if (!c) return;
    ui.set({ palette: false });
    c.run();
  };
  // Ok tuşlarıyla gezerken seçili satır görünür kalsın (liste kayınca farenin altındaki satır seçimi çalmasın).
  const keyNav = (i: number) => {
    keyAt.current = Date.now();
    setSel(i);
    listEl.current?.querySelector(`[data-i="${i}"]`)?.scrollIntoView({ block: "nearest" });
  };
  return (
    <div class="modal-back top" onPointerDown={() => ui.set({ palette: false })}>
      <div class="palette panel" onPointerDown={(e) => e.stopPropagation()}>
        <input
          class="input big"
          ref={inp}
          placeholder="Sayfa, liste ya da komut…"
          value={q}
          onInput={(e) => {
            setQ((e.target as HTMLInputElement).value);
            setSel(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              keyNav(Math.min(list.length - 1, sel + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              keyNav(Math.max(0, sel - 1));
            } else if (e.key === "Enter") (e.preventDefault(), run(list[sel]));
          }}
        />
        <div class="pal-list" ref={listEl}>
          {list.map((c, i) => (
            <button key={c.label + i} data-i={i} class={`pal-row ${i === sel ? "sel" : ""}`} onMouseEnter={() => Date.now() - keyAt.current > 250 && setSel(i)} onClick={() => run(c)}>
              <span>{c.label}</span>
              <span class="dim">{c.hint}</span>
            </button>
          ))}
          {list.length === 0 ? <div class="dim pad">Sonuç yok</div> : null}
        </div>
      </div>
    </div>
  );
}
