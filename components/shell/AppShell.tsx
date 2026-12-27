"use client";

import { AnimatePresence, motion, type PanInfo } from "framer-motion";
import {
  ArrowUpRight,
  Activity,
  BarChart3,
  Award,
  Calculator,
  ClipboardCheck,
  ChevronsUpDown,
  Command as CommandIcon,
  Compass,
  Download,
  HeartPulse,
  ShieldCheck,
  CalendarClock,
  Code2,
  Home,
  LayoutDashboard,
  Layers,
  LifeBuoy,
  ListChecks,
  MailCheck,
  MessageSquarePlus,
  Receipt,
  Store,
  TrendingUp,
  LogIn,
  LogOut,
  Menu,
  Moon,
  PackagePlus,
  PanelLeftClose,
  PanelLeftOpen,
  PenTool,
  PiggyBank,
  Radar,
  Repeat2,
  Route,
  Search,
  Sun,
  Truck,
  UserPlus,
  X,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { useCommandPalette, useRegisterCommands, type Command } from "@/components/command/CommandProvider";
import { SearchButton } from "@/components/motion/SearchButton";
import { Button } from "@/components/ui/Button";
import { Dropdown, type MenuEntry } from "@/components/ui/Dropdown";
import { Modal, useLayer } from "@/components/ui/Modal";
import { Badge } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/Toast";
import { useMediaQuery } from "@/lib/useIsClient";
import { useInstallPrompt } from "@/lib/useInstallPrompt";
import { openFeedback, startTour } from "@/lib/appEvents";
import { useStoredState } from "@/lib/useStoredState";
import { useAccount } from "./AccountProvider";
import { FeedbackDialog } from "./FeedbackDialog";
import { Logo } from "./Logo";
import { NotificationBell } from "./NotificationBell";
import { PageHelpButton } from "./PageHelp";
import { ProductTour } from "./ProductTour";
import { ThemeToggle } from "./ThemeToggle";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { useI18n } from "@/lib/useI18n";

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  badge?: string;
}

const WORKSPACE: NavItem[] = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
  { href: "/dashboard/simulator", label: "Live simulator", icon: Radar, badge: "Live" },
  { href: "/dashboard/studio", label: "Route studio", icon: PenTool, badge: "New" },
  { href: "/dashboard/planner", label: "Feasibility planner", icon: Calculator },
  { href: "/dashboard/roi", label: "ROI calculator", icon: TrendingUp, badge: "New" },
  { href: "/dashboard/validation", label: "Problem validation", icon: ClipboardCheck },
  { href: "/dashboard/help", label: "Help center", icon: LifeBuoy },
];
const FLEET: NavItem[] = [
  { href: "/dashboard/fleet", label: "Fleet DNA", icon: Truck },
  { href: "/dashboard/routes", label: "Return trips", icon: Route },
  { href: "/dashboard/schedules", label: "Schedules", icon: CalendarClock },
  { href: "/dashboard/deliveries", label: "Deliveries", icon: PackagePlus },
  { href: "/dashboard/run-sheet", label: "Run sheet", icon: ListChecks },
  { href: "/dashboard/loops", label: "My loops", icon: Repeat2 },
  { href: "/dashboard/operations", label: "Operations", icon: Activity },
  { href: "/dashboard/ledger", label: "Savings ledger", icon: PiggyBank },
  { href: "/dashboard/analytics", label: "Analytics", icon: BarChart3, badge: "New" },
  { href: "/dashboard/statements", label: "Statements", icon: Receipt },
  { href: "/dashboard/notifications", label: "Notifications", icon: MailCheck },
  { href: "/dashboard/privacy", label: "Privacy & data", icon: ShieldCheck },
  { href: "/dashboard/developers", label: "Developers", icon: Code2 },
];
const ABOUT: NavItem[] = [
  { href: "/dashboard/judges", label: "For judges", icon: Award, badge: "New" },
  { href: "/dashboard/case-study", label: "Case study", icon: Store },
  { href: "/dashboard/about", label: "Under the hood", icon: Layers },
  { href: "/dashboard/status", label: "Reliability", icon: HeartPulse },
];
const ALL = [...WORKSPACE, ...FLEET, ...ABOUT];

