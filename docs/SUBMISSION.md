# Submission checklist and gap analysis

Source of truth: the official [Amplify Your Ideas page](https://builder.aws.com/build/hackathons/f6996585-e410-3e91-911c-cffaf779e7ae/amplify-your-ideas) (due **Jan 15, 2027, 11:59 PM PST**).

## Requirements

| # | Requirement | Status | What's left for you |
|---|---|---|---|
| 1 | **Agent Toolkit proof**: the Amplify skill installed *and used to build the app* | ⚠️ screenshots left | Skill `aws-amplify` v3 is installed and was used for real `aws amplifygen3` deploys; the redacted transcript is in [`proof/agent-toolkit-session-log.md`](../proof/agent-toolkit-session-log.md). Still capture the 5 PNG screenshots listed in [`proof/README.md`](../proof/README.md). |
| 2 | **Deployed on AWS Amplify, free tier** | ✅ done | Preview and production both deployed (production deployment `b0kbawrncn`). The nightly Lambda stack `backhaulloop-functions-production` is live. Screenshot the console's Basic plan for the proof. |
| 3 | **Live public URL** | ✅ done | https://backhaulloop.amplify.app (HTTP 200, `/api/health` up). Still set the `LIVE_URL` repo variable (GitHub → Settings → Variables) so the keep-alive workflow runs. |
| 4 | **GitHub repo + README** | ✅ done | Public repo [Mahesh9teen/BackhaulLoop](https://github.com/Mahesh9teen/BackhaulLoop); first commit 2026-12-10 (after the Dec 7 launch). Keep `main` pushed. |
| 5 | **Demo video < 3 min** | ⚠️ you must record | Script: [`DEMO_SCRIPT.md`](DEMO_SCRIPT.md). |
| 6 | **Article 500+ words** (6 sections) | ⚠️ publish it | [`ARTICLE.md`](ARTICLE.md) is final (about 1,150 words, all six sections, real URLs). Add the video link, then publish on Builder Center with the tag. |
| 7 | **One category tag** | ✅ decided | `#commercial-potential` |
| 8 | **Original, unpublished work** | ✅ | The app was built fresh after launch (Dec 7). Create a new repo; don't reuse older repos. |

## Corrections to the original brief

These are claims in the project brief that turned out to be wrong or incomplete when checked against the official docs and by running the stack:

| Brief said | Reality | Fix applied |
|---|---|---|
| `aws amplifygen3 local run` tests PostGIS locally | The **local backend image has no PostGIS**; a migration creating it stops `local run` | PostGIS lives in its own migration; migration 1 is extension-free. `npm run test:sql` verifies the geo migration on real PostGIS + pgvector instead. |
| RLS via `current_setting('request.jwt.claims')` | Amplify documents `auth.uid()` (returns `text`) and `(select auth.uid())` for performance | All policies use `(select auth.uid())`. |
| Cross-account reads on `return_legs` / `delivery_requests` possible via the RLS policy alone | A rival must still learn zone labels and matching results | `request_board()`, `find_matches_for_request()` and `my_incoming_proposals()` are `security definer` functions that return zone labels and prices only. |
| Email sign-in works by default | Any non-empty `backend.auth` block **replaces** defaults, so sign-up fails (`EMAIL_PASSWORD_SIGN_UP_DISABLED`) | `amplify.jsonc` sets `emailAndPassword.enabled: true`. Found by running the real local backend. |
| `integration connect s3` provisions the bucket | It connects an **existing** bucket you create | README documents bucket creation + CORS ([`s3-cors.json`](s3-cors.json)). |
| Translate/S3 are part of the $0 Amplify plan | The plan does **not** cover connected AWS resources; they use their own free tiers | Cost table in the README and article is explicit. Translate needs `--role-permissions-mode full`. |
| "Ping every 4–5 days" keeps the app warm | The pause rule is 7 idle days; a request does not resume a paused backend | `/api/health` queries the database; the workflow runs every 3 days. |
| AWS Lambda for batch matching, CO₂ and ledger aggregation | Was missing; **now built** as `functions/nightly-rematch`, a scheduled Lambda (EventBridge, 02:00 UTC) that proposes safe loops overnight and rebuilds CO₂/savings rollups. Interactive matching still runs in Postgres; the Lambda calls the same SQL rules | Deploy it with SAM after the app: see README "Nightly Lambda". Not live until you run `sam deploy`. |
| Amplify "Gen 3" free tier "2 million characters" | That figure is the **Translate** free tier, not Amplify | Table corrected. |
| Minimum AWS CLI `2.35.0` | Not verified; the CLI installed here (2.43.7) includes `amplifygen3` and `agent-toolkit` | Use any recent v2. |

## Scoring-criteria coverage

| Criterion (25% each) | Evidence in the repo |
|---|---|
| Technical innovation | PostGIS directional corridors + pgvector cargo safety + RLS blind privacy in **one** Postgres; Translate + S3 around it |
| Craft & execution | Zero-login simulator, graceful fallbacks (API, Translate, S3, no backend), typed code, 89 unit tests + SQL behaviour tests + local-backend smoke test, CI, clean README |
| Usefulness & impact | Named target users (micro-bakeries, florists, roasters) and modelled $ / km / CO₂ per seeded loop; customer demand and real impact remain unvalidated ([protocol](VALIDATION.md)) |
| Creativity & storytelling | Problem-first video script and an article with real "aha" moments |

## Optional upgrades if time allows

* **Email the overnight proposals** (Amazon SES) from the same Lambda. The job already proposes loops; notifying businesses is the natural next step.
* **Real map tiles** (e.g. Amazon Location Service) instead of the schematic SVG map. Out of scope for the free-tier story.
* **Seed demo accounts** in `preview` so judges can try the authenticated flow in one click.

## Before you submit

- [x] New public GitHub repo, first commit after Dec 7, 2026
- [ ] `proof/` contains the Agent Toolkit screenshots (skill installed **and** used)
- [x] Production URL loads in an incognito window with no login
- [x] Nightly Lambda deployed (`sam deploy`) and a manual `aws lambda invoke` returned a result
- [ ] Sign-up/sign-in works on the production URL
- [ ] Posted a return leg + request, matched, accepted both sides, uploaded photos (S3 + CORS working)
- [ ] `LIVE_URL` repo variable set; keep-alive workflow ran once
- [ ] Video < 3:00 and public; article ≥ 500 words published with tag `#commercial-potential`
- [ ] Don't delete or pause the app until winners are announced (week of Feb 22, 2027)
