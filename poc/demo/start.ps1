# Start the local role-play site at http://localhost:8787. Add -Reset to begin again with an empty database.
param([switch]$Reset)
$ErrorActionPreference = "Stop"
$root = (Resolve-Path "$PSScriptRoot\..\..").Path
$demo = "$root\.ltd-local\demo"
$env:CI = "1"
$env:WRANGLER_SEND_METRICS = "false"
Set-Location $root
if (-not (Test-Path "$demo\sandbox")) { throw "No sandbox. Run: python poc/demo/make_sandbox.py $demo\bkgr $demo\sandbox" }
if (-not (Test-Path "$root\dist")) { npm run build }
if ($Reset -and (Test-Path "$demo\state")) { Remove-Item -Recurse -Force "$demo\state" }
npx wrangler d1 migrations apply ltd-demo --local -c poc/demo/wrangler.jsonc --persist-to "$demo\state"
$sandbox = ("$demo\sandbox") -replace "\\", "/"
npx wrangler dev -c poc/demo/wrangler.jsonc --persist-to "$demo\state" --ip 127.0.0.1 --port 8787 --var "SANDBOX_PATH:$sandbox"
