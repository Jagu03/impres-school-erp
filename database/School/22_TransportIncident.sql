/*=========================================================================================================
  Transport Management: accident / incident register.
    Transport.Incident         - one incident: when, vehicle, route, driver, run (session), type, severity, where (text + GPS),
                                 what happened, injuries, police complaint / insurance claim numbers, estimated cost, action taken,
                                 status Open -> Under review -> Closed (can be reopened), reported by the Office or the Driver
    Transport.IncidentStudent  - students involved: injured or not, parent informed or not
    Transport.IncidentFile     - photos and documents (JPG / PNG / PDF), at most 8 per incident
    Transport.IncidentLog      - who did what and when (reported, edited, status changes, files, removed): kept for audit
  Rules kept here: no future time, not older than 2 years, injury details when someone is hurt, a closed incident is not edited,
  closing needs the action taken and every involved student's parent informed, removing needs a reason (the row is kept).
  Drivers report from My Trip: the vehicle, route and run come from their trip / assignment; at most 10 reports a day.
  Repair costs stay in Vehicle Expenses (this keeps only an estimate). Nothing here is linked to fees.
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

/*---------------------------------------------------------------------------------------------------- tables */
IF OBJECT_ID(N'[Transport].[Incident]', N'U') IS NULL
    CREATE TABLE [Transport].[Incident]
    (
        IncidentId          INT             NOT NULL   IDENTITY(1,1),
        IncidentNo          AS CONCAT(N'INC-', RIGHT(CONCAT(N'0000', IncidentId), 5)),
        IncidentDateTime    DATETIME        NOT NULL,
        VehicleId           SMALLINT        NOT NULL,
        RouteId             SMALLINT        NULL,
        DriverId            INT             NULL,
        Session             NVARCHAR(10)    NULL,          -- Morning / Evening / Other (trip, outing, workshop)
        IncidentType        NVARCHAR(30)    NOT NULL,
        Severity            NVARCHAR(10)    NOT NULL   DEFAULT N'Minor',
        Location            NVARCHAR(200)   NULL,          -- road / landmark
        Latitude            DECIMAL(9,6)    NULL,
        Longitude           DECIMAL(9,6)    NULL,
        Description         NVARCHAR(1000)  NOT NULL,
        StudentsOnBoard     SMALLINT        NULL,
        AnyInjury           BIT             NOT NULL   DEFAULT 0,
        InjuryDetails       NVARCHAR(500)   NULL,
        PoliceComplaintNo   NVARCHAR(50)    NULL,          -- FIR / CSR number
        InsuranceClaimNo    NVARCHAR(50)    NULL,
        EstimatedCost       DECIMAL(12,2)   NULL,
        ActionTaken         NVARCHAR(1000)  NULL,
        Status              NVARCHAR(20)    NOT NULL   DEFAULT N'Open',
        ClosedRemarks       NVARCHAR(500)   NULL,
        ClosedUserId        SMALLINT        NULL,
        ClosedDateTime      DATETIME        NULL,
        ReportedBy          NVARCHAR(10)    NOT NULL   DEFAULT N'Office',   -- Office / Driver
        IsActive            BIT             NOT NULL   DEFAULT 1,
        RemovedReason       NVARCHAR(300)   NULL,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__TransportIncident               PRIMARY KEY (IncidentId),
        CONSTRAINT  FK__TransportIncident__Vehicle      FOREIGN KEY (VehicleId) REFERENCES Transport.Vehicle(VehicleId),
        CONSTRAINT  FK__TransportIncident__Route        FOREIGN KEY (RouteId) REFERENCES Transport.Route(RouteId),
        CONSTRAINT  FK__TransportIncident__Driver       FOREIGN KEY (DriverId) REFERENCES Transport.Driver(DriverId),
        CONSTRAINT  CK__TransportIncident__Session      CHECK (Session IS NULL OR Session IN (N'Morning', N'Evening', N'Other')),
        CONSTRAINT  CK__TransportIncident__Type         CHECK (IncidentType IN (N'Accident', N'Breakdown', N'Student injury', N'Misbehaviour', N'Missed stop / Late',
                                                                                N'Traffic fine', N'Other')),
        CONSTRAINT  CK__TransportIncident__Severity     CHECK (Severity IN (N'Minor', N'Moderate', N'Serious', N'Critical')),
        CONSTRAINT  CK__TransportIncident__Status       CHECK (Status IN (N'Open', N'Under review', N'Closed')),
        CONSTRAINT  CK__TransportIncident__By           CHECK (ReportedBy IN (N'Office', N'Driver')),
        CONSTRAINT  CK__TransportIncident__Lat          CHECK (Latitude IS NULL OR Latitude BETWEEN -90 AND 90),
        CONSTRAINT  CK__TransportIncident__Lng          CHECK (Longitude IS NULL OR Longitude BETWEEN -180 AND 180),
        CONSTRAINT  CK__TransportIncident__Cost         CHECK (EstimatedCost IS NULL OR EstimatedCost BETWEEN 0 AND 10000000),
        CONSTRAINT  CK__TransportIncident__Board        CHECK (StudentsOnBoard IS NULL OR StudentsOnBoard BETWEEN 0 AND 200)
    )
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX__TransportIncident__Date')
    CREATE INDEX IX__TransportIncident__Date ON Transport.Incident (IncidentDateTime, VehicleId) INCLUDE (Status, Severity, IncidentType) WHERE IsActive = 1;
