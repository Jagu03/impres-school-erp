/*=========================================================================================================
  Hostel parent alerts: notices for parents in the student login ("My Alerts" and the bell), no email / SMS.
    Hostel.ParentAlertSetting - which events send a notice, the grace minutes before "not back on time", and StartFrom
                                (events before this moment never make notices, so turning alerts on does not flood parents)
    Hostel.ParentAlert        - one notice: Absent (roll call), Out (went out of the gate), In (came back), Late (not back on
                                time, or came back late); unique per student, type and event, so it is made only once
  Hostel.MakeParentAlerts builds the notices from the roll call (Hostel.StudentAttendance) and the gate register
  (Hostel.StudentMovement); it runs whenever notices or the alert report are read, so no existing procedure is changed.
  An unread "Absent" notice is withdrawn when the roll call is corrected. Not linked to fees.
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

/*---------------------------------------------------------------------------------------------------- tables */
IF OBJECT_ID(N'[Hostel].[ParentAlertSetting]', N'U') IS NULL
    CREATE TABLE [Hostel].[ParentAlertSetting]
    (
        SettingId           TINYINT         NOT NULL   DEFAULT 1,
        AbsentOn            BIT             NOT NULL   DEFAULT 1,
        OutOn               BIT             NOT NULL   DEFAULT 1,
        InOn                BIT             NOT NULL   DEFAULT 1,
        LateOn              BIT             NOT NULL   DEFAULT 1,
        LateGraceMinutes    SMALLINT        NOT NULL   DEFAULT 30,
        StartFrom           DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        CONSTRAINT  PK__HostelParentAlertSetting        PRIMARY KEY (SettingId),
        CONSTRAINT  CK__HostelParentAlertSetting__One   CHECK (SettingId = 1),
        CONSTRAINT  CK__HostelParentAlertSetting__Grace CHECK (LateGraceMinutes BETWEEN 0 AND 600)
    )
GO
IF NOT EXISTS (SELECT 1 FROM Hostel.ParentAlertSetting) INSERT INTO Hostel.ParentAlertSetting (SettingId) VALUES (1);
GO
IF OBJECT_ID(N'[Hostel].[ParentAlert]', N'U') IS NULL
    CREATE TABLE [Hostel].[ParentAlert]
    (
        AlertId             INT             NOT NULL   IDENTITY(1,1),
        StudentId           INT             NOT NULL,
        AlertType           NVARCHAR(10)    NOT NULL,      -- Absent / Out / In / Late
        RefKey              NVARCHAR(40)    NOT NULL,      -- the event: A:<date> or M:<movement id>
        EventTime           DATETIME        NOT NULL,
        Title               NVARCHAR(150)   NOT NULL,
        Message             NVARCHAR(500)   NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ReadDateTime        DATETIME        NULL,
        CONSTRAINT  PK__HostelParentAlert               PRIMARY KEY (AlertId),
        CONSTRAINT  UK__HostelParentAlert__Event        UNIQUE (StudentId, AlertType, RefKey),
        CONSTRAINT  CK__HostelParentAlert__Type         CHECK (AlertType IN (N'Absent', N'Out', N'In', N'Late')),
        CONSTRAINT  FK__HostelParentAlert__Student      FOREIGN KEY (StudentId) REFERENCES SchoolAcad.StudAdmnInfo(StudentId)
    )
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX__HostelParentAlert__Student')
    CREATE INDEX IX__HostelParentAlert__Student ON Hostel.ParentAlert (StudentId, EventTime) INCLUDE (ReadDateTime, AlertType);
GO

