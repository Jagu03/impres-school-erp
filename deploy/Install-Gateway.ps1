<#
    School ERP - install, update or remove the API gateway (optional)
    -----------------------------------------------------------------
    Run as Administrator AFTER Install-Server.ps1, from the extracted package folder:
        powershell -ExecutionPolicy Bypass -File .\Install-Gateway.ps1
        powershell -ExecutionPolicy Bypass -File .\Install-Gateway.ps1 -Remove      (back to how it was)

    The gateway takes the public port (5080); School ERP moves to 127.0.0.1:5090 and accepts only the gateway.
    The internet address / tunnel does not change. IP control starts in TEST mode: nobody is refused.
#>
param(
    [string]$InstallDir = 'C:\SchoolERP\app',
    [string]$GatewayDir = 'C:\SchoolERP\gateway',
    [string]$SqlServer = '.\SQLEXPRESS',
    [int]$ApiPort = 5090,
    [switch]$Remove
)
$ErrorActionPreference = 'Stop'
$service = 'SchoolERPGateway'; $account = "NT SERVICE\$service"; $apiAccount = 'NT SERVICE\SchoolERP'
$state = Join-Path $env:ProgramData 'SchoolERP'
function Step([string]$t) { Write-Host ''; Write-Host "== $t" -ForegroundColor Cyan }
function Sql([string]$query, [string]$db = 'master') {
    $out = & sqlcmd -S $SqlServer -E -d $db -b -l 60 -t 600 -h -1 -W -Q "SET NOCOUNT ON; $query"
    if ($LASTEXITCODE) { throw "SQL failed: $($out -join ' ')" }
    return $out
}
function Save-Json($obj, [string]$path) { [IO.File]::WriteAllText($path, ($obj | ConvertTo-Json -Depth 12), (New-Object Text.UTF8Encoding $false)) }
function Set-Prop($obj, [string]$name, $value) { $obj | Add-Member -NotePropertyName $name -NotePropertyValue $value -Force }
function New-Key { $b = New-Object byte[] 48; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b) }
function Wait-Url([string]$url) { for ($i = 0; $i -lt 48; $i++) { try { Invoke-WebRequest $url -UseBasicParsing -TimeoutSec 8 | Out-Null; return $true } catch { Start-Sleep 5 } } return $false }

if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'Run this script as Administrator.' }
$settings = Join-Path $InstallDir 'appsettings.Production.json'
if (-not (Test-Path $settings)) { throw "School ERP is not installed in $InstallDir. Run Install-Server.ps1 first." }
$before = Join-Path $InstallDir 'appsettings.Production.before-gateway.json'
$gwSettings = Join-Path $GatewayDir 'appsettings.Production.json'

if ($Remove) {
    Step 'Removing the gateway'
    $cfg = Get-Content $settings -Raw -Encoding UTF8 | ConvertFrom-Json
    $urls = if (Test-Path $gwSettings) { (Get-Content $gwSettings -Raw -Encoding UTF8 | ConvertFrom-Json).Urls } else { 'http://localhost:5080' }
    if (Get-Service $service -ErrorAction SilentlyContinue) { Stop-Service $service -Force; & sc.exe delete $service | Out-Null }
    Set-Prop $cfg 'Urls' $urls
    Set-Prop $cfg 'Gateway' ([pscustomobject]@{ SharedKey = '' })
    Save-Json $cfg $settings
    Restart-Service SchoolERP
    Write-Host "School ERP answers on $urls again. The monitoring database was kept." -ForegroundColor Green
    return
}

$pkg = Join-Path $PSScriptRoot 'Gateway'
if (-not (Test-Path (Join-Path $pkg 'SchoolErp.Gateway.exe'))) { throw "Gateway files not found in $pkg." }

Step "Copying the gateway to $GatewayDir"
if (Get-Service $service -ErrorAction SilentlyContinue) { Stop-Service $service -Force; (Get-Service $service).WaitForStatus('Stopped', [TimeSpan]::FromSeconds(60)) }
New-Item -ItemType Directory -Force $GatewayDir, $state | Out-Null
& robocopy $pkg $GatewayDir /MIR /XF appsettings.Production.json /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { throw "Copying failed (robocopy exit code $LASTEXITCODE)." }

