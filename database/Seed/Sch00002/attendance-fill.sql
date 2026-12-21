-- SCH00002 DEMO DATA ONLY. Fills the attendance that is missing from 11/12/2026 up to today: students, staff, drivers,
-- attendants, hostel students and hostel staff. Marks already saved are never changed, so it is safe to run again
-- (for example on the morning of a presentation, after 9:30).
SET NOCOUNT ON; SET XACT_ABORT ON; SET DATEFIRST 1;
IF DB_NAME() <> N'SchoolErp_SCH00002' BEGIN RAISERROR(N'This script is for the demo school SCH00002 only.', 16, 1); RETURN; END
DECLARE @Today DATE = CAST(GETDATE() AS DATE);
DECLARE @D TABLE (D DATE PRIMARY KEY, SchoolDay BIT);
DECLARE @x DATE = '2026-12-11';
WHILE @x <= @Today
BEGIN
    INSERT INTO @D VALUES (@x, CASE WHEN DATEPART(WEEKDAY, @x) <= 5 AND @x NOT BETWEEN '2026-12-24' AND '2027-01-01' THEN 1 ELSE 0 END);
    SET @x = DATEADD(DAY, 1, @x);
END

BEGIN TRAN;
-- students: whole-day register of every section
INSERT INTO SchoolAcad.StudentAttendance (AttendanceDate, ClassSectionAllotmentId, StudentId, AttendanceStatus, ForenoonStatus, AfternoonStatus, Remarks, CreatedUserId, CreatedDateTime, LoginId)
SELECT D.D, E.ClassSectionAllotmentId, E.StudentId,
       CASE WHEN L.StudentId IS NOT NULL OR R.n BETWEEN 57 AND 62 THEN 'L' WHEN R.n < 35 THEN 'A' WHEN R.n BETWEEN 47 AND 56 THEN 'H' ELSE 'P' END,
       CASE WHEN L.StudentId IS NOT NULL OR R.n BETWEEN 57 AND 62 THEN 'L' WHEN R.n < 35 THEN 'A' WHEN R.n BETWEEN 35 AND 46 THEN 'O' ELSE 'P' END,
       CASE WHEN L.StudentId IS NOT NULL OR R.n BETWEEN 57 AND 62 THEN 'L' WHEN R.n < 35 OR R.n BETWEEN 47 AND 56 THEN 'A' WHEN R.n BETWEEN 35 AND 46 THEN 'O' ELSE 'P' END,
       CASE WHEN L.StudentId IS NOT NULL THEN N'Leave approved by the class teacher' WHEN R.n BETWEEN 35 AND 46 THEN N'On duty: inter-school sports meet' WHEN R.n BETWEEN 47 AND 56 THEN N'Left after the forenoon' END,
       1, DATEADD(MINUTE, 570, CAST(D.D AS DATETIME)), 0
FROM @D D
INNER JOIN SchoolAcad.StudentClassEnrollment E ON E.IsCurrent = 1
INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = E.StudentId AND S.StudentStatus = N'Active' AND S.AdmissionDate <= D.D
CROSS APPLY (SELECT ABS(CAST(CHECKSUM(HASHBYTES('MD5', CONCAT(E.StudentId, '|', D.D, '|stu'))) AS BIGINT)) % 1000 AS n) R
OUTER APPLY (SELECT TOP 1 Q.StudentId FROM SchoolAcad.StudentLeaveRequest Q WHERE Q.StudentId = E.StudentId AND Q.Status = N'Approved' AND D.D BETWEEN Q.FromDate AND Q.ToDate) L
WHERE D.SchoolDay = 1
  AND NOT EXISTS (SELECT 1 FROM SchoolAcad.StudentAttendance A WHERE A.StudentId = E.StudentId AND A.AttendanceDate = D.D AND A.PeriodId IS NULL);
PRINT CONCAT('student rows: ', @@ROWCOUNT);

