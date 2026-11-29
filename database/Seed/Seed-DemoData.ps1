<#
    School ERP - demo data
    ----------------------
    Registers a new school (or uses -SchoolCode) and fills every screen with realistic sample data through the API,
    so every value passes the same validation as the screens:
      * 1 admin login (admin / Admin@123) and 2 teacher logins (kavitha / Teach@123, suresh / Teach@123)
      * at least 5 rows on every screen
    The dates are for academic year 2026-27 (June 2026 - April 2027).

    Usage (the API must be running):
        powershell -ExecutionPolicy Bypass -File "D:\ERP School\database\Seed\Seed-DemoData.ps1"
        powershell -ExecutionPolicy Bypass -File "D:\ERP School\database\Seed\Seed-DemoData.ps1" -ApiUrl http://localhost:5041/api
#>
param(
    [string]$ApiUrl = 'http://localhost:5041/api',
    [string]$SchoolName = 'Demo Public School',
    [string]$SchoolCode = ''
)
$ErrorActionPreference = 'Stop'

# ------------------------------------------------------------------ helpers
function Invoke-Api([string]$Method, [string]$Path, $Body = $null, [hashtable]$Headers = $null) {
    $req = @{ Method = $Method; Uri = "$ApiUrl$Path"; ContentType = 'application/json; charset=utf-8'; TimeoutSec = 180 }
    if ($Headers) { $req.Headers = $Headers }
    if ($null -ne $Body) { $req.Body = [Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject $Body -Depth 8 -Compress)) }
    try { return Invoke-RestMethod @req }
    catch {
        $detail = $_.ErrorDetails.Message
        if (-not $detail -and $_.Exception.Response) {
            try { $detail = (New-Object IO.StreamReader($_.Exception.Response.GetResponseStream())).ReadToEnd() } catch { }
        }
        if (-not $detail) { $detail = $_.Exception.Message }
        throw "$Method $Path failed: $detail"
    }
}
function Say([string]$text) { Write-Host $text }
function Rows($result) { if ($null -eq $result) { return @() }; return @($result | ForEach-Object { $_ }) }
function Login([string]$user, [string]$password) {
    $r = Invoke-Api POST '/auth/login' @{ schoolCode = $script:SchoolCode; userName = $user; password = $password }
    return @{ Authorization = "Bearer $($r.token)" }
}
function Save([string]$screen, [hashtable]$body, [hashtable]$as = $script:A) {
    $r = Invoke-Api POST "/data/$screen" $body $as
    return $r.message
}
function MapOf([string]$screen, [string]$keyProp, [string]$idProp) {
    $h = @{}
    foreach ($r in (Rows (Invoke-Api GET "/data/$screen" $null $script:A))) { $h[[string]$r.$keyProp] = $r.$idProp }
    return $h
}

# ------------------------------------------------------------------ school + admin
for ($i = 0; $i -lt 60; $i++) { try { $null = Invoke-RestMethod "$ApiUrl/registration/config" -TimeoutSec 5; break } catch { Start-Sleep 3 } }
if (-not $SchoolCode) {
    $reg = Invoke-Api POST '/registration' @{
        schoolName = $SchoolName; userName = 'admin'; password = 'Admin@123'; email = 'admin@demoschool.in'
        phone = '9876543210'; address = '12, Gandhi Road, Coimbatore - 641001'
    }
    $script:SchoolCode = $reg.schoolCode
    Say "School registered: $($reg.schoolCode) ($SchoolName)"
} else { $script:SchoolCode = $SchoolCode }
$script:A = Login 'admin' 'Admin@123'

# ------------------------------------------------------------------ academic years (the active one last)
Say '--- Academic years'
foreach ($y in @(
    @('2023-24', '2023-06-01', '2024-04-30'), @('2024-25', '2024-06-01', '2025-04-30'), @('2025-26', '2025-06-01', '2026-04-30'),
    @('2027-28', '2027-06-01', '2028-04-30'), @('2026-27', '2026-06-01', '2027-04-30'))) {
    Save ACADEMIC_YEAR @{ acadYearId = 0; yearName = $y[0]; fromDate = $y[1]; toDate = $y[2]; isActive = ($y[0] -eq '2026-27') } | Out-Null
}
$Year = MapOf ACADEMIC_YEAR yearName acadYearId
$Y = $Year['2026-27']; $Ylast = $Year['2025-26']

Say '--- Classes, sections'
foreach ($n in 1..6) { Save CLASS @{ classId = 0; className = "Class $n"; displayOrder = $n; isActive = $true } | Out-Null }
foreach ($s in 'A', 'B', 'C', 'D', 'E') { Save SECTION @{ sectionId = 0; sectionName = $s; isActive = $true } | Out-Null }
$Class = MapOf CLASS className classId
$Section = MapOf SECTION sectionName sectionId

Say '--- Rooms, facilities'
$RoomType = MapOf ROOM_TYPE roomTypeName roomTypeId
foreach ($r in @(
    @('101', 'Class Room 1', 'Classroom', 'Main Block', 1, 40), @('102', 'Class Room 2', 'Classroom', 'Main Block', 1, 40),
    @('103', 'Class Room 3', 'Classroom', 'Main Block', 1, 40), @('104', 'Class Room 4', 'Classroom', 'Main Block', 1, 40),
    @('105', 'Class Room 5', 'Classroom', 'Main Block', 1, 40), @('106', 'Class Room 6', 'Classroom', 'Main Block', 1, 40),
    @('201', 'Science Lab', 'Science Lab', 'Main Block', 2, 30), @('202', 'Computer Lab', 'Computer Lab', 'Main Block', 2, 30),
    @('G01', 'Library', 'Library', 'Annex', 0, 60), @('AUD', 'Main Auditorium', 'Auditorium', 'Annex', 0, 300))) {
    Save ROOM @{ roomId = 0; roomNo = $r[0]; roomName = $r[1]; roomTypeId = $RoomType[$r[2]]; buildingName = $r[3]; floorNo = $r[4]
                 capacity = $r[5]; roomStatus = 'Available'; isActive = $true } | Out-Null
}
$Room = MapOf ROOM roomNo roomId
foreach ($f in 'Projector', 'Smart Board', 'Air Conditioner', 'CCTV Camera', 'Lab Workbench', 'Computer System') {
    Save FACILITY @{ facilityId = 0; facilityName = $f; isActive = $true } | Out-Null
}
$Facility = MapOf FACILITY facilityName facilityId
foreach ($m in @(@('101', 'Smart Board', 1), @('101', 'CCTV Camera', 1), @('102', 'Projector', 1), @('201', 'Lab Workbench', 8),
                 @('202', 'Computer System', 30), @('202', 'Air Conditioner', 2), @('AUD', 'Projector', 2), @('AUD', 'Air Conditioner', 4))) {
    Save ROOM_FACILITY @{ roomFacilityId = 0; roomId = $Room[$m[0]]; facilityId = $Facility[$m[1]]; quantity = $m[2]; isActive = $true } | Out-Null
}

