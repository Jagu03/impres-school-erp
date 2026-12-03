/*=========================================================================================================
  Transport Management: bus attendants (conductors / helpers), linked to Staff like drivers.
    Transport.Attendant            - the staff member, role, police verification, first aid, the bus run they ride
                                     (one vehicle assignment, Morning / Evening / Both)
    Transport.AttendantAttendance  - daily register (same rules as drivers)
    Transport.AttendantLeave       - leave entered by the transport office, approved with a substitute attendant
  A bus run cannot have two attendants in the same session. Sessions are bits as for drivers: Morning = 1, Evening = 2.
  Substitute: another active attendant, not on leave, not riding their own run in that session, not covering someone else then.
  Not linked to fees.
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

/*---------------------------------------------------------------------------------------------------- tables */
IF OBJECT_ID(N'[Transport].[Attendant]', N'U') IS NULL
    CREATE TABLE [Transport].[Attendant]
    (
        AttendantId         INT             NOT NULL   IDENTITY(1,1),
        StaffId             INT             NOT NULL,
        Role                NVARCHAR(20)    NOT NULL   DEFAULT N'Attendant',   -- Attendant / Conductor / Helper
        AssignmentId        INT             NULL,          -- the bus run they ride
        DutySession         NVARCHAR(10)    NULL,          -- Morning / Evening / Both (of that run)
        PoliceVerifiedOn    DATE            NULL,
        PoliceVerificationRef NVARCHAR(50)  NULL,
        FirstAidTrained     BIT             NOT NULL   DEFAULT 0,
        FirstAidValidTill   DATE            NULL,
        ContactNumber       VARCHAR(15)     NULL,          -- empty = the mobile number in Staff Details
        Remarks             NVARCHAR(300)   NULL,
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__TransportAttendant              PRIMARY KEY (AttendantId),
        CONSTRAINT  UK__TransportAttendant__Staff       UNIQUE (StaffId),
        CONSTRAINT  CK__TransportAttendant__Role        CHECK (Role IN (N'Attendant', N'Conductor', N'Helper')),
        CONSTRAINT  CK__TransportAttendant__Session     CHECK (DutySession IS NULL OR DutySession IN (N'Morning', N'Evening', N'Both')),
        CONSTRAINT  FK__TransportAttendant__Staff       FOREIGN KEY (StaffId) REFERENCES Staff.BasicInfo(StaffId),
        CONSTRAINT  FK__TransportAttendant__Assignment  FOREIGN KEY (AssignmentId) REFERENCES Transport.Assignment(AssignmentId)
    )
GO
IF OBJECT_ID(N'[Transport].[AttendantAttendance]', N'U') IS NULL
    CREATE TABLE [Transport].[AttendantAttendance]
    (
        AttendantAttendanceId INT           NOT NULL   IDENTITY(1,1),
        AttendantId         INT             NOT NULL,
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
        CONSTRAINT  PK__TransportAttendantAttendance            PRIMARY KEY (AttendantAttendanceId),
        CONSTRAINT  UK__TransportAttendantAttendance__Day       UNIQUE (AttendantId, AttendanceDate),
        CONSTRAINT  CK__TransportAttendantAttendance__Status    CHECK (Status IN (N'Present', N'Half Day', N'Absent', N'Leave')),
        CONSTRAINT  FK__TransportAttendantAttendance__Att       FOREIGN KEY (AttendantId) REFERENCES Transport.Attendant(AttendantId)
    )
GO
IF OBJECT_ID(N'[Transport].[AttendantLeave]', N'U') IS NULL
    CREATE TABLE [Transport].[AttendantLeave]
    (
        AttendantLeaveId    INT             NOT NULL   IDENTITY(1,1),
        AttendantId         INT             NOT NULL,
        LeaveTypeId         TINYINT         NULL,
        FromDate            DATE            NOT NULL,
        ToDate              DATE            NOT NULL,
        Session             NVARCHAR(10)    NOT NULL   DEFAULT N'Full Day',
        Reason              NVARCHAR(500)   NOT NULL,
        Status              NVARCHAR(20)    NOT NULL   DEFAULT N'Pending',
        SubstituteAttendantId INT           NULL,
        DecidedUserId       SMALLINT        NULL,
        DecidedDateTime     DATETIME        NULL,
        DecisionRemarks     NVARCHAR(500)   NULL,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__TransportAttendantLeave             PRIMARY KEY (AttendantLeaveId),
        CONSTRAINT  CK__TransportAttendantLeave__Status     CHECK (Status IN (N'Pending', N'Approved', N'Rejected', N'Cancelled')),
        CONSTRAINT  CK__TransportAttendantLeave__Session    CHECK (Session IN (N'Full Day', N'Morning', N'Evening')),
        CONSTRAINT  CK__TransportAttendantLeave__Dates      CHECK (ToDate >= FromDate),
        CONSTRAINT  CK__TransportAttendantLeave__NotSelf    CHECK (SubstituteAttendantId IS NULL OR SubstituteAttendantId <> AttendantId),
        CONSTRAINT  FK__TransportAttendantLeave__Att        FOREIGN KEY (AttendantId) REFERENCES Transport.Attendant(AttendantId),
        CONSTRAINT  FK__TransportAttendantLeave__Sub        FOREIGN KEY (SubstituteAttendantId) REFERENCES Transport.Attendant(AttendantId),
        CONSTRAINT  FK__TransportAttendantLeave__Type       FOREIGN KEY (LeaveTypeId) REFERENCES Staff.LeaveType(LeaveTypeId),
        CONSTRAINT  FK__TransportAttendantLeave__Decided    FOREIGN KEY (DecidedUserId) REFERENCES HR.Users(UserId)
    )
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX__TransportAttendantLeave__Dates')
    CREATE INDEX IX__TransportAttendantLeave__Dates ON Transport.AttendantLeave (AttendantId, FromDate, ToDate) INCLUDE (Status, Session, SubstituteAttendantId);
GO

/*------------------------------------------------------------------------------------------ session helpers */
IF OBJECT_ID(N'Transport.SessionBits', N'FN') IS NULL EXEC sp_executesql N'CREATE FUNCTION Transport.SessionBits (@Session NVARCHAR(10)) RETURNS INT AS BEGIN RETURN 0 END'
GO
-- Morning = 1, Evening = 2, Both / Full Day = 3, nothing = 0.
ALTER FUNCTION [Transport].[SessionBits] (@Session NVARCHAR(10)) RETURNS INT
AS
BEGIN
    RETURN CASE @Session WHEN N'Morning' THEN 1 WHEN N'Evening' THEN 2 WHEN N'Both' THEN 3 WHEN N'Full Day' THEN 3 ELSE 0 END;
