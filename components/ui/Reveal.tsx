"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/** Fades content in as it scrolls into view. Content stays visible without JS observers (e.g. old browsers). */
export function Reveal({ children, delay = 0, className = "", spotlight = false, as: Tag = "div" }: { children: ReactNode; delay?: number; className?: string; spotlight?: boolean; as?: "div" | "section" | "li" }) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisible(true);
          io.disconnect();
        }
      },
      { threshold: 0.12, rootMargin: "0px 0px -6% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const Component = Tag as "div";
  return (
    <Component ref={ref} className={`reveal ${className}`} data-visible={visible} data-spotlight={spotlight ? "" : undefined} style={{ ["--d" as string]: `${delay}s` }}>
      {children}
    </Component>
  );
}
