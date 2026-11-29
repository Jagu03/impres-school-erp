/*=========================================================================================================
  Hostel Management, phase 3: maintenance requests (raised by hostel students, assigned to hostel staff), the hostel
  visitor log, daily hostel student attendance, student hostel leave (request / approval), the gate register
  (check-out / check-in of students) and the figures for the dashboard and reports.
  Visitor ID proofs: only the type and the last 4 characters of the number are kept (never the full Aadhaar number).
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

/*---------------------------------------------------------------------------------------------------- tables */
IF OBJECT_ID(N'[Hostel].[MaintenanceRequest]', N'U') IS NULL
    CREATE TABLE [Hostel].[MaintenanceRequest]
    (
        RequestId           INT             NOT NULL   IDENTITY(1,1),
        StudentId           INT             NULL,          -- NULL = raised by staff for the hostel (no student)
        HostelId            SMALLINT        NOT NULL,
        HostelRoomId        INT             NULL,
        Category            NVARCHAR(40)    NOT NULL,
        Description         NVARCHAR(1000)  NOT NULL,
        ImagePath           NVARCHAR(300)   NULL,
        AssignedWardenId    INT             NULL,          -- the hostel staff member who repairs it
        Status              NVARCHAR(20)    NOT NULL   DEFAULT N'Pending',   -- Pending / In Progress / Completed / Rejected
        StaffRemarks        NVARCHAR(500)   NULL,
        CompletedDateTime   DATETIME        NULL,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__HostelMaintenance               PRIMARY KEY (RequestId),
        CONSTRAINT  CK__HostelMaintenance__Status       CHECK (Status IN (N'Pending', N'In Progress', N'Completed', N'Rejected')),
        CONSTRAINT  CK__HostelMaintenance__Category     CHECK (Category IN (N'Water Tap', N'Room Light', N'Fan', N'Bathroom', N'Water Supply', N'Electrical', N'Door Lock', N'Furniture', N'Plumbing', N'Other')),
        CONSTRAINT  FK__HostelMaintenance__Student      FOREIGN KEY (StudentId) REFERENCES SchoolAcad.StudAdmnInfo(StudentId),
        CONSTRAINT  FK__HostelMaintenance__Hostel       FOREIGN KEY (HostelId) REFERENCES Hostel.HostelMaster(HostelId),
        CONSTRAINT  FK__HostelMaintenance__Room         FOREIGN KEY (HostelRoomId) REFERENCES Hostel.Room(HostelRoomId),
        CONSTRAINT  FK__HostelMaintenance__Assigned     FOREIGN KEY (AssignedWardenId) REFERENCES Hostel.Warden(WardenId)
    )
GO
IF OBJECT_ID(N'[Hostel].[Visitor]', N'U') IS NULL
    CREATE TABLE [Hostel].[Visitor]
    (
        VisitorId           INT             NOT NULL   IDENTITY(1,1),
        VisitorName         NVARCHAR(100)   NOT NULL,
        StudentId           INT             NOT NULL,
        HostelId            SMALLINT        NOT NULL,
        Relationship        NVARCHAR(20)    NOT NULL,
        ContactNumber       VARCHAR(15)     NULL,
        Purpose             NVARCHAR(200)   NULL,
        IdProofType         NVARCHAR(20)    NOT NULL   DEFAULT N'None',
        IdProofLast4        VARCHAR(4)      NULL,
        IdProofPath         NVARCHAR(300)   NULL,
        CheckInTime         DATETIME        NOT NULL,
        CheckOutTime        DATETIME        NULL,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__HostelVisitor                   PRIMARY KEY (VisitorId),
        CONSTRAINT  CK__HostelVisitor__Relationship     CHECK (Relationship IN (N'Father', N'Mother', N'Guardian', N'Brother', N'Sister', N'Relative', N'Other')),
        CONSTRAINT  CK__HostelVisitor__IdProof          CHECK (IdProofType IN (N'None', N'Aadhaar', N'Driving Licence', N'Voter ID', N'PAN', N'Passport', N'Other')),
        CONSTRAINT  CK__HostelVisitor__Times            CHECK (CheckOutTime IS NULL OR CheckOutTime >= CheckInTime),
        CONSTRAINT  FK__HostelVisitor__Student          FOREIGN KEY (StudentId) REFERENCES SchoolAcad.StudAdmnInfo(StudentId),
        CONSTRAINT  FK__HostelVisitor__Hostel           FOREIGN KEY (HostelId) REFERENCES Hostel.HostelMaster(HostelId)
    )
GO
IF OBJECT_ID(N'[Hostel].[StudentAttendance]', N'U') IS NULL
    CREATE TABLE [Hostel].[StudentAttendance]
    (
        HostelAttendanceId  INT             NOT NULL   IDENTITY(1,1),
        StudentId           INT             NOT NULL,
        AttendanceDate      DATE            NOT NULL,
        HostelId            SMALLINT        NOT NULL,
        Status              NVARCHAR(20)    NOT NULL,      -- Present / Absent / Leave / Out
        Remarks             NVARCHAR(300)   NULL,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__HostelStudentAttendance         PRIMARY KEY (HostelAttendanceId),
        CONSTRAINT  UK__HostelStudentAttendance__Day    UNIQUE (StudentId, AttendanceDate),
        CONSTRAINT  CK__HostelStudentAttendance__Status CHECK (Status IN (N'Present', N'Absent', N'Leave', N'Out')),
        CONSTRAINT  FK__HostelStudentAttendance__Student FOREIGN KEY (StudentId) REFERENCES SchoolAcad.StudAdmnInfo(StudentId),
        CONSTRAINT  FK__HostelStudentAttendance__Hostel FOREIGN KEY (HostelId) REFERENCES Hostel.HostelMaster(HostelId)
    )
GO
IF OBJECT_ID(N'[Hostel].[StudentLeave]', N'U') IS NULL
    CREATE TABLE [Hostel].[StudentLeave]
    (
        StudentLeaveId      INT             NOT NULL   IDENTITY(1,1),
        StudentId           INT             NOT NULL,
        HostelId            SMALLINT        NOT NULL,
        FromDateTime        DATETIME        NOT NULL,
        ToDateTime          DATETIME        NOT NULL,
        Reason              NVARCHAR(500)   NOT NULL,
        GoingWith           NVARCHAR(100)   NULL,          -- parent / guardian taking the student
        ContactNumber       VARCHAR(15)     NULL,
        Status              NVARCHAR(20)    NOT NULL   DEFAULT N'Pending',   -- Pending / Approved / Rejected / Cancelled
        RaisedBy            NVARCHAR(10)    NOT NULL   DEFAULT N'Staff',     -- Student / Staff
        DecidedUserId       SMALLINT        NULL,
        DecidedDateTime     DATETIME        NULL,
        DecisionRemarks     NVARCHAR(500)   NULL,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__HostelStudentLeave              PRIMARY KEY (StudentLeaveId),
        CONSTRAINT  CK__HostelStudentLeave__Status      CHECK (Status IN (N'Pending', N'Approved', N'Rejected', N'Cancelled')),
        CONSTRAINT  CK__HostelStudentLeave__Times       CHECK (ToDateTime > FromDateTime),
        CONSTRAINT  FK__HostelStudentLeave__Student     FOREIGN KEY (StudentId) REFERENCES SchoolAcad.StudAdmnInfo(StudentId),
        CONSTRAINT  FK__HostelStudentLeave__Hostel      FOREIGN KEY (HostelId) REFERENCES Hostel.HostelMaster(HostelId)
    )
