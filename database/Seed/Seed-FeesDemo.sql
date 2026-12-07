/* Sample Fees & Billing data for testing and demonstration (demo school). Runs only when no fee data exists.
   sqlcmd -S <server> -E -I -d SchoolErp_SCH00001 -i Seed-FeesDemo.sql
   Adds: years 2025-26 (closed) and 2026-27 (current); 7 fees / 10 sub-fees; a fee structure for every class; counters C1 and C2
   (admin as cashier); the Accountant and Cashier roles; demands for all students; past receipts June - November 2026 with day
   closes (one ₹20 short, one cancelled receipt, one 50% waiver) and today's counter C1 left open with 3 receipts.
   Remove (all fee data):
     DELETE FROM Fees.FeeReceiptPayment; DELETE FROM Fees.FeeReceiptLine; DELETE FROM Fees.FeeReceipt; DELETE FROM Fees.FeeDemand;
     DELETE FROM Fees.CounterSession; DELETE FROM Fees.CounterUser; DELETE FROM Fees.CashCounter; DELETE FROM Fees.FeeStructure;
     DELETE FROM Fees.FeeSubHead; DELETE FROM Fees.FeeHead; DELETE FROM Fees.FinancialYear;  */
SET NOCOUNT ON; SET XACT_ABORT ON;
IF EXISTS (SELECT 1 FROM Fees.FinancialYear) BEGIN RAISERROR('Fee data already exists - sample not added.', 16, 1); RETURN; END
DECLARE @R NVARCHAR(350), @Id INT, @Rc INT, @U SMALLINT = 1, @Today DATE = CAST(GETDATE() AS DATE);

BEGIN TRAN;
/* ---------------------------------------------------------------- years */
EXEC @Rc = Fees.MergeFinancialYear @YearName = N'2025-26', @FromDate = '2025-04-01', @ToDate = '2026-03-31', @IsCurrent = 0, @IsClosed = 1, @CreatedUserId = @U, @Result = @R OUTPUT;
EXEC @Rc = Fees.MergeFinancialYear @YearName = N'2026-27', @FromDate = '2026-04-01', @ToDate = '2027-03-31', @IsCurrent = 1, @IsClosed = 0, @CreatedUserId = @U, @Result = @R OUTPUT;
IF @Rc <> 0 BEGIN RAISERROR(@R, 16, 1); RETURN; END
DECLARE @Fy SMALLINT = (SELECT FinYearId FROM Fees.FinancialYear WHERE YearName = N'2026-27');

/* ---------------------------------------------------------------- fees and sub-fees */
DECLARE @H TABLE (Ord INT, Code NVARCHAR(10), Name NVARCHAR(80), Color NVARCHAR(9), Subs NVARCHAR(200), Refund BIT);
INSERT INTO @H VALUES
 (1, N'TF',  N'Tuition Fee',          N'#2563eb', N'Term 1|Term 2|Term 3', 0),
 (2, N'ADM', N'Admission Fee',        N'#7c3aed', N'Admission', 0),
 (3, N'CD',  N'Caution Deposit',      N'#0d9488', N'Caution Deposit', 1),
 (4, N'BU',  N'Books & Uniform',      N'#ea580c', N'Books|Uniform', 0),
 (5, N'EXM', N'Examination Fee',      N'#db2777', N'Exam Fee', 0),
 (6, N'LAB', N'Computer Lab Fee',     N'#16a34a', N'Computer Lab', 0),
 (7, N'SPT', N'Sports & Activities',  N'#ca8a04', N'Sports & Activities', 0);
DECLARE @Ord INT = 1, @Code NVARCHAR(10), @Name NVARCHAR(80), @Color NVARCHAR(9), @Subs NVARCHAR(200), @Refund BIT, @HeadId INT;
WHILE @Ord <= 7
BEGIN
    SELECT @Code = Code, @Name = Name, @Color = Color, @Subs = Subs, @Refund = Refund FROM @H WHERE Ord = @Ord;
    EXEC Fees.MergeFeeHead @HeadName = @Name, @HeadCode = @Code, @Color = @Color, @DisplayOrder = @Ord, @CreatedUserId = @U, @NewId = @HeadId OUTPUT, @Result = @R OUTPUT;
    DECLARE @i INT, @Sub NVARCHAR(80);
    SET @i = 1;
    DECLARE sc CURSOR LOCAL FAST_FORWARD FOR SELECT value FROM STRING_SPLIT(@Subs, N'|', 1) ORDER BY ordinal;
    OPEN sc; FETCH NEXT FROM sc INTO @Sub;
    WHILE @@FETCH_STATUS = 0
    BEGIN
        EXEC Fees.MergeFeeSubHead @FeeHeadId = @HeadId, @SubHeadName = @Sub, @IsRefundable = @Refund, @DisplayOrder = @i, @CreatedUserId = @U, @Result = @R OUTPUT;
        SET @i += 1; FETCH NEXT FROM sc INTO @Sub;
    END
    CLOSE sc; DEALLOCATE sc;
    SET @Ord += 1;
