/*=========================================================================================================
  Transport Management, phase 1: routes, pickup / drop points (stops), vehicles, drivers (staff members), vehicle
  assignment (vehicle + driver + route + Morning / Evening / Both with times), student assignment (route, vehicle, pickup and
  drop stop) with history, the route schedule and the transport dashboard. Own schema "Transport".
  Rules kept here: no seat over capacity, one active transport assignment per student, stops must belong to the route,
  a vehicle or driver on one route per session at a time, a valid license for an active assignment.
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO
IF SCHEMA_ID(N'Transport') IS NULL EXEC (N'CREATE SCHEMA Transport');
GO

/*---------------------------------------------------------------------------------------------------- tables */
IF OBJECT_ID(N'[Transport].[Route]', N'U') IS NULL
    CREATE TABLE [Transport].[Route]
    (
        RouteId             SMALLINT        NOT NULL   IDENTITY(1,1),
        RouteName           NVARCHAR(100)   NOT NULL,
        RouteCode           NVARCHAR(20)    NOT NULL,
        DistanceKm          DECIMAL(6,1)    NULL,          -- one way, school to the last stop
        Description         NVARCHAR(500)   NULL,
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__TransportRoute          PRIMARY KEY (RouteId),
        CONSTRAINT  UK__TransportRoute__Name    UNIQUE (RouteName),
        CONSTRAINT  UK__TransportRoute__Code    UNIQUE (RouteCode)
    )
GO
IF OBJECT_ID(N'[Transport].[Stop]', N'U') IS NULL
    CREATE TABLE [Transport].[Stop]
    (
        StopId              INT             NOT NULL   IDENTITY(1,1),
        RouteId             SMALLINT        NOT NULL,
        StopName            NVARCHAR(100)   NOT NULL,
        StopOrder           TINYINT         NOT NULL,      -- 1 = first pickup of the morning
        Landmark            NVARCHAR(200)   NULL,
        MorningTime         TIME(0)         NULL,          -- pickup time in the morning
        EveningTime         TIME(0)         NULL,          -- drop time in the evening
        DistanceKm          DECIMAL(6,1)    NULL,          -- from the school
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__TransportStop               PRIMARY KEY (StopId),
        CONSTRAINT  UK__TransportStop__RouteName     UNIQUE (RouteId, StopName),
        CONSTRAINT  FK__TransportStop__Route        FOREIGN KEY (RouteId) REFERENCES Transport.Route(RouteId)
    )
GO
IF OBJECT_ID(N'[Transport].[Vehicle]', N'U') IS NULL
    CREATE TABLE [Transport].[Vehicle]
    (
        VehicleId           SMALLINT        NOT NULL   IDENTITY(1,1),
        VehicleName         NVARCHAR(100)   NOT NULL,      -- e.g. "Bus 1"
        VehicleType         NVARCHAR(20)    NOT NULL   DEFAULT N'Bus',    -- Bus / Mini Bus / Van / Car
        VehicleModel        NVARCHAR(100)   NULL,
        ManufactureYear     SMALLINT        NULL,
        RegistrationNo      NVARCHAR(20)    NOT NULL,
        ChassisNo           NVARCHAR(30)    NULL,
        SeatingCapacity     TINYINT         NOT NULL,
        GpsTrackingId       NVARCHAR(50)    NULL,
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__TransportVehicle            PRIMARY KEY (VehicleId),
        CONSTRAINT  UK__TransportVehicle__RegNo     UNIQUE (RegistrationNo),
        CONSTRAINT  CK__TransportVehicle__Type      CHECK (VehicleType IN (N'Bus', N'Mini Bus', N'Van', N'Car')),
        CONSTRAINT  CK__TransportVehicle__Seats     CHECK (SeatingCapacity BETWEEN 1 AND 90)
    )
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX__TransportVehicle__Chassis')
    CREATE UNIQUE INDEX UX__TransportVehicle__Chassis ON Transport.Vehicle (ChassisNo) WHERE ChassisNo IS NOT NULL;
GO
IF OBJECT_ID(N'[Transport].[Driver]', N'U') IS NULL
    CREATE TABLE [Transport].[Driver]
    (
        DriverId            INT             NOT NULL   IDENTITY(1,1),
        StaffId             INT             NOT NULL,
        LicenseNo           NVARCHAR(30)    NOT NULL,
        LicenseType         NVARCHAR(20)    NOT NULL   DEFAULT N'Transport',   -- LMV / Transport / HMV
        LicenseExpiry       DATE            NOT NULL,
        BadgeNo             NVARCHAR(30)    NULL,          -- public service vehicle badge
        ContactNumber       VARCHAR(15)     NULL,          -- empty = the mobile number in Staff Details
        Address             NVARCHAR(500)   NULL,          -- empty = the address in Staff Details
        ExperienceYears     DECIMAL(4,1)    NULL,
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__TransportDriver             PRIMARY KEY (DriverId),
        CONSTRAINT  UK__TransportDriver__Staff      UNIQUE (StaffId),
        CONSTRAINT  UK__TransportDriver__License    UNIQUE (LicenseNo),
        CONSTRAINT  CK__TransportDriver__Type       CHECK (LicenseType IN (N'LMV', N'Transport', N'HMV')),
        CONSTRAINT  FK__TransportDriver__Staff      FOREIGN KEY (StaffId) REFERENCES Staff.BasicInfo(StaffId)
    )
GO
IF OBJECT_ID(N'[Transport].[Assignment]', N'U') IS NULL
    CREATE TABLE [Transport].[Assignment]
    (
        AssignmentId        INT             NOT NULL   IDENTITY(1,1),
        VehicleId           SMALLINT        NOT NULL,
        DriverId            INT             NOT NULL,
        RouteId             SMALLINT        NOT NULL,
        RouteType           NVARCHAR(10)    NOT NULL,      -- Morning / Evening / Both
        MorningDeparture    TIME(0)         NULL,
        MorningArrival      TIME(0)         NULL,
        EveningDeparture    TIME(0)         NULL,
        EveningArrival      TIME(0)         NULL,
        EffectiveFrom       DATE            NOT NULL,
        Remarks             NVARCHAR(300)   NULL,
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__TransportAssignment         PRIMARY KEY (AssignmentId),
        CONSTRAINT  CK__TransportAssignment__Type   CHECK (RouteType IN (N'Morning', N'Evening', N'Both')),
        CONSTRAINT  FK__TransportAssignment__Veh    FOREIGN KEY (VehicleId) REFERENCES Transport.Vehicle(VehicleId),
        CONSTRAINT  FK__TransportAssignment__Drv    FOREIGN KEY (DriverId) REFERENCES Transport.Driver(DriverId),
        CONSTRAINT  FK__TransportAssignment__Route  FOREIGN KEY (RouteId) REFERENCES Transport.Route(RouteId)
    )
