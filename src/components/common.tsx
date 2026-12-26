import { Component, type ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { openCollectionMenu } from "../lib/collectionMenu";
import { Icon } from "./Icon";
import { upper } from "../lib/format";
import { logLine } from "../lib/tauri";
import { net } from "../lib/spotify";

export function Cover({ src, size = 48, round = false, label = "", class: cls = "" }: { src?: string | null; size?: number | string; round?: boolean; label?: string; class?: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  const s = typeof size === "number" ? `${size}px` : size;
  return (
    <div class={`cover ${round ? "round" : ""} ${cls}`} style={{ width: s, height: s }}>
      {src && !failed ? (
        <img src={src} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setFailed(true)} />
      ) : (
        <div class="cover-empty">
          <Icon name="disc" size={20} />
          {label ? <span>{upper(label).slice(0, 2)}</span> : null}
        </div>
      )}
    </div>
  );
}

export function Card({
  img,
  title,
  sub,
  round,
  onOpen,
  onPlay,
  uri,
}: {
  img?: string;
  title: string;
  sub?: string;
  round?: boolean;
  onOpen: () => void;
  onPlay?: () => void;
  /** Spotify adresi: verilirse sağ tık menüsü kendiliğinden gelir */
  uri?: string;
}) {
  return (
    <div class="card" tabIndex={0} onClick={onOpen} onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && onOpen()} onContextMenu={uri ? (e) => openCollectionMenu(e, uri, title) : undefined} title={title}>
      <div class="card-art">
        <Cover src={img} size="100%" round={round} label={title} />
        {onPlay ? (
          <button
            class="card-play"
            title="Çal"
            onClick={(e) => {
              e.stopPropagation();
              onPlay();
            }}
          >
            <Icon name="play" />
          </button>
        ) : null}
      </div>
      <div class="card-title">{title}</div>
      {sub ? <div class="card-sub">{sub}</div> : null}
    </div>
  );
}

/** Tek sıra kartlar; fazlası "TÜMÜ" ile açılır. */
export function Shelf({ title, children, count, more }: { title: string; children: ComponentChildren; count?: number; more?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <section class={`shelf ${open ? "open" : ""}`}>
      <header class="shelf-head">
        {/* Büyük harfle yazılmış başlıklar CSS ile cümle düzenine çevrilir; zaten düzgün yazılmışsa dokunulmaz */}
        <h2 class={title === title.toLocaleUpperCase("tr-TR") ? "" : "keep"}>{title}</h2>
        {more ? (
          <button class="link" onClick={more}>
            Tümünü göster
          </button>
        ) : count && count > 6 ? (
          <button class="link" onClick={() => setOpen(!open)}>
            {open ? "DARALT" : "TÜMÜNÜ GÖSTER"}
          </button>
        ) : null}
      </header>
      <div class="grid">{children}</div>
    </section>
  );
}

