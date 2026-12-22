"use client";

import { MessageSquarePlus } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useRegisterCommands, type Command } from "@/components/command/CommandProvider";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { OPEN_FEEDBACK_EVENT, openFeedback } from "@/lib/appEvents";
import { FEEDBACK_KINDS, FEEDBACK_MAX, feedbackUrl, isFeedbackKind, type FeedbackKind } from "@/lib/feedback";

/** Collects a short note and hands it to a prefilled GitHub issue. Nothing is stored by this app. */
export function FeedbackDialog() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<FeedbackKind>("idea");
  const [message, setMessage] = useState("");

  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener(OPEN_FEEDBACK_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_FEEDBACK_EVENT, onOpen);
  }, []);

  const commands = useMemo<Command[]>(
    () => [{ id: "act:feedback", label: "Send feedback", group: "Actions", icon: <MessageSquarePlus size={16} />, keywords: ["bug", "idea", "report", "issue", "suggest"], run: openFeedback }],
    [],
  );
  useRegisterCommands("feedback", commands);

  const url = feedbackUrl({ kind, message, path: pathname });
  const close = () => setOpen(false);

  return (
    <Modal
      open={open}
      onClose={close}
      title="Send feedback"
      description="Opens a prefilled GitHub issue. You review it there before anything is sent. No account or device details are added."
      size="md"
      footer={
        <>
          <Button variant="ghost" onClick={close}>Cancel</Button>
          {url
            ? <a className="btn primary" href={url} target="_blank" rel="noopener noreferrer" onClick={() => { setMessage(""); close(); }}>Open GitHub issue</a>
            : <Button variant="primary" disabled>Open GitHub issue</Button>}
        </>
      }
    >
      <div className="stack">
        <div className="field" style={{ marginBottom: 0 }}>
          <label htmlFor="fb-kind">What is this about?</label>
          <select id="fb-kind" value={kind} onChange={(e) => isFeedbackKind(e.target.value) && setKind(e.target.value)}>
            {FEEDBACK_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
          </select>
        </div>
        <div className="field" style={{ marginBottom: 0 }}>
          <label htmlFor="fb-message">Your message</label>
          <textarea id="fb-message" rows={5} maxLength={FEEDBACK_MAX} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="What happened, or what would help?" data-autofocus />
          <span className="xs faint">{message.length}/{FEEDBACK_MAX} · Please don&apos;t include personal or customer details.</span>
        </div>
      </div>
    </Modal>
  );
}
