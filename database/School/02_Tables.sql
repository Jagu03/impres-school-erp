/*=========================================================================================================
  School database : TABLES
  Format follows D:\ImpresSchool\Database\SchoolTable.sql
  - <Entity>Id keys, audit columns CreatedUserId / CreatedDateTime / ModifiedUserId / ModifiedDateTime / LoginId
  - constraint names PK__ / UK__ / FK__ / CK__
  - each table is created only when missing, so this file is safe to run again
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;   -- needed for the filtered unique indexes
SET ANSI_NULLS ON;
GO

/*=========================================================================================================
                                       A. SECURITY  (HR)
============================================================================================================*/
IF OBJECT_ID(N'[HR].[RoleMaster]', N'U') IS NULL
BEGIN
    -- SELECT * FROM HR.RoleMaster
    -- DELETE HR.RoleMaster Where RoleId = 6
    CREATE TABLE [HR].[RoleMaster]
    (
        RoleId              TINYINT         NOT NULL   IDENTITY(1,1),
        RoleName            NVARCHAR(50)    NOT NULL,      -- Admin / Teacher / Student / custom roles
        IsSystemRole        BIT             NOT NULL   DEFAULT 0,  -- 1 = built in, cannot be renamed
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NULL,          -- NULL for the built-in roles
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NULL,
        CONSTRAINT  PK__RoleMaster__RoleId         PRIMARY KEY (RoleId),
        CONSTRAINT  UK__RoleMaster__RoleName       UNIQUE NONCLUSTERED (RoleName)
    )
END
GO

IF OBJECT_ID(N'[HR].[Users]', N'U') IS NULL
BEGIN
    -- SELECT * FROM HR.Users
    --UPDATE HR.Users SET Email = 'Jagadeeswaran2103@gmail.com' Where UserId = 1; -- the first school is the vendor's demo school   
    CREATE TABLE [HR].[Users]
    (
        UserId              SMALLINT        NOT NULL   IDENTITY(1,1),
        UserName            NVARCHAR(50)    NOT NULL,
        PasswordHash        NVARCHAR(200)   NOT NULL,      -- PBKDF2-SHA256, never the plain password
        DisplayName         NVARCHAR(150)   NOT NULL,
        Email               NVARCHAR(150)   NULL,
        MobileNo            VARCHAR(15)     NULL,
        RoleId              TINYINT         NOT NULL,
        StaffId             INT             NULL,          -- set for staff logins
        StudentId           INT             NULL,          -- set for student logins
        LastLoginDateTime   DATETIME        NULL,
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NULL,          -- NULL only for the first admin (created at registration)
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NULL,
        CONSTRAINT  PK__Users__UserId              PRIMARY KEY (UserId),
        CONSTRAINT  UK__Users__UserName            UNIQUE NONCLUSTERED (UserName),
        CONSTRAINT  FK__Users__RoleId              FOREIGN KEY (RoleId)        REFERENCES HR.RoleMaster(RoleId),
        CONSTRAINT  FK__Users__CreatedUserId       FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId)
    )
END
GO

IF OBJECT_ID(N'HR.FK__RoleMaster__CreatedUserId', N'F') IS NULL
    ALTER TABLE HR.RoleMaster ADD CONSTRAINT FK__RoleMaster__CreatedUserId FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId);
GO

IF OBJECT_ID(N'[HR].[UserLoginLog]', N'U') IS NULL
BEGIN
    -- One row per successful sign-in. Its LoginId is stamped on every row the user saves in that session.
    -- SELECT * FROM HR.UserLoginLog
    CREATE TABLE [HR].[UserLoginLog]
    (
        LoginId             BIGINT          NOT NULL   IDENTITY(1001,1),
        UserId              SMALLINT        NOT NULL,
        LoginDateTime       DATETIME        NOT NULL   DEFAULT GETDATE(),
        IpAddress           VARCHAR(45)     NULL,
        UserAgent           NVARCHAR(300)   NULL,
        CONSTRAINT  PK__UserLoginLog__LoginId      PRIMARY KEY (LoginId),
        CONSTRAINT  FK__UserLoginLog__UserId       FOREIGN KEY (UserId) REFERENCES HR.Users(UserId)
    )
END
GO

IF OBJECT_ID(N'[HR].[ScreenMaster]', N'U') IS NULL
BEGIN
    -- Filled from ScreenCatalog.cs by HR.MergeScreenCatalog on every API start.
    -- SELECT * FROM HR.ScreenMaster
    CREATE TABLE [HR].[ScreenMaster]
    (
        ScreenId            SMALLINT        NOT NULL   IDENTITY(1,1),
        ScreenCode          NVARCHAR(50)    NOT NULL,
        ScreenName          NVARCHAR(100)   NOT NULL,
        ModuleName          NVARCHAR(100)   NOT NULL,
        DisplayOrder        INT             NOT NULL   DEFAULT 1,
        IsImplemented       BIT             NOT NULL   DEFAULT 0,  -- 0 = page still "coming soon"
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedDateTime    DATETIME        NULL,
        CONSTRAINT  PK__ScreenMaster__ScreenId     PRIMARY KEY (ScreenId),
        CONSTRAINT  UK__ScreenMaster__ScreenCode   UNIQUE NONCLUSTERED (ScreenCode)
    )
END
GO

IF OBJECT_ID(N'[HR].[RoleScreenRights]', N'U') IS NULL
BEGIN
    -- SELECT * FROM HR.RoleScreenRights
    CREATE TABLE [HR].[RoleScreenRights]
    (
        RoleScreenRightId   INT             NOT NULL   IDENTITY(1,1),
        RoleId              TINYINT         NOT NULL,
        ScreenId            SMALLINT        NOT NULL,
        CanView             BIT             NOT NULL   DEFAULT 0,
        CanAdd              BIT             NOT NULL   DEFAULT 0,
        CanEdit             BIT             NOT NULL   DEFAULT 0,
        CanDelete           BIT             NOT NULL   DEFAULT 0,
        CreatedUserId       SMALLINT        NULL,          -- NULL for default rights created by the system
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NULL,
        CONSTRAINT  PK__RoleScreenRights__Id           PRIMARY KEY (RoleScreenRightId),
        CONSTRAINT  UK__RoleScreenRights               UNIQUE NONCLUSTERED (RoleId, ScreenId),
        CONSTRAINT  FK__RoleScreenRights__RoleId       FOREIGN KEY (RoleId)        REFERENCES HR.RoleMaster(RoleId),
        CONSTRAINT  FK__RoleScreenRights__ScreenId     FOREIGN KEY (ScreenId)      REFERENCES HR.ScreenMaster(ScreenId),
        CONSTRAINT  FK__RoleScreenRights__CreatedUserId FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId)
    )
END
GO

/*=========================================================================================================
                                       B. STAFF
============================================================================================================*/
IF OBJECT_ID(N'[Staff].[BasicInfo]', N'U') IS NULL
BEGIN
    -- SELECT * FROM Staff.BasicInfo
    CREATE TABLE [Staff].[BasicInfo]
    (
        StaffId             INT             NOT NULL   IDENTITY(1,1),
        StaffCode           NVARCHAR(20)    NOT NULL,      -- STF0001, generated by Staff.MergeBasicInfo
        FirstName           NVARCHAR(100)   NOT NULL,
        LastName            NVARCHAR(100)   NULL,
        Gender              NVARCHAR(10)    NOT NULL,
        Dob                 DATE            NULL,
        DateOfJoining       DATE            NOT NULL,
        StaffType           NVARCHAR(20)    NOT NULL   DEFAULT 'Teaching',  -- Teaching / Non-Teaching
        Designation         NVARCHAR(100)   NULL,          -- Principal / PG Teacher / Clerk ...
        Department          NVARCHAR(100)   NULL,          -- Science / Languages / Office ...
        Qualification       NVARCHAR(200)   NULL,
        ExperienceYears     DECIMAL(4,1)    NULL,
        MobileNo            VARCHAR(15)     NULL,
        Email               NVARCHAR(150)   NULL,
        BloodGroup          NVARCHAR(5)     NULL,
        EmergencyContactNo  VARCHAR(15)     NULL,
        Address             NVARCHAR(500)   NULL,
        RelievingDate       DATE            NULL,
        Remarks             NVARCHAR(1000)  NULL,
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__BasicInfo__StaffId         PRIMARY KEY (StaffId),
        CONSTRAINT  UK__BasicInfo__StaffCode       UNIQUE NONCLUSTERED (StaffCode),
        CONSTRAINT  CK__BasicInfo__Gender          CHECK (Gender IN (N'Male', N'Female', N'Other')),
        CONSTRAINT  CK__BasicInfo__StaffType       CHECK (StaffType IN (N'Teaching', N'Non-Teaching')),
        CONSTRAINT  CK__BasicInfo__Relieving       CHECK (RelievingDate IS NULL OR RelievingDate >= DateOfJoining),
        CONSTRAINT  FK__BasicInfo__CreatedUserId   FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId)
    )
END
GO

/*=========================================================================================================
                                       C. ACADEMIC MASTERS
============================================================================================================*/
IF OBJECT_ID(N'[SchoolAcad].[AcademicYear]', N'U') IS NULL
BEGIN
    -- Only one academic year is active (the current year) at a time - see MergeAcademicYears.
    -- SELECT * FROM SchoolAcad.AcademicYear
    CREATE TABLE [SchoolAcad].[AcademicYear]
    (
        AcadYearId          TINYINT       NOT NULL   IDENTITY(1,1),
        YearName            NVARCHAR(100) NOT NULL,
        FromDate            DATE          NOT NULL,
        ToDate              DATE          NOT NULL,
        IsActive            BIT           NOT NULL DEFAULT 1,
        CreatedUserId       SMALLINT      NOT NULL,
        CreatedDateTime     DATETIME      NOT NULL DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT      NULL,
        ModifiedDateTime    DATETIME      NULL,
        LoginId             BIGINT        NOT NULL,
        CONSTRAINT  PK__AcademicYear__AcadYearId      PRIMARY KEY (AcadYearId),
        CONSTRAINT  UK__AcademicYear__YearName        UNIQUE NONCLUSTERED (YearName),
        CONSTRAINT  CK__AcademicYear__Dates           CHECK (ToDate > FromDate),
        CONSTRAINT  FK__AcademicYear__CreatedUserId   FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId)
    )
END
GO

IF OBJECT_ID(N'[SchoolAcad].[ClassMaster]', N'U') IS NULL
BEGIN
    -- SELECT * FROM SchoolAcad.ClassMaster
    CREATE TABLE SchoolAcad.ClassMaster
    (
        ClassId             INT             NOT NULL   IDENTITY(1,1),
        ClassName           NVARCHAR(100)   NOT NULL,
        DisplayOrder        INT             NOT NULL,      -- also the promotion order
        IsActive            BIT             NOT NULL   DEFAULT 1,
        Remarks             NVARCHAR(1000)  NULL,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__ClassMaster__ClassId       PRIMARY KEY (ClassId),
        CONSTRAINT  UK__ClassMaster__ClassName     UNIQUE NONCLUSTERED (ClassName),
        CONSTRAINT  FK__ClassMaster__CreatedUserId FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId)
    )
END
GO

IF OBJECT_ID(N'[SchoolAcad].[SectionMaster]', N'U') IS NULL
BEGIN
    -- SELECT * FROM SchoolAcad.SectionMaster
    CREATE TABLE SchoolAcad.SectionMaster
    (
        SectionId           INT             NOT NULL   IDENTITY(1,1),
        SectionName         NVARCHAR(50)    NOT NULL,
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__SectionMaster__SectionId       PRIMARY KEY (SectionId),
        CONSTRAINT  UK__SectionMaster__SectionName     UNIQUE NONCLUSTERED (SectionName),
        CONSTRAINT  FK__SectionMaster__CreatedUserId   FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId)
    )
END
GO

IF OBJECT_ID(N'[SchoolAcad].[RoomTypeMaster]', N'U') IS NULL
BEGIN
    -- SELECT * FROM SchoolAcad.RoomTypeMaster
    CREATE TABLE [SchoolAcad].[RoomTypeMaster]
    (
        RoomTypeId          TINYINT         NOT NULL   IDENTITY(1,1),
        RoomTypeName        NVARCHAR(50)    NOT NULL,      -- Classroom / Science Lab / Computer Lab / Auditorium / Library
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__RoomTypeMaster__RoomTypeId     PRIMARY KEY (RoomTypeId),
        CONSTRAINT  UK__RoomTypeMaster__RoomTypeName   UNIQUE NONCLUSTERED (RoomTypeName),
        CONSTRAINT  FK__RoomTypeMaster__CreatedUserId  FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId)
    )
END
GO

IF OBJECT_ID(N'[SchoolAcad].[FacilityMaster]', N'U') IS NULL
BEGIN
    -- SELECT * FROM SchoolAcad.FacilityMaster
    CREATE TABLE [SchoolAcad].[FacilityMaster]
    (
        FacilityId          INT             NOT NULL   IDENTITY(1,1),
        FacilityName        NVARCHAR(100)   NOT NULL,      -- Projector / Smart Board / AC / Lab Benches / CCTV
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__FacilityMaster__FacilityId     PRIMARY KEY (FacilityId),
        CONSTRAINT  UK__FacilityMaster__FacilityName   UNIQUE NONCLUSTERED (FacilityName),
        CONSTRAINT  FK__FacilityMaster__CreatedUserId  FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId)
    )
END
GO

IF OBJECT_ID(N'[SchoolAcad].[RoomMaster]', N'U') IS NULL
BEGIN
    -- SELECT * FROM SchoolAcad.RoomMaster
    CREATE TABLE [SchoolAcad].[RoomMaster]
    (
        RoomId              INT             NOT NULL   IDENTITY(1,1),
        RoomNo              NVARCHAR(20)    NOT NULL,
        RoomName            NVARCHAR(100)   NULL,
        RoomTypeId          TINYINT         NOT NULL,
        BuildingName        NVARCHAR(100)   NULL,
        FloorNo             TINYINT         NULL,
        Capacity            SMALLINT        NOT NULL,
        RoomStatus          NVARCHAR(20)    NOT NULL   DEFAULT 'Available',  -- Available / UnderMaintenance / Closed
        Remarks             NVARCHAR(1000)  NULL,
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__RoomMaster__RoomId          PRIMARY KEY (RoomId),
        CONSTRAINT  UK__RoomMaster__RoomNo          UNIQUE NONCLUSTERED (RoomNo),
        CONSTRAINT  CK__RoomMaster__Capacity        CHECK (Capacity > 0),
        CONSTRAINT  CK__RoomMaster__RoomStatus      CHECK (RoomStatus IN ('Available','UnderMaintenance','Closed')),
        CONSTRAINT  FK__RoomMaster__RoomTypeId      FOREIGN KEY (RoomTypeId)    REFERENCES SchoolAcad.RoomTypeMaster(RoomTypeId),
        CONSTRAINT  FK__RoomMaster__CreatedUserId   FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId)
    )
END
GO

IF OBJECT_ID(N'[SchoolAcad].[RoomFacilityMapping]', N'U') IS NULL
BEGIN
    -- SELECT * FROM SchoolAcad.RoomFacilityMapping
    CREATE TABLE [SchoolAcad].[RoomFacilityMapping]
    (
        RoomFacilityId      INT             NOT NULL   IDENTITY(1,1),
        RoomId              INT             NOT NULL,
        FacilityId          INT             NOT NULL,
        Quantity            SMALLINT        NOT NULL   DEFAULT 1,
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__RoomFacilityMapping__Id           PRIMARY KEY (RoomFacilityId),
        CONSTRAINT  FK__RoomFacilityMapping__RoomId       FOREIGN KEY (RoomId)     REFERENCES SchoolAcad.RoomMaster(RoomId),
        CONSTRAINT  FK__RoomFacilityMapping__FacilityId   FOREIGN KEY (FacilityId) REFERENCES SchoolAcad.FacilityMaster(FacilityId),
        CONSTRAINT  FK__RoomFacilityMapping__CreatedUserId FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId),
        CONSTRAINT  UK__RoomFacilityMapping               UNIQUE NONCLUSTERED (RoomId, FacilityId)
    )
END
GO

IF OBJECT_ID(N'[SchoolAcad].[ClassSectionAllotment]', N'U') IS NULL
BEGIN
    -- SELECT * FROM SchoolAcad.ClassSectionAllotment
    CREATE TABLE [SchoolAcad].[ClassSectionAllotment]
    (
        ClassSectionAllotmentId  INT          NOT NULL IDENTITY(1,1),
        AcadYearId               TINYINT      NOT NULL,
        ClassId                  INT          NOT NULL,
        SectionId                INT          NOT NULL,
        ClassTeacherStaffId      INT          NULL,
        HomeRoomId               INT          NULL,
        MaxStrength              SMALLINT     NULL,          -- design limit; admission is refused beyond it
        IsActive                 BIT          NOT NULL DEFAULT 1,
        Remarks                  NVARCHAR(1000) NULL,
        CreatedUserId            SMALLINT     NOT NULL,
        CreatedDateTime          DATETIME     NOT NULL DEFAULT GETDATE(),
        ModifiedUserId           SMALLINT     NULL,
        ModifiedDateTime         DATETIME     NULL,
        LoginId                  BIGINT       NOT NULL,
        CONSTRAINT PK__ClassSectionAllotment__Id  PRIMARY KEY (ClassSectionAllotmentId),
        CONSTRAINT FK__ClassSectionAllotment__AcadYearId  FOREIGN KEY (AcadYearId) REFERENCES SchoolAcad.AcademicYear(AcadYearId),
        CONSTRAINT FK__ClassSectionAllotment__ClassId     FOREIGN KEY (ClassId)    REFERENCES SchoolAcad.ClassMaster(ClassId),
        CONSTRAINT FK__ClassSectionAllotment__SectionId   FOREIGN KEY (SectionId)  REFERENCES SchoolAcad.SectionMaster(SectionId),
        CONSTRAINT FK__ClassSectionAllotment__ClassTeacherStaffId FOREIGN KEY (ClassTeacherStaffId) REFERENCES Staff.BasicInfo(StaffId),
        CONSTRAINT FK__ClassSectionAllotment__HomeRoomId  FOREIGN KEY (HomeRoomId) REFERENCES SchoolAcad.RoomMaster(RoomId),
        CONSTRAINT FK__ClassSectionAllotment__CreatedUserId FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId),
        CONSTRAINT CK__ClassSectionAllotment__MaxStrength CHECK (MaxStrength IS NULL OR MaxStrength > 0),
        CONSTRAINT UK__ClassSectionAllotment  UNIQUE NONCLUSTERED (AcadYearId, ClassId, SectionId)
    )
