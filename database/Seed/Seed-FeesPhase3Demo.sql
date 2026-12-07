/*=========================================================================================================
  Demo data for phase 3 (approved 2026-12-04, "Admission and Billing Review"). NOT run at API start.
  Needs the phase 1 and 2 fee demos (Seed-FeesDemo.sql, Seed-FeesPhase2Demo.sql) and the hostel / transport demo.
  Adds it only when no hostel / transport fee rate exists yet. All names are made up; mobile numbers are 90000 0xxxx.
  Run:  Invoke-Sqlcmd -ServerInstance <server> -Database SchoolErp_<code> -InputFile Seed-FeesPhase3Demo.sql
  Adds
    3A  48 pending admission applications (Class 1-5, 10, 11), so Bulk Admit can admit ~50 students in one go
    3B  hostel fee rates per room type (Term 1-3), mess fee (per month, pro-rata), caution deposit; transport fee per
        route (Term 1-3) with one far stop dearer; the fees raised for every resident and bus student; payments so the
        status screen shows Paid / Partially Paid / Not Paid
    3C  an advance with part used on fees, an advance kept as credit, an advance refund, and a cheque that bounced
        (bank charge added as a fine)
  Remove (in this order):
    DELETE FROM Fees.ChequeBounce; DELETE FROM Fees.Refund;
    receipts made here: cancel them at Receipts & Cancellation (or delete their lines / payments / receipts by number);
    DELETE FROM Fees.FeeDemand WHERE Source IN (N'Hostel', N'Transport') AND DemandId NOT IN (SELECT DemandId FROM Fees.FeeReceiptLine);
    DELETE FROM Fees.ServiceRate;
    DELETE FROM SchoolAcad.AdmissionApplication WHERE ApplicationStatus = N'Pending' AND FatherMobileNo LIKE N'900000%';
============================================================================================================*/
SET NOCOUNT ON;
SET XACT_ABORT ON;
IF EXISTS (SELECT 1 FROM Fees.ServiceRate) BEGIN PRINT 'Hostel / transport fee rates already exist: phase 3 demo not added.'; RETURN; END
IF NOT EXISTS (SELECT 1 FROM Fees.FeeDemand) BEGIN PRINT 'Run Seed-FeesDemo.sql first.'; RETURN; END

DECLARE @Admin SMALLINT = 1, @Login BIGINT = 0, @R NVARCHAR(350), @Rc INT, @N INT, @A INT, @C INT, @i INT, @x NVARCHAR(MAX), @p NVARCHAR(MAX);
DECLARE @Fy SMALLINT = (SELECT FinYearId FROM Fees.FinancialYear WHERE IsCurrent = 1);
DECLARE @FyFrom DATE = (SELECT FromDate FROM Fees.FinancialYear WHERE FinYearId = @Fy), @FyTo DATE = (SELECT ToDate FROM Fees.FinancialYear WHERE FinYearId = @Fy);
DECLARE @Y INT = YEAR(@FyFrom);   -- 2026 for 2026-27
DECLARE @Acad TINYINT = (SELECT TOP 1 AcadYearId FROM SchoolAcad.AcademicYear WHERE IsActive = 1 ORDER BY FromDate DESC);

-- roles: Accountant / Cashier / Principal rights on the new FEE_ screens
EXEC Fees.MergeFeeRoles @CreatedUserId = @Admin, @LoginId = @Login, @Result = @R OUTPUT; PRINT @R;

