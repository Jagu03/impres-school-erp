/*=========================================================================================================
  Hostel Management: bed reservations (Bed Availability) and the Hostel Students screen.
  Reservation: a free bed is held for an admitted student or a named new admission until a date (at most 90 days ahead).
  Only that student can be given the bed while it is reserved (Hostel.CheckBedFor); allocating the student closes it;
  past its date it no longer holds the bed. Released / used reservations are kept as history.
  Hostel Students: current residents with gate status (in / out / overdue), leave today and days stayed; per student the
  stays, gate movements, hostel leave and roommates.
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

/*------------------------------------------------------------------------------------------- reservations */
IF OBJECT_ID(N'Hostel.FetchBedReservations', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.FetchBedReservations AS SELECT 1'
GO
-- Reservations with bed, student and who made / closed them. @ActiveOnly = 1: holding a bed now.
ALTER PROCEDURE [Hostel].[FetchBedReservations] ( @ActiveOnly BIT = 0, @HostelId SMALLINT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Today DATE = CAST(GETDATE() AS DATE);
    SELECT R.ReservationId, R.BedId, D.BedNo, D.RoomNo, D.BlockFloor, D.HostelId, D.HostelName, D.RoomTypeName, R.StudentId, S.StudentName, S.AdmissionNo, S.ClassSectionName,
           S.Gender, S.PhotoPath, COALESCE(S.StudentName, R.ReservedFor) AS ReservedForName, R.ReservedFor, R.ReservedUntil, R.Reason,
           CASE WHEN R.Status = N'Active' AND R.ReservedUntil < @Today THEN N'Expired' ELSE R.Status END AS Status,
           DATEDIFF(DAY, @Today, R.ReservedUntil) AS DaysLeft, R.ClosedRemarks, R.ClosedDateTime, CU.DisplayName AS CreatedByName, R.CreatedDateTime, XU.DisplayName AS ClosedByName
    FROM Hostel.BedReservation R
    INNER JOIN Hostel.BedDetail D ON D.BedId = R.BedId
    LEFT JOIN Hostel.StudentBasic S ON S.StudentId = R.StudentId
    LEFT JOIN HR.Users CU ON CU.UserId = R.CreatedUserId
    LEFT JOIN HR.Users XU ON XU.UserId = R.ClosedUserId
    WHERE (@ActiveOnly = 0 OR (R.Status = N'Active' AND R.ReservedUntil >= @Today)) AND (@HostelId IS NULL OR D.HostelId = @HostelId)
    ORDER BY CASE WHEN R.Status = N'Active' AND R.ReservedUntil >= @Today THEN 0 ELSE 1 END, R.ReservedUntil, R.ReservationId DESC;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Hostel.MergeBedReservation', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.MergeBedReservation AS SELECT 1'
GO
-- Reserves a free bed. Either @StudentId (an active student without a bed, of the hostel's gender) or @ReservedFor (a name).
ALTER PROCEDURE [Hostel].[MergeBedReservation]
(
      @BedId INT, @StudentId INT = NULL, @ReservedFor NVARCHAR(100) = NULL, @ReservedUntil DATE, @Reason NVARCHAR(300) = NULL
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @Today DATE = CAST(GETDATE() AS DATE), @Type NVARCHAR(10), @RoomStatus NVARCHAR(20), @Ok BIT, @Gender NVARCHAR(10), @Name NVARCHAR(200);
    SET @ReservedFor = NULLIF(LTRIM(RTRIM(@ReservedFor)), N''); SET @Reason = NULLIF(LTRIM(RTRIM(@Reason)), N'');
    IF @StudentId IS NULL AND (@ReservedFor IS NULL OR LEN(@ReservedFor) < 3) BEGIN SET @Result = N'Choose the student, or type the name of the person the bed is for.'; RETURN 1; END
    IF @ReservedUntil IS NULL OR @ReservedUntil < @Today BEGIN SET @Result = N'Reserved until must be today or later.'; RETURN 1; END
    IF @ReservedUntil > DATEADD(DAY, 90, @Today) BEGIN SET @Result = N'A bed can be reserved for at most 90 days.'; RETURN 1; END
    SELECT @Type = HostelType, @RoomStatus = StoredRoomStatus, @Ok = CASE WHEN BedActive = 1 AND RoomActive = 1 AND HostelActive = 1 THEN 1 ELSE 0 END
    FROM Hostel.BedDetail WHERE BedId = @BedId;
    IF ISNULL(@Ok, 0) = 0 BEGIN SET @Result = N'This bed is not available (inactive room or hostel).'; RETURN 1; END
    IF @RoomStatus = N'Maintenance' BEGIN SET @Result = N'This room is under maintenance.'; RETURN 1; END
    IF @StudentId IS NOT NULL
    BEGIN
        SELECT @Gender = Gender, @Name = LTRIM(RTRIM(CONCAT(FirstName, N' ', ISNULL(LastName, N'')))) FROM SchoolAcad.StudAdmnInfo WHERE StudentId = @StudentId AND IsActive = 1 AND StudentStatus = N'Active';
        IF @Name IS NULL BEGIN SET @Result = N'Choose an active student.'; RETURN 1; END
        IF @Gender = N'Male' AND @Type <> N'Boys' BEGIN SET @Result = N'A boy can only have a bed in a Boys'' hostel.'; RETURN 1; END
        IF @Gender = N'Female' AND @Type <> N'Girls' BEGIN SET @Result = N'A girl can only have a bed in a Girls'' hostel.'; RETURN 1; END
        SET @ReservedFor = NULL;
    END

    BEGIN TRAN;
    -- reservations past their date are closed first, so the bed / student can be reserved again
    UPDATE Hostel.BedReservation SET Status = N'Released', ClosedRemarks = N'Expired', ClosedDateTime = GETDATE()
    WHERE Status = N'Active' AND ReservedUntil < @Today AND (BedId = @BedId OR StudentId = @StudentId);
    IF EXISTS (SELECT 1 FROM Hostel.StudentAllocation WITH (UPDLOCK, HOLDLOCK) WHERE BedId = @BedId AND Status = N'Allocated')
    BEGIN ROLLBACK; SET @Result = N'This bed is occupied.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM Hostel.BedReservation WITH (UPDLOCK, HOLDLOCK) WHERE BedId = @BedId AND Status = N'Active')
    BEGIN ROLLBACK; SET @Result = N'This bed is already reserved. Release that reservation first.'; RETURN 1; END
    IF @StudentId IS NOT NULL AND EXISTS (SELECT 1 FROM Hostel.StudentAllocation WHERE StudentId = @StudentId AND Status = N'Allocated')
    BEGIN ROLLBACK; SET @Result = CONCAT(@Name, N' already has a hostel bed. Use Transfer in Student Room Allocation.'); RETURN 1; END
    IF @StudentId IS NOT NULL AND EXISTS (SELECT 1 FROM Hostel.BedReservation WITH (UPDLOCK, HOLDLOCK) WHERE StudentId = @StudentId AND Status = N'Active')
    BEGIN ROLLBACK; SET @Result = CONCAT(@Name, N' already has a bed reserved. Release it first.'); RETURN 1; END
    INSERT INTO Hostel.BedReservation (BedId, StudentId, ReservedFor, ReservedUntil, Reason, CreatedUserId, LoginId)
    VALUES (@BedId, @StudentId, @ReservedFor, @ReservedUntil, @Reason, @CreatedUserId, @LoginId);
    COMMIT;
    SET @Result = CONCAT(N'Bed reserved for ', COALESCE(@Name, @ReservedFor), N' until ', FORMAT(@ReservedUntil, N'dd/MM/yyyy'), N'.');
    RETURN 0;
END
GO

IF OBJECT_ID(N'Hostel.MergeBedReservationRelease', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.MergeBedReservationRelease AS SELECT 1'
GO
-- Frees a reserved bed (kept in the history with the remarks).
ALTER PROCEDURE [Hostel].[MergeBedReservationRelease] ( @ReservationId INT, @Remarks NVARCHAR(300) = NULL, @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE Hostel.BedReservation SET Status = N'Released', ClosedRemarks = COALESCE(NULLIF(LTRIM(RTRIM(@Remarks)), N''), N'Released'), ClosedUserId = @CreatedUserId, ClosedDateTime = GETDATE()
    WHERE ReservationId = @ReservationId AND Status = N'Active';
    IF @@ROWCOUNT = 0 BEGIN SET @Result = N'Reservation not found or already closed.'; RETURN 1; END
    SET @Result = N'Reservation released: the bed is free.';
    RETURN 0;
END
GO

/*---------------------------------------------------------------------------------------- hostel students */
IF OBJECT_ID(N'Hostel.FetchResidents', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.FetchResidents AS SELECT 1'
GO
-- Students staying in a hostel now with room, gate status (In / Out / Overdue with the times), leave today, days stayed and roommates.
-- EXEC Hostel.FetchResidents @HostelId = NULL
ALTER PROCEDURE [Hostel].[FetchResidents] ( @HostelId SMALLINT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Now DATETIME = GETDATE(), @Today DATE = CAST(GETDATE() AS DATE);
    SELECT A.AllocationId, A.StudentId, S.StudentName, S.AdmissionNo, S.Gender, S.PhotoPath, S.ClassName, S.ClassSectionName, S.RollNo,
           D.HostelId, D.HostelName, D.HostelType, D.BlockFloor, D.HostelRoomId, D.RoomNo, A.BedId, D.BedNo, D.RoomTypeName, D.RoomCapacity,
           A.CheckInDate, DATEDIFF(DAY, A.CheckInDate, @Today) AS DaysStayed, A.Remarks,
           (SELECT COUNT(1) - 1 FROM Hostel.StudentAllocation X INNER JOIN Hostel.Bed B ON B.BedId = X.BedId WHERE X.Status = N'Allocated' AND B.HostelRoomId = D.HostelRoomId) AS Roommates,
           M.MovementId, M.Purpose AS OutPurpose, M.OutTime, M.ExpectedReturn,
           CASE WHEN M.MovementId IS NULL THEN N'In' WHEN M.ExpectedReturn IS NOT NULL AND M.ExpectedReturn < @Now THEN N'Overdue' ELSE N'Out' END AS GateStatus,
           LI.InTime AS LastInTime, LI.OutTime AS LastOutTime,
           LV.StudentLeaveId, LV.FromDateTime AS LeaveFrom, LV.ToDateTime AS LeaveTo
    FROM Hostel.StudentAllocation A
    INNER JOIN Hostel.StudentBasic S ON S.StudentId = A.StudentId
    INNER JOIN Hostel.BedDetail D ON D.BedId = A.BedId
    OUTER APPLY (SELECT TOP 1 MovementId, Purpose, OutTime, ExpectedReturn FROM Hostel.StudentMovement WHERE StudentId = A.StudentId AND InTime IS NULL ORDER BY OutTime DESC) M
    OUTER APPLY (SELECT TOP 1 OutTime, InTime FROM Hostel.StudentMovement WHERE StudentId = A.StudentId AND InTime IS NOT NULL ORDER BY InTime DESC) LI
    OUTER APPLY (SELECT TOP 1 StudentLeaveId, FromDateTime, ToDateTime FROM Hostel.StudentLeave
                 WHERE StudentId = A.StudentId AND Status = N'Approved' AND FromDateTime < DATEADD(DAY, 1, @Today) AND ToDateTime >= @Today ORDER BY FromDateTime) LV
    WHERE A.Status = N'Allocated' AND (@HostelId IS NULL OR D.HostelId = @HostelId)
    ORDER BY D.HostelName, D.BlockFloor, D.RoomNo, D.BedNo;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Hostel.FetchStudentMovements', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.FetchStudentMovements AS SELECT 1'
GO
-- The last 15 times a student went out through the hostel gate.
ALTER PROCEDURE [Hostel].[FetchStudentMovements] ( @StudentId INT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT TOP 15 M.MovementId, M.Purpose, M.OutTime, M.ExpectedReturn, M.InTime, M.Remarks, H.HostelName, UO.DisplayName AS OutByName, UI.DisplayName AS InByName,
           CASE WHEN M.InTime IS NOT NULL THEN N'Returned' WHEN M.ExpectedReturn IS NOT NULL AND M.ExpectedReturn < GETDATE() THEN N'Overdue' ELSE N'Out' END AS GateStatus,
           CASE WHEN M.InTime IS NOT NULL AND M.ExpectedReturn IS NOT NULL AND M.InTime > M.ExpectedReturn THEN DATEDIFF(MINUTE, M.ExpectedReturn, M.InTime) END AS LateMinutes
    FROM Hostel.StudentMovement M
    INNER JOIN Hostel.HostelMaster H ON H.HostelId = M.HostelId
    LEFT JOIN HR.Users UO ON UO.UserId = M.OutUserId
    LEFT JOIN HR.Users UI ON UI.UserId = M.InUserId
    WHERE M.StudentId = @StudentId
    ORDER BY M.OutTime DESC;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Hostel.FetchRoommates', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.FetchRoommates AS SELECT 1'
GO
-- The other students in the same room now.
ALTER PROCEDURE [Hostel].[FetchRoommates] ( @StudentId INT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT S.StudentId, S.StudentName, S.AdmissionNo, S.ClassSectionName, S.Gender, S.PhotoPath, D.BedNo, A.CheckInDate
    FROM Hostel.StudentAllocation Me
    INNER JOIN Hostel.Bed MB ON MB.BedId = Me.BedId
    INNER JOIN Hostel.Bed B ON B.HostelRoomId = MB.HostelRoomId
    INNER JOIN Hostel.StudentAllocation A ON A.BedId = B.BedId AND A.Status = N'Allocated' AND A.StudentId <> Me.StudentId
    INNER JOIN Hostel.StudentBasic S ON S.StudentId = A.StudentId
    INNER JOIN Hostel.BedDetail D ON D.BedId = A.BedId
    WHERE Me.StudentId = @StudentId AND Me.Status = N'Allocated'
    ORDER BY D.BedNo;
    SET NOCOUNT OFF;
END
GO