END
GO

IF OBJECT_ID(N'[SchoolAcad].[SubjectTypeMaster]', N'U') IS NULL
BEGIN
    -- SELECT * FROM SchoolAcad.SubjectTypeMaster
    CREATE TABLE [SchoolAcad].[SubjectTypeMaster]
    (
        SubjectTypeId       TINYINT         NOT NULL   IDENTITY(1,1),
        SubjectTypeName     NVARCHAR(50)    NOT NULL,      -- Theory / Practical / Project / Viva
        DisplayOrder        INT             NOT NULL   DEFAULT 1,
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__SubjectTypeMaster__SubjectTypeId     PRIMARY KEY (SubjectTypeId),
        CONSTRAINT  UK__SubjectTypeMaster__SubjectTypeName   UNIQUE NONCLUSTERED (SubjectTypeName),
        CONSTRAINT  FK__SubjectTypeMaster__CreatedUserId     FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId)
    )
END
GO

IF OBJECT_ID(N'[SchoolAcad].[SubjectMaster]', N'U') IS NULL
BEGIN
    -- SELECT * FROM SchoolAcad.SubjectMaster
    CREATE TABLE [SchoolAcad].[SubjectMaster]
    (
        SubjectId           INT             NOT NULL   IDENTITY(1,1),
        SubjectName         NVARCHAR(100)   NOT NULL,
        SubjectCode         NVARCHAR(20)    NULL,
        IsElective          BIT             NOT NULL   DEFAULT 0,  -- 1 = only ever assigned via an ElectiveGroup
        HasComponents       BIT             NOT NULL   DEFAULT 0,  -- 1 = split into Theory/Practical/Project
        DisplayOrder        INT             NOT NULL   DEFAULT 1,
        Remarks             NVARCHAR(1000)  NULL,
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__SubjectMaster__SubjectId      PRIMARY KEY (SubjectId),
        CONSTRAINT  UK__SubjectMaster__SubjectName    UNIQUE NONCLUSTERED (SubjectName),
        CONSTRAINT  FK__SubjectMaster__CreatedUserId  FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId)
    )
END
GO

IF OBJECT_ID(N'[SchoolAcad].[SubjectComponentMapping]', N'U') IS NULL
BEGIN
    -- e.g. Computer -> Theory + Practical + Project, each with own marks
    -- SELECT * FROM SchoolAcad.SubjectComponentMapping
    CREATE TABLE [SchoolAcad].[SubjectComponentMapping]
    (
        SubjectComponentId  INT             NOT NULL   IDENTITY(1,1),
        SubjectId           INT             NOT NULL,
        SubjectTypeId       TINYINT         NOT NULL,
        MaxMarks            DECIMAL(6,2)    NULL,
        PassMarks           DECIMAL(6,2)    NULL,
        DisplayOrder        INT             NOT NULL   DEFAULT 1,
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__SubjectComponentMapping__Id            PRIMARY KEY (SubjectComponentId),
        CONSTRAINT  FK__SubjectComponentMapping__SubjectId     FOREIGN KEY (SubjectId)     REFERENCES SchoolAcad.SubjectMaster(SubjectId),
        CONSTRAINT  FK__SubjectComponentMapping__SubjectTypeId FOREIGN KEY (SubjectTypeId) REFERENCES SchoolAcad.SubjectTypeMaster(SubjectTypeId),
        CONSTRAINT  FK__SubjectComponentMapping__CreatedUserId FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId),
        CONSTRAINT  UK__SubjectComponentMapping                UNIQUE NONCLUSTERED (SubjectId, SubjectTypeId)
    )
END
GO

IF OBJECT_ID(N'[SchoolAcad].[ElectiveGroupMaster]', N'U') IS NULL
BEGIN
    -- e.g. 'Second Language'
    -- SELECT * FROM SchoolAcad.ElectiveGroupMaster
    CREATE TABLE [SchoolAcad].[ElectiveGroupMaster]
    (
        ElectiveGroupId     INT             NOT NULL   IDENTITY(1,1),
        GroupName           NVARCHAR(100)   NOT NULL,
        Remarks             NVARCHAR(1000)  NULL,
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__ElectiveGroupMaster__Id         PRIMARY KEY (ElectiveGroupId),
        CONSTRAINT  UK__ElectiveGroupMaster__GroupName  UNIQUE NONCLUSTERED (GroupName),
        CONSTRAINT  FK__ElectiveGroupMaster__CreatedUserId FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId)
    )
END
GO

IF OBJECT_ID(N'[SchoolAcad].[ElectiveGroupSubject]', N'U') IS NULL
BEGIN
    -- options inside a group: Tamil / Hindi / French
    -- SELECT * FROM SchoolAcad.ElectiveGroupSubject
    CREATE TABLE [SchoolAcad].[ElectiveGroupSubject]
    (
        ElectiveGroupSubjectId INT           NOT NULL   IDENTITY(1,1),
        ElectiveGroupId        INT           NOT NULL,
        SubjectId              INT           NOT NULL,
        IsActive               BIT           NOT NULL   DEFAULT 1,
        CreatedUserId          SMALLINT      NOT NULL,
        CreatedDateTime        DATETIME      NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId         SMALLINT      NULL,
        ModifiedDateTime       DATETIME      NULL,
        LoginId                BIGINT        NOT NULL,
        CONSTRAINT  PK__ElectiveGroupSubject__Id          PRIMARY KEY (ElectiveGroupSubjectId),
        CONSTRAINT  FK__ElectiveGroupSubject__GroupId     FOREIGN KEY (ElectiveGroupId) REFERENCES SchoolAcad.ElectiveGroupMaster(ElectiveGroupId),
        CONSTRAINT  FK__ElectiveGroupSubject__SubjectId   FOREIGN KEY (SubjectId)       REFERENCES SchoolAcad.SubjectMaster(SubjectId),
        CONSTRAINT  FK__ElectiveGroupSubject__CreatedUserId FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId),
        CONSTRAINT  UK__ElectiveGroupSubject               UNIQUE NONCLUSTERED (ElectiveGroupId, SubjectId)
    )
END
GO

IF OBJECT_ID(N'[SchoolAcad].[ClassSubjectAllotment]', N'U') IS NULL
BEGIN
    -- Which subjects / elective slots apply to a Class in a given Year.
    -- A row is EITHER a compulsory SubjectId OR an ElectiveGroupId slot (CK__ClassSubjectAllotment__OneOf).
    -- SELECT * FROM SchoolAcad.ClassSubjectAllotment
    CREATE TABLE [SchoolAcad].[ClassSubjectAllotment]
    (
        ClassSubjectAllotmentId INT          NOT NULL   IDENTITY(1,1),
        AcadYearId              TINYINT      NOT NULL,
        ClassId                 INT          NOT NULL,
        SubjectId               INT          NULL,       -- set when this row is a fixed/compulsory subject
        ElectiveGroupId         INT          NULL,       -- set when this row is a choice-group slot
        PeriodsPerWeek          TINYINT      NULL,
        IsCompulsory            BIT          NOT NULL   DEFAULT 1,
        Remarks                 NVARCHAR(1000) NULL,
        IsActive                BIT          NOT NULL   DEFAULT 1,
        CreatedUserId           SMALLINT     NOT NULL,
        CreatedDateTime         DATETIME     NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId          SMALLINT     NULL,
        ModifiedDateTime        DATETIME     NULL,
        LoginId                 BIGINT       NOT NULL,
        CONSTRAINT  PK__ClassSubjectAllotment__Id              PRIMARY KEY (ClassSubjectAllotmentId),
        CONSTRAINT  CK__ClassSubjectAllotment__OneOf           CHECK ((SubjectId IS NULL AND ElectiveGroupId IS NOT NULL) OR (SubjectId IS NOT NULL AND ElectiveGroupId IS NULL)),
        CONSTRAINT  FK__ClassSubjectAllotment__AcadYearId      FOREIGN KEY (AcadYearId)      REFERENCES SchoolAcad.AcademicYear(AcadYearId),
        CONSTRAINT  FK__ClassSubjectAllotment__ClassId         FOREIGN KEY (ClassId)         REFERENCES SchoolAcad.ClassMaster(ClassId),
        CONSTRAINT  FK__ClassSubjectAllotment__SubjectId       FOREIGN KEY (SubjectId)       REFERENCES SchoolAcad.SubjectMaster(SubjectId),
        CONSTRAINT  FK__ClassSubjectAllotment__ElectiveGroupId FOREIGN KEY (ElectiveGroupId) REFERENCES SchoolAcad.ElectiveGroupMaster(ElectiveGroupId),
        CONSTRAINT  FK__ClassSubjectAllotment__CreatedUserId   FOREIGN KEY (CreatedUserId)   REFERENCES HR.Users(UserId)
    )
END
GO

IF OBJECT_ID(N'[SchoolAcad].[PeriodMaster]', N'U') IS NULL
BEGIN
    -- SELECT * FROM SchoolAcad.PeriodMaster
    CREATE TABLE [SchoolAcad].[PeriodMaster]
    (
        PeriodId            TINYINT         NOT NULL   IDENTITY(1,1),
        PeriodNo            TINYINT         NOT NULL,
        PeriodName          NVARCHAR(50)    NOT NULL,      -- Period 1 / Lunch Break / Assembly
        StartTime           TIME(0)         NOT NULL,
        EndTime             TIME(0)         NOT NULL,
        IsBreak             BIT             NOT NULL   DEFAULT 0,  -- 1 = no subject can be placed here
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__PeriodMaster__PeriodId     PRIMARY KEY (PeriodId),
        CONSTRAINT  UK__PeriodMaster__PeriodNo     UNIQUE NONCLUSTERED (PeriodNo),
        CONSTRAINT  CK__PeriodMaster__Times        CHECK (EndTime > StartTime),
        CONSTRAINT  FK__PeriodMaster__CreatedUserId FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId)
    )
END
GO

IF OBJECT_ID(N'[SchoolAcad].[TeacherSubjectAllotment]', N'U') IS NULL
BEGIN
    -- Who teaches which subject to which class-section this year. Source of truth for Timetable and Homework.
    -- SELECT * FROM SchoolAcad.TeacherSubjectAllotment
    CREATE TABLE [SchoolAcad].[TeacherSubjectAllotment]
    (
        TeacherSubjectAllotmentId INT       NOT NULL   IDENTITY(1,1),
        ClassSectionAllotmentId   INT       NOT NULL,      -- carries AcadYear + Class + Section
        SubjectId                 INT       NOT NULL,
        StaffId                   INT       NOT NULL,
        IsActive                  BIT       NOT NULL   DEFAULT 1,
        CreatedUserId             SMALLINT  NOT NULL,
        CreatedDateTime           DATETIME  NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId            SMALLINT  NULL,
        ModifiedDateTime          DATETIME  NULL,
        LoginId                   BIGINT    NOT NULL,
        CONSTRAINT  PK__TeacherSubjectAllotment__Id        PRIMARY KEY (TeacherSubjectAllotmentId),
        CONSTRAINT  FK__TeacherSubjectAllotment__CSAId     FOREIGN KEY (ClassSectionAllotmentId) REFERENCES SchoolAcad.ClassSectionAllotment(ClassSectionAllotmentId),
        CONSTRAINT  FK__TeacherSubjectAllotment__SubjectId FOREIGN KEY (SubjectId)     REFERENCES SchoolAcad.SubjectMaster(SubjectId),
        CONSTRAINT  FK__TeacherSubjectAllotment__TeacherId FOREIGN KEY (StaffId)       REFERENCES Staff.BasicInfo(StaffId),
        CONSTRAINT  FK__TeacherSubjectAllotment__CreatedUserId FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId),
        CONSTRAINT  UK__TeacherSubjectAllotment            UNIQUE NONCLUSTERED (ClassSectionAllotmentId, SubjectId, StaffId)
    )
END
GO

IF OBJECT_ID(N'[SchoolAcad].[ClassTimetable]', N'U') IS NULL
BEGIN
    -- Weekly timetable. The same table gives the teacher timetable (filter on StaffId).
    -- Elective slots: one row PER elective subject in the same Day+Period.
    -- SELECT * FROM SchoolAcad.ClassTimetable
    CREATE TABLE [SchoolAcad].[ClassTimetable]
    (
        ClassTimetableId        INT         NOT NULL   IDENTITY(1,1),
        ClassSectionAllotmentId INT         NOT NULL,
        DayOfWeek               TINYINT     NOT NULL,      -- 1=Monday ... 7=Sunday
        PeriodId                TINYINT     NOT NULL,
        SubjectId               INT         NOT NULL,
        SubjectTypeId           TINYINT     NULL,          -- Theory/Practical for HasComponents subjects
        ElectiveGroupId         INT         NULL,          -- set when this row is part of an elective split
        StaffId                 INT         NOT NULL,
        RoomId                  INT         NULL,
        EffectiveFrom           DATE        NOT NULL,      -- lets you revise the timetable mid-year
        EffectiveTo             DATE        NULL,
        IsActive                BIT         NOT NULL   DEFAULT 1,
        CreatedUserId           SMALLINT    NOT NULL,
        CreatedDateTime         DATETIME    NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId          SMALLINT    NULL,
        ModifiedDateTime        DATETIME    NULL,
        LoginId                 BIGINT      NOT NULL,
        CONSTRAINT  PK__ClassTimetable__Id             PRIMARY KEY (ClassTimetableId),
        CONSTRAINT  CK__ClassTimetable__DayOfWeek      CHECK (DayOfWeek BETWEEN 1 AND 7),
        CONSTRAINT  CK__ClassTimetable__Effective      CHECK (EffectiveTo IS NULL OR EffectiveTo >= EffectiveFrom),
        CONSTRAINT  FK__ClassTimetable__CSAId          FOREIGN KEY (ClassSectionAllotmentId) REFERENCES SchoolAcad.ClassSectionAllotment(ClassSectionAllotmentId),
        CONSTRAINT  FK__ClassTimetable__PeriodId       FOREIGN KEY (PeriodId)        REFERENCES SchoolAcad.PeriodMaster(PeriodId),
        CONSTRAINT  FK__ClassTimetable__SubjectId      FOREIGN KEY (SubjectId)       REFERENCES SchoolAcad.SubjectMaster(SubjectId),
        CONSTRAINT  FK__ClassTimetable__SubjectTypeId  FOREIGN KEY (SubjectTypeId)   REFERENCES SchoolAcad.SubjectTypeMaster(SubjectTypeId),
        CONSTRAINT  FK__ClassTimetable__RoomId         FOREIGN KEY (RoomId)          REFERENCES SchoolAcad.RoomMaster(RoomId),
        CONSTRAINT  FK__ClassTimetable__CreatedUserId  FOREIGN KEY (CreatedUserId)   REFERENCES HR.Users(UserId),
        CONSTRAINT  FK__ClassTimetable__GroupSubject   FOREIGN KEY (ElectiveGroupId, SubjectId) REFERENCES SchoolAcad.ElectiveGroupSubject(ElectiveGroupId, SubjectId),
        CONSTRAINT  FK__ClassTimetable__TeacherAllotment FOREIGN KEY (ClassSectionAllotmentId, SubjectId, StaffId)
                    REFERENCES SchoolAcad.TeacherSubjectAllotment(ClassSectionAllotmentId, SubjectId, StaffId),
        CONSTRAINT  UK__ClassTimetable__Slot           UNIQUE NONCLUSTERED (ClassSectionAllotmentId, DayOfWeek, PeriodId, SubjectId, EffectiveFrom)
    )
END
GO

IF OBJECT_ID(N'[SchoolAcad].[AlternateTimetable]', N'U') IS NULL
BEGIN
    -- Substitution for one timetable period on one date (absent teacher, changed subject).
    -- SELECT * FROM SchoolAcad.AlternateTimetable
    CREATE TABLE [SchoolAcad].[AlternateTimetable]
    (
        AlternateTimetableId INT            NOT NULL   IDENTITY(1,1),
        AlternateDate        DATE           NOT NULL,
        ClassTimetableId     INT            NOT NULL,
        SubstituteStaffId    INT            NULL,
        SubstituteSubjectId  INT            NULL,
        Reason               NVARCHAR(500)  NULL,
        IsActive             BIT            NOT NULL   DEFAULT 1,
        CreatedUserId        SMALLINT       NOT NULL,
        CreatedDateTime      DATETIME       NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId       SMALLINT       NULL,
        ModifiedDateTime     DATETIME       NULL,
        LoginId              BIGINT         NOT NULL,
        CONSTRAINT  PK__AlternateTimetable__Id               PRIMARY KEY (AlternateTimetableId),
        CONSTRAINT  CK__AlternateTimetable__Something        CHECK (SubstituteStaffId IS NOT NULL OR SubstituteSubjectId IS NOT NULL),
        CONSTRAINT  FK__AlternateTimetable__ClassTimetableId FOREIGN KEY (ClassTimetableId)    REFERENCES SchoolAcad.ClassTimetable(ClassTimetableId),
        CONSTRAINT  FK__AlternateTimetable__StaffId          FOREIGN KEY (SubstituteStaffId)   REFERENCES Staff.BasicInfo(StaffId),
        CONSTRAINT  FK__AlternateTimetable__SubjectId        FOREIGN KEY (SubstituteSubjectId) REFERENCES SchoolAcad.SubjectMaster(SubjectId),
        CONSTRAINT  FK__AlternateTimetable__CreatedUserId    FOREIGN KEY (CreatedUserId)       REFERENCES HR.Users(UserId),
        CONSTRAINT  UK__AlternateTimetable                   UNIQUE NONCLUSTERED (AlternateDate, ClassTimetableId)
    )
END
GO

