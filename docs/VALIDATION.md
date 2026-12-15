# Customer problem validation and pilot protocol

## Status and boundaries

No interviews, customer commitments or pilot outcomes are recorded here yet. This is a ready-to-use research protocol, not evidence that the business works. Simulator output validates calculations against seeded inputs; it does not demonstrate market demand, operational safety or measured emissions reductions.

Do not use the former 25-40% margin-loss claim as a fact. The pricing model's 30% courier commission, handling cost and emissions factor are assumptions, not verified market averages. Replace them only with documented evidence for the pilot's location and vehicle types.

## Hypotheses to test

| Hypothesis | Evidence to collect | What would challenge it |
|---|---|---|
| Return trips contain useful spare capacity | Actual routes, departure windows, spare kg and cargo capabilities | Spare space exists only at incompatible times or locations |
| Nearby senders have recurring demand | Recent delivery records, urgency and current alternatives | Demand is rare, unpredictable or already served cheaply |
| Sharing creates positive net value for both sides | Comparable quotes and all incremental costs | Driver time, waiting or insurance consumes the surplus |
| Handling and address controls support adoption | Observed trial decisions and reasons for rejection | Businesses decline despite acceptable price and scheduling |
| The service earns repeat use | Completed deliveries, repeat bookings and willingness to pay | Initial interest does not become repeat transactions |

## Advanced validation: evidence and decisions

The thresholds below are proposed research decisions, not industry benchmarks or achieved results. Freeze the segment, denominators, observation window and gates before collecting data. Record changes as a new experiment rather than rewriting the original goal.

### Segment and evidence register

Choose one neighbourhood, one low-risk cargo segment and explicit pickup/delivery windows. Analyse senders and drivers separately: demand without available drivers is not a functioning marketplace. Record how each participant was recruited, including refusals; founder contacts alone are a biased sample.

Keep a private register with one row per hypothesis:

| Field | Required content |
|---|---|
| Experiment ID / owner / version | Who is accountable and which protocol was used |
| Segment and recruitment source | Role, operating area, cargo and selection criteria |
| Falsifiable prediction | Observable behaviour, numerator, denominator and deadline |
| Evidence reference | Consented interview note, anonymised invoice, quote or booking record |
| Evidence strength | Assumption; reported past behaviour; verified record; observed trial; paid repeat use |
| Contradictory evidence | Refusals, failed matches, alternatives preferred and missing data |
| Decision / review date | Continue, narrow, revise or stop, with rationale |

Do not upgrade several positive opinions into proof of demand. An introduction, a letter of intent, a booking, a completed delivery and a paid repeat delivery are different evidence levels.

### Falsification experiments

| Experiment | Method | Proposed gate | Failure response |
|---|---|---|---|
| Recurring pain | Interview 10-15 businesses; verify recent delivery records with consent | At least 5 businesses document a recurring weekly problem in the chosen segment | Narrow or reject the segment; do not broaden the claim from anecdotes |
| Two-sided availability | Compare a full baseline week of actual sender opportunities and driver windows, not just map proximity | At least 20 eligible opportunities and 50% feasible matches under capacity, cargo, loading and time constraints | Test a denser area or narrower schedule before recruitment at scale |
| Commitment | Offer a specific, clearly labelled supervised trial at a stated price | At least 5 businesses book a dated trial and both roles are represented | Investigate concrete refusal reasons rather than counting sign-ups |
| Operational value | Run the pilot below and reconcile records with participants | Meet every pilot gate; positive median net value for each role | Fix the failing operational or economic assumption before expansion |
| Paid repeat use | After the first completed trial, offer the next booking without hidden subsidy | At least 3 businesses complete a second paid booking within a predeclared 14-day follow-up | Report insufficient retention or willingness-to-pay evidence |

Record how many people received an offer, not just how many accepted. If the required sample or follow-up period is missing, the result is **inconclusive**, not passed.

### Alternatives and competitor evidence

Compare against what a participant would actually use: their own van, an employee trip, a local courier, a delivery platform, an informal shared run, or postponing the delivery. Do not assume a platform charges 30%, loses goods or exposes addresses.

For each alternative collect a dated source, operating area, vehicle/cargo restrictions, pickup window, all-in quote, minimum charge, insurance terms, proof-of-delivery process, cancellation terms and address-access policy. Mark unavailable facts unknown. Use public terms or consented quotes; do not misrepresent identity or place fake orders.

Use the same anonymised route, cargo, timing, taxes and service level for each comparison. Record who pays loading, waiting, parking, tolls and redelivery. A cheaper quote that cannot carry the cargo is not a valid substitute. Recheck time-sensitive prices before making a public comparison.

No named competitor or current market price has been independently researched for this document.

### Pricing and contribution experiments

