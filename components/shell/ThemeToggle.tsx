"use client";

import { Moon, Sun } from "lucide-react";
import { useStoredState } from "@/lib/useStoredState";

/** Theme is applied to <html> by <ThemeSync/> in Providers; this just flips the stored value. */
export function ThemeToggle() {
  const [theme, setTheme] = useStoredState("bhl-theme", "light");
  const next = theme === "light" ? "dark" : "light";
  return (
    <button
      type="button"
      className="btn ghost small icon"
      onClick={() => setTheme(next)}
      aria-label={`Switch to ${next} theme`}
      title={`Switch to ${next} theme`}
    >
      {theme === "light" ? <Moon size={16} /> : <Sun size={16} />}
    </button>
  );
}