/*------------------------------------------------------------------------------------------- make notices */
IF OBJECT_ID(N'Hostel.MakeParentAlerts', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.MakeParentAlerts AS SELECT 1'
GO
-- Builds the missing notices (only for events after StartFrom and in the last 7 days). @StudentId set = only that student.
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
    -- class notices (special classes, cancelled classes, timetable changes): 28_SpecialClass.sql
    IF OBJECT_ID(N'SchoolAcad.MakeClassNotices', N'P') IS NOT NULL EXEC SchoolAcad.MakeClassNotices @StudentId = @StudentId;
END
GO

/*-------------------------------------------------------------------------------------------- parent side */
IF OBJECT_ID(N'Hostel.FetchMyAlerts', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.FetchMyAlerts AS SELECT 1'
GO
-- A student's notices of the last 60 days, newest first.
ALTER PROCEDURE [Hostel].[FetchMyAlerts] ( @StudentId INT )
AS
BEGIN
    SET NOCOUNT ON;
    EXEC Hostel.MakeParentAlerts @StudentId = @StudentId;
    SELECT AlertId, AlertType, EventTime, Title, Message, CreatedDateTime, ReadDateTime, CAST(CASE WHEN ReadDateTime IS NULL THEN 0 ELSE 1 END AS BIT) AS IsRead
    FROM Hostel.ParentAlert WHERE StudentId = @StudentId AND EventTime >= DATEADD(DAY, -60, GETDATE())
    ORDER BY EventTime DESC, AlertId DESC;
END
GO

IF OBJECT_ID(N'Hostel.FetchMyAlertCount', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.FetchMyAlertCount AS SELECT 1'
GO
-- Unread notices, for the bell.
ALTER PROCEDURE [Hostel].[FetchMyAlertCount] ( @StudentId INT )
AS
BEGIN
    SET NOCOUNT ON;
    EXEC Hostel.MakeParentAlerts @StudentId = @StudentId;
    SELECT COUNT(1) AS Unread FROM Hostel.ParentAlert WHERE StudentId = @StudentId AND ReadDateTime IS NULL AND EventTime >= DATEADD(DAY, -60, GETDATE());
END
GO

IF OBJECT_ID(N'Hostel.MergeAlertRead', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.MergeAlertRead AS SELECT 1'
GO
-- Marks one notice (or, with @AlertId NULL, all) of the student as read.
ALTER PROCEDURE [Hostel].[MergeAlertRead] ( @StudentId INT, @AlertId INT = NULL, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE Hostel.ParentAlert SET ReadDateTime = GETDATE() WHERE StudentId = @StudentId AND ReadDateTime IS NULL AND (@AlertId IS NULL OR AlertId = @AlertId);
    SET @Result = CONCAT(@@ROWCOUNT, N' notice(s) marked as read.');
    RETURN 0;
END
GO

/*-------------------------------------------------------------------------------------------- office side */
IF OBJECT_ID(N'Hostel.FetchParentAlerts', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.FetchParentAlerts AS SELECT 1'
GO
-- Notices sent between two dates, with the student, class, hostel and whether the parent has seen it.
ALTER PROCEDURE [Hostel].[FetchParentAlerts] ( @FromDate DATE, @ToDate DATE, @AlertType NVARCHAR(10) = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    EXEC Hostel.MakeParentAlerts;
    SELECT P.AlertId, P.StudentId, LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.MiddleName + N' ', N''), ISNULL(S.LastName, N'')))) AS StudentName, S.AdmissionNo, S.Gender, S.PhotoPath,
           CONCAT(CM.ClassName, N' - ', SM.SectionName) AS ClassSectionName,
           (SELECT TOP 1 H.HostelName FROM Hostel.StudentAllocation X INNER JOIN Hostel.Bed B ON B.BedId = X.BedId INNER JOIN Hostel.Room R ON R.HostelRoomId = B.HostelRoomId
              INNER JOIN Hostel.HostelMaster H ON H.HostelId = R.HostelId WHERE X.StudentId = P.StudentId ORDER BY X.CheckInDate DESC) AS HostelName,
           P.AlertType, P.EventTime, P.Title, P.Message, P.CreatedDateTime, P.ReadDateTime, CAST(CASE WHEN P.ReadDateTime IS NULL THEN 0 ELSE 1 END AS BIT) AS IsRead
    FROM Hostel.ParentAlert P
    INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = P.StudentId
    LEFT JOIN SchoolAcad.StudentClassEnrollment E ON E.StudentId = S.StudentId AND E.IsCurrent = 1
    LEFT JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = E.ClassSectionAllotmentId
    LEFT JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = CSA.ClassId
    LEFT JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CSA.SectionId
    WHERE CAST(P.EventTime AS DATE) BETWEEN @FromDate AND @ToDate AND (@AlertType IS NULL OR P.AlertType = @AlertType)
      -- the hostel office does not see the notices of the whole school (46_ParentNotices.sql)
      AND P.AlertType NOT IN (N'DayAbsent', N'Bus', N'Homework', N'Circular', N'Fees', N'LeaveReply')
    ORDER BY P.EventTime DESC, P.AlertId DESC;
END
GO

IF OBJECT_ID(N'Hostel.FetchParentAlertSetting', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.FetchParentAlertSetting AS SELECT 1'
GO
ALTER PROCEDURE [Hostel].[FetchParentAlertSetting]
AS
BEGIN
    SET NOCOUNT ON;
    SELECT S.AbsentOn, S.OutOn, S.InOn, S.LateOn, S.LateGraceMinutes, S.StartFrom, U.DisplayName AS ModifiedByName, S.ModifiedDateTime
    FROM Hostel.ParentAlertSetting S LEFT JOIN HR.Users U ON U.UserId = S.ModifiedUserId WHERE S.SettingId = 1;
END
GO

IF OBJECT_ID(N'Hostel.MergeParentAlertSetting', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Hostel.MergeParentAlertSetting AS SELECT 1'
GO
-- Turning an event on starts its notices from now (older events never make notices).
ALTER PROCEDURE [Hostel].[MergeParentAlertSetting]
(
      @AbsentOn BIT, @OutOn BIT, @InOn BIT, @LateOn BIT, @LateGraceMinutes SMALLINT, @CreatedUserId SMALLINT, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @WasOff BIT;
    IF @LateGraceMinutes IS NULL OR @LateGraceMinutes NOT BETWEEN 0 AND 600 BEGIN SET @Result = N'Grace time must be 0 to 600 minutes.'; RETURN 1; END
    SELECT @WasOff = CASE WHEN AbsentOn = 0 AND OutOn = 0 AND InOn = 0 AND LateOn = 0 THEN 1 ELSE 0 END FROM Hostel.ParentAlertSetting WHERE SettingId = 1;
    UPDATE Hostel.ParentAlertSetting SET AbsentOn = ISNULL(@AbsentOn, 0), OutOn = ISNULL(@OutOn, 0), InOn = ISNULL(@InOn, 0), LateOn = ISNULL(@LateOn, 0),
           LateGraceMinutes = @LateGraceMinutes, StartFrom = CASE WHEN @WasOff = 1 THEN GETDATE() ELSE StartFrom END,
           ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE()
    WHERE SettingId = 1;
    SET @Result = N'Parent alert settings saved.';
    RETURN 0;
END
GO