Say '--- Subjects, components, electives'
Save SUBJECT_TYPE @{ subjectTypeId = 0; subjectTypeName = 'Internal Assessment'; displayOrder = 5; isActive = $true } | Out-Null
$order = 0
foreach ($s in @(
    @('Tamil', 'TAM', $false, $false), @('English', 'ENG', $false, $false), @('Mathematics', 'MAT', $false, $false),
    @('Science', 'SCI', $false, $true), @('Social Science', 'SOC', $false, $false), @('Computer Science', 'CSC', $false, $true),
    @('Hindi', 'HIN', $true, $false), @('French', 'FRE', $true, $false), @('Drawing', 'DRW', $true, $false), @('Music', 'MUS', $true, $false),
    @('Yoga', 'YOG', $true, $false), @('Karate', 'KAR', $true, $false), @('Robotics', 'ROB', $true, $false), @('Eco Club', 'ECO', $true, $false),
    @('Gardening', 'GAR', $true, $false), @('Pottery', 'POT', $true, $false))) {
    $order++
    Save SUBJECT @{ subjectId = 0; subjectName = $s[0]; subjectCode = $s[1]; isElective = $s[2]; hasComponents = $s[3]; displayOrder = $order; isActive = $true } | Out-Null
}
$Subject = MapOf SUBJECT subjectName subjectId
$SubType = MapOf SUBJECT_TYPE subjectTypeName subjectTypeId
foreach ($c in @(@('Science', 'Theory', 80, 28, 1), @('Science', 'Practical', 20, 7, 2), @('Computer Science', 'Theory', 60, 21, 1),
                 @('Computer Science', 'Practical', 30, 10, 2), @('Computer Science', 'Project', 10, 4, 3))) {
    Save SUBJECT_COMPONENT @{ subjectComponentId = 0; subjectId = $Subject[$c[0]]; subjectTypeId = $SubType[$c[1]]; maxMarks = $c[2]
                              passMarks = $c[3]; displayOrder = $c[4]; isActive = $true } | Out-Null
}
$groups = [ordered]@{ 'Second Language' = @('Hindi', 'French'); 'Arts' = @('Drawing', 'Music'); 'Physical Education' = @('Yoga', 'Karate')
                      'Club Activity' = @('Robotics', 'Eco Club'); 'Vocational Skills' = @('Gardening', 'Pottery') }
foreach ($g in $groups.Keys) { Save ELECTIVE_ALLOCATION @{ electiveGroupId = 0; groupName = $g; remarks = "Pick one of: $($groups[$g] -join ', ')"; isActive = $true } | Out-Null }
$Group = MapOf ELECTIVE_ALLOCATION groupName electiveGroupId
foreach ($g in $groups.Keys) {
    foreach ($s in $groups[$g]) { Invoke-Api POST "/elective-groups/$($Group[$g])/subjects" @{ electiveGroupSubjectId = 0; subjectId = $Subject[$s]; isActive = $true } $A | Out-Null }
}

Say '--- Class-subject allocation, periods'
foreach ($n in 1..6) {
    $subs = @('Tamil', 'English', 'Mathematics', 'Science', 'Social Science'); if ($n -ge 4) { $subs += 'Computer Science' }
    foreach ($s in $subs) {
        Save CLASS_SUBJECT @{ classSubjectAllotmentId = 0; acadYearId = $Y; classId = $Class["Class $n"]; subjectId = $Subject[$s]; periodsPerWeek = 6; isCompulsory = $true; isActive = $true } | Out-Null
    }
    Save CLASS_SUBJECT @{ classSubjectAllotmentId = 0; acadYearId = $Y; classId = $Class["Class $n"]; electiveGroupId = $Group['Second Language']; periodsPerWeek = 4; isCompulsory = $true; isActive = $true } | Out-Null
    if ($n -le 3) { Save CLASS_SUBJECT @{ classSubjectAllotmentId = 0; acadYearId = $Y; classId = $Class["Class $n"]; electiveGroupId = $Group['Arts']; periodsPerWeek = 2; isCompulsory = $true; isActive = $true } | Out-Null }
}
foreach ($p in @(@(1, 'Period 1', '09:00', '09:45', $false), @(2, 'Period 2', '09:45', '10:30', $false), @(3, 'Short Break', '10:30', '10:45', $true),
                 @(4, 'Period 3', '10:45', '11:30', $false), @(5, 'Period 4', '11:30', '12:15', $false), @(6, 'Lunch Break', '12:15', '13:00', $true),
                 @(7, 'Period 5', '13:00', '13:45', $false), @(8, 'Period 6', '13:45', '14:30', $false), @(9, 'Period 7', '14:30', '15:15', $false))) {
    Save PERIOD @{ periodId = 0; periodNo = $p[0]; periodName = $p[1]; startTime = "$($p[2]):00"; endTime = "$($p[3]):00"; isBreak = $p[4]; isActive = $true } | Out-Null
}
$Period = MapOf PERIOD periodName periodId

Say '--- Staff (2 teacher logins)'
$teacherRole = (Rows (Invoke-Api GET '/lookups/roles' $null $A) | Where-Object { $_.name -eq 'Teacher' }).id
foreach ($s in @(
    @{ firstName = 'Kavitha'; lastName = 'Ramesh'; gender = 'Female'; dob = '1988-04-12'; dateOfJoining = '2015-06-01'; designation = 'PG Assistant'; department = 'Mathematics'
       qualification = 'M.Sc., B.Ed.'; experienceYears = 11; mobileNo = '9842011111'; email = 'kavitha@demoschool.in'; login = 'kavitha' },
    @{ firstName = 'Suresh'; lastName = 'Kumar'; gender = 'Male'; dob = '1985-09-23'; dateOfJoining = '2013-06-03'; designation = 'BT Assistant'; department = 'English'
       qualification = 'M.A., B.Ed.'; experienceYears = 13; mobileNo = '9842022222'; email = 'suresh@demoschool.in'; login = 'suresh' },
    @{ firstName = 'Lakshmi'; lastName = 'Narayanan'; gender = 'Female'; dob = '1983-01-30'; dateOfJoining = '2010-06-07'; designation = 'BT Assistant'; department = 'Tamil'
       qualification = 'M.A., M.Ed.'; experienceYears = 16; mobileNo = '9842033333'; email = 'lakshmi@demoschool.in' },
    @{ firstName = 'Priya'; lastName = 'Sharma'; gender = 'Female'; dob = '1992-07-08'; dateOfJoining = '2019-06-03'; designation = 'Language Teacher'; department = 'Languages'
       qualification = 'M.A. (Hindi), B.Ed.'; experienceYears = 7; mobileNo = '9842044444'; email = 'priya@demoschool.in' },
    @{ firstName = 'Arun'; lastName = 'Prakash'; gender = 'Male'; dob = '1990-11-15'; dateOfJoining = '2017-06-05'; designation = 'PG Assistant'; department = 'Science'
       qualification = 'M.Sc. (Physics), B.Ed.'; experienceYears = 9; mobileNo = '9842055555'; email = 'arun@demoschool.in' },
    @{ firstName = 'Meena'; lastName = 'Devi'; gender = 'Female'; dob = '1987-03-19'; dateOfJoining = '2016-07-01'; designation = 'Office Assistant'; department = 'Office'
       qualification = 'B.Com.'; experienceYears = 10; mobileNo = '9842066666'; email = 'office@demoschool.in'; staffType = 'Non-Teaching' })) {
    $body = @{ staffId = 0; staffType = 'Teaching'; isActive = $true; bloodGroup = 'B+'; address = 'Coimbatore' }
    foreach ($k in $s.Keys) { if ($k -ne 'login') { $body[$k] = $s[$k] } }
    if ($s.login) { $body.createLogin = $true; $body.loginUserName = $s.login; $body.password = 'Teach@123'; $body.loginRoleId = $teacherRole }
    $r = Invoke-Api POST '/staff' $body $A
    Say "  $($r.message)"
}
$Staff = @{}; foreach ($r in (Rows (Invoke-Api GET '/staff' $null $A))) { $Staff[[string]$r.firstName] = $r.staffId }

