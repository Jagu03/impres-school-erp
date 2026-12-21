/*  SCH00002 demo only: 24 realistic Medical Register records over the last 30 days (Medical Register screen).
    Students are picked from the current class lists; times are school hours; names of carers are roles, not people.
    Re-running replaces only these demo records (they are marked with LoginId = -42).  */
SET NOCOUNT ON; SET XACT_ABORT ON;
IF DB_NAME() <> N'SchoolErp_SCH00002' BEGIN RAISERROR(N'Run this on SchoolErp_SCH00002 only.', 16, 1); RETURN; END

DECLARE @D TABLE (N INT, DaysAgo INT, At TIME, Category NVARCHAR(10), Issue NVARCHAR(60), Place NVARCHAR(40), Description NVARCHAR(1000),
    Severity NVARCHAR(10), Temperature DECIMAL(4,1), Treatment NVARCHAR(1000), TreatedBy NVARCHAR(100), Outcome NVARCHAR(20), HospitalName NVARCHAR(150),
    ParentInformed BIT, InformedHow NVARCHAR(20), InformedAfterMin INT, ParentRemarks NVARCHAR(300), FollowUp NVARCHAR(500), Status NVARCHAR(10));
INSERT @D VALUES
 ( 1, 0, '10:20', N'Injury',  N'Fall',                N'PT period',         N'Slipped while running a relay on the wet track and grazed the right knee.', N'Minor', NULL, N'Wound washed with saline, antiseptic applied, sterile dressing.', N'School nurse', N'Back to class', NULL, 1, N'Phone', 15, N'Mother thanked the school; no need to collect.', N'Check the dressing before the last period.', N'Open'),
 ( 2, 0, '11:45', N'Illness', N'Fever',               N'Classroom',         N'Felt cold and tired during the Maths period; temperature checked in the sick room.', N'Moderate', 101.2, N'Rested in the sick room, sponged, given water. No medicine without parent consent.', N'School nurse', N'Sent home', NULL, 1, N'Phone', 10, N'Father collected at 12:30.', N'Return only after 24 hours without fever.', N'Open'),
 ( 3, 0, '13:10', N'Illness', N'Headache',            N'Classroom',         N'Complained of headache after lunch; had skipped breakfast.', N'Minor', 98.6, N'Rested 20 minutes, given water and a biscuit.', N'Class teacher', N'Back to class', NULL, 0, NULL, NULL, NULL, N'Inform the parent at dispersal.', N'Open'),
 ( 4, 1, '09:40', N'Injury',  N'Nose bleed',          N'Corridor / stairs', N'Nose bleed while climbing the stairs to the lab; no injury, warm day.', N'Minor', NULL, N'Sat leaning forward, nose pinched for 10 minutes; bleeding stopped.', N'School nurse', N'Rested', NULL, 1, N'Message', 30, N'Parent said it happens in summer.', NULL, N'Closed'),
 ( 5, 1, '12:05', N'Illness', N'Stomach pain',        N'Classroom',         N'Stomach ache and nausea before lunch.', N'Moderate', 99.1, N'Rested in the sick room; ORS given.', N'School nurse', N'Sent home', NULL, 1, N'Phone', 12, N'Mother picked up at 12:45.', N'Ask for a doctor''s note if absent more than 2 days.', N'Closed'),
 ( 6, 2, '10:55', N'Injury',  N'Suspected fracture',  N'Sports / games',    N'Fell on the outstretched left hand during basketball; wrist swollen and painful to move.', N'Serious', NULL, N'Wrist supported with a sling, ice pack, kept still. Ambulance not needed; taken by the PT teacher with the parent.', N'PT teacher', N'Hospital', N'City Care Hospital, Kuniyamuthur', 1, N'Phone', 5, N'Father met them at the hospital. X-ray: hairline fracture, plaster for 3 weeks.', N'Exempt from PT for 4 weeks; keep a seat near the door for the plaster.', N'Open'),
 ( 7, 3, '11:20', N'Illness', N'Cold / cough',        N'Classroom',         N'Running nose and dry cough, disturbing class.', N'Minor', 99.0, N'Warm water, advised a mask.', N'Class teacher', N'Back to class', NULL, 1, N'Message', 60, NULL, NULL, N'Closed'),
 ( 8, 3, '14:15', N'Illness', N'Asthma',              N'Playground',        N'Wheezing and short of breath after running in the dust.', N'Moderate', NULL, N'Own inhaler used (2 puffs) under supervision; rested indoors until breathing settled.', N'School nurse', N'Rested', NULL, 1, N'Phone', 8, N'Mother asked to keep the student indoors on dusty days.', N'Keep the spare inhaler in the sick room; note in the health card.', N'Closed'),
 ( 9, 4, '10:05', N'Injury',  N'Cut / wound',         N'Laboratory',        N'Small cut on the left finger from a broken test tube in the Chemistry lab.', N'Minor', NULL, N'Washed, checked for glass, antiseptic and plaster.', N'Lab assistant', N'Back to class', NULL, 1, N'Message', 45, NULL, N'Lab safety reminder given to the class.', N'Closed'),
 (10, 5, '12:40', N'Illness', N'Vomiting',            N'Classroom',         N'Vomited twice after lunch; says the food was from home.', N'Moderate', 99.4, N'Sick room, ORS in small sips, kept under watch.', N'School nurse', N'Sent home', NULL, 1, N'Phone', 10, N'Grandfather collected at 13:20.', N'Check attendance tomorrow.', N'Closed'),
 (11, 6, '09:15', N'Illness', N'Dizziness / fainting', N'Assembly ground',  N'Felt dizzy and sat down during morning assembly; had not eaten.', N'Moderate', 98.4, N'Laid down with legs raised, given glucose water; recovered in 15 minutes.', N'School nurse', N'Rested', NULL, 1, N'Phone', 20, N'Parent will send breakfast daily.', N'Watch at the next assemblies.', N'Closed'),
 (12, 7, '11:00', N'Injury',  N'Sprain',              N'PT period',         N'Twisted the right ankle while jumping during the long-jump practice.', N'Moderate', NULL, N'Ice pack 15 minutes, crepe bandage, kept the leg raised.', N'PT teacher', N'Sent home', NULL, 1, N'Phone', 10, N'Mother took the student to the family doctor.', N'No PT for one week.', N'Closed'),
 (13, 8, '13:35', N'Illness', N'Allergy',             N'Classroom',         N'Itchy red rash on both arms after the art class (new paint).', N'Minor', NULL, N'Arms washed with soap and water; calamine applied.', N'School nurse', N'Back to class', NULL, 1, N'Message', 30, N'Parent says the child is allergic to some paints.', N'Use crayons instead of poster paint for this student.', N'Closed'),
 (14, 9, '10:30', N'Injury',  N'Bruise',              N'Playground',        N'Bumped into another student during break; bruise on the forehead, no loss of consciousness.', N'Minor', NULL, N'Cold compress; watched for 30 minutes, no vomiting or drowsiness.', N'School nurse', N'Back to class', NULL, 1, N'Phone', 15, NULL, N'Class teacher to report any headache today.', N'Closed'),
 (15,10, '12:15', N'Illness', N'Fever',               N'Classroom',         N'High temperature with body pain.', N'Moderate', 102.0, N'Cool sponging in the sick room until the parent arrived.', N'School nurse', N'Sent home', NULL, 1, N'Phone', 10, N'Mother collected at 12:50.', N'Return with fitness note.', N'Closed'),
 (16,11, '14:40', N'Other',   N'Menstrual pain',      N'Classroom',         N'Abdominal cramps; asked to rest.', N'Minor', NULL, N'Rested in the sick room with a hot water bag.', N'School nurse', N'Rested', NULL, 0, NULL, NULL, NULL, NULL, N'Closed'),
 (17,12, '09:55', N'Injury',  N'Insect bite',         N'School garden',     N'Bee sting on the right hand during the eco-club activity.', N'Minor', NULL, N'Sting removed, area washed, ice applied; watched for swelling.', N'School nurse', N'Back to class', NULL, 1, N'Message', 40, NULL, NULL, N'Closed'),
 (18,14, '11:30', N'Illness', N'Stomach pain',        N'Classroom',         N'Mild stomach ache, settled after rest.', N'Minor', 98.7, N'Rested 30 minutes; water given.', N'Class teacher', N'Back to class', NULL, 1, N'Message', 90, NULL, NULL, N'Closed'),
 (19,15, '10:45', N'Injury',  N'Head injury',         N'Sports / games',    N'Hit on the head by a cricket ball (not wearing a helmet in the nets); brief headache, no vomiting.', N'Serious', NULL, N'Cold pack, observed for one hour; headache increased so the parent was called.', N'PT teacher', N'Hospital', N'City Care Hospital, Kuniyamuthur', 1, N'Phone', 5, N'Scan normal; doctor advised 2 days rest.', N'Helmets compulsory in the cricket nets; reminder sent to all sports staff.', N'Closed'),
 (20,17, '13:00', N'Illness', N'Cold / cough',        N'Hostel',            N'Hostel student with sore throat and cough in the afternoon study.', N'Minor', 99.2, N'Warm salt-water gargle, rest in the hostel sick bay.', N'Hostel warden', N'Rested', NULL, 1, N'Phone', 60, N'Parent asked for an update tomorrow.', N'Warden to check in the evening.', N'Closed'),
 (21,19, '12:20', N'Other',   N'Dehydration',         N'PT period',         N'Felt weak after the noon PT session in the sun.', N'Moderate', 99.8, N'Shade, ORS, rested 40 minutes.', N'PT teacher', N'Rested', NULL, 1, N'Phone', 25, NULL, N'Move PT for this class to the first period in summer.', N'Closed'),
 (22,22, '10:10', N'Injury',  N'Eye injury',          N'Classroom',         N'Chalk dust in the left eye; watering and red.', N'Minor', NULL, N'Eye rinsed with clean water for 5 minutes.', N'School nurse', N'Back to class', NULL, 1, N'Message', 50, NULL, NULL, N'Closed'),
 (23,25, '14:05', N'Illness', N'Fever',               N'Classroom',         N'Slight fever and tiredness.', N'Minor', 99.9, N'Rest and water; temperature checked again after 30 minutes (99.5 °F).', N'School nurse', N'Sent home', NULL, 1, N'Phone', 15, N'Father collected at 14:45.', NULL, N'Closed'),
 (24,28, '11:50', N'Other',   N'Anxiety / crying',    N'Classroom',         N'Became anxious and tearful before the unit test.', N'Minor', NULL, N'Talked with the counsellor for 20 minutes; calmed down and wrote the test.', N'School counsellor', N'Back to class', NULL, 1, N'In person', 240, N'Mother met the counsellor at dispersal.', N'Counsellor to meet again next week.', N'Closed');

