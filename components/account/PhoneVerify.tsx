"use client";

import { CheckCircle2, MessageSquareText } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/primitives";
import { backend } from "@/lib/backend";
import { isCompleteCode, OTP_LENGTH, RESEND_SECONDS, sanitizeCode, secondsLeft, sendErrorMessage, verifyMessage } from "@/lib/otp";
import { maskPhone } from "@/lib/registration";
import { accessToken } from "@/lib/session";
import { errMessage } from "./errors";

interface Props {
  phoneE164: string;
  /** Called once the number is verified. */
  onVerified: () => void | Promise<void>;
  /** Lets the person carry on without verifying (used inside the sign-up flow). */
  onSkip?: () => void;
}

type Stage = "idle" | "sent" | "unavailable";

/** Sends a text-message code to the saved number and checks it. If texting is not switched on, it says so plainly and keeps the number unverified. */
export function PhoneVerify({ phoneE164, onVerified, onSkip }: Props) {
  const [stage, setStage] = useState<Stage>("idle");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<"send" | "verify" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [wait, setWait] = useState({ seconds: 0, startedMs: 0 });
  const [now, setNow] = useState(Date.now);
  const input = useRef<HTMLInputElement>(null);
  const left = secondsLeft(wait.seconds, wait.startedMs, now);

  useEffect(() => {
    if (left <= 0) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [left]);

  const send = useCallback(async () => {
    setBusy("send"); setMessage(null);
    try {
      const response = await fetch("/api/phone/send", { method: "POST", headers: { authorization: `Bearer ${await accessToken()}` }, cache: "no-store" });
      const body = (await response.json().catch(() => ({}))) as { error?: string; retryAfterSeconds?: number };
      if (response.ok) {
        setStage("sent"); setCode(""); setWait({ seconds: body.retryAfterSeconds ?? RESEND_SECONDS, startedMs: Date.now() }); setNow(Date.now());
        window.setTimeout(() => input.current?.focus(), 50);
        return;
      }
      if (body.error === "sms_unavailable") { setStage("unavailable"); return; }
      if (response.status === 429 && typeof body.retryAfterSeconds === "number") setWait({ seconds: body.retryAfterSeconds, startedMs: Date.now() });
      if (body.error === "already_verified") { await onVerified(); return; }
      setMessage(sendErrorMessage(body.error));
    } catch {
      setMessage(sendErrorMessage(undefined));
    } finally {
      setBusy(null);
    }
  }, [onVerified]);

  async function verify(e: FormEvent) {
    e.preventDefault();
    if (!isCompleteCode(code)) { setMessage(`Enter the ${OTP_LENGTH}-digit code.`); return; }
    setBusy("verify"); setMessage(null);
    try {
      const result = await backend().rpc("verify_phone_otp", { p_code: sanitizeCode(code) });
      if (result.error) throw result.error;
      const data = result.data as { ok?: boolean; error?: string; attempts_left?: number } | null;
      if (data?.ok) { await onVerified(); return; }
      setMessage(verifyMessage(data ?? {}));
      if (data?.error && data.error !== "invalid_code") { setStage("idle"); setCode(""); }
    } catch (err) {
      setMessage(errMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return <section className="stack" aria-label="Verify your mobile number">
    <div className="row" style={{ gap: 8 }}><MessageSquareText size={18} aria-hidden="true" /><strong>Verify {maskPhone(phoneE164)}</strong></div>
    {stage === "unavailable" && <div className="note-box small" role="status">
      Text-message codes aren&apos;t switched on for this deployment yet, so your number is saved but stays <b>unverified</b>. Everything else works, and you can verify later from Fleet DNA once it is.
    </div>}
    {stage === "idle" && <p className="small muted" style={{ margin: 0 }}>We&apos;ll text a {OTP_LENGTH}-digit code to this number. It lasts 10 minutes.</p>}
    {stage === "sent" && <form className="stack" onSubmit={verify} noValidate>
      <div className="field" style={{ marginBottom: 0 }}>
        <label htmlFor="phone-code">Code from the text message</label>
        <input id="phone-code" ref={input} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" maxLength={OTP_LENGTH + 2} value={code}
          onChange={(e) => setCode(sanitizeCode(e.target.value))} placeholder="123456" aria-describedby="phone-code-help" style={{ letterSpacing: "0.3em", fontSize: "1.2rem" }} />
        <span className="xs faint" id="phone-code-help">Sent to {maskPhone(phoneE164)}. Never share this code.</span>
      </div>
      <Button variant="primary" block loading={busy === "verify"} disabled={!isCompleteCode(code)}>Verify number</Button>
    </form>}
    {message && <div className="alert" role="alert">{message}</div>}
    {stage !== "unavailable" && <div className="btn-row">
      <Button type="button" onClick={() => void send()} loading={busy === "send"} disabled={left > 0}>
        {stage === "sent" ? (left > 0 ? `Resend in ${left}s` : "Resend code") : "Text me a code"}
      </Button>
    </div>}
    {onSkip && <button type="button" className="btn ghost small" onClick={onSkip}>{stage === "unavailable" ? "Continue" : "Skip for now"}</button>}
  </section>;
}

export function PhoneVerifiedBadge() {
  return <Badge tone="green"><CheckCircle2 size={12} /> Number verified</Badge>;
}
