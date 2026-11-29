/*=========================================================================================================
  Forgot password: a 6-digit code e-mailed to the login's registered address.
  The code is stored only as a keyed hash; it works once, for 10 minutes, with 5 tries. At most 3 codes an hour per login.
  Students sign in with the date of birth and are not covered.
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO
IF OBJECT_ID(N'[HR].[PasswordResetCode]', N'U') IS NULL
    CREATE TABLE [HR].[PasswordResetCode]
    (
        PasswordResetCodeId INT             NOT NULL   IDENTITY(1,1),
        UserId              SMALLINT        NOT NULL,
        CodeHash            BINARY(32)      NOT NULL,
        SentTo              NVARCHAR(150)   NOT NULL,
        CreatedAt           DATETIME2(0)    NOT NULL   DEFAULT SYSDATETIME(),
        ExpiresAt           DATETIME2(0)    NOT NULL,
        Attempts            TINYINT         NOT NULL   DEFAULT 0,
        VerifiedAt          DATETIME2(0)    NULL,
        UsedAt              DATETIME2(0)    NULL,
        IpAddress           VARCHAR(45)     NULL,
        CONSTRAINT  PK__PasswordResetCode       PRIMARY KEY (PasswordResetCodeId),
        CONSTRAINT  FK__PasswordResetCode__User FOREIGN KEY (UserId) REFERENCES HR.Users(UserId)
    )
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX__PasswordResetCode__User')
    CREATE INDEX IX__PasswordResetCode__User ON HR.PasswordResetCode (UserId, CreatedAt);
GO
-- Access Log: ResetSent (code e-mailed) and ResetDone (password changed by e-mail code)
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = N'CK__AccessLog__Status3')
BEGIN
    IF OBJECT_ID(N'HR.CK__AccessLog__Status2', N'C') IS NOT NULL ALTER TABLE HR.AccessLog DROP CONSTRAINT CK__AccessLog__Status2;
    IF OBJECT_ID(N'HR.CK__AccessLog__Status', N'C') IS NOT NULL ALTER TABLE HR.AccessLog DROP CONSTRAINT CK__AccessLog__Status;
    ALTER TABLE HR.AccessLog ADD CONSTRAINT CK__AccessLog__Status3 CHECK (Status IN ('Success', 'WrongPassword', 'UnknownUser', 'Locked', 'Blocked', 'Inactive', 'AmcExpired', 'ClassAsked', 'OtpAsked', 'ResetSent', 'ResetVerified', 'ResetDone'));
END
GO
-- 07_AccessLog.sql runs before this file and would put its older constraint back on every start
IF OBJECT_ID(N'HR.CK__AccessLog__Status2', N'C') IS NOT NULL ALTER TABLE HR.AccessLog DROP CONSTRAINT CK__AccessLog__Status2;
GO

IF OBJECT_ID(N'HR.FetchUserByEmail', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE HR.FetchUserByEmail AS SELECT 1'
GO
-- The active staff login with this e-mail; nothing when there is none, or more than one (no guess is made).
ALTER PROCEDURE [HR].[FetchUserByEmail] ( @Email NVARCHAR(150) )
AS
BEGIN
    SET NOCOUNT ON;
    SET @Email = LTRIM(RTRIM(ISNULL(@Email, N'')));
    IF LEN(@Email) < 5 OR CHARINDEX(N'@', @Email) = 0 RETURN 0;
    IF (SELECT COUNT(1) FROM HR.Users U INNER JOIN HR.RoleMaster R ON R.RoleId = U.RoleId WHERE U.IsActive = 1 AND U.StudentId IS NULL AND R.RoleName <> N'Student' AND LOWER(LTRIM(RTRIM(U.Email))) = LOWER(@Email)) <> 1 RETURN 0;
    SELECT U.UserId, U.UserName, U.DisplayName, U.Email
    FROM HR.Users U INNER JOIN HR.RoleMaster R ON R.RoleId = U.RoleId
    WHERE U.IsActive = 1 AND U.StudentId IS NULL AND R.RoleName <> N'Student' AND LOWER(LTRIM(RTRIM(U.Email))) = LOWER(@Email);
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'HR.MergePasswordResetCode', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE HR.MergePasswordResetCode AS SELECT 1'
GO
-- A new code for the login; earlier unused codes stop working. RETURN 1 = too many codes this hour.
ALTER PROCEDURE [HR].[MergePasswordResetCode] ( @UserId SMALLINT, @CodeHash BINARY(32), @SentTo NVARCHAR(150), @IpAddress VARCHAR(45) = NULL, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    BEGIN TRAN;
    IF (SELECT COUNT(1) FROM HR.PasswordResetCode WITH (UPDLOCK, HOLDLOCK) WHERE UserId = @UserId AND CreatedAt > DATEADD(HOUR, -1, SYSDATETIME())) >= 3
    BEGIN ROLLBACK; SET @Result = 'Too many codes this hour.'; RETURN 1; END
    UPDATE HR.PasswordResetCode SET UsedAt = SYSDATETIME() WHERE UserId = @UserId AND UsedAt IS NULL;
    INSERT INTO HR.PasswordResetCode (UserId, CodeHash, SentTo, ExpiresAt, IpAddress) VALUES (@UserId, @CodeHash, @SentTo, DATEADD(MINUTE, 10, SYSDATETIME()), @IpAddress);
    DELETE FROM HR.PasswordResetCode WHERE CreatedAt < DATEADD(DAY, -30, SYSDATETIME());
    COMMIT;
    SET @Result = 'OK';
    RETURN 0;
END
GO

IF OBJECT_ID(N'HR.MergePasswordResetVerify', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE HR.MergePasswordResetVerify AS SELECT 1'
GO
-- Checks the code against the login's newest code. Each try counts; after 5 the code is dead. @CodeId = the code that matched.
ALTER PROCEDURE [HR].[MergePasswordResetVerify] ( @UserId SMALLINT, @CodeHash BINARY(32), @CodeId INT = NULL OUTPUT, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @Id INT, @Hash BINARY(32), @Tries TINYINT;
    BEGIN TRAN;
    SELECT TOP 1 @Id = PasswordResetCodeId, @Hash = CodeHash, @Tries = Attempts FROM HR.PasswordResetCode WITH (UPDLOCK, HOLDLOCK)
    WHERE UserId = @UserId AND UsedAt IS NULL AND VerifiedAt IS NULL AND ExpiresAt > SYSDATETIME() ORDER BY PasswordResetCodeId DESC;
    IF @Id IS NULL BEGIN COMMIT; SET @Result = 'The code has expired. Ask for a new one.'; RETURN 1; END
    IF @Tries >= 5 BEGIN UPDATE HR.PasswordResetCode SET UsedAt = SYSDATETIME() WHERE PasswordResetCodeId = @Id; COMMIT; SET @Result = 'Too many wrong codes. Ask for a new one.'; RETURN 1; END
    UPDATE HR.PasswordResetCode SET Attempts = Attempts + 1 WHERE PasswordResetCodeId = @Id;
    IF @Hash <> @CodeHash BEGIN COMMIT; SET @Result = 'Wrong code.'; RETURN 1; END
    UPDATE HR.PasswordResetCode SET VerifiedAt = SYSDATETIME() WHERE PasswordResetCodeId = @Id;
    COMMIT;
    SET @CodeId = @Id; SET @Result = 'OK';
    RETURN 0;
END
GO

IF OBJECT_ID(N'HR.MergePasswordResetComplete', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE HR.MergePasswordResetComplete AS SELECT 1'
GO
-- The new password, once, within 15 minutes of the code being verified. Every session of the login ends.
ALTER PROCEDURE [HR].[MergePasswordResetComplete] ( @CodeId INT, @UserId SMALLINT, @PasswordHash NVARCHAR(200), @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    BEGIN TRAN;
    UPDATE HR.PasswordResetCode SET UsedAt = SYSDATETIME()
    WHERE PasswordResetCodeId = @CodeId AND UserId = @UserId AND UsedAt IS NULL AND VerifiedAt > DATEADD(MINUTE, -15, SYSDATETIME());
    IF @@ROWCOUNT = 0 BEGIN ROLLBACK; SET @Result = 'This reset has expired. Start again.'; RETURN 1; END
    IF NOT EXISTS (SELECT 1 FROM HR.Users WHERE UserId = @UserId AND IsActive = 1) BEGIN ROLLBACK; SET @Result = 'This login is not active.'; RETURN 1; END
    UPDATE HR.Users SET PasswordHash = @PasswordHash, MustChangePassword = 0, MinLoginId = ISNULL((SELECT MAX(LoginId) FROM HR.UserLoginLog WHERE UserId = @UserId), MinLoginId),
           ModifiedUserId = @UserId, ModifiedDateTime = GETDATE() WHERE UserId = @UserId;
    INSERT INTO HR.PasswordResetLog (UserId, Method, ResetUserId) VALUES (@UserId, N'EmailCode', @UserId);
    UPDATE HR.AccessLog SET Cleared = 1 WHERE UserId = @UserId AND Cleared = 0 AND Status = 'WrongPassword';
    COMMIT;
    SET @Result = 'Password changed. Sign in with the new password.';
    RETURN 0;
END
GO

IF OBJECT_ID(N'HR.MergeAccessEvent', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE HR.MergeAccessEvent AS SELECT 1'
GO
ALTER PROCEDURE [HR].[MergeAccessEvent] ( @UserId SMALLINT = NULL, @SignInBy VARCHAR(10), @IpAddress VARCHAR(45), @UserAgent NVARCHAR(300) = NULL, @Status VARCHAR(15), @Reason NVARCHAR(60) = NULL, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    INSERT INTO HR.AccessLog (UserId, SignInBy, IpAddress, UserAgent, Status, Reason) VALUES (@UserId, @SignInBy, @IpAddress, LEFT(@UserAgent, 300), @Status, @Reason);
    RETURN 0;
END
GO
