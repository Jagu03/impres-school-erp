/*=========================================================================================================
  Transport Management, phase 3: driver attendance, driver leave (applied by the transport office for the driver, approved
  or rejected on the approval screen), substitute (alternative) driver during the leave, and leave history by driver.
  Sessions are kept as bits: Morning = 1, Evening = 2, both = 3. A route run (Transport.Assignment.RouteType) and a leave
  (Full Day / Morning / Evening) are both turned into these bits, so a Morning-only leave needs a substitute only for
  morning runs, and a substitute is free when none of their own runs or other cover falls in the same session.
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

/*---------------------------------------------------------------------------------------------------- tables */
IF OBJECT_ID(N'[Transport].[DriverAttendance]', N'U') IS NULL
    CREATE TABLE [Transport].[DriverAttendance]
    (
        DriverAttendanceId  INT             NOT NULL   IDENTITY(1,1),
        DriverId            INT             NOT NULL,
        AttendanceDate      DATE            NOT NULL,
        Status              NVARCHAR(20)    NOT NULL,      -- Present / Half Day / Absent / Leave
        CheckInTime         TIME(0)         NULL,
        CheckOutTime        TIME(0)         NULL,
        Remarks             NVARCHAR(300)   NULL,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__TransportDriverAttendance           PRIMARY KEY (DriverAttendanceId),
        CONSTRAINT  UK__TransportDriverAttendance__Day      UNIQUE (DriverId, AttendanceDate),
        CONSTRAINT  CK__TransportDriverAttendance__Status   CHECK (Status IN (N'Present', N'Half Day', N'Absent', N'Leave')),
        CONSTRAINT  FK__TransportDriverAttendance__Driver   FOREIGN KEY (DriverId) REFERENCES Transport.Driver(DriverId)
    )
