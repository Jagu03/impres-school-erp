/*=========================================================================================================
  Transport Management: route / stop change requests from parents (the student login, "My Transport") or entered by the office.
    Transport.RouteChangeRequest - Change (another route / bus / stop), Start (begin using school transport) or Stop (stop using it),
                                   with the date it should start, the reason and a new address when it changed.
  Approving applies it to Transport.StudentTransport on the effective date: the current record is ended the day before
  (history kept) and the new one starts. A request with a later date waits as "Approved" and is applied on that date
  (Transport.ApplyDueRouteChanges runs whenever the requests are read). Seats are checked when approving and again when applying.
  One open (pending, or approved and not applied) request per student. Nothing here is linked to fees.
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

/*---------------------------------------------------------------------------------------------------- table */
IF OBJECT_ID(N'[Transport].[RouteChangeRequest]', N'U') IS NULL
    CREATE TABLE [Transport].[RouteChangeRequest]
    (
        RequestId               INT             NOT NULL   IDENTITY(1,1),
        StudentId               INT             NOT NULL,
        RequestType             NVARCHAR(10)    NOT NULL,      -- Change / Start / Stop
        CurrentAssignmentId     INT             NULL,          -- what the student had when asking
        CurrentPickupStopId     INT             NULL,
        CurrentDropStopId       INT             NULL,
        RequestedAssignmentId   INT             NULL,
        RequestedPickupStopId   INT             NULL,
        RequestedDropStopId     INT             NULL,
        EffectiveFrom           DATE            NOT NULL,
        Reason                  NVARCHAR(500)   NOT NULL,
        NewAddress              NVARCHAR(300)   NULL,
        ContactNumber           VARCHAR(15)     NULL,
        Status                  NVARCHAR(20)    NOT NULL   DEFAULT N'Pending',   -- Pending / Approved / Rejected / Cancelled
        Applied                 BIT             NOT NULL   DEFAULT 0,
        AppliedDateTime         DATETIME        NULL,
        ApplyError              NVARCHAR(300)   NULL,          -- why an approved request could not be applied on its date
        RaisedBy                NVARCHAR(10)    NOT NULL   DEFAULT N'Office',    -- Parent / Office
        DecidedUserId           SMALLINT        NULL,
        DecidedDateTime         DATETIME        NULL,
        DecisionRemarks         NVARCHAR(500)   NULL,
        CreatedUserId           SMALLINT        NOT NULL,
        CreatedDateTime         DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId          SMALLINT        NULL,
        ModifiedDateTime        DATETIME        NULL,
        LoginId                 BIGINT          NOT NULL,
        CONSTRAINT  PK__TransportRouteChange                PRIMARY KEY (RequestId),
        CONSTRAINT  CK__TransportRouteChange__Type          CHECK (RequestType IN (N'Change', N'Start', N'Stop')),
        CONSTRAINT  CK__TransportRouteChange__Status        CHECK (Status IN (N'Pending', N'Approved', N'Rejected', N'Cancelled')),
        CONSTRAINT  CK__TransportRouteChange__By            CHECK (RaisedBy IN (N'Parent', N'Office')),
        CONSTRAINT  FK__TransportRouteChange__Student       FOREIGN KEY (StudentId) REFERENCES SchoolAcad.StudAdmnInfo(StudentId),
        CONSTRAINT  FK__TransportRouteChange__CurAssign     FOREIGN KEY (CurrentAssignmentId) REFERENCES Transport.Assignment(AssignmentId),
        CONSTRAINT  FK__TransportRouteChange__ReqAssign     FOREIGN KEY (RequestedAssignmentId) REFERENCES Transport.Assignment(AssignmentId),
        CONSTRAINT  FK__TransportRouteChange__CurPick       FOREIGN KEY (CurrentPickupStopId) REFERENCES Transport.Stop(StopId),
        CONSTRAINT  FK__TransportRouteChange__CurDrop       FOREIGN KEY (CurrentDropStopId) REFERENCES Transport.Stop(StopId),
        CONSTRAINT  FK__TransportRouteChange__ReqPick       FOREIGN KEY (RequestedPickupStopId) REFERENCES Transport.Stop(StopId),
        CONSTRAINT  FK__TransportRouteChange__ReqDrop       FOREIGN KEY (RequestedDropStopId) REFERENCES Transport.Stop(StopId)
    )
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX__TransportRouteChange__Student')
    CREATE INDEX IX__TransportRouteChange__Student ON Transport.RouteChangeRequest (StudentId, Status) INCLUDE (Applied, EffectiveFrom);