GO
IF OBJECT_ID(N'[Transport].[IncidentStudent]', N'U') IS NULL
    CREATE TABLE [Transport].[IncidentStudent]
    (
        IncidentId          INT             NOT NULL,
        StudentId           INT             NOT NULL,
        IsInjured           BIT             NOT NULL   DEFAULT 0,
        ParentInformed      BIT             NOT NULL   DEFAULT 0,
        CONSTRAINT  PK__TransportIncidentStudent            PRIMARY KEY (IncidentId, StudentId),
        CONSTRAINT  FK__TransportIncidentStudent__Incident  FOREIGN KEY (IncidentId) REFERENCES Transport.Incident(IncidentId),
        CONSTRAINT  FK__TransportIncidentStudent__Student   FOREIGN KEY (StudentId) REFERENCES SchoolAcad.StudAdmnInfo(StudentId)
    )
GO
IF OBJECT_ID(N'[Transport].[IncidentFile]', N'U') IS NULL
    CREATE TABLE [Transport].[IncidentFile]
    (
        FileId              INT             NOT NULL   IDENTITY(1,1),
        IncidentId          INT             NOT NULL,
        FilePath            NVARCHAR(300)   NOT NULL,
        ContentType         NVARCHAR(50)    NOT NULL,
        FileName            NVARCHAR(150)   NULL,
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        CONSTRAINT  PK__TransportIncidentFile               PRIMARY KEY (FileId),
        CONSTRAINT  FK__TransportIncidentFile__Incident     FOREIGN KEY (IncidentId) REFERENCES Transport.Incident(IncidentId)
    )
GO
IF OBJECT_ID(N'[Transport].[IncidentLog]', N'U') IS NULL
    CREATE TABLE [Transport].[IncidentLog]
    (
        LogId               INT             NOT NULL   IDENTITY(1,1),
        IncidentId          INT             NOT NULL,
        Action              NVARCHAR(30)    NOT NULL,      -- Reported / Edited / Under review / Closed / Reopened / File added / File removed / Removed
        Remarks             NVARCHAR(500)   NULL,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__TransportIncidentLog                PRIMARY KEY (LogId),
        CONSTRAINT  FK__TransportIncidentLog__Incident      FOREIGN KEY (IncidentId) REFERENCES Transport.Incident(IncidentId)
    )
GO

/*--------------------------------------------------------------------------------------------------- fetch */
IF OBJECT_ID(N'Transport.FetchIncident', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchIncident AS SELECT 1'
GO
-- EXEC Transport.FetchIncident @FromDate = '2026-01-01', @ToDate = '2026-12-31'
ALTER PROCEDURE [Transport].[FetchIncident]
(
      @FromDate DATE = NULL, @ToDate DATE = NULL, @VehicleId SMALLINT = NULL, @Status NVARCHAR(20) = NULL, @IncidentId INT = NULL
    , @ShowRemoved BIT = 0, @DriverId INT = NULL
)
AS
BEGIN
    SET NOCOUNT ON;
    SELECT I.IncidentId, I.IncidentNo, I.IncidentDateTime, I.VehicleId, V.VehicleName, V.RegistrationNo, V.VehicleType,
           I.RouteId, R.RouteCode, R.RouteName, I.DriverId, LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N'')))) AS DriverName,
           I.Session, I.IncidentType, I.Severity, I.Location, I.Latitude, I.Longitude, I.Description, I.StudentsOnBoard,
           I.AnyInjury, I.InjuryDetails, I.PoliceComplaintNo, I.InsuranceClaimNo, I.EstimatedCost, I.ActionTaken,
           I.Status, I.ClosedRemarks, I.ClosedDateTime, I.ReportedBy, I.IsActive, I.RemovedReason,
           I.CreatedDateTime, ISNULL(CU.DisplayName, N'') AS ReportedByUser,
           (SELECT COUNT(1) FROM Transport.IncidentStudent X WHERE X.IncidentId = I.IncidentId) AS StudentsInvolved,
           (SELECT COUNT(1) FROM Transport.IncidentStudent X WHERE X.IncidentId = I.IncidentId AND X.IsInjured = 1) AS StudentsInjured,
           (SELECT COUNT(1) FROM Transport.IncidentStudent X WHERE X.IncidentId = I.IncidentId AND X.ParentInformed = 0) AS ParentsNotInformed,
           (SELECT COUNT(1) FROM Transport.IncidentFile F WHERE F.IncidentId = I.IncidentId AND F.IsActive = 1) AS Files,
           DATEDIFF(DAY, I.IncidentDateTime, ISNULL(I.ClosedDateTime, GETDATE())) AS DaysOpen
    FROM Transport.Incident I
    INNER JOIN Transport.Vehicle V ON V.VehicleId = I.VehicleId
    LEFT JOIN Transport.Route R ON R.RouteId = I.RouteId
    LEFT JOIN Transport.Driver D ON D.DriverId = I.DriverId
    LEFT JOIN Staff.BasicInfo S ON S.StaffId = D.StaffId
    LEFT JOIN HR.Users CU ON CU.UserId = I.CreatedUserId
    WHERE (@IncidentId IS NULL OR I.IncidentId = @IncidentId)
      AND (@IncidentId IS NOT NULL OR (
              (@FromDate IS NULL OR CAST(I.IncidentDateTime AS DATE) >= @FromDate)
          AND (@ToDate IS NULL OR CAST(I.IncidentDateTime AS DATE) <= @ToDate)
          AND (@VehicleId IS NULL OR I.VehicleId = @VehicleId)
          AND (@DriverId IS NULL OR I.DriverId = @DriverId)
          AND (@Status IS NULL OR I.Status = @Status)
          AND (I.IsActive = 1 OR @ShowRemoved = 1)))
    ORDER BY I.IncidentDateTime DESC, I.IncidentId DESC;
