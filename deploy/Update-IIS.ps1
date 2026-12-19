<#
    School ERP - update the IIS copy with a new build
    ------------------------------------------------
    Run as Administrator:
        powershell -ExecutionPolicy Bypass -File "D:\ERP School\deploy\Update-IIS.ps1"

    1. builds nothing itself: it publishes the API (which includes the screens already built into wwwroot)
       to a staging folder, unless -Source points at one that is already published
    2. stops the app pool, mirrors the new files into the site folder and starts the pool again
       (the server's appsettings.Production.json, any *.local.json, logs\ and App_Data\ are kept)
    3. checks the site answers
#>
param(
    [string]$Source = '',
    [string]$AppDir = 'D:\IIS\SchoolErp',
    [string]$Name = 'SchoolErp',
    [int]$Port = 8080,
    [string]$Project = (Join-Path $PSScriptRoot '..\backend\SchoolErp.Api\SchoolErp.Api.csproj')
)
$ErrorActionPreference = 'Stop'
function Step([string]$t) { Write-Host ''; Write-Host "== $t" -ForegroundColor Cyan }
if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Run this script as Administrator (right-click PowerShell > Run as administrator).'
}
Import-Module WebAdministration

if (-not $Source) {
    Step 'Publishing the application'
    $Source = Join-Path $env:TEMP 'SchoolErp-iis-stage'
    if (Test-Path $Source) { Remove-Item $Source -Recurse -Force }
    & dotnet publish $Project -c Release -o $Source --nologo -v q
    if ($LASTEXITCODE) { throw "dotnet publish failed (exit code $LASTEXITCODE)." }
}
if (-not (Test-Path (Join-Path $Source 'SchoolErp.Api.dll'))) { throw "No published application in $Source." }
# development and machine-specific settings never go to the server
Remove-Item (Join-Path $Source 'appsettings.Development.json'), (Join-Path $Source 'appsettings.Production.json') -ErrorAction SilentlyContinue

Step "Stopping app pool '$Name'"
if ((Get-WebAppPoolState -Name $Name).Value -ne 'Stopped') { Stop-WebAppPool -Name $Name }
for ($i = 0; $i -lt 30 -and (Get-WebAppPoolState -Name $Name).Value -ne 'Stopped'; $i++) { Start-Sleep 1 }
Start-Sleep 2   # let the worker and the app process release their files
Write-Host '   stopped'

Step "Copying the new version to $AppDir"
& robocopy $Source $AppDir /MIR /XF appsettings.Production.json *.local.json /XD logs App_Data /R:5 /W:2 /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { throw "Copying failed (robocopy exit code $LASTEXITCODE)." }
Write-Host '   copied (settings, logs and App_Data kept)'

Step "Starting app pool '$Name'"
Start-WebAppPool -Name $Name
Start-Website -Name $Name -ErrorAction SilentlyContinue
$ok = $false
for ($i = 0; $i -lt 24; $i++) {
    Start-Sleep 5
    try { Invoke-WebRequest "http://localhost:$Port/api/registration/config" -UseBasicParsing -TimeoutSec 15 | Out-Null; $ok = $true; break } catch { $last = $_.Exception.Message }
}
Write-Host ''
if ($ok) { Write-Host "School ERP is running on IIS: http://localhost:$Port" -ForegroundColor Green }
else { Write-Host "The site did not answer ($last). See Event Viewer > Application (source 'IIS AspNetCore Module V2')." -ForegroundColor Yellow }
