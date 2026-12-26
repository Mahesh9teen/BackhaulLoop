"use client";

import { LockKeyhole, ServerOff, UserRoundCog } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { AuthForm } from "@/components/account/AuthForm";
import { EmptyState, Skeleton } from "@/components/ui/primitives";
import { ButtonLink } from "@/components/ui/Button";
import { useI18n } from "@/lib/useI18n";
import { useAccount } from "./AccountProvider";

/** Gates the account pages. The simulator and overview stay public (zero-login). */
export function RequireAuth({ children, needsProfile = true }: { children: ReactNode; needsProfile?: boolean }) {
  const { configured, ready, user, profile, error, refresh } = useAccount();
  const { t } = useI18n();

  if (!configured) {
    return (
      <div className="card">
        <EmptyState icon={<ServerOff size={18} />} title="Backend not connected" action={<ButtonLink href="/dashboard/simulator" variant="primary">Open the simulator</ButtonLink>}>
          Accounts need the Amplify backend. Run <code>aws amplifygen3 local run</code> or deploy to enable sign-in. The{" "}
          <Link href="/dashboard/simulator">zero-login simulator</Link> works without it.
        </EmptyState>
      </div>
    );
  }
  if (!ready) {
    return (
      <div className="card stack" aria-label="Loading your workspace">
        <Skeleton h={22} w="40%" />
        <Skeleton h={14} />
        <Skeleton h={14} w="80%" />
        <Skeleton h={120} />
      </div>
    );
  }
  if (!user) {
    return (
      <div className="stack">
        <div className="note-box small" role="status" data-testid="signed-out-note">
          {error
            ? <>We couldn&apos;t check your sign-in ({error}). <button type="button" className="btn small" onClick={() => void refresh()}>{t("Try again")}</button></>
            : <>{t("You are not signed in on this browser. Your sign-in is kept per web address, so signing in on another address (such as a preview link) or in a private window does not carry over. Sign in below to continue.")}</>}
        </div>
      <div className="grid-2" style={{ alignItems: "start" }}>
        <AuthForm onDone={refresh} />
        <div className="card">
          <EmptyState icon={<LockKeyhole size={18} />} title="Sign in to manage your fleet">
            Post return trips, request deliveries, accept loops and build your savings ledger. Everything runs under row-level security as you.
          </EmptyState>
        </div>
      </div>
      </div>
    );
  }
  if (needsProfile && !profile) {
    return (
      <div className="card">
        <EmptyState icon={<UserRoundCog size={18} />} title="Set up your Fleet DNA first" action={<ButtonLink href="/dashboard/fleet" variant="primary">Open Fleet DNA</ButtonLink>}>
          Your vehicle decides which cargo it can safely carry on a return leg.
        </EmptyState>
      </div>
    );
  }
  return <>{children}</>;
}
