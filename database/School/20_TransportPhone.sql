/*=========================================================================================================
  Transport Management, phase 4 (option B): GPS from the driver's phone. A driver signs in (role "Driver", only the
  My Trip screen), presses Start trip for one of today's runs, and the phone sends its position every few seconds until
  End trip. Positions go into the same Transport.GpsPoint / GpsLast tables as GPS devices, with Source = 'Phone'.
  Today's runs of a driver = their own runs in sessions they are not on leave, plus the runs they cover as the substitute.
  A trip can be started from 60 minutes before the departure to 60 minutes after the arrival; it ends automatically
  90 minutes after the arrival (or after 4 hours). One open trip per driver and per vehicle.
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

/*---------------------------------------------------------------------------------------------------- tables */
IF OBJECT_ID(N'[Transport].[GpsTrip]', N'U') IS NULL
    CREATE TABLE [Transport].[GpsTrip]
    (
        TripId              INT             NOT NULL   IDENTITY(1,1),
        DriverId            INT             NOT NULL,
        VehicleId           SMALLINT        NOT NULL,
        AssignmentId        INT             NOT NULL,
        Session             NVARCHAR(10)    NOT NULL,      -- Morning / Evening
        TripDate            DATE            NOT NULL,
        CoveringForDriverId INT             NULL,          -- set when the driver drives as a substitute
        StartedAt           DATETIME        NOT NULL   DEFAULT GETDATE(),
        EndedAt             DATETIME        NULL,
        EndReason           NVARCHAR(20)    NULL,          -- Driver / Auto / Admin
        LastPingAt          DATETIME        NULL,
        Points              INT             NOT NULL   DEFAULT 0,
        CreatedUserId       SMALLINT        NOT NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__TransportGpsTrip                PRIMARY KEY (TripId),
        CONSTRAINT  CK__TransportGpsTrip__Session       CHECK (Session IN (N'Morning', N'Evening')),
        CONSTRAINT  FK__TransportGpsTrip__Driver        FOREIGN KEY (DriverId) REFERENCES Transport.Driver(DriverId),
        CONSTRAINT  FK__TransportGpsTrip__Vehicle       FOREIGN KEY (VehicleId) REFERENCES Transport.Vehicle(VehicleId),
        CONSTRAINT  FK__TransportGpsTrip__Assignment    FOREIGN KEY (AssignmentId) REFERENCES Transport.Assignment(AssignmentId)
    )
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX__TransportGpsTrip__OpenDriver')
    CREATE UNIQUE INDEX UX__TransportGpsTrip__OpenDriver ON Transport.GpsTrip (DriverId) WHERE EndedAt IS NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX__TransportGpsTrip__OpenVehicle')
    CREATE UNIQUE INDEX UX__TransportGpsTrip__OpenVehicle ON Transport.GpsTrip (VehicleId) WHERE EndedAt IS NULL;
GO

/*-------------------------------------------------------------------------------------------- today's runs */
IF OBJECT_ID(N'Transport.MyRuns', N'IF') IS NULL EXEC sp_executesql N'CREATE FUNCTION Transport.MyRuns (@DriverId INT, @OnDate DATE) RETURNS TABLE AS RETURN SELECT 1 AS X'
GO
-- The runs a driver drives on a date: own runs in sessions without approved leave, and the runs covered as the substitute.
ALTER FUNCTION [Transport].[MyRuns] (@DriverId INT, @OnDate DATE) RETURNS TABLE
AS RETURN
    SELECT A.AssignmentId, S.Session, CAST(NULL AS INT) AS CoveringForDriverId
    FROM Transport.Assignment A CROSS APPLY (VALUES (1, N'Morning'), (2, N'Evening')) S(B, Session)
    WHERE A.DriverId = @DriverId AND A.IsActive = 1
      AND ((CASE WHEN A.RouteType IN (N'Morning', N'Both') THEN 1 ELSE 0 END) | (CASE WHEN A.RouteType IN (N'Evening', N'Both') THEN 2 ELSE 0 END)) & S.B > 0
      AND Transport.AwayBits(@DriverId, @OnDate, @OnDate, 0) & S.B = 0
    UNION ALL
    SELECT A.AssignmentId, S.Session, L.DriverId
    FROM Transport.DriverLeave L
    INNER JOIN Transport.Assignment A ON A.DriverId = L.DriverId AND A.IsActive = 1
    CROSS APPLY (VALUES (1, N'Morning'), (2, N'Evening')) S(B, Session)
    WHERE L.SubstituteDriverId = @DriverId AND L.Status = N'Approved' AND @OnDate BETWEEN L.FromDate AND L.ToDate
      AND ((CASE WHEN A.RouteType IN (N'Morning', N'Both') THEN 1 ELSE 0 END) | (CASE WHEN A.RouteType IN (N'Evening', N'Both') THEN 2 ELSE 0 END)) & S.B > 0
      AND Transport.LeaveBits(L.Session) & S.B > 0;
