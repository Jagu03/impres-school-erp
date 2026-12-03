/*=========================================================================================================
  Timetable finalization: lock a class-section's weekly timetable for a date range.
    SchoolAcad.TimetableFinalize - one row per class-section and range, with the days skipped (e.g. Saturday, Sunday),
                                   whether calendar holidays are skipped, the working days and periods it gives, and a
                                   copy of the timetable as it was finalized. Never deleted or changed (no delete procedure).
  While a range has not ended (its To date is today or later) the class-section's timetable cannot be changed or cleared:
  the trigger on SchoolAcad.ClassTimetable refuses it from any screen. Changes for a day go through the Alternative
  Timetable; a new timetable is planned after the range ends and finalized for a new range.
  Weekdays: 1 = Monday ... 7 = Sunday (the same numbers as the timetable's DayOfWeek).
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

/*---------------------------------------------------------------------------------------------------- table */
IF OBJECT_ID(N'[SchoolAcad].[TimetableFinalize]', N'U') IS NULL
    CREATE TABLE [SchoolAcad].[TimetableFinalize]
    (
        TimetableFinalizeId     INT             NOT NULL   IDENTITY(1,1),
        ClassSectionAllotmentId INT             NOT NULL,
        FromDate                DATE            NOT NULL,
        ToDate                  DATE            NOT NULL,
        SkipDays                VARCHAR(20)     NOT NULL   DEFAULT '7',
        SkipHolidays            BIT             NOT NULL   DEFAULT 1,
        WorkingDays             SMALLINT        NOT NULL,
        TotalPeriods            INT             NOT NULL,
        SnapshotJson            NVARCHAR(MAX)   NULL,
        Remarks                 NVARCHAR(300)   NULL,
        CreatedUserId           SMALLINT        NOT NULL,
        CreatedDateTime         DATETIME        NOT NULL   DEFAULT GETDATE(),
        LoginId                 BIGINT          NOT NULL,
        CONSTRAINT  PK__TimetableFinalize           PRIMARY KEY (TimetableFinalizeId),
        CONSTRAINT  CK__TimetableFinalize__Dates    CHECK (ToDate >= FromDate),
        CONSTRAINT  FK__TimetableFinalize__Section  FOREIGN KEY (ClassSectionAllotmentId) REFERENCES SchoolAcad.ClassSectionAllotment(ClassSectionAllotmentId)
    )
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX__TimetableFinalize__Section')
    CREATE INDEX IX__TimetableFinalize__Section ON SchoolAcad.TimetableFinalize (ClassSectionAllotmentId, ToDate) INCLUDE (FromDate);
GO

/*------------------------------------------------------------------------------------------------ functions */
-- The range that locks a class-section's timetable now (not ended yet), if any.
CREATE OR ALTER FUNCTION SchoolAcad.TimetableLock (@ClassSectionAllotmentId INT)
RETURNS TABLE
AS RETURN
    SELECT TOP 1 F.TimetableFinalizeId, F.FromDate, F.ToDate
    FROM SchoolAcad.TimetableFinalize F
    WHERE F.ClassSectionAllotmentId = @ClassSectionAllotmentId AND F.ToDate >= CAST(GETDATE() AS DATE)
    ORDER BY F.FromDate;
GO

