/*=========================================================================================================
  Hostel Management, phase 2: shifts, wardens and hostel staff, their attendance, warden leave (applied by the warden,
  approved or rejected only by the Hostel Admin screen), a substitute warden for the leave days, and the daily duty roster.
  Wardens and hostel staff are people from Staff Details (Staff.BasicInfo): name, employee ID and phone are not typed twice.
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

/*---------------------------------------------------------------------------------------------------- tables */
IF OBJECT_ID(N'[Hostel].[Shift]', N'U') IS NULL
    CREATE TABLE [Hostel].[Shift]
    (
        ShiftId             TINYINT         NOT NULL   IDENTITY(1,1),
        ShiftName           NVARCHAR(30)    NOT NULL,      -- Morning / Evening / Night
        StartTime           TIME(0)         NOT NULL,
        EndTime             TIME(0)         NOT NULL,      -- earlier than StartTime = the shift ends the next morning
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NULL,          -- NULL for the three shifts made at set-up
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL   DEFAULT 0,
        CONSTRAINT  PK__HostelShift         PRIMARY KEY (ShiftId),
        CONSTRAINT  UK__HostelShift__Name   UNIQUE (ShiftName)
    )
GO
IF NOT EXISTS (SELECT 1 FROM Hostel.Shift)
    INSERT INTO Hostel.Shift (ShiftName, StartTime, EndTime) VALUES (N'Morning', '06:00', '14:00'), (N'Evening', '14:00', '22:00'), (N'Night', '22:00', '06:00');
GO
IF OBJECT_ID(N'[Hostel].[Warden]', N'U') IS NULL
    CREATE TABLE [Hostel].[Warden]
    (
        WardenId            INT             NOT NULL   IDENTITY(1,1),
        StaffId             INT             NOT NULL,
        StaffRole           NVARCHAR(20)    NOT NULL   DEFAULT N'Warden',   -- Warden / Assistant Warden / Hostel Staff
        HostelId            SMALLINT        NOT NULL,
        BlockFloor          NVARCHAR(50)    NULL,
        ShiftId             TINYINT         NOT NULL,
        ContactNumber       VARCHAR(15)     NULL,          -- empty = the mobile number in Staff Details
        ExperienceYears     DECIMAL(4,1)    NULL,
        Remarks             NVARCHAR(500)   NULL,
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__HostelWarden            PRIMARY KEY (WardenId),
        CONSTRAINT  UK__HostelWarden__Staff     UNIQUE (StaffId),
        CONSTRAINT  CK__HostelWarden__Role      CHECK (StaffRole IN (N'Warden', N'Assistant Warden', N'Hostel Staff')),
        CONSTRAINT  FK__HostelWarden__Staff     FOREIGN KEY (StaffId) REFERENCES Staff.BasicInfo(StaffId),
        CONSTRAINT  FK__HostelWarden__Hostel    FOREIGN KEY (HostelId) REFERENCES Hostel.HostelMaster(HostelId),
        CONSTRAINT  FK__HostelWarden__Shift     FOREIGN KEY (ShiftId) REFERENCES Hostel.Shift(ShiftId),
        CONSTRAINT  FK__HostelWarden__CreatedUser FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId)
    )
GO
IF OBJECT_ID(N'[Hostel].[StaffAttendance]', N'U') IS NULL
    CREATE TABLE [Hostel].[StaffAttendance]
    (
        HostelStaffAttendanceId INT         NOT NULL   IDENTITY(1,1),
        WardenId            INT             NOT NULL,
        AttendanceDate      DATE            NOT NULL,
        Status              NVARCHAR(20)    NOT NULL,      -- Present / Half Day / Absent / Leave / On Duty
        CheckInTime         TIME(0)         NULL,
        CheckOutTime        TIME(0)         NULL,
        Remarks             NVARCHAR(300)   NULL,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__HostelStaffAttendance           PRIMARY KEY (HostelStaffAttendanceId),
        CONSTRAINT  UK__HostelStaffAttendance__Day      UNIQUE (WardenId, AttendanceDate),
        CONSTRAINT  CK__HostelStaffAttendance__Status   CHECK (Status IN (N'Present', N'Half Day', N'Absent', N'Leave', N'On Duty')),
        CONSTRAINT  FK__HostelStaffAttendance__Warden   FOREIGN KEY (WardenId) REFERENCES Hostel.Warden(WardenId)
    )
GO
IF OBJECT_ID(N'[Hostel].[WardenLeave]', N'U') IS NULL
    CREATE TABLE [Hostel].[WardenLeave]
    (
        WardenLeaveId       INT             NOT NULL   IDENTITY(1,1),
        WardenId            INT             NOT NULL,
        FromDate            DATE            NOT NULL,
        ToDate              DATE            NOT NULL,
        Reason              NVARCHAR(500)   NOT NULL,
        Status              NVARCHAR(20)    NOT NULL   DEFAULT N'Pending',   -- Pending / Approved / Rejected / Cancelled
        SubstituteWardenId  INT             NULL,
        DecidedUserId       SMALLINT        NULL,
        DecidedDateTime     DATETIME        NULL,
        DecisionRemarks     NVARCHAR(500)   NULL,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__HostelWardenLeave               PRIMARY KEY (WardenLeaveId),
        CONSTRAINT  CK__HostelWardenLeave__Status       CHECK (Status IN (N'Pending', N'Approved', N'Rejected', N'Cancelled')),
        CONSTRAINT  CK__HostelWardenLeave__Dates        CHECK (ToDate >= FromDate),
        CONSTRAINT  CK__HostelWardenLeave__NotSelf      CHECK (SubstituteWardenId IS NULL OR SubstituteWardenId <> WardenId),
        CONSTRAINT  FK__HostelWardenLeave__Warden      FOREIGN KEY (WardenId) REFERENCES Hostel.Warden(WardenId),
        CONSTRAINT  FK__HostelWardenLeave__Substitute  FOREIGN KEY (SubstituteWardenId) REFERENCES Hostel.Warden(WardenId),
        CONSTRAINT  FK__HostelWardenLeave__DecidedUser FOREIGN KEY (DecidedUserId) REFERENCES HR.Users(UserId)
    )
