/*
 * Fees & Billing phase 3D: online fee payment from the student login (My Fees).
 *
 * The parent ticks fee lines in My Fees and pays through the school's payment gateway (Razorpay: UPI / GPay /
 * PhonePe, cards, net banking). The amount is always worked out here from the balances, never taken from the browser.
 * When the gateway confirms the payment (the browser's callback or the gateway's webhook, whichever comes first) the
 * receipt is made with the normal Fees.MergeFeeReceipt at a system "Online Payments" counter, so every report, due
 * list and statement sees it like any counter receipt. If the lines were paid meanwhile at the counter, the money is
 * kept as advance credit (Fees.MergeAdvanceReceipt) and never lost. A payment can make one receipt only.
 *
 * Gateway keys are not stored here: they live in the server's appsettings.Payments.local.json.
 * Idempotent: safe to run again. Needs 33_Fees.sql and 37_FeesBillingGaps.sql.
 */

/*================================================================================================ tables */
IF OBJECT_ID(N'Fees.OnlinePaySetting', N'U') IS NULL
    CREATE TABLE Fees.OnlinePaySetting
    (
        SettingId        TINYINT        NOT NULL DEFAULT 1,
        OnlineUserId     SMALLINT       NOT NULL,      -- disabled system login that "issues" online receipts
        OnlineCounterId  SMALLINT       NOT NULL,      -- the "Online Payments" counter (its own receipt numbers)
        CONSTRAINT PK__FeesOnlinePaySetting PRIMARY KEY (SettingId),
        CONSTRAINT CK__FeesOnlinePaySetting__One CHECK (SettingId = 1),
        CONSTRAINT FK__FeesOnlinePaySetting__User FOREIGN KEY (OnlineUserId) REFERENCES HR.Users(UserId),
        CONSTRAINT FK__FeesOnlinePaySetting__Counter FOREIGN KEY (OnlineCounterId) REFERENCES Fees.CashCounter(CounterId)
    );
GO
IF OBJECT_ID(N'Fees.OnlinePayment', N'U') IS NULL
    CREATE TABLE Fees.OnlinePayment
    (
        OnlinePaymentId  INT            NOT NULL IDENTITY(1,1),
        OrderNo          NVARCHAR(30)   NULL,
        Provider         NVARCHAR(20)   NOT NULL,
        StudentId        INT            NOT NULL,
        Amount           DECIMAL(12,2)  NOT NULL,
        LinesJson        NVARCHAR(MAX)  NOT NULL,      -- [{"DemandId":12,"Amount":6000}, ...]
        Status           NVARCHAR(10)   NOT NULL DEFAULT N'Created',
        GatewayOrderId   NVARCHAR(60)   NULL,
        GatewayPaymentId NVARCHAR(60)   NULL,
        PayMethod        NVARCHAR(30)   NULL,          -- as the gateway names it: upi, card, netbanking, wallet
        PaidAmount       DECIMAL(12,2)  NULL,
        ReceiptId        INT            NULL,
        Message          NVARCHAR(300)  NULL,
        CreatedUserId    SMALLINT       NOT NULL,
        CreatedDateTime  DATETIME       NOT NULL DEFAULT GETDATE(),
        PaidDateTime     DATETIME       NULL,
        LoginId          BIGINT         NOT NULL DEFAULT 0,
        CONSTRAINT PK__FeesOnlinePayment PRIMARY KEY (OnlinePaymentId),
        CONSTRAINT CK__FeesOnlinePayment__Amount CHECK (Amount > 0),
        -- Created: waiting for the gateway · Paid: receipt made · Credit: kept as advance · Failed · Review: paid, office must act
        CONSTRAINT CK__FeesOnlinePayment__Status CHECK (Status IN (N'Created', N'Paid', N'Credit', N'Failed', N'Review')),
        CONSTRAINT FK__FeesOnlinePayment__Student FOREIGN KEY (StudentId) REFERENCES SchoolAcad.StudAdmnInfo(StudentId),
        CONSTRAINT FK__FeesOnlinePayment__Receipt FOREIGN KEY (ReceiptId) REFERENCES Fees.FeeReceipt(ReceiptId)
    );
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX__FeesOnlinePayment__GatewayOrder')
    CREATE UNIQUE INDEX UX__FeesOnlinePayment__GatewayOrder ON Fees.OnlinePayment (GatewayOrderId) WHERE GatewayOrderId IS NOT NULL;
