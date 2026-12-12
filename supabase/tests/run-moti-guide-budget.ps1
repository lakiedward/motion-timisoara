$ErrorActionPreference = 'Stop'
$containerName = 'motion-moti-guide-budget-' + [Guid]::NewGuid().ToString('N')
$image = 'supabase/postgres:17.6.1.063@sha256:178f0976b54a39237096bfa310c1a352dbc82fb1b08dda45cdb8acb5d40c1426'
$database = 'moti_guide_budget_test'

function Invoke-MotiBudgetDocker {
    param([string[]] $DockerArguments)
    & docker @DockerArguments
    if ($LASTEXITCODE -ne 0) { throw "Docker command failed with exit code $LASTEXITCODE." }
}

$parallel = @'
set -e
for n in $(seq 101 140); do
  id=$(printf '00000000-0000-0000-0000-%012d' "$n")
  psql -X -A -t -U supabase_admin -d moti_guide_budget_test -c "SELECT public.moti_reserve('$id'::uuid, 100000) ->> 'status'" > "/tmp/moti-$n.out" &
done
wait
cat /tmp/moti-*.out | sort | uniq -c
'@ -replace "`r", ''

$final = @'
DO $$
DECLARE
    v_used BIGINT;
    v_requests INTEGER;
    v_slots INTEGER;
BEGIN
    SELECT used_micro_usd, requests INTO v_used, v_requests
    FROM public.moti_budget_months
    WHERE month = date_trunc('month', clock_timestamp() AT TIME ZONE 'Europe/Bucharest')::date;
    SELECT coalesce(sum(day_count), 0) INTO v_slots FROM public.moti_rate_limits;
    IF v_used <> 1000000 OR v_requests <> 10 OR v_slots <> 10 THEN
        RAISE EXCEPTION '40 parallel reservations of 0.10 USD under a 1 USD cap: used %, requests %, rate slots %', v_used, v_requests, v_slots;
    END IF;
END;
$$;
SELECT 'moti budget concurrency check passed' AS result;
'@

try {
    Invoke-MotiBudgetDocker @('run', '--detach', '--name', $containerName, '--network', 'none', '--env', 'POSTGRES_PASSWORD=local-test-only', '--env', "POSTGRES_DB=$database", $image, 'postgres', '-D', '/var/lib/postgresql/data', '-c', 'shared_preload_libraries=supautils', '-c', 'supautils.superuser=supabase_admin', '-c', 'supautils.privileged_role=postgres', '-c', 'supautils.privileged_role_allowed_configs=pgrst.*', '-c', 'supautils.reserved_roles=supabase_admin, authenticator*, authenticated*, anon*, service_role*')
    $ready = $false
    for ($attempt = 0; $attempt -lt 60; $attempt++) {
        & docker exec $containerName pg_isready -h 127.0.0.1 -U postgres -d $database *> $null
        if ($LASTEXITCODE -eq 0) { $ready = $true; break }
        Start-Sleep -Milliseconds 500
    }
    if (-not $ready) { throw 'Isolated PostgreSQL did not become ready within 30 seconds.' }
    Invoke-MotiBudgetDocker @('cp', (Join-Path $PSScriptRoot '../migrations'), "${containerName}:/tmp/migrations")
    Invoke-MotiBudgetDocker @('cp', (Join-Path $PSScriptRoot 'moti-guide-budget.sql'), "${containerName}:/tmp/test.sql")
    Invoke-MotiBudgetDocker @('exec', $containerName, 'psql', '-X', '-U', 'supabase_admin', '-d', $database, '-v', 'ON_ERROR_STOP=1', '-f', '/tmp/test.sql')
    Invoke-MotiBudgetDocker @('exec', $containerName, 'bash', '-c', $parallel)
    Invoke-MotiBudgetDocker @('exec', $containerName, 'psql', '-X', '-U', 'supabase_admin', '-d', $database, '-v', 'ON_ERROR_STOP=1', '-c', $final)
} finally {
    & docker rm --force --volumes $containerName *> $null
}
