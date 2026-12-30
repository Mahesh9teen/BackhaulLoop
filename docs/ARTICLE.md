# BackhaulLoop: filling every empty return trip on AWS Amplify

*Built for the AWS Builder Center "Amplify Your Ideas" hackathon · tag `#commercial-potential`.*

## 1. Overview of the build

BackhaulLoop matches an empty delivery van's drive home with another small business's waiting delivery along the exact same road. It is a Next.js app on the new AWS Amplify. The Amplify backend gives me managed Better Auth, PostgreSQL 17 and a PostgREST-compatible data API. Around that sit Amazon S3 (crate-condition photos), Amazon Translate (handling notes for drivers who read a different language; my AWS account is not yet enabled for it, so the app honestly falls back to a built-in phrasebook and the Reliability page says so) and an AWS Lambda that runs every night (deployed to production and invoked once; with an empty production database it correctly reported zero proposals): it first posts any recurring schedules that are due, then proposes safe loops for deliveries still waiting, and finally rebuilds the CO₂ and savings rollups.

You can try it without an account at https://backhaulloop.amplify.app: five pre-seeded neighbourhood businesses (a farm, a bakery, a florist, a roaster and a creamery) start with red dashed empty return legs. One click on *Run Cooperative Match* turns them into green pooled loops and shows the money saved, the empty kilometres put to work and the CO₂ avoided. In the seeded scenario that is four loops, $32.61 saved, 16.5 km and 3.6 kg of CO₂ (illustrative pricing assumptions, listed in the repo). Real accounts let producers draw a return route, post a delivery, accept a loop and upload photos. Sign-in is passwordless: the backend emails a 6-digit code, and new accounts add a name, business and mobile number (the number's own code is texted once SMS is switched on). Once a loop is confirmed, both sides get notifications with the time each stage took, and the sender can follow the van live, but only while their own stop is next, so the privacy rule still holds. A shopkeeper can also download all their data, see and end their sign-in sessions, or delete their account from one page; deleting cancels proposed loops, removes personal data and photos, and anonymises finished deliveries other businesses depend on. A built-in help center, with a guide for every page, community guidelines, an FAQ and a glossary, is one keypress away: press `?` on any page. First-time visitors get a short spotlight tour and a getting-started checklist that tracks their real progress, and the app can be installed and shows an offline page if the connection drops.

Beyond the core loop, I added the pieces a real small business would ask for next. After a delivery, each side can **rate** the other, and a driver's record (loops completed, loops cancelled, and an average rating once there are three ratings) is shown to senders without revealing who the driver is. The two matched businesses can **chat** about a loop (rivals can neither read nor post). A **printable receipt** is available for every delivered loop. A driver can turn a posted trip into a **recurring schedule** that the nightly Lambda posts each day. An **analytics** page shows a business's own savings and the busiest corridors, and hides corridors with too few businesses to stay anonymous. For integrations there is a **read-only API** with hashed API keys that are shown once, plus **signed webhooks** that refuse private network addresses. There is also a **Spanish** option and a light theme by default, with dark mode one click away. New accounts get a welcome e-mail and a "you signed in" e-mail through Amazon SES; my SES account is still in the sandbox, so those e-mails only reach addresses I have verified.

## 2. Why it matters

The hypothesis is that some urban farms, micro-bakeries, florists, coffee roasters and creameries have spare capacity on return trips, while nearby businesses need deliveries. For example, a baker might drive home after delivering to cafés while a nearby florist needs a delivery in the same direction. This is an illustrative customer scenario, not an interview finding. We have not yet measured empty-trip frequency, courier costs, willingness to pay or net savings in a customer pilot.

