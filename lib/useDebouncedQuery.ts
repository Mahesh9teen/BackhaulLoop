"use client";

import { useEffect, useRef, useState } from "react";

const message = (err: unknown) => (err instanceof Error ? err.message : typeof err === "object" && err !== null && "message" in err ? String((err as { message: unknown }).message) : "Something went wrong");

/**
 * Runs `run` once `key` has been stable for `delayMs`; a `null` key means "not ready". Results are tied to the key that
 * produced them, so a stale answer is never shown for newer inputs and equal inputs never re-run.
 */
export function useDebouncedQuery<T>(key: string | null, run: () => Promise<T>, delayMs = 700) {
  const [state, setState] = useState<{ key: string | null; data?: T; error?: string }>({ key: null });
  const latest = useRef(run);
  useEffect(() => { latest.current = run; });
  useEffect(() => {
    if (key === null) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      latest.current().then(
        (data) => { if (!cancelled) setState({ key, data }); },
        (err: unknown) => { if (!cancelled) setState({ key, error: message(err) }); },
      );
    }, delayMs);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [key, delayMs]);
  const current = key !== null && state.key === key ? state : null;
  return { data: current?.data, error: current?.error, pending: key !== null && current === null };
}