GO
IF OBJECT_ID(N'[Transport].[StudentTransport]', N'U') IS NULL
    CREATE TABLE [Transport].[StudentTransport]
    (
        StudentTransportId  INT             NOT NULL   IDENTITY(1,1),
        StudentId           INT             NOT NULL,
        AssignmentId        INT             NOT NULL,      -- the vehicle on the route
        PickupStopId        INT             NULL,
        DropStopId          INT             NULL,
        FromDate            DATE            NOT NULL,
        ToDate              DATE            NULL,          -- set when the student stops using it
        Status              NVARCHAR(10)    NOT NULL   DEFAULT N'Active',   -- Active / Ended
        Remarks             NVARCHAR(300)   NULL,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__StudentTransport            PRIMARY KEY (StudentTransportId),
        CONSTRAINT  CK__StudentTransport__Status    CHECK (Status IN (N'Active', N'Ended')),
        CONSTRAINT  CK__StudentTransport__Stops     CHECK (PickupStopId IS NOT NULL OR DropStopId IS NOT NULL),
        CONSTRAINT  FK__StudentTransport__Student   FOREIGN KEY (StudentId) REFERENCES SchoolAcad.StudAdmnInfo(StudentId),
        CONSTRAINT  FK__StudentTransport__Assign    FOREIGN KEY (AssignmentId) REFERENCES Transport.Assignment(AssignmentId),
        CONSTRAINT  FK__StudentTransport__Pickup    FOREIGN KEY (PickupStopId) REFERENCES Transport.Stop(StopId),
        CONSTRAINT  FK__StudentTransport__Drop      FOREIGN KEY (DropStopId) REFERENCES Transport.Stop(StopId)
    )
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX__StudentTransport__Active')
    CREATE UNIQUE INDEX UX__StudentTransport__Active ON Transport.StudentTransport (StudentId) WHERE Status = N'Active';
GO

/*------------------------------------------------------------------------------------------------- routes */
IF OBJECT_ID(N'Transport.FetchRoute', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchRoute AS SELECT 1'
GO
-- EXEC Transport.FetchRoute @ActiveOnly = 0
ALTER PROCEDURE [Transport].[FetchRoute] ( @ActiveOnly BIT = 1 )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT R.RouteId, R.RouteName, R.RouteCode, CONCAT(R.RouteCode, N' - ', R.RouteName) AS RouteDisplayName, R.DistanceKm, R.Description,
           (SELECT COUNT(1) FROM Transport.Stop S WHERE S.RouteId = R.RouteId AND S.IsActive = 1) AS Stops,
           (SELECT COUNT(1) FROM Transport.Assignment A WHERE A.RouteId = R.RouteId AND A.IsActive = 1) AS Vehicles,
           (SELECT COUNT(1) FROM Transport.StudentTransport T INNER JOIN Transport.Assignment A ON A.AssignmentId = T.AssignmentId WHERE A.RouteId = R.RouteId AND T.Status = N'Active') AS Students,
           R.IsActive, R.ModifiedDateTime
    FROM Transport.Route R
    WHERE (@ActiveOnly = 0 OR R.IsActive = 1)
    ORDER BY R.RouteCode;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Transport.MergeRoute', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.MergeRoute AS SELECT 1'
GO
ALTER PROCEDURE [Transport].[MergeRoute]
(
      @EditId INT = 0, @RouteName NVARCHAR(100), @RouteCode NVARCHAR(20), @DistanceKm DECIMAL(6,1) = NULL, @Description NVARCHAR(500) = NULL, @IsActive BIT = 1
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @RouteName = LTRIM(RTRIM(ISNULL(@RouteName, N''))); SET @RouteCode = UPPER(LTRIM(RTRIM(ISNULL(@RouteCode, N''))));
    IF @RouteName = N'' BEGIN SET @Result = N'Route name is required.'; RETURN 1; END
    IF @RouteCode = N'' BEGIN SET @Result = N'Route code is required.'; RETURN 1; END
    IF @DistanceKm IS NOT NULL AND (@DistanceKm <= 0 OR @DistanceKm > 300) BEGIN SET @Result = N'Distance must be between 0.1 and 300 km.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM Transport.Route WHERE RouteName = @RouteName AND RouteId <> @EditId) BEGIN SET @Result = N'A route with this name already exists.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM Transport.Route WHERE RouteCode = @RouteCode AND RouteId <> @EditId) BEGIN SET @Result = N'This route code is already used.'; RETURN 1; END
    IF @EditId <> 0 AND ISNULL(@IsActive, 1) = 0 AND EXISTS (SELECT 1 FROM Transport.Assignment WHERE RouteId = @EditId AND IsActive = 1)
    BEGIN SET @Result = N'Vehicles run on this route. End those vehicle assignments first.'; RETURN 1; END
    IF @EditId = 0
    BEGIN
        INSERT INTO Transport.Route (RouteName, RouteCode, DistanceKm, Description, IsActive, CreatedUserId, LoginId)
        VALUES (@RouteName, @RouteCode, @DistanceKm, NULLIF(LTRIM(RTRIM(@Description)), N''), ISNULL(@IsActive, 1), @CreatedUserId, @LoginId);
        SET @Result = N'Route saved successfully. Add its pickup points next.';
    END
    ELSE
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM Transport.Route WHERE RouteId = @EditId) BEGIN SET @Result = N'Route not found.'; RETURN 1; END
        UPDATE Transport.Route SET RouteName = @RouteName, RouteCode = @RouteCode, DistanceKm = @DistanceKm, Description = NULLIF(LTRIM(RTRIM(@Description)), N''),
               IsActive = ISNULL(@IsActive, 1), ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE RouteId = @EditId;
        SET @Result = N'Route updated successfully.';
    END
    RETURN 0;
END
GO

