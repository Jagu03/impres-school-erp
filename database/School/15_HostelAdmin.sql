/*=========================================================================================================
  Hostel Management: Delete on the hostel master screens, and Warden Admin accounts.
  Delete: a record can be deleted only when nothing uses it (no stay, visitor, request, attendance, leave or duty was ever
  recorded against it); otherwise it is made inactive instead. Every delete is written to SchoolAcad.DeletedRecordLog
  (EntityType = screen code), the same log as the other master screens.
  Warden Admin: a login role with full rights on every Hostel screen (and the Dashboard), for the people who run the hostels.
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

IF OBJECT_ID(N'Hostel.FetchDeleteImpact', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.FetchDeleteImpact AS SELECT 1'
GO
-- What uses the record. Effect: Block (cannot delete) or Remove (deleted with it). No rows = safe to delete.
-- EXEC Hostel.FetchDeleteImpact @Screen = N'HOSTEL', @Id = 1
ALTER PROCEDURE [Hostel].[FetchDeleteImpact] ( @Screen NVARCHAR(30), @Id INT )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @R TABLE (Label NVARCHAR(100), Total INT, Effect NVARCHAR(10));
    IF @Screen = N'HOSTEL'
        INSERT INTO @R SELECT * FROM (VALUES
            (N'Rooms', (SELECT COUNT(1) FROM Hostel.Room WHERE HostelId = @Id), N'Block'),
            (N'Wardens & hostel staff', (SELECT COUNT(1) FROM Hostel.Warden WHERE HostelId = @Id), N'Block'),
            (N'Visitors', (SELECT COUNT(1) FROM Hostel.Visitor WHERE HostelId = @Id), N'Block'),
            (N'Maintenance requests', (SELECT COUNT(1) FROM Hostel.MaintenanceRequest WHERE HostelId = @Id), N'Block'),
            (N'Student attendance', (SELECT COUNT(1) FROM Hostel.StudentAttendance WHERE HostelId = @Id), N'Block'),
            (N'Student leave', (SELECT COUNT(1) FROM Hostel.StudentLeave WHERE HostelId = @Id), N'Block'),
            (N'Gate records', (SELECT COUNT(1) FROM Hostel.StudentMovement WHERE HostelId = @Id), N'Block'),
            (N'Duty roster', (SELECT COUNT(1) FROM Hostel.DutyRoster WHERE HostelId = @Id), N'Block')) V(L, T, E);
    ELSE IF @Screen = N'HOSTEL_ROOM_TYPE'
        INSERT INTO @R VALUES (N'Rooms of this type', (SELECT COUNT(1) FROM Hostel.Room WHERE HostelRoomTypeId = @Id), N'Block');
    ELSE IF @Screen = N'HOSTEL_ROOM'
        INSERT INTO @R SELECT * FROM (VALUES
            (N'Student stays (current and past)', (SELECT COUNT(1) FROM Hostel.StudentAllocation A INNER JOIN Hostel.Bed B ON B.BedId = A.BedId WHERE B.HostelRoomId = @Id), N'Block'),
            (N'Maintenance requests', (SELECT COUNT(1) FROM Hostel.MaintenanceRequest WHERE HostelRoomId = @Id), N'Block'),
            (N'Beds', (SELECT COUNT(1) FROM Hostel.Bed WHERE HostelRoomId = @Id), N'Remove')) V(L, T, E);
    ELSE IF @Screen = N'HOSTEL_SHIFT'
        INSERT INTO @R SELECT * FROM (VALUES
            (N'Wardens & hostel staff on this shift', (SELECT COUNT(1) FROM Hostel.Warden WHERE ShiftId = @Id), N'Block'),
            (N'Duty roster entries', (SELECT COUNT(1) FROM Hostel.DutyRoster WHERE ShiftId = @Id), N'Block')) V(L, T, E);
    ELSE IF @Screen = N'HOSTEL_WARDEN'
        INSERT INTO @R SELECT * FROM (VALUES
            (N'Attendance days', (SELECT COUNT(1) FROM Hostel.StaffAttendance WHERE WardenId = @Id), N'Block'),
            (N'Leave requests', (SELECT COUNT(1) FROM Hostel.WardenLeave WHERE WardenId = @Id), N'Block'),
            (N'Substitute for leave', (SELECT COUNT(1) FROM Hostel.WardenLeave WHERE SubstituteWardenId = @Id), N'Block'),
            (N'Duty roster entries', (SELECT COUNT(1) FROM Hostel.DutyRoster WHERE WardenId = @Id), N'Block'),
            (N'Maintenance requests assigned', (SELECT COUNT(1) FROM Hostel.MaintenanceRequest WHERE AssignedWardenId = @Id), N'Block')) V(L, T, E);
    SELECT Label, Total, Effect FROM @R WHERE Total > 0;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Hostel.FetchDeleteName', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.FetchDeleteName AS SELECT 1'
GO
ALTER PROCEDURE [Hostel].[FetchDeleteName] ( @Screen NVARCHAR(30), @Id INT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT CASE @Screen
        WHEN N'HOSTEL' THEN (SELECT HostelName FROM Hostel.HostelMaster WHERE HostelId = @Id)
        WHEN N'HOSTEL_ROOM_TYPE' THEN (SELECT RoomTypeName FROM Hostel.RoomType WHERE HostelRoomTypeId = @Id)
        WHEN N'HOSTEL_ROOM' THEN (SELECT CONCAT(H.HostelName, N' - Room ', R.RoomNo) FROM Hostel.Room R INNER JOIN Hostel.HostelMaster H ON H.HostelId = R.HostelId WHERE R.HostelRoomId = @Id)
        WHEN N'HOSTEL_SHIFT' THEN (SELECT ShiftName FROM Hostel.Shift WHERE ShiftId = @Id)
        WHEN N'HOSTEL_WARDEN' THEN (SELECT CONCAT(LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N'')))), N' (', W.StaffRole, N')') FROM Hostel.Warden W INNER JOIN Staff.BasicInfo S ON S.StaffId = W.StaffId WHERE W.WardenId = @Id)
    END AS EntityName;
END
GO

IF OBJECT_ID(N'Hostel.MergeDelete', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.MergeDelete AS SELECT 1'
GO
-- Deletes a hostel master record when nothing uses it (checked again inside the transaction) and logs it.
ALTER PROCEDURE [Hostel].[MergeDelete] ( @Screen NVARCHAR(30), @Id INT, @Reason NVARCHAR(300), @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @Name NVARCHAR(250), @Json NVARCHAR(MAX);
    DECLARE @Impact TABLE (Label NVARCHAR(100), Total INT, Effect NVARCHAR(10));
    SET @Reason = LTRIM(RTRIM(ISNULL(@Reason, N'')));
    IF @Screen NOT IN (N'HOSTEL', N'HOSTEL_ROOM_TYPE', N'HOSTEL_ROOM', N'HOSTEL_SHIFT', N'HOSTEL_WARDEN') BEGIN SET @Result = N'Delete is not available on this screen.'; RETURN 1; END
    IF LEN(@Reason) < 5 BEGIN SET @Result = N'Reason: at least 5 characters.'; RETURN 1; END
    SET TRANSACTION ISOLATION LEVEL SERIALIZABLE;
    BEGIN TRAN;
    DECLARE @N TABLE (EntityName NVARCHAR(250));
    INSERT INTO @N EXEC Hostel.FetchDeleteName @Screen, @Id;
    SELECT @Name = EntityName FROM @N;
    IF @Name IS NULL BEGIN ROLLBACK; SET @Result = N'Record not found.'; RETURN 1; END
    INSERT INTO @Impact EXEC Hostel.FetchDeleteImpact @Screen, @Id;
    IF EXISTS (SELECT 1 FROM @Impact WHERE Effect = N'Block')
    BEGIN ROLLBACK; SET @Result = CONCAT(N'"', @Name, N'" is in use (', (SELECT STRING_AGG(CONCAT(Label, N': ', Total), N', ') FROM @Impact WHERE Effect = N'Block'), N'). Make it inactive instead.'); RETURN 1; END

    IF @Screen = N'HOSTEL'
    BEGIN SET @Json = (SELECT * FROM Hostel.HostelMaster WHERE HostelId = @Id FOR JSON PATH, WITHOUT_ARRAY_WRAPPER); DELETE FROM Hostel.HostelMaster WHERE HostelId = @Id; END
    ELSE IF @Screen = N'HOSTEL_ROOM_TYPE'
    BEGIN SET @Json = (SELECT * FROM Hostel.RoomType WHERE HostelRoomTypeId = @Id FOR JSON PATH, WITHOUT_ARRAY_WRAPPER); DELETE FROM Hostel.RoomType WHERE HostelRoomTypeId = @Id; END
    ELSE IF @Screen = N'HOSTEL_ROOM'
    BEGIN SET @Json = (SELECT * FROM Hostel.Room WHERE HostelRoomId = @Id FOR JSON PATH, WITHOUT_ARRAY_WRAPPER); DELETE FROM Hostel.Bed WHERE HostelRoomId = @Id; DELETE FROM Hostel.Room WHERE HostelRoomId = @Id; END
    ELSE IF @Screen = N'HOSTEL_SHIFT'
    BEGIN SET @Json = (SELECT * FROM Hostel.Shift WHERE ShiftId = @Id FOR JSON PATH, WITHOUT_ARRAY_WRAPPER); DELETE FROM Hostel.Shift WHERE ShiftId = @Id; END
    ELSE IF @Screen = N'HOSTEL_WARDEN'
    BEGIN SET @Json = (SELECT * FROM Hostel.Warden WHERE WardenId = @Id FOR JSON PATH, WITHOUT_ARRAY_WRAPPER); DELETE FROM Hostel.Warden WHERE WardenId = @Id; END

    INSERT INTO SchoolAcad.DeletedRecordLog (EntityType, EntityId, EntityName, Reason, RecordJson, ImpactJson, DeletedUserId, LoginId)
    VALUES (@Screen, @Id, @Name, @Reason, @Json, (SELECT * FROM @Impact FOR JSON PATH), @CreatedUserId, @LoginId);
    COMMIT;
    SET @Result = CONCAT(N'"', @Name, N'" deleted.');
    RETURN 0;
END
GO

/*------------------------------------------------------------------------------------------ Warden Admin */
IF OBJECT_ID(N'Hostel.MergeWardenAdminRole', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.MergeWardenAdminRole AS SELECT 1'
GO
-- Makes sure the "Warden Admin" role exists with full rights on every Hostel screen and View on the Dashboard.
-- Not Warden Admin Accounts itself (only the school Admin creates Warden Admins). Rights on other screens are left as they are (the administrator may add more in Screen Rights).
ALTER PROCEDURE [Hostel].[MergeWardenAdminRole] ( @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @RoleId TINYINT = NULL OUTPUT, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT @RoleId = RoleId FROM HR.RoleMaster WHERE RoleName = N'Warden Admin';
    IF @RoleId IS NULL
    BEGIN
        INSERT INTO HR.RoleMaster (RoleName, IsSystemRole, IsActive, CreatedUserId, LoginId) VALUES (N'Warden Admin', 0, 1, @CreatedUserId, @LoginId);
        SET @RoleId = SCOPE_IDENTITY();
    END
    ELSE UPDATE HR.RoleMaster SET IsActive = 1 WHERE RoleId = @RoleId AND IsActive = 0;

    UPDATE R SET CanView = 1, CanAdd = X.FullRight, CanEdit = X.FullRight, CanDelete = X.FullRight, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
    FROM HR.RoleScreenRights R INNER JOIN HR.ScreenMaster S ON S.ScreenId = R.ScreenId
    CROSS APPLY (SELECT CAST(CASE WHEN S.ScreenCode LIKE N'HOSTEL%' AND S.ScreenCode <> N'HOSTEL_WARDEN_ADMIN' THEN 1 ELSE 0 END AS BIT) AS FullRight) X
    WHERE R.RoleId = @RoleId AND S.IsActive = 1 AND ((S.ScreenCode LIKE N'HOSTEL%' AND S.ScreenCode <> N'HOSTEL_WARDEN_ADMIN') OR S.ScreenCode = N'DASHBOARD')
      AND (R.CanView = 0 OR R.CanAdd <> X.FullRight OR R.CanEdit <> X.FullRight OR R.CanDelete <> X.FullRight);
    INSERT INTO HR.RoleScreenRights (RoleId, ScreenId, CanView, CanAdd, CanEdit, CanDelete, CreatedUserId, LoginId)
    SELECT @RoleId, S.ScreenId, 1, X.FullRight, X.FullRight, X.FullRight, @CreatedUserId, @LoginId
    FROM HR.ScreenMaster S CROSS APPLY (SELECT CAST(CASE WHEN S.ScreenCode LIKE N'HOSTEL%' AND S.ScreenCode <> N'HOSTEL_WARDEN_ADMIN' THEN 1 ELSE 0 END AS BIT) AS FullRight) X
    WHERE S.IsActive = 1 AND ((S.ScreenCode LIKE N'HOSTEL%' AND S.ScreenCode <> N'HOSTEL_WARDEN_ADMIN') OR S.ScreenCode = N'DASHBOARD')
      AND NOT EXISTS (SELECT 1 FROM HR.RoleScreenRights R WHERE R.RoleId = @RoleId AND R.ScreenId = S.ScreenId);
    SET @Result = N'OK';
    RETURN 0;
END
GO

IF OBJECT_ID(N'Hostel.FetchWardenAdmins', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.FetchWardenAdmins AS SELECT 1'
GO
-- Warden Admin logins, and the staff who could get one (active staff without a login, or with a non-Admin login).
ALTER PROCEDURE [Hostel].[FetchWardenAdmins]
AS
BEGIN
    SET NOCOUNT ON;
    SELECT U.UserId, U.UserName, U.DisplayName, U.Email, U.MobileNo, U.IsActive, U.LastLoginDateTime, U.MustChangePassword, U.CreatedDateTime,
           S.StaffId, S.StaffCode, S.Designation, S.PhotoPath,
           W.WardenId, W.StaffRole AS HostelRole, H.HostelName
    FROM HR.Users U
    INNER JOIN HR.RoleMaster R ON R.RoleId = U.RoleId AND R.RoleName = N'Warden Admin'
    LEFT JOIN Staff.BasicInfo S ON S.StaffId = U.StaffId
    LEFT JOIN Hostel.Warden W ON W.StaffId = U.StaffId
    LEFT JOIN Hostel.HostelMaster H ON H.HostelId = W.HostelId
    ORDER BY U.IsActive DESC, U.DisplayName;

    SELECT S.StaffId, S.StaffCode, LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N'')))) AS StaffName, S.Designation, S.Email, S.MobileNo,
           U.UserId, U.UserName, R.RoleName AS CurrentRole
    FROM Staff.BasicInfo S
    LEFT JOIN HR.Users U ON U.StaffId = S.StaffId
    LEFT JOIN HR.RoleMaster R ON R.RoleId = U.RoleId
    WHERE S.IsActive = 1 AND (R.RoleName IS NULL OR R.RoleName NOT IN (N'Admin', N'Warden Admin', N'Student'))
    ORDER BY StaffName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Hostel.MergeWardenAdmin', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.MergeWardenAdmin AS SELECT 1'