export function Skeleton({ rows = 8 }: { rows?: number }) {
  return (
    <div class="skeleton">
      {Array.from({ length: rows }, (_, i) => (
        <div class="sk-row" key={i} style={{ animationDelay: `${i * 60}ms` }}>
          <div class="sk-box" />
          <div class="sk-lines">
            <div class="sk-line" style={{ width: `${40 + ((i * 17) % 40)}%` }} />
            <div class="sk-line short" style={{ width: `${20 + ((i * 13) % 25)}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function SkeletonGrid({ n = 6 }: { n?: number }) {
  return (
    <div class="grid">
      {Array.from({ length: n }, (_, i) => (
        <div class="card sk-card" key={i}>
          <div class="sk-box sq" />
          <div class="sk-line" />
        </div>
      ))}
    </div>
  );
}

export function Empty({ icon = "disc", title, children }: { icon?: string; title: string; children?: ComponentChildren }) {
  return (
    <div class="empty">
      <Icon name={icon} size={32} />
      <div class="empty-title">{title}</div>
      {children ? <div class="empty-body">{children}</div> : null}
    </div>
  );
}

export function ErrorBox({ error, retry }: { error: unknown; retry?: () => void }) {
  const msg = error && typeof error === "object" && "message" in error ? String((error as any).message) : String(error);
  return (
    <div class="error-box">
      <span class="lcd warn">{upper(msg).slice(0, 220)}</span>
      {retry ? (
        <button class="btn sm" onClick={retry}>
          TEKRAR DENE
        </button>
      ) : null}
    </div>
  );
}

/** Uzun yazıyı VFD ekranındaki gibi kaydırır (sığmıyorsa). */
export function Marquee({ text, class: cls = "" }: { text: string; class?: string }) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLSpanElement>(null);
  const [scroll, setScroll] = useState(0);
  useEffect(() => {
    const check = () => {
      if (!outer.current || !inner.current) return;
      const over = inner.current.scrollWidth - outer.current.clientWidth;
      setScroll(over > 4 ? over : 0);
    };
    check();
    const ro = new ResizeObserver(check);
    if (outer.current) ro.observe(outer.current);
    return () => ro.disconnect();
  }, [text]);
  return (
    <div class={`marquee ${cls}`} ref={outer}>
      <span
        ref={inner}
        class={scroll ? "scrolling" : ""}
        style={scroll ? ({ "--mq": `-${scroll}px`, "--mq-dur": `${Math.max(6, scroll / 18)}s` } as any) : undefined}
      >
        {text}
      </span>
    </div>
  );
}

/** Hata, internet dönünce kendiliğinden yeniden denensin (`failed` doğruyken). */
export function useRetryOnline(failed: boolean, retry: () => void) {
  const run = useRef(retry);
  run.current = retry;
  useEffect(() => {
    if (!failed) return;
    const from = net.get().back;
    return net.sub(() => net.get().back !== from && run.current());
  }, [failed]);
}

export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]): { data: T | undefined; error: unknown; loading: boolean; reload: () => void; setData: (d: T) => void } {
  const [state, setState] = useState<{ data: T | undefined; error: unknown; loading: boolean }>({ data: undefined, error: null, loading: true });
  const [n, setN] = useState(0);
  useEffect(() => {
    let alive = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    fn().then(
      (data) => alive && setState({ data, error: null, loading: false }),
      (error) => alive && setState({ data: undefined, error, loading: false }),
    );
    return () => {
      alive = false;
    };
  }, [...deps, n]);
  useRetryOnline(!!state.error, () => setN((x) => x + 1));
  return { ...state, reload: () => setN((x) => x + 1), setData: (d: T) => setState({ data: d, error: null, loading: false }) };
}

export function Toggle({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <button class={`toggle ${value ? "on" : ""}`} role="switch" aria-checked={value} onClick={() => onChange(!value)}>
      <span class="toggle-led" />
      {label ?? (value ? "AÇIK" : "KAPALI")}
    </button>
  );
}

/**
 * Bir bölümün çizimi hata verirse yalnızca o bölüm yedek görünüme düşer. Sınır olmadan tek bir
 * hata bütün uygulamanın çizimini yarıda keser: eski paneller ekranda asılı kalır, alt çubuk
 * yerinden kayar (ör. sohbet panelini kapatınca görülen bozuk düzen).
 * `fallback` yedek görünümü çizer; `retry` bölümü yeniden dener.
 */
export class Guard extends Component<{ name: string; fallback?: (retry: () => void) => ComponentChildren; children?: ComponentChildren }, { err: boolean }> {
  state = { err: false };
  componentDidCatch(e: unknown) {
    logLine(`[ui] ${this.props.name} çizilemedi: ${String((e as any)?.stack ?? e).slice(0, 600)}`);
    this.setState({ err: true });
  }
  retry = () => this.setState({ err: false });
  render() {
    if (this.state.err) return this.props.fallback ? this.props.fallback(this.retry) : null;
    return this.props.children;
  }
}