/*------------------------------------------------------------------------------------ 3A: pending applications */
DECLARE @Names TABLE (Id INT IDENTITY(1,1), FirstName NVARCHAR(50), LastName NVARCHAR(20), Gender NVARCHAR(10), Father NVARCHAR(60), Mother NVARCHAR(60));
INSERT INTO @Names (FirstName, LastName, Gender, Father, Mother) VALUES
 (N'Aadhya', N'K', N'Female', N'Karthik', N'Priya'), (N'Aarav', N'S', N'Male', N'Senthil', N'Kavitha'), (N'Abinaya', N'M', N'Female', N'Murugan', N'Revathi'),
 (N'Akash', N'R', N'Male', N'Ramesh', N'Lakshmi'), (N'Ananya', N'P', N'Female', N'Prakash', N'Deepa'), (N'Arjun', N'V', N'Male', N'Vignesh', N'Sangeetha'),
 (N'Bharath', N'G', N'Male', N'Ganesh', N'Meena'), (N'Charumathi', N'D', N'Female', N'Dinesh', N'Gowri'), (N'Darshan', N'B', N'Male', N'Balaji', N'Uma'),
 (N'Deepika', N'N', N'Female', N'Naveen', N'Saranya'), (N'Dhanush', N'K', N'Male', N'Kumar', N'Vidhya'), (N'Divya', N'A', N'Female', N'Arun', N'Nithya'),
 (N'Eshwar', N'S', N'Male', N'Suresh', N'Anitha'), (N'Gayathri', N'R', N'Female', N'Rajesh', N'Bhuvana'), (N'Gokul', N'M', N'Male', N'Mohan', N'Selvi'),
 (N'Harini', N'T', N'Female', N'Thiyagu', N'Jayanthi'), (N'Harish', N'P', N'Male', N'Palani', N'Malathi'), (N'Iniya', N'S', N'Female', N'Saravanan', N'Kalpana'),
 (N'Jai', N'V', N'Male', N'Velu', N'Sumathi'), (N'Janani', N'K', N'Female', N'Kannan', N'Radha'), (N'Kavin', N'A', N'Male', N'Anand', N'Shanthi'),
 (N'Keerthana', N'J', N'Female', N'Jagan', N'Padma'), (N'Lokesh', N'R', N'Male', N'Raja', N'Vasuki'), (N'Madhumitha', N'S', N'Female', N'Sathish', N'Hema'),
 (N'Mithran', N'G', N'Male', N'Gopal', N'Indira'), (N'Nandhini', N'M', N'Female', N'Mani', N'Rani'), (N'Naveen', N'C', N'Male', N'Chandran', N'Vijaya'),
 (N'Nila', N'K', N'Female', N'Krishnan', N'Sudha'), (N'Pranav', N'R', N'Male', N'Ravi', N'Geetha'), (N'Preethi', N'S', N'Female', N'Siva', N'Mala'),
 (N'Rahul', N'D', N'Male', N'Durai', N'Kamala'), (N'Rithika', N'A', N'Female', N'Ashok', N'Banu'), (N'Rohit', N'N', N'Male', N'Nagaraj', N'Chitra'),
 (N'Sanjana', N'V', N'Female', N'Vasanth', N'Latha'), (N'Santhosh', N'K', N'Male', N'Kathir', N'Parvathi'), (N'Shalini', N'P', N'Female', N'Pandian', N'Saroja'),
 (N'Sharvesh', N'M', N'Male', N'Manoj', N'Usha'), (N'Shreya', N'R', N'Female', N'Raghu', N'Valli'), (N'Sri Hari', N'S', N'Male', N'Sundar', N'Amudha'),
 (N'Swetha', N'G', N'Female', N'Gunasekar', N'Thenmozhi'), (N'Tharun', N'B', N'Male', N'Bala', N'Ezhil'), (N'Varsha', N'K', N'Female', N'Kumaresan', N'Poongodi'),
 (N'Vetri', N'A', N'Male', N'Arumugam', N'Selva'), (N'Vishali', N'T', N'Female', N'Thangaraj', N'Ponni'), (N'Yashwant', N'R', N'Male', N'Ramasamy', N'Kala'),
 (N'Yazhini', N'S', N'Female', N'Shankar', N'Vani'), (N'Yuvan', N'M', N'Male', N'Mahesh', N'Jothi'), (N'Zara', N'F', N'Female', N'Faizal', N'Ayesha');
