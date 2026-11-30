[CmdletBinding()]
param(
    [ValidateRange(1, 65535)][int]$FrontendPort = 3100,
    [ValidateRange(1, 65535)][int]$BackendPort = 8100
)

$ErrorActionPreference = 'Stop'
$backendPath = Join-Path $PSScriptRoot 'backend'
$frontendPath = Join-Path $PSScriptRoot 'frontend'
$pythonPath = Join-Path $PSScriptRoot '.venv\Scripts\python.exe'
$nextPath = Join-Path $frontendPath 'node_modules\next\dist\bin\next'
$nodePath = (Get-Command node.exe -ErrorAction Stop).Source
$frontendUrl = "http://127.0.0.1:$FrontendPort"
$backendUrl = "http://127.0.0.1:$BackendPort"

if (-not (Test-Path -LiteralPath $pythonPath -PathType Leaf) -or
    -not (Test-Path -LiteralPath $nextPath -PathType Leaf)) {
    throw 'Run .\setup.ps1 first to install the project dependencies.'
}

if ($FrontendPort -eq $BackendPort) {
    throw 'The frontend and backend need different ports.'
}

foreach ($port in @($FrontendPort, $BackendPort)) {
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $connection = $client.ConnectAsync('127.0.0.1', $port)
        try {
            $isListening = $connection.Wait(400) -and $client.Connected
        } catch {
            $isListening = $false
        }
        if ($isListening) {
            throw "Port $port is already in use. Choose a different port with -FrontendPort or -BackendPort."
        }
    } finally {
        $client.Dispose()
    }
}

$logDirectory = Join-Path $PSScriptRoot '.run'
New-Item -ItemType Directory -Force -Path $logDirectory | Out-Null
$backendLog = Join-Path $logDirectory "django-$BackendPort.log"
$backendErrorLog = Join-Path $logDirectory "django-$BackendPort.error.log"
$previousApiUrl = $env:DJANGO_API_URL
$backend = $null

try {
    $backend = Start-Process -FilePath $pythonPath -ArgumentList @('-u', 'manage.py', 'runserver', "127.0.0.1:$BackendPort", '--noreload') `
        -WorkingDirectory $backendPath -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput $backendLog -RedirectStandardError $backendErrorLog

    $deadline = [DateTime]::UtcNow.AddSeconds(15)
    $backendReady = $false
    do {
        if ($backend.HasExited) {
            break
        }
        try {
            $health = Invoke-RestMethod -Uri "$backendUrl/api/health/" -TimeoutSec 2
            $backendReady = $health.status -eq 'ok'
        } catch {
            Start-Sleep -Milliseconds 250
        }
    } until ($backendReady -or [DateTime]::UtcNow -ge $deadline)

    if (-not $backendReady) {
        throw "Django did not start on $backendUrl. See $backendErrorLog."
    }

    $env:DJANGO_API_URL = $backendUrl
    Write-Host "DueDay: $frontendUrl" -ForegroundColor Green
    Write-Host "Django: $backendUrl | log: $backendErrorLog"
    Write-Host 'Press Ctrl+C in this terminal to stop both servers.'

    Push-Location -LiteralPath $frontendPath
    try {
        & $nodePath $nextPath dev --hostname 127.0.0.1 --port $FrontendPort
        if ($LASTEXITCODE -ne 0) {
            throw "Next.js exited with code $LASTEXITCODE."
        }
    } finally {
        Pop-Location
    }
} finally {
    if ($backend -and -not $backend.HasExited) {
        # On Windows the virtual environment launcher may run Python in a child process.
        & taskkill.exe /PID $backend.Id /T /F 2>$null | Out-Null
    }
    $env:DJANGO_API_URL = $previousApiUrl
}
