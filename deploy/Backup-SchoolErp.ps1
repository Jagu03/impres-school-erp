<#
    School ERP - backup of every School ERP database and the photos
    ---------------------------------------------------------------
    Install-Server.ps1 schedules this every night. Run it by hand any time (as Administrator):
        powershell -ExecutionPolicy Bypass -File C:\SchoolERP\app\Backup-SchoolErp.ps1
        ... -CopyTo "E:\ERP-Backups"      also copy the backup to a USB disk / network share / OneDrive folder

    Writes  <BackupDir>\<yyyy-MM-dd_HHmm>\SchoolErp_Central.bak, SchoolErp_SCH00001.bak, ..., uploads.zip
    and deletes backups older than -KeepDays. A log is kept in <BackupDir>\backup.log.
    Restore a database:  RESTORE DATABASE SchoolErp_SCH00001 FROM DISK = '...\SchoolErp_SCH00001.bak' WITH REPLACE
#>
param(
    [string]$SqlServer = '.\SQLEXPRESS',
    [string]$BackupDir = 'C:\SchoolERP\data\backups',
    [string]$UploadsDir = 'C:\SchoolERP\data\uploads',
    [int]$KeepDays = 14,
    [string]$CopyTo = ''
)
$ErrorActionPreference = 'Stop'
$log = Join-Path $BackupDir 'backup.log'
function Log([string]$t) { $line = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')  $t"; Write-Host $line; Add-Content -Path $log -Value $line }

New-Item -ItemType Directory -Force $BackupDir | Out-Null
$folder = Join-Path $BackupDir (Get-Date -Format 'yyyy-MM-dd_HHmm')
New-Item -ItemType Directory -Force $folder | Out-Null
$failed = 0
try {
    $dbs = & sqlcmd -S $SqlServer -E -b -l 60 -h -1 -W -Q "SET NOCOUNT ON; SELECT name FROM sys.databases WHERE name LIKE N'SchoolErp[_]%' AND state_desc = N'ONLINE' ORDER BY name"
    if ($LASTEXITCODE) { throw "cannot reach SQL Server $SqlServer" }
    foreach ($db in ($dbs | Where-Object { $_ -and $_.Trim() })) {
        $db = $db.Trim()
        $file = Join-Path $folder "$db.bak"
        # Express has no backup compression; CHECKSUM verifies the pages while backing up
        $out = & sqlcmd -S $SqlServer -E -b -l 60 -t 3600 -Q "BACKUP DATABASE [$db] TO DISK = N'$file' WITH INIT, CHECKSUM, NAME = N'$db nightly'" 2>&1
        if ($LASTEXITCODE) { $failed++; Log "FAILED  $db : $($out -join ' ')" }
        else { Log ("OK      {0} ({1:N1} MB)" -f $db, ((Get-Item $file).Length / 1MB)) }
    }
    if (Test-Path $UploadsDir) {
        Compress-Archive -Path (Join-Path $UploadsDir '*') -DestinationPath (Join-Path $folder 'uploads.zip') -Force -ErrorAction SilentlyContinue
        if (Test-Path (Join-Path $folder 'uploads.zip')) { Log 'OK      uploads.zip (photos)' }
    }
    if ($CopyTo) {
        New-Item -ItemType Directory -Force $CopyTo | Out-Null
        Copy-Item $folder $CopyTo -Recurse -Force
        Log "copied to $CopyTo"
    }
    # keep the last $KeepDays days
    Get-ChildItem $BackupDir -Directory | Where-Object { $_.CreationTime -lt (Get-Date).AddDays(-$KeepDays) } | ForEach-Object {
        Remove-Item $_.FullName -Recurse -Force; Log "removed old backup $($_.Name)"
    }
} catch {
    $failed++
    Log "FAILED  $($_.Exception.Message)"
}
if ($failed) { exit 1 }