END
GO
IF OBJECT_ID(N'Transport.AttRunBits', N'FN') IS NULL EXEC sp_executesql N'CREATE FUNCTION Transport.AttRunBits (@AttendantId INT) RETURNS INT AS BEGIN RETURN 0 END'
GO
-- The sessions an attendant rides on their own (active) bus run.
ALTER FUNCTION [Transport].[AttRunBits] (@AttendantId INT) RETURNS INT
AS
BEGIN
    RETURN ISNULL((SELECT Transport.SessionBits(T.DutySession) & Transport.SessionBits(A.RouteType)
                   FROM Transport.Attendant T INNER JOIN Transport.Assignment A ON A.AssignmentId = T.AssignmentId AND A.IsActive = 1
                   WHERE T.AttendantId = @AttendantId AND T.IsActive = 1), 0);
END
GO
IF OBJECT_ID(N'Transport.AttCoverBits', N'FN') IS NULL EXEC sp_executesql N'CREATE FUNCTION Transport.AttCoverBits (@AttendantId INT, @From DATE, @To DATE, @ExcludeLeaveId INT) RETURNS INT AS BEGIN RETURN 0 END'
GO
-- The sessions an attendant already covers for others (substitute of approved leaves) on some of these days.
ALTER FUNCTION [Transport].[AttCoverBits] (@AttendantId INT, @From DATE, @To DATE, @ExcludeLeaveId INT) RETURNS INT
AS
BEGIN
    RETURN ISNULL((SELECT MAX(CASE WHEN X.B & 1 > 0 THEN 1 ELSE 0 END) | MAX(CASE WHEN X.B & 2 > 0 THEN 2 ELSE 0 END)
                   FROM (SELECT Transport.AttRunBits(L.AttendantId) & Transport.SessionBits(L.Session) AS B FROM Transport.AttendantLeave L
                         WHERE L.SubstituteAttendantId = @AttendantId AND L.Status = N'Approved' AND L.FromDate <= @To AND L.ToDate >= @From
                           AND L.AttendantLeaveId <> ISNULL(@ExcludeLeaveId, 0)) X), 0);
END
GO
IF OBJECT_ID(N'Transport.AttAwayBits', N'FN') IS NULL EXEC sp_executesql N'CREATE FUNCTION Transport.AttAwayBits (@AttendantId INT, @From DATE, @To DATE, @ExcludeLeaveId INT) RETURNS INT AS BEGIN RETURN 0 END'
GO
-- The sessions an attendant is on approved leave on some of these days.
ALTER FUNCTION [Transport].[AttAwayBits] (@AttendantId INT, @From DATE, @To DATE, @ExcludeLeaveId INT) RETURNS INT
AS
BEGIN
    RETURN ISNULL((SELECT MAX(CASE WHEN Transport.SessionBits(L.Session) & 1 > 0 THEN 1 ELSE 0 END) | MAX(CASE WHEN Transport.SessionBits(L.Session) & 2 > 0 THEN 2 ELSE 0 END)
                   FROM Transport.AttendantLeave L
                   WHERE L.AttendantId = @AttendantId AND L.Status = N'Approved' AND L.FromDate <= @To AND L.ToDate >= @From AND L.AttendantLeaveId <> ISNULL(@ExcludeLeaveId, 0)), 0);
END
GO

/*---------------------------------------------------------------------------------------------- the master */
IF OBJECT_ID(N'Transport.FetchAttendant', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchAttendant AS SELECT 1'
GO
-- EXEC Transport.FetchAttendant @ActiveOnly = 0
ALTER PROCEDURE [Transport].[FetchAttendant] ( @ActiveOnly BIT = 1 )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Today DATE = CAST(GETDATE() AS DATE);
    SELECT T.AttendantId, T.StaffId, S.StaffCode AS EmployeeId, LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N'')))) AS AttendantName,
           CONCAT(LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N'')))), N' (', T.Role, N')') AS AttendantDisplayName,
           S.Gender, S.PhotoPath, T.Role, COALESCE(T.ContactNumber, S.MobileNo) AS ContactNumber, T.ContactNumber AS OwnContactNumber,
           T.AssignmentId, T.DutySession, A.RouteId, R.RouteCode, R.RouteName, V.VehicleName, V.RegistrationNo, A.RouteType AS RunType,
           CASE WHEN A.AssignmentId IS NULL THEN NULL ELSE CONCAT(R.RouteCode, N' - ', V.VehicleName, N' (', T.DutySession, N')') END AS CurrentRoute,
           LTRIM(RTRIM(CONCAT(DS.FirstName, N' ', ISNULL(DS.LastName, N'')))) AS DriverName,
           T.PoliceVerifiedOn, T.PoliceVerificationRef,
           CASE WHEN T.PoliceVerifiedOn IS NULL THEN N'Not verified' WHEN T.PoliceVerifiedOn < DATEADD(YEAR, -3, @Today) THEN N'Over 3 years old' ELSE N'Verified' END AS PoliceStatus,
           T.FirstAidTrained, T.FirstAidValidTill,
           CASE WHEN T.FirstAidTrained = 0 THEN N'Not trained' WHEN T.FirstAidValidTill IS NOT NULL AND T.FirstAidValidTill < @Today THEN N'Expired' ELSE N'Trained' END AS FirstAidStatus,
           T.Remarks, T.IsActive, T.ModifiedDateTime
    FROM Transport.Attendant T
    INNER JOIN Staff.BasicInfo S ON S.StaffId = T.StaffId
    LEFT JOIN Transport.Assignment A ON A.AssignmentId = T.AssignmentId
    LEFT JOIN Transport.Route R ON R.RouteId = A.RouteId
    LEFT JOIN Transport.Vehicle V ON V.VehicleId = A.VehicleId
    LEFT JOIN Transport.Driver D ON D.DriverId = A.DriverId
    LEFT JOIN Staff.BasicInfo DS ON DS.StaffId = D.StaffId
    WHERE (@ActiveOnly = 0 OR T.IsActive = 1)
    ORDER BY AttendantName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Transport.MergeAttendant', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.MergeAttendant AS SELECT 1'