END
GO

IF OBJECT_ID(N'Transport.FetchIncidentDetail', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchIncidentDetail AS SELECT 1'
GO
-- Students involved, files and the log of one incident, as one list (Part = Student / File / Log).
ALTER PROCEDURE [Transport].[FetchIncidentDetail] ( @IncidentId INT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT N'Student' AS Part, X.StudentId AS Id, LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.MiddleName + N' ', N''), ISNULL(S.LastName, N'')))) AS Name,
           S.AdmissionNo AS Info, CONCAT(CM.ClassName, N' - ', SM.SectionName) AS Extra, S.Gender, S.PhotoPath,
           X.IsInjured, X.ParentInformed, CAST(NULL AS DATETIME) AS At, CAST(NULL AS NVARCHAR(50)) AS ContentType
    FROM Transport.IncidentStudent X
    INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = X.StudentId
    LEFT JOIN SchoolAcad.StudentClassEnrollment E ON E.StudentId = S.StudentId AND E.IsCurrent = 1
    LEFT JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = E.ClassSectionAllotmentId
    LEFT JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = CSA.ClassId
    LEFT JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CSA.SectionId
    WHERE X.IncidentId = @IncidentId
    UNION ALL
    SELECT N'File', F.FileId, F.FileName, NULL, NULL, NULL, NULL, NULL, NULL, F.CreatedDateTime, F.ContentType
    FROM Transport.IncidentFile F WHERE F.IncidentId = @IncidentId AND F.IsActive = 1
    UNION ALL
    SELECT N'Log', L.LogId, L.Action, L.Remarks, ISNULL(U.DisplayName, N''), NULL, NULL, NULL, NULL, L.CreatedDateTime, NULL
    FROM Transport.IncidentLog L LEFT JOIN HR.Users U ON U.UserId = L.CreatedUserId WHERE L.IncidentId = @IncidentId
    ORDER BY Part, At, Name;
END
GO

IF OBJECT_ID(N'Transport.FetchIncidentFile', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchIncidentFile AS SELECT 1'
GO
ALTER PROCEDURE [Transport].[FetchIncidentFile] ( @FileId INT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT F.FileId, F.IncidentId, F.FilePath, F.ContentType, I.DriverId, I.ReportedBy
    FROM Transport.IncidentFile F INNER JOIN Transport.Incident I ON I.IncidentId = F.IncidentId
    WHERE F.FileId = @FileId AND F.IsActive = 1;
END
GO

IF OBJECT_ID(N'Transport.FetchIncidentContext', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchIncidentContext AS SELECT 1'
GO
-- What the vehicle was doing at a time: the run (GPS trip, else its assignment), driver, route, the nearest GPS position
-- (within 15 minutes) and the students on that run. Used by "Fill from trip / GPS" on the incident form.
-- EXEC Transport.FetchIncidentContext @VehicleId = 1, @At = '2026-12-01 08:10'
ALTER PROCEDURE [Transport].[FetchIncidentContext] ( @VehicleId SMALLINT, @At DATETIME )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @AssignmentId INT, @DriverId INT, @Session NVARCHAR(10), @FromTrip BIT = 0;
    SELECT TOP 1 @AssignmentId = T.AssignmentId, @DriverId = T.DriverId, @Session = T.Session, @FromTrip = 1
    FROM Transport.GpsTrip T
    WHERE T.VehicleId = @VehicleId AND T.StartedAt <= DATEADD(MINUTE, 15, @At) AND ISNULL(T.EndedAt, GETDATE()) >= DATEADD(MINUTE, -30, @At)
    ORDER BY T.StartedAt DESC;
    IF @AssignmentId IS NULL
    BEGIN
        SET @Session = CASE WHEN CAST(@At AS TIME) < '12:00' THEN N'Morning' ELSE N'Evening' END;
        SELECT TOP 1 @AssignmentId = A.AssignmentId, @DriverId = A.DriverId
        FROM Transport.Assignment A
        WHERE A.VehicleId = @VehicleId AND A.IsActive = 1 AND A.EffectiveFrom <= CAST(@At AS DATE)
        ORDER BY CASE WHEN A.RouteType IN (@Session, N'Both') THEN 0 ELSE 1 END, A.EffectiveFrom DESC;
    END
    SELECT TOP 1 @VehicleId AS VehicleId, @AssignmentId AS AssignmentId, A.RouteId, R.RouteCode, R.RouteName, @DriverId AS DriverId,
           LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N'')))) AS DriverName, @Session AS Session, @FromTrip AS FromTrip,
           (SELECT COUNT(1) FROM Transport.StudentTransport ST WHERE ST.AssignmentId = @AssignmentId AND ST.Status = N'Active') AS StudentsOnBoard,
           P.Latitude, P.Longitude, P.RecordedAt AS GpsAt, P.SpeedKmh
    FROM (SELECT 1 AS One) X
    LEFT JOIN Transport.Assignment A ON A.AssignmentId = @AssignmentId
    LEFT JOIN Transport.Route R ON R.RouteId = A.RouteId
    LEFT JOIN Transport.Driver D ON D.DriverId = @DriverId
    LEFT JOIN Staff.BasicInfo S ON S.StaffId = D.StaffId
    OUTER APPLY (SELECT TOP 1 G.Latitude, G.Longitude, G.RecordedAt, G.SpeedKmh FROM Transport.GpsPoint G
                 WHERE G.VehicleId = @VehicleId AND G.RecordedAt BETWEEN DATEADD(MINUTE, -15, @At) AND DATEADD(MINUTE, 15, @At)
                 ORDER BY ABS(DATEDIFF(SECOND, G.RecordedAt, @At))) P;