GO
IF OBJECT_ID(N'[Hostel].[StudentMovement]', N'U') IS NULL
    CREATE TABLE [Hostel].[StudentMovement]
    (
        MovementId          INT             NOT NULL   IDENTITY(1,1),
        StudentId           INT             NOT NULL,
        HostelId            SMALLINT        NOT NULL,
        StudentLeaveId      INT             NULL,
        Purpose             NVARCHAR(20)    NOT NULL,      -- Leave / Outing / Hospital / Home / Other
        OutTime             DATETIME        NOT NULL,
        ExpectedReturn      DATETIME        NULL,
        InTime              DATETIME        NULL,
        Remarks             NVARCHAR(300)   NULL,
        OutUserId           SMALLINT        NOT NULL,
        InUserId            SMALLINT        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__HostelMovement                  PRIMARY KEY (MovementId),
        CONSTRAINT  CK__HostelMovement__Purpose         CHECK (Purpose IN (N'Leave', N'Outing', N'Hospital', N'Home', N'Other')),
        CONSTRAINT  CK__HostelMovement__Times           CHECK (InTime IS NULL OR InTime >= OutTime),
        CONSTRAINT  FK__HostelMovement__Student         FOREIGN KEY (StudentId) REFERENCES SchoolAcad.StudAdmnInfo(StudentId),
        CONSTRAINT  FK__HostelMovement__Hostel          FOREIGN KEY (HostelId) REFERENCES Hostel.HostelMaster(HostelId),
        CONSTRAINT  FK__HostelMovement__Leave           FOREIGN KEY (StudentLeaveId) REFERENCES Hostel.StudentLeave(StudentLeaveId)
    )
GO
-- a student can be out through the gate only once at a time
-- 'Plumbing' added after the first version: put the wider category list on an existing table
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = N'CK__HostelMaintenance__Category' AND definition NOT LIKE N'%Plumbing%')
BEGIN
    ALTER TABLE Hostel.MaintenanceRequest DROP CONSTRAINT CK__HostelMaintenance__Category;
    ALTER TABLE Hostel.MaintenanceRequest ADD CONSTRAINT CK__HostelMaintenance__Category CHECK (Category IN (N'Water Tap', N'Room Light', N'Fan', N'Bathroom', N'Water Supply', N'Electrical', N'Door Lock', N'Furniture', N'Plumbing', N'Other'));
END
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX__HostelMovement__Out')
    CREATE UNIQUE INDEX UX__HostelMovement__Out ON Hostel.StudentMovement (StudentId) WHERE InTime IS NULL;
GO

/*----------------------------------------------------------------------------------- the current hostel */
IF OBJECT_ID(N'Hostel.CurrentStay', N'V') IS NULL EXEC sp_executesql N'CREATE VIEW Hostel.CurrentStay AS SELECT 1 AS X'
GO
-- Each student who stays in a hostel now, with the hostel and room.
ALTER VIEW [Hostel].[CurrentStay]
AS
SELECT A.AllocationId, A.StudentId, D.HostelId, D.HostelName, D.HostelType, D.HostelRoomId, D.RoomNo, D.BedNo, D.BlockFloor, A.CheckInDate
FROM Hostel.StudentAllocation A INNER JOIN Hostel.BedDetail D ON D.BedId = A.BedId
WHERE A.Status = N'Allocated';
GO

