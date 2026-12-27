"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
  CornerDownLeft,
  Activity,
  BarChart3,
  Award,
  Calculator,
  ClipboardCheck,
  HeartPulse,
  ShieldCheck,
  CalendarClock,
  Code2,
  Home,
  Layers,
  LayoutDashboard,
  LifeBuoy,
  Link2,
  ListChecks,
  LogIn,
  MailCheck,
  Moon,
  PackagePlus,
  PanelLeftClose,
  PenTool,
  PiggyBank,
  Play,
  Radar,
  Receipt,
  Repeat2,
  Route,
  Search,
  SearchX,
  Sun,
  Store,
  TrendingUp,
  Truck,
  type LucideIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useToast } from "@/components/ui/Toast";
import { useLayer } from "@/components/ui/Modal";
import { scenario } from "@/lib/demoData";
import { rankItems } from "@/lib/fuzzy";
import { runCooperativeMatch } from "@/lib/matcher";
import { useIsClient } from "@/lib/useIsClient";
import { useStoredState } from "@/lib/useStoredState";
import { useCommandPalette, type Command } from "./CommandProvider";

const GROUP_ORDER = ["Navigate", "Actions", "Account", "Demo loops"];

const nav = (label: string, href: string, Icon: LucideIcon, keywords: string[] = []) => ({ label, href, Icon, keywords });
const NAV = [
  nav("Home", "/", Home, ["landing", "start"]),
  nav("Overview", "/dashboard", LayoutDashboard, ["dashboard", "stats", "charts"]),
  nav("Live simulator", "/dashboard/simulator", Radar, ["demo", "match", "map"]),
  nav("Route studio", "/dashboard/studio", PenTool, ["canvas", "draw", "pin", "figma", "pan", "zoom"]),
  nav("Feasibility planner", "/dashboard/planner", Calculator, ["schedule", "timing", "cost", "profit"]),
  nav("ROI calculator", "/dashboard/roi", TrendingUp, ["fee", "pricing", "revenue", "monetization", "profit", "model"]),
  nav("Problem validation", "/dashboard/validation", ClipboardCheck, ["interviews", "research", "pilot", "evidence"]),
  nav("Help center", "/dashboard/help", LifeBuoy, ["faq", "guide", "support", "docs", "how", "glossary", "guidelines", "shortcuts"]),
  nav("For judges", "/dashboard/judges", Award, ["hackathon", "judge", "tour", "requirements", "scoring", "submission"]),
  nav("Case study", "/dashboard/case-study", Store, ["bakery", "story", "example", "before after", "hearth"]),
  nav("Under the hood", "/dashboard/about", Layers, ["aws", "architecture", "services", "cost", "amplify", "lambda", "s3"]),
  nav("Reliability", "/dashboard/status", HeartPulse, ["status", "health", "uptime", "services", "fallback", "outage"]),
  nav("Operations", "/dashboard/operations", Activity, ["deliveries", "status", "overdue", "tracking"]),
  nav("Fleet DNA", "/dashboard/fleet", Truck, ["vehicle", "profile", "van"]),
  nav("Return trips", "/dashboard/routes", Route, ["route", "empty", "post"]),
  nav("Recurring schedules", "/dashboard/schedules", CalendarClock, ["repeat", "weekly", "recurring", "automatic", "every", "schedule", "daily"]),
  nav("Deliveries", "/dashboard/deliveries", PackagePlus, ["request", "send", "post"]),
  nav("Run sheet", "/dashboard/run-sheet", ListChecks, ["driver", "stops", "pickup", "gps", "today"]),
  nav("My loops", "/dashboard/loops", Repeat2, ["matches", "handshake", "accept"]),
  nav("Analytics", "/dashboard/analytics", BarChart3, ["stats", "charts", "corridors", "performance", "trends", "insights", "weekday"]),
  nav("Savings ledger", "/dashboard/ledger", PiggyBank, ["money", "history", "earned"]),
  nav("Notifications", "/dashboard/notifications", MailCheck, ["email", "push", "alerts", "browser", "settings"]),
  nav("Developers", "/dashboard/developers", Code2, ["api", "key", "webhook", "integration", "token", "developer", "automation"]),
  nav("Privacy & data", "/dashboard/privacy", ShieldCheck, ["delete", "export", "download", "gdpr", "sessions", "sign out", "account", "erase", "data"]),
  nav("Statements", "/dashboard/statements", Receipt, ["invoice", "fee", "export", "csv", "monthly", "b2b", "pdf"]),
  nav("Sign in", "/account", LogIn, ["login", "register", "account"]),
];