GO
IF OBJECT_ID(N'[Transport].[DriverLeave]', N'U') IS NULL
    CREATE TABLE [Transport].[DriverLeave]
    (
        DriverLeaveId       INT             NOT NULL   IDENTITY(1,1),
        DriverId            INT             NOT NULL,
        LeaveTypeId         TINYINT         NULL,          -- Staff.LeaveType (the school's leave types)
        FromDate            DATE            NOT NULL,
        ToDate              DATE            NOT NULL,
        Session             NVARCHAR(10)    NOT NULL   DEFAULT N'Full Day',  -- Full Day / Morning / Evening
        Reason              NVARCHAR(500)   NOT NULL,
        Status              NVARCHAR(20)    NOT NULL   DEFAULT N'Pending',   -- Pending / Approved / Rejected / Cancelled
        SubstituteDriverId  INT             NULL,
        DecidedUserId       SMALLINT        NULL,
        DecidedDateTime     DATETIME        NULL,
        DecisionRemarks     NVARCHAR(500)   NULL,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__TransportDriverLeave                PRIMARY KEY (DriverLeaveId),
        CONSTRAINT  CK__TransportDriverLeave__Status        CHECK (Status IN (N'Pending', N'Approved', N'Rejected', N'Cancelled')),
        CONSTRAINT  CK__TransportDriverLeave__Session       CHECK (Session IN (N'Full Day', N'Morning', N'Evening')),
        CONSTRAINT  CK__TransportDriverLeave__Dates         CHECK (ToDate >= FromDate),
        CONSTRAINT  CK__TransportDriverLeave__NotSelf       CHECK (SubstituteDriverId IS NULL OR SubstituteDriverId <> DriverId),
        CONSTRAINT  FK__TransportDriverLeave__Driver        FOREIGN KEY (DriverId) REFERENCES Transport.Driver(DriverId),
        CONSTRAINT  FK__TransportDriverLeave__Substitute    FOREIGN KEY (SubstituteDriverId) REFERENCES Transport.Driver(DriverId),
        CONSTRAINT  FK__TransportDriverLeave__LeaveType     FOREIGN KEY (LeaveTypeId) REFERENCES Staff.LeaveType(LeaveTypeId),
        CONSTRAINT  FK__TransportDriverLeave__DecidedUser   FOREIGN KEY (DecidedUserId) REFERENCES HR.Users(UserId)
    )
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX__TransportDriverLeave__DriverDates')
    CREATE INDEX IX__TransportDriverLeave__DriverDates ON Transport.DriverLeave (DriverId, FromDate, ToDate) INCLUDE (Status, Session, SubstituteDriverId);
GO

/*------------------------------------------------------------------------------------------ session helpers */
IF OBJECT_ID(N'Transport.RunBits', N'FN') IS NULL EXEC sp_executesql N'CREATE FUNCTION Transport.RunBits (@DriverId INT) RETURNS INT AS BEGIN RETURN 0 END'
GO
-- The sessions a driver drives on their own active routes: Morning = 1, Evening = 2, both = 3.
ALTER FUNCTION [Transport].[RunBits] (@DriverId INT) RETURNS INT
AS
BEGIN
    RETURN ISNULL((SELECT MAX(CASE WHEN RouteType IN (N'Morning', N'Both') THEN 1 ELSE 0 END) | MAX(CASE WHEN RouteType IN (N'Evening', N'Both') THEN 2 ELSE 0 END)
                   FROM Transport.Assignment WHERE DriverId = @DriverId AND IsActive = 1), 0);
END
GO
IF OBJECT_ID(N'Transport.LeaveBits', N'FN') IS NULL EXEC sp_executesql N'CREATE FUNCTION Transport.LeaveBits (@Session NVARCHAR(10)) RETURNS INT AS BEGIN RETURN 0 END'
GO
ALTER FUNCTION [Transport].[LeaveBits] (@Session NVARCHAR(10)) RETURNS INT
AS
BEGIN
    RETURN CASE @Session WHEN N'Morning' THEN 1 WHEN N'Evening' THEN 2 ELSE 3 END;
END
GO
IF OBJECT_ID(N'Transport.CoverBits', N'FN') IS NULL EXEC sp_executesql N'CREATE FUNCTION Transport.CoverBits (@DriverId INT, @From DATE, @To DATE, @ExcludeLeaveId INT) RETURNS INT AS BEGIN RETURN 0 END'
GO
-- The sessions a driver already covers for others (as the substitute of approved leaves) on some of these days.
ALTER FUNCTION [Transport].[CoverBits] (@DriverId INT, @From DATE, @To DATE, @ExcludeLeaveId INT) RETURNS INT
AS
BEGIN
    RETURN ISNULL((SELECT MAX(CASE WHEN X.B & 1 > 0 THEN 1 ELSE 0 END) | MAX(CASE WHEN X.B & 2 > 0 THEN 2 ELSE 0 END)
                   FROM (SELECT Transport.RunBits(L.DriverId) & Transport.LeaveBits(L.Session) AS B FROM Transport.DriverLeave L
                         WHERE L.SubstituteDriverId = @DriverId AND L.Status = N'Approved' AND L.FromDate <= @To AND L.ToDate >= @From
                           AND L.DriverLeaveId <> ISNULL(@ExcludeLeaveId, 0)) X), 0);
END
GO
IF OBJECT_ID(N'Transport.AwayBits', N'FN') IS NULL EXEC sp_executesql N'CREATE FUNCTION Transport.AwayBits (@DriverId INT, @From DATE, @To DATE, @ExcludeLeaveId INT) RETURNS INT AS BEGIN RETURN 0 END'
GO
-- The sessions a driver is on approved leave on some of these days.
ALTER FUNCTION [Transport].[AwayBits] (@DriverId INT, @From DATE, @To DATE, @ExcludeLeaveId INT) RETURNS INT
AS
BEGIN
    RETURN ISNULL((SELECT MAX(CASE WHEN Transport.LeaveBits(L.Session) & 1 > 0 THEN 1 ELSE 0 END) | MAX(CASE WHEN Transport.LeaveBits(L.Session) & 2 > 0 THEN 2 ELSE 0 END)
                   FROM Transport.DriverLeave L
                   WHERE L.DriverId = @DriverId AND L.Status = N'Approved' AND L.FromDate <= @To AND L.ToDate >= @From AND L.DriverLeaveId <> ISNULL(@ExcludeLeaveId, 0)), 0);
END
GO

/*------------------------------------------------------------------------------------------------ attendance */
IF OBJECT_ID(N'Transport.FetchDriverAttendance', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchDriverAttendance AS SELECT 1'
GO
-- The register for a date: every active driver with the saved entry, the approved leave covering the day and whom they stand in for.
-- EXEC Transport.FetchDriverAttendance @AttendanceDate = '2026-11-28'
ALTER PROCEDURE [Transport].[FetchDriverAttendance] ( @AttendanceDate DATE )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT D.DriverId, S.StaffCode AS EmployeeId, LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N'')))) AS DriverName, S.PhotoPath, S.Gender,
           (SELECT STRING_AGG(CONCAT(R.RouteCode, N' ', A.RouteType), N', ') FROM Transport.Assignment A INNER JOIN Transport.Route R ON R.RouteId = A.RouteId
            WHERE A.DriverId = D.DriverId AND A.IsActive = 1) AS Routes,
           A.Status, CONVERT(CHAR(5), A.CheckInTime, 108) AS CheckInTime, CONVERT(CHAR(5), A.CheckOutTime, 108) AS CheckOutTime, A.Remarks,
           L.DriverLeaveId, L.Session AS LeaveSession, L.SubstituteName,
           (SELECT STRING_AGG(LTRIM(RTRIM(CONCAT(S2.FirstName, N' ', ISNULL(S2.LastName, N'')))), N', ') FROM Transport.DriverLeave X
            INNER JOIN Transport.Driver D2 ON D2.DriverId = X.DriverId INNER JOIN Staff.BasicInfo S2 ON S2.StaffId = D2.StaffId
            WHERE X.SubstituteDriverId = D.DriverId AND X.Status = N'Approved' AND @AttendanceDate BETWEEN X.FromDate AND X.ToDate) AS StandingInFor
    FROM Transport.Driver D
    INNER JOIN Staff.BasicInfo S ON S.StaffId = D.StaffId
    LEFT JOIN Transport.DriverAttendance A ON A.DriverId = D.DriverId AND A.AttendanceDate = @AttendanceDate
    OUTER APPLY (SELECT TOP 1 X.DriverLeaveId, X.Session, LTRIM(RTRIM(CONCAT(SS.FirstName, N' ', ISNULL(SS.LastName, N'')))) AS SubstituteName
                 FROM Transport.DriverLeave X LEFT JOIN Transport.Driver SD ON SD.DriverId = X.SubstituteDriverId LEFT JOIN Staff.BasicInfo SS ON SS.StaffId = SD.StaffId
                 WHERE X.DriverId = D.DriverId AND X.Status = N'Approved' AND @AttendanceDate BETWEEN X.FromDate AND X.ToDate) L
    WHERE D.IsActive = 1 OR A.DriverAttendanceId IS NOT NULL
    ORDER BY DriverName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Transport.FetchDriverAttendanceSummary', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchDriverAttendanceSummary AS SELECT 1'
