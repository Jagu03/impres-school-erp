/*=========================================================================================================
  Hostel Management, phase 1: hostels, hostel room types, rooms (with beds), student room allocation
  (allocate / vacate / transfer, full history), hostel students, bed availability and the hostel dashboard.
  Own schema "Hostel": school classrooms (SchoolAcad.RoomMaster) and hostel rooms never mix.
  Rules kept here, in one place: one active bed per student, one student per bed, Boys' hostels for boys and
  Girls' hostels for girls, no allocation into a room under maintenance, capacities never exceeded.
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO
IF SCHEMA_ID(N'Hostel') IS NULL EXEC (N'CREATE SCHEMA Hostel');
GO

/*---------------------------------------------------------------------------------------------------- tables */
IF OBJECT_ID(N'[Hostel].[HostelMaster]', N'U') IS NULL
    CREATE TABLE [Hostel].[HostelMaster]
    (
        HostelId            SMALLINT        NOT NULL   IDENTITY(1,1),
        HostelName          NVARCHAR(100)   NOT NULL,
        HostelType          NVARCHAR(10)    NOT NULL,      -- Boys / Girls
        HostelDetails       NVARCHAR(1000)  NULL,
        WardenStaffId       INT             NULL,
        BlockFloorInfo      NVARCHAR(200)   NULL,          -- e.g. "Block A, floors 1-3"
        Capacity            SMALLINT        NOT NULL,      -- students the hostel can take
        Facilities          NVARCHAR(1000)  NULL,
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__HostelMaster                PRIMARY KEY (HostelId),
        CONSTRAINT  UK__HostelMaster__HostelName    UNIQUE (HostelName),
        CONSTRAINT  CK__HostelMaster__HostelType    CHECK (HostelType IN (N'Boys', N'Girls')),
        CONSTRAINT  FK__HostelMaster__Warden        FOREIGN KEY (WardenStaffId) REFERENCES Staff.BasicInfo(StaffId),
        CONSTRAINT  FK__HostelMaster__CreatedUserId FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId)
    )
GO
IF OBJECT_ID(N'[Hostel].[RoomType]', N'U') IS NULL
    CREATE TABLE [Hostel].[RoomType]
    (
        HostelRoomTypeId    TINYINT         NOT NULL   IDENTITY(1,1),
        RoomTypeName        NVARCHAR(50)    NOT NULL,      -- Single AC / Single Non-AC / Double Sharing ...
        Configuration       NVARCHAR(300)   NULL,          -- e.g. "2 beds, 2 cupboards, 1 table"
        HasAC               BIT             NOT NULL   DEFAULT 0,
        HasWifi             BIT             NOT NULL   DEFAULT 0,
        HasTV               BIT             NOT NULL   DEFAULT 0,
        HasStudyDesk        BIT             NOT NULL   DEFAULT 0,
        HasWardrobe         BIT             NOT NULL   DEFAULT 0,
        HasAttachedBathroom BIT             NOT NULL   DEFAULT 0,
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__HostelRoomType              PRIMARY KEY (HostelRoomTypeId),
        CONSTRAINT  UK__HostelRoomType__Name        UNIQUE (RoomTypeName),
        CONSTRAINT  FK__HostelRoomType__CreatedUser FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId)
    )
GO
-- beds of a room of this type (shown with the facilities on Hostel Room Types)
IF COL_LENGTH(N'Hostel.RoomType', N'BedCount') IS NULL ALTER TABLE Hostel.RoomType ADD BedCount TINYINT NULL;
GO
IF OBJECT_ID(N'[Hostel].[Room]', N'U') IS NULL
    CREATE TABLE [Hostel].[Room]
    (
        HostelRoomId        INT             NOT NULL   IDENTITY(1,1),
        HostelId            SMALLINT        NOT NULL,
        RoomNo              NVARCHAR(20)    NOT NULL,
        BlockFloor          NVARCHAR(50)    NULL,          -- e.g. "Block A / Floor 1"
        HostelRoomTypeId    TINYINT         NOT NULL,
        Capacity            TINYINT         NOT NULL,      -- beds; bed numbers 1..Capacity
        RoomDetails         NVARCHAR(500)   NULL,
        Facilities          NVARCHAR(500)   NULL,
        RoomStatus          NVARCHAR(20)    NOT NULL   DEFAULT N'Available',   -- Available / Maintenance (Occupied is worked out)
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__HostelRoom                  PRIMARY KEY (HostelRoomId),
        CONSTRAINT  UK__HostelRoom__HostelRoomNo    UNIQUE (HostelId, RoomNo),
        CONSTRAINT  CK__HostelRoom__Status          CHECK (RoomStatus IN (N'Available', N'Maintenance')),
        CONSTRAINT  CK__HostelRoom__Capacity        CHECK (Capacity BETWEEN 1 AND 20),
        CONSTRAINT  FK__HostelRoom__Hostel          FOREIGN KEY (HostelId) REFERENCES Hostel.HostelMaster(HostelId),
        CONSTRAINT  FK__HostelRoom__RoomType        FOREIGN KEY (HostelRoomTypeId) REFERENCES Hostel.RoomType(HostelRoomTypeId),
        CONSTRAINT  FK__HostelRoom__CreatedUserId   FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId)
    )
GO
IF OBJECT_ID(N'[Hostel].[Bed]', N'U') IS NULL
    CREATE TABLE [Hostel].[Bed]
    (
        BedId               INT             NOT NULL   IDENTITY(1,1),
        HostelRoomId        INT             NOT NULL,
        BedNo               TINYINT         NOT NULL,
        IsActive            BIT             NOT NULL   DEFAULT 1,      -- 0 = above the room's current capacity
        CONSTRAINT  PK__HostelBed               PRIMARY KEY (BedId),
        CONSTRAINT  UK__HostelBed__RoomBed      UNIQUE (HostelRoomId, BedNo),
        CONSTRAINT  FK__HostelBed__Room         FOREIGN KEY (HostelRoomId) REFERENCES Hostel.Room(HostelRoomId)
    )
GO
IF OBJECT_ID(N'[Hostel].[StudentAllocation]', N'U') IS NULL
    CREATE TABLE [Hostel].[StudentAllocation]
    (
        AllocationId        INT             NOT NULL   IDENTITY(1,1),
        StudentId           INT             NOT NULL,
        BedId               INT             NOT NULL,
        CheckInDate         DATE            NOT NULL,
        CheckOutDate        DATE            NULL,
        Status              NVARCHAR(20)    NOT NULL   DEFAULT N'Allocated',   -- Allocated / Vacated / Transferred
        TransferredToId     INT             NULL,                              -- the new allocation after a transfer
        Remarks             NVARCHAR(500)   NULL,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__HostelAllocation            PRIMARY KEY (AllocationId),
        CONSTRAINT  CK__HostelAllocation__Status    CHECK (Status IN (N'Allocated', N'Vacated', N'Transferred')),
        CONSTRAINT  CK__HostelAllocation__Dates     CHECK (CheckOutDate IS NULL OR CheckOutDate >= CheckInDate),
        CONSTRAINT  FK__HostelAllocation__Student   FOREIGN KEY (StudentId) REFERENCES SchoolAcad.StudAdmnInfo(StudentId),
        CONSTRAINT  FK__HostelAllocation__Bed       FOREIGN KEY (BedId) REFERENCES Hostel.Bed(BedId),
        CONSTRAINT  FK__HostelAllocation__CreatedUser FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId)
    )
