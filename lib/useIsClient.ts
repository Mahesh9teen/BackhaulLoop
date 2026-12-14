import { useSyncExternalStore } from "react";

const noopSubscribe = () => () => {};

/** True after hydration; lets components safely use document/window (e.g. portals) without mismatches. */
export function useIsClient(): boolean {
  return useSyncExternalStore(noopSubscribe, () => true, () => false);
}

/** True on Apple platforms, so shortcut hints can read ⌘K instead of Ctrl K. */
export function useIsMac(): boolean {
  return useSyncExternalStore(
    noopSubscribe,
    () => /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent),
    () => false,
  );
}

/** Reflects a media query (e.g. the mobile breakpoint) and updates live. */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(query);
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}
