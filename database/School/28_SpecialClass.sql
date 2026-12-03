/*=========================================================================================================
  Special classes and urgent class arrangements, with notices to parents (in the student login: My Alerts and the bell).
    SchoolAcad.SpecialClass - an extra / special / remedial / revision class or an urgent change for one class-section on a date
                              and time, with subject, teacher, room and notes; Scheduled or Cancelled (never deleted).
                              Version goes up on every change, so parents get a new notice when the time or teacher changes.
  Notices (Hostel.ParentAlert, same list as the hostel notices), made by SchoolAcad.MakeClassNotices:
    Class  - a special class is scheduled or changed          Cancel - it is cancelled
    Change - an urgent timetable arrangement (Alternative Timetable: another teacher / subject for a period on a date)
  Checks: the teacher is not in another special class or their own timetable period at that time; the room is free;
  the time is inside the day; not on a holiday unless "on a holiday" is ticked; not in the past.
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

/*---------------------------------------------------------------------------------- notice types / settings */
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = N'CK__HostelParentAlert__Type' AND definition NOT LIKE N'%Class%')
BEGIN
    ALTER TABLE Hostel.ParentAlert DROP CONSTRAINT CK__HostelParentAlert__Type;
    ALTER TABLE Hostel.ParentAlert ADD CONSTRAINT CK__HostelParentAlert__Type CHECK (AlertType IN (N'Absent', N'Out', N'In', N'Late', N'Class', N'Cancel', N'Change'));
END
GO
IF COL_LENGTH(N'Hostel.ParentAlertSetting', N'ClassOn') IS NULL
    ALTER TABLE Hostel.ParentAlertSetting ADD ClassOn BIT NOT NULL CONSTRAINT DF__HostelParentAlertSetting__ClassOn DEFAULT 1,
                                              ChangeOn BIT NOT NULL CONSTRAINT DF__HostelParentAlertSetting__ChangeOn DEFAULT 1;
GO

/*---------------------------------------------------------------------------------------------------- table */
IF OBJECT_ID(N'[SchoolAcad].[SpecialClass]', N'U') IS NULL
    CREATE TABLE [SchoolAcad].[SpecialClass]
    (
        SpecialClassId          INT             NOT NULL   IDENTITY(1,1),
        ClassSectionAllotmentId INT             NOT NULL,
        ClassDate               DATE            NOT NULL,
        StartTime               TIME(0)         NOT NULL,
        EndTime                 TIME(0)         NOT NULL,
        ClassType               NVARCHAR(20)    NOT NULL   DEFAULT N'Special class',
        Title                   NVARCHAR(120)   NOT NULL,
        SubjectId               INT             NULL,
        StaffId                 INT             NULL,
        RoomId                  INT             NULL,
        Notes                   NVARCHAR(500)   NULL,
        OnHoliday               BIT             NOT NULL   DEFAULT 0,
        NotifyParents           BIT             NOT NULL   DEFAULT 1,
        Status                  NVARCHAR(10)    NOT NULL   DEFAULT N'Scheduled',
        CancelReason            NVARCHAR(300)   NULL,
        Version                 INT             NOT NULL   DEFAULT 1,
        CreatedUserId           SMALLINT        NOT NULL,
        CreatedDateTime         DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId          SMALLINT        NULL,
        ModifiedDateTime        DATETIME        NULL,
        LoginId                 BIGINT          NOT NULL,
        CONSTRAINT  PK__SpecialClass                PRIMARY KEY (SpecialClassId),
        CONSTRAINT  CK__SpecialClass__Type          CHECK (ClassType IN (N'Special class', N'Extra class', N'Remedial', N'Revision', N'Urgent change')),
        CONSTRAINT  CK__SpecialClass__Status        CHECK (Status IN (N'Scheduled', N'Cancelled')),
        CONSTRAINT  CK__SpecialClass__Times         CHECK (EndTime > StartTime),
        CONSTRAINT  FK__SpecialClass__Section       FOREIGN KEY (ClassSectionAllotmentId) REFERENCES SchoolAcad.ClassSectionAllotment(ClassSectionAllotmentId),
        CONSTRAINT  FK__SpecialClass__Subject       FOREIGN KEY (SubjectId) REFERENCES SchoolAcad.SubjectMaster(SubjectId),
        CONSTRAINT  FK__SpecialClass__Staff         FOREIGN KEY (StaffId) REFERENCES Staff.BasicInfo(StaffId),
        CONSTRAINT  FK__SpecialClass__Room          FOREIGN KEY (RoomId) REFERENCES SchoolAcad.RoomMaster(RoomId)
    )
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX__SpecialClass__Date')
    CREATE INDEX IX__SpecialClass__Date ON SchoolAcad.SpecialClass (ClassDate, ClassSectionAllotmentId) INCLUDE (StaffId, RoomId, StartTime, EndTime, Status);
