$ErrorActionPreference = 'Stop'
$containerName = 'motion-moti-unconfirmed-calls-' + [Guid]::NewGuid().ToString('N')
$image = 'supabase/postgres:17.6.1.063@sha256:178f0976b54a39237096bfa310c1a352dbc82fb1b08dda45cdb8acb5d40c1426'
$database = 'moti_unconfirmed_calls_test'

function Invoke-MotiCallsDocker {
    param([string[]] $DockerArguments)
    & docker @DockerArguments
    if ($LASTEXITCODE -ne 0) { throw "Docker command failed with exit code $LASTEXITCODE." }
}

function Get-MotiParallelScript {
    param([int] $First, [int] $Last, [string] $Statement)
    $script = @'
set -e
for n in $(seq FIRST LAST); do
  id=$(printf '00000000-0000-0000-0000-%012d' "$n")
  psql -X -A -t -U supabase_admin -d moti_unconfirmed_calls_test -c "STATEMENT" > "/tmp/moti-FIRST-$n.out" &
done
wait
cat /tmp/moti-FIRST-*.out | sort | uniq -c
'@
    return ($script -replace "`r", '' -replace 'STATEMENT', $Statement -replace 'FIRST', $First -replace 'LAST', $Last)
}

$reserveOnly = "SELECT public.moti_reserve('`$id'::uuid, 1000) ->> 'status'"
$reserveAndSettle = "SELECT CASE WHEN r ->> 'status' = 'ok' AND public.moti_settle((r ->> 'callId')::uuid, 400) THEN 'ok+settled' ELSE r ->> 'status' END FROM (SELECT public.moti_reserve('`$id'::uuid, 1000) AS r) s"

$afterGate = @'
DO $$
DECLARE
    v_pending INTEGER;
    v_used BIGINT;
BEGIN
    SELECT count(*) INTO v_pending FROM public.moti_calls WHERE state = 'pending';
    SELECT used_micro_usd INTO v_used FROM public.moti_budget_months;
    IF v_pending <> 1 OR v_used <> 1000 THEN
        RAISE EXCEPTION '40 parallel calls: pending %, used % (expected 1 and 1000)', v_pending, v_used;
    END IF;
    PERFORM public.moti_settle(id, 1000) FROM public.moti_calls WHERE state = 'pending';
    UPDATE public.moti_budget_months SET used_micro_usd = 0, requests = 0;
    DELETE FROM public.moti_rate_limits;
    DELETE FROM public.moti_calls;
END;
$$;
SELECT 'moti gate concurrency check passed' AS result;
'@

$afterCycles = @'
DO $$
DECLARE
    v_settled INTEGER;
    v_pending INTEGER;
    v_used BIGINT;
    v_requests INTEGER;
BEGIN
    SELECT count(*) FILTER (WHERE state = 'settled'), count(*) FILTER (WHERE state = 'pending')
    INTO v_settled, v_pending FROM public.moti_calls;
    SELECT used_micro_usd, requests INTO v_used, v_requests FROM public.moti_budget_months;
    IF v_settled < 1 OR v_pending <> 0 OR v_requests <> v_settled OR v_used <> v_settled * 400 THEN
        RAISE EXCEPTION 'parallel reserve+settle cycles: settled %, pending %, requests %, used %', v_settled, v_pending, v_requests, v_used;
    END IF;
END;
$$;
SELECT 'moti accounting under concurrent cycles passed' AS result;
'@

try {
    Invoke-MotiCallsDocker @('run', '--detach', '--name', $containerName, '--network', 'none', '--env', 'POSTGRES_PASSWORD=local-test-only', '--env', "POSTGRES_DB=$database", $image, 'postgres', '-D', '/var/lib/postgresql/data', '-c', 'shared_preload_libraries=supautils', '-c', 'supautils.superuser=supabase_admin', '-c', 'supautils.privileged_role=postgres', '-c', 'supautils.privileged_role_allowed_configs=pgrst.*', '-c', 'supautils.reserved_roles=supabase_admin, authenticator*, authenticated*, anon*, service_role*')
    $ready = $false
    for ($attempt = 0; $attempt -lt 60; $attempt++) {
        & docker exec $containerName pg_isready -h 127.0.0.1 -U postgres -d $database *> $null
        if ($LASTEXITCODE -eq 0) { $ready = $true; break }
        Start-Sleep -Milliseconds 500
    }
    if (-not $ready) { throw 'Isolated PostgreSQL did not become ready within 30 seconds.' }
    Invoke-MotiCallsDocker @('cp', (Join-Path $PSScriptRoot '../migrations'), "${containerName}:/tmp/migrations")
    Invoke-MotiCallsDocker @('cp', (Join-Path $PSScriptRoot 'moti-unconfirmed-calls.sql'), "${containerName}:/tmp/test.sql")
    Invoke-MotiCallsDocker @('exec', $containerName, 'psql', '-X', '-U', 'supabase_admin', '-d', $database, '-v', 'ON_ERROR_STOP=1', '-f', '/tmp/test.sql')
    Invoke-MotiCallsDocker @('exec', $containerName, 'bash', '-c', (Get-MotiParallelScript -First 101 -Last 140 -Statement $reserveOnly))
    Invoke-MotiCallsDocker @('exec', $containerName, 'psql', '-X', '-U', 'supabase_admin', '-d', $database, '-v', 'ON_ERROR_STOP=1', '-c', $afterGate)
    Invoke-MotiCallsDocker @('exec', $containerName, 'bash', '-c', (Get-MotiParallelScript -First 141 -Last 240 -Statement $reserveAndSettle))
    Invoke-MotiCallsDocker @('exec', $containerName, 'psql', '-X', '-U', 'supabase_admin', '-d', $database, '-v', 'ON_ERROR_STOP=1', '-c', $afterCycles)
} finally {
    & docker rm --force --volumes $containerName *> $null
}