END
DECLARE @S TABLE (K NVARCHAR(10) PRIMARY KEY, Id INT);
INSERT INTO @S SELECT CASE S.SubHeadName WHEN N'Term 1' THEN N'T1' WHEN N'Term 2' THEN N'T2' WHEN N'Term 3' THEN N'T3' WHEN N'Admission' THEN N'ADM'
       WHEN N'Caution Deposit' THEN N'CD' WHEN N'Books' THEN N'BOOK' WHEN N'Uniform' THEN N'UNI' WHEN N'Exam Fee' THEN N'EXM'
       WHEN N'Computer Lab' THEN N'LAB' ELSE N'SPT' END, S.FeeSubHeadId FROM Fees.FeeSubHead S;

/* ---------------------------------------------------------------- fee structure per class */
DECLARE @Tu TABLE (ClassId INT PRIMARY KEY, Term DECIMAL(12,2), Books DECIMAL(12,2), Exam DECIMAL(12,2), Lab DECIMAL(12,2));
INSERT INTO @Tu SELECT C.ClassId,
   CASE WHEN C.ClassName IN (N'Class 1', N'Class 2') THEN 6000 WHEN C.ClassName = N'Class 3' THEN 6500 WHEN C.ClassName IN (N'Class 4', N'Class 5') THEN 7000
        WHEN C.ClassName = N'Class 6' THEN 8000 WHEN C.ClassName = N'Class 10' THEN 10000 ELSE 12000 END,
   CASE WHEN C.ClassName IN (N'Class 10', N'Class 11') THEN 4500 ELSE 3500 END,
   CASE WHEN C.ClassName IN (N'Class 10', N'Class 11') THEN 2500 ELSE 1500 END,
   CASE WHEN C.ClassName IN (N'Class 1', N'Class 2') THEN 0 ELSE 1500 END
FROM SchoolAcad.ClassMaster C WHERE C.IsActive = 1;
DECLARE @ClassId INT, @Json NVARCHAR(MAX);
DECLARE cc CURSOR LOCAL FAST_FORWARD FOR SELECT ClassId FROM @Tu;
OPEN cc; FETCH NEXT FROM cc INTO @ClassId;
WHILE @@FETCH_STATUS = 0
BEGIN
    SET @Json = (SELECT S.Id AS FeeSubHeadId, L.Amount, L.DueDate, L.ForNewOnly FROM (
        SELECT N'T1' K, T.Term Amount, CAST('2026-06-15' AS DATE) DueDate, CAST(0 AS BIT) ForNewOnly FROM @Tu T WHERE T.ClassId = @ClassId
        UNION ALL SELECT N'T2', T.Term, '2026-10-15', 0 FROM @Tu T WHERE T.ClassId = @ClassId
        UNION ALL SELECT N'T3', T.Term, '2027-01-15', 0 FROM @Tu T WHERE T.ClassId = @ClassId
        UNION ALL SELECT N'ADM', 5000, NULL, 1
        UNION ALL SELECT N'CD', 2000, NULL, 1
        UNION ALL SELECT N'BOOK', T.Books, '2026-06-10', 0 FROM @Tu T WHERE T.ClassId = @ClassId
        UNION ALL SELECT N'UNI', 2500, '2026-06-10', 0
        UNION ALL SELECT N'EXM', T.Exam, '2026-09-01', 0 FROM @Tu T WHERE T.ClassId = @ClassId
        UNION ALL SELECT N'LAB', T.Lab, '2026-07-15', 0 FROM @Tu T WHERE T.ClassId = @ClassId AND T.Lab > 0
        UNION ALL SELECT N'SPT', 1000, '2026-08-01', 0) L INNER JOIN @S S ON S.K = L.K FOR JSON PATH);
    EXEC @Rc = Fees.MergeFeeStructure @FinYearId = @Fy, @ClassId = @ClassId, @LinesJson = @Json, @CreatedUserId = @U, @Result = @R OUTPUT;
    IF @Rc <> 0 BEGIN RAISERROR(@R, 16, 1); RETURN; END
    FETCH NEXT FROM cc INTO @ClassId;