GO

/*------------------------------------------------------------------------------------------------- checks */
IF OBJECT_ID(N'Transport.CheckRouteRequest', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.CheckRouteRequest AS SELECT 1'
GO
-- The requested bus run and stops: Change / Start need an active run with a pickup on a morning run and / or a drop on an
-- evening run, both on that route. @Result is empty when fine.
ALTER PROCEDURE [Transport].[CheckRouteRequest]
(
      @RequestType NVARCHAR(10), @AssignmentId INT, @PickupStopId INT, @DropStopId INT, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @RouteId SMALLINT, @Type NVARCHAR(10);
    SET @Result = N'';
    IF @RequestType = N'Stop' RETURN;
    SELECT @RouteId = RouteId, @Type = RouteType FROM Transport.Assignment WHERE AssignmentId = @AssignmentId AND IsActive = 1;
    IF @RouteId IS NULL SET @Result = N'Choose the route and bus.';
    ELSE IF @PickupStopId IS NULL AND @DropStopId IS NULL SET @Result = N'Choose the pickup point, the drop-off point, or both.';
    ELSE IF @PickupStopId IS NOT NULL AND @Type = N'Evening' SET @Result = N'This bus runs only in the evening: choose only a drop-off point.';
    ELSE IF @DropStopId IS NOT NULL AND @Type = N'Morning' SET @Result = N'This bus runs only in the morning: choose only a pickup point.';
    ELSE IF @PickupStopId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM Transport.Stop WHERE StopId = @PickupStopId AND RouteId = @RouteId AND IsActive = 1) SET @Result = N'The pickup point is not on this route.';
    ELSE IF @DropStopId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM Transport.Stop WHERE StopId = @DropStopId AND RouteId = @RouteId AND IsActive = 1) SET @Result = N'The drop-off point is not on this route.';
END
GO