GO
ALTER PROCEDURE [Transport].[MergeAttendant]
(
      @EditId INT = 0, @StaffId INT, @Role NVARCHAR(20) = N'Attendant', @AssignmentId INT = NULL, @DutySession NVARCHAR(10) = NULL
    , @PoliceVerifiedOn DATE = NULL, @PoliceVerificationRef NVARCHAR(50) = NULL, @FirstAidTrained BIT = 0, @FirstAidValidTill DATE = NULL
    , @ContactNumber VARCHAR(15) = NULL, @Remarks NVARCHAR(300) = NULL, @IsActive BIT = 1
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @Clash NVARCHAR(200), @RunBits INT;
    SET @Role = ISNULL(NULLIF(@Role, N''), N'Attendant'); SET @DutySession = NULLIF(@DutySession, N''); SET @IsActive = ISNULL(@IsActive, 1);
    SET @ContactNumber = NULLIF(REPLACE(REPLACE(LTRIM(RTRIM(@ContactNumber)), ' ', ''), '-', ''), '');
    SET @PoliceVerificationRef = NULLIF(LTRIM(RTRIM(@PoliceVerificationRef)), N''); SET @Remarks = NULLIF(LTRIM(RTRIM(@Remarks)), N'');
    SET @FirstAidTrained = ISNULL(@FirstAidTrained, 0); IF @FirstAidTrained = 0 SET @FirstAidValidTill = NULL;
    IF @AssignmentId IS NULL SET @DutySession = NULL;
    IF NOT EXISTS (SELECT 1 FROM Staff.BasicInfo WHERE StaffId = @StaffId AND IsActive = 1) BEGIN SET @Result = N'Choose an active staff member (Staff Details).'; RETURN 1; END
    IF @Role NOT IN (N'Attendant', N'Conductor', N'Helper') BEGIN SET @Result = N'Role must be Attendant, Conductor or Helper.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM Transport.Driver WHERE StaffId = @StaffId AND IsActive = 1) BEGIN SET @Result = N'This staff member is an active driver and cannot also be an attendant.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM Transport.Attendant WHERE StaffId = @StaffId AND AttendantId <> ISNULL(@EditId, 0)) BEGIN SET @Result = N'This staff member is already an attendant. Edit that record.'; RETURN 1; END
    IF @ContactNumber IS NOT NULL AND (@ContactNumber LIKE '%[^0-9+]%' OR LEN(@ContactNumber) NOT BETWEEN 10 AND 15) BEGIN SET @Result = N'Contact number: 10 to 15 digits.'; RETURN 1; END
    IF @PoliceVerifiedOn IS NOT NULL AND @PoliceVerifiedOn > CAST(GETDATE() AS DATE) BEGIN SET @Result = N'The police verification date cannot be in the future.'; RETURN 1; END
    IF @AssignmentId IS NOT NULL
    BEGIN
        SELECT @RunBits = Transport.SessionBits(RouteType) FROM Transport.Assignment WHERE AssignmentId = @AssignmentId AND IsActive = 1;
        IF @RunBits IS NULL BEGIN SET @Result = N'Choose an active bus run (Vehicle Assignment).'; RETURN 1; END
        IF @DutySession IS NULL BEGIN SET @Result = N'Choose when they ride: Morning, Evening or Both.'; RETURN 1; END
        IF Transport.SessionBits(@DutySession) & @RunBits <> Transport.SessionBits(@DutySession)
        BEGIN SET @Result = N'This bus does not run in that session. Choose a session the run has.'; RETURN 1; END
        IF @IsActive = 0 BEGIN SET @AssignmentId = NULL; SET @DutySession = NULL; END
    END

    BEGIN TRAN;
    IF @AssignmentId IS NOT NULL
    BEGIN
        SELECT TOP 1 @Clash = LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N''))))
        FROM Transport.Attendant T WITH (UPDLOCK, HOLDLOCK) INNER JOIN Staff.BasicInfo S ON S.StaffId = T.StaffId
        WHERE T.AssignmentId = @AssignmentId AND T.IsActive = 1 AND T.AttendantId <> ISNULL(@EditId, 0)
          AND Transport.SessionBits(T.DutySession) & Transport.SessionBits(@DutySession) > 0;
        IF @Clash IS NOT NULL BEGIN ROLLBACK; SET @Result = CONCAT(N'This bus run already has ', @Clash, N' as the attendant in that session.'); RETURN 1; END
    END
    IF @EditId > 0
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM Transport.Attendant WHERE AttendantId = @EditId) BEGIN ROLLBACK; SET @Result = N'Attendant not found.'; RETURN 1; END
        IF @IsActive = 0 AND EXISTS (SELECT 1 FROM Transport.AttendantLeave WHERE SubstituteAttendantId = @EditId AND Status = N'Approved' AND ToDate >= CAST(GETDATE() AS DATE))
        BEGIN ROLLBACK; SET @Result = N'This attendant is the substitute for another attendant''s leave. Change that substitute first.'; RETURN 1; END
        UPDATE Transport.Attendant SET StaffId = @StaffId, Role = @Role, AssignmentId = @AssignmentId, DutySession = @DutySession, PoliceVerifiedOn = @PoliceVerifiedOn,
               PoliceVerificationRef = @PoliceVerificationRef, FirstAidTrained = @FirstAidTrained, FirstAidValidTill = @FirstAidValidTill, ContactNumber = @ContactNumber,
               Remarks = @Remarks, IsActive = @IsActive, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE AttendantId = @EditId;
        COMMIT;
        SET @Result = N'Attendant updated successfully.';
        RETURN 0;
    END
    INSERT INTO Transport.Attendant (StaffId, Role, AssignmentId, DutySession, PoliceVerifiedOn, PoliceVerificationRef, FirstAidTrained, FirstAidValidTill, ContactNumber, Remarks, IsActive, CreatedUserId, LoginId)
    VALUES (@StaffId, @Role, @AssignmentId, @DutySession, @PoliceVerifiedOn, @PoliceVerificationRef, @FirstAidTrained, @FirstAidValidTill, @ContactNumber, @Remarks, @IsActive, @CreatedUserId, @LoginId);
    COMMIT;
    SET @Result = CASE WHEN @PoliceVerifiedOn IS NULL THEN N'Attendant saved. Note: police verification is not recorded yet.' ELSE N'Attendant saved successfully.' END;
    RETURN 0;
END
GO