Step 'Windows service'
if (-not (Get-Service $service -ErrorAction SilentlyContinue)) {
    New-Service -Name $service -BinaryPathName "`"$(Join-Path $GatewayDir 'SchoolErp.Gateway.exe')`"" -DisplayName 'School ERP Gateway' -StartupType Automatic -Description 'School ERP gateway: request monitor and IP control.' | Out-Null
}
& sc.exe config $service obj= $account start= delayed-auto | Out-Null
if ($LASTEXITCODE) { throw "Could not set the service account $account." }
& sc.exe failure $service reset= 86400 actions= restart/10000/restart/30000/restart/60000 | Out-Null

Step 'Settings'
$cfg = Get-Content $settings -Raw -Encoding UTF8 | ConvertFrom-Json
if (-not (Test-Path $gwSettings)) {
    Copy-Item $settings $before -Force
    $monitor = "Server=$SqlServer;Database=SchoolErp_Monitor;Trusted_Connection=True;TrustServerCertificate=True;Connect Timeout=15"
    $shared = New-Key
    $gw = [ordered]@{
        Urls = $cfg.Urls
        Gateway = [ordered]@{ ApiAddress = "http://localhost:$ApiPort"; SharedKey = $shared; UnlockFile = "$state\ip-unlock.flag"; RuleCacheFile = "$state\gateway-ip-rules.json" }
        ConnectionStrings = [ordered]@{ MonitorDb = $monitor }
        Jwt = [ordered]@{ Key = $cfg.Jwt.Key }
        Logging = [ordered]@{ LogLevel = [ordered]@{ Default = 'Warning'; 'Microsoft.Hosting.Lifetime' = 'Information' } }
    }
    Save-Json $gw $gwSettings
    Set-Prop $cfg 'Urls' "http://localhost:$ApiPort"
    Set-Prop $cfg 'Gateway' ([pscustomobject]@{ SharedKey = $shared; UnlockFile = "$state\ip-unlock.flag" })
    Set-Prop $cfg.ConnectionStrings 'MonitorDb' $monitor
    Save-Json $cfg $settings
    Write-Host "   written (earlier settings kept in ${before}: protect or delete it, it holds the sign-in key)"
} else {
    # an update: the sign-in key must stay the same in both
    $gw = Get-Content $gwSettings -Raw -Encoding UTF8 | ConvertFrom-Json
    Set-Prop $gw.Jwt 'Key' $cfg.Jwt.Key
    Save-Json $gw $gwSettings
    if ($cfg.Gateway.SharedKey -ne $gw.Gateway.SharedKey) {     # reinstalled after -Remove
        Set-Prop $cfg 'Urls' "http://localhost:$ApiPort"
        Set-Prop $cfg 'Gateway' ([pscustomobject]@{ SharedKey = $gw.Gateway.SharedKey; UnlockFile = $gw.Gateway.UnlockFile })
        Save-Json $cfg $settings
    }
}
& icacls $gwSettings /inheritance:r /grant:r 'Administrators:F' 'SYSTEM:F' "${account}:R" | Out-Null
& icacls $settings /inheritance:r /grant:r 'Administrators:F' 'SYSTEM:F' "${apiAccount}:R" | Out-Null
if (Test-Path $before) { & icacls $before /inheritance:r /grant:r 'Administrators:F' 'SYSTEM:F' | Out-Null }
# only Administrators may create the emergency unlock file
& icacls $state /inheritance:r /grant:r 'Administrators:(OI)(CI)F' 'SYSTEM:(OI)(CI)F' "${account}:(OI)(CI)M" "${apiAccount}:(OI)(CI)RX" | Out-Null

Step 'Restarting School ERP (creates the monitoring database)'
Restart-Service SchoolERP -Force
$made = $false
for ($i = 0; $i -lt 36 -and -not $made; $i++) { Start-Sleep 5; $made = [string](Sql "SELECT CASE WHEN DB_ID(N'SchoolErp_Monitor') IS NULL THEN 'no' ELSE 'yes' END") -match 'yes' }
if (-not $made) { throw 'The monitoring database was not created. Look in Event Viewer (source SchoolERP). Undo: Install-Gateway.ps1 -Remove' }
Start-Sleep 15
Sql "IF SUSER_ID(N'$account') IS NULL CREATE LOGIN [$account] FROM WINDOWS;" | Out-Null
Sql "IF USER_ID(N'$account') IS NULL CREATE USER [$account] FOR LOGIN [$account]; IF SCHEMA_ID(N'Monitor') IS NOT NULL GRANT EXECUTE ON SCHEMA::Monitor TO [$account];" 'SchoolErp_Monitor' | Out-Null
Write-Host '   the gateway may only run the Monitor procedures; it has no access to school data'

Step 'Starting the gateway'
Start-Service $service
$port = ([regex]':(\d+)').Matches([string](Get-Content $gwSettings -Raw | ConvertFrom-Json).Urls)[0].Groups[1].Value
if (Wait-Url "http://localhost:$port/api/registration/config") {
    Write-Host "Ready: http://localhost:$port (through the gateway). Sign in > Administration > Security & Monitoring." -ForegroundColor Green
} else {
    Write-Host 'The gateway did not answer. Undo with:  .\Install-Gateway.ps1 -Remove' -ForegroundColor Yellow
}
