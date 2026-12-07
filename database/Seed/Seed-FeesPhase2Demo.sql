/*=========================================================================================================
  Demo data for Fees & Billing phase 2 (fines, scholarships / concessions, approvals). NOT run at API start.
  Needs the phase 1 demo (Seed-FeesDemo.sql) first. Adds it only when no fine rule exists yet.
  Run:  Invoke-Sqlcmd -ServerInstance <server> -Database SchoolErp_<code> -InputFile Seed-FeesPhase2Demo.sql
  Adds
    - 2 late fee rules (Rs.10 a day after 7 days, at most Rs.500; tuition Rs.100 a week, at most Rs.1,000) and the late fee
      charged as on today; 2 other fines; 1 late fee waived
    - 4 schemes: Sibling Concession 10% of tuition, Staff Ward Concession 50% of tuition, Merit Scholarship Rs.8,000,
      Sports Scholarship Rs.2,000 on Sports & Activities
    - awards: applied at once (within Rs.5,000), approved by the Principal, rejected, and one still waiting for approval
  Remove (in this order):
    DELETE FROM Fees.ScholarshipLine; DELETE FROM Fees.ScholarshipAward; DELETE FROM Fees.Scholarship;
    UPDATE Fees.FeeDemand SET ConcessionAmount = 0 WHERE ConcessionAmount <> 0;
    DELETE FROM Fees.FeeDemand WHERE Source = N'Fine'; DELETE FROM Fees.FineRule;
============================================================================================================*/
SET NOCOUNT ON;
SET XACT_ABORT ON;
IF EXISTS (SELECT 1 FROM Fees.FineRule) BEGIN PRINT 'Fine rules already exist: phase 2 demo not added.'; RETURN; END
IF NOT EXISTS (SELECT 1 FROM Fees.FeeDemand) BEGIN PRINT 'Run Seed-FeesDemo.sql first.'; RETURN; END

DECLARE @Admin SMALLINT = 1, @Login BIGINT = 0, @R NVARCHAR(350), @Rc INT, @N INT, @Aw INT, @St NVARCHAR(10);
DECLARE @Fy SMALLINT = (SELECT FinYearId FROM Fees.FinancialYear WHERE IsCurrent = 1);
DECLARE @Principal SMALLINT = (SELECT TOP 1 U.UserId FROM HR.Users U INNER JOIN HR.RoleMaster M ON M.RoleId = U.RoleId WHERE M.RoleName = N'Principal' AND U.IsActive = 1 ORDER BY U.UserId);
DECLARE @Other SMALLINT = (SELECT TOP 1 U.UserId FROM HR.Users U INNER JOIN HR.RoleMaster M ON M.RoleId = U.RoleId WHERE M.RoleName NOT IN (N'Admin', N'Student', N'Principal', N'Driver') AND U.IsActive = 1 ORDER BY U.UserId);
SET @Principal = ISNULL(@Principal, @Admin); SET @Other = ISNULL(@Other, @Admin);
DECLARE @TF INT = (SELECT FeeHeadId FROM Fees.FeeHead WHERE HeadCode = N'TF'), @SPT INT = (SELECT FeeHeadId FROM Fees.FeeHead WHERE HeadCode = N'SPT');

-- roles: Accountant / Cashier / Principal rights on the new screens
EXEC Fees.MergeFeeRoles @CreatedUserId = @Admin, @LoginId = @Login, @Result = @R OUTPUT; PRINT @R;

-- 1. late fee rules and the late fee as on today
EXEC Fees.MergeFineRule @RuleName = N'Late fee after 7 days', @GraceDays = 7, @FineType = N'PerDay', @Amount = 10, @MaxAmount = 500, @CreatedUserId = @Admin, @Result = @R OUTPUT; PRINT @R;
IF @TF IS NOT NULL EXEC Fees.MergeFineRule @RuleName = N'Tuition late fee (weekly)', @FeeHeadId = @TF, @GraceDays = 7, @FineType = N'PerWeek', @Amount = 100, @MaxAmount = 1000, @CreatedUserId = @Admin, @Result = @R OUTPUT; PRINT @R;
EXEC Fees.MergeFineApply @CreatedUserId = @Admin, @Added = @N OUTPUT, @Result = @R OUTPUT; PRINT @R;