First ask about the last actual purchase; only then show a specific offer. Compare two transparent, predeclared price levels across comparable opportunities, keeping cargo, geography and service level consistent. With a small sample, describe observed choices rather than claiming statistical price optimisation. Record discounts separately and obtain consent before a paid booking; do not create fake checkout or payment demand.

For each eligible opportunity define:

- `B`: sender's comparable baseline all-in cost.
- `P`: actual sender payment to the service.
- `D`: actual driver payout.
- `C`: driver's incremental vehicle, labour, waiting, handling, insurance and expected claims costs.
- `V`: platform variable costs, including processing, support, claims and any per-delivery infrastructure.
- Sender value = `B - P`; driver value = `D - C`; platform contribution = `P - D - V`.

A financially feasible price pair requires `C < D`, `D + V <= P` and `P < B`. Therefore, if `B <= C + V`, there is no unsubsidised price pair that gives both participants positive value and covers platform variable costs. Treat a zero-contribution boundary as break-even, not profitability. Do not count payouts as platform revenue or savings credits as cash earned by the platform.

Evaluate baseline, downside and stress scenarios using documented inputs. Vary route density, detour distance, labour/waiting time, cancellations, claims and support cost; show the break-even boundary. If the downside fails, record the required operating constraint or subsidy explicitly. Unknown costs stay unknown and block a positive contribution claim. The current simulator's 50/50 surplus split is not evidence that businesses accept this pricing.

### Funnel, uncertainty and stop rules

Track unique businesses and opportunities separately:

`contacted -> eligible -> offered -> accepted -> mutually confirmed -> completed -> on time -> paid repeat`

Define each event, timestamp and exclusion before launch. A business can create many opportunities; it must not count as many independent adopters. Keep failed matches, refusals, cancellations, refunds and incidents in the denominator applicable to their stage. Report sender and driver conversion independently.

For each rate publish `successes / eligible observations`, the time window and missing-data count. For approximately independent binary opportunities, report a 95% Wilson interval:

```text
p = successes / n; z = 1.96
center = (p + z*z/(2*n)) / (1 + z*z/n)
half_width = z * sqrt(p*(1-p)/n + z*z/(4*n*n)) / (1 + z*z/n)
interval = [center - half_width, center + half_width]
```

With `n = 0`, report no evidence rather than a rate. Repeated deliveries from the same few businesses are correlated: report per-business outcomes and do not describe an opportunity-level interval as population-level confidence. A small pilot is exploratory, not proof of market fit; seek a separately planned larger study before generalising.

Pause immediately for a serious safety, privacy or insurance incident. Stop or narrow the segment if verified availability or positive net value fails the frozen gates. Proceed only to another limited trial if all gates are met; do not replace failed safety/economics gates with a weighted average score. Record the decision even when it contradicts the original idea.

## Customer interviews

Recruit 10-15 businesses in one neighbourhood. Include potential drivers and senders, businesses without spare capacity, and people who decline the idea. Start with one feasible cargo segment rather than assuming every industry can share vehicles.

Ask permission to take notes. Use participant IDs, not personal names, in the research summary. Keep raw addresses, contact details and commercial delivery records outside the public repository, with restricted access and an agreed retention period. Participation is voluntary.

### Interview script (20-30 minutes)

Ask about recent events before explaining the proposed solution:

1. Walk me through your most recent delivery day. Which trips returned empty or partly empty?
2. How often did that happen last week, and what records could confirm it?
3. What did your last outsourced delivery cost? What did the quote include?
4. Which delivery or handling problems actually occurred recently? What did they cost you?
5. What time windows, vehicle capacity, loading access and cargo constraints are non-negotiable?
6. How do you currently solve these problems? What works well about that alternative?
7. Who makes the delivery decision, and who pays?
8. What prevents you from carrying another business's goods or using its driver?
9. After a neutral product demonstration: what would stop you trying this?
10. Would you share anonymised route records or book a specific trial? What must happen first?

Do not ask only whether they "like" the idea. Do not treat hypothetical willingness to pay as a purchase. Record refusals and contradictory evidence as carefully as positive responses.

### Interview note template

| Field | Entry |
|---|---|
| Participant ID / segment / sender or driver | Not collected |
| Research date and consent | Not collected |
| Recent delivery example and existing alternative | Not collected |
| Frequency and cost, with evidence source | Not collected |
| Route and scheduling constraints (anonymised) | Not collected |
| Handling, trust and address-access concerns | Not collected |
| Price decision and decision-maker role | Not collected |
| Concrete next step or reason for declining | Not collected |
| Evidence supporting / contradicting each hypothesis | Not collected |

## Small pilot

### Before carrying goods

- Connect a preview backend and pass the technical checklist below.
- Confirm with participating businesses that insurance, permissions, food/cargo handling and driver arrangements cover the proposed work. Do not treat application matching as a safety certification.
- Agree on prices, responsibility for damage, cancellation terms and a manual support contact.
- Begin with low-risk compatible goods. Exclude regulated or temperature-controlled cargo until its real operational controls are verified.
- Establish baseline routes and existing delivery costs before showing savings estimates.

