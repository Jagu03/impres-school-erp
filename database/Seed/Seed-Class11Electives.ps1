<#
    School ERP - Std XI demo: elective split timetable, On Duty attendance, exam holidays
    -------------------------------------------------------------------------------------
    Adds to the demo school (run Seed-DemoData.ps1 first):
      * Class 11 - A (2026-27) with Tamil, English, Mathematics, Physics, Chemistry and an elective group
        "XI Science Elective": Biology / Computer Science (XI-XII)
      * Biology Lab (203) next to the Computer Lab (202), 7 subject teachers, 6 students (3 chose each elective)
      * a Monday-Saturday timetable where 6 periods a week are an ELECTIVE SPLIT: Computer Science students go to the
        Computer Lab with their teacher while Biology students go to the Biology Lab, at the same time
      * attendance 9-17 Nov 2026 with On Duty (OD) sessions for an inter-school exhibition and a chess tournament
      * an "Exam Holiday" event category with study holidays for Class 11 (no attendance on those days)
      * the School Profile (address, contacts) printed on grade cards
    Safe to run again: existing rows are reused.

    Usage (the API must be running):
        powershell -ExecutionPolicy Bypass -File "D:\ERP School\database\Seed\Seed-Class11Electives.ps1" -SchoolCode SCH00001
        powershell -ExecutionPolicy Bypass -File "D:\ERP School\database\Seed\Seed-Class11Electives.ps1" -SchoolCode SCH00001 -ApiUrl http://localhost:5041/api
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
    try { return Invoke-RestMethod @req }
    catch {
        $detail = $_.ErrorDetails.Message
        if (-not $detail) { $detail = $_.Exception.Message }
        throw "$Method $Path failed: $detail"
    }
}
function Say([string]$text) { Write-Host $text }
function Rows($result) { if ($null -eq $result) { return @() }; return @($result | ForEach-Object { $_ }) }
function Save([string]$screen, [hashtable]$body) { return (Invoke-Api POST "/data/$screen" $body).message }
function MapOf([string]$screen, [string]$keyProp, [string]$idProp) {
    $h = @{}
    foreach ($r in (Rows (Invoke-Api GET "/data/$screen"))) { $h[[string]$r.$keyProp] = $r.$idProp }
    return $h
}

$login = Invoke-Api POST '/auth/login' @{ schoolCode = $SchoolCode; userName = $AdminUser; password = $AdminPassword } $null
$script:A = @{ Authorization = "Bearer $($login.token)" }
Say "Signed in to $SchoolCode as $AdminUser"

# ------------------------------------------------------------------ masters
$Year = MapOf ACADEMIC_YEAR yearName acadYearId
$Y = $Year['2026-27']
if (-not $Y) { throw 'Academic year 2026-27 not found. Run Seed-DemoData.ps1 first.' }

Say '--- Class 11, rooms'
$Class = MapOf CLASS className classId
if (-not $Class['Class 11']) { Save CLASS @{ classId = 0; className = 'Class 11'; displayOrder = 11; remarks = 'Higher Secondary - first year'; isActive = $true } | Out-Null }
$Class = MapOf CLASS className classId
$Section = MapOf SECTION sectionName sectionId
$RoomType = MapOf ROOM_TYPE roomTypeName roomTypeId
$Room = MapOf ROOM roomNo roomId
foreach ($r in @(@('107', 'Class Room 7', 'Classroom', 1, 40), @('203', 'Biology Lab', 'Science Lab', 2, 30))) {
    if (-not $Room[$r[0]]) {
        Save ROOM @{ roomId = 0; roomNo = $r[0]; roomName = $r[1]; roomTypeId = $RoomType[$r[2]]; buildingName = 'Main Block'; floorNo = $r[3]
                     capacity = $r[4]; roomStatus = 'Available'; isActive = $true } | Out-Null
    }
}
$Room = MapOf ROOM roomNo roomId

Say '--- Subjects and the XI elective group'
$Subject = MapOf SUBJECT subjectName subjectId
foreach ($s in @(@('Physics', 'PHY', $false, 20), @('Chemistry', 'CHE', $false, 21), @('Biology', 'BIO', $true, 22), @('Computer Science (XI-XII)', 'CSX', $true, 23))) {
    if (-not $Subject[$s[0]]) { Save SUBJECT @{ subjectId = 0; subjectName = $s[0]; subjectCode = $s[1]; isElective = $s[2]; hasComponents = $false; displayOrder = $s[3]; isActive = $true } | Out-Null }
}
$Subject = MapOf SUBJECT subjectName subjectId
$groupName = 'XI Science Elective'
$Group = MapOf ELECTIVE_ALLOCATION groupName electiveGroupId
if (-not $Group[$groupName]) {
    Save ELECTIVE_ALLOCATION @{ electiveGroupId = 0; groupName = $groupName; remarks = 'Std XI-XII: pick Biology or Computer Science (taught at the same time in different labs)'; isActive = $true } | Out-Null
    $Group = MapOf ELECTIVE_ALLOCATION groupName electiveGroupId
    foreach ($s in 'Biology', 'Computer Science (XI-XII)') {
        Invoke-Api POST "/elective-groups/$($Group[$groupName])/subjects" @{ electiveGroupSubjectId = 0; subjectId = $Subject[$s]; isActive = $true } | Out-Null
    }
}
$G = $Group[$groupName]

