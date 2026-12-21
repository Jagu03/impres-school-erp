/*  44_HostelNotifications.sql  (run on every school database; safe to re-run)

    Hostel notifications for parents (User Notification Requirements, item 2): when a hostel student asks for leave,
    and when the warden approves or rejects it, the parent sees a notice in "My Alerts" (student login) and in its bell.
    Check-in / check-out notices for parents already exist (25_HostelParentAlert.sql: Out / In / Late).
    Staff (warden, admin) see check-in / check-out and leave in the bell from the gate register and the leave list.

    - Hostel.ParentAlert accepts AlertType 'Leave'
    - Hostel.MakeLeaveParentAlerts builds the leave notices (RefKey L:<id>:P / :A / :R, one per step)
    - Hostel.MakeParentAlerts calls it (same body as before plus that call)
*/
SET NOCOUNT ON;
GO
IF OBJECT_ID(N'Hostel.ParentAlert', N'U') IS NULL BEGIN RAISERROR(N'Run 25_HostelParentAlert.sql first.', 16, 1); RETURN; END
DECLARE @ck SYSNAME = (SELECT TOP 1 name FROM sys.check_constraints WHERE parent_object_id = OBJECT_ID(N'Hostel.ParentAlert') AND definition LIKE N'%AlertType%');
IF @ck IS NOT NULL AND NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = @ck AND definition LIKE N'%Leave%')
BEGIN
    EXEC (N'ALTER TABLE Hostel.ParentAlert DROP CONSTRAINT ' + @ck);
    ALTER TABLE Hostel.ParentAlert ADD CONSTRAINT CK__HostelParentAlert__Type
        CHECK (AlertType IN (N'Absent', N'Out', N'In', N'Late', N'Class', N'Cancel', N'Change', N'Leave'));
END
GO
IF OBJECT_ID(N'Hostel.MakeLeaveParentAlerts', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.MakeLeaveParentAlerts AS SELECT 1';
GO
-- Leave notices for parents: asked (Pending), approved, not approved. Only for events after @Start (the alert start date).
ALTER PROCEDURE [Hostel].[MakeLeaveParentAlerts] ( @StudentId INT = NULL, @Start DATETIME )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @New TABLE (StudentId INT, RefKey NVARCHAR(40), EventTime DATETIME, Title NVARCHAR(150), Message NVARCHAR(500));
    INSERT INTO @New
    SELECT L.StudentId, CONCAT(N'L:', L.StudentLeaveId, N':', Ev.Step), Ev.EventTime,
           CONCAT(S.FirstName, Ev.TitleEnd),
           CONCAT(LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N'')))), Ev.MsgMid, H.HostelName, N' from ',
                  FORMAT(L.FromDateTime, N'hh:mm tt, dd/MM/yyyy'), N' to ', FORMAT(L.ToDateTime, N'hh:mm tt, dd/MM/yyyy'),
                  ISNULL(N' (' + NULLIF(L.Reason, N'') + N')', N''), N'.', Ev.MsgEnd)
    FROM Hostel.StudentLeave L
    INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = L.StudentId
    INNER JOIN Hostel.HostelMaster H ON H.HostelId = L.HostelId
    CROSS APPLY (VALUES
        (N'P', L.CreatedDateTime, N' asked for hostel leave', N' asked for leave from ', N' The warden will approve or reject it.'),
        (CASE L.Status WHEN N'Approved' THEN N'A' WHEN N'Rejected' THEN N'R' END, L.DecidedDateTime,
         CASE L.Status WHEN N'Approved' THEN N'''s hostel leave is approved' ELSE N'''s hostel leave was not approved' END,
         CASE L.Status WHEN N'Approved' THEN N'''s leave is approved: away from ' ELSE N'''s leave was not approved: ' END,
         CASE WHEN L.Status = N'Rejected' THEN ISNULL(N' Warden: ' + NULLIF(L.DecisionRemarks, N'') + N'.', N'') ELSE N'' END)
    ) Ev (Step, EventTime, TitleEnd, MsgMid, MsgEnd)
    WHERE Ev.Step IS NOT NULL AND Ev.EventTime IS NOT NULL AND Ev.EventTime >= @Start
      AND (@StudentId IS NULL OR L.StudentId = @StudentId);

    INSERT INTO Hostel.ParentAlert (StudentId, AlertType, RefKey, EventTime, Title, Message)
    SELECT N.StudentId, N'Leave', N.RefKey, N.EventTime, LEFT(N.Title, 150), LEFT(N.Message, 500) FROM @New N
    WHERE NOT EXISTS (SELECT 1 FROM Hostel.ParentAlert P WITH (UPDLOCK, HOLDLOCK) WHERE P.StudentId = N.StudentId AND P.AlertType = N'Leave' AND P.RefKey = N.RefKey);
