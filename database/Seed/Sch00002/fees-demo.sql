-- SCH00002 DEMO DATA ONLY. Sets up fees for 2026-27 and a history of collections up to 19/12/2026. Runs once: it stops when a
-- financial year already exists. The setup goes through the application's own procedures; only the receipts of past days are
-- inserted directly, because the application always dates a receipt "now". All references are marked DEMO.
SET NOCOUNT ON; SET XACT_ABORT ON; SET DATEFIRST 1;
IF DB_NAME() <> N'SchoolErp_SCH00002' BEGIN RAISERROR(N'This script is for the demo school SCH00002 only.', 16, 1); RETURN; END
IF EXISTS (SELECT 1 FROM Fees.FinancialYear) BEGIN RAISERROR(N'Fees are already set up. Nothing was changed.', 16, 1); RETURN; END
DECLARE @U SMALLINT = 1, @rc INT, @m NVARCHAR(350), @fy SMALLINT, @id INT, @i INT, @j NVARCHAR(MAX);

/* 1. year, fees, counters */
EXEC @rc = Fees.MergeFinancialYear @YearName = N'2026-27', @FromDate = '2026-04-01', @ToDate = '2027-03-31', @IsCurrent = 1, @CreatedUserId = @U, @Result = @m OUTPUT; IF @rc <> 0 THROW 50001, @m, 1;
SET @fy = (SELECT FinYearId FROM Fees.FinancialYear WHERE YearName = N'2026-27');
DECLARE @H TABLE (Ord INT, Name NVARCHAR(80), Code NVARCHAR(10), Color NVARCHAR(9), Subs NVARCHAR(200));
INSERT INTO @H VALUES (1, N'Tuition Fee', N'TUI', N'#2563eb', N'Term 1|Term 2|Term 3'), (2, N'Examination Fee', N'EXM', N'#7c3aed', N'Annual'),
                      (3, N'Lab & Smart Class Fee', N'LAB', N'#0891b2', N'Annual'), (4, N'Activity & Sports Fee', N'ACT', N'#16a34a', N'Annual'), (5, N'Admission Fee', N'ADM', N'#b45309', N'New admission');
DECLARE @n NVARCHAR(80), @c NVARCHAR(10), @col NVARCHAR(9), @s NVARCHAR(200), @one NVARCHAR(80);
SET @i = 1;
WHILE @i <= 5
BEGIN
    SELECT @n = Name, @c = Code, @col = Color, @s = Subs FROM @H WHERE Ord = @i;
    EXEC @rc = Fees.MergeFeeHead @HeadName = @n, @HeadCode = @c, @Color = @col, @DisplayOrder = @i, @CreatedUserId = @U, @NewId = @id OUTPUT, @Result = @m OUTPUT; IF @rc <> 0 THROW 50001, @m, 1;
    DECLARE @k INT = 1, @cnt INT = LEN(@s) - LEN(REPLACE(@s, N'|', N'')) + 1;
    WHILE @k <= @cnt
    BEGIN
        SET @one = (SELECT value FROM STRING_SPLIT(@s, N'|', 1) WHERE ordinal = @k);
        EXEC @rc = Fees.MergeFeeSubHead @FeeHeadId = @id, @SubHeadName = @one, @DisplayOrder = @k, @CreatedUserId = @U, @Result = @m OUTPUT; IF @rc <> 0 THROW 50001, @m, 1;
        SET @k += 1;
    END
    SET @i += 1;
END
EXEC Fees.EnsureServiceHeads @CreatedUserId = @U;
EXEC Fees.EnsureFineHeads @CreatedUserId = @U;
DECLARE @cash NVARCHAR(50) = CONCAT(N'[', @U, N']');
EXEC @rc = Fees.MergeCashCounter @CounterName = N'Main Office Counter', @ReceiptPrefix = N'MO', @CashierUserIds = @cash, @CreatedUserId = @U, @Result = @m OUTPUT; IF @rc <> 0 THROW 50001, @m, 1;
EXEC @rc = Fees.MergeCashCounter @CounterName = N'Hostel & Transport Counter', @ReceiptPrefix = N'HT', @CashierUserIds = @cash, @CreatedUserId = @U, @Result = @m OUTPUT; IF @rc <> 0 THROW 50001, @m, 1;

