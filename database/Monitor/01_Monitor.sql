/*=========================================================================================================
  Monitoring database (SchoolErp_Monitor): what the API gateway records, and the IP rules.
  Separate from the school databases, so monitoring never slows or fills them. Safe to run again.
  Never stored: passwords, tokens, query strings, form data, documents.
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO
IF SCHEMA_ID(N'Monitor') IS NULL EXEC (N'CREATE SCHEMA Monitor');
GO

IF OBJECT_ID(N'[Monitor].[RequestLog]', N'U') IS NULL
BEGIN
    CREATE TABLE [Monitor].[RequestLog]
    (
        RequestLogId    BIGINT          NOT NULL   IDENTITY(1,1),
        RequestId       VARCHAR(32)     NOT NULL,          -- same id in the gateway, the API log and the error shown to the user
        StartedAt       DATETIME2(3)    NOT NULL,
        SchoolCode      NVARCHAR(20)    NOT NULL   DEFAULT N'',   -- '' = not signed in / console
        UserId          INT             NULL,
        UserName        NVARCHAR(50)    NULL,
        RoleName        NVARCHAR(50)    NULL,
        IpAddress       VARCHAR(45)     NOT NULL,
        Method          VARCHAR(10)     NOT NULL,
        Path            NVARCHAR(200)   NOT NULL,
        Route           NVARCHAR(200)   NOT NULL,          -- Path with numbers as {id}, for grouping
        StatusCode      SMALLINT        NOT NULL,
        DurationMs      INT             NOT NULL,
        Outcome         VARCHAR(12)     NOT NULL,          -- Success / ClientError / ServerError / Blocked / Cancelled
        Reason          NVARCHAR(60)    NULL,
        WouldBlock      BIT             NOT NULL   DEFAULT 0,     -- IP control test mode
        CONSTRAINT  PK__RequestLog__Id  PRIMARY KEY (RequestLogId),
        CONSTRAINT  CK__RequestLog__Outcome CHECK (Outcome IN ('Success', 'ClientError', 'ServerError', 'Blocked', 'Cancelled'))
    );
    CREATE INDEX IX__RequestLog__Time   ON Monitor.RequestLog (StartedAt) INCLUDE (SchoolCode, Outcome, DurationMs);
    CREATE INDEX IX__RequestLog__School ON Monitor.RequestLog (SchoolCode, StartedAt) INCLUDE (Outcome, DurationMs);
    CREATE INDEX IX__RequestLog__Ip     ON Monitor.RequestLog (IpAddress, StartedAt);
END
GO

IF OBJECT_ID(N'[Monitor].[DailyTotal]', N'U') IS NULL
    CREATE TABLE [Monitor].[DailyTotal]
    (
        TheDay          DATE            NOT NULL,
        SchoolCode      NVARCHAR(20)    NOT NULL,
        Total           BIGINT          NOT NULL,
        Success         BIGINT          NOT NULL,
        ClientError     BIGINT          NOT NULL,
        ServerError     BIGINT          NOT NULL,
        Blocked         BIGINT          NOT NULL,
        Cancelled       BIGINT          NOT NULL,
        SumMs           BIGINT          NOT NULL,
        CONSTRAINT  PK__DailyTotal  PRIMARY KEY (TheDay, SchoolCode)
    )
GO

IF OBJECT_ID(N'[Monitor].[LiveSnapshot]', N'U') IS NULL
    CREATE TABLE [Monitor].[LiveSnapshot]                  -- one row per gateway, rewritten every few seconds
    (
        GatewayId       NVARCHAR(60)    NOT NULL,
        GatewayStarted  DATETIME2(0)    NOT NULL,
        UpdatedAt       DATETIME2(0)    NOT NULL,
        Pending         INT             NOT NULL,
        PendingJson     NVARCHAR(MAX)   NULL,              -- {"SCH00001":2}
        Skipped         BIGINT          NOT NULL,          -- details not saved (queue full / database down); totals still counted
        ApiHealthy      BIT             NOT NULL,
        RulesLoadedAt   DATETIME2(0)    NULL,
        CONSTRAINT  PK__LiveSnapshot  PRIMARY KEY (GatewayId)
    )
GO

IF OBJECT_ID(N'[Monitor].[IpRule]', N'U') IS NULL
    CREATE TABLE [Monitor].[IpRule]
    (
        IpRuleId        INT             NOT NULL   IDENTITY(1,1),
        Scope           VARCHAR(10)     NOT NULL,          -- Block / Admin (approved for admin areas) / Console (Super Admin)
        SchoolCode      NVARCHAR(20)    NOT NULL,          -- '' = every school (Super Admin only)
        Cidr            VARCHAR(50)     NOT NULL,          -- 49.36.10.7/32 or 49.36.10.0/24 or an IPv6 range
        Note            NVARCHAR(200)   NOT NULL,
        ExpiresAt       DATETIME2(0)    NULL,
        IsActive        BIT             NOT NULL   DEFAULT 1,
        CreatedBy       NVARCHAR(120)   NOT NULL,
        CreatedDateTime DATETIME        NOT NULL   DEFAULT GETDATE(),
        RemovedBy       NVARCHAR(120)   NULL,
        RemovedDateTime DATETIME        NULL,
        CONSTRAINT  PK__IpRule__Id      PRIMARY KEY (IpRuleId),
        CONSTRAINT  CK__IpRule__Scope   CHECK (Scope IN ('Block', 'Admin', 'Console') AND (Scope <> 'Console' OR SchoolCode = N''))
    )
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name IN (N'UX__IpRule__Active', N'UX__IpRule__Active2'))
    CREATE UNIQUE INDEX UX__IpRule__Active ON Monitor.IpRule (Scope, SchoolCode, Cidr) WHERE IsActive = 1;
GO

IF OBJECT_ID(N'[Monitor].[IpMode]', N'U') IS NULL
    CREATE TABLE [Monitor].[IpMode]                        -- no row = Test
    (
        Scope           VARCHAR(10)     NOT NULL,
        SchoolCode      NVARCHAR(20)    NOT NULL,
        Mode            VARCHAR(10)     NOT NULL,
        ChangedBy       NVARCHAR(120)   NOT NULL,
        ChangedDateTime DATETIME        NOT NULL   DEFAULT GETDATE(),
        CONSTRAINT  PK__IpMode  PRIMARY KEY (Scope, SchoolCode),
        CONSTRAINT  CK__IpMode  CHECK (Scope IN ('Admin', 'Console') AND Mode IN ('Off', 'Test', 'Enforce'))
    )
GO

IF OBJECT_ID(N'[Monitor].[IpAudit]', N'U') IS NULL
    CREATE TABLE [Monitor].[IpAudit]
    (
        IpAuditId       INT             NOT NULL   IDENTITY(1,1),
        SchoolCode      NVARCHAR(20)    NOT NULL,
        Action          NVARCHAR(300)   NOT NULL,
        ActionBy        NVARCHAR(120)   NOT NULL,
        ActionIp        VARCHAR(45)     NULL,
        ActionDateTime  DATETIME        NOT NULL   DEFAULT GETDATE(),
        CONSTRAINT  PK__IpAudit__Id  PRIMARY KEY (IpAuditId)
    )
GO

/*=========================================================================================================
                                       RECORDING (gateway)
  MergeRequestBatch : request details + the day's totals in one transaction.
                      @RowsJson = detail rows; @TotalsJson = [{Day, School, Total, Success, ...}] (counted even when details are skipped)
============================================================================================================*/
IF OBJECT_ID(N'Monitor.MergeRequestBatch', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Monitor.MergeRequestBatch AS SELECT 1'
GO
ALTER PROCEDURE [Monitor].[MergeRequestBatch] ( @RowsJson NVARCHAR(MAX), @TotalsJson NVARCHAR(MAX), @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    BEGIN TRAN;
    INSERT INTO Monitor.RequestLog (RequestId, StartedAt, SchoolCode, UserId, UserName, RoleName, IpAddress, Method, Path, Route, StatusCode, DurationMs, Outcome, Reason, WouldBlock)
    SELECT RequestId, StartedAt, ISNULL(SchoolCode, N''), UserId, UserName, RoleName, IpAddress, Method, Path, Route, StatusCode, DurationMs, Outcome, Reason, ISNULL(WouldBlock, 0)
    FROM OPENJSON(@RowsJson) WITH (RequestId VARCHAR(32), StartedAt DATETIME2(3), SchoolCode NVARCHAR(20), UserId INT, UserName NVARCHAR(50), RoleName NVARCHAR(50), IpAddress VARCHAR(45),
        Method VARCHAR(10), Path NVARCHAR(200), Route NVARCHAR(200), StatusCode SMALLINT, DurationMs INT, Outcome VARCHAR(12), Reason NVARCHAR(60), WouldBlock BIT);

    DECLARE @T TABLE (TheDay DATE, SchoolCode NVARCHAR(20), Total BIGINT, Success BIGINT, ClientError BIGINT, ServerError BIGINT, Blocked BIGINT, Cancelled BIGINT, SumMs BIGINT, PRIMARY KEY (TheDay, SchoolCode));
    INSERT INTO @T SELECT TheDay, ISNULL(SchoolCode, N''), SUM(Total), SUM(Success), SUM(ClientError), SUM(ServerError), SUM(Blocked), SUM(Cancelled), SUM(SumMs)
    FROM OPENJSON(@TotalsJson) WITH (TheDay DATE, SchoolCode NVARCHAR(20), Total BIGINT, Success BIGINT, ClientError BIGINT, ServerError BIGINT, Blocked BIGINT, Cancelled BIGINT, SumMs BIGINT)
    GROUP BY TheDay, ISNULL(SchoolCode, N'');
    UPDATE D SET Total += T.Total, Success += T.Success, ClientError += T.ClientError, ServerError += T.ServerError, Blocked += T.Blocked, Cancelled += T.Cancelled, SumMs += T.SumMs
    FROM Monitor.DailyTotal D WITH (UPDLOCK, HOLDLOCK) INNER JOIN @T T ON T.TheDay = D.TheDay AND T.SchoolCode = D.SchoolCode;
    INSERT INTO Monitor.DailyTotal (TheDay, SchoolCode, Total, Success, ClientError, ServerError, Blocked, Cancelled, SumMs)
    SELECT T.TheDay, T.SchoolCode, T.Total, T.Success, T.ClientError, T.ServerError, T.Blocked, T.Cancelled, T.SumMs FROM @T T
    WHERE NOT EXISTS (SELECT 1 FROM Monitor.DailyTotal D WITH (UPDLOCK, HOLDLOCK) WHERE D.TheDay = T.TheDay AND D.SchoolCode = T.SchoolCode);
    COMMIT;
    SET @Result = 'OK';
    RETURN 0;
END
GO

IF OBJECT_ID(N'Monitor.MergeLiveSnapshot', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Monitor.MergeLiveSnapshot AS SELECT 1'
GO
ALTER PROCEDURE [Monitor].[MergeLiveSnapshot] ( @GatewayId NVARCHAR(60), @GatewayStarted DATETIME2(0), @Pending INT, @PendingJson NVARCHAR(MAX), @Skipped BIGINT, @ApiHealthy BIT, @RulesLoadedAt DATETIME2(0) = NULL, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE Monitor.LiveSnapshot SET GatewayStarted = @GatewayStarted, UpdatedAt = SYSDATETIME(), Pending = @Pending, PendingJson = @PendingJson, Skipped = @Skipped, ApiHealthy = @ApiHealthy, RulesLoadedAt = @RulesLoadedAt WHERE GatewayId = @GatewayId;
    IF @@ROWCOUNT = 0
        INSERT INTO Monitor.LiveSnapshot (GatewayId, GatewayStarted, UpdatedAt, Pending, PendingJson, Skipped, ApiHealthy, RulesLoadedAt) VALUES (@GatewayId, @GatewayStarted, SYSDATETIME(), @Pending, @PendingJson, @Skipped, @ApiHealthy, @RulesLoadedAt);
    RETURN 0;
END
GO

IF OBJECT_ID(N'Monitor.MergePurge', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Monitor.MergePurge AS SELECT 1'
GO
-- Details older than @DetailDays and totals older than @TotalDays are removed, a few thousand rows at a time.
ALTER PROCEDURE [Monitor].[MergePurge] ( @DetailDays INT = 30, @TotalDays INT = 365, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    IF @DetailDays < 1 OR @TotalDays < 30 BEGIN SET @Result = 'Keep details at least 1 day and totals at least 30 days.'; RETURN 1; END
    DECLARE @N INT = 1, @Loops INT = 0;
    WHILE @N > 0 AND @Loops < 200
    BEGIN
        DELETE TOP (4000) FROM Monitor.RequestLog WHERE StartedAt < DATEADD(DAY, -@DetailDays, SYSDATETIME());
        SET @N = @@ROWCOUNT; SET @Loops += 1;
    END
    DELETE FROM Monitor.DailyTotal WHERE TheDay < DATEADD(DAY, -@TotalDays, CAST(SYSDATETIME() AS DATE));
    DELETE FROM Monitor.LiveSnapshot WHERE UpdatedAt < DATEADD(DAY, -1, SYSDATETIME());
    UPDATE Monitor.IpRule SET IsActive = 0, RemovedBy = N'expired', RemovedDateTime = GETDATE() WHERE IsActive = 1 AND ExpiresAt < SYSDATETIME();
    SET @Result = 'OK';
    RETURN 0;
END
GO

/*=========================================================================================================
                                       DASHBOARD   (@SchoolCode NULL = every school: Super Admin only)
============================================================================================================*/
IF OBJECT_ID(N'Monitor.FetchLive', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Monitor.FetchLive AS SELECT 1'
GO
ALTER PROCEDURE [Monitor].[FetchLive]
AS
BEGIN
    SET NOCOUNT ON;
    SELECT TOP 1 GatewayId, GatewayStarted, UpdatedAt, Pending, PendingJson, Skipped, ApiHealthy, RulesLoadedAt, DATEDIFF(SECOND, UpdatedAt, SYSDATETIME()) AS AgeSeconds FROM Monitor.LiveSnapshot ORDER BY UpdatedAt DESC;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Monitor.FetchTotals', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Monitor.FetchTotals AS SELECT 1'
GO
ALTER PROCEDURE [Monitor].[FetchTotals] ( @SchoolCode NVARCHAR(20) = NULL, @FromDate DATE, @ToDate DATE )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT ISNULL(SUM(Total), 0) AS Total, ISNULL(SUM(Success), 0) AS Success, ISNULL(SUM(ClientError), 0) AS ClientError, ISNULL(SUM(ServerError), 0) AS ServerError,
           ISNULL(SUM(Blocked), 0) AS Blocked, ISNULL(SUM(Cancelled), 0) AS Cancelled, CASE WHEN SUM(Total) > 0 THEN SUM(SumMs) / SUM(Total) ELSE 0 END AS AverageMs
    FROM Monitor.DailyTotal WHERE TheDay BETWEEN @FromDate AND @ToDate AND (@SchoolCode IS NULL OR SchoolCode = @SchoolCode);
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Monitor.FetchDaily', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Monitor.FetchDaily AS SELECT 1'
GO
ALTER PROCEDURE [Monitor].[FetchDaily] ( @SchoolCode NVARCHAR(20) = NULL, @FromDate DATE, @ToDate DATE )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT TheDay, SUM(Total) AS Total, SUM(Success) AS Success, SUM(ClientError) AS ClientError, SUM(ServerError) AS ServerError, SUM(Blocked) AS Blocked, SUM(Cancelled) AS Cancelled
    FROM Monitor.DailyTotal WHERE TheDay BETWEEN @FromDate AND @ToDate AND (@SchoolCode IS NULL OR SchoolCode = @SchoolCode) GROUP BY TheDay ORDER BY TheDay;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Monitor.FetchPerMinute', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Monitor.FetchPerMinute AS SELECT 1'
GO
ALTER PROCEDURE [Monitor].[FetchPerMinute] ( @SchoolCode NVARCHAR(20) = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT DATEDIFF(MINUTE, StartedAt, SYSDATETIME()) AS MinutesAgo, COUNT(1) AS Total, SUM(CASE WHEN Outcome = 'ServerError' THEN 1 ELSE 0 END) AS ServerError, SUM(CASE WHEN Outcome IN ('ClientError', 'Blocked') THEN 1 ELSE 0 END) AS Refused
    FROM Monitor.RequestLog WHERE StartedAt >= DATEADD(MINUTE, -59, SYSDATETIME()) AND (@SchoolCode IS NULL OR SchoolCode = @SchoolCode)
    GROUP BY DATEDIFF(MINUTE, StartedAt, SYSDATETIME());
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Monitor.FetchRequests', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Monitor.FetchRequests AS SELECT 1'
GO
-- @Outcome: an outcome, 'Failed' (client + server errors) or 'WouldBlock'. @AfterId: only newer rows (live list).
ALTER PROCEDURE [Monitor].[FetchRequests] ( @SchoolCode NVARCHAR(20) = NULL, @FromTime DATETIME2(3), @ToTime DATETIME2(3), @Outcome VARCHAR(12) = NULL, @IpAddress VARCHAR(45) = NULL, @UserName NVARCHAR(50) = NULL, @Path NVARCHAR(100) = NULL,
    @RequestId VARCHAR(32) = NULL, @MinMs INT = NULL, @AfterId BIGINT = NULL, @Skip INT = 0, @Take INT = 50 )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT RequestLogId, RequestId, StartedAt, SchoolCode, UserName, RoleName, IpAddress, Method, Path, StatusCode, DurationMs, Outcome, Reason, WouldBlock, COUNT(1) OVER () AS TotalRows
    FROM Monitor.RequestLog
    WHERE StartedAt >= @FromTime AND StartedAt < @ToTime AND (@SchoolCode IS NULL OR SchoolCode = @SchoolCode) AND (@AfterId IS NULL OR RequestLogId > @AfterId)
      AND (@Outcome IS NULL OR Outcome = @Outcome OR (@Outcome = 'Failed' AND Outcome IN ('ClientError', 'ServerError')) OR (@Outcome = 'WouldBlock' AND WouldBlock = 1))
      AND (@IpAddress IS NULL OR IpAddress = @IpAddress) AND (@UserName IS NULL OR UserName = @UserName) AND (@Path IS NULL OR CHARINDEX(@Path, Path) > 0) AND (@RequestId IS NULL OR RequestId = @RequestId) AND (@MinMs IS NULL OR DurationMs >= @MinMs)
    ORDER BY RequestLogId DESC OFFSET @Skip ROWS FETCH NEXT @Take ROWS ONLY OPTION (RECOMPILE);
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Monitor.FetchTopIps', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Monitor.FetchTopIps AS SELECT 1'
GO
ALTER PROCEDURE [Monitor].[FetchTopIps] ( @SchoolCode NVARCHAR(20) = NULL, @FromTime DATETIME2(3), @ToTime DATETIME2(3) )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT TOP 100 IpAddress, COUNT(1) AS Total, SUM(CASE WHEN Outcome IN ('ClientError', 'ServerError') THEN 1 ELSE 0 END) AS Failed, SUM(CASE WHEN Outcome = 'Blocked' THEN 1 ELSE 0 END) AS Blocked,
           SUM(CASE WHEN StatusCode = 401 AND Path LIKE N'%login' THEN 1 ELSE 0 END) AS FailedLogins, SUM(CASE WHEN WouldBlock = 1 THEN 1 ELSE 0 END) AS WouldBlock,
           COUNT(DISTINCT UserName) AS Users, COUNT(DISTINCT NULLIF(SchoolCode, N'')) AS Schools, MIN(StartedAt) AS FirstSeen, MAX(StartedAt) AS LastSeen
    FROM Monitor.RequestLog WHERE StartedAt >= @FromTime AND StartedAt < @ToTime AND (@SchoolCode IS NULL OR SchoolCode = @SchoolCode)
    GROUP BY IpAddress ORDER BY COUNT(1) DESC;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Monitor.FetchSlowRoutes', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Monitor.FetchSlowRoutes AS SELECT 1'
GO
ALTER PROCEDURE [Monitor].[FetchSlowRoutes] ( @SchoolCode NVARCHAR(20) = NULL, @FromTime DATETIME2(3), @ToTime DATETIME2(3) )
AS
BEGIN
    SET NOCOUNT ON;
    ;WITH P AS (SELECT Method, Route, DurationMs, Outcome, PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY DurationMs) OVER (PARTITION BY Method, Route) AS P95
                FROM Monitor.RequestLog WHERE StartedAt >= @FromTime AND StartedAt < @ToTime AND (@SchoolCode IS NULL OR SchoolCode = @SchoolCode) AND Outcome NOT IN ('Blocked', 'Cancelled'))
    SELECT TOP 50 Method, Route, COUNT(1) AS Total, AVG(DurationMs) AS AverageMs, CAST(MAX(P95) AS INT) AS P95Ms, MAX(DurationMs) AS MaxMs, SUM(CASE WHEN Outcome = 'ServerError' THEN 1 ELSE 0 END) AS ServerErrors
    FROM P GROUP BY Method, Route ORDER BY MAX(P95) DESC;
    SET NOCOUNT OFF;
END
GO

/*=========================================================================================================
                                       IP RULES
============================================================================================================*/
IF OBJECT_ID(N'Monitor.FetchIpRules', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Monitor.FetchIpRules AS SELECT 1'
GO
-- body: 02_RoleRules.sql
IF OBJECT_ID(N'Monitor.FetchIpModes', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Monitor.FetchIpModes AS SELECT 1'
GO
-- body: 02_RoleRules.sql
IF OBJECT_ID(N'Monitor.FetchIpAudit', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Monitor.FetchIpAudit AS SELECT 1'
GO
ALTER PROCEDURE [Monitor].[FetchIpAudit] ( @SchoolCode NVARCHAR(20) = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT TOP 200 IpAuditId, SchoolCode, Action, ActionBy, ActionIp, ActionDateTime FROM Monitor.IpAudit WHERE @SchoolCode IS NULL OR SchoolCode = @SchoolCode ORDER BY IpAuditId DESC;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Monitor.MergeIpRule', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Monitor.MergeIpRule AS SELECT 1'
GO
-- body: 02_RoleRules.sql

IF OBJECT_ID(N'Monitor.MergeIpRuleRemove', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Monitor.MergeIpRuleRemove AS SELECT 1'
GO
-- body: 02_RoleRules.sql

IF OBJECT_ID(N'Monitor.MergeIpMode', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Monitor.MergeIpMode AS SELECT 1'
GO
-- body: 02_RoleRules.sql
