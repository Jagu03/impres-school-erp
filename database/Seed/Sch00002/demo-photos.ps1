<#
  SCH00002 demo only: draws a cartoon portrait (not a real person) for every student and staff member without a photo,
  saves it where the API keeps photos and records it with SchoolAcad.MergeStudentPhoto / Staff.MergeStaffPhoto,
  the same procedures the Upload photo button uses. Students wear the school uniform; staff wear formal clothes.

    powershell -File "D:\ERP School\database\Seed\Sch00002\demo-photos.ps1"            # only records with no photo
    powershell -File "...\demo-photos.ps1" -Limit 5                                       # try a few first
  Re-running is harmless: records that already have a photo are skipped.
#>
param(
    [string]$UploadRoot = 'D:\IIS\SchoolErp-data\uploads',
    [int]$Limit = 0,
    [string]$PreviewDir = ''   # draw into this folder only; nothing is saved to the school
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$Sql = 'DESKTOP-BOS5QL8\SQL2022'; $Db = 'SchoolErp_SCH00002'; $School = 'SCH00002'
function Q([string]$q) { sqlcmd -S $Sql -E -C -I -d $Db -h -1 -W -s '|' -b -Q "SET NOCOUNT ON; $q" | Where-Object { $_ -match '\|' } }

$top = if ($Limit -gt 0) { "TOP $Limit" } else { '' }
$people = @()
$people += Q "SELECT $top 'students', StudentId, ISNULL(Gender, N'Male') FROM SchoolAcad.StudAdmnInfo WHERE PhotoPath IS NULL ORDER BY StudentId" | ForEach-Object { $c = $_ -split '\|'; [pscustomobject]@{ Kind = $c[0]; Id = [int]$c[1]; Female = $c[2] -eq 'Female' } }
$people += Q "SELECT $top 'staff', StaffId, ISNULL(Gender, N'Male') FROM Staff.BasicInfo WHERE PhotoPath IS NULL ORDER BY StaffId" | ForEach-Object { $c = $_ -split '\|'; [pscustomobject]@{ Kind = $c[0]; Id = [int]$c[1]; Female = $c[2] -eq 'Female' } }
Write-Host "$($people.Count) portraits to draw."

$jpeg = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
$ep = New-Object System.Drawing.Imaging.EncoderParameters 1
$ep.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), 95L
function C([string]$hex) { [System.Drawing.ColorTranslator]::FromHtml($hex) }
$skins = '#f1c7a3', '#e0ac85', '#c98e63', '#a8714b', '#8d5a3b', '#d9a27a'
$hairs = '#1b1b1b', '#2b1d14', '#3a2618', '#141414', '#4a3020'
$bgs = @(('#dbeafe', '#93c5fd'), ('#dcfce7', '#86efac'), ('#fef3c7', '#fcd34d'), ('#fce7f3', '#f9a8d4'), ('#ede9fe', '#c4b5fd'), ('#e0f2fe', '#7dd3fc'), ('#ffedd5', '#fdba74'))
$staffWear = '#1e3a8a', '#374151', '#7f1d1d', '#065f46', '#4c1d95', '#0f766e', '#9a3412', '#831843'

