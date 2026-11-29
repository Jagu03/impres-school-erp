<#
    School ERP - install or update on the school server
    ---------------------------------------------------
    Run as Administrator, from the extracted package folder:
        powershell -ExecutionPolicy Bypass -File .\Install-Server.ps1
        powershell -ExecutionPolicy Bypass -File .\Install-Server.ps1 -SqlServer ".\SQLEXPRESS" -Port 5080 -AllowLan

    What it does (safe to run again for every update):
      1. checks the ASP.NET Core 10 runtime and SQL Server
      2. copies the application to C:\SchoolERP\app (your settings file and data are kept)
      3. first time only: writes appsettings.Production.json with a new random sign-in key
      4. installs the Windows service "SchoolERP" (starts with Windows, restarts if it stops)
         running as the virtual account NT SERVICE\SchoolERP
      5. lets that account create and use the School ERP databases (SQL login, dbcreator)
      6. gives it the data folder (photos), and schedules a nightly backup (21:00)
      7. starts the service and checks it answers on http://localhost:<Port>
    Cloudflare Tunnel (the internet address) is set up separately: see DEPLOY.md.
#>
param(
    [string]$InstallDir = 'C:\SchoolERP\app',
    [string]$DataDir = 'C:\SchoolERP\data',
    [string]$SqlServer = '.\SQLEXPRESS',
    [int]$Port = 5080,
    [switch]$AllowLan,                 # also listen on the network (other PCs in the school) + firewall rule
    [int]$SqlMaxMemoryMB = 0,          # e.g. 1536: cap SQL Server's memory on a small PC (0 = leave as it is)
    [string]$BackupTime = '21:00',
    [switch]$NoBackupTask
)
$ErrorActionPreference = 'Stop'
$service = 'SchoolERP'
$account = "NT SERVICE\$service"
function Step([string]$t) { Write-Host ''; Write-Host "== $t" -ForegroundColor Cyan }
function Sql([string]$query, [string]$db = 'master') {
    $out = & sqlcmd -S $SqlServer -E -d $db -b -l 60 -t 600 -h -1 -W -Q "SET NOCOUNT ON; $query" 2>&1
    if ($LASTEXITCODE) { throw "SQL failed: $($out -join ' ')" }
    return $out
}

# ------------------------------------------------------------------ 0. checks
if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Run this script as Administrator (right-click PowerShell > Run as administrator).'
}
$pkg = Join-Path $PSScriptRoot 'SchoolERP'
if (-not (Test-Path (Join-Path $pkg 'SchoolErp.Api.exe'))) { throw "Application files not found in $pkg. Run the script from the extracted package folder." }

Step 'Checking the ASP.NET Core 10 runtime'
$runtimes = & dotnet --list-runtimes 2>$null
if (-not ($runtimes -match 'Microsoft\.AspNetCore\.App 10\.')) {
    throw 'ASP.NET Core Runtime 10 is not installed. Install the ".NET 10 Hosting Bundle" (or ASP.NET Core Runtime 10) from https://dotnet.microsoft.com/download/dotnet/10.0 and run this script again.'
}
Write-Host '   OK'

Step "Checking SQL Server ($SqlServer)"
if (-not (Get-Command sqlcmd -ErrorAction SilentlyContinue)) { throw 'sqlcmd was not found. Install SQL Server Express with its command-line tools (or "sqlcmd" from Microsoft) first.' }
$version = Sql 'SELECT CAST(SERVERPROPERTY(''ProductVersion'') AS varchar(20)) + '' '' + CAST(SERVERPROPERTY(''Edition'') AS varchar(60))'
Write-Host "   $version"
if ($SqlMaxMemoryMB -gt 0) {
    Sql "EXEC sp_configure 'show advanced options', 1; RECONFIGURE; EXEC sp_configure 'max server memory (MB)', $SqlMaxMemoryMB; RECONFIGURE;" | Out-Null
    Write-Host "   SQL Server memory capped at $SqlMaxMemoryMB MB"
}

