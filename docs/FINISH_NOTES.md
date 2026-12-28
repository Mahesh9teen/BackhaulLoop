# Finish notes: screenshots, LIVE_URL and the demo video

Everything below needs your own machine, AWS account or GitHub login, so it can't be done for you. Production is live at **https://backhaulloop.amplify.app** (commit `1ff0056`).

Do them in this order: 1, 2, 3.

---

## Status (27 Dec 2026)

- `proof\01-cli-version.png` to `proof\05-amplify-console-plan.png`: **done**, all five are real screenshots from your machine and console (account id masked where it appeared). Screenshot 05 shows the two environments and the "Upgrade to Pro" prompt; the console does not print the word "Basic".
- `proof\demo-walkthrough-narrated-1080p.mp4`: **done**, 1920x1080 full HD, 2:48, screen recording of the public pages on production with on-screen chapter titles and a computer-generated voice-over (Windows text-to-speech, "Microsoft Zira"). It is git-ignored. It does not show signed-in features (chat, rating, receipt, schedules, analytics, API); record those yourself with your own voice if you want them in the video.

## 1. Capture the 5 Agent Toolkit screenshots

`pwsh` is not installed on this machine, so use Windows PowerShell instead. From `C:\Projects\BackhaulLoop\backhaulloop`:

```powershell
aws login                                     # only if the session has expired
powershell -ExecutionPolicy Bypass -File scripts\capture-proof.ps1
```

The script prints each step under a heading and redacts 12-digit account ids. Take one screenshot per step and save it in `proof\` with exactly these names:

| File | What to screenshot | Source |
|---|---|---|
| `01-cli-version.png` | the `01-cli-version` block: `aws --version` and `aws amplifygen3 help` | script output |
| `02-add-skill.png` | the `02-add-skill` block: `aws agent-toolkit add-skill --skill-name aws-amplify` and its success line | script output |
| `03-agent-uses-skill.png` | the `03-agent-uses-skill` block: `aws amplifygen3 app get` and `backend info --env production` | script output |
| `04-deploy-output.png` | run `aws amplifygen3 deploy --env production` yourself, then capture the `Visit:` and `Deployment succeeded` lines | your terminal |
| `05-amplify-console-plan.png` | Amplify console, then your app, then Billing/Plan, showing **Basic** | browser |

Tips:
- `Win + Shift + S` takes a snipping-tool screenshot; paste it into Paint and save as PNG.
- Check each image for account ids, tokens or e-mail addresses you don't want public before committing.
- Delete the `.amplify` folder after step 04 if the deploy leaves one.
- Commit them:

```powershell
git add proof\*.png
git commit -m "Add Agent Toolkit proof screenshots"
git push
```

The redacted command transcript is already in `proof\agent-toolkit-session-log.md`.

---

## 2. Set the GitHub repository variable `LIVE_URL`

Used by `.github/workflows/keepalive.yml`, which pings `$LIVE_URL/api/health` on a schedule (that endpoint currently returns 200).

1. Open https://github.com/Mahesh9teen/BackhaulLoop/settings/variables/actions
2. **New repository variable**
3. Name: `LIVE_URL`
4. Value: `https://backhaulloop.amplify.app` (no trailing slash)
5. **Add variable**
6. Check it: **Actions** tab, then **Keepalive**, then **Run workflow**. It should go green.

Use a repository **variable**, not a secret. The workflow reads `vars.LIVE_URL`.

---

## 3. Record the demo video (target 2:40, limit 3:00)

Record against the production URL in a **private/incognito window**, so Amplify's deployment cookie does not pin you to an old build. Browser zoom 125%, keep the cursor still while talking, and record at 1080p (Win + G, or OBS).

Before recording:
- Pre-create an account and keep it signed in, so you aren't typing codes on camera.
- Use a second pre-made account if you want to show the matched-party chat from both sides.
- Have a small photo ready for the crate-photo upload.
- Skip the phone-code step (SMS is off). Don't claim Amazon Translate did the translating (it's on the fallback; see `/dashboard/status`).

| Time | On screen | Say |
|---|---|---|
| 0:00 - 0:15 | Landing page hero, then **Run the live simulator** | "A bakery's van drives home empty. Could it carry a neighbour's delivery? BackhaulLoop pools return trips between small producers, and keeps addresses private." |
| 0:15 - 0:40 | `/dashboard/simulator`: **Run Cooperative Match**, lines turn green, KPIs count up | "In this seeded demo, four deliveries are pooled: about $32 saved, 16.5 empty km used, 3.6 kg CO2 avoided. These are modelled estimates, not pilot results." |
| 0:40 - 1:05 | `/dashboard/studio`: draw a route, drop pin A then B, drag B behind A so the verdict flips to **Rejected**. Then scroll to the smell-conflict **Blocked** card | "Drop a pickup and a drop-off and the database's own rules decide live. Behind the pickup means backtracking, so it's rejected. Compost next to fresh bread is blocked by a cargo-safety rule." |
| 1:05 - 1:25 | Rival view (zone labels only), then accept as sender and driver, then Driver view unlocked | "Rivals see zone labels only. Exact addresses unlock in Postgres row-level security after both sides accept." |
| 1:25 - 1:50 | `/account` > a confirmed loop: live map and time-to-drop card, then **chat**, crate-photo upload, then **rating** and **receipt** | "Once confirmed, the sender follows the van live, only while their stop is next. Matched parties can chat, photos go to S3, and after delivery you rate the other side and print a receipt." |
| 1:50 - 2:10 | `/dashboard/schedules`, then `/dashboard/analytics` | "Recurring schedules post trips automatically each night. Analytics shows your savings and which corridors are busiest, with small corridors hidden for privacy." |
| 2:10 - 2:25 | `/dashboard/developers`, then the language switcher (Spanish) | "A read-only API with hashed keys and signed webhooks. The whole app is also available in Spanish." |
| 2:25 - 2:32 | `/dashboard/privacy`, then `/dashboard/status` | "Download or delete your data, and see exactly what is live and what is on a fallback." |
| 2:32 - 2:40 | README architecture diagram, `proof\` screenshots, cost table ($0/month on Amplify Basic) | "One Postgres does geometry, vectors and privacy. Built with the Amplify skill in the AWS Agent Toolkit, on the free Basic plan." |

If you run over, cut the Route studio chapter first, then Developers.

After recording:
1. Upload to YouTube (or similar) as **unlisted** or public, and copy the link.
2. Set `VIDEO_URL` in `lib/judges.ts`, then commit and push.
3. Publish the article (`docs\ARTICLE.md`) with the `#commercial-potential` tag and set `ARTICLE_URL` in the same file.
4. Redeploy so the judges page shows the links: `aws amplifygen3 deploy --env production`.