GO

/*--------------------------------------------------------------------------------------------------- fetch */
IF OBJECT_ID(N'SchoolAcad.FetchSpecialClass', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchSpecialClass AS SELECT 1'
GO
-- Special classes between two dates with the class, subject, teacher, room, students and how many parents saw the notice.
ALTER PROCEDURE [SchoolAcad].[FetchSpecialClass] ( @FromDate DATE, @ToDate DATE, @SpecialClassId INT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    EXEC SchoolAcad.MakeClassNotices;   -- so the "parents told" counts are up to date
    SELECT X.SpecialClassId, X.ClassSectionAllotmentId, CONCAT(CM.ClassName, N' - ', SM.SectionName) AS ClassSectionName, X.ClassDate,
           CONVERT(CHAR(5), X.StartTime, 108) AS StartTime, CONVERT(CHAR(5), X.EndTime, 108) AS EndTime, X.ClassType, X.Title,
           X.SubjectId, SU.SubjectName, X.StaffId, LTRIM(RTRIM(CONCAT(ST.FirstName, N' ', ISNULL(ST.LastName, N'')))) AS StaffName,
           X.RoomId, RM.RoomNo, X.Notes, X.OnHoliday, X.NotifyParents, X.Status, X.CancelReason, X.Version,
           (SELECT COUNT(1) FROM SchoolAcad.StudentClassEnrollment E INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = E.StudentId
             WHERE E.ClassSectionAllotmentId = X.ClassSectionAllotmentId AND E.IsCurrent = 1 AND S.StudentStatus = N'Active') AS Students,
           (SELECT COUNT(1) FROM Hostel.ParentAlert P WHERE P.RefKey = CASE WHEN X.Status = N'Cancelled' THEN CONCAT(N'SCX:', X.SpecialClassId) ELSE CONCAT(N'SC:', X.SpecialClassId, N':v', X.Version) END) AS NoticesSent,
           (SELECT COUNT(1) FROM Hostel.ParentAlert P WHERE P.RefKey = CASE WHEN X.Status = N'Cancelled' THEN CONCAT(N'SCX:', X.SpecialClassId) ELSE CONCAT(N'SC:', X.SpecialClassId, N':v', X.Version) END AND P.ReadDateTime IS NOT NULL) AS NoticesSeen,
           CU.DisplayName AS CreatedByName, X.CreatedDateTime, X.ModifiedDateTime
    FROM SchoolAcad.SpecialClass X
    INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = X.ClassSectionAllotmentId
    INNER JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = CSA.ClassId
    INNER JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CSA.SectionId
    LEFT JOIN SchoolAcad.SubjectMaster SU ON SU.SubjectId = X.SubjectId
    LEFT JOIN Staff.BasicInfo ST ON ST.StaffId = X.StaffId
    LEFT JOIN SchoolAcad.RoomMaster RM ON RM.RoomId = X.RoomId
    LEFT JOIN HR.Users CU ON CU.UserId = X.CreatedUserId
    WHERE (@SpecialClassId IS NULL AND X.ClassDate BETWEEN @FromDate AND @ToDate) OR X.SpecialClassId = @SpecialClassId
    ORDER BY X.ClassDate, X.StartTime, ClassSectionName;
END
GO

/*--------------------------------------------------------------------------------------------------- merge */
IF OBJECT_ID(N'SchoolAcad.MergeSpecialClass', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeSpecialClass AS SELECT 1'
GO
-- Add (one row per class-section in @SectionsJson: [1,2,3]) or edit one (@EditId, the first section only). All or nothing.
ALTER PROCEDURE [SchoolAcad].[MergeSpecialClass]
(
      @EditId INT = 0, @SectionsJson NVARCHAR(MAX), @ClassDate DATE, @StartTime TIME(0), @EndTime TIME(0), @ClassType NVARCHAR(20), @Title NVARCHAR(120)
    , @SubjectId INT = NULL, @StaffId INT = NULL, @RoomId INT = NULL, @Notes NVARCHAR(500) = NULL, @OnHoliday BIT = 0, @NotifyParents BIT = 1
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @Ids TABLE (Csa INT PRIMARY KEY);
    DECLARE @Day TINYINT, @Clash NVARCHAR(300), @Hol NVARCHAR(200), @N INT;
    SET @Title = LTRIM(RTRIM(ISNULL(@Title, N''))); SET @Notes = NULLIF(LTRIM(RTRIM(@Notes)), N'');
    IF ISJSON(ISNULL(@SectionsJson, N'')) <> 1 BEGIN SET @Result = N'Choose the class-section(s).'; RETURN 1; END
    INSERT INTO @Ids SELECT DISTINCT CAST(value AS INT) FROM OPENJSON(@SectionsJson) WHERE TRY_CAST(value AS INT) IS NOT NULL;
    SET @N = (SELECT COUNT(1) FROM @Ids);
    IF @N = 0 BEGIN SET @Result = N'Choose the class-section(s).'; RETURN 1; END
    IF @EditId > 0 AND @N > 1 BEGIN SET @Result = N'A special class is edited for one class-section at a time.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM @Ids I WHERE NOT EXISTS (SELECT 1 FROM SchoolAcad.ClassSectionAllotment C WHERE C.ClassSectionAllotmentId = I.Csa AND C.IsActive = 1))
    BEGIN SET @Result = N'Choose active class-sections.'; RETURN 1; END
    IF ISNULL(@ClassType, N'') NOT IN (N'Special class', N'Extra class', N'Remedial', N'Revision', N'Urgent change') BEGIN SET @Result = N'Choose the type of class.'; RETURN 1; END
    IF LEN(@Title) < 3 BEGIN SET @Result = N'Enter a title, e.g. Physics revision for the model exam.'; RETURN 1; END
    IF @ClassDate IS NULL BEGIN SET @Result = N'Choose the date.'; RETURN 1; END
    IF @ClassDate < CAST(GETDATE() AS DATE) BEGIN SET @Result = N'The date cannot be in the past.'; RETURN 1; END
    IF @ClassDate > DATEADD(DAY, 120, CAST(GETDATE() AS DATE)) BEGIN SET @Result = N'Plan at most 120 days ahead.'; RETURN 1; END
    IF @StartTime IS NULL OR @EndTime IS NULL OR @EndTime <= @StartTime BEGIN SET @Result = N'The end time must be after the start time.'; RETURN 1; END
    IF @StartTime < '06:00' OR @EndTime > '20:00' BEGIN SET @Result = N'Classes must be between 6:00 AM and 8:00 PM.'; RETURN 1; END
    IF @ClassDate = CAST(GETDATE() AS DATE) AND @StartTime < CAST(GETDATE() AS TIME(0)) AND @EditId = 0 BEGIN SET @Result = N'This time has already passed today.'; RETURN 1; END
    IF @SubjectId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM SchoolAcad.SubjectMaster WHERE SubjectId = @SubjectId) BEGIN SET @Result = N'Choose a subject from the list.'; RETURN 1; END
    IF @StaffId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM Staff.BasicInfo WHERE StaffId = @StaffId AND IsActive = 1) BEGIN SET @Result = N'Choose an active teacher.'; RETURN 1; END
    IF @RoomId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM SchoolAcad.RoomMaster WHERE RoomId = @RoomId) BEGIN SET @Result = N'Choose a room from the list.'; RETURN 1; END
    SELECT TOP 1 @Hol = E.EventTitle FROM SchoolAcad.AcademicCalendarEvent E
    INNER JOIN SchoolAcad.EventCategoryMaster EC ON EC.EventCategoryId = E.EventCategoryId AND EC.IsHoliday = 1
    WHERE E.IsActive = 1 AND @ClassDate BETWEEN E.StartDate AND ISNULL(E.EndDate, E.StartDate);
    IF @Hol IS NOT NULL AND ISNULL(@OnHoliday, 0) = 0 BEGIN SET @Result = CONCAT(FORMAT(@ClassDate, N'dd/MM/yyyy'), N' is a holiday (', @Hol, N'). Tick "Class on a holiday" to plan it anyway.'); RETURN 1; END

    SET @Day = (DATEPART(WEEKDAY, @ClassDate) + @@DATEFIRST - 2) % 7 + 1;   -- 1 = Monday
    -- the teacher: another special class at that time, or a period of their own timetable that day
    IF @StaffId IS NOT NULL
    BEGIN
        SELECT TOP 1 @Clash = CONCAT(N'The teacher already has "', X.Title, N'" (', CONVERT(CHAR(5), X.StartTime, 108), N'-', CONVERT(CHAR(5), X.EndTime, 108), N') that day.')
        FROM SchoolAcad.SpecialClass X WHERE X.StaffId = @StaffId AND X.ClassDate = @ClassDate AND X.Status = N'Scheduled' AND X.SpecialClassId <> ISNULL(@EditId, 0)
          AND X.StartTime < @EndTime AND X.EndTime > @StartTime;
        IF @Clash IS NULL
            SELECT TOP 1 @Clash = CONCAT(N'The teacher teaches ', SU.SubjectName, N' to ', CM.ClassName, N' - ', SM.SectionName, N' in ', P.PeriodName, N' (', CONVERT(CHAR(5), P.StartTime, 108), N'-', CONVERT(CHAR(5), P.EndTime, 108), N') that day.')
            FROM SchoolAcad.ClassTimetable T
            INNER JOIN SchoolAcad.PeriodMaster P ON P.PeriodId = T.PeriodId
            INNER JOIN SchoolAcad.SubjectMaster SU ON SU.SubjectId = T.SubjectId
            INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = T.ClassSectionAllotmentId
            INNER JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = CSA.ClassId
            INNER JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CSA.SectionId
            WHERE T.StaffId = @StaffId AND T.IsActive = 1 AND T.DayOfWeek = @Day AND T.EffectiveFrom <= @ClassDate AND (T.EffectiveTo IS NULL OR T.EffectiveTo >= @ClassDate)
              AND P.StartTime < @EndTime AND P.EndTime > @StartTime
              AND NOT EXISTS (SELECT 1 FROM SchoolAcad.AlternateTimetable A WHERE A.ClassTimetableId = T.ClassTimetableId AND A.AlternateDate = @ClassDate AND A.IsActive = 1);
        IF @Clash IS NOT NULL BEGIN SET @Result = @Clash; RETURN 1; END
    END
    IF @RoomId IS NOT NULL
    BEGIN
        SELECT TOP 1 @Clash = CONCAT(N'The room is taken by "', X.Title, N'" (', CONVERT(CHAR(5), X.StartTime, 108), N'-', CONVERT(CHAR(5), X.EndTime, 108), N').')
        FROM SchoolAcad.SpecialClass X WHERE X.RoomId = @RoomId AND X.ClassDate = @ClassDate AND X.Status = N'Scheduled' AND X.SpecialClassId <> ISNULL(@EditId, 0)
          AND X.StartTime < @EndTime AND X.EndTime > @StartTime AND X.ClassSectionAllotmentId NOT IN (SELECT Csa FROM @Ids);
        IF @Clash IS NOT NULL BEGIN SET @Result = @Clash; RETURN 1; END
    END
    -- the class-section: another special class at the same time
    SELECT TOP 1 @Clash = CONCAT(CM.ClassName, N' - ', SM.SectionName, N' already has "', X.Title, N'" at that time.')
    FROM SchoolAcad.SpecialClass X INNER JOIN @Ids I ON I.Csa = X.ClassSectionAllotmentId
    INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = X.ClassSectionAllotmentId
    INNER JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = CSA.ClassId INNER JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CSA.SectionId
    WHERE X.ClassDate = @ClassDate AND X.Status = N'Scheduled' AND X.SpecialClassId <> ISNULL(@EditId, 0) AND X.StartTime < @EndTime AND X.EndTime > @StartTime;
    IF @Clash IS NOT NULL BEGIN SET @Result = @Clash; RETURN 1; END

    BEGIN TRAN;
    IF @EditId > 0
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM SchoolAcad.SpecialClass WITH (UPDLOCK, HOLDLOCK) WHERE SpecialClassId = @EditId AND Status = N'Scheduled')
        BEGIN ROLLBACK; SET @Result = N'Special class not found, or it is cancelled.'; RETURN 1; END
        UPDATE SchoolAcad.SpecialClass SET ClassSectionAllotmentId = (SELECT TOP 1 Csa FROM @Ids), ClassDate = @ClassDate, StartTime = @StartTime, EndTime = @EndTime,
               ClassType = @ClassType, Title = @Title, SubjectId = @SubjectId, StaffId = @StaffId, RoomId = @RoomId, Notes = @Notes, OnHoliday = ISNULL(@OnHoliday, 0),
               NotifyParents = ISNULL(@NotifyParents, 1), Version = Version + 1, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE SpecialClassId = @EditId;
        COMMIT;
        SET @Result = CASE WHEN ISNULL(@NotifyParents, 1) = 1 THEN N'Special class updated. Parents get a notice with the new details.' ELSE N'Special class updated.' END;
        RETURN 0;
    END
    INSERT INTO SchoolAcad.SpecialClass (ClassSectionAllotmentId, ClassDate, StartTime, EndTime, ClassType, Title, SubjectId, StaffId, RoomId, Notes, OnHoliday, NotifyParents, CreatedUserId, LoginId)
    SELECT Csa, @ClassDate, @StartTime, @EndTime, @ClassType, @Title, @SubjectId, @StaffId, @RoomId, @Notes, ISNULL(@OnHoliday, 0), ISNULL(@NotifyParents, 1), @CreatedUserId, @LoginId FROM @Ids;
    COMMIT;
    SET @Result = CONCAT(N'Special class scheduled for ', @N, N' class-section', CASE WHEN @N = 1 THEN N'' ELSE N's' END, N'.',
                         CASE WHEN ISNULL(@NotifyParents, 1) = 1 THEN N' Parents get a notice in the student login.' ELSE N'' END);
    RETURN 0;