/*------------------------------------------------------------------------------------------------ attendance */
IF OBJECT_ID(N'Transport.FetchAttendantAttendance', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchAttendantAttendance AS SELECT 1'
GO
ALTER PROCEDURE [Transport].[FetchAttendantAttendance] ( @AttendanceDate DATE )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT T.AttendantId, S.StaffCode AS EmployeeId, LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N'')))) AS AttendantName, S.PhotoPath, S.Gender, T.Role,
           CASE WHEN A.AssignmentId IS NULL THEN NULL ELSE CONCAT(R.RouteCode, N' ', T.DutySession) END AS Routes,
           X.Status, CONVERT(CHAR(5), X.CheckInTime, 108) AS CheckInTime, CONVERT(CHAR(5), X.CheckOutTime, 108) AS CheckOutTime, X.Remarks,
           L.AttendantLeaveId, L.Session AS LeaveSession, L.SubstituteName,
           (SELECT STRING_AGG(LTRIM(RTRIM(CONCAT(S2.FirstName, N' ', ISNULL(S2.LastName, N'')))), N', ') FROM Transport.AttendantLeave Y
            INNER JOIN Transport.Attendant T2 ON T2.AttendantId = Y.AttendantId INNER JOIN Staff.BasicInfo S2 ON S2.StaffId = T2.StaffId
            WHERE Y.SubstituteAttendantId = T.AttendantId AND Y.Status = N'Approved' AND @AttendanceDate BETWEEN Y.FromDate AND Y.ToDate) AS StandingInFor
    FROM Transport.Attendant T
    INNER JOIN Staff.BasicInfo S ON S.StaffId = T.StaffId
    LEFT JOIN Transport.Assignment A ON A.AssignmentId = T.AssignmentId AND A.IsActive = 1
    LEFT JOIN Transport.Route R ON R.RouteId = A.RouteId
    LEFT JOIN Transport.AttendantAttendance X ON X.AttendantId = T.AttendantId AND X.AttendanceDate = @AttendanceDate
    OUTER APPLY (SELECT TOP 1 Y.AttendantLeaveId, Y.Session, LTRIM(RTRIM(CONCAT(SS.FirstName, N' ', ISNULL(SS.LastName, N'')))) AS SubstituteName
                 FROM Transport.AttendantLeave Y LEFT JOIN Transport.Attendant ST ON ST.AttendantId = Y.SubstituteAttendantId LEFT JOIN Staff.BasicInfo SS ON SS.StaffId = ST.StaffId
                 WHERE Y.AttendantId = T.AttendantId AND Y.Status = N'Approved' AND @AttendanceDate BETWEEN Y.FromDate AND Y.ToDate) L
    WHERE T.IsActive = 1 OR X.AttendantAttendanceId IS NOT NULL
    ORDER BY AttendantName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Transport.FetchAttendantAttendanceSummary', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchAttendantAttendanceSummary AS SELECT 1'
GO
ALTER PROCEDURE [Transport].[FetchAttendantAttendanceSummary] ( @FromDate DATE, @ToDate DATE )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT T.AttendantId, S.StaffCode AS EmployeeId, LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N'')))) AS AttendantName,
           SUM(CASE WHEN X.Status = N'Present' THEN 1 ELSE 0 END) AS Present, SUM(CASE WHEN X.Status = N'Half Day' THEN 1 ELSE 0 END) AS HalfDay,
           SUM(CASE WHEN X.Status = N'Leave' THEN 1 ELSE 0 END) AS Leave, SUM(CASE WHEN X.Status = N'Absent' THEN 1 ELSE 0 END) AS Absent,
           COUNT(X.AttendantAttendanceId) AS MarkedDays
    FROM Transport.Attendant T
    INNER JOIN Staff.BasicInfo S ON S.StaffId = T.StaffId
    LEFT JOIN Transport.AttendantAttendance X ON X.AttendantId = T.AttendantId AND X.AttendanceDate BETWEEN @FromDate AND @ToDate
    WHERE T.IsActive = 1 OR X.AttendantAttendanceId IS NOT NULL
    GROUP BY T.AttendantId, S.StaffCode, S.FirstName, S.LastName
    ORDER BY AttendantName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Transport.MergeAttendantAttendance', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.MergeAttendantAttendance AS SELECT 1'
GO
-- JSON: [{ "AttendantId": 1, "Status": "Present", "CheckInTime": "06:30", "CheckOutTime": "17:15", "Remarks": "" }]. Only the rows sent are changed.
ALTER PROCEDURE [Transport].[MergeAttendantAttendance]
(
      @AttendanceDate DATE, @AttendanceJson NVARCHAR(MAX), @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    IF @AttendanceDate IS NULL OR @AttendanceDate > CAST(GETDATE() AS DATE) BEGIN SET @Result = N'Attendance cannot be entered for a future date.'; RETURN 1; END
    IF @AttendanceDate < DATEADD(DAY, -60, CAST(GETDATE() AS DATE)) BEGIN SET @Result = N'Attendance older than 60 days cannot be changed.'; RETURN 1; END
    IF ISJSON(@AttendanceJson) <> 1 BEGIN SET @Result = N'Attendance list is not valid.'; RETURN 1; END
    DECLARE @Rows TABLE (AttendantId INT PRIMARY KEY, CheckIn TIME(0), CheckOut TIME(0), Status NVARCHAR(20), Remarks NVARCHAR(300), BadTime BIT);
    INSERT INTO @Rows
    SELECT AttendantId, TRY_CAST(NULLIF(CheckInTime, '') AS TIME(0)), TRY_CAST(NULLIF(CheckOutTime, '') AS TIME(0)), ISNULL(NULLIF(Status, ''), N'Present'),
           NULLIF(LTRIM(RTRIM(Remarks)), ''),
           CASE WHEN (NULLIF(CheckInTime, '') IS NOT NULL AND TRY_CAST(CheckInTime AS TIME(0)) IS NULL) OR (NULLIF(CheckOutTime, '') IS NOT NULL AND TRY_CAST(CheckOutTime AS TIME(0)) IS NULL) THEN 1 ELSE 0 END
    FROM OPENJSON(@AttendanceJson) WITH (AttendantId INT '$.AttendantId', CheckInTime NVARCHAR(8) '$.CheckInTime', CheckOutTime NVARCHAR(8) '$.CheckOutTime',
                                         Status NVARCHAR(20) '$.Status', Remarks NVARCHAR(300) '$.Remarks');
    IF NOT EXISTS (SELECT 1 FROM @Rows) BEGIN SET @Result = N'Nothing to save.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM @Rows WHERE Status NOT IN (N'Present', N'Half Day', N'Absent', N'Leave')) BEGIN SET @Result = N'Status must be Present, Half Day, Absent or Leave.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM @Rows WHERE BadTime = 1) BEGIN SET @Result = N'Times must be like 06:30.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM @Rows WHERE Status IN (N'Present', N'Half Day') AND CheckIn IS NULL) BEGIN SET @Result = N'Enter the check-in time for every attendant marked present.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM @Rows WHERE CheckIn IS NOT NULL AND CheckOut IS NOT NULL AND CheckOut <= CheckIn) BEGIN SET @Result = N'Check-out time must be after the check-in time.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM @Rows R WHERE NOT EXISTS (SELECT 1 FROM Transport.Attendant T WHERE T.AttendantId = R.AttendantId)) BEGIN SET @Result = N'Some attendants were not found.'; RETURN 1; END

    SET XACT_ABORT ON;
    BEGIN TRAN;
    UPDATE X SET Status = R.Status,
                 CheckInTime = CASE WHEN R.Status IN (N'Absent', N'Leave') THEN NULL ELSE R.CheckIn END,
                 CheckOutTime = CASE WHEN R.Status IN (N'Absent', N'Leave') THEN NULL ELSE R.CheckOut END,
                 Remarks = R.Remarks, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
    FROM Transport.AttendantAttendance X WITH (UPDLOCK, HOLDLOCK) INNER JOIN @Rows R ON R.AttendantId = X.AttendantId
    WHERE X.AttendanceDate = @AttendanceDate;
    INSERT INTO Transport.AttendantAttendance (AttendantId, AttendanceDate, Status, CheckInTime, CheckOutTime, Remarks, CreatedUserId, LoginId)
    SELECT R.AttendantId, @AttendanceDate, R.Status, CASE WHEN R.Status IN (N'Absent', N'Leave') THEN NULL ELSE R.CheckIn END,
           CASE WHEN R.Status IN (N'Absent', N'Leave') THEN NULL ELSE R.CheckOut END, R.Remarks, @CreatedUserId, @LoginId
    FROM @Rows R WHERE NOT EXISTS (SELECT 1 FROM Transport.AttendantAttendance X WHERE X.AttendantId = R.AttendantId AND X.AttendanceDate = @AttendanceDate);
    COMMIT;
    SET @Result = CONCAT(N'Attendance saved for ', (SELECT COUNT(1) FROM @Rows), N' attendant(s).');
    RETURN 0;
