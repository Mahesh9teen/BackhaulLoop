# Agent Toolkit proof

The hackathon requires proof that the **Amplify skill was installed in the AWS Agent Toolkit and used to build the app**. Evidence must come from your own machine and AWS account, so it can't be generated for you. Add the files below to this folder.

## Steps

```bash
aws --version                                         # AWS CLI v2 (amplifygen3 + agent-toolkit subcommands)
aws login                                             # sign in with your console credentials
aws agent-toolkit add-skill --skill-name aws-amplify  # install the Amplify skill
```

Restart your coding agent, then ask it to do real Amplify work in this repo, for example:

> Deploy my app to Amplify and give me the preview URL.
> Add a due-date… / Test my RLS policy locally and deploy to preview.

## Evidence (all committed in this folder)

| File | What it shows |
|---|---|
| `01-cli-version.png` | `aws --version` (AWS CLI 2.43.7) and `aws amplifygen3 help` |
| `02-add-skill.png` | `aws agent-toolkit add-skill --skill-name aws-amplify` reporting the skill is already installed (v3) for each coding agent |
| `03-agent-uses-skill.png` | `aws amplifygen3 app get`: the `backhaulloop` app, backend READY, `preview` and `production` environments (account id masked) |
| `04-deploy-output.png` | `aws amplifygen3 deploy --env production`: the `Visit:` line and "Deployment succeeded" |
| `05-amplify-console-plan.png` | the Amplify console Settings page for the app: 2 environments (`production`, `preview`) and the "Upgrade to Pro" prompt for more, i.e. the app is on the free plan and not on Pro. The console does not print the word "Basic" on these pages. |

Screenshots 01 to 05 are real captures from the developer's own terminal and AWS console. Account ids are masked or absent; no keys or tokens are shown.

A redacted transcript of the real commands (skill install check, `aws amplifygen3` app get/deploy/logs, a failed deploy diagnosed and fixed, and the successful deploy) is in [`agent-toolkit-session-log.md`](agent-toolkit-session-log.md).

## Demo video (kept local, not in git)

`demo-walkthrough-narrated-1080p.mp4` is a 2:48, 1920x1080 screen recording of the public pages on production with a text-to-speech voice-over. It is git-ignored because of its size; the published copy is linked from the judges page once uploaded.

## Re-capturing the screenshots

`powershell -ExecutionPolicy Bypass -File scripts\capture-proof.ps1` runs the read-only commands for screenshots 01 to 03 with account IDs redacted, and tells you what to run for 04 and 05.
