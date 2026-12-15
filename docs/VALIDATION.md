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

Production was not deployed. Amazon Translate permissions and the nightly Lambda were not deployed or verified; the app retains its offline translation fallback. Real scheduling feasibility, cloud handoff repeat-call behaviour and the complete pilot readiness checklist below still require verification.

## Technical readiness checklist

- [x] `npm run lint`, `npm run typecheck`, `npm run test:coverage` and `npm run build` pass.
- [x] Docker is running and `npm run test:sql` passes on the real migrations.
- [x] Preview deployment succeeds and `/api/health` reports a connected, reachable backend, not `not_configured`.
- [x] Two test users can sign up, sign in and create separate profiles.
- [x] Synthetic profile and ledger reads are isolated; anonymous profile access is blocked.
- [ ] Post a return trip and compatible delivery; reject incompatible cargo, exhausted capacity and backtracking.
- [x] Propose a loop; verify addresses stay private until both sides accept.
- [ ] Verify actual scheduling feasibility with participants; the geometric demo is not proof of time-window compatibility.
- [x] Verify authorised S3 upload and handoff, ledger updates and private photo storage.
- [ ] Verify handoff repeat-call behaviour against preview.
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
