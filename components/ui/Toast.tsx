"use client";

import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";

type Tone = "success" | "error" | "info";

export interface ToastInput {
  title: string;
  description?: string;
  tone?: Tone;
  /** Milliseconds before auto-dismiss. Errors stay a little longer by default. */
  duration?: number;
  action?: { label: string; onClick: () => void };
}

interface ToastItem extends Required<Pick<ToastInput, "title" | "tone" | "duration">> {
  id: number;
  description?: string;
  action?: ToastInput["action"];
}

interface ToastApi {
  toast: (input: ToastInput) => number;
  dismiss: (id: number) => void;
  clear: () => void;
}

const Ctx = createContext<ToastApi | null>(null);
const MAX_VISIBLE = 4;

export function useToast(): ToastApi {
  const v = useContext(Ctx);
  if (!v) throw new Error("useToast must be used inside <ToastProvider>");
  return v;
}

const ICONS = { success: CheckCircle2, error: AlertTriangle, info: Info } as const;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);
  const recent = useRef(new Map<string, number>());

  const dismiss = useCallback((id: number) => setItems((list) => list.filter((t) => t.id !== id)), []);
  const clear = useCallback(() => setItems([]), []);

  const toast = useCallback((input: ToastInput) => {
    const tone = input.tone ?? "info";
    // Ignore an identical toast fired within a second (e.g. double clicks, StrictMode double effects).
    const key = `${tone}|${input.title}|${input.description ?? ""}`;
    const now = Date.now();
    const last = recent.current.get(key);
    if (last && now - last < 1000) return -1;
    recent.current.set(key, now);

    const id = nextId.current++;
    const item: ToastItem = {
      id,
      tone,
      title: input.title,
      description: input.description,
      action: input.action,
      duration: input.duration ?? (tone === "error" ? 7000 : 4500),
    };
    setItems((list) => [...list, item].slice(-MAX_VISIBLE));
    return id;
  }, []);

  const api = useMemo(() => ({ toast, dismiss, clear }), [toast, dismiss, clear]);

  return (
    <Ctx.Provider value={api}>
      {children}
      <div className="toast-viewport" role="region" aria-label="Notifications">
        <AnimatePresence initial={false} mode="popLayout">
          {items.map((t) => {
            const Icon = ICONS[t.tone];
            return (
              <motion.div
                key={t.id}
                layout
                role={t.tone === "error" ? "alert" : "status"}
                className={`toast ${t.tone}`}
                initial={{ opacity: 0, y: 24, scale: 0.94 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, x: 60, scale: 0.96, transition: { duration: 0.22 } }}
                transition={{ type: "spring", stiffness: 420, damping: 32 }}
              >
                <span className="toast-icon" aria-hidden="true"><Icon size={18} /></span>
                <div className="toast-body">
                  <b>{t.title}</b>
                  {t.description && <p>{t.description}</p>}
                  {t.action && (
                    <button
                      type="button"
                      className="toast-action"
                      onClick={() => {
                        t.action!.onClick();
                        dismiss(t.id);
                      }}
                    >
                      {t.action.label}
                    </button>
                  )}
                </div>
                <button type="button" className="toast-close" onClick={() => dismiss(t.id)} aria-label="Dismiss notification">
                  <X size={15} />
                </button>
                <span
                  className="toast-bar"
                  style={{ ["--toast-ms" as string]: `${t.duration}ms` }}
                  onAnimationEnd={() => dismiss(t.id)}
                  aria-hidden="true"
                />
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </Ctx.Provider>
  );
}