END
GO

/*----------------------------------------------------------------------------------------------------- leave */
IF OBJECT_ID(N'Transport.FetchAttendantLeave', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchAttendantLeave AS SELECT 1'
GO
ALTER PROCEDURE [Transport].[FetchAttendantLeave] ( @AttendantId INT = NULL, @Status NVARCHAR(20) = NULL, @Year SMALLINT = NULL, @AttendantLeaveId INT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Today DATE = CAST(GETDATE() AS DATE);
    SELECT L.AttendantLeaveId, L.AttendantId, S.StaffCode AS EmployeeId, LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N'')))) AS AttendantName, S.PhotoPath, S.Gender,
           COALESCE(T.ContactNumber, S.MobileNo) AS ContactNumber, L.LeaveTypeId, LT.LeaveTypeName, LT.ShortCode AS LeaveTypeCode,
           L.FromDate, L.ToDate, L.Session,
           CAST((DATEDIFF(DAY, L.FromDate, L.ToDate) + 1) * CASE WHEN L.Session = N'Full Day' THEN 1.0 ELSE 0.5 END AS DECIMAL(5,1)) AS Days,
           L.Reason, L.Status, L.SubstituteAttendantId, LTRIM(RTRIM(CONCAT(SS.FirstName, N' ', ISNULL(SS.LastName, N'')))) AS SubstituteName,
           COALESCE(ST.ContactNumber, SS.MobileNo) AS SubstituteContact,
           CASE WHEN Transport.AttRunBits(L.AttendantId) & Transport.SessionBits(L.Session) > 0 THEN CONCAT(R.RouteCode, N' · ', V.VehicleName, N' (', T.DutySession, N')') END AS RoutesAffected,
           CAST(CASE WHEN L.Status = N'Approved' AND L.ToDate >= @Today AND L.SubstituteAttendantId IS NULL
                      AND Transport.AttRunBits(L.AttendantId) & Transport.SessionBits(L.Session) > 0 THEN 1 ELSE 0 END AS BIT) AS NeedsSubstitute,
           U.DisplayName AS DecidedByName, L.DecidedDateTime, L.DecisionRemarks, L.CreatedDateTime, CU.DisplayName AS EnteredByName
    FROM Transport.AttendantLeave L
    INNER JOIN Transport.Attendant T ON T.AttendantId = L.AttendantId
    INNER JOIN Staff.BasicInfo S ON S.StaffId = T.StaffId
    LEFT JOIN Transport.Assignment A ON A.AssignmentId = T.AssignmentId
    LEFT JOIN Transport.Route R ON R.RouteId = A.RouteId
    LEFT JOIN Transport.Vehicle V ON V.VehicleId = A.VehicleId
    LEFT JOIN Staff.LeaveType LT ON LT.LeaveTypeId = L.LeaveTypeId
    LEFT JOIN Transport.Attendant ST ON ST.AttendantId = L.SubstituteAttendantId
    LEFT JOIN Staff.BasicInfo SS ON SS.StaffId = ST.StaffId
    LEFT JOIN HR.Users U ON U.UserId = L.DecidedUserId
    LEFT JOIN HR.Users CU ON CU.UserId = L.CreatedUserId
    WHERE (@AttendantId IS NULL OR L.AttendantId = @AttendantId) AND (@Status IS NULL OR L.Status = @Status)
      AND (@Year IS NULL OR YEAR(L.FromDate) = @Year OR YEAR(L.ToDate) = @Year) AND (@AttendantLeaveId IS NULL OR L.AttendantLeaveId = @AttendantLeaveId)
    ORDER BY CASE L.Status WHEN N'Pending' THEN 0 ELSE 1 END, L.FromDate DESC, L.AttendantLeaveId DESC;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Transport.FetchAttendantLeaveHistory', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchAttendantLeaveHistory AS SELECT 1'
