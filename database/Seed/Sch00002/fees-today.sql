-- SCH00002 DEMO DATA ONLY. Opens the main counter and takes 14 demo payments of overdue fees dated now, through the application's
-- own procedures. Stops when receipts were already taken today.   sqlcmd -v CloseDay=1  closes the counter afterwards; 0 leaves it open.
SET NOCOUNT ON;
IF DB_NAME() <> N'SchoolErp_SCH00002' BEGIN RAISERROR(N'This script is for the demo school SCH00002 only.', 16, 1); RETURN; END
IF EXISTS (SELECT 1 FROM Fees.FeeReceipt WHERE CAST(ReceiptDate AS DATE) = CAST(GETDATE() AS DATE)) BEGIN PRINT 'Receipts were already taken today. Nothing was changed.'; RETURN; END
DECLARE @U SMALLINT = 1, @rc INT, @m NVARCHAR(350), @ses INT, @cn SMALLINT = (SELECT CounterId FROM Fees.CashCounter WHERE ReceiptPrefix = N'MO');
SET @ses = (SELECT SessionId FROM Fees.CounterSession WHERE UserId = @U AND Status = N'Open');
IF @ses IS NULL
BEGIN
    EXEC @rc = Fees.MergeCounterOpen @CounterId = @cn, @OpeningFloat = 2000, @AnyCounter = 1, @CreatedUserId = @U, @SessionId = @ses OUTPUT, @Result = @m OUTPUT; IF @rc <> 0 THROW 50001, @m, 1;
END
DECLARE @stu INT, @due DATE, @i INT = 0, @a NVARCHAR(MAX), @p NVARCHAR(MAX), @t DECIMAL(12,2), @mode NVARCHAR(20);
DECLARE c CURSOR LOCAL STATIC FOR SELECT TOP 14 StudentId, MIN(DueDate) FROM Fees.fnDemandBalance() WHERE Balance > 0 AND DueDate < CAST(GETDATE() AS DATE)
    GROUP BY StudentId ORDER BY HASHBYTES('MD5', CONCAT(StudentId, '|', CAST(GETDATE() AS DATE)));
OPEN c; FETCH NEXT FROM c INTO @stu, @due;
WHILE @@FETCH_STATUS = 0
BEGIN
    SELECT @i += 1, @t = (SELECT SUM(Balance) FROM Fees.fnDemandBalance() WHERE StudentId = @stu AND DueDate = @due AND Balance > 0);
    SET @a = (SELECT DemandId, Balance AS Amount FROM Fees.fnDemandBalance() WHERE StudentId = @stu AND DueDate = @due AND Balance > 0 FOR JSON PATH);
    SET @mode = CHOOSE(1 + @i % 4, N'UPI', N'Cash', N'UPI', N'Card');
    SET @p = (SELECT @mode AS PayMode, @t AS Amount, CASE WHEN @mode <> N'Cash' THEN CONCAT(N'DEMO', FORMAT(GETDATE(), 'yyMMdd'), RIGHT(CONCAT('00', @i), 2)) END AS Reference FOR JSON PATH);
    EXEC @rc = Fees.MergeFeeReceipt @StudentId = @stu, @AllocJson = @a, @PaymentsJson = @p, @CreatedUserId = @U, @Result = @m OUTPUT; IF @rc <> 0 THROW 50001, @m, 1;
    FETCH NEXT FROM c INTO @stu, @due;
END
CLOSE c; DEALLOCATE c;
PRINT CONCAT(@i, ' receipts taken');
IF $(CloseDay) = 1
BEGIN
    DECLARE @e TABLE (PayMode NVARCHAR(20), Expected DECIMAL(12,2), Payments INT, Ord INT); INSERT INTO @e EXEC Fees.FetchSessionTotals @SessionId = @ses;
    DECLARE @j NVARCHAR(MAX) = (SELECT CONCAT(N'{', STRING_AGG(CONCAT(N'"', PayMode, N'":', Expected), N','), N'}') FROM @e);
    EXEC @rc = Fees.MergeCounterClose @SessionId = @ses, @CountedJson = @j, @AnyCounter = 1, @CreatedUserId = @U, @Result = @m OUTPUT; IF @rc <> 0 THROW 50001, @m, 1; PRINT 'counter closed';
END