/*------------------------------------------------------------------------------------------ maintenance */
IF OBJECT_ID(N'Hostel.FetchMaintenance', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.FetchMaintenance AS SELECT 1'
GO
-- EXEC Hostel.FetchMaintenance @Status = NULL
ALTER PROCEDURE [Hostel].[FetchMaintenance] ( @StudentId INT = NULL, @Status NVARCHAR(20) = NULL, @HostelId SMALLINT = NULL, @RequestId INT = NULL,
                                              @FromDate DATE = NULL, @ToDate DATE = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT M.RequestId, M.StudentId, S.StudentName, S.AdmissionNo, M.HostelId, H.HostelName, R.BlockFloor, R.RoomNo, M.Category, M.Description,
           M.CreatedDateTime AS RequestDate, CAST(CASE WHEN M.ImagePath IS NULL THEN 0 ELSE 1 END AS BIT) AS HasImage,
           M.AssignedWardenId, LTRIM(RTRIM(CONCAT(SB.FirstName, N' ', ISNULL(SB.LastName, N'')))) AS AssignedStaffName,
           M.Status, M.StaffRemarks, M.CompletedDateTime, U.DisplayName AS RaisedByName, M.ModifiedDateTime
    FROM Hostel.MaintenanceRequest M
    INNER JOIN Hostel.HostelMaster H ON H.HostelId = M.HostelId
    LEFT JOIN Hostel.Room R ON R.HostelRoomId = M.HostelRoomId
    LEFT JOIN Hostel.StudentBasic S ON S.StudentId = M.StudentId
    LEFT JOIN Hostel.Warden W ON W.WardenId = M.AssignedWardenId
    LEFT JOIN Staff.BasicInfo SB ON SB.StaffId = W.StaffId
    LEFT JOIN HR.Users U ON U.UserId = M.CreatedUserId
    WHERE (@StudentId IS NULL OR M.StudentId = @StudentId) AND (@Status IS NULL OR M.Status = @Status) AND (@HostelId IS NULL OR M.HostelId = @HostelId)
      AND (@RequestId IS NULL OR M.RequestId = @RequestId)
      AND (@FromDate IS NULL OR M.CreatedDateTime >= @FromDate) AND (@ToDate IS NULL OR M.CreatedDateTime < DATEADD(DAY, 1, @ToDate))
    ORDER BY CASE M.Status WHEN N'Pending' THEN 0 WHEN N'In Progress' THEN 1 ELSE 2 END, M.RequestId DESC;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Hostel.FetchMaintenanceImage', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.FetchMaintenanceImage AS SELECT 1'
GO
ALTER PROCEDURE [Hostel].[FetchMaintenanceImage] ( @RequestId INT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT RequestId, StudentId, ImagePath FROM Hostel.MaintenanceRequest WHERE RequestId = @RequestId;
END
GO

IF OBJECT_ID(N'Hostel.MergeMaintenanceRequest', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.MergeMaintenanceRequest AS SELECT 1'
GO
-- A new request. With @StudentId the hostel and room come from the student's current bed; staff may instead give @HostelId
-- (and @HostelRoomId) for a problem that is not in a student's room. At most 10 open requests per student.
ALTER PROCEDURE [Hostel].[MergeMaintenanceRequest]
(
      @StudentId INT = NULL, @HostelId SMALLINT = NULL, @HostelRoomId INT = NULL, @Category NVARCHAR(40), @Description NVARCHAR(1000)
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @RequestId INT = NULL OUTPUT, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @Description = LTRIM(RTRIM(ISNULL(@Description, N'')));
    IF ISNULL(@Category, N'') NOT IN (N'Water Tap', N'Room Light', N'Fan', N'Bathroom', N'Water Supply', N'Electrical', N'Door Lock', N'Furniture', N'Plumbing', N'Other')
    BEGIN SET @Result = N'Choose a category.'; RETURN 1; END
    IF LEN(@Description) < 5 BEGIN SET @Result = N'Describe the problem (at least 5 characters).'; RETURN 1; END
    IF @StudentId IS NOT NULL
    BEGIN
        SELECT @HostelId = HostelId, @HostelRoomId = HostelRoomId FROM Hostel.CurrentStay WHERE StudentId = @StudentId;
        IF @@ROWCOUNT = 0 BEGIN SET @Result = N'Only a student staying in the hostel can raise a hostel maintenance request.'; RETURN 1; END
        IF (SELECT COUNT(1) FROM Hostel.MaintenanceRequest WHERE StudentId = @StudentId AND Status IN (N'Pending', N'In Progress')) >= 10
        BEGIN SET @Result = N'You already have 10 open requests. Wait for them to be completed.'; RETURN 1; END
    END
    ELSE
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM Hostel.HostelMaster WHERE HostelId = @HostelId AND IsActive = 1) BEGIN SET @Result = N'Choose the hostel or the student.'; RETURN 1; END
        IF @HostelRoomId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM Hostel.Room WHERE HostelRoomId = @HostelRoomId AND HostelId = @HostelId)
        BEGIN SET @Result = N'The room is not in this hostel.'; RETURN 1; END
    END
    INSERT INTO Hostel.MaintenanceRequest (StudentId, HostelId, HostelRoomId, Category, Description, CreatedUserId, LoginId)
    VALUES (@StudentId, @HostelId, @HostelRoomId, @Category, @Description, @CreatedUserId, @LoginId);
    SET @RequestId = SCOPE_IDENTITY();
    SET @Result = CONCAT(N'Request #', @RequestId, N' sent to the hostel office.');
    RETURN 0;
END
GO

IF OBJECT_ID(N'Hostel.MergeMaintenanceImage', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.MergeMaintenanceImage AS SELECT 1'
GO
ALTER PROCEDURE [Hostel].[MergeMaintenanceImage] ( @RequestId INT, @ImagePath NVARCHAR(300), @CreatedUserId SMALLINT, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE Hostel.MaintenanceRequest SET ImagePath = @ImagePath, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE()
    WHERE RequestId = @RequestId AND Status IN (N'Pending', N'In Progress');
    IF @@ROWCOUNT = 0 BEGIN SET @Result = N'The photo can be added only while the request is open.'; RETURN 1; END
    SET @Result = N'Photo saved.';
    RETURN 0;
END
GO

IF OBJECT_ID(N'Hostel.MergeMaintenanceStatus', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.MergeMaintenanceStatus AS SELECT 1'
GO
-- Hostel office: assign the staff member and move the request on. Pending -> In Progress / Completed / Rejected,
-- In Progress -> Completed / Rejected. Completed and Rejected are final. Rejecting needs a remark.
ALTER PROCEDURE [Hostel].[MergeMaintenanceStatus]
(
      @RequestId INT, @Status NVARCHAR(20), @AssignedWardenId INT = NULL, @StaffRemarks NVARCHAR(500) = NULL
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @Old NVARCHAR(20);
    SET @StaffRemarks = NULLIF(LTRIM(RTRIM(@StaffRemarks)), N'');
    BEGIN TRAN;
    SELECT @Old = Status FROM Hostel.MaintenanceRequest WITH (UPDLOCK, HOLDLOCK) WHERE RequestId = @RequestId;
    IF @Old IS NULL BEGIN ROLLBACK; SET @Result = N'Request not found.'; RETURN 1; END
    IF @Old IN (N'Completed', N'Rejected') BEGIN ROLLBACK; SET @Result = CONCAT(N'This request is already ', LOWER(@Old), N'.'); RETURN 1; END
    IF @Status NOT IN (N'Pending', N'In Progress', N'Completed', N'Rejected') BEGIN ROLLBACK; SET @Result = N'Unknown status.'; RETURN 1; END
    IF @Old = N'In Progress' AND @Status = N'Pending' BEGIN ROLLBACK; SET @Result = N'A request in progress cannot go back to pending.'; RETURN 1; END
    IF @Status = N'Rejected' AND @StaffRemarks IS NULL BEGIN ROLLBACK; SET @Result = N'Give the reason for rejecting.'; RETURN 1; END
    IF @Status IN (N'In Progress', N'Completed') AND @AssignedWardenId IS NULL AND NOT EXISTS (SELECT 1 FROM Hostel.MaintenanceRequest WHERE RequestId = @RequestId AND AssignedWardenId IS NOT NULL)
    BEGIN ROLLBACK; SET @Result = N'Assign the maintenance staff member first.'; RETURN 1; END
    IF @AssignedWardenId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM Hostel.Warden WHERE WardenId = @AssignedWardenId AND IsActive = 1)
    BEGIN ROLLBACK; SET @Result = N'Assign an active person from Wardens & Hostel Staff.'; RETURN 1; END
    UPDATE Hostel.MaintenanceRequest SET Status = @Status, AssignedWardenId = ISNULL(@AssignedWardenId, AssignedWardenId),
           StaffRemarks = ISNULL(@StaffRemarks, StaffRemarks), CompletedDateTime = CASE WHEN @Status = N'Completed' THEN GETDATE() ELSE NULL END,
           ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
    WHERE RequestId = @RequestId;
    COMMIT;
    SET @Result = CONCAT(N'Request #', @RequestId, N' is now ', LOWER(@Status), N'.');
    RETURN 0;
END
GO

/*---------------------------------------------------------------------------------------------- visitors */
IF OBJECT_ID(N'Hostel.FetchVisitor', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.FetchVisitor AS SELECT 1'
GO
-- EXEC Hostel.FetchVisitor @FromDate = '2026-11-01', @ToDate = '2026-11-30'
ALTER PROCEDURE [Hostel].[FetchVisitor] ( @FromDate DATE = NULL, @ToDate DATE = NULL, @HostelId SMALLINT = NULL, @InsideOnly BIT = 0, @VisitorId INT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT V.VisitorId, V.VisitorName, V.StudentId, S.StudentName, S.AdmissionNo, S.ClassSectionName, V.HostelId, H.HostelName, V.Relationship, V.ContactNumber,
           V.Purpose, V.IdProofType, CASE WHEN V.IdProofLast4 IS NULL THEN NULL ELSE CONCAT(N'XXXX', V.IdProofLast4) END AS IdProofMasked,
           CAST(CASE WHEN V.IdProofPath IS NULL THEN 0 ELSE 1 END AS BIT) AS HasIdProofFile,
           V.CheckInTime, V.CheckOutTime, CASE WHEN V.CheckOutTime IS NULL THEN N'Inside' ELSE N'Checked out' END AS VisitorStatus,
           DATEDIFF(MINUTE, V.CheckInTime, ISNULL(V.CheckOutTime, GETDATE())) AS Minutes
    FROM Hostel.Visitor V
    INNER JOIN Hostel.StudentBasic S ON S.StudentId = V.StudentId
    INNER JOIN Hostel.HostelMaster H ON H.HostelId = V.HostelId
    WHERE (@FromDate IS NULL OR V.CheckInTime >= @FromDate) AND (@ToDate IS NULL OR V.CheckInTime < DATEADD(DAY, 1, @ToDate))
      AND (@HostelId IS NULL OR V.HostelId = @HostelId) AND (@InsideOnly = 0 OR V.CheckOutTime IS NULL) AND (@VisitorId IS NULL OR V.VisitorId = @VisitorId)
    ORDER BY CASE WHEN V.CheckOutTime IS NULL THEN 0 ELSE 1 END, V.CheckInTime DESC;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Hostel.FetchVisitorProof', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.FetchVisitorProof AS SELECT 1'
GO
ALTER PROCEDURE [Hostel].[FetchVisitorProof] ( @VisitorId INT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT VisitorId, IdProofPath FROM Hostel.Visitor WHERE VisitorId = @VisitorId;
END
GO

IF OBJECT_ID(N'Hostel.MergeVisitor', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.MergeVisitor AS SELECT 1'
GO
-- Visitor check-in. The student must stay in the hostel now; the hostel comes from their bed. Only the last 4 characters of
-- the ID proof number are kept.
ALTER PROCEDURE [Hostel].[MergeVisitor]
(
      @VisitorName NVARCHAR(100), @StudentId INT, @Relationship NVARCHAR(20), @ContactNumber VARCHAR(15) = NULL, @Purpose NVARCHAR(200) = NULL
    , @IdProofType NVARCHAR(20) = N'None', @IdProofNumber NVARCHAR(30) = NULL, @CheckInTime DATETIME = NULL
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @VisitorId INT = NULL OUTPUT, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @HostelId SMALLINT, @Num NVARCHAR(30);
    SET @VisitorName = LTRIM(RTRIM(ISNULL(@VisitorName, N'')));
    SET @ContactNumber = NULLIF(REPLACE(REPLACE(LTRIM(RTRIM(@ContactNumber)), ' ', ''), '-', ''), '');
    SET @Num = NULLIF(REPLACE(REPLACE(LTRIM(RTRIM(@IdProofNumber)), ' ', ''), '-', ''), N'');
    SET @IdProofType = ISNULL(NULLIF(@IdProofType, N''), N'None');
    SET @CheckInTime = ISNULL(@CheckInTime, GETDATE());
    IF LEN(@VisitorName) < 2 BEGIN SET @Result = N'Enter the visitor''s name.'; RETURN 1; END
    IF ISNULL(@Relationship, N'') NOT IN (N'Father', N'Mother', N'Guardian', N'Brother', N'Sister', N'Relative', N'Other') BEGIN SET @Result = N'Choose the relationship with the student.'; RETURN 1; END
    IF @IdProofType NOT IN (N'None', N'Aadhaar', N'Driving Licence', N'Voter ID', N'PAN', N'Passport', N'Other') BEGIN SET @Result = N'Choose the ID proof type.'; RETURN 1; END
    IF @IdProofType <> N'None' AND (@Num IS NULL OR LEN(@Num) < 4) BEGIN SET @Result = N'Enter the ID proof number (at least the last 4 characters).'; RETURN 1; END
    IF @ContactNumber IS NOT NULL AND (@ContactNumber LIKE '%[^0-9+]%' OR LEN(@ContactNumber) NOT BETWEEN 10 AND 15) BEGIN SET @Result = N'Contact number: 10 to 15 digits.'; RETURN 1; END
    IF @CheckInTime > DATEADD(MINUTE, 5, GETDATE()) OR @CheckInTime < DATEADD(DAY, -2, GETDATE()) BEGIN SET @Result = N'The check-in time must be now or within the last 2 days.'; RETURN 1; END
    SELECT @HostelId = HostelId FROM Hostel.CurrentStay WHERE StudentId = @StudentId;
    IF @HostelId IS NULL BEGIN SET @Result = N'The student does not stay in a hostel now.'; RETURN 1; END
    INSERT INTO Hostel.Visitor (VisitorName, StudentId, HostelId, Relationship, ContactNumber, Purpose, IdProofType, IdProofLast4, CheckInTime, CreatedUserId, LoginId)
    VALUES (@VisitorName, @StudentId, @HostelId, @Relationship, @ContactNumber, NULLIF(LTRIM(RTRIM(@Purpose)), N''), @IdProofType,
            CASE WHEN @Num IS NULL THEN NULL ELSE RIGHT(@Num, 4) END, @CheckInTime, @CreatedUserId, @LoginId);
    SET @VisitorId = SCOPE_IDENTITY();
    SET @Result = CONCAT(N'Visitor V', @VisitorId, N' checked in.');
    RETURN 0;
END
GO

IF OBJECT_ID(N'Hostel.MergeVisitorCheckOut', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.MergeVisitorCheckOut AS SELECT 1'
GO
ALTER PROCEDURE [Hostel].[MergeVisitorCheckOut] ( @VisitorId INT, @CheckOutTime DATETIME = NULL, @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @In DATETIME, @Out DATETIME;
    SET @CheckOutTime = ISNULL(@CheckOutTime, GETDATE());
    SELECT @In = CheckInTime, @Out = CheckOutTime FROM Hostel.Visitor WHERE VisitorId = @VisitorId;
    IF @In IS NULL BEGIN SET @Result = N'Visitor not found.'; RETURN 1; END
    IF @Out IS NOT NULL BEGIN SET @Result = N'This visitor has already checked out.'; RETURN 1; END
    IF @CheckOutTime < @In BEGIN SET @Result = N'The check-out time cannot be before the check-in time.'; RETURN 1; END
    IF @CheckOutTime > DATEADD(MINUTE, 5, GETDATE()) BEGIN SET @Result = N'The check-out time cannot be in the future.'; RETURN 1; END
    UPDATE Hostel.Visitor SET CheckOutTime = @CheckOutTime, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId WHERE VisitorId = @VisitorId AND CheckOutTime IS NULL;
    SET @Result = N'Visitor checked out.';
    RETURN 0;
END
GO

IF OBJECT_ID(N'Hostel.MergeVisitorProof', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.MergeVisitorProof AS SELECT 1'
GO
ALTER PROCEDURE [Hostel].[MergeVisitorProof] ( @VisitorId INT, @IdProofPath NVARCHAR(300), @CreatedUserId SMALLINT, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE Hostel.Visitor SET IdProofPath = @IdProofPath, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE() WHERE VisitorId = @VisitorId;
    IF @@ROWCOUNT = 0 BEGIN SET @Result = N'Visitor not found.'; RETURN 1; END
    SET @Result = N'ID proof saved.';
    RETURN 0;
END
GO

/*-------------------------------------------------------------------------------- student hostel attendance */
IF OBJECT_ID(N'Hostel.FetchStudentAttendance', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.FetchStudentAttendance AS SELECT 1'
GO
-- The roll call of a date: every student whose stay covers the date, with the saved mark, approved leave and gate status.
-- EXEC Hostel.FetchStudentAttendance @AttendanceDate = '2026-11-27'
ALTER PROCEDURE [Hostel].[FetchStudentAttendance] ( @AttendanceDate DATE, @HostelId SMALLINT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT A.StudentId, S.StudentName, S.AdmissionNo, S.ClassSectionName, S.RollNo, S.Gender, S.PhotoPath, D.HostelId, D.HostelName, D.HostelType, D.BlockFloor, D.RoomNo, D.BedNo,
           T.Status, T.Remarks,
           CAST(CASE WHEN EXISTS (SELECT 1 FROM Hostel.StudentLeave L WHERE L.StudentId = A.StudentId AND L.Status = N'Approved'
                                  AND CAST(L.FromDateTime AS DATE) <= @AttendanceDate AND CAST(L.ToDateTime AS DATE) >= @AttendanceDate) THEN 1 ELSE 0 END AS BIT) AS OnLeave,
           CAST(CASE WHEN EXISTS (SELECT 1 FROM Hostel.StudentMovement M WHERE M.StudentId = A.StudentId AND M.InTime IS NULL) THEN 1 ELSE 0 END AS BIT) AS OutNow
    FROM Hostel.StudentAllocation A
    INNER JOIN Hostel.BedDetail D ON D.BedId = A.BedId
    INNER JOIN Hostel.StudentBasic S ON S.StudentId = A.StudentId
    LEFT JOIN Hostel.StudentAttendance T ON T.StudentId = A.StudentId AND T.AttendanceDate = @AttendanceDate
    WHERE A.CheckInDate <= @AttendanceDate AND (A.CheckOutDate IS NULL OR A.CheckOutDate > @AttendanceDate)
      AND (@HostelId IS NULL OR D.HostelId = @HostelId)
    ORDER BY D.HostelName, D.RoomNo, D.BedNo;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Hostel.MergeStudentAttendance', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.MergeStudentAttendance AS SELECT 1'
GO
-- JSON: [{ "StudentId": 1, "Status": "Present", "Remarks": "" }]. Only students staying in a hostel on that date.
ALTER PROCEDURE [Hostel].[MergeStudentAttendance] ( @AttendanceDate DATE, @AttendanceJson NVARCHAR(MAX), @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    IF @AttendanceDate IS NULL OR @AttendanceDate > CAST(GETDATE() AS DATE) BEGIN SET @Result = N'Attendance cannot be entered for a future date.'; RETURN 1; END
    IF @AttendanceDate < DATEADD(DAY, -60, CAST(GETDATE() AS DATE)) BEGIN SET @Result = N'Attendance older than 60 days cannot be changed.'; RETURN 1; END
    IF ISJSON(@AttendanceJson) <> 1 BEGIN SET @Result = N'Attendance list is not valid.'; RETURN 1; END
    DECLARE @Rows TABLE (StudentId INT PRIMARY KEY, Status NVARCHAR(20), Remarks NVARCHAR(300), HostelId SMALLINT);
    INSERT INTO @Rows (StudentId, Status, Remarks)
    SELECT StudentId, Status, NULLIF(LTRIM(RTRIM(Remarks)), N'') FROM OPENJSON(@AttendanceJson) WITH (StudentId INT '$.StudentId', Status NVARCHAR(20) '$.Status', Remarks NVARCHAR(300) '$.Remarks');
    IF NOT EXISTS (SELECT 1 FROM @Rows) BEGIN SET @Result = N'Nothing to save.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM @Rows WHERE ISNULL(Status, N'') NOT IN (N'Present', N'Absent', N'Leave', N'Out')) BEGIN SET @Result = N'Status must be Present, Absent, Leave or Out.'; RETURN 1; END
    UPDATE R SET HostelId = D.HostelId
    FROM @Rows R INNER JOIN Hostel.StudentAllocation A ON A.StudentId = R.StudentId AND A.CheckInDate <= @AttendanceDate AND (A.CheckOutDate IS NULL OR A.CheckOutDate > @AttendanceDate)
    INNER JOIN Hostel.BedDetail D ON D.BedId = A.BedId;
    IF EXISTS (SELECT 1 FROM @Rows WHERE HostelId IS NULL) BEGIN SET @Result = N'Some students did not stay in a hostel on that date.'; RETURN 1; END
    SET XACT_ABORT ON;
    BEGIN TRAN;
    UPDATE T SET Status = R.Status, Remarks = R.Remarks, HostelId = R.HostelId, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
    FROM Hostel.StudentAttendance T WITH (UPDLOCK, HOLDLOCK) INNER JOIN @Rows R ON R.StudentId = T.StudentId WHERE T.AttendanceDate = @AttendanceDate;
    INSERT INTO Hostel.StudentAttendance (StudentId, AttendanceDate, HostelId, Status, Remarks, CreatedUserId, LoginId)
    SELECT R.StudentId, @AttendanceDate, R.HostelId, R.Status, R.Remarks, @CreatedUserId, @LoginId FROM @Rows R
    WHERE NOT EXISTS (SELECT 1 FROM Hostel.StudentAttendance T WHERE T.StudentId = R.StudentId AND T.AttendanceDate = @AttendanceDate);
    COMMIT;
    SET @Result = CONCAT(N'Hostel attendance saved for ', (SELECT COUNT(1) FROM @Rows), N' students.');
    RETURN 0;
END
GO

/*------------------------------------------------------------------------------------ student hostel leave */
IF OBJECT_ID(N'Hostel.FetchStudentLeave', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.FetchStudentLeave AS SELECT 1'
GO
ALTER PROCEDURE [Hostel].[FetchStudentLeave] ( @StudentId INT = NULL, @Status NVARCHAR(20) = NULL, @HostelId SMALLINT = NULL, @StudentLeaveId INT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT L.StudentLeaveId, L.StudentId, S.StudentName, S.AdmissionNo, S.ClassSectionName, S.Gender, S.PhotoPath, L.HostelId, H.HostelName, C.RoomNo, C.BlockFloor,
           L.FromDateTime, L.ToDateTime, L.Reason, L.GoingWith, L.ContactNumber, L.Status, L.RaisedBy,
           U.DisplayName AS DecidedByName, L.DecidedDateTime, L.DecisionRemarks, L.CreatedDateTime,
           M.MovementId, M.OutTime, M.InTime,
           CASE WHEN M.MovementId IS NULL THEN NULL WHEN M.InTime IS NULL THEN N'Out' ELSE N'Returned' END AS GateStatus
    FROM Hostel.StudentLeave L
    INNER JOIN Hostel.StudentBasic S ON S.StudentId = L.StudentId
    INNER JOIN Hostel.HostelMaster H ON H.HostelId = L.HostelId
    LEFT JOIN Hostel.CurrentStay C ON C.StudentId = L.StudentId
    LEFT JOIN HR.Users U ON U.UserId = L.DecidedUserId
    OUTER APPLY (SELECT TOP 1 MovementId, OutTime, InTime FROM Hostel.StudentMovement X WHERE X.StudentLeaveId = L.StudentLeaveId ORDER BY MovementId DESC) M
    WHERE (@StudentId IS NULL OR L.StudentId = @StudentId) AND (@Status IS NULL OR L.Status = @Status) AND (@HostelId IS NULL OR L.HostelId = @HostelId)
      AND (@StudentLeaveId IS NULL OR L.StudentLeaveId = @StudentLeaveId)
    ORDER BY CASE L.Status WHEN N'Pending' THEN 0 ELSE 1 END, L.FromDateTime DESC;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Hostel.MergeStudentLeave', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.MergeStudentLeave AS SELECT 1'
GO
ALTER PROCEDURE [Hostel].[MergeStudentLeave]
(
      @StudentId INT, @FromDateTime DATETIME, @ToDateTime DATETIME, @Reason NVARCHAR(500), @GoingWith NVARCHAR(100) = NULL, @ContactNumber VARCHAR(15) = NULL
    , @RaisedBy NVARCHAR(10) = N'Staff', @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @StudentLeaveId INT = NULL OUTPUT, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @HostelId SMALLINT;
    SET @Reason = LTRIM(RTRIM(ISNULL(@Reason, N'')));
    SET @ContactNumber = NULLIF(REPLACE(REPLACE(LTRIM(RTRIM(@ContactNumber)), ' ', ''), '-', ''), '');
    SELECT @HostelId = HostelId FROM Hostel.CurrentStay WHERE StudentId = @StudentId;
    IF @HostelId IS NULL BEGIN SET @Result = N'The student does not stay in a hostel now.'; RETURN 1; END
    IF @FromDateTime IS NULL OR @ToDateTime IS NULL BEGIN SET @Result = N'Enter when the leave starts and ends.'; RETURN 1; END
    IF @ToDateTime <= @FromDateTime BEGIN SET @Result = N'The return must be after the start.'; RETURN 1; END
    IF @FromDateTime < DATEADD(DAY, -2, GETDATE()) BEGIN SET @Result = N'The leave cannot start more than 2 days ago.'; RETURN 1; END
    IF DATEDIFF(DAY, @FromDateTime, @ToDateTime) > 30 BEGIN SET @Result = N'One request can be at most 30 days.'; RETURN 1; END
    IF LEN(@Reason) < 3 BEGIN SET @Result = N'Enter the reason.'; RETURN 1; END
    IF @ContactNumber IS NOT NULL AND (@ContactNumber LIKE '%[^0-9+]%' OR LEN(@ContactNumber) NOT BETWEEN 10 AND 15) BEGIN SET @Result = N'Contact number: 10 to 15 digits.'; RETURN 1; END
    BEGIN TRAN;
    IF EXISTS (SELECT 1 FROM Hostel.StudentLeave WITH (UPDLOCK, HOLDLOCK) WHERE StudentId = @StudentId AND Status IN (N'Pending', N'Approved') AND FromDateTime < @ToDateTime AND ToDateTime > @FromDateTime)
    BEGIN ROLLBACK; SET @Result = N'There is already a pending or approved leave at that time.'; RETURN 1; END
    INSERT INTO Hostel.StudentLeave (StudentId, HostelId, FromDateTime, ToDateTime, Reason, GoingWith, ContactNumber, RaisedBy, CreatedUserId, LoginId)
    VALUES (@StudentId, @HostelId, @FromDateTime, @ToDateTime, @Reason, NULLIF(LTRIM(RTRIM(@GoingWith)), N''), @ContactNumber,
            CASE WHEN @RaisedBy = N'Student' THEN N'Student' ELSE N'Staff' END, @CreatedUserId, @LoginId);
    SET @StudentLeaveId = SCOPE_IDENTITY();
    COMMIT;
    SET @Result = N'Leave request saved. It waits for approval.';
    RETURN 0;
END
GO

IF OBJECT_ID(N'Hostel.MergeStudentLeaveStatus', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.MergeStudentLeaveStatus AS SELECT 1'
GO
-- Approve / Reject (warden or Hostel Admin), Cancel (a pending one; a student only their own).
ALTER PROCEDURE [Hostel].[MergeStudentLeaveStatus]
(
      @StudentLeaveId INT, @Action NVARCHAR(20), @Remarks NVARCHAR(500) = NULL, @OwnStudentId INT = NULL
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @Status NVARCHAR(20), @StudentId INT;
    SET @Remarks = NULLIF(LTRIM(RTRIM(@Remarks)), N'');
    BEGIN TRAN;
    SELECT @Status = Status, @StudentId = StudentId FROM Hostel.StudentLeave WITH (UPDLOCK, HOLDLOCK) WHERE StudentLeaveId = @StudentLeaveId;
    IF @Status IS NULL BEGIN ROLLBACK; SET @Result = N'Leave request not found.'; RETURN 1; END
    IF @OwnStudentId IS NOT NULL AND @OwnStudentId <> @StudentId BEGIN ROLLBACK; SET @Result = N'You can cancel only your own leave.'; RETURN 1; END
    IF @OwnStudentId IS NOT NULL AND @Action <> N'Cancel' BEGIN ROLLBACK; SET @Result = N'Students cannot approve or reject leave.'; RETURN 1; END
    IF @Action NOT IN (N'Approve', N'Reject', N'Cancel') BEGIN ROLLBACK; SET @Result = N'Unknown action.'; RETURN 1; END
    IF @Status <> N'Pending' BEGIN ROLLBACK; SET @Result = CONCAT(N'This request is already ', LOWER(@Status), N'.'); RETURN 1; END
    IF @Action = N'Reject' AND @Remarks IS NULL BEGIN ROLLBACK; SET @Result = N'Give the reason for rejecting.'; RETURN 1; END
    UPDATE Hostel.StudentLeave SET Status = CASE @Action WHEN N'Approve' THEN N'Approved' WHEN N'Reject' THEN N'Rejected' ELSE N'Cancelled' END,
           DecidedUserId = CASE WHEN @Action = N'Cancel' THEN NULL ELSE @CreatedUserId END, DecidedDateTime = CASE WHEN @Action = N'Cancel' THEN NULL ELSE GETDATE() END,
           DecisionRemarks = @Remarks, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
    WHERE StudentLeaveId = @StudentLeaveId;
    COMMIT;
    SET @Result = CASE @Action WHEN N'Approve' THEN N'Leave approved. Record the check-out at the gate when the student leaves.' WHEN N'Reject' THEN N'Leave rejected.' ELSE N'Leave cancelled.' END;
    RETURN 0;
END
GO

/*--------------------------------------------------------------------------------------- gate register */
IF OBJECT_ID(N'Hostel.FetchMovement', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.FetchMovement AS SELECT 1'
GO
-- Check-outs / check-ins at the hostel gate. @OutOnly = 1: students outside now (with Overdue when past the expected return).
ALTER PROCEDURE [Hostel].[FetchMovement] ( @FromDate DATE = NULL, @ToDate DATE = NULL, @OutOnly BIT = 0, @HostelId SMALLINT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT M.MovementId, M.StudentId, S.StudentName, S.AdmissionNo, S.ClassSectionName, S.Gender, S.PhotoPath, M.HostelId, H.HostelName, C.RoomNo, M.Purpose, M.StudentLeaveId,
           M.OutTime, M.ExpectedReturn, M.InTime, M.Remarks, UO.DisplayName AS OutByName, UI.DisplayName AS InByName,
           CASE WHEN M.InTime IS NOT NULL THEN N'Returned' WHEN M.ExpectedReturn IS NOT NULL AND M.ExpectedReturn < GETDATE() THEN N'Overdue' ELSE N'Out' END AS GateStatus
    FROM Hostel.StudentMovement M
    INNER JOIN Hostel.StudentBasic S ON S.StudentId = M.StudentId
    INNER JOIN Hostel.HostelMaster H ON H.HostelId = M.HostelId
    LEFT JOIN Hostel.CurrentStay C ON C.StudentId = M.StudentId
    LEFT JOIN HR.Users UO ON UO.UserId = M.OutUserId
    LEFT JOIN HR.Users UI ON UI.UserId = M.InUserId
    WHERE (@OutOnly = 0 OR M.InTime IS NULL) AND (@HostelId IS NULL OR M.HostelId = @HostelId)
      AND (@FromDate IS NULL OR M.OutTime >= @FromDate OR M.InTime IS NULL) AND (@ToDate IS NULL OR M.OutTime < DATEADD(DAY, 1, @ToDate))
    ORDER BY CASE WHEN M.InTime IS NULL THEN 0 ELSE 1 END, M.OutTime DESC;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Hostel.MergeMovementOut', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.MergeMovementOut AS SELECT 1'
GO
-- A student goes out through the hostel gate. Purpose Leave needs an approved leave that covers the time.
ALTER PROCEDURE [Hostel].[MergeMovementOut]
(
      @StudentId INT, @Purpose NVARCHAR(20), @OutTime DATETIME = NULL, @ExpectedReturn DATETIME = NULL, @StudentLeaveId INT = NULL, @Remarks NVARCHAR(300) = NULL
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @MovementId INT = NULL OUTPUT, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @HostelId SMALLINT, @LeaveTo DATETIME;
    SET @OutTime = ISNULL(@OutTime, GETDATE());
    IF ISNULL(@Purpose, N'') NOT IN (N'Leave', N'Outing', N'Hospital', N'Home', N'Other') BEGIN SET @Result = N'Choose the purpose.'; RETURN 1; END
    IF @OutTime > DATEADD(MINUTE, 5, GETDATE()) OR @OutTime < DATEADD(DAY, -2, GETDATE()) BEGIN SET @Result = N'The check-out time must be now or within the last 2 days.'; RETURN 1; END
    IF @ExpectedReturn IS NOT NULL AND @ExpectedReturn <= @OutTime BEGIN SET @Result = N'The expected return must be after the check-out time.'; RETURN 1; END
    SELECT @HostelId = HostelId FROM Hostel.CurrentStay WHERE StudentId = @StudentId;
    IF @HostelId IS NULL BEGIN SET @Result = N'The student does not stay in a hostel now.'; RETURN 1; END
    IF @Purpose = N'Leave'
    BEGIN
        IF @StudentLeaveId IS NULL SELECT TOP 1 @StudentLeaveId = StudentLeaveId FROM Hostel.StudentLeave
            WHERE StudentId = @StudentId AND Status = N'Approved' AND DATEADD(HOUR, -12, FromDateTime) <= @OutTime AND ToDateTime > @OutTime ORDER BY FromDateTime;
        SELECT @LeaveTo = ToDateTime FROM Hostel.StudentLeave WHERE StudentLeaveId = @StudentLeaveId AND StudentId = @StudentId AND Status = N'Approved';
        IF @LeaveTo IS NULL BEGIN SET @Result = N'There is no approved leave for this student now. Approve the leave first, or choose another purpose.'; RETURN 1; END
        SET @ExpectedReturn = ISNULL(@ExpectedReturn, @LeaveTo);
    END
    ELSE SET @StudentLeaveId = NULL;
    BEGIN TRAN;
    IF EXISTS (SELECT 1 FROM Hostel.StudentMovement WITH (UPDLOCK, HOLDLOCK) WHERE StudentId = @StudentId AND InTime IS NULL)
    BEGIN ROLLBACK; SET @Result = N'This student is already out. Record the check-in first.'; RETURN 1; END
    INSERT INTO Hostel.StudentMovement (StudentId, HostelId, StudentLeaveId, Purpose, OutTime, ExpectedReturn, Remarks, OutUserId, LoginId)
    VALUES (@StudentId, @HostelId, @StudentLeaveId, @Purpose, @OutTime, @ExpectedReturn, NULLIF(LTRIM(RTRIM(@Remarks)), N''), @CreatedUserId, @LoginId);
    SET @MovementId = SCOPE_IDENTITY();
    COMMIT;
    SET @Result = N'Check-out recorded.';
    RETURN 0;
END
GO

IF OBJECT_ID(N'Hostel.MergeMovementIn', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.MergeMovementIn AS SELECT 1'
GO
ALTER PROCEDURE [Hostel].[MergeMovementIn] ( @MovementId INT, @InTime DATETIME = NULL, @Remarks NVARCHAR(300) = NULL, @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Out DATETIME, @In DATETIME;
    SET @InTime = ISNULL(@InTime, GETDATE());
    SELECT @Out = OutTime, @In = InTime FROM Hostel.StudentMovement WHERE MovementId = @MovementId;
    IF @Out IS NULL BEGIN SET @Result = N'Record not found.'; RETURN 1; END
    IF @In IS NOT NULL BEGIN SET @Result = N'The return is already recorded.'; RETURN 1; END
    IF @InTime < @Out BEGIN SET @Result = N'The check-in time cannot be before the check-out time.'; RETURN 1; END
    IF @InTime > DATEADD(MINUTE, 5, GETDATE()) BEGIN SET @Result = N'The check-in time cannot be in the future.'; RETURN 1; END
    UPDATE Hostel.StudentMovement SET InTime = @InTime, InUserId = @CreatedUserId, Remarks = COALESCE(NULLIF(LTRIM(RTRIM(@Remarks)), N''), Remarks), LoginId = @LoginId
    WHERE MovementId = @MovementId AND InTime IS NULL;
    SET @Result = N'Check-in recorded. Welcome back.';
    RETURN 0;
END
GO

/*------------------------------------------------------------------------------------------- dashboard */
IF OBJECT_ID(N'Hostel.FetchDashboardToday', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.FetchDashboardToday AS SELECT 1'
GO
-- Today's figures for the dashboard (per hostel; HostelId NULL row = all hostels).
ALTER PROCEDURE [Hostel].[FetchDashboardToday]
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Today DATE = CAST(GETDATE() AS DATE);
    SELECT H.HostelId,
        (SELECT COUNT(1) FROM Hostel.Visitor V WHERE V.HostelId = H.HostelId AND V.CheckOutTime IS NULL) AS VisitorsInside,
        (SELECT COUNT(1) FROM Hostel.Visitor V WHERE V.HostelId = H.HostelId AND V.CheckInTime >= @Today) AS VisitorsToday,
        (SELECT COUNT(1) FROM Hostel.MaintenanceRequest M WHERE M.HostelId = H.HostelId AND M.Status IN (N'Pending', N'In Progress')) AS OpenMaintenance,
        (SELECT COUNT(1) FROM Hostel.StudentMovement M WHERE M.HostelId = H.HostelId AND M.InTime IS NULL) AS StudentsOut,
        (SELECT COUNT(1) FROM Hostel.StudentLeave L WHERE L.HostelId = H.HostelId AND L.Status = N'Pending') AS PendingStudentLeave,
        (SELECT COUNT(1) FROM Hostel.StudentAttendance T WHERE T.HostelId = H.HostelId AND T.AttendanceDate = @Today AND T.Status = N'Present') AS PresentToday,
        (SELECT COUNT(1) FROM Hostel.StudentAttendance T WHERE T.HostelId = H.HostelId AND T.AttendanceDate = @Today) AS MarkedToday,
        (SELECT COUNT(1) FROM Hostel.DutyRoster D WHERE D.HostelId = H.HostelId AND D.DutyDate = @Today) AS DutiesToday,
        (SELECT COUNT(1) FROM Hostel.Warden W WHERE W.HostelId = H.HostelId AND W.IsActive = 1) AS StaffCount,
        (SELECT COUNT(1) FROM Hostel.WardenLeave L INNER JOIN Hostel.Warden W ON W.WardenId = L.WardenId WHERE W.HostelId = H.HostelId AND L.Status = N'Pending') AS PendingWardenLeave
    FROM Hostel.HostelMaster H WHERE H.IsActive = 1;
    SET NOCOUNT OFF;
END
GO

/*------------------------------------------------------------------------------------------ chart series */
IF OBJECT_ID(N'Hostel.FetchStaffAttendanceDaily', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.FetchStaffAttendanceDaily AS SELECT 1'
GO
-- Hostel staff attendance per day (for the charts): how many Present / Half Day / Leave / On Duty / Absent, and how many were marked.
-- EXEC Hostel.FetchStaffAttendanceDaily @FromDate = '2026-11-01', @ToDate = '2026-11-30'
ALTER PROCEDURE [Hostel].[FetchStaffAttendanceDaily] ( @FromDate DATE, @ToDate DATE )
AS
BEGIN
    SET NOCOUNT ON;
    WITH D AS (SELECT @FromDate AS Day UNION ALL SELECT DATEADD(DAY, 1, Day) FROM D WHERE Day < @ToDate)
    SELECT D.Day AS AttendanceDate,
           SUM(CASE WHEN A.Status = N'Present' THEN 1 ELSE 0 END) AS Present, SUM(CASE WHEN A.Status = N'Half Day' THEN 1 ELSE 0 END) AS HalfDay,
           SUM(CASE WHEN A.Status = N'Leave' THEN 1 ELSE 0 END) AS Leave, SUM(CASE WHEN A.Status = N'On Duty' THEN 1 ELSE 0 END) AS OnDuty,
           SUM(CASE WHEN A.Status = N'Absent' THEN 1 ELSE 0 END) AS Absent, COUNT(A.HostelStaffAttendanceId) AS Marked,
           (SELECT COUNT(1) FROM Hostel.Warden W WHERE W.IsActive = 1) AS Staff
    FROM D LEFT JOIN Hostel.StaffAttendance A ON A.AttendanceDate = D.Day
    GROUP BY D.Day ORDER BY D.Day
    OPTION (MAXRECURSION 400);
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Hostel.FetchStudentAttendanceDaily', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.FetchStudentAttendanceDaily AS SELECT 1'
GO
-- Hostel student roll call per day (for the charts), with the number of students staying that day.
ALTER PROCEDURE [Hostel].[FetchStudentAttendanceDaily] ( @FromDate DATE, @ToDate DATE )
AS
BEGIN
    SET NOCOUNT ON;
    WITH D AS (SELECT @FromDate AS Day UNION ALL SELECT DATEADD(DAY, 1, Day) FROM D WHERE Day < @ToDate)
    SELECT D.Day AS AttendanceDate,
           SUM(CASE WHEN T.Status = N'Present' THEN 1 ELSE 0 END) AS Present, SUM(CASE WHEN T.Status = N'Leave' THEN 1 ELSE 0 END) AS Leave,
           SUM(CASE WHEN T.Status = N'Out' THEN 1 ELSE 0 END) AS [Out], SUM(CASE WHEN T.Status = N'Absent' THEN 1 ELSE 0 END) AS Absent,
           COUNT(T.HostelAttendanceId) AS Marked,
           (SELECT COUNT(1) FROM Hostel.StudentAllocation A WHERE A.CheckInDate <= D.Day AND (A.CheckOutDate IS NULL OR A.CheckOutDate > D.Day)) AS Staying
    FROM D LEFT JOIN Hostel.StudentAttendance T ON T.AttendanceDate = D.Day
    GROUP BY D.Day ORDER BY D.Day
    OPTION (MAXRECURSION 400);
    SET NOCOUNT OFF;
END
GO