GO
IF OBJECT_ID(N'[Hostel].[DutyRoster]', N'U') IS NULL
    CREATE TABLE [Hostel].[DutyRoster]
    (
        DutyId              INT             NOT NULL   IDENTITY(1,1),
        DutyDate            DATE            NOT NULL,
        HostelId            SMALLINT        NOT NULL,
        ShiftId             TINYINT         NOT NULL,
        WardenId            INT             NOT NULL,
        BlockFloor          NVARCHAR(50)    NULL,
        DutyNotes           NVARCHAR(300)   NULL,           -- e.g. "night round 11 pm, study hour"
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__HostelDutyRoster                PRIMARY KEY (DutyId),
        CONSTRAINT  UK__HostelDutyRoster__WardenShift   UNIQUE (DutyDate, ShiftId, WardenId),
        CONSTRAINT  FK__HostelDutyRoster__Hostel        FOREIGN KEY (HostelId) REFERENCES Hostel.HostelMaster(HostelId),
        CONSTRAINT  FK__HostelDutyRoster__Shift         FOREIGN KEY (ShiftId) REFERENCES Hostel.Shift(ShiftId),
        CONSTRAINT  FK__HostelDutyRoster__Warden        FOREIGN KEY (WardenId) REFERENCES Hostel.Warden(WardenId)
    )
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX__HostelWardenLeave__Warden')
    CREATE INDEX IX__HostelWardenLeave__Warden ON Hostel.WardenLeave (WardenId, Status, FromDate, ToDate);
GO

/*----------------------------------------------------------------------------------------------- shifts */
IF OBJECT_ID(N'Hostel.FetchShift', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.FetchShift AS SELECT 1'
GO
-- EXEC Hostel.FetchShift @ActiveOnly = 0
ALTER PROCEDURE [Hostel].[FetchShift] ( @ActiveOnly BIT = 1 )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT S.ShiftId, S.ShiftName, S.StartTime, S.EndTime,
           -- 12-hour times (6:00 AM - 2:00 PM), as on every screen
           CONCAT(S.ShiftName, N' (', FORMAT(CAST(S.StartTime AS DATETIME), N'h:mm tt', N'en-US'), N' - ', FORMAT(CAST(S.EndTime AS DATETIME), N'h:mm tt', N'en-US'), N')') AS ShiftDisplayName,
           CAST(CASE WHEN S.EndTime <= S.StartTime THEN 1 ELSE 0 END AS BIT) AS Overnight,
           (SELECT COUNT(1) FROM Hostel.Warden W WHERE W.ShiftId = S.ShiftId AND W.IsActive = 1) AS Wardens,
           S.IsActive, S.ModifiedDateTime
    FROM Hostel.Shift S
    WHERE (@ActiveOnly = 0 OR S.IsActive = 1)
    ORDER BY S.StartTime;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Hostel.MergeShift', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.MergeShift AS SELECT 1'
GO
ALTER PROCEDURE [Hostel].[MergeShift]
(
      @EditId INT = 0, @ShiftName NVARCHAR(30), @StartTime TIME(0), @EndTime TIME(0), @IsActive BIT = 1
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @ShiftName = LTRIM(RTRIM(ISNULL(@ShiftName, N'')));
    IF @ShiftName = N'' BEGIN SET @Result = N'Shift name is required.'; RETURN 1; END
    IF @StartTime IS NULL OR @EndTime IS NULL BEGIN SET @Result = N'Enter the start and end times.'; RETURN 1; END
    IF @StartTime = @EndTime BEGIN SET @Result = N'The start and end times cannot be the same.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM Hostel.Shift WHERE ShiftName = @ShiftName AND ShiftId <> @EditId) BEGIN SET @Result = N'This shift already exists.'; RETURN 1; END
    IF @EditId <> 0 AND ISNULL(@IsActive, 1) = 0 AND EXISTS (SELECT 1 FROM Hostel.Warden WHERE ShiftId = @EditId AND IsActive = 1)
    BEGIN SET @Result = N'Active wardens / staff work this shift. Move them to another shift first.'; RETURN 1; END
    IF @EditId = 0
    BEGIN
        INSERT INTO Hostel.Shift (ShiftName, StartTime, EndTime, IsActive, CreatedUserId, LoginId) VALUES (@ShiftName, @StartTime, @EndTime, ISNULL(@IsActive, 1), @CreatedUserId, @LoginId);
        SET @Result = N'Shift saved successfully.';
    END
    ELSE
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM Hostel.Shift WHERE ShiftId = @EditId) BEGIN SET @Result = N'Shift not found.'; RETURN 1; END
        UPDATE Hostel.Shift SET ShiftName = @ShiftName, StartTime = @StartTime, EndTime = @EndTime, IsActive = ISNULL(@IsActive, 1),
               ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE ShiftId = @EditId;
        SET @Result = N'Shift updated successfully.';
    END
    RETURN 0;
END
GO

/*------------------------------------------------------------------------------------- wardens and staff */
IF OBJECT_ID(N'Hostel.FetchWarden', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.FetchWarden AS SELECT 1'
GO
-- Wardens and hostel staff. OnLeaveToday = an approved leave covers today; SubstituteToday = who stands in.
-- EXEC Hostel.FetchWarden @ActiveOnly = 0
ALTER PROCEDURE [Hostel].[FetchWarden] ( @ActiveOnly BIT = 1, @HostelId SMALLINT = NULL, @StaffId INT = NULL, @WardensOnly BIT = 0 )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Today DATE = CAST(GETDATE() AS DATE);
    SELECT W.WardenId, W.StaffId, S.StaffCode AS EmployeeId, LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N'')))) AS WardenName,
           CONCAT(LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N'')))), N' - ', W.StaffRole, N' (', H.HostelName, N')') AS WardenDisplayName,
           S.Designation, W.StaffRole, W.HostelId, H.HostelName, W.BlockFloor, W.ShiftId, SH.ShiftName,
           COALESCE(W.ContactNumber, S.MobileNo) AS ContactNumber, W.ContactNumber AS OwnContactNumber, W.ExperienceYears, W.Remarks,
           CAST(CASE WHEN L.WardenLeaveId IS NULL THEN 0 ELSE 1 END AS BIT) AS OnLeaveToday, L.SubstituteName AS SubstituteToday,
           W.IsActive, W.ModifiedDateTime
    FROM Hostel.Warden W
    INNER JOIN Staff.BasicInfo S ON S.StaffId = W.StaffId
    INNER JOIN Hostel.HostelMaster H ON H.HostelId = W.HostelId
    INNER JOIN Hostel.Shift SH ON SH.ShiftId = W.ShiftId
    OUTER APPLY (SELECT TOP 1 WL.WardenLeaveId, LTRIM(RTRIM(CONCAT(SS.FirstName, N' ', ISNULL(SS.LastName, N'')))) AS SubstituteName
                 FROM Hostel.WardenLeave WL
                 LEFT JOIN Hostel.Warden SW ON SW.WardenId = WL.SubstituteWardenId
                 LEFT JOIN Staff.BasicInfo SS ON SS.StaffId = SW.StaffId
                 WHERE WL.WardenId = W.WardenId AND WL.Status = N'Approved' AND @Today BETWEEN WL.FromDate AND WL.ToDate) L
    WHERE (@ActiveOnly = 0 OR W.IsActive = 1) AND (@HostelId IS NULL OR W.HostelId = @HostelId) AND (@StaffId IS NULL OR W.StaffId = @StaffId)
      AND (@WardensOnly = 0 OR W.StaffRole IN (N'Warden', N'Assistant Warden'))
    ORDER BY H.HostelName, CASE W.StaffRole WHEN N'Warden' THEN 0 WHEN N'Assistant Warden' THEN 1 ELSE 2 END, WardenName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Hostel.MergeWarden', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.MergeWarden AS SELECT 1'