GO
-- the database itself refuses a second active bed for a student, or a second student in a bed
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX__HostelAllocation__ActiveStudent')
    CREATE UNIQUE INDEX UX__HostelAllocation__ActiveStudent ON Hostel.StudentAllocation (StudentId) WHERE Status = N'Allocated';
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX__HostelAllocation__ActiveBed')
    CREATE UNIQUE INDEX UX__HostelAllocation__ActiveBed ON Hostel.StudentAllocation (BedId) WHERE Status = N'Allocated';
GO
-- A free bed held for a student (or a named new admission) until a date (Bed Availability). Past ReservedUntil it counts as free.
IF OBJECT_ID(N'[Hostel].[BedReservation]', N'U') IS NULL
    CREATE TABLE [Hostel].[BedReservation]
    (
        ReservationId       INT             NOT NULL   IDENTITY(1,1),
        BedId               INT             NOT NULL,
        StudentId           INT             NULL,          -- an admitted student, or NULL with ReservedFor (e.g. a new admission)
        ReservedFor         NVARCHAR(100)   NULL,
        ReservedUntil       DATE            NOT NULL,
        Reason              NVARCHAR(300)   NULL,
        Status              NVARCHAR(12)    NOT NULL   DEFAULT N'Active',   -- Active / Released / Allocated
        ClosedRemarks       NVARCHAR(300)   NULL,
        ClosedUserId        SMALLINT        NULL,
        ClosedDateTime      DATETIME        NULL,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__HostelBedReservation            PRIMARY KEY (ReservationId),
        CONSTRAINT  CK__HostelBedReservation__Status    CHECK (Status IN (N'Active', N'Released', N'Allocated')),
        CONSTRAINT  CK__HostelBedReservation__Who       CHECK (StudentId IS NOT NULL OR ReservedFor IS NOT NULL),
        CONSTRAINT  FK__HostelBedReservation__Bed       FOREIGN KEY (BedId) REFERENCES Hostel.Bed(BedId),
        CONSTRAINT  FK__HostelBedReservation__Student   FOREIGN KEY (StudentId) REFERENCES SchoolAcad.StudAdmnInfo(StudentId)
    )
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX__HostelBedReservation__ActiveBed')
    CREATE UNIQUE INDEX UX__HostelBedReservation__ActiveBed ON Hostel.BedReservation (BedId) WHERE Status = N'Active';
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX__HostelBedReservation__ActiveStudent')
    CREATE UNIQUE INDEX UX__HostelBedReservation__ActiveStudent ON Hostel.BedReservation (StudentId) WHERE Status = N'Active' AND StudentId IS NOT NULL;
GO

/*------------------------------------------------------------------------------------------ shared views */
IF OBJECT_ID(N'Hostel.StudentBasic', N'V') IS NULL EXEC sp_executesql N'CREATE VIEW Hostel.StudentBasic AS SELECT 1 AS X'
GO
-- A student's name, admission number, gender and current class-section / roll number (no DOB, phone or address).
ALTER VIEW [Hostel].[StudentBasic]
AS
SELECT S.StudentId, S.AdmissionNo, S.Gender, S.StudentStatus, S.IsActive, S.PhotoPath,
       LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.MiddleName + N' ', N''), ISNULL(S.LastName, N'')))) AS StudentName,
       C.ClassName, CONCAT(C.ClassName, N' - ', SM.SectionName) AS ClassSectionName, E.RollNo
FROM SchoolAcad.StudAdmnInfo S
LEFT JOIN SchoolAcad.StudentClassEnrollment E ON E.StudentId = S.StudentId AND E.IsCurrent = 1
LEFT JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = E.ClassSectionAllotmentId
LEFT JOIN SchoolAcad.ClassMaster C ON C.ClassId = CSA.ClassId
LEFT JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CSA.SectionId;
GO

IF OBJECT_ID(N'Hostel.BedDetail', N'V') IS NULL EXEC sp_executesql N'CREATE VIEW Hostel.BedDetail AS SELECT 1 AS X'
GO
-- Every bed with its room, room type and hostel.
ALTER VIEW [Hostel].[BedDetail]
AS
SELECT B.BedId, B.BedNo, B.IsActive AS BedActive, R.HostelRoomId, R.RoomNo, R.BlockFloor, R.Capacity AS RoomCapacity, R.RoomStatus AS StoredRoomStatus,
       R.IsActive AS RoomActive, RT.HostelRoomTypeId, RT.RoomTypeName, H.HostelId, H.HostelName, H.HostelType, H.IsActive AS HostelActive
FROM Hostel.Bed B
INNER JOIN Hostel.Room R ON R.HostelRoomId = B.HostelRoomId
INNER JOIN Hostel.RoomType RT ON RT.HostelRoomTypeId = R.HostelRoomTypeId
INNER JOIN Hostel.HostelMaster H ON H.HostelId = R.HostelId;
GO

