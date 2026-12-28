# Agent Toolkit proof: session log (2026-12-22)

Real terminal output from this machine and AWS account. The account ID is redacted as `<ACCOUNT_ID>`. The screenshots listed in [README.md](README.md) are committed alongside this log.

## 1. CLI and Agent Toolkit (`01-cli-version`)

```
> aws --version
aws-cli/2.43.7 Python/3.14.10 Windows/11 exe/AMD64

> aws agent-toolkit help      # shows add-skill and the other Agent Toolkit commands
> aws amplifygen3 help        # "Build, deploy, and manage web apps on Amplify."
```

## 2. Amplify skill installed (`02-add-skill`)

```
> aws agent-toolkit add-skill --skill-name aws-amplify
  aws-amplify is already installed (v3) at C:\Users\mahes\.agents\skills\aws-amplify.
  aws-amplify is already installed (v3) at C:\Users\mahes\.claude\skills\aws-amplify.
  aws-amplify is already installed (v3) at C:\Users\mahes\.cursor\skills\aws-amplify.
  aws-amplify is already installed (v3) at C:\Users\mahes\.openclaw\skills\aws-amplify.
```

The skill was first installed on 2026-12-14 (`SKILL.md` modified 14-12-2026 15:01).

## 3. Coding agent using the skill with `aws amplifygen3` (`03-agent-uses-skill`)

Sign-in: `aws login` completed; profile `default` now uses `arn:aws:iam::<ACCOUNT_ID>:root` credentials.

```
> aws amplifygen3 app get
App overview
  App name:         backhaulloop
  Install command:  npm ci
  Build command:    npx @aws-amplifygen3/adapter-nextjs
  Backend  Status:  READY   (BCU-hours this month: 2.26)
  ENVIRONMENT  BRANCH         MAX CAPACITY (BCU)  AUTH
  preview      source-upload  1                   set
  production   production     1                   set
  Firewall:  Secured by default
  preview     PREVIEW     https://preview-7u7s--backhaulloop.amplify.app
  production  PRODUCTION  https://backhaulloop.amplify.app
```

### Deploy attempt 1 failed; diagnosed with `aws amplifygen3 logs get`

```
> aws amplifygen3 deploy
DeploymentID byyvghp4fh created in Environment preview!
  OK Migrations applied (0 applied, 15 skipped)
  OK Built in 14s
  X Deployment failed. (StatusReasonCode: OUTPUT_DIRECTORY_NOT_FOUND)
  Routing rules contain 1 rule(s) the edge would not serve: routingRules.routes[58].path

> aws amplifygen3 logs get --log-type deployment --deployment-id byyvghp4fh --app backhaulloop --env preview
```

Root cause, reproduced locally with `npx @aws-amplifygen3/adapter-nextjs`:
- `@aws-amplifygen3/adapter-nextjs` 1.1.1 was published on 2026-12-21. It emits `routes[58]` with backslash paths such as `account.segments\_tree.segment.rsc.html`, which the edge rejects.
- Version 1.1.0 produces 72 routes with no backslash paths.
- The build command in `amplify.jsonc` was unpinned (`npx @aws-amplifygen3/adapter-nextjs`), so it picked up the broken release.

Fix: pin `"build": "npx --yes @aws-amplifygen3/adapter-nextjs@1.1.0"` in `amplify.jsonc`.

### Deploy attempt 2 succeeded (`04-deploy-output`)

```
> aws amplifygen3 deploy
Deploying to App "backhaulloop"
OK Files uploaded in 2.9s
DeploymentID r0n1do5bjm created in Environment preview!
  Visit:    https://preview-7u7s--backhaulloop.amplify.app
  OK Migrations applied in 24s (0 applied, 15 skipped)
  OK Built in 11s
  OK Deployed in 8.3s
  OK Deployment succeeded! (46s)
OK Backend READY on branch source-upload: no new migrations, 15 already applied; /health answers 200 after 1s
OK https://preview-7u7s--backhaulloop.amplify.app answers 200 after 10s
```

Post-deploy checks:

```
> curl https://preview-7u7s--backhaulloop.amplify.app/api/health
{"ok":true,"backend":"up","checkedAt":"2026-12-22T12:58:17.307Z"}
> GET /dashboard/simulator  -> 200
> GET https://backhaulloop.amplify.app/  (production) -> 200, /api/health {"ok":true,"backend":"up"}
```

## 6. Production photo bucket and Translate diagnosis (2026-12-23)

The Reliability page (`/api/status`) showed production had no photo bucket and Translate on its fallback.

```
> aws s3api create-bucket --bucket backhaulloop-production-photos-<suffix> --object-ownership BucketOwnerEnforced
> aws s3api put-public-access-block ... all four settings true      (verified)
> aws s3api put-bucket-encryption ... AES256                         (verified)
> aws s3api put-bucket-cors ... AllowedOrigins ["https://backhaulloop.amplify.app"], PUT only   (verified)
> aws amplifygen3 integration connect s3 --name backhaulloop-production-photos --id <bucket> --env production
OK Connected to production
> aws amplifygen3 deploy --env production      -> /api/status: storage operational; CSP now lists the bucket
```

Translate stays on its fallback. The status page reports the exact error class, `SubscriptionRequiredException`, and a direct `aws translate translate-text` from the account's own credentials returns the same error, so it is an account-level service enablement issue, not app permissions. A least-privilege custom role was built, checked with `aws iam simulate-principal-policy` (including that it cannot connect to the other environment's backend), tried on preview and then reverted, because it cannot help until the account is enabled. The policy is kept as [`docs/runtime-role-policy.template.json`](../docs/runtime-role-policy.template.json).

## Console screenshot (`05-amplify-console-plan.png`)

Captured from the Amplify console Settings page: two environments and the "Upgrade to Pro" prompt for more. The console does not print the word "Basic" on these pages. Screenshots 01 to 04 are captures of the terminal for the matching commands above.

## 5. Production deploy and nightly Lambda (2026-12-22)

```
> aws amplifygen3 deploy --env production
DeploymentID b0kbawrncn created in Environment production!
  Visit:    https://backhaulloop.amplify.app
  OK Built in 21s
  OK Deployed in 12s
  OK Deployment succeeded! (44s)
OK Backend READY on branch production: no new migrations, 15 already applied; /health answers 200 after 1s

> sam deploy ... --stack-name backhaulloop-functions-production
Successfully created/updated stack - backhaulloop-functions-production in us-east-1
  (NightlyRematch function + NightlyRematchNightly schedule, ENABLED, cron(0 2 * * ? *))

> aws lambda invoke --function-name backhaulloop-functions-production-NightlyRematch-<suffix> ...
{"StatusCode": 200}
{"rematch":{"legs_closed":0,"loops_proposed":0,"sender_saves_usd":0,"requests_considered":0},"rollups":{"network_months":0,"business_months":0}}
```

The zero counts are expected: the production database has no data yet.