/*-------------------------------------------------------------------------------------------------- apply */
IF OBJECT_ID(N'Transport.ApplyRouteChange', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.ApplyRouteChange AS SELECT 1'
GO
-- Puts an approved request into Transport.StudentTransport (called inside the caller's transaction).
-- Stop: end the current record. Change: end it the day before the date and start the new one. Start: start the new one.
ALTER PROCEDURE [Transport].[ApplyRouteChange] ( @RequestId INT, @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @StudentId INT, @Type NVARCHAR(10), @Assign INT, @Pick INT, @Drop INT, @From DATE, @CurId INT, @CurAssign INT, @CurFrom DATE,
            @Seats TINYINT, @Used INT, @Check NVARCHAR(350);
    SET @Result = N'';
    SELECT @StudentId = StudentId, @Type = RequestType, @Assign = RequestedAssignmentId, @Pick = RequestedPickupStopId, @Drop = RequestedDropStopId, @From = EffectiveFrom
    FROM Transport.RouteChangeRequest WHERE RequestId = @RequestId;
    IF @StudentId IS NULL BEGIN SET @Result = N'Request not found.'; RETURN 1; END
    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.StudAdmnInfo WHERE StudentId = @StudentId AND IsActive = 1 AND StudentStatus = N'Active') BEGIN SET @Result = N'The student is no longer active.'; RETURN 1; END
    SELECT @CurId = StudentTransportId, @CurAssign = AssignmentId, @CurFrom = FromDate FROM Transport.StudentTransport WITH (UPDLOCK, HOLDLOCK) WHERE StudentId = @StudentId AND Status = N'Active';
    IF @Type IN (N'Change', N'Stop') AND @CurId IS NULL BEGIN SET @Result = N'The student no longer has school transport to change or stop.'; RETURN 1; END
    IF @Type = N'Start' AND @CurId IS NOT NULL BEGIN SET @Result = N'The student already has school transport. Use a Change request.'; RETURN 1; END
    IF @Type <> N'Stop'
    BEGIN
        EXEC Transport.CheckRouteRequest @Type, @Assign, @Pick, @Drop, @Result = @Check OUTPUT;
        IF @Check <> N'' BEGIN SET @Result = @Check; RETURN 1; END
        SELECT @Seats = V.SeatingCapacity FROM Transport.Assignment A INNER JOIN Transport.Vehicle V ON V.VehicleId = A.VehicleId WHERE A.AssignmentId = @Assign;
        SELECT @Used = COUNT(1) FROM Transport.StudentTransport WITH (UPDLOCK, HOLDLOCK) WHERE AssignmentId = @Assign AND Status = N'Active' AND StudentId <> @StudentId;
        IF @Used >= @Seats BEGIN SET @Result = CONCAT(N'The new bus is full (', @Seats, N' seats).'); RETURN 1; END
    END
    IF @CurId IS NOT NULL
        UPDATE Transport.StudentTransport SET Status = N'Ended',
               ToDate = CASE WHEN DATEADD(DAY, -1, @From) < @CurFrom THEN @CurFrom ELSE DATEADD(DAY, -1, @From) END,
               Remarks = CONCAT(N'Route change request #', @RequestId), ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE StudentTransportId = @CurId;
    IF @Type <> N'Stop'
        INSERT INTO Transport.StudentTransport (StudentId, AssignmentId, PickupStopId, DropStopId, FromDate, Remarks, CreatedUserId, LoginId)
        VALUES (@StudentId, @Assign, @Pick, @Drop, @From, CONCAT(N'Route change request #', @RequestId), @CreatedUserId, @LoginId);
    UPDATE Transport.RouteChangeRequest SET Applied = 1, AppliedDateTime = GETDATE(), ApplyError = NULL WHERE RequestId = @RequestId;
    RETURN 0;
END
GO

IF OBJECT_ID(N'Transport.ApplyDueRouteChanges', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.ApplyDueRouteChanges AS SELECT 1'
GO
-- Applies approved requests whose date has come. One that cannot be applied keeps the reason in ApplyError for the office.
ALTER PROCEDURE [Transport].[ApplyDueRouteChanges]
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @Id INT, @R NVARCHAR(350), @Rc INT, @By SMALLINT;
    DECLARE due CURSOR LOCAL FAST_FORWARD FOR
        SELECT RequestId, ISNULL(DecidedUserId, CreatedUserId) FROM Transport.RouteChangeRequest
        WHERE Status = N'Approved' AND Applied = 0 AND EffectiveFrom <= CAST(GETDATE() AS DATE) AND ApplyError IS NULL;
    OPEN due;
    FETCH NEXT FROM due INTO @Id, @By;
    WHILE @@FETCH_STATUS = 0
    BEGIN
        BEGIN TRAN;
        EXEC @Rc = Transport.ApplyRouteChange @RequestId = @Id, @CreatedUserId = @By, @Result = @R OUTPUT;
        IF @Rc = 0 COMMIT;
        ELSE BEGIN ROLLBACK; UPDATE Transport.RouteChangeRequest SET ApplyError = @R WHERE RequestId = @Id; END
        FETCH NEXT FROM due INTO @Id, @By;
    END
    CLOSE due; DEALLOCATE due;
END
GO

/*--------------------------------------------------------------------------------------------------- fetch */
IF OBJECT_ID(N'Transport.FetchRouteChangeRequest', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchRouteChangeRequest AS SELECT 1'
GO
-- Requests with the student, what they have and what they asked for (route, bus, stops and times), seats free on the new bus.
-- @StudentId set = one student's own requests (the parent's view). Approved requests that are due are applied first.
-- EXEC Transport.FetchRouteChangeRequest @Status = N'Pending'
ALTER PROCEDURE [Transport].[FetchRouteChangeRequest] ( @Status NVARCHAR(20) = NULL, @StudentId INT = NULL, @RequestId INT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    EXEC Transport.ApplyDueRouteChanges;
    SELECT Q.RequestId, Q.StudentId, LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.MiddleName + N' ', N''), ISNULL(S.LastName, N'')))) AS StudentName,
           S.AdmissionNo, S.Gender, S.PhotoPath, CONCAT(CM.ClassName, N' - ', SM.SectionName) AS ClassSectionName,
           Q.RequestType, Q.EffectiveFrom, Q.Reason, Q.NewAddress, Q.ContactNumber, Q.Status, Q.Applied, Q.AppliedDateTime, Q.ApplyError, Q.RaisedBy,
           CR.RouteCode AS CurrentRouteCode, CR.RouteName AS CurrentRouteName, CV.VehicleName AS CurrentVehicle,
           CP.StopName AS CurrentPickup, CONVERT(CHAR(5), CP.MorningTime, 108) AS CurrentPickupTime, CD.StopName AS CurrentDrop, CONVERT(CHAR(5), CD.EveningTime, 108) AS CurrentDropTime,
           Q.RequestedAssignmentId, RR.RouteCode AS NewRouteCode, RR.RouteName AS NewRouteName, RV.VehicleName AS NewVehicle, RV.RegistrationNo AS NewRegistrationNo,
           RP.StopName AS NewPickup, CONVERT(CHAR(5), RP.MorningTime, 108) AS NewPickupTime, RD.StopName AS NewDrop, CONVERT(CHAR(5), RD.EveningTime, 108) AS NewDropTime,
           CASE WHEN RA.AssignmentId IS NULL THEN NULL
                ELSE RV.SeatingCapacity - (SELECT COUNT(1) FROM Transport.StudentTransport T WHERE T.AssignmentId = RA.AssignmentId AND T.Status = N'Active' AND T.StudentId <> Q.StudentId) END AS NewSeatsFree,
           RV.SeatingCapacity AS NewSeats,
           CU.DisplayName AS RaisedByName, Q.CreatedDateTime, DU.DisplayName AS DecidedByName, Q.DecidedDateTime, Q.DecisionRemarks
    FROM Transport.RouteChangeRequest Q
    INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = Q.StudentId
    LEFT JOIN SchoolAcad.StudentClassEnrollment E ON E.StudentId = S.StudentId AND E.IsCurrent = 1
    LEFT JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = E.ClassSectionAllotmentId
    LEFT JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = CSA.ClassId
    LEFT JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CSA.SectionId
    LEFT JOIN Transport.Assignment CA ON CA.AssignmentId = Q.CurrentAssignmentId
    LEFT JOIN Transport.Route CR ON CR.RouteId = CA.RouteId
    LEFT JOIN Transport.Vehicle CV ON CV.VehicleId = CA.VehicleId
    LEFT JOIN Transport.Stop CP ON CP.StopId = Q.CurrentPickupStopId
    LEFT JOIN Transport.Stop CD ON CD.StopId = Q.CurrentDropStopId
    LEFT JOIN Transport.Assignment RA ON RA.AssignmentId = Q.RequestedAssignmentId
    LEFT JOIN Transport.Route RR ON RR.RouteId = RA.RouteId
    LEFT JOIN Transport.Vehicle RV ON RV.VehicleId = RA.VehicleId
    LEFT JOIN Transport.Stop RP ON RP.StopId = Q.RequestedPickupStopId
    LEFT JOIN Transport.Stop RD ON RD.StopId = Q.RequestedDropStopId
    LEFT JOIN HR.Users CU ON CU.UserId = Q.CreatedUserId
    LEFT JOIN HR.Users DU ON DU.UserId = Q.DecidedUserId
    WHERE (@Status IS NULL OR Q.Status = @Status) AND (@StudentId IS NULL OR Q.StudentId = @StudentId) AND (@RequestId IS NULL OR Q.RequestId = @RequestId)
    ORDER BY CASE Q.Status WHEN N'Pending' THEN 0 WHEN N'Approved' THEN 1 ELSE 2 END, Q.EffectiveFrom, Q.RequestId DESC;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Transport.FetchRouteOptions', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchRouteOptions AS SELECT 1'