-- staff
;WITH X AS (
    SELECT D.D, S.StaffId, R.n, R.m,
           CASE WHEN L.StaffId IS NOT NULL THEN N'Leave' WHEN R.n < 12 THEN N'Absent' WHEN R.n < 22 THEN N'On Duty' WHEN R.n < 30 THEN N'Half Day' ELSE N'Present' END AS St,
           CASE WHEN EXISTS (SELECT 1 FROM Transport.Driver V WHERE V.StaffId = S.StaffId) OR EXISTS (SELECT 1 FROM Transport.Attendant V WHERE V.StaffId = S.StaffId) THEN 1 ELSE 0 END AS Crew
    FROM @D D
    INNER JOIN (SELECT DISTINCT StaffId FROM Staff.StaffAttendance WHERE AttendanceDate = '2026-12-10') S ON 1 = 1
    CROSS APPLY (SELECT ABS(CAST(CHECKSUM(HASHBYTES('MD5', CONCAT(S.StaffId, '|', D.D, '|sta'))) AS BIGINT)) % 1000 AS n,
                        ABS(CAST(CHECKSUM(HASHBYTES('MD5', CONCAT(S.StaffId, '|', D.D, '|min'))) AS BIGINT)) % 1000 AS m) R
    OUTER APPLY (SELECT TOP 1 Q.StaffId FROM Staff.LeaveRequest Q WHERE Q.StaffId = S.StaffId AND Q.Status = N'Approved' AND D.D BETWEEN Q.FromDate AND Q.ToDate) L
    WHERE D.SchoolDay = 1), Y AS (
    SELECT X.*, CASE WHEN St IN (N'Present', N'On Duty') THEN CASE WHEN Crew = 1 THEN 375 ELSE 522 END + CASE WHEN m < 45 THEN 25 + m % 20 ELSE m % 18 END WHEN St = N'Half Day' THEN 525 + m % 13 END AS Inn,
           CASE WHEN D = @Today THEN NULL WHEN St IN (N'Present', N'On Duty') THEN CASE WHEN Crew = 1 THEN 1065 ELSE 990 END + m % 26 WHEN St = N'Half Day' THEN 745 + m % 25 END AS Outt
    FROM X)
INSERT INTO Staff.StaffAttendance (StaffId, AttendanceDate, CheckInTime, CheckOutTime, Status, WorkedMinutes, LateMinutes, EarlyMinutes, Source, Remarks, CreatedUserId, CreatedDateTime, LoginId)
SELECT StaffId, D, CAST(DATEADD(MINUTE, Inn, '19000101') AS TIME), CAST(DATEADD(MINUTE, Outt, '19000101') AS TIME), St, Outt - Inn,
       CASE WHEN Inn > 550 THEN Inn - 540 ELSE 0 END, CASE WHEN Outt < 980 THEN 990 - Outt ELSE 0 END, N'Office', CASE WHEN St = N'On Duty' THEN N'Outside duty' END, 1, DATEADD(MINUTE, 575, CAST(D AS DATETIME)), 0
FROM Y WHERE NOT EXISTS (SELECT 1 FROM Staff.StaffAttendance A WHERE A.StaffId = Y.StaffId AND A.AttendanceDate = Y.D);
PRINT CONCAT('staff rows: ', @@ROWCOUNT);

-- drivers and attendants: the same as the staff register
INSERT INTO Transport.DriverAttendance (DriverId, AttendanceDate, Status, CheckInTime, CheckOutTime, CreatedUserId, CreatedDateTime, LoginId)
SELECT V.DriverId, A.AttendanceDate, CASE A.Status WHEN N'On Duty' THEN N'Present' ELSE A.Status END, A.CheckInTime, A.CheckOutTime, 1, A.CreatedDateTime, 0
FROM Transport.Driver V INNER JOIN Staff.StaffAttendance A ON A.StaffId = V.StaffId INNER JOIN @D D ON D.D = A.AttendanceDate AND D.SchoolDay = 1
WHERE V.IsActive = 1 AND NOT EXISTS (SELECT 1 FROM Transport.DriverAttendance T WHERE T.DriverId = V.DriverId AND T.AttendanceDate = A.AttendanceDate);
PRINT CONCAT('driver rows: ', @@ROWCOUNT);
INSERT INTO Transport.AttendantAttendance (AttendantId, AttendanceDate, Status, CheckInTime, CheckOutTime, CreatedUserId, CreatedDateTime, LoginId)
SELECT V.AttendantId, A.AttendanceDate, CASE A.Status WHEN N'On Duty' THEN N'Present' ELSE A.Status END, A.CheckInTime, A.CheckOutTime, 1, A.CreatedDateTime, 0
FROM Transport.Attendant V INNER JOIN Staff.StaffAttendance A ON A.StaffId = V.StaffId INNER JOIN @D D ON D.D = A.AttendanceDate AND D.SchoolDay = 1
WHERE V.IsActive = 1 AND NOT EXISTS (SELECT 1 FROM Transport.AttendantAttendance T WHERE T.AttendantId = V.AttendantId AND T.AttendanceDate = A.AttendanceDate);
PRINT CONCAT('attendant rows: ', @@ROWCOUNT);

