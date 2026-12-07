/*=========================================================================================================
  Fees & Billing, phase 3C: the gaps found in the review (approved 2026-12-04, "Admission and Billing Review").
    - Advance / excess payment: an advance receipt (Fees.FeeReceipt.IsAdvance = 1) takes money with no fee line.
      Using the credit later adds receipt lines to that receipt, so the fees it pays show as paid everywhere
      (fnDemandBalance counts every active receipt line). What is left = total - used - refunded.
    - Refunds (Fees.Refund): a refundable deposit (sub-fee IsRefundable, e.g. Caution Deposit) when the student
      leaves, less any deduction; or unused advance credit. Refunds are money paid out: they never change the fees.
    - Cheque / DD bounce (Fees.ChequeBounce): cancels the receipt (its fees are due again), records the bounce and,
      if asked, adds the bank charge as a fine.
    - Fee clearance: what a student still owes and what is to be refunded, for the TC page warning (D9: warn, never
      block) and the list of students who left with dues or deposits.
    - Year-end carry forward (Fees.CarryForward): the unpaid balance of a year becomes one "Previous Year Dues ·
      Arrears" line in the next year; the old lines are closed with the reason "Carried forward to <year>". Undo is
      allowed while nothing of the arrears line is paid.
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

/*--------------------------------------------------------------------------------------------------- tables */
IF COL_LENGTH(N'Fees.FeeReceipt', N'IsAdvance') IS NULL
    ALTER TABLE Fees.FeeReceipt ADD IsAdvance BIT NOT NULL CONSTRAINT DF__FeesFeeReceipt__IsAdvance DEFAULT 0;
GO
-- "Previous Year Dues" is a fee of its own kind: never in the class fee structure
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = N'CK__FeesFeeHead__ServiceType' AND definition NOT LIKE N'%Arrears%')
BEGIN
    ALTER TABLE Fees.FeeHead DROP CONSTRAINT CK__FeesFeeHead__ServiceType;
    ALTER TABLE Fees.FeeHead ADD CONSTRAINT CK__FeesFeeHead__ServiceType CHECK (ServiceType IS NULL OR ServiceType IN (N'Hostel', N'Transport', N'Arrears'));
END
GO
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = N'CK__FeesFeeDemand__Source' AND definition NOT LIKE N'%Arrears%')
BEGIN
    ALTER TABLE Fees.FeeDemand DROP CONSTRAINT CK__FeesFeeDemand__Source;
    ALTER TABLE Fees.FeeDemand ADD CONSTRAINT CK__FeesFeeDemand__Source CHECK (Source IN (N'Generated', N'Manual', N'Fine', N'Hostel', N'Transport', N'Arrears'));
END
GO
IF OBJECT_ID(N'Fees.Refund', N'U') IS NULL
    CREATE TABLE Fees.Refund
    (
        RefundId         INT            NOT NULL IDENTITY(1,1),
        RefundNo         NVARCHAR(40)   NOT NULL,
        SeqNo            INT            NOT NULL,
        FinYearId        SMALLINT       NOT NULL,
        StudentId        INT            NOT NULL,
        RefundType       NVARCHAR(10)   NOT NULL,       -- Deposit | Advance
        DemandId         INT            NULL,           -- Deposit: the deposit line
        ReceiptId        INT            NULL,           -- Advance: the advance receipt
        Deduction        DECIMAL(12,2)  NOT NULL DEFAULT 0,   -- kept from a deposit (damage, dues…)
        Amount           DECIMAL(12,2)  NOT NULL,       -- paid back
        PayMode          NVARCHAR(20)   NOT NULL,
        Reference        NVARCHAR(60)   NULL,
        RefundDate       DATE           NOT NULL,
        Reason           NVARCHAR(300)  NOT NULL,
        Status           NVARCHAR(10)   NOT NULL DEFAULT N'Active',
        CancelReason     NVARCHAR(300)  NULL,
        CancelledUserId  SMALLINT       NULL,
        CancelledDateTime DATETIME      NULL,
        CreatedUserId    SMALLINT       NOT NULL,
        CreatedDateTime  DATETIME       NOT NULL DEFAULT GETDATE(),
        LoginId          BIGINT         NOT NULL,
        CONSTRAINT PK__FeesRefund PRIMARY KEY (RefundId),
        CONSTRAINT UQ__FeesRefund__No UNIQUE (RefundNo),
        CONSTRAINT CK__FeesRefund__Type CHECK ((RefundType = N'Deposit' AND DemandId IS NOT NULL AND ReceiptId IS NULL)
                                            OR (RefundType = N'Advance' AND ReceiptId IS NOT NULL AND DemandId IS NULL AND Deduction = 0)),
        CONSTRAINT CK__FeesRefund__Amount CHECK (Amount >= 0 AND Deduction >= 0 AND Amount + Deduction > 0),
        CONSTRAINT CK__FeesRefund__Mode CHECK (PayMode IN (N'Cash', N'UPI', N'Cheque', N'Bank transfer', N'Adjusted')),
        CONSTRAINT CK__FeesRefund__Status CHECK (Status IN (N'Active', N'Cancelled')),
        CONSTRAINT FK__FeesRefund__Student FOREIGN KEY (StudentId) REFERENCES SchoolAcad.StudAdmnInfo(StudentId),
        CONSTRAINT FK__FeesRefund__Demand FOREIGN KEY (DemandId) REFERENCES Fees.FeeDemand(DemandId),
        CONSTRAINT FK__FeesRefund__Receipt FOREIGN KEY (ReceiptId) REFERENCES Fees.FeeReceipt(ReceiptId),
        CONSTRAINT FK__FeesRefund__Year FOREIGN KEY (FinYearId) REFERENCES Fees.FinancialYear(FinYearId)
    );
GO
IF OBJECT_ID(N'Fees.ChequeBounce', N'U') IS NULL
    CREATE TABLE Fees.ChequeBounce
    (
        BounceId         INT            NOT NULL IDENTITY(1,1),
        ReceiptId        INT            NOT NULL,
        StudentId        INT            NOT NULL,
        BounceDate       DATE           NOT NULL,
        Reason           NVARCHAR(300)  NOT NULL,
        BankCharge       DECIMAL(12,2)  NOT NULL DEFAULT 0,
        FineDemandId     INT            NULL,           -- the bank charge, added as a fine
        CreatedUserId    SMALLINT       NOT NULL,
        CreatedDateTime  DATETIME       NOT NULL DEFAULT GETDATE(),
        LoginId          BIGINT         NOT NULL,
        CONSTRAINT PK__FeesChequeBounce PRIMARY KEY (BounceId),
        CONSTRAINT UQ__FeesChequeBounce__Receipt UNIQUE (ReceiptId),
        CONSTRAINT FK__FeesChequeBounce__Receipt FOREIGN KEY (ReceiptId) REFERENCES Fees.FeeReceipt(ReceiptId),
        CONSTRAINT FK__FeesChequeBounce__Student FOREIGN KEY (StudentId) REFERENCES SchoolAcad.StudAdmnInfo(StudentId)
    );
