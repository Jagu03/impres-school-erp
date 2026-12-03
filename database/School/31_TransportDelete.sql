/*=========================================================================================================
  Transport Management: Delete on the transport master screens (Routes, Pickup / Drop Points, Vehicles, Drivers,
  Bus Attendants, Vehicle Assignment), the same way as the hostel and academic master screens:
  a record can be deleted only when nothing uses it (no student, trip, fuel, expense, incident, attendance, leave or
  request was recorded against it); otherwise it is made inactive instead. Every delete is written to
  SchoolAcad.DeletedRecordLog (EntityType = screen code) with the reason and a copy of the record.
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

IF OBJECT_ID(N'Transport.FetchDeleteImpact', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchDeleteImpact AS SELECT 1'
GO
-- What uses the record. Effect: Block (cannot delete). No rows = safe to delete.
-- EXEC Transport.FetchDeleteImpact @Screen = N'TRANSPORT_ROUTE', @Id = 1
ALTER PROCEDURE [Transport].[FetchDeleteImpact] ( @Screen NVARCHAR(30), @Id INT )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @R TABLE (Label NVARCHAR(100), Total INT, Effect NVARCHAR(10));
    IF @Screen = N'TRANSPORT_ROUTE'
        INSERT INTO @R SELECT * FROM (VALUES
            (N'Pickup / drop points on this route', (SELECT COUNT(1) FROM Transport.Stop WHERE RouteId = @Id), N'Block'),
            (N'Vehicle assignments', (SELECT COUNT(1) FROM Transport.Assignment WHERE RouteId = @Id), N'Block'),
            (N'Incidents', (SELECT COUNT(1) FROM Transport.Incident WHERE RouteId = @Id), N'Block')) V(L, T, E);
    ELSE IF @Screen = N'TRANSPORT_STOP'
        INSERT INTO @R SELECT * FROM (VALUES
            (N'Students using it (pickup or drop)', (SELECT COUNT(1) FROM Transport.StudentTransport WHERE PickupStopId = @Id OR DropStopId = @Id), N'Block'),
            (N'Route / stop change requests', (SELECT COUNT(1) FROM Transport.RouteChangeRequest
                WHERE @Id IN (CurrentPickupStopId, CurrentDropStopId, RequestedPickupStopId, RequestedDropStopId)), N'Block')) V(L, T, E);
    ELSE IF @Screen = N'TRANSPORT_VEHICLE'
        INSERT INTO @R SELECT * FROM (VALUES
            (N'Vehicle assignments', (SELECT COUNT(1) FROM Transport.Assignment WHERE VehicleId = @Id), N'Block'),
            (N'Fuel entries', (SELECT COUNT(1) FROM Transport.FuelLog WHERE VehicleId = @Id), N'Block'),
            (N'Expenses', (SELECT COUNT(1) FROM Transport.VehicleExpense WHERE VehicleId = @Id), N'Block'),
            (N'GPS trips', (SELECT COUNT(1) FROM Transport.GpsTrip WHERE VehicleId = @Id), N'Block'),
            (N'GPS points', (SELECT COUNT(1) FROM Transport.GpsPoint WHERE VehicleId = @Id), N'Block'),
            (N'GPS device', (SELECT COUNT(1) FROM Transport.GpsDevice WHERE VehicleId = @Id), N'Block'),
            (N'Incidents', (SELECT COUNT(1) FROM Transport.Incident WHERE VehicleId = @Id), N'Block')) V(L, T, E);
    ELSE IF @Screen = N'TRANSPORT_DRIVER'
        INSERT INTO @R SELECT * FROM (VALUES
            (N'Vehicle assignments', (SELECT COUNT(1) FROM Transport.Assignment WHERE DriverId = @Id), N'Block'),
            (N'Attendance days', (SELECT COUNT(1) FROM Transport.DriverAttendance WHERE DriverId = @Id), N'Block'),
            (N'Leave requests', (SELECT COUNT(1) FROM Transport.DriverLeave WHERE DriverId = @Id), N'Block'),
            (N'Substitute for leave', (SELECT COUNT(1) FROM Transport.DriverLeave WHERE SubstituteDriverId = @Id), N'Block'),
            (N'Fuel entries', (SELECT COUNT(1) FROM Transport.FuelLog WHERE DriverId = @Id), N'Block'),
            (N'GPS trips', (SELECT COUNT(1) FROM Transport.GpsTrip WHERE DriverId = @Id OR CoveringForDriverId = @Id), N'Block'),
            (N'Incidents', (SELECT COUNT(1) FROM Transport.Incident WHERE DriverId = @Id), N'Block')) V(L, T, E);
    ELSE IF @Screen = N'TRANSPORT_ATTENDANT'
        INSERT INTO @R SELECT * FROM (VALUES
            (N'Attendance days', (SELECT COUNT(1) FROM Transport.AttendantAttendance WHERE AttendantId = @Id), N'Block'),
            (N'Leave requests', (SELECT COUNT(1) FROM Transport.AttendantLeave WHERE AttendantId = @Id), N'Block'),
            (N'Substitute for leave', (SELECT COUNT(1) FROM Transport.AttendantLeave WHERE SubstituteAttendantId = @Id), N'Block')) V(L, T, E);
    ELSE IF @Screen = N'TRANSPORT_ASSIGNMENT'
        INSERT INTO @R SELECT * FROM (VALUES
            (N'Students on this bus', (SELECT COUNT(1) FROM Transport.StudentTransport WHERE AssignmentId = @Id), N'Block'),
            (N'Bus attendants on it', (SELECT COUNT(1) FROM Transport.Attendant WHERE AssignmentId = @Id), N'Block'),
            (N'GPS trips', (SELECT COUNT(1) FROM Transport.GpsTrip WHERE AssignmentId = @Id), N'Block'),
            (N'Route / stop change requests', (SELECT COUNT(1) FROM Transport.RouteChangeRequest WHERE @Id IN (CurrentAssignmentId, RequestedAssignmentId)), N'Block')) V(L, T, E);
    SELECT Label, Total, Effect FROM @R WHERE Total > 0;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Transport.FetchDeleteName', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchDeleteName AS SELECT 1'
GO
ALTER PROCEDURE [Transport].[FetchDeleteName] ( @Screen NVARCHAR(30), @Id INT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT CASE @Screen
        WHEN N'TRANSPORT_ROUTE' THEN (SELECT CONCAT(RouteName, ISNULL(N' (' + RouteCode + N')', N'')) FROM Transport.Route WHERE RouteId = @Id)
        WHEN N'TRANSPORT_STOP' THEN (SELECT CONCAT(S.StopName, N' - ', R.RouteName) FROM Transport.Stop S INNER JOIN Transport.Route R ON R.RouteId = S.RouteId WHERE S.StopId = @Id)
        WHEN N'TRANSPORT_VEHICLE' THEN (SELECT CONCAT(VehicleName, N' (', RegistrationNo, N')') FROM Transport.Vehicle WHERE VehicleId = @Id)
        WHEN N'TRANSPORT_DRIVER' THEN (SELECT CONCAT(LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N'')))), N' (driver)') FROM Transport.Driver D INNER JOIN Staff.BasicInfo S ON S.StaffId = D.StaffId WHERE D.DriverId = @Id)
        WHEN N'TRANSPORT_ATTENDANT' THEN (SELECT CONCAT(LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N'')))), N' (', A.Role, N')') FROM Transport.Attendant A INNER JOIN Staff.BasicInfo S ON S.StaffId = A.StaffId WHERE A.AttendantId = @Id)
        WHEN N'TRANSPORT_ASSIGNMENT' THEN (SELECT CONCAT(V.VehicleName, N' on ', R.RouteName, N' (', A.RouteType, N')') FROM Transport.Assignment A
                                            INNER JOIN Transport.Vehicle V ON V.VehicleId = A.VehicleId INNER JOIN Transport.Route R ON R.RouteId = A.RouteId WHERE A.AssignmentId = @Id)
    END AS EntityName;
END
GO

IF OBJECT_ID(N'Transport.MergeDelete', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.MergeDelete AS SELECT 1'
GO
-- Deletes a transport master record when nothing uses it (checked again inside the transaction) and logs it.
ALTER PROCEDURE [Transport].[MergeDelete] ( @Screen NVARCHAR(30), @Id INT, @Reason NVARCHAR(300), @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @Name NVARCHAR(250), @Json NVARCHAR(MAX);
    DECLARE @Impact TABLE (Label NVARCHAR(100), Total INT, Effect NVARCHAR(10));
    SET @Reason = LTRIM(RTRIM(ISNULL(@Reason, N'')));
    IF @Screen NOT IN (N'TRANSPORT_ROUTE', N'TRANSPORT_STOP', N'TRANSPORT_VEHICLE', N'TRANSPORT_DRIVER', N'TRANSPORT_ATTENDANT', N'TRANSPORT_ASSIGNMENT')
    BEGIN SET @Result = N'Delete is not available on this screen.'; RETURN 1; END
    IF LEN(@Reason) < 5 BEGIN SET @Result = N'Reason: at least 5 characters.'; RETURN 1; END
    SET TRANSACTION ISOLATION LEVEL SERIALIZABLE;
    BEGIN TRAN;
    DECLARE @N TABLE (EntityName NVARCHAR(250));
    INSERT INTO @N EXEC Transport.FetchDeleteName @Screen, @Id;
    SELECT @Name = EntityName FROM @N;
    IF @Name IS NULL BEGIN ROLLBACK; SET @Result = N'Record not found.'; RETURN 1; END
    INSERT INTO @Impact EXEC Transport.FetchDeleteImpact @Screen, @Id;
    IF EXISTS (SELECT 1 FROM @Impact WHERE Effect = N'Block')
    BEGIN ROLLBACK; SET @Result = LEFT(CONCAT(N'"', @Name, N'" is in use (', (SELECT STRING_AGG(CONCAT(Label, N': ', Total), N', ') FROM @Impact WHERE Effect = N'Block'), N'). Make it inactive instead.'), 350); RETURN 1; END

    IF @Screen = N'TRANSPORT_ROUTE'
    BEGIN SET @Json = (SELECT * FROM Transport.Route WHERE RouteId = @Id FOR JSON PATH, WITHOUT_ARRAY_WRAPPER); DELETE FROM Transport.Route WHERE RouteId = @Id; END
    ELSE IF @Screen = N'TRANSPORT_STOP'
    BEGIN SET @Json = (SELECT * FROM Transport.Stop WHERE StopId = @Id FOR JSON PATH, WITHOUT_ARRAY_WRAPPER); DELETE FROM Transport.Stop WHERE StopId = @Id; END
    ELSE IF @Screen = N'TRANSPORT_VEHICLE'
    BEGIN SET @Json = (SELECT * FROM Transport.Vehicle WHERE VehicleId = @Id FOR JSON PATH, WITHOUT_ARRAY_WRAPPER); DELETE FROM Transport.GpsLast WHERE VehicleId = @Id; DELETE FROM Transport.Vehicle WHERE VehicleId = @Id; END
    ELSE IF @Screen = N'TRANSPORT_DRIVER'
    BEGIN SET @Json = (SELECT * FROM Transport.Driver WHERE DriverId = @Id FOR JSON PATH, WITHOUT_ARRAY_WRAPPER); DELETE FROM Transport.Driver WHERE DriverId = @Id; END
    ELSE IF @Screen = N'TRANSPORT_ATTENDANT'
    BEGIN SET @Json = (SELECT * FROM Transport.Attendant WHERE AttendantId = @Id FOR JSON PATH, WITHOUT_ARRAY_WRAPPER); DELETE FROM Transport.Attendant WHERE AttendantId = @Id; END
    ELSE IF @Screen = N'TRANSPORT_ASSIGNMENT'
    BEGIN SET @Json = (SELECT * FROM Transport.Assignment WHERE AssignmentId = @Id FOR JSON PATH, WITHOUT_ARRAY_WRAPPER); DELETE FROM Transport.Assignment WHERE AssignmentId = @Id; END

    INSERT INTO SchoolAcad.DeletedRecordLog (EntityType, EntityId, EntityName, Reason, RecordJson, ImpactJson, DeletedUserId, LoginId)
    VALUES (@Screen, @Id, @Name, @Reason, @Json, (SELECT * FROM @Impact FOR JSON PATH), @CreatedUserId, @LoginId);
    COMMIT;
    SET @Result = CONCAT(N'"', @Name, N'" deleted.');
    RETURN 0;
END
GO
