<#
    School ERP on IIS - put the API gateway (request monitor and IP control) in front of the IIS site
    ---------------------------------------------------------------------------------------------------
    For a PC where School ERP runs as an IIS site (Install-Gateway.ps1 is for the Windows-service install).
    Run once in an Administrator PowerShell:
        powershell -ExecutionPolicy Bypass -File "D:\ERP School\deploy\Install-Gateway-IIS.ps1"
        powershell -ExecutionPolicy Bypass -File "D:\ERP School\deploy\Install-Gateway-IIS.ps1" -Remove    (back to how it was)

      before:  browser / tunnel -> IIS site (port 8080)
      after:   browser / tunnel -> gateway service (port 8080) -> IIS site (127.0.0.1:5090, this PC only)

    * The address stays http://localhost:8080 (and the tunnel keeps working); every request is recorded in SchoolErp_Monitor.
    * The site then accepts only requests that come through the gateway (shared key).
    * IP control stays in TEST mode unless you change it: nobody is refused.
    * Secrets (sign-in key, shared key) are copied between the settings files, never shown.
    * Updating the site later (publish + robocopy with /XF appsettings*.json) keeps working as before.
#>
param(
    [string]$SiteName = 'SchoolErp',
    [string]$SitePath = 'D:\IIS\SchoolErp',
    [string]$GatewayDir = 'D:\IIS\SchoolErp-gateway',
    [string]$SqlServer = 'DESKTOP-BOS5QL8\SQL2022',
    [int]$PublicPort = 8080,
    [int]$ApiPort = 5090,
    [switch]$Remove
)
$ErrorActionPreference = 'Stop'
$service = 'SchoolERPGateway'; $account = "NT SERVICE\$service"
$appcmd = "$env:windir\system32\inetsrv\appcmd.exe"
$state = Join-Path $env:ProgramData 'SchoolERP'
$settings = Join-Path $SitePath 'appsettings.Production.json'
$before = Join-Path $SitePath 'appsettings.Production.before-gateway.json'
$gwSettings = Join-Path $GatewayDir 'appsettings.Production.json'
$bindingFile = Join-Path $GatewayDir 'iis-binding-before.txt'
function Step([string]$t) { Write-Host ''; Write-Host "== $t" -ForegroundColor Cyan }
function Sql([string]$query, [string]$db = 'master') {
    $out = & sqlcmd -S $SqlServer -E -C -d $db -b -l 60 -h -1 -W -Q "SET NOCOUNT ON; $query"
    if ($LASTEXITCODE) { throw "SQL failed: $($out -join ' ')" }
    return $out
}
function Save-Json($obj, [string]$path) { [IO.File]::WriteAllText($path, ($obj | ConvertTo-Json -Depth 12), (New-Object Text.UTF8Encoding $false)) }
function Set-Prop($obj, [string]$name, $value) { $obj | Add-Member -NotePropertyName $name -NotePropertyValue $value -Force }
function New-Key { $b = New-Object byte[] 48; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b) }
function Get-Code([string]$url, [hashtable]$headers = @{}) {
    try { (Invoke-WebRequest $url -UseBasicParsing -TimeoutSec 10 -Headers $headers).StatusCode } catch { if ($_.Exception.Response) { [int]$_.Exception.Response.StatusCode } else { 0 } }
}
function Wait-Ok([string]$url) { for ($i = 0; $i -lt 30; $i++) { if ((Get-Code $url) -eq 200) { return $true }; Start-Sleep 3 }; return $false }
function Set-Binding([string]$b) {
    & $appcmd set site /site.name:$SiteName "/bindings:$b" | Out-Null
    if ($LASTEXITCODE) { throw "Could not set the IIS binding of $SiteName to $b." }
}
function Get-Binding { ((& $appcmd list site /site.name:$SiteName /text:bindings) -join '').Trim() }

# what this run shows is also kept in a log next to the gateway (it never shows a secret)
$log = Join-Path $GatewayDir 'install-log.txt'
try { Start-Transcript -Path $log -Append | Out-Null } catch { }
trap { Write-Host "STOPPED: $($_.Exception.Message)" -ForegroundColor Red; try { Stop-Transcript | Out-Null } catch { }; break }
Write-Host "Install-Gateway-IIS $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')$(if ($Remove) { ' -Remove' })"

