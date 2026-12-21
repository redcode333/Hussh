# Records the demo video's crux scenes into demo/recordings/ (see scripts/record-demo.mjs).
# Windows, Node 22.18+, Edge and ffmpeg on PATH. Takes over keyboard and mouse for about 2 minutes.
#
#   powershell -ExecutionPolicy Bypass -File scripts/record-demo.ps1                  all automatic scenes
#   powershell -ExecutionPolicy Bypass -File scripts/record-demo.ps1 clipboard drop   only some
#
# Live scenes: install, agent (no server needed), and setup-judge, judge (a Watchtower demo server that already
# has the user's Gemini key saved: start it yourself and leave it running). hack.md, "Recording guide".
param([Parameter(ValueFromRemainingArguments = $true)][string[]]$Scenes)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

foreach ($tool in 'node', 'ffmpeg') {
  if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) { throw "$tool is not on PATH" }
}
if (-not (Test-Path 'apps/island/out/main/index.js') -or -not (Test-Path 'apps/watchtower/dist/index.html')) {
  npm run build
  if ($LASTEXITCODE -ne 0) { throw 'Build failed' }
}

$needsServer = ($Scenes.Count -eq 0) -or [bool]($Scenes | Where-Object { $_ -notin 'install', 'agent' })
$up = $false
try { $up = (Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 http://127.0.0.1:8080/healthz).StatusCode -eq 200 } catch {}
$server = $null
# The demo server keeps its throwaway database in TEMP; give it its own folder so it is removed even when the server is killed.
$serverTemp = Join-Path ([IO.Path]::GetTempPath()) "hussh-record-server-$PID"
if ($needsServer -and -not $up) {
  New-Item -ItemType Directory -Force $serverTemp | Out-Null
  $oldTemp = $env:TEMP; $env:TEMP = $serverTemp; $env:TMP = $serverTemp
  $server = Start-Process -PassThru -WindowStyle Hidden -FilePath 'node' -ArgumentList 'apps/watchtower/scripts/demo.mjs' `
    -RedirectStandardOutput "$env:TEMP\hussh-record-server.log" -RedirectStandardError "$env:TEMP\hussh-record-server.err"
  $env:TEMP = $oldTemp; $env:TMP = $oldTemp
  for ($i = 0; $i -lt 100 -and -not $up; $i++) {
    Start-Sleep -Milliseconds 300
    try { $up = (Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 http://127.0.0.1:8080/healthz).StatusCode -eq 200 } catch {}
  }
  if (-not $up) { throw 'The Watchtower demo server did not start' }
}

try {
  node scripts/record-demo.mjs @Scenes
  $code = $LASTEXITCODE
} finally {
  if ($server) {
    # The demo server deletes its throwaway database when it stops.
    Get-CimInstance Win32_Process -Filter "ParentProcessId = $($server.Id)" | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue
    Start-Sleep -Milliseconds 500
    Remove-Item -Recurse -Force $serverTemp -ErrorAction SilentlyContinue
  }
}
exit $code