-- class of each applicant: 12 in Class 1, 10 in Class 2, 8 in Class 3, 7 in Class 4, 6 in Class 5, 3 in Class 10, 2 in Class 11
DECLARE @Cls TABLE (FromId INT, ToId INT, ClassName NVARCHAR(50), Age INT);
INSERT INTO @Cls VALUES (1, 12, N'Class 1', 6), (13, 22, N'Class 2', 7), (23, 30, N'Class 3', 8), (31, 37, N'Class 4', 9), (38, 43, N'Class 5', 10), (44, 46, N'Class 10', 15), (47, 48, N'Class 11', 16);
DECLARE @First NVARCHAR(50), @Last NVARCHAR(20), @Gender NVARCHAR(10), @Father NVARCHAR(60), @Mother NVARCHAR(60), @ClassId INT, @Age INT, @Dob DATE, @Mob VARCHAR(15), @Prev NVARCHAR(200);
SET @i = 1;
WHILE @i <= 48
BEGIN
    SELECT @First = N.FirstName, @Last = N.LastName, @Gender = N.Gender, @Father = N.Father, @Mother = N.Mother FROM @Names N WHERE N.Id = @i;
    SELECT @ClassId = CM.ClassId, @Age = C.Age FROM @Cls C INNER JOIN SchoolAcad.ClassMaster CM ON CM.ClassName = C.ClassName WHERE @i BETWEEN C.FromId AND C.ToId;
    SET @Dob = DATEFROMPARTS(@Y - @Age, 1 + (@i * 7) % 12, 1 + (@i * 11) % 27);
    SET @Mob = CONCAT('900000', RIGHT(CONCAT('0000', @i), 4));
    SET @Prev = CASE WHEN @Age > 6 AND @i % 3 = 0 THEN N'Little Flower Matric School, Coimbatore' ELSE NULL END;
    IF @ClassId IS NOT NULL
        EXEC @Rc = SchoolAcad.MergeAdmissionApplication @AcadYearId = @Acad, @ApplyingClassId = @ClassId, @FirstName = @First, @LastName = @Last, @Dob = @Dob, @Gender = @Gender,
             @FatherName = @Father, @FatherMobileNo = @Mob, @MotherName = @Mother, @Address = N'Coimbatore', @PreviousSchool = @Prev,
             @CreatedUserId = @Admin, @LoginId = @Login, @Result = @R OUTPUT;
    SET @i += 1;
END
SET @N = (SELECT COUNT(1) FROM SchoolAcad.AdmissionApplication WHERE ApplicationStatus = N'Pending');
PRINT CONCAT(@N, N' admission applications are pending (Bulk Admit).');

/*-------------------------------------------------------------------------- 3B: hostel and transport fee rates */
EXEC Fees.EnsureServiceHeads @CreatedUserId = @Admin, @LoginId = @Login;
DECLARE @Sub TABLE (Code NVARCHAR(10), SubHeadName NVARCHAR(80), FeeSubHeadId INT);
INSERT INTO @Sub SELECT H.HeadCode, S.SubHeadName, S.FeeSubHeadId FROM Fees.FeeSubHead S INNER JOIN Fees.FeeHead H ON H.FeeHeadId = S.FeeHeadId WHERE H.ServiceType IN (N'Hostel', N'Transport');
DECLARE @HT1 INT = (SELECT FeeSubHeadId FROM @Sub WHERE Code = N'HST' AND SubHeadName = N'Term 1'), @HT2 INT = (SELECT FeeSubHeadId FROM @Sub WHERE Code = N'HST' AND SubHeadName = N'Term 2'),
        @HT3 INT = (SELECT FeeSubHeadId FROM @Sub WHERE Code = N'HST' AND SubHeadName = N'Term 3'), @Mess INT = (SELECT FeeSubHeadId FROM @Sub WHERE Code = N'HST' AND SubHeadName = N'Mess Fee'),
        @Dep INT = (SELECT TOP 1 FeeSubHeadId FROM @Sub WHERE Code = N'HCD'),
        @TT1 INT = (SELECT FeeSubHeadId FROM @Sub WHERE Code = N'TRN' AND SubHeadName = N'Term 1'), @TT2 INT = (SELECT FeeSubHeadId FROM @Sub WHERE Code = N'TRN' AND SubHeadName = N'Term 2'),
        @TT3 INT = (SELECT FeeSubHeadId FROM @Sub WHERE Code = N'TRN' AND SubHeadName = N'Term 3');