GO
-- Active bus runs with their stops (one row per stop) and seats free, for the request form (parents and office).
ALTER PROCEDURE [Transport].[FetchRouteOptions]
AS
BEGIN
    SET NOCOUNT ON;
    SELECT A.AssignmentId, A.RouteId, R.RouteCode, R.RouteName, V.VehicleName, V.VehicleType, A.RouteType,
           CONVERT(CHAR(5), A.MorningDeparture, 108) AS MorningDeparture, CONVERT(CHAR(5), A.EveningDeparture, 108) AS EveningDeparture,
           V.SeatingCapacity - (SELECT COUNT(1) FROM Transport.StudentTransport T WHERE T.AssignmentId = A.AssignmentId AND T.Status = N'Active') AS SeatsFree,
           P.StopId, P.StopName, P.Landmark, P.StopOrder, CONVERT(CHAR(5), P.MorningTime, 108) AS MorningTime, CONVERT(CHAR(5), P.EveningTime, 108) AS EveningTime
    FROM Transport.Assignment A
    INNER JOIN Transport.Route R ON R.RouteId = A.RouteId AND R.IsActive = 1
    INNER JOIN Transport.Vehicle V ON V.VehicleId = A.VehicleId
    LEFT JOIN Transport.Stop P ON P.RouteId = A.RouteId AND P.IsActive = 1
    WHERE A.IsActive = 1
    ORDER BY R.RouteCode, A.AssignmentId, P.StopOrder;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Transport.FetchStudentTransportNow', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchStudentTransportNow AS SELECT 1'