GO
ALTER PROCEDURE [Transport].[FetchAttendantLeaveHistory] ( @Year SMALLINT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT T.AttendantId, LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N'')))) AS AttendantName, S.StaffCode AS EmployeeId, T.IsActive,
           LT.LeaveTypeId, ISNULL(LT.LeaveTypeName, N'Other') AS LeaveTypeName, LT.DaysPerYear,
           SUM(CASE WHEN L.Status = N'Approved' THEN (DATEDIFF(DAY, L.FromDate, L.ToDate) + 1) * CASE WHEN L.Session = N'Full Day' THEN 1.0 ELSE 0.5 END ELSE 0 END) AS DaysTaken,
           SUM(CASE WHEN L.Status = N'Pending' THEN (DATEDIFF(DAY, L.FromDate, L.ToDate) + 1) * CASE WHEN L.Session = N'Full Day' THEN 1.0 ELSE 0.5 END ELSE 0 END) AS DaysPending,
           SUM(CASE WHEN L.Status = N'Approved' THEN 1 ELSE 0 END) AS Approved, SUM(CASE WHEN L.Status = N'Rejected' THEN 1 ELSE 0 END) AS Rejected
    FROM Transport.AttendantLeave L
    INNER JOIN Transport.Attendant T ON T.AttendantId = L.AttendantId
    INNER JOIN Staff.BasicInfo S ON S.StaffId = T.StaffId
    LEFT JOIN Staff.LeaveType LT ON LT.LeaveTypeId = L.LeaveTypeId
    WHERE YEAR(L.FromDate) = @Year
    GROUP BY T.AttendantId, S.FirstName, S.LastName, S.StaffCode, T.IsActive, LT.LeaveTypeId, LT.LeaveTypeName, LT.DaysPerYear
    ORDER BY AttendantName, LeaveTypeName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Transport.FetchSubstituteAttendants', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchSubstituteAttendants AS SELECT 1'
GO
-- Every other active attendant for a leave, with Available and, when not, why. Free attendants (no run of their own) first.
ALTER PROCEDURE [Transport].[FetchSubstituteAttendants] ( @AttendantLeaveId INT )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @AttendantId INT, @From DATE, @To DATE, @Need INT;
    SELECT @AttendantId = AttendantId, @From = FromDate, @To = ToDate, @Need = Transport.AttRunBits(AttendantId) & Transport.SessionBits(Session)
    FROM Transport.AttendantLeave WHERE AttendantLeaveId = @AttendantLeaveId;
    IF @Need = 0 SET @Need = 3;
    SELECT X.AttendantId, X.AttendantName, X.ContactNumber, X.Gender, X.OwnRoutes,
           CAST(CASE WHEN X.Why IS NULL THEN 1 ELSE 0 END AS BIT) AS Available, X.Why
    FROM (
        SELECT T.AttendantId, LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N'')))) AS AttendantName, COALESCE(T.ContactNumber, S.MobileNo) AS ContactNumber, S.Gender,
               Transport.AttRunBits(T.AttendantId) AS OwnBits,
               CASE WHEN T.AssignmentId IS NULL THEN NULL ELSE (SELECT CONCAT(R.RouteCode, N' ', T.DutySession) FROM Transport.Assignment A INNER JOIN Transport.Route R ON R.RouteId = A.RouteId WHERE A.AssignmentId = T.AssignmentId) END AS OwnRoutes,
               CASE WHEN Transport.AttAwayBits(T.AttendantId, @From, @To, @AttendantLeaveId) & @Need > 0 THEN N'On leave on some of these days'
                    WHEN Transport.AttRunBits(T.AttendantId) & @Need > 0 THEN N'Rides own bus in the same session'
                    WHEN Transport.AttCoverBits(T.AttendantId, @From, @To, @AttendantLeaveId) & @Need > 0 THEN N'Already covering another attendant then'
               END AS Why
        FROM Transport.Attendant T INNER JOIN Staff.BasicInfo S ON S.StaffId = T.StaffId
        WHERE T.IsActive = 1 AND T.AttendantId <> @AttendantId
    ) X
    ORDER BY CASE WHEN X.Why IS NULL THEN 0 ELSE 1 END, X.OwnBits, X.AttendantName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Transport.MergeAttendantLeave', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.MergeAttendantLeave AS SELECT 1'