GO
-- Days per status for each driver between two dates (the month view).
ALTER PROCEDURE [Transport].[FetchDriverAttendanceSummary] ( @FromDate DATE, @ToDate DATE )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT D.DriverId, S.StaffCode AS EmployeeId, LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N'')))) AS DriverName,
           SUM(CASE WHEN A.Status = N'Present' THEN 1 ELSE 0 END) AS Present, SUM(CASE WHEN A.Status = N'Half Day' THEN 1 ELSE 0 END) AS HalfDay,
           SUM(CASE WHEN A.Status = N'Leave' THEN 1 ELSE 0 END) AS Leave, SUM(CASE WHEN A.Status = N'Absent' THEN 1 ELSE 0 END) AS Absent,
           COUNT(A.DriverAttendanceId) AS MarkedDays
    FROM Transport.Driver D
    INNER JOIN Staff.BasicInfo S ON S.StaffId = D.StaffId
    LEFT JOIN Transport.DriverAttendance A ON A.DriverId = D.DriverId AND A.AttendanceDate BETWEEN @FromDate AND @ToDate
    WHERE D.IsActive = 1 OR A.DriverAttendanceId IS NOT NULL
    GROUP BY D.DriverId, S.StaffCode, S.FirstName, S.LastName
    ORDER BY DriverName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Transport.MergeDriverAttendance', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.MergeDriverAttendance AS SELECT 1'
GO
-- Saves the register for a date. JSON: [{ "DriverId": 1, "Status": "Present", "CheckInTime": "06:30", "CheckOutTime": "17:15", "Remarks": "" }]
ALTER PROCEDURE [Transport].[MergeDriverAttendance]
(
      @AttendanceDate DATE, @AttendanceJson NVARCHAR(MAX), @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    IF @AttendanceDate IS NULL OR @AttendanceDate > CAST(GETDATE() AS DATE) BEGIN SET @Result = N'Attendance cannot be entered for a future date.'; RETURN 1; END
    IF @AttendanceDate < DATEADD(DAY, -60, CAST(GETDATE() AS DATE)) BEGIN SET @Result = N'Attendance older than 60 days cannot be changed.'; RETURN 1; END
    IF ISJSON(@AttendanceJson) <> 1 BEGIN SET @Result = N'Attendance list is not valid.'; RETURN 1; END
    DECLARE @Rows TABLE (DriverId INT PRIMARY KEY, CheckIn TIME(0), CheckOut TIME(0), Status NVARCHAR(20), Remarks NVARCHAR(300), BadTime BIT);
    INSERT INTO @Rows
    SELECT DriverId, TRY_CAST(NULLIF(CheckInTime, '') AS TIME(0)), TRY_CAST(NULLIF(CheckOutTime, '') AS TIME(0)), ISNULL(NULLIF(Status, ''), N'Present'),
           NULLIF(LTRIM(RTRIM(Remarks)), ''),
           CASE WHEN (NULLIF(CheckInTime, '') IS NOT NULL AND TRY_CAST(CheckInTime AS TIME(0)) IS NULL) OR (NULLIF(CheckOutTime, '') IS NOT NULL AND TRY_CAST(CheckOutTime AS TIME(0)) IS NULL) THEN 1 ELSE 0 END
    FROM OPENJSON(@AttendanceJson) WITH (DriverId INT '$.DriverId', CheckInTime NVARCHAR(8) '$.CheckInTime', CheckOutTime NVARCHAR(8) '$.CheckOutTime',
                                         Status NVARCHAR(20) '$.Status', Remarks NVARCHAR(300) '$.Remarks');
    IF NOT EXISTS (SELECT 1 FROM @Rows) BEGIN SET @Result = N'Nothing to save.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM @Rows WHERE Status NOT IN (N'Present', N'Half Day', N'Absent', N'Leave')) BEGIN SET @Result = N'Status must be Present, Half Day, Absent or Leave.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM @Rows WHERE BadTime = 1) BEGIN SET @Result = N'Times must be like 06:30.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM @Rows WHERE Status IN (N'Present', N'Half Day') AND CheckIn IS NULL) BEGIN SET @Result = N'Enter the check-in time for every driver marked present.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM @Rows WHERE CheckIn IS NOT NULL AND CheckOut IS NOT NULL AND CheckOut <= CheckIn) BEGIN SET @Result = N'Check-out time must be after the check-in time.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM @Rows R WHERE NOT EXISTS (SELECT 1 FROM Transport.Driver D WHERE D.DriverId = R.DriverId)) BEGIN SET @Result = N'Some drivers were not found.'; RETURN 1; END

    SET XACT_ABORT ON;
    BEGIN TRAN;
    UPDATE A SET Status = R.Status,
                 CheckInTime = CASE WHEN R.Status IN (N'Absent', N'Leave') THEN NULL ELSE R.CheckIn END,
                 CheckOutTime = CASE WHEN R.Status IN (N'Absent', N'Leave') THEN NULL ELSE R.CheckOut END,
                 Remarks = R.Remarks, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
    FROM Transport.DriverAttendance A WITH (UPDLOCK, HOLDLOCK) INNER JOIN @Rows R ON R.DriverId = A.DriverId
    WHERE A.AttendanceDate = @AttendanceDate;
    INSERT INTO Transport.DriverAttendance (DriverId, AttendanceDate, Status, CheckInTime, CheckOutTime, Remarks, CreatedUserId, LoginId)
    SELECT R.DriverId, @AttendanceDate, R.Status, CASE WHEN R.Status IN (N'Absent', N'Leave') THEN NULL ELSE R.CheckIn END,
           CASE WHEN R.Status IN (N'Absent', N'Leave') THEN NULL ELSE R.CheckOut END, R.Remarks, @CreatedUserId, @LoginId
    FROM @Rows R WHERE NOT EXISTS (SELECT 1 FROM Transport.DriverAttendance A WHERE A.DriverId = R.DriverId AND A.AttendanceDate = @AttendanceDate);
    COMMIT;
    SET @Result = CONCAT(N'Attendance saved for ', (SELECT COUNT(1) FROM @Rows), N' driver(s).');
    RETURN 0;
