// Küçük, bağımlılıksız durum deposu. Preact hook'u ile bileşenler yalnızca
// seçtikleri parça değişince yeniden çizilir.
import { useEffect, useRef, useState } from "preact/hooks";

export interface Store<T> {
  get(): T;
  set(patch: Partial<T> | ((s: T) => Partial<T>)): void;
  sub(fn: () => void): () => void;
}

export function createStore<T extends object>(initial: T): Store<T> {
  let state = initial;
  const subs = new Set<() => void>();
  return {
    get: () => state,
    set(patch) {
      const p = typeof patch === "function" ? patch(state) : patch;
      let changed = false;
      for (const k in p) {
        if ((state as any)[k] !== (p as any)[k]) {
          changed = true;
          break;
        }
      }
      if (!changed) return;
      state = { ...state, ...p };
      subs.forEach((f) => f());
    },
    sub(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
  };
}

function shallowEqual(a: any, b: any): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) if (!Object.is(a[k], b[k])) return false;
  return true;
}

export function useStore<T extends object, R>(store: Store<T>, select: (s: T) => R): R {
  const [, force] = useState(0);
  const selRef = useRef(select);
  selRef.current = select;
  const valRef = useRef<R>(select(store.get()));
  valRef.current = select(store.get());
  useEffect(() => {
    const check = () => {
      const next = selRef.current(store.get());
      if (!shallowEqual(next, valRef.current)) {
        valRef.current = next;
        force((n) => n + 1);
      }
    };
    const unsub = store.sub(check);
    check();
    return () => {
      unsub();
    };
  }, [store]);
  return valRef.current;
}
