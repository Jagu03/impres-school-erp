/*=========================================================================================================
  Transport Management, phase 4: GPS tracking. Vehicles' GPS devices (or a vendor's server) post positions to
  POST /api/gps/ping with the vehicle's GPS tracking ID and its own device key (only a SHA-256 hash of the key is kept here).
  Positions are kept 90 days (Transport.GpsPoint); the latest per vehicle is in Transport.GpsLast for the live map.
  Pickup points get a map location (Stop.Latitude / Longitude); the school location and alert limits are in GpsSetting.
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

/*---------------------------------------------------------------------------------------------------- tables */
IF COL_LENGTH(N'Transport.Stop', N'Latitude') IS NULL
    ALTER TABLE Transport.Stop ADD Latitude DECIMAL(9,6) NULL, Longitude DECIMAL(9,6) NULL;
GO
IF OBJECT_ID(N'[Transport].[GpsSetting]', N'U') IS NULL
    CREATE TABLE [Transport].[GpsSetting]
    (
        GpsSettingId        TINYINT         NOT NULL   DEFAULT 1,
        SchoolLatitude      DECIMAL(9,6)    NULL,
        SchoolLongitude     DECIMAL(9,6)    NULL,
        OverSpeedKmh        SMALLINT        NOT NULL   DEFAULT 50,
        OfflineMinutes      SMALLINT        NOT NULL   DEFAULT 5,
        StopRadiusM         SMALLINT        NOT NULL   DEFAULT 150,
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        CONSTRAINT  PK__TransportGpsSetting         PRIMARY KEY (GpsSettingId),
        CONSTRAINT  CK__TransportGpsSetting__One    CHECK (GpsSettingId = 1),
        CONSTRAINT  CK__TransportGpsSetting__Speed  CHECK (OverSpeedKmh BETWEEN 10 AND 150),
        CONSTRAINT  CK__TransportGpsSetting__Off    CHECK (OfflineMinutes BETWEEN 1 AND 120),
        CONSTRAINT  CK__TransportGpsSetting__Rad    CHECK (StopRadiusM BETWEEN 20 AND 2000)
    )
GO
IF NOT EXISTS (SELECT 1 FROM Transport.GpsSetting) INSERT INTO Transport.GpsSetting (GpsSettingId) VALUES (1);
GO
IF OBJECT_ID(N'[Transport].[GpsDevice]', N'U') IS NULL
    CREATE TABLE [Transport].[GpsDevice]
    (
        VehicleId           SMALLINT        NOT NULL,
        KeyHash             VARBINARY(32)   NOT NULL,      -- SHA-256 of the device key; the key itself is never stored
        KeyHint             NVARCHAR(8)     NOT NULL,      -- last characters, to recognise it
        IsActive            BIT             NOT NULL   DEFAULT 1,
        IssuedUserId        SMALLINT        NOT NULL,
        IssuedDateTime      DATETIME        NOT NULL   DEFAULT GETDATE(),
        RevokedUserId       SMALLINT        NULL,
        RevokedDateTime     DATETIME        NULL,
        LastPingDateTime    DATETIME        NULL,
        Pings               INT             NOT NULL   DEFAULT 0,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__TransportGpsDevice          PRIMARY KEY (VehicleId),
        CONSTRAINT  FK__TransportGpsDevice__Vehicle FOREIGN KEY (VehicleId) REFERENCES Transport.Vehicle(VehicleId)
    )