# the backgrounds: a colour gradient with a soft studio texture (keeps every JPEG above the 30 KB minimum), drawn once
$script:bgCache = foreach ($bg in $bgs) {
    $rnd = New-Object System.Random 42
    $b = New-Object System.Drawing.Bitmap 480, 600; $g = [System.Drawing.Graphics]::FromImage($b)
    $g.FillRectangle((New-Object System.Drawing.Drawing2D.LinearGradientBrush ((New-Object System.Drawing.Point 0, 0), (New-Object System.Drawing.Point 0, 600), (C $bg[0]), (C $bg[1]))), 0, 0, 480, 600)
    $dots = 10..29 | ForEach-Object { New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb($_, 255, 255, 255)) }
    for ($i = 0; $i -lt 14000; $i++) { $g.FillEllipse($dots[$rnd.Next(20)], $rnd.Next(480), $rnd.Next(600), 3, 3) }
    $g.Dispose(); $b
}
function Draw($p) {
    $rnd = New-Object System.Random ($p.Id * 7919 + $(if ($p.Kind -eq 'staff') { 13 } else { 0 }))
    $W = 480; $H = 600
    $bmp = New-Object System.Drawing.Bitmap $W, $H
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = 'AntiAlias'
    $g.DrawImageUnscaled($script:bgCache[$rnd.Next($script:bgCache.Count)], 0, 0)   # textured background, drawn once (below)
    $skin = C $skins[$rnd.Next($skins.Count)]; $hair = C $hairs[$rnd.Next($hairs.Count)]
    $skinDark = [System.Drawing.Color]::FromArgb(255, [int]($skin.R * .85), [int]($skin.G * .85), [int]($skin.B * .85))
    $cx = $W / 2
    $student = $p.Kind -eq 'students'
    $older = -not $student
    $faceW = if ($student) { 190 } else { 200 }; $faceH = if ($student) { 225 } else { 240 }; $faceY = 150

    # long hair behind the face (girls / women)
    if ($p.Female) { $g.FillEllipse((New-Object System.Drawing.SolidBrush $hair), $cx - $faceW / 2 - 28, $faceY - 30, $faceW + 56, $faceH + 150) }
    # body: uniform (light blue shirt, navy collar, tie) or formal wear
    $wear = if ($student) { C '#bfdbfe' } else { C $staffWear[$rnd.Next($staffWear.Count)] }
    $g.FillEllipse((New-Object System.Drawing.SolidBrush $wear), $cx - 210, 440, 420, 330)
    $g.FillRectangle((New-Object System.Drawing.SolidBrush $skinDark), $cx - 38, $faceY + $faceH - 30, 76, 75)    # neck
    if ($student) {
        $navy = New-Object System.Drawing.SolidBrush (C '#1e3a8a')
        $g.FillPolygon($navy, [System.Drawing.Point[]]@((New-Object System.Drawing.Point ($cx - 60), 455), (New-Object System.Drawing.Point $cx, 500), (New-Object System.Drawing.Point ($cx - 20), 520), (New-Object System.Drawing.Point ($cx - 75), 470)))
        $g.FillPolygon($navy, [System.Drawing.Point[]]@((New-Object System.Drawing.Point ($cx + 60), 455), (New-Object System.Drawing.Point $cx, 500), (New-Object System.Drawing.Point ($cx + 20), 520), (New-Object System.Drawing.Point ($cx + 75), 470)))
        $tie = New-Object System.Drawing.SolidBrush (C '#b91c1c')
        $g.FillPolygon($tie, [System.Drawing.Point[]]@((New-Object System.Drawing.Point ($cx - 12), 500), (New-Object System.Drawing.Point ($cx + 12), 500), (New-Object System.Drawing.Point ($cx + 20), 600), (New-Object System.Drawing.Point ($cx - 20), 600)))
        $g.FillEllipse((New-Object System.Drawing.SolidBrush (C '#facc15')), $cx + 85, 520, 34, 34)            # school badge
    } else {
        $g.FillPolygon((New-Object System.Drawing.SolidBrush (C '#f8fafc')), [System.Drawing.Point[]]@((New-Object System.Drawing.Point ($cx - 40), 452), (New-Object System.Drawing.Point ($cx + 40), 452), (New-Object System.Drawing.Point $cx, 530)))
        if (-not $p.Female) { $g.FillPolygon((New-Object System.Drawing.SolidBrush (C '#334155')), [System.Drawing.Point[]]@((New-Object System.Drawing.Point ($cx - 10), 470), (New-Object System.Drawing.Point ($cx + 10), 470), (New-Object System.Drawing.Point ($cx + 16), 560), (New-Object System.Drawing.Point ($cx - 16), 560))) }
        $g.FillRectangle((New-Object System.Drawing.SolidBrush (C '#e2e8f0')), $cx + 70, 500, 70, 28)          # ID card
    }
    # ears, face
    $sb = New-Object System.Drawing.SolidBrush $skin
    $g.FillEllipse($sb, $cx - $faceW / 2 - 16, $faceY + 95, 36, 54); $g.FillEllipse($sb, $cx + $faceW / 2 - 20, $faceY + 95, 36, 54)
    $g.FillEllipse($sb, $cx - $faceW / 2, $faceY, $faceW, $faceH)
    # hair on top
    $hb = New-Object System.Drawing.SolidBrush $hair
    $g.FillEllipse($hb, $cx - $faceW / 2 - 8, $faceY - 30, $faceW + 16, 175)
    $g.FillEllipse($sb, $cx - $faceW / 2 + 10, $faceY + 62 + $rnd.Next(-6, 8), $faceW - 20, $faceH - 62)   # face below a curved hairline
    if ($p.Female) {
        $g.FillRectangle($hb, $cx - $faceW / 2 - 6, $faceY + 50, 24, 170); $g.FillRectangle($hb, $cx + $faceW / 2 - 18, $faceY + 50, 24, 170)
        if ($student) { $g.FillEllipse((New-Object System.Drawing.SolidBrush (C '#dc2626')), $cx + 50, $faceY - 30, 34, 22) }   # ribbon
        else { $g.FillEllipse((New-Object System.Drawing.SolidBrush (C '#dc2626')), $cx - 7, $faceY + 62, 14, 14) }            # bindi
    }
    # eyes, brows, nose, smile
    $eyeY = $faceY + 108
    $dark = New-Object System.Drawing.SolidBrush (C '#1f2937'); $white = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::White)
    foreach ($ex in @(-42, 42)) {
        $g.FillEllipse($white, $cx + $ex - 17, $eyeY - 11, 34, 24); $g.FillEllipse($dark, $cx + $ex - 9, $eyeY - 8, 18, 18)
        $g.FillEllipse($white, $cx + $ex - 3, $eyeY - 5, 6, 6)
        $g.DrawArc((New-Object System.Drawing.Pen $hair, 6), $cx + $ex - 22, $eyeY - 36, 44, 22, 200, 140)
    }
    if ($older -and $rnd.Next(3) -eq 0) { $gp = New-Object System.Drawing.Pen (C '#334155'), 5; $g.DrawEllipse($gp, $cx - 66, $eyeY - 22, 48, 42); $g.DrawEllipse($gp, $cx + 18, $eyeY - 22, 48, 42); $g.DrawLine($gp, $cx - 18, $eyeY - 4, $cx + 18, $eyeY - 4) }
    $g.DrawArc((New-Object System.Drawing.Pen $skinDark, 5), $cx - 12, $eyeY + 22, 24, 34, 20, 140)
    $g.DrawArc((New-Object System.Drawing.Pen (C '#9f1239'), 6), $cx - 36, $eyeY + 46, 72, 40, 20, 140)
    $g.FillEllipse((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(60, 244, 114, 182))), $cx - 88, $eyeY + 34, 40, 24)
    $g.FillEllipse((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(60, 244, 114, 182))), $cx + 48, $eyeY + 34, 40, 24)
    if ($older -and -not $p.Female -and $rnd.Next(2) -eq 0) { $g.FillPie($hb, $cx - 48, $eyeY + 36, 96, 40, 0, 180) }   # moustache
    $g.Dispose()
    $ms = New-Object System.IO.MemoryStream; $bmp.Save($ms, $jpeg, $ep); $bmp.Dispose()
    , $ms.ToArray()
}

