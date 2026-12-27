$ErrorActionPreference = 'Stop'
$migrationRoot = Join-Path $PSScriptRoot '../../migrations'
$image = 'supabase/postgres:17.6.1.063@sha256:178f0976b54a39237096bfa310c1a352dbc82fb1b08dda45cdb8acb5d40c1426'
$database = 'acceptance_erasure_test'

function Invoke-TestDocker {
    param([string[]] $DockerArguments)
    & docker @DockerArguments
    if ($LASTEXITCODE -ne 0) { throw "Docker command failed with exit code $LASTEXITCODE." }
}

$stop = '99999'
$containerName = 'motion-acceptance-erasure-' + [Guid]::NewGuid().ToString('N')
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
    foreach ($file in @('bootstrap.sql', 'replay.sh')) {
        Invoke-TestDocker @('cp', (Join-Path $PSScriptRoot "../child-health-consent/$file"), "${containerName}:/tmp/$file")
    }
    Invoke-TestDocker @('exec', $containerName, 'sh', '-c', 'sed -i "s/\r$//" /tmp/migrations/*.sql /tmp/replay.sh')
    Invoke-TestDocker @('exec', $containerName, 'sh', '/tmp/replay.sh', $database, $stop)
    foreach ($file in @('setup.sql', 'decisions.sql', 'requests.sh', 'history.sh', '../../releases/acceptance-erasure/search.sql', '../../releases/acceptance-erasure/due.sql', '../../releases/notification-objection/history.sql')) {
        Invoke-TestDocker @('cp', (Join-Path $PSScriptRoot $file), "${containerName}:/tmp/$(Split-Path $file -Leaf)")
    }
    Invoke-TestDocker @('exec', $containerName, 'sed', '-i', 's/\r$//', '/tmp/requests.sh', '/tmp/history.sh')
    foreach ($file in @('setup.sql', 'decisions.sql')) {
        Invoke-TestDocker @('exec', $containerName, 'psql', '-X', '-q', '-U', 'supabase_admin', '-d', $database, '-v', 'ON_ERROR_STOP=1', '-f', "/tmp/$file")
    }
    foreach ($file in @('requests.sh', 'history.sh')) {
        Invoke-TestDocker @('exec', $containerName, 'sh', "/tmp/$file", $database)
    }
} finally {
    & docker rm --force --volumes $containerName *> $null
}