Say '--- Class-subject allocation for Class 11'
$have = Rows (Invoke-Api GET '/data/CLASS_SUBJECT') | Where-Object { $_.classId -eq $Class['Class 11'] -and $_.acadYearId -eq $Y }
foreach ($s in 'Tamil', 'English', 'Mathematics', 'Physics', 'Chemistry') {
    if (-not ($have | Where-Object { $_.subjectId -eq $Subject[$s] })) {
        Save CLASS_SUBJECT @{ classSubjectAllotmentId = 0; acadYearId = $Y; classId = $Class['Class 11']; subjectId = $Subject[$s]; periodsPerWeek = 7; isCompulsory = $true; isActive = $true } | Out-Null
    }
}
if (-not ($have | Where-Object { $_.electiveGroupId -eq $G })) {
    Save CLASS_SUBJECT @{ classSubjectAllotmentId = 0; acadYearId = $Y; classId = $Class['Class 11']; electiveGroupId = $G; periodsPerWeek = 6; isCompulsory = $true
                          remarks = 'Biology students go to the Biology Lab, Computer Science students to the Computer Lab'; isActive = $true } | Out-Null
}

Say '--- Teachers for Class 11'
$Staff = @{}; foreach ($r in (Rows (Invoke-Api GET '/staff'))) { $Staff[[string]$r.firstName] = $r.staffId }
$i = 0
foreach ($s in @(
    @('Sathya', 'Moorthy', 'Male', 'Physics', 'PG Assistant', 'M.Sc. (Physics), B.Ed.'), @('Ravi', 'Shankar', 'Male', 'Chemistry', 'PG Assistant', 'M.Sc. (Chemistry), B.Ed.'),
    @('Deepa', 'Krishnan', 'Female', 'Biology', 'PG Assistant', 'M.Sc. (Botany), B.Ed.'), @('Vignesh', 'Kumar', 'Male', 'Computer Science', 'PG Assistant', 'M.C.A., B.Ed.'),
    @('Anitha', 'Raj', 'Female', 'Mathematics', 'PG Assistant', 'M.Sc. (Maths), B.Ed.'), @('Revathi', 'Sundar', 'Female', 'English', 'PG Assistant', 'M.A. (English), B.Ed.'),
    @('Selvi', 'Murugan', 'Female', 'Tamil', 'PG Assistant', 'M.A. (Tamil), B.Ed.'))) {
    $i++
    if ($Staff[$s[0]]) { continue }
    $body = @{ staffId = 0; staffType = 'Teaching'; isActive = $true; firstName = $s[0]; lastName = $s[1]; gender = $s[2]; dob = ('198{0}-0{1}-1{0}' -f $i, (($i % 9) + 1))
               dateOfJoining = '2018-06-04'; designation = $s[4]; department = $s[3]; qualification = $s[5]; experienceYears = 6 + $i
               mobileNo = ('98421{0:D5}' -f (70000 + $i)); email = "$($s[0].ToLower())@demoschool.in"; bloodGroup = 'O+'; address = 'Coimbatore' }
    Say "  $((Invoke-Api POST '/staff' $body).message)"
}
$Staff = @{}; foreach ($r in (Rows (Invoke-Api GET '/staff'))) { $Staff[[string]$r.firstName] = $r.staffId }

Say '--- Class-section 11 - A'
$CsaMap = MapOf CLASS_SECTION classSectionName classSectionAllotmentId
$csaName = 'Class 11 - A (2026-27)'
if (-not $CsaMap[$csaName]) {
    Save CLASS_SECTION @{ classSectionAllotmentId = 0; acadYearId = $Y; classId = $Class['Class 11']; sectionId = $Section['A']; maxStrength = 40
                          classTeacherStaffId = $Staff['Sathya']; homeRoomId = $Room['107']; remarks = 'Science stream'; isActive = $true } | Out-Null
    $CsaMap = MapOf CLASS_SECTION classSectionName classSectionAllotmentId
}
$C11 = $CsaMap[$csaName]

