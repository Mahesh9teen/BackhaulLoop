"use client";

import { PiggyBank } from "lucide-react";
import { useMemo, useState } from "react";
import { AreaChart } from "@/components/charts/Charts";
import { LoopsView } from "./LoopsView";
import { RequireAuth } from "@/components/shell/RequireAuth";
import { useAccount } from "@/components/shell/AccountProvider";
import { PostLeg, PostRequest } from "@/components/account/PostForms";
import { SavedRoutes } from "@/components/account/SavedRoutes";
import { CargoManifest } from "@/components/account/CargoManifest";
import { RunSheetView } from "@/components/account/RunSheetView";
import { DeliveryPlans } from "@/components/account/DeliveryPlans";
import { Cooperatives } from "@/components/account/Cooperatives";
import { ProfileForm } from "@/components/account/ProfileForm";
import { ContactCard } from "@/components/account/ContactCard";
import { AccountDeletedNotice, DataExportCard, DeleteAccountCard, SessionsCard } from "@/components/account/PrivacyData";
import type { ErasureResult } from "@/lib/accountData";
import { CardHeader, EmptyState, IconChip, PageHead } from "@/components/ui/primitives";
import { Kpi } from "./Kpi";
import { ImpactCard } from "./ImpactCard";
import { Leaf, Repeat2, Truck, Wallet } from "lucide-react";
import { formatUsd } from "@/lib/chartMath";

export function FleetPage() {
  const { user, profile, contact, bump } = useAccount();
  return (
    <>
      <PageHead title="Fleet DNA" description="Describe your vehicle and driver language. It decides which cargo your van can carry safely and which language handling notes arrive in." />
      <RequireAuth needsProfile={false}>
        {user && <div className="stack"><ContactCard /><ProfileForm userId={user.id} profile={profile} suggestedName={contact?.businessName} onSaved={bump} /><Cooperatives /></div>}
      </RequireAuth>
    </>
  );
}

export function PrivacyDataPage() {
  const { user } = useAccount();
  const [deleted, setDeleted] = useState<ErasureResult | null>(null);
  return (
    <>
      <PageHead title="Privacy & data" description="Your data is yours: download it, see where you are signed in, or delete your account. Read the full privacy notice at /privacy." />
      {deleted ? <AccountDeletedNotice result={deleted} /> : <RequireAuth needsProfile={false}>
        {user && <div className="stack"><DataExportCard /><SessionsCard /><DeleteAccountCard onDeleted={setDeleted} /></div>}
      </RequireAuth>}
    </>
  );
}

export function RoutesPage() {
  const { profile, bump } = useAccount();
  return (
    <>
      <PageHead title="Return trips" description="Trace the road your van drives home empty. Neighbours' deliveries along it become your extra revenue." />
      <RequireAuth>{profile && <div className="stack"><PostLeg vehicle={profile.vehicle_type} onPosted={bump} /><CargoManifest /><SavedRoutes onPosted={bump} /></div>}</RequireAuth>
    </>
  );
}

export function DeliveriesPage() {
  const { bump } = useAccount();
  return (
    <>
      <PageHead title="Deliveries" description="Post something that needs to move. Exact pickup and drop-off stay private until a driver and you both accept." />
      <RequireAuth><div className="stack"><PostRequest onPosted={bump} /><DeliveryPlans onPosted={bump} /></div></RequireAuth>
    </>
  );
}

export function LoopsPage() {
  return (
    <>
      <PageHead title="My loops" description="Find safe matches, run the blind handshake, and log crate photos as proof of condition." />
      <RequireAuth><LoopsView /></RequireAuth>
    </>
  );
}

export function RunSheetPage() {
  return (
    <>
      <PageHead title="Run sheet" description="Your accepted pickups and drop-offs in route order, with one GPS share for the whole trip. Works best on your phone, in the van." />
      <RequireAuth><RunSheetView /></RequireAuth>
    </>
  );
}

export function LedgerPage() {
  const { ledger } = useAccount();
  const totals = useMemo(
    () => ledger.reduce((s, r) => ({ saved: s.saved + Number(r.saved_usd), earned: s.earned + Number(r.earned_usd), km: s.km + Number(r.empty_km_cut), co2: s.co2 + Number(r.co2_kg), loops: s.loops + r.loops }), { saved: 0, earned: 0, km: 0, co2: 0, loops: 0 }),
    [ledger],
  );
  const area = [...ledger].reverse().map((r) => ({ label: r.month.slice(0, 7), value: Number(r.saved_usd) + Number(r.earned_usd) }));
  return (
    <>
      <PageHead title="Savings ledger" description="Every closed loop credits both businesses. Rows are written only by the database, never by the browser." />
      <RequireAuth>
        <div className="kpis">
          <Kpi label="Saved" value={totals.saved} format={formatUsd} icon={<Wallet size={16} />} good />
          <Kpi label="Earned" value={totals.earned} format={formatUsd} icon={<PiggyBank size={16} />} good />
          <Kpi label="Empty km used" value={totals.km} format={(n) => `${n.toFixed(1)} km`} icon={<Truck size={16} />} />
          <Kpi label="CO₂ avoided" value={totals.co2} format={(n) => `${n.toFixed(1)} kg`} icon={<Leaf size={16} />} />
        </div>
        <div className="card">
          <CardHeader icon={<IconChip tone="amber"><PiggyBank size={17} /></IconChip>} title="Monthly ledger" sub={`${totals.loops} loop${totals.loops === 1 ? "" : "s"} closed`} />
          {ledger.length === 0 ? (
            <EmptyState icon={<Repeat2 size={18} />} title="No closed loops yet">Close a loop with crate photos and your savings appear here.</EmptyState>
          ) : (
            <div className="stack">
              {area.length > 1 && <AreaChart data={area} format={(n) => `$${n}`} height={200} />}
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Month</th><th className="num">Saved</th><th className="num">Earned</th><th className="num">Empty km</th><th className="num">CO₂ kg</th><th className="num">Loops</th></tr></thead>
                  <tbody>
                    {ledger.map((l) => (
                      <tr key={l.month}><td>{l.month}</td><td className="num">{formatUsd(Number(l.saved_usd))}</td><td className="num">{formatUsd(Number(l.earned_usd))}</td><td className="num">{l.empty_km_cut}</td><td className="num">{l.co2_kg}</td><td className="num">{l.loops}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
        {totals.loops > 0 && (
          <ImpactCard impact={{ title: "My BackhaulLoop impact", loops: totals.loops, savedUsd: totals.saved + totals.earned, valueLabel: "saved & earned", emptyKm: totals.km, co2Kg: totals.co2, note: "Modelled estimates from my ledger, not audited figures." }} />
        )}
      </RequireAuth>
    </>
  );
}
