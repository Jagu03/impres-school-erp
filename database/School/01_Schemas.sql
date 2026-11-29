/*=========================================================================================================
  School database : SCHEMAS
  Run order: 01_Schemas -> 02_Tables -> 03_FetchProcedures -> 04_MergeProcedures -> 05_SecurityProcedures
  Every script is safe to run again; the API runs all of them on every school database at start-up.
============================================================================================================*/
IF SCHEMA_ID(N'HR')         IS NULL EXEC (N'CREATE SCHEMA HR');
GO
IF SCHEMA_ID(N'Staff')      IS NULL EXEC (N'CREATE SCHEMA Staff');
GO
IF SCHEMA_ID(N'SchoolAcad') IS NULL EXEC (N'CREATE SCHEMA SchoolAcad');
GO
IF SCHEMA_ID(N'Academic')   IS NULL EXEC (N'CREATE SCHEMA Academic');
GO
