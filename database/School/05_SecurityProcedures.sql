/*=========================================================================================================
  School database : SECURITY (HR) PROCEDURES + DEFAULT MASTER DATA
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

/*=========================================================================================================
                                       HR.MergeScreenCatalog
                                       Called on every API start with the screens from ScreenCatalog.cs.
                                       Adds/updates screens, makes sure the built-in roles exist, and gives
                                       default rights for any role-screen pair that has none yet (existing
                                       rights set in Screen Rights are never overwritten).
  @ScreensJson = [{"ScreenCode":"CLASS","ScreenName":"Class","ModuleName":"Academic Management",
                   "DisplayOrder":40,"IsImplemented":true,"Teacher":"view","Student":"none"}, ...]
============================================================================================================*/
IF OBJECT_ID(N'HR.MergeScreenCatalog', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE HR.MergeScreenCatalog AS SELECT 1'
GO

ALTER PROCEDURE [HR].[MergeScreenCatalog]
(
      @ScreensJson NVARCHAR(MAX)
    , @Result      NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;

    INSERT INTO HR.RoleMaster (RoleName, IsSystemRole)
    SELECT R.RoleName, 1
    FROM (VALUES (N'Admin'), (N'Teacher'), (N'Student')) R(RoleName)
    WHERE NOT EXISTS (SELECT 1 FROM HR.RoleMaster M WHERE M.RoleName = R.RoleName);

    DECLARE @S TABLE (ScreenCode NVARCHAR(50) PRIMARY KEY, ScreenName NVARCHAR(100), ModuleName NVARCHAR(100),
                      DisplayOrder INT, IsImplemented BIT, Teacher NVARCHAR(10), Student NVARCHAR(10));
    INSERT INTO @S
    SELECT ScreenCode, ScreenName, ModuleName, DisplayOrder, IsImplemented, Teacher, Student
    FROM OPENJSON(@ScreensJson) WITH (
          ScreenCode NVARCHAR(50) '$.ScreenCode', ScreenName NVARCHAR(100) '$.ScreenName', ModuleName NVARCHAR(100) '$.ModuleName'
        , DisplayOrder INT '$.DisplayOrder', IsImplemented BIT '$.IsImplemented'
        , Teacher NVARCHAR(10) '$.Teacher', Student NVARCHAR(10) '$.Student');

    UPDATE M SET M.ScreenName = S.ScreenName, M.ModuleName = S.ModuleName, M.DisplayOrder = S.DisplayOrder,
                 M.IsImplemented = S.IsImplemented, M.IsActive = 1, M.ModifiedDateTime = GETDATE()
    FROM HR.ScreenMaster M INNER JOIN @S S ON S.ScreenCode = M.ScreenCode;

    INSERT INTO HR.ScreenMaster (ScreenCode, ScreenName, ModuleName, DisplayOrder, IsImplemented)
    SELECT S.ScreenCode, S.ScreenName, S.ModuleName, S.DisplayOrder, S.IsImplemented
    FROM @S S WHERE NOT EXISTS (SELECT 1 FROM HR.ScreenMaster M WHERE M.ScreenCode = S.ScreenCode);

    -- screens no longer in the catalog are hidden, not deleted
    UPDATE HR.ScreenMaster SET IsActive = 0, ModifiedDateTime = GETDATE()
    WHERE IsActive = 1 AND ScreenCode NOT IN (SELECT ScreenCode FROM @S);

    INSERT INTO HR.RoleScreenRights (RoleId, ScreenId, CanView, CanAdd, CanEdit, CanDelete)
    SELECT R.RoleId, M.ScreenId,
           CASE WHEN R.RoleName = N'Admin' THEN 1
                WHEN R.RoleName = N'Teacher' AND S.Teacher IN ('view', 'full') THEN 1
                WHEN R.RoleName = N'Student' AND S.Student IN ('view', 'full') THEN 1 ELSE 0 END,
           X.FullRights, X.FullRights, X.FullRights
    FROM HR.RoleMaster R
    CROSS JOIN HR.ScreenMaster M
    INNER JOIN @S S ON S.ScreenCode = M.ScreenCode
    CROSS APPLY (SELECT CAST(CASE WHEN R.RoleName = N'Admin' THEN 1
                                  WHEN R.RoleName = N'Teacher' AND S.Teacher = 'full' THEN 1
                                  WHEN R.RoleName = N'Student' AND S.Student = 'full' THEN 1 ELSE 0 END AS BIT) AS FullRights) X
    WHERE R.IsSystemRole = 1
      AND NOT EXISTS (SELECT 1 FROM HR.RoleScreenRights RS WHERE RS.RoleId = R.RoleId AND RS.ScreenId = M.ScreenId);

    SET @Result = 'Screens synchronised successfully.';
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       LOGIN
============================================================================================================*/
IF OBJECT_ID(N'HR.FetchUserForLogin', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE HR.FetchUserForLogin AS SELECT 1'
GO
-- EXEC HR.FetchUserForLogin @UserName = N'admin'
ALTER PROCEDURE [HR].[FetchUserForLogin]
(
    @UserName NVARCHAR(50)
)
AS
BEGIN
    SET NOCOUNT ON;
    SELECT U.UserId, U.UserName, U.PasswordHash, U.DisplayName, U.RoleId, R.RoleName, U.StaffId, U.StudentId, U.IsActive
    FROM HR.Users U
    INNER JOIN HR.RoleMaster R ON R.RoleId = U.RoleId
    WHERE U.UserName = LTRIM(RTRIM(@UserName));
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'HR.MergeUserLogin', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE HR.MergeUserLogin AS SELECT 1'
GO
-- Records a successful sign-in. The returned @LoginId is stamped on every row saved in that session.
ALTER PROCEDURE [HR].[MergeUserLogin]
(
      @UserId    SMALLINT
    , @IpAddress VARCHAR(45) = NULL
    , @UserAgent NVARCHAR(300) = NULL
    , @LoginId   BIGINT = NULL OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    INSERT INTO HR.UserLoginLog (UserId, IpAddress, UserAgent) VALUES (@UserId, @IpAddress, LEFT(@UserAgent, 300));
    SET @LoginId = SCOPE_IDENTITY();
    UPDATE HR.Users SET LastLoginDateTime = GETDATE() WHERE UserId = @UserId;
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

IF OBJECT_ID(N'HR.FetchUserProfile', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE HR.FetchUserProfile AS SELECT 1'
GO
-- EXEC HR.FetchUserProfile @UserId = 1
ALTER PROCEDURE [HR].[FetchUserProfile]
(
    @UserId SMALLINT
)
AS
BEGIN
    SET NOCOUNT ON;
    SELECT U.UserId, U.UserName, U.DisplayName, U.RoleId, R.RoleName, U.StaffId, U.StudentId, U.IsActive
    FROM HR.Users U
    INNER JOIN HR.RoleMaster R ON R.RoleId = U.RoleId
    WHERE U.UserId = @UserId;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'HR.MergeChangePassword', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE HR.MergeChangePassword AS SELECT 1'
GO
ALTER PROCEDURE [HR].[MergeChangePassword]
(
      @UserId          SMALLINT
    , @NewPasswordHash NVARCHAR(200)
    , @LoginId         BIGINT = 0
    , @Result          NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    -- other sign-ins of this login end; this one (@LoginId) goes on
    UPDATE HR.Users SET PasswordHash = @NewPasswordHash, MustChangePassword = 0, MinLoginId = CASE WHEN @LoginId > 0 THEN @LoginId - 1 ELSE MinLoginId END,
           ModifiedUserId = @UserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
    WHERE UserId = @UserId;
    INSERT INTO HR.PasswordResetLog (UserId, Method, ResetUserId, LoginId) VALUES (@UserId, N'Self', @UserId, @LoginId);
    SET @Result = 'Password changed successfully.';
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       HR.MergeStudentLoginUser  (student / parent sign-in by date of birth)
  Makes sure the student has a login row (username = admission number, role Student) and returns its UserId.
  A closed login (discontinued / TC) is refused. @PasswordHash is a random hash from the API: these logins
  are opened with the roll number and date of birth, not a password.
============================================================================================================*/
IF OBJECT_ID(N'HR.MergeStudentLoginUser', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE HR.MergeStudentLoginUser AS SELECT 1'
GO
ALTER PROCEDURE [HR].[MergeStudentLoginUser]
(
      @StudentId    INT
    , @PasswordHash NVARCHAR(200)
    , @UserName     NVARCHAR(50) = NULL OUTPUT
    , @Result       NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @UserId SMALLINT, @IsActive BIT;
    SELECT @UserId = UserId, @IsActive = IsActive, @UserName = UserName FROM HR.Users WHERE StudentId = @StudentId;

    IF @UserId IS NOT NULL
    BEGIN
        IF @IsActive = 0
        BEGIN
            SET @Result = 'This student login is closed. Please contact the school office.';
            RETURN 1;
        END
        RETURN 0;
    END

    DECLARE @RoleId TINYINT = (SELECT RoleId FROM HR.RoleMaster WHERE RoleName = N'Student');
    SELECT @UserName = S.AdmissionNo FROM SchoolAcad.StudAdmnInfo S WHERE S.StudentId = @StudentId AND S.StudentStatus = N'Active';
    IF @UserName IS NULL OR @RoleId IS NULL
    BEGIN
        SET @Result = 'Student not found.';
        RETURN 1;
    END
    IF EXISTS (SELECT 1 FROM HR.Users WHERE UserName = @UserName)
    BEGIN
        SET @Result = 'A login with this admission number already exists for someone else. Please contact the school office.';
        RETURN 1;
    END

    INSERT INTO HR.Users (UserName, PasswordHash, DisplayName, Email, MobileNo, RoleId, StudentId, IsActive)
    SELECT S.AdmissionNo, @PasswordHash, CONCAT_WS(' ', S.FirstName, S.MiddleName, S.LastName), S.Email,
           COALESCE(S.MobileNo, S.FatherMobileNo, S.MotherMobileNo), @RoleId, S.StudentId, 1
    FROM SchoolAcad.StudAdmnInfo S WHERE S.StudentId = @StudentId;

    SET @Result = 'Student login created.';
    SET NOCOUNT OFF;
    RETURN 0;
END
GO
/*=========================================================================================================
                                       MENU / SCREEN RIGHTS
============================================================================================================*/
IF OBJECT_ID(N'HR.FetchUserMenu', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE HR.FetchUserMenu AS SELECT 1'
GO
-- Screens the role can view, with its rights. Admin sees everything with full rights.
-- A staff login with its own screens (HasCustomRights) sees only those, plus the Dashboard.
-- EXEC HR.FetchUserMenu @RoleId = 2, @UserId = 2
ALTER PROCEDURE [HR].[FetchUserMenu]
(
      @RoleId TINYINT
    , @UserId SMALLINT = NULL
)
AS
BEGIN
    SET NOCOUNT ON;
    IF EXISTS (SELECT 1 FROM HR.Users U INNER JOIN HR.RoleMaster R ON R.RoleId = U.RoleId WHERE U.UserId = @UserId AND U.HasCustomRights = 1 AND R.RoleName NOT IN (N'Admin', N'Student'))
    BEGIN
        SELECT SM.ScreenCode, SM.ScreenName, SM.ModuleName, SM.IsImplemented, CAST(1 AS BIT) AS CanView, ISNULL(US.CanAdd, 0) AS CanAdd, ISNULL(US.CanEdit, 0) AS CanEdit, ISNULL(US.CanDelete, 0) AS CanDelete
        FROM HR.ScreenMaster SM LEFT JOIN HR.UserScreenRights US ON US.ScreenId = SM.ScreenId AND US.UserId = @UserId
        WHERE SM.IsActive = 1 AND (US.CanView = 1 OR SM.ScreenCode = N'DASHBOARD')
        ORDER BY SM.DisplayOrder;
        RETURN;
    END
    DECLARE @IsAdmin BIT = CASE WHEN EXISTS (SELECT 1 FROM HR.RoleMaster WHERE RoleId = @RoleId AND RoleName = N'Admin') THEN 1 ELSE 0 END;

    SELECT
          SM.ScreenCode
        , SM.ScreenName
        , SM.ModuleName
        , SM.IsImplemented
        , CAST(CASE WHEN @IsAdmin = 1 THEN 1 ELSE RS.CanView   END AS BIT) AS CanView
        , CAST(CASE WHEN @IsAdmin = 1 THEN 1 ELSE RS.CanAdd    END AS BIT) AS CanAdd
        , CAST(CASE WHEN @IsAdmin = 1 THEN 1 ELSE RS.CanEdit   END AS BIT) AS CanEdit
        , CAST(CASE WHEN @IsAdmin = 1 THEN 1 ELSE RS.CanDelete END AS BIT) AS CanDelete
    FROM HR.ScreenMaster SM
    LEFT JOIN HR.RoleScreenRights RS ON RS.ScreenId = SM.ScreenId AND RS.RoleId = @RoleId
    WHERE SM.IsActive = 1 AND (@IsAdmin = 1 OR RS.CanView = 1)
    ORDER BY SM.DisplayOrder;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'HR.FetchScreenRight', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE HR.FetchScreenRight AS SELECT 1'
GO
-- EXEC HR.FetchScreenRight @RoleId = 2, @ScreenCode = N'CLASS'
ALTER PROCEDURE [HR].[FetchScreenRight]
(
      @RoleId     TINYINT
    , @ScreenCode NVARCHAR(50)
    , @UserId     SMALLINT = NULL
)
AS
BEGIN
    SET NOCOUNT ON;
    IF EXISTS (SELECT 1 FROM HR.Users U INNER JOIN HR.RoleMaster R ON R.RoleId = U.RoleId WHERE U.UserId = @UserId AND U.HasCustomRights = 1 AND R.RoleName NOT IN (N'Admin', N'Student'))
    BEGIN
        SELECT CAST(1 AS BIT) AS CanView, ISNULL(US.CanAdd, 0) AS CanAdd, ISNULL(US.CanEdit, 0) AS CanEdit, ISNULL(US.CanDelete, 0) AS CanDelete
        FROM HR.ScreenMaster SM LEFT JOIN HR.UserScreenRights US ON US.ScreenId = SM.ScreenId AND US.UserId = @UserId
        WHERE SM.ScreenCode = @ScreenCode AND SM.IsActive = 1 AND (US.CanView = 1 OR SM.ScreenCode = N'DASHBOARD');
        RETURN;
    END
    SELECT RS.CanView, RS.CanAdd, RS.CanEdit, RS.CanDelete
    FROM HR.RoleScreenRights RS
    INNER JOIN HR.ScreenMaster SM ON SM.ScreenId = RS.ScreenId
    WHERE RS.RoleId = @RoleId AND SM.ScreenCode = @ScreenCode AND SM.IsActive = 1;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'HR.FetchRoleMaster', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE HR.FetchRoleMaster AS SELECT 1'
GO
-- EXEC HR.FetchRoleMaster @ActiveOnly = 0
ALTER PROCEDURE [HR].[FetchRoleMaster] ( @ActiveOnly BIT = 1 )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT RoleId, RoleName, IsSystemRole, IsActive FROM HR.RoleMaster
    WHERE (@ActiveOnly = 0 OR IsActive = 1) ORDER BY RoleId;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'HR.MergeRoleMaster', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE HR.MergeRoleMaster AS SELECT 1'
GO
ALTER PROCEDURE [HR].[MergeRoleMaster]
(
      @EditId        TINYINT = 0
    , @RoleName      NVARCHAR(50)
    , @IsActive      BIT = 1
    , @CreatedUserId SMALLINT
    , @LoginId       BIGINT = 0
    , @Result        NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @RoleName = LTRIM(RTRIM(@RoleName));

    IF ISNULL(@RoleName, '') = ''
    BEGIN
        SET @Result = 'Role name is required.';
        RETURN 1;
    END
    IF EXISTS (SELECT 1 FROM HR.RoleMaster WHERE RoleName = @RoleName AND RoleId <> @EditId)
    BEGIN
        SET @Result = 'Role already exists.';
        RETURN 1;
    END

    IF @EditId = 0
    BEGIN
        INSERT INTO HR.RoleMaster (RoleName, IsSystemRole, IsActive, CreatedUserId, LoginId)
        VALUES (@RoleName, 0, @IsActive, @CreatedUserId, @LoginId);
        SET @Result = 'Role saved successfully.';
    END
    ELSE
    BEGIN
        IF EXISTS (SELECT 1 FROM HR.RoleMaster WHERE RoleId = @EditId AND IsSystemRole = 1)
        BEGIN
            SET @Result = 'Built-in roles cannot be changed.';
            RETURN 1;
        END
        UPDATE HR.RoleMaster SET RoleName = @RoleName, IsActive = @IsActive,
               ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE RoleId = @EditId;
        SET @Result = 'Role updated successfully.';
    END

    SET NOCOUNT OFF;
    RETURN 0;
END
GO

IF OBJECT_ID(N'HR.FetchRoleScreenRights', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE HR.FetchRoleScreenRights AS SELECT 1'
GO
-- EXEC HR.FetchRoleScreenRights @RoleId = 2
ALTER PROCEDURE [HR].[FetchRoleScreenRights] ( @RoleId TINYINT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT
          SM.ScreenId
        , SM.ScreenCode
        , SM.ScreenName
        , SM.ModuleName
        , SM.IsImplemented
        , ISNULL(RS.CanView, 0)   AS CanView
        , ISNULL(RS.CanAdd, 0)    AS CanAdd
        , ISNULL(RS.CanEdit, 0)   AS CanEdit
        , ISNULL(RS.CanDelete, 0) AS CanDelete
    FROM HR.ScreenMaster SM
    LEFT JOIN HR.RoleScreenRights RS ON RS.ScreenId = SM.ScreenId AND RS.RoleId = @RoleId
    WHERE SM.IsActive = 1
    ORDER BY SM.DisplayOrder;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'HR.MergeRoleScreenRights', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE HR.MergeRoleScreenRights AS SELECT 1'
GO
-- @RightsJson = [{"ScreenId":1,"CanView":true,"CanAdd":false,"CanEdit":false,"CanDelete":false}, ...]
ALTER PROCEDURE [HR].[MergeRoleScreenRights]
(
      @RoleId        TINYINT
    , @RightsJson    NVARCHAR(MAX)
    , @CreatedUserId SMALLINT
    , @LoginId       BIGINT = 0
    , @Result        NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;

    IF NOT EXISTS (SELECT 1 FROM HR.RoleMaster WHERE RoleId = @RoleId)
    BEGIN
        SET @Result = 'Role not found.';
        RETURN 1;
    END
    IF EXISTS (SELECT 1 FROM HR.RoleMaster WHERE RoleId = @RoleId AND RoleName = N'Admin')
    BEGIN
        SET @Result = 'Admin always has full rights.';
        RETURN 1;
    END
    IF ISJSON(@RightsJson) <> 1
    BEGIN
        SET @Result = 'Rights list is not valid.';
        RETURN 1;
    END

    DECLARE @R TABLE (ScreenId SMALLINT PRIMARY KEY, CanView BIT, CanAdd BIT, CanEdit BIT, CanDelete BIT);
    INSERT INTO @R
    SELECT ScreenId,
           -- Add / Edit / Delete imply View
           CAST(CASE WHEN CanView = 1 OR CanAdd = 1 OR CanEdit = 1 OR CanDelete = 1 THEN 1 ELSE 0 END AS BIT),
           ISNULL(CanAdd, 0), ISNULL(CanEdit, 0), ISNULL(CanDelete, 0)
    FROM OPENJSON(@RightsJson) WITH (ScreenId SMALLINT '$.ScreenId', CanView BIT '$.CanView', CanAdd BIT '$.CanAdd',
                                     CanEdit BIT '$.CanEdit', CanDelete BIT '$.CanDelete')
    WHERE ScreenId IN (SELECT ScreenId FROM HR.ScreenMaster);

    BEGIN TRAN;

    UPDATE RS SET RS.CanView = R.CanView, RS.CanAdd = R.CanAdd, RS.CanEdit = R.CanEdit, RS.CanDelete = R.CanDelete,
                  RS.ModifiedUserId = @CreatedUserId, RS.ModifiedDateTime = GETDATE(), RS.LoginId = @LoginId
    FROM HR.RoleScreenRights RS INNER JOIN @R R ON R.ScreenId = RS.ScreenId
    WHERE RS.RoleId = @RoleId;

    INSERT INTO HR.RoleScreenRights (RoleId, ScreenId, CanView, CanAdd, CanEdit, CanDelete, CreatedUserId, LoginId)
    SELECT @RoleId, R.ScreenId, R.CanView, R.CanAdd, R.CanEdit, R.CanDelete, @CreatedUserId, @LoginId
    FROM @R R WHERE NOT EXISTS (SELECT 1 FROM HR.RoleScreenRights RS WHERE RS.RoleId = @RoleId AND RS.ScreenId = R.ScreenId);

    COMMIT TRAN;

    SET @Result = CONCAT('Rights saved successfully for ', (SELECT RoleName FROM HR.RoleMaster WHERE RoleId = @RoleId),
                         '. Users of this role see the change at their next sign-in.');
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       USERS
============================================================================================================*/
IF OBJECT_ID(N'HR.FetchUsers', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE HR.FetchUsers AS SELECT 1'
GO
-- Logins for staff and administrators (student logins are listed under Student Records).
-- EXEC HR.FetchUsers @ActiveOnly = NULL
ALTER PROCEDURE [HR].[FetchUsers] ( @ActiveOnly BIT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT
          U.UserId
        , U.UserName
        , U.DisplayName
        , U.Email
        , U.MobileNo
        , U.RoleId
        , R.RoleName
        , U.StaffId
        , SBI.StaffCode
        , U.IsActive
        , U.LastLoginDateTime
    FROM HR.Users U
    INNER JOIN HR.RoleMaster R ON R.RoleId = U.RoleId
    LEFT  JOIN Staff.BasicInfo SBI ON SBI.StaffId = U.StaffId
    WHERE U.StudentId IS NULL
      AND (@ActiveOnly IS NULL OR U.IsActive = @ActiveOnly)
    ORDER BY R.RoleId, U.DisplayName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'HR.MergeUsers', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE HR.MergeUsers AS SELECT 1'
GO
ALTER PROCEDURE [HR].[MergeUsers]
(
      @EditId        SMALLINT = 0
    , @UserName      NVARCHAR(50)
    , @PasswordHash  NVARCHAR(200) = NULL     -- NULL on edit keeps the current password
    , @DisplayName   NVARCHAR(150)
    , @Email         NVARCHAR(150) = NULL
    , @MobileNo      VARCHAR(15) = NULL
    , @RoleId        TINYINT
    , @IsActive      BIT
    , @CreatedUserId SMALLINT
    , @LoginId       BIGINT = 0
    , @Result        NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @UserName = LTRIM(RTRIM(@UserName));
    SET @DisplayName = LTRIM(RTRIM(@DisplayName));

    IF ISNULL(@UserName, '') = '' OR LEN(@UserName) < 3 OR ISNULL(@DisplayName, '') = ''
    BEGIN
        SET @Result = 'Username (at least 3 characters) and display name are required.';
        RETURN 1;
    END
    IF NOT EXISTS (SELECT 1 FROM HR.RoleMaster WHERE RoleId = @RoleId AND IsActive = 1)
    BEGIN
        SET @Result = 'Role not found.';
        RETURN 1;
    END
    IF EXISTS (SELECT 1 FROM HR.RoleMaster WHERE RoleId = @RoleId AND RoleName = N'Student')
    BEGIN
        SET @Result = 'Student logins are created during admission.';
        RETURN 1;
    END
    IF @RoleId = (SELECT RoleId FROM HR.RoleMaster WHERE RoleName = N'Admin') AND NOT EXISTS (SELECT 1 FROM HR.Users A INNER JOIN HR.RoleMaster R ON R.RoleId = A.RoleId WHERE A.UserId = @CreatedUserId AND R.RoleName = N'Admin')
    BEGIN
        SET @Result = 'Only an administrator can give the Admin role.';
        RETURN 1;
    END
    IF EXISTS (SELECT 1 FROM HR.Users WHERE UserName = @UserName AND UserId <> @EditId)
    BEGIN
        SET @Result = 'Username already exists.';
        RETURN 1;
    END

    IF @EditId = 0
    BEGIN
        IF ISNULL(@PasswordHash, '') = ''
        BEGIN
            SET @Result = 'Password is required.';
            RETURN 1;
        END
        INSERT INTO HR.Users (UserName, PasswordHash, DisplayName, Email, MobileNo, RoleId, IsActive, CreatedUserId, LoginId)
        VALUES (@UserName, @PasswordHash, @DisplayName, @Email, @MobileNo, @RoleId, @IsActive, @CreatedUserId, @LoginId);
        SET @Result = 'User saved successfully.';
    END
    ELSE
    BEGIN
        DECLARE @OldRoleId TINYINT, @StudentId INT;
        SELECT @OldRoleId = RoleId, @StudentId = StudentId FROM HR.Users WHERE UserId = @EditId;
        IF @OldRoleId IS NULL
        BEGIN
            SET @Result = 'User record not found.';
            RETURN 1;
        END
        IF @StudentId IS NOT NULL
        BEGIN
            SET @Result = 'Student logins are managed from Student Records.';
            RETURN 1;
        END
        IF @OldRoleId = (SELECT RoleId FROM HR.RoleMaster WHERE RoleName = N'Admin') AND NOT EXISTS (SELECT 1 FROM HR.Users A INNER JOIN HR.RoleMaster R ON R.RoleId = A.RoleId WHERE A.UserId = @CreatedUserId AND R.RoleName = N'Admin')
        BEGIN
            SET @Result = 'Only an administrator can change an administrator login.';
            RETURN 1;
        END
        IF @EditId = @CreatedUserId AND (@IsActive = 0 OR @RoleId <> @OldRoleId)
        BEGIN
            SET @Result = 'You cannot deactivate yourself or change your own role.';
            RETURN 1;
        END

        UPDATE HR.Users SET
              UserName         = @UserName
            , PasswordHash     = ISNULL(NULLIF(@PasswordHash, ''), PasswordHash)
            , DisplayName      = @DisplayName
            , Email            = @Email
            , MobileNo         = @MobileNo
            , RoleId           = @RoleId
            , IsActive         = @IsActive
            -- a new password or role ends the sign-ins already open (not your own)
            , MinLoginId       = CASE WHEN @EditId <> @CreatedUserId AND (NULLIF(@PasswordHash, '') IS NOT NULL OR @RoleId <> RoleId) THEN ISNULL((SELECT MAX(LoginId) FROM HR.UserLoginLog WHERE UserId = @EditId), MinLoginId) ELSE MinLoginId END
            , ModifiedUserId   = @CreatedUserId
            , ModifiedDateTime = GETDATE()
            , LoginId          = @LoginId
        WHERE UserId = @EditId;
        IF NULLIF(@PasswordHash, '') IS NOT NULL
            INSERT INTO HR.PasswordResetLog (UserId, Method, ResetUserId, LoginId) VALUES (@EditId, N'UserManagement', @CreatedUserId, @LoginId);
        SET @Result = 'User updated successfully.';
    END

    SET NOCOUNT OFF;
    RETURN 0;
END
GO

IF OBJECT_ID(N'HR.MergeFirstAdmin', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE HR.MergeFirstAdmin AS SELECT 1'
GO
-- Used once, at school registration, to create the first administrator.
ALTER PROCEDURE [HR].[MergeFirstAdmin]
(
      @UserName      NVARCHAR(50)
    , @PasswordHash  NVARCHAR(200)
    , @DisplayName   NVARCHAR(150)
    , @Email         NVARCHAR(150) = NULL
    , @MobileNo      VARCHAR(15) = NULL
    , @Result        NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    IF EXISTS (SELECT 1 FROM HR.Users)
    BEGIN
        SET @Result = 'The school already has users.';
        RETURN 1;
    END
    INSERT INTO HR.Users (UserName, PasswordHash, DisplayName, Email, MobileNo, RoleId, IsActive)
    VALUES (LTRIM(RTRIM(@UserName)), @PasswordHash, @DisplayName, @Email, @MobileNo,
            (SELECT RoleId FROM HR.RoleMaster WHERE RoleName = N'Admin'), 1);
    SET @Result = 'Administrator created successfully.';
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       SchoolAcad.MergeDefaultMasters
                                       Fills empty lookup masters with common values (runs on every start;
                                       a master that already has rows is left alone).
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeDefaultMasters', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeDefaultMasters AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[MergeDefaultMasters]
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @UserId SMALLINT = (SELECT TOP 1 U.UserId FROM HR.Users U INNER JOIN HR.RoleMaster R ON R.RoleId = U.RoleId
                                WHERE R.RoleName = N'Admin' ORDER BY U.UserId);
    IF @UserId IS NULL RETURN 0;   -- no admin yet

    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.RoomTypeMaster)
        INSERT INTO SchoolAcad.RoomTypeMaster (RoomTypeName, CreatedUserId, LoginId)
        VALUES (N'Classroom', @UserId, 0), (N'Science Lab', @UserId, 0), (N'Computer Lab', @UserId, 0),
               (N'Library', @UserId, 0), (N'Auditorium', @UserId, 0);

    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.SubjectTypeMaster)
        INSERT INTO SchoolAcad.SubjectTypeMaster (SubjectTypeName, DisplayOrder, CreatedUserId, LoginId)
        VALUES (N'Theory', 1, @UserId, 0), (N'Practical', 2, @UserId, 0), (N'Project', 3, @UserId, 0), (N'Viva', 4, @UserId, 0);

    IF NOT EXISTS (SELECT 1 FROM Academic.ReligionMaster)
        INSERT INTO Academic.ReligionMaster (ReligionName, CreatedUserId, LoginId)
        VALUES (N'Hindu', @UserId, 0), (N'Christian', @UserId, 0), (N'Muslim', @UserId, 0), (N'Sikh', @UserId, 0),
               (N'Buddhist', @UserId, 0), (N'Jain', @UserId, 0), (N'Other', @UserId, 0);

    IF NOT EXISTS (SELECT 1 FROM Academic.CommunityMaster)
        INSERT INTO Academic.CommunityMaster (CommunityName, CreatedUserId, LoginId)
        VALUES (N'OC', @UserId, 0), (N'BC', @UserId, 0), (N'MBC', @UserId, 0), (N'DNC', @UserId, 0),
               (N'SC', @UserId, 0), (N'ST', @UserId, 0), (N'SCA', @UserId, 0);

    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.EventCategoryMaster)
        INSERT INTO SchoolAcad.EventCategoryMaster (CategoryName, ColorCode, IsHoliday, DisplayOrder, CreatedUserId, LoginId)
        VALUES (N'Holiday', N'#C4372F', 1, 1, @UserId, 0), (N'Examination', N'#2457C5', 0, 2, @UserId, 0),
               (N'Sports Day', N'#1F8A4C', 0, 3, @UserId, 0), (N'Parents Meeting', N'#B7791F', 0, 4, @UserId, 0),
               (N'Cultural Event', N'#7B4FC4', 0, 5, @UserId, 0);

    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.GradeMaster)
        INSERT INTO SchoolAcad.GradeMaster (GradeName, MinPercentage, MaxPercentage, GradePoint, Description, IsPass, DisplayOrder, CreatedUserId, LoginId)
        VALUES (N'A1', 91, 100, 10, N'Outstanding', 1, 1, @UserId, 0),    (N'A2', 81, 90.99, 9, N'Excellent', 1, 2, @UserId, 0),
               (N'B1', 71, 80.99, 8, N'Very good', 1, 3, @UserId, 0),     (N'B2', 61, 70.99, 7, N'Good', 1, 4, @UserId, 0),
               (N'C1', 51, 60.99, 6, N'Above average', 1, 5, @UserId, 0), (N'C2', 41, 50.99, 5, N'Average', 1, 6, @UserId, 0),
               (N'D', 35, 40.99, 4, N'Pass', 1, 7, @UserId, 0),           (N'E', 0, 34.99, 0, N'Needs improvement', 0, 8, @UserId, 0);

    IF NOT EXISTS (SELECT 1 FROM Staff.LeaveType)
        INSERT INTO Staff.LeaveType (LeaveTypeName, ShortCode, DaysPerYear, IsPaid, DisplayOrder, CreatedUserId, LoginId)
        VALUES (N'Casual Leave', N'CL', 12, 1, 1, @UserId, 0), (N'Medical Leave', N'ML', 10, 1, 2, @UserId, 0),
               (N'Paid Leave', N'PL', 15, 1, 3, @UserId, 0), (N'Unpaid Leave', N'LOP', 0, 0, 4, @UserId, 0);

    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.LetterTemplate)
        INSERT INTO SchoolAcad.LetterTemplate (TemplateName, LetterType, Subject, Body, Terms, SignatoryName, SignatoryTitle, IsDefault, CreatedUserId, LoginId)
        VALUES (N'Standard joining letter', N'JoiningLetter', N'Appointment as {{Designation}}',
                N'Dear {{StaffName}},' + CHAR(10) + CHAR(10)
              + N'We are pleased to appoint you as **{{Designation}}** in the {{Department}} department of {{SchoolName}}, with effect from **{{DateOfJoining}}**.' + CHAR(10) + CHAR(10)
              + N'Your staff code is {{StaffCode}}. You will report to {{ReportingTo}}. Your monthly salary will be **Rs. {{MonthlySalary}}** ({{PayScale}}).' + CHAR(10) + CHAR(10)
              + N'You will be on probation for {{ProbationMonths}} months from the date of joining. Please report to the school office on {{DateOfJoining}} with your original certificates.' + CHAR(10) + CHAR(10)
              + N'We welcome you to {{SchoolName}} and wish you a rewarding career with us.',
                N'- Working hours are as per the school timetable and staff attendance rules.' + CHAR(10)
              + N'- Leave is governed by the school''s leave policy (Casual, Medical and Paid leave).' + CHAR(10)
              + N'- Either party may end the appointment with one month''s notice or one month''s salary in lieu of notice.' + CHAR(10)
              + N'- You will follow the rules and code of conduct of the school as revised from time to time.',
                NULL, N'Principal', 1, @UserId, 0);

    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.IdCardTemplate)
        INSERT INTO SchoolAcad.IdCardTemplate (TemplateName, Orientation, PrimaryColor, AccentColor, TitleText, Fields, ValidityText, SignatureLabel, PrintBack, BackText, IsDefault, CreatedUserId, LoginId)
        VALUES (N'Classic blue', N'Portrait', N'#1D4ED8', N'#F59E0B', N'STUDENT IDENTITY CARD', N'class,rollNo,admissionNo,dob,bloodGroup,fatherName,mobile', NULL, N'Principal', 1,
                N'If found, please return this card to the school office. This card is the property of the school and must be carried every day.', 1, @UserId, 0);

    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.DocumentTypeMaster)
        INSERT INTO SchoolAcad.DocumentTypeMaster (DocumentTypeName, Description, IsMandatory, NeedsDocumentNo, DisplayOrder, CreatedUserId, LoginId)
        VALUES (N'Birth Certificate', N'Issued by the municipality / panchayat', 1, 1, 1, @UserId, 0),
               (N'Aadhaar Card', N'Student''s Aadhaar (12 digits)', 1, 1, 2, @UserId, 0),
               (N'Previous School TC', N'Transfer certificate from the last school attended', 0, 1, 3, @UserId, 0),
               (N'Previous Mark Sheet', N'Last year''s / last exam''s mark sheet', 0, 0, 4, @UserId, 0),
               (N'Community Certificate', N'Caste / community certificate', 0, 1, 5, @UserId, 0),
               (N'Income Certificate', N'For fee concession and scholarships', 0, 1, 6, @UserId, 0),
               (N'Medical Certificate', N'Fitness / vaccination record', 0, 0, 7, @UserId, 0),
               (N'Parent ID Proof', N'Aadhaar / voter ID / passport of a parent', 0, 1, 8, @UserId, 0),
               (N'Address Proof', N'Ration card / electricity bill / rental agreement', 0, 0, 9, @UserId, 0),
               (N'Other Document', NULL, 0, 0, 10, @UserId, 0);

    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       USER-WISE SCREEN RIGHTS
  A staff login either follows its role (HasCustomRights = 0) or has only the screens assigned to it
  (HasCustomRights = 1, HR.UserScreenRights). Dashboard stays visible. Admin and Student logins cannot be customised.
============================================================================================================*/
IF OBJECT_ID(N'HR.FetchRightsUsers', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE HR.FetchRightsUsers AS SELECT 1'
GO
ALTER PROCEDURE [HR].[FetchRightsUsers]
AS
BEGIN
    SET NOCOUNT ON;
    SELECT U.UserId, U.UserName, U.DisplayName, U.RoleId, R.RoleName, U.StaffId, B.Designation, B.PhotoPath, U.HasCustomRights, U.IsActive,
           CASE WHEN U.HasCustomRights = 1 THEN (SELECT COUNT(1) FROM HR.UserScreenRights X WHERE X.UserId = U.UserId AND X.CanView = 1)
                ELSE (SELECT COUNT(1) FROM HR.RoleScreenRights X WHERE X.RoleId = U.RoleId AND X.CanView = 1) END AS ScreenCount
    FROM HR.Users U INNER JOIN HR.RoleMaster R ON R.RoleId = U.RoleId
    LEFT JOIN Staff.BasicInfo B ON B.StaffId = U.StaffId
    WHERE R.RoleName NOT IN (N'Admin', N'Student') AND U.IsActive = 1
    ORDER BY U.DisplayName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'HR.FetchUserScreenRights', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE HR.FetchUserScreenRights AS SELECT 1'
GO
-- Every screen with the rights this login really has now (its own list, or its role's).
ALTER PROCEDURE [HR].[FetchUserScreenRights] ( @UserId SMALLINT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT SM.ScreenId, SM.ScreenCode, SM.ScreenName, SM.ModuleName, SM.IsImplemented,
           CAST(CASE WHEN SM.ScreenCode = N'DASHBOARD' THEN 1 ELSE ISNULL(CASE WHEN U.HasCustomRights = 1 THEN US.CanView ELSE RS.CanView END, 0) END AS BIT) AS CanView,
           CAST(ISNULL(CASE WHEN U.HasCustomRights = 1 THEN US.CanAdd    ELSE RS.CanAdd    END, 0) AS BIT) AS CanAdd,
           CAST(ISNULL(CASE WHEN U.HasCustomRights = 1 THEN US.CanEdit   ELSE RS.CanEdit   END, 0) AS BIT) AS CanEdit,
           CAST(ISNULL(CASE WHEN U.HasCustomRights = 1 THEN US.CanDelete ELSE RS.CanDelete END, 0) AS BIT) AS CanDelete,
           CAST(ISNULL(RS.CanView, 0) AS BIT) AS RoleView, CAST(ISNULL(RS.CanAdd, 0) AS BIT) AS RoleAdd,
           CAST(ISNULL(RS.CanEdit, 0) AS BIT) AS RoleEdit, CAST(ISNULL(RS.CanDelete, 0) AS BIT) AS RoleDelete
    FROM HR.Users U CROSS JOIN HR.ScreenMaster SM
    LEFT JOIN HR.RoleScreenRights RS ON RS.ScreenId = SM.ScreenId AND RS.RoleId = U.RoleId
    LEFT JOIN HR.UserScreenRights US ON US.ScreenId = SM.ScreenId AND US.UserId = U.UserId
    WHERE U.UserId = @UserId AND SM.IsActive = 1
    ORDER BY SM.DisplayOrder;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'HR.MergeUserScreenRights', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE HR.MergeUserScreenRights AS SELECT 1'
GO
ALTER PROCEDURE [HR].[MergeUserScreenRights]
(
      @UserId SMALLINT, @Custom BIT, @RightsJson NVARCHAR(MAX) = NULL      -- [{ScreenId, CanView, CanAdd, CanEdit, CanDelete}]
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Name NVARCHAR(150), @Role NVARCHAR(50);
    SELECT @Name = U.DisplayName, @Role = R.RoleName FROM HR.Users U INNER JOIN HR.RoleMaster R ON R.RoleId = U.RoleId WHERE U.UserId = @UserId;
    IF @Name IS NULL BEGIN SET @Result = 'Login not found.'; RETURN 1; END
    IF @Role IN (N'Admin', N'Student') BEGIN SET @Result = 'Only staff logins can have their own screens.'; RETURN 1; END
    IF @UserId = @CreatedUserId BEGIN SET @Result = 'You cannot change your own access.'; RETURN 1; END
    IF @Custom = 1 AND ISNULL(ISJSON(@RightsJson), 0) = 0 BEGIN SET @Result = 'No screens were sent.'; RETURN 1; END
    SET XACT_ABORT ON;
    BEGIN TRAN;
    UPDATE HR.Users SET HasCustomRights = @Custom, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId WHERE UserId = @UserId;
    DELETE FROM HR.UserScreenRights WHERE UserId = @UserId;
    IF @Custom = 1
        INSERT INTO HR.UserScreenRights (UserId, ScreenId, CanView, CanAdd, CanEdit, CanDelete, CreatedUserId, LoginId)
        SELECT @UserId, J.ScreenId, 1, ISNULL(J.CanAdd, 0), ISNULL(J.CanEdit, 0), ISNULL(J.CanDelete, 0), @CreatedUserId, @LoginId
        FROM OPENJSON(@RightsJson) WITH (ScreenId SMALLINT, CanView BIT, CanAdd BIT, CanEdit BIT, CanDelete BIT) J
        INNER JOIN HR.ScreenMaster SM ON SM.ScreenId = J.ScreenId
        WHERE J.CanView = 1 OR J.CanAdd = 1 OR J.CanEdit = 1 OR J.CanDelete = 1;
    COMMIT;
    SET @Result = CASE WHEN @Custom = 1 THEN CONCAT('Screens assigned to ', @Name, '. The menu changes at the next page refresh or sign-in.')
                       ELSE CONCAT(@Name, ' now has the same access as the ', @Role, ' role.') END;
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       SESSION STATE, STAFF PASSWORDS, STAFF ROLES
============================================================================================================*/
IF OBJECT_ID(N'HR.FetchSessionState', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE HR.FetchSessionState AS SELECT 1'
GO
ALTER PROCEDURE [HR].[FetchSessionState] ( @UserId SMALLINT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT IsActive, MustChangePassword, MinLoginId FROM HR.Users WHERE UserId = @UserId;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'HR.FetchStaffLogins', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE HR.FetchStaffLogins AS SELECT 1'
GO
-- Every non-student login with its last password reset (never the password).
ALTER PROCEDURE [HR].[FetchStaffLogins]
AS
BEGIN
    SET NOCOUNT ON;
    SELECT U.UserId, U.UserName, U.DisplayName, R.RoleName, U.StaffId, B.StaffCode, B.Designation, U.MobileNo, U.IsActive, U.MustChangePassword, U.LastLoginDateTime,
           L.ResetDateTime, L.Method AS ResetMethod, RU.DisplayName AS ResetByName
    FROM HR.Users U INNER JOIN HR.RoleMaster R ON R.RoleId = U.RoleId
    LEFT JOIN Staff.BasicInfo B ON B.StaffId = U.StaffId
    OUTER APPLY (SELECT TOP 1 X.ResetDateTime, X.Method, X.ResetUserId FROM HR.PasswordResetLog X WHERE X.UserId = U.UserId ORDER BY X.PasswordResetLogId DESC) L
    LEFT JOIN HR.Users RU ON RU.UserId = L.ResetUserId
    WHERE U.StudentId IS NULL AND R.RoleName <> N'Student'
    ORDER BY U.IsActive DESC, U.DisplayName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'HR.MergeStaffPassword', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE HR.MergeStaffPassword AS SELECT 1'
GO
ALTER PROCEDURE [HR].[MergeStaffPassword]
(
      @UserId SMALLINT, @PasswordHash NVARCHAR(200), @Method NVARCHAR(20), @MustChange BIT = 1
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Name NVARCHAR(150), @Role NVARCHAR(50), @Student INT;
    SELECT @Name = U.DisplayName, @Role = R.RoleName, @Student = U.StudentId FROM HR.Users U INNER JOIN HR.RoleMaster R ON R.RoleId = U.RoleId WHERE U.UserId = @UserId;
    IF @Name IS NULL BEGIN SET @Result = 'Login not found.'; RETURN 1; END
    IF @Student IS NOT NULL OR @Role = N'Student' BEGIN SET @Result = 'Students sign in with the date of birth; there is no password to reset here.'; RETURN 1; END
    IF @UserId = @CreatedUserId BEGIN SET @Result = 'Use "Change password" for your own password.'; RETURN 1; END
    IF @Role = N'Admin' AND NOT EXISTS (SELECT 1 FROM HR.Users A INNER JOIN HR.RoleMaster R ON R.RoleId = A.RoleId WHERE A.UserId = @CreatedUserId AND R.RoleName = N'Admin')
    BEGIN SET @Result = 'Only an administrator can reset an administrator password.'; RETURN 1; END
    SET XACT_ABORT ON;
    BEGIN TRAN;
    UPDATE HR.Users SET PasswordHash = @PasswordHash, MustChangePassword = @MustChange, MinLoginId = ISNULL((SELECT MAX(LoginId) FROM HR.UserLoginLog WHERE UserId = @UserId), MinLoginId),
           ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId WHERE UserId = @UserId;
    IF OBJECT_ID(N'HR.AccessLog', N'U') IS NOT NULL UPDATE HR.AccessLog SET Cleared = 1 WHERE UserId = @UserId AND Cleared = 0 AND Status = 'WrongPassword' AND AttemptAt > DATEADD(MINUTE, -15, SYSDATETIME());
    INSERT INTO HR.PasswordResetLog (UserId, Method, ResetUserId, LoginId) VALUES (@UserId, @Method, @CreatedUserId, @LoginId);
    COMMIT;
    SET @Result = CONCAT('Password of ', @Name, ' reset.', CASE WHEN @MustChange = 1 THEN ' A new one must be chosen at the next sign-in.' ELSE '' END);
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

IF OBJECT_ID(N'HR.FetchStaffRoles', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE HR.FetchStaffRoles AS SELECT 1'
GO
-- Each active staff member: login + role, class teacher of, subjects taught (current year). Office logins without a staff record too.
ALTER PROCEDURE [HR].[FetchStaffRoles]
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Y TINYINT = (SELECT TOP 1 AcadYearId FROM SchoolAcad.AcademicYear WHERE IsActive = 1 ORDER BY FromDate DESC);
    SELECT B.StaffId, B.StaffCode, CONCAT_WS(' ', B.FirstName, B.LastName) AS StaffName, B.Designation, B.StaffType, U.UserId, U.UserName, U.RoleId, R.RoleName, U.IsActive AS LoginActive, U.HasCustomRights,
           (SELECT STRING_AGG(CONCAT(CM.ClassName, N' - ', SM.SectionName), N', ') FROM SchoolAcad.ClassSectionAllotment C INNER JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = C.ClassId
             INNER JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = C.SectionId WHERE C.ClassTeacherStaffId = B.StaffId AND C.AcadYearId = @Y AND C.IsActive = 1) AS ClassTeacherOf,
           (SELECT COUNT(1) FROM SchoolAcad.TeacherSubjectAllotment T INNER JOIN SchoolAcad.ClassSectionAllotment C ON C.ClassSectionAllotmentId = T.ClassSectionAllotmentId
             WHERE T.StaffId = B.StaffId AND T.IsActive = 1 AND C.AcadYearId = @Y) AS SubjectAllotments
    FROM Staff.BasicInfo B LEFT JOIN HR.Users U ON U.StaffId = B.StaffId LEFT JOIN HR.RoleMaster R ON R.RoleId = U.RoleId
    WHERE B.IsActive = 1
    UNION ALL
    SELECT NULL, NULL, U.DisplayName, N'Office login', NULL, U.UserId, U.UserName, U.RoleId, R.RoleName, U.IsActive, U.HasCustomRights, NULL, 0
    FROM HR.Users U INNER JOIN HR.RoleMaster R ON R.RoleId = U.RoleId WHERE U.StaffId IS NULL AND U.StudentId IS NULL AND R.RoleName <> N'Student' AND U.IsActive = 1
    ORDER BY 3;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'HR.MergeStaffRole', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE HR.MergeStaffRole AS SELECT 1'
GO
ALTER PROCEDURE [HR].[MergeStaffRole] ( @UserId SMALLINT, @RoleId TINYINT, @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Name NVARCHAR(150), @Old NVARCHAR(50), @New NVARCHAR(50) = (SELECT RoleName FROM HR.RoleMaster WHERE RoleId = @RoleId AND IsActive = 1), @Student INT;
    SELECT @Name = U.DisplayName, @Old = R.RoleName, @Student = U.StudentId FROM HR.Users U INNER JOIN HR.RoleMaster R ON R.RoleId = U.RoleId WHERE U.UserId = @UserId;
    IF @Name IS NULL OR @Student IS NOT NULL BEGIN SET @Result = 'Staff login not found.'; RETURN 1; END
    IF @New IS NULL OR @New = N'Student' BEGIN SET @Result = 'Choose a staff role.'; RETURN 1; END
    IF @UserId = @CreatedUserId BEGIN SET @Result = 'You cannot change your own role.'; RETURN 1; END
    IF @Old = @New BEGIN SET @Result = CONCAT(@Name, ' already has the ', @New, ' role.'); RETURN 1; END
    IF (@Old = N'Admin' OR @New = N'Admin') AND NOT EXISTS (SELECT 1 FROM HR.Users A INNER JOIN HR.RoleMaster R ON R.RoleId = A.RoleId WHERE A.UserId = @CreatedUserId AND R.RoleName = N'Admin')
    BEGIN SET @Result = 'Only an administrator can give or remove the Admin role.'; RETURN 1; END
    UPDATE HR.Users SET RoleId = @RoleId, MinLoginId = ISNULL((SELECT MAX(LoginId) FROM HR.UserLoginLog WHERE UserId = @UserId), MinLoginId),
           ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId WHERE UserId = @UserId;
    SET @Result = CONCAT(@Name, ' is now ', @New, ' (was ', @Old, '). They must sign in again.');
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

IF OBJECT_ID(N'HR.MergeStandardRoles', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE HR.MergeStandardRoles AS SELECT 1'
GO
-- Adds Principal, Vice Principal and Office Staff with starting rights when missing. Existing roles are not touched.
ALTER PROCEDURE [HR].[MergeStandardRoles] ( @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    IF NOT EXISTS (SELECT 1 FROM HR.Users A INNER JOIN HR.RoleMaster R ON R.RoleId = A.RoleId WHERE A.UserId = @CreatedUserId AND R.RoleName = N'Admin')
    BEGIN SET @Result = 'Only an administrator can add the standard roles.'; RETURN 1; END
    SET XACT_ABORT ON;
    BEGIN TRAN;
    DECLARE @New TABLE (RoleId TINYINT, RoleName NVARCHAR(50));
    INSERT INTO HR.RoleMaster (RoleName, IsSystemRole, IsActive, CreatedUserId, LoginId)
    OUTPUT inserted.RoleId, inserted.RoleName INTO @New
    SELECT V.N, 0, 1, @CreatedUserId, @LoginId FROM (VALUES (N'Principal'), (N'Vice Principal'), (N'Office Staff')) V(N)
    WHERE NOT EXISTS (SELECT 1 FROM HR.RoleMaster R WHERE R.RoleName = V.N);
    INSERT INTO HR.RoleScreenRights (RoleId, ScreenId, CanView, CanAdd, CanEdit, CanDelete, CreatedUserId, LoginId)
    SELECT N.RoleId, S.ScreenId, 1, X.Full1, X.Full1, 0, @CreatedUserId, @LoginId
    FROM @New N CROSS JOIN HR.ScreenMaster S
    CROSS APPLY (SELECT CAST(CASE
        WHEN N.RoleName <> N'Office Staff' AND S.ScreenCode IN (N'LEAVE_APPROVAL', N'MARK_VERIFY', N'LESSON_PLAN', N'CIRCULAR', N'ANNOUNCEMENT', N'EVENT', N'LEAVE', N'SUGGESTION', N'CLASS_TEACHER') THEN 1
        WHEN N.RoleName = N'Office Staff' AND S.ScreenCode IN (N'STUDENT_APPLICATION', N'STUDENT_ADMISSION', N'PREVIOUS_SCHOOL', N'STUDENT_RECORD', N'STUDENT_DOCUMENT', N'ROLL_NUMBER', N'ID_CARD', N'ALUMNI', N'TRANSFER_CERTIFICATE', N'STAFF_ATTENDANCE', N'CIRCULAR', N'LEAVE', N'SUGGESTION') THEN 1
        ELSE 0 END AS BIT) AS Full1) X
    WHERE S.IsActive = 1 AND (X.Full1 = 1 OR S.ScreenCode = N'DASHBOARD'
        OR (N.RoleName <> N'Office Staff' AND S.ScreenCode NOT IN (N'USERS', N'SCREEN_RIGHTS', N'STAFF_PASSWORD', N'STAFF_ROLE', N'MY_PROFILE')));
    DECLARE @Names NVARCHAR(200) = (SELECT STRING_AGG(RoleName, N', ') FROM @New);
    COMMIT;
    SET @Result = CASE WHEN @Names IS NULL THEN N'The standard roles already exist.' ELSE CONCAT(N'Roles added: ', @Names, N'. Adjust them in Screen Rights.') END;
    SET NOCOUNT OFF;
    RETURN 0;
END
GO
