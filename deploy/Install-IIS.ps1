<#
    School ERP - host the published application on IIS
    --------------------------------------------------
    Run as Administrator, after installing the ".NET 10 Hosting Bundle":
        powershell -ExecutionPolicy Bypass -File "D:\ERP School\deploy\Install-IIS.ps1"
        powershell -ExecutionPolicy Bypass -File .\Install-IIS.ps1 -Port 8080 -AllowLan

    The application folder must already hold a published copy (dotnet publish) with its own
    appsettings.Production.json (sign-in key, SQL Server, upload folder). Safe to run again.

    What it does:
      1. checks the ASP.NET Core Module for IIS (installed by the Hosting Bundle)
      2. creates the application pool "SchoolErp" (No Managed Code, never idles out)
      3. lets IIS AppPool\SchoolErp create and use the School ERP databases (SQL login, dbcreator, db_owner)
      4. gives it the application folder (read), the logs and upload folders (modify);
         only Administrators, SYSTEM and the pool may read appsettings.Production.json
      5. creates the IIS site "SchoolErp" on http://*:<Port> and starts it
      6. optional -AllowLan: opens the port in Windows Firewall for Private / Domain networks
      7. checks the site answers
#>
param(
    [string]$AppDir = 'D:\IIS\SchoolErp',
    [string]$DataDir = 'D:\IIS\SchoolErp-data',
    [string]$SqlServer = 'DESKTOP-BOS5QL8\SQL2022',
    [string]$Name = 'SchoolErp',
    [int]$Port = 8080,
    [switch]$AllowLan
)
$ErrorActionPreference = 'Stop'
$account = "IIS AppPool\$Name"
function Step([string]$t) { Write-Host ''; Write-Host "== $t" -ForegroundColor Cyan }
function Sql([string]$query, [string]$db = 'master') {
    $out = & sqlcmd -S $SqlServer -E -d $db -b -l 60 -t 600 -h -1 -W -Q "SET NOCOUNT ON; $query" 2>&1
    if ($LASTEXITCODE) { throw "SQL failed: $($out -join ' ')" }
    return $out
}

# ------------------------------------------------------------------ 1. checks
if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Run this script as Administrator (right-click PowerShell > Run as administrator).'
}
Step 'Checking IIS and the ASP.NET Core Module'
if (-not (Get-Service W3SVC -ErrorAction SilentlyContinue)) { throw 'IIS is not installed (Windows Features > Internet Information Services).' }
if (-not ((Test-Path "$env:ProgramFiles\IIS\Asp.Net Core Module\V2\aspnetcorev2.dll") -or (Test-Path "$env:windir\System32\inetsrv\aspnetcorev2.dll"))) {
    throw 'The ASP.NET Core Module for IIS is missing. Install the ".NET 10 Hosting Bundle" from https://dotnet.microsoft.com/download/dotnet/10.0, run "iisreset", then run this script again.'
}
if (-not (Test-Path (Join-Path $AppDir 'SchoolErp.Api.dll'))) { throw "No published application in $AppDir (run dotnet publish first)." }
$settings = Join-Path $AppDir 'appsettings.Production.json'
if (-not (Test-Path $settings)) { throw "$settings is missing (it holds the sign-in key and SQL Server settings)." }
Write-Host '   OK'
Import-Module WebAdministration

# ------------------------------------------------------------------ 2. application pool
Step "Application pool '$Name'"
$pool = "IIS:\AppPools\$Name"
if (-not (Test-Path $pool)) { New-WebAppPool -Name $Name | Out-Null; Write-Host '   created' }
Set-ItemProperty $pool -Name managedRuntimeVersion -Value ''                     # No Managed Code
Set-ItemProperty $pool -Name managedPipelineMode -Value 'Integrated'
Set-ItemProperty $pool -Name processModel.identityType -Value 'ApplicationPoolIdentity'
Set-ItemProperty $pool -Name processModel.loadUserProfile -Value $true
Set-ItemProperty $pool -Name processModel.idleTimeout -Value ([TimeSpan]::Zero)   # first sign-in of the day is not slow
Set-ItemProperty $pool -Name startMode -Value 'AlwaysRunning'
Write-Host "   runs as $account"

