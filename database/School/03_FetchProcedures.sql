/*=========================================================================================================
  School database : FETCH PROCEDURES
  Format follows D:\ImpresSchool\Database\School Fetch Procedure.sql
  (stub CREATE when missing, then ALTER - safe to run again)
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

/*=========================================================================================================
                                       fnIsElectiveFor
  1 = in this class-section the subject is taken only by the students who chose it (Student Elective Subject
  Mapping); 0 = the whole class takes it. A subject marked Elective in the Subject master is still compulsory in
  a class that has it allotted directly (Class-Subject Allocation without an elective group), e.g. Tamil as the
  first language in Class 1 while it is also one option of the "Second Language" group.
  Used by: test-paper students (fnTestScheduleStudents), timetable student counts, homework, assignments,
  transfer certificate subjects and previous-school marks.
============================================================================================================*/
CREATE OR ALTER FUNCTION [SchoolAcad].[fnIsElectiveFor] ( @SubjectId INT, @ClassSectionAllotmentId INT )
RETURNS BIT
AS
BEGIN
    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.SubjectMaster WHERE SubjectId = @SubjectId AND IsElective = 1) RETURN 0;
    IF EXISTS (SELECT 1 FROM SchoolAcad.ClassSubjectAllotment CS
               INNER JOIN SchoolAcad.ClassSectionAllotment C ON C.ClassId = CS.ClassId AND C.AcadYearId = CS.AcadYearId
               WHERE C.ClassSectionAllotmentId = @ClassSectionAllotmentId AND CS.SubjectId = @SubjectId
                 AND CS.ElectiveGroupId IS NULL AND CS.IsActive = 1)
        RETURN 0;
    RETURN 1;
END
GO

