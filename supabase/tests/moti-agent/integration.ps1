param([string]$ContainerName,[string]$Deno)
$ErrorActionPreference='Stop'
$root = (Resolve-Path "$PSScriptRoot/../../..").Path
$dir = Join-Path ([IO.Path]::GetTempPath()) ("moti-offline-"+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $dir | Out-Null
try {
    Copy-Item "$root/supabase/functions" "$dir/functions" -Recurse
    $operations = '299dca21258b79e1bf4bd763ce0935213e83664b'
    $planner = '373e9747f1837c2403233bd06b0d61b57d159e87'
    foreach ($commit in @($operations,$planner)) {
        $paths = @('supabase/functions/_shared/moti-agent')
        if ($commit -eq $operations) { $paths += 'supabase/functions/mcp' }
        git -C $root archive --format=tar --output="$dir/shared.tar" $commit @paths
        if ($LASTEXITCODE) {throw "Fetch the pinned operations and Luna branches first"}
        tar -xf "$dir/shared.tar" --strip-components=1 -C $dir
        if ($LASTEXITCODE) {throw 'Cannot stage offline dependencies'}
    }
    Copy-Item "$PSScriptRoot/integration.ts" $dir
    & $Deno run --check --no-lock --node-modules-dir=none --cached-only --allow-run=docker "$dir/integration.ts" $ContainerName
    if ($LASTEXITCODE) {throw 'Offline integration failed'}
} finally {
    if ((Resolve-Path $dir).Path -eq $dir -and (Split-Path $dir -Leaf) -match '^moti-offline-[a-f0-9]{32}$') {
        Remove-Item -LiteralPath $dir -Force -Recurse
    }
}