GO
IF OBJECT_ID(N'[Transport].[GpsPoint]', N'U') IS NULL
    CREATE TABLE [Transport].[GpsPoint]
    (
        GpsPointId          BIGINT          NOT NULL   IDENTITY(1,1),
        VehicleId           SMALLINT        NOT NULL,
        RecordedAt          DATETIME2(0)    NOT NULL,      -- school local time
        Latitude            DECIMAL(9,6)    NOT NULL,
        Longitude           DECIMAL(9,6)    NOT NULL,
        SpeedKmh            DECIMAL(5,1)    NULL,
        Heading             SMALLINT        NULL,
        ReceivedAt          DATETIME        NOT NULL   DEFAULT GETDATE(),
        CONSTRAINT  PK__TransportGpsPoint           PRIMARY KEY (GpsPointId),
        CONSTRAINT  FK__TransportGpsPoint__Vehicle  FOREIGN KEY (VehicleId) REFERENCES Transport.Vehicle(VehicleId),
        CONSTRAINT  CK__TransportGpsPoint__Lat      CHECK (Latitude BETWEEN -90 AND 90),
        CONSTRAINT  CK__TransportGpsPoint__Lng      CHECK (Longitude BETWEEN -180 AND 180)
    )
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX__TransportGpsPoint__VehicleTime')
    CREATE UNIQUE INDEX UX__TransportGpsPoint__VehicleTime ON Transport.GpsPoint (VehicleId, RecordedAt) INCLUDE (Latitude, Longitude, SpeedKmh, Heading);
GO
IF OBJECT_ID(N'[Transport].[GpsLast]', N'U') IS NULL
    CREATE TABLE [Transport].[GpsLast]
    (
        VehicleId           SMALLINT        NOT NULL,
        RecordedAt          DATETIME2(0)    NOT NULL,
        Latitude            DECIMAL(9,6)    NOT NULL,
        Longitude           DECIMAL(9,6)    NOT NULL,
        SpeedKmh            DECIMAL(5,1)    NULL,
        Heading             SMALLINT        NULL,
        CONSTRAINT  PK__TransportGpsLast            PRIMARY KEY (VehicleId),
        CONSTRAINT  FK__TransportGpsLast__Vehicle   FOREIGN KEY (VehicleId) REFERENCES Transport.Vehicle(VehicleId)
    )
GO

