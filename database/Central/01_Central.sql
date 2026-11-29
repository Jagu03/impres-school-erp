/*=========================================================================================================
  Central database (SchoolErp_Central) : registered schools and where each school's database lives.
  Safe to run again; the API runs it at start-up.
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

IF SCHEMA_ID(N'Central') IS NULL EXEC (N'CREATE SCHEMA Central');
GO

IF OBJECT_ID(N'[Central].[SchoolMaster]', N'U') IS NULL
BEGIN
    -- SELECT * FROM Central.SchoolMaster
    --UPDATE Central.SchoolMaster SET Email = 'Jagadeeswaran2103@gmail.com' Where SchoolId = 1; -- the first school is the vendor's demo school   
    CREATE TABLE [Central].[SchoolMaster]
    (
        SchoolId            INT             NOT NULL   IDENTITY(1,1),
        SchoolCode          NVARCHAR(20)    NOT NULL,      -- SCH00001, generated at registration
        SchoolName          NVARCHAR(200)   NOT NULL,
        AdminUserName       NVARCHAR(50)    NOT NULL,
        Email               NVARCHAR(150)   NULL,
        MobileNo            VARCHAR(20)     NULL,
        Address             NVARCHAR(500)   NULL,
        DatabaseName        NVARCHAR(128)   NOT NULL,      -- used with Tenancy:TenantConnectionTemplate
        ConnectionString    NVARCHAR(500)   NULL,          -- set when the school database is on another server
        HostingType         NVARCHAR(20)    NOT NULL   DEFAULT N'Cloud',   -- Cloud / OnPremises
        IsActive            BIT             NOT NULL   DEFAULT 0,          -- 1 once its database is ready
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedDateTime    DATETIME        NULL,
        CONSTRAINT  PK__SchoolMaster__SchoolId       PRIMARY KEY (SchoolId),
        CONSTRAINT  UK__SchoolMaster__SchoolCode     UNIQUE NONCLUSTERED (SchoolCode),
        CONSTRAINT  UK__SchoolMaster__DatabaseName   UNIQUE NONCLUSTERED (DatabaseName),
        CONSTRAINT  CK__SchoolMaster__HostingType    CHECK (HostingType IN (N'Cloud', N'OnPremises'))
    )
END
GO

-- One-time copy from the first version's dbo.Schools table (kept as it is). The extended property
-- 'V1SchoolsCopied' records that the copy was done, so schools deleted later are not copied back.
IF OBJECT_ID(N'dbo.Schools', N'U') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM sys.extended_properties WHERE class = 1 AND major_id = OBJECT_ID(N'Central.SchoolMaster')
                   AND minor_id = 0 AND name = N'V1SchoolsCopied')
BEGIN
    IF NOT EXISTS (SELECT 1 FROM Central.SchoolMaster)
    BEGIN
        SET IDENTITY_INSERT Central.SchoolMaster ON;
        INSERT INTO Central.SchoolMaster (SchoolId, SchoolCode, SchoolName, AdminUserName, Email, MobileNo, Address, DatabaseName,
                                          ConnectionString, HostingType, IsActive, CreatedDateTime)
        SELECT SchoolId, SchoolCode, SchoolName, AdminUserName, Email, Phone, Address, DatabaseName, ConnectionString,
               CASE WHEN HostingType = N'OnPremises' THEN N'OnPremises' ELSE N'Cloud' END, IsActive, CreatedOn
        FROM dbo.Schools;
        SET IDENTITY_INSERT Central.SchoolMaster OFF;
    END
    EXEC sys.sp_addextendedproperty @name = N'V1SchoolsCopied', @value = N'1',
         @level0type = N'SCHEMA', @level0name = N'Central', @level1type = N'TABLE', @level1name = N'SchoolMaster';
END
GO

/*=========================================================================================================
                                       Central.FetchSchoolByCode
============================================================================================================*/
IF OBJECT_ID(N'Central.FetchSchoolByCode', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Central.FetchSchoolByCode AS SELECT 1'
GO
-- EXEC Central.FetchSchoolByCode @SchoolCode = N'SCH00001'
ALTER PROCEDURE [Central].[FetchSchoolByCode] ( @SchoolCode NVARCHAR(20) )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT SchoolId, SchoolCode, SchoolName, AdminUserName, DatabaseName, ConnectionString, HostingType, IsActive
    FROM Central.SchoolMaster
    WHERE SchoolCode = UPPER(LTRIM(RTRIM(@SchoolCode)));
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Central.FetchActiveSchools', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Central.FetchActiveSchools AS SELECT 1'
GO
-- EXEC Central.FetchActiveSchools
ALTER PROCEDURE [Central].[FetchActiveSchools]
AS
BEGIN
    SET NOCOUNT ON;
    SELECT SchoolId, SchoolCode, SchoolName, AdminUserName, DatabaseName, ConnectionString, HostingType, IsActive
    FROM Central.SchoolMaster WHERE IsActive = 1 ORDER BY SchoolId;
    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       Central.MergeSchoolRegistration
                                       Adds the school (inactive) and returns its new School Code and
                                       database name. The API then creates the database and activates it.
============================================================================================================*/
IF OBJECT_ID(N'Central.MergeSchoolRegistration', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Central.MergeSchoolRegistration AS SELECT 1'
GO
ALTER PROCEDURE [Central].[MergeSchoolRegistration]
(
      @SchoolName      NVARCHAR(200)
    , @AdminUserName   NVARCHAR(50)
    , @Email           NVARCHAR(150) = NULL
    , @MobileNo        VARCHAR(20) = NULL
    , @Address         NVARCHAR(500) = NULL
    , @HostingType     NVARCHAR(20) = N'Cloud'
    , @CodePrefix      NVARCHAR(10) = N'SCH'
    , @DatabasePrefix  NVARCHAR(50) = N'SchoolErp_'
    , @SchoolId        INT = NULL OUTPUT
    , @SchoolCode      NVARCHAR(20) = NULL OUTPUT
    , @DatabaseName    NVARCHAR(128) = NULL OUTPUT
    , @Result          NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @SchoolName = LTRIM(RTRIM(@SchoolName));
    SET @AdminUserName = LTRIM(RTRIM(@AdminUserName));

    IF ISNULL(@SchoolName, '') = ''
    BEGIN
        SET @Result = 'School name is required.';
        RETURN 1;
    END
    IF LEN(ISNULL(@AdminUserName, '')) < 3
    BEGIN
        SET @Result = 'Username must be 3 to 50 characters.';
        RETURN 1;
    END

    SET XACT_ABORT ON;
    BEGIN TRAN;
    INSERT INTO Central.SchoolMaster (SchoolCode, SchoolName, AdminUserName, Email, MobileNo, Address, DatabaseName, HostingType, IsActive)
    VALUES (CONCAT(N'TMP', LEFT(REPLACE(CONVERT(NVARCHAR(36), NEWID()), '-', ''), 17)), @SchoolName, @AdminUserName, NULLIF(@Email, ''),
            NULLIF(@MobileNo, ''), NULLIF(@Address, ''), CONCAT(N'TMP', CONVERT(NVARCHAR(36), NEWID())),
            CASE WHEN @HostingType = N'OnPremises' THEN N'OnPremises' ELSE N'Cloud' END, 0);

    SET @SchoolId = SCOPE_IDENTITY();
    SET @SchoolCode = CONCAT(@CodePrefix, RIGHT(CONCAT('00000', @SchoolId), 5));
    SET @DatabaseName = CONCAT(@DatabasePrefix, @SchoolCode);

    UPDATE Central.SchoolMaster SET SchoolCode = LEFT(@SchoolCode, 20) , DatabaseName = @DatabaseName WHERE SchoolId = @SchoolId;
    COMMIT TRAN;

    SET @Result = CONCAT('School registered successfully. School Code ', @SchoolCode, '.');
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

IF OBJECT_ID(N'Central.MergeSchoolStatus', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Central.MergeSchoolStatus AS SELECT 1'
GO
-- @IsActive = 1 after the database is ready. @RemoveIfInactive = 1 removes a registration whose database failed.
ALTER PROCEDURE [Central].[MergeSchoolStatus]
(
      @SchoolId         INT
    , @IsActive         BIT
    , @RemoveIfInactive BIT = 0
    , @Result           NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    IF @RemoveIfInactive = 1
    BEGIN
        DELETE FROM Central.SchoolMaster WHERE SchoolId = @SchoolId AND IsActive = 0;
        SET @Result = 'Registration removed.';
        RETURN 0;
    END
    UPDATE Central.SchoolMaster SET IsActive = @IsActive, ModifiedDateTime = GETDATE() WHERE SchoolId = @SchoolId;
    SET @Result = 'School status updated successfully.';
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       AMC (Annual Maintenance Contract)
  Central.SchoolAmc : every AMC period of a school (history). The row with IsCurrent = 1 is in force.
     The dates and payment are kept for the vendor's records; ACCESS is decided only from LicenceToken, a licence
     signed with the vendor's private key (ECDSA P-256) and verified by the API with the public key built into it.
     Changing ExpiryDate here therefore does not extend access; only a newly signed licence does.
     LastCheckedUtc is a high-water mark of the server clock (a clock moved back by days is refused).
  Rows are written only by the vendor tool (SchoolErp.Api.exe amc issue ...); there is no screen or API for it.
============================================================================================================*/
IF OBJECT_ID(N'[Central].[SchoolAmc]', N'U') IS NULL
BEGIN
    -- SELECT * FROM Central.SchoolAmc
    -- DELETE FROM Central.SchoolAmc Where SchoolAmcId = 11
    CREATE TABLE [Central].[SchoolAmc]
    (
        SchoolAmcId         INT             NOT NULL   IDENTITY(1,1),
        SchoolId            INT             NOT NULL,
        LicenceNo           NVARCHAR(40)    NOT NULL,
        PurchaseDate        DATE            NOT NULL,      -- first purchase of the application
        AmcStartDate        DATE            NOT NULL,
        AmcExpiryDate       DATE            NOT NULL,      -- access ends after this day
        PaymentStatus       NVARCHAR(20)    NOT NULL   DEFAULT N'Pending',   -- Pending / Paid
        PaidOn              DATE            NULL,
        InvoiceNo           NVARCHAR(50)    NULL,
        Amount              DECIMAL(12,2)   NULL,
        Remarks             NVARCHAR(500)   NULL,
        LicenceToken        NVARCHAR(2000)  NULL,          -- signed licence; NULL while payment is pending
        IsCurrent           BIT             NOT NULL   DEFAULT 0,
        LastCheckedUtc      DATETIME2(0)    NULL,
        CreatedBy           NVARCHAR(100)   NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        CONSTRAINT  PK__SchoolAmc__Id            PRIMARY KEY (SchoolAmcId),
        CONSTRAINT  UK__SchoolAmc__LicenceNo     UNIQUE NONCLUSTERED (LicenceNo),
        CONSTRAINT  CK__SchoolAmc__Dates         CHECK (AmcExpiryDate > AmcStartDate AND AmcStartDate >= PurchaseDate),
        CONSTRAINT  CK__SchoolAmc__Payment       CHECK (PaymentStatus IN (N'Pending', N'Paid')),
        CONSTRAINT  CK__SchoolAmc__Licence       CHECK (PaymentStatus = N'Paid' OR (LicenceToken IS NULL AND IsCurrent = 0)),
        CONSTRAINT  FK__SchoolAmc__SchoolId      FOREIGN KEY (SchoolId) REFERENCES Central.SchoolMaster(SchoolId)
    )
END
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX__SchoolAmc__Current' AND object_id = OBJECT_ID(N'Central.SchoolAmc'))
    CREATE UNIQUE NONCLUSTERED INDEX UX__SchoolAmc__Current ON Central.SchoolAmc (SchoolId) WHERE IsCurrent = 1;
GO

/* AMC billing (v2): GST, invoice, payment verification and the renewal workflow on every AMC period.
     Amount            = AMC amount (taxable value)
     TaxMode           = Intra (CGST + SGST, school in the vendor's state) / Inter (IGST, another state)
     Cgst/Sgst/Igst/TotalAmount are worked out by the procedures from Amount and GstRate (never typed in)
     PaymentStatus     = Pending -> Received (receipt uploaded, not yet verified) -> Paid (verified by the Super Admin)
     RenewalStatus     = Draft -> Invoiced -> Payment Received -> Confirmed   (or Cancelled)
   Access follows only Paid + Confirmed (the signed licence); an upload alone never opens access. */
IF COL_LENGTH(N'Central.SchoolAmc', N'GstRate') IS NULL
    ALTER TABLE Central.SchoolAmc ADD
        AmcType          NVARCHAR(10)    NOT NULL CONSTRAINT DF__SchoolAmc__AmcType DEFAULT N'Renewal',
        GstRate          DECIMAL(5,2)    NULL,
        TaxMode          NVARCHAR(10)    NULL,
        CgstAmount       DECIMAL(12,2)   NULL,
        SgstAmount       DECIMAL(12,2)   NULL,
        IgstAmount       DECIMAL(12,2)   NULL,
        TotalAmount      DECIMAL(12,2)   NULL,
        InvoiceDate      DATE            NULL,
        PaymentMode      NVARCHAR(30)    NULL,
        PaymentReference NVARCHAR(100)   NULL,
        AmountReceived   DECIMAL(12,2)   NULL,
        VerifiedBy       NVARCHAR(100)   NULL,
        VerifiedDateTime DATETIME        NULL,
        RenewalStatus    NVARCHAR(30)    NOT NULL CONSTRAINT DF__SchoolAmc__RenewalStatus DEFAULT N'Draft',
        CancelReason     NVARCHAR(300)   NULL,
        ModifiedBy       NVARCHAR(100)   NULL,
        ModifiedDateTime DATETIME        NULL;
GO
-- payment status gains "Received"; renewal status / tax mode / type are checked
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = N'CK__SchoolAmc__Payment' AND definition NOT LIKE N'%Received%')
    ALTER TABLE Central.SchoolAmc DROP CONSTRAINT CK__SchoolAmc__Payment;
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = N'CK__SchoolAmc__Payment')
    ALTER TABLE Central.SchoolAmc ADD CONSTRAINT CK__SchoolAmc__Payment CHECK (PaymentStatus IN (N'Pending', N'Received', N'Paid'));
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = N'CK__SchoolAmc__Renewal')
    ALTER TABLE Central.SchoolAmc ADD CONSTRAINT CK__SchoolAmc__Renewal CHECK (RenewalStatus IN (N'Draft', N'Invoiced', N'Payment Received', N'Confirmed', N'Cancelled')
        AND (TaxMode IS NULL OR TaxMode IN (N'Intra', N'Inter')) AND AmcType IN (N'New', N'Renewal'));
GO
-- periods recorded before v2: a paid one is Confirmed; each school's first period is its New purchase
UPDATE Central.SchoolAmc SET RenewalStatus = N'Confirmed' WHERE PaymentStatus = N'Paid' AND RenewalStatus = N'Draft';
UPDATE A SET AmcType = N'New' FROM Central.SchoolAmc A
WHERE A.AmcType = N'Renewal' AND NOT EXISTS (SELECT 1 FROM Central.SchoolAmc B WHERE B.SchoolId = A.SchoolId AND B.RenewalStatus <> N'Cancelled'
                                             AND (B.AmcStartDate < A.AmcStartDate OR (B.AmcStartDate = A.AmcStartDate AND B.SchoolAmcId < A.SchoolAmcId)));
GO

IF OBJECT_ID(N'Central.FetchSchoolAmc', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Central.FetchSchoolAmc AS SELECT 1'
GO
-- EXEC Central.FetchSchoolAmc @SchoolCode = N'SCH00001'            (current licence)
-- EXEC Central.FetchSchoolAmc @SchoolCode = N'SCH00001', @History = 1
ALTER PROCEDURE [Central].[FetchSchoolAmc] ( @SchoolCode NVARCHAR(20), @History BIT = 0 )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT A.SchoolAmcId, S.SchoolCode, S.SchoolName, A.LicenceNo, A.PurchaseDate, A.AmcStartDate, A.AmcExpiryDate, A.PaymentStatus,
           A.PaidOn, A.InvoiceNo, A.Amount, A.Remarks, A.LicenceToken, A.IsCurrent, A.LastCheckedUtc, A.CreatedBy, A.CreatedDateTime
    FROM Central.SchoolAmc A
    INNER JOIN Central.SchoolMaster S ON S.SchoolId = A.SchoolId
    WHERE S.SchoolCode = UPPER(LTRIM(RTRIM(@SchoolCode))) AND (@History = 1 OR A.IsCurrent = 1)
    ORDER BY A.AmcStartDate DESC, A.SchoolAmcId DESC;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Central.MergeSchoolAmc', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Central.MergeSchoolAmc AS SELECT 1'
GO
/* Records an AMC period. Paid + a signed licence: becomes the current AMC (the previous one is kept as history).
   Pending: recorded only (no licence, no effect on access) until the payment is cleared and a licence issued. */
ALTER PROCEDURE [Central].[MergeSchoolAmc]
(
      @SchoolCode      NVARCHAR(20)
    , @LicenceNo       NVARCHAR(40)
    , @PurchaseDate    DATE
    , @AmcStartDate    DATE
    , @AmcExpiryDate   DATE
    , @PaymentStatus   NVARCHAR(20)
    , @PaidOn          DATE = NULL
    , @InvoiceNo       NVARCHAR(50) = NULL
    , @Amount          DECIMAL(12,2) = NULL
    , @Remarks         NVARCHAR(500) = NULL
    , @LicenceToken    NVARCHAR(2000) = NULL
    , @CreatedBy       NVARCHAR(100)
    , @Result          NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @SchoolId INT = (SELECT SchoolId FROM Central.SchoolMaster WHERE SchoolCode = UPPER(LTRIM(RTRIM(@SchoolCode))));
    IF @SchoolId IS NULL
    BEGIN
        SET @Result = 'School not found.';
        RETURN 1;
    END
    IF @AmcExpiryDate <= @AmcStartDate OR @AmcStartDate < @PurchaseDate
    BEGIN
        SET @Result = 'Dates are not valid: purchase <= start < expiry.';
        RETURN 1;
    END
    IF @PaymentStatus NOT IN (N'Pending', N'Paid')
    BEGIN
        SET @Result = 'Payment status must be Pending or Paid.';
        RETURN 1;
    END
    IF @PaymentStatus = N'Paid' AND ISNULL(@LicenceToken, N'') = N''
    BEGIN
        SET @Result = 'A paid AMC needs its signed licence.';
        RETURN 1;
    END

    SET XACT_ABORT ON;
    BEGIN TRAN;
    IF @PaymentStatus = N'Paid'
    BEGIN
        UPDATE Central.SchoolAmc SET IsCurrent = 0 WHERE SchoolId = @SchoolId AND IsCurrent = 1;
        -- a pending request for the same period is replaced by the paid one
        DELETE FROM Central.SchoolAmc WHERE SchoolId = @SchoolId AND PaymentStatus = N'Pending' AND AmcStartDate = @AmcStartDate;
    END
    INSERT INTO Central.SchoolAmc (SchoolId, LicenceNo, PurchaseDate, AmcStartDate, AmcExpiryDate, PaymentStatus, PaidOn, InvoiceNo, Amount,
                                   Remarks, LicenceToken, IsCurrent, CreatedBy, RenewalStatus, AmcType, VerifiedBy, VerifiedDateTime)
    VALUES (@SchoolId, @LicenceNo, @PurchaseDate, @AmcStartDate, @AmcExpiryDate, @PaymentStatus,
            CASE WHEN @PaymentStatus = N'Paid' THEN ISNULL(@PaidOn, CAST(GETDATE() AS DATE)) END, NULLIF(@InvoiceNo, N''), @Amount,
            NULLIF(@Remarks, N''), CASE WHEN @PaymentStatus = N'Paid' THEN @LicenceToken END,
            CASE WHEN @PaymentStatus = N'Paid' THEN 1 ELSE 0 END, @CreatedBy,
            CASE WHEN @PaymentStatus = N'Paid' THEN N'Confirmed' ELSE N'Draft' END,
            CASE WHEN EXISTS (SELECT 1 FROM Central.SchoolAmc X WHERE X.SchoolId = @SchoolId AND X.RenewalStatus <> N'Cancelled') THEN N'Renewal' ELSE N'New' END,
            CASE WHEN @PaymentStatus = N'Paid' THEN @CreatedBy END, CASE WHEN @PaymentStatus = N'Paid' THEN GETDATE() END);
    COMMIT TRAN;

    SET @Result = CASE WHEN @PaymentStatus = N'Paid'
                       THEN CONCAT('AMC renewed. Access is valid till ', CONVERT(NVARCHAR(10), @AmcExpiryDate, 103), '.')
                       ELSE 'Renewal recorded as payment pending. Issue the licence once the payment is cleared.' END;
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

IF OBJECT_ID(N'Central.MergeSchoolAmcClock', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Central.MergeSchoolAmcClock AS SELECT 1'
GO
-- Moves the server-clock high-water mark of the current AMC forward (never back).
ALTER PROCEDURE [Central].[MergeSchoolAmcClock] ( @SchoolAmcId INT, @NowUtc DATETIME2(0), @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE Central.SchoolAmc SET LastCheckedUtc = @NowUtc
    WHERE SchoolAmcId = @SchoolAmcId AND (LastCheckedUtc IS NULL OR LastCheckedUtc < @NowUtc);
    SET @Result = 'OK';
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       SUPER ADMIN (vendor) — centralized AMC console
  Central.SuperAdmin : vendor staff who manage every school's AMC. Not school users: they sign in on the vendor
                       console only (separate token audience), and school logins can never reach the console.
  Central.AmcAudit   : who did what in the console (new AMC, payment confirmed, pending removed, sign-ins).
============================================================================================================*/
IF OBJECT_ID(N'[Central].[SuperAdmin]', N'U') IS NULL
BEGIN
    -- SELECT * FROM Central.SuperAdmin
    CREATE TABLE [Central].[SuperAdmin]
    (
        SuperAdminId        INT             NOT NULL   IDENTITY(1,1),
        UserName            NVARCHAR(50)    NOT NULL,
        DisplayName         NVARCHAR(150)   NOT NULL,
        PasswordHash        NVARCHAR(300)   NOT NULL,
        IsActive            BIT             NOT NULL   DEFAULT 1,
        FailedLogins        TINYINT         NOT NULL   DEFAULT 0,
        LockedUntil         DATETIME        NULL,
        LastLoginDateTime   DATETIME        NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        CONSTRAINT  PK__SuperAdmin__Id          PRIMARY KEY (SuperAdminId),
        CONSTRAINT  UK__SuperAdmin__UserName    UNIQUE NONCLUSTERED (UserName)
    )
END
GO

IF OBJECT_ID(N'[Central].[AmcAudit]', N'U') IS NULL
BEGIN
    -- SELECT * FROM Central.AmcAudit ORDER BY AmcAuditId DESC
    CREATE TABLE [Central].[AmcAudit]
    (
        AmcAuditId          BIGINT          NOT NULL   IDENTITY(1,1),
        SuperAdminId        INT             NULL,
        UserName            NVARCHAR(50)    NOT NULL,
        Action              NVARCHAR(50)    NOT NULL,      -- SignIn / SignInFailed / NewAmc / PaymentConfirmed / PendingRemoved
        SchoolCode          NVARCHAR(20)    NULL,
        Details             NVARCHAR(500)   NULL,
        IpAddress           NVARCHAR(50)    NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        CONSTRAINT  PK__AmcAudit__Id   PRIMARY KEY (AmcAuditId)
    )
END
GO

IF OBJECT_ID(N'Central.FetchSuperAdminForLogin', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Central.FetchSuperAdminForLogin AS SELECT 1'
GO
ALTER PROCEDURE [Central].[FetchSuperAdminForLogin] ( @UserName NVARCHAR(50) )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT SuperAdminId, UserName, DisplayName, PasswordHash, IsActive, FailedLogins, LockedUntil
    FROM Central.SuperAdmin WHERE UserName = LTRIM(RTRIM(@UserName));
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Central.MergeSuperAdminLogin', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Central.MergeSuperAdminLogin AS SELECT 1'
GO
-- Records a sign-in attempt: success resets the counter; 5 failures lock the account for 15 minutes.
ALTER PROCEDURE [Central].[MergeSuperAdminLogin]
(
      @UserName   NVARCHAR(50)
    , @Success    BIT
    , @IpAddress  NVARCHAR(50) = NULL
    , @Result     NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Id INT = (SELECT SuperAdminId FROM Central.SuperAdmin WHERE UserName = @UserName);
    IF @Success = 1
        UPDATE Central.SuperAdmin SET FailedLogins = 0, LockedUntil = NULL, LastLoginDateTime = GETDATE() WHERE SuperAdminId = @Id;
    ELSE IF @Id IS NOT NULL
        UPDATE Central.SuperAdmin SET FailedLogins = CASE WHEN FailedLogins >= 4 THEN 0 ELSE FailedLogins + 1 END,
                                      LockedUntil = CASE WHEN FailedLogins >= 4 THEN DATEADD(MINUTE, 15, GETDATE()) ELSE LockedUntil END
        WHERE SuperAdminId = @Id;
    INSERT INTO Central.AmcAudit (SuperAdminId, UserName, Action, IpAddress)
    VALUES (@Id, LEFT(ISNULL(@UserName, N''), 50), CASE WHEN @Success = 1 THEN N'SignIn' ELSE N'SignInFailed' END, @IpAddress);
    SET @Result = 'OK';
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

IF OBJECT_ID(N'Central.MergeSuperAdmin', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Central.MergeSuperAdmin AS SELECT 1'
GO
-- Adds a Super Admin or changes the password / name / active flag (vendor command line only).
ALTER PROCEDURE [Central].[MergeSuperAdmin]
(
      @UserName      NVARCHAR(50)
    , @DisplayName   NVARCHAR(150) = NULL
    , @PasswordHash  NVARCHAR(300) = NULL
    , @IsActive      BIT = 1
    , @Result        NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @UserName = LTRIM(RTRIM(@UserName));
    IF LEN(ISNULL(@UserName, '')) < 3
    BEGIN
        SET @Result = 'Username must be 3 to 50 characters.';
        RETURN 1;
    END
    IF EXISTS (SELECT 1 FROM Central.SuperAdmin WHERE UserName = @UserName)
    BEGIN
        UPDATE Central.SuperAdmin SET
              DisplayName  = ISNULL(NULLIF(@DisplayName, N''), DisplayName)
            , PasswordHash = ISNULL(@PasswordHash, PasswordHash)
            , IsActive     = @IsActive
            , FailedLogins = 0, LockedUntil = NULL
        WHERE UserName = @UserName;
        SET @Result = 'Super Admin updated.';
    END
    ELSE
    BEGIN
        IF @PasswordHash IS NULL
        BEGIN
            SET @Result = 'A password is required for a new Super Admin.';
            RETURN 1;
        END
        INSERT INTO Central.SuperAdmin (UserName, DisplayName, PasswordHash, IsActive)
        VALUES (@UserName, ISNULL(NULLIF(@DisplayName, N''), @UserName), @PasswordHash, @IsActive);
        SET @Result = 'Super Admin added.';
    END
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

IF OBJECT_ID(N'Central.FetchAmcOverview', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Central.FetchAmcOverview AS SELECT 1'
GO
-- EXEC Central.FetchAmcOverview   : every school with its current AMC and any renewal waiting for payment
ALTER PROCEDURE [Central].[FetchAmcOverview]
AS
BEGIN
    SET NOCOUNT ON;
    SELECT S.SchoolId, S.SchoolCode, S.SchoolName, S.HostingType, S.IsActive AS SchoolActive, S.Email, S.MobileNo, S.CreatedDateTime AS RegisteredOn,
           A.SchoolAmcId, A.LicenceNo, A.PurchaseDate, A.AmcStartDate, A.AmcExpiryDate, A.PaidOn, A.InvoiceNo, A.Amount, A.TotalAmount, A.LicenceToken,
           -- the open (not yet paid, not cancelled) renewal, if any
           P.SchoolAmcId AS PendingAmcId, P.AmcStartDate AS PendingStartDate, P.AmcExpiryDate AS PendingExpiryDate, P.Amount AS PendingAmount,
           P.TotalAmount AS PendingTotal, P.InvoiceNo AS PendingInvoiceNo, P.InvoiceDate AS PendingInvoiceDate, P.PaymentStatus AS PendingPaymentStatus,
           P.RenewalStatus AS PendingRenewalStatus,
           (SELECT MIN(X.PurchaseDate) FROM Central.SchoolAmc X WHERE X.SchoolId = S.SchoolId AND X.RenewalStatus <> N'Cancelled') AS FirstPurchaseDate,
           (SELECT COUNT(1) FROM Central.SchoolAmc X WHERE X.SchoolId = S.SchoolId) AS AmcCount,
           (SELECT COUNT(1) FROM Central.AmcInvoice X WHERE X.SchoolId = S.SchoolId) AS InvoiceCount,
           B.Gstin, B.StateCode
    FROM Central.SchoolMaster S
    LEFT JOIN Central.SchoolAmc A ON A.SchoolId = S.SchoolId AND A.IsCurrent = 1
    LEFT JOIN Central.SchoolBilling B ON B.SchoolId = S.SchoolId
    OUTER APPLY (SELECT TOP 1 * FROM Central.SchoolAmc Q WHERE Q.SchoolId = S.SchoolId AND Q.PaymentStatus <> N'Paid' AND Q.RenewalStatus <> N'Cancelled'
                 ORDER BY Q.AmcStartDate DESC) P
    ORDER BY S.SchoolName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Central.MergeSchoolAmcPayment', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Central.MergeSchoolAmcPayment AS SELECT 1'
GO
-- Payment confirmed for a pending renewal: stores the signed licence and makes it the current AMC.
-- @Remove = 1 deletes a pending renewal instead (never a paid one).
ALTER PROCEDURE [Central].[MergeSchoolAmcPayment]
(
      @SchoolAmcId   INT
    , @LicenceToken  NVARCHAR(2000) = NULL
    , @PaidOn        DATE = NULL
    , @InvoiceNo     NVARCHAR(50) = NULL
    , @Amount        DECIMAL(12,2) = NULL
    , @Remove        BIT = 0
    , @CreatedBy     NVARCHAR(100)
    , @Result        NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @SchoolId INT, @Code NVARCHAR(20), @Expiry DATE;
    SELECT @SchoolId = A.SchoolId, @Code = S.SchoolCode, @Expiry = A.AmcExpiryDate
    FROM Central.SchoolAmc A INNER JOIN Central.SchoolMaster S ON S.SchoolId = A.SchoolId
    WHERE A.SchoolAmcId = @SchoolAmcId AND A.PaymentStatus = N'Pending';
    IF @SchoolId IS NULL
    BEGIN
        SET @Result = 'Pending renewal not found (it may already be paid).';
        RETURN 1;
    END
    SET XACT_ABORT ON;
    BEGIN TRAN;
    IF @Remove = 1
    BEGIN
        DELETE FROM Central.SchoolAmc WHERE SchoolAmcId = @SchoolAmcId;
        INSERT INTO Central.AmcAudit (UserName, Action, SchoolCode, Details) VALUES (@CreatedBy, N'PendingRemoved', @Code, CONCAT('AMC #', @SchoolAmcId));
        SET @Result = 'Pending renewal removed.';
    END
    ELSE
    BEGIN
        IF ISNULL(@LicenceToken, N'') = N''
        BEGIN
            ROLLBACK TRAN;
            SET @Result = 'The signed licence is missing.';
            RETURN 1;
        END
        UPDATE Central.SchoolAmc SET IsCurrent = 0 WHERE SchoolId = @SchoolId AND IsCurrent = 1;
        UPDATE Central.SchoolAmc SET PaymentStatus = N'Paid', PaidOn = ISNULL(@PaidOn, CAST(GETDATE() AS DATE)),
               InvoiceNo = ISNULL(NULLIF(@InvoiceNo, N''), InvoiceNo), Amount = ISNULL(@Amount, Amount),
               LicenceToken = @LicenceToken, IsCurrent = 1
        WHERE SchoolAmcId = @SchoolAmcId;
        INSERT INTO Central.AmcAudit (UserName, Action, SchoolCode, Details)
        VALUES (@CreatedBy, N'PaymentConfirmed', @Code, CONCAT('Valid till ', CONVERT(NVARCHAR(10), @Expiry, 103)));
        SET @Result = CONCAT('Payment confirmed. Access is valid till ', CONVERT(NVARCHAR(10), @Expiry, 103), '.');
    END
    COMMIT TRAN;
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

IF OBJECT_ID(N'Central.FetchAmcAudit', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Central.FetchAmcAudit AS SELECT 1'
GO
ALTER PROCEDURE [Central].[FetchAmcAudit] ( @Top INT = 100 )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT TOP (@Top) AmcAuditId, UserName, Action, SchoolCode, Details, IpAddress, CreatedDateTime
    FROM Central.AmcAudit ORDER BY AmcAuditId DESC;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Central.MergeAmcAudit', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Central.MergeAmcAudit AS SELECT 1'
GO
ALTER PROCEDURE [Central].[MergeAmcAudit]
(
      @UserName    NVARCHAR(50)
    , @Action      NVARCHAR(50)
    , @SchoolCode  NVARCHAR(20) = NULL
    , @Details     NVARCHAR(500) = NULL
    , @IpAddress   NVARCHAR(50) = NULL
    , @Result      NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    INSERT INTO Central.AmcAudit (SuperAdminId, UserName, Action, SchoolCode, Details, IpAddress)
    VALUES ((SELECT SuperAdminId FROM Central.SuperAdmin WHERE UserName = @UserName), LEFT(@UserName, 50), @Action, @SchoolCode, LEFT(@Details, 500), @IpAddress);
    SET @Result = 'OK';
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       AMC BILLING (v2)
  Central.VendorProfile : the seller printed on every AMC invoice (one row): name, address, GSTIN, state, bank, UPI,
                          invoice prefix, default GST rate, SAC code, terms.
  Central.SchoolBilling : the buyer details of each school (billing name, address, GSTIN, state / state code).
                          Same state code as the vendor = CGST + SGST; another state = IGST.
  Central.AmcInvoice    : every invoice issued (school-wise history). Seller / buyer details are kept as they were
                          on the invoice date (JSON), so later edits never change an issued invoice.
                          Number: <prefix>/<financial year>/<0001>, e.g. AMC/2026-27/0001. Cancelled ones stay.
  Central.AmcDocument   : files kept against an AMC period: payment receipt, invoice copy, purchase order, other.
                          A payment receipt marks the period "Payment Received" (to verify) - it never opens access.
============================================================================================================*/
IF OBJECT_ID(N'[Central].[VendorProfile]', N'U') IS NULL
BEGIN
    CREATE TABLE [Central].[VendorProfile]
    (
        VendorProfileId     TINYINT         NOT NULL   CONSTRAINT DF__VendorProfile__Id DEFAULT 1,
        CompanyName         NVARCHAR(200)   NOT NULL,
        Address             NVARCHAR(500)   NULL,
        Gstin               NVARCHAR(15)    NULL,
        Pan                 NVARCHAR(10)    NULL,
        StateName           NVARCHAR(60)    NULL,
        StateCode           CHAR(2)         NULL,
        Phone               NVARCHAR(30)    NULL,
        Email               NVARCHAR(150)   NULL,
        BankName            NVARCHAR(100)   NULL,
        BankAccountName     NVARCHAR(150)   NULL,
        BankAccountNo       NVARCHAR(30)    NULL,
        BankIfsc            NVARCHAR(15)    NULL,
        UpiId               NVARCHAR(100)   NULL,
        InvoicePrefix       NVARCHAR(10)    NOT NULL   CONSTRAINT DF__VendorProfile__Prefix DEFAULT N'AMC',
        DefaultGstRate      DECIMAL(5,2)    NOT NULL   CONSTRAINT DF__VendorProfile__Gst DEFAULT 18,
        SacCode             NVARCHAR(10)    NULL,
        DefaultAmcAmount    DECIMAL(12,2)   NULL,
        PaymentTermsDays    SMALLINT        NOT NULL   CONSTRAINT DF__VendorProfile__Terms DEFAULT 15,
        InvoiceNotes        NVARCHAR(1000)  NULL,
        ModifiedBy          NVARCHAR(100)   NULL,
        ModifiedDateTime    DATETIME        NULL,
        CONSTRAINT  PK__VendorProfile__Id    PRIMARY KEY (VendorProfileId),
        CONSTRAINT  CK__VendorProfile__One   CHECK (VendorProfileId = 1),
        CONSTRAINT  CK__VendorProfile__Gst   CHECK (DefaultGstRate BETWEEN 0 AND 28)
    )
END
GO
IF NOT EXISTS (SELECT 1 FROM Central.VendorProfile)
    INSERT INTO Central.VendorProfile (VendorProfileId, CompanyName, InvoiceNotes)
    VALUES (1, N'Your Company Name', N'Annual Maintenance Contract for the School ERP application. Access continues on receipt of payment.');
GO

IF OBJECT_ID(N'[Central].[SchoolBilling]', N'U') IS NULL
BEGIN
    CREATE TABLE [Central].[SchoolBilling]
    (
        SchoolId            INT             NOT NULL,
        BillingName         NVARCHAR(200)   NULL,
        Address             NVARCHAR(500)   NULL,
        Gstin               NVARCHAR(15)    NULL,
        StateName           NVARCHAR(60)    NULL,
        StateCode           CHAR(2)         NULL,
        ContactPerson       NVARCHAR(100)   NULL,
        Email               NVARCHAR(150)   NULL,
        MobileNo            NVARCHAR(20)    NULL,
        ModifiedBy          NVARCHAR(100)   NULL,
        ModifiedDateTime    DATETIME        NULL,
        CONSTRAINT  PK__SchoolBilling__SchoolId PRIMARY KEY (SchoolId),
        CONSTRAINT  FK__SchoolBilling__SchoolId FOREIGN KEY (SchoolId) REFERENCES Central.SchoolMaster(SchoolId)
    )
END
GO

IF OBJECT_ID(N'[Central].[AmcInvoice]', N'U') IS NULL
BEGIN
    CREATE TABLE [Central].[AmcInvoice]
    (
        AmcInvoiceId        INT             NOT NULL   IDENTITY(1,1),
        SchoolAmcId         INT             NOT NULL,
        SchoolId            INT             NOT NULL,
        InvoiceNo           NVARCHAR(30)    NOT NULL,
        InvoiceDate         DATE            NOT NULL,
        DueDate             DATE            NULL,
        FinancialYear       NVARCHAR(7)     NOT NULL,      -- 2026-27
        SequenceNo          INT             NOT NULL,
        PeriodStart         DATE            NOT NULL,
        PeriodEnd           DATE            NOT NULL,
        Amount              DECIMAL(12,2)   NOT NULL,
        GstRate             DECIMAL(5,2)    NOT NULL,
        TaxMode             NVARCHAR(10)    NOT NULL,
        CgstAmount          DECIMAL(12,2)   NOT NULL,
        SgstAmount          DECIMAL(12,2)   NOT NULL,
        IgstAmount          DECIMAL(12,2)   NOT NULL,
        TotalAmount         DECIMAL(12,2)   NOT NULL,
        SellerJson          NVARCHAR(MAX)   NOT NULL,
        BuyerJson           NVARCHAR(MAX)   NOT NULL,
        InvoiceStatus       NVARCHAR(20)    NOT NULL   CONSTRAINT DF__AmcInvoice__Status DEFAULT N'Issued',
        CancelReason        NVARCHAR(300)   NULL,
        CreatedBy           NVARCHAR(100)   NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   CONSTRAINT DF__AmcInvoice__Created DEFAULT GETDATE(),
        CancelledBy         NVARCHAR(100)   NULL,
        CancelledDateTime   DATETIME        NULL,
        CONSTRAINT  PK__AmcInvoice__Id         PRIMARY KEY (AmcInvoiceId),
        CONSTRAINT  UK__AmcInvoice__No         UNIQUE NONCLUSTERED (InvoiceNo),
        CONSTRAINT  CK__AmcInvoice__Status     CHECK (InvoiceStatus IN (N'Issued', N'Cancelled')),
        CONSTRAINT  FK__AmcInvoice__SchoolAmc  FOREIGN KEY (SchoolAmcId) REFERENCES Central.SchoolAmc(SchoolAmcId),
        CONSTRAINT  FK__AmcInvoice__SchoolId   FOREIGN KEY (SchoolId) REFERENCES Central.SchoolMaster(SchoolId)
    )
END
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX__AmcInvoice__OneIssued' AND object_id = OBJECT_ID(N'Central.AmcInvoice'))
    CREATE UNIQUE NONCLUSTERED INDEX UX__AmcInvoice__OneIssued ON Central.AmcInvoice (SchoolAmcId) WHERE InvoiceStatus = N'Issued';
GO

IF OBJECT_ID(N'[Central].[AmcDocument]', N'U') IS NULL
BEGIN
    CREATE TABLE [Central].[AmcDocument]
    (
        AmcDocumentId       INT             NOT NULL   IDENTITY(1,1),
        SchoolAmcId         INT             NOT NULL,
        SchoolId            INT             NOT NULL,
        DocumentType        NVARCHAR(30)    NOT NULL,      -- PaymentReceipt / InvoiceCopy / PurchaseOrder / Other
        FileName            NVARCHAR(255)   NOT NULL,
        FilePath            NVARCHAR(500)   NOT NULL,
        ContentType         NVARCHAR(50)    NOT NULL,
        SizeBytes           INT             NOT NULL,
        Remarks             NVARCHAR(300)   NULL,
        IsActive            BIT             NOT NULL   CONSTRAINT DF__AmcDocument__Active DEFAULT 1,
        UploadedBy          NVARCHAR(100)   NOT NULL,
        UploadedDateTime    DATETIME        NOT NULL   CONSTRAINT DF__AmcDocument__Uploaded DEFAULT GETDATE(),
        CONSTRAINT  PK__AmcDocument__Id        PRIMARY KEY (AmcDocumentId),
        CONSTRAINT  CK__AmcDocument__Type      CHECK (DocumentType IN (N'PaymentReceipt', N'InvoiceCopy', N'PurchaseOrder', N'Other')),
        CONSTRAINT  FK__AmcDocument__SchoolAmc FOREIGN KEY (SchoolAmcId) REFERENCES Central.SchoolAmc(SchoolAmcId),
        CONSTRAINT  FK__AmcDocument__SchoolId  FOREIGN KEY (SchoolId) REFERENCES Central.SchoolMaster(SchoolId)
    )
END
GO

/* ---------------- seller ---------------- */
IF OBJECT_ID(N'Central.FetchVendorProfile', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Central.FetchVendorProfile AS SELECT 1'
GO
ALTER PROCEDURE [Central].[FetchVendorProfile]
AS
BEGIN
    SET NOCOUNT ON;
    SELECT VendorProfileId, CompanyName, Address, Gstin, Pan, StateName, StateCode, Phone, Email, BankName, BankAccountName, BankAccountNo,
           BankIfsc, UpiId, InvoicePrefix, DefaultGstRate, SacCode, DefaultAmcAmount, PaymentTermsDays, InvoiceNotes, ModifiedBy, ModifiedDateTime
    FROM Central.VendorProfile WHERE VendorProfileId = 1;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Central.MergeVendorProfile', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Central.MergeVendorProfile AS SELECT 1'
GO
ALTER PROCEDURE [Central].[MergeVendorProfile]
(
      @CompanyName NVARCHAR(200), @Address NVARCHAR(500) = NULL, @Gstin NVARCHAR(15) = NULL, @Pan NVARCHAR(10) = NULL
    , @StateName NVARCHAR(60) = NULL, @StateCode CHAR(2) = NULL, @Phone NVARCHAR(30) = NULL, @Email NVARCHAR(150) = NULL
    , @BankName NVARCHAR(100) = NULL, @BankAccountName NVARCHAR(150) = NULL, @BankAccountNo NVARCHAR(30) = NULL, @BankIfsc NVARCHAR(15) = NULL
    , @UpiId NVARCHAR(100) = NULL, @InvoicePrefix NVARCHAR(10), @DefaultGstRate DECIMAL(5,2), @SacCode NVARCHAR(10) = NULL
    , @DefaultAmcAmount DECIMAL(12,2) = NULL, @PaymentTermsDays SMALLINT = 15, @InvoiceNotes NVARCHAR(1000) = NULL
    , @CreatedBy NVARCHAR(100), @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @Gstin = UPPER(NULLIF(LTRIM(RTRIM(@Gstin)), N''));
    SET @StateCode = NULLIF(LTRIM(RTRIM(@StateCode)), N'');
    IF ISNULL(LTRIM(RTRIM(@CompanyName)), N'') = N''
    BEGIN SET @Result = 'Company name is required.'; RETURN 1; END
    IF @Gstin IS NOT NULL AND (LEN(@Gstin) <> 15 OR @Gstin NOT LIKE N'[0-9][0-9][A-Z][A-Z][A-Z][A-Z][A-Z][0-9][0-9][0-9][0-9][A-Z][1-9A-Z]Z[0-9A-Z]')
    BEGIN SET @Result = 'GSTIN must be 15 characters, e.g. 33ABCDE1234F1Z5.'; RETURN 1; END
    IF @StateCode IS NOT NULL AND @StateCode NOT LIKE N'[0-9][0-9]'
    BEGIN SET @Result = 'State code is two digits, e.g. 33 for Tamil Nadu.'; RETURN 1; END
    IF @Gstin IS NOT NULL AND @StateCode IS NOT NULL AND LEFT(@Gstin, 2) <> @StateCode
    BEGIN SET @Result = 'The first two digits of the GSTIN must be the state code.'; RETURN 1; END
    IF ISNULL(@DefaultGstRate, -1) NOT BETWEEN 0 AND 28
    BEGIN SET @Result = 'GST rate must be between 0 and 28 %.'; RETURN 1; END
    IF ISNULL(LTRIM(RTRIM(@InvoicePrefix)), N'') = N'' OR @InvoicePrefix LIKE N'%[^A-Za-z0-9-]%'
    BEGIN SET @Result = 'Invoice prefix: letters, digits or - only.'; RETURN 1; END
    IF ISNULL(@PaymentTermsDays, 0) NOT BETWEEN 0 AND 365
    BEGIN SET @Result = 'Payment terms: 0 to 365 days.'; RETURN 1; END

    UPDATE Central.VendorProfile SET CompanyName = LTRIM(RTRIM(@CompanyName)), Address = NULLIF(@Address, N''), Gstin = @Gstin,
        Pan = UPPER(NULLIF(@Pan, N'')), StateName = NULLIF(@StateName, N''), StateCode = @StateCode, Phone = NULLIF(@Phone, N''),
        Email = NULLIF(@Email, N''), BankName = NULLIF(@BankName, N''), BankAccountName = NULLIF(@BankAccountName, N''),
        BankAccountNo = NULLIF(@BankAccountNo, N''), BankIfsc = UPPER(NULLIF(@BankIfsc, N'')), UpiId = NULLIF(@UpiId, N''),
        InvoicePrefix = UPPER(LTRIM(RTRIM(@InvoicePrefix))), DefaultGstRate = @DefaultGstRate, SacCode = NULLIF(@SacCode, N''),
        DefaultAmcAmount = @DefaultAmcAmount, PaymentTermsDays = @PaymentTermsDays, InvoiceNotes = NULLIF(@InvoiceNotes, N''),
        ModifiedBy = @CreatedBy, ModifiedDateTime = GETDATE()
    WHERE VendorProfileId = 1;
    INSERT INTO Central.AmcAudit (UserName, Action, Details) VALUES (@CreatedBy, N'InvoiceSettings', LTRIM(RTRIM(@CompanyName)));
    SET @Result = 'Invoice settings saved.';
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/* ---------------- school details (name + billing) ---------------- */
IF OBJECT_ID(N'Central.FetchSchoolDetails', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Central.FetchSchoolDetails AS SELECT 1'
GO
ALTER PROCEDURE [Central].[FetchSchoolDetails] ( @SchoolCode NVARCHAR(20) )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT S.SchoolId, S.SchoolCode, S.SchoolName, S.HostingType, S.IsActive, S.CreatedDateTime AS RegisteredOn,
           ISNULL(B.BillingName, S.SchoolName) AS BillingName, ISNULL(B.Address, S.Address) AS Address, B.Gstin, B.StateName, B.StateCode,
           B.ContactPerson, ISNULL(B.Email, S.Email) AS Email, ISNULL(B.MobileNo, S.MobileNo) AS MobileNo
    FROM Central.SchoolMaster S
    LEFT JOIN Central.SchoolBilling B ON B.SchoolId = S.SchoolId
    WHERE S.SchoolCode = UPPER(LTRIM(RTRIM(@SchoolCode)));
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Central.MergeSchoolDetails', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Central.MergeSchoolDetails AS SELECT 1'
GO
ALTER PROCEDURE [Central].[MergeSchoolDetails]
(
      @SchoolCode NVARCHAR(20), @SchoolName NVARCHAR(200), @BillingName NVARCHAR(200) = NULL, @Address NVARCHAR(500) = NULL
    , @Gstin NVARCHAR(15) = NULL, @StateName NVARCHAR(60) = NULL, @StateCode CHAR(2) = NULL, @ContactPerson NVARCHAR(100) = NULL
    , @Email NVARCHAR(150) = NULL, @MobileNo NVARCHAR(20) = NULL, @CreatedBy NVARCHAR(100), @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @SchoolId INT = (SELECT SchoolId FROM Central.SchoolMaster WHERE SchoolCode = UPPER(LTRIM(RTRIM(@SchoolCode))));
    SET @Gstin = UPPER(NULLIF(LTRIM(RTRIM(@Gstin)), N''));
    SET @StateCode = NULLIF(LTRIM(RTRIM(@StateCode)), N'');
    SET @SchoolName = LTRIM(RTRIM(@SchoolName));
    IF @SchoolId IS NULL BEGIN SET @Result = 'School not found.'; RETURN 1; END
    IF ISNULL(@SchoolName, N'') = N'' BEGIN SET @Result = 'School name is required.'; RETURN 1; END
    IF @Gstin IS NOT NULL AND (LEN(@Gstin) <> 15 OR @Gstin NOT LIKE N'[0-9][0-9][A-Z][A-Z][A-Z][A-Z][A-Z][0-9][0-9][0-9][0-9][A-Z][1-9A-Z]Z[0-9A-Z]')
    BEGIN SET @Result = 'GSTIN must be 15 characters, e.g. 33ABCDE1234F1Z5.'; RETURN 1; END
    IF @StateCode IS NOT NULL AND @StateCode NOT LIKE N'[0-9][0-9]'
    BEGIN SET @Result = 'State code is two digits, e.g. 33 for Tamil Nadu.'; RETURN 1; END
    IF @Gstin IS NOT NULL AND @StateCode IS NOT NULL AND LEFT(@Gstin, 2) <> @StateCode
    BEGIN SET @Result = 'The first two digits of the GSTIN must be the state code.'; RETURN 1; END

    SET XACT_ABORT ON;
    BEGIN TRAN;
    UPDATE Central.SchoolMaster SET SchoolName = @SchoolName, ModifiedDateTime = GETDATE() WHERE SchoolId = @SchoolId;
    IF EXISTS (SELECT 1 FROM Central.SchoolBilling WHERE SchoolId = @SchoolId)
        UPDATE Central.SchoolBilling SET BillingName = NULLIF(@BillingName, N''), Address = NULLIF(@Address, N''), Gstin = @Gstin,
            StateName = NULLIF(@StateName, N''), StateCode = @StateCode, ContactPerson = NULLIF(@ContactPerson, N''),
            Email = NULLIF(@Email, N''), MobileNo = NULLIF(@MobileNo, N''), ModifiedBy = @CreatedBy, ModifiedDateTime = GETDATE()
        WHERE SchoolId = @SchoolId;
    ELSE
        INSERT INTO Central.SchoolBilling (SchoolId, BillingName, Address, Gstin, StateName, StateCode, ContactPerson, Email, MobileNo, ModifiedBy, ModifiedDateTime)
        VALUES (@SchoolId, NULLIF(@BillingName, N''), NULLIF(@Address, N''), @Gstin, NULLIF(@StateName, N''), @StateCode,
                NULLIF(@ContactPerson, N''), NULLIF(@Email, N''), NULLIF(@MobileNo, N''), @CreatedBy, GETDATE());
    INSERT INTO Central.AmcAudit (UserName, Action, SchoolCode, Details) VALUES (@CreatedBy, N'SchoolDetails', UPPER(@SchoolCode), @SchoolName);
    COMMIT TRAN;
    SET @Result = 'School details saved.';
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/* ---------------- AMC periods ---------------- */
IF OBJECT_ID(N'Central.FetchAmcRecords', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Central.FetchAmcRecords AS SELECT 1'
GO
-- EXEC Central.FetchAmcRecords                          (every school, for the reports)
-- EXEC Central.FetchAmcRecords @SchoolCode = N'SCH00001'
ALTER PROCEDURE [Central].[FetchAmcRecords] ( @SchoolCode NVARCHAR(20) = NULL, @SchoolAmcId INT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT A.SchoolAmcId, S.SchoolCode, S.SchoolName, A.LicenceNo, A.AmcType, A.PurchaseDate, A.AmcStartDate, A.AmcExpiryDate,
           A.Amount, A.GstRate, A.TaxMode, A.CgstAmount, A.SgstAmount, A.IgstAmount, A.TotalAmount,
           A.PaymentStatus, A.RenewalStatus, A.InvoiceNo, A.InvoiceDate, A.PaidOn, A.PaymentMode, A.PaymentReference, A.AmountReceived,
           A.VerifiedBy, A.VerifiedDateTime, A.Remarks, A.CancelReason, A.IsCurrent, A.LicenceToken,
           A.CreatedBy, A.CreatedDateTime, A.ModifiedBy, A.ModifiedDateTime,
           I.AmcInvoiceId, I.DueDate AS InvoiceDueDate,
           (SELECT COUNT(1) FROM Central.AmcDocument D WHERE D.SchoolAmcId = A.SchoolAmcId AND D.IsActive = 1) AS DocumentCount,
           (SELECT COUNT(1) FROM Central.AmcDocument D WHERE D.SchoolAmcId = A.SchoolAmcId AND D.IsActive = 1 AND D.DocumentType = N'PaymentReceipt') AS ReceiptCount
    FROM Central.SchoolAmc A
    INNER JOIN Central.SchoolMaster S ON S.SchoolId = A.SchoolId
    LEFT JOIN Central.AmcInvoice I ON I.SchoolAmcId = A.SchoolAmcId AND I.InvoiceStatus = N'Issued'
    WHERE (@SchoolCode IS NULL OR S.SchoolCode = UPPER(LTRIM(RTRIM(@SchoolCode))))
      AND (@SchoolAmcId IS NULL OR A.SchoolAmcId = @SchoolAmcId)
    ORDER BY S.SchoolName, A.AmcStartDate DESC, A.SchoolAmcId DESC;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Central.MergeAmcRecord', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Central.MergeAmcRecord AS SELECT 1'
GO
/* Adds (@EditId = 0) or edits an AMC period. Taxes and total are worked out here:
     Intra: CGST = SGST = Amount x Rate / 2 %;  Inter: IGST = Amount x Rate %;  Total = Amount + taxes.
   A new period starts as Draft / payment Pending and does not change access.
   Dates and amounts are locked once an invoice is issued (cancel the invoice first). A paid period may still have its
   dates corrected; the API then passes a newly signed @LicenceToken. */
ALTER PROCEDURE [Central].[MergeAmcRecord]
(
      @EditId          INT = 0
    , @SchoolCode      NVARCHAR(20)
    , @AmcStartDate    DATE
    , @AmcExpiryDate   DATE
    , @Amount          DECIMAL(12,2)
    , @GstRate         DECIMAL(5,2)
    , @TaxMode         NVARCHAR(10)
    , @Remarks         NVARCHAR(500) = NULL
    , @LicenceToken    NVARCHAR(2000) = NULL
    , @CreatedBy       NVARCHAR(100)
    , @SchoolAmcId     INT = NULL OUTPUT
    , @Result          NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @SchoolId INT = (SELECT SchoolId FROM Central.SchoolMaster WHERE SchoolCode = UPPER(LTRIM(RTRIM(@SchoolCode))));
    SET @EditId = ISNULL(@EditId, 0);
    IF @SchoolId IS NULL BEGIN SET @Result = 'School not found.'; RETURN 1; END
    IF @AmcExpiryDate IS NULL OR @AmcStartDate IS NULL OR @AmcExpiryDate <= @AmcStartDate
    BEGIN SET @Result = 'AMC expiry date must be after the start date.'; RETURN 1; END
    IF DATEDIFF(DAY, @AmcStartDate, @AmcExpiryDate) > 1830
    BEGIN SET @Result = 'An AMC period can be at most 5 years.'; RETURN 1; END
    IF ISNULL(@Amount, -1) < 0 BEGIN SET @Result = 'AMC amount is required (0 or more).'; RETURN 1; END
    IF ISNULL(@GstRate, -1) NOT BETWEEN 0 AND 28 BEGIN SET @Result = 'GST rate must be between 0 and 28 %.'; RETURN 1; END
    IF ISNULL(@TaxMode, N'') NOT IN (N'Intra', N'Inter') BEGIN SET @Result = 'Tax type must be CGST + SGST or IGST.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM Central.SchoolAmc X WHERE X.SchoolId = @SchoolId AND X.SchoolAmcId <> @EditId AND X.RenewalStatus <> N'Cancelled' AND (X.PaymentStatus <> N'Paid' OR X.IsCurrent = 1)
               AND X.AmcStartDate <= @AmcExpiryDate AND X.AmcExpiryDate >= @AmcStartDate)
    BEGIN
        SELECT TOP 1 @Result = CONCAT('The dates overlap another AMC period of this school (', CONVERT(NVARCHAR(10), X.AmcStartDate, 103), ' - ',
                                      CONVERT(NVARCHAR(10), X.AmcExpiryDate, 103), ').')
        FROM Central.SchoolAmc X WHERE X.SchoolId = @SchoolId AND X.SchoolAmcId <> @EditId AND X.RenewalStatus <> N'Cancelled' AND (X.PaymentStatus <> N'Paid' OR X.IsCurrent = 1)
          AND X.AmcStartDate <= @AmcExpiryDate AND X.AmcExpiryDate >= @AmcStartDate;
        RETURN 1;
    END

    DECLARE @Cgst DECIMAL(12,2) = CASE WHEN @TaxMode = N'Intra' THEN ROUND(@Amount * @GstRate / 200, 2) ELSE 0 END;
    DECLARE @Igst DECIMAL(12,2) = CASE WHEN @TaxMode = N'Inter' THEN ROUND(@Amount * @GstRate / 100, 2) ELSE 0 END;
    DECLARE @Total DECIMAL(12,2) = @Amount + @Cgst * 2 + @Igst;

    IF @EditId = 0
    BEGIN
        DECLARE @First DATE = (SELECT MIN(PurchaseDate) FROM Central.SchoolAmc WHERE SchoolId = @SchoolId AND RenewalStatus <> N'Cancelled');
        INSERT INTO Central.SchoolAmc (SchoolId, LicenceNo, PurchaseDate, AmcStartDate, AmcExpiryDate, PaymentStatus, Amount, GstRate, TaxMode,
                                       CgstAmount, SgstAmount, IgstAmount, TotalAmount, Remarks, IsCurrent, CreatedBy, RenewalStatus, AmcType)
        VALUES (@SchoolId, CONCAT(N'AMC-', UPPER(@SchoolCode), N'-', FORMAT(@AmcStartDate, 'yyyyMMdd'), N'-', FORMAT(GETDATE(), 'HHmmss')),
                CASE WHEN @First IS NULL OR @First > @AmcStartDate THEN @AmcStartDate ELSE @First END, @AmcStartDate, @AmcExpiryDate, N'Pending',
                @Amount, @GstRate, @TaxMode, @Cgst, @Cgst, @Igst, @Total, NULLIF(@Remarks, N''), 0, @CreatedBy, N'Draft',
                CASE WHEN EXISTS (SELECT 1 FROM Central.SchoolAmc X WHERE X.SchoolId = @SchoolId AND X.RenewalStatus <> N'Cancelled') THEN N'Renewal' ELSE N'New' END);
        SET @SchoolAmcId = SCOPE_IDENTITY();
        INSERT INTO Central.AmcAudit (UserName, Action, SchoolCode, Details)
        VALUES (@CreatedBy, N'NewAmc', UPPER(@SchoolCode), CONCAT(CONVERT(NVARCHAR(10), @AmcStartDate, 103), ' - ', CONVERT(NVARCHAR(10), @AmcExpiryDate, 103), ', total ', @Total));
        SET @Result = CONCAT('AMC period saved (', CONVERT(NVARCHAR(10), @AmcStartDate, 103), ' - ', CONVERT(NVARCHAR(10), @AmcExpiryDate, 103),
                             '). Generate the invoice next; access changes only after the payment is verified.');
        RETURN 0;
    END

    DECLARE @Status NVARCHAR(20), @Renewal NVARCHAR(30), @Start DATE, @End DATE, @OldAmount DECIMAL(12,2), @OldRate DECIMAL(5,2), @OldMode NVARCHAR(10);
    SELECT @Status = PaymentStatus, @Renewal = RenewalStatus, @Start = AmcStartDate, @End = AmcExpiryDate, @OldAmount = Amount, @OldRate = GstRate, @OldMode = TaxMode
    FROM Central.SchoolAmc WHERE SchoolAmcId = @EditId AND SchoolId = @SchoolId;
    IF @Status IS NULL BEGIN SET @Result = 'AMC period not found.'; RETURN 1; END
    IF @Renewal = N'Cancelled' BEGIN SET @Result = 'A cancelled AMC period cannot be edited.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM Central.AmcInvoice WHERE SchoolAmcId = @EditId AND InvoiceStatus = N'Issued')
       AND (@Start <> @AmcStartDate OR @End <> @AmcExpiryDate OR ISNULL(@OldAmount, -1) <> @Amount OR ISNULL(@OldRate, -1) <> @GstRate OR ISNULL(@OldMode, N'') <> @TaxMode)
    BEGIN SET @Result = 'An invoice is issued for this period: cancel the invoice before changing the dates or amounts.'; RETURN 1; END
    IF @Status = N'Paid' AND (@Start <> @AmcStartDate OR @End <> @AmcExpiryDate) AND ISNULL(@LicenceToken, N'') = N''
    BEGIN SET @Result = 'Changing the dates of a paid AMC needs a newly signed licence.'; RETURN 1; END

    UPDATE Central.SchoolAmc SET AmcStartDate = @AmcStartDate, AmcExpiryDate = @AmcExpiryDate,
        PurchaseDate = CASE WHEN PurchaseDate > @AmcStartDate THEN @AmcStartDate ELSE PurchaseDate END,
        Amount = @Amount, GstRate = @GstRate, TaxMode = @TaxMode, CgstAmount = @Cgst, SgstAmount = @Cgst, IgstAmount = @Igst, TotalAmount = @Total,
        Remarks = NULLIF(@Remarks, N''), LicenceToken = CASE WHEN @Status = N'Paid' AND ISNULL(@LicenceToken, N'') <> N'' THEN @LicenceToken ELSE LicenceToken END,
        ModifiedBy = @CreatedBy, ModifiedDateTime = GETDATE()
    WHERE SchoolAmcId = @EditId;
    INSERT INTO Central.AmcAudit (UserName, Action, SchoolCode, Details)
    VALUES (@CreatedBy, N'EditAmc', UPPER(@SchoolCode), CONCAT('AMC #', @EditId, ': ', CONVERT(NVARCHAR(10), @AmcStartDate, 103), ' - ', CONVERT(NVARCHAR(10), @AmcExpiryDate, 103), ', total ', @Total));
    SET @SchoolAmcId = @EditId;
    SET @Result = 'AMC period updated.';
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

IF OBJECT_ID(N'Central.MergeAmcCancel', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Central.MergeAmcCancel AS SELECT 1'
GO
-- Cancels an AMC period that is not paid (the school did not renew, or it was entered by mistake), and its invoice.
ALTER PROCEDURE [Central].[MergeAmcCancel] ( @SchoolAmcId INT, @Reason NVARCHAR(300), @CreatedBy NVARCHAR(100), @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Status NVARCHAR(20), @Code NVARCHAR(20);
    SELECT @Status = A.PaymentStatus, @Code = S.SchoolCode FROM Central.SchoolAmc A INNER JOIN Central.SchoolMaster S ON S.SchoolId = A.SchoolId
    WHERE A.SchoolAmcId = @SchoolAmcId AND A.RenewalStatus <> N'Cancelled';
    IF @Status IS NULL BEGIN SET @Result = 'AMC period not found or already cancelled.'; RETURN 1; END
    IF @Status = N'Paid' BEGIN SET @Result = 'A paid AMC period cannot be cancelled.'; RETURN 1; END
    IF ISNULL(LTRIM(RTRIM(@Reason)), N'') = N'' BEGIN SET @Result = 'Give the reason for cancelling.'; RETURN 1; END
    SET XACT_ABORT ON;
    BEGIN TRAN;
    UPDATE Central.AmcInvoice SET InvoiceStatus = N'Cancelled', CancelReason = @Reason, CancelledBy = @CreatedBy, CancelledDateTime = GETDATE()
    WHERE SchoolAmcId = @SchoolAmcId AND InvoiceStatus = N'Issued';
    UPDATE Central.SchoolAmc SET RenewalStatus = N'Cancelled', CancelReason = @Reason, InvoiceNo = NULL, InvoiceDate = NULL, ModifiedBy = @CreatedBy, ModifiedDateTime = GETDATE()
    WHERE SchoolAmcId = @SchoolAmcId;
    INSERT INTO Central.AmcAudit (UserName, Action, SchoolCode, Details) VALUES (@CreatedBy, N'CancelAmc', @Code, CONCAT('AMC #', @SchoolAmcId, ': ', @Reason));
    COMMIT TRAN;
    SET @Result = 'AMC period cancelled.';
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/* ---------------- invoices ---------------- */
IF OBJECT_ID(N'Central.MergeAmcInvoice', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Central.MergeAmcInvoice AS SELECT 1'
GO
/* @Action = Generate: issues the next number of the financial year and keeps the seller / buyer details (JSON).
   @Action = Cancel  : cancels an issued invoice (@AmcInvoiceId) with a reason; the period goes back to Draft unless paid. */
ALTER PROCEDURE [Central].[MergeAmcInvoice]
(
      @Action        NVARCHAR(10)
    , @SchoolAmcId   INT = NULL
    , @AmcInvoiceId  INT = NULL OUTPUT
    , @InvoiceDate   DATE = NULL
    , @SellerJson    NVARCHAR(MAX) = NULL
    , @BuyerJson     NVARCHAR(MAX) = NULL
    , @Reason        NVARCHAR(300) = NULL
    , @CreatedBy     NVARCHAR(100)
    , @InvoiceNo     NVARCHAR(30) = NULL OUTPUT
    , @Result        NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;
    IF @Action = N'Cancel'
    BEGIN
        DECLARE @CAmc INT, @CCode NVARCHAR(20), @CNo NVARCHAR(30);
        SELECT @CAmc = I.SchoolAmcId, @CCode = S.SchoolCode, @CNo = I.InvoiceNo FROM Central.AmcInvoice I INNER JOIN Central.SchoolMaster S ON S.SchoolId = I.SchoolId
        WHERE I.AmcInvoiceId = @AmcInvoiceId AND I.InvoiceStatus = N'Issued';
        IF @CAmc IS NULL BEGIN SET @Result = 'Invoice not found or already cancelled.'; RETURN 1; END
        IF ISNULL(LTRIM(RTRIM(@Reason)), N'') = N'' BEGIN SET @Result = 'Give the reason for cancelling the invoice.'; RETURN 1; END
        BEGIN TRAN;
        UPDATE Central.AmcInvoice SET InvoiceStatus = N'Cancelled', CancelReason = @Reason, CancelledBy = @CreatedBy, CancelledDateTime = GETDATE() WHERE AmcInvoiceId = @AmcInvoiceId;
        UPDATE Central.SchoolAmc SET InvoiceNo = NULL, InvoiceDate = NULL,
               RenewalStatus = CASE WHEN PaymentStatus = N'Paid' THEN RenewalStatus WHEN PaymentStatus = N'Received' THEN N'Payment Received' ELSE N'Draft' END,
               ModifiedBy = @CreatedBy, ModifiedDateTime = GETDATE()
        WHERE SchoolAmcId = @CAmc;
        INSERT INTO Central.AmcAudit (UserName, Action, SchoolCode, Details) VALUES (@CreatedBy, N'CancelInvoice', @CCode, CONCAT(@CNo, ': ', @Reason));
        COMMIT TRAN;
        SET @InvoiceNo = @CNo;
        SET @Result = CONCAT('Invoice ', @CNo, ' cancelled.');
        RETURN 0;
    END

    DECLARE @SchoolId INT, @Code NVARCHAR(20), @Renewal NVARCHAR(30), @Amount DECIMAL(12,2), @Rate DECIMAL(5,2), @Mode NVARCHAR(10),
            @Cgst DECIMAL(12,2), @Sgst DECIMAL(12,2), @Igst DECIMAL(12,2), @Total DECIMAL(12,2), @Start DATE, @End DATE;
    SELECT @SchoolId = A.SchoolId, @Code = S.SchoolCode, @Renewal = A.RenewalStatus, @Amount = A.Amount, @Rate = A.GstRate, @Mode = A.TaxMode,
           @Cgst = A.CgstAmount, @Sgst = A.SgstAmount, @Igst = A.IgstAmount, @Total = A.TotalAmount, @Start = A.AmcStartDate, @End = A.AmcExpiryDate
    FROM Central.SchoolAmc A INNER JOIN Central.SchoolMaster S ON S.SchoolId = A.SchoolId WHERE A.SchoolAmcId = @SchoolAmcId;
    IF @SchoolId IS NULL BEGIN SET @Result = 'AMC period not found.'; RETURN 1; END
    IF @Renewal = N'Cancelled' BEGIN SET @Result = 'The AMC period is cancelled.'; RETURN 1; END
    IF @Amount IS NULL OR @Rate IS NULL OR @Mode IS NULL OR @Total IS NULL BEGIN SET @Result = 'Enter the AMC amount and GST first (Edit).'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM Central.AmcInvoice WHERE SchoolAmcId = @SchoolAmcId AND InvoiceStatus = N'Issued')
    BEGIN SET @Result = 'An invoice is already issued for this period. Cancel it to issue a new one.'; RETURN 1; END
    SET @InvoiceDate = ISNULL(@InvoiceDate, CAST(GETDATE() AS DATE));
    IF @InvoiceDate > CAST(GETDATE() AS DATE) BEGIN SET @Result = 'Invoice date cannot be in the future.'; RETURN 1; END

    DECLARE @FyStart INT = CASE WHEN MONTH(@InvoiceDate) >= 4 THEN YEAR(@InvoiceDate) ELSE YEAR(@InvoiceDate) - 1 END;
    DECLARE @Fy NVARCHAR(7) = CONCAT(@FyStart, '-', RIGHT(CONCAT('0', (@FyStart + 1) % 100), 2));
    DECLARE @Prefix NVARCHAR(10) = ISNULL((SELECT InvoicePrefix FROM Central.VendorProfile WHERE VendorProfileId = 1), N'AMC');
    DECLARE @Terms SMALLINT = ISNULL((SELECT PaymentTermsDays FROM Central.VendorProfile WHERE VendorProfileId = 1), 15);
    BEGIN TRAN;
    DECLARE @Seq INT = ISNULL((SELECT MAX(SequenceNo) FROM Central.AmcInvoice WITH (UPDLOCK, HOLDLOCK) WHERE FinancialYear = @Fy), 0) + 1;
    SET @InvoiceNo = CONCAT(@Prefix, N'/', @Fy, N'/', RIGHT(CONCAT('000', @Seq), 4));
    INSERT INTO Central.AmcInvoice (SchoolAmcId, SchoolId, InvoiceNo, InvoiceDate, DueDate, FinancialYear, SequenceNo, PeriodStart, PeriodEnd,
                                    Amount, GstRate, TaxMode, CgstAmount, SgstAmount, IgstAmount, TotalAmount, SellerJson, BuyerJson, CreatedBy)
    VALUES (@SchoolAmcId, @SchoolId, @InvoiceNo, @InvoiceDate, DATEADD(DAY, @Terms, @InvoiceDate), @Fy, @Seq, @Start, @End,
            @Amount, @Rate, @Mode, @Cgst, @Sgst, @Igst, @Total, ISNULL(@SellerJson, N'{}'), ISNULL(@BuyerJson, N'{}'), @CreatedBy);
    SET @AmcInvoiceId = SCOPE_IDENTITY();
    UPDATE Central.SchoolAmc SET InvoiceNo = @InvoiceNo, InvoiceDate = @InvoiceDate,
           RenewalStatus = CASE WHEN RenewalStatus = N'Draft' THEN N'Invoiced' ELSE RenewalStatus END, ModifiedBy = @CreatedBy, ModifiedDateTime = GETDATE()
    WHERE SchoolAmcId = @SchoolAmcId;
    INSERT INTO Central.AmcAudit (UserName, Action, SchoolCode, Details) VALUES (@CreatedBy, N'Invoice', @Code, CONCAT(@InvoiceNo, ', total ', @Total));
    COMMIT TRAN;
    SET @Result = CONCAT('Invoice ', @InvoiceNo, ' generated.');
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

IF OBJECT_ID(N'Central.FetchAmcInvoices', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Central.FetchAmcInvoices AS SELECT 1'
GO
-- EXEC Central.FetchAmcInvoices          (all invoices)          EXEC Central.FetchAmcInvoices @AmcInvoiceId = 1   (one, with seller / buyer)
ALTER PROCEDURE [Central].[FetchAmcInvoices] ( @SchoolCode NVARCHAR(20) = NULL, @AmcInvoiceId INT = NULL, @FromDate DATE = NULL, @ToDate DATE = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT I.AmcInvoiceId, I.SchoolAmcId, S.SchoolCode, S.SchoolName, I.InvoiceNo, I.InvoiceDate, I.DueDate, I.FinancialYear, I.PeriodStart, I.PeriodEnd,
           I.Amount, I.GstRate, I.TaxMode, I.CgstAmount, I.SgstAmount, I.IgstAmount, I.TotalAmount, I.InvoiceStatus, I.CancelReason,
           I.CreatedBy, I.CreatedDateTime, I.CancelledBy, I.CancelledDateTime, A.PaymentStatus, A.PaidOn, A.AmcType,
           CASE WHEN @AmcInvoiceId IS NULL THEN NULL ELSE I.SellerJson END AS SellerJson,
           CASE WHEN @AmcInvoiceId IS NULL THEN NULL ELSE I.BuyerJson END AS BuyerJson
    FROM Central.AmcInvoice I
    INNER JOIN Central.SchoolMaster S ON S.SchoolId = I.SchoolId
    INNER JOIN Central.SchoolAmc A ON A.SchoolAmcId = I.SchoolAmcId
    WHERE (@SchoolCode IS NULL OR S.SchoolCode = UPPER(LTRIM(RTRIM(@SchoolCode))))
      AND (@AmcInvoiceId IS NULL OR I.AmcInvoiceId = @AmcInvoiceId)
      AND (@FromDate IS NULL OR I.InvoiceDate >= @FromDate) AND (@ToDate IS NULL OR I.InvoiceDate <= @ToDate)
    ORDER BY I.InvoiceDate DESC, I.AmcInvoiceId DESC;
    SET NOCOUNT OFF;
END
GO

/* ---------------- documents ---------------- */
IF OBJECT_ID(N'Central.MergeAmcDocument', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Central.MergeAmcDocument AS SELECT 1'
GO
/* Adds a document (@Remove = 0) or removes one (@AmcDocumentId, @Remove = 1). A payment receipt on an unpaid period
   moves it to "Payment Received" (waiting for the Super Admin's verification); access does not change. */
ALTER PROCEDURE [Central].[MergeAmcDocument]
(
      @SchoolAmcId    INT = NULL
    , @AmcDocumentId  INT = NULL
    , @Remove         BIT = 0
    , @DocumentType   NVARCHAR(30) = NULL
    , @FileName       NVARCHAR(255) = NULL
    , @FilePath       NVARCHAR(500) = NULL
    , @ContentType    NVARCHAR(50) = NULL
    , @SizeBytes      INT = NULL
    , @Remarks        NVARCHAR(300) = NULL
    , @CreatedBy      NVARCHAR(100)
    , @OldFilePath    NVARCHAR(500) = NULL OUTPUT
    , @Result         NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;
    IF @Remove = 1
    BEGIN
        DECLARE @RCode NVARCHAR(20), @RAmc INT, @RType NVARCHAR(30), @RName NVARCHAR(255);
        SELECT @RCode = S.SchoolCode, @RAmc = D.SchoolAmcId, @RType = D.DocumentType, @RName = D.FileName, @OldFilePath = D.FilePath
        FROM Central.AmcDocument D INNER JOIN Central.SchoolMaster S ON S.SchoolId = D.SchoolId WHERE D.AmcDocumentId = @AmcDocumentId AND D.IsActive = 1;
        IF @RAmc IS NULL BEGIN SET @Result = 'Document not found.'; RETURN 1; END
        BEGIN TRAN;
        UPDATE Central.AmcDocument SET IsActive = 0 WHERE AmcDocumentId = @AmcDocumentId;
        -- the last receipt of an unverified period removed: back to waiting for payment
        IF @RType = N'PaymentReceipt' AND NOT EXISTS (SELECT 1 FROM Central.AmcDocument WHERE SchoolAmcId = @RAmc AND IsActive = 1 AND DocumentType = N'PaymentReceipt')
            UPDATE Central.SchoolAmc SET PaymentStatus = N'Pending', RenewalStatus = CASE WHEN InvoiceNo IS NULL THEN N'Draft' ELSE N'Invoiced' END
            WHERE SchoolAmcId = @RAmc AND PaymentStatus = N'Received';
        INSERT INTO Central.AmcAudit (UserName, Action, SchoolCode, Details) VALUES (@CreatedBy, N'RemoveDocument', @RCode, CONCAT(@RType, ': ', @RName));
        COMMIT TRAN;
        SET @Result = 'Document removed.';
        RETURN 0;
    END

    DECLARE @SchoolId INT, @Code NVARCHAR(20), @Status NVARCHAR(20), @Renewal NVARCHAR(30);
    SELECT @SchoolId = A.SchoolId, @Code = S.SchoolCode, @Status = A.PaymentStatus, @Renewal = A.RenewalStatus
    FROM Central.SchoolAmc A INNER JOIN Central.SchoolMaster S ON S.SchoolId = A.SchoolId WHERE A.SchoolAmcId = @SchoolAmcId;
    IF @SchoolId IS NULL BEGIN SET @Result = 'AMC period not found.'; RETURN 1; END
    IF @Renewal = N'Cancelled' BEGIN SET @Result = 'The AMC period is cancelled.'; RETURN 1; END
    IF ISNULL(@DocumentType, N'') NOT IN (N'PaymentReceipt', N'InvoiceCopy', N'PurchaseOrder', N'Other')
    BEGIN SET @Result = 'Choose the document type.'; RETURN 1; END
    IF ISNULL(@ContentType, N'') NOT IN (N'application/pdf', N'image/jpeg', N'image/png') OR ISNULL(@SizeBytes, 0) NOT BETWEEN 1 AND 5242880
    BEGIN SET @Result = 'The file must be a PDF, JPG or PNG of up to 5 MB.'; RETURN 1; END
    BEGIN TRAN;
    INSERT INTO Central.AmcDocument (SchoolAmcId, SchoolId, DocumentType, FileName, FilePath, ContentType, SizeBytes, Remarks, UploadedBy)
    VALUES (@SchoolAmcId, @SchoolId, @DocumentType, LEFT(@FileName, 255), @FilePath, @ContentType, @SizeBytes, NULLIF(@Remarks, N''), @CreatedBy);
    IF @DocumentType = N'PaymentReceipt' AND @Status = N'Pending'
        UPDATE Central.SchoolAmc SET PaymentStatus = N'Received', RenewalStatus = N'Payment Received', ModifiedBy = @CreatedBy, ModifiedDateTime = GETDATE()
        WHERE SchoolAmcId = @SchoolAmcId;
    INSERT INTO Central.AmcAudit (UserName, Action, SchoolCode, Details) VALUES (@CreatedBy, N'UploadDocument', @Code, CONCAT(@DocumentType, ': ', @FileName));
    COMMIT TRAN;
    SET @Result = CASE WHEN @DocumentType = N'PaymentReceipt' AND @Status = N'Pending'
                       THEN 'Payment receipt uploaded. Verify the payment to renew the AMC - access does not change until then.'
                       ELSE 'Document uploaded.' END;
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

IF OBJECT_ID(N'Central.FetchAmcDocuments', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Central.FetchAmcDocuments AS SELECT 1'
GO
ALTER PROCEDURE [Central].[FetchAmcDocuments] ( @SchoolCode NVARCHAR(20) = NULL, @AmcDocumentId INT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT D.AmcDocumentId, D.SchoolAmcId, S.SchoolCode, D.DocumentType, D.FileName, D.FilePath, D.ContentType, D.SizeBytes, D.Remarks,
           D.UploadedBy, D.UploadedDateTime, A.AmcStartDate, A.AmcExpiryDate
    FROM Central.AmcDocument D
    INNER JOIN Central.SchoolMaster S ON S.SchoolId = D.SchoolId
    INNER JOIN Central.SchoolAmc A ON A.SchoolAmcId = D.SchoolAmcId
    WHERE D.IsActive = 1 AND (@SchoolCode IS NULL OR S.SchoolCode = UPPER(LTRIM(RTRIM(@SchoolCode))))
      AND (@AmcDocumentId IS NULL OR D.AmcDocumentId = @AmcDocumentId)
    ORDER BY D.UploadedDateTime DESC;
    SET NOCOUNT OFF;
END
GO

/* ---------------- payment verification ---------------- */
IF OBJECT_ID(N'Central.MergeAmcVerifyPayment', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Central.MergeAmcVerifyPayment AS SELECT 1'
GO
/* The Super Admin has checked the money: the period becomes Paid + Confirmed with its signed licence and the school's
   current AMC, so access opens / extends till its expiry date. This (and the vendor command line) is the only thing
   that changes a school's access. */
ALTER PROCEDURE [Central].[MergeAmcVerifyPayment]
(
      @SchoolAmcId       INT
    , @PaidOn            DATE
    , @PaymentMode       NVARCHAR(30)
    , @PaymentReference  NVARCHAR(100) = NULL
    , @AmountReceived    DECIMAL(12,2)
    , @LicenceToken      NVARCHAR(2000)
    , @CreatedBy         NVARCHAR(100)
    , @Result            NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @SchoolId INT, @Code NVARCHAR(20), @Status NVARCHAR(20), @Renewal NVARCHAR(30), @Expiry DATE, @Total DECIMAL(12,2);
    SELECT @SchoolId = A.SchoolId, @Code = S.SchoolCode, @Status = A.PaymentStatus, @Renewal = A.RenewalStatus, @Expiry = A.AmcExpiryDate, @Total = A.TotalAmount
    FROM Central.SchoolAmc A INNER JOIN Central.SchoolMaster S ON S.SchoolId = A.SchoolId WHERE A.SchoolAmcId = @SchoolAmcId;
    IF @SchoolId IS NULL BEGIN SET @Result = 'AMC period not found.'; RETURN 1; END
    IF @Renewal = N'Cancelled' BEGIN SET @Result = 'The AMC period is cancelled.'; RETURN 1; END
    IF @Status = N'Paid' BEGIN SET @Result = 'This payment is already verified.'; RETURN 1; END
    IF @PaidOn IS NULL OR @PaidOn > CAST(GETDATE() AS DATE) BEGIN SET @Result = 'Payment date is required and cannot be in the future.'; RETURN 1; END
    IF ISNULL(LTRIM(RTRIM(@PaymentMode)), N'') = N'' BEGIN SET @Result = 'Choose the payment mode.'; RETURN 1; END
    IF ISNULL(@AmountReceived, 0) <= 0 BEGIN SET @Result = 'Enter the amount received.'; RETURN 1; END
    IF ISNULL(@LicenceToken, N'') = N'' BEGIN SET @Result = 'The signed licence is missing.'; RETURN 1; END
    SET XACT_ABORT ON;
    BEGIN TRAN;
    UPDATE Central.SchoolAmc SET PaymentStatus = N'Paid', RenewalStatus = N'Confirmed', PaidOn = @PaidOn, PaymentMode = @PaymentMode,
           PaymentReference = NULLIF(@PaymentReference, N''), AmountReceived = @AmountReceived, LicenceToken = @LicenceToken,
           VerifiedBy = @CreatedBy, VerifiedDateTime = GETDATE(), ModifiedBy = @CreatedBy, ModifiedDateTime = GETDATE()
    WHERE SchoolAmcId = @SchoolAmcId;
    -- the paid period ending last is the one in force (a renewal paid early takes over from the running one)
    IF NOT EXISTS (SELECT 1 FROM Central.SchoolAmc WHERE SchoolId = @SchoolId AND IsCurrent = 1 AND AmcExpiryDate > @Expiry)
    BEGIN
        UPDATE Central.SchoolAmc SET IsCurrent = 0 WHERE SchoolId = @SchoolId AND IsCurrent = 1;
        UPDATE Central.SchoolAmc SET IsCurrent = 1 WHERE SchoolAmcId = @SchoolAmcId;
    END
    INSERT INTO Central.AmcAudit (UserName, Action, SchoolCode, Details)
    VALUES (@CreatedBy, N'PaymentVerified', @Code, CONCAT(@PaymentMode, ' ', @AmountReceived, ISNULL(CONCAT(', ref ', NULLIF(@PaymentReference, N'')), ''),
                                                        '; valid till ', CONVERT(NVARCHAR(10), @Expiry, 103)));
    COMMIT TRAN;
    SET @Result = CONCAT('Payment verified. AMC confirmed: access is valid till ', CONVERT(NVARCHAR(10), @Expiry, 103), '.',
                         CASE WHEN @AmountReceived < ISNULL(@Total, 0) THEN CONCAT(' Note: received ', @AmountReceived, ' against the invoice total ', @Total, '.') ELSE '' END);
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