END
CLOSE cc; DEALLOCATE cc;

/* ---------------------------------------------------------------- counters, roles, demands */
EXEC Fees.MergeCashCounter @CounterName = N'Counter 1 - Main Office', @ReceiptPrefix = N'C1', @AllowDd = 0, @CashierUserIds = N'[1]', @CreatedUserId = @U, @Result = @R OUTPUT;
EXEC Fees.MergeCashCounter @CounterName = N'Counter 2 - Admission Desk', @ReceiptPrefix = N'C2', @CashierUserIds = N'[1]', @CreatedUserId = @U, @Result = @R OUTPUT;
EXEC Fees.MergeFeeRoles @CreatedUserId = @U, @Result = @R OUTPUT;
SET @Json = (SELECT CONCAT(N'[', STRING_AGG(CAST(ClassId AS NVARCHAR(10)), N','), N']') FROM @Tu);
EXEC @Rc = Fees.MergeGenerateDemand @FinYearId = @Fy, @ClassIdsJson = @Json, @CreatedUserId = @U, @Result = @R OUTPUT;
IF @Rc <> 0 BEGIN RAISERROR(@R, 16, 1); RETURN; END
DECLARE @C1 SMALLINT = (SELECT CounterId FROM Fees.CashCounter WHERE ReceiptPrefix = N'C1'), @C2 SMALLINT = (SELECT CounterId FROM Fees.CashCounter WHERE ReceiptPrefix = N'C2');

/* ---------------------------------------------------------------- past collections (batches) */
DECLARE @B TABLE (BatchNo INT, BaseDate DATE, K NVARCHAR(10));
INSERT INTO @B VALUES (1, '2026-06-08', N'ADM'), (1, '2026-06-08', N'CD'), (1, '2026-06-08', N'BOOK'), (1, '2026-06-08', N'UNI'), (1, '2026-06-08', N'T1'),
                      (2, '2026-07-20', N'LAB'), (2, '2026-07-20', N'SPT'), (3, '2026-09-01', N'EXM'), (4, '2026-10-08', N'T2'), (5, @Today, N'T2');
