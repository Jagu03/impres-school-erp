/*  SCH00002 demo only: puts the school and route R10's pickup points on the map (around Kuniyamuthur, Coimbatore),
    so Live Tracking can draw the route and the GPS demo run (gps-demo-run.ps1) can test over speed and off route.
    Made-up positions about 350 m apart; re-running it is harmless. Run on SchoolErp_SCH00002 only.            */
SET NOCOUNT ON;
IF NOT EXISTS (SELECT 1 FROM Transport.Route WHERE RouteCode = N'R10') BEGIN RAISERROR(N'Route R10 not found: this script is for the SCH00002 demo school.', 16, 1); RETURN; END

UPDATE Transport.GpsSetting SET SchoolLatitude = 10.986000, SchoolLongitude = 76.960500, ModifiedDateTime = GETDATE() WHERE GpsSettingId = 1;

UPDATE S SET Latitude = P.Lat, Longitude = P.Lng, ModifiedDateTime = GETDATE()
FROM Transport.Stop S
INNER JOIN Transport.Route R ON R.RouteId = S.RouteId AND R.RouteCode = N'R10'
INNER JOIN (VALUES (1, 10.956000, 76.944000), (2, 10.958800, 76.945600), (3, 10.961700, 76.946900), (4, 10.964500, 76.948500),
                   (5, 10.967200, 76.950400), (6, 10.970100, 76.951800), (7, 10.973000, 76.953500), (8, 10.975800, 76.955000),
                   (9, 10.978700, 76.956600), (10, 10.981500, 76.958100)) P(StopOrder, Lat, Lng) ON P.StopOrder = S.StopOrder;
PRINT CONCAT('R10 stops placed: ', @@ROWCOUNT);
