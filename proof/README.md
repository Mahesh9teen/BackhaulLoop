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

## Evidence to commit

| File | What it should show |
|---|---|
| `01-cli-version.png` | `aws --version` and `aws amplifygen3 help` |
| `02-add-skill.png` | the `aws agent-toolkit add-skill --skill-name aws-amplify` command and its success output |
| `03-agent-uses-skill.png` | your coding agent running `aws amplifygen3 …` commands because of the skill (migration create/apply, local run, deploy) |
| `04-deploy-output.png` | the `Visit:` line for your preview/production URL |
| `05-amplify-console-plan.png` | the Amplify console Settings page for the app: 2 environments (`production`, `preview`) and the "Upgrade to Pro" prompt for more, i.e. the app is on the free plan and not on Pro. The console does not print the word "Basic" on these pages. |

Redact account IDs and tokens before committing.

A redacted transcript of the real commands (skill install check, `aws amplifygen3` app get/deploy/logs, a failed deploy diagnosed and fixed, and the successful deploy) is in [`agent-toolkit-session-log.md`](agent-toolkit-session-log.md). The PNG screenshots above still need to be captured from your own terminal and console.

## Capturing the screenshots quickly

`pwsh scripts/capture-proof.ps1` runs the read-only commands for screenshots 01 to 03 with account IDs redacted, and tells you what to run for 04 and 05.
