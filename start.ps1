$ErrorActionPreference = 'Stop'
$taskRoot = $PSScriptRoot
if (Test-Path -LiteralPath (Join-Path $taskRoot 'portable.flag')) {
    $env:XUEXI_DATA = Join-Path $taskRoot 'data'
    $env:XUEXI_PORT = '18764'
}
$port = 18763
if ($env:XUEXI_PORT) { $port = [int]$env:XUEXI_PORT }
$address = "http://127.0.0.1:$port"
try {
    $bundledNode = Join-Path $taskRoot 'runtime\node.exe'
    if (Test-Path -LiteralPath $bundledNode) { $node = $bundledNode }
    else { $node = (Get-Command node.exe -ErrorAction Stop).Source }
    $running = $false
    try {
        $state = Invoke-RestMethod -Uri "$address/api/state" -Headers @{ 'X-Xuexi-Drive' = '1' } -TimeoutSec 2
        $running = $state.app -eq 'XuexiDrive'
    } catch {}
    if (-not $running) {
        if (-not (Test-Path -LiteralPath (Join-Path $taskRoot 'node_modules/playwright-core/package.json'))) {
            $npm = (Get-Command npm.cmd -ErrorAction Stop).Source
            Push-Location -LiteralPath $taskRoot
            try { & $npm ci --no-fund --no-audit; if ($LASTEXITCODE -ne 0) { throw 'npm ci failed. Check your network and try again.' } }
            finally { Pop-Location }
        }
        if ($env:XUEXI_DATA) { $logDir = $env:XUEXI_DATA }
        else { $logDir = Join-Path $env:LOCALAPPDATA 'XuexiDrive' }
        New-Item -ItemType Directory -Path $logDir -Force | Out-Null
        $serverFile = Join-Path $taskRoot 'server.js'
        Start-Process -FilePath $node -ArgumentList @('"' + $serverFile + '"') -WorkingDirectory $taskRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $logDir 'server.log') -RedirectStandardError (Join-Path $logDir 'error.log') | Out-Null
        for ($i = 0; $i -lt 60; $i++) {
            Start-Sleep -Milliseconds 250
            try {
                $state = Invoke-RestMethod -Uri "$address/api/state" -Headers @{ 'X-Xuexi-Drive' = '1' } -TimeoutSec 1
                if ($state.app -eq 'XuexiDrive') { $running = $true; break }
            } catch {}
        }
        if (-not $running) { throw "Server did not start. See $logDir\error.log" }
    }
    Start-Process $address
} catch {
    Add-Type -AssemblyName System.Windows.Forms
    [System.Windows.Forms.MessageBox]::Show($_.Exception.Message, 'XuexiDrive - startup failed') | Out-Null
    exit 1
}