/*---------------------------------------------------------------------------------------------------------
  Academic Calendar  (IsHoliday categories are skipped by attendance)
---------------------------------------------------------------------------------------------------------*/
IF OBJECT_ID(N'[SchoolAcad].[EventCategoryMaster]', N'U') IS NULL
BEGIN
    -- SELECT * FROM SchoolAcad.EventCategoryMaster
    CREATE TABLE [SchoolAcad].[EventCategoryMaster]
    (
        EventCategoryId     TINYINT         NOT NULL   IDENTITY(1,1),
        CategoryName        NVARCHAR(100)   NOT NULL,      -- Holiday / Examination / Sports Day / Parents Meeting
        ColorCode           NVARCHAR(7)     NULL,          -- #RRGGBB for calendar UI
        IsHoliday           BIT             NOT NULL   DEFAULT 0,
        DisplayOrder        INT             NOT NULL   DEFAULT 1,
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__EventCategoryMaster__Id            PRIMARY KEY (EventCategoryId),
        CONSTRAINT  UK__EventCategoryMaster__CategoryName  UNIQUE NONCLUSTERED (CategoryName),
        CONSTRAINT  FK__EventCategoryMaster__CreatedUserId FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId)
    )
END
GO

IF OBJECT_ID(N'[SchoolAcad].[AcademicCalendarEvent]', N'U') IS NULL
BEGIN
    -- SELECT * FROM SchoolAcad.AcademicCalendarEvent
    CREATE TABLE [SchoolAcad].[AcademicCalendarEvent]
    (
        EventId             INT             NOT NULL   IDENTITY(1,1),
        AcadYearId          TINYINT         NOT NULL,
        EventCategoryId     TINYINT         NOT NULL,
        EventTitle          NVARCHAR(200)   NOT NULL,
        StartDate           DATE            NOT NULL,
        EndDate             DATE            NOT NULL,
        StartTime           TIME(0)         NULL,          -- NULL for all-day events
        EndTime             TIME(0)         NULL,
        Venue               NVARCHAR(200)   NULL,
        RoomId              INT             NULL,
        Description         NVARCHAR(2000)  NULL,
        IsForAllClasses     BIT             NOT NULL   DEFAULT 1,  -- 0 = see AcademicCalendarEventClass
        IsPublished         BIT             NOT NULL   DEFAULT 0,
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__AcademicCalendarEvent__EventId     PRIMARY KEY (EventId),
        CONSTRAINT  CK__AcademicCalendarEvent__Dates       CHECK (EndDate >= StartDate),
        CONSTRAINT  CK__AcademicCalendarEvent__Times       CHECK ((StartTime IS NULL AND EndTime IS NULL) OR (StartTime IS NOT NULL AND EndTime IS NOT NULL)),
        CONSTRAINT  FK__AcademicCalendarEvent__AcadYearId  FOREIGN KEY (AcadYearId)      REFERENCES SchoolAcad.AcademicYear(AcadYearId),
        CONSTRAINT  FK__AcademicCalendarEvent__CategoryId  FOREIGN KEY (EventCategoryId) REFERENCES SchoolAcad.EventCategoryMaster(EventCategoryId),
        CONSTRAINT  FK__AcademicCalendarEvent__RoomId      FOREIGN KEY (RoomId)          REFERENCES SchoolAcad.RoomMaster(RoomId),
        CONSTRAINT  FK__AcademicCalendarEvent__CreatedUserId FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId)
    )
END
GO

IF OBJECT_ID(N'[SchoolAcad].[AcademicCalendarEventClass]', N'U') IS NULL
BEGIN
    -- SELECT * FROM SchoolAcad.AcademicCalendarEventClass
    CREATE TABLE [SchoolAcad].[AcademicCalendarEventClass]
    (
        EventClassId        INT             NOT NULL   IDENTITY(1,1),
        EventId             INT             NOT NULL,
        ClassId             INT             NOT NULL,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__AcademicCalendarEventClass__Id        PRIMARY KEY (EventClassId),
        CONSTRAINT  FK__AcademicCalendarEventClass__EventId   FOREIGN KEY (EventId) REFERENCES SchoolAcad.AcademicCalendarEvent(EventId),
        CONSTRAINT  FK__AcademicCalendarEventClass__ClassId   FOREIGN KEY (ClassId) REFERENCES SchoolAcad.ClassMaster(ClassId),
        CONSTRAINT  FK__AcademicCalendarEventClass__CreatedUserId FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId),
        CONSTRAINT  UK__AcademicCalendarEventClass            UNIQUE NONCLUSTERED (EventId, ClassId)
    )
END
GO

/*=========================================================================================================
                                       D. STUDENT
============================================================================================================*/
IF OBJECT_ID(N'[Academic].[ReligionMaster]', N'U') IS NULL
BEGIN
    -- SELECT * FROM Academic.ReligionMaster
    CREATE TABLE [Academic].[ReligionMaster]
    (
        ReligionId          TINYINT         NOT NULL   IDENTITY(1,1),
        ReligionName        NVARCHAR(50)    NOT NULL,
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__ReligionMaster__ReligionId     PRIMARY KEY (ReligionId),
        CONSTRAINT  UK__ReligionMaster__ReligionName   UNIQUE NONCLUSTERED (ReligionName),
        CONSTRAINT  FK__ReligionMaster__CreatedUserId  FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId)
    )
END
GO

IF OBJECT_ID(N'[Academic].[CommunityMaster]', N'U') IS NULL
BEGIN
    -- SELECT * FROM Academic.CommunityMaster
    CREATE TABLE [Academic].[CommunityMaster]
    (
        CommunityId         TINYINT         NOT NULL   IDENTITY(1,1),
        CommunityName       NVARCHAR(50)    NOT NULL,
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__CommunityMaster__CommunityId    PRIMARY KEY (CommunityId),
        CONSTRAINT  UK__CommunityMaster__CommunityName  UNIQUE NONCLUSTERED (CommunityName),
        CONSTRAINT  FK__CommunityMaster__CreatedUserId  FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId)
    )
END
GO

IF OBJECT_ID(N'[SchoolAcad].[AdmissionApplication]', N'U') IS NULL
BEGIN
    -- Student Application Form. Approved applications become a StudAdmnInfo row (MergeStudentAdmission).
    -- SELECT * FROM SchoolAcad.AdmissionApplication
    CREATE TABLE [SchoolAcad].[AdmissionApplication]
    (
        ApplicationId       INT             NOT NULL   IDENTITY(1,1),
        ApplicationNo       NVARCHAR(30)    NOT NULL,      -- APP2026-0001, generated
        ApplicationDate     DATE            NOT NULL   DEFAULT CAST(GETDATE() AS DATE),
        AcadYearId          TINYINT         NOT NULL,
        ApplyingClassId     INT             NOT NULL,
        FirstName           NVARCHAR(100)   NOT NULL,
        MiddleName          NVARCHAR(100)   NULL,
        LastName            NVARCHAR(100)   NULL,
        Dob                 DATE            NOT NULL,
        Gender              NVARCHAR(10)    NOT NULL,
        FatherName          NVARCHAR(100)   NULL,
        FatherMobileNo      VARCHAR(15)     NULL,
        MotherName          NVARCHAR(100)   NULL,
        MotherMobileNo      VARCHAR(15)     NULL,
        Email               NVARCHAR(150)   NULL,
        Address             NVARCHAR(500)   NULL,
        PreviousSchool      NVARCHAR(200)   NULL,
        ApplicationStatus   NVARCHAR(20)    NOT NULL   DEFAULT N'Pending',  -- Pending / Approved / Rejected
        StatusRemarks       NVARCHAR(1000)  NULL,
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__AdmissionApplication__Id            PRIMARY KEY (ApplicationId),
        CONSTRAINT  UK__AdmissionApplication__ApplicationNo UNIQUE NONCLUSTERED (ApplicationNo),
        CONSTRAINT  CK__AdmissionApplication__Gender        CHECK (Gender IN (N'Male', N'Female', N'Other')),
        CONSTRAINT  CK__AdmissionApplication__Status        CHECK (ApplicationStatus IN (N'Pending', N'Approved', N'Rejected')),
        CONSTRAINT  FK__AdmissionApplication__AcadYearId    FOREIGN KEY (AcadYearId)      REFERENCES SchoolAcad.AcademicYear(AcadYearId),
        CONSTRAINT  FK__AdmissionApplication__ClassId       FOREIGN KEY (ApplyingClassId) REFERENCES SchoolAcad.ClassMaster(ClassId),
        CONSTRAINT  FK__AdmissionApplication__CreatedUserId FOREIGN KEY (CreatedUserId)   REFERENCES HR.Users(UserId)
    )
END
GO

IF OBJECT_ID(N'[SchoolAcad].[StudAdmnInfo]', N'U') IS NULL
BEGIN
    -- Student record master. CommunicationAddress is added to your sample table so the application address is kept.
    -- SELECT * FROM SchoolAcad.StudAdmnInfo
    CREATE TABLE [SchoolAcad].[StudAdmnInfo]
    (
        StudentId           INT IDENTITY(1,1) NOT NULL,
        AdmissionNo         NVARCHAR(30)  NOT NULL,
        AdmissionDate       DATE          NOT NULL CONSTRAINT DF_StudAdmnInfo_AdmDate  DEFAULT CAST(GETDATE() AS DATE),
        AdmissionAcadYearId TINYINT       NOT NULL,
        AdmissionClassId    INT           NOT NULL,
        FirstName           NVARCHAR(100) NOT NULL,
        MiddleName          NVARCHAR(100) NULL,
        LastName            NVARCHAR(100) NULL,
        Dob                 DATE          NOT NULL,
        Gender              NVARCHAR(10)  NOT NULL,
        BloodGroup          NVARCHAR(5)   NULL,
        ReligionId          TINYINT       NULL,
        CommunityId         TINYINT       NULL,
        MotherTongue        NVARCHAR(50)  NULL,
        Nationality         NVARCHAR(50)  NOT NULL  CONSTRAINT DF_StudAdmnInfo_Nationality DEFAULT N'Indian',
        FatherName          NVARCHAR(100) NULL,
        FatherMobileNo      VARCHAR(15)   NULL,
        FatherEmail         NVARCHAR(150) NULL,
        FatherOccupation    NVARCHAR(100) NULL,
        MotherName          NVARCHAR(100) NULL,
        MotherMobileNo      VARCHAR(15)   NULL,
        MotherEmail         NVARCHAR(150) NULL,
        MotherOccupation    NVARCHAR(100) NULL,
        GuardianName        NVARCHAR(100) NULL,
        GuardianMobileNo    VARCHAR(15)   NULL,
        GuardianRelation    NVARCHAR(50)  NULL,
        MobileNo            VARCHAR(15)   NULL,
        Email               NVARCHAR(150) NULL,
        CommunicationAddress NVARCHAR(500) NULL,
        StudentAadhaarLast4 CHAR(4)       NULL,
        PhotoPath           NVARCHAR(500) NULL,
        PhotoFileName       NVARCHAR(255) NULL,
        PhotoContentType    NVARCHAR(50)  NULL,
        PhotoSizeBytes      INT           NULL,
        ApplicationId       INT           NULL,
        StudentStatus       NVARCHAR(20)  NOT NULL   CONSTRAINT DF_StudAdmnInfo_Status DEFAULT N'Active',
        IsActive            BIT           NOT NULL   CONSTRAINT DF_StudAdmnInfo_IsActive DEFAULT 1,
        CreatedUserId       SMALLINT      NOT NULL,
        CreatedDateTime     DATETIME2(0)  NOT NULL   CONSTRAINT DF_StudAdmnInfo_CreatedDateTime DEFAULT SYSDATETIME(),
        ModifiedUserId      SMALLINT      NULL,
        ModifiedDateTime    DATETIME2(0)  NULL,
        LoginId             BIGINT        NOT NULL,
        CONSTRAINT PK_StudAdmnInfo  PRIMARY KEY CLUSTERED (StudentId),
        CONSTRAINT UK_StudAdmnInfo_AdmissionNo  UNIQUE NONCLUSTERED (AdmissionNo),
        CONSTRAINT CK_StudAdmnInfo_Gender  CHECK (Gender IN (N'Male', N'Female', N'Other')),
        CONSTRAINT CK_StudAdmnInfo_Status  CHECK (StudentStatus IN(N'Active', N'TC', N'PassedOut', N'Discontinued')),
        CONSTRAINT CK_StudAdmnInfo_Aadhaar CHECK (StudentAadhaarLast4 IS NULL OR StudentAadhaarLast4 NOT LIKE '%[^0-9]%'),
        CONSTRAINT CK_StudAdmnInfo_PhotoSize CHECK (PhotoSizeBytes IS NULL OR PhotoSizeBytes BETWEEN 30720 AND 2097152),
        CONSTRAINT CK_StudAdmnInfo_PhotoMetadata
            CHECK
            (
                (PhotoPath IS NULL AND PhotoFileName IS NULL AND PhotoContentType IS NULL AND PhotoSizeBytes IS NULL)
                OR
                (PhotoPath IS NOT NULL AND PhotoFileName IS NOT NULL
                    AND PhotoContentType IN (N'image/jpeg', N'image/png') AND PhotoSizeBytes IS NOT NULL)
            ),
        CONSTRAINT FK_StudAdmnInfo_AcadYear     FOREIGN KEY (AdmissionAcadYearId) REFERENCES SchoolAcad.AcademicYear(AcadYearId),
        CONSTRAINT FK_StudAdmnInfo_Class        FOREIGN KEY (AdmissionClassId)    REFERENCES SchoolAcad.ClassMaster(ClassId),
        CONSTRAINT FK_StudAdmnInfo_Religion     FOREIGN KEY (ReligionId)          REFERENCES Academic.ReligionMaster(ReligionId),
        CONSTRAINT FK_StudAdmnInfo_Community    FOREIGN KEY (CommunityId)         REFERENCES Academic.CommunityMaster(CommunityId),
        CONSTRAINT FK_StudAdmnInfo_Application  FOREIGN KEY (ApplicationId)       REFERENCES SchoolAcad.AdmissionApplication(ApplicationId),
        CONSTRAINT FK_StudAdmnInfo_CreatedUser  FOREIGN KEY (CreatedUserId)       REFERENCES HR.Users(UserId),
        CONSTRAINT FK_StudAdmnInfo_ModifiedUser FOREIGN KEY (ModifiedUserId)      REFERENCES HR.Users(UserId)
    );
END
GO

IF OBJECT_ID(N'[SchoolAcad].[StudentClassEnrollment]', N'U') IS NULL
BEGIN
    -- Which class-section a student is in for each academic year (one row per student per year).
    -- SELECT * FROM SchoolAcad.StudentClassEnrollment
    CREATE TABLE [SchoolAcad].[StudentClassEnrollment]
    (
        StudentClassEnrollmentId INT        NOT NULL   IDENTITY(1,1),
        StudentId               INT         NOT NULL,
        AcadYearId              TINYINT     NOT NULL,
        ClassSectionAllotmentId INT         NOT NULL,
        RollNo                  SMALLINT    NULL,
        IsCurrent               BIT         NOT NULL   DEFAULT 1,
        CreatedUserId           SMALLINT    NOT NULL,
        CreatedDateTime         DATETIME    NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId          SMALLINT    NULL,
        ModifiedDateTime        DATETIME    NULL,
        LoginId                 BIGINT      NOT NULL,
        CONSTRAINT  PK__StudentClassEnrollment__Id            PRIMARY KEY (StudentClassEnrollmentId),
        CONSTRAINT  UK__StudentClassEnrollment__StudentYear   UNIQUE NONCLUSTERED (StudentId, AcadYearId),
        CONSTRAINT  FK__StudentClassEnrollment__StudentId     FOREIGN KEY (StudentId)               REFERENCES SchoolAcad.StudAdmnInfo(StudentId),
        CONSTRAINT  FK__StudentClassEnrollment__AcadYearId    FOREIGN KEY (AcadYearId)              REFERENCES SchoolAcad.AcademicYear(AcadYearId),
        CONSTRAINT  FK__StudentClassEnrollment__CSAId         FOREIGN KEY (ClassSectionAllotmentId) REFERENCES SchoolAcad.ClassSectionAllotment(ClassSectionAllotmentId),
        CONSTRAINT  FK__StudentClassEnrollment__CreatedUserId FOREIGN KEY (CreatedUserId)           REFERENCES HR.Users(UserId)
    )
END
GO

IF OBJECT_ID(N'[SchoolAcad].[StudentStatusHistory]', N'U') IS NULL
BEGIN
    -- Admission / Promotion / Demotion / Discontinued history.
    -- SELECT * FROM SchoolAcad.StudentStatusHistory
    CREATE TABLE [SchoolAcad].[StudentStatusHistory]
    (
        StudentStatusHistoryId  INT             NOT NULL   IDENTITY(1,1),
        StudentId               INT             NOT NULL,
        ChangeType              NVARCHAR(20)    NOT NULL,
        FromClassSectionAllotmentId INT         NULL,
        ToClassSectionAllotmentId   INT         NULL,
        ChangeDate              DATE            NOT NULL,
        Reason                  NVARCHAR(1000)  NULL,
        CreatedUserId           SMALLINT        NOT NULL,
        CreatedDateTime         DATETIME        NOT NULL   DEFAULT GETDATE(),
        LoginId                 BIGINT          NOT NULL,
        CONSTRAINT  PK__StudentStatusHistory__Id            PRIMARY KEY (StudentStatusHistoryId),
        CONSTRAINT  CK__StudentStatusHistory__ChangeType    CHECK (ChangeType IN (N'Admission', N'Promotion', N'Demotion', N'Discontinued', N'Rejoined')),
        CONSTRAINT  FK__StudentStatusHistory__StudentId     FOREIGN KEY (StudentId)                   REFERENCES SchoolAcad.StudAdmnInfo(StudentId),
        CONSTRAINT  FK__StudentStatusHistory__FromCSAId     FOREIGN KEY (FromClassSectionAllotmentId) REFERENCES SchoolAcad.ClassSectionAllotment(ClassSectionAllotmentId),
        CONSTRAINT  FK__StudentStatusHistory__ToCSAId       FOREIGN KEY (ToClassSectionAllotmentId)   REFERENCES SchoolAcad.ClassSectionAllotment(ClassSectionAllotmentId),
        CONSTRAINT  FK__StudentStatusHistory__CreatedUserId FOREIGN KEY (CreatedUserId)               REFERENCES HR.Users(UserId)
    )
END
GO

