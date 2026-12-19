/*=========================================================================================================
  Transport pickup status (approved 2026-12-18, "User Suggestions – Additional Features", item 2).
    - Transport.TripBoarding: for a running phone trip (Transport.GpsTrip), the driver marks each student of the
      route at their stop. Morning run (pickup stop): PickedUp / Missed (not picked up). Evening run (drop stop):
      Dropped / Missed (not on the bus). No row = Waiting. One row per trip and student; a mark can be changed
      while the trip runs (and by the office the same day).
    - The trip's students are those with an active Transport.StudentTransport on the trip's assignment that day.
    - Missed marks are the "not picked up" alerts: the Transport Admin's bell (FetchBoardingAlerts) and the
      student's My Transport screen and bell (FetchMyBoarding). The student sees the bus's progress stop by stop
      (counts only, no other student's name).
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

IF OBJECT_ID(N'Transport.TripBoarding', N'U') IS NULL
    CREATE TABLE Transport.TripBoarding
    (
        TripBoardingId      INT             NOT NULL   IDENTITY(1,1),
        TripId              INT             NOT NULL,
        StudentId           INT             NOT NULL,
        StopId              INT             NOT NULL,
        Status              NVARCHAR(10)    NOT NULL,      -- PickedUp / Dropped / Missed
        MarkedAt            DATETIME        NOT NULL   DEFAULT GETDATE(),
        Note                NVARCHAR(200)   NULL,
        ByOffice            BIT             NOT NULL   DEFAULT 0,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL   DEFAULT 0,
        CONSTRAINT  PK__TripBoarding                PRIMARY KEY (TripBoardingId),
        CONSTRAINT  UK__TripBoarding__TripStudent   UNIQUE (TripId, StudentId),
        CONSTRAINT  CK__TripBoarding__Status        CHECK (Status IN (N'PickedUp', N'Dropped', N'Missed')),
        CONSTRAINT  FK__TripBoarding__Trip          FOREIGN KEY (TripId) REFERENCES Transport.GpsTrip(TripId),
        CONSTRAINT  FK__TripBoarding__Student       FOREIGN KEY (StudentId) REFERENCES SchoolAcad.StudAdmnInfo(StudentId),
        CONSTRAINT  FK__TripBoarding__Stop          FOREIGN KEY (StopId) REFERENCES Transport.Stop(StopId)
    );
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX__TripBoarding__Student' AND object_id = OBJECT_ID(N'Transport.TripBoarding'))
    CREATE NONCLUSTERED INDEX IX__TripBoarding__Student ON Transport.TripBoarding (StudentId, MarkedAt);
GO

/*-------------------------------------------------------------------------------- the students of a trip */
IF OBJECT_ID(N'Transport.FetchTripBoarding', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchTripBoarding AS SELECT 1'
GO
-- Every student of the trip at their stop (pickup in the morning, drop in the evening), in stop order, with the mark.
-- @StaffId (a driver) limits it to that driver's own trip; NULL = office.
ALTER PROCEDURE [Transport].[FetchTripBoarding] ( @TripId INT, @StaffId INT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT T.TripId, T.Session, T.TripDate, T.StartedAt, T.EndedAt,
           ST.StudentId, LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.MiddleName + N' ', N''), ISNULL(S.LastName, N'')))) AS StudentName,
           S.AdmissionNo, S.Gender, S.PhotoPath, E.RollNo, CONCAT(CM.ClassName, N' - ', SM.SectionName) AS ClassSectionName,
           P.StopId, P.StopName, P.StopOrder, CASE WHEN T.Session = N'Morning' THEN P.MorningTime ELSE P.EveningTime END AS StopTime,
           ISNULL(B.Status, N'Waiting') AS BoardingStatus, B.MarkedAt, B.Note, B.ByOffice
    FROM Transport.GpsTrip T
    INNER JOIN Transport.Driver D ON D.DriverId = T.DriverId
    INNER JOIN Transport.StudentTransport ST ON ST.AssignmentId = T.AssignmentId AND ST.Status = N'Active'
           AND ST.FromDate <= T.TripDate AND (ST.ToDate IS NULL OR ST.ToDate >= T.TripDate)
    INNER JOIN Transport.Stop P ON P.StopId = CASE WHEN T.Session = N'Morning' THEN ST.PickupStopId ELSE ST.DropStopId END
    INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = ST.StudentId
    LEFT JOIN SchoolAcad.StudentClassEnrollment E ON E.StudentId = S.StudentId AND E.IsCurrent = 1
    LEFT JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = E.ClassSectionAllotmentId
    LEFT JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = CSA.ClassId
    LEFT JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CSA.SectionId
    LEFT JOIN Transport.TripBoarding B ON B.TripId = T.TripId AND B.StudentId = ST.StudentId
    WHERE T.TripId = @TripId AND (@StaffId IS NULL OR D.StaffId = @StaffId)
    ORDER BY CASE WHEN T.Session = N'Morning' THEN P.StopOrder ELSE -P.StopOrder END, StudentName;
    SET NOCOUNT OFF;
