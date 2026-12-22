import { Compass } from "lucide-react";
import { ButtonLink } from "@/components/ui/Button";

export default function NotFound() {
  return (
    <div className="auth ambient" style={{ gridTemplateColumns: "1fr" }}>
      <main className="auth-main" id="main" tabIndex={-1}>
        <div className="card glass stack" style={{ textAlign: "center", justifyItems: "center", maxWidth: 440 }}>
          <span className="icon-chip"><Compass size={18} /></span>
          <h1 style={{ fontSize: "1.8rem", margin: 0 }}>Wrong turn</h1>
          <p className="muted" style={{ margin: 0 }}>That page doesn&apos;t exist, but plenty of empty return trips are waiting to be filled.</p>
          <div className="btn-row">
            <ButtonLink href="/" variant="primary">Back to home</ButtonLink>
            <ButtonLink href="/dashboard">Open dashboard</ButtonLink>
          </div>
        </div>
      </main>
    </div>
  );
}