/*----------------------------------------------------------------------------------------------- hostels */
IF OBJECT_ID(N'Hostel.FetchHostelMaster', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.FetchHostelMaster AS SELECT 1'
GO
-- EXEC Hostel.FetchHostelMaster @ActiveOnly = 0
ALTER PROCEDURE [Hostel].[FetchHostelMaster] ( @ActiveOnly BIT = 1 )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT H.HostelId, H.HostelName, H.HostelType, CONCAT(H.HostelName, N' (', H.HostelType, N')') AS HostelDisplayName, H.HostelDetails,
           H.WardenStaffId, LTRIM(RTRIM(CONCAT(W.FirstName, N' ', ISNULL(W.LastName, N'')))) AS WardenName, H.BlockFloorInfo, H.Capacity, H.Facilities,
           ISNULL(X.Rooms, 0) AS Rooms, ISNULL(X.Beds, 0) AS Beds, ISNULL(X.Occupied, 0) AS OccupiedStudents,
           ISNULL(X.FreeBeds, 0) AS FreeBeds, H.IsActive, H.CreatedUserId, H.ModifiedUserId, H.ModifiedDateTime
    FROM Hostel.HostelMaster H
    LEFT JOIN Staff.BasicInfo W ON W.StaffId = H.WardenStaffId
    OUTER APPLY (
        SELECT COUNT(DISTINCT R.HostelRoomId) AS Rooms, SUM(CASE WHEN B.IsActive = 1 AND R.IsActive = 1 THEN 1 ELSE 0 END) AS Beds,
               SUM(CASE WHEN A.AllocationId IS NOT NULL THEN 1 ELSE 0 END) AS Occupied,
               -- free = can be given now: not taken and not in a room under maintenance (same as the dashboard tile)
               SUM(CASE WHEN B.IsActive = 1 AND A.AllocationId IS NULL AND R.RoomStatus = N'Available' THEN 1 ELSE 0 END) AS FreeBeds
        FROM Hostel.Room R
        LEFT JOIN Hostel.Bed B ON B.HostelRoomId = R.HostelRoomId
        LEFT JOIN Hostel.StudentAllocation A ON A.BedId = B.BedId AND A.Status = N'Allocated'
        WHERE R.HostelId = H.HostelId AND R.IsActive = 1
    ) X
    WHERE (@ActiveOnly = 0 OR H.IsActive = 1)
    ORDER BY H.HostelName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Hostel.MergeHostelMaster', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.MergeHostelMaster AS SELECT 1'
GO
ALTER PROCEDURE [Hostel].[MergeHostelMaster]
(
      @EditId         INT = 0
    , @HostelName     NVARCHAR(100)
    , @HostelType     NVARCHAR(10)
    , @HostelDetails  NVARCHAR(1000) = NULL
    , @WardenStaffId  INT = NULL
    , @BlockFloorInfo NVARCHAR(200) = NULL
    , @Capacity       SMALLINT
    , @Facilities     NVARCHAR(1000) = NULL
    , @IsActive       BIT = 1
    , @CreatedUserId  SMALLINT
    , @LoginId        BIGINT = 0
    , @Result         NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    SET @HostelName = LTRIM(RTRIM(ISNULL(@HostelName, N'')));
    DECLARE @Occupied INT = 0, @RoomBeds INT = 0, @OldType NVARCHAR(10);

    IF @HostelName = N'' BEGIN SET @Result = N'Hostel name is required.'; RETURN 1; END
    IF ISNULL(@HostelType, N'') NOT IN (N'Boys', N'Girls') BEGIN SET @Result = N'Hostel type must be Boys or Girls.'; RETURN 1; END
    IF ISNULL(@Capacity, 0) <= 0 BEGIN SET @Result = N'Student capacity must be greater than zero.'; RETURN 1; END
    IF @WardenStaffId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM Staff.BasicInfo WHERE StaffId = @WardenStaffId AND IsActive = 1)
    BEGIN SET @Result = N'The selected warden is not an active staff member.'; RETURN 1; END

    BEGIN TRAN;
    IF EXISTS (SELECT 1 FROM Hostel.HostelMaster WITH (UPDLOCK, HOLDLOCK) WHERE HostelName = @HostelName AND HostelId <> @EditId)
    BEGIN ROLLBACK; SET @Result = N'A hostel with this name already exists.'; RETURN 1; END

    IF @EditId <> 0
    BEGIN
        SELECT @OldType = HostelType FROM Hostel.HostelMaster WITH (UPDLOCK) WHERE HostelId = @EditId;
        IF @OldType IS NULL BEGIN ROLLBACK; SET @Result = N'Hostel record not found.'; RETURN 1; END
        SELECT @Occupied = COUNT(1) FROM Hostel.StudentAllocation A INNER JOIN Hostel.BedDetail D ON D.BedId = A.BedId WHERE A.Status = N'Allocated' AND D.HostelId = @EditId;
        SELECT @RoomBeds = ISNULL(SUM(Capacity), 0) FROM Hostel.Room WHERE HostelId = @EditId AND IsActive = 1;
        IF @Occupied > 0 AND @OldType <> @HostelType BEGIN ROLLBACK; SET @Result = CONCAT(N'The hostel type cannot change while ', @Occupied, N' student(s) stay in it.'); RETURN 1; END
        IF @Occupied > 0 AND @IsActive = 0 BEGIN ROLLBACK; SET @Result = CONCAT(N'Vacate or transfer the ', @Occupied, N' student(s) before making this hostel inactive.'); RETURN 1; END
        IF @Capacity < @RoomBeds BEGIN ROLLBACK; SET @Result = CONCAT(N'The rooms of this hostel already have ', @RoomBeds, N' beds; the capacity cannot be less.'); RETURN 1; END
    END

    IF @EditId = 0
    BEGIN
        INSERT INTO Hostel.HostelMaster (HostelName, HostelType, HostelDetails, WardenStaffId, BlockFloorInfo, Capacity, Facilities, IsActive, CreatedUserId, LoginId)
        VALUES (@HostelName, @HostelType, NULLIF(LTRIM(RTRIM(@HostelDetails)), N''), @WardenStaffId, NULLIF(LTRIM(RTRIM(@BlockFloorInfo)), N''), @Capacity,
                NULLIF(LTRIM(RTRIM(@Facilities)), N''), ISNULL(@IsActive, 1), @CreatedUserId, @LoginId);
        SET @Result = N'Hostel saved successfully.';
    END
    ELSE
    BEGIN
        UPDATE Hostel.HostelMaster SET HostelName = @HostelName, HostelType = @HostelType, HostelDetails = NULLIF(LTRIM(RTRIM(@HostelDetails)), N''),
               WardenStaffId = @WardenStaffId, BlockFloorInfo = NULLIF(LTRIM(RTRIM(@BlockFloorInfo)), N''), Capacity = @Capacity,
               Facilities = NULLIF(LTRIM(RTRIM(@Facilities)), N''), IsActive = ISNULL(@IsActive, 1),
               ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE HostelId = @EditId;
        SET @Result = N'Hostel updated successfully.';
    END
    COMMIT;
    RETURN 0;
END
GO

/*-------------------------------------------------------------------------------------------- room types */
IF OBJECT_ID(N'Hostel.FetchRoomType', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.FetchRoomType AS SELECT 1'
GO
-- EXEC Hostel.FetchRoomType @ActiveOnly = 0
ALTER PROCEDURE [Hostel].[FetchRoomType] ( @ActiveOnly BIT = 1 )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT T.HostelRoomTypeId, T.RoomTypeName, T.Configuration, T.BedCount, T.HasAC, T.HasWifi, T.HasTV, T.HasStudyDesk, T.HasWardrobe, T.HasAttachedBathroom,
           CONCAT_WS(N', ', CASE WHEN T.HasAC = 1 THEN N'AC' END, CASE WHEN T.HasWifi = 1 THEN N'Wi-Fi' END, CASE WHEN T.HasTV = 1 THEN N'TV' END,
                     CASE WHEN T.HasStudyDesk = 1 THEN N'Study desk' END, CASE WHEN T.HasWardrobe = 1 THEN N'Wardrobe' END,
                     CASE WHEN T.HasAttachedBathroom = 1 THEN N'Attached bathroom' END) AS FacilityList,
           (SELECT COUNT(1) FROM Hostel.Room R WHERE R.HostelRoomTypeId = T.HostelRoomTypeId AND R.IsActive = 1) AS Rooms,
           T.IsActive, T.CreatedUserId, T.ModifiedUserId, T.ModifiedDateTime
    FROM Hostel.RoomType T
    WHERE (@ActiveOnly = 0 OR T.IsActive = 1)
    ORDER BY T.RoomTypeName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Hostel.MergeRoomType', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.MergeRoomType AS SELECT 1'
GO
ALTER PROCEDURE [Hostel].[MergeRoomType]
(
      @EditId              INT = 0
    , @RoomTypeName        NVARCHAR(50)
    , @Configuration       NVARCHAR(300) = NULL
    , @BedCount            TINYINT = NULL
    , @HasAC               BIT = 0
    , @HasWifi             BIT = 0
    , @HasTV               BIT = 0
    , @HasStudyDesk        BIT = 0
    , @HasWardrobe         BIT = 0
    , @HasAttachedBathroom BIT = 0
    , @IsActive            BIT = 1
    , @CreatedUserId       SMALLINT
    , @LoginId             BIGINT = 0
    , @Result              NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @RoomTypeName = LTRIM(RTRIM(ISNULL(@RoomTypeName, N'')));
    IF @RoomTypeName = N'' BEGIN SET @Result = N'Room type name is required.'; RETURN 1; END
    IF @BedCount IS NOT NULL AND @BedCount NOT BETWEEN 1 AND 20 BEGIN SET @Result = N'Number of beds must be between 1 and 20.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM Hostel.RoomType WHERE RoomTypeName = @RoomTypeName AND HostelRoomTypeId <> @EditId)
    BEGIN SET @Result = N'This room type already exists.'; RETURN 1; END
    IF @EditId <> 0 AND ISNULL(@IsActive, 1) = 0 AND EXISTS (SELECT 1 FROM Hostel.Room WHERE HostelRoomTypeId = @EditId AND IsActive = 1)
    BEGIN SET @Result = N'Active rooms use this room type. Change those rooms first.'; RETURN 1; END

    IF @EditId = 0
    BEGIN
        INSERT INTO Hostel.RoomType (RoomTypeName, Configuration, BedCount, HasAC, HasWifi, HasTV, HasStudyDesk, HasWardrobe, HasAttachedBathroom, IsActive, CreatedUserId, LoginId)
        VALUES (@RoomTypeName, NULLIF(LTRIM(RTRIM(@Configuration)), N''), @BedCount, ISNULL(@HasAC, 0), ISNULL(@HasWifi, 0), ISNULL(@HasTV, 0), ISNULL(@HasStudyDesk, 0),
                ISNULL(@HasWardrobe, 0), ISNULL(@HasAttachedBathroom, 0), ISNULL(@IsActive, 1), @CreatedUserId, @LoginId);
        SET @Result = N'Room type saved successfully.';
    END
    ELSE
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM Hostel.RoomType WHERE HostelRoomTypeId = @EditId) BEGIN SET @Result = N'Room type not found.'; RETURN 1; END
        UPDATE Hostel.RoomType SET RoomTypeName = @RoomTypeName, Configuration = NULLIF(LTRIM(RTRIM(@Configuration)), N''), BedCount = @BedCount, HasAC = ISNULL(@HasAC, 0),
               HasWifi = ISNULL(@HasWifi, 0), HasTV = ISNULL(@HasTV, 0), HasStudyDesk = ISNULL(@HasStudyDesk, 0), HasWardrobe = ISNULL(@HasWardrobe, 0),
               HasAttachedBathroom = ISNULL(@HasAttachedBathroom, 0), IsActive = ISNULL(@IsActive, 1),
               ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE HostelRoomTypeId = @EditId;
        SET @Result = N'Room type updated successfully.';
    END
    RETURN 0;
END
GO

/*---------------------------------------------------------------------------------------------- rooms */
IF OBJECT_ID(N'Hostel.FetchRoom', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.FetchRoom AS SELECT 1'
GO
-- RoomStatus shown = Maintenance, Occupied (every bed taken) or Available.
-- EXEC Hostel.FetchRoom @ActiveOnly = 0, @HostelId = NULL
ALTER PROCEDURE [Hostel].[FetchRoom] ( @ActiveOnly BIT = 1, @HostelId SMALLINT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT R.HostelRoomId, R.HostelId, H.HostelName, H.HostelType, R.RoomNo, CONCAT(H.HostelName, N' - Room ', R.RoomNo) AS RoomDisplayName,
           R.BlockFloor, R.HostelRoomTypeId, T.RoomTypeName, R.Capacity, R.RoomDetails, R.Facilities,
           CASE WHEN R.RoomStatus = N'Maintenance' THEN N'Maintenance' WHEN ISNULL(O.Occupied, 0) >= R.Capacity THEN N'Occupied' ELSE N'Available' END AS RoomStatus,
           ISNULL(O.Occupied, 0) AS OccupiedBeds, R.Capacity - ISNULL(O.Occupied, 0) AS FreeBeds,
           R.IsActive, R.CreatedUserId, R.ModifiedUserId, R.ModifiedDateTime
    FROM Hostel.Room R
    INNER JOIN Hostel.HostelMaster H ON H.HostelId = R.HostelId
    INNER JOIN Hostel.RoomType T ON T.HostelRoomTypeId = R.HostelRoomTypeId
    OUTER APPLY (SELECT COUNT(1) AS Occupied FROM Hostel.Bed B INNER JOIN Hostel.StudentAllocation A ON A.BedId = B.BedId AND A.Status = N'Allocated'
                 WHERE B.HostelRoomId = R.HostelRoomId) O
    WHERE (@ActiveOnly = 0 OR R.IsActive = 1) AND (@HostelId IS NULL OR R.HostelId = @HostelId)
    ORDER BY H.HostelName, R.BlockFloor, R.RoomNo;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Hostel.MergeRoom', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.MergeRoom AS SELECT 1'
GO
-- Saves a room and keeps its beds in step: beds 1..Capacity are active, beds above it are switched off (only when empty).
ALTER PROCEDURE [Hostel].[MergeRoom]
(
      @EditId           INT = 0
    , @HostelId         SMALLINT
    , @RoomNo           NVARCHAR(20)
    , @BlockFloor       NVARCHAR(50) = NULL
    , @HostelRoomTypeId TINYINT
    , @Capacity         TINYINT
    , @RoomDetails      NVARCHAR(500) = NULL
    , @Facilities       NVARCHAR(500) = NULL
    , @RoomStatus       NVARCHAR(20) = N'Available'
    , @IsActive         BIT = 1
    , @CreatedUserId    SMALLINT
    , @LoginId          BIGINT = 0
    , @Result           NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    SET @RoomNo = LTRIM(RTRIM(ISNULL(@RoomNo, N'')));
    -- "Occupied" is worked out from the beds; saving a full room keeps it Available
    IF @RoomStatus = N'Occupied' OR ISNULL(@RoomStatus, N'') = N'' SET @RoomStatus = N'Available';
    DECLARE @HostelCap SMALLINT, @OtherBeds INT, @Occupied INT = 0, @HighBed TINYINT, @OldHostel SMALLINT;

    IF @RoomNo = N'' BEGIN SET @Result = N'Room number is required.'; RETURN 1; END
    IF ISNULL(@Capacity, 0) NOT BETWEEN 1 AND 20 BEGIN SET @Result = N'Room capacity must be between 1 and 20 beds.'; RETURN 1; END
    IF @RoomStatus NOT IN (N'Available', N'Maintenance') BEGIN SET @Result = N'Room status must be Available or Maintenance.'; RETURN 1; END
    IF NOT EXISTS (SELECT 1 FROM Hostel.RoomType WHERE HostelRoomTypeId = @HostelRoomTypeId AND IsActive = 1)
    BEGIN SET @Result = N'Choose an active room type.'; RETURN 1; END

    BEGIN TRAN;
    SELECT @HostelCap = Capacity FROM Hostel.HostelMaster WITH (UPDLOCK, HOLDLOCK) WHERE HostelId = @HostelId AND IsActive = 1;
    IF @HostelCap IS NULL BEGIN ROLLBACK; SET @Result = N'Choose an active hostel.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM Hostel.Room WHERE HostelId = @HostelId AND RoomNo = @RoomNo AND HostelRoomId <> @EditId)
    BEGIN ROLLBACK; SET @Result = N'This room number already exists in the hostel.'; RETURN 1; END

    IF @EditId <> 0
    BEGIN
        SELECT @OldHostel = HostelId FROM Hostel.Room WITH (UPDLOCK) WHERE HostelRoomId = @EditId;
        IF @OldHostel IS NULL BEGIN ROLLBACK; SET @Result = N'Room record not found.'; RETURN 1; END
        SELECT @Occupied = COUNT(1), @HighBed = MAX(B.BedNo) FROM Hostel.Bed B INNER JOIN Hostel.StudentAllocation A ON A.BedId = B.BedId AND A.Status = N'Allocated'
        WHERE B.HostelRoomId = @EditId;
        IF @Occupied > 0 AND @OldHostel <> @HostelId BEGIN ROLLBACK; SET @Result = N'Students stay in this room: it cannot move to another hostel. Transfer them first.'; RETURN 1; END
        IF @Occupied > 0 AND @IsActive = 0 BEGIN ROLLBACK; SET @Result = CONCAT(N'Vacate or transfer the ', @Occupied, N' student(s) before making this room inactive.'); RETURN 1; END
        IF @Occupied > 0 AND @RoomStatus = N'Maintenance' BEGIN ROLLBACK; SET @Result = CONCAT(N'Transfer the ', @Occupied, N' student(s) to another room before putting this room under maintenance.'); RETURN 1; END
        IF @HighBed > @Capacity BEGIN ROLLBACK; SET @Result = CONCAT(N'Bed ', @HighBed, N' is occupied, so the capacity cannot be less than ', @HighBed, N'.'); RETURN 1; END
    END

    SELECT @OtherBeds = ISNULL(SUM(Capacity), 0) FROM Hostel.Room WHERE HostelId = @HostelId AND IsActive = 1 AND HostelRoomId <> @EditId;
    IF ISNULL(@IsActive, 1) = 1 AND @OtherBeds + @Capacity > @HostelCap
    BEGIN ROLLBACK; SET @Result = CONCAT(N'The hostel takes ', @HostelCap, N' students and its other rooms already have ', @OtherBeds, N' beds. Raise the hostel capacity or lower this room''s.'); RETURN 1; END

    IF @EditId = 0
    BEGIN
        INSERT INTO Hostel.Room (HostelId, RoomNo, BlockFloor, HostelRoomTypeId, Capacity, RoomDetails, Facilities, RoomStatus, IsActive, CreatedUserId, LoginId)
        VALUES (@HostelId, @RoomNo, NULLIF(LTRIM(RTRIM(@BlockFloor)), N''), @HostelRoomTypeId, @Capacity, NULLIF(LTRIM(RTRIM(@RoomDetails)), N''),
                NULLIF(LTRIM(RTRIM(@Facilities)), N''), @RoomStatus, ISNULL(@IsActive, 1), @CreatedUserId, @LoginId);
        SET @EditId = SCOPE_IDENTITY();
        SET @Result = CONCAT(N'Room saved successfully with ', @Capacity, N' bed(s).');
    END
    ELSE
    BEGIN
        UPDATE Hostel.Room SET HostelId = @HostelId, RoomNo = @RoomNo, BlockFloor = NULLIF(LTRIM(RTRIM(@BlockFloor)), N''), HostelRoomTypeId = @HostelRoomTypeId,
               Capacity = @Capacity, RoomDetails = NULLIF(LTRIM(RTRIM(@RoomDetails)), N''), Facilities = NULLIF(LTRIM(RTRIM(@Facilities)), N''),
               RoomStatus = @RoomStatus, IsActive = ISNULL(@IsActive, 1), ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE HostelRoomId = @EditId;
        SET @Result = N'Room updated successfully.';
    END

    -- beds 1..Capacity
    ;WITH N AS (SELECT TOP (@Capacity) CAST(ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) AS TINYINT) AS BedNo FROM sys.all_objects)
    INSERT INTO Hostel.Bed (HostelRoomId, BedNo, IsActive)
    SELECT @EditId, N.BedNo, 1 FROM N WHERE NOT EXISTS (SELECT 1 FROM Hostel.Bed B WHERE B.HostelRoomId = @EditId AND B.BedNo = N.BedNo);
    UPDATE Hostel.Bed SET IsActive = CASE WHEN BedNo <= @Capacity THEN 1 ELSE 0 END WHERE HostelRoomId = @EditId;
    COMMIT;
    RETURN 0;
END
GO

/*---------------------------------------------------------------------------------------------- beds */
IF OBJECT_ID(N'Hostel.FetchBeds', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.FetchBeds AS SELECT 1'
GO
-- Every bed of the active rooms with who sleeps there. @FreeOnly = 1: only beds that can be given now
-- (free, room not under maintenance, active hostel), optionally only for one hostel type (Boys / Girls).
-- EXEC Hostel.FetchBeds @HostelId = NULL, @FreeOnly = 0
ALTER PROCEDURE [Hostel].[FetchBeds] ( @HostelId SMALLINT = NULL, @HostelRoomId INT = NULL, @FreeOnly BIT = 0, @HostelType NVARCHAR(10) = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Today DATE = CAST(GETDATE() AS DATE);
    SELECT D.BedId, D.BedNo, D.HostelRoomId, D.RoomNo, D.BlockFloor, D.RoomCapacity, D.RoomTypeName, D.HostelId, D.HostelName, D.HostelType,
           CASE WHEN D.StoredRoomStatus = N'Maintenance' THEN N'Maintenance' WHEN A.AllocationId IS NOT NULL THEN N'Occupied'
                WHEN RV.ReservationId IS NOT NULL THEN N'Reserved' ELSE N'Free' END AS BedStatus,
           CONCAT(D.HostelName, N' / ', ISNULL(D.BlockFloor + N' / ', N''), N'Room ', D.RoomNo, N' / Bed ', D.BedNo, N' (', D.RoomTypeName, N')') AS BedDisplayName,
           A.AllocationId, A.CheckInDate, S.StudentId, S.StudentName, S.AdmissionNo, S.ClassSectionName, S.Gender, S.PhotoPath,
           RV.ReservationId, RV.StudentId AS ReservedStudentId, COALESCE(RS.StudentName, RV.ReservedFor) AS ReservedForName, RS.AdmissionNo AS ReservedAdmissionNo,
           RS.Gender AS ReservedGender, RV.ReservedUntil, RV.Reason AS ReservationReason
    FROM Hostel.BedDetail D
    LEFT JOIN Hostel.StudentAllocation A ON A.BedId = D.BedId AND A.Status = N'Allocated'
    LEFT JOIN Hostel.StudentBasic S ON S.StudentId = A.StudentId
    -- a reservation past its date no longer holds the bed
    LEFT JOIN Hostel.BedReservation RV ON RV.BedId = D.BedId AND RV.Status = N'Active' AND RV.ReservedUntil >= @Today
    LEFT JOIN Hostel.StudentBasic RS ON RS.StudentId = RV.StudentId
    WHERE D.BedActive = 1 AND D.RoomActive = 1 AND D.HostelActive = 1
      AND (@HostelId IS NULL OR D.HostelId = @HostelId)
      AND (@HostelRoomId IS NULL OR D.HostelRoomId = @HostelRoomId)
      AND (@HostelType IS NULL OR D.HostelType = @HostelType)
      AND (@FreeOnly = 0 OR (A.AllocationId IS NULL AND D.StoredRoomStatus = N'Available' AND RV.ReservationId IS NULL))
    ORDER BY D.HostelName, D.BlockFloor, D.RoomNo, D.BedNo;
    SET NOCOUNT OFF;
END
GO

/*------------------------------------------------------------------------------------------ allocation */
IF OBJECT_ID(N'Hostel.FetchStudentCandidates', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.FetchStudentCandidates AS SELECT 1'
GO
-- Active students without a hostel bed, matching a name or admission number (at most 50).
ALTER PROCEDURE [Hostel].[FetchStudentCandidates] ( @Search NVARCHAR(100) = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SET @Search = NULLIF(LTRIM(RTRIM(@Search)), N'');
    SELECT TOP 50 S.StudentId, S.StudentName, S.AdmissionNo, S.Gender, S.PhotoPath, S.ClassName, S.ClassSectionName, S.RollNo,
           CASE S.Gender WHEN N'Male' THEN N'Boys' WHEN N'Female' THEN N'Girls' ELSE NULL END AS HostelType,
           (SELECT StudentType FROM SchoolAcad.StudAdmnInfo X WHERE X.StudentId = S.StudentId) AS StudentType
    FROM Hostel.StudentBasic S
    WHERE S.IsActive = 1 AND S.StudentStatus = N'Active'
      AND NOT EXISTS (SELECT 1 FROM Hostel.StudentAllocation A WHERE A.StudentId = S.StudentId AND A.Status = N'Allocated')
      AND (@Search IS NULL OR S.StudentName LIKE N'%' + @Search + N'%' OR S.AdmissionNo LIKE N'%' + @Search + N'%')
    -- Hostellers still waiting for a bed first
    ORDER BY CASE WHEN (SELECT StudentType FROM SchoolAcad.StudAdmnInfo X WHERE X.StudentId = S.StudentId) = N'Hosteller' THEN 0 ELSE 1 END, S.ClassSectionName, S.RollNo, S.StudentName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Hostel.FetchAllocations', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.FetchAllocations AS SELECT 1'
GO
-- Allocations with student, hostel, room, bed and room type. @Status = 'Allocated' is the list of current hostel students.
-- EXEC Hostel.FetchAllocations @Status = N'Allocated'
ALTER PROCEDURE [Hostel].[FetchAllocations] ( @Status NVARCHAR(20) = NULL, @HostelId SMALLINT = NULL, @StudentId INT = NULL, @AllocationId INT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT A.AllocationId, A.StudentId, S.StudentName, S.AdmissionNo, S.Gender, S.PhotoPath, S.ClassName, S.ClassSectionName, S.RollNo,
           D.HostelId, D.HostelName, D.HostelType, D.BlockFloor, D.HostelRoomId, D.RoomNo, A.BedId, D.BedNo, D.RoomTypeName,
           A.CheckInDate, A.CheckOutDate, A.Status, A.TransferredToId, A.Remarks, A.CreatedDateTime, A.ModifiedDateTime
    FROM Hostel.StudentAllocation A
    INNER JOIN Hostel.StudentBasic S ON S.StudentId = A.StudentId
    INNER JOIN Hostel.BedDetail D ON D.BedId = A.BedId
    WHERE (@Status IS NULL OR A.Status = @Status) AND (@HostelId IS NULL OR D.HostelId = @HostelId)
      AND (@StudentId IS NULL OR A.StudentId = @StudentId) AND (@AllocationId IS NULL OR A.AllocationId = @AllocationId)
    ORDER BY CASE WHEN A.Status = N'Allocated' THEN 0 ELSE 1 END, D.HostelName, D.RoomNo, D.BedNo, A.AllocationId DESC;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Hostel.CheckBedFor', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.CheckBedFor AS SELECT 1'
GO
-- Can this student get this bed? Empty @Problem = yes. Used by allocation and transfer (inside their transaction).
ALTER PROCEDURE [Hostel].[CheckBedFor] ( @StudentId INT, @BedId INT, @Problem NVARCHAR(350) = NULL OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Gender NVARCHAR(10), @Type NVARCHAR(10), @BedActive BIT, @RoomActive BIT, @HostelActive BIT, @RoomStatus NVARCHAR(20);
    SET @Problem = NULL;
    SELECT @Gender = Gender FROM SchoolAcad.StudAdmnInfo WHERE StudentId = @StudentId AND IsActive = 1 AND StudentStatus = N'Active';
    IF @@ROWCOUNT = 0 BEGIN SET @Problem = N'The student is not an active student.'; RETURN; END
    SELECT @Type = HostelType, @BedActive = BedActive, @RoomActive = RoomActive, @HostelActive = HostelActive, @RoomStatus = StoredRoomStatus
    FROM Hostel.BedDetail WHERE BedId = @BedId;
    IF @Type IS NULL OR @BedActive = 0 OR @RoomActive = 0 OR @HostelActive = 0 BEGIN SET @Problem = N'This bed is not available (inactive room or hostel).'; RETURN; END
    IF @RoomStatus = N'Maintenance' BEGIN SET @Problem = N'This room is under maintenance.'; RETURN; END
    IF @Gender = N'Male' AND @Type <> N'Boys' BEGIN SET @Problem = N'A boy can only be given a bed in a Boys'' hostel.'; RETURN; END
    IF @Gender = N'Female' AND @Type <> N'Girls' BEGIN SET @Problem = N'A girl can only be given a bed in a Girls'' hostel.'; RETURN; END
    IF EXISTS (SELECT 1 FROM Hostel.StudentAllocation WITH (UPDLOCK, HOLDLOCK) WHERE BedId = @BedId AND Status = N'Allocated')
    BEGIN SET @Problem = N'This bed is already occupied. Pick a free bed.'; RETURN; END
    -- a reserved bed (reservation not past its date) goes only to the student it is reserved for
    DECLARE @For NVARCHAR(200);
    SELECT @For = COALESCE((SELECT LTRIM(RTRIM(CONCAT(FirstName, N' ', ISNULL(LastName, N'')))) FROM SchoolAcad.StudAdmnInfo WHERE StudentId = R.StudentId), R.ReservedFor)
    FROM Hostel.BedReservation R WITH (UPDLOCK, HOLDLOCK)
    WHERE R.BedId = @BedId AND R.Status = N'Active' AND R.ReservedUntil >= CAST(GETDATE() AS DATE) AND ISNULL(R.StudentId, -1) <> @StudentId;
    IF @For IS NOT NULL BEGIN SET @Problem = CONCAT(N'This bed is reserved for ', @For, N'. Release the reservation in Bed Availability first.'); RETURN; END
END
GO

IF OBJECT_ID(N'Hostel.MergeAllocation', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.MergeAllocation AS SELECT 1'
GO
-- Gives a student a bed.
ALTER PROCEDURE [Hostel].[MergeAllocation]
(
      @StudentId     INT
    , @BedId         INT
    , @CheckInDate   DATE
    , @Remarks       NVARCHAR(500) = NULL
    , @CreatedUserId SMALLINT
    , @LoginId       BIGINT = 0
    , @AllocationId  INT = NULL OUTPUT
    , @Result        NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @Problem NVARCHAR(350), @Existing NVARCHAR(200);
    IF @CheckInDate IS NULL BEGIN SET @Result = N'Enter the check-in date.'; RETURN 1; END
    IF @CheckInDate > DATEADD(DAY, 30, CAST(GETDATE() AS DATE)) BEGIN SET @Result = N'The check-in date can be at most 30 days ahead.'; RETURN 1; END

    BEGIN TRAN;
    SELECT @Existing = CONCAT(D.HostelName, N', room ', D.RoomNo, N', bed ', D.BedNo)
    FROM Hostel.StudentAllocation A WITH (UPDLOCK, HOLDLOCK) INNER JOIN Hostel.BedDetail D ON D.BedId = A.BedId
    WHERE A.StudentId = @StudentId AND A.Status = N'Allocated';
    IF @Existing IS NOT NULL BEGIN ROLLBACK; SET @Result = CONCAT(N'This student already has a bed (', @Existing, N'). Use Transfer to move them.'); RETURN 1; END
    EXEC Hostel.CheckBedFor @StudentId, @BedId, @Problem OUTPUT;
    IF @Problem IS NOT NULL BEGIN ROLLBACK; SET @Result = @Problem; RETURN 1; END

    INSERT INTO Hostel.StudentAllocation (StudentId, BedId, CheckInDate, Status, Remarks, CreatedUserId, LoginId)
    VALUES (@StudentId, @BedId, @CheckInDate, N'Allocated', NULLIF(LTRIM(RTRIM(@Remarks)), N''), @CreatedUserId, @LoginId);
    SET @AllocationId = SCOPE_IDENTITY();
    UPDATE SchoolAcad.StudAdmnInfo SET StudentType = N'Hosteller' WHERE StudentId = @StudentId AND StudentType <> N'Hosteller';
    -- the student's reservation is used (this bed) or no longer needed (another bed)
    UPDATE Hostel.BedReservation SET Status = CASE WHEN BedId = @BedId THEN N'Allocated' ELSE N'Released' END,
           ClosedRemarks = CASE WHEN BedId = @BedId THEN N'Allocated' ELSE N'Student was given another bed' END,
           ClosedUserId = @CreatedUserId, ClosedDateTime = GETDATE()
    WHERE StudentId = @StudentId AND Status = N'Active';
    COMMIT;
    SET @Result = N'Room allocated successfully.';
    RETURN 0;
END
GO

IF OBJECT_ID(N'Hostel.MergeAllocationVacate', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.MergeAllocationVacate AS SELECT 1'
GO
-- The student leaves the hostel: the bed becomes free, the allocation stays in the history as Vacated.
ALTER PROCEDURE [Hostel].[MergeAllocationVacate]
(
      @AllocationId  INT
    , @CheckOutDate  DATE
    , @Remarks       NVARCHAR(500) = NULL
    , @CreatedUserId SMALLINT
    , @LoginId       BIGINT = 0
    , @Result        NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @In DATE, @Status NVARCHAR(20);
    BEGIN TRAN;
    SELECT @In = CheckInDate, @Status = Status FROM Hostel.StudentAllocation WITH (UPDLOCK, HOLDLOCK) WHERE AllocationId = @AllocationId;
    IF @Status IS NULL BEGIN ROLLBACK; SET @Result = N'Allocation not found.'; RETURN 1; END
    IF @Status <> N'Allocated' BEGIN ROLLBACK; SET @Result = CONCAT(N'This allocation is already ', LOWER(@Status), N'.'); RETURN 1; END
    IF @CheckOutDate IS NULL OR @CheckOutDate < @In BEGIN ROLLBACK; SET @Result = N'The check-out date must be on or after the check-in date.'; RETURN 1; END
    IF @CheckOutDate > DATEADD(DAY, 30, CAST(GETDATE() AS DATE)) BEGIN ROLLBACK; SET @Result = N'The check-out date can be at most 30 days ahead.'; RETURN 1; END
    UPDATE SchoolAcad.StudAdmnInfo SET StudentType = N'Day Scholar' WHERE StudentId = (SELECT StudentId FROM Hostel.StudentAllocation WHERE AllocationId = @AllocationId);
    UPDATE Hostel.StudentAllocation SET Status = N'Vacated', CheckOutDate = @CheckOutDate,
           Remarks = COALESCE(NULLIF(LTRIM(RTRIM(@Remarks)), N''), Remarks), ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
    WHERE AllocationId = @AllocationId;
    COMMIT;
    SET @Result = N'Student vacated. The bed is free again; the stay is kept in the history.';
    RETURN 0;
END
GO

IF OBJECT_ID(N'Hostel.MergeAllocationTransfer', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.MergeAllocationTransfer AS SELECT 1'
GO
-- Moves a student to another bed in one step: the old allocation becomes Transferred, a new one starts on the same date.
ALTER PROCEDURE [Hostel].[MergeAllocationTransfer]
(
      @AllocationId    INT
    , @NewBedId        INT
    , @TransferDate    DATE
    , @Remarks         NVARCHAR(500) = NULL
    , @CreatedUserId   SMALLINT
    , @LoginId         BIGINT = 0
    , @NewAllocationId INT = NULL OUTPUT
    , @Result          NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @In DATE, @Status NVARCHAR(20), @StudentId INT, @OldBed INT, @Problem NVARCHAR(350);
    BEGIN TRAN;
    SELECT @In = CheckInDate, @Status = Status, @StudentId = StudentId, @OldBed = BedId
    FROM Hostel.StudentAllocation WITH (UPDLOCK, HOLDLOCK) WHERE AllocationId = @AllocationId;
    IF @Status IS NULL BEGIN ROLLBACK; SET @Result = N'Allocation not found.'; RETURN 1; END
    IF @Status <> N'Allocated' BEGIN ROLLBACK; SET @Result = N'Only a current allocation can be transferred.'; RETURN 1; END
    IF @NewBedId = @OldBed BEGIN ROLLBACK; SET @Result = N'Pick a different bed.'; RETURN 1; END
    IF @TransferDate IS NULL OR @TransferDate < @In BEGIN ROLLBACK; SET @Result = N'The transfer date must be on or after the check-in date.'; RETURN 1; END
    IF @TransferDate > DATEADD(DAY, 30, CAST(GETDATE() AS DATE)) BEGIN ROLLBACK; SET @Result = N'The transfer date can be at most 30 days ahead.'; RETURN 1; END
    EXEC Hostel.CheckBedFor @StudentId, @NewBedId, @Problem OUTPUT;
    IF @Problem IS NOT NULL BEGIN ROLLBACK; SET @Result = @Problem; RETURN 1; END

    UPDATE Hostel.StudentAllocation SET Status = N'Transferred', CheckOutDate = @TransferDate, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
    WHERE AllocationId = @AllocationId;
    INSERT INTO Hostel.StudentAllocation (StudentId, BedId, CheckInDate, Status, Remarks, CreatedUserId, LoginId)
    VALUES (@StudentId, @NewBedId, @TransferDate, N'Allocated', NULLIF(LTRIM(RTRIM(@Remarks)), N''), @CreatedUserId, @LoginId);
    SET @NewAllocationId = SCOPE_IDENTITY();
    UPDATE Hostel.StudentAllocation SET TransferredToId = @NewAllocationId WHERE AllocationId = @AllocationId;
    COMMIT;
    SET @Result = N'Student transferred to the new bed.';
    RETURN 0;
END
GO

/*------------------------------------------------------------------------------------------- dashboard */
IF OBJECT_ID(N'Hostel.FetchDashboard', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.FetchDashboard AS SELECT 1'
GO
-- One row of totals for the active hostels; the per-hostel rows come from FetchHostelMaster.
ALTER PROCEDURE [Hostel].[FetchDashboard]
AS
BEGIN
    SET NOCOUNT ON;
    SELECT
        (SELECT COUNT(1) FROM Hostel.HostelMaster WHERE IsActive = 1) AS Hostels,
        (SELECT ISNULL(SUM(Capacity), 0) FROM Hostel.HostelMaster WHERE IsActive = 1) AS TotalCapacity,
        (SELECT COUNT(1) FROM Hostel.Room R INNER JOIN Hostel.HostelMaster H ON H.HostelId = R.HostelId WHERE R.IsActive = 1 AND H.IsActive = 1) AS Rooms,
        (SELECT COUNT(1) FROM Hostel.Room R INNER JOIN Hostel.HostelMaster H ON H.HostelId = R.HostelId WHERE R.IsActive = 1 AND H.IsActive = 1 AND R.RoomStatus = N'Maintenance') AS MaintenanceRooms,
        (SELECT COUNT(1) FROM Hostel.BedDetail WHERE BedActive = 1 AND RoomActive = 1 AND HostelActive = 1) AS Beds,
        (SELECT COUNT(1) FROM Hostel.StudentAllocation A INNER JOIN Hostel.BedDetail D ON D.BedId = A.BedId WHERE A.Status = N'Allocated') AS OccupiedBeds,
        (SELECT COUNT(1) FROM Hostel.BedDetail D WHERE D.BedActive = 1 AND D.RoomActive = 1 AND D.HostelActive = 1 AND D.StoredRoomStatus = N'Available'
            AND NOT EXISTS (SELECT 1 FROM Hostel.StudentAllocation A WHERE A.BedId = D.BedId AND A.Status = N'Allocated')) AS AvailableBeds,
        (SELECT COUNT(DISTINCT StudentId) FROM Hostel.StudentAllocation WHERE Status = N'Allocated') AS HostelStudents,
        (SELECT COUNT(1) FROM Hostel.StudentAllocation WHERE Status = N'Allocated' AND CheckInDate >= DATEADD(DAY, -30, CAST(GETDATE() AS DATE))) AS CheckInsLast30Days,
        (SELECT COUNT(1) FROM Hostel.StudentAllocation WHERE Status = N'Vacated' AND CheckOutDate >= DATEADD(DAY, -30, CAST(GETDATE() AS DATE))) AS VacatedLast30Days;
    SET NOCOUNT OFF;
END
GO

-- Student Type follows the beds: everyone with a bed is a Hosteller (fixes records made before the field existed)
UPDATE S SET StudentType = N'Hosteller'
FROM SchoolAcad.StudAdmnInfo S
WHERE S.StudentType <> N'Hosteller' AND EXISTS (SELECT 1 FROM Hostel.StudentAllocation A WHERE A.StudentId = S.StudentId AND A.Status = N'Allocated');
GO
