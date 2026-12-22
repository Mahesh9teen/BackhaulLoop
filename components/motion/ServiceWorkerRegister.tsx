"use client";

import { useEffect } from "react";

/** Registers /sw.js on production HTTPS pages so the offline page works and the app is installable. */
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  }, []);
  return null;
}