IF OBJECT_ID(N'[SchoolAcad].[StudentElectiveSubjectMapping]', N'U') IS NULL
BEGIN
    -- One row per Student per ElectiveGroup per Year. Changing the choice UPDATES this row.
    -- SELECT * FROM SchoolAcad.StudentElectiveSubjectMapping
    CREATE TABLE [SchoolAcad].[StudentElectiveSubjectMapping]
    (
        StudentElectiveMapId  INT            NOT NULL   IDENTITY(1,1),
        AcadYearId            TINYINT        NOT NULL,
        ClassId               INT            NOT NULL,
        StudentId             INT            NOT NULL,
        ElectiveGroupId       INT            NOT NULL,
        SubjectId             INT            NOT NULL,
        Remarks               NVARCHAR(1000) NULL,
        IsActive              BIT            NOT NULL   DEFAULT 1,
        CreatedUserId         SMALLINT       NOT NULL,
        CreatedDateTime       DATETIME       NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId        SMALLINT       NULL,
        ModifiedDateTime      DATETIME       NULL,
        LoginId               BIGINT         NOT NULL,
        CONSTRAINT  PK__StudentElectiveSubjectMapping__Id       PRIMARY KEY (StudentElectiveMapId),
        CONSTRAINT  FK__StudentElectiveMap__StudentId           FOREIGN KEY (StudentId)      REFERENCES SchoolAcad.StudAdmnInfo(StudentId),
        CONSTRAINT  FK__StudentElectiveMap__AcadYearId          FOREIGN KEY (AcadYearId)     REFERENCES SchoolAcad.AcademicYear(AcadYearId),
        CONSTRAINT  FK__StudentElectiveMap__ClassId             FOREIGN KEY (ClassId)        REFERENCES SchoolAcad.ClassMaster(ClassId),
        CONSTRAINT  FK__StudentElectiveMap__ElectiveGroupId     FOREIGN KEY (ElectiveGroupId) REFERENCES SchoolAcad.ElectiveGroupMaster(ElectiveGroupId),
        CONSTRAINT  FK__StudentElectiveMap__SubjectId           FOREIGN KEY (SubjectId)      REFERENCES SchoolAcad.SubjectMaster(SubjectId),
        CONSTRAINT  FK__StudentElectiveMap__GroupSubject        FOREIGN KEY (ElectiveGroupId, SubjectId) REFERENCES SchoolAcad.ElectiveGroupSubject(ElectiveGroupId, SubjectId),
        CONSTRAINT  FK__StudentElectiveMap__CreatedUserId       FOREIGN KEY (CreatedUserId)  REFERENCES HR.Users(UserId),
        CONSTRAINT  UK__StudentElectiveMap_OnePerGroup           UNIQUE NONCLUSTERED (AcadYearId, StudentId, ElectiveGroupId)
    )
END
GO

IF OBJECT_ID(N'[SchoolAcad].[StudentAttendance]', N'U') IS NULL
BEGIN
    -- Day-wise attendance (PeriodId NULL). P = Present, A = Absent, L = Leave, H = Half day.
    -- SELECT * FROM SchoolAcad.StudentAttendance
    CREATE TABLE [SchoolAcad].[StudentAttendance]
    (
        StudentAttendanceId     BIGINT          NOT NULL   IDENTITY(1,1),
        AttendanceDate          DATE            NOT NULL,
        ClassSectionAllotmentId INT             NOT NULL,
        StudentId               INT             NOT NULL,
        PeriodId                TINYINT         NULL,
        AttendanceStatus        CHAR(1)         NOT NULL,
        Remarks                 NVARCHAR(500)   NULL,
        CreatedUserId           SMALLINT        NOT NULL,
        CreatedDateTime         DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId          SMALLINT        NULL,
        ModifiedDateTime        DATETIME        NULL,
        LoginId                 BIGINT          NOT NULL,
        CONSTRAINT  PK__StudentAttendance__Id            PRIMARY KEY (StudentAttendanceId),
        CONSTRAINT  CK__StudentAttendance__Status        CHECK (AttendanceStatus IN ('P', 'A', 'L', 'H')),
        CONSTRAINT  FK__StudentAttendance__CSAId         FOREIGN KEY (ClassSectionAllotmentId) REFERENCES SchoolAcad.ClassSectionAllotment(ClassSectionAllotmentId),
        CONSTRAINT  FK__StudentAttendance__StudentId     FOREIGN KEY (StudentId)               REFERENCES SchoolAcad.StudAdmnInfo(StudentId),
        CONSTRAINT  FK__StudentAttendance__PeriodId      FOREIGN KEY (PeriodId)                REFERENCES SchoolAcad.PeriodMaster(PeriodId),
        CONSTRAINT  FK__StudentAttendance__CreatedUserId FOREIGN KEY (CreatedUserId)           REFERENCES HR.Users(UserId)
    )
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX__StudentAttendance__DayWise' AND object_id = OBJECT_ID(N'SchoolAcad.StudentAttendance'))
    CREATE UNIQUE NONCLUSTERED INDEX UX__StudentAttendance__DayWise
        ON SchoolAcad.StudentAttendance (StudentId, AttendanceDate) WHERE PeriodId IS NULL;
GO

/*=========================================================================================================
                                       E. TEACHING  (Lesson Plan, Study Material, Homework)
============================================================================================================*/
IF OBJECT_ID(N'[SchoolAcad].[LessonPlan]', N'U') IS NULL
BEGIN
    -- SELECT * FROM SchoolAcad.LessonPlan
    CREATE TABLE [SchoolAcad].[LessonPlan]
    (
        LessonPlanId        INT             NOT NULL   IDENTITY(1,1),
        AcadYearId          TINYINT         NOT NULL,
        ClassId             INT             NOT NULL,
        SubjectId           INT             NOT NULL,
        TeacherStaffId      INT             NOT NULL,
        UnitName            NVARCHAR(100)   NULL,
        TopicTitle          NVARCHAR(200)   NOT NULL,
        Objectives          NVARCHAR(2000)  NULL,
        TeachingMethod      NVARCHAR(1000)  NULL,
        ResourcesRequired   NVARCHAR(1000)  NULL,
        AssessmentPlan      NVARCHAR(1000)  NULL,
        PlannedStartDate    DATE            NOT NULL,
        PlannedEndDate      DATE            NOT NULL,
        PeriodsRequired     TINYINT         NULL,
        PlanStatus          NVARCHAR(20)    NOT NULL   DEFAULT 'Draft',  -- Draft/Submitted/Approved/Rejected/Completed
        ApprovedUserId      SMALLINT        NULL,
        ApprovedDateTime    DATETIME        NULL,
        ActualCompletionDate DATE           NULL,
        Remarks             NVARCHAR(1000)  NULL,
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__LessonPlan__LessonPlanId      PRIMARY KEY (LessonPlanId),
        CONSTRAINT  CK__LessonPlan__Dates             CHECK (PlannedEndDate >= PlannedStartDate),
        CONSTRAINT  CK__LessonPlan__PlanStatus        CHECK (PlanStatus IN ('Draft','Submitted','Approved','Rejected','Completed')),
        CONSTRAINT  FK__LessonPlan__AcadYearId        FOREIGN KEY (AcadYearId)     REFERENCES SchoolAcad.AcademicYear(AcadYearId),
        CONSTRAINT  FK__LessonPlan__ClassId           FOREIGN KEY (ClassId)        REFERENCES SchoolAcad.ClassMaster(ClassId),
        CONSTRAINT  FK__LessonPlan__SubjectId         FOREIGN KEY (SubjectId)      REFERENCES SchoolAcad.SubjectMaster(SubjectId),
        CONSTRAINT  FK__LessonPlan__TeacherStaffId    FOREIGN KEY (TeacherStaffId) REFERENCES Staff.BasicInfo(StaffId),
        CONSTRAINT  FK__LessonPlan__ApprovedUserId    FOREIGN KEY (ApprovedUserId) REFERENCES HR.Users(UserId),
        CONSTRAINT  FK__LessonPlan__CreatedUserId     FOREIGN KEY (CreatedUserId)  REFERENCES HR.Users(UserId)
    )
END
GO

IF OBJECT_ID(N'[SchoolAcad].[StudyMaterial]', N'U') IS NULL
BEGIN
    -- store the file PATH / URL, never the file bytes
    -- SELECT * FROM SchoolAcad.StudyMaterial
    CREATE TABLE [SchoolAcad].[StudyMaterial]
    (
        StudyMaterialId     INT             NOT NULL   IDENTITY(1,1),
        AcadYearId          TINYINT         NOT NULL,
        ClassId             INT             NOT NULL,
        SubjectId           INT             NOT NULL,
        LessonPlanId        INT             NULL,
        Title               NVARCHAR(200)   NOT NULL,
        Description         NVARCHAR(1000)  NULL,
        MaterialType        NVARCHAR(20)    NOT NULL,      -- Document/Presentation/Video/Link/Image/Other
        FilePath            NVARCHAR(500)   NULL,
        ExternalUrl         NVARCHAR(1000)  NULL,
        FileSizeKB          INT             NULL,
        PublishDate         DATE            NOT NULL   DEFAULT CAST(GETDATE() AS DATE),
        ExpiryDate          DATE            NULL,
        IsPublished         BIT             NOT NULL   DEFAULT 0,
        IsActive            BIT             NOT NULL   DEFAULT 1,
        UploadedUserId      SMALLINT        NOT NULL,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__StudyMaterial__Id              PRIMARY KEY (StudyMaterialId),
        CONSTRAINT  CK__StudyMaterial__Type            CHECK (MaterialType IN ('Document','Presentation','Video','Link','Image','Other')),
        CONSTRAINT  CK__StudyMaterial__Source          CHECK (FilePath IS NOT NULL OR ExternalUrl IS NOT NULL),
        CONSTRAINT  CK__StudyMaterial__Expiry          CHECK (ExpiryDate IS NULL OR ExpiryDate >= PublishDate),
        CONSTRAINT  FK__StudyMaterial__AcadYearId      FOREIGN KEY (AcadYearId)     REFERENCES SchoolAcad.AcademicYear(AcadYearId),
        CONSTRAINT  FK__StudyMaterial__ClassId         FOREIGN KEY (ClassId)        REFERENCES SchoolAcad.ClassMaster(ClassId),
        CONSTRAINT  FK__StudyMaterial__SubjectId       FOREIGN KEY (SubjectId)      REFERENCES SchoolAcad.SubjectMaster(SubjectId),
        CONSTRAINT  FK__StudyMaterial__LessonPlanId    FOREIGN KEY (LessonPlanId)   REFERENCES SchoolAcad.LessonPlan(LessonPlanId),
        CONSTRAINT  FK__StudyMaterial__UploadedUserId  FOREIGN KEY (UploadedUserId) REFERENCES HR.Users(UserId),
        CONSTRAINT  FK__StudyMaterial__CreatedUserId   FOREIGN KEY (CreatedUserId)  REFERENCES HR.Users(UserId)
    )
END
GO

IF OBJECT_ID(N'[SchoolAcad].[Homework]', N'U') IS NULL
BEGIN
    -- SELECT * FROM SchoolAcad.Homework
    CREATE TABLE [SchoolAcad].[Homework]
    (
        HomeworkId              INT             NOT NULL   IDENTITY(1,1),
        ClassSectionAllotmentId INT             NOT NULL,
        SubjectId               INT             NOT NULL,
        StaffId                 INT             NOT NULL,
        LessonPlanId            INT             NULL,
        Title                   NVARCHAR(200)   NOT NULL,
        Description             NVARCHAR(2000)  NULL,
        AssignedDate            DATE            NOT NULL   DEFAULT CAST(GETDATE() AS DATE),
        DueDate                 DATE            NOT NULL,
        MaxMarks                DECIMAL(6,2)    NULL,
        AttachmentPath          NVARCHAR(500)   NULL,
        IsPublished             BIT             NOT NULL   DEFAULT 0,
        IsActive                BIT             NOT NULL   DEFAULT 1,
        CreatedUserId           SMALLINT        NOT NULL,
        CreatedDateTime         DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId          SMALLINT        NULL,
        ModifiedDateTime        DATETIME        NULL,
        LoginId                 BIGINT          NOT NULL,
        CONSTRAINT  PK__Homework__HomeworkId       PRIMARY KEY (HomeworkId),
        CONSTRAINT  CK__Homework__Dates            CHECK (DueDate >= AssignedDate),
        CONSTRAINT  FK__Homework__CSAId            FOREIGN KEY (ClassSectionAllotmentId) REFERENCES SchoolAcad.ClassSectionAllotment(ClassSectionAllotmentId),
        CONSTRAINT  FK__Homework__SubjectId        FOREIGN KEY (SubjectId)     REFERENCES SchoolAcad.SubjectMaster(SubjectId),
        CONSTRAINT  FK__Homework__StaffId          FOREIGN KEY (StaffId)       REFERENCES Staff.BasicInfo(StaffId),
        CONSTRAINT  FK__Homework__LessonPlanId     FOREIGN KEY (LessonPlanId)  REFERENCES SchoolAcad.LessonPlan(LessonPlanId),
        CONSTRAINT  FK__Homework__CreatedUserId    FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId),
        CONSTRAINT  FK__Homework__TeacherAllotment FOREIGN KEY (ClassSectionAllotmentId, SubjectId, StaffId)
                    REFERENCES SchoolAcad.TeacherSubjectAllotment(ClassSectionAllotmentId, SubjectId, StaffId)
    )
END
GO

IF OBJECT_ID(N'[SchoolAcad].[HomeworkSubmission]', N'U') IS NULL
BEGIN
    -- SELECT * FROM SchoolAcad.HomeworkSubmission
    CREATE TABLE [SchoolAcad].[HomeworkSubmission]
    (
        HomeworkSubmissionId INT            NOT NULL   IDENTITY(1,1),
        HomeworkId          INT             NOT NULL,
        StudentId           INT             NOT NULL,
        SubmissionStatus    NVARCHAR(20)    NOT NULL   DEFAULT 'Pending',  -- Pending/Submitted/Late/Checked/NotSubmitted
        SubmittedDateTime   DATETIME        NULL,
        SubmissionFilePath  NVARCHAR(500)   NULL,
        StudentRemarks      NVARCHAR(1000)  NULL,
        MarksObtained       DECIMAL(6,2)    NULL,
        TeacherRemarks      NVARCHAR(1000)  NULL,
        CheckedUserId       SMALLINT        NULL,
        CheckedDateTime     DATETIME        NULL,
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__HomeworkSubmission__Id           PRIMARY KEY (HomeworkSubmissionId),
        CONSTRAINT  CK__HomeworkSubmission__Status       CHECK (SubmissionStatus IN ('Pending','Submitted','Late','Checked','NotSubmitted')),
        CONSTRAINT  CK__HomeworkSubmission__Marks        CHECK (MarksObtained IS NULL OR MarksObtained >= 0),
        CONSTRAINT  FK__HomeworkSubmission__HomeworkId   FOREIGN KEY (HomeworkId)    REFERENCES SchoolAcad.Homework(HomeworkId),
        CONSTRAINT  FK__HomeworkSubmission__StudentId    FOREIGN KEY (StudentId)     REFERENCES SchoolAcad.StudAdmnInfo(StudentId),
        CONSTRAINT  FK__HomeworkSubmission__CheckedUserId FOREIGN KEY (CheckedUserId) REFERENCES HR.Users(UserId),
        CONSTRAINT  FK__HomeworkSubmission__CreatedUserId FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId),
        CONSTRAINT  UK__HomeworkSubmission               UNIQUE NONCLUSTERED (HomeworkId, StudentId)
    )
END
GO

/*=========================================================================================================
                                       F. LINKS ADDED AFTER BOTH TABLES EXIST
============================================================================================================*/
IF OBJECT_ID(N'HR.FK__Users__StaffId', N'F') IS NULL
    ALTER TABLE HR.Users ADD CONSTRAINT FK__Users__StaffId   FOREIGN KEY (StaffId)   REFERENCES Staff.BasicInfo(StaffId);
GO
IF OBJECT_ID(N'HR.FK__Users__StudentId', N'F') IS NULL
    ALTER TABLE HR.Users ADD CONSTRAINT FK__Users__StudentId FOREIGN KEY (StudentId) REFERENCES SchoolAcad.StudAdmnInfo(StudentId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX__Users__StaffId' AND object_id = OBJECT_ID(N'HR.Users'))
    CREATE UNIQUE NONCLUSTERED INDEX UX__Users__StaffId   ON HR.Users (StaffId)   WHERE StaffId IS NOT NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX__Users__StudentId' AND object_id = OBJECT_ID(N'HR.Users'))
    CREATE UNIQUE NONCLUSTERED INDEX UX__Users__StudentId ON HR.Users (StudentId) WHERE StudentId IS NOT NULL;
GO

/*=========================================================================================================
                                       G. COLUMNS ADDED LATER (existing schools get them on the next start)
============================================================================================================*/
IF COL_LENGTH(N'SchoolAcad.LessonPlan', N'ReviewRemarks') IS NULL
    ALTER TABLE SchoolAcad.LessonPlan ADD ReviewRemarks NVARCHAR(1000) NULL;   -- approver's comments
GO
IF COL_LENGTH(N'SchoolAcad.LessonPlan', N'SubmittedDateTime') IS NULL
    ALTER TABLE SchoolAcad.LessonPlan ADD SubmittedDateTime DATETIME NULL;
GO

/*=========================================================================================================
                                       H. ASSESSMENT  (Grade, Test, Test / Re-Test Schedule, Marks)
============================================================================================================*/
IF OBJECT_ID(N'[SchoolAcad].[GradeMaster]', N'U') IS NULL
BEGIN
    -- Percentage bands: A1 = 91-100 ... The grade card looks marks up here.
    -- SELECT * FROM SchoolAcad.GradeMaster
    CREATE TABLE [SchoolAcad].[GradeMaster]
    (
        GradeId             TINYINT         NOT NULL   IDENTITY(1,1),
        GradeName           NVARCHAR(10)    NOT NULL,
        MinPercentage       DECIMAL(5,2)    NOT NULL,
        MaxPercentage       DECIMAL(5,2)    NOT NULL,
        GradePoint          DECIMAL(4,2)    NULL,
        Description         NVARCHAR(100)   NULL,          -- Outstanding / Excellent / Needs improvement
        IsPass              BIT             NOT NULL   DEFAULT 1,
        DisplayOrder        INT             NOT NULL   DEFAULT 1,
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__GradeMaster__GradeId        PRIMARY KEY (GradeId),
        CONSTRAINT  UK__GradeMaster__GradeName      UNIQUE NONCLUSTERED (GradeName),
        CONSTRAINT  CK__GradeMaster__Range          CHECK (MinPercentage >= 0 AND MaxPercentage <= 100 AND MaxPercentage >= MinPercentage),
        CONSTRAINT  FK__GradeMaster__CreatedUserId  FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId)
    )