END
GO

IF OBJECT_ID(N'Transport.FetchIncidentStudentPick', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchIncidentStudentPick AS SELECT 1'
GO
-- Students who use the vehicle (any of its runs), to pick those involved.
ALTER PROCEDURE [Transport].[FetchIncidentStudentPick] ( @VehicleId SMALLINT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT DISTINCT S.StudentId, LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.MiddleName + N' ', N''), ISNULL(S.LastName, N'')))) AS StudentName,
           S.AdmissionNo, S.Gender, S.PhotoPath, CONCAT(CM.ClassName, N' - ', SM.SectionName) AS ClassSectionName, R.RouteCode
    FROM Transport.StudentTransport T
    INNER JOIN Transport.Assignment A ON A.AssignmentId = T.AssignmentId
    INNER JOIN Transport.Route R ON R.RouteId = A.RouteId
    INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = T.StudentId
    LEFT JOIN SchoolAcad.StudentClassEnrollment E ON E.StudentId = S.StudentId AND E.IsCurrent = 1
    LEFT JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = E.ClassSectionAllotmentId
    LEFT JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = CSA.ClassId
    LEFT JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CSA.SectionId
    WHERE A.VehicleId = @VehicleId AND T.Status = N'Active'
    ORDER BY StudentName;
END
GO

IF OBJECT_ID(N'Transport.FetchIncidentCounts', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchIncidentCounts AS SELECT 1'
GO
-- For the transport dashboard.
ALTER PROCEDURE [Transport].[FetchIncidentCounts]
AS
BEGIN
    SET NOCOUNT ON;
    SELECT SUM(CASE WHEN Status = N'Open' THEN 1 ELSE 0 END) AS OpenCount,
           SUM(CASE WHEN Status = N'Under review' THEN 1 ELSE 0 END) AS ReviewCount,
           SUM(CASE WHEN Status <> N'Closed' AND Severity IN (N'Serious', N'Critical') THEN 1 ELSE 0 END) AS SeriousOpen,
           SUM(CASE WHEN IncidentDateTime >= DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1) THEN 1 ELSE 0 END) AS ThisMonth,
           SUM(CASE WHEN Status <> N'Closed' AND ReportedBy = N'Driver' THEN 1 ELSE 0 END) AS FromDrivers
    FROM Transport.Incident WHERE IsActive = 1;
END
GO

