import { Lock, Route, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import { AccountEntry } from "@/components/account/AccountEntry";
import { Logo } from "@/components/shell/Logo";

export const metadata: Metadata = { title: "Sign in" };

export default function AccountPage() {
  return (
    <div className="auth ambient">
      <div className="auth-side">
        <Logo />
        <div className="stack-lg">
          <p className="quote text-grad">
            Fill the miles you were going to drive anyway, and keep your addresses to yourself.
          </p>
          <div className="stack" style={{ gap: 10 }}>
            <div className="row small muted"><Route size={16} style={{ color: "var(--brand)" }} /> Match only along roads your van already drives</div>
            <div className="row small muted"><ShieldCheck size={16} style={{ color: "var(--brand)" }} /> Cargo-safety rules keep florals away from compost</div>
            <div className="row small muted"><Lock size={16} style={{ color: "var(--warn)" }} /> Rivals see zone labels, never exact addresses</div>
          </div>
        </div>
        <p className="small faint" style={{ margin: 0 }}>Built for the AWS Amplify Your Ideas hackathon.</p>
      </div>
      <main className="auth-main" id="main" tabIndex={-1}>
        <div className="auth-card">
          <AccountEntry />
        </div>
      </main>
    </div>
  );
}