/*------------------------------------------------------------------------------------------------- stops */
IF OBJECT_ID(N'Transport.FetchStop', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchStop AS SELECT 1'
GO
-- EXEC Transport.FetchStop @ActiveOnly = 0, @RouteId = NULL
ALTER PROCEDURE [Transport].[FetchStop] ( @ActiveOnly BIT = 1, @RouteId SMALLINT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT S.StopId, S.RouteId, R.RouteName, R.RouteCode, S.StopName, S.StopOrder, CONCAT(R.RouteCode, N' · ', S.StopOrder, N'. ', S.StopName) AS StopDisplayName,
           S.Landmark, S.MorningTime, S.EveningTime, S.DistanceKm,
           (SELECT COUNT(1) FROM Transport.StudentTransport T WHERE T.Status = N'Active' AND (T.PickupStopId = S.StopId OR T.DropStopId = S.StopId)) AS Students,
           S.IsActive, S.ModifiedDateTime
    FROM Transport.Stop S INNER JOIN Transport.Route R ON R.RouteId = S.RouteId
    WHERE (@ActiveOnly = 0 OR S.IsActive = 1) AND (@RouteId IS NULL OR S.RouteId = @RouteId)
    ORDER BY R.RouteCode, S.StopOrder;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Transport.MergeStop', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.MergeStop AS SELECT 1'
GO
ALTER PROCEDURE [Transport].[MergeStop]
(
      @EditId INT = 0, @RouteId SMALLINT, @StopName NVARCHAR(100), @StopOrder TINYINT, @Landmark NVARCHAR(200) = NULL
    , @MorningTime TIME(0) = NULL, @EveningTime TIME(0) = NULL, @DistanceKm DECIMAL(6,1) = NULL, @IsActive BIT = 1
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @StopName = LTRIM(RTRIM(ISNULL(@StopName, N'')));
    IF NOT EXISTS (SELECT 1 FROM Transport.Route WHERE RouteId = @RouteId AND IsActive = 1) BEGIN SET @Result = N'Choose an active route.'; RETURN 1; END
    IF @StopName = N'' BEGIN SET @Result = N'Stop name is required.'; RETURN 1; END
    IF ISNULL(@StopOrder, 0) NOT BETWEEN 1 AND 99 BEGIN SET @Result = N'Stop order must be between 1 and 99.'; RETURN 1; END
    IF @DistanceKm IS NOT NULL AND (@DistanceKm < 0 OR @DistanceKm > 300) BEGIN SET @Result = N'Distance must be between 0 and 300 km.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM Transport.Stop WHERE RouteId = @RouteId AND StopName = @StopName AND StopId <> @EditId) BEGIN SET @Result = N'This stop is already on the route.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM Transport.Stop WHERE RouteId = @RouteId AND StopOrder = @StopOrder AND IsActive = 1 AND StopId <> @EditId) BEGIN SET @Result = N'Another stop has this order number on the route.'; RETURN 1; END
    IF @EditId <> 0
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM Transport.Stop WHERE StopId = @EditId) BEGIN SET @Result = N'Stop not found.'; RETURN 1; END
        IF EXISTS (SELECT 1 FROM Transport.StudentTransport WHERE Status = N'Active' AND (PickupStopId = @EditId OR DropStopId = @EditId))
           AND (ISNULL(@IsActive, 1) = 0 OR @RouteId <> (SELECT RouteId FROM Transport.Stop WHERE StopId = @EditId))
        BEGIN SET @Result = N'Students use this stop. Move them to another stop first.'; RETURN 1; END
        UPDATE Transport.Stop SET RouteId = @RouteId, StopName = @StopName, StopOrder = @StopOrder, Landmark = NULLIF(LTRIM(RTRIM(@Landmark)), N''),
               MorningTime = @MorningTime, EveningTime = @EveningTime, DistanceKm = @DistanceKm, IsActive = ISNULL(@IsActive, 1),
               ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE StopId = @EditId;
        SET @Result = N'Stop updated successfully.';
        RETURN 0;
    END
    INSERT INTO Transport.Stop (RouteId, StopName, StopOrder, Landmark, MorningTime, EveningTime, DistanceKm, IsActive, CreatedUserId, LoginId)
    VALUES (@RouteId, @StopName, @StopOrder, NULLIF(LTRIM(RTRIM(@Landmark)), N''), @MorningTime, @EveningTime, @DistanceKm, ISNULL(@IsActive, 1), @CreatedUserId, @LoginId);
    SET @Result = N'Stop saved successfully.';
    RETURN 0;
END
GO

/*----------------------------------------------------------------------------------------------- vehicles */
IF OBJECT_ID(N'Transport.FetchVehicle', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchVehicle AS SELECT 1'
GO
-- EXEC Transport.FetchVehicle @ActiveOnly = 0
ALTER PROCEDURE [Transport].[FetchVehicle] ( @ActiveOnly BIT = 1 )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT V.VehicleId, V.VehicleName, V.VehicleType, V.VehicleModel, V.ManufactureYear, V.RegistrationNo, V.ChassisNo, V.SeatingCapacity, V.GpsTrackingId,
           CONCAT(V.VehicleName, N' (', V.RegistrationNo, N', ', V.SeatingCapacity, N' seats)') AS VehicleDisplayName,
           (SELECT TOP 1 CONCAT(R.RouteCode, N' - ', R.RouteName) FROM Transport.Assignment A INNER JOIN Transport.Route R ON R.RouteId = A.RouteId WHERE A.VehicleId = V.VehicleId AND A.IsActive = 1) AS CurrentRoute,
           (SELECT COUNT(1) FROM Transport.StudentTransport T INNER JOIN Transport.Assignment A ON A.AssignmentId = T.AssignmentId WHERE A.VehicleId = V.VehicleId AND T.Status = N'Active') AS Students,
           V.IsActive, V.ModifiedDateTime
    FROM Transport.Vehicle V
    WHERE (@ActiveOnly = 0 OR V.IsActive = 1)
    ORDER BY V.VehicleName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Transport.MergeVehicle', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.MergeVehicle AS SELECT 1'
GO
ALTER PROCEDURE [Transport].[MergeVehicle]
(
      @EditId INT = 0, @VehicleName NVARCHAR(100), @VehicleType NVARCHAR(20) = N'Bus', @VehicleModel NVARCHAR(100) = NULL, @ManufactureYear SMALLINT = NULL
    , @RegistrationNo NVARCHAR(20), @ChassisNo NVARCHAR(30) = NULL, @SeatingCapacity TINYINT, @GpsTrackingId NVARCHAR(50) = NULL, @IsActive BIT = 1
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Seated INT;
    SET @VehicleName = LTRIM(RTRIM(ISNULL(@VehicleName, N'')));
    SET @RegistrationNo = UPPER(REPLACE(REPLACE(LTRIM(RTRIM(ISNULL(@RegistrationNo, N''))), N' ', N''), N'-', N''));
    SET @ChassisNo = NULLIF(UPPER(LTRIM(RTRIM(@ChassisNo))), N'');
    SET @GpsTrackingId = NULLIF(LTRIM(RTRIM(@GpsTrackingId)), N'');
    IF @VehicleName = N'' BEGIN SET @Result = N'Vehicle name is required.'; RETURN 1; END
    IF ISNULL(@VehicleType, N'') NOT IN (N'Bus', N'Mini Bus', N'Van', N'Car') BEGIN SET @Result = N'Vehicle type must be Bus, Mini Bus, Van or Car.'; RETURN 1; END
    IF LEN(@RegistrationNo) < 6 OR @RegistrationNo LIKE N'%[^A-Z0-9]%' BEGIN SET @Result = N'Registration number: letters and digits, e.g. TN37AB1234.'; RETURN 1; END
    IF @ChassisNo IS NOT NULL AND (LEN(@ChassisNo) < 6 OR @ChassisNo LIKE N'%[^A-Z0-9]%') BEGIN SET @Result = N'Chassis number: at least 6 letters and digits.'; RETURN 1; END
    IF ISNULL(@SeatingCapacity, 0) NOT BETWEEN 1 AND 90 BEGIN SET @Result = N'Seating capacity must be between 1 and 90.'; RETURN 1; END
    IF @ManufactureYear IS NOT NULL AND (@ManufactureYear < 1980 OR @ManufactureYear > YEAR(GETDATE()) + 1) BEGIN SET @Result = CONCAT(N'Year of manufacture must be between 1980 and ', YEAR(GETDATE()) + 1, N'.'); RETURN 1; END
    IF EXISTS (SELECT 1 FROM Transport.Vehicle WHERE RegistrationNo = @RegistrationNo AND VehicleId <> @EditId) BEGIN SET @Result = N'A vehicle with this registration number already exists.'; RETURN 1; END
    IF @ChassisNo IS NOT NULL AND EXISTS (SELECT 1 FROM Transport.Vehicle WHERE ChassisNo = @ChassisNo AND VehicleId <> @EditId) BEGIN SET @Result = N'A vehicle with this chassis number already exists.'; RETURN 1; END
    IF @EditId <> 0
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM Transport.Vehicle WHERE VehicleId = @EditId) BEGIN SET @Result = N'Vehicle not found.'; RETURN 1; END
        SELECT @Seated = MAX(N) FROM (SELECT COUNT(1) AS N FROM Transport.StudentTransport T INNER JOIN Transport.Assignment A ON A.AssignmentId = T.AssignmentId
                                       WHERE A.VehicleId = @EditId AND T.Status = N'Active' GROUP BY A.AssignmentId) X;
        IF ISNULL(@Seated, 0) > @SeatingCapacity BEGIN SET @Result = CONCAT(@Seated, N' students travel in this vehicle; the seats cannot be fewer.'); RETURN 1; END
        IF ISNULL(@IsActive, 1) = 0 AND EXISTS (SELECT 1 FROM Transport.Assignment WHERE VehicleId = @EditId AND IsActive = 1)
        BEGIN SET @Result = N'This vehicle runs on a route. End that vehicle assignment first.'; RETURN 1; END
        UPDATE Transport.Vehicle SET VehicleName = @VehicleName, VehicleType = @VehicleType, VehicleModel = NULLIF(LTRIM(RTRIM(@VehicleModel)), N''), ManufactureYear = @ManufactureYear,
               RegistrationNo = @RegistrationNo, ChassisNo = @ChassisNo, SeatingCapacity = @SeatingCapacity, GpsTrackingId = @GpsTrackingId, IsActive = ISNULL(@IsActive, 1),
               ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE VehicleId = @EditId;
        SET @Result = N'Vehicle updated successfully.';
        RETURN 0;
    END
    INSERT INTO Transport.Vehicle (VehicleName, VehicleType, VehicleModel, ManufactureYear, RegistrationNo, ChassisNo, SeatingCapacity, GpsTrackingId, IsActive, CreatedUserId, LoginId)
    VALUES (@VehicleName, @VehicleType, NULLIF(LTRIM(RTRIM(@VehicleModel)), N''), @ManufactureYear, @RegistrationNo, @ChassisNo, @SeatingCapacity, @GpsTrackingId, ISNULL(@IsActive, 1), @CreatedUserId, @LoginId);
    SET @Result = N'Vehicle saved successfully.';
    RETURN 0;
END
GO

/*------------------------------------------------------------------------------------------------ drivers */
IF OBJECT_ID(N'Transport.FetchDriver', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchDriver AS SELECT 1'
GO
-- EXEC Transport.FetchDriver @ActiveOnly = 0
ALTER PROCEDURE [Transport].[FetchDriver] ( @ActiveOnly BIT = 1 )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Today DATE = CAST(GETDATE() AS DATE);
    SELECT D.DriverId, D.StaffId, S.StaffCode AS EmployeeId, LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N'')))) AS DriverName,
           CONCAT(LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N'')))), N' (', D.LicenseType, N')') AS DriverDisplayName,
           D.LicenseNo, D.LicenseType, D.LicenseExpiry, DATEDIFF(DAY, @Today, D.LicenseExpiry) AS LicenseDaysLeft,
           CASE WHEN D.LicenseExpiry < @Today THEN N'Expired' WHEN D.LicenseExpiry < DATEADD(DAY, 30, @Today) THEN N'Expiring soon' ELSE N'Valid' END AS LicenseStatus,
           D.BadgeNo, COALESCE(D.ContactNumber, S.MobileNo) AS ContactNumber, COALESCE(D.Address, S.Address) AS Address, D.ExperienceYears, S.PhotoPath,
           (SELECT TOP 1 CONCAT(R.RouteCode, N' - ', R.RouteName) FROM Transport.Assignment A INNER JOIN Transport.Route R ON R.RouteId = A.RouteId WHERE A.DriverId = D.DriverId AND A.IsActive = 1) AS CurrentRoute,
           D.IsActive, D.ModifiedDateTime
    FROM Transport.Driver D INNER JOIN Staff.BasicInfo S ON S.StaffId = D.StaffId
    WHERE (@ActiveOnly = 0 OR D.IsActive = 1)
    ORDER BY DriverName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Transport.MergeDriver', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.MergeDriver AS SELECT 1'
