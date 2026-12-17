"use client";

import { Download, FileText, Printer } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useAccount } from "@/components/shell/AccountProvider";
import { RequireAuth } from "@/components/shell/RequireAuth";
import { Button } from "@/components/ui/Button";
import { downloadFile } from "@/components/ui/downloadCsv";
import { Badge, CardHeader, EmptyState, IconChip, PageHead } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/Toast";
import { errMessage } from "@/components/account/errors";
import { backend } from "@/lib/backend";
import { formatUsd } from "@/lib/chartMath";
import { percent } from "@/lib/fees";
import { monthLabel, monthStart, parseIssued, parseSnapshot, STATEMENT_NOTES, statementCsv, statementFilename, type IssuedStatement, type StatementSnapshot } from "@/lib/statement";
import { useDebouncedQuery } from "@/lib/useDebouncedQuery";

interface Shown { snapshot: StatementSnapshot; number: string | null; issuedAt: string | null; hash: string | null }

export function StatementDocument({ shown }: { shown: Shown }) {
  const { snapshot: s } = shown;
  return <article className="card stack statement-print" aria-label="Statement">
    <header className="stack" style={{ gap: 4 }}>
      <h2 style={{ margin: 0 }}>{shown.number ? `Statement ${shown.number}` : "Statement preview"}</h2>
      <p className="muted small" style={{ margin: 0 }}>
        {s.businessName} · {monthLabel(s.periodStart)} ({s.periodStart} to {s.periodEnd}) · {s.currency} · {s.final ? "final period" : "period still open"}
        {shown.issuedAt ? ` · issued ${new Date(shown.issuedAt).toLocaleString()}` : " · not issued"}
      </p>
      {shown.hash && <p className="faint small" style={{ margin: 0, wordBreak: "break-all" }}>Content hash (SHA-256): {shown.hash}</p>}
    </header>
    <div className="table-wrap">
      <table className="table">
        <thead><tr><th>Date (UTC)</th><th>Ref</th><th>Role</th><th>Zones</th><th className="num">Agreed price</th><th className="num">Platform fee</th><th className="num">You pay / receive</th><th className="num">Net benefit</th></tr></thead>
        <tbody>
          {s.lines.map((l) => <tr key={`${l.reference}-${l.role}-${l.date}`}>
            <td>{l.date.slice(0, 10)}</td><td>{l.reference}</td><td>{l.role}</td><td>{l.zoneFrom} → {l.zoneTo}</td>
            <td className="num">{formatUsd(l.agreedPriceUsd)}</td>
            <td className="num">{l.feeStatus === "charged" ? formatUsd(l.platformFeeUsd) : "none"}</td>
            <td className="num">{l.role === "sender" ? `−${formatUsd(l.settlementUsd)}` : formatUsd(l.settlementUsd)}</td>
            <td className="num">{l.netBenefitUsd === null ? "n/a" : formatUsd(l.netBenefitUsd)}</td>
          </tr>)}
          {s.lines.length === 0 && <tr><td colSpan={8} className="muted">No delivered loops in this period.</td></tr>}
        </tbody>
        <tfoot>
          <tr><th colSpan={4}>{s.totals.loops} loop{s.totals.loops === 1 ? "" : "s"} ({s.totals.senderLoops} sent, {s.totals.driverLoops} driven)</th>
            <th className="num" colSpan={2}>Fees {formatUsd(s.totals.platformFeesUsd)}</th>
            <th className="num">{s.totals.payableUsd > 0 ? `Payable ${formatUsd(s.totals.payableUsd)}` : ""}{s.totals.payableUsd > 0 && s.totals.receivableUsd > 0 ? " · " : ""}{s.totals.receivableUsd > 0 ? `Receivable ${formatUsd(s.totals.receivableUsd)}` : ""}</th>
            <th className="num">{formatUsd(s.totals.netBenefitUsd)}</th></tr>
        </tfoot>
      </table>
    </div>
    {s.feeSchedules.length > 0 && <p className="small">Fee schedule{s.feeSchedules.length > 1 ? "s" : ""}: {s.feeSchedules.map((f) => `${f.label} (${percent(f.feeRate)} of savings, sender pays ${percent(f.senderShare)})`).join("; ")}.</p>}
    <ul className="small muted" style={{ margin: 0, paddingLeft: "1.1rem" }}>{STATEMENT_NOTES.map((n) => <li key={n}>{n}</li>)}</ul>
  </article>;
}

