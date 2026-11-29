/*=========================================================================================================
  Ask AI (Phase 1): every question asked of the school assistant.
  Kept: who asked, the question, which read-only lookups it used, tokens, time taken and the outcome.
  Not kept: the answer text or any data the lookups returned.
  The limits (questions per hour per login, tokens per month per school) are checked here, inside one transaction,
  so two questions sent at the same moment cannot both slip past them.
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO
IF OBJECT_ID(N'[HR].[AssistantLog]', N'U') IS NULL
    CREATE TABLE [HR].[AssistantLog]
    (
        AssistantLogId      BIGINT          NOT NULL   IDENTITY(1,1),
        UserId              SMALLINT        NOT NULL,
        AskedAt             DATETIME2(0)    NOT NULL   DEFAULT SYSDATETIME(),
        Question            NVARCHAR(500)   NOT NULL,
        ToolsUsed           NVARCHAR(500)   NULL,
        InputTokens         INT             NOT NULL   DEFAULT 0,
        OutputTokens        INT             NOT NULL   DEFAULT 0,
        DurationMs          INT             NULL,
        Status              VARCHAR(20)     NOT NULL   DEFAULT 'Running',
        ErrorText           NVARCHAR(300)   NULL,
        ModelName           VARCHAR(60)     NULL,
        LoginId             BIGINT          NULL,
        CONSTRAINT  PK__AssistantLog        PRIMARY KEY (AssistantLogId),
        CONSTRAINT  FK__AssistantLog__User  FOREIGN KEY (UserId) REFERENCES HR.Users(UserId),
        CONSTRAINT  CK__AssistantLog__Status CHECK (Status IN ('Running', 'Answered', 'Refused', 'Failed'))
    )
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX__AssistantLog__User')
    CREATE INDEX IX__AssistantLog__User ON HR.AssistantLog (UserId, AskedAt);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX__AssistantLog__AskedAt')
    CREATE INDEX IX__AssistantLog__AskedAt ON HR.AssistantLog (AskedAt) INCLUDE (InputTokens, OutputTokens);
GO

IF OBJECT_ID(N'HR.MergeAssistantStart', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE HR.MergeAssistantStart AS SELECT 1'
GO
-- A new question. RETURN 1 = this login asked @QuestionsPerHour questions in the last hour; RETURN 2 = the school used its
-- tokens for this month. Otherwise the row is written and @AssistantLogId is its id.
ALTER PROCEDURE [HR].[MergeAssistantStart]
(
    @UserId SMALLINT, @Question NVARCHAR(500), @QuestionsPerHour SMALLINT, @MonthlyLimitTokens BIGINT, @ModelName VARCHAR(60) = NULL,
    @LoginId BIGINT = NULL, @AssistantLogId BIGINT = NULL OUTPUT, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @MonthStart DATETIME2(0) = DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1);
    BEGIN TRAN;
    IF (SELECT COUNT(1) FROM HR.AssistantLog WITH (UPDLOCK, HOLDLOCK) WHERE UserId = @UserId AND AskedAt > DATEADD(HOUR, -1, SYSDATETIME())) >= @QuestionsPerHour
    BEGIN ROLLBACK; SET @Result = CONCAT(N'You have asked ', @QuestionsPerHour, N' questions in the last hour. Please try again a little later.'); RETURN 1; END
    IF @MonthlyLimitTokens > 0 AND (SELECT ISNULL(SUM(CAST(InputTokens AS BIGINT) + OutputTokens), 0) FROM HR.AssistantLog WITH (UPDLOCK, HOLDLOCK) WHERE AskedAt >= @MonthStart) >= @MonthlyLimitTokens
    BEGIN ROLLBACK; SET @Result = N'Ask AI has reached this month''s usage limit for the school. Ask the administrator to raise it, or try again next month.'; RETURN 2; END
    INSERT INTO HR.AssistantLog (UserId, Question, ModelName, LoginId) VALUES (@UserId, LEFT(@Question, 500), @ModelName, @LoginId);
    SET @AssistantLogId = SCOPE_IDENTITY();
    -- questions older than a year are not needed for the limits or the report
    DELETE FROM HR.AssistantLog WHERE AskedAt < DATEADD(YEAR, -1, SYSDATETIME());
    COMMIT;
    SET @Result = 'OK';
    RETURN 0;
END
GO

IF OBJECT_ID(N'HR.MergeAssistantEnd', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE HR.MergeAssistantEnd AS SELECT 1'
GO
-- The outcome of a question: Answered / Refused / Failed, the lookups used, tokens and time.
ALTER PROCEDURE [HR].[MergeAssistantEnd]
(
    @AssistantLogId BIGINT, @UserId SMALLINT, @Status VARCHAR(20), @ToolsUsed NVARCHAR(500) = NULL, @InputTokens INT = 0, @OutputTokens INT = 0,
    @DurationMs INT = NULL, @ErrorText NVARCHAR(300) = NULL, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    IF @Status NOT IN ('Answered', 'Refused', 'Failed') BEGIN SET @Result = 'Unknown status.'; RETURN 1; END
    UPDATE HR.AssistantLog
    SET Status = @Status, ToolsUsed = LEFT(@ToolsUsed, 500), InputTokens = ISNULL(@InputTokens, 0), OutputTokens = ISNULL(@OutputTokens, 0),
        DurationMs = @DurationMs, ErrorText = LEFT(@ErrorText, 300)
    WHERE AssistantLogId = @AssistantLogId AND UserId = @UserId;
    SET @Result = 'OK';
    RETURN 0;
END
GO

IF OBJECT_ID(N'HR.FetchAssistantUsage', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE HR.FetchAssistantUsage AS SELECT 1'
GO
-- For the Ask AI screen: this login's questions in the last hour and the school's tokens this month.
ALTER PROCEDURE [HR].[FetchAssistantUsage] ( @UserId SMALLINT )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @MonthStart DATETIME2(0) = DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1);
    SELECT
        (SELECT COUNT(1) FROM HR.AssistantLog WHERE UserId = @UserId AND AskedAt > DATEADD(HOUR, -1, SYSDATETIME())) AS QuestionsLastHour,
        (SELECT ISNULL(SUM(CAST(InputTokens AS BIGINT) + OutputTokens), 0) FROM HR.AssistantLog WHERE AskedAt >= @MonthStart) AS TokensThisMonth,
        (SELECT COUNT(1) FROM HR.AssistantLog WHERE AskedAt >= @MonthStart) AS QuestionsThisMonth;
    SET NOCOUNT OFF;
END
GO

IF OBJECT_ID(N'HR.FetchAssistantLog', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE HR.FetchAssistantLog AS SELECT 1'
GO
-- Questions asked between two dates (newest first, at most 500), for the administrator. @UserId = one login only.
ALTER PROCEDURE [HR].[FetchAssistantLog] ( @FromDate DATE, @ToDate DATE, @UserId SMALLINT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT TOP 500 L.AssistantLogId, L.AskedAt, L.UserId, U.UserName, U.DisplayName, L.Question, L.ToolsUsed, L.InputTokens, L.OutputTokens,
           L.DurationMs, L.Status, L.ErrorText, L.ModelName
    FROM HR.AssistantLog L INNER JOIN HR.Users U ON U.UserId = L.UserId
    WHERE L.AskedAt >= @FromDate AND L.AskedAt < DATEADD(DAY, 1, @ToDate) AND (@UserId IS NULL OR L.UserId = @UserId)
    ORDER BY L.AssistantLogId DESC;
    SET NOCOUNT OFF;
END
GO