-- where a position came from: Device (GPS device, /api/gps/ping) or Phone (a driver's phone on the My Trip screen)
IF COL_LENGTH(N'Transport.GpsPoint', N'Source') IS NULL
    ALTER TABLE Transport.GpsPoint ADD Source NVARCHAR(10) NOT NULL CONSTRAINT DF__TransportGpsPoint__Source DEFAULT N'Device';
GO
IF COL_LENGTH(N'Transport.GpsLast', N'Source') IS NULL
    ALTER TABLE Transport.GpsLast ADD Source NVARCHAR(10) NOT NULL CONSTRAINT DF__TransportGpsLast__Source DEFAULT N'Device';
GO

/*---------------------------------------------------------------------------------------------- settings */
IF OBJECT_ID(N'Transport.FetchGpsSetting', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchGpsSetting AS SELECT 1'
GO
ALTER PROCEDURE [Transport].[FetchGpsSetting]
AS
BEGIN
    SET NOCOUNT ON;
    SELECT SchoolLatitude, SchoolLongitude, OverSpeedKmh, OfflineMinutes, StopRadiusM, ModifiedDateTime FROM Transport.GpsSetting WHERE GpsSettingId = 1;
    SET NOCOUNT OFF;
END
GO
IF OBJECT_ID(N'Transport.MergeGpsSetting', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.MergeGpsSetting AS SELECT 1'
GO
ALTER PROCEDURE [Transport].[MergeGpsSetting]
(
      @SchoolLatitude DECIMAL(9,6) = NULL, @SchoolLongitude DECIMAL(9,6) = NULL, @OverSpeedKmh SMALLINT, @OfflineMinutes SMALLINT, @StopRadiusM SMALLINT
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    IF (CASE WHEN @SchoolLatitude IS NULL THEN 1 ELSE 0 END) <> (CASE WHEN @SchoolLongitude IS NULL THEN 1 ELSE 0 END) BEGIN SET @Result = N'Set both the latitude and the longitude of the school.'; RETURN 1; END
    IF @SchoolLatitude NOT BETWEEN -90 AND 90 OR @SchoolLongitude NOT BETWEEN -180 AND 180 BEGIN SET @Result = N'The school location is not valid.'; RETURN 1; END
    IF ISNULL(@OverSpeedKmh, 0) NOT BETWEEN 10 AND 150 BEGIN SET @Result = N'Speed limit must be between 10 and 150 km/h.'; RETURN 1; END
    IF ISNULL(@OfflineMinutes, 0) NOT BETWEEN 1 AND 120 BEGIN SET @Result = N'Offline after must be between 1 and 120 minutes.'; RETURN 1; END
    IF ISNULL(@StopRadiusM, 0) NOT BETWEEN 20 AND 2000 BEGIN SET @Result = N'Arrival distance must be between 20 and 2000 metres.'; RETURN 1; END
    UPDATE Transport.GpsSetting SET SchoolLatitude = @SchoolLatitude, SchoolLongitude = @SchoolLongitude, OverSpeedKmh = @OverSpeedKmh, OfflineMinutes = @OfflineMinutes,
           StopRadiusM = @StopRadiusM, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE()
    WHERE GpsSettingId = 1;
    SET @Result = N'GPS settings saved.';
    RETURN 0;
END
GO

/*------------------------------------------------------------------------------------------ stop locations */
IF OBJECT_ID(N'Transport.FetchStopLocations', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchStopLocations AS SELECT 1'
GO
-- Active pickup points with their map location and times, in route order.
ALTER PROCEDURE [Transport].[FetchStopLocations] ( @RouteId SMALLINT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT S.StopId, S.RouteId, R.RouteCode, R.RouteName, S.StopOrder, S.StopName, S.Landmark, S.MorningTime, S.EveningTime, S.Latitude, S.Longitude,
           (SELECT COUNT(1) FROM Transport.StudentTransport T WHERE T.Status = N'Active' AND (T.PickupStopId = S.StopId OR T.DropStopId = S.StopId)) AS Students
    FROM Transport.Stop S INNER JOIN Transport.Route R ON R.RouteId = S.RouteId
    WHERE S.IsActive = 1 AND R.IsActive = 1 AND (@RouteId IS NULL OR S.RouteId = @RouteId)
    ORDER BY R.RouteCode, S.StopOrder;
    SET NOCOUNT OFF;
END
GO
IF OBJECT_ID(N'Transport.MergeStopLocation', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.MergeStopLocation AS SELECT 1'
GO
-- Sets (or clears, with NULLs) the map location of a pickup point.
ALTER PROCEDURE [Transport].[MergeStopLocation] ( @StopId INT, @Latitude DECIMAL(9,6) = NULL, @Longitude DECIMAL(9,6) = NULL, @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    IF (CASE WHEN @Latitude IS NULL THEN 1 ELSE 0 END) <> (CASE WHEN @Longitude IS NULL THEN 1 ELSE 0 END) BEGIN SET @Result = N'Set both the latitude and the longitude.'; RETURN 1; END
    IF @Latitude NOT BETWEEN -90 AND 90 OR @Longitude NOT BETWEEN -180 AND 180 BEGIN SET @Result = N'The location is not valid.'; RETURN 1; END
    UPDATE Transport.Stop SET Latitude = @Latitude, Longitude = @Longitude, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
    WHERE StopId = @StopId AND IsActive = 1;
    IF @@ROWCOUNT = 0 BEGIN SET @Result = N'Pickup point not found.'; RETURN 1; END
    SET @Result = CASE WHEN @Latitude IS NULL THEN N'Location removed.' ELSE N'Location saved.' END;
    RETURN 0;
END
GO

/*-------------------------------------------------------------------------------------------------- devices */
IF OBJECT_ID(N'Transport.FetchGpsDevices', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchGpsDevices AS SELECT 1'
GO
-- Every vehicle with its GPS tracking ID, device key state (never the key), last position time and pings.
ALTER PROCEDURE [Transport].[FetchGpsDevices]
AS
BEGIN
    SET NOCOUNT ON;
    SELECT V.VehicleId, V.VehicleName, V.VehicleType, V.RegistrationNo, V.GpsTrackingId, V.IsActive AS VehicleActive,
           CASE WHEN G.VehicleId IS NULL THEN N'No key' WHEN G.IsActive = 1 THEN N'Active' ELSE N'Revoked' END AS KeyStatus,
           G.KeyHint, G.IssuedDateTime, IU.DisplayName AS IssuedByName, G.RevokedDateTime, G.LastPingDateTime, ISNULL(G.Pings, 0) AS Pings, L.RecordedAt AS LastPosition
    FROM Transport.Vehicle V
    LEFT JOIN Transport.GpsDevice G ON G.VehicleId = V.VehicleId
    LEFT JOIN HR.Users IU ON IU.UserId = G.IssuedUserId
    LEFT JOIN Transport.GpsLast L ON L.VehicleId = V.VehicleId
    ORDER BY V.IsActive DESC, V.VehicleName;
    SET NOCOUNT OFF;
END
GO
IF OBJECT_ID(N'Transport.MergeGpsDeviceKey', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.MergeGpsDeviceKey AS SELECT 1'
GO
-- Issue (a new key replaces the old one at once) or Revoke the device key of a vehicle. The API makes the key and passes only its hash.
ALTER PROCEDURE [Transport].[MergeGpsDeviceKey]
(
      @VehicleId SMALLINT, @Action NVARCHAR(10), @KeyHash VARBINARY(32) = NULL, @KeyHint NVARCHAR(8) = NULL
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Tracking NVARCHAR(50), @Active BIT;
    SELECT @Tracking = GpsTrackingId, @Active = IsActive FROM Transport.Vehicle WHERE VehicleId = @VehicleId;
    IF @Active IS NULL BEGIN SET @Result = N'Vehicle not found.'; RETURN 1; END
    IF @Action = N'Issue'
    BEGIN
        IF @Active = 0 BEGIN SET @Result = N'The vehicle is inactive.'; RETURN 1; END
        IF NULLIF(LTRIM(RTRIM(@Tracking)), N'') IS NULL BEGIN SET @Result = N'Enter the GPS tracking ID of the vehicle in Vehicles first.'; RETURN 1; END
        IF EXISTS (SELECT 1 FROM Transport.Vehicle WHERE GpsTrackingId = @Tracking AND VehicleId <> @VehicleId AND IsActive = 1)
        BEGIN SET @Result = N'Another vehicle has the same GPS tracking ID. Give each vehicle its own ID in Vehicles.'; RETURN 1; END
        IF @KeyHash IS NULL OR DATALENGTH(@KeyHash) <> 32 BEGIN SET @Result = N'Key could not be made.'; RETURN 1; END
        MERGE Transport.GpsDevice AS T USING (SELECT @VehicleId AS VehicleId) AS S ON T.VehicleId = S.VehicleId
        WHEN MATCHED THEN UPDATE SET KeyHash = @KeyHash, KeyHint = @KeyHint, IsActive = 1, IssuedUserId = @CreatedUserId, IssuedDateTime = GETDATE(),
                                     RevokedUserId = NULL, RevokedDateTime = NULL, LoginId = @LoginId
        WHEN NOT MATCHED THEN INSERT (VehicleId, KeyHash, KeyHint, IssuedUserId, LoginId) VALUES (@VehicleId, @KeyHash, @KeyHint, @CreatedUserId, @LoginId);
        SET @Result = N'New device key made. Copy it now: it will not be shown again. Any older key of this vehicle stops working.';
        RETURN 0;
    END
    IF @Action = N'Revoke'
    BEGIN
        UPDATE Transport.GpsDevice SET IsActive = 0, RevokedUserId = @CreatedUserId, RevokedDateTime = GETDATE(), LoginId = @LoginId WHERE VehicleId = @VehicleId AND IsActive = 1;
        IF @@ROWCOUNT = 0 BEGIN SET @Result = N'This vehicle has no active device key.'; RETURN 1; END
        SET @Result = N'Device key revoked. The device can no longer send positions.';
        RETURN 0;
    END
    SET @Result = N'Unknown action.';
    RETURN 1;
END
GO
IF OBJECT_ID(N'Transport.FetchGpsDeviceAuth', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchGpsDeviceAuth AS SELECT 1'
GO
-- For the ping endpoint: the active vehicle with this GPS tracking ID and its active key hash.
ALTER PROCEDURE [Transport].[FetchGpsDeviceAuth] ( @TrackingId NVARCHAR(50) )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT TOP 1 V.VehicleId, G.KeyHash
    FROM Transport.Vehicle V INNER JOIN Transport.GpsDevice G ON G.VehicleId = V.VehicleId AND G.IsActive = 1
    WHERE V.GpsTrackingId = @TrackingId AND V.IsActive = 1;
    SET NOCOUNT OFF;
END
GO

/*-------------------------------------------------------------------------------------------------- points */
IF OBJECT_ID(N'Transport.MergeGpsPoints', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.MergeGpsPoints AS SELECT 1'
GO
-- Saves positions of a vehicle. JSON: [{ "lat": 11.01, "lng": 76.96, "speedKmh": 32.5, "heading": 90, "recordedAt": "2026-11-28T07:05:00" }]
-- (school local time). Points more than 5 minutes in the future or older than 7 days are skipped, repeats of a time are ignored.
-- The newest point goes to GpsLast. Points older than 90 days are removed little by little.
ALTER PROCEDURE [Transport].[MergeGpsPoints] ( @VehicleId SMALLINT, @PointsJson NVARCHAR(MAX), @Source NVARCHAR(10) = N'Device', @Saved INT = 0 OUTPUT, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @Now DATETIME2(0) = SYSDATETIME();
    SET @Source = CASE WHEN @Source = N'Phone' THEN N'Phone' ELSE N'Device' END;
    IF ISJSON(ISNULL(@PointsJson, N'')) <> 1 BEGIN SET @Result = N'Points are not valid JSON.'; RETURN 1; END
    DECLARE @P TABLE (RecordedAt DATETIME2(0) PRIMARY KEY WITH (IGNORE_DUP_KEY = ON), Lat DECIMAL(9,6), Lng DECIMAL(9,6), SpeedKmh DECIMAL(5,1), Heading SMALLINT);
    INSERT INTO @P (RecordedAt, Lat, Lng, SpeedKmh, Heading)
    SELECT RecordedAt, Lat, Lng, CASE WHEN SpeedKmh BETWEEN 0 AND 250 THEN SpeedKmh END, CASE WHEN Heading BETWEEN 0 AND 360 THEN Heading END
    FROM OPENJSON(@PointsJson) WITH (Lat DECIMAL(9,6) '$.lat', Lng DECIMAL(9,6) '$.lng', SpeedKmh DECIMAL(5,1) '$.speedKmh', Heading SMALLINT '$.heading', RecordedAt DATETIME2(0) '$.recordedAt')
    WHERE Lat BETWEEN -90 AND 90 AND Lng BETWEEN -180 AND 180 AND NOT (Lat = 0 AND Lng = 0)
      AND RecordedAt <= DATEADD(MINUTE, 5, @Now) AND RecordedAt >= DATEADD(DAY, -7, @Now);
    BEGIN TRAN;
    INSERT INTO Transport.GpsPoint (VehicleId, RecordedAt, Latitude, Longitude, SpeedKmh, Heading, Source)
    SELECT @VehicleId, P.RecordedAt, P.Lat, P.Lng, P.SpeedKmh, P.Heading, @Source FROM @P P
    WHERE NOT EXISTS (SELECT 1 FROM Transport.GpsPoint X WHERE X.VehicleId = @VehicleId AND X.RecordedAt = P.RecordedAt);
    SET @Saved = @@ROWCOUNT;
    IF @Saved > 0
    BEGIN
        DECLARE @T DATETIME2(0), @Lat DECIMAL(9,6), @Lng DECIMAL(9,6), @Sp DECIMAL(5,1), @Hd SMALLINT;
        SELECT TOP 1 @T = RecordedAt, @Lat = Lat, @Lng = Lng, @Sp = SpeedKmh, @Hd = Heading FROM @P ORDER BY RecordedAt DESC;
        MERGE Transport.GpsLast AS L USING (SELECT @VehicleId AS VehicleId) AS S ON L.VehicleId = S.VehicleId
        WHEN MATCHED AND L.RecordedAt < @T THEN UPDATE SET RecordedAt = @T, Latitude = @Lat, Longitude = @Lng, SpeedKmh = @Sp, Heading = @Hd, Source = @Source
        WHEN NOT MATCHED THEN INSERT (VehicleId, RecordedAt, Latitude, Longitude, SpeedKmh, Heading, Source) VALUES (@VehicleId, @T, @Lat, @Lng, @Sp, @Hd, @Source);
    END
    IF @Source = N'Device' UPDATE Transport.GpsDevice SET LastPingDateTime = GETDATE(), Pings = Pings + 1 WHERE VehicleId = @VehicleId;
    COMMIT;
    DELETE TOP (500) FROM Transport.GpsPoint WHERE VehicleId = @VehicleId AND RecordedAt < DATEADD(DAY, -90, @Now);
    SET @Result = CONCAT(@Saved, N' point(s) saved.');
    RETURN 0;
END
GO

/*---------------------------------------------------------------------------------------------- live, trail */
IF OBJECT_ID(N'Transport.FetchGpsLive', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchGpsLive AS SELECT 1'
GO
-- Every active vehicle with its last position, age, Moving / Stopped / Offline / No signal, over speed, its route today and the
-- driver today (the substitute when the driver is on leave for that run).
ALTER PROCEDURE [Transport].[FetchGpsLive]
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Today DATE = CAST(GETDATE() AS DATE), @Off SMALLINT, @Limit SMALLINT;
    SELECT @Off = OfflineMinutes, @Limit = OverSpeedKmh FROM Transport.GpsSetting WHERE GpsSettingId = 1;
    SELECT V.VehicleId, V.VehicleName, V.VehicleType, V.RegistrationNo, V.SeatingCapacity, V.GpsTrackingId,
           L.RecordedAt, L.Latitude, L.Longitude, L.SpeedKmh, L.Heading, DATEDIFF(SECOND, L.RecordedAt, SYSDATETIME()) AS AgeSeconds,
           CASE WHEN L.VehicleId IS NULL THEN N'No signal' WHEN DATEDIFF(SECOND, L.RecordedAt, SYSDATETIME()) > @Off * 60 THEN N'Offline'
                WHEN ISNULL(L.SpeedKmh, 0) >= 3 THEN N'Moving' ELSE N'Stopped' END AS GpsStatus,
           CAST(CASE WHEN L.SpeedKmh > @Limit AND DATEDIFF(SECOND, L.RecordedAt, SYSDATETIME()) <= @Off * 60 THEN 1 ELSE 0 END AS BIT) AS OverSpeed,
           A.AssignmentId, A.RouteId, R.RouteCode, R.RouteName, A.RouteType, A.MorningDeparture, A.MorningArrival, A.EveningDeparture, A.EveningArrival,
           LTRIM(RTRIM(CONCAT(DS.FirstName, N' ', ISNULL(DS.LastName, N'')))) AS DriverName, COALESCE(D.ContactNumber, DS.MobileNo) AS DriverContact,
           C.SubstituteName, C.SubstituteContact, L.Source AS GpsSource,
           PT.TripId, PT.TripSession, PT.TripStartedAt, PT.TripDriverName,
           (SELECT COUNT(1) FROM Transport.StudentTransport T WHERE T.AssignmentId = A.AssignmentId AND T.Status = N'Active') AS Students,
           (SELECT COUNT(1) FROM Transport.GpsPoint P WHERE P.VehicleId = V.VehicleId AND P.RecordedAt >= @Today) AS PointsToday
    FROM Transport.Vehicle V
    LEFT JOIN Transport.GpsLast L ON L.VehicleId = V.VehicleId
    OUTER APPLY (SELECT TOP 1 * FROM Transport.Assignment X WHERE X.VehicleId = V.VehicleId AND X.IsActive = 1
                 ORDER BY CASE WHEN CAST(GETDATE() AS TIME) BETWEEN DATEADD(MINUTE, -45, X.EveningDeparture) AND DATEADD(MINUTE, 60, X.EveningArrival) THEN 0
                               WHEN CAST(GETDATE() AS TIME) < '12:00' AND X.MorningDeparture IS NOT NULL THEN 1 ELSE 2 END, X.MorningDeparture) A
    LEFT JOIN Transport.Route R ON R.RouteId = A.RouteId
    LEFT JOIN Transport.Driver D ON D.DriverId = A.DriverId
    LEFT JOIN Staff.BasicInfo DS ON DS.StaffId = D.StaffId
    OUTER APPLY (SELECT TOP 1 LTRIM(RTRIM(CONCAT(SS.FirstName, N' ', ISNULL(SS.LastName, N'')))) AS SubstituteName, COALESCE(SD.ContactNumber, SS.MobileNo) AS SubstituteContact
                 FROM Transport.DriverLeave LV INNER JOIN Transport.Driver SD ON SD.DriverId = LV.SubstituteDriverId INNER JOIN Staff.BasicInfo SS ON SS.StaffId = SD.StaffId
                 WHERE LV.DriverId = A.DriverId AND LV.Status = N'Approved' AND @Today BETWEEN LV.FromDate AND LV.ToDate) C
    -- a phone trip running now on this vehicle (Transport.GpsTrip, 20_TransportPhone.sql)
    OUTER APPLY (SELECT TOP 1 GT.TripId, GT.Session AS TripSession, GT.StartedAt AS TripStartedAt, LTRIM(RTRIM(CONCAT(TS.FirstName, N' ', ISNULL(TS.LastName, N'')))) AS TripDriverName
                 FROM Transport.GpsTrip GT INNER JOIN Transport.Driver TD ON TD.DriverId = GT.DriverId INNER JOIN Staff.BasicInfo TS ON TS.StaffId = TD.StaffId
                 WHERE GT.VehicleId = V.VehicleId AND GT.EndedAt IS NULL AND GT.StartedAt > DATEADD(HOUR, -4, GETDATE()) ORDER BY GT.StartedAt DESC) PT
    WHERE V.IsActive = 1
    ORDER BY CASE WHEN L.VehicleId IS NULL THEN 1 ELSE 0 END, V.VehicleName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Transport.FetchGpsTrail', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchGpsTrail AS SELECT 1'
GO
-- Positions of a vehicle between two times (at most 6000, oldest first), for the trip history and playback.
ALTER PROCEDURE [Transport].[FetchGpsTrail] ( @VehicleId SMALLINT, @FromTime DATETIME2(0), @ToTime DATETIME2(0) )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT TOP 6000 RecordedAt, Latitude, Longitude, SpeedKmh, Heading, Source
    FROM Transport.GpsPoint WHERE VehicleId = @VehicleId AND RecordedAt BETWEEN @FromTime AND @ToTime
    ORDER BY RecordedAt;
    SET NOCOUNT OFF;
END
GO
