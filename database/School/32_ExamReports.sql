/*=========================================================================================================
  Exam Reports: the class-sections of the same class and academic year as a given class-section, so the Rank List,
  Achievers Banner and Centum reports can cover every section of a class (e.g. all of Class 12) and not only one.
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

IF OBJECT_ID(N'SchoolAcad.FetchClassSiblingSections', N'P') IS NULL EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchClassSiblingSections AS SELECT 1'
GO
-- EXEC SchoolAcad.FetchClassSiblingSections @ClassSectionAllotmentId = 1
ALTER PROCEDURE [SchoolAcad].[FetchClassSiblingSections] ( @ClassSectionAllotmentId INT )
AS
BEGIN
    SET NOCOUNT ON;
    SELECT S.ClassSectionAllotmentId, CM.ClassName, SM.SectionName
    FROM SchoolAcad.ClassSectionAllotment C
    INNER JOIN SchoolAcad.ClassSectionAllotment S ON S.ClassId = C.ClassId AND S.AcadYearId = C.AcadYearId AND S.IsActive = 1
    INNER JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = S.ClassId
    INNER JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = S.SectionId
    WHERE C.ClassSectionAllotmentId = @ClassSectionAllotmentId
    ORDER BY SM.SectionName;
    SET NOCOUNT OFF;
END
GO