DECLARE @Sess TABLE (CounterId SMALLINT, D DATE, SessionId INT);
DECLARE @Batch INT = 1, @Stu INT, @Base DATE, @When DATETIME, @Ctr SMALLINT, @Sid INT, @Rid INT, @Tot DECIMAL(12,2), @Mode INT, @n INT = 0;
DECLARE @L TABLE (StudentId INT, DemandId INT, Amount DECIMAL(12,2));
WHILE @Batch <= 5
BEGIN
    DELETE FROM @L;
    INSERT INTO @L
    SELECT D.StudentId, D.DemandId, CASE WHEN @Batch = 1 AND D.StudentId % 7 = 0 AND S.K = N'T1' THEN ROUND(D.Balance / 2, 0) ELSE D.Balance END
    FROM Fees.fnDemandBalance() D INNER JOIN @S S ON S.Id = D.FeeSubHeadId INNER JOIN @B B ON B.K = S.K AND B.BatchNo = @Batch
    WHERE D.FinYearId = @Fy AND D.Balance > 0
      AND NOT (@Batch = 1 AND D.StudentId % 7 = 0 AND S.K IN (N'ADM', N'CD'))
      AND (@Batch <> 2 OR D.StudentId % 3 <> 0) AND (@Batch <> 3 OR D.StudentId % 4 <> 0)
      AND (@Batch <> 4 OR D.StudentId % 5 NOT IN (0, 1)) AND (@Batch <> 5 OR D.StudentId % 5 = 1);
    IF @Batch = 5 DELETE FROM @L WHERE StudentId NOT IN (SELECT TOP 3 StudentId FROM @L GROUP BY StudentId ORDER BY StudentId);
    SET @Base = (SELECT TOP 1 BaseDate FROM @B WHERE BatchNo = @Batch);
    DECLARE stc CURSOR LOCAL FAST_FORWARD FOR SELECT DISTINCT StudentId FROM @L ORDER BY StudentId;
    OPEN stc; FETCH NEXT FROM stc INTO @Stu;
    WHILE @@FETCH_STATUS = 0
    BEGIN
        SET @n += 1;
        SET @When = CASE WHEN @Batch = 5 THEN DATEADD(MINUTE, 9 * 60 + 20 + @n % 50, CAST(@Today AS DATETIME))
                         ELSE DATEADD(MINUTE, 9 * 60 + 15 + (@n * 17) % 420, CAST(DATEADD(DAY, @Stu % 6, @Base) AS DATETIME)) END;
        SET @Ctr = CASE WHEN @Batch = 5 OR @Stu % 2 = 0 THEN @C1 ELSE @C2 END;
        SET @Sid = (SELECT SessionId FROM @Sess WHERE CounterId = @Ctr AND D = CAST(@When AS DATE));
        IF @Sid IS NULL
        BEGIN
            INSERT INTO Fees.CounterSession (CounterId, UserId, OpenedAt, OpeningFloat, Status, ClosedAt, ClosedUserId)
            VALUES (@Ctr, @U, DATEADD(HOUR, 9, CAST(CAST(@When AS DATE) AS DATETIME)), 2000, CASE WHEN @Batch = 5 THEN N'Open' ELSE N'Closed' END,
                    CASE WHEN @Batch = 5 THEN NULL ELSE DATEADD(MINUTE, 17 * 60 + 30, CAST(CAST(@When AS DATE) AS DATETIME)) END, CASE WHEN @Batch = 5 THEN NULL ELSE @U END);
            SET @Sid = SCOPE_IDENTITY();
            INSERT INTO @Sess VALUES (@Ctr, CAST(@When AS DATE), @Sid);
        END
        SET @Tot = (SELECT SUM(Amount) FROM @L WHERE StudentId = @Stu);
        INSERT INTO Fees.FeeReceipt (ReceiptNo, SeqNo, FinYearId, CounterId, SessionId, StudentId, StudentName, ClassSectionName, AdmissionNo, ReceiptDate, TotalAmount, Remarks, CreatedUserId, CreatedDateTime, LoginId)
        SELECT TOP 1 CONCAT(N'TMP', NEWID()), 0, @Fy, @Ctr, @Sid, S.StudentId, CONCAT_WS(N' ', S.FirstName, S.MiddleName, S.LastName), CONCAT(CM.ClassName, N' - ', SM.SectionName),
               S.AdmissionNo, @When, @Tot, N'Sample data', @U, @When, 0
        FROM SchoolAcad.StudAdmnInfo S
        LEFT JOIN SchoolAcad.StudentClassEnrollment E ON E.StudentId = S.StudentId
        LEFT JOIN SchoolAcad.ClassSectionAllotment CS ON CS.ClassSectionAllotmentId = E.ClassSectionAllotmentId
        LEFT JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = CS.ClassId
        LEFT JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CS.SectionId
        WHERE S.StudentId = @Stu ORDER BY E.IsCurrent DESC, E.AcadYearId DESC;
        SET @Rid = SCOPE_IDENTITY();
        INSERT INTO Fees.FeeReceiptLine (ReceiptId, DemandId, Amount) SELECT @Rid, DemandId, Amount FROM @L WHERE StudentId = @Stu;
        SET @Mode = (@Stu + @Batch) % 6;
        IF @Mode = 5 AND @Tot > 2000
            INSERT INTO Fees.FeeReceiptPayment (ReceiptId, PayMode, Amount, Reference) VALUES (@Rid, N'Cash', 2000, NULL), (@Rid, N'UPI', @Tot - 2000, CONCAT(N'UTR6', RIGHT(CONCAT(N'00000000', @Rid * 7919), 8)));
        ELSE
            INSERT INTO Fees.FeeReceiptPayment (ReceiptId, PayMode, Amount, Reference, BankName, ChequeDate)
            VALUES (@Rid, CASE @Mode WHEN 2 THEN N'UPI' WHEN 3 THEN N'Card' WHEN 4 THEN N'Cheque' ELSE N'Cash' END, @Tot,
                    CASE @Mode WHEN 2 THEN CONCAT(N'UTR6', RIGHT(CONCAT(N'00000000', @Rid * 7919), 8)) WHEN 3 THEN CONCAT(N'APR', RIGHT(CONCAT(N'000000', @Rid * 613), 6))
                               WHEN 4 THEN RIGHT(CONCAT(N'000000', 400100 + @Rid), 6) END,
                    CASE WHEN @Mode = 4 THEN N'Indian Bank' END, CASE WHEN @Mode = 4 THEN CAST(@When AS DATE) END);
        FETCH NEXT FROM stc INTO @Stu;
    END
    CLOSE stc; DEALLOCATE stc;
    SET @Batch += 1;
END

/* receipt numbers in date order per counter */
;WITH N AS (SELECT R.ReceiptId, C.ReceiptPrefix, ROW_NUMBER() OVER (PARTITION BY R.CounterId ORDER BY R.ReceiptDate, R.ReceiptId) AS Seq
            FROM Fees.FeeReceipt R INNER JOIN Fees.CashCounter C ON C.CounterId = R.CounterId WHERE R.FinYearId = @Fy)
