param([string]$Deno='deno',[switch]$WithPendingTerms)
$ErrorActionPreference = 'Stop'
$migrationRoot = Join-Path $PSScriptRoot '../../migrations'
$containerName = 'motion-agent-' + [Guid]::NewGuid().ToString('N')
$image = 'supabase/postgres:17.6.1.063@sha256:178f0976b54a39237096bfa310c1a352dbc82fb1b08dda45cdb8acb5d40c1426'
$database = 'agent_test'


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
    if ($WithPendingTerms) {
        foreach ($name in @('00206_camp_deposit_terms.sql','00207_camp_terms_revision.sql')) {
            if (Test-Path (Join-Path $migrationRoot ($name.Substring(0,5)+'*'))) {throw 'Migration prefix already present'}
            $source = git -C $migrationRoot show "91d3d92ad728141d329b8d8499b971e9950012d7:supabase/migrations/$name"
            if ($LASTEXITCODE) {throw 'Missing terms revision'}
            $source | docker exec -i $containerName tee "/tmp/migrations/$name" | Out-Null
            if ($LASTEXITCODE) {throw 'Could not stage pending terms'}
        }
    }
    foreach ($file in @('bootstrap.sql', 'replay.sh')) {
        Invoke-TestDocker @('cp', (Join-Path $PSScriptRoot "../child-health-consent/$file"), "${containerName}:/tmp/$file")
    }
    Invoke-TestDocker @('exec', $containerName, 'sh', '-c', 'sed -i "s/\r$//" /tmp/migrations/*.sql /tmp/replay.sh')
    Invoke-TestDocker @('exec', $containerName, 'sh', '/tmp/replay.sh', $database, '99999')
    Invoke-TestDocker @('cp', (Join-Path $PSScriptRoot 'state.sql'), "${containerName}:/tmp/state.sql")
    Invoke-TestDocker @('exec',$containerName,'psql','-X','-q','-U','supabase_admin','-d',$database,'-v','ON_ERROR_STOP=1','-f','/tmp/state.sql')
    Invoke-TestDocker @('cp',(Join-Path $PSScriptRoot 'race.sh'), "${containerName}:/tmp/race.sh")
    Invoke-TestDocker @('exec',$containerName,'sed','-i','s/\r$//','/tmp/race.sh')
    Invoke-TestDocker @('exec',$containerName,'sh','/tmp/race.sh',$database)
    Invoke-TestDocker @('cp',(Join-Path $PSScriptRoot '../../functions/moti-agent/local.sql'), "${containerName}:/tmp/local.sql")
    Invoke-TestDocker @('exec',$containerName,'psql','-X','-q','-U','supabase_admin','-d',$database,'-v','ON_ERROR_STOP=1','-f','/tmp/local.sql')
    & "$PSScriptRoot/integration.ps1" $containerName $Deno
} finally {
    & docker rm --force --volumes $containerName *> $null
}