GO
ALTER PROCEDURE [Hostel].[MergeWarden]
(
      @EditId INT = 0, @StaffId INT, @StaffRole NVARCHAR(20) = N'Warden', @HostelId SMALLINT, @BlockFloor NVARCHAR(50) = NULL, @ShiftId TINYINT
    , @ContactNumber VARCHAR(15) = NULL, @ExperienceYears DECIMAL(4,1) = NULL, @Remarks NVARCHAR(500) = NULL, @IsActive BIT = 1
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @ContactNumber = NULLIF(REPLACE(REPLACE(LTRIM(RTRIM(@ContactNumber)), ' ', ''), '-', ''), '');
    IF ISNULL(@StaffRole, N'') NOT IN (N'Warden', N'Assistant Warden', N'Hostel Staff') BEGIN SET @Result = N'Role must be Warden, Assistant Warden or Hostel Staff.'; RETURN 1; END
    IF NOT EXISTS (SELECT 1 FROM Staff.BasicInfo WHERE StaffId = @StaffId AND IsActive = 1) BEGIN SET @Result = N'Choose an active staff member (Staff Details).'; RETURN 1; END
    IF NOT EXISTS (SELECT 1 FROM Hostel.HostelMaster WHERE HostelId = @HostelId AND IsActive = 1) BEGIN SET @Result = N'Choose an active hostel.'; RETURN 1; END
    IF NOT EXISTS (SELECT 1 FROM Hostel.Shift WHERE ShiftId = @ShiftId AND IsActive = 1) BEGIN SET @Result = N'Choose an active shift.'; RETURN 1; END
    IF @ContactNumber IS NOT NULL AND (@ContactNumber LIKE '%[^0-9+]%' OR LEN(@ContactNumber) NOT BETWEEN 10 AND 15)
    BEGIN SET @Result = N'Contact number: 10 to 15 digits.'; RETURN 1; END
    IF @ExperienceYears IS NOT NULL AND (@ExperienceYears < 0 OR @ExperienceYears > 60) BEGIN SET @Result = N'Work experience must be between 0 and 60 years.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM Hostel.Warden WHERE StaffId = @StaffId AND WardenId <> @EditId)
    BEGIN SET @Result = N'This staff member is already in the hostel staff list. Edit that record instead.'; RETURN 1; END

    IF @EditId = 0
    BEGIN
        INSERT INTO Hostel.Warden (StaffId, StaffRole, HostelId, BlockFloor, ShiftId, ContactNumber, ExperienceYears, Remarks, IsActive, CreatedUserId, LoginId)
        VALUES (@StaffId, @StaffRole, @HostelId, NULLIF(LTRIM(RTRIM(@BlockFloor)), N''), @ShiftId, @ContactNumber, @ExperienceYears, NULLIF(LTRIM(RTRIM(@Remarks)), N''),
                ISNULL(@IsActive, 1), @CreatedUserId, @LoginId);
        SET @Result = N'Saved successfully.';
    END
    ELSE
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM Hostel.Warden WHERE WardenId = @EditId) BEGIN SET @Result = N'Record not found.'; RETURN 1; END
        IF ISNULL(@IsActive, 1) = 0 AND EXISTS (SELECT 1 FROM Hostel.WardenLeave WHERE SubstituteWardenId = @EditId AND Status = N'Approved' AND ToDate >= CAST(GETDATE() AS DATE))
        BEGIN SET @Result = N'This person is the substitute for an approved leave. Choose another substitute first.'; RETURN 1; END
        UPDATE Hostel.Warden SET StaffId = @StaffId, StaffRole = @StaffRole, HostelId = @HostelId, BlockFloor = NULLIF(LTRIM(RTRIM(@BlockFloor)), N''), ShiftId = @ShiftId,
               ContactNumber = @ContactNumber, ExperienceYears = @ExperienceYears, Remarks = NULLIF(LTRIM(RTRIM(@Remarks)), N''), IsActive = ISNULL(@IsActive, 1),
               ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE WardenId = @EditId;
        SET @Result = N'Updated successfully.';
    END
    RETURN 0;