# ------------------------------------------------------------------ 1. copy the application
Step "Copying the application to $InstallDir"
if (Get-Service $service -ErrorAction SilentlyContinue) {
    Stop-Service $service -Force -ErrorAction SilentlyContinue
    (Get-Service $service).WaitForStatus('Stopped', [TimeSpan]::FromSeconds(60))
    Write-Host '   service stopped'
}
New-Item -ItemType Directory -Force $InstallDir, $DataDir, "$DataDir\uploads", "$DataDir\backups" | Out-Null
# /MIR mirrors the new version; the server's own settings file is excluded so it is never overwritten or deleted
& robocopy $pkg $InstallDir /MIR /XF appsettings.Production.json /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { throw "Copying failed (robocopy exit code $LASTEXITCODE)." }
Write-Host '   copied'

# ------------------------------------------------------------------ 2. settings (first time only)
$settings = Join-Path $InstallDir 'appsettings.Production.json'
if (-not (Test-Path $settings)) {
    Step 'Writing appsettings.Production.json (first install)'
    $bytes = New-Object byte[] 64
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    $cs = "Server=$SqlServer;Database={0};Trusted_Connection=True;TrustServerCertificate=True;MultipleActiveResultSets=True;Connect Timeout=60"
    $cfg = [ordered]@{
        Urls = $(if ($AllowLan) { "http://0.0.0.0:$Port" } else { "http://localhost:$Port" })
        ConnectionStrings = [ordered]@{ CentralDb = ($cs -f 'SchoolErp_Central') }
        Tenancy = [ordered]@{ TenantConnectionTemplate = $cs }
        Hosting = [ordered]@{ AllowRegistration = $true; AllowStudentDobLogin = $true }
        Storage = [ordered]@{ UploadRoot = "$DataDir\uploads" }
        Jwt = [ordered]@{ Key = [Convert]::ToBase64String($bytes) }
        Logging = [ordered]@{ LogLevel = [ordered]@{ Default = 'Warning'; 'Microsoft.Hosting.Lifetime' = 'Information' } }
    }
    [IO.File]::WriteAllText($settings, ($cfg | ConvertTo-Json -Depth 5), (New-Object Text.UTF8Encoding $false))
    Write-Host "   written with a new random sign-in key. Keep a copy of this file somewhere safe."
} else {
    Write-Host ''
    Write-Host "== Keeping the existing $settings"
}
# ------------------------------------------------------------------ 3. Windows service
Step "Installing the Windows service '$service'"
$exe = Join-Path $InstallDir 'SchoolErp.Api.exe'
if (-not (Get-Service $service -ErrorAction SilentlyContinue)) {
    New-Service -Name $service -BinaryPathName "`"$exe`"" -DisplayName 'School ERP' -StartupType Automatic `
        -Description 'School ERP web application (API and screens). Data: SQL Server databases SchoolErp_*.' | Out-Null
}
& sc.exe config $service obj= $account start= delayed-auto | Out-Null
if ($LASTEXITCODE) { throw "Could not set the service account $account (sc.exe exit code $LASTEXITCODE)." }
# only Administrators, SYSTEM and the service may read the settings (they hold the sign-in key)
& icacls $settings /inheritance:r /grant:r 'Administrators:F' 'SYSTEM:F' "${account}:R" | Out-Null
& sc.exe failure $service reset= 86400 actions= restart/60000/restart/60000/restart/120000 | Out-Null
$sqlService = if ($SqlServer -match '\\(.+)$') { "MSSQL`$$($Matches[1])" } else { 'MSSQLSERVER' }
if (Get-Service $sqlService -ErrorAction SilentlyContinue) { & sc.exe config $service depend= $sqlService | Out-Null; Write-Host "   starts after $sqlService" }
Write-Host "   runs as $account"

# ------------------------------------------------------------------ 4. SQL Server access for the service
Step 'Giving the service access to SQL Server'
Sql @"
IF SUSER_ID(N'$account') IS NULL CREATE LOGIN [$account] FROM WINDOWS;
IF IS_SRVROLEMEMBER(N'dbcreator', N'$account') = 0 ALTER SERVER ROLE dbcreator ADD MEMBER [$account];
"@ | Out-Null
# databases restored from another PC: make the service their owner-level user
$dbs = Sql "SELECT name FROM sys.databases WHERE name LIKE N'SchoolErp[_]%' AND state_desc = N'ONLINE'" | Where-Object { $_ -and $_ -notmatch '^\s*$' }
foreach ($db in $dbs) {
    $db = $db.Trim()
    Sql "IF USER_ID(N'$account') IS NULL CREATE USER [$account] FOR LOGIN [$account]; IF IS_ROLEMEMBER(N'db_owner', N'$account') = 0 ALTER ROLE db_owner ADD MEMBER [$account];" $db | Out-Null
    Write-Host "   $db : db_owner"
}
if (-not $dbs) { Write-Host '   no School ERP databases yet: they are created when the service starts / a school registers' }

