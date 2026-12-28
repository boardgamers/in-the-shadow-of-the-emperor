<#
  Runs "In the Shadow of the Emperor" locally in your browser.

  Usage:
    .\play.ps1            # dev server with live reload (default)
    .\play.ps1 -Build     # production build, then serve it (closer to what players get)
    .\play.ps1 -Port 4000 # use another port

  The local app (viewer/src/local.ts) imports the engine source directly,
  so the engine does not need to be built first.
#>
param(
  [switch]$Build,
  [int]$Port = 3000
)

$ErrorActionPreference = 'Stop'
$viewerDir = Join-Path $PSScriptRoot 'viewer'

if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
  Write-Host 'Node.js (npm) was not found. Install it from https://nodejs.org and try again.' -ForegroundColor Red
  exit 1
}

Push-Location $viewerDir
try {
  if (-not (Test-Path (Join-Path $viewerDir 'node_modules\.bin\vite.cmd'))) {
    Write-Host 'Installing viewer dependencies...' -ForegroundColor Cyan
    npm install
    if ($LASTEXITCODE -ne 0) { throw 'npm install failed.' }
  }

  $url = "http://localhost:$Port/"

  # Open the browser once the server answers (runs in the background).
  Start-Job -ArgumentList $url -ScriptBlock {
    param($u)
    for ($i = 0; $i -lt 60; $i++) {
      try { Invoke-WebRequest -Uri $u -UseBasicParsing -TimeoutSec 1 | Out-Null; Start-Process $u; return } catch { Start-Sleep -Milliseconds 500 }
    }
  } | Out-Null

  if ($Build) {
    Write-Host 'Building the game...' -ForegroundColor Cyan
    npx vite build
    if ($LASTEXITCODE -ne 0) { throw 'Build failed.' }
    Write-Host "Serving at $url  (press Ctrl+C to stop)" -ForegroundColor Green
    npx vite preview --port $Port --strictPort
  }
  else {
    Write-Host "Starting the game at $url  (press Ctrl+C to stop)" -ForegroundColor Green
    npx vite --port $Port --strictPort
  }
}
finally {
  Get-Job | Remove-Job -Force -ErrorAction SilentlyContinue
  Pop-Location
}