# ------------------------------------------------------------------ 3. SQL Server
Step "Giving $account access to SQL Server ($SqlServer)"
Sql @"
IF SUSER_ID(N'$account') IS NULL CREATE LOGIN [$account] FROM WINDOWS;
IF IS_SRVROLEMEMBER(N'dbcreator', N'$account') = 0 ALTER SERVER ROLE dbcreator ADD MEMBER [$account];
"@ | Out-Null
$dbs = Sql "SELECT name FROM sys.databases WHERE name LIKE N'SchoolErp[_]%' AND state_desc = N'ONLINE'" | Where-Object { $_ -and $_ -notmatch '^\s*$' }
foreach ($db in $dbs) {
    $db = $db.Trim()
    Sql "IF USER_ID(N'$account') IS NULL CREATE USER [$account] FOR LOGIN [$account]; IF IS_ROLEMEMBER(N'db_owner', N'$account') = 0 ALTER ROLE db_owner ADD MEMBER [$account];" $db | Out-Null
    Write-Host "   $db : db_owner"
}

# ------------------------------------------------------------------ 4. folders
Step 'Folders'
New-Item -ItemType Directory -Force (Join-Path $AppDir 'logs'), (Join-Path $DataDir 'uploads') | Out-Null
& icacls $AppDir /grant "${account}:(OI)(CI)RX" | Out-Null
& icacls (Join-Path $AppDir 'logs') /grant "${account}:(OI)(CI)M" | Out-Null
& icacls $DataDir /grant "${account}:(OI)(CI)M" | Out-Null
& icacls $settings /inheritance:r /grant:r 'Administrators:F' 'SYSTEM:F' "${account}:R" | Out-Null
Write-Host "   $AppDir : read;  logs, $DataDir : modify;  settings file locked down"

# ------------------------------------------------------------------ 5. site
Step "IIS site '$Name' on port $Port"
if (Get-Website -Name $Name) {
    Set-ItemProperty "IIS:\Sites\$Name" -Name physicalPath -Value $AppDir
    Set-ItemProperty "IIS:\Sites\$Name" -Name applicationPool -Value $Name
    Write-Host '   updated'
} else {
    if (Get-WebBinding -Port $Port) { throw "Port $Port is already used by another IIS site. Run again with -Port <another port>." }
    New-Website -Name $Name -PhysicalPath $AppDir -ApplicationPool $Name -Port $Port -IPAddress '*' | Out-Null
    Write-Host '   created'
}
Restart-WebAppPool -Name $Name -ErrorAction SilentlyContinue
Start-Website -Name $Name -ErrorAction SilentlyContinue

if ($AllowLan) {
    if (-not (Get-NetFirewallRule -DisplayName "School ERP (IIS $Port)" -ErrorAction SilentlyContinue)) {
        New-NetFirewallRule -DisplayName "School ERP (IIS $Port)" -Direction Inbound -Protocol TCP -LocalPort $Port -Action Allow -Profile Domain, Private | Out-Null
    }
    Write-Host "   firewall: port $Port open on Private / Domain networks"
}

# ------------------------------------------------------------------ 6. check
Step 'Checking the site'
$ok = $false
for ($i = 0; $i -lt 24; $i++) {
    Start-Sleep 5
    try { Invoke-WebRequest "http://localhost:$Port/api/registration/config" -UseBasicParsing -TimeoutSec 15 | Out-Null; $ok = $true; break } catch { $last = $_.Exception.Message }
}
Write-Host ''
if ($ok) {
    Write-Host "School ERP is running on IIS: http://localhost:$Port" -ForegroundColor Green
    if ($AllowLan) { Write-Host "Other PCs: http://$((Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254*' } | Select-Object -First 1).IPAddress):$Port" }
} else {
    Write-Host "The site did not answer ($last)." -ForegroundColor Yellow
    Write-Host "Look in Event Viewer > Windows Logs > Application (source 'IIS AspNetCore Module V2'), or set"
    Write-Host "stdoutLogEnabled=""true"" in $AppDir\web.config and read $AppDir\logs."
}