### Suggested design

Recruit 5-10 consenting businesses in one neighbourhood. Collect one week of baseline records, then run a two-week pilot. Aim to observe at least 20 eligible delivery opportunities, including failed matches and cancellations. If this volume is not reached, report insufficient evidence rather than a success rate from a convenient subset.

The following are proposed decision gates, not achieved results. Agree them with participants before starting; do not lower them afterward merely to label the pilot successful.

| Metric | Proposed gate | Definition |
|---|---|---|
| Opportunity match rate | At least 50% | Feasible matches / all eligible opportunities; include real time-window checks |
| Completed trial deliveries | At least 10 | Both parties confirm delivery; a match or proposal is not completion |
| On-time completion | At least 90% | Within the mutually agreed delivery window |
| Sender net savings | Positive median | Comparable baseline total cost minus actual total trial cost |
| Driver incremental net earnings | Positive median | Payment minus detour, handling, waiting, labour and other incremental costs |
| Cargo incidents | Zero serious incidents | Record every damage, contamination, temperature or privacy incident; pause on serious incidents |
| Repeat adoption | At least 3 businesses | A second actual booking, not a statement of interest |

Report counts alongside percentages, sample size, refusals and excluded opportunities. A small successful pilot supports another trial; it does not establish broad market fit.

### Pilot record template

Use a private sheet or controlled database with these fields:

```csv
opportunity_id,business_code,role,baseline_cost_usd,baseline_distance_km,spare_capacity_kg,pickup_window,delivery_window,cargo_constraints,match_available,accepted,completed,on_time,trial_payment_usd,incremental_distance_km,handling_minutes,waiting_minutes,labour_cost_usd,other_incremental_cost_usd,damage_cost_usd,cancellation_reason,incident_code,repeat_booking,evidence_source
```

Prices use USD only for consistency with the demo. If the pilot uses another currency, record it explicitly and do not mix currencies. Keep actual addresses and identity mappings separate from exported research records. If a cost is unknown, mark it unknown; do not assume zero.

### Unit economics and environmental reporting

- Sender net savings = comparable baseline total delivery cost - all actual sender trial costs.
- Driver incremental net earnings = actual payment - incremental vehicle, handling, waiting, labour, insurance and damage costs. Do not deduct the same cost twice.
- Platform contribution = actual platform revenue - payment processing, support, claims and other variable costs. Record the pricing policy; the demo does not establish a viable platform fee.
- Compare against the actual alternative, not a hypothetical dedicated courier that would never have been booked.
- The simulator's empty km used measures capacity utilisation, not necessarily vehicle km eliminated. Treat CO2 as a modelled estimate unless the baseline, incremental distance and vehicle-specific factors are documented.

## Technical verification record

These are technical results, not customer or pilot evidence:

| Area | Observed result |
|---|---|
| Local quality gates | Lint, typecheck, production build and all 89 unit tests passed |
| Configured library coverage | Statements 91.17%, branches 91.28%, functions 82.73%, lines 91.79%; 80% aggregate thresholds enforced, with a failing 100% line-threshold negative control |
| Database integration | Real migrations and SQL assertions passed in a disposable Postgres 17 database with PostGIS and pgvector |
| Preview | Deployment `h2bib5uhom` succeeded; site and backend health returned HTTP 200 |
| Live identity and privacy | Two synthetic accounts signed up/signed in; driver saw only its own profile; anonymous profile access was blocked |
| Live matching and acceptance | Compatible route matched; addresses stayed private before and after one-sided acceptance, then unlocked after mutual acceptance |
| Live handoff and ledger | Two tiny synthetic PNGs uploaded through authorised presigned PUTs; pickup and delivery persisted; each participant saw only its own positive ledger credit |
| Photo storage | Public access blocked, AES256 default encryption, anonymous object GET denied with HTTP 403 |
| Upload CORS | Preview origin accepted; unapproved origin rejected with HTTP 403 |

Preview: <https://preview-7u7s--backhaulloop.amplify.app>.

The configured coverage metric excludes UI, API routes and service helpers; it is not repository-wide coverage. The cloud smoke exercised SDK/API calls, not every browser interaction. Synthetic accounts and labelled records remain, including an earlier accepted but undelivered test loop and the completed test delivery; two tiny PNG objects remain in the private preview bucket. No real goods moved. S3 usage can incur charges.

Production was not deployed. Amazon Translate permissions and the nightly Lambda were not deployed or verified; the app retains its offline translation fallback. Real scheduling feasibility and the complete pilot readiness checklist below still require verification.

### Advanced technical validation matrix

