// Salon ekranı: çarkın küçük ekranında (compact) ve Standart görünümün sağ panelinde kullanılır.
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { createPortal } from "preact/compat";
import { useStore } from "../lib/store";
import { ui, toast, openUserProfile, type MenuItem } from "../lib/ui";
import { addToSpotifyQueue, playUri } from "../lib/player";
import {
  deleteMsg,
  imageUrl,
  initSalon,
  loadOlder,
  modMsg,
  reportMsg,
  salon,
  sendImage,
  sendText,
  setReply,
  setViewing,
  shareNow,
  type SalonMsg,
} from "../lib/salon";
import { Icon } from "./Icon";
import { FX_OPTS } from "./SettingBits";
import { setFx, setFx16d } from "../lib/kaset";
import type { FxMode } from "../lib/settings";
import "../salon.css";

const hhmm = (ts: number) => new Date(ts).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
const fmtDur = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
/** İsimden sabit bir renk tonu */
const hue = (s: string) => {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
};

/** Bir mesaj için menü satırları (çarkta orta tuş, fareyle tıklama). */
export function msgActions(m: SalonMsg, openImage: (src: string) => void): MenuItem[] {
  const s = salon.get();
  const items: MenuItem[] = [];
  if (m.kind === "system" || m.deleted) return items;
  items.push({ label: "YANITLA", run: () => (setReply(m), focusInput()) });
  if (m.track?.uri) {
    const uri = m.track.uri;
    items.push({ label: "BEN DE ÇAL", run: () => void playUri(uri).catch(() => toast("ÇALINAMADI", "error")) });
    items.push({ label: "SIRAYA EKLE", run: () => void addToSpotifyQueue([uri]) });
  }
  if (m.image) {
    const src = imageUrl(m.image);
    items.push({ label: "FOTOĞRAFI AÇ", run: () => openImage(src) });
  }
  if (m.text) items.push({ label: "METNİ KOPYALA", run: () => void navigator.clipboard.writeText(m.text).then(() => toast("KOPYALANDI", "ok")) });
  items.push({ label: "", sep: true });
  if (m.uid === s.uid || s.admin) items.push({ label: "SİL", danger: true, run: () => deleteMsg(m.id) });
  if (m.uid !== s.uid) items.push({ label: "BİLDİR", run: () => reportMsg(m.id) });
  if (s.admin && m.uid !== s.uid) {
    items.push({ label: "1 SAAT SUSTUR", run: () => modMsg(m.id, "mute", 60) });
    items.push({ label: "YASAKLA", danger: true, run: () => modMsg(m.id, "ban") });
  }
  return items;
}

function focusInput() {
  window.setTimeout(() => document.getElementById("salon-input")?.focus(), 0);
}

let openImageRef: (src: string) => void = () => {};

/** Çarkın orta tuşu: seçili mesajın menüsünü açar. */
export function salonSelect() {
  const s = salon.get();
  const m = s.msgs[s.sel < 0 ? s.msgs.length - 1 : s.sel];
  if (!m) return focusInput();
  const items = msgActions(m, openImageRef);
  if (!items.length) return;
  const el = document.querySelector<HTMLElement>(".sl-msg.on");
  const r = el?.getBoundingClientRect();
  ui.set({ menu: { x: r ? r.left + 24 : 200, y: r ? r.top + Math.min(r.height, 28) : 200, items } });
}

/** Profil fotoğrafı; yoksa (ya da açılmazsa) renkli daire içinde baş harf. */
function Avatar({ src, name, uid, size }: { src?: string | null; name: string; uid: string | null; size: number }) {
  const [bad, setBad] = useState(false);
  useEffect(() => setBad(false), [src]);
  if (src && !bad) return <img class="sl-avimg" src={src} alt="" width={size} height={size} style={{ width: `${size}px`, height: `${size}px` }} onError={() => setBad(true)} />;
  return (
    <span class="sl-avimg sl-avtxt" style={{ width: `${size}px`, height: `${size}px`, background: `hsl(${hue(uid ?? name)} 45% 42%)`, fontSize: `${Math.round(size * 0.42)}px` }}>
      {(name.trim()[0] ?? "?").toLocaleUpperCase("tr-TR")}
    </span>
  );
}

/** Art arda gelen mesajlar Discord'daki gibi tek başlık altında toplanır (5 dk içinde). */
function grouped(prev: SalonMsg | undefined, m: SalonMsg) {
  return !!prev && prev.kind !== "system" && m.kind !== "system" && prev.uid === m.uid && !m.reply && m.ts - prev.ts < 5 * 60_000;
}

const spotifyUserId = (uid: string | null) => (uid?.startsWith("spotify:") ? uid.slice(8) : "");

interface Card {
  m: SalonMsg;
  x: number;
  y: number;
}

