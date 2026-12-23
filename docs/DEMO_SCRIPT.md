# Demo video script (target 2:55, hard limit 3:00; trim the simulator chapter if you run over)

Record against the **production URL**, in an incognito window. Show the final cost card at the end.

| Time | On screen | Say |
|---|---|---|
| 0:00–0:20 | Landing page hero (animated product preview), then **Run the live simulator** | "Could a bakery's return trip carry a neighbour's delivery? We are testing whether small producers can share spare van capacity with compatible cargo and private addresses. Customer demand still needs validation." |
| 0:20–0:50 | `/dashboard/simulator`: click **Run Cooperative Match**; the staged overlay plays, lines turn green, KPIs count up | "In this seeded demo, BackhaulLoop pools four deliveries: about $32 in modelled savings, 16.5 km of return capacity used and 3.6 kg of modelled CO₂ avoided. These are illustrative estimates, not pilot results." |
| 0:50–1:20 | **Route studio** (`/dashboard/studio`): use the pen to draw a return route, drop pin A then B, zoom with Ctrl + scroll; drag B behind A and the verdict flips to **Rejected**. Then back on the simulator, scroll to **Blocked** (smell conflict) | "Drawing the road home works like a design tool. Drop a pickup and drop-off and the same rules the database uses decide live: drag the drop-off behind the pickup and the van would backtrack, so it's rejected. Compost beside fresh bread is blocked by a pgvector cargo-safety rule." |
| 1:20–1:55 | Blind privacy: **Rival view** (locked zone labels) → accept as sender → accept as driver → **Driver view** unlocked | "Rivals only see zone labels. Exact addresses unlock inside Postgres row-level security only after both sides accept, not in the app code." |
| 1:55–2:20 | `/account`: enter an email and the emailed 6-digit code (or use a pre-made account), open a confirmed loop, show the live map and the time-to-drop card, upload a crate photo | "Real accounts run on Amplify's Better Auth with an emailed code. Once a loop is confirmed the sender follows the van live, only while their own stop is next. The crate photo goes to S3, and closing the loop credits both ledgers." |
| 2:20–2:35 | `/dashboard/privacy`, then `/dashboard/status` | "You can download your data, end sessions or delete your account, and the Reliability page shows what is live and what is on a fallback." |
| 2:35–2:55 | Architecture diagram from the README, `proof/` screenshots of the Amplify skill, cost table ($0/mo Amplify Basic) | "One Postgres does geometry, vectors and privacy. Built with the Amplify skill in the AWS Agent Toolkit, on the free Basic plan." |

Tips: keep the cursor still while narrating; zoom the browser to 125%; have a photo ready for the upload; pre-create the account so the flow isn't waiting on typing.

Translate currently falls back to the built-in phrasebook on this AWS account (see `/dashboard/status`), so do not say the note was translated by Amazon Translate unless that row shows Working. SMS texting is off, so skip the phone-code step or show the honest "not switched on" message. Only record the authenticated and S3 chapters after verifying them against the deployed environment. If the backend is unavailable, show the limitation explicitly instead of presenting a simulator action as a real delivery. See [the validation protocol](VALIDATION.md) for the pilot evidence still required.
