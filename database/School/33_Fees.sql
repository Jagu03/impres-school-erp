/*=========================================================================================================
  Fees & Billing (phase 1): financial year, fees and sub-fees, fee structure per class, cash counters and their
  daily sessions, fee demands per student, fee collection with numbered receipts, receipt cancellation, reports.
  Design approved 2026-12-04 (claude.ai artifact "Billing Module Design"). Hostel and Transport fees are not part of it.
  Rules
    - Financial years never overlap; one is current; a closed year takes no receipts and no structure / demand changes.
    - One demand line per student, sub-fee and financial year (Status Active), so a demand can never be raised twice.
    - A student's balance is always worked out: Amount - Concession - Waived - receipts (Active), never stored.
    - Receipts come only from an open counter session; numbers run PREFIX/2026-27/000001 per counter and year and
      are never reused; a receipt is cancelled with a reason (never deleted) and its dues come back.
    - Part payment is allowed; an allocation can never be more than the line's balance; payments must equal allocations.
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO
IF SCHEMA_ID(N'Fees') IS NULL EXEC (N'CREATE SCHEMA Fees');
GO

/*--------------------------------------------------------------------------------------------------- tables */
IF OBJECT_ID(N'Fees.FinancialYear', N'U') IS NULL
    CREATE TABLE Fees.FinancialYear
    (
        FinYearId        SMALLINT       NOT NULL IDENTITY(1,1),
        YearName         NVARCHAR(20)   NOT NULL,
        FromDate         DATE           NOT NULL,
        ToDate           DATE           NOT NULL,
        IsCurrent        BIT            NOT NULL DEFAULT 0,
        IsClosed         BIT            NOT NULL DEFAULT 0,
        CreatedUserId    SMALLINT       NOT NULL,
        CreatedDateTime  DATETIME       NOT NULL DEFAULT GETDATE(),
        ModifiedUserId   SMALLINT       NULL,
        ModifiedDateTime DATETIME       NULL,
        LoginId          BIGINT         NOT NULL,
        CONSTRAINT PK__FeesFinancialYear PRIMARY KEY (FinYearId),
        CONSTRAINT UQ__FeesFinancialYear__Name UNIQUE (YearName),
        CONSTRAINT CK__FeesFinancialYear__Dates CHECK (ToDate > FromDate)
    );
GO
IF OBJECT_ID(N'Fees.FeeHead', N'U') IS NULL
    CREATE TABLE Fees.FeeHead
    (
        FeeHeadId        INT            NOT NULL IDENTITY(1,1),
        HeadName         NVARCHAR(80)   NOT NULL,
        HeadCode         NVARCHAR(10)   NOT NULL,
        Color            NVARCHAR(9)    NULL,
        DisplayOrder     SMALLINT       NOT NULL DEFAULT 1,
        IsActive         BIT            NOT NULL DEFAULT 1,
        CreatedUserId    SMALLINT       NOT NULL,
        CreatedDateTime  DATETIME       NOT NULL DEFAULT GETDATE(),
        ModifiedUserId   SMALLINT       NULL,
        ModifiedDateTime DATETIME       NULL,
        LoginId          BIGINT         NOT NULL,
        CONSTRAINT PK__FeesFeeHead PRIMARY KEY (FeeHeadId),
        CONSTRAINT UQ__FeesFeeHead__Name UNIQUE (HeadName),
        CONSTRAINT UQ__FeesFeeHead__Code UNIQUE (HeadCode)
    );
GO
-- phase 2: the "Fines" head (made by Fine Management) is not charged through the fee structure
IF COL_LENGTH(N'Fees.FeeHead', N'IsFine') IS NULL ALTER TABLE Fees.FeeHead ADD IsFine BIT NOT NULL CONSTRAINT DF__FeesFeeHead__IsFine DEFAULT 0;
GO
-- phase 3: hostel and transport fees (36_FeesHostelTransport.sql) are charged from the bed / bus, not the class fee structure
IF COL_LENGTH(N'Fees.FeeHead', N'ServiceType') IS NULL ALTER TABLE Fees.FeeHead ADD ServiceType NVARCHAR(10) NULL;
GO
IF OBJECT_ID(N'Fees.FeeSubHead', N'U') IS NULL
    CREATE TABLE Fees.FeeSubHead
    (
        FeeSubHeadId     INT            NOT NULL IDENTITY(1,1),
        FeeHeadId        INT            NOT NULL,
        SubHeadName      NVARCHAR(80)   NOT NULL,
        IsRefundable     BIT            NOT NULL DEFAULT 0,
        DisplayOrder     SMALLINT       NOT NULL DEFAULT 1,
        IsActive         BIT            NOT NULL DEFAULT 1,
        CreatedUserId    SMALLINT       NOT NULL,
        CreatedDateTime  DATETIME       NOT NULL DEFAULT GETDATE(),
        ModifiedUserId   SMALLINT       NULL,
        ModifiedDateTime DATETIME       NULL,
        LoginId          BIGINT         NOT NULL,
        CONSTRAINT PK__FeesFeeSubHead PRIMARY KEY (FeeSubHeadId),
        CONSTRAINT UQ__FeesFeeSubHead__Name UNIQUE (FeeHeadId, SubHeadName),
        CONSTRAINT FK__FeesFeeSubHead__Head FOREIGN KEY (FeeHeadId) REFERENCES Fees.FeeHead(FeeHeadId)
    );
GO
IF OBJECT_ID(N'Fees.FeeStructure', N'U') IS NULL
    CREATE TABLE Fees.FeeStructure
    (
        FeeStructureId   INT            NOT NULL IDENTITY(1,1),
        FinYearId        SMALLINT       NOT NULL,
        ClassId          INT            NOT NULL,
        FeeSubHeadId     INT            NOT NULL,
        Amount           DECIMAL(12,2)  NOT NULL,
        DueDate          DATE           NULL,          -- NULL = due on admission
        ForNewOnly       BIT            NOT NULL DEFAULT 0,
        CreatedUserId    SMALLINT       NOT NULL,
        CreatedDateTime  DATETIME       NOT NULL DEFAULT GETDATE(),
        ModifiedUserId   SMALLINT       NULL,
        ModifiedDateTime DATETIME       NULL,
        LoginId          BIGINT         NOT NULL,
        CONSTRAINT PK__FeesFeeStructure PRIMARY KEY (FeeStructureId),
        CONSTRAINT UQ__FeesFeeStructure__Line UNIQUE (FinYearId, ClassId, FeeSubHeadId),
        CONSTRAINT CK__FeesFeeStructure__Amount CHECK (Amount > 0),
        CONSTRAINT FK__FeesFeeStructure__Year FOREIGN KEY (FinYearId) REFERENCES Fees.FinancialYear(FinYearId),
        CONSTRAINT FK__FeesFeeStructure__Class FOREIGN KEY (ClassId) REFERENCES SchoolAcad.ClassMaster(ClassId),
        CONSTRAINT FK__FeesFeeStructure__Sub FOREIGN KEY (FeeSubHeadId) REFERENCES Fees.FeeSubHead(FeeSubHeadId)
    );
GO
IF OBJECT_ID(N'Fees.CashCounter', N'U') IS NULL
    CREATE TABLE Fees.CashCounter
    (
        CounterId        SMALLINT       NOT NULL IDENTITY(1,1),
        CounterName      NVARCHAR(60)   NOT NULL,
        ReceiptPrefix    NVARCHAR(8)    NOT NULL,
        AllowCash        BIT            NOT NULL DEFAULT 1,
        AllowUpi         BIT            NOT NULL DEFAULT 1,
        AllowCard        BIT            NOT NULL DEFAULT 1,
        AllowCheque      BIT            NOT NULL DEFAULT 1,
        AllowDd          BIT            NOT NULL DEFAULT 1,
        AllowBank        BIT            NOT NULL DEFAULT 1,
        IsActive         BIT            NOT NULL DEFAULT 1,
        CreatedUserId    SMALLINT       NOT NULL,
        CreatedDateTime  DATETIME       NOT NULL DEFAULT GETDATE(),
        ModifiedUserId   SMALLINT       NULL,
        ModifiedDateTime DATETIME       NULL,
        LoginId          BIGINT         NOT NULL,
        CONSTRAINT PK__FeesCashCounter PRIMARY KEY (CounterId),
        CONSTRAINT UQ__FeesCashCounter__Name UNIQUE (CounterName),
        CONSTRAINT UQ__FeesCashCounter__Prefix UNIQUE (ReceiptPrefix)
    );
GO
IF OBJECT_ID(N'Fees.CounterUser', N'U') IS NULL
    CREATE TABLE Fees.CounterUser
    (
        CounterId        SMALLINT       NOT NULL,
        UserId           SMALLINT       NOT NULL,
        CONSTRAINT PK__FeesCounterUser PRIMARY KEY (CounterId, UserId),
        CONSTRAINT FK__FeesCounterUser__Counter FOREIGN KEY (CounterId) REFERENCES Fees.CashCounter(CounterId),
        CONSTRAINT FK__FeesCounterUser__User FOREIGN KEY (UserId) REFERENCES HR.Users(UserId)
    );
GO
IF OBJECT_ID(N'Fees.CounterSession', N'U') IS NULL
    CREATE TABLE Fees.CounterSession
    (
        SessionId        INT            NOT NULL IDENTITY(1,1),
        CounterId        SMALLINT       NOT NULL,
        UserId           SMALLINT       NOT NULL,
        OpenedAt         DATETIME       NOT NULL DEFAULT GETDATE(),
        OpeningFloat     DECIMAL(12,2)  NOT NULL DEFAULT 0,
        Status           NVARCHAR(10)   NOT NULL DEFAULT N'Open',
        ClosedAt         DATETIME       NULL,
        ClosedUserId     SMALLINT       NULL,
        CountedJson      NVARCHAR(MAX)  NULL,           -- {"Cash":..,"UPI":..} counted at day close
        DenominationsJson NVARCHAR(MAX) NULL,           -- {"500":12,"200":4,...}
        ExpectedTotal    DECIMAL(12,2)  NULL,
        CountedTotal     DECIMAL(12,2)  NULL,
        Difference       DECIMAL(12,2)  NULL,
        CloseRemarks     NVARCHAR(300)  NULL,
        CONSTRAINT PK__FeesCounterSession PRIMARY KEY (SessionId),
        CONSTRAINT CK__FeesCounterSession__Status CHECK (Status IN (N'Open', N'Closed')),
        CONSTRAINT FK__FeesCounterSession__Counter FOREIGN KEY (CounterId) REFERENCES Fees.CashCounter(CounterId),
        CONSTRAINT FK__FeesCounterSession__User FOREIGN KEY (UserId) REFERENCES HR.Users(UserId)
    );
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX__FeesCounterSession__OpenCounter')
    CREATE UNIQUE INDEX UX__FeesCounterSession__OpenCounter ON Fees.CounterSession (CounterId) WHERE Status = N'Open';
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX__FeesCounterSession__OpenUser')
    CREATE UNIQUE INDEX UX__FeesCounterSession__OpenUser ON Fees.CounterSession (UserId) WHERE Status = N'Open';
GO
IF OBJECT_ID(N'Fees.FeeDemand', N'U') IS NULL
    CREATE TABLE Fees.FeeDemand
    (
        DemandId         INT            NOT NULL IDENTITY(1,1),
        StudentId        INT            NOT NULL,
        FinYearId        SMALLINT       NOT NULL,
        FeeSubHeadId     INT            NOT NULL,
        ClassId          INT            NOT NULL,
        ClassSectionAllotmentId INT     NULL,
        DueDate          DATE           NOT NULL,
        Amount           DECIMAL(12,2)  NOT NULL,
        ConcessionAmount DECIMAL(12,2)  NOT NULL DEFAULT 0,    -- phase 2
        WaivedAmount     DECIMAL(12,2)  NOT NULL DEFAULT 0,
        WaiveReason      NVARCHAR(300)  NULL,
        Source           NVARCHAR(12)   NOT NULL DEFAULT N'Generated',
        Status           NVARCHAR(10)   NOT NULL DEFAULT N'Active',
        CreatedUserId    SMALLINT       NOT NULL,
        CreatedDateTime  DATETIME       NOT NULL DEFAULT GETDATE(),
        ModifiedUserId   SMALLINT       NULL,
        ModifiedDateTime DATETIME       NULL,
        LoginId          BIGINT         NOT NULL,
        CONSTRAINT PK__FeesFeeDemand PRIMARY KEY (DemandId),
        CONSTRAINT CK__FeesFeeDemand__Amounts CHECK (Amount > 0 AND ConcessionAmount >= 0 AND WaivedAmount >= 0 AND ConcessionAmount + WaivedAmount <= Amount),
        CONSTRAINT CK__FeesFeeDemand__Status CHECK (Status IN (N'Active', N'Cancelled')),
        CONSTRAINT CK__FeesFeeDemand__Source CHECK (Source IN (N'Generated', N'Manual', N'Fine')),
        CONSTRAINT FK__FeesFeeDemand__Student FOREIGN KEY (StudentId) REFERENCES SchoolAcad.StudAdmnInfo(StudentId),
        CONSTRAINT FK__FeesFeeDemand__Year FOREIGN KEY (FinYearId) REFERENCES Fees.FinancialYear(FinYearId),
        CONSTRAINT FK__FeesFeeDemand__Sub FOREIGN KEY (FeeSubHeadId) REFERENCES Fees.FeeSubHead(FeeSubHeadId)
    );
GO
-- phase 2: fines (Source = 'Fine') are separate lines, one per late fee line or per manual fine
IF COL_LENGTH(N'Fees.FeeDemand', N'FineForDemandId') IS NULL ALTER TABLE Fees.FeeDemand ADD FineForDemandId INT NULL, FineReason NVARCHAR(300) NULL;
GO
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = N'CK__FeesFeeDemand__Source' AND definition NOT LIKE N'%Fine%')
BEGIN
    ALTER TABLE Fees.FeeDemand DROP CONSTRAINT CK__FeesFeeDemand__Source;
    ALTER TABLE Fees.FeeDemand ADD CONSTRAINT CK__FeesFeeDemand__Source CHECK (Source IN (N'Generated', N'Manual', N'Fine'));