Say '--- Class-sections'
foreach ($cs in @(
    @($Y, 'Class 1', 'A', 'Kavitha', '101'), @($Y, 'Class 1', 'B', 'Arun', '102'), @($Y, 'Class 2', 'A', 'Suresh', '103'),
    @($Y, 'Class 3', 'A', 'Lakshmi', '104'), @($Y, 'Class 4', 'A', 'Priya', '105'), @($Y, 'Class 5', 'A', $null, '106'),
    @($Ylast, 'Class 1', 'A', 'Kavitha', $null), @($Ylast, 'Class 2', 'A', 'Suresh', $null))) {
    $body = @{ classSectionAllotmentId = 0; acadYearId = $cs[0]; classId = $Class[$cs[1]]; sectionId = $Section[$cs[2]]; maxStrength = 40; isActive = $true }
    if ($cs[3]) { $body.classTeacherStaffId = $Staff[$cs[3]] }
    if ($cs[4]) { $body.homeRoomId = $Room[$cs[4]] }
    Save CLASS_SECTION $body | Out-Null
}
$CsaMap = MapOf CLASS_SECTION classSectionName classSectionAllotmentId
function Csa([string]$cls, [string]$sec, [string]$year = '2026-27') { return $CsaMap["$cls - $sec ($year)"] }

Say '--- Teacher-subject allotment'
foreach ($t in @(
    @('Class 1', 'A', 'Tamil', 'Lakshmi'), @('Class 1', 'A', 'English', 'Suresh'), @('Class 1', 'A', 'Mathematics', 'Kavitha'),
    @('Class 1', 'A', 'Science', 'Kavitha'), @('Class 1', 'A', 'Social Science', 'Suresh'), @('Class 1', 'A', 'Hindi', 'Priya'),
    @('Class 1', 'A', 'French', 'Arun'), @('Class 1', 'A', 'Drawing', 'Lakshmi'), @('Class 1', 'A', 'Music', 'Priya'),
    @('Class 1', 'B', 'Tamil', 'Lakshmi'), @('Class 1', 'B', 'English', 'Suresh'), @('Class 1', 'B', 'Mathematics', 'Kavitha'),
    @('Class 1', 'B', 'Science', 'Kavitha'), @('Class 1', 'B', 'Social Science', 'Arun'),
    @('Class 2', 'A', 'Tamil', 'Lakshmi'), @('Class 2', 'A', 'English', 'Suresh'), @('Class 2', 'A', 'Mathematics', 'Kavitha'),
    @('Class 2', 'A', 'Science', 'Arun'), @('Class 2', 'A', 'Social Science', 'Suresh'), @('Class 2', 'A', 'Hindi', 'Priya'),
    @('Class 3', 'A', 'Tamil', 'Lakshmi'), @('Class 3', 'A', 'English', 'Priya'), @('Class 3', 'A', 'Mathematics', 'Priya'),
    @('Class 3', 'A', 'Science', 'Arun'), @('Class 3', 'A', 'Social Science', 'Arun'),
    @('Class 4', 'A', 'Computer Science', 'Arun'), @('Class 4', 'A', 'Mathematics', 'Kavitha'), @('Class 5', 'A', 'English', 'Suresh'))) {
    Save TEACHER_SUBJECT @{ teacherSubjectAllotmentId = 0; classSectionAllotmentId = (Csa $t[0] $t[1]); subjectId = $Subject[$t[2]]; staffId = $Staff[$t[3]]; isActive = $true } | Out-Null
}
$TSA = @{}
foreach ($r in (Rows (Invoke-Api GET '/data/TEACHER_SUBJECT' $null $A))) { $TSA["$($r.classSectionAllotmentId)|$($r.subjectName)"] = $r.teacherSubjectAllotmentId }
function Tsa([int]$csa, [string]$subject) { return $TSA["$csa|$subject"] }

Say '--- Timetable (Class 1-A and 2-A, Monday to Friday, periods 1-5)'
$teach = @('Period 1', 'Period 2', 'Period 3', 'Period 4', 'Period 5')
$plan = @{ (Csa 'Class 1' 'A') = @('Tamil', 'English', 'Mathematics', 'Science', 'Social Science')
           (Csa 'Class 2' 'A') = @('English', 'Mathematics', 'Social Science', 'Tamil', 'Science') }
foreach ($csa in $plan.Keys) {
    foreach ($d in 1..5) { foreach ($p in 0..4) {
        $subj = $plan[$csa][($p + $d - 1) % 5]
        Invoke-Api PUT "/timetable/$csa/cell" @{ dayOfWeek = $d; periodId = $Period[$teach[$p]]; teacherSubjectAllotmentId = (Tsa $csa $subj) } $A | Out-Null
    } }
}

Say '--- Alternative timetable (Kavitha on leave, Priya substitutes)'
$alt = 0
foreach ($date in @(@('2026-11-13', 5), @('2026-11-18', 3))) {
    foreach ($csa in $plan.Keys) {
        $entries = Rows (Invoke-Api GET "/timetable/$csa" $null $A).entries
        foreach ($e in ($entries | Where-Object { $_.dayOfWeek -eq $date[1] -and $_.staffId -eq $Staff['Kavitha'] })) {
            Invoke-Api PUT '/alt-timetable' @{ alternateDate = $date[0]; classTimetableId = $e.classTimetableId; substituteStaffId = $Staff['Priya']
                                               reason = 'Kavitha Ramesh on casual leave'; isActive = $true } $A | Out-Null
            $alt++
        }
    }
}
Say "  $alt substitutions"