GO
-- One student's transport now (empty when none): route, bus, stops with times, driver name. For My Transport and the office form.
ALTER PROCEDURE [Transport].[FetchStudentTransportNow] ( @StudentId INT )
AS
BEGIN
    SET NOCOUNT ON;
    EXEC Transport.ApplyDueRouteChanges;
    SELECT T.StudentTransportId, T.StudentId, T.AssignmentId, A.RouteType, R.RouteCode, R.RouteName, V.VehicleName, V.RegistrationNo, V.VehicleType,
           T.PickupStopId, P.StopName AS PickupStop, CONVERT(CHAR(5), P.MorningTime, 108) AS PickupTime, T.DropStopId, D.StopName AS DropStop, CONVERT(CHAR(5), D.EveningTime, 108) AS DropTime,
           LTRIM(RTRIM(CONCAT(DS.FirstName, N' ', ISNULL(DS.LastName, N'')))) AS DriverName, T.FromDate
    FROM Transport.StudentTransport T
    INNER JOIN Transport.Assignment A ON A.AssignmentId = T.AssignmentId
    INNER JOIN Transport.Route R ON R.RouteId = A.RouteId
    INNER JOIN Transport.Vehicle V ON V.VehicleId = A.VehicleId
    LEFT JOIN Transport.Stop P ON P.StopId = T.PickupStopId
    LEFT JOIN Transport.Stop D ON D.StopId = T.DropStopId
    LEFT JOIN Transport.Driver DR ON DR.DriverId = A.DriverId
    LEFT JOIN Staff.BasicInfo DS ON DS.StaffId = DR.StaffId
    WHERE T.StudentId = @StudentId AND T.Status = N'Active';
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Transport.FetchRouteChangeStudents', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchRouteChangeStudents AS SELECT 1'
GO
-- Active students for the office form (by name or admission number), with their current transport in one line.
ALTER PROCEDURE [Transport].[FetchRouteChangeStudents] ( @Search NVARCHAR(100) = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SET @Search = NULLIF(LTRIM(RTRIM(@Search)), N'');
    SELECT TOP 50 S.StudentId, LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.MiddleName + N' ', N''), ISNULL(S.LastName, N'')))) AS StudentName, S.AdmissionNo, S.Gender, S.PhotoPath,
           S.StudentType, CONCAT(CM.ClassName, N' - ', SM.SectionName) AS ClassSectionName,
           (SELECT CONCAT(R.RouteCode, N' · ', V.VehicleName, ISNULL(N' · ' + P.StopName, N''), ISNULL(N' / ' + D.StopName, N''))
            FROM Transport.StudentTransport T INNER JOIN Transport.Assignment A ON A.AssignmentId = T.AssignmentId INNER JOIN Transport.Route R ON R.RouteId = A.RouteId
            INNER JOIN Transport.Vehicle V ON V.VehicleId = A.VehicleId LEFT JOIN Transport.Stop P ON P.StopId = T.PickupStopId LEFT JOIN Transport.Stop D ON D.StopId = T.DropStopId
            WHERE T.StudentId = S.StudentId AND T.Status = N'Active') AS CurrentTransport
    FROM SchoolAcad.StudAdmnInfo S
    LEFT JOIN SchoolAcad.StudentClassEnrollment E ON E.StudentId = S.StudentId AND E.IsCurrent = 1
    LEFT JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = E.ClassSectionAllotmentId
    LEFT JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = CSA.ClassId
    LEFT JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CSA.SectionId
    WHERE S.IsActive = 1 AND S.StudentStatus = N'Active'
      AND (@Search IS NULL OR CONCAT(S.FirstName, N' ', S.LastName) LIKE N'%' + @Search + N'%' OR S.AdmissionNo LIKE N'%' + @Search + N'%')
    ORDER BY StudentName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Transport.FetchRouteChangeCounts', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchRouteChangeCounts AS SELECT 1'