The simulator demonstrates the proposed mechanism, not commercial demand or measured environmental impact. Its prices and emissions use fixed assumptions; the 30% commission in its pricing model is not a market statistic. The [validation protocol](https://github.com/Mahesh9teen/BackhaulLoop/blob/main/docs/VALIDATION.md) defines interviews, real-route measurements and a small pilot to test the hypothesis.

Two things make naive matching dangerous, and they shaped the design. **Cargo safety**: bread must not ride beside compost, and florals can't go in an unrefrigerated van. **Competitor privacy**: the baker and the café next door may be rivals, so nobody should see anyone's exact addresses until both sides agree.

## 3. The "aha" moment

The aha was realising that one ordinary PostgreSQL 17 database can do the whole job in a single ACID transaction. PostGIS decides whether a request lies along a driver's route, and, with `ST_LineLocatePoint`, whether the drop-off comes after the pickup so the van never backtracks. pgvector stores 8-dimension cargo profiles so incompatible pairings are blocked and safe ones are ranked. And row-level security enforces the privacy rule: a rival can't read a delivery's exact coordinates even by calling the API directly, because the policy only lets the sender, or the matched driver after **both** accepted, select the row. No separate GIS service, vector database or authorization layer.

The unglamorous aha came from running the real thing. Amplify's **local backend image doesn't ship PostGIS**, so a migration that creates the extension stops `local run`. I split the schema: an extension-free migration runs locally; the geospatial one deploys to `preview`. Because I couldn't test PostGIS in the local backend, I wrote a script that applies the real migrations to a throwaway Postgres 17 with PostGIS and pgvector and asserts the behaviour. It catches a rival reading an address, a backtracking request being matched, and a client forging a ledger row. Today the project has 665 unit and component tests, a set of SQL behaviour suites that run against real PostGIS and pgvector, and a smoke test of 153 checks that runs against a real deployed backend.

## 4. A tip and a community resource

Use the **`aws-amplify` skill in the AWS Agent Toolkit** (`aws agent-toolkit add-skill --skill-name aws-amplify`). It teaches your coding agent the `aws amplifygen3` commands, so "add a table with RLS, run it locally, deploy to preview" becomes a loop the agent can repeat. Pair it with the official docs pages on *Secure your data* and *Extensions*: the RLS rules there (`(select auth.uid())`, an owner policy per operation, security-definer functions with a fixed `search_path`) are exactly what I followed.

## 5. What I learned and would do differently

* **Test RLS with real JWT identities first.** My SQL tests switch the acting user for every assertion, and they found column-grant issues before any UI existed.
* **Know the config defaults.** Any non-empty `backend.auth` block *replaces* the defaults, so password sign-up silently stopped working until I enabled `emailAndPassword` explicitly. I only found that by running the real local backend.
* **Build the no-login simulator first.** Judges and users see the value in ten seconds without creating an account.
* **Check every service's free tier separately.** The Amplify plan doesn't cover the S3 bucket or Translate, and Basic backends pause after seven idle days, so I added a keep-warm workflow that queries the database.
* **Give scheduled jobs the least privilege.** The nightly Lambda has no public URL and can connect to one backend branch; its two SQL functions are `service_role`-only. I also hid the neighbourhood totals until three businesses contribute, because "anonymous" numbers from a tiny network can still expose one competitor.
* **Pin the tools your deploy runs.** A deploy that worked on Monday failed on Tuesday with `OUTPUT_DIRECTORY_NOT_FOUND`: my build command ran `npx @aws-amplifygen3/adapter-nextjs`, and a new release published the night before generated a routing rule with backslash paths that the edge refuses to serve. The deployment log (`aws amplifygen3 logs get`) pointed at the rule, I reproduced it locally by diffing the generated manifest across versions, and pinning `@1.1.0` fixed it. Unpinned `npx` in a build step is a hidden dependency.
* **Build the boring rights early.** Export, session control and account deletion touched every table. The foreign keys forced a design decision (anonymise what other businesses depend on, delete the rest), and a real-browser run caught a bug my tests missed: signing out on deletion replaced the page and hid the confirmation.
* **Say what your account cannot do.** Translate and SMS return `SubscriptionRequiredException` on my account. No IAM change fixes that, so the app reports the fallback instead of pretending.
* **Have an independent reviewer read your own code.** After I built the later features, a separate code review found three real bugs my tests had missed. The webhook sender pinned the resolved IP in a way Node 20+ rejects, so every delivery would have failed. Opening the chat caused an endless request loop. And API paging used a millisecond-truncated timestamp cursor that could skip rows. I fixed all three, replaced the cursor with a keyset on `(created_at, id)`, and added regression tests that fail on the old code.
* **Next time:** request SES production access so e-mails reach any address, and use real map tiles.

## 6. What it costs to run

| Item | Cost |
|---|---|
| Amplify Basic plan (hosting, PostgreSQL, Better Auth, data API) | $0 / month within 5 vCPU-hours, 400 GB-hours, 100 BCU-hours, 1 GB database, 100 GB transfer and 1M requests |
| Amazon S3 (crate photos) | AWS free tier: 5 GB for the first 12 months, then cents |
| Amazon Translate | AWS free tier: 2M characters per month for the first 12 months |
| AWS Lambda + EventBridge Scheduler (nightly job) | One short run a night, far inside the always-free Lambda and Scheduler allowances |
| Third-party LLM or map APIs | none |

That is roughly **$0 per month** for a demo, with S3 and Translate falling back to pennies after their free tiers. If it outgrows Basic, Amplify Pro is $20 per month.

**Links:** live app https://backhaulloop.amplify.app · code https://github.com/Mahesh9teen/BackhaulLoop · demo video https://www.youtube.com/watch?v=acUjc1kggWs