# ------------------------------------------------------------------ students
Say '--- Applications and admissions'
$fathers = 'Ramesh', 'Senthil', 'Karthik', 'Muthu', 'Ganesh', 'Vijay', 'Prakash', 'Saravanan', 'Mohan', 'Balaji', 'Rajesh', 'Anand', 'Kumar', 'Selvam', 'Murugan', 'Dinesh'
$kids = @(
    # first, last, gender, dob, year, class, section to admit (or 'pending' / 'reject'), roll
    @('Aarav', 'R', 'Male', '2019-03-14', '2025-26', 'Class 1', 'A', 1), @('Diya', 'S', 'Female', '2019-05-02', '2025-26', 'Class 1', 'A', 2),
    @('Kavin', 'K', 'Male', '2019-01-21', '2025-26', 'Class 1', 'A', 3), @('Meera', 'M', 'Female', '2019-07-30', '2025-26', 'Class 1', 'A', 4),
    @('Nila', 'G', 'Female', '2019-02-11', '2025-26', 'Class 1', 'A', 5), @('Rohan', 'V', 'Male', '2019-09-05', '2025-26', 'Class 1', 'A', 6),
    @('Sanjay', 'P', 'Male', '2018-04-18', '2025-26', 'Class 2', 'A', 11), @('Tara', 'S', 'Female', '2018-06-25', '2025-26', 'Class 2', 'A', 12),
    @('Vishal', 'M', 'Male', '2018-08-09', '2025-26', 'Class 2', 'A', 13), @('Yazhini', 'B', 'Female', '2018-12-01', '2025-26', 'Class 2', 'A', 14),
    @('Adhira', 'R', 'Female', '2020-02-17', '2026-27', 'Class 1', 'A', 1), @('Bharath', 'A', 'Male', '2020-04-03', '2026-27', 'Class 1', 'A', 2),
    @('Charan', 'K', 'Male', '2020-01-29', '2026-27', 'Class 1', 'A', 3), @('Dharshini', 'S', 'Female', '2020-06-12', '2026-27', 'Class 1', 'A', 4),
    @('Eshwar', 'M', 'Male', '2020-03-08', '2026-27', 'Class 1', 'A', 5), @('Fathima', 'Z', 'Female', '2020-05-21', '2026-27', 'Class 1', 'A', 6),
    @('Gokul', 'D', 'Male', '2020-07-14', '2026-27', 'Class 1', 'B', 1), @('Harini', 'V', 'Female', '2020-08-30', '2026-27', 'Class 1', 'B', 2),
    @('Ishaan', 'P', 'Male', '2020-09-09', '2026-27', 'Class 1', 'B', 3),
    @('Janani', 'R', 'Female', '2017-03-03', '2026-27', 'Class 3', 'A', 21), @('Kishore', 'T', 'Male', '2017-05-19', '2026-27', 'Class 3', 'A', 22),
    @('Lavanya', 'N', 'Female', '2017-10-10', '2026-27', 'Class 3', 'A', 23),
    @('Manoj', 'S', 'Male', '2016-02-22', '2026-27', 'Class 4', 'A', 1), @('Nandhini', 'K', 'Female', '2016-04-28', '2026-27', 'Class 4', 'A', 2),
    @('Om', 'P', 'Male', '2016-06-06', '2026-27', 'Class 4', 'A', 3), @('Pavithra', 'J', 'Female', '2016-09-16', '2026-27', 'Class 4', 'A', 4),
    @('Rahul', 'D', 'Male', '2015-01-12', '2026-27', 'Class 5', 'A', 1), @('Swetha', 'L', 'Female', '2015-03-27', '2026-27', 'Class 5', 'A', 2),
    @('Tharun', 'G', 'Male', '2020-11-02', '2026-27', 'Class 1', 'pending', 0), @('Uma', 'R', 'Female', '2015-07-07', '2026-27', 'Class 5', 'reject', 0),
    @('Varun', 'S', 'Male', '2018-02-14', '2026-27', 'Class 2', 'pending', 0))
$i = 0
foreach ($k in $kids) {
    $f = $fathers[$i % $fathers.Count]; $i++
    Save STUDENT_APPLICATION @{ applicationId = 0; acadYearId = $Year[$k[4]]; applyingClassId = $Class[$k[5]]; firstName = $k[0]; lastName = $k[1]
        dob = $k[3]; gender = $k[2]; fatherName = "$f $($k[1])"; fatherMobileNo = ('98940{0:D5}' -f (10000 + $i)); motherName = "Mrs. $f"
        motherMobileNo = ('98950{0:D5}' -f (10000 + $i)); email = "$($k[0].ToLower())@parentmail.in"; address = "$i, Anna Nagar, Coimbatore"
        previousSchool = $(if ($k[5] -eq 'Class 1') { 'Little Flower Kindergarten' } else { 'Govt. Primary School, Peelamedu' }) } | Out-Null
}
$pending = Rows (Invoke-Api GET '/admissions/pending' $null $A)
foreach ($k in $kids) {
    $app = $pending | Where-Object { $_.firstName -eq $k[0] } | Select-Object -First 1
    if ($k[6] -eq 'pending') { continue }
    if ($k[6] -eq 'reject') { Invoke-Api POST "/admissions/$($app.applicationId)/reject" @{ statusRemarks = 'Age criteria not met for Class 5' } $A | Out-Null; continue }
    $date = if ($k[4] -eq '2025-26') { '2025-06-05' } else { '2026-06-03' }
    Invoke-Api POST "/admissions/$($app.applicationId)/admit" @{ classSectionAllotmentId = (Csa $k[5] $k[6] $k[4]); admissionDate = $date; rollNo = $k[7]; createLogin = $false } $A | Out-Null
}
$Stu = @{}; foreach ($r in (Rows (Invoke-Api GET '/students' $null $A))) { $Stu[[string]$r.firstName] = $r.studentId }
Say "  $($Stu.Count) students admitted, 2 pending, 1 rejected"

Say '--- Promotion / demotion (2025-26 -> 2026-27)'
$m = Invoke-Api POST '/student-movement/promote' @{ fromClassSectionAllotmentId = (Csa 'Class 1' 'A' '2025-26'); toClassSectionAllotmentId = (Csa 'Class 2' 'A')
    studentIds = @($Stu['Aarav'], $Stu['Diya'], $Stu['Kavin'], $Stu['Meera'], $Stu['Nila']); changeDate = '2026-06-01'; reason = 'Passed the annual examination' } $A
