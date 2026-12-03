/*=========================================================================================================
  Certificate Designer: school-made certificate formats for students or staff, and the register of certificates issued
  from them. (The built-in Bonafide / Conduct / Study certificates in SchoolAcad.CertificateIssue stay as they are.)
    SchoolAcad.CertificateTemplate      - name, for Student or Staff, title, body with {{Placeholders}}, the layout and design
                                          (DesignJson: page, border, colours, fonts, block order, signatures ...) and the number prefix.
                                          Never deleted: made inactive. "For" cannot change once a certificate is issued from it.
    SchoolAcad.CertificateDesignIssue   - one issued certificate: the number (PREFIX/YEAR/0001), the person, and the title, body and
                                          design exactly as printed, so a reprint matches. Cancelled with a reason, never deleted.
  The placeholders are filled by the API (Controllers/CertificateDesignerControllers.cs); {{CertificateNo}} is filled here.
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

/*--------------------------------------------------------------------------------------------------- tables */
IF OBJECT_ID(N'[SchoolAcad].[CertificateTemplate]', N'U') IS NULL
    CREATE TABLE [SchoolAcad].[CertificateTemplate]
    (
        TemplateId          INT             NOT NULL   IDENTITY(1,1),
        TemplateName        NVARCHAR(80)    NOT NULL,
        AppliesTo           NVARCHAR(10)    NOT NULL   DEFAULT N'Student',
        Title               NVARCHAR(120)   NOT NULL,
        Body                NVARCHAR(4000)  NOT NULL,
        DesignJson          NVARCHAR(MAX)   NULL,
        NoPrefix            NVARCHAR(10)    NOT NULL,
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__CertificateTemplate             PRIMARY KEY (TemplateId),
        CONSTRAINT  UQ__CertificateTemplate__Name       UNIQUE (TemplateName),
        CONSTRAINT  CK__CertificateTemplate__AppliesTo  CHECK (AppliesTo IN (N'Student', N'Staff'))
    )
GO

IF OBJECT_ID(N'[SchoolAcad].[CertificateDesignIssue]', N'U') IS NULL
    CREATE TABLE [SchoolAcad].[CertificateDesignIssue]
    (
        IssueId             INT             NOT NULL   IDENTITY(1,1),
        TemplateId          INT             NOT NULL,
        CertificateNo       NVARCHAR(30)    NOT NULL,
        AppliesTo           NVARCHAR(10)    NOT NULL,
        StudentId           INT             NULL,
        StaffId             INT             NULL,
        PersonName          NVARCHAR(200)   NOT NULL,
        PersonInfo          NVARCHAR(200)   NULL,
        Purpose             NVARCHAR(200)   NULL,
        IssueDate           DATE            NOT NULL,
        Title               NVARCHAR(200)   NOT NULL,
        Body                NVARCHAR(MAX)   NOT NULL,
        DesignJson          NVARCHAR(MAX)   NULL,
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CancelReason        NVARCHAR(200)   NULL,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__CertificateDesignIssue           PRIMARY KEY (IssueId),
        CONSTRAINT  UQ__CertificateDesignIssue__No       UNIQUE (CertificateNo),
        CONSTRAINT  CK__CertificateDesignIssue__Person   CHECK ((AppliesTo = N'Student' AND StudentId IS NOT NULL AND StaffId IS NULL)
                                                             OR (AppliesTo = N'Staff' AND StaffId IS NOT NULL AND StudentId IS NULL)),
        CONSTRAINT  FK__CertificateDesignIssue__Template FOREIGN KEY (TemplateId) REFERENCES SchoolAcad.CertificateTemplate(TemplateId),
        CONSTRAINT  FK__CertificateDesignIssue__Student  FOREIGN KEY (StudentId) REFERENCES SchoolAcad.StudAdmnInfo(StudentId),
        CONSTRAINT  FK__CertificateDesignIssue__Staff    FOREIGN KEY (StaffId) REFERENCES Staff.BasicInfo(StaffId)
    )
GO