const isActive = (pathname: string, href: string) => (href === "/dashboard" ? pathname === href : pathname.startsWith(href));

function Item({ item, pathname, collapsed, onNavigate, pillId }: { item: NavItem; pathname: string; collapsed: boolean; onNavigate: () => void; pillId: string }) {
  const Icon = item.icon;
  const { t } = useI18n();
  const active = isActive(pathname, item.href);
  return (
    <Link href={item.href} className="nav-item" aria-current={active ? "page" : undefined} data-tip={collapsed ? t(item.label) : undefined} onClick={onNavigate}>
      {active && <motion.span layoutId={pillId} className="nav-pill" transition={{ type: "spring", stiffness: 520, damping: 38 }} />}
      <Icon size={18} />
      <span className="nav-label">{t(item.label)}</span>
      {item.badge && <span className="nav-badge">{t(item.badge)}</span>}
    </Link>
  );
}

function NavList({ pathname, collapsed, onNavigate, pillId }: { pathname: string; collapsed: boolean; onNavigate: () => void; pillId: string }) {
  const { t } = useI18n();
  return (
    <nav className="stack" style={{ gap: 2 }}>
      <div className="sb-section">{t("Workspace")}</div>
      {WORKSPACE.map((i) => <Item key={i.href} item={i} pathname={pathname} collapsed={collapsed} onNavigate={onNavigate} pillId={pillId} />)}
      <div className="sb-section">{t("Your fleet")}</div>
      {FLEET.map((i) => <Item key={i.href} item={i} pathname={pathname} collapsed={collapsed} onNavigate={onNavigate} pillId={pillId} />)}
      <div className="sb-section">{t("About the project")}</div>
      {ABOUT.map((i) => <Item key={i.href} item={i} pathname={pathname} collapsed={collapsed} onNavigate={onNavigate} pillId={pillId} />)}
    </nav>
  );
}