-- Every date of a range for a class-section (or a teacher) with what happens that day:
-- Working (has periods), Skipped (a skipped weekday), Holiday (a calendar holiday), No periods (nothing in the timetable).
CREATE OR ALTER FUNCTION SchoolAcad.TimetableFinalizeDays
(
      @ClassSectionAllotmentId INT
    , @StaffId                 INT
    , @FromDate                DATE
    , @ToDate                  DATE
    , @SkipDays                VARCHAR(20)
    , @SkipHolidays            BIT
)
RETURNS TABLE
AS RETURN
    WITH N AS (
        SELECT TOP (CASE WHEN DATEDIFF(DAY, @FromDate, @ToDate) BETWEEN 0 AND 400 THEN DATEDIFF(DAY, @FromDate, @ToDate) + 1 ELSE 0 END)
               ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) - 1 AS I
        FROM sys.all_columns A CROSS JOIN sys.all_columns B
    ), D AS (
        SELECT DATEADD(DAY, N.I, @FromDate) AS DateValue,
               CAST(DATEDIFF(DAY, '19000101', DATEADD(DAY, N.I, @FromDate)) % 7 + 1 AS TINYINT) AS Dow
        FROM N
    )
    SELECT D.DateValue, D.Dow AS DayOfWeek, H.EventTitle AS Holiday, ISNULL(P.Periods, 0) AS Periods,
           CASE WHEN CHARINDEX(CONCAT(',', D.Dow, ','), CONCAT(',', ISNULL(@SkipDays, ''), ',')) > 0 THEN N'Skipped'
                WHEN H.EventTitle IS NOT NULL AND @SkipHolidays = 1 THEN N'Holiday'
                WHEN ISNULL(P.Periods, 0) = 0 THEN N'No periods'
                ELSE N'Working' END AS DayStatus
    FROM D
    OUTER APPLY (
        SELECT TOP 1 E.EventTitle
        FROM SchoolAcad.AcademicCalendarEvent E
        INNER JOIN SchoolAcad.EventCategoryMaster EC ON EC.EventCategoryId = E.EventCategoryId AND EC.IsHoliday = 1
        WHERE E.IsActive = 1 AND D.DateValue BETWEEN E.StartDate AND E.EndDate
          AND (E.IsForAllClasses = 1
               OR EXISTS (SELECT 1 FROM SchoolAcad.AcademicCalendarEventClass EC2
                          INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassId = EC2.ClassId
                          WHERE EC2.EventId = E.EventId AND CSA.ClassSectionAllotmentId = @ClassSectionAllotmentId))
        ORDER BY E.IsForAllClasses DESC, E.StartDate
    ) H
    OUTER APPLY (
        SELECT COUNT(DISTINCT CT.PeriodId) AS Periods
        FROM SchoolAcad.ClassTimetable CT
        WHERE CT.DayOfWeek = D.Dow AND CT.IsActive = 1 AND CT.EffectiveTo IS NULL
          AND ((@ClassSectionAllotmentId IS NOT NULL AND CT.ClassSectionAllotmentId = @ClassSectionAllotmentId)
               OR (@ClassSectionAllotmentId IS NULL AND CT.StaffId = @StaffId))
    ) P;
GO

/*------------------------------------------------------------------------------------------------- trigger */
-- No change to a finalized timetable, from any screen or procedure.
CREATE OR ALTER TRIGGER SchoolAcad.TR__ClassTimetable__Finalized
ON SchoolAcad.ClassTimetable
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Name NVARCHAR(200);
    SELECT TOP 1 @Name = CONCAT(CM.ClassName, N' - ', SM.SectionName, N' is finalized from ', FORMAT(L.FromDate, N'dd/MM/yyyy'),
                                N' to ', FORMAT(L.ToDate, N'dd/MM/yyyy'), N'. Use the Alternative Timetable for a change on a day.')
    FROM (SELECT ClassSectionAllotmentId FROM inserted UNION SELECT ClassSectionAllotmentId FROM deleted) X
    CROSS APPLY SchoolAcad.TimetableLock(X.ClassSectionAllotmentId) L
    INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = X.ClassSectionAllotmentId
    INNER JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = CSA.ClassId
    INNER JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CSA.SectionId;
    IF @Name IS NOT NULL
        THROW 51001, @Name, 1;
END
GO

