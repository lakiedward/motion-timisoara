param([string]$Deno='deno',[switch]$Browser)
$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$true
Set-Location "$PSScriptRoot/.."
New-Item -ItemType Directory -Force -Path .tmp | Out-Null
$dir=New-Item -ItemType Directory -Path (".tmp/moti-db-"+[guid]::NewGuid().ToString('N'))
$name="motion-agent-"+[guid]::NewGuid().ToString('N')
function Export-MotiFixture($revision,$paths){
 git -c core.autocrlf=false -c core.eol=lf -C .. archive --output="$dir/input.tar" $revision @paths
 tar -xf "$dir/input.tar" -C $dir
}
$started=$false
try {
Export-MotiFixture 1e85eac8b069fae6483bac8d360b1606395c8c2c @('supabase/functions','supabase/migrations','supabase/tests/child-health-consent')
Export-MotiFixture 1cdfc7f8404e0f2ab28d110341ff833ba83bc380 @('scripts/moti-local/store.ts','supabase/functions/_shared/moti-agent','supabase/functions/mcp')
Export-MotiFixture 244fad4ef4b2e62d5d43c4e167886740ce3aabe7 @('supabase/functions/_shared/moti-agent/interpreter.ts')
Copy-Item scripts/moti-db.driver.ts "$dir/driver.ts"
if (!$Browser) { Copy-Item scripts/moti-db.check.tsx "$dir/db.test.tsx" }
$image='supabase/postgres:17.6.1.063@sha256:178f0976b54a39237096bfa310c1a352dbc82fb1b08dda45cdb8acb5d40c1426'
docker run --pull never --detach --name $name --network none --env "POSTGRES_PASSWORD=$([guid]::NewGuid())" --env POSTGRES_DB=agent_test $image postgres -D /var/lib/postgresql/data -c shared_preload_libraries=pg_cron,pg_net -c cron.database_name=agent_test -c cron.launch_active_jobs=off
$started=$true
 docker cp "$dir/supabase/migrations" "${name}:/tmp/migrations"
 foreach($file in 'bootstrap.sql','replay.sh'){docker cp "$dir/supabase/tests/child-health-consent/$file" "${name}:/tmp/$file"}
 docker cp "$dir/supabase/functions/moti-agent/local.sql" "${name}:/tmp/local.sql"
 docker exec $name sh -c 'until pg_isready -h 127.0.0.1 -U postgres -d agent_test >/dev/null; do sleep 1; done; sh /tmp/replay.sh agent_test 99999 && psql -Xq -U supabase_admin -d agent_test -v ON_ERROR_STOP=1 -f /tmp/local.sql'
 $env:MOTI_CONTAINER=$name
 $env:MOTI_DENO=$Deno
 $env:MOTI_DRIVER="$dir/driver.ts"
 if ($Browser) { node scripts/moti-db.server.mjs } else { npm test -- "$($dir.Name)/db.test.tsx" --testTimeout=90000 }
} finally {
 $env:MOTI_CONTAINER=$null
 $env:MOTI_DRIVER=$null
 $env:MOTI_DENO=$null
 if ($started) { docker rm --force --volumes $name }
 if ($dir.Parent.FullName -eq (Resolve-Path .tmp).Path -and $dir.Name -match '^moti-db-[a-f0-9]{32}$' -and (Resolve-Path -LiteralPath $dir.FullName).Path -eq $dir.FullName) {
   Remove-Item -LiteralPath $dir.FullName -Recurse -Force
 }
}