END
GO

IF OBJECT_ID(N'[SchoolAcad].[TestMaster]', N'U') IS NULL
BEGIN
    -- Test Creation: Unit Test 1, Quarterly Exam ... for one academic year.
    -- SELECT * FROM SchoolAcad.TestMaster
    CREATE TABLE [SchoolAcad].[TestMaster]
    (
        TestId              INT             NOT NULL   IDENTITY(1,1),
        AcadYearId          TINYINT         NOT NULL,
        TestName            NVARCHAR(100)   NOT NULL,
        TestType            NVARCHAR(30)    NOT NULL,      -- Unit Test / Monthly Test / Mid Term / Term Exam / Annual Exam / Other
        MaxMarks            DECIMAL(6,2)    NOT NULL,      -- default for its schedules
        PassMarks           DECIMAL(6,2)    NOT NULL,
        Weightage           DECIMAL(5,2)    NULL,          -- % towards the final result
        StartDate           DATE            NULL,
        EndDate             DATE            NULL,
        Description         NVARCHAR(1000)  NULL,
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__TestMaster__TestId          PRIMARY KEY (TestId),
        CONSTRAINT  UK__TestMaster__YearName        UNIQUE NONCLUSTERED (AcadYearId, TestName),
        CONSTRAINT  CK__TestMaster__TestType        CHECK (TestType IN (N'Unit Test', N'Monthly Test', N'Mid Term', N'Term Exam', N'Annual Exam', N'Other')),
        CONSTRAINT  CK__TestMaster__Marks           CHECK (MaxMarks > 0 AND PassMarks >= 0 AND PassMarks <= MaxMarks),
        CONSTRAINT  CK__TestMaster__Dates           CHECK (EndDate IS NULL OR StartDate IS NULL OR EndDate >= StartDate),
        CONSTRAINT  FK__TestMaster__AcadYearId      FOREIGN KEY (AcadYearId)    REFERENCES SchoolAcad.AcademicYear(AcadYearId),
        CONSTRAINT  FK__TestMaster__CreatedUserId   FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId)
    )
END
GO

IF OBJECT_ID(N'[SchoolAcad].[TestSchedule]', N'U') IS NULL
BEGIN
    -- One test paper: test + class-section + subject on a date. IsRetest = 1 rows are Re-Tests of
    -- ParentTestScheduleId (only the students who failed / were absent sit them).
    -- MarkStatus: Open (teacher enters marks) -> Submitted -> Verified (locked); Return sends it back to Open.
    -- SELECT * FROM SchoolAcad.TestSchedule
    CREATE TABLE [SchoolAcad].[TestSchedule]
    (
        TestScheduleId          INT             NOT NULL   IDENTITY(1,1),
        TestId                  INT             NOT NULL,
        ClassSectionAllotmentId INT             NOT NULL,
        SubjectId               INT             NOT NULL,
        TestDate                DATE            NOT NULL,
        StartTime               TIME(0)         NOT NULL,
        EndTime                 TIME(0)         NOT NULL,
        RoomId                  INT             NULL,
        InvigilatorStaffId      INT             NULL,
        MaxMarks                DECIMAL(6,2)    NOT NULL,
        PassMarks               DECIMAL(6,2)    NOT NULL,
        Syllabus                NVARCHAR(1000)  NULL,
        IsRetest                BIT             NOT NULL   DEFAULT 0,
        ParentTestScheduleId    INT             NULL,
        MarkStatus              NVARCHAR(20)    NOT NULL   DEFAULT N'Open',
        SubmittedUserId         SMALLINT        NULL,
        SubmittedDateTime       DATETIME        NULL,
        VerifiedUserId          SMALLINT        NULL,
        VerifiedDateTime        DATETIME        NULL,
        VerifyRemarks           NVARCHAR(500)   NULL,
        IsActive                BIT             NOT NULL   DEFAULT 1,
        CreatedUserId           SMALLINT        NOT NULL,
        CreatedDateTime         DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId          SMALLINT        NULL,
        ModifiedDateTime        DATETIME        NULL,
        LoginId                 BIGINT          NOT NULL,
        CONSTRAINT  PK__TestSchedule__Id               PRIMARY KEY (TestScheduleId),
        CONSTRAINT  CK__TestSchedule__Times            CHECK (EndTime > StartTime),
        CONSTRAINT  CK__TestSchedule__Marks            CHECK (MaxMarks > 0 AND PassMarks >= 0 AND PassMarks <= MaxMarks),
        CONSTRAINT  CK__TestSchedule__MarkStatus       CHECK (MarkStatus IN (N'Open', N'Submitted', N'Verified')),
        CONSTRAINT  CK__TestSchedule__Retest           CHECK ((IsRetest = 0 AND ParentTestScheduleId IS NULL) OR (IsRetest = 1 AND ParentTestScheduleId IS NOT NULL)),
        CONSTRAINT  FK__TestSchedule__TestId           FOREIGN KEY (TestId)                  REFERENCES SchoolAcad.TestMaster(TestId),
        CONSTRAINT  FK__TestSchedule__CSAId            FOREIGN KEY (ClassSectionAllotmentId) REFERENCES SchoolAcad.ClassSectionAllotment(ClassSectionAllotmentId),
        CONSTRAINT  FK__TestSchedule__SubjectId        FOREIGN KEY (SubjectId)               REFERENCES SchoolAcad.SubjectMaster(SubjectId),
        CONSTRAINT  FK__TestSchedule__RoomId           FOREIGN KEY (RoomId)                  REFERENCES SchoolAcad.RoomMaster(RoomId),
        CONSTRAINT  FK__TestSchedule__InvigilatorId    FOREIGN KEY (InvigilatorStaffId)      REFERENCES Staff.BasicInfo(StaffId),
        CONSTRAINT  FK__TestSchedule__ParentId         FOREIGN KEY (ParentTestScheduleId)    REFERENCES SchoolAcad.TestSchedule(TestScheduleId),
        CONSTRAINT  FK__TestSchedule__SubmittedUserId  FOREIGN KEY (SubmittedUserId)         REFERENCES HR.Users(UserId),
        CONSTRAINT  FK__TestSchedule__VerifiedUserId   FOREIGN KEY (VerifiedUserId)          REFERENCES HR.Users(UserId),
        CONSTRAINT  FK__TestSchedule__CreatedUserId    FOREIGN KEY (CreatedUserId)           REFERENCES HR.Users(UserId)
    )
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX__TestSchedule__Paper' AND object_id = OBJECT_ID(N'SchoolAcad.TestSchedule'))
    CREATE UNIQUE NONCLUSTERED INDEX UX__TestSchedule__Paper
        ON SchoolAcad.TestSchedule (TestId, ClassSectionAllotmentId, SubjectId) WHERE IsRetest = 0 AND IsActive = 1;
GO

IF OBJECT_ID(N'[SchoolAcad].[StudentMark]', N'U') IS NULL
BEGIN
    -- One mark per student per test paper. IsAbsent = 1 keeps MarksObtained NULL.
    -- SELECT * FROM SchoolAcad.StudentMark
    CREATE TABLE [SchoolAcad].[StudentMark]
    (
        StudentMarkId       BIGINT          NOT NULL   IDENTITY(1,1),
        TestScheduleId      INT             NOT NULL,
        StudentId           INT             NOT NULL,
        MarksObtained       DECIMAL(6,2)    NULL,
        IsAbsent            BIT             NOT NULL   DEFAULT 0,
        Remarks             NVARCHAR(500)   NULL,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__StudentMark__Id                PRIMARY KEY (StudentMarkId),
        CONSTRAINT  UK__StudentMark                    UNIQUE NONCLUSTERED (TestScheduleId, StudentId),
        CONSTRAINT  CK__StudentMark__Marks             CHECK (MarksObtained IS NULL OR MarksObtained >= 0),
        CONSTRAINT  CK__StudentMark__Absent            CHECK (IsAbsent = 0 OR MarksObtained IS NULL),
        CONSTRAINT  FK__StudentMark__TestScheduleId    FOREIGN KEY (TestScheduleId) REFERENCES SchoolAcad.TestSchedule(TestScheduleId),
        CONSTRAINT  FK__StudentMark__StudentId         FOREIGN KEY (StudentId)      REFERENCES SchoolAcad.StudAdmnInfo(StudentId),
        CONSTRAINT  FK__StudentMark__CreatedUserId     FOREIGN KEY (CreatedUserId)  REFERENCES HR.Users(UserId)
    )
END
GO

/*=========================================================================================================
                                       I. ASSIGNMENT / CIRCULAR / ANNOUNCEMENT
============================================================================================================*/
IF OBJECT_ID(N'[SchoolAcad].[Assignment]', N'U') IS NULL
BEGIN
    -- Longer pieces of work (projects, presentations) given by a teacher to a class-section for a subject.
    -- SELECT * FROM SchoolAcad.Assignment
    CREATE TABLE [SchoolAcad].[Assignment]
    (
        AssignmentId            INT             NOT NULL   IDENTITY(1,1),
        ClassSectionAllotmentId INT             NOT NULL,
        SubjectId               INT             NOT NULL,
        StaffId                 INT             NOT NULL,
        Title                   NVARCHAR(200)   NOT NULL,
        AssignmentType          NVARCHAR(30)    NOT NULL   DEFAULT N'Individual',  -- Individual / Group / Project / Presentation / Other
        Description             NVARCHAR(2000)  NULL,
        AssignedDate            DATE            NOT NULL   DEFAULT CAST(GETDATE() AS DATE),
        DueDate                 DATE            NOT NULL,
        MaxMarks                DECIMAL(6,2)    NULL,
        AttachmentPath          NVARCHAR(500)   NULL,
        IsPublished             BIT             NOT NULL   DEFAULT 0,
        IsActive                BIT             NOT NULL   DEFAULT 1,
        CreatedUserId           SMALLINT        NOT NULL,
        CreatedDateTime         DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId          SMALLINT        NULL,
        ModifiedDateTime        DATETIME        NULL,
        LoginId                 BIGINT          NOT NULL,
        CONSTRAINT  PK__Assignment__AssignmentId     PRIMARY KEY (AssignmentId),
        CONSTRAINT  CK__Assignment__Dates            CHECK (DueDate >= AssignedDate),
        CONSTRAINT  CK__Assignment__Type             CHECK (AssignmentType IN (N'Individual', N'Group', N'Project', N'Presentation', N'Other')),
        CONSTRAINT  FK__Assignment__CreatedUserId    FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId),
        CONSTRAINT  FK__Assignment__TeacherAllotment FOREIGN KEY (ClassSectionAllotmentId, SubjectId, StaffId)
                    REFERENCES SchoolAcad.TeacherSubjectAllotment(ClassSectionAllotmentId, SubjectId, StaffId)
    )
END
GO

IF OBJECT_ID(N'[SchoolAcad].[Circular]', N'U') IS NULL
BEGIN
    -- Formal notices with a number (CIR2026-0001). ClassId limits a Students / Parents circular to one class.
    -- SELECT * FROM SchoolAcad.Circular
    CREATE TABLE [SchoolAcad].[Circular]
    (
        CircularId          INT             NOT NULL   IDENTITY(1,1),
        CircularNo          NVARCHAR(30)    NOT NULL,
        CircularDate        DATE            NOT NULL   DEFAULT CAST(GETDATE() AS DATE),
        Subject             NVARCHAR(200)   NOT NULL,
        Content             NVARCHAR(4000)  NOT NULL,
        Audience            NVARCHAR(20)    NOT NULL   DEFAULT N'All',   -- All / Staff / Students / Parents
        ClassId             INT             NULL,
        AttachmentPath      NVARCHAR(500)   NULL,
        IsPublished         BIT             NOT NULL   DEFAULT 0,
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL,
        CONSTRAINT  PK__Circular__CircularId       PRIMARY KEY (CircularId),
        CONSTRAINT  UK__Circular__CircularNo       UNIQUE NONCLUSTERED (CircularNo),
        CONSTRAINT  CK__Circular__Audience         CHECK (Audience IN (N'All', N'Staff', N'Students', N'Parents')),
        CONSTRAINT  FK__Circular__ClassId          FOREIGN KEY (ClassId)       REFERENCES SchoolAcad.ClassMaster(ClassId),
        CONSTRAINT  FK__Circular__CreatedUserId    FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId)
    )
END
GO

IF OBJECT_ID(N'[SchoolAcad].[Announcement]', N'U') IS NULL
BEGIN
    -- Short notices shown between StartDate and EndDate. ClassSectionAllotmentId limits it to one class-section.
    -- SELECT * FROM SchoolAcad.Announcement
    CREATE TABLE [SchoolAcad].[Announcement]
    (
        AnnouncementId          INT             NOT NULL   IDENTITY(1,1),
        Title                   NVARCHAR(200)   NOT NULL,
        Message                 NVARCHAR(2000)  NOT NULL,
        Audience                NVARCHAR(20)    NOT NULL   DEFAULT N'All',   -- All / Staff / Students
        ClassSectionAllotmentId INT             NULL,
        Priority                NVARCHAR(10)    NOT NULL   DEFAULT N'Normal', -- Normal / High / Urgent
        StartDate               DATE            NOT NULL,
        EndDate                 DATE            NOT NULL,
        IsPublished             BIT             NOT NULL   DEFAULT 0,
        IsActive                BIT             NOT NULL   DEFAULT 1,
        CreatedUserId           SMALLINT        NOT NULL,
        CreatedDateTime         DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId          SMALLINT        NULL,
        ModifiedDateTime        DATETIME        NULL,
        LoginId                 BIGINT          NOT NULL,
        CONSTRAINT  PK__Announcement__Id            PRIMARY KEY (AnnouncementId),
        CONSTRAINT  CK__Announcement__Dates         CHECK (EndDate >= StartDate),
        CONSTRAINT  CK__Announcement__Audience      CHECK (Audience IN (N'All', N'Staff', N'Students')),
        CONSTRAINT  CK__Announcement__Priority      CHECK (Priority IN (N'Normal', N'High', N'Urgent')),
        CONSTRAINT  FK__Announcement__CSAId         FOREIGN KEY (ClassSectionAllotmentId) REFERENCES SchoolAcad.ClassSectionAllotment(ClassSectionAllotmentId),
        CONSTRAINT  FK__Announcement__CreatedUserId FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId)
    )
END
GO

/*=========================================================================================================
                                       J. FN / AN SESSION ATTENDANCE
  Each day-wise row keeps a Forenoon and an Afternoon mark (P / A / L). AttendanceStatus stays as the day
  summary: P = both present, H = one session present (0.5 day), A / L = neither present.
============================================================================================================*/
IF COL_LENGTH(N'SchoolAcad.StudentAttendance', N'ForenoonStatus') IS NULL
    ALTER TABLE SchoolAcad.StudentAttendance ADD ForenoonStatus CHAR(1) NULL;
GO
IF COL_LENGTH(N'SchoolAcad.StudentAttendance', N'AfternoonStatus') IS NULL
    ALTER TABLE SchoolAcad.StudentAttendance ADD AfternoonStatus CHAR(1) NULL;
GO
IF OBJECT_ID(N'SchoolAcad.CK__StudentAttendance__Sessions', N'C') IS NULL
    ALTER TABLE SchoolAcad.StudentAttendance ADD CONSTRAINT CK__StudentAttendance__Sessions
        CHECK ((ForenoonStatus IS NULL OR ForenoonStatus IN ('P', 'A', 'L')) AND (AfternoonStatus IS NULL OR AfternoonStatus IN ('P', 'A', 'L')));
GO
-- rows saved before sessions existed: Half day = present in the forenoon, absent in the afternoon
UPDATE SchoolAcad.StudentAttendance
SET ForenoonStatus  = CASE AttendanceStatus WHEN 'H' THEN 'P' ELSE AttendanceStatus END,
    AfternoonStatus = CASE AttendanceStatus WHEN 'H' THEN 'A' ELSE AttendanceStatus END
WHERE PeriodId IS NULL AND (ForenoonStatus IS NULL OR AfternoonStatus IS NULL);
GO

/*=========================================================================================================
                                       K. ON DUTY SESSIONS
  O = On Duty: the student is away for the school (another school's function, a competition, an exhibition).
  It counts as present: half a day per session, like P. The day summary (AttendanceStatus) treats it as P.
============================================================================================================*/
IF EXISTS (SELECT 1 FROM sys.check_constraints
           WHERE name = N'CK__StudentAttendance__Sessions' AND parent_object_id = OBJECT_ID(N'SchoolAcad.StudentAttendance')
             AND definition NOT LIKE N'%''O''%')
    ALTER TABLE SchoolAcad.StudentAttendance DROP CONSTRAINT CK__StudentAttendance__Sessions;
GO
IF OBJECT_ID(N'SchoolAcad.CK__StudentAttendance__Sessions', N'C') IS NULL
    ALTER TABLE SchoolAcad.StudentAttendance ADD CONSTRAINT CK__StudentAttendance__Sessions
        CHECK ((ForenoonStatus IS NULL OR ForenoonStatus IN ('P', 'A', 'L', 'O')) AND (AfternoonStatus IS NULL OR AfternoonStatus IN ('P', 'A', 'L', 'O')));
GO