GO
ALTER PROCEDURE [Transport].[MergeDriver]
(
      @EditId INT = 0, @StaffId INT, @LicenseNo NVARCHAR(30), @LicenseType NVARCHAR(20) = N'Transport', @LicenseExpiry DATE, @BadgeNo NVARCHAR(30) = NULL
    , @ContactNumber VARCHAR(15) = NULL, @Address NVARCHAR(500) = NULL, @ExperienceYears DECIMAL(4,1) = NULL, @IsActive BIT = 1
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @LicenseNo = UPPER(REPLACE(REPLACE(LTRIM(RTRIM(ISNULL(@LicenseNo, N''))), N' ', N''), N'-', N''));
    SET @ContactNumber = NULLIF(REPLACE(REPLACE(LTRIM(RTRIM(@ContactNumber)), ' ', ''), '-', ''), '');
    IF NOT EXISTS (SELECT 1 FROM Staff.BasicInfo WHERE StaffId = @StaffId AND IsActive = 1) BEGIN SET @Result = N'Choose an active staff member (Staff Details).'; RETURN 1; END
    IF LEN(@LicenseNo) < 8 OR @LicenseNo LIKE N'%[^A-Z0-9]%' BEGIN SET @Result = N'License number: at least 8 letters and digits, e.g. TN3720190012345.'; RETURN 1; END
    IF ISNULL(@LicenseType, N'') NOT IN (N'LMV', N'Transport', N'HMV') BEGIN SET @Result = N'License type must be LMV, Transport or HMV.'; RETURN 1; END
    IF @LicenseExpiry IS NULL BEGIN SET @Result = N'Enter the license expiry date.'; RETURN 1; END
    IF @ContactNumber IS NOT NULL AND (@ContactNumber LIKE '%[^0-9+]%' OR LEN(@ContactNumber) NOT BETWEEN 10 AND 15) BEGIN SET @Result = N'Contact number: 10 to 15 digits.'; RETURN 1; END
    IF @ExperienceYears IS NOT NULL AND (@ExperienceYears < 0 OR @ExperienceYears > 50) BEGIN SET @Result = N'Experience must be between 0 and 50 years.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM Transport.Driver WHERE StaffId = @StaffId AND DriverId <> @EditId) BEGIN SET @Result = N'This staff member is already a driver. Edit that record.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM Transport.Driver WHERE LicenseNo = @LicenseNo AND DriverId <> @EditId) BEGIN SET @Result = N'Another driver has this license number.'; RETURN 1; END
    IF @EditId <> 0
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM Transport.Driver WHERE DriverId = @EditId) BEGIN SET @Result = N'Driver not found.'; RETURN 1; END
        IF EXISTS (SELECT 1 FROM Transport.Assignment WHERE DriverId = @EditId AND IsActive = 1) AND (ISNULL(@IsActive, 1) = 0 OR @LicenseExpiry < CAST(GETDATE() AS DATE))
        BEGIN SET @Result = N'This driver is on a route: the license must be valid and the driver active. Change the vehicle assignment first.'; RETURN 1; END
        UPDATE Transport.Driver SET StaffId = @StaffId, LicenseNo = @LicenseNo, LicenseType = @LicenseType, LicenseExpiry = @LicenseExpiry, BadgeNo = NULLIF(LTRIM(RTRIM(@BadgeNo)), N''),
               ContactNumber = @ContactNumber, Address = NULLIF(LTRIM(RTRIM(@Address)), N''), ExperienceYears = @ExperienceYears, IsActive = ISNULL(@IsActive, 1),
               ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE DriverId = @EditId;
        SET @Result = N'Driver updated successfully.';
        RETURN 0;
    END
    INSERT INTO Transport.Driver (StaffId, LicenseNo, LicenseType, LicenseExpiry, BadgeNo, ContactNumber, Address, ExperienceYears, IsActive, CreatedUserId, LoginId)
    VALUES (@StaffId, @LicenseNo, @LicenseType, @LicenseExpiry, NULLIF(LTRIM(RTRIM(@BadgeNo)), N''), @ContactNumber, NULLIF(LTRIM(RTRIM(@Address)), N''), @ExperienceYears, ISNULL(@IsActive, 1), @CreatedUserId, @LoginId);
    SET @Result = CASE WHEN @LicenseExpiry < CAST(GETDATE() AS DATE) THEN N'Driver saved. Note: the license has expired, so this driver cannot be put on a route.' ELSE N'Driver saved successfully.' END;
    RETURN 0;
