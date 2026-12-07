/*=========================================================================================================
  Fees & Billing (phase 2): fine management (late fee rules + manual fines), scholarships and concessions with
  approval, due reports / due notices and the student fee ledger. Uses the tables of 33_Fees.sql.
  Decisions approved 2026-12-04:
    - Late fee: per day (or per week / flat) after the grace days (7 by default), with a cap. A fine is its own fee
      line (Source = 'Fine', head "Fines & Penalties"), one per late fee line; it only ever grows, never shrinks by
      itself. A fine is taken off with a waiver (reason needed), like any other fee line.
    - Scholarships / concessions reduce fee lines (FeeDemand.ConcessionAmount = sum of approved award lines).
      Up to the approval limit (Rs.5,000 by default) they apply at once; above it the Principal approves them.
      The person who asked cannot approve their own request.
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

/*--------------------------------------------------------------------------------------------------- tables */
IF OBJECT_ID(N'Fees.FeeSetting', N'U') IS NULL
    CREATE TABLE Fees.FeeSetting
    (
        SettingId          TINYINT        NOT NULL CONSTRAINT DF__FeesFeeSetting__Id DEFAULT 1,
        ApprovalLimit      DECIMAL(12,2)  NOT NULL CONSTRAINT DF__FeesFeeSetting__Limit DEFAULT 5000,
        FinesOnCollect     BIT            NOT NULL CONSTRAINT DF__FeesFeeSetting__OnCollect DEFAULT 1,
        LateFeeSubHeadId   INT            NULL,
        OtherFineSubHeadId INT            NULL,
        ModifiedUserId     SMALLINT       NULL,
        ModifiedDateTime   DATETIME       NULL,
        LoginId            BIGINT         NOT NULL CONSTRAINT DF__FeesFeeSetting__Login DEFAULT 0,
        CONSTRAINT PK__FeesFeeSetting PRIMARY KEY (SettingId),
        CONSTRAINT CK__FeesFeeSetting__One CHECK (SettingId = 1),
        CONSTRAINT CK__FeesFeeSetting__Limit CHECK (ApprovalLimit >= 0)
    );
GO
IF NOT EXISTS (SELECT 1 FROM Fees.FeeSetting) INSERT INTO Fees.FeeSetting (SettingId) VALUES (1);
GO
IF OBJECT_ID(N'Fees.FineRule', N'U') IS NULL
    CREATE TABLE Fees.FineRule
    (
        FineRuleId       SMALLINT       NOT NULL IDENTITY(1,1),
        RuleName         NVARCHAR(80)   NOT NULL,
        FeeHeadId        INT            NULL,           -- NULL = every fee (a rule for one fee wins over it)
        GraceDays        SMALLINT       NOT NULL DEFAULT 7,
        FineType         NVARCHAR(10)   NOT NULL DEFAULT N'PerDay',
        Amount           DECIMAL(12,2)  NOT NULL,
        MaxAmount        DECIMAL(12,2)  NULL,           -- the cap per fee line
        IsActive         BIT            NOT NULL DEFAULT 1,
        CreatedUserId    SMALLINT       NOT NULL,
        CreatedDateTime  DATETIME       NOT NULL DEFAULT GETDATE(),
        ModifiedUserId   SMALLINT       NULL,
        ModifiedDateTime DATETIME       NULL,
        LoginId          BIGINT         NOT NULL,
        CONSTRAINT PK__FeesFineRule PRIMARY KEY (FineRuleId),
        CONSTRAINT UQ__FeesFineRule__Name UNIQUE (RuleName),
        CONSTRAINT CK__FeesFineRule__Type CHECK (FineType IN (N'PerDay', N'PerWeek', N'Flat')),
        CONSTRAINT CK__FeesFineRule__Amount CHECK (Amount > 0 AND GraceDays >= 0 AND (MaxAmount IS NULL OR MaxAmount >= Amount)),
        CONSTRAINT FK__FeesFineRule__Head FOREIGN KEY (FeeHeadId) REFERENCES Fees.FeeHead(FeeHeadId)
    );
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX__FeesFineRule__Head')
    CREATE UNIQUE INDEX UX__FeesFineRule__Head ON Fees.FineRule (FeeHeadId) WHERE IsActive = 1;
GO
IF OBJECT_ID(N'Fees.Scholarship', N'U') IS NULL
    CREATE TABLE Fees.Scholarship
    (
        ScholarshipId    SMALLINT       NOT NULL IDENTITY(1,1),
        Name             NVARCHAR(100)  NOT NULL,
        Kind             NVARCHAR(12)   NOT NULL DEFAULT N'Concession',
        Sponsor          NVARCHAR(120)  NULL,
        CalcType         NVARCHAR(8)    NOT NULL DEFAULT N'Percent',
        Value            DECIMAL(12,2)  NOT NULL,
        FeeHeadIdsJson   NVARCHAR(400)  NULL,           -- [1,3] = only these fees; NULL = every fee (never fines)
        Description      NVARCHAR(300)  NULL,
        IsActive         BIT            NOT NULL DEFAULT 1,
        CreatedUserId    SMALLINT       NOT NULL,
        CreatedDateTime  DATETIME       NOT NULL DEFAULT GETDATE(),
        ModifiedUserId   SMALLINT       NULL,
        ModifiedDateTime DATETIME       NULL,
        LoginId          BIGINT         NOT NULL,
        CONSTRAINT PK__FeesScholarship PRIMARY KEY (ScholarshipId),
        CONSTRAINT UQ__FeesScholarship__Name UNIQUE (Name),
        CONSTRAINT CK__FeesScholarship__Kind CHECK (Kind IN (N'Scholarship', N'Concession')),
        CONSTRAINT CK__FeesScholarship__Calc CHECK ((CalcType = N'Percent' AND Value > 0 AND Value <= 100) OR (CalcType = N'Fixed' AND Value > 0))
    );
GO
IF OBJECT_ID(N'Fees.ScholarshipAward', N'U') IS NULL
    CREATE TABLE Fees.ScholarshipAward
    (
        AwardId          INT            NOT NULL IDENTITY(1,1),
        StudentId        INT            NOT NULL,
        FinYearId        SMALLINT       NOT NULL,
        ScholarshipId    SMALLINT       NOT NULL,
        CalcType         NVARCHAR(8)    NOT NULL,       -- copied from the scholarship when asked
        Value            DECIMAL(12,2)  NOT NULL,
        FeeHeadIdsJson   NVARCHAR(400)  NULL,
        Amount           DECIMAL(12,2)  NOT NULL,
        Remarks          NVARCHAR(300)  NULL,
        Status           NVARCHAR(10)   NOT NULL DEFAULT N'Pending',
        RequestedUserId  SMALLINT       NOT NULL,
        RequestedAt      DATETIME       NOT NULL DEFAULT GETDATE(),
        DecidedUserId    SMALLINT       NULL,
        DecidedAt        DATETIME       NULL,
        DecisionRemarks  NVARCHAR(300)  NULL,
        CancelReason     NVARCHAR(300)  NULL,
        CancelledUserId  SMALLINT       NULL,
        CancelledAt      DATETIME       NULL,
        LoginId          BIGINT         NOT NULL,
        CONSTRAINT PK__FeesScholarshipAward PRIMARY KEY (AwardId),
        CONSTRAINT CK__FeesScholarshipAward__Status CHECK (Status IN (N'Pending', N'Approved', N'Rejected', N'Cancelled')),
        CONSTRAINT FK__FeesScholarshipAward__Student FOREIGN KEY (StudentId) REFERENCES SchoolAcad.StudAdmnInfo(StudentId),
        CONSTRAINT FK__FeesScholarshipAward__Year FOREIGN KEY (FinYearId) REFERENCES Fees.FinancialYear(FinYearId),
        CONSTRAINT FK__FeesScholarshipAward__Scholarship FOREIGN KEY (ScholarshipId) REFERENCES Fees.Scholarship(ScholarshipId)
    );
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX__FeesScholarshipAward__Live')
    CREATE UNIQUE INDEX UX__FeesScholarshipAward__Live ON Fees.ScholarshipAward (StudentId, FinYearId, ScholarshipId) WHERE Status IN (N'Pending', N'Approved');
GO
IF OBJECT_ID(N'Fees.ScholarshipLine', N'U') IS NULL
    CREATE TABLE Fees.ScholarshipLine
    (
        AwardId          INT            NOT NULL,
        DemandId         INT            NOT NULL,
        Amount           DECIMAL(12,2)  NOT NULL,
        CONSTRAINT PK__FeesScholarshipLine PRIMARY KEY (AwardId, DemandId),
        CONSTRAINT CK__FeesScholarshipLine__Amount CHECK (Amount > 0),
        CONSTRAINT FK__FeesScholarshipLine__Award FOREIGN KEY (AwardId) REFERENCES Fees.ScholarshipAward(AwardId),
        CONSTRAINT FK__FeesScholarshipLine__Demand FOREIGN KEY (DemandId) REFERENCES Fees.FeeDemand(DemandId)
    );
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX__FeesScholarshipLine__Demand')
    CREATE INDEX IX__FeesScholarshipLine__Demand ON Fees.ScholarshipLine (DemandId) INCLUDE (Amount);
GO