UPDATE R SET SeqNo = N.Seq, ReceiptNo = CONCAT(N.ReceiptPrefix, N'/2026-27/', RIGHT(CONCAT(N'000000', N.Seq), 6))
FROM Fees.FeeReceipt R INNER JOIN N ON N.ReceiptId = R.ReceiptId;

/* one cancelled receipt (its exam fee is due again) */
UPDATE TOP (1) R SET Status = N'Cancelled', CancelReason = N'Wrong student chosen at the counter (sample)', CancelledUserId = @U, CancelledDateTime = DATEADD(MINUTE, 8, R.ReceiptDate)
FROM Fees.FeeReceipt R WHERE R.ReceiptId = (SELECT MIN(X.ReceiptId) FROM Fees.FeeReceipt X INNER JOIN Fees.FeeReceiptLine L ON L.ReceiptId = X.ReceiptId
                                            INNER JOIN Fees.FeeDemand D ON D.DemandId = L.DemandId WHERE D.FeeSubHeadId = (SELECT Id FROM @S WHERE K = N'EXM'));

/* day close figures of the past sessions (one with a small shortage) */
UPDATE S SET ExpectedTotal = S.OpeningFloat + ISNULL(P.Total, 0),
       CountedTotal = S.OpeningFloat + ISNULL(P.Total, 0) - CASE WHEN S.SessionId = (SELECT MIN(SessionId) FROM Fees.CounterSession WHERE CounterId = @C2) THEN 20 ELSE 0 END,
       Difference = - CASE WHEN S.SessionId = (SELECT MIN(SessionId) FROM Fees.CounterSession WHERE CounterId = @C2) THEN 20 ELSE 0 END,
       CloseRemarks = CASE WHEN S.SessionId = (SELECT MIN(SessionId) FROM Fees.CounterSession WHERE CounterId = @C2) THEN N'₹20 short - change given to a parent (sample)' END,
       CountedJson = (SELECT CONCAT(N'{', STRING_AGG(CONCAT(N'"', M.PayMode, N'":', M.Amt), N','), N'}') FROM (
                        SELECT P2.PayMode, SUM(P2.Amount) + CASE WHEN P2.PayMode = N'Cash' THEN S.OpeningFloat ELSE 0 END AS Amt
                        FROM Fees.FeeReceiptPayment P2 INNER JOIN Fees.FeeReceipt R2 ON R2.ReceiptId = P2.ReceiptId AND R2.Status = N'Active' WHERE R2.SessionId = S.SessionId GROUP BY P2.PayMode) M)
FROM Fees.CounterSession S
OUTER APPLY (SELECT SUM(P.Amount) AS Total FROM Fees.FeeReceiptPayment P INNER JOIN Fees.FeeReceipt R ON R.ReceiptId = P.ReceiptId AND R.Status = N'Active' WHERE R.SessionId = S.SessionId) P
WHERE S.Status = N'Closed';

/* a waiver */
DECLARE @Wd INT = (SELECT TOP 1 D.DemandId FROM Fees.FeeDemand D WHERE D.FeeSubHeadId = (SELECT Id FROM @S WHERE K = N'T3') AND D.ClassId = (SELECT ClassId FROM SchoolAcad.ClassMaster WHERE ClassName = N'Class 2') ORDER BY D.StudentId);
DECLARE @Wa DECIMAL(12,2) = (SELECT Amount / 2 FROM Fees.FeeDemand WHERE DemandId = @Wd);
IF @Wd IS NOT NULL EXEC Fees.MergeFeeDemandWaive @DemandId = @Wd, @WaivedAmount = @Wa, @Reason = N'Staff child concession - 50% (sample)', @CreatedUserId = @U, @Result = @R OUTPUT;
COMMIT;

SELECT (SELECT COUNT(1) FROM Fees.FeeHead) Fees, (SELECT COUNT(1) FROM Fees.FeeSubHead) SubFees, (SELECT COUNT(1) FROM Fees.FeeStructure) StructureLines,
       (SELECT COUNT(1) FROM Fees.FeeDemand) DemandLines, (SELECT COUNT(1) FROM Fees.FeeReceipt) Receipts, (SELECT COUNT(1) FROM Fees.FeeReceipt WHERE Status = N'Cancelled') Cancelled,
       (SELECT COUNT(1) FROM Fees.CounterSession) Sessions, (SELECT SUM(TotalAmount) FROM Fees.FeeReceipt WHERE Status = N'Active') Collected;