/* 2. fee structure of every class, and hostel / transport rates */
DECLARE @SH TABLE (Code NVARCHAR(10), Sub NVARCHAR(80), Id INT);
INSERT INTO @SH SELECT H.HeadCode, S.SubHeadName, S.FeeSubHeadId FROM Fees.FeeSubHead S INNER JOIN Fees.FeeHead H ON H.FeeHeadId = S.FeeHeadId;
SET @i = 1;
WHILE @i <= 12
BEGIN
    SET @j = (SELECT S.Id AS FeeSubHeadId, V.Amt AS Amount, V.Due AS DueDate, CAST(CASE WHEN V.Code = N'ADM' THEN 1 ELSE 0 END AS BIT) AS ForNewOnly
              FROM (VALUES (N'TUI', N'Term 1', 7000 + 750 * @i, '2026-06-15'), (N'TUI', N'Term 2', 7000 + 750 * @i, '2026-09-15'), (N'TUI', N'Term 3', 7000 + 750 * @i, '2027-01-05'),
                           (N'EXM', N'Annual', CASE WHEN @i <= 5 THEN 1200 WHEN @i <= 10 THEN 1500 ELSE 2000 END, '2026-09-15'),
                           (N'LAB', N'Annual', CASE WHEN @i <= 5 THEN 1000 WHEN @i <= 10 THEN 2500 ELSE 4000 END, '2026-06-15'),
                           (N'ACT', N'Annual', 1000, '2026-06-15'), (N'ADM', N'New admission', 5000, NULL)) V(Code, Sub, Amt, Due)
              INNER JOIN @SH S ON S.Code = V.Code AND S.Sub = V.Sub FOR JSON PATH);
    EXEC @rc = Fees.MergeFeeStructure @FinYearId = @fy, @ClassId = @i, @LinesJson = @j, @CreatedUserId = @U, @Result = @m OUTPUT; IF @rc <> 0 THROW 50001, @m, 1;
    SET @i += 1;
END
DECLARE @T TABLE (Term NVARCHAR(10), F DATE, T DATE, Due DATE);
INSERT INTO @T VALUES (N'Term 1', '2026-06-01', '2026-08-31', '2026-06-15'), (N'Term 2', '2026-09-01', '2026-12-31', '2026-09-15'), (N'Term 3', '2027-01-01', '2027-03-31', '2027-01-05');
DECLARE @svc NVARCHAR(10), @rt TINYINT, @route SMALLINT, @sub INT, @amt DECIMAL(12,2), @f DATE, @t2 DATE, @due DATE, @pro BIT;
DECLARE r CURSOR LOCAL STATIC FOR
    SELECT N'Hostel', RT.HostelRoomTypeId, NULL, S.Id, CASE RT.HostelRoomTypeId WHEN 1 THEN 24000 WHEN 2 THEN 19000 WHEN 3 THEN 16000 ELSE 17500 END, T.F, T.T, T.Due, 1
    FROM Hostel.RoomType RT CROSS JOIN @T T INNER JOIN @SH S ON S.Code = N'HST' AND S.Sub = T.Term WHERE RT.HostelRoomTypeId <= 4
    UNION ALL SELECT N'Hostel', NULL, NULL, S.Id, 5000, '2026-06-01', '2027-03-31', '2026-06-15', 0 FROM @SH S WHERE S.Code = N'HCD'
    UNION ALL SELECT N'Transport', NULL, R.RouteId, S.Id, 2000 + 100 * CEILING(R.DistanceKm), T.F, T.T, T.Due, 1
    FROM Transport.Route R CROSS JOIN @T T INNER JOIN @SH S ON S.Code = N'TRN' AND S.Sub = T.Term WHERE R.IsActive = 1;
