"use client";

import { CalendarClock, Pause, Play, Trash2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useAccount } from "@/components/shell/AccountProvider";
import { RequireAuth } from "@/components/shell/RequireAuth";
import { Button } from "@/components/ui/Button";
import { Badge, CardHeader, EmptyState, IconChip, PageHead, Skeleton } from "@/components/ui/primitives";
import { backend } from "@/lib/backend";
import {
  browserTimeZone, describeSchedule, MAX_SCHEDULES, scheduleErrorMessage, timeZoneChoices, toggleWeekday, validateSchedule, WEEKDAYS,
  type Schedule, type ScheduleInput,
} from "@/lib/schedules";
import { errMessage } from "@/components/account/errors";

interface Template { id: string; name: string }

function NewSchedule({ trips, deliveries, count, onCreated }: { trips: Template[]; deliveries: Template[]; count: number; onCreated: () => void }) {
  const [kind, setKind] = useState<"trip" | "delivery">("trip");
  const [templateId, setTemplateId] = useState("");
  const [name, setName] = useState("");
  const [weekdays, setWeekdays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [time, setTime] = useState("07:30");
  const [tz, setTz] = useState(browserTimeZone);
  const [windowMinutes, setWindowMinutes] = useState(120);
  const [dueMinutes, setDueMinutes] = useState(240);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const templates = kind === "trip" ? trips : deliveries;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const input: ScheduleInput = { kind, templateId, name, weekdays, time, tz, windowMinutes, dueMinutes };
    const problem = validateSchedule(input);
    if (problem) { setError(problem); return; }
    setBusy(true); setError(null);
    try {
      const { error: err } = await backend().rpc("create_recurring_schedule", {
        p_kind: kind, p_template_id: templateId, p_name: name.trim(), p_weekdays: weekdays, p_local_time: time, p_tz: tz,
        p_window_minutes: windowMinutes, p_due_minutes: dueMinutes,
      });
      if (err) throw err;
      setName(""); setTemplateId("");
      onCreated();
    } catch (err) {
      setError(scheduleErrorMessage(errMessage(err)));
    } finally {
      setBusy(false);
    }
  }

  const noTemplates = templates.length === 0;
  return <form className="card stack" onSubmit={submit} noValidate aria-label="New recurring schedule">
    <CardHeader icon={<IconChip tone="violet"><CalendarClock size={17} /></IconChip>} title="New schedule" sub="Posts itself for the next 7 days, every night, from a saved template." />
    <div className="row" role="group" aria-label="What to repeat" style={{ gap: 6 }}>
      {(["trip", "delivery"] as const).map((k) => <button key={k} type="button" className="chip" aria-pressed={kind === k}
        onClick={() => { setKind(k); setTemplateId(""); }}>{k === "trip" ? "Return trip" : "Delivery"}</button>)}
    </div>
    <div className="field" style={{ marginBottom: 0 }}>
      <label htmlFor="sch-template">{kind === "trip" ? "Saved trip" : "Saved delivery"}</label>
      <select id="sch-template" value={templateId} onChange={(e) => setTemplateId(e.target.value)} disabled={noTemplates}>
        <option value="">{noTemplates ? "None saved yet" : "Choose…"}</option>
        {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
      </select>
      {noTemplates && <span className="xs faint">Save one first on <Link href={kind === "trip" ? "/dashboard/routes" : "/dashboard/deliveries"}>{kind === "trip" ? "Return trips" : "Deliveries"}</Link>, then come back.</span>}
    </div>
    <div className="field" style={{ marginBottom: 0 }}>
      <label htmlFor="sch-name">Name</label>
      <input id="sch-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder={kind === "trip" ? "Weekday return to the farm" : "Morning bread run"} />
    </div>
    <div className="row" role="group" aria-label="Days" style={{ gap: 6, flexWrap: "wrap" }}>
      {WEEKDAYS.map((d) => <button key={d.n} type="button" className="chip" aria-pressed={weekdays.includes(d.n)} aria-label={d.long} onClick={() => setWeekdays((c) => toggleWeekday(c, d.n))}>{d.short}</button>)}
    </div>
    <div className="grid-2">
      <div className="field" style={{ marginBottom: 0 }}>
        <label htmlFor="sch-time">{kind === "trip" ? "Departs at" : "Pickup opens at"}</label>
        <input id="sch-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
      </div>
      <div className="field" style={{ marginBottom: 0 }}>
        <label htmlFor="sch-tz">Time zone</label>
        <select id="sch-tz" value={tz} onChange={(e) => setTz(e.target.value)}>{timeZoneChoices(tz).map((z) => <option key={z} value={z}>{z}</option>)}</select>
      </div>
    </div>
    {kind === "delivery" && <div className="grid-2">
      <div className="field" style={{ marginBottom: 0 }}>
        <label htmlFor="sch-window">Pickup window (minutes)</label>
        <input id="sch-window" type="number" min={15} max={720} value={windowMinutes} onChange={(e) => setWindowMinutes(Number(e.target.value))} />
      </div>
      <div className="field" style={{ marginBottom: 0 }}>
        <label htmlFor="sch-due">Delivery allowance (minutes)</label>
        <input id="sch-due" type="number" min={15} max={1440} value={dueMinutes} onChange={(e) => setDueMinutes(Number(e.target.value))} />
      </div>
    </div>}
    {error && <div className="alert" role="alert">{error}</div>}
    <div><Button type="submit" variant="primary" loading={busy} disabled={count >= MAX_SCHEDULES}>Create schedule</Button></div>
    {count >= MAX_SCHEDULES && <p className="xs faint" style={{ margin: 0 }}>You have reached {MAX_SCHEDULES} schedules.</p>}
  </form>;
}

function ScheduleList() {
  const [schedules, setSchedules] = useState<Schedule[] | null>(null);
  const [trips, setTrips] = useState<Template[]>([]);
  const [deliveries, setDeliveries] = useState<Template[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [s, t, d] = await Promise.all([
        backend().from("recurring_schedules").select("id,name,kind,weekdays,local_time,tz,window_minutes,due_minutes,active,last_error").order("created_at", { ascending: false }),
        backend().from("route_templates").select("id,name").order("name"),
        backend().from("delivery_templates").select("id,name").order("name"),
      ]);
      if (s.error) throw s.error;
      setSchedules((s.data ?? []) as Schedule[]);
      setTrips(t.error ? [] : ((t.data ?? []) as Template[]));
      setDeliveries(d.error ? [] : ((d.data ?? []) as Template[]));
      setError(null);
    } catch (err) {
      setError(errMessage(err));
      setSchedules((c) => c ?? []);
    }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  async function act(key: string, run: () => PromiseLike<{ error: unknown; data?: unknown }>, done?: (data: unknown) => string) {
    setBusy(key); setError(null); setNote(null);
    try {
      const result = await run();
      if (result.error) throw result.error;
      if (done) setNote(done(result.data));
      await load();
    } catch (err) {
      setError(scheduleErrorMessage(errMessage(err)));
    } finally {
      setBusy(null);
    }
  }

  if (schedules === null) return <div className="card stack" aria-busy="true" aria-label="Loading schedules"><Skeleton h={22} w="40%" /><Skeleton h={60} /></div>;
  return <div className="stack">
    {error && <div className="alert" role="alert">{error}</div>}
    {note && <div className="note-box small" role="status">{note}</div>}
    <NewSchedule trips={trips} deliveries={deliveries} count={schedules.length} onCreated={() => { setNote("Schedule saved. The next 7 days were posted."); void load(); }} />
    <div className="card stack">
      <CardHeader icon={<IconChip><CalendarClock size={17} /></IconChip>} title="My schedules" sub="Paused schedules post nothing. New posts appear every night, or press Run now."
        action={schedules.length > 0 ? <Button size="sm" loading={busy === "run"} onClick={() => void act("run", () => backend().rpc("run_my_recurring"), (n) => (Number(n) > 0 ? `Posted ${n} new ${Number(n) === 1 ? "occurrence" : "occurrences"}.` : "Everything for the next 7 days is already posted."))}>Run now</Button> : undefined} />
      {schedules.length === 0 && <EmptyState icon={<CalendarClock size={18} />} title="No schedules yet">Create one above to stop re-posting the same trip or delivery every week.</EmptyState>}
      {schedules.map((s) => <div key={s.id} className="note-box small stack" style={{ gap: 6 }} data-testid="schedule">
        <div className="row-between" style={{ flexWrap: "wrap", gap: 8 }}>
          <span><strong>{s.name}</strong> <Badge tone={s.kind === "trip" ? "violet" : "blue"}>{s.kind === "trip" ? "trip" : "delivery"}</Badge> {!s.active && <Badge tone="amber">paused</Badge>}</span>
          <span className="btn-row">
            <Button size="sm" loading={busy === `p-${s.id}`} onClick={() => void act(`p-${s.id}`, () => backend().rpc("set_recurring_active", { p_id: s.id, p_active: !s.active }))}>
              {s.active ? <><Pause size={13} /> Pause</> : <><Play size={13} /> Resume</>}
            </Button>
            <Button size="sm" variant="ghost" aria-label={`Delete ${s.name}`} loading={busy === `d-${s.id}`} onClick={() => void act(`d-${s.id}`, () => backend().from("recurring_schedules").delete().eq("id", s.id))}><Trash2 size={13} /></Button>
          </span>
        </div>
        <span className="muted">{describeSchedule(s)}</span>
        {s.last_error && <span className="xs" role="alert" style={{ color: "var(--danger)" }}>The last post failed: {s.last_error}</span>}
      </div>)}
    </div>
  </div>;
}

export function SchedulesPage() {
  const { user } = useAccount();
  return <>
    <PageHead title="Recurring schedules" description="Post the same return trip or delivery automatically on the days you choose, from a saved template." />
    <RequireAuth needsProfile={false}>{user && <ScheduleList />}</RequireAuth>
  </>;
}