END
GO

/*------------------------------------------------------------------------------------------- attendance */
IF OBJECT_ID(N'Hostel.FetchStaffAttendance', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.FetchStaffAttendance AS SELECT 1'
GO
-- The register for a date: every active warden / hostel staff with the saved entry, and whether an approved leave covers the day.
-- EXEC Hostel.FetchStaffAttendance @AttendanceDate = '2026-11-27'
ALTER PROCEDURE [Hostel].[FetchStaffAttendance] ( @AttendanceDate DATE, @HostelId SMALLINT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT W.WardenId, W.StaffCode AS EmployeeId, W.WardenName, W.StaffRole, W.HostelId, W.HostelName, W.ShiftId, W.ShiftName, W.ShiftStart, W.ShiftEnd, W.Overnight,
           A.Status, CONVERT(CHAR(5), A.CheckInTime, 108) AS CheckInTime, CONVERT(CHAR(5), A.CheckOutTime, 108) AS CheckOutTime, A.Remarks,
           CAST(CASE WHEN L.WardenLeaveId IS NULL THEN 0 ELSE 1 END AS BIT) AS OnApprovedLeave
    FROM (SELECT W.WardenId, W.StaffRole, W.HostelId, H.HostelName, W.ShiftId, SH.ShiftName, S.StaffCode,
                 CONVERT(CHAR(5), SH.StartTime, 108) AS ShiftStart, CONVERT(CHAR(5), SH.EndTime, 108) AS ShiftEnd,
                 CAST(CASE WHEN SH.EndTime <= SH.StartTime THEN 1 ELSE 0 END AS BIT) AS Overnight,
                 LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N'')))) AS WardenName
          FROM Hostel.Warden W
          INNER JOIN Staff.BasicInfo S ON S.StaffId = W.StaffId
          INNER JOIN Hostel.HostelMaster H ON H.HostelId = W.HostelId
          INNER JOIN Hostel.Shift SH ON SH.ShiftId = W.ShiftId
          WHERE W.IsActive = 1 AND (@HostelId IS NULL OR W.HostelId = @HostelId)) W
    LEFT JOIN Hostel.StaffAttendance A ON A.WardenId = W.WardenId AND A.AttendanceDate = @AttendanceDate
    OUTER APPLY (SELECT TOP 1 WardenLeaveId FROM Hostel.WardenLeave L WHERE L.WardenId = W.WardenId AND L.Status = N'Approved' AND @AttendanceDate BETWEEN L.FromDate AND L.ToDate) L
    ORDER BY W.HostelName, W.WardenName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Hostel.FetchStaffAttendanceSummary', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.FetchStaffAttendanceSummary AS SELECT 1'
GO
-- Days per status for each warden / hostel staff between two dates (the month view).
ALTER PROCEDURE [Hostel].[FetchStaffAttendanceSummary] ( @FromDate DATE, @ToDate DATE )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT W.WardenId, S.StaffCode AS EmployeeId, LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N'')))) AS WardenName, W.StaffRole, H.HostelName,
           SUM(CASE WHEN A.Status = N'Present' THEN 1 ELSE 0 END) AS Present, SUM(CASE WHEN A.Status = N'Half Day' THEN 1 ELSE 0 END) AS HalfDay,
           SUM(CASE WHEN A.Status = N'Absent' THEN 1 ELSE 0 END) AS Absent, SUM(CASE WHEN A.Status = N'Leave' THEN 1 ELSE 0 END) AS Leave,
           SUM(CASE WHEN A.Status = N'On Duty' THEN 1 ELSE 0 END) AS OnDuty, COUNT(A.HostelStaffAttendanceId) AS MarkedDays
    FROM Hostel.Warden W
    INNER JOIN Staff.BasicInfo S ON S.StaffId = W.StaffId
    INNER JOIN Hostel.HostelMaster H ON H.HostelId = W.HostelId
    LEFT JOIN Hostel.StaffAttendance A ON A.WardenId = W.WardenId AND A.AttendanceDate BETWEEN @FromDate AND @ToDate
    WHERE W.IsActive = 1 OR A.HostelStaffAttendanceId IS NOT NULL
    GROUP BY W.WardenId, S.StaffCode, S.FirstName, S.LastName, W.StaffRole, H.HostelName
    ORDER BY H.HostelName, WardenName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Hostel.MergeStaffAttendance', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.MergeStaffAttendance AS SELECT 1'
