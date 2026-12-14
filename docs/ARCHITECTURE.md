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
| `POST /api/translate` | none, validated | Amazon Translate, offline phrasebook fallback |
| `POST /api/handoff` | Bearer JWT | verifies access **through RLS as the caller**, then returns a 5-minute presigned S3 PUT |
| `GET /api/health` | none | queries the database; used by the keep-alive workflow |

`record_handoff()` validates the S3 key format (`handoffs/<request-id>/(pickup|delivery)-<id>.<ext>`) so a client can't register an arbitrary object. Presigned URLs can't enforce a maximum object size; for production, add a bucket lifecycle rule and consider presigned POST with a content-length condition.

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