GO

IF OBJECT_ID(N'Transport.CloseStaleTrips', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.CloseStaleTrips AS SELECT 1'
GO
-- Ends trips left open: 90 minutes after the run's arrival, or 4 hours after the start.
ALTER PROCEDURE [Transport].[CloseStaleTrips]
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE T SET EndedAt = GETDATE(), EndReason = N'Auto'
    FROM Transport.GpsTrip T INNER JOIN Transport.Assignment A ON A.AssignmentId = T.AssignmentId
    WHERE T.EndedAt IS NULL
      AND (T.StartedAt < DATEADD(HOUR, -4, GETDATE())
           OR GETDATE() > DATEADD(MINUTE, 90, CAST(T.TripDate AS DATETIME) + CAST(CASE WHEN T.Session = N'Morning' THEN A.MorningArrival ELSE A.EveningArrival END AS DATETIME)));
END
GO

IF OBJECT_ID(N'Transport.FetchMyTrip', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchMyTrip AS SELECT 1'
GO
-- For the My Trip screen of a signed-in driver (by staff): the driver, today's runs (with the time a trip can start and
-- today's trips), and the open trip. One row per run; the driver columns repeat. No rows = the login is not a driver.
ALTER PROCEDURE [Transport].[FetchMyTrip] ( @StaffId INT )
AS
BEGIN
    SET NOCOUNT ON;
    EXEC Transport.CloseStaleTrips;
    DECLARE @Today DATE = CAST(GETDATE() AS DATE), @DriverId INT;
    SELECT @DriverId = DriverId FROM Transport.Driver WHERE StaffId = @StaffId AND IsActive = 1;
    SELECT D.DriverId, LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N'')))) AS DriverName, D.LicenseExpiry,
           CAST(CASE WHEN D.LicenseExpiry < @Today THEN 1 ELSE 0 END AS BIT) AS LicenseExpired,
           R.AssignmentId, R.Session, A.VehicleId, V.VehicleName, V.VehicleType, V.RegistrationNo, A.RouteId, RT.RouteCode, RT.RouteName,
           CASE WHEN R.Session = N'Morning' THEN A.MorningDeparture ELSE A.EveningDeparture END AS Departure,
           CASE WHEN R.Session = N'Morning' THEN A.MorningArrival ELSE A.EveningArrival END AS Arrival,
           DATEADD(MINUTE, -60, CASE WHEN R.Session = N'Morning' THEN A.MorningDeparture ELSE A.EveningDeparture END) AS StartFrom,
           DATEADD(MINUTE, 60, CASE WHEN R.Session = N'Morning' THEN A.MorningArrival ELSE A.EveningArrival END) AS StartUntil,
           R.CoveringForDriverId, LTRIM(RTRIM(CONCAT(CS.FirstName, N' ', ISNULL(CS.LastName, N'')))) AS CoveringForName,
           (SELECT COUNT(1) FROM Transport.StudentTransport T WHERE T.AssignmentId = A.AssignmentId AND T.Status = N'Active') AS Students,
           OT.TripId AS OpenTripId, OT.StartedAt AS OpenTripStartedAt, OT.Points AS OpenTripPoints, OT.LastPingAt AS OpenTripLastPing,
           DT.TripsToday, DT.LastEndedAt
    FROM Transport.Driver D
    INNER JOIN Staff.BasicInfo S ON S.StaffId = D.StaffId
    LEFT JOIN Transport.MyRuns(@DriverId, @Today) R ON 1 = 1
    LEFT JOIN Transport.Assignment A ON A.AssignmentId = R.AssignmentId
    LEFT JOIN Transport.Vehicle V ON V.VehicleId = A.VehicleId
    LEFT JOIN Transport.Route RT ON RT.RouteId = A.RouteId
    LEFT JOIN Transport.Driver CD ON CD.DriverId = R.CoveringForDriverId
    LEFT JOIN Staff.BasicInfo CS ON CS.StaffId = CD.StaffId
    OUTER APPLY (SELECT TOP 1 TripId, StartedAt, Points, LastPingAt FROM Transport.GpsTrip X
                 WHERE X.DriverId = D.DriverId AND X.EndedAt IS NULL AND X.AssignmentId = R.AssignmentId AND X.Session = R.Session) OT
    OUTER APPLY (SELECT COUNT(1) AS TripsToday, MAX(EndedAt) AS LastEndedAt FROM Transport.GpsTrip X
                 WHERE X.DriverId = D.DriverId AND X.TripDate = @Today AND X.AssignmentId = R.AssignmentId AND X.Session = R.Session) DT
    WHERE D.DriverId = @DriverId
    ORDER BY CASE R.Session WHEN N'Morning' THEN 0 ELSE 1 END, Departure;
    SET NOCOUNT OFF;
