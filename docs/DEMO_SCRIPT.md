# Demo video script (target 2:45, hard limit 3:00)

Record against the **production URL**, in an incognito window. Show the final cost card at the end.

| Time | On screen | Say |
|---|---|---|
| 0:00–0:20 | Landing page hero (animated product preview), then **Run the live simulator** | "Could a bakery's return trip carry a neighbour's delivery? We are testing whether small producers can share spare van capacity with compatible cargo and private addresses. Customer demand still needs validation." |
| 0:20–0:50 | `/dashboard/simulator`: click **Run Cooperative Match**; the staged overlay plays, lines turn green, KPIs count up | "In this seeded demo, BackhaulLoop pools four deliveries: about $32 in modelled savings, 16.5 km of return capacity used and 3.6 kg of modelled CO₂ avoided. These are illustrative estimates, not pilot results." |
| 0:50–1:20 | **Route studio** (`/dashboard/studio`): use the pen to draw a return route, drop pin A then B, zoom with Ctrl + scroll; drag B behind A and the verdict flips to **Rejected**. Then back on the simulator, scroll to **Blocked** (smell conflict) | "Drawing the road home works like a design tool. Drop a pickup and drop-off and the same rules the database uses decide live: drag the drop-off behind the pickup and the van would backtrack, so it's rejected. Compost beside fresh bread is blocked by a pgvector cargo-safety rule." |
| 1:20–1:55 | Blind privacy: **Rival view** (locked zone labels) → accept as sender → accept as driver → **Driver view** unlocked | "Rivals only see zone labels. Exact addresses unlock inside Postgres row-level security only after both sides accept, not in the app code." |
| 1:55–2:20 | `/account`: sign in (Better Auth), translated handling note, upload a crate photo, ledger row | "Real accounts run on Amplify's Better Auth. The driver reads the note in Spanish via Amazon Translate; the crate photo goes to S3; closing the loop credits both ledgers." |
| 2:20–2:45 | Architecture diagram from the README, `proof/` screenshots of the Amplify skill, cost table ($0/mo Amplify Basic) | "One Postgres does geometry, vectors and privacy. Built with the Amplify skill in the AWS Agent Toolkit, on the free Basic plan." |

Tips: keep the cursor still while narrating; zoom the browser to 125%; have a photo ready for the upload; pre-create the account so the flow isn't waiting on typing.

Only record the authenticated, Translate and S3 chapters after verifying those services against the deployed environment. If the backend is unavailable, show the limitation explicitly instead of presenting a simulator action as a real delivery. See [the validation protocol](VALIDATION.md) for the pilot evidence still required.