GO
ALTER PROCEDURE [Transport].[FetchRouteChangeCounts]
AS
BEGIN
    SET NOCOUNT ON;
    EXEC Transport.ApplyDueRouteChanges;
    SELECT (SELECT COUNT(1) FROM Transport.RouteChangeRequest WHERE Status = N'Pending') AS Pending,
           (SELECT COUNT(1) FROM Transport.RouteChangeRequest WHERE Status = N'Pending' AND RaisedBy = N'Parent') AS FromParents,
           (SELECT COUNT(1) FROM Transport.RouteChangeRequest WHERE Status = N'Approved' AND Applied = 0 AND ApplyError IS NULL) AS Scheduled,
           (SELECT COUNT(1) FROM Transport.RouteChangeRequest WHERE Status = N'Approved' AND Applied = 0 AND ApplyError IS NOT NULL) AS Failed;
    SET NOCOUNT OFF;
END
GO

/*--------------------------------------------------------------------------------------------------- merge */
IF OBJECT_ID(N'Transport.MergeRouteChangeRequest', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.MergeRouteChangeRequest AS SELECT 1'
GO
-- Raises a request (a parent for their own child, or the office). Rules: an active student; one open request at a time;
-- Change / Stop need current transport, Start needs none; a Change must differ from what they have; the date is today to 60 days ahead.
ALTER PROCEDURE [Transport].[MergeRouteChangeRequest]
(
      @StudentId INT, @RequestType NVARCHAR(10), @RequestedAssignmentId INT = NULL, @RequestedPickupStopId INT = NULL, @RequestedDropStopId INT = NULL
    , @EffectiveFrom DATE, @Reason NVARCHAR(500), @NewAddress NVARCHAR(300) = NULL, @ContactNumber VARCHAR(15) = NULL, @RaisedBy NVARCHAR(10) = N'Office'
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @NewId INT = NULL OUTPUT, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @Check NVARCHAR(350), @CurAssign INT, @CurPick INT, @CurDrop INT, @Today DATE = CAST(GETDATE() AS DATE);
    SET @Reason = LTRIM(RTRIM(ISNULL(@Reason, N''))); SET @NewAddress = NULLIF(LTRIM(RTRIM(@NewAddress)), N'');
    SET @ContactNumber = NULLIF(REPLACE(REPLACE(LTRIM(RTRIM(@ContactNumber)), ' ', ''), '-', ''), '');
    IF @RequestType = N'Stop' BEGIN SET @RequestedAssignmentId = NULL; SET @RequestedPickupStopId = NULL; SET @RequestedDropStopId = NULL; END
    IF ISNULL(@RequestType, N'') NOT IN (N'Change', N'Start', N'Stop') BEGIN SET @Result = N'Choose what you want: change the route / stop, start using the bus, or stop using it.'; RETURN 1; END
    IF ISNULL(@RaisedBy, N'') NOT IN (N'Parent', N'Office') SET @RaisedBy = N'Office';
    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.StudAdmnInfo WHERE StudentId = @StudentId AND IsActive = 1 AND StudentStatus = N'Active') BEGIN SET @Result = N'Choose an active student.'; RETURN 1; END
    IF @EffectiveFrom IS NULL BEGIN SET @Result = N'Choose the date it should start from.'; RETURN 1; END
    IF @EffectiveFrom < @Today BEGIN SET @Result = N'The date cannot be in the past.'; RETURN 1; END
    IF @EffectiveFrom > DATEADD(DAY, 60, @Today) BEGIN SET @Result = N'The date can be at most 60 days ahead.'; RETURN 1; END
    IF LEN(@Reason) < 3 BEGIN SET @Result = N'Write the reason (e.g. we moved house).'; RETURN 1; END
    IF @ContactNumber IS NOT NULL AND (@ContactNumber LIKE '%[^0-9+]%' OR LEN(@ContactNumber) NOT BETWEEN 10 AND 15) BEGIN SET @Result = N'Contact number: 10 to 15 digits.'; RETURN 1; END
    EXEC Transport.CheckRouteRequest @RequestType, @RequestedAssignmentId, @RequestedPickupStopId, @RequestedDropStopId, @Result = @Check OUTPUT;
    IF @Check <> N'' BEGIN SET @Result = @Check; RETURN 1; END

    BEGIN TRAN;
    IF EXISTS (SELECT 1 FROM Transport.RouteChangeRequest WITH (UPDLOCK, HOLDLOCK) WHERE StudentId = @StudentId AND (Status = N'Pending' OR (Status = N'Approved' AND Applied = 0)))
    BEGIN ROLLBACK; SET @Result = N'There is already an open request for this student. Wait for it, or cancel it first.'; RETURN 1; END
    SELECT @CurAssign = AssignmentId, @CurPick = PickupStopId, @CurDrop = DropStopId FROM Transport.StudentTransport WHERE StudentId = @StudentId AND Status = N'Active';
    IF @RequestType IN (N'Change', N'Stop') AND @CurAssign IS NULL BEGIN ROLLBACK; SET @Result = N'The student does not use school transport now. Ask to start using it instead.'; RETURN 1; END
    IF @RequestType = N'Start' AND @CurAssign IS NOT NULL BEGIN ROLLBACK; SET @Result = N'The student already uses school transport. Ask for a change instead.'; RETURN 1; END
    IF @RequestType = N'Change' AND @CurAssign = @RequestedAssignmentId AND ISNULL(@CurPick, 0) = ISNULL(@RequestedPickupStopId, 0) AND ISNULL(@CurDrop, 0) = ISNULL(@RequestedDropStopId, 0)
    BEGIN ROLLBACK; SET @Result = N'This is the same route and stops as now. Choose what should change.'; RETURN 1; END
    INSERT INTO Transport.RouteChangeRequest (StudentId, RequestType, CurrentAssignmentId, CurrentPickupStopId, CurrentDropStopId, RequestedAssignmentId, RequestedPickupStopId,
                                             RequestedDropStopId, EffectiveFrom, Reason, NewAddress, ContactNumber, RaisedBy, CreatedUserId, LoginId)
    VALUES (@StudentId, @RequestType, @CurAssign, @CurPick, @CurDrop, @RequestedAssignmentId, @RequestedPickupStopId, @RequestedDropStopId, @EffectiveFrom, @Reason,
            @NewAddress, @ContactNumber, @RaisedBy, @CreatedUserId, @LoginId);
    SET @NewId = SCOPE_IDENTITY();
    COMMIT;
    SET @Result = N'Request sent to the transport office.';
    RETURN 0;
END
GO

IF OBJECT_ID(N'Transport.MergeRouteChangeStatus', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.MergeRouteChangeStatus AS SELECT 1'
GO
-- Approve (applied now when the date has come, else on that date), Reject (reason needed), Cancel (pending, or approved and not
-- applied yet; @StudentId set = a parent cancelling their own pending request), Retry (an approved one that could not be applied).
ALTER PROCEDURE [Transport].[MergeRouteChangeStatus]
(
      @RequestId INT, @Action NVARCHAR(10), @Remarks NVARCHAR(500) = NULL, @StudentId INT = NULL
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @Status NVARCHAR(20), @Applied BIT, @Owner INT, @From DATE, @Type NVARCHAR(10), @Assign INT, @Rc INT, @R NVARCHAR(350), @Seats TINYINT, @Used INT;
    SET @Remarks = NULLIF(LTRIM(RTRIM(@Remarks)), N'');
    BEGIN TRAN;
    SELECT @Status = Status, @Applied = Applied, @Owner = StudentId, @From = EffectiveFrom, @Type = RequestType, @Assign = RequestedAssignmentId
    FROM Transport.RouteChangeRequest WITH (UPDLOCK, HOLDLOCK) WHERE RequestId = @RequestId;
    IF @Status IS NULL OR (@StudentId IS NOT NULL AND @Owner <> @StudentId) BEGIN ROLLBACK; SET @Result = N'Request not found.'; RETURN 1; END
    IF @StudentId IS NOT NULL AND @Action <> N'Cancel' BEGIN ROLLBACK; SET @Result = N'Only the transport office decides on requests.'; RETURN 1; END

    IF @Action = N'Cancel'
    BEGIN
        IF NOT (@Status = N'Pending' OR (@Status = N'Approved' AND @Applied = 0 AND @StudentId IS NULL))
        BEGIN ROLLBACK; SET @Result = CASE WHEN @StudentId IS NOT NULL THEN N'Only a request that is still pending can be cancelled. Call the transport office.' ELSE N'Only a pending request, or an approved one not applied yet, can be cancelled.' END; RETURN 1; END
        UPDATE Transport.RouteChangeRequest SET Status = N'Cancelled', DecisionRemarks = COALESCE(@Remarks, DecisionRemarks), ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId WHERE RequestId = @RequestId;
        COMMIT; SET @Result = N'Request cancelled.'; RETURN 0;
    END
    IF @Action = N'Reject'
    BEGIN
        IF @Status <> N'Pending' BEGIN ROLLBACK; SET @Result = CONCAT(N'This request is already ', LOWER(@Status), N'.'); RETURN 1; END
        IF @Remarks IS NULL BEGIN ROLLBACK; SET @Result = N'Give the reason for rejecting (the parent sees it).'; RETURN 1; END
        UPDATE Transport.RouteChangeRequest SET Status = N'Rejected', DecidedUserId = @CreatedUserId, DecidedDateTime = GETDATE(), DecisionRemarks = @Remarks,
               ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId WHERE RequestId = @RequestId;
        COMMIT; SET @Result = N'Request rejected.'; RETURN 0;
    END
    IF @Action IN (N'Approve', N'Retry')
    BEGIN
        IF @Action = N'Approve' AND @Status <> N'Pending' BEGIN ROLLBACK; SET @Result = CONCAT(N'This request is already ', LOWER(@Status), N'.'); RETURN 1; END
        IF @Action = N'Retry' AND NOT (@Status = N'Approved' AND @Applied = 0) BEGIN ROLLBACK; SET @Result = N'Only an approved request that is not applied yet can be tried again.'; RETURN 1; END
        IF @Type <> N'Stop'
        BEGIN
            SELECT @Seats = V.SeatingCapacity FROM Transport.Assignment A INNER JOIN Transport.Vehicle V ON V.VehicleId = A.VehicleId WHERE A.AssignmentId = @Assign AND A.IsActive = 1;
            IF @Seats IS NULL BEGIN ROLLBACK; SET @Result = N'The requested bus run is no longer active.'; RETURN 1; END
            SELECT @Used = COUNT(1) FROM Transport.StudentTransport WHERE AssignmentId = @Assign AND Status = N'Active' AND StudentId <> @Owner;
            IF @Used >= @Seats BEGIN ROLLBACK; SET @Result = CONCAT(N'The requested bus is full (', @Seats, N' seats). Reject the request or free a seat first.'); RETURN 1; END
        END
        UPDATE Transport.RouteChangeRequest SET Status = N'Approved', ApplyError = NULL,
               DecidedUserId = CASE WHEN @Action = N'Approve' THEN @CreatedUserId ELSE DecidedUserId END,
               DecidedDateTime = CASE WHEN @Action = N'Approve' THEN GETDATE() ELSE DecidedDateTime END,
               DecisionRemarks = CASE WHEN @Action = N'Approve' THEN @Remarks ELSE DecisionRemarks END,
               ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE RequestId = @RequestId;
        IF @From <= CAST(GETDATE() AS DATE)
        BEGIN
            EXEC @Rc = Transport.ApplyRouteChange @RequestId = @RequestId, @CreatedUserId = @CreatedUserId, @LoginId = @LoginId, @Result = @R OUTPUT;
            IF @Rc <> 0 BEGIN ROLLBACK; SET @Result = @R; RETURN 1; END
            COMMIT; SET @Result = N'Request approved and the student''s transport is changed from today.'; RETURN 0;
        END
        COMMIT; SET @Result = CONCAT(N'Request approved. It will be applied on ', FORMAT(@From, N'dd/MM/yyyy'), N'.'); RETURN 0;
    END
    ROLLBACK; SET @Result = N'Unknown action.'; RETURN 1;
END
GO