export function CommandPalette() {
  const isClient = useIsClient();
  const { open, setOpen, commands: registered } = useCommandPalette();
  const router = useRouter();
  const { toast } = useToast();
  const [theme, setTheme] = useStoredState("bhl-theme", "light");
  const [sidebar, setSidebar] = useStoredState("bhl-sidebar", "expanded");

  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const panel = useRef<HTMLDivElement>(null);
  const listId = useId();

  const close = () => setOpen(false);
  useLayer(open, close, panel);

  const loops = useMemo(() => runCooperativeMatch(scenario).loops, []);

  const commands = useMemo<Command[]>(() => {
    const go = (href: string) => () => router.push(href);
    const base: Command[] = NAV.map(({ label, href, Icon, keywords }) => ({
      id: `nav:${href}`,
      label,
      group: href === "/account" ? "Account" : "Navigate",
      icon: <Icon size={16} />,
      keywords,
      hint: href === "/" ? "Landing page" : undefined,
      run: go(href),
    }));
    base.push(
      {
        id: "act:run",
        label: "Run cooperative match",
        group: "Actions",
        icon: <Play size={16} />,
        keywords: ["simulate", "start", "pool", "demo"],
        hint: "Opens the simulator and runs it",
        run: go("/dashboard/simulator?run=1"),
      },
      {
        id: "act:theme",
        label: theme === "light" ? "Switch to dark theme" : "Switch to light theme",
        group: "Actions",
        icon: theme === "light" ? <Moon size={16} /> : <Sun size={16} />,
        keywords: ["appearance", "mode", "dark", "light"],
        run: () => setTheme(theme === "light" ? "dark" : "light"),
      },
      {
        id: "act:sidebar",
        label: sidebar === "collapsed" ? "Expand sidebar" : "Collapse sidebar",
        group: "Actions",
        icon: <PanelLeftClose size={16} />,
        keywords: ["navigation", "menu", "layout"],
        run: () => setSidebar(sidebar === "collapsed" ? "expanded" : "collapsed"),
      },
      {
        id: "act:copy",
        label: "Copy link to this page",
        group: "Actions",
        icon: <Link2 size={16} />,
        keywords: ["share", "url", "clipboard"],
        run: () => {
          navigator.clipboard
            .writeText(window.location.href)
            .then(() => toast({ tone: "success", title: "Link copied", description: window.location.pathname }))
            .catch(() => toast({ tone: "error", title: "Couldn't copy the link", description: "Your browser blocked clipboard access." }));
        },
      },
    );
    const demo = loops.map<Command>((l) => ({
      id: `loop:${l.requestId}`,
      label: `${l.zoneFrom} → ${l.zoneTo}`,
      group: "Demo loops",
      icon: <Repeat2 size={16} />,
      keywords: [`${l.zoneFrom} ${l.zoneTo}`, `saves $${l.pricing.senderSaves}`, "loop"],
      hint: `$${l.pricing.senderSaves.toFixed(2)} saved · +${l.addedKm.toFixed(1)} km`,
      queryOnly: true,
      run: go(`/dashboard/simulator?run=1&loop=${encodeURIComponent(l.requestId)}`),
    }));
    return [...base, ...registered, ...demo];
  }, [router, theme, setTheme, sidebar, setSidebar, toast, loops, registered]);

  const sections = useMemo(() => {
    const pool = commands.filter((c) => query.trim() !== "" || !c.queryOnly);
    const ranked = rankItems(pool, query);
    const groups = [...new Set(ranked.map((c) => c.group))].sort((a, b) => {
      const ia = GROUP_ORDER.indexOf(a);
      const ib = GROUP_ORDER.indexOf(b);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
    return groups.map((g) => ({ group: g, items: ranked.filter((c) => c.group === g) }));
  }, [commands, query]);

  const flat = useMemo(() => sections.flatMap((s) => s.items), [sections]);
  const activeIndex = flat.length === 0 ? -1 : Math.min(active, flat.length - 1);
  const activeId = activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined;

  useEffect(() => {
    if (!open || !activeId) return;
    document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
  }, [activeId, open]);

  const run = (cmd: Command) => {
    setOpen(false);
    // Let the palette start closing before navigation or side effects kick in.
    setTimeout(cmd.run, 60);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (flat.length === 0) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((activeIndex + 1) % flat.length); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((activeIndex - 1 + flat.length) % flat.length); }
    else if (e.key === "Home") { e.preventDefault(); setActive(0); }
    else if (e.key === "End") { e.preventDefault(); setActive(flat.length - 1); }
    else if (e.key === "Enter") { e.preventDefault(); run(flat[activeIndex]); }
  };

  if (!isClient) return null;

  let counter = -1;
  return createPortal(
    <AnimatePresence
      onExitComplete={() => {
        setQuery("");
        setActive(0);
      }}
    >
      {open && (
        <div className="layer top" key="palette">
          <motion.div className="layer-scrim" onClick={close} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} />
          <motion.div
            ref={panel}
            className="palette"
            role="dialog"
            aria-modal="true"
            aria-label="Command palette"
            tabIndex={-1}
            initial={{ opacity: 0, y: -18, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.98, transition: { duration: 0.14 } }}
            transition={{ type: "spring", stiffness: 460, damping: 34 }}
          >
            <div className="palette-input">
              <Search size={18} aria-hidden="true" />
              <input
                data-autofocus
                role="combobox"
                aria-expanded="true"
                aria-controls={listId}
                aria-activedescendant={activeId}
                aria-autocomplete="list"
                placeholder="Search pages, actions and loops…"
                value={query}
                onChange={(e) => { setQuery(e.target.value); setActive(0); }}
                onKeyDown={onKey}
                autoComplete="off"
                spellCheck={false}
              />
              <kbd className="kbd">Esc</kbd>
            </div>

            <div className="palette-list" id={listId} role="listbox" aria-label="Results">
              {flat.length === 0 ? (
                <div className="palette-empty">
                  <SearchX size={22} aria-hidden="true" />
                  <b>No results for “{query}”</b>
                  <span>Try “simulator”, “ledger” or a zone like “Zone B”.</span>
                </div>
              ) : (
                sections.map((s) => (
                  <div key={s.group} role="group" aria-label={s.group}>
                    <div className="palette-group">{s.group}</div>
                    {s.items.map((cmd) => {
                      const index = ++counter;
                      const isActive = index === activeIndex;
                      return (
                        <div
                          key={cmd.id}
                          id={`${listId}-${index}`}
                          role="option"
                          aria-selected={isActive}
                          className="palette-item"
                          data-active={isActive}
                          onMouseMove={() => active !== index && setActive(index)}
                          onClick={() => run(cmd)}
                        >
                          {isActive && <motion.span layoutId="palette-pill" className="palette-pill" exit={{ opacity: 0, transition: { duration: 0.1 } }} transition={{ type: "spring", stiffness: 600, damping: 40 }} />}
                          <span className="palette-icon" aria-hidden="true">{cmd.icon}</span>
                          <span className="palette-label">{cmd.label}</span>
                          {cmd.hint && <span className="palette-hint">{cmd.hint}</span>}
                          {isActive && <CornerDownLeft size={14} className="palette-enter" aria-hidden="true" />}
                        </div>
                      );
                    })}
                  </div>
                ))
              )}
            </div>

            <div className="palette-foot" aria-hidden="true">
              <span><kbd className="kbd">↑</kbd><kbd className="kbd">↓</kbd> navigate</span>
              <span><kbd className="kbd">↵</kbd> select</span>
              <span><kbd className="kbd">Esc</kbd> close</span>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