OPEN r; FETCH NEXT FROM r INTO @svc, @rt, @route, @sub, @amt, @f, @t2, @due, @pro;
WHILE @@FETCH_STATUS = 0
BEGIN
    EXEC @rc = Fees.MergeServiceRate @FinYearId = @fy, @ServiceType = @svc, @HostelRoomTypeId = @rt, @RouteId = @route, @FeeSubHeadId = @sub, @Amount = @amt, @PeriodFrom = @f, @PeriodTo = @t2, @DueDate = @due, @ProRata = @pro, @CreatedUserId = @U, @Result = @m OUTPUT; IF @rc <> 0 THROW 50001, @m, 1;
    FETCH NEXT FROM r INTO @svc, @rt, @route, @sub, @amt, @f, @t2, @due, @pro;
END
CLOSE r; DEALLOCATE r;

/* 3. demands */
EXEC @rc = Fees.MergeGenerateDemand @FinYearId = @fy, @ClassIdsJson = N'[1,2,3,4,5,6,7,8,9,10,11,12]', @CreatedUserId = @U, @Result = @m OUTPUT; IF @rc <> 0 THROW 50001, @m, 1; PRINT @m;
EXEC @rc = Fees.MergeServiceDemand @FinYearId = @fy, @ServiceType = N'Hostel', @CreatedUserId = @U, @Result = @m OUTPUT; IF @rc <> 0 THROW 50001, @m, 1; PRINT @m;
EXEC @rc = Fees.MergeServiceDemand @FinYearId = @fy, @ServiceType = N'Transport', @CreatedUserId = @U, @Result = @m OUTPUT; IF @rc <> 0 THROW 50001, @m, 1; PRINT @m;

/* 4. scholarships and concessions, given before the first payments */
DECLARE @tui NVARCHAR(20) = (SELECT CONCAT(N'[', FeeHeadId, N']') FROM Fees.FeeHead WHERE HeadCode = N'TUI');
EXEC @rc = Fees.MergeScholarship @Name = N'Sibling Concession', @Kind = N'Concession', @CalcType = N'Percent', @Value = 10, @FeeHeadIdsJson = @tui, @Description = N'10% of the tuition fee for a second child in the school', @CreatedUserId = @U, @Result = @m OUTPUT; IF @rc <> 0 THROW 50001, @m, 1;
EXEC @rc = Fees.MergeScholarship @Name = N'Merit Scholarship', @Kind = N'Scholarship', @CalcType = N'Percent', @Value = 25, @FeeHeadIdsJson = @tui, @Description = N'25% of the tuition fee for the class toppers', @CreatedUserId = @U, @Result = @m OUTPUT; IF @rc <> 0 THROW 50001, @m, 1;
EXEC @rc = Fees.MergeScholarship @Name = N'Staff Ward Concession', @Kind = N'Concession', @CalcType = N'Percent', @Value = 50, @FeeHeadIdsJson = @tui, @Description = N'Children of the staff', @CreatedUserId = @U, @Result = @m OUTPUT; IF @rc <> 0 THROW 50001, @m, 1;
EXEC @rc = Fees.MergeScholarship @Name = N'Sports Scholarship', @Kind = N'Scholarship', @CalcType = N'Fixed', @Value = 6000, @FeeHeadIdsJson = @tui, @Description = N'District and state level players', @CreatedUserId = @U, @Result = @m OUTPUT; IF @rc <> 0 THROW 50001, @m, 1;
DECLARE @stu INT, @sch SMALLINT, @p INT;
DECLARE a CURSOR LOCAL STATIC FOR
    SELECT StudentId, CASE WHEN rn <= 28 THEN 1 WHEN rn <= 40 THEN 2 WHEN rn <= 46 THEN 3 ELSE 4 END
    FROM (SELECT E.StudentId, ROW_NUMBER() OVER (ORDER BY HASHBYTES('MD5', CONCAT(E.StudentId, '|award')))  AS rn
          FROM SchoolAcad.StudentClassEnrollment E INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = E.StudentId AND S.StudentStatus = N'Active' AND S.AdmissionDate < '2026-06-15' WHERE E.IsCurrent = 1) X WHERE rn <= 52;
