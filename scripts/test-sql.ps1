# Applies the real migrations to a throwaway Postgres 17 (PostGIS + pgvector) and runs the RLS/matching assertions.
# Needs Docker. Usage: pwsh scripts/test-sql.ps1
$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
$name = "bhl-sql-test-" + [guid]::NewGuid().ToString("N").Substring(0, 12)
$pw = "pw"

# PostGIS is baked into a local image once (slow, network bound); later runs start in seconds.
$image = "bhl-sql-test:pg17"
if (-not (docker images -q $image)) {
  Write-Host "Building $image (one time, downloads PostGIS)..."
  docker build -q -t $image -f (Join-Path $PSScriptRoot "sql-test.Dockerfile") $PSScriptRoot | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "Could not build $image" }
}
docker run -d --name $name -e POSTGRES_PASSWORD=$pw $image | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Could not start disposable SQL test container" }
try {
  Write-Host "Starting Postgres..."
  $ready = $false
  1..30 | ForEach-Object {
    if (-not $ready) { docker exec $name pg_isready -U postgres 2>$null | Out-Null; if ($LASTEXITCODE -eq 0) { $ready = $true } else { Start-Sleep 1 } }
  }
  if (-not $ready) { throw "Postgres did not become ready" }

  function Run-Sql($file) {
    Write-Host "  applying $(Split-Path $file -Leaf)"
    $prev = $ErrorActionPreference; $ErrorActionPreference = "Continue"
    $out = Get-Content -Raw $file | docker exec -i $name psql -U postgres -v ON_ERROR_STOP=1 -q -t -A -f - 2>&1
    $code = $LASTEXITCODE
    $ErrorActionPreference = $prev
    if ($code -ne 0) { $out | Where-Object { "$_" -match 'ERROR|FAILED|DETAIL|CONTEXT|LINE [0-9]+:|^\s*\^' } | ForEach-Object { Write-Host $_ }; throw "Failed: $file" }
    if ("$out" -match '(ALL (OPS |FEE |CHANNEL |AI |MILESTONE |CONTACT |ERASURE |EMAIL |RATING |CHAT |RECURRING |ANALYTICS |API )?SQL TESTS PASSED)') { Write-Host "  $($Matches[1])" }
  }

  Run-Sql (Join-Path $root "tests/sql/00_amplify_shim.sql")
  Get-ChildItem (Join-Path $root "migrations") -Filter *.sql | Sort-Object Name | ForEach-Object { Run-Sql $_.FullName }
  Run-Sql (Join-Path $root "tests/sql/rls_and_matching.test.sql")
  Run-Sql (Join-Path $root "tests/sql/live_operations.test.sql")
  Run-Sql (Join-Path $root "tests/sql/fees_and_statements.test.sql")
  Run-Sql (Join-Path $root "tests/sql/notification_channels.test.sql")
  Run-Sql (Join-Path $root "tests/sql/ai_photo_checks.test.sql")
  Run-Sql (Join-Path $root "tests/sql/delivery_milestones.test.sql")
  Run-Sql (Join-Path $root "tests/sql/account_contacts_otp.test.sql")
  Run-Sql (Join-Path $root "tests/sql/account_erasure_export.test.sql")
  Run-Sql (Join-Path $root "tests/sql/account_emails.test.sql")
  Run-Sql (Join-Path $root "tests/sql/ratings_trust.test.sql")
  Run-Sql (Join-Path $root "tests/sql/loop_chat.test.sql")
  Run-Sql (Join-Path $root "tests/sql/recurring_schedules.test.sql")
  Run-Sql (Join-Path $root "tests/sql/analytics.test.sql")
  Run-Sql (Join-Path $root "tests/sql/api_keys_webhooks.test.sql")
  Run-Sql (Join-Path $root "tests/sql/booking_races.sql")
  & (Join-Path $PSScriptRoot "test-booking-races.ps1") -Container $name
} finally {
  docker rm -f $name | Out-Null
}
