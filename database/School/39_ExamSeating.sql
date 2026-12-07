/*=========================================================================================================
  Exam Seating Allocation (approved 2026-12-07, "User Suggestions for the Exam Seating Allocation Process").
    - Exam Room Layout (SchoolAcad.ExamRoomLayout): each room's desks as rows x columns, 1 to 3 seats per desk,
      and desks that cannot be used. Row 1 is the front (the board); column 1 is on the students' left.
      Desk number = (row - 1) * columns + column.
    - Seating plan (SchoolAcad.ExamSeatingPlan): one per exam date and session (D1), for the class-sections that
      sit together (ExamSeatingPlanClass, in "standard" order) and the rooms used (ExamSeatingPlanRoom, in order).
      Patterns: Desk (two or three standards across each desk: right = 1st standard, left = 2nd, middle = 3rd),
      VerticalMixed (standards alternate down each seat column, like a chessboard) and VerticalSame (one standard
      down each seat column). The API works out the seats (Services/SeatingPlanner.cs) and saves them here;
      every rule about who may sit where is checked again by these procedures.
    - Seats (SchoolAcad.ExamSeatAllocation): plan + room + desk + seat (1 = leftmost). Position: Left / Middle /
      Right (Single when one per desk). A student has one seat per plan and one plan per date and session.
    - Status: Draft -> Published (students see it in My Exam Seat, D5) -> Locked (view only, D6).
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

/*--------------------------------------------------------------------------------------------------- tables */
IF OBJECT_ID(N'SchoolAcad.ExamRoomLayout', N'U') IS NULL
    CREATE TABLE SchoolAcad.ExamRoomLayout
    (
        RoomId           INT            NOT NULL,
        DeskRows         TINYINT        NOT NULL,
        DeskColumns      TINYINT        NOT NULL,
        SeatsPerDesk     TINYINT        NOT NULL DEFAULT 2,
        BlockedDesks     NVARCHAR(400)  NULL,          -- desk numbers not used, e.g. "7,12"
        BlockedSeats     NVARCHAR(1000) NULL,          -- damaged seats as desk-seat, e.g. "3-1,7-2" (seat 1 = left corner)
        Remarks          NVARCHAR(300)  NULL,
        CreatedUserId    SMALLINT       NOT NULL,
        CreatedDateTime  DATETIME       NOT NULL DEFAULT GETDATE(),
        ModifiedUserId   SMALLINT       NULL,
        ModifiedDateTime DATETIME       NULL,
        LoginId          BIGINT         NOT NULL,
        CONSTRAINT PK__ExamRoomLayout__RoomId PRIMARY KEY (RoomId),
        CONSTRAINT CK__ExamRoomLayout__Size CHECK (DeskRows BETWEEN 1 AND 30 AND DeskColumns BETWEEN 1 AND 12 AND SeatsPerDesk BETWEEN 1 AND 3),
        CONSTRAINT FK__ExamRoomLayout__RoomId FOREIGN KEY (RoomId) REFERENCES SchoolAcad.RoomMaster(RoomId)
    );
GO
IF OBJECT_ID(N'SchoolAcad.ExamSeatingPlan', N'U') IS NULL
    CREATE TABLE SchoolAcad.ExamSeatingPlan
    (
        SeatingPlanId    INT            NOT NULL IDENTITY(1,1),
        AcadYearId       TINYINT        NOT NULL,
        TestId           INT            NULL,
        ExamDate         DATE           NOT NULL,
        ExamSession      NVARCHAR(10)   NOT NULL,       -- Morning | Afternoon | Full day
        PlanName         NVARCHAR(100)  NOT NULL,
        Pattern          NVARCHAR(15)   NOT NULL,       -- Desk | VerticalMixed | VerticalSame
        SeatsPerDesk     TINYINT        NOT NULL,
        SortBy           NVARCHAR(5)    NOT NULL DEFAULT N'Roll',   -- Roll | Name
        Status           NVARCHAR(10)   NOT NULL DEFAULT N'Draft',  -- Draft | Published | Locked
        Remarks          NVARCHAR(500)  NULL,
        PublishedUserId  SMALLINT       NULL,
        PublishedDateTime DATETIME      NULL,
        IsActive         BIT            NOT NULL DEFAULT 1,
        CreatedUserId    SMALLINT       NOT NULL,
        CreatedDateTime  DATETIME       NOT NULL DEFAULT GETDATE(),
        ModifiedUserId   SMALLINT       NULL,
        ModifiedDateTime DATETIME       NULL,
        LoginId          BIGINT         NOT NULL,
        CONSTRAINT PK__ExamSeatingPlan__Id PRIMARY KEY (SeatingPlanId),
        CONSTRAINT CK__ExamSeatingPlan__Session CHECK (ExamSession IN (N'Morning', N'Afternoon', N'Full day')),
        CONSTRAINT CK__ExamSeatingPlan__Pattern CHECK (Pattern IN (N'Desk', N'VerticalMixed', N'VerticalSame')),
        CONSTRAINT CK__ExamSeatingPlan__Seats CHECK (SeatsPerDesk BETWEEN 1 AND 3),
        CONSTRAINT CK__ExamSeatingPlan__SortBy CHECK (SortBy IN (N'Roll', N'Name')),
        CONSTRAINT CK__ExamSeatingPlan__Status CHECK (Status IN (N'Draft', N'Published', N'Locked')),
        CONSTRAINT FK__ExamSeatingPlan__AcadYearId FOREIGN KEY (AcadYearId) REFERENCES SchoolAcad.AcademicYear(AcadYearId),
        CONSTRAINT FK__ExamSeatingPlan__TestId FOREIGN KEY (TestId) REFERENCES SchoolAcad.TestMaster(TestId),
        CONSTRAINT FK__ExamSeatingPlan__CreatedUserId FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId)
    );
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX__ExamSeatingPlan__Name')
    CREATE UNIQUE INDEX UX__ExamSeatingPlan__Name ON SchoolAcad.ExamSeatingPlan (ExamDate, ExamSession, PlanName) WHERE IsActive = 1;
GO
IF OBJECT_ID(N'SchoolAcad.ExamSeatingPlanClass', N'U') IS NULL
    CREATE TABLE SchoolAcad.ExamSeatingPlanClass
    (
        SeatingPlanId           INT      NOT NULL,
        ClassSectionAllotmentId INT      NOT NULL,
        GroupOrder              TINYINT  NOT NULL,      -- 1 = first standard (right seat), 2 = second (left), 3 = third (middle)
        CONSTRAINT PK__ExamSeatingPlanClass PRIMARY KEY (SeatingPlanId, ClassSectionAllotmentId),
        CONSTRAINT FK__ExamSeatingPlanClass__Plan FOREIGN KEY (SeatingPlanId) REFERENCES SchoolAcad.ExamSeatingPlan(SeatingPlanId),
        CONSTRAINT FK__ExamSeatingPlanClass__CSA FOREIGN KEY (ClassSectionAllotmentId) REFERENCES SchoolAcad.ClassSectionAllotment(ClassSectionAllotmentId)
    );
GO
IF OBJECT_ID(N'SchoolAcad.ExamSeatingPlanRoom', N'U') IS NULL
    CREATE TABLE SchoolAcad.ExamSeatingPlanRoom
    (
        SeatingPlanId      INT      NOT NULL,
        RoomId             INT      NOT NULL,
        RoomOrder          TINYINT  NOT NULL,
        InvigilatorStaffId INT      NULL,
        CONSTRAINT PK__ExamSeatingPlanRoom PRIMARY KEY (SeatingPlanId, RoomId),
        CONSTRAINT FK__ExamSeatingPlanRoom__Plan FOREIGN KEY (SeatingPlanId) REFERENCES SchoolAcad.ExamSeatingPlan(SeatingPlanId),
        CONSTRAINT FK__ExamSeatingPlanRoom__Room FOREIGN KEY (RoomId) REFERENCES SchoolAcad.RoomMaster(RoomId)
    );