OPEN a; FETCH NEXT FROM a INTO @stu, @p;
WHILE @@FETCH_STATUS = 0
BEGIN
    SET @sch = (SELECT ScholarshipId FROM Fees.Scholarship WHERE Name = CHOOSE(@p, N'Sibling Concession', N'Merit Scholarship', N'Staff Ward Concession', N'Sports Scholarship'));
    EXEC @rc = Fees.MergeScholarshipAward @StudentId = @stu, @FinYearId = @fy, @ScholarshipId = @sch, @CanApprove = 1, @CreatedUserId = @U, @Result = @m OUTPUT; IF @rc <> 0 THROW 50001, @m, 1;
    FETCH NEXT FROM a INTO @stu, @p;
END
CLOSE a; DEALLOCATE a;
UPDATE Fees.ScholarshipAward SET RequestedAt = '2026-06-08T10:30:00', DecidedAt = '2026-06-09T11:00:00';

/* 5. receipts of past days */
BEGIN TRAN;
SELECT B.DemandId, B.StudentId, B.Balance, E.Eff,
       ABS(CAST(CHECKSUM(HASHBYTES('MD5', CONCAT(B.StudentId, '|pay'))) AS BIGINT)) % 100 AS r,
       ABS(CAST(CHECKSUM(HASHBYTES('MD5', CONCAT(B.StudentId, '|', E.Eff, '|day'))) AS BIGINT)) % 100000 AS q, S.AdmissionDate
INTO #Due
FROM Fees.fnDemandBalance() B INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = B.StudentId
CROSS APPLY (SELECT CASE WHEN S.AdmissionDate > B.DueDate THEN CAST(S.AdmissionDate AS DATE) ELSE B.DueDate END AS Eff) E
WHERE B.Balance > 0;
-- who pays: about 93 in 100 the first term, 82 the second (6 more pay half), 16 pay the January term early
SELECT L.*, CASE WHEN Eff > '2026-12-19' THEN CASE WHEN r BETWEEN 20 AND 35 THEN 1.0 ELSE 0 END
                 WHEN Eff <= '2026-08-31' OR Eff = AdmissionDate THEN CASE WHEN r < 93 THEN 1.0 ELSE 0 END
                 ELSE CASE WHEN r < 82 THEN 1.0 WHEN r < 88 THEN 0.5 ELSE 0 END END AS Part,
       CASE WHEN Eff > '2026-12-19' THEN DATEADD(DAY, q % 13, '2026-12-07')
            WHEN Eff = '2026-09-15' AND r BETWEEN 72 AND 87 THEN DATEADD(DAY, q % 18, '2026-12-01')
            WHEN Eff = AdmissionDate THEN DATEADD(DAY, q % 6, Eff)
            ELSE DATEADD(DAY, q % 28 - 10, Eff) END AS PayDate
INTO #P FROM #Due L;
DELETE FROM #P WHERE Part = 0;
UPDATE #P SET PayDate = CAST(AdmissionDate AS DATE) WHERE PayDate < CAST(AdmissionDate AS DATE);
UPDATE #P SET PayDate = DATEADD(DAY, 1, PayDate) WHERE PayDate IN ('2026-08-15', '2026-10-02', '2026-11-09');
UPDATE #P SET PayDate = DATEADD(DAY, 1, PayDate) WHERE DATEPART(WEEKDAY, PayDate) = 7;
UPDATE #P SET PayDate = '2026-12-19' WHERE PayDate > '2026-12-19';
SELECT StudentId, Eff, PayDate, MIN(q) AS q, CASE WHEN MIN(q) % 10 < 6 THEN 1 ELSE 2 END AS CounterNo,
       SUM(CASE WHEN Part = 1 THEN Balance ELSE ROUND(Balance * Part, -2) END) AS Total