The SQL suite uses real migrations and isolated synthetic fixtures, not mocks of database behaviour. It is an integration suite and may install PostGIS through the container package manager; it is not a hermetic unit test. The runner gives each invocation a unique container name so it does not remove another run's database.

| Invariant | Regression evidence | Boundary of the evidence |
|---|---|---|
| Pooled requests fit available capacity | Exactly 82 kg remains feasible after an 18 kg reservation on a 100 kg leg; 82.1 kg does not | Sequential calls, not simultaneous transactions |
| A displayed match can become stale safely | A new proposal consumes the remaining capacity; another formerly feasible proposal is rejected without changing its request | Does not establish concurrency safety |
| Individual compatibility is insufficient | Cargo fitting the van but conflicting with another pooled cargo is rejected | Synthetic vectors, not physical cargo certification |
| Geometric feasibility is required | Pickup outside the corridor and reverse-direction requests are rejected | Road closures, traffic and loading time are not modelled |
| Completed handoffs cannot create more credits on retry | With the reliability migration, same-key retries succeed without another credit; different keys are rejected and original evidence is preserved | Object existence/content is not proved by an RPC |

Execution record: on 2026-12-15, `npm run test:sql` applied all three migrations to a fresh local Docker database and reported `ALL SQL TESTS PASSED`, including the 12 additional assertions for the boundaries above. Source: base commit `494980d` plus the accompanying SQL test and runner changes. The test container was removed by the runner. No deployed migration or cloud data was changed by this run.

These are regression tests for existing behaviour; they do not introduce a new matching or retry policy.

#### Advanced workspace implementation

The subsequent workspace upgrade adds `/dashboard/planner`, `/dashboard/operations` and `/dashboard/validation`, and a new migration rather than editing applied schema files. Unlike the preceding regression-only change, it intentionally changes handoff retries to idempotent same-key success and serializes interactive/nightly bookings.

Local verification on 2026-12-15:

- All 103 unit tests, lint, typecheck and production build passed.
- Configured library coverage: statements 92.09%, branches 93.13%, functions 83.21%, lines 92.67%. This still excludes UI/API/service helpers; no whole-repository coverage claim.
- All four real migrations and SQL assertions passed, including null/stage-key rejection, same-key retries, conflicting-key protection, expired departures, frozen experiment gates and owner-only research reads/updates.
- Separate database sessions observed actual lock contention and passed last-capacity, same-request and interactive-versus-nightly booking tests. These are local concurrency checks, not a cloud load test.
- Browser checks passed planner success/failure calculations, clearing stale approval after edits, 390px no-overflow layout, persisted light theme and explicit backend gates on protected pages.

The planner models local-time windows, waiting/handling and net value but does not enforce scheduling in the matcher. Operations is a polled, RLS-filtered database view, not GPS tracking. Validation records are account-private editable aggregate snapshots with frozen experiment definitions, not verified customer evidence. The subsequent workflow migration adds preserved revision history; it cannot recover changes made before history was enabled. See the README's advanced workspace section for retry, privacy and rollout semantics.

Preview verification on 2026-12-15, deployment `pr73gg6yyw`:

- The new migration applied successfully; the previous three were unchanged. Site and backend health returned HTTP 200.
- A two-user SDK smoke passed private research creation/persistence, frozen gate enforcement, research isolation, expired-leg rejection, mutual acceptance/address privacy, actual S3 uploads, same-key pickup/delivery retries, conflicting-key rejection and one positive credit visible to each party.
- The operations deadline and delivered milestones persisted in the real database.
- A separate synthetic browser account created an experiment, rejected impossible counts, saved aggregate evidence and retained its gate assessment after reload.
- Browser UI posted a labelled synthetic request with an intentionally past deadline; Operations showed it as overdue and its attention filter worked. A deliberately blocked refresh displayed an explicit stale-snapshot error and recovered when requests were restored.
- Live planner navigation/calculation, desktop light-theme persistence and 390px mobile operations/research layouts passed.

Synthetic evidence is explicitly labelled as test data, not customer findings. Synthetic accounts, requests, experiments and test photos remain in preview; the overdue UI request did not represent a real delivery. No production deployment, additional AWS service, real interview or physical delivery was performed.

#### Additional workflow features

Migration `20261215000002_workflow_features.sql` adds terminal, pre-pickup cancellation with capacity release; owner-only route templates; shared exception notes/resolution; and trigger-captured evidence revisions. Operations adds filtered CSV export without addresses or notes. History uses a baseline for existing experiments, then records initial/changed snapshots atomically; client grants prevent rewriting the history.

Cancellation records are retained, do not trigger payments/refunds and cannot reopen the old request. Collected cargo still occupies capacity and cannot be cancelled. Former drivers lose exact request and exception access after cancellation. Exceptions are operational notes, not proof of an insurance claim or successful incident resolution. Templates retain the source cargo/capacity assumptions.