-- students from the current class lists, spread over the school; record 15 is the same student as record 2 (History view)
DECLARE @S TABLE (N INT IDENTITY, StudentId INT);
INSERT @S (StudentId)
SELECT TOP 24 S.StudentId FROM SchoolAcad.StudAdmnInfo S
JOIN SchoolAcad.StudentClassEnrollment E ON E.StudentId = S.StudentId AND E.IsCurrent = 1
WHERE S.StudentId % 31 = 7 ORDER BY S.StudentId;
IF (SELECT COUNT(1) FROM @S) < 24 BEGIN RAISERROR(N'Not enough students with a current class.', 16, 1); RETURN; END

DECLARE @User SMALLINT = (SELECT TOP 1 UserId FROM HR.Users WHERE UserName = N'admin');
BEGIN TRAN;
DELETE FROM SchoolAcad.MedicalIncident WHERE LoginId = -42;   -- earlier demo records
INSERT SchoolAcad.MedicalIncident (StudentId, IncidentDateTime, Category, Issue, Place, Description, Severity, Temperature, Treatment, TreatedBy, Outcome, HospitalName,
    ParentInformed, ParentInformedAt, InformedHow, ParentRemarks, FollowUp, Status, IsActive, CreatedUserId, CreatedDateTime, LoginId)
SELECT S.StudentId, W.At, D.Category, D.Issue, D.Place, D.Description, D.Severity, D.Temperature, D.Treatment, D.TreatedBy, D.Outcome, D.HospitalName,
    D.ParentInformed, CASE WHEN D.ParentInformed = 1 THEN DATEADD(MINUTE, D.InformedAfterMin, W.At) END, D.InformedHow, D.ParentRemarks, D.FollowUp, D.Status, 1,
    ISNULL(@User, 1), W.At, -42
FROM @D D
JOIN @S S ON S.N = CASE WHEN D.N = 15 THEN 2 ELSE D.N END
CROSS APPLY (SELECT DATEADD(DAY, -D.DaysAgo, CAST(CAST(GETDATE() AS DATE) AS DATETIME)) + CAST(D.At AS DATETIME) AS At) W
WHERE W.At <= GETDATE() OR D.DaysAgo > 0;
COMMIT;
DECLARE @N INT = (SELECT COUNT(1) FROM SchoolAcad.MedicalIncident WHERE LoginId = -42 AND IsActive = 1);
PRINT CONCAT('Medical Register demo records: ', @N);