END
GO

/*----------------------------------------------------------------------------------------------------- leave */
IF OBJECT_ID(N'Transport.FetchDriverLeave', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchDriverLeave AS SELECT 1'
GO
-- Leave requests with the driver, type, days, session, decision, substitute and the routes that need cover.
-- NeedsSubstitute = approved, not over yet, the driver has runs in the leave session, and no substitute is set.
-- EXEC Transport.FetchDriverLeave @Status = N'Pending'
ALTER PROCEDURE [Transport].[FetchDriverLeave] ( @DriverId INT = NULL, @Status NVARCHAR(20) = NULL, @Year SMALLINT = NULL, @DriverLeaveId INT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Today DATE = CAST(GETDATE() AS DATE);
    SELECT L.DriverLeaveId, L.DriverId, S.StaffCode AS EmployeeId, LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N'')))) AS DriverName, S.PhotoPath, S.Gender,
           COALESCE(D.ContactNumber, S.MobileNo) AS ContactNumber, L.LeaveTypeId, T.LeaveTypeName, T.ShortCode AS LeaveTypeCode,
           L.FromDate, L.ToDate, L.Session,
           CAST((DATEDIFF(DAY, L.FromDate, L.ToDate) + 1) * CASE WHEN L.Session = N'Full Day' THEN 1.0 ELSE 0.5 END AS DECIMAL(5,1)) AS Days,
           L.Reason, L.Status, L.SubstituteDriverId, LTRIM(RTRIM(CONCAT(SS.FirstName, N' ', ISNULL(SS.LastName, N'')))) AS SubstituteName,
           COALESCE(SD.ContactNumber, SS.MobileNo) AS SubstituteContact,
           (SELECT STRING_AGG(CONCAT(R.RouteCode, N' (', A.RouteType, N')'), N', ') FROM Transport.Assignment A INNER JOIN Transport.Route R ON R.RouteId = A.RouteId
            WHERE A.DriverId = L.DriverId AND A.IsActive = 1
              AND ((CASE WHEN A.RouteType IN (N'Morning', N'Both') THEN 1 ELSE 0 END) | (CASE WHEN A.RouteType IN (N'Evening', N'Both') THEN 2 ELSE 0 END)) & Transport.LeaveBits(L.Session) > 0) AS RoutesAffected,
           CAST(CASE WHEN L.Status = N'Approved' AND L.ToDate >= @Today AND L.SubstituteDriverId IS NULL
                      AND Transport.RunBits(L.DriverId) & Transport.LeaveBits(L.Session) > 0 THEN 1 ELSE 0 END AS BIT) AS NeedsSubstitute,
           U.DisplayName AS DecidedByName, L.DecidedDateTime, L.DecisionRemarks, L.CreatedDateTime, CU.DisplayName AS EnteredByName
    FROM Transport.DriverLeave L
    INNER JOIN Transport.Driver D ON D.DriverId = L.DriverId
    INNER JOIN Staff.BasicInfo S ON S.StaffId = D.StaffId
    LEFT JOIN Staff.LeaveType T ON T.LeaveTypeId = L.LeaveTypeId
    LEFT JOIN Transport.Driver SD ON SD.DriverId = L.SubstituteDriverId
    LEFT JOIN Staff.BasicInfo SS ON SS.StaffId = SD.StaffId
    LEFT JOIN HR.Users U ON U.UserId = L.DecidedUserId
    LEFT JOIN HR.Users CU ON CU.UserId = L.CreatedUserId
    WHERE (@DriverId IS NULL OR L.DriverId = @DriverId) AND (@Status IS NULL OR L.Status = @Status)
      AND (@Year IS NULL OR YEAR(L.FromDate) = @Year OR YEAR(L.ToDate) = @Year) AND (@DriverLeaveId IS NULL OR L.DriverLeaveId = @DriverLeaveId)
    ORDER BY CASE L.Status WHEN N'Pending' THEN 0 ELSE 1 END, L.FromDate DESC, L.DriverLeaveId DESC;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Transport.FetchDriverLeaveHistory', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchDriverLeaveHistory AS SELECT 1'