The focused unit regressions cover terminal cancellation and quoted, formula-safe CSV output. SQL assertions cover cancellation/reuse, pickup/delivered rejection, route ownership/future departures, exception visibility/resolution and research history isolation/immutability. The concurrency harness also tests cancellation competing with a new reservation. Cloud/browser verification must be recorded separately after an approved preview rollout; local assertions alone do not establish deployment.

Verification on 2026-12-15:

- All 107 unit tests, lint, typecheck and production build passed. Configured library coverage: statements 92.20%, branches 93.31%, functions 83.56%, lines 92.77%; UI/API/service helpers remain outside that metric.
- All five migrations and SQL assertions passed, with observed contention in last-capacity, same-request, cancellation/reuse and interactive/nightly races.
- Preview deployment `e9m62rw3e9` applied the workflow migration; final UI deployment `xxeqdwzqv4` succeeded with all five migrations already applied. Site and backend health returned HTTP 200.
- Real synthetic SDK tests saved/posted an owner-private template, rejected a 50 kg request while only 40 kg remained, cancelled the existing reservation and then booked the released capacity. Cancellation retries preserved the original reason/leg; collected/delivered cargo could not be cancelled.
- SDK tests verified shared exception creation/resolution and private, non-deletable initial/updated history. Exception browser forms were not exercised end-to-end; their database workflow and permissions were exercised through SDK/SQL.
- Browser tests saved a route from the canvas and reused it with a fresh departure, displayed both evidence revisions, confirmed cancellation, and verified that Keep loop with a filled reason made no cancellation request.
- Native CSV download was saved and inspected: one header and exactly the one selected cancelled row, with no handling/cancellation notes or exact addresses. The integrated browser did not emit Playwright's download event, so verification used the actual saved file rather than treating the timeout as success. Empty-filter export was disabled.
- Mobile operations/history layouts passed at 390px. The synthetic browser account was signed out after verification.

Synthetic accounts, trips, experiments, exception records and photos remain in preview. No production rollout, real shipment, payment/refund or real customer research was performed. Existing AWS resource usage can incur charges.

Before a real pilot, additionally exercise:

- Cloud load/lock-wait behaviour at expected traffic, transaction timeout recovery and longer nightly batches. Local synchronized races do not establish production throughput.
- Real road travel and loading-time feasibility against participants' pickup/delivery windows. The new scheduling migration checks per-request estimates, not live traffic or a jointly feasible schedule for all pooled stops.
- Cloud handoff retries after a lost response, expired upload URLs, interrupted uploads and missing objects. A stored object key alone is not proof of image existence, content or participant confirmation.
- Browser sign-in/session expiry, mobile handoff, keyboard navigation, network failures and recovery without duplicate actions.
- Nightly job deployment, failure alerting, backup/restore rehearsal and live translation or an explicitly accepted fallback.

Do not claim these checks passed because the happy-path smoke or sequential SQL tests passed. Keep the environment, command, commit, observed result and unresolved defect for each future run; never copy tokens or participant data into the evidence record.

## Technical readiness checklist

### Optional live GPS tracking

The eighth additive migration and My loops controls implement opt-in, foreground, per-request last-position sharing. Only the matched driver starts/publishes/stops; only mutually accepted parties read. Another sender on the same pooled trip cannot read a location consented for a different delivery. No personal/device GPS was collected in testing: all unit/SQL coordinates and device callbacks are labelled synthetic fixtures.

GPS is device-reported, not verified physical evidence. The coordinate overview uses no external map service and is not road navigation or a traffic ETA. It does not alter capacity, matching, evidence requirements, recipient confirmation or ledger credit.

Local tests cover consent/no automatic GPS start, ten-second throttling, no overlapping writes, device permission/unavailable/timeout errors, malformed positions/timestamps/backend reports, hidden-page and terminal stopping, late Start response cleanup, old-session protection, failed Stop and retry, stale/expired map visibility and read failures hiding cached coordinates. A hermetic Happy DOM environment runs actual React controls with fake GPS/backend/clock; it is a new development-only dependency. These tests are not real browser/device evidence.

SQL assertions cover accepted-driver writes, sender/driver reads, outsider/anonymous rejection, pooled-sender isolation, no direct writes or nonce reads, update bounds/rate limits, one-point overwrite, stop/restart nonce protection, five-minute expiry, existing nightly RPC purge and actual cancellation/handoff terminal deletion. Staleness is a client label; expiry is also enforced by RLS. Request-row locks serialize publishing/stopping/terminal transitions without taking the pilot-wide booking advisory lock.

Retention limits: immediate server deletion on Stop/terminal transitions; otherwise expired positions are unreadable after five minutes but can remain at rest until that request's next Start/Stop or the existing service-role rollup RPC runs. No new scheduler is deployed. Abrupt browser close or lost network cannot guarantee delivery of the revocation RPC; device watches stop on cleanup and expiration limits server reads. A recipient may retain information previously received.

