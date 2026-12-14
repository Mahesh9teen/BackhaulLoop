"use client";

import { MyLoops } from "@/components/account/MyLoops";
import { useAccount } from "@/components/shell/AccountProvider";

export function LoopsView() {
  const { user, profile, refreshKey } = useAccount();
  if (!user || !profile) return null;
  return <MyLoops userId={user.id} lang={profile.preferred_lang} refreshKey={refreshKey} />;
}
