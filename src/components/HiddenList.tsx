// Gizlenen şarkı ve sanatçıların listesi (Ayarlar > Görünüm > Çalma ve Çark menüsünden açılır).
import { showArtist, showTrack } from "../lib/hidden";
import { settings } from "../lib/settings";
import { useStore } from "../lib/store";
import { Icon } from "./Icon";

export function HiddenList() {
  const { t, a } = useStore(settings, (s) => ({ t: s.hiddenTracks, a: s.hiddenArtists }));
  if (!t.length && !a.length) return <div class="dim">Gizlediğin bir şey yok. Bir şarkıya sağ tıklayıp "Bu şarkıyı gizle" ya da "Sanatçıyı gizle" diyebilirsin.</div>;
  const row = (key: string, icon: string, name: string, sub: string, show: () => void) => (
    <div class="hid-row" key={key}>
      <Icon name={icon} size={16} />
      <span class="tt">
        <span class="t-name">{name}</span>
        <span class="t-artist">{sub}</span>
      </span>
      <button class="btn sm" onClick={show}>
        Göster
      </button>
    </div>
  );
  return (
    <div class="hid-list">
      {a.map((x) => row(`a:${x.uri ?? x.name}`, "mic", x.name, "Sanatçı", () => showArtist(x)))}
      {t.map((x) => row(x.uri, "note", x.name || "Adsız şarkı", x.artist, () => showTrack(x.uri)))}
    </div>
  );
}