GO
-- Saves the register for a date. JSON: [{ "WardenId": 1, "Status": "Present", "CheckInTime": "06:02", "CheckOutTime": "14:05", "Remarks": "" }]
ALTER PROCEDURE [Hostel].[MergeStaffAttendance]
(
      @AttendanceDate DATE, @AttendanceJson NVARCHAR(MAX), @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    IF @AttendanceDate IS NULL OR @AttendanceDate > CAST(GETDATE() AS DATE) BEGIN SET @Result = N'Attendance cannot be entered for a future date.'; RETURN 1; END
    IF @AttendanceDate < DATEADD(DAY, -60, CAST(GETDATE() AS DATE)) BEGIN SET @Result = N'Attendance older than 60 days cannot be changed.'; RETURN 1; END
    IF ISJSON(@AttendanceJson) <> 1 BEGIN SET @Result = N'Attendance list is not valid.'; RETURN 1; END
    DECLARE @Rows TABLE (WardenId INT PRIMARY KEY, CheckIn TIME(0), CheckOut TIME(0), Status NVARCHAR(20), Remarks NVARCHAR(300), BadTime BIT);
    INSERT INTO @Rows
    SELECT WardenId, TRY_CAST(NULLIF(CheckInTime, '') AS TIME(0)), TRY_CAST(NULLIF(CheckOutTime, '') AS TIME(0)), ISNULL(NULLIF(Status, ''), N'Present'),
           NULLIF(LTRIM(RTRIM(Remarks)), ''),
           CASE WHEN (NULLIF(CheckInTime, '') IS NOT NULL AND TRY_CAST(CheckInTime AS TIME(0)) IS NULL) OR (NULLIF(CheckOutTime, '') IS NOT NULL AND TRY_CAST(CheckOutTime AS TIME(0)) IS NULL) THEN 1 ELSE 0 END
    FROM OPENJSON(@AttendanceJson) WITH (WardenId INT '$.WardenId', CheckInTime NVARCHAR(8) '$.CheckInTime', CheckOutTime NVARCHAR(8) '$.CheckOutTime',
                                         Status NVARCHAR(20) '$.Status', Remarks NVARCHAR(300) '$.Remarks');
    IF NOT EXISTS (SELECT 1 FROM @Rows) BEGIN SET @Result = N'Nothing to save.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM @Rows WHERE Status NOT IN (N'Present', N'Half Day', N'Absent', N'Leave', N'On Duty')) BEGIN SET @Result = N'Status must be Present, Half Day, Absent, Leave or On Duty.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM @Rows WHERE BadTime = 1) BEGIN SET @Result = N'Times must be like 06:30.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM @Rows WHERE Status IN (N'Present', N'Half Day') AND CheckIn IS NULL) BEGIN SET @Result = N'Enter the check-in time for everyone marked present.'; RETURN 1; END
    -- a check-out before the check-in is only possible for a shift that ends the next morning
    IF EXISTS (SELECT 1 FROM @Rows R INNER JOIN Hostel.Warden W ON W.WardenId = R.WardenId INNER JOIN Hostel.Shift S ON S.ShiftId = W.ShiftId
               WHERE R.CheckIn IS NOT NULL AND R.CheckOut IS NOT NULL AND R.CheckOut < R.CheckIn AND S.EndTime > S.StartTime)
    BEGIN SET @Result = N'Check-out time cannot be before check-in time (only night shifts end the next morning).'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM @Rows R WHERE NOT EXISTS (SELECT 1 FROM Hostel.Warden W WHERE W.WardenId = R.WardenId)) BEGIN SET @Result = N'Some people were not found in the hostel staff list.'; RETURN 1; END

    SET XACT_ABORT ON;
    BEGIN TRAN;
    UPDATE A SET Status = R.Status,
                 CheckInTime = CASE WHEN R.Status IN (N'Absent', N'Leave') THEN NULL ELSE R.CheckIn END,
                 CheckOutTime = CASE WHEN R.Status IN (N'Absent', N'Leave') THEN NULL ELSE R.CheckOut END,
                 Remarks = R.Remarks, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
    FROM Hostel.StaffAttendance A WITH (UPDLOCK, HOLDLOCK) INNER JOIN @Rows R ON R.WardenId = A.WardenId
    WHERE A.AttendanceDate = @AttendanceDate;
    INSERT INTO Hostel.StaffAttendance (WardenId, AttendanceDate, Status, CheckInTime, CheckOutTime, Remarks, CreatedUserId, LoginId)
    SELECT R.WardenId, @AttendanceDate, R.Status, CASE WHEN R.Status IN (N'Absent', N'Leave') THEN NULL ELSE R.CheckIn END,
           CASE WHEN R.Status IN (N'Absent', N'Leave') THEN NULL ELSE R.CheckOut END, R.Remarks, @CreatedUserId, @LoginId
    FROM @Rows R WHERE NOT EXISTS (SELECT 1 FROM Hostel.StaffAttendance A WHERE A.WardenId = R.WardenId AND A.AttendanceDate = @AttendanceDate);
    COMMIT;
    SET @Result = CONCAT(N'Attendance saved for ', (SELECT COUNT(1) FROM @Rows), N' people.');
    RETURN 0;
END
GO

/*---------------------------------------------------------------------------------------------- leave */
IF OBJECT_ID(N'Hostel.FetchWardenLeave', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.FetchWardenLeave AS SELECT 1'
GO
-- Leave requests with the warden, days, decision and substitute. @WardenId = one person's own requests.
-- EXEC Hostel.FetchWardenLeave @Status = N'Pending'
ALTER PROCEDURE [Hostel].[FetchWardenLeave] ( @WardenId INT = NULL, @Status NVARCHAR(20) = NULL, @WardenLeaveId INT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT L.WardenLeaveId, L.WardenId, S.StaffCode AS EmployeeId, LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N'')))) AS WardenName,
           W.StaffRole, W.HostelId, H.HostelName, SH.ShiftName, L.FromDate, L.ToDate, DATEDIFF(DAY, L.FromDate, L.ToDate) + 1 AS Days, L.Reason, L.Status,
           L.SubstituteWardenId, LTRIM(RTRIM(CONCAT(SS.FirstName, N' ', ISNULL(SS.LastName, N'')))) AS SubstituteName,
           U.DisplayName AS DecidedByName, L.DecidedDateTime, L.DecisionRemarks, L.CreatedDateTime
    FROM Hostel.WardenLeave L
    INNER JOIN Hostel.Warden W ON W.WardenId = L.WardenId
    INNER JOIN Staff.BasicInfo S ON S.StaffId = W.StaffId
    INNER JOIN Hostel.HostelMaster H ON H.HostelId = W.HostelId
    INNER JOIN Hostel.Shift SH ON SH.ShiftId = W.ShiftId
    LEFT JOIN Hostel.Warden SW ON SW.WardenId = L.SubstituteWardenId
    LEFT JOIN Staff.BasicInfo SS ON SS.StaffId = SW.StaffId
    LEFT JOIN HR.Users U ON U.UserId = L.DecidedUserId
    WHERE (@WardenId IS NULL OR L.WardenId = @WardenId) AND (@Status IS NULL OR L.Status = @Status) AND (@WardenLeaveId IS NULL OR L.WardenLeaveId = @WardenLeaveId)
    ORDER BY CASE L.Status WHEN N'Pending' THEN 0 ELSE 1 END, L.FromDate DESC, L.WardenLeaveId DESC;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Hostel.FetchSubstituteCandidates', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.FetchSubstituteCandidates AS SELECT 1'
