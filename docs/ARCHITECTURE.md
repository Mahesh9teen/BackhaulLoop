# Architecture

## Data model (`migrations/`)

| Table | Purpose | Who can read |
|---|---|---|
| `producer_profiles` | business name, vehicle type, driver language | owner |
| `zones` | public anonymised districts (`Zone A…F`) | everyone |
| `return_legs` | a driver's empty trip: `geography(LineString)`, detour limit, capacity, `vector(8)` cargo profile | owner |
| `delivery_requests` | exact pickup/drop-off (`geography(Point)`), payload, handling note, `vector(8)` cargo profile, handshake state, agreed price, S3 photo keys | **sender; or the matched driver once both accepted** |
| `savings_ledger` | one row per business per closed loop | owner (written only by `record_handoff`) |
| `ledger_rollups` | monthly savings, empty km and CO₂ per business | owner (written only by the nightly job) |
| `network_impact` | monthly neighbourhood totals, no identifiers | everyone, once ≥ 3 businesses contributed |
| `account_contacts` | registration details: full name, business name, mobile number (E.164) and whether it is verified, role, business type, city, consent time | **owner only**; written only by `save_contact()`; `phone_verified_at` only by `verify_phone_otp()`; a verified number belongs to one account |
| `private.phone_otps` / `phone_otp_sends` | one pending salted-hash code per account (10 min, 5 tries) and the send log used for rate limits | nobody (no client grants) |
| `private.account_emails` | a log of welcome and sign-in notices sent per account, used to send the welcome once and throttle notices; removed on account erasure | server role only |
| `loop_ratings` | one rating per side per delivered loop: stars, tags, comment | rater and ratee; written only by `rate_loop()` |
| `loop_messages` / `loop_chat_reads` | the loop chat and each person's read marker | the two parties; written only by `send_loop_message()` / `mark_loop_chat_read()` |
| `recurring_schedules` / `recurring_runs` | weekly schedules built from saved templates, and one run record per schedule per local date | owner; written by `create_recurring_schedule()` and the materialiser |
| `api_keys` | API key name, display prefix, SHA-256 hash, expiry, revocation | owner reads everything except the hash; written by `register_api_key()` / `revoke_api_key()` |
| `export_my_data()` / `erase_account_data()` | functions, not tables: a JSON export of the caller's own rows, and a server-only erasure that anonymises what other businesses depend on (profile tombstone, notes removed, coordinates rounded) | export: the caller; erase: `service_role` only |

`vector(8)` layout: `[chill, upright, allergen_free, odor_barrier, emits_odor, absorbs_odor, no_stacking, time_critical]`.

## Matching (`private.candidate_legs`)

A leg is a candidate for a request when all of these hold:

1. `ST_DWithin(route, pickup, max_detour)` and `ST_DWithin(route, dropoff, max_detour)`: both ends inside the corridor.
2. `ST_LineLocatePoint(route, dropoff) - ST_LineLocatePoint(route, pickup) >= 0.02`: forward only, no backtracking.
3. Payload fits the leg's remaining capacity.
4. `private.cargo_check`: the van provides every capability the cargo needs (within 0.15) and smell rules hold (smelly cargo never rides with smell-absorbing goods).
5. No already-pooled request on that leg conflicts with this one (`private.cargo_pair_conflict`).
6. A courier would cost more than the driver's marginal cost, so there is a surplus to split 50/50 (`private.price_split`).

Candidates are ranked by `cargo_distance (pgvector <->) + 0.3 × added_km`.

`lib/matcher.ts` implements the same rules in TypeScript for the zero-login simulator, and additionally assigns greedily across all legs while tracking capacity and pooling conflicts. Constants (tolerance 0.15, odour threshold 0.5, forward threshold 0.02, pricing) are duplicated on purpose and cross-referenced in comments.

## Blind privacy

```
sender ─insert─► delivery_requests ──(RLS)──► sender can SELECT
                       │
        propose_loop() │ sets matched_leg_id, status 'proposed'      (security definer, owner-checked)
                       ▼
 driver: my_incoming_proposals()  ──► zones + earnings only
 driver & sender: accept_loop()   ──► sets sender_accepted / driver_accepted
                       ▼
 both accepted → status 'accepted_by_both' → RLS policy lets the matched driver SELECT the exact row
```