END
GO

/*------------------------------------------------------------------------------------------- start / end */
IF OBJECT_ID(N'Transport.MergeTripStart', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.MergeTripStart AS SELECT 1'
GO
ALTER PROCEDURE [Transport].[MergeTripStart]
(
      @StaffId INT, @AssignmentId INT, @Session NVARCHAR(10), @CreatedUserId SMALLINT, @LoginId BIGINT = 0
    , @TripId INT = NULL OUTPUT, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @Today DATE = CAST(GETDATE() AS DATE), @Now TIME(0) = CAST(GETDATE() AS TIME(0)), @DriverId INT, @Expiry DATE, @VehicleId SMALLINT,
            @Dep TIME(0), @Arr TIME(0), @Covering INT, @Found BIT = 0, @Other NVARCHAR(200);
    EXEC Transport.CloseStaleTrips;
    SELECT @DriverId = DriverId, @Expiry = LicenseExpiry FROM Transport.Driver WHERE StaffId = @StaffId AND IsActive = 1;
    IF @DriverId IS NULL BEGIN SET @Result = N'Your login is not linked to an active driver.'; RETURN 1; END
    IF @Expiry < @Today BEGIN SET @Result = N'Your driving license has expired. Contact the transport office.'; RETURN 1; END
    SELECT @Found = 1, @Covering = R.CoveringForDriverId FROM Transport.MyRuns(@DriverId, @Today) R WHERE R.AssignmentId = @AssignmentId AND R.Session = @Session;
    IF @Found = 0 BEGIN SET @Result = N'This run is not yours today.'; RETURN 1; END
    SELECT @VehicleId = VehicleId,
           @Dep = CASE WHEN @Session = N'Morning' THEN MorningDeparture ELSE EveningDeparture END,
           @Arr = CASE WHEN @Session = N'Morning' THEN MorningArrival ELSE EveningArrival END
    FROM Transport.Assignment WHERE AssignmentId = @AssignmentId;
    IF @Now < DATEADD(MINUTE, -60, @Dep) BEGIN SET @Result = CONCAT(N'This run can be started from ', FORMAT(CAST(DATEADD(MINUTE, -60, @Dep) AS DATETIME), N'h:mm tt'), N'.'); RETURN 1; END
    IF @Now > DATEADD(MINUTE, 60, @Arr) BEGIN SET @Result = N'This run is over for today.'; RETURN 1; END

    BEGIN TRAN;
    IF EXISTS (SELECT 1 FROM Transport.GpsTrip WITH (UPDLOCK, HOLDLOCK) WHERE DriverId = @DriverId AND EndedAt IS NULL)
    BEGIN ROLLBACK; SET @Result = N'You already have a trip running. End it first.'; RETURN 1; END
    SELECT TOP 1 @Other = LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N''))))
    FROM Transport.GpsTrip T WITH (UPDLOCK, HOLDLOCK) INNER JOIN Transport.Driver D ON D.DriverId = T.DriverId INNER JOIN Staff.BasicInfo S ON S.StaffId = D.StaffId
    WHERE T.VehicleId = @VehicleId AND T.EndedAt IS NULL;
    IF @Other IS NOT NULL BEGIN ROLLBACK; SET @Result = CONCAT(@Other, N' has a trip running on this vehicle.'); RETURN 1; END
    INSERT INTO Transport.GpsTrip (DriverId, VehicleId, AssignmentId, Session, TripDate, CoveringForDriverId, CreatedUserId, LoginId)
    VALUES (@DriverId, @VehicleId, @AssignmentId, @Session, @Today, @Covering, @CreatedUserId, @LoginId);
    SET @TripId = SCOPE_IDENTITY();
    COMMIT;
    SET @Result = N'Trip started. Keep this screen open while you drive.';
    RETURN 0;
