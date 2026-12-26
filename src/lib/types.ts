// Spotify Web API'den gelen verinin uygulamada kullandığımız sade hâli.

export interface Img {
  url: string;
  width?: number | null;
  height?: number | null;
}

export interface ArtistRef {
  id: string;
  name: string;
  uri: string;
}

export interface AlbumRef {
  id: string;
  name: string;
  uri: string;
  images: Img[];
  release_date?: string;
  album_type?: string;
  artists?: ArtistRef[];
  total_tracks?: number;
}

export interface Track {
  id: string;
  uri: string;
  name: string;
  artists: ArtistRef[];
  album?: AlbumRef;
  duration_ms: number;
  explicit?: boolean;
  type: "track" | "episode";
  added_at?: string;
  /** Listeye ekleyenin kullanıcı kimliği (ortak listelerde). */
  added_by?: string;
  track_number?: number;
  disc_number?: number;
  /** Liste içindeki sırası (çıkarma ve sıralama için). */
  pos?: number;
  /** Podcast bölümleri için. */
  show?: { id: string; name: string; uri: string };
  images?: Img[];
  resume_ms?: number;
  fully_played?: boolean;
  release_date?: string;
  description?: string;
  playable?: boolean;
}

export interface Playlist {
  id: string;
  uri: string;
  name: string;
  description?: string;
  images: Img[];
  owner: { id: string; display_name?: string };
  public?: boolean | null;
  collaborative?: boolean;
  total?: number;
  snapshot_id?: string;
}

export interface Artist {
  id: string;
  uri: string;
  name: string;
  images: Img[];
  genres?: string[];
}

export interface Album extends AlbumRef {
  tracks: Track[];
  label?: string;
  copyrights?: { text: string }[];
}

export interface Show {
  id: string;
  uri: string;
  name: string;
  publisher?: string;
  description?: string;
  images: Img[];
  total_episodes?: number;
}

export interface User {
  id: string;
  display_name?: string;
  images?: Img[];
  uri: string;
}

export interface Page<T> {
  items: T[];
  total: number;
  next: string | null;
  offset: number;
}

export type Theme = {
  id: string;
  name: string;
  light?: boolean;
  /** Ayarlardan seçilebilen yeni tarz (açılışta Hi-Fi'ya döndürülmez) */
  pickable?: boolean;
  animated?: boolean;
  /** piksel kenarlıklı, piksel yazılı tema */
  pixel?: boolean;
  /** Hi-Fi Raf: rack üniteli tam yerleşim */
  rack?: boolean;
};
