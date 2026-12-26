// "Karışımlarıma katma" (Spotify'daki "zevk profilinden çıkar"): seçilen liste, albüm ya da şarkıdan
// dinlenenler karışımlara ve yıl özetindeki sıralamalara girmez.
import { setSetting, settings } from "./settings";
import { toast, type MenuItem } from "./ui";

export const isOffTaste = (uri?: string | null) => !!uri && settings.get().noTaste.includes(uri);

export function tasteItem(uri: string): MenuItem {
  const off = isOffTaste(uri);
  const song = uri.startsWith("spotify:track:");
  return {
    label: off ? "KARIŞIMLARIMA YENİDEN KAT" : "KARIŞIMLARIMA KATMA",
    icon: "spark",
    run: () => {
      const rest = settings.get().noTaste.filter((u) => u !== uri);
      setSetting("noTaste", off ? rest : [...rest, uri]);
      const what = song ? "BU ŞARKI KARIŞIMLARINA" : "BURADAN ÇALDIKLARIN KARIŞIMLARINA";
      toast(`${what} ${off ? "YENİDEN KATILACAK" : "KATILMAYACAK"}`, "ok");
    },
  };
}