$sqlLines = New-Object System.Collections.Generic.List[string]
$n = 0
foreach ($p in $people) {
    $bytes = Draw $p
    if ($bytes.Length -lt 30720) { throw "Portrait too small ($($bytes.Length) bytes) for $($p.Kind) $($p.Id)" }
    if ($PreviewDir) { [IO.Directory]::CreateDirectory($PreviewDir) | Out-Null; [IO.File]::WriteAllBytes((Join-Path $PreviewDir "$($p.Kind)-$($p.Id)-$(if ($p.Female) { 'f' } else { 'm' }).jpg"), $bytes); $n++; continue }
    $rel = "$($p.Kind)/$($p.Id)-$([DateTime]::UtcNow.Ticks).jpg"
    $full = Join-Path (Join-Path $UploadRoot $School) $rel
    [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($full)) | Out-Null
    [IO.File]::WriteAllBytes($full, $bytes)
    $proc = if ($p.Kind -eq 'students') { 'SchoolAcad.MergeStudentPhoto @StudentId' } else { 'Staff.MergeStaffPhoto @StaffId' }
    $sqlLines.Add("EXEC $proc = $($p.Id), @PhotoPath = N'$rel', @PhotoFileName = N'demo-portrait.jpg', @PhotoContentType = N'image/jpeg', @PhotoSizeBytes = $($bytes.Length), @CreatedUserId = 1, @LoginId = 0, @Result = @R OUTPUT; IF @R NOT LIKE N'%saved%' AND @R NOT LIKE N'%updated%' AND @R <> N'' PRINT CONCAT(N'$($p.Kind) $($p.Id): ', @R);")
    $n++; if ($n % 100 -eq 0) { Write-Host "  $n drawn" }
}
if ($PreviewDir) { Write-Host "Preview: $n portraits in $PreviewDir"; return }
if ($sqlLines.Count) {
    $f = Join-Path $env:TEMP "demo-photos-$([guid]::NewGuid().ToString('N')).sql"
    [IO.File]::WriteAllText($f, "SET NOCOUNT ON; DECLARE @R NVARCHAR(350);`n" + ($sqlLines -join "`n"))
    sqlcmd -S $Sql -E -C -I -d $Db -b -i $f
    Remove-Item $f
}
$left = Q "SELECT 'x', (SELECT COUNT(1) FROM SchoolAcad.StudAdmnInfo WHERE PhotoPath IS NULL), (SELECT COUNT(1) FROM Staff.BasicInfo WHERE PhotoPath IS NULL)"
$c = $left -split '\|'
Write-Host "Done: $n portraits. Without a photo now: $($c[1]) students, $($c[2]) staff."