function SidebarFooter({ collapsed, onNavigate, onSignOut }: { collapsed: boolean; onNavigate: () => void; onSignOut: () => void }) {
  const { user, profile } = useAccount();
  const { t } = useI18n();
  const initial = (profile?.business_name ?? user?.email ?? "?").charAt(0).toUpperCase();
  return (
    <>
      <Link href="/" className="nav-item" data-tip={collapsed ? t("Back to site") : undefined} onClick={onNavigate}>
        <Home size={18} />
        <span className="nav-label">{t("Back to site")}</span>
        <ArrowUpRight size={14} className="faint" />
      </Link>
      {user ? (
        <div className="sb-user">
          <span className="avatar">{initial}</span>
          <div className="who">
            <b>{profile?.business_name ?? "Set up your profile"}</b>
            <span>{user.email}</span>
          </div>
          {!collapsed && (
            <button type="button" className="btn ghost small icon" style={{ marginLeft: "auto" }} onClick={onSignOut} aria-label={t("Sign out")} title={t("Sign out")}><LogOut size={15} /></button>
          )}
        </div>
      ) : (
        <Link href="/account" className="btn primary" onClick={onNavigate} title={t("Sign in")}>
          <LogIn size={16} />
          <span className="nav-label">{t("Sign in")}</span>
        </Link>
      )}
    </>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { user, profile, ready, configured, signOut } = useAccount();
  const { toast } = useToast();
  const { t } = useI18n();
  const { setOpen: openPalette } = useCommandPalette();
  const [collapsedValue, setCollapsed] = useStoredState("bhl-sidebar", "expanded");
  const [theme, setTheme] = useStoredState("bhl-theme", "light");
  const collapsed = collapsedValue === "collapsed";
  const isMobile = useMediaQuery(pathname === "/dashboard" ? "(max-width: 760px)" : "(max-width: 960px)");
  const [drawer, setDrawer] = useState(false);
  const [confirmOut, setConfirmOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const drawerRef = useRef<HTMLElement>(null);

  const drawerOpen = drawer && isMobile;
  const closeDrawer = () => setDrawer(false);
  useLayer(drawerOpen, closeDrawer, drawerRef);

  const current = ALL.find((i) => isActive(pathname, i.href));

  const commands = useMemo<Command[]>(
    () =>
      user
        ? [{ id: "acct:signout", label: "Sign out", group: "Account", icon: <LogOut size={16} />, keywords: ["logout", "exit"], run: () => setConfirmOut(true) }]
        : [],
    [user],
  );
  useRegisterCommands("shell", commands);

  const doSignOut = async () => {
    setSigningOut(true);
    try {
      await signOut();
      setConfirmOut(false);
      toast({ tone: "success", title: "Signed out", description: "See you next run." });
    } catch {
      toast({ tone: "error", title: "Couldn't sign out", description: "Please try again." });
    } finally {
      setSigningOut(false);
    }
  };

  const onDragEnd = (_: unknown, info: PanInfo) => {
    if (info.offset.x < -80 || info.velocity.x < -450) closeDrawer();
  };

  const initial = (profile?.business_name ?? user?.email ?? "?").charAt(0).toUpperCase();
  const { canInstall, install } = useInstallPrompt();
  const helpItems: MenuEntry[] = [
    { id: "tour", label: "Take the tour", icon: <Compass size={15} />, onSelect: startTour },
    { id: "feedback", label: "Send feedback", icon: <MessageSquarePlus size={15} />, onSelect: openFeedback },
    ...(canInstall ? [{ id: "install", label: "Install app", icon: <Download size={15} />, onSelect: () => void install() }] : []),
  ];
  const menuItems: MenuEntry[] = user
    ? [
        { kind: "header", id: "who", title: profile?.business_name ?? "Your account", subtitle: user.email },
        { kind: "separator", id: "s1" },
        { id: "fleet", label: "Fleet DNA", icon: <Truck size={15} />, href: "/dashboard/fleet" },
        { id: "ledger", label: "Savings ledger", icon: <PiggyBank size={15} />, href: "/dashboard/ledger" },
        { id: "palette", label: "Command palette", icon: <CommandIcon size={15} />, hint: "Ctrl K", onSelect: () => openPalette(true) },
        ...helpItems,
        { id: "theme", label: theme === "light" ? "Dark theme" : "Light theme", icon: theme === "light" ? <Moon size={15} /> : <Sun size={15} />, onSelect: () => setTheme(theme === "light" ? "dark" : "light") },
        { kind: "separator", id: "s2" },
        { id: "out", label: "Sign out", icon: <LogOut size={15} />, danger: true, onSelect: () => setConfirmOut(true) },
      ]
    : [
        { kind: "header", id: "who", title: "Guest mode", subtitle: "The simulator works without an account" },
        { kind: "separator", id: "s1" },
        { id: "in", label: "Sign in", icon: <LogIn size={15} />, href: "/account" },
        { id: "up", label: "Create an account", icon: <UserPlus size={15} />, href: "/account" },
        { id: "palette", label: "Command palette", icon: <CommandIcon size={15} />, hint: "Ctrl K", onSelect: () => openPalette(true) },
        ...helpItems,
        { id: "theme", label: theme === "light" ? "Dark theme" : "Light theme", icon: theme === "light" ? <Moon size={15} /> : <Sun size={15} />, onSelect: () => setTheme(theme === "light" ? "dark" : "light") },
      ];

  return (
    <div className="shell" data-collapsed={collapsed} data-overview={pathname === "/dashboard" ? "true" : undefined}>
      {!isMobile && (
        <aside className="sidebar" aria-label="Primary" data-tour="nav">
          <Logo href="/" className="sb-brand" />
          <NavList pathname={pathname} collapsed={collapsed} onNavigate={() => {}} pillId="nav-pill" />
          <div className="sb-spacer" />
          <button type="button" className="sb-collapse" onClick={() => setCollapsed(collapsed ? "expanded" : "collapsed")} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} aria-pressed={collapsed}>
            {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
            <span className="sb-collapse-label">{t("Collapse")}</span>
          </button>
          <SidebarFooter collapsed={collapsed} onNavigate={() => {}} onSignOut={() => setConfirmOut(true)} />
        </aside>
      )}

      <AnimatePresence>
        {drawerOpen && (
          <>
            <motion.div key="scrim" className="drawer-scrim" onClick={closeDrawer} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} aria-hidden="true" />
            <motion.aside
              key="drawer"
              ref={drawerRef}
              className="drawer"
              role="dialog"
              aria-modal="true"
              aria-label="Navigation menu"
              tabIndex={-1}
              initial={{ x: "-104%" }}
              animate={{ x: 0 }}
              exit={{ x: "-104%" }}
              transition={{ type: "spring", stiffness: 380, damping: 36 }}
              drag="x"
              dragConstraints={{ left: -320, right: 0 }}
              dragElastic={{ left: 0.2, right: 0 }}
              onDragEnd={onDragEnd}
            >
              <div className="row-between" style={{ flexWrap: "nowrap" }}>
                <Logo href="/" className="sb-brand" />
                <button type="button" className="btn ghost small icon" onClick={closeDrawer} aria-label="Close menu"><X size={16} /></button>
              </div>
              <NavList pathname={pathname} collapsed={false} onNavigate={closeDrawer} pillId="nav-pill-drawer" />
              <div className="sb-spacer" />
              <SidebarFooter collapsed={false} onNavigate={closeDrawer} onSignOut={() => { closeDrawer(); setConfirmOut(true); }} />
              <p className="xs faint" style={{ margin: "6px 4px 0" }}>Tip: swipe left to close.</p>
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      <div className="main">
        <header className="topbar">
          <button type="button" className="btn ghost small icon menu-btn" onClick={() => setDrawer(true)} aria-label={t("Open menu")} aria-expanded={drawerOpen}><Menu size={18} /></button>
          <div className="crumbs">
            <span>Dashboard</span>
            <span aria-hidden="true">/</span>
            <b>{t(current?.label ?? "Overview")}</b>
          </div>
          <div className="grow" />
          <SearchButton />
          <NotificationBell />
          <PageHelpButton />
          {configured && ready && !user && <Badge tone="amber" dot>{t("Guest")}</Badge>}
          <Dropdown
            label="Account menu"
            items={menuItems}
            width={260}
            trigger={(props, open) => (
              <button type="button" className="user-btn" {...props} aria-label="Account menu" data-open={open} data-tour="account">
                <span className="avatar">{user ? initial : "G"}</span>
                <span className="user-name">{user ? (profile?.business_name ?? "Account") : t("Guest")}</span>
                <ChevronsUpDown size={14} className="faint" aria-hidden="true" />
              </button>
            )}
          />
          <LanguageSwitcher compact />
          <ThemeToggle />
        </header>
        <main className="content" id="main" tabIndex={-1}>{children}</main>
      </div>

      <nav className="bottom-nav" aria-label="Quick navigation">
        {[
          { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
          { href: "/dashboard/simulator", label: "Simulator", icon: Radar },
        ].map(({ href, label, icon: Icon }) => {
          const active = isActive(pathname, href);
          return (
            <Link key={href} href={href} className="bn-item" aria-current={active ? "page" : undefined}>
              {active && <motion.span layoutId="bn-indicator" className="bn-indicator" transition={{ type: "spring", stiffness: 520, damping: 38 }} />}
              <Icon size={20} />
              {label}
            </Link>
          );
        })}
        <button type="button" className="bn-item" onClick={() => openPalette(true)} aria-label="Search">
          <Search size={20} />
          Search
        </button>
        {(() => {
          const active = isActive(pathname, "/dashboard/loops");
          return (
            <Link href="/dashboard/loops" className="bn-item" aria-current={active ? "page" : undefined}>
              {active && <motion.span layoutId="bn-indicator" className="bn-indicator" transition={{ type: "spring", stiffness: 520, damping: 38 }} />}
              <Repeat2 size={20} />
              My loops
            </Link>
          );
        })()}
        <button type="button" className="bn-item" onClick={() => setDrawer(true)} aria-expanded={drawerOpen} aria-label="Open full menu">
          <Menu size={20} />
          Menu
        </button>
      </nav>

      <FeedbackDialog />
      <ProductTour />
      <Modal
        open={confirmOut}
        onClose={() => !signingOut && setConfirmOut(false)}
        title="Sign out of BackhaulLoop?"
        description="Your posted routes, loops and ledger stay saved. You can sign back in any time."
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmOut(false)} disabled={signingOut}>Stay signed in</Button>
            <Button variant="danger" loading={signingOut} icon={<LogOut size={15} />} onClick={() => void doSignOut()}>Sign out</Button>
          </>
        }
      />
    </div>
  );
}