function StatementsPanel() {
  const { ledger, refreshKey } = useAccount();
  const { toast } = useToast();
  const months = useMemo(() => [...new Set(ledger.map((row) => monthStart(row.month)))].sort().reverse(), [ledger]);
  const [picked, setPicked] = useState<string | null>(null);
  const month = picked && months.includes(picked) ? picked : months[0] ?? null;
  const [issued, setIssued] = useState<IssuedStatement[]>([]);
  const [viewing, setViewing] = useState<Shown | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const preview = useDebouncedQuery(month ? `${month}|${refreshKey}` : null, async () => {
    const result = await backend().rpc("preview_statement", { p_period: month });
    if (result.error) throw result.error;
    return parseSnapshot(result.data);
  }, 0);

  const loadIssued = useCallback(async () => {
    const result = await backend().from("statements").select("id,number,revision,issued_at,content_hash,snapshot").order("period_start", { ascending: false }).order("revision", { ascending: false }).limit(60);
    if (result.error) throw result.error;
    setIssued((result.data ?? []).map((row) => parseIssued(row)));
  }, []);
  useEffect(() => {
    let live = true;
    // Mount/refresh load: state is only set after the awaited request resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadIssued().catch((err: unknown) => { if (live) setError(errMessage(err)); });
    return () => { live = false; };
  }, [loadIssued, refreshKey]);

  async function issue() {
    if (!month) return;
    setBusy(true); setError(null);
    try {
      const result = await backend().rpc("issue_statement", { p_period: month });
      if (result.error) throw result.error;
      const statement = parseIssued(result.data);
      await loadIssued();
      setViewing({ snapshot: statement.snapshot, number: statement.number, issuedAt: statement.issuedAt, hash: statement.contentHash });
      toast({ tone: "success", title: statement.created ? `Statement ${statement.number} issued` : `Statement ${statement.number} already up to date`, description: statement.created ? "Issued statements cannot be edited. A later delivery in the month creates a new revision." : "Nothing has changed since it was issued." });
    } catch (err) {
      setError(errMessage(err));
    } finally { setBusy(false); }
  }

  const shown: Shown | null = viewing ?? (preview.data ? { snapshot: preview.data, number: null, issuedAt: null, hash: null } : null);
  const exportCsv = () => shown && downloadFile(statementFilename(shown.number, shown.snapshot.periodStart), statementCsv(shown.snapshot, { number: shown.number ?? "PREVIEW", issuedAt: shown.issuedAt }), "text/csv;charset=utf-8");

  if (months.length === 0) {
    return <EmptyState icon={<FileText size={18} />} title="No statements yet">A statement lists every delivered loop in a month. Complete a loop and it appears here.</EmptyState>;
  }
  return <div className="stack">
    {error && <div className="alert" role="alert">{error}</div>}
    <div className="card stack no-print">
      <CardHeader icon={<IconChip><FileText size={17} /></IconChip>} title="Monthly statement" sub="Every delivered loop you took part in, as sender and driver, with the platform fee and what you pay or receive." />
      <div className="field">
        <label htmlFor="statement-month">Month</label>
        <select id="statement-month" value={month ?? ""} onChange={(e) => { setPicked(e.target.value); setViewing(null); }}>
          {months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
        </select>
      </div>
      <div className="btn-row">
        <Button variant="primary" loading={busy} disabled={!preview.data || preview.data.totals.loops === 0} onClick={() => void issue()}>Issue statement</Button>
        <Button icon={<Download size={15} />} disabled={!shown} onClick={exportCsv}>Download CSV</Button>
        <Button icon={<Printer size={15} />} disabled={!shown} onClick={() => window.print()}>Print / save as PDF</Button>
        {viewing && <Button variant="ghost" onClick={() => setViewing(null)}>Back to live preview</Button>}
      </div>
      <p className="small muted">The preview is live and can change. Issuing freezes it as a numbered, hash-stamped statement; issuing again with no changes returns the same one.</p>
      {preview.error && <div className="alert" role="alert">{preview.error}</div>}
    </div>
    {shown ? <StatementDocument shown={shown} /> : <p className="muted" role="status">{preview.pending ? "Loading statement…" : ""}</p>}
    <div className="card stack no-print">
      <CardHeader title="Issued statements" sub="Immutable once issued. Open one to review, export or print it." />
      {issued.length === 0 && <p className="small muted">None issued yet.</p>}
      {issued.map((s) => <div key={s.id} className="note-box small row-between" style={{ alignItems: "center", flexWrap: "wrap", gap: 8 }}>
        <span><strong>{s.number}</strong> · {monthLabel(s.snapshot.periodStart)} · {s.snapshot.totals.loops} loops · issued {new Date(s.issuedAt).toLocaleDateString()} {s.revision > 1 && <Badge tone="amber">revision {s.revision}</Badge>}</span>
        <Button size="sm" onClick={() => setViewing({ snapshot: s.snapshot, number: s.number, issuedAt: s.issuedAt, hash: s.contentHash })}>Open</Button>
      </div>)}
    </div>
  </div>;
}

export function StatementsPage() {
  return <>
    <PageHead title="Statements" description="Monthly B2B statements for reconciliation: agreed prices, the platform fee split, and what you pay or receive. Export as CSV or save as PDF." />
    <RequireAuth><StatementsPanel /></RequireAuth>
  </>;
}
