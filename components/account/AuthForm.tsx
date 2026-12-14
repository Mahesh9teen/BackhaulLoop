"use client";

import { Lock, Mail, ShieldCheck } from "lucide-react";
import { useState, type FormEvent } from "react";
import { backend } from "@/lib/backend";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { errMessage } from "./errors";

export function AuthForm({ onDone, bare = false }: { onDone: () => void | Promise<void>; bare?: boolean }) {
  const { toast } = useToast();
  const [mode, setMode] = useState<"in" | "up">("in");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const email = String(form.get("email")).trim();
    const password = String(form.get("password"));
    setBusy(true);
    setError(null);
    try {
      const { error: err } =
        mode === "up"
          ? await backend().auth.signUp.email({ email, password, name: email.split("@")[0] })
          : await backend().auth.signIn.email({ email, password });
      if (err) throw err;
      toast({ tone: "success", title: mode === "up" ? "Account created" : "Welcome back", description: email });
      await onDone();
    } catch (err) {
      const message = errMessage(err);
      setError(message);
      toast({ tone: "error", title: mode === "up" ? "Couldn't create your account" : "Couldn't sign you in", description: message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className={bare ? "stack" : "card glass stack"} onSubmit={submit} style={bare ? { width: "100%" } : undefined}>
      <div>
        <h2 style={{ fontSize: "1.5rem", marginBottom: 6 }}>{mode === "in" ? "Welcome back" : "Create your producer account"}</h2>
        <p className="muted small" style={{ margin: 0 }}>
          {mode === "in" ? "Sign in to manage your fleet, routes and loops." : "Free on the Amplify Basic plan. Takes under a minute."}
        </p>
      </div>
      {error && <div className="alert" role="alert">{error}</div>}
      <div className="field" style={{ marginBottom: 0 }}>
        <label htmlFor="email">Email</label>
        <div className="input-icon">
          <Mail size={16} />
          <input id="email" name="email" type="email" autoComplete="email" placeholder="you@bakery.com" required />
        </div>
      </div>
      <div className="field" style={{ marginBottom: 0 }}>
        <label htmlFor="password">Password</label>
        <div className="input-icon">
          <Lock size={16} />
          <input id="password" name="password" type="password" autoComplete={mode === "in" ? "current-password" : "new-password"} placeholder="8+ characters" minLength={8} required />
        </div>
      </div>
      <Button variant="primary" size="lg" block loading={busy}>{busy ? "Please wait…" : mode === "in" ? "Sign in" : "Create account"}</Button>
      <p className="small muted" style={{ margin: 0, textAlign: "center" }}>
        {mode === "in" ? "New here?" : "Already registered?"}{" "}
        <button type="button" onClick={() => setMode(mode === "in" ? "up" : "in")} style={{ background: "none", border: 0, color: "var(--brand)", font: "inherit", fontWeight: 600, cursor: "pointer", padding: 0 }}>
          {mode === "in" ? "Create an account" : "Sign in"}
        </button>
      </p>
      <p className="xs faint" style={{ margin: 0, display: "flex", gap: 6, alignItems: "center", justifyContent: "center" }}>
        <ShieldCheck size={13} /> Better Auth · every query runs as you under row-level security
      </p>
    </form>
  );
}
