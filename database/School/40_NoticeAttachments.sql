/*=========================================================================================================
  Notice attachments (approved 2026-12-18, "User Suggestions – Additional Features", item 1).
    Files uploaded on the Circular Management and Announcement Management screens: PDF, images, Word, Excel,
    PowerPoint, text / CSV; up to 10 MB each, any number per circular or announcement.
    The file itself is stored by the API under Storage:UploadRoot/<SchoolCode>/notices/<type>/...; FilePath is that
    relative path. Removing a file marks the row inactive (the API deletes the file on disk).
    The older Circular.AttachmentPath (a typed link) is kept as it is.
============================================================================================================*/
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

IF OBJECT_ID(N'SchoolAcad.NoticeAttachment', N'U') IS NULL
    CREATE TABLE SchoolAcad.NoticeAttachment
    (
        NoticeAttachmentId  INT             NOT NULL   IDENTITY(1,1),
        NoticeType          NVARCHAR(20)    NOT NULL,   -- Circular / Announcement
        NoticeId            INT             NOT NULL,   -- CircularId or AnnouncementId
        FileName            NVARCHAR(255)   NOT NULL,
        FilePath            NVARCHAR(500)   NOT NULL,
        ContentType         NVARCHAR(120)   NOT NULL,
        SizeBytes           INT             NOT NULL,
        IsActive            BIT             NOT NULL   DEFAULT 1,
        CreatedUserId       SMALLINT        NOT NULL,
        CreatedDateTime     DATETIME        NOT NULL   DEFAULT GETDATE(),
        ModifiedUserId      SMALLINT        NULL,
        ModifiedDateTime    DATETIME        NULL,
        LoginId             BIGINT          NOT NULL   DEFAULT 0,
        CONSTRAINT  PK__NoticeAttachment__Id      PRIMARY KEY (NoticeAttachmentId),
        CONSTRAINT  CK__NoticeAttachment__Values  CHECK (NoticeType IN (N'Circular', N'Announcement') AND SizeBytes BETWEEN 1 AND 10485760),
        CONSTRAINT  FK__NoticeAttachment__User    FOREIGN KEY (CreatedUserId) REFERENCES HR.Users(UserId)
    );
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX__NoticeAttachment__Notice' AND object_id = OBJECT_ID(N'SchoolAcad.NoticeAttachment'))
    CREATE NONCLUSTERED INDEX IX__NoticeAttachment__Notice ON SchoolAcad.NoticeAttachment (NoticeType, NoticeId) WHERE IsActive = 1;
GO

/*------------------------------------------------------------------------------------------- fetch */
IF OBJECT_ID(N'SchoolAcad.FetchNoticeAttachment', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.FetchNoticeAttachment AS SELECT 1'
GO
/* The files of one notice, of every notice of a type (NoticeId NULL), or one file (NoticeAttachmentId). */
ALTER PROCEDURE [SchoolAcad].[FetchNoticeAttachment]
(
    @NoticeType NVARCHAR(20) = NULL, @NoticeId INT = NULL, @NoticeAttachmentId INT = NULL
)
AS
BEGIN
    SET NOCOUNT ON;
    SELECT A.NoticeAttachmentId, A.NoticeType, A.NoticeId, A.FileName, A.FilePath, A.ContentType, A.SizeBytes, A.CreatedDateTime,
           U.UserName AS CreatedByName
    FROM SchoolAcad.NoticeAttachment A
    LEFT JOIN HR.Users U ON U.UserId = A.CreatedUserId
    WHERE A.IsActive = 1
      AND (@NoticeAttachmentId IS NULL OR A.NoticeAttachmentId = @NoticeAttachmentId)
      AND (@NoticeType IS NULL OR A.NoticeType = @NoticeType)
      AND (@NoticeId IS NULL OR A.NoticeId = @NoticeId)
    ORDER BY A.NoticeId, A.NoticeAttachmentId;
    SET NOCOUNT OFF;
END
GO

/*------------------------------------------------------------------------------------------- merge */
IF OBJECT_ID(N'SchoolAcad.MergeNoticeAttachment', N'P') IS NULL
    EXEC sp_executesql N'CREATE PROCEDURE SchoolAcad.MergeNoticeAttachment AS SELECT 1'
GO
/* Adds a file to a circular / announcement, or (Remove = 1) removes one; OldFilePath returns the file to delete on disk. */
ALTER PROCEDURE [SchoolAcad].[MergeNoticeAttachment]
(
      @NoticeAttachmentId INT = NULL, @Remove BIT = 0, @NoticeType NVARCHAR(20) = NULL, @NoticeId INT = NULL
    , @FileName NVARCHAR(255) = NULL, @FilePath NVARCHAR(500) = NULL, @ContentType NVARCHAR(120) = NULL, @SizeBytes INT = NULL
    , @CreatedUserId SMALLINT, @LoginId BIGINT = 0, @OldFilePath NVARCHAR(500) = NULL OUTPUT, @Result NVARCHAR(350) = '' OUTPUT
)
AS
BEGIN
    SET NOCOUNT ON;
    IF @Remove = 1
    BEGIN
        SELECT @OldFilePath = FilePath FROM SchoolAcad.NoticeAttachment WHERE NoticeAttachmentId = @NoticeAttachmentId AND IsActive = 1;
        IF @OldFilePath IS NULL BEGIN SET @Result = 'File not found.'; RETURN 1; END
        UPDATE SchoolAcad.NoticeAttachment SET IsActive = 0, ModifiedUserId = @CreatedUserId, ModifiedDateTime = GETDATE(), LoginId = @LoginId
        WHERE NoticeAttachmentId = @NoticeAttachmentId;
        SET @Result = 'File removed.';
        RETURN 0;
    END
    IF ISNULL(@NoticeType, N'') NOT IN (N'Circular', N'Announcement') BEGIN SET @Result = 'Unknown notice type.'; RETURN 1; END
    IF (@NoticeType = N'Circular' AND NOT EXISTS (SELECT 1 FROM SchoolAcad.Circular WHERE CircularId = @NoticeId))
       OR (@NoticeType = N'Announcement' AND NOT EXISTS (SELECT 1 FROM SchoolAcad.Announcement WHERE AnnouncementId = @NoticeId))
    BEGIN SET @Result = 'The circular or announcement was not found. Save it first.'; RETURN 1; END
    IF ISNULL(@SizeBytes, 0) NOT BETWEEN 1 AND 10485760 BEGIN SET @Result = 'The file must be 10 MB or smaller.'; RETURN 1; END
    IF ISNULL(@FilePath, N'') = N'' OR ISNULL(@FileName, N'') = N'' BEGIN SET @Result = 'The file was not stored.'; RETURN 1; END
    IF (SELECT COUNT(1) FROM SchoolAcad.NoticeAttachment WHERE NoticeType = @NoticeType AND NoticeId = @NoticeId AND IsActive = 1) >= 10
    BEGIN SET @Result = 'Up to 10 files can be attached. Remove one first.'; RETURN 1; END
    INSERT INTO SchoolAcad.NoticeAttachment (NoticeType, NoticeId, FileName, FilePath, ContentType, SizeBytes, CreatedUserId, LoginId)
    VALUES (@NoticeType, @NoticeId, LEFT(@FileName, 255), @FilePath, LEFT(@ContentType, 120), @SizeBytes, @CreatedUserId, @LoginId);
    SET @NoticeAttachmentId = SCOPE_IDENTITY();
    SET @Result = 'File attached.';
    SET NOCOUNT OFF;
    RETURN 0;
END
GO
