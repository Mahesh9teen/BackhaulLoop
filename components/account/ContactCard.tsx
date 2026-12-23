"use client";

import { IdCard, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useAccount } from "@/components/shell/AccountProvider";
import { Button } from "@/components/ui/Button";
import { Badge, CardHeader, IconChip } from "@/components/ui/primitives";
import { BUSINESS_TYPES, maskPhone, WORK_ROLES } from "@/lib/registration";
import { PhoneVerifiedBadge, PhoneVerify } from "./PhoneVerify";
import { RegistrationForm } from "./RegistrationForm";

const label = (list: ReadonlyArray<{ id: string; label: string }>, id: string | null) => list.find((x) => x.id === id)?.label ?? null;

/** Your registration details: view, edit, and verify the mobile number. Only the signed-in owner can read or change them. */
export function ContactCard() {
  const { user, contact, bump } = useAccount();
  const [mode, setMode] = useState<"view" | "edit" | "verify">("view");
  // The number just saved, so the verify step never shows a stale one while the account refreshes.
  const [savedPhone, setSavedPhone] = useState<string | null>(null);
  if (!user) return null;

  if (!contact) {
    return <section className="card stack" aria-label="Finish your registration">
      <CardHeader icon={<IconChip tone="amber"><IdCard size={17} /></IconChip>} title="Finish your registration" sub="Your name and mobile number, so we can confirm it's really you." />
      <RegistrationForm contact={null} submitLabel="Save details" onSaved={() => bump()} />
    </section>;
  }

  return <section className="card stack" aria-label="Your contact details">
    <CardHeader icon={<IconChip tone="violet"><IdCard size={17} /></IconChip>} title="Your contact details" sub="Private to you. Other businesses never see them."
      action={mode === "view" ? <Button size="sm" onClick={() => setMode("edit")}>Edit</Button> : undefined} />
    {mode === "edit" && <RegistrationForm contact={contact} submitLabel="Save changes" onSaved={({ phoneChanged, phoneVerified, phoneE164 }) => { bump(); setSavedPhone(phoneE164); setMode(phoneChanged && !phoneVerified ? "verify" : "view"); }} />}
    {mode === "edit" && <button type="button" className="btn ghost small" onClick={() => setMode("view")}>Cancel</button>}
    {mode !== "edit" && <dl className="stack small" style={{ margin: 0, gap: 6 }}>
      <div className="row-between"><dt className="muted">Name</dt><dd style={{ margin: 0 }}>{contact.fullName}</dd></div>
      <div className="row-between"><dt className="muted">Business</dt><dd style={{ margin: 0 }}>{contact.businessName}</dd></div>
      <div className="row-between"><dt className="muted">Mobile</dt><dd style={{ margin: 0 }}>{maskPhone(contact.phoneE164)} {contact.phoneVerified ? <PhoneVerifiedBadge /> : <Badge tone="amber">Not verified</Badge>}</dd></div>
      {label(WORK_ROLES, contact.workRole) && <div className="row-between"><dt className="muted">You</dt><dd style={{ margin: 0 }}>{label(WORK_ROLES, contact.workRole)}</dd></div>}
      {label(BUSINESS_TYPES, contact.businessType) && <div className="row-between"><dt className="muted">Type</dt><dd style={{ margin: 0 }}>{label(BUSINESS_TYPES, contact.businessType)}</dd></div>}
      {contact.city && <div className="row-between"><dt className="muted">Area</dt><dd style={{ margin: 0 }}>{contact.city}</dd></div>}
    </dl>}
    {mode === "view" && !contact.phoneVerified && <Button onClick={() => { setSavedPhone(null); setMode("verify"); }}>Verify my number</Button>}
    {mode === "verify" && <PhoneVerify phoneE164={savedPhone ?? contact.phoneE164} onVerified={() => { bump(); setMode("view"); }} onSkip={() => setMode("view")} />}
  </section>;
}

/** A single line on the Overview for accounts that have not saved their details yet (older accounts, abandoned sign-ups). */
export function ContactNudge() {
  const { user, contact, ready, configured } = useAccount();
  if (!configured || !ready || !user || contact) return null;
  return <div className="note-box small row-between" role="status" data-testid="contact-nudge">
    <span><ShieldAlert size={14} style={{ verticalAlign: -2 }} aria-hidden="true" /> Finish your registration: add your name and mobile number.</span>
    <Link className="btn small primary" href="/dashboard/fleet">Add details</Link>
  </div>;
}