INTO #R FROM #P GROUP BY StudentId, Eff, PayDate;
DECLARE @C1 SMALLINT = (SELECT CounterId FROM Fees.CashCounter WHERE ReceiptPrefix = N'MO'), @C2 SMALLINT = (SELECT CounterId FROM Fees.CashCounter WHERE ReceiptPrefix = N'HT');
INSERT INTO Fees.CounterSession (CounterId, UserId, OpenedAt, OpeningFloat, Status, ClosedAt, ClosedUserId)
SELECT CASE CounterNo WHEN 1 THEN @C1 ELSE @C2 END, @U, DATEADD(MINUTE, CASE CounterNo WHEN 1 THEN 540 ELSE 810 END, CAST(PayDate AS DATETIME)), 2000, N'Closed',
       DATEADD(MINUTE, CASE CounterNo WHEN 1 THEN 790 ELSE 990 END, CAST(PayDate AS DATETIME)), @U
FROM (SELECT DISTINCT PayDate, CounterNo FROM #R) X ORDER BY PayDate, CounterNo;
SELECT R.*, CASE R.CounterNo WHEN 1 THEN @C1 ELSE @C2 END AS CounterId,
       DATEADD(MINUTE, CASE R.CounterNo WHEN 1 THEN 550 + q % 225 ELSE 820 + q % 160 END, CAST(R.PayDate AS DATETIME)) AS At, CAST(NULL AS INT) AS Seq
INTO #N FROM #R R;
;WITH O AS (SELECT Seq, ROW_NUMBER() OVER (PARTITION BY CounterId ORDER BY At, StudentId, Eff) AS n FROM #N) UPDATE O SET Seq = n;
INSERT INTO Fees.FeeReceipt (ReceiptNo, SeqNo, FinYearId, CounterId, SessionId, StudentId, StudentName, ClassSectionName, AdmissionNo, ReceiptDate, TotalAmount, CreatedUserId, CreatedDateTime, LoginId)
SELECT CONCAT(CASE N.CounterNo WHEN 1 THEN N'MO' ELSE N'HT' END, N'/2026-27/', RIGHT(CONCAT(N'000000', N.Seq), 6)), N.Seq, @fy, N.CounterId, CS.SessionId, S.StudentId,
       CONCAT_WS(N' ', S.FirstName, S.MiddleName, S.LastName), CONCAT(CM.ClassName, N' - ', SM.SectionName), S.AdmissionNo, N.At, N.Total, @U, N.At, 0
FROM #N N INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = N.StudentId
INNER JOIN Fees.CounterSession CS ON CS.CounterId = N.CounterId AND CAST(CS.OpenedAt AS DATE) = N.PayDate
INNER JOIN SchoolAcad.StudentClassEnrollment E ON E.StudentId = S.StudentId AND E.IsCurrent = 1
INNER JOIN SchoolAcad.ClassSectionAllotment CA ON CA.ClassSectionAllotmentId = E.ClassSectionAllotmentId
INNER JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = CA.ClassId INNER JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CA.SectionId
ORDER BY N.At, N.CounterId;
INSERT INTO Fees.FeeReceiptLine (ReceiptId, DemandId, Amount)
SELECT R.ReceiptId, P.DemandId, CASE WHEN P.Part = 1 THEN P.Balance ELSE ROUND(P.Balance * P.Part, -2) END
FROM #P P INNER JOIN #N N ON N.StudentId = P.StudentId AND N.Eff = P.Eff AND N.PayDate = P.PayDate
INNER JOIN Fees.FeeReceipt R ON R.CounterId = N.CounterId AND R.SeqNo = N.Seq AND R.FinYearId = @fy;
INSERT INTO Fees.FeeReceiptPayment (ReceiptId, PayMode, Amount, Reference, BankName, ChequeDate)
SELECT R.ReceiptId, M.Mode, R.TotalAmount, CASE WHEN M.Mode <> N'Cash' THEN CONCAT(N'DEMO', RIGHT(CONCAT(N'000000', R.ReceiptId), 6)) END,
       CASE WHEN M.Mode = N'Cheque' THEN CHOOSE(1 + R.ReceiptId % 3, N'State Bank of India', N'Indian Bank', N'Canara Bank') END, CASE WHEN M.Mode = N'Cheque' THEN CAST(R.ReceiptDate AS DATE) END
FROM Fees.FeeReceipt R CROSS APPLY (SELECT ABS(CAST(CHECKSUM(HASHBYTES('MD5', CONCAT(R.ReceiptId, '|mode'))) AS BIGINT)) % 100 AS h) H
CROSS APPLY (SELECT CASE WHEN H.h < 30 THEN N'Cash' WHEN H.h < 74 THEN N'UPI' WHEN H.h < 84 THEN N'Card' WHEN H.h < 93 THEN N'Cheque' ELSE N'Bank transfer' END AS Mode) M;
-- the day close of every counter: the count matches
UPDATE S SET ExpectedTotal = T.Total, CountedTotal = T.Total, Difference = 0, CountedJson = T.J
FROM Fees.CounterSession S CROSS APPLY (
    SELECT SUM(X.Amt) AS Total, CONCAT(N'{', STRING_AGG(CONCAT(N'"', X.PayMode, N'":', X.Amt), N','), N'}') AS J
    FROM (SELECT M.PayMode, ISNULL((SELECT SUM(P.Amount) FROM Fees.FeeReceiptPayment P INNER JOIN Fees.FeeReceipt R ON R.ReceiptId = P.ReceiptId WHERE R.SessionId = S.SessionId AND P.PayMode = M.PayMode), 0)
                 + CASE WHEN M.PayMode = N'Cash' THEN S.OpeningFloat ELSE 0 END AS Amt
          FROM (VALUES (N'Cash'), (N'UPI'), (N'Card'), (N'Cheque'), (N'DD'), (N'Bank transfer')) M(PayMode)) X) T;
COMMIT;

/* 6. a few scholarship requests waiting for approval */
DECLARE w CURSOR LOCAL STATIC FOR SELECT TOP 4 B.StudentId FROM Fees.fnDemandBalance() B INNER JOIN Fees.FeeSubHead S ON S.FeeSubHeadId = B.FeeSubHeadId INNER JOIN Fees.FeeHead H ON H.FeeHeadId = S.FeeHeadId
    WHERE H.HeadCode = N'TUI' AND B.DueDate > '2026-12-31' AND B.Balance > 8000 AND NOT EXISTS (SELECT 1 FROM Fees.ScholarshipAward A WHERE A.StudentId = B.StudentId) ORDER BY HASHBYTES('MD5', CONCAT(B.StudentId, '|wait'));
OPEN w; FETCH NEXT FROM w INTO @stu; SET @sch = (SELECT ScholarshipId FROM Fees.Scholarship WHERE Name = N'Sports Scholarship');
WHILE @@FETCH_STATUS = 0
BEGIN
    EXEC @rc = Fees.MergeScholarshipAward @StudentId = @stu, @FinYearId = @fy, @ScholarshipId = @sch, @Remarks = N'Selected for the state team', @CreatedUserId = @U, @Result = @m OUTPUT; IF @rc <> 0 THROW 50001, @m, 1;
    FETCH NEXT FROM w INTO @stu;
END
CLOSE w; DEALLOCATE w;
PRINT 'fees ready';