GO
IF OBJECT_ID(N'Fees.CarryForward', N'U') IS NULL
    CREATE TABLE Fees.CarryForward
    (
        CarryId          INT            NOT NULL IDENTITY(1,1),
        FromFinYearId    SMALLINT       NOT NULL,
        ToFinYearId      SMALLINT       NOT NULL,
        StudentId        INT            NOT NULL,
        NewDemandId      INT            NOT NULL,       -- the arrears line of the new year
        Amount           DECIMAL(12,2)  NOT NULL,
        Status           NVARCHAR(10)   NOT NULL DEFAULT N'Active',
        CreatedUserId    SMALLINT       NOT NULL,
        CreatedDateTime  DATETIME       NOT NULL DEFAULT GETDATE(),
        ModifiedUserId   SMALLINT       NULL,
        ModifiedDateTime DATETIME       NULL,
        LoginId          BIGINT         NOT NULL,
        CONSTRAINT PK__FeesCarryForward PRIMARY KEY (CarryId),
        CONSTRAINT CK__FeesCarryForward__Status CHECK (Status IN (N'Active', N'Undone')),
        CONSTRAINT CK__FeesCarryForward__Amount CHECK (Amount > 0),
        CONSTRAINT FK__FeesCarryForward__Student FOREIGN KEY (StudentId) REFERENCES SchoolAcad.StudAdmnInfo(StudentId),
        CONSTRAINT FK__FeesCarryForward__Demand FOREIGN KEY (NewDemandId) REFERENCES Fees.FeeDemand(DemandId)
    );
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX__FeesCarryForward__Student')
    CREATE UNIQUE INDEX UX__FeesCarryForward__Student ON Fees.CarryForward (FromFinYearId, StudentId) WHERE Status = N'Active';
GO
IF OBJECT_ID(N'Fees.CarryForwardLine', N'U') IS NULL
    CREATE TABLE Fees.CarryForwardLine
    (
        CarryId          INT            NOT NULL,
        OldDemandId      INT            NOT NULL,
        Amount           DECIMAL(12,2)  NOT NULL,       -- added to the old line's WaivedAmount
        CONSTRAINT PK__FeesCarryForwardLine PRIMARY KEY (CarryId, OldDemandId),
        CONSTRAINT FK__FeesCarryForwardLine__Carry FOREIGN KEY (CarryId) REFERENCES Fees.CarryForward(CarryId),
        CONSTRAINT FK__FeesCarryForwardLine__Demand FOREIGN KEY (OldDemandId) REFERENCES Fees.FeeDemand(DemandId)
    );
GO

/*================================================================================================== functions */
-- Each active advance receipt with what is used on fees, refunded and left.
CREATE OR ALTER FUNCTION Fees.fnAdvanceLeft()
RETURNS TABLE
AS RETURN
    SELECT R.ReceiptId, R.StudentId, R.ReceiptNo, R.ReceiptDate, R.TotalAmount, ISNULL(L.Used, 0) AS Used, ISNULL(F.Refunded, 0) AS Refunded,
           R.TotalAmount - ISNULL(L.Used, 0) - ISNULL(F.Refunded, 0) AS AmountLeft
    FROM Fees.FeeReceipt R
    OUTER APPLY (SELECT SUM(X.Amount) AS Used FROM Fees.FeeReceiptLine X WHERE X.ReceiptId = R.ReceiptId) L
    OUTER APPLY (SELECT SUM(X.Amount) AS Refunded FROM Fees.Refund X WHERE X.ReceiptId = R.ReceiptId AND X.Status = N'Active') F
    WHERE R.IsAdvance = 1 AND R.Status = N'Active';
GO
-- Each paid refundable deposit line with what is refunded / kept and what can still be refunded.
CREATE OR ALTER FUNCTION Fees.fnDepositLeft()
RETURNS TABLE
AS RETURN
    SELECT B.DemandId, B.StudentId, B.FinYearId, B.FeeSubHeadId, H.HeadName, S.SubHeadName, B.Paid, ISNULL(F.Refunded, 0) AS Refunded, ISNULL(F.Deducted, 0) AS Deducted,
           B.Paid - ISNULL(F.Refunded, 0) - ISNULL(F.Deducted, 0) AS AmountLeft
    FROM Fees.fnDemandBalance() B
    INNER JOIN Fees.FeeSubHead S ON S.FeeSubHeadId = B.FeeSubHeadId AND S.IsRefundable = 1
    INNER JOIN Fees.FeeHead H ON H.FeeHeadId = S.FeeHeadId
    OUTER APPLY (SELECT SUM(X.Amount) AS Refunded, SUM(X.Deduction) AS Deducted FROM Fees.Refund X WHERE X.DemandId = B.DemandId AND X.Status = N'Active') F
    WHERE B.Paid > 0;
GO

