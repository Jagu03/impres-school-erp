/*=========================================================================================================
  Medical Register (approved 2026-12-18, "User Suggestions – Additional Features", item 5). Screen MEDICAL_REGISTER.
    Injuries and illness of students during school hours: an accident in the PT period or a game, fever,
    stomach pain, fainting... One row per event: student, when and where, what happened, how serious, the first
    aid / treatment given and by whom, the outcome (back to class, rested, sent home, hospital), whether the parent
    was informed (how and when), follow-up, and Open / Closed. A student's rows are their medical history.
    Removing a record marks it inactive (kept for the record).
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

IF OBJECT_ID(N'SchoolAcad.MedicalIncident', N'U') IS NULL
    CREATE TABLE SchoolAcad.MedicalIncident
    (
        MedicalIncidentId   INT             NOT NULL   IDENTITY(1,1),
        StudentId           INT             NOT NULL,
        IncidentDateTime    DATETIME        NOT NULL,
        Category            NVARCHAR(10)    NOT NULL,      -- Injury / Illness / Other
        Issue               NVARCHAR(60)    NOT NULL,      -- Fever, Stomach pain, Fall, Sprain, Cut ...
        Place               NVARCHAR(40)    NULL,          -- PT period, Playground, Classroom ...
        Description         NVARCHAR(1000)  NULL,
        Severity            NVARCHAR(10)    NOT NULL   DEFAULT N'Minor',   -- Minor / Moderate / Serious
        Temperature         DECIMAL(4,1)    NULL,          -- °F
        Treatment           NVARCHAR(1000)  NULL,          -- first aid / medicine given
        TreatedBy           NVARCHAR(100)   NULL,
        Outcome             NVARCHAR(30)    NOT NULL,      -- Back to class / Rested / Sent home / Hospital
        HospitalName        NVARCHAR(150)   NULL,
        ParentInformed      BIT             NOT NULL   DEFAULT 0,
        ParentInformedAt    DATETIME        NULL,
        InformedHow         NVARCHAR(20)    NULL,          -- Phone / In person / Message
        ParentRemarks       NVARCHAR(300)   NULL,
        FollowUp            NVARCHAR(500)   NULL,
        Status              NVARCHAR(10)    NOT NULL   DEFAULT N'Open',    -- Open / Closed
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL   DEFAULT 0,
        CONSTRAINT  PK__MedicalIncident             PRIMARY KEY (MedicalIncidentId),
        CONSTRAINT  CK__MedicalIncident__Values     CHECK (Category IN (N'Injury', N'Illness', N'Other') AND Severity IN (N'Minor', N'Moderate', N'Serious')
                                                       AND Outcome IN (N'Back to class', N'Rested', N'Sent home', N'Hospital') AND Status IN (N'Open', N'Closed')
                                                       AND (Temperature IS NULL OR Temperature BETWEEN 90 AND 110)),
        CONSTRAINT  FK__MedicalIncident__Student    FOREIGN KEY (StudentId) REFERENCES SchoolAcad.StudAdmnInfo(StudentId),
        CONSTRAINT  FK__MedicalIncident__User       FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId)
    );
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX__MedicalIncident__Date' AND object_id = OBJECT_ID(N'SchoolAcad.MedicalIncident'))
    CREATE NONCLUSTERED INDEX IX__MedicalIncident__Date ON SchoolAcad.MedicalIncident (IncidentDateTime) WHERE IsActive = 1;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX__MedicalIncident__Student' AND object_id = OBJECT_ID(N'SchoolAcad.MedicalIncident'))
    CREATE NONCLUSTERED INDEX IX__MedicalIncident__Student ON SchoolAcad.MedicalIncident (StudentId, IncidentDateTime) WHERE IsActive = 1;
GO

/*------------------------------------------------------------------------------------------- fetch */
IF OBJECT_ID(N'SchoolAcad.FetchMedicalIncident', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchMedicalIncident AS SELECT 1'
GO
-- Records between two dates (and/or of one student: their history), latest first. Open ones of any date with @OpenOnly.
ALTER PROCEDURE [SchoolAcad].[FetchMedicalIncident]
(
    @FromDate DATE = NULL, @ToDate DATE = NULL, @StudentId INT = NULL, @MedicalIncidentId INT = NULL, @OpenOnly BIT = 0
)
AS
BEGIN
    SET NOCOUNT ON;
    SELECT M.MedicalIncidentId, M.StudentId,
           LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.MiddleName + N' ', N''), ISNULL(S.LastName, N'')))) AS StudentName,
           S.AdmissionNo, S.Gender, S.PhotoPath, S.BloodGroup, E.RollNo, CONCAT(CM.ClassName, N' - ', SM.SectionName) AS ClassSectionName,
           M.IncidentDateTime, M.Category, M.Issue, M.Place, M.Description, M.Severity, M.Temperature, M.Treatment, M.TreatedBy,
           M.Outcome, M.HospitalName, M.ParentInformed, M.ParentInformedAt, M.InformedHow, M.ParentRemarks, M.FollowUp, M.Status,
           M.CreatedDateTime, M.ModifiedDateTime, U.UserName AS CreatedByName,
           (SELECT COUNT(1) FROM SchoolAcad.MedicalIncident H WHERE H.StudentId = M.StudentId AND H.IsActive = 1) AS StudentRecords
    FROM SchoolAcad.MedicalIncident M
    INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = M.StudentId
    LEFT JOIN SchoolAcad.StudentClassEnrollment E ON E.StudentId = S.StudentId AND E.IsCurrent = 1
    LEFT JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = E.ClassSectionAllotmentId
    LEFT JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = CSA.ClassId
    LEFT JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CSA.SectionId
    LEFT JOIN HR.Users U ON U.UserId = M.CreatedUserId
    WHERE M.IsActive = 1
      AND (@MedicalIncidentId IS NULL OR M.MedicalIncidentId = @MedicalIncidentId)
      AND (@StudentId IS NULL OR M.StudentId = @StudentId)
      AND (   (@OpenOnly = 1 AND M.Status = N'Open')
           OR (ISNULL(@OpenOnly, 0) = 0 AND (@FromDate IS NULL OR M.IncidentDateTime >= @FromDate) AND (@ToDate IS NULL OR M.IncidentDateTime < DATEADD(DAY, 1, @ToDate))))
    ORDER BY M.IncidentDateTime DESC;
    SET NOCOUNT OFF;
