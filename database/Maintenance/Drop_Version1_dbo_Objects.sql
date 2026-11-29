/*=========================================================================================================
  OPTIONAL CLEAN-UP - run by hand, once per database, only after checking the new format works.

  The first version of the app used EF Core tables in the dbo schema (dbo.Users, dbo.Classes, dbo.Staff ...)
  and generated dbo.usp_<Table>_Fetch / _Save procedures. The API now uses only the HR / Staff / SchoolAcad /
  Academic schemas, and its start-up already copied version 1 logins and staff across.

  This script DELETES the old dbo tables and procedures and their data. It cannot be undone.
  Take a backup first:   BACKUP DATABASE [SchoolErp_SCH00001] TO DISK = N'C:\Backup\SchoolErp_SCH00001.bak';

  Run it in a school database (USE SchoolErp_SCH00001;) or in SchoolErp_Central (removes dbo.Schools only).
============================================================================================================*/
SET NOCOUNT ON;

DECLARE @sql NVARCHAR(MAX) = N'';

-- 1. old generated procedures
SELECT @sql += N'DROP PROCEDURE dbo.' + QUOTENAME(name) + N';' + CHAR(10)
FROM sys.procedures
WHERE schema_id = SCHEMA_ID(N'dbo') AND (name LIKE N'usp[_]%[_]Fetch' OR name LIKE N'usp[_]%[_]Save');

-- 2. foreign keys between dbo tables
SELECT @sql += N'ALTER TABLE dbo.' + QUOTENAME(OBJECT_NAME(parent_object_id)) + N' DROP CONSTRAINT ' + QUOTENAME(name) + N';' + CHAR(10)
FROM sys.foreign_keys
WHERE schema_id = SCHEMA_ID(N'dbo');

-- 3. the dbo tables themselves
SELECT @sql += N'DROP TABLE dbo.' + QUOTENAME(name) + N';' + CHAR(10)
FROM sys.tables
WHERE schema_id = SCHEMA_ID(N'dbo');

PRINT @sql;                  -- review what will be removed
-- EXEC sp_executesql @sql;  -- then remove the leading -- on this line and run again