GO
-- Leave history for a year: days taken per driver and leave type (approved), pending days, and the yearly allowance of the type.
ALTER PROCEDURE [Transport].[FetchDriverLeaveHistory] ( @Year SMALLINT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT D.DriverId, LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N'')))) AS DriverName, S.StaffCode AS EmployeeId, D.IsActive,
           T.LeaveTypeId, ISNULL(T.LeaveTypeName, N'Other') AS LeaveTypeName, T.DaysPerYear,
           SUM(CASE WHEN L.Status = N'Approved' THEN (DATEDIFF(DAY, L.FromDate, L.ToDate) + 1) * CASE WHEN L.Session = N'Full Day' THEN 1.0 ELSE 0.5 END ELSE 0 END) AS DaysTaken,
           SUM(CASE WHEN L.Status = N'Pending' THEN (DATEDIFF(DAY, L.FromDate, L.ToDate) + 1) * CASE WHEN L.Session = N'Full Day' THEN 1.0 ELSE 0.5 END ELSE 0 END) AS DaysPending,
           SUM(CASE WHEN L.Status = N'Approved' THEN 1 ELSE 0 END) AS Approved, SUM(CASE WHEN L.Status = N'Rejected' THEN 1 ELSE 0 END) AS Rejected
    FROM Transport.DriverLeave L
    INNER JOIN Transport.Driver D ON D.DriverId = L.DriverId
    INNER JOIN Staff.BasicInfo S ON S.StaffId = D.StaffId
    LEFT JOIN Staff.LeaveType T ON T.LeaveTypeId = L.LeaveTypeId
    WHERE YEAR(L.FromDate) = @Year
    GROUP BY D.DriverId, S.FirstName, S.LastName, S.StaffCode, D.IsActive, T.LeaveTypeId, T.LeaveTypeName, T.DaysPerYear
    ORDER BY DriverName, LeaveTypeName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Transport.FetchSubstituteDrivers', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchSubstituteDrivers AS SELECT 1'
GO
-- Every other active driver for a leave, with Available and, when not, why (own run, on leave, covering someone, license).
-- Free drivers (no own route) first.
ALTER PROCEDURE [Transport].[FetchSubstituteDrivers] ( @DriverLeaveId INT )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @DriverId INT, @From DATE, @To DATE, @Need INT;
    SELECT @DriverId = DriverId, @From = FromDate, @To = ToDate, @Need = Transport.RunBits(DriverId) & Transport.LeaveBits(Session)
    FROM Transport.DriverLeave WHERE DriverLeaveId = @DriverLeaveId;
    -- with no run in the leave session there is nothing to cover; still list drivers so a stand-in can be noted
    IF @Need = 0 SET @Need = 3;
    SELECT X.DriverId, X.DriverName, X.ContactNumber, X.LicenseExpiry, X.OwnRoutes,
           CAST(CASE WHEN X.Why IS NULL THEN 1 ELSE 0 END AS BIT) AS Available, X.Why
    FROM (
        SELECT D.DriverId, LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N'')))) AS DriverName, COALESCE(D.ContactNumber, S.MobileNo) AS ContactNumber,
               D.LicenseExpiry, Transport.RunBits(D.DriverId) AS OwnBits,
               (SELECT STRING_AGG(CONCAT(R.RouteCode, N' ', A.RouteType), N', ') FROM Transport.Assignment A INNER JOIN Transport.Route R ON R.RouteId = A.RouteId
                WHERE A.DriverId = D.DriverId AND A.IsActive = 1) AS OwnRoutes,
               CASE WHEN D.LicenseExpiry < @To THEN N'License ends before the leave is over'
                    WHEN Transport.AwayBits(D.DriverId, @From, @To, @DriverLeaveId) & @Need > 0 THEN N'On leave on some of these days'
                    WHEN Transport.RunBits(D.DriverId) & @Need > 0 THEN N'Drives own route in the same session'
                    WHEN Transport.CoverBits(D.DriverId, @From, @To, @DriverLeaveId) & @Need > 0 THEN N'Already covering another driver then'
               END AS Why
        FROM Transport.Driver D INNER JOIN Staff.BasicInfo S ON S.StaffId = D.StaffId
        WHERE D.IsActive = 1 AND D.DriverId <> @DriverId
    ) X
    ORDER BY CASE WHEN X.Why IS NULL THEN 0 ELSE 1 END, X.OwnBits, X.DriverName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Transport.MergeDriverLeave', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.MergeDriverLeave AS SELECT 1'
