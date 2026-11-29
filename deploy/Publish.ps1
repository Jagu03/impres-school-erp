<#
    School ERP - build a package to install on the school server
    ------------------------------------------------------------
    Run on the development PC:
        powershell -ExecutionPolicy Bypass -File "D:\ERP School\deploy\Publish.ps1"

    Builds the React screens into the API's wwwroot, publishes the API (Release, needs the ASP.NET Core 10 runtime
    on the server) and writes deploy\out\SchoolERP-<date>.zip containing:
        SchoolERP\                      the application (API + screens + database scripts)
        Gateway\                        the API gateway (request monitor, IP control)
        Install-Gateway.ps1             installs / updates / removes the gateway (optional)
        Install-Server.ps1              installs / updates it on the server
        Backup-SchoolErp.ps1            nightly backup of the databases and photos
        appsettings.Production.sample.json
        DEPLOY.md                       the hosting guide
    Copy the zip to the server, extract it, and run Install-Server.ps1 there.
#>
param(
    [string]$Out = (Join-Path $PSScriptRoot 'out')
)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$stamp = Get-Date -Format 'yyyyMMdd-HHmm'
$stage = Join-Path $Out "SchoolERP-$stamp"

Write-Host '1/4  Building the screens (npm run build)...'
Push-Location (Join-Path $root 'frontend')
try {
    if (-not (Test-Path 'node_modules')) { npm install --no-audit --no-fund; if ($LASTEXITCODE) { throw 'npm install failed' } }
    npm run build; if ($LASTEXITCODE) { throw 'npm run build failed' }
} finally { Pop-Location }

Write-Host '2/4  Publishing the API (dotnet publish, Release)...'
$app = Join-Path $stage 'SchoolERP'
dotnet publish (Join-Path $root 'backend\SchoolErp.Api\SchoolErp.Api.csproj') -c Release -o $app --nologo -v q
if ($LASTEXITCODE) { throw 'dotnet publish failed' }

$gw = Join-Path $stage 'Gateway'
dotnet publish (Join-Path $root 'backend\SchoolErp.Gateway\SchoolErp.Gateway.csproj') -c Release -o $gw --nologo -v q
if ($LASTEXITCODE) { throw 'dotnet publish (gateway) failed' }

# never ship development or machine-specific settings; the server keeps its own appsettings.Production.json
Remove-Item (Join-Path $app 'appsettings.Development.json'), (Join-Path $app 'appsettings.Production.json') -ErrorAction SilentlyContinue
foreach ($must in 'SchoolErp.Api.exe', 'wwwroot\index.html', 'Database\School\04_MergeProcedures.sql', 'Database\Monitor\01_Monitor.sql', 'Database\Central\01_Central.sql') {
    if (-not (Test-Path (Join-Path $app $must))) { throw "The package is missing $must" }
}

Write-Host '3/4  Adding the install scripts and guide...'
foreach ($f in 'Install-Server.ps1', 'Install-Gateway.ps1', 'Backup-SchoolErp.ps1', 'appsettings.Production.sample.json', 'DEPLOY.md') {
    Copy-Item (Join-Path $PSScriptRoot $f) $stage
}

Write-Host '4/4  Zipping...'
$zip = "$stage.zip"
Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $zip -Force
$mb = [math]::Round((Get-Item $zip).Length / 1MB, 1)
Write-Host ''
Write-Host "Package ready: $zip ($mb MB)"
Write-Host 'Copy it to the server, extract it, then run (as Administrator):'
Write-Host '    powershell -ExecutionPolicy Bypass -File .\Install-Server.ps1'