# ------------------------------------------------------------------ 5. folders, firewall, backups
Step 'Folders and firewall'
& icacls $DataDir /grant "${account}:(OI)(CI)M" | Out-Null
$sqlAccount = "NT SERVICE\$sqlService"
& icacls "$DataDir\backups" /grant "${sqlAccount}:(OI)(CI)M" 2>$null | Out-Null    # SQL Server writes the .bak files
Write-Host "   $DataDir : photos (uploads) and backups"
if ($AllowLan) {
    if (-not (Get-NetFirewallRule -DisplayName 'School ERP' -ErrorAction SilentlyContinue)) {
        New-NetFirewallRule -DisplayName 'School ERP' -Direction Inbound -Protocol TCP -LocalPort $Port -Action Allow -Profile Domain, Private | Out-Null
    }
    Write-Host "   firewall: port $Port open on Private / Domain networks"
}

if (-not $NoBackupTask) {
    Step "Nightly backup at $BackupTime"
    $backupScript = Join-Path $InstallDir 'Backup-SchoolErp.ps1'
    Copy-Item (Join-Path $PSScriptRoot 'Backup-SchoolErp.ps1') $backupScript -Force
    # the backup runs as SYSTEM, which needs to be allowed to back up every School ERP database
    Sql @"
IF SUSER_ID(N'NT AUTHORITY\SYSTEM') IS NULL CREATE LOGIN [NT AUTHORITY\SYSTEM] FROM WINDOWS;
IF IS_SRVROLEMEMBER(N'sysadmin', N'NT AUTHORITY\SYSTEM') = 0 ALTER SERVER ROLE sysadmin ADD MEMBER [NT AUTHORITY\SYSTEM];
"@ | Out-Null
    $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument ("-NoProfile -ExecutionPolicy Bypass -File `"$backupScript`" " +
        "-SqlServer `"$SqlServer`" -BackupDir `"$DataDir\backups`" -UploadsDir `"$DataDir\uploads`"")
    $trigger = New-ScheduledTaskTrigger -Daily -At $BackupTime
    Register-ScheduledTask -TaskName 'School ERP backup' -Action $action -Trigger $trigger -User 'SYSTEM' -RunLevel Highest -Force `
        -Settings (New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 2)) | Out-Null
    Write-Host "   task 'School ERP backup' -> $DataDir\backups (keeps 14 days)"
}

# ------------------------------------------------------------------ 6. start and check
Step 'Starting School ERP'
Start-Service $service
# with the gateway installed, School ERP listens on its own port and answers only with the gateway's key
$live = Get-Content $settings -Raw -Encoding UTF8 | ConvertFrom-Json
$apiPort = if ([string]$live.Urls -match ':(\d+)') { $Matches[1] } else { $Port }
$head = @{}; if ($live.Gateway.SharedKey) { $head['X-Gateway-Key'] = $live.Gateway.SharedKey; Write-Host '   the gateway is installed: run Install-Gateway.ps1 as well to update it' }
$ok = $false
for ($i = 0; $i -lt 60; $i++) {
    Start-Sleep 5
    try { Invoke-WebRequest "http://localhost:$apiPort/api/registration/config" -Headers $head -UseBasicParsing -TimeoutSec 10 | Out-Null; $ok = $true; break }
    catch { if ((Get-Service $service).Status -ne 'Running') { break } }
}
Write-Host ''
if ($ok) {
    Write-Host "School ERP is running: http://localhost:$Port" -ForegroundColor Green
    if ($AllowLan) { Write-Host "Other PCs in the school: http://$((Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254*' } | Select-Object -First 1).IPAddress):$Port" }
    Write-Host 'Next: register your school (first time), then set "AllowRegistration": false in'
    Write-Host "      $settings and restart the service. Internet access: see DEPLOY.md (Cloudflare Tunnel)."
} else {
    Write-Host 'The service did not answer yet. Look in Event Viewer > Windows Logs > Application (source "SchoolERP")' -ForegroundColor Yellow
    Write-Host "or run it by hand to see the error:  cd $InstallDir; `$env:ASPNETCORE_ENVIRONMENT='Production'; .\SchoolErp.Api.exe"
}
