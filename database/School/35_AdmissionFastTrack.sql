/*=========================================================================================================
  Admission fast-track (phase 3A, approved 2026-12-04, claude.ai artifact "Admission and Billing Review").
    - Bulk Admit: many pending applications in one go. Each student is admitted by the existing
      SchoolAcad.MergeStudentAdmission (all its checks stay), one at a time, so one bad row never stops the rest.
      Sections are filled evenly (or one after another), roll numbers are the next free number, a student login
      with a one-time password (changed at first sign-in) and the fee demand of the class are made on the way.
    - Quick Admission: a walk-in's application and admission in one step (existing application procedure + the above).
    - Admission checklist: what each newly admitted student still needs (documents, photo, previous school,
      bed, bus, first fee, admission slip, ID card), and the printed marks.
  Nothing existing is changed: only new tables and procedures.
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

/*--------------------------------------------------------------------------------------------------- tables */
-- One row: what Bulk Admit / Quick Admission do on their own (each can be switched off).
IF OBJECT_ID(N'SchoolAcad.AdmissionSetting', N'U') IS NULL
    CREATE TABLE SchoolAcad.AdmissionSetting
    (
        SettingId        TINYINT        NOT NULL CONSTRAINT DF__AdmissionSetting__Id DEFAULT 1,
        SectionMode      NVARCHAR(10)   NOT NULL CONSTRAINT DF__AdmissionSetting__Mode DEFAULT N'Even',   -- Even / Fill
        AutoRollNo       BIT            NOT NULL CONSTRAINT DF__AdmissionSetting__Roll DEFAULT 1,
        AutoLogin        BIT            NOT NULL CONSTRAINT DF__AdmissionSetting__Login DEFAULT 1,
        AutoFeeDemand    BIT            NOT NULL CONSTRAINT DF__AdmissionSetting__Fee DEFAULT 1,
        ModifiedUserId   SMALLINT       NULL,
        ModifiedDateTime DATETIME       NULL,
        CONSTRAINT PK__AdmissionSetting PRIMARY KEY (SettingId),
        CONSTRAINT CK__AdmissionSetting__One CHECK (SettingId = 1),
        CONSTRAINT CK__AdmissionSetting__Mode CHECK (SectionMode IN (N'Even', N'Fill'))
    );
GO
IF NOT EXISTS (SELECT 1 FROM SchoolAcad.AdmissionSetting) INSERT INTO SchoolAcad.AdmissionSetting (SettingId) VALUES (1);
GO
-- Follow-up of a student admitted through Bulk Admit / Quick Admission: the batch, the bus stop asked for, and
-- when the admission slip and the ID card were printed.
IF OBJECT_ID(N'SchoolAcad.AdmissionFollowUp', N'U') IS NULL
    CREATE TABLE SchoolAcad.AdmissionFollowUp
    (
        StudentId        INT            NOT NULL,
        BatchNo          NVARCHAR(30)   NULL,
        NeedsTransport   BIT            NOT NULL DEFAULT 0,
        TransportStopId  INT            NULL,
        SlipPrintedOn    DATETIME       NULL,
        IdCardPrintedOn  DATETIME       NULL,
        CreatedUserId    SMALLINT       NOT NULL,
        CreatedDateTime  DATETIME       NOT NULL DEFAULT GETDATE(),
        LoginId          BIGINT         NOT NULL DEFAULT 0,
        CONSTRAINT PK__AdmissionFollowUp PRIMARY KEY (StudentId),
        CONSTRAINT FK__AdmissionFollowUp__Student FOREIGN KEY (StudentId) REFERENCES SchoolAcad.StudAdmnInfo(StudentId),
        CONSTRAINT FK__AdmissionFollowUp__Stop FOREIGN KEY (TransportStopId) REFERENCES Transport.Stop(StopId)
    );
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX__AdmissionFollowUp__Batch')
    CREATE INDEX IX__AdmissionFollowUp__Batch ON SchoolAcad.AdmissionFollowUp (BatchNo);
GO

