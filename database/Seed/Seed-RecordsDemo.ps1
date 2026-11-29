<#
    School ERP - demo for mid-year joining and Transfer Certificates
    ----------------------------------------------------------------
    Adds to the demo school (run Seed-DemoData.ps1 first):
      * Kaviya M: studied Std I at St. Mary's Matriculation School, Tiruppur till the end of October and joined
        Class 1 - A on 02/11/2026. Her previous school, its TC, 98 working days / 91 present there, and her Unit Test 1
        and Quarterly Exam marks from that school (out of 50 / 100) are recorded, so her grade cards and attendance are complete.
      * Transfer certificates for Swetha L (TC, left 20/10/2026) and Lavanya N (discontinued, long illness).
    Safe to run again: existing rows are reused.

    Usage (the API must be running):
        powershell -ExecutionPolicy Bypass -File "D:\ERP School\database\Seed\Seed-RecordsDemo.ps1" -SchoolCode SCH00001
#>
param(
    [string]$ApiUrl = 'http://localhost:5041/api',
    [Parameter(Mandatory = $true)][string]$SchoolCode,
    [string]$AdminUser = 'admin',
    [string]$AdminPassword = 'Admin@123'
)
$ErrorActionPreference = 'Stop'

function Invoke-Api([string]$Method, [string]$Path, $Body = $null, [hashtable]$Headers = $script:A) {
    $req = @{ Method = $Method; Uri = "$ApiUrl$Path"; ContentType = 'application/json; charset=utf-8'; TimeoutSec = 180 }
    if ($Headers) { $req.Headers = $Headers }
    if ($null -ne $Body) { $req.Body = [Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject $Body -Depth 8 -Compress)) }
    for ($try = 1; ; $try++) {
        try { return Invoke-RestMethod @req }
        catch {
            $detail = $_.ErrorDetails.Message
            if (-not $detail -and $_.Exception.Response) {
                try { $detail = (New-Object IO.StreamReader($_.Exception.Response.GetResponseStream())).ReadToEnd() } catch { }
            }
            if (-not $detail) { $detail = $_.Exception.Message }
            # a slow / memory-starved SQL Server: wait and try again
            if ($try -lt 4 -and ($detail -match 'Timeout|timed out|insufficient system memory|500')) { Start-Sleep -Seconds (15 * $try); continue }
            throw "$Method $Path failed: $detail"
        }
    }
}
function Say([string]$text) { Write-Host $text }
function Rows($result) { if ($null -eq $result) { return @() }; return @($result | ForEach-Object { $_ }) }
function MapOf([string]$screen, [string]$keyProp, [string]$idProp) {
    $h = @{}
    foreach ($r in (Rows (Invoke-Api GET "/data/$screen"))) { $h[[string]$r.$keyProp] = $r.$idProp }
    return $h
}

$login = Invoke-Api POST '/auth/login' @{ schoolCode = $SchoolCode; userName = $AdminUser; password = $AdminPassword } $null
$script:A = @{ Authorization = "Bearer $($login.token)" }
Say "Signed in to $SchoolCode as $AdminUser"

$Year = MapOf ACADEMIC_YEAR yearName acadYearId
$Class = MapOf CLASS className classId
$CsaMap = MapOf CLASS_SECTION classSectionName classSectionAllotmentId
$C1A = $CsaMap['Class 1 - A (2026-27)']