END
GO
-- Hostel.MakeParentAlerts as in 25_HostelParentAlert.sql / 28_SpecialClass.sql, plus the leave notices above
ALTER PROCEDURE [Hostel].[MakeParentAlerts] ( @StudentId INT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @AbsentOn BIT, @OutOn BIT, @InOn BIT, @LateOn BIT, @Grace INT, @Start DATETIME, @Now DATETIME = GETDATE();
    SELECT @AbsentOn = AbsentOn, @OutOn = OutOn, @InOn = InOn, @LateOn = LateOn, @Grace = LateGraceMinutes, @Start = StartFrom FROM Hostel.ParentAlertSetting WHERE SettingId = 1;
    IF @Start IS NULL RETURN;
    IF @Start < DATEADD(DAY, -7, @Now) SET @Start = DATEADD(DAY, -7, @Now);

    -- a roll call corrected after the notice: withdraw an unread Absent notice
    DELETE P FROM Hostel.ParentAlert P
    WHERE P.AlertType = N'Absent' AND P.RefKey LIKE N'A:%' AND P.ReadDateTime IS NULL AND (@StudentId IS NULL OR P.StudentId = @StudentId)
      AND NOT EXISTS (SELECT 1 FROM Hostel.StudentAttendance A WHERE A.StudentId = P.StudentId AND CONCAT(N'A:', CONVERT(CHAR(10), A.AttendanceDate, 23)) = P.RefKey AND A.Status = N'Absent');

    DECLARE @New TABLE (StudentId INT, AlertType NVARCHAR(10), RefKey NVARCHAR(40), EventTime DATETIME, Title NVARCHAR(150), Message NVARCHAR(500));
    IF @AbsentOn = 1
        INSERT INTO @New
        SELECT A.StudentId, N'Absent', CONCAT(N'A:', CONVERT(CHAR(10), A.AttendanceDate, 23)), ISNULL(A.ModifiedDateTime, A.CreatedDateTime),
               CONCAT(S.FirstName, N' was absent at the hostel roll call'),
               CONCAT(LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N'')))), N' was marked absent at the ', H.HostelName, N' roll call on ',
                      FORMAT(A.AttendanceDate, N'dd/MM/yyyy'), N'.', ISNULL(N' Remark: ' + A.Remarks + N'.', N''), N' Please contact the hostel warden if you did not expect this.')
        FROM Hostel.StudentAttendance A
        INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = A.StudentId
        INNER JOIN Hostel.HostelMaster H ON H.HostelId = A.HostelId
        WHERE A.Status = N'Absent' AND A.AttendanceDate >= CAST(@Start AS DATE) AND ISNULL(A.ModifiedDateTime, A.CreatedDateTime) >= @Start
          AND (@StudentId IS NULL OR A.StudentId = @StudentId);
    IF @OutOn = 1
        INSERT INTO @New
        SELECT M.StudentId, N'Out', CONCAT(N'M:', M.MovementId), M.OutTime,
               CONCAT(S.FirstName, N' went out of the hostel'),
               CONCAT(LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N'')))), N' went out of ', H.HostelName, N' at ', FORMAT(M.OutTime, N'hh:mm tt, dd/MM/yyyy'),
                      N' (', M.Purpose, N').', ISNULL(N' Expected back by ' + FORMAT(M.ExpectedReturn, N'hh:mm tt, dd/MM/yyyy') + N'.', N''))
        FROM Hostel.StudentMovement M
        INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = M.StudentId
        INNER JOIN Hostel.HostelMaster H ON H.HostelId = M.HostelId
        WHERE M.OutTime >= @Start AND (@StudentId IS NULL OR M.StudentId = @StudentId);
    IF @InOn = 1
        INSERT INTO @New
        SELECT M.StudentId, N'In', CONCAT(N'M:', M.MovementId), M.InTime,
               CONCAT(S.FirstName, N' is back in the hostel'),
               CONCAT(LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N'')))), N' came back to ', H.HostelName, N' at ', FORMAT(M.InTime, N'hh:mm tt, dd/MM/yyyy'), N'.')
        FROM Hostel.StudentMovement M
        INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = M.StudentId
        INNER JOIN Hostel.HostelMaster H ON H.HostelId = M.HostelId
        WHERE M.InTime IS NOT NULL AND M.InTime >= @Start AND (@StudentId IS NULL OR M.StudentId = @StudentId);
    IF @LateOn = 1
        INSERT INTO @New
        SELECT M.StudentId, N'Late', CONCAT(N'M:', M.MovementId), DATEADD(MINUTE, @Grace, M.ExpectedReturn),
               CASE WHEN M.InTime IS NULL THEN CONCAT(S.FirstName, N' is not back on time') ELSE CONCAT(S.FirstName, N' came back late') END,
               CASE WHEN M.InTime IS NULL
                    THEN CONCAT(LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N'')))), N' was expected back at ', H.HostelName, N' by ', FORMAT(M.ExpectedReturn, N'hh:mm tt, dd/MM/yyyy'),
                                N' and has not returned yet. Please contact the hostel warden.')
                    ELSE CONCAT(LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N'')))), N' was expected back by ', FORMAT(M.ExpectedReturn, N'hh:mm tt'),
                                N' and came back at ', FORMAT(M.InTime, N'hh:mm tt, dd/MM/yyyy'), N'.') END
        FROM Hostel.StudentMovement M
        INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = M.StudentId
        INNER JOIN Hostel.HostelMaster H ON H.HostelId = M.HostelId
        WHERE M.ExpectedReturn IS NOT NULL AND M.OutTime >= @Start AND (@StudentId IS NULL OR M.StudentId = @StudentId)
          AND ((M.InTime IS NULL AND DATEADD(MINUTE, @Grace, M.ExpectedReturn) < @Now) OR M.InTime > DATEADD(MINUTE, @Grace, M.ExpectedReturn));

    INSERT INTO Hostel.ParentAlert (StudentId, AlertType, RefKey, EventTime, Title, Message)
    SELECT N.StudentId, N.AlertType, N.RefKey, N.EventTime, LEFT(N.Title, 150), LEFT(N.Message, 500) FROM @New N
    WHERE NOT EXISTS (SELECT 1 FROM Hostel.ParentAlert P WITH (UPDLOCK, HOLDLOCK) WHERE P.StudentId = N.StudentId AND P.AlertType = N.AlertType AND P.RefKey = N.RefKey);
    -- hostel leave notices (asked, approved, not approved): 44_HostelNotifications.sql
    IF OBJECT_ID(N'Hostel.MakeLeaveParentAlerts', N'P') IS NOT NULL EXEC Hostel.MakeLeaveParentAlerts @StudentId = @StudentId, @Start = @Start;
    -- class notices (special classes, cancelled classes, timetable changes): 28_SpecialClass.sql
    IF OBJECT_ID(N'SchoolAcad.MakeClassNotices', N'P') IS NOT NULL EXEC SchoolAcad.MakeClassNotices @StudentId = @StudentId;
