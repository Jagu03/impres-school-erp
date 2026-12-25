/*=========================================================================================================
  Notices to parents, made on time by the server (Services/NoticeWorker.cs, every minute) and sent to phones.
    SchoolAcad.ParentNoticeSetting - which school events send a notice, and when (one row)
    SchoolAcad.MakeSchoolNotices   - the notices, into Hostel.ParentAlert (the same list as the hostel and class notices):
        DayAbsent  absent from school (D:<date>), or a correction (DC:<date>)      Bus         on / off the bus, not picked up (B:<id>:<status>)
        Homework   one summary a day (H:<date>)                                    Circular    circular (C:<id>) or announcement (N:<id>)
        Fees       due in 3 days (F:<due>:B) or overdue (F:<due>:O)                LeaveReply  leave approved or not (R:<id>:<status>)
    HR.PushQueue                   - one row per notice and phone (HR.UserDevice), kept so that nothing is lost or sent twice
  Nothing before StartFrom makes a notice.
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO
IF OBJECT_ID(N'[SchoolAcad].[ParentNoticeSetting]', N'U') IS NULL
    CREATE TABLE [SchoolAcad].[ParentNoticeSetting]
    (
        SettingId           TINYINT         NOT NULL   DEFAULT 1,
        DayAbsentOn         BIT             NOT NULL   DEFAULT 1,
        BusOn               BIT             NOT NULL   DEFAULT 1,
        HomeworkOn          BIT             NOT NULL   DEFAULT 1,
        CircularOn          BIT             NOT NULL   DEFAULT 1,
        LeaveReplyOn        BIT             NOT NULL   DEFAULT 1,
        FeesOn              BIT             NOT NULL   DEFAULT 0,             -- the school decides this one
        AbsentWaitMinutes   SMALLINT        NOT NULL   DEFAULT 10,            -- time for the teacher to correct a mistake
        HomeworkTime        TIME(0)         NOT NULL   DEFAULT '17:00',       -- the daily homework summary
        FeesTime            TIME(0)         NOT NULL   DEFAULT '10:00',
        QuietFrom           TIME(0)         NOT NULL   DEFAULT '21:00',       -- phones stay silent, except for urgent notices
        QuietTo             TIME(0)         NOT NULL   DEFAULT '07:00',
        FeesDoneOn          DATE            NULL,
        StartFrom           DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        CONSTRAINT  PK__ParentNoticeSetting         PRIMARY KEY (SettingId),
        CONSTRAINT  CK__ParentNoticeSetting__One    CHECK (SettingId = 1),
        CONSTRAINT  CK__ParentNoticeSetting__Wait   CHECK (AbsentWaitMinutes BETWEEN 0 AND 240)
    )
GO
IF NOT EXISTS (SELECT 1 FROM SchoolAcad.ParentNoticeSetting) INSERT INTO SchoolAcad.ParentNoticeSetting (SettingId) VALUES (1);
GO
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = N'CK__HostelParentAlert__Type' AND definition NOT LIKE N'%DayAbsent%')
BEGIN
    ALTER TABLE Hostel.ParentAlert DROP CONSTRAINT CK__HostelParentAlert__Type;
    ALTER TABLE Hostel.ParentAlert ADD CONSTRAINT CK__HostelParentAlert__Type
        CHECK (AlertType IN (N'Absent', N'Out', N'In', N'Late', N'Class', N'Cancel', N'Change', N'Leave', N'DayAbsent', N'Bus', N'Homework', N'Circular', N'Fees', N'LeaveReply'));
END
GO
-- the phone's address at the push service; only the app has one
IF COL_LENGTH(N'HR.UserDevice', N'PushToken') IS NULL
    ALTER TABLE HR.UserDevice ADD PushToken NVARCHAR(512) NULL, PushTokenDateTime DATETIME2(0) NULL;
GO
IF OBJECT_ID(N'[HR].[PushQueue]', N'U') IS NULL
    CREATE TABLE [HR].[PushQueue]
    (
        PushId              BIGINT          NOT NULL   IDENTITY(1,1),
        AlertId             INT             NOT NULL,                         -- Hostel.ParentAlert (a withdrawn notice takes its rows along)
        DeviceId            BIGINT          NOT NULL,
        State               NVARCHAR(10)    NOT NULL   DEFAULT N'Waiting',    -- Waiting / Sent / Failed / Skipped
        Tries               TINYINT         NOT NULL   DEFAULT 0,
        NextTryDateTime     DATETIME2(0)    NOT NULL   DEFAULT SYSDATETIME(),
        SentDateTime        DATETIME2(0)    NULL,
        LastError           NVARCHAR(200)   NULL,
        CreatedDateTime     DATETIME2(0)    NOT NULL   DEFAULT SYSDATETIME(),
        CONSTRAINT  PK__PushQueue           PRIMARY KEY (PushId),
        CONSTRAINT  UK__PushQueue__Once     UNIQUE (AlertId, DeviceId),
        CONSTRAINT  CK__PushQueue__State    CHECK (State IN (N'Waiting', N'Sent', N'Failed', N'Skipped')),
        CONSTRAINT  FK__PushQueue__Alert    FOREIGN KEY (AlertId) REFERENCES Hostel.ParentAlert(AlertId) ON DELETE CASCADE,
        CONSTRAINT  FK__PushQueue__Device   FOREIGN KEY (DeviceId) REFERENCES HR.UserDevice(DeviceId) ON DELETE CASCADE
    )
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX__PushQueue__Waiting')
    CREATE INDEX IX__PushQueue__Waiting ON HR.PushQueue (NextTryDateTime) INCLUDE (Tries) WHERE State = N'Waiting';
GO

/*------------------------------------------------------------------------------------------- make notices */
IF OBJECT_ID(N'SchoolAcad.MakeSchoolNotices', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MakeSchoolNotices AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[MakeSchoolNotices]
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @AbsentOn BIT, @BusOn BIT, @HomeworkOn BIT, @CircularOn BIT, @LeaveOn BIT, @FeesOn BIT, @Wait INT, @HwTime TIME(0), @FeesTime TIME(0), @FeesDone DATE, @Start DATETIME,
            @Now DATETIME = GETDATE(), @Today DATE = CAST(GETDATE() AS DATE);
    SELECT @AbsentOn = DayAbsentOn, @BusOn = BusOn, @HomeworkOn = HomeworkOn, @CircularOn = CircularOn, @LeaveOn = LeaveReplyOn, @FeesOn = FeesOn, @Wait = AbsentWaitMinutes,
           @HwTime = HomeworkTime, @FeesTime = FeesTime, @FeesDone = FeesDoneOn, @Start = StartFrom FROM SchoolAcad.ParentNoticeSetting WHERE SettingId = 1;
    IF @Start IS NULL RETURN;

    DECLARE @New TABLE (StudentId INT, AlertType NVARCHAR(10), RefKey NVARCHAR(40), EventTime DATETIME, Title NVARCHAR(300), Message NVARCHAR(1000));

    IF @AbsentOn = 1
    BEGIN
        -- today's and yesterday's register only: correcting an old day is not news
        DECLARE @Abs TABLE (StudentId INT PRIMARY KEY, FirstName NVARCHAR(100), Day DATE, Part NVARCHAR(30), MarkedAt DATETIME);
        INSERT INTO @Abs
        SELECT StudentId, FirstName, AttendanceDate, Part, MarkedAt FROM (
            SELECT A.StudentId, S.FirstName, A.AttendanceDate, ISNULL(A.ModifiedDateTime, A.CreatedDateTime) AS MarkedAt, ROW_NUMBER() OVER (PARTITION BY A.StudentId ORDER BY A.AttendanceDate DESC) AS Rn,
                   CASE WHEN A.ForenoonStatus = 'A' AND ISNULL(A.AfternoonStatus, 'A') <> 'A' THEN N' in the morning'
                        WHEN A.AfternoonStatus = 'A' AND ISNULL(A.ForenoonStatus, 'A') <> 'A' THEN N' in the afternoon' ELSE N'' END AS Part
            FROM SchoolAcad.StudentAttendance A INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = A.StudentId AND S.StudentStatus = N'Active'
            WHERE A.PeriodId IS NULL AND A.AttendanceDate BETWEEN DATEADD(DAY, -1, @Today) AND @Today AND 'A' IN (A.AttendanceStatus, A.ForenoonStatus, A.AfternoonStatus)
              AND NOT EXISTS (SELECT 1 FROM SchoolAcad.StudentLeaveRequest L WHERE L.StudentId = A.StudentId AND L.Status = N'Approved' AND A.AttendanceDate BETWEEN L.FromDate AND L.ToDate)
        ) X WHERE X.Rn = 1;
        INSERT INTO @New
        SELECT StudentId, N'DayAbsent', CONCAT(N'D:', CONVERT(CHAR(10), Day, 23)), MarkedAt, CONCAT(FirstName, N' was absent from school', Part),
               CONCAT(FirstName, N' was marked absent', Part, N' on ', FORMAT(Day, N'dddd, dd/MM/yyyy'), N'. If you did not expect this, please call the school office now. If your child is on leave, please send a leave request.')
        FROM @Abs WHERE Day >= CAST(@Start AS DATE) AND MarkedAt <= DATEADD(MINUTE, -@Wait, @Now);

        -- the register was corrected: nobody saw the notice yet = take it back; seen or on a phone = say that it was a mistake
        DECLARE @Undo TABLE (AlertId INT, StudentId INT, Day CHAR(10), Known BIT);
        INSERT INTO @Undo
        SELECT P.AlertId, P.StudentId, SUBSTRING(P.RefKey, 3, 10),
               CASE WHEN P.ReadDateTime IS NOT NULL OR EXISTS (SELECT 1 FROM HR.PushQueue Q WHERE Q.AlertId = P.AlertId AND (Q.State = N'Sent' OR Q.Tries > 0)) THEN 1 ELSE 0 END
        FROM Hostel.ParentAlert P
        WHERE P.AlertType = N'DayAbsent' AND P.RefKey IN (CONCAT(N'D:', CONVERT(CHAR(10), @Today, 23)), CONCAT(N'D:', CONVERT(CHAR(10), DATEADD(DAY, -1, @Today), 23)))
          AND NOT EXISTS (SELECT 1 FROM SchoolAcad.StudentAttendance A WHERE A.StudentId = P.StudentId AND A.PeriodId IS NULL AND A.AttendanceDate = CAST(SUBSTRING(P.RefKey, 3, 10) AS DATE)
                          AND 'A' IN (A.AttendanceStatus, A.ForenoonStatus, A.AfternoonStatus));
        INSERT INTO @New
        SELECT U.StudentId, N'DayAbsent', CONCAT(N'DC:', U.Day), @Now, CONCAT(N'Correction: ', S.FirstName, N' is not absent'),
               CONCAT(N'The school corrected the attendance of ', FORMAT(CAST(U.Day AS DATE), N'dddd, dd/MM/yyyy'), N'. ', S.FirstName, N' is not marked absent. Sorry for the earlier notice.')
        FROM @Undo U INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = U.StudentId WHERE U.Known = 1;
        DELETE P FROM Hostel.ParentAlert P INNER JOIN @Undo U ON U.AlertId = P.AlertId WHERE U.Known = 0;
    END

    IF @BusOn = 1
        INSERT INTO @New
        SELECT B.StudentId, N'Bus', CONCAT(N'B:', B.TripBoardingId, N':', B.Status), B.MarkedAt,
               CONCAT(S.FirstName, CASE B.Status WHEN N'PickedUp' THEN N' is on the school bus' WHEN N'Dropped' THEN N' got off the school bus' ELSE CASE T.Session WHEN N'Evening' THEN N' was not on the bus' ELSE N' was not picked up' END END),
               CONCAT(S.FirstName, CASE B.Status WHEN N'PickedUp' THEN N' got on the bus at ' WHEN N'Dropped' THEN N' got off the bus at ' ELSE CASE T.Session WHEN N'Evening' THEN N' was not on the bus for ' ELSE N' was not picked up at ' END END,
                      P.StopName, N', ', FORMAT(B.MarkedAt, N'hh:mm tt'), N'.', CASE WHEN B.Status = N'Missed' THEN N' Please call the school transport office if you did not expect this.' ELSE N'' END)
        FROM Transport.TripBoarding B
        INNER JOIN Transport.GpsTrip T ON T.TripId = B.TripId
        INNER JOIN Transport.Stop P ON P.StopId = B.StopId
        INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = B.StudentId AND S.StudentStatus = N'Active'
        WHERE T.TripDate = @Today AND B.MarkedAt >= @Start;

    IF @CircularOn = 1
    BEGIN
        INSERT INTO @New
        SELECT E.StudentId, N'Circular', CONCAT(N'C:', C.CircularId), ISNULL(C.ModifiedDateTime, C.CreatedDateTime), CONCAT(N'New circular: ', C.Subject),
               CONCAT(C.Subject, N' (', C.CircularNo, N'). Open Circulars to read it.')
        FROM SchoolAcad.Circular C
        INNER JOIN SchoolAcad.StudentClassEnrollment E ON E.IsCurrent = 1
        INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = E.ClassSectionAllotmentId AND (C.ClassId IS NULL OR C.ClassId = CSA.ClassId)
        INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = E.StudentId AND S.StudentStatus = N'Active'
        WHERE C.IsActive = 1 AND C.IsPublished = 1 AND C.Audience IN (N'All', N'Students', N'Parents') AND C.CircularDate BETWEEN DATEADD(DAY, -7, @Today) AND @Today
          AND ISNULL(C.ModifiedDateTime, C.CreatedDateTime) >= @Start;
        INSERT INTO @New
        SELECT E.StudentId, N'Circular', CONCAT(N'N:', A.AnnouncementId), CASE WHEN ISNULL(A.ModifiedDateTime, A.CreatedDateTime) > A.StartDate THEN ISNULL(A.ModifiedDateTime, A.CreatedDateTime) ELSE A.StartDate END,
               CONCAT(CASE WHEN A.Priority = N'Urgent' THEN N'Urgent: ' ELSE N'' END, A.Title), LEFT(A.Message, 480)
        FROM SchoolAcad.Announcement A
        INNER JOIN SchoolAcad.StudentClassEnrollment E ON E.IsCurrent = 1 AND (A.ClassSectionAllotmentId IS NULL OR A.ClassSectionAllotmentId = E.ClassSectionAllotmentId)
        INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = E.StudentId AND S.StudentStatus = N'Active'
        WHERE A.IsActive = 1 AND A.IsPublished = 1 AND A.Audience IN (N'All', N'Students') AND @Today BETWEEN A.StartDate AND A.EndDate AND ISNULL(A.ModifiedDateTime, A.CreatedDateTime) >= @Start;
    END

    IF @LeaveOn = 1
        INSERT INTO @New
        SELECT L.StudentId, N'LeaveReply', CONCAT(N'R:', L.StudentLeaveRequestId, N':', L.Status), L.DecidedDateTime,
               CONCAT(S.FirstName, CASE L.Status WHEN N'Approved' THEN N'''s leave is approved' ELSE N'''s leave was not approved' END),
               CONCAT(N'Leave from ', FORMAT(L.FromDate, N'dd/MM/yyyy'), N' to ', FORMAT(L.ToDate, N'dd/MM/yyyy'), CASE L.Status WHEN N'Approved' THEN N' is approved.' ELSE N' was not approved.' END,
                      ISNULL(N' Note from the school: ' + NULLIF(L.DecisionRemarks, N''), N''))
        FROM SchoolAcad.StudentLeaveRequest L INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = L.StudentId AND S.StudentStatus = N'Active'
        WHERE L.Status IN (N'Approved', N'Rejected') AND L.DecidedDateTime >= @Start AND L.DecidedDateTime >= DATEADD(DAY, -7, @Now);

    IF @HomeworkOn = 1
    BEGIN
        -- one summary: everything given since the last summary time; made once that time has passed (also later, if the server was off)
        DECLARE @To DATETIME = CAST(@Today AS DATETIME) + CAST(@HwTime AS DATETIME);
        IF @To > @Now SET @To = DATEADD(DAY, -1, @To);
        IF @To > @Start
            INSERT INTO @New
            SELECT X.StudentId, N'Homework', CONCAT(N'H:', CONVERT(CHAR(10), @To, 23)), @To,
                   CONCAT(N'New homework for ', X.FirstName, CASE WHEN COUNT(1) > 1 THEN CONCAT(N' (', COUNT(1), N')') ELSE N'' END),
                   CONCAT(STRING_AGG(CAST(CONCAT(X.SubjectName, N' (hand in by ', FORMAT(X.DueDate, N'dd/MM'), N')') AS NVARCHAR(MAX)), N', ') WITHIN GROUP (ORDER BY X.DueDate, X.SubjectName), N'. Open Homework to see it.')
            FROM (SELECT HS.StudentId, S.FirstName, SU.SubjectName, H.DueDate
                  FROM SchoolAcad.HomeworkSubmission HS
                  INNER JOIN SchoolAcad.Homework H ON H.HomeworkId = HS.HomeworkId AND H.IsActive = 1 AND H.IsPublished = 1
                  INNER JOIN SchoolAcad.SubjectMaster SU ON SU.SubjectId = H.SubjectId
                  INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = HS.StudentId AND S.StudentStatus = N'Active'
                  WHERE HS.IsActive = 1 AND HS.SubmissionStatus = N'Pending' AND HS.CreatedDateTime > DATEADD(DAY, -1, @To) AND HS.CreatedDateTime <= @To) X
            GROUP BY X.StudentId, X.FirstName;
    END

    IF @FeesOn = 1 AND CAST(@Now AS TIME) >= @FeesTime AND ISNULL(@FeesDone, '19000101') < @Today
    BEGIN
        INSERT INTO @New
        SELECT X.StudentId, N'Fees', CONCAT(N'F:', CONVERT(CHAR(10), X.DueDate, 23), CASE WHEN X.DueDate < @Today THEN N':O' ELSE N':B' END), @Now,
               CONCAT(N'School fees for ', S.FirstName, CASE WHEN X.DueDate < @Today THEN N' are overdue' ELSE N' are due soon' END),
               CONCAT(N'Rs. ', FORMAT(X.Due, N'#,##0.##', N'en-IN'), CASE WHEN X.DueDate < @Today THEN N' was due on ' ELSE N' is due on ' END, FORMAT(X.DueDate, N'dd/MM/yyyy'), N'. Open My Fees to see the details. If you have paid already, please ignore this.')
        FROM (SELECT B.StudentId, B.DueDate, SUM(B.Balance) AS Due FROM Fees.fnDemandBalance() B
              WHERE B.Balance > 0 AND B.DueDate BETWEEN DATEADD(DAY, -7, @Today) AND DATEADD(DAY, 3, @Today) AND B.DueDate >= CAST(@Start AS DATE) GROUP BY B.StudentId, B.DueDate) X
        INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = X.StudentId AND S.StudentStatus = N'Active';
        UPDATE SchoolAcad.ParentNoticeSetting SET FeesDoneOn = @Today WHERE SettingId = 1;
    END

    INSERT INTO Hostel.ParentAlert (StudentId, AlertType, RefKey, EventTime, Title, Message)
    SELECT N.StudentId, N.AlertType, N.RefKey, N.EventTime, LEFT(N.Title, 150), LEFT(N.Message, 500) FROM @New N
    WHERE NOT EXISTS (SELECT 1 FROM Hostel.ParentAlert P WITH (UPDLOCK, HOLDLOCK) WHERE P.StudentId = N.StudentId AND P.AlertType = N.AlertType AND P.RefKey = N.RefKey);
END
GO

IF OBJECT_ID(N'SchoolAcad.RunNotices', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.RunNotices AS SELECT 1'
GO
/* The server's minute job. Only one runs at a time; a failure of one part does not stop the others (it is reported in @Result).
   @Push = 1: the push service is set up, so new notices are queued for the parent's phones. */
ALTER PROCEDURE [SchoolAcad].[RunNotices] ( @Push BIT = 0, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Lock INT, @Bad NVARCHAR(350) = N'';
    EXEC @Lock = sp_getapplock @Resource = N'ParentNotices', @LockMode = 'Exclusive', @LockOwner = 'Session', @LockTimeout = 0;
    IF @Lock < 0 BEGIN SET @Result = N'Busy'; RETURN 0; END
    BEGIN TRY EXEC SchoolAcad.MakeSchoolNotices; END TRY BEGIN CATCH IF @@TRANCOUNT > 0 ROLLBACK; SET @Bad = LEFT(CONCAT(@Bad, N'School notices: ', ERROR_MESSAGE(), N' '), 350); END CATCH
    BEGIN TRY EXEC Hostel.MakeParentAlerts; END TRY BEGIN CATCH IF @@TRANCOUNT > 0 ROLLBACK; SET @Bad = LEFT(CONCAT(@Bad, N'Hostel notices: ', ERROR_MESSAGE(), N' '), 350); END CATCH
    IF @Push = 1
    BEGIN TRY
        DECLARE @Now DATETIME = GETDATE(), @From TIME(0), @To TIME(0);
        SELECT @From = QuietFrom, @To = QuietTo FROM SchoolAcad.ParentNoticeSetting WHERE SettingId = 1;
        DECLARE @T TIME(0) = CAST(@Now AS TIME(0));
        DECLARE @Quiet BIT = CASE WHEN @From = @To THEN 0 WHEN @From < @To THEN IIF(@T >= @From AND @T < @To, 1, 0) ELSE IIF(@T >= @From OR @T < @To, 1, 0) END;
        DECLARE @Wake DATETIME = CAST(CAST(@Now AS DATE) AS DATETIME) + CAST(@To AS DATETIME);
        IF @Wake <= @Now SET @Wake = DATEADD(DAY, 1, @Wake);
        INSERT INTO HR.PushQueue (AlertId, DeviceId, NextTryDateTime)
        SELECT P.AlertId, D.DeviceId, CASE WHEN @Quiet = 1 AND P.AlertType NOT IN (N'DayAbsent', N'Bus', N'Absent', N'Late', N'Out', N'In') THEN @Wake ELSE @Now END
        FROM Hostel.ParentAlert P
        INNER JOIN HR.Users U ON U.StudentId = P.StudentId AND U.IsActive = 1
        INNER JOIN HR.UserDevice D ON D.UserId = U.UserId AND D.PushToken IS NOT NULL AND D.EndedDateTime IS NULL AND D.ExpiresDateTime > @Now AND D.LoginId > U.MinLoginId
        -- not the notices from before this phone was added, nor old events that were only now written down
        WHERE P.ReadDateTime IS NULL AND P.CreatedDateTime >= D.PushTokenDateTime AND P.CreatedDateTime >= DATEADD(HOUR, -12, @Now) AND P.EventTime >= DATEADD(DAY, -1, @Now)
          AND NOT EXISTS (SELECT 1 FROM HR.PushQueue Q WHERE Q.AlertId = P.AlertId AND Q.DeviceId = D.DeviceId);
        UPDATE Q SET State = N'Skipped', LastError = CASE WHEN P.ReadDateTime IS NOT NULL THEN N'Seen in the app' WHEN D.EndedDateTime IS NOT NULL OR D.PushToken IS NULL THEN N'Phone signed out' ELSE N'Too late' END
        FROM HR.PushQueue Q INNER JOIN Hostel.ParentAlert P ON P.AlertId = Q.AlertId INNER JOIN HR.UserDevice D ON D.DeviceId = Q.DeviceId
        WHERE Q.State = N'Waiting' AND (P.ReadDateTime IS NOT NULL OR D.EndedDateTime IS NOT NULL OR D.PushToken IS NULL OR Q.CreatedDateTime < DATEADD(HOUR, -14, @Now));
        DELETE TOP (500) FROM HR.PushQueue WHERE CreatedDateTime < DATEADD(DAY, -60, @Now);
    END TRY BEGIN CATCH IF @@TRANCOUNT > 0 ROLLBACK; SET @Bad = LEFT(CONCAT(@Bad, N'Phones: ', ERROR_MESSAGE()), 350); END CATCH
    EXEC sp_releaseapplock @Resource = N'ParentNotices', @LockOwner = 'Session';
    SET @Result = CASE WHEN @Bad = N'' THEN N'OK' ELSE @Bad END;
    RETURN CASE WHEN @Bad = N'' THEN 0 ELSE 1 END;
END
GO

/*------------------------------------------------------------------------------------------------ phones */
IF OBJECT_ID(N'HR.MergeDevicePush', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE HR.MergeDevicePush AS SELECT 1'
GO
-- The app tells its address at the push service (@PushToken NULL = no notices on this phone). One address belongs to one sign-in.
ALTER PROCEDURE [HR].[MergeDevicePush] ( @DeviceId BIGINT, @UserId SMALLINT, @PushToken NVARCHAR(512) = NULL, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE HR.UserDevice SET PushToken = NULL, PushTokenDateTime = NULL WHERE PushToken = @PushToken AND DeviceId <> @DeviceId;
    UPDATE HR.UserDevice SET PushTokenDateTime = CASE WHEN @PushToken IS NULL THEN NULL WHEN PushToken IS NULL THEN SYSDATETIME() ELSE PushTokenDateTime END, PushToken = @PushToken
    WHERE DeviceId = @DeviceId AND UserId = @UserId AND EndedDateTime IS NULL;
    IF @@ROWCOUNT = 0 BEGIN SET @Result = 'This phone is not signed in.'; RETURN 1; END
    SET @Result = CASE WHEN @PushToken IS NULL THEN 'Notices are off on this phone.' ELSE 'Notices are on for this phone.' END;
    RETURN 0;
END
GO

IF OBJECT_ID(N'HR.FetchPushWaiting', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE HR.FetchPushWaiting AS SELECT 1'
GO
-- Takes the next ones to send. The try is counted and the next one planned before sending, so a stopped server neither loses nor repeats them at once.
ALTER PROCEDURE [HR].[FetchPushWaiting] ( @Top INT = 100 )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @T TABLE (PushId BIGINT, AlertId INT, DeviceId BIGINT);
    UPDATE Q SET Tries = Tries + 1, NextTryDateTime = DATEADD(MINUTE, 2 * POWER(3, Tries), SYSDATETIME())        -- 2, 6, 18, 54 minutes
    OUTPUT inserted.PushId, inserted.AlertId, inserted.DeviceId INTO @T
    FROM (SELECT TOP (@Top) * FROM HR.PushQueue WITH (UPDLOCK, READPAST, ROWLOCK) WHERE State = N'Waiting' AND NextTryDateTime <= SYSDATETIME() AND Tries < 5 ORDER BY PushId) Q;
    UPDATE HR.PushQueue SET State = N'Failed' WHERE State = N'Waiting' AND Tries >= 5 AND NextTryDateTime <= SYSDATETIME();
    SELECT T.PushId, D.PushToken, P.AlertId, P.AlertType, P.Title FROM @T T INNER JOIN Hostel.ParentAlert P ON P.AlertId = T.AlertId INNER JOIN HR.UserDevice D ON D.DeviceId = T.DeviceId
    WHERE D.PushToken IS NOT NULL ORDER BY T.PushId;
END
GO

IF OBJECT_ID(N'HR.MergePushResult', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE HR.MergePushResult AS SELECT 1'
GO
-- @State: Sent, Failed, or Waiting (try again later). @DropToken = 1: the app was removed from the phone.
ALTER PROCEDURE [HR].[MergePushResult] ( @PushId BIGINT, @State NVARCHAR(10), @LastError NVARCHAR(200) = NULL, @DropToken BIT = 0, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE HR.PushQueue SET State = @State, LastError = @LastError, SentDateTime = CASE WHEN @State = N'Sent' THEN SYSDATETIME() END WHERE PushId = @PushId;
    IF @DropToken = 1 UPDATE D SET PushToken = NULL, PushTokenDateTime = NULL FROM HR.UserDevice D INNER JOIN HR.PushQueue Q ON Q.DeviceId = D.DeviceId WHERE Q.PushId = @PushId;
    RETURN 0;
END
GO

/*---------------------------------------------------------------------------------------------- settings */
IF OBJECT_ID(N'SchoolAcad.FetchParentNoticeSetting', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchParentNoticeSetting AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[FetchParentNoticeSetting]
AS
BEGIN
    SET NOCOUNT ON;
    SELECT DayAbsentOn, BusOn, HomeworkOn, CircularOn, LeaveReplyOn, FeesOn, AbsentWaitMinutes, HomeworkTime FROM SchoolAcad.ParentNoticeSetting WHERE SettingId = 1;
END
GO

IF OBJECT_ID(N'SchoolAcad.MergeParentNoticeSetting', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeParentNoticeSetting AS SELECT 1'
GO
-- Turning a notice on starts from now: StartFrom moves, and what was already due is written before that (MakeSchoolNotices runs every minute).
ALTER PROCEDURE [SchoolAcad].[MergeParentNoticeSetting] ( @DayAbsentOn BIT, @BusOn BIT, @HomeworkOn BIT, @CircularOn BIT, @LeaveReplyOn BIT, @FeesOn BIT, @CreatedUserId SMALLINT, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE SchoolAcad.ParentNoticeSetting
    SET StartFrom = CASE WHEN (@DayAbsentOn = 1 AND DayAbsentOn = 0) OR (@BusOn = 1 AND BusOn = 0) OR (@CircularOn = 1 AND CircularOn = 0) OR (@LeaveReplyOn = 1 AND LeaveReplyOn = 0) THEN GETDATE() ELSE StartFrom END,
        DayAbsentOn = ISNULL(@DayAbsentOn, DayAbsentOn), BusOn = ISNULL(@BusOn, BusOn), HomeworkOn = ISNULL(@HomeworkOn, HomeworkOn), CircularOn = ISNULL(@CircularOn, CircularOn),
        LeaveReplyOn = ISNULL(@LeaveReplyOn, LeaveReplyOn), FeesOn = ISNULL(@FeesOn, FeesOn), ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE()
    WHERE SettingId = 1;
    SET @Result = N'Notice settings saved.';
    RETURN 0;
END
GO