DECLARE @T1F DATE = DATEFROMPARTS(@Y, 6, 1), @T1T DATE = DATEFROMPARTS(@Y, 9, 30), @T1D DATE = DATEFROMPARTS(@Y, 6, 15),
        @T2F DATE = DATEFROMPARTS(@Y, 10, 1), @T2T DATE = DATEFROMPARTS(@Y, 12, 31), @T2D DATE = DATEFROMPARTS(@Y, 10, 15),
        @T3F DATE = DATEFROMPARTS(@Y + 1, 1, 1), @T3T DATE = DATEFROMPARTS(@Y + 1, 3, 31), @T3D DATE = DATEFROMPARTS(@Y + 1, 1, 15);
-- hostel: a term fee per room type (Single AC dearest), mess fee Rs.3,000 a month (Jun-Mar), caution deposit Rs.5,000 once
DECLARE @RT TABLE (HostelRoomTypeId TINYINT, Term DECIMAL(12,2));
INSERT INTO @RT SELECT HostelRoomTypeId, CASE RoomTypeName WHEN N'Single AC' THEN 24000 WHEN N'Single Non-AC' THEN 18000 WHEN N'Double Sharing Non-AC' THEN 15000 ELSE 12000 END FROM Hostel.RoomType;
DECLARE @RtId TINYINT, @Amt DECIMAL(12,2);
DECLARE rt CURSOR LOCAL FAST_FORWARD FOR SELECT HostelRoomTypeId, Term FROM @RT;
OPEN rt; FETCH NEXT FROM rt INTO @RtId, @Amt;
WHILE @@FETCH_STATUS = 0
BEGIN
    EXEC Fees.MergeServiceRate @FinYearId = @Fy, @ServiceType = N'Hostel', @HostelRoomTypeId = @RtId, @FeeSubHeadId = @HT1, @Amount = @Amt, @PeriodFrom = @T1F, @PeriodTo = @T1T, @DueDate = @T1D, @CreatedUserId = @Admin, @Result = @R OUTPUT;
    EXEC Fees.MergeServiceRate @FinYearId = @Fy, @ServiceType = N'Hostel', @HostelRoomTypeId = @RtId, @FeeSubHeadId = @HT2, @Amount = @Amt, @PeriodFrom = @T2F, @PeriodTo = @T2T, @DueDate = @T2D, @CreatedUserId = @Admin, @Result = @R OUTPUT;
    EXEC Fees.MergeServiceRate @FinYearId = @Fy, @ServiceType = N'Hostel', @HostelRoomTypeId = @RtId, @FeeSubHeadId = @HT3, @Amount = @Amt, @PeriodFrom = @T3F, @PeriodTo = @T3T, @DueDate = @T3D, @CreatedUserId = @Admin, @Result = @R OUTPUT;
    FETCH NEXT FROM rt INTO @RtId, @Amt;
END
CLOSE rt; DEALLOCATE rt;
DECLARE @MessFrom DATE = DATEFROMPARTS(@Y, 6, 1), @MessTo DATE = DATEFROMPARTS(@Y + 1, 3, 31);
EXEC Fees.MergeServiceRate @FinYearId = @Fy, @ServiceType = N'Hostel', @FeeSubHeadId = @Mess, @Amount = 30000, @PeriodFrom = @MessFrom, @PeriodTo = @MessTo, @DueDate = @T1D, @ProRata = 1, @CreatedUserId = @Admin, @Result = @R OUTPUT;
EXEC Fees.MergeServiceRate @FinYearId = @Fy, @ServiceType = N'Hostel', @FeeSubHeadId = @Dep, @Amount = 5000, @PeriodFrom = @FyFrom, @PeriodTo = @FyTo, @DueDate = @T1D, @ProRata = 0, @CreatedUserId = @Admin, @Result = @R OUTPUT;
-- transport: a term fee per route, and one far stop dearer
DECLARE @RouteId SMALLINT, @Far INT;
DECLARE ro CURSOR LOCAL FAST_FORWARD FOR SELECT RouteId, 6000 + 1000 * (ROW_NUMBER() OVER (ORDER BY RouteId) - 1) FROM Transport.Route;
OPEN ro; FETCH NEXT FROM ro INTO @RouteId, @Amt;
WHILE @@FETCH_STATUS = 0
BEGIN
    EXEC Fees.MergeServiceRate @FinYearId = @Fy, @ServiceType = N'Transport', @RouteId = @RouteId, @FeeSubHeadId = @TT1, @Amount = @Amt, @PeriodFrom = @T1F, @PeriodTo = @T1T, @DueDate = @T1D, @CreatedUserId = @Admin, @Result = @R OUTPUT;
    EXEC Fees.MergeServiceRate @FinYearId = @Fy, @ServiceType = N'Transport', @RouteId = @RouteId, @FeeSubHeadId = @TT2, @Amount = @Amt, @PeriodFrom = @T2F, @PeriodTo = @T2T, @DueDate = @T2D, @CreatedUserId = @Admin, @Result = @R OUTPUT;
    EXEC Fees.MergeServiceRate @FinYearId = @Fy, @ServiceType = N'Transport', @RouteId = @RouteId, @FeeSubHeadId = @TT3, @Amount = @Amt, @PeriodFrom = @T3F, @PeriodTo = @T3T, @DueDate = @T3D, @CreatedUserId = @Admin, @Result = @R OUTPUT;
    FETCH NEXT FROM ro INTO @RouteId, @Amt;