/*---------------------------------------------------------------------------------------------- functions */
-- The late fee each overdue fee line has earned by @AsOn under its fine rule (a rule for the line's fee wins over
-- the rule for every fee), next to the fine already charged for it. Fines, closed years and paid lines are left out.
CREATE OR ALTER FUNCTION Fees.fnFineDue(@AsOn DATE)
RETURNS TABLE
AS RETURN
    SELECT B.DemandId, B.StudentId, B.FinYearId, B.ClassId, B.ClassSectionAllotmentId, B.FeeSubHeadId, B.DueDate, B.Balance,
           DATEDIFF(DAY, B.DueDate, @AsOn) AS DaysLate, L.LateDays,
           R.FineRuleId, R.RuleName, R.GraceDays, R.FineType, R.Amount AS RuleAmount, R.MaxAmount,
           C.Fine, ISNULL(F.Amount, 0) AS ExistingFine, F.DemandId AS FineDemandId, Y.ToDate AS YearEnd
    FROM Fees.fnDemandBalance() B
    INNER JOIN Fees.FeeDemand D ON D.DemandId = B.DemandId AND D.Source <> N'Fine'
    INNER JOIN Fees.FeeSubHead S ON S.FeeSubHeadId = B.FeeSubHeadId
    INNER JOIN Fees.FeeHead H ON H.FeeHeadId = S.FeeHeadId AND H.IsFine = 0
    INNER JOIN Fees.FinancialYear Y ON Y.FinYearId = B.FinYearId AND Y.IsClosed = 0
    CROSS APPLY (SELECT TOP 1 X.FineRuleId, X.RuleName, X.GraceDays, X.FineType, X.Amount, X.MaxAmount FROM Fees.FineRule X
                 WHERE X.IsActive = 1 AND (X.FeeHeadId = H.FeeHeadId OR X.FeeHeadId IS NULL)
                 ORDER BY CASE WHEN X.FeeHeadId IS NULL THEN 1 ELSE 0 END) R
    CROSS APPLY (SELECT DATEDIFF(DAY, B.DueDate, @AsOn) - R.GraceDays AS LateDays) L
    CROSS APPLY (SELECT CASE R.FineType WHEN N'Flat' THEN R.Amount
                                        WHEN N'PerWeek' THEN R.Amount * CEILING(L.LateDays / 7.0)
                                        ELSE R.Amount * L.LateDays END AS Raw) W
    CROSS APPLY (SELECT CAST(CASE WHEN R.MaxAmount IS NOT NULL AND W.Raw > R.MaxAmount THEN R.MaxAmount ELSE W.Raw END AS DECIMAL(12,2)) AS Fine) C
    LEFT JOIN Fees.FeeDemand F ON F.FineForDemandId = B.DemandId AND F.Status = N'Active'
    WHERE B.Balance > 0 AND L.LateDays > 0;
GO

