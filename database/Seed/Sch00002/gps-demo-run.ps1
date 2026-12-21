<#
  SCH00002 demo only: drives School Bus 10 along route R10 (Kuniyamuthur) through the same API the driver's phone uses,
  so Live Tracking, pickups and the GPS alerts can be watched on http://localhost:8080.

    - starts the driver's trip (My Trip › Start trip); outside the start times it makes a demo trip in the database instead
    - sends a position every few seconds and marks the students of each pickup point as picked up / dropped
    - a fast stretch after Park (up to 68 km/h)      -> "Over speed" alert
    - a detour after Market (about 600 m off)    -> "Off route" alert, closed when the bus is back on the route
    - ends the trip at the school (morning) / the last pickup point (evening)

  Needs: gps-demo-map.sql run once (school and R10 pickup points on the map), and the driver login
  manikandan.p in vendor-only\sch00002-demo-logins.txt (the password is read from there and never printed).

    powershell -File "D:\ERP School\database\Seed\Sch00002\gps-demo-run.ps1"                 # whole run
    powershell -File "...\gps-demo-run.ps1" -IntervalSeconds 2 -KeepTripOpen                  # faster, leave the trip running
#>
param(
    [string]$BaseUrl = 'http://localhost:8080',
    [ValidateSet('Auto', 'Morning', 'Evening')][string]$Session = 'Auto',
    [int]$IntervalSeconds = 4,
    [switch]$KeepTripOpen,
    [switch]$NoPickups
)
$ErrorActionPreference = 'Stop'
$Sql = 'DESKTOP-BOS5QL8\SQL2022'; $Db = 'SchoolErp_SCH00002'; $AssignmentId = 10; $UserName = 'manikandan.p'
$LoginsFile = Join-Path $PSScriptRoot '..\..\..\vendor-only\sch00002-demo-logins.txt'

# ---- sign in as the driver (password from the gitignored logins file; never printed)
$line = Get-Content $LoginsFile | Where-Object { $_ -match "(^|\s)$([regex]::Escape($UserName))(\s|$)" } | Select-Object -First 1
if (-not $line) { throw "No row for $UserName in the logins file." }
$parts = $line.Trim() -split '\s{2,}|\t|\s*\|\s*'; $pw = $parts[-1].Trim()
$body = @{ schoolCode = 'SCH00002'; userName = $UserName; password = $pw } | ConvertTo-Json
$pw = $null; $line = $null; $parts = $null
$login = Invoke-RestMethod "$BaseUrl/api/auth/login" -Method Post -ContentType 'application/json' -Body $body
$body = $null
$H = @{ Authorization = "Bearer $($login.token)" }
function Call([string]$method, [string]$path, $data) {
    $args2 = @{ Uri = "$BaseUrl/api$path"; Method = $method; Headers = $H; ContentType = 'application/json' }
    if ($null -ne $data) { $args2.Body = ($data | ConvertTo-Json -Depth 6 -Compress) }
    Invoke-RestMethod @args2
}
Write-Host "Signed in as the R10 driver."

# ---- the run: morning before noon, evening after
if ($Session -eq 'Auto') { $Session = if ((Get-Date).Hour -lt 12) { 'Morning' } else { 'Evening' } }

# ---- start the trip
$tripId = $null
$mine = Call GET '/transport/my-trip' $null
$run = @($mine.runs | ForEach-Object { $_ }) | Where-Object { $_.openTripId } | Select-Object -First 1
if ($run) { $tripId = $run.openTripId; $Session = $run.session; Write-Host "A trip is already running (#$tripId)." }
if (-not $tripId) {
    try { $r = Call POST '/transport/my-trip/start' @{ assignmentId = $AssignmentId; session = $Session }; $tripId = $r.tripId; Write-Host "Trip started: #$tripId ($Session)." }
    catch {
        Write-Host "Start trip refused ($($_.ErrorDetails.Message)); making a demo $Session trip in the database instead."
        $q = "SET NOCOUNT ON; INSERT Transport.GpsTrip (DriverId, VehicleId, AssignmentId, Session, TripDate, StartedAt, Points, CreatedUserId, LoginId)
              SELECT A.DriverId, A.VehicleId, A.AssignmentId, N'$Session', CAST(GETDATE() AS DATE), GETDATE(), 0, 1, 0 FROM Transport.Assignment A
              WHERE A.AssignmentId = $AssignmentId AND NOT EXISTS (SELECT 1 FROM Transport.GpsTrip T WHERE T.EndedAt IS NULL AND (T.DriverId = A.DriverId OR T.VehicleId = A.VehicleId));
              SELECT TripId FROM Transport.GpsTrip WHERE AssignmentId = $AssignmentId AND EndedAt IS NULL;"
        $tripId = [int](sqlcmd -S $Sql -E -C -I -d $Db -h -1 -W -b -Q $q | Where-Object { $_ -match '^\d+$' } | Select-Object -First 1)
        if (-not $tripId) { throw 'Could not make the demo trip.' }
        Write-Host "Demo trip #$tripId."
    }
}