GO
ALTER PROCEDURE [Transport].[MergeAttendantLeave]
(
      @AttendantId INT, @LeaveTypeId TINYINT = NULL, @FromDate DATE, @ToDate DATE, @Session NVARCHAR(10) = N'Full Day', @Reason NVARCHAR(500)
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @AttendantLeaveId INT = NULL OUTPUT, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @Days DECIMAL(5,1), @Allowed DECIMAL(4,1), @Used DECIMAL(6,1), @TypeName NVARCHAR(50);
    SET @Reason = LTRIM(RTRIM(ISNULL(@Reason, N''))); SET @Session = ISNULL(NULLIF(@Session, N''), N'Full Day');
    IF NOT EXISTS (SELECT 1 FROM Transport.Attendant WHERE AttendantId = @AttendantId AND IsActive = 1) BEGIN SET @Result = N'Choose an active attendant.'; RETURN 1; END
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
    IF EXISTS (SELECT 1 FROM Transport.AttendantLeave WITH (UPDLOCK, HOLDLOCK) WHERE AttendantId = @AttendantId AND Status IN (N'Pending', N'Approved')
               AND FromDate <= @ToDate AND ToDate >= @FromDate AND Transport.SessionBits(Session) & Transport.SessionBits(@Session) > 0)
    BEGIN ROLLBACK; SET @Result = N'This attendant already has a pending or approved leave on some of these days.'; RETURN 1; END
    SELECT @Allowed = DaysPerYear, @TypeName = LeaveTypeName FROM Staff.LeaveType WHERE LeaveTypeId = @LeaveTypeId;
    IF ISNULL(@Allowed, 0) > 0
    BEGIN
        SELECT @Used = ISNULL(SUM((DATEDIFF(DAY, FromDate, ToDate) + 1) * CASE WHEN Session = N'Full Day' THEN 1.0 ELSE 0.5 END), 0)
        FROM Transport.AttendantLeave WHERE AttendantId = @AttendantId AND LeaveTypeId = @LeaveTypeId AND Status IN (N'Pending', N'Approved') AND YEAR(FromDate) = YEAR(@FromDate);
        IF @Used + @Days > @Allowed
        BEGIN ROLLBACK; SET @Result = CONCAT(@TypeName, N': ', FORMAT(@Allowed - @Used, N'0.#'), N' day(s) left this year (', FORMAT(@Allowed, N'0.#'), N' a year). Choose another leave type.'); RETURN 1; END
    END
    INSERT INTO Transport.AttendantLeave (AttendantId, LeaveTypeId, FromDate, ToDate, Session, Reason, CreatedUserId, LoginId)
    VALUES (@AttendantId, @LeaveTypeId, @FromDate, @ToDate, @Session, @Reason, @CreatedUserId, @LoginId);
    SET @AttendantLeaveId = SCOPE_IDENTITY();
    COMMIT;
    SET @Result = CONCAT(N'Leave request for ', FORMAT(@Days, N'0.#'), N' day(s) sent for approval.');
    RETURN 0;
END
GO

IF OBJECT_ID(N'Transport.MergeAttendantLeaveStatus', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.MergeAttendantLeaveStatus AS SELECT 1'
GO
-- Approve (with or without a substitute), Reject (reason needed), Substitute (set / change / clear), Cancel. Nobody decides on their own leave.
ALTER PROCEDURE [Transport].[MergeAttendantLeaveStatus]
(
      @AttendantLeaveId INT, @Action NVARCHAR(20), @Remarks NVARCHAR(500) = NULL, @SubstituteAttendantId INT = NULL, @ClearSubstitute BIT = 0
    , @ActingStaffId INT = NULL, @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @Status NVARCHAR(20), @AttendantId INT, @StaffId INT, @From DATE, @To DATE, @Session NVARCHAR(10), @Need INT, @Today DATE = CAST(GETDATE() AS DATE);
    SET @Remarks = NULLIF(LTRIM(RTRIM(@Remarks)), N'');
    BEGIN TRAN;
    SELECT @Status = L.Status, @AttendantId = L.AttendantId, @StaffId = T.StaffId, @From = L.FromDate, @To = L.ToDate, @Session = L.Session
    FROM Transport.AttendantLeave L WITH (UPDLOCK, HOLDLOCK) INNER JOIN Transport.Attendant T ON T.AttendantId = L.AttendantId WHERE L.AttendantLeaveId = @AttendantLeaveId;
    IF @Status IS NULL BEGIN ROLLBACK; SET @Result = N'Leave request not found.'; RETURN 1; END
    IF @Action NOT IN (N'Approve', N'Reject', N'Substitute', N'Cancel') BEGIN ROLLBACK; SET @Result = N'Unknown action.'; RETURN 1; END
    IF @ActingStaffId IS NOT NULL AND @ActingStaffId = @StaffId AND @Action <> N'Cancel' BEGIN ROLLBACK; SET @Result = N'You cannot decide on your own leave.'; RETURN 1; END

    IF @Action = N'Cancel'
    BEGIN
        IF @Status NOT IN (N'Pending', N'Approved') OR (@Status = N'Approved' AND @From <= @Today)
        BEGIN ROLLBACK; SET @Result = N'Only a pending leave, or an approved leave that has not started, can be cancelled.'; RETURN 1; END
        UPDATE Transport.AttendantLeave SET Status = N'Cancelled', SubstituteAttendantId = NULL, DecisionRemarks = COALESCE(@Remarks, DecisionRemarks),
               ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId WHERE AttendantLeaveId = @AttendantLeaveId;
        COMMIT; SET @Result = N'Leave cancelled.'; RETURN 0;
    END

    IF @Action IN (N'Approve', N'Reject') AND @Status <> N'Pending' BEGIN ROLLBACK; SET @Result = CONCAT(N'This request is already ', LOWER(@Status), N'.'); RETURN 1; END
    IF @Action = N'Substitute' AND @Status <> N'Approved' BEGIN ROLLBACK; SET @Result = N'A substitute can be set only for an approved leave.'; RETURN 1; END
    IF @Action = N'Substitute' AND @To < @Today BEGIN ROLLBACK; SET @Result = N'This leave is over; the substitute cannot be changed.'; RETURN 1; END
    IF @Action = N'Reject' AND @Remarks IS NULL BEGIN ROLLBACK; SET @Result = N'Give the reason for rejecting.'; RETURN 1; END
    IF @Action = N'Substitute' AND @SubstituteAttendantId IS NULL AND ISNULL(@ClearSubstitute, 0) = 0 BEGIN ROLLBACK; SET @Result = N'Choose the substitute attendant.'; RETURN 1; END

    SET @Need = Transport.AttRunBits(@AttendantId) & Transport.SessionBits(@Session);
    IF @Action = N'Approve' AND Transport.AttCoverBits(@AttendantId, @From, @To, @AttendantLeaveId) & Transport.SessionBits(@Session) > 0
    BEGIN ROLLBACK; SET @Result = N'This attendant is the substitute for another attendant''s leave in the same session on some of these days. Change that substitute first.'; RETURN 1; END

    IF @SubstituteAttendantId IS NOT NULL AND @Action <> N'Reject'
    BEGIN
        DECLARE @Check INT = CASE WHEN @Need = 0 THEN 3 ELSE @Need END;
        IF @SubstituteAttendantId = @AttendantId BEGIN ROLLBACK; SET @Result = N'The substitute must be another attendant.'; RETURN 1; END
        IF NOT EXISTS (SELECT 1 FROM Transport.Attendant WHERE AttendantId = @SubstituteAttendantId AND IsActive = 1) BEGIN ROLLBACK; SET @Result = N'The substitute must be an active attendant.'; RETURN 1; END
        IF Transport.AttAwayBits(@SubstituteAttendantId, @From, @To, @AttendantLeaveId) & @Check > 0 BEGIN ROLLBACK; SET @Result = N'The substitute is on leave on some of these days.'; RETURN 1; END
        IF Transport.AttRunBits(@SubstituteAttendantId) & @Check > 0 BEGIN ROLLBACK; SET @Result = N'The substitute rides their own bus in the same session.'; RETURN 1; END
        IF Transport.AttCoverBits(@SubstituteAttendantId, @From, @To, @AttendantLeaveId) & @Check > 0 BEGIN ROLLBACK; SET @Result = N'The substitute is already covering another attendant in the same session on some of these days.'; RETURN 1; END
    END

    UPDATE Transport.AttendantLeave SET
           Status = CASE @Action WHEN N'Approve' THEN N'Approved' WHEN N'Reject' THEN N'Rejected' ELSE Status END,
           SubstituteAttendantId = CASE WHEN @Action = N'Reject' OR ISNULL(@ClearSubstitute, 0) = 1 THEN NULL ELSE ISNULL(@SubstituteAttendantId, SubstituteAttendantId) END,
           DecidedUserId = CASE WHEN @Action = N'Substitute' THEN DecidedUserId ELSE @CreatedUserId END,
           DecidedDateTime = CASE WHEN @Action = N'Substitute' THEN DecidedDateTime ELSE GETDATE() END,
           DecisionRemarks = CASE WHEN @Action = N'Substitute' THEN DecisionRemarks ELSE @Remarks END,
           ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
    WHERE AttendantLeaveId = @AttendantLeaveId;
    COMMIT;
    SET @Result = CASE @Action
        WHEN N'Approve' THEN CASE WHEN @SubstituteAttendantId IS NOT NULL THEN N'Leave approved and the substitute attendant is set.'
                                  WHEN @Need > 0 THEN N'Leave approved. Set a substitute attendant: the bus has no one else.'
                                  ELSE N'Leave approved.' END
        WHEN N'Reject' THEN N'Leave rejected.'
        ELSE CASE WHEN ISNULL(@ClearSubstitute, 0) = 1 THEN N'Substitute removed.' ELSE N'Substitute attendant updated.' END END;
    RETURN 0;
END
GO

/*------------------------------------------------------------------------------------------ cover for a day */
IF OBJECT_ID(N'Transport.FetchAttendantCover', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchAttendantCover AS SELECT 1'
GO
-- Bus runs whose attendant is on approved leave on the date, with the substitute (NULL = no one).
ALTER PROCEDURE [Transport].[FetchAttendantCover] ( @OnDate DATE )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT A.AssignmentId, A.RouteId, R.RouteCode, R.RouteName, V.VehicleName, V.RegistrationNo, A.RouteType, L.AttendantLeaveId, L.Session AS LeaveSession,
           L.FromDate, L.ToDate, T.AttendantId, LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N'')))) AS AttendantName,
           L.SubstituteAttendantId, LTRIM(RTRIM(CONCAT(SS.FirstName, N' ', ISNULL(SS.LastName, N'')))) AS SubstituteName, COALESCE(ST.ContactNumber, SS.MobileNo) AS SubstituteContact,
           CASE Transport.SessionBits(L.Session) & Transport.AttRunBits(T.AttendantId) WHEN 3 THEN N'Morning & evening' WHEN 1 THEN N'Morning' ELSE N'Evening' END AS CoverSession
    FROM Transport.AttendantLeave L
    INNER JOIN Transport.Attendant T ON T.AttendantId = L.AttendantId
    INNER JOIN Transport.Assignment A ON A.AssignmentId = T.AssignmentId AND A.IsActive = 1
    INNER JOIN Transport.Route R ON R.RouteId = A.RouteId
    INNER JOIN Transport.Vehicle V ON V.VehicleId = A.VehicleId
    INNER JOIN Staff.BasicInfo S ON S.StaffId = T.StaffId
    LEFT JOIN Transport.Attendant ST ON ST.AttendantId = L.SubstituteAttendantId
    LEFT JOIN Staff.BasicInfo SS ON SS.StaffId = ST.StaffId
    WHERE L.Status = N'Approved' AND @OnDate BETWEEN L.FromDate AND L.ToDate AND Transport.SessionBits(L.Session) & Transport.AttRunBits(T.AttendantId) > 0
    ORDER BY CASE WHEN L.SubstituteAttendantId IS NULL THEN 0 ELSE 1 END, R.RouteCode;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Transport.FetchAttendantLeaveCounts', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchAttendantLeaveCounts AS SELECT 1'
