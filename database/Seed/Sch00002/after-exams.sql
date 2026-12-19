SET XACT_ABORT ON; BEGIN TRAN;
-- option papers of one class were all put in the option teacher's room: give every paper of a session its own room
;WITH R AS (SELECT RoomId, ROW_NUMBER() OVER(ORDER BY CASE WHEN RoomNo LIKE 'D%' THEN 0 ELSE 1 END, RoomNo) rn FROM SchoolAcad.RoomMaster WHERE RoomStatus='Available' AND (RoomNo LIKE 'D%' OR RoomNo IN ('E201','E202','E104','E301'))),
T AS (SELECT T.TestScheduleId, ROW_NUMBER() OVER(PARTITION BY T.TestDate,T.StartTime ORDER BY T.SubjectId,T.ClassSectionAllotmentId) rn
      FROM SchoolAcad.TestSchedule T JOIN SchoolAcad.ClassSectionAllotment C ON C.ClassSectionAllotmentId=T.ClassSectionAllotmentId WHERE T.IsRetest=0 AND T.RoomId<>C.HomeRoomId AND C.ClassId>=9)
UPDATE X SET RoomId=R.RoomId FROM SchoolAcad.TestSchedule X JOIN T ON T.TestScheduleId=X.TestScheduleId JOIN R ON R.rn=T.rn;
SELECT @@ROWCOUNT AS moved, (SELECT COUNT(*) FROM (SELECT RoomId,TestDate,StartTime FROM SchoolAcad.TestSchedule GROUP BY RoomId,TestDate,StartTime HAVING COUNT(*)>1) X) AS clashes_left, (SELECT MAX(n) FROM (SELECT COUNT(*) n FROM SchoolAcad.TestSchedule T JOIN SchoolAcad.ClassSectionAllotment C ON C.ClassSectionAllotmentId=T.ClassSectionAllotmentId WHERE T.IsRetest=0 AND T.RoomId<>C.HomeRoomId GROUP BY T.TestDate,T.StartTime) Y) AS most_in_a_session;
COMMIT;