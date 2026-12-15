"use client";

import { useEffect, useState, type FormEvent } from "react";
import { backend } from "@/lib/backend";
import { useAccount } from "@/components/shell/AccountProvider";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { errMessage } from "./errors";

interface Cooperative { id: string; name: string; owner_id: string }
interface Member { cooperative_id: string; user_id: string }

function useCooperatives() {
  const { user, refreshKey } = useAccount();
  const [rows, setRows] = useState<Cooperative[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true;
    async function load() {
      if (!user) return;
      try {
        const result = await backend().from("cooperatives").select("id,name,owner_id").order("created_at", { ascending: false }).limit(100);
        if (result.error) throw result.error;
        if (active) { setRows((result.data ?? []) as Cooperative[]); setError(null); }
      } catch (err) { if (active) { setRows([]); setError(errMessage(err)); } }
    }
    void load();
    return () => { active = false; };
  }, [user, refreshKey, version]);
  return { rows, error, reload: () => setVersion((v) => v + 1) };
}

export function CooperativePicker({ id }: { id: string }) {
  const { rows, error, reload } = useCooperatives();
  const [selected, setSelected] = useState("");
  return <div className="field">
    <label htmlFor={id}>Matching network</label>
    <select id={id} name="cooperative" value={selected} onChange={(e) => setSelected(e.target.value)}>
      <option value="">Public neighbourhood</option>
      {selected && !rows.some((row) => row.id === selected) && <option value={selected}>Previously selected private network — reload to verify membership</option>}
      {rows.map((row) => <option key={row.id} value={row.id}>Private: {row.name}</option>)}
    </select>
    <span className="small muted">Private trips and requests match only inside the same cooperative. Manage invitations in Fleet DNA.</span>
    {error && <div className="alert" role="alert">Private networks unavailable: {error}. Public posting remains available. <button type="button" className="btn small" onClick={reload}>Retry networks</button></div>}
  </div>;
}

export function Cooperatives() {
  const { user, bump, refreshKey } = useAccount();
  const { rows, error: loadError, reload } = useCooperatives();
  const [members, setMembers] = useState<Member[]>([]);
  const [memberError, setMemberError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [invitation, setInvitation] = useState<{ name: string; token: string } | null>(null);
  const [removing, setRemoving] = useState<Member | null>(null);
  const { toast } = useToast();
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const result = await backend().from("cooperative_members").select("cooperative_id,user_id").order("joined_at", { ascending: false }).limit(1000);
        if (result.error) throw result.error;
        if (active) { setMembers((result.data ?? []) as Member[]); setMemberError(null); }
      } catch (err) { if (active) { setMembers([]); setMemberError(errMessage(err)); } }
    }
    void load();
    return () => { active = false; };
  }, [refreshKey]);

  async function run(action: () => PromiseLike<{ error: unknown }>, success: string) {
    setBusy(true); setError(null);
    try {
      const result = await action();
      if (result.error) throw result.error;
      setRemoving(null);
      toast({ tone: "success", title: success });
      bump(); reload();
    } catch (err) { setError(errMessage(err)); }
    finally { setBusy(false); }
  }
  function submit(e: FormEvent<HTMLFormElement>, kind: "create" | "join") {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    void run(async () => {
      const result = kind === "create"
        ? await backend().rpc("create_cooperative", { p_name: String(data.get("name")).trim() })
        : await backend().rpc("join_cooperative", { p_token: String(data.get("token")).trim() });
      if (!result.error) form.reset();
      return result;
    }, kind === "create" ? "Private cooperative created" : "Cooperative joined");
  }
  async function invite(row: Cooperative) {
    setInvitation(null);
    await run(async () => {
      const result = await backend().rpc("create_cooperative_invite", { p_cooperative_id: row.id });
      if (!result.error) {
        if (typeof result.data !== "string") throw new Error("The backend did not return an invitation code.");
        setInvitation({ name: row.name, token: result.data });
      }
      return result;
    }, "Single-use invitation created");
  }
  async function copyInvitation() {
    if (!invitation) return;
    try {
      await navigator.clipboard.writeText(invitation.token);
      toast({ tone: "success", title: "Invitation copied" });
    } catch (err) { setError(`Could not copy the invitation: ${errMessage(err)}. Select and copy the displayed code manually.`); }
  }
  return <section className="card stack">
    <h2 className="card-title">Private producer cooperatives</h2>
    <p className="small muted">Invite trusted businesses with a single-use code valid for 7 days. Membership is not identity verification or insurance. Only owners issue invitations. Members see account identifiers, not private profiles or addresses. Latest 100 networks / 1,000 memberships.</p>
    <div className="grid-2">
      <form className="stack" onSubmit={(e) => submit(e, "create")}>
        <div className="field"><label htmlFor="cooperative-name">New cooperative name</label><input id="cooperative-name" name="name" maxLength={80} required /></div>
        <div><Button loading={busy}>Create private cooperative</Button></div>
      </form>
      <form className="stack" onSubmit={(e) => submit(e, "join")}>
        <div className="field"><label htmlFor="cooperative-token">Invitation code</label><input id="cooperative-token" name="token" autoComplete="off" minLength={72} maxLength={72} required /></div>
        <div><Button loading={busy}>Join cooperative</Button></div>
      </form>
    </div>
    {(error || loadError || memberError) && <div className="alert" role="alert">{error || loadError || memberError} <button type="button" className="btn small" onClick={() => { reload(); bump(); }}>Reload networks</button></div>}
    {invitation && <div className="callout small">
      Invitation for {invitation.name}. Share privately; it grants membership to whoever redeems it. This code is shown only in this tab.
      <p style={{ overflowWrap: "anywhere" }}><code>{invitation.token}</code></p>
      <div className="btn-row"><button type="button" className="btn small" onClick={() => void copyInvitation()}>Copy invitation</button><button type="button" className="btn small ghost" onClick={() => setInvitation(null)}>Hide code</button></div>
    </div>}
    {rows.map((row) => <div className="note-box stack" key={row.id}>
      <strong>{row.name} {row.owner_id === user?.id ? "· you own this network" : "· member"}</strong>
      {row.owner_id === user?.id && <div><Button type="button" size="sm" loading={busy} onClick={() => void invite(row)}>Create invitation</Button></div>}
      {members.filter((member) => member.cooperative_id === row.id).map((member) => <div className="row" key={member.user_id}>
        <span className="small" style={{ overflowWrap: "anywhere" }}>{member.user_id === user?.id ? "You" : `Member ${member.user_id.slice(0, 12)}`}{member.user_id === row.owner_id && " · owner"}</span>
        {member.user_id !== row.owner_id && (row.owner_id === user?.id || member.user_id === user?.id) && <button type="button" className="btn small ghost" disabled={busy} onClick={() => setRemoving(member)}>{member.user_id === user?.id ? "Leave network" : "Remove member"}</button>}
      </div>)}
    </div>)}
    {removing && <div className="alert stack" role="alert">
      <p>Remove this membership? New private matches and pending acceptance will be blocked. Existing mutually accepted deliveries and their party access remain intact. The owner cannot leave.</p>
      <div className="btn-row"><Button type="button" variant="danger" loading={busy} onClick={() => void run(() => backend().rpc("remove_cooperative_member", { p_cooperative_id: removing.cooperative_id, p_user_id: removing.user_id }), "Membership removed")}>Confirm removal</Button><button type="button" className="btn" disabled={busy} onClick={() => setRemoving(null)}>Keep membership</button></div>
    </div>}
  </section>;
}