Say "  $($m.message)"
$m = Invoke-Api POST '/student-movement/promote' @{ fromClassSectionAllotmentId = (Csa 'Class 2' 'A' '2025-26'); toClassSectionAllotmentId = (Csa 'Class 3' 'A')
    studentIds = @($Stu['Sanjay'], $Stu['Tara'], $Stu['Vishal']); changeDate = '2026-06-01'; reason = 'Passed the annual examination' } $A
Say "  $($m.message)"
foreach ($d in @(
    @('Rohan', 'Class 1', 'A', '2025-26', 'Class 1', 'B', '2026-06-01', 'Detained: long absence in 2025-26, repeats Class 1'),
    @('Yazhini', 'Class 2', 'A', '2025-26', 'Class 2', 'A', '2026-06-01', 'Detained: did not clear the annual examination'),
    @('Kishore', 'Class 3', 'A', '2026-27', 'Class 2', 'A', '2026-06-20', 'Placement test shows Class 2 level; moved on parent request'),
    @('Om', 'Class 4', 'A', '2026-27', 'Class 3', 'A', '2026-06-22', 'Admitted to a higher class by mistake'),
    @('Pavithra', 'Class 4', 'A', '2026-27', 'Class 3', 'A', '2026-06-22', 'Admitted to a higher class by mistake'))) {
    $m = Invoke-Api POST '/student-movement/demote' @{ fromClassSectionAllotmentId = (Csa $d[1] $d[2] $d[3]); toClassSectionAllotmentId = (Csa $d[4] $d[5])
        studentIds = @($Stu[$d[0]]); changeDate = $d[6]; reason = $d[7] } $A
    Say "  $($d[0]): $($m.message)"
}

Say '--- Student elective choices'
$c1a = Csa 'Class 1' 'A'; $c2a = Csa 'Class 2' 'A'
$choices = @(@{ StudentId = $Stu['Adhira']; SubjectId = $Subject['Hindi'] }, @{ StudentId = $Stu['Bharath']; SubjectId = $Subject['French'] },
             @{ StudentId = $Stu['Charan']; SubjectId = $Subject['Hindi'] }, @{ StudentId = $Stu['Dharshini']; SubjectId = $Subject['Hindi'] },
             @{ StudentId = $Stu['Eshwar']; SubjectId = $Subject['French'] }, @{ StudentId = $Stu['Fathima']; SubjectId = $Subject['Hindi'] })
Say ('  ' + (Invoke-Api PUT "/student-electives/$c1a/groups/$($Group['Second Language'])" $choices $A).message)
$choices = @(@{ StudentId = $Stu['Adhira']; SubjectId = $Subject['Drawing'] }, @{ StudentId = $Stu['Bharath']; SubjectId = $Subject['Music'] },
             @{ StudentId = $Stu['Charan']; SubjectId = $Subject['Drawing'] }, @{ StudentId = $Stu['Dharshini']; SubjectId = $Subject['Music'] },
             @{ StudentId = $Stu['Eshwar']; SubjectId = $Subject['Drawing'] }, @{ StudentId = $Stu['Fathima']; SubjectId = $Subject['Music'] })
Say ('  ' + (Invoke-Api PUT "/student-electives/$c1a/groups/$($Group['Arts'])" $choices $A).message)
$choices = @(@{ StudentId = $Stu['Aarav']; SubjectId = $Subject['Hindi'] }, @{ StudentId = $Stu['Diya']; SubjectId = $Subject['French'] },
             @{ StudentId = $Stu['Kavin']; SubjectId = $Subject['Hindi'] }, @{ StudentId = $Stu['Meera']; SubjectId = $Subject['Hindi'] },
             @{ StudentId = $Stu['Nila']; SubjectId = $Subject['French'] })
Say ('  ' + (Invoke-Api PUT "/student-electives/$c2a/groups/$($Group['Second Language'])" $choices $A).message)

Say '--- Discontinuation'
foreach ($d in @(
    @('Ishaan', 'Discontinue', '2026-08-10', 'Family moved to Chennai'), @('Ishaan', 'Rejoin', '2026-09-01', 'Family returned to Coimbatore'),
    @('Lavanya', 'Discontinue', '2026-10-05', 'Long-term illness'), @('Swetha', 'TC', '2026-10-20', 'Transfer to Kendriya Vidyalaya, Bengaluru'),
    @('Harini', 'Discontinue', '2026-11-02', 'Parents opted for home schooling'))) {
    $m = Invoke-Api POST '/student-movement/discontinue' @{ studentId = $Stu[$d[0]]; action = $d[1]; changeDate = $d[2]; reason = $d[3] } $A
    Say "  $($m.message)"
}

Say '--- Attendance (9 to 16 Nov 2026)'
$rand = New-Object System.Random 7
foreach ($csa in @($c1a, (Csa 'Class 1' 'B'), $c2a, (Csa 'Class 3' 'A'))) {
    foreach ($date in '2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13', '2026-11-16') {
        $students = Rows (Invoke-Api GET "/attendance/$csa`?date=$date" $null $A).students
        $marks = @($students | ForEach-Object {
            $x = $rand.Next(100); $st = if ($x -lt 85) { 'P' } elseif ($x -lt 92) { 'A' } elseif ($x -lt 97) { 'L' } else { 'H' }
            @{ StudentId = $_.studentId; AttendanceStatus = $st } })
        if ($marks.Count) { Invoke-Api PUT "/attendance/$csa`?date=$date" $marks $A | Out-Null }
    }
}

# ------------------------------------------------------------------ teaching
$K = Login 'kavitha' 'Teach@123'
$S = Login 'suresh' 'Teach@123'
Say '--- Lesson plans'
foreach ($lp in @(
    @($K, 'Class 1', 'Mathematics', 'Unit 1 - Numbers', 'Numbers 1 to 100', '2026-06-08', '2026-06-26', 12, @('Submit', 'Approve', 'Complete')),
    @($K, 'Class 1', 'Mathematics', 'Unit 2 - Addition', 'Addition of single-digit numbers', '2026-07-01', '2026-07-24', 10, @('Submit', 'Approve')),
    @($K, 'Class 1', 'Science', 'Unit 1 - Living things', 'Living and non-living things', '2026-11-16', '2026-11-27', 6, @('Submit')),
    @($S, 'Class 1', 'English', 'Unit 1 - Alphabet', 'Capital and small letters with phonics', '2026-06-08', '2026-07-03', 15, @('Submit', 'Approve', 'Complete')),
    @($S, 'Class 2', 'English', 'Unit 3 - Grammar', 'Naming words (nouns)', '2026-08-03', '2026-08-14', 6, @('Submit', 'Reject')),
    @($S, 'Class 2', 'Social Science', 'Unit 2 - Community', 'Our community helpers', '2026-11-23', '2026-12-04', 5, @()))) {
    $body = @{ lessonPlanId = 0; classId = $Class[$lp[1]]; subjectId = $Subject[$lp[2]]; unitName = $lp[3]; topicTitle = $lp[4]
               objectives = "Students will understand: $($lp[4].ToLower())"; teachingMethod = 'Activity-based learning with charts and group work'
               resourcesRequired = 'Charts, flash cards, workbook'; assessmentPlan = 'Oral questions and a short worksheet'
               plannedStartDate = $lp[5]; plannedEndDate = $lp[6]; periodsRequired = $lp[7] }
    Invoke-Api POST '/lesson-plans' $body $lp[0] | Out-Null
    $id = (Rows (Invoke-Api GET '/lesson-plans' $null $A) | Where-Object { $_.topicTitle -eq $lp[4] } | Select-Object -First 1).lessonPlanId
    foreach ($act in $lp[8]) {
        $as = if ($act -in 'Approve', 'Reject') { $A } else { $lp[0] }
        $b = @{ action = $act }
        if ($act -eq 'Reject') { $b.reviewRemarks = 'Add more examples and a hands-on activity' }
        if ($act -eq 'Approve') { $b.reviewRemarks = 'Good plan' }
        if ($act -eq 'Complete') { $b.actualCompletionDate = $lp[6] }
        Invoke-Api POST "/lesson-plans/$id/status" $b $as | Out-Null
    }
}