Local verification: 168 unit tests, lint, typecheck and production build passed. All eight migrations and SQL assertions passed, followed by the six existing booking races with observed lock contention; those races are not concurrent GPS-write tests. The runner removed its disposable container. Configured coverage now also includes the new tracking component: 92.99% statements, 92.16% branches, 86.79% functions and 94.97% lines overall. The tracking component reached 88.79% statements, 85.55% branches, 87.50% functions and 97.64% lines; the tracking helper reached 96.26%, 90.52%, 96.29% and 100% respectively. Other UI and SQL remain outside the unit coverage metric.

Approved preview verification, deployment `1bel6fwcdm`:

- The user explicitly approved the current source/eighth migration and labelled synthetic accounts, deliveries and GPS tests. One migration applied, seven skipped; backend READY and site/backend HTTP 200. `/api/health` returned `ok: true`, `backend: "up"`. The existing cooperative-invite no-API-grant warning remains intentional.
- Four synthetic accounts and an isolated private cooperative exercised three mutually accepted requests. GPS start before acceptance, sender writes, anonymous reads, outsider RPC access and direct location writes were rejected. Accepted sender reads included reported accuracy, server receipt/expiry timestamps and only that request's map endpoints. Another accepted sender on the same trip could not read the first request's point.
- Invalid latitude, stale device timestamps and rapid updates were rejected. A subsequent valid update overwrote the one stored point. Explicit Stop removed it; delayed old-session writes failed. Old-tab cleanup returned an explicit superseded result and could not revoke a replacement session; old nonces could not publish into it.
- Concurrent SDK publish-versus-Stop and publish-versus-cancellation calls ended with no readable GPS. Each publication was required either to succeed before revocation or return the specific inactive-session/accepted-driver rejection. These are concurrent cloud requests, not instrumented lock-contention or load tests.
- Actual legacy `record_handoff` pickup/delivery transitions removed GPS and blocked restart. These fixtures deliberately used legacy false strict flags and labelled placeholder photo keys: no real object upload, image verification, shipment or recipient confirmation is claimed by this GPS test. Earlier strict-workflow evidence remains separate.
- Synthetic credentials stayed in memory and all SDK accounts were signed out. Labelled profiles, private network, trips, requests and synthetic legacy ledger records remain in preview.
- The signed-out My loops page loaded in the integrated browser after a navigation load timeout; waiting for the actual sign-in heading established recovery. The page was hidden. No browser/device geolocation permission was requested, visibility was not bypassed and no end-to-end browser GPS flow is claimed.

Real-device GPS accuracy/permission behaviour, locked/background-phone tracking, cloud five-minute wall-clock expiry, scheduled nightly purge and cloud load remain unverified. Local SQL tests cover expiry/purge semantics, not whether the nightly Lambda is deployed. Production and existing IAM/resources are untouched; existing AWS usage can incur charges.

### Pooled delivery reliability upgrade

The seventh additive migration extends the fixed-route model to all reserved stops, including off-route travel, handling and pickup waiting. Admission protects existing pickup/deadline bounds; there is a 20-delivery limit and no new booking after first pickup. It does not optimise real roads, predict traffic or validate actual loading duration. The manifest is driver-only and excludes exact coordinates and handling notes.

Declared separate bays add kg/m³ capacity, cargo-pair compatibility within each bay and chilled capability requirements. Volume must be known for volume-limited trips/bays. Route templates snapshot these declarations. Delivery plans are private snapshots requiring fresh future bounds and explicit posting; retries reuse a key only for identical arguments. Neither template feature is an unattended scheduler.

Strict flags default false for existing database rows; the new posting UI selects them by default. The driver declares suitability, secured cargo and separation/temperature checks. The server checks an uploaded object's size, MIME and ETag before IAM-only attestation; caller-authorised recording cannot bypass strict gates. Metadata is not image authenticity or immutable storage. Recipient codes are privately hashed bearer credentials, not identity verification. Five wrong attempts persist; sender replacement is required after lockout. Delivery evidence remains incomplete without a correct required code, and ledger credits are idempotent.

Focused tests cover metadata/ownership boundaries, API failure paths, future plan windows, pooled commitment protection, compartment assignment and volume, template retries/privacy, driver loading gates, private server attestations and persisted recipient-code attempts. SQL uses synthetic metadata attestations, not S3 objects. The unit coverage scope now includes the handoff API and mocked S3 helper, still not UI/SQL or the whole repository.

This upgrade was deployed to preview after explicit approval for the seventh migration/current source and labelled synthetic accounts/records/photos. No IAM permission or resource was changed. Production, real recipients and real shipments remain untouched.

Local verification:

