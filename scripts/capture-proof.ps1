# Runs the Agent Toolkit proof commands, prints them in a form that is ready to screenshot, and redacts account IDs.
# Usage (from the repo root, after `aws login`):  pwsh scripts/capture-proof.ps1
# Take screenshots 01-04 of this output (one terminal window each is fine), then 05 of the Amplify console's Basic plan.
$ErrorActionPreference = "Continue"

function Redact([string]$text) {
  $text = [regex]::Replace($text, "\b\d{12}\b", "<ACCOUNT_ID>")
  [regex]::Replace($text, "(?i)(secret|token|password)\S*\s*[:=]\s*\S+", '$1=<REDACTED>')
}
function Step([string]$title, [scriptblock]$run) {
  Write-Host "`n=== $title ===" -ForegroundColor Cyan
  (& $run 2>&1 | Out-String) | ForEach-Object { Redact $_ } | Write-Host
}

Step "01-cli-version: aws --version and the amplifygen3 commands" {
  "> aws --version"; aws --version
  "`n> aws amplifygen3 help"; aws amplifygen3 help | Select-Object -First 25
}
Step "02-add-skill: install (or confirm) the Amplify skill" {
  "> aws agent-toolkit add-skill --skill-name aws-amplify"; aws agent-toolkit add-skill --skill-name aws-amplify
}
Step "03-agent-uses-skill: the Amplify commands the skill taught the agent (read-only)" {
  "> aws amplifygen3 app get"; aws amplifygen3 app get
  "`n> aws amplifygen3 backend info --env production"; aws amplifygen3 backend info --env production
}
Step "04-deploy-output: deploys (screenshot the Visit: line; this one changes nothing if the code is unchanged)" {
  "Run: aws amplifygen3 deploy --env production   (screenshot its 'Visit:' and 'Deployment succeeded' lines)"
}
Write-Host "`n05-amplify-console-plan.png: open the Amplify console > your app > Billing/Plan and screenshot the Basic plan." -ForegroundColor Yellow