Say '--- Teacher-subject allotment for 11 - A'
$teach = [ordered]@{ 'Tamil' = 'Selvi'; 'English' = 'Revathi'; 'Mathematics' = 'Anitha'; 'Physics' = 'Sathya'; 'Chemistry' = 'Ravi'; 'Biology' = 'Deepa'; 'Computer Science (XI-XII)' = 'Vignesh' }
$existing = Rows (Invoke-Api GET '/data/TEACHER_SUBJECT') | Where-Object { $_.classSectionAllotmentId -eq $C11 }
foreach ($s in $teach.Keys) {
    if (-not ($existing | Where-Object { $_.subjectId -eq $Subject[$s] })) {
        Save TEACHER_SUBJECT @{ teacherSubjectAllotmentId = 0; classSectionAllotmentId = $C11; subjectId = $Subject[$s]; staffId = $Staff[$teach[$s]]; isActive = $true } | Out-Null
    }
}
$TSA = @{}
foreach ($r in (Rows (Invoke-Api GET '/data/TEACHER_SUBJECT') | Where-Object { $_.classSectionAllotmentId -eq $C11 })) { $TSA[[string]$r.subjectName] = $r.teacherSubjectAllotmentId }

# ------------------------------------------------------------------ students
Say '--- Students of 11 - A (3 chose Biology, 3 chose Computer Science)'
$kids = @(
    @('Arjun', 'S', 'Male', '2010-04-11', 1, 'Computer Science (XI-XII)'), @('Bhavya', 'R', 'Female', '2010-06-23', 2, 'Biology'),
    @('Charulatha', 'M', 'Female', '2010-02-08', 3, 'Computer Science (XI-XII)'), @('Dhanush', 'K', 'Male', '2010-09-30', 4, 'Biology'),
    @('Ezhil', 'P', 'Male', '2010-01-17', 5, 'Computer Science (XI-XII)'), @('Gayathri', 'V', 'Female', '2010-07-05', 6, 'Biology'))
$Stu = @{}; foreach ($r in (Rows (Invoke-Api GET '/students'))) { $Stu[[string]$r.firstName] = $r.studentId }
$n = 0
foreach ($k in $kids) {
    $n++
    if ($Stu[$k[0]]) { continue }
    Save STUDENT_APPLICATION @{ applicationId = 0; acadYearId = $Y; applyingClassId = $Class['Class 11']; firstName = $k[0]; lastName = $k[1]; dob = $k[3]; gender = $k[2]
        fatherName = "Mr. $($k[1]) $($k[0])"; fatherMobileNo = ('98960{0:D5}' -f (20000 + $n)); motherName = "Mrs. $($k[1])"; motherMobileNo = ('98970{0:D5}' -f (20000 + $n))
        email = "$($k[0].ToLower())@parentmail.in"; address = "$n, RS Puram, Coimbatore"; previousSchool = 'Govt. High School, Gandhipuram' } | Out-Null
    $app = Rows (Invoke-Api GET '/admissions/pending') | Where-Object { $_.firstName -eq $k[0] } | Select-Object -First 1
    Invoke-Api POST "/admissions/$($app.applicationId)/admit" @{ classSectionAllotmentId = $C11; admissionDate = '2026-06-03'; rollNo = $k[4]; createLogin = $false } | Out-Null
}
$Stu = @{}; foreach ($r in (Rows (Invoke-Api GET '/students'))) { $Stu[[string]$r.firstName] = $r.studentId }
$choices = @($kids | ForEach-Object { @{ StudentId = $Stu[$_[0]]; SubjectId = $Subject[$_[5]] } })
Say ('  ' + (Invoke-Api PUT "/student-electives/$C11/groups/$G" $choices).message)

# ------------------------------------------------------------------ timetable with elective split periods
Say '--- Timetable for 11 - A (Mon-Sat; 6 elective-split periods)'
$Period = MapOf PERIOD periodName periodId
$teachPeriods = 'Period 1', 'Period 2', 'Period 3', 'Period 4', 'Period 5', 'Period 6', 'Period 7'
$splitAt = @{ 1 = 'Period 1'; 2 = 'Period 3'; 3 = 'Period 5'; 4 = 'Period 2'; 5 = 'Period 6'; 6 = 'Period 4' }   # day -> period
$core = 'Physics', 'Chemistry', 'Mathematics', 'English', 'Tamil'
$k = 0
foreach ($d in 1..6) {
    foreach ($p in $teachPeriods) {
        if ($splitAt[$d] -eq $p) {
            $r = Invoke-Api PUT "/timetable/$C11/cell" @{ dayOfWeek = $d; periodId = $Period[$p]; electiveGroupId = $G
                entries = @(@{ teacherSubjectAllotmentId = $TSA['Computer Science (XI-XII)']; roomId = $Room['202'] },
                            @{ teacherSubjectAllotmentId = $TSA['Biology']; roomId = $Room['203'] }) }
            Say "  day $d, ${p}: $($r.message)"
        } else {
            $subj = $core[$k % $core.Count]; $k++
            Invoke-Api PUT "/timetable/$C11/cell" @{ dayOfWeek = $d; periodId = $Period[$p]; teacherSubjectAllotmentId = $TSA[$subj]; roomId = $Room['107'] } | Out-Null
        }
    }
}