END
GO

/*-------------------------------------------------------------------------------------------------- marking */
IF OBJECT_ID(N'Transport.MergeTripBoarding', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.MergeTripBoarding AS SELECT 1'
GO
-- Marks one student of a trip: PickedUp / Dropped / Missed, or Waiting to clear the mark.
-- The driver (@StaffId) marks only on their own running trip; the office (@ByOffice = 1) also on a trip of today that has ended.
ALTER PROCEDURE [Transport].[MergeTripBoarding]
(
      @TripId INT, @StudentId INT, @Status NVARCHAR(10), @Note NVARCHAR(200) = NULL, @StaffId INT = NULL, @ByOffice BIT = 0
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Session NVARCHAR(10), @TripDate DATE, @EndedAt DATETIME, @DriverStaff INT, @StopId INT;
    SELECT @Session = T.Session, @TripDate = T.TripDate, @EndedAt = T.EndedAt, @DriverStaff = D.StaffId
    FROM Transport.GpsTrip T INNER JOIN Transport.Driver D ON D.DriverId = T.DriverId WHERE T.TripId = @TripId;
    IF @Session IS NULL BEGIN SET @Result = N'Trip not found.'; RETURN 1; END
    IF ISNULL(@ByOffice, 0) = 0 AND (@StaffId IS NULL OR @DriverStaff <> @StaffId) BEGIN SET @Result = N'This is not your trip.'; RETURN 1; END
    IF ISNULL(@ByOffice, 0) = 0 AND @EndedAt IS NOT NULL BEGIN SET @Result = N'The trip has ended. Ask the transport office to correct the mark.'; RETURN 1; END
    IF @ByOffice = 1 AND @TripDate <> CAST(GETDATE() AS DATE) BEGIN SET @Result = N'Only today''s trips can be changed.'; RETURN 1; END
    IF @Status NOT IN (N'PickedUp', N'Dropped', N'Missed', N'Waiting')
       OR (@Session = N'Morning' AND @Status = N'Dropped') OR (@Session = N'Evening' AND @Status = N'PickedUp')
    BEGIN SET @Result = N'Choose Picked up / Not picked up (morning) or Dropped / Not on the bus (evening).'; RETURN 1; END
    SELECT @StopId = CASE WHEN @Session = N'Morning' THEN ST.PickupStopId ELSE ST.DropStopId END
    FROM Transport.GpsTrip T
    INNER JOIN Transport.StudentTransport ST ON ST.AssignmentId = T.AssignmentId AND ST.Status = N'Active'
           AND ST.FromDate <= T.TripDate AND (ST.ToDate IS NULL OR ST.ToDate >= T.TripDate)
    WHERE T.TripId = @TripId AND ST.StudentId = @StudentId;
    IF @StopId IS NULL BEGIN SET @Result = N'This student does not travel on this run.'; RETURN 1; END

    IF @Status = N'Waiting'
    BEGIN
        DELETE FROM Transport.TripBoarding WHERE TripId = @TripId AND StudentId = @StudentId;
        SET @Result = N'Mark cleared.';
        RETURN 0;
    END
    IF EXISTS (SELECT 1 FROM Transport.TripBoarding WHERE TripId = @TripId AND StudentId = @StudentId)
        UPDATE Transport.TripBoarding SET Status = @Status, StopId = @StopId, Note = NULLIF(LTRIM(RTRIM(@Note)), N''), MarkedAt = GETDATE(), ByOffice = ISNULL(@ByOffice, 0),
               ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE TripId = @TripId AND StudentId = @StudentId;
    ELSE
        INSERT INTO Transport.TripBoarding (TripId, StudentId, StopId, Status, Note, ByOffice, CreatedUserId, LoginId)
        VALUES (@TripId, @StudentId, @StopId, @Status, NULLIF(LTRIM(RTRIM(@Note)), N''), ISNULL(@ByOffice, 0), @CreatedUserId, @LoginId);
    SET @Result = CASE @Status WHEN N'PickedUp' THEN N'Picked up.' WHEN N'Dropped' THEN N'Dropped.' ELSE N'Marked as not picked up. The transport office and the student are told.' END;
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*--------------------------------------------------------------------------------------- office alerts */
IF OBJECT_ID(N'Transport.FetchBoardingAlerts', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchBoardingAlerts AS SELECT 1'
GO
-- Students marked "not picked up / not on the bus" on a day (the Transport Admin's alerts), latest first.
ALTER PROCEDURE [Transport].[FetchBoardingAlerts] ( @Date DATE = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SET @Date = ISNULL(@Date, CAST(GETDATE() AS DATE));
    SELECT B.TripBoardingId, B.TripId, T.Session, T.TripDate, B.StudentId,
           LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.MiddleName + N' ', N''), ISNULL(S.LastName, N'')))) AS StudentName,
           S.AdmissionNo, S.Gender, S.PhotoPath, CONCAT(CM.ClassName, N' - ', SM.SectionName) AS ClassSectionName,
           P.StopName, R.RouteCode, R.RouteName, V.VehicleName, V.RegistrationNo, B.MarkedAt, B.Note
    FROM Transport.TripBoarding B
    INNER JOIN Transport.GpsTrip T ON T.TripId = B.TripId
    INNER JOIN Transport.Stop P ON P.StopId = B.StopId
    INNER JOIN Transport.Route R ON R.RouteId = P.RouteId
    INNER JOIN Transport.Vehicle V ON V.VehicleId = T.VehicleId
    INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = B.StudentId
    LEFT JOIN SchoolAcad.StudentClassEnrollment E ON E.StudentId = S.StudentId AND E.IsCurrent = 1
    LEFT JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = E.ClassSectionAllotmentId
    LEFT JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = CSA.ClassId
    LEFT JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CSA.SectionId
    WHERE B.Status = N'Missed' AND T.TripDate = @Date
    ORDER BY B.MarkedAt DESC;
    SET NOCOUNT OFF;
END
GO

/*--------------------------------------------------------------------------------------- the student's day */
IF OBJECT_ID(N'Transport.FetchMyBoarding', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchMyBoarding AS SELECT 1'
GO
-- The student's trips of a day: their stop, their status, and the bus's progress (stops already done before theirs).
-- Result 2: per stop of each of those trips, counts only (no names): students, picked up / dropped, not picked up.
ALTER PROCEDURE [Transport].[FetchMyBoarding] ( @StudentId INT, @Date DATE = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SET @Date = ISNULL(@Date, CAST(GETDATE() AS DATE));
    SELECT T.TripId, T.Session, T.TripDate, T.StartedAt, T.EndedAt, T.LastPingAt, V.VehicleName, V.RegistrationNo, R.RouteCode, R.RouteName,
           P.StopId, P.StopName, P.StopOrder, CASE WHEN T.Session = N'Morning' THEN P.MorningTime ELSE P.EveningTime END AS StopTime,
           ISNULL(B.Status, N'Waiting') AS BoardingStatus, B.MarkedAt, B.Note
    FROM Transport.GpsTrip T
    INNER JOIN Transport.StudentTransport ST ON ST.AssignmentId = T.AssignmentId AND ST.StudentId = @StudentId AND ST.Status = N'Active'
           AND ST.FromDate <= T.TripDate AND (ST.ToDate IS NULL OR ST.ToDate >= T.TripDate)
    INNER JOIN Transport.Stop P ON P.StopId = CASE WHEN T.Session = N'Morning' THEN ST.PickupStopId ELSE ST.DropStopId END
    INNER JOIN Transport.Route R ON R.RouteId = P.RouteId
    INNER JOIN Transport.Vehicle V ON V.VehicleId = T.VehicleId
    LEFT JOIN Transport.TripBoarding B ON B.TripId = T.TripId AND B.StudentId = @StudentId
    WHERE T.TripDate = @Date
    ORDER BY T.StartedAt DESC;

    SELECT T.TripId, P.StopId, P.StopName, P.StopOrder, COUNT(1) AS Students,
           SUM(CASE WHEN B.Status IN (N'PickedUp', N'Dropped') THEN 1 ELSE 0 END) AS Done,
           SUM(CASE WHEN B.Status = N'Missed' THEN 1 ELSE 0 END) AS Missed
    FROM Transport.GpsTrip T
    INNER JOIN Transport.StudentTransport ME ON ME.AssignmentId = T.AssignmentId AND ME.StudentId = @StudentId AND ME.Status = N'Active'
           AND ME.FromDate <= T.TripDate AND (ME.ToDate IS NULL OR ME.ToDate >= T.TripDate)
    INNER JOIN Transport.StudentTransport ST ON ST.AssignmentId = T.AssignmentId AND ST.Status = N'Active'
           AND ST.FromDate <= T.TripDate AND (ST.ToDate IS NULL OR ST.ToDate >= T.TripDate)
    INNER JOIN Transport.Stop P ON P.StopId = CASE WHEN T.Session = N'Morning' THEN ST.PickupStopId ELSE ST.DropStopId END
    LEFT JOIN Transport.TripBoarding B ON B.TripId = T.TripId AND B.StudentId = ST.StudentId
    WHERE T.TripDate = @Date
    GROUP BY T.TripId, T.Session, P.StopId, P.StopName, P.StopOrder
    ORDER BY T.TripId, CASE WHEN T.Session = N'Morning' THEN P.StopOrder ELSE -P.StopOrder END;
    SET NOCOUNT OFF;
END
GO