GO
ALTER PROCEDURE [Transport].[FetchAttendantLeaveCounts]
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Today DATE = CAST(GETDATE() AS DATE);
    SELECT (SELECT COUNT(1) FROM Transport.AttendantLeave WHERE Status = N'Pending') AS Pending,
           (SELECT COUNT(DISTINCT AttendantId) FROM Transport.AttendantLeave WHERE Status = N'Approved' AND @Today BETWEEN FromDate AND ToDate) AS OnLeaveToday,
           (SELECT COUNT(1) FROM Transport.AttendantLeave WHERE Status = N'Approved' AND ToDate >= @Today AND SubstituteAttendantId IS NULL
              AND Transport.AttRunBits(AttendantId) & Transport.SessionBits(Session) > 0) AS NeedSubstitute,
           -- active bus runs with a session (morning / evening) that no active attendant rides
           (SELECT COUNT(1) FROM Transport.Assignment A
            OUTER APPLY (SELECT MAX(CASE WHEN Transport.SessionBits(T.DutySession) & 1 > 0 THEN 1 ELSE 0 END) | MAX(CASE WHEN Transport.SessionBits(T.DutySession) & 2 > 0 THEN 2 ELSE 0 END) AS Covered
                         FROM Transport.Attendant T WHERE T.AssignmentId = A.AssignmentId AND T.IsActive = 1) C
            WHERE A.IsActive = 1 AND (Transport.SessionBits(A.RouteType) & ~ISNULL(C.Covered, 0)) > 0) AS RunsWithoutAttendant;
    SET NOCOUNT OFF;
END
GO

/*------------------------------------------------------------------------------------------- crew of a day */
IF OBJECT_ID(N'Transport.FetchCrewToday', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchCrewToday AS SELECT 1'
GO
-- The attendant of each active bus run on a date: their own, or the substitute when they are on leave in that session.
-- One row per run and session (Morning / Evening). For the transport dashboard and the driver's My Trip.
ALTER PROCEDURE [Transport].[FetchCrewToday] ( @OnDate DATE )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT A.AssignmentId, Sx.Session, T.AttendantId, T.Role,
           LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N'')))) AS AttendantName, COALESCE(T.ContactNumber, S.MobileNo) AS AttendantContact, S.Gender,
           CAST(CASE WHEN L.AttendantLeaveId IS NULL THEN 0 ELSE 1 END AS BIT) AS OnLeave,
           LTRIM(RTRIM(CONCAT(SS.FirstName, N' ', ISNULL(SS.LastName, N'')))) AS SubstituteName, COALESCE(ST.ContactNumber, SS.MobileNo) AS SubstituteContact
    FROM Transport.Assignment A
    CROSS APPLY (SELECT N'Morning' AS Session, 1 AS Bit UNION ALL SELECT N'Evening', 2) Sx
    INNER JOIN Transport.Attendant T ON T.AssignmentId = A.AssignmentId AND T.IsActive = 1 AND Transport.SessionBits(T.DutySession) & Sx.Bit > 0
    INNER JOIN Staff.BasicInfo S ON S.StaffId = T.StaffId
    OUTER APPLY (SELECT TOP 1 X.AttendantLeaveId, X.SubstituteAttendantId FROM Transport.AttendantLeave X
                 WHERE X.AttendantId = T.AttendantId AND X.Status = N'Approved' AND @OnDate BETWEEN X.FromDate AND X.ToDate AND Transport.SessionBits(X.Session) & Sx.Bit > 0) L
    LEFT JOIN Transport.Attendant ST ON ST.AttendantId = L.SubstituteAttendantId
    LEFT JOIN Staff.BasicInfo SS ON SS.StaffId = ST.StaffId
    WHERE A.IsActive = 1 AND Transport.SessionBits(A.RouteType) & Sx.Bit > 0
    ORDER BY A.AssignmentId, Sx.Bit;
    SET NOCOUNT OFF;
END
GO