/*=========================================================================================================
                                       L. SCHOOL PROFILE  (one row: address, contacts, logo for reports)
  The school name and code stay in the central database. LogoData is a data URL (image/png | jpeg | webp | svg).
============================================================================================================*/
IF OBJECT_ID(N'[SchoolAcad].[SchoolProfile]', N'U') IS NULL
BEGIN
    -- SELECT * FROM SchoolAcad.SchoolProfile
    CREATE TABLE [SchoolAcad].[SchoolProfile]
    (
        SchoolProfileId     TINYINT         NOT NULL   DEFAULT 1,
        Address             NVARCHAR(500)   NULL,
        Phone               NVARCHAR(50)    NULL,
        Email               NVARCHAR(150)   NULL,
        Website             NVARCHAR(150)   NULL,
        Affiliation         NVARCHAR(200)   NULL,       -- board / affiliation no, e.g. "Affiliated to CBSE, No. 1930123"
        Motto               NVARCHAR(200)   NULL,
        PrincipalName       NVARCHAR(100)   NULL,
        LogoData            NVARCHAR(MAX)   NULL,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL   DEFAULT 0,

        CONSTRAINT  PK__SchoolProfile__Id            PRIMARY KEY (SchoolProfileId),
        CONSTRAINT  CK__SchoolProfile__OneRow        CHECK (SchoolProfileId = 1),
        CONSTRAINT  CK__SchoolProfile__Logo          CHECK (LogoData IS NULL OR LogoData LIKE N'data:image/%'),
        CONSTRAINT  FK__SchoolProfile__CreatedUserId FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId)
    )
END
GO

/*=========================================================================================================
                                       M. STAFF PHOTO  (same rules as the student photo)
  The file is stored by the API under Storage:UploadRoot/<SchoolCode>/staff/; PhotoPath is that relative path.
============================================================================================================*/
IF COL_LENGTH(N'Staff.BasicInfo', N'PhotoPath') IS NULL
    ALTER TABLE Staff.BasicInfo ADD PhotoPath NVARCHAR(500) NULL, PhotoFileName NVARCHAR(255) NULL,
                                    PhotoContentType NVARCHAR(50) NULL, PhotoSizeBytes INT NULL;
GO
IF OBJECT_ID(N'Staff.CK__BasicInfo__PhotoMetadata', N'C') IS NULL
    ALTER TABLE Staff.BasicInfo ADD CONSTRAINT CK__BasicInfo__PhotoMetadata CHECK
    (
        (PhotoPath IS NULL AND PhotoFileName IS NULL AND PhotoContentType IS NULL AND PhotoSizeBytes IS NULL)
        OR (PhotoPath IS NOT NULL AND PhotoFileName IS NOT NULL AND PhotoContentType IN (N'image/jpeg', N'image/png')
            AND PhotoSizeBytes BETWEEN 30720 AND 2097152)
    );
GO

/*=========================================================================================================
                                       N. TRANSFER CERTIFICATE
  One certificate per student (a cancelled one can be re-issued). TcNo: TC/<year>/0001, numbered per academic year.
  A student who leaves in the middle of the year gets "Not applicable - left during the year" for promotion.
============================================================================================================*/
IF OBJECT_ID(N'[SchoolAcad].[TransferCertificate]', N'U') IS NULL
BEGIN
    -- SELECT * FROM SchoolAcad.TransferCertificate
    CREATE TABLE [SchoolAcad].[TransferCertificate]
    (
        TransferCertificateId   INT             NOT NULL   IDENTITY(1,1),
        TcNo                    NVARCHAR(30)    NOT NULL,
        StudentId               INT             NOT NULL,
        AcadYearId              TINYINT         NOT NULL,
        ClassSectionAllotmentId INT             NULL,          -- class-section at leaving
        ClassAtLeaving          NVARCHAR(100)   NOT NULL,      -- as printed: "Class 4 - A"
        IssueDate               DATE            NOT NULL,
        LeavingDate             DATE            NOT NULL,
        ReasonForLeaving        NVARCHAR(500)   NOT NULL,
        LastExamTaken           NVARCHAR(200)   NULL,          -- "Half Yearly Exam 2026-27"
        ExamResult              NVARCHAR(50)    NULL,          -- Passed / Failed / Result pending
        QualifiedForPromotion   NVARCHAR(100)   NOT NULL,      -- "Yes, to Class 5" / "No" / "Not applicable - left during the year"
        SubjectsStudied         NVARCHAR(500)   NULL,
        MediumOfInstruction     NVARCHAR(50)    NULL,
        WorkingDays             DECIMAL(5,1)    NULL,
        DaysPresent             DECIMAL(5,1)    NULL,
        Conduct                 NVARCHAR(50)    NOT NULL   DEFAULT N'Good',
        FeeDuesCleared          BIT             NOT NULL   DEFAULT 1,
        Remarks                 NVARCHAR(500)   NULL,
        PrintCount              SMALLINT        NOT NULL   DEFAULT 0,
        IsCancelled             BIT             NOT NULL   DEFAULT 0,
        CancelReason            NVARCHAR(500)   NULL,
        CreatedUserId           SMALLINT        NOT NULL,
        CreatedDateTime         DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId          SMALLINT        NULL,
        ModifiedDateTime        DATETIME        NULL,
        LoginId                 BIGINT          NOT NULL   DEFAULT 0,
        CONSTRAINT  PK__TransferCertificate__Id         PRIMARY KEY (TransferCertificateId),
        CONSTRAINT  UK__TransferCertificate__TcNo       UNIQUE NONCLUSTERED (TcNo),
        CONSTRAINT  CK__TransferCertificate__Dates      CHECK (IssueDate >= LeavingDate),
        CONSTRAINT  CK__TransferCertificate__Days       CHECK (DaysPresent IS NULL OR WorkingDays IS NULL OR DaysPresent <= WorkingDays),
        CONSTRAINT  FK__TransferCertificate__StudentId  FOREIGN KEY (StudentId)               REFERENCES SchoolAcad.StudAdmnInfo(StudentId),
        CONSTRAINT  FK__TransferCertificate__AcadYearId FOREIGN KEY (AcadYearId)              REFERENCES SchoolAcad.AcademicYear(AcadYearId),
        CONSTRAINT  FK__TransferCertificate__CSAId      FOREIGN KEY (ClassSectionAllotmentId) REFERENCES SchoolAcad.ClassSectionAllotment(ClassSectionAllotmentId),
        CONSTRAINT  FK__TransferCertificate__CreatedUserId FOREIGN KEY (CreatedUserId)      REFERENCES HR.Users(UserId)
    )
END
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX__TransferCertificate__OnePerStudent' AND object_id = OBJECT_ID(N'SchoolAcad.TransferCertificate'))
    CREATE UNIQUE NONCLUSTERED INDEX UX__TransferCertificate__OnePerStudent ON SchoolAcad.TransferCertificate (StudentId) WHERE IsCancelled = 0;
GO

/*=========================================================================================================
                                       O. MID-YEAR JOINING: PREVIOUS SCHOOL
  A student who studied part of this year in another school (e.g. till the half-yearly exam) and joined us later:
    StudentPreviousSchool : the previous school, its TC and the attendance there this year
    StudentPreviousMark   : marks of our tests held before the student joined, taken from the previous school
============================================================================================================*/
IF OBJECT_ID(N'[SchoolAcad].[StudentPreviousSchool]', N'U') IS NULL
BEGIN
    -- SELECT * FROM SchoolAcad.StudentPreviousSchool
    CREATE TABLE [SchoolAcad].[StudentPreviousSchool]
    (
        StudentPreviousSchoolId INT             NOT NULL   IDENTITY(1,1),
        StudentId               INT             NOT NULL,
        AcadYearId              TINYINT         NOT NULL,
        SchoolName              NVARCHAR(200)   NOT NULL,
        SchoolAddress           NVARCHAR(300)   NULL,
        Board                   NVARCHAR(50)    NULL,       -- State Board / CBSE / ICSE / Matriculation / Other
        MediumOfInstruction     NVARCHAR(50)    NULL,
        ClassStudied            NVARCHAR(50)    NULL,
        FromDate                DATE            NULL,       -- studied there this year from ...
        LeavingDate             DATE            NULL,       -- ... to
        TcNo                    NVARCHAR(50)    NULL,
        TcDate                  DATE            NULL,
        WorkingDays             DECIMAL(5,1)    NULL,       -- attendance there this year
        DaysPresent             DECIMAL(5,1)    NULL,
        Remarks                 NVARCHAR(500)   NULL,
        CreatedUserId           SMALLINT        NOT NULL,
        CreatedDateTime         DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId          SMALLINT        NULL,
        ModifiedDateTime        DATETIME        NULL,
        LoginId                 BIGINT          NOT NULL   DEFAULT 0,
        CONSTRAINT  PK__StudentPreviousSchool__Id        PRIMARY KEY (StudentPreviousSchoolId),
        CONSTRAINT  UK__StudentPreviousSchool__Year      UNIQUE NONCLUSTERED (StudentId, AcadYearId),
        CONSTRAINT  CK__StudentPreviousSchool__Days      CHECK (DaysPresent IS NULL OR (WorkingDays IS NOT NULL AND DaysPresent <= WorkingDays)),
        CONSTRAINT  CK__StudentPreviousSchool__Dates     CHECK (LeavingDate IS NULL OR FromDate IS NULL OR LeavingDate >= FromDate),
        CONSTRAINT  FK__StudentPreviousSchool__StudentId FOREIGN KEY (StudentId)  REFERENCES SchoolAcad.StudAdmnInfo(StudentId),
        CONSTRAINT  FK__StudentPreviousSchool__AcadYearId FOREIGN KEY (AcadYearId) REFERENCES SchoolAcad.AcademicYear(AcadYearId),
        CONSTRAINT  FK__StudentPreviousSchool__CreatedUserId FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId)
    )
END
GO

IF OBJECT_ID(N'[SchoolAcad].[StudentPreviousMark]', N'U') IS NULL
BEGIN
    -- SELECT * FROM SchoolAcad.StudentPreviousMark
    CREATE TABLE [SchoolAcad].[StudentPreviousMark]
    (
        StudentPreviousMarkId   INT             NOT NULL   IDENTITY(1,1),
        StudentId               INT             NOT NULL,
        TestId                  INT             NOT NULL,   -- our test the marks stand for (e.g. Half Yearly Exam)
        SubjectId               INT             NOT NULL,
        MaxMarks                DECIMAL(6,2)    NOT NULL,   -- out of, at the previous school
        MarksObtained           DECIMAL(6,2)    NULL,
        IsAbsent                BIT             NOT NULL   DEFAULT 0,
        Remarks                 NVARCHAR(500)   NULL,
        IsActive                BIT             NOT NULL   DEFAULT 1,
        CreatedUserId           SMALLINT        NOT NULL,
        CreatedDateTime         DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId          SMALLINT        NULL,
        ModifiedDateTime        DATETIME        NULL,
        LoginId                 BIGINT          NOT NULL   DEFAULT 0,
        CONSTRAINT  PK__StudentPreviousMark__Id         PRIMARY KEY (StudentPreviousMarkId),
        CONSTRAINT  UK__StudentPreviousMark__Paper      UNIQUE NONCLUSTERED (StudentId, TestId, SubjectId),
        CONSTRAINT  CK__StudentPreviousMark__Marks      CHECK (MaxMarks > 0 AND (MarksObtained IS NULL OR MarksObtained BETWEEN 0 AND MaxMarks)),
        CONSTRAINT  CK__StudentPreviousMark__Absent     CHECK (IsAbsent = 0 OR MarksObtained IS NULL),
        CONSTRAINT  FK__StudentPreviousMark__StudentId  FOREIGN KEY (StudentId) REFERENCES SchoolAcad.StudAdmnInfo(StudentId),
        CONSTRAINT  FK__StudentPreviousMark__TestId     FOREIGN KEY (TestId)    REFERENCES SchoolAcad.TestMaster(TestId),
        CONSTRAINT  FK__StudentPreviousMark__SubjectId  FOREIGN KEY (SubjectId) REFERENCES SchoolAcad.SubjectMaster(SubjectId),
        CONSTRAINT  FK__StudentPreviousMark__CreatedUserId FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId)
    )
END
GO

/*=========================================================================================================
                                       P. STUDENT DOCUMENTS
  DocumentTypeMaster : the documents a school collects (Birth Certificate, Aadhaar Card, Previous School TC ...)
  StudentDocument    : one uploaded file per student per document type (PDF / JPG / PNG, up to 5 MB), with the
                       document number and a verified flag. The file is kept on disk (uploads/<school>/documents);
                       uploading again replaces the file.
============================================================================================================*/
IF OBJECT_ID(N'[SchoolAcad].[DocumentTypeMaster]', N'U') IS NULL
BEGIN
    -- SELECT * FROM SchoolAcad.DocumentTypeMaster
    CREATE TABLE [SchoolAcad].[DocumentTypeMaster]
    (
        DocumentTypeId          SMALLINT        NOT NULL   IDENTITY(1,1),
        DocumentTypeName        NVARCHAR(100)   NOT NULL,
        Description             NVARCHAR(300)   NULL,
        IsMandatory             BIT             NOT NULL   DEFAULT 0,    -- shown as "required" in the checklist
        NeedsDocumentNo         BIT             NOT NULL   DEFAULT 0,    -- ask for the certificate / card number
        DisplayOrder            SMALLINT        NOT NULL   DEFAULT 1,
        IsActive                BIT             NOT NULL   DEFAULT 1,
        CreatedUserId           SMALLINT        NOT NULL,
        CreatedDateTime         DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId          SMALLINT        NULL,
        ModifiedDateTime        DATETIME        NULL,
        LoginId                 BIGINT          NOT NULL   DEFAULT 0,
        CONSTRAINT  PK__DocumentTypeMaster__Id          PRIMARY KEY (DocumentTypeId),
        CONSTRAINT  UK__DocumentTypeMaster__Name        UNIQUE NONCLUSTERED (DocumentTypeName),
        CONSTRAINT  FK__DocumentTypeMaster__CreatedUserId FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId)
    )
END
GO

IF OBJECT_ID(N'[SchoolAcad].[StudentDocument]', N'U') IS NULL
BEGIN
    -- SELECT * FROM SchoolAcad.StudentDocument
    CREATE TABLE [SchoolAcad].[StudentDocument]
    (
        StudentDocumentId       INT             NOT NULL   IDENTITY(1,1),
        StudentId               INT             NOT NULL,
        DocumentTypeId          SMALLINT        NOT NULL,
        DocumentNo              NVARCHAR(50)    NULL,       -- certificate / Aadhaar / TC number
        IssuedDate              DATE            NULL,
        FilePath                NVARCHAR(500)   NOT NULL,   -- relative to uploads/<school>
        FileName                NVARCHAR(255)   NOT NULL,   -- the name it was uploaded with
        ContentType             NVARCHAR(50)    NOT NULL,
        SizeBytes               INT             NOT NULL,
        Remarks                 NVARCHAR(500)   NULL,
        IsVerified              BIT             NOT NULL   DEFAULT 0,
        VerifiedUserId          SMALLINT        NULL,
        VerifiedDateTime        DATETIME        NULL,
        IsActive                BIT             NOT NULL   DEFAULT 1,
        CreatedUserId           SMALLINT        NOT NULL,
        CreatedDateTime         DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId          SMALLINT        NULL,
        ModifiedDateTime        DATETIME        NULL,
        LoginId                 BIGINT          NOT NULL   DEFAULT 0,
        CONSTRAINT  PK__StudentDocument__Id             PRIMARY KEY (StudentDocumentId),
        CONSTRAINT  CK__StudentDocument__File           CHECK (ContentType IN (N'application/pdf', N'image/jpeg', N'image/png') AND SizeBytes BETWEEN 1 AND 5242880),
        CONSTRAINT  FK__StudentDocument__StudentId      FOREIGN KEY (StudentId)      REFERENCES SchoolAcad.StudAdmnInfo(StudentId),
        CONSTRAINT  FK__StudentDocument__DocumentTypeId FOREIGN KEY (DocumentTypeId) REFERENCES SchoolAcad.DocumentTypeMaster(DocumentTypeId),
        CONSTRAINT  FK__StudentDocument__CreatedUserId  FOREIGN KEY (CreatedUserId)  REFERENCES HR.Users(UserId),
        CONSTRAINT  FK__StudentDocument__VerifiedUserId FOREIGN KEY (VerifiedUserId) REFERENCES HR.Users(UserId)
    )
END
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX__StudentDocument__OnePerType' AND object_id = OBJECT_ID(N'SchoolAcad.StudentDocument'))
    CREATE UNIQUE NONCLUSTERED INDEX UX__StudentDocument__OnePerType ON SchoolAcad.StudentDocument (StudentId, DocumentTypeId) WHERE IsActive = 1;
GO

/*=========================================================================================================
                                       Q. APPLICATION USAGE TIME
  HR.UserUsageDaily : seconds each user spent in the app per day and per screen. The browser sends a heartbeat
                      every minute while the tab is visible and the user is active (keyboard / mouse / touch in
                      the last 5 minutes), so an idle or hidden tab does not count.
============================================================================================================*/
IF OBJECT_ID(N'[HR].[UserUsageDaily]', N'U') IS NULL
BEGIN
    -- SELECT * FROM HR.UserUsageDaily
    CREATE TABLE [HR].[UserUsageDaily]
    (
        UserUsageDailyId        BIGINT          NOT NULL   IDENTITY(1,1),
        UserId                  SMALLINT        NOT NULL,
        UsageDate               DATE            NOT NULL,
        ScreenCode              NVARCHAR(50)    NOT NULL   DEFAULT N'',
        Seconds                 INT             NOT NULL   DEFAULT 0,
        FirstSeen               DATETIME        NOT NULL   DEFAULT GETDATE(),
        LastSeen                DATETIME        NOT NULL   DEFAULT GETDATE(),
        LoginId                 BIGINT          NOT NULL   DEFAULT 0,
        CONSTRAINT  PK__UserUsageDaily__Id        PRIMARY KEY (UserUsageDailyId),
        CONSTRAINT  UK__UserUsageDaily__Day       UNIQUE NONCLUSTERED (UserId, UsageDate, ScreenCode),
        CONSTRAINT  CK__UserUsageDaily__Seconds   CHECK (Seconds >= 0),
        CONSTRAINT  FK__UserUsageDaily__UserId    FOREIGN KEY (UserId) REFERENCES HR.Users(UserId)
    )
END
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX__UserUsageDaily__Date' AND object_id = OBJECT_ID(N'HR.UserUsageDaily'))
    CREATE NONCLUSTERED INDEX IX__UserUsageDaily__Date ON HR.UserUsageDaily (UsageDate) INCLUDE (UserId, ScreenCode, Seconds);
GO