END
CLOSE ro; DEALLOCATE ro;
SET @Far = (SELECT TOP 1 StopId FROM Transport.Stop WHERE RouteId = (SELECT MIN(RouteId) FROM Transport.Route) ORDER BY StopOrder DESC);
IF @Far IS NOT NULL
BEGIN
    EXEC Fees.MergeServiceRate @FinYearId = @Fy, @ServiceType = N'Transport', @StopId = @Far, @FeeSubHeadId = @TT2, @Amount = 8500, @PeriodFrom = @T2F, @PeriodTo = @T2T, @DueDate = @T2D, @CreatedUserId = @Admin, @Result = @R OUTPUT;
    EXEC Fees.MergeServiceRate @FinYearId = @Fy, @ServiceType = N'Transport', @StopId = @Far, @FeeSubHeadId = @TT3, @Amount = 8500, @PeriodFrom = @T3F, @PeriodTo = @T3T, @DueDate = @T3D, @CreatedUserId = @Admin, @Result = @R OUTPUT;
END
SET @N = (SELECT COUNT(1) FROM Fees.ServiceRate); PRINT CONCAT(@N, N' hostel / transport fee rates added.');
EXEC Fees.MergeServiceDemand @FinYearId = @Fy, @ServiceType = N'Hostel', @CreatedUserId = @Admin, @Added = @A OUTPUT, @Changed = @C OUTPUT, @Result = @R OUTPUT; PRINT CONCAT(N'Hostel: ', @R);
EXEC Fees.MergeServiceDemand @FinYearId = @Fy, @ServiceType = N'Transport', @CreatedUserId = @Admin, @Added = @A OUTPUT, @Changed = @C OUTPUT, @Result = @R OUTPUT; PRINT CONCAT(N'Transport: ', @R);

/*------------------------------------------------------------------------------ an open counter for the payments */
DECLARE @Cashier SMALLINT = (SELECT TOP 1 UserId FROM Fees.CounterSession WHERE Status = N'Open' ORDER BY CASE WHEN UserId = @Admin THEN 0 ELSE 1 END, SessionId);
IF @Cashier IS NULL
BEGIN
    DECLARE @Counter SMALLINT = (SELECT TOP 1 CounterId FROM Fees.CashCounter WHERE IsActive = 1 AND AllowCash = 1 AND AllowUpi = 1 AND AllowCheque = 1
                                  AND NOT EXISTS (SELECT 1 FROM Fees.CounterSession S WHERE S.CounterId = CashCounter.CounterId AND S.Status = N'Open') ORDER BY CounterId);
    DECLARE @Sess INT;
    IF @Counter IS NOT NULL
        EXEC Fees.MergeCounterOpen @CounterId = @Counter, @OpeningFloat = 2000, @AnyCounter = 1, @SessionId = @Sess OUTPUT, @CreatedUserId = @Admin, @LoginId = @Login, @Result = @R OUTPUT;
    SET @Cashier = (SELECT TOP 1 UserId FROM Fees.CounterSession WHERE Status = N'Open' AND UserId = @Admin);
END
IF @Cashier IS NULL BEGIN PRINT 'No counter could be opened: payments, advances and the cheque bounce were not added.'; RETURN; END

