"use client";

import { Building2, MapPin, Phone, UserRound } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { sendAccountEmail } from "@/lib/accountMail";
import { backend } from "@/lib/backend";
import { BUSINESS_TYPES, WORK_ROLES, validateRegistration, type Contact, type RegistrationErrors } from "@/lib/registration";
import { errMessage } from "./errors";

interface Props {
  /** Existing details to edit; null for a first registration. */
  contact: Contact | null;
  submitLabel?: string;
  onSaved: (result: { phoneVerified: boolean; phoneChanged: boolean; phoneE164: string }) => void | Promise<void>;
}

function Field({ id, label, error, hint, children }: { id: string; label: string; error?: string; hint?: string; children: React.ReactNode }) {
  return <div className="field" style={{ marginBottom: 0 }}>
    <label htmlFor={id}>{label}</label>
    {children}
    {hint && !error && <span className="xs faint" id={`${id}-hint`}>{hint}</span>}
    {error && <span className="xs" id={`${id}-error`} role="alert" style={{ color: "var(--danger)" }}>{error}</span>}
  </div>;
}

/** Name, business, mobile number and a few optional details. The number is checked here and again by the database. */
export function RegistrationForm({ contact, submitLabel = "Save and continue", onSaved }: Props) {
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<RegistrationErrors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const needsTerms = contact === null;

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const checked = validateRegistration({
      fullName: String(f.get("fullName") ?? ""), businessName: String(f.get("businessName") ?? ""), phone: String(f.get("phone") ?? ""),
      workRole: String(f.get("workRole") ?? ""), businessType: String(f.get("businessType") ?? ""), city: String(f.get("city") ?? ""),
      terms: f.get("terms") === "on", needsTerms,
    });
    if (!checked.ok) { setErrors(checked.errors); setProblem(null); return; }
    setErrors({}); setProblem(null); setBusy(true);
    const v = checked.values;
    try {
      const result = await backend().rpc("save_contact", { p_full_name: v.fullName, p_business_name: v.businessName, p_phone: v.phone, p_work_role: v.workRole, p_business_type: v.businessType, p_city: v.city, p_terms: needsTerms ? v.terms : false });
      if (result.error) throw result.error;
      if (contact === null) sendAccountEmail("welcome");
      const data = result.data as { phone_verified?: boolean } | null;
      await onSaved({ phoneVerified: data?.phone_verified === true, phoneChanged: contact === null || contact.phoneE164 !== v.phone, phoneE164: v.phone });
    } catch (err) {
      const message = errMessage(err);
      setProblem(message.includes("invalid_phone") ? "That mobile number isn't valid." : message.includes("terms_required") ? "Please agree to the terms and privacy notice." : message.includes("permission denied") ? "Please sign in again." : message);
    } finally {
      setBusy(false);
    }
  }

  const aria = (key: keyof RegistrationErrors, id: string, hint?: boolean) => ({ "aria-invalid": errors[key] ? true : undefined, "aria-describedby": errors[key] ? `${id}-error` : hint ? `${id}-hint` : undefined });
  return <form className="stack" onSubmit={submit} noValidate aria-label="Your details">
    {problem && <div className="alert" role="alert">{problem}</div>}
    <Field id="fullName" label="Your full name" error={errors.fullName}>
      <div className="input-icon"><UserRound size={16} /><input id="fullName" name="fullName" autoComplete="name" defaultValue={contact?.fullName} maxLength={80} data-step-focus required {...aria("fullName", "fullName")} /></div>
    </Field>
    <Field id="businessName" label="Business name" error={errors.businessName}>
      <div className="input-icon"><Building2 size={16} /><input id="businessName" name="businessName" autoComplete="organization" defaultValue={contact?.businessName} maxLength={80} required {...aria("businessName", "businessName")} /></div>
    </Field>
    <Field id="phone" label="Mobile number" error={errors.phone} hint="With country code, for example +1 503 555 0100. We text a code to confirm it.">
      <div className="input-icon"><Phone size={16} /><input id="phone" name="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="+1 503 555 0100" defaultValue={contact?.phoneE164} required {...aria("phone", "phone", true)} /></div>
    </Field>
    <div className="grid-2" style={{ gap: 12 }}>
      <Field id="workRole" label="What you do (optional)" error={errors.workRole}>
        <select id="workRole" name="workRole" defaultValue={contact?.workRole ?? ""}><option value="">Not sure yet</option>{WORK_ROLES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}</select>
      </Field>
      <Field id="businessType" label="Business type (optional)" error={errors.businessType}>
        <select id="businessType" name="businessType" defaultValue={contact?.businessType ?? ""}><option value="">Choose…</option>{BUSINESS_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</select>
      </Field>
    </div>
    <Field id="city" label="City or area (optional)" error={errors.city}>
      <div className="input-icon"><MapPin size={16} /><input id="city" name="city" autoComplete="address-level2" defaultValue={contact?.city ?? ""} maxLength={80} {...aria("city", "city")} /></div>
    </Field>
    {needsTerms && <div className="field" style={{ marginBottom: 0 }}>
      <label className="small" style={{ display: "flex", gap: 8, alignItems: "flex-start", fontWeight: 400 }}>
        <input type="checkbox" name="terms" style={{ width: "auto", marginTop: 3 }} aria-invalid={errors.terms ? true : undefined} aria-describedby={errors.terms ? "terms-error" : undefined} />
        <span>I agree to the <Link href="/privacy" target="_blank">terms and privacy notice</Link>.</span>
      </label>
      {errors.terms && <span className="xs" id="terms-error" role="alert" style={{ color: "var(--danger)" }}>{errors.terms}</span>}
    </div>}
    <p className="xs faint" style={{ margin: 0 }}>Only you can see these details. Other businesses never see your name, number or address.</p>
    <Button variant="primary" size="lg" block loading={busy}>{busy ? "Saving…" : submitLabel}</Button>
  </form>;
}
