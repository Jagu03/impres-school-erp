-- Exam Seating demo: desk layouts for rooms 101, 102 and 103 (only rooms without a layout are touched).
-- Run on a school database after database/School/39_ExamSeating.sql. Seating plans are made in the app
-- (Seating Allocation -> + New seating plan -> Save & generate seats), so the seat generator does the work.
SET NOCOUNT ON;
DECLARE @R NVARCHAR(350), @Id INT;

SELECT @Id = RoomId FROM SchoolAcad.RoomMaster WHERE RoomNo = N'101';
IF @Id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM SchoolAcad.ExamRoomLayout WHERE RoomId = @Id)
    EXEC SchoolAcad.MergeExamRoomLayout @RoomId = @Id, @DeskRows = 5, @DeskColumns = 4, @SeatsPerDesk = 2, @BlockedDesks = NULL,
         @Remarks = N'Demo: 20 desks, two per desk', @CreatedUserId = 1, @Result = @R OUTPUT;

SET @Id = NULL;
SELECT @Id = RoomId FROM SchoolAcad.RoomMaster WHERE RoomNo = N'102';
IF @Id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM SchoolAcad.ExamRoomLayout WHERE RoomId = @Id)
    EXEC SchoolAcad.MergeExamRoomLayout @RoomId = @Id, @DeskRows = 5, @DeskColumns = 4, @SeatsPerDesk = 2, @BlockedDesks = N'4,20', @BlockedSeats = N'7-1,12-2',
         @Remarks = N'Demo: desk 4 near the door, desk 20 broken, 2 damaged chairs', @CreatedUserId = 1, @Result = @R OUTPUT;

SET @Id = NULL;
SELECT @Id = RoomId FROM SchoolAcad.RoomMaster WHERE RoomNo = N'103';
IF @Id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM SchoolAcad.ExamRoomLayout WHERE RoomId = @Id)
    EXEC SchoolAcad.MergeExamRoomLayout @RoomId = @Id, @DeskRows = 4, @DeskColumns = 4, @SeatsPerDesk = 3, @BlockedDesks = NULL,
         @Remarks = N'Demo: long benches, three per desk', @CreatedUserId = 1, @Result = @R OUTPUT;

SELECT R.RoomNo, L.DeskRows, L.DeskColumns, L.SeatsPerDesk, L.BlockedDesks
FROM SchoolAcad.ExamRoomLayout L JOIN SchoolAcad.RoomMaster R ON R.RoomId = L.RoomId ORDER BY R.RoomNo;