/*------------------------------------------------- payments: every 3rd pays in full, every 3rd pays part, the rest owe */
DECLARE @Svc NVARCHAR(10), @St INT, @k INT, @Tot DECIMAL(12,2), @Rid INT, @Rno NVARCHAR(40);
DECLARE pay CURSOR LOCAL FAST_FORWARD FOR
    SELECT D.Source, D.StudentId, ROW_NUMBER() OVER (PARTITION BY D.Source ORDER BY D.StudentId)
    FROM Fees.FeeDemand D WHERE D.FinYearId = @Fy AND D.Source IN (N'Hostel', N'Transport') AND D.Status = N'Active' GROUP BY D.Source, D.StudentId;
OPEN pay; FETCH NEXT FROM pay INTO @Svc, @St, @k;
WHILE @@FETCH_STATUS = 0
BEGIN
    SET @x = NULL;
    IF @k % 3 = 1        -- pays the whole year (Paid)
        SELECT @x = (SELECT B.DemandId, B.Balance AS Amount FROM Fees.fnDemandBalance() B INNER JOIN Fees.FeeDemand D ON D.DemandId = B.DemandId
                     WHERE B.StudentId = @St AND D.Source = @Svc AND B.FinYearId = @Fy AND B.Balance > 0 FOR JSON PATH);
    ELSE IF @k % 6 = 0   -- pays what is due so far (Partially Paid, nothing due now)
        SELECT @x = (SELECT B.DemandId, B.Balance AS Amount FROM Fees.fnDemandBalance() B INNER JOIN Fees.FeeDemand D ON D.DemandId = B.DemandId
                     WHERE B.StudentId = @St AND D.Source = @Svc AND B.FinYearId = @Fy AND B.Balance > 0 AND B.DueDate <= CAST(GETDATE() AS DATE) FOR JSON PATH);
    ELSE IF @k % 3 = 2   -- pays half of the first line
        SELECT @x = (SELECT TOP 1 B.DemandId, CAST(ROUND(B.Balance / 2, 0) AS DECIMAL(12,2)) AS Amount FROM Fees.fnDemandBalance() B INNER JOIN Fees.FeeDemand D ON D.DemandId = B.DemandId
                     WHERE B.StudentId = @St AND D.Source = @Svc AND B.FinYearId = @Fy AND B.Balance > 0 ORDER BY B.DueDate, B.DemandId FOR JSON PATH);
    IF @x IS NOT NULL
    BEGIN
        SET @Tot = (SELECT SUM(Amount) FROM OPENJSON(@x) WITH (Amount DECIMAL(12,2) '$.Amount'));
        SET @p = CASE WHEN @k % 2 = 0 THEN CONCAT(N'[{"PayMode":"Cash","Amount":', @Tot, N'}]')
                      ELSE CONCAT(N'[{"PayMode":"UPI","Amount":', @Tot, N',"Reference":"UPI', 500000 + @St * 10 + @k, N'"}]') END;
        EXEC @Rc = Fees.MergeFeeReceipt @StudentId = @St, @AllocJson = @x, @PaymentsJson = @p, @Remarks = N'Demo payment', @CreatedUserId = @Cashier, @LoginId = @Login,
             @ReceiptId = @Rid OUTPUT, @ReceiptNo = @Rno OUTPUT, @Result = @R OUTPUT;
        IF @Rc <> 0 PRINT CONCAT(N'Payment not taken: ', @R);
    END
    FETCH NEXT FROM pay INTO @Svc, @St, @k;
END
CLOSE pay; DEALLOCATE pay;
PRINT N'Hostel / transport payments added (paid / partly paid / not paid).';

