param([switch] $Baseline)
$ErrorActionPreference = 'Stop'
$migrationRoot = Join-Path $PSScriptRoot '../../migrations'
$containerName = 'motion-club-approval-gate-' + [Guid]::NewGuid().ToString('N')
$image = 'supabase/postgres:17.6.1.063@sha256:178f0976b54a39237096bfa310c1a352dbc82fb1b08dda45cdb8acb5d40c1426'
$database = 'club_approval_gate_test'

function Invoke-TestDocker {
    param([string[]] $DockerArguments)
    & docker @DockerArguments
    if ($LASTEXITCODE -ne 0) { throw "Docker command failed with exit code $LASTEXITCODE." }
}

try {
    Invoke-TestDocker -DockerArguments @('run', '--detach', '--name', $containerName, '--network', 'none', '--env', 'POSTGRES_PASSWORD=local-test-only', '--env', "POSTGRES_DB=$database", $image, 'postgres', '-D', '/var/lib/postgresql/data', '-c', 'shared_preload_libraries=pg_cron,pg_net', '-c', "cron.database_name=$database", '-c', 'cron.launch_active_jobs=off')
    $ready = $false
    for ($attempt = 0; $attempt -lt 60; $attempt++) {
        & docker exec $containerName pg_isready -h 127.0.0.1 -U postgres -d $database *> $null
        if ($LASTEXITCODE -eq 0) { $ready = $true; break }
        Start-Sleep -Milliseconds 500
    }
    if (-not $ready) { throw 'Isolated PostgreSQL did not become ready within 30 seconds.' }
    Invoke-TestDocker -DockerArguments @('cp', $migrationRoot, "${containerName}:/tmp/migrations")
    foreach ($file in @('bootstrap.sql', 'replay.sh', 'contract.sql')) {
        Invoke-TestDocker -DockerArguments @('cp', (Join-Path $PSScriptRoot $file), "${containerName}:/tmp/$file")
    }
    if ($Baseline) {
        Invoke-TestDocker -DockerArguments @('exec', $containerName, 'rm', '/tmp/migrations/00177_club_approval_gate.sql')
    }
    Invoke-TestDocker -DockerArguments @('exec', $containerName, 'sh', '/tmp/replay.sh', $database)
    if ($Baseline) {
        $output = & docker exec $containerName psql -X -U supabase_admin -d $database -v ON_ERROR_STOP=1 -v baseline=1 -f /tmp/contract.sql 2>&1 | Out-String
        $expected = 'FAILED: 2: anon lists no offer of a pending club'
        if ($LASTEXITCODE -eq 0 -or -not $output.Contains($expected)) {
            Write-Output $output
            throw "Baseline (without 00177) should fail with '$expected'."
        }
        Write-Output "Baseline (without 00177) fails as expected: $expected"
    } else {
        Invoke-TestDocker -DockerArguments @('exec', $containerName, 'psql', '-X', '-U', 'supabase_admin', '-d', $database, '-v', 'ON_ERROR_STOP=1', '-f', '/tmp/contract.sql')
        Write-Output 'All isolated club approval gate SQL tests passed.'
    }
} finally {
    & docker rm --force --volumes $containerName *> $null
}
