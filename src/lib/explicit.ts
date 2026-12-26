// Müstehcen işaretli şarkılar (Spotify'daki "E"). Ses motoru çalan şarkının işaretini vermez;
// listelerde ve aramada görülenler burada tutulur, bilinmeyen tek tek sorulur (hiddenSkip.ts).
const known = new Map<string, boolean>();
const MAX = 20000;

export function noteExplicit(uri: string, explicit: boolean | undefined) {
  if (explicit === undefined || known.get(uri) === explicit) return;
  if (known.size >= MAX) known.clear();
  known.set(uri, explicit);
}

/** Bilinmiyorsa undefined. */
export const isExplicit = (uri: string) => known.get(uri);
