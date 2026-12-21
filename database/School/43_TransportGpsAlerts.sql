/*=========================================================================================================
  School bus GPS alerts (approved 2026-12-19, "School Bus GPS Tracking and Trip Management", items 1-4).
    1. Over speed   – a vehicle above GpsSetting.OverSpeedKmh is recorded as one alert per episode (start, highest
                      speed, end) and goes to the Transport Admin's bell.
    3. Not started  – a run of a driver who has a phone login, past its departure + NotStartedMinutes with no trip
                      started, is listed as "Trip not started" (worked out when read; nothing is stored).
                      Students marked before Start trip start the trip themselves (Transport.FetchRunBoarding +
                      the API calling MergeTripStart, then MergeTripBoarding).
    4. Off route    – during a running trip (or a run's time window for a vehicle with a GPS device), 3 positions in
                      a row farther than GpsSetting.RouteDeviationM from the route line (pickup points in order, then
                      the school) open an "Off route" alert; the first position back on the line closes it.
  Transport.CheckGpsAlerts runs after positions are saved (the API calls it for the phone and the GPS device).
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

IF COL_LENGTH(N'Transport.GpsSetting', N'RouteDeviationM') IS NULL
    ALTER TABLE Transport.GpsSetting ADD RouteDeviationM SMALLINT NOT NULL CONSTRAINT DF__TransportGpsSetting__Dev DEFAULT 500,
                                         NotStartedMinutes SMALLINT NOT NULL CONSTRAINT DF__TransportGpsSetting__NotStarted DEFAULT 10;
GO

IF OBJECT_ID(N'Transport.GpsAlert', N'U') IS NULL
    CREATE TABLE Transport.GpsAlert
    (
        GpsAlertId      INT             NOT NULL   IDENTITY(1,1),
        AlertType       NVARCHAR(10)    NOT NULL,          -- OverSpeed / OffRoute
        VehicleId       SMALLINT        NOT NULL,
        TripId          INT             NULL,
        AssignmentId    INT             NULL,
        Session         NVARCHAR(10)    NULL,
        AlertDate       DATE            NOT NULL,
        StartedAt       DATETIME        NOT NULL,
        LastAt          DATETIME        NOT NULL,
        EndedAt         DATETIME        NULL,
        Latitude        DECIMAL(9,6)    NULL,              -- where it began
        Longitude       DECIMAL(9,6)    NULL,
        LastLatitude    DECIMAL(9,6)    NULL,
        LastLongitude   DECIMAL(9,6)    NULL,
        MaxSpeedKmh     DECIMAL(5,1)    NULL,
        MaxDistanceM    INT             NULL,
        LimitValue      SMALLINT        NOT NULL,          -- km/h or metres in force when it began
        Points          INT             NOT NULL   DEFAULT 1,
        CONSTRAINT  PK__TransportGpsAlert           PRIMARY KEY (GpsAlertId),
        CONSTRAINT  CK__TransportGpsAlert__Type     CHECK (AlertType IN (N'OverSpeed', N'OffRoute')),
        CONSTRAINT  FK__TransportGpsAlert__Vehicle  FOREIGN KEY (VehicleId) REFERENCES Transport.Vehicle(VehicleId)
    );
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX__TransportGpsAlert__Date' AND object_id = OBJECT_ID(N'Transport.GpsAlert'))
    CREATE NONCLUSTERED INDEX IX__TransportGpsAlert__Date ON Transport.GpsAlert (AlertDate, VehicleId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX__TransportGpsAlert__Open' AND object_id = OBJECT_ID(N'Transport.GpsAlert'))
    CREATE NONCLUSTERED INDEX IX__TransportGpsAlert__Open ON Transport.GpsAlert (VehicleId, AlertType) WHERE EndedAt IS NULL;
GO

/*------------------------------------------------------------------------------------------ route distance */
IF OBJECT_ID(N'Transport.RouteDistance', N'IF') IS NULL EXEC sp_executesql N'CREATE FUNCTION Transport.RouteDistance (@RouteId INT, @Lat DECIMAL(9,6), @Lng DECIMAL(9,6)) RETURNS TABLE AS RETURN SELECT 1 AS X'
GO
-- Metres from a position to the route line: the located pickup points in order, then the school (if placed).
-- Flat-earth maths around the position: exact enough for a few kilometres. NULL when the route has no line (< 2 points).
ALTER FUNCTION [Transport].[RouteDistance] (@RouteId INT, @Lat DECIMAL(9,6), @Lng DECIMAL(9,6)) RETURNS TABLE
AS RETURN
    WITH Pts AS (
        SELECT CAST(S.Latitude AS FLOAT) AS Lat, CAST(S.Longitude AS FLOAT) AS Lng, ROW_NUMBER() OVER (ORDER BY S.StopOrder, S.StopId) AS N
        FROM Transport.Stop S WHERE S.RouteId = @RouteId AND S.IsActive = 1 AND S.Latitude IS NOT NULL AND S.Longitude IS NOT NULL
        UNION ALL
        SELECT CAST(G.SchoolLatitude AS FLOAT), CAST(G.SchoolLongitude AS FLOAT), 100000
        FROM Transport.GpsSetting G WHERE G.GpsSettingId = 1 AND G.SchoolLatitude IS NOT NULL
          AND EXISTS (SELECT 1 FROM Transport.Stop S WHERE S.RouteId = @RouteId AND S.IsActive = 1 AND S.Latitude IS NOT NULL)
    ),
    Ordered AS (SELECT Lat, Lng, ROW_NUMBER() OVER (ORDER BY N) AS K FROM Pts),
    -- x/y in metres (x shrinks with the latitude)
    XY AS (SELECT K, (Lng - CAST(@Lng AS FLOAT)) * 111320.0 * COS(RADIANS(CAST(@Lat AS FLOAT))) AS X, (Lat - CAST(@Lat AS FLOAT)) * 110540.0 AS Y FROM Ordered),
    Seg AS (SELECT A.X AS AX, A.Y AS AY, B.X - A.X AS DX, B.Y - A.Y AS DY FROM XY A INNER JOIN XY B ON B.K = A.K + 1),
    Dist AS (
        SELECT SQRT(SQUARE(AX + T * DX) + SQUARE(AY + T * DY)) AS D
        FROM Seg
        CROSS APPLY (SELECT CASE WHEN DX * DX + DY * DY = 0 THEN 0 ELSE (-AX * DX - AY * DY) / (DX * DX + DY * DY) END AS T0) A   -- along the segment
        CROSS APPLY (SELECT CASE WHEN T0 < 0 THEN 0 WHEN T0 > 1 THEN 1 ELSE T0 END AS T) C                                       -- kept on it
    )
    SELECT CAST(ROUND(MIN(D), 0) AS INT) AS DistanceM FROM Dist;