END
GO
IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX__FeesFeeDemand__Line' AND filter_definition NOT LIKE N'%Source%')
    DROP INDEX UX__FeesFeeDemand__Line ON Fees.FeeDemand;
GO
-- one line per student, sub-fee and year (fines are not limited: a student may have several)
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX__FeesFeeDemand__Line')
    CREATE UNIQUE INDEX UX__FeesFeeDemand__Line ON Fees.FeeDemand (StudentId, FinYearId, FeeSubHeadId) WHERE Status = N'Active' AND Source IN (N'Generated', N'Manual');
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX__FeesFeeDemand__Fine')
    CREATE UNIQUE INDEX UX__FeesFeeDemand__Fine ON Fees.FeeDemand (FineForDemandId) WHERE Status = N'Active' AND FineForDemandId IS NOT NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX__FeesFeeDemand__Year')
    CREATE INDEX IX__FeesFeeDemand__Year ON Fees.FeeDemand (FinYearId, ClassId, Status) INCLUDE (StudentId, Amount, ConcessionAmount, WaivedAmount, DueDate);
GO
IF OBJECT_ID(N'Fees.FeeReceipt', N'U') IS NULL
    CREATE TABLE Fees.FeeReceipt
    (
        ReceiptId        INT            NOT NULL IDENTITY(1,1),
        ReceiptNo        NVARCHAR(40)   NOT NULL,
        SeqNo            INT            NOT NULL,
        FinYearId        SMALLINT       NOT NULL,
        CounterId        SMALLINT       NOT NULL,
        SessionId        INT            NOT NULL,
        StudentId        INT            NOT NULL,
        StudentName      NVARCHAR(200)  NOT NULL,
        ClassSectionName NVARCHAR(100)  NULL,
        AdmissionNo      NVARCHAR(30)   NULL,
        ReceiptDate      DATETIME       NOT NULL DEFAULT GETDATE(),
        TotalAmount      DECIMAL(12,2)  NOT NULL,
        Remarks          NVARCHAR(300)  NULL,
        Status           NVARCHAR(10)   NOT NULL DEFAULT N'Active',
        CancelReason     NVARCHAR(300)  NULL,
        CancelledUserId  SMALLINT       NULL,
        CancelledDateTime DATETIME      NULL,
        CreatedUserId    SMALLINT       NOT NULL,
        CreatedDateTime  DATETIME       NOT NULL DEFAULT GETDATE(),
        LoginId          BIGINT         NOT NULL,
        CONSTRAINT PK__FeesFeeReceipt PRIMARY KEY (ReceiptId),
        CONSTRAINT UQ__FeesFeeReceipt__No UNIQUE (ReceiptNo),
        CONSTRAINT CK__FeesFeeReceipt__Total CHECK (TotalAmount > 0),
        CONSTRAINT CK__FeesFeeReceipt__Status CHECK (Status IN (N'Active', N'Cancelled')),
        CONSTRAINT FK__FeesFeeReceipt__Session FOREIGN KEY (SessionId) REFERENCES Fees.CounterSession(SessionId),
        CONSTRAINT FK__FeesFeeReceipt__Student FOREIGN KEY (StudentId) REFERENCES SchoolAcad.StudAdmnInfo(StudentId)
    );
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX__FeesFeeReceipt__Date')
    CREATE INDEX IX__FeesFeeReceipt__Date ON Fees.FeeReceipt (ReceiptDate) INCLUDE (CounterId, StudentId, TotalAmount, Status, SessionId);
GO
IF OBJECT_ID(N'Fees.FeeReceiptLine', N'U') IS NULL
    CREATE TABLE Fees.FeeReceiptLine
    (
        ReceiptId        INT            NOT NULL,
        DemandId         INT            NOT NULL,
        Amount           DECIMAL(12,2)  NOT NULL,
        CONSTRAINT PK__FeesFeeReceiptLine PRIMARY KEY (ReceiptId, DemandId),
        CONSTRAINT CK__FeesFeeReceiptLine__Amount CHECK (Amount > 0),
        CONSTRAINT FK__FeesFeeReceiptLine__Receipt FOREIGN KEY (ReceiptId) REFERENCES Fees.FeeReceipt(ReceiptId),
        CONSTRAINT FK__FeesFeeReceiptLine__Demand FOREIGN KEY (DemandId) REFERENCES Fees.FeeDemand(DemandId)
    );
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX__FeesFeeReceiptLine__Demand')
    CREATE INDEX IX__FeesFeeReceiptLine__Demand ON Fees.FeeReceiptLine (DemandId) INCLUDE (Amount);
GO
IF OBJECT_ID(N'Fees.FeeReceiptPayment', N'U') IS NULL
    CREATE TABLE Fees.FeeReceiptPayment
    (
        PaymentId        INT            NOT NULL IDENTITY(1,1),
        ReceiptId        INT            NOT NULL,
        PayMode          NVARCHAR(20)   NOT NULL,
        Amount           DECIMAL(12,2)  NOT NULL,
        Reference        NVARCHAR(60)   NULL,
        BankName         NVARCHAR(80)   NULL,
        ChequeDate       DATE           NULL,
        CONSTRAINT PK__FeesFeeReceiptPayment PRIMARY KEY (PaymentId),
        CONSTRAINT CK__FeesFeeReceiptPayment__Mode CHECK (PayMode IN (N'Cash', N'UPI', N'Card', N'Cheque', N'DD', N'Bank transfer')),
        CONSTRAINT CK__FeesFeeReceiptPayment__Amount CHECK (Amount > 0),
        CONSTRAINT FK__FeesFeeReceiptPayment__Receipt FOREIGN KEY (ReceiptId) REFERENCES Fees.FeeReceipt(ReceiptId)
    );
GO

/*---------------------------------------------------------------------------------------------- functions */
-- What is still due on each active demand line: amount - concession - waived - active receipts.
CREATE OR ALTER FUNCTION Fees.fnDemandBalance()
RETURNS TABLE
AS RETURN
    SELECT D.DemandId, D.StudentId, D.FinYearId, D.FeeSubHeadId, D.ClassId, D.ClassSectionAllotmentId, D.DueDate,
           D.Amount, D.ConcessionAmount, D.WaivedAmount,
           ISNULL(P.Paid, 0) AS Paid,
           D.Amount - D.ConcessionAmount - D.WaivedAmount - ISNULL(P.Paid, 0) AS Balance
    FROM Fees.FeeDemand D
    OUTER APPLY (SELECT SUM(L.Amount) AS Paid FROM Fees.FeeReceiptLine L INNER JOIN Fees.FeeReceipt R ON R.ReceiptId = L.ReceiptId AND R.Status = N'Active'
                 WHERE L.DemandId = D.DemandId) P
    WHERE D.Status = N'Active';
GO
-- The financial year a date falls in.
CREATE OR ALTER FUNCTION Fees.fnYearOf(@OnDate DATE)
RETURNS TABLE
AS RETURN
    SELECT TOP 1 FinYearId, YearName, IsClosed FROM Fees.FinancialYear WHERE @OnDate BETWEEN FromDate AND ToDate ORDER BY FromDate;
GO

/*========================================================================================== financial year */
IF OBJECT_ID(N'Fees.FetchFinancialYear', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.FetchFinancialYear AS SELECT 1'
GO
-- EXEC Fees.FetchFinancialYear
ALTER PROCEDURE [Fees].[FetchFinancialYear] ( @ActiveOnly BIT = 0 )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT Y.FinYearId, Y.YearName, Y.FromDate, Y.ToDate, Y.IsCurrent, Y.IsClosed,
           CONCAT(Y.YearName, CASE WHEN Y.IsCurrent = 1 THEN N' (current)' WHEN Y.IsClosed = 1 THEN N' (closed)' ELSE N'' END) AS YearDisplayName,
           CAST(CASE WHEN Y.IsClosed = 0 THEN 1 ELSE 0 END AS BIT) AS IsActive,
           (SELECT COUNT(DISTINCT D.StudentId) FROM Fees.FeeDemand D WHERE D.FinYearId = Y.FinYearId AND D.Status = N'Active') AS Students,
           (SELECT ISNULL(SUM(D.Amount - D.ConcessionAmount - D.WaivedAmount), 0) FROM Fees.FeeDemand D WHERE D.FinYearId = Y.FinYearId AND D.Status = N'Active') AS DemandTotal,
           (SELECT ISNULL(SUM(L.Amount), 0) FROM Fees.FeeReceiptLine L INNER JOIN Fees.FeeReceipt R ON R.ReceiptId = L.ReceiptId AND R.Status = N'Active'
              INNER JOIN Fees.FeeDemand D ON D.DemandId = L.DemandId WHERE D.FinYearId = Y.FinYearId) AS Collected,
           Y.ModifiedDateTime
    FROM Fees.FinancialYear Y
    WHERE @ActiveOnly = 0 OR Y.IsClosed = 0
    ORDER BY Y.FromDate DESC;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Fees.MergeFinancialYear', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.MergeFinancialYear AS SELECT 1'
GO
ALTER PROCEDURE [Fees].[MergeFinancialYear]
(
      @EditId INT = 0, @YearName NVARCHAR(20), @FromDate DATE, @ToDate DATE, @IsCurrent BIT = 0, @IsClosed BIT = 0
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @YearName = LTRIM(RTRIM(ISNULL(@YearName, N''))); SET @IsCurrent = ISNULL(@IsCurrent, 0); SET @IsClosed = ISNULL(@IsClosed, 0);
    IF @YearName = N'' BEGIN SET @Result = N'Enter the year name, e.g. 2026-27.'; RETURN 1; END
    IF @FromDate IS NULL OR @ToDate IS NULL BEGIN SET @Result = N'Enter the from and to dates.'; RETURN 1; END
    IF @ToDate <= @FromDate BEGIN SET @Result = N'The to date must be after the from date.'; RETURN 1; END
    IF DATEDIFF(DAY, @FromDate, @ToDate) NOT BETWEEN 300 AND 400 BEGIN SET @Result = N'A financial year is about one year long (e.g. 01/04/2026 to 31/03/2027).'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM Fees.FinancialYear WHERE YearName = @YearName AND FinYearId <> @EditId) BEGIN SET @Result = N'This financial year already exists.'; RETURN 1; END
    DECLARE @Clash NVARCHAR(20) = (SELECT TOP 1 YearName FROM Fees.FinancialYear WHERE FinYearId <> @EditId AND FromDate <= @ToDate AND ToDate >= @FromDate);
    IF @Clash IS NOT NULL BEGIN SET @Result = CONCAT(N'These dates overlap ', @Clash, N'. Financial years cannot overlap.'); RETURN 1; END
    IF @IsCurrent = 1 AND @IsClosed = 1 BEGIN SET @Result = N'The current year cannot be closed. Make another year current first.'; RETURN 1; END
    IF @EditId <> 0
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM Fees.FinancialYear WHERE FinYearId = @EditId) BEGIN SET @Result = N'Financial year not found.'; RETURN 1; END
        IF EXISTS (SELECT 1 FROM Fees.FeeReceipt WHERE FinYearId = @EditId AND (CAST(ReceiptDate AS DATE) < @FromDate OR CAST(ReceiptDate AS DATE) > @ToDate))
        BEGIN SET @Result = N'Receipts were issued on dates outside these dates. The dates cannot shrink past them.'; RETURN 1; END
        IF @IsClosed = 1 AND EXISTS (SELECT 1 FROM Fees.CounterSession WHERE Status = N'Open' AND CAST(OpenedAt AS DATE) BETWEEN @FromDate AND @ToDate)
        BEGIN SET @Result = N'A counter is still open in this year. Close every counter before closing the year.'; RETURN 1; END
    END
    BEGIN TRAN;
    IF @IsCurrent = 1 UPDATE Fees.FinancialYear SET IsCurrent = 0 WHERE IsCurrent = 1 AND FinYearId <> @EditId;
    IF @EditId = 0
    BEGIN
        INSERT INTO Fees.FinancialYear (YearName, FromDate, ToDate, IsCurrent, IsClosed, CreatedUserId, LoginId)
        VALUES (@YearName, @FromDate, @ToDate, @IsCurrent, @IsClosed, @CreatedUserId, @LoginId);
        SET @Result = CONCAT(N'Financial year ', @YearName, N' added.');
    END
    ELSE
    BEGIN
        UPDATE Fees.FinancialYear SET YearName = @YearName, FromDate = @FromDate, ToDate = @ToDate, IsCurrent = @IsCurrent, IsClosed = @IsClosed,
               ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE FinYearId = @EditId;
        SET @Result = CONCAT(N'Financial year ', @YearName, CASE WHEN @IsClosed = 1 THEN N' closed. No more receipts or changes in it.' ELSE N' updated.' END);
    END
    COMMIT;
    RETURN 0;
END
GO

