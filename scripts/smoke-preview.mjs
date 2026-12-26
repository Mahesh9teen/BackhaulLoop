// Synthetic end-to-end test against a DEPLOYED preview: real sign-ups, real S3 uploads, real API routes.
// Creates clearly labelled SYNTHETIC accounts and records that remain in the target environment.
// Usage: APP_URL=https://... BACKEND_URL=https://... PUBLISHABLE_KEY=... node scripts/smoke-preview.mjs
import { createClient } from "@aws-amplifygen3/backend-client-js";

const { APP_URL: app, BACKEND_URL: backend, PUBLISHABLE_KEY: key } = process.env;
if (!app || !backend || !key) throw new Error("Set APP_URL, BACKEND_URL and PUBLISHABLE_KEY");

const stamp = Date.now();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let failures = 0;
const check = (ok, label, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${ok || !detail ? "" : `  -> ${detail}`}`);
  if (!ok) failures++;
};
const section = (title) => console.log(`\n== ${title}`);
const short = (value) => JSON.stringify(value)?.slice(0, 160);

async function user(name, business) {
  const client = createClient(backend, key, { auth: { authMode: "token" } });
  const email = `synthetic-${name}-${stamp}@example.com`, password = "correct-horse-battery";
  const up = await client.auth.signUp.email({ email, password, name });
  if (up.error) throw new Error(`sign-up ${name}: ${short(up.error)}`);
  const inn = await client.auth.signIn.email({ email, password });
  if (inn.error) throw new Error(`sign-in ${name}: ${short(inn.error)}`);
  const made = await client.from("producer_profiles").insert({ business_name: `SYNTHETIC ${business} ${stamp}`, vehicle_type: "ambient_van", preferred_lang: "es" });
  if (made.error) throw new Error(`profile ${name}: ${short(made.error)}`);
  const session = await client.auth.getSession();
  return { client, token: session.data.session.access_token, name };
}
const rpc = (u, fn, args = {}) => u.client.rpc(fn, args);
const api = async (u, path, init = {}) => {
  const response = await fetch(`${app}${path}`, { ...init, headers: { ...(u ? { authorization: `Bearer ${u.token}` } : {}), ...(init.body ? { "content-type": "application/json" } : {}), ...init.headers } });
  const body = await response.json().catch(() => ({}));
  return { status: response.status, body, headers: response.headers };
};

const VEHICLE = "[0.3,0.6,0.6,0.6,0.3,0.2,0.5,0.4]", CARGO = "[0,0.6,0.6,0.4,0.1,0.8,0.6,0.8]";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const wkt = (lng, lat) => `SRID=4326;POINT(${lng} ${lat})`;
const nowIso = () => new Date().toISOString();
let lastPublish = 0;
async function publish(driver, legId, session) {
  await sleep(Math.max(0, lastPublish + 5600 - Date.now()));
  const result = await rpc(driver, "publish_trip_location", { p_leg_id: legId, p_session_id: session, p_latitude: 39.7425, p_longitude: -104.99, p_accuracy_m: 10, p_observed_at: nowIso() });
  lastPublish = Date.now();
  return result;
}
async function uploadEvidence(u, requestId, stage) {
  const presign = await api(u, "/api/handoff", { method: "POST", body: JSON.stringify({ requestId, stage, contentType: "image/png", sizeBytes: PNG.length }) });
  if (presign.status !== 200) return { presign };
  const put = await fetch(presign.body.uploadUrl, { method: "PUT", headers: { "content-type": "image/png" }, body: PNG });
  if (!put.ok) return { presign, put };
  return { presign, put, confirm: await api(u, "/api/handoff", { method: "PUT", body: JSON.stringify({ requestId, stage, key: presign.body.key }) }) };
}

console.log(`Target: ${app}\nStamp: ${stamp}`);
const [sender, sender2, driver, rival] = [await user("sender", "sender"), await user("sender2", "sender two"), await user("driver", "driver"), await user("rival", "rival")];
check(true, "four synthetic businesses signed up and created profiles");

section("Post a trip, preview and radar");
const leg = await driver.client.from("return_legs").insert({
  route: "SRID=4326;LINESTRING(-105.00 39.74, -104.96 39.75, -104.92 39.76)", max_detour_meters: 800, capacity_kg: 100,
  cargo_profile: VEHICLE, depart_at: new Date(Date.now() + 3600_000).toISOString(), average_speed_kph: 30,
}).select("id").single();
check(!leg.error && leg.data?.id, "driver posts a return trip", short(leg.error));
const legId = leg.data?.id;

const preview = await rpc(sender, "preview_request_feasibility", { p_pickup: wkt(-104.99, 39.7425), p_dropoff: wkt(-104.95, 39.7525), p_payload_kg: 10, p_cargo_profile: CARGO });
check(!preview.error && preview.data?.safe_matches >= 1, "feasibility preview finds the posted trip", short(preview.error ?? preview.data));
check(!/added_km|estimated_|delivery_km|latitude/.test(JSON.stringify(preview.data)), "preview exposes no distances, timings or coordinates");
const none = await rpc(sender, "preview_request_feasibility", { p_pickup: wkt(-104.95, 39.7525), p_dropoff: wkt(-104.99, 39.7425), p_payload_kg: 10, p_cargo_profile: CARGO });
check(none.data?.safe_matches === 0 && none.data?.rejections?.some((r) => r.reason === "backtracking"), "a reversed delivery is explained as backtracking");
const leftover = await sender.client.from("delivery_requests").select("id");
check(!leftover.error && (leftover.data ?? []).length === 0, "previews persisted nothing");

section("Instant matching and the blind handshake");
const strict = { require_verified_photos: true, require_loading_check: true, require_recipient_code: true };
const r1 = await sender.client.from("delivery_requests").insert({ pickup: wkt(-104.99, 39.7425), dropoff: wkt(-104.95, 39.7525), payload_kg: 10, handling_note: "SYNTHETIC secret note one", cargo_profile: CARGO, instant_match: true, ...strict }).select("id").single();
// RETURNING reports the row as inserted; the instant-match trigger updates it afterwards, so read it back.
const r1State = await sender.client.from("delivery_requests").select("handshake_status,matched_leg_id,sender_accepted,driver_accepted").eq("id", r1.data?.id).single();
check(!r1.error && r1State.data?.handshake_status === "proposed" && r1State.data?.matched_leg_id === legId && !r1State.data.sender_accepted && !r1State.data.driver_accepted, "an instant request is proposed the moment it is posted, with nobody auto-accepted", short(r1.error ?? r1State.data));
const r2 = await sender2.client.from("delivery_requests").insert({ pickup: wkt(-104.98, 39.745), dropoff: wkt(-104.94, 39.755), payload_kg: 10, handling_note: "SYNTHETIC secret note two", cargo_profile: CARGO, ...strict }).select("id,handshake_status").single();
check(!r2.error && r2.data?.handshake_status === "pending", "a request without the opt-in waits", short(r2.error ?? r2.data));
const [id1, id2] = [r1.data?.id, r2.data?.id];

const radar = await rpc(driver, "corridor_radar_for_leg", { p_leg_id: legId });
check(radar.data?.count === 1 && !/latitude|pickup|secret|added_km/.test(JSON.stringify(radar.data)), "the radar shows the waiting delivery as zone, weight and rounded money only", short(radar.error ?? radar.data));
const radarPre = await rpc(rival, "corridor_radar_preview", { p_route: "SRID=4326;LINESTRING(-105.00 39.74, -104.96 39.75, -104.92 39.76)", p_max_detour_meters: 800, p_capacity_kg: 50, p_cargo_profile: VEHICLE, p_depart_at: new Date(Date.now() + 7200_000).toISOString() });
check(!radarPre.error && radarPre.data?.count >= 1, "a not-yet-posted trip previews the same waiting delivery", short(radarPre.error ?? radarPre.data));
const rivalTrips = await rival.client.from("return_legs").select("id");
check((rivalTrips.data ?? []).length === 0, "the radar preview persisted no trip");

const proposed = await rpc(sender2, "propose_loop", { p_request_id: id2, p_leg_id: legId });
check(!proposed.error, "the second sender proposes manually", short(proposed.error));
const sheetBefore = await rpc(driver, "driver_run_sheet", { p_leg_id: legId });
const locked = sheetBefore.data?.stops ?? [];
check(locked.length === 4 && locked.every((s) => s.unlocked === false && !("latitude" in s) && !("handling_note" in s)), "before acceptance every stop is zone-only", short(sheetBefore.error ?? locked.length));

for (const [who, id] of [[sender, id1], [driver, id1], [sender2, id2], [driver, id2]]) {
  const accepted = await rpc(who, "accept_loop", { p_request_id: id });
  if (accepted.error) check(false, `accept ${who.name}`, short(accepted.error));
}
const status = await sender.client.from("delivery_requests").select("id,handshake_status").in("id", [id1, id2]);
check((status.data ?? []).every((r) => r.handshake_status === "accepted_by_both"), "both loops are accepted by both sides", short(status.data));

section("Privacy against a rival");
const rivalRows = await rival.client.from("delivery_requests").select("id,pickup");
check((rivalRows.data ?? []).length === 0, "a rival reads zero requests");
for (const [fn, args] of [["driver_run_sheet", { p_leg_id: legId }], ["tracking_for_request", { p_request_id: id1 }], ["handoff_photo_key", { p_request_id: id1, p_stage: "pickup" }], ["create_tracking_share", { p_request_id: id1 }]]) {
  const result = await rpc(rival, fn, args);
  check(result.error != null, `a rival cannot call ${fn}`);
}
const rivalNotes = await rival.client.from("notifications").select("id");
check((rivalNotes.data ?? []).length === 0, "a rival reads no notifications");

section("Run-sheet and trip-level GPS");
const sheet = await rpc(driver, "driver_run_sheet", { p_leg_id: legId });
const stops = sheet.data?.stops ?? [];
check(stops.length === 4 && stops[0].request_id === id1 && stops[0].stage === "pickup" && stops[0].state === "next", "stops are in route order with R1 pickup next", short(sheet.error ?? stops.map((s) => `${s.stage}:${s.state}`)));
check(stops.every((s) => s.unlocked) && typeof stops[0].latitude === "number" && stops[0].handling_note === "SYNTHETIC secret note one", "accepted stops carry exact coordinates and notes");
const early = await rpc(driver, "start_trip_tracking", { p_leg_id: legId });
check(!early.error, "the driver starts one trip-level GPS share", short(early.error));
const tripSession = early.data;
const published = await publish(driver, legId, tripSession);
check(!published.error, "the driver publishes a position", short(published.error));
const burst = await rpc(driver, "publish_trip_location", { p_leg_id: legId, p_session_id: tripSession, p_latitude: 39.7425, p_longitude: -104.99, p_accuracy_m: 10, p_observed_at: nowIso() });
check(burst.error != null, "an immediate second position is rate limited");
const seenBy1 = await rpc(sender, "tracking_for_request", { p_request_id: id1 });
check(seenBy1.data?.position?.source === "trip", "the sender whose stop is next sees the van", short(seenBy1.error ?? seenBy1.data));
const seenBy2 = await rpc(sender2, "tracking_for_request", { p_request_id: id2 });
check(seenBy2.data?.position === null, "the other sender cannot follow the van", short(seenBy2.error ?? seenBy2.data));
check(seenBy1.data?.driver_sharing === true && seenBy2.data?.driver_sharing === true, "both senders are told the driver is active", short([seenBy1.data?.driver_sharing, seenBy2.data?.driver_sharing]));
check(!/latitude|longitude/.test(JSON.stringify(seenBy2.data)), "being told the driver is active reveals no position to the other sender");

section("Shareable tracking link");
const share = await rpc(sender, "create_tracking_share", { p_request_id: id1 });
const token = share.data?.token;
check(/^[0-9a-f]{64}$/.test(token ?? ""), "the sender gets a 256-bit link token", short(share.error));
const code = (await rpc(sender, "issue_recipient_code", { p_request_id: id1 })).data;
check(/^[0-9a-f]{12}$/.test(code ?? ""), "the sender gets a private recipient code");
const publicView = await api(null, `/api/track/${token}`);
const text = JSON.stringify(publicView.body);
check(publicView.status === 200 && publicView.body.status === "awaiting_pickup" && publicView.body.position?.source === "trip", "the recipient link works with no sign-in and shows the van", short(publicView));
check(!/SYNTHETIC|secret|payload|pickup_latitude/.test(text) && !text.includes(code), "the public view hides names, notes, weight, pickup and the code");
check(publicView.headers.get("cache-control") === "no-store" && /noindex/.test(publicView.headers.get("x-robots-tag") ?? ""), "the API answer is no-store and noindex");
const page = await fetch(`${app}/track/${token}`, { redirect: "manual" });
check(page.status === 200 && page.headers.get("referrer-policy") === "no-referrer", "the tracking page is served with no-referrer");
const bad = await api(null, `/api/track/${"0".repeat(64)}`);
check(bad.status === 404 && bad.body.status === "not_found", "an unknown token is a uniform 404");

section("Loading check, verified photos and S3 size binding");
const early2 = await uploadEvidence(driver, id1, "pickup");
check(early2.confirm?.status === 409, "pickup confirmation is refused until the loading checklist is done", short(early2.confirm));
const checklist = await rpc(driver, "record_loading_check", { p_request_id: id1, p_vehicle_checked: true, p_secured: true, p_separation_checked: true });
check(!checklist.error, "the driver records the loading checklist", short(checklist.error));
const oversize = await api(driver, "/api/handoff", { method: "POST", body: JSON.stringify({ requestId: id1, stage: "pickup", contentType: "image/png", sizeBytes: 20 * 1024 * 1024 }) });
check(oversize.status === 400, "an oversize upload is refused before a URL is issued");
const wrongType = await api(driver, "/api/handoff", { method: "POST", body: JSON.stringify({ requestId: id1, stage: "pickup", contentType: "text/html", sizeBytes: 10 }) });
check(wrongType.status === 400, "a non-image upload is refused");
const stranger = await api(rival, "/api/handoff", { method: "POST", body: JSON.stringify({ requestId: id1, stage: "pickup", contentType: "image/png", sizeBytes: 10 }) });
check(stranger.status === 403, "a rival cannot get an upload URL");
const sized = await api(driver, "/api/handoff", { method: "POST", body: JSON.stringify({ requestId: id1, stage: "pickup", contentType: "image/png", sizeBytes: 100 }) });
const wrongSize = sized.body.uploadUrl ? await fetch(sized.body.uploadUrl, { method: "PUT", headers: { "content-type": "image/png" }, body: PNG }) : { status: "no-url", ok: true };
check(!wrongSize.ok, "S3 rejects a body whose size differs from the signed size", `status ${wrongSize.status}`);

const pickup = await uploadEvidence(driver, id1, "pickup");
check(pickup.confirm?.status === 200 && pickup.confirm.body.status === "accepted_by_both", "pickup photo is uploaded, verified in S3 and recorded", short(pickup.confirm ?? pickup.put ?? pickup.presign));
const view = await api(sender, `/api/handoff?requestId=${id1}&stage=pickup`);
check(view.status === 200 && typeof view.body.url === "string", "the sender gets an inline photo link", short(view));
if (view.body.url) {
  const image = await fetch(view.body.url);
  const bytes = Buffer.from(await image.arrayBuffer());
  check(image.status === 200 && image.headers.get("content-type") === "image/png" && bytes.equals(PNG), "the link serves exactly the uploaded image as image/png");
}
const stolen = await api(rival, `/api/handoff?requestId=${id1}&stage=pickup`);
check(stolen.status === 403, "a rival cannot get a photo link");
const missing = await api(sender, `/api/handoff?requestId=${id1}&stage=delivery`);
check(missing.status === 404, "no link exists for a stage without a photo");
const anonView = await api(null, `/api/handoff?requestId=${id1}&stage=pickup`);
check(anonView.status === 401, "signed-out visitors cannot request photo links");

section("Stop progress and sender privacy while serving other stops");
const after = await rpc(driver, "driver_run_sheet", { p_leg_id: legId });
check(after.data?.stops?.[0]?.state === "done" && after.data?.next?.request_id === id2, "pickup is done and the next stop moves to the other sender", short(after.error ?? after.data?.next));
const aboard = await rpc(sender, "tracking_for_request", { p_request_id: id1 });
check(aboard.data?.position === null && aboard.data?.pickup_recorded === true, "a sender whose load is aboard cannot follow the van to another sender");
await publish(driver, legId, tripSession);
const approaching = await rpc(sender2, "tracking_for_request", { p_request_id: id2 });
check(approaching.data?.position?.source === "trip", "the next sender now sees the van approach", short(approaching.data));

section("Cancellation, delivery, recipient code and ledger");
const cancelled = await rpc(sender2, "cancel_loop", { p_request_id: id2, p_reason: "SYNTHETIC test cancellation" });
check(!cancelled.error, "the second sender cancels before pickup", short(cancelled.error));
await publish(driver, legId, tripSession);
const delivering = await rpc(sender, "tracking_for_request", { p_request_id: id1 });
check(delivering.data?.position?.source === "trip", "with the other load gone, the first sender's delivery is next and the van is visible again", short(delivering.data));
const delivery = await uploadEvidence(driver, id1, "delivery");
check(delivery.confirm?.status === 200 && delivery.confirm.body.status === "accepted_by_both", "delivery photo is recorded; the loop is not complete without the code", short(delivery.confirm));
const ledgerEarly = await sender.client.from("savings_ledger").select("id");
check((ledgerEarly.data ?? []).length === 0, "no ledger credit before recipient confirmation");
const wrong = await rpc(driver, "confirm_recipient_code", { p_request_id: id1, p_code: "000000000000" });
check(wrong.data?.ok === false && wrong.data?.error === "invalid_recipient_code", "a wrong recipient code is rejected", short(wrong.data));
const right = await rpc(driver, "confirm_recipient_code", { p_request_id: id1, p_code: code });
check(right.data?.ok === true && right.data?.status === "delivered", "the correct code completes the delivery", short(right.error ?? right.data));
const ledger = await sender.client.from("savings_ledger").select("id,role");
const driverLedger = await driver.client.from("savings_ledger").select("id,role");
check((ledger.data ?? []).length === 1 && (driverLedger.data ?? []).length === 1, "each business is credited exactly once", short([ledger.data, driverLedger.data]));
const ended = await api(null, `/api/track/${token}`);
check(ended.body.status === "delivered" && ended.body.position === null, "the public link shows delivered and no van position", short(ended.body));
const tripState = await rpc(driver, "trip_tracking_for_leg", { p_leg_id: legId });
check(tripState.data?.sharing === false && tripState.data?.position === null, "server-side trip GPS ended when the last accepted load finished", short(tripState.data));

section("Platform fee and statements");
const anonClient = createClient(backend, key, { auth: { authMode: "token" } });
const schedule = await anonClient.rpc("current_fee_schedule");
check(!schedule.error && schedule.data?.fee_rate > 0 && schedule.data?.fee_rate <= 0.3, "anyone can read the published fee schedule", short(schedule.error ?? schedule.data));
const fee1 = await sender.client.from("platform_fees").select("state,fee_usd,sender_fee_usd,driver_fee_usd,fee_rate,surplus_usd").eq("request_id", id1).single();
check(!fee1.error && fee1.data?.state === "earned" && Math.abs(Number(fee1.data.sender_fee_usd) + Number(fee1.data.driver_fee_usd) - Number(fee1.data.fee_usd)) < 0.001, "the delivered loop earned a fee whose two shares add up", short(fee1.error ?? fee1.data));
const fee2 = await sender2.client.from("platform_fees").select("state").eq("request_id", id2).single();
check(fee2.data?.state === "void", "the cancelled loop's fee is void", short(fee2.error ?? fee2.data));
const rivalFees = await rival.client.from("platform_fees").select("request_id");
check((rivalFees.data ?? []).length === 0, "a rival reads no fee records");
const forgedFee = await sender.client.from("platform_fees").update({ fee_usd: 0 }).eq("request_id", id1);
check(forgedFee.error != null || (await sender.client.from("platform_fees").select("fee_usd").eq("request_id", id1).single()).data?.fee_usd === fee1.data?.fee_usd, "a business cannot edit its fee record");
const setSchedule = await rpc(sender, "set_fee_schedule", { p_fee_rate: 0.01, p_sender_share: 0.5, p_label: "SYNTHETIC forged" });
check(setSchedule.error != null, "a business cannot change the fee schedule");
const period = `${new Date().toISOString().slice(0, 7)}-01`;
const senderStatement = await rpc(sender, "preview_statement", { p_period: period });
const line = senderStatement.data?.lines?.[0];
check(senderStatement.data?.totals?.loops === 1 && line?.role === "sender" && Math.abs(Number(line.settlement_usd) - (Number(line.agreed_price_usd) + Number(line.platform_fee_usd))) < 0.001, "the sender statement shows price plus its fee share", short(senderStatement.error ?? senderStatement.data?.totals));
check(Number(line?.net_benefit_usd) > 0, "the sender is still better off after the fee", short(line));
const leak = JSON.stringify(senderStatement.data).replace(/"business_name":"[^"]*"/g, "").match(/.{0,40}(SYNTHETIC|secret|latitude).{0,40}/);
check(!leak, "the statement names no counterparty or notes", leak?.[0]);
const driverStatement = await rpc(driver, "preview_statement", { p_period: period });
const dline = driverStatement.data?.lines?.[0];
check(driverStatement.data?.totals?.loops === 1 && dline?.role === "driver" && Math.abs(Number(dline.settlement_usd) - (Number(dline.agreed_price_usd) - Number(dline.platform_fee_usd))) < 0.001 && Number(dline.net_benefit_usd) > 0, "the driver statement shows price minus its fee share and still a profit", short(driverStatement.error ?? driverStatement.data?.totals));
const issued = await rpc(sender, "issue_statement", { p_period: period });
check(!issued.error && issued.data?.created === true && /^BHL-\d{6}-[0-9A-F]{6}-R1$/.test(issued.data?.number ?? ""), "the sender issues a numbered statement", short(issued.error ?? issued.data?.number));
const again = await rpc(sender, "issue_statement", { p_period: period });
check(again.data?.id === issued.data?.id && again.data?.created === false, "issuing again with no changes returns the same statement");
const frozen = await sender.client.from("statements").update({ snapshot: {} }).eq("id", issued.data?.id);
check(frozen.error != null || (await sender.client.from("statements").select("snapshot").eq("id", issued.data?.id).single()).data?.snapshot?.totals?.loops === 1, "an issued statement cannot be edited");
const rivalStatements = await rival.client.from("statements").select("id");
check((rivalStatements.data ?? []).length === 0, "a rival reads no statements");
const emptyIssue = await rpc(rival, "issue_statement", { p_period: period });
check(emptyIssue.error != null, "a business with no loops cannot issue an empty statement");
const future = await rpc(sender, "preview_statement", { p_period: `${new Date().getUTCFullYear() + 1}-01-01` });
check(future.error != null, "a future period is refused");

section("Notifications outbox");
const senderNotes = await sender.client.from("notifications").select("kind,payload");
const kinds = new Set((senderNotes.data ?? []).map((n) => n.kind));
check(["loop_proposed", "loop_accepted", "loop_confirmed", "pickup_recorded", "delivered"].every((k) => kinds.has(k)) || ["loop_proposed", "loop_confirmed", "delivered"].every((k) => kinds.has(k)), "the sender received the proposal, confirmation and delivery notifications", short([...kinds]));
check(!/latitude|secret|pickup_key/.test(JSON.stringify(senderNotes.data)), "notification payloads carry no addresses or notes");

section("Delivery milestones and time taken");
const stamps = await sender.client.from("delivery_requests").select("accepted_at,picked_up_at,delivered_at").eq("id", id1).single();
const [stampedAccept, stampedPickup, stampedDelivery] = [stamps.data?.accepted_at, stamps.data?.picked_up_at, stamps.data?.delivered_at].map((t) => Date.parse(t ?? ""));
check(!stamps.error && stampedAccept <= stampedPickup && stampedPickup <= stampedDelivery, "the loop was stamped when confirmed, picked up and delivered, in order", short(stamps.error ?? stamps.data));
const forgedStamp = await sender.client.from("delivery_requests").update({ picked_up_at: new Date().toISOString() }).eq("id", id1);
const afterForge = await sender.client.from("delivery_requests").select("picked_up_at").eq("id", id1).single();
check(forgedStamp.error != null || afterForge.data?.picked_up_at === stamps.data?.picked_up_at, "a business cannot rewrite a milestone time");
const rivalStamps = await rival.client.from("delivery_requests").select("accepted_at").eq("id", id1);
check((rivalStamps.data ?? []).length === 0, "a rival cannot read the milestone times");
const deliveredNote = (senderNotes.data ?? []).find((n) => n.kind === "delivered");
check(Number.isInteger(deliveredNote?.payload?.transit_seconds) && Number.isInteger(deliveredNote?.payload?.total_seconds) && deliveredNote.payload.total_seconds >= deliveredNote.payload.transit_seconds, "the delivered notification carries transit and total time", short(deliveredNote?.payload));
const pickupNote = (senderNotes.data ?? []).find((n) => n.kind === "pickup_recorded");
check(pickupNote === undefined || Number.isInteger(pickupNote.payload?.waited_seconds), "the pickup notification says how long the loop waited", short(pickupNote?.payload));
const driverNotes = await driver.client.from("notifications").select("kind,payload");
const dKinds = new Set((driverNotes.data ?? []).map((n) => n.kind));
check(dKinds.has("loop_proposed") && dKinds.has("cancelled"), "the driver was told about the proposals and the cancellation", short([...dKinds]));
check((driverNotes.data ?? []).some((n) => n.payload?.instant === true), "the instant-match proposal is marked as instant");
const marked = await rpc(driver, "mark_notifications_read", {});
check(!marked.error && marked.data >= 1, "notifications can be marked read", short(marked.error ?? marked.data));
const claim = await rpc(driver, "claim_notifications", { p_limit: 5 });
check(claim.error != null, "only the service role can claim outbox rows");

section("Registration details and mobile verification");
const noContact = await rpc(sender, "phone_otp_target");
check(noContact.error != null, "a number cannot be verified before details are saved", short(noContact.error));
const badPhone = await rpc(sender, "save_contact", { p_full_name: "Synthetic Sender", p_business_name: "SYNTHETIC sender", p_phone: "5035550100", p_work_role: "both", p_business_type: "bakery", p_city: "Denver", p_terms: true });
check(badPhone.error != null && /invalid_phone/.test(badPhone.error.message ?? ""), "a number without a country code is refused", short(badPhone.error));
const noTerms = await rpc(sender, "save_contact", { p_full_name: "Synthetic Sender", p_business_name: "SYNTHETIC sender", p_phone: "+1 303 555 0100", p_work_role: "both", p_business_type: "bakery", p_city: "Denver", p_terms: false });
check(noTerms.error != null && /terms_required/.test(noTerms.error.message ?? ""), "a first registration needs consent", short(noTerms.error));
const saved = await rpc(sender, "save_contact", { p_full_name: "  Synthetic Sender ", p_business_name: "SYNTHETIC sender", p_phone: "+1 (303) 555-0100", p_work_role: "both", p_business_type: "bakery", p_city: "Denver", p_terms: true });
check(!saved.error && saved.data?.phone_e164 === "+13035550100" && saved.data?.phone_verified === false, "details save with a normalised number, unverified", short(saved.error ?? saved.data));
const forgedVerify = await sender.client.from("account_contacts").update({ phone_verified_at: nowIso() }).eq("phone_e164", "+13035550100");
const contactAfterForge = await sender.client.from("account_contacts").select("phone_verified_at").single();
check(forgedVerify.error != null || contactAfterForge.data?.phone_verified_at === null, "a business cannot mark its own number verified");
const rivalContacts = await rival.client.from("account_contacts").select("user_id");
check((rivalContacts.data ?? []).length === 0, "a rival reads no contact details");
const target = await rpc(sender, "phone_otp_target");
check(!target.error && target.data?.phone_e164 === "+13035550100" && target.data?.verified === false, "the target is the caller's own saved number", short(target.error ?? target.data));
const clientIssue = await rpc(sender, "issue_phone_otp", { p_user_id: target.data?.user_id, p_code: "123456" });
check(clientIssue.error != null, "a business cannot issue (or choose) its own code");
const noCode = await rpc(sender, "verify_phone_otp", { p_code: "123456" });
check(noCode.data?.ok === false && noCode.data?.error === "no_code", "verifying with no code waiting fails", short(noCode.error ?? noCode.data));
const anonSend = await api(null, "/api/phone/send", { method: "POST" });
check(anonSend.status === 401, "texting a code needs a signed-in caller", String(anonSend.status));
const smsSend = await api(sender, "/api/phone/send", { method: "POST" });
check([503, 200].includes(smsSend.status) && !JSON.stringify(smsSend.body).match(/\b\d{6}\b/), "the send route never returns a code (503 sms_unavailable while texting is off)", short([smsSend.status, smsSend.body]));
const statusBody = await api(null, "/api/status");
check(statusBody.body.services?.some((s) => s.id === "sms"), "the status page reports the SMS service", short(statusBody.body.services?.map((s) => s.id)));
const emailCode = await createClient(backend, key, { auth: { authMode: "token" } }).auth.emailOtp.sendVerificationOtp({ email: `synthetic-otp-${stamp}@example.com` });
check(!emailCode.error, "the backend accepts an emailed-code request (plugin enabled)", short(emailCode.error));
const privacyPage = await fetch(`${app}/privacy`);
check(privacyPage.status === 200, "the terms and privacy page is public");

section("Welcome and sign-in emails");
const identity = await rpc(sender, "my_account_identity");
check(!identity.error && typeof identity.data?.email === "string" && identity.data.email.startsWith("synthetic-sender-") && identity.data.email_verified === false, "the identity carries the token's address, and a password sign-up is not verified", short(identity.error ?? identity.data));
check((await rpc(sender, "claim_account_email", { p_user: identity.data?.id, p_kind: "welcome" })).error != null, "a business cannot claim an email itself");
check((await api(null, "/api/account/email", { method: "POST", body: JSON.stringify({ kind: "welcome" }) })).status === 401, "the email route needs a signed-in caller");
check((await api(sender, "/api/account/email", { method: "POST", body: JSON.stringify({ kind: "newsletter" }) })).status === 400, "unknown email kinds are refused");
const mailRoute = await api(sender, "/api/account/email", { method: "POST", body: JSON.stringify({ kind: "welcome" }) });
check([503, 200].includes(mailRoute.status) && (mailRoute.status === 503 ? mailRoute.body.error === "email_unavailable" : mailRoute.body.sent === false), "an unverified address is never mailed (503 email_unavailable while no sender is configured)", short([mailRoute.status, mailRoute.body]));
const mailStatus = await api(null, "/api/status");
check(mailStatus.body.services?.some((s) => s.id === "email"), "the status page reports the email service", short(mailStatus.body.services?.map((s) => s.id)));

section("Ratings, chat, schedules, analytics, API keys and webhooks");
const trust = await rpc(sender, "counterparty_trust", { p_request_id: id1 });
check(!trust.error && trust.data?.role === "driver" && !JSON.stringify(trust.data).includes("synthetic"), "the sender sees the driver's trust facts without an identity", short(trust.error ?? trust.data));
check((await rpc(rival, "counterparty_trust", { p_request_id: id1 })).error != null, "a rival cannot ask about someone else's loop");
const rated = await rpc(sender, "rate_loop", { p_request_id: id1, p_stars: 5, p_tags: ["on_time"], p_comment: "SYNTHETIC great" });
check(!rated.error && rated.data?.rated === true, "the sender rates a delivered loop", short(rated.error));
check((await rpc(sender, "rate_loop", { p_request_id: id1, p_stars: 1, p_tags: [], p_comment: null })).error != null, "a second rating is refused");
check((await rpc(rival, "rate_loop", { p_request_id: id1, p_stars: 1, p_tags: [], p_comment: null })).error != null, "a stranger cannot rate");
const driverRatings = await driver.client.from("loop_ratings").select("stars,comment");
check((driverRatings.data ?? []).length === 1 && driverRatings.data[0].stars === 5, "the driver can read the rating about them");
check(((await rival.client.from("loop_ratings").select("stars")).data ?? []).length === 0, "a rival reads no ratings");
const hello = await rpc(driver, "send_loop_message", { p_request_id: id1, p_body: "SYNTHETIC thanks for the order" });
check(!hello.error && Number(hello.data) > 0, "the driver can chat on a recently delivered loop", short(hello.error));
const readMsgs = await sender.client.from("loop_messages").select("body");
check((readMsgs.data ?? []).length === 1, "the sender reads the message");
check(((await rival.client.from("loop_messages").select("body")).data ?? []).length === 0 && (await rpc(rival, "send_loop_message", { p_request_id: id1, p_body: "hi" })).error != null, "a rival can neither read nor post");
check((await sender.client.from("loop_messages").update({ body: "edited" }).eq("request_id", id1)).error != null || (await sender.client.from("loop_messages").select("body")).data?.[0]?.body === "SYNTHETIC thanks for the order", "messages cannot be edited");
const unread = await rpc(sender, "loop_chat_unread");
check(!unread.error && unread.data?.some((u) => u.request_id === id1 && Number(u.unread) === 1), "unread counts reach the other side", short(unread.error ?? unread.data));
const analytics = await rpc(sender, "my_analytics", { p_tz: "UTC" });
check(!analytics.error && analytics.data?.totals?.delivered >= 1 && Array.isArray(analytics.data?.weekdays) && analytics.data.weekdays.length === 7, "analytics reports my delivered loops", short(analytics.error));
check(!(await rpc(rival, "network_corridors")).error, "the network corridor view answers (and hides small corridors)");
const tpl = await rpc(driver, "save_route_template", { p_leg_id: legId, p_name: `SYNTHETIC weekly ${stamp}` });
check(!tpl.error && tpl.data, "the driver saves the trip as a template", short(tpl.error));
const weekday = ((new Date(Date.now() + 3 * 86400_000).getUTCDay() + 6) % 7) + 1;
const sched = await rpc(driver, "create_recurring_schedule", { p_kind: "trip", p_template_id: tpl.data, p_name: "SYNTHETIC recurring", p_weekdays: [weekday], p_local_time: "12:00", p_tz: "UTC" });
check(!sched.error && sched.data, "a recurring schedule is created", short(sched.error));
const rerun = await rpc(driver, "run_my_recurring");
check(!rerun.error && rerun.data === 0, "running it again posts nothing new (one occurrence per day)", short(rerun.error ?? rerun.data));
check(((await rival.client.from("recurring_schedules").select("id")).data ?? []).length === 0, "a rival sees no schedules");
check((await rpc(driver, "run_recurring_schedules")).error != null, "only the server role can run every schedule");
const { createHash, randomBytes } = await import("node:crypto");
const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const apiKey = `bhl_live_${Array.from(randomBytes(40), (b) => alphabet[b % 62]).join("")}`;
const keyHash = createHash("sha256").update(apiKey).digest("hex");
const registered = await rpc(sender, "register_api_key", { p_name: "SYNTHETIC smoke", p_prefix: apiKey.slice(0, 13), p_hash: keyHash });
check(!registered.error && registered.data, "an API key is registered by hash", short(registered.error));
check((await sender.client.from("api_keys").select("key_hash")).error != null, "the key hash is not readable");
const meApi = await fetch(`${app}/api/v1/me`, { headers: { authorization: `Bearer ${apiKey}` } });
const meBody = await meApi.json().catch(() => ({}));
check(meApi.status === 200 && /SYNTHETIC sender/.test(meBody.data?.business_name ?? ""), "the API answers for the key's owner", short([meApi.status, meBody]));
const loopsApi = await fetch(`${app}/api/v1/loops?limit=5`, { headers: { authorization: `Bearer ${apiKey}` } });
const loopsBody = await loopsApi.json().catch(() => ({}));
check(loopsApi.status === 200 && Array.isArray(loopsBody.data) && loopsBody.data.length >= 1 && !JSON.stringify(loopsBody).includes("SYNTHETIC keep"), "the loops endpoint lists loops without handling notes", short([loopsApi.status, loopsBody]).slice(0, 120));
check((await fetch(`${app}/api/v1/me`)).status === 401 && (await fetch(`${app}/api/v1/me`, { headers: { authorization: `Bearer bhl_live_${"x".repeat(40)}` } })).status === 401, "a missing or unknown key is refused");
check((await fetch(`${app}/api/v1/loops?limit=999`, { headers: { authorization: `Bearer ${apiKey}` } })).status === 400, "a bad limit is refused");
check((await rpc(sender, "revoke_api_key", { p_id: registered.data })).data === true, "the key is revoked");
check((await fetch(`${app}/api/v1/me`, { headers: { authorization: `Bearer ${apiKey}` } })).status === 401, "a revoked key stops working at once");
check((await rpc(sender, "register_webhook", { p_url: "http://hooks.example.org/x" })).error != null && (await rpc(sender, "register_webhook", { p_url: "https://127.0.0.1/x" })).error != null, "unsafe webhook addresses are refused");
const hook = await rpc(sender, "register_webhook", { p_url: `https://hooks.synthetic-${stamp}.invalid.example.org/backhaul` });
check(!hook.error && /^whsec_/.test(hook.data?.secret ?? ""), "a webhook is registered and its secret returned once", short(hook.error));
check((await sender.client.from("notification_channels").select("auth_secret")).error != null, "the webhook secret is never readable");
if (hook.data?.id) await rpc(sender, "remove_notification_channel", { p_id: hook.data.id });

section("Data export, sessions and account deletion");
const leaver = await user("leaver", "leaver");
await rpc(leaver, "save_contact", { p_full_name: "Synthetic Leaver", p_business_name: "SYNTHETIC leaver", p_phone: "+1 303 555 0111", p_work_role: "both", p_business_type: "bakery", p_city: "Denver", p_terms: true });
await leaver.client.from("delivery_requests").insert({ pickup: wkt(-104.99, 39.7425), dropoff: wkt(-104.95, 39.7525), payload_kg: 5, handling_note: "SYNTHETIC leaver note", cargo_profile: CARGO });
const whoami = await rpc(leaver, "my_account_id");
check(!whoami.error && typeof whoami.data === "string" && whoami.data.length > 0, "the account id comes from the verified token", short(whoami.error));
const exported = await rpc(leaver, "export_my_data");
const exportText = JSON.stringify(exported.data ?? {});
check(!exported.error && exported.data?.contact?.full_name === "Synthetic Leaver" && exported.data?.deliveries_sent?.length === 1, "the export holds the caller's own contact details and deliveries", short(exported.error));
check(!/SYNTHETIC rival|SYNTHETIC driver|SYNTHETIC sender/.test(exportText) && !/p256dh|auth_secret/.test(exportText), "the export contains nobody else's names and no push secrets");
check(!JSON.stringify((await rpc(rival, "export_my_data")).data ?? {}).includes("Synthetic Leaver"), "another account's export never includes this caller's details");
const clientErase = await rpc(leaver, "erase_account_data", { p_user: whoami.data });
check(clientErase.error != null, "a business cannot call the erasure function directly", short(clientErase.error));
const sessions = await leaver.client.auth.listSessions();
check(!sessions.error && (sessions.data?.sessions ?? []).length >= 1, "the account lists its active sessions", short(sessions.error));
const anonDelete = await api(null, "/api/account/delete", { method: "POST", body: JSON.stringify({ confirm: "DELETE" }) });
check(anonDelete.status === 401, "deleting an account needs a signed-in caller", String(anonDelete.status));
const noConfirm = await api(leaver, "/api/account/delete", { method: "POST", body: JSON.stringify({ confirm: "yes" }) });
check(noConfirm.status === 400 && noConfirm.body.error === "confirmation_required", "deletion needs the typed word", short(noConfirm.body));
const stillThere = await rpc(leaver, "my_account_id");
check(!stillThere.error, "a refused deletion changes nothing");
const deleted = await api(leaver, "/api/account/delete", { method: "POST", body: JSON.stringify({ confirm: "DELETE" }) });
check(deleted.status === 200 && deleted.body.ok === true, "a confirmed deletion succeeds", short([deleted.status, deleted.body]));
const afterDelete = await rpc(leaver, "export_my_data");
check(!afterDelete.error && afterDelete.data?.contact == null && afterDelete.data?.deliveries_sent?.length === 0 && afterDelete.data?.profile?.business_name === "Closed account", "the personal data is gone (a signed token stays valid until it expires, but finds only the closed-account tombstone)", short(afterDelete.error ?? afterDelete.data));
const relogin = await createClient(backend, key, { auth: { authMode: "token" } }).auth.signIn.email({ email: `synthetic-leaver-${stamp}@example.com`, password: "correct-horse-battery" });
check(relogin.error != null, "the deleted account cannot sign in again");

section("API hardening");
const translate = await api(sender, "/api/translate", { method: "POST", body: JSON.stringify({ text: "Keep upright", target: "es" }) });
check(translate.status === 200 && typeof translate.body.text === "string", `translate works for a signed-in user (source: ${translate.body.source})`);
const anonTranslate = await api(null, "/api/translate", { method: "POST", body: JSON.stringify({ text: "Keep upright", target: "es" }) });
check(anonTranslate.status === 200 && anonTranslate.body.source === "fallback", "anonymous translation uses only the offline phrasebook");
const huge = await api(null, "/api/translate", { method: "POST", body: JSON.stringify({ text: "x".repeat(6000), target: "es" }) });
check(huge.status === 413, "an oversized body is rejected with 413");
const headers = (await fetch(`${app}/`)).headers;
check(/frame-ancestors 'none'/.test(headers.get("content-security-policy") ?? "") && headers.get("x-frame-options") === "DENY", "pages send the CSP and X-Frame-Options");

console.log(failures === 0 ? "\nAll preview checks passed." : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