- 145 unit tests, lint, typecheck and production build passed. Configured coverage: 93.06% statements, 94.02% branches, 85.09% functions, 93.76% lines. The changed handoff API, delivery-plan helper, evidence validator, S3 helper and shared API validator reached 100% in each metric. UI/SQL remain outside this coverage measure.
- Seven migrations and SQL assertions passed. Fixtures protect existing pooled deadlines, forbid unsafe departure changes, check kg/m³ and separate-bay cargo conflicts, enforce the exact 20-delivery limit, preserve private plan snapshots/retry keys and block revoked reposts. Strict/code-required evidence gates, checklist completion, private attestations/fingerprints, persisted five-attempt lockout/replacement and exactly-once ledger credit passed.
- Six separate-session races observed actual lock contention and passed: last kg capacity, same request, cancellation/reuse, compartment volume, booking versus departure change, and interactive/nightly booking. The runner removed its disposable container. These are local concurrency checks, not cloud load evidence.
- Hermetic rendering tests cover sender/driver controls, loading requirements, awaiting-code messaging and unchanged legacy controls.
- Read-only AWS checks found valid credentials and an existing preview session policy allowing `s3:GetObject` on the photo bucket and `amplifygen3:Connect`. No policy/resource was changed.

Approved preview verification, deployment `3eni2u55s1`:

- One migration applied, six skipped, backend READY and site/backend HTTP 200. The `cooperative_invites` no-API-grant warning remains intentional; do not grant clients invitation-hash access.
- The synthetic SDK workflow rechecked research/history/profile isolation, private networks, invitation replay prevention, matching, expiry, acceptance privacy, cancellation, exception resolution and private pilot records.
- Added pooled stops would break the existing deadline and were rejected by diagnostics/booking. Driver-only manifest returned both reserved stops and a bay assignment; outsider access failed.
- Real private PNG uploads were followed by `PUT /api/handoff`: server `HeadObject` and IAM-only attestation succeeded. Missing objects returned 404; outsiders and pending deliveries could not presign. Verified pickup still failed explicitly without the driver's checklist, then succeeded with the same uploaded object after loading declarations. Client attestation forgery failed.
- Delivery evidence remained `accepted_by_both` with zero ledger credits. Five consecutive wrong codes returned decreasing attempts and locked even the correct old code. Sender replacement completed delivery; repeat confirmation retained exactly one positive ledger row per participant.
- Strict delivery plans preserved private network, volume and workflow flags. Identical posting-key retries returned the same request; changed values were rejected. Driver template reads were isolated. Cargo with an odour conflict was assigned to two different physical-bay declarations; too-large or unknown volume was rejected.
- Browser-created synthetic profile/network, private volume-limited route, two ambient bays, manifest display and bay-preserving route-template reuse succeeded. New delivery flags were selected; keyboard pin posting and private strict delivery-plan save/reuse succeeded. A past pickup opening produced an explicit inline error. A normal successful plan submission added exactly one request, and records persisted after reload.
- Browser fault-injection attempts did not establish explicit lost-response/retry recovery; their interceptor/timing assertions failed. Normal posting was subsequently verified without interception. Do not count these attempts as a browser recovery pass. Same-key recovery is verified separately through SDK/SQL.
- 390px delivery/route/manifest layouts had no horizontal overflow; dark theme persisted across reload. Driver loading/code forms and populated reserved manifests were verified through SDK/SQL and rendering tests, not end-to-end browser interactions. The synthetic browser account was signed out.

Labelled synthetic accounts, trips, delivery plans/requests and photos remain in preview. These tests are not real deliveries, identity/safety certification, customer findings, payments or cloud load testing. Existing AWS usage can incur charges.

### Explainable matching and private pilot upgrade

The new additive migration `20261215134033_explainable_scheduling_cooperatives_and_pilot_comparisons.sql` shares one evaluator across diagnostics, interactive/nightly reservations and pending acceptance. It checks departure, directional detours, capacity, cargo conflicts, optional pickup bounds and delivery deadlines. Estimates use the drawn route length, configured average speed, early-arrival waiting and handling at both stops. Other pooled stops/waits, traffic and real loading constraints remain outside this model.

Cooperatives are private membership networks, not verified carriers or insurance. Invitation codes are single-use bearer credentials valid for seven days, stored only as hashes. Only owners mint invitations. New bookings and pending acceptance require current membership; revocation preserves existing mutually accepted assignments and their exact-address access. Public defaults remain unchanged. Private template reposting preserves the network and rejects revoked membership instead of publishing publicly.

Pilot observations are immutable, owner-private, and limited to one record per sender-owned delivered request. The sender manually enters actual paid loop cost, comparable alternative quote/invoice cost, anonymised references and paid-repeat evidence. Delivery/deadline timestamps determine on-time outcomes; missing deadlines are unknown. Invoice comparisons and quoted differences are separate. Repeat share is per delivery, not customer retention. This is a recording/analysis tool, not authentication of source invoices, a controlled comparison or market-fit proof.