/*=============================================================================================== settings */
IF OBJECT_ID(N'Fees.FetchFeeSetting', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.FetchFeeSetting AS SELECT 1'
GO
ALTER PROCEDURE [Fees].[FetchFeeSetting]
AS
BEGIN
    SET NOCOUNT ON;
    SELECT S.ApprovalLimit, S.FinesOnCollect, S.LateFeeSubHeadId, S.OtherFineSubHeadId,
           (SELECT COUNT(1) FROM Fees.FineRule WHERE IsActive = 1) AS ActiveRules
    FROM Fees.FeeSetting S;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Fees.MergeFeeSetting', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.MergeFeeSetting AS SELECT 1'
GO
ALTER PROCEDURE [Fees].[MergeFeeSetting]
(
      @ApprovalLimit DECIMAL(12,2), @FinesOnCollect BIT
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    IF @ApprovalLimit IS NULL OR @ApprovalLimit < 0 BEGIN SET @Result = N'Enter the approval limit (0 = every concession needs approval).'; RETURN 1; END
    UPDATE Fees.FeeSetting SET ApprovalLimit = @ApprovalLimit, FinesOnCollect = ISNULL(@FinesOnCollect, 1),
           ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId;
    SET @Result = N'Settings saved.';
    RETURN 0;
END
GO

/*================================================================================================== fines */
IF OBJECT_ID(N'Fees.EnsureFineHeads', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.EnsureFineHeads AS SELECT 1'
GO
-- Makes the "Fines & Penalties" fee with its "Late Fee Fine" and "Other Fine" sub-fees the first time they are needed.
ALTER PROCEDURE [Fees].[EnsureFineHeads] ( @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @LateSub INT = NULL OUTPUT, @OtherSub INT = NULL OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT @LateSub = LateFeeSubHeadId, @OtherSub = OtherFineSubHeadId FROM Fees.FeeSetting;
    IF EXISTS (SELECT 1 FROM Fees.FeeSubHead WHERE FeeSubHeadId = @LateSub) AND EXISTS (SELECT 1 FROM Fees.FeeSubHead WHERE FeeSubHeadId = @OtherSub) RETURN 0;
    DECLARE @HeadId INT = (SELECT TOP 1 FeeHeadId FROM Fees.FeeHead WHERE IsFine = 1 ORDER BY FeeHeadId);
    IF @HeadId IS NULL
    BEGIN
        DECLARE @Name NVARCHAR(80) = N'Fines & Penalties', @Code NVARCHAR(10) = N'FINE';
        IF EXISTS (SELECT 1 FROM Fees.FeeHead WHERE HeadName = @Name) SET @Name = N'Fines & Penalties (late fee)';
        IF EXISTS (SELECT 1 FROM Fees.FeeHead WHERE HeadCode = @Code) SET @Code = N'FINES';
        IF EXISTS (SELECT 1 FROM Fees.FeeHead WHERE HeadCode = @Code) SET @Code = N'LATEFINE';
        INSERT INTO Fees.FeeHead (HeadName, HeadCode, Color, DisplayOrder, IsActive, IsFine, CreatedUserId, LoginId)
        VALUES (@Name, @Code, N'#dc2626', 99, 1, 1, @CreatedUserId, @LoginId);
        SET @HeadId = SCOPE_IDENTITY();
    END
    IF NOT EXISTS (SELECT 1 FROM Fees.FeeSubHead WHERE FeeSubHeadId = @LateSub)
    BEGIN
        SET @LateSub = (SELECT FeeSubHeadId FROM Fees.FeeSubHead WHERE FeeHeadId = @HeadId AND SubHeadName = N'Late Fee Fine');
        IF @LateSub IS NULL
        BEGIN
            INSERT INTO Fees.FeeSubHead (FeeHeadId, SubHeadName, IsRefundable, DisplayOrder, IsActive, CreatedUserId, LoginId) VALUES (@HeadId, N'Late Fee Fine', 0, 1, 1, @CreatedUserId, @LoginId);
            SET @LateSub = SCOPE_IDENTITY();
        END
    END
    IF NOT EXISTS (SELECT 1 FROM Fees.FeeSubHead WHERE FeeSubHeadId = @OtherSub)
    BEGIN
        SET @OtherSub = (SELECT FeeSubHeadId FROM Fees.FeeSubHead WHERE FeeHeadId = @HeadId AND SubHeadName = N'Other Fine');
        IF @OtherSub IS NULL
        BEGIN
            INSERT INTO Fees.FeeSubHead (FeeHeadId, SubHeadName, IsRefundable, DisplayOrder, IsActive, CreatedUserId, LoginId) VALUES (@HeadId, N'Other Fine', 0, 2, 1, @CreatedUserId, @LoginId);
            SET @OtherSub = SCOPE_IDENTITY();
        END
    END
    UPDATE Fees.FeeSetting SET LateFeeSubHeadId = @LateSub, OtherFineSubHeadId = @OtherSub;
    RETURN 0;
END
GO

IF OBJECT_ID(N'Fees.FetchFineRule', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.FetchFineRule AS SELECT 1'
GO
ALTER PROCEDURE [Fees].[FetchFineRule]
AS
BEGIN
    SET NOCOUNT ON;
    SELECT R.FineRuleId, R.RuleName, R.FeeHeadId, ISNULL(H.HeadName, N'Every fee') AS HeadName, H.Color, R.GraceDays, R.FineType, R.Amount, R.MaxAmount, R.IsActive,
           (SELECT COUNT(1) FROM Fees.FeeDemand D WHERE D.Source = N'Fine' AND D.Status = N'Active' AND D.FineForDemandId IS NOT NULL) AS FinesCharged
    FROM Fees.FineRule R LEFT JOIN Fees.FeeHead H ON H.FeeHeadId = R.FeeHeadId
    ORDER BY R.IsActive DESC, CASE WHEN R.FeeHeadId IS NULL THEN 0 ELSE 1 END, H.DisplayOrder, R.RuleName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Fees.MergeFineRule', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.MergeFineRule AS SELECT 1'
GO
ALTER PROCEDURE [Fees].[MergeFineRule]
(
      @EditId SMALLINT = 0, @RuleName NVARCHAR(80), @FeeHeadId INT = NULL, @GraceDays SMALLINT = 7, @FineType NVARCHAR(10) = N'PerDay'
    , @Amount DECIMAL(12,2), @MaxAmount DECIMAL(12,2) = NULL, @IsActive BIT = 1
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @RuleName = LTRIM(RTRIM(ISNULL(@RuleName, N''))); SET @EditId = ISNULL(@EditId, 0);
    IF @FeeHeadId = 0 SET @FeeHeadId = NULL;
    IF @MaxAmount = 0 SET @MaxAmount = NULL;
    IF LEN(@RuleName) < 3 BEGIN SET @Result = N'Enter the rule name, e.g. Late fee after 7 days.'; RETURN 1; END
    IF @FineType NOT IN (N'PerDay', N'PerWeek', N'Flat') BEGIN SET @Result = N'Choose how the fine is counted.'; RETURN 1; END
    IF ISNULL(@Amount, 0) <= 0 BEGIN SET @Result = N'Enter the fine amount.'; RETURN 1; END
    IF ISNULL(@GraceDays, -1) < 0 OR @GraceDays > 365 BEGIN SET @Result = N'Grace days: 0 to 365.'; RETURN 1; END
    IF @MaxAmount IS NOT NULL AND @MaxAmount < @Amount BEGIN SET @Result = N'The cap cannot be less than the fine amount.'; RETURN 1; END
    IF @FeeHeadId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM Fees.FeeHead WHERE FeeHeadId = @FeeHeadId AND IsFine = 0)
    BEGIN SET @Result = N'Choose the fee (or every fee).'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM Fees.FineRule WHERE RuleName = @RuleName AND FineRuleId <> @EditId) BEGIN SET @Result = N'A rule with this name already exists.'; RETURN 1; END
    IF ISNULL(@IsActive, 1) = 1 AND EXISTS (SELECT 1 FROM Fees.FineRule WHERE IsActive = 1 AND FineRuleId <> @EditId AND ((FeeHeadId IS NULL AND @FeeHeadId IS NULL) OR FeeHeadId = @FeeHeadId))
    BEGIN SET @Result = CASE WHEN @FeeHeadId IS NULL THEN N'There is already an active rule for every fee. Edit it, or switch it off first.'
                             ELSE N'There is already an active rule for this fee. Edit it, or switch it off first.' END; RETURN 1; END
    IF @EditId = 0
    BEGIN
        INSERT INTO Fees.FineRule (RuleName, FeeHeadId, GraceDays, FineType, Amount, MaxAmount, IsActive, CreatedUserId, LoginId)
        VALUES (@RuleName, @FeeHeadId, @GraceDays, @FineType, @Amount, @MaxAmount, ISNULL(@IsActive, 1), @CreatedUserId, @LoginId);
        SET @Result = CONCAT(N'Fine rule "', @RuleName, N'" added.');
    END
    ELSE
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM Fees.FineRule WHERE FineRuleId = @EditId) BEGIN SET @Result = N'Rule not found.'; RETURN 1; END
        UPDATE Fees.FineRule SET RuleName = @RuleName, FeeHeadId = @FeeHeadId, GraceDays = @GraceDays, FineType = @FineType, Amount = @Amount, MaxAmount = @MaxAmount,
               IsActive = ISNULL(@IsActive, 1), ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE FineRuleId = @EditId;
        SET @Result = CONCAT(N'Fine rule "', @RuleName, N'" updated. Fines already charged stay as they are.');
    END
    RETURN 0;
END
GO

IF OBJECT_ID(N'Fees.FetchFinePreview', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.FetchFinePreview AS SELECT 1'
GO
-- Every overdue fee line that earns a late fee by @AsOn: what the fine should be, what is already charged, what would be added.
ALTER PROCEDURE [Fees].[FetchFinePreview] ( @AsOn DATE = NULL, @ClassId INT = NULL, @StudentId INT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SET @AsOn = ISNULL(@AsOn, CAST(GETDATE() AS DATE));
    SELECT F.DemandId, F.StudentId, CONCAT_WS(N' ', S.FirstName, S.MiddleName, S.LastName) AS StudentName, S.AdmissionNo,
           CONCAT(CM.ClassName, N' - ', SM.SectionName) AS ClassSectionName, CM.DisplayOrder AS ClassOrder, E.RollNo,
           H.HeadName, H.Color, SH.SubHeadName, F.DueDate, F.Balance, F.DaysLate, F.LateDays, F.GraceDays, F.RuleName, F.FineType, F.RuleAmount, F.MaxAmount,
           F.Fine, F.ExistingFine, CAST(CASE WHEN F.Fine > F.ExistingFine THEN F.Fine - F.ExistingFine ELSE 0 END AS DECIMAL(12,2)) AS ToAdd
    FROM Fees.fnFineDue(@AsOn) F
    INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = F.StudentId AND S.StudentStatus = N'Active'
    INNER JOIN Fees.FeeSubHead SH ON SH.FeeSubHeadId = F.FeeSubHeadId
    INNER JOIN Fees.FeeHead H ON H.FeeHeadId = SH.FeeHeadId
    LEFT JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = F.ClassId
    LEFT JOIN SchoolAcad.ClassSectionAllotment CS ON CS.ClassSectionAllotmentId = F.ClassSectionAllotmentId
    LEFT JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CS.SectionId
    OUTER APPLY (SELECT TOP 1 X.RollNo FROM SchoolAcad.StudentClassEnrollment X WHERE X.StudentId = F.StudentId ORDER BY X.IsCurrent DESC, X.AcadYearId DESC) E
    WHERE (@ClassId IS NULL OR F.ClassId = @ClassId) AND (@StudentId IS NULL OR F.StudentId = @StudentId)
    ORDER BY CM.DisplayOrder, SM.SectionName, E.RollNo, StudentName, F.DueDate;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Fees.MergeFineApply', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.MergeFineApply AS SELECT 1'
GO
-- Charges the late fee earned by @AsOn: adds a fine line per late fee line, or raises the one already there (never lowers it).
ALTER PROCEDURE [Fees].[MergeFineApply]
(
      @AsOn DATE = NULL, @ClassId INT = NULL, @StudentId INT = NULL
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Added INT = 0 OUTPUT, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @Today DATE = CAST(GETDATE() AS DATE);
    SET @AsOn = ISNULL(@AsOn, @Today); SET @Added = 0;
    IF @AsOn > @Today BEGIN SET @Result = N'Late fee cannot be charged for a future date.'; RETURN 1; END
    IF NOT EXISTS (SELECT 1 FROM Fees.FineRule WHERE IsActive = 1) BEGIN SET @Result = N'Add a fine rule first.'; RETURN 1; END
    DECLARE @LateSub INT, @OtherSub INT, @Rc INT;
    DECLARE @T TABLE (DemandId INT PRIMARY KEY, StudentId INT, FinYearId SMALLINT, ClassId INT, Csa INT, YearEnd DATE, Fine DECIMAL(12,2), Existing DECIMAL(12,2), FineDemandId INT, Reason NVARCHAR(300));
    BEGIN TRAN;
    EXEC @Rc = sp_getapplock @Resource = N'fees-receipt', @LockMode = N'Exclusive', @LockTimeout = 15000;
    IF @Rc < 0 BEGIN ROLLBACK; SET @Result = N'The fee counter is busy. Try again.'; RETURN 1; END
    EXEC Fees.EnsureFineHeads @CreatedUserId, @LoginId, @LateSub OUTPUT, @OtherSub OUTPUT;
    INSERT INTO @T (DemandId, StudentId, FinYearId, ClassId, Csa, YearEnd, Fine, Existing, FineDemandId, Reason)
    SELECT F.DemandId, F.StudentId, F.FinYearId, F.ClassId, F.ClassSectionAllotmentId, F.YearEnd, F.Fine, F.ExistingFine, F.FineDemandId,
           CONCAT(N'Late fee: ', CASE WHEN H.HeadName = SH.SubHeadName THEN H.HeadName ELSE CONCAT(H.HeadName, N' ', SH.SubHeadName) END, N' due ', FORMAT(F.DueDate, N'dd/MM/yyyy'), N', ', F.DaysLate, N' days late')
    FROM Fees.fnFineDue(@AsOn) F
    INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = F.StudentId AND S.StudentStatus = N'Active'
    INNER JOIN Fees.FeeSubHead SH ON SH.FeeSubHeadId = F.FeeSubHeadId
    INNER JOIN Fees.FeeHead H ON H.FeeHeadId = SH.FeeHeadId
    WHERE F.Fine > F.ExistingFine AND (@ClassId IS NULL OR F.ClassId = @ClassId) AND (@StudentId IS NULL OR F.StudentId = @StudentId);
    UPDATE D SET Amount = T.Fine, FineReason = T.Reason, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
    FROM Fees.FeeDemand D INNER JOIN @T T ON T.FineDemandId = D.DemandId;
    INSERT INTO Fees.FeeDemand (StudentId, FinYearId, FeeSubHeadId, ClassId, ClassSectionAllotmentId, DueDate, Amount, Source, FineForDemandId, FineReason, CreatedUserId, LoginId)
    SELECT StudentId, FinYearId, @LateSub, ClassId, Csa, CASE WHEN @AsOn > YearEnd THEN YearEnd ELSE @AsOn END, Fine, N'Fine', DemandId, Reason, @CreatedUserId, @LoginId
    FROM @T WHERE FineDemandId IS NULL;
    COMMIT;
    DECLARE @Sum DECIMAL(12,2), @Students INT;
    SELECT @Added = COUNT(1), @Sum = ISNULL(SUM(Fine - Existing), 0), @Students = COUNT(DISTINCT StudentId) FROM @T;
    SET @Result = CASE WHEN @Added = 0 THEN N'No new late fee: nothing more is overdue past the grace days.'
                       ELSE CONCAT(N'₹', FORMAT(@Sum, N'N0', N'en-IN'), N' late fee charged on ', @Added, N' fee line', CASE WHEN @Added = 1 THEN N'' ELSE N's' END,
                                   N' (', @Students, N' student', CASE WHEN @Students = 1 THEN N'' ELSE N's' END, N').') END;
    RETURN 0;
END
GO

IF OBJECT_ID(N'Fees.MergeFineManual', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.MergeFineManual AS SELECT 1'
GO
-- Any other fine (lost book, damage, ...) for one student, in the current financial year.
ALTER PROCEDURE [Fees].[MergeFineManual]
(
      @StudentId INT, @Amount DECIMAL(12,2), @Reason NVARCHAR(300), @DueDate DATE = NULL
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    SET @Reason = LTRIM(RTRIM(ISNULL(@Reason, N''))); SET @DueDate = ISNULL(@DueDate, CAST(GETDATE() AS DATE));
    DECLARE @FinYearId SMALLINT, @Closed BIT, @ClassId INT, @Csa INT, @LateSub INT, @OtherSub INT;
    SELECT @FinYearId = FinYearId, @Closed = IsClosed FROM Fees.fnYearOf(@DueDate);
    SELECT TOP 1 @Csa = E.ClassSectionAllotmentId, @ClassId = CS.ClassId FROM SchoolAcad.StudentClassEnrollment E
    INNER JOIN SchoolAcad.ClassSectionAllotment CS ON CS.ClassSectionAllotmentId = E.ClassSectionAllotmentId WHERE E.StudentId = @StudentId ORDER BY E.IsCurrent DESC, E.AcadYearId DESC;
    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.StudAdmnInfo WHERE StudentId = @StudentId) BEGIN SET @Result = N'Choose the student.'; RETURN 1; END
    IF @FinYearId IS NULL BEGIN SET @Result = N'No financial year covers that date. Add it in Financial Year.'; RETURN 1; END
    IF @Closed = 1 BEGIN SET @Result = N'That financial year is closed.'; RETURN 1; END
    IF @ClassId IS NULL BEGIN SET @Result = N'The student has no class.'; RETURN 1; END
    IF ISNULL(@Amount, 0) <= 0 BEGIN SET @Result = N'Enter the fine amount.'; RETURN 1; END
    IF LEN(@Reason) < 5 BEGIN SET @Result = N'Give the reason for the fine (at least 5 characters).'; RETURN 1; END
    BEGIN TRAN;
    EXEC Fees.EnsureFineHeads @CreatedUserId, @LoginId, @LateSub OUTPUT, @OtherSub OUTPUT;
    INSERT INTO Fees.FeeDemand (StudentId, FinYearId, FeeSubHeadId, ClassId, ClassSectionAllotmentId, DueDate, Amount, Source, FineReason, CreatedUserId, LoginId)
    VALUES (@StudentId, @FinYearId, @OtherSub, @ClassId, @Csa, @DueDate, @Amount, N'Fine', @Reason, @CreatedUserId, @LoginId);
    COMMIT;
    SET @Result = CONCAT(N'Fine of ₹', FORMAT(@Amount, N'N2', N'en-IN'), N' added. It is collected at the fee counter.');
    RETURN 0;
END
GO

IF OBJECT_ID(N'Fees.MergeFineWaive', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.MergeFineWaive AS SELECT 1'
GO
-- Waives a fine (part or all, with a reason); 0 removes the waiver. Only fine lines.
ALTER PROCEDURE [Fees].[MergeFineWaive]
(
      @DemandId INT, @WaivedAmount DECIMAL(12,2), @Reason NVARCHAR(300)
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    IF NOT EXISTS (SELECT 1 FROM Fees.FeeDemand WHERE DemandId = @DemandId AND Source = N'Fine' AND Status = N'Active') BEGIN SET @Result = N'Fine not found.'; RETURN 1; END
    DECLARE @Rc INT;
    EXEC @Rc = Fees.MergeFeeDemandWaive @DemandId = @DemandId, @WaivedAmount = @WaivedAmount, @Reason = @Reason, @CreatedUserId = @CreatedUserId, @LoginId = @LoginId, @Result = @Result OUTPUT;
    RETURN @Rc;
END
GO

IF OBJECT_ID(N'Fees.FetchFines', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.FetchFines AS SELECT 1'
GO
-- Fines charged in a financial year (late fees and other fines) with what is paid / waived / still due.
ALTER PROCEDURE [Fees].[FetchFines] ( @FinYearId SMALLINT, @ClassId INT = NULL, @OpenOnly BIT = 0 )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT B.DemandId, B.StudentId, CONCAT_WS(N' ', S.FirstName, S.MiddleName, S.LastName) AS StudentName, S.AdmissionNo,
           CONCAT(CM.ClassName, N' - ', SM.SectionName) AS ClassSectionName, CM.DisplayOrder AS ClassOrder,
           SH.SubHeadName, CASE WHEN D.FineForDemandId IS NULL THEN N'Other' ELSE N'Late fee' END AS FineKind, D.FineReason,
           B.DueDate, B.Amount, B.ConcessionAmount, B.WaivedAmount, D.WaiveReason, B.Paid, B.Balance,
           D.CreatedDateTime, ISNULL(U.DisplayName, U.UserName) AS AddedBy
    FROM Fees.fnDemandBalance() B
    INNER JOIN Fees.FeeDemand D ON D.DemandId = B.DemandId AND D.Source = N'Fine'
    INNER JOIN Fees.FeeSubHead SH ON SH.FeeSubHeadId = B.FeeSubHeadId
    INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = B.StudentId
    LEFT JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = B.ClassId
    LEFT JOIN SchoolAcad.ClassSectionAllotment CS ON CS.ClassSectionAllotmentId = B.ClassSectionAllotmentId
    LEFT JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CS.SectionId
    LEFT JOIN HR.Users U ON U.UserId = D.CreatedUserId
    WHERE B.FinYearId = @FinYearId AND (@ClassId IS NULL OR B.ClassId = @ClassId) AND (ISNULL(@OpenOnly, 0) = 0 OR B.Balance > 0)
    ORDER BY D.CreatedDateTime DESC, B.DemandId DESC;
    SET NOCOUNT OFF;
END
GO

/*=========================================================================================== scholarships */
IF OBJECT_ID(N'Fees.FetchScholarship', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.FetchScholarship AS SELECT 1'
GO
ALTER PROCEDURE [Fees].[FetchScholarship] ( @ActiveOnly BIT = 0 )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Fy SMALLINT = (SELECT TOP 1 FinYearId FROM Fees.FinancialYear WHERE IsCurrent = 1);
    SELECT C.ScholarshipId, C.Name, C.Kind, C.Sponsor, C.CalcType, C.Value, C.FeeHeadIdsJson, C.Description, C.IsActive,
           ISNULL((SELECT STRING_AGG(H.HeadName, N', ') WITHIN GROUP (ORDER BY H.DisplayOrder) FROM Fees.FeeHead H
                   WHERE H.FeeHeadId IN (SELECT TRY_CAST(J.value AS INT) FROM OPENJSON(C.FeeHeadIdsJson) J)), N'Every fee') AS HeadNames,
           (SELECT COUNT(1) FROM Fees.ScholarshipAward A WHERE A.ScholarshipId = C.ScholarshipId AND A.FinYearId = @Fy AND A.Status = N'Approved') AS Students,
           (SELECT ISNULL(SUM(A.Amount), 0) FROM Fees.ScholarshipAward A WHERE A.ScholarshipId = C.ScholarshipId AND A.FinYearId = @Fy AND A.Status = N'Approved') AS AmountThisYear,
           (SELECT COUNT(1) FROM Fees.ScholarshipAward A WHERE A.ScholarshipId = C.ScholarshipId AND A.Status = N'Pending') AS Pending
    FROM Fees.Scholarship C
    WHERE ISNULL(@ActiveOnly, 0) = 0 OR C.IsActive = 1
    ORDER BY C.IsActive DESC, C.Kind DESC, C.Name;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Fees.MergeScholarship', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.MergeScholarship AS SELECT 1'
GO
ALTER PROCEDURE [Fees].[MergeScholarship]
(
      @EditId SMALLINT = 0, @Name NVARCHAR(100), @Kind NVARCHAR(12) = N'Concession', @Sponsor NVARCHAR(120) = NULL
    , @CalcType NVARCHAR(8) = N'Percent', @Value DECIMAL(12,2), @FeeHeadIdsJson NVARCHAR(400) = NULL, @Description NVARCHAR(300) = NULL, @IsActive BIT = 1
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @Name = LTRIM(RTRIM(ISNULL(@Name, N''))); SET @EditId = ISNULL(@EditId, 0);
    SET @Sponsor = NULLIF(LTRIM(RTRIM(@Sponsor)), N''); SET @Description = NULLIF(LTRIM(RTRIM(@Description)), N'');
    IF LEN(@Name) < 3 BEGIN SET @Result = N'Enter the name, e.g. Sibling Concession or Merit Scholarship.'; RETURN 1; END
    IF @Kind NOT IN (N'Scholarship', N'Concession') BEGIN SET @Result = N'Choose Scholarship or Concession.'; RETURN 1; END
    IF @CalcType NOT IN (N'Percent', N'Fixed') BEGIN SET @Result = N'Choose a percentage or a fixed amount.'; RETURN 1; END
    IF ISNULL(@Value, 0) <= 0 OR (@CalcType = N'Percent' AND @Value > 100)
    BEGIN SET @Result = CASE WHEN @CalcType = N'Percent' THEN N'Enter the percentage (1 to 100).' ELSE N'Enter the amount.' END; RETURN 1; END
    -- fee list: a JSON array of fee ids; empty = every fee
    IF @FeeHeadIdsJson IS NOT NULL AND (ISJSON(@FeeHeadIdsJson) = 0 OR NOT EXISTS (SELECT 1 FROM OPENJSON(@FeeHeadIdsJson))) SET @FeeHeadIdsJson = NULL;
    IF @FeeHeadIdsJson IS NOT NULL AND EXISTS (SELECT 1 FROM OPENJSON(@FeeHeadIdsJson) J LEFT JOIN Fees.FeeHead H ON H.FeeHeadId = TRY_CAST(J.value AS INT) AND H.IsFine = 0 WHERE H.FeeHeadId IS NULL)
    BEGIN SET @Result = N'Choose the fees it reduces (fines cannot be chosen).'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM Fees.Scholarship WHERE Name = @Name AND ScholarshipId <> @EditId) BEGIN SET @Result = N'One with this name already exists.'; RETURN 1; END
    IF @EditId = 0
    BEGIN
        INSERT INTO Fees.Scholarship (Name, Kind, Sponsor, CalcType, Value, FeeHeadIdsJson, Description, IsActive, CreatedUserId, LoginId)
        VALUES (@Name, @Kind, @Sponsor, @CalcType, @Value, @FeeHeadIdsJson, @Description, ISNULL(@IsActive, 1), @CreatedUserId, @LoginId);
        SET @Result = CONCAT(@Name, N' added. Now give it to students.');
    END
    ELSE
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM Fees.Scholarship WHERE ScholarshipId = @EditId) BEGIN SET @Result = N'Not found.'; RETURN 1; END
        UPDATE Fees.Scholarship SET Name = @Name, Kind = @Kind, Sponsor = @Sponsor, CalcType = @CalcType, Value = @Value, FeeHeadIdsJson = @FeeHeadIdsJson,
               Description = @Description, IsActive = ISNULL(@IsActive, 1), ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE ScholarshipId = @EditId;
        SET @Result = CONCAT(@Name, N' updated. Students who already have it keep what they were given.');
    END
    RETURN 0;
END
GO

IF OBJECT_ID(N'Fees.CalcScholarshipLines', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.CalcScholarshipLines AS SELECT 1'
GO
-- How a scholarship would reduce a student's fee lines of a year: a percentage of each chosen line (never more than
-- what is still due on it), or a fixed amount spread over the chosen lines, earliest due first. Fines are never reduced.
ALTER PROCEDURE [Fees].[CalcScholarshipLines] ( @StudentId INT, @FinYearId SMALLINT, @CalcType NVARCHAR(8), @Value DECIMAL(12,2), @FeeHeadIdsJson NVARCHAR(400) = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    ;WITH E AS (
        SELECT B.DemandId, H.HeadName, H.Color, S.SubHeadName, B.DueDate, B.Amount AS LineAmount, B.Balance, H.DisplayOrder AS HO, S.DisplayOrder AS SO
        FROM Fees.fnDemandBalance() B
        INNER JOIN Fees.FeeDemand D ON D.DemandId = B.DemandId AND D.Source <> N'Fine'
        INNER JOIN Fees.FeeSubHead S ON S.FeeSubHeadId = B.FeeSubHeadId
        INNER JOIN Fees.FeeHead H ON H.FeeHeadId = S.FeeHeadId AND H.IsFine = 0
        WHERE B.StudentId = @StudentId AND B.FinYearId = @FinYearId AND B.Balance > 0
          AND (@FeeHeadIdsJson IS NULL OR H.FeeHeadId IN (SELECT TRY_CAST(J.value AS INT) FROM OPENJSON(@FeeHeadIdsJson) J))
    ), R AS (
        SELECT E.*, SUM(E.Balance) OVER (ORDER BY E.DueDate, E.HO, E.SO, E.DemandId ROWS UNBOUNDED PRECEDING) - E.Balance AS Before,
               ROUND(E.LineAmount * @Value / 100, 0) AS Pct
        FROM E
    )
    SELECT DemandId, HeadName, Color, SubHeadName, DueDate, LineAmount, Balance,
           CAST(CASE WHEN @CalcType = N'Percent' THEN CASE WHEN Pct > Balance THEN Balance ELSE Pct END
                     WHEN @Value - Before <= 0 THEN 0
                     WHEN @Value - Before >= Balance THEN Balance
                     ELSE @Value - Before END AS DECIMAL(12,2)) AS Amount
    FROM R
    ORDER BY DueDate, HO, SO, DemandId;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Fees.FetchScholarshipPreview', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.FetchScholarshipPreview AS SELECT 1'
GO
ALTER PROCEDURE [Fees].[FetchScholarshipPreview] ( @StudentId INT, @FinYearId SMALLINT, @ScholarshipId SMALLINT )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @CalcType NVARCHAR(8), @Value DECIMAL(12,2), @Heads NVARCHAR(400);
    SELECT @CalcType = CalcType, @Value = Value, @Heads = FeeHeadIdsJson FROM Fees.Scholarship WHERE ScholarshipId = @ScholarshipId;
    IF @CalcType IS NULL SET @CalcType = N'Fixed';
    EXEC Fees.CalcScholarshipLines @StudentId, @FinYearId, @CalcType, @Value, @Heads;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Fees.SyncConcession', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.SyncConcession AS SELECT 1'
GO
-- Sets ConcessionAmount on the fee lines of an award to the total of all approved awards on each line.
ALTER PROCEDURE [Fees].[SyncConcession] ( @AwardId INT, @CreatedUserId SMALLINT, @LoginId BIGINT = 0 )
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE D SET ConcessionAmount = ISNULL(X.Total, 0), ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
    FROM Fees.FeeDemand D
    OUTER APPLY (SELECT SUM(L.Amount) AS Total FROM Fees.ScholarshipLine L INNER JOIN Fees.ScholarshipAward A ON A.AwardId = L.AwardId AND A.Status = N'Approved'
                 WHERE L.DemandId = D.DemandId) X
    WHERE D.DemandId IN (SELECT DemandId FROM Fees.ScholarshipLine WHERE AwardId = @AwardId)
      AND D.ConcessionAmount <> ISNULL(X.Total, 0);
END
GO

IF OBJECT_ID(N'Fees.MergeScholarshipAward', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.MergeScholarshipAward AS SELECT 1'
GO
-- Gives a scholarship / concession to a student for a year. Up to the approval limit (or when the user may approve)
-- it is applied at once; above it, it waits for the Principal's approval.
ALTER PROCEDURE [Fees].[MergeScholarshipAward]
(
      @StudentId INT, @FinYearId SMALLINT, @ScholarshipId SMALLINT, @Remarks NVARCHAR(300) = NULL, @CanApprove BIT = 0
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @AwardId INT = NULL OUTPUT, @Status NVARCHAR(10) = NULL OUTPUT, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    SET @Remarks = NULLIF(LTRIM(RTRIM(@Remarks)), N'');
    DECLARE @Name NVARCHAR(100), @CalcType NVARCHAR(8), @Value DECIMAL(12,2), @Heads NVARCHAR(400), @Active BIT, @Closed BIT, @Limit DECIMAL(12,2), @Total DECIMAL(12,2), @Rc INT;
    SELECT @Name = Name, @CalcType = CalcType, @Value = Value, @Heads = FeeHeadIdsJson, @Active = IsActive FROM Fees.Scholarship WHERE ScholarshipId = @ScholarshipId;
    SELECT @Closed = IsClosed FROM Fees.FinancialYear WHERE FinYearId = @FinYearId;
    SELECT @Limit = ApprovalLimit FROM Fees.FeeSetting;
    IF @Name IS NULL OR @Active = 0 BEGIN SET @Result = N'Choose the scholarship / concession.'; RETURN 1; END
    IF @Closed IS NULL BEGIN SET @Result = N'Choose the financial year.'; RETURN 1; END
    IF @Closed = 1 BEGIN SET @Result = N'That financial year is closed.'; RETURN 1; END
    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.StudAdmnInfo WHERE StudentId = @StudentId) BEGIN SET @Result = N'Choose the student.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM Fees.ScholarshipAward WHERE StudentId = @StudentId AND FinYearId = @FinYearId AND ScholarshipId = @ScholarshipId AND Status IN (N'Pending', N'Approved'))
    BEGIN SET @Result = CONCAT(N'The student already has ', @Name, N' for this year (or it is waiting for approval).'); RETURN 1; END
    CREATE TABLE #L (DemandId INT PRIMARY KEY, HeadName NVARCHAR(80), Color NVARCHAR(9), SubHeadName NVARCHAR(80), DueDate DATE, LineAmount DECIMAL(12,2), Balance DECIMAL(12,2), Amount DECIMAL(12,2));
    BEGIN TRAN;
    EXEC @Rc = sp_getapplock @Resource = N'fees-receipt', @LockMode = N'Exclusive', @LockTimeout = 15000;
    IF @Rc < 0 BEGIN ROLLBACK; SET @Result = N'The fee counter is busy. Try again.'; RETURN 1; END
    INSERT INTO #L EXEC Fees.CalcScholarshipLines @StudentId, @FinYearId, @CalcType, @Value, @Heads;
    SELECT @Total = ISNULL(SUM(Amount), 0) FROM #L;
    IF @Total <= 0 BEGIN ROLLBACK; SET @Result = N'Nothing is due on these fees for that year, so there is nothing to reduce.'; RETURN 1; END
    SET @Status = CASE WHEN ISNULL(@CanApprove, 0) = 1 OR @Total <= @Limit THEN N'Approved' ELSE N'Pending' END;
    INSERT INTO Fees.ScholarshipAward (StudentId, FinYearId, ScholarshipId, CalcType, Value, FeeHeadIdsJson, Amount, Remarks, Status, RequestedUserId,
                                      DecidedUserId, DecidedAt, DecisionRemarks, LoginId)
    VALUES (@StudentId, @FinYearId, @ScholarshipId, @CalcType, @Value, @Heads, @Total, @Remarks, @Status, @CreatedUserId,
            CASE WHEN @Status = N'Approved' THEN @CreatedUserId END, CASE WHEN @Status = N'Approved' THEN GETDATE() END,
            CASE WHEN @Status = N'Approved' THEN CASE WHEN @Total <= @Limit THEN N'Within the approval limit' ELSE N'Given by an approver' END END, @LoginId);
    SET @AwardId = SCOPE_IDENTITY();
    INSERT INTO Fees.ScholarshipLine (AwardId, DemandId, Amount) SELECT @AwardId, DemandId, Amount FROM #L WHERE Amount > 0;
    IF @Status = N'Approved' EXEC Fees.SyncConcession @AwardId, @CreatedUserId, @LoginId;
    COMMIT;
    SET @Result = CASE WHEN @Status = N'Approved' THEN CONCAT(@Name, N' of ₹', FORMAT(@Total, N'N2', N'en-IN'), N' applied. The student''s fees are reduced.')
                       ELSE CONCAT(N'₹', FORMAT(@Total, N'N2', N'en-IN'), N' is above the approval limit (₹', FORMAT(@Limit, N'N0', N'en-IN'), N'), so it is sent to the Principal for approval.') END;
    RETURN 0;
END
GO

IF OBJECT_ID(N'Fees.MergeScholarshipDecision', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.MergeScholarshipDecision AS SELECT 1'
GO
-- Approves (the amount is worked out again on today's dues and applied) or rejects a request waiting for approval.
ALTER PROCEDURE [Fees].[MergeScholarshipDecision]
(
      @AwardId INT, @Approve BIT, @Remarks NVARCHAR(300) = NULL
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    SET @Remarks = NULLIF(LTRIM(RTRIM(@Remarks)), N'');
    DECLARE @Status NVARCHAR(10), @Requester SMALLINT, @StudentId INT, @FinYearId SMALLINT, @CalcType NVARCHAR(8), @Value DECIMAL(12,2), @Heads NVARCHAR(400),
            @Closed BIT, @Total DECIMAL(12,2), @Rc INT;
    SELECT @Status = A.Status, @Requester = A.RequestedUserId, @StudentId = A.StudentId, @FinYearId = A.FinYearId, @CalcType = A.CalcType, @Value = A.Value,
           @Heads = A.FeeHeadIdsJson, @Closed = Y.IsClosed
    FROM Fees.ScholarshipAward A INNER JOIN Fees.FinancialYear Y ON Y.FinYearId = A.FinYearId WHERE A.AwardId = @AwardId;
    IF @Status IS NULL BEGIN SET @Result = N'Request not found.'; RETURN 1; END
    IF @Status <> N'Pending' BEGIN SET @Result = CONCAT(N'This request is already ', LOWER(@Status), N'.'); RETURN 1; END
    IF @Closed = 1 BEGIN SET @Result = N'That financial year is closed.'; RETURN 1; END
    IF @Requester = @CreatedUserId BEGIN SET @Result = N'You asked for this one, so someone else must approve or reject it.'; RETURN 1; END
    IF ISNULL(@Approve, 0) = 0
    BEGIN
        IF LEN(ISNULL(@Remarks, N'')) < 5 BEGIN SET @Result = N'Give the reason for rejecting (at least 5 characters).'; RETURN 1; END
        UPDATE Fees.ScholarshipAward SET Status = N'Rejected', DecidedUserId = @CreatedUserId, DecidedAt = GETDATE(), DecisionRemarks = @Remarks, LoginId = @LoginId
        WHERE AwardId = @AwardId AND Status = N'Pending';
        SET @Result = N'Request rejected.';
        RETURN 0;
    END
    CREATE TABLE #L (DemandId INT PRIMARY KEY, HeadName NVARCHAR(80), Color NVARCHAR(9), SubHeadName NVARCHAR(80), DueDate DATE, LineAmount DECIMAL(12,2), Balance DECIMAL(12,2), Amount DECIMAL(12,2));
    BEGIN TRAN;
    EXEC @Rc = sp_getapplock @Resource = N'fees-receipt', @LockMode = N'Exclusive', @LockTimeout = 15000;
    IF @Rc < 0 BEGIN ROLLBACK; SET @Result = N'The fee counter is busy. Try again.'; RETURN 1; END
    INSERT INTO #L EXEC Fees.CalcScholarshipLines @StudentId, @FinYearId, @CalcType, @Value, @Heads;
    SELECT @Total = ISNULL(SUM(Amount), 0) FROM #L;
    IF @Total <= 0 BEGIN ROLLBACK; SET @Result = N'These fees are already paid, so there is nothing left to reduce. Reject the request instead.'; RETURN 1; END
    DELETE FROM Fees.ScholarshipLine WHERE AwardId = @AwardId;
    INSERT INTO Fees.ScholarshipLine (AwardId, DemandId, Amount) SELECT @AwardId, DemandId, Amount FROM #L WHERE Amount > 0;
    UPDATE Fees.ScholarshipAward SET Status = N'Approved', Amount = @Total, DecidedUserId = @CreatedUserId, DecidedAt = GETDATE(), DecisionRemarks = @Remarks, LoginId = @LoginId
    WHERE AwardId = @AwardId;
    EXEC Fees.SyncConcession @AwardId, @CreatedUserId, @LoginId;
    COMMIT;
    SET @Result = CONCAT(N'Approved: ₹', FORMAT(@Total, N'N2', N'en-IN'), N' taken off the student''s fees.');
    RETURN 0;
END
GO

IF OBJECT_ID(N'Fees.MergeScholarshipCancel', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.MergeScholarshipCancel AS SELECT 1'
GO
-- Withdraws a scholarship / concession (or a request still waiting); the fees it reduced are due again.
ALTER PROCEDURE [Fees].[MergeScholarshipCancel]
(
      @AwardId INT, @Reason NVARCHAR(300)
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    SET @Reason = LTRIM(RTRIM(ISNULL(@Reason, N'')));
    DECLARE @Status NVARCHAR(10), @Closed BIT;
    SELECT @Status = A.Status, @Closed = Y.IsClosed FROM Fees.ScholarshipAward A INNER JOIN Fees.FinancialYear Y ON Y.FinYearId = A.FinYearId WHERE A.AwardId = @AwardId;
    IF @Status IS NULL BEGIN SET @Result = N'Not found.'; RETURN 1; END
    IF @Status NOT IN (N'Pending', N'Approved') BEGIN SET @Result = CONCAT(N'This one is already ', LOWER(@Status), N'.'); RETURN 1; END
    IF @Closed = 1 BEGIN SET @Result = N'That financial year is closed.'; RETURN 1; END
    IF LEN(@Reason) < 5 BEGIN SET @Result = N'Give the reason (at least 5 characters).'; RETURN 1; END
    BEGIN TRAN;
    UPDATE Fees.ScholarshipAward SET Status = N'Cancelled', CancelReason = @Reason, CancelledUserId = @CreatedUserId, CancelledAt = GETDATE(), LoginId = @LoginId
    WHERE AwardId = @AwardId;
    IF @Status = N'Approved' EXEC Fees.SyncConcession @AwardId, @CreatedUserId, @LoginId;
    COMMIT;
    SET @Result = CASE WHEN @Status = N'Approved' THEN N'Withdrawn. The fees it reduced are due again.' ELSE N'Request withdrawn.' END;
    RETURN 0;
END
GO

IF OBJECT_ID(N'Fees.FetchScholarshipAwards', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.FetchScholarshipAwards AS SELECT 1'
GO
ALTER PROCEDURE [Fees].[FetchScholarshipAwards] ( @FinYearId SMALLINT = NULL, @Status NVARCHAR(10) = NULL, @StudentId INT = NULL, @ScholarshipId SMALLINT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SET @Status = NULLIF(@Status, N'');
    SELECT A.AwardId, A.StudentId, CONCAT_WS(N' ', S.FirstName, S.MiddleName, S.LastName) AS StudentName, S.AdmissionNo, S.Gender, S.PhotoPath,
           CONCAT(CM.ClassName, N' - ', SM.SectionName) AS ClassSectionName,
           A.FinYearId, Y.YearName, A.ScholarshipId, C.Name AS ScholarshipName, C.Kind, C.Sponsor, A.CalcType, A.Value,
           ISNULL((SELECT STRING_AGG(H.HeadName, N', ') FROM Fees.FeeHead H WHERE H.FeeHeadId IN (SELECT TRY_CAST(J.value AS INT) FROM OPENJSON(A.FeeHeadIdsJson) J)), N'Every fee') AS HeadNames,
           A.Amount, A.Remarks, A.Status, A.RequestedUserId, A.RequestedAt, ISNULL(RU.DisplayName, RU.UserName) AS RequestedBy,
           A.DecidedAt, ISNULL(DU.DisplayName, DU.UserName) AS DecidedBy, A.DecisionRemarks, A.CancelReason, A.CancelledAt,
           (SELECT ISNULL(SUM(B.Amount), 0) FROM Fees.fnDemandBalance() B INNER JOIN Fees.FeeDemand D ON D.DemandId = B.DemandId AND D.Source <> N'Fine'
              WHERE B.StudentId = A.StudentId AND B.FinYearId = A.FinYearId) AS YearFees,
           (SELECT ISNULL(SUM(B.Balance), 0) FROM Fees.fnDemandBalance() B WHERE B.StudentId = A.StudentId AND B.FinYearId = A.FinYearId) AS YearBalance
    FROM Fees.ScholarshipAward A
    INNER JOIN Fees.Scholarship C ON C.ScholarshipId = A.ScholarshipId
    INNER JOIN Fees.FinancialYear Y ON Y.FinYearId = A.FinYearId
    INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = A.StudentId
    OUTER APPLY (SELECT TOP 1 X.ClassSectionAllotmentId FROM SchoolAcad.StudentClassEnrollment X WHERE X.StudentId = A.StudentId ORDER BY X.IsCurrent DESC, X.AcadYearId DESC) E
    LEFT JOIN SchoolAcad.ClassSectionAllotment CS ON CS.ClassSectionAllotmentId = E.ClassSectionAllotmentId
    LEFT JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = CS.ClassId
    LEFT JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CS.SectionId
    LEFT JOIN HR.Users RU ON RU.UserId = A.RequestedUserId
    LEFT JOIN HR.Users DU ON DU.UserId = A.DecidedUserId
    WHERE (@FinYearId IS NULL OR A.FinYearId = @FinYearId) AND (@Status IS NULL OR A.Status = @Status)
      AND (@StudentId IS NULL OR A.StudentId = @StudentId) AND (@ScholarshipId IS NULL OR A.ScholarshipId = @ScholarshipId)
    ORDER BY CASE A.Status WHEN N'Pending' THEN 0 ELSE 1 END, A.RequestedAt DESC, A.AwardId DESC;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Fees.FetchScholarshipAwardLines', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.FetchScholarshipAwardLines AS SELECT 1'
GO
ALTER PROCEDURE [Fees].[FetchScholarshipAwardLines] ( @AwardId INT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT L.DemandId, H.HeadName, H.Color, S.SubHeadName, D.DueDate, D.Amount AS LineAmount, L.Amount
    FROM Fees.ScholarshipLine L
    INNER JOIN Fees.FeeDemand D ON D.DemandId = L.DemandId
    INNER JOIN Fees.FeeSubHead S ON S.FeeSubHeadId = D.FeeSubHeadId
    INNER JOIN Fees.FeeHead H ON H.FeeHeadId = S.FeeHeadId
    WHERE L.AwardId = @AwardId
    ORDER BY D.DueDate, H.DisplayOrder, S.DisplayOrder;
    SET NOCOUNT OFF;
END
GO

/*============================================================================================== due reports */
IF OBJECT_ID(N'Fees.FetchFeeDueReport', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.FetchFeeDueReport AS SELECT 1'
GO
-- Dues of a financial year seen five ways:
--   Class / Fee / Month : raised, reduced, paid, balance and overdue (due before @AsOn) per class, per fee, per due month
--   Defaulters          : students with overdue fees (oldest overdue at least @Days days) and the overdue split by age
--   Upcoming            : fee lines falling due in the next @Days days (30 when not given)
ALTER PROCEDURE [Fees].[FetchFeeDueReport] ( @FinYearId SMALLINT, @View NVARCHAR(12) = N'Class', @AsOn DATE = NULL, @ClassId INT = NULL, @Days INT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SET @AsOn = ISNULL(@AsOn, CAST(GETDATE() AS DATE)); SET @Days = ISNULL(@Days, 0);
    SELECT B.DemandId, B.StudentId, B.ClassId, B.ClassSectionAllotmentId, B.DueDate, B.Amount, B.ConcessionAmount + B.WaivedAmount AS Reduced, B.Paid, B.Balance,
           CASE WHEN B.DueDate < @AsOn THEN B.Balance ELSE 0 END AS Overdue,
           CASE WHEN B.Balance > 0 AND B.DueDate < @AsOn THEN DATEDIFF(DAY, B.DueDate, @AsOn) ELSE 0 END AS DaysOverdue,
           H.HeadName, H.Color, H.IsFine, H.DisplayOrder AS HO, S.SubHeadName, S.DisplayOrder AS SO, CM.ClassName, CM.DisplayOrder AS CO
    INTO #B
    FROM Fees.fnDemandBalance() B
    INNER JOIN Fees.FeeSubHead S ON S.FeeSubHeadId = B.FeeSubHeadId
    INNER JOIN Fees.FeeHead H ON H.FeeHeadId = S.FeeHeadId
    LEFT JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = B.ClassId
    WHERE B.FinYearId = @FinYearId AND (@ClassId IS NULL OR B.ClassId = @ClassId);

    IF @View IN (N'Class', N'Fee', N'Month')
        SELECT CASE @View WHEN N'Class' THEN ISNULL(ClassName, N'-') WHEN N'Fee' THEN CONCAT(HeadName, N' · ', SubHeadName) ELSE FORMAT(DueDate, N'MMM yyyy') END AS Label,
               MIN(CASE @View WHEN N'Class' THEN ISNULL(CO, 0) WHEN N'Fee' THEN HO * 1000 + SO ELSE YEAR(DueDate) * 100 + MONTH(DueDate) END) AS Ord,
               MIN(CASE WHEN @View = N'Fee' THEN Color END) AS Color,
               COUNT(DISTINCT StudentId) AS Students, SUM(Amount) AS Raised, SUM(Reduced) AS Reduced, SUM(Paid) AS Paid, SUM(Balance) AS Balance,
               SUM(Overdue) AS Overdue, COUNT(DISTINCT CASE WHEN Overdue > 0 THEN StudentId END) AS OverdueStudents
        FROM #B
        GROUP BY CASE @View WHEN N'Class' THEN ISNULL(ClassName, N'-') WHEN N'Fee' THEN CONCAT(HeadName, N' · ', SubHeadName) ELSE FORMAT(DueDate, N'MMM yyyy') END
        ORDER BY Ord;
    ELSE IF @View = N'Defaulters'
        SELECT X.StudentId, CONCAT_WS(N' ', S.FirstName, S.MiddleName, S.LastName) AS StudentName, S.AdmissionNo, S.Gender, S.PhotoPath, S.StudentStatus,
               CONCAT(CM.ClassName, N' - ', SM.SectionName) AS ClassSectionName, CM.DisplayOrder AS ClassOrder, E.RollNo,
               S.FatherName, COALESCE(S.FatherMobileNo, S.MotherMobileNo, S.MobileNo) AS ParentMobile,
               X.Balance, X.Overdue, X.Fines, X.DaysOverdue, X.Lines, X.Age30, X.Age60, X.Age90, X.Age90Plus
        FROM (SELECT StudentId, SUM(Balance) AS Balance, SUM(Overdue) AS Overdue, SUM(CASE WHEN IsFine = 1 THEN Balance ELSE 0 END) AS Fines,
                     MAX(DaysOverdue) AS DaysOverdue, SUM(CASE WHEN Overdue > 0 THEN 1 ELSE 0 END) AS Lines,
                     SUM(CASE WHEN Overdue > 0 AND DaysOverdue <= 30 THEN Overdue ELSE 0 END) AS Age30,
                     SUM(CASE WHEN DaysOverdue BETWEEN 31 AND 60 THEN Overdue ELSE 0 END) AS Age60,
                     SUM(CASE WHEN DaysOverdue BETWEEN 61 AND 90 THEN Overdue ELSE 0 END) AS Age90,
                     SUM(CASE WHEN DaysOverdue > 90 THEN Overdue ELSE 0 END) AS Age90Plus
              FROM #B GROUP BY StudentId
              HAVING SUM(Overdue) > 0 AND MAX(DaysOverdue) >= @Days) X
        INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = X.StudentId
        OUTER APPLY (SELECT TOP 1 Q.ClassSectionAllotmentId, Q.RollNo FROM SchoolAcad.StudentClassEnrollment Q WHERE Q.StudentId = X.StudentId ORDER BY Q.IsCurrent DESC, Q.AcadYearId DESC) E
        LEFT JOIN SchoolAcad.ClassSectionAllotment CS ON CS.ClassSectionAllotmentId = E.ClassSectionAllotmentId
        LEFT JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = CS.ClassId
        LEFT JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CS.SectionId
        ORDER BY X.Overdue DESC, StudentName;
    ELSE IF @View = N'Upcoming'
        SELECT B.DemandId, B.StudentId, CONCAT_WS(N' ', S.FirstName, S.MiddleName, S.LastName) AS StudentName, S.AdmissionNo,
               CONCAT(B.ClassName, N' - ', SM.SectionName) AS ClassSectionName, B.CO AS ClassOrder, E.RollNo,
               S.FatherName, COALESCE(S.FatherMobileNo, S.MotherMobileNo, S.MobileNo) AS ParentMobile,
               B.HeadName, B.Color, B.SubHeadName, B.DueDate, B.Amount, B.Balance, DATEDIFF(DAY, @AsOn, B.DueDate) AS DaysLeft
        FROM #B B
        INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = B.StudentId AND S.StudentStatus = N'Active'
        LEFT JOIN SchoolAcad.ClassSectionAllotment CS ON CS.ClassSectionAllotmentId = B.ClassSectionAllotmentId
        LEFT JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CS.SectionId
        OUTER APPLY (SELECT TOP 1 Q.RollNo FROM SchoolAcad.StudentClassEnrollment Q WHERE Q.StudentId = B.StudentId ORDER BY Q.IsCurrent DESC, Q.AcadYearId DESC) E
        WHERE B.Balance > 0 AND B.IsFine = 0 AND B.DueDate >= @AsOn AND B.DueDate <= DATEADD(DAY, CASE WHEN @Days > 0 THEN @Days ELSE 30 END, @AsOn)
        ORDER BY B.DueDate, B.CO, SM.SectionName, E.RollNo, StudentName;
    DROP TABLE #B;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Fees.FetchFeeDueNotices', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.FetchFeeDueNotices AS SELECT 1'
GO
-- The fee lines for due notice letters: everything still due by @AsOn (+ @AheadDays), every open year, per student.
ALTER PROCEDURE [Fees].[FetchFeeDueNotices] ( @ClassId INT = NULL, @StudentIdsJson NVARCHAR(MAX) = NULL, @AsOn DATE = NULL, @AheadDays INT = 0, @OverdueOnly BIT = 1 )
AS
BEGIN
    SET NOCOUNT ON;
    SET @AsOn = ISNULL(@AsOn, CAST(GETDATE() AS DATE));
    IF @StudentIdsJson IS NOT NULL AND (ISJSON(@StudentIdsJson) = 0 OR NOT EXISTS (SELECT 1 FROM OPENJSON(@StudentIdsJson))) SET @StudentIdsJson = NULL;
    SELECT B.StudentId, CONCAT_WS(N' ', S.FirstName, S.MiddleName, S.LastName) AS StudentName, S.AdmissionNo, S.FatherName,
           CONCAT(CM.ClassName, N' - ', SM.SectionName) AS ClassSectionName, CM.DisplayOrder AS ClassOrder, E.RollNo,
           B.DemandId, Y.YearName, H.HeadName, SH.SubHeadName, D.FineReason, B.DueDate, B.Amount, B.ConcessionAmount + B.WaivedAmount AS Reduced, B.Paid, B.Balance,
           CASE WHEN B.DueDate < @AsOn THEN DATEDIFF(DAY, B.DueDate, @AsOn) ELSE 0 END AS DaysOverdue
    FROM Fees.fnDemandBalance() B
    INNER JOIN Fees.FeeDemand D ON D.DemandId = B.DemandId
    INNER JOIN Fees.FinancialYear Y ON Y.FinYearId = B.FinYearId
    INNER JOIN Fees.FeeSubHead SH ON SH.FeeSubHeadId = B.FeeSubHeadId
    INNER JOIN Fees.FeeHead H ON H.FeeHeadId = SH.FeeHeadId
    INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = B.StudentId
    OUTER APPLY (SELECT TOP 1 Q.ClassSectionAllotmentId, Q.RollNo FROM SchoolAcad.StudentClassEnrollment Q WHERE Q.StudentId = B.StudentId ORDER BY Q.IsCurrent DESC, Q.AcadYearId DESC) E
    LEFT JOIN SchoolAcad.ClassSectionAllotment CS ON CS.ClassSectionAllotmentId = E.ClassSectionAllotmentId
    LEFT JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = CS.ClassId
    LEFT JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CS.SectionId
    WHERE B.Balance > 0
      AND B.DueDate <= DATEADD(DAY, ISNULL(@AheadDays, 0), @AsOn)
      AND (ISNULL(@OverdueOnly, 1) = 0 OR EXISTS (SELECT 1 FROM Fees.fnDemandBalance() O WHERE O.StudentId = B.StudentId AND O.Balance > 0 AND O.DueDate < @AsOn))
      AND (@ClassId IS NULL OR CS.ClassId = @ClassId)
      AND (@StudentIdsJson IS NULL OR B.StudentId IN (SELECT TRY_CAST(J.value AS INT) FROM OPENJSON(@StudentIdsJson) J))
    ORDER BY CM.DisplayOrder, SM.SectionName, E.RollNo, StudentName, B.StudentId, B.DueDate, H.DisplayOrder, SH.DisplayOrder;
    SET NOCOUNT OFF;
END
GO

/*=================================================================================================== ledger */
IF OBJECT_ID(N'Fees.FetchStudentLedger', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.FetchStudentLedger AS SELECT 1'
GO
-- A student's fee statement: fees and fines raised (debit); concessions, waivers and receipts (credit); a cancelled
-- receipt shows as paid and then reversed. Debit - credit = what the student owes now.
ALTER PROCEDURE [Fees].[FetchStudentLedger] ( @StudentId INT, @FinYearId SMALLINT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    ;WITH X AS (
        SELECT CAST(D.DueDate AS DATETIME) AS EntryDate, 1 AS Ord, CASE WHEN D.Source = N'Fine' THEN N'Fine' ELSE N'Fee' END AS EntryType,
               CASE WHEN D.Source = N'Fine' THEN ISNULL(D.FineReason, H.HeadName) ELSE IIF(H.HeadName = S.SubHeadName, H.HeadName, CONCAT(H.HeadName, N' · ', S.SubHeadName)) END AS Particulars,
               Y.YearName, CAST(NULL AS NVARCHAR(40)) AS RefNo, D.Amount AS Debit, CAST(0 AS DECIMAL(12,2)) AS Credit, D.DemandId AS RefId
        FROM Fees.FeeDemand D
        INNER JOIN Fees.FeeSubHead S ON S.FeeSubHeadId = D.FeeSubHeadId INNER JOIN Fees.FeeHead H ON H.FeeHeadId = S.FeeHeadId
        INNER JOIN Fees.FinancialYear Y ON Y.FinYearId = D.FinYearId
        WHERE D.StudentId = @StudentId AND D.Status = N'Active' AND (@FinYearId IS NULL OR D.FinYearId = @FinYearId)
        UNION ALL
        SELECT ISNULL(A.DecidedAt, A.RequestedAt), 2, C.Kind, CONCAT(C.Name, N' — ', IIF(H.HeadName = S.SubHeadName, H.HeadName, CONCAT(H.HeadName, N' · ', S.SubHeadName))), Y.YearName, NULL, 0, L.Amount, A.AwardId
        FROM Fees.ScholarshipLine L
        INNER JOIN Fees.ScholarshipAward A ON A.AwardId = L.AwardId AND A.Status = N'Approved'
        INNER JOIN Fees.Scholarship C ON C.ScholarshipId = A.ScholarshipId
        INNER JOIN Fees.FeeDemand D ON D.DemandId = L.DemandId AND D.Status = N'Active'
        INNER JOIN Fees.FeeSubHead S ON S.FeeSubHeadId = D.FeeSubHeadId INNER JOIN Fees.FeeHead H ON H.FeeHeadId = S.FeeHeadId
        INNER JOIN Fees.FinancialYear Y ON Y.FinYearId = D.FinYearId
        WHERE D.StudentId = @StudentId AND (@FinYearId IS NULL OR D.FinYearId = @FinYearId)
        UNION ALL
        SELECT ISNULL(D.ModifiedDateTime, D.DueDate), 3, N'Waiver', CONCAT(IIF(H.HeadName = S.SubHeadName, H.HeadName, CONCAT(H.HeadName, N' · ', S.SubHeadName)), N' — ', D.WaiveReason), Y.YearName, NULL, 0, D.WaivedAmount, D.DemandId
        FROM Fees.FeeDemand D
        INNER JOIN Fees.FeeSubHead S ON S.FeeSubHeadId = D.FeeSubHeadId INNER JOIN Fees.FeeHead H ON H.FeeHeadId = S.FeeHeadId
        INNER JOIN Fees.FinancialYear Y ON Y.FinYearId = D.FinYearId
        WHERE D.StudentId = @StudentId AND D.Status = N'Active' AND D.WaivedAmount > 0 AND (@FinYearId IS NULL OR D.FinYearId = @FinYearId)
        UNION ALL
        SELECT R.ReceiptDate, 4, N'Receipt',
               CONCAT(N'Paid (', (SELECT STRING_AGG(P.PayMode, N' + ') FROM Fees.FeeReceiptPayment P WHERE P.ReceiptId = R.ReceiptId), N')'),
               MIN(Y.YearName), R.ReceiptNo, 0, SUM(L.Amount), R.ReceiptId
        FROM Fees.FeeReceipt R
        INNER JOIN Fees.FeeReceiptLine L ON L.ReceiptId = R.ReceiptId
        INNER JOIN Fees.FeeDemand D ON D.DemandId = L.DemandId
        INNER JOIN Fees.FinancialYear Y ON Y.FinYearId = D.FinYearId
        WHERE R.StudentId = @StudentId AND (@FinYearId IS NULL OR D.FinYearId = @FinYearId)
        GROUP BY R.ReceiptId, R.ReceiptDate, R.ReceiptNo
        UNION ALL
        SELECT R.CancelledDateTime, 5, N'Cancelled', CONCAT(N'Receipt cancelled — ', R.CancelReason), MIN(Y.YearName), R.ReceiptNo, SUM(L.Amount), 0, R.ReceiptId
        FROM Fees.FeeReceipt R
        INNER JOIN Fees.FeeReceiptLine L ON L.ReceiptId = R.ReceiptId
        INNER JOIN Fees.FeeDemand D ON D.DemandId = L.DemandId
        INNER JOIN Fees.FinancialYear Y ON Y.FinYearId = D.FinYearId
        WHERE R.StudentId = @StudentId AND R.Status = N'Cancelled' AND (@FinYearId IS NULL OR D.FinYearId = @FinYearId)
        GROUP BY R.ReceiptId, R.CancelledDateTime, R.ReceiptNo, R.CancelReason
    )
    SELECT EntryDate, EntryType, Particulars, YearName, RefNo, RefId, Debit, Credit FROM X ORDER BY EntryDate, Ord, RefId;
    SET NOCOUNT OFF;
END
GO