/*========================================================================================= advance / credit */
IF OBJECT_ID(N'Fees.MergeAdvanceReceipt', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.MergeAdvanceReceipt AS SELECT 1'
GO
-- Takes an advance (or the extra a parent paid) at the signed-in user's open counter: a receipt with no fee line.
--   @PaymentsJson = [{"PayMode":"Cash","Amount":5000}, {"PayMode":"Cheque","Amount":10000,"Reference":"004512","BankName":"SBI","ChequeDate":"2026-12-04"}]
ALTER PROCEDURE [Fees].[MergeAdvanceReceipt]
(
      @StudentId INT, @PaymentsJson NVARCHAR(MAX), @Remarks NVARCHAR(300) = NULL
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @ReceiptId INT = NULL OUTPUT, @ReceiptNo NVARCHAR(40) = NULL OUTPUT, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @SessionId INT, @CounterId SMALLINT, @Prefix NVARCHAR(8), @Cash BIT, @Upi BIT, @Card BIT, @Chq BIT, @Dd BIT, @Bank BIT;
    SELECT @SessionId = S.SessionId, @CounterId = C.CounterId, @Prefix = C.ReceiptPrefix, @Cash = C.AllowCash, @Upi = C.AllowUpi, @Card = C.AllowCard,
           @Chq = C.AllowCheque, @Dd = C.AllowDd, @Bank = C.AllowBank
    FROM Fees.CounterSession S INNER JOIN Fees.CashCounter C ON C.CounterId = S.CounterId WHERE S.UserId = @CreatedUserId AND S.Status = N'Open';
    IF @SessionId IS NULL BEGIN SET @Result = N'Open your counter first (Counter Open / Day Close).'; RETURN 1; END
    DECLARE @FinYearId SMALLINT, @YearName NVARCHAR(20);
    SELECT @FinYearId = FinYearId, @YearName = YearName FROM Fees.fnYearOf(CAST(GETDATE() AS DATE)) WHERE IsClosed = 0;
    IF @FinYearId IS NULL BEGIN SET @Result = N'No open financial year covers today.'; RETURN 1; END
    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.StudAdmnInfo WHERE StudentId = @StudentId AND StudentStatus = N'Active')
    BEGIN SET @Result = N'Choose a student who is studying here now.'; RETURN 1; END
    IF ISJSON(@PaymentsJson) <> 1 BEGIN SET @Result = N'Enter how it is paid.'; RETURN 1; END

    DECLARE @P TABLE (Id INT IDENTITY(1,1), PayMode NVARCHAR(20), Amount DECIMAL(12,2), Reference NVARCHAR(60), BankName NVARCHAR(80), ChequeDate DATE);
    INSERT INTO @P (PayMode, Amount, Reference, BankName, ChequeDate)
    SELECT LTRIM(RTRIM(PayMode)), Amount, NULLIF(LTRIM(RTRIM(Reference)), N''), NULLIF(LTRIM(RTRIM(BankName)), N''), ChequeDate
    FROM OPENJSON(@PaymentsJson) WITH (PayMode NVARCHAR(20) '$.PayMode', Amount DECIMAL(12,2) '$.Amount', Reference NVARCHAR(60) '$.Reference', BankName NVARCHAR(80) '$.BankName', ChequeDate DATE '$.ChequeDate')
    WHERE ISNULL(Amount, 0) <> 0;
    IF NOT EXISTS (SELECT 1 FROM @P) BEGIN SET @Result = N'Enter how it is paid.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM @P WHERE Amount < 0) BEGIN SET @Result = N'Payment amounts cannot be negative.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM @P WHERE PayMode NOT IN (N'Cash', N'UPI', N'Card', N'Cheque', N'DD', N'Bank transfer')) BEGIN SET @Result = N'Unknown way to pay.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM @P WHERE (PayMode = N'Cash' AND @Cash = 0) OR (PayMode = N'UPI' AND @Upi = 0) OR (PayMode = N'Card' AND @Card = 0)
               OR (PayMode = N'Cheque' AND @Chq = 0) OR (PayMode = N'DD' AND @Dd = 0) OR (PayMode = N'Bank transfer' AND @Bank = 0))
    BEGIN SET @Result = N'This counter does not take one of these ways to pay.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM @P WHERE PayMode <> N'Cash' AND (Reference IS NULL OR LEN(Reference) < 3))
    BEGIN SET @Result = N'Enter the reference of every non-cash payment (UPI / transaction / card / cheque no.).'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM @P WHERE PayMode IN (N'Cheque', N'DD') AND (BankName IS NULL OR ChequeDate IS NULL))
    BEGIN SET @Result = N'Enter the bank and date of the cheque / DD.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM @P WHERE PayMode IN (N'Cheque', N'DD') AND (ChequeDate > DATEADD(DAY, 90, GETDATE()) OR ChequeDate < DATEADD(DAY, -90, GETDATE())))
    BEGIN SET @Result = N'The cheque / DD date must be within 3 months of today.'; RETURN 1; END
    IF (SELECT COUNT(1) FROM @P WHERE PayMode = N'Cash') > 1 BEGIN SET @Result = N'Enter cash once.'; RETURN 1; END
    DECLARE @Total DECIMAL(12,2) = (SELECT SUM(Amount) FROM @P);
    IF @Total > 1000000 BEGIN SET @Result = N'An advance can be at most ₹10,00,000.'; RETURN 1; END

    SET XACT_ABORT ON;
    BEGIN TRAN;
    DECLARE @Rc INT; EXEC @Rc = sp_getapplock @Resource = N'fees-receipt', @LockMode = N'Exclusive', @LockTimeout = 15000;
    IF NOT EXISTS (SELECT 1 FROM Fees.CounterSession WITH (UPDLOCK) WHERE SessionId = @SessionId AND Status = N'Open')
    BEGIN ROLLBACK; SET @Result = N'Your counter was closed. Open it again.'; RETURN 1; END
    DECLARE @Seq INT = 1 + ISNULL((SELECT MAX(SeqNo) FROM Fees.FeeReceipt WHERE CounterId = @CounterId AND FinYearId = @FinYearId), 0);
    SET @ReceiptNo = CONCAT(@Prefix, N'/', @YearName, N'/', RIGHT(CONCAT(N'000000', @Seq), CASE WHEN @Seq > 999999 THEN LEN(@Seq) ELSE 6 END));
    INSERT INTO Fees.FeeReceipt (ReceiptNo, SeqNo, FinYearId, CounterId, SessionId, StudentId, StudentName, ClassSectionName, AdmissionNo, TotalAmount, Remarks, IsAdvance, CreatedUserId, LoginId)
    SELECT TOP 1 @ReceiptNo, @Seq, @FinYearId, @CounterId, @SessionId, S.StudentId, CONCAT_WS(N' ', S.FirstName, S.MiddleName, S.LastName),
           CONCAT(CM.ClassName, N' - ', SM.SectionName), S.AdmissionNo, @Total,
           CONCAT(N'Advance (kept as credit)', CASE WHEN NULLIF(LTRIM(RTRIM(@Remarks)), N'') IS NOT NULL THEN CONCAT(N' · ', LTRIM(RTRIM(@Remarks))) ELSE N'' END),
           1, @CreatedUserId, @LoginId
    FROM SchoolAcad.StudAdmnInfo S
    LEFT JOIN SchoolAcad.StudentClassEnrollment E ON E.StudentId = S.StudentId
    LEFT JOIN SchoolAcad.ClassSectionAllotment CS ON CS.ClassSectionAllotmentId = E.ClassSectionAllotmentId
    LEFT JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = CS.ClassId
    LEFT JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CS.SectionId
    WHERE S.StudentId = @StudentId ORDER BY E.IsCurrent DESC, E.AcadYearId DESC;
    SET @ReceiptId = SCOPE_IDENTITY();
    INSERT INTO Fees.FeeReceiptPayment (ReceiptId, PayMode, Amount, Reference, BankName, ChequeDate)
    SELECT @ReceiptId, PayMode, Amount, Reference, BankName, ChequeDate FROM @P ORDER BY Id;
    COMMIT;
    SET @Result = CONCAT(N'Advance receipt ', @ReceiptNo, N' for ₹', FORMAT(@Total, N'N2', N'en-IN'), N' saved. It is kept as credit for the student''s fees.');
    RETURN 0;
END
GO