GO
IF OBJECT_ID(N'SchoolAcad.ExamSeatAllocation', N'U') IS NULL
    CREATE TABLE SchoolAcad.ExamSeatAllocation
    (
        SeatAllocationId        INT           NOT NULL IDENTITY(1,1),
        SeatingPlanId           INT           NOT NULL,
        RoomId                  INT           NOT NULL,
        DeskNo                  SMALLINT      NOT NULL,
        DeskRow                 TINYINT       NOT NULL,
        DeskColumn              TINYINT       NOT NULL,
        SeatNo                  TINYINT       NOT NULL,     -- 1 = leftmost seat of the desk
        SeatPosition            NVARCHAR(12)  NOT NULL,     -- Left Corner | Middle | Right Corner | Single
        StudentId               INT           NOT NULL,
        ClassSectionAllotmentId INT           NOT NULL,
        RollNo                  SMALLINT      NULL,         -- as on the day the seats were saved
        CreatedUserId           SMALLINT      NOT NULL,
        CreatedDateTime         DATETIME      NOT NULL DEFAULT GETDATE(),
        LoginId                 BIGINT        NOT NULL,
        CONSTRAINT PK__ExamSeatAllocation__Id PRIMARY KEY (SeatAllocationId),
        CONSTRAINT UK__ExamSeatAllocation__Student UNIQUE (SeatingPlanId, StudentId),
        CONSTRAINT UK__ExamSeatAllocation__Seat UNIQUE (SeatingPlanId, RoomId, DeskNo, SeatNo),
        CONSTRAINT CK__ExamSeatAllocation__Position CHECK (SeatPosition IN (N'Left Corner', N'Middle', N'Right Corner', N'Single')),
        CONSTRAINT FK__ExamSeatAllocation__Plan FOREIGN KEY (SeatingPlanId) REFERENCES SchoolAcad.ExamSeatingPlan(SeatingPlanId),
        CONSTRAINT FK__ExamSeatAllocation__Room FOREIGN KEY (RoomId) REFERENCES SchoolAcad.RoomMaster(RoomId),
        CONSTRAINT FK__ExamSeatAllocation__Student FOREIGN KEY (StudentId) REFERENCES SchoolAcad.StudAdmnInfo(StudentId),
        CONSTRAINT FK__ExamSeatAllocation__CSA FOREIGN KEY (ClassSectionAllotmentId) REFERENCES SchoolAcad.ClassSectionAllotment(ClassSectionAllotmentId)
    );
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX__ExamSeatAllocation__Student')
    CREATE INDEX IX__ExamSeatAllocation__Student ON SchoolAcad.ExamSeatAllocation (StudentId);
GO
-- 2026-12-07: damaged seats, and seat names "Left Corner" / "Right Corner" (databases made before these)
IF COL_LENGTH(N'SchoolAcad.ExamRoomLayout', N'BlockedSeats') IS NULL
    ALTER TABLE SchoolAcad.ExamRoomLayout ADD BlockedSeats NVARCHAR(1000) NULL;
GO
IF COL_LENGTH(N'SchoolAcad.ExamSeatAllocation', N'SeatPosition') < 24
BEGIN
    IF OBJECT_ID(N'SchoolAcad.CK__ExamSeatAllocation__Position', N'C') IS NOT NULL
        ALTER TABLE SchoolAcad.ExamSeatAllocation DROP CONSTRAINT CK__ExamSeatAllocation__Position;
    ALTER TABLE SchoolAcad.ExamSeatAllocation ALTER COLUMN SeatPosition NVARCHAR(12) NOT NULL;
END
GO
IF EXISTS (SELECT 1 FROM SchoolAcad.ExamSeatAllocation WHERE SeatPosition IN (N'Left', N'Right'))
    UPDATE SchoolAcad.ExamSeatAllocation
    SET SeatPosition = CASE SeatPosition WHEN N'Left' THEN N'Left Corner' ELSE N'Right Corner' END
    WHERE SeatPosition IN (N'Left', N'Right');
GO
IF OBJECT_ID(N'SchoolAcad.CK__ExamSeatAllocation__Position', N'C') IS NULL
    ALTER TABLE SchoolAcad.ExamSeatAllocation ADD CONSTRAINT CK__ExamSeatAllocation__Position
        CHECK (SeatPosition IN (N'Left Corner', N'Middle', N'Right Corner', N'Single'));
GO

/*--------------------------------------------------------------------------------------------- functions */
IF OBJECT_ID(N'SchoolAcad.fnSeatPosition', N'FN') IS NULL EXEC sp_executesql N'CREATE FUNCTION SchoolAcad.fnSeatPosition() RETURNS INT AS BEGIN RETURN 0 END'
GO
-- Seat 1 is the leftmost: 1 seat = Single; 2 = Left Corner, Right Corner; 3 = Left Corner, Middle, Right Corner.
ALTER FUNCTION SchoolAcad.fnSeatPosition (@SeatNo TINYINT, @SeatsPerDesk TINYINT)
RETURNS NVARCHAR(12)
AS
BEGIN
    RETURN CASE WHEN @SeatsPerDesk = 1 THEN N'Single'
                WHEN @SeatNo = 1 THEN N'Left Corner'
                WHEN @SeatNo = @SeatsPerDesk THEN N'Right Corner'
                ELSE N'Middle' END;
END
GO