END
GO


-- Gate register list; @ChangedSince (bell) = only rows checked out or checked back in since then (44_HostelNotifications.sql)
ALTER PROCEDURE [Hostel].[FetchMovement] ( @FromDate DATE = NULL, @ToDate DATE = NULL, @OutOnly BIT = 0, @HostelId SMALLINT = NULL, @ChangedSince DATETIME = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT M.MovementId, M.StudentId, S.StudentName, S.AdmissionNo, S.ClassSectionName, S.Gender, S.PhotoPath, M.HostelId, H.HostelName, C.RoomNo, M.Purpose, M.StudentLeaveId,
           M.OutTime, M.ExpectedReturn, M.InTime, M.Remarks, UO.DisplayName AS OutByName, UI.DisplayName AS InByName,
           CASE WHEN M.InTime IS NOT NULL THEN N'Returned' WHEN M.ExpectedReturn IS NOT NULL AND M.ExpectedReturn < GETDATE() THEN N'Overdue' ELSE N'Out' END AS GateStatus
    FROM Hostel.StudentMovement M
    INNER JOIN Hostel.StudentBasic S ON S.StudentId = M.StudentId
    INNER JOIN Hostel.HostelMaster H ON H.HostelId = M.HostelId
    LEFT JOIN Hostel.CurrentStay C ON C.StudentId = M.StudentId
    LEFT JOIN HR.Users UO ON UO.UserId = M.OutUserId
    LEFT JOIN HR.Users UI ON UI.UserId = M.InUserId
    WHERE (@OutOnly = 0 OR M.InTime IS NULL) AND (@HostelId IS NULL OR M.HostelId = @HostelId)
      AND (@FromDate IS NULL OR M.OutTime >= @FromDate OR M.InTime IS NULL) AND (@ToDate IS NULL OR M.OutTime < DATEADD(DAY, 1, @ToDate))
      AND (@ChangedSince IS NULL OR M.OutTime >= @ChangedSince OR M.InTime >= @ChangedSince)   -- bell: checked out or back in since
    ORDER BY CASE WHEN M.InTime IS NULL THEN 0 ELSE 1 END, M.OutTime DESC;
    SET NOCOUNT OFF;
END
GO

