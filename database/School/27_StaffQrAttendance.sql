/*=========================================================================================================
  Staff QR attendance. A screen at the school gate (Attendance QR) shows a QR code that changes every 30 seconds; a staff
  member scans it with their own phone, which opens the app: the server checks the code, the phone's GPS position
  (within the school radius) and then checks them in (first scan of the day) or out (next scan), with the server time.
    Staff.QrAttendanceSetting - on / off, radius in metres, location required, the school point (empty = the GPS Setup point),
                                the secret that signs the codes (never sent to a browser), seconds per code
    Staff.AttendanceScan      - every scan, accepted or refused, with time, position, accuracy, distance and the reason
  The check-in / check-out itself is Staff.MergeStaffCheck (same rules as the Check in button: late / early minutes).
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

/*---------------------------------------------------------------------------------------------------- tables */
IF OBJECT_ID(N'[Staff].[QrAttendanceSetting]', N'U') IS NULL
    CREATE TABLE [Staff].[QrAttendanceSetting]
    (
        SettingId           TINYINT         NOT NULL   DEFAULT 1,
        Enabled             BIT             NOT NULL   DEFAULT 1,
        RadiusM             SMALLINT        NOT NULL   DEFAULT 200,
        RequireLocation     BIT             NOT NULL   DEFAULT 1,
        SchoolLatitude      DECIMAL(9,6)    NULL,
        SchoolLongitude     DECIMAL(9,6)    NULL,
        RotateSeconds       TINYINT         NOT NULL   DEFAULT 30,
        Secret              VARBINARY(32)   NOT NULL   DEFAULT CRYPT_GEN_RANDOM(32),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        CONSTRAINT  PK__StaffQrSetting          PRIMARY KEY (SettingId),
        CONSTRAINT  CK__StaffQrSetting__One     CHECK (SettingId = 1),
        CONSTRAINT  CK__StaffQrSetting__Radius  CHECK (RadiusM BETWEEN 30 AND 5000),
        CONSTRAINT  CK__StaffQrSetting__Rotate  CHECK (RotateSeconds BETWEEN 15 AND 120)
    )
GO
IF NOT EXISTS (SELECT 1 FROM Staff.QrAttendanceSetting) INSERT INTO Staff.QrAttendanceSetting (SettingId) VALUES (1);
GO
-- minutes after check-in before a scan checks out (set by the office in QR settings)
IF COL_LENGTH(N'Staff.QrAttendanceSetting', N'MinGapMinutes') IS NULL
    ALTER TABLE Staff.QrAttendanceSetting ADD MinGapMinutes SMALLINT NOT NULL CONSTRAINT DF__StaffQrSetting__MinGap DEFAULT 5
        CONSTRAINT CK__StaffQrSetting__MinGap CHECK (MinGapMinutes BETWEEN 1 AND 240);
GO
IF OBJECT_ID(N'[Staff].[AttendanceScan]', N'U') IS NULL
    CREATE TABLE [Staff].[AttendanceScan]
    (
        ScanId              BIGINT          NOT NULL   IDENTITY(1,1),
        StaffId             INT             NULL,
        UserId              SMALLINT        NOT NULL,
        ScanTime            DATETIME        NOT NULL   DEFAULT GETDATE(),
        Action              NVARCHAR(5)     NULL,          -- In / Out (accepted scans)
        Latitude            DECIMAL(9,6)    NULL,
        Longitude           DECIMAL(9,6)    NULL,
        AccuracyM           SMALLINT        NULL,
        DistanceM           INT             NULL,          -- from the school point
        Accepted            BIT             NOT NULL,
        Reason              NVARCHAR(300)   NULL,
        IpAddress           NVARCHAR(45)    NULL,
        CONSTRAINT  PK__StaffAttendanceScan             PRIMARY KEY (ScanId)
    )
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX__StaffAttendanceScan__Staff')
    CREATE INDEX IX__StaffAttendanceScan__Staff ON Staff.AttendanceScan (StaffId, ScanTime) INCLUDE (Accepted, Action, DistanceM);