/*------------------------------------------------------------------------------------------- room layout */
IF OBJECT_ID(N'SchoolAcad.FetchExamRoomLayout', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchExamRoomLayout AS SELECT 1'
GO
-- Every active room with its exam desk layout (when set) and the seats it gives.
-- EXEC SchoolAcad.FetchExamRoomLayout
ALTER PROCEDURE [SchoolAcad].[FetchExamRoomLayout] ( @RoomId INT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT R.RoomId, R.RoomNo, R.RoomName, R.BuildingName, R.FloorNo, R.Capacity, R.RoomStatus, T.RoomTypeName,
           CONCAT(R.RoomNo, CASE WHEN R.RoomName IS NULL THEN N'' ELSE CONCAT(N' - ', R.RoomName) END) AS RoomDisplayName,
           CAST(CASE WHEN L.RoomId IS NULL THEN 0 ELSE 1 END AS BIT) AS HasLayout,
           L.DeskRows, L.DeskColumns, L.SeatsPerDesk, L.BlockedDesks, L.BlockedSeats, L.Remarks,
           (SELECT COUNT(1) FROM STRING_SPLIT(ISNULL(L.BlockedSeats, N''), N',') V WHERE CHARINDEX(N'-', V.value) > 1) AS DamagedSeats,
           ISNULL(L.DeskRows * L.DeskColumns - (SELECT COUNT(DISTINCT TRY_CAST(V.value AS INT)) FROM STRING_SPLIT(ISNULL(L.BlockedDesks, N''), N',') V
                                                 WHERE TRY_CAST(V.value AS INT) BETWEEN 1 AND L.DeskRows * L.DeskColumns), 0) AS Desks,
           (SELECT COUNT(1) FROM SchoolAcad.ExamSeatingPlanRoom PR INNER JOIN SchoolAcad.ExamSeatingPlan P ON P.SeatingPlanId = PR.SeatingPlanId AND P.IsActive = 1
             WHERE PR.RoomId = R.RoomId AND P.ExamDate >= CAST(GETDATE() AS DATE)) AS UpcomingPlans,
           L.ModifiedDateTime
    FROM SchoolAcad.RoomMaster R
    INNER JOIN SchoolAcad.RoomTypeMaster T ON T.RoomTypeId = R.RoomTypeId
    LEFT JOIN SchoolAcad.ExamRoomLayout L ON L.RoomId = R.RoomId
    WHERE R.IsActive = 1 AND (@RoomId IS NULL OR R.RoomId = @RoomId)
    ORDER BY R.BuildingName, R.FloorNo, R.RoomNo;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.MergeExamRoomLayout', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeExamRoomLayout AS SELECT 1'
GO
-- Sets a room's desks, the desks not used and the damaged seats ("desk-seat", seat 1 = left corner).
-- Refused when a saved seat of a plan would fall outside the new layout, or a seat of an upcoming plan is on a desk / seat marked not usable.
ALTER PROCEDURE [SchoolAcad].[MergeExamRoomLayout]
(
      @RoomId INT, @DeskRows TINYINT, @DeskColumns TINYINT, @SeatsPerDesk TINYINT, @BlockedDesks NVARCHAR(400) = NULL, @Remarks NVARCHAR(300) = NULL
    , @BlockedSeats NVARCHAR(1000) = NULL
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.RoomMaster WHERE RoomId = @RoomId AND IsActive = 1) BEGIN SET @Result = N'Room not found.'; RETURN 1; END
    IF ISNULL(@DeskRows, 0) NOT BETWEEN 1 AND 30 BEGIN SET @Result = N'Rows of desks must be 1 to 30.'; RETURN 1; END
    IF ISNULL(@DeskColumns, 0) NOT BETWEEN 1 AND 12 BEGIN SET @Result = N'Desks in a row must be 1 to 12.'; RETURN 1; END
    IF ISNULL(@SeatsPerDesk, 0) NOT BETWEEN 1 AND 3 BEGIN SET @Result = N'Seats per desk must be 1, 2 or 3.'; RETURN 1; END

    DECLARE @Max INT = @DeskRows * @DeskColumns;
    DECLARE @Blocked TABLE (DeskNo INT PRIMARY KEY);
    INSERT INTO @Blocked (DeskNo)
    SELECT DISTINCT TRY_CAST(LTRIM(RTRIM(value)) AS INT) FROM STRING_SPLIT(ISNULL(@BlockedDesks, N''), N',')
    WHERE LTRIM(RTRIM(value)) <> N'' AND TRY_CAST(LTRIM(RTRIM(value)) AS INT) IS NOT NULL;
    IF EXISTS (SELECT 1 FROM @Blocked WHERE DeskNo NOT BETWEEN 1 AND @Max)
    BEGIN SET @Result = CONCAT(N'Blocked desks must be desk numbers 1 to ', @Max, N'.'); RETURN 1; END
    IF (SELECT COUNT(1) FROM @Blocked) >= @Max BEGIN SET @Result = N'At least one desk must be usable.'; RETURN 1; END
    SET @BlockedDesks = (SELECT STRING_AGG(CAST(DeskNo AS NVARCHAR(10)), N',') WITHIN GROUP (ORDER BY DeskNo) FROM @Blocked);

    -- damaged seats: "desk-seat" pairs on usable desks only
    DECLARE @Damaged TABLE (DeskNo INT NOT NULL, SeatNo INT NOT NULL, PRIMARY KEY (DeskNo, SeatNo));
    INSERT INTO @Damaged (DeskNo, SeatNo)
    SELECT DISTINCT Y.D, Y.S
    FROM (SELECT TRY_CAST(LEFT(X.V, CASE WHEN CHARINDEX(N'-', X.V) > 1 THEN CHARINDEX(N'-', X.V) - 1 ELSE 0 END) AS INT) AS D,
                 TRY_CAST(SUBSTRING(X.V, CHARINDEX(N'-', X.V) + 1, 10) AS INT) AS S
          FROM (SELECT LTRIM(RTRIM(value)) AS V FROM STRING_SPLIT(ISNULL(@BlockedSeats, N''), N',')) X) Y
    WHERE Y.D BETWEEN 1 AND @Max AND Y.S BETWEEN 1 AND @SeatsPerDesk AND Y.D NOT IN (SELECT DeskNo FROM @Blocked);
    DECLARE @Usable INT = (@Max - (SELECT COUNT(1) FROM @Blocked)) * @SeatsPerDesk - (SELECT COUNT(1) FROM @Damaged);
    IF @Usable < 1 BEGIN SET @Result = N'At least one seat must be usable.'; RETURN 1; END
    SET @BlockedSeats = (SELECT STRING_AGG(CONCAT(DeskNo, N'-', SeatNo), N',') WITHIN GROUP (ORDER BY DeskNo, SeatNo) FROM @Damaged);

    DECLARE @Clash NVARCHAR(150) =
        (SELECT TOP 1 CONCAT(P.PlanName, N' (', FORMAT(P.ExamDate, N'dd/MM/yyyy'), N')')
         FROM SchoolAcad.ExamSeatAllocation A
         INNER JOIN SchoolAcad.ExamSeatingPlan P ON P.SeatingPlanId = A.SeatingPlanId AND P.IsActive = 1
         WHERE A.RoomId = @RoomId
           AND (A.DeskRow > @DeskRows OR A.DeskColumn > @DeskColumns OR A.SeatNo > @SeatsPerDesk
                OR (A.DeskRow - 1) * @DeskColumns + A.DeskColumn <> A.DeskNo)
         ORDER BY P.ExamDate DESC);
    IF @Clash IS NOT NULL
    BEGIN SET @Result = CONCAT(N'Seats of the plan ', @Clash, N' are on desks this change removes. Move them or delete that plan first.'); RETURN 1; END
    SET @Clash =
        (SELECT TOP 1 CONCAT(P.PlanName, N' (', FORMAT(P.ExamDate, N'dd/MM/yyyy'), N'), desk ', A.DeskNo)
         FROM SchoolAcad.ExamSeatAllocation A
         INNER JOIN SchoolAcad.ExamSeatingPlan P ON P.SeatingPlanId = A.SeatingPlanId AND P.IsActive = 1 AND P.ExamDate >= CAST(GETDATE() AS DATE)
         WHERE A.RoomId = @RoomId
           AND (A.DeskNo IN (SELECT DeskNo FROM @Blocked) OR EXISTS (SELECT 1 FROM @Damaged X WHERE X.DeskNo = A.DeskNo AND X.SeatNo = A.SeatNo))
         ORDER BY P.ExamDate);
    IF @Clash IS NOT NULL
    BEGIN SET @Result = CONCAT(N'A student of the plan ', @Clash, N' sits on a desk or seat you marked not usable. Move the student in Seating Allocation first.'); RETURN 1; END

    SET @Remarks = NULLIF(LTRIM(RTRIM(ISNULL(@Remarks, N''))), N'');
    IF EXISTS (SELECT 1 FROM SchoolAcad.ExamRoomLayout WHERE RoomId = @RoomId)
        UPDATE SchoolAcad.ExamRoomLayout
        SET DeskRows = @DeskRows, DeskColumns = @DeskColumns, SeatsPerDesk = @SeatsPerDesk, BlockedDesks = @BlockedDesks, BlockedSeats = @BlockedSeats,
            Remarks = @Remarks, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE RoomId = @RoomId;
    ELSE
        INSERT INTO SchoolAcad.ExamRoomLayout (RoomId, DeskRows, DeskColumns, SeatsPerDesk, BlockedDesks, BlockedSeats, Remarks, CreatedUserId, LoginId)
        VALUES (@RoomId, @DeskRows, @DeskColumns, @SeatsPerDesk, @BlockedDesks, @BlockedSeats, @Remarks, @CreatedUserId, @LoginId);
    SET @Result = CONCAT(N'Layout saved: ', @Max - (SELECT COUNT(1) FROM @Blocked), N' desks, ', @Usable, N' usable seats',
                         CASE WHEN (SELECT COUNT(1) FROM @Damaged) > 0 THEN CONCAT(N' (', (SELECT COUNT(1) FROM @Damaged), N' damaged)') ELSE N'' END, N'.');
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*----------------------------------------------------------------------------------------------- plans */
IF OBJECT_ID(N'SchoolAcad.FetchExamSeatingPlans', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchExamSeatingPlans AS SELECT 1'
GO
-- Seating plans between two dates (or one plan), with the classes, rooms and how many are seated.
ALTER PROCEDURE [SchoolAcad].[FetchExamSeatingPlans] ( @FromDate DATE = NULL, @ToDate DATE = NULL, @SeatingPlanId INT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT P.SeatingPlanId, P.AcadYearId, Y.YearName, P.TestId, T.TestName, P.ExamDate, P.ExamSession, P.PlanName, P.Pattern, P.SeatsPerDesk, P.SortBy,
           P.Status, P.Remarks, P.PublishedDateTime, P.CreatedDateTime, P.ModifiedDateTime,
           (SELECT COUNT(1) FROM SchoolAcad.ExamSeatAllocation A WHERE A.SeatingPlanId = P.SeatingPlanId) AS Seated,
           (SELECT COUNT(1) FROM SchoolAcad.ExamSeatingPlanRoom R WHERE R.SeatingPlanId = P.SeatingPlanId) AS Rooms,
           (SELECT STRING_AGG(CAST(CONCAT(CM.ClassName, N' - ', SM.SectionName) AS NVARCHAR(MAX)), N', ') WITHIN GROUP (ORDER BY C.GroupOrder, CM.DisplayOrder, SM.SectionName)
              FROM SchoolAcad.ExamSeatingPlanClass C
              INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = C.ClassSectionAllotmentId
              INNER JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = CSA.ClassId
              INNER JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CSA.SectionId
             WHERE C.SeatingPlanId = P.SeatingPlanId) AS Classes,
           (SELECT STRING_AGG(CAST(RM.RoomNo AS NVARCHAR(MAX)), N', ') WITHIN GROUP (ORDER BY R.RoomOrder)
              FROM SchoolAcad.ExamSeatingPlanRoom R INNER JOIN SchoolAcad.RoomMaster RM ON RM.RoomId = R.RoomId
             WHERE R.SeatingPlanId = P.SeatingPlanId) AS RoomNos
    FROM SchoolAcad.ExamSeatingPlan P
    INNER JOIN SchoolAcad.AcademicYear Y ON Y.AcadYearId = P.AcadYearId
    LEFT JOIN SchoolAcad.TestMaster T ON T.TestId = P.TestId
    WHERE P.IsActive = 1
      AND ((@SeatingPlanId IS NOT NULL AND P.SeatingPlanId = @SeatingPlanId)
        OR (@SeatingPlanId IS NULL AND P.ExamDate BETWEEN ISNULL(@FromDate, '19000101') AND ISNULL(@ToDate, '99991231')))
    ORDER BY P.ExamDate DESC, CASE P.ExamSession WHEN N'Morning' THEN 1 WHEN N'Full day' THEN 2 ELSE 3 END, P.PlanName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchExamSeatingPlanClasses', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchExamSeatingPlanClasses AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[FetchExamSeatingPlanClasses] ( @SeatingPlanId INT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT C.ClassSectionAllotmentId, C.GroupOrder, CSA.ClassId, CM.ClassName, CM.DisplayOrder AS ClassOrder, SM.SectionName,
           CONCAT(CM.ClassName, N' - ', SM.SectionName) AS ClassSectionName,
           (SELECT COUNT(1) FROM SchoolAcad.StudentClassEnrollment E INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = E.StudentId AND S.StudentStatus = N'Active' AND S.IsActive = 1
             WHERE E.ClassSectionAllotmentId = C.ClassSectionAllotmentId AND E.IsCurrent = 1) AS Students
    FROM SchoolAcad.ExamSeatingPlanClass C
    INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = C.ClassSectionAllotmentId
    INNER JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = CSA.ClassId
    INNER JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CSA.SectionId
    WHERE C.SeatingPlanId = @SeatingPlanId
    ORDER BY C.GroupOrder, CM.DisplayOrder, SM.SectionName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchExamSeatingPlanRooms', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchExamSeatingPlanRooms AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[FetchExamSeatingPlanRooms] ( @SeatingPlanId INT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT PR.RoomId, PR.RoomOrder, PR.InvigilatorStaffId, CONCAT_WS(' ', SB.FirstName, SB.LastName) AS InvigilatorName,
           R.RoomNo, R.RoomName, R.BuildingName, R.FloorNo,
           CONCAT(R.RoomNo, CASE WHEN R.RoomName IS NULL THEN N'' ELSE CONCAT(N' - ', R.RoomName) END) AS RoomDisplayName,
           L.DeskRows, L.DeskColumns, L.SeatsPerDesk, L.BlockedDesks, L.BlockedSeats,
           (SELECT COUNT(1) FROM SchoolAcad.ExamSeatAllocation A WHERE A.SeatingPlanId = PR.SeatingPlanId AND A.RoomId = PR.RoomId) AS Seated
    FROM SchoolAcad.ExamSeatingPlanRoom PR
    INNER JOIN SchoolAcad.RoomMaster R ON R.RoomId = PR.RoomId
    LEFT JOIN SchoolAcad.ExamRoomLayout L ON L.RoomId = PR.RoomId
    LEFT JOIN Staff.BasicInfo SB ON SB.StaffId = PR.InvigilatorStaffId
    WHERE PR.SeatingPlanId = @SeatingPlanId
    ORDER BY PR.RoomOrder;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchExamSeatingCandidates', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchExamSeatingCandidates AS SELECT 1'
GO
-- The students to seat: studying now in the plan's class-sections, in standard order then roll (or name).
-- BusyPlan = another plan of the same date and session that already seats the student.
ALTER PROCEDURE [SchoolAcad].[FetchExamSeatingCandidates] ( @SeatingPlanId INT )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Date DATE, @Session NVARCHAR(10), @SortBy NVARCHAR(5);
    SELECT @Date = ExamDate, @Session = ExamSession, @SortBy = SortBy FROM SchoolAcad.ExamSeatingPlan WHERE SeatingPlanId = @SeatingPlanId;
    SELECT S.StudentId, S.AdmissionNo, CONCAT_WS(' ', S.FirstName, S.MiddleName, S.LastName) AS StudentName, S.Gender,
           E.ClassSectionAllotmentId, E.RollNo, CSA.ClassId, CM.ClassName, SM.SectionName, C.GroupOrder,
           (SELECT TOP 1 P2.PlanName FROM SchoolAcad.ExamSeatAllocation A2
              INNER JOIN SchoolAcad.ExamSeatingPlan P2 ON P2.SeatingPlanId = A2.SeatingPlanId AND P2.IsActive = 1
             WHERE A2.StudentId = S.StudentId AND A2.SeatingPlanId <> @SeatingPlanId AND P2.ExamDate = @Date
               AND (P2.ExamSession = @Session OR P2.ExamSession = N'Full day' OR @Session = N'Full day')) AS BusyPlan
    FROM SchoolAcad.ExamSeatingPlanClass C
    INNER JOIN SchoolAcad.StudentClassEnrollment E ON E.ClassSectionAllotmentId = C.ClassSectionAllotmentId AND E.IsCurrent = 1
    INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = E.StudentId AND S.StudentStatus = N'Active' AND S.IsActive = 1
    INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = C.ClassSectionAllotmentId
    INNER JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = CSA.ClassId
    INNER JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CSA.SectionId
    WHERE C.SeatingPlanId = @SeatingPlanId
    ORDER BY C.GroupOrder, CM.DisplayOrder, SM.SectionName,
             CASE WHEN @SortBy = N'Name' THEN CONCAT_WS(' ', S.FirstName, S.MiddleName, S.LastName) END,
             E.RollNo, S.FirstName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchExamSeatAllocation', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchExamSeatAllocation AS SELECT 1'
GO
-- The seats of a plan (one room or all), room by room, desk by desk, left to right.
ALTER PROCEDURE [SchoolAcad].[FetchExamSeatAllocation] ( @SeatingPlanId INT, @RoomId INT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT A.SeatAllocationId, A.RoomId, R.RoomNo, R.RoomName, PR.RoomOrder, A.DeskNo, A.DeskRow, A.DeskColumn, A.SeatNo, A.SeatPosition,
           A.StudentId, S.AdmissionNo, CONCAT_WS(' ', S.FirstName, S.MiddleName, S.LastName) AS StudentName, S.Gender, S.PhotoPath,
           A.ClassSectionAllotmentId, CSA.ClassId, CM.ClassName, SM.SectionName, CONCAT(CM.ClassName, N' - ', SM.SectionName) AS ClassSectionName,
           ISNULL(A.RollNo, E.RollNo) AS RollNo, C.GroupOrder
    FROM SchoolAcad.ExamSeatAllocation A
    INNER JOIN SchoolAcad.RoomMaster R ON R.RoomId = A.RoomId
    LEFT JOIN SchoolAcad.ExamSeatingPlanRoom PR ON PR.SeatingPlanId = A.SeatingPlanId AND PR.RoomId = A.RoomId
    LEFT JOIN SchoolAcad.ExamSeatingPlanClass C ON C.SeatingPlanId = A.SeatingPlanId AND C.ClassSectionAllotmentId = A.ClassSectionAllotmentId
    INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = A.StudentId
    INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = A.ClassSectionAllotmentId
    INNER JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = CSA.ClassId
    INNER JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CSA.SectionId
    LEFT JOIN SchoolAcad.StudentClassEnrollment E ON E.StudentId = A.StudentId AND E.ClassSectionAllotmentId = A.ClassSectionAllotmentId AND E.IsCurrent = 1
    WHERE A.SeatingPlanId = @SeatingPlanId AND (@RoomId IS NULL OR A.RoomId = @RoomId)
    ORDER BY PR.RoomOrder, A.DeskNo, A.SeatNo;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.MergeExamSeatingPlan', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeExamSeatingPlan AS SELECT 1'
GO
-- Adds or changes a plan (Draft only): date, session, name, pattern, classes [{"ClassSectionAllotmentId":1,"GroupOrder":1}]
-- and rooms [{"RoomId":1,"RoomOrder":1,"InvigilatorStaffId":null}]. Changing the classes, rooms, pattern, seats or order
-- removes the seats already worked out (Generate again).
ALTER PROCEDURE [SchoolAcad].[MergeExamSeatingPlan]
(
      @SeatingPlanId INT = 0, @TestId INT = NULL, @ExamDate DATE, @ExamSession NVARCHAR(10), @PlanName NVARCHAR(100), @Pattern NVARCHAR(15)
    , @SeatsPerDesk TINYINT, @SortBy NVARCHAR(5) = N'Roll', @Remarks NVARCHAR(500) = NULL, @ClassesJson NVARCHAR(MAX), @RoomsJson NVARCHAR(MAX)
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @NewId INT = NULL OUTPUT, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @PlanName = LTRIM(RTRIM(ISNULL(@PlanName, N''))); SET @Remarks = NULLIF(LTRIM(RTRIM(ISNULL(@Remarks, N''))), N'');
    SET @SeatingPlanId = ISNULL(@SeatingPlanId, 0);
    DECLARE @OldStatus NVARCHAR(10), @AcadYearId TINYINT;
    IF @SeatingPlanId > 0
    BEGIN
        SELECT @OldStatus = Status FROM SchoolAcad.ExamSeatingPlan WHERE SeatingPlanId = @SeatingPlanId AND IsActive = 1;
        IF @OldStatus IS NULL BEGIN SET @Result = N'Seating plan not found.'; RETURN 1; END
        IF @OldStatus <> N'Draft' BEGIN SET @Result = CONCAT(N'This plan is ', LOWER(@OldStatus), N'. Unpublish it to change it.'); RETURN 1; END
    END
    IF @ExamDate IS NULL BEGIN SET @Result = N'Choose the exam date.'; RETURN 1; END
    IF @ExamSession NOT IN (N'Morning', N'Afternoon', N'Full day') BEGIN SET @Result = N'Choose the session.'; RETURN 1; END
    IF LEN(@PlanName) < 2 BEGIN SET @Result = N'Give the plan a name, e.g. "Quarterly - Block A".'; RETURN 1; END
    IF @Pattern NOT IN (N'Desk', N'VerticalMixed', N'VerticalSame') BEGIN SET @Result = N'Choose a seating pattern.'; RETURN 1; END
    IF ISNULL(@SeatsPerDesk, 0) NOT BETWEEN 1 AND 3 BEGIN SET @Result = N'Seats per desk must be 1, 2 or 3.'; RETURN 1; END
    IF @Pattern = N'Desk' AND @SeatsPerDesk = 1 BEGIN SET @Result = N'Mixing standards on a desk needs 2 or 3 seats per desk.'; RETURN 1; END
    IF ISNULL(@SortBy, N'') NOT IN (N'Roll', N'Name') SET @SortBy = N'Roll';
    IF @TestId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM SchoolAcad.TestMaster WHERE TestId = @TestId AND IsActive = 1) BEGIN SET @Result = N'Test not found.'; RETURN 1; END

    SET @AcadYearId = (SELECT TOP 1 AcadYearId FROM SchoolAcad.AcademicYear WHERE @ExamDate BETWEEN FromDate AND ToDate ORDER BY FromDate DESC);
    IF @TestId IS NOT NULL SET @AcadYearId = (SELECT AcadYearId FROM SchoolAcad.TestMaster WHERE TestId = @TestId);
    IF @AcadYearId IS NULL SET @AcadYearId = (SELECT TOP 1 AcadYearId FROM SchoolAcad.AcademicYear WHERE IsActive = 1 ORDER BY FromDate DESC);
    IF @AcadYearId IS NULL BEGIN SET @Result = N'Add the academic year first.'; RETURN 1; END

    IF EXISTS (SELECT 1 FROM SchoolAcad.ExamSeatingPlan WHERE IsActive = 1 AND ExamDate = @ExamDate AND ExamSession = @ExamSession AND PlanName = @PlanName AND SeatingPlanId <> @SeatingPlanId)
    BEGIN SET @Result = N'There is already a plan with this name for that date and session.'; RETURN 1; END

    DECLARE @Classes TABLE (ClassSectionAllotmentId INT PRIMARY KEY, GroupOrder TINYINT NOT NULL);
    DECLARE @Rooms TABLE (RoomId INT PRIMARY KEY, RoomOrder TINYINT NOT NULL, InvigilatorStaffId INT NULL);
    BEGIN TRY
        INSERT INTO @Classes (ClassSectionAllotmentId, GroupOrder)
        SELECT ClassSectionAllotmentId, MIN(ISNULL(GroupOrder, 1)) FROM OPENJSON(ISNULL(@ClassesJson, N'[]'))
        WITH (ClassSectionAllotmentId INT '$.ClassSectionAllotmentId', GroupOrder TINYINT '$.GroupOrder')
        WHERE ClassSectionAllotmentId IS NOT NULL GROUP BY ClassSectionAllotmentId;
        INSERT INTO @Rooms (RoomId, RoomOrder, InvigilatorStaffId)
        SELECT RoomId, MIN(ISNULL(RoomOrder, 1)), MAX(InvigilatorStaffId) FROM OPENJSON(ISNULL(@RoomsJson, N'[]'))
        WITH (RoomId INT '$.RoomId', RoomOrder TINYINT '$.RoomOrder', InvigilatorStaffId INT '$.InvigilatorStaffId')
        WHERE RoomId IS NOT NULL GROUP BY RoomId;
    END TRY
    BEGIN CATCH SET @Result = N'The classes or rooms could not be read.'; RETURN 1; END CATCH

    IF NOT EXISTS (SELECT 1 FROM @Classes) BEGIN SET @Result = N'Tick at least one class.'; RETURN 1; END
    IF NOT EXISTS (SELECT 1 FROM @Rooms) BEGIN SET @Result = N'Tick at least one room.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM @Classes C LEFT JOIN SchoolAcad.ClassSectionAllotment A ON A.ClassSectionAllotmentId = C.ClassSectionAllotmentId AND A.IsActive = 1 AND A.AcadYearId = @AcadYearId
               WHERE A.ClassSectionAllotmentId IS NULL)
    BEGIN SET @Result = N'Every class must be a class-section of the exam''s academic year.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM @Rooms R LEFT JOIN SchoolAcad.RoomMaster M ON M.RoomId = R.RoomId AND M.IsActive = 1 WHERE M.RoomId IS NULL)
    BEGIN SET @Result = N'Room not found.'; RETURN 1; END
    DECLARE @NoLayout NVARCHAR(20) = (SELECT TOP 1 M.RoomNo FROM @Rooms R INNER JOIN SchoolAcad.RoomMaster M ON M.RoomId = R.RoomId
                                       LEFT JOIN SchoolAcad.ExamRoomLayout L ON L.RoomId = R.RoomId WHERE L.RoomId IS NULL);
    IF @NoLayout IS NOT NULL BEGIN SET @Result = CONCAT(N'Room ', @NoLayout, N' has no desk layout yet. Set it in Exam Room Layout.'); RETURN 1; END
    DECLARE @Small NVARCHAR(20) = (SELECT TOP 1 M.RoomNo FROM @Rooms R INNER JOIN SchoolAcad.RoomMaster M ON M.RoomId = R.RoomId
                                    INNER JOIN SchoolAcad.ExamRoomLayout L ON L.RoomId = R.RoomId WHERE L.SeatsPerDesk < @SeatsPerDesk);
    IF @Small IS NOT NULL BEGIN SET @Result = CONCAT(N'The desks of room ', @Small, N' have fewer than ', @SeatsPerDesk, N' seats.'); RETURN 1; END
    IF EXISTS (SELECT 1 FROM @Rooms R LEFT JOIN Staff.BasicInfo S ON S.StaffId = R.InvigilatorStaffId WHERE R.InvigilatorStaffId IS NOT NULL AND S.StaffId IS NULL)
    BEGIN SET @Result = N'Invigilator not found.'; RETURN 1; END

    BEGIN TRY
        BEGIN TRANSACTION;
        IF @SeatingPlanId = 0
        BEGIN
            INSERT INTO SchoolAcad.ExamSeatingPlan (AcadYearId, TestId, ExamDate, ExamSession, PlanName, Pattern, SeatsPerDesk, SortBy, Remarks, CreatedUserId, LoginId)
            VALUES (@AcadYearId, @TestId, @ExamDate, @ExamSession, @PlanName, @Pattern, @SeatsPerDesk, @SortBy, @Remarks, @CreatedUserId, @LoginId);
            SET @SeatingPlanId = SCOPE_IDENTITY();
            SET @Result = N'Seating plan added. Press Generate to seat the students.';
        END
        ELSE
        BEGIN
            -- the seats stay only when nothing that decides them has changed
            DECLARE @Same BIT = CASE WHEN EXISTS (SELECT 1 FROM SchoolAcad.ExamSeatingPlan WHERE SeatingPlanId = @SeatingPlanId
                                                   AND Pattern = @Pattern AND SeatsPerDesk = @SeatsPerDesk AND SortBy = @SortBy AND ExamDate = @ExamDate AND ExamSession = @ExamSession)
                                      AND NOT EXISTS (SELECT ClassSectionAllotmentId, GroupOrder FROM SchoolAcad.ExamSeatingPlanClass WHERE SeatingPlanId = @SeatingPlanId
                                                      EXCEPT SELECT ClassSectionAllotmentId, GroupOrder FROM @Classes)
                                      AND NOT EXISTS (SELECT ClassSectionAllotmentId, GroupOrder FROM @Classes
                                                      EXCEPT SELECT ClassSectionAllotmentId, GroupOrder FROM SchoolAcad.ExamSeatingPlanClass WHERE SeatingPlanId = @SeatingPlanId)
                                      AND NOT EXISTS (SELECT RoomId, RoomOrder FROM SchoolAcad.ExamSeatingPlanRoom WHERE SeatingPlanId = @SeatingPlanId
                                                      EXCEPT SELECT RoomId, RoomOrder FROM @Rooms)
                                      AND NOT EXISTS (SELECT RoomId, RoomOrder FROM @Rooms
                                                      EXCEPT SELECT RoomId, RoomOrder FROM SchoolAcad.ExamSeatingPlanRoom WHERE SeatingPlanId = @SeatingPlanId)
                                 THEN 1 ELSE 0 END;
            UPDATE SchoolAcad.ExamSeatingPlan
            SET AcadYearId = @AcadYearId, TestId = @TestId, ExamDate = @ExamDate, ExamSession = @ExamSession, PlanName = @PlanName, Pattern = @Pattern,
                SeatsPerDesk = @SeatsPerDesk, SortBy = @SortBy, Remarks = @Remarks, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
            WHERE SeatingPlanId = @SeatingPlanId;
            IF @Same = 0 AND EXISTS (SELECT 1 FROM SchoolAcad.ExamSeatAllocation WHERE SeatingPlanId = @SeatingPlanId)
            BEGIN
                DELETE FROM SchoolAcad.ExamSeatAllocation WHERE SeatingPlanId = @SeatingPlanId;
                SET @Result = N'Plan saved. The seats were cleared because the classes, rooms or pattern changed: press Generate again.';
            END
            ELSE SET @Result = N'Plan saved.';
            DELETE FROM SchoolAcad.ExamSeatingPlanClass WHERE SeatingPlanId = @SeatingPlanId;
            DELETE FROM SchoolAcad.ExamSeatingPlanRoom WHERE SeatingPlanId = @SeatingPlanId;
        END
        INSERT INTO SchoolAcad.ExamSeatingPlanClass (SeatingPlanId, ClassSectionAllotmentId, GroupOrder) SELECT @SeatingPlanId, ClassSectionAllotmentId, GroupOrder FROM @Classes;
        INSERT INTO SchoolAcad.ExamSeatingPlanRoom (SeatingPlanId, RoomId, RoomOrder, InvigilatorStaffId) SELECT @SeatingPlanId, RoomId, RoomOrder, InvigilatorStaffId FROM @Rooms;
        COMMIT TRANSACTION;
        SET @NewId = @SeatingPlanId;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
        SET @Result = CONCAT(N'Could not save the plan: ', ERROR_MESSAGE());
        RETURN 1;
    END CATCH
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*----------------------------------------------------------------------------------------------- seats */
IF OBJECT_ID(N'SchoolAcad.MergeExamSeatAllocation', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeExamSeatAllocation AS SELECT 1'
GO
-- Saves all the seats of a plan at once (after Generate): [{"StudentId":1,"RoomId":1,"DeskNo":3,"SeatNo":2}].
-- Each student must study in one of the plan's class-sections now, sit once, and not be seated by another plan of the
-- same date and session; each seat must be on a usable desk of one of the plan's rooms.
ALTER PROCEDURE [SchoolAcad].[MergeExamSeatAllocation]
(
      @SeatingPlanId INT, @SeatsJson NVARCHAR(MAX)
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Status NVARCHAR(10), @S TINYINT, @Date DATE, @Session NVARCHAR(10);
    SELECT @Status = Status, @S = SeatsPerDesk, @Date = ExamDate, @Session = ExamSession FROM SchoolAcad.ExamSeatingPlan WHERE SeatingPlanId = @SeatingPlanId AND IsActive = 1;
    IF @Status IS NULL BEGIN SET @Result = N'Seating plan not found.'; RETURN 1; END
    IF @Status = N'Locked' BEGIN SET @Result = N'This plan is locked: the seats cannot change.'; RETURN 1; END

    DECLARE @Seats TABLE (StudentId INT NOT NULL, RoomId INT NOT NULL, DeskNo SMALLINT NOT NULL, SeatNo TINYINT NOT NULL,
                          DeskRow TINYINT NULL, DeskColumn TINYINT NULL, ClassSectionAllotmentId INT NULL, RollNo SMALLINT NULL);
    BEGIN TRY
        INSERT INTO @Seats (StudentId, RoomId, DeskNo, SeatNo)
        SELECT StudentId, RoomId, DeskNo, SeatNo FROM OPENJSON(ISNULL(@SeatsJson, N'[]'))
        WITH (StudentId INT '$.StudentId', RoomId INT '$.RoomId', DeskNo SMALLINT '$.DeskNo', SeatNo TINYINT '$.SeatNo');
    END TRY
    BEGIN CATCH SET @Result = N'The seats could not be read.'; RETURN 1; END CATCH
    IF EXISTS (SELECT 1 FROM @Seats WHERE StudentId IS NULL OR RoomId IS NULL OR DeskNo IS NULL OR SeatNo IS NULL)
    BEGIN SET @Result = N'A seat is missing its student, room, desk or seat number.'; RETURN 1; END
    IF EXISTS (SELECT StudentId FROM @Seats GROUP BY StudentId HAVING COUNT(1) > 1) BEGIN SET @Result = N'A student is seated twice.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM @Seats GROUP BY RoomId, DeskNo, SeatNo HAVING COUNT(1) > 1) BEGIN SET @Result = N'Two students are on the same seat.'; RETURN 1; END

    UPDATE X SET ClassSectionAllotmentId = E.ClassSectionAllotmentId, RollNo = E.RollNo
    FROM @Seats X
    INNER JOIN SchoolAcad.StudentClassEnrollment E ON E.StudentId = X.StudentId AND E.IsCurrent = 1
    INNER JOIN SchoolAcad.ExamSeatingPlanClass C ON C.SeatingPlanId = @SeatingPlanId AND C.ClassSectionAllotmentId = E.ClassSectionAllotmentId
    INNER JOIN SchoolAcad.StudAdmnInfo ST ON ST.StudentId = X.StudentId AND ST.StudentStatus = N'Active' AND ST.IsActive = 1;
    IF EXISTS (SELECT 1 FROM @Seats WHERE ClassSectionAllotmentId IS NULL)
    BEGIN SET @Result = N'A student is not studying in the plan''s classes now. Reload and generate again.'; RETURN 1; END

    UPDATE X SET DeskRow = (X.DeskNo - 1) / L.DeskColumns + 1, DeskColumn = (X.DeskNo - 1) % L.DeskColumns + 1
    FROM @Seats X
    INNER JOIN SchoolAcad.ExamSeatingPlanRoom PR ON PR.SeatingPlanId = @SeatingPlanId AND PR.RoomId = X.RoomId
    INNER JOIN SchoolAcad.ExamRoomLayout L ON L.RoomId = X.RoomId
    WHERE X.DeskNo BETWEEN 1 AND L.DeskRows * L.DeskColumns AND X.SeatNo BETWEEN 1 AND @S AND @S <= L.SeatsPerDesk
      AND NOT EXISTS (SELECT 1 FROM STRING_SPLIT(ISNULL(L.BlockedDesks, N''), N',') B WHERE TRY_CAST(B.value AS INT) = X.DeskNo)
      AND NOT EXISTS (SELECT 1 FROM STRING_SPLIT(ISNULL(L.BlockedSeats, N''), N',') B WHERE LTRIM(RTRIM(B.value)) = CONCAT(X.DeskNo, N'-', X.SeatNo));
    IF EXISTS (SELECT 1 FROM @Seats WHERE DeskRow IS NULL)
    BEGIN SET @Result = N'A seat is on a desk or seat that is not usable in the plan''s rooms.'; RETURN 1; END

    DECLARE @Busy NVARCHAR(200) =
        (SELECT TOP 1 CONCAT(CONCAT_WS(' ', ST.FirstName, ST.LastName), N' is already seated in ', P2.PlanName, N'.')
         FROM @Seats X
         INNER JOIN SchoolAcad.ExamSeatAllocation A2 ON A2.StudentId = X.StudentId AND A2.SeatingPlanId <> @SeatingPlanId
         INNER JOIN SchoolAcad.ExamSeatingPlan P2 ON P2.SeatingPlanId = A2.SeatingPlanId AND P2.IsActive = 1 AND P2.ExamDate = @Date
              AND (P2.ExamSession = @Session OR P2.ExamSession = N'Full day' OR @Session = N'Full day')
         INNER JOIN SchoolAcad.StudAdmnInfo ST ON ST.StudentId = X.StudentId);
    IF @Busy IS NOT NULL BEGIN SET @Result = @Busy; RETURN 1; END

    BEGIN TRY
        BEGIN TRANSACTION;
        DELETE FROM SchoolAcad.ExamSeatAllocation WHERE SeatingPlanId = @SeatingPlanId;
        INSERT INTO SchoolAcad.ExamSeatAllocation (SeatingPlanId, RoomId, DeskNo, DeskRow, DeskColumn, SeatNo, SeatPosition, StudentId, ClassSectionAllotmentId, RollNo, CreatedUserId, LoginId)
        SELECT @SeatingPlanId, RoomId, DeskNo, DeskRow, DeskColumn, SeatNo, SchoolAcad.fnSeatPosition(SeatNo, @S), StudentId, ClassSectionAllotmentId, RollNo, @CreatedUserId, @LoginId
        FROM @Seats;
        UPDATE SchoolAcad.ExamSeatingPlan SET ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId WHERE SeatingPlanId = @SeatingPlanId;
        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
        SET @Result = CONCAT(N'Could not save the seats: ', ERROR_MESSAGE());
        RETURN 1;
    END CATCH
    SET @Result = CONCAT((SELECT COUNT(1) FROM @Seats), N' students seated in ', (SELECT COUNT(DISTINCT RoomId) FROM @Seats), N' room(s).');
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

IF OBJECT_ID(N'SchoolAcad.MergeExamSeatMove', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeExamSeatMove AS SELECT 1'
GO
-- Moves one seated student to another seat of the plan; a student already on that seat takes the first one's seat (swap).
ALTER PROCEDURE [SchoolAcad].[MergeExamSeatMove]
(
      @SeatingPlanId INT, @StudentId INT, @RoomId INT, @DeskNo SMALLINT, @SeatNo TINYINT
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Status NVARCHAR(10), @S TINYINT;
    SELECT @Status = Status, @S = SeatsPerDesk FROM SchoolAcad.ExamSeatingPlan WHERE SeatingPlanId = @SeatingPlanId AND IsActive = 1;
    IF @Status IS NULL BEGIN SET @Result = N'Seating plan not found.'; RETURN 1; END
    IF @Status = N'Locked' BEGIN SET @Result = N'This plan is locked: the seats cannot change.'; RETURN 1; END
    DECLARE @MyId INT, @FromRoom INT, @FromDesk SMALLINT, @FromSeat TINYINT;
    SELECT @MyId = SeatAllocationId, @FromRoom = RoomId, @FromDesk = DeskNo, @FromSeat = SeatNo
    FROM SchoolAcad.ExamSeatAllocation WHERE SeatingPlanId = @SeatingPlanId AND StudentId = @StudentId;
    IF @MyId IS NULL BEGIN SET @Result = N'That student has no seat in this plan.'; RETURN 1; END
    IF @FromRoom = @RoomId AND @FromDesk = @DeskNo AND @FromSeat = @SeatNo BEGIN SET @Result = N'Already on that seat.'; RETURN 0; END

    DECLARE @Rows TINYINT, @Cols TINYINT, @Blocked NVARCHAR(400), @Damaged NVARCHAR(1000);
    SELECT @Rows = L.DeskRows, @Cols = L.DeskColumns, @Blocked = L.BlockedDesks, @Damaged = L.BlockedSeats
    FROM SchoolAcad.ExamSeatingPlanRoom PR INNER JOIN SchoolAcad.ExamRoomLayout L ON L.RoomId = PR.RoomId
    WHERE PR.SeatingPlanId = @SeatingPlanId AND PR.RoomId = @RoomId;
    IF @Rows IS NULL BEGIN SET @Result = N'That room is not in this plan.'; RETURN 1; END
    IF @DeskNo NOT BETWEEN 1 AND @Rows * @Cols OR @SeatNo NOT BETWEEN 1 AND @S
       OR EXISTS (SELECT 1 FROM STRING_SPLIT(ISNULL(@Blocked, N''), N',') B WHERE TRY_CAST(B.value AS INT) = @DeskNo)
    BEGIN SET @Result = N'That seat cannot be used.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM STRING_SPLIT(ISNULL(@Damaged, N''), N',') B WHERE LTRIM(RTRIM(B.value)) = CONCAT(@DeskNo, N'-', @SeatNo))
    BEGIN SET @Result = N'That seat is marked damaged in Exam Room Layout.'; RETURN 1; END

    DECLARE @OtherId INT = (SELECT SeatAllocationId FROM SchoolAcad.ExamSeatAllocation WHERE SeatingPlanId = @SeatingPlanId AND RoomId = @RoomId AND DeskNo = @DeskNo AND SeatNo = @SeatNo);
    DECLARE @FromRows TINYINT, @FromCols TINYINT;
    SELECT @FromCols = DeskColumns FROM SchoolAcad.ExamRoomLayout WHERE RoomId = @FromRoom;
    BEGIN TRY
        BEGIN TRANSACTION;
        -- park the student first so the unique seat key never clashes during a swap
        UPDATE SchoolAcad.ExamSeatAllocation SET SeatNo = 200 WHERE SeatAllocationId = @MyId;
        IF @OtherId IS NOT NULL
            UPDATE SchoolAcad.ExamSeatAllocation
            SET RoomId = @FromRoom, DeskNo = @FromDesk, DeskRow = (@FromDesk - 1) / @FromCols + 1, DeskColumn = (@FromDesk - 1) % @FromCols + 1,
                SeatNo = @FromSeat, SeatPosition = SchoolAcad.fnSeatPosition(@FromSeat, @S), LoginId = @LoginId
            WHERE SeatAllocationId = @OtherId;
        UPDATE SchoolAcad.ExamSeatAllocation
        SET RoomId = @RoomId, DeskNo = @DeskNo, DeskRow = (@DeskNo - 1) / @Cols + 1, DeskColumn = (@DeskNo - 1) % @Cols + 1,
            SeatNo = @SeatNo, SeatPosition = SchoolAcad.fnSeatPosition(@SeatNo, @S), LoginId = @LoginId
        WHERE SeatAllocationId = @MyId;
        UPDATE SchoolAcad.ExamSeatingPlan SET ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId WHERE SeatingPlanId = @SeatingPlanId;
        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
        SET @Result = CONCAT(N'Could not move the seat: ', ERROR_MESSAGE());
        RETURN 1;
    END CATCH
    SET @Result = CASE WHEN @OtherId IS NULL THEN N'Moved.' ELSE N'Swapped the two students.' END;
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*------------------------------------------------------------------------------------- status, delete, copy */
IF OBJECT_ID(N'SchoolAcad.MergeExamSeatingPlanStatus', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeExamSeatingPlanStatus AS SELECT 1'
GO
-- Publish (Draft -> Published), Unpublish (Published -> Draft), Lock (Published -> Locked), Unlock (Locked -> Published).
ALTER PROCEDURE [SchoolAcad].[MergeExamSeatingPlanStatus]
(
      @SeatingPlanId INT, @Action NVARCHAR(10)
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Status NVARCHAR(10) = (SELECT Status FROM SchoolAcad.ExamSeatingPlan WHERE SeatingPlanId = @SeatingPlanId AND IsActive = 1);
    IF @Status IS NULL BEGIN SET @Result = N'Seating plan not found.'; RETURN 1; END
    DECLARE @New NVARCHAR(10) = CASE
        WHEN @Action = N'Publish'   AND @Status = N'Draft'     THEN N'Published'
        WHEN @Action = N'Unpublish' AND @Status = N'Published' THEN N'Draft'
        WHEN @Action = N'Lock'      AND @Status = N'Published' THEN N'Locked'
        WHEN @Action = N'Unlock'    AND @Status = N'Locked'    THEN N'Published' END;
    IF @New IS NULL BEGIN SET @Result = CONCAT(N'A ', LOWER(@Status), N' plan cannot be changed that way.'); RETURN 1; END
    IF @New = N'Published' AND @Status = N'Draft' AND NOT EXISTS (SELECT 1 FROM SchoolAcad.ExamSeatAllocation WHERE SeatingPlanId = @SeatingPlanId)
    BEGIN SET @Result = N'Generate the seats before publishing.'; RETURN 1; END
    UPDATE SchoolAcad.ExamSeatingPlan
    SET Status = @New,
        PublishedUserId = CASE WHEN @Action = N'Publish' THEN @CreatedUserId ELSE PublishedUserId END,
        PublishedDateTime = CASE WHEN @Action = N'Publish' THEN GETDATE() ELSE PublishedDateTime END,
        ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
    WHERE SeatingPlanId = @SeatingPlanId;
    SET @Result = CASE @Action WHEN N'Publish' THEN N'Published: students can see their seats in My Exam Seat.'
                               WHEN N'Unpublish' THEN N'Back to draft: students no longer see these seats.'
                               WHEN N'Lock' THEN N'Locked: the seats can no longer change.'
                               ELSE N'Unlocked: the seats can be changed again.' END;
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

IF OBJECT_ID(N'SchoolAcad.MergeExamSeatingPlanDelete', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeExamSeatingPlanDelete AS SELECT 1'
GO
-- Removes a plan that is not locked (kept in the table, marked inactive; its seats are cleared).
ALTER PROCEDURE [SchoolAcad].[MergeExamSeatingPlanDelete]
(
      @SeatingPlanId INT
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Status NVARCHAR(10) = (SELECT Status FROM SchoolAcad.ExamSeatingPlan WHERE SeatingPlanId = @SeatingPlanId AND IsActive = 1);
    IF @Status IS NULL BEGIN SET @Result = N'Seating plan not found.'; RETURN 1; END
    IF @Status = N'Locked' BEGIN SET @Result = N'A locked plan cannot be deleted. Unlock it first.'; RETURN 1; END
    BEGIN TRY
        BEGIN TRANSACTION;
        DELETE FROM SchoolAcad.ExamSeatAllocation WHERE SeatingPlanId = @SeatingPlanId;
        UPDATE SchoolAcad.ExamSeatingPlan SET IsActive = 0, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE SeatingPlanId = @SeatingPlanId;
        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
        SET @Result = CONCAT(N'Could not delete the plan: ', ERROR_MESSAGE());
        RETURN 1;
    END CATCH
    SET @Result = N'Seating plan deleted.';
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

IF OBJECT_ID(N'SchoolAcad.MergeExamSeatingPlanCopy', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeExamSeatingPlanCopy AS SELECT 1'
GO
-- Copies a plan to another date / session as a new draft: same classes, rooms, pattern and the same seats
-- (students who no longer study in those classes are left out).
ALTER PROCEDURE [SchoolAcad].[MergeExamSeatingPlanCopy]
(
      @FromPlanId INT, @ExamDate DATE, @ExamSession NVARCHAR(10), @PlanName NVARCHAR(100) = NULL, @TestId INT = NULL
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @NewId INT = NULL OUTPUT, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Name NVARCHAR(100), @Pattern NVARCHAR(15), @S TINYINT, @SortBy NVARCHAR(5), @OldTest INT, @Remarks NVARCHAR(500);
    SELECT @Name = PlanName, @Pattern = Pattern, @S = SeatsPerDesk, @SortBy = SortBy, @OldTest = TestId, @Remarks = Remarks
    FROM SchoolAcad.ExamSeatingPlan WHERE SeatingPlanId = @FromPlanId AND IsActive = 1;
    IF @Name IS NULL BEGIN SET @Result = N'Seating plan not found.'; RETURN 1; END
    SET @PlanName = ISNULL(NULLIF(LTRIM(RTRIM(@PlanName)), N''), @Name);
    SET @TestId = ISNULL(@TestId, @OldTest);
    DECLARE @Classes NVARCHAR(MAX) = (SELECT ClassSectionAllotmentId, GroupOrder FROM SchoolAcad.ExamSeatingPlanClass WHERE SeatingPlanId = @FromPlanId FOR JSON PATH);
    DECLARE @Rooms NVARCHAR(MAX) = (SELECT RoomId, RoomOrder, InvigilatorStaffId FROM SchoolAcad.ExamSeatingPlanRoom WHERE SeatingPlanId = @FromPlanId FOR JSON PATH);
    DECLARE @Rc INT, @Id INT, @Msg NVARCHAR(350);
    EXEC @Rc = SchoolAcad.MergeExamSeatingPlan @SeatingPlanId = 0, @TestId = @TestId, @ExamDate = @ExamDate, @ExamSession = @ExamSession, @PlanName = @PlanName,
         @Pattern = @Pattern, @SeatsPerDesk = @S, @SortBy = @SortBy, @Remarks = @Remarks, @ClassesJson = @Classes, @RoomsJson = @Rooms,
         @CreatedUserId = @CreatedUserId, @LoginId = @LoginId, @NewId = @Id OUTPUT, @Result = @Msg OUTPUT;
    IF @Rc <> 0 BEGIN SET @Result = @Msg; RETURN 1; END
    DECLARE @Seats NVARCHAR(MAX) =
        (SELECT A.StudentId, A.RoomId, A.DeskNo, A.SeatNo
         FROM SchoolAcad.ExamSeatAllocation A
         INNER JOIN SchoolAcad.StudentClassEnrollment E ON E.StudentId = A.StudentId AND E.IsCurrent = 1
         INNER JOIN SchoolAcad.ExamSeatingPlanClass C ON C.SeatingPlanId = @Id AND C.ClassSectionAllotmentId = E.ClassSectionAllotmentId
         INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = A.StudentId AND S.StudentStatus = N'Active' AND S.IsActive = 1
         WHERE A.SeatingPlanId = @FromPlanId FOR JSON PATH);
    SET @NewId = @Id;
    IF @Seats IS NULL BEGIN SET @Result = N'Plan copied (no seats to copy). Press Generate.'; RETURN 0; END
    EXEC @Rc = SchoolAcad.MergeExamSeatAllocation @SeatingPlanId = @Id, @SeatsJson = @Seats, @CreatedUserId = @CreatedUserId, @LoginId = @LoginId, @Result = @Msg OUTPUT;
    SET @Result = CASE WHEN @Rc = 0 THEN CONCAT(N'Plan copied as a draft. ', @Msg) ELSE CONCAT(N'Plan copied, but the seats were not: ', @Msg, N' Press Generate.') END;
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*------------------------------------------------------------------------------------------ student side */
IF OBJECT_ID(N'SchoolAcad.FetchMyExamSeats', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchMyExamSeats AS SELECT 1'
GO
-- A student's seats in published / locked plans from today on (and the last 3 days), with the room's layout for the map.
ALTER PROCEDURE [SchoolAcad].[FetchMyExamSeats] ( @StudentId INT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT P.SeatingPlanId, P.ExamDate, P.ExamSession, P.PlanName, T.TestName, P.Pattern, P.SeatsPerDesk,
           A.RoomId, R.RoomNo, R.RoomName, R.BuildingName, R.FloorNo, A.DeskNo, A.DeskRow, A.DeskColumn, A.SeatNo, A.SeatPosition,
           ISNULL(A.RollNo, E.RollNo) AS RollNo, CONCAT(CM.ClassName, N' - ', SM.SectionName) AS ClassSectionName, CM.ClassName, SM.SectionName,
           L.DeskRows, L.DeskColumns, L.BlockedDesks, L.BlockedSeats, CONCAT_WS(' ', SB.FirstName, SB.LastName) AS InvigilatorName
    FROM SchoolAcad.ExamSeatAllocation A
    INNER JOIN SchoolAcad.ExamSeatingPlan P ON P.SeatingPlanId = A.SeatingPlanId AND P.IsActive = 1 AND P.Status IN (N'Published', N'Locked')
    LEFT JOIN SchoolAcad.TestMaster T ON T.TestId = P.TestId
    INNER JOIN SchoolAcad.RoomMaster R ON R.RoomId = A.RoomId
    LEFT JOIN SchoolAcad.ExamRoomLayout L ON L.RoomId = A.RoomId
    LEFT JOIN SchoolAcad.ExamSeatingPlanRoom PR ON PR.SeatingPlanId = A.SeatingPlanId AND PR.RoomId = A.RoomId
    LEFT JOIN Staff.BasicInfo SB ON SB.StaffId = PR.InvigilatorStaffId
    INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = A.ClassSectionAllotmentId
    INNER JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = CSA.ClassId
    INNER JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CSA.SectionId
    LEFT JOIN SchoolAcad.StudentClassEnrollment E ON E.StudentId = A.StudentId AND E.ClassSectionAllotmentId = A.ClassSectionAllotmentId AND E.IsCurrent = 1
    WHERE A.StudentId = @StudentId AND P.ExamDate >= DATEADD(DAY, -3, CAST(GETDATE() AS DATE))
    ORDER BY P.ExamDate, CASE P.ExamSession WHEN N'Morning' THEN 1 WHEN N'Full day' THEN 2 ELSE 3 END;
    SET NOCOUNT OFF;
END
GO