# ------------------------------------------------------------------ exam holidays (no attendance)
Say '--- Exam Holiday category and study holidays for Class 11'
$Cat = MapOf CALENDAR categoryName eventCategoryId
if (-not $Cat['Exam Holiday']) {
    Save CALENDAR @{ eventCategoryId = 0; categoryName = 'Exam Holiday'; colorCode = '#9333EA'; isHoliday = $true; displayOrder = 7; isActive = $true } | Out-Null
    $Cat = MapOf CALENDAR categoryName eventCategoryId
}
$events = Rows (Invoke-Api GET '/data/EVENT')
foreach ($e in @(@('Study holiday - Unit Test 3 (Std XI)', '2026-11-18', '2026-11-18'), @('Study holidays - Half-yearly exams (Std XI)', '2026-12-03', '2026-12-04'))) {
    if ($events | Where-Object { $_.eventTitle -eq $e[0] }) { continue }
    Save EVENT @{ eventId = 0; acadYearId = $Y; eventCategoryId = $Cat['Exam Holiday']; eventTitle = $e[0]; startDate = $e[1]; endDate = $e[2]
                  classIds = @($Class['Class 11']); description = 'Study leave before the examination: no classes and no attendance for Std XI.'
                  isPublished = $true; isActive = $true } | Out-Null
}

# ------------------------------------------------------------------ attendance with On Duty sessions
Say '--- Attendance 9-17 Nov 2026 (with On Duty)'
$rand = New-Object System.Random 11
$od = @{
    '2026-11-12' = @{ 'Arjun' = @('O', 'O', 'Inter-school science exhibition at PSG Public School'); 'Bhavya' = @('O', 'O', 'Inter-school science exhibition at PSG Public School') }
    '2026-11-13' = @{ 'Ezhil' = @('O', 'P', 'District chess tournament (forenoon)') }
    '2026-11-16' = @{ 'Gayathri' = @('P', 'O', 'Zonal athletics meet - 400 m relay') }
}
foreach ($date in '2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13', '2026-11-16', '2026-11-17') {
    $students = Rows (Invoke-Api GET "/attendance/$C11`?date=$date").students
    $marks = @($students | ForEach-Object {
        $fn = ($_.studentName -split ' ')[0]
        if ($od[$date] -and $od[$date][$fn]) { $x = $od[$date][$fn]; @{ StudentId = $_.studentId; ForenoonStatus = $x[0]; AfternoonStatus = $x[1]; Remarks = $x[2] } }
        else {
            $v = $rand.Next(100)
            $s = if ($v -lt 86) { @('P', 'P') } elseif ($v -lt 92) { @('P', 'A') } elseif ($v -lt 97) { @('A', 'A') } else { @('L', 'L') }
            @{ StudentId = $_.studentId; ForenoonStatus = $s[0]; AfternoonStatus = $s[1]; Remarks = $(if ($s[0] -eq 'L') { 'Medical leave' } else { $null }) }
        } })
    if ($marks.Count) { Invoke-Api PUT "/attendance/$C11`?date=$date" $marks | Out-Null }
}

# ------------------------------------------------------------------ school profile (letterhead)
Say '--- School profile'
$profile = Invoke-Api GET '/school-profile'
if (-not $profile.address) {
    Say ('  ' + (Invoke-Api PUT '/school-profile' @{ address = '12, Gandhi Road, Coimbatore - 641001, Tamil Nadu'; phone = '0422 2345678'; email = 'office@demoschool.in'
        website = 'www.demoschool.in'; affiliation = 'Recognised by the Directorate of School Education, Tamil Nadu'; motto = 'Learn - Lead - Serve'
        principalName = 'Dr. R. Meenakshi' }).message)
}

Say ''
Say 'Done. Open Timetable Planner -> Class 11 - A (2026-27): the split periods show Computer Science (Lab 202) and Biology (Lab 203).'
