// Yıl özeti sayfası (Spotify Wrapped gibi): dakikalar, en çok dinlenenler, saatler ve paylaşılacak görsel.
import { useMemo, useState } from "preact/hooks";
import type { Artist } from "../lib/types";
import { bestImage, sp } from "../lib/spotify";
import { Cover, Empty, useAsync } from "../components/common";
import { Icon } from "../components/Icon";
import { history } from "../lib/history";
import { library } from "../lib/library";
import { listenerType, listeningAge, recapImage, recapOf, recapYears, tally, type Recap } from "../lib/recap";
import { settings } from "../lib/settings";
import { useStore } from "../lib/store";
import { playSpotify } from "../lib/player";
import { copyImage, saveImage } from "../lib/image";
import { go, toast, toastError } from "../lib/ui";

/** Yerel kayıt bundan azsa en çok dinlenenler Spotify'dan alınır. */
const FEW = 30;
const nf = (n: number) => n.toLocaleString("tr-TR");
const dayName = (d: Date) => d.toLocaleDateString("tr-TR", { day: "numeric", month: "long", weekday: "long" });

/** Son 4 hafta, 6 ay ve bir yılın sanatçıları karşılaştırılır: kim yeni, kim hep var, kim geride kaldı. */
function TasteShift() {
  const { data } = useAsync(
    () =>
      Promise.all(["short_term", "medium_term", "long_term"].map((r) => sp.topArtists(r).then((p) => p.items.filter(Boolean)))).then(([s, m, l]) => {
        const has = (list: Artist[], a: Artist) => list.some((x) => x.id === a.id);
        return [
          ["Yeni gözdelerin", "Son 4 haftada öne çıktı", s.slice(0, 25).filter((a) => !has(l, a))],
          ["Vazgeçmediklerin", "Hem bu ay hem bütün yıl", s.slice(0, 20).filter((a) => has(l.slice(0, 20), a))],
          ["Ara verdiklerin", "Yıl boyunca vardı, bu aralar yok", l.slice(0, 25).filter((a) => !has(s, a) && !has(m.slice(0, 15), a))],
        ] as [string, string, Artist[]][];
      }),
    [],
  );
  const cols = (data ?? []).filter(([, , l]) => l.length);
  if (!cols.length) return null;
  return (
    <section class="rc-card rc-shift">
      <h2 class="keep">Zevkin nasıl değişti</h2>
      <div class="rc-cols">
        {cols.map(([title, note, list]) => (
          <div key={title}>
            <b>{title}</b>
            <p class="dim">{note}</p>
            {list.slice(0, 4).map((a) => (
              <button class="rc-row" key={a.id} onClick={() => go({ page: "artist", id: a.id })}>
                <Cover src={bestImage(a.images, 100)} size={40} round label={a.name} />
                <span class="tt">
                  <span class="t-name">{a.name}</span>
                </span>
              </button>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}

export function RecapPage() {
  const now = new Date();
  const plays = useMemo(() => history(), []);
  const all = useMemo(() => recapYears(plays), []);
  const tabs = useMemo(() => [...Object.keys(all).map(Number).sort((a, b) => b - a), "ay" as const, "hafta" as const], []);
  const [tab, setTab] = useState<number | "ay" | "hafta">(tabs[0]);
  const me = useStore(library, (s) => s.me);
  const name = useStore(settings, (s) => s.profileName) || me?.display_name || "";
  const [busy, setBusy] = useState(false);

  // Hafta pazartesi başlar; geçen haftanın aynı gününe ve saatine kadarki dakikasıyla karşılaştırılır
  const week0 = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7)).getTime();
  const lastWeek = useMemo(() => {
    const d = new Date(week0);
    const from = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 7).getTime();
    return Math.round(plays.filter((p) => p.at >= from && p.at < from + (Date.now() - week0)).reduce((s, p) => s + p.ms, 0) / 60000);
  }, []);
  const local: Recap | null = useMemo(() => {
    if (typeof tab === "number") return all[tab] ? recapOf(all[tab], tab) : null;
    const from = tab === "ay" ? new Date(now.getFullYear(), now.getMonth(), 1).getTime() : week0;
    const month = plays.filter((p) => p.at >= from);
    return month.length ? recapOf(tally(month), now.getFullYear()) : null;
  }, [tab]);
  // Haftada az dinlemek olağan: yalnız gerçekten boşsa Spotify'a bakılır
  const few = !local || (tab !== "hafta" && local.plays < FEW);
  // Naphian yeni kurulduysa: Spotify'ın kendi "en çok dinlenenler" listesi (yıl ya da son 4 hafta)
  const range = typeof tab === "number" ? "long_term" : "short_term";
  const spot = useAsync(() => (few ? Promise.all([sp.topTracks(range), sp.topArtists(range)]) : Promise.resolve(null)), [few, range]);
  const r: Recap | null = useMemo(() => {
    if (!local) return null;
    if (!spot.data) return local;
    const [t, a] = spot.data;
    // Spotify'da da sıralama yoksa (yeni hesap) Naphian'ın kendi kaydı kalsın
    return {
      ...local,
      ...(t.items.length ? { tracks: t.items.slice(0, 5).map((x) => ({ uri: x.uri, name: x.name, artist: x.artists.map((y) => y.name).join(", "), cover: bestImage(x.album?.images, 300) ?? "", n: 0 })) } : {}),
      ...(a.items.length ? { artists: a.items.slice(0, 5).map((x) => ({ name: x.name, n: 0, minutes: 0, cover: bestImage(x.images, 300) ?? "" })) } : {}),
    };
  }, [local, spot.data]);

  const title = tab === "hafta" ? "bu haftaki özetin" : tab === "ay" ? `${now.toLocaleDateString("tr-TR", { month: "long" })} özetin` : `${tab} özetin`;
  const share = async (how: "save" | "copy") => {
    if (!r || busy) return;
    setBusy(true);
    try {
      const make = recapImage(r, title[0].toLocaleUpperCase("tr-TR") + title.slice(1), name);
      if (how === "copy") {
        await copyImage(make);
        toast("GÖRSEL KOPYALANDI, İSTEDİĞİN YERE YAPIŞTIR", "ok");
      } else if (await saveImage(await make, `Naphian ${title}.png`)) toast("GÖRSEL KAYDEDİLDİ", "ok");
    } catch (e) {
      toastError(e);
    }
    setBusy(false);
  };

  const age = useAsync(() => (typeof tab === "number" ? sp.topTracks("long_term").then((p) => listeningAge(p.items.filter(Boolean))) : Promise.resolve(null)), [typeof tab === "number"]);

  const maxH = r ? Math.max(1, ...r.hours) : 1;
  const type = r ? listenerType(r.peakHour) : null;
  return (
    <div class="page recap">
      <div class="tabs">
        {tabs.map((t) => (
          <button key={t} class={`tab ${tab === t ? "on" : ""}`} onClick={() => setTab(t)}>
            {t === "ay" ? "Bu ay" : t === "hafta" ? "Bu hafta" : t}
          </button>
        ))}
      </div>
      {!r ? (
        <Empty icon="spark" title="ÖZETİN HENÜZ HAZIR DEĞİL">
          Naphian'da şarkı dinledikçe burada dakikaların, en çok dinlediklerin ve paylaşabileceğin bir görsel birikir.
        </Empty>
      ) : (
        <>
          <section class="rc-hero">
            <span class="rc-kick">{name ? `${name}, ` : ""}{title}</span>
            <b class="rc-big">{nf(r.minutes)}</b>
            <span class="rc-unit">dakika müzik dinledin</span>
            <span class="rc-since">
              {nf(r.plays)} dinleme · {nf(r.trackCount)} farklı şarkı · {nf(r.artistCount)} sanatçı
            </span>
            {tab === "hafta" && lastWeek ? (
              <span class="rc-since">
                Geçen hafta bu zamana kadar {nf(lastWeek)} dakikaydı
                {r.minutes !== lastWeek ? `, ${nf(Math.abs(r.minutes - lastWeek))} dakika ${r.minutes > lastWeek ? "daha çok" : "daha az"}` : ""}
              </span>
            ) : null}
            <div class="rc-acts">
              <button class="btn primary" disabled={busy} onClick={() => share("save")}>
                <Icon name="image" /> Görseli kaydet
              </button>
              <button class="btn" disabled={busy} onClick={() => share("copy")}>
                <Icon name="share" /> Görseli kopyala
              </button>
            </div>
          </section>
          <div class="rc-grid">
            <section class="rc-card">
              <h2 class="keep">En çok dinlediğin şarkılar</h2>
              {r.tracks.map((t, i) => (
                <button class="rc-row" key={t.uri} disabled={!t.uri.startsWith("spotify:")} title="Çal" onClick={() => playSpotify({ uris: r.tracks.map((x) => x.uri).filter((u) => u.startsWith("spotify:")), startUri: t.uri })}>
                  <span class="rc-n">{i + 1}</span>
                  <Cover src={t.cover} size={44} label={t.name} />
                  <span class="tt">
                    <span class="t-name">{t.name}</span>
                    <span class="t-artist">{t.artist}</span>
                  </span>
                  {t.n ? <span class="rc-v">{nf(t.n)} kez</span> : null}
                </button>
              ))}
            </section>
            <section class="rc-card">
              <h2 class="keep">En çok dinlediğin sanatçılar</h2>
              {r.artists.map((a, i) => (
                <button class="rc-row" key={a.name} title="Ara" onClick={() => go({ page: "search", q: a.name })}>
                  <span class="rc-n">{i + 1}</span>
                  <Cover src={a.cover} size={44} round label={a.name} />
                  <span class="tt">
                    <span class="t-name">{a.name}</span>
                  </span>
                  {a.minutes ? <span class="rc-v">{nf(a.minutes)} dk</span> : null}
                </button>
              ))}
            </section>
            <section class="rc-card">
              <h2 class="keep">{type!.name}</h2>
              <p class="dim">
                {type!.text} En çok saat {String(r.peakHour).padStart(2, "0")}.00 civarında dinledin.
              </p>
              <div class="rc-hours" role="img" aria-label="Saatlere göre dinleme">
                {r.hours.map((h, i) => (
                  <i key={i} class={i === r.peakHour ? "top" : ""} style={{ height: `${Math.max(3, (h / maxH) * 100)}%` }} title={`${String(i).padStart(2, "0")}.00: ${nf(Math.round(h / 60000))} dk`} />
                ))}
              </div>
              <div class="rc-axis">
                <span>00</span>
                <span>06</span>
                <span>12</span>
                <span>18</span>
                <span>23</span>
              </div>
            </section>
            <section class="rc-card rc-facts">
              <h2 class="keep">Rekorların</h2>
              {r.best ? (
                <p>
                  <b>{nf(r.best.minutes)} dakika</b>
                  <span class="dim">En çok dinlediğin gün: {dayName(r.best.date)}</span>
                </p>
              ) : null}
              {age.data ? (
                <p>
                  <b>{age.data.age} yaş</b>
                  <span class="dim">
                    Dinleme yaşın: en çok {age.data.from} ile {age.data.from + 4} arasında çıkan şarkıları açıyorsun
                  </span>
                </p>
              ) : null}
              <p>
                <b>{nf(r.streak)} gün</b>
                <span class="dim">Art arda müzik dinlediğin en uzun dönem</span>
              </p>
            </section>
            {typeof tab === "number" ? <TasteShift /> : null}
          </div>
          <p class="note">
            Dakikalar Naphian'da {new Date(r.since).toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" })} tarihinden beri 30 saniyeden uzun dinlediklerinden sayılır ve bu bilgisayardan çıkmaz.
            {few && spot.data ? ` Kayıt henüz az olduğu için şarkı ve sanatçı listeleri Spotify'ın ${typeof tab === "number" ? "son bir yıllık" : "son 4 haftalık"} sıralamasıdır.` : ""}
          </p>
        </>
      )}
    </div>
  );
}
