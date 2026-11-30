[CmdletBinding()]
param(
    [switch]$WithDemo
)

$ErrorActionPreference = 'Stop'
$backendPath = Join-Path $PSScriptRoot 'backend'
$frontendPath = Join-Path $PSScriptRoot 'frontend'
$venvPath = Join-Path $PSScriptRoot '.venv'
$pythonPath = Join-Path $venvPath 'Scripts\python.exe'
$npmPath = (Get-Command npm.cmd -ErrorAction Stop).Source

function Invoke-Step {
    param(
        [Parameter(Mandatory)][string]$Name,
        [Parameter(Mandatory)][scriptblock]$Command
    )

    Write-Host $Name -ForegroundColor Cyan
    & $Command
    if ($LASTEXITCODE -ne 0) {
        throw "$Name failed with exit code $LASTEXITCODE."
    }
}

if (-not (Test-Path -LiteralPath $pythonPath -PathType Leaf)) {
    $pythonLauncher = Get-Command py.exe -ErrorAction SilentlyContinue
    if ($pythonLauncher) {
        Invoke-Step 'Creating the Python environment' { & $pythonLauncher.Source -3 -m venv $venvPath }
    } else {
        $pythonLauncher = Get-Command python.exe -ErrorAction Stop
        Invoke-Step 'Creating the Python environment' { & $pythonLauncher.Source -m venv $venvPath }
    }
}

Push-Location -LiteralPath $backendPath
try {
    Invoke-Step 'Installing Django dependencies' { & $pythonPath -m pip install -r requirements.txt }
    Invoke-Step 'Applying database migrations' { & $pythonPath manage.py migrate }
    if ($WithDemo) {
        Invoke-Step 'Adding demo bills' { & $pythonPath manage.py seed_demo }
    }
} finally {
    Pop-Location
}

Push-Location -LiteralPath $frontendPath
try {
    if (Test-Path -LiteralPath 'package-lock.json' -PathType Leaf) {
        Invoke-Step 'Installing Next.js dependencies' { & $npmPath ci }
    } else {
        Invoke-Step 'Installing Next.js dependencies' { & $npmPath install }
    }
} finally {
    Pop-Location
}

Write-Host 'Setup is complete. Run .\start.ps1 to open DueDay locally.' -ForegroundColor Green