IF OBJECT_ID(N'Transport.FetchMyIncidents', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchMyIncidents AS SELECT 1'
GO
-- A driver's own incidents of the last 60 days (My Trip).
ALTER PROCEDURE [Transport].[FetchMyIncidents] ( @StaffId INT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT I.IncidentId, I.IncidentNo, I.IncidentDateTime, I.IncidentType, I.Severity, I.Status, I.Description, V.VehicleName, V.RegistrationNo,
           (SELECT COUNT(1) FROM Transport.IncidentFile F WHERE F.IncidentId = I.IncidentId AND F.IsActive = 1) AS Files,
           CAST(CASE WHEN I.ReportedBy = N'Driver' AND I.Status = N'Open' AND I.CreatedDateTime >= DATEADD(HOUR, -24, GETDATE()) THEN 1 ELSE 0 END AS BIT) AS CanAddPhoto
    FROM Transport.Incident I
    INNER JOIN Transport.Driver D ON D.DriverId = I.DriverId
    INNER JOIN Transport.Vehicle V ON V.VehicleId = I.VehicleId
    WHERE D.StaffId = @StaffId AND I.IsActive = 1 AND I.IncidentDateTime >= DATEADD(DAY, -60, GETDATE())
    ORDER BY I.IncidentDateTime DESC;
END
GO

/*--------------------------------------------------------------------------------------------------- merge */
IF OBJECT_ID(N'Transport.CheckIncident', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.CheckIncident AS SELECT 1'
GO
-- The checks shared by the office form and the driver's report. @Result is empty when fine.
ALTER PROCEDURE [Transport].[CheckIncident]
(
      @IncidentDateTime DATETIME, @IncidentType NVARCHAR(30), @Severity NVARCHAR(10), @Description NVARCHAR(1000)
    , @AnyInjury BIT, @InjuryDetails NVARCHAR(500), @Latitude DECIMAL(9,6), @Longitude DECIMAL(9,6), @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @Result = N'';
    IF @IncidentDateTime IS NULL SET @Result = N'Enter the date and time of the incident.';
    ELSE IF @IncidentDateTime > DATEADD(MINUTE, 10, GETDATE()) SET @Result = N'The incident time cannot be in the future.';
    ELSE IF @IncidentDateTime < DATEADD(YEAR, -2, GETDATE()) SET @Result = N'The incident is more than 2 years old.';
    ELSE IF ISNULL(@IncidentType, N'') NOT IN (N'Accident', N'Breakdown', N'Student injury', N'Misbehaviour', N'Missed stop / Late', N'Traffic fine', N'Other')
        SET @Result = N'Choose the type of incident.';
    ELSE IF ISNULL(@Severity, N'') NOT IN (N'Minor', N'Moderate', N'Serious', N'Critical') SET @Result = N'Choose how serious it is.';
    ELSE IF LEN(LTRIM(RTRIM(ISNULL(@Description, N'')))) < 5 SET @Result = N'Write what happened.';
    ELSE IF @AnyInjury = 1 AND LEN(LTRIM(RTRIM(ISNULL(@InjuryDetails, N'')))) = 0 SET @Result = N'Someone was hurt: write who and how.';
    ELSE IF @IncidentType = N'Student injury' AND @AnyInjury = 0 SET @Result = N'A student injury needs "Was anyone hurt?" set to Yes with the details.';
    ELSE IF CASE WHEN @Latitude IS NULL THEN 0 ELSE 1 END <> CASE WHEN @Longitude IS NULL THEN 0 ELSE 1 END SET @Result = N'Give both latitude and longitude, or neither.';
END
GO

IF OBJECT_ID(N'Transport.MergeIncident', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.MergeIncident AS SELECT 1'
GO
-- Office form: add (@EditId = 0) or edit an incident that is not closed. @StudentsJson: [{"StudentId":1,"IsInjured":true,"ParentInformed":false}]
ALTER PROCEDURE [Transport].[MergeIncident]
(
      @EditId INT = 0, @IncidentDateTime DATETIME, @VehicleId SMALLINT, @RouteId SMALLINT = NULL, @DriverId INT = NULL, @Session NVARCHAR(10) = NULL
    , @IncidentType NVARCHAR(30), @Severity NVARCHAR(10), @Location NVARCHAR(200) = NULL, @Latitude DECIMAL(9,6) = NULL, @Longitude DECIMAL(9,6) = NULL
    , @Description NVARCHAR(1000), @StudentsOnBoard SMALLINT = NULL, @AnyInjury BIT = 0, @InjuryDetails NVARCHAR(500) = NULL
    , @PoliceComplaintNo NVARCHAR(50) = NULL, @InsuranceClaimNo NVARCHAR(50) = NULL, @EstimatedCost DECIMAL(12,2) = NULL, @ActionTaken NVARCHAR(1000) = NULL
    , @StudentsJson NVARCHAR(MAX) = N'[]', @CreatedUserId SMALLINT, @LoginId BIGINT = 0
    , @NewId INT = NULL OUTPUT, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @Check NVARCHAR(350);
    SET @Location = NULLIF(LTRIM(RTRIM(@Location)), N''); SET @Description = LTRIM(RTRIM(ISNULL(@Description, N'')));
    SET @InjuryDetails = NULLIF(LTRIM(RTRIM(@InjuryDetails)), N''); SET @PoliceComplaintNo = NULLIF(LTRIM(RTRIM(@PoliceComplaintNo)), N'');
    SET @InsuranceClaimNo = NULLIF(LTRIM(RTRIM(@InsuranceClaimNo)), N''); SET @ActionTaken = NULLIF(LTRIM(RTRIM(@ActionTaken)), N'');
    SET @Session = NULLIF(@Session, N''); SET @AnyInjury = ISNULL(@AnyInjury, 0);
    IF @AnyInjury = 0 SET @InjuryDetails = NULL;

    EXEC Transport.CheckIncident @IncidentDateTime, @IncidentType, @Severity, @Description, @AnyInjury, @InjuryDetails, @Latitude, @Longitude, @Result = @Check OUTPUT;
    IF @Check <> N'' BEGIN SET @Result = @Check; RETURN 1; END
    IF NOT EXISTS (SELECT 1 FROM Transport.Vehicle WHERE VehicleId = @VehicleId) BEGIN SET @Result = N'Choose the vehicle.'; RETURN 1; END
    IF @RouteId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM Transport.Route WHERE RouteId = @RouteId) BEGIN SET @Result = N'Choose a route from the list.'; RETURN 1; END
    IF @DriverId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM Transport.Driver WHERE DriverId = @DriverId) BEGIN SET @Result = N'Choose a driver from the list.'; RETURN 1; END
    IF @Session IS NOT NULL AND @Session NOT IN (N'Morning', N'Evening', N'Other') BEGIN SET @Result = N'Choose the run: Morning, Evening or Other.'; RETURN 1; END
    IF @StudentsOnBoard IS NOT NULL AND @StudentsOnBoard NOT BETWEEN 0 AND 200 BEGIN SET @Result = N'Students on board must be between 0 and 200.'; RETURN 1; END
    IF @EstimatedCost IS NOT NULL AND @EstimatedCost NOT BETWEEN 0 AND 10000000 BEGIN SET @Result = N'The estimated cost must be between 0 and 1,00,00,000.'; RETURN 1; END
    IF ISJSON(ISNULL(@StudentsJson, N'[]')) <> 1 BEGIN SET @Result = N'The student list is not valid.'; RETURN 1; END

    DECLARE @Kids TABLE (StudentId INT PRIMARY KEY, IsInjured BIT, ParentInformed BIT);
    INSERT INTO @Kids (StudentId, IsInjured, ParentInformed)
    SELECT DISTINCT StudentId, ISNULL(IsInjured, 0), ISNULL(ParentInformed, 0)
    FROM OPENJSON(ISNULL(@StudentsJson, N'[]')) WITH (StudentId INT '$.StudentId', IsInjured BIT '$.IsInjured', ParentInformed BIT '$.ParentInformed')
    WHERE StudentId IS NOT NULL;
    IF (SELECT COUNT(1) FROM @Kids) > 90 BEGIN SET @Result = N'At most 90 students can be listed.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM @Kids K WHERE NOT EXISTS (SELECT 1 FROM SchoolAcad.StudAdmnInfo S WHERE S.StudentId = K.StudentId)) BEGIN SET @Result = N'Some students were not found.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM @Kids WHERE IsInjured = 1) AND @AnyInjury = 0 BEGIN SET @Result = N'A student is marked injured: set "Was anyone hurt?" to Yes and write the details.'; RETURN 1; END

    BEGIN TRAN;
    IF @EditId > 0
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM Transport.Incident WITH (UPDLOCK, HOLDLOCK) WHERE IncidentId = @EditId AND IsActive = 1) BEGIN ROLLBACK; SET @Result = N'Incident not found (it may be removed).'; RETURN 1; END
        IF EXISTS (SELECT 1 FROM Transport.Incident WHERE IncidentId = @EditId AND Status = N'Closed') BEGIN ROLLBACK; SET @Result = N'A closed incident cannot be changed. Reopen it first.'; RETURN 1; END
        UPDATE Transport.Incident SET IncidentDateTime = @IncidentDateTime, VehicleId = @VehicleId, RouteId = @RouteId, DriverId = @DriverId, Session = @Session,
               IncidentType = @IncidentType, Severity = @Severity, Location = @Location, Latitude = @Latitude, Longitude = @Longitude, Description = @Description,
               StudentsOnBoard = @StudentsOnBoard, AnyInjury = @AnyInjury, InjuryDetails = @InjuryDetails, PoliceComplaintNo = @PoliceComplaintNo,
               InsuranceClaimNo = @InsuranceClaimNo, EstimatedCost = @EstimatedCost, ActionTaken = @ActionTaken,
               ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE IncidentId = @EditId;
        DELETE FROM Transport.IncidentStudent WHERE IncidentId = @EditId;
        INSERT INTO Transport.IncidentStudent (IncidentId, StudentId, IsInjured, ParentInformed) SELECT @EditId, StudentId, IsInjured, ParentInformed FROM @Kids;
        INSERT INTO Transport.IncidentLog (IncidentId, Action, CreatedUserId, LoginId) VALUES (@EditId, N'Edited', @CreatedUserId, @LoginId);
        COMMIT;
        SET @NewId = @EditId; SET @Result = N'Incident updated.';
        RETURN 0;
    END
    INSERT INTO Transport.Incident (IncidentDateTime, VehicleId, RouteId, DriverId, Session, IncidentType, Severity, Location, Latitude, Longitude, Description,
                                    StudentsOnBoard, AnyInjury, InjuryDetails, PoliceComplaintNo, InsuranceClaimNo, EstimatedCost, ActionTaken, ReportedBy, CreatedUserId, LoginId)
    VALUES (@IncidentDateTime, @VehicleId, @RouteId, @DriverId, @Session, @IncidentType, @Severity, @Location, @Latitude, @Longitude, @Description,
            @StudentsOnBoard, @AnyInjury, @InjuryDetails, @PoliceComplaintNo, @InsuranceClaimNo, @EstimatedCost, @ActionTaken, N'Office', @CreatedUserId, @LoginId);
    SET @NewId = SCOPE_IDENTITY();
    INSERT INTO Transport.IncidentStudent (IncidentId, StudentId, IsInjured, ParentInformed) SELECT @NewId, StudentId, IsInjured, ParentInformed FROM @Kids;
    INSERT INTO Transport.IncidentLog (IncidentId, Action, Remarks, CreatedUserId, LoginId) VALUES (@NewId, N'Reported', N'Entered by the office', @CreatedUserId, @LoginId);
    COMMIT;
    SET @Result = CONCAT(N'Incident INC-', RIGHT(CONCAT(N'0000', @NewId), 5), N' recorded.');
    RETURN 0;
END
GO

IF OBJECT_ID(N'Transport.MergeDriverIncident', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.MergeDriverIncident AS SELECT 1'
GO
-- A driver reports from My Trip. The vehicle, route and run come from the driver's trip now (else today's latest trip, else the
-- driver's assignment). The time is now. At most 10 reports a day per driver.
ALTER PROCEDURE [Transport].[MergeDriverIncident]
(
      @StaffId INT, @IncidentType NVARCHAR(30), @Severity NVARCHAR(10), @Description NVARCHAR(1000), @AnyInjury BIT = 0, @InjuryDetails NVARCHAR(500) = NULL
    , @Location NVARCHAR(200) = NULL, @Latitude DECIMAL(9,6) = NULL, @Longitude DECIMAL(9,6) = NULL
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @NewId INT = NULL OUTPUT, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @Check NVARCHAR(350), @Now DATETIME = GETDATE(), @DriverId INT, @VehicleId SMALLINT, @AssignmentId INT, @Session NVARCHAR(10), @RouteId SMALLINT, @OnBoard SMALLINT;
    SET @Description = LTRIM(RTRIM(ISNULL(@Description, N''))); SET @InjuryDetails = NULLIF(LTRIM(RTRIM(@InjuryDetails)), N''); SET @Location = NULLIF(LTRIM(RTRIM(@Location)), N'');
    SET @AnyInjury = ISNULL(@AnyInjury, 0); IF @AnyInjury = 0 SET @InjuryDetails = NULL;
    SELECT @DriverId = DriverId FROM Transport.Driver WHERE StaffId = @StaffId AND IsActive = 1;
    IF @DriverId IS NULL BEGIN SET @Result = N'Your login is not linked to an active driver.'; RETURN 1; END
    EXEC Transport.CheckIncident @Now, @IncidentType, @Severity, @Description, @AnyInjury, @InjuryDetails, @Latitude, @Longitude, @Result = @Check OUTPUT;
    IF @Check <> N'' BEGIN SET @Result = @Check; RETURN 1; END
    IF (SELECT COUNT(1) FROM Transport.Incident WHERE DriverId = @DriverId AND ReportedBy = N'Driver' AND CreatedDateTime >= CAST(@Now AS DATE)) >= 10
    BEGIN SET @Result = N'You have sent 10 reports today. Call the transport office.'; RETURN 1; END

    SELECT TOP 1 @VehicleId = VehicleId, @AssignmentId = AssignmentId, @Session = Session
    FROM Transport.GpsTrip WHERE DriverId = @DriverId AND (EndedAt IS NULL OR TripDate = CAST(@Now AS DATE))
    ORDER BY CASE WHEN EndedAt IS NULL THEN 0 ELSE 1 END, StartedAt DESC;
    IF @VehicleId IS NULL
        SELECT TOP 1 @VehicleId = VehicleId, @AssignmentId = AssignmentId,
               @Session = CASE WHEN CAST(@Now AS TIME) < '12:00' THEN N'Morning' ELSE N'Evening' END
        FROM Transport.Assignment WHERE DriverId = @DriverId AND IsActive = 1 AND EffectiveFrom <= CAST(@Now AS DATE) ORDER BY EffectiveFrom DESC;
    IF @VehicleId IS NULL BEGIN SET @Result = N'No vehicle is assigned to you. Call the transport office to report it.'; RETURN 1; END
    SELECT @RouteId = RouteId FROM Transport.Assignment WHERE AssignmentId = @AssignmentId;
    SELECT @OnBoard = COUNT(1) FROM Transport.StudentTransport WHERE AssignmentId = @AssignmentId AND Status = N'Active';

    BEGIN TRAN;
    INSERT INTO Transport.Incident (IncidentDateTime, VehicleId, RouteId, DriverId, Session, IncidentType, Severity, Location, Latitude, Longitude, Description,
                                    StudentsOnBoard, AnyInjury, InjuryDetails, ReportedBy, CreatedUserId, LoginId)
    VALUES (@Now, @VehicleId, @RouteId, @DriverId, @Session, @IncidentType, @Severity, @Location, @Latitude, @Longitude, @Description,
            @OnBoard, @AnyInjury, @InjuryDetails, N'Driver', @CreatedUserId, @LoginId);
    SET @NewId = SCOPE_IDENTITY();
    INSERT INTO Transport.IncidentLog (IncidentId, Action, Remarks, CreatedUserId, LoginId) VALUES (@NewId, N'Reported', N'Reported by the driver from My Trip', @CreatedUserId, @LoginId);
    COMMIT;
    SET @Result = CONCAT(N'Report INC-', RIGHT(CONCAT(N'0000', @NewId), 5), N' sent to the transport office.');
    RETURN 0;
END
GO

IF OBJECT_ID(N'Transport.MergeIncidentStatus', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.MergeIncidentStatus AS SELECT 1'
GO
-- Action: Review (Open -> Under review), Close (needs the action taken and every involved student's parent informed), Reopen (needs a reason).
ALTER PROCEDURE [Transport].[MergeIncidentStatus]
(
      @IncidentId INT, @Action NVARCHAR(10), @ActionTaken NVARCHAR(1000) = NULL, @Remarks NVARCHAR(500) = NULL
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @Status NVARCHAR(20), @Pending INT;
    SET @ActionTaken = NULLIF(LTRIM(RTRIM(@ActionTaken)), N''); SET @Remarks = NULLIF(LTRIM(RTRIM(@Remarks)), N'');
    BEGIN TRAN;
    SELECT @Status = Status FROM Transport.Incident WITH (UPDLOCK, HOLDLOCK) WHERE IncidentId = @IncidentId AND IsActive = 1;
    IF @Status IS NULL BEGIN ROLLBACK; SET @Result = N'Incident not found (it may be removed).'; RETURN 1; END
    IF @Action = N'Review'
    BEGIN
        IF @Status <> N'Open' BEGIN ROLLBACK; SET @Result = N'Only an open incident can be moved to Under review.'; RETURN 1; END
        UPDATE Transport.Incident SET Status = N'Under review', ActionTaken = ISNULL(@ActionTaken, ActionTaken), ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId WHERE IncidentId = @IncidentId;
        INSERT INTO Transport.IncidentLog (IncidentId, Action, Remarks, CreatedUserId, LoginId) VALUES (@IncidentId, N'Under review', @Remarks, @CreatedUserId, @LoginId);
        COMMIT; SET @Result = N'Moved to Under review.'; RETURN 0;
    END
    IF @Action = N'Close'
    BEGIN
        IF @Status = N'Closed' BEGIN ROLLBACK; SET @Result = N'The incident is already closed.'; RETURN 1; END
        SET @ActionTaken = ISNULL(@ActionTaken, (SELECT ActionTaken FROM Transport.Incident WHERE IncidentId = @IncidentId));
        IF @ActionTaken IS NULL BEGIN ROLLBACK; SET @Result = N'Write the action taken before closing.'; RETURN 1; END
        SELECT @Pending = COUNT(1) FROM Transport.IncidentStudent WHERE IncidentId = @IncidentId AND ParentInformed = 0;
        IF @Pending > 0 BEGIN ROLLBACK; SET @Result = CONCAT(N'Inform the parents of ', @Pending, N' student', CASE WHEN @Pending = 1 THEN N'' ELSE N's' END, N' first (Edit > Students involved).'); RETURN 1; END
        UPDATE Transport.Incident SET Status = N'Closed', ActionTaken = @ActionTaken, ClosedRemarks = @Remarks, ClosedUserId = @CreatedUserId, ClosedDateTime = GETDATE(),
               ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId WHERE IncidentId = @IncidentId;
        INSERT INTO Transport.IncidentLog (IncidentId, Action, Remarks, CreatedUserId, LoginId) VALUES (@IncidentId, N'Closed', @Remarks, @CreatedUserId, @LoginId);
        COMMIT; SET @Result = N'Incident closed.'; RETURN 0;
    END
    IF @Action = N'Reopen'
    BEGIN
        IF @Status <> N'Closed' BEGIN ROLLBACK; SET @Result = N'Only a closed incident can be reopened.'; RETURN 1; END
        IF @Remarks IS NULL BEGIN ROLLBACK; SET @Result = N'Write why it is reopened.'; RETURN 1; END
        UPDATE Transport.Incident SET Status = N'Open', ClosedRemarks = NULL, ClosedUserId = NULL, ClosedDateTime = NULL,
               ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId WHERE IncidentId = @IncidentId;
        INSERT INTO Transport.IncidentLog (IncidentId, Action, Remarks, CreatedUserId, LoginId) VALUES (@IncidentId, N'Reopened', @Remarks, @CreatedUserId, @LoginId);
        COMMIT; SET @Result = N'Incident reopened.'; RETURN 0;
    END
    ROLLBACK; SET @Result = N'Unknown action.'; RETURN 1;
END
GO

IF OBJECT_ID(N'Transport.MergeIncidentRemove', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.MergeIncidentRemove AS SELECT 1'
GO
-- Removes (hides) an incident entered by mistake; the row and its log are kept.
ALTER PROCEDURE [Transport].[MergeIncidentRemove] ( @IncidentId INT, @Reason NVARCHAR(300), @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    SET @Reason = NULLIF(LTRIM(RTRIM(@Reason)), N'');
    IF @Reason IS NULL BEGIN SET @Result = N'Write why it is removed.'; RETURN 1; END
    UPDATE Transport.Incident SET IsActive = 0, RemovedReason = @Reason, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
    WHERE IncidentId = @IncidentId AND IsActive = 1;
    IF @@ROWCOUNT = 0 BEGIN SET @Result = N'Incident not found (it may be removed already).'; RETURN 1; END
    INSERT INTO Transport.IncidentLog (IncidentId, Action, Remarks, CreatedUserId, LoginId) VALUES (@IncidentId, N'Removed', @Reason, @CreatedUserId, @LoginId);
    SET @Result = N'Incident removed.';
    RETURN 0;
END
GO

IF OBJECT_ID(N'Transport.MergeIncidentFile', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.MergeIncidentFile AS SELECT 1'
GO
-- Action Add (at most 8 files; @StaffId set = a driver adding a photo to their own open report within 24 hours) or Remove (@FileId).
ALTER PROCEDURE [Transport].[MergeIncidentFile]
(
      @Action NVARCHAR(10), @IncidentId INT = NULL, @FileId INT = NULL, @FilePath NVARCHAR(300) = NULL, @ContentType NVARCHAR(50) = NULL, @FileName NVARCHAR(150) = NULL
    , @StaffId INT = NULL, @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF @Action = N'Remove'
    BEGIN
        SELECT @IncidentId = F.IncidentId FROM Transport.IncidentFile F INNER JOIN Transport.Incident I ON I.IncidentId = F.IncidentId
        WHERE F.FileId = @FileId AND F.IsActive = 1 AND I.IsActive = 1 AND I.Status <> N'Closed';
        IF @IncidentId IS NULL BEGIN SET @Result = N'File not found, or the incident is closed.'; RETURN 1; END
        UPDATE Transport.IncidentFile SET IsActive = 0 WHERE FileId = @FileId;
        INSERT INTO Transport.IncidentLog (IncidentId, Action, CreatedUserId, LoginId) VALUES (@IncidentId, N'File removed', @CreatedUserId, @LoginId);
        SET @Result = N'File removed.'; RETURN 0;
    END
    IF @Action <> N'Add' OR @FilePath IS NULL BEGIN SET @Result = N'Unknown action.'; RETURN 1; END
    IF NOT EXISTS (SELECT 1 FROM Transport.Incident WHERE IncidentId = @IncidentId AND IsActive = 1 AND Status <> N'Closed')
    BEGIN SET @Result = N'Incident not found, or it is closed.'; RETURN 1; END
    IF @StaffId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM Transport.Incident I INNER JOIN Transport.Driver D ON D.DriverId = I.DriverId
                                            WHERE I.IncidentId = @IncidentId AND D.StaffId = @StaffId AND I.ReportedBy = N'Driver' AND I.Status = N'Open'
                                              AND I.CreatedDateTime >= DATEADD(HOUR, -24, GETDATE()))
    BEGIN SET @Result = N'You can add photos only to your own report, within 24 hours.'; RETURN 1; END
    BEGIN TRAN;
    IF (SELECT COUNT(1) FROM Transport.IncidentFile WITH (UPDLOCK, HOLDLOCK) WHERE IncidentId = @IncidentId AND IsActive = 1) >= 8
    BEGIN ROLLBACK; SET @Result = N'An incident can have at most 8 files.'; RETURN 1; END
    INSERT INTO Transport.IncidentFile (IncidentId, FilePath, ContentType, FileName, CreatedUserId) VALUES (@IncidentId, @FilePath, @ContentType, NULLIF(LTRIM(RTRIM(@FileName)), N''), @CreatedUserId);
    INSERT INTO Transport.IncidentLog (IncidentId, Action, Remarks, CreatedUserId, LoginId) VALUES (@IncidentId, N'File added', NULLIF(LTRIM(RTRIM(@FileName)), N''), @CreatedUserId, @LoginId);
    COMMIT;
    SET @Result = N'File added.'; RETURN 0;
END
GO
