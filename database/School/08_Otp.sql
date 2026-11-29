/*=========================================================================================================
  OTP (authenticator app) at sign-in.
  The secret is stored encrypted by the API (never plain); recovery codes are stored as hashes and work once.
  Policy per role: Off / Optional / Required. No row: Optional for Admin and Principal, Off for the others.
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO
IF OBJECT_ID(N'[HR].[UserOtp]', N'U') IS NULL
    CREATE TABLE [HR].[UserOtp]
    (
        UserId          SMALLINT        NOT NULL,
        SecretEnc       VARBINARY(200)  NULL,          -- in use (NULL = OTP is off)
        PendingEnc      VARBINARY(200)  NULL,          -- being set up, not confirmed yet
        PendingAt       DATETIME2(0)    NULL,
        LastStep        BIGINT          NOT NULL   DEFAULT 0,      -- last 30-second step used: a code works once
        EnabledAt       DATETIME2(0)    NULL,
        CONSTRAINT  PK__UserOtp         PRIMARY KEY (UserId),
        CONSTRAINT  FK__UserOtp__User   FOREIGN KEY (UserId) REFERENCES HR.Users(UserId)
    )
GO
IF OBJECT_ID(N'[HR].[UserOtpRecovery]', N'U') IS NULL
    CREATE TABLE [HR].[UserOtpRecovery]
    (
        UserOtpRecoveryId   INT         NOT NULL   IDENTITY(1,1),
        UserId              SMALLINT    NOT NULL,
        CodeHash            BINARY(32)  NOT NULL,
        UsedAt              DATETIME2(0) NULL,
        CONSTRAINT  PK__UserOtpRecovery         PRIMARY KEY (UserOtpRecoveryId),
        CONSTRAINT  FK__UserOtpRecovery__User   FOREIGN KEY (UserId) REFERENCES HR.Users(UserId),
        CONSTRAINT  UK__UserOtpRecovery         UNIQUE (UserId, CodeHash)
    )
GO
IF OBJECT_ID(N'[HR].[OtpPolicy]', N'U') IS NULL
    CREATE TABLE [HR].[OtpPolicy]
    (
        RoleId          TINYINT         NOT NULL,
        Mode            VARCHAR(10)     NOT NULL,
        GraceUntil      DATETIME2(0)    NULL,          -- Required counts from here
        ModifiedUserId  SMALLINT        NOT NULL,
        ModifiedDateTime DATETIME       NOT NULL   DEFAULT GETDATE(),
        CONSTRAINT  PK__OtpPolicy       PRIMARY KEY (RoleId),
        CONSTRAINT  FK__OtpPolicy__Role FOREIGN KEY (RoleId) REFERENCES HR.RoleMaster(RoleId),
        CONSTRAINT  CK__OtpPolicy       CHECK (Mode IN ('Off', 'Optional', 'Required'))
    )
GO
IF OBJECT_ID(N'[HR].[OtpAudit]', N'U') IS NULL
    CREATE TABLE [HR].[OtpAudit]
    (
        OtpAuditId      INT             NOT NULL   IDENTITY(1,1),
        UserId          SMALLINT        NULL,          -- whose OTP
        Action          NVARCHAR(200)   NOT NULL,
        ActionUserId    SMALLINT        NULL,          -- NULL = on the server itself
        ActionIp        VARCHAR(45)     NULL,
        ActionDateTime  DATETIME2(0)    NOT NULL   DEFAULT SYSDATETIME(),
        CONSTRAINT  PK__OtpAudit        PRIMARY KEY (OtpAuditId)
    )
GO

IF OBJECT_ID(N'HR.FetchOtpState', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE HR.FetchOtpState AS SELECT 1'
GO
ALTER PROCEDURE [HR].[FetchOtpState] ( @UserId SMALLINT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT U.UserId, R.RoleName, O.SecretEnc, CASE WHEN O.PendingAt > DATEADD(MINUTE, -15, SYSDATETIME()) THEN O.PendingEnc END AS PendingEnc, O.EnabledAt,
           CAST(CASE WHEN O.SecretEnc IS NULL THEN 0 ELSE 1 END AS BIT) AS Enabled,
           ISNULL(P.Mode, CASE WHEN R.RoleName IN (N'Admin', N'Principal') THEN 'Optional' ELSE 'Off' END) AS Mode, P.GraceUntil,
           (SELECT COUNT(1) FROM HR.UserOtpRecovery C WHERE C.UserId = U.UserId AND C.UsedAt IS NULL) AS RecoveryLeft
    FROM HR.Users U INNER JOIN HR.RoleMaster R ON R.RoleId = U.RoleId LEFT JOIN HR.UserOtp O ON O.UserId = U.UserId LEFT JOIN HR.OtpPolicy P ON P.RoleId = U.RoleId
    WHERE U.UserId = @UserId;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'HR.FetchSessionState2', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE HR.FetchSessionState2 AS SELECT 1'
GO
-- FetchSessionState with MustSetupOtp (a new procedure: an older API keeps reading the old one).
ALTER PROCEDURE [HR].[FetchSessionState2] ( @UserId SMALLINT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT U.IsActive, U.MustChangePassword, U.MinLoginId,
           CAST(CASE WHEN P.Mode = 'Required' AND ISNULL(P.GraceUntil, '20000101') <= SYSDATETIME() AND O.SecretEnc IS NULL THEN 1 ELSE 0 END AS BIT) AS MustSetupOtp
    FROM HR.Users U LEFT JOIN HR.OtpPolicy P ON P.RoleId = U.RoleId LEFT JOIN HR.UserOtp O ON O.UserId = U.UserId WHERE U.UserId = @UserId;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'HR.MergeOtpPending', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE HR.MergeOtpPending AS SELECT 1'
GO
ALTER PROCEDURE [HR].[MergeOtpPending] ( @UserId SMALLINT, @SecretEnc VARBINARY(200), @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE HR.UserOtp SET PendingEnc = @SecretEnc, PendingAt = SYSDATETIME() WHERE UserId = @UserId;
    IF @@ROWCOUNT = 0 INSERT INTO HR.UserOtp (UserId, PendingEnc, PendingAt) VALUES (@UserId, @SecretEnc, SYSDATETIME());
    SET @Result = 'OK';
    RETURN 0;
END
GO

IF OBJECT_ID(N'HR.MergeOtpConfirm', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE HR.MergeOtpConfirm AS SELECT 1'
GO
-- The pending secret comes into use; new recovery codes replace the old ones. @CodesJson = ["hex", ...]
ALTER PROCEDURE [HR].[MergeOtpConfirm] ( @UserId SMALLINT, @SecretEnc VARBINARY(200), @Step BIGINT, @CodesJson NVARCHAR(MAX), @LoginId BIGINT = 0, @ActionIp VARCHAR(45) = NULL, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    BEGIN TRAN;
    UPDATE HR.UserOtp SET SecretEnc = PendingEnc, PendingEnc = NULL, PendingAt = NULL, LastStep = @Step, EnabledAt = SYSDATETIME() WHERE UserId = @UserId AND PendingEnc = @SecretEnc;
    IF @@ROWCOUNT = 0 BEGIN ROLLBACK; SET @Result = 'Start the set-up again.'; RETURN 1; END
    DELETE HR.UserOtpRecovery WHERE UserId = @UserId;
    INSERT INTO HR.UserOtpRecovery (UserId, CodeHash) SELECT @UserId, CONVERT(BINARY(32), value, 2) FROM OPENJSON(@CodesJson);
    -- sign-ins made elsewhere without OTP end; this one goes on
    UPDATE HR.Users SET MinLoginId = CASE WHEN @LoginId > 0 AND @LoginId - 1 > MinLoginId THEN @LoginId - 1 ELSE MinLoginId END WHERE UserId = @UserId;
    INSERT INTO HR.OtpAudit (UserId, Action, ActionUserId, ActionIp) VALUES (@UserId, N'OTP turned on', @UserId, @ActionIp);
    COMMIT;
    SET @Result = 'OTP is on.';
    RETURN 0;
END
GO

IF OBJECT_ID(N'HR.MergeOtpUse', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE HR.MergeOtpUse AS SELECT 1'
GO
-- Uses a code once: RETURN 1 when this step (or a later one) was used already.
ALTER PROCEDURE [HR].[MergeOtpUse] ( @UserId SMALLINT, @Step BIGINT, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE HR.UserOtp SET LastStep = @Step WHERE UserId = @UserId AND SecretEnc IS NOT NULL AND LastStep < @Step;
    IF @@ROWCOUNT = 0 BEGIN SET @Result = 'This code was used already. Wait for the next one.'; RETURN 1; END
    RETURN 0;
END
GO

IF OBJECT_ID(N'HR.MergeOtpRecoveryUse', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE HR.MergeOtpRecoveryUse AS SELECT 1'
GO
ALTER PROCEDURE [HR].[MergeOtpRecoveryUse] ( @UserId SMALLINT, @CodeHash BINARY(32), @ActionIp VARCHAR(45) = NULL, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    BEGIN TRAN;
    UPDATE HR.UserOtpRecovery SET UsedAt = SYSDATETIME() WHERE UserId = @UserId AND CodeHash = @CodeHash AND UsedAt IS NULL;
    IF @@ROWCOUNT = 0 BEGIN ROLLBACK; SET @Result = 'Wrong code.'; RETURN 1; END
    INSERT INTO HR.OtpAudit (UserId, Action, ActionUserId, ActionIp) VALUES (@UserId, N'Recovery code used', @UserId, @ActionIp);
    COMMIT;
    RETURN 0;
END
GO

IF OBJECT_ID(N'HR.MergeOtpRecoveryNew', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE HR.MergeOtpRecoveryNew AS SELECT 1'
GO
ALTER PROCEDURE [HR].[MergeOtpRecoveryNew] ( @UserId SMALLINT, @CodesJson NVARCHAR(MAX), @ActionIp VARCHAR(45) = NULL, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF NOT EXISTS (SELECT 1 FROM HR.UserOtp WHERE UserId = @UserId AND SecretEnc IS NOT NULL) BEGIN SET @Result = 'OTP is not on.'; RETURN 1; END
    BEGIN TRAN;
    DELETE HR.UserOtpRecovery WHERE UserId = @UserId;
    INSERT INTO HR.UserOtpRecovery (UserId, CodeHash) SELECT @UserId, CONVERT(BINARY(32), value, 2) FROM OPENJSON(@CodesJson);
    INSERT INTO HR.OtpAudit (UserId, Action, ActionUserId, ActionIp) VALUES (@UserId, N'New recovery codes made', @UserId, @ActionIp);
    COMMIT;
    SET @Result = 'New recovery codes made. The old ones no longer work.';
    RETURN 0;
END
GO

IF OBJECT_ID(N'HR.MergeOtpOff', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE HR.MergeOtpOff AS SELECT 1'
GO
-- By the owner (@ActionUserId = @UserId), by an administrator (the user is signed out), or on the server (@ActionUserId NULL).
ALTER PROCEDURE [HR].[MergeOtpOff] ( @UserId SMALLINT, @ActionUserId SMALLINT = NULL, @ActionIp VARCHAR(45) = NULL, @Reason NVARCHAR(150) = NULL, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @Role NVARCHAR(50), @RoleId TINYINT, @Name NVARCHAR(150);
    SELECT @Role = R.RoleName, @RoleId = U.RoleId, @Name = U.DisplayName FROM HR.Users U INNER JOIN HR.RoleMaster R ON R.RoleId = U.RoleId WHERE U.UserId = @UserId;
    IF @Name IS NULL BEGIN SET @Result = 'Login not found.'; RETURN 1; END
    IF NOT EXISTS (SELECT 1 FROM HR.UserOtp WHERE UserId = @UserId AND SecretEnc IS NOT NULL) BEGIN SET @Result = CONCAT('OTP is not on for ', @Name, '.'); RETURN 1; END
    IF @ActionUserId = @UserId AND EXISTS (SELECT 1 FROM HR.OtpPolicy WHERE RoleId = @RoleId AND Mode = 'Required') BEGIN SET @Result = 'OTP is required for your role and cannot be turned off.'; RETURN 1; END
    IF @ActionUserId <> @UserId AND @Role = N'Admin' AND NOT EXISTS (SELECT 1 FROM HR.Users A INNER JOIN HR.RoleMaster R ON R.RoleId = A.RoleId WHERE A.UserId = @ActionUserId AND R.RoleName = N'Admin')
    BEGIN SET @Result = 'Only an administrator can reset an administrator.'; RETURN 1; END
    BEGIN TRAN;
    DELETE HR.UserOtpRecovery WHERE UserId = @UserId;
    DELETE HR.UserOtp WHERE UserId = @UserId;
    IF @ActionUserId IS NULL OR @ActionUserId <> @UserId
        UPDATE HR.Users SET MinLoginId = ISNULL((SELECT MAX(LoginId) FROM HR.UserLoginLog WHERE UserId = @UserId), MinLoginId) WHERE UserId = @UserId;
    INSERT INTO HR.OtpAudit (UserId, Action, ActionUserId, ActionIp) VALUES (@UserId, LEFT(CONCAT(CASE WHEN @ActionUserId IS NULL THEN N'OTP reset on the server' WHEN @ActionUserId = @UserId THEN N'OTP turned off' ELSE N'OTP reset by an administrator' END, N': ' + @Reason), 200), @ActionUserId, @ActionIp);
    COMMIT;
    SET @Result = CASE WHEN @ActionUserId = @UserId THEN 'OTP is off.' ELSE CONCAT('OTP of ', @Name, ' reset. They sign in with the password and can set it up again.') END;
    RETURN 0;
END
GO

IF OBJECT_ID(N'HR.FetchOtpUsers', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE HR.FetchOtpUsers AS SELECT 1'
GO
ALTER PROCEDURE [HR].[FetchOtpUsers]
AS
BEGIN
    SET NOCOUNT ON;
    SELECT U.UserId, U.UserName, U.DisplayName, R.RoleName, CAST(CASE WHEN O.SecretEnc IS NULL THEN 0 ELSE 1 END AS BIT) AS Enabled, O.EnabledAt, U.LastLoginDateTime,
           (SELECT COUNT(1) FROM HR.UserOtpRecovery C WHERE C.UserId = U.UserId AND C.UsedAt IS NULL) AS RecoveryLeft
    FROM HR.Users U INNER JOIN HR.RoleMaster R ON R.RoleId = U.RoleId LEFT JOIN HR.UserOtp O ON O.UserId = U.UserId LEFT JOIN HR.OtpPolicy P ON P.RoleId = U.RoleId
    WHERE U.IsActive = 1 AND R.RoleName <> N'Student' AND (O.SecretEnc IS NOT NULL OR ISNULL(P.Mode, CASE WHEN R.RoleName IN (N'Admin', N'Principal') THEN 'Optional' ELSE 'Off' END) <> 'Off')
    ORDER BY R.RoleName, U.DisplayName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'HR.FetchOtpPolicy', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE HR.FetchOtpPolicy AS SELECT 1'
GO
ALTER PROCEDURE [HR].[FetchOtpPolicy]
AS
BEGIN
    SET NOCOUNT ON;
    SELECT R.RoleId, R.RoleName, ISNULL(P.Mode, CASE WHEN R.RoleName IN (N'Admin', N'Principal') THEN 'Optional' ELSE 'Off' END) AS Mode, P.GraceUntil
    FROM HR.RoleMaster R LEFT JOIN HR.OtpPolicy P ON P.RoleId = R.RoleId WHERE R.RoleName <> N'Student' ORDER BY CASE R.RoleName WHEN N'Admin' THEN 0 WHEN N'Principal' THEN 1 ELSE 2 END, R.RoleName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'HR.FetchOtpAudit', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE HR.FetchOtpAudit AS SELECT 1'
GO
ALTER PROCEDURE [HR].[FetchOtpAudit]
AS
BEGIN
    SET NOCOUNT ON;
    SELECT TOP 200 A.OtpAuditId, A.Action, U.DisplayName AS UserName, ISNULL(B.DisplayName, N'On the server') AS ActionBy, A.ActionIp, A.ActionDateTime
    FROM HR.OtpAudit A LEFT JOIN HR.Users U ON U.UserId = A.UserId LEFT JOIN HR.Users B ON B.UserId = A.ActionUserId ORDER BY A.OtpAuditId DESC;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'HR.MergeOtpPolicy', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE HR.MergeOtpPolicy AS SELECT 1'
GO
ALTER PROCEDURE [HR].[MergeOtpPolicy] ( @RoleId TINYINT, @Mode VARCHAR(10), @GraceDays INT = 7, @CreatedUserId SMALLINT, @ActionIp VARCHAR(45) = NULL, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @Role NVARCHAR(50) = (SELECT RoleName FROM HR.RoleMaster WHERE RoleId = @RoleId);
    IF @Role IS NULL OR @Role = N'Student' BEGIN SET @Result = 'Choose a staff role.'; RETURN 1; END
    IF ISNULL(@Mode, '') NOT IN ('Off', 'Optional', 'Required') OR ISNULL(@GraceDays, -1) NOT BETWEEN 0 AND 60 BEGIN SET @Result = 'Choose the mode and 0 to 60 days.'; RETURN 1; END
    IF @Mode = 'Required' AND EXISTS (SELECT 1 FROM HR.Users WHERE UserId = @CreatedUserId AND RoleId = @RoleId) AND NOT EXISTS (SELECT 1 FROM HR.UserOtp WHERE UserId = @CreatedUserId AND SecretEnc IS NOT NULL)
    BEGIN SET @Result = 'Set up OTP for your own login first.'; RETURN 1; END
    DECLARE @Until DATETIME2(0) = CASE WHEN @Mode = 'Required' THEN DATEADD(DAY, @GraceDays, SYSDATETIME()) END;
    BEGIN TRAN;
    UPDATE HR.OtpPolicy SET Mode = @Mode, GraceUntil = @Until, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE() WHERE RoleId = @RoleId;
    IF @@ROWCOUNT = 0 INSERT INTO HR.OtpPolicy (RoleId, Mode, GraceUntil, ModifiedUserId) VALUES (@RoleId, @Mode, @Until, @CreatedUserId);
    INSERT INTO HR.OtpAudit (Action, ActionUserId, ActionIp) VALUES (CONCAT(N'OTP for role ', @Role, N' set to ', @Mode, CASE WHEN @Mode = 'Required' THEN CONCAT(N' after ', @GraceDays, N' days') END), @CreatedUserId, @ActionIp);
    COMMIT;
    SET @Result = CONCAT('OTP for ', @Role, ' set to ', @Mode, '.');
    RETURN 0;
END
GO