GO
-- The transport office enters a leave request for a driver. It waits on the Driver Leave Approval screen.
ALTER PROCEDURE [Transport].[MergeDriverLeave]
(
      @DriverId INT, @LeaveTypeId TINYINT = NULL, @FromDate DATE, @ToDate DATE, @Session NVARCHAR(10) = N'Full Day', @Reason NVARCHAR(500)
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @DriverLeaveId INT = NULL OUTPUT, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @Days DECIMAL(5,1), @Allowed DECIMAL(4,1), @Used DECIMAL(6,1), @TypeName NVARCHAR(50);
    SET @Reason = LTRIM(RTRIM(ISNULL(@Reason, N''))); SET @Session = ISNULL(NULLIF(@Session, N''), N'Full Day');
    IF NOT EXISTS (SELECT 1 FROM Transport.Driver WHERE DriverId = @DriverId AND IsActive = 1) BEGIN SET @Result = N'Choose an active driver.'; RETURN 1; END
    IF @LeaveTypeId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM Staff.LeaveType WHERE LeaveTypeId = @LeaveTypeId AND IsActive = 1) BEGIN SET @Result = N'Choose an active leave type.'; RETURN 1; END
    IF @Session NOT IN (N'Full Day', N'Morning', N'Evening') BEGIN SET @Result = N'Session must be Full Day, Morning or Evening.'; RETURN 1; END
    IF @FromDate IS NULL OR @ToDate IS NULL BEGIN SET @Result = N'Enter the from and to dates.'; RETURN 1; END
    IF @ToDate < @FromDate BEGIN SET @Result = N'The to date must be on or after the from date.'; RETURN 1; END
    IF @FromDate < DATEADD(DAY, -30, CAST(GETDATE() AS DATE)) BEGIN SET @Result = N'Leave can be entered at most 30 days after it started.'; RETURN 1; END
    IF @FromDate > DATEADD(DAY, 180, CAST(GETDATE() AS DATE)) BEGIN SET @Result = N'Leave can be entered at most 6 months ahead.'; RETURN 1; END
    IF DATEDIFF(DAY, @FromDate, @ToDate) + 1 > 60 BEGIN SET @Result = N'One request can be at most 60 days.'; RETURN 1; END
    IF LEN(@Reason) < 3 BEGIN SET @Result = N'Enter the reason.'; RETURN 1; END
    SET @Days = (DATEDIFF(DAY, @FromDate, @ToDate) + 1) * CASE WHEN @Session = N'Full Day' THEN 1.0 ELSE 0.5 END;

    BEGIN TRAN;
    -- overlap: a full day clashes with anything; Morning and Evening leaves on the same day may both exist
    IF EXISTS (SELECT 1 FROM Transport.DriverLeave WITH (UPDLOCK, HOLDLOCK) WHERE DriverId = @DriverId AND Status IN (N'Pending', N'Approved')
               AND FromDate <= @ToDate AND ToDate >= @FromDate AND Transport.LeaveBits(Session) & Transport.LeaveBits(@Session) > 0)
    BEGIN ROLLBACK; SET @Result = N'This driver already has a pending or approved leave on some of these days.'; RETURN 1; END
    -- the yearly allowance of the leave type (counted by the year the leave starts; pending requests count too)
    SELECT @Allowed = DaysPerYear, @TypeName = LeaveTypeName FROM Staff.LeaveType WHERE LeaveTypeId = @LeaveTypeId;
    IF ISNULL(@Allowed, 0) > 0
    BEGIN
        SELECT @Used = ISNULL(SUM((DATEDIFF(DAY, FromDate, ToDate) + 1) * CASE WHEN Session = N'Full Day' THEN 1.0 ELSE 0.5 END), 0)
        FROM Transport.DriverLeave WHERE DriverId = @DriverId AND LeaveTypeId = @LeaveTypeId AND Status IN (N'Pending', N'Approved') AND YEAR(FromDate) = YEAR(@FromDate);
        IF @Used + @Days > @Allowed
        BEGIN ROLLBACK; SET @Result = CONCAT(@TypeName, N': ', FORMAT(@Allowed - @Used, N'0.#'), N' day(s) left this year (', FORMAT(@Allowed, N'0.#'), N' a year). Choose another leave type.'); RETURN 1; END
    END
    INSERT INTO Transport.DriverLeave (DriverId, LeaveTypeId, FromDate, ToDate, Session, Reason, CreatedUserId, LoginId)
    VALUES (@DriverId, @LeaveTypeId, @FromDate, @ToDate, @Session, @Reason, @CreatedUserId, @LoginId);
    SET @DriverLeaveId = SCOPE_IDENTITY();
    COMMIT;
    SET @Result = CONCAT(N'Leave request for ', FORMAT(@Days, N'0.#'), N' day(s) sent for approval.');
    RETURN 0;
END
GO