Rivals and signed-out visitors can only call `request_board()` (zone labels) or read `zones`. They get *permission denied* or zero rows everywhere else. This is asserted in `tests/sql/rls_and_matching.test.sql`.

## API surface

| Route | Auth | Purpose |
|---|---|---|
| `GET /api/simulate` | none | runs the TypeScript matcher over the demo scenario |
| `POST /api/translate` | optional Bearer JWT | Amazon Translate for signed-in callers only; offline phrasebook for everyone else; rate limited, 4 KiB cap |
| `POST /api/handoff` | Bearer JWT | verifies access **through RLS as the caller**, then returns a 5-minute presigned S3 PUT bound to content type and size |
| `PUT /api/handoff` | Bearer JWT | HEADs the uploaded object, attests it with the server IAM role, then records the handoff |
| `GET /api/handoff?requestId&stage` | Bearer JWT | looks up the recorded key through `handoff_photo_key` (parties only) and returns a 60-second inline presigned GET |
| `GET /api/track/[token]` | bearer link | calls the anon-executable `shared_tracking` RPC; uniform 404 for any invalid token; `no-store`, `noindex` |
| `POST /api/ai-cargo` | Bearer JWT | `mode:"describe"`: cargo-trait suggestion (Bedrock, or offline rules when AI is off); `mode:"photo"`: advisory verdict on one recorded handoff photo, gated by `ai_photo_context`, written by the server role via `record_ai_photo_check`; 20/min per IP, 4 KiB cap, 30 photo checks per business per day |
| `GET /api/health` | none | queries the database; used by the keep-alive workflow |
| `POST /api/phone/send` | Bearer JWT | texts a 6-digit code to the caller's own saved number (never a number from the request, never returns the code). Reads the target under the caller's identity (`phone_otp_target`), stores the salted hash with the server role (`issue_phone_otp`, service_role only), then publishes via SNS. 503 `sms_unavailable` unless `SMS_ENABLED=true`; 10/min per IP plus per-account limits in the database |
| `POST /api/account/delete` | Bearer JWT + typed `DELETE` | permanently deletes the caller's own account: `erase_account_data(user)` (server role only; refuses while a loop is confirmed), then the returned S3 photo keys, then the sign-in record. The id comes from `my_account_id()`, never the body |
| `POST /api/account/email` | Bearer JWT | emails the caller a welcome or a sign-in notice at the verified address in their own token (Amazon SES; off until `AUTH_MAIL_FROM` is set). The database function `claim_account_email` allows the welcome once and throttles notices |
| `GET /api/v1/me` · `loops` · `loops/{id}` · `ledger` | API key (`Authorization: Bearer bhl_live_...`) | read-only data for the key's owner; keys are hashed, rate limited to 60 a minute, and checked by a server-only function. Notes, coordinates and other businesses' ids are never returned |
| `GET /api/status` | none | read-only service status for the Reliability page: a live database query and one two-character Amazon Translate call (cached 10 minutes), plus configuration checks for S3 and Bedrock and the nightly schedule. Exposes no secret, URL or id; 30/min per IP, report cached 20 s |

`record_handoff()` validates the S3 key format (`handoffs/<request-id>/(pickup|delivery)-<id>.<ext>`) so a client can't register an arbitrary object. Presigned PUT URLs sign `Content-Length` and `Content-Type`, so S3 rejects a body of a different size or type; object metadata is still re-checked before attestation. Add a bucket lifecycle rule for abandoned uploads.

## Nightly jobs (`functions/nightly-rematch`)

An AWS Lambda, scheduled by EventBridge Scheduler at 02:00 UTC, calls the Amplify backend with its own IAM role (`service_role`, via `awsCredentialsProvider`). That role is allowed to `amplifygen3:Connect` to one backend branch and nothing else. The function has no public URL.

| SQL function | What it does |
|---|---|
| `public.rematch_open_requests(p_max)` | Closes open legs that already departed and carry no unfinished loop. Then, oldest first, proposes the best leg from `private.candidate_legs` (departure still ahead) for each waiting request, re-reading capacity and pooling conflicts after every proposal. The request moves to `proposed`; both businesses must still accept. |
| `public.refresh_ledger_rollups()` | Upserts `ledger_rollups` (per business and month, owner-readable) and `network_impact` (per month, no identifiers). Idempotent. |

