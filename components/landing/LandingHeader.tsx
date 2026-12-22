"use client";

import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, Menu, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { SearchButton } from "@/components/motion/SearchButton";
import { Logo } from "@/components/shell/Logo";
import { ThemeToggle } from "@/components/shell/ThemeToggle";

const LINKS = [
  ["Product", "#product"],
  ["How it works", "#how"],
  ["Architecture", "#architecture"],
  ["Pricing", "#pricing"],
  ["Help", "/dashboard/help"],
] as const;

export function LandingHeader() {
  const [scrolled, setScrolled] = useState(false);
  const [menu, setMenu] = useState(false);
  const header = useRef<HTMLElement>(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Close the mobile menu on Escape or when tapping outside the header.
  useEffect(() => {
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenu(false);
    const onDown = (e: PointerEvent) => {
      if (!header.current?.contains(e.target as Node)) setMenu(false);
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [menu]);

  return (
    <header className="l-header" data-scrolled={scrolled || menu} ref={header}>
      <div className="container">
        <Logo />
        <nav className="l-nav" aria-label="Sections">
          {LINKS.map(([label, href]) => <a key={href} href={href}>{label}</a>)}
        </nav>
        <div className="l-actions">
          <SearchButton />
          <ThemeToggle />
          <Link href="/account" className="btn ghost small hide-sm">Sign in</Link>
          <Link href="/dashboard" className="btn primary small hide-sm">Open dashboard <ArrowRight size={14} /></Link>
          <button type="button" className="btn ghost small icon l-menu-btn" onClick={() => setMenu((m) => !m)} aria-label={menu ? "Close menu" : "Open menu"} aria-expanded={menu} aria-controls="landing-menu">
            <AnimatePresence mode="wait" initial={false}>
              <motion.span key={menu ? "x" : "m"} initial={{ rotate: -80, opacity: 0 }} animate={{ rotate: 0, opacity: 1 }} exit={{ rotate: 80, opacity: 0 }} transition={{ duration: 0.15 }} style={{ display: "inline-flex" }}>
                {menu ? <X size={18} /> : <Menu size={18} />}
              </motion.span>
            </AnimatePresence>
          </button>
        </div>
      </div>
      <AnimatePresence>
        {menu && (
          <motion.nav
            id="landing-menu"
            className="l-mobile"
            aria-label="Mobile"
            initial={{ opacity: 0, scaleY: 0.92, y: -8 }}
            animate={{ opacity: 1, scaleY: 1, y: 0 }}
            exit={{ opacity: 0, scaleY: 0.95, y: -6, transition: { duration: 0.14 } }}
            transition={{ type: "spring", stiffness: 460, damping: 34 }}
          >
            {LINKS.map(([label, href], i) => (
              <motion.a key={href} href={href} onClick={() => setMenu(false)} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.04 * i + 0.05 }}>
                {label}
                <ArrowRight size={15} className="faint" />
              </motion.a>
            ))}
            <div className="row">
              <Link href="/account" className="btn ghost" style={{ flex: 1 }} onClick={() => setMenu(false)}>Sign in</Link>
              <Link href="/dashboard" className="btn primary" style={{ flex: 1 }} onClick={() => setMenu(false)}>Dashboard</Link>
            </div>
          </motion.nav>
        )}
      </AnimatePresence>
    </header>
  );
}