GO
-- one receipt per gateway payment, whatever calls in first
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX__FeesOnlinePayment__GatewayPayment')
    CREATE UNIQUE INDEX UX__FeesOnlinePayment__GatewayPayment ON Fees.OnlinePayment (GatewayPaymentId) WHERE GatewayPaymentId IS NOT NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX__FeesOnlinePayment__Student')
    CREATE INDEX IX__FeesOnlinePayment__Student ON Fees.OnlinePayment (StudentId, CreatedDateTime) INCLUDE (Status, Amount, ReceiptId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX__FeesOnlinePayment__Date')
    CREATE INDEX IX__FeesOnlinePayment__Date ON Fees.OnlinePayment (CreatedDateTime) INCLUDE (Status, Amount, StudentId);
GO

/*======================================================================================== online counter */
IF OBJECT_ID(N'Fees.MergeOnlineCounterSession', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.MergeOnlineCounterSession AS SELECT 1'
GO
-- Makes sure the system login, the "Online Payments" counter and an open session exist, and returns the user whose
-- open session on that counter receipts are written under (the system login, or whoever opened the counter by hand).
ALTER PROCEDURE [Fees].[MergeOnlineCounterSession]
(
      @CashierUserId SMALLINT = NULL OUTPUT, @CounterId SMALLINT = NULL OUTPUT, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @UserId SMALLINT;
    SELECT @UserId = OnlineUserId, @CounterId = OnlineCounterId FROM Fees.OnlinePaySetting WHERE SettingId = 1;
    IF @UserId IS NULL
    BEGIN
        BEGIN TRAN;
        DECLARE @Rc INT; EXEC @Rc = sp_getapplock @Resource = N'fees-online-setup', @LockMode = N'Exclusive', @LockTimeout = 15000;
        SELECT @UserId = OnlineUserId, @CounterId = OnlineCounterId FROM Fees.OnlinePaySetting WHERE SettingId = 1;
        IF @UserId IS NULL
        BEGIN
            -- a login that can never sign in: inactive, unusable password, Student role (no staff screens)
            SET @UserId = (SELECT UserId FROM HR.Users WHERE UserName = N'_online_payment');
            IF @UserId IS NULL
            BEGIN
                DECLARE @Role TINYINT = (SELECT TOP 1 RoleId FROM HR.RoleMaster WHERE RoleName = N'Student');
                INSERT INTO HR.Users (UserName, PasswordHash, DisplayName, RoleId, IsActive)
                VALUES (N'_online_payment', N'!no-login', N'Online payment', @Role, 0);
                SET @UserId = SCOPE_IDENTITY();
            END
            DECLARE @Prefix NVARCHAR(8) = (SELECT TOP 1 P FROM (VALUES (1, N'ONL'), (2, N'WEB'), (3, N'OPAY')) X(N, P)
                                           WHERE NOT EXISTS (SELECT 1 FROM Fees.CashCounter C WHERE C.ReceiptPrefix = X.P) ORDER BY N);
            SET @CounterId = (SELECT CounterId FROM Fees.CashCounter WHERE CounterName = N'Online Payments');
            IF @CounterId IS NULL
            BEGIN
                INSERT INTO Fees.CashCounter (CounterName, ReceiptPrefix, AllowCash, AllowUpi, AllowCard, AllowCheque, AllowDd, AllowBank, IsActive, CreatedUserId, LoginId)
                VALUES (N'Online Payments', ISNULL(@Prefix, N'ONLN'), 0, 1, 1, 0, 0, 1, 1, @UserId, 0);
                SET @CounterId = SCOPE_IDENTITY();
            END
            INSERT INTO Fees.OnlinePaySetting (SettingId, OnlineUserId, OnlineCounterId) VALUES (1, @UserId, @CounterId);
        END
        COMMIT;
    END

    -- whoever has the online counter open; otherwise open it for the system login
    SET @CashierUserId = (SELECT TOP 1 UserId FROM Fees.CounterSession WHERE CounterId = @CounterId AND Status = N'Open');
    IF @CashierUserId IS NULL
    BEGIN
        BEGIN TRY
            INSERT INTO Fees.CounterSession (CounterId, UserId, OpeningFloat) VALUES (@CounterId, @UserId, 0);
        END TRY
        BEGIN CATCH
            IF ERROR_NUMBER() NOT IN (2601, 2627) THROW;    -- opened at the same moment by another call: use that one
        END CATCH
        SET @CashierUserId = (SELECT TOP 1 UserId FROM Fees.CounterSession WHERE CounterId = @CounterId AND Status = N'Open');
    END
    IF @CashierUserId IS NULL BEGIN SET @Result = N'The online payment counter could not be opened.'; RETURN 1; END
    RETURN 0;
END
GO

/*=============================================================================================== orders */
IF OBJECT_ID(N'Fees.MergeOnlinePaymentCreate', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.MergeOnlinePaymentCreate AS SELECT 1'
GO
-- A new online payment for the fee lines the parent ticked. Each line is paid in full (its balance now).
--   @DemandIdsJson = [12, 15, 31]
ALTER PROCEDURE [Fees].[MergeOnlinePaymentCreate]
(
      @StudentId INT, @DemandIdsJson NVARCHAR(MAX), @Provider NVARCHAR(20)
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0
    , @OnlinePaymentId INT = NULL OUTPUT, @OrderNo NVARCHAR(30) = NULL OUTPUT, @Amount DECIMAL(12,2) = NULL OUTPUT, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    IF ISJSON(@DemandIdsJson) <> 1 BEGIN SET @Result = N'Choose the fees to pay.'; RETURN 1; END
    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.StudAdmnInfo WHERE StudentId = @StudentId AND StudentStatus = N'Active')
    BEGIN SET @Result = N'Online payment is only for students studying here now. Please pay at the school office.'; RETURN 1; END
    IF NOT EXISTS (SELECT 1 FROM Fees.fnYearOf(CAST(GETDATE() AS DATE)) WHERE IsClosed = 0)
    BEGIN SET @Result = N'Fees cannot be paid online today. Please contact the school office.'; RETURN 1; END

    DECLARE @Ids TABLE (DemandId INT PRIMARY KEY);
    INSERT INTO @Ids SELECT DISTINCT TRY_CAST([value] AS INT) FROM OPENJSON(@DemandIdsJson) WHERE TRY_CAST([value] AS INT) IS NOT NULL;
    IF NOT EXISTS (SELECT 1 FROM @Ids) BEGIN SET @Result = N'Choose at least one fee to pay.'; RETURN 1; END
    IF (SELECT COUNT(1) FROM @Ids) > 100 BEGIN SET @Result = N'Choose at most 100 fees at a time.'; RETURN 1; END

    DECLARE @L TABLE (DemandId INT PRIMARY KEY, Amount DECIMAL(12,2));
    INSERT INTO @L (DemandId, Amount)
    SELECT B.DemandId, B.Balance
    FROM @Ids I
    INNER JOIN Fees.fnDemandBalance() B ON B.DemandId = I.DemandId AND B.StudentId = @StudentId
    INNER JOIN Fees.FinancialYear Y ON Y.FinYearId = B.FinYearId AND Y.IsClosed = 0
    WHERE B.Balance > 0;
    IF (SELECT COUNT(1) FROM @L) <> (SELECT COUNT(1) FROM @Ids)
    BEGIN SET @Result = N'Some of these fees are already paid or changed. Please reload the page.'; RETURN 1; END
    SET @Amount = (SELECT SUM(Amount) FROM @L);
    IF @Amount > 1000000 BEGIN SET @Result = N'At most ₹10,00,000 can be paid online at a time. Choose fewer fees.'; RETURN 1; END

    INSERT INTO Fees.OnlinePayment (Provider, StudentId, Amount, LinesJson, CreatedUserId, LoginId)
    VALUES (LEFT(@Provider, 20), @StudentId, @Amount, (SELECT DemandId, Amount FROM @L ORDER BY DemandId FOR JSON PATH), @CreatedUserId, @LoginId);
    SET @OnlinePaymentId = SCOPE_IDENTITY();
    SET @OrderNo = CONCAT(N'OP', FORMAT(GETDATE(), N'yyMMdd'), N'-', @OnlinePaymentId);
    UPDATE Fees.OnlinePayment SET OrderNo = @OrderNo WHERE OnlinePaymentId = @OnlinePaymentId;
    SET @Result = CONCAT(N'Payment ', @OrderNo, N' for ₹', FORMAT(@Amount, N'N2', N'en-IN'), N' started.');
    RETURN 0;
END
GO

IF OBJECT_ID(N'Fees.MergeOnlinePaymentOrder', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.MergeOnlinePaymentOrder AS SELECT 1'
GO
-- Records the gateway's order id (or why the gateway refused the order).
ALTER PROCEDURE [Fees].[MergeOnlinePaymentOrder]
(
      @OnlinePaymentId INT, @GatewayOrderId NVARCHAR(60) = NULL, @FailMessage NVARCHAR(300) = NULL, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    IF @GatewayOrderId IS NOT NULL
        UPDATE Fees.OnlinePayment SET GatewayOrderId = @GatewayOrderId WHERE OnlinePaymentId = @OnlinePaymentId AND Status = N'Created' AND GatewayOrderId IS NULL;
    ELSE
        UPDATE Fees.OnlinePayment SET Status = N'Failed', Message = LEFT(ISNULL(@FailMessage, N'The payment gateway did not accept the order.'), 300)
        WHERE OnlinePaymentId = @OnlinePaymentId AND Status = N'Created';
    IF @@ROWCOUNT = 0 BEGIN SET @Result = N'This payment can no longer be changed.'; RETURN 1; END
    RETURN 0;
END
GO

IF OBJECT_ID(N'Fees.MergeOnlinePaymentFailed', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.MergeOnlinePaymentFailed AS SELECT 1'
GO
-- The gateway (or the parent's browser) says the payment did not go through. Only a payment still waiting changes;
-- a later success from the gateway still makes the receipt (Fees.MergeOnlinePaymentComplete accepts a Failed row).
ALTER PROCEDURE [Fees].[MergeOnlinePaymentFailed]
(
      @OnlinePaymentId INT, @StudentId INT = NULL, @Message NVARCHAR(300) = NULL, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE Fees.OnlinePayment SET Status = N'Failed', Message = LEFT(ISNULL(NULLIF(LTRIM(RTRIM(@Message)), N''), N'Payment not completed.'), 300)
    WHERE OnlinePaymentId = @OnlinePaymentId AND Status = N'Created' AND (@StudentId IS NULL OR StudentId = @StudentId);
    SET @Result = N'Payment not completed. No money was taken for it by the school.';
    RETURN 0;
END
GO

IF OBJECT_ID(N'Fees.MergeOnlinePaymentComplete', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.MergeOnlinePaymentComplete AS SELECT 1'
GO
-- The gateway confirmed the money. Makes the receipt once: a second call (browser + webhook) returns the same receipt.
-- No outer transaction here on purpose: Fees.MergeFeeReceipt and Fees.MergeAdvanceReceipt run their own, and a
-- session lock keeps two calls for the same payment apart.
ALTER PROCEDURE [Fees].[MergeOnlinePaymentComplete]
(
      @OnlinePaymentId INT, @GatewayPaymentId NVARCHAR(60), @PayMethod NVARCHAR(30) = NULL, @PaidAmount DECIMAL(12,2)
    , @ReceiptId INT = NULL OUTPUT, @ReceiptNo NVARCHAR(40) = NULL OUTPUT, @Status NVARCHAR(10) = NULL OUTPUT, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    IF @@TRANCOUNT > 0 BEGIN SET @Result = N'Call this outside a transaction.'; RETURN 1; END
    SET @GatewayPaymentId = NULLIF(LTRIM(RTRIM(@GatewayPaymentId)), N'');
    IF @GatewayPaymentId IS NULL OR LEN(@GatewayPaymentId) < 3 BEGIN SET @Result = N'The payment id is missing.'; RETURN 1; END
    IF ISNULL(@PaidAmount, 0) <= 0 BEGIN SET @Result = N'The amount paid is missing.'; RETURN 1; END

    DECLARE @Lock NVARCHAR(60) = CONCAT(N'fees-online-', @OnlinePaymentId), @Lk INT;
    EXEC @Lk = sp_getapplock @Resource = @Lock, @LockMode = N'Exclusive', @LockOwner = N'Session', @LockTimeout = 30000;
    IF @Lk < 0 BEGIN SET @Result = N'The payment is being saved. Please wait a moment and reload.'; RETURN 1; END

    BEGIN TRY
        DECLARE @StudentId INT, @Amount DECIMAL(12,2), @Lines NVARCHAR(MAX), @OldStatus NVARCHAR(10), @OldPay NVARCHAR(60), @OrderNo NVARCHAR(30);
        SELECT @StudentId = StudentId, @Amount = Amount, @Lines = LinesJson, @OldStatus = Status, @OldPay = GatewayPaymentId, @OrderNo = OrderNo,
               @ReceiptId = ReceiptId
        FROM Fees.OnlinePayment WHERE OnlinePaymentId = @OnlinePaymentId;
        IF @StudentId IS NULL
        BEGIN EXEC sp_releaseapplock @Resource = @Lock, @LockOwner = N'Session'; SET @Result = N'Payment not found.'; RETURN 1; END

        -- already done (the other caller won): same answer again
        IF @OldStatus IN (N'Paid', N'Credit', N'Review')
        BEGIN
            SET @Status = @OldStatus;
            SET @ReceiptNo = (SELECT ReceiptNo FROM Fees.FeeReceipt WHERE ReceiptId = @ReceiptId);
            EXEC sp_releaseapplock @Resource = @Lock, @LockOwner = N'Session';
            IF @OldPay <> @GatewayPaymentId BEGIN SET @Result = N'This order was already paid with another payment. The office will refund the second one.'; RETURN 1; END
            SET @Result = CASE @OldStatus WHEN N'Paid' THEN CONCAT(N'Paid. Receipt ', @ReceiptNo, N'.')
                                          WHEN N'Credit' THEN CONCAT(N'Paid. Kept as credit, receipt ', @ReceiptNo, N'.')
                                          ELSE N'Paid. The school office will confirm it.' END;
            RETURN 0;
        END

        DECLARE @Cashier SMALLINT, @Rc INT, @R NVARCHAR(350);
        EXEC @Rc = Fees.MergeOnlineCounterSession @CashierUserId = @Cashier OUTPUT, @Result = @R OUTPUT;
        DECLARE @Mode NVARCHAR(20) = CASE LOWER(ISNULL(@PayMethod, N'')) WHEN N'upi' THEN N'UPI' WHEN N'card' THEN N'Card' WHEN N'emi' THEN N'Card' ELSE N'Bank transfer' END;
        DECLARE @Pay NVARCHAR(MAX) = (SELECT @Mode AS PayMode, @PaidAmount AS Amount, LEFT(@GatewayPaymentId, 60) AS Reference FOR JSON PATH);
        DECLARE @Note NVARCHAR(300) = CONCAT(N'Online payment ', @OrderNo, CASE WHEN @PayMethod IS NOT NULL THEN CONCAT(N' (', @PayMethod, N')') ELSE N'' END);
        SET @ReceiptId = NULL; SET @ReceiptNo = NULL; SET @R = N'';

        -- the fee lines, when the full amount came and nothing was paid on them meanwhile
        IF @Rc = 0 AND @PaidAmount = @Amount
            EXEC @Rc = Fees.MergeFeeReceipt @StudentId = @StudentId, @AllocJson = @Lines, @PaymentsJson = @Pay, @Remarks = @Note,
                 @CreatedUserId = @Cashier, @ReceiptId = @ReceiptId OUTPUT, @ReceiptNo = @ReceiptNo OUTPUT, @Result = @R OUTPUT;
        ELSE IF @Rc = 0 SET @Rc = 1;
        IF @@TRANCOUNT > 0 ROLLBACK;

        IF @Rc = 0
        BEGIN
            SET @Status = N'Paid';
            SET @Result = CONCAT(N'Paid. Receipt ', @ReceiptNo, N'.');
        END
        ELSE
        BEGIN
            -- otherwise the money is kept as credit, so nothing is lost; the office uses it or refunds it
            DECLARE @Why NVARCHAR(300) = CASE WHEN @PaidAmount <> @Amount THEN N'The amount paid differs from the order.' ELSE @R END;
            SET @Rc = 1; SET @R = N'';
            IF @Cashier IS NOT NULL
                EXEC @Rc = Fees.MergeAdvanceReceipt @StudentId = @StudentId, @PaymentsJson = @Pay, @Remarks = @Note,
                     @CreatedUserId = @Cashier, @ReceiptId = @ReceiptId OUTPUT, @ReceiptNo = @ReceiptNo OUTPUT, @Result = @R OUTPUT;
            IF @@TRANCOUNT > 0 ROLLBACK;
            IF @Rc = 0
            BEGIN
                SET @Status = N'Credit';
                SET @Result = CONCAT(N'Paid. These fees had changed, so the money is kept as credit for the student (receipt ', @ReceiptNo, N'). The school office will use it for the fees.');
                SET @R = LEFT(CONCAT(N'Kept as credit: ', @Why), 300);
            END
            ELSE
            BEGIN
                SET @Status = N'Review'; SET @ReceiptId = NULL;
                SET @Result = N'Paid. The school office will confirm it and give the receipt.';
                SET @R = LEFT(CONCAT(N'No receipt made: ', @Why, N' / ', @R), 300);
            END
        END

        UPDATE Fees.OnlinePayment
        SET Status = @Status, GatewayPaymentId = @GatewayPaymentId, PayMethod = LEFT(@PayMethod, 30), PaidAmount = @PaidAmount,
            ReceiptId = @ReceiptId, PaidDateTime = GETDATE(), Message = CASE WHEN @Status = N'Paid' THEN NULL ELSE @R END
        WHERE OnlinePaymentId = @OnlinePaymentId;
        EXEC sp_releaseapplock @Resource = @Lock, @LockOwner = N'Session';
        RETURN 0;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 ROLLBACK;
        IF APPLOCK_MODE(N'public', @Lock, N'Session') <> N'NoLock' EXEC sp_releaseapplock @Resource = @Lock, @LockOwner = N'Session';
        SET @Result = LEFT(CONCAT(N'The payment could not be saved: ', ERROR_MESSAGE()), 350);
        RETURN 1;
    END CATCH
END
GO

IF OBJECT_ID(N'Fees.MergeOnlinePaymentResolve', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.MergeOnlinePaymentResolve AS SELECT 1'
GO
-- The office closes a "Review" payment after handling it by hand (receipt made at the counter, or refunded at the gateway).
ALTER PROCEDURE [Fees].[MergeOnlinePaymentResolve]
(
      @OnlinePaymentId INT, @Note NVARCHAR(300), @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    IF LEN(LTRIM(RTRIM(ISNULL(@Note, N'')))) < 5 BEGIN SET @Result = N'Write what was done (at least 5 letters).'; RETURN 1; END
    UPDATE Fees.OnlinePayment
    SET Status = N'Failed', Message = LEFT(CONCAT(N'Closed by the office: ', LTRIM(RTRIM(@Note))), 300)
    WHERE OnlinePaymentId = @OnlinePaymentId AND Status = N'Review';
    IF @@ROWCOUNT = 0 BEGIN SET @Result = N'Only a payment waiting for the office can be closed.'; RETURN 1; END
    SET @Result = N'Closed.';
    RETURN 0;
END
GO

/*=============================================================================================== fetch */
IF OBJECT_ID(N'Fees.FetchOnlinePayment', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.FetchOnlinePayment AS SELECT 1'
GO
-- One online payment, by its id or by the gateway's order id.
ALTER PROCEDURE [Fees].[FetchOnlinePayment] ( @OnlinePaymentId INT = NULL, @GatewayOrderId NVARCHAR(60) = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT TOP 1 O.OnlinePaymentId, O.OrderNo, O.Provider, O.StudentId, O.Amount, O.Status, O.GatewayOrderId, O.GatewayPaymentId, O.PayMethod,
           O.PaidAmount, O.ReceiptId, R.ReceiptNo, O.Message, O.CreatedDateTime, O.PaidDateTime
    FROM Fees.OnlinePayment O LEFT JOIN Fees.FeeReceipt R ON R.ReceiptId = O.ReceiptId
    WHERE (@OnlinePaymentId IS NOT NULL AND O.OnlinePaymentId = @OnlinePaymentId)
       OR (@OnlinePaymentId IS NULL AND @GatewayOrderId IS NOT NULL AND O.GatewayOrderId = @GatewayOrderId);
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Fees.FetchOnlinePayments', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.FetchOnlinePayments AS SELECT 1'
GO
-- Online payments: one student's (My Fees) or a date range for the office register.
ALTER PROCEDURE [Fees].[FetchOnlinePayments] ( @StudentId INT = NULL, @FromDate DATE = NULL, @ToDate DATE = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT TOP 2000 O.OnlinePaymentId, O.OrderNo, O.Provider, O.StudentId, O.Amount, O.Status, O.GatewayOrderId, O.GatewayPaymentId, O.PayMethod,
           O.PaidAmount, O.ReceiptId, R.ReceiptNo, R.Status AS ReceiptStatus, O.Message, O.CreatedDateTime, O.PaidDateTime,
           CONCAT_WS(N' ', S.FirstName, S.MiddleName, S.LastName) AS StudentName, S.AdmissionNo,
           (SELECT STRING_AGG(CONCAT(H.HeadName, N' · ', SH.SubHeadName), N', ')
              FROM OPENJSON(O.LinesJson) WITH (DemandId INT '$.DemandId') J
              INNER JOIN Fees.FeeDemand D ON D.DemandId = J.DemandId
              INNER JOIN Fees.FeeSubHead SH ON SH.FeeSubHeadId = D.FeeSubHeadId
              INNER JOIN Fees.FeeHead H ON H.FeeHeadId = SH.FeeHeadId) AS Fees,
           -- a payment still waiting after 30 minutes was most likely left half-way
           CAST(CASE WHEN O.Status = N'Created' AND O.CreatedDateTime < DATEADD(MINUTE, -30, GETDATE()) THEN 1 ELSE 0 END AS BIT) AS IsStale
    FROM Fees.OnlinePayment O
    INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = O.StudentId
    LEFT JOIN Fees.FeeReceipt R ON R.ReceiptId = O.ReceiptId
    WHERE (@StudentId IS NULL OR O.StudentId = @StudentId)
      AND (@FromDate IS NULL OR O.CreatedDateTime >= @FromDate)
      AND (@ToDate IS NULL OR O.CreatedDateTime < DATEADD(DAY, 1, @ToDate))
    ORDER BY O.OnlinePaymentId DESC;
    SET NOCOUNT OFF;
END
GO