IF OBJECT_ID(N'Transport.MergeDriverLeaveStatus', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.MergeDriverLeaveStatus AS SELECT 1'
GO
-- Approve (with or without a substitute), Reject (reason needed), Substitute (set / change / clear the stand-in of an approved leave),
-- Cancel (a pending leave, or an approved one that has not started). Nobody decides on their own leave.
-- The substitute: another active driver, license valid to the end, not on leave, not driving their own route in the same session
-- and not already covering someone else then.
ALTER PROCEDURE [Transport].[MergeDriverLeaveStatus]
(
      @DriverLeaveId INT, @Action NVARCHAR(20), @Remarks NVARCHAR(500) = NULL, @SubstituteDriverId INT = NULL, @ClearSubstitute BIT = 0
    , @ActingStaffId INT = NULL, @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @Status NVARCHAR(20), @DriverId INT, @StaffId INT, @From DATE, @To DATE, @Session NVARCHAR(10), @Need INT, @Today DATE = CAST(GETDATE() AS DATE);
    SET @Remarks = NULLIF(LTRIM(RTRIM(@Remarks)), N'');
    BEGIN TRAN;
    SELECT @Status = L.Status, @DriverId = L.DriverId, @StaffId = D.StaffId, @From = L.FromDate, @To = L.ToDate, @Session = L.Session
    FROM Transport.DriverLeave L WITH (UPDLOCK, HOLDLOCK) INNER JOIN Transport.Driver D ON D.DriverId = L.DriverId WHERE L.DriverLeaveId = @DriverLeaveId;
    IF @Status IS NULL BEGIN ROLLBACK; SET @Result = N'Leave request not found.'; RETURN 1; END
    IF @Action NOT IN (N'Approve', N'Reject', N'Substitute', N'Cancel') BEGIN ROLLBACK; SET @Result = N'Unknown action.'; RETURN 1; END
    IF @ActingStaffId IS NOT NULL AND @ActingStaffId = @StaffId AND @Action <> N'Cancel' BEGIN ROLLBACK; SET @Result = N'You cannot decide on your own leave.'; RETURN 1; END

    IF @Action = N'Cancel'
    BEGIN
        IF @Status NOT IN (N'Pending', N'Approved') OR (@Status = N'Approved' AND @From <= @Today)
        BEGIN ROLLBACK; SET @Result = N'Only a pending leave, or an approved leave that has not started, can be cancelled.'; RETURN 1; END
        UPDATE Transport.DriverLeave SET Status = N'Cancelled', SubstituteDriverId = NULL, DecisionRemarks = COALESCE(@Remarks, DecisionRemarks),
               ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId WHERE DriverLeaveId = @DriverLeaveId;
        COMMIT; SET @Result = N'Leave cancelled.'; RETURN 0;
    END

    IF @Action IN (N'Approve', N'Reject') AND @Status <> N'Pending' BEGIN ROLLBACK; SET @Result = CONCAT(N'This request is already ', LOWER(@Status), N'.'); RETURN 1; END
    IF @Action = N'Substitute' AND @Status <> N'Approved' BEGIN ROLLBACK; SET @Result = N'A substitute can be set only for an approved leave.'; RETURN 1; END
    IF @Action = N'Substitute' AND @To < @Today BEGIN ROLLBACK; SET @Result = N'This leave is over; the substitute cannot be changed.'; RETURN 1; END
    IF @Action = N'Reject' AND @Remarks IS NULL BEGIN ROLLBACK; SET @Result = N'Give the reason for rejecting.'; RETURN 1; END
    IF @Action = N'Substitute' AND @SubstituteDriverId IS NULL AND ISNULL(@ClearSubstitute, 0) = 0 BEGIN ROLLBACK; SET @Result = N'Choose the substitute driver.'; RETURN 1; END

    SET @Need = Transport.RunBits(@DriverId) & Transport.LeaveBits(@Session);
    -- a driver who stands in for someone else in the same session on these days cannot go on leave then
    IF @Action = N'Approve' AND Transport.CoverBits(@DriverId, @From, @To, @DriverLeaveId) & Transport.LeaveBits(@Session) > 0
    BEGIN ROLLBACK; SET @Result = N'This driver is the substitute for another driver''s leave in the same session on some of these days. Change that substitute first.'; RETURN 1; END

    IF @SubstituteDriverId IS NOT NULL AND @Action <> N'Reject'
    BEGIN
        DECLARE @Check INT = CASE WHEN @Need = 0 THEN 3 ELSE @Need END, @Expiry DATE;
        IF @SubstituteDriverId = @DriverId BEGIN ROLLBACK; SET @Result = N'The substitute must be another driver.'; RETURN 1; END
        SELECT @Expiry = LicenseExpiry FROM Transport.Driver WHERE DriverId = @SubstituteDriverId AND IsActive = 1;
        IF @Expiry IS NULL BEGIN ROLLBACK; SET @Result = N'The substitute must be an active driver.'; RETURN 1; END
        IF @Expiry < @To BEGIN ROLLBACK; SET @Result = N'The substitute''s license ends before the leave is over.'; RETURN 1; END
        IF Transport.AwayBits(@SubstituteDriverId, @From, @To, @DriverLeaveId) & @Check > 0 BEGIN ROLLBACK; SET @Result = N'The substitute is on leave on some of these days.'; RETURN 1; END
        IF Transport.RunBits(@SubstituteDriverId) & @Check > 0 BEGIN ROLLBACK; SET @Result = N'The substitute drives their own route in the same session.'; RETURN 1; END
        IF Transport.CoverBits(@SubstituteDriverId, @From, @To, @DriverLeaveId) & @Check > 0 BEGIN ROLLBACK; SET @Result = N'The substitute is already covering another driver in the same session on some of these days.'; RETURN 1; END
    END

    UPDATE Transport.DriverLeave SET
           Status = CASE @Action WHEN N'Approve' THEN N'Approved' WHEN N'Reject' THEN N'Rejected' ELSE Status END,
           SubstituteDriverId = CASE WHEN @Action = N'Reject' OR ISNULL(@ClearSubstitute, 0) = 1 THEN NULL ELSE ISNULL(@SubstituteDriverId, SubstituteDriverId) END,
           DecidedUserId = CASE WHEN @Action = N'Substitute' THEN DecidedUserId ELSE @CreatedUserId END,
           DecidedDateTime = CASE WHEN @Action = N'Substitute' THEN DecidedDateTime ELSE GETDATE() END,
           DecisionRemarks = CASE WHEN @Action = N'Substitute' THEN DecisionRemarks ELSE @Remarks END,
           ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
    WHERE DriverLeaveId = @DriverLeaveId;
    COMMIT;
    SET @Result = CASE @Action
        WHEN N'Approve' THEN CASE WHEN @SubstituteDriverId IS NOT NULL THEN N'Leave approved and the substitute driver is set.'
                                  WHEN @Need > 0 THEN N'Leave approved. Set a substitute driver: the driver''s route has no one else.'
                                  ELSE N'Leave approved.' END
        WHEN N'Reject' THEN N'Leave rejected.'
        ELSE CASE WHEN ISNULL(@ClearSubstitute, 0) = 1 THEN N'Substitute removed.' ELSE N'Substitute driver updated.' END END;
    RETURN 0;
END
GO

/*------------------------------------------------------------------------------------------ cover for a day */
IF OBJECT_ID(N'Transport.FetchDriverCover', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchDriverCover AS SELECT 1'
GO
-- Runs whose driver is on approved leave on the date, with the substitute (NULL = no one). For the dashboard and route schedule.
ALTER PROCEDURE [Transport].[FetchDriverCover] ( @OnDate DATE )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT A.AssignmentId, A.RouteId, R.RouteCode, R.RouteName, V.VehicleName, V.RegistrationNo, A.RouteType, L.DriverLeaveId, L.Session AS LeaveSession,
           L.FromDate, L.ToDate, A.DriverId, LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N'')))) AS DriverName,
           L.SubstituteDriverId, LTRIM(RTRIM(CONCAT(SS.FirstName, N' ', ISNULL(SS.LastName, N'')))) AS SubstituteName, COALESCE(SD.ContactNumber, SS.MobileNo) AS SubstituteContact,
           CASE WHEN Transport.LeaveBits(L.Session) & ((CASE WHEN A.RouteType IN (N'Morning', N'Both') THEN 1 ELSE 0 END) | (CASE WHEN A.RouteType IN (N'Evening', N'Both') THEN 2 ELSE 0 END)) = 3 THEN N'Morning & evening'
                WHEN Transport.LeaveBits(L.Session) & ((CASE WHEN A.RouteType IN (N'Morning', N'Both') THEN 1 ELSE 0 END) | (CASE WHEN A.RouteType IN (N'Evening', N'Both') THEN 2 ELSE 0 END)) = 1 THEN N'Morning'
                ELSE N'Evening' END AS CoverSession
    FROM Transport.DriverLeave L
    INNER JOIN Transport.Assignment A ON A.DriverId = L.DriverId AND A.IsActive = 1
    INNER JOIN Transport.Route R ON R.RouteId = A.RouteId
    INNER JOIN Transport.Vehicle V ON V.VehicleId = A.VehicleId
    INNER JOIN Transport.Driver D ON D.DriverId = L.DriverId
    INNER JOIN Staff.BasicInfo S ON S.StaffId = D.StaffId
    LEFT JOIN Transport.Driver SD ON SD.DriverId = L.SubstituteDriverId
    LEFT JOIN Staff.BasicInfo SS ON SS.StaffId = SD.StaffId
    WHERE L.Status = N'Approved' AND @OnDate BETWEEN L.FromDate AND L.ToDate
      AND Transport.LeaveBits(L.Session) & ((CASE WHEN A.RouteType IN (N'Morning', N'Both') THEN 1 ELSE 0 END) | (CASE WHEN A.RouteType IN (N'Evening', N'Both') THEN 2 ELSE 0 END)) > 0
    ORDER BY CASE WHEN L.SubstituteDriverId IS NULL THEN 0 ELSE 1 END, R.RouteCode;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Transport.FetchDriverLeaveCounts', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchDriverLeaveCounts AS SELECT 1'
GO
-- Pending requests, drivers on leave today and approved leaves still without a substitute (dashboard).
ALTER PROCEDURE [Transport].[FetchDriverLeaveCounts]
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Today DATE = CAST(GETDATE() AS DATE);
    SELECT (SELECT COUNT(1) FROM Transport.DriverLeave WHERE Status = N'Pending') AS Pending,
           (SELECT COUNT(DISTINCT DriverId) FROM Transport.DriverLeave WHERE Status = N'Approved' AND @Today BETWEEN FromDate AND ToDate) AS OnLeaveToday,
           (SELECT COUNT(1) FROM Transport.DriverLeave WHERE Status = N'Approved' AND ToDate >= @Today AND SubstituteDriverId IS NULL
              AND Transport.RunBits(DriverId) & Transport.LeaveBits(Session) > 0) AS NeedSubstitute;
    SET NOCOUNT OFF;
END
GO