/*--------------------------------------------------------------------------------------------------- fetch */
IF OBJECT_ID(N'SchoolAcad.FetchTimetableFinalizeDays', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchTimetableFinalizeDays AS SELECT 1'
GO
-- Preview of a range: every date with Working / Skipped / Holiday / No periods and the periods that day.
-- EXEC SchoolAcad.FetchTimetableFinalizeDays @ClassSectionAllotmentId = 1, @FromDate = '2026-12-01', @ToDate = '2026-12-31', @SkipDays = '6,7'
ALTER PROCEDURE [SchoolAcad].[FetchTimetableFinalizeDays]
(
      @ClassSectionAllotmentId INT = NULL
    , @StaffId                 INT = NULL
    , @FromDate                DATE
    , @ToDate                  DATE
    , @SkipDays                VARCHAR(20) = '7'
    , @SkipHolidays            BIT = 1
)
AS
BEGIN
    SET NOCOUNT ON;
    SELECT DateValue, DayOfWeek, FORMAT(DateValue, N'dddd') AS DayName, DayStatus, Holiday, Periods
    FROM SchoolAcad.TimetableFinalizeDays(@ClassSectionAllotmentId, @StaffId, @FromDate, @ToDate, @SkipDays, @SkipHolidays)
    ORDER BY DateValue;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchStaffTimetableSections', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchStaffTimetableSections AS SELECT 1'
GO
-- The class-sections a teacher has periods in, with periods a week and whether each is finalized now.
ALTER PROCEDURE [SchoolAcad].[FetchStaffTimetableSections] ( @StaffId INT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT CSA.ClassSectionAllotmentId, CONCAT(CM.ClassName, N' - ', SM.SectionName, N' (', AY.YearName, N')') AS ClassSectionName,
           COUNT(1) AS MyPeriodsPerWeek, L.FromDate AS LockedFrom, L.ToDate AS LockedTo
    FROM SchoolAcad.ClassTimetable CT
    INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = CT.ClassSectionAllotmentId
    INNER JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = CSA.ClassId
    INNER JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CSA.SectionId
    INNER JOIN SchoolAcad.AcademicYear AY ON AY.AcadYearId = CSA.AcadYearId
    OUTER APPLY SchoolAcad.TimetableLock(CSA.ClassSectionAllotmentId) L
    WHERE CT.StaffId = @StaffId AND CT.IsActive = 1 AND CT.EffectiveTo IS NULL
    GROUP BY CSA.ClassSectionAllotmentId, CM.ClassName, SM.SectionName, AY.YearName, CM.ClassId, L.FromDate, L.ToDate
    ORDER BY CM.ClassId, SM.SectionName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchTimetableFinalize', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchTimetableFinalize AS SELECT 1'
GO
-- Finalized ranges (all, or one class-section) with In force / Upcoming / Completed.
-- EXEC SchoolAcad.FetchTimetableFinalize
ALTER PROCEDURE [SchoolAcad].[FetchTimetableFinalize] ( @ClassSectionAllotmentId INT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Today DATE = CAST(GETDATE() AS DATE);
    SELECT F.TimetableFinalizeId, F.ClassSectionAllotmentId,
           CONCAT(CM.ClassName, N' - ', SM.SectionName, N' (', AY.YearName, N')') AS ClassSectionName,
           F.FromDate, F.ToDate, F.SkipDays, F.SkipHolidays, F.WorkingDays, F.TotalPeriods, F.Remarks,
           (SELECT COUNT(1) FROM OPENJSON(F.SnapshotJson)) AS PeriodsPerWeek,
           CASE WHEN F.ToDate < @Today THEN N'Completed' WHEN F.FromDate > @Today THEN N'Upcoming' ELSE N'In force' END AS State,
           CASE WHEN F.ToDate < @Today THEN 0 ELSE DATEDIFF(DAY, CASE WHEN F.FromDate > @Today THEN F.FromDate ELSE @Today END, F.ToDate) + 1 END AS DaysLeft,
           CU.DisplayName AS CreatedByName, F.CreatedDateTime
    FROM SchoolAcad.TimetableFinalize F
    INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = F.ClassSectionAllotmentId
    INNER JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = CSA.ClassId
    INNER JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CSA.SectionId
    INNER JOIN SchoolAcad.AcademicYear AY ON AY.AcadYearId = CSA.AcadYearId
    LEFT JOIN HR.Users CU ON CU.UserId = F.CreatedUserId
    WHERE @ClassSectionAllotmentId IS NULL OR F.ClassSectionAllotmentId = @ClassSectionAllotmentId
    ORDER BY CASE WHEN F.ToDate < @Today THEN 1 ELSE 0 END, F.FromDate DESC, CM.ClassId, SM.SectionName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchTimetableLock', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchTimetableLock AS SELECT 1'
GO
-- The range locking one class-section now (empty when it can be changed).
ALTER PROCEDURE [SchoolAcad].[FetchTimetableLock] ( @ClassSectionAllotmentId INT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT TimetableFinalizeId, FromDate, ToDate FROM SchoolAcad.TimetableLock(@ClassSectionAllotmentId);
    SET NOCOUNT OFF;
END
GO

/*--------------------------------------------------------------------------------------------------- merge */
IF OBJECT_ID(N'SchoolAcad.MergeTimetableFinalize', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeTimetableFinalize AS SELECT 1'
GO
-- Finalizes one or more class-sections for a range. Only adds rows: a finalized range is never changed or deleted.
ALTER PROCEDURE [SchoolAcad].[MergeTimetableFinalize]
(
      @SectionsJson   NVARCHAR(MAX)
    , @FromDate       DATE
    , @ToDate         DATE
    , @SkipDays       VARCHAR(20) = '7'
    , @SkipHolidays   BIT = 1
    , @Remarks        NVARCHAR(300) = NULL
    , @CreatedUserId  SMALLINT
    , @LoginId        BIGINT = 0
    , @Result         NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Today DATE = CAST(GETDATE() AS DATE), @Msg NVARCHAR(350);
    SET @SkipDays = REPLACE(ISNULL(@SkipDays, ''), ' ', '');
    SET @Remarks = NULLIF(LTRIM(RTRIM(@Remarks)), N'');

    IF @FromDate IS NULL OR @ToDate IS NULL BEGIN SET @Result = 'Choose the From and To dates.'; RETURN 1; END
    IF @ToDate < @FromDate BEGIN SET @Result = 'The To date must be on or after the From date.'; RETURN 1; END
    IF @ToDate < @Today BEGIN SET @Result = 'This range has already ended. Choose dates from today onwards.'; RETURN 1; END
    IF DATEDIFF(DAY, @FromDate, @ToDate) > 366 BEGIN SET @Result = 'A range can be at most one year.'; RETURN 1; END
    IF @SkipDays LIKE '%[^1-7,]%' BEGIN SET @Result = 'Days to skip must be weekday numbers 1 (Monday) to 7 (Sunday).'; RETURN 1; END
    IF LEN(REPLACE(@SkipDays, ',', '')) >= 7 BEGIN SET @Result = 'You cannot skip every day of the week.'; RETURN 1; END

    DECLARE @S TABLE (Id INT PRIMARY KEY, Name NVARCHAR(120) NULL, YearFrom DATE NULL, YearTo DATE NULL, YearName NVARCHAR(20) NULL,
                      Days SMALLINT NULL, Periods INT NULL, Rows INT NULL);
    IF ISJSON(@SectionsJson) = 1
        INSERT INTO @S (Id) SELECT DISTINCT TRY_CAST(value AS INT) FROM OPENJSON(@SectionsJson) WHERE TRY_CAST(value AS INT) IS NOT NULL;
    IF NOT EXISTS (SELECT 1 FROM @S) BEGIN SET @Result = 'Choose at least one class-section.'; RETURN 1; END

    UPDATE S SET S.Name = CONCAT(CM.ClassName, N' - ', SM.SectionName), S.YearFrom = AY.FromDate, S.YearTo = AY.ToDate, S.YearName = AY.YearName,
                 S.Rows = (SELECT COUNT(1) FROM SchoolAcad.ClassTimetable CT WHERE CT.ClassSectionAllotmentId = S.Id AND CT.IsActive = 1 AND CT.EffectiveTo IS NULL)
    FROM @S S
    INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = S.Id
    INNER JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = CSA.ClassId
    INNER JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CSA.SectionId
    INNER JOIN SchoolAcad.AcademicYear AY ON AY.AcadYearId = CSA.AcadYearId;

    IF EXISTS (SELECT 1 FROM @S WHERE Name IS NULL) BEGIN SET @Result = 'A chosen class-section does not exist.'; RETURN 1; END

    SELECT TOP 1 @Msg = CONCAT(N'The dates are outside ', YearName, N' (', FORMAT(YearFrom, N'dd/MM/yyyy'), N' - ', FORMAT(YearTo, N'dd/MM/yyyy'), N') for ', Name, N'.')
    FROM @S WHERE @FromDate < YearFrom OR @ToDate > YearTo;
    IF @Msg IS NOT NULL BEGIN SET @Result = @Msg; RETURN 1; END

    SELECT TOP 1 @Msg = CONCAT(Name, N' has no timetable yet. Plan it in the Timetable Planner first.') FROM @S WHERE Rows = 0;
    IF @Msg IS NOT NULL BEGIN SET @Result = @Msg; RETURN 1; END

    UPDATE S SET S.Days = X.Days, S.Periods = X.Periods
    FROM @S S
    CROSS APPLY (SELECT COUNT(1) AS Days, ISNULL(SUM(D.Periods), 0) AS Periods
                 FROM SchoolAcad.TimetableFinalizeDays(S.Id, NULL, @FromDate, @ToDate, @SkipDays, @SkipHolidays) D
                 WHERE D.DayStatus = N'Working') X;

    SELECT TOP 1 @Msg = CONCAT(Name, N' has no working days in this range (every day is skipped, a holiday or without periods).') FROM @S WHERE Days = 0;
    IF @Msg IS NOT NULL BEGIN SET @Result = @Msg; RETURN 1; END

    SET XACT_ABORT ON;
    BEGIN TRY
        BEGIN TRAN;
        SELECT TOP 1 @Msg = CONCAT(S.Name, N' is already finalized from ', FORMAT(F.FromDate, N'dd/MM/yyyy'), N' to ', FORMAT(F.ToDate, N'dd/MM/yyyy'),
                                   N'. Choose dates after ', FORMAT(F.ToDate, N'dd/MM/yyyy'), N'.')
        FROM @S S
        INNER JOIN SchoolAcad.TimetableFinalize F WITH (UPDLOCK, HOLDLOCK) ON F.ClassSectionAllotmentId = S.Id
        WHERE F.FromDate <= @ToDate AND F.ToDate >= @FromDate
        ORDER BY F.FromDate;
        IF @Msg IS NOT NULL BEGIN ROLLBACK; SET @Result = @Msg; RETURN 1; END

        INSERT INTO SchoolAcad.TimetableFinalize
            (ClassSectionAllotmentId, FromDate, ToDate, SkipDays, SkipHolidays, WorkingDays, TotalPeriods, SnapshotJson, Remarks, CreatedUserId, LoginId)
        SELECT S.Id, @FromDate, @ToDate, @SkipDays, ISNULL(@SkipHolidays, 1), S.Days, S.Periods,
               (SELECT CT.DayOfWeek, CT.PeriodId, CT.SubjectId, CT.StaffId, CT.RoomId, CT.ElectiveGroupId
                FROM SchoolAcad.ClassTimetable CT WHERE CT.ClassSectionAllotmentId = S.Id AND CT.IsActive = 1 AND CT.EffectiveTo IS NULL
                ORDER BY CT.DayOfWeek, CT.PeriodId FOR JSON PATH),
               @Remarks, @CreatedUserId, @LoginId
        FROM @S S;
        COMMIT;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 ROLLBACK;
        SET @Result = LEFT(ERROR_MESSAGE(), 350);
        RETURN 1;
    END CATCH

    SET @Result = CASE WHEN (SELECT COUNT(1) FROM @S) = 1
        THEN (SELECT CONCAT(N'Timetable of ', Name, N' finalized: ', Days, N' working days, ', Periods, N' periods (', FORMAT(@FromDate, N'dd/MM/yyyy'), N' - ',
                            FORMAT(@ToDate, N'dd/MM/yyyy'), N'). It can no longer be changed or deleted.') FROM @S)
        ELSE CONCAT(N'Timetable finalized for ', (SELECT COUNT(1) FROM @S), N' class-sections (', FORMAT(@FromDate, N'dd/MM/yyyy'), N' - ',
                    FORMAT(@ToDate, N'dd/MM/yyyy'), N'). They can no longer be changed or deleted.') END;
    RETURN 0;
END
GO
