"use client";

import { KeyRound, Lock, Mail, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { sendAccountEmail } from "@/lib/accountMail";
import { useI18n } from "@/lib/useI18n";
import { backend } from "@/lib/backend";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { isCompleteCode, OTP_LENGTH, sanitizeCode, secondsLeft } from "@/lib/otp";
import { parseContact } from "@/lib/registration";
import { errMessage } from "./errors";
import { PhoneVerify } from "./PhoneVerify";
import { RegistrationForm } from "./RegistrationForm";

type Step = "email" | "code" | "details" | "phone";

const EMAIL_RESEND_SECONDS = 60;
const CONTACT_COLUMNS = "full_name,business_name,phone_e164,phone_verified_at,work_role,business_type,city";

/** Maps the backend's codes to something a shopkeeper can act on. */
export function codeErrorMessage(err: unknown): string {
  const o = err as { code?: string; status?: number } | null;
  if (o?.status === 429 || o?.code === "over_request_rate_limit") return "Too many tries. Wait a minute, then try again.";
  if (o?.code === "INVALID_OTP" || o?.code === "OTP_EXPIRED") return "That code isn't right, or it has expired. Check it or request a new one.";
  if (o?.code === "TOO_MANY_ATTEMPTS") return "Too many wrong codes. Request a new one.";
  return errMessage(err);
}

/**
 * Passwordless sign-in and sign-up: email -> 6-digit emailed code -> (first time only) your details -> mobile number code.
 * A signed-in account with no saved details is sent to the details step, which covers older accounts and abandoned sign-ups.
 */
export function AuthForm({ onDone, bare = false }: { onDone: () => void | Promise<void>; bare?: boolean }) {
  const { toast } = useToast();
  const { t } = useI18n();
  const [step, setStep] = useState<Step>("email");
  const [usePassword, setUsePassword] = useState(false);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [phone, setPhone] = useState("");
  const [resendStartedMs, setResendStartedMs] = useState(0);
  const [now, setNow] = useState(Date.now);
  const root = useRef<HTMLDivElement>(null);
  const left = secondsLeft(EMAIL_RESEND_SECONDS, resendStartedMs, now);

  useEffect(() => {
    if (left <= 0) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [left]);

  // Move focus to the first field of each new step so keyboard and screen-reader users land in the right place.
  useEffect(() => {
    root.current?.querySelector<HTMLElement>("[data-step-focus]")?.focus();
  }, [step, usePassword]);

  const finish = useCallback(async (welcome: string, address: string) => {
    toast({ tone: "success", title: welcome, description: address });
    await onDone();
  }, [onDone, toast]);

  /** After any successful sign-in: carry on to the details step only if this account has none yet. */
  const afterSignedIn = useCallback(async (address: string) => {
    const result = await backend().from("account_contacts").select(CONTACT_COLUMNS).maybeSingle();
    if (result.error) throw result.error;
    if (parseContact(result.data)) { sendAccountEmail("signin"); await finish(t("Welcome back"), address); return; }
    setStep("details");
  }, [finish, t]);

  const startCodeStep = () => { setCode(""); setResendStartedMs(Date.now()); setNow(Date.now()); setStep("code"); };

  async function submitEmail(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const address = String(form.get("email") ?? "").trim();
    setEmail(address); setBusy(true); setError(null);
    try {
      if (usePassword) {
        const { error: err } = await backend().auth.signIn.email({ email: address, password: String(form.get("password") ?? "") });
        if (err) throw err;
        await afterSignedIn(address);
      } else {
        const result = await backend().auth.emailOtp.sendVerificationOtp({ email: address });
        if (result.error) throw result.error;
        startCodeStep();
      }
    } catch (err) {
      const message = usePassword ? errMessage(err) : codeErrorMessage(err);
      setError(message);
      toast({ tone: "error", title: usePassword ? "Couldn't sign you in" : "Couldn't send the code", description: message });
    } finally { setBusy(false); }
  }

  async function submitCode(e: FormEvent) {
    e.preventDefault();
    if (!isCompleteCode(code)) { setError(`Enter the ${OTP_LENGTH}-digit code from your email.`); return; }
    setBusy(true); setError(null);
    try {
      const { error: err } = await backend().auth.signIn.emailOtp({ email, otp: sanitizeCode(code) });
      if (err) throw err;
      await afterSignedIn(email);
    } catch (err) {
      const message = codeErrorMessage(err);
      setError(message);
      toast({ tone: "error", title: "Couldn't verify the code", description: message });
    } finally { setBusy(false); }
  }

  async function resendCode() {
    setBusy(true); setError(null);
    try {
      const result = await backend().auth.emailOtp.sendVerificationOtp({ email });
      if (result.error) throw result.error;
      setCode(""); setResendStartedMs(Date.now()); setNow(Date.now());
      toast({ tone: "info", title: "New code sent", description: email });
    } catch (err) { setError(codeErrorMessage(err)); }
    finally { setBusy(false); }
  }

  const titles: Record<Step, { h: string; p: string }> = {
    email: { h: usePassword ? t("Sign in with your password") : t("Sign in or create your account"), p: usePassword ? t("For accounts created with a password.") : t("We email you a 6-digit code. No password to remember.") },
    code: { h: t("Check your email"), p: t("We sent a {n}-digit code to {email}. It can take a minute.", { n: OTP_LENGTH, email }) },
    details: { h: t("Tell us about your business"), p: t("Step 2 of 3 · Your email is verified.") },
    phone: { h: t("Confirm your mobile number"), p: t("Step 3 of 3 · We text a code to be sure it's yours.") },
  };

  return (
    <div ref={root} className={bare ? "stack" : "card glass stack"} style={bare ? { width: "100%" } : undefined}>
      <div>
        <h2 style={{ fontSize: "1.5rem", marginBottom: 6 }}>{titles[step].h}</h2>
        <p className="muted small" style={{ margin: 0 }} role="status" aria-live="polite">{titles[step].p}</p>
      </div>
      {error && <div className="alert" role="alert">{error}</div>}

      {step === "email" && <form className="stack" onSubmit={submitEmail} aria-label={usePassword ? "Sign in with password" : "Sign in with an emailed code"}>
        <div className="field" style={{ marginBottom: 0 }}>
          <label htmlFor="email">{t("Email")}</label>
          <div className="input-icon"><Mail size={16} /><input id="email" name="email" type="email" autoComplete="email" placeholder="you@bakery.com" defaultValue={email} data-step-focus required /></div>
        </div>
        {usePassword && <div className="field" style={{ marginBottom: 0 }}>
          <label htmlFor="password">{t("Password")}</label>
          <div className="input-icon"><Lock size={16} /><input id="password" name="password" type="password" autoComplete="current-password" minLength={8} required /></div>
        </div>}
        <Button variant="primary" size="lg" block loading={busy}>{busy ? t("Please wait…") : usePassword ? t("Sign in") : t("Email me a code")}</Button>
        <p className="small muted" style={{ margin: 0, textAlign: "center" }}>
          {usePassword ? t("Prefer a code?") : t("Have an older account with a password?")}{" "}
          <button type="button" onClick={() => { setUsePassword(!usePassword); setError(null); }} style={{ background: "none", border: 0, color: "var(--brand)", font: "inherit", fontWeight: 600, cursor: "pointer", padding: 0 }}>
            {usePassword ? t("Email me a code") : t("Use your password")}
          </button>
        </p>
        {!usePassword && <p className="xs faint" style={{ margin: 0, textAlign: "center" }}>{t("New here? Enter your email: we create your account once you confirm it.")}</p>}
      </form>}

      {step === "code" && <form className="stack" onSubmit={submitCode} noValidate aria-label="Enter your emailed code">
        <div className="field" style={{ marginBottom: 0 }}>
          <label htmlFor="email-code">{t("6-digit code")}</label>
          <div className="input-icon"><KeyRound size={16} /><input id="email-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" maxLength={OTP_LENGTH + 2} value={code} data-step-focus
            onChange={(e) => setCode(sanitizeCode(e.target.value))} placeholder="123456" style={{ letterSpacing: "0.3em", fontSize: "1.2rem" }} /></div>
        </div>
        <Button variant="primary" size="lg" block loading={busy} disabled={!isCompleteCode(code)}>{busy ? t("Checking…") : t("Verify and continue")}</Button>
        <div className="row-between">
          <button type="button" className="btn ghost small" onClick={() => { setStep("email"); setError(null); }}>{t("Use a different email")}</button>
          <button type="button" className="btn ghost small" disabled={left > 0 || busy} onClick={() => void resendCode()}>{left > 0 ? t("Resend in {n}s", { n: left }) : t("Resend code")}</button>
        </div>
      </form>}

      {step === "details" && <RegistrationForm contact={null} onSaved={async ({ phoneVerified, phoneE164 }) => {
        if (phoneVerified) { await finish(t("You're all set"), email); return; }
        setPhone(phoneE164); setStep("phone");
      }} />}

      {step === "phone" && <PhoneVerify phoneE164={phone} onVerified={() => finish(t("Number verified"), email)} onSkip={() => void finish(t("Account ready"), email)} />}

      <p className="xs faint" style={{ margin: 0, display: "flex", gap: 6, alignItems: "center", justifyContent: "center" }}>
        <ShieldCheck size={13} /> Better Auth · every query runs as you under row-level security
      </p>
    </div>
  );
}