GO
-- Active wardens / assistant wardens who could stand in for a leave: not the person on leave, and not on approved
-- leave themselves on any of those days. Same hostel first.
ALTER PROCEDURE [Hostel].[FetchSubstituteCandidates] ( @WardenLeaveId INT )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @WardenId INT, @HostelId SMALLINT, @From DATE, @To DATE;
    SELECT @WardenId = L.WardenId, @HostelId = W.HostelId, @From = L.FromDate, @To = L.ToDate
    FROM Hostel.WardenLeave L INNER JOIN Hostel.Warden W ON W.WardenId = L.WardenId WHERE L.WardenLeaveId = @WardenLeaveId;
    SELECT W.WardenId, CONCAT(LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N'')))), N' - ', W.StaffRole, N' (', H.HostelName, N', ', SH.ShiftName, N')') AS WardenDisplayName,
           CAST(CASE WHEN W.HostelId = @HostelId THEN 1 ELSE 0 END AS BIT) AS SameHostel
    FROM Hostel.Warden W
    INNER JOIN Staff.BasicInfo S ON S.StaffId = W.StaffId
    INNER JOIN Hostel.HostelMaster H ON H.HostelId = W.HostelId
    INNER JOIN Hostel.Shift SH ON SH.ShiftId = W.ShiftId
    WHERE W.IsActive = 1 AND W.WardenId <> @WardenId AND W.StaffRole IN (N'Warden', N'Assistant Warden')
      AND NOT EXISTS (SELECT 1 FROM Hostel.WardenLeave X WHERE X.WardenId = W.WardenId AND X.Status = N'Approved' AND X.FromDate <= @To AND X.ToDate >= @From)
    ORDER BY CASE WHEN W.HostelId = @HostelId THEN 0 ELSE 1 END, S.FirstName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Hostel.MergeWardenLeave', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.MergeWardenLeave AS SELECT 1'
