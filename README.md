# BackhaulLoop

**Match an empty delivery van's return trip with another local small business's waiting delivery along the exact same road, with automated cargo-safety and blind competitor privacy.**

Built for the AWS Builder Center **"Amplify Your Ideas"** hackathon · category tag **#commercial-potential**.

| | |
|---|---|
| **Who it's for** | Urban farms, sourdough micro-bakeries, florists, coffee roasters, creameries and independent cafés |
| **Problem hypothesis** | Some small producers may have spare return-trip capacity while nearby businesses need deliveries with specific handling and address-privacy requirements. Frequency, costs and willingness to pay still need customer validation. |
| **Live app** | [Production](https://backhaulloop.amplify.app) · [Preview](https://preview-7u7s--backhaulloop.amplify.app) (the simulator needs no login; the full smoke test has only been run against preview) |
| **Demo video** | `<add link>` · **Article** `<add link>` |

> The simulator's prices, savings and CO₂ numbers use illustrative assumptions (see [`lib/economics.ts`](lib/economics.ts)), not market quotes.

## Validation status

This is a technical prototype, not a validated business or a proven emissions-reduction service. The repository does not yet contain customer interview results, real delivery records or pilot outcomes. The former margin-loss and courier-commission marketing figures were unsupported and have been removed; the 30% commission in the pricing model remains an explicitly illustrative assumption, not a market claim.

Use the [customer interview guide and pilot protocol](docs/VALIDATION.md) to collect evidence before making impact or demand claims. Accounts and real deliveries require a configured backend; passing the simulator tests does not establish that the deployed account-to-handoff workflow works.

The guide also includes falsifiable experiment gates, an evidence register, fair alternative comparisons, pricing/contribution break-even rules, funnel uncertainty and stop rules. Its advanced technical matrix separates sequential/synchronised SQL evidence from still-unverified production load, real scheduling and recovery behaviour. These are validation methods, not fabricated customer results.

The linked preview has a connected backend and private S3 photo storage. A synthetic live smoke test passed sign-up/sign-in, profile isolation, matching, mutual acceptance/address privacy, pickup and delivery photo uploads, delivery completion and separate positive ledger credits. Anonymous photo reads and unapproved browser upload origins were denied. Local lint, types, 114 unit tests, configured coverage, production build and real SQL integration tests also passed. See the [technical verification record](docs/VALIDATION.md#technical-verification-record) for scope and remaining checks. Production answers HTTP 200 and `/api/health` reports the backend up, but the synthetic smoke test was not run against it. The nightly Lambda is deployed to production (stack `backhaulloop-functions-production`) and one manual invocation succeeded; production has no data yet, so it proposed nothing. Production now has its own private photo bucket (connected and checked by `/api/status`, though no synthetic photo upload was run against production). Amazon Translate was diagnosed instead of assumed: the AWS account returns `SubscriptionRequiredException`, so the app uses its offline phrasebook (see Deploy step 2). Labelled synthetic accounts, records and test images remain in preview; S3 can incur AWS charges.

## What it does

1. **Zero-login simulator** (`/dashboard/simulator`): five pre-seeded neighbourhood businesses with red dashed empty return legs. *Run Cooperative Match* plays a short staged "matching" animation, then turns them into green pooled loops with live $ saved, empty km put to work and kg CO₂ avoided.
2. **Directional corridor matching**: both pickup and drop-off must sit inside the driver's detour limit, and the drop-off must come *after* the pickup along the road (`ST_LineLocatePoint`), so a van never backtracks.
3. **Cargo-safety vectors** (pgvector): vans and cargo are 8-dimension profiles. Hard rules block unsafe pairings (fish/compost next to wedding florals, cargo needing 4 °C in an ambient van); the vector distance ranks the safe ones.
4. **Blind competitor privacy** (Postgres RLS): rivals see only zone labels (`Zone B → Zone E · +1.4 km · $11.97 split`). Exact addresses unlock only after **both** sides click *Accept Loop*. Toggle *Rival / Sender / Driver view* in the simulator.
5. **Multilingual S3 handoff**: handling notes are translated for the driver with Amazon Translate (offline phrasebook fallback), crate photos go to Amazon S3 via presigned URLs, and closing the loop credits both businesses' monthly Savings Ledger.
6. **Real accounts** (Better Auth, `/account` and the dashboard): sign up, set your Fleet DNA, draw a return route or drop pins, find matches, propose, accept, upload photos, and watch your savings ledger.

## Product tour

| Route | What it is | Login |
|---|---|---|
| `/` | Landing page: hero with animated product preview, problem, feature bento, how it works, architecture, cost | none |
| `/dashboard` | Overview: metric selector, area/bar/donut charts, recent loops, filterable loops table, safety guardrails, live system status | none |
| `/dashboard/simulator` | The live simulator and blind-privacy handshake | none |
| `/dashboard/studio` | **Route studio**: a Figma-style pan/zoom canvas to draw a return route and drop pickup/drop-off pins, with a live corridor check | none |
| `/dashboard/planner` | **Feasibility planner**: estimated pickup/delivery timing, waiting/handling costs and sender/driver/platform net value | none |
| `/dashboard/operations` | **Operations**: 30-second database snapshots, handoff milestones, active/completed filters and overdue exceptions | required |
| `/dashboard/roi` | **ROI calculator**: interactive unit economics for sender, driver and platform, including the platform fee and its split | none |
| `/dashboard/validation` | **Problem validation**: private interview/pilot/repeat-use experiments, frozen gates, evidence strength and uncertainty | required |
| `/dashboard/fleet` · `routes` · `deliveries` · `loops` · `ledger` | The real producer workflow (same Better Auth + RLS calls as before) | required |
| `/dashboard/judges` | **For judges**: a two-minute tour, where each scoring criterion shows up, and the evidence for each submission requirement (unpublished items are marked Pending) | none |
| `/dashboard/case-study` | **Case study**: one demo business's run before and after, read from the matching engine and labelled illustrative; says what it does not prove | none |
| `/dashboard/about` | **Under the hood**: architecture diagram, every AWS service with its role, expected cost and live status, and the design decisions | none |
| `/dashboard/status` | **Reliability**: live checks of the database and Amazon Translate, configuration checks for storage and AI, and the nightly schedule, with the fallback each one has | none |
| `/dashboard/privacy` | **Privacy & data**: download your data as JSON, see and end sign-in sessions, permanently delete your account | required |
| `/dashboard/help` | **Help center**: a guide for every page, getting-started paths, community guidelines, FAQ, glossary and shortcuts, with search. Press `?` on any page (or use the topbar help button) for that page's guide | none |
| `/dashboard/statements` | **Statements**: monthly B2B statements with the platform fee, immutable once issued, CSV export and print / PDF | required |
| `/dashboard/run-sheet` | **Driver run-sheet**: accepted pickups/drop-offs in route order, per-stop evidence, one GPS share for the whole trip | required |
| `/track/[token]` | **Recipient tracking**: status, destination-area map and delivery code from a sender-issued, revocable link | link only |
| `/account` | Split-screen sign-in / sign-up | none |

### Live tracking, ETA and delivery timeline

* **Uber-style tracker**: once a driver shares GPS, the sender and driver see a van that glides between fixes and turns towards its heading, a short in-tab trail, a live ETA and distance to the next stop (pickup, then drop-off) and a route progress bar. The recipient's tracking page adds a five-step progress rail and a live ETA, with no pickup address or business details.
* **ETA** is `straight-line distance × 1.3 ÷ 30 km/h` ([`lib/trackingEta.ts`](lib/trackingEta.ts)). It is a planning estimate and ignores traffic; the UI says so.
* **Arrival alerts**: the recipient can opt in to a browser notification and vibration when the driver is getting close, arriving, and at the drop-off. It fires once per approach and only while the page is open. It is not SMS or email.
* **Delivery timeline and time taken**: migration `20261222100001_delivery_milestone_timestamps.sql` adds `accepted_at` and `picked_up_at`, stamped by a trigger (clients cannot write them). My loops shows when each stage happened, how long it took, a running clock while waiting or in transit, and the result against the plan. Pickup and delivery notifications (in app, email and push) now include the elapsed times. Loops finished before the migration show stages as not yet recorded.
* **Live deliveries card** (Overview): every active delivery with the driver's state ("heading to the pickup", "on the way to the drop-off", "active, on another stop first", "not sharing") and the time to drop, including pickup, loading allowance and the delivery leg, with an arrival clock time.
* **Privacy rule kept**: a sender sees the trip-level van live only while their own stop is next, so no sender can follow the van to a rival's address. Migration `20261222100002_driver_activity_in_tracking.sql` adds one flag, `driver_sharing`, so every party can be told the driver is active without revealing any position.
* **Notifications** are checked every 15 seconds while the tab is visible.

### Hackathon showcase pages

[`/dashboard/judges`](lib/judges.ts) lists the requirements with their evidence; set `VIDEO_URL` and `ARTICLE_URL` in that file when the video and article are published and those rows turn from Pending to Done with a link. [`/dashboard/about`](lib/projectInfo.ts) marks the SES/Web Push dispatcher as built but not deployed, because it needs a verified sender and its per-minute schedule would keep a free-plan database awake. The status page labels each result as a live request, a configuration check or a schedule, so nothing is shown as verified that was not.

### Registration, email codes and mobile verification

* **Sign-in and sign-up are passwordless.** Enter an email, confirm the 6-digit code the backend emails (`plugins.emailOtp` in [`amplify.jsonc`](amplify.jsonc)); the first confirmed code creates the account with a verified email. Older password accounts still sign in with "Use your password". The backend deletes an account's password when its address is first proven by an emailed code, which is why a new account cannot have both.
* **Details step** (new accounts, and any account with none saved): full name, business name, mobile number, plus optional role, business type and city, and a terms and privacy checkbox ([`/privacy`](app/privacy/page.tsx)). Stored in `account_contacts`, readable only by the owner, written only through `save_contact()`. The number is normalised to E.164 in the form and checked again by the database.
* **Mobile verification is our own mechanism**, because the Amplify backend has no phone or SMS support. The API route [`/api/phone/send`](app/api/phone/send/route.ts) texts a code to the caller's *saved* number only (it never accepts a number or returns the code). The code is stored only as a salted hash, expires after 10 minutes, allows five wrong tries, and is limited to one send per 30 s, five an hour and ten a day. `verify_phone_otp()` checks it; a verified number belongs to one account at a time.
* **Texting is off until you switch it on.** It needs the AWS account enabled for SMS (this project's account returns `SubscriptionRequiredException` for SMS, as for Translate), the app role allowed `sns:Publish` (use [`docs/runtime-role-policy.template.json`](docs/runtime-role-policy.template.json) plus that action, not `PowerUserAccess`), and the environment variable `SMS_ENABLED=true`. Until then the number is saved as unverified, the UI says so, and `/dashboard/status` shows SMS as not switched on. Set `SMS_REGION` if SNS SMS lives in another Region.
* **Welcome and sign-in emails** ([`/api/account/email`](app/api/account/email/route.ts)). After a new account saves its details it gets a thank-you email, and after each later sign-in it gets a "you signed in" notice (time and device, with a link to end sessions). The Amplify backend only sends its own sign-in code emails, so these come from the app server through Amazon SES, and the database ([`claim_account_email`](migrations/20261224110001_account_emails.sql)) decides whether one may go: the welcome once per account, notices at most one per 10 minutes, 20 a day, and never to an address the sign-in service has not verified. **They are off until you set `AUTH_MAIL_FROM`** to an SES-verified sender (and `AUTH_MAIL_REGION` if SES is not in the app's region); a new SES account is in the sandbox and can only reach verified recipients until AWS grants production access. `/dashboard/status` shows whether they are on.
* **Your data, your call.** [`/dashboard/privacy`](app/dashboard/privacy/page.tsx) (Privacy & data) offers a JSON download of your own records (`export_my_data()`, built in the database from the caller's rows only: no other business's names, numbers, notes or photos, no push secrets), a list of active sign-in sessions with end-one / end-others / end-all, and permanent account deletion by typing `DELETE`. Deletion goes through [`/api/account/delete`](app/api/account/delete/route.ts): the database function `erase_account_data()` (callable only by the server role) refuses while a loop is confirmed, cancels proposed loops (the other business is notified), deletes contact details, notifications, templates, ledger, statements and open work, and returns the photo keys; the route then deletes those S3 objects and finally the sign-in record. Finished deliveries other businesses rely on stay, without notes, photos or exact addresses (coordinates rounded to about 1 km), under a closed-account tombstone. Covered by [`tests/sql/account_erasure_export.test.sql`](tests/sql/account_erasure_export.test.sql).
* **Not built:** enforcing a verified number before using the app, and automatic expiry of old data. Phone numbers are personal data; the privacy page states the remaining gaps.

### Trust, chat, receipts, schedules, analytics, API and language

* **Ratings and trust** ([`20261226100001`](migrations/20261226100001_ratings_and_trust.sql)). After a delivery each side can rate the other once within 14 days (1 to 5 stars, up to 4 fixed tags, an optional 300-character comment). Trust is shown as **facts, never an invented score**: loops completed, an average only from 3 ratings, recurring positive tags and how many loops that business cancelled. `counterparty_trust(request)` shows the other side's facts (no name, no id) before you accept; a business can read only its own or a counterparty's summary.
* **Matched-party chat** ([`20261226100002`](migrations/20261226100002_loop_chat.sql)). Opens when both sides accept (addresses are already shared), closes 7 days after delivery, append-only, 500 characters, 30 messages an hour per sender, unread badges. Readable only by the two parties; history stays readable after it closes.
* **Delivery receipt** (`/dashboard/receipt?id=`). A printable / PDF proof of a delivered loop: stage times, total time, recorded evidence (photos, loading check) and the agreed amounts with your share of the platform fee. It states that it is not a payment confirmation or a tax invoice.
* **Recurring schedules** ([`20261226100003`](migrations/20261226100003_recurring_schedules.sql), `/dashboard/schedules`). "Post this saved route (or delivery) every Mon, Wed and Fri at 07:30 in my time zone." One occurrence per schedule per local date however often it runs, up to 10 schedules, pause/resume, Run now. The nightly Lambda posts the next 7 days first, then re-matches (**redeploy the Lambda stack to pick this up**: see "Nightly Lambda").
* **Analytics** ([`20261226100004`](migrations/20261226100004_analytics.sql), `/dashboard/analytics`). Your own outcomes, busiest corridors, weekday split, stage timing and follow-through, plus network corridors shown only when at least 3 loops **and** 3 different businesses took part.
* **API keys and webhooks** ([`20261226100005`](migrations/20261226100005_api_keys_webhooks.sql), `/dashboard/developers`, [`docs/API.md`](docs/API.md)). Read-only `/api/v1` (`me`, `loops`, `loops/{id}`, `ledger`) with per-key rate limits; keys are created in the browser, shown once and stored only as a SHA-256 hash. Webhooks are a third notification channel: signed JSON events (HMAC-SHA256 with timestamp) delivered by the notification dispatcher over https to public addresses only, with the connection pinned to the vetted address; a 410 turns the webhook off.
* **Spanish and a language switcher.** English text is the key and Spanish is looked up (`lib/i18n.ts`); anything without a translation stays English. It covers navigation, sign-in, the signed-out message, Privacy & data and the main account page titles. A test fails if any `t("…")` call lacks a Spanish entry.
### Onboarding, help and accessibility

* **Getting started checklist** (Overview, dismissible): six steps derived from your real data (simulator run, account, Fleet DNA profile, posted trip, posted delivery, closed loop), never from clicks. Guests see account steps locked.
* **Product tour**: a spotlight walkthrough that starts once on a first visit to the simulator and replays from the account menu, the command palette ("Take the product tour") or the Help center. Steps whose target is not on screen are skipped.
* **Help center** (`/dashboard/help`) and per-page help: press `?` anywhere, or use the topbar help button. [`lib/help.ts`](lib/help.ts) holds every guide, and a test fails if a dashboard page ships without one.
* **Share your impact**: copy a text summary or download a 1200×630 PNG of your ledger totals (Overview shows the labelled demo scenario). The image is drawn in the browser; nothing is uploaded.
* **Send feedback**: opens a prefilled GitHub issue for review. Nothing is stored by the app and no account or device details are added.
* **Installable app**: a web manifest, icons and a service worker that shows a small offline page when a page load fails offline. It caches only that page and the icons; API calls and signed-in pages are never cached.
* **Accessibility**: skip link and focusable `main` landmark on every page type, focus-trapped dialogs that restore focus, live regions for progress, reduced-motion and forced-colors support, and tests for the new components. This is not a formal WCAG audit.

### Advanced workspace

- **Plan before booking.** Enter local pickup windows, deadline, road distances, average speed, handling time and incremental costs. The planner includes early-arrival waiting and handling at both stops, and rejects missed windows or non-positive participant benefit. Platform contribution may break even but cannot be negative for a feasible result. Inputs are illustrative until replaced; this is not live traffic, a cargo certification or server-enforced scheduling.
- **Monitor deliveries.** Set an optional agreed deadline when posting a delivery. Operations shows the latest 200 rows visible under RLS, refreshes every 30 seconds, and marks overdue and late-completed work separately. A failed refresh reports an error and labels the previous snapshot stale. Locked driver proposals remain in My loops; Operations does not bypass address privacy or track GPS.
- **Record business evidence.** Create an experiment with a hypothesis/segment, metric/window, research stage, minimum sample and target rate. These fields are frozen by database column grants. Save aggregate counts, evidence strength, an anonymised source reference and a manual decision. Insufficient samples or evidence weaker than verified records remain inconclusive. Wilson intervals are exploratory and assume approximately independent observations; the app does not infer market fit. Latest 100 experiments are shown, private to the account, not shared with a team. Current counts/notes are editable; see workflow features for preserved revisions. Keep underlying consented records privately.
- **Book reliably.** The new migration routes interactive and nightly reservations through one transaction-locked helper, rechecks capacity/cargo/departure and prevents a second proposal replacing an existing reservation. The pilot uses a single advisory booking lock, trading throughput for simple correctness; high-volume use needs separate performance testing.
- **Retry handoffs safely.** Replaying `record_handoff` with the same request, stage and photo key returns the existing status without additional credits. Different evidence for an already recorded stage fails with `handoff_already_recorded`; null/unknown stages fail with `bad_stage`, and stage/key mismatches with `bad_photo_key`. My loops retains an uploaded key in the current tab if confirmation fails and offers a confirmation retry without another upload. Reloading the tab loses that pending retry state. Object existence/content still requires separate verification.

These features require the new, additive migration `20261215000001_operations_and_reliability.sql` on the target backend. Never edit earlier applied migrations. Deploy to preview and verify there before approving a production rollout; a web rollback does not undo the database migration.

The migration is now applied in preview. Synthetic SDK/browser checks passed research persistence/isolation, overdue operations and refresh recovery, expired departures, actual uploads, idempotent handoffs and exactly one ledger credit per participant. The [verification record](docs/VALIDATION.md#advanced-workspace-implementation) distinguishes these checks from still-unverified real-world operations. No production rollout was performed.

### Workflow features

The additional migration `20261215000002_workflow_features.sql` enables:

- **Cancellation:** either matched party can cancel before pickup; the sender can also cancel an unmatched request. A confirmation requires a reason. Cancellation is terminal, releases reserved capacity, preserves the original leg/reason/time and is safe to retry. Collected or delivered cargo cannot be cancelled. No cancellation fee or refund is processed. Exact addresses are no longer visible to the former driver after cancellation.
- **Saved routes:** the Return trips page saves an owned posted route under a unique name, then posts a new trip from its geometry/capacity/cargo snapshot with a future departure. Templates are account-private; they do not automatically change when Fleet DNA changes.
- **Operations CSV:** export only the currently filtered, loaded rows (up to 200), excluding exact addresses, handling notes and exception notes. Quoting preserves commas/newlines and neutralises spreadsheet formula prefixes. Export is disabled when the displayed snapshot has a refresh error.
- **Exception log:** on accepted/delivered Operations cards, record delay/damage/other notes and a manual resolution. Records follow request RLS; after cancellation the former driver loses access. This is not claims processing, an emergency channel or automatic status correction.
- **Validation history:** initial state and changed evidence/decision snapshots are captured atomically by a database trigger. Clients can read only their own history and cannot insert, edit or delete it. Existing experiments receive a clearly labelled baseline; earlier changes cannot be recovered. The UI loads the latest 50 revisions on demand. Current evidence remains editable; history is not proof that its source is authentic.

Deploy and validate this migration on preview before production. None of these features requires a new AWS service.

The workflow migration is now applied in preview. Local checks passed 107 unit tests, lint/types/build, all five migrations and four observed booking/cancellation races. Live SDK tests verified templates, capacity release, exception resolution and private revision history. Browser tests verified cancellation confirmation/keep controls, route-template reuse, history display, native filtered CSV download and mobile layout. See the [workflow verification record](docs/VALIDATION.md#additional-workflow-features). These are synthetic tests, not real customer or delivery evidence.

### Explainable matching, scheduling and private pilots

Migration `20261215134033_explainable_scheduling_cooperatives_and_pilot_comparisons.sql` adds four advanced capabilities:

- **Explainable matches (My loops):** one SQL evaluator supplies both booking eligibility and diagnostics. Show passed cargo/capacity/direction/detour checks, estimated pickup/delivery and aggregate rejection reasons. Reasons can overlap; only the best 10 safe matches are returned. Other private networks, exact routes and driver identities are never exposed.
- **Estimated scheduling (Return trips / Deliveries):** set average speed (5–100 km/h), optional paired pickup bounds and handling minutes at each stop. Early arrival waits for opening. Search, interactive/nightly booking and pending acceptance reject estimated missed windows/deadlines. Booking saves estimates; acceptance rechecks departure, capacity, cargo and membership. These are per-request estimates on the drawn route, not traffic-aware navigation or a jointly optimised multi-stop itinerary. Other pooled stops/waits are not included; coordinate actual scheduling before pickup.
- **Private cooperatives (Fleet DNA):** owners create networks and issue single-use, 7-day bearer invitation codes; only hashes are stored. Members can leave; owners can remove members but cannot leave themselves. New private bookings and pending acceptance require both parties to belong to the same network. Revocation does not erase mutually accepted delivery records or party access. Public posting stays the default; a selected private network is never silently replaced by public. New route templates preserve their network and speed, including when reposted.
- **Real-pilot comparisons (Problem validation):** record one immutable, sender-private observation per delivered request, using actual paid loop costs and an anonymised comparable quote/invoice reference. Invoice cost differences and quote differences remain separate; negative differences are retained. Reliability comes from recorded delivery/deadline timestamps, with missing deadlines excluded. Paid repeat share counts deliveries, not unique-customer retention. Export the latest 200 loaded observations without source notes.

No real customer results are prefilled. Records are manually supplied, not independently verified; comparing different deliveries does not prove causal savings. The original pricing/CO₂ ledger remains illustrative. Earlier applied migrations are unchanged; deploy and validate new migrations on preview before production.

Approved preview deployment `rqlydolmr0` applied the new migration and passed site/backend health checks. Synthetic SDK checks passed private-network matching, timing rejection, invitation replay prevention, capacity release, handoff retries, pilot isolation/immutability and membership revocation. Browser checks passed network creation/invitation hiding, private route/request posting, explicit window errors, real rejection explanations and private-selection recovery after a blocked refresh. Pilot empty states and mobile/desktop layouts passed; recording/exporting a populated pilot through the browser remains unverified. Existing browser caches may require a page reload to show the new UI. Production is untouched and synthetic records remain.

### Pooled delivery reliability upgrade

Additive migration `20261215150907_pooled_cargo_delivery_plans_and_verified_handoffs.sql` extends the account workflow:

- **Whole-route admission:** account for every reserved pickup/drop-off on the fixed directional route, off-route travel, handling and pickup waiting. Reject a new reservation if it breaks another load's timing. Maximum 20 deliveries per trip; this is a conservative planning model, not live routing or traffic. First pickup closes new reservations. Resolve pending proposals before the strict loading check.
- **Separate compartments and manifest (Return trips):** declare van volume and physically separate ambient/chilled bays with kg/m³ limits. Booking atomically selects a compatible bay; unknown volume cannot fit a configured bay or volume-limited van. Driver-only manifests show zones, loads, assignments and planned stops, never unaccepted exact addresses. New route snapshots preserve bay definitions and volume. Declarations do not certify separation, refrigeration or cargo safety.
- **Reusable delivery plans (Deliveries):** save private, immutable location/cargo/network/strict-workflow snapshots. Each reuse requires explicit confirmation and future pickup/deadline bounds. Same-tab retries with unchanged values reuse a posting key; changed values or successful new submissions get a fresh key. Private membership is checked; templates never silently post publicly.
- **Verified uploaded objects (My loops):** an authenticated accepted party uploads, then `PUT /api/handoff` checks the exact S3 object's MIME, nonempty size (maximum 10 MiB) and ETag. A server IAM client attests metadata through the narrowly granted `attest_handoff` RPC; caller-authenticated recording still checks the party and workflow. Clients cannot write attestations. Verification is at confirmation time, not image-byte authenticity, permanent object immutability or proof of physical condition.
- **Loading and recipient confirmation:** new UI requests default to required photo verification, driver loading checklist and recipient code; flags are opt-in and existing requests retain false defaults. Recipient-code workflows always require verified photos. The sender privately shares a 12-hex-character code with the recipient; only its hash is stored privately. Only the matched driver submits it after delivery evidence. Five wrong attempts persist and lock confirmation; sender replacement resets the challenge. A replacement invalidates the old code. Code-required evidence does **not** mean delivered or credit ledgers until correct confirmation; successful retries credit each party once. Code possession is not identity verification.

Approved preview deployment `3eni2u55s1` applied the seventh migration (six skipped) and returned site/backend HTTP 200. Synthetic SDK checks passed actual S3 `HeadObject`, server IAM attestation, missing-object/access rejection, loading gates, evidence-before-credit, persisted five-attempt recipient lockout/replacement, exactly-once credits, protected pooled deadlines, separate-bay conflicts and private delivery-plan retries. No IAM permission or resource was changed; production remains untouched. Unit coverage includes the handoff API and mocked S3 helper, but does not measure UI or SQL coverage.

Local verification passed 145 unit tests, lint, typecheck and production build; all seven migrations and SQL assertions passed, including the exact 20-delivery limit, separate-bay conflicts, private plan replay and recipient lockout/replacement. Six synchronized booking races observed actual contention and passed, including compartment volume and booking-versus-departure protection. Configured coverage: 93.06% statements, 94.02% branches, 85.09% functions and 93.76% lines. The changed handoff API and pure/storage validation helpers each reached 100% in all four metrics; this is not whole-repository coverage.

Browser checks passed private route posting with volume, two-bay setup/manifest, bay-preserving route reuse, selected strict defaults, keyboard delivery posting, private plan saving/reuse, explicit invalid-future-window errors, one new request per successful posting, and 390px dark-theme layouts/persistence. Loading/code entry and populated reserved manifests were verified through SDK/SQL, not end-to-end browser forms. Browser lost-response fault-injection attempts were inconclusive; no UI retry-recovery pass is claimed. The synthetic browser account was signed out. Labelled synthetic accounts, records and images remain in preview; existing AWS usage can incur charges.

### Optional live GPS tracking (My loops)

The eighth additive migration `20261215163411_private_foreground_live_delivery_tracking.sql` enables foreground browser GPS for **mutually accepted deliveries**:

- The matched driver checks consent, then selects **Start sharing** and grants browser location permission. The sender is read-only. This panel shares per delivery; the [Run sheet](#driver-run-sheet-trip-gps-tracking-links-previews-and-instant-matching) shares once for a whole trip.
- Only that request's accepted sender and matched driver can read its last position. There is no history, and no public link unless the sender explicitly creates a revocable one (see below). A private, rotating session nonce prevents late updates or old-tab cleanup from reviving/revoking newer sharing.
- A built-in coordinate overview shows the driver, pickup and drop-off without a third-party map dependency or location transfer. It is not a street map or navigation. Accuracy is device-reported; GPS is not authenticated physical proof and changes no booking, handoff or ledger rules.
- Device updates are sent at most once per 10 seconds, with no concurrent writes; the server enforces a five-second minimum, coordinate/accuracy bounds, fresh device timestamps and session expiry. Viewers poll every 10 seconds while the card is mounted. A fix is stale at 60 seconds and expires from reads at five minutes without updates. Network/GPS errors are explicit; failed reads hide cached map positions.
- **Stop sharing** clears device collection and revokes the request's current session, including another tab's session. Hiding/leaving/unmounting stops this tab's watch and attempts nonce-scoped revocation; resuming requires another explicit Start. Delivery/cancellation deletes server consent and GPS atomically, independent of browser cleanup. A viewer may retain a previously received position; browser-close/network-loss revocation is best effort and expiry remains the fallback.
- Only the last point is stored. Stop and terminal transitions delete it immediately; otherwise expired rows can remain at rest until a new Start/Stop for that request or the existing service-role `refresh_ledger_rollups` RPC purges them. No scheduler is created; scheduled cleanup depends on deploying the existing nightly job.

HTTPS, browser location permission and a visible active page are required. Reliable locked-phone/background tracking needs a native mobile app. This does not provide live traffic ETAs, geofencing, route history or safety certification. Polling and GPS writes use the existing backend and can increase metered usage; no new AWS resources or map-provider keys are required.

Approved preview deployment `1bel6fwcdm` applied the eighth migration (seven skipped); site/backend health returned HTTP 200. Synthetic SDK checks passed driver-only publishing, accepted/pooled-sender privacy, input/rate rejection, last-point overwrite, stop/restart nonce protection and concurrent publish-versus-stop/cancellation outcomes. Legacy synthetic handoff completion removed GPS and blocked restart; this used labelled placeholder evidence keys, not real images or a shipment. All synthetic SDK accounts were signed out.

Local verification passed 168 unit tests, lint, typecheck, build, eight migrations/SQL assertions and six existing booking races. Both the new tracking helper and React component exceed 80% in all four configured coverage metrics. Real-device GPS and end-to-end browser tracking remain unverified; the integrated browser was hidden, so no GPS collection was attempted. Synthetic preview records remain; production and AWS permissions/resources are unchanged. See the [tracking verification record](docs/VALIDATION.md#optional-live-gps-tracking).

### Driver run-sheet, trip GPS, tracking links, previews and instant matching

Four additive migrations (`20261216100001`–`20261216100004`) add:

- **Run sheet (`/dashboard/run-sheet`):** `driver_run_sheet(leg)` lists the trip's stops in the same fixed route order the booking planner uses. Mutually accepted stops include exact coordinates, handling notes, loading-checklist/recipient-code state and a `geo:` "Open in maps" link (no map vendor is contacted); proposed stops stay zone-only and locked. The next stop, loading checklist, evidence photo and recipient-code entry are on one mobile page. Order is guidance, not enforced: the database still enforces pickup before delivery.
- **Trip-level GPS:** one consented foreground share per trip (`start_trip_tracking` / `publish_trip_location` / `stop_trip_tracking`), with the same rate limits, nonce, five-minute expiry and no history as per-delivery sharing. A sender sees the van only while **their own** stop is the trip's next stop, so no sender can follow the van through other senders' addresses (it may still be near the stop it just left). Sharing ends on the server when the last accepted load finishes or the trip closes. The positions live in a private schema and are readable only through these functions.
- **Shareable tracking link (`/track/[token]`):** the sender creates a 72-hour, revocable link for an accepted delivery. Only a SHA-256 hash of the 256-bit token is stored; unknown, malformed, expired and revoked tokens are indistinguishable. The public view returns status, zones, estimates and the van position (only while this delivery's stop is the next one), never business names, notes, weight or pickup coordinates. Optionally the sender embeds a fresh recipient code in the URL **fragment**, so the code is never sent to any server and is shown only on the recipient's device. The page is `no-store`, `noindex` and sends no Referer. Anyone holding the link can see this limited view, so share it only with the recipient.
- **Inline proof photos (`GET /api/handoff`):** the sender and matched driver can open a recorded pickup/delivery photo through a 60-second presigned link. The object key comes from the database (never the client), is re-checked against the request and stage, and the served content type is forced from the key's image extension. CSP `img-src` allows only the configured bucket.
- **Live feasibility preview and corridor radar:** `preview_request_feasibility` and `corridor_radar_preview/for_leg` call the exact booking evaluator on a hypothetical row inside a sub-transaction that is always rolled back, so previews cannot disagree with real bookings and persist nothing. The preview shows the safe-match count, whole-dollar modelled prices and rejection reasons, and the radar shows waiting deliveries as zone labels, weights and whole-dollar earnings. Because these accept caller-chosen geometry, they omit exact distances, route-dependent timings and per-request precision, and each user is limited to 60 previews per 10 minutes in the database; a determined authenticated user could still probe coarse feasibility, so keep it behind sign-in and add edge limits before opening it up. Each preview consumes database work (and short-lived dead rows), so the UI debounces them.
- **Instant matching and notification outbox:** deliveries and trips can opt in (`instant_match`, off in the database by default; on by default for deliveries in the form and off for trips, so a driver can still add separate bays before any load is attached). A new opted-in request is proposed to the best safe trip at insert time, and a newly posted opted-in trip is offered waiting opted-in requests, using the same reservation function as manual and nightly matching, so nothing is accepted for anyone and no address unlocks before both businesses accept. Matching failures never block the insert. State changes write rows to `public.notifications` in the same transaction (proposed, accepted, confirmed, pickup, delivered, cancelled; payloads are zone labels and weights only). The app shows them in a bell inbox that polls while the tab is visible. `claim_notifications` / `ack_notifications` (service role only, `skip locked`) remain a low-level seam; the [notification dispatcher](#notification-dispatcher-email-and-web-push) is the supported way to deliver by email and browser push. The nightly job also purges expired trip sessions, old links and old notifications.

Limits: trip and position data remain best-effort browser GPS (HTTPS, visible page); there is no traffic-aware ETA, no background tracking and no account-level link audit. The in-memory rate limiter is per server instance. The pilot still serializes bookings through one advisory lock, so instant matching adds work under that lock.
### Commercial model: platform fee, ROI calculator and B2B statements

Migration `20261217100001_platform_fees_and_statements.sql` adds a way to charge for the value BackhaulLoop creates, and to reconcile it:

- **Success fee on the savings, not the price.** For each loop, the savings created are the courier benchmark minus the driver's extra cost (the same surplus matching already splits 50/50). The fee is a percentage of that surplus (default 15%, capped at 30%) and is **split between sender and driver** (default 50/50). Because the cap is below the 50% each side keeps, a loop that creates value always leaves both businesses better off, whatever the schedule or split.
- **Public, versioned schedule.** `fee_schedules` is readable by anyone (`current_fee_schedule()`); only the service role can add one (`set_fee_schedule`). The fee is **quoted when both businesses accept**, using the schedule in force at that moment, so a later change never alters a loop already agreed. It becomes **earned** on delivery and **void** if the loop is cancelled. Loops accepted before this migration are grandfathered and carry no fee. Fee records are written only by a trigger; businesses can read their own and cannot edit them.
- **Interactive ROI calculator (`/dashboard/roi`, no login).** Sliders for network size, delivery and trip volumes, distances, match rate, fee rate/split and platform costs. It uses the same price split as matching and the same fee arithmetic as the database, and shows per-loop economics, each business's monthly net benefit, platform revenue, profit, take rate, break-even loops, and sensitivity to match rate and fee rate. It is an illustrative model, not a forecast: the match rate in particular must come from pilots.
- **Statements (`/dashboard/statements`).** A monthly statement lists every delivered loop a business took part in (as sender and/or driver): agreed price, its share of the platform fee, what it pays or receives, and the net benefit versus the courier benchmark or its extra cost. **Issuing** freezes it as a numbered (`BHL-YYYYMM-XXXXXX-R1`), SHA-256-stamped, immutable record; issuing again with no changes returns the same one, and a later delivery in the same month creates a new revision. Export as CSV (spreadsheet formulas neutralised) or print / save as PDF. The counterparty is deliberately not named, preserving blind privacy.
- **Where fees appear.** Match cards and incoming proposals show a modelled fee estimate; accepted, delivered and cancelled loops show the exact record in My loops.

What this is **not**: the app does not collect or hold any money. Businesses settle the agreed price with each other, and platform fees are accrued records for reconciliation, not an invoice or payment request. Statements are not tax invoices and calculate no VAT or sales tax. The default 15% / 50% schedule and every price in the calculator are illustrative until validated with real customers; a schedule that is too high will cut adoption, and one that is too low will not cover costs, which the calculator is meant to help you explore.
### Notification dispatcher (email and Web Push)

Migration `20261217200001_notification_channels_and_dispatch.sql` and the [`functions/notification-dispatcher`](functions/notification-dispatcher) Lambda deliver the notification outbox beyond the in-app bell:

- **Channels (`/dashboard/notifications`).** A business adds an email address and/or turns on browser notifications for a device, and can pause, resume or remove any channel (maximum five). **Email must be confirmed from the inbox:** the dispatcher emails a single-use, 24-hour link (only a hash is stored) that the signed-in owner opens, so nobody can enrol another person's address. **Web Push** subscriptions are created by the user's own browser (VAPID), so they are active at once. Push keys are not readable by clients.
- **What is sent.** The same payload the bell shows: zone labels, weights and event text, never exact addresses or handling notes. Email carries a link back to the app; push shows a short title and text, and a click always opens My loops (the destination is fixed in [`public/sw.js`](public/sw.js), not taken from the payload).
- **Reliable, idempotent delivery.** The Lambda runs every minute. `claim_notification_batch` (service role, `skip locked`, so overlapping runs are safe) returns each notification with its verified channels; `record_notification_delivery` stores one row per channel, so a retry never re-sends on a channel that already succeeded. Transient failures are retried up to five attempts. A push service answering 404/410 retires that subscription (`endpoint_gone`) and the user is told to re-enable it. A notification for a user with no channel is closed as inbox-only, so enabling a channel later never replays old messages. Failed verification emails are retried, then the channel is disabled after three attempts.
- **Send a test.** `request_test_notification` (one per minute) puts a test message in your inbox and delivers it on every active channel, so the whole path can be verified end to end.
- **Privacy in operation.** Logs carry counts only, never addresses, endpoints, tokens or message text. The Lambda reaches the database as `service_role` through its own IAM role (the same pattern as the nightly job) and may execute only the dispatcher functions. Nightly cleanup removes stale unsent verifications.

Deploying it (needs an AWS account with SES out of sandbox, or recipients verified while in the SES sandbox):

```bash
npx web-push generate-vapid-keys        # public + private VAPID pair; the public one also builds into the app
# 1. Verify the sender address (or domain) in Amazon SES for the same Region.
# 2. Build and deploy the app with VAPID_PUBLIC_KEY set so the browser can subscribe.
# 3. Deploy the function (after `aws amplifygen3 deploy`, which applies the migration):
cd functions/notification-dispatcher && npm install && cd ..
sam deploy --template-file template.yaml --stack-name backhaulloop-functions-preview --resolve-s3 --capabilities CAPABILITY_IAM \
  --parameter-overrides BackendUrl=<BackendUrl> BranchArn=<BranchArn> AppUrl=https://<your-app-url> \
  SesFromAddress=alerts@<verified-domain> VapidPublicKey=<public> VapidPrivateKey=<private> VapidSubject=mailto:you@<domain>
aws lambda invoke --function-name <DispatcherFunctionName> --cli-binary-format raw-in-base64-out --payload '{}' out.json && cat out.json
```

Honest limits: delivery is near-real-time (up to about a minute), not instant. The VAPID private key is a plain Lambda environment variable here; move it to Secrets Manager before production. Email bounces and complaints are not processed (add SES event handling before sending at scale). Browser push needs HTTPS and a supporting browser; iOS requires the app to be added to the home screen. The default SES sandbox only delivers to verified addresses. Nothing here has been run against real SES or a real push service in this repository: the dispatcher logic, message text, SQL and UI are covered by tests with mocked senders.
### AI Cargo & Handoff Photo Copilot (advisory)

Migration `20261217300001_ai_photo_checks.sql`, [`app/api/ai-cargo`](app/api/ai-cargo/route.ts) and Amazon Bedrock (Converse API) add two opt-in helpers. Both are **off until `AI_MODEL_ID` is set**; the app works unchanged without them.

- **Cargo copilot (post a delivery).** The business describes its goods in free text and gets suggested values for the eight cargo traits plus a handling note, shown for review. Nothing changes until the user presses "Use these traits". The model reply is parsed strictly (eight numbers clamped to 0-1, short bounded text), and the description is wrapped as data so instructions inside it are not followed. **Guardrails only raise** traits (for example "chilled", "fragile", "nut-free" in the text force the matching trait up); the AI can never lower a safety requirement. With AI off or failing, offline keyword rules give the same shape of answer.
- **Photo check (on a recorded handoff photo).** A party presses "Check this photo with AI". The route verifies the caller through `ai_photo_context` (parties only), downloads the one recorded photo (max 3.5 MB), and asks the model for a fixed-shape verdict: goods visible, matches declared, packaging, image quality, people or personal data visible, concerns. The verdict is stored once per photo (`ai_photo_checks`, visible to both parties, kept 90 days), written only through the server IAM role. Capped at 30 checks per business per 24 hours.
- **Privacy.** Text and photos go only to Bedrock in the app's own AWS account, and only after an explicit click. Addresses, counterparty names and contact details are never sent; the cargo prompt carries only the description you typed, and the photo prompt only the declared weight and handling note (the same text both parties already see). Verdicts flag visible faces or personal data so people can retake the photo.
- **Advisory only.** It never affects matching decisions, handoff attestation, delivery status, the ledger, fees or payment. It is not an inspection and cannot certify temperature or condition.

To enable: grant Bedrock model access in your account, give the app server role `bedrock:InvokeModel`, then set `AI_MODEL_ID` (and optionally `AI_REGION`). The model ID is intentionally not hard-coded. Honest limits: everything here is tested with a mocked model and mocked storage; no real Bedrock call has been made from this repository, so verdict quality on real photos is unmeasured. Limits are per server instance for the request rate and per business in the database for the daily cap.
## Design system

A single hand-built system, no UI framework, dark-first: charcoal `#24262A` canvas, near-black surfaces, violet `#A855F7` accents, and semantic success/warning/error/info colours. [`app/styles/`](app/styles) holds the tokens (an 8px spacing scale, a type scale of display 48-64 / page 28-36 / section 20-24 / card 16-18 / body 14-16 / supporting 12-13, flat colours instead of gradients, no glass blur), base, components, app-shell, landing and canvas styles. A light variant is one click away, persisted and applied before paint so it never flashes. [`components/ui/`](components/ui) has the primitives (`Button` with loading state, `Badge`, `Skeleton`, `EmptyState`, `Reveal`), [`components/charts/`](components/charts) has dependency-free SVG charts built on tested math ([`lib/chartMath.ts`](lib/chartMath.ts)), and [`components/shell/`](components/shell) has the collapsible sidebar (persisted, tooltips when collapsed, a drawer on mobile). Icons are [Lucide](https://lucide.dev); the font is Geist, self-hosted via the `geist` package, so the build needs no network fetch for fonts. Motion respects `prefers-reduced-motion`.

## Interactions

Animation uses [Framer Motion](https://motion.dev) (`framer-motion` 15, React 19 compatible); everything below is wired to real behaviour.

| Feature | Where | Notes |
|---|---|---|
| **Route canvas** | `/dashboard/studio`, and the Return trips / Deliveries forms | Design-tool style editor ([`components/canvas`](components/canvas)): pen, select and hand tools; drag points; grab a line to insert a point; undo/redo; snap to grid; Ctrl + scroll or pinch to zoom around the cursor; drag, Space + drag or arrows to pan; scale bar and coordinates. Keyboard-operable (Enter places a point, arrows nudge it). The route is validated by the same 100 m minimum the database enforces |
| **Corridor check** | `/dashboard/studio` | Draw a route, drop pins and move the detour slider to see, live, whether the corridor and no-backtracking rules would match them |
| **Command palette** | `Ctrl/⌘ + K` anywhere, or the search button | Fuzzy search over pages, actions (run match, theme, sidebar, copy link, sign out) and the demo loops; arrow keys + Enter; focus is trapped and restored |
| **Toasts** | Every save, post, accept, export, copy and error | Auto-dismiss with a progress bar that pauses on hover, an action slot, de-duplicated, capped at 4 |
| **Interactive metric selector** | `/dashboard` | Select savings, empty km, CO₂ or pooled loops to change the cumulative area chart |
| **Loops table** | `/dashboard` | Search, zone filter, sort (chips and column headers, with `aria-sort`), minimum-saving slider, Reset, row-click detail modal, **CSV export of the current filter** |
| **Deep links** | `/dashboard/simulator?run=1&loop=<id>` | Opens the simulator, runs the match and focuses a loop; used by the palette and the dashboard modal |
| **Modal / dropdown** | Account menu, sign-out confirmation, loop details | Spring enter/exit, Escape, scroll lock, roving focus; the menu is a proper ARIA `menu` |
| **Navigation** | Sidebar, mobile drawer, bottom tab bar, landing menu | Sliding active pill, collapsible desktop sidebar (persisted), swipe-to-close drawer |
| **Page transitions** | `app/dashboard/template.tsx` | Enter animation plus a top progress bar during navigation |
| **Skeletons** | Simulator and account pages | Shown while data loads, so layout never jumps |

The filter, sort and fuzzy-match logic is pure and unit-tested ([`lib/fuzzy.ts`](lib/fuzzy.ts), [`lib/loopTable.ts`](lib/loopTable.ts)). While a modal, palette or drawer is open the page's `backdrop-filter` blurs are suspended (`html[data-layer]`), which keeps overlays smooth on modest GPUs.

## Architecture

```
Browser ── Next.js on AWS Amplify ──┬─ @aws-amplifygen3/backend-client-js ─► Better Auth ─► PostgREST ─► PostgreSQL 17
                                    │                                                     (PostGIS · pgvector · RLS)
                                    ├─ /api/translate ─► Amazon Translate   (offline fallback)
                                    ├─ /api/handoff   ─► presigned PUT ─► Amazon S3   (access decided by RLS)
                                    └─ /api/simulate  ─► matching engine (pure TypeScript, unit-tested)

EventBridge Scheduler (02:00 UTC) ─► AWS Lambda `nightly-rematch` ─► same PostgreSQL, as service_role (IAM-signed)
                                       ├─ rematch_open_requests()   retire departed legs, propose safe loops
                                       └─ refresh_ledger_rollups()  CO₂ / savings rollups per business and per neighbourhood
```

* **One ACID database** runs the geometry, the vector ranking and the privacy policy. All matching logic lives in SQL (`private.candidate_legs`) and every public function re-checks `auth.uid()`.
* **`lib/matcher.ts`** mirrors the basic geometric/cargo matching core for the zero-login simulator and is covered by unit tests. Account SQL additionally enforces pooled schedules, compartments, private networks and strict handoffs; those are not simulated. The SQL is covered by its own tests (below).
* Clients can **never forge** a match, a handshake state or a ledger row: those columns have no write grants, and changes go through `security definer` functions (`propose_loop`, `accept_loop`, `record_handoff`).
* The **nightly Lambda** reuses that same SQL rule set, so an overnight proposal is exactly as safe as one made by hand, and it still needs both businesses to accept before any address unlocks. Its two functions are executable by `service_role` only.

Schema: [`migrations/`](migrations) · details: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)

## Run it locally

Prerequisites: Node.js 24+, Docker (or Finch), AWS CLI v2 with the `amplifygen3` subcommand.

```bash
npm ci
npm run dev            # the zero-login simulator works with no backend at all
```

With the Amplify local backend (Better Auth + Postgres):

```bash
aws amplifygen3 local run     # starts the backend and applies migrations
npm run dev:local             # next dev wired to that backend (see note below)
npm run smoke:local           # real sign-up/sign-in + RLS checks against the local backend
```

### Local vs deployed

Amplify's **local backend image does not include PostGIS**. Migration `…0001_profiles_and_ledger.sql` is extension-free and applies locally; `…0002_geo_cargo_core.sql` needs PostGIS and is applied when you deploy. So locally, `local run` reports `migration_failed` on file 2 and stops before starting the dev server. That is expected: the backend keeps running, and `npm run dev:local` starts the app against it. **Keep it on port 3000** (the default): the local backend only trusts that dev-server origin, so another port fails with a CORS error. Sign-up, Fleet DNA and the zero-login simulator work locally; posting routes/requests and matching need a deployed (`preview`) backend.

## Tests

| Command | What it checks |
|---|---|
| `npm test` | 114 unit tests: geometry, directional corridors, cargo safety, pricing, matcher, privacy rules, validation, chart math, fuzzy search, table filtering/sorting, canvas view maths, nightly error handling, feasibility timing/economics, operational exceptions, evidence uncertainty, terminal cancellation, CSV escaping/formula protection and recorded pilot comparison metrics |
| `npm run test:coverage` | enforces ≥80% aggregate statements, branches, functions and lines for the configured library scope (the matching engine is ~97% statements) |
| `npm run smoke:preview` | synthetic end-to-end test against a **deployed** preview (needs `APP_URL`, `BACKEND_URL`, `PUBLISHABLE_KEY` from `aws amplifygen3 backend info --env preview`): signs up labelled SYNTHETIC businesses, then exercises instant matching, the blind handshake, run-sheet and trip GPS, tracking links, S3 uploads and size binding, inline photos, recipient-code delivery, ledger credits, notifications and rival-access denials. Leaves labelled synthetic records in that environment |
| `npm run test:sql` | applies the **real migrations** to a uniquely named throwaway Postgres 17 with PostGIS + pgvector (Docker; the first run builds a local `bhl-sql-test:pg17` image from [`scripts/sql-test.Dockerfile`](scripts/sql-test.Dockerfile), later runs reuse it), also covers the run-sheet, trip GPS, tracking links, preview/radar throttling, instant matching, notification outbox, platform fees, fee schedules and immutable statements, checks capacity/cargo/direction/departure, handshake/RLS/ledger, handoff retries, cancellation/pickup protection, saved routes, shared exceptions, private research/history, estimated scheduling/revalidation, cooperative isolation/invitations/revocation, immutable pilot observations and nightly jobs, then observes lock contention for capacity, same-request, cancellation/reuse and interactive-vs-nightly booking races |
| `npm run smoke:local` | against `aws amplifygen3 local run`: real Better Auth + owner-only RLS |
| `npm run lint` · `npm run typecheck` · `npm run build` | static checks and production build |

Coverage currently includes `lib/**/*.ts`, excluding types and the backend, S3 and Translate service helpers. It is not repository-wide or changed-file coverage: React components, API routes and SQL need their own validation, and browser behavior is not covered by the unit coverage gate. CI runs the same coverage command and fails if any aggregate threshold falls below 80%.

## Deploy to AWS Amplify (free Basic plan)

```bash
aws login
aws amplifygen3 deploy                 # → preview environment (applies migrations, creates the backend)
aws amplifygen3 deploy --env production
```

Then connect the extras:

1. **S3 for crate photos.** Create a private bucket in the same account and Region, then
   `aws amplifygen3 integration connect s3 --name photos --id <bucket> --env production`
   (sets `BUCKET_NAME` / `BUCKET_REGION`). Browser uploads need CORS on the bucket allowing `PUT` from your app origin: see [`docs/s3-cors.json`](docs/s3-cors.json).
2. **Amazon Translate.** First check the account can use it: `aws translate translate-text --text ok --source-language-code en --target-language-code es`. On this project's account that returns `SubscriptionRequiredException` (the same for Comprehend), which means the AWS account is not yet enabled for these AI services; no IAM change fixes that, and the app keeps using the offline phrasebook. `/dashboard/status` shows the exact error class. Once the account is enabled, give the app the narrowest permission: create a role with the trust policy Amplify's own role uses and [`docs/runtime-role-policy.template.json`](docs/runtime-role-policy.template.json), then `aws amplifygen3 env edit --env production --role-arn <role> --role-permissions-mode full`. Avoid `full` on the default role, which carries `PowerUserAccess`. Verify a role with `aws iam simulate-principal-policy` before switching, and revert with `--role-permissions-mode scoped` plus the original role ARN.
3. **Keep the backend awake.** On the Basic plan Amplify **pauses a backend after 7 idle days, and a request does not resume it** (`aws amplifygen3 backend resume`). [`keepalive.yml`](.github/workflows/keepalive.yml) hits `/api/health` (which queries the database) every 3 days: set the repository variable `LIVE_URL`.

`amplify.jsonc` enables email + password explicitly. An `auth` block that sets anything replaces the defaults, so omitting `emailAndPassword` would make sign-up fail with `EMAIL_PASSWORD_SIGN_UP_DISABLED`.

### Nightly Lambda

[`functions/nightly-rematch`](functions/nightly-rematch) runs every night at 02:00 UTC (EventBridge Scheduler) and calls the two service-role-only SQL functions. `sam deploy` creates only the nightly function by default. The per-minute notification dispatcher in the same template is created only when you pass `AppUrl=<https URL>`, so an unconfigured deploy never wakes the database every minute. Deploy it **after** the app, because `aws amplifygen3 deploy` is what applies the migration that creates those functions. It needs the [AWS SAM CLI](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html).

```bash
aws amplifygen3 backend info --env production --output json     # note BackendUrl and BranchArn
cd functions/nightly-rematch && npm install && cd ..
sam deploy --template-file template.yaml --stack-name backhaulloop-functions-production \
  --resolve-s3 --capabilities CAPABILITY_IAM --no-confirm-changeset --no-fail-on-empty-changeset \
  --parameter-overrides BackendUrl=<BackendUrl> BranchArn=<BranchArn>

# run it once without waiting for the schedule, then read its log
aws lambda invoke --function-name <FunctionName> --cli-binary-format raw-in-base64-out --payload '{}' out.json && cat out.json
aws logs tail /aws/lambda/<FunctionName> --since 1h --format short
```

Repeat with `--env preview` and a `-preview` stack name for the preview environment. The function has no public URL, and its role may only `amplifygen3:Connect` to that one backend branch.

## Security and privacy controls

- **Browser hardening:** every page sends a Content-Security-Policy (no framing, no plugins, connections only to the app, configured Amplify backend and configured S3 bucket), HSTS, `nosniff`, a strict referrer policy and a Permissions-Policy limiting geolocation/camera to this origin ([`lib/securityHeaders.ts`](lib/securityHeaders.ts)). `script-src` keeps `'unsafe-inline'` for Next.js bootstrap and the pre-paint theme script; moving to nonces would require fully dynamic rendering. `/api/*` responses are `no-store`.
- **Handling-note privacy:** `/api/translate` sends text to Amazon Translate only when the bearer token is accepted by the backend. Anonymous callers (including the zero-login simulator) get the offline phrasebook and nothing leaves the app. It is rate limited and capped at 4 KiB.
- **Abuse limits:** `/api/translate` (30/min) and `/api/handoff` (60/min) are limited per client IP in memory. JSON bodies are streamed with byte caps. This is per server instance, so add an edge/WAF rate rule for hard limits.
- **Photo uploads:** each five-minute presigned URL is bound to the exact content type and client-declared size (1 byte–10 MiB); S3 metadata is checked again before database attestation. This limits stored object size, but does not inspect image bytes or make uploads immutable.
- **AI helpers:** only the cargo description or one recorded photo goes to Bedrock in the same AWS account, after an explicit click and a party check; replies are schema-validated, guardrails can only raise safety traits, results are advisory, and verdicts are written only by the server role and expire after 90 days.
- **Data access:** all tables have RLS, exact addresses stay hidden until both sides accept, and the server acts as the caller (never `service_role`) except for the narrowly granted photo attestation.
- **Supply chain:** CI runs `npm audit --omit=dev --audit-level=high` with read-only workflow permissions. `.env*`, `.secrets/` and `amplify.local.json` are git-ignored; keep the S3 bucket private and restrict CORS to your app origin ([`docs/s3-cors.json`](docs/s3-cors.json)).

Known gaps: rate limits are process-local, not a global quota; add edge/WAF controls. S3 content-type is metadata and does not prove that the bytes are an image. There is no account-deletion or data-export flow, and live GPS/handling notes/photos have no automatic retention policy. Define these before onboarding real customers.

## Cost

| Service | Cost |
|---|---|
| AWS Amplify Basic plan (hosting + PostgreSQL + Better Auth + data API) | **$0 / month** within 5 vCPU-hours, 400 GB-hours, 100 BCU-hours, 1 GB database, 100 GB transfer, 1M requests |
| AWS Lambda + EventBridge Scheduler (nightly job) | one 256 MB run a night is far inside the Lambda free tier; Scheduler's free tier covers 14M invocations/month |
| Amazon S3 (crate photos) | AWS free tier (5 GB, first 12 months) then cents; **not covered by the Amplify plan** |
| Amazon Translate | AWS free tier (2M characters/month, first 12 months); **not covered by the Amplify plan** |
| Amazon CloudWatch Logs | free tier 5 GB; billed separately beyond it |
| Third-party LLM or map APIs | none |

Amplify Pro is $20/month if traffic outgrows Basic. Check the [Amplify pricing page](https://aws.amazon.com/amplify/pricing/) for current figures.

## Hackathon proof

The Agent Toolkit proof (installing and using the `aws-amplify` skill) lives in [`proof/`](proof): see [`proof/README.md`](proof/README.md). The submission checklist is in [`docs/SUBMISSION.md`](docs/SUBMISSION.md).

## Repository layout

```
app/            Next.js routes: landing, /dashboard/*, /account, /api/*; styles/ holds the design system
components/     shell (sidebar, theme), ui primitives, charts, dashboard pages, simulator, account flows
lib/            matching engine, geometry, cargo safety, pricing, privacy rules, chart math, AWS helpers
migrations/     SQL migrations applied by Amplify (PostGIS, pgvector, RLS, nightly jobs)
functions/      AWS Lambda (SAM template + nightly-rematch)
tests/          Vitest unit tests + SQL behaviour tests
scripts/        SQL test runner, local-backend helpers
docs/           architecture, submission kit, article draft, demo script
proof/          Agent Toolkit evidence
```
