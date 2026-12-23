"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { backend, backendConfigured } from "@/lib/backend";
import { errMessage } from "@/components/account/errors";
import type { Profile } from "@/components/account/ProfileForm";
import { parseContact, type Contact } from "@/lib/registration";

export interface LedgerRow {
  month: string;
  saved_usd: number;
  earned_usd: number;
  empty_km_cut: number;
  co2_kg: number;
  loops: number;
}

interface AccountState {
  configured: boolean;
  ready: boolean;
  user: { id: string; email: string } | null;
  profile: Profile | null;
  /** Registration details (name, mobile number and its verification); null until the person has saved them. */
  contact: Contact | null;
  ledger: LedgerRow[];
  error: string | null;
  refreshKey: number;
  refresh: () => Promise<void>;
  /** Call after a write so dependent views reload. */
  bump: () => void;
  signOut: () => Promise<void>;
}

const Ctx = createContext<AccountState | null>(null);

export function useAccount(): AccountState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAccount must be used inside <AccountProvider>");
  return v;
}

/** Session, profile and ledger for the dashboard. Same Better Auth + RLS calls the old /account page made. */
export function AccountProvider({ children }: { children: ReactNode }) {
  const [configured] = useState(() => backendConfigured());
  const [ready, setReady] = useState(() => !backendConfigured());
  const [user, setUser] = useState<AccountState["user"]>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [contact, setContact] = useState<Contact | null>(null);
  const [ledger, setLedger] = useState<LedgerRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const refresh = useCallback(async () => {
    try {
      const { data } = await backend().auth.getSession();
      const u = data?.session?.user;
      if (!u) {
        setUser(null);
        setProfile(null);
        setContact(null);
        setLedger([]);
        return;
      }
      setUser({ id: u.id, email: u.email ?? "" });
      const p = await backend().from("producer_profiles").select("user_id,business_name,vehicle_type,preferred_lang").maybeSingle();
      if (p.error) throw p.error;
      setProfile((p.data as Profile | null) ?? null);
      // Older deployments without the contacts table simply show no contact; this must never block the workspace.
      const c = await backend().from("account_contacts").select("full_name,business_name,phone_e164,phone_verified_at,work_role,business_type,city").maybeSingle();
      setContact(c.error ? null : parseContact(c.data));
      const l = await backend().from("monthly_savings").select("month,saved_usd,earned_usd,empty_km_cut,co2_kg,loops").order("month", { ascending: false });
      if (!l.error) setLedger((l.data ?? []) as LedgerRow[]);
      setError(null);
    } catch (err) {
      setError(errMessage(err));
    }
  }, []);

  useEffect(() => {
    // Mount-time session load: state is only set after the awaited requests resolve.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (configured) void refresh().finally(() => setReady(true));
  }, [configured, refresh]);

  const bump = useCallback(() => {
    setRefreshKey((k) => k + 1);
    void refresh();
  }, [refresh]);

  const signOut = useCallback(async () => {
    await backend().auth.signOut();
    setUser(null);
    setProfile(null);
    setContact(null);
    setLedger([]);
  }, []);

  const value = useMemo(
    () => ({ configured, ready, user, profile, contact, ledger, error, refreshKey, refresh, bump, signOut }),
    [configured, ready, user, profile, contact, ledger, error, refreshKey, refresh, bump, signOut],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