END
GO

/*------------------------------------------------------------------------------------- vehicle assignment */
IF OBJECT_ID(N'Transport.FetchAssignment', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchAssignment AS SELECT 1'
GO
-- Vehicle + driver + route with times, seats used and stops: the route schedule.
-- EXEC Transport.FetchAssignment @ActiveOnly = 0
ALTER PROCEDURE [Transport].[FetchAssignment] ( @ActiveOnly BIT = 1, @RouteId SMALLINT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT A.AssignmentId, A.RouteId, R.RouteName, R.RouteCode, R.DistanceKm, A.VehicleId, V.VehicleName, V.VehicleType, V.RegistrationNo, V.SeatingCapacity, V.GpsTrackingId,
           A.DriverId, LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N'')))) AS DriverName, COALESCE(D.ContactNumber, S.MobileNo) AS DriverContact,
           D.LicenseNo, D.LicenseExpiry, A.RouteType, A.MorningDeparture, A.MorningArrival, A.EveningDeparture, A.EveningArrival, A.EffectiveFrom, A.Remarks,
           CONCAT(R.RouteCode, N' · ', V.VehicleName, N' (', V.RegistrationNo, N') · ', A.RouteType) AS AssignmentDisplayName,
           (SELECT COUNT(1) FROM Transport.Stop X WHERE X.RouteId = A.RouteId AND X.IsActive = 1) AS Stops,
           (SELECT COUNT(1) FROM Transport.StudentTransport T WHERE T.AssignmentId = A.AssignmentId AND T.Status = N'Active') AS SeatsUsed,
           A.IsActive, A.ModifiedDateTime
    FROM Transport.Assignment A
    INNER JOIN Transport.Route R ON R.RouteId = A.RouteId
    INNER JOIN Transport.Vehicle V ON V.VehicleId = A.VehicleId
    INNER JOIN Transport.Driver D ON D.DriverId = A.DriverId
    INNER JOIN Staff.BasicInfo S ON S.StaffId = D.StaffId
    WHERE (@ActiveOnly = 0 OR A.IsActive = 1) AND (@RouteId IS NULL OR A.RouteId = @RouteId)
    ORDER BY R.RouteCode, A.MorningDeparture, A.EveningDeparture;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Transport.MergeAssignment', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.MergeAssignment AS SELECT 1'