GO
-- A warden (or hostel staff) applies for leave. It waits for the Hostel Admin.
ALTER PROCEDURE [Hostel].[MergeWardenLeave]
(
      @WardenId INT, @FromDate DATE, @ToDate DATE, @Reason NVARCHAR(500), @CreatedUserId SMALLINT, @LoginId BIGINT = 0
    , @WardenLeaveId INT = NULL OUTPUT, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    SET @Reason = LTRIM(RTRIM(ISNULL(@Reason, N'')));
    IF NOT EXISTS (SELECT 1 FROM Hostel.Warden WHERE WardenId = @WardenId AND IsActive = 1) BEGIN SET @Result = N'You are not in the active hostel staff list.'; RETURN 1; END
    IF @FromDate IS NULL OR @ToDate IS NULL BEGIN SET @Result = N'Enter the from and to dates.'; RETURN 1; END
    IF @ToDate < @FromDate BEGIN SET @Result = N'The to date must be on or after the from date.'; RETURN 1; END
    IF @FromDate < DATEADD(DAY, -7, CAST(GETDATE() AS DATE)) BEGIN SET @Result = N'Leave can be applied at most 7 days after it started.'; RETURN 1; END
    IF DATEDIFF(DAY, @FromDate, @ToDate) + 1 > 60 BEGIN SET @Result = N'One request can be at most 60 days.'; RETURN 1; END
    IF LEN(@Reason) < 3 BEGIN SET @Result = N'Enter the reason.'; RETURN 1; END
    BEGIN TRAN;
    IF EXISTS (SELECT 1 FROM Hostel.WardenLeave WITH (UPDLOCK, HOLDLOCK) WHERE WardenId = @WardenId AND Status IN (N'Pending', N'Approved') AND FromDate <= @ToDate AND ToDate >= @FromDate)
    BEGIN ROLLBACK; SET @Result = N'You already have a pending or approved leave on some of these days.'; RETURN 1; END
    INSERT INTO Hostel.WardenLeave (WardenId, FromDate, ToDate, Reason, CreatedUserId, LoginId) VALUES (@WardenId, @FromDate, @ToDate, @Reason, @CreatedUserId, @LoginId);
    SET @WardenLeaveId = SCOPE_IDENTITY();
    COMMIT;
    SET @Result = N'Leave request sent to the Hostel Admin.';
    RETURN 0;
END
GO

IF OBJECT_ID(N'Hostel.MergeWardenLeaveStatus', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.MergeWardenLeaveStatus AS SELECT 1'
GO
-- Approve / Reject (Hostel Admin screen), Cancel (the applicant, while pending), Substitute (set or change the stand-in of an
-- approved leave). Nobody decides on their own leave. The substitute must be an active warden not on leave on those days.
ALTER PROCEDURE [Hostel].[MergeWardenLeaveStatus]
(
      @WardenLeaveId INT, @Action NVARCHAR(20), @Remarks NVARCHAR(500) = NULL, @SubstituteWardenId INT = NULL
    , @ActingStaffId INT = NULL           -- the signed-in person's staff record (NULL = Admin login without one)
    , @OwnWardenId INT = NULL             -- for Cancel: the applicant's own warden record
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @Status NVARCHAR(20), @WardenId INT, @StaffId INT, @From DATE, @To DATE;
    SET @Remarks = NULLIF(LTRIM(RTRIM(@Remarks)), N'');
    BEGIN TRAN;
    SELECT @Status = L.Status, @WardenId = L.WardenId, @StaffId = W.StaffId, @From = L.FromDate, @To = L.ToDate
    FROM Hostel.WardenLeave L WITH (UPDLOCK, HOLDLOCK) INNER JOIN Hostel.Warden W ON W.WardenId = L.WardenId WHERE L.WardenLeaveId = @WardenLeaveId;
    IF @Status IS NULL BEGIN ROLLBACK; SET @Result = N'Leave request not found.'; RETURN 1; END

    IF @Action = N'Cancel'
    BEGIN
        IF ISNULL(@OwnWardenId, -1) <> @WardenId BEGIN ROLLBACK; SET @Result = N'You can cancel only your own leave.'; RETURN 1; END
        IF @Status <> N'Pending' BEGIN ROLLBACK; SET @Result = N'Only a pending request can be cancelled. Ask the Hostel Admin.'; RETURN 1; END
        UPDATE Hostel.WardenLeave SET Status = N'Cancelled', ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId WHERE WardenLeaveId = @WardenLeaveId;
        COMMIT; SET @Result = N'Leave request cancelled.'; RETURN 0;
    END

    IF @Action NOT IN (N'Approve', N'Reject', N'Substitute') BEGIN ROLLBACK; SET @Result = N'Unknown action.'; RETURN 1; END
    IF @ActingStaffId IS NOT NULL AND @ActingStaffId = @StaffId BEGIN ROLLBACK; SET @Result = N'You cannot decide on your own leave.'; RETURN 1; END
    IF @Action IN (N'Approve', N'Reject') AND @Status <> N'Pending' BEGIN ROLLBACK; SET @Result = CONCAT(N'This request is already ', LOWER(@Status), N'.'); RETURN 1; END
    IF @Action = N'Substitute' AND @Status <> N'Approved' BEGIN ROLLBACK; SET @Result = N'A substitute can be set only for an approved leave.'; RETURN 1; END
    IF @Action = N'Reject' AND @Remarks IS NULL BEGIN ROLLBACK; SET @Result = N'Give the reason for rejecting.'; RETURN 1; END
    IF @Action = N'Substitute' AND @SubstituteWardenId IS NULL BEGIN ROLLBACK; SET @Result = N'Choose the substitute warden.'; RETURN 1; END
    -- the person standing in for someone else on these days cannot be away themselves
    IF @Action = N'Approve' AND EXISTS (SELECT 1 FROM Hostel.WardenLeave X WHERE X.SubstituteWardenId = @WardenId AND X.Status = N'Approved' AND X.FromDate <= @To AND X.ToDate >= @From)
    BEGIN ROLLBACK; SET @Result = N'This person is the substitute for another warden''s leave on some of these days. Change that substitute first.'; RETURN 1; END

    IF @SubstituteWardenId IS NOT NULL AND @Action <> N'Reject'
    BEGIN
        IF @SubstituteWardenId = @WardenId BEGIN ROLLBACK; SET @Result = N'The substitute must be someone else.'; RETURN 1; END
        IF NOT EXISTS (SELECT 1 FROM Hostel.Warden WHERE WardenId = @SubstituteWardenId AND IsActive = 1 AND StaffRole IN (N'Warden', N'Assistant Warden'))
        BEGIN ROLLBACK; SET @Result = N'The substitute must be an active warden or assistant warden.'; RETURN 1; END
        IF EXISTS (SELECT 1 FROM Hostel.WardenLeave WHERE WardenId = @SubstituteWardenId AND Status = N'Approved' AND FromDate <= @To AND ToDate >= @From)
        BEGIN ROLLBACK; SET @Result = N'The chosen substitute is on approved leave on some of these days.'; RETURN 1; END
    END

    UPDATE Hostel.WardenLeave SET
           Status = CASE @Action WHEN N'Approve' THEN N'Approved' WHEN N'Reject' THEN N'Rejected' ELSE Status END,
           SubstituteWardenId = CASE WHEN @Action = N'Reject' THEN NULL ELSE ISNULL(@SubstituteWardenId, SubstituteWardenId) END,
           DecidedUserId = CASE WHEN @Action = N'Substitute' THEN DecidedUserId ELSE @CreatedUserId END,
           DecidedDateTime = CASE WHEN @Action = N'Substitute' THEN DecidedDateTime ELSE GETDATE() END,
           DecisionRemarks = CASE WHEN @Action = N'Substitute' THEN ISNULL(@Remarks, DecisionRemarks) ELSE @Remarks END,
           ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
    WHERE WardenLeaveId = @WardenLeaveId;
    COMMIT;
    SET @Result = CASE @Action WHEN N'Approve' THEN CASE WHEN @SubstituteWardenId IS NULL THEN N'Leave approved. Set a substitute warden when ready.' ELSE N'Leave approved with a substitute warden.' END
                               WHEN N'Reject' THEN N'Leave rejected.' ELSE N'Substitute warden saved.' END;
    RETURN 0;
END
GO

/*------------------------------------------------------------------------------------------- duty roster */
IF OBJECT_ID(N'Hostel.FetchDuty', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.FetchDuty AS SELECT 1'
GO
-- The duty roster of a date, with a flag when the person on duty is on approved leave and who stands in for them.
-- EXEC Hostel.FetchDuty @DutyDate = '2026-11-27'
ALTER PROCEDURE [Hostel].[FetchDuty] ( @DutyDate DATE, @HostelId SMALLINT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT D.DutyId, D.DutyDate, D.HostelId, H.HostelName, D.ShiftId, SH.ShiftName, SH.StartTime, SH.EndTime, D.WardenId,
           LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N'')))) AS WardenName, W.StaffRole, D.BlockFloor, D.DutyNotes,
           CAST(CASE WHEN L.WardenLeaveId IS NULL THEN 0 ELSE 1 END AS BIT) AS OnLeave, L.SubstituteWardenId, L.SubstituteName
    FROM Hostel.DutyRoster D
    INNER JOIN Hostel.HostelMaster H ON H.HostelId = D.HostelId
    INNER JOIN Hostel.Shift SH ON SH.ShiftId = D.ShiftId
    INNER JOIN Hostel.Warden W ON W.WardenId = D.WardenId
    INNER JOIN Staff.BasicInfo S ON S.StaffId = W.StaffId
    OUTER APPLY (SELECT TOP 1 L.WardenLeaveId, L.SubstituteWardenId, LTRIM(RTRIM(CONCAT(SS.FirstName, N' ', ISNULL(SS.LastName, N'')))) AS SubstituteName
                 FROM Hostel.WardenLeave L LEFT JOIN Hostel.Warden SW ON SW.WardenId = L.SubstituteWardenId LEFT JOIN Staff.BasicInfo SS ON SS.StaffId = SW.StaffId
                 WHERE L.WardenId = D.WardenId AND L.Status = N'Approved' AND D.DutyDate BETWEEN L.FromDate AND L.ToDate) L
    WHERE D.DutyDate = @DutyDate AND (@HostelId IS NULL OR D.HostelId = @HostelId)
    ORDER BY H.HostelName, SH.StartTime, WardenName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Hostel.MergeDuty', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.MergeDuty AS SELECT 1'
GO
-- Replaces the roster of one date. JSON: [{ "HostelId": 1, "ShiftId": 1, "WardenId": 2, "BlockFloor": "Block A", "DutyNotes": "..." }]
-- Refused: an inactive person / hostel / shift, the same person twice in a shift, or a person on approved leave that day.
ALTER PROCEDURE [Hostel].[MergeDuty]
(
      @DutyDate DATE, @DutyJson NVARCHAR(MAX), @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Name NVARCHAR(200);
    IF @DutyDate IS NULL BEGIN SET @Result = N'Choose the date.'; RETURN 1; END
    IF @DutyDate < DATEADD(DAY, -30, CAST(GETDATE() AS DATE)) OR @DutyDate > DATEADD(DAY, 90, CAST(GETDATE() AS DATE))
    BEGIN SET @Result = N'The roster can be planned from 30 days back to 90 days ahead.'; RETURN 1; END
    IF ISJSON(ISNULL(@DutyJson, N'[]')) <> 1 BEGIN SET @Result = N'Duty list is not valid.'; RETURN 1; END
    DECLARE @Rows TABLE (N INT IDENTITY(1,1), HostelId SMALLINT, ShiftId TINYINT, WardenId INT, BlockFloor NVARCHAR(50), DutyNotes NVARCHAR(300));
    INSERT INTO @Rows (HostelId, ShiftId, WardenId, BlockFloor, DutyNotes)
    SELECT HostelId, ShiftId, WardenId, NULLIF(LTRIM(RTRIM(BlockFloor)), N''), NULLIF(LTRIM(RTRIM(DutyNotes)), N'')
    FROM OPENJSON(ISNULL(@DutyJson, N'[]')) WITH (HostelId SMALLINT '$.HostelId', ShiftId TINYINT '$.ShiftId', WardenId INT '$.WardenId',
                                                 BlockFloor NVARCHAR(50) '$.BlockFloor', DutyNotes NVARCHAR(300) '$.DutyNotes');
    IF EXISTS (SELECT 1 FROM @Rows WHERE HostelId IS NULL OR ShiftId IS NULL OR WardenId IS NULL) BEGIN SET @Result = N'Every duty needs a hostel, a shift and a person.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM @Rows R WHERE NOT EXISTS (SELECT 1 FROM Hostel.HostelMaster H WHERE H.HostelId = R.HostelId AND H.IsActive = 1)) BEGIN SET @Result = N'A duty is for an inactive or unknown hostel.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM @Rows R WHERE NOT EXISTS (SELECT 1 FROM Hostel.Shift S WHERE S.ShiftId = R.ShiftId AND S.IsActive = 1)) BEGIN SET @Result = N'A duty is for an inactive or unknown shift.'; RETURN 1; END
    SELECT TOP 1 @Name = CONCAT(N'Duty ', R.N) FROM @Rows R WHERE NOT EXISTS (SELECT 1 FROM Hostel.Warden W WHERE W.WardenId = R.WardenId AND W.IsActive = 1);
    IF @Name IS NOT NULL BEGIN SET @Result = CONCAT(@Name, N': the person is not in the active hostel staff list.'); RETURN 1; END
    SELECT TOP 1 @Name = LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N''))))
    FROM @Rows R INNER JOIN Hostel.Warden W ON W.WardenId = R.WardenId INNER JOIN Staff.BasicInfo S ON S.StaffId = W.StaffId
    GROUP BY R.ShiftId, R.WardenId, S.FirstName, S.LastName HAVING COUNT(1) > 1;
    IF @Name IS NOT NULL BEGIN SET @Result = CONCAT(@Name, N' is on two duties in the same shift.'); RETURN 1; END
    SELECT TOP 1 @Name = LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N''))))
    FROM @Rows R INNER JOIN Hostel.Warden W ON W.WardenId = R.WardenId INNER JOIN Staff.BasicInfo S ON S.StaffId = W.StaffId
    WHERE EXISTS (SELECT 1 FROM Hostel.WardenLeave L WHERE L.WardenId = R.WardenId AND L.Status = N'Approved' AND @DutyDate BETWEEN L.FromDate AND L.ToDate);
    IF @Name IS NOT NULL BEGIN SET @Result = CONCAT(@Name, N' is on approved leave that day. Put the substitute on duty instead.'); RETURN 1; END

    SET XACT_ABORT ON;
    BEGIN TRAN;
    DELETE FROM Hostel.DutyRoster WITH (UPDLOCK, HOLDLOCK) WHERE DutyDate = @DutyDate;
    INSERT INTO Hostel.DutyRoster (DutyDate, HostelId, ShiftId, WardenId, BlockFloor, DutyNotes, CreatedUserId, LoginId)
    SELECT @DutyDate, HostelId, ShiftId, WardenId, BlockFloor, DutyNotes, @CreatedUserId, @LoginId FROM @Rows;
    COMMIT;
    SET @Result = CASE WHEN EXISTS (SELECT 1 FROM @Rows) THEN CONCAT(N'Duty roster saved: ', (SELECT COUNT(1) FROM @Rows), N' duties.') ELSE N'Duty roster cleared for the day.' END;
    RETURN 0;
END
GO