/*--------------------------------------------------------------------------------------------------- fetch */
IF OBJECT_ID(N'SchoolAcad.FetchCertificateTemplate', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchCertificateTemplate AS SELECT 1'
GO
-- EXEC SchoolAcad.FetchCertificateTemplate
ALTER PROCEDURE [SchoolAcad].[FetchCertificateTemplate] ( @TemplateId INT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT T.TemplateId, T.TemplateName, T.AppliesTo, T.Title, T.Body, T.DesignJson, T.NoPrefix, T.IsActive,
           (SELECT COUNT(1) FROM SchoolAcad.CertificateDesignIssue I WHERE I.TemplateId = T.TemplateId) AS IssuedCount,
           CU.DisplayName AS CreatedByName, T.CreatedDateTime, T.ModifiedDateTime
    FROM SchoolAcad.CertificateTemplate T
    LEFT JOIN HR.Users CU ON CU.UserId = T.CreatedUserId
    WHERE @TemplateId IS NULL OR T.TemplateId = @TemplateId
    ORDER BY T.IsActive DESC, T.AppliesTo, T.TemplateName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchCertificateStudentValues', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchCertificateStudentValues AS SELECT 1'
GO
-- The values a student certificate can print (current class first).
ALTER PROCEDURE [SchoolAcad].[FetchCertificateStudentValues] ( @StudentId INT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT TOP 1 S.StudentId, CONCAT_WS(' ', S.FirstName, S.MiddleName, S.LastName) AS StudentName, S.AdmissionNo, S.AdmissionDate,
           CM.ClassName, SM.SectionName AS Section, CONCAT(CM.ClassName, N' - ', SM.SectionName) AS ClassSection, E.RollNo, Y.YearName AS AcademicYear,
           S.Dob, S.Gender, S.BloodGroup, S.Nationality, S.MotherTongue, S.FatherName, S.MotherName, S.GuardianName,
           S.FatherMobileNo AS FatherMobile, S.MotherMobileNo AS MotherMobile, S.CommunicationAddress AS Address, S.StudentStatus
    FROM SchoolAcad.StudAdmnInfo S
    LEFT JOIN SchoolAcad.StudentClassEnrollment E ON E.StudentId = S.StudentId
    LEFT JOIN SchoolAcad.ClassSectionAllotment C ON C.ClassSectionAllotmentId = E.ClassSectionAllotmentId
    LEFT JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = C.ClassId
    LEFT JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = C.SectionId
    LEFT JOIN SchoolAcad.AcademicYear Y ON Y.AcadYearId = E.AcadYearId
    WHERE S.StudentId = @StudentId
    ORDER BY E.IsCurrent DESC, Y.FromDate DESC;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchCertificateStaffValues', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchCertificateStaffValues AS SELECT 1'
GO
-- The values a staff certificate can print.
ALTER PROCEDURE [SchoolAcad].[FetchCertificateStaffValues] ( @StaffId INT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT B.StaffId, LTRIM(RTRIM(CONCAT(B.FirstName, N' ', ISNULL(B.LastName, N'')))) AS StaffName, B.StaffCode, B.Designation, B.Department, B.StaffType,
           B.Qualification, B.ExperienceYears, B.DateOfJoining, B.RelievingDate, B.Dob, B.Gender, B.MobileNo AS Mobile, B.Email, B.Address, B.IsActive
    FROM Staff.BasicInfo B
    WHERE B.StaffId = @StaffId;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchCertificatePeople', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchCertificatePeople AS SELECT 1'
GO
-- Finding a student (name, admission number, class) or a staff member (name, code, designation) to issue to.
ALTER PROCEDURE [SchoolAcad].[FetchCertificatePeople] ( @AppliesTo NVARCHAR(10), @Q NVARCHAR(100) )
AS
BEGIN
    SET NOCOUNT ON;
    IF @AppliesTo = N'Staff'
        SELECT TOP 20 B.StaffId AS PersonId, LTRIM(RTRIM(CONCAT(B.FirstName, N' ', ISNULL(B.LastName, N'')))) AS PersonName,
               CONCAT_WS(N' · ', B.StaffCode, B.Designation, B.Department, CASE WHEN B.IsActive = 0 THEN N'relieved' END) AS PersonInfo
        FROM Staff.BasicInfo B
        WHERE CHARINDEX(@Q, CONCAT_WS(N' ', B.FirstName, B.LastName, B.StaffCode, B.Designation)) > 0
        ORDER BY B.IsActive DESC, B.FirstName;
    ELSE
        SELECT TOP 20 S.StudentId AS PersonId, CONCAT_WS(N' ', S.FirstName, S.MiddleName, S.LastName) AS PersonName,
               CONCAT_WS(N' · ', CONCAT(CM.ClassName, N' - ', SM.SectionName), S.AdmissionNo, CASE WHEN S.StudentStatus <> N'Active' THEN S.StudentStatus END) AS PersonInfo
        FROM SchoolAcad.StudAdmnInfo S
        OUTER APPLY (SELECT TOP 1 E.ClassSectionAllotmentId FROM SchoolAcad.StudentClassEnrollment E WHERE E.StudentId = S.StudentId ORDER BY E.IsCurrent DESC, E.AcadYearId DESC) E
        LEFT JOIN SchoolAcad.ClassSectionAllotment C ON C.ClassSectionAllotmentId = E.ClassSectionAllotmentId
        LEFT JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = C.ClassId
        LEFT JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = C.SectionId
        WHERE CHARINDEX(@Q, CONCAT_WS(N' ', S.FirstName, S.MiddleName, S.LastName, S.AdmissionNo, CM.ClassName + N' - ' + SM.SectionName)) > 0
        ORDER BY CASE WHEN S.StudentStatus = N'Active' THEN 0 ELSE 1 END, S.FirstName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'SchoolAcad.FetchCertificateDesignIssue', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchCertificateDesignIssue AS SELECT 1'
GO
-- The register of certificates issued from the designer (latest first).
ALTER PROCEDURE [SchoolAcad].[FetchCertificateDesignIssue] ( @IssueId INT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT TOP 1000 I.IssueId, I.TemplateId, T.TemplateName, I.CertificateNo, I.AppliesTo, I.StudentId, I.StaffId, I.PersonName, I.PersonInfo,
           I.Purpose, I.IssueDate, I.Title, I.Body, I.DesignJson, I.IsActive, I.CancelReason, U.DisplayName AS IssuedByName, I.CreatedDateTime
    FROM SchoolAcad.CertificateDesignIssue I
    INNER JOIN SchoolAcad.CertificateTemplate T ON T.TemplateId = I.TemplateId
    LEFT JOIN HR.Users U ON U.UserId = I.CreatedUserId
    WHERE @IssueId IS NULL OR I.IssueId = @IssueId
    ORDER BY I.IssueId DESC;
    SET NOCOUNT OFF;
END
GO

/*--------------------------------------------------------------------------------------------------- merge */
IF OBJECT_ID(N'SchoolAcad.MergeCertificateTemplate', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeCertificateTemplate AS SELECT 1'
GO
-- Adds or changes a format. Certificates already issued keep the text they were printed with.
ALTER PROCEDURE [SchoolAcad].[MergeCertificateTemplate]
(
      @TemplateId     INT = 0
    , @TemplateName   NVARCHAR(80)
    , @AppliesTo      NVARCHAR(10)
    , @Title          NVARCHAR(120)
    , @Body           NVARCHAR(4000)
    , @DesignJson     NVARCHAR(MAX) = NULL
    , @NoPrefix       NVARCHAR(10)
    , @IsActive       BIT = 1
    , @CreatedUserId  SMALLINT
    , @LoginId        BIGINT = 0
    , @NewId          INT = NULL OUTPUT
    , @Result         NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @TemplateName = LTRIM(RTRIM(ISNULL(@TemplateName, N''))); SET @Title = LTRIM(RTRIM(ISNULL(@Title, N'')));
    SET @Body = LTRIM(RTRIM(ISNULL(@Body, N''))); SET @NoPrefix = UPPER(LTRIM(RTRIM(ISNULL(@NoPrefix, N''))));
    SET @TemplateId = ISNULL(@TemplateId, 0);

    IF LEN(@TemplateName) < 3 BEGIN SET @Result = 'Give the format a name (at least 3 letters).'; RETURN 1; END
    IF ISNULL(@AppliesTo, N'') NOT IN (N'Student', N'Staff') BEGIN SET @Result = 'Choose whether it is for students or staff.'; RETURN 1; END
    IF LEN(@Title) < 3 BEGIN SET @Result = 'Give the certificate a title, e.g. BONAFIDE CERTIFICATE.'; RETURN 1; END
    IF LEN(@Body) < 20 BEGIN SET @Result = 'Write the certificate text (at least 20 letters).'; RETURN 1; END
    IF @NoPrefix NOT LIKE N'[A-Z]%' OR @NoPrefix LIKE N'%[^A-Z0-9-]%' OR LEN(@NoPrefix) > 8
    BEGIN SET @Result = 'The number prefix must be 1-8 letters or digits starting with a letter, e.g. BC.'; RETURN 1; END
    IF @DesignJson IS NOT NULL AND ISJSON(@DesignJson) <> 1 BEGIN SET @Result = 'The design could not be read. Reload and try again.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM SchoolAcad.CertificateTemplate WHERE TemplateName = @TemplateName AND TemplateId <> @TemplateId)
    BEGIN SET @Result = 'Another format has this name.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM SchoolAcad.CertificateTemplate WHERE NoPrefix = @NoPrefix AND TemplateId <> @TemplateId)
    BEGIN SET @Result = CONCAT('The prefix ', @NoPrefix, ' is used by another format. Choose another, so numbers do not repeat.'); RETURN 1; END

    IF @TemplateId > 0
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM SchoolAcad.CertificateTemplate WHERE TemplateId = @TemplateId) BEGIN SET @Result = 'Format not found.'; RETURN 1; END
        IF EXISTS (SELECT 1 FROM SchoolAcad.CertificateDesignIssue I INNER JOIN SchoolAcad.CertificateTemplate T ON T.TemplateId = I.TemplateId
                   WHERE I.TemplateId = @TemplateId AND (T.AppliesTo <> @AppliesTo OR T.NoPrefix <> @NoPrefix))
        BEGIN SET @Result = 'Certificates were issued from this format, so "For" and the number prefix cannot change. Make a new format instead.'; RETURN 1; END
        UPDATE SchoolAcad.CertificateTemplate SET TemplateName = @TemplateName, AppliesTo = @AppliesTo, Title = @Title, Body = @Body, DesignJson = @DesignJson,
               NoPrefix = @NoPrefix, IsActive = ISNULL(@IsActive, 1), ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE TemplateId = @TemplateId;
        SET @NewId = @TemplateId;
        SET @Result = 'Certificate format saved.';
        RETURN 0;
    END

    INSERT INTO SchoolAcad.CertificateTemplate (TemplateName, AppliesTo, Title, Body, DesignJson, NoPrefix, IsActive, CreatedUserId, LoginId)
    VALUES (@TemplateName, @AppliesTo, @Title, @Body, @DesignJson, @NoPrefix, ISNULL(@IsActive, 1), @CreatedUserId, @LoginId);
    SET @NewId = SCOPE_IDENTITY();
    SET @Result = 'Certificate format added.';
    RETURN 0;
END
GO

IF OBJECT_ID(N'SchoolAcad.MergeCertificateDesignIssue', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeCertificateDesignIssue AS SELECT 1'
GO
-- Issues a certificate: numbers it PREFIX/YEAR/0001 and keeps the filled title and text exactly as printed.
ALTER PROCEDURE [SchoolAcad].[MergeCertificateDesignIssue]
(
      @TemplateId     INT
    , @StudentId      INT = NULL
    , @StaffId        INT = NULL
    , @PersonName     NVARCHAR(200)
    , @PersonInfo     NVARCHAR(200) = NULL
    , @Purpose        NVARCHAR(200) = NULL
    , @IssueDate      DATE
    , @Title          NVARCHAR(200)
    , @Body           NVARCHAR(MAX)
    , @CreatedUserId  SMALLINT
    , @LoginId        BIGINT = 0
    , @IssueId        INT = NULL OUTPUT
    , @CertificateNo  NVARCHAR(30) = NULL OUTPUT
    , @Result         NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @AppliesTo NVARCHAR(10), @Prefix NVARCHAR(10), @Design NVARCHAR(MAX), @Active BIT;
    SELECT @AppliesTo = AppliesTo, @Prefix = NoPrefix, @Design = DesignJson, @Active = IsActive FROM SchoolAcad.CertificateTemplate WHERE TemplateId = @TemplateId;
    IF @AppliesTo IS NULL BEGIN SET @Result = 'Choose a certificate format.'; RETURN 1; END
    IF @Active = 0 BEGIN SET @Result = 'This format is inactive. Make it active to issue from it.'; RETURN 1; END
    IF @AppliesTo = N'Student' AND (@StudentId IS NULL OR @StaffId IS NOT NULL OR NOT EXISTS (SELECT 1 FROM SchoolAcad.StudAdmnInfo WHERE StudentId = @StudentId))
    BEGIN SET @Result = 'Choose the student.'; RETURN 1; END
    IF @AppliesTo = N'Staff' AND (@StaffId IS NULL OR @StudentId IS NOT NULL OR NOT EXISTS (SELECT 1 FROM Staff.BasicInfo WHERE StaffId = @StaffId))
    BEGIN SET @Result = 'Choose the staff member.'; RETURN 1; END
    IF @IssueDate IS NULL OR @IssueDate > CAST(GETDATE() AS DATE) BEGIN SET @Result = 'The issue date cannot be in the future.'; RETURN 1; END
    IF @IssueDate < DATEADD(YEAR, -1, CAST(GETDATE() AS DATE)) BEGIN SET @Result = 'The issue date can be at most a year back.'; RETURN 1; END
    IF LEN(LTRIM(RTRIM(ISNULL(@Body, N'')))) < 20 OR LEN(LTRIM(RTRIM(ISNULL(@Title, N'')))) < 3 BEGIN SET @Result = 'The certificate text is empty.'; RETURN 1; END

    SET XACT_ABORT ON;
    BEGIN TRAN;
    DECLARE @Rc INT; EXEC @Rc = sp_getapplock @Resource = N'certificate-design', @LockMode = N'Exclusive', @LockTimeout = 15000;
    DECLARE @Seq INT = 1 + ISNULL((SELECT MAX(TRY_CAST(RIGHT(CertificateNo, CHARINDEX(N'/', REVERSE(CertificateNo)) - 1) AS INT))
                                   FROM SchoolAcad.CertificateDesignIssue WITH (HOLDLOCK)
                                   WHERE CertificateNo LIKE CONCAT(@Prefix, N'/', YEAR(@IssueDate), N'/%')), 0);
    SET @CertificateNo = CONCAT(@Prefix, N'/', YEAR(@IssueDate), N'/', RIGHT(CONCAT(N'0000', @Seq), CASE WHEN @Seq > 9999 THEN LEN(@Seq) ELSE 4 END));
    INSERT INTO SchoolAcad.CertificateDesignIssue (TemplateId, CertificateNo, AppliesTo, StudentId, StaffId, PersonName, PersonInfo, Purpose, IssueDate, Title, Body, DesignJson, CreatedUserId, LoginId)
    VALUES (@TemplateId, @CertificateNo, @AppliesTo, @StudentId, @StaffId, LEFT(@PersonName, 200), LEFT(@PersonInfo, 200), NULLIF(LTRIM(RTRIM(@Purpose)), N''), @IssueDate,
            LEFT(REPLACE(@Title, N'{{CertificateNo}}', @CertificateNo), 200), REPLACE(@Body, N'{{CertificateNo}}', @CertificateNo), @Design, @CreatedUserId, @LoginId);
    SET @IssueId = SCOPE_IDENTITY();
    COMMIT;
    SET @Result = CONCAT('Certificate ', @CertificateNo, ' issued to ', @PersonName, '.');
    RETURN 0;
END
GO

IF OBJECT_ID(N'SchoolAcad.MergeCertificateDesignCancel', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeCertificateDesignCancel AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[MergeCertificateDesignCancel] ( @IssueId INT, @Reason NVARCHAR(200), @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    IF LEN(LTRIM(RTRIM(ISNULL(@Reason, N'')))) < 3 BEGIN SET @Result = 'Give the reason for cancelling.'; RETURN 1; END
    UPDATE SchoolAcad.CertificateDesignIssue SET IsActive = 0, CancelReason = LTRIM(RTRIM(@Reason)), ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
    WHERE IssueId = @IssueId AND IsActive = 1;
    IF @@ROWCOUNT = 0 BEGIN SET @Result = 'Already cancelled.'; RETURN 1; END
    SET @Result = 'Certificate cancelled.';
    RETURN 0;
END
GO
