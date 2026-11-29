/*=========================================================================================================
  One-time copy from the first version of this app (dbo.Users, dbo.Roles, dbo.Staff).
  Runs only when the old dbo.Users table exists and HR.Users is still empty, so new schools skip it.
  - logins keep their usernames and passwords (Admin / Teacher / custom roles; student logins are not copied)
  - staff records are copied; teacher logins without a staff record get one, so they can be put in the timetable
  The old dbo tables are left untouched. Masters, students and attendance from version 1 are NOT copied.
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

IF OBJECT_ID(N'dbo.Users', N'U') IS NOT NULL AND OBJECT_ID(N'dbo.Roles', N'U') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM HR.Users)
BEGIN
    BEGIN TRY
        BEGIN TRAN;

        -- built-in roles first, so version 1's Admin/Teacher map onto them
        INSERT INTO HR.RoleMaster (RoleName, IsSystemRole)
        SELECT R.RoleName, 1 FROM (VALUES (N'Admin'), (N'Teacher'), (N'Student')) R(RoleName)
        WHERE NOT EXISTS (SELECT 1 FROM HR.RoleMaster M WHERE M.RoleName = R.RoleName);

        -- custom roles from version 1
        INSERT INTO HR.RoleMaster (RoleName, IsSystemRole)
        SELECT R.RoleName, 0 FROM dbo.Roles R
        WHERE R.RoleName <> N'Student' AND NOT EXISTS (SELECT 1 FROM HR.RoleMaster M WHERE M.RoleName = R.RoleName);

        -- logins (oldest first so the first admin keeps UserId 1)
        INSERT INTO HR.Users (UserName, PasswordHash, DisplayName, Email, MobileNo, RoleId, IsActive, LastLoginDateTime)
        SELECT U.UserName, U.PasswordHash, U.FullName, U.Email, U.Mobile, M.RoleId, U.IsActive, U.LastLoginOn
        FROM dbo.Users U
        INNER JOIN dbo.Roles R      ON R.Id = U.RoleId
        INNER JOIN HR.RoleMaster M  ON M.RoleName = R.RoleName
        WHERE U.StudentId IS NULL AND R.RoleName <> N'Student'
        ORDER BY U.Id;

        DECLARE @AdminId SMALLINT = (SELECT TOP 1 U.UserId FROM HR.Users U INNER JOIN HR.RoleMaster R ON R.RoleId = U.RoleId
                                     WHERE R.RoleName = N'Admin' ORDER BY U.UserId);

        -- staff records
        IF OBJECT_ID(N'dbo.Staff', N'U') IS NOT NULL AND @AdminId IS NOT NULL
        BEGIN
            INSERT INTO Staff.BasicInfo (StaffCode, FirstName, Gender, Dob, DateOfJoining, StaffType, Designation, Department, Qualification,
                                         ExperienceYears, MobileNo, Email, BloodGroup, EmergencyContactNo, Address, RelievingDate, Remarks,
                                         IsActive, CreatedUserId, LoginId)
            SELECT S.StaffCode, S.StaffName, CASE WHEN S.Gender IN (N'Male', N'Female') THEN S.Gender ELSE N'Other' END, S.DateOfBirth,
                   S.DateOfJoining, S.StaffType, S.Designation, S.Department, S.Qualification, S.ExperienceYears, S.Mobile, S.Email,
                   LEFT(S.BloodGroup, 5), S.EmergencyContact, S.Address, S.RelievingDate, S.Remarks, S.IsActive, @AdminId, 0
            FROM dbo.Staff S
            ORDER BY S.Id;

            UPDATE HU SET HU.StaffId = SB.StaffId
            FROM HR.Users HU
            INNER JOIN dbo.Users OU      ON OU.UserName = HU.UserName
            INNER JOIN dbo.Staff OS      ON OS.UserId = OU.Id
            INNER JOIN Staff.BasicInfo SB ON SB.StaffCode = OS.StaffCode;
        END

        -- teacher logins without a staff record get one
        IF @AdminId IS NOT NULL
        BEGIN
            DECLARE @UserId SMALLINT, @Name NVARCHAR(150), @Next INT, @StaffId INT;
            DECLARE C CURSOR LOCAL FAST_FORWARD FOR
                SELECT U.UserId, U.DisplayName FROM HR.Users U INNER JOIN HR.RoleMaster R ON R.RoleId = U.RoleId
                WHERE R.RoleName = N'Teacher' AND U.StaffId IS NULL ORDER BY U.UserId;
            OPEN C;
            FETCH NEXT FROM C INTO @UserId, @Name;
            WHILE @@FETCH_STATUS = 0
            BEGIN
                SET @Next = ISNULL((SELECT MAX(CAST(SUBSTRING(StaffCode, 4, 10) AS INT)) FROM Staff.BasicInfo
                                    WHERE StaffCode LIKE 'STF%' AND ISNUMERIC(SUBSTRING(StaffCode, 4, 10)) = 1), 0) + 1;
                INSERT INTO Staff.BasicInfo (StaffCode, FirstName, Gender, DateOfJoining, StaffType, IsActive, CreatedUserId, LoginId, Remarks)
                VALUES (CONCAT('STF', RIGHT(CONCAT('0000', @Next), 4)), @Name, N'Other', CAST(GETDATE() AS DATE), N'Teaching', 1, @AdminId, 0,
                        N'Created from the version 1 teacher login. Please complete the details.');
                SET @StaffId = SCOPE_IDENTITY();
                UPDATE HR.Users SET StaffId = @StaffId WHERE UserId = @UserId;
                FETCH NEXT FROM C INTO @UserId, @Name;
            END
            CLOSE C;
            DEALLOCATE C;
        END

        COMMIT TRAN;
        PRINT 'Version 1 logins and staff copied.';
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 ROLLBACK TRAN;
        THROW;
    END CATCH
END
GO