END
GO

/*------------------------------------------------------------------------------------------- merge */
IF OBJECT_ID(N'SchoolAcad.MergeMedicalIncident', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeMedicalIncident AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[MergeMedicalIncident]
(
      @EditId INT = 0, @Remove BIT = 0, @StudentId INT = NULL, @IncidentDateTime DATETIME = NULL, @Category NVARCHAR(10) = NULL, @Issue NVARCHAR(60) = NULL
    , @Place NVARCHAR(40) = NULL, @Description NVARCHAR(1000) = NULL, @Severity NVARCHAR(10) = N'Minor', @Temperature DECIMAL(4,1) = NULL
    , @Treatment NVARCHAR(1000) = NULL, @TreatedBy NVARCHAR(100) = NULL, @Outcome NVARCHAR(30) = NULL, @HospitalName NVARCHAR(150) = NULL
    , @ParentInformed BIT = 0, @ParentInformedAt DATETIME = NULL, @InformedHow NVARCHAR(20) = NULL, @ParentRemarks NVARCHAR(300) = NULL
    , @FollowUp NVARCHAR(500) = NULL, @Status NVARCHAR(10) = N'Open'
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    IF @Remove = 1
    BEGIN
        UPDATE SchoolAcad.MedicalIncident SET IsActive = 0, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE MedicalIncidentId = @EditId AND IsActive = 1;
        IF @@ROWCOUNT = 0 BEGIN SET @Result = N'Record not found.'; RETURN 1; END
        SET @Result = N'Record removed.';
        RETURN 0;
    END
    IF ISNULL(@EditId, 0) <> 0 AND NOT EXISTS (SELECT 1 FROM SchoolAcad.MedicalIncident WHERE MedicalIncidentId = @EditId AND IsActive = 1)
    BEGIN SET @Result = N'Record not found.'; RETURN 1; END
    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.StudAdmnInfo WHERE StudentId = @StudentId) BEGIN SET @Result = N'Choose the student.'; RETURN 1; END
    IF @IncidentDateTime IS NULL OR @IncidentDateTime > DATEADD(MINUTE, 5, GETDATE()) BEGIN SET @Result = N'Give the date and time (not in the future).'; RETURN 1; END
    IF ISNULL(@Category, N'') NOT IN (N'Injury', N'Illness', N'Other') BEGIN SET @Result = N'Choose Injury, Illness or Other.'; RETURN 1; END
    SET @Issue = LTRIM(RTRIM(@Issue));
    IF ISNULL(@Issue, N'') = N'' BEGIN SET @Result = N'Say what the problem was (e.g. Fever, Fall).'; RETURN 1; END
    IF ISNULL(@Severity, N'') NOT IN (N'Minor', N'Moderate', N'Serious') BEGIN SET @Result = N'Choose how serious it was.'; RETURN 1; END
    IF ISNULL(@Outcome, N'') NOT IN (N'Back to class', N'Rested', N'Sent home', N'Hospital') BEGIN SET @Result = N'Choose what happened next (back to class, rested, sent home or hospital).'; RETURN 1; END
    IF @Temperature IS NOT NULL AND @Temperature NOT BETWEEN 90 AND 110 BEGIN SET @Result = N'Temperature in °F, between 90 and 110.'; RETURN 1; END
    IF @Outcome = N'Hospital' AND ISNULL(LTRIM(RTRIM(@HospitalName)), N'') = N'' BEGIN SET @Result = N'Give the hospital name.'; RETURN 1; END
    IF ISNULL(@Status, N'') NOT IN (N'Open', N'Closed') SET @Status = N'Open';
    IF ISNULL(@ParentInformed, 0) = 0 SELECT @ParentInformedAt = NULL, @InformedHow = NULL;
    ELSE IF @ParentInformedAt IS NULL SET @ParentInformedAt = GETDATE();

    IF ISNULL(@EditId, 0) = 0
        INSERT INTO SchoolAcad.MedicalIncident (StudentId, IncidentDateTime, Category, Issue, Place, Description, Severity, Temperature, Treatment, TreatedBy,
                    Outcome, HospitalName, ParentInformed, ParentInformedAt, InformedHow, ParentRemarks, FollowUp, Status, CreatedUserId, LoginId)
        VALUES (@StudentId, @IncidentDateTime, @Category, @Issue, NULLIF(LTRIM(RTRIM(@Place)), N''), NULLIF(LTRIM(RTRIM(@Description)), N''), @Severity, @Temperature,
                NULLIF(LTRIM(RTRIM(@Treatment)), N''), NULLIF(LTRIM(RTRIM(@TreatedBy)), N''), @Outcome, CASE WHEN @Outcome = N'Hospital' THEN LTRIM(RTRIM(@HospitalName)) END,
                ISNULL(@ParentInformed, 0), @ParentInformedAt, NULLIF(@InformedHow, N''), NULLIF(LTRIM(RTRIM(@ParentRemarks)), N''), NULLIF(LTRIM(RTRIM(@FollowUp)), N''),
                @Status, @CreatedUserId, @LoginId);
    ELSE
        UPDATE SchoolAcad.MedicalIncident SET StudentId = @StudentId, IncidentDateTime = @IncidentDateTime, Category = @Category, Issue = @Issue,
               Place = NULLIF(LTRIM(RTRIM(@Place)), N''), Description = NULLIF(LTRIM(RTRIM(@Description)), N''), Severity = @Severity, Temperature = @Temperature,
               Treatment = NULLIF(LTRIM(RTRIM(@Treatment)), N''), TreatedBy = NULLIF(LTRIM(RTRIM(@TreatedBy)), N''), Outcome = @Outcome,
               HospitalName = CASE WHEN @Outcome = N'Hospital' THEN LTRIM(RTRIM(@HospitalName)) END, ParentInformed = ISNULL(@ParentInformed, 0),
               ParentInformedAt = @ParentInformedAt, InformedHow = NULLIF(@InformedHow, N''), ParentRemarks = NULLIF(LTRIM(RTRIM(@ParentRemarks)), N''),
               FollowUp = NULLIF(LTRIM(RTRIM(@FollowUp)), N''), Status = @Status, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE MedicalIncidentId = @EditId;
    SET @Result = CASE WHEN ISNULL(@EditId, 0) = 0 THEN N'Medical record saved.' ELSE N'Medical record updated.' END;
    SET NOCOUNT OFF;
    RETURN 0;
END
GO
