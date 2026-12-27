"use client";

import { MessageCircle, Receipt, Send, Star } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { backend } from "@/lib/backend";
import {
  chatErrorMessage, COMMENT_MAX, mergeMessages, MESSAGE_MAX, parseTrust, RATING_TAGS, ratingErrorMessage, tagLabel, toggleTag, trustLine, unreadLabel,
  type ChatMessage, type TrustFacts,
} from "@/lib/loopSocial";
import { errMessage } from "./errors";

/** What the other business's track record looks like, from facts only. Shown before accepting, so a proposal can be weighed. */
export function CounterpartyTrust({ requestId }: { requestId: string }) {
  const [state, setState] = useState<{ role: string; trust: TrustFacts } | null | "none">(null);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const { data, error } = await backend().rpc("counterparty_trust", { p_request_id: requestId });
        const trust = parseTrust((data as { trust?: unknown } | null)?.trust);
        if (!cancelled) setState(error || !trust ? "none" : { role: String((data as { role?: unknown }).role ?? ""), trust });
      } catch {
        if (!cancelled) setState("none");
      }
    })();
    return () => { cancelled = true; };
  }, [requestId]);
  if (!state || state === "none") return null;
  return <p className="small muted" data-testid="trust-line" style={{ margin: 0 }}>
    <Star size={13} aria-hidden="true" style={{ verticalAlign: -2 }} /> The {state.role}: {trustLine(state.trust)}
    {state.trust.topTags.length > 0 && <> · {state.trust.topTags.map(tagLabel).join(", ")}</>}
  </p>;
}

/** Rate the other business once, after delivery. Hidden when already rated. */
export function RateLoop({ requestId, userId }: { requestId: string; userId: string }) {
  const [existing, setExisting] = useState<number | null | undefined>(undefined);
  const [stars, setStars] = useState(0);
  const [tags, setTags] = useState<string[]>([]);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const { data } = await backend().from("loop_ratings").select("stars").eq("request_id", requestId).eq("rater_id", userId).maybeSingle();
        if (!cancelled) setExisting((data as { stars?: number } | null)?.stars ?? null);
      } catch {
        if (!cancelled) setExisting(null);
      }
    })();
    return () => { cancelled = true; };
  }, [requestId, userId]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (stars < 1) { setError("Choose 1 to 5 stars."); return; }
    setBusy(true); setError(null);
    try {
      const { error: err } = await backend().rpc("rate_loop", { p_request_id: requestId, p_stars: stars, p_tags: tags, p_comment: comment.trim() || null });
      if (err) throw err;
      setExisting(stars);
    } catch (err) {
      const message = errMessage(err);
      if (message.includes("already_rated")) setExisting(stars || 5);
      else setError(ratingErrorMessage(message));
    } finally {
      setBusy(false);
    }
  }

  if (existing === undefined) return null;
  if (existing !== null) return <p className="small muted" role="status" data-testid="rated" style={{ margin: 0 }}>You rated this loop {existing} ★. Thank you.</p>;
  return <form className="stack" onSubmit={submit} noValidate aria-label="Rate this loop" style={{ gap: 8 }}>
    <strong className="small">How did it go? Rate the other business</strong>
    <div className="row" role="radiogroup" aria-label="Stars" style={{ gap: 4 }}>
      {[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" role="radio" aria-checked={stars === n} aria-label={`${n} star${n === 1 ? "" : "s"}`}
        className="btn ghost small" onClick={() => setStars(n)} style={{ color: n <= stars ? "var(--amber, #f5b301)" : undefined }}><Star size={18} fill={n <= stars ? "currentColor" : "none"} /></button>)}
    </div>
    <div className="row" role="group" aria-label="Tags (up to four)" style={{ gap: 6, flexWrap: "wrap" }}>
      {RATING_TAGS.map((t) => <button key={t.id} type="button" className="chip" aria-pressed={tags.includes(t.id)} onClick={() => setTags((c) => toggleTag(c, t.id))}>{t.label}</button>)}
    </div>
    <div className="field" style={{ marginBottom: 0 }}>
      <label htmlFor={`rate-comment-${requestId}`}>Comment (optional)</label>
      <textarea id={`rate-comment-${requestId}`} rows={2} maxLength={COMMENT_MAX} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Only the other business sees this" />
    </div>
    {error && <div className="alert" role="alert">{error}</div>}
    <div><Button type="submit" loading={busy} disabled={stars < 1}>Send rating</Button></div>
  </form>;
}

