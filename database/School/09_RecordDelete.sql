/*=========================================================================================================
  Delete of master records: Subject Type, Subject, Class-Subject, Room Type, Room, Facility, Room-Facility, Period, Homework,
  Grade, Test, Circular, Announcement, Event. Deletes only what nothing else uses; otherwise says what is linked.
  Every foreign key to the table is checked (also ones added later). The deleted row, reason, user and time go to
  SchoolAcad.DeletedRecordLog. EntityType = the screen code.
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO
IF OBJECT_ID(N'SchoolAcad.FetchRecordDeleteInfo', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchRecordDeleteInfo AS SELECT 1'
GO
-- Table, key and name of a record (used by the two procedures below). Only these screens.
ALTER PROCEDURE [SchoolAcad].[FetchRecordDeleteInfo] ( @Screen NVARCHAR(30), @Id INT, @Table SYSNAME = NULL OUTPUT, @Key SYSNAME = NULL OUTPUT, @Child SYSNAME = NULL OUTPUT, @Name NVARCHAR(200) = NULL OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT @Table = T, @Key = K, @Child = C FROM (VALUES
        (N'SUBJECT_TYPE', N'SubjectTypeMaster', N'SubjectTypeId', NULL), (N'SUBJECT', N'SubjectMaster', N'SubjectId', NULL), (N'CLASS_SUBJECT', N'ClassSubjectAllotment', N'ClassSubjectAllotmentId', NULL),
        (N'ROOM_TYPE', N'RoomTypeMaster', N'RoomTypeId', NULL), (N'ROOM', N'RoomMaster', N'RoomId', N'RoomFacilityMapping'), (N'FACILITY', N'FacilityMaster', N'FacilityId', NULL),
        (N'ROOM_FACILITY', N'RoomFacilityMapping', N'RoomFacilityId', NULL), (N'PERIOD', N'PeriodMaster', N'PeriodId', NULL), (N'HOMEWORK', N'Homework', N'HomeworkId', N'HomeworkSubmission'),
        (N'GRADE', N'GradeMaster', N'GradeId', NULL), (N'TEST', N'TestMaster', N'TestId', NULL), (N'CIRCULAR', N'Circular', N'CircularId', NULL),
        (N'ANNOUNCEMENT', N'Announcement', N'AnnouncementId', NULL), (N'EVENT', N'AcademicCalendarEvent', N'EventId', N'AcademicCalendarEventClass')) X(S, T, K, C) WHERE S = @Screen;
    SELECT @Name = NULL;
    IF @Screen = N'SUBJECT_TYPE' SELECT @Name = SubjectTypeName FROM SchoolAcad.SubjectTypeMaster WHERE SubjectTypeId = @Id;
    IF @Screen = N'SUBJECT' SELECT @Name = SubjectName FROM SchoolAcad.SubjectMaster WHERE SubjectId = @Id;
    IF @Screen = N'CLASS_SUBJECT' SELECT @Name = CONCAT(CM.ClassName, N' - ', ISNULL(S.SubjectName, CONCAT(N'Elective group ', A.ElectiveGroupId)), N' (', Y.YearName, N')') FROM SchoolAcad.ClassSubjectAllotment A
        INNER JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = A.ClassId INNER JOIN SchoolAcad.AcademicYear Y ON Y.AcadYearId = A.AcadYearId LEFT JOIN SchoolAcad.SubjectMaster S ON S.SubjectId = A.SubjectId WHERE A.ClassSubjectAllotmentId = @Id;
    IF @Screen = N'ROOM_TYPE' SELECT @Name = RoomTypeName FROM SchoolAcad.RoomTypeMaster WHERE RoomTypeId = @Id;
    IF @Screen = N'ROOM' SELECT @Name = CONCAT(N'Room ', RoomNo, N' ' + RoomName) FROM SchoolAcad.RoomMaster WHERE RoomId = @Id;
    IF @Screen = N'FACILITY' SELECT @Name = FacilityName FROM SchoolAcad.FacilityMaster WHERE FacilityId = @Id;
    IF @Screen = N'ROOM_FACILITY' SELECT @Name = CONCAT(F.FacilityName, N' in room ', R.RoomNo) FROM SchoolAcad.RoomFacilityMapping M INNER JOIN SchoolAcad.FacilityMaster F ON F.FacilityId = M.FacilityId INNER JOIN SchoolAcad.RoomMaster R ON R.RoomId = M.RoomId WHERE M.RoomFacilityId = @Id;
    IF @Screen = N'PERIOD' SELECT @Name = PeriodName FROM SchoolAcad.PeriodMaster WHERE PeriodId = @Id;
    IF @Screen = N'HOMEWORK' SELECT @Name = LEFT(CONCAT(N'Homework: ', Title), 200) FROM SchoolAcad.Homework WHERE HomeworkId = @Id;
    IF @Screen = N'GRADE' SELECT @Name = CONCAT(N'Grade ', GradeName) FROM SchoolAcad.GradeMaster WHERE GradeId = @Id;
    IF @Screen = N'TEST' SELECT @Name = TestName FROM SchoolAcad.TestMaster WHERE TestId = @Id;
    IF @Screen = N'CIRCULAR' SELECT @Name = LEFT(CONCAT(CircularNo, N' ', Subject), 200) FROM SchoolAcad.Circular WHERE CircularId = @Id;
    IF @Screen = N'ANNOUNCEMENT' SELECT @Name = Title FROM SchoolAcad.Announcement WHERE AnnouncementId = @Id;
    IF @Screen = N'EVENT' SELECT @Name = EventTitle FROM SchoolAcad.AcademicCalendarEvent WHERE EventId = @Id;
    RETURN 0;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchRecordDeleteImpact', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchRecordDeleteImpact AS SELECT 1'
GO
-- Effect: Block (cannot be deleted) / Remove (deleted with it). Nothing listed = nothing linked. @StaffId: a teacher, own homework only.
ALTER PROCEDURE [SchoolAcad].[FetchRecordDeleteImpact] ( @Screen NVARCHAR(30), @Id INT, @StaffId INT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Table SYSNAME, @Key SYSNAME, @Child SYSNAME, @Name NVARCHAR(200), @Sql NVARCHAR(MAX) = N'';
    CREATE TABLE #I (Effect NVARCHAR(10), Label NVARCHAR(100), Total INT);
    EXEC SchoolAcad.FetchRecordDeleteInfo @Screen = @Screen, @Id = @Id, @Table = @Table OUTPUT, @Key = @Key OUTPUT, @Child = @Child OUTPUT, @Name = @Name OUTPUT;
    IF @Table IS NULL OR @Name IS NULL BEGIN SELECT N'Block' AS Effect, N'Record not found' AS Label, 1 AS Total; RETURN 0; END
    IF @Screen = N'HOMEWORK' AND @StaffId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM SchoolAcad.Homework WHERE HomeworkId = @Id AND StaffId = @StaffId)
    BEGIN SELECT N'Block' AS Effect, N'Homework of another teacher' AS Label, 1 AS Total; RETURN 0; END

    -- every table that points to this record
    SELECT @Sql += N'INSERT INTO #I SELECT N''Block'', N''' + REPLACE(L.Label, N'''', N'''''') + N''', COUNT(1) FROM ' + QUOTENAME(OBJECT_SCHEMA_NAME(F.parent_object_id)) + N'.' + QUOTENAME(OBJECT_NAME(F.parent_object_id))
                 + N' WHERE ' + QUOTENAME(PC.name) + N' = @Id HAVING COUNT(1) > 0;'
    FROM sys.foreign_keys F INNER JOIN sys.foreign_key_columns K ON K.constraint_object_id = F.object_id
    INNER JOIN sys.columns PC ON PC.object_id = K.parent_object_id AND PC.column_id = K.parent_column_id
    INNER JOIN sys.columns RC ON RC.object_id = K.referenced_object_id AND RC.column_id = K.referenced_column_id
    CROSS APPLY (SELECT ISNULL((SELECT Lb FROM (VALUES (N'ClassTimetable', N'Timetable entries'), (N'AlternateTimetable', N'Alternative timetable entries'), (N'ClassSubjectAllotment', N'Class-subject allocations'),
        (N'ElectiveGroupSubject', N'Elective groups'), (N'Homework', N'Homework'), (N'LessonPlan', N'Lesson plans'), (N'StudentElectiveSubjectMapping', N'Student electives'), (N'StudentPreviousMark', N'Previous school marks'),
        (N'StudyMaterial', N'Study materials'), (N'SubjectComponentMapping', N'Subject components'), (N'SubjectMarkScheme', N'Internal / external mark settings'), (N'TeacherSubjectAllotment', N'Teacher-subject allotments'),
        (N'TestSchedule', N'Test papers'), (N'StudentAttendance', N'Attendance records'), (N'RoomMaster', N'Rooms'), (N'RoomFacilityMapping', N'Room-facility mappings'), (N'ClassSectionAllotment', N'Home room of class-sections'),
        (N'AcademicCalendarEvent', N'Events')) V(Tb, Lb) WHERE Tb = OBJECT_NAME(F.parent_object_id)), OBJECT_NAME(F.parent_object_id)) AS Label) L
    WHERE F.referenced_object_id = OBJECT_ID(N'SchoolAcad.' + QUOTENAME(@Table)) AND RC.name = @Key AND OBJECT_NAME(F.parent_object_id) <> ISNULL(@Child, N'');
    IF @Sql <> N'' EXEC sp_executesql @Sql, N'@Id INT', @Id = @Id;

    -- links that are not foreign keys
    IF @Screen = N'CLASS_SUBJECT'
    BEGIN
        DECLARE @Y INT, @C INT, @S INT, @G INT;
        SELECT @Y = AcadYearId, @C = ClassId, @S = SubjectId, @G = ElectiveGroupId FROM SchoolAcad.ClassSubjectAllotment WHERE ClassSubjectAllotmentId = @Id;
        INSERT INTO #I
        SELECT N'Block', N'Teacher-subject allotments', COUNT(1) FROM SchoolAcad.TeacherSubjectAllotment T INNER JOIN SchoolAcad.ClassSectionAllotment A ON A.ClassSectionAllotmentId = T.ClassSectionAllotmentId
            WHERE A.AcadYearId = @Y AND A.ClassId = @C AND (T.SubjectId = @S OR T.SubjectId IN (SELECT E.SubjectId FROM SchoolAcad.ElectiveGroupSubject E WHERE E.ElectiveGroupId = @G))
        UNION ALL SELECT N'Block', N'Timetable entries', COUNT(1) FROM SchoolAcad.ClassTimetable T INNER JOIN SchoolAcad.ClassSectionAllotment A ON A.ClassSectionAllotmentId = T.ClassSectionAllotmentId
            WHERE A.AcadYearId = @Y AND A.ClassId = @C AND ((@S IS NOT NULL AND T.SubjectId = @S) OR (@G IS NOT NULL AND T.ElectiveGroupId = @G))
        UNION ALL SELECT N'Block', N'Test papers', COUNT(1) FROM SchoolAcad.TestSchedule T INNER JOIN SchoolAcad.ClassSectionAllotment A ON A.ClassSectionAllotmentId = T.ClassSectionAllotmentId
            WHERE A.AcadYearId = @Y AND A.ClassId = @C AND (T.SubjectId = @S OR T.SubjectId IN (SELECT E.SubjectId FROM SchoolAcad.ElectiveGroupSubject E WHERE E.ElectiveGroupId = @G))
        UNION ALL SELECT N'Block', N'Lesson plans', COUNT(1) FROM SchoolAcad.LessonPlan WHERE AcadYearId = @Y AND ClassId = @C AND SubjectId = @S
        UNION ALL SELECT N'Block', N'Internal / external mark settings', COUNT(1) FROM SchoolAcad.SubjectMarkScheme WHERE AcadYearId = @Y AND ClassId = @C AND SubjectId = @S
        UNION ALL SELECT N'Block', N'Student electives', COUNT(1) FROM SchoolAcad.StudentElectiveSubjectMapping WHERE AcadYearId = @Y AND ClassId = @C AND ElectiveGroupId = @G;
    END
    IF @Screen = N'GRADE'
        INSERT INTO #I SELECT N'Block', N'Student marks in this grade''s range', COUNT(1)
        FROM SchoolAcad.StudentMark M INNER JOIN SchoolAcad.TestSchedule T ON T.TestScheduleId = M.TestScheduleId CROSS JOIN SchoolAcad.GradeMaster G
        WHERE G.GradeId = @Id AND M.IsAbsent = 0 AND M.MarksObtained IS NOT NULL AND T.MaxMarks > 0
          AND ROUND(M.MarksObtained * 100.0 / T.MaxMarks, 0) BETWEEN FLOOR(G.MinPercentage) AND CEILING(G.MaxPercentage);
    IF @Screen = N'HOMEWORK'
        INSERT INTO #I
        SELECT N'Block', N'Work handed in or marked', COUNT(1) FROM SchoolAcad.HomeworkSubmission WHERE HomeworkId = @Id AND (SubmissionStatus IN ('Submitted', 'Late', 'Checked') OR MarksObtained IS NOT NULL OR SubmittedDateTime IS NOT NULL)
        UNION ALL SELECT N'Remove', N'Students it was given to', COUNT(1) FROM SchoolAcad.HomeworkSubmission WHERE HomeworkId = @Id;
    IF @Screen = N'ROOM' INSERT INTO #I SELECT N'Remove', N'Facilities listed for the room', COUNT(1) FROM SchoolAcad.RoomFacilityMapping WHERE RoomId = @Id;
    IF @Screen = N'EVENT' INSERT INTO #I SELECT N'Remove', N'Classes chosen for the event', COUNT(1) FROM SchoolAcad.AcademicCalendarEventClass WHERE EventId = @Id;

    SELECT Effect, Label, SUM(Total) AS Total FROM #I WHERE Total > 0 GROUP BY Effect, Label ORDER BY Effect, Label;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.MergeRecordDelete', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeRecordDelete AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[MergeRecordDelete] ( @Screen NVARCHAR(30), @Id INT, @Reason NVARCHAR(300), @StaffId INT = NULL, @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Table SYSNAME, @Key SYSNAME, @Child SYSNAME, @Name NVARCHAR(200), @Sql NVARCHAR(MAX), @Json NVARCHAR(MAX), @ChildJson NVARCHAR(MAX), @Impact NVARCHAR(MAX), @N INT;
    SET @Reason = LTRIM(RTRIM(ISNULL(@Reason, N'')));
    IF LEN(@Reason) < 5 BEGIN SET @Result = 'Give the reason for deleting (at least 5 characters).'; RETURN 1; END
    SET XACT_ABORT ON;
    SET TRANSACTION ISOLATION LEVEL SERIALIZABLE;       -- nothing is linked between the check and the delete
    BEGIN TRY
        BEGIN TRAN;
        EXEC SchoolAcad.FetchRecordDeleteInfo @Screen = @Screen, @Id = @Id, @Table = @Table OUTPUT, @Key = @Key OUTPUT, @Child = @Child OUTPUT, @Name = @Name OUTPUT;
        IF @Table IS NULL OR @Name IS NULL BEGIN ROLLBACK; SET @Result = 'Record not found. It may already be deleted.'; RETURN 1; END
        DECLARE @I TABLE (Effect NVARCHAR(10), Label NVARCHAR(100), Total INT);
        INSERT INTO @I EXEC SchoolAcad.FetchRecordDeleteImpact @Screen = @Screen, @Id = @Id, @StaffId = @StaffId;
        DECLARE @Why NVARCHAR(250) = (SELECT LEFT(STRING_AGG(CAST(CONCAT(Total, N' ', LOWER(Label)) AS NVARCHAR(MAX)), N', '), 250) FROM @I WHERE Effect = N'Block');
        IF @Why IS NOT NULL BEGIN ROLLBACK; SET @Result = LEFT(CONCAT(@Name, ' cannot be deleted: ', @Why, '.'), 350); RETURN 1; END
        SET @Impact = (SELECT Effect, Label, Total FROM @I FOR JSON PATH);
        SET @Sql = N'SET @J = (SELECT * FROM SchoolAcad.' + QUOTENAME(@Table) + N' WHERE ' + QUOTENAME(@Key) + N' = @Id FOR JSON PATH);';
        EXEC sp_executesql @Sql, N'@Id INT, @J NVARCHAR(MAX) OUTPUT', @Id = @Id, @J = @Json OUTPUT;
        IF @Child IS NOT NULL
        BEGIN
            SET @Sql = N'SET @J = (SELECT * FROM SchoolAcad.' + QUOTENAME(@Child) + N' WHERE ' + QUOTENAME(@Key) + N' = @Id FOR JSON PATH); DELETE FROM SchoolAcad.' + QUOTENAME(@Child) + N' WHERE ' + QUOTENAME(@Key) + N' = @Id;';
            EXEC sp_executesql @Sql, N'@Id INT, @J NVARCHAR(MAX) OUTPUT', @Id = @Id, @J = @ChildJson OUTPUT;
        END
        SET @Sql = N'DELETE FROM SchoolAcad.' + QUOTENAME(@Table) + N' WHERE ' + QUOTENAME(@Key) + N' = @Id; SET @N = @@ROWCOUNT;';
        EXEC sp_executesql @Sql, N'@Id INT, @N INT OUTPUT', @Id = @Id, @N = @N OUTPUT;
        IF @N <> 1 BEGIN ROLLBACK; SET @Result = 'Record not found. It may already be deleted.'; RETURN 1; END
        INSERT INTO SchoolAcad.DeletedRecordLog (EntityType, EntityId, EntityName, Reason, RecordJson, ImpactJson, DeletedUserId, LoginId)
        VALUES (@Screen, @Id, @Name, @Reason, CONCAT(N'{"record":', ISNULL(@Json, N'[]'), N',"children":', ISNULL(@ChildJson, N'[]'), N'}'), @Impact, @CreatedUserId, @LoginId);
        COMMIT;
    END TRY
    BEGIN CATCH
        IF XACT_STATE() <> 0 ROLLBACK;
        SET @Result = CASE WHEN ERROR_NUMBER() = 547 THEN LEFT(CONCAT('Nothing was deleted: other records still use ', @Name, '.'), 350) ELSE 'Nothing was deleted. Please try again.' END;
        RETURN 1;
    END CATCH
    SET @Result = LEFT(CONCAT(@Name, ' deleted.'), 350);
    RETURN 0;
END
GO