Say '--- Homework'
foreach ($hw in @(
    @($K, $c1a, 'Mathematics', 'Number names 1 to 20', 'Write the number names from 1 to 20 in your notebook.', '2026-11-09', '2026-11-11', 10, $true),
    @($K, $c1a, 'Science', 'Collect 5 leaves', 'Collect five different leaves and paste them in your scrap book.', '2026-11-10', '2026-11-13', 10, $true),
    @($S, $c1a, 'English', 'Phonics worksheet', 'Complete worksheet 4 on short vowel sounds.', '2026-11-11', '2026-11-12', 10, $true),
    @($S, $c2a, 'English', 'Make sentences', 'Make 5 sentences using naming words.', '2026-11-12', '2026-11-16', 10, $true),
    @($K, $c2a, 'Mathematics', 'Tables 2 to 5', 'Learn and write the multiplication tables 2 to 5.', '2026-11-16', '2026-11-19', 20, $true),
    @($A, $c1a, 'Tamil', 'Uyir ezhuthukkal', 'Write the 12 uyir ezhuthukkal three times.', '2026-11-16', '2026-11-18', 10, $false))) {
    $body = @{ homeworkId = 0; classSectionAllotmentId = $hw[1]; subjectId = $Subject[$hw[2]]; title = $hw[3]; description = $hw[4]
               assignedDate = $hw[5]; dueDate = $hw[6]; maxMarks = $hw[7]; isPublished = $hw[8]; isActive = $true }
    if ($hw[0] -eq $A) { $body.staffId = $Staff['Lakshmi'] }
    Invoke-Api POST '/homework' $body $hw[0] | Out-Null
}
foreach ($title in 'Number names 1 to 20', 'Phonics worksheet', 'Collect 5 leaves') {
    $hw = Rows (Invoke-Api GET '/homework' $null $A) | Where-Object { $_.title -eq $title } | Select-Object -First 1
    $subs = Rows (Invoke-Api GET "/homework-submissions/$($hw.homeworkId)" $null $A).students
    $checks = @(); $n = 0
    foreach ($sub in $subs) {
        $n++
        if ($n -eq 4) { $checks += @{ StudentId = $sub.studentId; SubmissionStatus = 'NotSubmitted'; TeacherRemarks = 'Not handed in' } }
        elseif ($title -ne 'Collect 5 leaves' -or $n -le 2) { $checks += @{ StudentId = $sub.studentId; SubmissionStatus = 'Checked'; MarksObtained = (6 + ($n % 5)); TeacherRemarks = $(if ($n % 2) { 'Good' } else { 'Neat work' }) } }
    }
    $who = if ($title -eq 'Phonics worksheet') { $S } else { $K }
    Invoke-Api PUT "/homework-submissions/$($hw.homeworkId)" $checks $who | Out-Null
}

Say '--- Assignments'
foreach ($as in @(
    @($K, $c1a, 'Mathematics', 'Shapes around us', 'Project', 'Find and draw 10 objects at home that are circles, squares or triangles.', '2026-11-02', '2026-11-30', 25, $true),
    @($K, (Csa 'Class 1' 'B'), 'Science', 'My pet animal', 'Individual', 'Write five sentences and paste a picture of a pet animal.', '2026-11-09', '2026-11-27', 20, $true),
    @($S, $c1a, 'English', 'Rhyme recitation', 'Presentation', 'Learn "Twinkle Twinkle Little Star" and recite it in class.', '2026-11-10', '2026-11-24', 10, $true),
    @($S, $c2a, 'Social Science', 'Community helpers chart', 'Group', 'In groups of four, make a chart of community helpers.', '2026-11-16', '2026-12-04', 25, $true),
    @($K, $c2a, 'Mathematics', 'Shop and count', 'Individual', 'Make a price list of 10 items from a nearby shop and add the totals.', '2026-11-16', '2026-12-01', 20, $false))) {
    $body = @{ assignmentId = 0; teacherSubjectAllotmentId = (Tsa $as[1] $as[2]); title = $as[3]; assignmentType = $as[4]; description = $as[5]
               assignedDate = $as[6]; dueDate = $as[7]; maxMarks = $as[8]; isPublished = $as[9]; isActive = $true }
    Save ASSIGNMENT $body $as[0] | Out-Null
}

