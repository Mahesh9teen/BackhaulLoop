"use client";

import { CircleHelp, ExternalLink } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Badge } from "@/components/ui/primitives";
import { isHelpShortcut, pageHelpFor, type PageHelp } from "@/lib/help";

export function PageHelpBody({ help }: { help: PageHelp }) {
  return (
    <div className="stack">
      <p className="small muted" style={{ margin: 0 }}>{help.summary}</p>
      <div>
        <h3 className="help-h">Steps</h3>
        <ol className="help-list">{help.steps.map((s) => <li key={s}>{s}</li>)}</ol>
      </div>
      <div>
        <h3 className="help-h">Good to know</h3>
        <ul className="help-list">{help.tips.map((t) => <li key={t}>{t}</li>)}</ul>
      </div>
      {help.needsAccount && <Badge tone="amber">Needs an account</Badge>}
    </div>
  );
}

/** Topbar button that opens help for the current page; the "?" key does the same outside form fields. */
export function PageHelpButton() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const help = pageHelpFor(pathname);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isHelpShortcut(e)) return;
      e.preventDefault();
      setOpen(true);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      <button type="button" className="btn ghost small icon" data-tour="help" onClick={() => setOpen(true)} aria-label="Help for this page" title="Help for this page (?)">
        <CircleHelp size={18} />
      </button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={`Help: ${help.title}`}
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>Close</Button>
            <Link href="/dashboard/help" className="btn primary" onClick={() => setOpen(false)}>
              Open help center <ExternalLink size={14} />
            </Link>
          </>
        }
      >
        <PageHelpBody help={help} />
      </Modal>
    </>
  );
}