/*=========================================================================================================
                                       FetchAllAcadYear
============================================================================================================*/
IF OBJECT_ID(N'[SchoolAcad].[FetchAllAcadYear]', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE [SchoolAcad].[FetchAllAcadYear] AS SELECT 1'
END
GO

-- EXEC [SchoolAcad].[FetchAllAcadYear] @ActiveOnly = 0
ALTER PROCEDURE [SchoolAcad].[FetchAllAcadYear]
(
    @ActiveOnly BIT = 1     -- 1 = only the active (current) year, 0 = everything (admin grid)
)
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
          ay.AcadYearId       AS [AcadYearId]
        , ay.YearName         AS [YearName]
        , ay.FromDate         AS [FromDate]
        , ay.ToDate           AS [ToDate]
        , ay.IsActive         AS [IsActive]
        , ay.CreatedUserId    AS [CreatedUserId]
        , ay.ModifiedUserId   AS [ModifiedUserId]
        , ay.ModifiedDateTime AS [ModifiedDateTime]
    FROM SchoolAcad.AcademicYear ay
    WHERE (@ActiveOnly = 0 OR ay.IsActive = 1)
    ORDER BY ay.FromDate DESC;

    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       FetchClassMaster
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchClassMaster', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchClassMaster AS SELECT 1'
END
GO

-- EXEC SchoolAcad.FetchClassMaster @ActiveOnly = 0
ALTER PROCEDURE [SchoolAcad].[FetchClassMaster]
(
    @ActiveOnly BIT = 1
)
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
          CM.ClassId           AS ClassId
        , CM.ClassName         AS ClassName
        , CM.DisplayOrder      AS DisplayOrder
        , CM.IsActive          AS IsActive
        , CM.Remarks           AS Remarks
        , CM.CreatedUserId     AS CreatedUserId
        , CM.LoginId           AS LoginId
        , CM.ModifiedUserId    AS ModifiedUserId
        , CM.ModifiedDateTime  AS ModifiedDateTime
    FROM SchoolAcad.ClassMaster CM
    WHERE (@ActiveOnly = 0 OR CM.IsActive = 1)
    ORDER BY CM.DisplayOrder ASC;

    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       FetchSectionMaster
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchSectionMaster', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchSectionMaster AS SELECT 1'
END
GO

-- EXEC SchoolAcad.FetchSectionMaster @ActiveOnly = 0
ALTER PROCEDURE [SchoolAcad].[FetchSectionMaster]
(
    @ActiveOnly BIT = 1
)
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
          SM.SectionId         AS SectionId
        , SM.SectionName       AS SectionName
        , SM.IsActive          AS IsActive
        , SM.CreatedUserId     AS CreatedUserId
        , SM.LoginId           AS LoginId
        , SM.ModifiedUserId    AS ModifiedUserId
        , SM.ModifiedDateTime  AS ModifiedDateTime
    FROM SchoolAcad.SectionMaster SM
    WHERE (@ActiveOnly = 0 OR SM.IsActive = 1)
    ORDER BY SM.SectionName ASC;

    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       FetchClassSectionAllotment
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchClassSectionAllotment', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchClassSectionAllotment AS SELECT 1'
END
GO

-- EXEC SchoolAcad.FetchClassSectionAllotment @AcadYearId = NULL, @ActiveOnly = 0
ALTER PROCEDURE [SchoolAcad].[FetchClassSectionAllotment]
(
      @AcadYearId     TINYINT = NULL
    , @ActiveOnly     BIT = 1
)
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
          CSA.ClassSectionAllotmentId AS ClassSectionAllotmentId
        , CSA.AcadYearId              AS AcadYearId
        , AY.YearName                 AS YearName
        , CSA.ClassId                 AS ClassId
        , CM.ClassName                AS ClassName
        , CSA.SectionId               AS SectionId
        , SM.SectionName              AS SectionName
        , CSA.ClassTeacherStaffId     AS ClassTeacherStaffId
        , SBI.StaffCode               AS StaffCode
        , CONCAT_WS(' ', SBI.FirstName, SBI.LastName) AS StaffName
        , CSA.HomeRoomId              AS HomeRoomId
        , R.RoomNo                    AS HomeRoomNo
        , CSA.MaxStrength             AS MaxStrength
        , (SELECT COUNT(1) FROM SchoolAcad.StudentClassEnrollment E
            INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = E.StudentId AND S.StudentStatus = N'Active'
            WHERE E.ClassSectionAllotmentId = CSA.ClassSectionAllotmentId AND E.IsCurrent = 1) AS Strength
        , CSA.IsActive                AS IsActive
        , CSA.Remarks                 AS Remarks
        , CSA.CreatedUserId           AS CreatedUserId
        , CSA.CreatedDateTime         AS CreatedDateTime
        , CSA.ModifiedUserId          AS ModifiedUserId
        , CSA.ModifiedDateTime        AS ModifiedDateTime
        , CSA.LoginId                 AS LoginId
        , CONCAT(CM.ClassName, ' - ', SM.SectionName, ' (', AY.YearName, ')') AS ClassSectionName
    FROM SchoolAcad.ClassSectionAllotment CSA
    INNER JOIN SchoolAcad.AcademicYear AY   ON AY.AcadYearId = CSA.AcadYearId
    INNER JOIN SchoolAcad.ClassMaster CM    ON CM.ClassId = CSA.ClassId
    INNER JOIN SchoolAcad.SectionMaster SM  ON SM.SectionId = CSA.SectionId
    LEFT  JOIN Staff.BasicInfo SBI          ON SBI.StaffId = CSA.ClassTeacherStaffId
    LEFT  JOIN SchoolAcad.RoomMaster R      ON R.RoomId = CSA.HomeRoomId
    WHERE (@AcadYearId IS NULL OR CSA.AcadYearId = @AcadYearId) AND (@ActiveOnly = 0 OR CSA.IsActive = 1)
    ORDER BY AY.FromDate DESC, CM.DisplayOrder, SM.SectionName;

    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       FetchSubjectTypeMaster
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchSubjectTypeMaster', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchSubjectTypeMaster AS SELECT 1'
END
GO

-- EXEC SchoolAcad.FetchSubjectTypeMaster @ActiveOnly = 0
ALTER PROCEDURE [SchoolAcad].[FetchSubjectTypeMaster]
(
    @ActiveOnly BIT = 1
)
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
          ST.SubjectTypeId
        , ST.SubjectTypeName
        , ST.DisplayOrder
        , ST.IsActive
        , ST.CreatedUserId
        , ST.ModifiedUserId
        , ST.ModifiedDateTime
    FROM SchoolAcad.SubjectTypeMaster ST
    WHERE (@ActiveOnly = 0 OR ST.IsActive = 1)
    ORDER BY ST.DisplayOrder ASC;

    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       FetchSubjectMaster
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchSubjectMaster', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchSubjectMaster AS SELECT 1'
END
GO

-- EXEC SchoolAcad.FetchSubjectMaster @ActiveOnly = 0, @IsElective = NULL, @HasComponents = NULL
ALTER PROCEDURE [SchoolAcad].[FetchSubjectMaster]
(
      @ActiveOnly    BIT = 1
    , @IsElective    BIT = NULL     -- 1 = only elective subjects (options for elective groups)
    , @HasComponents BIT = NULL     -- 1 = only subjects split into components
)
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
          S.SubjectId
        , S.SubjectName
        , S.SubjectCode
        , CONCAT(S.SubjectName, CASE WHEN S.SubjectCode IS NULL THEN '' ELSE CONCAT(' (', S.SubjectCode, ')') END) AS SubjectDisplayName
        , S.IsElective
        , S.HasComponents
        , S.DisplayOrder
        , S.Remarks
        , S.IsActive
        , S.CreatedUserId
        , S.ModifiedUserId
        , S.ModifiedDateTime
    FROM SchoolAcad.SubjectMaster S
    WHERE (@ActiveOnly = 0 OR S.IsActive = 1)
      AND (@IsElective IS NULL OR S.IsElective = @IsElective)
      AND (@HasComponents IS NULL OR S.HasComponents = @HasComponents)
    ORDER BY S.DisplayOrder, S.SubjectName;

    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       FetchElectiveGroupMaster
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchElectiveGroupMaster', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchElectiveGroupMaster AS SELECT 1'
END
GO

-- EXEC SchoolAcad.FetchElectiveGroupMaster @ActiveOnly = 0
ALTER PROCEDURE [SchoolAcad].[FetchElectiveGroupMaster]
(
    @ActiveOnly BIT = 1
)
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
          EG.ElectiveGroupId
        , EG.GroupName
        , EG.Remarks
        , EG.IsActive
        , (SELECT COUNT(1) FROM SchoolAcad.ElectiveGroupSubject EGS
            WHERE EGS.ElectiveGroupId = EG.ElectiveGroupId AND EGS.IsActive = 1) AS OptionCount
        , STUFF((SELECT ', ' + S.SubjectName FROM SchoolAcad.ElectiveGroupSubject EGS
                 INNER JOIN SchoolAcad.SubjectMaster S ON S.SubjectId = EGS.SubjectId
                 WHERE EGS.ElectiveGroupId = EG.ElectiveGroupId AND EGS.IsActive = 1
                 ORDER BY S.DisplayOrder, S.SubjectName FOR XML PATH(''), TYPE).value('.', 'NVARCHAR(MAX)'), 1, 2, '') AS Options
        , EG.CreatedUserId
        , EG.ModifiedUserId
        , EG.ModifiedDateTime
    FROM SchoolAcad.ElectiveGroupMaster EG
    WHERE (@ActiveOnly = 0 OR EG.IsActive = 1)
    ORDER BY EG.GroupName;

    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       FetchSubjectComponentMapping
                                       (e.g. Computer -> Theory / Practical / Project rows)
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchSubjectComponentMapping', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchSubjectComponentMapping AS SELECT 1'
END
GO

-- EXEC SchoolAcad.FetchSubjectComponentMapping @SubjectId = NULL, @ActiveOnly = 0
ALTER PROCEDURE [SchoolAcad].[FetchSubjectComponentMapping]
(
      @SubjectId  INT = NULL
    , @ActiveOnly BIT = 1
)
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
          SCM.SubjectComponentId
        , SCM.SubjectId
        , S.SubjectName
        , SCM.SubjectTypeId
        , ST.SubjectTypeName
        , SCM.MaxMarks
        , SCM.PassMarks
        , SCM.DisplayOrder
        , SCM.IsActive
        , (SELECT SUM(X.MaxMarks) FROM SchoolAcad.SubjectComponentMapping X
            WHERE X.SubjectId = SCM.SubjectId AND X.IsActive = 1) AS SubjectTotalMarks
    FROM SchoolAcad.SubjectComponentMapping SCM
    INNER JOIN SchoolAcad.SubjectMaster S      ON S.SubjectId = SCM.SubjectId
    INNER JOIN SchoolAcad.SubjectTypeMaster ST ON ST.SubjectTypeId = SCM.SubjectTypeId
    WHERE (@SubjectId IS NULL OR SCM.SubjectId = @SubjectId)
      AND (@ActiveOnly = 0 OR SCM.IsActive = 1)
    ORDER BY S.DisplayOrder, S.SubjectName, SCM.DisplayOrder;

    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       FetchElectiveGroupSubject
                                       (Tamil / Hindi / French options under a group)
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchElectiveGroupSubject', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchElectiveGroupSubject AS SELECT 1'
END
GO

-- EXEC SchoolAcad.FetchElectiveGroupSubject @ElectiveGroupId = 1, @ActiveOnly = 0
ALTER PROCEDURE [SchoolAcad].[FetchElectiveGroupSubject]
(
      @ElectiveGroupId INT = NULL
    , @ActiveOnly      BIT = 1
)
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
          EGS.ElectiveGroupSubjectId
        , EGS.ElectiveGroupId
        , EG.GroupName
        , EGS.SubjectId
        , S.SubjectName
        , S.SubjectCode
        , EGS.IsActive
        , (SELECT COUNT(1) FROM SchoolAcad.StudentElectiveSubjectMapping M
            INNER JOIN SchoolAcad.AcademicYear AY ON AY.AcadYearId = M.AcadYearId AND AY.IsActive = 1
            WHERE M.ElectiveGroupId = EGS.ElectiveGroupId AND M.SubjectId = EGS.SubjectId AND M.IsActive = 1) AS StudentCount
    FROM SchoolAcad.ElectiveGroupSubject EGS
    INNER JOIN SchoolAcad.ElectiveGroupMaster EG ON EG.ElectiveGroupId = EGS.ElectiveGroupId
    INNER JOIN SchoolAcad.SubjectMaster S        ON S.SubjectId = EGS.SubjectId
    WHERE (@ElectiveGroupId IS NULL OR EGS.ElectiveGroupId = @ElectiveGroupId)
      AND (@ActiveOnly = 0 OR EGS.IsActive = 1)
    ORDER BY EG.GroupName, S.DisplayOrder, S.SubjectName;

    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       FetchClassElectiveGroups
                                       Elective groups allotted to the class of a class-section (that year).
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchClassElectiveGroups', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchClassElectiveGroups AS SELECT 1'
END
GO

-- EXEC SchoolAcad.FetchClassElectiveGroups @ClassSectionAllotmentId = 1
ALTER PROCEDURE [SchoolAcad].[FetchClassElectiveGroups]
(
    @ClassSectionAllotmentId INT
)
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
          EG.ElectiveGroupId
        , EG.GroupName
    FROM SchoolAcad.ClassSectionAllotment CSA
    INNER JOIN SchoolAcad.ClassSubjectAllotment CSB ON CSB.AcadYearId = CSA.AcadYearId AND CSB.ClassId = CSA.ClassId
                                                    AND CSB.ElectiveGroupId IS NOT NULL AND CSB.IsActive = 1
    INNER JOIN SchoolAcad.ElectiveGroupMaster EG    ON EG.ElectiveGroupId = CSB.ElectiveGroupId AND EG.IsActive = 1
    WHERE CSA.ClassSectionAllotmentId = @ClassSectionAllotmentId
    ORDER BY EG.GroupName;

    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       FetchStudentElectiveChoices
                                       Every student of a class-section with their current choice in a group
                                       (NULL = not chosen yet). Used by the Student Elective Subject Mapping screen.
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchStudentElectiveChoices', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchStudentElectiveChoices AS SELECT 1'
END
GO

-- EXEC SchoolAcad.FetchStudentElectiveChoices @ClassSectionAllotmentId = 1, @ElectiveGroupId = 1
ALTER PROCEDURE [SchoolAcad].[FetchStudentElectiveChoices]
(
      @ClassSectionAllotmentId INT
    , @ElectiveGroupId         INT
)
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @AcadYearId TINYINT = (SELECT AcadYearId FROM SchoolAcad.ClassSectionAllotment WHERE ClassSectionAllotmentId = @ClassSectionAllotmentId);

    SELECT
          S.StudentId
        , S.AdmissionNo
        , CONCAT_WS(' ', S.FirstName, S.MiddleName, S.LastName) AS StudentName
        , E.RollNo
        , SEM.StudentElectiveMapId
        , SEM.SubjectId
        , SM.SubjectName
        , SEM.Remarks
        , SEM.ModifiedDateTime
    FROM SchoolAcad.StudentClassEnrollment E
    INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = E.StudentId AND S.StudentStatus = N'Active'
    LEFT  JOIN SchoolAcad.StudentElectiveSubjectMapping SEM
           ON SEM.StudentId = S.StudentId AND SEM.AcadYearId = @AcadYearId
          AND SEM.ElectiveGroupId = @ElectiveGroupId AND SEM.IsActive = 1
    LEFT  JOIN SchoolAcad.SubjectMaster SM ON SM.SubjectId = SEM.SubjectId
    WHERE E.ClassSectionAllotmentId = @ClassSectionAllotmentId AND E.IsCurrent = 1
    ORDER BY ISNULL(E.RollNo, 32767), S.FirstName;

    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       FetchStudentsForElectiveSubject
                                       Roster builder for ONE option (e.g. Tamil): students who have not chosen
                                       anything in the group (available) + students already on this subject
                                       (IsSelected = 1). Students on a DIFFERENT option of the same group are
                                       left out, so a student can never sit in two options of one group.
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchStudentsForElectiveSubject', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchStudentsForElectiveSubject AS SELECT 1'
END
GO

-- EXEC SchoolAcad.FetchStudentsForElectiveSubject @AcadYearId = 1, @ClassId = 1, @ElectiveGroupId = 1, @SubjectId = 3
ALTER PROCEDURE [SchoolAcad].[FetchStudentsForElectiveSubject]
(
      @AcadYearId       TINYINT
    , @ClassId          INT
    , @ElectiveGroupId  INT
    , @SubjectId        INT
)
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
          S.StudentId
        , S.AdmissionNo
        , CONCAT_WS(' ', S.FirstName, S.MiddleName, S.LastName) AS StudentName
        , CONCAT(CM.ClassName, ' - ', SM.SectionName) AS ClassSectionName
        , SEM.StudentElectiveMapId
        , SEM.SubjectId AS CurrentSubjectId
        , CASE WHEN SEM.SubjectId = @SubjectId THEN 1 ELSE 0 END AS IsSelected
    FROM SchoolAcad.StudentClassEnrollment E
    INNER JOIN SchoolAcad.StudAdmnInfo S            ON S.StudentId = E.StudentId AND S.StudentStatus = N'Active'
    INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = E.ClassSectionAllotmentId
    INNER JOIN SchoolAcad.ClassMaster CM            ON CM.ClassId = CSA.ClassId
    INNER JOIN SchoolAcad.SectionMaster SM          ON SM.SectionId = CSA.SectionId
    LEFT  JOIN SchoolAcad.StudentElectiveSubjectMapping SEM
           ON SEM.StudentId = S.StudentId AND SEM.AcadYearId = @AcadYearId
          AND SEM.ElectiveGroupId = @ElectiveGroupId AND SEM.IsActive = 1
    WHERE E.AcadYearId = @AcadYearId AND CSA.ClassId = @ClassId AND E.IsCurrent = 1
      AND (SEM.StudentElectiveMapId IS NULL OR SEM.SubjectId = @SubjectId)
    ORDER BY SM.SectionName, S.FirstName;

    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       FetchStudentElectiveSubjectMapping
                                       (report: who is doing what, per class / group)
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchStudentElectiveSubjectMapping', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchStudentElectiveSubjectMapping AS SELECT 1'
END
GO

-- EXEC SchoolAcad.FetchStudentElectiveSubjectMapping @AcadYearId = 1, @ClassId = NULL, @ElectiveGroupId = NULL
ALTER PROCEDURE [SchoolAcad].[FetchStudentElectiveSubjectMapping]
(
      @AcadYearId       TINYINT
    , @ClassId          INT      = NULL
    , @ElectiveGroupId  INT      = NULL
)
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
          SEM.StudentElectiveMapId
        , SEM.AcadYearId
        , SEM.ClassId
        , CM.ClassName
        , SEM.StudentId
        , ST.AdmissionNo
        , CONCAT_WS(' ', ST.FirstName, ST.MiddleName, ST.LastName) AS StudentName
        , SEM.ElectiveGroupId
        , EG.GroupName
        , SEM.SubjectId
        , S.SubjectName
        , SEM.IsActive
        , SEM.ModifiedDateTime
    FROM SchoolAcad.StudentElectiveSubjectMapping SEM
    INNER JOIN SchoolAcad.ClassMaster CM         ON CM.ClassId = SEM.ClassId
    INNER JOIN SchoolAcad.ElectiveGroupMaster EG ON EG.ElectiveGroupId = SEM.ElectiveGroupId
    INNER JOIN SchoolAcad.SubjectMaster S        ON S.SubjectId = SEM.SubjectId
    INNER JOIN SchoolAcad.StudAdmnInfo ST        ON ST.StudentId = SEM.StudentId
    WHERE SEM.AcadYearId = @AcadYearId
      AND (@ClassId IS NULL OR SEM.ClassId = @ClassId)
      AND (@ElectiveGroupId IS NULL OR SEM.ElectiveGroupId = @ElectiveGroupId)
      AND SEM.IsActive = 1
    ORDER BY CM.DisplayOrder, EG.GroupName, S.SubjectName, ST.FirstName;

    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       FetchClassSubjectAllotment
                                       (LEFT JOINs: a row is either a subject or an elective-group slot)
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchClassSubjectAllotment', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchClassSubjectAllotment AS SELECT 1'
END
GO

-- EXEC SchoolAcad.FetchClassSubjectAllotment @AcadYearId = 1, @ClassId = NULL, @ActiveOnly = 0
ALTER PROCEDURE [SchoolAcad].[FetchClassSubjectAllotment]
(
      @AcadYearId TINYINT = NULL
    , @ClassId    INT     = NULL
    , @ActiveOnly BIT     = 1
)
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
          CSA.ClassSubjectAllotmentId
        , CSA.AcadYearId
        , AY.YearName
        , CSA.ClassId
        , CM.ClassName
        , CSA.SubjectId
        , S.SubjectName
        , CSA.ElectiveGroupId
        , EG.GroupName
        , COALESCE(S.SubjectName, CONCAT(EG.GroupName, ' (elective)')) AS SubjectOrGroup
        , CSA.IsCompulsory
        , CSA.PeriodsPerWeek
        , CSA.Remarks
        , CSA.IsActive
    FROM SchoolAcad.ClassSubjectAllotment CSA
    INNER JOIN SchoolAcad.AcademicYear AY        ON AY.AcadYearId = CSA.AcadYearId
    INNER JOIN SchoolAcad.ClassMaster CM         ON CM.ClassId = CSA.ClassId
    LEFT  JOIN SchoolAcad.SubjectMaster S        ON S.SubjectId = CSA.SubjectId
    LEFT  JOIN SchoolAcad.ElectiveGroupMaster EG ON EG.ElectiveGroupId = CSA.ElectiveGroupId
    WHERE (@AcadYearId IS NULL OR CSA.AcadYearId = @AcadYearId)
      AND (@ClassId    IS NULL OR CSA.ClassId    = @ClassId)
      AND (@ActiveOnly = 0 OR CSA.IsActive = 1)
    ORDER BY AY.FromDate DESC, CM.DisplayOrder, CSA.IsCompulsory DESC, S.DisplayOrder, EG.GroupName;

    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       ROOM TYPE / FACILITY / ROOM
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchRoomTypeMaster', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchRoomTypeMaster AS SELECT 1'
GO
-- EXEC SchoolAcad.FetchRoomTypeMaster @ActiveOnly = 0
ALTER PROCEDURE [SchoolAcad].[FetchRoomTypeMaster] ( @ActiveOnly BIT = 1 )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT RT.RoomTypeId, RT.RoomTypeName, RT.IsActive, RT.CreatedUserId, RT.ModifiedUserId, RT.ModifiedDateTime
    FROM SchoolAcad.RoomTypeMaster RT
    WHERE (@ActiveOnly = 0 OR RT.IsActive = 1)
    ORDER BY RT.RoomTypeName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchFacilityMaster', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchFacilityMaster AS SELECT 1'
END
GO
-- EXEC SchoolAcad.FetchFacilityMaster @ActiveOnly = 0
ALTER PROCEDURE [SchoolAcad].[FetchFacilityMaster] ( @ActiveOnly BIT = 1 )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT F.FacilityId, F.FacilityName, F.IsActive, F.CreatedUserId, F.ModifiedUserId, F.ModifiedDateTime
    FROM SchoolAcad.FacilityMaster F
    WHERE (@ActiveOnly = 0 OR F.IsActive = 1)
    ORDER BY F.FacilityName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchRoomMaster', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchRoomMaster AS SELECT 1'
END
GO
-- EXEC SchoolAcad.FetchRoomMaster @ActiveOnly = 0
ALTER PROCEDURE [SchoolAcad].[FetchRoomMaster]
(
      @ActiveOnly   BIT = 1
    , @RoomTypeId   TINYINT = NULL
)
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
          R.RoomId
        , R.RoomNo
        , R.RoomName
        , CONCAT(R.RoomNo, CASE WHEN R.RoomName IS NULL THEN '' ELSE CONCAT(' - ', R.RoomName) END) AS RoomDisplayName
        , R.RoomTypeId
        , RT.RoomTypeName
        , R.BuildingName
        , R.FloorNo
        , R.Capacity
        , R.RoomStatus
        , R.Remarks
        , R.IsActive
    FROM SchoolAcad.RoomMaster R
    INNER JOIN SchoolAcad.RoomTypeMaster RT ON RT.RoomTypeId = R.RoomTypeId
    WHERE (@ActiveOnly = 0 OR (R.IsActive = 1 AND R.RoomStatus = 'Available'))
      AND (@RoomTypeId IS NULL OR R.RoomTypeId = @RoomTypeId)
    ORDER BY R.BuildingName, R.FloorNo, R.RoomNo;

    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       FetchPeriodMaster
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchPeriodMaster', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchPeriodMaster AS SELECT 1'
END
GO

-- EXEC SchoolAcad.FetchPeriodMaster @ActiveOnly = 1
ALTER PROCEDURE [SchoolAcad].[FetchPeriodMaster]
(
      @ActiveOnly BIT = 1
    , @TeachingOnly BIT = 0     -- 1 = leave out breaks (for dropdowns)
)
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
          PM.PeriodId
        , PM.PeriodNo
        , PM.PeriodName
        , PM.StartTime
        , PM.EndTime
        , PM.IsBreak
        , PM.IsActive
        , PM.CreatedUserId
        , PM.CreatedDateTime
        , PM.ModifiedUserId
        , PM.ModifiedDateTime
        , PM.LoginId
    FROM SchoolAcad.PeriodMaster PM
    WHERE (@ActiveOnly = 0 OR PM.IsActive = 1)
      AND (@TeachingOnly = 0 OR PM.IsBreak = 0)
    ORDER BY PM.PeriodNo ASC;

    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       FetchTeacherSubjectAllotment
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchTeacherSubjectAllotment', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchTeacherSubjectAllotment AS SELECT 1'
END
GO

-- EXEC SchoolAcad.FetchTeacherSubjectAllotment @ActiveOnly = 0, @ClassSectionAllotmentId = NULL, @StaffId = NULL
ALTER PROCEDURE [SchoolAcad].[FetchTeacherSubjectAllotment]
(
      @ActiveOnly              BIT = 1
    , @ClassSectionAllotmentId INT = NULL
    , @StaffId                 INT = NULL
)
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
          TSA.TeacherSubjectAllotmentId
        , TSA.ClassSectionAllotmentId
        , CONCAT(CM.ClassName, ' - ', SM.SectionName, ' (', AY.YearName, ')') AS ClassSectionName
        , CSA.AcadYearId
        , AY.IsActive AS IsCurrentYear
        , CSA.ClassId
        , CM.ClassName
        , TSA.SubjectId
        , S.SubjectName
        , S.SubjectCode
        , TSA.StaffId
        , SBI.StaffCode
        , CONCAT_WS(' ', SBI.FirstName, SBI.LastName) AS StaffName
        , CONCAT(S.SubjectName, ' - ', CONCAT_WS(' ', SBI.FirstName, SBI.LastName)) AS SubjectStaffName
        , CONCAT(CM.ClassName, ' - ', SM.SectionName, ' / ', S.SubjectName, ' (', CONCAT_WS(' ', SBI.FirstName, SBI.LastName), ')') AS AllotmentDisplayName
        , TSA.IsActive
        , TSA.CreatedUserId
        , TSA.CreatedDateTime
        , TSA.ModifiedUserId
        , TSA.ModifiedDateTime
        , TSA.LoginId
    FROM SchoolAcad.TeacherSubjectAllotment TSA
    INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = TSA.ClassSectionAllotmentId
    INNER JOIN SchoolAcad.AcademicYear AY           ON AY.AcadYearId = CSA.AcadYearId
    INNER JOIN SchoolAcad.ClassMaster CM            ON CM.ClassId = CSA.ClassId
    INNER JOIN SchoolAcad.SectionMaster SM          ON SM.SectionId = CSA.SectionId
    INNER JOIN SchoolAcad.SubjectMaster S           ON S.SubjectId = TSA.SubjectId
    INNER JOIN Staff.BasicInfo SBI                  ON SBI.StaffId = TSA.StaffId
    WHERE (@ActiveOnly = 0 OR TSA.IsActive = 1)
      AND (@ClassSectionAllotmentId IS NULL OR TSA.ClassSectionAllotmentId = @ClassSectionAllotmentId)
      AND (@StaffId IS NULL OR TSA.StaffId = @StaffId)
    ORDER BY AY.FromDate DESC, CM.DisplayOrder, SM.SectionName, S.DisplayOrder, SBI.FirstName;

    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       TIMETABLE
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchClassTimetable', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchClassTimetable AS SELECT 1'
END
GO

-- EXEC SchoolAcad.FetchClassTimetable @ClassSectionAllotmentId = 1
ALTER PROCEDURE [SchoolAcad].[FetchClassTimetable]
(
    @ClassSectionAllotmentId INT
)
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
          CT.ClassTimetableId
        , CT.ClassSectionAllotmentId
        , CT.DayOfWeek
        , CT.PeriodId
        , CT.SubjectId
        , S.SubjectName
        , S.SubjectCode
        , CT.StaffId
        , CONCAT_WS(' ', SBI.FirstName, SBI.LastName) AS StaffName
        , TSA.TeacherSubjectAllotmentId
        , CT.RoomId
        , R.RoomNo
        , R.RoomName
        , CT.ElectiveGroupId                 -- set when the class splits for an elective in this period
        , EG.GroupName                        AS ElectiveGroupName
        -- students who attend this period: the whole class, or for an elective only those who chose the subject
        , CASE WHEN CT.ElectiveGroupId IS NULL AND SchoolAcad.fnIsElectiveFor(CT.SubjectId, CT.ClassSectionAllotmentId) = 0
               THEN (SELECT COUNT(1) FROM SchoolAcad.StudentClassEnrollment E
                     INNER JOIN SchoolAcad.StudAdmnInfo ST ON ST.StudentId = E.StudentId AND ST.StudentStatus = N'Active'
                     WHERE E.ClassSectionAllotmentId = CT.ClassSectionAllotmentId AND E.IsCurrent = 1)
               ELSE (SELECT COUNT(1) FROM SchoolAcad.StudentElectiveSubjectMapping M
                     INNER JOIN SchoolAcad.StudentClassEnrollment E ON E.StudentId = M.StudentId AND E.IsCurrent = 1
                                                                   AND E.ClassSectionAllotmentId = CT.ClassSectionAllotmentId
                     INNER JOIN SchoolAcad.StudAdmnInfo ST ON ST.StudentId = M.StudentId AND ST.StudentStatus = N'Active'
                     WHERE M.SubjectId = CT.SubjectId AND M.AcadYearId = E.AcadYearId AND M.IsActive = 1) END AS StudentCount
        , CT.EffectiveFrom
        , CT.EffectiveTo
    FROM SchoolAcad.ClassTimetable CT
    INNER JOIN SchoolAcad.SubjectMaster S ON S.SubjectId = CT.SubjectId
    INNER JOIN Staff.BasicInfo SBI        ON SBI.StaffId = CT.StaffId
    INNER JOIN SchoolAcad.TeacherSubjectAllotment TSA
            ON TSA.ClassSectionAllotmentId = CT.ClassSectionAllotmentId AND TSA.SubjectId = CT.SubjectId AND TSA.StaffId = CT.StaffId
    LEFT  JOIN SchoolAcad.RoomMaster R    ON R.RoomId = CT.RoomId
    LEFT  JOIN SchoolAcad.ElectiveGroupMaster EG ON EG.ElectiveGroupId = CT.ElectiveGroupId
    WHERE CT.ClassSectionAllotmentId = @ClassSectionAllotmentId
      AND CT.IsActive = 1
      AND CT.EffectiveTo IS NULL
    ORDER BY CT.DayOfWeek, CT.PeriodId, S.DisplayOrder;

    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchMyTimetable', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchMyTimetable AS SELECT 1'
END
GO

-- Teacher: pass @StaffId (their periods across classes). Student: pass @StudentId (their class).
-- EXEC SchoolAcad.FetchMyTimetable @StaffId = 1, @StudentId = NULL
ALTER PROCEDURE [SchoolAcad].[FetchMyTimetable]
(
      @StaffId   INT = NULL
    , @StudentId INT = NULL
)
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @AcadYearId TINYINT = (SELECT TOP 1 AcadYearId FROM SchoolAcad.AcademicYear WHERE IsActive = 1 ORDER BY FromDate DESC);
    DECLARE @StudentCSA INT = (SELECT TOP 1 ClassSectionAllotmentId FROM SchoolAcad.StudentClassEnrollment
                               WHERE StudentId = @StudentId AND AcadYearId = @AcadYearId AND IsCurrent = 1);

    SELECT
          CT.DayOfWeek
        , CT.PeriodId
        , S.SubjectName                                      AS Title
        , CASE WHEN @StudentId IS NOT NULL THEN CONCAT_WS(' ', SBI.FirstName, SBI.LastName)
               ELSE CONCAT(CM.ClassName, ' - ', SM.SectionName) END AS Subtitle
        , R.RoomNo                                           AS Note
        , R.RoomName
        , EG.GroupName                                       AS ElectiveGroupName
    FROM SchoolAcad.ClassTimetable CT
    INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = CT.ClassSectionAllotmentId
    INNER JOIN SchoolAcad.ClassMaster CM            ON CM.ClassId = CSA.ClassId
    INNER JOIN SchoolAcad.SectionMaster SM          ON SM.SectionId = CSA.SectionId
    INNER JOIN SchoolAcad.SubjectMaster S           ON S.SubjectId = CT.SubjectId
    INNER JOIN Staff.BasicInfo SBI                  ON SBI.StaffId = CT.StaffId
    LEFT  JOIN SchoolAcad.RoomMaster R              ON R.RoomId = CT.RoomId
    LEFT  JOIN SchoolAcad.ElectiveGroupMaster EG    ON EG.ElectiveGroupId = CT.ElectiveGroupId
    WHERE CSA.AcadYearId = @AcadYearId
      AND CT.IsActive = 1 AND CT.EffectiveTo IS NULL
      AND ((@StaffId IS NOT NULL AND CT.StaffId = @StaffId)
        OR (@StudentId IS NOT NULL AND CT.ClassSectionAllotmentId = @StudentCSA
            -- an elective split: the student goes only to the option they chose (Student Elective Subject Mapping)
            AND (CT.ElectiveGroupId IS NULL
                 OR EXISTS (SELECT 1 FROM SchoolAcad.StudentElectiveSubjectMapping M
                            WHERE M.StudentId = @StudentId AND M.AcadYearId = @AcadYearId AND M.ElectiveGroupId = CT.ElectiveGroupId
                              AND M.SubjectId = CT.SubjectId AND M.IsActive = 1))))
    ORDER BY CT.DayOfWeek, CT.PeriodId;

    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchAlternateTimetable', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchAlternateTimetable AS SELECT 1'
END
GO

-- All timetable periods on the weekday of @AlternateDate, with the substitution recorded for that date.
-- EXEC SchoolAcad.FetchAlternateTimetable @AlternateDate = '2026-11-16', @StaffId = NULL
ALTER PROCEDURE [SchoolAcad].[FetchAlternateTimetable]
(
      @AlternateDate DATE
    , @StaffId       INT = NULL       -- absent teacher filter
)
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @Day TINYINT = (DATEPART(WEEKDAY, @AlternateDate) + @@DATEFIRST - 2) % 7 + 1;   -- 1 = Monday
    DECLARE @AcadYearId TINYINT = (SELECT TOP 1 AcadYearId FROM SchoolAcad.AcademicYear
                                   WHERE @AlternateDate BETWEEN FromDate AND ToDate ORDER BY IsActive DESC);

    SELECT
          CT.ClassTimetableId
        , PM.PeriodId
        , PM.PeriodNo
        , PM.PeriodName
        , PM.StartTime
        , CONCAT(CM.ClassName, ' - ', SM.SectionName) AS ClassSectionName
        , S.SubjectName
        , CT.StaffId
        , CONCAT_WS(' ', SBI.FirstName, SBI.LastName) AS StaffName
        , ALT.AlternateTimetableId
        , ALT.SubstituteStaffId
        , CONCAT_WS(' ', SUB.FirstName, SUB.LastName) AS SubstituteStaffName
        , ALT.SubstituteSubjectId
        , SS.SubjectName                               AS SubstituteSubjectName
        , ALT.Reason
    FROM SchoolAcad.ClassTimetable CT
    INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = CT.ClassSectionAllotmentId
    INNER JOIN SchoolAcad.ClassMaster CM            ON CM.ClassId = CSA.ClassId
    INNER JOIN SchoolAcad.SectionMaster SM          ON SM.SectionId = CSA.SectionId
    INNER JOIN SchoolAcad.PeriodMaster PM           ON PM.PeriodId = CT.PeriodId
    INNER JOIN SchoolAcad.SubjectMaster S           ON S.SubjectId = CT.SubjectId
    INNER JOIN Staff.BasicInfo SBI                  ON SBI.StaffId = CT.StaffId
    LEFT  JOIN SchoolAcad.AlternateTimetable ALT    ON ALT.ClassTimetableId = CT.ClassTimetableId
                                                   AND ALT.AlternateDate = @AlternateDate AND ALT.IsActive = 1
    LEFT  JOIN Staff.BasicInfo SUB                  ON SUB.StaffId = ALT.SubstituteStaffId
    LEFT  JOIN SchoolAcad.SubjectMaster SS          ON SS.SubjectId = ALT.SubstituteSubjectId
    WHERE CT.DayOfWeek = @Day
      AND CSA.AcadYearId = @AcadYearId
      AND CT.IsActive = 1 AND CT.EffectiveFrom <= @AlternateDate AND (CT.EffectiveTo IS NULL OR CT.EffectiveTo >= @AlternateDate)
      AND (@StaffId IS NULL OR CT.StaffId = @StaffId)
    ORDER BY PM.PeriodNo, CM.DisplayOrder, SM.SectionName;

    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       ATTENDANCE
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchStaffClassSections', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchStaffClassSections AS SELECT 1'
END
GO

-- Class-sections a staff member may take attendance for on @OnDate:
-- class teacher, teaches it in the timetable, or substitutes in it that day. @StaffId NULL = every class (admin).
-- EXEC SchoolAcad.FetchStaffClassSections @StaffId = 1, @OnDate = '2026-11-16'
ALTER PROCEDURE [SchoolAcad].[FetchStaffClassSections]
(
      @StaffId INT  = NULL
    , @OnDate  DATE = NULL
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @OnDate = ISNULL(@OnDate, CAST(GETDATE() AS DATE));

    SELECT
          CSA.ClassSectionAllotmentId
        , CONCAT(CM.ClassName, ' - ', SM.SectionName, ' (', AY.YearName, ')') AS ClassSectionName
    FROM SchoolAcad.ClassSectionAllotment CSA
    INNER JOIN SchoolAcad.AcademicYear AY  ON AY.AcadYearId = CSA.AcadYearId
    INNER JOIN SchoolAcad.ClassMaster CM   ON CM.ClassId = CSA.ClassId
    INNER JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CSA.SectionId
    WHERE CSA.IsActive = 1
      AND (@StaffId IS NULL
           OR CSA.ClassTeacherStaffId = @StaffId
           OR EXISTS (SELECT 1 FROM SchoolAcad.ClassTimetable CT
                      WHERE CT.ClassSectionAllotmentId = CSA.ClassSectionAllotmentId AND CT.StaffId = @StaffId AND CT.IsActive = 1)
           OR EXISTS (SELECT 1 FROM SchoolAcad.AlternateTimetable ALT
                      INNER JOIN SchoolAcad.ClassTimetable CT ON CT.ClassTimetableId = ALT.ClassTimetableId
                      WHERE CT.ClassSectionAllotmentId = CSA.ClassSectionAllotmentId
                        AND ALT.SubstituteStaffId = @StaffId AND ALT.AlternateDate = @OnDate AND ALT.IsActive = 1))
    ORDER BY AY.IsActive DESC, AY.FromDate DESC, CM.DisplayOrder, SM.SectionName;

    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchStudentAttendance', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchStudentAttendance AS SELECT 1'
END
GO

-- EXEC SchoolAcad.FetchStudentAttendance @ClassSectionAllotmentId = 1, @AttendanceDate = '2026-11-16'
ALTER PROCEDURE [SchoolAcad].[FetchStudentAttendance]
(
      @ClassSectionAllotmentId INT
    , @AttendanceDate          DATE
)
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
          S.StudentId
        , S.AdmissionNo
        , CONCAT_WS(' ', S.FirstName, S.MiddleName, S.LastName) AS StudentName
        , E.RollNo
        , A.AttendanceStatus
        , A.ForenoonStatus
        , A.AfternoonStatus
        , A.Remarks
        -- approved leave on the day (Full / FN / AN): offered as L when the day is not marked yet
        , (SELECT TOP 1 L.DaySession FROM SchoolAcad.StudentLeaveRequest L WHERE L.StudentId = S.StudentId AND L.Status = N'Approved' AND @AttendanceDate BETWEEN L.FromDate AND L.ToDate ORDER BY CASE L.DaySession WHEN N'Full' THEN 0 ELSE 1 END) AS LeaveSession
    FROM SchoolAcad.StudentClassEnrollment E
    INNER JOIN SchoolAcad.StudAdmnInfo S      ON S.StudentId = E.StudentId AND S.StudentStatus = N'Active'
    LEFT  JOIN SchoolAcad.StudentAttendance A ON A.StudentId = S.StudentId AND A.AttendanceDate = @AttendanceDate AND A.PeriodId IS NULL
    WHERE E.ClassSectionAllotmentId = @ClassSectionAllotmentId
      AND E.IsCurrent = 1
      AND (S.AdmissionDate <= @AttendanceDate OR A.StudentAttendanceId IS NOT NULL)   -- a mid-year joiner appears from the joining date
    ORDER BY ISNULL(E.RollNo, 32767), S.FirstName;

    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchHolidayOnDate', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchHolidayOnDate AS SELECT 1'
END
GO

-- A holiday-category event (Holiday, Exam Holiday ...) on the date, for every class or for the given class.
-- EXEC SchoolAcad.FetchHolidayOnDate @OnDate = '2026-11-16', @ClassId = NULL, @ClassSectionAllotmentId = NULL
ALTER PROCEDURE [SchoolAcad].[FetchHolidayOnDate]
(
      @OnDate                  DATE
    , @ClassId                 INT = NULL
    , @ClassSectionAllotmentId INT = NULL      -- the class is taken from the class-section when given
)
AS
BEGIN
    SET NOCOUNT ON;

    IF @ClassSectionAllotmentId IS NOT NULL
        SELECT @ClassId = ClassId FROM SchoolAcad.ClassSectionAllotment WHERE ClassSectionAllotmentId = @ClassSectionAllotmentId;

    SELECT TOP 1 E.EventTitle, EC.CategoryName, EC.ColorCode, E.StartDate, E.EndDate
    FROM SchoolAcad.AcademicCalendarEvent E
    INNER JOIN SchoolAcad.EventCategoryMaster EC ON EC.EventCategoryId = E.EventCategoryId AND EC.IsHoliday = 1
    WHERE E.IsActive = 1
      AND @OnDate BETWEEN E.StartDate AND E.EndDate
      AND (E.IsForAllClasses = 1 OR @ClassId IS NULL
           OR EXISTS (SELECT 1 FROM SchoolAcad.AcademicCalendarEventClass EC2 WHERE EC2.EventId = E.EventId AND EC2.ClassId = @ClassId))
    ORDER BY E.IsForAllClasses DESC, E.StartDate;

    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchAttendanceReport', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchAttendanceReport AS SELECT 1'
END
GO

-- Per-student totals. Half day = 0.5 present. Percent is of the days marked for that student.
-- EXEC SchoolAcad.FetchAttendanceReport @ClassSectionAllotmentId = 1, @FromDate = '2026-11-01', @ToDate = '2026-11-30'
ALTER PROCEDURE [SchoolAcad].[FetchAttendanceReport]
(
      @ClassSectionAllotmentId INT
    , @FromDate                DATE
    , @ToDate                  DATE
)
AS
BEGIN
    SET NOCOUNT ON;

    ;WITH M AS
    (
        SELECT StudentId, AttendanceStatus, ForenoonStatus, AfternoonStatus
        FROM SchoolAcad.StudentAttendance
        WHERE ClassSectionAllotmentId = @ClassSectionAllotmentId AND PeriodId IS NULL
          AND AttendanceDate BETWEEN @FromDate AND @ToDate
    )
    SELECT
          S.StudentId
        , S.AdmissionNo
        , CONCAT_WS(' ', S.FirstName, S.MiddleName, S.LastName) AS StudentName
        , E.RollNo
        , (SELECT COUNT(DISTINCT AttendanceDate) FROM SchoolAcad.StudentAttendance
            WHERE ClassSectionAllotmentId = @ClassSectionAllotmentId AND PeriodId IS NULL
              AND AttendanceDate BETWEEN @FromDate AND @ToDate) AS WorkingDays
        , SUM(CASE WHEN M.AttendanceStatus = 'P' THEN 1 ELSE 0 END) AS Present
        , SUM(CASE WHEN M.AttendanceStatus = 'A' THEN 1 ELSE 0 END) AS Absent
        , SUM(CASE WHEN M.AttendanceStatus = 'L' THEN 1 ELSE 0 END) AS Leave
        , SUM(CASE WHEN M.AttendanceStatus = 'H' THEN 1 ELSE 0 END) AS HalfDay
        -- sessions: FN + AN, each worth half a day
        , SUM(CASE WHEN M.ForenoonStatus = 'P' THEN 1 ELSE 0 END) + SUM(CASE WHEN M.AfternoonStatus = 'P' THEN 1 ELSE 0 END) AS SessionsPresent
        , SUM(CASE WHEN M.ForenoonStatus = 'A' THEN 1 ELSE 0 END) + SUM(CASE WHEN M.AfternoonStatus = 'A' THEN 1 ELSE 0 END) AS SessionsAbsent
        , SUM(CASE WHEN M.ForenoonStatus = 'L' THEN 1 ELSE 0 END) + SUM(CASE WHEN M.AfternoonStatus = 'L' THEN 1 ELSE 0 END) AS SessionsLeave
        -- on duty (O): away for the school, counted as present
        , SUM(CASE WHEN M.ForenoonStatus = 'O' THEN 1 ELSE 0 END) + SUM(CASE WHEN M.AfternoonStatus = 'O' THEN 1 ELSE 0 END) AS SessionsOnDuty
        , CAST(SUM(CASE WHEN M.ForenoonStatus IN ('P', 'O') THEN 0.5 ELSE 0 END + CASE WHEN M.AfternoonStatus IN ('P', 'O') THEN 0.5 ELSE 0 END) AS DECIMAL(6,1)) AS PresentDays
        , COUNT(M.AttendanceStatus) AS DaysMarked
        , CAST(CASE WHEN COUNT(M.AttendanceStatus) = 0 THEN NULL
               ELSE ROUND((SUM(CASE WHEN M.AttendanceStatus = 'P' THEN 1.0 WHEN M.AttendanceStatus = 'H' THEN 0.5 ELSE 0 END) * 100.0)
                          / COUNT(M.AttendanceStatus), 1) END AS DECIMAL(5,1)) AS AttendancePercent
        -- a mid-year joiner: the joining date and the attendance at the previous school this year (Previous School Records)
        , S.AdmissionDate
        , PS.SchoolName  AS PreviousSchoolName
        , PS.WorkingDays AS PreviousWorkingDays
        , PS.DaysPresent AS PreviousDaysPresent
    FROM SchoolAcad.StudentClassEnrollment E
    INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = E.StudentId AND S.StudentStatus = N'Active'
    LEFT  JOIN M ON M.StudentId = S.StudentId
    LEFT  JOIN SchoolAcad.StudentPreviousSchool PS ON PS.StudentId = S.StudentId AND PS.AcadYearId = E.AcadYearId
    WHERE E.ClassSectionAllotmentId = @ClassSectionAllotmentId AND E.IsCurrent = 1
    GROUP BY S.StudentId, S.AdmissionNo, S.FirstName, S.MiddleName, S.LastName, E.RollNo, S.AdmissionDate, PS.SchoolName, PS.WorkingDays, PS.DaysPresent
    ORDER BY ISNULL(E.RollNo, 32767), S.FirstName;

    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       STUDENT
============================================================================================================*/
IF OBJECT_ID(N'Academic.FetchReligionMaster', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Academic.FetchReligionMaster AS SELECT 1'
GO
-- EXEC Academic.FetchReligionMaster @ActiveOnly = 1
ALTER PROCEDURE [Academic].[FetchReligionMaster] ( @ActiveOnly BIT = 1 )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT ReligionId, ReligionName, IsActive FROM Academic.ReligionMaster
    WHERE (@ActiveOnly = 0 OR IsActive = 1) ORDER BY ReligionId;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Academic.FetchCommunityMaster', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Academic.FetchCommunityMaster AS SELECT 1'
GO
-- EXEC Academic.FetchCommunityMaster @ActiveOnly = 1
ALTER PROCEDURE [Academic].[FetchCommunityMaster] ( @ActiveOnly BIT = 1 )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT CommunityId, CommunityName, IsActive FROM Academic.CommunityMaster
    WHERE (@ActiveOnly = 0 OR IsActive = 1) ORDER BY CommunityId;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchAdmissionApplication', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchAdmissionApplication AS SELECT 1'
END
GO

-- EXEC SchoolAcad.FetchAdmissionApplication @ApplicationStatus = N'Pending'
ALTER PROCEDURE [SchoolAcad].[FetchAdmissionApplication]
(
      @ApplicationStatus NVARCHAR(20) = NULL
    , @ApplicationId     INT = NULL
)
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
          AA.ApplicationId
        , AA.ApplicationNo
        , AA.ApplicationDate
        , AA.AcadYearId
        , AY.YearName
        , AA.ApplyingClassId
        , CM.ClassName
        , AA.FirstName
        , AA.MiddleName
        , AA.LastName
        , CONCAT_WS(' ', AA.FirstName, AA.MiddleName, AA.LastName) AS StudentName
        , AA.Dob
        , AA.Gender
        , AA.FatherName
        , AA.FatherMobileNo
        , AA.MotherName
        , AA.MotherMobileNo
        , AA.Email
        , AA.Address
        , AA.PreviousSchool
        , AA.ApplicationStatus
        , AA.StatusRemarks
        , AA.IsActive
    FROM SchoolAcad.AdmissionApplication AA
    INNER JOIN SchoolAcad.AcademicYear AY ON AY.AcadYearId = AA.AcadYearId
    INNER JOIN SchoolAcad.ClassMaster CM  ON CM.ClassId = AA.ApplyingClassId
    WHERE (@ApplicationStatus IS NULL OR AA.ApplicationStatus = @ApplicationStatus)
      AND (@ApplicationId IS NULL OR AA.ApplicationId = @ApplicationId)
      AND AA.IsActive = 1
    ORDER BY AA.ApplicationId DESC;

    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchAdmissionSections', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchAdmissionSections AS SELECT 1'
END
GO

-- Sections an applicant can be admitted into (class + year applied for), with current strength.
-- EXEC SchoolAcad.FetchAdmissionSections @ApplicationId = 1
ALTER PROCEDURE [SchoolAcad].[FetchAdmissionSections]
(
    @ApplicationId INT
)
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
          CSA.ClassSectionAllotmentId
        , CONCAT(CM.ClassName, ' - ', SM.SectionName) AS ClassSectionName
        , CSA.MaxStrength
        , (SELECT COUNT(1) FROM SchoolAcad.StudentClassEnrollment E
            INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = E.StudentId AND S.StudentStatus = N'Active'
            WHERE E.ClassSectionAllotmentId = CSA.ClassSectionAllotmentId AND E.IsCurrent = 1) AS Strength
        -- the roll number suggested for the new student: one after the highest in the section
        , ISNULL((SELECT MAX(E.RollNo) FROM SchoolAcad.StudentClassEnrollment E
                  WHERE E.ClassSectionAllotmentId = CSA.ClassSectionAllotmentId AND E.IsCurrent = 1), 0) + 1 AS NextRollNo
    FROM SchoolAcad.AdmissionApplication AA
    INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassId = AA.ApplyingClassId AND CSA.AcadYearId = AA.AcadYearId AND CSA.IsActive = 1
    INNER JOIN SchoolAcad.ClassMaster CM            ON CM.ClassId = CSA.ClassId
    INNER JOIN SchoolAcad.SectionMaster SM          ON SM.SectionId = CSA.SectionId
    WHERE AA.ApplicationId = @ApplicationId
    ORDER BY SM.SectionName;

    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchStudAdmnInfo', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchStudAdmnInfo AS SELECT 1'
END
GO

-- EXEC SchoolAcad.FetchStudAdmnInfo @Search = NULL, @ClassSectionAllotmentId = NULL, @StudentId = NULL
ALTER PROCEDURE [SchoolAcad].[FetchStudAdmnInfo]
(
      @Search                  NVARCHAR(100) = NULL   -- name / admission no / mobile
    , @ClassSectionAllotmentId INT = NULL
    , @StudentId               INT = NULL
)
AS
BEGIN
    SET NOCOUNT ON;

    SELECT TOP (500)
          S.StudentId
        , S.AdmissionNo
        , S.AdmissionDate
        , S.AdmissionAcadYearId
        , S.AdmissionClassId
        , S.FirstName
        , S.MiddleName
        , S.LastName
        , CONCAT_WS(' ', S.FirstName, S.MiddleName, S.LastName) AS StudentName
        , S.Dob
        , S.Gender
        , S.BloodGroup
        , S.ReligionId
        , S.CommunityId
        , S.MotherTongue
        , S.Nationality
        , S.FatherName
        , S.FatherMobileNo
        , S.FatherEmail
        , S.FatherOccupation
        , S.MotherName
        , S.MotherMobileNo
        , S.MotherEmail
        , S.MotherOccupation
        , S.GuardianName
        , S.GuardianMobileNo
        , S.GuardianRelation
        , S.MobileNo
        , S.Email
        , S.CommunicationAddress
        , S.StudentAadhaarLast4
        , S.StudentType
        , S.StudentStatus
        , S.IsActive
        , E.ClassSectionAllotmentId
        , CONCAT(CM.ClassName, ' - ', SM.SectionName) AS ClassSectionName
        , E.RollNo
        , S.PhotoPath
        , S.PhotoSizeBytes
        , S.ModifiedDateTime
    FROM SchoolAcad.StudAdmnInfo S
    LEFT JOIN SchoolAcad.StudentClassEnrollment E   ON E.StudentId = S.StudentId AND E.IsCurrent = 1
    LEFT JOIN SchoolAcad.ClassSectionAllotment CSA  ON CSA.ClassSectionAllotmentId = E.ClassSectionAllotmentId
    LEFT JOIN SchoolAcad.ClassMaster CM             ON CM.ClassId = CSA.ClassId
    LEFT JOIN SchoolAcad.SectionMaster SM           ON SM.SectionId = CSA.SectionId
    WHERE (@StudentId IS NULL OR S.StudentId = @StudentId)
      AND (@ClassSectionAllotmentId IS NULL OR E.ClassSectionAllotmentId = @ClassSectionAllotmentId)
      AND (@Search IS NULL OR S.FirstName LIKE '%' + @Search + '%' OR S.LastName LIKE '%' + @Search + '%'
           OR S.AdmissionNo LIKE '%' + @Search + '%' OR S.MobileNo LIKE '%' + @Search + '%' OR S.FatherMobileNo LIKE '%' + @Search + '%')
    ORDER BY S.FirstName, S.LastName;

    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       STAFF
============================================================================================================*/
IF OBJECT_ID(N'Staff.FetchBasicInfo', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE Staff.FetchBasicInfo AS SELECT 1'
END
GO

-- EXEC Staff.FetchBasicInfo @ActiveOnly = NULL, @StaffType = NULL, @Search = NULL, @StaffId = NULL
ALTER PROCEDURE [Staff].[FetchBasicInfo]
(
      @ActiveOnly BIT           = NULL     -- NULL = all, 1 = active, 0 = inactive / relieved
    , @StaffType  NVARCHAR(20)  = NULL
    , @Search     NVARCHAR(100) = NULL
    , @StaffId    INT           = NULL
)
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
          SBI.StaffId
        , SBI.StaffCode
        , SBI.FirstName
        , SBI.LastName
        , CONCAT_WS(' ', SBI.FirstName, SBI.LastName) AS StaffName
        , CONCAT(CONCAT_WS(' ', SBI.FirstName, SBI.LastName), ' (', SBI.StaffCode, ')') AS StaffDisplayName
        , SBI.Gender
        , SBI.Dob
        , SBI.DateOfJoining
        , SBI.StaffType
        , SBI.Designation
        , SBI.Department
        , SBI.Qualification
        , SBI.ExperienceYears
        , SBI.MobileNo
        , SBI.Email
        , SBI.BloodGroup
        , SBI.EmergencyContactNo
        , SBI.Address
        , SBI.RelievingDate
        , SBI.Remarks
        , SBI.IsActive
        , SBI.PhotoPath
        , SBI.PhotoSizeBytes
        , U.UserId                AS LoginUserId
        , U.UserName              AS LoginUserName
        , RM.RoleName             AS LoginRoleName
        , U.IsActive              AS LoginIsActive
    FROM Staff.BasicInfo SBI
    LEFT JOIN HR.Users U        ON U.StaffId = SBI.StaffId
    LEFT JOIN HR.RoleMaster RM  ON RM.RoleId = U.RoleId
    WHERE (@ActiveOnly IS NULL OR SBI.IsActive = @ActiveOnly)
      AND (@StaffType IS NULL OR SBI.StaffType = @StaffType)
      AND (@StaffId IS NULL OR SBI.StaffId = @StaffId)
      AND (@Search IS NULL OR SBI.FirstName LIKE '%' + @Search + '%' OR SBI.LastName LIKE '%' + @Search + '%'
           OR SBI.StaffCode LIKE '%' + @Search + '%' OR SBI.MobileNo LIKE '%' + @Search + '%'
           OR SBI.Designation LIKE '%' + @Search + '%' OR SBI.Department LIKE '%' + @Search + '%')
    ORDER BY SBI.StaffCode;

    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Staff.FetchStaffSuggestions', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Staff.FetchStaffSuggestions AS SELECT 1'
GO
-- Distinct designations and departments already used, for the form's suggestions.
-- EXEC Staff.FetchStaffSuggestions
ALTER PROCEDURE [Staff].[FetchStaffSuggestions]
AS
BEGIN
    SET NOCOUNT ON;
    SELECT DISTINCT N'Designation' AS Kind, Designation AS Value FROM Staff.BasicInfo WHERE Designation IS NOT NULL
    UNION
    SELECT DISTINCT N'Department', Department FROM Staff.BasicInfo WHERE Department IS NOT NULL
    ORDER BY Kind, Value;
    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       DASHBOARD
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchDashboardCounts', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchDashboardCounts AS SELECT 1'
GO
-- EXEC SchoolAcad.FetchDashboardCounts
ALTER PROCEDURE [SchoolAcad].[FetchDashboardCounts]
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @AcadYearId TINYINT = (SELECT TOP 1 AcadYearId FROM SchoolAcad.AcademicYear WHERE IsActive = 1 ORDER BY FromDate DESC);

    DECLARE @YearFrom DATE, @YearTo DATE, @Today DATE = CAST(GETDATE() AS DATE);
    SELECT @YearFrom = FromDate, @YearTo = ToDate FROM SchoolAcad.AcademicYear WHERE AcadYearId = @AcadYearId;

    -- the latest day (up to today) with attendance taken in this year
    DECLARE @AttDate DATE = (SELECT MAX(A.AttendanceDate) FROM SchoolAcad.StudentAttendance A
                             INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = A.ClassSectionAllotmentId
                             WHERE CSA.AcadYearId = @AcadYearId AND A.PeriodId IS NULL AND A.AttendanceDate <= @Today);

    SELECT
          (SELECT COUNT(1) FROM SchoolAcad.StudAdmnInfo WHERE StudentStatus = N'Active')                    AS ActiveStudents
        , (SELECT COUNT(1) FROM SchoolAcad.StudAdmnInfo)                                                    AS TotalStudents
        , (SELECT COUNT(1) FROM SchoolAcad.StudAdmnInfo WHERE StudentStatus = N'Active' AND Gender = N'Male')   AS MaleStudents
        , (SELECT COUNT(1) FROM SchoolAcad.StudAdmnInfo WHERE StudentStatus = N'Active' AND Gender = N'Female') AS FemaleStudents
        , (SELECT COUNT(1) FROM SchoolAcad.StudAdmnInfo WHERE StudentStatus = N'Active' AND Gender = N'Other')  AS OtherGenderStudents
        , (SELECT COUNT(1) FROM SchoolAcad.StudAdmnInfo WHERE StudentStatus = N'Active' AND StudentType = N'Hosteller')   AS HostelStudents
        , (SELECT COUNT(1) FROM SchoolAcad.StudAdmnInfo WHERE StudentStatus = N'Active' AND StudentType = N'Day Scholar') AS DayScholarStudents
        , (SELECT COUNT(1) FROM SchoolAcad.StudAdmnInfo WHERE StudentStatus = N'Discontinued')              AS DiscontinuedStudents
        , (SELECT COUNT(1) FROM SchoolAcad.StudAdmnInfo WHERE StudentStatus = N'TC')                        AS TcStudents
        , (SELECT COUNT(1) FROM SchoolAcad.StudAdmnInfo WHERE AdmissionAcadYearId = @AcadYearId)            AS NewAdmissions
        , (SELECT COUNT(1) FROM SchoolAcad.AdmissionApplication WHERE ApplicationStatus = N'Pending' AND IsActive = 1) AS PendingApplications
        , (SELECT COUNT(1) FROM SchoolAcad.ClassMaster WHERE IsActive = 1)                                   AS Classes
        , (SELECT COUNT(1) FROM SchoolAcad.ClassSectionAllotment WHERE AcadYearId = @AcadYearId AND IsActive = 1) AS ClassSections
        , (SELECT ISNULL(SUM(CAST(MaxStrength AS INT)), 0) FROM SchoolAcad.ClassSectionAllotment
           WHERE AcadYearId = @AcadYearId AND IsActive = 1)                                                  AS TotalCapacity
        , (SELECT COUNT(1) FROM SchoolAcad.StudentClassEnrollment E
           INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = E.StudentId AND S.StudentStatus = N'Active'
           WHERE E.AcadYearId = @AcadYearId AND E.IsCurrent = 1)                                             AS EnrolledStudents
        , (SELECT COUNT(1) FROM SchoolAcad.SubjectMaster WHERE IsActive = 1)                                 AS Subjects
        , (SELECT COUNT(1) FROM Staff.BasicInfo WHERE IsActive = 1 AND StaffType = N'Teaching')              AS TeachingStaff
        , (SELECT COUNT(1) FROM Staff.BasicInfo WHERE IsActive = 1 AND StaffType = N'Non-Teaching')          AS NonTeachingStaff
        , (SELECT COUNT(1) FROM Staff.BasicInfo WHERE IsActive = 1)                                          AS TotalStaff
        , @AttDate                                                                                           AS AttendanceDate
        , (SELECT COUNT(1) FROM SchoolAcad.StudentAttendance WHERE AttendanceDate = @AttDate AND PeriodId IS NULL AND AttendanceStatus = 'P') AS PresentCount
        , (SELECT COUNT(1) FROM SchoolAcad.StudentAttendance WHERE AttendanceDate = @AttDate AND PeriodId IS NULL AND AttendanceStatus = 'A') AS AbsentCount
        , (SELECT COUNT(1) FROM SchoolAcad.StudentAttendance WHERE AttendanceDate = @AttDate AND PeriodId IS NULL AND AttendanceStatus = 'L') AS LeaveCount
        , (SELECT COUNT(1) FROM SchoolAcad.StudentAttendance WHERE AttendanceDate = @AttDate AND PeriodId IS NULL AND AttendanceStatus = 'H') AS HalfDayCount
        , (SELECT COUNT(DISTINCT ClassSectionAllotmentId) FROM SchoolAcad.StudentAttendance WHERE AttendanceDate = @AttDate AND PeriodId IS NULL) AS SectionsMarked
        , (SELECT CAST(ROUND(100.0 * SUM(CASE A.AttendanceStatus WHEN 'P' THEN 1.0 WHEN 'H' THEN 0.5 ELSE 0 END) / NULLIF(COUNT(1), 0), 1) AS DECIMAL(5,1))
           FROM SchoolAcad.StudentAttendance A
           INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = A.ClassSectionAllotmentId
           WHERE CSA.AcadYearId = @AcadYearId AND A.PeriodId IS NULL)                                        AS YearAttendancePercent
        , (SELECT COUNT(1) FROM SchoolAcad.LessonPlan WHERE IsActive = 1 AND PlanStatus = 'Submitted')      AS LessonPlansToReview
        , (SELECT COUNT(1) FROM SchoolAcad.TestSchedule WHERE IsActive = 1 AND MarkStatus = N'Submitted')   AS MarksToVerify
        , (SELECT COUNT(1) FROM SchoolAcad.TestSchedule TS INNER JOIN SchoolAcad.TestMaster T ON T.TestId = TS.TestId
           WHERE TS.IsActive = 1 AND T.AcadYearId = @AcadYearId AND TS.TestDate >= @Today)                   AS UpcomingPapers
        , (SELECT COUNT(1) FROM SchoolAcad.Homework WHERE IsActive = 1 AND IsPublished = 1 AND DueDate >= @Today) AS OpenHomework
        , (SELECT YearName FROM SchoolAcad.AcademicYear WHERE AcadYearId = @AcadYearId)                      AS CurrentYearName;

    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       LESSON PLAN
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchLessonPlan', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchLessonPlan AS SELECT 1'
END
GO

-- @TeacherStaffId limits a teacher to their own plans. @AcadYearId NULL = the active year.
-- EXEC SchoolAcad.FetchLessonPlan @AcadYearId = NULL, @ClassId = NULL, @SubjectId = NULL, @TeacherStaffId = NULL, @PlanStatus = NULL
ALTER PROCEDURE [SchoolAcad].[FetchLessonPlan]
(
      @AcadYearId      TINYINT = NULL
    , @ClassId         INT = NULL
    , @SubjectId       INT = NULL
    , @TeacherStaffId  INT = NULL
    , @PlanStatus      NVARCHAR(20) = NULL
    , @LessonPlanId    INT = NULL
)
AS
BEGIN
    SET NOCOUNT ON;
    IF @AcadYearId IS NULL AND @LessonPlanId IS NULL
        SET @AcadYearId = (SELECT TOP 1 AcadYearId FROM SchoolAcad.AcademicYear WHERE IsActive = 1 ORDER BY FromDate DESC);

    SELECT
          LP.LessonPlanId
        , LP.AcadYearId
        , AY.YearName
        , LP.ClassId
        , CM.ClassName
        , LP.SubjectId
        , S.SubjectName
        , LP.TeacherStaffId
        , CONCAT_WS(' ', SBI.FirstName, SBI.LastName) AS TeacherName
        , LP.UnitName
        , LP.TopicTitle
        , LP.Objectives
        , LP.TeachingMethod
        , LP.ResourcesRequired
        , LP.AssessmentPlan
        , LP.PlannedStartDate
        , LP.PlannedEndDate
        , LP.PeriodsRequired
        , LP.PlanStatus
        , LP.SubmittedDateTime
        , LP.ApprovedUserId
        , U.DisplayName AS ApprovedByName
        , LP.ApprovedDateTime
        , LP.ReviewRemarks
        , LP.ActualCompletionDate
        , LP.Remarks
        , LP.IsActive
        , CAST(CASE WHEN LP.PlanStatus NOT IN ('Completed', 'Approved') AND LP.PlannedEndDate < CAST(GETDATE() AS DATE) THEN 1 ELSE 0 END AS BIT) AS IsOverdue
        , (SELECT COUNT(1) FROM SchoolAcad.Homework H WHERE H.LessonPlanId = LP.LessonPlanId AND H.IsActive = 1) AS HomeworkCount
    FROM SchoolAcad.LessonPlan LP
    INNER JOIN SchoolAcad.AcademicYear AY  ON AY.AcadYearId = LP.AcadYearId
    INNER JOIN SchoolAcad.ClassMaster CM   ON CM.ClassId = LP.ClassId
    INNER JOIN SchoolAcad.SubjectMaster S  ON S.SubjectId = LP.SubjectId
    INNER JOIN Staff.BasicInfo SBI         ON SBI.StaffId = LP.TeacherStaffId
    LEFT  JOIN HR.Users U                  ON U.UserId = LP.ApprovedUserId
    WHERE LP.IsActive = 1
      AND (@LessonPlanId IS NULL OR LP.LessonPlanId = @LessonPlanId)
      AND (@AcadYearId IS NULL OR LP.AcadYearId = @AcadYearId)
      AND (@ClassId IS NULL OR LP.ClassId = @ClassId)
      AND (@SubjectId IS NULL OR LP.SubjectId = @SubjectId)
      AND (@TeacherStaffId IS NULL OR LP.TeacherStaffId = @TeacherStaffId)
      AND (@PlanStatus IS NULL OR LP.PlanStatus = @PlanStatus)
    ORDER BY LP.PlannedStartDate, CM.DisplayOrder, S.DisplayOrder;

    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       HOMEWORK
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchHomework', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchHomework AS SELECT 1'
END
GO

-- Staff view. @StaffId limits a teacher to their own homework.
-- EXEC SchoolAcad.FetchHomework @ClassSectionAllotmentId = NULL, @SubjectId = NULL, @StaffId = NULL, @HomeworkId = NULL
ALTER PROCEDURE [SchoolAcad].[FetchHomework]
(
      @ClassSectionAllotmentId INT = NULL
    , @SubjectId               INT = NULL
    , @StaffId                 INT = NULL
    , @HomeworkId              INT = NULL
)
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
          H.HomeworkId
        , H.ClassSectionAllotmentId
        , CONCAT(CM.ClassName, ' - ', SM.SectionName) AS ClassSectionName
        , H.SubjectId
        , S.SubjectName
        , H.StaffId
        , CONCAT_WS(' ', SBI.FirstName, SBI.LastName) AS StaffName
        , TSA.TeacherSubjectAllotmentId
        , H.LessonPlanId
        , LP.TopicTitle AS LessonTopic
        , H.Title
        , H.Description
        , H.AssignedDate
        , H.DueDate
        , H.MaxMarks
        , H.AttachmentPath
        , H.IsPublished
        , H.IsActive
        , (SELECT COUNT(1) FROM SchoolAcad.HomeworkSubmission X WHERE X.HomeworkId = H.HomeworkId AND X.IsActive = 1) AS TotalStudents
        , (SELECT COUNT(1) FROM SchoolAcad.HomeworkSubmission X WHERE X.HomeworkId = H.HomeworkId AND X.IsActive = 1
                                                                 AND X.SubmissionStatus IN ('Submitted', 'Late', 'Checked')) AS SubmittedCount
        , (SELECT COUNT(1) FROM SchoolAcad.HomeworkSubmission X WHERE X.HomeworkId = H.HomeworkId AND X.IsActive = 1
                                                                 AND X.SubmissionStatus = 'Checked') AS CheckedCount
    FROM SchoolAcad.Homework H
    INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = H.ClassSectionAllotmentId
    INNER JOIN SchoolAcad.ClassMaster CM            ON CM.ClassId = CSA.ClassId
    INNER JOIN SchoolAcad.SectionMaster SM          ON SM.SectionId = CSA.SectionId
    INNER JOIN SchoolAcad.SubjectMaster S           ON S.SubjectId = H.SubjectId
    INNER JOIN Staff.BasicInfo SBI                  ON SBI.StaffId = H.StaffId
    INNER JOIN SchoolAcad.TeacherSubjectAllotment TSA
            ON TSA.ClassSectionAllotmentId = H.ClassSectionAllotmentId AND TSA.SubjectId = H.SubjectId AND TSA.StaffId = H.StaffId
    LEFT  JOIN SchoolAcad.LessonPlan LP             ON LP.LessonPlanId = H.LessonPlanId
    WHERE H.IsActive = 1
      AND (@HomeworkId IS NULL OR H.HomeworkId = @HomeworkId)
      AND (@ClassSectionAllotmentId IS NULL OR H.ClassSectionAllotmentId = @ClassSectionAllotmentId)
      AND (@SubjectId IS NULL OR H.SubjectId = @SubjectId)
      AND (@StaffId IS NULL OR H.StaffId = @StaffId)
    ORDER BY H.DueDate DESC, H.HomeworkId DESC;

    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchHomeworkSubmission', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchHomeworkSubmission AS SELECT 1'
END
GO

-- Every student a homework was given to, with their submission.
-- EXEC SchoolAcad.FetchHomeworkSubmission @HomeworkId = 1
ALTER PROCEDURE [SchoolAcad].[FetchHomeworkSubmission]
(
    @HomeworkId INT
)
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
          HS.HomeworkSubmissionId
        , HS.HomeworkId
        , HS.StudentId
        , ST.AdmissionNo
        , CONCAT_WS(' ', ST.FirstName, ST.MiddleName, ST.LastName) AS StudentName
        , E.RollNo
        , HS.SubmissionStatus
        , HS.SubmittedDateTime
        , HS.SubmissionFilePath
        , HS.StudentRemarks
        , HS.MarksObtained
        , HS.TeacherRemarks
        , HS.CheckedDateTime
    FROM SchoolAcad.HomeworkSubmission HS
    INNER JOIN SchoolAcad.Homework H          ON H.HomeworkId = HS.HomeworkId
    INNER JOIN SchoolAcad.StudAdmnInfo ST     ON ST.StudentId = HS.StudentId
    LEFT  JOIN SchoolAcad.StudentClassEnrollment E ON E.StudentId = HS.StudentId AND E.ClassSectionAllotmentId = H.ClassSectionAllotmentId
    WHERE HS.HomeworkId = @HomeworkId AND HS.IsActive = 1
    ORDER BY ISNULL(E.RollNo, 32767), ST.FirstName;

    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchStudentHomework', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchStudentHomework AS SELECT 1'
END
GO

-- A student's own published homework (rows are created when the teacher publishes, already
-- filtered to students who take the subject, so electives only reach the students who chose them).
-- EXEC SchoolAcad.FetchStudentHomework @StudentId = 1
ALTER PROCEDURE [SchoolAcad].[FetchStudentHomework]
(
    @StudentId INT
)
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
          H.HomeworkId
        , S.SubjectName
        , CONCAT_WS(' ', SBI.FirstName, SBI.LastName) AS StaffName
        , H.Title
        , H.Description
        , H.AssignedDate
        , H.DueDate
        , H.MaxMarks
        , H.AttachmentPath
        , HS.HomeworkSubmissionId
        , HS.SubmissionStatus
        , HS.SubmittedDateTime
        , HS.SubmissionFilePath
        , HS.StudentRemarks
        , HS.MarksObtained
        , HS.TeacherRemarks
        , CAST(CASE WHEN HS.SubmissionStatus = 'Pending' AND H.DueDate < CAST(GETDATE() AS DATE) THEN 1 ELSE 0 END AS BIT) AS IsOverdue
    FROM SchoolAcad.HomeworkSubmission HS
    INNER JOIN SchoolAcad.Homework H      ON H.HomeworkId = HS.HomeworkId AND H.IsActive = 1 AND H.IsPublished = 1
    INNER JOIN SchoolAcad.SubjectMaster S ON S.SubjectId = H.SubjectId
    INNER JOIN Staff.BasicInfo SBI        ON SBI.StaffId = H.StaffId
    WHERE HS.StudentId = @StudentId AND HS.IsActive = 1
    ORDER BY CASE WHEN HS.SubmissionStatus = 'Pending' THEN 0 ELSE 1 END, H.DueDate DESC;

    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       FACILITY / ROOM-FACILITY
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchRoomFacilityMapping', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchRoomFacilityMapping AS SELECT 1'
GO
-- EXEC SchoolAcad.FetchRoomFacilityMapping @ActiveOnly = 0, @RoomId = NULL
ALTER PROCEDURE [SchoolAcad].[FetchRoomFacilityMapping]
(
      @ActiveOnly BIT = 1
    , @RoomId     INT = NULL
)
AS
BEGIN
    SET NOCOUNT ON;
    SELECT
          RF.RoomFacilityId
        , RF.RoomId
        , CONCAT(R.RoomNo, CASE WHEN R.RoomName IS NULL THEN '' ELSE CONCAT(' - ', R.RoomName) END) AS RoomDisplayName
        , RT.RoomTypeName
        , RF.FacilityId
        , F.FacilityName
        , RF.Quantity
        , RF.IsActive
    FROM SchoolAcad.RoomFacilityMapping RF
    INNER JOIN SchoolAcad.RoomMaster R      ON R.RoomId = RF.RoomId
    INNER JOIN SchoolAcad.RoomTypeMaster RT ON RT.RoomTypeId = R.RoomTypeId
    INNER JOIN SchoolAcad.FacilityMaster F  ON F.FacilityId = RF.FacilityId
    WHERE (@ActiveOnly = 0 OR RF.IsActive = 1)
      AND (@RoomId IS NULL OR RF.RoomId = @RoomId)
    ORDER BY R.RoomNo, F.FacilityName;
    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       GRADE / TEST
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchGradeMaster', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchGradeMaster AS SELECT 1'
GO
-- EXEC SchoolAcad.FetchGradeMaster @ActiveOnly = 0
ALTER PROCEDURE [SchoolAcad].[FetchGradeMaster] ( @ActiveOnly BIT = 1 )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT G.GradeId, G.GradeName, G.MinPercentage, G.MaxPercentage, G.GradePoint, G.Description, G.IsPass,
           G.DisplayOrder, G.IsActive,
           CONCAT(G.GradeName, ' (', CONVERT(NVARCHAR(10), G.MinPercentage), ' - ', CONVERT(NVARCHAR(10), G.MaxPercentage), '%)') AS GradeRange,
           -- who set the grade up and when it last changed (Grade Creation list)
           CU.DisplayName AS CreatedByName, G.CreatedDateTime,
           MU.DisplayName AS ModifiedByName, G.ModifiedDateTime,
           ISNULL(G.ModifiedDateTime, G.CreatedDateTime) AS LastUpdated,
           ISNULL(MU.DisplayName, CU.DisplayName) AS LastUpdatedBy
    FROM SchoolAcad.GradeMaster G
    LEFT JOIN HR.Users CU ON CU.UserId = G.CreatedUserId
    LEFT JOIN HR.Users MU ON MU.UserId = G.ModifiedUserId
    WHERE (@ActiveOnly = 0 OR G.IsActive = 1)
    ORDER BY G.MaxPercentage DESC;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchTestMaster', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchTestMaster AS SELECT 1'
GO
-- EXEC SchoolAcad.FetchTestMaster @ActiveOnly = 0, @AcadYearId = NULL
ALTER PROCEDURE [SchoolAcad].[FetchTestMaster]
(
      @ActiveOnly BIT = 1
    , @AcadYearId TINYINT = NULL
)
AS
BEGIN
    SET NOCOUNT ON;
    SELECT
          T.TestId
        , T.AcadYearId
        , AY.YearName
        , T.TestName
        , CONCAT(T.TestName, ' (', AY.YearName, ')') AS TestDisplayName
        , T.TestType
        , T.MaxMarks
        , T.PassMarks
        , T.Weightage
        , T.StartDate
        , T.EndDate
        , T.Description
        , T.IsActive
        , (SELECT COUNT(1) FROM SchoolAcad.TestSchedule TS WHERE TS.TestId = T.TestId AND TS.IsActive = 1 AND TS.IsRetest = 0) AS PaperCount
    FROM SchoolAcad.TestMaster T
    INNER JOIN SchoolAcad.AcademicYear AY ON AY.AcadYearId = T.AcadYearId
    WHERE (@ActiveOnly = 0 OR T.IsActive = 1)
      AND (@AcadYearId IS NULL OR T.AcadYearId = @AcadYearId)
    ORDER BY AY.FromDate DESC, ISNULL(T.StartDate, '9999-12-31'), T.TestName;
    SET NOCOUNT OFF;
END
GO

/*---------------------------------------------------------------------------------------------------------
  SchoolAcad.fnTestScheduleStudents : the students who sit one test paper.
    - enrolled in the paper's class-section (that year), Active (or already have a mark)
    - elective subject: only the students who chose it
    - re-test: only the students who were absent or below the pass mark in the original paper
---------------------------------------------------------------------------------------------------------*/
IF OBJECT_ID(N'SchoolAcad.fnTestScheduleStudents', N'IF') IS NULL
    EXEC sp_executesql N'CREATE FUNCTION SchoolAcad.fnTestScheduleStudents (@TestScheduleId INT) RETURNS TABLE AS RETURN SELECT 1 AS StudentId'
GO
-- SELECT * FROM SchoolAcad.fnTestScheduleStudents(1)
ALTER FUNCTION [SchoolAcad].[fnTestScheduleStudents] (@TestScheduleId INT)
RETURNS TABLE
AS
RETURN
    SELECT E.StudentId, E.RollNo
    FROM SchoolAcad.TestSchedule TS
    INNER JOIN SchoolAcad.ClassSectionAllotment CSA  ON CSA.ClassSectionAllotmentId = TS.ClassSectionAllotmentId
    INNER JOIN SchoolAcad.SubjectMaster S            ON S.SubjectId = TS.SubjectId
    INNER JOIN SchoolAcad.StudentClassEnrollment E   ON E.ClassSectionAllotmentId = TS.ClassSectionAllotmentId
    INNER JOIN SchoolAcad.StudAdmnInfo ST            ON ST.StudentId = E.StudentId
    LEFT  JOIN SchoolAcad.TestSchedule P             ON P.TestScheduleId = TS.ParentTestScheduleId
    WHERE TS.TestScheduleId = @TestScheduleId
      AND (ST.StudentStatus = N'Active'
           OR EXISTS (SELECT 1 FROM SchoolAcad.StudentMark M WHERE M.TestScheduleId = TS.TestScheduleId AND M.StudentId = E.StudentId))
      -- a student who joined after the paper was written did not sit it (their marks come from the previous school)
      AND (ST.AdmissionDate <= TS.TestDate
           OR EXISTS (SELECT 1 FROM SchoolAcad.StudentMark M WHERE M.TestScheduleId = TS.TestScheduleId AND M.StudentId = E.StudentId))
      AND (SchoolAcad.fnIsElectiveFor(TS.SubjectId, TS.ClassSectionAllotmentId) = 0
           OR EXISTS (SELECT 1 FROM SchoolAcad.StudentElectiveSubjectMapping EM
                      WHERE EM.StudentId = E.StudentId AND EM.AcadYearId = CSA.AcadYearId AND EM.SubjectId = TS.SubjectId AND EM.IsActive = 1))
      AND (TS.IsRetest = 0
           OR EXISTS (SELECT 1 FROM SchoolAcad.StudentMark PM
                      WHERE PM.TestScheduleId = TS.ParentTestScheduleId AND PM.StudentId = E.StudentId
                        AND (PM.IsAbsent = 1 OR PM.MarksObtained < P.PassMarks)));
GO

/*=========================================================================================================
                                       FetchTestSchedule  (Test Date Scheduling / Re-Test Scheduling / Mark Entry)
  @IsRetest      : 0 = test papers, 1 = re-tests, NULL = both
  @ActingStaffId : teacher - only papers of their own class-section + subject, or that they invigilate
  @ViewerStudentId : student - only papers of their own class-section (and their electives)
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchTestSchedule', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchTestSchedule AS SELECT 1'
GO
-- EXEC SchoolAcad.FetchTestSchedule @ActiveOnly = 0, @IsRetest = 0
ALTER PROCEDURE [SchoolAcad].[FetchTestSchedule]
(
      @ActiveOnly              BIT = 1
    , @IsRetest                BIT = NULL
    , @TestScheduleId          INT = NULL
    , @TestId                  INT = NULL
    , @ClassSectionAllotmentId INT = NULL
    , @MarkStatus              NVARCHAR(20) = NULL
    , @ActingStaffId           INT = NULL
    , @ViewerStudentId         INT = NULL
)
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
          TS.TestScheduleId
        , TS.TestId
        , T.TestName
        , T.TestType
        , CSA.AcadYearId
        , TS.ClassSectionAllotmentId
        , CONCAT(CM.ClassName, ' - ', SM.SectionName) AS ClassSectionName
        , TS.SubjectId
        , S.SubjectName
        , TSA.TeacherSubjectAllotmentId
        , TSA.TeacherName
        , TSA.TeacherStaffId
        , TS.TestDate
        , TS.StartTime
        , TS.EndTime
        , TS.RoomId
        , R.RoomNo
        , TS.InvigilatorStaffId
        , CONCAT_WS(' ', INV.FirstName, INV.LastName) AS InvigilatorName
        , TS.MaxMarks
        , TS.PassMarks
        , TS.InternalMax
        , TS.ExternalMax
        , TS.Syllabus
        , TS.IsRetest
        , TS.ParentTestScheduleId
        , CASE WHEN TS.IsRetest = 1 THEN CONCAT(T.TestName, ' - ', CM.ClassName, ' - ', SM.SectionName, ' / ', S.SubjectName, ' (', CONVERT(NVARCHAR(10), P.TestDate, 105), ')') END AS ParentPaper
        , TS.MarkStatus
        , TS.SubmittedDateTime
        , (SELECT U.DisplayName FROM HR.Users U WHERE U.UserId = TS.SubmittedUserId) AS SubmittedByName
        , TS.VerifiedDateTime
        , (SELECT U.DisplayName FROM HR.Users U WHERE U.UserId = TS.VerifiedUserId) AS VerifiedByName
        , TS.VerifyRemarks
        , CONCAT(T.TestName, CASE WHEN TS.IsRetest = 1 THEN ' (Re-Test)' ELSE '' END, ' - ', CM.ClassName, ' - ', SM.SectionName,
                 ' / ', S.SubjectName, ' (', CONVERT(NVARCHAR(10), TS.TestDate, 105), ')') AS ScheduleDisplayName
        , (SELECT COUNT(1) FROM SchoolAcad.fnTestScheduleStudents(TS.TestScheduleId)) AS StudentCount
        , (SELECT COUNT(1) FROM SchoolAcad.StudentMark M WHERE M.TestScheduleId = TS.TestScheduleId AND (M.IsAbsent = 1 OR M.MarksObtained IS NOT NULL)) AS MarksEnteredCount
        , TS.IsActive
    FROM SchoolAcad.TestSchedule TS
    INNER JOIN SchoolAcad.TestMaster T              ON T.TestId = TS.TestId
    INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = TS.ClassSectionAllotmentId
    INNER JOIN SchoolAcad.ClassMaster CM            ON CM.ClassId = CSA.ClassId
    INNER JOIN SchoolAcad.SectionMaster SM          ON SM.SectionId = CSA.SectionId
    INNER JOIN SchoolAcad.SubjectMaster S           ON S.SubjectId = TS.SubjectId
    LEFT  JOIN SchoolAcad.RoomMaster R              ON R.RoomId = TS.RoomId
    LEFT  JOIN Staff.BasicInfo INV                  ON INV.StaffId = TS.InvigilatorStaffId
    LEFT  JOIN SchoolAcad.TestSchedule P            ON P.TestScheduleId = TS.ParentTestScheduleId
    OUTER APPLY (SELECT TOP 1 X.TeacherSubjectAllotmentId, X.StaffId AS TeacherStaffId, CONCAT_WS(' ', B.FirstName, B.LastName) AS TeacherName
                 FROM SchoolAcad.TeacherSubjectAllotment X
                 INNER JOIN Staff.BasicInfo B ON B.StaffId = X.StaffId
                 WHERE X.ClassSectionAllotmentId = TS.ClassSectionAllotmentId AND X.SubjectId = TS.SubjectId
                 ORDER BY X.IsActive DESC, X.TeacherSubjectAllotmentId) TSA
    WHERE (@ActiveOnly = 0 OR TS.IsActive = 1)
      AND (@IsRetest IS NULL OR TS.IsRetest = @IsRetest)
      AND (@TestScheduleId IS NULL OR TS.TestScheduleId = @TestScheduleId)
      AND (@TestId IS NULL OR TS.TestId = @TestId)
      AND (@ClassSectionAllotmentId IS NULL OR TS.ClassSectionAllotmentId = @ClassSectionAllotmentId)
      AND (@MarkStatus IS NULL OR TS.MarkStatus = @MarkStatus)
      AND (@ActingStaffId IS NULL
           OR TS.InvigilatorStaffId = @ActingStaffId
           OR EXISTS (SELECT 1 FROM SchoolAcad.TeacherSubjectAllotment X
                      WHERE X.ClassSectionAllotmentId = TS.ClassSectionAllotmentId AND X.SubjectId = TS.SubjectId
                        AND X.StaffId = @ActingStaffId AND X.IsActive = 1))
      AND (@ViewerStudentId IS NULL
           OR (TS.IsActive = 1 AND EXISTS (SELECT 1 FROM SchoolAcad.fnTestScheduleStudents(TS.TestScheduleId) X WHERE X.StudentId = @ViewerStudentId)))
    ORDER BY TS.TestDate DESC, TS.StartTime, CM.DisplayOrder, SM.SectionName, S.DisplayOrder;

    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       FetchStudentMark  (Mark Entry / Mark Verification grid)
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchStudentMark', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchStudentMark AS SELECT 1'
GO
-- EXEC SchoolAcad.FetchStudentMark @TestScheduleId = 1
ALTER PROCEDURE [SchoolAcad].[FetchStudentMark] ( @TestScheduleId INT )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @MaxMarks DECIMAL(6,2), @PassMarks DECIMAL(6,2);
    SELECT @MaxMarks = MaxMarks, @PassMarks = PassMarks FROM SchoolAcad.TestSchedule WHERE TestScheduleId = @TestScheduleId;

    SELECT
          X.StudentId
        , ST.AdmissionNo
        , CONCAT_WS(' ', ST.FirstName, ST.MiddleName, ST.LastName) AS StudentName
        , X.RollNo
        , M.StudentMarkId
        , M.MarksObtained
        , M.InternalMarks
        , M.ExternalMarks
        , PM.InternalMarks AS ParentInternalMarks      -- re-test: the internal marks of the original paper
        , ISNULL(M.IsAbsent, 0) AS IsAbsent
        , M.Remarks
        , CAST(CASE WHEN M.IsAbsent = 1 OR M.MarksObtained IS NOT NULL THEN 1 ELSE 0 END AS BIT) AS HasMark
        , CAST(CASE WHEN M.MarksObtained IS NULL THEN NULL ELSE ROUND(M.MarksObtained * 100.0 / @MaxMarks, 2) END AS DECIMAL(6,2)) AS Percentage
        , G.GradeName
        , CAST(CASE WHEN M.MarksObtained >= @PassMarks THEN 1 ELSE 0 END AS BIT) AS IsPass
    FROM SchoolAcad.fnTestScheduleStudents(@TestScheduleId) X
    INNER JOIN SchoolAcad.StudAdmnInfo ST ON ST.StudentId = X.StudentId
    LEFT  JOIN SchoolAcad.StudentMark M   ON M.TestScheduleId = @TestScheduleId AND M.StudentId = X.StudentId
    LEFT  JOIN SchoolAcad.StudentMark PM  ON PM.TestScheduleId = (SELECT ParentTestScheduleId FROM SchoolAcad.TestSchedule WHERE TestScheduleId = @TestScheduleId) AND PM.StudentId = X.StudentId
    OUTER APPLY (SELECT TOP 1 GM.GradeName FROM SchoolAcad.GradeMaster GM
                 WHERE GM.IsActive = 1 AND M.MarksObtained IS NOT NULL
                   AND ROUND(M.MarksObtained * 100.0 / @MaxMarks, 2) >= GM.MinPercentage
                 ORDER BY GM.MinPercentage DESC) G
    ORDER BY ISNULL(X.RollNo, 32767), ST.FirstName;
    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       FetchGradeCard
  One row per student per subject of a test. A re-test mark replaces the original when it is higher.
  EXEC SchoolAcad.FetchGradeCard @TestId = 1, @ClassSectionAllotmentId = 1, @StudentId = NULL
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchGradeCard', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchGradeCard AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[FetchGradeCard]
(
      @TestId                  INT
    , @ClassSectionAllotmentId INT = NULL
    , @StudentId               INT = NULL
)
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
          X.StudentId
        , ST.AdmissionNo
        , CONCAT_WS(' ', ST.FirstName, ST.MiddleName, ST.LastName) AS StudentName
        , X.RollNo
        , ST.Dob
        , ST.Gender
        , ST.FatherName
        , ST.MotherName
        , ST.PhotoPath
        , ST.AdmissionDate
        , T.TestName
        , AY.YearName
        -- the year's attendance up to the test (present / on duty sessions are half a day each), plus the days at the
        -- previous school for a student who joined during the year
        , CAST(ISNULL(ATT.PresentDays, 0) + ISNULL(PS.DaysPresent, 0) AS DECIMAL(6,1)) AS PresentDays
        , CAST(ATT.DaysMarked + ISNULL(PS.WorkingDays, 0) AS DECIMAL(6,1))           AS DaysMarked
        , CAST(CASE WHEN ATT.DaysMarked + ISNULL(PS.WorkingDays, 0) > 0
                    THEN ROUND((ISNULL(ATT.PresentDays, 0) + ISNULL(PS.DaysPresent, 0)) * 100.0 / (ATT.DaysMarked + ISNULL(PS.WorkingDays, 0)), 1) END AS DECIMAL(5,1)) AS AttendancePercent
        , PS.SchoolName AS PreviousSchoolName
        , TS.ClassSectionAllotmentId
        , CONCAT(CM.ClassName, ' - ', SM.SectionName) AS ClassSectionName
        , TS.TestScheduleId
        , TS.SubjectId
        , S.SubjectName
        , S.DisplayOrder AS SubjectOrder
        , TS.MaxMarks
        , TS.PassMarks
        , TS.MarkStatus
        , M.MarksObtained AS OriginalMarks
        , CAST(CASE WHEN M.IsAbsent = 1 OR (M.StudentMarkId IS NULL AND PV.IsAbsent = 1) THEN 1 ELSE 0 END AS BIT) AS IsAbsent
        , RT.MarksObtained AS RetestMarks
        -- the parts of the mark that counts (re-test when it is higher)
        , TS.InternalMax
        , TS.ExternalMax
        , CASE WHEN RT.MarksObtained IS NOT NULL AND (M.MarksObtained IS NULL OR RT.MarksObtained > M.MarksObtained) THEN RT.InternalMarks ELSE M.InternalMarks END AS InternalMarks
        , CASE WHEN RT.MarksObtained IS NOT NULL AND (M.MarksObtained IS NULL OR RT.MarksObtained > M.MarksObtained) THEN RT.ExternalMarks ELSE M.ExternalMarks END AS ExternalMarks
        -- marks brought from the previous school (scaled to this paper's maximum)
        , CAST(CASE WHEN M.StudentMarkId IS NULL AND PV.StudentPreviousMarkId IS NOT NULL THEN 1 ELSE 0 END AS BIT) AS FromPreviousSchool
        , PV.MarksObtained AS PreviousMarks
        , PV.MaxMarks      AS PreviousMaxMarks
        , F.FinalMarks
        , CAST(CASE WHEN F.FinalMarks IS NULL THEN NULL ELSE ROUND(F.FinalMarks * 100.0 / TS.MaxMarks, 2) END AS DECIMAL(6,2)) AS Percentage
        , G.GradeName
        , G.GradePoint
        , CAST(CASE WHEN F.FinalMarks >= TS.PassMarks THEN 1 ELSE 0 END AS BIT) AS IsPass
    FROM SchoolAcad.TestSchedule TS
    INNER JOIN SchoolAcad.TestMaster T              ON T.TestId = TS.TestId
    INNER JOIN SchoolAcad.AcademicYear AY           ON AY.AcadYearId = T.AcadYearId
    INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = TS.ClassSectionAllotmentId
    INNER JOIN SchoolAcad.ClassMaster CM            ON CM.ClassId = CSA.ClassId
    INNER JOIN SchoolAcad.SectionMaster SM          ON SM.SectionId = CSA.SectionId
    INNER JOIN SchoolAcad.SubjectMaster S           ON S.SubjectId = TS.SubjectId
    -- the students who sat the paper, and students who joined later but have that test's marks from their previous school
    CROSS APPLY (SELECT Y.StudentId, Y.RollNo FROM SchoolAcad.fnTestScheduleStudents(TS.TestScheduleId) Y
                 UNION
                 SELECT E.StudentId, E.RollNo
                 FROM SchoolAcad.StudentClassEnrollment E
                 INNER JOIN SchoolAcad.StudentPreviousMark P ON P.StudentId = E.StudentId AND P.TestId = TS.TestId
                                                           AND P.SubjectId = TS.SubjectId AND P.IsActive = 1
                 WHERE E.ClassSectionAllotmentId = TS.ClassSectionAllotmentId AND E.IsCurrent = 1) X
    INNER JOIN SchoolAcad.StudAdmnInfo ST           ON ST.StudentId = X.StudentId
    LEFT  JOIN SchoolAcad.StudentMark M             ON M.TestScheduleId = TS.TestScheduleId AND M.StudentId = X.StudentId
    LEFT  JOIN SchoolAcad.StudentPreviousMark PV    ON PV.StudentId = X.StudentId AND PV.TestId = TS.TestId AND PV.SubjectId = TS.SubjectId AND PV.IsActive = 1
    LEFT  JOIN SchoolAcad.StudentPreviousSchool PS  ON PS.StudentId = X.StudentId AND PS.AcadYearId = T.AcadYearId
    OUTER APPLY (SELECT TOP 1 RM.MarksObtained, RM.InternalMarks, RM.ExternalMarks
                 FROM SchoolAcad.TestSchedule R
                 INNER JOIN SchoolAcad.StudentMark RM ON RM.TestScheduleId = R.TestScheduleId AND RM.StudentId = X.StudentId
                 WHERE R.ParentTestScheduleId = TS.TestScheduleId AND R.IsActive = 1 AND RM.MarksObtained IS NOT NULL
                 ORDER BY RM.MarksObtained DESC) RT
    CROSS APPLY (SELECT CASE WHEN RT.MarksObtained IS NOT NULL AND (M.MarksObtained IS NULL OR RT.MarksObtained > M.MarksObtained)
                             THEN RT.MarksObtained
                             WHEN M.StudentMarkId IS NULL AND PV.MarksObtained IS NOT NULL
                             THEN CAST(ROUND(PV.MarksObtained * TS.MaxMarks / PV.MaxMarks, 1) AS DECIMAL(6,2))
                             ELSE M.MarksObtained END AS FinalMarks) F
    OUTER APPLY (SELECT TOP 1 GM.GradeName, GM.GradePoint FROM SchoolAcad.GradeMaster GM
                 WHERE GM.IsActive = 1 AND F.FinalMarks IS NOT NULL
                   AND ROUND(F.FinalMarks * 100.0 / TS.MaxMarks, 2) >= GM.MinPercentage
                 ORDER BY GM.MinPercentage DESC) G
    OUTER APPLY (SELECT CAST(SUM(CASE WHEN A.ForenoonStatus IN ('P', 'O') THEN 0.5 ELSE 0 END
                                 + CASE WHEN A.AfternoonStatus IN ('P', 'O') THEN 0.5 ELSE 0 END) AS DECIMAL(6,1)) AS PresentDays,
                        COUNT(1) AS DaysMarked
                 FROM SchoolAcad.StudentAttendance A
                 WHERE A.StudentId = X.StudentId AND A.PeriodId IS NULL
                   AND A.AttendanceDate BETWEEN AY.FromDate AND ISNULL(T.EndDate, AY.ToDate)) ATT
    WHERE TS.TestId = @TestId AND TS.IsRetest = 0 AND TS.IsActive = 1
      AND (@ClassSectionAllotmentId IS NULL OR TS.ClassSectionAllotmentId = @ClassSectionAllotmentId)
      AND (@StudentId IS NULL OR X.StudentId = @StudentId)
    ORDER BY CM.DisplayOrder, SM.SectionName, ISNULL(X.RollNo, 32767), ST.FirstName, S.DisplayOrder, S.SubjectName;

    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       FetchAssignment
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchAssignment', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchAssignment AS SELECT 1'
GO
-- EXEC SchoolAcad.FetchAssignment @ActiveOnly = 0, @ActingStaffId = NULL, @ViewerStudentId = NULL
ALTER PROCEDURE [SchoolAcad].[FetchAssignment]
(
      @ActiveOnly      BIT = 1
    , @ActingStaffId   INT = NULL
    , @ViewerStudentId INT = NULL
)
AS
BEGIN
    SET NOCOUNT ON;
    SELECT
          A.AssignmentId
        , TSA.TeacherSubjectAllotmentId
        , A.ClassSectionAllotmentId
        , CONCAT(CM.ClassName, ' - ', SM.SectionName) AS ClassSectionName
        , A.SubjectId
        , S.SubjectName
        , A.StaffId
        , CONCAT_WS(' ', SBI.FirstName, SBI.LastName) AS StaffName
        , CONCAT(CM.ClassName, ' - ', SM.SectionName, ' / ', S.SubjectName, ' (', CONCAT_WS(' ', SBI.FirstName, SBI.LastName), ')') AS AllotmentDisplayName
        , A.Title
        , A.AssignmentType
        , A.Description
        , A.AssignedDate
        , A.DueDate
        , A.MaxMarks
        , A.AttachmentPath
        , A.IsPublished
        , A.IsActive
    FROM SchoolAcad.Assignment A
    INNER JOIN SchoolAcad.TeacherSubjectAllotment TSA
            ON TSA.ClassSectionAllotmentId = A.ClassSectionAllotmentId AND TSA.SubjectId = A.SubjectId AND TSA.StaffId = A.StaffId
    INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = A.ClassSectionAllotmentId
    INNER JOIN SchoolAcad.ClassMaster CM            ON CM.ClassId = CSA.ClassId
    INNER JOIN SchoolAcad.SectionMaster SM          ON SM.SectionId = CSA.SectionId
    INNER JOIN SchoolAcad.SubjectMaster S           ON S.SubjectId = A.SubjectId
    INNER JOIN Staff.BasicInfo SBI                  ON SBI.StaffId = A.StaffId
    WHERE (@ActiveOnly = 0 OR A.IsActive = 1)
      AND (@ActingStaffId IS NULL OR A.StaffId = @ActingStaffId)
      AND (@ViewerStudentId IS NULL
           OR (A.IsActive = 1 AND A.IsPublished = 1
               AND EXISTS (SELECT 1 FROM SchoolAcad.StudentClassEnrollment E
                           WHERE E.StudentId = @ViewerStudentId AND E.ClassSectionAllotmentId = A.ClassSectionAllotmentId AND E.IsCurrent = 1)
               AND (SchoolAcad.fnIsElectiveFor(A.SubjectId, A.ClassSectionAllotmentId) = 0
                    OR EXISTS (SELECT 1 FROM SchoolAcad.StudentElectiveSubjectMapping EM
                               WHERE EM.StudentId = @ViewerStudentId AND EM.AcadYearId = CSA.AcadYearId AND EM.SubjectId = A.SubjectId AND EM.IsActive = 1))))
    ORDER BY A.DueDate DESC, A.AssignmentId DESC;
    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       FetchCircular / FetchAnnouncement
  Admin (both viewer parameters NULL) sees everything. A teacher sees published All / Staff notices;
  a student sees published All / Students / Parents notices for their own class.
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchCircular', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchCircular AS SELECT 1'
GO
-- EXEC SchoolAcad.FetchCircular @ActiveOnly = 0
ALTER PROCEDURE [SchoolAcad].[FetchCircular]
(
      @ActiveOnly      BIT = 1
    , @ActingStaffId   INT = NULL
    , @ViewerStudentId INT = NULL
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @StudentClassId INT = (SELECT TOP 1 CSA.ClassId FROM SchoolAcad.StudentClassEnrollment E
                                   INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = E.ClassSectionAllotmentId
                                   WHERE E.StudentId = @ViewerStudentId AND E.IsCurrent = 1);
    SELECT
          C.CircularId
        , C.CircularNo
        , C.CircularDate
        , C.Subject
        , C.Content
        , C.Audience
        , C.ClassId
        , ISNULL(CM.ClassName, N'All classes') AS ClassName
        , C.AttachmentPath
        , C.IsPublished
        , C.IsActive
    FROM SchoolAcad.Circular C
    LEFT JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = C.ClassId
    WHERE (@ActiveOnly = 0 OR C.IsActive = 1)
      AND (@ViewerStudentId IS NOT NULL OR @ActingStaffId IS NULL
           OR (C.IsActive = 1 AND C.IsPublished = 1 AND C.Audience IN (N'All', N'Staff')))
      AND (@ViewerStudentId IS NULL
           OR (C.IsActive = 1 AND C.IsPublished = 1 AND C.Audience IN (N'All', N'Students', N'Parents')
               AND (C.ClassId IS NULL OR C.ClassId = @StudentClassId)))
    ORDER BY C.CircularDate DESC, C.CircularId DESC;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchAnnouncement', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchAnnouncement AS SELECT 1'
GO
-- EXEC SchoolAcad.FetchAnnouncement @ActiveOnly = 0
ALTER PROCEDURE [SchoolAcad].[FetchAnnouncement]
(
      @ActiveOnly      BIT = 1
    , @ActingStaffId   INT = NULL
    , @ViewerStudentId INT = NULL
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Today DATE = CAST(GETDATE() AS DATE);
    DECLARE @StudentCsa INT = (SELECT TOP 1 ClassSectionAllotmentId FROM SchoolAcad.StudentClassEnrollment
                               WHERE StudentId = @ViewerStudentId AND IsCurrent = 1);
    SELECT
          A.AnnouncementId
        , A.Title
        , A.Message
        , A.Audience
        , A.ClassSectionAllotmentId
        , CASE WHEN CSA.ClassSectionAllotmentId IS NULL THEN N'Whole school' ELSE CONCAT(CM.ClassName, ' - ', SM.SectionName) END AS ClassSectionName
        , A.Priority
        , A.StartDate
        , A.EndDate
        , CAST(CASE WHEN @Today BETWEEN A.StartDate AND A.EndDate THEN 1 ELSE 0 END AS BIT) AS IsCurrent
        , A.IsPublished
        , A.IsActive
    FROM SchoolAcad.Announcement A
    LEFT JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = A.ClassSectionAllotmentId
    LEFT JOIN SchoolAcad.ClassMaster CM            ON CM.ClassId = CSA.ClassId
    LEFT JOIN SchoolAcad.SectionMaster SM          ON SM.SectionId = CSA.SectionId
    WHERE (@ActiveOnly = 0 OR A.IsActive = 1)
      AND (@ViewerStudentId IS NOT NULL OR @ActingStaffId IS NULL
           OR (A.IsActive = 1 AND A.IsPublished = 1 AND @Today BETWEEN A.StartDate AND A.EndDate AND A.Audience IN (N'All', N'Staff')))
      AND (@ViewerStudentId IS NULL
           OR (A.IsActive = 1 AND A.IsPublished = 1 AND @Today BETWEEN A.StartDate AND A.EndDate AND A.Audience IN (N'All', N'Students')
               AND (A.ClassSectionAllotmentId IS NULL OR A.ClassSectionAllotmentId = @StudentCsa)))
    ORDER BY CASE A.Priority WHEN N'Urgent' THEN 0 WHEN N'High' THEN 1 ELSE 2 END, A.StartDate DESC, A.AnnouncementId DESC;
    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       CALENDAR  (event categories + academic calendar events)
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchEventCategoryMaster', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchEventCategoryMaster AS SELECT 1'
GO
-- EXEC SchoolAcad.FetchEventCategoryMaster @ActiveOnly = 0
ALTER PROCEDURE [SchoolAcad].[FetchEventCategoryMaster] ( @ActiveOnly BIT = 1 )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT EC.EventCategoryId, EC.CategoryName, EC.ColorCode, EC.IsHoliday, EC.DisplayOrder, EC.IsActive,
           (SELECT COUNT(1) FROM SchoolAcad.AcademicCalendarEvent E WHERE E.EventCategoryId = EC.EventCategoryId AND E.IsActive = 1) AS EventCount
    FROM SchoolAcad.EventCategoryMaster EC
    WHERE (@ActiveOnly = 0 OR EC.IsActive = 1)
    ORDER BY EC.DisplayOrder, EC.CategoryName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchAcademicCalendarEvent', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchAcademicCalendarEvent AS SELECT 1'
GO
-- EXEC SchoolAcad.FetchAcademicCalendarEvent @ActiveOnly = 0, @FromDate = '2026-11-01', @ToDate = '2026-11-30'
ALTER PROCEDURE [SchoolAcad].[FetchAcademicCalendarEvent]
(
      @ActiveOnly      BIT = 1
    , @AcadYearId      TINYINT = NULL
    , @FromDate        DATE = NULL
    , @ToDate          DATE = NULL
    , @ActingStaffId   INT = NULL
    , @ViewerStudentId INT = NULL
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @StudentClassId INT = (SELECT TOP 1 CSA.ClassId FROM SchoolAcad.StudentClassEnrollment E
                                   INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = E.ClassSectionAllotmentId
                                   WHERE E.StudentId = @ViewerStudentId AND E.IsCurrent = 1);
    SELECT
          E.EventId
        , E.AcadYearId
        , AY.YearName
        , E.EventCategoryId
        , EC.CategoryName
        , EC.ColorCode
        , EC.IsHoliday
        , E.EventTitle
        , E.StartDate
        , E.EndDate
        , E.StartTime
        , E.EndTime
        , E.Venue
        , E.RoomId
        , R.RoomNo
        , E.Description
        , E.IsForAllClasses
        , CL.ClassIds
        , CASE WHEN E.IsForAllClasses = 1 THEN N'All classes' ELSE CL.ClassNames END AS ClassNames
        , E.IsPublished
        , E.IsActive
    FROM SchoolAcad.AcademicCalendarEvent E
    INNER JOIN SchoolAcad.AcademicYear AY         ON AY.AcadYearId = E.AcadYearId
    INNER JOIN SchoolAcad.EventCategoryMaster EC  ON EC.EventCategoryId = E.EventCategoryId
    LEFT  JOIN SchoolAcad.RoomMaster R            ON R.RoomId = E.RoomId
    OUTER APPLY (SELECT CONCAT('[', STRING_AGG(CAST(EVC.ClassId AS NVARCHAR(MAX)), ','), ']') AS ClassIds,
                        STRING_AGG(CM.ClassName, ', ') WITHIN GROUP (ORDER BY CM.DisplayOrder) AS ClassNames
                 FROM SchoolAcad.AcademicCalendarEventClass EVC
                 INNER JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = EVC.ClassId
                 WHERE EVC.EventId = E.EventId) CL
    WHERE (@ActiveOnly = 0 OR E.IsActive = 1)
      AND (@AcadYearId IS NULL OR E.AcadYearId = @AcadYearId)
      AND (@FromDate IS NULL OR E.EndDate >= @FromDate)
      AND (@ToDate IS NULL OR E.StartDate <= @ToDate)
      AND ((@ActingStaffId IS NULL AND @ViewerStudentId IS NULL) OR (E.IsActive = 1 AND E.IsPublished = 1))
      AND (@ViewerStudentId IS NULL OR E.IsForAllClasses = 1
           OR EXISTS (SELECT 1 FROM SchoolAcad.AcademicCalendarEventClass EVC WHERE EVC.EventId = E.EventId AND EVC.ClassId = @StudentClassId))
    ORDER BY E.StartDate, E.StartTime, E.EventTitle;
    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       STUDENT MOVEMENT  (Promotion / Demotion / Discontinuation)
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchMovementStudents', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchMovementStudents AS SELECT 1'
GO
-- Students enrolled in a class-section, with where they have gone since.
-- EXEC SchoolAcad.FetchMovementStudents @ClassSectionAllotmentId = 1
ALTER PROCEDURE [SchoolAcad].[FetchMovementStudents] ( @ClassSectionAllotmentId INT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT
          E.StudentId
        , ST.AdmissionNo
        , CONCAT_WS(' ', ST.FirstName, ST.MiddleName, ST.LastName) AS StudentName
        , E.RollNo
        , ST.Gender
        , ST.StudentStatus
        , E.IsCurrent
        , NX.ClassSectionName AS CurrentClassSectionName
        , NX.ClassSectionAllotmentId AS CurrentClassSectionAllotmentId
    FROM SchoolAcad.StudentClassEnrollment E
    INNER JOIN SchoolAcad.StudAdmnInfo ST ON ST.StudentId = E.StudentId
    OUTER APPLY (SELECT TOP 1 C.ClassSectionAllotmentId, CONCAT(CM.ClassName, ' - ', SM.SectionName, ' (', AY.YearName, ')') AS ClassSectionName
                 FROM SchoolAcad.StudentClassEnrollment C
                 INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = C.ClassSectionAllotmentId
                 INNER JOIN SchoolAcad.AcademicYear AY ON AY.AcadYearId = CSA.AcadYearId
                 INNER JOIN SchoolAcad.ClassMaster CM  ON CM.ClassId = CSA.ClassId
                 INNER JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CSA.SectionId
                 WHERE C.StudentId = E.StudentId AND C.IsCurrent = 1) NX
    WHERE E.ClassSectionAllotmentId = @ClassSectionAllotmentId
    ORDER BY ISNULL(E.RollNo, 32767), ST.FirstName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchStudentStatusHistory', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchStudentStatusHistory AS SELECT 1'
GO
-- EXEC SchoolAcad.FetchStudentStatusHistory @ChangeTypes = N'Promotion', @StudentId = NULL
ALTER PROCEDURE [SchoolAcad].[FetchStudentStatusHistory]
(
      @ChangeTypes NVARCHAR(100) = NULL     -- comma list, e.g. 'Discontinued,Rejoined'
    , @StudentId   INT = NULL
)
AS
BEGIN
    SET NOCOUNT ON;
    SELECT TOP 500
          H.StudentStatusHistoryId
        , H.StudentId
        , ST.AdmissionNo
        , CONCAT_WS(' ', ST.FirstName, ST.MiddleName, ST.LastName) AS StudentName
        , H.ChangeType
        , CASE WHEN FCSA.ClassSectionAllotmentId IS NOT NULL THEN CONCAT(FCM.ClassName, ' - ', FSM.SectionName, ' (', FAY.YearName, ')') END AS FromClassSection
        , CASE WHEN TCSA.ClassSectionAllotmentId IS NOT NULL THEN CONCAT(TCM.ClassName, ' - ', TSM.SectionName, ' (', TAY.YearName, ')') END AS ToClassSection
        , H.ChangeDate
        , H.Reason
        , ST.StudentStatus
        , H.CreatedDateTime
    FROM SchoolAcad.StudentStatusHistory H
    INNER JOIN SchoolAcad.StudAdmnInfo ST            ON ST.StudentId = H.StudentId
    LEFT  JOIN SchoolAcad.ClassSectionAllotment FCSA ON FCSA.ClassSectionAllotmentId = H.FromClassSectionAllotmentId
    LEFT  JOIN SchoolAcad.ClassMaster FCM            ON FCM.ClassId = FCSA.ClassId
    LEFT  JOIN SchoolAcad.SectionMaster FSM          ON FSM.SectionId = FCSA.SectionId
    LEFT  JOIN SchoolAcad.AcademicYear FAY           ON FAY.AcadYearId = FCSA.AcadYearId
    LEFT  JOIN SchoolAcad.ClassSectionAllotment TCSA ON TCSA.ClassSectionAllotmentId = H.ToClassSectionAllotmentId
    LEFT  JOIN SchoolAcad.ClassMaster TCM            ON TCM.ClassId = TCSA.ClassId
    LEFT  JOIN SchoolAcad.SectionMaster TSM          ON TSM.SectionId = TCSA.SectionId
    LEFT  JOIN SchoolAcad.AcademicYear TAY           ON TAY.AcadYearId = TCSA.AcadYearId
    WHERE (@ChangeTypes IS NULL OR H.ChangeType IN (SELECT LTRIM(RTRIM(value)) FROM STRING_SPLIT(@ChangeTypes, ',')))
      AND (@StudentId IS NULL OR H.StudentId = @StudentId)
    ORDER BY H.ChangeDate DESC, H.StudentStatusHistoryId DESC;
    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       DASHBOARD : class-wise distribution, top students, attendance trend
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchDashboardClassWise', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchDashboardClassWise AS SELECT 1'
GO
-- Current-year classes: sections, capacity (sum of MaxStrength) and active students by gender.
-- EXEC SchoolAcad.FetchDashboardClassWise
ALTER PROCEDURE [SchoolAcad].[FetchDashboardClassWise]
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @AcadYearId TINYINT = (SELECT TOP 1 AcadYearId FROM SchoolAcad.AcademicYear WHERE IsActive = 1 ORDER BY FromDate DESC);

    SELECT
          CM.ClassId
        , CM.ClassName
        , CM.DisplayOrder
        , COUNT(DISTINCT CSA.ClassSectionAllotmentId)                                     AS Sections
        , (SELECT ISNULL(SUM(CAST(X.MaxStrength AS INT)), 0) FROM SchoolAcad.ClassSectionAllotment X
           WHERE X.ClassId = CM.ClassId AND X.AcadYearId = @AcadYearId AND X.IsActive = 1) AS Capacity
        , COUNT(S.StudentId)                                                               AS Enrolled
        , SUM(CASE WHEN S.Gender = N'Male' THEN 1 ELSE 0 END)                              AS Boys
        , SUM(CASE WHEN S.Gender = N'Female' THEN 1 ELSE 0 END)                            AS Girls
        , SUM(CASE WHEN S.Gender = N'Other' THEN 1 ELSE 0 END)                             AS Others
    FROM SchoolAcad.ClassMaster CM
    INNER JOIN SchoolAcad.ClassSectionAllotment CSA
            ON CSA.ClassId = CM.ClassId AND CSA.AcadYearId = @AcadYearId AND CSA.IsActive = 1
    LEFT JOIN SchoolAcad.StudentClassEnrollment E
            ON E.ClassSectionAllotmentId = CSA.ClassSectionAllotmentId AND E.IsCurrent = 1
    LEFT JOIN SchoolAcad.StudAdmnInfo S
            ON S.StudentId = E.StudentId AND S.StudentStatus = N'Active'
    WHERE CM.IsActive = 1
    GROUP BY CM.ClassId, CM.ClassName, CM.DisplayOrder
    ORDER BY CM.DisplayOrder;

    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchDashboardTopStudents', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchDashboardTopStudents AS SELECT 1'
GO
-- Best students of the current year: average mark % over their submitted / verified papers (a better re-test mark
-- counts), then attendance %. Students without marks are ranked by attendance.
-- EXEC SchoolAcad.FetchDashboardTopStudents @Top = 5
ALTER PROCEDURE [SchoolAcad].[FetchDashboardTopStudents] ( @Top INT = 5 )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @AcadYearId TINYINT = (SELECT TOP 1 AcadYearId FROM SchoolAcad.AcademicYear WHERE IsActive = 1 ORDER BY FromDate DESC);

    ;WITH Marks AS (
        SELECT M.StudentId,
               SUM(CASE WHEN R.MarksObtained > ISNULL(M.MarksObtained, -1) THEN R.MarksObtained ELSE ISNULL(M.MarksObtained, 0) END) AS Scored,
               SUM(TS.MaxMarks) AS Maximum,
               COUNT(1) AS Papers
        FROM SchoolAcad.TestSchedule TS
        INNER JOIN SchoolAcad.TestMaster T  ON T.TestId = TS.TestId AND T.AcadYearId = @AcadYearId
        INNER JOIN SchoolAcad.StudentMark M ON M.TestScheduleId = TS.TestScheduleId
        OUTER APPLY (SELECT MAX(RM.MarksObtained) AS MarksObtained
                     FROM SchoolAcad.TestSchedule RT
                     INNER JOIN SchoolAcad.StudentMark RM ON RM.TestScheduleId = RT.TestScheduleId AND RM.StudentId = M.StudentId
                     WHERE RT.ParentTestScheduleId = TS.TestScheduleId AND RT.IsActive = 1) R
        WHERE TS.IsRetest = 0 AND TS.IsActive = 1 AND TS.MarkStatus IN (N'Submitted', N'Verified')
        GROUP BY M.StudentId
    ), Att AS (
        SELECT A.StudentId,
               CAST(ROUND(100.0 * SUM(CASE A.AttendanceStatus WHEN 'P' THEN 1.0 WHEN 'H' THEN 0.5 ELSE 0 END) / COUNT(1), 1) AS DECIMAL(5,1)) AS AttendancePercent,
               COUNT(1) AS DaysMarked
        FROM SchoolAcad.StudentAttendance A
        INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = A.ClassSectionAllotmentId AND CSA.AcadYearId = @AcadYearId
        WHERE A.PeriodId IS NULL
        GROUP BY A.StudentId
    )
    SELECT TOP (@Top)
          S.StudentId
        , S.AdmissionNo
        , CONCAT_WS(' ', S.FirstName, S.MiddleName, S.LastName) AS StudentName
        , S.Gender
        , S.PhotoPath
        , CONCAT(CM.ClassName, ' - ', SM.SectionName) AS ClassSectionName
        , CAST(ROUND(100.0 * MK.Scored / NULLIF(MK.Maximum, 0), 1) AS DECIMAL(5,1)) AS MarkPercent
        , MK.Papers
        , AT.AttendancePercent
        , AT.DaysMarked
        , G.GradeName
    FROM SchoolAcad.StudAdmnInfo S
    INNER JOIN SchoolAcad.StudentClassEnrollment E  ON E.StudentId = S.StudentId AND E.IsCurrent = 1 AND E.AcadYearId = @AcadYearId
    INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = E.ClassSectionAllotmentId
    INNER JOIN SchoolAcad.ClassMaster CM            ON CM.ClassId = CSA.ClassId
    INNER JOIN SchoolAcad.SectionMaster SM          ON SM.SectionId = CSA.SectionId
    LEFT  JOIN Marks MK                              ON MK.StudentId = S.StudentId
    LEFT  JOIN Att AT                                ON AT.StudentId = S.StudentId
    OUTER APPLY (SELECT TOP 1 GM.GradeName FROM SchoolAcad.GradeMaster GM
                 WHERE GM.IsActive = 1 AND MK.Maximum > 0 AND 100.0 * MK.Scored / MK.Maximum >= GM.MinPercentage
                 ORDER BY GM.MinPercentage DESC) G
    WHERE S.StudentStatus = N'Active' AND (MK.StudentId IS NOT NULL OR AT.StudentId IS NOT NULL)
    -- students who wrote at least half as many papers as the most-tested student come first, so one lucky paper doesn't top the list
    ORDER BY CASE WHEN MK.Maximum > 0 AND MK.Papers * 2 >= (SELECT MAX(Papers) FROM Marks) THEN 0 WHEN MK.Maximum > 0 THEN 1 ELSE 2 END,
             100.0 * MK.Scored / NULLIF(MK.Maximum, 0) DESC,
             AT.AttendancePercent DESC, S.FirstName;

    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchDashboardAttendanceTrend', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchDashboardAttendanceTrend AS SELECT 1'
GO
-- The last @Days days on which attendance was taken (current year): counts by status and the present %.
-- EXEC SchoolAcad.FetchDashboardAttendanceTrend @Days = 10
ALTER PROCEDURE [SchoolAcad].[FetchDashboardAttendanceTrend] ( @Days INT = 10 )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @AcadYearId TINYINT = (SELECT TOP 1 AcadYearId FROM SchoolAcad.AcademicYear WHERE IsActive = 1 ORDER BY FromDate DESC);

    SELECT D.AttendanceDate, D.Present, D.Absent, D.OnLeave, D.HalfDay, D.Total,
           CAST(ROUND(100.0 * (D.Present + 0.5 * D.HalfDay) / NULLIF(D.Total, 0), 1) AS DECIMAL(5,1)) AS PresentPercent
    FROM (
        SELECT TOP (@Days) A.AttendanceDate,
               SUM(CASE WHEN A.AttendanceStatus = 'P' THEN 1 ELSE 0 END) AS Present,
               SUM(CASE WHEN A.AttendanceStatus = 'A' THEN 1 ELSE 0 END) AS Absent,
               SUM(CASE WHEN A.AttendanceStatus = 'L' THEN 1 ELSE 0 END) AS OnLeave,
               SUM(CASE WHEN A.AttendanceStatus = 'H' THEN 1 ELSE 0 END) AS HalfDay,
               COUNT(1) AS Total
        FROM SchoolAcad.StudentAttendance A
        INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = A.ClassSectionAllotmentId AND CSA.AcadYearId = @AcadYearId
        WHERE A.PeriodId IS NULL AND A.AttendanceDate <= CAST(GETDATE() AS DATE)
        GROUP BY A.AttendanceDate
        ORDER BY A.AttendanceDate DESC
    ) D
    ORDER BY D.AttendanceDate;

    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       FetchStudentAttendanceHistory  (student dashboard)
  Every day marked for one student this academic year, with the FN / AN sessions and the day value
  (1 = both present, 0.5 = one session, 0 = none).
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchStudentAttendanceHistory', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchStudentAttendanceHistory AS SELECT 1'
GO
-- EXEC SchoolAcad.FetchStudentAttendanceHistory @StudentId = 11
ALTER PROCEDURE [SchoolAcad].[FetchStudentAttendanceHistory] ( @StudentId INT )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @AcadYearId TINYINT = (SELECT TOP 1 AcadYearId FROM SchoolAcad.AcademicYear WHERE IsActive = 1 ORDER BY FromDate DESC);

    SELECT
          A.AttendanceDate
        , A.ForenoonStatus
        , A.AfternoonStatus
        , A.AttendanceStatus
        , CAST(CASE WHEN A.ForenoonStatus IN ('P', 'O') THEN 0.5 ELSE 0 END + CASE WHEN A.AfternoonStatus IN ('P', 'O') THEN 0.5 ELSE 0 END AS DECIMAL(3,1)) AS DayValue
        , A.Remarks
    FROM SchoolAcad.StudentAttendance A
    INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = A.ClassSectionAllotmentId AND CSA.AcadYearId = @AcadYearId
    WHERE A.StudentId = @StudentId AND A.PeriodId IS NULL
    ORDER BY A.AttendanceDate DESC;

    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       HR.FetchStudentForDobLogin  (student / parent sign-in)
  @Login is the roll number (this year's class) or the admission number; @Dob must match.
  More than one row = the same roll number and date of birth in two sections: the user picks the class.
============================================================================================================*/
IF OBJECT_ID(N'HR.FetchStudentForDobLogin', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE HR.FetchStudentForDobLogin AS SELECT 1'
GO
-- EXEC HR.FetchStudentForDobLogin @Login = N'1', @Dob = '2020-02-17', @ClassSectionAllotmentId = NULL
ALTER PROCEDURE [HR].[FetchStudentForDobLogin]
(
      @Login                   NVARCHAR(30)
    , @Dob                     DATE
    , @ClassSectionAllotmentId INT = NULL
    , @Mode                    NVARCHAR(10) = NULL     -- Admission = admission number only, Roll = roll number only, NULL = either
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @AcadYearId TINYINT = (SELECT TOP 1 AcadYearId FROM SchoolAcad.AcademicYear WHERE IsActive = 1 ORDER BY FromDate DESC);
    DECLARE @Roll SMALLINT = CASE WHEN ISNULL(@Mode, N'') = N'Admission' THEN NULL ELSE TRY_CAST(LTRIM(RTRIM(@Login)) AS SMALLINT) END;
    IF @Mode = N'Roll' SET @Login = N'¤';   -- never matches an admission number

    SELECT
          S.StudentId
        , S.AdmissionNo
        , E.ClassSectionAllotmentId
        , CONCAT(CM.ClassName, ' - ', SM.SectionName) AS ClassSectionName
    FROM SchoolAcad.StudAdmnInfo S
    INNER JOIN SchoolAcad.StudentClassEnrollment E  ON E.StudentId = S.StudentId AND E.AcadYearId = @AcadYearId AND E.IsCurrent = 1
    INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = E.ClassSectionAllotmentId
    INNER JOIN SchoolAcad.ClassMaster CM            ON CM.ClassId = CSA.ClassId
    INNER JOIN SchoolAcad.SectionMaster SM          ON SM.SectionId = CSA.SectionId
    WHERE S.StudentStatus = N'Active' AND S.Dob = @Dob
      AND (S.AdmissionNo = LTRIM(RTRIM(@Login)) OR (@Roll IS NOT NULL AND E.RollNo = @Roll))
      AND (@ClassSectionAllotmentId IS NULL OR E.ClassSectionAllotmentId = @ClassSectionAllotmentId)
    ORDER BY CM.DisplayOrder, SM.SectionName;

    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       FetchClassElectiveGroups  (timetable: elective split)
  The elective groups allocated to a class-section's class this year, one row per option, with how many
  students chose each option.
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchClassElectiveGroups', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchClassElectiveGroups AS SELECT 1'
GO
-- EXEC SchoolAcad.FetchClassElectiveGroups @ClassSectionAllotmentId = 1
ALTER PROCEDURE [SchoolAcad].[FetchClassElectiveGroups] ( @ClassSectionAllotmentId INT )
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
          EG.ElectiveGroupId
        , EG.GroupName
        , S.SubjectId
        , S.SubjectName
        , S.SubjectCode
        , (SELECT COUNT(1) FROM SchoolAcad.StudentElectiveSubjectMapping M
           INNER JOIN SchoolAcad.StudentClassEnrollment E ON E.StudentId = M.StudentId AND E.IsCurrent = 1
                                                         AND E.ClassSectionAllotmentId = @ClassSectionAllotmentId
           WHERE M.AcadYearId = CSA.AcadYearId AND M.ElectiveGroupId = EG.ElectiveGroupId AND M.SubjectId = S.SubjectId AND M.IsActive = 1) AS StudentCount
    FROM SchoolAcad.ClassSectionAllotment CSA
    INNER JOIN SchoolAcad.ClassSubjectAllotment CS ON CS.ClassId = CSA.ClassId AND CS.AcadYearId = CSA.AcadYearId
                                                  AND CS.ElectiveGroupId IS NOT NULL AND CS.IsActive = 1
    INNER JOIN SchoolAcad.ElectiveGroupMaster EG   ON EG.ElectiveGroupId = CS.ElectiveGroupId AND EG.IsActive = 1
    INNER JOIN SchoolAcad.ElectiveGroupSubject G   ON G.ElectiveGroupId = EG.ElectiveGroupId AND G.IsActive = 1
    INNER JOIN SchoolAcad.SubjectMaster S          ON S.SubjectId = G.SubjectId AND S.IsActive = 1
    WHERE CSA.ClassSectionAllotmentId = @ClassSectionAllotmentId
    ORDER BY EG.GroupName, S.DisplayOrder, S.SubjectName;

    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       FetchSchoolProfile  (address, contacts and logo for reports)
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchSchoolProfile', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchSchoolProfile AS SELECT 1'
GO
-- EXEC SchoolAcad.FetchSchoolProfile
ALTER PROCEDURE [SchoolAcad].[FetchSchoolProfile]
AS
BEGIN
    SET NOCOUNT ON;

    SELECT Address, Phone, Email, Website, Affiliation, Motto, PrincipalName, LogoData, ModifiedDateTime
    FROM SchoolAcad.SchoolProfile
    WHERE SchoolProfileId = 1;

    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       PHOTOS  (the API reads the stored file)
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchStudentPhoto', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchStudentPhoto AS SELECT 1'
GO
-- EXEC SchoolAcad.FetchStudentPhoto @StudentId = 1
ALTER PROCEDURE [SchoolAcad].[FetchStudentPhoto] ( @StudentId INT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT StudentId, PhotoPath, PhotoFileName, PhotoContentType, PhotoSizeBytes
    FROM SchoolAcad.StudAdmnInfo WHERE StudentId = @StudentId;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Staff.FetchStaffPhoto', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Staff.FetchStaffPhoto AS SELECT 1'
GO
-- EXEC Staff.FetchStaffPhoto @StaffId = 1
ALTER PROCEDURE [Staff].[FetchStaffPhoto] ( @StaffId INT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT StaffId, PhotoPath, PhotoFileName, PhotoContentType, PhotoSizeBytes
    FROM Staff.BasicInfo WHERE StaffId = @StaffId;
    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       TRANSFER CERTIFICATE
  FetchTcStudents     : the students of a class-section with their TC (if any)
  FetchTcPrefill      : everything printed on a TC, worked out from the records (the user can still edit it)
  FetchTransferCertificate : the TC register / one certificate for printing
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchTcStudents', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchTcStudents AS SELECT 1'
GO
-- EXEC SchoolAcad.FetchTcStudents @ClassSectionAllotmentId = 1
ALTER PROCEDURE [SchoolAcad].[FetchTcStudents] ( @ClassSectionAllotmentId INT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT
          S.StudentId
        , S.AdmissionNo
        , CONCAT_WS(' ', S.FirstName, S.MiddleName, S.LastName) AS StudentName
        , E.RollNo
        , S.Gender
        , S.StudentStatus
        , TC.TransferCertificateId
        , TC.TcNo
        , TC.IssueDate
    FROM SchoolAcad.StudentClassEnrollment E
    INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = E.StudentId
    LEFT  JOIN SchoolAcad.TransferCertificate TC ON TC.StudentId = S.StudentId AND TC.IsCancelled = 0
    WHERE E.ClassSectionAllotmentId = @ClassSectionAllotmentId
    ORDER BY ISNULL(E.RollNo, 32767), S.FirstName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchTcPrefill', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchTcPrefill AS SELECT 1'
GO
-- EXEC SchoolAcad.FetchTcPrefill @StudentId = 1
ALTER PROCEDURE [SchoolAcad].[FetchTcPrefill] ( @StudentId INT )
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @Csa INT, @AcadYearId TINYINT, @FromDate DATE, @ToDate DATE, @ClassOrder INT;
    SELECT TOP 1 @Csa = E.ClassSectionAllotmentId, @AcadYearId = E.AcadYearId, @FromDate = AY.FromDate, @ToDate = AY.ToDate, @ClassOrder = CM.DisplayOrder
    FROM SchoolAcad.StudentClassEnrollment E
    INNER JOIN SchoolAcad.AcademicYear AY           ON AY.AcadYearId = E.AcadYearId
    INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = E.ClassSectionAllotmentId
    INNER JOIN SchoolAcad.ClassMaster CM            ON CM.ClassId = CSA.ClassId
    WHERE E.StudentId = @StudentId
    ORDER BY E.IsCurrent DESC, AY.FromDate DESC;

    -- the date and reason the student left, when already discontinued / TC in Student Discontinuation
    DECLARE @LeftOn DATE, @LeftReason NVARCHAR(1000);
    SELECT TOP 1 @LeftOn = H.ChangeDate, @LeftReason = H.Reason
    FROM SchoolAcad.StudentStatusHistory H
    INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = H.StudentId AND S.StudentStatus IN (N'TC', N'Discontinued')
    WHERE H.StudentId = @StudentId AND H.ChangeType = N'Discontinued'
    ORDER BY H.ChangeDate DESC, H.StudentStatusHistoryId DESC;

    DECLARE @Leaving DATE = ISNULL(@LeftOn, CAST(GETDATE() AS DATE));

    -- the latest test of the year with marks for the student, and whether every paper was passed
    DECLARE @LastTestName NVARCHAR(200), @LastTestEnd DATE, @Papers INT, @Failed INT, @Pending INT;
    SELECT TOP 1 @LastTestName = CONCAT(T.TestName, ' ', AY.YearName), @LastTestEnd = MAX(TS.TestDate),
                 @Papers = COUNT(1),
                 @Failed = SUM(CASE WHEN SMK.IsAbsent = 1 OR SMK.MarksObtained < TS.PassMarks THEN 1 ELSE 0 END),
                 @Pending = SUM(CASE WHEN SMK.StudentMarkId IS NULL OR (SMK.IsAbsent = 0 AND SMK.MarksObtained IS NULL) THEN 1 ELSE 0 END)
    FROM SchoolAcad.TestSchedule TS
    INNER JOIN SchoolAcad.TestMaster T    ON T.TestId = TS.TestId
    INNER JOIN SchoolAcad.AcademicYear AY ON AY.AcadYearId = T.AcadYearId
    LEFT  JOIN SchoolAcad.StudentMark SMK ON SMK.TestScheduleId = TS.TestScheduleId AND SMK.StudentId = @StudentId
    WHERE TS.ClassSectionAllotmentId = @Csa AND TS.IsRetest = 0 AND TS.IsActive = 1 AND TS.TestDate <= @Leaving
      AND EXISTS (SELECT 1 FROM SchoolAcad.StudentMark X INNER JOIN SchoolAcad.TestSchedule XS ON XS.TestScheduleId = X.TestScheduleId
                  WHERE XS.TestId = T.TestId AND X.StudentId = @StudentId)
    GROUP BY T.TestId, T.TestName, AY.YearName
    ORDER BY MAX(TS.TestDate) DESC;

    SELECT
          S.StudentId
        , S.AdmissionNo
        , S.AdmissionDate
        , CONCAT_WS(' ', S.FirstName, S.MiddleName, S.LastName) AS StudentName
        , S.Dob
        , S.Gender
        , S.Nationality
        , R.ReligionName
        , C.CommunityName
        , S.MotherTongue
        , S.FatherName
        , S.MotherName
        , S.GuardianName
        , S.CommunicationAddress
        , S.StudentStatus
        , S.PhotoPath
        , ACM.ClassName                                   AS AdmissionClassName
        , @Csa                                            AS ClassSectionAllotmentId
        , @AcadYearId                                     AS AcadYearId
        , AY.YearName
        , CONCAT(CM.ClassName, ' - ', SM.SectionName)     AS ClassAtLeaving
        , @Leaving                                        AS LeavingDate
        , @LeftReason                                     AS ReasonForLeaving
        , NXT.ClassName                                   AS NextClassName
        , CASE WHEN @LastTestName IS NULL THEN NULL ELSE @LastTestName END AS LastExamTaken
        , CASE WHEN @LastTestName IS NULL THEN NULL WHEN @Pending > 0 THEN N'Result pending'
               WHEN @Failed > 0 THEN N'Failed' ELSE N'Passed' END AS ExamResult
        -- left before the year's end: promotion is decided at the annual exam, so "not applicable"
        , CASE WHEN @Leaving < DATEADD(DAY, -30, @ToDate) THEN N'Not applicable - left during the academic year'
               WHEN NXT.ClassName IS NOT NULL THEN CONCAT(N'Yes, to ', NXT.ClassName) ELSE N'Yes' END AS QualifiedForPromotion
        , (SELECT STRING_AGG(X.SubjectName, ', ') WITHIN GROUP (ORDER BY X.DisplayOrder)
           FROM (SELECT DISTINCT SB.SubjectName, SB.DisplayOrder
                 FROM SchoolAcad.TeacherSubjectAllotment TSA
                 INNER JOIN SchoolAcad.SubjectMaster SB ON SB.SubjectId = TSA.SubjectId
                 WHERE TSA.ClassSectionAllotmentId = @Csa AND TSA.IsActive = 1
                   AND (SchoolAcad.fnIsElectiveFor(SB.SubjectId, @Csa) = 0 OR EXISTS (SELECT 1 FROM SchoolAcad.StudentElectiveSubjectMapping EM
                                                     WHERE EM.StudentId = @StudentId AND EM.AcadYearId = @AcadYearId
                                                       AND EM.SubjectId = SB.SubjectId AND EM.IsActive = 1))) X) AS SubjectsStudied
        -- attendance this year till leaving (+ the previous school's days for a mid-year joiner)
        , CAST(ISNULL(AT.DaysMarked, 0) + ISNULL(PS.WorkingDays, 0) AS DECIMAL(5,1)) AS WorkingDays
        , CAST(ISNULL(AT.PresentDays, 0) + ISNULL(PS.DaysPresent, 0) AS DECIMAL(5,1)) AS DaysPresent
    FROM SchoolAcad.StudAdmnInfo S
    LEFT JOIN Academic.ReligionMaster R           ON R.ReligionId = S.ReligionId
    LEFT JOIN Academic.CommunityMaster C          ON C.CommunityId = S.CommunityId
    LEFT JOIN SchoolAcad.ClassMaster ACM          ON ACM.ClassId = S.AdmissionClassId
    LEFT JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = @Csa
    LEFT JOIN SchoolAcad.AcademicYear AY          ON AY.AcadYearId = @AcadYearId
    LEFT JOIN SchoolAcad.ClassMaster CM           ON CM.ClassId = CSA.ClassId
    LEFT JOIN SchoolAcad.SectionMaster SM         ON SM.SectionId = CSA.SectionId
    LEFT JOIN SchoolAcad.StudentPreviousSchool PS ON PS.StudentId = S.StudentId AND PS.AcadYearId = @AcadYearId
    OUTER APPLY (SELECT TOP 1 N.ClassName FROM SchoolAcad.ClassMaster N
                 WHERE N.DisplayOrder > @ClassOrder AND N.IsActive = 1 ORDER BY N.DisplayOrder) NXT
    OUTER APPLY (SELECT COUNT(1) AS DaysMarked,
                        SUM(CASE WHEN A.ForenoonStatus IN ('P', 'O') THEN 0.5 ELSE 0 END
                            + CASE WHEN A.AfternoonStatus IN ('P', 'O') THEN 0.5 ELSE 0 END) AS PresentDays
                 FROM SchoolAcad.StudentAttendance A
                 WHERE A.StudentId = S.StudentId AND A.PeriodId IS NULL AND A.AttendanceDate BETWEEN @FromDate AND @Leaving) AT
    WHERE S.StudentId = @StudentId;

    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchTransferCertificate', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchTransferCertificate AS SELECT 1'
GO
-- EXEC SchoolAcad.FetchTransferCertificate @TransferCertificateId = NULL, @FromDate = NULL, @ToDate = NULL, @StudentId = NULL
ALTER PROCEDURE [SchoolAcad].[FetchTransferCertificate]
(
      @TransferCertificateId INT  = NULL
    , @FromDate              DATE = NULL
    , @ToDate                DATE = NULL
    , @StudentId             INT  = NULL
)
AS
BEGIN
    SET NOCOUNT ON;
    SELECT
          TC.TransferCertificateId
        , TC.TcNo
        , TC.StudentId
        , S.AdmissionNo
        , S.AdmissionDate
        , CONCAT_WS(' ', S.FirstName, S.MiddleName, S.LastName) AS StudentName
        , S.Dob
        , S.Gender
        , S.Nationality
        , R.ReligionName
        , C.CommunityName
        , S.MotherTongue
        , S.FatherName
        , S.MotherName
        , S.GuardianName
        , S.CommunicationAddress
        , S.PhotoPath
        , S.StudentStatus
        , ACM.ClassName AS AdmissionClassName
        , TC.AcadYearId
        , AY.YearName
        , TC.ClassSectionAllotmentId
        , TC.ClassAtLeaving
        , TC.IssueDate
        , TC.LeavingDate
        , TC.ReasonForLeaving
        , TC.LastExamTaken
        , TC.ExamResult
        , TC.QualifiedForPromotion
        , TC.SubjectsStudied
        , TC.MediumOfInstruction
        , TC.WorkingDays
        , TC.DaysPresent
        , TC.Conduct
        , TC.FeeDuesCleared
        , TC.Remarks
        , TC.PrintCount
        , TC.IsCancelled
        , TC.CancelReason
        , U.DisplayName AS IssuedBy
        , TC.CreatedDateTime
    FROM SchoolAcad.TransferCertificate TC
    INNER JOIN SchoolAcad.StudAdmnInfo S   ON S.StudentId = TC.StudentId
    INNER JOIN SchoolAcad.AcademicYear AY  ON AY.AcadYearId = TC.AcadYearId
    LEFT  JOIN Academic.ReligionMaster R   ON R.ReligionId = S.ReligionId
    LEFT  JOIN Academic.CommunityMaster C  ON C.CommunityId = S.CommunityId
    LEFT  JOIN SchoolAcad.ClassMaster ACM  ON ACM.ClassId = S.AdmissionClassId
    LEFT  JOIN HR.Users U                  ON U.UserId = TC.CreatedUserId
    WHERE (@TransferCertificateId IS NULL OR TC.TransferCertificateId = @TransferCertificateId)
      AND (@StudentId IS NULL OR TC.StudentId = @StudentId)
      AND (@FromDate IS NULL OR TC.IssueDate >= @FromDate)
      AND (@ToDate IS NULL OR TC.IssueDate <= @ToDate)
    ORDER BY TC.IssueDate DESC, TC.TransferCertificateId DESC;
    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       MID-YEAR JOINING: PREVIOUS SCHOOL RECORDS
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchMidYearStudents', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchMidYearStudents AS SELECT 1'
GO
-- This year's students, those who joined after the year began first, with what is recorded from their previous school.
-- EXEC SchoolAcad.FetchMidYearStudents @ClassSectionAllotmentId = NULL
ALTER PROCEDURE [SchoolAcad].[FetchMidYearStudents] ( @ClassSectionAllotmentId INT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @AcadYearId TINYINT = (SELECT TOP 1 AcadYearId FROM SchoolAcad.AcademicYear WHERE IsActive = 1 ORDER BY FromDate DESC);

    SELECT
          S.StudentId
        , S.AdmissionNo
        , CONCAT_WS(' ', S.FirstName, S.MiddleName, S.LastName) AS StudentName
        , S.Gender
        , S.PhotoPath
        , S.AdmissionDate
        , E.ClassSectionAllotmentId
        , CONCAT(CM.ClassName, ' - ', SM.SectionName) AS ClassSectionName
        , E.RollNo
        , CAST(CASE WHEN S.AdmissionDate > DATEADD(DAY, 30, AY.FromDate) THEN 1 ELSE 0 END AS BIT) AS JoinedMidYear
        , PS.SchoolName AS PreviousSchoolName
        , PS.WorkingDays AS PreviousWorkingDays
        , PS.DaysPresent AS PreviousDaysPresent
        , (SELECT COUNT(1) FROM SchoolAcad.StudentPreviousMark PM WHERE PM.StudentId = S.StudentId AND PM.IsActive = 1) AS PreviousMarkCount
        , (SELECT COUNT(1) FROM SchoolAcad.TestSchedule TS
           WHERE TS.ClassSectionAllotmentId = E.ClassSectionAllotmentId AND TS.IsRetest = 0 AND TS.IsActive = 1
             AND TS.TestDate < S.AdmissionDate) AS MissedPapers
    FROM SchoolAcad.StudentClassEnrollment E
    INNER JOIN SchoolAcad.StudAdmnInfo S            ON S.StudentId = E.StudentId AND S.StudentStatus = N'Active'
    INNER JOIN SchoolAcad.AcademicYear AY           ON AY.AcadYearId = E.AcadYearId
    INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = E.ClassSectionAllotmentId
    INNER JOIN SchoolAcad.ClassMaster CM            ON CM.ClassId = CSA.ClassId
    INNER JOIN SchoolAcad.SectionMaster SM          ON SM.SectionId = CSA.SectionId
    LEFT  JOIN SchoolAcad.StudentPreviousSchool PS  ON PS.StudentId = S.StudentId AND PS.AcadYearId = E.AcadYearId
    WHERE E.AcadYearId = @AcadYearId AND E.IsCurrent = 1
      AND (@ClassSectionAllotmentId IS NULL OR E.ClassSectionAllotmentId = @ClassSectionAllotmentId)
    ORDER BY CASE WHEN S.AdmissionDate > DATEADD(DAY, 30, AY.FromDate) THEN 0 ELSE 1 END, S.AdmissionDate DESC, CM.DisplayOrder, S.FirstName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchStudentPreviousSchool', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchStudentPreviousSchool AS SELECT 1'
GO
-- EXEC SchoolAcad.FetchStudentPreviousSchool @StudentId = 1
ALTER PROCEDURE [SchoolAcad].[FetchStudentPreviousSchool] ( @StudentId INT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT TOP 1
          S.StudentId
        , CONCAT_WS(' ', S.FirstName, S.MiddleName, S.LastName) AS StudentName
        , S.AdmissionNo
        , S.AdmissionDate
        , E.AcadYearId
        , AY.YearName
        , AY.FromDate AS YearFromDate
        , CONCAT(CM.ClassName, ' - ', SM.SectionName) AS ClassSectionName
        , A.PreviousSchool AS ApplicationPreviousSchool
        , PS.StudentPreviousSchoolId
        , PS.SchoolName
        , PS.SchoolAddress
        , PS.Board
        , PS.MediumOfInstruction
        , PS.ClassStudied
        , PS.FromDate
        , PS.LeavingDate
        , PS.TcNo
        , PS.TcDate
        , PS.WorkingDays
        , PS.DaysPresent
        , PS.Remarks
        -- attendance here since joining, for the combined figure
        , (SELECT COUNT(1) FROM SchoolAcad.StudentAttendance X WHERE X.StudentId = S.StudentId AND X.PeriodId IS NULL
             AND X.AttendanceDate BETWEEN AY.FromDate AND AY.ToDate) AS DaysMarkedHere
        , (SELECT CAST(SUM(CASE WHEN X.ForenoonStatus IN ('P', 'O') THEN 0.5 ELSE 0 END + CASE WHEN X.AfternoonStatus IN ('P', 'O') THEN 0.5 ELSE 0 END) AS DECIMAL(6,1))
           FROM SchoolAcad.StudentAttendance X WHERE X.StudentId = S.StudentId AND X.PeriodId IS NULL
             AND X.AttendanceDate BETWEEN AY.FromDate AND AY.ToDate) AS DaysPresentHere
    FROM SchoolAcad.StudAdmnInfo S
    INNER JOIN SchoolAcad.StudentClassEnrollment E  ON E.StudentId = S.StudentId AND E.IsCurrent = 1
    INNER JOIN SchoolAcad.AcademicYear AY           ON AY.AcadYearId = E.AcadYearId
    INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = E.ClassSectionAllotmentId
    INNER JOIN SchoolAcad.ClassMaster CM            ON CM.ClassId = CSA.ClassId
    INNER JOIN SchoolAcad.SectionMaster SM          ON SM.SectionId = CSA.SectionId
    LEFT  JOIN SchoolAcad.AdmissionApplication A    ON A.ApplicationId = S.ApplicationId
    LEFT  JOIN SchoolAcad.StudentPreviousSchool PS  ON PS.StudentId = S.StudentId AND PS.AcadYearId = E.AcadYearId
    WHERE S.StudentId = @StudentId;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchStudentPreviousMarks', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchStudentPreviousMarks AS SELECT 1'
GO
-- The papers of the student's class written before the student joined (one row per test x subject), with the marks
-- brought from the previous school.
-- EXEC SchoolAcad.FetchStudentPreviousMarks @StudentId = 1
ALTER PROCEDURE [SchoolAcad].[FetchStudentPreviousMarks] ( @StudentId INT )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Csa INT, @AcadYearId TINYINT, @AdmissionDate DATE;
    SELECT TOP 1 @Csa = E.ClassSectionAllotmentId, @AcadYearId = E.AcadYearId, @AdmissionDate = S.AdmissionDate
    FROM SchoolAcad.StudentClassEnrollment E INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = E.StudentId
    WHERE E.StudentId = @StudentId AND E.IsCurrent = 1;

    SELECT
          T.TestId
        , T.TestName
        , T.TestType
        , TS.TestScheduleId
        , TS.TestDate
        , SB.SubjectId
        , SB.SubjectName
        , TS.MaxMarks  AS PaperMaxMarks
        , TS.PassMarks AS PaperPassMarks
        , PM.StudentPreviousMarkId
        , PM.MaxMarks
        , PM.MarksObtained
        , PM.IsAbsent
        , PM.Remarks
    FROM SchoolAcad.TestSchedule TS
    INNER JOIN SchoolAcad.TestMaster T     ON T.TestId = TS.TestId
    INNER JOIN SchoolAcad.SubjectMaster SB ON SB.SubjectId = TS.SubjectId
    LEFT  JOIN SchoolAcad.StudentPreviousMark PM ON PM.StudentId = @StudentId AND PM.TestId = TS.TestId AND PM.SubjectId = TS.SubjectId AND PM.IsActive = 1
    WHERE TS.ClassSectionAllotmentId = @Csa AND TS.IsRetest = 0 AND TS.IsActive = 1 AND TS.TestDate < @AdmissionDate
      AND (SchoolAcad.fnIsElectiveFor(SB.SubjectId, @Csa) = 0 OR EXISTS (SELECT 1 FROM SchoolAcad.StudentElectiveSubjectMapping EM
                                        WHERE EM.StudentId = @StudentId AND EM.AcadYearId = @AcadYearId AND EM.SubjectId = SB.SubjectId AND EM.IsActive = 1))
    ORDER BY T.StartDate, T.TestId, SB.DisplayOrder, SB.SubjectName;
    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       FetchClassSubjectHours  (Timetable: declared vs scheduled)
  For each subject (or elective group) allocated to the class: the periods per week declared in Class-Subject
  Allocation and the periods / minutes actually placed in the timetable.
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchClassSubjectHours', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchClassSubjectHours AS SELECT 1'
GO
-- EXEC SchoolAcad.FetchClassSubjectHours @ClassSectionAllotmentId = 1
ALTER PROCEDURE [SchoolAcad].[FetchClassSubjectHours] ( @ClassSectionAllotmentId INT )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @ClassId INT, @AcadYearId TINYINT;
    SELECT @ClassId = ClassId, @AcadYearId = AcadYearId FROM SchoolAcad.ClassSectionAllotment WHERE ClassSectionAllotmentId = @ClassSectionAllotmentId;

    ;WITH Placed AS
    (
        -- one row per timetable slot; an elective split counts once for its group
        SELECT DISTINCT CT.DayOfWeek, CT.PeriodId,
               CASE WHEN CT.ElectiveGroupId IS NULL THEN CT.SubjectId END AS SubjectId, CT.ElectiveGroupId,
               DATEDIFF(MINUTE, PM.StartTime, PM.EndTime) AS Minutes
        FROM SchoolAcad.ClassTimetable CT
        INNER JOIN SchoolAcad.PeriodMaster PM ON PM.PeriodId = CT.PeriodId
        WHERE CT.ClassSectionAllotmentId = @ClassSectionAllotmentId AND CT.IsActive = 1 AND CT.EffectiveTo IS NULL
    )
    SELECT
          CS.ClassSubjectAllotmentId
        , CS.SubjectId
        , CS.ElectiveGroupId
        , COALESCE(S.SubjectName, CONCAT(EG.GroupName, N' (elective)')) AS SubjectName
        , S.SubjectCode
        , CS.PeriodsPerWeek                                         AS DeclaredPeriods
        , (SELECT COUNT(1) FROM Placed P WHERE (CS.SubjectId IS NOT NULL AND P.SubjectId = CS.SubjectId)
                                           OR (CS.ElectiveGroupId IS NOT NULL AND P.ElectiveGroupId = CS.ElectiveGroupId)) AS ScheduledPeriods
        , (SELECT ISNULL(SUM(P.Minutes), 0) FROM Placed P WHERE (CS.SubjectId IS NOT NULL AND P.SubjectId = CS.SubjectId)
                                           OR (CS.ElectiveGroupId IS NOT NULL AND P.ElectiveGroupId = CS.ElectiveGroupId)) AS ScheduledMinutes
        , (SELECT STRING_AGG(T.StaffName, ', ') FROM (SELECT DISTINCT CONCAT_WS(' ', SBI.FirstName, SBI.LastName) AS StaffName
                                                        FROM SchoolAcad.TeacherSubjectAllotment TSA
                                                        INNER JOIN Staff.BasicInfo SBI ON SBI.StaffId = TSA.StaffId
                                                        WHERE TSA.ClassSectionAllotmentId = @ClassSectionAllotmentId AND TSA.IsActive = 1
                                                          AND (TSA.SubjectId = CS.SubjectId
                                                               OR TSA.SubjectId IN (SELECT G.SubjectId FROM SchoolAcad.ElectiveGroupSubject G
                                                                                    WHERE G.ElectiveGroupId = CS.ElectiveGroupId AND G.IsActive = 1))) T) AS Teachers
        , CS.IsCompulsory
    FROM SchoolAcad.ClassSubjectAllotment CS
    LEFT JOIN SchoolAcad.SubjectMaster S        ON S.SubjectId = CS.SubjectId
    LEFT JOIN SchoolAcad.ElectiveGroupMaster EG ON EG.ElectiveGroupId = CS.ElectiveGroupId
    WHERE CS.ClassId = @ClassId AND CS.AcadYearId = @AcadYearId AND CS.IsActive = 1
    ORDER BY CASE WHEN CS.SubjectId IS NULL THEN 1 ELSE 0 END, S.DisplayOrder, SubjectName;
    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       FetchAttendanceDaily  (Student Attendance: analytics)
  One row per day marked in the range for a class-section: session counts and the day's attendance percentage.
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchAttendanceDaily', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchAttendanceDaily AS SELECT 1'
GO
-- EXEC SchoolAcad.FetchAttendanceDaily @ClassSectionAllotmentId = 1, @FromDate = '2026-11-01', @ToDate = '2026-11-30'
ALTER PROCEDURE [SchoolAcad].[FetchAttendanceDaily]
(
      @ClassSectionAllotmentId INT
    , @FromDate                DATE
    , @ToDate                  DATE
)
AS
BEGIN
    SET NOCOUNT ON;
    SELECT
          A.AttendanceDate
        , COUNT(1) AS Students
        , SUM(CASE WHEN A.AttendanceStatus = 'P' THEN 1 ELSE 0 END) AS FullDay
        , SUM(CASE WHEN A.AttendanceStatus = 'H' THEN 1 ELSE 0 END) AS HalfDay
        , SUM(CASE WHEN A.AttendanceStatus = 'A' THEN 1 ELSE 0 END) AS Absent
        , SUM(CASE WHEN A.AttendanceStatus = 'L' THEN 1 ELSE 0 END) AS Leave
        , SUM(CASE WHEN A.ForenoonStatus = 'O' OR A.AfternoonStatus = 'O' THEN 1 ELSE 0 END) AS OnDuty
        , SUM(CASE WHEN A.ForenoonStatus IN ('P', 'O') THEN 1 ELSE 0 END) AS FnPresent
        , SUM(CASE WHEN A.AfternoonStatus IN ('P', 'O') THEN 1 ELSE 0 END) AS AnPresent
        , CAST(SUM(CASE WHEN A.ForenoonStatus IN ('P', 'O') THEN 0.5 ELSE 0 END + CASE WHEN A.AfternoonStatus IN ('P', 'O') THEN 0.5 ELSE 0 END) AS DECIMAL(7,1)) AS PresentDays
        , CAST(ROUND(SUM(CASE WHEN A.ForenoonStatus IN ('P', 'O') THEN 0.5 ELSE 0 END + CASE WHEN A.AfternoonStatus IN ('P', 'O') THEN 0.5 ELSE 0 END) * 100.0
                     / NULLIF(COUNT(1), 0), 1) AS DECIMAL(5,1)) AS PresentPercent
    FROM SchoolAcad.StudentAttendance A
    WHERE A.ClassSectionAllotmentId = @ClassSectionAllotmentId AND A.PeriodId IS NULL
      AND A.AttendanceDate BETWEEN @FromDate AND @ToDate
    GROUP BY A.AttendanceDate
    ORDER BY A.AttendanceDate;
    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       FetchAttendanceMatrix  (Student Attendance: timeline)
  Every student x day marked in the range, with the two sessions, for the attendance timeline.
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchAttendanceMatrix', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchAttendanceMatrix AS SELECT 1'
GO
-- EXEC SchoolAcad.FetchAttendanceMatrix @ClassSectionAllotmentId = 1, @FromDate = '2026-11-01', @ToDate = '2026-11-30'
ALTER PROCEDURE [SchoolAcad].[FetchAttendanceMatrix]
(
      @ClassSectionAllotmentId INT
    , @FromDate                DATE
    , @ToDate                  DATE
)
AS
BEGIN
    SET NOCOUNT ON;
    SELECT A.StudentId, A.AttendanceDate, A.ForenoonStatus, A.AfternoonStatus, A.AttendanceStatus, A.Remarks
    FROM SchoolAcad.StudentAttendance A
    WHERE A.ClassSectionAllotmentId = @ClassSectionAllotmentId AND A.PeriodId IS NULL
      AND A.AttendanceDate BETWEEN @FromDate AND @ToDate
    ORDER BY A.StudentId, A.AttendanceDate;
    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       STUDENT DOCUMENTS
  FetchDocumentTypeMaster      : the document types (Birth Certificate, Aadhaar Card, Previous School TC ...)
  FetchStudentDocuments        : one student's checklist - every active type, with the uploaded file if any
  FetchStudentDocument         : one uploaded document (to serve the file)
  FetchStudentDocumentStatus   : a class-section: per student, how many documents are uploaded / verified / missing
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchDocumentTypeMaster', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchDocumentTypeMaster AS SELECT 1'
GO
-- EXEC SchoolAcad.FetchDocumentTypeMaster @ActiveOnly = 0
ALTER PROCEDURE [SchoolAcad].[FetchDocumentTypeMaster] ( @ActiveOnly BIT = 1 )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT
          DT.DocumentTypeId
        , DT.DocumentTypeName
        , DT.Description
        , DT.IsMandatory
        , DT.NeedsDocumentNo
        , DT.DisplayOrder
        , DT.IsActive
        , (SELECT COUNT(1) FROM SchoolAcad.StudentDocument D WHERE D.DocumentTypeId = DT.DocumentTypeId AND D.IsActive = 1) AS UploadedCount
    FROM SchoolAcad.DocumentTypeMaster DT
    WHERE (@ActiveOnly = 0 OR DT.IsActive = 1)
    ORDER BY DT.DisplayOrder, DT.DocumentTypeName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchStudentDocuments', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchStudentDocuments AS SELECT 1'
GO
-- EXEC SchoolAcad.FetchStudentDocuments @StudentId = 1
ALTER PROCEDURE [SchoolAcad].[FetchStudentDocuments] ( @StudentId INT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT
          DT.DocumentTypeId
        , DT.DocumentTypeName
        , DT.Description
        , DT.IsMandatory
        , DT.NeedsDocumentNo
        , D.StudentDocumentId
        , D.DocumentNo
        , D.IssuedDate
        , D.FileName
        , D.ContentType
        , D.SizeBytes
        , D.Remarks
        , ISNULL(D.IsVerified, 0) AS IsVerified
        , VU.DisplayName AS VerifiedByName
        , D.VerifiedDateTime
        , CU.DisplayName AS UploadedByName
        , ISNULL(D.ModifiedDateTime, D.CreatedDateTime) AS UploadedDateTime
    FROM SchoolAcad.DocumentTypeMaster DT
    LEFT JOIN SchoolAcad.StudentDocument D ON D.DocumentTypeId = DT.DocumentTypeId AND D.StudentId = @StudentId AND D.IsActive = 1
    LEFT JOIN HR.Users VU ON VU.UserId = D.VerifiedUserId
    LEFT JOIN HR.Users CU ON CU.UserId = ISNULL(D.ModifiedUserId, D.CreatedUserId)
    WHERE DT.IsActive = 1 OR D.StudentDocumentId IS NOT NULL
    ORDER BY DT.DisplayOrder, DT.DocumentTypeName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchStudentDocument', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchStudentDocument AS SELECT 1'
GO
-- EXEC SchoolAcad.FetchStudentDocument @StudentDocumentId = 1
ALTER PROCEDURE [SchoolAcad].[FetchStudentDocument] ( @StudentDocumentId INT = NULL, @StudentId INT = NULL, @DocumentTypeId SMALLINT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT D.StudentDocumentId, D.StudentId, D.DocumentTypeId, DT.DocumentTypeName, D.FilePath, D.FileName, D.ContentType, D.SizeBytes
    FROM SchoolAcad.StudentDocument D
    INNER JOIN SchoolAcad.DocumentTypeMaster DT ON DT.DocumentTypeId = D.DocumentTypeId
    WHERE D.IsActive = 1
      AND (@StudentDocumentId IS NULL OR D.StudentDocumentId = @StudentDocumentId)
      AND (@StudentId IS NULL OR D.StudentId = @StudentId)
      AND (@DocumentTypeId IS NULL OR D.DocumentTypeId = @DocumentTypeId)
      AND (@StudentDocumentId IS NOT NULL OR (@StudentId IS NOT NULL AND @DocumentTypeId IS NOT NULL));
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchStudentDocumentStatus', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchStudentDocumentStatus AS SELECT 1'
GO
-- EXEC SchoolAcad.FetchStudentDocumentStatus @ClassSectionAllotmentId = 1
ALTER PROCEDURE [SchoolAcad].[FetchStudentDocumentStatus] ( @ClassSectionAllotmentId INT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT
          S.StudentId
        , S.AdmissionNo
        , E.RollNo
        , CONCAT_WS(' ', S.FirstName, S.MiddleName, S.LastName) AS StudentName
        , S.Gender
        , S.PhotoPath
        , (SELECT COUNT(1) FROM SchoolAcad.StudentDocument D INNER JOIN SchoolAcad.DocumentTypeMaster DT ON DT.DocumentTypeId = D.DocumentTypeId
           WHERE D.StudentId = S.StudentId AND D.IsActive = 1 AND DT.IsActive = 1) AS UploadedCount
        , (SELECT COUNT(1) FROM SchoolAcad.StudentDocument D INNER JOIN SchoolAcad.DocumentTypeMaster DT ON DT.DocumentTypeId = D.DocumentTypeId
           WHERE D.StudentId = S.StudentId AND D.IsActive = 1 AND DT.IsActive = 1 AND D.IsVerified = 1) AS VerifiedCount
        , (SELECT COUNT(1) FROM SchoolAcad.DocumentTypeMaster DT WHERE DT.IsActive = 1 AND DT.IsMandatory = 1
             AND NOT EXISTS (SELECT 1 FROM SchoolAcad.StudentDocument D WHERE D.StudentId = S.StudentId AND D.DocumentTypeId = DT.DocumentTypeId AND D.IsActive = 1)) AS MissingMandatory
        , (SELECT STRING_AGG(CAST(D.DocumentTypeId AS NVARCHAR(10)) + CASE WHEN D.IsVerified = 1 THEN N'v' ELSE N'' END, N',')
           FROM SchoolAcad.StudentDocument D WHERE D.StudentId = S.StudentId AND D.IsActive = 1) AS DocumentKeys   -- "1v,2,5v": type ids, v = verified
    FROM SchoolAcad.StudentClassEnrollment E
    INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = E.StudentId
    WHERE E.ClassSectionAllotmentId = @ClassSectionAllotmentId AND E.IsCurrent = 1
    ORDER BY E.RollNo, S.FirstName;
    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       BIRTHDAYS
  FetchBirthdays : active students and staff whose birthday is today or within @Days days (DaysAway 0 = today).
                   29 February birthdays are celebrated on 28 February in other years.
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchBirthdays', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchBirthdays AS SELECT 1'
GO
-- EXEC SchoolAcad.FetchBirthdays @Days = 7
ALTER PROCEDURE [SchoolAcad].[FetchBirthdays] ( @OnDate DATE = NULL, @Days TINYINT = 7 )
AS
BEGIN
    SET NOCOUNT ON;
    SET @OnDate = ISNULL(@OnDate, CAST(GETDATE() AS DATE));
    DECLARE @Y INT = YEAR(@OnDate);

    ;WITH People AS
    (
        SELECT N'Student' AS PersonType, S.StudentId AS PersonId, CONCAT_WS(' ', S.FirstName, S.MiddleName, S.LastName) AS PersonName,
               S.Gender, S.Dob, S.PhotoPath,
               CONCAT(CM.ClassName, ' - ', SM.SectionName) AS Detail, E.RollNo, CM.ClassName, SM.SectionName, CM.DisplayOrder AS ClassOrder, CAST(NULL AS NVARCHAR(100)) AS Department
        FROM SchoolAcad.StudAdmnInfo S
        INNER JOIN SchoolAcad.StudentClassEnrollment E  ON E.StudentId = S.StudentId AND E.IsCurrent = 1
        INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = E.ClassSectionAllotmentId
        INNER JOIN SchoolAcad.ClassMaster CM            ON CM.ClassId = CSA.ClassId
        INNER JOIN SchoolAcad.SectionMaster SM          ON SM.SectionId = CSA.SectionId
        WHERE S.StudentStatus = N'Active' AND S.Dob IS NOT NULL
        UNION ALL
        SELECT N'Staff', B.StaffId, CONCAT_WS(' ', B.FirstName, B.LastName), B.Gender, B.Dob, B.PhotoPath,
               ISNULL(NULLIF(B.Designation, N''), B.StaffType), NULL, NULL, NULL, 999, B.Department
        FROM Staff.BasicInfo B
        WHERE B.IsActive = 1 AND B.Dob IS NOT NULL
    ),
    Next AS
    (
        SELECT P.*,
               -- this year's birthday (29 Feb -> 28 Feb when this is not a leap year); if already past, next year's
               CASE WHEN X.ThisYear < @OnDate THEN X.NextYear ELSE X.ThisYear END AS NextBirthday
        FROM People P
        CROSS APPLY (SELECT
              DATEFROMPARTS(@Y, MONTH(P.Dob), CASE WHEN MONTH(P.Dob) = 2 AND DAY(P.Dob) = 29 AND ISDATE(CONCAT(@Y, '0229')) = 0 THEN 28 ELSE DAY(P.Dob) END) AS ThisYear
            , DATEFROMPARTS(@Y + 1, MONTH(P.Dob), CASE WHEN MONTH(P.Dob) = 2 AND DAY(P.Dob) = 29 AND ISDATE(CONCAT(@Y + 1, '0229')) = 0 THEN 28 ELSE DAY(P.Dob) END) AS NextYear
        ) X
    )
    SELECT PersonType, PersonId, PersonName, Gender, Dob, PhotoPath, Detail, RollNo, ClassName, SectionName, Department, NextBirthday,
           DATEDIFF(DAY, @OnDate, NextBirthday) AS DaysAway,
           YEAR(NextBirthday) - YEAR(Dob) AS TurningAge
    FROM Next
    WHERE DATEDIFF(DAY, @OnDate, NextBirthday) BETWEEN 0 AND @Days
    ORDER BY DaysAway, PersonType DESC, ClassOrder, SectionName, RollNo, PersonName;
    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       APPLICATION USAGE TIME
  FetchUsageSummary : per user for a date range (time, days used, screens, first / last seen)
  FetchUsageByDay   : total time and users per day
  FetchUsageByScreen: time per screen
============================================================================================================*/
IF OBJECT_ID(N'HR.FetchUsageSummary', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE HR.FetchUsageSummary AS SELECT 1'
GO
-- EXEC HR.FetchUsageSummary @FromDate = '2026-11-01', @ToDate = '2026-11-30'
ALTER PROCEDURE [HR].[FetchUsageSummary] ( @FromDate DATE, @ToDate DATE, @UserId SMALLINT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT
          U.UserId
        , U.UserName
        , U.DisplayName
        , R.RoleName
        , SUM(D.Seconds)                     AS Seconds
        , COUNT(DISTINCT D.UsageDate)        AS DaysUsed
        , COUNT(DISTINCT NULLIF(D.ScreenCode, N'')) AS ScreensUsed
        , MIN(D.FirstSeen)                   AS FirstSeen
        , MAX(D.LastSeen)                    AS LastSeen
        , (SELECT TOP 1 X.ScreenCode FROM HR.UserUsageDaily X
           WHERE X.UserId = U.UserId AND X.UsageDate BETWEEN @FromDate AND @ToDate AND X.ScreenCode <> N''
           GROUP BY X.ScreenCode ORDER BY SUM(X.Seconds) DESC) AS TopScreen
    FROM HR.UserUsageDaily D
    INNER JOIN HR.Users U       ON U.UserId = D.UserId
    INNER JOIN HR.RoleMaster R  ON R.RoleId = U.RoleId
    WHERE D.UsageDate BETWEEN @FromDate AND @ToDate
      AND (@UserId IS NULL OR D.UserId = @UserId)
    GROUP BY U.UserId, U.UserName, U.DisplayName, R.RoleName
    ORDER BY SUM(D.Seconds) DESC;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'HR.FetchUsageByDay', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE HR.FetchUsageByDay AS SELECT 1'
GO
ALTER PROCEDURE [HR].[FetchUsageByDay] ( @FromDate DATE, @ToDate DATE, @UserId SMALLINT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT D.UsageDate, SUM(D.Seconds) AS Seconds, COUNT(DISTINCT D.UserId) AS Users
    FROM HR.UserUsageDaily D
    WHERE D.UsageDate BETWEEN @FromDate AND @ToDate AND (@UserId IS NULL OR D.UserId = @UserId)
    GROUP BY D.UsageDate
    ORDER BY D.UsageDate;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'HR.FetchUsageByScreen', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE HR.FetchUsageByScreen AS SELECT 1'
GO
ALTER PROCEDURE [HR].[FetchUsageByScreen] ( @FromDate DATE, @ToDate DATE, @UserId SMALLINT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT D.ScreenCode, ISNULL(S.ScreenName, D.ScreenCode) AS ScreenName, SUM(D.Seconds) AS Seconds, COUNT(DISTINCT D.UserId) AS Users
    FROM HR.UserUsageDaily D
    LEFT JOIN HR.ScreenMaster S ON S.ScreenCode = D.ScreenCode
    WHERE D.UsageDate BETWEEN @FromDate AND @ToDate AND D.ScreenCode <> N'' AND (@UserId IS NULL OR D.UserId = @UserId)
    GROUP BY D.ScreenCode, S.ScreenName
    ORDER BY SUM(D.Seconds) DESC;
    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       USER SUGGESTIONS
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchUserSuggestion', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchUserSuggestion AS SELECT 1'
GO
-- EXEC SchoolAcad.FetchUserSuggestion @ViewerUserId = 1, @SeeAll = 1
ALTER PROCEDURE [SchoolAcad].[FetchUserSuggestion] ( @ViewerUserId SMALLINT, @SeeAll BIT = 0, @IncludeDeleted BIT = 0 )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT S.SuggestionId, S.Title, S.Category, S.ScreenName, S.Description, S.Priority, S.Status, S.AdminResponse, S.IsDeleted,
           S.CreatedUserId, CU.DisplayName AS CreatedByName, CR.RoleName AS CreatedByRole, S.CreatedDateTime,
           S.ModifiedUserId, MU.DisplayName AS ModifiedByName, S.ModifiedDateTime,
           S.DeletedUserId, DU.DisplayName AS DeletedByName, S.DeletedDateTime,
           CAST(CASE WHEN S.CreatedUserId = @ViewerUserId THEN 1 ELSE 0 END AS BIT) AS IsMine,
           (SELECT COUNT(1) FROM SchoolAcad.UserSuggestionAudit A WHERE A.SuggestionId = S.SuggestionId) AS ChangeCount
    FROM SchoolAcad.UserSuggestion S
    INNER JOIN HR.Users CU     ON CU.UserId = S.CreatedUserId
    INNER JOIN HR.RoleMaster CR ON CR.RoleId = CU.RoleId
    LEFT  JOIN HR.Users MU     ON MU.UserId = S.ModifiedUserId
    LEFT  JOIN HR.Users DU     ON DU.UserId = S.DeletedUserId
    WHERE (@SeeAll = 1 OR S.CreatedUserId = @ViewerUserId)
      AND (@IncludeDeleted = 1 OR S.IsDeleted = 0)
    ORDER BY S.IsDeleted, S.CreatedDateTime DESC;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchUserSuggestionAudit', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchUserSuggestionAudit AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[FetchUserSuggestionAudit] ( @SuggestionId INT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT A.AuditId, A.SuggestionId, A.Action, A.ActionUserId, U.DisplayName AS ActionByName, A.ActionDateTime, A.OldValues, A.NewValues
    FROM SchoolAcad.UserSuggestionAudit A INNER JOIN HR.Users U ON U.UserId = A.ActionUserId
    WHERE A.SuggestionId = @SuggestionId
    ORDER BY A.AuditId DESC;
    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       ALUMNI
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchAlumni', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchAlumni AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[FetchAlumni] ( @ActiveOnly BIT = 0 )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT A.AlumniId, A.StudentId, A.StudentName, A.RollNo, A.AdmissionNo, A.LastClass, A.PassedOutYear, A.CollegeName, A.Course,
           A.HigherEducation, A.Skills, A.Email, A.MobileNo, A.LinkedInUrl, A.InstagramUrl, A.FacebookUrl, A.OtherProfileUrl,
           A.Achievements, A.IsEmployed, A.Employer, A.JobTitle, A.WorkLocation, A.Remarks, A.IsActive,
           S.PhotoPath, S.Gender, A.CreatedDateTime, A.ModifiedDateTime,
           CONCAT(A.StudentName, CASE WHEN A.AdmissionNo IS NULL THEN N'' ELSE CONCAT(N' (', A.AdmissionNo, N')') END) AS StudentDisplayName
    FROM SchoolAcad.StudentAlumni A
    LEFT JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = A.StudentId
    WHERE (@ActiveOnly = 0 OR A.IsActive = 1)
    ORDER BY A.PassedOutYear DESC, A.StudentName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchAlumniCandidates', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchAlumniCandidates AS SELECT 1'
GO
-- Students for the alumni picker: those who left (TC / discontinued) first, then everyone in the senior classes.
ALTER PROCEDURE [SchoolAcad].[FetchAlumniCandidates]
AS
BEGIN
    SET NOCOUNT ON;
    SELECT S.StudentId,
           CONCAT(CONCAT_WS(' ', S.FirstName, S.MiddleName, S.LastName), N' (', S.AdmissionNo, N') - ',
                  ISNULL(CONCAT(CM.ClassName, N' - ', SM.SectionName), N'no class'), CASE WHEN S.StudentStatus <> N'Active' THEN CONCAT(N' · ', S.StudentStatus) ELSE N'' END) AS CandidateName
    FROM SchoolAcad.StudAdmnInfo S
    OUTER APPLY (SELECT TOP 1 E.ClassSectionAllotmentId FROM SchoolAcad.StudentClassEnrollment E WHERE E.StudentId = S.StudentId
                 ORDER BY E.IsCurrent DESC, E.AcadYearId DESC) LE
    LEFT JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = LE.ClassSectionAllotmentId
    LEFT JOIN SchoolAcad.ClassMaster CM   ON CM.ClassId = CSA.ClassId
    LEFT JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CSA.SectionId
    ORDER BY CASE WHEN S.StudentStatus <> N'Active' THEN 0 ELSE 1 END, CM.DisplayOrder DESC, S.FirstName;
    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       STAFF LEAVE
============================================================================================================*/
IF OBJECT_ID(N'Staff.FetchLeaveType', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Staff.FetchLeaveType AS SELECT 1'
GO
ALTER PROCEDURE [Staff].[FetchLeaveType] ( @ActiveOnly BIT = 0 )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT LeaveTypeId, LeaveTypeName, ShortCode, DaysPerYear, IsPaid, DisplayOrder, IsActive,
           CONCAT(LeaveTypeName, N' (', ShortCode, N')') AS LeaveTypeDisplayName, CreatedDateTime, ModifiedDateTime
    FROM Staff.LeaveType WHERE (@ActiveOnly = 0 OR IsActive = 1) ORDER BY DisplayOrder, LeaveTypeName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Staff.FetchLeaveRequests', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Staff.FetchLeaveRequests AS SELECT 1'
GO
-- EXEC Staff.FetchLeaveRequests @Status = N'Pending'
ALTER PROCEDURE [Staff].[FetchLeaveRequests] ( @StaffId INT = NULL, @Status NVARCHAR(20) = NULL, @AcadYearId TINYINT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT R.LeaveRequestId, R.StaffId, B.StaffCode, CONCAT_WS(' ', B.FirstName, B.LastName) AS StaffName, B.Designation, B.PhotoPath, B.Gender,
           R.LeaveTypeId, T.LeaveTypeName, T.ShortCode, T.IsPaid, R.AcadYearId, R.FromDate, R.ToDate, R.DaySession, R.TotalDays, R.Reason, R.Status,
           R.ApproverUserId, AU.DisplayName AS ApproverName, R.ApprovedDateTime, R.ApproverRemarks, R.CreatedDateTime, R.ModifiedDateTime
    FROM Staff.LeaveRequest R
    INNER JOIN Staff.BasicInfo B ON B.StaffId = R.StaffId
    INNER JOIN Staff.LeaveType T ON T.LeaveTypeId = R.LeaveTypeId
    LEFT  JOIN HR.Users AU       ON AU.UserId = R.ApproverUserId
    WHERE (@StaffId IS NULL OR R.StaffId = @StaffId) AND (@Status IS NULL OR R.Status = @Status)
      AND (@AcadYearId IS NULL OR R.AcadYearId = @AcadYearId)
    ORDER BY CASE R.Status WHEN N'Pending' THEN 0 ELSE 1 END, R.FromDate DESC, R.LeaveRequestId DESC;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Staff.FetchLeaveBalance', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Staff.FetchLeaveBalance AS SELECT 1'
GO
-- Per leave type for the year: allowed, taken (approved), pending, remaining. DaysPerYear 0 = unpaid, no limit.
ALTER PROCEDURE [Staff].[FetchLeaveBalance] ( @StaffId INT, @AcadYearId TINYINT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SET @AcadYearId = ISNULL(@AcadYearId, (SELECT TOP 1 AcadYearId FROM SchoolAcad.AcademicYear WHERE IsActive = 1 ORDER BY FromDate DESC));
    SELECT T.LeaveTypeId, T.LeaveTypeName, T.ShortCode, T.IsPaid, T.DaysPerYear AS Allowed,
           ISNULL(SUM(CASE WHEN R.Status = N'Approved' THEN R.TotalDays END), 0) AS Taken,
           ISNULL(SUM(CASE WHEN R.Status = N'Pending' THEN R.TotalDays END), 0) AS Pending,
           CASE WHEN T.DaysPerYear = 0 THEN NULL ELSE T.DaysPerYear - ISNULL(SUM(CASE WHEN R.Status = N'Approved' THEN R.TotalDays END), 0) END AS Remaining
    FROM Staff.LeaveType T
    LEFT JOIN Staff.LeaveRequest R ON R.LeaveTypeId = T.LeaveTypeId AND R.StaffId = @StaffId AND R.AcadYearId = @AcadYearId
    WHERE T.IsActive = 1
    GROUP BY T.LeaveTypeId, T.LeaveTypeName, T.ShortCode, T.IsPaid, T.DaysPerYear, T.DisplayOrder
    ORDER BY T.DisplayOrder, T.LeaveTypeName;
    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       STAFF ATTENDANCE
============================================================================================================*/
IF OBJECT_ID(N'Staff.FetchAttendanceSetting', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Staff.FetchAttendanceSetting AS SELECT 1'
GO
ALTER PROCEDURE [Staff].[FetchAttendanceSetting]
AS
BEGIN
    SET NOCOUNT ON;
    SELECT CONVERT(CHAR(5), StartTime, 108) AS StartTime, CONVERT(CHAR(5), EndTime, 108) AS EndTime, LateGraceMinutes, EarlyGraceMinutes,
           FullDayMinutes, HalfDayMinutes, ModifiedDateTime
    FROM Staff.AttendanceSetting WHERE SettingId = 1;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Staff.FetchStaffAttendance', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Staff.FetchStaffAttendance AS SELECT 1'
GO
/* Staff attendance for a date range (one day = the daily register). Every active staff member appears for each day
   that has a record; approved leave is shown as Leave on days without a record. @StaffId = one person. */
ALTER PROCEDURE [Staff].[FetchStaffAttendance] ( @FromDate DATE, @ToDate DATE, @StaffId INT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT B.StaffId, B.StaffCode, CONCAT_WS(' ', B.FirstName, B.LastName) AS StaffName, B.Designation, B.StaffType, B.PhotoPath, B.Gender,
           A.StaffAttendanceId, A.AttendanceDate, CONVERT(CHAR(5), A.CheckInTime, 108) AS CheckInTime, CONVERT(CHAR(5), A.CheckOutTime, 108) AS CheckOutTime,
           A.Status, A.WorkedMinutes, A.LateMinutes, A.EarlyMinutes, A.Source, A.Remarks
    FROM Staff.BasicInfo B
    INNER JOIN Staff.StaffAttendance A ON A.StaffId = B.StaffId AND A.AttendanceDate BETWEEN @FromDate AND @ToDate
    WHERE (@StaffId IS NULL OR B.StaffId = @StaffId)
    UNION ALL
    -- approved leave on days with no attendance row
    SELECT B.StaffId, B.StaffCode, CONCAT_WS(' ', B.FirstName, B.LastName), B.Designation, B.StaffType, B.PhotoPath, B.Gender,
           NULL, D.TheDate, NULL, NULL, N'Leave', NULL, 0, 0, N'Office', CONCAT(T.LeaveTypeName, CASE WHEN R.DaySession <> N'Full' THEN CONCAT(N' (', R.DaySession, N')') ELSE N'' END)
    FROM Staff.LeaveRequest R
    INNER JOIN Staff.BasicInfo B ON B.StaffId = R.StaffId
    INNER JOIN Staff.LeaveType T ON T.LeaveTypeId = R.LeaveTypeId
    CROSS APPLY (SELECT DATEADD(DAY, N.n, R.FromDate) AS TheDate FROM (SELECT TOP (DATEDIFF(DAY, R.FromDate, R.ToDate) + 1) ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) - 1 AS n
                 FROM sys.all_objects) N) D
    WHERE R.Status = N'Approved' AND D.TheDate BETWEEN @FromDate AND @ToDate AND (@StaffId IS NULL OR B.StaffId = @StaffId)
      AND NOT EXISTS (SELECT 1 FROM Staff.StaffAttendance X WHERE X.StaffId = R.StaffId AND X.AttendanceDate = D.TheDate)
    ORDER BY 2, 9;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Staff.FetchActiveStaffList', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Staff.FetchActiveStaffList AS SELECT 1'
GO
ALTER PROCEDURE [Staff].[FetchActiveStaffList]
AS
BEGIN
    SET NOCOUNT ON;
    SELECT StaffId, StaffCode, CONCAT_WS(' ', FirstName, LastName) AS StaffName, Designation, StaffType, PhotoPath, Gender, DateOfJoining
    FROM Staff.BasicInfo WHERE IsActive = 1 ORDER BY StaffType, FirstName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchHolidayDays', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchHolidayDays AS SELECT 1'
GO
-- Holidays / exam holidays in a range, one row per date (for all classes, or this class when @ClassSectionAllotmentId is given).
ALTER PROCEDURE [SchoolAcad].[FetchHolidayDays] ( @FromDate DATE, @ToDate DATE, @ClassSectionAllotmentId INT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT DISTINCT D.TheDate AS HolidayDate, E.EventTitle, EC.CategoryName
    FROM SchoolAcad.AcademicCalendarEvent E
    INNER JOIN SchoolAcad.EventCategoryMaster EC ON EC.EventCategoryId = E.EventCategoryId AND EC.IsHoliday = 1
    CROSS APPLY (SELECT DATEADD(DAY, N.n, E.StartDate) AS TheDate FROM (SELECT TOP (DATEDIFF(DAY, E.StartDate, ISNULL(E.EndDate, E.StartDate)) + 1)
                 ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) - 1 AS n FROM sys.all_objects) N) D
    WHERE E.IsActive = 1 AND D.TheDate BETWEEN @FromDate AND @ToDate
      AND (E.IsForAllClasses = 1 OR (@ClassSectionAllotmentId IS NOT NULL AND EXISTS (
            SELECT 1 FROM SchoolAcad.AcademicCalendarEventClass EVC INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassId = EVC.ClassId
            WHERE EVC.EventId = E.EventId AND CSA.ClassSectionAllotmentId = @ClassSectionAllotmentId)))
    ORDER BY D.TheDate;
    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       STAFF PROFILE
============================================================================================================*/
IF OBJECT_ID(N'Staff.FetchStaffProfile', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Staff.FetchStaffProfile AS SELECT 1'
GO
-- EXEC Staff.FetchStaffProfile @StaffId = 1
ALTER PROCEDURE [Staff].[FetchStaffProfile] ( @StaffId INT )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @AcadYearId TINYINT = (SELECT TOP 1 AcadYearId FROM SchoolAcad.AcademicYear WHERE IsActive = 1 ORDER BY FromDate DESC);
    SELECT B.StaffId, B.StaffCode, B.FirstName, B.LastName, CONCAT_WS(' ', B.FirstName, B.LastName) AS StaffName, B.Gender, B.Dob, B.DateOfJoining,
           B.StaffType, B.Designation, B.Department, B.Qualification, B.ExperienceYears, B.MobileNo, B.Email, B.BloodGroup, B.EmergencyContactNo,
           B.Address, B.RelievingDate, B.IsActive, B.PhotoPath,
           P.PermanentAddress, P.City, P.StateName, P.Pincode, P.AlternateMobile, P.PanNo, P.BankName, P.BankAccountName, P.BankAccountNo, P.BankIfsc,
           P.BankBranch, P.LinkedInUrl, P.FacebookUrl, P.InstagramUrl, P.OtherProfileUrl, P.MonthlySalary, P.PayScale, P.ReportingTo,
           U.UserName AS LoginUserName, U.LastLoginDateTime,
           (SELECT TOP 1 L.IpAddress FROM HR.UserLoginLog L WHERE L.UserId = U.UserId ORDER BY L.LoginId DESC) AS LastLoginIp,
           (SELECT COUNT(1) FROM HR.UserLoginLog L WHERE L.UserId = U.UserId AND L.LoginDateTime >= DATEADD(DAY, -30, GETDATE())) AS LoginsLast30Days,
           (SELECT COUNT(DISTINCT T.SubjectId) FROM SchoolAcad.TeacherSubjectAllotment T INNER JOIN SchoolAcad.ClassSectionAllotment C ON C.ClassSectionAllotmentId = T.ClassSectionAllotmentId
             WHERE T.StaffId = B.StaffId AND T.IsActive = 1 AND C.AcadYearId = @AcadYearId) AS SubjectCount,
           (SELECT COUNT(DISTINCT T.ClassSectionAllotmentId) FROM SchoolAcad.TeacherSubjectAllotment T INNER JOIN SchoolAcad.ClassSectionAllotment C ON C.ClassSectionAllotmentId = T.ClassSectionAllotmentId
             WHERE T.StaffId = B.StaffId AND T.IsActive = 1 AND C.AcadYearId = @AcadYearId) AS ClassCount,
           (SELECT COUNT(1) FROM SchoolAcad.ClassTimetable CT INNER JOIN SchoolAcad.ClassSectionAllotment C ON C.ClassSectionAllotmentId = CT.ClassSectionAllotmentId
             WHERE CT.StaffId = B.StaffId AND CT.IsActive = 1 AND C.AcadYearId = @AcadYearId AND (CT.EffectiveTo IS NULL OR CT.EffectiveTo >= CAST(GETDATE() AS DATE))) AS WeeklyPeriods,
           (SELECT ISNULL(SUM(DATEDIFF(MINUTE, PM.StartTime, PM.EndTime)), 0) FROM SchoolAcad.ClassTimetable CT
             INNER JOIN SchoolAcad.ClassSectionAllotment C ON C.ClassSectionAllotmentId = CT.ClassSectionAllotmentId
             INNER JOIN SchoolAcad.PeriodMaster PM ON PM.PeriodId = CT.PeriodId
             WHERE CT.StaffId = B.StaffId AND CT.IsActive = 1 AND C.AcadYearId = @AcadYearId AND (CT.EffectiveTo IS NULL OR CT.EffectiveTo >= CAST(GETDATE() AS DATE))) AS WeeklyMinutes,
           (SELECT COUNT(1) FROM SchoolAcad.ClassSectionAllotment C WHERE C.ClassTeacherStaffId = B.StaffId AND C.AcadYearId = @AcadYearId) AS ClassTeacherOf
    FROM Staff.BasicInfo B
    LEFT JOIN Staff.Profile P ON P.StaffId = B.StaffId
    LEFT JOIN HR.Users U      ON U.StaffId = B.StaffId
    WHERE B.StaffId = @StaffId;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Staff.FetchPreviousEmployment', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Staff.FetchPreviousEmployment AS SELECT 1'
GO
ALTER PROCEDURE [Staff].[FetchPreviousEmployment] ( @StaffId INT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT PreviousEmploymentId, StaffId, InstitutionName, Designation, SubjectsTaught, FromDate, ToDate, ReasonForLeaving
    FROM Staff.PreviousEmployment WHERE StaffId = @StaffId AND IsActive = 1 ORDER BY FromDate DESC;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Staff.FetchStaffDocuments', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Staff.FetchStaffDocuments AS SELECT 1'
GO
ALTER PROCEDURE [Staff].[FetchStaffDocuments] ( @StaffId INT = NULL, @StaffDocumentId INT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT D.StaffDocumentId, D.StaffId, D.DocumentType, D.FileName, D.FilePath, D.ContentType, D.SizeBytes, D.Remarks, U.DisplayName AS UploadedByName, D.CreatedDateTime
    FROM Staff.StaffDocument D LEFT JOIN HR.Users U ON U.UserId = D.CreatedUserId
    WHERE D.IsActive = 1 AND (@StaffId IS NULL OR D.StaffId = @StaffId) AND (@StaffDocumentId IS NULL OR D.StaffDocumentId = @StaffDocumentId)
      AND (@StaffId IS NOT NULL OR @StaffDocumentId IS NOT NULL)
    ORDER BY D.CreatedDateTime DESC;
    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       TEMPLATES
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchLetterTemplate', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchLetterTemplate AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[FetchLetterTemplate] ( @ActiveOnly BIT = 0 )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT LetterTemplateId, TemplateName, LetterType, Subject, Body, Terms, SignatoryName, SignatoryTitle, IsDefault, IsActive, DesignJson, CreatedDateTime, ModifiedDateTime
    FROM SchoolAcad.LetterTemplate WHERE (@ActiveOnly = 0 OR IsActive = 1) ORDER BY IsDefault DESC, TemplateName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchIdCardTemplate', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchIdCardTemplate AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[FetchIdCardTemplate] ( @ActiveOnly BIT = 0 )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT IdCardTemplateId, TemplateName, Orientation, PrimaryColor, AccentColor, TitleText, Fields, ValidityText, SignatureLabel, PrintBack, BackText,
           IsDefault, IsActive, CreatedDateTime, ModifiedDateTime
    FROM SchoolAcad.IdCardTemplate WHERE (@ActiveOnly = 0 OR IsActive = 1) ORDER BY IsDefault DESC, TemplateName;
    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       CLASS LISTS: ID cards, roll numbers, monthly attendance
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchClassStudentCards', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchClassStudentCards AS SELECT 1'
GO
-- EXEC SchoolAcad.FetchClassStudentCards @ClassSectionAllotmentId = 1
ALTER PROCEDURE [SchoolAcad].[FetchClassStudentCards] ( @ClassSectionAllotmentId INT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT S.StudentId, S.AdmissionNo, E.RollNo, CONCAT_WS(' ', S.FirstName, S.MiddleName, S.LastName) AS StudentName, S.FirstName, S.Gender, S.Dob,
           S.AdmissionDate, S.BloodGroup, S.FatherName, S.MotherName, ISNULL(S.FatherMobileNo, ISNULL(S.MotherMobileNo, S.MobileNo)) AS MobileNo,
           S.FatherMobileNo, S.MotherMobileNo,
           S.CommunicationAddress AS Address, S.PhotoPath, S.StudentStatus, S.StudentType, CM.ClassName, SM.SectionName, AY.YearName
    FROM SchoolAcad.StudentClassEnrollment E
    INNER JOIN SchoolAcad.StudAdmnInfo S            ON S.StudentId = E.StudentId
    INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = E.ClassSectionAllotmentId
    INNER JOIN SchoolAcad.ClassMaster CM            ON CM.ClassId = CSA.ClassId
    INNER JOIN SchoolAcad.SectionMaster SM          ON SM.SectionId = CSA.SectionId
    INNER JOIN SchoolAcad.AcademicYear AY           ON AY.AcadYearId = CSA.AcadYearId
    WHERE E.ClassSectionAllotmentId = @ClassSectionAllotmentId AND E.IsCurrent = 1 AND S.StudentStatus = N'Active'
    ORDER BY CASE WHEN E.RollNo IS NULL THEN 1 ELSE 0 END, E.RollNo, S.FirstName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchPromotionStats', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchPromotionStats AS SELECT 1'
GO
/* Promotion results of an academic year, per class-section of that year:
     Eligible = students enrolled there (active, promoted or detained; not those who left)
     Promoted = moved up from it; Failed = demoted / detained from it; Pending = still waiting for a decision. */
ALTER PROCEDURE [SchoolAcad].[FetchPromotionStats] ( @AcadYearId TINYINT )
AS
BEGIN
    SET NOCOUNT ON;
    ;WITH E AS
    (
        SELECT E.ClassSectionAllotmentId, E.StudentId,
               CAST(CASE WHEN EXISTS (SELECT 1 FROM SchoolAcad.StudentStatusHistory H WHERE H.StudentId = E.StudentId AND H.FromClassSectionAllotmentId = E.ClassSectionAllotmentId AND H.ChangeType = N'Promotion') THEN 1 ELSE 0 END AS INT) AS Promoted,
               CAST(CASE WHEN EXISTS (SELECT 1 FROM SchoolAcad.StudentStatusHistory H WHERE H.StudentId = E.StudentId AND H.FromClassSectionAllotmentId = E.ClassSectionAllotmentId AND H.ChangeType = N'Demotion') THEN 1 ELSE 0 END AS INT) AS Failed,
               CAST(CASE WHEN S.StudentStatus <> N'Active' AND NOT EXISTS (SELECT 1 FROM SchoolAcad.StudentStatusHistory H WHERE H.StudentId = E.StudentId AND H.FromClassSectionAllotmentId = E.ClassSectionAllotmentId
                                                                          AND H.ChangeType IN (N'Promotion', N'Demotion')) THEN 1 ELSE 0 END AS INT) AS LeftSchool
        FROM SchoolAcad.StudentClassEnrollment E
        INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = E.StudentId
        WHERE E.AcadYearId = @AcadYearId
    )
    SELECT CSA.ClassSectionAllotmentId, CM.ClassName, SM.SectionName, CONCAT(CM.ClassName, N' - ', SM.SectionName) AS ClassSectionName, CM.DisplayOrder,
           COUNT(E.StudentId) - ISNULL(SUM(E.LeftSchool), 0) AS Eligible,
           ISNULL(SUM(E.Promoted), 0) AS Promoted,
           ISNULL(SUM(E.Failed), 0) AS Failed,
           COUNT(E.StudentId) - ISNULL(SUM(E.LeftSchool), 0) - ISNULL(SUM(E.Promoted), 0) - ISNULL(SUM(E.Failed), 0) AS Pending,
           ISNULL(SUM(E.LeftSchool), 0) AS LeftSchool
    FROM SchoolAcad.ClassSectionAllotment CSA
    INNER JOIN SchoolAcad.ClassMaster CM   ON CM.ClassId = CSA.ClassId
    INNER JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CSA.SectionId
    LEFT  JOIN E ON E.ClassSectionAllotmentId = CSA.ClassSectionAllotmentId
    WHERE CSA.AcadYearId = @AcadYearId
    GROUP BY CSA.ClassSectionAllotmentId, CM.ClassName, SM.SectionName, CM.DisplayOrder
    ORDER BY CM.DisplayOrder, SM.SectionName;
    SET NOCOUNT OFF;
END
GO


/*=========================================================================================================
                                       DELETE A CLASS / SECTION / CLASS-SECTION
  FetchDeleteImpact : what is linked to it. Effect = Block (real academic records: cannot be deleted),
                      Move (students: can be moved to another section first), Remove (set-up rows deleted with it)
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchDeleteImpact', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchDeleteImpact AS SELECT 1'
GO
-- EXEC SchoolAcad.FetchDeleteImpact @EntityType = N'ClassSection', @EntityId = 1
ALTER PROCEDURE [SchoolAcad].[FetchDeleteImpact] ( @EntityType NVARCHAR(30), @EntityId INT )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @C TABLE (Id INT PRIMARY KEY);
    INSERT INTO @C SELECT ClassSectionAllotmentId FROM SchoolAcad.ClassSectionAllotment
    WHERE (@EntityType = N'ClassSection' AND ClassSectionAllotmentId = @EntityId)
       OR (@EntityType = N'Class' AND ClassId = @EntityId) OR (@EntityType = N'Section' AND SectionId = @EntityId);
    DECLARE @ClassId INT = CASE WHEN @EntityType = N'Class' THEN @EntityId END;

    SELECT X.Effect, X.Label, X.Total FROM
    (
        SELECT 1 AS Ord, N'Move' AS Effect, N'Students enrolled' AS Label, (SELECT COUNT(1) FROM SchoolAcad.StudentClassEnrollment WHERE IsCurrent = 1 AND ClassSectionAllotmentId IN (SELECT Id FROM @C)) AS Total
        UNION ALL SELECT 4, N'Block', N'Past-year enrolments', (SELECT COUNT(1) FROM SchoolAcad.StudentClassEnrollment WHERE IsCurrent = 0 AND ClassSectionAllotmentId IN (SELECT Id FROM @C))
        UNION ALL SELECT 2, N'Move', N'Attendance entries', (SELECT COUNT(1) FROM SchoolAcad.StudentAttendance WHERE ClassSectionAllotmentId IN (SELECT Id FROM @C))
        UNION ALL SELECT 3, N'Move', N'Admission / promotion history', (SELECT COUNT(1) FROM SchoolAcad.StudentStatusHistory WHERE FromClassSectionAllotmentId IN (SELECT Id FROM @C) OR ToClassSectionAllotmentId IN (SELECT Id FROM @C))
        UNION ALL SELECT 4, N'Block', N'Marks entered', (SELECT COUNT(1) FROM SchoolAcad.StudentMark M INNER JOIN SchoolAcad.TestSchedule T ON T.TestScheduleId = M.TestScheduleId WHERE T.ClassSectionAllotmentId IN (SELECT Id FROM @C))
        UNION ALL SELECT 5, N'Block', N'Homework given', (SELECT COUNT(1) FROM SchoolAcad.Homework WHERE ClassSectionAllotmentId IN (SELECT Id FROM @C))
        UNION ALL SELECT 6, N'Block', N'Assignments given', (SELECT COUNT(1) FROM SchoolAcad.Assignment WHERE ClassSectionAllotmentId IN (SELECT Id FROM @C))
        UNION ALL SELECT 7, N'Block', N'Transfer certificates', (SELECT COUNT(1) FROM SchoolAcad.TransferCertificate WHERE ClassSectionAllotmentId IN (SELECT Id FROM @C))
        UNION ALL SELECT 8, N'Block', N'Lesson plans', (SELECT COUNT(1) FROM SchoolAcad.LessonPlan WHERE ClassId = @ClassId)
        UNION ALL SELECT 9, N'Block', N'Study materials', (SELECT COUNT(1) FROM SchoolAcad.StudyMaterial WHERE ClassId = @ClassId)
        UNION ALL SELECT 10, N'Block', N'Students'' elective choices', (SELECT COUNT(1) FROM SchoolAcad.StudentElectiveSubjectMapping WHERE ClassId = @ClassId)
        UNION ALL SELECT 11, N'Block', N'Student applications', (SELECT COUNT(1) FROM SchoolAcad.AdmissionApplication WHERE ApplyingClassId = @ClassId)
        UNION ALL SELECT 12, N'Block', N'Students first admitted to this class', (SELECT COUNT(1) FROM SchoolAcad.StudAdmnInfo WHERE AdmissionClassId = @ClassId)
        UNION ALL SELECT 15, N'Block', N'Finalized timetables', (SELECT COUNT(1) FROM SchoolAcad.TimetableFinalize WHERE ClassSectionAllotmentId IN (SELECT Id FROM @C))
        UNION ALL SELECT 13, N'Block', N'Circulars for this class', (SELECT COUNT(1) FROM SchoolAcad.Circular WHERE ClassId = @ClassId)
        UNION ALL SELECT 14, N'Block', N'Events only for this class', (SELECT COUNT(1) FROM SchoolAcad.AcademicCalendarEventClass A WHERE A.ClassId = @ClassId
                         AND NOT EXISTS (SELECT 1 FROM SchoolAcad.AcademicCalendarEventClass B WHERE B.EventId = A.EventId AND B.ClassId <> @ClassId))
        UNION ALL SELECT 20, N'Remove', N'Class-section allotments', CASE WHEN @EntityType = N'ClassSection' THEN 0 ELSE (SELECT COUNT(1) FROM @C) END
        UNION ALL SELECT 21, N'Remove', N'Teacher-subject allotments', (SELECT COUNT(1) FROM SchoolAcad.TeacherSubjectAllotment WHERE ClassSectionAllotmentId IN (SELECT Id FROM @C))
        UNION ALL SELECT 22, N'Remove', N'Timetable periods', (SELECT COUNT(1) FROM SchoolAcad.ClassTimetable WHERE ClassSectionAllotmentId IN (SELECT Id FROM @C))
        UNION ALL SELECT 23, N'Remove', N'Substitutions', (SELECT COUNT(1) FROM SchoolAcad.AlternateTimetable A INNER JOIN SchoolAcad.ClassTimetable T ON T.ClassTimetableId = A.ClassTimetableId WHERE T.ClassSectionAllotmentId IN (SELECT Id FROM @C))
        UNION ALL SELECT 24, N'Remove', N'Test dates without marks', (SELECT COUNT(1) FROM SchoolAcad.TestSchedule T WHERE T.ClassSectionAllotmentId IN (SELECT Id FROM @C) AND NOT EXISTS (SELECT 1 FROM SchoolAcad.StudentMark M WHERE M.TestScheduleId = T.TestScheduleId))
        UNION ALL SELECT 25, N'Remove', N'Announcements for the section', (SELECT COUNT(1) FROM SchoolAcad.Announcement WHERE ClassSectionAllotmentId IN (SELECT Id FROM @C))
        UNION ALL SELECT 26, N'Remove', N'Class-subject allocations', (SELECT COUNT(1) FROM SchoolAcad.ClassSubjectAllotment WHERE ClassId = @ClassId)
        UNION ALL SELECT 28, N'Remove', N'Internal / external mark settings', (SELECT COUNT(1) FROM SchoolAcad.SubjectMarkScheme WHERE ClassId = @ClassId)
        UNION ALL SELECT 27, N'Remove', N'Links to shared events', (SELECT COUNT(1) FROM SchoolAcad.AcademicCalendarEventClass A WHERE A.ClassId = @ClassId
                         AND EXISTS (SELECT 1 FROM SchoolAcad.AcademicCalendarEventClass B WHERE B.EventId = A.EventId AND B.ClassId <> @ClassId))
    ) X
    WHERE X.Total > 0 ORDER BY X.Ord;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchDeletedRecordLog', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchDeletedRecordLog AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[FetchDeletedRecordLog] ( @EntityType NVARCHAR(30) = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT TOP 100 L.DeletedRecordLogId, L.EntityType, L.EntityId, L.EntityName, L.Reason, L.ImpactJson, L.MovedToId, L.DeletedUserId, U.DisplayName AS DeletedByName, L.DeletedDateTime
    FROM SchoolAcad.DeletedRecordLog L LEFT JOIN HR.Users U ON U.UserId = L.DeletedUserId
    WHERE @EntityType IS NULL OR L.EntityType = @EntityType
    ORDER BY L.DeletedRecordLogId DESC;
    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       STUDENT LEAVE
  The class teacher is the one of the student's CURRENT class-section. @ClassTeacherStaffId limits the list to the
  students that staff member is class teacher of.
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchStudentLeaveRequests', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchStudentLeaveRequests AS SELECT 1'
GO
-- EXEC SchoolAcad.FetchStudentLeaveRequests @ClassTeacherStaffId = 1
ALTER PROCEDURE [SchoolAcad].[FetchStudentLeaveRequests] ( @StudentId INT = NULL, @ClassTeacherStaffId INT = NULL, @StudentLeaveRequestId INT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT R.StudentLeaveRequestId, R.StudentId, CONCAT_WS(' ', S.FirstName, S.MiddleName, S.LastName) AS StudentName, S.Gender, S.AdmissionNo, E.RollNo,
           CONCAT(CM.ClassName, N' - ', SM.SectionName) AS ClassSectionName, CSA.ClassTeacherStaffId, CONCAT_WS(' ', B.FirstName, B.LastName) AS ClassTeacherName,
           R.LeaveCategory, R.FromDate, R.ToDate, R.DaySession, R.Reason, R.Status, CONCAT_WS(' ', D.FirstName, D.LastName) AS DecidedByName,
           R.DecidedDateTime, R.DecisionRemarks, R.CreatedDateTime, R.ModifiedDateTime,
           (SELECT X.StudentLeaveDocumentId, X.FileName, X.ContentType, X.SizeBytes FROM SchoolAcad.StudentLeaveDocument X
            WHERE X.StudentLeaveRequestId = R.StudentLeaveRequestId ORDER BY X.StudentLeaveDocumentId FOR JSON PATH) AS DocumentsJson
    FROM SchoolAcad.StudentLeaveRequest R
    INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = R.StudentId
    OUTER APPLY (SELECT TOP 1 X.ClassSectionAllotmentId, X.RollNo FROM SchoolAcad.StudentClassEnrollment X WHERE X.StudentId = R.StudentId AND X.IsCurrent = 1 ORDER BY X.AcadYearId DESC) E
    LEFT JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = E.ClassSectionAllotmentId
    LEFT JOIN SchoolAcad.ClassMaster CM   ON CM.ClassId = CSA.ClassId
    LEFT JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CSA.SectionId
    LEFT JOIN Staff.BasicInfo B ON B.StaffId = CSA.ClassTeacherStaffId
    LEFT JOIN Staff.BasicInfo D ON D.StaffId = R.DecidedStaffId
    WHERE (@StudentId IS NULL OR R.StudentId = @StudentId) AND (@ClassTeacherStaffId IS NULL OR CSA.ClassTeacherStaffId = @ClassTeacherStaffId)
      AND (@StudentLeaveRequestId IS NULL OR R.StudentLeaveRequestId = @StudentLeaveRequestId)
    ORDER BY CASE R.Status WHEN N'Pending' THEN 0 ELSE 1 END, R.FromDate DESC, R.StudentLeaveRequestId DESC;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchStudentClassTeacher', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchStudentClassTeacher AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[FetchStudentClassTeacher] ( @StudentId INT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT TOP 1 CONCAT(CM.ClassName, N' - ', SM.SectionName) AS ClassSectionName, CSA.ClassTeacherStaffId, CONCAT_WS(' ', B.FirstName, B.LastName) AS ClassTeacherName
    FROM SchoolAcad.StudentClassEnrollment E
    INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = E.ClassSectionAllotmentId
    INNER JOIN SchoolAcad.ClassMaster CM   ON CM.ClassId = CSA.ClassId
    INNER JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CSA.SectionId
    LEFT  JOIN Staff.BasicInfo B ON B.StaffId = CSA.ClassTeacherStaffId AND B.IsActive = 1
    WHERE E.StudentId = @StudentId AND E.IsCurrent = 1 ORDER BY E.AcadYearId DESC;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchStudentLeaveDocument', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchStudentLeaveDocument AS SELECT 1'
GO
-- One document with the ids needed to decide who may open it.
ALTER PROCEDURE [SchoolAcad].[FetchStudentLeaveDocument] ( @StudentLeaveDocumentId INT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT X.StudentLeaveDocumentId, X.FileName, X.FilePath, X.ContentType, R.StudentId, CSA.ClassTeacherStaffId
    FROM SchoolAcad.StudentLeaveDocument X
    INNER JOIN SchoolAcad.StudentLeaveRequest R ON R.StudentLeaveRequestId = X.StudentLeaveRequestId
    OUTER APPLY (SELECT TOP 1 E.ClassSectionAllotmentId FROM SchoolAcad.StudentClassEnrollment E WHERE E.StudentId = R.StudentId AND E.IsCurrent = 1 ORDER BY E.AcadYearId DESC) E
    LEFT JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = E.ClassSectionAllotmentId
    WHERE X.StudentLeaveDocumentId = @StudentLeaveDocumentId;
    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       INTERNAL / EXTERNAL MARKS, MARK ENTRY READINESS, CLASS TEACHERS
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.FetchSubjectMarkScheme', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchSubjectMarkScheme AS SELECT 1'
GO
-- Every subject with its own split, the all-classes split it would otherwise use, and the papers of the year.
ALTER PROCEDURE [SchoolAcad].[FetchSubjectMarkScheme] ( @AcadYearId TINYINT, @ClassId INT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT S.SubjectId, S.SubjectName, S.SubjectCode, O.InternalMax, O.ExternalMax, G.InternalMax AS GeneralInternal, G.ExternalMax AS GeneralExternal,
           CAST(CASE WHEN @ClassId IS NULL OR EXISTS (SELECT 1 FROM SchoolAcad.ClassSubjectAllotment CS LEFT JOIN SchoolAcad.ElectiveGroupSubject EG ON EG.ElectiveGroupId = CS.ElectiveGroupId AND EG.IsActive = 1
                WHERE CS.AcadYearId = @AcadYearId AND CS.ClassId = @ClassId AND CS.IsActive = 1 AND (CS.SubjectId = S.SubjectId OR EG.SubjectId = S.SubjectId)) THEN 1 ELSE 0 END AS BIT) AS InClass,
           O.ModifiedDateTime, ISNULL(O.ModifiedDateTime, O.CreatedDateTime) AS ChangedOn, U.DisplayName AS ChangedByName, P.Papers, P.SplitPapers, P.LockedPapers
    FROM SchoolAcad.SubjectMaster S
    LEFT JOIN SchoolAcad.SubjectMarkScheme O ON O.AcadYearId = @AcadYearId AND O.SubjectId = S.SubjectId AND ISNULL(O.ClassId, 0) = ISNULL(@ClassId, 0)
    LEFT JOIN SchoolAcad.SubjectMarkScheme G ON @ClassId IS NOT NULL AND G.AcadYearId = @AcadYearId AND G.SubjectId = S.SubjectId AND G.ClassId IS NULL
    LEFT JOIN HR.Users U ON U.UserId = ISNULL(O.ModifiedUserId, O.CreatedUserId)
    OUTER APPLY (SELECT COUNT(1) AS Papers, SUM(CASE WHEN TS.InternalMax IS NOT NULL THEN 1 ELSE 0 END) AS SplitPapers,
                        SUM(CASE WHEN MK.Id IS NOT NULL THEN 1 ELSE 0 END) AS LockedPapers
                 FROM SchoolAcad.TestSchedule TS INNER JOIN SchoolAcad.ClassSectionAllotment C ON C.ClassSectionAllotmentId = TS.ClassSectionAllotmentId OUTER APPLY (SELECT TOP 1 M.StudentMarkId AS Id FROM SchoolAcad.StudentMark M WHERE M.TestScheduleId = TS.TestScheduleId) MK
                 WHERE TS.SubjectId = S.SubjectId AND TS.IsActive = 1 AND TS.IsRetest = 0 AND C.AcadYearId = @AcadYearId AND (@ClassId IS NULL OR C.ClassId = @ClassId)) P
    WHERE S.IsActive = 1 OR O.SubjectMarkSchemeId IS NOT NULL
    ORDER BY S.DisplayOrder, S.SubjectName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchMarkReadiness', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchMarkReadiness AS SELECT 1'
GO
-- Each teacher-subject allotment of the current year and where its test papers stand (why a subject is not in Mark Entry).
ALTER PROCEDURE [SchoolAcad].[FetchMarkReadiness] ( @StaffId INT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Today DATE = CAST(GETDATE() AS DATE);
    SELECT A.TeacherSubjectAllotmentId, A.ClassSectionAllotmentId, CONCAT(CM.ClassName, N' - ', SM.SectionName) AS ClassSectionName, A.SubjectId, S.SubjectName,
           CONCAT_WS(' ', B.FirstName, B.LastName) AS TeacherName, COUNT(TS.TestScheduleId) AS Papers,
           ISNULL(SUM(CASE WHEN TS.MarkStatus = N'Open' AND TS.TestDate <= @Today THEN 1 ELSE 0 END), 0) AS OpenNow,
           ISNULL(SUM(CASE WHEN TS.MarkStatus = N'Open' AND TS.TestDate > @Today THEN 1 ELSE 0 END), 0) AS Upcoming,
           MIN(CASE WHEN TS.MarkStatus = N'Open' AND TS.TestDate > @Today THEN TS.TestDate END) AS NextDate,
           ISNULL(SUM(CASE WHEN TS.MarkStatus = N'Submitted' THEN 1 ELSE 0 END), 0) AS Submitted,
           ISNULL(SUM(CASE WHEN TS.MarkStatus = N'Verified' THEN 1 ELSE 0 END), 0) AS Verified
    FROM SchoolAcad.TeacherSubjectAllotment A
    INNER JOIN SchoolAcad.ClassSectionAllotment C ON C.ClassSectionAllotmentId = A.ClassSectionAllotmentId AND C.IsActive = 1
    INNER JOIN SchoolAcad.AcademicYear Y ON Y.AcadYearId = C.AcadYearId AND Y.IsActive = 1
    INNER JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = C.ClassId
    INNER JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = C.SectionId
    INNER JOIN SchoolAcad.SubjectMaster S ON S.SubjectId = A.SubjectId
    INNER JOIN Staff.BasicInfo B ON B.StaffId = A.StaffId
    LEFT  JOIN SchoolAcad.TestSchedule TS ON TS.ClassSectionAllotmentId = A.ClassSectionAllotmentId AND TS.SubjectId = A.SubjectId AND TS.IsActive = 1
    WHERE A.IsActive = 1 AND (@StaffId IS NULL OR A.StaffId = @StaffId)
    GROUP BY A.TeacherSubjectAllotmentId, A.ClassSectionAllotmentId, CM.ClassName, SM.SectionName, CM.DisplayOrder, A.SubjectId, S.SubjectName, B.FirstName, B.LastName
    ORDER BY CM.DisplayOrder, SM.SectionName, S.SubjectName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchClassTeachers', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchClassTeachers AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[FetchClassTeachers] ( @AcadYearId TINYINT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT C.ClassSectionAllotmentId, C.ClassId, CM.ClassName, SM.SectionName, CONCAT(CM.ClassName, N' - ', SM.SectionName) AS ClassSectionName, C.ClassTeacherStaffId,
           CONCAT_WS(' ', B.FirstName, B.LastName) AS ClassTeacherName, B.IsActive AS TeacherIsActive,
           (SELECT COUNT(1) FROM SchoolAcad.StudentClassEnrollment E WHERE E.ClassSectionAllotmentId = C.ClassSectionAllotmentId AND E.IsCurrent = 1) AS Strength
    FROM SchoolAcad.ClassSectionAllotment C
    INNER JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = C.ClassId
    INNER JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = C.SectionId
    LEFT  JOIN Staff.BasicInfo B ON B.StaffId = C.ClassTeacherStaffId
    WHERE C.AcadYearId = @AcadYearId AND C.IsActive = 1
    ORDER BY CM.DisplayOrder, SM.SectionName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchClassTeacherHistory', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchClassTeacherHistory AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[FetchClassTeacherHistory] ( @AcadYearId TINYINT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT TOP 200 H.ClassTeacherHistoryId, CONCAT(CM.ClassName, N' - ', SM.SectionName) AS ClassSectionName, CONCAT_WS(' ', O.FirstName, O.LastName) AS OldName,
           CONCAT_WS(' ', N.FirstName, N.LastName) AS NewName, U.DisplayName AS ChangedByName, H.ChangedDateTime
    FROM SchoolAcad.ClassTeacherHistory H
    INNER JOIN SchoolAcad.ClassSectionAllotment C ON C.ClassSectionAllotmentId = H.ClassSectionAllotmentId AND C.AcadYearId = @AcadYearId
    INNER JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = C.ClassId
    INNER JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = C.SectionId
    LEFT JOIN Staff.BasicInfo O ON O.StaffId = H.OldStaffId LEFT JOIN Staff.BasicInfo N ON N.StaffId = H.NewStaffId
    LEFT JOIN HR.Users U ON U.UserId = H.ChangedUserId
    ORDER BY H.ClassTeacherHistoryId DESC;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchStudentPick', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchStudentPick AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[FetchStudentPick] ( @Q NVARCHAR(100) )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT TOP 20 S.StudentId, S.AdmissionNo, CONCAT_WS(' ', S.FirstName, S.MiddleName, S.LastName) AS StudentName, E.RollNo, E.AcadYearId, CONCAT(CM.ClassName, N' - ', SM.SectionName) AS ClassSectionName, S.Gender, S.PhotoPath
    FROM SchoolAcad.StudAdmnInfo S INNER JOIN SchoolAcad.StudentClassEnrollment E ON E.StudentId = S.StudentId AND E.IsCurrent = 1 INNER JOIN SchoolAcad.ClassSectionAllotment C ON C.ClassSectionAllotmentId = E.ClassSectionAllotmentId
    INNER JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = C.ClassId INNER JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = C.SectionId
    WHERE S.StudentStatus = N'Active' AND (CHARINDEX(@Q, CONCAT_WS(' ', S.FirstName, S.MiddleName, S.LastName)) > 0 OR CHARINDEX(@Q, S.AdmissionNo) > 0 OR CHARINDEX(@Q, CONCAT(CM.ClassName, N' - ', SM.SectionName)) > 0)
    ORDER BY S.FirstName, S.StudentId;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchCertificateIssue', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchCertificateIssue AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[FetchCertificateIssue] AS
BEGIN
    SET NOCOUNT ON;
    SELECT TOP 1000 C.CertificateIssueId, C.CertificateNo, C.CertificateType, C.StudentId, C.StudentName, C.ParentName, C.ClassName, C.YearName, C.AdmissionNo, C.Dob, C.Gender, C.Purpose, C.Conduct, C.IssueDate, C.IsActive, C.CancelReason, U.DisplayName AS IssuedByName
    FROM SchoolAcad.CertificateIssue C LEFT JOIN HR.Users U ON U.UserId = C.CreatedUserId ORDER BY C.CertificateIssueId DESC;
    SET NOCOUNT OFF;
END
GO