# ------------------------------------------------------------------ mid-year joiner
Say '--- Kaviya M joins Class 1 - A on 02/11/2026 (from St. Mary''s, Tiruppur)'
$Stu = @{}; foreach ($r in (Rows (Invoke-Api GET '/students'))) { $Stu[[string]$r.firstName] = $r.studentId }
if (-not $Stu['Kaviya']) {
    Invoke-Api POST '/data/STUDENT_APPLICATION' @{ applicationId = 0; acadYearId = $Year['2026-27']; applyingClassId = $Class['Class 1']; firstName = 'Kaviya'; lastName = 'M'
        dob = '2020-03-22'; gender = 'Female'; fatherName = 'Mahesh M'; fatherMobileNo = '9894055501'; motherName = 'Mrs. Mahesh'; motherMobileNo = '9895055501'
        email = 'kaviya@parentmail.in'; address = '18, Avinashi Road, Coimbatore'; previousSchool = "St. Mary's Matriculation School, Tiruppur" } | Out-Null
    $app = Rows (Invoke-Api GET '/admissions/pending') | Where-Object { $_.firstName -eq 'Kaviya' } | Select-Object -First 1
    Say ('  ' + (Invoke-Api POST "/admissions/$($app.applicationId)/admit" @{ classSectionAllotmentId = $C1A; admissionDate = '2026-11-02'; rollNo = 7; createLogin = $false }).message)
    $Stu = @{}; foreach ($r in (Rows (Invoke-Api GET '/students'))) { $Stu[[string]$r.firstName] = $r.studentId }
}
$K = $Stu['Kaviya']
Say ('  ' + (Invoke-Api PUT "/previous-school/$K" @{ schoolName = "St. Mary's Matriculation School"; schoolAddress = 'Kumaran Road, Tiruppur - 641601'
    board = 'Matriculation'; mediumOfInstruction = 'English'; classStudied = 'Std I'; fromDate = '2026-06-03'; leavingDate = '2026-10-30'
    tcNo = 'SM/TC/2026/118'; tcDate = '2026-10-30'; workingDays = 98; daysPresent = 91; remarks = 'Family moved to Coimbatore' }).message)

$papers = Rows (Invoke-Api GET "/previous-school/$K").papers
$prev = @{ 'Unit Test 1' = @{ out = 50; 'Tamil' = 44; 'English' = 41; 'Mathematics' = 47; 'Science' = 39; 'Social Science' = 42 }
           'Quarterly Exam' = @{ out = 100; 'Tamil' = 86; 'English' = 79; 'Mathematics' = 93; 'Science' = 81; 'Social Science' = 77 } }
$marks = @($papers | Where-Object { $prev[$_.testName] -and $prev[$_.testName][$_.subjectName] } | ForEach-Object {
    @{ TestId = $_.testId; SubjectId = $_.subjectId; MaxMarks = $prev[$_.testName].out; MarksObtained = $prev[$_.testName][$_.subjectName]; IsAbsent = $false } })
if ($marks.Count) { Say ('  ' + (Invoke-Api PUT "/previous-school/$K/marks" $marks).message) }

# her attendance here since joining
foreach ($date in '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06', '2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13', '2026-11-16', '2026-11-17') {
    $students = Rows (Invoke-Api GET "/attendance/$C1A`?date=$date").students
    $me = $students | Where-Object { $_.studentId -eq $K }
    if (-not $me -or $me.attendanceStatus) { continue }
    # only Kaviya's row: the other students' attendance is left as it is
    $body = @(@{ StudentId = $K; ForenoonStatus = 'P'; AfternoonStatus = $(if ($date -eq '2026-11-10') { 'A' } else { 'P' }) })
    Invoke-Api PUT "/attendance/$C1A`?date=$date" $body | Out-Null
}

# ------------------------------------------------------------------ transfer certificates for students who left
Say '--- Transfer certificates'
$issued = Rows (Invoke-Api GET '/tc')
foreach ($t in @(
    @('Swetha', 'Parent transferred to Bengaluru (Kendriya Vidyalaya)', 'Good'),
    @('Lavanya', 'Long illness: family requested TC for admission near home', 'Very good'))) {
    $id = $Stu[$t[0]]
    if (-not $id -or ($issued | Where-Object { $_.studentId -eq $id -and -not $_.isCancelled })) { continue }
    $p = Invoke-Api GET "/tc/prefill/$id"
    $r = Invoke-Api POST '/tc' @{ editId = 0; studentId = $id; issueDate = '2026-11-18'; leavingDate = $p.leavingDate; reasonForLeaving = $t[1]
        classAtLeaving = $p.classAtLeaving; lastExamTaken = $p.lastExamTaken; examResult = $p.examResult; qualifiedForPromotion = $p.qualifiedForPromotion
        subjectsStudied = $p.subjectsStudied; mediumOfInstruction = 'English'; workingDays = $p.workingDays; daysPresent = $p.daysPresent
        conduct = $t[2]; feeDuesCleared = $true }
    Say "  $($r.message)"
}
Say 'Done.'