# ------------------------------------------------------------------ communication + calendar
Say '--- Circulars, announcements, events'
foreach ($c in @(
    @('2026-06-01', 'School reopening for 2026-27', 'The school reopens on 3 June 2026. Students should report at 8:45 am in full uniform.', 'All', $null),
    @('2026-07-06', 'Unit Test 1 schedule', 'Unit Test 1 will be held from 13 to 17 July 2026. The portion list is given in the school diary.', 'Parents', $null),
    @('2026-09-01', 'Quarterly examination', 'Quarterly examinations start on 21 September 2026. Parents are requested to ensure regular attendance.', 'Parents', $null),
    @('2026-11-02', 'Staff meeting', 'All teaching staff to attend the meeting on 7 November 2026 at 3:30 pm in the staff room.', 'Staff', $null),
    @('2026-11-14', 'Class 1 field trip', 'Class 1 students will visit the Children''s Park on 28 November 2026. Consent forms due by 21 November.', 'Students', $Class['Class 1']))) {
    $body = @{ circularId = 0; circularDate = $c[0]; subject = $c[1]; content = $c[2]; audience = $c[3]; isPublished = $true; isActive = $true }
    if ($c[4]) { $body.classId = $c[4] }
    Save CIRCULAR $body | Out-Null
}
foreach ($an in @(
    @('Children''s Day celebration', 'Children''s Day will be celebrated on 14 November with cultural programmes.', 'All', $null, 'Normal', '2026-11-10', '2026-11-14'),
    @('Parent-teacher meeting', 'Parent-teacher meeting on Saturday, 21 November, 10 am to 1 pm.', 'All', $null, 'High', '2026-11-16', '2026-11-21'),
    @('Bring art material', 'Class 1-A students: bring crayons and A4 sheets on Wednesday.', 'Students', $c1a, 'Normal', '2026-11-16', '2026-11-18'),
    @('Mark entry deadline', 'Enter Unit Test 2 marks before 25 November.', 'Staff', $null, 'Urgent', '2026-11-16', '2026-11-25'),
    @('Annual sports day', 'Annual sports day on 5 December. House captains meet the PE teacher.', 'All', $null, 'High', '2026-11-20', '2026-12-05'))) {
    $body = @{ announcementId = 0; title = $an[0]; message = $an[1]; audience = $an[2]; priority = $an[4]; startDate = $an[5]; endDate = $an[6]; isPublished = $true; isActive = $true }
    if ($an[3]) { $body.classSectionAllotmentId = $an[3] }
    Save ANNOUNCEMENT $body | Out-Null
}
Save CALENDAR @{ eventCategoryId = 0; categoryName = 'Science Exhibition'; colorCode = '#0E7C86'; isHoliday = $false; displayOrder = 6; isActive = $true } | Out-Null
$Cat = MapOf CALENDAR categoryName eventCategoryId
foreach ($e in @(
    @('Independence Day', 'Cultural Event', '2026-08-15', '2026-08-15', 'School ground', @()),
    @('Quarterly examinations', 'Examination', '2026-09-21', '2026-09-30', 'Classrooms', @()),
    @('Children''s Day', 'Cultural Event', '2026-11-14', '2026-11-14', 'Main Auditorium', @()),
    @('Parent-teacher meeting', 'Parents Meeting', '2026-11-21', '2026-11-21', 'Classrooms', @($Class['Class 1'], $Class['Class 2'])),
    @('Annual sports day', 'Sports Day', '2026-12-05', '2026-12-05', 'School ground', @()),
    @('Half-yearly examinations', 'Examination', '2026-12-07', '2026-12-18', 'Classrooms', @()),
    @('Christmas', 'Holiday', '2026-12-25', '2026-12-25', $null, @()),
    @('Pongal holidays', 'Holiday', '2027-01-14', '2027-01-16', $null, @()),
    @('Science exhibition', 'Science Exhibition', '2027-01-29', '2027-01-29', 'Main Auditorium', @($Class['Class 3'], $Class['Class 4'], $Class['Class 5'])))) {
    Save EVENT @{ eventId = 0; acadYearId = $Y; eventCategoryId = $Cat[$e[1]]; eventTitle = $e[0]; startDate = $e[2]; endDate = $e[3]; venue = $e[4]
                  classIds = $e[5]; description = "$($e[0]) - $($e[2])"; isPublished = $true; isActive = $true } | Out-Null
}

# ------------------------------------------------------------------ roles
Say '--- Extra roles (Principal, Office Staff)'
foreach ($r in 'Principal', 'Office Staff') { Invoke-Api POST '/screen-rights/roles' @{ roleId = 0; roleName = $r; isActive = $true } $A | Out-Null }
$roles = Rows (Invoke-Api GET '/screen-rights/roles' $null $A)
foreach ($role in ($roles | Where-Object { $_.roleName -in 'Principal', 'Office Staff' })) {
    $rows = Rows (Invoke-Api GET "/screen-rights/$($role.roleId)" $null $A)
    $office = 'STUDENT_APPLICATION', 'STUDENT_ADMISSION', 'STUDENT_RECORD', 'STAFF', 'CIRCULAR', 'ANNOUNCEMENT', 'CALENDAR', 'EVENT', 'DASHBOARD'
    $body = @($rows | ForEach-Object {
        $view = if ($role.roleName -eq 'Principal') { $true } else { $_.screenCode -in $office }
        $edit = if ($role.roleName -eq 'Principal') { $_.screenCode -in 'MARK_VERIFY', 'LESSON_PLAN', 'CIRCULAR', 'ANNOUNCEMENT', 'EVENT' } else { $_.screenCode -in $office -and $_.screenCode -ne 'DASHBOARD' }
        @{ ScreenId = $_.screenId; CanView = $view; CanAdd = $edit; CanEdit = $edit; CanDelete = $false } })
    Invoke-Api PUT "/screen-rights/$($role.roleId)" $body $A | Out-Null
}

# ------------------------------------------------------------------ assessment
Say '--- Tests'
foreach ($t in @(
    @('Unit Test 1', 'Unit Test', 50, 18, 10, '2026-07-13', '2026-07-17'), @('Unit Test 2', 'Unit Test', 50, 18, 10, '2026-08-17', '2026-08-21'),
    @('Quarterly Exam', 'Term Exam', 100, 35, 20, '2026-09-21', '2026-09-30'), @('Half Yearly Exam', 'Term Exam', 100, 35, 25, '2026-12-07', '2026-12-18'),
    @('Annual Exam', 'Annual Exam', 100, 35, 35, '2027-03-15', '2027-03-31'))) {
    Save TEST @{ testId = 0; acadYearId = $Y; testName = $t[0]; testType = $t[1]; maxMarks = $t[2]; passMarks = $t[3]; weightage = $t[4]
                 startDate = $t[5]; endDate = $t[6]; description = "$($t[0]) for all classes"; isActive = $true } | Out-Null
}
$Test = MapOf TEST testName testId

Say '--- Test schedules'
$core = 'Tamil', 'English', 'Mathematics', 'Science', 'Social Science'
$inv = 'Arun', 'Priya', 'Lakshmi', 'Arun', 'Priya'
function Schedule([string]$testName, [int]$csa, [string]$roomNo, [string[]]$dates, [string]$start, [string]$end, [int]$invOffset) {
    for ($i = 0; $i -lt $core.Count; $i++) {
        Save TEST_SCHEDULE @{ testScheduleId = 0; testId = $Test[$testName]; teacherSubjectAllotmentId = (Tsa $csa $core[$i]); testDate = $dates[$i]
            startTime = $start; endTime = $end; roomId = $Room[$roomNo]; invigilatorStaffId = $Staff[$inv[($i + $invOffset) % 5]]
            syllabus = "$($core[$i]): lessons covered till the test"; isActive = $true } | Out-Null
    }
}
Schedule 'Unit Test 1' $c1a '101' @('2026-07-13', '2026-07-14', '2026-07-15', '2026-07-16', '2026-07-17') '09:30:00' '11:00:00' 0
Schedule 'Unit Test 1' $c2a '103' @('2026-07-13', '2026-07-14', '2026-07-15', '2026-07-16', '2026-07-17') '09:30:00' '11:00:00' 1
Schedule 'Quarterly Exam' $c1a '101' @('2026-09-21', '2026-09-22', '2026-09-23', '2026-09-24', '2026-09-25') '09:30:00' '12:00:00' 2
Schedule 'Half Yearly Exam' $c1a '101' @('2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11') '09:30:00' '12:00:00' 3
$Paper = @{}
foreach ($r in (Rows (Invoke-Api GET '/data/TEST_SCHEDULE' $null $A))) { $Paper["$($r.testName)|$($r.classSectionAllotmentId)|$($r.subjectName)"] = $r.testScheduleId }