function ProfileCard({ card, onClose, compact }: { card: Card; onClose: () => void; compact: boolean }) {
  const { m } = card;
  const spId = spotifyUserId(m.uid);
  const me = m.uid === salon.get().uid;
  const count = salon.get().msgs.filter((x) => x.uid === m.uid && !x.deleted).length;
  return (
    <div class="sl-card-back" onClick={onClose}>
      <div class="sl-card" style={compact ? undefined : { left: `${card.x}px`, top: `${card.y}px` }} onClick={(e) => e.stopPropagation()}>
        <div class="sl-card-banner" style={{ background: `hsl(${hue(m.uid ?? m.name)} 45% 35%)` }} />
        <div class="sl-card-av">
          <Avatar src={m.avatar} name={m.name} uid={m.uid} size={compact ? 52 : 72} />
        </div>
        <b class="sl-card-name">{m.name}</b>
        <span class="sl-card-sub">{me ? "Sen" : `${count} mesaj · Naphian dinleyicisi`}</span>
        <div class="sl-card-acts">
          {spId ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                // tarayıcıda değil, uygulamanın içinde (çarkta ya da kullanıcı sayfasında) açılır
                openUserProfile(spId, m.name, compact);
              }}
            >
              Spotify profilini aç
            </button>
          ) : null}
          {!me ? (
            <button
              type="button"
              class="ghost"
              onClick={() => {
                onClose();
                const last = [...salon.get().msgs].reverse().find((x) => x.uid === m.uid && !x.deleted);
                if (last) (setReply(last), focusInput());
              }}
            >
              Yanıtla
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** Kartın efekt etiketi: "Plak · 16D" */
function fxName(fx: NonNullable<SalonMsg["track"]>["fx"]): string {
  if (!fx) return "";
  const mode = fx.mode !== "off" ? (FX_OPTS.find(([id]) => id === fx.mode)?.[1] ?? "") : "";
  return [mode, fx.d16 ? "16D" : ""].filter(Boolean).join(" · ");
}

function TrackCard({ m }: { m: SalonMsg }) {
  const t = m.track!;
  const fx = fxName(t.fx);
  return (
    <div class={`sl-track ${t.local ? "local" : ""}`}>
      <span class="sl-tcov">{t.image ? <img src={t.image} alt="" loading="lazy" /> : <Icon name={t.local ? "tape" : "note"} size={18} />}</span>
      <span class="sl-tinfo">
        <small>
          {t.local ? "Kasetten dinliyor" : "Şunu dinliyor"}
          {fx ? (
            <em class="sl-tfx" title="Paylaşan bu efektle dinliyordu; çalınca sende de bu efekt açılır">
              <Icon name="fx" size={10} />
              {fx}
            </em>
          ) : null}
        </small>
        <b>{t.name}</b>
        <span>{t.artist}</span>
        {t.dur ? (
          <span class="sl-tbar">
            <i style={{ width: `${Math.min(100, (t.pos / t.dur) * 100)}%` }} />
          </span>
        ) : null}
      </span>
      {t.uri ? (
        <button
          class="sl-tplay"
          title={fx ? `Ben de çal (${fx} efektiyle)` : "Ben de çal"}
          onClick={(e) => {
            e.stopPropagation();
            // paylaşanın efektiyle çal
            if (t.fx && FX_OPTS.some(([id]) => id === t.fx!.mode)) {
              setFx(t.fx.mode as FxMode, t.fx.amount);
              setFx16d(t.fx.d16);
              toast(`EFEKT: ${fx.toLocaleUpperCase("tr-TR")} (PAYLAŞANIN AYARI)`, "info");
            }
            void playUri(t.uri!).catch(() => toast("ÇALINAMADI", "error"));
          }}
        >
          <Icon name="play" size={12} />
        </button>
      ) : (
        <span class="sl-tdur">{fmtDur(t.dur)}</span>
      )}
    </div>
  );
}

export function SalonView({ compact = false }: { compact?: boolean }) {
  const s = useStore(salon, (x) => ({
    status: x.status,
    error: x.error,
    msgs: x.msgs,
    more: x.more,
    loadingMore: x.loadingMore,
    online: x.online,
    sel: x.sel,
    replyTo: x.replyTo,
    uid: x.uid,
    sending: x.sending,
  }));
  const [text, setText] = useState("");
  const [big, setBig] = useState<string | null>(null);
  const [card, setCard] = useState<Card | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const openCard = (e: MouseEvent, m: SalonMsg) => {
    e.stopPropagation();
    const r = rootRef.current?.getBoundingClientRect();
    const x = Math.max(8, Math.min((r ? e.clientX - r.left : 0) + 8, (r?.width ?? 300) - 248));
    const y = Math.max(8, Math.min((r ? e.clientY - r.top : 0) - 20, (r?.height ?? 300) - 240));
    setCard({ m, x, y });
  };
  openImageRef = setBig;
  const listRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const atBottom = useRef(true);

  useEffect(() => {
    setViewing(true);
    // Açılışta bağlanılmadıysa (ör. giriş sonradan yapıldı) ekran açılınca bağlan
    if (salon.get().status === "off") initSalon();
    return () => setViewing(false);
  }, []);

  // Yeni mesaj gelince (kullanıcı en alttaysa) aşağı kay; çarkla seçince seçili mesaj görünsün
  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    if (s.sel >= 0) el.querySelector<HTMLElement>(".sl-msg.on")?.scrollIntoView({ block: "nearest" });
    else if (atBottom.current) el.scrollTop = el.scrollHeight;
  }, [s.msgs.length, s.sel, s.msgs[s.msgs.length - 1]?.id]);

  const onScroll = () => {
    const el = listRef.current;
    if (!el) return;
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    if (el.scrollTop < 60) loadOlder();
  };

  // Eski mesajlar üste eklenince görünen yer kaymasın: en üstteki mesaj ekranda aynı yerde kalır
  const top = useRef<{ node: HTMLElement; at: number } | null>(null);
  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const was = top.current;
    if (was?.node.isConnected && !atBottom.current && salon.get().sel < 0) el.scrollTop += was.node.offsetTop - was.at;
    const node = el.querySelector<HTMLElement>(".sl-msg");
    top.current = node ? { node, at: node.offsetTop } : null;
  }, [s.msgs[0]?.id, s.loadingMore]);

  const submit = (e: Event) => {
    e.preventDefault();
    if (!text.trim()) return;
    if (sendText(text)) {
      setText("");
      atBottom.current = true;
    } else toast("SOHBET BAĞLANTISI YOK", "error");
  };
  const share = () => {
    if (!shareNow()) toast("ŞU AN ÇALAN BİR ŞARKI YOK", "error");
    else atBottom.current = true;
  };
  const pickImage = async (f: File | undefined) => {
    if (!f) return;
    try {
      await sendImage(f);
      atBottom.current = true;
    } catch (e: any) {
      toast(String(e?.message ?? e).toLocaleUpperCase("tr-TR"), "error");
    }
  };

  const selIdx = s.sel < 0 ? s.msgs.length - 1 : s.sel;
  const ready = s.status === "ready";

  return (
    <div class={`salon ${compact ? "compact" : ""}`} ref={rootRef}>
      <div class="sl-head">
        <b>Sohbet</b>
        <span class={`sl-dot ${s.status}`} />
        <span class="sl-online">{ready ? `${s.online} çevrimiçi` : s.status === "error" ? s.error || "Bağlanamadı" : s.status === "off" ? "Kapalı" : "Bağlanıyor…"}</span>
      </div>

      <div class="sl-list" ref={listRef} onScroll={onScroll}>
        {s.loadingMore ? <div class="sl-note">Yükleniyor…</div> : null}
        {!s.msgs.length && ready ? <div class="sl-note">Henüz mesaj yok. İlk sen yaz!</div> : null}
        {s.msgs.map((m, i) =>
          m.kind === "system" ? (
            <div key={m.id} class={`sl-msg sl-sys ${i === selIdx && s.sel >= 0 ? "on" : ""}`}>
              {m.text}
            </div>
          ) : (
            <div
              key={m.id}
              class={`sl-msg ${grouped(s.msgs[i - 1], m) ? "grp" : ""} ${m.uid === s.uid ? "mine" : ""} ${i === selIdx && s.sel >= 0 ? "on" : ""} ${m.deleted ? "del" : ""}`}
              onClick={(e) => {
                salon.set({ sel: i });
                const items = msgActions(m, setBig);
                if (items.length) ui.set({ menu: { x: (e as MouseEvent).clientX, y: (e as MouseEvent).clientY, items } });
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                salon.set({ sel: i });
                const items = msgActions(m, setBig);
                if (items.length) ui.set({ menu: { x: e.clientX, y: e.clientY, items } });
              }}
            >
              {grouped(s.msgs[i - 1], m) ? (
                <span class="sl-gutter">{hhmm(m.ts)}</span>
              ) : (
                <button type="button" class="sl-av" title={`${m.name} profili`} onClick={(e) => openCard(e as MouseEvent, m)}>
                  <Avatar src={m.avatar} name={m.name} uid={m.uid} size={compact ? 26 : 38} />
                </button>
              )}
              <div class="sl-body">
              {grouped(s.msgs[i - 1], m) ? null : (
                <div class="sl-meta">
                  <span class="sl-name" role="link" style={{ "--sl-hue": `hsl(${hue(m.uid ?? m.name)} 70% 58%)` } as any} onClick={(e) => openCard(e as MouseEvent, m)}>
                    {m.name}
                  </span>
                  <span class="sl-time">{hhmm(m.ts)}</span>
                </div>
              )}
              {m.reply ? (
                <div
                  class="sl-quote"
                  onClick={(e) => {
                    e.stopPropagation();
                    const j = s.msgs.findIndex((x) => x.id === m.reply!.id);
                    if (j >= 0) salon.set({ sel: j });
                  }}
                >
                  <Icon name="reply" size={10} />
                  <b>{m.reply.name}</b> {m.reply.deleted ? <i>silindi</i> : m.reply.text || (m.reply.kind === "image" ? "Fotoğraf" : m.reply.kind === "track" ? "Şarkı" : "")}
                </div>
              ) : null}
              {m.deleted ? (
                <div class="sl-text">
                  <i>Bu mesaj silindi</i>
                </div>
              ) : (
                <>
                  {m.track ? <TrackCard m={m} /> : null}
                  {m.image ? (
                    <img
                      class="sl-img"
                      src={imageUrl(m.image)}
                      alt="Fotoğraf"
                      loading="lazy"
                      onLoad={() => {
                        // Fotoğraf sonradan açılınca liste uzar: en alttaysa altta kalsın
                        const el = listRef.current;
                        if (el && atBottom.current && salon.get().sel < 0) el.scrollTop = el.scrollHeight;
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        setBig(imageUrl(m.image));
                      }}
                    />
                  ) : null}
                  {m.text ? <div class="sl-text">{m.text}</div> : null}
                </>
              )}
              </div>
            </div>
          ),
        )}
      </div>

      {s.replyTo ? (
        <div class="sl-replybar">
          <Icon name="reply" size={11} />
          <span>
            <b>{s.replyTo.name}</b> {s.replyTo.text || (s.replyTo.kind === "image" ? "Fotoğraf" : s.replyTo.kind === "track" ? s.replyTo.track?.name : "")}
          </span>
          <button type="button" title="Yanıtı iptal et" onClick={() => setReply(null)}>
            <Icon name="close" size={10} />
          </button>
        </div>
      ) : null}

      <form class="sl-compose" onSubmit={submit}>
        <button type="button" class="sl-btn" title="Dinlediğimi paylaş" disabled={!ready} onClick={share}>
          <Icon name="note" size={compact ? 12 : 15} />
        </button>
        <button type="button" class="sl-btn" title="Fotoğraf gönder" disabled={!ready || s.sending} onClick={() => fileRef.current?.click()}>
          <Icon name="image" size={compact ? 12 : 15} />
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          hidden
          onChange={(e) => {
            const el = e.target as HTMLInputElement;
            void pickImage(el.files?.[0]);
            el.value = "";
          }}
        />
        <input
          id="salon-input"
          class="sl-input"
          placeholder={ready ? (s.replyTo ? "Yanıt yaz…" : "Mesaj yaz…") : "Bağlanıyor…"}
          value={text}
          maxLength={1000}
          disabled={!ready}
          spellcheck={false}
          autocomplete="off"
          onInput={(e) => setText((e.target as HTMLInputElement).value)}
          onKeyDown={(e) => {
            // Çarkın ok/Enter kısayolları yazarken devreye girmesin
            if (e.key === "ArrowUp" || e.key === "ArrowDown" || e.key === "Enter") e.stopPropagation();
            if (e.key === "Escape" && s.replyTo) {
              e.stopPropagation();
              setReply(null);
            }
          }}
          onPaste={(e) => {
            const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith("image/"));
            if (f) {
              e.preventDefault();
              void pickImage(f);
            }
          }}
        />
        <button type="submit" class="sl-btn send" title="Gönder" disabled={!ready || !text.trim()}>
          <Icon name="send" size={compact ? 12 : 15} />
        </button>
      </form>

      {card ? <ProfileCard card={card} compact={compact} onClose={() => setCard(null)} /> : null}

      {big ? <Lightbox src={big} onClose={() => setBig(null)} /> : null}
    </div>
  );
}

/**
 * Büyütülmüş fotoğraf: sohbet panelinin içine sıkışmasın diye bütün pencerenin üstünde açılır
 * (body'ye taşınır; panellerin buzlu camı fixed konumu panelin içine hapsediyordu).
 */
function Lightbox({ src, onClose }: { src: string; onClose: () => void }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [onClose]);
  return createPortal(
    <div class="sl-lightbox" onClick={onClose} role="dialog" aria-label="Fotoğraf" title="Kapatmak için tıkla ya da Esc">
      <img src={src} alt="Fotoğraf" onClick={(e) => e.stopPropagation()} />
      <button class="sl-lb-close" onClick={onClose} title="Kapat (Esc)" aria-label="Kapat">
        ✕
      </button>
    </div>,
    document.body,
  );
}