-- hostel students: every day, the same students and hostels as the last full roll call
INSERT INTO Hostel.StudentAttendance (StudentId, AttendanceDate, HostelId, Status, Remarks, CreatedUserId, CreatedDateTime, LoginId)
SELECT H.StudentId, D.D, H.HostelId, CASE WHEN R.n < 14 THEN N'Absent' ELSE N'Present' END, CASE WHEN R.n < 14 THEN N'Was in the sick room with a fever' END, 1, DATEADD(MINUTE, 540, CAST(D.D AS DATETIME)), 0
FROM @D D INNER JOIN Hostel.StudentAttendance H ON H.AttendanceDate = '2026-12-10'
INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = H.StudentId AND S.StudentStatus = N'Active'
CROSS APPLY (SELECT ABS(CAST(CHECKSUM(HASHBYTES('MD5', CONCAT(H.StudentId, '|', D.D, '|hos'))) AS BIGINT)) % 1000 AS n) R
WHERE NOT EXISTS (SELECT 1 FROM Hostel.StudentAttendance A WHERE A.StudentId = H.StudentId AND A.AttendanceDate = D.D);
PRINT CONCAT('hostel student rows: ', @@ROWCOUNT);

-- hostel staff: shift of the duty roster; a warden on approved leave is on leave
INSERT INTO Hostel.StaffAttendance (WardenId, AttendanceDate, Status, CheckInTime, CheckOutTime, CreatedUserId, CreatedDateTime, LoginId)
SELECT W.WardenId, D.D, CASE WHEN L.WardenId IS NOT NULL THEN N'Leave' ELSE N'Present' END,
       CASE WHEN L.WardenId IS NULL THEN CAST(DATEADD(MINUTE, CASE Q.ShiftId WHEN 1 THEN 362 WHEN 2 THEN 838 ELSE 1318 END + W.WardenId % 5, '19000101') AS TIME) END,
       CASE WHEN L.WardenId IS NULL AND D.D < @Today THEN CAST(DATEADD(MINUTE, CASE Q.ShiftId WHEN 1 THEN 840 WHEN 2 THEN 1320 ELSE 1439 END, '19000101') AS TIME) END, 1, DATEADD(MINUTE, 540, CAST(D.D AS DATETIME)), 0
FROM @D D INNER JOIN Hostel.Warden W ON W.IsActive = 1
OUTER APPLY (SELECT TOP 1 X.WardenId FROM Hostel.WardenLeave X WHERE X.WardenId = W.WardenId AND X.Status = N'Approved' AND D.D BETWEEN X.FromDate AND X.ToDate) L
OUTER APPLY (SELECT TOP 1 G.ShiftId FROM Hostel.DutyRoster G WHERE G.WardenId = W.WardenId AND G.DutyDate = D.D ORDER BY G.ShiftId) Q
WHERE (Q.ShiftId IS NOT NULL OR L.WardenId IS NOT NULL)
  AND NOT EXISTS (SELECT 1 FROM Hostel.StaffAttendance A WHERE A.WardenId = W.WardenId AND A.AttendanceDate = D.D);
PRINT CONCAT('hostel staff rows: ', @@ROWCOUNT);
COMMIT;