/*----------------------------------------------------------------------------- 3C: advances, refund, cheque bounce */
DECLARE @S TABLE (Rn INT PRIMARY KEY, StudentId INT);
INSERT INTO @S SELECT ROW_NUMBER() OVER (ORDER BY SUM(B.Balance) DESC, B.StudentId), B.StudentId
FROM Fees.fnDemandBalance() B INNER JOIN SchoolAcad.StudAdmnInfo X ON X.StudentId = B.StudentId AND X.StudentStatus = N'Active'
WHERE B.FinYearId = @Fy AND B.Balance > 0 GROUP BY B.StudentId;
DECLARE @S1 INT = (SELECT StudentId FROM @S WHERE Rn = 4), @S2 INT = (SELECT StudentId FROM @S WHERE Rn = 6), @S3 INT = (SELECT StudentId FROM @S WHERE Rn = 8);
-- an advance of Rs.10,000, Rs.4,000 of it used on the oldest fee
IF @S1 IS NOT NULL
BEGIN
    EXEC @Rc = Fees.MergeAdvanceReceipt @StudentId = @S1, @PaymentsJson = N'[{"PayMode":"Cash","Amount":10000}]', @Remarks = N'Paid ahead for Term 3',
         @CreatedUserId = @Cashier, @LoginId = @Login, @ReceiptId = @Rid OUTPUT, @ReceiptNo = @Rno OUTPUT, @Result = @R OUTPUT; PRINT @R;
    SELECT @x = (SELECT TOP 1 B.DemandId, CAST(CASE WHEN B.Balance < 4000 THEN B.Balance ELSE 4000 END AS DECIMAL(12,2)) AS Amount FROM Fees.fnDemandBalance() B
                 WHERE B.StudentId = @S1 AND B.Balance > 0 AND B.FinYearId = @Fy ORDER BY B.DueDate, B.DemandId FOR JSON PATH);
    IF @x IS NOT NULL EXEC Fees.MergeAdvanceAdjust @StudentId = @S1, @AllocJson = @x, @CreatedUserId = @Admin, @LoginId = @Login, @Result = @R OUTPUT; PRINT @R;
END
-- an advance by UPI kept as credit, Rs.1,000 of it refunded
IF @S2 IS NOT NULL
BEGIN
    EXEC @Rc = Fees.MergeAdvanceReceipt @StudentId = @S2, @PaymentsJson = N'[{"PayMode":"UPI","Amount":3000,"Reference":"UPI778812"}]', @Remarks = N'Paid more than due by mistake',
         @CreatedUserId = @Cashier, @LoginId = @Login, @ReceiptId = @Rid OUTPUT, @ReceiptNo = @Rno OUTPUT, @Result = @R OUTPUT; PRINT @R;
    IF @Rc = 0 EXEC Fees.MergeRefund @StudentId = @S2, @RefundType = N'Advance', @ReceiptId = @Rid, @Amount = 1000, @PayMode = N'UPI', @Reference = N'UPI-RF-1001',
         @Reason = N'Parent asked for part of the extra back', @CreatedUserId = @Admin, @LoginId = @Login, @Result = @R OUTPUT; PRINT @R;
END
-- a fee paid by cheque that bounced: the receipt is cancelled and Rs.300 bank charge added as a fine
IF @S3 IS NOT NULL
BEGIN
    DECLARE @Today NVARCHAR(10) = CONVERT(NVARCHAR(10), GETDATE(), 23);
    SELECT @x = (SELECT TOP 1 B.DemandId, B.Balance AS Amount FROM Fees.fnDemandBalance() B WHERE B.StudentId = @S3 AND B.Balance > 0 AND B.FinYearId = @Fy ORDER BY B.DueDate, B.DemandId FOR JSON PATH);
    SET @Tot = (SELECT SUM(Amount) FROM OPENJSON(@x) WITH (Amount DECIMAL(12,2) '$.Amount'));
    SET @p = CONCAT(N'[{"PayMode":"Cheque","Amount":', @Tot, N',"Reference":"004512","BankName":"Indian Bank, RS Puram","ChequeDate":"', @Today, N'"}]');
    EXEC @Rc = Fees.MergeFeeReceipt @StudentId = @S3, @AllocJson = @x, @PaymentsJson = @p, @Remarks = N'Demo cheque', @CreatedUserId = @Cashier, @LoginId = @Login,
         @ReceiptId = @Rid OUTPUT, @ReceiptNo = @Rno OUTPUT, @Result = @R OUTPUT; PRINT @R;
    IF @Rc = 0 EXEC Fees.MergeChequeBounce @ReceiptId = @Rid, @BounceDate = NULL, @Reason = N'Insufficient funds', @BankCharge = 300,
         @CreatedUserId = @Admin, @LoginId = @Login, @Result = @R OUTPUT; PRINT @R;
END
PRINT N'Phase 3 demo added.';