# ---- the path: pickup points of R10 (from gps-demo-map.sql), the school, plus a fast stretch and a detour
$P = @(
    @{ n = 'Bus Stand';     at = @(10.956000, 76.944000); stop = 1 },
    @{ n = 'Post Office';   at = @(10.958800, 76.945600); stop = 2 },
    @{ n = 'Park';          at = @(10.961700, 76.946900); stop = 3 },
    @{ n = '(fast)';        at = @(10.963100, 76.947700); kmh = 64 },
    @{ n = 'Temple Corner'; at = @(10.964500, 76.948500); stop = 4; kmh = 68 },
    @{ n = 'Water Tank';    at = @(10.967200, 76.950400); stop = 5 },
    @{ n = 'Market';        at = @(10.970100, 76.951800); stop = 6 },
    @{ n = '(detour)';      at = @(10.970000, 76.957500); off = $true },
    @{ n = '(detour)';      at = @(10.971800, 76.958500); off = $true },
    @{ n = '(detour)';      at = @(10.973800, 76.959500); off = $true },
    @{ n = '(detour)';      at = @(10.975200, 76.960600); off = $true },
    @{ n = '(detour)';      at = @(10.975000, 76.958600); off = $true },
    @{ n = 'Railway Gate';  at = @(10.973000, 76.953500); stop = 7 },
    @{ n = 'Petrol Bunk';   at = @(10.975800, 76.955000); stop = 8 },
    @{ n = 'Housing Unit';  at = @(10.978700, 76.956600); stop = 9 },
    @{ n = 'Hospital Road'; at = @(10.981500, 76.958100); stop = 10 },
    @{ n = 'School';        at = @(10.986000, 76.960500); school = $true }
)
if ($Session -eq 'Evening') { [array]::Reverse($P) }

function Ping([double]$lat, [double]$lng, [double]$kmh, [double]$heading) {
    $pt = @{ lat = [math]::Round($lat, 6); lng = [math]::Round($lng, 6); speedKmh = $kmh; heading = $heading; accuracyM = 8; time = (Get-Date).ToString('o') }
    try { [void](Call POST '/transport/my-trip/ping' @{ points = @($pt) }) } catch { Write-Host "  ping failed: $($_.ErrorDetails.Message)" }
    Start-Sleep -Seconds $IntervalSeconds
}
function Mark-Stop([int]$order, [string]$name) {
    if ($NoPickups) { return }
    $done = if ($Session -eq 'Evening') { 'Dropped' } else { 'PickedUp' }
    $rows = @(@((Call GET "/transport/boarding/trip/$tripId" $null) | ForEach-Object { $_ }) | Where-Object { [int]$_.stopOrder -eq $order -and $_.boardingStatus -eq 'Waiting' })
    foreach ($r in $rows) { [void](Call POST "/transport/boarding/trip/$tripId/mark" @{ studentId = $r.studentId; status = $done; note = $null }) }
    if ($rows.Count) { Write-Host "  $($rows.Count) student(s) $($done.ToLower() -replace 'pickedup','picked up') at $name" }
}

$alerts = { try { @((Call GET '/transport/gps/alerts?openOnly=true' $null) | ForEach-Object { $_ }) } catch { @() } }
for ($i = 0; $i -lt $P.Count - 1; $i++) {
    $a = $P[$i]; $b = $P[$i + 1]
    if ($a.stop -or $a.school) {
        Write-Host "At $($a.n)"
        Ping $a.at[0] $a.at[1] 0 0
        if ($a.stop) { Mark-Stop $a.stop $a.n }
    }
    elseif ($i -gt 0) { Ping $a.at[0] $a.at[1] $(if ($a.kmh) { $a.kmh } else { 32 }) 0 }   # a corner of the fast stretch / detour
    $dy = ($b.at[0] - $a.at[0]) * 110540; $dx = ($b.at[1] - $a.at[1]) * 111320 * [math]::Cos($a.at[0] * [math]::PI / 180)
    $dist = [math]::Sqrt($dx * $dx + $dy * $dy); $heading = ([math]::Atan2($dx, $dy) * 180 / [math]::PI + 360) % 360
    $kmh = if ($b.kmh) { $b.kmh } elseif ($b.off -or $a.off) { 32 } else { 28 }
    $steps = [math]::Max(2, [math]::Ceiling($dist / 150))
    for ($s = 1; $s -lt $steps; $s++) {
        $f = $s / $steps
        Ping ($a.at[0] + ($b.at[0] - $a.at[0]) * $f) ($a.at[1] + ($b.at[1] - $a.at[1]) * $f) ($kmh + (Get-Random -Minimum -3 -Maximum 3)) $heading
    }
    if ($b.kmh -or $b.off) { $open = & $alerts; foreach ($x in $open) { Write-Host "  ALERT now: $($x.alertType) $($x.vehicleName) $(if ($x.maxSpeedKmh) { "$($x.maxSpeedKmh) km/h" } else { "$($x.maxDistanceM) m off route" })" } }
}
$last = $P[-1]; Write-Host "At $($last.n)"; Ping $last.at[0] $last.at[1] 0 0
if ($last.stop) { Mark-Stop $last.stop $last.n }

if ($KeepTripOpen) { Write-Host "Trip #$tripId left running (End trip on the phone, or in Live Tracking)." }
else { try { $r = Call POST "/transport/my-trip/$tripId/end" @{}; Write-Host "Trip ended: $($r.message)" } catch { Write-Host "End trip: $($_.ErrorDetails.Message)" } }
Write-Host 'Done. Open Transport > Live Tracking to see the route, the alerts panel and the bell.'
