"use client";

import { MotionConfig } from "framer-motion";
import { useEffect, type ReactNode } from "react";
import { CommandPalette } from "@/components/command/CommandPalette";
import { CommandProvider } from "@/components/command/CommandProvider";
import { ToastProvider } from "@/components/ui/Toast";
import { useStoredState } from "@/lib/useStoredState";
import { useLocale } from "@/lib/useI18n";
import { RouteProgress } from "./RouteProgress";
import { ServiceWorkerRegister } from "./ServiceWorkerRegister";

/** Applies the stored theme to <html>. Lives here so every page (and the palette) shares one source of truth. */
function ThemeSync() {
  const [theme] = useStoredState("bhl-theme", "light");
  useEffect(() => {
    document.documentElement.dataset.theme = theme === "dark" ? "dark" : "light";
  }, [theme]);
  return null;
}

/** Keeps <html lang> in step with the chosen language, for screen readers and translation tools. */
function LocaleSync() {
  const [locale] = useLocale();
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  return null;
}

/** Moves a soft highlight with the pointer over any element marked data-spotlight. */
function Spotlight() {
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const el = (e.target as Element | null)?.closest?.<HTMLElement>("[data-spotlight]");
      if (!el) return;
      const r = el.getBoundingClientRect();
      el.style.setProperty("--mx", `${e.clientX - r.left}px`);
      el.style.setProperty("--my", `${e.clientY - r.top}px`);
    };
    document.addEventListener("pointermove", onMove, { passive: true });
    return () => document.removeEventListener("pointermove", onMove);
  }, []);
  return null;
}

export function Providers({ children }: { children: ReactNode }) {
  return (
    <MotionConfig reducedMotion="user">
      <ToastProvider>
        <CommandProvider>
          <ThemeSync />
          <LocaleSync />
          <Spotlight />
          <RouteProgress />
          <ServiceWorkerRegister />
          {children}
          <CommandPalette />
        </CommandProvider>
      </ToastProvider>
    </MotionConfig>
  );
}