/** The loop's private conversation. Messages are fetched when opened and refreshed while it stays open. */
export function LoopChat({ requestId, userId, unread, onRead }: { requestId: string; userId: string; unread: number; onRead?: () => void }) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  // Held in refs so a parent that passes a fresh callback or count on every render cannot restart the polling effect (and loop forever).
  const onReadRef = useRef(onRead);
  const unreadRef = useRef(unread);
  useEffect(() => { onReadRef.current = onRead; unreadRef.current = unread; });

  const refresh = useCallback(async () => {
    const { data, error: err } = await backend().from("loop_messages").select("id,sender_id,body,created_at").eq("request_id", requestId).order("id");
    if (err) { setError(errMessage(err)); setLoaded(true); return; }
    setMessages((current) => mergeMessages(current, (data ?? []) as ChatMessage[]));
    setLoaded(true);
    const hadUnread = unreadRef.current > 0;
    void Promise.resolve(backend().rpc("mark_loop_chat_read", { p_request_id: requestId })).then(() => { if (hadUnread) onReadRef.current?.(); });
  }, [requestId]);

  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
    const timer = window.setInterval(() => void refresh(), 8000);
    return () => window.clearInterval(timer);
  }, [open, refresh]);

  useEffect(() => { end.current?.scrollIntoView?.({ block: "nearest" }); }, [messages.length]);

  async function send(e: FormEvent) {
    e.preventDefault();
    const body = draft.trim();
    if (!body) return;
    setBusy(true); setError(null);
    try {
      const { error: err } = await backend().rpc("send_loop_message", { p_request_id: requestId, p_body: body });
      if (err) throw err;
      setDraft("");
      await refresh();
    } catch (err) {
      setError(chatErrorMessage(errMessage(err)));
    } finally {
      setBusy(false);
    }
  }

  return <div className="stack" style={{ gap: 8 }}>
    <div>
      <button type="button" className="btn small" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <MessageCircle size={14} aria-hidden="true" /> {open ? "Hide chat" : "Chat with the other business"}
        {!open && unreadLabel(unread) && <span className="badge amber" data-testid="unread" style={{ marginLeft: 6 }}>{unreadLabel(unread)} new</span>}
      </button>
    </div>
    {open && <div className="stack" style={{ gap: 8 }} role="region" aria-label="Loop chat">
      <div className="stack" style={{ gap: 6, maxHeight: 260, overflowY: "auto" }} aria-live="polite">
        {loaded && messages.length === 0 && <p className="small muted" style={{ margin: 0 }}>No messages yet. Say hello, or confirm a time.</p>}
        {messages.map((m) => <div key={m.id} className="small" style={{ alignSelf: m.sender_id === userId ? "flex-end" : "flex-start", maxWidth: "85%",
          background: m.sender_id === userId ? "var(--brand-soft, #ece8ff)" : "var(--surface-2, #f1f1f5)", color: "inherit", borderRadius: 10, padding: "6px 10px" }}>
          <span className="xs faint">{m.sender_id === userId ? "You" : "Them"} · {new Date(m.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
          <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{m.body}</div>
        </div>)}
        <div ref={end} />
      </div>
      {error && <div className="alert" role="alert">{error}</div>}
      <form className="row" onSubmit={send} noValidate style={{ gap: 6, flexWrap: "nowrap" }}>
        <label className="sr-only" htmlFor={`chat-${requestId}`}>Message</label>
        <input id={`chat-${requestId}`} value={draft} maxLength={MESSAGE_MAX} onChange={(e) => setDraft(e.target.value)} placeholder="Write a message" autoComplete="off" style={{ flex: 1 }} />
        <Button type="submit" loading={busy} disabled={!draft.trim()} aria-label="Send message"><Send size={15} /></Button>
      </form>
      <p className="xs faint" style={{ margin: 0 }}>Only the two businesses in this loop can read this. Never share passwords or codes.</p>
    </div>}
  </div>;
}

/** Everything that happens around a confirmed or finished loop besides the handoff itself. */
export function LoopCompanion({ requestId, userId, status, unread, onRead }: { requestId: string; userId: string; status: string; unread: number; onRead?: () => void }) {
  return <div className="stack" style={{ gap: 10 }}>
    <CounterpartyTrust requestId={requestId} />
    <LoopChat requestId={requestId} userId={userId} unread={unread} onRead={onRead} />
    {status === "delivered" && <>
      <div><Link className="btn small" href={`/dashboard/receipt?id=${requestId}`}><Receipt size={14} aria-hidden="true" /> Delivery receipt</Link></div>
      <RateLoop requestId={requestId} userId={userId} />
    </>}
  </div>;
}
