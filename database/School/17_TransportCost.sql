/*=========================================================================================================
  Transport Management, phase 2: fuel and refuelling log, vehicle expenses and maintenance (service history, repairs,
  insurance, permits, ...) with next-due reminders, and the vehicle running-cost report.
  Rules kept here: odometer readings of a vehicle must go up with the date (fuel and expense readings together), no fill in
  the future, the total fuel cost is worked out (litres x cost per litre), entries are removed with a reason (kept for audit).
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

/*---------------------------------------------------------------------------------------------------- tables */
IF OBJECT_ID(N'[Transport].[FuelLog]', N'U') IS NULL
    CREATE TABLE [Transport].[FuelLog]
    (
        FuelLogId           INT             NOT NULL   IDENTITY(1,1),
        VehicleId           SMALLINT        NOT NULL,
        DriverId            INT             NULL,
        FillDate            DATE            NOT NULL,
        OdometerKm          INT             NOT NULL,
        FuelType            NVARCHAR(10)    NOT NULL   DEFAULT N'Diesel',
        Litres              DECIMAL(7,2)    NOT NULL,
        CostPerLitre        DECIMAL(7,2)    NOT NULL,
        TotalCost           AS CAST(ROUND(Litres * CostPerLitre, 2) AS DECIMAL(12,2)) PERSISTED,
        FullTank            BIT             NOT NULL   DEFAULT 1,
        StationName         NVARCHAR(100)   NOT NULL,
        BillNo              NVARCHAR(30)    NULL,
        Remarks             NVARCHAR(300)   NULL,
        IsActive            BIT             NOT NULL   DEFAULT 1,
        RemovedReason       NVARCHAR(300)   NULL,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__TransportFuelLog            PRIMARY KEY (FuelLogId),
        CONSTRAINT  FK__TransportFuelLog__Vehicle   FOREIGN KEY (VehicleId) REFERENCES Transport.Vehicle(VehicleId),
        CONSTRAINT  FK__TransportFuelLog__Driver    FOREIGN KEY (DriverId) REFERENCES Transport.Driver(DriverId),
        CONSTRAINT  CK__TransportFuelLog__Type      CHECK (FuelType IN (N'Diesel', N'Petrol', N'CNG')),
        CONSTRAINT  CK__TransportFuelLog__Litres    CHECK (Litres > 0 AND Litres <= 1000),
        CONSTRAINT  CK__TransportFuelLog__Rate      CHECK (CostPerLitre > 0 AND CostPerLitre <= 1000),
        CONSTRAINT  CK__TransportFuelLog__Odo       CHECK (OdometerKm BETWEEN 0 AND 9999999)
    )
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX__TransportFuelLog__VehicleDate')
    CREATE INDEX IX__TransportFuelLog__VehicleDate ON Transport.FuelLog (VehicleId, FillDate, OdometerKm) WHERE IsActive = 1;
GO

IF OBJECT_ID(N'[Transport].[VehicleExpense]', N'U') IS NULL
    CREATE TABLE [Transport].[VehicleExpense]
    (
        ExpenseId           INT             NOT NULL   IDENTITY(1,1),
        VehicleId           SMALLINT        NOT NULL,
        ExpenseDate         DATE            NOT NULL,
        Category            NVARCHAR(30)    NOT NULL,
        Description         NVARCHAR(500)   NOT NULL,      -- what was done / bought
        VendorName          NVARCHAR(100)   NULL,          -- garage, workshop, insurer, office
        BillNo              NVARCHAR(30)    NULL,
        OdometerKm          INT             NULL,
        Amount              DECIMAL(12,2)   NOT NULL,
        NextDueDate         DATE            NULL,          -- next service / renewal date
        NextDueKm           INT             NULL,          -- next service at this odometer reading
        IsActive            BIT             NOT NULL   DEFAULT 1,
        RemovedReason       NVARCHAR(300)   NULL,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__TransportVehicleExpense             PRIMARY KEY (ExpenseId),
        CONSTRAINT  FK__TransportVehicleExpense__Vehicle    FOREIGN KEY (VehicleId) REFERENCES Transport.Vehicle(VehicleId),
        CONSTRAINT  CK__TransportVehicleExpense__Category   CHECK (Category IN (N'Service', N'Repair', N'Tyres', N'Battery', N'Spare Parts', N'Insurance',
                                                                    N'Road Tax / Permit', N'Fitness Certificate', N'Pollution Certificate', N'Cleaning', N'Other')),
        CONSTRAINT  CK__TransportVehicleExpense__Amount     CHECK (Amount > 0 AND Amount <= 10000000),
        CONSTRAINT  CK__TransportVehicleExpense__Odo        CHECK (OdometerKm IS NULL OR OdometerKm BETWEEN 0 AND 9999999)
    )
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX__TransportVehicleExpense__VehicleDate')
    CREATE INDEX IX__TransportVehicleExpense__VehicleDate ON Transport.VehicleExpense (VehicleId, ExpenseDate) WHERE IsActive = 1;