GO

/*-------------------------------------------------------------------------------------------- the check */
IF OBJECT_ID(N'Transport.CheckGpsAlerts', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.CheckGpsAlerts AS SELECT 1'
GO
-- Called after positions are saved: by the vehicle (GPS device) or by the driver's staff id (phone trip).
ALTER PROCEDURE [Transport].[CheckGpsAlerts] ( @VehicleId SMALLINT = NULL, @StaffId INT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Now DATETIME = GETDATE(), @Today DATE = CAST(GETDATE() AS DATE), @Limit SMALLINT, @Dev SMALLINT,
            @TripId INT, @AssignmentId INT, @Session NVARCHAR(10), @RouteId INT,
            @T DATETIME, @Lat DECIMAL(9,6), @Lng DECIMAL(9,6), @Speed DECIMAL(5,1), @Open INT, @Far INT, @LastD INT, @MaxD INT, @Recent INT;

    IF @VehicleId IS NULL
        SELECT @VehicleId = T.VehicleId FROM Transport.GpsTrip T INNER JOIN Transport.Driver D ON D.DriverId = T.DriverId
        WHERE D.StaffId = @StaffId AND T.EndedAt IS NULL;
    IF @VehicleId IS NULL RETURN 0;
    SELECT @Limit = OverSpeedKmh, @Dev = RouteDeviationM FROM Transport.GpsSetting WHERE GpsSettingId = 1;

    -- episodes left open without news for 10 minutes are over
    UPDATE Transport.GpsAlert SET EndedAt = LastAt WHERE EndedAt IS NULL AND LastAt < DATEADD(MINUTE, -10, @Now);

    SELECT TOP 1 @T = RecordedAt, @Lat = Latitude, @Lng = Longitude, @Speed = SpeedKmh FROM Transport.GpsPoint
    WHERE VehicleId = @VehicleId AND RecordedAt >= DATEADD(MINUTE, -10, @Now) ORDER BY RecordedAt DESC;
    IF @T IS NULL RETURN 0;

    -- what the vehicle is doing: its running phone trip, else a run of its assignment whose time window is now
    SELECT TOP 1 @TripId = TripId, @AssignmentId = AssignmentId, @Session = Session FROM Transport.GpsTrip
    WHERE VehicleId = @VehicleId AND EndedAt IS NULL ORDER BY StartedAt DESC;
    IF @AssignmentId IS NULL
        SELECT TOP 1 @AssignmentId = A.AssignmentId, @Session = S.Session
        FROM Transport.Assignment A
        CROSS APPLY (VALUES (N'Morning', A.MorningDeparture, A.MorningArrival, CASE WHEN A.RouteType IN (N'Morning', N'Both') THEN 1 ELSE 0 END),
                            (N'Evening', A.EveningDeparture, A.EveningArrival, CASE WHEN A.RouteType IN (N'Evening', N'Both') THEN 1 ELSE 0 END)) S(Session, Dep, Arr, Runs)
        WHERE A.VehicleId = @VehicleId AND A.IsActive = 1 AND S.Runs = 1 AND S.Dep IS NOT NULL AND S.Arr IS NOT NULL
          AND CAST(@T AS TIME) BETWEEN DATEADD(MINUTE, -30, S.Dep) AND DATEADD(MINUTE, 30, S.Arr);
    SELECT @RouteId = RouteId FROM Transport.Assignment WHERE AssignmentId = @AssignmentId;

    /* 1. over speed */
    SELECT @Open = GpsAlertId FROM Transport.GpsAlert WHERE VehicleId = @VehicleId AND AlertType = N'OverSpeed' AND EndedAt IS NULL;
    IF @Speed > @Limit
    BEGIN
        IF @Open IS NULL
            INSERT INTO Transport.GpsAlert (AlertType, VehicleId, TripId, AssignmentId, Session, AlertDate, StartedAt, LastAt, Latitude, Longitude, LastLatitude, LastLongitude, MaxSpeedKmh, LimitValue)
            VALUES (N'OverSpeed', @VehicleId, @TripId, @AssignmentId, @Session, CAST(@T AS DATE), @T, @T, @Lat, @Lng, @Lat, @Lng, @Speed, @Limit);
        ELSE
            UPDATE Transport.GpsAlert SET LastAt = @T, LastLatitude = @Lat, LastLongitude = @Lng, Points = Points + 1,
                   MaxSpeedKmh = CASE WHEN @Speed > MaxSpeedKmh THEN @Speed ELSE MaxSpeedKmh END
            WHERE GpsAlertId = @Open AND LastAt < @T;
    END
    ELSE IF @Open IS NOT NULL AND @Speed IS NOT NULL
        UPDATE Transport.GpsAlert SET EndedAt = @T WHERE GpsAlertId = @Open;

    /* 4. off route: the last 3 positions (in the last 10 minutes) all farther than the limit */
    IF @RouteId IS NOT NULL
    BEGIN
        SELECT @Recent = COUNT(1), @Far = SUM(CASE WHEN D.DistanceM > @Dev THEN 1 ELSE 0 END), @MaxD = MAX(D.DistanceM),
               @LastD = MAX(CASE WHEN P.RecordedAt = @T THEN D.DistanceM END)
        FROM (SELECT TOP 3 RecordedAt, Latitude, Longitude FROM Transport.GpsPoint
              WHERE VehicleId = @VehicleId AND RecordedAt >= DATEADD(MINUTE, -10, @Now) ORDER BY RecordedAt DESC) P
        CROSS APPLY Transport.RouteDistance(@RouteId, P.Latitude, P.Longitude) D;

        SET @Open = NULL;
        SELECT @Open = GpsAlertId FROM Transport.GpsAlert WHERE VehicleId = @VehicleId AND AlertType = N'OffRoute' AND EndedAt IS NULL;
        IF @LastD IS NOT NULL
        BEGIN
            IF @Open IS NULL AND @Recent = 3 AND @Far = 3
                INSERT INTO Transport.GpsAlert (AlertType, VehicleId, TripId, AssignmentId, Session, AlertDate, StartedAt, LastAt, Latitude, Longitude, LastLatitude, LastLongitude, MaxDistanceM, LimitValue)
                VALUES (N'OffRoute', @VehicleId, @TripId, @AssignmentId, @Session, CAST(@T AS DATE), @T, @T, @Lat, @Lng, @Lat, @Lng, @MaxD, @Dev);
            ELSE IF @Open IS NOT NULL AND @LastD > @Dev
                UPDATE Transport.GpsAlert SET LastAt = @T, LastLatitude = @Lat, LastLongitude = @Lng, Points = Points + 1,
                       MaxDistanceM = CASE WHEN @LastD > MaxDistanceM THEN @LastD ELSE MaxDistanceM END
                WHERE GpsAlertId = @Open AND LastAt < @T;
            ELSE IF @Open IS NOT NULL
                UPDATE Transport.GpsAlert SET EndedAt = @T WHERE GpsAlertId = @Open;   -- back on the route
        END
    END
    RETURN 0;
END
GO

/*---------------------------------------------------------------------------------------- the alert list */
IF OBJECT_ID(N'Transport.FetchGpsAlerts', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchGpsAlerts AS SELECT 1'
GO
-- Alerts of a day, newest first: OverSpeed and OffRoute episodes, and NotStarted runs (drivers with a phone login only).
-- @OpenOnly = 1: only alerts still going on (over speed / off route now, run not started).
ALTER PROCEDURE [Transport].[FetchGpsAlerts] ( @Date DATE = NULL, @OpenOnly BIT = 0 )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Now DATETIME = GETDATE(), @Mins SMALLINT;
    SET @Date = ISNULL(@Date, CAST(GETDATE() AS DATE));
    SELECT @Mins = NotStartedMinutes FROM Transport.GpsSetting WHERE GpsSettingId = 1;
    UPDATE Transport.GpsAlert SET EndedAt = LastAt WHERE EndedAt IS NULL AND LastAt < DATEADD(MINUTE, -10, @Now);

    WITH NotStarted AS (
        SELECT R.AssignmentId, R.Session, D.DriverId,
               CAST(@Date AS DATETIME) + CAST(CASE WHEN R.Session = N'Morning' THEN A.MorningDeparture ELSE A.EveningDeparture END AS DATETIME) AS DepartAt,
               CAST(@Date AS DATETIME) + CAST(CASE WHEN R.Session = N'Morning' THEN A.MorningArrival ELSE A.EveningArrival END AS DATETIME) AS ArriveAt
        FROM Transport.Driver D
        CROSS APPLY Transport.MyRuns(D.DriverId, @Date) R
        INNER JOIN Transport.Assignment A ON A.AssignmentId = R.AssignmentId
        WHERE D.IsActive = 1
          AND EXISTS (SELECT 1 FROM HR.Users U INNER JOIN HR.RoleMaster RM ON RM.RoleId = U.RoleId
                      WHERE U.StaffId = D.StaffId AND U.IsActive = 1 AND RM.RoleName = N'Driver')
          AND NOT EXISTS (SELECT 1 FROM Transport.GpsTrip T WHERE T.AssignmentId = R.AssignmentId AND T.Session = R.Session AND T.TripDate = @Date)
    )
    SELECT X.* FROM (
        SELECT CONCAT(N'A', G.GpsAlertId) AS AlertKey, G.AlertType, G.VehicleId, V.VehicleName, V.RegistrationNo,
               R.RouteCode, R.RouteName, G.Session, G.TripId,
               COALESCE(LTRIM(RTRIM(CONCAT(TS.FirstName, N' ', ISNULL(TS.LastName, N'')))), LTRIM(RTRIM(CONCAT(AS2.FirstName, N' ', ISNULL(AS2.LastName, N''))))) AS DriverName,
               G.StartedAt, G.LastAt, G.EndedAt, CAST(CASE WHEN G.EndedAt IS NULL THEN 1 ELSE 0 END AS BIT) AS IsOpen,
               G.MaxSpeedKmh, G.MaxDistanceM, G.LimitValue, G.Latitude, G.Longitude, G.LastLatitude, G.LastLongitude,
               DATEDIFF(SECOND, G.StartedAt, ISNULL(G.EndedAt, G.LastAt)) AS DurationSeconds, CAST(0 AS BIT) AS BusMoving
        FROM Transport.GpsAlert G
        INNER JOIN Transport.Vehicle V ON V.VehicleId = G.VehicleId
        LEFT JOIN Transport.Assignment A ON A.AssignmentId = G.AssignmentId
        LEFT JOIN Transport.Route R ON R.RouteId = A.RouteId
        LEFT JOIN Transport.GpsTrip T ON T.TripId = G.TripId
        LEFT JOIN Transport.Driver TD ON TD.DriverId = T.DriverId
        LEFT JOIN Staff.BasicInfo TS ON TS.StaffId = TD.StaffId
        LEFT JOIN Transport.Driver AD ON AD.DriverId = A.DriverId
        LEFT JOIN Staff.BasicInfo AS2 ON AS2.StaffId = AD.StaffId
        WHERE G.AlertDate = @Date AND (ISNULL(@OpenOnly, 0) = 0 OR G.EndedAt IS NULL)
        UNION ALL
        SELECT CONCAT(N'N', N.AssignmentId, N'-', N.Session), N'NotStarted', A.VehicleId, V.VehicleName, V.RegistrationNo,
               R.RouteCode, R.RouteName, N.Session, NULL,
               LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N'')))),
               N.DepartAt, N.DepartAt, NULL, CAST(1 AS BIT), NULL, NULL, @Mins, NULL, NULL, L.Latitude, L.Longitude,
               DATEDIFF(SECOND, N.DepartAt, @Now),
               -- a GPS device shows the bus moving now, although no trip was started
               CAST(CASE WHEN L.RecordedAt >= DATEADD(MINUTE, -10, @Now) AND L.SpeedKmh >= 5 THEN 1 ELSE 0 END AS BIT)
        FROM NotStarted N
        INNER JOIN Transport.Assignment A ON A.AssignmentId = N.AssignmentId
        INNER JOIN Transport.Vehicle V ON V.VehicleId = A.VehicleId
        INNER JOIN Transport.Route R ON R.RouteId = A.RouteId
        INNER JOIN Transport.Driver D ON D.DriverId = N.DriverId
        INNER JOIN Staff.BasicInfo S ON S.StaffId = D.StaffId
        LEFT JOIN Transport.GpsLast L ON L.VehicleId = A.VehicleId
        WHERE DATEADD(MINUTE, @Mins, N.DepartAt) <= @Now
          AND (ISNULL(@OpenOnly, 0) = 0 OR @Now <= DATEADD(MINUTE, 60, N.ArriveAt))
    ) X
    ORDER BY X.IsOpen DESC, X.StartedAt DESC;
    SET NOCOUNT OFF;
