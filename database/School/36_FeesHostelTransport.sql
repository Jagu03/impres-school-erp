/*=========================================================================================================
  Fees & Billing, phase 3B: hostel and transport fees (approved 2026-12-04, "Admission and Billing Review", D5-D9).
    - Hostel and transport fees are fee heads with ServiceType = 'Hostel' / 'Transport' (made by EnsureServiceHeads).
      They are not in the class fee structure: their rates are set per hostel / room type or per route / stop.
    - A rate covers a period (e.g. Term 1: 1 Jun - 30 Sep) and falls due on a date. Raising the fees looks at each
      student's bed (Hostel.StudentAllocation) or bus (Transport.StudentTransport) and charges every rate period the
      stay touches; a pro-rata rate is charged by months stayed in the period (joining or leaving mid-term).
      The most specific rate wins (room type over hostel over every hostel; stop over route over every route).
    - The lines are ordinary fee lines (Source 'Hostel' / 'Transport'): they are collected at Fee Collection, get
      fines, scholarships, receipts and the ledger like any other fee.
    - Raising again is safe: it adds what is missing, lowers a line when the stay got shorter (never below what is
      paid, waived or given as concession) and stops untouched lines of periods after the student left.
    - Status per student: Paid (nothing left), Partially Paid, Not Paid, Not Billed (uses the service, no fee raised).
      Unpaid hostel / transport fees never block the bed or the bus (D9).
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

/*--------------------------------------------------------------------------------------------------- tables */
IF COL_LENGTH(N'Fees.FeeHead', N'ServiceType') IS NULL ALTER TABLE Fees.FeeHead ADD ServiceType NVARCHAR(10) NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = N'CK__FeesFeeHead__ServiceType')
    ALTER TABLE Fees.FeeHead ADD CONSTRAINT CK__FeesFeeHead__ServiceType CHECK (ServiceType IS NULL OR ServiceType IN (N'Hostel', N'Transport'));
GO
-- what the line was raised for, e.g. "Boys Hostel · Double Sharing · Room 104" or "Route 3 · Saravanampatti"
IF COL_LENGTH(N'Fees.FeeDemand', N'ServiceRef') IS NULL ALTER TABLE Fees.FeeDemand ADD ServiceRef NVARCHAR(200) NULL;
GO
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = N'CK__FeesFeeDemand__Source' AND definition NOT LIKE N'%Transport%')
BEGIN
    ALTER TABLE Fees.FeeDemand DROP CONSTRAINT CK__FeesFeeDemand__Source;
    ALTER TABLE Fees.FeeDemand ADD CONSTRAINT CK__FeesFeeDemand__Source CHECK (Source IN (N'Generated', N'Manual', N'Fine', N'Hostel', N'Transport'));
END
GO
-- one hostel / transport line per student, sub-fee and year
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX__FeesFeeDemand__Service')
    CREATE UNIQUE INDEX UX__FeesFeeDemand__Service ON Fees.FeeDemand (StudentId, FinYearId, FeeSubHeadId) WHERE Status = N'Active' AND Source IN (N'Hostel', N'Transport');
GO
IF OBJECT_ID(N'Fees.ServiceRate', N'U') IS NULL
    CREATE TABLE Fees.ServiceRate
    (
        RateId           INT            NOT NULL IDENTITY(1,1),
        FinYearId        SMALLINT       NOT NULL,
        ServiceType      NVARCHAR(10)   NOT NULL,
        HostelId         SMALLINT       NULL,          -- Hostel: NULL = every hostel
        HostelRoomTypeId TINYINT        NULL,          -- Hostel: NULL = every room type
        RouteId          SMALLINT       NULL,          -- Transport: NULL = every route
        StopId           INT            NULL,          -- Transport: NULL = every stop of the route
        FeeSubHeadId     INT            NOT NULL,
        Amount           DECIMAL(12,2)  NOT NULL,
        PeriodFrom       DATE           NOT NULL,
        PeriodTo         DATE           NOT NULL,
        DueDate          DATE           NOT NULL,
        ProRata          BIT            NOT NULL DEFAULT 1,     -- charge by months stayed in the period
        IsActive         BIT            NOT NULL DEFAULT 1,
        CreatedUserId    SMALLINT       NOT NULL,
        CreatedDateTime  DATETIME       NOT NULL DEFAULT GETDATE(),
        ModifiedUserId   SMALLINT       NULL,
        ModifiedDateTime DATETIME       NULL,
        LoginId          BIGINT         NOT NULL,
        CONSTRAINT PK__FeesServiceRate PRIMARY KEY (RateId),
        CONSTRAINT CK__FeesServiceRate__Type CHECK (ServiceType IN (N'Hostel', N'Transport')),
        CONSTRAINT CK__FeesServiceRate__Keys CHECK ((ServiceType = N'Hostel' AND RouteId IS NULL AND StopId IS NULL)
                                                 OR (ServiceType = N'Transport' AND HostelId IS NULL AND HostelRoomTypeId IS NULL)),
        CONSTRAINT CK__FeesServiceRate__Amount CHECK (Amount > 0),
        CONSTRAINT CK__FeesServiceRate__Period CHECK (PeriodTo >= PeriodFrom),
        CONSTRAINT FK__FeesServiceRate__Year FOREIGN KEY (FinYearId) REFERENCES Fees.FinancialYear(FinYearId),
        CONSTRAINT FK__FeesServiceRate__Sub FOREIGN KEY (FeeSubHeadId) REFERENCES Fees.FeeSubHead(FeeSubHeadId),
        CONSTRAINT FK__FeesServiceRate__Hostel FOREIGN KEY (HostelId) REFERENCES Hostel.HostelMaster(HostelId),
        CONSTRAINT FK__FeesServiceRate__RoomType FOREIGN KEY (HostelRoomTypeId) REFERENCES Hostel.RoomType(HostelRoomTypeId),
        CONSTRAINT FK__FeesServiceRate__Route FOREIGN KEY (RouteId) REFERENCES Transport.Route(RouteId),
        CONSTRAINT FK__FeesServiceRate__Stop FOREIGN KEY (StopId) REFERENCES Transport.Stop(StopId)
    );
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX__FeesServiceRate__Key')
    CREATE UNIQUE INDEX UX__FeesServiceRate__Key ON Fees.ServiceRate (FinYearId, FeeSubHeadId, HostelId, HostelRoomTypeId, RouteId, StopId) WHERE IsActive = 1;
