"use client";

import { Languages } from "lucide-react";
import { LOCALES, isLocale } from "@/lib/i18n";
import { useI18n } from "@/lib/useI18n";

/** A small language picker. The choice is saved in this browser and applies everywhere at once. */
export function LanguageSwitcher({ compact = false }: { compact?: boolean }) {
  const { locale, setLocale, t } = useI18n();
  return <label className="lang-switch row" style={{ gap: 6, alignItems: "center" }}>
    <Languages size={15} aria-hidden="true" />
    <span className={compact ? "sr-only" : "xs faint"}>{t("Language")}</span>
    <select value={locale} aria-label={t("Language")} onChange={(e) => isLocale(e.target.value) && setLocale(e.target.value)}
      style={{ background: "transparent", color: "inherit", border: "1px solid var(--border, #3a3d46)", borderRadius: 6, padding: "2px 6px", fontSize: "0.8rem" }}>
      {LOCALES.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
    </select>
  </label>;
}