END
GO

IF OBJECT_ID(N'SchoolAcad.MergeSpecialClassCancel', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeSpecialClassCancel AS SELECT 1'
GO
-- Cancels (never deletes) with a reason; parents who were told get a "cancelled" notice.
ALTER PROCEDURE [SchoolAcad].[MergeSpecialClassCancel] ( @SpecialClassId INT, @Reason NVARCHAR(300), @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    SET @Reason = NULLIF(LTRIM(RTRIM(@Reason)), N'');
    IF @Reason IS NULL BEGIN SET @Result = N'Write why it is cancelled (parents see it).'; RETURN 1; END
    UPDATE SchoolAcad.SpecialClass SET Status = N'Cancelled', CancelReason = @Reason, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
    WHERE SpecialClassId = @SpecialClassId AND Status = N'Scheduled';
    IF @@ROWCOUNT = 0 BEGIN SET @Result = N'Special class not found, or already cancelled.'; RETURN 1; END
    SET @Result = N'Special class cancelled.';
    RETURN 0;
END
GO

/*--------------------------------------------------------------------------------------- notices to parents */
IF OBJECT_ID(N'SchoolAcad.MakeClassNotices', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MakeClassNotices AS SELECT 1'
GO
-- Builds the missing notices for special classes (scheduled / changed / cancelled) and urgent timetable arrangements, for every
-- active student of the class-section. Only for classes from yesterday on, made after the alerts were switched on.
ALTER PROCEDURE [SchoolAcad].[MakeClassNotices] ( @StudentId INT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @ClassOn BIT, @ChangeOn BIT, @Start DATETIME, @Yesterday DATE = DATEADD(DAY, -1, CAST(GETDATE() AS DATE));
    SELECT @ClassOn = ClassOn, @ChangeOn = ChangeOn, @Start = StartFrom FROM Hostel.ParentAlertSetting WHERE SettingId = 1;
    IF @Start IS NULL RETURN;
    DECLARE @New TABLE (StudentId INT, AlertType NVARCHAR(10), RefKey NVARCHAR(40), EventTime DATETIME, Title NVARCHAR(150), Message NVARCHAR(500));
    DECLARE @Kids TABLE (StudentId INT, Csa INT, FirstName NVARCHAR(100));
    INSERT INTO @Kids SELECT E.StudentId, E.ClassSectionAllotmentId, S.FirstName FROM SchoolAcad.StudentClassEnrollment E INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = E.StudentId
    WHERE E.IsCurrent = 1 AND S.StudentStatus = N'Active' AND (@StudentId IS NULL OR E.StudentId = @StudentId);

    IF @ClassOn = 1
    BEGIN
        INSERT INTO @New
        SELECT K.StudentId, N'Class', CONCAT(N'SC:', X.SpecialClassId, N':v', X.Version), ISNULL(X.ModifiedDateTime, X.CreatedDateTime),
               CONCAT(CASE WHEN X.Version > 1 THEN N'Changed: ' ELSE N'' END, X.ClassType, N' on ', FORMAT(X.ClassDate, N'ddd dd/MM'), N' for ', K.FirstName),
               CONCAT(X.Title, N' for ', CM.ClassName, N' - ', SM.SectionName, N' on ', FORMAT(X.ClassDate, N'dddd, dd/MM/yyyy'), N', ',
                      FORMAT(CAST(X.StartTime AS DATETIME), N'hh:mm tt'), N' - ', FORMAT(CAST(X.EndTime AS DATETIME), N'hh:mm tt'),
                      ISNULL(N', ' + SU.SubjectName, N''), ISNULL(N' with ' + NULLIF(LTRIM(RTRIM(CONCAT(ST.FirstName, N' ', ISNULL(ST.LastName, N'')))), N''), N''), ISNULL(N' in room ' + RM.RoomNo, N''), N'.',
                      ISNULL(N' ' + X.Notes, N''))
        FROM SchoolAcad.SpecialClass X
        INNER JOIN @Kids K ON K.Csa = X.ClassSectionAllotmentId
        INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = X.ClassSectionAllotmentId
        INNER JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = CSA.ClassId INNER JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CSA.SectionId
        LEFT JOIN SchoolAcad.SubjectMaster SU ON SU.SubjectId = X.SubjectId LEFT JOIN Staff.BasicInfo ST ON ST.StaffId = X.StaffId LEFT JOIN SchoolAcad.RoomMaster RM ON RM.RoomId = X.RoomId
        WHERE X.Status = N'Scheduled' AND X.NotifyParents = 1 AND X.ClassDate >= @Yesterday AND ISNULL(X.ModifiedDateTime, X.CreatedDateTime) >= @Start;
        -- cancelled: only to parents who were told about it
        INSERT INTO @New
        SELECT K.StudentId, N'Cancel', CONCAT(N'SCX:', X.SpecialClassId), X.ModifiedDateTime,
               CONCAT(N'Cancelled: ', X.ClassType, N' on ', FORMAT(X.ClassDate, N'ddd dd/MM')),
               CONCAT(X.Title, N' on ', FORMAT(X.ClassDate, N'dddd, dd/MM/yyyy'), N' (', FORMAT(CAST(X.StartTime AS DATETIME), N'hh:mm tt'), N') is cancelled. Reason: ', X.CancelReason)
        FROM SchoolAcad.SpecialClass X INNER JOIN @Kids K ON K.Csa = X.ClassSectionAllotmentId
        WHERE X.Status = N'Cancelled' AND X.NotifyParents = 1 AND X.ClassDate >= @Yesterday AND X.ModifiedDateTime >= @Start
          AND EXISTS (SELECT 1 FROM Hostel.ParentAlert P WHERE P.StudentId = K.StudentId AND P.RefKey LIKE CONCAT(N'SC:', X.SpecialClassId, N':%'));
    END
    IF @ChangeOn = 1
        INSERT INTO @New
        SELECT K.StudentId, N'Change', CONCAT(N'AT:', A.AlternateTimetableId), A.CreatedDateTime,
               CONCAT(N'Timetable change on ', FORMAT(A.AlternateDate, N'ddd dd/MM'), N': ', P.PeriodName),
               CONCAT(N'On ', FORMAT(A.AlternateDate, N'dddd, dd/MM/yyyy'), N', ', P.PeriodName, N' (', FORMAT(CAST(P.StartTime AS DATETIME), N'hh:mm tt'), N') for ', CM.ClassName, N' - ', SM.SectionName, N': ',
                      ISNULL(NS.SubjectName, OS.SubjectName), ISNULL(N' with ' + NULLIF(LTRIM(RTRIM(CONCAT(NT.FirstName, N' ', ISNULL(NT.LastName, N'')))), N''), N''),
                      N' instead of ', OS.SubjectName, N' with ', LTRIM(RTRIM(CONCAT(OT.FirstName, N' ', ISNULL(OT.LastName, N'')))), N'.', ISNULL(N' ' + A.Reason, N''))
        FROM SchoolAcad.AlternateTimetable A
        INNER JOIN SchoolAcad.ClassTimetable T ON T.ClassTimetableId = A.ClassTimetableId
        INNER JOIN @Kids K ON K.Csa = T.ClassSectionAllotmentId
        INNER JOIN SchoolAcad.PeriodMaster P ON P.PeriodId = T.PeriodId
        INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = T.ClassSectionAllotmentId
        INNER JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = CSA.ClassId INNER JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CSA.SectionId
        INNER JOIN SchoolAcad.SubjectMaster OS ON OS.SubjectId = T.SubjectId
        INNER JOIN Staff.BasicInfo OT ON OT.StaffId = T.StaffId
        LEFT JOIN SchoolAcad.SubjectMaster NS ON NS.SubjectId = A.SubstituteSubjectId
        LEFT JOIN Staff.BasicInfo NT ON NT.StaffId = A.SubstituteStaffId
        WHERE A.IsActive = 1 AND A.AlternateDate >= CAST(GETDATE() AS DATE) AND A.CreatedDateTime >= @Start;

    INSERT INTO Hostel.ParentAlert (StudentId, AlertType, RefKey, EventTime, Title, Message)
    SELECT N.StudentId, N.AlertType, N.RefKey, N.EventTime, LEFT(N.Title, 150), LEFT(N.Message, 500) FROM @New N
    WHERE NOT EXISTS (SELECT 1 FROM Hostel.ParentAlert P WITH (UPDLOCK, HOLDLOCK) WHERE P.StudentId = N.StudentId AND P.AlertType = N.AlertType AND P.RefKey = N.RefKey);
    -- an older version of a changed class is no longer news: mark it read
    UPDATE P SET ReadDateTime = GETDATE() FROM Hostel.ParentAlert P
    WHERE P.AlertType = N'Class' AND P.ReadDateTime IS NULL AND (@StudentId IS NULL OR P.StudentId = @StudentId)
      AND EXISTS (SELECT 1 FROM Hostel.ParentAlert Q WHERE Q.StudentId = P.StudentId AND Q.AlertType IN (N'Class', N'Cancel') AND Q.AlertId > P.AlertId
                  AND (Q.RefKey LIKE LEFT(P.RefKey, CHARINDEX(N':v', P.RefKey)) + N'%' OR Q.RefKey = REPLACE(LEFT(P.RefKey, CHARINDEX(N':v', P.RefKey) - 1), N'SC:', N'SCX:')));
END
GO

IF OBJECT_ID(N'SchoolAcad.MergeClassNoticeSetting', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeClassNoticeSetting AS SELECT 1'
GO
-- Turns the class notices (special classes / cancelled) and timetable-change notices on or off.
ALTER PROCEDURE [SchoolAcad].[MergeClassNoticeSetting] ( @ClassOn BIT, @ChangeOn BIT, @CreatedUserId SMALLINT, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE Hostel.ParentAlertSetting SET ClassOn = ISNULL(@ClassOn, 1), ChangeOn = ISNULL(@ChangeOn, 1), ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE() WHERE SettingId = 1;
    SET @Result = N'Notice settings saved.';
    RETURN 0;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchClassNoticeSetting', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchClassNoticeSetting AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[FetchClassNoticeSetting]
AS
BEGIN
    SET NOCOUNT ON;
    SELECT ClassOn, ChangeOn FROM Hostel.ParentAlertSetting WHERE SettingId = 1;
END
GO