GO

/*------------------------------------------------------------------------------------------------ settings */
IF OBJECT_ID(N'Staff.FetchQrSetting', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Staff.FetchQrSetting AS SELECT 1'
GO
-- @WithSecret = 1 only for the server's own use (signing / checking codes); the screens never get the secret.
ALTER PROCEDURE [Staff].[FetchQrSetting] ( @WithSecret BIT = 0 )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT S.Enabled, S.RadiusM, S.RequireLocation, S.RotateSeconds, S.MinGapMinutes,
           COALESCE(S.SchoolLatitude, G.SchoolLatitude) AS SchoolLatitude, COALESCE(S.SchoolLongitude, G.SchoolLongitude) AS SchoolLongitude,
           CAST(CASE WHEN S.SchoolLatitude IS NULL AND G.SchoolLatitude IS NOT NULL THEN 1 ELSE 0 END AS BIT) AS FromGpsSetup,
           CASE WHEN @WithSecret = 1 THEN S.Secret END AS Secret, U.DisplayName AS ModifiedByName, S.ModifiedDateTime
    FROM Staff.QrAttendanceSetting S
    LEFT JOIN Transport.GpsSetting G ON G.GpsSettingId = 1
    LEFT JOIN HR.Users U ON U.UserId = S.ModifiedUserId
    WHERE S.SettingId = 1;
END
GO

IF OBJECT_ID(N'Staff.MergeQrSetting', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Staff.MergeQrSetting AS SELECT 1'
GO
-- @NewSecret = 1 makes a new secret: every code shown so far stops working at once.
ALTER PROCEDURE [Staff].[MergeQrSetting]
(
      @Enabled BIT, @RadiusM SMALLINT, @RequireLocation BIT, @SchoolLatitude DECIMAL(9,6) = NULL, @SchoolLongitude DECIMAL(9,6) = NULL
    , @RotateSeconds TINYINT = 30, @NewSecret BIT = 0, @CreatedUserId SMALLINT, @MinGapMinutes SMALLINT = 5, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    IF @RadiusM IS NULL OR @RadiusM NOT BETWEEN 30 AND 5000 BEGIN SET @Result = N'The radius must be 30 to 5000 metres.'; RETURN 1; END
    IF @RotateSeconds IS NULL OR @RotateSeconds NOT BETWEEN 15 AND 120 BEGIN SET @Result = N'A code must last 15 to 120 seconds.'; RETURN 1; END
    IF @MinGapMinutes IS NULL OR @MinGapMinutes NOT BETWEEN 1 AND 240 BEGIN SET @Result = N'The gap between check-in and check-out must be 1 to 240 minutes.'; RETURN 1; END
    IF CASE WHEN @SchoolLatitude IS NULL THEN 0 ELSE 1 END <> CASE WHEN @SchoolLongitude IS NULL THEN 0 ELSE 1 END BEGIN SET @Result = N'Give both latitude and longitude of the school, or neither.'; RETURN 1; END
    IF @SchoolLatitude IS NOT NULL AND (@SchoolLatitude NOT BETWEEN -90 AND 90 OR @SchoolLongitude NOT BETWEEN -180 AND 180) BEGIN SET @Result = N'The school position is not valid.'; RETURN 1; END
    IF ISNULL(@RequireLocation, 1) = 1 AND @SchoolLatitude IS NULL AND NOT EXISTS (SELECT 1 FROM Transport.GpsSetting WHERE GpsSettingId = 1 AND SchoolLatitude IS NOT NULL)
    BEGIN SET @Result = N'Mark the school on the map first (the location check needs it).'; RETURN 1; END
    UPDATE Staff.QrAttendanceSetting SET Enabled = ISNULL(@Enabled, 1), RadiusM = @RadiusM, RequireLocation = ISNULL(@RequireLocation, 1),
           SchoolLatitude = @SchoolLatitude, SchoolLongitude = @SchoolLongitude, RotateSeconds = @RotateSeconds, MinGapMinutes = @MinGapMinutes,
           Secret = CASE WHEN ISNULL(@NewSecret, 0) = 1 THEN CRYPT_GEN_RANDOM(32) ELSE Secret END,
           ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE()
    WHERE SettingId = 1;
    SET @Result = CASE WHEN ISNULL(@NewSecret, 0) = 1 THEN N'Saved. A new secret is made: the codes shown before no longer work.' ELSE N'QR attendance settings saved.' END;
    RETURN 0;
END
GO

/*---------------------------------------------------------------------------------------------------- scan */
IF OBJECT_ID(N'Staff.MergeStaffQrScan', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Staff.MergeStaffQrScan AS SELECT 1'
GO
-- Called after the server has checked the code. Checks the position, then checks in (no check-in today) or out (checked
-- in, not out; at least MinGapMinutes later). @Action OUTPUT = Wait when it is too soon to check out. Every scan is logged with the reason when refused. @Action OUTPUT = In / Out.
ALTER PROCEDURE [Staff].[MergeStaffQrScan]
(
      @StaffId INT = NULL, @CodeOk BIT, @Latitude DECIMAL(9,6) = NULL, @Longitude DECIMAL(9,6) = NULL, @AccuracyM SMALLINT = NULL
    , @IpAddress NVARCHAR(45) = NULL, @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Action NVARCHAR(5) = NULL OUTPUT, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Enabled BIT, @Radius SMALLINT, @Need BIT, @SLat DECIMAL(9,6), @SLng DECIMAL(9,6), @Dist INT, @Rc INT, @R NVARCHAR(350),
            @In TIME(0), @Out TIME(0), @Status NVARCHAR(20), @Now DATETIME = GETDATE(), @Gap SMALLINT, @Wait BIT = 0;
    SELECT @Gap = S.MinGapMinutes, @Enabled = S.Enabled, @Radius = S.RadiusM, @Need = S.RequireLocation,
           @SLat = COALESCE(S.SchoolLatitude, G.SchoolLatitude), @SLng = COALESCE(S.SchoolLongitude, G.SchoolLongitude)
    FROM Staff.QrAttendanceSetting S LEFT JOIN Transport.GpsSetting G ON G.GpsSettingId = 1 WHERE S.SettingId = 1;
    SET @Action = NULL;

    IF @Latitude IS NOT NULL AND @Longitude IS NOT NULL AND @SLat IS NOT NULL
        SET @Dist = CAST(ROUND(6371000 * 2 * ASIN(SQRT(POWER(SIN(RADIANS(@Latitude - @SLat) / 2), 2)
                    + COS(RADIANS(@SLat)) * COS(RADIANS(@Latitude)) * POWER(SIN(RADIANS(@Longitude - @SLng) / 2), 2))), 0) AS INT);

    SET @R = CASE
        WHEN ISNULL(@Enabled, 0) = 0 THEN N'QR attendance is turned off. Ask the office.'
        WHEN @StaffId IS NULL OR NOT EXISTS (SELECT 1 FROM Staff.BasicInfo WHERE StaffId = @StaffId AND IsActive = 1) THEN N'Your login is not linked to an active staff record.'
        WHEN ISNULL(@CodeOk, 0) = 0 THEN N'This QR code has expired. Scan the code on the screen again.'
        WHEN @Need = 1 AND (@Latitude IS NULL OR @Longitude IS NULL) THEN N'Your location is needed. Allow location for this site and scan again.'
        WHEN @Need = 1 AND @SLat IS NULL THEN N'The school location is not set. Ask the office.'
        WHEN @Need = 1 AND @AccuracyM > 500 THEN N'Your location is not accurate enough. Turn on GPS (high accuracy) and scan again.'
        WHEN @Need = 1 AND @Dist > @Radius THEN CONCAT(N'You are ', @Dist, N' m from the school (allowed ', @Radius, N' m). Scan at the school.')
        ELSE NULL END;

    IF @R IS NULL
    BEGIN
        SELECT @In = CheckInTime, @Out = CheckOutTime, @Status = Status FROM Staff.StaffAttendance WHERE StaffId = @StaffId AND AttendanceDate = CAST(@Now AS DATE);
        IF @Status IN (N'Leave') SET @R = N'You are on leave today. Ask the office to change it.';
        ELSE IF @In IS NOT NULL AND @Out IS NOT NULL SET @R = CONCAT(N'You already checked out today at ', FORMAT(CAST(@Out AS DATETIME), N'hh:mm tt'), N'.');
        ELSE IF @In IS NOT NULL AND DATEDIFF(SECOND, CAST(CAST(@Now AS DATE) AS DATETIME) + CAST(@In AS DATETIME), @Now) < ISNULL(@Gap, 5) * 60
        BEGIN
            -- too soon after check-in: say when check-out opens (not an error for the staff member)
            SET @Wait = 1;
            SET @R = CONCAT(N'You checked in at ', FORMAT(CAST(@In AS DATETIME), N'hh:mm tt'), N'. Check-out opens at ',
                            FORMAT(DATEADD(MINUTE, ISNULL(@Gap, 5), CAST(CAST(@Now AS DATE) AS DATETIME) + CAST(@In AS DATETIME)), N'hh:mm tt'),
                            N' (', ISNULL(@Gap, 5), N' min after check-in). Scan again when you leave.');
        END
        ELSE
        BEGIN
            SET @Action = CASE WHEN @In IS NULL THEN N'In' ELSE N'Out' END;
            EXEC @Rc = Staff.MergeStaffCheck @StaffId = @StaffId, @Action = @Action, @IpAddress = @IpAddress, @CreatedUserId = @CreatedUserId, @LoginId = @LoginId, @Result = @Result OUTPUT;
            IF @Rc <> 0 BEGIN SET @R = @Result; SET @Action = NULL; END
        END
    END

    INSERT INTO Staff.AttendanceScan (StaffId, UserId, ScanTime, Action, Latitude, Longitude, AccuracyM, DistanceM, Accepted, Reason, IpAddress)
    VALUES (@StaffId, @CreatedUserId, @Now, @Action, @Latitude, @Longitude, @AccuracyM, @Dist, CASE WHEN @R IS NULL THEN 1 ELSE 0 END, @R, @IpAddress);
    IF @R IS NOT NULL BEGIN SET @Result = @R; IF @Wait = 1 SET @Action = N'Wait'; RETURN 1; END
    SET @Result = CONCAT(@Result, CASE WHEN @Dist IS NOT NULL THEN CONCAT(N' Location checked (', @Dist, N' m from school).') ELSE N'' END);
    RETURN 0;
END
GO

IF OBJECT_ID(N'Staff.FetchAttendanceScans', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Staff.FetchAttendanceScans AS SELECT 1'
GO
-- Scans of a day (all staff, or one), newest first, for the register and the scan log.
ALTER PROCEDURE [Staff].[FetchAttendanceScans] ( @OnDate DATE, @StaffId INT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT A.ScanId, A.StaffId, LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N'')))) AS StaffName, S.StaffCode, A.ScanTime, A.Action,
           A.Latitude, A.Longitude, A.AccuracyM, A.DistanceM, A.Accepted, A.Reason
    FROM Staff.AttendanceScan A LEFT JOIN Staff.BasicInfo S ON S.StaffId = A.StaffId
    WHERE A.ScanTime >= @OnDate AND A.ScanTime < DATEADD(DAY, 1, @OnDate) AND (@StaffId IS NULL OR A.StaffId = @StaffId)
    ORDER BY A.ScanTime DESC;
END
GO
