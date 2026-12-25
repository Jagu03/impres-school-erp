/*=========================================================================================================
  School database : MERGE (insert / update) PROCEDURES
  Format follows D:\ImpresSchool\Database\School Merge Procedure.sql:
    @EditId = 0 inserts, @EditId > 0 updates; @CreatedUserId, @LoginId; @Result message OUTPUT.
  Every validation failure sets @Result and RETURNs 1, so nothing is saved after an error.
  Success returns 0 (the API shows @Result in both cases).
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

/*=========================================================================================================
                                       MergeAcademicYears
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeAcademicYears', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeAcademicYears AS SELECT 1'
END
GO

ALTER PROCEDURE [SchoolAcad].[MergeAcademicYears]
(
      @EditId           TINYINT = 0
    , @YearName         NVARCHAR(100)
    , @FromDate         DATE
    , @ToDate           DATE
    , @IsActive         BIT                  -- 1 = current year; only one year can be active
    , @CreatedUserId    SMALLINT
    , @LoginId          BIGINT = 0
    , @Result           NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @YearName = LTRIM(RTRIM(@YearName));

    IF ISNULL(@YearName, '') = ''
    BEGIN
        SET @Result = 'Year name is required.';
        RETURN 1;
    END

    IF @FromDate >= @ToDate
    BEGIN
        SET @Result = 'From date must be earlier than To date.';
        RETURN 1;
    END

    IF EXISTS (SELECT 1 FROM SchoolAcad.AcademicYear WHERE YearName = @YearName AND AcadYearId <> @EditId)
    BEGIN
        SET @Result = 'Year name already exists.';
        RETURN 1;
    END

    IF @EditId <> 0 AND NOT EXISTS (SELECT 1 FROM SchoolAcad.AcademicYear WHERE AcadYearId = @EditId)
    BEGIN
        SET @Result = 'Academic year record not found.';
        RETURN 1;
    END

    BEGIN TRAN;

    -- Only one academic year may be active at a time
    IF @IsActive = 1
        UPDATE SchoolAcad.AcademicYear SET IsActive = 0, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE()
        WHERE AcadYearId <> @EditId AND IsActive = 1;

    IF @EditId = 0
    BEGIN
        INSERT INTO SchoolAcad.AcademicYear (YearName, FromDate, ToDate, IsActive, CreatedUserId, LoginId)
        VALUES (@YearName, @FromDate, @ToDate, @IsActive, @CreatedUserId, @LoginId);

        SET @Result = 'Academic Year saved successfully.';
    END
    ELSE
    BEGIN
        UPDATE SchoolAcad.AcademicYear
        SET
            YearName         = @YearName,
            FromDate         = @FromDate,
            ToDate           = @ToDate,
            IsActive         = @IsActive,
            ModifiedUserId   = @CreatedUserId,
            ModifiedDateTime = GETDATE(),
            LoginId          = @LoginId
        WHERE AcadYearId = @EditId;

        SET @Result = 'Academic Year updated successfully.';
    END

    COMMIT TRAN;
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       MergeClassMaster
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeClassMaster', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeClassMaster AS SELECT 1'
END
GO

ALTER PROCEDURE [SchoolAcad].[MergeClassMaster]
(
      @EditId           INT = 0
    , @ClassName        NVARCHAR(100)
    , @DisplayOrder     INT
    , @IsActive         BIT
    , @Remarks          NVARCHAR(1000) = NULL
    , @CreatedUserId    SMALLINT
    , @LoginId          BIGINT = 0
    , @Result           NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @ClassName = LTRIM(RTRIM(@ClassName));

    IF ISNULL(@ClassName, '') = ''
    BEGIN
        SET @Result = 'Class name is required.';
        RETURN 1;
    END

    IF EXISTS (SELECT 1 FROM [SchoolAcad].[ClassMaster] WHERE ClassName = @ClassName AND ClassId <> @EditId)
    BEGIN
        SET @Result = 'The specified ClassName already exists.';
        RETURN 1;
    END

    IF @EditId = 0
    BEGIN
        INSERT INTO [SchoolAcad].[ClassMaster] (ClassName, DisplayOrder, IsActive, Remarks, CreatedUserId, LoginId)
        VALUES (@ClassName, @DisplayOrder, @IsActive, @Remarks, @CreatedUserId, @LoginId);

        SET @Result = 'The ClassName saved successfully.';
    END
    ELSE
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM SchoolAcad.ClassMaster WHERE ClassId = @EditId)
        BEGIN
            SET @Result = 'Class record not found.';
            RETURN 1;
        END

        UPDATE [SchoolAcad].[ClassMaster] SET
            ClassName        = @ClassName,
            DisplayOrder     = @DisplayOrder,
            IsActive         = @IsActive,
            Remarks          = @Remarks,
            ModifiedUserId   = @CreatedUserId,
            ModifiedDateTime = GETDATE(),
            LoginId          = @LoginId
        WHERE ClassId = @EditId;

        SET @Result = 'The ClassName updated successfully.';
    END

    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       MergeSectionMaster
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeSectionMaster', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeSectionMaster AS SELECT 1'
END
GO

ALTER PROCEDURE [SchoolAcad].[MergeSectionMaster]
(
      @EditId           INT = 0
    , @SectionName      NVARCHAR(50)
    , @IsActive         BIT
    , @CreatedUserId    SMALLINT
    , @LoginId          BIGINT = 0
    , @Result           NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @SectionName = LTRIM(RTRIM(@SectionName));

    IF ISNULL(@SectionName, '') = ''
    BEGIN
        SET @Result = 'Section name is required.';
        RETURN 1;
    END

    IF EXISTS (SELECT 1 FROM [SchoolAcad].[SectionMaster] WHERE SectionName = @SectionName AND SectionId <> @EditId)
    BEGIN
        SET @Result = 'The specified SectionName already exists.';
        RETURN 1;
    END

    IF @EditId = 0
    BEGIN
        INSERT INTO [SchoolAcad].[SectionMaster] (SectionName, IsActive, CreatedUserId, LoginId)
        VALUES (@SectionName, @IsActive, @CreatedUserId, @LoginId);

        SET @Result = 'The SectionName saved successfully.';
    END
    ELSE
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM SchoolAcad.SectionMaster WHERE SectionId = @EditId)
        BEGIN
            SET @Result = 'Section record not found.';
            RETURN 1;
        END

        UPDATE [SchoolAcad].[SectionMaster] SET
            SectionName      = @SectionName,
            IsActive         = @IsActive,
            ModifiedUserId   = @CreatedUserId,
            ModifiedDateTime = GETDATE(),
            LoginId          = @LoginId
        WHERE SectionId = @EditId;

        SET @Result = 'The SectionName updated successfully.';
    END

    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       MergeClassSectionAllotment
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeClassSectionAllotment', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeClassSectionAllotment AS SELECT 1'
END
GO

ALTER PROCEDURE [SchoolAcad].[MergeClassSectionAllotment]
(
      @EditId                  INT = 0
    , @AcadYearId              TINYINT
    , @ClassId                 INT
    , @SectionId               INT
    , @ClassTeacherStaffId     INT = NULL
    , @HomeRoomId              INT = NULL
    , @MaxStrength             SMALLINT = NULL
    , @IsActive                BIT
    , @Remarks                 NVARCHAR(1000) = NULL
    , @CreatedUserId           SMALLINT
    , @LoginId                 BIGINT = 0
    , @Result                  NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;

    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.AcademicYear WHERE AcadYearId = @AcadYearId)
    BEGIN
        SET @Result = 'The specified Academic Year does not exist.';
        RETURN 1;
    END
    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.ClassMaster WHERE ClassId = @ClassId)
    BEGIN
        SET @Result = 'The specified Class does not exist.';
        RETURN 1;
    END
    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.SectionMaster WHERE SectionId = @SectionId)
    BEGIN
        SET @Result = 'The specified Section does not exist.';
        RETURN 1;
    END
    IF @ClassTeacherStaffId IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM Staff.BasicInfo WHERE StaffId = @ClassTeacherStaffId AND IsActive = 1 AND StaffType = N'Teaching')
    BEGIN
        SET @Result = 'The class teacher must be an active teaching staff member.';
        RETURN 1;
    END
    IF @MaxStrength IS NOT NULL AND @MaxStrength <= 0
    BEGIN
        SET @Result = 'Max strength must be greater than zero.';
        RETURN 1;
    END

    IF EXISTS (SELECT 1 FROM SchoolAcad.ClassSectionAllotment
               WHERE AcadYearId = @AcadYearId AND ClassId = @ClassId AND SectionId = @SectionId
                 AND ClassSectionAllotmentId <> @EditId)
    BEGIN
        SET @Result = 'The specified Class and Section are already allotted for this Academic Year.';
        RETURN 1;
    END

    IF @EditId = 0
    BEGIN
        INSERT INTO SchoolAcad.ClassSectionAllotment(AcadYearId, ClassId, SectionId, ClassTeacherStaffId, HomeRoomId, MaxStrength, IsActive, Remarks, CreatedUserId, LoginId)
        VALUES (@AcadYearId, @ClassId, @SectionId, @ClassTeacherStaffId, @HomeRoomId, @MaxStrength, @IsActive, @Remarks, @CreatedUserId, @LoginId);

        SET @Result = 'Class and Section allotted successfully.';
    END
    ELSE
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM SchoolAcad.ClassSectionAllotment WHERE ClassSectionAllotmentId = @EditId)
        BEGIN
            SET @Result = 'Class-section allotment record not found.';
            RETURN 1;
        END

        DECLARE @Strength INT = (SELECT COUNT(1) FROM SchoolAcad.StudentClassEnrollment E
                                 INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = E.StudentId AND S.StudentStatus = N'Active'
                                 WHERE E.ClassSectionAllotmentId = @EditId AND E.IsCurrent = 1);
        IF @MaxStrength IS NOT NULL AND @MaxStrength < @Strength
        BEGIN
            SET @Result = CONCAT('Max strength cannot be below the current strength (', @Strength, ').');
            RETURN 1;
        END

        UPDATE SchoolAcad.ClassSectionAllotment
        SET
              AcadYearId          = @AcadYearId
            , ClassId             = @ClassId
            , SectionId           = @SectionId
            , ClassTeacherStaffId = @ClassTeacherStaffId
            , HomeRoomId          = @HomeRoomId
            , MaxStrength         = @MaxStrength
            , IsActive            = @IsActive
            , Remarks             = @Remarks
            , ModifiedUserId      = @CreatedUserId
            , ModifiedDateTime    = GETDATE()
            , LoginId             = @LoginId
        WHERE ClassSectionAllotmentId = @EditId;

        SET @Result = 'Class and Section allotment updated successfully.';
    END

    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       MergeSubjectTypeMaster
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeSubjectTypeMaster', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeSubjectTypeMaster AS SELECT 1'
END
GO

ALTER PROCEDURE [SchoolAcad].[MergeSubjectTypeMaster]
(
      @EditId           TINYINT = 0
    , @SubjectTypeName  NVARCHAR(50)
    , @DisplayOrder     INT = 1
    , @IsActive         BIT
    , @CreatedUserId    SMALLINT
    , @LoginId          BIGINT = 0
    , @Result           NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @SubjectTypeName = LTRIM(RTRIM(@SubjectTypeName));

    IF ISNULL(@SubjectTypeName, '') = ''
    BEGIN
        SET @Result = 'Subject type name is required.';
        RETURN 1;
    END

    IF EXISTS (SELECT 1 FROM SchoolAcad.SubjectTypeMaster WHERE SubjectTypeName = @SubjectTypeName AND SubjectTypeId <> @EditId)
    BEGIN
        SET @Result = 'The specified SubjectTypeName already exists.';
        RETURN 1;
    END

    IF @EditId = 0
    BEGIN
        INSERT INTO SchoolAcad.SubjectTypeMaster (SubjectTypeName, DisplayOrder, IsActive, CreatedUserId, LoginId)
        VALUES (@SubjectTypeName, @DisplayOrder, @IsActive, @CreatedUserId, @LoginId);

        SET @Result = 'Subject type saved successfully.';
    END
    ELSE
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM SchoolAcad.SubjectTypeMaster WHERE SubjectTypeId = @EditId)
        BEGIN
            SET @Result = 'Subject type record not found.';
            RETURN 1;
        END

        UPDATE SchoolAcad.SubjectTypeMaster SET
            SubjectTypeName  = @SubjectTypeName,
            DisplayOrder     = @DisplayOrder,
            IsActive         = @IsActive,
            ModifiedUserId   = @CreatedUserId,
            ModifiedDateTime = GETDATE(),
            LoginId          = @LoginId
        WHERE SubjectTypeId = @EditId;

        SET @Result = 'Subject type updated successfully.';
    END

    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       MergeSubjectMaster
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeSubjectMaster', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeSubjectMaster AS SELECT 1'
END
GO

ALTER PROCEDURE [SchoolAcad].[MergeSubjectMaster]
(
      @EditId           INT = 0
    , @SubjectName      NVARCHAR(100)
    , @SubjectCode      NVARCHAR(20) = NULL
    , @IsElective       BIT = 0
    , @HasComponents    BIT = 0
    , @DisplayOrder     INT = 1
    , @Remarks          NVARCHAR(1000) = NULL
    , @IsActive         BIT
    , @CreatedUserId    SMALLINT
    , @LoginId          BIGINT = 0
    , @Result           NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @SubjectName = LTRIM(RTRIM(@SubjectName));
    SET @SubjectCode = NULLIF(UPPER(LTRIM(RTRIM(@SubjectCode))), '');

    IF ISNULL(@SubjectName, '') = ''
    BEGIN
        SET @Result = 'Subject name is required.';
        RETURN 1;
    END

    IF EXISTS (SELECT 1 FROM SchoolAcad.SubjectMaster WHERE SubjectName = @SubjectName AND SubjectId <> @EditId)
    BEGIN
        SET @Result = 'The specified SubjectName already exists.';
        RETURN 1;
    END

    IF @SubjectCode IS NOT NULL AND EXISTS (SELECT 1 FROM SchoolAcad.SubjectMaster WHERE SubjectCode = @SubjectCode AND SubjectId <> @EditId)
    BEGIN
        SET @Result = 'The specified SubjectCode already exists.';
        RETURN 1;
    END

    IF @EditId = 0
    BEGIN
        INSERT INTO SchoolAcad.SubjectMaster (SubjectName, SubjectCode, IsElective, HasComponents, DisplayOrder, Remarks, IsActive, CreatedUserId, LoginId)
        VALUES (@SubjectName, @SubjectCode, @IsElective, @HasComponents, @DisplayOrder, @Remarks, @IsActive, @CreatedUserId, @LoginId);

        SET @Result = 'Subject saved successfully.';
    END
    ELSE
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM SchoolAcad.SubjectMaster WHERE SubjectId = @EditId)
        BEGIN
            SET @Result = 'Subject record not found.';
            RETURN 1;
        END

        UPDATE SchoolAcad.SubjectMaster SET
            SubjectName      = @SubjectName,
            SubjectCode      = @SubjectCode,
            IsElective       = @IsElective,
            HasComponents    = @HasComponents,
            DisplayOrder     = @DisplayOrder,
            Remarks          = @Remarks,
            IsActive         = @IsActive,
            ModifiedUserId   = @CreatedUserId,
            ModifiedDateTime = GETDATE(),
            LoginId          = @LoginId
        WHERE SubjectId = @EditId;

        SET @Result = 'Subject updated successfully.';
    END

    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       MergeClassSubjectAllotment
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeClassSubjectAllotment', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeClassSubjectAllotment AS SELECT 1'
END
GO

ALTER PROCEDURE [SchoolAcad].[MergeClassSubjectAllotment]
(
      @EditId           INT = 0
    , @AcadYearId       TINYINT
    , @ClassId          INT
    , @SubjectId        INT = NULL         -- pass this OR @ElectiveGroupId, never both
    , @ElectiveGroupId  INT = NULL
    , @PeriodsPerWeek   TINYINT = NULL
    , @IsCompulsory     BIT = 1
    , @Remarks          NVARCHAR(1000) = NULL
    , @IsActive         BIT
    , @CreatedUserId    SMALLINT
    , @LoginId          BIGINT = 0
    , @Result           NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;

    IF (@SubjectId IS NULL AND @ElectiveGroupId IS NULL) OR (@SubjectId IS NOT NULL AND @ElectiveGroupId IS NOT NULL)
    BEGIN
        SET @Result = 'Provide either a Subject or an Elective Group, not both / neither.';
        RETURN 1;
    END

    IF @ElectiveGroupId IS NOT NULL SET @IsCompulsory = 0;

    IF EXISTS (
        SELECT 1 FROM SchoolAcad.ClassSubjectAllotment
        WHERE AcadYearId = @AcadYearId AND ClassId = @ClassId AND ClassSubjectAllotmentId <> @EditId
          AND ((@SubjectId IS NOT NULL AND SubjectId = @SubjectId)
            OR (@ElectiveGroupId IS NOT NULL AND ElectiveGroupId = @ElectiveGroupId))
    )
    BEGIN
        SET @Result = 'This Subject / Elective Group is already allotted to the Class for this Year.';
        RETURN 1;
    END

    IF @EditId = 0
    BEGIN
        INSERT INTO SchoolAcad.ClassSubjectAllotment
            (AcadYearId, ClassId, SubjectId, ElectiveGroupId, PeriodsPerWeek, IsCompulsory, Remarks, IsActive, CreatedUserId, LoginId)
        VALUES
            (@AcadYearId, @ClassId, @SubjectId, @ElectiveGroupId, @PeriodsPerWeek, @IsCompulsory, @Remarks, @IsActive, @CreatedUserId, @LoginId);

        SET @Result = 'Class Subject allotment saved successfully.';
    END
    ELSE
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM SchoolAcad.ClassSubjectAllotment WHERE ClassSubjectAllotmentId = @EditId)
        BEGIN
            SET @Result = 'Class subject allotment record not found.';
            RETURN 1;
        END

        UPDATE SchoolAcad.ClassSubjectAllotment SET
            AcadYearId       = @AcadYearId,
            ClassId          = @ClassId,
            SubjectId        = @SubjectId,
            ElectiveGroupId  = @ElectiveGroupId,
            PeriodsPerWeek   = @PeriodsPerWeek,
            IsCompulsory     = @IsCompulsory,
            Remarks          = @Remarks,
            IsActive         = @IsActive,
            ModifiedUserId   = @CreatedUserId,
            ModifiedDateTime = GETDATE(),
            LoginId          = @LoginId
        WHERE ClassSubjectAllotmentId = @EditId;

        SET @Result = 'Class Subject allotment updated successfully.';
    END

    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       ROOM TYPE / ROOM
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeRoomTypeMaster', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeRoomTypeMaster AS SELECT 1'
END
GO

ALTER PROCEDURE [SchoolAcad].[MergeRoomTypeMaster]
(
      @EditId TINYINT = 0
    , @RoomTypeName NVARCHAR(50)
    , @IsActive BIT
    , @CreatedUserId SMALLINT
    , @LoginId BIGINT = 0
    , @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @RoomTypeName = LTRIM(RTRIM(@RoomTypeName));

    IF ISNULL(@RoomTypeName, '') = ''
    BEGIN
        SET @Result = 'Room type name is required.';
        RETURN 1;
    END

    IF EXISTS (SELECT 1 FROM SchoolAcad.RoomTypeMaster WHERE RoomTypeName = @RoomTypeName AND RoomTypeId <> @EditId)
    BEGIN
        SET @Result = 'Room type already exists.';
        RETURN 1;
    END

    IF @EditId = 0
    BEGIN
        INSERT INTO SchoolAcad.RoomTypeMaster (RoomTypeName, IsActive, CreatedUserId, LoginId)
        VALUES (@RoomTypeName, @IsActive, @CreatedUserId, @LoginId);
        SET @Result = 'Room type saved successfully.';
    END
    ELSE
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM SchoolAcad.RoomTypeMaster WHERE RoomTypeId = @EditId)
        BEGIN
            SET @Result = 'Room type record not found.';
            RETURN 1;
        END

        UPDATE SchoolAcad.RoomTypeMaster SET
            RoomTypeName     = @RoomTypeName,
            IsActive         = @IsActive,
            ModifiedUserId   = @CreatedUserId,
            ModifiedDateTime = GETDATE(),
            LoginId          = @LoginId
        WHERE RoomTypeId = @EditId;
        SET @Result = 'Room type updated successfully.';
    END

    SET NOCOUNT OFF;
    RETURN 0;
END
GO

IF OBJECT_ID(N'SchoolAcad.MergeRoomMaster', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeRoomMaster AS SELECT 1'
END
GO

ALTER PROCEDURE [SchoolAcad].[MergeRoomMaster]
(
      @EditId        INT = 0
    , @RoomNo        NVARCHAR(20)
    , @RoomName      NVARCHAR(100) = NULL
    , @RoomTypeId    TINYINT
    , @BuildingName  NVARCHAR(100) = NULL
    , @FloorNo       TINYINT = NULL
    , @Capacity      SMALLINT
    , @RoomStatus    NVARCHAR(20) = 'Available'
    , @Remarks       NVARCHAR(1000) = NULL
    , @IsActive      BIT
    , @CreatedUserId SMALLINT
    , @LoginId       BIGINT = 0
    , @Result        NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @RoomNo = LTRIM(RTRIM(@RoomNo));

    IF ISNULL(@RoomNo, '') = ''
    BEGIN
        SET @Result = 'Room number is required.';
        RETURN 1;
    END
    IF ISNULL(@Capacity, 0) <= 0
    BEGIN
        SET @Result = 'Capacity must be greater than zero.';
        RETURN 1;
    END
    IF @RoomStatus NOT IN ('Available', 'UnderMaintenance', 'Closed')
    BEGIN
        SET @Result = 'Room status must be Available, UnderMaintenance or Closed.';
        RETURN 1;
    END
    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.RoomTypeMaster WHERE RoomTypeId = @RoomTypeId)
    BEGIN
        SET @Result = 'The specified Room Type does not exist.';
        RETURN 1;
    END
    IF EXISTS (SELECT 1 FROM SchoolAcad.RoomMaster WHERE RoomNo = @RoomNo AND RoomId <> @EditId)
    BEGIN
        SET @Result = 'Room number already exists.';
        RETURN 1;
    END

    IF @EditId = 0
    BEGIN
        INSERT INTO SchoolAcad.RoomMaster (RoomNo, RoomName, RoomTypeId, BuildingName, FloorNo, Capacity, RoomStatus, Remarks, IsActive, CreatedUserId, LoginId)
        VALUES (@RoomNo, @RoomName, @RoomTypeId, @BuildingName, @FloorNo, @Capacity, @RoomStatus, @Remarks, @IsActive, @CreatedUserId, @LoginId);
        SET @Result = 'Room saved successfully.';
    END
    ELSE
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM SchoolAcad.RoomMaster WHERE RoomId = @EditId)
        BEGIN
            SET @Result = 'Room record not found.';
            RETURN 1;
        END

        UPDATE SchoolAcad.RoomMaster SET
              RoomNo           = @RoomNo
            , RoomName         = @RoomName
            , RoomTypeId       = @RoomTypeId
            , BuildingName     = @BuildingName
            , FloorNo          = @FloorNo
            , Capacity         = @Capacity
            , RoomStatus       = @RoomStatus
            , Remarks          = @Remarks
            , IsActive         = @IsActive
            , ModifiedUserId   = @CreatedUserId
            , ModifiedDateTime = GETDATE()
            , LoginId          = @LoginId
        WHERE RoomId = @EditId;
        SET @Result = 'Room updated successfully.';
    END

    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       MergePeriodMaster
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergePeriodMaster', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergePeriodMaster AS SELECT 1'
END
GO

ALTER PROCEDURE [SchoolAcad].[MergePeriodMaster]
(
      @EditId          TINYINT = 0
    , @PeriodNo        TINYINT
    , @PeriodName      NVARCHAR(50)
    , @StartTime       TIME(0)
    , @EndTime         TIME(0)
    , @IsBreak         BIT = 0
    , @IsActive        BIT
    , @CreatedUserId   SMALLINT
    , @LoginId         BIGINT = 0
    , @Result          NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;

    IF ISNULL(LTRIM(RTRIM(@PeriodName)), '') = ''
    BEGIN
        SET @Result = 'Period name is required.';
        RETURN 1;
    END

    IF @EndTime <= @StartTime
    BEGIN
        SET @Result = 'EndTime must be greater than StartTime.';
        RETURN 1;
    END

    IF EXISTS (SELECT 1 FROM SchoolAcad.PeriodMaster WHERE PeriodNo = @PeriodNo AND PeriodId <> @EditId)
    BEGIN
        SET @Result = 'PeriodNo already exists.';
        RETURN 1;
    END

    IF EXISTS (SELECT 1 FROM SchoolAcad.PeriodMaster
               WHERE PeriodId <> @EditId AND IsActive = 1 AND StartTime < @EndTime AND @StartTime < EndTime)
    BEGIN
        SET @Result = 'This time overlaps another period.';
        RETURN 1;
    END

    IF @EditId = 0
    BEGIN
        INSERT INTO SchoolAcad.PeriodMaster (PeriodNo, PeriodName, StartTime, EndTime, IsBreak, IsActive, CreatedUserId, LoginId)
        VALUES (@PeriodNo, @PeriodName, @StartTime, @EndTime, @IsBreak, @IsActive, @CreatedUserId, @LoginId);

        SET @Result = 'Period saved successfully.';
    END
    ELSE
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM SchoolAcad.PeriodMaster WHERE PeriodId = @EditId)
        BEGIN
            SET @Result = 'Period record not found.';
            RETURN 1;
        END

        IF @IsBreak = 1 AND EXISTS (SELECT 1 FROM SchoolAcad.ClassTimetable WHERE PeriodId = @EditId AND IsActive = 1)
        BEGIN
            SET @Result = 'This period has timetable entries, so it cannot be made a break.';
            RETURN 1;
        END

        UPDATE SchoolAcad.PeriodMaster
        SET
              PeriodNo         = @PeriodNo
            , PeriodName       = @PeriodName
            , StartTime        = @StartTime
            , EndTime          = @EndTime
            , IsBreak          = @IsBreak
            , IsActive         = @IsActive
            , ModifiedUserId   = @CreatedUserId
            , ModifiedDateTime = GETDATE()
            , LoginId          = @LoginId
        WHERE PeriodId = @EditId;

        SET @Result = 'Period updated successfully.';
    END

    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       MergeTeacherSubjectAllotment
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeTeacherSubjectAllotment', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeTeacherSubjectAllotment AS SELECT 1'
END
GO

ALTER PROCEDURE [SchoolAcad].[MergeTeacherSubjectAllotment]
(
      @EditId                   INT = 0
    , @ClassSectionAllotmentId  INT
    , @SubjectId                INT
    , @StaffId                  INT
    , @IsActive                 BIT
    , @CreatedUserId            SMALLINT
    , @LoginId                  BIGINT = 0
    , @Result                   NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @AcadYearId TINYINT, @ClassId INT;
    SELECT @AcadYearId = AcadYearId, @ClassId = ClassId
    FROM SchoolAcad.ClassSectionAllotment WHERE ClassSectionAllotmentId = @ClassSectionAllotmentId;

    IF @ClassId IS NULL
    BEGIN
        SET @Result = 'The specified Class-Section does not exist.';
        RETURN 1;
    END

    IF NOT EXISTS (SELECT 1 FROM Staff.BasicInfo WHERE StaffId = @StaffId AND IsActive = 1 AND StaffType = N'Teaching')
    BEGIN
        SET @Result = 'The teacher must be an active teaching staff member.';
        RETURN 1;
    END

    -- The subject must be allotted to the class for that year, directly or as an option of an allotted elective group.
    IF NOT EXISTS (
        SELECT 1 FROM SchoolAcad.ClassSubjectAllotment CSA
        LEFT JOIN SchoolAcad.ElectiveGroupSubject EGS ON EGS.ElectiveGroupId = CSA.ElectiveGroupId AND EGS.IsActive = 1
        WHERE CSA.AcadYearId = @AcadYearId AND CSA.ClassId = @ClassId AND CSA.IsActive = 1
          AND (CSA.SubjectId = @SubjectId OR EGS.SubjectId = @SubjectId)
    )
    BEGIN
        SET @Result = 'This subject is not allotted to the class. Use Class-Subject Allocation first.';
        RETURN 1;
    END

    IF EXISTS (SELECT 1 FROM SchoolAcad.TeacherSubjectAllotment
               WHERE ClassSectionAllotmentId = @ClassSectionAllotmentId AND SubjectId = @SubjectId AND StaffId = @StaffId
                 AND TeacherSubjectAllotmentId <> @EditId)
    BEGIN
        SET @Result = 'Teacher subject allotment already exists.';
        RETURN 1;
    END

    IF @EditId = 0
    BEGIN
        INSERT INTO SchoolAcad.TeacherSubjectAllotment (ClassSectionAllotmentId, SubjectId, StaffId, IsActive, CreatedUserId, LoginId)
        VALUES (@ClassSectionAllotmentId, @SubjectId, @StaffId, @IsActive, @CreatedUserId, @LoginId);

        SET @Result = 'Teacher subject allotment saved successfully.';
    END
    ELSE
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM SchoolAcad.TeacherSubjectAllotment WHERE TeacherSubjectAllotmentId = @EditId)
        BEGIN
            SET @Result = 'Teacher subject allotment record not found.';
            RETURN 1;
        END

        -- The timetable points at (Class-Section, Subject, Staff); changing those would orphan its periods.
        IF EXISTS (SELECT 1 FROM SchoolAcad.TeacherSubjectAllotment T
                   INNER JOIN SchoolAcad.ClassTimetable CT ON CT.ClassSectionAllotmentId = T.ClassSectionAllotmentId
                                                         AND CT.SubjectId = T.SubjectId AND CT.StaffId = T.StaffId
                   WHERE T.TeacherSubjectAllotmentId = @EditId
                     AND (T.ClassSectionAllotmentId <> @ClassSectionAllotmentId OR T.SubjectId <> @SubjectId OR T.StaffId <> @StaffId
                          OR @IsActive = 0))
        BEGIN
            SET @Result = 'This allotment is used in the timetable. Remove those periods first.';
            RETURN 1;
        END

        UPDATE SchoolAcad.TeacherSubjectAllotment
        SET
              ClassSectionAllotmentId = @ClassSectionAllotmentId
            , SubjectId               = @SubjectId
            , StaffId                 = @StaffId
            , IsActive                = @IsActive
            , ModifiedUserId          = @CreatedUserId
            , ModifiedDateTime        = GETDATE()
            , LoginId                 = @LoginId
        WHERE TeacherSubjectAllotmentId = @EditId;

        SET @Result = 'Teacher subject allotment updated successfully.';
    END

    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       MergeClassTimetable  (one cell: class-section + day + period)
  Normal period : @TeacherSubjectAllotmentId (+ @RoomId). NULL (and no @ElectiveGroupId) clears the cell.
  Elective split: @ElectiveGroupId + @EntriesJson = [{"TeacherSubjectAllotmentId":12,"RoomId":8}, ...]
                  The class splits for the period: each option of the group runs at the same time with its own
                  teacher and room (e.g. Std XI: Computer Science in the Computer Lab, Biology in the Biology Lab).
                  Each student sees only the option chosen in Student Elective Subject Mapping.
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeClassTimetable', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeClassTimetable AS SELECT 1'
END
GO

ALTER PROCEDURE [SchoolAcad].[MergeClassTimetable]
(
      @ClassSectionAllotmentId    INT
    , @DayOfWeek                  TINYINT
    , @PeriodId                   TINYINT
    , @TeacherSubjectAllotmentId  INT = NULL
    , @RoomId                     INT = NULL
    , @ElectiveGroupId            INT = NULL
    , @EntriesJson                NVARCHAR(MAX) = NULL
    , @CreatedUserId              SMALLINT
    , @LoginId                    BIGINT = 0
    , @Result                     NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @AcadYearId TINYINT, @FromDate DATE, @ClassId INT;
    SELECT @AcadYearId = CSA.AcadYearId, @FromDate = AY.FromDate, @ClassId = CSA.ClassId
    FROM SchoolAcad.ClassSectionAllotment CSA
    INNER JOIN SchoolAcad.AcademicYear AY ON AY.AcadYearId = CSA.AcadYearId
    WHERE CSA.ClassSectionAllotmentId = @ClassSectionAllotmentId;

    IF @AcadYearId IS NULL
    BEGIN
        SET @Result = 'The specified Class-Section does not exist.';
        RETURN 1;
    END
    -- a finalized timetable (29_TimetableFinalize.sql) cannot change until its range ends
    DECLARE @LockFrom DATE, @LockTo DATE;
    SELECT TOP 1 @LockFrom = FromDate, @LockTo = ToDate FROM SchoolAcad.TimetableFinalize
    WHERE ClassSectionAllotmentId = @ClassSectionAllotmentId AND ToDate >= CAST(GETDATE() AS DATE) ORDER BY FromDate;
    IF @LockTo IS NOT NULL
    BEGIN
        SET @Result = CONCAT('This timetable is finalized from ', FORMAT(@LockFrom, 'dd/MM/yyyy'), ' to ', FORMAT(@LockTo, 'dd/MM/yyyy'),
                             ' and cannot be changed. Use the Alternative Timetable for a change on a day.');
        RETURN 1;
    END
    IF @DayOfWeek NOT BETWEEN 1 AND 6
    BEGIN
        SET @Result = 'Day must be Monday to Saturday.';
        RETURN 1;
    END
    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.PeriodMaster WHERE PeriodId = @PeriodId AND IsActive = 1)
    BEGIN
        SET @Result = 'Period not found.';
        RETURN 1;
    END
    IF EXISTS (SELECT 1 FROM SchoolAcad.PeriodMaster WHERE PeriodId = @PeriodId AND IsBreak = 1)
    BEGIN
        SET @Result = 'Subjects cannot be placed in a break.';
        RETURN 1;
    END

    -- ---------- elective split: several options of one group in parallel ----------
    IF @ElectiveGroupId IS NOT NULL
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM SchoolAcad.ClassSubjectAllotment
                       WHERE ClassId = @ClassId AND AcadYearId = @AcadYearId AND ElectiveGroupId = @ElectiveGroupId AND IsActive = 1)
        BEGIN
            SET @Result = 'This elective group is not allocated to the class. Add it in Class-Subject Allocation first.';
            RETURN 1;
        END
        IF ISJSON(@EntriesJson) <> 1
        BEGIN
            SET @Result = 'Choose a teacher for at least one option of the group.';
            RETURN 1;
        END

        DECLARE @E TABLE (TeacherSubjectAllotmentId INT, RoomId INT NULL, SubjectId INT NULL, StaffId INT NULL);
        INSERT INTO @E (TeacherSubjectAllotmentId, RoomId)
        SELECT J.TeacherSubjectAllotmentId, J.RoomId
        FROM OPENJSON(@EntriesJson) WITH (TeacherSubjectAllotmentId INT '$.TeacherSubjectAllotmentId', RoomId INT '$.RoomId') J
        WHERE J.TeacherSubjectAllotmentId IS NOT NULL;

        UPDATE E SET E.SubjectId = TSA.SubjectId, E.StaffId = TSA.StaffId
        FROM @E E
        INNER JOIN SchoolAcad.TeacherSubjectAllotment TSA ON TSA.TeacherSubjectAllotmentId = E.TeacherSubjectAllotmentId
                                                         AND TSA.ClassSectionAllotmentId = @ClassSectionAllotmentId AND TSA.IsActive = 1;

        IF NOT EXISTS (SELECT 1 FROM @E)
        BEGIN
            SET @Result = 'Choose a teacher for at least one option of the group.';
            RETURN 1;
        END
        IF EXISTS (SELECT 1 FROM @E WHERE SubjectId IS NULL)
        BEGIN
            SET @Result = 'Choose subjects and teachers allotted to this class (Teacher-Subject Allotment).';
            RETURN 1;
        END
        IF EXISTS (SELECT 1 FROM @E E WHERE NOT EXISTS (SELECT 1 FROM SchoolAcad.ElectiveGroupSubject G
                                                        WHERE G.ElectiveGroupId = @ElectiveGroupId AND G.SubjectId = E.SubjectId AND G.IsActive = 1))
        BEGIN
            SET @Result = 'Every subject in the split must be an option of the chosen elective group.';
            RETURN 1;
        END
        IF EXISTS (SELECT SubjectId FROM @E GROUP BY SubjectId HAVING COUNT(1) > 1)
        BEGIN
            SET @Result = 'Each subject can appear only once in the split.';
            RETURN 1;
        END
        IF EXISTS (SELECT StaffId FROM @E GROUP BY StaffId HAVING COUNT(1) > 1)
        BEGIN
            SET @Result = 'One teacher cannot take two options at the same time. Choose a different teacher.';
            RETURN 1;
        END
        IF EXISTS (SELECT RoomId FROM @E WHERE RoomId IS NOT NULL GROUP BY RoomId HAVING COUNT(1) > 1)
        BEGIN
            SET @Result = 'Two options cannot use the same room at the same time. Choose a different room.';
            RETURN 1;
        END

        DECLARE @SplitClash NVARCHAR(300);
        SELECT TOP 1 @SplitClash = CONCAT(CONCAT_WS(' ', SBI.FirstName, SBI.LastName), ' already has ', CM.ClassName, ' - ', SM.SectionName, ' at this time.')
        FROM @E E
        INNER JOIN SchoolAcad.ClassTimetable CT         ON CT.StaffId = E.StaffId
        INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = CT.ClassSectionAllotmentId
        INNER JOIN SchoolAcad.ClassMaster CM            ON CM.ClassId = CSA.ClassId
        INNER JOIN SchoolAcad.SectionMaster SM          ON SM.SectionId = CSA.SectionId
        INNER JOIN Staff.BasicInfo SBI                  ON SBI.StaffId = E.StaffId
        WHERE CT.DayOfWeek = @DayOfWeek AND CT.PeriodId = @PeriodId AND CT.ClassSectionAllotmentId <> @ClassSectionAllotmentId
          AND CSA.AcadYearId = @AcadYearId AND CT.IsActive = 1 AND CT.EffectiveTo IS NULL;
        IF @SplitClash IS NOT NULL
        BEGIN
            SET @Result = @SplitClash;
            RETURN 1;
        END

        SELECT TOP 1 @SplitClash = CONCAT('Room ', R.RoomNo, ' is already used by ', CM.ClassName, ' - ', SM.SectionName, ' at this time.')
        FROM @E E
        INNER JOIN SchoolAcad.ClassTimetable CT         ON CT.RoomId = E.RoomId
        INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = CT.ClassSectionAllotmentId
        INNER JOIN SchoolAcad.ClassMaster CM            ON CM.ClassId = CSA.ClassId
        INNER JOIN SchoolAcad.SectionMaster SM          ON SM.SectionId = CSA.SectionId
        INNER JOIN SchoolAcad.RoomMaster R              ON R.RoomId = E.RoomId
        WHERE E.RoomId IS NOT NULL AND CT.DayOfWeek = @DayOfWeek AND CT.PeriodId = @PeriodId
          AND CT.ClassSectionAllotmentId <> @ClassSectionAllotmentId AND CSA.AcadYearId = @AcadYearId
          AND CT.IsActive = 1 AND CT.EffectiveTo IS NULL;
        IF @SplitClash IS NOT NULL
        BEGIN
            SET @Result = @SplitClash;
            RETURN 1;
        END

        -- rows of this cell that the new split drops must not have substitutions
        IF EXISTS (SELECT 1 FROM SchoolAcad.ClassTimetable CT
                   INNER JOIN SchoolAcad.AlternateTimetable ALT ON ALT.ClassTimetableId = CT.ClassTimetableId
                   WHERE CT.ClassSectionAllotmentId = @ClassSectionAllotmentId AND CT.DayOfWeek = @DayOfWeek AND CT.PeriodId = @PeriodId
                     AND NOT EXISTS (SELECT 1 FROM @E E WHERE E.SubjectId = CT.SubjectId))
        BEGIN
            SET @Result = 'A subject removed from this period has substitutions in the Alternative Timetable. Remove them first.';
            RETURN 1;
        END

        BEGIN TRY
            BEGIN TRAN;

            DELETE CT FROM SchoolAcad.ClassTimetable CT
            WHERE CT.ClassSectionAllotmentId = @ClassSectionAllotmentId AND CT.DayOfWeek = @DayOfWeek AND CT.PeriodId = @PeriodId
              AND NOT EXISTS (SELECT 1 FROM @E E WHERE E.SubjectId = CT.SubjectId);

            UPDATE CT SET
                  CT.StaffId          = E.StaffId
                , CT.RoomId           = E.RoomId
                , CT.ElectiveGroupId  = @ElectiveGroupId
                , CT.IsActive         = 1
                , CT.EffectiveTo      = NULL
                , CT.ModifiedUserId   = @CreatedUserId
                , CT.ModifiedDateTime = GETDATE()
                , CT.LoginId          = @LoginId
            FROM SchoolAcad.ClassTimetable CT
            INNER JOIN @E E ON E.SubjectId = CT.SubjectId
            WHERE CT.ClassSectionAllotmentId = @ClassSectionAllotmentId AND CT.DayOfWeek = @DayOfWeek AND CT.PeriodId = @PeriodId;

            INSERT INTO SchoolAcad.ClassTimetable
                (ClassSectionAllotmentId, DayOfWeek, PeriodId, SubjectId, StaffId, RoomId, ElectiveGroupId, EffectiveFrom, IsActive, CreatedUserId, LoginId)
            SELECT @ClassSectionAllotmentId, @DayOfWeek, @PeriodId, E.SubjectId, E.StaffId, E.RoomId, @ElectiveGroupId, @FromDate, 1, @CreatedUserId, @LoginId
            FROM @E E
            WHERE NOT EXISTS (SELECT 1 FROM SchoolAcad.ClassTimetable CT
                              WHERE CT.ClassSectionAllotmentId = @ClassSectionAllotmentId AND CT.DayOfWeek = @DayOfWeek
                                AND CT.PeriodId = @PeriodId AND CT.SubjectId = E.SubjectId);

            COMMIT TRAN;
        END TRY
        BEGIN CATCH
            IF @@TRANCOUNT > 0 ROLLBACK TRAN;
            SET @Result = ERROR_MESSAGE();
            RETURN 1;
        END CATCH

        SET @Result = CONCAT('Elective split saved: ', (SELECT COUNT(1) FROM @E), ' subjects run in parallel in this period.');
        RETURN 0;
    END

    -- ---------- clear the cell ----------
    IF @TeacherSubjectAllotmentId IS NULL
    BEGIN
        IF EXISTS (SELECT 1 FROM SchoolAcad.ClassTimetable CT
                   INNER JOIN SchoolAcad.AlternateTimetable ALT ON ALT.ClassTimetableId = CT.ClassTimetableId
                   WHERE CT.ClassSectionAllotmentId = @ClassSectionAllotmentId AND CT.DayOfWeek = @DayOfWeek AND CT.PeriodId = @PeriodId)
        BEGIN
            SET @Result = 'This period has substitutions in the Alternative Timetable. Remove them first.';
            RETURN 1;
        END

        DELETE FROM SchoolAcad.ClassTimetable
        WHERE ClassSectionAllotmentId = @ClassSectionAllotmentId AND DayOfWeek = @DayOfWeek AND PeriodId = @PeriodId;

        SET @Result = 'Timetable period cleared successfully.';
        RETURN 0;
    END

    -- ---------- set the cell ----------
    DECLARE @SubjectId INT, @StaffId INT;
    SELECT @SubjectId = SubjectId, @StaffId = StaffId
    FROM SchoolAcad.TeacherSubjectAllotment
    WHERE TeacherSubjectAllotmentId = @TeacherSubjectAllotmentId AND ClassSectionAllotmentId = @ClassSectionAllotmentId AND IsActive = 1;

    IF @SubjectId IS NULL
    BEGIN
        SET @Result = 'Choose a subject and teacher allotted to this class (Teacher-Subject Allotment).';
        RETURN 1;
    END

    DECLARE @Clash NVARCHAR(200);

    -- Same teacher in another class at the same day and period (same academic year)
    SELECT TOP 1 @Clash = CONCAT(CM.ClassName, ' - ', SM.SectionName)
    FROM SchoolAcad.ClassTimetable CT
    INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = CT.ClassSectionAllotmentId
    INNER JOIN SchoolAcad.ClassMaster CM            ON CM.ClassId = CSA.ClassId
    INNER JOIN SchoolAcad.SectionMaster SM          ON SM.SectionId = CSA.SectionId
    WHERE CT.StaffId = @StaffId AND CT.DayOfWeek = @DayOfWeek AND CT.PeriodId = @PeriodId
      AND CT.ClassSectionAllotmentId <> @ClassSectionAllotmentId AND CSA.AcadYearId = @AcadYearId
      AND CT.IsActive = 1 AND CT.EffectiveTo IS NULL;
    IF @Clash IS NOT NULL
    BEGIN
        SET @Result = CONCAT('This teacher already has ', @Clash, ' at this time.');
        RETURN 1;
    END

    -- Same room in another class at the same day and period
    IF @RoomId IS NOT NULL
    BEGIN
        SELECT TOP 1 @Clash = CONCAT(CM.ClassName, ' - ', SM.SectionName)
        FROM SchoolAcad.ClassTimetable CT
        INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = CT.ClassSectionAllotmentId
        INNER JOIN SchoolAcad.ClassMaster CM            ON CM.ClassId = CSA.ClassId
        INNER JOIN SchoolAcad.SectionMaster SM          ON SM.SectionId = CSA.SectionId
        WHERE CT.RoomId = @RoomId AND CT.DayOfWeek = @DayOfWeek AND CT.PeriodId = @PeriodId
          AND CT.ClassSectionAllotmentId <> @ClassSectionAllotmentId AND CSA.AcadYearId = @AcadYearId
          AND CT.IsActive = 1 AND CT.EffectiveTo IS NULL;
        IF @Clash IS NOT NULL
        BEGIN
            SET @Result = CONCAT('This room is already used by ', @Clash, ' at this time.');
            RETURN 1;
        END
    END

    -- a cell that was an elective split becomes one subject: the other options leave the period
    IF EXISTS (SELECT 1 FROM SchoolAcad.ClassTimetable CT
               INNER JOIN SchoolAcad.AlternateTimetable ALT ON ALT.ClassTimetableId = CT.ClassTimetableId
               WHERE CT.ClassSectionAllotmentId = @ClassSectionAllotmentId AND CT.DayOfWeek = @DayOfWeek AND CT.PeriodId = @PeriodId
                 AND CT.ClassTimetableId <> ISNULL((SELECT TOP 1 X.ClassTimetableId FROM SchoolAcad.ClassTimetable X
                                                    WHERE X.ClassSectionAllotmentId = @ClassSectionAllotmentId AND X.DayOfWeek = @DayOfWeek
                                                      AND X.PeriodId = @PeriodId ORDER BY CASE WHEN X.SubjectId = @SubjectId THEN 0 ELSE 1 END, X.ClassTimetableId), 0))
    BEGIN
        SET @Result = 'A subject removed from this period has substitutions in the Alternative Timetable. Remove them first.';
        RETURN 1;
    END

    DECLARE @ExistingId INT = (SELECT TOP 1 ClassTimetableId FROM SchoolAcad.ClassTimetable
                               WHERE ClassSectionAllotmentId = @ClassSectionAllotmentId AND DayOfWeek = @DayOfWeek
                                 AND PeriodId = @PeriodId AND IsActive = 1 AND EffectiveTo IS NULL
                               ORDER BY CASE WHEN SubjectId = @SubjectId THEN 0 ELSE 1 END, ClassTimetableId);

    BEGIN TRY
        BEGIN TRAN;

        DELETE FROM SchoolAcad.ClassTimetable
        WHERE ClassSectionAllotmentId = @ClassSectionAllotmentId AND DayOfWeek = @DayOfWeek AND PeriodId = @PeriodId
          AND ClassTimetableId <> ISNULL(@ExistingId, 0);

        IF @ExistingId IS NULL
        BEGIN
            INSERT INTO SchoolAcad.ClassTimetable
                (ClassSectionAllotmentId, DayOfWeek, PeriodId, SubjectId, StaffId, RoomId, EffectiveFrom, IsActive, CreatedUserId, LoginId)
            VALUES
                (@ClassSectionAllotmentId, @DayOfWeek, @PeriodId, @SubjectId, @StaffId, @RoomId, @FromDate, 1, @CreatedUserId, @LoginId);

            SET @Result = 'Timetable period saved successfully.';
        END
        ELSE
        BEGIN
            UPDATE SchoolAcad.ClassTimetable SET
                  SubjectId        = @SubjectId
                , StaffId          = @StaffId
                , RoomId           = @RoomId
                , ElectiveGroupId  = NULL
                , ModifiedUserId   = @CreatedUserId
                , ModifiedDateTime = GETDATE()
                , LoginId          = @LoginId
            WHERE ClassTimetableId = @ExistingId;

            SET @Result = 'Timetable period updated successfully.';
        END

        COMMIT TRAN;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 ROLLBACK TRAN;
        SET @Result = ERROR_MESSAGE();
        RETURN 1;
    END CATCH

    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       MergeAlternateTimetable
                                       Keyed on (AlternateDate, ClassTimetableId). @IsActive = 0 removes it.
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeAlternateTimetable', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeAlternateTimetable AS SELECT 1'
END
GO

ALTER PROCEDURE [SchoolAcad].[MergeAlternateTimetable]
(
      @AlternateDate        DATE
    , @ClassTimetableId     INT
    , @SubstituteStaffId    INT = NULL
    , @SubstituteSubjectId  INT = NULL
    , @Reason               NVARCHAR(500) = NULL
    , @IsActive             BIT = 1
    , @CreatedUserId        SMALLINT
    , @LoginId              BIGINT = 0
    , @Result               NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @Day TINYINT, @PeriodId TINYINT, @RegularStaffId INT;
    SELECT @Day = DayOfWeek, @PeriodId = PeriodId, @RegularStaffId = StaffId
    FROM SchoolAcad.ClassTimetable WHERE ClassTimetableId = @ClassTimetableId;

    IF @Day IS NULL
    BEGIN
        SET @Result = 'Timetable period not found.';
        RETURN 1;
    END

    DECLARE @ExistingId INT = (SELECT AlternateTimetableId FROM SchoolAcad.AlternateTimetable
                               WHERE AlternateDate = @AlternateDate AND ClassTimetableId = @ClassTimetableId);

    -- ---------- remove ----------
    IF @IsActive = 0
    BEGIN
        IF @ExistingId IS NULL
        BEGIN
            SET @Result = 'No substitution to remove.';
            RETURN 1;
        END
        UPDATE SchoolAcad.AlternateTimetable
        SET IsActive = 0, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE AlternateTimetableId = @ExistingId;
        SET @Result = 'Substitution removed successfully.';
        RETURN 0;
    END

    -- ---------- add / change ----------
    IF (DATEPART(WEEKDAY, @AlternateDate) + @@DATEFIRST - 2) % 7 + 1 <> @Day
    BEGIN
        SET @Result = 'The date does not fall on this period''s weekday.';
        RETURN 1;
    END
    IF @SubstituteStaffId IS NULL AND @SubstituteSubjectId IS NULL
    BEGIN
        SET @Result = 'Choose a substitute teacher or a subject.';
        RETURN 1;
    END
    IF @SubstituteStaffId = @RegularStaffId
    BEGIN
        SET @Result = 'The substitute is the regular teacher.';
        RETURN 1;
    END

    IF @SubstituteStaffId IS NOT NULL
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM Staff.BasicInfo WHERE StaffId = @SubstituteStaffId AND IsActive = 1)
        BEGIN
            SET @Result = 'The substitute must be an active staff member.';
            RETURN 1;
        END

        -- Busy: their own class at that period (not handed to someone else that day), or already substituting elsewhere.
        IF EXISTS (SELECT 1 FROM SchoolAcad.ClassTimetable CT
                   WHERE CT.StaffId = @SubstituteStaffId AND CT.DayOfWeek = @Day AND CT.PeriodId = @PeriodId
                     AND CT.IsActive = 1 AND CT.EffectiveTo IS NULL
                     AND NOT EXISTS (SELECT 1 FROM SchoolAcad.AlternateTimetable A
                                     WHERE A.ClassTimetableId = CT.ClassTimetableId AND A.AlternateDate = @AlternateDate AND A.IsActive = 1))
           OR EXISTS (SELECT 1 FROM SchoolAcad.AlternateTimetable A
                      INNER JOIN SchoolAcad.ClassTimetable CT ON CT.ClassTimetableId = A.ClassTimetableId
                      WHERE A.AlternateDate = @AlternateDate AND A.SubstituteStaffId = @SubstituteStaffId AND A.IsActive = 1
                        AND CT.PeriodId = @PeriodId AND A.ClassTimetableId <> @ClassTimetableId)
        BEGIN
            SET @Result = 'That teacher is not free in this period.';
            RETURN 1;
        END
    END

    IF @ExistingId IS NULL
    BEGIN
        INSERT INTO SchoolAcad.AlternateTimetable (AlternateDate, ClassTimetableId, SubstituteStaffId, SubstituteSubjectId, Reason, IsActive, CreatedUserId, LoginId)
        VALUES (@AlternateDate, @ClassTimetableId, @SubstituteStaffId, @SubstituteSubjectId, @Reason, 1, @CreatedUserId, @LoginId);
        SET @Result = 'Substitution saved successfully.';
    END
    ELSE
    BEGIN
        UPDATE SchoolAcad.AlternateTimetable SET
              SubstituteStaffId   = @SubstituteStaffId
            , SubstituteSubjectId = @SubstituteSubjectId
            , Reason              = @Reason
            , IsActive            = 1
            , ModifiedUserId      = @CreatedUserId
            , ModifiedDateTime    = GETDATE()
            , LoginId             = @LoginId
        WHERE AlternateTimetableId = @ExistingId;
        SET @Result = 'Substitution updated successfully.';
    END

    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       MergeStudentAttendance
                                       @AttendanceJson = [{"StudentId":1,"AttendanceStatus":"P"}, ...]
                                       @RestrictToStaffId: teachers may only mark their own classes.
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeStudentAttendance', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeStudentAttendance AS SELECT 1'
END
GO

ALTER PROCEDURE [SchoolAcad].[MergeStudentAttendance]
(
      @ClassSectionAllotmentId INT
    , @AttendanceDate          DATE
    , @AttendanceJson          NVARCHAR(MAX)
    , @RestrictToStaffId       INT = NULL
    , @CreatedUserId           SMALLINT
    , @LoginId                 BIGINT = 0
    , @Result                  NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @FromDate DATE, @ToDate DATE;
    SELECT @FromDate = AY.FromDate, @ToDate = AY.ToDate
    FROM SchoolAcad.ClassSectionAllotment CSA
    INNER JOIN SchoolAcad.AcademicYear AY ON AY.AcadYearId = CSA.AcadYearId
    WHERE CSA.ClassSectionAllotmentId = @ClassSectionAllotmentId;

    IF @FromDate IS NULL
    BEGIN
        SET @Result = 'The specified Class-Section does not exist.';
        RETURN 1;
    END
    IF @AttendanceDate > CAST(GETDATE() AS DATE)
    BEGIN
        SET @Result = 'Attendance cannot be marked for a future date.';
        RETURN 1;
    END
    IF @AttendanceDate NOT BETWEEN @FromDate AND @ToDate
    BEGIN
        SET @Result = 'The date is outside this class''s academic year.';
        RETURN 1;
    END
    IF ISJSON(@AttendanceJson) <> 1
    BEGIN
        SET @Result = 'Attendance list is not valid.';
        RETURN 1;
    END

    IF @RestrictToStaffId IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM SchoolAcad.ClassSectionAllotment CSA
                       WHERE CSA.ClassSectionAllotmentId = @ClassSectionAllotmentId
                         AND (CSA.ClassTeacherStaffId = @RestrictToStaffId
                              OR EXISTS (SELECT 1 FROM SchoolAcad.ClassTimetable CT WHERE CT.ClassSectionAllotmentId = CSA.ClassSectionAllotmentId
                                           AND CT.StaffId = @RestrictToStaffId AND CT.IsActive = 1)
                              OR EXISTS (SELECT 1 FROM SchoolAcad.AlternateTimetable ALT
                                         INNER JOIN SchoolAcad.ClassTimetable CT ON CT.ClassTimetableId = ALT.ClassTimetableId
                                         WHERE CT.ClassSectionAllotmentId = CSA.ClassSectionAllotmentId
                                           AND ALT.SubstituteStaffId = @RestrictToStaffId AND ALT.AlternateDate = @AttendanceDate AND ALT.IsActive = 1)))
    BEGIN
        SET @Result = 'You can take attendance only for classes you are class teacher of, teach in the timetable, or substitute in that day.';
        RETURN 1;
    END

    DECLARE @Marks TABLE (StudentId INT PRIMARY KEY, AttendanceStatus CHAR(1));
    INSERT INTO @Marks (StudentId, AttendanceStatus)
    SELECT StudentId, AttendanceStatus
    FROM OPENJSON(@AttendanceJson) WITH (StudentId INT '$.StudentId', AttendanceStatus CHAR(1) '$.AttendanceStatus');

    -- holidays in the calendar (Holiday / Exam Holiday categories) for this class: no attendance is taken
    DECLARE @HolidayTitle NVARCHAR(200), @HolidayCategory NVARCHAR(100);
    SELECT TOP 1 @HolidayTitle = E.EventTitle, @HolidayCategory = EC.CategoryName
    FROM SchoolAcad.AcademicCalendarEvent E
    INNER JOIN SchoolAcad.EventCategoryMaster EC ON EC.EventCategoryId = E.EventCategoryId AND EC.IsHoliday = 1
    WHERE E.IsActive = 1 AND @AttendanceDate BETWEEN E.StartDate AND ISNULL(E.EndDate, E.StartDate)
      AND (E.IsForAllClasses = 1
           OR EXISTS (SELECT 1 FROM SchoolAcad.AcademicCalendarEventClass EVC
                      INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassId = EVC.ClassId
                      WHERE EVC.EventId = E.EventId AND CSA.ClassSectionAllotmentId = @ClassSectionAllotmentId));
    IF @HolidayTitle IS NOT NULL
    BEGIN
        SET @Result = CONCAT('No attendance on ', CONVERT(NVARCHAR(10), @AttendanceDate, 103), ': it is a holiday for this class (',
                             @HolidayCategory, ': ', @HolidayTitle, ').');
        RETURN 1;
    END

    -- FN / AN sessions: [{"StudentId":1,"ForenoonStatus":"P","AfternoonStatus":"O","Remarks":"..."}]
    --   P = present, A = absent, L = leave, O = on duty (away for the school: counts as present).
    -- A row with only AttendanceStatus (older callers) sets both sessions: H = present in the forenoon, absent in the afternoon.
    DECLARE @Sessions TABLE (StudentId INT PRIMARY KEY, Fn CHAR(1), An CHAR(1), Remarks NVARCHAR(500));
    INSERT INTO @Sessions (StudentId, Fn, An, Remarks)
    SELECT J.StudentId,
           COALESCE(J.Fn, CASE J.Day WHEN 'H' THEN 'P' ELSE J.Day END),
           COALESCE(J.An, CASE J.Day WHEN 'H' THEN 'A' ELSE J.Day END),
           NULLIF(LTRIM(RTRIM(J.Remarks)), N'')
    FROM OPENJSON(@AttendanceJson) WITH (StudentId INT '$.StudentId', Fn CHAR(1) '$.ForenoonStatus', An CHAR(1) '$.AfternoonStatus',
                                         Day CHAR(1) '$.AttendanceStatus', Remarks NVARCHAR(500) '$.Remarks') J;

    IF EXISTS (SELECT 1 FROM @Sessions WHERE ISNULL(Fn, '') NOT IN ('P', 'A', 'L', 'O') OR ISNULL(An, '') NOT IN ('P', 'A', 'L', 'O'))
    BEGIN
        SET @Result = 'Each session (FN and AN) must be P (present), A (absent), L (leave) or O (on duty).';
        RETURN 1;
    END

    -- day summary from the two sessions; on duty counts as present
    UPDATE M SET M.AttendanceStatus = CASE WHEN S.Fn IN ('P', 'O') AND S.An IN ('P', 'O') THEN 'P'
                                           WHEN S.Fn IN ('P', 'O') OR S.An IN ('P', 'O') THEN 'H'
                                           WHEN S.Fn = 'L' AND S.An = 'L' THEN 'L'
                                           ELSE 'A' END
    FROM @Marks M INNER JOIN @Sessions S ON S.StudentId = M.StudentId;
    -- a student who joined during the year has no attendance before the joining date
    DECLARE @NotYet NVARCHAR(320);
    SELECT TOP 1 @NotYet = CONCAT(CONCAT_WS(' ', S.FirstName, S.LastName), ' joined on ', CONVERT(NVARCHAR(10), S.AdmissionDate, 103))
    FROM @Marks M INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = M.StudentId
    WHERE S.AdmissionDate > @AttendanceDate;
    IF @NotYet IS NOT NULL
    BEGIN
        SET @Result = CONCAT(@NotYet, ': no attendance can be marked before that date.');
        RETURN 1;
    END

    IF EXISTS (SELECT 1 FROM @Marks M WHERE NOT EXISTS (
                   SELECT 1 FROM SchoolAcad.StudentClassEnrollment E
                   INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = E.StudentId AND S.StudentStatus = N'Active'
                   WHERE E.StudentId = M.StudentId AND E.ClassSectionAllotmentId = @ClassSectionAllotmentId AND E.IsCurrent = 1))
    BEGIN
        SET @Result = 'Some students are not in this class-section.';
        RETURN 1;
    END

    BEGIN TRY
        BEGIN TRAN;

        UPDATE A SET
              A.AttendanceStatus        = M.AttendanceStatus
            , A.ForenoonStatus          = S.Fn
            , A.AfternoonStatus         = S.An
            , A.Remarks                 = S.Remarks
            , A.ClassSectionAllotmentId = @ClassSectionAllotmentId
            , A.ModifiedUserId          = @CreatedUserId
            , A.ModifiedDateTime        = GETDATE()
            , A.LoginId                 = @LoginId
        FROM SchoolAcad.StudentAttendance A
        INNER JOIN @Marks M ON M.StudentId = A.StudentId
        INNER JOIN @Sessions S ON S.StudentId = M.StudentId
        WHERE A.AttendanceDate = @AttendanceDate AND A.PeriodId IS NULL;

        INSERT INTO SchoolAcad.StudentAttendance (AttendanceDate, ClassSectionAllotmentId, StudentId, PeriodId, AttendanceStatus,
                                                  ForenoonStatus, AfternoonStatus, Remarks, CreatedUserId, LoginId)
        SELECT @AttendanceDate, @ClassSectionAllotmentId, M.StudentId, NULL, M.AttendanceStatus, S.Fn, S.An, S.Remarks, @CreatedUserId, @LoginId
        FROM @Marks M
        INNER JOIN @Sessions S ON S.StudentId = M.StudentId
        WHERE NOT EXISTS (SELECT 1 FROM SchoolAcad.StudentAttendance A
                          WHERE A.StudentId = M.StudentId AND A.AttendanceDate = @AttendanceDate AND A.PeriodId IS NULL);

        COMMIT TRAN;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 ROLLBACK TRAN;
        SET @Result = ERROR_MESSAGE();
        RETURN 1;
    END CATCH

    SET @Result = CONCAT('Attendance saved successfully for ', (SELECT COUNT(1) FROM @Marks), ' students.');
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       MergeAdmissionApplication  (only Pending applications can be edited)
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeAdmissionApplication', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeAdmissionApplication AS SELECT 1'
END
GO

ALTER PROCEDURE [SchoolAcad].[MergeAdmissionApplication]
(
      @EditId           INT = 0
    , @AcadYearId       TINYINT
    , @ApplyingClassId  INT
    , @FirstName        NVARCHAR(100)
    , @MiddleName       NVARCHAR(100) = NULL
    , @LastName         NVARCHAR(100) = NULL
    , @Dob              DATE
    , @Gender           NVARCHAR(10)
    , @FatherName       NVARCHAR(100) = NULL
    , @FatherMobileNo   VARCHAR(15) = NULL
    , @MotherName       NVARCHAR(100) = NULL
    , @MotherMobileNo   VARCHAR(15) = NULL
    , @Email            NVARCHAR(150) = NULL
    , @Address          NVARCHAR(500) = NULL
    , @PreviousSchool   NVARCHAR(200) = NULL
    , @CreatedUserId    SMALLINT
    , @LoginId          BIGINT = 0
    , @Result           NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @FirstName = LTRIM(RTRIM(@FirstName));

    IF ISNULL(@FirstName, '') = ''
    BEGIN
        SET @Result = 'Student first name is required.';
        RETURN 1;
    END
    IF @Gender NOT IN (N'Male', N'Female', N'Other')
    BEGIN
        SET @Result = 'Gender must be Male, Female or Other.';
        RETURN 1;
    END
    IF @Dob >= CAST(GETDATE() AS DATE)
    BEGIN
        SET @Result = 'Date of birth must be in the past.';
        RETURN 1;
    END
    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.AcademicYear WHERE AcadYearId = @AcadYearId)
       OR NOT EXISTS (SELECT 1 FROM SchoolAcad.ClassMaster WHERE ClassId = @ApplyingClassId)
    BEGIN
        SET @Result = 'Choose a valid academic year and class.';
        RETURN 1;
    END

    IF @EditId = 0
    BEGIN
        DECLARE @Prefix NVARCHAR(10) = CONCAT('APP', YEAR(GETDATE()), '-');
        DECLARE @Next INT, @ApplicationNo NVARCHAR(30), @Lock INT, @Own BIT = CASE WHEN @@TRANCOUNT = 0 THEN 1 ELSE 0 END;
        BEGIN TRY
            BEGIN TRAN;
            -- admission rush: the number is taken and used under one lock, so people saving at the same moment wait
            -- a few milliseconds for each other instead of getting the same number (and an error)
            EXEC @Lock = sp_getapplock @Resource = N'admission-application-no', @LockMode = N'Exclusive', @LockTimeout = 30000;
            IF @Lock < 0 THROW 50001, 'Many applications are being saved just now. Please press Save again.', 1;

            SET @Next = ISNULL((SELECT MAX(CAST(SUBSTRING(ApplicationNo, LEN(@Prefix) + 1, 10) AS INT))
                                FROM SchoolAcad.AdmissionApplication
                                WHERE ApplicationNo LIKE @Prefix + '%'), 0) + 1;
            -- four digits, and more after 9999
            SET @ApplicationNo = CONCAT(@Prefix, CASE WHEN @Next > 9999 THEN CAST(@Next AS NVARCHAR(10)) ELSE RIGHT(CONCAT('0000', @Next), 4) END);

            INSERT INTO SchoolAcad.AdmissionApplication
                (ApplicationNo, AcadYearId, ApplyingClassId, FirstName, MiddleName, LastName, Dob, Gender, FatherName, FatherMobileNo,
                 MotherName, MotherMobileNo, Email, Address, PreviousSchool, ApplicationStatus, CreatedUserId, LoginId)
            VALUES
                (@ApplicationNo, @AcadYearId, @ApplyingClassId, @FirstName, @MiddleName, @LastName, @Dob, @Gender, @FatherName, @FatherMobileNo,
                 @MotherName, @MotherMobileNo, @Email, @Address, @PreviousSchool, N'Pending', @CreatedUserId, @LoginId);
            COMMIT TRAN;
        END TRY
        BEGIN CATCH
            IF @Own = 1 AND @@TRANCOUNT > 0 ROLLBACK TRAN;
            THROW;
        END CATCH

        SET @Result = CONCAT('Application ', @ApplicationNo, ' saved successfully.');
    END
    ELSE
    BEGIN
        DECLARE @Status NVARCHAR(20) = (SELECT ApplicationStatus FROM SchoolAcad.AdmissionApplication WHERE ApplicationId = @EditId);
        IF @Status IS NULL
        BEGIN
            SET @Result = 'Application record not found.';
            RETURN 1;
        END
        IF @Status <> N'Pending'
        BEGIN
            SET @Result = 'Only pending applications can be edited.';
            RETURN 1;
        END

        UPDATE SchoolAcad.AdmissionApplication SET
              AcadYearId       = @AcadYearId
            , ApplyingClassId  = @ApplyingClassId
            , FirstName        = @FirstName
            , MiddleName       = @MiddleName
            , LastName         = @LastName
            , Dob              = @Dob
            , Gender           = @Gender
            , FatherName       = @FatherName
            , FatherMobileNo   = @FatherMobileNo
            , MotherName       = @MotherName
            , MotherMobileNo   = @MotherMobileNo
            , Email            = @Email
            , Address          = @Address
            , PreviousSchool   = @PreviousSchool
            , ModifiedUserId   = @CreatedUserId
            , ModifiedDateTime = GETDATE()
            , LoginId          = @LoginId
        WHERE ApplicationId = @EditId;

        SET @Result = 'Application updated successfully.';
    END

    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       MergeApplicationReject
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeApplicationReject', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeApplicationReject AS SELECT 1'
END
GO

ALTER PROCEDURE [SchoolAcad].[MergeApplicationReject]
(
      @ApplicationId    INT
    , @StatusRemarks    NVARCHAR(1000) = NULL
    , @CreatedUserId    SMALLINT
    , @LoginId          BIGINT = 0
    , @Result           NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;

    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.AdmissionApplication WHERE ApplicationId = @ApplicationId AND ApplicationStatus = N'Pending')
    BEGIN
        SET @Result = 'Application is not pending.';
        RETURN 1;
    END

    UPDATE SchoolAcad.AdmissionApplication SET
          ApplicationStatus = N'Rejected'
        , StatusRemarks     = @StatusRemarks
        , ModifiedUserId    = @CreatedUserId
        , ModifiedDateTime  = GETDATE()
        , LoginId           = @LoginId
    WHERE ApplicationId = @ApplicationId AND ApplicationStatus = N'Pending';
    IF @@ROWCOUNT = 0      -- admitted by someone else in the meantime
    BEGIN
        SET @Result = 'Application is not pending.';
        RETURN 1;
    END

    SET @Result = 'Application rejected successfully.';
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       MergeStudentAdmission
                                       Approves a pending application: student record + class enrollment
                                       + history row (+ student login when @LoginUserName is given).
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeStudentAdmission', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeStudentAdmission AS SELECT 1'
END
GO

ALTER PROCEDURE [SchoolAcad].[MergeStudentAdmission]
(
      @ApplicationId            INT
    , @ClassSectionAllotmentId  INT
    , @AdmissionDate            DATE = NULL
    , @RollNo                   SMALLINT = NULL
    , @CreateLogin              BIT = 0
    , @PasswordHash             NVARCHAR(200) = NULL    -- hashed by the API
    , @StudentType              NVARCHAR(12) = N'Day Scholar'   -- Day Scholar / Hosteller
    , @CreatedUserId            SMALLINT
    , @LoginId                  BIGINT = 0
    , @AdmissionNo              NVARCHAR(30) = NULL OUTPUT
    , @Result                   NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @AdmissionDate = ISNULL(@AdmissionDate, CAST(GETDATE() AS DATE));

    DECLARE @AcadYearId TINYINT, @ClassId INT, @MaxStrength SMALLINT;
    SELECT @AcadYearId = AcadYearId, @ClassId = ClassId, @MaxStrength = MaxStrength
    FROM SchoolAcad.ClassSectionAllotment WHERE ClassSectionAllotmentId = @ClassSectionAllotmentId AND IsActive = 1;

    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.AdmissionApplication WHERE ApplicationId = @ApplicationId AND ApplicationStatus = N'Pending')
    BEGIN
        SET @Result = 'Application is not pending.';
        RETURN 1;
    END
    IF @ClassId IS NULL
       OR NOT EXISTS (SELECT 1 FROM SchoolAcad.AdmissionApplication
                      WHERE ApplicationId = @ApplicationId AND ApplyingClassId = @ClassId AND AcadYearId = @AcadYearId)
    BEGIN
        SET @Result = 'Pick a section of the class and academic year applied for.';
        RETURN 1;
    END

    DECLARE @Strength INT = (SELECT COUNT(1) FROM SchoolAcad.StudentClassEnrollment E
                             INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = E.StudentId AND S.StudentStatus = N'Active'
                             WHERE E.ClassSectionAllotmentId = @ClassSectionAllotmentId AND E.IsCurrent = 1);
    IF @MaxStrength IS NOT NULL AND @Strength >= @MaxStrength
    BEGIN
        SET @Result = CONCAT('Section is full (', @MaxStrength, ').');
        RETURN 1;
    END
    IF @RollNo IS NOT NULL AND EXISTS (SELECT 1 FROM SchoolAcad.StudentClassEnrollment
                                      WHERE ClassSectionAllotmentId = @ClassSectionAllotmentId AND RollNo = @RollNo AND IsCurrent = 1)
    BEGIN
        SET @Result = CONCAT('Roll number ', @RollNo, ' is already used in this section.');
        RETURN 1;
    END
    IF @CreateLogin = 1 AND ISNULL(@PasswordHash, '') = ''
    BEGIN
        SET @Result = 'A password is needed for the student login.';
        RETURN 1;
    END

    BEGIN TRY
        BEGIN TRAN;

        -- admission rush: one admission at a time (a few milliseconds each). The checks above are made again under the
        -- lock, so two people cannot admit the same child, take the last seat twice or use the same roll number.
        DECLARE @Lock INT, @Refused NVARCHAR(350);
        EXEC @Lock = sp_getapplock @Resource = N'student-admission', @LockMode = N'Exclusive', @LockTimeout = 30000;
        IF @Lock < 0 SET @Refused = 'Many students are being admitted just now. Please try again.';
        ELSE IF NOT EXISTS (SELECT 1 FROM SchoolAcad.AdmissionApplication WITH (UPDLOCK) WHERE ApplicationId = @ApplicationId AND ApplicationStatus = N'Pending')
            SET @Refused = 'Application is not pending.';
        ELSE IF @MaxStrength IS NOT NULL
            AND (SELECT COUNT(1) FROM SchoolAcad.StudentClassEnrollment E
                 INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = E.StudentId AND S.StudentStatus = N'Active'
                 WHERE E.ClassSectionAllotmentId = @ClassSectionAllotmentId AND E.IsCurrent = 1) >= @MaxStrength
            SET @Refused = CONCAT('Section is full (', @MaxStrength, ').');
        ELSE IF @RollNo IS NOT NULL AND EXISTS (SELECT 1 FROM SchoolAcad.StudentClassEnrollment
                                                WHERE ClassSectionAllotmentId = @ClassSectionAllotmentId AND RollNo = @RollNo AND IsCurrent = 1)
            SET @Refused = CONCAT('Roll number ', @RollNo, ' is already used in this section.');
        IF @Refused IS NOT NULL
        BEGIN
            COMMIT TRAN;       -- nothing was written; this only gives the lock back
            SET @Result = @Refused;
            RETURN 1;
        END

        DECLARE @Prefix NVARCHAR(10) = CONCAT('ADM', YEAR(@AdmissionDate), '-');
        DECLARE @Next INT = ISNULL((SELECT MAX(CAST(SUBSTRING(AdmissionNo, LEN(@Prefix) + 1, 10) AS INT))
                                    FROM SchoolAcad.StudAdmnInfo WITH (UPDLOCK, HOLDLOCK)
                                    WHERE AdmissionNo LIKE @Prefix + '%'), 0) + 1;
        SET @AdmissionNo = CONCAT(@Prefix, CASE WHEN @Next > 9999 THEN CAST(@Next AS NVARCHAR(10)) ELSE RIGHT(CONCAT('0000', @Next), 4) END);

        INSERT INTO SchoolAcad.StudAdmnInfo
            (AdmissionNo, AdmissionDate, AdmissionAcadYearId, AdmissionClassId, FirstName, MiddleName, LastName, Dob, Gender,
             FatherName, FatherMobileNo, MotherName, MotherMobileNo, MobileNo, Email, CommunicationAddress, ApplicationId,
             StudentStatus, StudentType, IsActive, CreatedUserId, LoginId)
        SELECT @AdmissionNo, @AdmissionDate, AcadYearId, ApplyingClassId, FirstName, MiddleName, LastName, Dob, Gender,
               FatherName, FatherMobileNo, MotherName, MotherMobileNo, COALESCE(FatherMobileNo, MotherMobileNo), Email, Address, ApplicationId,
               N'Active', CASE WHEN @StudentType = N'Hosteller' THEN N'Hosteller' ELSE N'Day Scholar' END, 1, @CreatedUserId, @LoginId
        FROM SchoolAcad.AdmissionApplication WHERE ApplicationId = @ApplicationId;

        DECLARE @StudentId INT = SCOPE_IDENTITY();

        INSERT INTO SchoolAcad.StudentClassEnrollment (StudentId, AcadYearId, ClassSectionAllotmentId, RollNo, IsCurrent, CreatedUserId, LoginId)
        VALUES (@StudentId, @AcadYearId, @ClassSectionAllotmentId, @RollNo, 1, @CreatedUserId, @LoginId);

        INSERT INTO SchoolAcad.StudentStatusHistory (StudentId, ChangeType, ToClassSectionAllotmentId, ChangeDate, CreatedUserId, LoginId)
        VALUES (@StudentId, N'Admission', @ClassSectionAllotmentId, @AdmissionDate, @CreatedUserId, @LoginId);

        IF @CreateLogin = 1
        BEGIN
            -- The student signs in with the admission number as username.
            INSERT INTO HR.Users (UserName, PasswordHash, DisplayName, Email, MobileNo, RoleId, StudentId, IsActive, CreatedUserId, LoginId)
            SELECT @AdmissionNo, @PasswordHash, CONCAT_WS(' ', FirstName, MiddleName, LastName), Email, MobileNo,
                   (SELECT RoleId FROM HR.RoleMaster WHERE RoleName = N'Student'), StudentId, 1, @CreatedUserId, @LoginId
            FROM SchoolAcad.StudAdmnInfo WHERE StudentId = @StudentId;
        END

        UPDATE SchoolAcad.AdmissionApplication SET
              ApplicationStatus = N'Approved'
            , ModifiedUserId    = @CreatedUserId
            , ModifiedDateTime  = GETDATE()
            , LoginId           = @LoginId
        WHERE ApplicationId = @ApplicationId;

        COMMIT TRAN;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 ROLLBACK TRAN;
        SET @AdmissionNo = NULL;
        SET @Result = ERROR_MESSAGE();
        RETURN 1;
    END CATCH

    SET @Result = CONCAT('Student admitted successfully. Admission No ', @AdmissionNo,
                         CASE WHEN @CreateLogin = 1 THEN CONCAT('. Login username: ', @AdmissionNo) ELSE '' END, '.');
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       MergeStudAdmnInfo  (edit an existing student's personal details)
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeStudAdmnInfo', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeStudAdmnInfo AS SELECT 1'
END
GO

ALTER PROCEDURE [SchoolAcad].[MergeStudAdmnInfo]
(
      @EditId               INT
    , @AdmissionDate        DATE
    , @FirstName            NVARCHAR(100)
    , @MiddleName           NVARCHAR(100) = NULL
    , @LastName             NVARCHAR(100) = NULL
    , @Dob                  DATE
    , @Gender               NVARCHAR(10)
    , @BloodGroup           NVARCHAR(5) = NULL
    , @ReligionId           TINYINT = NULL
    , @CommunityId          TINYINT = NULL
    , @MotherTongue         NVARCHAR(50) = NULL
    , @Nationality          NVARCHAR(50) = N'Indian'
    , @FatherName           NVARCHAR(100) = NULL
    , @FatherMobileNo       VARCHAR(15) = NULL
    , @FatherEmail          NVARCHAR(150) = NULL
    , @FatherOccupation     NVARCHAR(100) = NULL
    , @MotherName           NVARCHAR(100) = NULL
    , @MotherMobileNo       VARCHAR(15) = NULL
    , @MotherEmail          NVARCHAR(150) = NULL
    , @MotherOccupation     NVARCHAR(100) = NULL
    , @GuardianName         NVARCHAR(100) = NULL
    , @GuardianMobileNo     VARCHAR(15) = NULL
    , @GuardianRelation     NVARCHAR(50) = NULL
    , @MobileNo             VARCHAR(15) = NULL
    , @Email                NVARCHAR(150) = NULL
    , @CommunicationAddress NVARCHAR(500) = NULL
    , @StudentAadhaarLast4  CHAR(4) = NULL
    , @StudentType          NVARCHAR(12) = NULL     -- Day Scholar / Hosteller; NULL keeps the current one
    , @CreatedUserId        SMALLINT
    , @LoginId              BIGINT = 0
    , @Result               NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @StudentAadhaarLast4 = NULLIF(LTRIM(RTRIM(@StudentAadhaarLast4)), '');

    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.StudAdmnInfo WHERE StudentId = @EditId)
    BEGIN
        SET @Result = 'Student record not found. New students are added through Student Admission.';
        RETURN 1;
    END
    IF ISNULL(LTRIM(RTRIM(@FirstName)), '') = ''
    BEGIN
        SET @Result = 'Student first name is required.';
        RETURN 1;
    END
    IF @Gender NOT IN (N'Male', N'Female', N'Other')
    BEGIN
        SET @Result = 'Gender must be Male, Female or Other.';
        RETURN 1;
    END
    IF @StudentAadhaarLast4 IS NOT NULL AND (LEN(@StudentAadhaarLast4) <> 4 OR @StudentAadhaarLast4 LIKE '%[^0-9]%')
    BEGIN
        SET @Result = 'Aadhaar last 4 must be 4 digits.';
        RETURN 1;
    END
    SET @StudentType = NULLIF(LTRIM(RTRIM(@StudentType)), N'');
    IF @StudentType IS NOT NULL AND @StudentType NOT IN (N'Day Scholar', N'Hosteller')
    BEGIN
        SET @Result = 'Student type must be Day Scholar or Hosteller.';
        RETURN 1;
    END
    -- a student with a hostel bed stays a Hosteller until the bed is vacated
    IF @StudentType = N'Day Scholar' AND EXISTS (SELECT 1 FROM Hostel.StudentAllocation WHERE StudentId = @EditId AND Status = N'Allocated')
    BEGIN
        SET @Result = 'This student has a hostel bed. Vacate it in Student Room Allocation before making them a Day Scholar.';
        RETURN 1;
    END

    UPDATE SchoolAcad.StudAdmnInfo SET
          AdmissionDate        = @AdmissionDate
        , StudentType          = ISNULL(@StudentType, StudentType)
        , FirstName            = LTRIM(RTRIM(@FirstName))
        , MiddleName           = @MiddleName
        , LastName             = @LastName
        , Dob                  = @Dob
        , Gender               = @Gender
        , BloodGroup           = @BloodGroup
        , ReligionId           = @ReligionId
        , CommunityId          = @CommunityId
        , MotherTongue         = @MotherTongue
        , Nationality          = ISNULL(NULLIF(@Nationality, ''), N'Indian')
        , FatherName           = @FatherName
        , FatherMobileNo       = @FatherMobileNo
        , FatherEmail          = @FatherEmail
        , FatherOccupation     = @FatherOccupation
        , MotherName           = @MotherName
        , MotherMobileNo       = @MotherMobileNo
        , MotherEmail          = @MotherEmail
        , MotherOccupation     = @MotherOccupation
        , GuardianName         = @GuardianName
        , GuardianMobileNo     = @GuardianMobileNo
        , GuardianRelation     = @GuardianRelation
        , MobileNo             = @MobileNo
        , Email                = @Email
        , CommunicationAddress = @CommunicationAddress
        , StudentAadhaarLast4  = @StudentAadhaarLast4
        , ModifiedUserId       = @CreatedUserId
        , ModifiedDateTime     = SYSDATETIME()
        , LoginId              = @LoginId
    WHERE StudentId = @EditId;

    -- keep the student's login name in step
    UPDATE HR.Users SET DisplayName = CONCAT_WS(' ', LTRIM(RTRIM(@FirstName)), @MiddleName, @LastName), Email = @Email, MobileNo = @MobileNo,
                        ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
    WHERE StudentId = @EditId;

    SET @Result = 'Student record updated successfully.';
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       Staff.MergeBasicInfo
                                       Optional login: @CreateLogin = 1 with @LoginUserName + @PasswordHash.
                                       Teaching staff default to the Teacher role.
============================================================================================================*/
IF OBJECT_ID(N'Staff.MergeBasicInfo', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE Staff.MergeBasicInfo AS SELECT 1'
END
GO

ALTER PROCEDURE [Staff].[MergeBasicInfo]
(
      @EditId              INT = 0
    , @FirstName           NVARCHAR(100)
    , @LastName            NVARCHAR(100) = NULL
    , @Gender              NVARCHAR(10)
    , @Dob                 DATE = NULL
    , @DateOfJoining       DATE
    , @StaffType           NVARCHAR(20)
    , @Designation         NVARCHAR(100) = NULL
    , @Department          NVARCHAR(100) = NULL
    , @Qualification       NVARCHAR(200) = NULL
    , @ExperienceYears     DECIMAL(4,1) = NULL
    , @MobileNo            VARCHAR(15) = NULL
    , @Email               NVARCHAR(150) = NULL
    , @BloodGroup          NVARCHAR(5) = NULL
    , @EmergencyContactNo  VARCHAR(15) = NULL
    , @Address             NVARCHAR(500) = NULL
    , @RelievingDate       DATE = NULL
    , @Remarks             NVARCHAR(1000) = NULL
    , @IsActive            BIT
    , @CreateLogin         BIT = 0
    , @LoginUserName       NVARCHAR(50) = NULL
    , @PasswordHash        NVARCHAR(200) = NULL     -- hashed by the API
    , @LoginRoleId         TINYINT = NULL
    , @CreatedUserId       SMALLINT
    , @LoginId             BIGINT = 0
    , @StaffCode           NVARCHAR(20) = NULL OUTPUT
    , @Result              NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @FirstName     = LTRIM(RTRIM(@FirstName));
    SET @LoginUserName = NULLIF(LTRIM(RTRIM(@LoginUserName)), '');

    IF ISNULL(@FirstName, '') = ''
    BEGIN
        SET @Result = 'Staff first name is required.';
        RETURN 1;
    END
    IF @Gender NOT IN (N'Male', N'Female', N'Other')
    BEGIN
        SET @Result = 'Gender must be Male, Female or Other.';
        RETURN 1;
    END
    IF @StaffType NOT IN (N'Teaching', N'Non-Teaching')
    BEGIN
        SET @Result = 'Staff type must be Teaching or Non-Teaching.';
        RETURN 1;
    END
    IF @Dob IS NOT NULL AND @Dob >= @DateOfJoining
    BEGIN
        SET @Result = 'Date of birth must be before date of joining.';
        RETURN 1;
    END
    IF @RelievingDate IS NOT NULL AND @RelievingDate < @DateOfJoining
    BEGIN
        SET @Result = 'Relieving date cannot be before date of joining.';
        RETURN 1;
    END
    IF @ExperienceYears IS NOT NULL AND (@ExperienceYears < 0 OR @ExperienceYears > 60)
    BEGIN
        SET @Result = 'Experience must be between 0 and 60 years.';
        RETURN 1;
    END

    IF @EditId <> 0
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM Staff.BasicInfo WHERE StaffId = @EditId)
        BEGIN
            SET @Result = 'Staff record not found.';
            RETURN 1;
        END
        IF @IsActive = 0 AND EXISTS (SELECT 1 FROM HR.Users WHERE UserId = @CreatedUserId AND StaffId = @EditId)
        BEGIN
            SET @Result = 'You cannot deactivate your own staff record.';
            RETURN 1;
        END
        IF @StaffType = N'Non-Teaching' AND EXISTS (SELECT 1 FROM SchoolAcad.TeacherSubjectAllotment WHERE StaffId = @EditId AND IsActive = 1)
        BEGIN
            SET @Result = 'This staff member has teaching allotments, so the staff type cannot be Non-Teaching.';
            RETURN 1;
        END
    END

    -- login checks (only when the staff member has no login yet)
    DECLARE @HasLogin BIT = CASE WHEN EXISTS (SELECT 1 FROM HR.Users WHERE StaffId = @EditId AND @EditId <> 0) THEN 1 ELSE 0 END;
    IF @CreateLogin = 1 AND @HasLogin = 0
    BEGIN
        IF @LoginUserName IS NULL OR LEN(@LoginUserName) < 3
        BEGIN
            SET @Result = 'Login username must be 3 to 50 characters.';
            RETURN 1;
        END
        IF ISNULL(@PasswordHash, '') = ''
        BEGIN
            SET @Result = 'A password is needed for the login.';
            RETURN 1;
        END
        IF EXISTS (SELECT 1 FROM HR.Users WHERE UserName = @LoginUserName)
        BEGIN
            SET @Result = 'That login username is already taken.';
            RETURN 1;
        END
        IF @LoginRoleId IS NULL AND @StaffType = N'Teaching'
            SET @LoginRoleId = (SELECT RoleId FROM HR.RoleMaster WHERE RoleName = N'Teacher');
        IF @LoginRoleId IS NULL OR NOT EXISTS (SELECT 1 FROM HR.RoleMaster WHERE RoleId = @LoginRoleId AND IsActive = 1)
        BEGIN
            SET @Result = 'Choose a role for the login.';
            RETURN 1;
        END
        IF EXISTS (SELECT 1 FROM HR.RoleMaster WHERE RoleId = @LoginRoleId AND RoleName = N'Student')
        BEGIN
            SET @Result = 'Staff logins cannot use the Student role.';
            RETURN 1;
        END
    END

    BEGIN TRY
        BEGIN TRAN;

        DECLARE @StaffId INT = @EditId;

        IF @EditId = 0
        BEGIN
            DECLARE @Next INT = ISNULL((SELECT MAX(CAST(SUBSTRING(StaffCode, 4, 10) AS INT)) FROM Staff.BasicInfo WITH (UPDLOCK, HOLDLOCK)
                                        WHERE StaffCode LIKE 'STF%' AND ISNUMERIC(SUBSTRING(StaffCode, 4, 10)) = 1), 0) + 1;
            SET @StaffCode = CONCAT('STF', RIGHT(CONCAT('0000', @Next), 4));

            INSERT INTO Staff.BasicInfo
                (StaffCode, FirstName, LastName, Gender, Dob, DateOfJoining, StaffType, Designation, Department, Qualification,
                 ExperienceYears, MobileNo, Email, BloodGroup, EmergencyContactNo, Address, RelievingDate, Remarks, IsActive, CreatedUserId, LoginId)
            VALUES
                (@StaffCode, @FirstName, @LastName, @Gender, @Dob, @DateOfJoining, @StaffType, @Designation, @Department, @Qualification,
                 @ExperienceYears, @MobileNo, @Email, @BloodGroup, @EmergencyContactNo, @Address, @RelievingDate, @Remarks, @IsActive, @CreatedUserId, @LoginId);

            SET @StaffId = SCOPE_IDENTITY();
        END
        ELSE
        BEGIN
            UPDATE Staff.BasicInfo SET
                  FirstName          = @FirstName
                , LastName           = @LastName
                , Gender             = @Gender
                , Dob                = @Dob
                , DateOfJoining      = @DateOfJoining
                , StaffType          = @StaffType
                , Designation        = @Designation
                , Department         = @Department
                , Qualification      = @Qualification
                , ExperienceYears    = @ExperienceYears
                , MobileNo           = @MobileNo
                , Email              = @Email
                , BloodGroup         = @BloodGroup
                , EmergencyContactNo = @EmergencyContactNo
                , Address            = @Address
                , RelievingDate      = @RelievingDate
                , Remarks            = @Remarks
                , IsActive           = @IsActive
                , ModifiedUserId     = @CreatedUserId
                , ModifiedDateTime   = GETDATE()
                , LoginId            = @LoginId
            WHERE StaffId = @EditId;

            SET @StaffCode = (SELECT StaffCode FROM Staff.BasicInfo WHERE StaffId = @EditId);

            -- the login follows the staff record: name, email, mobile and active status
            UPDATE HR.Users SET
                  DisplayName      = CONCAT_WS(' ', @FirstName, @LastName)
                , Email            = @Email
                , MobileNo         = @MobileNo
                , IsActive         = @IsActive
                , ModifiedUserId   = @CreatedUserId
                , ModifiedDateTime = GETDATE()
                , LoginId          = @LoginId
            WHERE StaffId = @EditId;
        END

        IF @CreateLogin = 1 AND @HasLogin = 0
        BEGIN
            INSERT INTO HR.Users (UserName, PasswordHash, DisplayName, Email, MobileNo, RoleId, StaffId, IsActive, CreatedUserId, LoginId)
            VALUES (@LoginUserName, @PasswordHash, CONCAT_WS(' ', @FirstName, @LastName), @Email, @MobileNo, @LoginRoleId, @StaffId, @IsActive, @CreatedUserId, @LoginId);
        END

        COMMIT TRAN;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 ROLLBACK TRAN;
        SET @Result = ERROR_MESSAGE();
        RETURN 1;
    END CATCH

    SET @Result = CONCAT(CONCAT_WS(' ', @FirstName, @LastName), ' (', @StaffCode, ') ',
                         CASE WHEN @EditId = 0 THEN 'saved' ELSE 'updated' END, ' successfully',
                         CASE WHEN @CreateLogin = 1 AND @HasLogin = 0 THEN CONCAT('. Login created: ', @LoginUserName) ELSE '' END, '.');
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       MergeSubjectComponentMapping
                                       (e.g. Computer -> Theory 70 + Practical 20 + Project 10)
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeSubjectComponentMapping', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeSubjectComponentMapping AS SELECT 1'
END
GO

ALTER PROCEDURE [SchoolAcad].[MergeSubjectComponentMapping]
(
      @EditId           INT = 0
    , @SubjectId        INT
    , @SubjectTypeId    TINYINT
    , @MaxMarks         DECIMAL(6,2) = NULL
    , @PassMarks        DECIMAL(6,2) = NULL
    , @DisplayOrder     INT = 1
    , @IsActive         BIT
    , @CreatedUserId    SMALLINT
    , @LoginId          BIGINT = 0
    , @Result           NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;

    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.SubjectMaster WHERE SubjectId = @SubjectId)
    BEGIN
        SET @Result = 'The specified Subject does not exist.';
        RETURN 1;
    END
    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.SubjectMaster WHERE SubjectId = @SubjectId AND HasComponents = 1)
    BEGIN
        SET @Result = 'Tick "Has components" for this subject in Subject master first.';
        RETURN 1;
    END
    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.SubjectTypeMaster WHERE SubjectTypeId = @SubjectTypeId)
    BEGIN
        SET @Result = 'The specified Subject Type does not exist.';
        RETURN 1;
    END
    IF @MaxMarks IS NOT NULL AND @MaxMarks <= 0
    BEGIN
        SET @Result = 'Max marks must be greater than zero.';
        RETURN 1;
    END
    IF @PassMarks IS NOT NULL AND (@PassMarks < 0 OR (@MaxMarks IS NOT NULL AND @PassMarks > @MaxMarks))
    BEGIN
        SET @Result = 'Pass marks must be between 0 and the max marks.';
        RETURN 1;
    END
    IF EXISTS (SELECT 1 FROM SchoolAcad.SubjectComponentMapping
               WHERE SubjectId = @SubjectId AND SubjectTypeId = @SubjectTypeId AND SubjectComponentId <> @EditId)
    BEGIN
        SET @Result = 'This Subject Type is already mapped to the Subject.';
        RETURN 1;
    END

    IF @EditId = 0
    BEGIN
        INSERT INTO SchoolAcad.SubjectComponentMapping
            (SubjectId, SubjectTypeId, MaxMarks, PassMarks, DisplayOrder, IsActive, CreatedUserId, LoginId)
        VALUES
            (@SubjectId, @SubjectTypeId, @MaxMarks, @PassMarks, @DisplayOrder, @IsActive, @CreatedUserId, @LoginId);

        SET @Result = 'Subject component saved successfully.';
    END
    ELSE
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM SchoolAcad.SubjectComponentMapping WHERE SubjectComponentId = @EditId)
        BEGIN
            SET @Result = 'Subject component record not found.';
            RETURN 1;
        END

        UPDATE SchoolAcad.SubjectComponentMapping SET
            SubjectId        = @SubjectId,
            SubjectTypeId    = @SubjectTypeId,
            MaxMarks         = @MaxMarks,
            PassMarks        = @PassMarks,
            DisplayOrder     = @DisplayOrder,
            IsActive         = @IsActive,
            ModifiedUserId   = @CreatedUserId,
            ModifiedDateTime = GETDATE(),
            LoginId          = @LoginId
        WHERE SubjectComponentId = @EditId;

        SET @Result = 'Subject component updated successfully.';
    END

    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       MergeElectiveGroupMaster  (e.g. 'Second Language')
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeElectiveGroupMaster', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeElectiveGroupMaster AS SELECT 1'
END
GO

ALTER PROCEDURE [SchoolAcad].[MergeElectiveGroupMaster]
(
      @EditId           INT = 0
    , @GroupName        NVARCHAR(100)
    , @Remarks          NVARCHAR(1000) = NULL
    , @IsActive         BIT
    , @CreatedUserId    SMALLINT
    , @LoginId          BIGINT = 0
    , @Result           NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @GroupName = LTRIM(RTRIM(@GroupName));

    IF ISNULL(@GroupName, '') = ''
    BEGIN
        SET @Result = 'Group name is required.';
        RETURN 1;
    END
    IF EXISTS (SELECT 1 FROM SchoolAcad.ElectiveGroupMaster WHERE GroupName = @GroupName AND ElectiveGroupId <> @EditId)
    BEGIN
        SET @Result = 'The specified Elective Group already exists.';
        RETURN 1;
    END

    IF @EditId = 0
    BEGIN
        INSERT INTO SchoolAcad.ElectiveGroupMaster (GroupName, Remarks, IsActive, CreatedUserId, LoginId)
        VALUES (@GroupName, @Remarks, @IsActive, @CreatedUserId, @LoginId);

        SET @Result = 'Elective Group saved successfully.';
    END
    ELSE
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM SchoolAcad.ElectiveGroupMaster WHERE ElectiveGroupId = @EditId)
        BEGIN
            SET @Result = 'Elective Group record not found.';
            RETURN 1;
        END
        IF @IsActive = 0 AND EXISTS (SELECT 1 FROM SchoolAcad.ClassSubjectAllotment WHERE ElectiveGroupId = @EditId AND IsActive = 1)
        BEGIN
            SET @Result = 'This group is allotted to a class in Class-Subject Allocation. Remove it there first.';
            RETURN 1;
        END

        UPDATE SchoolAcad.ElectiveGroupMaster SET
            GroupName        = @GroupName,
            Remarks          = @Remarks,
            IsActive         = @IsActive,
            ModifiedUserId   = @CreatedUserId,
            ModifiedDateTime = GETDATE(),
            LoginId          = @LoginId
        WHERE ElectiveGroupId = @EditId;

        SET @Result = 'Elective Group updated successfully.';
    END

    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       MergeElectiveGroupSubject
                                       (add Tamil / Hindi / French as options under 'Second Language')
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeElectiveGroupSubject', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeElectiveGroupSubject AS SELECT 1'
END
GO

ALTER PROCEDURE [SchoolAcad].[MergeElectiveGroupSubject]
(
      @EditId           INT = 0
    , @ElectiveGroupId  INT
    , @SubjectId        INT
    , @IsActive         BIT
    , @CreatedUserId    SMALLINT
    , @LoginId          BIGINT = 0
    , @Result           NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;

    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.ElectiveGroupMaster WHERE ElectiveGroupId = @ElectiveGroupId)
    BEGIN
        SET @Result = 'The specified Elective Group does not exist.';
        RETURN 1;
    END
    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.SubjectMaster WHERE SubjectId = @SubjectId AND IsElective = 1)
    BEGIN
        SET @Result = 'Only subjects marked "Elective" in Subject master can be options of a group.';
        RETURN 1;
    END
    IF EXISTS (SELECT 1 FROM SchoolAcad.ElectiveGroupSubject
               WHERE ElectiveGroupId = @ElectiveGroupId AND SubjectId = @SubjectId AND ElectiveGroupSubjectId <> @EditId)
    BEGIN
        SET @Result = 'This Subject is already an option in the Elective Group.';
        RETURN 1;
    END

    IF @EditId = 0
    BEGIN
        INSERT INTO SchoolAcad.ElectiveGroupSubject (ElectiveGroupId, SubjectId, IsActive, CreatedUserId, LoginId)
        VALUES (@ElectiveGroupId, @SubjectId, @IsActive, @CreatedUserId, @LoginId);

        SET @Result = 'Subject added to Elective Group successfully.';
    END
    ELSE
    BEGIN
        DECLARE @OldGroup INT, @OldSubject INT;
        SELECT @OldGroup = ElectiveGroupId, @OldSubject = SubjectId FROM SchoolAcad.ElectiveGroupSubject WHERE ElectiveGroupSubjectId = @EditId;
        IF @OldGroup IS NULL
        BEGIN
            SET @Result = 'Elective Group option record not found.';
            RETURN 1;
        END

        -- students on this option would be left pointing at a subject that is no longer offered
        IF (@IsActive = 0 OR @OldGroup <> @ElectiveGroupId OR @OldSubject <> @SubjectId)
           AND EXISTS (SELECT 1 FROM SchoolAcad.StudentElectiveSubjectMapping
                       WHERE ElectiveGroupId = @OldGroup AND SubjectId = @OldSubject AND IsActive = 1)
        BEGIN
            SET @Result = 'Students have chosen this option. Move them to another option in Student Elective Subject Mapping first.';
            RETURN 1;
        END

        UPDATE SchoolAcad.ElectiveGroupSubject SET
            ElectiveGroupId  = @ElectiveGroupId,
            SubjectId        = @SubjectId,
            IsActive         = @IsActive,
            ModifiedUserId   = @CreatedUserId,
            ModifiedDateTime = GETDATE(),
            LoginId          = @LoginId
        WHERE ElectiveGroupSubjectId = @EditId;

        SET @Result = 'Elective Group option updated successfully.';
    END

    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       MergeStudentElectiveSubjectMapping
                                       One student, one group. Keyed on (AcadYearId, StudentId, ElectiveGroupId):
                                       changing the choice UPDATES the student's single row for the group, so a
                                       student is never on two options of the same group.
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeStudentElectiveSubjectMapping', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeStudentElectiveSubjectMapping AS SELECT 1'
END
GO

ALTER PROCEDURE [SchoolAcad].[MergeStudentElectiveSubjectMapping]
(
      @AcadYearId       TINYINT
    , @ClassId          INT
    , @StudentId        INT
    , @ElectiveGroupId  INT
    , @SubjectId        INT              -- the subject being chosen NOW, e.g. Hindi
    , @Remarks          NVARCHAR(1000) = NULL
    , @CreatedUserId    SMALLINT
    , @LoginId          BIGINT = 0
    , @Result           NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;

    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.ElectiveGroupSubject
                   WHERE ElectiveGroupId = @ElectiveGroupId AND SubjectId = @SubjectId AND IsActive = 1)
    BEGIN
        SET @Result = 'The specified Subject does not belong to this Elective Group.';
        RETURN 1;
    END
    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.ClassSubjectAllotment
                   WHERE AcadYearId = @AcadYearId AND ClassId = @ClassId AND ElectiveGroupId = @ElectiveGroupId AND IsActive = 1)
    BEGIN
        SET @Result = 'This Elective Group is not allotted to the class for this year (Class-Subject Allocation).';
        RETURN 1;
    END
    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.StudentClassEnrollment E
                   INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = E.ClassSectionAllotmentId
                   WHERE E.StudentId = @StudentId AND E.AcadYearId = @AcadYearId AND CSA.ClassId = @ClassId AND E.IsCurrent = 1)
    BEGIN
        SET @Result = 'The student is not in this class for this year.';
        RETURN 1;
    END

    DECLARE @ExistingId INT = (SELECT StudentElectiveMapId FROM SchoolAcad.StudentElectiveSubjectMapping
                               WHERE AcadYearId = @AcadYearId AND StudentId = @StudentId AND ElectiveGroupId = @ElectiveGroupId);

    IF @ExistingId IS NULL
    BEGIN
        INSERT INTO SchoolAcad.StudentElectiveSubjectMapping
            (AcadYearId, ClassId, StudentId, ElectiveGroupId, SubjectId, Remarks, CreatedUserId, LoginId)
        VALUES
            (@AcadYearId, @ClassId, @StudentId, @ElectiveGroupId, @SubjectId, @Remarks, @CreatedUserId, @LoginId);

        SET @Result = 'Elective subject allotted successfully.';
    END
    ELSE
    BEGIN
        UPDATE SchoolAcad.StudentElectiveSubjectMapping
        SET
              ClassId          = @ClassId
            , SubjectId        = @SubjectId
            , Remarks          = @Remarks
            , IsActive         = 1
            , ModifiedUserId   = @CreatedUserId
            , ModifiedDateTime = GETDATE()
            , LoginId          = @LoginId
        WHERE StudentElectiveMapId = @ExistingId;

        SET @Result = 'Elective subject changed successfully.';
    END

    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       MergeStudentElectiveBulk
                                       Saves a whole class-section's choices for one group in one call.
  @ChoicesJson = [{"StudentId":1,"SubjectId":5}, {"StudentId":2,"SubjectId":null}, ...]
  SubjectId NULL clears the student's choice (row set inactive). Same one-row-per-group rule as above.
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeStudentElectiveBulk', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeStudentElectiveBulk AS SELECT 1'
END
GO

ALTER PROCEDURE [SchoolAcad].[MergeStudentElectiveBulk]
(
      @ClassSectionAllotmentId INT
    , @ElectiveGroupId         INT
    , @ChoicesJson             NVARCHAR(MAX)
    , @CreatedUserId           SMALLINT
    , @LoginId                 BIGINT = 0
    , @Result                  NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @AcadYearId TINYINT, @ClassId INT;
    SELECT @AcadYearId = AcadYearId, @ClassId = ClassId
    FROM SchoolAcad.ClassSectionAllotment WHERE ClassSectionAllotmentId = @ClassSectionAllotmentId;

    IF @ClassId IS NULL
    BEGIN
        SET @Result = 'The specified Class-Section does not exist.';
        RETURN 1;
    END
    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.ClassSubjectAllotment
                   WHERE AcadYearId = @AcadYearId AND ClassId = @ClassId AND ElectiveGroupId = @ElectiveGroupId AND IsActive = 1)
    BEGIN
        SET @Result = 'This Elective Group is not allotted to the class for this year (Class-Subject Allocation).';
        RETURN 1;
    END
    IF ISJSON(@ChoicesJson) <> 1
    BEGIN
        SET @Result = 'Choice list is not valid.';
        RETURN 1;
    END

    DECLARE @C TABLE (StudentId INT PRIMARY KEY, SubjectId INT NULL);
    INSERT INTO @C (StudentId, SubjectId)
    SELECT StudentId, SubjectId FROM OPENJSON(@ChoicesJson) WITH (StudentId INT '$.StudentId', SubjectId INT '$.SubjectId');

    IF EXISTS (SELECT 1 FROM @C C WHERE C.SubjectId IS NOT NULL AND NOT EXISTS (
                   SELECT 1 FROM SchoolAcad.ElectiveGroupSubject EGS
                   WHERE EGS.ElectiveGroupId = @ElectiveGroupId AND EGS.SubjectId = C.SubjectId AND EGS.IsActive = 1))
    BEGIN
        SET @Result = 'Some chosen subjects are not options of this Elective Group.';
        RETURN 1;
    END
    IF EXISTS (SELECT 1 FROM @C C WHERE NOT EXISTS (
                   SELECT 1 FROM SchoolAcad.StudentClassEnrollment E
                   WHERE E.StudentId = C.StudentId AND E.ClassSectionAllotmentId = @ClassSectionAllotmentId AND E.IsCurrent = 1))
    BEGIN
        SET @Result = 'Some students are not in this class-section.';
        RETURN 1;
    END

    DECLARE @Changed INT = 0, @Added INT = 0, @Cleared INT = 0;

    BEGIN TRY
        BEGIN TRAN;

        -- change existing choices (including re-activating a cleared one)
        UPDATE M SET
              M.ClassId          = @ClassId
            , M.SubjectId        = C.SubjectId
            , M.IsActive         = 1
            , M.ModifiedUserId   = @CreatedUserId
            , M.ModifiedDateTime = GETDATE()
            , M.LoginId          = @LoginId
        FROM SchoolAcad.StudentElectiveSubjectMapping M
        INNER JOIN @C C ON C.StudentId = M.StudentId
        WHERE M.AcadYearId = @AcadYearId AND M.ElectiveGroupId = @ElectiveGroupId AND C.SubjectId IS NOT NULL
          AND (M.SubjectId <> C.SubjectId OR M.IsActive = 0);
        SET @Changed = @@ROWCOUNT;

        -- first choice
        INSERT INTO SchoolAcad.StudentElectiveSubjectMapping (AcadYearId, ClassId, StudentId, ElectiveGroupId, SubjectId, CreatedUserId, LoginId)
        SELECT @AcadYearId, @ClassId, C.StudentId, @ElectiveGroupId, C.SubjectId, @CreatedUserId, @LoginId
        FROM @C C
        WHERE C.SubjectId IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM SchoolAcad.StudentElectiveSubjectMapping M
                          WHERE M.AcadYearId = @AcadYearId AND M.StudentId = C.StudentId AND M.ElectiveGroupId = @ElectiveGroupId);
        SET @Added = @@ROWCOUNT;

        -- cleared choices
        UPDATE M SET M.IsActive = 0, M.ModifiedUserId = @CreatedUserId, M.ModifiedDateTime = GETDATE(), M.LoginId = @LoginId
        FROM SchoolAcad.StudentElectiveSubjectMapping M
        INNER JOIN @C C ON C.StudentId = M.StudentId
        WHERE M.AcadYearId = @AcadYearId AND M.ElectiveGroupId = @ElectiveGroupId AND C.SubjectId IS NULL AND M.IsActive = 1;
        SET @Cleared = @@ROWCOUNT;

        COMMIT TRAN;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 ROLLBACK TRAN;
        SET @Result = ERROR_MESSAGE();
        RETURN 1;
    END CATCH

    SET @Result = CONCAT('Elective choices saved successfully: ', @Added, ' new, ', @Changed, ' changed, ', @Cleared, ' cleared.');
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       MergeLessonPlan  (create / edit; only Draft or Rejected plans can change)
  @ActingStaffId: set by the API for teachers, so they can only plan for themselves.
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeLessonPlan', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeLessonPlan AS SELECT 1'
END
GO

ALTER PROCEDURE [SchoolAcad].[MergeLessonPlan]
(
      @EditId             INT = 0
    , @AcadYearId         TINYINT = NULL          -- NULL = the active year
    , @ClassId            INT
    , @SubjectId          INT
    , @TeacherStaffId     INT = NULL
    , @UnitName           NVARCHAR(100) = NULL
    , @TopicTitle         NVARCHAR(200)
    , @Objectives         NVARCHAR(2000) = NULL
    , @TeachingMethod     NVARCHAR(1000) = NULL
    , @ResourcesRequired  NVARCHAR(1000) = NULL
    , @AssessmentPlan     NVARCHAR(1000) = NULL
    , @PlannedStartDate   DATE
    , @PlannedEndDate     DATE
    , @PeriodsRequired    TINYINT = NULL
    , @Remarks            NVARCHAR(1000) = NULL
    , @ActingStaffId      INT = NULL
    , @CreatedUserId      SMALLINT
    , @LoginId            BIGINT = 0
    , @Result             NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @TopicTitle = LTRIM(RTRIM(@TopicTitle));
    IF @ActingStaffId IS NOT NULL SET @TeacherStaffId = @ActingStaffId;
    IF @AcadYearId IS NULL SET @AcadYearId = (SELECT TOP 1 AcadYearId FROM SchoolAcad.AcademicYear WHERE IsActive = 1 ORDER BY FromDate DESC);

    DECLARE @FromDate DATE, @ToDate DATE;
    SELECT @FromDate = FromDate, @ToDate = ToDate FROM SchoolAcad.AcademicYear WHERE AcadYearId = @AcadYearId;

    IF @FromDate IS NULL
    BEGIN
        SET @Result = 'No active academic year.';
        RETURN 1;
    END
    IF @TeacherStaffId IS NULL
    BEGIN
        SET @Result = 'Choose the teacher.';
        RETURN 1;
    END
    IF ISNULL(@TopicTitle, '') = ''
    BEGIN
        SET @Result = 'Topic is required.';
        RETURN 1;
    END
    IF @PlannedEndDate < @PlannedStartDate
    BEGIN
        SET @Result = 'Planned end date cannot be before the start date.';
        RETURN 1;
    END
    IF @PlannedStartDate < @FromDate OR @PlannedEndDate > @ToDate
    BEGIN
        SET @Result = 'Planned dates must be inside the academic year.';
        RETURN 1;
    END
    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.TeacherSubjectAllotment TSA
                   INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = TSA.ClassSectionAllotmentId
                   WHERE TSA.StaffId = @TeacherStaffId AND TSA.SubjectId = @SubjectId AND TSA.IsActive = 1
                     AND CSA.ClassId = @ClassId AND CSA.AcadYearId = @AcadYearId)
    BEGIN
        SET @Result = 'The teacher does not teach this subject in this class (Teacher-Subject Allotment).';
        RETURN 1;
    END

    IF @EditId = 0
    BEGIN
        INSERT INTO SchoolAcad.LessonPlan
            (AcadYearId, ClassId, SubjectId, TeacherStaffId, UnitName, TopicTitle, Objectives, TeachingMethod, ResourcesRequired,
             AssessmentPlan, PlannedStartDate, PlannedEndDate, PeriodsRequired, PlanStatus, Remarks, CreatedUserId, LoginId)
        VALUES
            (@AcadYearId, @ClassId, @SubjectId, @TeacherStaffId, @UnitName, @TopicTitle, @Objectives, @TeachingMethod, @ResourcesRequired,
             @AssessmentPlan, @PlannedStartDate, @PlannedEndDate, @PeriodsRequired, 'Draft', @Remarks, @CreatedUserId, @LoginId);

        SET @Result = 'Lesson plan saved successfully as Draft.';
    END
    ELSE
    BEGIN
        DECLARE @Status NVARCHAR(20), @Owner INT;
        SELECT @Status = PlanStatus, @Owner = TeacherStaffId FROM SchoolAcad.LessonPlan WHERE LessonPlanId = @EditId AND IsActive = 1;
        IF @Status IS NULL
        BEGIN
            SET @Result = 'Lesson plan record not found.';
            RETURN 1;
        END
        IF @ActingStaffId IS NOT NULL AND @Owner <> @ActingStaffId
        BEGIN
            SET @Result = 'You can change only your own lesson plans.';
            RETURN 1;
        END
        IF @Status NOT IN ('Draft', 'Rejected')
        BEGIN
            SET @Result = CONCAT('A ', @Status, ' lesson plan cannot be edited.');
            RETURN 1;
        END

        UPDATE SchoolAcad.LessonPlan SET
              AcadYearId        = @AcadYearId
            , ClassId           = @ClassId
            , SubjectId         = @SubjectId
            , TeacherStaffId    = @TeacherStaffId
            , UnitName          = @UnitName
            , TopicTitle        = @TopicTitle
            , Objectives        = @Objectives
            , TeachingMethod    = @TeachingMethod
            , ResourcesRequired = @ResourcesRequired
            , AssessmentPlan    = @AssessmentPlan
            , PlannedStartDate  = @PlannedStartDate
            , PlannedEndDate    = @PlannedEndDate
            , PeriodsRequired   = @PeriodsRequired
            , PlanStatus        = 'Draft'
            , Remarks           = @Remarks
            , ModifiedUserId    = @CreatedUserId
            , ModifiedDateTime  = GETDATE()
            , LoginId           = @LoginId
        WHERE LessonPlanId = @EditId;

        SET @Result = 'Lesson plan updated successfully (Draft).';
    END

    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       MergeLessonPlanStatus
  @Action: Submit | Withdraw | Approve | Reject | Complete | Remove
  Draft -> Submitted -> Approved -> Completed;  Submitted -> Rejected -> (edit) -> Draft;  Submitted -> Withdraw -> Draft
  @CanApprove = 1 for reviewers (set by the API). Nobody approves their own plan.
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeLessonPlanStatus', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeLessonPlanStatus AS SELECT 1'
END
GO

ALTER PROCEDURE [SchoolAcad].[MergeLessonPlanStatus]
(
      @LessonPlanId          INT
    , @Action                NVARCHAR(20)
    , @ReviewRemarks         NVARCHAR(1000) = NULL
    , @ActualCompletionDate  DATE = NULL
    , @ActingStaffId         INT = NULL
    , @CanApprove            BIT = 0
    , @CreatedUserId         SMALLINT
    , @LoginId               BIGINT = 0
    , @Result                NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @Status NVARCHAR(20), @Owner INT, @Start DATE;
    SELECT @Status = PlanStatus, @Owner = TeacherStaffId, @Start = PlannedStartDate
    FROM SchoolAcad.LessonPlan WHERE LessonPlanId = @LessonPlanId AND IsActive = 1;

    IF @Status IS NULL
    BEGIN
        SET @Result = 'Lesson plan record not found.';
        RETURN 1;
    END

    DECLARE @IsOwner BIT = CASE WHEN @ActingStaffId IS NULL OR @ActingStaffId = @Owner THEN 1 ELSE 0 END;
    SET @ReviewRemarks = NULLIF(LTRIM(RTRIM(@ReviewRemarks)), '');

    IF @Action IN ('Submit', 'Withdraw', 'Complete', 'Remove') AND @IsOwner = 0
    BEGIN
        SET @Result = 'You can change only your own lesson plans.';
        RETURN 1;
    END

    IF @Action = 'Submit'
    BEGIN
        IF @Status NOT IN ('Draft', 'Rejected')
        BEGIN
            SET @Result = 'Only Draft or Rejected plans can be submitted.';
            RETURN 1;
        END
        UPDATE SchoolAcad.LessonPlan SET PlanStatus = 'Submitted', SubmittedDateTime = GETDATE(),
               ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE LessonPlanId = @LessonPlanId;
        SET @Result = 'Lesson plan submitted for approval successfully.';
    END
    ELSE IF @Action = 'Withdraw'
    BEGIN
        IF @Status <> 'Submitted'
        BEGIN
            SET @Result = 'Only a Submitted plan can be withdrawn.';
            RETURN 1;
        END
        UPDATE SchoolAcad.LessonPlan SET PlanStatus = 'Draft', ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE LessonPlanId = @LessonPlanId;
        SET @Result = 'Lesson plan withdrawn to Draft successfully.';
    END
    ELSE IF @Action IN ('Approve', 'Reject')
    BEGIN
        IF @CanApprove = 0
        BEGIN
            SET @Result = 'You do not have rights to approve lesson plans.';
            RETURN 1;
        END
        IF @Status <> 'Submitted'
        BEGIN
            SET @Result = 'Only Submitted plans can be approved or rejected.';
            RETURN 1;
        END
        IF EXISTS (SELECT 1 FROM HR.Users WHERE UserId = @CreatedUserId AND StaffId = @Owner)
        BEGIN
            SET @Result = 'You cannot review your own lesson plan.';
            RETURN 1;
        END
        IF @Action = 'Reject' AND @ReviewRemarks IS NULL
        BEGIN
            SET @Result = 'Give a reason when rejecting a lesson plan.';
            RETURN 1;
        END
        UPDATE SchoolAcad.LessonPlan SET
              PlanStatus       = CASE WHEN @Action = 'Approve' THEN 'Approved' ELSE 'Rejected' END
            , ApprovedUserId   = @CreatedUserId
            , ApprovedDateTime = GETDATE()
            , ReviewRemarks    = @ReviewRemarks
            , ModifiedUserId   = @CreatedUserId
            , ModifiedDateTime = GETDATE()
            , LoginId          = @LoginId
        WHERE LessonPlanId = @LessonPlanId;
        SET @Result = CASE WHEN @Action = 'Approve' THEN 'Lesson plan approved successfully.' ELSE 'Lesson plan rejected successfully.' END;
    END
    ELSE IF @Action = 'Complete'
    BEGIN
        SET @ActualCompletionDate = ISNULL(@ActualCompletionDate, CAST(GETDATE() AS DATE));
        IF @Status <> 'Approved'
        BEGIN
            SET @Result = 'Only Approved plans can be marked completed.';
            RETURN 1;
        END
        IF @ActualCompletionDate > CAST(GETDATE() AS DATE) OR @ActualCompletionDate < @Start
        BEGIN
            SET @Result = 'Completion date must be between the planned start date and today.';
            RETURN 1;
        END
        UPDATE SchoolAcad.LessonPlan SET PlanStatus = 'Completed', ActualCompletionDate = @ActualCompletionDate,
               ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE LessonPlanId = @LessonPlanId;
        SET @Result = 'Lesson plan marked completed successfully.';
    END
    ELSE IF @Action = 'Remove'
    BEGIN
        IF @Status NOT IN ('Draft', 'Rejected')
        BEGIN
            SET @Result = 'Only Draft or Rejected plans can be removed.';
            RETURN 1;
        END
        IF EXISTS (SELECT 1 FROM SchoolAcad.Homework WHERE LessonPlanId = @LessonPlanId AND IsActive = 1)
        BEGIN
            SET @Result = 'Homework is linked to this plan, so it cannot be removed.';
            RETURN 1;
        END
        UPDATE SchoolAcad.LessonPlan SET IsActive = 0, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE LessonPlanId = @LessonPlanId;
        SET @Result = 'Lesson plan removed successfully.';
    END
    ELSE
    BEGIN
        SET @Result = 'Unknown action.';
        RETURN 1;
    END

    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       MergeHomework
  Publishing gives the homework to every current student of the class-section. For an ELECTIVE subject only
  students whose StudentElectiveSubjectMapping is that subject get it.
  Once any student has submitted, the class-section / subject cannot change and it cannot be unpublished.
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeHomework', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeHomework AS SELECT 1'
END
GO

ALTER PROCEDURE [SchoolAcad].[MergeHomework]
(
      @EditId                   INT = 0
    , @ClassSectionAllotmentId  INT
    , @SubjectId                INT
    , @StaffId                  INT = NULL
    , @LessonPlanId             INT = NULL
    , @Title                    NVARCHAR(200)
    , @Description              NVARCHAR(2000) = NULL
    , @AssignedDate             DATE = NULL
    , @DueDate                  DATE
    , @MaxMarks                 DECIMAL(6,2) = NULL
    , @AttachmentPath           NVARCHAR(500) = NULL
    , @IsPublished              BIT = 0
    , @IsActive                 BIT = 1
    , @ActingStaffId            INT = NULL
    , @CreatedUserId            SMALLINT
    , @LoginId                  BIGINT = 0
    , @Result                   NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @Title = LTRIM(RTRIM(@Title));
    SET @AssignedDate = ISNULL(@AssignedDate, CAST(GETDATE() AS DATE));
    IF @ActingStaffId IS NOT NULL SET @StaffId = @ActingStaffId;

    DECLARE @AcadYearId TINYINT, @ClassId INT, @FromDate DATE, @ToDate DATE;
    SELECT @AcadYearId = CSA.AcadYearId, @ClassId = CSA.ClassId, @FromDate = AY.FromDate, @ToDate = AY.ToDate
    FROM SchoolAcad.ClassSectionAllotment CSA
    INNER JOIN SchoolAcad.AcademicYear AY ON AY.AcadYearId = CSA.AcadYearId
    WHERE CSA.ClassSectionAllotmentId = @ClassSectionAllotmentId;

    IF @ClassId IS NULL
    BEGIN
        SET @Result = 'The specified Class-Section does not exist.';
        RETURN 1;
    END
    IF @StaffId IS NULL OR NOT EXISTS (SELECT 1 FROM SchoolAcad.TeacherSubjectAllotment
                                       WHERE ClassSectionAllotmentId = @ClassSectionAllotmentId AND SubjectId = @SubjectId
                                         AND StaffId = @StaffId AND IsActive = 1)
    BEGIN
        SET @Result = 'The teacher does not teach this subject in this class-section (Teacher-Subject Allotment).';
        RETURN 1;
    END
    IF ISNULL(@Title, '') = ''
    BEGIN
        SET @Result = 'Title is required.';
        RETURN 1;
    END
    IF @DueDate < @AssignedDate
    BEGIN
        SET @Result = 'Due date cannot be before the assigned date.';
        RETURN 1;
    END
    IF @AssignedDate < @FromDate OR @DueDate > @ToDate
    BEGIN
        SET @Result = 'Dates must be inside the academic year.';
        RETURN 1;
    END
    IF @MaxMarks IS NOT NULL AND @MaxMarks <= 0
    BEGIN
        SET @Result = 'Max marks must be greater than zero.';
        RETURN 1;
    END
    IF @LessonPlanId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM SchoolAcad.LessonPlan
                                                WHERE LessonPlanId = @LessonPlanId AND IsActive = 1 AND AcadYearId = @AcadYearId
                                                  AND ClassId = @ClassId AND SubjectId = @SubjectId)
    BEGIN
        SET @Result = 'The lesson plan must be for the same class and subject.';
        RETURN 1;
    END

    DECLARE @HomeworkId INT = @EditId;

    IF @EditId = 0
    BEGIN
        INSERT INTO SchoolAcad.Homework
            (ClassSectionAllotmentId, SubjectId, StaffId, LessonPlanId, Title, Description, AssignedDate, DueDate, MaxMarks,
             AttachmentPath, IsPublished, IsActive, CreatedUserId, LoginId)
        VALUES
            (@ClassSectionAllotmentId, @SubjectId, @StaffId, @LessonPlanId, @Title, @Description, @AssignedDate, @DueDate, @MaxMarks,
             @AttachmentPath, @IsPublished, 1, @CreatedUserId, @LoginId);
        SET @HomeworkId = SCOPE_IDENTITY();
        SET @Result = 'Homework saved successfully';
    END
    ELSE
    BEGIN
        DECLARE @OldCsa INT, @OldSubject INT, @Owner INT;
        SELECT @OldCsa = ClassSectionAllotmentId, @OldSubject = SubjectId, @Owner = StaffId
        FROM SchoolAcad.Homework WHERE HomeworkId = @EditId AND IsActive = 1;
        IF @Owner IS NULL
        BEGIN
            SET @Result = 'Homework record not found.';
            RETURN 1;
        END
        IF @ActingStaffId IS NOT NULL AND @Owner <> @ActingStaffId
        BEGIN
            SET @Result = 'You can change only your own homework.';
            RETURN 1;
        END
        IF EXISTS (SELECT 1 FROM SchoolAcad.HomeworkSubmission
                   WHERE HomeworkId = @EditId AND IsActive = 1 AND SubmissionStatus IN ('Submitted', 'Late', 'Checked'))
           AND (@OldCsa <> @ClassSectionAllotmentId OR @OldSubject <> @SubjectId OR @IsPublished = 0 OR @IsActive = 0)
        BEGIN
            SET @Result = 'Students have already submitted this homework, so its class, subject and published status cannot change.';
            RETURN 1;
        END
        IF @MaxMarks IS NOT NULL AND EXISTS (SELECT 1 FROM SchoolAcad.HomeworkSubmission WHERE HomeworkId = @EditId AND MarksObtained > @MaxMarks)
        BEGIN
            SET @Result = 'Some students already have more marks than the new max marks.';
            RETURN 1;
        END

        UPDATE SchoolAcad.Homework SET
              ClassSectionAllotmentId = @ClassSectionAllotmentId
            , SubjectId               = @SubjectId
            , StaffId                 = @StaffId
            , LessonPlanId            = @LessonPlanId
            , Title                   = @Title
            , Description             = @Description
            , AssignedDate            = @AssignedDate
            , DueDate                 = @DueDate
            , MaxMarks                = @MaxMarks
            , AttachmentPath          = @AttachmentPath
            , IsPublished             = @IsPublished
            , IsActive                = @IsActive
            , ModifiedUserId          = @CreatedUserId
            , ModifiedDateTime        = GETDATE()
            , LoginId                 = @LoginId
        WHERE HomeworkId = @EditId;

        -- class-section or subject changed before anyone submitted: the old student list no longer applies
        IF @OldCsa <> @ClassSectionAllotmentId OR @OldSubject <> @SubjectId
            DELETE FROM SchoolAcad.HomeworkSubmission WHERE HomeworkId = @EditId AND SubmissionStatus = 'Pending';

        SET @Result = CASE WHEN @IsActive = 0 THEN 'Homework removed successfully' ELSE 'Homework updated successfully' END;
    END

    -- give the published homework to the students who take this subject
    DECLARE @Given INT = 0;
    IF @IsPublished = 1 AND @IsActive = 1
    BEGIN
        -- elective only where the class does not have the subject as a compulsory one (03: fnIsElectiveFor)
        DECLARE @IsElective BIT = SchoolAcad.fnIsElectiveFor(@SubjectId, @ClassSectionAllotmentId);

        INSERT INTO SchoolAcad.HomeworkSubmission (HomeworkId, StudentId, SubmissionStatus, CreatedUserId, LoginId)
        SELECT @HomeworkId, E.StudentId, 'Pending', @CreatedUserId, @LoginId
        FROM SchoolAcad.StudentClassEnrollment E
        INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = E.StudentId AND S.StudentStatus = N'Active'
        WHERE E.ClassSectionAllotmentId = @ClassSectionAllotmentId AND E.IsCurrent = 1
          AND (@IsElective = 0 OR EXISTS (SELECT 1 FROM SchoolAcad.StudentElectiveSubjectMapping M
                                          WHERE M.StudentId = E.StudentId AND M.AcadYearId = @AcadYearId
                                            AND M.SubjectId = @SubjectId AND M.IsActive = 1))
          AND NOT EXISTS (SELECT 1 FROM SchoolAcad.HomeworkSubmission HS WHERE HS.HomeworkId = @HomeworkId AND HS.StudentId = E.StudentId);
        SET @Given = @@ROWCOUNT;
    END

    SET @Result = CONCAT(@Result,
                         CASE WHEN @IsPublished = 1 AND @IsActive = 1
                              THEN CONCAT(' and published to ', (SELECT COUNT(1) FROM SchoolAcad.HomeworkSubmission WHERE HomeworkId = @HomeworkId AND IsActive = 1), ' students')
                              WHEN @IsActive = 1 THEN ' (not published yet)' ELSE '' END, '.');
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       MergeHomeworkCheck  (teacher marks a homework, many students at once)
  @ChecksJson = [{"StudentId":1,"SubmissionStatus":"Checked","MarksObtained":8,"TeacherRemarks":"Good"}, ...]
  SubmissionStatus: Checked | NotSubmitted | Pending (undo)
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeHomeworkCheck', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeHomeworkCheck AS SELECT 1'
END
GO

ALTER PROCEDURE [SchoolAcad].[MergeHomeworkCheck]
(
      @HomeworkId     INT
    , @ChecksJson     NVARCHAR(MAX)
    , @ActingStaffId  INT = NULL
    , @CreatedUserId  SMALLINT
    , @LoginId        BIGINT = 0
    , @Result         NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @Owner INT, @MaxMarks DECIMAL(6,2);
    SELECT @Owner = StaffId, @MaxMarks = MaxMarks FROM SchoolAcad.Homework WHERE HomeworkId = @HomeworkId AND IsActive = 1;

    IF @Owner IS NULL
    BEGIN
        SET @Result = 'Homework record not found.';
        RETURN 1;
    END
    IF @ActingStaffId IS NOT NULL AND @Owner <> @ActingStaffId
    BEGIN
        SET @Result = 'You can check only your own homework.';
        RETURN 1;
    END
    IF ISJSON(@ChecksJson) <> 1
    BEGIN
        SET @Result = 'Check list is not valid.';
        RETURN 1;
    END

    DECLARE @C TABLE (StudentId INT PRIMARY KEY, SubmissionStatus NVARCHAR(20), MarksObtained DECIMAL(6,2), TeacherRemarks NVARCHAR(1000));
    INSERT INTO @C
    SELECT StudentId, SubmissionStatus, MarksObtained, NULLIF(LTRIM(RTRIM(TeacherRemarks)), '')
    FROM OPENJSON(@ChecksJson) WITH (StudentId INT '$.StudentId', SubmissionStatus NVARCHAR(20) '$.SubmissionStatus',
                                     MarksObtained DECIMAL(6,2) '$.MarksObtained', TeacherRemarks NVARCHAR(1000) '$.TeacherRemarks');

    IF EXISTS (SELECT 1 FROM @C WHERE ISNULL(SubmissionStatus, '') NOT IN ('Checked', 'NotSubmitted', 'Pending'))
    BEGIN
        SET @Result = 'Status must be Checked, NotSubmitted or Pending.';
        RETURN 1;
    END
    IF EXISTS (SELECT 1 FROM @C WHERE MarksObtained < 0 OR (@MaxMarks IS NOT NULL AND MarksObtained > @MaxMarks))
    BEGIN
        SET @Result = CONCAT('Marks must be between 0 and ', ISNULL(CONVERT(NVARCHAR(10), @MaxMarks), 'the max marks'), '.');
        RETURN 1;
    END
    IF EXISTS (SELECT 1 FROM @C C WHERE NOT EXISTS (SELECT 1 FROM SchoolAcad.HomeworkSubmission HS
                                                    WHERE HS.HomeworkId = @HomeworkId AND HS.StudentId = C.StudentId AND HS.IsActive = 1))
    BEGIN
        SET @Result = 'Some students were not given this homework.';
        RETURN 1;
    END

    UPDATE HS SET
          HS.SubmissionStatus = CASE WHEN C.SubmissionStatus = 'Pending' AND HS.SubmittedDateTime IS NOT NULL
                                     THEN CASE WHEN CAST(HS.SubmittedDateTime AS DATE) > H.DueDate THEN 'Late' ELSE 'Submitted' END
                                     ELSE C.SubmissionStatus END
        , HS.MarksObtained    = CASE WHEN C.SubmissionStatus = 'Checked' THEN C.MarksObtained ELSE NULL END
        , HS.TeacherRemarks   = C.TeacherRemarks
        , HS.CheckedUserId    = CASE WHEN C.SubmissionStatus = 'Pending' THEN NULL ELSE @CreatedUserId END
        , HS.CheckedDateTime  = CASE WHEN C.SubmissionStatus = 'Pending' THEN NULL ELSE GETDATE() END
        , HS.ModifiedUserId   = @CreatedUserId
        , HS.ModifiedDateTime = GETDATE()
        , HS.LoginId          = @LoginId
    FROM SchoolAcad.HomeworkSubmission HS
    INNER JOIN @C C ON C.StudentId = HS.StudentId
    INNER JOIN SchoolAcad.Homework H ON H.HomeworkId = HS.HomeworkId
    WHERE HS.HomeworkId = @HomeworkId;

    SET @Result = CONCAT('Homework check saved successfully for ', @@ROWCOUNT, ' students.');
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       MergeHomeworkSubmission  (a student hands in their homework)
  After the due date the status is Late. A checked submission cannot be changed.
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeHomeworkSubmission', N'P') IS NULL
BEGIN
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeHomeworkSubmission AS SELECT 1'
END
GO

ALTER PROCEDURE [SchoolAcad].[MergeHomeworkSubmission]
(
      @HomeworkId          INT
    , @StudentId           INT
    , @StudentRemarks      NVARCHAR(1000) = NULL
    , @SubmissionFilePath  NVARCHAR(500) = NULL     -- link to the work (file upload comes later)
    , @CreatedUserId       SMALLINT
    , @LoginId             BIGINT = 0
    , @Result              NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @StudentRemarks = NULLIF(LTRIM(RTRIM(@StudentRemarks)), '');
    SET @SubmissionFilePath = NULLIF(LTRIM(RTRIM(@SubmissionFilePath)), '');

    DECLARE @Status NVARCHAR(20), @DueDate DATE;
    SELECT @Status = HS.SubmissionStatus, @DueDate = H.DueDate
    FROM SchoolAcad.HomeworkSubmission HS
    INNER JOIN SchoolAcad.Homework H ON H.HomeworkId = HS.HomeworkId AND H.IsActive = 1 AND H.IsPublished = 1
    WHERE HS.HomeworkId = @HomeworkId AND HS.StudentId = @StudentId AND HS.IsActive = 1;

    IF @Status IS NULL
    BEGIN
        SET @Result = 'This homework was not given to you.';
        RETURN 1;
    END
    IF @Status IN ('Checked', 'NotSubmitted')
    BEGIN
        SET @Result = 'Your teacher has already closed this homework.';
        RETURN 1;
    END
    IF @StudentRemarks IS NULL AND @SubmissionFilePath IS NULL
    BEGIN
        SET @Result = 'Write your answer or give a link to your work.';
        RETURN 1;
    END

    DECLARE @NewStatus NVARCHAR(20) = CASE WHEN CAST(GETDATE() AS DATE) > @DueDate THEN 'Late' ELSE 'Submitted' END;

    UPDATE SchoolAcad.HomeworkSubmission SET
          SubmissionStatus   = @NewStatus
        , SubmittedDateTime  = GETDATE()
        , StudentRemarks     = @StudentRemarks
        , SubmissionFilePath = @SubmissionFilePath
        , ModifiedUserId     = @CreatedUserId
        , ModifiedDateTime   = GETDATE()
        , LoginId            = @LoginId
    WHERE HomeworkId = @HomeworkId AND StudentId = @StudentId;

    SET @Result = CASE WHEN @NewStatus = 'Late' THEN 'Homework submitted successfully (late).' ELSE 'Homework submitted successfully.' END;
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       FACILITY / ROOM-FACILITY
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeFacilityMaster', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeFacilityMaster AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[MergeFacilityMaster]
(
      @EditId        INT = 0
    , @FacilityName  NVARCHAR(100)
    , @IsActive      BIT
    , @CreatedUserId SMALLINT
    , @LoginId       BIGINT = 0
    , @Result        NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @FacilityName = LTRIM(RTRIM(@FacilityName));

    IF ISNULL(@FacilityName, '') = ''
    BEGIN
        SET @Result = 'Facility name is required.';
        RETURN 1;
    END
    IF EXISTS (SELECT 1 FROM SchoolAcad.FacilityMaster WHERE FacilityName = @FacilityName AND FacilityId <> @EditId)
    BEGIN
        SET @Result = 'Facility already exists.';
        RETURN 1;
    END

    IF @EditId = 0
    BEGIN
        INSERT INTO SchoolAcad.FacilityMaster (FacilityName, IsActive, CreatedUserId, LoginId)
        VALUES (@FacilityName, @IsActive, @CreatedUserId, @LoginId);
        SET @Result = 'Facility saved successfully.';
    END
    ELSE
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM SchoolAcad.FacilityMaster WHERE FacilityId = @EditId)
        BEGIN
            SET @Result = 'Facility record not found.';
            RETURN 1;
        END
        UPDATE SchoolAcad.FacilityMaster SET
              FacilityName     = @FacilityName
            , IsActive         = @IsActive
            , ModifiedUserId   = @CreatedUserId
            , ModifiedDateTime = GETDATE()
            , LoginId          = @LoginId
        WHERE FacilityId = @EditId;
        SET @Result = 'Facility updated successfully.';
    END

    SET NOCOUNT OFF;
    RETURN 0;
END
GO

IF OBJECT_ID(N'SchoolAcad.MergeRoomFacilityMapping', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeRoomFacilityMapping AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[MergeRoomFacilityMapping]
(
      @EditId        INT = 0
    , @RoomId        INT
    , @FacilityId    INT
    , @Quantity      SMALLINT = 1
    , @IsActive      BIT
    , @CreatedUserId SMALLINT
    , @LoginId       BIGINT = 0
    , @Result        NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @Quantity = ISNULL(@Quantity, 1);

    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.RoomMaster WHERE RoomId = @RoomId)
    BEGIN
        SET @Result = 'The specified Room does not exist.';
        RETURN 1;
    END
    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.FacilityMaster WHERE FacilityId = @FacilityId AND (IsActive = 1 OR @IsActive = 0))
    BEGIN
        SET @Result = 'The specified Facility does not exist or is inactive.';
        RETURN 1;
    END
    IF @Quantity <= 0
    BEGIN
        SET @Result = 'Quantity must be greater than zero.';
        RETURN 1;
    END
    IF EXISTS (SELECT 1 FROM SchoolAcad.RoomFacilityMapping WHERE RoomId = @RoomId AND FacilityId = @FacilityId AND RoomFacilityId <> @EditId)
    BEGIN
        SET @Result = 'This facility is already mapped to the room. Edit that row instead.';
        RETURN 1;
    END

    IF @EditId = 0
    BEGIN
        INSERT INTO SchoolAcad.RoomFacilityMapping (RoomId, FacilityId, Quantity, IsActive, CreatedUserId, LoginId)
        VALUES (@RoomId, @FacilityId, @Quantity, @IsActive, @CreatedUserId, @LoginId);
        SET @Result = 'Room facility saved successfully.';
    END
    ELSE
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM SchoolAcad.RoomFacilityMapping WHERE RoomFacilityId = @EditId)
        BEGIN
            SET @Result = 'Room facility record not found.';
            RETURN 1;
        END
        UPDATE SchoolAcad.RoomFacilityMapping SET
              RoomId           = @RoomId
            , FacilityId       = @FacilityId
            , Quantity         = @Quantity
            , IsActive         = @IsActive
            , ModifiedUserId   = @CreatedUserId
            , ModifiedDateTime = GETDATE()
            , LoginId          = @LoginId
        WHERE RoomFacilityId = @EditId;
        SET @Result = 'Room facility updated successfully.';
    END

    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       MergeGradeMaster
  A percentage gets the active grade with the highest MinPercentage at or below it, so active grade
  ranges must not overlap.
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeGradeMaster', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeGradeMaster AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[MergeGradeMaster]
(
      @EditId        TINYINT = 0
    , @GradeName     NVARCHAR(10)
    , @MinPercentage DECIMAL(5,2)
    , @MaxPercentage DECIMAL(5,2)
    , @GradePoint    DECIMAL(4,2) = NULL
    , @Description   NVARCHAR(100) = NULL
    , @IsPass        BIT = 1
    , @DisplayOrder  INT = 1
    , @IsActive      BIT
    , @CreatedUserId SMALLINT
    , @LoginId       BIGINT = 0
    , @Result        NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @GradeName = UPPER(LTRIM(RTRIM(@GradeName)));
    SET @IsPass = ISNULL(@IsPass, 1);
    SET @DisplayOrder = ISNULL(@DisplayOrder, 1);

    IF ISNULL(@GradeName, '') = ''
    BEGIN
        SET @Result = 'Grade name is required.';
        RETURN 1;
    END
    IF @MinPercentage IS NULL OR @MaxPercentage IS NULL OR @MinPercentage < 0 OR @MaxPercentage > 100 OR @MaxPercentage < @MinPercentage
    BEGIN
        SET @Result = 'Percentages must be between 0 and 100, and Max must not be less than Min.';
        RETURN 1;
    END
    IF EXISTS (SELECT 1 FROM SchoolAcad.GradeMaster WHERE GradeName = @GradeName AND GradeId <> @EditId)
    BEGIN
        SET @Result = 'Grade already exists.';
        RETURN 1;
    END
    IF @IsActive = 1 AND EXISTS (SELECT 1 FROM SchoolAcad.GradeMaster
                                 WHERE IsActive = 1 AND GradeId <> @EditId
                                   AND MinPercentage <= @MaxPercentage AND MaxPercentage >= @MinPercentage)
    BEGIN
        SET @Result = 'This percentage range overlaps another active grade.';
        RETURN 1;
    END

    IF @EditId = 0
    BEGIN
        INSERT INTO SchoolAcad.GradeMaster (GradeName, MinPercentage, MaxPercentage, GradePoint, Description, IsPass, DisplayOrder, IsActive, CreatedUserId, LoginId)
        VALUES (@GradeName, @MinPercentage, @MaxPercentage, @GradePoint, @Description, @IsPass, @DisplayOrder, @IsActive, @CreatedUserId, @LoginId);
        SET @Result = 'Grade saved successfully.';
    END
    ELSE
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM SchoolAcad.GradeMaster WHERE GradeId = @EditId)
        BEGIN
            SET @Result = 'Grade record not found.';
            RETURN 1;
        END
        UPDATE SchoolAcad.GradeMaster SET
              GradeName        = @GradeName
            , MinPercentage    = @MinPercentage
            , MaxPercentage    = @MaxPercentage
            , GradePoint       = @GradePoint
            , Description      = @Description
            , IsPass           = @IsPass
            , DisplayOrder     = @DisplayOrder
            , IsActive         = @IsActive
            , ModifiedUserId   = @CreatedUserId
            , ModifiedDateTime = GETDATE()
            , LoginId          = @LoginId
        WHERE GradeId = @EditId;
        SET @Result = 'Grade updated successfully.';
    END

    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       MergeTestMaster  (Test Creation)
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeTestMaster', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeTestMaster AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[MergeTestMaster]
(
      @EditId        INT = 0
    , @AcadYearId    TINYINT
    , @TestName      NVARCHAR(100)
    , @TestType      NVARCHAR(30)
    , @MaxMarks      DECIMAL(6,2)
    , @PassMarks     DECIMAL(6,2)
    , @Weightage     DECIMAL(5,2) = NULL
    , @StartDate     DATE = NULL
    , @EndDate       DATE = NULL
    , @Description   NVARCHAR(1000) = NULL
    , @IsActive      BIT
    , @CreatedUserId SMALLINT
    , @LoginId       BIGINT = 0
    , @Result        NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @TestName = LTRIM(RTRIM(@TestName));

    DECLARE @YearFrom DATE, @YearTo DATE;
    SELECT @YearFrom = FromDate, @YearTo = ToDate FROM SchoolAcad.AcademicYear WHERE AcadYearId = @AcadYearId;

    IF ISNULL(@TestName, '') = ''
    BEGIN
        SET @Result = 'Test name is required.';
        RETURN 1;
    END
    IF @YearFrom IS NULL
    BEGIN
        SET @Result = 'The specified Academic Year does not exist.';
        RETURN 1;
    END
    IF ISNULL(@TestType, '') NOT IN (N'Unit Test', N'Monthly Test', N'Mid Term', N'Term Exam', N'Annual Exam', N'Other')
    BEGIN
        SET @Result = 'Test type must be Unit Test, Monthly Test, Mid Term, Term Exam, Annual Exam or Other.';
        RETURN 1;
    END
    IF ISNULL(@MaxMarks, 0) <= 0 OR @PassMarks IS NULL OR @PassMarks < 0 OR @PassMarks > @MaxMarks
    BEGIN
        SET @Result = 'Max marks must be above zero and pass marks between 0 and max marks.';
        RETURN 1;
    END
    IF @Weightage IS NOT NULL AND (@Weightage < 0 OR @Weightage > 100)
    BEGIN
        SET @Result = 'Weightage must be between 0 and 100.';
        RETURN 1;
    END
    IF (@StartDate IS NOT NULL AND (@StartDate < @YearFrom OR @StartDate > @YearTo))
       OR (@EndDate IS NOT NULL AND (@EndDate < @YearFrom OR @EndDate > @YearTo))
    BEGIN
        SET @Result = CONCAT('Test dates must fall inside the academic year (', CONVERT(NVARCHAR(10), @YearFrom, 105), ' to ', CONVERT(NVARCHAR(10), @YearTo, 105), ').');
        RETURN 1;
    END
    IF @StartDate IS NOT NULL AND @EndDate IS NOT NULL AND @EndDate < @StartDate
    BEGIN
        SET @Result = 'End date cannot be before start date.';
        RETURN 1;
    END
    IF EXISTS (SELECT 1 FROM SchoolAcad.TestMaster WHERE AcadYearId = @AcadYearId AND TestName = @TestName AND TestId <> @EditId)
    BEGIN
        SET @Result = 'A test with this name already exists in the academic year.';
        RETURN 1;
    END

    IF @EditId = 0
    BEGIN
        INSERT INTO SchoolAcad.TestMaster (AcadYearId, TestName, TestType, MaxMarks, PassMarks, Weightage, StartDate, EndDate, Description, IsActive, CreatedUserId, LoginId)
        VALUES (@AcadYearId, @TestName, @TestType, @MaxMarks, @PassMarks, @Weightage, @StartDate, @EndDate, @Description, @IsActive, @CreatedUserId, @LoginId);
        SET @Result = 'Test saved successfully.';
    END
    ELSE
    BEGIN
        DECLARE @OldYear TINYINT = (SELECT AcadYearId FROM SchoolAcad.TestMaster WHERE TestId = @EditId);
        IF @OldYear IS NULL
        BEGIN
            SET @Result = 'Test record not found.';
            RETURN 1;
        END
        IF @OldYear <> @AcadYearId AND EXISTS (SELECT 1 FROM SchoolAcad.TestSchedule WHERE TestId = @EditId)
        BEGIN
            SET @Result = 'This test already has scheduled papers, so its academic year cannot change.';
            RETURN 1;
        END
        IF @IsActive = 0 AND EXISTS (SELECT 1 FROM SchoolAcad.TestSchedule TS INNER JOIN SchoolAcad.StudentMark M ON M.TestScheduleId = TS.TestScheduleId
                                     WHERE TS.TestId = @EditId)
        BEGIN
            SET @Result = 'Marks are already entered for this test, so it cannot be made inactive.';
            RETURN 1;
        END
        UPDATE SchoolAcad.TestMaster SET
              AcadYearId       = @AcadYearId
            , TestName         = @TestName
            , TestType         = @TestType
            , MaxMarks         = @MaxMarks
            , PassMarks        = @PassMarks
            , Weightage        = @Weightage
            , StartDate        = @StartDate
            , EndDate          = @EndDate
            , Description      = @Description
            , IsActive         = @IsActive
            , ModifiedUserId   = @CreatedUserId
            , ModifiedDateTime = GETDATE()
            , LoginId          = @LoginId
        WHERE TestId = @EditId;
        SET @Result = 'Test updated successfully.';
    END

    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       SchoolAcad.CheckTestScheduleClash  (shared by test and re-test scheduling)
  RETURN 1 with @Result set when the class-section, room or invigilator is busy at that time.
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.CheckTestScheduleClash', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.CheckTestScheduleClash AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[CheckTestScheduleClash]
(
      @EditId                  INT
    , @ClassSectionAllotmentId INT
    , @SubjectId               INT
    , @TestDate                DATE
    , @StartTime               TIME(0)
    , @EndTime                 TIME(0)
    , @RoomId                  INT = NULL
    , @InvigilatorStaffId      INT = NULL
    , @Result                  NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Other NVARCHAR(300);

    SELECT TOP 1 @Other = CONCAT(T.TestName, ' / ', S.SubjectName, ' (', CONVERT(NVARCHAR(5), TS.StartTime, 108), '-', CONVERT(NVARCHAR(5), TS.EndTime, 108), ')')
    FROM SchoolAcad.TestSchedule TS
    INNER JOIN SchoolAcad.TestMaster T     ON T.TestId = TS.TestId
    INNER JOIN SchoolAcad.SubjectMaster S  ON S.SubjectId = TS.SubjectId
    INNER JOIN SchoolAcad.SubjectMaster ME ON ME.SubjectId = @SubjectId
    WHERE TS.IsActive = 1 AND TS.TestScheduleId <> @EditId
      AND TS.ClassSectionAllotmentId = @ClassSectionAllotmentId AND TS.TestDate = @TestDate
      AND TS.StartTime < @EndTime AND TS.EndTime > @StartTime
      -- two different elective options may be written at the same time
      AND NOT (S.IsElective = 1 AND ME.IsElective = 1 AND TS.SubjectId <> @SubjectId);
    IF @Other IS NOT NULL
    BEGIN
        SET @Result = CONCAT('This class-section already has ', @Other, ' at that time.');
        RETURN 1;
    END

    IF @RoomId IS NOT NULL
    BEGIN
        SELECT TOP 1 @Other = CONCAT(T.TestName, ' for ', CM.ClassName, ' - ', SM.SectionName)
        FROM SchoolAcad.TestSchedule TS
        INNER JOIN SchoolAcad.TestMaster T              ON T.TestId = TS.TestId
        INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = TS.ClassSectionAllotmentId
        INNER JOIN SchoolAcad.ClassMaster CM            ON CM.ClassId = CSA.ClassId
        INNER JOIN SchoolAcad.SectionMaster SM          ON SM.SectionId = CSA.SectionId
        WHERE TS.IsActive = 1 AND TS.TestScheduleId <> @EditId AND TS.RoomId = @RoomId AND TS.TestDate = @TestDate
          AND TS.StartTime < @EndTime AND TS.EndTime > @StartTime AND TS.ClassSectionAllotmentId <> @ClassSectionAllotmentId;
        IF @Other IS NOT NULL
        BEGIN
            SET @Result = CONCAT('The room is already booked for ', @Other, ' at that time.');
            RETURN 1;
        END
    END

    IF @InvigilatorStaffId IS NOT NULL
    BEGIN
        SELECT TOP 1 @Other = CONCAT(T.TestName, ' for ', CM.ClassName, ' - ', SM.SectionName)
        FROM SchoolAcad.TestSchedule TS
        INNER JOIN SchoolAcad.TestMaster T              ON T.TestId = TS.TestId
        INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = TS.ClassSectionAllotmentId
        INNER JOIN SchoolAcad.ClassMaster CM            ON CM.ClassId = CSA.ClassId
        INNER JOIN SchoolAcad.SectionMaster SM          ON SM.SectionId = CSA.SectionId
        WHERE TS.IsActive = 1 AND TS.TestScheduleId <> @EditId AND TS.InvigilatorStaffId = @InvigilatorStaffId AND TS.TestDate = @TestDate
          AND TS.StartTime < @EndTime AND TS.EndTime > @StartTime AND TS.ClassSectionAllotmentId <> @ClassSectionAllotmentId;
        IF @Other IS NOT NULL
        BEGIN
            SET @Result = CONCAT('The invigilator is already on duty for ', @Other, ' at that time.');
            RETURN 1;
        END
    END

    RETURN 0;
END
GO

/*=========================================================================================================
                                       MergeTestSchedule  (Test Date Scheduling)
  The paper is picked through a Teacher-Subject Allotment (class-section + subject), so every paper has
  a teacher to enter its marks. Max / pass marks default to the test's.
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeTestSchedule', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeTestSchedule AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[MergeTestSchedule]
(
      @EditId                    INT = 0
    , @TestId                    INT
    , @TeacherSubjectAllotmentId INT
    , @TestDate                  DATE
    , @StartTime                 TIME(0)
    , @EndTime                   TIME(0)
    , @RoomId                    INT = NULL
    , @InvigilatorStaffId        INT = NULL
    , @MaxMarks                  DECIMAL(6,2) = NULL
    , @PassMarks                 DECIMAL(6,2) = NULL
    , @Syllabus                  NVARCHAR(1000) = NULL
    , @IsActive                  BIT
    , @CreatedUserId             SMALLINT
    , @LoginId                   BIGINT = 0
    , @Result                    NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @Csa INT, @SubjectId INT, @CsaYear TINYINT, @TestYear TINYINT, @YearFrom DATE, @YearTo DATE,
            @TestMax DECIMAL(6,2), @TestPass DECIMAL(6,2);
    SELECT @Csa = TSA.ClassSectionAllotmentId, @SubjectId = TSA.SubjectId, @CsaYear = CSA.AcadYearId
    FROM SchoolAcad.TeacherSubjectAllotment TSA
    INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = TSA.ClassSectionAllotmentId
    WHERE TSA.TeacherSubjectAllotmentId = @TeacherSubjectAllotmentId;
    SELECT @TestYear = T.AcadYearId, @TestMax = T.MaxMarks, @TestPass = T.PassMarks, @YearFrom = AY.FromDate, @YearTo = AY.ToDate
    FROM SchoolAcad.TestMaster T INNER JOIN SchoolAcad.AcademicYear AY ON AY.AcadYearId = T.AcadYearId
    WHERE T.TestId = @TestId AND T.IsActive = 1;

    SET @MaxMarks  = ISNULL(@MaxMarks, @TestMax);
    SET @PassMarks = ISNULL(@PassMarks, @TestPass);

    IF @TestYear IS NULL
    BEGIN
        SET @Result = 'The specified Test does not exist or is inactive.';
        RETURN 1;
    END
    IF @Csa IS NULL
    BEGIN
        SET @Result = 'Pick a class-section and subject (Teacher-Subject Allotment).';
        RETURN 1;
    END
    IF @CsaYear <> @TestYear
    BEGIN
        SET @Result = 'The class-section belongs to a different academic year from the test.';
        RETURN 1;
    END
    IF @TestDate IS NULL OR @TestDate < @YearFrom OR @TestDate > @YearTo
    BEGIN
        SET @Result = 'Test date must fall inside the academic year.';
        RETURN 1;
    END
    IF @StartTime IS NULL OR @EndTime IS NULL OR @EndTime <= @StartTime
    BEGIN
        SET @Result = 'End time must be after start time.';
        RETURN 1;
    END
    IF ISNULL(@MaxMarks, 0) <= 0 OR @PassMarks < 0 OR @PassMarks > @MaxMarks
    BEGIN
        SET @Result = 'Max marks must be above zero and pass marks between 0 and max marks.';
        RETURN 1;
    END
    IF @IsActive = 1 AND EXISTS (SELECT 1 FROM SchoolAcad.TestSchedule
                                 WHERE TestId = @TestId AND ClassSectionAllotmentId = @Csa AND SubjectId = @SubjectId
                                   AND IsRetest = 0 AND IsActive = 1 AND TestScheduleId <> @EditId)
    BEGIN
        SET @Result = 'This subject is already scheduled for the class-section in this test.';
        RETURN 1;
    END
    IF @IsActive = 1
    BEGIN
        DECLARE @Rc INT;
        EXEC @Rc = SchoolAcad.CheckTestScheduleClash @EditId, @Csa, @SubjectId, @TestDate, @StartTime, @EndTime, @RoomId, @InvigilatorStaffId, @Result OUTPUT;
        IF @Rc <> 0 RETURN 1;
    END

    IF @EditId = 0
    BEGIN
        INSERT INTO SchoolAcad.TestSchedule (TestId, ClassSectionAllotmentId, SubjectId, TestDate, StartTime, EndTime, RoomId, InvigilatorStaffId,
                                             MaxMarks, PassMarks, Syllabus, IsRetest, IsActive, CreatedUserId, LoginId)
        VALUES (@TestId, @Csa, @SubjectId, @TestDate, @StartTime, @EndTime, @RoomId, @InvigilatorStaffId,
                @MaxMarks, @PassMarks, @Syllabus, 0, @IsActive, @CreatedUserId, @LoginId);
        DECLARE @SchemeId INT = SCOPE_IDENTITY();
        EXEC SchoolAcad.MergeApplyMarkScheme @TestScheduleId = @SchemeId;
        SET @Result = 'Test schedule saved successfully.';
    END
    ELSE
    BEGIN
        DECLARE @OldTest INT, @OldCsa INT, @OldSubject INT, @Status NVARCHAR(20), @IsRetest BIT;
        SELECT @OldTest = TestId, @OldCsa = ClassSectionAllotmentId, @OldSubject = SubjectId, @Status = MarkStatus, @IsRetest = IsRetest
        FROM SchoolAcad.TestSchedule WHERE TestScheduleId = @EditId;
        DECLARE @HasMarks BIT = CASE WHEN EXISTS (SELECT 1 FROM SchoolAcad.StudentMark WHERE TestScheduleId = @EditId) THEN 1 ELSE 0 END;

        IF @OldTest IS NULL OR @IsRetest = 1
        BEGIN
            SET @Result = 'Test schedule record not found.';
            RETURN 1;
        END
        IF @Status = N'Verified'
        BEGIN
            SET @Result = 'Marks of this paper are verified, so it cannot be changed. Return it in Mark Verification first.';
            RETURN 1;
        END
        IF @HasMarks = 1 AND (@OldTest <> @TestId OR @OldCsa <> @Csa OR @OldSubject <> @SubjectId OR @IsActive = 0)
        BEGIN
            SET @Result = 'Marks are already entered, so the test, class-section and subject cannot change and the paper cannot be removed.';
            RETURN 1;
        END
        IF EXISTS (SELECT 1 FROM SchoolAcad.TestSchedule TS WHERE TS.TestScheduleId = @EditId AND TS.InternalMax IS NOT NULL AND TS.InternalMax + TS.ExternalMax <> @MaxMarks
                   AND EXISTS (SELECT 1 FROM SchoolAcad.StudentMark M WHERE M.TestScheduleId = @EditId))
        BEGIN
            SET @Result = 'Internal and external marks are already entered, so the max marks cannot change.';
            RETURN 1;
        END
        IF EXISTS (SELECT 1 FROM SchoolAcad.StudentMark WHERE TestScheduleId = @EditId AND MarksObtained > @MaxMarks)
        BEGIN
            SET @Result = 'Some students already have more marks than the new max marks.';
            RETURN 1;
        END

        UPDATE SchoolAcad.TestSchedule SET
              TestId                  = @TestId
            , ClassSectionAllotmentId = @Csa
            , SubjectId               = @SubjectId
            , TestDate                = @TestDate
            , StartTime               = @StartTime
            , EndTime                 = @EndTime
            , RoomId                  = @RoomId
            , InvigilatorStaffId      = @InvigilatorStaffId
            , MaxMarks                = @MaxMarks
            , PassMarks               = @PassMarks
            , Syllabus                = @Syllabus
            , IsActive                = @IsActive
            , ModifiedUserId          = @CreatedUserId
            , ModifiedDateTime        = GETDATE()
            , LoginId                 = @LoginId
        WHERE TestScheduleId = @EditId;
        EXEC SchoolAcad.MergeApplyMarkScheme @TestScheduleId = @EditId;
        SET @Result = 'Test schedule updated successfully.';
    END

    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       MergeRetestSchedule  (Re-Test Scheduling)
  A re-test is for one paper whose marks are submitted, for the students who failed or were absent.
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeRetestSchedule', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeRetestSchedule AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[MergeRetestSchedule]
(
      @EditId               INT = 0
    , @ParentTestScheduleId INT
    , @TestDate             DATE
    , @StartTime            TIME(0)
    , @EndTime              TIME(0)
    , @RoomId               INT = NULL
    , @InvigilatorStaffId   INT = NULL
    , @MaxMarks             DECIMAL(6,2) = NULL
    , @PassMarks            DECIMAL(6,2) = NULL
    , @Syllabus             NVARCHAR(1000) = NULL
    , @IsActive             BIT
    , @CreatedUserId        SMALLINT
    , @LoginId              BIGINT = 0
    , @Result               NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @TestId INT, @Csa INT, @SubjectId INT, @ParentDate DATE, @ParentStatus NVARCHAR(20), @ParentMax DECIMAL(6,2),
            @ParentPass DECIMAL(6,2), @YearTo DATE;
    SELECT @TestId = TS.TestId, @Csa = TS.ClassSectionAllotmentId, @SubjectId = TS.SubjectId, @ParentDate = TS.TestDate,
           @ParentStatus = TS.MarkStatus, @ParentMax = TS.MaxMarks, @ParentPass = TS.PassMarks, @YearTo = AY.ToDate
    FROM SchoolAcad.TestSchedule TS
    INNER JOIN SchoolAcad.TestMaster T    ON T.TestId = TS.TestId
    INNER JOIN SchoolAcad.AcademicYear AY ON AY.AcadYearId = T.AcadYearId
    WHERE TS.TestScheduleId = @ParentTestScheduleId AND TS.IsRetest = 0 AND TS.IsActive = 1;

    SET @MaxMarks  = ISNULL(@MaxMarks, @ParentMax);
    SET @PassMarks = ISNULL(@PassMarks, @ParentPass);

    IF @TestId IS NULL
    BEGIN
        SET @Result = 'Pick the original test paper.';
        RETURN 1;
    END
    IF @ParentStatus = N'Open'
    BEGIN
        SET @Result = 'Marks of the original paper must be submitted before a re-test is scheduled.';
        RETURN 1;
    END
    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.StudentMark WHERE TestScheduleId = @ParentTestScheduleId
                   AND (IsAbsent = 1 OR MarksObtained < @ParentPass))
    BEGIN
        SET @Result = 'No student failed or was absent in the original paper, so no re-test is needed.';
        RETURN 1;
    END
    IF @TestDate IS NULL OR @TestDate <= @ParentDate OR @TestDate > @YearTo
    BEGIN
        SET @Result = 'Re-test date must be after the original test date and inside the academic year.';
        RETURN 1;
    END
    IF @StartTime IS NULL OR @EndTime IS NULL OR @EndTime <= @StartTime
    BEGIN
        SET @Result = 'End time must be after start time.';
        RETURN 1;
    END
    IF ISNULL(@MaxMarks, 0) <= 0 OR @PassMarks < 0 OR @PassMarks > @MaxMarks
    BEGIN
        SET @Result = 'Max marks must be above zero and pass marks between 0 and max marks.';
        RETURN 1;
    END
    IF @IsActive = 1 AND EXISTS (SELECT 1 FROM SchoolAcad.TestSchedule WHERE ParentTestScheduleId = @ParentTestScheduleId
                                 AND IsActive = 1 AND MarkStatus <> N'Verified' AND TestScheduleId <> @EditId)
    BEGIN
        SET @Result = 'An earlier re-test of this paper is still open. Finish its marks first.';
        RETURN 1;
    END
    IF @IsActive = 1
    BEGIN
        DECLARE @Rc INT;
        EXEC @Rc = SchoolAcad.CheckTestScheduleClash @EditId, @Csa, @SubjectId, @TestDate, @StartTime, @EndTime, @RoomId, @InvigilatorStaffId, @Result OUTPUT;
        IF @Rc <> 0 RETURN 1;
    END

    IF @EditId = 0
    BEGIN
        INSERT INTO SchoolAcad.TestSchedule (TestId, ClassSectionAllotmentId, SubjectId, TestDate, StartTime, EndTime, RoomId, InvigilatorStaffId,
                                             MaxMarks, PassMarks, Syllabus, IsRetest, ParentTestScheduleId, IsActive, CreatedUserId, LoginId)
        VALUES (@TestId, @Csa, @SubjectId, @TestDate, @StartTime, @EndTime, @RoomId, @InvigilatorStaffId,
                @MaxMarks, @PassMarks, @Syllabus, 1, @ParentTestScheduleId, @IsActive, @CreatedUserId, @LoginId);
        DECLARE @NewId INT = SCOPE_IDENTITY();
        EXEC SchoolAcad.MergeApplyMarkScheme @TestScheduleId = @NewId;
        SET @Result = CONCAT('Re-test scheduled successfully for ', (SELECT COUNT(1) FROM SchoolAcad.fnTestScheduleStudents(@NewId)), ' students.');
    END
    ELSE
    BEGIN
        DECLARE @OldParent INT, @Status NVARCHAR(20);
        SELECT @OldParent = ParentTestScheduleId, @Status = MarkStatus FROM SchoolAcad.TestSchedule WHERE TestScheduleId = @EditId AND IsRetest = 1;
        IF @OldParent IS NULL
        BEGIN
            SET @Result = 'Re-test record not found.';
            RETURN 1;
        END
        IF @Status = N'Verified'
        BEGIN
            SET @Result = 'Marks of this re-test are verified, so it cannot be changed.';
            RETURN 1;
        END
        IF EXISTS (SELECT 1 FROM SchoolAcad.StudentMark WHERE TestScheduleId = @EditId)
           AND (@OldParent <> @ParentTestScheduleId OR @IsActive = 0)
        BEGIN
            SET @Result = 'Marks are already entered, so the original paper cannot change and the re-test cannot be removed.';
            RETURN 1;
        END
        IF EXISTS (SELECT 1 FROM SchoolAcad.TestSchedule TS WHERE TS.TestScheduleId = @EditId AND TS.InternalMax IS NOT NULL AND TS.InternalMax + TS.ExternalMax <> @MaxMarks
                   AND EXISTS (SELECT 1 FROM SchoolAcad.StudentMark M WHERE M.TestScheduleId = @EditId))
        BEGIN
            SET @Result = 'Internal and external marks are already entered, so the max marks cannot change.';
            RETURN 1;
        END
        IF EXISTS (SELECT 1 FROM SchoolAcad.StudentMark WHERE TestScheduleId = @EditId AND MarksObtained > @MaxMarks)
        BEGIN
            SET @Result = 'Some students already have more marks than the new max marks.';
            RETURN 1;
        END
        UPDATE SchoolAcad.TestSchedule SET
              TestId                  = @TestId
            , ClassSectionAllotmentId = @Csa
            , SubjectId               = @SubjectId
            , ParentTestScheduleId    = @ParentTestScheduleId
            , TestDate                = @TestDate
            , StartTime               = @StartTime
            , EndTime                 = @EndTime
            , RoomId                  = @RoomId
            , InvigilatorStaffId      = @InvigilatorStaffId
            , MaxMarks                = @MaxMarks
            , PassMarks               = @PassMarks
            , Syllabus                = @Syllabus
            , IsActive                = @IsActive
            , ModifiedUserId          = @CreatedUserId
            , ModifiedDateTime        = GETDATE()
            , LoginId                 = @LoginId
        WHERE TestScheduleId = @EditId;
        EXEC SchoolAcad.MergeApplyMarkScheme @TestScheduleId = @EditId;
        SET @Result = 'Re-test updated successfully.';
    END

    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       MergeStudentMark  (Mark Entry - one paper, many students)
  @MarksJson = [{"StudentId":1,"MarksObtained":42,"IsAbsent":false,"Remarks":""}, ...]
  A row with no marks and not absent clears that student's mark. Only Open papers can be changed;
  a teacher can enter marks only for their own class-section + subject.
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeStudentMark', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeStudentMark AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[MergeStudentMark]
(
      @TestScheduleId INT
    , @MarksJson      NVARCHAR(MAX)
    , @ActingStaffId  INT = NULL
    , @CreatedUserId  SMALLINT
    , @LoginId        BIGINT = 0
    , @Result         NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @Csa INT, @SubjectId INT, @MaxMarks DECIMAL(6,2), @Status NVARCHAR(20), @TestDate DATE, @IntMax DECIMAL(6,2), @ExtMax DECIMAL(6,2);
    SELECT @Csa = ClassSectionAllotmentId, @SubjectId = SubjectId, @MaxMarks = MaxMarks, @Status = MarkStatus, @TestDate = TestDate, @IntMax = InternalMax, @ExtMax = ExternalMax
    FROM SchoolAcad.TestSchedule WHERE TestScheduleId = @TestScheduleId AND IsActive = 1;

    IF @Csa IS NULL
    BEGIN
        SET @Result = 'Test paper not found.';
        RETURN 1;
    END
    IF @ActingStaffId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM SchoolAcad.TeacherSubjectAllotment
                                                  WHERE ClassSectionAllotmentId = @Csa AND SubjectId = @SubjectId
                                                    AND StaffId = @ActingStaffId AND IsActive = 1)
    BEGIN
        SET @Result = 'You can enter marks only for your own class-section and subject.';
        RETURN 1;
    END
    IF @Status <> N'Open'
    BEGIN
        SET @Result = CONCAT('Marks are ', LOWER(@Status), ', so they cannot be changed.');
        RETURN 1;
    END
    IF @TestDate > CAST(GETDATE() AS DATE)
    BEGIN
        SET @Result = 'Marks can be entered only on or after the test date.';
        RETURN 1;
    END
    IF ISJSON(@MarksJson) <> 1
    BEGIN
        SET @Result = 'Mark list is not valid.';
        RETURN 1;
    END

    DECLARE @M TABLE (StudentId INT PRIMARY KEY, MarksObtained DECIMAL(6,2), IsAbsent BIT, Remarks NVARCHAR(500), Internal DECIMAL(6,2), [External] DECIMAL(6,2));
    INSERT INTO @M
    SELECT StudentId, MarksObtained, ISNULL(IsAbsent, 0), NULLIF(LTRIM(RTRIM(Remarks)), ''), InternalMarks, ExternalMarks
    FROM OPENJSON(@MarksJson) WITH (StudentId INT '$.StudentId', MarksObtained DECIMAL(6,2) '$.MarksObtained',
                                    IsAbsent BIT '$.IsAbsent', Remarks NVARCHAR(500) '$.Remarks',
                                    InternalMarks DECIMAL(6,2) '$.InternalMarks', ExternalMarks DECIMAL(6,2) '$.ExternalMarks');

    IF @IntMax IS NULL
        UPDATE @M SET Internal = NULL, [External] = NULL;
    ELSE
    BEGIN
        -- split paper: the total is worked out here; only one part entered = saved, but not complete
        IF EXISTS (SELECT 1 FROM @M WHERE Internal < 0 OR Internal > @IntMax OR (IsAbsent = 0 AND ([External] < 0 OR [External] > @ExtMax)))
        BEGIN
            SET @Result = CONCAT('Internal marks must be 0 to ', CAST(@IntMax AS FLOAT), ' and external marks 0 to ', CAST(@ExtMax AS FLOAT), '.');
            RETURN 1;
        END
        UPDATE @M SET [External] = CASE WHEN IsAbsent = 1 THEN NULL ELSE [External] END, MarksObtained = CASE WHEN IsAbsent = 1 THEN NULL ELSE Internal + [External] END;
    END

    IF EXISTS (SELECT 1 FROM @M WHERE IsAbsent = 0 AND (MarksObtained < 0 OR MarksObtained > @MaxMarks))
    BEGIN
        SET @Result = CONCAT('Marks must be between 0 and ', CONVERT(NVARCHAR(10), @MaxMarks), '.');
        RETURN 1;
    END
    IF EXISTS (SELECT 1 FROM @M M WHERE NOT EXISTS (SELECT 1 FROM SchoolAcad.fnTestScheduleStudents(@TestScheduleId) X WHERE X.StudentId = M.StudentId))
    BEGIN
        SET @Result = 'Some students do not sit this paper.';
        RETURN 1;
    END

    BEGIN TRY
        BEGIN TRAN;

        DELETE SM FROM SchoolAcad.StudentMark SM
        INNER JOIN @M M ON M.StudentId = SM.StudentId
        WHERE SM.TestScheduleId = @TestScheduleId AND M.IsAbsent = 0 AND M.MarksObtained IS NULL AND M.Internal IS NULL AND M.[External] IS NULL;

        UPDATE SM SET
              SM.MarksObtained    = CASE WHEN M.IsAbsent = 1 THEN NULL ELSE M.MarksObtained END
            , SM.InternalMarks    = M.Internal
            , SM.ExternalMarks    = M.[External]
            , SM.IsAbsent         = M.IsAbsent
            , SM.Remarks          = M.Remarks
            , SM.ModifiedUserId   = @CreatedUserId
            , SM.ModifiedDateTime = GETDATE()
            , SM.LoginId          = @LoginId
        FROM SchoolAcad.StudentMark SM
        INNER JOIN @M M ON M.StudentId = SM.StudentId
        WHERE SM.TestScheduleId = @TestScheduleId AND (M.IsAbsent = 1 OR M.MarksObtained IS NOT NULL OR M.Internal IS NOT NULL OR M.[External] IS NOT NULL);

        INSERT INTO SchoolAcad.StudentMark (TestScheduleId, StudentId, MarksObtained, InternalMarks, ExternalMarks, IsAbsent, Remarks, CreatedUserId, LoginId)
        SELECT @TestScheduleId, M.StudentId, CASE WHEN M.IsAbsent = 1 THEN NULL ELSE M.MarksObtained END, M.Internal, M.[External], M.IsAbsent, M.Remarks, @CreatedUserId, @LoginId
        FROM @M M
        WHERE (M.IsAbsent = 1 OR M.MarksObtained IS NOT NULL OR M.Internal IS NOT NULL OR M.[External] IS NOT NULL)
          AND NOT EXISTS (SELECT 1 FROM SchoolAcad.StudentMark SM WHERE SM.TestScheduleId = @TestScheduleId AND SM.StudentId = M.StudentId);

        COMMIT TRAN;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 ROLLBACK TRAN;
        SET @Result = ERROR_MESSAGE();
        RETURN 1;
    END CATCH

    SET @Result = CONCAT('Marks saved: ', (SELECT COUNT(1) FROM SchoolAcad.StudentMark WHERE TestScheduleId = @TestScheduleId AND (IsAbsent = 1 OR MarksObtained IS NOT NULL)),
                         ' of ', (SELECT COUNT(1) FROM SchoolAcad.fnTestScheduleStudents(@TestScheduleId)), ' students entered.');
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       MergeTestScheduleStatus  (Mark Entry submit / Mark Verification)
  @Action: Submit (teacher or admin, Open -> Submitted, every student needs a mark)
           Verify (verifier, Submitted -> Verified, locks the marks)
           Return (verifier, Submitted/Verified -> Open, remarks required)
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeTestScheduleStatus', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeTestScheduleStatus AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[MergeTestScheduleStatus]
(
      @TestScheduleId INT
    , @Action         NVARCHAR(20)
    , @Remarks        NVARCHAR(500) = NULL
    , @ActingStaffId  INT = NULL
    , @CanVerify      BIT = 0
    , @CreatedUserId  SMALLINT
    , @LoginId        BIGINT = 0
    , @Result         NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @Remarks = NULLIF(LTRIM(RTRIM(@Remarks)), '');

    DECLARE @Csa INT, @SubjectId INT, @Status NVARCHAR(20);
    SELECT @Csa = ClassSectionAllotmentId, @SubjectId = SubjectId, @Status = MarkStatus
    FROM SchoolAcad.TestSchedule WHERE TestScheduleId = @TestScheduleId AND IsActive = 1;

    IF @Csa IS NULL
    BEGIN
        SET @Result = 'Test paper not found.';
        RETURN 1;
    END

    IF @Action = N'Submit'
    BEGIN
        IF @ActingStaffId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM SchoolAcad.TeacherSubjectAllotment
                                                      WHERE ClassSectionAllotmentId = @Csa AND SubjectId = @SubjectId
                                                        AND StaffId = @ActingStaffId AND IsActive = 1)
        BEGIN
            SET @Result = 'You can submit marks only for your own class-section and subject.';
            RETURN 1;
        END
        IF @Status <> N'Open'
        BEGIN
            SET @Result = CONCAT('Marks are already ', LOWER(@Status), '.');
            RETURN 1;
        END
        DECLARE @Students INT = (SELECT COUNT(1) FROM SchoolAcad.fnTestScheduleStudents(@TestScheduleId));
        DECLARE @Entered INT = (SELECT COUNT(1) FROM SchoolAcad.StudentMark M
                                INNER JOIN SchoolAcad.fnTestScheduleStudents(@TestScheduleId) X ON X.StudentId = M.StudentId
                                WHERE M.TestScheduleId = @TestScheduleId AND (M.IsAbsent = 1 OR M.MarksObtained IS NOT NULL));
        IF @Students = 0 OR @Entered < @Students
        BEGIN
            SET @Result = CONCAT('Enter marks (or Absent) for every student before submitting: ', @Entered, ' of ', @Students, ' done.');
            RETURN 1;
        END
        UPDATE SchoolAcad.TestSchedule SET MarkStatus = N'Submitted', SubmittedUserId = @CreatedUserId, SubmittedDateTime = GETDATE(),
               VerifyRemarks = NULL, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE TestScheduleId = @TestScheduleId;
        SET @Result = 'Marks submitted for verification.';
    END
    ELSE IF @Action IN (N'Verify', N'Return')
    BEGIN
        IF ISNULL(@CanVerify, 0) = 0
        BEGIN
            SET @Result = 'You do not have rights to verify marks.';
            RETURN 1;
        END
        IF @Action = N'Verify'
        BEGIN
            IF @Status <> N'Submitted'
            BEGIN
                SET @Result = 'Only submitted marks can be verified.';
                RETURN 1;
            END
            UPDATE SchoolAcad.TestSchedule SET MarkStatus = N'Verified', VerifiedUserId = @CreatedUserId, VerifiedDateTime = GETDATE(),
                   VerifyRemarks = @Remarks, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
            WHERE TestScheduleId = @TestScheduleId;
            SET @Result = 'Marks verified and locked.';
        END
        ELSE
        BEGIN
            IF @Status = N'Open'
            BEGIN
                SET @Result = 'Marks are still open with the teacher.';
                RETURN 1;
            END
            IF @Remarks IS NULL
            BEGIN
                SET @Result = 'Give a reason when returning marks to the teacher.';
                RETURN 1;
            END
            IF EXISTS (SELECT 1 FROM SchoolAcad.TestSchedule WHERE ParentTestScheduleId = @TestScheduleId AND IsActive = 1)
            BEGIN
                SET @Result = 'A re-test is scheduled from these marks, so they cannot be returned.';
                RETURN 1;
            END
            UPDATE SchoolAcad.TestSchedule SET MarkStatus = N'Open', VerifiedUserId = NULL, VerifiedDateTime = NULL,
                   VerifyRemarks = @Remarks, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
            WHERE TestScheduleId = @TestScheduleId;
            SET @Result = 'Marks returned to the teacher for correction.';
        END
    END
    ELSE
    BEGIN
        SET @Result = 'Action must be Submit, Verify or Return.';
        RETURN 1;
    END

    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       MergeAssignment
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeAssignment', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeAssignment AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[MergeAssignment]
(
      @EditId                    INT = 0
    , @TeacherSubjectAllotmentId INT
    , @Title                     NVARCHAR(200)
    , @AssignmentType            NVARCHAR(30) = N'Individual'
    , @Description               NVARCHAR(2000) = NULL
    , @AssignedDate              DATE = NULL
    , @DueDate                   DATE
    , @MaxMarks                  DECIMAL(6,2) = NULL
    , @AttachmentPath            NVARCHAR(500) = NULL
    , @IsPublished               BIT = 0
    , @IsActive                  BIT
    , @ActingStaffId             INT = NULL
    , @CreatedUserId             SMALLINT
    , @LoginId                   BIGINT = 0
    , @Result                    NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @Title = LTRIM(RTRIM(@Title));
    SET @AssignedDate = ISNULL(@AssignedDate, CAST(GETDATE() AS DATE));
    SET @AssignmentType = ISNULL(@AssignmentType, N'Individual');

    DECLARE @Csa INT, @SubjectId INT, @StaffId INT;
    SELECT @Csa = ClassSectionAllotmentId, @SubjectId = SubjectId, @StaffId = StaffId
    FROM SchoolAcad.TeacherSubjectAllotment WHERE TeacherSubjectAllotmentId = @TeacherSubjectAllotmentId AND IsActive = 1;

    IF ISNULL(@Title, '') = ''
    BEGIN
        SET @Result = 'Title is required.';
        RETURN 1;
    END
    IF @Csa IS NULL
    BEGIN
        SET @Result = 'Pick a class-section and subject.';
        RETURN 1;
    END
    IF @ActingStaffId IS NOT NULL AND @StaffId <> @ActingStaffId
    BEGIN
        SET @Result = 'You can give assignments only for your own class-sections and subjects.';
        RETURN 1;
    END
    IF @AssignmentType NOT IN (N'Individual', N'Group', N'Project', N'Presentation', N'Other')
    BEGIN
        SET @Result = 'Type must be Individual, Group, Project, Presentation or Other.';
        RETURN 1;
    END
    IF @DueDate IS NULL OR @DueDate < @AssignedDate
    BEGIN
        SET @Result = 'Due date cannot be before the assigned date.';
        RETURN 1;
    END
    IF @MaxMarks IS NOT NULL AND @MaxMarks <= 0
    BEGIN
        SET @Result = 'Max marks must be above zero.';
        RETURN 1;
    END

    IF @EditId = 0
    BEGIN
        INSERT INTO SchoolAcad.Assignment (ClassSectionAllotmentId, SubjectId, StaffId, Title, AssignmentType, Description, AssignedDate, DueDate,
                                           MaxMarks, AttachmentPath, IsPublished, IsActive, CreatedUserId, LoginId)
        VALUES (@Csa, @SubjectId, @StaffId, @Title, @AssignmentType, @Description, @AssignedDate, @DueDate,
                @MaxMarks, @AttachmentPath, ISNULL(@IsPublished, 0), @IsActive, @CreatedUserId, @LoginId);
        SET @Result = CASE WHEN @IsPublished = 1 THEN 'Assignment saved and published successfully.' ELSE 'Assignment saved successfully (not published yet).' END;
    END
    ELSE
    BEGIN
        DECLARE @Owner INT = (SELECT StaffId FROM SchoolAcad.Assignment WHERE AssignmentId = @EditId);
        IF @Owner IS NULL
        BEGIN
            SET @Result = 'Assignment record not found.';
            RETURN 1;
        END
        IF @ActingStaffId IS NOT NULL AND @Owner <> @ActingStaffId
        BEGIN
            SET @Result = 'You can change only your own assignments.';
            RETURN 1;
        END
        UPDATE SchoolAcad.Assignment SET
              ClassSectionAllotmentId = @Csa
            , SubjectId               = @SubjectId
            , StaffId                 = @StaffId
            , Title                   = @Title
            , AssignmentType          = @AssignmentType
            , Description             = @Description
            , AssignedDate            = @AssignedDate
            , DueDate                 = @DueDate
            , MaxMarks                = @MaxMarks
            , AttachmentPath          = @AttachmentPath
            , IsPublished             = ISNULL(@IsPublished, 0)
            , IsActive                = @IsActive
            , ModifiedUserId          = @CreatedUserId
            , ModifiedDateTime        = GETDATE()
            , LoginId                 = @LoginId
        WHERE AssignmentId = @EditId;
        SET @Result = 'Assignment updated successfully.';
    END

    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       MergeCircular  (CircularNo CIR<year>-0001 is generated)
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeCircular', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeCircular AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[MergeCircular]
(
      @EditId         INT = 0
    , @CircularDate   DATE = NULL
    , @Subject        NVARCHAR(200)
    , @Content        NVARCHAR(4000)
    , @Audience       NVARCHAR(20) = N'All'
    , @ClassId        INT = NULL
    , @AttachmentPath NVARCHAR(500) = NULL
    , @IsPublished    BIT = 0
    , @IsActive       BIT
    , @CreatedUserId  SMALLINT
    , @LoginId        BIGINT = 0
    , @Result         NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @Subject = LTRIM(RTRIM(@Subject));
    SET @CircularDate = ISNULL(@CircularDate, CAST(GETDATE() AS DATE));
    SET @Audience = ISNULL(@Audience, N'All');

    IF ISNULL(@Subject, '') = '' OR ISNULL(LTRIM(RTRIM(@Content)), '') = ''
    BEGIN
        SET @Result = 'Subject and content are required.';
        RETURN 1;
    END
    IF @Audience NOT IN (N'All', N'Staff', N'Students', N'Parents')
    BEGIN
        SET @Result = 'Audience must be All, Staff, Students or Parents.';
        RETURN 1;
    END
    IF @ClassId IS NOT NULL AND @Audience NOT IN (N'Students', N'Parents')
    BEGIN
        SET @Result = 'A class can be chosen only for a Students or Parents circular.';
        RETURN 1;
    END
    IF @ClassId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM SchoolAcad.ClassMaster WHERE ClassId = @ClassId)
    BEGIN
        SET @Result = 'The specified Class does not exist.';
        RETURN 1;
    END

    IF @EditId = 0
    BEGIN
        DECLARE @No NVARCHAR(30);
        BEGIN TRY
            BEGIN TRAN;
            DECLARE @Prefix NVARCHAR(10) = CONCAT('CIR', YEAR(@CircularDate), '-');
            DECLARE @Next INT = ISNULL((SELECT MAX(CAST(SUBSTRING(CircularNo, LEN(@Prefix) + 1, 10) AS INT))
                                        FROM SchoolAcad.Circular WITH (UPDLOCK, HOLDLOCK)
                                        WHERE CircularNo LIKE @Prefix + '%'), 0) + 1;
            -- a deleted circular's number is not given again
            SELECT @Next = CASE WHEN MAX(N.V) >= @Next THEN MAX(N.V) + 1 ELSE @Next END FROM SchoolAcad.DeletedRecordLog L
            CROSS APPLY (SELECT TRY_CAST(SUBSTRING(L.EntityName, LEN(@Prefix) + 1, 4) AS INT) AS V) N WHERE L.EntityType = N'CIRCULAR' AND L.EntityName LIKE @Prefix + '%';
            SET @No = CONCAT(@Prefix, RIGHT(CONCAT('0000', @Next), 4));
            INSERT INTO SchoolAcad.Circular (CircularNo, CircularDate, Subject, Content, Audience, ClassId, AttachmentPath, IsPublished, IsActive, CreatedUserId, LoginId)
            VALUES (@No, @CircularDate, @Subject, @Content, @Audience, @ClassId, @AttachmentPath, ISNULL(@IsPublished, 0), @IsActive, @CreatedUserId, @LoginId);
            COMMIT TRAN;
        END TRY
        BEGIN CATCH
            IF @@TRANCOUNT > 0 ROLLBACK TRAN;
            SET @Result = ERROR_MESSAGE();
            RETURN 1;
        END CATCH
        SET @Result = CONCAT('Circular ', @No, ' saved successfully', CASE WHEN @IsPublished = 1 THEN ' and published' ELSE ' (not published yet)' END, '.');
    END
    ELSE
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM SchoolAcad.Circular WHERE CircularId = @EditId)
        BEGIN
            SET @Result = 'Circular record not found.';
            RETURN 1;
        END
        UPDATE SchoolAcad.Circular SET
              CircularDate     = @CircularDate
            , Subject          = @Subject
            , Content          = @Content
            , Audience         = @Audience
            , ClassId          = @ClassId
            , AttachmentPath   = @AttachmentPath
            , IsPublished      = ISNULL(@IsPublished, 0)
            , IsActive         = @IsActive
            , ModifiedUserId   = @CreatedUserId
            , ModifiedDateTime = GETDATE()
            , LoginId          = @LoginId
        WHERE CircularId = @EditId;
        SET @Result = 'Circular updated successfully.';
    END

    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       MergeAnnouncement
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeAnnouncement', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeAnnouncement AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[MergeAnnouncement]
(
      @EditId                  INT = 0
    , @Title                   NVARCHAR(200)
    , @Message                 NVARCHAR(2000)
    , @Audience                NVARCHAR(20) = N'All'
    , @ClassSectionAllotmentId INT = NULL
    , @Priority                NVARCHAR(10) = N'Normal'
    , @StartDate               DATE
    , @EndDate                 DATE
    , @IsPublished             BIT = 0
    , @IsActive                BIT
    , @CreatedUserId           SMALLINT
    , @LoginId                 BIGINT = 0
    , @Result                  NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @Title = LTRIM(RTRIM(@Title));
    SET @Audience = ISNULL(@Audience, N'All');
    SET @Priority = ISNULL(@Priority, N'Normal');

    IF ISNULL(@Title, '') = '' OR ISNULL(LTRIM(RTRIM(@Message)), '') = ''
    BEGIN
        SET @Result = 'Title and message are required.';
        RETURN 1;
    END
    IF @Audience NOT IN (N'All', N'Staff', N'Students')
    BEGIN
        SET @Result = 'Audience must be All, Staff or Students.';
        RETURN 1;
    END
    IF @Priority NOT IN (N'Normal', N'High', N'Urgent')
    BEGIN
        SET @Result = 'Priority must be Normal, High or Urgent.';
        RETURN 1;
    END
    IF @ClassSectionAllotmentId IS NOT NULL AND @Audience <> N'Students'
    BEGIN
        SET @Result = 'A class-section can be chosen only for a Students announcement.';
        RETURN 1;
    END
    IF @StartDate IS NULL OR @EndDate IS NULL OR @EndDate < @StartDate
    BEGIN
        SET @Result = 'Show-until date cannot be before the show-from date.';
        RETURN 1;
    END

    IF @EditId = 0
    BEGIN
        INSERT INTO SchoolAcad.Announcement (Title, Message, Audience, ClassSectionAllotmentId, Priority, StartDate, EndDate, IsPublished, IsActive, CreatedUserId, LoginId)
        VALUES (@Title, @Message, @Audience, @ClassSectionAllotmentId, @Priority, @StartDate, @EndDate, ISNULL(@IsPublished, 0), @IsActive, @CreatedUserId, @LoginId);
        SET @Result = CASE WHEN @IsPublished = 1 THEN 'Announcement saved and published successfully.' ELSE 'Announcement saved successfully (not published yet).' END;
    END
    ELSE
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM SchoolAcad.Announcement WHERE AnnouncementId = @EditId)
        BEGIN
            SET @Result = 'Announcement record not found.';
            RETURN 1;
        END
        UPDATE SchoolAcad.Announcement SET
              Title                   = @Title
            , Message                 = @Message
            , Audience                = @Audience
            , ClassSectionAllotmentId = @ClassSectionAllotmentId
            , Priority                = @Priority
            , StartDate               = @StartDate
            , EndDate                 = @EndDate
            , IsPublished             = ISNULL(@IsPublished, 0)
            , IsActive                = @IsActive
            , ModifiedUserId          = @CreatedUserId
            , ModifiedDateTime        = GETDATE()
            , LoginId                 = @LoginId
        WHERE AnnouncementId = @EditId;
        SET @Result = 'Announcement updated successfully.';
    END

    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       MergeEventCategoryMaster / MergeAcademicCalendarEvent
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeEventCategoryMaster', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeEventCategoryMaster AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[MergeEventCategoryMaster]
(
      @EditId        TINYINT = 0
    , @CategoryName  NVARCHAR(100)
    , @ColorCode     NVARCHAR(7) = NULL
    , @IsHoliday     BIT = 0
    , @DisplayOrder  INT = 1
    , @IsActive      BIT
    , @CreatedUserId SMALLINT
    , @LoginId       BIGINT = 0
    , @Result        NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @CategoryName = LTRIM(RTRIM(@CategoryName));
    SET @ColorCode = NULLIF(UPPER(LTRIM(RTRIM(@ColorCode))), '');

    IF ISNULL(@CategoryName, '') = ''
    BEGIN
        SET @Result = 'Category name is required.';
        RETURN 1;
    END
    IF @ColorCode IS NOT NULL AND @ColorCode NOT LIKE '#[0-9A-F][0-9A-F][0-9A-F][0-9A-F][0-9A-F][0-9A-F]'
    BEGIN
        SET @Result = 'Colour must look like #1F8A4C.';
        RETURN 1;
    END
    IF EXISTS (SELECT 1 FROM SchoolAcad.EventCategoryMaster WHERE CategoryName = @CategoryName AND EventCategoryId <> @EditId)
    BEGIN
        SET @Result = 'Category already exists.';
        RETURN 1;
    END

    IF @EditId = 0
    BEGIN
        INSERT INTO SchoolAcad.EventCategoryMaster (CategoryName, ColorCode, IsHoliday, DisplayOrder, IsActive, CreatedUserId, LoginId)
        VALUES (@CategoryName, @ColorCode, ISNULL(@IsHoliday, 0), ISNULL(@DisplayOrder, 1), @IsActive, @CreatedUserId, @LoginId);
        SET @Result = 'Event category saved successfully.';
    END
    ELSE
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM SchoolAcad.EventCategoryMaster WHERE EventCategoryId = @EditId)
        BEGIN
            SET @Result = 'Event category record not found.';
            RETURN 1;
        END
        UPDATE SchoolAcad.EventCategoryMaster SET
              CategoryName     = @CategoryName
            , ColorCode        = @ColorCode
            , IsHoliday        = ISNULL(@IsHoliday, 0)
            , DisplayOrder     = ISNULL(@DisplayOrder, 1)
            , IsActive         = @IsActive
            , ModifiedUserId   = @CreatedUserId
            , ModifiedDateTime = GETDATE()
            , LoginId          = @LoginId
        WHERE EventCategoryId = @EditId;
        SET @Result = 'Event category updated successfully.';
    END

    SET NOCOUNT OFF;
    RETURN 0;
END
GO

-- @ClassIds = JSON array of ClassId, e.g. '[1,3]'. Empty / NULL = all classes.
IF OBJECT_ID(N'SchoolAcad.MergeAcademicCalendarEvent', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeAcademicCalendarEvent AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[MergeAcademicCalendarEvent]
(
      @EditId          INT = 0
    , @AcadYearId      TINYINT
    , @EventCategoryId TINYINT
    , @EventTitle      NVARCHAR(200)
    , @StartDate       DATE
    , @EndDate         DATE = NULL
    , @StartTime       TIME(0) = NULL
    , @EndTime         TIME(0) = NULL
    , @Venue           NVARCHAR(200) = NULL
    , @RoomId          INT = NULL
    , @Description     NVARCHAR(2000) = NULL
    , @ClassIds        NVARCHAR(MAX) = NULL
    , @IsPublished     BIT = 0
    , @IsActive        BIT
    , @CreatedUserId   SMALLINT
    , @LoginId         BIGINT = 0
    , @Result          NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @EventTitle = LTRIM(RTRIM(@EventTitle));
    SET @EndDate = ISNULL(@EndDate, @StartDate);

    DECLARE @YearFrom DATE, @YearTo DATE;
    SELECT @YearFrom = FromDate, @YearTo = ToDate FROM SchoolAcad.AcademicYear WHERE AcadYearId = @AcadYearId;

    DECLARE @C TABLE (ClassId INT PRIMARY KEY);
    IF ISNULL(@ClassIds, '') <> '' AND ISJSON(@ClassIds) = 1
        INSERT INTO @C SELECT DISTINCT TRY_CAST(value AS INT) FROM OPENJSON(@ClassIds) WHERE TRY_CAST(value AS INT) IS NOT NULL;

    IF ISNULL(@EventTitle, '') = ''
    BEGIN
        SET @Result = 'Event title is required.';
        RETURN 1;
    END
    IF @YearFrom IS NULL
    BEGIN
        SET @Result = 'The specified Academic Year does not exist.';
        RETURN 1;
    END
    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.EventCategoryMaster WHERE EventCategoryId = @EventCategoryId)
    BEGIN
        SET @Result = 'The specified Event Category does not exist.';
        RETURN 1;
    END
    IF @StartDate IS NULL OR @EndDate < @StartDate
    BEGIN
        SET @Result = 'End date cannot be before start date.';
        RETURN 1;
    END
    IF @StartDate < @YearFrom OR @EndDate > @YearTo
    BEGIN
        SET @Result = CONCAT('Event dates must fall inside the academic year (', CONVERT(NVARCHAR(10), @YearFrom, 105), ' to ', CONVERT(NVARCHAR(10), @YearTo, 105), ').');
        RETURN 1;
    END
    IF (@StartTime IS NULL AND @EndTime IS NOT NULL) OR (@StartTime IS NOT NULL AND @EndTime IS NULL)
       OR (@StartTime IS NOT NULL AND @StartDate = @EndDate AND @EndTime <= @StartTime)
    BEGIN
        SET @Result = 'Give both start and end time (end after start), or neither for an all-day event.';
        RETURN 1;
    END
    IF EXISTS (SELECT 1 FROM @C C WHERE NOT EXISTS (SELECT 1 FROM SchoolAcad.ClassMaster M WHERE M.ClassId = C.ClassId))
    BEGIN
        SET @Result = 'Some selected classes do not exist.';
        RETURN 1;
    END
    IF @EditId <> 0 AND NOT EXISTS (SELECT 1 FROM SchoolAcad.AcademicCalendarEvent WHERE EventId = @EditId)
    BEGIN
        SET @Result = 'Event record not found.';
        RETURN 1;
    END

    DECLARE @ForAll BIT = CASE WHEN EXISTS (SELECT 1 FROM @C) THEN 0 ELSE 1 END;

    BEGIN TRY
        BEGIN TRAN;
        IF @EditId = 0
        BEGIN
            INSERT INTO SchoolAcad.AcademicCalendarEvent (AcadYearId, EventCategoryId, EventTitle, StartDate, EndDate, StartTime, EndTime, Venue, RoomId,
                                                          Description, IsForAllClasses, IsPublished, IsActive, CreatedUserId, LoginId)
            VALUES (@AcadYearId, @EventCategoryId, @EventTitle, @StartDate, @EndDate, @StartTime, @EndTime, @Venue, @RoomId,
                    @Description, @ForAll, ISNULL(@IsPublished, 0), @IsActive, @CreatedUserId, @LoginId);
            SET @EditId = SCOPE_IDENTITY();
            SET @Result = 'Event saved successfully.';
        END
        ELSE
        BEGIN
            UPDATE SchoolAcad.AcademicCalendarEvent SET
                  AcadYearId       = @AcadYearId
                , EventCategoryId  = @EventCategoryId
                , EventTitle       = @EventTitle
                , StartDate        = @StartDate
                , EndDate          = @EndDate
                , StartTime        = @StartTime
                , EndTime          = @EndTime
                , Venue            = @Venue
                , RoomId           = @RoomId
                , Description      = @Description
                , IsForAllClasses  = @ForAll
                , IsPublished      = ISNULL(@IsPublished, 0)
                , IsActive         = @IsActive
                , ModifiedUserId   = @CreatedUserId
                , ModifiedDateTime = GETDATE()
                , LoginId          = @LoginId
            WHERE EventId = @EditId;
            SET @Result = 'Event updated successfully.';
        END

        DELETE FROM SchoolAcad.AcademicCalendarEventClass WHERE EventId = @EditId AND ClassId NOT IN (SELECT ClassId FROM @C);
        INSERT INTO SchoolAcad.AcademicCalendarEventClass (EventId, ClassId, CreatedUserId, LoginId)
        SELECT @EditId, C.ClassId, @CreatedUserId, @LoginId FROM @C C
        WHERE NOT EXISTS (SELECT 1 FROM SchoolAcad.AcademicCalendarEventClass X WHERE X.EventId = @EditId AND X.ClassId = C.ClassId);
        COMMIT TRAN;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 ROLLBACK TRAN;
        SET @Result = ERROR_MESSAGE();
        RETURN 1;
    END CATCH

    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       MergeStudentPromotion  (Class Promotion / Class Demotion)
  @StudentIds = JSON array, e.g. '[1,2,3]'.
  Promotion : to a higher class (Class Master display order) in a later academic year.
  Demotion  : to a lower class, or the same class again in a later year (detained).
  Moving within the same year changes the student's section row; a later year adds a new enrollment.
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeStudentPromotion', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeStudentPromotion AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[MergeStudentPromotion]
(
      @ChangeType                  NVARCHAR(20)
    , @FromClassSectionAllotmentId INT
    , @ToClassSectionAllotmentId   INT
    , @StudentIds                  NVARCHAR(MAX)
    , @ChangeDate                  DATE = NULL
    , @Reason                      NVARCHAR(1000) = NULL
    , @CreatedUserId               SMALLINT
    , @LoginId                     BIGINT = 0
    , @Result                      NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @ChangeDate = ISNULL(@ChangeDate, CAST(GETDATE() AS DATE));
    SET @Reason = NULLIF(LTRIM(RTRIM(@Reason)), '');

    DECLARE @FromYear TINYINT, @FromYearStart DATE, @FromOrder INT, @ToYear TINYINT, @ToYearStart DATE, @ToOrder INT, @ToMax SMALLINT;
    SELECT @FromYear = CSA.AcadYearId, @FromYearStart = AY.FromDate, @FromOrder = CM.DisplayOrder
    FROM SchoolAcad.ClassSectionAllotment CSA
    INNER JOIN SchoolAcad.AcademicYear AY ON AY.AcadYearId = CSA.AcadYearId
    INNER JOIN SchoolAcad.ClassMaster CM  ON CM.ClassId = CSA.ClassId
    WHERE CSA.ClassSectionAllotmentId = @FromClassSectionAllotmentId;
    SELECT @ToYear = CSA.AcadYearId, @ToYearStart = AY.FromDate, @ToOrder = CM.DisplayOrder, @ToMax = CSA.MaxStrength
    FROM SchoolAcad.ClassSectionAllotment CSA
    INNER JOIN SchoolAcad.AcademicYear AY ON AY.AcadYearId = CSA.AcadYearId
    INNER JOIN SchoolAcad.ClassMaster CM  ON CM.ClassId = CSA.ClassId
    WHERE CSA.ClassSectionAllotmentId = @ToClassSectionAllotmentId AND CSA.IsActive = 1;

    DECLARE @S TABLE (StudentId INT PRIMARY KEY);
    IF ISJSON(@StudentIds) = 1
        INSERT INTO @S SELECT DISTINCT TRY_CAST(value AS INT) FROM OPENJSON(@StudentIds) WHERE TRY_CAST(value AS INT) IS NOT NULL;
    DECLARE @Count INT = (SELECT COUNT(1) FROM @S);

    IF ISNULL(@ChangeType, '') NOT IN (N'Promotion', N'Demotion')
    BEGIN
        SET @Result = 'Change type must be Promotion or Demotion.';
        RETURN 1;
    END
    IF @FromYear IS NULL OR @ToYear IS NULL
    BEGIN
        SET @Result = 'Pick the current class-section and an active target class-section.';
        RETURN 1;
    END
    IF @FromClassSectionAllotmentId = @ToClassSectionAllotmentId
    BEGIN
        SET @Result = 'Target class-section must be different from the current one.';
        RETURN 1;
    END
    IF @Count = 0
    BEGIN
        SET @Result = 'Select at least one student.';
        RETURN 1;
    END
    IF @ChangeType = N'Promotion' AND NOT (@ToOrder > @FromOrder AND @ToYearStart > @FromYearStart)
    BEGIN
        SET @Result = 'Promotion must be to a higher class in a later academic year.';
        RETURN 1;
    END
    IF @ChangeType = N'Demotion' AND NOT ((@ToOrder < @FromOrder AND @ToYearStart >= @FromYearStart)
                                          OR (@ToOrder = @FromOrder AND @ToYearStart > @FromYearStart))
    BEGIN
        SET @Result = 'Demotion must be to a lower class, or to the same class in a later academic year.';
        RETURN 1;
    END
    IF @ChangeType = N'Demotion' AND @Reason IS NULL
    BEGIN
        SET @Result = 'Give a reason for the demotion.';
        RETURN 1;
    END
    IF EXISTS (SELECT 1 FROM @S S WHERE NOT EXISTS (
                   SELECT 1 FROM SchoolAcad.StudentClassEnrollment E
                   INNER JOIN SchoolAcad.StudAdmnInfo ST ON ST.StudentId = E.StudentId AND ST.StudentStatus = N'Active'
                   WHERE E.StudentId = S.StudentId AND E.ClassSectionAllotmentId = @FromClassSectionAllotmentId AND E.IsCurrent = 1))
    BEGIN
        SET @Result = 'Some selected students are not active and current in the selected class-section (already moved?).';
        RETURN 1;
    END
    IF @ToYear <> @FromYear AND EXISTS (SELECT 1 FROM SchoolAcad.StudentClassEnrollment E INNER JOIN @S S ON S.StudentId = E.StudentId
                                        WHERE E.AcadYearId = @ToYear)
    BEGIN
        SET @Result = 'Some selected students already have a class in the target academic year.';
        RETURN 1;
    END
    IF @ToMax IS NOT NULL AND (SELECT COUNT(1) FROM SchoolAcad.StudentClassEnrollment E
                               INNER JOIN SchoolAcad.StudAdmnInfo ST ON ST.StudentId = E.StudentId AND ST.StudentStatus = N'Active'
                               WHERE E.ClassSectionAllotmentId = @ToClassSectionAllotmentId AND E.IsCurrent = 1) + @Count > @ToMax
    BEGIN
        SET @Result = CONCAT('The target section would go over its max strength (', @ToMax, ').');
        RETURN 1;
    END

    BEGIN TRY
        BEGIN TRAN;
        IF @ToYear = @FromYear
        BEGIN
            UPDATE E SET E.ClassSectionAllotmentId = @ToClassSectionAllotmentId, E.RollNo = NULL,
                         E.ModifiedUserId = @CreatedUserId, E.ModifiedDateTime = GETDATE(), E.LoginId = @LoginId
            FROM SchoolAcad.StudentClassEnrollment E INNER JOIN @S S ON S.StudentId = E.StudentId
            WHERE E.ClassSectionAllotmentId = @FromClassSectionAllotmentId;
        END
        ELSE
        BEGIN
            INSERT INTO SchoolAcad.StudentClassEnrollment (StudentId, AcadYearId, ClassSectionAllotmentId, RollNo, IsCurrent, CreatedUserId, LoginId)
            SELECT S.StudentId, @ToYear, @ToClassSectionAllotmentId, E.RollNo, 1, @CreatedUserId, @LoginId
            FROM @S S
            INNER JOIN SchoolAcad.StudentClassEnrollment E ON E.StudentId = S.StudentId AND E.ClassSectionAllotmentId = @FromClassSectionAllotmentId;

            UPDATE E SET E.IsCurrent = 0, E.ModifiedUserId = @CreatedUserId, E.ModifiedDateTime = GETDATE(), E.LoginId = @LoginId
            FROM SchoolAcad.StudentClassEnrollment E INNER JOIN @S S ON S.StudentId = E.StudentId
            WHERE E.ClassSectionAllotmentId = @FromClassSectionAllotmentId;
        END

        INSERT INTO SchoolAcad.StudentStatusHistory (StudentId, ChangeType, FromClassSectionAllotmentId, ToClassSectionAllotmentId, ChangeDate, Reason, CreatedUserId, LoginId)
        SELECT StudentId, @ChangeType, @FromClassSectionAllotmentId, @ToClassSectionAllotmentId, @ChangeDate, @Reason, @CreatedUserId, @LoginId FROM @S;
        COMMIT TRAN;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 ROLLBACK TRAN;
        SET @Result = ERROR_MESSAGE();
        RETURN 1;
    END CATCH

    SET @Result = CONCAT(@Count, CASE WHEN @Count = 1 THEN ' student ' ELSE ' students ' END,
                         CASE WHEN @ChangeType = N'Promotion' THEN 'promoted' ELSE 'demoted' END, ' successfully.');
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       MergeStudentDiscontinue  (Student Discontinuation)
  @Action: Discontinue | TC (transfer certificate) | Rejoin. The student's login is closed / reopened.
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeStudentDiscontinue', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeStudentDiscontinue AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[MergeStudentDiscontinue]
(
      @StudentId     INT
    , @Action        NVARCHAR(20)
    , @ChangeDate    DATE = NULL
    , @Reason        NVARCHAR(1000) = NULL
    , @CreatedUserId SMALLINT
    , @LoginId       BIGINT = 0
    , @Result        NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @ChangeDate = ISNULL(@ChangeDate, CAST(GETDATE() AS DATE));
    SET @Reason = NULLIF(LTRIM(RTRIM(@Reason)), '');

    DECLARE @Status NVARCHAR(20), @Name NVARCHAR(320), @Csa INT, @AdmDate DATE;
    SELECT @Status = StudentStatus, @Name = CONCAT_WS(' ', FirstName, MiddleName, LastName), @AdmDate = AdmissionDate
    FROM SchoolAcad.StudAdmnInfo WHERE StudentId = @StudentId;
    SELECT TOP 1 @Csa = ClassSectionAllotmentId FROM SchoolAcad.StudentClassEnrollment WHERE StudentId = @StudentId AND IsCurrent = 1;

    IF @Status IS NULL
    BEGIN
        SET @Result = 'Student not found.';
        RETURN 1;
    END
    IF ISNULL(@Action, '') NOT IN (N'Discontinue', N'TC', N'Rejoin')
    BEGIN
        SET @Result = 'Action must be Discontinue, TC or Rejoin.';
        RETURN 1;
    END
    IF @Action IN (N'Discontinue', N'TC') AND @Status <> N'Active'
    BEGIN
        SET @Result = CONCAT(@Name, ' is not an active student (', @Status, ').');
        RETURN 1;
    END
    IF @Action = N'Rejoin' AND @Status NOT IN (N'Discontinued', N'TC')
    BEGIN
        SET @Result = CONCAT(@Name, ' is not discontinued.');
        RETURN 1;
    END
    IF @Action <> N'Rejoin' AND @Reason IS NULL
    BEGIN
        SET @Result = 'Give the reason for discontinuing.';
        RETURN 1;
    END
    IF @ChangeDate < @AdmDate OR @ChangeDate > CAST(GETDATE() AS DATE)
    BEGIN
        SET @Result = 'Date must be between the admission date and today.';
        RETURN 1;
    END

    BEGIN TRY
        BEGIN TRAN;
        UPDATE SchoolAcad.StudAdmnInfo SET
              StudentStatus    = CASE @Action WHEN N'Discontinue' THEN N'Discontinued' WHEN N'TC' THEN N'TC' ELSE N'Active' END
            , ModifiedUserId   = @CreatedUserId
            , ModifiedDateTime = SYSDATETIME()
            , LoginId          = @LoginId
        WHERE StudentId = @StudentId;

        UPDATE HR.Users SET IsActive = CASE WHEN @Action = N'Rejoin' THEN 1 ELSE 0 END
        WHERE StudentId = @StudentId;

        INSERT INTO SchoolAcad.StudentStatusHistory (StudentId, ChangeType, FromClassSectionAllotmentId, ToClassSectionAllotmentId, ChangeDate, Reason, CreatedUserId, LoginId)
        VALUES (@StudentId, CASE WHEN @Action = N'Rejoin' THEN N'Rejoined' ELSE N'Discontinued' END,
                CASE WHEN @Action = N'Rejoin' THEN NULL ELSE @Csa END, CASE WHEN @Action = N'Rejoin' THEN @Csa ELSE NULL END,
                @ChangeDate, CASE WHEN @Action = N'TC' THEN CONCAT('TC issued. ', @Reason) ELSE @Reason END, @CreatedUserId, @LoginId);
        COMMIT TRAN;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 ROLLBACK TRAN;
        SET @Result = ERROR_MESSAGE();
        RETURN 1;
    END CATCH

    SET @Result = CONCAT(@Name, CASE @Action WHEN N'Discontinue' THEN ' discontinued' WHEN N'TC' THEN ' marked as TC issued' ELSE ' rejoined' END,
                         ' successfully', CASE WHEN @Action = N'Rejoin' THEN '.' ELSE ' and the login is closed.' END);
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       MergeSchoolProfile  (the one row of SchoolAcad.SchoolProfile)
  @LogoData: a data URL (data:image/png;base64,...). @RemoveLogo = 1 clears it; NULL keeps the current logo.
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeSchoolProfile', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeSchoolProfile AS SELECT 1'
GO

ALTER PROCEDURE [SchoolAcad].[MergeSchoolProfile]
(
      @Address        NVARCHAR(500) = NULL
    , @Phone          NVARCHAR(50)  = NULL
    , @Email          NVARCHAR(150) = NULL
    , @Website        NVARCHAR(150) = NULL
    , @Affiliation    NVARCHAR(200) = NULL
    , @Motto          NVARCHAR(200) = NULL
    , @PrincipalName  NVARCHAR(100) = NULL
    , @LogoData       NVARCHAR(MAX) = NULL
    , @RemoveLogo     BIT = 0
    , @CreatedUserId  SMALLINT
    , @LoginId        BIGINT = 0
    , @Result         NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;

    SET @LogoData = NULLIF(LTRIM(RTRIM(@LogoData)), N'');
    IF @LogoData IS NOT NULL AND @LogoData NOT LIKE N'data:image/%;base64,%'
    BEGIN
        SET @Result = 'The logo must be an image (PNG, JPG, WEBP or SVG).';
        RETURN 1;
    END
    IF @LogoData IS NOT NULL AND LEN(@LogoData) > 700000
    BEGIN
        SET @Result = 'The logo is too large. Use an image under 500 KB.';
        RETURN 1;
    END
    IF NULLIF(LTRIM(RTRIM(@Email)), N'') IS NOT NULL AND @Email NOT LIKE N'%_@_%._%'
    BEGIN
        SET @Result = 'Enter a valid email address.';
        RETURN 1;
    END

    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.SchoolProfile WHERE SchoolProfileId = 1)
    BEGIN
        INSERT INTO SchoolAcad.SchoolProfile (SchoolProfileId, Address, Phone, Email, Website, Affiliation, Motto, PrincipalName, LogoData,
                                              CreatedUserId, LoginId)
        VALUES (1, NULLIF(LTRIM(RTRIM(@Address)), N''), NULLIF(LTRIM(RTRIM(@Phone)), N''), NULLIF(LTRIM(RTRIM(@Email)), N''),
                NULLIF(LTRIM(RTRIM(@Website)), N''), NULLIF(LTRIM(RTRIM(@Affiliation)), N''), NULLIF(LTRIM(RTRIM(@Motto)), N''),
                NULLIF(LTRIM(RTRIM(@PrincipalName)), N''), CASE WHEN @RemoveLogo = 1 THEN NULL ELSE @LogoData END, @CreatedUserId, @LoginId);
    END
    ELSE
    BEGIN
        UPDATE SchoolAcad.SchoolProfile SET
              Address          = NULLIF(LTRIM(RTRIM(@Address)), N'')
            , Phone            = NULLIF(LTRIM(RTRIM(@Phone)), N'')
            , Email            = NULLIF(LTRIM(RTRIM(@Email)), N'')
            , Website          = NULLIF(LTRIM(RTRIM(@Website)), N'')
            , Affiliation      = NULLIF(LTRIM(RTRIM(@Affiliation)), N'')
            , Motto            = NULLIF(LTRIM(RTRIM(@Motto)), N'')
            , PrincipalName    = NULLIF(LTRIM(RTRIM(@PrincipalName)), N'')
            , LogoData         = CASE WHEN @RemoveLogo = 1 THEN NULL ELSE ISNULL(@LogoData, LogoData) END
            , ModifiedUserId   = @CreatedUserId
            , ModifiedDateTime = GETDATE()
            , LoginId          = @LoginId
        WHERE SchoolProfileId = 1;
    END

    SET @Result = 'School profile saved successfully.';
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       MergeStudentPhoto / MergeStaffPhoto
  The API saves the file and passes its path; @PhotoPath NULL removes the photo. JPEG / PNG, 30 KB - 2 MB.
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeStudentPhoto', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeStudentPhoto AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[MergeStudentPhoto]
(
      @StudentId        INT
    , @PhotoPath        NVARCHAR(500) = NULL
    , @PhotoFileName    NVARCHAR(255) = NULL
    , @PhotoContentType NVARCHAR(50)  = NULL
    , @PhotoSizeBytes   INT           = NULL
    , @CreatedUserId    SMALLINT
    , @LoginId          BIGINT = 0
    , @Result           NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.StudAdmnInfo WHERE StudentId = @StudentId)
    BEGIN
        SET @Result = 'Student not found.';
        RETURN 1;
    END
    IF @PhotoPath IS NOT NULL AND (ISNULL(@PhotoContentType, '') NOT IN (N'image/jpeg', N'image/png') OR @PhotoSizeBytes NOT BETWEEN 30720 AND 2097152)
    BEGIN
        SET @Result = 'The photo must be a JPG or PNG image between 30 KB and 2 MB.';
        RETURN 1;
    END

    UPDATE SchoolAcad.StudAdmnInfo SET
          PhotoPath        = @PhotoPath
        , PhotoFileName    = CASE WHEN @PhotoPath IS NULL THEN NULL ELSE LEFT(ISNULL(NULLIF(@PhotoFileName, ''), N'photo'), 255) END
        , PhotoContentType = CASE WHEN @PhotoPath IS NULL THEN NULL ELSE @PhotoContentType END
        , PhotoSizeBytes   = CASE WHEN @PhotoPath IS NULL THEN NULL ELSE @PhotoSizeBytes END
        , ModifiedUserId   = @CreatedUserId
        , ModifiedDateTime = SYSDATETIME()
        , LoginId          = @LoginId
    WHERE StudentId = @StudentId;

    SET @Result = CASE WHEN @PhotoPath IS NULL THEN 'Photo removed.' ELSE 'Photo saved successfully.' END;
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

IF OBJECT_ID(N'Staff.MergeStaffPhoto', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Staff.MergeStaffPhoto AS SELECT 1'
GO
ALTER PROCEDURE [Staff].[MergeStaffPhoto]
(
      @StaffId          INT
    , @PhotoPath        NVARCHAR(500) = NULL
    , @PhotoFileName    NVARCHAR(255) = NULL
    , @PhotoContentType NVARCHAR(50)  = NULL
    , @PhotoSizeBytes   INT           = NULL
    , @CreatedUserId    SMALLINT
    , @LoginId          BIGINT = 0
    , @Result           NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    IF NOT EXISTS (SELECT 1 FROM Staff.BasicInfo WHERE StaffId = @StaffId)
    BEGIN
        SET @Result = 'Staff member not found.';
        RETURN 1;
    END
    IF @PhotoPath IS NOT NULL AND (ISNULL(@PhotoContentType, '') NOT IN (N'image/jpeg', N'image/png') OR @PhotoSizeBytes NOT BETWEEN 30720 AND 2097152)
    BEGIN
        SET @Result = 'The photo must be a JPG or PNG image between 30 KB and 2 MB.';
        RETURN 1;
    END

    UPDATE Staff.BasicInfo SET
          PhotoPath        = @PhotoPath
        , PhotoFileName    = CASE WHEN @PhotoPath IS NULL THEN NULL ELSE LEFT(ISNULL(NULLIF(@PhotoFileName, ''), N'photo'), 255) END
        , PhotoContentType = CASE WHEN @PhotoPath IS NULL THEN NULL ELSE @PhotoContentType END
        , PhotoSizeBytes   = CASE WHEN @PhotoPath IS NULL THEN NULL ELSE @PhotoSizeBytes END
        , ModifiedUserId   = @CreatedUserId
        , ModifiedDateTime = GETDATE()
        , LoginId          = @LoginId
    WHERE StaffId = @StaffId;

    SET @Result = CASE WHEN @PhotoPath IS NULL THEN 'Photo removed.' ELSE 'Photo saved successfully.' END;
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       MergeTransferCertificate
  @EditId = 0 issues a TC (number TC/<year>/0001); > 0 corrects the details of an issued one.
  Issuing also marks the student "TC", closes the login and writes the history (as Student Discontinuation does),
  unless that was already done there.
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeTransferCertificate', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeTransferCertificate AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[MergeTransferCertificate]
(
      @EditId                  INT = 0
    , @StudentId               INT
    , @IssueDate               DATE = NULL
    , @LeavingDate             DATE
    , @ReasonForLeaving        NVARCHAR(500)
    , @ClassAtLeaving          NVARCHAR(100) = NULL
    , @LastExamTaken           NVARCHAR(200) = NULL
    , @ExamResult              NVARCHAR(50)  = NULL
    , @QualifiedForPromotion   NVARCHAR(100) = NULL
    , @SubjectsStudied         NVARCHAR(500) = NULL
    , @MediumOfInstruction     NVARCHAR(50)  = NULL
    , @WorkingDays             DECIMAL(5,1)  = NULL
    , @DaysPresent             DECIMAL(5,1)  = NULL
    , @Conduct                 NVARCHAR(50)  = NULL
    , @FeeDuesCleared          BIT = 1
    , @Remarks                 NVARCHAR(500) = NULL
    , @CreatedUserId           SMALLINT
    , @LoginId                 BIGINT = 0
    , @TcNo                    NVARCHAR(30) = NULL OUTPUT
    , @Result                  NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @IssueDate = ISNULL(@IssueDate, CAST(GETDATE() AS DATE));
    SET @ReasonForLeaving = NULLIF(LTRIM(RTRIM(@ReasonForLeaving)), N'');
    SET @Conduct = ISNULL(NULLIF(LTRIM(RTRIM(@Conduct)), N''), N'Good');

    DECLARE @Status NVARCHAR(20), @Name NVARCHAR(320), @AdmDate DATE;
    SELECT @Status = StudentStatus, @Name = CONCAT_WS(' ', FirstName, MiddleName, LastName), @AdmDate = AdmissionDate
    FROM SchoolAcad.StudAdmnInfo WHERE StudentId = @StudentId;

    DECLARE @Csa INT, @AcadYearId TINYINT, @ClassText NVARCHAR(100);
    SELECT TOP 1 @Csa = E.ClassSectionAllotmentId, @AcadYearId = E.AcadYearId, @ClassText = CONCAT(CM.ClassName, ' - ', SM.SectionName)
    FROM SchoolAcad.StudentClassEnrollment E
    INNER JOIN SchoolAcad.AcademicYear AY           ON AY.AcadYearId = E.AcadYearId
    INNER JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = E.ClassSectionAllotmentId
    INNER JOIN SchoolAcad.ClassMaster CM            ON CM.ClassId = CSA.ClassId
    INNER JOIN SchoolAcad.SectionMaster SM          ON SM.SectionId = CSA.SectionId
    WHERE E.StudentId = @StudentId
    ORDER BY E.IsCurrent DESC, AY.FromDate DESC;

    IF @Status IS NULL
    BEGIN
        SET @Result = 'Student not found.';
        RETURN 1;
    END
    IF @EditId = 0 AND @Status = N'PassedOut'
    BEGIN
        SET @Result = CONCAT(@Name, ' has passed out; issue the TC from the passed-out records.');
        RETURN 1;
    END
    IF @EditId = 0 AND EXISTS (SELECT 1 FROM SchoolAcad.TransferCertificate WHERE StudentId = @StudentId AND IsCancelled = 0)
    BEGIN
        SET @Result = CONCAT('A TC is already issued to ', @Name, '. Open it from the TC register to reprint or correct it.');
        RETURN 1;
    END
    IF @EditId <> 0 AND NOT EXISTS (SELECT 1 FROM SchoolAcad.TransferCertificate WHERE TransferCertificateId = @EditId AND StudentId = @StudentId AND IsCancelled = 0)
    BEGIN
        SET @Result = 'Transfer certificate not found (or cancelled).';
        RETURN 1;
    END
    IF @ReasonForLeaving IS NULL
    BEGIN
        SET @Result = 'Give the reason for leaving.';
        RETURN 1;
    END
    IF @LeavingDate IS NULL OR @LeavingDate < @AdmDate OR @LeavingDate > CAST(GETDATE() AS DATE)
    BEGIN
        SET @Result = 'The date of leaving must be between the admission date and today.';
        RETURN 1;
    END
    IF @IssueDate < @LeavingDate
    BEGIN
        SET @Result = 'The TC cannot be issued before the date of leaving.';
        RETURN 1;
    END
    IF @DaysPresent IS NOT NULL AND (@WorkingDays IS NULL OR @DaysPresent > @WorkingDays OR @DaysPresent < 0)
    BEGIN
        SET @Result = 'Days present must be between 0 and the working days.';
        RETURN 1;
    END

    BEGIN TRY
        BEGIN TRAN;

        IF @EditId = 0
        BEGIN
            DECLARE @YearName NVARCHAR(100) = (SELECT YearName FROM SchoolAcad.AcademicYear WHERE AcadYearId = @AcadYearId);
            DECLARE @Prefix NVARCHAR(20) = CONCAT('TC/', ISNULL(@YearName, YEAR(@IssueDate)), '/');
            DECLARE @Next INT = ISNULL((SELECT MAX(CAST(RIGHT(TcNo, 4) AS INT)) FROM SchoolAcad.TransferCertificate WITH (UPDLOCK, HOLDLOCK)
                                        WHERE TcNo LIKE @Prefix + '%'), 0) + 1;
            SET @TcNo = CONCAT(@Prefix, RIGHT(CONCAT('0000', @Next), 4));

            INSERT INTO SchoolAcad.TransferCertificate
                (TcNo, StudentId, AcadYearId, ClassSectionAllotmentId, ClassAtLeaving, IssueDate, LeavingDate, ReasonForLeaving, LastExamTaken,
                 ExamResult, QualifiedForPromotion, SubjectsStudied, MediumOfInstruction, WorkingDays, DaysPresent, Conduct, FeeDuesCleared,
                 Remarks, CreatedUserId, LoginId)
            VALUES
                (@TcNo, @StudentId, @AcadYearId, @Csa, ISNULL(NULLIF(@ClassAtLeaving, N''), @ClassText), @IssueDate, @LeavingDate, @ReasonForLeaving,
                 NULLIF(@LastExamTaken, N''), NULLIF(@ExamResult, N''), ISNULL(NULLIF(@QualifiedForPromotion, N''), N'Not applicable - left during the academic year'),
                 NULLIF(@SubjectsStudied, N''), NULLIF(@MediumOfInstruction, N''), @WorkingDays, @DaysPresent, @Conduct, ISNULL(@FeeDuesCleared, 1),
                 NULLIF(@Remarks, N''), @CreatedUserId, @LoginId);

            -- not yet marked as left in Student Discontinuation: do it now
            IF @Status IN (N'Active', N'Discontinued')
            BEGIN
                UPDATE SchoolAcad.StudAdmnInfo SET StudentStatus = N'TC', ModifiedUserId = @CreatedUserId, ModifiedDateTime = SYSDATETIME(), LoginId = @LoginId
                WHERE StudentId = @StudentId;
                UPDATE HR.Users SET IsActive = 0 WHERE StudentId = @StudentId;
                IF @Status = N'Active'
                    INSERT INTO SchoolAcad.StudentStatusHistory (StudentId, ChangeType, FromClassSectionAllotmentId, ChangeDate, Reason, CreatedUserId, LoginId)
                    VALUES (@StudentId, N'Discontinued', @Csa, @LeavingDate, CONCAT('TC issued (', @TcNo, '). ', @ReasonForLeaving), @CreatedUserId, @LoginId);
            END
            SET @Result = CONCAT('Transfer certificate ', @TcNo, ' issued to ', @Name, '.');
        END
        ELSE
        BEGIN
            UPDATE SchoolAcad.TransferCertificate SET
                  IssueDate             = @IssueDate
                , LeavingDate           = @LeavingDate
                , ReasonForLeaving      = @ReasonForLeaving
                , ClassAtLeaving        = ISNULL(NULLIF(@ClassAtLeaving, N''), ClassAtLeaving)
                , LastExamTaken         = NULLIF(@LastExamTaken, N'')
                , ExamResult            = NULLIF(@ExamResult, N'')
                , QualifiedForPromotion = ISNULL(NULLIF(@QualifiedForPromotion, N''), QualifiedForPromotion)
                , SubjectsStudied       = NULLIF(@SubjectsStudied, N'')
                , MediumOfInstruction   = NULLIF(@MediumOfInstruction, N'')
                , WorkingDays           = @WorkingDays
                , DaysPresent           = @DaysPresent
                , Conduct               = @Conduct
                , FeeDuesCleared        = ISNULL(@FeeDuesCleared, 1)
                , Remarks               = NULLIF(@Remarks, N'')
                , ModifiedUserId        = @CreatedUserId
                , ModifiedDateTime      = GETDATE()
                , LoginId               = @LoginId
            WHERE TransferCertificateId = @EditId;
            SET @TcNo = (SELECT TcNo FROM SchoolAcad.TransferCertificate WHERE TransferCertificateId = @EditId);
            SET @Result = CONCAT('Transfer certificate ', @TcNo, ' updated.');
        END

        COMMIT TRAN;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 ROLLBACK TRAN;
        SET @TcNo = NULL;
        SET @Result = ERROR_MESSAGE();
        RETURN 1;
    END CATCH

    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       MergeTransferCertificateStatus
  @Action: Printed (counts reprints; the 2nd print onwards says DUPLICATE) | Cancel (needs @CancelReason).
  Cancelling does not bring the student back: use Rejoin in Student Discontinuation for that.
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeTransferCertificateStatus', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeTransferCertificateStatus AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[MergeTransferCertificateStatus]
(
      @TransferCertificateId INT
    , @Action                NVARCHAR(20)
    , @CancelReason          NVARCHAR(500) = NULL
    , @CreatedUserId         SMALLINT
    , @LoginId               BIGINT = 0
    , @Result                NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @TcNo NVARCHAR(30) = (SELECT TcNo FROM SchoolAcad.TransferCertificate WHERE TransferCertificateId = @TransferCertificateId AND IsCancelled = 0);
    IF @TcNo IS NULL
    BEGIN
        SET @Result = 'Transfer certificate not found (or already cancelled).';
        RETURN 1;
    END
    IF @Action = N'Printed'
    BEGIN
        UPDATE SchoolAcad.TransferCertificate SET PrintCount = PrintCount + 1 WHERE TransferCertificateId = @TransferCertificateId;
        SET @Result = CONCAT(@TcNo, ' printed.');
        RETURN 0;
    END
    IF @Action = N'Cancel'
    BEGIN
        IF NULLIF(LTRIM(RTRIM(@CancelReason)), N'') IS NULL
        BEGIN
            SET @Result = 'Give the reason for cancelling the TC.';
            RETURN 1;
        END
        UPDATE SchoolAcad.TransferCertificate SET IsCancelled = 1, CancelReason = @CancelReason,
               ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE TransferCertificateId = @TransferCertificateId;
        SET @Result = CONCAT(@TcNo, ' cancelled. A new TC can now be issued; use Rejoin in Student Discontinuation if the student is coming back.');
        RETURN 0;
    END
    SET @Result = 'Action must be Printed or Cancel.';
    RETURN 1;
END
GO

/*=========================================================================================================
                                       MergeStudentPreviousSchool  (mid-year joining)
  The previous school this academic year: details, its TC and the attendance there (added to this year's totals).
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeStudentPreviousSchool', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeStudentPreviousSchool AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[MergeStudentPreviousSchool]
(
      @StudentId           INT
    , @SchoolName          NVARCHAR(200)
    , @SchoolAddress       NVARCHAR(300) = NULL
    , @Board               NVARCHAR(50)  = NULL
    , @MediumOfInstruction NVARCHAR(50)  = NULL
    , @ClassStudied        NVARCHAR(50)  = NULL
    , @FromDate            DATE = NULL
    , @LeavingDate         DATE = NULL
    , @TcNo                NVARCHAR(50)  = NULL
    , @TcDate              DATE = NULL
    , @WorkingDays         DECIMAL(5,1)  = NULL
    , @DaysPresent         DECIMAL(5,1)  = NULL
    , @Remarks             NVARCHAR(500) = NULL
    , @CreatedUserId       SMALLINT
    , @LoginId             BIGINT = 0
    , @Result              NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @SchoolName = NULLIF(LTRIM(RTRIM(@SchoolName)), N'');

    DECLARE @AcadYearId TINYINT, @YearFrom DATE, @AdmDate DATE;
    SELECT TOP 1 @AcadYearId = E.AcadYearId, @YearFrom = AY.FromDate, @AdmDate = S.AdmissionDate
    FROM SchoolAcad.StudentClassEnrollment E
    INNER JOIN SchoolAcad.AcademicYear AY ON AY.AcadYearId = E.AcadYearId
    INNER JOIN SchoolAcad.StudAdmnInfo S  ON S.StudentId = E.StudentId
    WHERE E.StudentId = @StudentId AND E.IsCurrent = 1;

    IF @AcadYearId IS NULL
    BEGIN
        SET @Result = 'Student is not in a class this year.';
        RETURN 1;
    END
    IF @SchoolName IS NULL
    BEGIN
        SET @Result = 'Enter the previous school name.';
        RETURN 1;
    END
    IF @LeavingDate IS NOT NULL AND @LeavingDate > @AdmDate
    BEGIN
        SET @Result = CONCAT('The date of leaving the previous school must be on or before the joining date here (', CONVERT(NVARCHAR(10), @AdmDate, 103), ').');
        RETURN 1;
    END
    IF @FromDate IS NOT NULL AND @LeavingDate IS NOT NULL AND @FromDate > @LeavingDate
    BEGIN
        SET @Result = '"Studied from" must be before the date of leaving.';
        RETURN 1;
    END
    IF @DaysPresent IS NOT NULL AND (@WorkingDays IS NULL OR @DaysPresent > @WorkingDays OR @DaysPresent < 0)
    BEGIN
        SET @Result = 'Days present must be between 0 and the working days.';
        RETURN 1;
    END
    IF @WorkingDays IS NOT NULL AND (@WorkingDays < 0 OR @WorkingDays > 300)
    BEGIN
        SET @Result = 'Working days must be between 0 and 300.';
        RETURN 1;
    END

    IF EXISTS (SELECT 1 FROM SchoolAcad.StudentPreviousSchool WHERE StudentId = @StudentId AND AcadYearId = @AcadYearId)
    BEGIN
        UPDATE SchoolAcad.StudentPreviousSchool SET
              SchoolName = @SchoolName, SchoolAddress = NULLIF(@SchoolAddress, N''), Board = NULLIF(@Board, N''),
              MediumOfInstruction = NULLIF(@MediumOfInstruction, N''), ClassStudied = NULLIF(@ClassStudied, N''),
              FromDate = @FromDate, LeavingDate = @LeavingDate, TcNo = NULLIF(@TcNo, N''), TcDate = @TcDate,
              WorkingDays = @WorkingDays, DaysPresent = @DaysPresent, Remarks = NULLIF(@Remarks, N''),
              ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE StudentId = @StudentId AND AcadYearId = @AcadYearId;
        SET @Result = 'Previous school details updated.';
    END
    ELSE
    BEGIN
        INSERT INTO SchoolAcad.StudentPreviousSchool
            (StudentId, AcadYearId, SchoolName, SchoolAddress, Board, MediumOfInstruction, ClassStudied, FromDate, LeavingDate, TcNo, TcDate,
             WorkingDays, DaysPresent, Remarks, CreatedUserId, LoginId)
        VALUES
            (@StudentId, @AcadYearId, @SchoolName, NULLIF(@SchoolAddress, N''), NULLIF(@Board, N''), NULLIF(@MediumOfInstruction, N''),
             NULLIF(@ClassStudied, N''), @FromDate, @LeavingDate, NULLIF(@TcNo, N''), @TcDate, @WorkingDays, @DaysPresent, NULLIF(@Remarks, N''),
             @CreatedUserId, @LoginId);
        SET @Result = 'Previous school details saved.';
    END
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       MergeStudentPreviousMarks  (mid-year joining)
  @MarksJson = [{"TestId":3,"SubjectId":1,"MaxMarks":100,"MarksObtained":78,"IsAbsent":false,"Remarks":""}, ...]
  Only papers of the student's class written before the joining date. A row with neither marks nor "absent" clears it.
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeStudentPreviousMarks', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeStudentPreviousMarks AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[MergeStudentPreviousMarks]
(
      @StudentId     INT
    , @MarksJson     NVARCHAR(MAX)
    , @CreatedUserId SMALLINT
    , @LoginId       BIGINT = 0
    , @Result        NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    IF ISJSON(@MarksJson) <> 1
    BEGIN
        SET @Result = 'Marks list is not valid.';
        RETURN 1;
    END

    DECLARE @Csa INT, @AdmDate DATE;
    SELECT TOP 1 @Csa = E.ClassSectionAllotmentId, @AdmDate = S.AdmissionDate
    FROM SchoolAcad.StudentClassEnrollment E INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = E.StudentId
    WHERE E.StudentId = @StudentId AND E.IsCurrent = 1;
    IF @Csa IS NULL
    BEGIN
        SET @Result = 'Student is not in a class this year.';
        RETURN 1;
    END

    DECLARE @M TABLE (TestId INT, SubjectId INT, MaxMarks DECIMAL(6,2), MarksObtained DECIMAL(6,2), IsAbsent BIT, Remarks NVARCHAR(500));
    INSERT INTO @M
    SELECT J.TestId, J.SubjectId, J.MaxMarks, J.MarksObtained, ISNULL(J.IsAbsent, 0), NULLIF(LTRIM(RTRIM(J.Remarks)), N'')
    FROM OPENJSON(@MarksJson) WITH (TestId INT '$.TestId', SubjectId INT '$.SubjectId', MaxMarks DECIMAL(6,2) '$.MaxMarks',
                                    MarksObtained DECIMAL(6,2) '$.MarksObtained', IsAbsent BIT '$.IsAbsent', Remarks NVARCHAR(500) '$.Remarks') J;

    IF EXISTS (SELECT 1 FROM @M M WHERE NOT EXISTS (
                   SELECT 1 FROM SchoolAcad.TestSchedule TS
                   WHERE TS.ClassSectionAllotmentId = @Csa AND TS.TestId = M.TestId AND TS.SubjectId = M.SubjectId
                     AND TS.IsRetest = 0 AND TS.IsActive = 1 AND TS.TestDate < @AdmDate))
    BEGIN
        SET @Result = 'Marks can be brought only for papers of the class written before the student joined.';
        RETURN 1;
    END
    IF EXISTS (SELECT 1 FROM @M WHERE (MarksObtained IS NOT NULL OR IsAbsent = 1) AND (MaxMarks IS NULL OR MaxMarks <= 0))
    BEGIN
        SET @Result = 'Enter the maximum marks of each paper at the previous school.';
        RETURN 1;
    END
    IF EXISTS (SELECT 1 FROM @M WHERE MarksObtained IS NOT NULL AND (MarksObtained < 0 OR MarksObtained > MaxMarks))
    BEGIN
        SET @Result = 'Marks must be between 0 and the maximum marks.';
        RETURN 1;
    END
    IF EXISTS (SELECT 1 FROM @M WHERE IsAbsent = 1 AND MarksObtained IS NOT NULL)
    BEGIN
        SET @Result = 'An absent paper cannot have marks.';
        RETURN 1;
    END

    BEGIN TRY
        BEGIN TRAN;
        -- cleared rows
        DELETE PM FROM SchoolAcad.StudentPreviousMark PM
        INNER JOIN @M M ON M.TestId = PM.TestId AND M.SubjectId = PM.SubjectId
        WHERE PM.StudentId = @StudentId AND M.MarksObtained IS NULL AND M.IsAbsent = 0;

        UPDATE PM SET PM.MaxMarks = M.MaxMarks, PM.MarksObtained = M.MarksObtained, PM.IsAbsent = M.IsAbsent, PM.Remarks = M.Remarks,
                      PM.IsActive = 1, PM.ModifiedUserId = @CreatedUserId, PM.ModifiedDateTime = GETDATE(), PM.LoginId = @LoginId
        FROM SchoolAcad.StudentPreviousMark PM
        INNER JOIN @M M ON M.TestId = PM.TestId AND M.SubjectId = PM.SubjectId
        WHERE PM.StudentId = @StudentId AND (M.MarksObtained IS NOT NULL OR M.IsAbsent = 1);

        INSERT INTO SchoolAcad.StudentPreviousMark (StudentId, TestId, SubjectId, MaxMarks, MarksObtained, IsAbsent, Remarks, CreatedUserId, LoginId)
        SELECT @StudentId, M.TestId, M.SubjectId, M.MaxMarks, M.MarksObtained, M.IsAbsent, M.Remarks, @CreatedUserId, @LoginId
        FROM @M M
        WHERE (M.MarksObtained IS NOT NULL OR M.IsAbsent = 1)
          AND NOT EXISTS (SELECT 1 FROM SchoolAcad.StudentPreviousMark PM WHERE PM.StudentId = @StudentId AND PM.TestId = M.TestId AND PM.SubjectId = M.SubjectId);
        COMMIT TRAN;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 ROLLBACK TRAN;
        SET @Result = ERROR_MESSAGE();
        RETURN 1;
    END CATCH

    SET @Result = CONCAT('Previous school marks saved: ', (SELECT COUNT(1) FROM @M WHERE MarksObtained IS NOT NULL OR IsAbsent = 1), ' papers.');
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       STUDENT DOCUMENTS
  MergeDocumentTypeMaster   : add / edit a document type
  MergeStudentDocument      : the API saves the file and passes its path. One document per student per type -
                              uploading again replaces it (@OldFilePath returns the file to delete).
  MergeStudentDocumentStatus: Verify / Unverify / Remove
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeDocumentTypeMaster', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeDocumentTypeMaster AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[MergeDocumentTypeMaster]
(
      @EditId           INT = 0
    , @DocumentTypeName NVARCHAR(100)
    , @Description      NVARCHAR(300) = NULL
    , @IsMandatory      BIT = 0
    , @NeedsDocumentNo  BIT = 0
    , @DisplayOrder     SMALLINT = 1
    , @IsActive         BIT
    , @CreatedUserId    SMALLINT
    , @LoginId          BIGINT = 0
    , @Result           NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @DocumentTypeName = LTRIM(RTRIM(@DocumentTypeName));
    SET @Description = NULLIF(LTRIM(RTRIM(@Description)), '');

    IF ISNULL(@DocumentTypeName, '') = ''
    BEGIN
        SET @Result = 'Document name is required.';
        RETURN 1;
    END
    IF EXISTS (SELECT 1 FROM SchoolAcad.DocumentTypeMaster WHERE DocumentTypeName = @DocumentTypeName AND DocumentTypeId <> @EditId)
    BEGIN
        SET @Result = 'Document type already exists.';
        RETURN 1;
    END

    IF @EditId = 0
    BEGIN
        INSERT INTO SchoolAcad.DocumentTypeMaster (DocumentTypeName, Description, IsMandatory, NeedsDocumentNo, DisplayOrder, IsActive, CreatedUserId, LoginId)
        VALUES (@DocumentTypeName, @Description, ISNULL(@IsMandatory, 0), ISNULL(@NeedsDocumentNo, 0), ISNULL(@DisplayOrder, 1), @IsActive, @CreatedUserId, @LoginId);
        SET @Result = 'Document type saved successfully.';
    END
    ELSE
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM SchoolAcad.DocumentTypeMaster WHERE DocumentTypeId = @EditId)
        BEGIN
            SET @Result = 'Document type record not found.';
            RETURN 1;
        END
        UPDATE SchoolAcad.DocumentTypeMaster SET
              DocumentTypeName = @DocumentTypeName
            , Description      = @Description
            , IsMandatory      = ISNULL(@IsMandatory, 0)
            , NeedsDocumentNo  = ISNULL(@NeedsDocumentNo, 0)
            , DisplayOrder     = ISNULL(@DisplayOrder, 1)
            , IsActive         = @IsActive
            , ModifiedUserId   = @CreatedUserId
            , ModifiedDateTime = GETDATE()
            , LoginId          = @LoginId
        WHERE DocumentTypeId = @EditId;
        SET @Result = 'Document type updated successfully.';
    END

    SET NOCOUNT OFF;
    RETURN 0;
END
GO

IF OBJECT_ID(N'SchoolAcad.MergeStudentDocument', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeStudentDocument AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[MergeStudentDocument]
(
      @StudentId        INT
    , @DocumentTypeId   SMALLINT
    , @DocumentNo       NVARCHAR(50)  = NULL
    , @IssuedDate       DATE          = NULL
    , @Remarks          NVARCHAR(500) = NULL
    , @FilePath         NVARCHAR(500) = NULL     -- NULL: change only the number / date / remarks of the uploaded document
    , @FileName         NVARCHAR(255) = NULL
    , @ContentType      NVARCHAR(50)  = NULL
    , @SizeBytes        INT           = NULL
    , @CreatedUserId    SMALLINT
    , @LoginId          BIGINT = 0
    , @OldFilePath      NVARCHAR(500) = NULL OUTPUT
    , @Result           NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @DocumentNo = NULLIF(LTRIM(RTRIM(@DocumentNo)), '');
    SET @Remarks    = NULLIF(LTRIM(RTRIM(@Remarks)), '');
    SET @OldFilePath = NULL;

    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.StudAdmnInfo WHERE StudentId = @StudentId)
    BEGIN
        SET @Result = 'Student not found.';
        RETURN 1;
    END
    DECLARE @TypeName NVARCHAR(100), @TypeActive BIT;
    SELECT @TypeName = DocumentTypeName, @TypeActive = IsActive FROM SchoolAcad.DocumentTypeMaster WHERE DocumentTypeId = @DocumentTypeId;
    IF @TypeName IS NULL
    BEGIN
        SET @Result = 'Document type not found.';
        RETURN 1;
    END
    IF @FilePath IS NOT NULL AND (ISNULL(@ContentType, '') NOT IN (N'application/pdf', N'image/jpeg', N'image/png') OR ISNULL(@SizeBytes, 0) NOT BETWEEN 1 AND 5242880)
    BEGIN
        SET @Result = 'The document must be a PDF, JPG or PNG file of up to 5 MB.';
        RETURN 1;
    END
    IF @IssuedDate > CAST(GETDATE() AS DATE)
    BEGIN
        SET @Result = 'Issued date cannot be in the future.';
        RETURN 1;
    END
    IF @DocumentTypeId = (SELECT TOP 1 DocumentTypeId FROM SchoolAcad.DocumentTypeMaster WHERE DocumentTypeName = N'Aadhaar Card')
       AND @DocumentNo IS NOT NULL AND REPLACE(@DocumentNo, ' ', '') NOT LIKE REPLICATE('[0-9]', 12)
    BEGIN
        SET @Result = 'Aadhaar number must be 12 digits.';
        RETURN 1;
    END

    DECLARE @Id INT, @OldPath NVARCHAR(500);
    SELECT @Id = StudentDocumentId, @OldPath = FilePath FROM SchoolAcad.StudentDocument
    WHERE StudentId = @StudentId AND DocumentTypeId = @DocumentTypeId AND IsActive = 1;

    IF @Id IS NULL
    BEGIN
        IF @FilePath IS NULL
        BEGIN
            SET @Result = CONCAT('Choose the ', @TypeName, ' file to upload.');
            RETURN 1;
        END
        IF @TypeActive = 0
        BEGIN
            SET @Result = CONCAT(@TypeName, ' is no longer collected (inactive document type).');
            RETURN 1;
        END
        INSERT INTO SchoolAcad.StudentDocument (StudentId, DocumentTypeId, DocumentNo, IssuedDate, FilePath, FileName, ContentType, SizeBytes, Remarks, CreatedUserId, LoginId)
        VALUES (@StudentId, @DocumentTypeId, @DocumentNo, @IssuedDate, @FilePath, LEFT(ISNULL(NULLIF(@FileName, ''), N'document'), 255), @ContentType, @SizeBytes, @Remarks, @CreatedUserId, @LoginId);
        SET @Result = CONCAT(@TypeName, ' uploaded successfully.');
    END
    ELSE
    BEGIN
        UPDATE SchoolAcad.StudentDocument SET
              DocumentNo       = @DocumentNo
            , IssuedDate       = @IssuedDate
            , Remarks          = @Remarks
            , FilePath         = ISNULL(@FilePath, FilePath)
            , FileName         = CASE WHEN @FilePath IS NULL THEN FileName ELSE LEFT(ISNULL(NULLIF(@FileName, ''), N'document'), 255) END
            , ContentType      = ISNULL(@ContentType, ContentType)
            , SizeBytes        = ISNULL(@SizeBytes, SizeBytes)
            -- a new file must be checked again
            , IsVerified       = CASE WHEN @FilePath IS NULL THEN IsVerified ELSE 0 END
            , VerifiedUserId   = CASE WHEN @FilePath IS NULL THEN VerifiedUserId END
            , VerifiedDateTime = CASE WHEN @FilePath IS NULL THEN VerifiedDateTime END
            , ModifiedUserId   = @CreatedUserId
            , ModifiedDateTime = GETDATE()
            , LoginId          = @LoginId
        WHERE StudentDocumentId = @Id;
        IF @FilePath IS NOT NULL SET @OldFilePath = @OldPath;
        SET @Result = CONCAT(@TypeName, CASE WHEN @FilePath IS NULL THEN ' details updated.' ELSE ' replaced successfully.' END);
    END

    SET NOCOUNT OFF;
    RETURN 0;
END
GO

IF OBJECT_ID(N'SchoolAcad.MergeStudentDocumentStatus', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeStudentDocumentStatus AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[MergeStudentDocumentStatus]
(
      @StudentDocumentId INT
    , @Action            NVARCHAR(20)             -- Verify / Unverify / Remove
    , @CreatedUserId     SMALLINT
    , @LoginId           BIGINT = 0
    , @OldFilePath       NVARCHAR(500) = NULL OUTPUT
    , @Result            NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @OldFilePath = NULL;
    DECLARE @TypeName NVARCHAR(100), @Path NVARCHAR(500);
    SELECT @TypeName = DT.DocumentTypeName, @Path = D.FilePath
    FROM SchoolAcad.StudentDocument D INNER JOIN SchoolAcad.DocumentTypeMaster DT ON DT.DocumentTypeId = D.DocumentTypeId
    WHERE D.StudentDocumentId = @StudentDocumentId AND D.IsActive = 1;
    IF @TypeName IS NULL
    BEGIN
        SET @Result = 'Document not found.';
        RETURN 1;
    END

    IF @Action = N'Verify' OR @Action = N'Unverify'
    BEGIN
        UPDATE SchoolAcad.StudentDocument SET
              IsVerified       = CASE WHEN @Action = N'Verify' THEN 1 ELSE 0 END
            , VerifiedUserId   = CASE WHEN @Action = N'Verify' THEN @CreatedUserId END
            , VerifiedDateTime = CASE WHEN @Action = N'Verify' THEN GETDATE() END
            , ModifiedUserId   = @CreatedUserId
            , ModifiedDateTime = GETDATE()
            , LoginId          = @LoginId
        WHERE StudentDocumentId = @StudentDocumentId;
        SET @Result = CONCAT(@TypeName, CASE WHEN @Action = N'Verify' THEN ' marked as verified.' ELSE ' marked as not verified.' END);
    END
    ELSE IF @Action = N'Remove'
    BEGIN
        UPDATE SchoolAcad.StudentDocument SET IsActive = 0, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE StudentDocumentId = @StudentDocumentId;
        SET @OldFilePath = @Path;
        SET @Result = CONCAT(@TypeName, ' removed.');
    END
    ELSE
    BEGIN
        SET @Result = 'Unknown action.';
        RETURN 1;
    END

    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       HR.MergeUserUsage
  One heartbeat from the browser: adds @Seconds (at most 120 per call) to the user's time for today and screen.
============================================================================================================*/
IF OBJECT_ID(N'HR.MergeUserUsage', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE HR.MergeUserUsage AS SELECT 1'
GO
ALTER PROCEDURE [HR].[MergeUserUsage]
(
      @UserId        SMALLINT
    , @ScreenCode    NVARCHAR(50) = NULL
    , @Seconds       INT
    , @LoginId       BIGINT = 0
    , @Result        NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    IF @Seconds IS NULL OR @Seconds <= 0
    BEGIN
        SET @Result = 'Nothing to record.';
        RETURN 0;
    END
    IF @Seconds > 120 SET @Seconds = 120;          -- never more than two minutes per heartbeat
    SET @ScreenCode = UPPER(LEFT(ISNULL(LTRIM(RTRIM(@ScreenCode)), N''), 50));
    IF @ScreenCode <> N'' AND NOT EXISTS (SELECT 1 FROM HR.ScreenMaster WHERE ScreenCode = @ScreenCode) SET @ScreenCode = N'';

    DECLARE @Today DATE = CAST(GETDATE() AS DATE);
    UPDATE HR.UserUsageDaily SET Seconds = Seconds + @Seconds, LastSeen = GETDATE(), LoginId = @LoginId
    WHERE UserId = @UserId AND UsageDate = @Today AND ScreenCode = @ScreenCode;
    IF @@ROWCOUNT = 0
        INSERT INTO HR.UserUsageDaily (UserId, UsageDate, ScreenCode, Seconds, LoginId)
        VALUES (@UserId, @Today, @ScreenCode, @Seconds, @LoginId);

    SET @Result = 'Recorded.';
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       USER SUGGESTIONS (audit on every change)
  MergeUserSuggestion       : add (@EditId = 0) or update. The author can change their own suggestion while it is Open;
                              an admin can change any one and set Status / AdminResponse. Every update stamps
                              ModifiedUserId / ModifiedDateTime and writes the old and new values to UserSuggestionAudit.
  MergeUserSuggestionDelete : soft delete: IsDeleted, DeletedUserId, DeletedDateTime + an audit row (author while Open, or admin).
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeUserSuggestion', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeUserSuggestion AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[MergeUserSuggestion]
(
      @EditId         INT = 0
    , @Title          NVARCHAR(200)
    , @Category       NVARCHAR(30)
    , @ScreenName     NVARCHAR(100) = NULL
    , @Description    NVARCHAR(2000)
    , @Priority       NVARCHAR(10)
    , @Status         NVARCHAR(20) = NULL
    , @AdminResponse  NVARCHAR(1000) = NULL
    , @IsAdmin        BIT = 0
    , @CreatedUserId  SMALLINT
    , @LoginId        BIGINT = 0
    , @Result         NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @Title = LTRIM(RTRIM(@Title)); SET @Description = LTRIM(RTRIM(@Description));
    IF LEN(ISNULL(@Title, N'')) < 5 BEGIN SET @Result = 'Title: at least 5 characters.'; RETURN 1; END
    IF LEN(ISNULL(@Description, N'')) < 10 BEGIN SET @Result = 'Description: at least 10 characters.'; RETURN 1; END
    IF ISNULL(@Category, N'') NOT IN (N'Feature', N'Improvement', N'Problem', N'Other') BEGIN SET @Result = 'Choose the category.'; RETURN 1; END
    IF ISNULL(@Priority, N'') NOT IN (N'Low', N'Medium', N'High') BEGIN SET @Result = 'Choose the priority.'; RETURN 1; END
    IF @Status IS NOT NULL AND @Status NOT IN (N'Open', N'Under Review', N'Planned', N'Done', N'Rejected') BEGIN SET @Result = 'Status is not valid.'; RETURN 1; END

    IF ISNULL(@EditId, 0) = 0
    BEGIN
        INSERT INTO SchoolAcad.UserSuggestion (Title, Category, ScreenName, Description, Priority, CreatedUserId, LoginId)
        VALUES (@Title, @Category, NULLIF(LTRIM(RTRIM(@ScreenName)), N''), @Description, @Priority, @CreatedUserId, @LoginId);
        DECLARE @NewId INT = SCOPE_IDENTITY();
        INSERT INTO SchoolAcad.UserSuggestionAudit (SuggestionId, Action, ActionUserId, NewValues, LoginId)
        SELECT @NewId, N'Created', @CreatedUserId, (SELECT Title, Category, ScreenName, Description, Priority, Status FROM SchoolAcad.UserSuggestion WHERE SuggestionId = @NewId FOR JSON PATH, WITHOUT_ARRAY_WRAPPER), @LoginId;
        SET @Result = 'Thank you. Your suggestion is saved.';
        RETURN 0;
    END

    DECLARE @Owner SMALLINT, @OldStatus NVARCHAR(20), @Deleted BIT;
    SELECT @Owner = CreatedUserId, @OldStatus = Status, @Deleted = IsDeleted FROM SchoolAcad.UserSuggestion WHERE SuggestionId = @EditId;
    IF @Owner IS NULL OR @Deleted = 1 BEGIN SET @Result = 'Suggestion not found.'; RETURN 1; END
    IF @IsAdmin = 0 AND @Owner <> @CreatedUserId BEGIN SET @Result = 'You can change only your own suggestions.'; RETURN 1; END
    IF @IsAdmin = 0 AND @OldStatus <> N'Open' BEGIN SET @Result = CONCAT('This suggestion is already ', LOWER(@OldStatus), ' and can no longer be changed.'); RETURN 1; END

    DECLARE @Old NVARCHAR(MAX) = (SELECT Title, Category, ScreenName, Description, Priority, Status, AdminResponse FROM SchoolAcad.UserSuggestion WHERE SuggestionId = @EditId FOR JSON PATH, WITHOUT_ARRAY_WRAPPER);
    SET XACT_ABORT ON;
    BEGIN TRAN;
    UPDATE SchoolAcad.UserSuggestion SET Title = @Title, Category = @Category, ScreenName = NULLIF(LTRIM(RTRIM(@ScreenName)), N''), Description = @Description,
           Priority = @Priority,
           Status = CASE WHEN @IsAdmin = 1 AND @Status IS NOT NULL THEN @Status ELSE Status END,
           AdminResponse = CASE WHEN @IsAdmin = 1 THEN NULLIF(LTRIM(RTRIM(@AdminResponse)), N'') ELSE AdminResponse END,
           ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
    WHERE SuggestionId = @EditId;
    DECLARE @New NVARCHAR(MAX) = (SELECT Title, Category, ScreenName, Description, Priority, Status, AdminResponse FROM SchoolAcad.UserSuggestion WHERE SuggestionId = @EditId FOR JSON PATH, WITHOUT_ARRAY_WRAPPER);
    IF ISNULL(@Old, N'') <> ISNULL(@New, N'')
        INSERT INTO SchoolAcad.UserSuggestionAudit (SuggestionId, Action, ActionUserId, OldValues, NewValues, LoginId)
        VALUES (@EditId, CASE WHEN @IsAdmin = 1 AND @Status IS NOT NULL AND @Status <> @OldStatus THEN N'Status' ELSE N'Updated' END, @CreatedUserId, @Old, @New, @LoginId);
    COMMIT TRAN;
    SET @Result = 'Suggestion updated.';
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

IF OBJECT_ID(N'SchoolAcad.MergeUserSuggestionDelete', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeUserSuggestionDelete AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[MergeUserSuggestionDelete] ( @SuggestionId INT, @IsAdmin BIT = 0, @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Owner SMALLINT, @Status NVARCHAR(20), @Deleted BIT;
    SELECT @Owner = CreatedUserId, @Status = Status, @Deleted = IsDeleted FROM SchoolAcad.UserSuggestion WHERE SuggestionId = @SuggestionId;
    IF @Owner IS NULL OR @Deleted = 1 BEGIN SET @Result = 'Suggestion not found (it may already be deleted).'; RETURN 1; END
    IF @IsAdmin = 0 AND @Owner <> @CreatedUserId BEGIN SET @Result = 'You can delete only your own suggestions.'; RETURN 1; END
    IF @IsAdmin = 0 AND @Status <> N'Open' BEGIN SET @Result = CONCAT('This suggestion is already ', LOWER(@Status), ' and can no longer be deleted.'); RETURN 1; END
    SET XACT_ABORT ON;
    BEGIN TRAN;
    INSERT INTO SchoolAcad.UserSuggestionAudit (SuggestionId, Action, ActionUserId, OldValues, LoginId)
    SELECT @SuggestionId, N'Deleted', @CreatedUserId, (SELECT Title, Category, ScreenName, Description, Priority, Status, AdminResponse FROM SchoolAcad.UserSuggestion WHERE SuggestionId = @SuggestionId FOR JSON PATH, WITHOUT_ARRAY_WRAPPER), @LoginId;
    UPDATE SchoolAcad.UserSuggestion SET IsDeleted = 1, DeletedUserId = @CreatedUserId, DeletedDateTime = GETDATE(), LoginId = @LoginId WHERE SuggestionId = @SuggestionId;
    COMMIT TRAN;
    SET @Result = 'Suggestion deleted.';
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       ALUMNI
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeAlumni', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeAlumni AS SELECT 1'
GO
/* Picking the student fills name, roll no, admission no and last class from the records (typed values win). */
ALTER PROCEDURE [SchoolAcad].[MergeAlumni]
(
      @EditId INT = 0, @StudentId INT = NULL, @StudentName NVARCHAR(200) = NULL, @RollNo SMALLINT = NULL, @AdmissionNo NVARCHAR(30) = NULL
    , @LastClass NVARCHAR(60) = NULL, @PassedOutYear SMALLINT, @CollegeName NVARCHAR(200) = NULL, @Course NVARCHAR(150) = NULL
    , @HigherEducation NVARCHAR(500) = NULL, @Skills NVARCHAR(500) = NULL, @Email NVARCHAR(150) = NULL, @MobileNo NVARCHAR(20) = NULL
    , @LinkedInUrl NVARCHAR(300) = NULL, @InstagramUrl NVARCHAR(300) = NULL, @FacebookUrl NVARCHAR(300) = NULL, @OtherProfileUrl NVARCHAR(300) = NULL
    , @Achievements NVARCHAR(1000) = NULL, @IsEmployed BIT = 0, @Employer NVARCHAR(200) = NULL, @JobTitle NVARCHAR(150) = NULL
    , @WorkLocation NVARCHAR(150) = NULL, @Remarks NVARCHAR(500) = NULL, @IsActive BIT = 1
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    IF @StudentId IS NOT NULL
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM SchoolAcad.StudAdmnInfo WHERE StudentId = @StudentId) BEGIN SET @Result = 'Student not found.'; RETURN 1; END
        IF EXISTS (SELECT 1 FROM SchoolAcad.StudentAlumni WHERE StudentId = @StudentId AND IsActive = 1 AND AlumniId <> ISNULL(@EditId, 0))
        BEGIN SET @Result = 'This student is already in the alumni list.'; RETURN 1; END
        SELECT TOP 1 @StudentName = ISNULL(NULLIF(LTRIM(RTRIM(@StudentName)), N''), CONCAT_WS(' ', S.FirstName, S.MiddleName, S.LastName)),
               @AdmissionNo = ISNULL(NULLIF(@AdmissionNo, N''), S.AdmissionNo), @RollNo = ISNULL(@RollNo, E.RollNo),
               @LastClass = ISNULL(NULLIF(@LastClass, N''), CONCAT(CM.ClassName, N' - ', SM.SectionName))
        FROM SchoolAcad.StudAdmnInfo S
        LEFT JOIN SchoolAcad.StudentClassEnrollment E ON E.StudentId = S.StudentId
        LEFT JOIN SchoolAcad.ClassSectionAllotment CSA ON CSA.ClassSectionAllotmentId = E.ClassSectionAllotmentId
        LEFT JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = CSA.ClassId
        LEFT JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = CSA.SectionId
        WHERE S.StudentId = @StudentId ORDER BY E.IsCurrent DESC, E.AcadYearId DESC;
    END
    SET @StudentName = LTRIM(RTRIM(@StudentName));
    IF ISNULL(@StudentName, N'') = N'' BEGIN SET @Result = 'Pick the student or type the name.'; RETURN 1; END
    IF @PassedOutYear IS NULL OR @PassedOutYear NOT BETWEEN 1950 AND YEAR(GETDATE()) + 1 BEGIN SET @Result = 'Year of passing out is not valid.'; RETURN 1; END
    IF @Email IS NOT NULL AND @Email <> N'' AND @Email NOT LIKE N'%_@_%._%' BEGIN SET @Result = 'Email is not valid.'; RETURN 1; END
    IF @IsEmployed = 1 AND ISNULL(LTRIM(RTRIM(@Employer)), N'') = N'' BEGIN SET @Result = 'Enter the employer (or untick "Employed").'; RETURN 1; END

    IF ISNULL(@EditId, 0) = 0
    BEGIN
        INSERT INTO SchoolAcad.StudentAlumni (StudentId, StudentName, RollNo, AdmissionNo, LastClass, PassedOutYear, CollegeName, Course, HigherEducation, Skills,
            Email, MobileNo, LinkedInUrl, InstagramUrl, FacebookUrl, OtherProfileUrl, Achievements, IsEmployed, Employer, JobTitle, WorkLocation, Remarks, IsActive,
            CreatedUserId, LoginId)
        VALUES (@StudentId, @StudentName, @RollNo, NULLIF(@AdmissionNo, N''), NULLIF(@LastClass, N''), @PassedOutYear, NULLIF(@CollegeName, N''), NULLIF(@Course, N''),
            NULLIF(@HigherEducation, N''), NULLIF(@Skills, N''), NULLIF(@Email, N''), NULLIF(@MobileNo, N''), NULLIF(@LinkedInUrl, N''), NULLIF(@InstagramUrl, N''),
            NULLIF(@FacebookUrl, N''), NULLIF(@OtherProfileUrl, N''), NULLIF(@Achievements, N''), ISNULL(@IsEmployed, 0), NULLIF(@Employer, N''), NULLIF(@JobTitle, N''),
            NULLIF(@WorkLocation, N''), NULLIF(@Remarks, N''), ISNULL(@IsActive, 1), @CreatedUserId, @LoginId);
        SET @Result = 'Alumni details saved.';
        RETURN 0;
    END
    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.StudentAlumni WHERE AlumniId = @EditId) BEGIN SET @Result = 'Alumni record not found.'; RETURN 1; END
    UPDATE SchoolAcad.StudentAlumni SET StudentId = @StudentId, StudentName = @StudentName, RollNo = @RollNo, AdmissionNo = NULLIF(@AdmissionNo, N''),
        LastClass = NULLIF(@LastClass, N''), PassedOutYear = @PassedOutYear, CollegeName = NULLIF(@CollegeName, N''), Course = NULLIF(@Course, N''),
        HigherEducation = NULLIF(@HigherEducation, N''), Skills = NULLIF(@Skills, N''), Email = NULLIF(@Email, N''), MobileNo = NULLIF(@MobileNo, N''),
        LinkedInUrl = NULLIF(@LinkedInUrl, N''), InstagramUrl = NULLIF(@InstagramUrl, N''), FacebookUrl = NULLIF(@FacebookUrl, N''), OtherProfileUrl = NULLIF(@OtherProfileUrl, N''),
        Achievements = NULLIF(@Achievements, N''), IsEmployed = ISNULL(@IsEmployed, 0), Employer = NULLIF(@Employer, N''), JobTitle = NULLIF(@JobTitle, N''),
        WorkLocation = NULLIF(@WorkLocation, N''), Remarks = NULLIF(@Remarks, N''), IsActive = ISNULL(@IsActive, 1),
        ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
    WHERE AlumniId = @EditId;
    SET @Result = 'Alumni details updated.';
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       STAFF LEAVE
============================================================================================================*/
IF OBJECT_ID(N'Staff.MergeLeaveType', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Staff.MergeLeaveType AS SELECT 1'
GO
ALTER PROCEDURE [Staff].[MergeLeaveType]
(
      @EditId INT = 0, @LeaveTypeName NVARCHAR(50), @ShortCode NVARCHAR(5), @DaysPerYear DECIMAL(4,1), @IsPaid BIT = 1, @DisplayOrder TINYINT = 1
    , @IsActive BIT = 1, @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @LeaveTypeName = LTRIM(RTRIM(@LeaveTypeName)); SET @ShortCode = UPPER(LTRIM(RTRIM(@ShortCode)));
    IF ISNULL(@LeaveTypeName, N'') = N'' OR ISNULL(@ShortCode, N'') = N'' BEGIN SET @Result = 'Leave type and short code are required.'; RETURN 1; END
    IF ISNULL(@DaysPerYear, -1) NOT BETWEEN 0 AND 365 BEGIN SET @Result = 'Days per year: 0 to 365 (0 = no limit).'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM Staff.LeaveType WHERE (LeaveTypeName = @LeaveTypeName OR ShortCode = @ShortCode) AND LeaveTypeId <> ISNULL(@EditId, 0))
    BEGIN SET @Result = 'Leave type or short code already exists.'; RETURN 1; END
    IF ISNULL(@EditId, 0) = 0
    BEGIN
        INSERT INTO Staff.LeaveType (LeaveTypeName, ShortCode, DaysPerYear, IsPaid, DisplayOrder, IsActive, CreatedUserId, LoginId)
        VALUES (@LeaveTypeName, @ShortCode, @DaysPerYear, ISNULL(@IsPaid, 1), ISNULL(@DisplayOrder, 1), ISNULL(@IsActive, 1), @CreatedUserId, @LoginId);
        SET @Result = 'Leave type saved successfully.';
    END
    ELSE
    BEGIN
        UPDATE Staff.LeaveType SET LeaveTypeName = @LeaveTypeName, ShortCode = @ShortCode, DaysPerYear = @DaysPerYear, IsPaid = ISNULL(@IsPaid, 1),
               DisplayOrder = ISNULL(@DisplayOrder, 1), IsActive = ISNULL(@IsActive, 1), ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE LeaveTypeId = @EditId;
        SET @Result = 'Leave type updated successfully.';
    END
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

IF OBJECT_ID(N'Staff.MergeLeaveRequest', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Staff.MergeLeaveRequest AS SELECT 1'
GO
/* A staff member applies for leave. Days counted = dates in the range that are not Sundays or school holidays
   (half day = 0.5). Refused when it overlaps another pending / approved request or exceeds the balance. */
ALTER PROCEDURE [Staff].[MergeLeaveRequest]
(
      @StaffId INT, @LeaveTypeId TINYINT, @FromDate DATE, @ToDate DATE, @DaySession NVARCHAR(10) = N'Full', @Reason NVARCHAR(500)
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @LeaveRequestId INT = NULL OUTPUT, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @DaySession = ISNULL(NULLIF(@DaySession, N''), N'Full');
    IF NOT EXISTS (SELECT 1 FROM Staff.BasicInfo WHERE StaffId = @StaffId AND IsActive = 1) BEGIN SET @Result = 'Staff record not found.'; RETURN 1; END
    IF @FromDate IS NULL OR @ToDate IS NULL OR @ToDate < @FromDate BEGIN SET @Result = '''To'' date must be on or after ''From'' date.'; RETURN 1; END
    IF @DaySession NOT IN (N'Full', N'FN', N'AN') BEGIN SET @Result = 'Session must be full day, forenoon or afternoon.'; RETURN 1; END
    IF @DaySession <> N'Full' AND @ToDate <> @FromDate BEGIN SET @Result = 'A half-day leave is for one date only.'; RETURN 1; END
    IF DATEDIFF(DAY, @FromDate, @ToDate) > 90 BEGIN SET @Result = 'One request can be at most 90 days.'; RETURN 1; END
    IF @FromDate < DATEADD(DAY, -30, CAST(GETDATE() AS DATE)) BEGIN SET @Result = 'Leave older than 30 days cannot be applied for.'; RETURN 1; END
    IF LEN(LTRIM(RTRIM(ISNULL(@Reason, N'')))) < 5 BEGIN SET @Result = 'Give the reason (at least 5 characters).'; RETURN 1; END
    DECLARE @Allowed DECIMAL(4,1), @TypeName NVARCHAR(50);
    SELECT @Allowed = DaysPerYear, @TypeName = LeaveTypeName FROM Staff.LeaveType WHERE LeaveTypeId = @LeaveTypeId AND IsActive = 1;
    IF @TypeName IS NULL BEGIN SET @Result = 'Choose the leave type.'; RETURN 1; END
    DECLARE @AcadYearId TINYINT = (SELECT TOP 1 AcadYearId FROM SchoolAcad.AcademicYear WHERE @FromDate BETWEEN FromDate AND ToDate ORDER BY IsActive DESC);
    IF @AcadYearId IS NULL BEGIN SET @Result = 'The dates are outside every academic year.'; RETURN 1; END

    DECLARE @Days DECIMAL(4,1) = (
        SELECT COUNT(1) FROM (SELECT DATEADD(DAY, N.n, @FromDate) AS D FROM (SELECT TOP (DATEDIFF(DAY, @FromDate, @ToDate) + 1) ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) - 1 AS n FROM sys.all_objects) N) X
        WHERE DATENAME(WEEKDAY, X.D) <> N'Sunday'
          AND NOT EXISTS (SELECT 1 FROM SchoolAcad.AcademicCalendarEvent E INNER JOIN SchoolAcad.EventCategoryMaster C ON C.EventCategoryId = E.EventCategoryId AND C.IsHoliday = 1
                          WHERE E.IsActive = 1 AND E.IsForAllClasses = 1 AND X.D BETWEEN E.StartDate AND ISNULL(E.EndDate, E.StartDate)));
    IF @DaySession <> N'Full' SET @Days = @Days / 2;
    IF @Days <= 0 BEGIN SET @Result = 'The dates are Sundays or holidays only; no leave is needed.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM Staff.LeaveRequest WHERE StaffId = @StaffId AND Status IN (N'Pending', N'Approved') AND FromDate <= @ToDate AND ToDate >= @FromDate
               AND NOT (DaySession <> N'Full' AND @DaySession <> N'Full' AND DaySession <> @DaySession))
    BEGIN SET @Result = 'You already have a pending or approved leave on these dates.'; RETURN 1; END
    IF @Allowed > 0
    BEGIN
        DECLARE @Used DECIMAL(5,1) = ISNULL((SELECT SUM(TotalDays) FROM Staff.LeaveRequest WHERE StaffId = @StaffId AND LeaveTypeId = @LeaveTypeId
                                            AND AcadYearId = @AcadYearId AND Status IN (N'Pending', N'Approved')), 0);
        IF @Used + @Days > @Allowed
        BEGIN SET @Result = CONCAT('Not enough ', @TypeName, ': ', @Allowed - @Used, ' day(s) left (including pending requests), this request is ', @Days, '.'); RETURN 1; END
    END
    INSERT INTO Staff.LeaveRequest (StaffId, LeaveTypeId, AcadYearId, FromDate, ToDate, DaySession, TotalDays, Reason, CreatedUserId, LoginId)
    VALUES (@StaffId, @LeaveTypeId, @AcadYearId, @FromDate, @ToDate, @DaySession, @Days, LTRIM(RTRIM(@Reason)), @CreatedUserId, @LoginId);
    SET @LeaveRequestId = SCOPE_IDENTITY();
    SET @Result = CONCAT('Leave request sent for approval (', @Days, ' day', CASE WHEN @Days = 1 THEN '' ELSE 's' END, ').');
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

IF OBJECT_ID(N'Staff.MergeLeaveStatus', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Staff.MergeLeaveStatus AS SELECT 1'
GO
/* Approve / Reject (approver) or Cancel (the staff member, @OwnStaffId, while pending). Approving re-checks the balance. */
ALTER PROCEDURE [Staff].[MergeLeaveStatus]
(
      @LeaveRequestId INT, @Action NVARCHAR(10), @Remarks NVARCHAR(500) = NULL, @OwnStaffId INT = NULL
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @StaffId INT, @Status NVARCHAR(20), @TypeId TINYINT, @Year TINYINT, @Days DECIMAL(4,1);
    SELECT @StaffId = StaffId, @Status = Status, @TypeId = LeaveTypeId, @Year = AcadYearId, @Days = TotalDays FROM Staff.LeaveRequest WHERE LeaveRequestId = @LeaveRequestId;
    IF @StaffId IS NULL BEGIN SET @Result = 'Leave request not found.'; RETURN 1; END
    IF @Action = N'Cancel'
    BEGIN
        IF @OwnStaffId IS NULL OR @OwnStaffId <> @StaffId BEGIN SET @Result = 'You can cancel only your own requests.'; RETURN 1; END
        IF @Status <> N'Pending' BEGIN SET @Result = 'Only a pending request can be cancelled.'; RETURN 1; END
        UPDATE Staff.LeaveRequest SET Status = N'Cancelled', ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId WHERE LeaveRequestId = @LeaveRequestId;
        SET @Result = 'Leave request cancelled.';
        RETURN 0;
    END
    IF @Action NOT IN (N'Approve', N'Reject') BEGIN SET @Result = 'Unknown action.'; RETURN 1; END
    IF @Status <> N'Pending' BEGIN SET @Result = CONCAT('This request is already ', LOWER(@Status), '.'); RETURN 1; END
    IF @OwnStaffId IS NOT NULL AND @OwnStaffId = @StaffId BEGIN SET @Result = 'You cannot approve or reject your own leave.'; RETURN 1; END
    IF @Action = N'Reject' AND LEN(LTRIM(RTRIM(ISNULL(@Remarks, N'')))) < 3 BEGIN SET @Result = 'Give the reason for rejecting.'; RETURN 1; END
    IF @Action = N'Approve'
    BEGIN
        DECLARE @Allowed DECIMAL(4,1) = (SELECT DaysPerYear FROM Staff.LeaveType WHERE LeaveTypeId = @TypeId);
        DECLARE @Taken DECIMAL(5,1) = ISNULL((SELECT SUM(TotalDays) FROM Staff.LeaveRequest WHERE StaffId = @StaffId AND LeaveTypeId = @TypeId AND AcadYearId = @Year AND Status = N'Approved'), 0);
        IF @Allowed > 0 AND @Taken + @Days > @Allowed BEGIN SET @Result = CONCAT('Only ', @Allowed - @Taken, ' day(s) of this leave are left; the request is ', @Days, '.'); RETURN 1; END
    END
    UPDATE Staff.LeaveRequest SET Status = CASE WHEN @Action = N'Approve' THEN N'Approved' ELSE N'Rejected' END, ApproverUserId = @CreatedUserId,
           ApprovedDateTime = GETDATE(), ApproverRemarks = NULLIF(LTRIM(RTRIM(@Remarks)), N''), ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
    WHERE LeaveRequestId = @LeaveRequestId;
    SET @Result = CASE WHEN @Action = N'Approve' THEN 'Leave approved.' ELSE 'Leave rejected.' END;
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       STAFF ATTENDANCE
  MergeStaffCheck      : the check-in / check-out button (server time; one check-in and one check-out per day).
  MergeStaffAttendance : the office register for a date: [{StaffId, CheckInTime, CheckOutTime, Status, Remarks}].
  Both work out WorkedMinutes, LateMinutes (after start + grace), EarlyMinutes (before end - grace) and, from the
  hours worked, Present / Half Day / Absent.
============================================================================================================*/
IF OBJECT_ID(N'Staff.MergeAttendanceSetting', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Staff.MergeAttendanceSetting AS SELECT 1'
GO
ALTER PROCEDURE [Staff].[MergeAttendanceSetting]
(
      @StartTime TIME(0), @EndTime TIME(0), @LateGraceMinutes SMALLINT, @EarlyGraceMinutes SMALLINT, @FullDayMinutes SMALLINT, @HalfDayMinutes SMALLINT
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    IF @EndTime <= @StartTime BEGIN SET @Result = 'End time must be after the start time.'; RETURN 1; END
    IF @LateGraceMinutes NOT BETWEEN 0 AND 120 OR @EarlyGraceMinutes NOT BETWEEN 0 AND 120 BEGIN SET @Result = 'Grace: 0 to 120 minutes.'; RETURN 1; END
    IF @HalfDayMinutes <= 0 OR @FullDayMinutes < @HalfDayMinutes OR @FullDayMinutes > 900 BEGIN SET @Result = 'Hours for a full day must be more than for a half day.'; RETURN 1; END
    UPDATE Staff.AttendanceSetting SET StartTime = @StartTime, EndTime = @EndTime, LateGraceMinutes = @LateGraceMinutes, EarlyGraceMinutes = @EarlyGraceMinutes,
           FullDayMinutes = @FullDayMinutes, HalfDayMinutes = @HalfDayMinutes, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE()
    WHERE SettingId = 1;
    SET @Result = 'Attendance timings saved.';
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

IF OBJECT_ID(N'Staff.MergeStaffAttendanceRecalc', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Staff.MergeStaffAttendanceRecalc AS SELECT 1'
GO
-- Works out worked / late / early minutes and Present / Half Day / Absent for one row (Leave / On Duty / Absent typed by the office are kept).
ALTER PROCEDURE [Staff].[MergeStaffAttendanceRecalc] ( @StaffAttendanceId INT, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @S TIME(0), @E TIME(0), @LG SMALLINT, @EG SMALLINT, @Full SMALLINT, @Half SMALLINT;
    SELECT @S = StartTime, @E = EndTime, @LG = LateGraceMinutes, @EG = EarlyGraceMinutes, @Full = FullDayMinutes, @Half = HalfDayMinutes FROM Staff.AttendanceSetting WHERE SettingId = 1;
    UPDATE A SET
          WorkedMinutes = CASE WHEN A.CheckInTime IS NOT NULL AND A.CheckOutTime IS NOT NULL THEN DATEDIFF(MINUTE, A.CheckInTime, A.CheckOutTime) END
        , LateMinutes   = CASE WHEN A.CheckInTime IS NOT NULL AND DATEDIFF(MINUTE, @S, A.CheckInTime) > @LG THEN DATEDIFF(MINUTE, @S, A.CheckInTime) ELSE 0 END
        , EarlyMinutes  = CASE WHEN A.CheckOutTime IS NOT NULL AND DATEDIFF(MINUTE, A.CheckOutTime, @E) > @EG THEN DATEDIFF(MINUTE, A.CheckOutTime, @E) ELSE 0 END
        , Status        = CASE WHEN A.Status IN (N'Leave', N'On Duty') THEN A.Status
                               WHEN A.CheckInTime IS NULL THEN N'Absent'
                               WHEN A.CheckOutTime IS NULL THEN CASE WHEN A.Status = N'Half Day' THEN N'Half Day' ELSE N'Present' END
                               WHEN DATEDIFF(MINUTE, A.CheckInTime, A.CheckOutTime) >= @Full THEN N'Present'
                               WHEN DATEDIFF(MINUTE, A.CheckInTime, A.CheckOutTime) >= @Half THEN N'Half Day'
                               ELSE N'Absent' END
    FROM Staff.StaffAttendance A WHERE A.StaffAttendanceId = @StaffAttendanceId;
    SET @Result = 'OK';
    RETURN 0;
END
GO

IF OBJECT_ID(N'Staff.MergeStaffCheck', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Staff.MergeStaffCheck AS SELECT 1'
GO
ALTER PROCEDURE [Staff].[MergeStaffCheck]
(
      @StaffId INT, @Action NVARCHAR(5), @IpAddress NVARCHAR(45) = NULL, @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Today DATE = CAST(GETDATE() AS DATE), @Now TIME(0) = CAST(GETDATE() AS TIME(0)), @Id INT, @In TIME(0), @Out TIME(0), @Status NVARCHAR(20);
    IF NOT EXISTS (SELECT 1 FROM Staff.BasicInfo WHERE StaffId = @StaffId AND IsActive = 1) BEGIN SET @Result = 'Your login is not linked to an active staff record.'; RETURN 1; END
    SELECT @Id = StaffAttendanceId, @In = CheckInTime, @Out = CheckOutTime, @Status = Status FROM Staff.StaffAttendance WHERE StaffId = @StaffId AND AttendanceDate = @Today;
    IF @Action = N'In'
    BEGIN
        IF @In IS NOT NULL BEGIN SET @Result = CONCAT('You already checked in today at ', FORMAT(CAST(@In AS DATETIME), 'hh:mm tt'), '.'); RETURN 1; END
        IF @Id IS NULL
        BEGIN
            INSERT INTO Staff.StaffAttendance (StaffId, AttendanceDate, CheckInTime, Status, Source, CheckInIp, CreatedUserId, LoginId)
            VALUES (@StaffId, @Today, @Now, N'Present', N'Self', @IpAddress, @CreatedUserId, @LoginId);
            SET @Id = SCOPE_IDENTITY();
        END
        ELSE
            UPDATE Staff.StaffAttendance SET CheckInTime = @Now, Status = N'Present', CheckInIp = @IpAddress, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
            WHERE StaffAttendanceId = @Id;
        EXEC Staff.MergeStaffAttendanceRecalc @StaffAttendanceId = @Id;
        SET @Result = CONCAT('Checked in at ', FORMAT(CAST(@Now AS DATETIME), 'hh:mm tt'), '.',
                             (SELECT CASE WHEN LateMinutes > 0 THEN CONCAT(' You are ', LateMinutes, ' minutes late.') ELSE '' END FROM Staff.StaffAttendance WHERE StaffAttendanceId = @Id));
        RETURN 0;
    END
    IF @Action = N'Out'
    BEGIN
        IF @In IS NULL BEGIN SET @Result = 'Check in first.'; RETURN 1; END
        IF @Out IS NOT NULL BEGIN SET @Result = CONCAT('You already checked out today at ', FORMAT(CAST(@Out AS DATETIME), 'hh:mm tt'), '.'); RETURN 1; END
        UPDATE Staff.StaffAttendance SET CheckOutTime = @Now, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId WHERE StaffAttendanceId = @Id;
        EXEC Staff.MergeStaffAttendanceRecalc @StaffAttendanceId = @Id;
        SELECT @Result = CONCAT('Checked out at ', FORMAT(CAST(@Now AS DATETIME), 'hh:mm tt'), '. Worked ', WorkedMinutes / 60, 'h ', WorkedMinutes % 60, 'm today.')
        FROM Staff.StaffAttendance WHERE StaffAttendanceId = @Id;
        RETURN 0;
    END
    SET @Result = 'Unknown action.';
    RETURN 1;
END
GO

IF OBJECT_ID(N'Staff.MergeStaffAttendance', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Staff.MergeStaffAttendance AS SELECT 1'
GO
ALTER PROCEDURE [Staff].[MergeStaffAttendance]
(
      @AttendanceDate DATE, @AttendanceJson NVARCHAR(MAX), @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    IF @AttendanceDate > CAST(GETDATE() AS DATE) BEGIN SET @Result = 'Attendance cannot be entered for a future date.'; RETURN 1; END
    IF ISJSON(@AttendanceJson) <> 1 BEGIN SET @Result = 'Attendance list is not valid.'; RETURN 1; END
    DECLARE @Rows TABLE (StaffId INT PRIMARY KEY, CheckIn TIME(0), CheckOut TIME(0), Status NVARCHAR(20), Remarks NVARCHAR(300));
    INSERT INTO @Rows SELECT StaffId, TRY_CAST(NULLIF(CheckInTime, '') AS TIME(0)), TRY_CAST(NULLIF(CheckOutTime, '') AS TIME(0)), ISNULL(NULLIF(Status, ''), N'Present'), NULLIF(Remarks, '')
    FROM OPENJSON(@AttendanceJson) WITH (StaffId INT '$.StaffId', CheckInTime NVARCHAR(8) '$.CheckInTime', CheckOutTime NVARCHAR(8) '$.CheckOutTime',
                                         Status NVARCHAR(20) '$.Status', Remarks NVARCHAR(300) '$.Remarks');
    IF EXISTS (SELECT 1 FROM @Rows WHERE Status NOT IN (N'Present', N'Half Day', N'Absent', N'Leave', N'On Duty')) BEGIN SET @Result = 'Status must be Present, Half Day, Absent, Leave or On Duty.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM @Rows WHERE CheckIn IS NOT NULL AND CheckOut IS NOT NULL AND CheckOut < CheckIn) BEGIN SET @Result = 'Check-out time cannot be before check-in time.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM @Rows WHERE Status IN (N'Present', N'Half Day') AND CheckIn IS NULL) BEGIN SET @Result = 'Enter the check-in time for staff marked present.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM @Rows R WHERE NOT EXISTS (SELECT 1 FROM Staff.BasicInfo B WHERE B.StaffId = R.StaffId)) BEGIN SET @Result = 'Some staff were not found.'; RETURN 1; END
    SET XACT_ABORT ON;
    BEGIN TRAN;
    UPDATE A SET CheckInTime = CASE WHEN R.Status IN (N'Absent', N'Leave') THEN NULL ELSE R.CheckIn END,
                 CheckOutTime = CASE WHEN R.Status IN (N'Absent', N'Leave') THEN NULL ELSE R.CheckOut END,
                 Status = R.Status, Remarks = R.Remarks, Source = N'Office', ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
    FROM Staff.StaffAttendance A INNER JOIN @Rows R ON R.StaffId = A.StaffId WHERE A.AttendanceDate = @AttendanceDate;
    INSERT INTO Staff.StaffAttendance (StaffId, AttendanceDate, CheckInTime, CheckOutTime, Status, Source, Remarks, CreatedUserId, LoginId)
    SELECT R.StaffId, @AttendanceDate, CASE WHEN R.Status IN (N'Absent', N'Leave') THEN NULL ELSE R.CheckIn END,
           CASE WHEN R.Status IN (N'Absent', N'Leave') THEN NULL ELSE R.CheckOut END, R.Status, N'Office', R.Remarks, @CreatedUserId, @LoginId
    FROM @Rows R WHERE NOT EXISTS (SELECT 1 FROM Staff.StaffAttendance A WHERE A.StaffId = R.StaffId AND A.AttendanceDate = @AttendanceDate);
    DECLARE @Id INT;
    DECLARE c CURSOR LOCAL FAST_FORWARD FOR SELECT A.StaffAttendanceId FROM Staff.StaffAttendance A INNER JOIN @Rows R ON R.StaffId = A.StaffId WHERE A.AttendanceDate = @AttendanceDate AND R.Status NOT IN (N'Absent', N'Leave');
    OPEN c; FETCH NEXT FROM c INTO @Id;
    WHILE @@FETCH_STATUS = 0 BEGIN EXEC Staff.MergeStaffAttendanceRecalc @StaffAttendanceId = @Id; FETCH NEXT FROM c INTO @Id; END
    CLOSE c; DEALLOCATE c;
    -- typed Present / Half Day stay as typed when no check-out is given
    COMMIT TRAN;
    SET @Result = CONCAT('Staff attendance saved for ', (SELECT COUNT(1) FROM @Rows), ' staff on ', CONVERT(NVARCHAR(10), @AttendanceDate, 103), '.');
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       STAFF PROFILE
============================================================================================================*/
IF OBJECT_ID(N'Staff.MergeProfile', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Staff.MergeProfile AS SELECT 1'
GO
ALTER PROCEDURE [Staff].[MergeProfile]
(
      @StaffId INT, @PermanentAddress NVARCHAR(500) = NULL, @City NVARCHAR(100) = NULL, @StateName NVARCHAR(60) = NULL, @Pincode NVARCHAR(10) = NULL
    , @AlternateMobile NVARCHAR(15) = NULL, @PanNo NVARCHAR(10) = NULL, @BankName NVARCHAR(100) = NULL, @BankAccountName NVARCHAR(150) = NULL
    , @BankAccountNo NVARCHAR(30) = NULL, @BankIfsc NVARCHAR(15) = NULL, @BankBranch NVARCHAR(100) = NULL, @LinkedInUrl NVARCHAR(300) = NULL
    , @FacebookUrl NVARCHAR(300) = NULL, @InstagramUrl NVARCHAR(300) = NULL, @OtherProfileUrl NVARCHAR(300) = NULL, @MonthlySalary DECIMAL(12,2) = NULL
    , @PayScale NVARCHAR(100) = NULL, @ReportingTo NVARCHAR(150) = NULL, @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @PanNo = UPPER(NULLIF(LTRIM(RTRIM(@PanNo)), N'')); SET @BankIfsc = UPPER(NULLIF(LTRIM(RTRIM(@BankIfsc)), N''));
    IF NOT EXISTS (SELECT 1 FROM Staff.BasicInfo WHERE StaffId = @StaffId) BEGIN SET @Result = 'Staff record not found.'; RETURN 1; END
    IF @PanNo IS NOT NULL AND @PanNo NOT LIKE N'[A-Z][A-Z][A-Z][A-Z][A-Z][0-9][0-9][0-9][0-9][A-Z]' BEGIN SET @Result = 'PAN is 10 characters, e.g. ABCDE1234F.'; RETURN 1; END
    IF @BankIfsc IS NOT NULL AND @BankIfsc NOT LIKE N'[A-Z][A-Z][A-Z][A-Z]0[A-Z0-9][A-Z0-9][A-Z0-9][A-Z0-9][A-Z0-9][A-Z0-9]' BEGIN SET @Result = 'IFSC is 11 characters, e.g. SBIN0001234.'; RETURN 1; END
    IF @BankAccountNo IS NOT NULL AND @BankAccountNo <> N'' AND @BankAccountNo LIKE N'%[^0-9]%' BEGIN SET @Result = 'Bank account number: digits only.'; RETURN 1; END
    IF @Pincode IS NOT NULL AND @Pincode <> N'' AND @Pincode NOT LIKE N'[1-9][0-9][0-9][0-9][0-9][0-9]' BEGIN SET @Result = 'Pincode is 6 digits.'; RETURN 1; END
    IF ISNULL(@MonthlySalary, 0) < 0 BEGIN SET @Result = 'Salary cannot be negative.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM Staff.Profile WHERE StaffId = @StaffId)
        UPDATE Staff.Profile SET PermanentAddress = NULLIF(@PermanentAddress, N''), City = NULLIF(@City, N''), StateName = NULLIF(@StateName, N''), Pincode = NULLIF(@Pincode, N''),
            AlternateMobile = NULLIF(@AlternateMobile, N''), PanNo = @PanNo, BankName = NULLIF(@BankName, N''), BankAccountName = NULLIF(@BankAccountName, N''),
            BankAccountNo = NULLIF(@BankAccountNo, N''), BankIfsc = @BankIfsc, BankBranch = NULLIF(@BankBranch, N''), LinkedInUrl = NULLIF(@LinkedInUrl, N''),
            FacebookUrl = NULLIF(@FacebookUrl, N''), InstagramUrl = NULLIF(@InstagramUrl, N''), OtherProfileUrl = NULLIF(@OtherProfileUrl, N''), MonthlySalary = @MonthlySalary,
            PayScale = NULLIF(@PayScale, N''), ReportingTo = NULLIF(@ReportingTo, N''), ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE StaffId = @StaffId;
    ELSE
        INSERT INTO Staff.Profile (StaffId, PermanentAddress, City, StateName, Pincode, AlternateMobile, PanNo, BankName, BankAccountName, BankAccountNo, BankIfsc, BankBranch,
            LinkedInUrl, FacebookUrl, InstagramUrl, OtherProfileUrl, MonthlySalary, PayScale, ReportingTo, ModifiedUserId, ModifiedDateTime, LoginId)
        VALUES (@StaffId, NULLIF(@PermanentAddress, N''), NULLIF(@City, N''), NULLIF(@StateName, N''), NULLIF(@Pincode, N''), NULLIF(@AlternateMobile, N''), @PanNo,
            NULLIF(@BankName, N''), NULLIF(@BankAccountName, N''), NULLIF(@BankAccountNo, N''), @BankIfsc, NULLIF(@BankBranch, N''), NULLIF(@LinkedInUrl, N''),
            NULLIF(@FacebookUrl, N''), NULLIF(@InstagramUrl, N''), NULLIF(@OtherProfileUrl, N''), @MonthlySalary, NULLIF(@PayScale, N''), NULLIF(@ReportingTo, N''),
            @CreatedUserId, GETDATE(), @LoginId);
    SET @Result = 'Profile details saved.';
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

IF OBJECT_ID(N'Staff.MergePreviousEmployment', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Staff.MergePreviousEmployment AS SELECT 1'
GO
ALTER PROCEDURE [Staff].[MergePreviousEmployment]
(
      @EditId INT = 0, @StaffId INT, @InstitutionName NVARCHAR(200), @Designation NVARCHAR(100) = NULL, @SubjectsTaught NVARCHAR(200) = NULL
    , @FromDate DATE = NULL, @ToDate DATE = NULL, @ReasonForLeaving NVARCHAR(300) = NULL, @IsActive BIT = 1
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @InstitutionName = LTRIM(RTRIM(@InstitutionName));
    IF ISNULL(@InstitutionName, N'') = N'' BEGIN SET @Result = 'Institution name is required.'; RETURN 1; END
    IF @FromDate IS NOT NULL AND @ToDate IS NOT NULL AND @ToDate < @FromDate BEGIN SET @Result = '''To'' date must be after ''From'' date.'; RETURN 1; END
    IF @ToDate > CAST(GETDATE() AS DATE) BEGIN SET @Result = '''To'' date cannot be in the future.'; RETURN 1; END
    IF ISNULL(@EditId, 0) = 0
    BEGIN
        INSERT INTO Staff.PreviousEmployment (StaffId, InstitutionName, Designation, SubjectsTaught, FromDate, ToDate, ReasonForLeaving, CreatedUserId, LoginId)
        VALUES (@StaffId, @InstitutionName, NULLIF(@Designation, N''), NULLIF(@SubjectsTaught, N''), @FromDate, @ToDate, NULLIF(@ReasonForLeaving, N''), @CreatedUserId, @LoginId);
        SET @Result = 'Previous institution added.';
    END
    ELSE
    BEGIN
        UPDATE Staff.PreviousEmployment SET InstitutionName = @InstitutionName, Designation = NULLIF(@Designation, N''), SubjectsTaught = NULLIF(@SubjectsTaught, N''),
            FromDate = @FromDate, ToDate = @ToDate, ReasonForLeaving = NULLIF(@ReasonForLeaving, N''), IsActive = ISNULL(@IsActive, 1),
            ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE PreviousEmploymentId = @EditId AND StaffId = @StaffId;
        SET @Result = CASE WHEN @IsActive = 0 THEN 'Previous institution removed.' ELSE 'Previous institution updated.' END;
    END
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

IF OBJECT_ID(N'Staff.MergeStaffDocument', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE Staff.MergeStaffDocument AS SELECT 1'
GO
ALTER PROCEDURE [Staff].[MergeStaffDocument]
(
      @StaffId INT = NULL, @StaffDocumentId INT = NULL, @Remove BIT = 0, @DocumentType NVARCHAR(30) = NULL, @FileName NVARCHAR(255) = NULL
    , @FilePath NVARCHAR(500) = NULL, @ContentType NVARCHAR(50) = NULL, @SizeBytes INT = NULL, @Remarks NVARCHAR(300) = NULL
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @OldFilePath NVARCHAR(500) = NULL OUTPUT, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    IF @Remove = 1
    BEGIN
        SELECT @OldFilePath = FilePath FROM Staff.StaffDocument WHERE StaffDocumentId = @StaffDocumentId AND IsActive = 1;
        IF @OldFilePath IS NULL BEGIN SET @Result = 'Document not found.'; RETURN 1; END
        UPDATE Staff.StaffDocument SET IsActive = 0, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId WHERE StaffDocumentId = @StaffDocumentId;
        SET @Result = 'Document removed.';
        RETURN 0;
    END
    IF NOT EXISTS (SELECT 1 FROM Staff.BasicInfo WHERE StaffId = @StaffId) BEGIN SET @Result = 'Staff record not found.'; RETURN 1; END
    IF ISNULL(@DocumentType, N'') NOT IN (N'Resume', N'JoiningLetter', N'Qualification', N'Experience', N'IdProof', N'Other') BEGIN SET @Result = 'Choose the document type.'; RETURN 1; END
    IF ISNULL(@ContentType, N'') NOT IN (N'application/pdf', N'image/jpeg', N'image/png') OR ISNULL(@SizeBytes, 0) NOT BETWEEN 1 AND 5242880
    BEGIN SET @Result = 'The file must be a PDF, JPG or PNG of up to 5 MB.'; RETURN 1; END
    INSERT INTO Staff.StaffDocument (StaffId, DocumentType, FileName, FilePath, ContentType, SizeBytes, Remarks, CreatedUserId, LoginId)
    VALUES (@StaffId, @DocumentType, LEFT(@FileName, 255), @FilePath, @ContentType, @SizeBytes, NULLIF(@Remarks, N''), @CreatedUserId, @LoginId);
    SET @Result = 'Document uploaded.';
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       TEMPLATES
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeLetterTemplate', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeLetterTemplate AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[MergeLetterTemplate]
(
      @EditId INT = 0, @TemplateName NVARCHAR(100), @LetterType NVARCHAR(30) = N'JoiningLetter', @Subject NVARCHAR(200), @Body NVARCHAR(MAX)
    , @Terms NVARCHAR(MAX) = NULL, @SignatoryName NVARCHAR(100) = NULL, @SignatoryTitle NVARCHAR(100) = NULL, @IsDefault BIT = 0, @IsActive BIT = 1
    , @DesignJson NVARCHAR(MAX) = NULL      -- Joining Letter designer; NULL keeps the saved design
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @TemplateName = LTRIM(RTRIM(@TemplateName));
    IF ISNULL(@TemplateName, N'') = N'' OR ISNULL(LTRIM(RTRIM(@Subject)), N'') = N'' BEGIN SET @Result = 'Template name and subject are required.'; RETURN 1; END
    IF LEN(ISNULL(@Body, N'')) < 20 BEGIN SET @Result = 'Write the letter text (at least 20 characters).'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM SchoolAcad.LetterTemplate WHERE TemplateName = @TemplateName AND LetterTemplateId <> ISNULL(@EditId, 0)) BEGIN SET @Result = 'Template name already exists.'; RETURN 1; END
    SET @DesignJson = NULLIF(LTRIM(RTRIM(@DesignJson)), N'');
    IF @DesignJson IS NOT NULL AND (ISJSON(@DesignJson) = 0 OR LEN(@DesignJson) > 20000) BEGIN SET @Result = 'The letter design is not valid.'; RETURN 1; END
    SET XACT_ABORT ON;
    BEGIN TRAN;
    IF @IsDefault = 1 UPDATE SchoolAcad.LetterTemplate SET IsDefault = 0 WHERE LetterType = ISNULL(@LetterType, N'JoiningLetter');
    IF ISNULL(@EditId, 0) = 0
        INSERT INTO SchoolAcad.LetterTemplate (TemplateName, LetterType, Subject, Body, Terms, SignatoryName, SignatoryTitle, IsDefault, IsActive, DesignJson, CreatedUserId, LoginId)
        VALUES (@TemplateName, ISNULL(@LetterType, N'JoiningLetter'), LTRIM(RTRIM(@Subject)), @Body, NULLIF(@Terms, N''), NULLIF(@SignatoryName, N''), NULLIF(@SignatoryTitle, N''),
                ISNULL(@IsDefault, 0), ISNULL(@IsActive, 1), @DesignJson, @CreatedUserId, @LoginId);
    ELSE
        UPDATE SchoolAcad.LetterTemplate SET TemplateName = @TemplateName, Subject = LTRIM(RTRIM(@Subject)), Body = @Body, Terms = NULLIF(@Terms, N''),
            SignatoryName = NULLIF(@SignatoryName, N''), SignatoryTitle = NULLIF(@SignatoryTitle, N''), IsDefault = ISNULL(@IsDefault, 0), IsActive = ISNULL(@IsActive, 1),
            DesignJson = ISNULL(@DesignJson, DesignJson), ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE LetterTemplateId = @EditId;
    COMMIT TRAN;
    SET @Result = 'Letter template saved.';
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

IF OBJECT_ID(N'SchoolAcad.MergeIdCardTemplate', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeIdCardTemplate AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[MergeIdCardTemplate]
(
      @EditId INT = 0, @TemplateName NVARCHAR(100), @Orientation NVARCHAR(10) = N'Portrait', @PrimaryColor NVARCHAR(7), @AccentColor NVARCHAR(7)
    , @TitleText NVARCHAR(60), @Fields NVARCHAR(400), @ValidityText NVARCHAR(60) = NULL, @SignatureLabel NVARCHAR(60) = NULL, @PrintBack BIT = 1
    , @BackText NVARCHAR(500) = NULL, @IsDefault BIT = 0, @IsActive BIT = 1, @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    SET @TemplateName = LTRIM(RTRIM(@TemplateName));
    IF ISNULL(@TemplateName, N'') = N'' BEGIN SET @Result = 'Template name is required.'; RETURN 1; END
    IF @Orientation NOT IN (N'Portrait', N'Landscape') BEGIN SET @Result = 'Orientation must be Portrait or Landscape.'; RETURN 1; END
    IF @PrimaryColor NOT LIKE N'#[0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f]' OR @AccentColor NOT LIKE N'#[0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f]'
    BEGIN SET @Result = 'Colours must be like #1D4ED8.'; RETURN 1; END
    IF ISNULL(@Fields, N'') = N'' BEGIN SET @Result = 'Choose at least one detail to print.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM SchoolAcad.IdCardTemplate WHERE TemplateName = @TemplateName AND IdCardTemplateId <> ISNULL(@EditId, 0)) BEGIN SET @Result = 'Template name already exists.'; RETURN 1; END
    SET XACT_ABORT ON;
    BEGIN TRAN;
    IF @IsDefault = 1 UPDATE SchoolAcad.IdCardTemplate SET IsDefault = 0;
    IF ISNULL(@EditId, 0) = 0
        INSERT INTO SchoolAcad.IdCardTemplate (TemplateName, Orientation, PrimaryColor, AccentColor, TitleText, Fields, ValidityText, SignatureLabel, PrintBack, BackText, IsDefault, IsActive, CreatedUserId, LoginId)
        VALUES (@TemplateName, @Orientation, UPPER(@PrimaryColor), UPPER(@AccentColor), LTRIM(RTRIM(@TitleText)), @Fields, NULLIF(@ValidityText, N''), NULLIF(@SignatureLabel, N''),
                ISNULL(@PrintBack, 1), NULLIF(@BackText, N''), ISNULL(@IsDefault, 0), ISNULL(@IsActive, 1), @CreatedUserId, @LoginId);
    ELSE
        UPDATE SchoolAcad.IdCardTemplate SET TemplateName = @TemplateName, Orientation = @Orientation, PrimaryColor = UPPER(@PrimaryColor), AccentColor = UPPER(@AccentColor),
            TitleText = LTRIM(RTRIM(@TitleText)), Fields = @Fields, ValidityText = NULLIF(@ValidityText, N''), SignatureLabel = NULLIF(@SignatureLabel, N''),
            PrintBack = ISNULL(@PrintBack, 1), BackText = NULLIF(@BackText, N''), IsDefault = ISNULL(@IsDefault, 0), IsActive = ISNULL(@IsActive, 1),
            ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE IdCardTemplateId = @EditId;
    COMMIT TRAN;
    SET @Result = 'ID card template saved.';
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       ROLL NUMBERS
  MergeRollNumbers: saves the roll numbers of a class-section: [{StudentId, RollNo}] (RollNo null = clear).
  Roll numbers must be 1-999 and unique within the section (current students).
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeRollNumbers', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeRollNumbers AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[MergeRollNumbers]
(
      @ClassSectionAllotmentId INT, @RollJson NVARCHAR(MAX), @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    IF ISJSON(@RollJson) <> 1 BEGIN SET @Result = 'Roll number list is not valid.'; RETURN 1; END
    DECLARE @R TABLE (StudentId INT PRIMARY KEY, RollNo SMALLINT NULL);
    INSERT INTO @R SELECT StudentId, RollNo FROM OPENJSON(@RollJson) WITH (StudentId INT '$.StudentId', RollNo SMALLINT '$.RollNo');
    IF EXISTS (SELECT 1 FROM @R WHERE RollNo IS NOT NULL AND RollNo NOT BETWEEN 1 AND 999) BEGIN SET @Result = 'Roll numbers must be between 1 and 999.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM @R R WHERE NOT EXISTS (SELECT 1 FROM SchoolAcad.StudentClassEnrollment E WHERE E.StudentId = R.StudentId AND E.ClassSectionAllotmentId = @ClassSectionAllotmentId AND E.IsCurrent = 1))
    BEGIN SET @Result = 'Some students are not in this class-section.'; RETURN 1; END
    -- the section's roll numbers after this change must not repeat
    DECLARE @Dup SMALLINT = (SELECT TOP 1 X.RollNo FROM (
        SELECT ISNULL(R.RollNo, CASE WHEN R.StudentId IS NULL THEN E.RollNo END) AS RollNo
        FROM SchoolAcad.StudentClassEnrollment E LEFT JOIN @R R ON R.StudentId = E.StudentId
        WHERE E.ClassSectionAllotmentId = @ClassSectionAllotmentId AND E.IsCurrent = 1) X
        WHERE X.RollNo IS NOT NULL GROUP BY X.RollNo HAVING COUNT(1) > 1);
    IF @Dup IS NOT NULL BEGIN SET @Result = CONCAT('Roll number ', @Dup, ' is given to more than one student.'); RETURN 1; END
    UPDATE E SET E.RollNo = R.RollNo, E.ModifiedUserId = @CreatedUserId, E.ModifiedDateTime = GETDATE(), E.LoginId = @LoginId
    FROM SchoolAcad.StudentClassEnrollment E INNER JOIN @R R ON R.StudentId = E.StudentId
    WHERE E.ClassSectionAllotmentId = @ClassSectionAllotmentId AND E.IsCurrent = 1 AND ISNULL(E.RollNo, -1) <> ISNULL(R.RollNo, -1);
    SET @Result = CONCAT('Roll numbers saved: ', @@ROWCOUNT, ' changed.');
    SET NOCOUNT OFF;
    RETURN 0;
END
GO


/*=========================================================================================================
                                       DELETE A CLASS / SECTION / CLASS-SECTION
  Refused when FetchDeleteImpact reports Block rows. Students (Move rows) need @MoveToId: another class-section of
  the same academic year. Their logins (HR.Users) belong to the student, so they keep working after the move.
  The deleted rows, the linked records, the reason, the user and the time go to SchoolAcad.DeletedRecordLog.
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeDeleteClassSection', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeDeleteClassSection AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[MergeDeleteClassSection]
(
      @EntityType NVARCHAR(30), @EntityId INT, @MoveToId INT = NULL, @Reason NVARCHAR(300)
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Name NVARCHAR(200), @Json NVARCHAR(MAX), @Impact NVARCHAR(MAX), @ClassId INT = CASE WHEN @EntityType = N'Class' THEN @EntityId END;
    IF @EntityType = N'Class' SELECT @Name = ClassName FROM SchoolAcad.ClassMaster WHERE ClassId = @EntityId;
    ELSE IF @EntityType = N'Section' SELECT @Name = CONCAT(N'Section ', SectionName) FROM SchoolAcad.SectionMaster WHERE SectionId = @EntityId;
    ELSE IF @EntityType = N'ClassSection'
        SELECT @Name = CONCAT(CM.ClassName, N' - ', SM.SectionName, N' (', Y.YearName, N')') FROM SchoolAcad.ClassSectionAllotment C
        INNER JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = C.ClassId INNER JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = C.SectionId
        INNER JOIN SchoolAcad.AcademicYear Y ON Y.AcadYearId = C.AcadYearId WHERE C.ClassSectionAllotmentId = @EntityId;
    IF @Name IS NULL BEGIN SET @Result = 'Record not found. It may already be deleted.'; RETURN 1; END
    SET @Reason = LTRIM(RTRIM(ISNULL(@Reason, N'')));
    IF LEN(@Reason) < 5 BEGIN SET @Result = 'Give the reason for deleting (at least 5 characters).'; RETURN 1; END

    SET XACT_ABORT ON;
    BEGIN TRY
        BEGIN TRAN;
        DECLARE @C TABLE (Id INT PRIMARY KEY);
        -- lock the sections so nothing is linked between the check and the delete
        INSERT INTO @C SELECT ClassSectionAllotmentId FROM SchoolAcad.ClassSectionAllotment WITH (UPDLOCK, HOLDLOCK)
        WHERE (@EntityType = N'ClassSection' AND ClassSectionAllotmentId = @EntityId)
           OR (@EntityType = N'Class' AND ClassId = @EntityId) OR (@EntityType = N'Section' AND SectionId = @EntityId);
        DECLARE @I TABLE (Effect NVARCHAR(10), Label NVARCHAR(100), Total INT);
        INSERT INTO @I EXEC SchoolAcad.FetchDeleteImpact @EntityType = @EntityType, @EntityId = @EntityId;

        DECLARE @Why NVARCHAR(250) = (SELECT STRING_AGG(CONCAT(Total, N' ', LOWER(Label)), N', ') FROM @I WHERE Effect = N'Block');
        IF @Why IS NOT NULL
        BEGIN ROLLBACK; SET @Result = LEFT(CONCAT(@Name, ' cannot be deleted: ', @Why, '. Make it inactive instead.'), 350); RETURN 1; END

        IF EXISTS (SELECT 1 FROM @I WHERE Effect = N'Move')
        BEGIN
            IF @EntityType <> N'ClassSection'
            BEGIN ROLLBACK; SET @Result = LEFT(CONCAT(@Name, ' still has students or their records. Delete its class-sections first (Class-Section Allotment), moving the students.'), 350); RETURN 1; END
            IF @MoveToId IS NULL BEGIN ROLLBACK; SET @Result = 'This class-section has students. Choose where to move them.'; RETURN 1; END
            DECLARE @Year TINYINT, @FromClass INT, @ToClass INT, @Max SMALLINT;
            SELECT @Year = AcadYearId, @FromClass = ClassId FROM SchoolAcad.ClassSectionAllotment WHERE ClassSectionAllotmentId = @EntityId;
            SELECT @ToClass = ClassId, @Max = MaxStrength FROM SchoolAcad.ClassSectionAllotment WITH (UPDLOCK, HOLDLOCK)
            WHERE ClassSectionAllotmentId = @MoveToId AND ClassSectionAllotmentId <> @EntityId AND AcadYearId = @Year AND IsActive = 1;
            IF @ToClass IS NULL BEGIN ROLLBACK; SET @Result = 'Choose an active class-section of the same academic year.'; RETURN 1; END
            DECLARE @N INT = (SELECT COUNT(1) FROM SchoolAcad.StudentClassEnrollment WHERE ClassSectionAllotmentId = @EntityId AND IsCurrent = 1);
            DECLARE @Have INT = (SELECT COUNT(1) FROM SchoolAcad.StudentClassEnrollment WHERE ClassSectionAllotmentId = @MoveToId AND IsCurrent = 1);
            IF @Max IS NOT NULL AND @Have + @N > @Max
            BEGIN ROLLBACK; SET @Result = CONCAT('Not enough seats: ', @N, ' student(s) to move, ', @Max - @Have, ' seat(s) free there.'); RETURN 1; END
            IF @ToClass <> @FromClass AND EXISTS (SELECT 1 FROM SchoolAcad.StudentElectiveSubjectMapping M INNER JOIN SchoolAcad.StudentClassEnrollment E ON E.StudentId = M.StudentId
                                                  WHERE E.ClassSectionAllotmentId = @EntityId AND M.ClassId = @FromClass AND M.AcadYearId = @Year)
            BEGIN ROLLBACK; SET @Result = 'These students have elective choices for this class. Move them to a section of the same class.'; RETURN 1; END
        END

        SET @Impact = (SELECT Effect, Label, Total FROM @I FOR JSON PATH);
        IF @EntityType = N'Class' SET @Json = (SELECT * FROM SchoolAcad.ClassMaster WHERE ClassId = @EntityId FOR JSON PATH);
        ELSE IF @EntityType = N'Section' SET @Json = (SELECT * FROM SchoolAcad.SectionMaster WHERE SectionId = @EntityId FOR JSON PATH);
        -- the rows removed with it are kept in the log too
        SET @Json = CONCAT(N'{"record":', ISNULL(@Json, N'[]')
            , N',"classSections":',      ISNULL((SELECT * FROM SchoolAcad.ClassSectionAllotment   WHERE ClassSectionAllotmentId IN (SELECT Id FROM @C) FOR JSON PATH), N'[]')
            , N',"teacherAllotments":',  ISNULL((SELECT * FROM SchoolAcad.TeacherSubjectAllotment WHERE ClassSectionAllotmentId IN (SELECT Id FROM @C) FOR JSON PATH), N'[]')
            , N',"timetable":',          ISNULL((SELECT * FROM SchoolAcad.ClassTimetable          WHERE ClassSectionAllotmentId IN (SELECT Id FROM @C) FOR JSON PATH), N'[]')
            , N',"testSchedules":',      ISNULL((SELECT * FROM SchoolAcad.TestSchedule            WHERE ClassSectionAllotmentId IN (SELECT Id FROM @C) FOR JSON PATH), N'[]')
            , N',"announcements":',      ISNULL((SELECT * FROM SchoolAcad.Announcement            WHERE ClassSectionAllotmentId IN (SELECT Id FROM @C) FOR JSON PATH), N'[]')
            , N',"classSubjects":',      ISNULL((SELECT * FROM SchoolAcad.ClassSubjectAllotment   WHERE ClassId = @ClassId FOR JSON PATH), N'[]')
            , N',"movedStudents":',      ISNULL((SELECT StudentId, RollNo, AcadYearId FROM SchoolAcad.StudentClassEnrollment WHERE ClassSectionAllotmentId IN (SELECT Id FROM @C) FOR JSON PATH), N'[]')
            , N'}');

        IF @MoveToId IS NOT NULL AND EXISTS (SELECT 1 FROM @I WHERE Effect = N'Move')
        BEGIN
            -- roll numbers are cleared: they may already be used in the new section (Roll Number Generation sets them)
            UPDATE SchoolAcad.StudentClassEnrollment SET ClassSectionAllotmentId = @MoveToId, RollNo = NULL, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
            WHERE ClassSectionAllotmentId = @EntityId;
            UPDATE SchoolAcad.StudentAttendance SET ClassSectionAllotmentId = @MoveToId WHERE ClassSectionAllotmentId = @EntityId;
            UPDATE SchoolAcad.StudentStatusHistory SET FromClassSectionAllotmentId = @MoveToId WHERE FromClassSectionAllotmentId = @EntityId;
            UPDATE SchoolAcad.StudentStatusHistory SET ToClassSectionAllotmentId = @MoveToId WHERE ToClassSectionAllotmentId = @EntityId;
        END

        DELETE A FROM SchoolAcad.AlternateTimetable A INNER JOIN SchoolAcad.ClassTimetable T ON T.ClassTimetableId = A.ClassTimetableId WHERE T.ClassSectionAllotmentId IN (SELECT Id FROM @C);
        DELETE FROM SchoolAcad.ClassTimetable          WHERE ClassSectionAllotmentId IN (SELECT Id FROM @C);
        DELETE FROM SchoolAcad.TeacherSubjectAllotment WHERE ClassSectionAllotmentId IN (SELECT Id FROM @C);
        UPDATE SchoolAcad.TestSchedule SET ParentTestScheduleId = NULL WHERE ClassSectionAllotmentId IN (SELECT Id FROM @C) AND ParentTestScheduleId IS NOT NULL;
        DELETE FROM SchoolAcad.TestSchedule            WHERE ClassSectionAllotmentId IN (SELECT Id FROM @C);
        DELETE FROM SchoolAcad.Announcement            WHERE ClassSectionAllotmentId IN (SELECT Id FROM @C);
        DELETE FROM SchoolAcad.ClassSectionAllotment   WHERE ClassSectionAllotmentId IN (SELECT Id FROM @C);
        IF @EntityType = N'Class'
        BEGIN
            DELETE FROM SchoolAcad.ClassSubjectAllotment      WHERE ClassId = @EntityId;
            DELETE FROM SchoolAcad.SubjectMarkScheme          WHERE ClassId = @EntityId;
            DELETE FROM SchoolAcad.AcademicCalendarEventClass WHERE ClassId = @EntityId;
            DELETE FROM SchoolAcad.ClassMaster                WHERE ClassId = @EntityId;
        END
        IF @EntityType = N'Section' DELETE FROM SchoolAcad.SectionMaster WHERE SectionId = @EntityId;

        INSERT INTO SchoolAcad.DeletedRecordLog (EntityType, EntityId, EntityName, Reason, RecordJson, ImpactJson, MovedToId, DeletedUserId, LoginId)
        VALUES (@EntityType, @EntityId, @Name, @Reason, @Json, @Impact, CASE WHEN EXISTS (SELECT 1 FROM @I WHERE Effect = N'Move') THEN @MoveToId END, @CreatedUserId, @LoginId);
        COMMIT;
    END TRY
    BEGIN CATCH
        IF XACT_STATE() <> 0 ROLLBACK;
        SET @Result = LEFT(CONCAT('Nothing was deleted: other records still use ', @Name, '. ', ERROR_MESSAGE()), 350);
        RETURN 1;
    END CATCH
    SET @Result = CONCAT(@Name, ' deleted', CASE WHEN @N > 0 THEN CONCAT('; ', @N, ' student(s) moved (set their roll numbers).') ELSE '.' END);
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       STUDENT LEAVE
  MergeStudentLeave       : the student applies (documents already stored by the API: @DocsJson)
  MergeStudentLeaveStatus : Cancel (the student, while pending) / Approve / Reject - ONLY the class teacher of the
                            student's current class-section; not other teachers, not the admin
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeStudentLeave', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeStudentLeave AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[MergeStudentLeave]
(
      @StudentId INT, @LeaveCategory NVARCHAR(20), @FromDate DATE, @ToDate DATE, @DaySession NVARCHAR(10) = N'Full', @Reason NVARCHAR(500), @DocsJson NVARCHAR(MAX) = NULL
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Teacher INT, @TeacherName NVARCHAR(200), @Cls NVARCHAR(100);
    SELECT TOP 1 @Teacher = B.StaffId, @TeacherName = CONCAT_WS(' ', B.FirstName, B.LastName), @Cls = CONCAT(CM.ClassName, N' - ', SM.SectionName)
    FROM SchoolAcad.StudentClassEnrollment E
    INNER JOIN SchoolAcad.StudAdmnInfo S ON S.StudentId = E.StudentId AND S.StudentStatus = N'Active'
    INNER JOIN SchoolAcad.ClassSectionAllotment C ON C.ClassSectionAllotmentId = E.ClassSectionAllotmentId
    INNER JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = C.ClassId INNER JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = C.SectionId
    LEFT JOIN Staff.BasicInfo B ON B.StaffId = C.ClassTeacherStaffId AND B.IsActive = 1
    WHERE E.StudentId = @StudentId AND E.IsCurrent = 1 ORDER BY E.AcadYearId DESC;
    IF @Cls IS NULL BEGIN SET @Result = 'You are not enrolled in a class now.'; RETURN 1; END
    IF @Teacher IS NULL BEGIN SET @Result = CONCAT(@Cls, ' has no class teacher yet. Please contact the school office.'); RETURN 1; END
    IF ISNULL(@LeaveCategory, N'') NOT IN (N'Medical', N'Family', N'Other') BEGIN SET @Result = 'Choose the type of leave.'; RETURN 1; END
    IF @FromDate IS NULL OR @ToDate IS NULL OR @ToDate < @FromDate BEGIN SET @Result = '''To'' date must be on or after ''From'' date.'; RETURN 1; END
    IF ISNULL(@DaySession, N'') NOT IN (N'Full', N'FN', N'AN') BEGIN SET @Result = 'Session must be full day, forenoon or afternoon.'; RETURN 1; END
    IF @DaySession <> N'Full' AND @ToDate <> @FromDate BEGIN SET @Result = 'A half-day leave is for one date only.'; RETURN 1; END
    IF DATEDIFF(DAY, @FromDate, @ToDate) > 60 BEGIN SET @Result = 'One request can be at most 60 days.'; RETURN 1; END
    IF @FromDate < DATEADD(DAY, -15, CAST(GETDATE() AS DATE)) BEGIN SET @Result = 'Leave older than 15 days cannot be applied for.'; RETURN 1; END
    IF LEN(LTRIM(RTRIM(ISNULL(@Reason, N'')))) < 5 BEGIN SET @Result = 'Give the reason (at least 5 characters).'; RETURN 1; END
    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.AcademicYear WHERE IsActive = 1 AND @FromDate >= FromDate AND @ToDate <= ToDate) BEGIN SET @Result = 'The dates must be inside the current academic year.'; RETURN 1; END
    SET XACT_ABORT ON;
    BEGIN TRAN;
    IF EXISTS (SELECT 1 FROM SchoolAcad.StudentLeaveRequest WITH (UPDLOCK, HOLDLOCK) WHERE StudentId = @StudentId AND Status IN (N'Pending', N'Approved') AND FromDate <= @ToDate AND ToDate >= @FromDate
               AND NOT (DaySession <> N'Full' AND @DaySession <> N'Full' AND DaySession <> @DaySession))
    BEGIN ROLLBACK; SET @Result = 'You already have a pending or approved leave on these dates.'; RETURN 1; END
    DECLARE @Id INT;
    INSERT INTO SchoolAcad.StudentLeaveRequest (StudentId, LeaveCategory, FromDate, ToDate, DaySession, Reason, CreatedUserId, LoginId)
    VALUES (@StudentId, @LeaveCategory, @FromDate, @ToDate, @DaySession, LTRIM(RTRIM(@Reason)), @CreatedUserId, @LoginId);
    SET @Id = SCOPE_IDENTITY();
    INSERT INTO SchoolAcad.StudentLeaveDocument (StudentLeaveRequestId, FileName, FilePath, ContentType, SizeBytes, CreatedUserId)
    SELECT @Id, J.FileName, J.FilePath, J.ContentType, J.SizeBytes, @CreatedUserId
    FROM OPENJSON(ISNULL(NULLIF(@DocsJson, N''), N'[]')) WITH (FileName NVARCHAR(260), FilePath NVARCHAR(500), ContentType NVARCHAR(100), SizeBytes INT) J;
    COMMIT;
    SET @Result = CONCAT('Leave request sent to your class teacher, ', @TeacherName, '.');
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

IF OBJECT_ID(N'SchoolAcad.MergeStudentLeaveStatus', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeStudentLeaveStatus AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[MergeStudentLeaveStatus]
(
      @StudentLeaveRequestId INT, @Action NVARCHAR(10), @Remarks NVARCHAR(500) = NULL, @OwnStudentId INT = NULL, @StaffId INT = NULL
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @StudentId INT, @Status NVARCHAR(20), @Teacher INT;
    SELECT @StudentId = StudentId, @Status = Status FROM SchoolAcad.StudentLeaveRequest WHERE StudentLeaveRequestId = @StudentLeaveRequestId;
    IF @StudentId IS NULL BEGIN SET @Result = 'Leave request not found.'; RETURN 1; END
    SET @Remarks = NULLIF(LTRIM(RTRIM(@Remarks)), N'');
    IF @Action = N'Cancel'
    BEGIN
        IF @OwnStudentId IS NULL OR @OwnStudentId <> @StudentId BEGIN SET @Result = 'You can cancel only your own requests.'; RETURN 1; END
        UPDATE SchoolAcad.StudentLeaveRequest SET Status = N'Cancelled', ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE StudentLeaveRequestId = @StudentLeaveRequestId AND Status = N'Pending';
        IF @@ROWCOUNT = 0 BEGIN SET @Result = 'Only a pending request can be cancelled.'; RETURN 1; END
        SET @Result = 'Leave request cancelled.';
        RETURN 0;
    END
    IF ISNULL(@Action, N'') NOT IN (N'Approve', N'Reject') BEGIN SET @Result = 'Unknown action.'; RETURN 1; END
    SELECT TOP 1 @Teacher = C.ClassTeacherStaffId FROM SchoolAcad.StudentClassEnrollment E INNER JOIN SchoolAcad.ClassSectionAllotment C ON C.ClassSectionAllotmentId = E.ClassSectionAllotmentId
    WHERE E.StudentId = @StudentId AND E.IsCurrent = 1 ORDER BY E.AcadYearId DESC;
    IF @StaffId IS NULL OR @Teacher IS NULL OR @StaffId <> @Teacher BEGIN SET @Result = 'Only the student''s class teacher can approve or reject this leave.'; RETURN 1; END
    IF @Action = N'Reject' AND LEN(ISNULL(@Remarks, N'')) < 3 BEGIN SET @Result = 'Give the reason for rejecting.'; RETURN 1; END
    UPDATE SchoolAcad.StudentLeaveRequest SET Status = CASE WHEN @Action = N'Approve' THEN N'Approved' ELSE N'Rejected' END, DecidedStaffId = @StaffId, DecidedUserId = @CreatedUserId,
           DecidedDateTime = GETDATE(), DecisionRemarks = @Remarks, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
    WHERE StudentLeaveRequestId = @StudentLeaveRequestId AND Status = N'Pending';
    IF @@ROWCOUNT = 0 BEGIN SET @Result = 'This request is already decided or cancelled.'; RETURN 1; END
    SET @Result = CASE WHEN @Action = N'Approve' THEN 'Leave approved.' ELSE 'Leave rejected.' END;
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       INTERNAL / EXTERNAL MARKS
  MergeApplyMarkScheme   : copies the split to papers without marks whose max marks equal Internal + External
                           (the class's own split first, else the all-classes one); a re-test follows its original paper
  MergeSubjectMarkScheme : saves the split of many subjects: [{SubjectId, InternalMax, ExternalMax}] (both null = none)
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeApplyMarkScheme', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeApplyMarkScheme AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[MergeApplyMarkScheme] ( @TestScheduleId INT = NULL, @AcadYearId TINYINT = NULL )
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE TS SET InternalMax = X.InternalMax, ExternalMax = X.ExternalMax
    FROM SchoolAcad.TestSchedule TS
    INNER JOIN SchoolAcad.ClassSectionAllotment C ON C.ClassSectionAllotmentId = TS.ClassSectionAllotmentId
    OUTER APPLY (SELECT TOP 1 S.InternalMax, S.ExternalMax FROM SchoolAcad.SubjectMarkScheme S
                 WHERE S.AcadYearId = C.AcadYearId AND S.SubjectId = TS.SubjectId AND (S.ClassId = C.ClassId OR S.ClassId IS NULL)
                 ORDER BY CASE WHEN S.ClassId IS NULL THEN 1 ELSE 0 END) S
    OUTER APPLY (SELECT S.InternalMax, S.ExternalMax WHERE S.InternalMax + S.ExternalMax = TS.MaxMarks) X
    WHERE TS.IsRetest = 0 AND TS.MarkStatus = N'Open' AND (@TestScheduleId IS NULL OR TS.TestScheduleId = @TestScheduleId) AND (@AcadYearId IS NULL OR C.AcadYearId = @AcadYearId)
      AND NOT EXISTS (SELECT 1 FROM SchoolAcad.StudentMark M WHERE M.TestScheduleId = TS.TestScheduleId);
    UPDATE TS SET InternalMax = CASE WHEN P.MaxMarks = TS.MaxMarks THEN P.InternalMax END, ExternalMax = CASE WHEN P.MaxMarks = TS.MaxMarks THEN P.ExternalMax END
    FROM SchoolAcad.TestSchedule TS
    INNER JOIN SchoolAcad.TestSchedule P ON P.TestScheduleId = TS.ParentTestScheduleId
    WHERE TS.IsRetest = 1 AND TS.MarkStatus = N'Open' AND (@TestScheduleId IS NULL OR TS.TestScheduleId = @TestScheduleId)
      AND NOT EXISTS (SELECT 1 FROM SchoolAcad.StudentMark M WHERE M.TestScheduleId = TS.TestScheduleId);
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

IF OBJECT_ID(N'SchoolAcad.MergeSubjectMarkScheme', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeSubjectMarkScheme AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[MergeSubjectMarkScheme]
(
      @AcadYearId TINYINT, @ClassId INT = NULL, @RowsJson NVARCHAR(MAX)
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    IF NOT EXISTS (SELECT 1 FROM SchoolAcad.AcademicYear WHERE AcadYearId = @AcadYearId) BEGIN SET @Result = 'Choose the academic year.'; RETURN 1; END
    IF @ClassId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM SchoolAcad.ClassMaster WHERE ClassId = @ClassId) BEGIN SET @Result = 'Class not found.'; RETURN 1; END
    IF ISNULL(ISJSON(@RowsJson), 0) = 0 BEGIN SET @Result = 'Subject list is not valid.'; RETURN 1; END
    DECLARE @R TABLE (SubjectId INT PRIMARY KEY, I DECIMAL(6,2), E DECIMAL(6,2));
    INSERT INTO @R SELECT SubjectId, InternalMax, ExternalMax FROM OPENJSON(@RowsJson) WITH (SubjectId INT, InternalMax DECIMAL(6,2), ExternalMax DECIMAL(6,2));
    DECLARE @Bad NVARCHAR(100) = (SELECT TOP 1 ISNULL(S.SubjectName, N'A subject') FROM @R R LEFT JOIN SchoolAcad.SubjectMaster S ON S.SubjectId = R.SubjectId
        WHERE S.SubjectId IS NULL OR (R.I IS NULL AND R.E IS NOT NULL) OR (R.I IS NOT NULL AND R.E IS NULL) OR R.I <= 0 OR R.E <= 0 OR R.I + R.E > 1000);
    IF @Bad IS NOT NULL BEGIN SET @Result = CONCAT(@Bad, ': enter both internal and external marks (above zero), or leave both empty.'); RETURN 1; END
    SET XACT_ABORT ON;
    BEGIN TRAN;
    DELETE T FROM SchoolAcad.SubjectMarkScheme T INNER JOIN @R R ON R.SubjectId = T.SubjectId WHERE T.AcadYearId = @AcadYearId AND ISNULL(T.ClassId, 0) = ISNULL(@ClassId, 0) AND R.I IS NULL;
    UPDATE T SET InternalMax = R.I, ExternalMax = R.E, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
    FROM SchoolAcad.SubjectMarkScheme T INNER JOIN @R R ON R.SubjectId = T.SubjectId
    WHERE T.AcadYearId = @AcadYearId AND ISNULL(T.ClassId, 0) = ISNULL(@ClassId, 0) AND R.I IS NOT NULL AND (T.InternalMax <> R.I OR T.ExternalMax <> R.E);
    INSERT INTO SchoolAcad.SubjectMarkScheme (AcadYearId, ClassId, SubjectId, InternalMax, ExternalMax, CreatedUserId, LoginId)
    SELECT @AcadYearId, @ClassId, R.SubjectId, R.I, R.E, @CreatedUserId, @LoginId FROM @R R
    WHERE R.I IS NOT NULL AND NOT EXISTS (SELECT 1 FROM SchoolAcad.SubjectMarkScheme T WHERE T.AcadYearId = @AcadYearId AND ISNULL(T.ClassId, 0) = ISNULL(@ClassId, 0) AND T.SubjectId = R.SubjectId);
    EXEC SchoolAcad.MergeApplyMarkScheme @AcadYearId = @AcadYearId;
    COMMIT;
    SET @Result = 'Internal / external marks saved. Papers that already have marks are not changed.';
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

/*=========================================================================================================
                                       CLASS TEACHERS   [{ClassSectionAllotmentId, StaffId}] (StaffId null = none)
============================================================================================================*/
IF OBJECT_ID(N'SchoolAcad.MergeClassTeachers', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeClassTeachers AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[MergeClassTeachers] ( @RowsJson NVARCHAR(MAX), @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    IF ISNULL(ISJSON(@RowsJson), 0) = 0 BEGIN SET @Result = 'Class list is not valid.'; RETURN 1; END
    DECLARE @R TABLE (Id INT PRIMARY KEY, StaffId INT NULL);
    INSERT INTO @R SELECT ClassSectionAllotmentId, StaffId FROM OPENJSON(@RowsJson) WITH (ClassSectionAllotmentId INT, StaffId INT);
    IF EXISTS (SELECT 1 FROM @R R WHERE NOT EXISTS (SELECT 1 FROM SchoolAcad.ClassSectionAllotment C WHERE C.ClassSectionAllotmentId = R.Id)) BEGIN SET @Result = 'A class-section was not found.'; RETURN 1; END
    IF EXISTS (SELECT 1 FROM @R R WHERE R.StaffId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM Staff.BasicInfo B WHERE B.StaffId = R.StaffId AND B.IsActive = 1 AND B.StaffType = N'Teaching'))
    BEGIN SET @Result = 'The class teacher must be an active teaching staff member.'; RETURN 1; END
    SET XACT_ABORT ON;
    BEGIN TRAN;
    INSERT INTO SchoolAcad.ClassTeacherHistory (ClassSectionAllotmentId, OldStaffId, NewStaffId, ChangedUserId, LoginId)
    SELECT C.ClassSectionAllotmentId, C.ClassTeacherStaffId, R.StaffId, @CreatedUserId, @LoginId
    FROM SchoolAcad.ClassSectionAllotment C INNER JOIN @R R ON R.Id = C.ClassSectionAllotmentId WHERE ISNULL(C.ClassTeacherStaffId, 0) <> ISNULL(R.StaffId, 0);
    DECLARE @N INT = @@ROWCOUNT;
    UPDATE C SET ClassTeacherStaffId = R.StaffId, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
    FROM SchoolAcad.ClassSectionAllotment C INNER JOIN @R R ON R.Id = C.ClassSectionAllotmentId WHERE ISNULL(C.ClassTeacherStaffId, 0) <> ISNULL(R.StaffId, 0);
    COMMIT;
    SET @Result = CONCAT('Class teachers saved: ', @N, ' changed.');
    SET NOCOUNT OFF;
    RETURN 0;
END
GO

IF OBJECT_ID(N'SchoolAcad.MergeCertificateIssue', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeCertificateIssue AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[MergeCertificateIssue] ( @StudentId INT, @CertificateType NVARCHAR(20), @Purpose NVARCHAR(200), @Conduct NVARCHAR(50) = NULL, @IssueDate DATE, @CertificateIssueId INT = NULL OUTPUT, @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    IF ISNULL(@CertificateType, N'') NOT IN (N'Bonafide', N'Conduct', N'Study') BEGIN SET @Result = 'Choose the certificate.'; RETURN 1; END
    IF LEN(LTRIM(RTRIM(ISNULL(@Purpose, N'')))) < 3 BEGIN SET @Result = 'Give the purpose.'; RETURN 1; END
    IF @CertificateType = N'Conduct' AND NULLIF(LTRIM(RTRIM(@Conduct)), N'') IS NULL BEGIN SET @Result = 'Enter the conduct.'; RETURN 1; END
    IF @IssueDate IS NULL OR @IssueDate > CAST(GETDATE() AS DATE) BEGIN SET @Result = 'Issue date cannot be in the future.'; RETURN 1; END
    SET XACT_ABORT ON;
    BEGIN TRAN;
    DECLARE @Rc INT; EXEC @Rc = sp_getapplock @Resource = N'certificate', @LockMode = N'Exclusive', @LockTimeout = 15000;
    DECLARE @No NVARCHAR(30) = CONCAT(LEFT(@CertificateType, 1), N'/', YEAR(@IssueDate), N'/', RIGHT(CONCAT(N'0000', (SELECT COUNT(1) + 1 FROM SchoolAcad.CertificateIssue WITH (HOLDLOCK) WHERE CertificateType = @CertificateType AND YEAR(IssueDate) = YEAR(@IssueDate))), 4));
    INSERT INTO SchoolAcad.CertificateIssue (CertificateNo, CertificateType, StudentId, StudentName, ParentName, ClassName, YearName, AdmissionNo, Dob, Gender, Purpose, Conduct, IssueDate, CreatedUserId, LoginId)
    SELECT TOP 1 @No, @CertificateType, S.StudentId, CONCAT_WS(' ', S.FirstName, S.MiddleName, S.LastName), ISNULL(S.FatherName, ISNULL(S.MotherName, S.GuardianName)), CONCAT(CM.ClassName, N' - ', SM.SectionName), Y.YearName, S.AdmissionNo, S.Dob, S.Gender,
           LTRIM(RTRIM(@Purpose)), NULLIF(LTRIM(RTRIM(@Conduct)), N''), @IssueDate, @CreatedUserId, @LoginId
    FROM SchoolAcad.StudAdmnInfo S INNER JOIN SchoolAcad.StudentClassEnrollment E ON E.StudentId = S.StudentId INNER JOIN SchoolAcad.ClassSectionAllotment C ON C.ClassSectionAllotmentId = E.ClassSectionAllotmentId
    INNER JOIN SchoolAcad.ClassMaster CM ON CM.ClassId = C.ClassId INNER JOIN SchoolAcad.SectionMaster SM ON SM.SectionId = C.SectionId INNER JOIN SchoolAcad.AcademicYear Y ON Y.AcadYearId = E.AcadYearId
    WHERE S.StudentId = @StudentId ORDER BY E.IsCurrent DESC, Y.FromDate DESC;
    IF @@ROWCOUNT = 0 BEGIN ROLLBACK; SET @Result = 'Student not found.'; RETURN 1; END
    SET @CertificateIssueId = SCOPE_IDENTITY();
    COMMIT;
    SET @Result = CONCAT('Certificate ', @No, ' issued.');
    RETURN 0;
END
GO

IF OBJECT_ID(N'SchoolAcad.MergeCertificateCancel', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeCertificateCancel AS SELECT 1'
GO
ALTER PROCEDURE [SchoolAcad].[MergeCertificateCancel] ( @CertificateIssueId INT, @Reason NVARCHAR(200), @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @Result NVARCHAR(350) = '' OUTPUT )
AS
BEGIN
    SET NOCOUNT ON;
    IF LEN(LTRIM(RTRIM(ISNULL(@Reason, N'')))) < 3 BEGIN SET @Result = 'Give the reason.'; RETURN 1; END
    UPDATE SchoolAcad.CertificateIssue SET IsActive = 0, CancelReason = @Reason, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId WHERE CertificateIssueId = @CertificateIssueId AND IsActive = 1;
    IF @@ROWCOUNT = 0 BEGIN SET @Result = 'Already cancelled.'; RETURN 1; END
    SET @Result = 'Certificate cancelled.';
    RETURN 0;
END
GO
