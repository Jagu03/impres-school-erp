/*=========================================================================================================
  Sign-in history and account lock.
  An attempt is written as WrongPassword BEFORE the password is checked and corrected afterwards, so parallel guesses are
  all counted. LockKey is a keyed hash of the account name: a mistyped name is never stored as text.
  Lock: 5 wrong in 15 minutes from one address, or 5 in all from addresses the account has not used in 30 days
  (so a stranger's guesses do not lock out the owner at the usual place). Opens by itself after 15 minutes.
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO
IF OBJECT_ID(N'[HR].[AccessLog]', N'U') IS NULL
BEGIN
    CREATE TABLE [HR].[AccessLog]
    (
        AccessLogId     BIGINT          NOT NULL   IDENTITY(1,1),
        AttemptAt       DATETIME2(0)    NOT NULL   DEFAULT SYSDATETIME(),
        UserId          SMALLINT        NULL,                  -- NULL = no such account
        SignInBy        VARCHAR(10)     NOT NULL,              -- Password / DOB
        IpAddress       VARCHAR(45)     NOT NULL,
        UserAgent       NVARCHAR(300)   NULL,
        Status          VARCHAR(15)     NOT NULL,
        Reason          NVARCHAR(60)    NULL,
        LoginId         BIGINT          NULL,
        LockKey         BINARY(32)      NULL,
        Cleared         BIT             NOT NULL   DEFAULT 0,  -- unlocked by an administrator / password reset
        CONSTRAINT  PK__AccessLog__Id       PRIMARY KEY (AccessLogId),
        CONSTRAINT  FK__AccessLog__UserId   FOREIGN KEY (UserId) REFERENCES HR.Users(UserId),
        CONSTRAINT  CK__AccessLog__Status   CHECK (Status IN ('Success', 'WrongPassword', 'UnknownUser', 'Locked', 'Blocked', 'Inactive', 'AmcExpired', 'ClassAsked'))
    );
    CREATE INDEX IX__AccessLog__Time ON HR.AccessLog (AttemptAt) INCLUDE (Status, UserId, IpAddress);
    CREATE INDEX IX__AccessLog__Key  ON HR.AccessLog (LockKey, AccessLogId) INCLUDE (AttemptAt, Status, IpAddress, Cleared);
    INSERT INTO HR.AccessLog (AttemptAt, UserId, SignInBy, IpAddress, UserAgent, Status, LoginId)
    SELECT LoginDateTime, UserId, 'Password', ISNULL(IpAddress, '?'), UserAgent, 'Success', LoginId FROM HR.UserLoginLog WHERE LoginDateTime > DATEADD(YEAR, -1, GETDATE()) ORDER BY LoginId;
END
GO

-- OtpAsked: the password was right, a one-time code is asked next
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name IN (N'CK__AccessLog__Status2', N'CK__AccessLog__Status3'))
BEGIN
    IF OBJECT_ID(N'HR.CK__AccessLog__Status', N'C') IS NOT NULL ALTER TABLE HR.AccessLog DROP CONSTRAINT CK__AccessLog__Status;
    ALTER TABLE HR.AccessLog ADD CONSTRAINT CK__AccessLog__Status2 CHECK (Status IN ('Success', 'WrongPassword', 'UnknownUser', 'Locked', 'Blocked', 'Inactive', 'AmcExpired', 'ClassAsked', 'OtpAsked'));
END
GO

IF OBJECT_ID(N'HR.MergeAccessAttempt', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE HR.MergeAccessAttempt AS SELECT 1'
GO
ALTER PROCEDURE [HR].[MergeAccessAttempt] ( @UserId SMALLINT = NULL, @SignInBy VARCHAR(10), @IpAddress VARCHAR(45), @UserAgent NVARCHAR(300) = NULL, @LockKey BINARY(32), @AccessLogId BIGINT = NULL OUTPUT, @Locked BIT = 0 OUTPUT, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @Res NVARCHAR(100) = N'signin:' + CONVERT(NVARCHAR(64), @LockKey, 2), @Since DATETIME2(0) = DATEADD(MINUTE, -15, SYSDATETIME()), @LastAll BIGINT, @LastHere BIGINT, @LastHereAt DATETIME2(0), @All INT, @Here INT, @L INT;
    BEGIN TRAN;
    EXEC @L = sp_getapplock @Resource = @Res, @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 10000;
    IF @L < 0 BEGIN ROLLBACK; SET @Locked = 1; SET @Result = 'Please try again.'; RETURN 1; END
    SELECT @LastAll = MAX(AccessLogId) FROM HR.AccessLog WHERE LockKey = @LockKey AND Status IN ('Success', 'OtpAsked');
    SELECT TOP 1 @LastHere = AccessLogId, @LastHereAt = AttemptAt FROM HR.AccessLog WHERE LockKey = @LockKey AND Status IN ('Success', 'OtpAsked') AND IpAddress = @IpAddress ORDER BY AccessLogId DESC;
    SELECT @All  = SUM(CASE WHEN AccessLogId > ISNULL(@LastAll, 0) THEN 1 ELSE 0 END), @Here = SUM(CASE WHEN IpAddress = @IpAddress AND AccessLogId > ISNULL(@LastHere, 0) THEN 1 ELSE 0 END)
    FROM HR.AccessLog WHERE LockKey = @LockKey AND Cleared = 0 AND AttemptAt > @Since AND Status IN ('WrongPassword', 'UnknownUser');
    SET @Locked = CASE WHEN @Here >= 5 OR (@All >= 5 AND (@LastHereAt IS NULL OR @LastHereAt < DATEADD(DAY, -30, SYSDATETIME()))) THEN 1 ELSE 0 END;
    INSERT INTO HR.AccessLog (UserId, SignInBy, IpAddress, UserAgent, Status, Reason, LockKey) VALUES (@UserId, @SignInBy, @IpAddress, LEFT(@UserAgent, 300), CASE WHEN @Locked = 1 THEN 'Locked' ELSE 'WrongPassword' END, CASE WHEN @Locked = 1 THEN N'Too many wrong attempts' END, @LockKey);
    SET @AccessLogId = SCOPE_IDENTITY();
    COMMIT;
    DELETE TOP (20) FROM HR.AccessLog WHERE AttemptAt < DATEADD(YEAR, -1, SYSDATETIME());
    SET @Result = 'OK';
    RETURN 0;
END
GO

IF OBJECT_ID(N'HR.MergeAccessResult', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE HR.MergeAccessResult AS SELECT 1'
GO
ALTER PROCEDURE [HR].[MergeAccessResult] ( @AccessLogId BIGINT, @Status VARCHAR(15), @UserId SMALLINT = NULL, @Reason NVARCHAR(60) = NULL, @LoginId BIGINT = NULL, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE HR.AccessLog SET Status = @Status, UserId = ISNULL(@UserId, UserId), Reason = @Reason, LoginId = @LoginId WHERE AccessLogId = @AccessLogId;
    RETURN 0;
END
GO

IF OBJECT_ID(N'HR.MergeAccessBlocked', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE HR.MergeAccessBlocked AS SELECT 1'
GO
-- Refused by the block list before the password was looked at.
ALTER PROCEDURE [HR].[MergeAccessBlocked] ( @UserId SMALLINT = NULL, @SignInBy VARCHAR(10), @IpAddress VARCHAR(45), @UserAgent NVARCHAR(300) = NULL, @Reason NVARCHAR(60) = NULL, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    INSERT INTO HR.AccessLog (UserId, SignInBy, IpAddress, UserAgent, Status, Reason) VALUES (@UserId, @SignInBy, @IpAddress, LEFT(@UserAgent, 300), 'Blocked', @Reason);
    RETURN 0;
END
GO

IF OBJECT_ID(N'HR.FetchAccessLog', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE HR.FetchAccessLog AS SELECT 1'
GO
ALTER PROCEDURE [HR].[FetchAccessLog] ( @FromTime DATETIME2(0), @ToTime DATETIME2(0), @Status VARCHAR(15) = NULL, @Search NVARCHAR(100) = NULL, @IpAddress VARCHAR(45) = NULL, @Skip INT = 0, @Take INT = 50 )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT A.AccessLogId, A.AttemptAt, A.UserId, U.UserName, U.DisplayName, R.RoleName, A.SignInBy, A.IpAddress, A.UserAgent, A.Status, A.Reason, COUNT(1) OVER () AS TotalRows
    FROM HR.AccessLog A LEFT JOIN HR.Users U ON U.UserId = A.UserId LEFT JOIN HR.RoleMaster R ON R.RoleId = U.RoleId
    WHERE A.AttemptAt >= @FromTime AND A.AttemptAt < @ToTime AND (@IpAddress IS NULL OR A.IpAddress = @IpAddress)
      AND (@Status IS NULL OR A.Status = @Status OR (@Status = 'Failed' AND A.Status NOT IN ('Success', 'ClassAsked', 'OtpAsked')))
      AND (@Search IS NULL OR CHARINDEX(@Search, U.UserName) > 0 OR CHARINDEX(@Search, U.DisplayName) > 0)
    ORDER BY A.AccessLogId DESC OFFSET @Skip ROWS FETCH NEXT @Take ROWS ONLY OPTION (RECOMPILE);
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'HR.FetchLockedUsers', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE HR.FetchLockedUsers AS SELECT 1'
GO
-- Accounts with 5 or more wrong attempts still counting.
ALTER PROCEDURE [HR].[FetchLockedUsers]
AS
BEGIN
    SET NOCOUNT ON;
    SELECT U.UserId, U.UserName, U.DisplayName, R.RoleName, X.Wrong, X.LastAttempt, DATEADD(MINUTE, 15, X.LastAttempt) AS OpensBy
    FROM (SELECT A.UserId, COUNT(1) AS Wrong, MAX(A.AttemptAt) AS LastAttempt FROM HR.AccessLog A
          WHERE A.AttemptAt > DATEADD(MINUTE, -15, SYSDATETIME()) AND A.Cleared = 0 AND A.Status = 'WrongPassword' AND A.UserId IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM HR.AccessLog S WHERE S.LockKey = A.LockKey AND S.Status IN ('Success', 'OtpAsked') AND S.IpAddress = A.IpAddress AND S.AccessLogId > A.AccessLogId)
          GROUP BY A.UserId) X
    INNER JOIN HR.Users U ON U.UserId = X.UserId INNER JOIN HR.RoleMaster R ON R.RoleId = U.RoleId WHERE X.Wrong >= 5 ORDER BY X.LastAttempt DESC;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'HR.MergeAccountUnlock', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE HR.MergeAccountUnlock AS SELECT 1'
GO
ALTER PROCEDURE [HR].[MergeAccountUnlock] ( @UserId SMALLINT, @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Role NVARCHAR(50), @Name NVARCHAR(150);
    SELECT @Role = R.RoleName, @Name = U.DisplayName FROM HR.Users U INNER JOIN HR.RoleMaster R ON R.RoleId = U.RoleId WHERE U.UserId = @UserId;
    IF @Name IS NULL BEGIN SET @Result = 'Login not found.'; RETURN 1; END
    IF @Role = N'Admin' AND NOT EXISTS (SELECT 1 FROM HR.Users A INNER JOIN HR.RoleMaster R ON R.RoleId = A.RoleId WHERE A.UserId = @CreatedUserId AND R.RoleName = N'Admin')
    BEGIN SET @Result = 'Only an administrator can unlock an administrator.'; RETURN 1; END
    UPDATE HR.AccessLog SET Cleared = 1, Reason = LEFT(CONCAT(N'Unlocked by user ', @CreatedUserId), 60) WHERE UserId = @UserId AND Cleared = 0 AND AttemptAt > DATEADD(MINUTE, -15, SYSDATETIME()) AND Status = 'WrongPassword';
    IF @@ROWCOUNT = 0 BEGIN SET @Result = 'This account is not locked.'; RETURN 1; END
    SET @Result = CONCAT(@Name, ' can sign in again.');
    RETURN 0;
END
GO
