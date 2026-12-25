/*=========================================================================================================
  Phone sign-in: a phone can stay signed in for some days (Hosting:PhoneSignInDays, 30).
    HR.UserDevice        - one row per phone. The phone holds a pass "school.device.generation.signature" (Services/PhoneSignIn.cs);
                           only the generation number is stored, so a pass cannot be made from the database.
                           Every renewal moves to the next generation. An old pass used again means a copy exists: the phone ends.
    HR.StudentPhoneCode  - the code the school office gives a parent for a new phone: keyed hash, works once, 5 wrong tries.
  A phone also ends with everything that ends a sign-in (HR.Users.MinLoginId: password reset, role change; login made inactive).
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO
IF OBJECT_ID(N'[HR].[UserDevice]', N'U') IS NULL
BEGIN
    CREATE TABLE [HR].[UserDevice]
    (
        DeviceId            BIGINT          NOT NULL   IDENTITY(1,1),
        UserId              SMALLINT        NOT NULL,
        LoginId             BIGINT          NOT NULL,              -- the sign-in it came from (HR.UserLoginLog)
        DeviceName          NVARCHAR(60)    NOT NULL,              -- "Android phone, Chrome"
        PhoneHash           BINARY(32)      NOT NULL,              -- keyed hash of the phone's own mark: the same phone is known again
        Seed                BINARY(16)      NOT NULL,              -- part of the signature: another database cannot reuse a pass
        Gen                 INT             NOT NULL   DEFAULT 1,
        Confirmed           BIT             NOT NULL   DEFAULT 0,  -- the phone has received this generation
        RenewedDateTime     DATETIME2(0)    NOT NULL   DEFAULT SYSDATETIME(),
        LastSeenDateTime    DATETIME2(0)    NOT NULL   DEFAULT SYSDATETIME(),
        LastIp              VARCHAR(45)     NULL,
        ExpiresDateTime     DATETIME2(0)    NOT NULL,
        EndedDateTime       DATETIME2(0)    NULL,
        EndedUserId         SMALLINT        NULL,
        EndReason           NVARCHAR(60)    NULL,
        CreatedDateTime     DATETIME2(0)    NOT NULL   DEFAULT SYSDATETIME(),
        CONSTRAINT  PK__UserDevice__Id      PRIMARY KEY (DeviceId),
        CONSTRAINT  FK__UserDevice__UserId  FOREIGN KEY (UserId) REFERENCES HR.Users(UserId)
    );
    CREATE INDEX IX__UserDevice__User ON HR.UserDevice (UserId, EndedDateTime) INCLUDE (ExpiresDateTime, LastSeenDateTime);
END
GO
IF OBJECT_ID(N'[HR].[StudentPhoneCode]', N'U') IS NULL
BEGIN
    CREATE TABLE [HR].[StudentPhoneCode]
    (
        PhoneCodeId         INT             NOT NULL   IDENTITY(1,1),
        StudentId           INT             NOT NULL,
        CodeHash            BINARY(32)      NOT NULL,
        ExpiresDateTime     DATETIME2(0)    NOT NULL,
        Tries               TINYINT         NOT NULL   DEFAULT 0,
        UsedDateTime        DATETIME2(0)    NULL,
        CreatedUserId       SMALLINT        NOT NULL,
        LoginId             BIGINT          NOT NULL   DEFAULT 0,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        CONSTRAINT  PK__StudentPhoneCode            PRIMARY KEY (PhoneCodeId),
        CONSTRAINT  FK__StudentPhoneCode__Student   FOREIGN KEY (StudentId) REFERENCES SchoolAcad.StudAdmnInfo(StudentId)
    );
    CREATE INDEX IX__StudentPhoneCode__Student ON HR.StudentPhoneCode (StudentId, PhoneCodeId);
END
GO

/*------------------------------------------------------------------------------------------- the phone */
IF OBJECT_ID(N'HR.MergeDevice', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE HR.MergeDevice AS SELECT 1'
GO
-- A phone starts staying signed in. One phone has one sign-in at a time (@PhoneHash); a login keeps its 5 newest phones.
ALTER PROCEDURE [HR].[MergeDevice] ( @UserId SMALLINT, @LoginId BIGINT, @DeviceName NVARCHAR(60), @PhoneHash BINARY(32), @Seed BINARY(16), @Days INT, @IpAddress VARCHAR(45) = NULL, @DeviceId BIGINT = NULL OUTPUT, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    BEGIN TRAN;
    UPDATE HR.UserDevice SET EndedDateTime = SYSDATETIME(), EndedUserId = @UserId, EndReason = N'Signed in again' WHERE PhoneHash = @PhoneHash AND EndedDateTime IS NULL;
    INSERT INTO HR.UserDevice (UserId, LoginId, DeviceName, PhoneHash, Seed, LastIp, ExpiresDateTime) VALUES (@UserId, @LoginId, @DeviceName, @PhoneHash, @Seed, @IpAddress, DATEADD(DAY, @Days, SYSDATETIME()));
    SET @DeviceId = SCOPE_IDENTITY();
    UPDATE D SET EndedDateTime = SYSDATETIME(), EndReason = N'More than 5 phones'
    FROM HR.UserDevice D INNER JOIN (SELECT DeviceId, ROW_NUMBER() OVER (ORDER BY DeviceId DESC) AS Rn FROM HR.UserDevice WHERE UserId = @UserId AND EndedDateTime IS NULL) X ON X.DeviceId = D.DeviceId
    WHERE X.Rn > 5;
    COMMIT;
    DELETE TOP (20) FROM HR.UserDevice WHERE ISNULL(EndedDateTime, ExpiresDateTime) < DATEADD(YEAR, -1, SYSDATETIME());
    SET @Result = 'OK';
    RETURN 0;
END
GO

IF OBJECT_ID(N'HR.FetchDevice', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE HR.FetchDevice AS SELECT 1'
GO
-- One phone and whether its sign-in still counts. IsOpen = not ended, login active, sign-in not ended, student still studying.
ALTER PROCEDURE [HR].[FetchDevice] ( @DeviceId BIGINT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT D.DeviceId, D.UserId, U.UserName, D.LoginId, D.Seed, D.Gen, D.Confirmed, D.ExpiresDateTime,
           CAST(CASE WHEN D.ExpiresDateTime <= SYSDATETIME() THEN 1 ELSE 0 END AS BIT) AS IsExpired,
           CAST(CASE WHEN D.EndedDateTime IS NULL AND U.IsActive = 1 AND D.LoginId > U.MinLoginId AND (U.StudentId IS NULL OR S.StudentStatus = N'Active') THEN 1 ELSE 0 END AS BIT) AS IsOpen
    FROM HR.UserDevice D INNER JOIN HR.Users U ON U.UserId = D.UserId LEFT JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = U.StudentId
    WHERE D.DeviceId = @DeviceId;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'HR.FetchKnownPhone', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE HR.FetchKnownPhone AS SELECT 1'
GO
-- Has this login used this phone before? A phone signed out by the office, by the parent from another phone, or for safety is not known any more.
ALTER PROCEDURE [HR].[FetchKnownPhone] ( @UserId SMALLINT, @PhoneHash BINARY(32) )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT CAST(CASE WHEN X.EndedDateTime IS NULL OR X.EndReason IN (N'Signed out', N'Signed in again', N'More than 5 phones') THEN 1 ELSE 0 END AS BIT) AS Known
    FROM (SELECT TOP 1 EndedDateTime, EndReason FROM HR.UserDevice WHERE UserId = @UserId AND PhoneHash = @PhoneHash ORDER BY DeviceId DESC) X;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'HR.MergeDeviceRenew', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE HR.MergeDeviceRenew AS SELECT 1'
GO
/* @Gen = the generation of the (genuine) pass the phone sent; @NewGen = the one to send back.
   The answer can be lost on a weak network, so the pass before the newest works until the newest was seen in use (+ 30 seconds).
   Any older pass is a copy: the phone is signed out (@NewGen stays NULL, RETURN 2). */
ALTER PROCEDURE [HR].[MergeDeviceRenew] ( @DeviceId BIGINT, @Gen INT, @IpAddress VARCHAR(45) = NULL, @NewGen INT = NULL OUTPUT, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @Now DATETIME2(0) = SYSDATETIME();
    SET @NewGen = NULL;
    UPDATE HR.UserDevice SET @NewGen = Gen = Gen + 1, Confirmed = 0, RenewedDateTime = @Now, LastSeenDateTime = @Now, LastIp = @IpAddress
    WHERE DeviceId = @DeviceId AND Gen = @Gen AND EndedDateTime IS NULL AND ExpiresDateTime > @Now;
    IF @NewGen IS NOT NULL BEGIN SET @Result = 'OK'; RETURN 0; END

    UPDATE HR.UserDevice SET @NewGen = Gen, LastSeenDateTime = @Now, LastIp = @IpAddress
    WHERE DeviceId = @DeviceId AND Gen = @Gen + 1 AND EndedDateTime IS NULL AND ExpiresDateTime > @Now AND (Confirmed = 0 OR RenewedDateTime > DATEADD(SECOND, -30, @Now));
    IF @NewGen IS NOT NULL BEGIN SET @Result = 'OK'; RETURN 0; END

    UPDATE HR.UserDevice SET EndedDateTime = @Now, EndReason = N'An old pass was used again' WHERE DeviceId = @DeviceId AND Gen > @Gen AND EndedDateTime IS NULL AND ExpiresDateTime > @Now;
    IF @@ROWCOUNT > 0 BEGIN SET @Result = 'This phone was signed out for safety. Please sign in again.'; RETURN 2; END
    SET @Result = 'Please sign in again.';
    RETURN 1;
END
GO

IF OBJECT_ID(N'HR.MergeDeviceConfirm', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE HR.MergeDeviceConfirm AS SELECT 1'
GO
-- The newest pass arrived at the phone (its short pass was used).
ALTER PROCEDURE [HR].[MergeDeviceConfirm] ( @DeviceId BIGINT, @Gen INT, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE HR.UserDevice SET Confirmed = 1 WHERE DeviceId = @DeviceId AND Gen = @Gen AND Confirmed = 0;
    RETURN 0;
END
GO

IF OBJECT_ID(N'HR.MergeDeviceEnd', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE HR.MergeDeviceEnd AS SELECT 1'
GO
/* Signs out one phone (@DeviceId), or every phone of @UserId except @KeepDeviceId.
   @UserId limits it to that login's phones; NULL = the school office (any phone, but an administrator's only by an administrator). */
ALTER PROCEDURE [HR].[MergeDeviceEnd] ( @DeviceId BIGINT = NULL, @UserId SMALLINT = NULL, @KeepDeviceId BIGINT = NULL, @EndedUserId SMALLINT, @EndReason NVARCHAR(60), @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    IF @DeviceId IS NULL AND @UserId IS NULL BEGIN SET @Result = 'Choose a phone.'; RETURN 1; END
    IF @UserId IS NULL
       AND EXISTS (SELECT 1 FROM HR.UserDevice D INNER JOIN HR.Users U ON U.UserId = D.UserId INNER JOIN HR.RoleMaster R ON R.RoleId = U.RoleId WHERE D.DeviceId = @DeviceId AND R.RoleName = N'Admin' AND U.UserId <> @EndedUserId)
       AND NOT EXISTS (SELECT 1 FROM HR.Users A INNER JOIN HR.RoleMaster R ON R.RoleId = A.RoleId WHERE A.UserId = @EndedUserId AND R.RoleName = N'Admin')
    BEGIN SET @Result = 'Only an administrator can sign out an administrator''s phone.'; RETURN 1; END
    UPDATE HR.UserDevice SET EndedDateTime = SYSDATETIME(), EndedUserId = @EndedUserId, EndReason = @EndReason
    WHERE EndedDateTime IS NULL AND (@DeviceId IS NULL OR DeviceId = @DeviceId) AND (@UserId IS NULL OR UserId = @UserId) AND (@KeepDeviceId IS NULL OR DeviceId <> @KeepDeviceId);
    DECLARE @N INT = @@ROWCOUNT;
    IF @N = 0 AND @DeviceId IS NOT NULL BEGIN SET @Result = 'This phone is already signed out.'; RETURN 1; END
    SET @Result = CASE WHEN @DeviceId IS NOT NULL THEN 'The phone is signed out.' ELSE CONCAT(@N, CASE WHEN @N = 1 THEN ' phone is' ELSE ' phones are' END, ' signed out.') END;
    RETURN 0;
END
GO

IF OBJECT_ID(N'HR.FetchDevices', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE HR.FetchDevices AS SELECT 1'
GO
-- The phones of one login that are signed in now.
ALTER PROCEDURE [HR].[FetchDevices] ( @UserId SMALLINT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT D.DeviceId, D.DeviceName, D.CreatedDateTime, D.LastSeenDateTime, D.LastIp, D.ExpiresDateTime
    FROM HR.UserDevice D INNER JOIN HR.Users U ON U.UserId = D.UserId
    WHERE D.UserId = @UserId AND D.EndedDateTime IS NULL AND D.ExpiresDateTime > SYSDATETIME() AND D.LoginId > U.MinLoginId
    ORDER BY D.LastSeenDateTime DESC, D.DeviceId DESC;
    SET NOCOUNT OFF;
END
GO

/*------------------------------------------------------------------------------------- the office code */
IF OBJECT_ID(N'HR.MergeStudentPhoneCode', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE HR.MergeStudentPhoneCode AS SELECT 1'
GO
-- A new code replaces the student's earlier one.
ALTER PROCEDURE [HR].[MergeStudentPhoneCode] ( @StudentId INT, @CodeHash BINARY(32), @Days INT = 7, @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @Name NVARCHAR(200) = (SELECT CONCAT(FirstName, ' ' + NULLIF(LastName, '')) FROM SchoolAcad.StudAdmnInfo WHERE StudentId = @StudentId AND StudentStatus = N'Active');
    IF @Name IS NULL BEGIN SET @Result = 'Choose a student who is studying now.'; RETURN 1; END
    BEGIN TRAN;
    UPDATE HR.StudentPhoneCode SET ExpiresDateTime = SYSDATETIME() WHERE StudentId = @StudentId AND UsedDateTime IS NULL AND ExpiresDateTime > SYSDATETIME();
    INSERT INTO HR.StudentPhoneCode (StudentId, CodeHash, ExpiresDateTime, CreatedUserId, LoginId) VALUES (@StudentId, @CodeHash, DATEADD(DAY, @Days, SYSDATETIME()), @CreatedUserId, @LoginId);
    COMMIT;
    SET @Result = CONCAT('Phone code made for ', @Name, '. It works once, within ', @Days, ' days.');
    RETURN 0;
END
GO

IF OBJECT_ID(N'HR.MergeStudentPhoneCodeUse', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE HR.MergeStudentPhoneCodeUse AS SELECT 1'
GO
-- The try is counted first, in one statement, so parallel guesses are all counted.
ALTER PROCEDURE [HR].[MergeStudentPhoneCodeUse] ( @StudentId INT, @CodeHash BINARY(32), @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Id INT, @Right BIT;
    UPDATE C SET @Id = C.PhoneCodeId, @Right = CASE WHEN C.CodeHash = @CodeHash THEN 1 ELSE 0 END, Tries = C.Tries + 1,
                 UsedDateTime = CASE WHEN C.CodeHash = @CodeHash THEN SYSDATETIME() END
    FROM HR.StudentPhoneCode C
    WHERE C.PhoneCodeId = (SELECT MAX(PhoneCodeId) FROM HR.StudentPhoneCode WHERE StudentId = @StudentId) AND C.UsedDateTime IS NULL AND C.Tries < 5 AND C.ExpiresDateTime > SYSDATETIME();
    IF @Right = 1 BEGIN SET @Result = 'OK'; RETURN 0; END
    SET @Result = CASE WHEN @Id IS NULL THEN 'There is no phone code to use now. Ask the school office for a new one.' ELSE 'Wrong phone code. Check it, or ask the school office for a new one.' END;
    RETURN 1;
END
GO

IF OBJECT_ID(N'HR.FetchPhonePeople', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE HR.FetchPhonePeople AS SELECT 1'
GO
-- User Management, "Phones": finds students (name, admission number) and staff logins, with the number of phones signed in.
ALTER PROCEDURE [HR].[FetchPhonePeople] ( @Search NVARCHAR(100) )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @AcadYearId TINYINT = (SELECT TOP 1 AcadYearId FROM SchoolAcad.AcademicYear WHERE IsActive = 1 ORDER BY FromDate DESC);
    SELECT TOP 20 X.PersonType, X.StudentId, X.UserId, X.PersonName, X.Detail,
           (SELECT COUNT(1) FROM HR.UserDevice D INNER JOIN HR.Users U ON U.UserId = D.UserId WHERE D.UserId = X.UserId AND D.EndedDateTime IS NULL AND D.ExpiresDateTime > SYSDATETIME() AND D.LoginId > U.MinLoginId) AS Phones,
           (SELECT MAX(C.ExpiresDateTime) FROM HR.StudentPhoneCode C WHERE C.StudentId = X.StudentId AND C.UsedDateTime IS NULL AND C.Tries < 5 AND C.ExpiresDateTime > SYSDATETIME()) AS CodeUntil
    FROM (
        SELECT N'Student' AS PersonType, S.StudentId, U.UserId, CONCAT(S.FirstName, ' ' + NULLIF(S.LastName, '')) AS PersonName,
               CONCAT(CM.ClassName, ' - ', SM.SectionName, N' ' + NCHAR(183) + N' Roll ' + CAST(E.RollNo AS NVARCHAR(6)), N' ' + NCHAR(183) + N' ', S.AdmissionNo) AS Detail
        FROM SchoolAcad.StudAdmnInfo S
        INNER JOIN SchoolAcad.StudentClassEnrollment E  ON E.StudentId = S.StudentId AND E.AcadYearId = @AcadYearId AND E.IsCurrent = 1
        INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = E.ClassSectionAllotmentId
        INNER JOIN SchoolAcad.ClassMaster CM            ON CM.ClassId = CSA.ClassId
        INNER JOIN SchoolAcad.SectionMaster SM          ON SM.SectionId = CSA.SectionId
        LEFT  JOIN HR.Users U                           ON U.StudentId = S.StudentId
        WHERE S.StudentStatus = N'Active'
        UNION ALL
        SELECT N'Staff', NULL, U.UserId, U.DisplayName, CONCAT(R.RoleName, N' ' + NCHAR(183) + N' ', U.UserName)
        FROM HR.Users U INNER JOIN HR.RoleMaster R ON R.RoleId = U.RoleId WHERE U.IsActive = 1 AND R.RoleName <> N'Student'
    ) X
    WHERE CHARINDEX(@Search, X.PersonName) > 0 OR CHARINDEX(@Search, X.Detail) > 0
    ORDER BY CASE WHEN CHARINDEX(@Search, X.PersonName) = 1 THEN 0 ELSE 1 END, X.PersonName;
    SET NOCOUNT OFF;
END
GO