GO

/*============================================================================================ the service heads */
IF OBJECT_ID(N'Fees.EnsureServiceHeads', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.EnsureServiceHeads AS SELECT 1'
GO
-- Makes the "Hostel Fee" (Term 1-3, Mess Fee), "Hostel Caution Deposit" (refundable) and "Transport Fee" (Term 1-3)
-- fees once. More sub-fees can be added to them in Fees & Sub-fees.
ALTER PROCEDURE [Fees].[EnsureServiceHeads] ( @CreatedUserId SMALLINT, @LoginId BIGINT = 0 )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @H TABLE (HeadName NVARCHAR(80), HeadCode NVARCHAR(10), Color NVARCHAR(9), ServiceType NVARCHAR(10), Ord SMALLINT);
    INSERT INTO @H VALUES (N'Hostel Fee', N'HST', N'#0d9488', N'Hostel', 20), (N'Hostel Caution Deposit', N'HCD', N'#0f766e', N'Hostel', 21),
                          (N'Transport Fee', N'TRN', N'#ea580c', N'Transport', 22);
    -- an existing fee with the same name becomes the service fee
    UPDATE F SET ServiceType = H.ServiceType FROM Fees.FeeHead F INNER JOIN @H H ON H.HeadName = F.HeadName WHERE F.ServiceType IS NULL AND F.IsFine = 0
      AND NOT EXISTS (SELECT 1 FROM Fees.FeeStructure S INNER JOIN Fees.FeeSubHead SH ON SH.FeeSubHeadId = S.FeeSubHeadId WHERE SH.FeeHeadId = F.FeeHeadId);
    INSERT INTO Fees.FeeHead (HeadName, HeadCode, Color, DisplayOrder, IsActive, ServiceType, CreatedUserId, LoginId)
    SELECT H.HeadName,
           CASE WHEN NOT EXISTS (SELECT 1 FROM Fees.FeeHead X WHERE X.HeadCode = H.HeadCode) THEN H.HeadCode ELSE CONCAT(LEFT(H.HeadCode, 2), N'X', H.Ord) END,
           H.Color, H.Ord, 1, H.ServiceType, @CreatedUserId, @LoginId
    FROM @H H WHERE NOT EXISTS (SELECT 1 FROM Fees.FeeHead F WHERE F.HeadName = H.HeadName);

    DECLARE @S TABLE (HeadName NVARCHAR(80), SubHeadName NVARCHAR(80), IsRefundable BIT, Ord SMALLINT);
    INSERT INTO @S VALUES (N'Hostel Fee', N'Term 1', 0, 1), (N'Hostel Fee', N'Term 2', 0, 2), (N'Hostel Fee', N'Term 3', 0, 3), (N'Hostel Fee', N'Mess Fee', 0, 4),
                          (N'Hostel Caution Deposit', N'Caution Deposit', 1, 1),
                          (N'Transport Fee', N'Term 1', 0, 1), (N'Transport Fee', N'Term 2', 0, 2), (N'Transport Fee', N'Term 3', 0, 3);
    INSERT INTO Fees.FeeSubHead (FeeHeadId, SubHeadName, IsRefundable, DisplayOrder, IsActive, CreatedUserId, LoginId)
    SELECT F.FeeHeadId, S.SubHeadName, S.IsRefundable, S.Ord, 1, @CreatedUserId, @LoginId
    FROM @S S INNER JOIN Fees.FeeHead F ON F.HeadName = S.HeadName AND F.ServiceType IS NOT NULL
    WHERE NOT EXISTS (SELECT 1 FROM Fees.FeeSubHead X WHERE X.FeeHeadId = F.FeeHeadId)
      AND NOT EXISTS (SELECT 1 FROM Fees.FeeSubHead X WHERE X.FeeHeadId = F.FeeHeadId AND X.SubHeadName = S.SubHeadName);
    SET NOCOUNT OFF;
END
GO

/*======================================================================================================= rates */
IF OBJECT_ID(N'Fees.FetchServiceRates', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.FetchServiceRates AS SELECT 1'
GO
ALTER PROCEDURE [Fees].[FetchServiceRates] ( @FinYearId SMALLINT, @ServiceType NVARCHAR(10) )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT R.RateId, R.FinYearId, R.ServiceType, R.HostelId, HM.HostelName, R.HostelRoomTypeId, RT.RoomTypeName, R.RouteId, TR.RouteName, R.StopId, TS.StopName,
           R.FeeSubHeadId, H.HeadName, H.HeadCode, H.Color, S.SubHeadName, S.IsRefundable, R.Amount, R.PeriodFrom, R.PeriodTo, R.DueDate, R.ProRata, R.IsActive,
           CASE WHEN R.ServiceType = N'Hostel' THEN CONCAT(ISNULL(HM.HostelName, N'Every hostel'), N' · ', ISNULL(RT.RoomTypeName, N'every room type'))
                ELSE CONCAT(ISNULL(TR.RouteName, N'Every route'), N' · ', ISNULL(TS.StopName, N'every stop')) END AS AppliesTo,
           (SELECT COUNT(1) FROM Fees.FeeDemand D WHERE D.FinYearId = R.FinYearId AND D.FeeSubHeadId = R.FeeSubHeadId AND D.Status = N'Active' AND D.Source = R.ServiceType) AS Raised
    FROM Fees.ServiceRate R
    INNER JOIN Fees.FeeSubHead S ON S.FeeSubHeadId = R.FeeSubHeadId
    INNER JOIN Fees.FeeHead H ON H.FeeHeadId = S.FeeHeadId
    LEFT JOIN Hostel.HostelMaster HM ON HM.HostelId = R.HostelId
    LEFT JOIN Hostel.RoomType RT ON RT.HostelRoomTypeId = R.HostelRoomTypeId
    LEFT JOIN Transport.Route TR ON TR.RouteId = R.RouteId
    LEFT JOIN Transport.Stop TS ON TS.StopId = R.StopId
    WHERE R.FinYearId = @FinYearId AND R.ServiceType = @ServiceType
    ORDER BY R.IsActive DESC, H.DisplayOrder, S.DisplayOrder, R.PeriodFrom, HM.HostelName, RT.RoomTypeName, TR.RouteName, TS.StopOrder;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Fees.MergeServiceRate', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.MergeServiceRate AS SELECT 1'
GO
-- Adds (@EditId 0) or changes a rate. Fees already raised are not changed by editing a rate; raise again to apply.
ALTER PROCEDURE [Fees].[MergeServiceRate]
(
      @EditId INT = 0, @FinYearId SMALLINT, @ServiceType NVARCHAR(10), @HostelId SMALLINT = NULL, @HostelRoomTypeId TINYINT = NULL
    , @RouteId SMALLINT = NULL, @StopId INT = NULL, @FeeSubHeadId INT, @Amount DECIMAL(12,2), @PeriodFrom DATE, @PeriodTo DATE, @DueDate DATE
    , @ProRata BIT = 1, @IsActive BIT = 1, @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @From DATE, @To DATE, @Closed BIT;
    SELECT @From = FromDate, @To = ToDate, @Closed = IsClosed FROM Fees.FinancialYear WHERE FinYearId = @FinYearId;
    IF @From IS NULL BEGIN SET @Result = N'Choose the financial year.'; RETURN 1; END
    IF @Closed = 1 BEGIN SET @Result = N'This financial year is closed.'; RETURN 1; END
    IF @ServiceType NOT IN (N'Hostel', N'Transport') BEGIN SET @Result = N'Choose hostel or transport.'; RETURN 1; END
    IF NOT EXISTS (SELECT 1 FROM Fees.FeeSubHead S INNER JOIN Fees.FeeHead H ON H.FeeHeadId = S.FeeHeadId WHERE S.FeeSubHeadId = @FeeSubHeadId AND H.ServiceType = @ServiceType)
    BEGIN SET @Result = CONCAT(N'Choose a sub-fee of a ', LOWER(@ServiceType), N' fee.'); RETURN 1; END
    IF ISNULL(@Amount, 0) <= 0 OR @Amount > 1000000 BEGIN SET @Result = N'Enter the amount (up to 10,00,000).'; RETURN 1; END
    IF @PeriodFrom IS NULL OR @PeriodTo IS NULL OR @PeriodTo < @PeriodFrom OR @PeriodFrom < @From OR @PeriodTo > @To
    BEGIN SET @Result = N'The period must be inside the financial year, from before to.'; RETURN 1; END
    IF @DueDate IS NULL OR @DueDate < @From OR @DueDate > @To BEGIN SET @Result = N'The due date must be inside the financial year.'; RETURN 1; END
    IF @ServiceType = N'Hostel' SELECT @RouteId = NULL, @StopId = NULL ELSE SELECT @HostelId = NULL, @HostelRoomTypeId = NULL;
    IF @StopId IS NOT NULL SET @RouteId = (SELECT RouteId FROM Transport.Stop WHERE StopId = @StopId);
    IF ISNULL(@IsActive, 1) = 1 AND EXISTS (SELECT 1 FROM Fees.ServiceRate WHERE IsActive = 1 AND RateId <> @EditId AND FinYearId = @FinYearId AND FeeSubHeadId = @FeeSubHeadId
               AND ISNULL(HostelId, -1) = ISNULL(@HostelId, -1) AND ISNULL(HostelRoomTypeId, 0) = ISNULL(@HostelRoomTypeId, 0)
               AND ISNULL(RouteId, -1) = ISNULL(@RouteId, -1) AND ISNULL(StopId, -1) = ISNULL(@StopId, -1))
    BEGIN SET @Result = N'This sub-fee already has a rate for the same hostel / room type or route / stop. Change that one.'; RETURN 1; END
    IF @EditId = 0
    BEGIN
        INSERT INTO Fees.ServiceRate (FinYearId, ServiceType, HostelId, HostelRoomTypeId, RouteId, StopId, FeeSubHeadId, Amount, PeriodFrom, PeriodTo, DueDate, ProRata, IsActive, CreatedUserId, LoginId)
        VALUES (@FinYearId, @ServiceType, @HostelId, @HostelRoomTypeId, @RouteId, @StopId, @FeeSubHeadId, @Amount, @PeriodFrom, @PeriodTo, @DueDate, ISNULL(@ProRata, 1), ISNULL(@IsActive, 1), @CreatedUserId, @LoginId);
        SET @Result = N'Rate added. Raise the fees to charge it.';
    END
    ELSE
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM Fees.ServiceRate WHERE RateId = @EditId AND ServiceType = @ServiceType) BEGIN SET @Result = N'Rate not found.'; RETURN 1; END
        UPDATE Fees.ServiceRate SET FinYearId = @FinYearId, HostelId = @HostelId, HostelRoomTypeId = @HostelRoomTypeId, RouteId = @RouteId, StopId = @StopId,
               FeeSubHeadId = @FeeSubHeadId, Amount = @Amount, PeriodFrom = @PeriodFrom, PeriodTo = @PeriodTo, DueDate = @DueDate, ProRata = ISNULL(@ProRata, 1),
               IsActive = ISNULL(@IsActive, 1), ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE RateId = @EditId;
        SET @Result = N'Rate saved. Fees already raised keep their amount; raise again to add new lines.';
    END
    RETURN 0;
END
GO

/*================================================================================= who uses the service, and when */
-- Each student's use of the hostel / bus that touches the financial year: the span (first day to last day, open =
-- the year end) and the latest bed or bus with what the rate is chosen by.
CREATE OR ALTER FUNCTION Fees.fnServiceStay(@FinYearId SMALLINT, @ServiceType NVARCHAR(10))
RETURNS TABLE
AS RETURN
    WITH Y AS (SELECT FromDate, ToDate FROM Fees.FinancialYear WHERE FinYearId = @FinYearId),
    H AS (
        SELECT A.StudentId, A.CheckInDate AS FromDate, ISNULL(A.CheckOutDate, Y.ToDate) AS ToDate, A.Status,
               RM.HostelId, RM.HostelRoomTypeId, CAST(NULL AS SMALLINT) AS RouteId, CAST(NULL AS INT) AS StopId,
               CONCAT(HM.HostelName, N' · ', RT.RoomTypeName, N' · Room ', RM.RoomNo, N' bed ', B.BedNo) AS ServiceRef,
               ROW_NUMBER() OVER (PARTITION BY A.StudentId ORDER BY CASE WHEN A.Status = N'Allocated' THEN 0 ELSE 1 END, A.CheckInDate DESC, A.AllocationId DESC) AS Rn
        FROM Hostel.StudentAllocation A CROSS JOIN Y
        INNER JOIN Hostel.Bed B ON B.BedId = A.BedId
        INNER JOIN Hostel.Room RM ON RM.HostelRoomId = B.HostelRoomId
        INNER JOIN Hostel.HostelMaster HM ON HM.HostelId = RM.HostelId
        INNER JOIN Hostel.RoomType RT ON RT.HostelRoomTypeId = RM.HostelRoomTypeId
        WHERE @ServiceType = N'Hostel' AND A.CheckInDate <= Y.ToDate AND ISNULL(A.CheckOutDate, Y.ToDate) >= Y.FromDate
    ),
    T AS (
        SELECT ST.StudentId, ST.FromDate, ISNULL(ST.ToDate, Y.ToDate) AS ToDate, CASE WHEN ST.Status = N'Active' THEN N'Allocated' ELSE N'Ended' END AS Status,
               CAST(NULL AS SMALLINT) AS HostelId, CAST(NULL AS TINYINT) AS HostelRoomTypeId, AS1.RouteId, ISNULL(ST.PickupStopId, ST.DropStopId) AS StopId,
               CONCAT(TR.RouteName, N' · ', ISNULL(PS.StopName, DS.StopName)) AS ServiceRef,
               ROW_NUMBER() OVER (PARTITION BY ST.StudentId ORDER BY CASE WHEN ST.Status = N'Active' THEN 0 ELSE 1 END, ST.FromDate DESC, ST.StudentTransportId DESC) AS Rn
        FROM Transport.StudentTransport ST CROSS JOIN Y
        INNER JOIN Transport.Assignment AS1 ON AS1.AssignmentId = ST.AssignmentId
        INNER JOIN Transport.Route TR ON TR.RouteId = AS1.RouteId
        LEFT JOIN Transport.Stop PS ON PS.StopId = ST.PickupStopId
        LEFT JOIN Transport.Stop DS ON DS.StopId = ST.DropStopId
        WHERE @ServiceType = N'Transport' AND ST.FromDate <= Y.ToDate AND ISNULL(ST.ToDate, Y.ToDate) >= Y.FromDate
    ),
    U AS (SELECT * FROM H UNION ALL SELECT * FROM T)
    SELECT L.StudentId, S.StayFrom, S.StayTo, L.Status AS CurrentStatus, L.HostelId, L.HostelRoomTypeId, L.RouteId, L.StopId, L.ServiceRef
    FROM U L
    CROSS APPLY (SELECT MIN(X.FromDate) AS StayFrom, MAX(X.ToDate) AS StayTo FROM U X WHERE X.StudentId = L.StudentId) S
    WHERE L.Rn = 1;
GO

-- What each student should be charged for each rate period of the year: the most specific matching rate, and the
-- amount for the months stayed in the period (whole amount when the rate is not pro-rata).
CREATE OR ALTER FUNCTION Fees.fnServiceCharge(@FinYearId SMALLINT, @ServiceType NVARCHAR(10))
RETURNS TABLE
AS RETURN
    SELECT X.StudentId, X.FeeSubHeadId, X.RateId, X.DueDate, X.ServiceRef, X.StayFrom, X.StayTo, X.PeriodFrom, X.PeriodTo, X.RateAmount, X.Months, X.PeriodMonths,
           CAST(CASE WHEN X.ProRata = 1 THEN ROUND(X.RateAmount * X.Months / X.PeriodMonths, 0) ELSE X.RateAmount END AS DECIMAL(12,2)) AS Amount
    FROM (
        SELECT S.StudentId, R.FeeSubHeadId, R.RateId, R.DueDate, S.ServiceRef, S.StayFrom, S.StayTo, R.PeriodFrom, R.PeriodTo, R.Amount AS RateAmount, R.ProRata,
               CASE WHEN CASE WHEN S.StayFrom > R.PeriodFrom THEN S.StayFrom ELSE R.PeriodFrom END > CASE WHEN S.StayTo < R.PeriodTo THEN S.StayTo ELSE R.PeriodTo END THEN 0
                    ELSE DATEDIFF(MONTH, CASE WHEN S.StayFrom > R.PeriodFrom THEN S.StayFrom ELSE R.PeriodFrom END,
                                         CASE WHEN S.StayTo < R.PeriodTo THEN S.StayTo ELSE R.PeriodTo END) + 1 END AS Months,
               DATEDIFF(MONTH, R.PeriodFrom, R.PeriodTo) + 1 AS PeriodMonths,
               ROW_NUMBER() OVER (PARTITION BY S.StudentId, R.FeeSubHeadId
                                  ORDER BY CASE WHEN R.HostelRoomTypeId IS NOT NULL OR R.StopId IS NOT NULL THEN 2 ELSE 0 END
                                         + CASE WHEN R.HostelId IS NOT NULL OR R.RouteId IS NOT NULL THEN 1 ELSE 0 END DESC, R.RateId DESC) AS Rn
        FROM Fees.fnServiceStay(@FinYearId, @ServiceType) S
        INNER JOIN Fees.ServiceRate R ON R.FinYearId = @FinYearId AND R.ServiceType = @ServiceType AND R.IsActive = 1
             AND (R.HostelId IS NULL OR R.HostelId = S.HostelId) AND (R.HostelRoomTypeId IS NULL OR R.HostelRoomTypeId = S.HostelRoomTypeId)
             AND (R.RouteId IS NULL OR R.RouteId = S.RouteId) AND (R.StopId IS NULL OR R.StopId = S.StopId)
    ) X
    WHERE X.Rn = 1;
GO

/*============================================================================================== raise the fees */
IF OBJECT_ID(N'Fees.FetchServiceDemandPreview', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.FetchServiceDemandPreview AS SELECT 1'
GO
-- What "Raise fees" would do, line by line: Add (new line), Lower (stay got shorter), Stop (untouched line of a
-- period after the student left), or Same.
ALTER PROCEDURE [Fees].[FetchServiceDemandPreview] ( @FinYearId SMALLINT, @ServiceType NVARCHAR(10), @StudentId INT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    ;WITH C AS (SELECT * FROM Fees.fnServiceCharge(@FinYearId, @ServiceType) WHERE @StudentId IS NULL OR StudentId = @StudentId),
    D AS (SELECT B.DemandId, D.StudentId, D.FeeSubHeadId, D.Amount, B.ConcessionAmount + B.WaivedAmount + B.Paid AS Settled, B.Balance, D.ServiceRef,
                 CAST(CASE WHEN EXISTS (SELECT 1 FROM Fees.FeeDemand F WHERE F.FineForDemandId = D.DemandId AND F.Status = N'Active') THEN 1 ELSE 0 END AS BIT) AS HasFine
          FROM Fees.FeeDemand D INNER JOIN Fees.fnDemandBalance() B ON B.DemandId = D.DemandId
          WHERE D.FinYearId = @FinYearId AND D.Source = @ServiceType AND (@StudentId IS NULL OR D.StudentId = @StudentId))
    SELECT COALESCE(C.StudentId, D.StudentId) AS StudentId, CONCAT_WS(N' ', ST.FirstName, ST.MiddleName, ST.LastName) AS StudentName, ST.AdmissionNo,
           CONCAT(CM.ClassName, N' - ', SM.SectionName) AS ClassSectionName, COALESCE(C.FeeSubHeadId, D.FeeSubHeadId) AS FeeSubHeadId, H.HeadName, S.SubHeadName, H.Color,
           COALESCE(C.ServiceRef, D.ServiceRef) AS ServiceRef, C.PeriodFrom, C.PeriodTo, C.DueDate, C.Months, C.PeriodMonths, C.RateAmount, C.Amount AS Charge,
           D.DemandId, D.Amount AS Raised, D.Settled,
           CASE WHEN D.DemandId IS NULL AND ISNULL(C.Amount, 0) > 0 THEN N'Add'
                WHEN D.DemandId IS NOT NULL AND ISNULL(C.Amount, 0) = 0 AND D.Settled = 0 AND D.HasFine = 0 THEN N'Stop'
                WHEN D.DemandId IS NOT NULL AND C.Amount > 0 AND C.Amount < D.Amount AND C.Amount >= D.Settled THEN N'Lower'
                WHEN D.DemandId IS NOT NULL THEN N'Same' ELSE N'None' END AS Action
    FROM C FULL OUTER JOIN D ON D.StudentId = C.StudentId AND D.FeeSubHeadId = C.FeeSubHeadId
    INNER JOIN SchoolAcad.StudAdmnInfo ST ON ST.StudentId = COALESCE(C.StudentId, D.StudentId)
    INNER JOIN Fees.FeeSubHead S ON S.FeeSubHeadId = COALESCE(C.FeeSubHeadId, D.FeeSubHeadId)
    INNER JOIN Fees.FeeHead H ON H.FeeHeadId = S.FeeHeadId
    LEFT JOIN SchoolAcad.StudentClassEnrollment E ON E.StudentId = ST.StudentId AND E.IsCurrent = 1
    LEFT JOIN SchoolAcad.ClassSectionAllotment CS ON CS.ClassSectionAllotmentId = E.ClassSectionAllotmentId
    LEFT JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = CS.ClassId
    LEFT JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CS.SectionId
    WHERE NOT (D.DemandId IS NULL AND ISNULL(C.Amount, 0) = 0)
    ORDER BY CM.DisplayOrder, SM.SectionName, StudentName, H.DisplayOrder, S.DisplayOrder;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Fees.MergeServiceDemand', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.MergeServiceDemand AS SELECT 1'
GO
-- Raises the hostel / transport fees of the year (all students, or one): adds missing lines, lowers lines whose stay
-- got shorter and stops untouched lines of periods after the student left. Safe to run again.
ALTER PROCEDURE [Fees].[MergeServiceDemand]
(
      @FinYearId SMALLINT, @ServiceType NVARCHAR(10), @StudentId INT = NULL
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Added INT = 0 OUTPUT, @Changed INT = 0 OUTPUT, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SELECT @Added = 0, @Changed = 0;
    DECLARE @Closed BIT, @YearName NVARCHAR(20);
    SELECT @Closed = IsClosed, @YearName = YearName FROM Fees.FinancialYear WHERE FinYearId = @FinYearId;
    IF @YearName IS NULL BEGIN SET @Result = N'Choose the financial year.'; RETURN 1; END
    IF @Closed = 1 BEGIN SET @Result = CONCAT(@YearName, N' is closed.'); RETURN 1; END
    IF @ServiceType NOT IN (N'Hostel', N'Transport') BEGIN SET @Result = N'Choose hostel or transport.'; RETURN 1; END
    IF NOT EXISTS (SELECT 1 FROM Fees.ServiceRate WHERE FinYearId = @FinYearId AND ServiceType = @ServiceType AND IsActive = 1)
    BEGIN SET @Result = CONCAT(N'Add the ', LOWER(@ServiceType), N' fee rates for ', @YearName, N' first.'); RETURN 1; END

    DECLARE @P TABLE (StudentId INT, FeeSubHeadId INT, ServiceRef NVARCHAR(200), DueDate DATE, Charge DECIMAL(12,2), DemandId INT, Action NVARCHAR(10),
                      PeriodFrom DATE, PeriodTo DATE, Months INT, PeriodMonths INT, RateAmount DECIMAL(12,2), Raised DECIMAL(12,2), Settled DECIMAL(12,2),
                      StudentName NVARCHAR(320), AdmissionNo NVARCHAR(30), ClassSectionName NVARCHAR(120), HeadName NVARCHAR(80), SubHeadName NVARCHAR(80), Color NVARCHAR(9));
    INSERT INTO @P (StudentId, StudentName, AdmissionNo, ClassSectionName, FeeSubHeadId, HeadName, SubHeadName, Color, ServiceRef, PeriodFrom, PeriodTo, DueDate, Months, PeriodMonths,
                    RateAmount, Charge, DemandId, Raised, Settled, Action)
    EXEC Fees.FetchServiceDemandPreview @FinYearId = @FinYearId, @ServiceType = @ServiceType, @StudentId = @StudentId;

    SET XACT_ABORT ON;
    BEGIN TRAN;
    DECLARE @Rc INT; EXEC @Rc = sp_getapplock @Resource = N'fees-demand', @LockMode = N'Exclusive', @LockTimeout = 30000;
    INSERT INTO Fees.FeeDemand (StudentId, FinYearId, FeeSubHeadId, ClassId, ClassSectionAllotmentId, DueDate, Amount, Source, ServiceRef, CreatedUserId, LoginId)
    SELECT P.StudentId, @FinYearId, P.FeeSubHeadId, CS.ClassId, E.ClassSectionAllotmentId, P.DueDate, P.Charge, @ServiceType, P.ServiceRef, @CreatedUserId, @LoginId
    FROM @P P
    INNER JOIN SchoolAcad.StudentClassEnrollment E ON E.StudentId = P.StudentId AND E.IsCurrent = 1
    INNER JOIN SchoolAcad.ClassSectionAllotment CS ON CS.ClassSectionAllotmentId = E.ClassSectionAllotmentId
    WHERE P.Action = N'Add'
      AND NOT EXISTS (SELECT 1 FROM Fees.FeeDemand D WHERE D.StudentId = P.StudentId AND D.FinYearId = @FinYearId AND D.FeeSubHeadId = P.FeeSubHeadId AND D.Status = N'Active');
    SET @Added = @@ROWCOUNT;
    UPDATE D SET Amount = P.Charge, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
    FROM Fees.FeeDemand D INNER JOIN @P P ON P.DemandId = D.DemandId
    WHERE P.Action = N'Lower' AND D.Status = N'Active' AND P.Charge >= D.ConcessionAmount + D.WaivedAmount;
    SET @Changed = @@ROWCOUNT;
    UPDATE D SET Status = N'Cancelled', ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
    FROM Fees.FeeDemand D INNER JOIN @P P ON P.DemandId = D.DemandId
    WHERE P.Action = N'Stop' AND D.Status = N'Active' AND D.ConcessionAmount = 0 AND D.WaivedAmount = 0
      AND NOT EXISTS (SELECT 1 FROM Fees.FeeReceiptLine L INNER JOIN Fees.FeeReceipt R ON R.ReceiptId = L.ReceiptId AND R.Status = N'Active' WHERE L.DemandId = D.DemandId);
    SET @Changed += @@ROWCOUNT;
    COMMIT;
    SET @Result = CASE WHEN @Added + @Changed = 0 THEN N'Nothing to change: every student already has the right fees.'
                       ELSE CONCAT(@Added, N' fee lines raised', CASE WHEN @Changed > 0 THEN CONCAT(N', ', @Changed, N' changed for students who left') ELSE N'' END, N'.') END;
    RETURN 0;
END
GO

/*====================================================================================================== status */
IF OBJECT_ID(N'Fees.FetchServiceFeeStatus', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.FetchServiceFeeStatus AS SELECT 1'
GO
-- Hostel / transport fee status of a year. @View = 'Student' (one row per student) or a consolidated view:
-- 'Hostel', 'RoomType', 'Route', 'Stop', 'Class', 'Month' (by due month). @AsOn decides what is due now / overdue.
-- Status: Paid (nothing left), Partially Paid, Not Paid, Not Billed (uses the service, no fee raised yet).
ALTER PROCEDURE [Fees].[FetchServiceFeeStatus]
(
      @FinYearId SMALLINT, @ServiceType NVARCHAR(10), @View NVARCHAR(10) = N'Student', @AsOn DATE = NULL, @Status NVARCHAR(20) = NULL
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @AsOn = ISNULL(@AsOn, CAST(GETDATE() AS DATE));
    -- the fee lines of the service (lines of a hostel / transport fee head, whatever raised them)
    DECLARE @L TABLE (DemandId INT PRIMARY KEY, StudentId INT, DueDate DATE, Net DECIMAL(12,2), Paid DECIMAL(12,2), Balance DECIMAL(12,2), ServiceRef NVARCHAR(200));
    INSERT INTO @L
    SELECT B.DemandId, B.StudentId, B.DueDate, B.Amount - B.ConcessionAmount - B.WaivedAmount, B.Paid, B.Balance, D.ServiceRef
    FROM Fees.fnDemandBalance() B
    INNER JOIN Fees.FeeDemand D ON D.DemandId = B.DemandId
    INNER JOIN Fees.FeeSubHead S ON S.FeeSubHeadId = B.FeeSubHeadId
    INNER JOIN Fees.FeeHead H ON H.FeeHeadId = S.FeeHeadId
    WHERE B.FinYearId = @FinYearId AND H.ServiceType = @ServiceType;

    DECLARE @S TABLE (StudentId INT PRIMARY KEY, Demand DECIMAL(12,2), Paid DECIMAL(12,2), Balance DECIMAL(12,2), DueNow DECIMAL(12,2), Overdue DECIMAL(12,2),
                      Lines INT, NextDue DATE, PayStatus NVARCHAR(20));
    INSERT INTO @S
    SELECT StudentId, SUM(Net), SUM(Paid), SUM(Balance), SUM(CASE WHEN DueDate <= @AsOn THEN Balance ELSE 0 END), SUM(CASE WHEN DueDate < @AsOn THEN Balance ELSE 0 END),
           COUNT(1), MIN(CASE WHEN Balance > 0 THEN DueDate END),
           CASE WHEN SUM(Balance) <= 0 THEN N'Paid' WHEN SUM(Paid) > 0 THEN N'Partially Paid' ELSE N'Not Paid' END
    FROM @L GROUP BY StudentId;
    -- students using the service with no fee raised
    INSERT INTO @S (StudentId, Demand, Paid, Balance, DueNow, Overdue, Lines, NextDue, PayStatus)
    SELECT X.StudentId, 0, 0, 0, 0, 0, 0, NULL, N'Not Billed'
    FROM Fees.fnServiceStay(@FinYearId, @ServiceType) X
    INNER JOIN SchoolAcad.StudAdmnInfo ST ON ST.StudentId = X.StudentId AND ST.StudentStatus = N'Active'
    WHERE X.CurrentStatus = N'Allocated' AND NOT EXISTS (SELECT 1 FROM @S S WHERE S.StudentId = X.StudentId);

    DECLARE @R TABLE (StudentId INT PRIMARY KEY, StudentName NVARCHAR(320), AdmissionNo NVARCHAR(30), Gender NVARCHAR(10), ClassId INT, ClassName NVARCHAR(100), ClassOrder INT,
                      ClassSectionName NVARCHAR(120), RollNo SMALLINT, FatherName NVARCHAR(100), ParentMobile VARCHAR(15),
                      GroupKey NVARCHAR(200), SubKey NVARCHAR(200), ServiceNow NVARCHAR(200), UsingNow BIT, StayFrom DATE, StayTo DATE,
                      Demand DECIMAL(12,2), Paid DECIMAL(12,2), Balance DECIMAL(12,2), DueNow DECIMAL(12,2), Overdue DECIMAL(12,2), Lines INT, NextDue DATE, PayStatus NVARCHAR(20), LastPaidOn DATETIME);
    INSERT INTO @R
    SELECT S.StudentId, CONCAT_WS(N' ', ST.FirstName, ST.MiddleName, ST.LastName), ST.AdmissionNo, ST.Gender, CS.ClassId, CM.ClassName, CM.DisplayOrder,
           CONCAT(CM.ClassName, N' - ', SM.SectionName), E.RollNo, ST.FatherName, COALESCE(ST.FatherMobileNo, ST.MotherMobileNo, ST.MobileNo),
           CASE WHEN @ServiceType = N'Hostel' THEN HM.HostelName ELSE TR.RouteName END,
           CASE WHEN @ServiceType = N'Hostel' THEN RT.RoomTypeName ELSE TS.StopName END,
           ISNULL(X.ServiceRef, (SELECT TOP 1 L.ServiceRef FROM @L L WHERE L.StudentId = S.StudentId AND L.ServiceRef IS NOT NULL ORDER BY L.DueDate DESC)),
           CAST(CASE WHEN X.CurrentStatus = N'Allocated' THEN 1 ELSE 0 END AS BIT), X.StayFrom, CASE WHEN X.CurrentStatus = N'Allocated' THEN NULL ELSE X.StayTo END,
           S.Demand, S.Paid, S.Balance, S.DueNow, S.Overdue, S.Lines, S.NextDue, S.PayStatus,
           (SELECT MAX(R.ReceiptDate) FROM Fees.FeeReceiptLine RL INNER JOIN Fees.FeeReceipt R ON R.ReceiptId = RL.ReceiptId AND R.Status = N'Active'
             WHERE RL.DemandId IN (SELECT DemandId FROM @L L WHERE L.StudentId = S.StudentId))
    FROM @S S
    INNER JOIN SchoolAcad.StudAdmnInfo ST ON ST.StudentId = S.StudentId
    LEFT JOIN Fees.fnServiceStay(@FinYearId, @ServiceType) X ON X.StudentId = S.StudentId
    LEFT JOIN Hostel.HostelMaster HM ON HM.HostelId = X.HostelId
    LEFT JOIN Hostel.RoomType RT ON RT.HostelRoomTypeId = X.HostelRoomTypeId
    LEFT JOIN Transport.Route TR ON TR.RouteId = X.RouteId
    LEFT JOIN Transport.Stop TS ON TS.StopId = X.StopId
    LEFT JOIN SchoolAcad.StudentClassEnrollment E ON E.StudentId = S.StudentId AND E.IsCurrent = 1
    LEFT JOIN SchoolAcad.ClassSectionAllotment CS ON CS.ClassSectionAllotmentId = E.ClassSectionAllotmentId
    LEFT JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = CS.ClassId
    LEFT JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CS.SectionId;

    IF @View = N'Student'
        SELECT * FROM @R WHERE @Status IS NULL OR PayStatus = @Status
        ORDER BY CASE PayStatus WHEN N'Not Paid' THEN 0 WHEN N'Partially Paid' THEN 1 WHEN N'Not Billed' THEN 2 ELSE 3 END, ClassOrder, ClassSectionName, RollNo, StudentName;
    ELSE IF @View = N'Month'
        SELECT FORMAT(L.DueDate, N'yyyy-MM') AS Label, MIN(L.DueDate) AS SortKey, COUNT(DISTINCT L.StudentId) AS Students,
               SUM(CASE WHEN L.Balance <= 0 THEN 1 ELSE 0 END) AS PaidCount, SUM(CASE WHEN L.Balance > 0 AND L.Paid > 0 THEN 1 ELSE 0 END) AS PartialCount,
               SUM(CASE WHEN L.Balance > 0 AND L.Paid = 0 THEN 1 ELSE 0 END) AS NotPaidCount, 0 AS NotBilledCount,
               SUM(L.Net) AS Demand, SUM(L.Paid) AS Paid, SUM(L.Balance) AS Balance, SUM(CASE WHEN L.DueDate <= @AsOn THEN L.Balance ELSE 0 END) AS DueNow
        FROM @L L GROUP BY FORMAT(L.DueDate, N'yyyy-MM') ORDER BY SortKey;
    ELSE
        SELECT CASE @View WHEN N'Class' THEN ISNULL(ClassName, N'—') WHEN N'RoomType' THEN CONCAT(ISNULL(GroupKey, N'—'), N' · ', ISNULL(SubKey, N'—'))
                          WHEN N'Stop' THEN CONCAT(ISNULL(GroupKey, N'—'), N' · ', ISNULL(SubKey, N'—')) ELSE ISNULL(GroupKey, N'No longer using') END AS Label,
               MIN(CASE @View WHEN N'Class' THEN ClassOrder ELSE 0 END) AS SortKey, COUNT(1) AS Students,
               SUM(CASE WHEN PayStatus = N'Paid' THEN 1 ELSE 0 END) AS PaidCount, SUM(CASE WHEN PayStatus = N'Partially Paid' THEN 1 ELSE 0 END) AS PartialCount,
               SUM(CASE WHEN PayStatus = N'Not Paid' THEN 1 ELSE 0 END) AS NotPaidCount, SUM(CASE WHEN PayStatus = N'Not Billed' THEN 1 ELSE 0 END) AS NotBilledCount,
               SUM(Demand) AS Demand, SUM(Paid) AS Paid, SUM(Balance) AS Balance, SUM(DueNow) AS DueNow
        FROM @R
        GROUP BY CASE @View WHEN N'Class' THEN ISNULL(ClassName, N'—') WHEN N'RoomType' THEN CONCAT(ISNULL(GroupKey, N'—'), N' · ', ISNULL(SubKey, N'—'))
                            WHEN N'Stop' THEN CONCAT(ISNULL(GroupKey, N'—'), N' · ', ISNULL(SubKey, N'—')) ELSE ISNULL(GroupKey, N'No longer using') END
        ORDER BY SortKey, Label;
    SET NOCOUNT OFF;
END
GO

-- A student's hostel / transport fee lines (for the status screen's detail).
IF OBJECT_ID(N'Fees.FetchServiceFeeLines', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Fees.FetchServiceFeeLines AS SELECT 1'
GO
ALTER PROCEDURE [Fees].[FetchServiceFeeLines] ( @FinYearId SMALLINT, @ServiceType NVARCHAR(10), @StudentId INT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT B.DemandId, H.HeadName, S.SubHeadName, H.Color, B.DueDate, B.Amount, B.ConcessionAmount, B.WaivedAmount, B.Paid, B.Balance, D.ServiceRef, D.Source,
           CASE WHEN B.Balance <= 0 THEN N'Paid' WHEN B.Paid > 0 THEN N'Partially Paid' ELSE N'Not Paid' END AS PayStatus
    FROM Fees.fnDemandBalance() B
    INNER JOIN Fees.FeeDemand D ON D.DemandId = B.DemandId
    INNER JOIN Fees.FeeSubHead S ON S.FeeSubHeadId = B.FeeSubHeadId
    INNER JOIN Fees.FeeHead H ON H.FeeHeadId = S.FeeHeadId
    WHERE B.FinYearId = @FinYearId AND H.ServiceType = @ServiceType AND B.StudentId = @StudentId
    ORDER BY B.DueDate, H.DisplayOrder, S.DisplayOrder;
    SET NOCOUNT OFF;
END
GO