-- students with the most unpaid in the year (non-fine fees), numbered
DECLARE @S TABLE (Rn INT PRIMARY KEY, StudentId INT);
INSERT INTO @S SELECT ROW_NUMBER() OVER (ORDER BY SUM(B.Balance) DESC, B.StudentId), B.StudentId
FROM Fees.fnDemandBalance() B INNER JOIN Fees.FeeDemand D ON D.DemandId = B.DemandId AND D.Source <> N'Fine'
INNER JOIN SchoolAcad.StudAdmnInfo X ON X.StudentId = B.StudentId AND X.StudentStatus = N'Active'
WHERE B.FinYearId = @Fy AND B.Balance > 0 GROUP BY B.StudentId;
DECLARE @S1 INT = (SELECT StudentId FROM @S WHERE Rn = 1), @S2 INT = (SELECT StudentId FROM @S WHERE Rn = 2), @S3 INT = (SELECT StudentId FROM @S WHERE Rn = 3),
        @S4 INT = (SELECT StudentId FROM @S WHERE Rn = 4), @S5 INT = (SELECT StudentId FROM @S WHERE Rn = 5), @S6 INT = (SELECT StudentId FROM @S WHERE Rn = 6),
        @S7 INT = (SELECT StudentId FROM @S WHERE Rn = 7), @S8 INT = (SELECT StudentId FROM @S WHERE Rn = 8);

-- 2. other fines and one late fee waived
IF @S2 IS NOT NULL EXEC Fees.MergeFineManual @StudentId = @S2, @Amount = 250, @Reason = N'Library book lost (The Jungle Book)', @CreatedUserId = @Admin, @Result = @R OUTPUT; PRINT @R;
IF @S5 IS NOT NULL EXEC Fees.MergeFineManual @StudentId = @S5, @Amount = 120, @Reason = N'Broken glass beaker in the science lab', @CreatedUserId = @Admin, @Result = @R OUTPUT; PRINT @R;
DECLARE @FineLine INT, @FineAmt DECIMAL(12,2);
SELECT TOP 1 @FineLine = D.DemandId, @FineAmt = D.Amount FROM Fees.FeeDemand D WHERE D.Source = N'Fine' AND D.FineForDemandId IS NOT NULL AND D.StudentId = @S3 ORDER BY D.Amount DESC;
IF @FineLine IS NOT NULL EXEC Fees.MergeFineWaive @DemandId = @FineLine, @WaivedAmount = @FineAmt, @Reason = N'Parent was in hospital; approved by the Principal', @CreatedUserId = @Admin, @Result = @R OUTPUT; PRINT @R;

-- 3. scholarships and concessions
DECLARE @Heads NVARCHAR(40) = CASE WHEN @TF IS NULL THEN NULL ELSE CONCAT(N'[', @TF, N']') END, @SptHeads NVARCHAR(40) = CASE WHEN @SPT IS NULL THEN NULL ELSE CONCAT(N'[', @SPT, N']') END;
EXEC Fees.MergeScholarship @Name = N'Sibling Concession', @Kind = N'Concession', @CalcType = N'Percent', @Value = 10, @FeeHeadIdsJson = @Heads,
     @Description = N'For the second child when an elder brother or sister studies here', @CreatedUserId = @Admin, @Result = @R OUTPUT; PRINT @R;
EXEC Fees.MergeScholarship @Name = N'Staff Ward Concession', @Kind = N'Concession', @CalcType = N'Percent', @Value = 50, @FeeHeadIdsJson = @Heads,
     @Description = N'Children of the school staff', @CreatedUserId = @Admin, @Result = @R OUTPUT; PRINT @R;
EXEC Fees.MergeScholarship @Name = N'Merit Scholarship', @Kind = N'Scholarship', @Sponsor = N'School Trust', @CalcType = N'Fixed', @Value = 8000,
     @Description = N'First rank in the class in the annual exam', @CreatedUserId = @Admin, @Result = @R OUTPUT; PRINT @R;
EXEC Fees.MergeScholarship @Name = N'Sports Scholarship', @Kind = N'Scholarship', @Sponsor = N'Parent Teacher Association', @CalcType = N'Fixed', @Value = 2000, @FeeHeadIdsJson = @SptHeads,
     @Description = N'District level players', @CreatedUserId = @Admin, @Result = @R OUTPUT; PRINT @R;
DECLARE @Sib SMALLINT = (SELECT ScholarshipId FROM Fees.Scholarship WHERE Name = N'Sibling Concession'), @Staff SMALLINT = (SELECT ScholarshipId FROM Fees.Scholarship WHERE Name = N'Staff Ward Concession'),
        @Merit SMALLINT = (SELECT ScholarshipId FROM Fees.Scholarship WHERE Name = N'Merit Scholarship'), @Sport SMALLINT = (SELECT ScholarshipId FROM Fees.Scholarship WHERE Name = N'Sports Scholarship');

