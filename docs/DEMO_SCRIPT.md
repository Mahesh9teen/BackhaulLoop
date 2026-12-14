# Demo video script (target 2:45, hard limit 3:00)

Record against the **production URL**, in an incognito window. Show the final cost card at the end.

| Time | On screen | Say |
|---|---|---|
| 0:00–0:20 | Landing page hero (animated product preview), then **Run the live simulator** | "A bakery's van drives home empty every morning. Florists, farms and roasters do the same, or hand ~30% of each delivery to a courier app that crushes delicate goods and leaks customer lists." |
| 0:20–0:50 | `/dashboard/simulator`: click **Run Cooperative Match**; the staged overlay plays, lines turn green, KPIs count up | "BackhaulLoop pairs an empty van with a neighbour's delivery along the exact same road. Four loops pooled: $32 saved, 16 km of empty driving put to work, 3.6 kg of CO₂ avoided." |
| 0:50–1:20 | **Route studio** (`/dashboard/studio`): use the pen to draw a return route, drop pin A then B, zoom with Ctrl + scroll; drag B behind A and the verdict flips to **Rejected**. Then back on the simulator, scroll to **Blocked** (smell conflict) | "Drawing the road home works like a design tool. Drop a pickup and drop-off and the same rules the database uses decide live: drag the drop-off behind the pickup and the van would backtrack, so it's rejected. Compost beside fresh bread is blocked by a pgvector cargo-safety rule." |
| 1:20–1:55 | Blind privacy: **Rival view** (locked zone labels) → accept as sender → accept as driver → **Driver view** unlocked | "Rivals only see zone labels. Exact addresses unlock inside Postgres row-level security only after both sides accept, not in the app code." |
| 1:55–2:20 | `/account`: sign in (Better Auth), translated handling note, upload a crate photo, ledger row | "Real accounts run on Amplify's Better Auth. The driver reads the note in Spanish via Amazon Translate; the crate photo goes to S3; closing the loop credits both ledgers." |
| 2:20–2:45 | Architecture diagram from the README, `proof/` screenshots of the Amplify skill, cost table ($0/mo Amplify Basic) | "One Postgres does geometry, vectors and privacy. Built with the Amplify skill in the AWS Agent Toolkit, on the free Basic plan." |

Tips: keep the cursor still while narrating; zoom the browser to 125%; have a photo ready for the upload; pre-create the account so the flow isn't waiting on typing.
