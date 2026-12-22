"use client";

import { Search } from "lucide-react";
import { useCommandPalette } from "@/components/command/CommandProvider";
import { useIsMac } from "@/lib/useIsClient";

/** Opens the command palette. Shows the real shortcut for the visitor's platform. */
export function SearchButton({ compact = false }: { compact?: boolean }) {
  const { setOpen } = useCommandPalette();
  const mac = useIsMac();
  return (
    <button type="button" className={`search-btn${compact ? " compact" : ""}`} data-tour="search" onClick={() => setOpen(true)} aria-label="Open command palette" aria-keyshortcuts="Control+K Meta+K">
      <Search size={15} aria-hidden="true" />
      {!compact && <span className="search-label">Search or jump to…</span>}
      {!compact && <kbd className="kbd">{mac ? "⌘" : "Ctrl"} K</kbd>}
    </button>
  );
}