Local unit regressions cover weighted invoice differences, quote separation, negative outcomes, absent evidence and invalid costs. Database assertions cover timing rejection/boundaries/revalidation, cooperative membership/board isolation, single-use invitations, private templates/revocation and immutable sender-only pilot records. Live deployment and browser verification are recorded separately below; earlier preview deployments alone do not establish that this migration is applied.

Local verification on 2026-12-15: 114 unit tests, lint, typecheck and production build passed. Configured library coverage is 92.09% statements, 92.92% branches, 83.67% functions and 92.85% lines; the new comparison helper is above 80% in each metric. All six migrations and expanded SQL assertions passed, including expired invitations, exact time boundaries, changed departures, revoked template access and preservation of already accepted assignments. The four observed booking/cancellation races passed. UI/API/SQL are outside the unit coverage scope.

Approved preview verification on 2026-12-15:

- Deployment `rqlydolmr0` applied one migration, skipped the five already applied, and returned site/backend HTTP 200. The `no_api_grant` warning for `cooperative_invites` is intentional: clients must never read hashes or write invitations directly.
- Synthetic SDK accounts created a private cooperative, redeemed a single-use invitation and could not replay it. Outsiders could neither discover the network, see its request on the board nor obtain request diagnostics.
- Matching diagnostics reported exactly the isolated driver leg, its remaining capacity and pickup/delivery estimates. A deliberately impossible pickup/deadline request returned both rejection reasons and could not be booked. Existing expiry, mutual-acceptance privacy, real private S3 uploads, idempotent handoffs and isolated ledger credits still passed.
- New templates remained private on repost. Cancellation released reserved capacity. A revoked member could not accept a pending private proposal or repost its template, while an already mutually accepted assignment stayed visible. Shared exception resolution and private experiment revision history still passed.
- A sender recorded a labelled synthetic quote comparison; supplied costs and the database deadline outcome persisted. The driver could not read it and the client could not rewrite it. These numbers are synthetic, not actual payments or customer findings.
- Browser-created synthetic account/profile/network persisted after reload. Invitation shape/hiding worked without exposing its code in the test report. Private route posting used the selected speed/network. A blocked network refresh showed an error, preserved the private selection and recovered on retry.
- Browser delivery posting rejected a partial pickup window explicitly, then accepted corrected bounds. My loops showed a real empty private-network explanation and, for a separate public request, seven candidate legs with actual cargo, detour, expiry and timing rejection counts.
- Pilot loading completed without errors and displayed unknown rates with no recorded evidence; recording without delivered work and empty export were disabled. Desktop dark theme and 390px mobile layouts had no horizontal overflow. Populated pilot form submission/export and invitation joining/removal were verified through SDK/SQL, not end-to-end browser forms.
- Previously cached browser pages initially showed older UI. A normal page reload showed the new components; ordinary URL responses and cache-busted responses had the same current ETag/assets. No cache policy was changed.

The synthetic browser account was signed out. No real delivery, payment, interview, production rollout or new AWS service was performed. Labelled synthetic records/photos remain in preview under the approved test scope.

The existing readiness checklist below refers to earlier preview smoke checks, not this new upgrade:

- [x] `npm run lint`, `npm run typecheck`, `npm run test:coverage` and `npm run build` pass.
- [x] Docker is running and `npm run test:sql` passes on the real migrations.
- [x] Preview deployment succeeds and `/api/health` reports a connected, reachable backend, not `not_configured`.
- [x] Two test users can sign up, sign in and create separate profiles.
- [x] Synthetic profile and ledger reads are isolated; anonymous profile access is blocked.
- [ ] Post a return trip and compatible delivery; reject incompatible cargo, exhausted capacity and backtracking.
- [x] Propose a loop; verify addresses stay private until both sides accept.
- [ ] Verify actual scheduling feasibility with participants; the geometric demo is not proof of time-window compatibility.
- [x] Verify authorised S3 upload and handoff, ledger updates and private photo storage.
- [x] Verify same-key handoff retries and conflicting-key rejection against preview without duplicate ledger credits.
- [x] Explicitly disclose offline translation fallback; live Amazon Translate remains unverified.
- [ ] Obtain separate approval before production deployment or real participant data entry.

## Results summary template

Fill only after research:

- Dates, location, recruited participants and completed interviews:
- Hypotheses supported / contradicted / unresolved:
- Eligible opportunities, feasible matches, accepted and completed deliveries:
- Baseline costs, actual costs and net earnings (including unknowns):
- Delays, incidents, cancellations and reasons:
- Actual repeat bookings and price decisions:
- Evidence limitations and alternative explanations:
- Decision: stop, narrow the segment, revise the solution or run another pilot:

No section is complete until its underlying evidence exists.
