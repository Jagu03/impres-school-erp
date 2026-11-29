/*=========================================================================================================
  IP rules by role and by user. Scope 'Role' (TargetId = RoleId, 0 = every role except Admin) and 'User' (TargetId = UserId).
  A role's mode: no row = Off (anywhere). The Admin role keeps its own scope 'Admin' (01_Monitor.sql). Safe to run again.
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO
IF COL_LENGTH(N'Monitor.IpRule', N'TargetId') IS NULL
    ALTER TABLE Monitor.IpRule ADD TargetId INT NOT NULL CONSTRAINT DF__IpRule__TargetId DEFAULT 0, TargetName NVARCHAR(150) NULL;
IF COL_LENGTH(N'Monitor.IpMode', N'TargetId') IS NULL
    ALTER TABLE Monitor.IpMode ADD TargetId INT NOT NULL CONSTRAINT DF__IpMode__TargetId DEFAULT 0;
GO
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = N'CK__IpRule__Scope2')
BEGIN
    IF OBJECT_ID(N'Monitor.CK__IpRule__Scope', N'C') IS NOT NULL ALTER TABLE Monitor.IpRule DROP CONSTRAINT CK__IpRule__Scope;
    ALTER TABLE Monitor.IpRule ADD CONSTRAINT CK__IpRule__Scope2 CHECK (Scope IN ('Block', 'Admin', 'Console', 'Role', 'User') AND (Scope <> 'Console' OR SchoolCode = N'')
        AND (Scope IN ('Role', 'User') OR TargetId = 0) AND (Scope NOT IN ('Role', 'User') OR SchoolCode <> N'') AND (Scope <> 'User' OR TargetId > 0));
END
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX__IpRule__Active2')
BEGIN
    IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX__IpRule__Active') DROP INDEX UX__IpRule__Active ON Monitor.IpRule;
    CREATE UNIQUE INDEX UX__IpRule__Active2 ON Monitor.IpRule (Scope, SchoolCode, TargetId, Cidr) WHERE IsActive = 1;
END
-- 01_Monitor.sql makes its older index again on every start: not wanted any more
IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX__IpRule__Active') DROP INDEX UX__IpRule__Active ON Monitor.IpRule;
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = N'CK__IpMode2')
BEGIN
    ALTER TABLE Monitor.IpMode DROP CONSTRAINT CK__IpMode;
    ALTER TABLE Monitor.IpMode DROP CONSTRAINT PK__IpMode;
    ALTER TABLE Monitor.IpMode ADD CONSTRAINT PK__IpMode PRIMARY KEY (Scope, SchoolCode, TargetId);
    ALTER TABLE Monitor.IpMode ADD CONSTRAINT CK__IpMode2 CHECK (Scope IN ('Admin', 'Console', 'Role') AND Mode IN ('Off', 'Test', 'Enforce') AND (Scope <> 'Role' OR (TargetId > 0 AND SchoolCode <> N'')) AND (Scope = 'Role' OR TargetId = 0));
END
GO

ALTER PROCEDURE [Monitor].[FetchIpRules] ( @SchoolCode NVARCHAR(20) = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT IpRuleId, Scope, SchoolCode, TargetId, TargetName, Cidr, Note, ExpiresAt, CreatedBy, CreatedDateTime FROM Monitor.IpRule
    WHERE IsActive = 1 AND (ExpiresAt IS NULL OR ExpiresAt > SYSDATETIME()) AND (@SchoolCode IS NULL OR SchoolCode = @SchoolCode) ORDER BY Scope, SchoolCode, TargetName, Cidr;
    SET NOCOUNT OFF;
END
GO
ALTER PROCEDURE [Monitor].[FetchIpModes]
AS
BEGIN
    SET NOCOUNT ON;
    SELECT Scope, SchoolCode, TargetId, Mode, ChangedBy, ChangedDateTime FROM Monitor.IpMode;
    SET NOCOUNT OFF;
END
GO

ALTER PROCEDURE [Monitor].[MergeIpRule] ( @Scope VARCHAR(10), @SchoolCode NVARCHAR(20), @Cidr VARCHAR(50), @Note NVARCHAR(200), @ExpiresAt DATETIME2(0) = NULL, @ActionBy NVARCHAR(120), @ActionIp VARCHAR(45) = NULL,
    @TargetId INT = 0, @TargetName NVARCHAR(150) = NULL, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    SET @Note = LTRIM(RTRIM(ISNULL(@Note, N'')));
    IF @Scope NOT IN ('Block', 'Admin', 'Console', 'Role', 'User') BEGIN SET @Result = 'Choose the kind of rule.'; RETURN 1; END
    IF @Scope IN ('Role', 'User') AND ISNULL(@SchoolCode, N'') = N'' BEGIN SET @Result = 'Choose the school.'; RETURN 1; END
    IF @Scope = 'User' AND ISNULL(@TargetId, 0) <= 0 BEGIN SET @Result = 'Choose the user.'; RETURN 1; END
    IF @Scope NOT IN ('Role', 'User') SELECT @TargetId = 0, @TargetName = NULL;
    IF LEN(@Note) < 3 BEGIN SET @Result = 'Write what this address is (at least 3 characters).'; RETURN 1; END
    IF @ExpiresAt IS NOT NULL AND @ExpiresAt <= SYSDATETIME() BEGIN SET @Result = 'The end time must be in the future.'; RETURN 1; END
    BEGIN TRAN;
    UPDATE Monitor.IpRule SET IsActive = 0, RemovedBy = N'expired', RemovedDateTime = GETDATE() WHERE IsActive = 1 AND ExpiresAt <= SYSDATETIME();
    IF EXISTS (SELECT 1 FROM Monitor.IpRule WITH (UPDLOCK, HOLDLOCK) WHERE IsActive = 1 AND Scope = @Scope AND SchoolCode = @SchoolCode AND TargetId = @TargetId AND Cidr = @Cidr) BEGIN ROLLBACK; SET @Result = 'This address is already in the list.'; RETURN 1; END
    INSERT INTO Monitor.IpRule (Scope, SchoolCode, TargetId, TargetName, Cidr, Note, ExpiresAt, CreatedBy) VALUES (@Scope, @SchoolCode, @TargetId, @TargetName, @Cidr, @Note, @ExpiresAt, @ActionBy);
    INSERT INTO Monitor.IpAudit (SchoolCode, Action, ActionBy, ActionIp) VALUES (@SchoolCode, LEFT(CONCAT(CASE @Scope WHEN 'Block' THEN N'Blocked ' ELSE N'Approved ' END, @Cidr,
        CASE @Scope WHEN 'Console' THEN N' (console)' WHEN 'Admin' THEN N' (admin areas)' WHEN 'Role' THEN CONCAT(N' (role ', @TargetName, N')') WHEN 'User' THEN CONCAT(N' (user ', @TargetName, N')') ELSE N'' END, N': ', @Note), 300), @ActionBy, @ActionIp);
    COMMIT;
    SET @Result = CASE WHEN @Scope = 'Block' THEN 'Address blocked.' ELSE 'Address approved.' END;
    RETURN 0;
END
GO

ALTER PROCEDURE [Monitor].[MergeIpRuleRemove] ( @IpRuleId INT, @SchoolCode NVARCHAR(20) = NULL, @ActionBy NVARCHAR(120), @ActionIp VARCHAR(45) = NULL, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @C VARCHAR(50), @Sc VARCHAR(10), @S NVARCHAR(20), @T NVARCHAR(150);
    SELECT @C = Cidr, @Sc = Scope, @S = SchoolCode, @T = TargetName FROM Monitor.IpRule WHERE IpRuleId = @IpRuleId AND IsActive = 1 AND (@SchoolCode IS NULL OR SchoolCode = @SchoolCode);
    IF @C IS NULL BEGIN SET @Result = 'Rule not found.'; RETURN 1; END
    BEGIN TRAN;
    UPDATE Monitor.IpRule SET IsActive = 0, RemovedBy = @ActionBy, RemovedDateTime = GETDATE() WHERE IpRuleId = @IpRuleId;
    INSERT INTO Monitor.IpAudit (SchoolCode, Action, ActionBy, ActionIp) VALUES (@S, CONCAT(N'Removed ', @C, N' from ', CASE @Sc WHEN 'Block' THEN N'the block list' WHEN 'Admin' THEN N'approved admin addresses'
        WHEN 'Role' THEN CONCAT(N'role ', @T) WHEN 'User' THEN CONCAT(N'user ', @T) ELSE N'approved console addresses' END), @ActionBy, @ActionIp);
    COMMIT;
    SET @Result = 'Rule removed.';
    RETURN 0;
END
GO

ALTER PROCEDURE [Monitor].[MergeIpMode] ( @Scope VARCHAR(10), @SchoolCode NVARCHAR(20), @Mode VARCHAR(10), @ActionBy NVARCHAR(120), @ActionIp VARCHAR(45) = NULL, @TargetId INT = 0, @TargetName NVARCHAR(150) = NULL, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF @Scope NOT IN ('Admin', 'Console', 'Role') OR ISNULL(@Mode, '') NOT IN ('Off', 'Test', 'Enforce') BEGIN SET @Result = 'Unknown mode.'; RETURN 1; END
    IF @Scope = 'Role' AND (ISNULL(@TargetId, 0) <= 0 OR ISNULL(@SchoolCode, N'') = N'') BEGIN SET @Result = 'Choose the role.'; RETURN 1; END
    IF @Scope <> 'Role' SET @TargetId = 0;
    IF @Mode = 'Enforce' AND @Scope <> 'Role' AND NOT EXISTS (SELECT 1 FROM Monitor.IpRule WHERE IsActive = 1 AND Scope = @Scope AND (SchoolCode = @SchoolCode OR SchoolCode = N'')) BEGIN SET @Result = 'Approve at least one address first.'; RETURN 1; END
    IF @Mode = 'Enforce' AND @Scope = 'Role' AND NOT EXISTS (SELECT 1 FROM Monitor.IpRule WHERE IsActive = 1 AND SchoolCode = @SchoolCode AND Scope = 'Role' AND TargetId IN (0, @TargetId)) BEGIN SET @Result = 'Approve at least one address for this role first.'; RETURN 1; END
    BEGIN TRAN;
    UPDATE Monitor.IpMode SET Mode = @Mode, ChangedBy = @ActionBy, ChangedDateTime = GETDATE() WHERE Scope = @Scope AND SchoolCode = @SchoolCode AND TargetId = @TargetId;
    IF @@ROWCOUNT = 0 INSERT INTO Monitor.IpMode (Scope, SchoolCode, TargetId, Mode, ChangedBy) VALUES (@Scope, @SchoolCode, @TargetId, @Mode, @ActionBy);
    INSERT INTO Monitor.IpAudit (SchoolCode, Action, ActionBy, ActionIp) VALUES (@SchoolCode, CONCAT(N'Mode of ', CASE @Scope WHEN 'Admin' THEN N'admin areas' WHEN 'Role' THEN CONCAT(N'role ', ISNULL(@TargetName, CAST(@TargetId AS NVARCHAR(10)))) ELSE N'console' END, N' set to ', @Mode), @ActionBy, @ActionIp);
    COMMIT;
    SET @Result = CONCAT('Mode set to ', @Mode, '.');
    RETURN 0;
END
GO

IF OBJECT_ID(N'Monitor.FetchUnauthorized', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Monitor.FetchUnauthorized AS SELECT 1'
GO
-- Addresses that were refused (or would be, in test mode) by IP control, newest first.
ALTER PROCEDURE [Monitor].[FetchUnauthorized] ( @SchoolCode NVARCHAR(20) = NULL, @FromTime DATETIME2(3), @ToTime DATETIME2(3) )
AS
BEGIN
    SET NOCOUNT ON;
    ;WITH R AS (SELECT *, ROW_NUMBER() OVER (PARTITION BY IpAddress ORDER BY RequestLogId DESC) AS Rn FROM Monitor.RequestLog
                WHERE StartedAt >= @FromTime AND StartedAt < @ToTime AND (@SchoolCode IS NULL OR SchoolCode = @SchoolCode) AND (WouldBlock = 1 OR (Outcome = 'Blocked' AND Reason LIKE N'%address%')))
    SELECT TOP 200 G.IpAddress, G.Blocked, G.WouldBlock, G.FirstSeen, G.LastSeen, L.UserName, L.RoleName, L.SchoolCode, L.Method, L.Path, L.Reason, G.Users
    FROM (SELECT IpAddress, SUM(CASE WHEN Outcome = 'Blocked' THEN 1 ELSE 0 END) AS Blocked, SUM(CASE WHEN WouldBlock = 1 THEN 1 ELSE 0 END) AS WouldBlock, MIN(StartedAt) AS FirstSeen, MAX(StartedAt) AS LastSeen, COUNT(DISTINCT UserName) AS Users FROM R GROUP BY IpAddress) G
    INNER JOIN R L ON L.IpAddress = G.IpAddress AND L.Rn = 1 ORDER BY G.LastSeen DESC;
    SET NOCOUNT OFF;
END
GO
