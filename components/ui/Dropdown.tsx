"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Check } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from "react";

export type MenuEntry =
  | { kind?: "item"; id: string; label: string; icon?: ReactNode; hint?: string; danger?: boolean; disabled?: boolean; checked?: boolean; href?: string; onSelect?: () => void }
  | { kind: "separator"; id: string }
  | { kind: "label"; id: string; label: string }
  | { kind: "header"; id: string; title: string; subtitle?: string };

interface TriggerProps {
  ref: Ref<HTMLButtonElement>;
  id: string;
  onClick: () => void;
  onKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => void;
  "aria-haspopup": "menu";
  "aria-expanded": boolean;
  "aria-controls": string | undefined;
}

interface DropdownProps {
  trigger: (props: TriggerProps, open: boolean) => ReactNode;
  items: MenuEntry[];
  align?: "start" | "end";
  /** Where the menu opens from. */
  side?: "bottom" | "top";
  label: string;
  width?: number;
}

const isSelectable = (e: MenuEntry): e is Extract<MenuEntry, { id: string; label: string }> & { kind?: "item" } =>
  e.kind === undefined || e.kind === "item";

export function Dropdown({ trigger, items, align = "end", side = "bottom", label, width = 240 }: DropdownProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const triggerId = useId();

  const selectable = items.filter((e) => isSelectable(e) && !e.disabled);
  const menuNodes = useCallback(
    () => [...(menuRef.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not([disabled])') ?? [])],
    [],
  );
  const focusAt = useCallback(
    (index: number) => {
      const n = menuNodes();
      if (n.length === 0) return;
      n[(index + n.length) % n.length].focus();
    },
    [menuNodes],
  );

  const close = useCallback((returnFocus = true) => {
    setOpen(false);
    if (returnFocus) triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    // Focus the checked item (or the first) once the menu has mounted.
    const id = requestAnimationFrame(() => {
      const nodes = menuNodes();
      const checked = nodes.find((n) => n.getAttribute("aria-checked") === "true");
      (checked ?? nodes[0])?.focus();
    });
    return () => cancelAnimationFrame(id);
  }, [open, menuNodes]);

  const onMenuKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const nodes = menuNodes();
    const current = nodes.indexOf(document.activeElement as HTMLElement);
    switch (e.key) {
      case "ArrowDown": e.preventDefault(); focusAt(current + 1); break;
      case "ArrowUp": e.preventDefault(); focusAt(current - 1); break;
      case "Home": e.preventDefault(); focusAt(0); break;
      case "End": e.preventDefault(); focusAt(nodes.length - 1); break;
      case "Escape": e.preventDefault(); e.stopPropagation(); close(); break;
      case "Tab": close(false); break;
    }
  };

  const onTriggerKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setOpen(true);
    }
  };

  return (
    <div className="dropdown" ref={rootRef}>
      {trigger(
        {
          ref: triggerRef,
          id: triggerId,
          onClick: () => setOpen((o) => !o),
          onKeyDown: onTriggerKey,
          "aria-haspopup": "menu",
          "aria-expanded": open,
          "aria-controls": open ? menuId : undefined,
        },
        open,
      )}
      <AnimatePresence>
        {open && (
          <motion.div
            id={menuId}
            ref={menuRef}
            role="menu"
            aria-label={label}
            aria-labelledby={undefined}
            className={`menu ${align} ${side}`}
            style={{ width, transformOrigin: `${align === "end" ? "right" : "left"} ${side === "top" ? "bottom" : "top"}` }}
            onKeyDown={onMenuKey}
            initial={{ opacity: 0, scale: 0.94, y: side === "top" ? 6 : -6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: side === "top" ? 4 : -4, transition: { duration: 0.12 } }}
            transition={{ type: "spring", stiffness: 520, damping: 34 }}
          >
            {items.map((entry) => {
              if (entry.kind === "separator") return <div key={entry.id} className="menu-sep" role="separator" />;
              if (entry.kind === "label") return <div key={entry.id} className="menu-label" role="presentation">{entry.label}</div>;
              if (entry.kind === "header") {
                return (
                  <div key={entry.id} className="menu-profile" role="presentation">
                    <b>{entry.title}</b>
                    {entry.subtitle && <span>{entry.subtitle}</span>}
                  </div>
                );
              }
              const radio = entry.checked !== undefined;
              const cls = `menu-item${entry.danger ? " danger" : ""}`;
              const content = (
                <>
                  {entry.icon && <span className="menu-icon" aria-hidden="true">{entry.icon}</span>}
                  <span className="menu-text">{entry.label}</span>
                  {entry.hint && <span className="menu-hint">{entry.hint}</span>}
                  {entry.checked && <Check size={15} className="menu-check" aria-hidden="true" />}
                </>
              );
              const role = radio ? "menuitemradio" : "menuitem";
              if (entry.href) {
                return (
                  <Link key={entry.id} href={entry.href} role={role} className={cls} tabIndex={-1} onClick={() => { entry.onSelect?.(); setOpen(false); }}>
                    {content}
                  </Link>
                );
              }
              return (
                <button
                  key={entry.id}
                  type="button"
                  role={role}
                  aria-checked={radio ? entry.checked : undefined}
                  disabled={entry.disabled}
                  className={cls}
                  tabIndex={-1}
                  onClick={() => {
                    entry.onSelect?.();
                    close();
                  }}
                >
                  {content}
                </button>
              );
            })}
            {selectable.length === 0 && <div className="menu-label">Nothing to show</div>}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
