/*=========================================================================================================
  Roll code: a display code built from the roll number, e.g. 11C-001 for roll 1 of Class 11 - C.
  The roll number itself stays a number (attendance, marks and reports use it); the code is made from a pattern:
    {class}  the class number (Class 11 -> 11) or its short name (LKG)     {section}  the section (C)
    {roll}   the roll number; {roll:00} / {roll:000} pads it with zeros    {year}     the year, e.g. 26 for 2026-27
  One pattern for the school (Roll Number Generation > Roll code format).
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

IF OBJECT_ID(N'[SchoolAcad].[RollCodeSetting]', N'U') IS NULL
    CREATE TABLE [SchoolAcad].[RollCodeSetting]
    (
        SettingId           TINYINT         NOT NULL   DEFAULT 1,
        Pattern             NVARCHAR(60)    NOT NULL   DEFAULT N'{class}{section}-{roll:000}',
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        CONSTRAINT  PK__RollCodeSetting         PRIMARY KEY (SettingId),
        CONSTRAINT  CK__RollCodeSetting__One    CHECK (SettingId = 1)
    )
GO
IF NOT EXISTS (SELECT 1 FROM SchoolAcad.RollCodeSetting) INSERT INTO SchoolAcad.RollCodeSetting (SettingId) VALUES (1);
GO

IF OBJECT_ID(N'SchoolAcad.FetchRollCodeSetting', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchRollCodeSetting AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[FetchRollCodeSetting]
AS
BEGIN
    SET NOCOUNT ON;
    SELECT S.Pattern, U.DisplayName AS ModifiedByName, S.ModifiedDateTime FROM SchoolAcad.RollCodeSetting S LEFT JOIN HR.Users U ON U.UserId = S.ModifiedUserId WHERE S.SettingId = 1;
END
GO

IF OBJECT_ID(N'SchoolAcad.MergeRollCodeSetting', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeRollCodeSetting AS SELECT 1'
GO
-- The pattern must contain {roll}; only the known placeholders; letters, digits and - / . _ space between them.
ALTER PROCEDURE [SchoolAcad].[MergeRollCodeSetting] ( @Pattern NVARCHAR(60), @CreatedUserId SMALLINT, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Rest NVARCHAR(60);
    SET @Pattern = LTRIM(RTRIM(ISNULL(@Pattern, N'')));
    IF @Pattern NOT LIKE N'%{roll%' BEGIN SET @Result = N'The pattern must contain {roll}, e.g. {class}{section}-{roll:000}.'; RETURN 1; END
    SET @Rest = REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(@Pattern, N'{class}', N''), N'{section}', N''), N'{year}', N''), N'{roll:000}', N''), N'{roll:00}', N''), N'{roll}', N'');
    IF @Rest LIKE N'%[{}]%' BEGIN SET @Result = N'Use only {class}, {section}, {year} and {roll} / {roll:00} / {roll:000}.'; RETURN 1; END
    IF @Rest LIKE N'%[^A-Za-z0-9/._ -]%' BEGIN SET @Result = N'Between the placeholders use only letters, digits and - / . _ or a space.'; RETURN 1; END
    UPDATE SchoolAcad.RollCodeSetting SET Pattern = @Pattern, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE() WHERE SettingId = 1;
    SET @Result = N'Roll code format saved.';
    RETURN 0;
END
GO