GO
-- One vehicle with one driver on one route, for the morning, the evening or both. A vehicle or driver cannot be on two active
-- assignments that share a session (morning / evening). The driver's license must be valid.
ALTER PROCEDURE [Transport].[MergeAssignment]
(
      @EditId INT = 0, @VehicleId SMALLINT, @DriverId INT, @RouteId SMALLINT, @RouteType NVARCHAR(10)
    , @MorningDeparture TIME(0) = NULL, @MorningArrival TIME(0) = NULL, @EveningDeparture TIME(0) = NULL, @EveningArrival TIME(0) = NULL
    , @EffectiveFrom DATE = NULL, @Remarks NVARCHAR(300) = NULL, @IsActive BIT = 1
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @M BIT, @E BIT, @Seated INT, @Seats TINYINT, @Clash NVARCHAR(200);
    SET @EffectiveFrom = ISNULL(@EffectiveFrom, CAST(GETDATE() AS DATE));
    IF ISNULL(@RouteType, N'') NOT IN (N'Morning', N'Evening', N'Both') BEGIN SET @Result = N'Route type must be Morning, Evening or Both.'; RETURN 1; END
    SET @M = CASE WHEN @RouteType IN (N'Morning', N'Both') THEN 1 ELSE 0 END; SET @E = CASE WHEN @RouteType IN (N'Evening', N'Both') THEN 1 ELSE 0 END;
    IF @M = 0 BEGIN SET @MorningDeparture = NULL; SET @MorningArrival = NULL; END
    IF @E = 0 BEGIN SET @EveningDeparture = NULL; SET @EveningArrival = NULL; END
    IF @M = 1 AND (@MorningDeparture IS NULL OR @MorningArrival IS NULL) BEGIN SET @Result = N'Enter the morning departure and arrival times.'; RETURN 1; END
    IF @E = 1 AND (@EveningDeparture IS NULL OR @EveningArrival IS NULL) BEGIN SET @Result = N'Enter the evening departure and arrival times.'; RETURN 1; END
    IF @M = 1 AND @MorningArrival <= @MorningDeparture BEGIN SET @Result = N'Morning arrival must be after the morning departure.'; RETURN 1; END
    IF @E = 1 AND @EveningArrival <= @EveningDeparture BEGIN SET @Result = N'Evening arrival must be after the evening departure.'; RETURN 1; END
    IF NOT EXISTS (SELECT 1 FROM Transport.Route WHERE RouteId = @RouteId AND IsActive = 1) BEGIN SET @Result = N'Choose an active route.'; RETURN 1; END
    SELECT @Seats = SeatingCapacity FROM Transport.Vehicle WHERE VehicleId = @VehicleId AND IsActive = 1;
    IF @Seats IS NULL BEGIN SET @Result = N'Choose an active vehicle.'; RETURN 1; END
    IF NOT EXISTS (SELECT 1 FROM Transport.Driver WHERE DriverId = @DriverId AND IsActive = 1) BEGIN SET @Result = N'Choose an active driver.'; RETURN 1; END
    IF ISNULL(@IsActive, 1) = 1 AND EXISTS (SELECT 1 FROM Transport.Driver WHERE DriverId = @DriverId AND LicenseExpiry < @EffectiveFrom)
    BEGIN SET @Result = N'The driver''s license has expired. Renew it in Drivers first.'; RETURN 1; END

    BEGIN TRAN;
    IF ISNULL(@IsActive, 1) = 1
    BEGIN
        SELECT TOP 1 @Clash = CONCAT(V.VehicleName, N' already runs ', R.RouteCode, N' (', A.RouteType, N').') FROM Transport.Assignment A WITH (UPDLOCK, HOLDLOCK)
        INNER JOIN Transport.Vehicle V ON V.VehicleId = A.VehicleId INNER JOIN Transport.Route R ON R.RouteId = A.RouteId
        WHERE A.IsActive = 1 AND A.AssignmentId <> @EditId AND A.VehicleId = @VehicleId
          AND ((@M = 1 AND A.RouteType IN (N'Morning', N'Both')) OR (@E = 1 AND A.RouteType IN (N'Evening', N'Both')));
        IF @Clash IS NOT NULL BEGIN ROLLBACK; SET @Result = @Clash; RETURN 1; END
        SELECT TOP 1 @Clash = CONCAT(N'This driver already drives on ', R.RouteCode, N' (', A.RouteType, N').') FROM Transport.Assignment A WITH (UPDLOCK, HOLDLOCK)
        INNER JOIN Transport.Route R ON R.RouteId = A.RouteId
        WHERE A.IsActive = 1 AND A.AssignmentId <> @EditId AND A.DriverId = @DriverId
          AND ((@M = 1 AND A.RouteType IN (N'Morning', N'Both')) OR (@E = 1 AND A.RouteType IN (N'Evening', N'Both')));
        IF @Clash IS NOT NULL BEGIN ROLLBACK; SET @Result = @Clash; RETURN 1; END
    END
    IF @EditId <> 0
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM Transport.Assignment WHERE AssignmentId = @EditId) BEGIN ROLLBACK; SET @Result = N'Vehicle assignment not found.'; RETURN 1; END
        SELECT @Seated = COUNT(1) FROM Transport.StudentTransport WHERE AssignmentId = @EditId AND Status = N'Active';
        IF @Seated > 0 AND (ISNULL(@IsActive, 1) = 0 OR @RouteId <> (SELECT RouteId FROM Transport.Assignment WHERE AssignmentId = @EditId))
        BEGIN ROLLBACK; SET @Result = CONCAT(@Seated, N' students travel on this assignment. Move them first (Student Transport).'); RETURN 1; END
        IF @Seated > @Seats BEGIN ROLLBACK; SET @Result = CONCAT(N'The chosen vehicle has ', @Seats, N' seats but ', @Seated, N' students are assigned.'); RETURN 1; END
        UPDATE Transport.Assignment SET VehicleId = @VehicleId, DriverId = @DriverId, RouteId = @RouteId, RouteType = @RouteType,
               MorningDeparture = @MorningDeparture, MorningArrival = @MorningArrival, EveningDeparture = @EveningDeparture, EveningArrival = @EveningArrival,
               EffectiveFrom = @EffectiveFrom, Remarks = NULLIF(LTRIM(RTRIM(@Remarks)), N''), IsActive = ISNULL(@IsActive, 1),
               ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE AssignmentId = @EditId;
        COMMIT; SET @Result = N'Vehicle assignment updated successfully.'; RETURN 0;
    END
    INSERT INTO Transport.Assignment (VehicleId, DriverId, RouteId, RouteType, MorningDeparture, MorningArrival, EveningDeparture, EveningArrival, EffectiveFrom, Remarks, IsActive, CreatedUserId, LoginId)
    VALUES (@VehicleId, @DriverId, @RouteId, @RouteType, @MorningDeparture, @MorningArrival, @EveningDeparture, @EveningArrival, @EffectiveFrom, NULLIF(LTRIM(RTRIM(@Remarks)), N''), ISNULL(@IsActive, 1), @CreatedUserId, @LoginId);
    COMMIT;
    SET @Result = N'Vehicle assigned to the route.';
    RETURN 0;
