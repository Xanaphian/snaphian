// Dalga'nın kendi 16x16 simgeleri (piksel ızgarasına oturan yollar).
const paths: Record<string, string> = {
  play: "M4 2h2v1h2v1h2v1h2v1h1v2h-1v1h-2v1h-2v1H8v1H6v1H4z",
  pause: "M3 2h4v12H3zM9 2h4v12H9z",
  next: "M2 2h2v1h2v1h2v1h1v1h1V2h3v12h-3v-4H9v1H8v1H6v1H4v1H2z",
  prev: "M14 2h-2v1h-2v1H8v1H7v1H6V2H3v12h3v-4h1v1h1v1h2v1h2v1h2z",
  shuffle: "M1 4h3v1h1v1h1v1h1v1h1V7h1V6h1V5h2V3h1v1h1v1h1v1h-1v1h-1v1h-1V6h-2v1H9v1H8v1h1v1h1v1h2V9h1v1h1v1h1v1h-1v1h-1v1h-1v-2h-2v-1H9v-1H8V9H7v1H6v1H5v1H1v-2h3v-1h1V9h1V8h0V7H5V6H4V6H1z",
  repeat: "M3 4h8V2h1v1h1v1h1v1h-1v1h-1v1h-1V6H5v3H3zM13 12H5v2H4v-1H3v-1H2v-1h1v-1h1V9h1v1h6V7h2z",
  repeatOne: "M3 4h8V2h1v1h1v1h1v1h-1v1h-1v1h-1V6H5v3H3zM13 12H5v2H4v-1H3v-1H2v-1h1v-1h1V9h1v1h6V7h2zM7 7h2v4H8V8H7z",
  heart: "M3 3h3v1h1v1h2V4h1V3h3v1h1v4h-1v1h-1v1h-1v1h-1v1H9v1H7v-1H6v-1H5v-1H4V9H3V8H2V4h1z",
  heartOutline: "M3 3h3v1h1v1h2V4h1V3h3v1h1v4h-1v1h-1v1h-1v1h-1v1H9v1H7v-1H6v-1H5v-1H4V9H3V8H2V4h1zm0 1v4h1v1h1v1h1v1h1v1h2v-1h1v-1h1V9h1V8h1V4h-3v1H9v1H7V5H6V4z",
  home: "M7 1h2v1h1v1h1v1h1v1h1v1h1v2h-1v7H9v-4H7v4H3V8H2V6h1V5h1V4h1V3h1V2h1z",
  search: "M5 1h4v1h1v1h1v1h1v4h-1v1h-1v1h1v1h1v1h1v1h1v1h1v2h-2v-1h-1v-1h-1v-1h-1v-1H9v1H5V9H4V8H3V4h1V3h1V2zm0 2v1H4v4h1v1h4V8h1V4H9V3z",
  library: "M2 2h3v12H2zM6 2h3v12H6zM10 3h2v1h1v3h1v3h1v3h-2v1h-1v-3h-1V7h-1V4h-1z",
  tape: "M1 3h14v10H1zm2 2v4h10V5zm1 1h2v2H4zm6 0h2v2h-2zM5 11h6v1H5z",
  queue: "M2 3h9v2H2zM2 7h9v2H2zM2 11h6v2H2zM12 10h1v1h1v1h1v1h-1v1h-1v1h-1z",
  lyrics: "M2 2h12v9H8v1H7v1H6v1H5v-3H2zm2 2v1h8V4zm0 3v1h6V7z",
  settings: "M7 1h2v2h1v1h2V3h1v2h-1v2h2v2h-2v2h1v2h-1v-1h-2v1H9v2H7v-2H6v-1H4v1H3v-2h1V9H2V7h2V5H3V3h1v1h2V3h1zm0 5v1H6v2h1v1h2V9h1V7H9V6z",
  stats: "M2 13h12v1H2zM3 8h2v5H3zM7 4h2v9H7zM11 6h2v7h-2z",
  expand: "M1 1h5v2H3v3H1zM10 1h5v5h-2V3h-3zM1 10h2v3h3v2H1zM13 10h2v5h-5v-2h3z",
  mini: "M1 2h14v12H1zm2 2v8h10V4zm5 4h4v3H8z",
  power: "M7 1h2v7H7zM4 3h2v2H5v1H4v4h1v1h1v1h4v-1h1v-1h1V6h-1V5h-1V3h2v1h1v1h1v6h-1v1h-1v1h-1v1H5v-1H4v-1H3v-1H2V5h1V4h1z",
  pin: "M5 1h6v2h-1v4h2v2H9v6H7V9H4V7h2V3H5z",
  plus: "M7 2h2v5h5v2H9v5H7V9H2V7h5z",
  minus: "M2 7h12v2H2z",
  close: "M3 2h2v1h1v1h1v1h2V4h1V3h1V2h2v2h-1v1h-1v1H9v1H8v2h1v1h1v1h1v1h1v2h-2v-1h-1v-1H8v-1H7v1H6v1H5v1H3v-2h1v-1h1v-1h1V9h1V7H6V6H5V5H4V4H3z",
  back: "M9 2h2v2h-1v1H9v1H8v1H7v2h1v1h1v1h1v1h1v2H9v-1H8v-1H7v-1H6V9H5V7h1V6h1V5h1V4h1z",
  forward: "M7 2H5v2h1v1h1v1h1v1h1v2H8v1H7v1H6v1H5v2h2v-1h1v-1h1v-1h1V9h1V7h-1V6H9V5H8V4H7z",
  volume: "M2 6h3V5h1V4h1V3h1v10H7v-1H6v-1H5v-1H2zM10 5h1v1h1v4h-1v1h-1zM12 3h1v1h1v8h-1v1h-1z",
  mute: "M2 6h3V5h1V4h1V3h1v10H7v-1H6v-1H5v-1H2zM10 6h1v1h1V6h1v1h1v1h-1v1h1v1h-1v-1h-1v1h-1V9h-1V8h1V7h-1z",
  more: "M3 7h2v2H3zM7 7h2v2H7zM11 7h2v2h-2z",
  panel: "M1 2h14v12H1zm1 1v10h8V3zm9 0v10h3V3z",
  moon: "M6 1h3v1H8v1H7v2H6v4h1v2h1v1h1v1h3v1h-1v1H9v1H6v-1H4v-1H3v-1H2v-2H1V5h1V3h1V2h1V1z",
  external: "M3 3h5v2H5v6h6V8h2v5H3zM9 1h6v6h-2V5h-1v1h-1v1h-1v1H9v1H8V8H7V7h1V6h1V5h1V4h1V3H9z",
  disc: "M5 1h6v1h2v2h1v2h1v4h-1v2h-1v2h-2v1H5v-1H3v-2H2v-2H1V6h1V4h1V2h2zm2 5v1H6v2h1v1h2V9h1V7H9V6z",
  mic: "M6 1h4v1h1v6h-1v1H6V8H5V2h1zM3 6h1v2h1v1h1v1h4V9h1V8h1V6h1v3h-1v1h-1v1H9v2h2v1H5v-1h2v-2H5v-1H4V9H3z",
  fx: "M2 9h2V7h2v4h2V5h2v6h2V7h2v2h2v1h-3v2h-2v2H8v-2H6v-2H4v1H2z",
  folder: "M1 3h5v1h1v1h8v8H1zm1 3v6h12V6z",
  drag: "M5 3h2v2H5zM9 3h2v2H9zM5 7h2v2H5zM9 7h2v2H9zM5 11h2v2H5zM9 11h2v2H9z",
  refresh: "M7 1h4v1h1v1h1V1h1v5h-5V5h2V4h-1V3H7v1H5v1H4v2H3v2h1v2h1v1h2v1h2v-1h2v-1h1V9h2v2h-1v1h-1v1h-1v1H9v1H7v-1H5v-1H4v-1H3v-1H2V9H1V7h1V5h1V4h1V3h1V2h2z",
  check: "M13 3h2v2h-1v1h-1v1h-1v1h-1v1h-1v1H9v1H8v1H7v1H6v-1H5v-1H4V9H3V8H2V6h2v1h1v1h1v1h1V8h1V7h1V6h1V5h1V4h1z",
  star: "M7 1h2v3h1v1h4v2h-1v1h-1v1h-1v1h1v3h-2v-1H9v-1H7v1H6v1H4v-3h1v-1H4V9H3V8H2V7H1V5h4V4h1V1z",
  podcast: "M6 1h4v1h1v1h1v2h1v3h-1v2h-1v-1h-1V5H9V4H7v1H6v3H5v1H4v1H3V8H2V5h1V3h1V2h2zm1 6h2v2h1v5H6V9h1z",
};

export function Icon({ name, size = 16, class: cls = "" }: { name: keyof typeof paths | string; size?: number; class?: string }) {
  const d = paths[name] ?? paths.more;
  return (
    <svg class={`ico ${cls}`} width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" shape-rendering="crispEdges">
      <path d={d} fill="currentColor" fill-rule="evenodd" />
    </svg>
  );
}