Say '--- Marks (entry, submit, verify)'
$whoFor = @{ 'Tamil' = $A; 'English' = $S; 'Mathematics' = $K; 'Science' = $K; 'Social Science' = $S }
function EnterMarks([string]$testName, [int]$csa, [string]$subject, [hashtable]$special, [int]$max, [int]$seed, [string[]]$then) {
    $id = $Paper["$testName|$csa|$subject"]
    $who = if ($csa -eq $c2a -and $subject -in 'Science', 'Tamil') { $A } else { $whoFor[$subject] }
    $students = Rows (Invoke-Api GET "/marks/$id" $null $A).students
    $rnd = New-Object System.Random $seed
    $marks = @($students | ForEach-Object {
        $fn = ($_.studentName -split ' ')[0]
        if ($special.ContainsKey($fn)) {
            if ($special[$fn] -eq 'AB') { @{ StudentId = $_.studentId; IsAbsent = $true; MarksObtained = $null; Remarks = 'Absent - medical leave' } }
            else { @{ StudentId = $_.studentId; IsAbsent = $false; MarksObtained = $special[$fn]; Remarks = 'Needs remedial classes' } }
        } else { @{ StudentId = $_.studentId; IsAbsent = $false; MarksObtained = [math]::Round($max * (0.55 + $rnd.NextDouble() * 0.43) * 2) / 2; Remarks = '' } }
    })
    Invoke-Api PUT "/marks/$id" $marks $who | Out-Null
    foreach ($act in $then) {
        $b = @{ action = $act }
        if ($act -eq 'Return') { $b.remarks = 'Please re-check the marks of roll 3' }
        if ($act -eq 'Verify') { $b.remarks = 'Checked with answer scripts' }
        Invoke-Api POST "/marks/$id/status" $b $(if ($act -eq 'Submit') { $who } else { $A }) | Out-Null
    }
    return $id
}
$ut1 = @{}
$ut1['Tamil']          = EnterMarks 'Unit Test 1' $c1a 'Tamil' @{} 50 11 @('Submit', 'Verify')
$ut1['English']        = EnterMarks 'Unit Test 1' $c1a 'English' @{ 'Eshwar' = 12 } 50 12 @('Submit', 'Verify')
$ut1['Mathematics']    = EnterMarks 'Unit Test 1' $c1a 'Mathematics' @{ 'Charan' = 'AB'; 'Fathima' = 15 } 50 13 @('Submit', 'Verify')
$ut1['Science']        = EnterMarks 'Unit Test 1' $c1a 'Science' @{} 50 14 @('Submit', 'Verify')
$ut1['Social Science'] = EnterMarks 'Unit Test 1' $c1a 'Social Science' @{} 50 15 @('Submit')
$null = EnterMarks 'Unit Test 1' $c2a 'Mathematics' @{ 'Meera' = 14 } 50 21 @('Submit', 'Verify')
$null = EnterMarks 'Unit Test 1' $c2a 'English' @{} 50 22 @('Submit', 'Return')
$null = EnterMarks 'Unit Test 1' $c2a 'Tamil' @{} 50 23 @()
$q = @{}
$q['Tamil']          = EnterMarks 'Quarterly Exam' $c1a 'Tamil' @{} 100 31 @('Submit', 'Verify')
$q['English']        = EnterMarks 'Quarterly Exam' $c1a 'English' @{} 100 32 @('Submit', 'Verify')
$q['Mathematics']    = EnterMarks 'Quarterly Exam' $c1a 'Mathematics' @{ 'Fathima' = 30 } 100 33 @('Submit', 'Verify')
$q['Science']        = EnterMarks 'Quarterly Exam' $c1a 'Science' @{ 'Bharath' = 28 } 100 34 @('Submit', 'Verify')
$q['Social Science'] = EnterMarks 'Quarterly Exam' $c1a 'Social Science' @{} 100 35 @('Submit', 'Verify')

Say '--- Re-tests'
foreach ($rt in @(
    @($ut1['Mathematics'], '2026-07-28', @{ 'Charan' = 41; 'Fathima' = 26 }, @('Submit', 'Verify')),
    @($ut1['English'], '2026-07-29', @{ 'Eshwar' = 24 }, @('Submit', 'Verify')),
    @($Paper["Unit Test 1|$c2a|Mathematics"], '2026-07-30', @{ 'Meera' = 22 }, @('Submit')),
    @($q['Mathematics'], '2026-11-25', $null, @()),
    @($q['Science'], '2026-11-26', $null, @()))) {
    Save RETEST_SCHEDULE @{ testScheduleId = 0; parentTestScheduleId = $rt[0]; testDate = $rt[1]; startTime = '14:00:00'; endTime = '15:00:00'
                            roomId = $Room['G01']; invigilatorStaffId = $Staff['Priya']; syllabus = 'Same portion as the original paper'; isActive = $true } | Out-Null
    if ($rt[2]) {
        $rid = (Rows (Invoke-Api GET '/data/RETEST_SCHEDULE' $null $A) | Where-Object { $_.parentTestScheduleId -eq $rt[0] } | Select-Object -First 1).testScheduleId
        $students = Rows (Invoke-Api GET "/marks/$rid" $null $A).students
        $marks = @($students | ForEach-Object { @{ StudentId = $_.studentId; IsAbsent = $false; MarksObtained = $rt[2][($_.studentName -split ' ')[0]]; Remarks = 'Re-test' } })
        $parent = Rows (Invoke-Api GET "/marks/$rid" $null $A).paper
        $who = if ($parent.subjectName -eq 'English') { $S } else { $K }
        Invoke-Api PUT "/marks/$rid" $marks $who | Out-Null
        foreach ($act in $rt[3]) { Invoke-Api POST "/marks/$rid/status" @{ action = $act; remarks = 'Re-test checked' } $(if ($act -eq 'Submit') { $who } else { $A }) | Out-Null }
    }
}

Say ''
Say "Done. School Code: $script:SchoolCode"
Say '  Admin   : admin / Admin@123'
Say '  Teachers: kavitha / Teach@123, suresh / Teach@123'