IF OBJECT_ID(N'Fees.FetchStudentCredit', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.FetchStudentCredit AS SELECT 1'
GO
-- A student's advance receipts (with what is left) and refundable deposits (with what can be refunded).
ALTER PROCEDURE [Fees].[FetchStudentCredit] ( @StudentId INT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT N'Advance' AS Kind, A.ReceiptId, CAST(NULL AS INT) AS DemandId, A.ReceiptNo AS Ref, A.ReceiptDate AS OnDate, N'Advance' AS HeadName, N'Credit' AS SubHeadName,
           A.TotalAmount AS Amount, A.Used, A.Refunded, CAST(0 AS DECIMAL(12,2)) AS Deducted, A.AmountLeft, CAST(NULL AS NVARCHAR(20)) AS YearName
    FROM Fees.fnAdvanceLeft() A WHERE A.StudentId = @StudentId
    UNION ALL
    SELECT N'Deposit', NULL, D.DemandId, CONCAT(D.HeadName, N' · ', D.SubHeadName), NULL, D.HeadName, D.SubHeadName,
           D.Paid, 0, D.Refunded, D.Deducted, D.AmountLeft, Y.YearName
    FROM Fees.fnDepositLeft() D INNER JOIN Fees.FinancialYear Y ON Y.FinYearId = D.FinYearId WHERE D.StudentId = @StudentId
    ORDER BY Kind, OnDate;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Fees.MergeAdvanceAdjust', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.MergeAdvanceAdjust AS SELECT 1'
GO
-- Uses a student's advance credit to pay fee lines: @AllocJson = [{"DemandId":12,"Amount":5000}, ...].
-- The oldest advance is used first; each part becomes a line of that advance receipt.
ALTER PROCEDURE [Fees].[MergeAdvanceAdjust]
(
      @StudentId INT, @AllocJson NVARCHAR(MAX)
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    IF ISJSON(@AllocJson) <> 1 BEGIN SET @Result = N'Choose the fees to pay from the credit.'; RETURN 1; END
    DECLARE @A TABLE (Seq INT IDENTITY(1,1), DemandId INT, Amount DECIMAL(12,2));
    INSERT INTO @A (DemandId, Amount)
    SELECT DemandId, SUM(Amount) FROM OPENJSON(@AllocJson) WITH (DemandId INT '$.DemandId', Amount DECIMAL(12,2) '$.Amount')
    WHERE DemandId IS NOT NULL AND ISNULL(Amount, 0) > 0 GROUP BY DemandId ORDER BY MIN(DemandId);
    IF NOT EXISTS (SELECT 1 FROM @A) BEGIN SET @Result = N'Choose the fees to pay from the credit.'; RETURN 1; END

    SET XACT_ABORT ON;
    BEGIN TRAN;
    DECLARE @Rc INT; EXEC @Rc = sp_getapplock @Resource = N'fees-receipt', @LockMode = N'Exclusive', @LockTimeout = 15000;
    IF EXISTS (SELECT 1 FROM @A A LEFT JOIN Fees.FeeDemand D ON D.DemandId = A.DemandId AND D.StudentId = @StudentId AND D.Status = N'Active' WHERE D.DemandId IS NULL)
    BEGIN ROLLBACK; SET @Result = N'A fee line is not this student''s, or was removed. Reload.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM @A A INNER JOIN Fees.FeeDemand D ON D.DemandId = A.DemandId INNER JOIN Fees.FinancialYear Y ON Y.FinYearId = D.FinYearId WHERE Y.IsClosed = 1)
    BEGIN ROLLBACK; SET @Result = N'A fee line belongs to a closed financial year.'; RETURN 1; END
    DECLARE @Over NVARCHAR(200) = (SELECT TOP 1 CONCAT(S.SubHeadName, N' (balance ₹', FORMAT(B.Balance, N'N2', N'en-IN'), N')')
                                   FROM @A A INNER JOIN Fees.fnDemandBalance() B ON B.DemandId = A.DemandId INNER JOIN Fees.FeeSubHead S ON S.FeeSubHeadId = B.FeeSubHeadId
                                   WHERE A.Amount > B.Balance);
    IF @Over IS NOT NULL BEGIN ROLLBACK; SET @Result = CONCAT(N'More than the balance is being paid on ', @Over, N'.'); RETURN 1; END
    DECLARE @C TABLE (Ord INT, ReceiptId INT, AmountLeft DECIMAL(12,2));
    INSERT INTO @C SELECT ROW_NUMBER() OVER (ORDER BY ReceiptDate, ReceiptId), ReceiptId, AmountLeft FROM Fees.fnAdvanceLeft() WHERE StudentId = @StudentId AND AmountLeft > 0;
    DECLARE @Total DECIMAL(12,2) = (SELECT SUM(Amount) FROM @A), @Credit DECIMAL(12,2) = ISNULL((SELECT SUM(AmountLeft) FROM @C), 0);
    IF @Total > @Credit
    BEGIN ROLLBACK; SET @Result = CONCAT(N'The credit left is ₹', FORMAT(@Credit, N'N2', N'en-IN'), N'; ₹', FORMAT(@Total, N'N2', N'en-IN'), N' was chosen.'); RETURN 1; END

    -- lay the fees and the advances on one line (running totals) and take the overlaps: oldest advance first
    ;WITH D AS (SELECT DemandId, SUM(Amount) OVER (ORDER BY Seq) - Amount AS S, SUM(Amount) OVER (ORDER BY Seq) AS E FROM @A),
          C AS (SELECT ReceiptId, SUM(AmountLeft) OVER (ORDER BY Ord) - AmountLeft AS S, SUM(AmountLeft) OVER (ORDER BY Ord) AS E FROM @C),
          X AS (SELECT C.ReceiptId, D.DemandId,
                       (CASE WHEN D.E < C.E THEN D.E ELSE C.E END) - (CASE WHEN D.S > C.S THEN D.S ELSE C.S END) AS Amount
                FROM D CROSS JOIN C)
    MERGE Fees.FeeReceiptLine AS T
    USING (SELECT ReceiptId, DemandId, Amount FROM X WHERE Amount > 0) AS S ON T.ReceiptId = S.ReceiptId AND T.DemandId = S.DemandId
    WHEN MATCHED THEN UPDATE SET Amount = T.Amount + S.Amount
    WHEN NOT MATCHED THEN INSERT (ReceiptId, DemandId, Amount) VALUES (S.ReceiptId, S.DemandId, S.Amount);
    COMMIT;
    SET @Result = CONCAT(N'₹', FORMAT(@Total, N'N2', N'en-IN'), N' of fees paid from the advance credit. Credit left ₹', FORMAT(@Credit - @Total, N'N2', N'en-IN'), N'.');
    RETURN 0;
END
GO

/*================================================================================================== refunds */
IF OBJECT_ID(N'Fees.MergeRefund', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.MergeRefund AS SELECT 1'
GO
-- Pays back a deposit (Deposit: @DemandId, part may be kept as @Deduction with the reason) or unused advance credit
-- (Advance: @ReceiptId). The fees themselves do not change.
ALTER PROCEDURE [Fees].[MergeRefund]
(
      @StudentId INT, @RefundType NVARCHAR(10), @DemandId INT = NULL, @ReceiptId INT = NULL, @Amount DECIMAL(12,2), @Deduction DECIMAL(12,2) = 0
    , @PayMode NVARCHAR(20), @Reference NVARCHAR(60) = NULL, @RefundDate DATE = NULL, @Reason NVARCHAR(300)
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @RefundNo NVARCHAR(40) = NULL OUTPUT, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @Reason = LTRIM(RTRIM(ISNULL(@Reason, N''))); SET @Reference = NULLIF(LTRIM(RTRIM(@Reference)), N'');
    SET @RefundDate = ISNULL(@RefundDate, CAST(GETDATE() AS DATE)); SET @Deduction = ISNULL(@Deduction, 0); SET @Amount = ISNULL(@Amount, 0);
    IF @RefundType NOT IN (N'Deposit', N'Advance') BEGIN SET @Result = N'Choose what is refunded.'; RETURN 1; END
    IF @RefundType = N'Advance' SELECT @DemandId = NULL, @Deduction = 0 ELSE SET @ReceiptId = NULL;
    IF @Amount < 0 OR @Deduction < 0 OR @Amount + @Deduction <= 0 BEGIN SET @Result = N'Enter the amount refunded.'; RETURN 1; END
    IF @PayMode NOT IN (N'Cash', N'UPI', N'Cheque', N'Bank transfer') AND NOT (@PayMode = N'Adjusted' AND @Amount = 0)
    BEGIN SET @Result = N'Choose how it is paid back.'; RETURN 1; END
    IF @Amount = 0 SET @PayMode = N'Adjusted';
    IF @PayMode NOT IN (N'Cash', N'Adjusted') AND (@Reference IS NULL OR LEN(@Reference) < 3)
    BEGIN SET @Result = N'Enter the reference (UPI / cheque / transaction no.).'; RETURN 1; END
    IF LEN(@Reason) < 5 BEGIN SET @Result = N'Give the reason (at least 5 characters), e.g. "Left school, TC issued".'; RETURN 1; END
    IF @RefundDate > CAST(GETDATE() AS DATE) BEGIN SET @Result = N'The refund date cannot be in the future.'; RETURN 1; END
    DECLARE @FinYearId SMALLINT, @YearName NVARCHAR(20);
    SELECT @FinYearId = FinYearId, @YearName = YearName FROM Fees.fnYearOf(@RefundDate) WHERE IsClosed = 0;
    IF @FinYearId IS NULL BEGIN SET @Result = N'No open financial year covers the refund date.'; RETURN 1; END

    SET XACT_ABORT ON;
    BEGIN TRAN;
    DECLARE @Rc INT; EXEC @Rc = sp_getapplock @Resource = N'fees-receipt', @LockMode = N'Exclusive', @LockTimeout = 15000;
    DECLARE @Left DECIMAL(12,2);
    IF @RefundType = N'Deposit'
        SELECT @Left = AmountLeft FROM Fees.fnDepositLeft() WHERE DemandId = @DemandId AND StudentId = @StudentId;
    ELSE
        SELECT @Left = AmountLeft FROM Fees.fnAdvanceLeft() WHERE ReceiptId = @ReceiptId AND StudentId = @StudentId;
    IF @Left IS NULL BEGIN ROLLBACK; SET @Result = CASE WHEN @RefundType = N'Deposit' THEN N'No paid deposit found for this student.' ELSE N'No advance found for this student.' END; RETURN 1; END
    IF @Amount + @Deduction > @Left
    BEGIN ROLLBACK; SET @Result = CONCAT(N'Only ₹', FORMAT(@Left, N'N2', N'en-IN'), N' is left to refund.'); RETURN 1; END
    DECLARE @Seq INT = 1 + ISNULL((SELECT MAX(SeqNo) FROM Fees.Refund WHERE FinYearId = @FinYearId), 0);
    SET @RefundNo = CONCAT(N'RF/', @YearName, N'/', RIGHT(CONCAT(N'0000', @Seq), CASE WHEN @Seq > 9999 THEN LEN(@Seq) ELSE 4 END));
    INSERT INTO Fees.Refund (RefundNo, SeqNo, FinYearId, StudentId, RefundType, DemandId, ReceiptId, Deduction, Amount, PayMode, Reference, RefundDate, Reason, CreatedUserId, LoginId)
    VALUES (@RefundNo, @Seq, @FinYearId, @StudentId, @RefundType, @DemandId, @ReceiptId, @Deduction, @Amount, @PayMode, @Reference, @RefundDate, @Reason, @CreatedUserId, @LoginId);
    COMMIT;
    SET @Result = CONCAT(N'Refund ', @RefundNo, N': ₹', FORMAT(@Amount, N'N2', N'en-IN'), N' paid back',
                         CASE WHEN @Deduction > 0 THEN CONCAT(N', ₹', FORMAT(@Deduction, N'N2', N'en-IN'), N' kept') ELSE N'' END, N'.');
    RETURN 0;
END
GO

IF OBJECT_ID(N'Fees.MergeRefundCancel', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.MergeRefundCancel AS SELECT 1'
GO
ALTER PROCEDURE [Fees].[MergeRefundCancel]
(
      @RefundId INT, @Reason NVARCHAR(300), @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @Reason = LTRIM(RTRIM(ISNULL(@Reason, N'')));
    DECLARE @No NVARCHAR(40), @Status NVARCHAR(10), @Closed BIT;
    SELECT @No = R.RefundNo, @Status = R.Status, @Closed = Y.IsClosed FROM Fees.Refund R INNER JOIN Fees.FinancialYear Y ON Y.FinYearId = R.FinYearId WHERE R.RefundId = @RefundId;
    IF @No IS NULL BEGIN SET @Result = N'Refund not found.'; RETURN 1; END
    IF @Status <> N'Active' BEGIN SET @Result = N'This refund is already cancelled.'; RETURN 1; END
    IF @Closed = 1 BEGIN SET @Result = N'The financial year of this refund is closed.'; RETURN 1; END
    IF LEN(@Reason) < 5 BEGIN SET @Result = N'Give the reason for cancelling (at least 5 characters).'; RETURN 1; END
    UPDATE Fees.Refund SET Status = N'Cancelled', CancelReason = @Reason, CancelledUserId = @CreatedUserId, CancelledDateTime = GETDATE() WHERE RefundId = @RefundId;
    SET @Result = CONCAT(N'Refund ', @No, N' cancelled.');
    RETURN 0;
END
GO

IF OBJECT_ID(N'Fees.FetchRefunds', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.FetchRefunds AS SELECT 1'
GO
-- The refund register of a date range (cancelled ones included).
ALTER PROCEDURE [Fees].[FetchRefunds] ( @FromDate DATE, @ToDate DATE )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT R.RefundId, R.RefundNo, R.RefundDate, R.RefundType, R.StudentId, CONCAT_WS(N' ', S.FirstName, S.MiddleName, S.LastName) AS StudentName, S.AdmissionNo,
           S.StudentStatus, R.Amount, R.Deduction, R.PayMode, R.Reference, R.Reason, R.Status, R.CancelReason,
           CASE WHEN R.RefundType = N'Deposit' THEN CONCAT(H.HeadName, N' · ', SH.SubHeadName) ELSE CONCAT(N'Advance ', FR.ReceiptNo) END AS RefundOf,
           ISNULL(U.DisplayName, U.UserName) AS ByName
    FROM Fees.Refund R
    INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = R.StudentId
    LEFT JOIN Fees.FeeDemand D ON D.DemandId = R.DemandId
    LEFT JOIN Fees.FeeSubHead SH ON SH.FeeSubHeadId = D.FeeSubHeadId
    LEFT JOIN Fees.FeeHead H ON H.FeeHeadId = SH.FeeHeadId
    LEFT JOIN Fees.FeeReceipt FR ON FR.ReceiptId = R.ReceiptId
    LEFT JOIN HR.Users U ON U.UserId = R.CreatedUserId
    WHERE R.RefundDate BETWEEN @FromDate AND @ToDate
    ORDER BY R.RefundDate DESC, R.RefundId DESC;
    SET NOCOUNT OFF;
END
GO

/*=========================================================================================== fee clearance */
IF OBJECT_ID(N'Fees.FetchFeeClearance', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.FetchFeeClearance AS SELECT 1'
GO
-- What one student owes and what is to be paid back (for the TC page warning).
ALTER PROCEDURE [Fees].[FetchFeeClearance] ( @StudentId INT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT S.StudentId, CONCAT_WS(N' ', S.FirstName, S.MiddleName, S.LastName) AS StudentName, S.StudentStatus,
           ISNULL((SELECT SUM(B.Balance) FROM Fees.fnDemandBalance() B WHERE B.StudentId = S.StudentId AND B.Balance > 0), 0) AS Balance,
           ISNULL((SELECT SUM(B.Balance) FROM Fees.fnDemandBalance() B WHERE B.StudentId = S.StudentId AND B.Balance > 0 AND B.DueDate <= CAST(GETDATE() AS DATE)), 0) AS DueNow,
           (SELECT COUNT(1) FROM Fees.fnDemandBalance() B WHERE B.StudentId = S.StudentId AND B.Balance > 0) AS UnpaidLines,
           ISNULL((SELECT SUM(D.AmountLeft) FROM Fees.fnDepositLeft() D WHERE D.StudentId = S.StudentId AND D.AmountLeft > 0), 0) AS DepositToRefund,
           ISNULL((SELECT SUM(A.AmountLeft) FROM Fees.fnAdvanceLeft() A WHERE A.StudentId = S.StudentId AND A.AmountLeft > 0), 0) AS AdvanceLeft,
           (SELECT STRING_AGG(CONCAT(H.HeadName, N' ', SH.SubHeadName, N' ₹', FORMAT(B.Balance, N'N0', N'en-IN')), N', ')
              FROM Fees.fnDemandBalance() B INNER JOIN Fees.FeeSubHead SH ON SH.FeeSubHeadId = B.FeeSubHeadId INNER JOIN Fees.FeeHead H ON H.FeeHeadId = SH.FeeHeadId
             WHERE B.StudentId = S.StudentId AND B.Balance > 0) AS UnpaidFees
    FROM SchoolAcad.StudAdmnInfo S WHERE S.StudentId = @StudentId;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Fees.FetchLeavingClearance', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.FetchLeavingClearance AS SELECT 1'
GO
-- Students who left (TC / discontinued) and still owe fees, or have a deposit or advance to be paid back.
ALTER PROCEDURE [Fees].[FetchLeavingClearance]
AS
BEGIN
    SET NOCOUNT ON;
    ;WITH B AS (SELECT StudentId, SUM(Balance) AS Balance FROM Fees.fnDemandBalance() WHERE Balance > 0 GROUP BY StudentId),
          D AS (SELECT StudentId, SUM(AmountLeft) AS Deposit FROM Fees.fnDepositLeft() WHERE AmountLeft > 0 GROUP BY StudentId),
          A AS (SELECT StudentId, SUM(AmountLeft) AS Advance FROM Fees.fnAdvanceLeft() WHERE AmountLeft > 0 GROUP BY StudentId)
    SELECT S.StudentId, CONCAT_WS(N' ', S.FirstName, S.MiddleName, S.LastName) AS StudentName, S.AdmissionNo, S.StudentStatus, S.FatherName,
           COALESCE(S.FatherMobileNo, S.MotherMobileNo, S.MobileNo) AS ParentMobile,
           (SELECT TOP 1 CONCAT(CM.ClassName, N' - ', SM.SectionName) FROM SchoolAcad.StudentClassEnrollment E
              INNER JOIN SchoolAcad.ClassSectionAllotment CS ON CS.ClassSectionAllotmentId = E.ClassSectionAllotmentId
              INNER JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = CS.ClassId INNER JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CS.SectionId
             WHERE E.StudentId = S.StudentId ORDER BY E.IsCurrent DESC, E.AcadYearId DESC) AS ClassSectionName,
           ISNULL(B.Balance, 0) AS Balance, ISNULL(D.Deposit, 0) AS DepositToRefund, ISNULL(A.Advance, 0) AS AdvanceLeft
    FROM SchoolAcad.StudAdmnInfo S
    LEFT JOIN B ON B.StudentId = S.StudentId LEFT JOIN D ON D.StudentId = S.StudentId LEFT JOIN A ON A.StudentId = S.StudentId
    WHERE S.StudentStatus <> N'Active' AND (B.Balance > 0 OR D.Deposit > 0 OR A.Advance > 0)
    ORDER BY StudentName;
    SET NOCOUNT OFF;
END
GO

/*============================================================================================== cheque bounce */
IF OBJECT_ID(N'Fees.FetchChequeReceipts', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.FetchChequeReceipts AS SELECT 1'
GO
-- Receipts paid by cheque / DD in a date range, with their bounce if any.
ALTER PROCEDURE [Fees].[FetchChequeReceipts] ( @FromDate DATE, @ToDate DATE )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT R.ReceiptId, R.ReceiptNo, R.ReceiptDate, R.StudentId, R.StudentName, R.ClassSectionName, R.AdmissionNo, R.TotalAmount, R.Status, R.IsAdvance,
           P.PayMode, P.Amount AS ChequeAmount, P.Reference AS ChequeNo, P.BankName, P.ChequeDate,
           CAST(CASE WHEN EXISTS (SELECT 1 FROM Fees.FeeReceiptPayment X WHERE X.ReceiptId = R.ReceiptId AND X.PayMode NOT IN (N'Cheque', N'DD')) THEN 1 ELSE 0 END AS BIT) AS Mixed,
           CB.BounceId, CB.BounceDate, CB.Reason AS BounceReason, CB.BankCharge
    FROM Fees.FeeReceipt R
    INNER JOIN Fees.FeeReceiptPayment P ON P.ReceiptId = R.ReceiptId AND P.PayMode IN (N'Cheque', N'DD')
    LEFT JOIN Fees.ChequeBounce CB ON CB.ReceiptId = R.ReceiptId
    WHERE CAST(R.ReceiptDate AS DATE) BETWEEN @FromDate AND @ToDate AND (R.Status = N'Active' OR CB.BounceId IS NOT NULL)
    ORDER BY CASE WHEN CB.BounceId IS NULL THEN 0 ELSE 1 END, R.ReceiptDate DESC, R.ReceiptId DESC;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Fees.MergeChequeBounce', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.MergeChequeBounce AS SELECT 1'
GO
-- A cheque / DD came back unpaid: the receipt is cancelled (its fees are due again), the bounce is recorded and the
-- bank charge, if any, is added to the student as a fine.
ALTER PROCEDURE [Fees].[MergeChequeBounce]
(
      @ReceiptId INT, @BounceDate DATE, @Reason NVARCHAR(300), @BankCharge DECIMAL(12,2) = 0
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @Reason = LTRIM(RTRIM(ISNULL(@Reason, N''))); SET @BankCharge = ISNULL(@BankCharge, 0); SET @BounceDate = ISNULL(@BounceDate, CAST(GETDATE() AS DATE));
    DECLARE @No NVARCHAR(40), @Status NVARCHAR(10), @StudentId INT, @Closed BIT, @IsAdvance BIT, @On DATE;
    SELECT @No = R.ReceiptNo, @Status = R.Status, @StudentId = R.StudentId, @Closed = Y.IsClosed, @IsAdvance = R.IsAdvance, @On = CAST(R.ReceiptDate AS DATE)
    FROM Fees.FeeReceipt R INNER JOIN Fees.FinancialYear Y ON Y.FinYearId = R.FinYearId WHERE R.ReceiptId = @ReceiptId;
    IF @No IS NULL BEGIN SET @Result = N'Receipt not found.'; RETURN 1; END
    IF @Status <> N'Active' BEGIN SET @Result = N'This receipt is already cancelled.'; RETURN 1; END
    IF @Closed = 1 BEGIN SET @Result = N'The financial year of this receipt is closed.'; RETURN 1; END
    IF NOT EXISTS (SELECT 1 FROM Fees.FeeReceiptPayment WHERE ReceiptId = @ReceiptId AND PayMode IN (N'Cheque', N'DD'))
    BEGIN SET @Result = N'This receipt was not paid by cheque or DD.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM Fees.FeeReceiptPayment WHERE ReceiptId = @ReceiptId AND PayMode NOT IN (N'Cheque', N'DD'))
    BEGIN SET @Result = N'Part of this receipt was paid another way. Cancel it at Receipts & Cancellation and take the paid part again.'; RETURN 1; END
    IF @IsAdvance = 1 AND EXISTS (SELECT 1 FROM Fees.Refund WHERE ReceiptId = @ReceiptId AND Status = N'Active')
    BEGIN SET @Result = N'Part of this advance was refunded. Cancel the refund first.'; RETURN 1; END
    IF @BounceDate < @On OR @BounceDate > CAST(GETDATE() AS DATE) BEGIN SET @Result = N'The bounce date must be between the receipt date and today.'; RETURN 1; END
    IF LEN(@Reason) < 5 BEGIN SET @Result = N'Give the bank''s reason (at least 5 characters), e.g. "Insufficient funds".'; RETURN 1; END
    IF @BankCharge < 0 OR @BankCharge > 10000 BEGIN SET @Result = N'The bank charge must be between ₹0 and ₹10,000.'; RETURN 1; END

    SET XACT_ABORT ON;
    BEGIN TRAN;
    UPDATE Fees.FeeReceipt SET Status = N'Cancelled', CancelReason = LEFT(CONCAT(N'Cheque / DD bounced: ', @Reason), 300), CancelledUserId = @CreatedUserId, CancelledDateTime = GETDATE()
    WHERE ReceiptId = @ReceiptId AND Status = N'Active';
    INSERT INTO Fees.ChequeBounce (ReceiptId, StudentId, BounceDate, Reason, BankCharge, CreatedUserId, LoginId)
    VALUES (@ReceiptId, @StudentId, @BounceDate, @Reason, @BankCharge, @CreatedUserId, @LoginId);
    DECLARE @BounceId INT = SCOPE_IDENTITY(), @FineMsg NVARCHAR(350), @Rc INT, @FineReason NVARCHAR(300) = CONCAT(N'Cheque bounce charge (receipt ', @No, N')'), @Today DATE = CAST(GETDATE() AS DATE);
    IF @BankCharge > 0
    BEGIN
        EXEC @Rc = Fees.MergeFineManual @StudentId = @StudentId, @Amount = @BankCharge, @Reason = @FineReason, @DueDate = @Today,
                                        @CreatedUserId = @CreatedUserId, @LoginId = @LoginId, @Result = @FineMsg OUTPUT;
        IF @Rc <> 0 BEGIN ROLLBACK; SET @Result = CONCAT(N'The bank charge could not be added: ', @FineMsg); RETURN 1; END
        UPDATE Fees.ChequeBounce SET FineDemandId = (SELECT MAX(DemandId) FROM Fees.FeeDemand WHERE StudentId = @StudentId AND Source = N'Fine' AND FineReason = @FineReason)
        WHERE BounceId = @BounceId;
    END
    COMMIT;
    SET @Result = CONCAT(N'Receipt ', @No, N' cancelled for the bounced cheque. Its fees are due again',
                         CASE WHEN @BankCharge > 0 THEN CONCAT(N'; bank charge ₹', FORMAT(@BankCharge, N'N2', N'en-IN'), N' added as a fine') ELSE N'' END, N'.');
    RETURN 0;
END
GO

/*======================================================================================= year-end carry forward */
IF OBJECT_ID(N'Fees.FetchCarryForwardPreview', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.FetchCarryForwardPreview AS SELECT 1'
GO
-- Students studying now who still owe fees of @FromFinYearId (with what was carried already).
ALTER PROCEDURE [Fees].[FetchCarryForwardPreview] ( @FromFinYearId SMALLINT, @ToFinYearId SMALLINT )
AS
BEGIN
    SET NOCOUNT ON;
    ;WITH B AS (SELECT B.StudentId, SUM(B.Balance) AS Balance, COUNT(1) AS Lines, MIN(B.DueDate) AS OldestDue
                FROM Fees.fnDemandBalance() B WHERE B.FinYearId = @FromFinYearId AND B.Balance > 0 GROUP BY B.StudentId)
    SELECT S.StudentId, CONCAT_WS(N' ', S.FirstName, S.MiddleName, S.LastName) AS StudentName, S.AdmissionNo, S.StudentStatus,
           CONCAT(CM.ClassName, N' - ', SM.SectionName) AS ClassSectionName, CM.DisplayOrder AS ClassOrder, E.RollNo,
           ISNULL(B.Balance, 0) AS Balance, ISNULL(B.Lines, 0) AS Lines, B.OldestDue,
           CF.CarryId, CF.Amount AS Carried, CF.CreatedDateTime AS CarriedOn,
           ISNULL((SELECT NB.Paid FROM Fees.fnDemandBalance() NB WHERE NB.DemandId = CF.NewDemandId), 0) AS ArrearsPaid
    FROM SchoolAcad.StudAdmnInfo S
    LEFT JOIN B ON B.StudentId = S.StudentId
    LEFT JOIN Fees.CarryForward CF ON CF.StudentId = S.StudentId AND CF.FromFinYearId = @FromFinYearId AND CF.ToFinYearId = @ToFinYearId AND CF.Status = N'Active'
    LEFT JOIN SchoolAcad.StudentClassEnrollment E ON E.StudentId = S.StudentId AND E.IsCurrent = 1
    LEFT JOIN SchoolAcad.ClassSectionAllotment CS ON CS.ClassSectionAllotmentId = E.ClassSectionAllotmentId
    LEFT JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = CS.ClassId
    LEFT JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CS.SectionId
    WHERE (B.Balance > 0 AND S.StudentStatus = N'Active') OR CF.CarryId IS NOT NULL
    ORDER BY CASE WHEN CF.CarryId IS NULL THEN 0 ELSE 1 END, CM.DisplayOrder, SM.SectionName, E.RollNo, StudentName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Fees.MergeCarryForward', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.MergeCarryForward AS SELECT 1'
GO
-- Moves the unpaid balance of @FromFinYearId into @ToFinYearId as one "Previous Year Dues · Arrears" line per student
-- (all students studying now with a balance, or @StudentIdsJson = [12, 15]). The old lines are closed with the
-- reason "Carried forward to <year>".
ALTER PROCEDURE [Fees].[MergeCarryForward]
(
      @FromFinYearId SMALLINT, @ToFinYearId SMALLINT, @StudentIdsJson NVARCHAR(MAX) = NULL
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @FromName NVARCHAR(20), @FromEnd DATE, @FromClosed BIT, @ToName NVARCHAR(20), @ToStart DATE, @ToEnd DATE, @ToClosed BIT;
    SELECT @FromName = YearName, @FromEnd = ToDate, @FromClosed = IsClosed FROM Fees.FinancialYear WHERE FinYearId = @FromFinYearId;
    SELECT @ToName = YearName, @ToStart = FromDate, @ToEnd = ToDate, @ToClosed = IsClosed FROM Fees.FinancialYear WHERE FinYearId = @ToFinYearId;
    IF @FromName IS NULL OR @ToName IS NULL BEGIN SET @Result = N'Choose both years.'; RETURN 1; END
    IF @ToStart <= @FromEnd BEGIN SET @Result = N'Carry forward goes from a year to a later year.'; RETURN 1; END
    IF @FromClosed = 1 BEGIN SET @Result = CONCAT(@FromName, N' is closed. Open it to carry its dues forward.'); RETURN 1; END
    IF @ToClosed = 1 BEGIN SET @Result = CONCAT(@ToName, N' is closed.'); RETURN 1; END
    IF @StudentIdsJson IS NOT NULL AND ISJSON(@StudentIdsJson) <> 1 BEGIN SET @Result = N'Choose the students.'; RETURN 1; END
    DECLARE @Due DATE = CASE WHEN CAST(GETDATE() AS DATE) > @ToStart AND CAST(GETDATE() AS DATE) <= @ToEnd THEN CAST(GETDATE() AS DATE) ELSE @ToStart END;

    SET XACT_ABORT ON;
    BEGIN TRAN;
    DECLARE @Rc INT; EXEC @Rc = sp_getapplock @Resource = N'fees-demand', @LockMode = N'Exclusive', @LockTimeout = 30000;
    -- the "Previous Year Dues" fee (made once)
    DECLARE @HeadId INT = (SELECT TOP 1 FeeHeadId FROM Fees.FeeHead WHERE ServiceType = N'Arrears' ORDER BY FeeHeadId), @SubId INT;
    IF @HeadId IS NULL
    BEGIN
        INSERT INTO Fees.FeeHead (HeadName, HeadCode, Color, DisplayOrder, IsActive, ServiceType, CreatedUserId, LoginId)
        VALUES (CASE WHEN EXISTS (SELECT 1 FROM Fees.FeeHead WHERE HeadName = N'Previous Year Dues') THEN N'Previous Year Dues (carried)' ELSE N'Previous Year Dues' END,
                CASE WHEN EXISTS (SELECT 1 FROM Fees.FeeHead WHERE HeadCode = N'ARR') THEN N'ARX' ELSE N'ARR' END, N'#64748b', 0, 1, N'Arrears', @CreatedUserId, @LoginId);
        SET @HeadId = SCOPE_IDENTITY();
    END
    SET @SubId = (SELECT TOP 1 FeeSubHeadId FROM Fees.FeeSubHead WHERE FeeHeadId = @HeadId ORDER BY FeeSubHeadId);
    IF @SubId IS NULL
    BEGIN
        INSERT INTO Fees.FeeSubHead (FeeHeadId, SubHeadName, IsRefundable, DisplayOrder, IsActive, CreatedUserId, LoginId)
        VALUES (@HeadId, N'Arrears', 0, 1, 1, @CreatedUserId, @LoginId);
        SET @SubId = SCOPE_IDENTITY();
    END

    -- the old lines to close, per student (studying now, not carried yet)
    DECLARE @L TABLE (StudentId INT, DemandId INT, Balance DECIMAL(12,2));
    INSERT INTO @L
    SELECT B.StudentId, B.DemandId, B.Balance
    FROM Fees.fnDemandBalance() B
    INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = B.StudentId AND S.StudentStatus = N'Active'
    WHERE B.FinYearId = @FromFinYearId AND B.Balance > 0
      AND (@StudentIdsJson IS NULL OR B.StudentId IN (SELECT TRY_CAST(value AS INT) FROM OPENJSON(@StudentIdsJson)))
      AND NOT EXISTS (SELECT 1 FROM Fees.CarryForward CF WHERE CF.StudentId = B.StudentId AND CF.FromFinYearId = @FromFinYearId AND CF.Status = N'Active')
      AND EXISTS (SELECT 1 FROM SchoolAcad.StudentClassEnrollment E WHERE E.StudentId = B.StudentId AND E.IsCurrent = 1);
    IF NOT EXISTS (SELECT 1 FROM @L) BEGIN ROLLBACK; SET @Result = CONCAT(N'Nothing to carry: no student studying now owes fees of ', @FromName, N' (or it is carried already).'); RETURN 1; END

    DECLARE @New TABLE (StudentId INT, DemandId INT);
    INSERT INTO Fees.FeeDemand (StudentId, FinYearId, FeeSubHeadId, ClassId, ClassSectionAllotmentId, DueDate, Amount, Source, ServiceRef, CreatedUserId, LoginId)
    OUTPUT inserted.StudentId, inserted.DemandId INTO @New
    SELECT L.StudentId, @ToFinYearId, @SubId, CS.ClassId, E.ClassSectionAllotmentId, @Due, SUM(L.Balance), N'Arrears', CONCAT(N'Dues of ', @FromName), @CreatedUserId, @LoginId
    FROM @L L
    INNER JOIN SchoolAcad.StudentClassEnrollment E ON E.StudentId = L.StudentId AND E.IsCurrent = 1
    INNER JOIN SchoolAcad.ClassSectionAllotment CS ON CS.ClassSectionAllotmentId = E.ClassSectionAllotmentId
    GROUP BY L.StudentId, CS.ClassId, E.ClassSectionAllotmentId;

    DECLARE @CF TABLE (CarryId INT, StudentId INT);
    INSERT INTO Fees.CarryForward (FromFinYearId, ToFinYearId, StudentId, NewDemandId, Amount, CreatedUserId, LoginId)
    OUTPUT inserted.CarryId, inserted.StudentId INTO @CF
    SELECT @FromFinYearId, @ToFinYearId, N.StudentId, N.DemandId, (SELECT SUM(L.Balance) FROM @L L WHERE L.StudentId = N.StudentId), @CreatedUserId, @LoginId FROM @New N;
    INSERT INTO Fees.CarryForwardLine (CarryId, OldDemandId, Amount) SELECT C.CarryId, L.DemandId, L.Balance FROM @L L INNER JOIN @CF C ON C.StudentId = L.StudentId;

    UPDATE D SET WaivedAmount = D.WaivedAmount + L.Balance,
                 WaiveReason = LEFT(CONCAT(N'Carried forward to ', @ToName, CASE WHEN D.WaiveReason IS NOT NULL THEN CONCAT(N' · ', D.WaiveReason) ELSE N'' END), 300),
                 ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
    FROM Fees.FeeDemand D INNER JOIN @L L ON L.DemandId = D.DemandId;
    COMMIT;
    DECLARE @N INT = (SELECT COUNT(1) FROM @New), @T DECIMAL(12,2) = (SELECT SUM(Balance) FROM @L);
    SET @Result = CONCAT(N'₹', FORMAT(@T, N'N2', N'en-IN'), N' of ', @FromName, N' dues carried to ', @ToName, N' for ', @N, N' student', CASE WHEN @N = 1 THEN N'' ELSE N's' END, N'.');
    RETURN 0;
END
GO

IF OBJECT_ID(N'Fees.MergeCarryForwardUndo', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.MergeCarryForwardUndo AS SELECT 1'
GO
-- Undoes one student's carry forward while nothing of the arrears line is paid, waived or given as concession.
ALTER PROCEDURE [Fees].[MergeCarryForwardUndo] ( @CarryId INT, @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @NewId INT, @Status NVARCHAR(10), @FromId SMALLINT;
    SELECT @NewId = NewDemandId, @Status = Status, @FromId = FromFinYearId FROM Fees.CarryForward WHERE CarryId = @CarryId;
    IF @NewId IS NULL BEGIN SET @Result = N'Not found.'; RETURN 1; END
    IF @Status <> N'Active' BEGIN SET @Result = N'This carry forward is already undone.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM Fees.FinancialYear WHERE FinYearId = @FromId AND IsClosed = 1) BEGIN SET @Result = N'The old year is closed.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM Fees.FeeReceiptLine L INNER JOIN Fees.FeeReceipt R ON R.ReceiptId = L.ReceiptId AND R.Status = N'Active' WHERE L.DemandId = @NewId)
       OR EXISTS (SELECT 1 FROM Fees.FeeDemand WHERE DemandId = @NewId AND (ConcessionAmount > 0 OR WaivedAmount > 0))
       OR EXISTS (SELECT 1 FROM Fees.FeeDemand WHERE FineForDemandId = @NewId AND Status = N'Active')
    BEGIN SET @Result = N'Part of the arrears is already paid, reduced or fined. It cannot be undone.'; RETURN 1; END
    SET XACT_ABORT ON;
    BEGIN TRAN;
    UPDATE D SET WaivedAmount = CASE WHEN D.WaivedAmount - L.Amount < 0 THEN 0 ELSE D.WaivedAmount - L.Amount END,
                 WaiveReason = CASE WHEN D.WaivedAmount - L.Amount <= 0 THEN NULL
                                    ELSE NULLIF(LTRIM(STUFF(D.WaiveReason, 1, CHARINDEX(N' · ', D.WaiveReason + N' · ') + 2, N'')), N'') END,
                 ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
    FROM Fees.FeeDemand D INNER JOIN Fees.CarryForwardLine L ON L.OldDemandId = D.DemandId AND L.CarryId = @CarryId;
    UPDATE Fees.FeeDemand SET Status = N'Cancelled', ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId WHERE DemandId = @NewId;
    UPDATE Fees.CarryForward SET Status = N'Undone', ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId WHERE CarryId = @CarryId;
    COMMIT;
    SET @Result = N'Carry forward undone: the dues are back in the old year.';
    RETURN 0;
END
GO
