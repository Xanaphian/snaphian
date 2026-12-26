// "Karışım kur" penceresi: tür, yıl, tanıdıklık ve uzunluk seçilir, sonuç karışım sayfasında açılır.
import { useEffect, useState } from "preact/hooks";
import { DECADES, PICK_GENRES, pickId, readPick, type Known, type MixPick } from "../lib/customMix";
import { decadeName } from "../lib/discover";
import { topFamilies } from "../lib/genres";
import { sp } from "../lib/spotify";
import { settings } from "../lib/settings";
import { go } from "../lib/ui";
import { Icon } from "./Icon";
import { Segmented } from "./SettingBits";

export const MIX_EVENT = "naphian-mix";

const KNOWN: [Known, string][] = [
  ["fav", "Sevdiklerim"],
  ["mix", "Karışık"],
  ["new", "Yeni şarkılar"],
];
const SIZES = [
  [20, "20"],
  [30, "30"],
  [50, "50"],
] as const;

export function MixMaker({ from, onDone }: { from?: string; onDone: () => void }) {
  const [p, setP] = useState<MixPick>(() => readPick(from ? from.slice(7) : ""));
  // Çok dinlediğin türler başta dursun
  const [genres, setGenres] = useState(PICK_GENRES);
  useEffect(() => {
    sp.topArtists("medium_term").then(
      (r) => {
        const top = topFamilies(r.items, 6);
        setGenres([...top, ...PICK_GENRES.filter((g) => !top.includes(g))]);
      },
      () => {},
    );
  }, []);
  const chip = (key: string | number, on: boolean, label: string, run: () => void) => (
    <button key={key} type="button" class={`chip ${on ? "on" : ""}`} aria-pressed={on} onClick={run}>
      {label}
    </button>
  );
  const make = () => {
    onDone();
    const id = pickId(p);
    // Çark'ta sayfa yok: kendi ekranında açar (Wheel.tsx dinler)
    if (settings.get().wheelMode) window.dispatchEvent(new CustomEvent(MIX_EVENT, { detail: id }));
    else go({ page: "mix", id });
  };
  return (
    <div class="mix-maker">
      <h3>Tür</h3>
      <div class="chips">
        {chip("", !p.genre, "Hepsi", () => setP({ ...p, genre: "" }))}
        {genres.map((g) => chip(g, p.genre === g, g, () => setP({ ...p, genre: g })))}
      </div>
      <h3>Yıllar</h3>
      <div class="chips">
        {chip(0, !p.decade, "Hepsi", () => setP({ ...p, decade: 0 }))}
        {DECADES.map((d) => chip(d, p.decade === d, decadeName(d), () => setP({ ...p, decade: d })))}
      </div>
      <div class="mm-row">
        <Segmented value={p.known} options={KNOWN} onChange={(known) => setP({ ...p, known })} />
        <Segmented value={p.size} options={SIZES} onChange={(size) => setP({ ...p, size })} hint={(n) => `${n} şarkı`} />
      </div>
      <button class="btn primary big" onClick={make}>
        <Icon name="spark" /> Karışımı kur
      </button>
    </div>
  );
}