/*============================================================================================ fees and sub-fees */
IF OBJECT_ID(N'Fees.FetchFeeHeads', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.FetchFeeHeads AS SELECT 1'
GO
-- One row per head and sub-fee (a head without sub-fees has one row with no sub-fee), with use counts.
ALTER PROCEDURE [Fees].[FetchFeeHeads] ( @ActiveOnly BIT = 0 )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT H.FeeHeadId, H.HeadName, H.HeadCode, H.Color, H.DisplayOrder AS HeadOrder, H.IsActive AS HeadActive, H.IsFine, H.ServiceType,
           S.FeeSubHeadId, S.SubHeadName, S.IsRefundable, S.DisplayOrder AS SubOrder, S.IsActive AS SubActive,
           (SELECT COUNT(1) FROM Fees.FeeStructure F WHERE F.FeeSubHeadId = S.FeeSubHeadId) AS InStructure,
           (SELECT COUNT(1) FROM Fees.FeeDemand D WHERE D.FeeSubHeadId = S.FeeSubHeadId AND D.Status = N'Active') AS InDemands
    FROM Fees.FeeHead H
    LEFT JOIN Fees.FeeSubHead S ON S.FeeHeadId = H.FeeHeadId AND (@ActiveOnly = 0 OR S.IsActive = 1)
    WHERE @ActiveOnly = 0 OR H.IsActive = 1
    ORDER BY H.DisplayOrder, H.HeadName, S.DisplayOrder, S.SubHeadName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Fees.MergeFeeHead', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.MergeFeeHead AS SELECT 1'
GO
ALTER PROCEDURE [Fees].[MergeFeeHead]
(
      @EditId INT = 0, @HeadName NVARCHAR(80), @HeadCode NVARCHAR(10), @Color NVARCHAR(9) = NULL, @DisplayOrder SMALLINT = 1, @IsActive BIT = 1
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @NewId INT = NULL OUTPUT, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @HeadName = LTRIM(RTRIM(ISNULL(@HeadName, N''))); SET @HeadCode = UPPER(LTRIM(RTRIM(ISNULL(@HeadCode, N''))));
    IF LEN(@HeadName) < 2 BEGIN SET @Result = N'Enter the fee name, e.g. Tuition Fee.'; RETURN 1; END
    IF @HeadCode = N'' OR @HeadCode LIKE N'%[^A-Z0-9]%' BEGIN SET @Result = N'Code: 1-10 letters or digits, e.g. TUI.'; RETURN 1; END
    IF @Color IS NOT NULL AND @Color NOT LIKE N'#[0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f]' SET @Color = NULL;
    IF EXISTS (SELECT 1 FROM Fees.FeeHead WHERE HeadName = @HeadName AND FeeHeadId <> @EditId) BEGIN SET @Result = N'A fee with this name already exists.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM Fees.FeeHead WHERE HeadCode = @HeadCode AND FeeHeadId <> @EditId) BEGIN SET @Result = N'Another fee uses this code.'; RETURN 1; END
    IF @EditId = 0
    BEGIN
        INSERT INTO Fees.FeeHead (HeadName, HeadCode, Color, DisplayOrder, IsActive, CreatedUserId, LoginId)
        VALUES (@HeadName, @HeadCode, @Color, ISNULL(@DisplayOrder, 1), ISNULL(@IsActive, 1), @CreatedUserId, @LoginId);
        SET @NewId = SCOPE_IDENTITY(); SET @Result = CONCAT(@HeadName, N' added. Now add its sub-fees.');
    END
    ELSE
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM Fees.FeeHead WHERE FeeHeadId = @EditId) BEGIN SET @Result = N'Fee not found.'; RETURN 1; END
        UPDATE Fees.FeeHead SET HeadName = @HeadName, HeadCode = @HeadCode, Color = @Color, DisplayOrder = ISNULL(@DisplayOrder, 1), IsActive = ISNULL(@IsActive, 1),
               ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE FeeHeadId = @EditId;
        SET @NewId = @EditId; SET @Result = CONCAT(@HeadName, N' updated.');
    END
    RETURN 0;
END
GO

IF OBJECT_ID(N'Fees.MergeFeeSubHead', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.MergeFeeSubHead AS SELECT 1'
GO
ALTER PROCEDURE [Fees].[MergeFeeSubHead]
(
      @EditId INT = 0, @FeeHeadId INT, @SubHeadName NVARCHAR(80), @IsRefundable BIT = 0, @DisplayOrder SMALLINT = 1, @IsActive BIT = 1
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @SubHeadName = LTRIM(RTRIM(ISNULL(@SubHeadName, N'')));
    IF NOT EXISTS (SELECT 1 FROM Fees.FeeHead WHERE FeeHeadId = @FeeHeadId) BEGIN SET @Result = N'Choose the fee.'; RETURN 1; END
    IF LEN(@SubHeadName) < 2 BEGIN SET @Result = N'Enter the sub-fee name, e.g. Term 1.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM Fees.FeeSubHead WHERE FeeHeadId = @FeeHeadId AND SubHeadName = @SubHeadName AND FeeSubHeadId <> @EditId)
    BEGIN SET @Result = N'This fee already has a sub-fee with this name.'; RETURN 1; END
    IF @EditId = 0
    BEGIN
        INSERT INTO Fees.FeeSubHead (FeeHeadId, SubHeadName, IsRefundable, DisplayOrder, IsActive, CreatedUserId, LoginId)
        VALUES (@FeeHeadId, @SubHeadName, ISNULL(@IsRefundable, 0), ISNULL(@DisplayOrder, 1), ISNULL(@IsActive, 1), @CreatedUserId, @LoginId);
        SET @Result = CONCAT(N'Sub-fee ', @SubHeadName, N' added.');
    END
    ELSE
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM Fees.FeeSubHead WHERE FeeSubHeadId = @EditId) BEGIN SET @Result = N'Sub-fee not found.'; RETURN 1; END
        IF EXISTS (SELECT 1 FROM Fees.FeeSubHead WHERE FeeSubHeadId = @EditId AND FeeHeadId <> @FeeHeadId)
           AND EXISTS (SELECT 1 FROM Fees.FeeDemand WHERE FeeSubHeadId = @EditId)
        BEGIN SET @Result = N'Fee demands use this sub-fee, so it cannot move to another fee.'; RETURN 1; END
        UPDATE Fees.FeeSubHead SET FeeHeadId = @FeeHeadId, SubHeadName = @SubHeadName, IsRefundable = ISNULL(@IsRefundable, 0), DisplayOrder = ISNULL(@DisplayOrder, 1),
               IsActive = ISNULL(@IsActive, 1), ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE FeeSubHeadId = @EditId;
        SET @Result = CONCAT(N'Sub-fee ', @SubHeadName, N' updated.');
    END
    RETURN 0;
END
GO

/*================================================================================================ fee structure */
IF OBJECT_ID(N'Fees.FetchFeeStructure', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.FetchFeeStructure AS SELECT 1'
GO
-- Every active sub-fee with the class's amount / due date (empty when not charged to that class).
ALTER PROCEDURE [Fees].[FetchFeeStructure] ( @FinYearId SMALLINT, @ClassId INT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT H.FeeHeadId, H.HeadName, H.HeadCode, H.Color, S.FeeSubHeadId, S.SubHeadName, S.IsRefundable,
           F.FeeStructureId, F.Amount, F.DueDate, ISNULL(F.ForNewOnly, 0) AS ForNewOnly,
           (SELECT COUNT(1) FROM Fees.FeeDemand D WHERE D.FinYearId = @FinYearId AND D.ClassId = @ClassId AND D.FeeSubHeadId = S.FeeSubHeadId AND D.Status = N'Active') AS Demanded
    FROM Fees.FeeHead H
    INNER JOIN Fees.FeeSubHead S ON S.FeeHeadId = H.FeeHeadId
    LEFT JOIN Fees.FeeStructure F ON F.FeeSubHeadId = S.FeeSubHeadId AND F.FinYearId = @FinYearId AND F.ClassId = @ClassId
    WHERE ((H.IsActive = 1 AND S.IsActive = 1) OR F.FeeStructureId IS NOT NULL) AND H.IsFine = 0 AND H.ServiceType IS NULL
    ORDER BY H.DisplayOrder, H.HeadName, S.DisplayOrder, S.SubHeadName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Fees.FetchFeeStructureSummary', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.FetchFeeStructureSummary AS SELECT 1'
GO
-- Per class: lines, yearly total for existing and for new students, students now in the class, demand already raised.
ALTER PROCEDURE [Fees].[FetchFeeStructureSummary] ( @FinYearId SMALLINT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT C.ClassId, C.ClassName, C.DisplayOrder,
           (SELECT COUNT(1) FROM Fees.FeeStructure F WHERE F.FinYearId = @FinYearId AND F.ClassId = C.ClassId) AS Lines,
           (SELECT ISNULL(SUM(F.Amount), 0) FROM Fees.FeeStructure F WHERE F.FinYearId = @FinYearId AND F.ClassId = C.ClassId AND F.ForNewOnly = 0) AS TotalExisting,
           (SELECT ISNULL(SUM(F.Amount), 0) FROM Fees.FeeStructure F WHERE F.FinYearId = @FinYearId AND F.ClassId = C.ClassId) AS TotalNew,
           (SELECT COUNT(DISTINCT E.StudentId) FROM SchoolAcad.StudentClassEnrollment E INNER JOIN SchoolAcad.ClassSectionAllotment CS ON CS.ClassSectionAllotmentId = E.ClassSectionAllotmentId
              INNER JOIN SchoolAcad.StudAdmnInfo ST ON ST.StudentId = E.StudentId AND ST.StudentStatus = N'Active'
            WHERE CS.ClassId = C.ClassId AND E.IsCurrent = 1) AS Students,
           (SELECT COUNT(DISTINCT D.StudentId) FROM Fees.FeeDemand D WHERE D.FinYearId = @FinYearId AND D.ClassId = C.ClassId AND D.Status = N'Active') AS StudentsDemanded
    FROM SchoolAcad.ClassMaster C
    WHERE C.IsActive = 1
    ORDER BY C.DisplayOrder, C.ClassName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Fees.MergeFeeStructure', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.MergeFeeStructure AS SELECT 1'
GO
-- Saves a class's structure: @LinesJson = [{"FeeSubHeadId":1,"Amount":18000,"DueDate":"2026-06-15","ForNewOnly":false}, ...]
-- A sub-fee left out (or with no amount) is not charged. Demands already raised are not changed.
ALTER PROCEDURE [Fees].[MergeFeeStructure]
(
      @FinYearId SMALLINT, @ClassId INT, @LinesJson NVARCHAR(MAX)
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @From DATE, @To DATE, @Closed BIT, @YearName NVARCHAR(20), @ClassName NVARCHAR(100);
    SELECT @From = FromDate, @To = ToDate, @Closed = IsClosed, @YearName = YearName FROM Fees.FinancialYear WHERE FinYearId = @FinYearId;
    SELECT @ClassName = ClassName FROM SchoolAcad.ClassMaster WHERE ClassId = @ClassId;
    IF @From IS NULL BEGIN SET @Result = N'Choose the financial year.'; RETURN 1; END
    IF @Closed = 1 BEGIN SET @Result = CONCAT(@YearName, N' is closed. Its fee structure cannot change.'); RETURN 1; END
    IF @ClassName IS NULL BEGIN SET @Result = N'Choose the class.'; RETURN 1; END
    IF ISJSON(@LinesJson) <> 1 BEGIN SET @Result = N'Nothing to save.'; RETURN 1; END
    DECLARE @L TABLE (FeeSubHeadId INT PRIMARY KEY, Amount DECIMAL(12,2) NULL, DueDate DATE NULL, ForNewOnly BIT NOT NULL);
    INSERT INTO @L (FeeSubHeadId, Amount, DueDate, ForNewOnly)
    SELECT FeeSubHeadId, NULLIF(Amount, 0), DueDate, ISNULL(ForNewOnly, 0)
    FROM OPENJSON(@LinesJson) WITH (FeeSubHeadId INT '$.FeeSubHeadId', Amount DECIMAL(12,2) '$.Amount', DueDate DATE '$.DueDate', ForNewOnly BIT '$.ForNewOnly')
    WHERE FeeSubHeadId IS NOT NULL;
    IF EXISTS (SELECT 1 FROM @L WHERE Amount < 0) BEGIN SET @Result = N'Amounts cannot be negative.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM @L WHERE Amount > 10000000) BEGIN SET @Result = N'An amount is too large.'; RETURN 1; END
    DECLARE @Bad NVARCHAR(200) = (SELECT TOP 1 S.SubHeadName FROM @L L INNER JOIN Fees.FeeSubHead S ON S.FeeSubHeadId = L.FeeSubHeadId
                                  WHERE L.Amount IS NOT NULL AND L.DueDate IS NOT NULL AND (L.DueDate < @From OR L.DueDate > @To));
    IF @Bad IS NOT NULL BEGIN SET @Result = CONCAT(N'The due date of ', @Bad, N' is outside ', @YearName, N' (', FORMAT(@From, N'dd/MM/yyyy'), N' - ', FORMAT(@To, N'dd/MM/yyyy'), N').'); RETURN 1; END
    SET @Bad = (SELECT TOP 1 S.SubHeadName FROM @L L INNER JOIN Fees.FeeSubHead S ON S.FeeSubHeadId = L.FeeSubHeadId WHERE L.Amount IS NOT NULL AND L.DueDate IS NULL AND L.ForNewOnly = 0);
    IF @Bad IS NOT NULL BEGIN SET @Result = CONCAT(N'Enter the due date of ', @Bad, N' (only fees for new students can be due on admission).'); RETURN 1; END
    IF EXISTS (SELECT 1 FROM @L L WHERE NOT EXISTS (SELECT 1 FROM Fees.FeeSubHead S WHERE S.FeeSubHeadId = L.FeeSubHeadId)) BEGIN SET @Result = N'A sub-fee no longer exists. Reload the page.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM @L L INNER JOIN Fees.FeeSubHead S ON S.FeeSubHeadId = L.FeeSubHeadId INNER JOIN Fees.FeeHead H ON H.FeeHeadId = S.FeeHeadId WHERE H.IsFine = 1 AND L.Amount IS NOT NULL)
    BEGIN SET @Result = N'Fines are not part of the fee structure. Use Fine Management.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM @L L INNER JOIN Fees.FeeSubHead S ON S.FeeSubHeadId = L.FeeSubHeadId INNER JOIN Fees.FeeHead H ON H.FeeHeadId = S.FeeHeadId WHERE H.ServiceType IS NOT NULL AND L.Amount IS NOT NULL)
    BEGIN SET @Result = N'Hostel and transport fees are not part of the class fee structure. Set their rates in Hostel & Transport Fees.'; RETURN 1; END

    BEGIN TRAN;
    DELETE F FROM Fees.FeeStructure F INNER JOIN @L L ON L.FeeSubHeadId = F.FeeSubHeadId WHERE F.FinYearId = @FinYearId AND F.ClassId = @ClassId AND L.Amount IS NULL;
    UPDATE F SET F.Amount = L.Amount, F.DueDate = L.DueDate, F.ForNewOnly = L.ForNewOnly, F.ModifiedUserId = @CreatedUserId, F.ModifiedDateTime = GETDATE(), F.LoginId = @LoginId
    FROM Fees.FeeStructure F INNER JOIN @L L ON L.FeeSubHeadId = F.FeeSubHeadId
    WHERE F.FinYearId = @FinYearId AND F.ClassId = @ClassId AND L.Amount IS NOT NULL
      AND (F.Amount <> L.Amount OR ISNULL(F.DueDate, '19000101') <> ISNULL(L.DueDate, '19000101') OR F.ForNewOnly <> L.ForNewOnly);
    INSERT INTO Fees.FeeStructure (FinYearId, ClassId, FeeSubHeadId, Amount, DueDate, ForNewOnly, CreatedUserId, LoginId)
    SELECT @FinYearId, @ClassId, L.FeeSubHeadId, L.Amount, L.DueDate, L.ForNewOnly, @CreatedUserId, @LoginId
    FROM @L L WHERE L.Amount IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM Fees.FeeStructure F WHERE F.FinYearId = @FinYearId AND F.ClassId = @ClassId AND F.FeeSubHeadId = L.FeeSubHeadId);
    COMMIT;
    SET @Result = CONCAT(N'Fee structure of ', @ClassName, N' for ', @YearName, N' saved: ',
                         (SELECT COUNT(1) FROM Fees.FeeStructure WHERE FinYearId = @FinYearId AND ClassId = @ClassId), N' fee lines, ₹',
                         FORMAT((SELECT ISNULL(SUM(Amount), 0) FROM Fees.FeeStructure WHERE FinYearId = @FinYearId AND ClassId = @ClassId AND ForNewOnly = 0), N'N0', N'en-IN'), N' a year.',
                         CASE WHEN EXISTS (SELECT 1 FROM Fees.FeeDemand WHERE FinYearId = @FinYearId AND ClassId = @ClassId AND Status = N'Active')
                              THEN N' Demands already raised keep their old amounts.' ELSE N'' END);
    RETURN 0;
END
GO

IF OBJECT_ID(N'Fees.MergeFeeStructureCopy', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.MergeFeeStructureCopy AS SELECT 1'
GO
-- Copies another year's structure (one class or all) into a year, moving due dates by the gap between the years.
-- Lines the target already has are kept.
ALTER PROCEDURE [Fees].[MergeFeeStructureCopy]
(
      @FromFinYearId SMALLINT, @ToFinYearId SMALLINT, @ClassId INT = NULL
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @F1 DATE, @F2 DATE, @T2 DATE, @Closed BIT, @Shift INT;
    SELECT @F1 = FromDate FROM Fees.FinancialYear WHERE FinYearId = @FromFinYearId;
    SELECT @F2 = FromDate, @T2 = ToDate, @Closed = IsClosed FROM Fees.FinancialYear WHERE FinYearId = @ToFinYearId;
    IF @F1 IS NULL OR @F2 IS NULL OR @FromFinYearId = @ToFinYearId BEGIN SET @Result = N'Choose two different financial years.'; RETURN 1; END
    IF @Closed = 1 BEGIN SET @Result = N'The year to copy into is closed.'; RETURN 1; END
    SET @Shift = DATEDIFF(MONTH, @F1, @F2);
    INSERT INTO Fees.FeeStructure (FinYearId, ClassId, FeeSubHeadId, Amount, DueDate, ForNewOnly, CreatedUserId, LoginId)
    SELECT @ToFinYearId, F.ClassId, F.FeeSubHeadId, F.Amount,
           CASE WHEN F.DueDate IS NULL THEN NULL
                WHEN DATEADD(MONTH, @Shift, F.DueDate) > @T2 THEN @T2 ELSE DATEADD(MONTH, @Shift, F.DueDate) END,
           F.ForNewOnly, @CreatedUserId, @LoginId
    FROM Fees.FeeStructure F
    INNER JOIN Fees.FeeSubHead S ON S.FeeSubHeadId = F.FeeSubHeadId AND S.IsActive = 1
    WHERE F.FinYearId = @FromFinYearId AND (@ClassId IS NULL OR F.ClassId = @ClassId)
      AND NOT EXISTS (SELECT 1 FROM Fees.FeeStructure X WHERE X.FinYearId = @ToFinYearId AND X.ClassId = F.ClassId AND X.FeeSubHeadId = F.FeeSubHeadId);
    DECLARE @N INT = @@ROWCOUNT;
    SET @Result = CASE WHEN @N = 0 THEN N'Nothing to copy: the lines are already there.' ELSE CONCAT(@N, N' fee lines copied with due dates moved ', @Shift, N' months. Check the amounts.') END;
    RETURN 0;
END
GO

/*================================================================================================ cash counters */
IF OBJECT_ID(N'Fees.FetchCashCounter', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.FetchCashCounter AS SELECT 1'
GO
-- EXEC Fees.FetchCashCounter
ALTER PROCEDURE [Fees].[FetchCashCounter] ( @ActiveOnly BIT = 0 )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Today DATE = CAST(GETDATE() AS DATE);
    SELECT C.CounterId, C.CounterName, C.ReceiptPrefix, C.AllowCash, C.AllowUpi, C.AllowCard, C.AllowCheque, C.AllowDd, C.AllowBank, C.IsActive,
           CONCAT(C.CounterName, N' (', C.ReceiptPrefix, N')') AS CounterDisplayName,
           (SELECT CONCAT(N'[', STRING_AGG(CAST(U.UserId AS NVARCHAR(10)), N','), N']') FROM Fees.CounterUser U WHERE U.CounterId = C.CounterId) AS CashierUserIds,
           (SELECT STRING_AGG(ISNULL(HU.DisplayName, HU.UserName), N', ') FROM Fees.CounterUser U INNER JOIN HR.Users HU ON HU.UserId = U.UserId WHERE U.CounterId = C.CounterId) AS Cashiers,
           S.SessionId AS OpenSessionId, OU.DisplayName AS OpenBy, S.OpenedAt,
           (SELECT COUNT(1) FROM Fees.FeeReceipt R WHERE R.CounterId = C.CounterId AND R.Status = N'Active' AND CAST(R.ReceiptDate AS DATE) = @Today) AS ReceiptsToday,
           (SELECT ISNULL(SUM(R.TotalAmount), 0) FROM Fees.FeeReceipt R WHERE R.CounterId = C.CounterId AND R.Status = N'Active' AND CAST(R.ReceiptDate AS DATE) = @Today) AS CollectedToday,
           C.ModifiedDateTime
    FROM Fees.CashCounter C
    LEFT JOIN Fees.CounterSession S ON S.CounterId = C.CounterId AND S.Status = N'Open'
    LEFT JOIN HR.Users OU ON OU.UserId = S.UserId
    WHERE @ActiveOnly = 0 OR C.IsActive = 1
    ORDER BY C.CounterName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Fees.MergeCashCounter', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.MergeCashCounter AS SELECT 1'
GO
ALTER PROCEDURE [Fees].[MergeCashCounter]
(
      @EditId INT = 0, @CounterName NVARCHAR(60), @ReceiptPrefix NVARCHAR(8), @AllowCash BIT = 1, @AllowUpi BIT = 1, @AllowCard BIT = 1
    , @AllowCheque BIT = 1, @AllowDd BIT = 1, @AllowBank BIT = 1, @CashierUserIds NVARCHAR(MAX) = NULL, @IsActive BIT = 1
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @CounterName = LTRIM(RTRIM(ISNULL(@CounterName, N''))); SET @ReceiptPrefix = UPPER(LTRIM(RTRIM(ISNULL(@ReceiptPrefix, N''))));
    IF LEN(@CounterName) < 2 BEGIN SET @Result = N'Enter the counter name, e.g. Counter 1.'; RETURN 1; END
    IF @ReceiptPrefix = N'' OR @ReceiptPrefix LIKE N'%[^A-Z0-9]%' BEGIN SET @Result = N'Receipt prefix: 1-8 letters or digits, e.g. C1.'; RETURN 1; END
    IF CAST(ISNULL(@AllowCash, 0) AS INT) + CAST(ISNULL(@AllowUpi, 0) AS INT) + CAST(ISNULL(@AllowCard, 0) AS INT)
       + CAST(ISNULL(@AllowCheque, 0) AS INT) + CAST(ISNULL(@AllowDd, 0) AS INT) + CAST(ISNULL(@AllowBank, 0) AS INT) = 0
    BEGIN SET @Result = N'Allow at least one way to pay.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM Fees.CashCounter WHERE CounterName = @CounterName AND CounterId <> @EditId) BEGIN SET @Result = N'A counter with this name already exists.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM Fees.CashCounter WHERE ReceiptPrefix = @ReceiptPrefix AND CounterId <> @EditId) BEGIN SET @Result = N'Another counter uses this receipt prefix.'; RETURN 1; END
    IF @EditId <> 0 AND EXISTS (SELECT 1 FROM Fees.CashCounter WHERE CounterId = @EditId AND ReceiptPrefix <> @ReceiptPrefix)
       AND EXISTS (SELECT 1 FROM Fees.FeeReceipt WHERE CounterId = @EditId)
    BEGIN SET @Result = N'Receipts were issued with this prefix, so it cannot change.'; RETURN 1; END
    IF @EditId <> 0 AND ISNULL(@IsActive, 1) = 0 AND EXISTS (SELECT 1 FROM Fees.CounterSession WHERE CounterId = @EditId AND Status = N'Open')
    BEGIN SET @Result = N'The counter is open. Close its day first.'; RETURN 1; END
    DECLARE @U TABLE (UserId SMALLINT PRIMARY KEY);
    IF ISJSON(@CashierUserIds) = 1 INSERT INTO @U SELECT DISTINCT TRY_CAST(value AS SMALLINT) FROM OPENJSON(@CashierUserIds) WHERE TRY_CAST(value AS SMALLINT) IS NOT NULL;
    IF EXISTS (SELECT 1 FROM @U X WHERE NOT EXISTS (SELECT 1 FROM HR.Users U WHERE U.UserId = X.UserId AND U.IsActive = 1 AND U.StudentId IS NULL))
    BEGIN SET @Result = N'A chosen cashier login is not active.'; RETURN 1; END
    BEGIN TRAN;
    IF @EditId = 0
    BEGIN
        INSERT INTO Fees.CashCounter (CounterName, ReceiptPrefix, AllowCash, AllowUpi, AllowCard, AllowCheque, AllowDd, AllowBank, IsActive, CreatedUserId, LoginId)
        VALUES (@CounterName, @ReceiptPrefix, ISNULL(@AllowCash, 0), ISNULL(@AllowUpi, 0), ISNULL(@AllowCard, 0), ISNULL(@AllowCheque, 0), ISNULL(@AllowDd, 0), ISNULL(@AllowBank, 0),
                ISNULL(@IsActive, 1), @CreatedUserId, @LoginId);
        SET @EditId = SCOPE_IDENTITY();
        SET @Result = CONCAT(@CounterName, N' added. Its receipts are numbered ', @ReceiptPrefix, N'/year/000001 onwards.');
    END
    ELSE
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM Fees.CashCounter WHERE CounterId = @EditId) BEGIN ROLLBACK; SET @Result = N'Counter not found.'; RETURN 1; END
        UPDATE Fees.CashCounter SET CounterName = @CounterName, ReceiptPrefix = @ReceiptPrefix, AllowCash = ISNULL(@AllowCash, 0), AllowUpi = ISNULL(@AllowUpi, 0),
               AllowCard = ISNULL(@AllowCard, 0), AllowCheque = ISNULL(@AllowCheque, 0), AllowDd = ISNULL(@AllowDd, 0), AllowBank = ISNULL(@AllowBank, 0),
               IsActive = ISNULL(@IsActive, 1), ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE CounterId = @EditId;
        SET @Result = CONCAT(@CounterName, N' updated.');
    END
    DELETE FROM Fees.CounterUser WHERE CounterId = @EditId AND UserId NOT IN (SELECT UserId FROM @U);
    INSERT INTO Fees.CounterUser (CounterId, UserId) SELECT @EditId, UserId FROM @U X WHERE NOT EXISTS (SELECT 1 FROM Fees.CounterUser C WHERE C.CounterId = @EditId AND C.UserId = X.UserId);
    COMMIT;
    RETURN 0;
END
GO

IF OBJECT_ID(N'Fees.FetchFeeUsers', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.FetchFeeUsers AS SELECT 1'
GO
-- Staff logins that can be cashiers (active, not student logins).
ALTER PROCEDURE [Fees].[FetchFeeUsers]
AS
BEGIN
    SET NOCOUNT ON;
    SELECT U.UserId, CONCAT(ISNULL(U.DisplayName, U.UserName), N' (', U.UserName, N' · ', R.RoleName, N')') AS UserDisplayName
    FROM HR.Users U INNER JOIN HR.RoleMaster R ON R.RoleId = U.RoleId
    WHERE U.IsActive = 1 AND U.StudentId IS NULL
    ORDER BY ISNULL(U.DisplayName, U.UserName);
    SET NOCOUNT OFF;
END
GO

/*=============================================================================================== fee demands */
IF OBJECT_ID(N'Fees.FetchDemandPreview', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.FetchDemandPreview AS SELECT 1'
GO
-- What generating would do, per class: students, lines to create, lines already there, amount.
-- EXEC Fees.FetchDemandPreview @FinYearId = 1, @ClassIdsJson = N'[1,2]'
ALTER PROCEDURE [Fees].[FetchDemandPreview] ( @FinYearId SMALLINT, @ClassIdsJson NVARCHAR(MAX) )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @From DATE, @To DATE;
    SELECT @From = FromDate, @To = ToDate FROM Fees.FinancialYear WHERE FinYearId = @FinYearId;
    DECLARE @C TABLE (ClassId INT PRIMARY KEY);
    IF ISJSON(@ClassIdsJson) = 1 INSERT INTO @C SELECT DISTINCT TRY_CAST(value AS INT) FROM OPENJSON(@ClassIdsJson) WHERE TRY_CAST(value AS INT) IS NOT NULL;
    ;WITH Stu AS (
        SELECT E.StudentId, CS.ClassId, E.ClassSectionAllotmentId, ST.AdmissionDate
        FROM SchoolAcad.StudentClassEnrollment E
        INNER JOIN SchoolAcad.ClassSectionAllotment CS ON CS.ClassSectionAllotmentId = E.ClassSectionAllotmentId
        INNER JOIN SchoolAcad.StudAdmnInfo ST ON ST.StudentId = E.StudentId AND ST.StudentStatus = N'Active'
        WHERE E.IsCurrent = 1 AND CS.ClassId IN (SELECT ClassId FROM @C)
    ), Want AS (
        SELECT S.StudentId, S.ClassId, F.FeeSubHeadId, F.Amount,
               CAST(CASE WHEN EXISTS (SELECT 1 FROM Fees.FeeDemand D WHERE D.StudentId = S.StudentId AND D.FinYearId = @FinYearId AND D.FeeSubHeadId = F.FeeSubHeadId AND D.Status = N'Active') THEN 1 ELSE 0 END AS BIT) AS Done
        FROM Stu S INNER JOIN Fees.FeeStructure F ON F.FinYearId = @FinYearId AND F.ClassId = S.ClassId
        WHERE F.ForNewOnly = 0 OR S.AdmissionDate BETWEEN @From AND @To
    )
    SELECT C.ClassId, CM.ClassName, CM.DisplayOrder,
           (SELECT COUNT(DISTINCT StudentId) FROM Stu WHERE ClassId = C.ClassId) AS Students,
           (SELECT COUNT(1) FROM Fees.FeeStructure F WHERE F.FinYearId = @FinYearId AND F.ClassId = C.ClassId) AS StructureLines,
           (SELECT COUNT(1) FROM Want W WHERE W.ClassId = C.ClassId AND W.Done = 0) AS ToCreate,
           (SELECT COUNT(1) FROM Want W WHERE W.ClassId = C.ClassId AND W.Done = 1) AS Existing,
           (SELECT COUNT(DISTINCT StudentId) FROM Want W WHERE W.ClassId = C.ClassId AND W.Done = 0) AS StudentsToGet,
           (SELECT ISNULL(SUM(Amount), 0) FROM Want W WHERE W.ClassId = C.ClassId AND W.Done = 0) AS AmountToRaise
    FROM @C C INNER JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = C.ClassId
    ORDER BY CM.DisplayOrder, CM.ClassName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Fees.MergeGenerateDemand', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.MergeGenerateDemand AS SELECT 1'
GO
-- Raises the missing demand lines for the current students of the classes. Safe to run again: only adds what is missing.
-- A "new students only" fee goes to students admitted in the year; a fee due on admission falls due on the admission date.
ALTER PROCEDURE [Fees].[MergeGenerateDemand]
(
      @FinYearId SMALLINT, @ClassIdsJson NVARCHAR(MAX)
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @From DATE, @To DATE, @Closed BIT, @YearName NVARCHAR(20);
    SELECT @From = FromDate, @To = ToDate, @Closed = IsClosed, @YearName = YearName FROM Fees.FinancialYear WHERE FinYearId = @FinYearId;
    IF @From IS NULL BEGIN SET @Result = N'Choose the financial year.'; RETURN 1; END
    IF @Closed = 1 BEGIN SET @Result = CONCAT(@YearName, N' is closed.'); RETURN 1; END
    DECLARE @C TABLE (ClassId INT PRIMARY KEY);
    IF ISJSON(@ClassIdsJson) = 1 INSERT INTO @C SELECT DISTINCT TRY_CAST(value AS INT) FROM OPENJSON(@ClassIdsJson) WHERE TRY_CAST(value AS INT) IS NOT NULL;
    IF NOT EXISTS (SELECT 1 FROM @C) BEGIN SET @Result = N'Choose at least one class.'; RETURN 1; END
    DECLARE @NoStructure NVARCHAR(200) = (SELECT TOP 1 CM.ClassName FROM @C C INNER JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = C.ClassId
                                          WHERE NOT EXISTS (SELECT 1 FROM Fees.FeeStructure F WHERE F.FinYearId = @FinYearId AND F.ClassId = C.ClassId));
    IF @NoStructure IS NOT NULL BEGIN SET @Result = CONCAT(@NoStructure, N' has no fee structure for ', @YearName, N'. Set it in Fee Structure first.'); RETURN 1; END

    SET XACT_ABORT ON;
    BEGIN TRAN;
    DECLARE @Rc INT; EXEC @Rc = sp_getapplock @Resource = N'fees-demand', @LockMode = N'Exclusive', @LockTimeout = 30000;
    INSERT INTO Fees.FeeDemand (StudentId, FinYearId, FeeSubHeadId, ClassId, ClassSectionAllotmentId, DueDate, Amount, Source, CreatedUserId, LoginId)
    SELECT E.StudentId, @FinYearId, F.FeeSubHeadId, CS.ClassId, E.ClassSectionAllotmentId,
           CASE WHEN F.DueDate IS NOT NULL THEN F.DueDate WHEN ST.AdmissionDate BETWEEN @From AND @To THEN ST.AdmissionDate ELSE @From END,
           F.Amount, N'Generated', @CreatedUserId, @LoginId
    FROM SchoolAcad.StudentClassEnrollment E
    INNER JOIN SchoolAcad.ClassSectionAllotment CS ON CS.ClassSectionAllotmentId = E.ClassSectionAllotmentId
    INNER JOIN SchoolAcad.StudAdmnInfo ST ON ST.StudentId = E.StudentId AND ST.StudentStatus = N'Active'
    INNER JOIN Fees.FeeStructure F ON F.FinYearId = @FinYearId AND F.ClassId = CS.ClassId
    WHERE E.IsCurrent = 1 AND CS.ClassId IN (SELECT ClassId FROM @C)
      AND (F.ForNewOnly = 0 OR ST.AdmissionDate BETWEEN @From AND @To)
      AND NOT EXISTS (SELECT 1 FROM Fees.FeeDemand D WHERE D.StudentId = E.StudentId AND D.FinYearId = @FinYearId AND D.FeeSubHeadId = F.FeeSubHeadId AND D.Status = N'Active');
    DECLARE @N INT = @@ROWCOUNT;
    COMMIT;
    SET @Result = CASE WHEN @N = 0 THEN N'Nothing new to raise: every student already has these fees.'
                       ELSE CONCAT(@N, N' fee lines raised for ', @YearName, N'.') END;
    RETURN 0;
END
GO

IF OBJECT_ID(N'Fees.FetchFeeStudentSearch', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.FetchFeeStudentSearch AS SELECT 1'
GO
-- Students by name, admission number, class or a receipt number, with what they owe now.
ALTER PROCEDURE [Fees].[FetchFeeStudentSearch] ( @Q NVARCHAR(100) )
AS
BEGIN
    SET NOCOUNT ON;
    SET @Q = LTRIM(RTRIM(ISNULL(@Q, N'')));
    DECLARE @Today DATE = CAST(GETDATE() AS DATE);
    SELECT TOP 20 S.StudentId, CONCAT_WS(N' ', S.FirstName, S.MiddleName, S.LastName) AS StudentName, S.AdmissionNo, S.Gender, S.PhotoPath, S.StudentStatus,
           E.RollNo, CONCAT(CM.ClassName, N' - ', SM.SectionName) AS ClassSectionName, S.FatherName, S.FatherMobileNo,
           ISNULL(B.Due, 0) AS TotalDue, ISNULL(B.Overdue, 0) AS Overdue
    FROM SchoolAcad.StudAdmnInfo S
    OUTER APPLY (SELECT TOP 1 X.ClassSectionAllotmentId, X.RollNo FROM SchoolAcad.StudentClassEnrollment X WHERE X.StudentId = S.StudentId ORDER BY X.IsCurrent DESC, X.AcadYearId DESC) E
    LEFT JOIN SchoolAcad.ClassSectionAllotment CS ON CS.ClassSectionAllotmentId = E.ClassSectionAllotmentId
    LEFT JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = CS.ClassId
    LEFT JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CS.SectionId
    OUTER APPLY (SELECT SUM(Balance) AS Due, SUM(CASE WHEN DueDate < @Today THEN Balance ELSE 0 END) AS Overdue FROM Fees.fnDemandBalance() D WHERE D.StudentId = S.StudentId AND D.Balance > 0) B
    WHERE LEN(@Q) >= 2 AND (CHARINDEX(@Q, CONCAT_WS(N' ', S.FirstName, S.MiddleName, S.LastName)) > 0 OR CHARINDEX(@Q, S.AdmissionNo) > 0
           OR CHARINDEX(@Q, CONCAT(CM.ClassName, N' - ', SM.SectionName)) > 0
           OR EXISTS (SELECT 1 FROM Fees.FeeReceipt R WHERE R.StudentId = S.StudentId AND R.ReceiptNo = @Q))
    ORDER BY CASE WHEN S.StudentStatus = N'Active' THEN 0 ELSE 1 END, S.FirstName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Fees.FetchStudentDues', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.FetchStudentDues AS SELECT 1'
GO
-- Every active demand line of a student (all years), oldest due first, with paid and balance.
ALTER PROCEDURE [Fees].[FetchStudentDues] ( @StudentId INT, @OpenOnly BIT = 0 )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Today DATE = CAST(GETDATE() AS DATE);
    SELECT B.DemandId, B.FinYearId, Y.YearName, Y.IsClosed, H.FeeHeadId, H.HeadName, H.HeadCode, H.Color, S.FeeSubHeadId, S.SubHeadName,
           B.DueDate, B.Amount, B.ConcessionAmount, B.WaivedAmount, B.Paid, B.Balance, D.WaiveReason, D.Source, D.FineReason,
           CASE WHEN B.Balance > 0 AND B.DueDate < @Today THEN DATEDIFF(DAY, B.DueDate, @Today) ELSE 0 END AS DaysOverdue,
           CM.ClassName
    FROM Fees.fnDemandBalance() B
    INNER JOIN Fees.FeeDemand D ON D.DemandId = B.DemandId
    INNER JOIN Fees.FinancialYear Y ON Y.FinYearId = B.FinYearId
    INNER JOIN Fees.FeeSubHead S ON S.FeeSubHeadId = B.FeeSubHeadId
    INNER JOIN Fees.FeeHead H ON H.FeeHeadId = S.FeeHeadId
    LEFT JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = B.ClassId
    WHERE B.StudentId = @StudentId AND (@OpenOnly = 0 OR B.Balance > 0)
    ORDER BY B.DueDate, H.DisplayOrder, S.DisplayOrder;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Fees.MergeFeeDemandWaive', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.MergeFeeDemandWaive AS SELECT 1'
GO
-- Waives part or all of what is still due on a line (with a reason). 0 removes an earlier waiver.
ALTER PROCEDURE [Fees].[MergeFeeDemandWaive]
(
      @DemandId INT, @WaivedAmount DECIMAL(12,2), @Reason NVARCHAR(300)
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @Reason = LTRIM(RTRIM(ISNULL(@Reason, N''))); SET @WaivedAmount = ISNULL(@WaivedAmount, 0);
    DECLARE @Amount DECIMAL(12,2), @Conc DECIMAL(12,2), @Paid DECIMAL(12,2), @Closed BIT;
    SELECT @Amount = B.Amount, @Conc = B.ConcessionAmount, @Paid = B.Paid, @Closed = Y.IsClosed
    FROM Fees.fnDemandBalance() B INNER JOIN Fees.FinancialYear Y ON Y.FinYearId = B.FinYearId WHERE B.DemandId = @DemandId;
    IF @Amount IS NULL BEGIN SET @Result = N'Fee line not found.'; RETURN 1; END
    IF @Closed = 1 BEGIN SET @Result = N'That financial year is closed.'; RETURN 1; END
    IF @WaivedAmount < 0 BEGIN SET @Result = N'The waiver cannot be negative.'; RETURN 1; END
    IF @WaivedAmount > @Amount - @Conc - @Paid BEGIN SET @Result = CONCAT(N'At most ₹', FORMAT(@Amount - @Conc - @Paid, N'N2', N'en-IN'), N' can be waived (the rest is paid).'); RETURN 1; END
    IF @WaivedAmount > 0 AND LEN(@Reason) < 5 BEGIN SET @Result = N'Give the reason for the waiver (at least 5 characters).'; RETURN 1; END
    UPDATE Fees.FeeDemand SET WaivedAmount = @WaivedAmount, WaiveReason = CASE WHEN @WaivedAmount = 0 THEN NULL ELSE @Reason END,
           ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
    WHERE DemandId = @DemandId;
    SET @Result = CASE WHEN @WaivedAmount = 0 THEN N'Waiver removed.' ELSE CONCAT(N'₹', FORMAT(@WaivedAmount, N'N2', N'en-IN'), N' waived.') END;
    RETURN 0;
END
GO

IF OBJECT_ID(N'Fees.MergeFeeDemandAdd', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.MergeFeeDemandAdd AS SELECT 1'
GO
-- Adds one fee to one student by hand (a one-off fee, or a fee for a student who joined after the demand was raised).
ALTER PROCEDURE [Fees].[MergeFeeDemandAdd]
(
      @StudentId INT, @FinYearId SMALLINT, @FeeSubHeadId INT, @Amount DECIMAL(12,2), @DueDate DATE
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @From DATE, @To DATE, @Closed BIT, @ClassId INT, @Csa INT;
    SELECT @From = FromDate, @To = ToDate, @Closed = IsClosed FROM Fees.FinancialYear WHERE FinYearId = @FinYearId;
    SELECT TOP 1 @Csa = E.ClassSectionAllotmentId, @ClassId = CS.ClassId FROM SchoolAcad.StudentClassEnrollment E
    INNER JOIN SchoolAcad.ClassSectionAllotment CS ON CS.ClassSectionAllotmentId = E.ClassSectionAllotmentId WHERE E.StudentId = @StudentId ORDER BY E.IsCurrent DESC, E.AcadYearId DESC;
    IF @From IS NULL BEGIN SET @Result = N'Choose the financial year.'; RETURN 1; END
    IF @Closed = 1 BEGIN SET @Result = N'That financial year is closed.'; RETURN 1; END
    IF @ClassId IS NULL BEGIN SET @Result = N'The student has no class.'; RETURN 1; END
    IF NOT EXISTS (SELECT 1 FROM Fees.FeeSubHead WHERE FeeSubHeadId = @FeeSubHeadId AND IsActive = 1) BEGIN SET @Result = N'Choose the fee.'; RETURN 1; END
    IF ISNULL(@Amount, 0) <= 0 BEGIN SET @Result = N'Enter the amount.'; RETURN 1; END
    IF @DueDate IS NULL OR @DueDate < @From OR @DueDate > @To BEGIN SET @Result = N'The due date must be inside the financial year.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM Fees.FeeSubHead S INNER JOIN Fees.FeeHead H ON H.FeeHeadId = S.FeeHeadId WHERE S.FeeSubHeadId = @FeeSubHeadId AND H.IsFine = 1)
    BEGIN SET @Result = N'Fines are added in Fine Management.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM Fees.FeeDemand WHERE StudentId = @StudentId AND FinYearId = @FinYearId AND FeeSubHeadId = @FeeSubHeadId AND Status = N'Active' AND Source IN (N'Generated', N'Manual'))
    BEGIN SET @Result = N'The student already has this fee for the year.'; RETURN 1; END
    INSERT INTO Fees.FeeDemand (StudentId, FinYearId, FeeSubHeadId, ClassId, ClassSectionAllotmentId, DueDate, Amount, Source, CreatedUserId, LoginId)
    VALUES (@StudentId, @FinYearId, @FeeSubHeadId, @ClassId, @Csa, @DueDate, @Amount, N'Manual', @CreatedUserId, @LoginId);
    SET @Result = N'Fee added to the student.';
    RETURN 0;
END
GO

/*============================================================================================ counter sessions */
IF OBJECT_ID(N'Fees.FetchMyCounter', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.FetchMyCounter AS SELECT 1'
GO
-- The signed-in user's open session (if any) and the counters they may open.
ALTER PROCEDURE [Fees].[FetchMyCounter] ( @UserId SMALLINT, @AnyCounter BIT = 0 )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT C.CounterId, C.CounterName, C.ReceiptPrefix, C.AllowCash, C.AllowUpi, C.AllowCard, C.AllowCheque, C.AllowDd, C.AllowBank,
           S.SessionId, S.UserId AS SessionUserId, S.OpenedAt, S.OpeningFloat, OU.DisplayName AS OpenBy,
           CAST(CASE WHEN S.UserId = @UserId THEN 1 ELSE 0 END AS BIT) AS IsMine,
           CAST(CASE WHEN EXISTS (SELECT 1 FROM Fees.CounterUser U WHERE U.CounterId = C.CounterId AND U.UserId = @UserId) THEN 1 ELSE 0 END AS BIT) AS Assigned
    FROM Fees.CashCounter C
    LEFT JOIN Fees.CounterSession S ON S.CounterId = C.CounterId AND S.Status = N'Open'
    LEFT JOIN HR.Users OU ON OU.UserId = S.UserId
    WHERE C.IsActive = 1 AND (@AnyCounter = 1 OR S.UserId = @UserId OR EXISTS (SELECT 1 FROM Fees.CounterUser U WHERE U.CounterId = C.CounterId AND U.UserId = @UserId))
    ORDER BY CASE WHEN S.UserId = @UserId THEN 0 ELSE 1 END, C.CounterName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Fees.MergeCounterOpen', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.MergeCounterOpen AS SELECT 1'
GO
ALTER PROCEDURE [Fees].[MergeCounterOpen]
(
      @CounterId SMALLINT, @OpeningFloat DECIMAL(12,2) = 0, @AnyCounter BIT = 0
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @SessionId INT = NULL OUTPUT, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Name NVARCHAR(60), @Active BIT, @OpenBy NVARCHAR(200), @Mine NVARCHAR(60);
    SELECT @Name = CounterName, @Active = IsActive FROM Fees.CashCounter WHERE CounterId = @CounterId;
    IF @Name IS NULL OR @Active = 0 BEGIN SET @Result = N'Choose an active counter.'; RETURN 1; END
    IF ISNULL(@AnyCounter, 0) = 0 AND NOT EXISTS (SELECT 1 FROM Fees.CounterUser WHERE CounterId = @CounterId AND UserId = @CreatedUserId)
    BEGIN SET @Result = CONCAT(N'You are not a cashier of ', @Name, N'. Ask the accountant to add you in Cash Counters.'); RETURN 1; END
    IF ISNULL(@OpeningFloat, 0) < 0 BEGIN SET @Result = N'The opening cash cannot be negative.'; RETURN 1; END
    IF NOT EXISTS (SELECT 1 FROM Fees.fnYearOf(CAST(GETDATE() AS DATE)) WHERE IsClosed = 0) BEGIN SET @Result = N'No open financial year covers today. Add it in Financial Year.'; RETURN 1; END
    SELECT @Mine = C.CounterName FROM Fees.CounterSession S INNER JOIN Fees.CashCounter C ON C.CounterId = S.CounterId WHERE S.UserId = @CreatedUserId AND S.Status = N'Open';
    IF @Mine IS NOT NULL BEGIN SET @Result = CONCAT(N'You already have ', @Mine, N' open. Close it first.'); RETURN 1; END
    SELECT @OpenBy = ISNULL(U.DisplayName, U.UserName) FROM Fees.CounterSession S INNER JOIN HR.Users U ON U.UserId = S.UserId WHERE S.CounterId = @CounterId AND S.Status = N'Open';
    IF @OpenBy IS NOT NULL BEGIN SET @Result = CONCAT(@Name, N' is already open by ', @OpenBy, N'.'); RETURN 1; END
    BEGIN TRY
        INSERT INTO Fees.CounterSession (CounterId, UserId, OpeningFloat) VALUES (@CounterId, @CreatedUserId, ISNULL(@OpeningFloat, 0));
        SET @SessionId = SCOPE_IDENTITY();
    END TRY
    BEGIN CATCH SET @Result = N'The counter was opened at the same moment by someone else. Reload.'; RETURN 1; END CATCH
    SET @Result = CONCAT(@Name, N' is open. You can collect fees now.');
    RETURN 0;
END
GO

IF OBJECT_ID(N'Fees.FetchSessionTotals', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.FetchSessionTotals AS SELECT 1'
GO
-- What a session took, by payment mode (cash includes the opening float), for the day close.
ALTER PROCEDURE [Fees].[FetchSessionTotals] ( @SessionId INT )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Float DECIMAL(12,2) = (SELECT OpeningFloat FROM Fees.CounterSession WHERE SessionId = @SessionId);
    SELECT M.PayMode,
           ISNULL((SELECT SUM(P.Amount) FROM Fees.FeeReceiptPayment P INNER JOIN Fees.FeeReceipt R ON R.ReceiptId = P.ReceiptId AND R.Status = N'Active'
                   WHERE R.SessionId = @SessionId AND P.PayMode = M.PayMode), 0) + CASE WHEN M.PayMode = N'Cash' THEN ISNULL(@Float, 0) ELSE 0 END AS Expected,
           (SELECT COUNT(1) FROM Fees.FeeReceiptPayment P INNER JOIN Fees.FeeReceipt R ON R.ReceiptId = P.ReceiptId AND R.Status = N'Active'
             WHERE R.SessionId = @SessionId AND P.PayMode = M.PayMode) AS Payments,
           M.Ord
    FROM (VALUES (N'Cash', 1), (N'UPI', 2), (N'Card', 3), (N'Cheque', 4), (N'DD', 5), (N'Bank transfer', 6)) M(PayMode, Ord)
    ORDER BY M.Ord;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Fees.FetchCounterSessions', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.FetchCounterSessions AS SELECT 1'
GO
ALTER PROCEDURE [Fees].[FetchCounterSessions] ( @FromDate DATE, @ToDate DATE, @CounterId SMALLINT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT S.SessionId, S.CounterId, C.CounterName, C.ReceiptPrefix, S.UserId, ISNULL(U.DisplayName, U.UserName) AS CashierName, S.OpenedAt, S.OpeningFloat, S.Status,
           S.ClosedAt, ISNULL(CU.DisplayName, CU.UserName) AS ClosedByName, S.ExpectedTotal, S.CountedTotal, S.Difference, S.CloseRemarks, S.CountedJson, S.DenominationsJson,
           (SELECT COUNT(1) FROM Fees.FeeReceipt R WHERE R.SessionId = S.SessionId AND R.Status = N'Active') AS Receipts,
           (SELECT COUNT(1) FROM Fees.FeeReceipt R WHERE R.SessionId = S.SessionId AND R.Status = N'Cancelled') AS Cancelled,
           (SELECT ISNULL(SUM(R.TotalAmount), 0) FROM Fees.FeeReceipt R WHERE R.SessionId = S.SessionId AND R.Status = N'Active') AS Collected
    FROM Fees.CounterSession S
    INNER JOIN Fees.CashCounter C ON C.CounterId = S.CounterId
    INNER JOIN HR.Users U ON U.UserId = S.UserId
    LEFT JOIN HR.Users CU ON CU.UserId = S.ClosedUserId
    WHERE (S.Status = N'Open' OR CAST(S.OpenedAt AS DATE) BETWEEN @FromDate AND @ToDate) AND (@CounterId IS NULL OR S.CounterId = @CounterId)
    ORDER BY CASE WHEN S.Status = N'Open' THEN 0 ELSE 1 END, S.OpenedAt DESC;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Fees.MergeCounterClose', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.MergeCounterClose AS SELECT 1'
GO
-- Closes a session with the amounts counted per mode: @CountedJson = {"Cash":184300,"UPI":241600,...}.
-- Any difference needs a remark. Only the cashier who opened it, or a user allowed to close any counter.
ALTER PROCEDURE [Fees].[MergeCounterClose]
(
      @SessionId INT, @CountedJson NVARCHAR(MAX), @DenominationsJson NVARCHAR(MAX) = NULL, @Remarks NVARCHAR(300) = NULL, @AnyCounter BIT = 0
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @Remarks = NULLIF(LTRIM(RTRIM(@Remarks)), N'');
    DECLARE @Owner SMALLINT, @Status NVARCHAR(10), @Name NVARCHAR(60);
    SELECT @Owner = S.UserId, @Status = S.Status, @Name = C.CounterName FROM Fees.CounterSession S INNER JOIN Fees.CashCounter C ON C.CounterId = S.CounterId WHERE S.SessionId = @SessionId;
    IF @Status IS NULL BEGIN SET @Result = N'Session not found.'; RETURN 1; END
    IF @Status <> N'Open' BEGIN SET @Result = N'This day is already closed.'; RETURN 1; END
    IF @Owner <> @CreatedUserId AND ISNULL(@AnyCounter, 0) = 0 BEGIN SET @Result = N'Only the cashier who opened the counter can close it.'; RETURN 1; END
    IF ISJSON(@CountedJson) <> 1 BEGIN SET @Result = N'Enter the amounts counted.'; RETURN 1; END
    DECLARE @E TABLE (PayMode NVARCHAR(20), Expected DECIMAL(12,2), Payments INT, Ord INT);
    INSERT INTO @E EXEC Fees.FetchSessionTotals @SessionId = @SessionId;
    DECLARE @Counted TABLE (PayMode NVARCHAR(20) PRIMARY KEY, Amount DECIMAL(12,2));
    INSERT INTO @Counted SELECT [key], TRY_CAST([value] AS DECIMAL(12,2)) FROM OPENJSON(@CountedJson) WHERE [key] IN (N'Cash', N'UPI', N'Card', N'Cheque', N'DD', N'Bank transfer');
    IF EXISTS (SELECT 1 FROM @Counted WHERE Amount IS NULL OR Amount < 0) BEGIN SET @Result = N'Counted amounts must be numbers, zero or more.'; RETURN 1; END
    DECLARE @Exp DECIMAL(12,2) = (SELECT SUM(Expected) FROM @E);
    DECLARE @Cnt DECIMAL(12,2) = (SELECT ISNULL(SUM(ISNULL(C.Amount, E.Expected)), 0) FROM @E E LEFT JOIN @Counted C ON C.PayMode = E.PayMode);
    IF @Exp <> @Cnt AND (@Remarks IS NULL OR LEN(@Remarks) < 5)
    BEGIN SET @Result = CONCAT(N'The count differs by ₹', FORMAT(@Cnt - @Exp, N'N2', N'en-IN'), N'. Write a remark (at least 5 characters) to close.'); RETURN 1; END
    UPDATE Fees.CounterSession SET Status = N'Closed', ClosedAt = GETDATE(), ClosedUserId = @CreatedUserId, CountedJson = @CountedJson,
           DenominationsJson = CASE WHEN ISJSON(@DenominationsJson) = 1 THEN @DenominationsJson END,
           ExpectedTotal = @Exp, CountedTotal = @Cnt, Difference = @Cnt - @Exp, CloseRemarks = @Remarks
    WHERE SessionId = @SessionId AND Status = N'Open';
    SET @Result = CONCAT(@Name, N' closed. Collected ₹', FORMAT(@Exp, N'N2', N'en-IN'), CASE WHEN @Exp <> @Cnt THEN CONCAT(N'; difference ₹', FORMAT(@Cnt - @Exp, N'N2', N'en-IN')) ELSE N', count matches' END, N'.');
    RETURN 0;
END
GO

/*================================================================================================== collection */
IF OBJECT_ID(N'Fees.MergeFeeReceipt', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.MergeFeeReceipt AS SELECT 1'
GO
-- Takes a payment at the signed-in user's open counter.
--   @AllocJson    = [{"DemandId":12,"Amount":16450}, ...]   what is paid on which line
--   @PaymentsJson = [{"PayMode":"Cash","Amount":8050},{"PayMode":"UPI","Amount":10000,"Reference":"6348..."}]
ALTER PROCEDURE [Fees].[MergeFeeReceipt]
(
      @StudentId INT, @AllocJson NVARCHAR(MAX), @PaymentsJson NVARCHAR(MAX), @Remarks NVARCHAR(300) = NULL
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
    IF ISJSON(@AllocJson) <> 1 OR ISJSON(@PaymentsJson) <> 1 BEGIN SET @Result = N'Choose what is being paid.'; RETURN 1; END

    DECLARE @A TABLE (DemandId INT PRIMARY KEY, Amount DECIMAL(12,2));
    INSERT INTO @A SELECT DemandId, SUM(Amount) FROM OPENJSON(@AllocJson) WITH (DemandId INT '$.DemandId', Amount DECIMAL(12,2) '$.Amount')
    WHERE DemandId IS NOT NULL AND Amount IS NOT NULL GROUP BY DemandId;
    DELETE FROM @A WHERE Amount = 0;
    IF NOT EXISTS (SELECT 1 FROM @A) BEGIN SET @Result = N'Choose at least one fee to pay.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM @A WHERE Amount < 0) BEGIN SET @Result = N'Amounts cannot be negative.'; RETURN 1; END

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
    DECLARE @Total DECIMAL(12,2) = (SELECT SUM(Amount) FROM @A);
    IF (SELECT SUM(Amount) FROM @P) <> @Total
    BEGIN SET @Result = CONCAT(N'The payments (₹', FORMAT((SELECT SUM(Amount) FROM @P), N'N2', N'en-IN'), N') must equal the fees paid (₹', FORMAT(@Total, N'N2', N'en-IN'), N').'); RETURN 1; END

    SET XACT_ABORT ON;
    BEGIN TRAN;
    DECLARE @Rc INT; EXEC @Rc = sp_getapplock @Resource = N'fees-receipt', @LockMode = N'Exclusive', @LockTimeout = 15000;
    -- the lines, checked again inside the lock
    IF EXISTS (SELECT 1 FROM @A A LEFT JOIN Fees.FeeDemand D WITH (UPDLOCK) ON D.DemandId = A.DemandId AND D.StudentId = @StudentId AND D.Status = N'Active' WHERE D.DemandId IS NULL)
    BEGIN ROLLBACK; SET @Result = N'A fee line is not this student''s, or was removed. Reload.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM @A A INNER JOIN Fees.FeeDemand D ON D.DemandId = A.DemandId INNER JOIN Fees.FinancialYear Y ON Y.FinYearId = D.FinYearId WHERE Y.IsClosed = 1)
    BEGIN ROLLBACK; SET @Result = N'A fee line belongs to a closed financial year.'; RETURN 1; END
    DECLARE @Over NVARCHAR(200) = (SELECT TOP 1 CONCAT(S.SubHeadName, N' (balance ₹', FORMAT(B.Balance, N'N2', N'en-IN'), N')')
                                   FROM @A A INNER JOIN Fees.fnDemandBalance() B ON B.DemandId = A.DemandId INNER JOIN Fees.FeeSubHead S ON S.FeeSubHeadId = B.FeeSubHeadId
                                   WHERE A.Amount > B.Balance);
    IF @Over IS NOT NULL BEGIN ROLLBACK; SET @Result = CONCAT(N'More than the balance is being paid on ', @Over, N'.'); RETURN 1; END
    IF NOT EXISTS (SELECT 1 FROM Fees.CounterSession WITH (UPDLOCK) WHERE SessionId = @SessionId AND Status = N'Open')
    BEGIN ROLLBACK; SET @Result = N'Your counter was closed. Open it again.'; RETURN 1; END

    DECLARE @Seq INT = 1 + ISNULL((SELECT MAX(SeqNo) FROM Fees.FeeReceipt WHERE CounterId = @CounterId AND FinYearId = @FinYearId), 0);
    SET @ReceiptNo = CONCAT(@Prefix, N'/', @YearName, N'/', RIGHT(CONCAT(N'000000', @Seq), CASE WHEN @Seq > 999999 THEN LEN(@Seq) ELSE 6 END));
    INSERT INTO Fees.FeeReceipt (ReceiptNo, SeqNo, FinYearId, CounterId, SessionId, StudentId, StudentName, ClassSectionName, AdmissionNo, TotalAmount, Remarks, CreatedUserId, LoginId)
    SELECT TOP 1 @ReceiptNo, @Seq, @FinYearId, @CounterId, @SessionId, S.StudentId, CONCAT_WS(N' ', S.FirstName, S.MiddleName, S.LastName),
           CONCAT(CM.ClassName, N' - ', SM.SectionName), S.AdmissionNo, @Total, NULLIF(LTRIM(RTRIM(@Remarks)), N''), @CreatedUserId, @LoginId
    FROM SchoolAcad.StudAdmnInfo S
    LEFT JOIN SchoolAcad.StudentClassEnrollment E ON E.StudentId = S.StudentId
    LEFT JOIN SchoolAcad.ClassSectionAllotment CS ON CS.ClassSectionAllotmentId = E.ClassSectionAllotmentId
    LEFT JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = CS.ClassId
    LEFT JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CS.SectionId
    WHERE S.StudentId = @StudentId ORDER BY E.IsCurrent DESC, E.AcadYearId DESC;
    IF @@ROWCOUNT = 0 BEGIN ROLLBACK; SET @Result = N'Student not found.'; RETURN 1; END
    SET @ReceiptId = SCOPE_IDENTITY();
    INSERT INTO Fees.FeeReceiptLine (ReceiptId, DemandId, Amount) SELECT @ReceiptId, DemandId, Amount FROM @A;
    INSERT INTO Fees.FeeReceiptPayment (ReceiptId, PayMode, Amount, Reference, BankName, ChequeDate)
    SELECT @ReceiptId, PayMode, Amount, Reference, BankName, ChequeDate FROM @P ORDER BY Id;
    COMMIT;
    SET @Result = CONCAT(N'Receipt ', @ReceiptNo, N' for ₹', FORMAT(@Total, N'N2', N'en-IN'), N' saved.');
    RETURN 0;
END
GO

IF OBJECT_ID(N'Fees.FetchFeeReceipt', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.FetchFeeReceipt AS SELECT 1'
GO
-- One receipt's header (with the student's balance after it).
ALTER PROCEDURE [Fees].[FetchFeeReceipt] ( @ReceiptId INT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT R.ReceiptId, R.ReceiptNo, R.ReceiptDate, R.StudentId, R.StudentName, R.ClassSectionName, R.AdmissionNo, R.TotalAmount, R.Remarks, R.Status,
           R.CancelReason, R.CancelledDateTime, ISNULL(XU.DisplayName, XU.UserName) AS CancelledByName,
           C.CounterName, ISNULL(U.DisplayName, U.UserName) AS CashierName, Y.YearName, E.RollNo, ST.FatherName,
           (SELECT ISNULL(SUM(B.Balance), 0) FROM Fees.fnDemandBalance() B WHERE B.StudentId = R.StudentId AND B.Balance > 0) AS BalanceNow,
           (SELECT TOP 1 CONCAT(S.SubHeadName, N' · ', FORMAT(B.DueDate, N'dd/MM/yyyy')) FROM Fees.fnDemandBalance() B INNER JOIN Fees.FeeSubHead S ON S.FeeSubHeadId = B.FeeSubHeadId
             WHERE B.StudentId = R.StudentId AND B.Balance > 0 ORDER BY B.DueDate) AS NextDue,
           R.SessionId, S2.Status AS SessionStatus, R.CreatedUserId
    FROM Fees.FeeReceipt R
    INNER JOIN Fees.CashCounter C ON C.CounterId = R.CounterId
    INNER JOIN Fees.FinancialYear Y ON Y.FinYearId = R.FinYearId
    INNER JOIN Fees.CounterSession S2 ON S2.SessionId = R.SessionId
    LEFT JOIN HR.Users U ON U.UserId = R.CreatedUserId
    LEFT JOIN HR.Users XU ON XU.UserId = R.CancelledUserId
    LEFT JOIN SchoolAcad.StudAdmnInfo ST ON ST.StudentId = R.StudentId
    OUTER APPLY (SELECT TOP 1 X.RollNo FROM SchoolAcad.StudentClassEnrollment X WHERE X.StudentId = R.StudentId ORDER BY X.IsCurrent DESC, X.AcadYearId DESC) E
    WHERE R.ReceiptId = @ReceiptId;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Fees.FetchFeeReceiptLines', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.FetchFeeReceiptLines AS SELECT 1'
GO
ALTER PROCEDURE [Fees].[FetchFeeReceiptLines] ( @ReceiptId INT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT L.DemandId, H.HeadName, S.SubHeadName, D.DueDate, D.Amount AS LineAmount, D.ConcessionAmount, D.WaivedAmount, L.Amount, Y.YearName
    FROM Fees.FeeReceiptLine L
    INNER JOIN Fees.FeeDemand D ON D.DemandId = L.DemandId
    INNER JOIN Fees.FeeSubHead S ON S.FeeSubHeadId = D.FeeSubHeadId
    INNER JOIN Fees.FeeHead H ON H.FeeHeadId = S.FeeHeadId
    INNER JOIN Fees.FinancialYear Y ON Y.FinYearId = D.FinYearId
    WHERE L.ReceiptId = @ReceiptId
    ORDER BY D.DueDate, H.DisplayOrder, S.DisplayOrder;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Fees.FetchFeeReceiptPayments', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.FetchFeeReceiptPayments AS SELECT 1'
GO
ALTER PROCEDURE [Fees].[FetchFeeReceiptPayments] ( @ReceiptId INT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT P.PayMode, P.Amount, P.Reference, P.BankName, P.ChequeDate FROM Fees.FeeReceiptPayment P WHERE P.ReceiptId = @ReceiptId ORDER BY P.PaymentId;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Fees.FetchFeeReceipts', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.FetchFeeReceipts AS SELECT 1'
GO
-- The receipt register (the day book): every receipt of a date range, cancelled ones included, with its modes.
ALTER PROCEDURE [Fees].[FetchFeeReceipts] ( @FromDate DATE, @ToDate DATE, @CounterId SMALLINT = NULL, @StudentId INT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT R.ReceiptId, R.ReceiptNo, R.ReceiptDate, R.StudentId, R.StudentName, R.ClassSectionName, R.AdmissionNo, R.TotalAmount, R.Status, R.CancelReason,
           C.CounterId, C.CounterName, ISNULL(U.DisplayName, U.UserName) AS CashierName, R.CreatedUserId, R.SessionId, S.Status AS SessionStatus,
           (SELECT STRING_AGG(P.PayMode, N' + ') WITHIN GROUP (ORDER BY P.PaymentId) FROM Fees.FeeReceiptPayment P WHERE P.ReceiptId = R.ReceiptId) AS Modes,
           (SELECT ISNULL(SUM(P.Amount), 0) FROM Fees.FeeReceiptPayment P WHERE P.ReceiptId = R.ReceiptId AND P.PayMode = N'Cash') AS CashAmount,
           (SELECT ISNULL(SUM(P.Amount), 0) FROM Fees.FeeReceiptPayment P WHERE P.ReceiptId = R.ReceiptId AND P.PayMode <> N'Cash') AS OtherAmount,
           (SELECT STRING_AGG(CONCAT(H.HeadName, N' ', S2.SubHeadName), N', ') FROM Fees.FeeReceiptLine L INNER JOIN Fees.FeeDemand D ON D.DemandId = L.DemandId
              INNER JOIN Fees.FeeSubHead S2 ON S2.FeeSubHeadId = D.FeeSubHeadId INNER JOIN Fees.FeeHead H ON H.FeeHeadId = S2.FeeHeadId WHERE L.ReceiptId = R.ReceiptId) AS Fees
    FROM Fees.FeeReceipt R
    INNER JOIN Fees.CashCounter C ON C.CounterId = R.CounterId
    INNER JOIN Fees.CounterSession S ON S.SessionId = R.SessionId
    LEFT JOIN HR.Users U ON U.UserId = R.CreatedUserId
    WHERE (@StudentId IS NOT NULL AND R.StudentId = @StudentId)
       OR (@StudentId IS NULL AND CAST(R.ReceiptDate AS DATE) BETWEEN @FromDate AND @ToDate AND (@CounterId IS NULL OR R.CounterId = @CounterId))
    ORDER BY R.ReceiptDate DESC, R.ReceiptId DESC;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Fees.MergeFeeReceiptCancel', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.MergeFeeReceiptCancel AS SELECT 1'
GO
-- Cancels a receipt (never deletes it): the dues it paid come back. The cashier may cancel their own receipt while their
-- counter session is still open; after the day is closed only a user allowed to cancel any receipt (@AnyReceipt) may.
ALTER PROCEDURE [Fees].[MergeFeeReceiptCancel]
(
      @ReceiptId INT, @Reason NVARCHAR(300), @AnyReceipt BIT = 0
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @Reason = LTRIM(RTRIM(ISNULL(@Reason, N'')));
    DECLARE @No NVARCHAR(40), @Status NVARCHAR(10), @Owner SMALLINT, @SessionOpen BIT, @Closed BIT;
    SELECT @No = R.ReceiptNo, @Status = R.Status, @Owner = R.CreatedUserId, @SessionOpen = CASE WHEN S.Status = N'Open' THEN 1 ELSE 0 END, @Closed = Y.IsClosed
    FROM Fees.FeeReceipt R INNER JOIN Fees.CounterSession S ON S.SessionId = R.SessionId INNER JOIN Fees.FinancialYear Y ON Y.FinYearId = R.FinYearId
    WHERE R.ReceiptId = @ReceiptId;
    IF @No IS NULL BEGIN SET @Result = N'Receipt not found.'; RETURN 1; END
    IF @Status = N'Cancelled' BEGIN SET @Result = N'This receipt is already cancelled.'; RETURN 1; END
    IF @Closed = 1 BEGIN SET @Result = N'The financial year of this receipt is closed.'; RETURN 1; END
    IF LEN(@Reason) < 5 BEGIN SET @Result = N'Give the reason for cancelling (at least 5 characters).'; RETURN 1; END
    IF ISNULL(@AnyReceipt, 0) = 0 AND NOT (@Owner = @CreatedUserId AND @SessionOpen = 1)
    BEGIN SET @Result = N'You can cancel only your own receipts while your counter is open. Ask the accountant.'; RETURN 1; END
    UPDATE Fees.FeeReceipt SET Status = N'Cancelled', CancelReason = @Reason, CancelledUserId = @CreatedUserId, CancelledDateTime = GETDATE()
    WHERE ReceiptId = @ReceiptId AND Status = N'Active';
    SET @Result = CONCAT(N'Receipt ', @No, N' cancelled. Its fees are due again.');
    RETURN 0;
END
GO

/*====================================================================================================== reports */
IF OBJECT_ID(N'Fees.FetchFeeCollectionSummary', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.FetchFeeCollectionSummary AS SELECT 1'
GO
-- Collection between two dates grouped by Day / Counter / Cashier / Fee / Mode / Class (active receipts only).
ALTER PROCEDURE [Fees].[FetchFeeCollectionSummary] ( @FromDate DATE, @ToDate DATE, @GroupBy NVARCHAR(10) = N'Day' )
AS
BEGIN
    SET NOCOUNT ON;
    IF @GroupBy IN (N'Fee', N'Class')
        SELECT CASE WHEN @GroupBy = N'Fee' THEN CONCAT(H.HeadName, N' · ', S.SubHeadName) ELSE CM.ClassName END AS Label,
               MIN(CASE WHEN @GroupBy = N'Fee' THEN H.DisplayOrder * 1000 + S.DisplayOrder ELSE CM.DisplayOrder END) AS Ord,
               COUNT(DISTINCT R.ReceiptId) AS Receipts, COUNT(DISTINCT R.StudentId) AS Students, SUM(L.Amount) AS Amount
        FROM Fees.FeeReceipt R INNER JOIN Fees.FeeReceiptLine L ON L.ReceiptId = R.ReceiptId INNER JOIN Fees.FeeDemand D ON D.DemandId = L.DemandId
        INNER JOIN Fees.FeeSubHead S ON S.FeeSubHeadId = D.FeeSubHeadId INNER JOIN Fees.FeeHead H ON H.FeeHeadId = S.FeeHeadId
        LEFT JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = D.ClassId
        WHERE R.Status = N'Active' AND CAST(R.ReceiptDate AS DATE) BETWEEN @FromDate AND @ToDate
        GROUP BY CASE WHEN @GroupBy = N'Fee' THEN CONCAT(H.HeadName, N' · ', S.SubHeadName) ELSE CM.ClassName END
        ORDER BY Ord;
    ELSE IF @GroupBy = N'Mode'
        SELECT P.PayMode AS Label, MIN(CASE P.PayMode WHEN N'Cash' THEN 1 WHEN N'UPI' THEN 2 WHEN N'Card' THEN 3 WHEN N'Cheque' THEN 4 WHEN N'DD' THEN 5 ELSE 6 END) AS Ord,
               COUNT(DISTINCT R.ReceiptId) AS Receipts, COUNT(DISTINCT R.StudentId) AS Students, SUM(P.Amount) AS Amount
        FROM Fees.FeeReceipt R INNER JOIN Fees.FeeReceiptPayment P ON P.ReceiptId = R.ReceiptId
        WHERE R.Status = N'Active' AND CAST(R.ReceiptDate AS DATE) BETWEEN @FromDate AND @ToDate
        GROUP BY P.PayMode ORDER BY Ord;
    ELSE
        SELECT CASE @GroupBy WHEN N'Counter' THEN C.CounterName WHEN N'Cashier' THEN ISNULL(U.DisplayName, U.UserName) ELSE FORMAT(CAST(R.ReceiptDate AS DATE), N'dd/MM/yyyy') END AS Label,
               MIN(CASE @GroupBy WHEN N'Day' THEN CAST(CONVERT(CHAR(8), CAST(R.ReceiptDate AS DATE), 112) AS INT) ELSE 0 END) AS Ord,
               COUNT(1) AS Receipts, COUNT(DISTINCT R.StudentId) AS Students, SUM(R.TotalAmount) AS Amount
        FROM Fees.FeeReceipt R INNER JOIN Fees.CashCounter C ON C.CounterId = R.CounterId LEFT JOIN HR.Users U ON U.UserId = R.CreatedUserId
        WHERE R.Status = N'Active' AND CAST(R.ReceiptDate AS DATE) BETWEEN @FromDate AND @ToDate
        GROUP BY CASE @GroupBy WHEN N'Counter' THEN C.CounterName WHEN N'Cashier' THEN ISNULL(U.DisplayName, U.UserName) ELSE FORMAT(CAST(R.ReceiptDate AS DATE), N'dd/MM/yyyy') END
        ORDER BY Ord, Label;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Fees.FetchFeeOutstanding', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.FetchFeeOutstanding AS SELECT 1'
GO
-- Per student with something due in a financial year: raised, paid, balance, overdue and the oldest overdue days.
ALTER PROCEDURE [Fees].[FetchFeeOutstanding] ( @FinYearId SMALLINT, @ClassId INT = NULL, @OverdueOnly BIT = 0 )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Today DATE = CAST(GETDATE() AS DATE);
    SELECT B.StudentId, CONCAT_WS(N' ', S.FirstName, S.MiddleName, S.LastName) AS StudentName, S.AdmissionNo, S.Gender, S.PhotoPath,
           CONCAT(CM.ClassName, N' - ', SM.SectionName) AS ClassSectionName, CM.ClassName, CM.DisplayOrder AS ClassOrder, E.RollNo,
           S.FatherName, COALESCE(S.FatherMobileNo, S.MotherMobileNo, S.MobileNo) AS ParentMobile,
           SUM(B.Amount) AS Raised, SUM(B.ConcessionAmount + B.WaivedAmount) AS Reduced, SUM(B.Paid) AS Paid, SUM(B.Balance) AS Balance,
           SUM(CASE WHEN B.DueDate < @Today THEN B.Balance ELSE 0 END) AS Overdue,
           MAX(CASE WHEN B.Balance > 0 AND B.DueDate < @Today THEN DATEDIFF(DAY, B.DueDate, @Today) ELSE 0 END) AS DaysOverdue,
           MIN(CASE WHEN B.Balance > 0 THEN B.DueDate END) AS NextDue
    FROM Fees.fnDemandBalance() B
    INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = B.StudentId
    LEFT JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = B.ClassId
    LEFT JOIN SchoolAcad.ClassSectionAllotment CS ON CS.ClassSectionAllotmentId = B.ClassSectionAllotmentId
    LEFT JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CS.SectionId
    OUTER APPLY (SELECT TOP 1 X.RollNo FROM SchoolAcad.StudentClassEnrollment X WHERE X.StudentId = B.StudentId ORDER BY X.IsCurrent DESC, X.AcadYearId DESC) E
    WHERE B.FinYearId = @FinYearId AND (@ClassId IS NULL OR B.ClassId = @ClassId)
    GROUP BY B.StudentId, S.FirstName, S.MiddleName, S.LastName, S.AdmissionNo, S.Gender, S.PhotoPath, CM.ClassName, SM.SectionName, CM.DisplayOrder, E.RollNo,
             S.FatherName, S.FatherMobileNo, S.MotherMobileNo, S.MobileNo
    HAVING SUM(B.Balance) > 0 AND (@OverdueOnly = 0 OR SUM(CASE WHEN B.DueDate < @Today THEN B.Balance ELSE 0 END) > 0)
    ORDER BY CM.DisplayOrder, SM.SectionName, E.RollNo, StudentName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Fees.FetchFeeDashboard', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.FetchFeeDashboard AS SELECT 1'
GO
-- Figures for the tiles: today's collection, this year's demand / collected / balance / overdue, open counters.
ALTER PROCEDURE [Fees].[FetchFeeDashboard] ( @FinYearId SMALLINT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Today DATE = CAST(GETDATE() AS DATE);
    IF @FinYearId IS NULL SELECT @FinYearId = FinYearId FROM Fees.FinancialYear WHERE IsCurrent = 1;
    SELECT @FinYearId AS FinYearId, (SELECT YearName FROM Fees.FinancialYear WHERE FinYearId = @FinYearId) AS YearName,
           (SELECT ISNULL(SUM(TotalAmount), 0) FROM Fees.FeeReceipt WHERE Status = N'Active' AND CAST(ReceiptDate AS DATE) = @Today) AS TodayCollected,
           (SELECT COUNT(1) FROM Fees.FeeReceipt WHERE Status = N'Active' AND CAST(ReceiptDate AS DATE) = @Today) AS TodayReceipts,
           (SELECT ISNULL(SUM(Amount - ConcessionAmount - WaivedAmount), 0) FROM Fees.fnDemandBalance() WHERE FinYearId = @FinYearId) AS Demand,
           (SELECT ISNULL(SUM(Paid), 0) FROM Fees.fnDemandBalance() WHERE FinYearId = @FinYearId) AS Collected,
           (SELECT ISNULL(SUM(Balance), 0) FROM Fees.fnDemandBalance() WHERE FinYearId = @FinYearId) AS Balance,
           (SELECT ISNULL(SUM(Balance), 0) FROM Fees.fnDemandBalance() WHERE FinYearId = @FinYearId AND DueDate < @Today) AS Overdue,
           (SELECT COUNT(DISTINCT StudentId) FROM Fees.fnDemandBalance() WHERE FinYearId = @FinYearId AND DueDate < @Today AND Balance > 0) AS OverdueStudents,
           (SELECT COUNT(1) FROM Fees.CounterSession WHERE Status = N'Open') AS OpenCounters;
    SET NOCOUNT OFF;
END
GO

/*======================================================================================================== roles */
IF OBJECT_ID(N'Fees.MergeFeeRoles', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.MergeFeeRoles AS SELECT 1'
GO
-- Makes sure the "Accountant" and "Cashier" roles exist with their fee rights (other screens are left as they are).
--   Accountant: everything on the fee screens.  Cashier: Fee Collection and Counter Open / Day Close, view of dues,
--   receipts and collection reports.
ALTER PROCEDURE [Fees].[MergeFeeRoles] ( @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @R TABLE (RoleName NVARCHAR(50), ScreenCode NVARCHAR(50), V BIT, A BIT, E BIT, D BIT);
    -- the Accountant asks for scholarships / concessions; above the approval limit the Principal approves them
    INSERT INTO @R SELECT N'Accountant', ScreenCode, 1, 1, 1, 1 FROM HR.ScreenMaster WHERE ScreenCode LIKE N'FEE[_]%' AND ScreenCode <> N'FEE_SCHOLARSHIP_APPROVE' AND IsActive = 1;
    INSERT INTO @R VALUES (N'Accountant', N'DASHBOARD', 1, 0, 0, 0);
    INSERT INTO @R SELECT N'Cashier', ScreenCode,
           1,
           CAST(CASE WHEN ScreenCode IN (N'FEE_COLLECTION', N'FEE_SESSION') THEN 1 ELSE 0 END AS BIT),
           CAST(CASE WHEN ScreenCode = N'FEE_SESSION' THEN 1 ELSE 0 END AS BIT), 0
    FROM HR.ScreenMaster WHERE ScreenCode IN (N'FEE_DASHBOARD', N'FEE_COLLECTION', N'FEE_SESSION', N'FEE_DEMAND', N'FEE_RECEIPTS', N'FEE_REPORTS', N'FEE_OUTSTANDING', N'FEE_DUE_REPORTS') AND IsActive = 1;
    INSERT INTO @R VALUES (N'Cashier', N'DASHBOARD', 1, 0, 0, 0);
    -- the Principal (existing role, only when it exists) approves scholarships and sees the fee reports
    IF EXISTS (SELECT 1 FROM HR.RoleMaster WHERE RoleName = N'Principal')
        INSERT INTO @R SELECT N'Principal', ScreenCode, 1,
               CAST(CASE WHEN ScreenCode = N'FEE_SCHOLARSHIP_APPROVE' THEN 1 ELSE 0 END AS BIT), CAST(CASE WHEN ScreenCode = N'FEE_SCHOLARSHIP_APPROVE' THEN 1 ELSE 0 END AS BIT), 0
        FROM HR.ScreenMaster WHERE ScreenCode IN (N'FEE_DASHBOARD', N'FEE_SCHOLARSHIP', N'FEE_SCHOLARSHIP_APPROVE', N'FEE_REPORTS', N'FEE_OUTSTANDING', N'FEE_DUE_REPORTS') AND IsActive = 1;

    DECLARE @Name NVARCHAR(50), @RoleId TINYINT;
    DECLARE rc CURSOR LOCAL FAST_FORWARD FOR SELECT DISTINCT RoleName FROM @R;
    OPEN rc; FETCH NEXT FROM rc INTO @Name;
    WHILE @@FETCH_STATUS = 0
    BEGIN
        SET @RoleId = (SELECT RoleId FROM HR.RoleMaster WHERE RoleName = @Name);
        IF @RoleId IS NULL
        BEGIN
            INSERT INTO HR.RoleMaster (RoleName, IsSystemRole, IsActive, CreatedUserId, LoginId) VALUES (@Name, 0, 1, @CreatedUserId, @LoginId);
            SET @RoleId = SCOPE_IDENTITY();
        END
        ELSE UPDATE HR.RoleMaster SET IsActive = 1 WHERE RoleId = @RoleId AND IsActive = 0;
        UPDATE X SET CanView = R.V, CanAdd = R.A, CanEdit = R.E, CanDelete = R.D, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        FROM HR.RoleScreenRights X INNER JOIN HR.ScreenMaster S ON S.ScreenId = X.ScreenId INNER JOIN @R R ON R.ScreenCode = S.ScreenCode AND R.RoleName = @Name
        WHERE X.RoleId = @RoleId AND @Name <> N'Principal' AND (X.CanView <> R.V OR X.CanAdd <> R.A OR X.CanEdit <> R.E OR X.CanDelete <> R.D);
        INSERT INTO HR.RoleScreenRights (RoleId, ScreenId, CanView, CanAdd, CanEdit, CanDelete, CreatedUserId, LoginId)
        SELECT @RoleId, S.ScreenId, R.V, R.A, R.E, R.D, @CreatedUserId, @LoginId
        FROM @R R INNER JOIN HR.ScreenMaster S ON S.ScreenCode = R.ScreenCode
        WHERE R.RoleName = @Name AND NOT EXISTS (SELECT 1 FROM HR.RoleScreenRights X WHERE X.RoleId = @RoleId AND X.ScreenId = S.ScreenId);
        FETCH NEXT FROM rc INTO @Name;
    END
    CLOSE rc; DEALLOCATE rc;
    SET @Result = N'The Accountant and Cashier roles are ready (and the Principal can approve scholarships). Give a login one of them in Users.';
    RETURN 0;
END
GO
