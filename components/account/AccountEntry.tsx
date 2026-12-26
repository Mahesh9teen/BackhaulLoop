"use client";

import { ArrowLeft, ServerOff } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { backend, backendConfigured } from "@/lib/backend";
import { EmptyState, Skeleton } from "@/components/ui/primitives";
import { ButtonLink } from "@/components/ui/Button";
import { LanguageSwitcher } from "@/components/shell/LanguageSwitcher";
import { useI18n } from "@/lib/useI18n";
import { AuthForm } from "./AuthForm";

/** Standalone sign-in/sign-up. Signed-in visitors go straight to the dashboard. */
export function AccountEntry() {
  const { t } = useI18n();
  const router = useRouter();
  const [configured] = useState(() => backendConfigured());
  const [checking, setChecking] = useState(() => backendConfigured());

  useEffect(() => {
    if (!configured) return;
    let cancelled = false;
    backend()
      .auth.getSession()
      .then(({ data }) => {
        if (cancelled) return;
        if (data?.session) router.replace("/dashboard");
        else setChecking(false);
      })
      .catch(() => !cancelled && setChecking(false));
    return () => {
      cancelled = true;
    };
  }, [configured, router]);

  if (!configured) {
    return (
      <div className="card glass">
        <EmptyState icon={<ServerOff size={18} />} title="Backend not connected" action={<ButtonLink href="/dashboard/simulator" variant="primary">Open the simulator</ButtonLink>}>
          Accounts need the Amplify backend. Run <code>aws amplifygen3 local run</code> or deploy to enable sign-in. The zero-login simulator works without it.
        </EmptyState>
      </div>
    );
  }
  if (checking) {
    return (
      <div className="card glass stack" aria-busy="true" aria-label="Checking your session">
        <Skeleton h={28} w="60%" /><Skeleton h={14} /><Skeleton h={44} /><Skeleton h={44} /><Skeleton h={48} />
      </div>
    );
  }
  return (
    <div className="stack">
      <div className="row-between"><Link href="/" className="small muted" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><ArrowLeft size={14} /> {t("Back to home")}</Link><LanguageSwitcher /></div>
      <AuthForm onDone={() => router.replace("/dashboard/fleet")} />
    </div>
  );
}