GO
-- Create: a new Warden Admin login for a staff member without one (must change the password at first sign-in).
-- Promote: an existing staff login (not Admin) becomes Warden Admin. Activate / Deactivate: only Warden Admin logins.
ALTER PROCEDURE [Hostel].[MergeWardenAdmin]
(
      @Action NVARCHAR(20), @StaffId INT = NULL, @UserId SMALLINT = NULL, @UserName NVARCHAR(50) = NULL, @PasswordHash NVARCHAR(200) = NULL
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @NewUserId SMALLINT = NULL OUTPUT, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @RoleId TINYINT, @r NVARCHAR(350), @Existing SMALLINT, @ExistingRole NVARCHAR(50);
    SET @UserName = LTRIM(RTRIM(@UserName));
    BEGIN TRAN;
    EXEC Hostel.MergeWardenAdminRole @CreatedUserId, @LoginId, @RoleId OUTPUT, @r OUTPUT;

    IF @Action IN (N'Activate', N'Deactivate')
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM HR.Users WHERE UserId = @UserId AND RoleId = @RoleId) BEGIN ROLLBACK; SET @Result = N'Not a Warden Admin login.'; RETURN 1; END
        IF @UserId = @CreatedUserId AND @Action = N'Deactivate' BEGIN ROLLBACK; SET @Result = N'You cannot deactivate your own login.'; RETURN 1; END
        UPDATE HR.Users SET IsActive = CASE WHEN @Action = N'Activate' THEN 1 ELSE 0 END, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId WHERE UserId = @UserId;
        COMMIT; SET @NewUserId = @UserId; SET @Result = CASE WHEN @Action = N'Activate' THEN N'Login activated.' ELSE N'Login deactivated: it can no longer sign in.' END; RETURN 0;
    END

    IF @Action NOT IN (N'Create', N'Promote') BEGIN ROLLBACK; SET @Result = N'Unknown action.'; RETURN 1; END
    IF NOT EXISTS (SELECT 1 FROM Staff.BasicInfo WHERE StaffId = @StaffId AND IsActive = 1) BEGIN ROLLBACK; SET @Result = N'Choose an active staff member.'; RETURN 1; END
    SELECT @Existing = U.UserId, @ExistingRole = R.RoleName FROM HR.Users U INNER JOIN HR.RoleMaster R ON R.RoleId = U.RoleId WHERE U.StaffId = @StaffId;

    IF @Action = N'Promote'
    BEGIN
        IF @Existing IS NULL BEGIN ROLLBACK; SET @Result = N'This staff member has no login yet. Create one.'; RETURN 1; END
        IF @ExistingRole = N'Admin' BEGIN ROLLBACK; SET @Result = N'An Admin login cannot be changed here.'; RETURN 1; END
        IF @ExistingRole = N'Warden Admin' BEGIN ROLLBACK; SET @Result = N'This login is already a Warden Admin.'; RETURN 1; END
        UPDATE HR.Users SET RoleId = @RoleId, HasCustomRights = 0, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId WHERE UserId = @Existing;
        COMMIT; SET @NewUserId = @Existing; SET @Result = CONCAT(N'The login of this staff member is now a Warden Admin (was ', @ExistingRole, N'). They see the hostel screens after signing in again.'); RETURN 0;
    END

    IF @Existing IS NOT NULL BEGIN ROLLBACK; SET @Result = N'This staff member already has a login. Use "Make Warden Admin" instead.'; RETURN 1; END
    IF @UserName IS NULL OR LEN(@UserName) < 3 OR @UserName LIKE N'%[^A-Za-z0-9._-]%' BEGIN ROLLBACK; SET @Result = N'Username: at least 3 letters, digits, dot, dash or underscore.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM HR.Users WHERE UserName = @UserName) BEGIN ROLLBACK; SET @Result = N'This username is already taken.'; RETURN 1; END
    IF ISNULL(@PasswordHash, N'') = N'' BEGIN ROLLBACK; SET @Result = N'Password is required.'; RETURN 1; END
    INSERT INTO HR.Users (UserName, PasswordHash, DisplayName, Email, MobileNo, RoleId, StaffId, IsActive, MustChangePassword, CreatedUserId, LoginId)
    SELECT @UserName, @PasswordHash, LTRIM(RTRIM(CONCAT(FirstName, N' ', ISNULL(LastName, N'')))), Email, MobileNo, @RoleId, StaffId, 1, 1, @CreatedUserId, @LoginId
    FROM Staff.BasicInfo WHERE StaffId = @StaffId;
    SET @NewUserId = SCOPE_IDENTITY();
    COMMIT;
    SET @Result = N'Warden Admin login created. The password must be changed at the first sign-in.';
    RETURN 0;
END
GO