END
GO

/*-------------------------------------------------------------------------------------- student assignment */
IF OBJECT_ID(N'Transport.FetchStudentTransport', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchStudentTransport AS SELECT 1'
GO
-- EXEC Transport.FetchStudentTransport @Status = N'Active'
ALTER PROCEDURE [Transport].[FetchStudentTransport] ( @Status NVARCHAR(10) = NULL, @AssignmentId INT = NULL, @RouteId SMALLINT = NULL, @StudentId INT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT T.StudentTransportId, T.StudentId, LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.MiddleName + N' ', N''), ISNULL(S.LastName, N'')))) AS StudentName,
           S.AdmissionNo, S.Gender, S.PhotoPath, S.StudentType, CONCAT(CM.ClassName, N' - ', SM.SectionName) AS ClassSectionName, E.RollNo,
           T.AssignmentId, A.RouteId, R.RouteCode, R.RouteName, V.VehicleName, V.RegistrationNo, A.RouteType,
           T.PickupStopId, P.StopName AS PickupStop, P.MorningTime AS PickupTime, T.DropStopId, DS.StopName AS DropStop, DS.EveningTime AS DropTime,
           T.FromDate, T.ToDate, T.Status, T.Remarks
    FROM Transport.StudentTransport T
    INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = T.StudentId
    INNER JOIN Transport.Assignment A ON A.AssignmentId = T.AssignmentId
    INNER JOIN Transport.Route R ON R.RouteId = A.RouteId
    INNER JOIN Transport.Vehicle V ON V.VehicleId = A.VehicleId
    LEFT JOIN Transport.Stop P ON P.StopId = T.PickupStopId
    LEFT JOIN Transport.Stop DS ON DS.StopId = T.DropStopId
    LEFT JOIN SchoolAcad.StudentClassEnrollment E ON E.StudentId = S.StudentId AND E.IsCurrent = 1
    LEFT JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = E.ClassSectionAllotmentId
    LEFT JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = CSA.ClassId
    LEFT JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CSA.SectionId
    WHERE (@Status IS NULL OR T.Status = @Status) AND (@AssignmentId IS NULL OR T.AssignmentId = @AssignmentId)
      AND (@RouteId IS NULL OR A.RouteId = @RouteId) AND (@StudentId IS NULL OR T.StudentId = @StudentId)
    ORDER BY R.RouteCode, P.StopOrder, StudentName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Transport.FetchTransportCandidates', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchTransportCandidates AS SELECT 1'
GO
-- Active students without a transport assignment (day scholars first), by name or admission number.
ALTER PROCEDURE [Transport].[FetchTransportCandidates] ( @Search NVARCHAR(100) = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SET @Search = NULLIF(LTRIM(RTRIM(@Search)), N'');
    SELECT TOP 100 S.StudentId, LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.MiddleName + N' ', N''), ISNULL(S.LastName, N'')))) AS StudentName, S.AdmissionNo, S.Gender,
           S.PhotoPath, S.StudentType, CONCAT(CM.ClassName, N' - ', SM.SectionName) AS ClassSectionName, E.RollNo
    FROM SchoolAcad.StudAdmnInfo S
    LEFT JOIN SchoolAcad.StudentClassEnrollment E ON E.StudentId = S.StudentId AND E.IsCurrent = 1
    LEFT JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = E.ClassSectionAllotmentId
    LEFT JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = CSA.ClassId
    LEFT JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CSA.SectionId
    WHERE S.IsActive = 1 AND S.StudentStatus = N'Active'
      AND NOT EXISTS (SELECT 1 FROM Transport.StudentTransport T WHERE T.StudentId = S.StudentId AND T.Status = N'Active')
      AND (@Search IS NULL OR CONCAT(S.FirstName, N' ', S.LastName) LIKE N'%' + @Search + N'%' OR S.AdmissionNo LIKE N'%' + @Search + N'%')
    ORDER BY CASE WHEN S.StudentType = N'Day Scholar' THEN 0 ELSE 1 END, CM.DisplayOrder, SM.SectionName, E.RollNo;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Transport.MergeStudentTransport', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.MergeStudentTransport AS SELECT 1'