END
GO

IF OBJECT_ID(N'Transport.MergeTripEnd', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.MergeTripEnd AS SELECT 1'
GO
-- The driver ends their own trip (@StaffId), or the transport office ends any open trip (@StaffId = NULL, @ByOffice = 1).
ALTER PROCEDURE [Transport].[MergeTripEnd] ( @TripId INT, @StaffId INT = NULL, @ByOffice BIT = 0, @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE T SET EndedAt = GETDATE(), EndReason = CASE WHEN @ByOffice = 1 THEN N'Office' ELSE N'Driver' END
    FROM Transport.GpsTrip T INNER JOIN Transport.Driver D ON D.DriverId = T.DriverId
    WHERE T.TripId = @TripId AND T.EndedAt IS NULL AND (@ByOffice = 1 OR D.StaffId = @StaffId);
    IF @@ROWCOUNT = 0 BEGIN SET @Result = N'No running trip found (it may have ended already).'; RETURN 1; END
    SET @Result = N'Trip ended. Thank you, drive safely.';
    RETURN 0;
END
GO

/*------------------------------------------------------------------------------------------------- positions */
IF OBJECT_ID(N'Transport.MergeTripPoints', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.MergeTripPoints AS SELECT 1'
GO
-- Positions from the driver's phone go to the vehicle of the driver's open trip (Source = Phone).
-- No open trip (never started, ended, or ended automatically) = refused, so the phone stops sending.
ALTER PROCEDURE [Transport].[MergeTripPoints] ( @StaffId INT, @PointsJson NVARCHAR(MAX), @Saved INT = 0 OUTPUT, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @TripId INT, @VehicleId SMALLINT, @r NVARCHAR(350), @rc INT;
    EXEC Transport.CloseStaleTrips;
    SELECT @TripId = T.TripId, @VehicleId = T.VehicleId
    FROM Transport.GpsTrip T INNER JOIN Transport.Driver D ON D.DriverId = T.DriverId
    WHERE D.StaffId = @StaffId AND T.EndedAt IS NULL;
    IF @TripId IS NULL BEGIN SET @Result = N'NO_TRIP: No trip is running. Start a trip to share your location.'; RETURN 1; END
    EXEC @rc = Transport.MergeGpsPoints @VehicleId = @VehicleId, @PointsJson = @PointsJson, @Source = N'Phone', @Saved = @Saved OUTPUT, @Result = @r OUTPUT;
    IF @rc <> 0 BEGIN SET @Result = @r; RETURN 1; END
    UPDATE Transport.GpsTrip SET LastPingAt = GETDATE(), Points = Points + ISNULL(@Saved, 0) WHERE TripId = @TripId;
    SET @Result = @r;
    RETURN 0;
END
GO

/*------------------------------------------------------------------------------------- office: trips, logins */
IF OBJECT_ID(N'Transport.FetchGpsTrips', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchGpsTrips AS SELECT 1'
GO
-- Phone trips of a date (GPS Setup > Driver phones).
ALTER PROCEDURE [Transport].[FetchGpsTrips] ( @TripDate DATE )
AS
BEGIN
    SET NOCOUNT ON;
    EXEC Transport.CloseStaleTrips;
    SELECT T.TripId, T.TripDate, T.Session, T.StartedAt, T.EndedAt, T.EndReason, T.LastPingAt, T.Points, T.DriverId,
           LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N'')))) AS DriverName, V.VehicleName, V.RegistrationNo, R.RouteCode, R.RouteName,
           LTRIM(RTRIM(CONCAT(CS.FirstName, N' ', ISNULL(CS.LastName, N'')))) AS CoveringForName,
           CAST(CASE WHEN T.EndedAt IS NULL THEN 1 ELSE 0 END AS BIT) AS IsOpen
    FROM Transport.GpsTrip T
    INNER JOIN Transport.Driver D ON D.DriverId = T.DriverId
    INNER JOIN Staff.BasicInfo S ON S.StaffId = D.StaffId
    INNER JOIN Transport.Vehicle V ON V.VehicleId = T.VehicleId
    INNER JOIN Transport.Assignment A ON A.AssignmentId = T.AssignmentId
    INNER JOIN Transport.Route R ON R.RouteId = A.RouteId
    LEFT JOIN Transport.Driver CD ON CD.DriverId = T.CoveringForDriverId
    LEFT JOIN Staff.BasicInfo CS ON CS.StaffId = CD.StaffId
    WHERE T.TripDate = @TripDate
    ORDER BY T.StartedAt DESC;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Transport.MergeDriverRole', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.MergeDriverRole AS SELECT 1'
GO
-- Makes sure the "Driver" role exists with View / Add / Edit on My Trip only. Rights on other screens are left as they are.
ALTER PROCEDURE [Transport].[MergeDriverRole] ( @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @RoleId TINYINT = NULL OUTPUT, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @ScreenId INT = (SELECT ScreenId FROM HR.ScreenMaster WHERE ScreenCode = N'TRANSPORT_MY_TRIP');
    SELECT @RoleId = RoleId FROM HR.RoleMaster WHERE RoleName = N'Driver';
    IF @RoleId IS NULL
    BEGIN
        INSERT INTO HR.RoleMaster (RoleName, IsSystemRole, IsActive, CreatedUserId, LoginId) VALUES (N'Driver', 0, 1, @CreatedUserId, @LoginId);
        SET @RoleId = SCOPE_IDENTITY();
    END
    ELSE UPDATE HR.RoleMaster SET IsActive = 1 WHERE RoleId = @RoleId AND IsActive = 0;
    IF @ScreenId IS NOT NULL
    BEGIN
        UPDATE HR.RoleScreenRights SET CanView = 1, CanAdd = 1, CanEdit = 1, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE RoleId = @RoleId AND ScreenId = @ScreenId AND (CanView = 0 OR CanAdd = 0 OR CanEdit = 0);
        IF NOT EXISTS (SELECT 1 FROM HR.RoleScreenRights WHERE RoleId = @RoleId AND ScreenId = @ScreenId)
            INSERT INTO HR.RoleScreenRights (RoleId, ScreenId, CanView, CanAdd, CanEdit, CanDelete, CreatedUserId, LoginId) VALUES (@RoleId, @ScreenId, 1, 1, 1, 0, @CreatedUserId, @LoginId);
    END
    SET @Result = N'OK';
    RETURN 0;
END
GO

IF OBJECT_ID(N'Transport.FetchDriverLogins', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchDriverLogins AS SELECT 1'
GO
-- Active drivers with their login (if any): username, role, active, last sign-in, must change password.
ALTER PROCEDURE [Transport].[FetchDriverLogins]
AS
BEGIN
    SET NOCOUNT ON;
    SELECT D.DriverId, D.StaffId, S.StaffCode AS EmployeeId, LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N'')))) AS DriverName,
           COALESCE(D.ContactNumber, S.MobileNo) AS ContactNumber,
           U.UserId, U.UserName, R.RoleName, U.IsActive AS LoginActive, U.LastLoginDateTime, U.MustChangePassword,
           (SELECT MAX(StartedAt) FROM Transport.GpsTrip T WHERE T.DriverId = D.DriverId) AS LastTripAt
    FROM Transport.Driver D
    INNER JOIN Staff.BasicInfo S ON S.StaffId = D.StaffId
    LEFT JOIN HR.Users U ON U.StaffId = D.StaffId
    LEFT JOIN HR.RoleMaster R ON R.RoleId = U.RoleId
    WHERE D.IsActive = 1
    ORDER BY DriverName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Transport.MergeDriverLogin', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.MergeDriverLogin AS SELECT 1'