if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'Run this script in an Administrator PowerShell.' }
if (-not (Test-Path $appcmd)) { throw 'IIS is not installed on this PC.' }
if (-not (Test-Path $settings)) { throw "School ERP settings not found: $settings" }
# the IIS site: by name, else the site whose folder is $SitePath
$names = @(& $appcmd list site /text:name)
if ($names -notcontains $SiteName) {
    $found = $names | Where-Object { ((& $appcmd list vdir "$_/" /text:physicalPath) -join '').Trim().TrimEnd('\') -ieq $SitePath.TrimEnd('\') } | Select-Object -First 1
    if (-not $found) { throw "No IIS site named $SiteName or using $SitePath. Sites on this PC: $($names -join ', ')" }
    Write-Host "   IIS site: $found (uses $SitePath)"
    $SiteName = $found
}
$pool = ((& $appcmd list app "$SiteName/" /text:applicationPool) -join '').Trim()
if (-not $pool) { throw "Could not find the application pool of IIS site $SiteName." }
Write-Host "   IIS site $SiteName, application pool $pool, now on: $(Get-Binding)"

# ------------------------------------------------------------------------------------------------ undo
if ($Remove) {
    Step 'Removing the gateway'
    if (Get-Service $service -ErrorAction SilentlyContinue) {
        Stop-Service $service -Force -ErrorAction SilentlyContinue
        & sc.exe delete $service | Out-Null
        for ($i = 0; $i -lt 10 -and (Get-Service $service -ErrorAction SilentlyContinue); $i++) { Start-Sleep 1 }
    }
    $old = if (Test-Path $bindingFile) { (Get-Content $bindingFile -Raw).Trim() } else { "http/*:${PublicPort}:" }
    Set-Binding $old
    if (Test-Path $before) { Copy-Item $before $settings -Force; Remove-Item $before -Force }
    & $appcmd recycle apppool /apppool.name:$pool | Out-Null
    Write-Host "IIS answers on port $PublicPort again ($old). The monitoring database was kept." -ForegroundColor Green
    try { Stop-Transcript | Out-Null } catch { }
    return
}

# ------------------------------------------------------------------------------------------------ install
if (-not (Test-Path (Join-Path $GatewayDir 'SchoolErp.Gateway.exe'))) { throw "Gateway files not found in $GatewayDir (publish backend\SchoolErp.Gateway there first)." }

Step 'Settings (secrets are copied, never shown)'
$cfg = Get-Content $settings -Raw -Encoding UTF8 | ConvertFrom-Json
if (-not $cfg.Jwt -or -not $cfg.Jwt.Key) { throw 'The site settings have no Jwt:Key.' }
if (-not (Test-Path $before)) { Copy-Item $settings $before -Force }   # the undo copy (first install only)
$monitor = if ($cfg.ConnectionStrings -and $cfg.ConnectionStrings.MonitorDb) { $cfg.ConnectionStrings.MonitorDb }
           else { "Server=$SqlServer;Database=SchoolErp_Monitor;Trusted_Connection=True;TrustServerCertificate=True;Connect Timeout=15" }
$existing = if (Test-Path $gwSettings) { Get-Content $gwSettings -Raw -Encoding UTF8 | ConvertFrom-Json } else { $null }
$shared = if ($existing -and $existing.Gateway.SharedKey) { $existing.Gateway.SharedKey } else { New-Key }
$jwt = [ordered]@{ Key = $cfg.Jwt.Key }
foreach ($n in 'Issuer', 'Audience', 'ConsoleAudience') { if ($cfg.Jwt.$n) { $jwt[$n] = $cfg.Jwt.$n } }
$gw = [ordered]@{
    Urls = "http://*:$PublicPort"
    Gateway = [ordered]@{ ApiAddress = "http://127.0.0.1:$ApiPort"; SharedKey = $shared; UnlockFile = "$state\ip-unlock.flag"; RuleCacheFile = "$state\gateway-ip-rules.json" }
    ConnectionStrings = [ordered]@{ MonitorDb = $monitor }
    Jwt = $jwt
    Logging = [ordered]@{ LogLevel = [ordered]@{ Default = 'Warning'; 'Microsoft.Hosting.Lifetime' = 'Information' } }
}
Save-Json $gw $gwSettings
if (-not $cfg.ConnectionStrings) { Set-Prop $cfg 'ConnectionStrings' ([pscustomobject]@{}) }
Set-Prop $cfg.ConnectionStrings 'MonitorDb' $monitor
$g = if ($cfg.Gateway) { $cfg.Gateway } else { [pscustomobject]@{} }
Set-Prop $g 'SharedKey' $shared; Set-Prop $g 'UnlockFile' "$state\ip-unlock.flag"
Set-Prop $cfg 'Gateway' $g
Save-Json $cfg $settings
Write-Host '   gateway settings written; the site now expects the gateway''s key'

Step 'Folder rights'
New-Item -ItemType Directory -Force $state | Out-Null
& icacls $GatewayDir /grant "${account}:(OI)(CI)RX" | Out-Null
& icacls $gwSettings /inheritance:r /grant:r 'Administrators:F' 'SYSTEM:F' "${account}:R" | Out-Null
& icacls $before /inheritance:r /grant:r 'Administrators:F' 'SYSTEM:F' | Out-Null
& icacls $state /grant "${account}:(OI)(CI)M" | Out-Null

Step "Windows service $service (registered now, started after the site moves)"
# The account NT SERVICE\<name> exists only once the service does, so register it before the SQL login below.
if (-not (Get-Service $service -ErrorAction SilentlyContinue)) {
    New-Service -Name $service -BinaryPathName "`"$(Join-Path $GatewayDir 'SchoolErp.Gateway.exe')`"" -DisplayName 'School ERP Gateway' -StartupType Automatic -Description 'School ERP gateway: request monitor and IP control, in front of the IIS site.' | Out-Null
}
& sc.exe config $service obj= $account start= auto | Out-Null
if ($LASTEXITCODE) { throw "Could not set the service account $account." }
& sc.exe failure $service reset= 86400 actions= restart/5000/restart/15000/restart/60000 | Out-Null

Step 'SQL: the gateway may only run the Monitor procedures (no school data)'
Sql "IF SUSER_ID(N'$account') IS NULL CREATE LOGIN [$account] FROM WINDOWS;" | Out-Null
Sql "IF USER_ID(N'$account') IS NULL CREATE USER [$account] FOR LOGIN [$account]; GRANT EXECUTE ON SCHEMA::Monitor TO [$account];" 'SchoolErp_Monitor' | Out-Null

Step "IIS: the site moves to 127.0.0.1:$ApiPort (this PC only)"
$now = Get-Binding
if ($now -notmatch "127\.0\.0\.1:${ApiPort}:") { Set-Content $bindingFile $now -Encoding ASCII }   # kept for -Remove
Set-Binding "http/127.0.0.1:${ApiPort}:"
& $appcmd recycle apppool /apppool.name:$pool | Out-Null

Step "Starting $service on port $PublicPort"
Restart-Service $service -Force -ErrorAction SilentlyContinue; if ((Get-Service $service).Status -ne 'Running') { Start-Service $service }

Step 'Checking'
$okGw = Wait-Ok "http://localhost:$PublicPort/api/registration/config"
$direct = Get-Code "http://127.0.0.1:$ApiPort/api/registration/config"
if ($okGw) { Write-Host "   through the gateway (port $PublicPort): OK" -ForegroundColor Green }
else { Write-Host "   the gateway did not answer on port $PublicPort. See Event Viewer > Application. Undo:  Install-Gateway-IIS.ps1 -Remove" -ForegroundColor Yellow }
if ($direct -in 401, 403) { Write-Host "   straight to the site (port $ApiPort) without the gateway: refused, as it should be" -ForegroundColor Green }
else { Write-Host "   straight to the site (port $ApiPort): answered $direct (expected refused)" -ForegroundColor Yellow }
if ($okGw) { Write-Host "Ready: http://localhost:$PublicPort . Administration > Security & Monitoring > API Monitor now records every request." -ForegroundColor Green }
try { Stop-Transcript | Out-Null } catch { }