`network_impact` is readable by everyone, but a month is visible only once **three or more businesses** contributed (an RLS predicate on the `businesses` column). Otherwise a rival could infer one competitor's savings from the neighbourhood totals.

Both functions are revoked from `public` and granted to `service_role` only, so no signed-in business and no visitor can run them (asserted in `tests/sql/rls_and_matching.test.sql`). The handler runs both jobs even if one fails, logs one JSON line, then throws so the invocation is marked failed.

## Security notes

* No `service_role` or AWS credentials are used in browser code; the browser holds only the publishable key and the user's session. The only `service_role` caller is the nightly Lambda, signed by its IAM role.
* `security definer` functions set an explicit `search_path`, check `auth.uid()` first, and are revoked from `public`, then granted to `authenticated` only.
* Column-level grants prevent clients from choosing `owner_id`, writing match/handshake columns or marking a loop delivered.
* Known limitation: simulated money and CO₂ use fixed demo constants.

## Live operations (migrations `20261216100001`–`100004`)

| Capability | Mechanism |
|---|---|
| Run-sheet | `driver_run_sheet(leg)` joins `private.plan_leg` (route order) with request state; exact data only when both sides accepted |
| Trip GPS | `private.trip_tracking_sessions` / `private.trip_locations` (no client grants); `private.visible_position` applies the "own stop is next" rule; `tracking_for_request` is the party-checked read |
| Tracking link | `private.tracking_shares` stores only `sha256(token)`; `shared_tracking(token)` is the single anon-executable read |
| Proof photos | `handoff_photo_key(request, stage)` returns the stored key to the two parties; the API signs a short GET |
| Preview / radar | hypothetical row inserted in a rolled-back sub-transaction, then evaluated by `private.evaluate_legs`; output is coarsened and throttled per user (`private.preview_throttle`); `bhl.preview` stops side-effect triggers |
| Instant matching | `AFTER INSERT` triggers on opted-in `delivery_requests` and opted-in `return_legs` call `private.reserve_loop` under `lock_bookings`; errors are swallowed per candidate |
| Notifications | `AFTER UPDATE` trigger on `delivery_requests` writes `public.notifications` (RLS: recipient reads own); service role `claim_notifications` / `ack_notifications` for a dispatcher |
| Platform fee | `AFTER UPDATE OF handshake_status` trigger on `delivery_requests` writes `public.platform_fees` (quoted on acceptance, earned on delivery, void on cancel) from the `public.fee_schedules` row in force; `private.fee_split` rounds once on the total and once on the sender share so the shares always add up |
| Statements | `private.statement_snapshot` aggregates `savings_ledger` + `platform_fees` per business and month (counterparty unnamed); `issue_statement` stores an immutable, numbered, SHA-256-stamped revision under an advisory lock |
| Notification dispatch | `notification_channels` (verified email, Web Push; keys unreadable by clients), `private.notification_deliveries` (one row per notification and channel), service-role `claim_notification_batch` / `record_notification_delivery` / `claim_channel_verifications`; the `notification-dispatcher` Lambda (every minute) sends through SES and web-push |
| Housekeeping | `refresh_ledger_rollups` wraps `private.purge_expired_ephemeral` (expired trip sessions, old links and notifications) |

Privacy invariants: no new table or function widens what a rival can read; every public function checks `auth.uid()` (the only anon function is the token-gated `shared_tracking`); notification and preview payloads contain zone labels, weights and modelled money, never coordinates or notes.
## AI copilot (migration `20261217300001`)

- `ai_photo_checks` holds one advisory verdict per recorded photo (RLS: the two parties read, nobody writes from the client; 90-day retention in `purge_expired_ephemeral`).
- `ai_photo_context` (authenticated) proves the caller is a party and returns the recorded key, declared weight, any cached verdict and today's usage; `record_ai_photo_check` (service role only) re-checks party, key match, JSON shape and the 30/24h cap.
- `lib/aiServer.ts` is the only Bedrock caller (Converse, temperature 0, 25 s timeout, model from `AI_MODEL_ID`). `lib/aiCargo.ts` and `lib/aiPhoto.ts` own prompts, strict parsing and the raise-only guardrails; everything downstream treats the model as untrusted text.
- Advisory only: no matching, attestation, ledger, fee or payment code reads an AI result.
