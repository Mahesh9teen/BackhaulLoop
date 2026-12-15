param([Parameter(Mandatory = $true)][string]$Container)
$ErrorActionPreference = "Stop"

function Wait-DatabaseState([string]$Query, [string]$Failure) {
  for ($i = 0; $i -lt 40; $i++) {
    $result = docker exec $Container psql -U postgres -qAt -v ON_ERROR_STOP=1 -c $Query
    if ($LASTEXITCODE -ne 0) { throw "Could not inspect concurrent test sessions" }
    if ("$result".Trim() -eq "1") { return }
    Start-Sleep -Milliseconds 100
  }
  throw $Failure
}

function Start-SqlJob([string]$AppName, [string]$Sql) {
  Start-Job -ArgumentList $Container, $AppName, $Sql -ScriptBlock {
    param($DatabaseContainer, $Name, $Statement)
    $ErrorActionPreference = "Continue"
    $output = docker exec -e "PGAPPNAME=$Name" $DatabaseContainer psql -U postgres -qAt -v ON_ERROR_STOP=1 -c $Statement 2>&1
    [pscustomobject]@{ Code = $LASTEXITCODE; Text = ($output -join "`n") }
  }
}

function Run-Race([string]$Label, [string]$First, [string]$Second, [string]$ExpectedError, [string]$Invariant) {
  $holder = $null
  $contender = $null
  try {
    $holder = Start-SqlJob "bhl-race-holder" "begin; set role authenticated; select set_config('request.jwt.claim.sub','race-sender',false); $First; select pg_sleep(15); commit;"
    Wait-DatabaseState "select count(*) from pg_stat_activity where application_name = 'bhl-race-holder' and wait_event = 'PgSleep'" "Holder did not reach the race barrier"
    $contender = Start-SqlJob "bhl-race-contender" $Second
    Wait-DatabaseState "select count(*) from pg_stat_activity where application_name = 'bhl-race-contender' and wait_event_type = 'Lock'" "Contender did not block on the shared booking transaction"
    $firstResult = Receive-Job -Job $holder -Wait
    $secondResult = Receive-Job -Job $contender -Wait
    if ($firstResult.Code -ne 0) { throw "Holder failed: $($firstResult.Text)" }
    if ($ExpectedError) {
      if ($secondResult.Code -eq 0 -or -not $secondResult.Text.Contains($ExpectedError)) {
        throw "Expected $ExpectedError, got: $($secondResult.Text)"
      }
    } elseif ($secondResult.Code -ne 0) {
      throw "Contender failed: $($secondResult.Text)"
    }
    Wait-DatabaseState $Invariant "Post-race invariant failed: $Label"
    Write-Host "  PASS concurrent $Label (lock contention observed)"
  } finally {
    foreach ($job in @($holder, $contender)) {
      if ($null -ne $job) {
        if ($job.State -eq "Running") { Stop-Job -Job $job }
        Remove-Job -Job $job -Force
      }
    }
  }
}

$authenticated = "set role authenticated; select set_config('request.jwt.claim.sub','race-sender',false);"
Run-Race "last-capacity reservation" `
  "select public.propose_loop('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001')" `
  "$authenticated select public.propose_loop('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001');" `
  "leg_not_compatible" `
  "select (count(*) = 1 and sum(payload_kg) = 60)::int from public.delivery_requests where matched_leg_id = '10000000-0000-0000-0000-000000000001'"

Run-Race "same-request proposal" `
  "select public.propose_loop('20000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000002')" `
  "$authenticated select public.propose_loop('20000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000003');" `
  "request_not_available" `
  "select (matched_leg_id = '10000000-0000-0000-0000-000000000002')::int from public.delivery_requests where id = '20000000-0000-0000-0000-000000000003'"

Run-Race "cancellation and capacity reuse" `
  "select public.cancel_loop('20000000-0000-0000-0000-000000000001','SYNTHETIC capacity release')" `
  "$authenticated select public.propose_loop('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001');" `
  "" `
  "select (count(*) = 1 and sum(payload_kg) = 60)::int from public.delivery_requests where matched_leg_id = '10000000-0000-0000-0000-000000000001'"

Run-Race "compartment volume reservation" `
  "select public.propose_loop('20000000-0000-0000-0000-000000000006','10000000-0000-0000-0000-000000000005')" `
  "$authenticated select public.propose_loop('20000000-0000-0000-0000-000000000007','10000000-0000-0000-0000-000000000005');" `
  "leg_not_compatible" `
  "select (count(*)=1 and sum(volume_m3)=0.6 and bool_and(matched_compartment_id is not null))::int from public.delivery_requests where matched_leg_id='10000000-0000-0000-0000-000000000005'"

Run-Race "booking versus departure change" `
  "select public.propose_loop('20000000-0000-0000-0000-000000000008','10000000-0000-0000-0000-000000000006')" `
  "set role authenticated; select set_config('request.jwt.claim.sub','race-driver',false); update public.return_legs set depart_at=depart_at+interval '2 hours' where id='10000000-0000-0000-0000-000000000006';" `
  "pooled_schedule_conflict" `
  "select (estimated_delivery_at<=delivery_due_at)::int from public.delivery_requests where id='20000000-0000-0000-0000-000000000008'"

Run-Race "interactive and nightly booking" `
  "select public.propose_loop('20000000-0000-0000-0000-000000000004','10000000-0000-0000-0000-000000000004')" `
  "set role service_role; select public.rematch_open_requests();" `
  "" `
  "select (not exists (select 1 from public.return_legs l join public.delivery_requests r on r.matched_leg_id = l.id and r.handshake_status <> 'delivered' group by l.id, l.capacity_kg having sum(r.payload_kg) > l.capacity_kg))::int"
