"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

export interface Command {
  id: string;
  label: string;
  group: string;
  icon?: ReactNode;
  keywords?: readonly string[];
  hint?: string;
  /** Only listed once the user has typed something, keeping the default list short. */
  queryOnly?: boolean;
  run: () => void;
}

interface CommandApi {
  open: boolean;
  setOpen: (open: boolean) => void;
  toggle: () => void;
  commands: Command[];
  register: (key: string, commands: Command[]) => () => void;
}

const Ctx = createContext<CommandApi | null>(null);

export function useCommandPalette(): CommandApi {
  const v = useContext(Ctx);
  if (!v) throw new Error("useCommandPalette must be used inside <CommandProvider>");
  return v;
}

/** Registers page-specific commands for as long as the calling component is mounted. Memoise `commands`. */
export function useRegisterCommands(key: string, commands: Command[]) {
  const { register } = useCommandPalette();
  useEffect(() => register(key, commands), [register, key, commands]);
}

export function CommandProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [registry, setRegistry] = useState<Record<string, Command[]>>({});

  const register = useCallback((key: string, commands: Command[]) => {
    setRegistry((r) => ({ ...r, [key]: commands }));
    return () =>
      setRegistry((r) => {
        const next = { ...r };
        delete next[key];
        return next;
      });
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const commands = useMemo(() => Object.values(registry).flat(), [registry]);
  const toggle = useCallback(() => setOpen((o) => !o), []);
  const value = useMemo(() => ({ open, setOpen, toggle, commands, register }), [open, toggle, commands, register]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