GO
-- Create: a Driver login for a driver without one (password must be changed at the first sign-in).
-- Activate / Deactivate: only logins with the Driver role.
ALTER PROCEDURE [Transport].[MergeDriverLogin]
(
      @Action NVARCHAR(20), @DriverId INT = NULL, @UserId SMALLINT = NULL, @UserName NVARCHAR(50) = NULL, @PasswordHash NVARCHAR(200) = NULL
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @NewUserId SMALLINT = NULL OUTPUT, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @RoleId TINYINT, @r NVARCHAR(350), @StaffId INT, @Existing SMALLINT, @ExistingRole NVARCHAR(50);
    SET @UserName = LTRIM(RTRIM(@UserName));
    BEGIN TRAN;
    EXEC Transport.MergeDriverRole @CreatedUserId, @LoginId, @RoleId OUTPUT, @r OUTPUT;

    IF @Action IN (N'Activate', N'Deactivate')
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM HR.Users WHERE UserId = @UserId AND RoleId = @RoleId) BEGIN ROLLBACK; SET @Result = N'Not a Driver login.'; RETURN 1; END
        UPDATE HR.Users SET IsActive = CASE WHEN @Action = N'Activate' THEN 1 ELSE 0 END, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId WHERE UserId = @UserId;
        COMMIT; SET @NewUserId = @UserId; SET @Result = CASE WHEN @Action = N'Activate' THEN N'Login activated.' ELSE N'Login deactivated: it can no longer sign in.' END; RETURN 0;
    END
    IF @Action <> N'Create' BEGIN ROLLBACK; SET @Result = N'Unknown action.'; RETURN 1; END
    SELECT @StaffId = StaffId FROM Transport.Driver WHERE DriverId = @DriverId AND IsActive = 1;
    IF @StaffId IS NULL BEGIN ROLLBACK; SET @Result = N'Choose an active driver.'; RETURN 1; END
    SELECT @Existing = U.UserId, @ExistingRole = R.RoleName FROM HR.Users U INNER JOIN HR.RoleMaster R ON R.RoleId = U.RoleId WHERE U.StaffId = @StaffId;
    IF @Existing IS NOT NULL
    BEGIN ROLLBACK; SET @Result = CONCAT(N'This driver already has a login (', @ExistingRole, N'). Give that role View, Add and Edit on My Trip in Screen Rights.'); RETURN 1; END
    IF @UserName IS NULL OR LEN(@UserName) < 3 OR @UserName LIKE N'%[^A-Za-z0-9._-]%' BEGIN ROLLBACK; SET @Result = N'Username: at least 3 letters, digits, dot, dash or underscore.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM HR.Users WHERE UserName = @UserName) BEGIN ROLLBACK; SET @Result = N'This username is already taken.'; RETURN 1; END
    IF ISNULL(@PasswordHash, N'') = N'' BEGIN ROLLBACK; SET @Result = N'Password is required.'; RETURN 1; END
    INSERT INTO HR.Users (UserName, PasswordHash, DisplayName, Email, MobileNo, RoleId, StaffId, IsActive, MustChangePassword, CreatedUserId, LoginId)
    SELECT @UserName, @PasswordHash, LTRIM(RTRIM(CONCAT(FirstName, N' ', ISNULL(LastName, N'')))), Email, MobileNo, @RoleId, StaffId, 1, 1, @CreatedUserId, @LoginId
    FROM Staff.BasicInfo WHERE StaffId = @StaffId;
    SET @NewUserId = SCOPE_IDENTITY();
    COMMIT;
    SET @Result = N'Driver login created. The driver must change the password at the first sign-in, then sees only My Trip.';
    RETURN 0;
END
GO
