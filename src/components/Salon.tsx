// Salon ekranı: çarkın küçük ekranında (compact) ve Standart görünümün sağ panelinde kullanılır.
import { useEffect, useRef, useState } from "preact/hooks";
import { useStore } from "../lib/store";
import { ui, toast, type MenuItem } from "../lib/ui";
import { addToSpotifyQueue, playUri } from "../lib/player";
import {
  deleteMsg,
  imageUrl,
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

function TrackCard({ m }: { m: SalonMsg }) {
  const t = m.track!;
  return (
    <div class={`sl-track ${t.local ? "local" : ""}`}>
      <span class="sl-tcov">{t.image ? <img src={t.image} alt="" loading="lazy" /> : <Icon name={t.local ? "tape" : "note"} size={18} />}</span>
      <span class="sl-tinfo">
        <small>{t.local ? "Kasetten dinliyor" : "Şunu dinliyor"}</small>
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
          title="Ben de çal"
          onClick={(e) => {
            e.stopPropagation();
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
  openImageRef = setBig;
  const listRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const atBottom = useRef(true);

  useEffect(() => {
    setViewing(true);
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
    if (el.scrollTop < 60) {
      const h = el.scrollHeight;
      loadOlder();
      // eski mesajlar üste eklenince görünen yer kaymasın
      requestAnimationFrame(() => requestAnimationFrame(() => el.scrollHeight > h && (el.scrollTop += el.scrollHeight - h)));
    }
  };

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
    <div class={`salon ${compact ? "compact" : ""}`}>
      <div class="sl-head">
        <b>Sohbet</b>
        <span class={`sl-dot ${s.status}`} />
        <span class="sl-online">{ready ? `${s.online} çevrimiçi` : s.status === "error" ? s.error || "Bağlanamadı" : "Bağlanıyor…"}</span>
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
              class={`sl-msg ${m.uid === s.uid ? "mine" : ""} ${i === selIdx && s.sel >= 0 ? "on" : ""} ${m.deleted ? "del" : ""}`}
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
              <div class="sl-meta">
                <span class="sl-name" style={{ color: `hsl(${hue(m.uid ?? m.name)} 70% 68%)` }}>
                  {m.name}
                </span>
                <span class="sl-time">{hhmm(m.ts)}</span>
              </div>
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
            if (e.key === "ArrowUp" || e.key === "ArrowDown") e.stopPropagation();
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

      {big ? (
        <div class="sl-lightbox" onClick={() => setBig(null)} title="Kapatmak için tıkla">
          <img src={big} alt="Fotoğraf" />
        </div>
      ) : null}
    </div>
  );
}