/*================================================================================================== settings */
IF OBJECT_ID(N'SchoolAcad.FetchAdmissionSetting', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchAdmissionSetting AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[FetchAdmissionSetting]
AS
BEGIN
    SET NOCOUNT ON;
    SELECT SectionMode, AutoRollNo, AutoLogin, AutoFeeDemand,
           (SELECT TOP 1 YearName FROM Fees.FinancialYear WHERE IsCurrent = 1) AS FeeYearName,
           CAST(CASE WHEN EXISTS (SELECT 1 FROM Fees.FeeStructure F INNER JOIN Fees.FinancialYear Y ON Y.FinYearId = F.FinYearId AND Y.IsCurrent = 1) THEN 1 ELSE 0 END AS BIT) AS HasFeeStructure
    FROM SchoolAcad.AdmissionSetting WHERE SettingId = 1;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.MergeAdmissionSetting', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeAdmissionSetting AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[MergeAdmissionSetting]
(
      @SectionMode NVARCHAR(10), @AutoRollNo BIT, @AutoLogin BIT, @AutoFeeDemand BIT
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    IF @SectionMode NOT IN (N'Even', N'Fill') BEGIN SET @Result = N'Choose how sections are filled.'; RETURN 1; END
    UPDATE SchoolAcad.AdmissionSetting SET SectionMode = @SectionMode, AutoRollNo = ISNULL(@AutoRollNo, 1), AutoLogin = ISNULL(@AutoLogin, 1),
           AutoFeeDemand = ISNULL(@AutoFeeDemand, 1), ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE()
    WHERE SettingId = 1;
    SET @Result = N'Admission settings saved.';
    RETURN 0;
END
GO

/*======================================================================================= seats for bulk admit */
IF OBJECT_ID(N'SchoolAcad.FetchAdmissionSeats', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchAdmissionSeats AS SELECT 1'
GO
-- The sections of every class and year that has pending applications (or of one class / year), with strength,
-- free seats and the next roll number, so Bulk Admit can show where the students will go.
ALTER PROCEDURE [SchoolAcad].[FetchAdmissionSeats] ( @AcadYearId TINYINT = NULL, @ClassId INT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT CSA.ClassSectionAllotmentId, CSA.AcadYearId, AY.YearName, CSA.ClassId, CM.ClassName, CM.DisplayOrder AS ClassOrder, SM.SectionName,
           CONCAT(CM.ClassName, N' - ', SM.SectionName) AS ClassSectionName, CSA.MaxStrength,
           (SELECT COUNT(1) FROM SchoolAcad.StudentClassEnrollment E INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = E.StudentId AND S.StudentStatus = N'Active'
             WHERE E.ClassSectionAllotmentId = CSA.ClassSectionAllotmentId AND E.IsCurrent = 1) AS Strength,
           ISNULL((SELECT MAX(E.RollNo) FROM SchoolAcad.StudentClassEnrollment E WHERE E.ClassSectionAllotmentId = CSA.ClassSectionAllotmentId AND E.IsCurrent = 1), 0) + 1 AS NextRollNo,
           (SELECT COUNT(1) FROM SchoolAcad.AdmissionApplication A WHERE A.ApplicationStatus = N'Pending' AND A.IsActive = 1
             AND A.ApplyingClassId = CSA.ClassId AND A.AcadYearId = CSA.AcadYearId) AS PendingInClass
    FROM SchoolAcad.ClassSectionAllotment CSA
    INNER JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = CSA.ClassId
    INNER JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CSA.SectionId
    INNER JOIN SchoolAcad.AcademicYear AY ON AY.AcadYearId = CSA.AcadYearId
    WHERE CSA.IsActive = 1
      AND (@AcadYearId IS NULL OR CSA.AcadYearId = @AcadYearId)
      AND (@ClassId IS NULL OR CSA.ClassId = @ClassId)
      AND (@ClassId IS NOT NULL OR EXISTS (SELECT 1 FROM SchoolAcad.AdmissionApplication A WHERE A.ApplicationStatus = N'Pending' AND A.IsActive = 1
                                            AND A.ApplyingClassId = CSA.ClassId AND A.AcadYearId = CSA.AcadYearId))
    ORDER BY CM.DisplayOrder, SM.SectionName;
    SET NOCOUNT OFF;
END
GO

/*============================================================================== fee demand for new students */
IF OBJECT_ID(N'Fees.MergeNewStudentDemand', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.MergeNewStudentDemand AS SELECT 1'
GO
-- Raises the fee lines of the class fee structure for just these students (the financial year their admission
-- date falls in), the same way Fee Demands does for a class. Lines that already exist are left alone.
-- Returns one row per student: how many lines were raised and, when none, why.
ALTER PROCEDURE [Fees].[MergeNewStudentDemand]
(
      @StudentIdsJson NVARCHAR(MAX), @CreatedUserId SMALLINT, @LoginId BIGINT = 0
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @S TABLE (StudentId INT PRIMARY KEY);
    IF ISJSON(@StudentIdsJson) = 1 INSERT INTO @S SELECT DISTINCT TRY_CAST(value AS INT) FROM OPENJSON(@StudentIdsJson) WHERE TRY_CAST(value AS INT) IS NOT NULL;

    DECLARE @W TABLE (StudentId INT PRIMARY KEY, FinYearId SMALLINT, YearFrom DATE, YearTo DATE, ClassId INT, Csa INT, AdmissionDate DATE, Note NVARCHAR(200));
    INSERT INTO @W (StudentId, FinYearId, YearFrom, YearTo, ClassId, Csa, AdmissionDate, Note)
    SELECT S.StudentId, Y.FinYearId, Y.FromDate, Y.ToDate, CS.ClassId, E.ClassSectionAllotmentId, ST.AdmissionDate,
           CASE WHEN Y.FinYearId IS NULL THEN N'No open financial year covers the admission date.'
                WHEN NOT EXISTS (SELECT 1 FROM Fees.FeeStructure F WHERE F.FinYearId = Y.FinYearId AND F.ClassId = CS.ClassId) THEN N'The class has no fee structure for the year.' END
    FROM @S S
    INNER JOIN SchoolAcad.StudAdmnInfo ST ON ST.StudentId = S.StudentId AND ST.StudentStatus = N'Active'
    INNER JOIN SchoolAcad.StudentClassEnrollment E ON E.StudentId = S.StudentId AND E.IsCurrent = 1
    INNER JOIN SchoolAcad.ClassSectionAllotment CS ON CS.ClassSectionAllotmentId = E.ClassSectionAllotmentId
    OUTER APPLY (SELECT TOP 1 FY.FinYearId, FY.FromDate, FY.ToDate FROM Fees.FinancialYear FY
                 WHERE FY.IsClosed = 0 AND ST.AdmissionDate BETWEEN FY.FromDate AND FY.ToDate) Y;

    DECLARE @Out TABLE (StudentId INT, Lines INT);
    SET XACT_ABORT ON;
    BEGIN TRAN;
    DECLARE @Rc INT; EXEC @Rc = sp_getapplock @Resource = N'fees-demand', @LockMode = N'Exclusive', @LockTimeout = 30000;
    INSERT INTO Fees.FeeDemand (StudentId, FinYearId, FeeSubHeadId, ClassId, ClassSectionAllotmentId, DueDate, Amount, Source, CreatedUserId, LoginId)
    OUTPUT inserted.StudentId, 1 INTO @Out
    SELECT W.StudentId, W.FinYearId, F.FeeSubHeadId, W.ClassId, W.Csa,
           CASE WHEN F.DueDate IS NOT NULL THEN F.DueDate ELSE W.AdmissionDate END, F.Amount, N'Generated', @CreatedUserId, @LoginId
    FROM @W W
    INNER JOIN Fees.FeeStructure F ON F.FinYearId = W.FinYearId AND F.ClassId = W.ClassId
    WHERE W.Note IS NULL
      AND (F.ForNewOnly = 0 OR W.AdmissionDate BETWEEN W.YearFrom AND W.YearTo)
      AND NOT EXISTS (SELECT 1 FROM Fees.FeeDemand D WHERE D.StudentId = W.StudentId AND D.FinYearId = W.FinYearId AND D.FeeSubHeadId = F.FeeSubHeadId AND D.Status = N'Active');
    COMMIT;

    SELECT S.StudentId, ISNULL(O.Lines, 0) AS FeeLines,
           CASE WHEN W.StudentId IS NULL THEN N'Student is not active in a class.' ELSE W.Note END AS FeeNote
    FROM @S S
    LEFT JOIN @W W ON W.StudentId = S.StudentId
    OUTER APPLY (SELECT SUM(Lines) AS Lines FROM @Out O WHERE O.StudentId = S.StudentId) O;
    SET NOCOUNT OFF;
END
GO

/*================================================================================================ bulk admit */
IF OBJECT_ID(N'SchoolAcad.MergeAdmissionBulk', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeAdmissionBulk AS SELECT 1'
GO
-- Admits many applications. @RowsJson = [{ "ApplicationId":12, "ClassSectionAllotmentId":null, "StudentType":"Day Scholar",
--   "RollNo":null, "PasswordHash":"...", "NeedsTransport":false, "TransportStopId":null }]
-- A row without a section gets one by @SectionMode: Even = the section with the fewest students that still has
-- room; Fill = the first section (by name) that still has room. Rows are done class by class in name order, so
-- with @AutoRollNo the roll numbers follow the names. A row with a PasswordHash gets a student login (username =
-- admission number) that must change its password at the first sign-in.
-- Returns one row per application: admitted or not, with the reason; then the fee lines raised.
ALTER PROCEDURE [SchoolAcad].[MergeAdmissionBulk]
(
      @RowsJson         NVARCHAR(MAX)
    , @AdmissionDate    DATE = NULL
    , @SectionMode      NVARCHAR(10) = N'Even'
    , @AutoRollNo       BIT = 1
    , @AutoFeeDemand    BIT = 1
    , @BatchNo          NVARCHAR(30) = NULL
    , @CreatedUserId    SMALLINT
    , @LoginId          BIGINT = 0
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @AdmissionDate = ISNULL(@AdmissionDate, CAST(GETDATE() AS DATE));
    SET @BatchNo = ISNULL(NULLIF(LTRIM(RTRIM(@BatchNo)), N''), CONCAT(N'B', FORMAT(GETDATE(), N'yyyyMMdd-HHmmss')));

    DECLARE @R TABLE (Seq INT IDENTITY(1,1), ApplicationId INT, Csa INT, StudentType NVARCHAR(12), RollNo SMALLINT, PasswordHash NVARCHAR(200),
                      NeedsTransport BIT, StopId INT, ClassOrder INT, StudentName NVARCHAR(320));
    IF ISJSON(@RowsJson) = 1
        INSERT INTO @R (ApplicationId, Csa, StudentType, RollNo, PasswordHash, NeedsTransport, StopId, ClassOrder, StudentName)
        SELECT J.ApplicationId, NULLIF(J.Csa, 0), J.StudentType, NULLIF(J.RollNo, 0), NULLIF(J.PasswordHash, N''), ISNULL(J.NeedsTransport, 0), NULLIF(J.StopId, 0),
               ISNULL(CM.DisplayOrder, 9999), ISNULL(CONCAT_WS(N' ', A.FirstName, A.MiddleName, A.LastName), N'')
        FROM OPENJSON(@RowsJson) WITH (ApplicationId INT '$.ApplicationId', Csa INT '$.ClassSectionAllotmentId', StudentType NVARCHAR(12) '$.StudentType',
                                       RollNo SMALLINT '$.RollNo', PasswordHash NVARCHAR(200) '$.PasswordHash', NeedsTransport BIT '$.NeedsTransport', StopId INT '$.TransportStopId') J
        LEFT JOIN SchoolAcad.AdmissionApplication A ON A.ApplicationId = J.ApplicationId
        LEFT JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = A.ApplyingClassId
        WHERE J.ApplicationId IS NOT NULL
        ORDER BY ISNULL(CM.DisplayOrder, 9999), ISNULL(CONCAT_WS(N' ', A.FirstName, A.MiddleName, A.LastName), N'');

    DECLARE @Out TABLE (ApplicationId INT, ApplicationNo NVARCHAR(30), StudentName NVARCHAR(320), StudentId INT, AdmissionNo NVARCHAR(30),
                        ClassSectionAllotmentId INT, ClassSectionName NVARCHAR(120), RollNo SMALLINT, StudentType NVARCHAR(12), HasLogin BIT, Ok BIT, Message NVARCHAR(350));

    IF @AdmissionDate > CAST(GETDATE() AS DATE)
    BEGIN
        SELECT R.ApplicationId, NULL AS ApplicationNo, R.StudentName, NULL AS StudentId, NULL AS AdmissionNo, NULL AS ClassSectionAllotmentId, NULL AS ClassSectionName,
               NULL AS RollNo, R.StudentType, CAST(0 AS BIT) AS HasLogin, CAST(0 AS BIT) AS Ok, N'The admission date cannot be in the future.' AS Message,
               0 AS FeeLines, CAST(NULL AS NVARCHAR(200)) AS FeeNote, @BatchNo AS BatchNo
        FROM @R R ORDER BY R.Seq;
        RETURN 1;
    END

    DECLARE @Seq INT = 1, @Max INT = (SELECT ISNULL(MAX(Seq), 0) FROM @R);
    DECLARE @App INT, @Csa INT, @Type NVARCHAR(12), @Roll SMALLINT, @Hash NVARCHAR(200), @Needs BIT, @Stop INT, @Name NVARCHAR(320);
    DECLARE @ClassId INT, @YearId TINYINT, @Status NVARCHAR(20), @Dob DATE, @AppNo NVARCHAR(30);
    DECLARE @No NVARCHAR(30), @Msg NVARCHAR(350), @Rc INT, @StudentId INT;

    WHILE @Seq <= @Max
    BEGIN
        SELECT @App = ApplicationId, @Csa = Csa, @Type = CASE WHEN StudentType = N'Hosteller' THEN N'Hosteller' ELSE N'Day Scholar' END,
               @Roll = RollNo, @Hash = PasswordHash, @Needs = NeedsTransport, @Stop = StopId, @Name = StudentName
        FROM @R WHERE Seq = @Seq;
        SELECT @ClassId = NULL, @YearId = NULL, @Status = NULL, @Dob = NULL, @AppNo = NULL, @No = NULL, @Msg = NULL, @StudentId = NULL;
        SELECT @ClassId = ApplyingClassId, @YearId = AcadYearId, @Status = ApplicationStatus, @Dob = Dob, @AppNo = ApplicationNo
        FROM SchoolAcad.AdmissionApplication WHERE ApplicationId = @App AND IsActive = 1;

        IF @Status IS NULL SET @Msg = N'Application not found.';
        ELSE IF @Status <> N'Pending' SET @Msg = CONCAT(N'Application is already ', LOWER(@Status), N'.');
        ELSE IF @AdmissionDate <= @Dob SET @Msg = N'The admission date must be after the date of birth.';
        ELSE IF @Stop IS NOT NULL AND NOT EXISTS (SELECT 1 FROM Transport.Stop WHERE StopId = @Stop AND IsActive = 1) SET @Msg = N'The bus stop is not active.';

        -- when another desk takes the seat or the roll number we picked in the same moment, pick again
        DECLARE @PickCsa BIT, @PickRoll BIT, @Try INT;
        SELECT @PickCsa = CASE WHEN @Csa IS NULL THEN 1 ELSE 0 END, @PickRoll = CASE WHEN @Roll IS NULL AND ISNULL(@AutoRollNo, 1) = 1 THEN 1 ELSE 0 END, @Try = 1;
        PickAgain:
        IF @Msg IS NULL AND @Csa IS NULL
        BEGIN
            -- pick a section of the class and year applied for that still has room
            SELECT TOP 1 @Csa = CSA.ClassSectionAllotmentId
            FROM SchoolAcad.ClassSectionAllotment CSA
            INNER JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CSA.SectionId
            OUTER APPLY (SELECT COUNT(1) AS N FROM SchoolAcad.StudentClassEnrollment E INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = E.StudentId AND S.StudentStatus = N'Active'
                         WHERE E.ClassSectionAllotmentId = CSA.ClassSectionAllotmentId AND E.IsCurrent = 1) C
            WHERE CSA.ClassId = @ClassId AND CSA.AcadYearId = @YearId AND CSA.IsActive = 1 AND (CSA.MaxStrength IS NULL OR C.N < CSA.MaxStrength)
            ORDER BY CASE WHEN @SectionMode = N'Fill' THEN 0 ELSE C.N END, SM.SectionName;
            IF @Csa IS NULL
                SET @Msg = CASE WHEN EXISTS (SELECT 1 FROM SchoolAcad.ClassSectionAllotment WHERE ClassId = @ClassId AND AcadYearId = @YearId AND IsActive = 1)
                                THEN N'Every section of the class is full.' ELSE N'No section is allotted for this class and year.' END;
        END

        IF @Msg IS NULL AND @Roll IS NULL AND ISNULL(@AutoRollNo, 1) = 1
            SET @Roll = ISNULL((SELECT MAX(RollNo) FROM SchoolAcad.StudentClassEnrollment WHERE ClassSectionAllotmentId = @Csa AND IsCurrent = 1), 0) + 1;

        IF @Msg IS NULL
        BEGIN
            SET @Rc = 1;
            DECLARE @MakeLogin BIT = CASE WHEN @Hash IS NULL THEN 0 ELSE 1 END;
            BEGIN TRY
                EXEC @Rc = SchoolAcad.MergeStudentAdmission
                      @ApplicationId = @App, @ClassSectionAllotmentId = @Csa, @AdmissionDate = @AdmissionDate, @RollNo = @Roll,
                      @CreateLogin = @MakeLogin, @PasswordHash = @Hash, @StudentType = @Type,
                      @CreatedUserId = @CreatedUserId, @LoginId = @LoginId, @AdmissionNo = @No OUTPUT, @Result = @Msg OUTPUT;
            END TRY
            BEGIN CATCH
                IF @@TRANCOUNT > 0 ROLLBACK;
                SELECT @Rc = 1, @Msg = ERROR_MESSAGE(), @No = NULL;
            END CATCH
            IF @Rc = 0 AND @No IS NOT NULL
            BEGIN
                SET @StudentId = (SELECT StudentId FROM SchoolAcad.StudAdmnInfo WHERE AdmissionNo = @No);
                -- the one-time password must be changed at the first sign-in
                IF @Hash IS NOT NULL UPDATE HR.Users SET MustChangePassword = 1 WHERE StudentId = @StudentId;
                INSERT INTO SchoolAcad.AdmissionFollowUp (StudentId, BatchNo, NeedsTransport, TransportStopId, CreatedUserId, LoginId)
                VALUES (@StudentId, @BatchNo, CASE WHEN @Stop IS NOT NULL THEN 1 ELSE ISNULL(@Needs, 0) END, @Stop, @CreatedUserId, @LoginId);
                SET @Msg = N'Admitted.';
            END
            ELSE
            BEGIN
                SET @No = NULL;
                IF @Try < 25 AND ((@PickRoll = 1 AND @Msg LIKE N'Roll number % is already used%') OR (@PickCsa = 1 AND @Msg LIKE N'Section is full%'))
                BEGIN
                    SELECT @Try += 1, @Msg = NULL, @Csa = CASE WHEN @PickCsa = 1 THEN NULL ELSE @Csa END, @Roll = CASE WHEN @PickRoll = 1 THEN NULL ELSE @Roll END;
                    GOTO PickAgain;
                END
            END
        END

        INSERT INTO @Out (ApplicationId, ApplicationNo, StudentName, StudentId, AdmissionNo, ClassSectionAllotmentId, ClassSectionName, RollNo, StudentType, HasLogin, Ok, Message)
        SELECT @App, @AppNo, @Name, @StudentId, @No, CASE WHEN @No IS NOT NULL THEN @Csa END,
               CASE WHEN @No IS NOT NULL THEN (SELECT CONCAT(CM.ClassName, N' - ', SM.SectionName) FROM SchoolAcad.ClassSectionAllotment X
                     INNER JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = X.ClassId INNER JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = X.SectionId
                     WHERE X.ClassSectionAllotmentId = @Csa) END,
               CASE WHEN @No IS NOT NULL THEN @Roll END, @Type, CASE WHEN @No IS NOT NULL AND @Hash IS NOT NULL THEN 1 ELSE 0 END,
               CASE WHEN @No IS NOT NULL THEN 1 ELSE 0 END, @Msg;
        SET @Seq += 1;
    END

    -- the fee lines of the class fee structure for the students just admitted
    DECLARE @Fee TABLE (StudentId INT, FeeLines INT, FeeNote NVARCHAR(200));
    IF ISNULL(@AutoFeeDemand, 1) = 1 AND EXISTS (SELECT 1 FROM @Out WHERE Ok = 1)
    BEGIN
        DECLARE @Ids NVARCHAR(MAX) = (SELECT CONCAT(N'[', STRING_AGG(CAST(StudentId AS NVARCHAR(12)), N','), N']') FROM @Out WHERE Ok = 1);
        BEGIN TRY
            INSERT INTO @Fee EXEC Fees.MergeNewStudentDemand @StudentIdsJson = @Ids, @CreatedUserId = @CreatedUserId, @LoginId = @LoginId;
        END TRY
        BEGIN CATCH
            IF @@TRANCOUNT > 0 ROLLBACK;
            INSERT INTO @Fee SELECT StudentId, 0, LEFT(CONCAT(N'Fees not raised: ', ERROR_MESSAGE()), 200) FROM @Out WHERE Ok = 1;
        END CATCH
    END

    SELECT O.ApplicationId, O.ApplicationNo, O.StudentName, O.StudentId, O.AdmissionNo, O.ClassSectionAllotmentId, O.ClassSectionName, O.RollNo, O.StudentType,
           O.HasLogin, O.Ok, O.Message, ISNULL(F.FeeLines, 0) AS FeeLines,
           CASE WHEN O.Ok = 1 AND ISNULL(@AutoFeeDemand, 1) = 0 THEN N'Fees are raised later in Fee Demands.' ELSE F.FeeNote END AS FeeNote,
           @BatchNo AS BatchNo,
           (SELECT ISNULL(SUM(B.Balance), 0) FROM Fees.fnDemandBalance() B WHERE B.StudentId = O.StudentId) AS FeeTotal
    FROM @Out O LEFT JOIN @Fee F ON F.StudentId = O.StudentId
    ORDER BY O.Ok, O.ClassSectionName, O.RollNo, O.StudentName;
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*============================================================================================ quick admission */
IF OBJECT_ID(N'SchoolAcad.FetchSiblingLookup', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchSiblingLookup AS SELECT 1'
GO
-- A brother or sister already in the school (by admission number, or by name), to copy the parents' details.
ALTER PROCEDURE [SchoolAcad].[FetchSiblingLookup] ( @Q NVARCHAR(100) )
AS
BEGIN
    SET NOCOUNT ON;
    SET @Q = LTRIM(RTRIM(ISNULL(@Q, N'')));
    IF LEN(@Q) < 2 RETURN;
    SELECT TOP 10 S.StudentId, S.AdmissionNo, CONCAT_WS(N' ', S.FirstName, S.MiddleName, S.LastName) AS StudentName,
           CONCAT(CM.ClassName, N' - ', SM.SectionName) AS ClassSectionName,
           S.LastName, S.FatherName, S.FatherMobileNo, S.MotherName, S.MotherMobileNo, S.Email, S.CommunicationAddress AS Address
    FROM SchoolAcad.StudAdmnInfo S
    LEFT JOIN SchoolAcad.StudentClassEnrollment E ON E.StudentId = S.StudentId AND E.IsCurrent = 1
    LEFT JOIN SchoolAcad.ClassSectionAllotment CS ON CS.ClassSectionAllotmentId = E.ClassSectionAllotmentId
    LEFT JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = CS.ClassId
    LEFT JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CS.SectionId
    WHERE S.StudentStatus = N'Active'
      AND (S.AdmissionNo = @Q OR CONCAT_WS(N' ', S.FirstName, S.MiddleName, S.LastName) LIKE CONCAT(N'%', @Q, N'%') OR S.FatherName LIKE CONCAT(N'%', @Q, N'%'))
    ORDER BY CASE WHEN S.AdmissionNo = @Q THEN 0 ELSE 1 END, StudentName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.MergeQuickAdmission', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeQuickAdmission AS SELECT 1'
GO
-- A walk-in: saves the application (existing SchoolAcad.MergeAdmissionApplication, with all its checks) and admits
-- it at once (MergeAdmissionBulk). A student with the same name, date of birth and parent mobile already applied
-- or admitted is refused. If the application saves but the admission fails, the application stays pending.
ALTER PROCEDURE [SchoolAcad].[MergeQuickAdmission]
(
      @AcadYearId TINYINT, @ApplyingClassId INT, @FirstName NVARCHAR(100), @MiddleName NVARCHAR(100) = NULL, @LastName NVARCHAR(100) = NULL
    , @Dob DATE, @Gender NVARCHAR(10), @FatherName NVARCHAR(100) = NULL, @FatherMobileNo VARCHAR(15) = NULL
    , @MotherName NVARCHAR(100) = NULL, @MotherMobileNo VARCHAR(15) = NULL, @Email NVARCHAR(150) = NULL, @Address NVARCHAR(500) = NULL
    , @PreviousSchool NVARCHAR(200) = NULL
    , @ClassSectionAllotmentId INT = NULL, @StudentType NVARCHAR(12) = N'Day Scholar', @RollNo SMALLINT = NULL, @AdmissionDate DATE = NULL
    , @PasswordHash NVARCHAR(200) = NULL, @NeedsTransport BIT = 0, @TransportStopId INT = NULL
    , @SectionMode NVARCHAR(10) = N'Even', @AutoRollNo BIT = 1, @AutoFeeDemand BIT = 1
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @FirstName = LTRIM(RTRIM(ISNULL(@FirstName, N'')));
    DECLARE @Fail NVARCHAR(350);
    DECLARE @Mobile VARCHAR(15) = COALESCE(NULLIF(@FatherMobileNo, ''), NULLIF(@MotherMobileNo, ''));
    IF @FirstName <> N'' AND EXISTS (SELECT 1 FROM SchoolAcad.AdmissionApplication A
                   WHERE A.IsActive = 1 AND A.ApplicationStatus IN (N'Pending', N'Approved') AND A.FirstName = @FirstName AND A.Dob = @Dob
                     AND ISNULL(A.LastName, N'') = ISNULL(LTRIM(RTRIM(@LastName)), N'')
                     AND (@Mobile IS NULL OR @Mobile IN (A.FatherMobileNo, A.MotherMobileNo)))
        SET @Fail = N'This student has already applied or been admitted (same name, date of birth and parent mobile). Use Student Admission.';

    DECLARE @Rc INT, @Msg NVARCHAR(350), @AppId INT;
    IF @Fail IS NULL
    BEGIN
        EXEC @Rc = SchoolAcad.MergeAdmissionApplication
              @EditId = 0, @AcadYearId = @AcadYearId, @ApplyingClassId = @ApplyingClassId, @FirstName = @FirstName, @MiddleName = @MiddleName, @LastName = @LastName,
              @Dob = @Dob, @Gender = @Gender, @FatherName = @FatherName, @FatherMobileNo = @FatherMobileNo, @MotherName = @MotherName, @MotherMobileNo = @MotherMobileNo,
              @Email = @Email, @Address = @Address, @PreviousSchool = @PreviousSchool, @CreatedUserId = @CreatedUserId, @LoginId = @LoginId, @Result = @Msg OUTPUT;
        IF @Rc <> 0 SET @Fail = @Msg;
        ELSE
        BEGIN
            -- "Application APP2026-0012 saved successfully."
            DECLARE @AppNo NVARCHAR(30) = SUBSTRING(@Msg, 13, CHARINDEX(N' ', @Msg + N' ', 13) - 13);
            SET @AppId = (SELECT ApplicationId FROM SchoolAcad.AdmissionApplication WHERE ApplicationNo = @AppNo);
            IF @AppId IS NULL SET @Fail = N'The application was saved but could not be found to admit. Admit it in Student Admission.';
        END
    END
    IF @Fail IS NOT NULL
    BEGIN
        SELECT CAST(NULL AS INT) AS ApplicationId, CAST(NULL AS NVARCHAR(30)) AS ApplicationNo, CONCAT_WS(N' ', @FirstName, @MiddleName, @LastName) AS StudentName,
               CAST(NULL AS INT) AS StudentId, CAST(NULL AS NVARCHAR(30)) AS AdmissionNo, CAST(NULL AS INT) AS ClassSectionAllotmentId, CAST(NULL AS NVARCHAR(120)) AS ClassSectionName,
               CAST(NULL AS SMALLINT) AS RollNo, @StudentType AS StudentType, CAST(0 AS BIT) AS HasLogin, CAST(0 AS BIT) AS Ok, @Fail AS Message,
               0 AS FeeLines, CAST(NULL AS NVARCHAR(200)) AS FeeNote, CAST(NULL AS NVARCHAR(30)) AS BatchNo, CAST(0 AS DECIMAL(12,2)) AS FeeTotal;
        RETURN 1;
    END

    DECLARE @Row NVARCHAR(MAX) = (SELECT @AppId AS ApplicationId, @ClassSectionAllotmentId AS ClassSectionAllotmentId, @StudentType AS StudentType, @RollNo AS RollNo,
                                         @PasswordHash AS PasswordHash, ISNULL(@NeedsTransport, 0) AS NeedsTransport, @TransportStopId AS TransportStopId
                                  FOR JSON PATH);
    EXEC SchoolAcad.MergeAdmissionBulk @RowsJson = @Row, @AdmissionDate = @AdmissionDate, @SectionMode = @SectionMode, @AutoRollNo = @AutoRollNo,
         @AutoFeeDemand = @AutoFeeDemand, @BatchNo = N'Walk-in', @CreatedUserId = @CreatedUserId, @LoginId = @LoginId;
    RETURN 0;
END
GO

/*======================================================================================= admission checklist */
IF OBJECT_ID(N'SchoolAcad.FetchAdmissionChecklist', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchAdmissionChecklist AS SELECT 1'
GO
-- Students admitted between two dates (or of one batch, or chosen ones) with what each still needs:
-- required documents, photo, previous school record (when they came from another school), bed (hostellers),
-- bus (when asked for), first fee paid, login, admission slip and ID card printed.
ALTER PROCEDURE [SchoolAcad].[FetchAdmissionChecklist]
(
      @FromDate DATE = NULL, @ToDate DATE = NULL, @ClassId INT = NULL, @BatchNo NVARCHAR(30) = NULL, @StudentIdsJson NVARCHAR(MAX) = NULL
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Ids TABLE (StudentId INT PRIMARY KEY);
    IF ISJSON(@StudentIdsJson) = 1 INSERT INTO @Ids SELECT DISTINCT TRY_CAST(value AS INT) FROM OPENJSON(@StudentIdsJson) WHERE TRY_CAST(value AS INT) IS NOT NULL;
    DECLARE @UseIds BIT = CASE WHEN EXISTS (SELECT 1 FROM @Ids) THEN 1 ELSE 0 END;
    SET @ToDate = ISNULL(@ToDate, CAST(GETDATE() AS DATE));
    SET @FromDate = ISNULL(@FromDate, DATEADD(DAY, -30, @ToDate));
    DECLARE @Required INT = (SELECT COUNT(1) FROM SchoolAcad.DocumentTypeMaster WHERE IsActive = 1 AND IsMandatory = 1);

    SELECT S.StudentId, S.AdmissionNo, S.AdmissionDate, CONCAT_WS(N' ', S.FirstName, S.MiddleName, S.LastName) AS StudentName, S.Gender, S.Dob,
           S.FatherName, COALESCE(S.FatherMobileNo, S.MotherMobileNo, S.MobileNo) AS ParentMobile, S.StudentType,
           CS.ClassId, CM.ClassName, CM.DisplayOrder AS ClassOrder, CONCAT(CM.ClassName, N' - ', SM.SectionName) AS ClassSectionName, E.RollNo,
           AY.YearName AS AcadYearName, F.BatchNo,
           -- documents
           @Required AS DocsRequired,
           (SELECT COUNT(DISTINCT D.DocumentTypeId) FROM SchoolAcad.StudentDocument D INNER JOIN SchoolAcad.DocumentTypeMaster T ON T.DocumentTypeId = D.DocumentTypeId
             WHERE D.StudentId = S.StudentId AND D.IsActive = 1 AND T.IsMandatory = 1 AND T.IsActive = 1) AS DocsGiven,
           (SELECT COUNT(1) FROM SchoolAcad.StudentDocument D WHERE D.StudentId = S.StudentId AND D.IsActive = 1) AS DocsTotal,
           (SELECT STRING_AGG(T.DocumentTypeName, N', ') FROM SchoolAcad.DocumentTypeMaster T
             WHERE T.IsActive = 1 AND T.IsMandatory = 1 AND NOT EXISTS (SELECT 1 FROM SchoolAcad.StudentDocument D WHERE D.StudentId = S.StudentId AND D.DocumentTypeId = T.DocumentTypeId AND D.IsActive = 1)) AS DocsMissing,
           CAST(CASE WHEN S.PhotoPath IS NOT NULL THEN 1 ELSE 0 END AS BIT) AS HasPhoto,
           -- previous school
           A.PreviousSchool,
           CAST(CASE WHEN EXISTS (SELECT 1 FROM SchoolAcad.StudentPreviousSchool P WHERE P.StudentId = S.StudentId) THEN 1 ELSE 0 END AS BIT) AS HasPreviousRecord,
           -- hostel
           CAST(CASE WHEN EXISTS (SELECT 1 FROM Hostel.StudentAllocation H WHERE H.StudentId = S.StudentId AND H.Status = N'Allocated') THEN 1 ELSE 0 END AS BIT) AS HasBed,
           -- transport
           ISNULL(F.NeedsTransport, 0) AS NeedsTransport, F.TransportStopId, TS.StopName AS TransportStopName, TR.RouteName AS TransportRouteName,
           CAST(CASE WHEN EXISTS (SELECT 1 FROM Transport.StudentTransport T WHERE T.StudentId = S.StudentId AND T.Status = N'Active') THEN 1 ELSE 0 END AS BIT) AS HasBus,
           -- fees
           ISNULL(FE.Raised, 0) AS FeeRaised, ISNULL(FE.Paid, 0) AS FeePaid, ISNULL(FE.Balance, 0) AS FeeBalance,
           -- login, printing
           CAST(CASE WHEN EXISTS (SELECT 1 FROM HR.Users U WHERE U.StudentId = S.StudentId AND U.IsActive = 1) THEN 1 ELSE 0 END AS BIT) AS HasLogin,
           F.SlipPrintedOn, F.IdCardPrintedOn
    FROM SchoolAcad.StudAdmnInfo S
    LEFT JOIN SchoolAcad.AdmissionFollowUp F ON F.StudentId = S.StudentId
    LEFT JOIN SchoolAcad.AdmissionApplication A ON A.ApplicationId = S.ApplicationId
    LEFT JOIN SchoolAcad.StudentClassEnrollment E ON E.StudentId = S.StudentId AND E.IsCurrent = 1
    LEFT JOIN SchoolAcad.ClassSectionAllotment CS ON CS.ClassSectionAllotmentId = E.ClassSectionAllotmentId
    LEFT JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = CS.ClassId
    LEFT JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CS.SectionId
    LEFT JOIN SchoolAcad.AcademicYear AY ON AY.AcadYearId = CS.AcadYearId
    LEFT JOIN Transport.Stop TS ON TS.StopId = F.TransportStopId
    LEFT JOIN Transport.Route TR ON TR.RouteId = TS.RouteId
    OUTER APPLY (SELECT SUM(B.Amount - B.ConcessionAmount - B.WaivedAmount) AS Raised, SUM(B.Paid) AS Paid, SUM(B.Balance) AS Balance
                 FROM Fees.fnDemandBalance() B WHERE B.StudentId = S.StudentId) FE
    WHERE S.StudentStatus = N'Active'
      AND (   (@UseIds = 1 AND S.StudentId IN (SELECT StudentId FROM @Ids))
           OR (@UseIds = 0 AND @BatchNo IS NOT NULL AND F.BatchNo = @BatchNo)
           OR (@UseIds = 0 AND @BatchNo IS NULL AND S.AdmissionDate BETWEEN @FromDate AND @ToDate))
      AND (@ClassId IS NULL OR CS.ClassId = @ClassId)
    ORDER BY S.AdmissionDate DESC, CM.DisplayOrder, SM.SectionName, E.RollNo, StudentName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchAdmissionBatches', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchAdmissionBatches AS SELECT 1'
GO
-- The recent Bulk Admit batches (for the checklist filter).
ALTER PROCEDURE [SchoolAcad].[FetchAdmissionBatches]
AS
BEGIN
    SET NOCOUNT ON;
    SELECT TOP 30 F.BatchNo, MIN(F.CreatedDateTime) AS CreatedAt, COUNT(1) AS Students
    FROM SchoolAcad.AdmissionFollowUp F WHERE F.BatchNo IS NOT NULL
    GROUP BY F.BatchNo ORDER BY MIN(F.CreatedDateTime) DESC;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.MergeAdmissionPrinted', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeAdmissionPrinted AS SELECT 1'
GO
-- Marks admission slips (@What = 'Slip') or ID cards ('IdCard') as printed for the students.
ALTER PROCEDURE [SchoolAcad].[MergeAdmissionPrinted]
(
      @StudentIdsJson NVARCHAR(MAX), @What NVARCHAR(10), @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    IF @What NOT IN (N'Slip', N'IdCard') BEGIN SET @Result = N'Unknown print.'; RETURN 1; END
    DECLARE @Ids TABLE (StudentId INT PRIMARY KEY);
    IF ISJSON(@StudentIdsJson) = 1
        INSERT INTO @Ids SELECT DISTINCT TRY_CAST(value AS INT) FROM OPENJSON(@StudentIdsJson) J
        WHERE TRY_CAST(value AS INT) IN (SELECT StudentId FROM SchoolAcad.StudAdmnInfo);
    IF NOT EXISTS (SELECT 1 FROM @Ids) BEGIN SET @Result = N'Choose the students.'; RETURN 1; END
    INSERT INTO SchoolAcad.AdmissionFollowUp (StudentId, CreatedUserId, LoginId)
    SELECT I.StudentId, @CreatedUserId, @LoginId FROM @Ids I WHERE NOT EXISTS (SELECT 1 FROM SchoolAcad.AdmissionFollowUp F WHERE F.StudentId = I.StudentId);
    UPDATE F SET SlipPrintedOn = CASE WHEN @What = N'Slip' THEN GETDATE() ELSE F.SlipPrintedOn END,
                 IdCardPrintedOn = CASE WHEN @What = N'IdCard' THEN GETDATE() ELSE F.IdCardPrintedOn END
    FROM SchoolAcad.AdmissionFollowUp F INNER JOIN @Ids I ON I.StudentId = F.StudentId;
    SET @Result = CONCAT(@@ROWCOUNT, CASE WHEN @What = N'Slip' THEN N' admission slips' ELSE N' ID cards' END, N' marked as printed.');
    RETURN 0;
END
GO

-- The bus stop asked for at admission can be changed from the checklist.
IF OBJECT_ID(N'SchoolAcad.MergeAdmissionTransportNeed', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeAdmissionTransportNeed AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[MergeAdmissionTransportNeed]
(
      @StudentId INT, @NeedsTransport BIT, @TransportStopId INT = NULL, @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.StudAdmnInfo WHERE StudentId = @StudentId) BEGIN SET @Result = N'Student not found.'; RETURN 1; END
    IF @TransportStopId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM Transport.Stop WHERE StopId = @TransportStopId AND IsActive = 1) BEGIN SET @Result = N'Choose an active stop.'; RETURN 1; END
    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.AdmissionFollowUp WHERE StudentId = @StudentId)
        INSERT INTO SchoolAcad.AdmissionFollowUp (StudentId, CreatedUserId, LoginId) VALUES (@StudentId, @CreatedUserId, @LoginId);
    UPDATE SchoolAcad.AdmissionFollowUp SET NeedsTransport = CASE WHEN @TransportStopId IS NOT NULL THEN 1 ELSE ISNULL(@NeedsTransport, 0) END,
           TransportStopId = CASE WHEN ISNULL(@NeedsTransport, 0) = 1 OR @TransportStopId IS NOT NULL THEN @TransportStopId END
    WHERE StudentId = @StudentId;
    SET @Result = N'Saved.';
    RETURN 0;
END
GO
