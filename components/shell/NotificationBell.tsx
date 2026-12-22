"use client";

import { Bell } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { backend } from "@/lib/backend";
import { describeNotification, parseNotifications, unreadCount, type AppNotification } from "@/lib/notifications";
import { useAccount } from "./AccountProvider";

const POLL_MS = 15000;

/** In-app inbox backed by the transactional notification outbox; polls while the tab is visible. */
export function NotificationBell() {
  const { user } = useAccount();
  const { toast } = useToast();
  const [items, setItems] = useState<AppNotification[]>([]);
  const [open, setOpen] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const seen = useRef<Set<string> | null>(null);

  const load = useCallback(async () => {
    const result = await backend().from("notifications").select("id,kind,request_id,payload,created_at,read_at").order("created_at", { ascending: false }).limit(30);
    if (result.error) throw result.error;
    const next = parseNotifications(result.data);
    setItems(next); setProblem(null);
    if (seen.current) {
      const fresh = next.filter((n) => !n.read && !seen.current!.has(n.id));
      if (fresh.length > 0) toast({ tone: "info", title: describeNotification(fresh[0]).title, description: fresh.length > 1 ? `and ${fresh.length - 1} more` : describeNotification(fresh[0]).body });
    }
    seen.current = new Set(next.map((n) => n.id));
  }, [toast]);

  const userId = user?.id;
  useEffect(() => {
    if (!userId) return;
    let live = true;
    const tick = () => { if (live && document.visibilityState === "visible") load().catch(() => { if (live) setProblem("Notifications are unavailable right now."); }); };
    tick();
    const interval = window.setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => { live = false; window.clearInterval(interval); document.removeEventListener("visibilitychange", tick); seen.current = null; };
  }, [userId, load]);

  async function markAllRead() {
    const result = await backend().rpc("mark_notifications_read", {});
    if (result.error) { setProblem("Couldn't mark notifications as read."); return; }
    await load().catch(() => undefined);
  }

  if (!user) return null;
  const unread = unreadCount(items);
  return <>
    <button type="button" className="btn ghost small icon" onClick={() => setOpen(true)} aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"} title="Notifications" style={{ position: "relative" }}>
      <Bell size={17} />
      {unread > 0 && <span className="nav-badge" style={{ position: "absolute", top: -4, right: -4 }} aria-hidden="true">{unread > 9 ? "9+" : unread}</span>}
    </button>
    <Modal open={open} onClose={() => setOpen(false)} title="Notifications" description="Matches, acceptances, pickups and deliveries. Zone labels only, never addresses."
      footer={<>
        <Link href="/dashboard/notifications" className="btn ghost" onClick={() => setOpen(false)}>Email and browser alerts</Link>
        <Button variant="ghost" onClick={() => setOpen(false)}>Close</Button>
        <Button variant="primary" disabled={unread === 0} onClick={() => void markAllRead()}>Mark all read</Button>
      </>}>
      {problem && <div className="alert" role="alert">{problem}</div>}
      {items.length === 0 && !problem && <p className="muted">Nothing yet. You will be told the moment a trip is matched to your delivery or yours is matched to a trip.</p>}
      <ul className="stack" style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {items.map((n) => {
          const { title, body } = describeNotification(n);
          return <li key={n.id} className="note-box small" style={{ opacity: n.read ? 0.7 : 1 }}>
            <Link href="/dashboard/loops" onClick={() => setOpen(false)}><strong>{title}</strong></Link>
            {!n.read && <span className="badge violet" style={{ marginLeft: 6 }}>New</span>}
            <div>{body}</div>
            <div className="muted">{new Date(n.createdAt).toLocaleString()}</div>
          </li>;
        })}
      </ul>
    </Modal>
  </>;
}