GO
-- Assigns students (JSON list of ids) to a vehicle on a route with a pickup and / or drop stop. All or nothing: refused when
-- a student already has transport, or the seats would run out. Pickup needs a morning run, drop an evening run.
ALTER PROCEDURE [Transport].[MergeStudentTransport]
(
      @AssignmentId INT, @PickupStopId INT = NULL, @DropStopId INT = NULL, @FromDate DATE = NULL, @StudentIdsJson NVARCHAR(MAX)
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @RouteId SMALLINT, @Type NVARCHAR(10), @Seats TINYINT, @Used INT, @N INT, @Name NVARCHAR(200);
    DECLARE @Ids TABLE (StudentId INT PRIMARY KEY);
    SET @FromDate = ISNULL(@FromDate, CAST(GETDATE() AS DATE));
    IF ISJSON(ISNULL(@StudentIdsJson, N'')) <> 1 BEGIN SET @Result = N'Choose the students.'; RETURN 1; END
    INSERT INTO @Ids SELECT DISTINCT CAST(value AS INT) FROM OPENJSON(@StudentIdsJson) WHERE TRY_CAST(value AS INT) IS NOT NULL;
    SET @N = (SELECT COUNT(1) FROM @Ids);
    IF @N = 0 BEGIN SET @Result = N'Choose at least one student.'; RETURN 1; END
    SELECT @RouteId = A.RouteId, @Type = A.RouteType, @Seats = V.SeatingCapacity FROM Transport.Assignment A INNER JOIN Transport.Vehicle V ON V.VehicleId = A.VehicleId
    WHERE A.AssignmentId = @AssignmentId AND A.IsActive = 1;
    IF @RouteId IS NULL BEGIN SET @Result = N'Choose an active vehicle on the route.'; RETURN 1; END
    IF @PickupStopId IS NULL AND @DropStopId IS NULL BEGIN SET @Result = N'Choose the pickup point, the drop-off point, or both.'; RETURN 1; END
    IF @PickupStopId IS NOT NULL AND @Type = N'Evening' BEGIN SET @Result = N'This vehicle runs only in the evening: choose only a drop-off point.'; RETURN 1; END
    IF @DropStopId IS NOT NULL AND @Type = N'Morning' BEGIN SET @Result = N'This vehicle runs only in the morning: choose only a pickup point.'; RETURN 1; END
    IF @PickupStopId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM Transport.Stop WHERE StopId = @PickupStopId AND RouteId = @RouteId AND IsActive = 1)
    BEGIN SET @Result = N'The pickup point is not on this route.'; RETURN 1; END
    IF @DropStopId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM Transport.Stop WHERE StopId = @DropStopId AND RouteId = @RouteId AND IsActive = 1)
    BEGIN SET @Result = N'The drop-off point is not on this route.'; RETURN 1; END
    SELECT TOP 1 @Name = LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N'')))) FROM @Ids I LEFT JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = I.StudentId
    WHERE S.StudentId IS NULL OR S.IsActive = 0 OR S.StudentStatus <> N'Active';
    IF @@ROWCOUNT > 0 BEGIN SET @Result = CONCAT(ISNULL(@Name, N'A student'), N' is not an active student.'); RETURN 1; END

    BEGIN TRAN;
    SELECT TOP 1 @Name = LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N''))))
    FROM Transport.StudentTransport T WITH (UPDLOCK, HOLDLOCK) INNER JOIN @Ids I ON I.StudentId = T.StudentId INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = T.StudentId
    WHERE T.Status = N'Active';
    IF @@ROWCOUNT > 0 BEGIN ROLLBACK; SET @Result = CONCAT(@Name, N' already has transport. End or change that first.'); RETURN 1; END
    SELECT @Used = COUNT(1) FROM Transport.StudentTransport WITH (UPDLOCK, HOLDLOCK) WHERE AssignmentId = @AssignmentId AND Status = N'Active';
    IF @Used + @N > @Seats BEGIN ROLLBACK; SET @Result = CONCAT(N'Only ', @Seats - @Used, N' seat(s) left in this vehicle (', @Seats, N' seats, ', @Used, N' taken).'); RETURN 1; END
    INSERT INTO Transport.StudentTransport (StudentId, AssignmentId, PickupStopId, DropStopId, FromDate, CreatedUserId, LoginId)
    SELECT StudentId, @AssignmentId, @PickupStopId, @DropStopId, @FromDate, @CreatedUserId, @LoginId FROM @Ids;
    COMMIT;
    SET @Result = CONCAT(@N, N' student(s) assigned. ', @Seats - @Used - @N, N' seat(s) left.');
    RETURN 0;
END
GO

IF OBJECT_ID(N'Transport.MergeStudentTransportEnd', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.MergeStudentTransportEnd AS SELECT 1'
GO
-- The student stops using school transport (kept in the history).
ALTER PROCEDURE [Transport].[MergeStudentTransportEnd] ( @StudentTransportId INT, @ToDate DATE = NULL, @Remarks NVARCHAR(300) = NULL, @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @From DATE, @Status NVARCHAR(10);
    SET @ToDate = ISNULL(@ToDate, CAST(GETDATE() AS DATE));
    SELECT @From = FromDate, @Status = Status FROM Transport.StudentTransport WHERE StudentTransportId = @StudentTransportId;
    IF @Status IS NULL BEGIN SET @Result = N'Record not found.'; RETURN 1; END
    IF @Status <> N'Active' BEGIN SET @Result = N'This transport is already ended.'; RETURN 1; END
    IF @ToDate < @From BEGIN SET @Result = N'The end date cannot be before the start date.'; RETURN 1; END
    UPDATE Transport.StudentTransport SET Status = N'Ended', ToDate = @ToDate, Remarks = COALESCE(NULLIF(LTRIM(RTRIM(@Remarks)), N''), Remarks),
           ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
    WHERE StudentTransportId = @StudentTransportId AND Status = N'Active';
    SET @Result = N'Transport ended for the student; the history is kept.';
    RETURN 0;
END
GO

/*-------------------------------------------------------------------------------------------- dashboard */
IF OBJECT_ID(N'Transport.FetchDashboard', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchDashboard AS SELECT 1'
GO
ALTER PROCEDURE [Transport].[FetchDashboard]
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Today DATE = CAST(GETDATE() AS DATE);
    SELECT
        (SELECT COUNT(1) FROM Transport.Route WHERE IsActive = 1) AS Routes,
        (SELECT COUNT(1) FROM Transport.Stop S INNER JOIN Transport.Route R ON R.RouteId = S.RouteId WHERE S.IsActive = 1 AND R.IsActive = 1) AS Stops,
        (SELECT COUNT(1) FROM Transport.Vehicle WHERE IsActive = 1) AS Vehicles,
        (SELECT COUNT(1) FROM Transport.Driver WHERE IsActive = 1) AS Drivers,
        (SELECT COUNT(DISTINCT StudentId) FROM Transport.StudentTransport WHERE Status = N'Active') AS StudentsUsing,
        (SELECT ISNULL(SUM(V.SeatingCapacity), 0) FROM Transport.Assignment A INNER JOIN Transport.Vehicle V ON V.VehicleId = A.VehicleId WHERE A.IsActive = 1) AS SeatsOnRoutes,
        (SELECT COUNT(1) FROM Transport.Vehicle V WHERE V.IsActive = 1 AND NOT EXISTS (SELECT 1 FROM Transport.Assignment A WHERE A.VehicleId = V.VehicleId AND A.IsActive = 1)) AS IdleVehicles,
        (SELECT COUNT(1) FROM Transport.Driver WHERE IsActive = 1 AND LicenseExpiry < DATEADD(DAY, 30, @Today)) AS LicensesExpiring,
        (SELECT ISNULL(SUM(DistanceKm), 0) FROM Transport.Route WHERE IsActive = 1) AS TotalKm,
        (SELECT COUNT(1) FROM SchoolAcad.StudAdmnInfo S WHERE S.StudentStatus = N'Active' AND S.StudentType = N'Day Scholar'
            AND NOT EXISTS (SELECT 1 FROM Transport.StudentTransport T WHERE T.StudentId = S.StudentId AND T.Status = N'Active')) AS DayScholarsWithout;
    SET NOCOUNT OFF;
END
GO
