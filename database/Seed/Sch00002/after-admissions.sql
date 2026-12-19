-- new admissions: pick an option of every elective group their class has
INSERT INTO SchoolAcad.StudentElectiveSubjectMapping (AcadYearId, ClassId, StudentId, ElectiveGroupId, SubjectId, IsActive, CreatedUserId, LoginId)
SELECT C.AcadYearId, C.ClassId, E.StudentId, CS.ElectiveGroupId, O.SubjectId, 1, 1, 0
FROM SchoolAcad.StudentClassEnrollment E
JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = E.StudentId AND S.StudentStatus = N'Active'
JOIN SchoolAcad.ClassSectionAllotment C ON C.ClassSectionAllotmentId = E.ClassSectionAllotmentId AND C.AcadYearId = 3
JOIN SchoolAcad.ClassSubjectAllotment CS ON CS.ClassId = C.ClassId AND CS.AcadYearId = C.AcadYearId AND CS.ElectiveGroupId IS NOT NULL
CROSS APPLY (SELECT TOP 1 G.SubjectId FROM SchoolAcad.ElectiveGroupSubject G WHERE G.ElectiveGroupId = CS.ElectiveGroupId ORDER BY (G.SubjectId + E.StudentId) % 3, G.SubjectId) O
WHERE E.IsCurrent = 1 AND NOT EXISTS (SELECT 1 FROM SchoolAcad.StudentElectiveSubjectMapping M WHERE M.StudentId = E.StudentId AND M.AcadYearId = 3 AND M.ElectiveGroupId = CS.ElectiveGroupId);