END
GO

/*------------------------------------------------------------------------------------------ alert settings */
IF OBJECT_ID(N'Transport.FetchGpsAlertSetting', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchGpsAlertSetting AS SELECT 1'
GO
ALTER PROCEDURE [Transport].[FetchGpsAlertSetting]
AS
BEGIN
    SET NOCOUNT ON;
    SELECT OverSpeedKmh, RouteDeviationM, NotStartedMinutes FROM Transport.GpsSetting WHERE GpsSettingId = 1;
END
GO
IF OBJECT_ID(N'Transport.MergeGpsAlertSetting', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.MergeGpsAlertSetting AS SELECT 1'
GO
-- The speed limit stays in the School & alerts form; this saves the route and trip-start limits.
ALTER PROCEDURE [Transport].[MergeGpsAlertSetting] ( @RouteDeviationM SMALLINT, @NotStartedMinutes SMALLINT, @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    IF ISNULL(@RouteDeviationM, 0) NOT BETWEEN 100 AND 5000 BEGIN SET @Result = N'Off-route distance must be between 100 and 5000 metres.'; RETURN 1; END
    IF ISNULL(@NotStartedMinutes, -1) NOT BETWEEN 0 AND 120 BEGIN SET @Result = N'"Trip not started" time must be between 0 and 120 minutes.'; RETURN 1; END
    UPDATE Transport.GpsSetting SET RouteDeviationM = @RouteDeviationM, NotStartedMinutes = @NotStartedMinutes, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE()
    WHERE GpsSettingId = 1;
    SET @Result = N'Alert settings saved.';
    RETURN 0;
END
GO

/*------------------------------------------------------------------------- students of a run before Start */
IF OBJECT_ID(N'Transport.FetchRunBoarding', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchRunBoarding AS SELECT 1'
GO
-- The students of one of the driver's runs today, before the trip is started (all Waiting). Marking one starts the trip.
ALTER PROCEDURE [Transport].[FetchRunBoarding] ( @AssignmentId INT, @Session NVARCHAR(10), @StaffId INT )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Today DATE = CAST(GETDATE() AS DATE), @DriverId INT;
    SELECT @DriverId = DriverId FROM Transport.Driver WHERE StaffId = @StaffId AND IsActive = 1;
    IF NOT EXISTS (SELECT 1 FROM Transport.MyRuns(@DriverId, @Today) R WHERE R.AssignmentId = @AssignmentId AND R.Session = @Session) RETURN 0;
    SELECT CAST(NULL AS INT) AS TripId, @Session AS Session, @Today AS TripDate, CAST(NULL AS DATETIME) AS StartedAt, CAST(NULL AS DATETIME) AS EndedAt,
           ST.StudentId, LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.MiddleName + N' ', N''), ISNULL(S.LastName, N'')))) AS StudentName,
           S.AdmissionNo, S.Gender, S.PhotoPath, E.RollNo, CONCAT(CM.ClassName, N' - ', SM.SectionName) AS ClassSectionName,
           P.StopId, P.StopName, P.StopOrder, CASE WHEN @Session = N'Morning' THEN P.MorningTime ELSE P.EveningTime END AS StopTime,
           N'Waiting' AS BoardingStatus, CAST(NULL AS DATETIME) AS MarkedAt, CAST(NULL AS NVARCHAR(200)) AS Note, CAST(NULL AS BIT) AS ByOffice
    FROM Transport.StudentTransport ST
    INNER JOIN Transport.Stop P ON P.StopId = CASE WHEN @Session = N'Morning' THEN ST.PickupStopId ELSE ST.DropStopId END
    INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = ST.StudentId
    LEFT JOIN SchoolAcad.StudentClassEnrollment E ON E.StudentId = S.StudentId AND E.IsCurrent = 1
    LEFT JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = E.ClassSectionAllotmentId
    LEFT JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = CSA.ClassId
    LEFT JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CSA.SectionId
    WHERE ST.AssignmentId = @AssignmentId AND ST.Status = N'Active' AND ST.FromDate <= @Today AND (ST.ToDate IS NULL OR ST.ToDate >= @Today)
    ORDER BY CASE WHEN @Session = N'Morning' THEN P.StopOrder ELSE -P.StopOrder END, StudentName;
    SET NOCOUNT OFF;
END
GO