-- applied at once (within the limit)
IF @S1 IS NOT NULL EXEC Fees.MergeScholarshipAward @StudentId = @S1, @FinYearId = @Fy, @ScholarshipId = @Sib, @Remarks = N'Elder sister in Class 9', @CreatedUserId = @Admin, @AwardId = @Aw OUTPUT, @Status = @St OUTPUT, @Result = @R OUTPUT; PRINT @R;
IF @S4 IS NOT NULL EXEC Fees.MergeScholarshipAward @StudentId = @S4, @FinYearId = @Fy, @ScholarshipId = @Sib, @Remarks = N'Elder brother in Class 7', @CreatedUserId = @Admin, @AwardId = @Aw OUTPUT, @Status = @St OUTPUT, @Result = @R OUTPUT; PRINT @R;
-- the sports scholarship goes to a student who still owes Sports & Activities
SET @S6 = ISNULL((SELECT TOP 1 B.StudentId FROM Fees.fnDemandBalance() B INNER JOIN Fees.FeeSubHead SH ON SH.FeeSubHeadId = B.FeeSubHeadId
                  INNER JOIN SchoolAcad.StudAdmnInfo X ON X.StudentId = B.StudentId AND X.StudentStatus = N'Active'
                  WHERE SH.FeeHeadId = @SPT AND B.FinYearId = @Fy AND B.Balance > 0 AND B.StudentId NOT IN (@S1, @S2, @S3, @S4) ORDER BY B.Balance DESC, B.StudentId), @S6);
IF @S6 IS NOT NULL EXEC Fees.MergeScholarshipAward @StudentId = @S6, @FinYearId = @Fy, @ScholarshipId = @Sport, @Remarks = N'District kabaddi team', @CreatedUserId = @Admin, @AwardId = @Aw OUTPUT, @Status = @St OUTPUT, @Result = @R OUTPUT; PRINT @R;
-- above the limit: asked by the office, approved by the Principal
IF @S2 IS NOT NULL
BEGIN
    EXEC Fees.MergeScholarshipAward @StudentId = @S2, @FinYearId = @Fy, @ScholarshipId = @Merit, @Remarks = N'First rank in the class, 2025-26', @CreatedUserId = @Admin, @AwardId = @Aw OUTPUT, @Status = @St OUTPUT, @Result = @R OUTPUT; PRINT @R;
    IF @St = N'Pending' EXEC Fees.MergeScholarshipDecision @AwardId = @Aw, @Approve = 1, @Remarks = N'Verified the mark sheet', @CreatedUserId = @Principal, @Result = @R OUTPUT; PRINT @R;
END
IF @S7 IS NOT NULL
BEGIN
    EXEC Fees.MergeScholarshipAward @StudentId = @S7, @FinYearId = @Fy, @ScholarshipId = @Staff, @Remarks = N'Mother teaches Class 3', @CreatedUserId = @Admin, @AwardId = @Aw OUTPUT, @Status = @St OUTPUT, @Result = @R OUTPUT; PRINT @R;
    IF @St = N'Pending' EXEC Fees.MergeScholarshipDecision @AwardId = @Aw, @Approve = 1, @Remarks = N'Staff ward, as per policy', @CreatedUserId = @Principal, @Result = @R OUTPUT; PRINT @R;
END
-- rejected
IF @S8 IS NOT NULL
BEGIN
    EXEC Fees.MergeScholarshipAward @StudentId = @S8, @FinYearId = @Fy, @ScholarshipId = @Merit, @Remarks = N'Asked by the parent', @CreatedUserId = @Admin, @AwardId = @Aw OUTPUT, @Status = @St OUTPUT, @Result = @R OUTPUT; PRINT @R;
    IF @St = N'Pending' EXEC Fees.MergeScholarshipDecision @AwardId = @Aw, @Approve = 0, @Remarks = N'Marks are below the merit cut-off', @CreatedUserId = @Principal, @Result = @R OUTPUT; PRINT @R;
END
-- still waiting for approval (asked by another office user, so the admin can approve it in the demo)
IF @S3 IS NOT NULL EXEC Fees.MergeScholarshipAward @StudentId = @S3, @FinYearId = @Fy, @ScholarshipId = @Merit, @Remarks = N'Second rank; parent lost the job this year', @CreatedUserId = @Other, @AwardId = @Aw OUTPUT, @Status = @St OUTPUT, @Result = @R OUTPUT; PRINT @R;

SELECT (SELECT COUNT(1) FROM Fees.FineRule) AS FineRules,
       (SELECT COUNT(1) FROM Fees.FeeDemand WHERE Source = N'Fine') AS FineLines,
       (SELECT SUM(Amount) FROM Fees.FeeDemand WHERE Source = N'Fine') AS FineAmount,
       (SELECT COUNT(1) FROM Fees.Scholarship) AS Schemes,
       (SELECT STRING_AGG(CONCAT(Status, N' ', N), N', ') FROM (SELECT Status, COUNT(1) AS N FROM Fees.ScholarshipAward GROUP BY Status) X) AS Awards,
       (SELECT SUM(ConcessionAmount) FROM Fees.FeeDemand) AS ConcessionGiven;