/*=========================================================================================================
                                       R. USER SUGGESTIONS (with update / delete audit)
  UserSuggestion      : suggestions from any user. Updates stamp ModifiedUserId / ModifiedDateTime; a delete is a
                        soft delete that stamps DeletedUserId / DeletedDateTime (the row stays for the audit).
  UserSuggestionAudit : one row per insert / update / status change / delete with who, when and the old / new values.
============================================================================================================*/
IF OBJECT_ID(N'[SchoolAcad].[UserSuggestion]', N'U') IS NULL
BEGIN
    -- SELECT * FROM SchoolAcad.UserSuggestion
    CREATE TABLE [SchoolAcad].[UserSuggestion]
    (
        SuggestionId        INT             NOT NULL   IDENTITY(1,1),
        Title               NVARCHAR(200)   NOT NULL,
        Category            NVARCHAR(30)    NOT NULL   DEFAULT N'Improvement',   -- Feature / Improvement / Problem / Other
        ScreenName          NVARCHAR(100)   NULL,                                -- which screen it is about
        Description         NVARCHAR(2000)  NOT NULL,
        Priority            NVARCHAR(10)    NOT NULL   DEFAULT N'Medium',        -- Low / Medium / High
        Status              NVARCHAR(20)    NOT NULL   DEFAULT N'Open',          -- Open / Under Review / Planned / Done / Rejected
        AdminResponse       NVARCHAR(1000)  NULL,
        IsDeleted           BIT             NOT NULL   DEFAULT 0,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        DeletedUserId       SMALLINT        NULL,
        DeletedDateTime     DATETIME        NULL,
        LoginId             BIGINT          NOT NULL   DEFAULT 0,
        CONSTRAINT  PK__UserSuggestion__Id        PRIMARY KEY (SuggestionId),
        CONSTRAINT  CK__UserSuggestion__Values    CHECK (Category IN (N'Feature', N'Improvement', N'Problem', N'Other') AND Priority IN (N'Low', N'Medium', N'High')
                                                         AND Status IN (N'Open', N'Under Review', N'Planned', N'Done', N'Rejected')),
        CONSTRAINT  CK__UserSuggestion__Deleted   CHECK ((IsDeleted = 0 AND DeletedUserId IS NULL AND DeletedDateTime IS NULL) OR (IsDeleted = 1 AND DeletedUserId IS NOT NULL AND DeletedDateTime IS NOT NULL)),
        CONSTRAINT  FK__UserSuggestion__Created   FOREIGN KEY (CreatedUserId)  REFERENCES HR.Users(UserId),
        CONSTRAINT  FK__UserSuggestion__Modified  FOREIGN KEY (ModifiedUserId) REFERENCES HR.Users(UserId),
        CONSTRAINT  FK__UserSuggestion__Deleted   FOREIGN KEY (DeletedUserId)  REFERENCES HR.Users(UserId)
    )
END
GO

IF OBJECT_ID(N'[SchoolAcad].[UserSuggestionAudit]', N'U') IS NULL
BEGIN
    -- SELECT * FROM SchoolAcad.UserSuggestionAudit ORDER BY AuditId DESC
    CREATE TABLE [SchoolAcad].[UserSuggestionAudit]
    (
        AuditId             BIGINT          NOT NULL   IDENTITY(1,1),
        SuggestionId        INT             NOT NULL,
        Action              NVARCHAR(20)    NOT NULL,      -- Created / Updated / Status / Deleted
        ActionUserId        SMALLINT        NOT NULL,
        ActionDateTime      DATETIME        NOT NULL   DEFAULT GETDATE(),
        OldValues           NVARCHAR(MAX)   NULL,          -- JSON
        NewValues           NVARCHAR(MAX)   NULL,          -- JSON
        LoginId             BIGINT          NOT NULL   DEFAULT 0,
        CONSTRAINT  PK__UserSuggestionAudit__Id   PRIMARY KEY (AuditId),
        CONSTRAINT  FK__UserSuggestionAudit__Sug  FOREIGN KEY (SuggestionId) REFERENCES SchoolAcad.UserSuggestion(SuggestionId),
        CONSTRAINT  FK__UserSuggestionAudit__User FOREIGN KEY (ActionUserId) REFERENCES HR.Users(UserId)
    )
END
GO

/*=========================================================================================================
                                       S. ALUMNI
  StudentAlumni : students who completed their schooling (e.g. Class 12) and moved on - college, higher education,
                  skills, contact, social profiles, achievements and current job. One row per student.
============================================================================================================*/
IF OBJECT_ID(N'[SchoolAcad].[StudentAlumni]', N'U') IS NULL
BEGIN
    -- SELECT * FROM SchoolAcad.StudentAlumni
    CREATE TABLE [SchoolAcad].[StudentAlumni]
    (
        AlumniId            INT             NOT NULL   IDENTITY(1,1),
        StudentId           INT             NULL,          -- the school's record, when the student is in the system
        StudentName         NVARCHAR(200)   NOT NULL,
        RollNo              SMALLINT        NULL,
        AdmissionNo         NVARCHAR(30)    NULL,
        LastClass           NVARCHAR(60)    NULL,          -- e.g. Class 12 - A
        PassedOutYear       SMALLINT        NOT NULL,      -- year of leaving school
        CollegeName         NVARCHAR(200)   NULL,
        Course              NVARCHAR(150)   NULL,          -- B.E. Computer Science, MBBS ...
        HigherEducation     NVARCHAR(500)   NULL,          -- degrees / institutions / years
        Skills              NVARCHAR(500)   NULL,
        Email               NVARCHAR(150)   NULL,
        MobileNo            NVARCHAR(20)    NULL,
        LinkedInUrl         NVARCHAR(300)   NULL,
        InstagramUrl        NVARCHAR(300)   NULL,
        FacebookUrl         NVARCHAR(300)   NULL,
        OtherProfileUrl     NVARCHAR(300)   NULL,
        Achievements        NVARCHAR(1000)  NULL,
        IsEmployed          BIT             NOT NULL   DEFAULT 0,
        Employer            NVARCHAR(200)   NULL,
        JobTitle            NVARCHAR(150)   NULL,
        WorkLocation        NVARCHAR(150)   NULL,
        Remarks             NVARCHAR(500)   NULL,
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL   DEFAULT 0,
        CONSTRAINT  PK__StudentAlumni__Id         PRIMARY KEY (AlumniId),
        CONSTRAINT  CK__StudentAlumni__Year       CHECK (PassedOutYear BETWEEN 1950 AND 2100),
        CONSTRAINT  FK__StudentAlumni__StudentId  FOREIGN KEY (StudentId) REFERENCES SchoolAcad.StudAdmnInfo(StudentId),
        CONSTRAINT  FK__StudentAlumni__Created    FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId)
    )
END
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX__StudentAlumni__Student' AND object_id = OBJECT_ID(N'SchoolAcad.StudentAlumni'))
    CREATE UNIQUE NONCLUSTERED INDEX UX__StudentAlumni__Student ON SchoolAcad.StudentAlumni (StudentId) WHERE StudentId IS NOT NULL AND IsActive = 1;
GO

/*=========================================================================================================
                                       T. STAFF LEAVE
  LeaveType    : Casual / Medical / Paid / Unpaid leave with the days allowed per academic year (0 = no limit, unpaid).
  LeaveRequest : a staff member's request: dates, full day or half day (FN / AN), working days counted (Sundays and
                 calendar holidays left out), reason; Pending -> Approved / Rejected by the Principal / Admin,
                 or Cancelled by the staff member while pending.
============================================================================================================*/
IF OBJECT_ID(N'[Staff].[LeaveType]', N'U') IS NULL
BEGIN
    CREATE TABLE [Staff].[LeaveType]
    (
        LeaveTypeId         TINYINT         NOT NULL   IDENTITY(1,1),
        LeaveTypeName       NVARCHAR(50)    NOT NULL,
        ShortCode           NVARCHAR(5)     NOT NULL,
        DaysPerYear         DECIMAL(4,1)    NOT NULL   DEFAULT 0,
        IsPaid              BIT             NOT NULL   DEFAULT 1,
        DisplayOrder        TINYINT         NOT NULL   DEFAULT 1,
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL   DEFAULT 0,
        CONSTRAINT  PK__LeaveType__Id     PRIMARY KEY (LeaveTypeId),
        CONSTRAINT  UK__LeaveType__Name   UNIQUE NONCLUSTERED (LeaveTypeName),
        CONSTRAINT  UK__LeaveType__Code   UNIQUE NONCLUSTERED (ShortCode),
        CONSTRAINT  CK__LeaveType__Days   CHECK (DaysPerYear BETWEEN 0 AND 365),
        CONSTRAINT  FK__LeaveType__User   FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId)
    )
END
GO

IF OBJECT_ID(N'[Staff].[LeaveRequest]', N'U') IS NULL
BEGIN
    CREATE TABLE [Staff].[LeaveRequest]
    (
        LeaveRequestId      INT             NOT NULL   IDENTITY(1,1),
        StaffId             INT             NOT NULL,
        LeaveTypeId         TINYINT         NOT NULL,
        AcadYearId          TINYINT         NOT NULL,
        FromDate            DATE            NOT NULL,
        ToDate              DATE            NOT NULL,
        DaySession          NVARCHAR(10)    NOT NULL   DEFAULT N'Full',    -- Full / FN / AN (half day: one date only)
        TotalDays           DECIMAL(4,1)    NOT NULL,
        Reason              NVARCHAR(500)   NOT NULL,
        Status              NVARCHAR(20)    NOT NULL   DEFAULT N'Pending', -- Pending / Approved / Rejected / Cancelled
        ApproverUserId      SMALLINT        NULL,
        ApprovedDateTime    DATETIME        NULL,
        ApproverRemarks     NVARCHAR(500)   NULL,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL   DEFAULT 0,
        CONSTRAINT  PK__LeaveRequest__Id      PRIMARY KEY (LeaveRequestId),
        CONSTRAINT  CK__LeaveRequest__Dates   CHECK (ToDate >= FromDate AND (DaySession = N'Full' OR ToDate = FromDate)),
        CONSTRAINT  CK__LeaveRequest__Values  CHECK (DaySession IN (N'Full', N'FN', N'AN') AND Status IN (N'Pending', N'Approved', N'Rejected', N'Cancelled') AND TotalDays > 0),
        CONSTRAINT  FK__LeaveRequest__Staff   FOREIGN KEY (StaffId) REFERENCES Staff.BasicInfo(StaffId),
        CONSTRAINT  FK__LeaveRequest__Type    FOREIGN KEY (LeaveTypeId) REFERENCES Staff.LeaveType(LeaveTypeId),
        CONSTRAINT  FK__LeaveRequest__Year    FOREIGN KEY (AcadYearId) REFERENCES SchoolAcad.AcademicYear(AcadYearId),
        CONSTRAINT  FK__LeaveRequest__User    FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId)
    )
END
GO

/*=========================================================================================================
                                       U. STAFF ATTENDANCE
  AttendanceSetting : school timings: start / end time, grace minutes for late arrival and early departure,
                      minimum hours for a full day and a half day (one row).
  StaffAttendance   : one row per staff per day: check-in / check-out time (staff check in themselves, or the office
                      enters / corrects it), status, worked minutes, late and early minutes (worked out by the procedure).
============================================================================================================*/
IF OBJECT_ID(N'[Staff].[AttendanceSetting]', N'U') IS NULL
BEGIN
    CREATE TABLE [Staff].[AttendanceSetting]
    (
        SettingId           TINYINT         NOT NULL   DEFAULT 1,
        StartTime           TIME(0)         NOT NULL   DEFAULT '09:00',
        EndTime             TIME(0)         NOT NULL   DEFAULT '16:30',
        LateGraceMinutes    SMALLINT        NOT NULL   DEFAULT 10,
        EarlyGraceMinutes   SMALLINT        NOT NULL   DEFAULT 10,
        FullDayMinutes      SMALLINT        NOT NULL   DEFAULT 420,
        HalfDayMinutes      SMALLINT        NOT NULL   DEFAULT 210,
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        CONSTRAINT  PK__AttendanceSetting__Id  PRIMARY KEY (SettingId),
        CONSTRAINT  CK__AttendanceSetting__One CHECK (SettingId = 1 AND EndTime > StartTime AND HalfDayMinutes <= FullDayMinutes)
    )
END
GO
IF NOT EXISTS (SELECT 1 FROM Staff.AttendanceSetting) INSERT INTO Staff.AttendanceSetting (SettingId) VALUES (1);
GO

IF OBJECT_ID(N'[Staff].[StaffAttendance]', N'U') IS NULL
BEGIN
    CREATE TABLE [Staff].[StaffAttendance]
    (
        StaffAttendanceId   INT             NOT NULL   IDENTITY(1,1),
        StaffId             INT             NOT NULL,
        AttendanceDate      DATE            NOT NULL,
        CheckInTime         TIME(0)         NULL,
        CheckOutTime        TIME(0)         NULL,
        Status              NVARCHAR(20)    NOT NULL   DEFAULT N'Present',   -- Present / Half Day / Absent / Leave / On Duty
        WorkedMinutes       SMALLINT        NULL,
        LateMinutes         SMALLINT        NOT NULL   DEFAULT 0,
        EarlyMinutes        SMALLINT        NOT NULL   DEFAULT 0,
        Source              NVARCHAR(10)    NOT NULL   DEFAULT N'Self',      -- Self (check-in button) / Office
        CheckInIp           NVARCHAR(45)    NULL,
        Remarks             NVARCHAR(300)   NULL,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL   DEFAULT 0,
        CONSTRAINT  PK__StaffAttendance__Id      PRIMARY KEY (StaffAttendanceId),
        CONSTRAINT  UK__StaffAttendance__Day     UNIQUE NONCLUSTERED (StaffId, AttendanceDate),
        CONSTRAINT  CK__StaffAttendance__Values  CHECK (Status IN (N'Present', N'Half Day', N'Absent', N'Leave', N'On Duty') AND Source IN (N'Self', N'Office')
                                                       AND (CheckOutTime IS NULL OR CheckInTime IS NULL OR CheckOutTime >= CheckInTime)),
        CONSTRAINT  FK__StaffAttendance__Staff   FOREIGN KEY (StaffId) REFERENCES Staff.BasicInfo(StaffId),
        CONSTRAINT  FK__StaffAttendance__User    FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId)
    )
END
GO

/*=========================================================================================================
                                       V. STAFF PROFILE
  Profile            : extra details of a staff member: addresses, bank, PAN, social profiles, salary (for the
                       joining letter), reporting person.
  PreviousEmployment : earlier schools / institutions.
  StaffDocument      : resume, joining letter, certificates, ID proof ... (files under uploads/<school>/staffdocs).
============================================================================================================*/
IF OBJECT_ID(N'[Staff].[Profile]', N'U') IS NULL
BEGIN
    CREATE TABLE [Staff].[Profile]
    (
        StaffId             INT             NOT NULL,
        PermanentAddress    NVARCHAR(500)   NULL,
        City                NVARCHAR(100)   NULL,
        StateName           NVARCHAR(60)    NULL,
        Pincode             NVARCHAR(10)    NULL,
        AlternateMobile     NVARCHAR(15)    NULL,
        PanNo               NVARCHAR(10)    NULL,
        BankName            NVARCHAR(100)   NULL,
        BankAccountName     NVARCHAR(150)   NULL,
        BankAccountNo       NVARCHAR(30)    NULL,
        BankIfsc            NVARCHAR(15)    NULL,
        BankBranch          NVARCHAR(100)   NULL,
        LinkedInUrl         NVARCHAR(300)   NULL,
        FacebookUrl         NVARCHAR(300)   NULL,
        InstagramUrl        NVARCHAR(300)   NULL,
        OtherProfileUrl     NVARCHAR(300)   NULL,
        MonthlySalary       DECIMAL(12,2)   NULL,
        PayScale            NVARCHAR(100)   NULL,
        ReportingTo         NVARCHAR(150)   NULL,
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL   DEFAULT 0,
        CONSTRAINT  PK__Profile__StaffId  PRIMARY KEY (StaffId),
        CONSTRAINT  FK__Profile__StaffId  FOREIGN KEY (StaffId) REFERENCES Staff.BasicInfo(StaffId)
    )
END
GO

IF OBJECT_ID(N'[Staff].[PreviousEmployment]', N'U') IS NULL
BEGIN
    CREATE TABLE [Staff].[PreviousEmployment]
    (
        PreviousEmploymentId INT            NOT NULL   IDENTITY(1,1),
        StaffId             INT             NOT NULL,
        InstitutionName     NVARCHAR(200)   NOT NULL,
        Designation         NVARCHAR(100)   NULL,
        SubjectsTaught      NVARCHAR(200)   NULL,
        FromDate            DATE            NULL,
        ToDate              DATE            NULL,
        ReasonForLeaving    NVARCHAR(300)   NULL,
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL   DEFAULT 0,
        CONSTRAINT  PK__PreviousEmployment__Id     PRIMARY KEY (PreviousEmploymentId),
        CONSTRAINT  CK__PreviousEmployment__Dates  CHECK (ToDate IS NULL OR FromDate IS NULL OR ToDate >= FromDate),
        CONSTRAINT  FK__PreviousEmployment__Staff  FOREIGN KEY (StaffId) REFERENCES Staff.BasicInfo(StaffId)
    )
END
GO

IF OBJECT_ID(N'[Staff].[StaffDocument]', N'U') IS NULL
BEGIN
    CREATE TABLE [Staff].[StaffDocument]
    (
        StaffDocumentId     INT             NOT NULL   IDENTITY(1,1),
        StaffId             INT             NOT NULL,
        DocumentType        NVARCHAR(30)    NOT NULL,   -- Resume / JoiningLetter / Qualification / Experience / IdProof / Other
        FileName            NVARCHAR(255)   NOT NULL,
        FilePath            NVARCHAR(500)   NOT NULL,
        ContentType         NVARCHAR(50)    NOT NULL,
        SizeBytes           INT             NOT NULL,
        Remarks             NVARCHAR(300)   NULL,
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL   DEFAULT 0,
        CONSTRAINT  PK__StaffDocument__Id     PRIMARY KEY (StaffDocumentId),
        CONSTRAINT  CK__StaffDocument__Values CHECK (DocumentType IN (N'Resume', N'JoiningLetter', N'Qualification', N'Experience', N'IdProof', N'Other')
                                                    AND ContentType IN (N'application/pdf', N'image/jpeg', N'image/png') AND SizeBytes BETWEEN 1 AND 5242880),
        CONSTRAINT  FK__StaffDocument__Staff  FOREIGN KEY (StaffId) REFERENCES Staff.BasicInfo(StaffId)
    )