GO

/*------------------------------------------------------------------------------------------- odometer check */
IF OBJECT_ID(N'Transport.CheckOdometer', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.CheckOdometer AS SELECT 1'
GO
-- Readings of a vehicle (fuel fills and expenses with a reading) must go up with the date. Returns the problem in @Result
-- (empty when fine). @SelfFuelLogId / @SelfExpenseId leave out the row being edited.
ALTER PROCEDURE [Transport].[CheckOdometer]
(
      @VehicleId SMALLINT, @OnDate DATE, @OdometerKm INT, @SelfFuelLogId INT = 0, @SelfExpenseId INT = 0, @IsFuel BIT = 0
    , @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @Result = N'';
    DECLARE @R TABLE (OnDate DATE, Km INT, IsFuel BIT);
    INSERT INTO @R SELECT FillDate, OdometerKm, 1 FROM Transport.FuelLog WHERE VehicleId = @VehicleId AND IsActive = 1 AND FuelLogId <> ISNULL(@SelfFuelLogId, 0);
    INSERT INTO @R SELECT ExpenseDate, OdometerKm, 0 FROM Transport.VehicleExpense WHERE VehicleId = @VehicleId AND IsActive = 1 AND OdometerKm IS NOT NULL AND ExpenseId <> ISNULL(@SelfExpenseId, 0);

    DECLARE @Km INT, @D DATE;
    SELECT TOP 1 @Km = Km, @D = OnDate FROM @R WHERE OnDate < @OnDate AND Km > @OdometerKm ORDER BY Km DESC;
    IF @Km IS NOT NULL BEGIN SET @Result = CONCAT(N'The odometer read ', FORMAT(@Km, N'N0'), N' km on ', FORMAT(@D, N'dd/MM/yyyy'), N'. Enter a reading of at least that.'); RETURN; END
    SELECT TOP 1 @Km = Km, @D = OnDate FROM @R WHERE OnDate > @OnDate AND Km < @OdometerKm ORDER BY Km;
    IF @Km IS NOT NULL BEGIN SET @Result = CONCAT(N'The odometer read only ', FORMAT(@Km, N'N0'), N' km later, on ', FORMAT(@D, N'dd/MM/yyyy'), N'. Check the reading or the date.'); RETURN; END
    IF @IsFuel = 1 AND EXISTS (SELECT 1 FROM @R WHERE IsFuel = 1 AND Km = @OdometerKm)
    BEGIN SET @Result = N'A fuel fill with this odometer reading is already entered for the vehicle.'; RETURN; END
    SET NOCOUNT OFF;
END
GO

/*------------------------------------------------------------------------------------------------- fuel log */
IF OBJECT_ID(N'Transport.FetchFuelLog', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchFuelLog AS SELECT 1'
GO
-- Fuel fills with km since the previous fill, mileage (km per litre, full tank to full tank) and cost per km.
-- EXEC Transport.FetchFuelLog @VehicleId = NULL, @FromDate = '2026-01-01', @ToDate = '2026-12-31'
ALTER PROCEDURE [Transport].[FetchFuelLog] ( @VehicleId SMALLINT = NULL, @FromDate DATE = NULL, @ToDate DATE = NULL, @ShowRemoved BIT = 0 )
AS
BEGIN
    SET NOCOUNT ON;
    ;WITH F AS (
        SELECT L.*, LAG(L.OdometerKm) OVER (PARTITION BY L.VehicleId ORDER BY L.FillDate, L.OdometerKm) AS PrevOdometerKm,
               LAG(L.FullTank) OVER (PARTITION BY L.VehicleId ORDER BY L.FillDate, L.OdometerKm) AS PrevFullTank
        FROM Transport.FuelLog L WHERE L.IsActive = 1
        UNION ALL
        SELECT L.*, NULL, NULL FROM Transport.FuelLog L WHERE L.IsActive = 0 AND @ShowRemoved = 1
    )
    SELECT F.FuelLogId, F.VehicleId, V.VehicleName, V.VehicleType, V.RegistrationNo, F.DriverId,
           LTRIM(RTRIM(CONCAT(S.FirstName, N' ', ISNULL(S.LastName, N'')))) AS DriverName,
           F.FillDate, F.OdometerKm, F.FuelType, F.Litres, F.CostPerLitre, F.TotalCost, F.FullTank, F.StationName, F.BillNo, F.Remarks,
           F.PrevOdometerKm, F.OdometerKm - F.PrevOdometerKm AS KmSinceLast,
           CASE WHEN F.FullTank = 1 AND F.PrevFullTank = 1 AND F.OdometerKm > F.PrevOdometerKm THEN CAST(ROUND((F.OdometerKm - F.PrevOdometerKm) / F.Litres, 2) AS DECIMAL(8,2)) END AS Mileage,
           CASE WHEN F.OdometerKm > F.PrevOdometerKm THEN CAST(ROUND(F.TotalCost / (F.OdometerKm - F.PrevOdometerKm), 2) AS DECIMAL(10,2)) END AS CostPerKm,
           F.IsActive, F.RemovedReason, F.CreatedDateTime, F.ModifiedDateTime
    FROM F
    INNER JOIN Transport.Vehicle V ON V.VehicleId = F.VehicleId
    LEFT JOIN Transport.Driver D ON D.DriverId = F.DriverId
    LEFT JOIN Staff.BasicInfo S ON S.StaffId = D.StaffId
    WHERE (@VehicleId IS NULL OR F.VehicleId = @VehicleId) AND (@FromDate IS NULL OR F.FillDate >= @FromDate) AND (@ToDate IS NULL OR F.FillDate <= @ToDate)
    ORDER BY F.FillDate DESC, F.OdometerKm DESC;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Transport.FetchFuelOptions', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchFuelOptions AS SELECT 1'
GO
-- Vehicles with their driver on a route now, the last odometer reading and the last fill (to pre-fill the fuel form).
ALTER PROCEDURE [Transport].[FetchFuelOptions]
AS
BEGIN
    SET NOCOUNT ON;
    SELECT V.VehicleId, V.VehicleName, V.VehicleType, V.RegistrationNo, V.IsActive,
           (SELECT TOP 1 A.DriverId FROM Transport.Assignment A WHERE A.VehicleId = V.VehicleId AND A.IsActive = 1 ORDER BY A.MorningDeparture) AS DriverId,
           (SELECT MAX(Km) FROM (SELECT OdometerKm AS Km FROM Transport.FuelLog WHERE VehicleId = V.VehicleId AND IsActive = 1
                                 UNION ALL SELECT OdometerKm FROM Transport.VehicleExpense WHERE VehicleId = V.VehicleId AND IsActive = 1) X) AS LastOdometerKm,
           L.FillDate AS LastFillDate, L.FuelType AS LastFuelType, L.CostPerLitre AS LastCostPerLitre, L.StationName AS LastStation
    FROM Transport.Vehicle V
    OUTER APPLY (SELECT TOP 1 FillDate, FuelType, CostPerLitre, StationName FROM Transport.FuelLog WHERE VehicleId = V.VehicleId AND IsActive = 1 ORDER BY FillDate DESC, OdometerKm DESC) L
    ORDER BY V.IsActive DESC, V.VehicleName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Transport.MergeFuelLog', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.MergeFuelLog AS SELECT 1'
GO
ALTER PROCEDURE [Transport].[MergeFuelLog]
(
      @EditId INT = 0, @VehicleId SMALLINT, @DriverId INT = NULL, @FillDate DATE, @OdometerKm INT, @FuelType NVARCHAR(10) = N'Diesel'
    , @Litres DECIMAL(7,2), @CostPerLitre DECIMAL(7,2), @FullTank BIT = 1, @StationName NVARCHAR(100), @BillNo NVARCHAR(30) = NULL, @Remarks NVARCHAR(300) = NULL
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @Check NVARCHAR(350);
    SET @StationName = LTRIM(RTRIM(ISNULL(@StationName, N''))); SET @BillNo = NULLIF(LTRIM(RTRIM(@BillNo)), N''); SET @Remarks = NULLIF(LTRIM(RTRIM(@Remarks)), N'');
    SET @FuelType = ISNULL(NULLIF(@FuelType, N''), N'Diesel');
    IF @EditId = 0 AND NOT EXISTS (SELECT 1 FROM Transport.Vehicle WHERE VehicleId = @VehicleId AND IsActive = 1) BEGIN SET @Result = N'Choose an active vehicle.'; RETURN 1; END
    IF @EditId > 0 AND NOT EXISTS (SELECT 1 FROM Transport.Vehicle WHERE VehicleId = @VehicleId) BEGIN SET @Result = N'Choose the vehicle.'; RETURN 1; END
    IF @DriverId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM Transport.Driver WHERE DriverId = @DriverId) BEGIN SET @Result = N'Choose the driver from Drivers.'; RETURN 1; END
    IF @FillDate IS NULL BEGIN SET @Result = N'Enter the fuel filling date.'; RETURN 1; END
    IF @FillDate > CAST(GETDATE() AS DATE) BEGIN SET @Result = N'The fuel filling date cannot be in the future.'; RETURN 1; END
    IF @FillDate < DATEADD(YEAR, -5, CAST(GETDATE() AS DATE)) BEGIN SET @Result = N'The fuel filling date is more than 5 years ago.'; RETURN 1; END
    IF ISNULL(@OdometerKm, -1) NOT BETWEEN 0 AND 9999999 BEGIN SET @Result = N'Enter the odometer reading in km.'; RETURN 1; END
    IF ISNULL(@FuelType, N'') NOT IN (N'Diesel', N'Petrol', N'CNG') BEGIN SET @Result = N'Fuel type must be Diesel, Petrol or CNG.'; RETURN 1; END
    IF ISNULL(@Litres, 0) <= 0 OR @Litres > 1000 BEGIN SET @Result = N'Quantity must be between 0.01 and 1000 litres.'; RETURN 1; END
    IF ISNULL(@CostPerLitre, 0) <= 0 OR @CostPerLitre > 1000 BEGIN SET @Result = N'Cost per litre must be between 0.01 and 1000.'; RETURN 1; END
    IF @StationName = N'' BEGIN SET @Result = N'Enter the fuel station name.'; RETURN 1; END

    BEGIN TRAN;
    -- lock the vehicle's readings while checking
    SELECT @Check = NULL FROM Transport.FuelLog WITH (UPDLOCK, HOLDLOCK) WHERE VehicleId = @VehicleId;
    EXEC Transport.CheckOdometer @VehicleId = @VehicleId, @OnDate = @FillDate, @OdometerKm = @OdometerKm, @SelfFuelLogId = @EditId, @IsFuel = 1, @Result = @Check OUTPUT;
    IF @Check <> N'' BEGIN ROLLBACK; SET @Result = @Check; RETURN 1; END
    IF @EditId > 0
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM Transport.FuelLog WHERE FuelLogId = @EditId AND IsActive = 1) BEGIN ROLLBACK; SET @Result = N'Fuel entry not found (it may be removed).'; RETURN 1; END
        UPDATE Transport.FuelLog SET VehicleId = @VehicleId, DriverId = @DriverId, FillDate = @FillDate, OdometerKm = @OdometerKm, FuelType = @FuelType, Litres = @Litres,
               CostPerLitre = @CostPerLitre, FullTank = ISNULL(@FullTank, 1), StationName = @StationName, BillNo = @BillNo, Remarks = @Remarks,
               ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE FuelLogId = @EditId;
        COMMIT;
        SET @Result = N'Fuel entry updated successfully.';
        RETURN 0;
    END
    INSERT INTO Transport.FuelLog (VehicleId, DriverId, FillDate, OdometerKm, FuelType, Litres, CostPerLitre, FullTank, StationName, BillNo, Remarks, CreatedUserId, LoginId)
    VALUES (@VehicleId, @DriverId, @FillDate, @OdometerKm, @FuelType, @Litres, @CostPerLitre, ISNULL(@FullTank, 1), @StationName, @BillNo, @Remarks, @CreatedUserId, @LoginId);
    COMMIT;
    SET @Result = CONCAT(N'Fuel entry saved: ', FORMAT(@Litres, N'0.##'), N' litres, total ', FORMAT(ROUND(@Litres * @CostPerLitre, 2), N'N2'), N'.');
    RETURN 0;
END
GO

/*-------------------------------------------------------------------------------------- vehicle expenses */
IF OBJECT_ID(N'Transport.FetchVehicleExpense', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchVehicleExpense AS SELECT 1'
GO
-- EXEC Transport.FetchVehicleExpense @VehicleId = NULL, @Category = NULL, @FromDate = NULL, @ToDate = NULL
ALTER PROCEDURE [Transport].[FetchVehicleExpense] ( @VehicleId SMALLINT = NULL, @Category NVARCHAR(30) = NULL, @FromDate DATE = NULL, @ToDate DATE = NULL, @ShowRemoved BIT = 0 )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT E.ExpenseId, E.VehicleId, V.VehicleName, V.VehicleType, V.RegistrationNo, E.ExpenseDate, E.Category, E.Description, E.VendorName, E.BillNo,
           E.OdometerKm, E.Amount, E.NextDueDate, E.NextDueKm, E.IsActive, E.RemovedReason, E.CreatedDateTime, E.ModifiedDateTime
    FROM Transport.VehicleExpense E INNER JOIN Transport.Vehicle V ON V.VehicleId = E.VehicleId
    WHERE (E.IsActive = 1 OR @ShowRemoved = 1) AND (@VehicleId IS NULL OR E.VehicleId = @VehicleId) AND (@Category IS NULL OR E.Category = @Category)
      AND (@FromDate IS NULL OR E.ExpenseDate >= @FromDate) AND (@ToDate IS NULL OR E.ExpenseDate <= @ToDate)
    ORDER BY E.ExpenseDate DESC, E.ExpenseId DESC;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Transport.MergeVehicleExpense', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.MergeVehicleExpense AS SELECT 1'
GO
ALTER PROCEDURE [Transport].[MergeVehicleExpense]
(
      @EditId INT = 0, @VehicleId SMALLINT, @ExpenseDate DATE, @Category NVARCHAR(30), @Description NVARCHAR(500), @VendorName NVARCHAR(100) = NULL
    , @BillNo NVARCHAR(30) = NULL, @OdometerKm INT = NULL, @Amount DECIMAL(12,2), @NextDueDate DATE = NULL, @NextDueKm INT = NULL
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @Check NVARCHAR(350);
    SET @Description = LTRIM(RTRIM(ISNULL(@Description, N''))); SET @VendorName = NULLIF(LTRIM(RTRIM(@VendorName)), N''); SET @BillNo = NULLIF(LTRIM(RTRIM(@BillNo)), N'');
    IF @EditId = 0 AND NOT EXISTS (SELECT 1 FROM Transport.Vehicle WHERE VehicleId = @VehicleId AND IsActive = 1) BEGIN SET @Result = N'Choose an active vehicle.'; RETURN 1; END
    IF @EditId > 0 AND NOT EXISTS (SELECT 1 FROM Transport.Vehicle WHERE VehicleId = @VehicleId) BEGIN SET @Result = N'Choose the vehicle.'; RETURN 1; END
    IF @ExpenseDate IS NULL BEGIN SET @Result = N'Enter the expense date.'; RETURN 1; END
    IF @ExpenseDate > CAST(GETDATE() AS DATE) BEGIN SET @Result = N'The expense date cannot be in the future. Use Next due date for planned work.'; RETURN 1; END
    IF @ExpenseDate < DATEADD(YEAR, -5, CAST(GETDATE() AS DATE)) BEGIN SET @Result = N'The expense date is more than 5 years ago.'; RETURN 1; END
    IF ISNULL(@Category, N'') NOT IN (N'Service', N'Repair', N'Tyres', N'Battery', N'Spare Parts', N'Insurance', N'Road Tax / Permit', N'Fitness Certificate', N'Pollution Certificate', N'Cleaning', N'Other')
    BEGIN SET @Result = N'Choose the expense type.'; RETURN 1; END
    IF @Description = N'' BEGIN SET @Result = N'Enter what was done or bought.'; RETURN 1; END
    IF ISNULL(@Amount, 0) <= 0 OR @Amount > 10000000 BEGIN SET @Result = N'Amount must be between 0.01 and 1,00,00,000.'; RETURN 1; END
    IF @OdometerKm IS NOT NULL AND @OdometerKm NOT BETWEEN 0 AND 9999999 BEGIN SET @Result = N'Odometer reading must be in km.'; RETURN 1; END
    IF @NextDueDate IS NOT NULL AND @NextDueDate <= @ExpenseDate BEGIN SET @Result = N'The next due date must be after the expense date.'; RETURN 1; END
    IF @NextDueKm IS NOT NULL AND @OdometerKm IS NULL BEGIN SET @Result = N'Enter the odometer reading to set the next due km.'; RETURN 1; END
    IF @NextDueKm IS NOT NULL AND @NextDueKm <= @OdometerKm BEGIN SET @Result = N'The next due km must be more than the odometer reading.'; RETURN 1; END

    BEGIN TRAN;
    SELECT @Check = NULL FROM Transport.FuelLog WITH (UPDLOCK, HOLDLOCK) WHERE VehicleId = @VehicleId;
    IF @OdometerKm IS NOT NULL
    BEGIN
        EXEC Transport.CheckOdometer @VehicleId = @VehicleId, @OnDate = @ExpenseDate, @OdometerKm = @OdometerKm, @SelfExpenseId = @EditId, @IsFuel = 0, @Result = @Check OUTPUT;
        IF @Check <> N'' BEGIN ROLLBACK; SET @Result = @Check; RETURN 1; END
    END
    IF @EditId > 0
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM Transport.VehicleExpense WHERE ExpenseId = @EditId AND IsActive = 1) BEGIN ROLLBACK; SET @Result = N'Expense not found (it may be removed).'; RETURN 1; END
        UPDATE Transport.VehicleExpense SET VehicleId = @VehicleId, ExpenseDate = @ExpenseDate, Category = @Category, Description = @Description, VendorName = @VendorName,
               BillNo = @BillNo, OdometerKm = @OdometerKm, Amount = @Amount, NextDueDate = @NextDueDate, NextDueKm = @NextDueKm,
               ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE ExpenseId = @EditId;
        COMMIT;
        SET @Result = N'Expense updated successfully.';
        RETURN 0;
    END
    INSERT INTO Transport.VehicleExpense (VehicleId, ExpenseDate, Category, Description, VendorName, BillNo, OdometerKm, Amount, NextDueDate, NextDueKm, CreatedUserId, LoginId)
    VALUES (@VehicleId, @ExpenseDate, @Category, @Description, @VendorName, @BillNo, @OdometerKm, @Amount, @NextDueDate, @NextDueKm, @CreatedUserId, @LoginId);
    COMMIT;
    SET @Result = N'Expense saved successfully.';
    RETURN 0;
END
GO

/*--------------------------------------------------------------------------------------------- remove entry */
IF OBJECT_ID(N'Transport.MergeTransportCostRemove', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.MergeTransportCostRemove AS SELECT 1'
GO
-- Removes a fuel entry (@Kind = 'Fuel') or an expense (@Kind = 'Expense'). The row is kept with the reason, for audit.
ALTER PROCEDURE [Transport].[MergeTransportCostRemove] ( @Kind NVARCHAR(10), @Id INT, @Reason NVARCHAR(300), @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    SET @Reason = LTRIM(RTRIM(ISNULL(@Reason, N'')));
    IF LEN(@Reason) < 3 BEGIN SET @Result = N'Enter the reason for removing the entry.'; RETURN 1; END
    IF @Kind = N'Fuel'
    BEGIN
        UPDATE Transport.FuelLog SET IsActive = 0, RemovedReason = @Reason, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE FuelLogId = @Id AND IsActive = 1;
        IF @@ROWCOUNT = 0 BEGIN SET @Result = N'Fuel entry not found (it may be removed already).'; RETURN 1; END
        SET @Result = N'Fuel entry removed. It is kept with the reason.';
        RETURN 0;
    END
    IF @Kind = N'Expense'
    BEGIN
        UPDATE Transport.VehicleExpense SET IsActive = 0, RemovedReason = @Reason, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE ExpenseId = @Id AND IsActive = 1;
        IF @@ROWCOUNT = 0 BEGIN SET @Result = N'Expense not found (it may be removed already).'; RETURN 1; END
        SET @Result = N'Expense removed. It is kept with the reason.';
        RETURN 0;
    END
    SET @Result = N'Unknown entry type.';
    RETURN 1;
END
GO

/*------------------------------------------------------------------------------------------------ reports */
IF OBJECT_ID(N'Transport.FetchServiceDue', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchServiceDue AS SELECT 1'
GO
-- The latest expense of each vehicle and type that has a next due date / km, with Overdue / Due soon / Upcoming.
-- Due soon = within 15 days or 500 km. The current odometer is the highest reading entered.
ALTER PROCEDURE [Transport].[FetchServiceDue]
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Today DATE = CAST(GETDATE() AS DATE);
    ;WITH Last AS (
        SELECT E.*, ROW_NUMBER() OVER (PARTITION BY E.VehicleId, E.Category ORDER BY E.ExpenseDate DESC, E.ExpenseId DESC) AS Rn
        FROM Transport.VehicleExpense E WHERE E.IsActive = 1
    ), Odo AS (
        SELECT VehicleId, MAX(Km) AS CurrentKm FROM (SELECT VehicleId, OdometerKm AS Km FROM Transport.FuelLog WHERE IsActive = 1
                                                     UNION ALL SELECT VehicleId, OdometerKm FROM Transport.VehicleExpense WHERE IsActive = 1) X GROUP BY VehicleId
    )
    SELECT L.ExpenseId, L.VehicleId, V.VehicleName, V.VehicleType, V.RegistrationNo, L.Category, L.Description, L.ExpenseDate, L.NextDueDate, L.NextDueKm,
           O.CurrentKm, DATEDIFF(DAY, @Today, L.NextDueDate) AS DaysLeft, L.NextDueKm - O.CurrentKm AS KmLeft,
           CASE WHEN L.NextDueDate < @Today OR L.NextDueKm <= O.CurrentKm THEN N'Overdue'
                WHEN L.NextDueDate <= DATEADD(DAY, 15, @Today) OR L.NextDueKm - O.CurrentKm <= 500 THEN N'Due soon'
                ELSE N'Upcoming' END AS DueStatus
    FROM Last L INNER JOIN Transport.Vehicle V ON V.VehicleId = L.VehicleId AND V.IsActive = 1
    LEFT JOIN Odo O ON O.VehicleId = L.VehicleId
    WHERE L.Rn = 1 AND (L.NextDueDate IS NOT NULL OR L.NextDueKm IS NOT NULL)
    ORDER BY CASE WHEN L.NextDueDate < @Today OR L.NextDueKm <= O.CurrentKm THEN 0 WHEN L.NextDueDate <= DATEADD(DAY, 15, @Today) OR L.NextDueKm - O.CurrentKm <= 500 THEN 1 ELSE 2 END,
             L.NextDueDate, V.VehicleName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Transport.FetchVehicleCost', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchVehicleCost AS SELECT 1'
GO
-- Running cost per vehicle for the dates: fuel (litres, cost), expenses, km run (from the odometer readings), cost per km
-- and per student on the vehicle now.
ALTER PROCEDURE [Transport].[FetchVehicleCost] ( @FromDate DATE, @ToDate DATE )
AS
BEGIN
    SET NOCOUNT ON;
    ;WITH R AS (
        SELECT VehicleId, FillDate AS OnDate, OdometerKm AS Km FROM Transport.FuelLog WHERE IsActive = 1
        UNION ALL SELECT VehicleId, ExpenseDate, OdometerKm FROM Transport.VehicleExpense WHERE IsActive = 1 AND OdometerKm IS NOT NULL
    )
    SELECT V.VehicleId, V.VehicleName, V.VehicleType, V.RegistrationNo, V.SeatingCapacity, V.IsActive,
           ISNULL(F.Fills, 0) AS Fills, ISNULL(F.Litres, 0) AS Litres, ISNULL(F.FuelCost, 0) AS FuelCost,
           ISNULL(E.Expenses, 0) AS Expenses, ISNULL(E.ExpenseCost, 0) AS ExpenseCost, ISNULL(E.ServiceCost, 0) AS ServiceCost,
           ISNULL(F.FuelCost, 0) + ISNULL(E.ExpenseCost, 0) AS TotalCost,
           K.KmRun,
           CASE WHEN K.KmRun > 0 THEN CAST(ROUND((ISNULL(F.FuelCost, 0) + ISNULL(E.ExpenseCost, 0)) / K.KmRun, 2) AS DECIMAL(10,2)) END AS CostPerKm,
           CASE WHEN F.Litres > 0 AND K.KmRun > 0 THEN CAST(ROUND(K.KmRun / F.Litres, 2) AS DECIMAL(8,2)) END AS AvgMileage,
           (SELECT COUNT(1) FROM Transport.StudentTransport T INNER JOIN Transport.Assignment A ON A.AssignmentId = T.AssignmentId
            WHERE A.VehicleId = V.VehicleId AND A.IsActive = 1 AND T.Status = N'Active') AS Students,
           (SELECT TOP 1 CONCAT(Rt.RouteCode, N' - ', Rt.RouteName) FROM Transport.Assignment A INNER JOIN Transport.Route Rt ON Rt.RouteId = A.RouteId
            WHERE A.VehicleId = V.VehicleId AND A.IsActive = 1) AS CurrentRoute
    FROM Transport.Vehicle V
    OUTER APPLY (SELECT COUNT(1) AS Fills, SUM(Litres) AS Litres, SUM(TotalCost) AS FuelCost FROM Transport.FuelLog
                 WHERE VehicleId = V.VehicleId AND IsActive = 1 AND FillDate BETWEEN @FromDate AND @ToDate) F
    OUTER APPLY (SELECT COUNT(1) AS Expenses, SUM(Amount) AS ExpenseCost, SUM(CASE WHEN Category IN (N'Service', N'Repair', N'Tyres', N'Battery', N'Spare Parts') THEN Amount END) AS ServiceCost
                 FROM Transport.VehicleExpense WHERE VehicleId = V.VehicleId AND IsActive = 1 AND ExpenseDate BETWEEN @FromDate AND @ToDate) E
    -- km run = last reading in the period minus the last reading before it (or the first one in the period)
    OUTER APPLY (SELECT MAX(Km) - ISNULL((SELECT MAX(Km) FROM R WHERE R.VehicleId = V.VehicleId AND R.OnDate < @FromDate), MIN(Km)) AS KmRun
                 FROM R WHERE R.VehicleId = V.VehicleId AND R.OnDate BETWEEN @FromDate AND @ToDate) K
    WHERE V.IsActive = 1 OR F.Fills > 0 OR E.Expenses > 0
    ORDER BY TotalCost DESC, V.VehicleName;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Transport.FetchCostMonthly', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchCostMonthly AS SELECT 1'
GO
-- Fuel and expense totals per month (for the chart), and per expense type.
ALTER PROCEDURE [Transport].[FetchCostMonthly] ( @FromDate DATE, @ToDate DATE, @VehicleId SMALLINT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT N'Month' AS Kind, CONVERT(CHAR(7), X.D, 126) AS Label, SUM(X.Fuel) AS FuelCost, SUM(X.Exp) AS ExpenseCost, SUM(X.Litres) AS Litres
    FROM (SELECT FillDate AS D, TotalCost AS Fuel, CAST(0 AS DECIMAL(12,2)) AS Exp, Litres FROM Transport.FuelLog
          WHERE IsActive = 1 AND FillDate BETWEEN @FromDate AND @ToDate AND (@VehicleId IS NULL OR VehicleId = @VehicleId)
          UNION ALL
          SELECT ExpenseDate, 0, Amount, 0 FROM Transport.VehicleExpense
          WHERE IsActive = 1 AND ExpenseDate BETWEEN @FromDate AND @ToDate AND (@VehicleId IS NULL OR VehicleId = @VehicleId)) X
    GROUP BY CONVERT(CHAR(7), X.D, 126)
    UNION ALL
    SELECT N'Category', Category, NULL, SUM(Amount), NULL FROM Transport.VehicleExpense
    WHERE IsActive = 1 AND ExpenseDate BETWEEN @FromDate AND @ToDate AND (@VehicleId IS NULL OR VehicleId = @VehicleId)
    GROUP BY Category
    ORDER BY Kind DESC, Label;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'Transport.FetchCostTotals', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE Transport.FetchCostTotals AS SELECT 1'
GO
-- This month's fuel and expenses and the services due (for the transport dashboard).
ALTER PROCEDURE [Transport].[FetchCostTotals]
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Today DATE = CAST(GETDATE() AS DATE);
    DECLARE @From DATE = DATEFROMPARTS(YEAR(@Today), MONTH(@Today), 1);
    DECLARE @Due TABLE (DueStatus NVARCHAR(10));
    INSERT INTO @Due (DueStatus)
    SELECT DueStatus FROM (
        SELECT CASE WHEN L.NextDueDate < @Today OR L.NextDueKm <= O.CurrentKm THEN N'Overdue'
                    WHEN L.NextDueDate <= DATEADD(DAY, 15, @Today) OR L.NextDueKm - O.CurrentKm <= 500 THEN N'Due soon' ELSE N'Upcoming' END AS DueStatus
        FROM (SELECT E.*, ROW_NUMBER() OVER (PARTITION BY E.VehicleId, E.Category ORDER BY E.ExpenseDate DESC, E.ExpenseId DESC) AS Rn
              FROM Transport.VehicleExpense E WHERE E.IsActive = 1) L
        INNER JOIN Transport.Vehicle V ON V.VehicleId = L.VehicleId AND V.IsActive = 1
        LEFT JOIN (SELECT VehicleId, MAX(Km) AS CurrentKm FROM (SELECT VehicleId, OdometerKm AS Km FROM Transport.FuelLog WHERE IsActive = 1
                   UNION ALL SELECT VehicleId, OdometerKm FROM Transport.VehicleExpense WHERE IsActive = 1) X GROUP BY VehicleId) O ON O.VehicleId = L.VehicleId
        WHERE L.Rn = 1 AND (L.NextDueDate IS NOT NULL OR L.NextDueKm IS NOT NULL)) D;
    SELECT
        (SELECT ISNULL(SUM(TotalCost), 0) FROM Transport.FuelLog WHERE IsActive = 1 AND FillDate BETWEEN @From AND @Today) AS FuelThisMonth,
        (SELECT ISNULL(SUM(Litres), 0) FROM Transport.FuelLog WHERE IsActive = 1 AND FillDate BETWEEN @From AND @Today) AS LitresThisMonth,
        (SELECT ISNULL(SUM(Amount), 0) FROM Transport.VehicleExpense WHERE IsActive = 1 AND ExpenseDate BETWEEN @From AND @Today) AS ExpensesThisMonth,
        (SELECT COUNT(1) FROM @Due WHERE DueStatus = N'Overdue') AS Overdue,
        (SELECT COUNT(1) FROM @Due WHERE DueStatus = N'Due soon') AS DueSoon;
    SET NOCOUNT OFF;
END
GO