END
GO

/*=========================================================================================================
                                       W. TEMPLATES: JOINING LETTER, STUDENT ID CARD
  LetterTemplate : joining letter text with placeholders ({{StaffName}}, {{Designation}}, {{MonthlySalary}} ...),
                   terms and conditions; the PDF is made in the browser with the school letterhead.
  IdCardTemplate : ID card design: orientation, colours, which details to print, header / footer text, back side.
============================================================================================================*/
IF OBJECT_ID(N'[SchoolAcad].[LetterTemplate]', N'U') IS NULL
BEGIN
    CREATE TABLE [SchoolAcad].[LetterTemplate]
    (
        LetterTemplateId    INT             NOT NULL   IDENTITY(1,1),
        TemplateName        NVARCHAR(100)   NOT NULL,
        LetterType          NVARCHAR(30)    NOT NULL   DEFAULT N'JoiningLetter',
        Subject             NVARCHAR(200)   NOT NULL,
        Body                NVARCHAR(MAX)   NOT NULL,
        Terms               NVARCHAR(MAX)   NULL,
        SignatoryName       NVARCHAR(100)   NULL,
        SignatoryTitle      NVARCHAR(100)   NULL,
        IsDefault           BIT             NOT NULL   DEFAULT 0,
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL   DEFAULT 0,
        CONSTRAINT  PK__LetterTemplate__Id    PRIMARY KEY (LetterTemplateId),
        CONSTRAINT  UK__LetterTemplate__Name  UNIQUE NONCLUSTERED (TemplateName),
        CONSTRAINT  FK__LetterTemplate__User  FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId)
    )
END
GO
-- Joining Letter designer: page, font names, sizes, alignment and block layout as JSON (NULL = the standard look)
IF COL_LENGTH(N'SchoolAcad.LetterTemplate', N'DesignJson') IS NULL
    ALTER TABLE [SchoolAcad].[LetterTemplate] ADD DesignJson NVARCHAR(MAX) NULL;
GO

IF OBJECT_ID(N'[SchoolAcad].[IdCardTemplate]', N'U') IS NULL
BEGIN
    CREATE TABLE [SchoolAcad].[IdCardTemplate]
    (
        IdCardTemplateId    INT             NOT NULL   IDENTITY(1,1),
        TemplateName        NVARCHAR(100)   NOT NULL,
        Orientation         NVARCHAR(10)    NOT NULL   DEFAULT N'Portrait',  -- Portrait / Landscape
        PrimaryColor        NVARCHAR(7)     NOT NULL   DEFAULT N'#1D4ED8',
        AccentColor         NVARCHAR(7)     NOT NULL   DEFAULT N'#F59E0B',
        TitleText           NVARCHAR(60)    NOT NULL   DEFAULT N'STUDENT IDENTITY CARD',
        Fields              NVARCHAR(400)   NOT NULL,                       -- comma list: class,rollNo,admissionNo,dob,bloodGroup,fatherName,mobile,address
        ValidityText        NVARCHAR(60)    NULL,                           -- e.g. Valid till 31/05/2027
        SignatureLabel      NVARCHAR(60)    NULL       DEFAULT N'Principal',
        PrintBack           BIT             NOT NULL   DEFAULT 1,
        BackText            NVARCHAR(500)   NULL,                           -- instructions / "if found please return to"
        IsDefault           BIT             NOT NULL   DEFAULT 0,
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL   DEFAULT 0,
        CONSTRAINT  PK__IdCardTemplate__Id     PRIMARY KEY (IdCardTemplateId),
        CONSTRAINT  UK__IdCardTemplate__Name   UNIQUE NONCLUSTERED (TemplateName),
        CONSTRAINT  CK__IdCardTemplate__Values CHECK (Orientation IN (N'Portrait', N'Landscape') AND PrimaryColor LIKE N'#%' AND AccentColor LIKE N'#%'),
        CONSTRAINT  FK__IdCardTemplate__User   FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId)
    )
END
GO


/*=========================================================================================================
  X. USER-WISE SCREEN RIGHTS   HR.Users.HasCustomRights = 1: only HR.UserScreenRights counts (not the role's rights)
  Y. DELETED RECORD LOG        who deleted a class / section / class-section, when, why, and a copy of the row
  Z. STUDENT LEAVE             request + supporting documents; decided by the class teacher only
============================================================================================================*/
IF COL_LENGTH(N'HR.Users', N'HasCustomRights') IS NULL
    ALTER TABLE HR.Users ADD HasCustomRights BIT NOT NULL CONSTRAINT DF__Users__HasCustomRights DEFAULT 0;
GO

IF OBJECT_ID(N'[HR].[UserScreenRights]', N'U') IS NULL
BEGIN
    CREATE TABLE [HR].[UserScreenRights]
    (
        UserScreenRightId   INT         NOT NULL   IDENTITY(1,1),
        UserId              SMALLINT    NOT NULL,
        ScreenId            SMALLINT    NOT NULL,
        CanView             BIT         NOT NULL   DEFAULT 0,
        CanAdd              BIT         NOT NULL   DEFAULT 0,
        CanEdit             BIT         NOT NULL   DEFAULT 0,
        CanDelete           BIT         NOT NULL   DEFAULT 0,
        CreatedUserId       SMALLINT    NOT NULL,
        CreatedDateTime     DATETIME    NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT    NULL,
        ModifiedDateTime    DATETIME    NULL,
        LoginId             BIGINT      NOT NULL   DEFAULT 0,
        CONSTRAINT  PK__UserScreenRights__Id        PRIMARY KEY (UserScreenRightId),
        CONSTRAINT  UK__UserScreenRights            UNIQUE NONCLUSTERED (UserId, ScreenId),
        CONSTRAINT  FK__UserScreenRights__UserId    FOREIGN KEY (UserId)   REFERENCES HR.Users(UserId),
        CONSTRAINT  FK__UserScreenRights__ScreenId  FOREIGN KEY (ScreenId) REFERENCES HR.ScreenMaster(ScreenId),
        CONSTRAINT  FK__UserScreenRights__Created   FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId)
    )
END
GO

IF OBJECT_ID(N'[SchoolAcad].[DeletedRecordLog]', N'U') IS NULL
BEGIN
    CREATE TABLE [SchoolAcad].[DeletedRecordLog]
    (
        DeletedRecordLogId  INT             NOT NULL   IDENTITY(1,1),
        EntityType          NVARCHAR(30)    NOT NULL,          -- Class / Section / ClassSection
        EntityId            INT             NOT NULL,
        EntityName          NVARCHAR(200)   NOT NULL,
        Reason              NVARCHAR(300)   NOT NULL,
        RecordJson          NVARCHAR(MAX)   NULL,              -- the deleted row(s)
        ImpactJson          NVARCHAR(MAX)   NULL,              -- what was removed / moved with it
        MovedToId           INT             NULL,              -- class-section the students were moved to
        DeletedUserId       SMALLINT        NOT NULL,
        DeletedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        LoginId             BIGINT          NOT NULL   DEFAULT 0,
        CONSTRAINT  PK__DeletedRecordLog__Id    PRIMARY KEY (DeletedRecordLogId),
        CONSTRAINT  FK__DeletedRecordLog__User  FOREIGN KEY (DeletedUserId) REFERENCES HR.Users(UserId)
    )
END
GO

IF OBJECT_ID(N'[SchoolAcad].[StudentLeaveRequest]', N'U') IS NULL
BEGIN
    CREATE TABLE [SchoolAcad].[StudentLeaveRequest]
    (
        StudentLeaveRequestId   INT             NOT NULL   IDENTITY(1,1),
        StudentId               INT             NOT NULL,
        LeaveCategory           NVARCHAR(20)    NOT NULL,      -- Medical / Family / Other
        FromDate                DATE            NOT NULL,
        ToDate                  DATE            NOT NULL,
        DaySession              NVARCHAR(10)    NOT NULL   DEFAULT N'Full',   -- Full / FN / AN
        Reason                  NVARCHAR(500)   NOT NULL,
        Status                  NVARCHAR(20)    NOT NULL   DEFAULT N'Pending',
        DecidedStaffId          INT             NULL,          -- the class teacher who decided
        DecidedUserId           SMALLINT        NULL,
        DecidedDateTime         DATETIME        NULL,
        DecisionRemarks         NVARCHAR(500)   NULL,
        CreatedUserId           SMALLINT        NOT NULL,
        CreatedDateTime         DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId          SMALLINT        NULL,
        ModifiedDateTime        DATETIME        NULL,
        LoginId                 BIGINT          NOT NULL   DEFAULT 0,
        CONSTRAINT  PK__StudentLeaveRequest__Id       PRIMARY KEY (StudentLeaveRequestId),
        CONSTRAINT  FK__StudentLeaveRequest__Student  FOREIGN KEY (StudentId)      REFERENCES SchoolAcad.StudAdmnInfo(StudentId),
        CONSTRAINT  FK__StudentLeaveRequest__Staff    FOREIGN KEY (DecidedStaffId) REFERENCES Staff.BasicInfo(StaffId),
        CONSTRAINT  FK__StudentLeaveRequest__Created  FOREIGN KEY (CreatedUserId)  REFERENCES HR.Users(UserId),
        CONSTRAINT  CK__StudentLeaveRequest__Values   CHECK (ToDate >= FromDate AND DaySession IN (N'Full', N'FN', N'AN')
                        AND LeaveCategory IN (N'Medical', N'Family', N'Other') AND Status IN (N'Pending', N'Approved', N'Rejected', N'Cancelled'))
    )
END
GO

IF OBJECT_ID(N'[SchoolAcad].[StudentLeaveDocument]', N'U') IS NULL
BEGIN
    CREATE TABLE [SchoolAcad].[StudentLeaveDocument]
    (
        StudentLeaveDocumentId  INT             NOT NULL   IDENTITY(1,1),
        StudentLeaveRequestId   INT             NOT NULL,
        FileName                NVARCHAR(260)   NOT NULL,
        FilePath                NVARCHAR(500)   NOT NULL,
        ContentType             NVARCHAR(100)   NOT NULL,
        SizeBytes               INT             NOT NULL,
        CreatedUserId           SMALLINT        NOT NULL,
        CreatedDateTime         DATETIME        NOT NULL   DEFAULT GETDATE(),
        CONSTRAINT  PK__StudentLeaveDocument__Id       PRIMARY KEY (StudentLeaveDocumentId),
        CONSTRAINT  FK__StudentLeaveDocument__Request  FOREIGN KEY (StudentLeaveRequestId) REFERENCES SchoolAcad.StudentLeaveRequest(StudentLeaveRequestId),
        CONSTRAINT  FK__StudentLeaveDocument__Created  FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId)
    )
END
GO

/*=========================================================================================================
  AA. INTERNAL / EXTERNAL MARKS   SubjectMarkScheme = the split per subject (ClassId NULL = every class). It is copied to
      a paper (TestSchedule.InternalMax / ExternalMax) when the paper's max marks equal Internal + External and no marks
      are entered; papers with marks keep what they had.
  AB. CLASS TEACHER HISTORY / PASSWORD RESET LOG / SESSION CONTROL
============================================================================================================*/
IF OBJECT_ID(N'[SchoolAcad].[SubjectMarkScheme]', N'U') IS NULL
BEGIN
    CREATE TABLE [SchoolAcad].[SubjectMarkScheme]
    (
        SubjectMarkSchemeId INT             NOT NULL   IDENTITY(1,1),
        AcadYearId          TINYINT         NOT NULL,
        ClassId             INT             NULL,              -- NULL = all classes
        SubjectId           INT             NOT NULL,
        InternalMax         DECIMAL(6,2)    NOT NULL,
        ExternalMax         DECIMAL(6,2)    NOT NULL,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL   DEFAULT 0,
        CONSTRAINT  PK__SubjectMarkScheme__Id       PRIMARY KEY (SubjectMarkSchemeId),
        CONSTRAINT  UK__SubjectMarkScheme           UNIQUE NONCLUSTERED (AcadYearId, ClassId, SubjectId),
        CONSTRAINT  CK__SubjectMarkScheme__Marks    CHECK (InternalMax > 0 AND ExternalMax > 0),
        CONSTRAINT  FK__SubjectMarkScheme__Year     FOREIGN KEY (AcadYearId) REFERENCES SchoolAcad.AcademicYear(AcadYearId),
        CONSTRAINT  FK__SubjectMarkScheme__Class    FOREIGN KEY (ClassId)    REFERENCES SchoolAcad.ClassMaster(ClassId),
        CONSTRAINT  FK__SubjectMarkScheme__Subject  FOREIGN KEY (SubjectId)  REFERENCES SchoolAcad.SubjectMaster(SubjectId),
        CONSTRAINT  FK__SubjectMarkScheme__User     FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId)
    )
END
GO
IF COL_LENGTH(N'SchoolAcad.TestSchedule', N'InternalMax') IS NULL
    ALTER TABLE SchoolAcad.TestSchedule ADD InternalMax DECIMAL(6,2) NULL, ExternalMax DECIMAL(6,2) NULL;
GO
IF COL_LENGTH(N'SchoolAcad.StudentMark', N'InternalMarks') IS NULL
    ALTER TABLE SchoolAcad.StudentMark ADD InternalMarks DECIMAL(6,2) NULL, ExternalMarks DECIMAL(6,2) NULL;   -- MarksObtained = the total
GO
IF OBJECT_ID(N'[SchoolAcad].[ClassTeacherHistory]', N'U') IS NULL
BEGIN
    CREATE TABLE [SchoolAcad].[ClassTeacherHistory]
    (
        ClassTeacherHistoryId   INT         NOT NULL   IDENTITY(1,1),
        ClassSectionAllotmentId INT         NOT NULL,          -- kept even if the class-section is deleted later
        OldStaffId              INT         NULL,
        NewStaffId              INT         NULL,
        ChangedUserId           SMALLINT    NOT NULL,
        ChangedDateTime         DATETIME    NOT NULL   DEFAULT GETDATE(),
        LoginId                 BIGINT      NOT NULL   DEFAULT 0,
        CONSTRAINT  PK__ClassTeacherHistory__Id    PRIMARY KEY (ClassTeacherHistoryId),
        CONSTRAINT  FK__ClassTeacherHistory__User  FOREIGN KEY (ChangedUserId) REFERENCES HR.Users(UserId)
    )
END
GO
IF OBJECT_ID(N'[HR].[PasswordResetLog]', N'U') IS NULL
BEGIN
    CREATE TABLE [HR].[PasswordResetLog]            -- who reset whose password and when (never the password)
    (
        PasswordResetLogId  INT             NOT NULL   IDENTITY(1,1),
        UserId              SMALLINT        NOT NULL,
        Method              NVARCHAR(20)    NOT NULL,   -- Typed / Generated / Self / UserManagement
        ResetUserId         SMALLINT        NOT NULL,
        ResetDateTime       DATETIME        NOT NULL   DEFAULT GETDATE(),
        LoginId             BIGINT          NOT NULL   DEFAULT 0,
        CONSTRAINT  PK__PasswordResetLog__Id     PRIMARY KEY (PasswordResetLogId),
        CONSTRAINT  FK__PasswordResetLog__User   FOREIGN KEY (UserId)      REFERENCES HR.Users(UserId),
        CONSTRAINT  FK__PasswordResetLog__Reset  FOREIGN KEY (ResetUserId) REFERENCES HR.Users(UserId)
    )
END
GO
-- MinLoginId: sign-ins up to this HR.UserLoginLog.LoginId are no longer valid (password reset, role change)
IF COL_LENGTH(N'HR.Users', N'MustChangePassword') IS NULL
    ALTER TABLE HR.Users ADD MustChangePassword BIT NOT NULL CONSTRAINT DF__Users__MustChangePassword DEFAULT 0,
                             MinLoginId BIGINT NOT NULL CONSTRAINT DF__Users__MinLoginId DEFAULT 0;
GO

IF OBJECT_ID(N'[SchoolAcad].[CertificateIssue]', N'U') IS NULL
BEGIN
    CREATE TABLE [SchoolAcad].[CertificateIssue]
    (
        CertificateIssueId INT NOT NULL IDENTITY(1,1),
        CertificateNo NVARCHAR(30) NOT NULL,
        CertificateType NVARCHAR(20) NOT NULL,
        StudentId INT NOT NULL,
        StudentName NVARCHAR(200) NOT NULL,             -- as printed
        ParentName NVARCHAR(150) NULL,
        ClassName NVARCHAR(100) NULL,
        YearName NVARCHAR(50) NULL,
        AdmissionNo NVARCHAR(30) NULL,
        Dob DATE NULL,
        Gender NVARCHAR(10) NULL,
        Purpose NVARCHAR(200) NOT NULL,
        Conduct NVARCHAR(50) NULL,
        IssueDate DATE NOT NULL,
        CancelReason NVARCHAR(200) NULL,
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL   DEFAULT 0,
        CONSTRAINT  PK__CertificateIssue__Id    PRIMARY KEY (CertificateIssueId),
        CONSTRAINT  FK__CertificateIssue__User  FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId),
        CONSTRAINT UK__CertificateIssue UNIQUE (CertificateNo),
        CONSTRAINT CK__CertificateIssue__V CHECK (CertificateType IN (N'Bonafide', N'Conduct', N'Study')),
        CONSTRAINT FK__CertificateIssue__S FOREIGN KEY (StudentId) REFERENCES SchoolAcad.StudAdmnInfo(StudentId)
    )
END
GO

/*=========================================================================================================
  Student Type: Day Scholar / Hosteller (shown in Student Records, on ID cards and on the Dashboard).
  Kept in step with the hostel: a bed makes the student a Hosteller, vacating makes them a Day Scholar again.
============================================================================================================*/
IF COL_LENGTH(N'SchoolAcad.StudAdmnInfo', N'StudentType') IS NULL
    ALTER TABLE SchoolAcad.StudAdmnInfo ADD StudentType NVARCHAR(12) NOT NULL
        CONSTRAINT DF_StudAdmnInfo_StudentType DEFAULT N'Day Scholar'
        CONSTRAINT CK_StudAdmnInfo_StudentType CHECK (StudentType IN (N'Day Scholar', N'Hosteller'));
GO
