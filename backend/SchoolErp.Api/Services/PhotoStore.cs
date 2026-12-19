namespace SchoolErp.Api.Services;

/// <summary>
/// Student and staff photos on disk, outside wwwroot so they are only served through the API (signed-in users):
///   {Storage:UploadRoot}/{SchoolCode}/{students|staff}/{id}-{ticks}.jpg
/// The database keeps the relative path ("students/11-638….jpg"). Default root: App_Data/uploads under the API.
/// </summary>
public class PhotoStore(IConfiguration config, IWebHostEnvironment env)
{
    public const int MinBytes = 30 * 1024;           // same limits as CK_StudAdmnInfo_PhotoSize
    public const int MaxBytes = 2 * 1024 * 1024;

    private string Root
    {
        get
        {
            var r = config["Storage:UploadRoot"];
            if (string.IsNullOrWhiteSpace(r)) return Path.Combine(env.ContentRootPath, "App_Data", "uploads");
            return Path.IsPathRooted(r) ? r : Path.Combine(env.ContentRootPath, r);
        }
    }

    private static string Safe(string s) => string.Concat(s.Where(c => char.IsLetterOrDigit(c) || c is '-' or '_'));

    /// <summary>JPEG or PNG from the first bytes, or null.</summary>
    public static string? Sniff(byte[] b)
    {
        if (b.Length > 3 && b[0] == 0xFF && b[1] == 0xD8 && b[2] == 0xFF) return "image/jpeg";
        if (b.Length > 8 && b[0] == 0x89 && b[1] == 0x50 && b[2] == 0x4E && b[3] == 0x47) return "image/png";
        return null;
    }

    /// <summary>Student documents: PDF, JPEG or PNG from the first bytes, or null.</summary>
    public static string? SniffDocument(byte[] b)
        => b.Length > 4 && b[0] == 0x25 && b[1] == 0x50 && b[2] == 0x44 && b[3] == 0x46 ? "application/pdf" : Sniff(b);   // %PDF

    public const int MaxDocumentBytes = 5 * 1024 * 1024;

    private static string Ext(string contentType) => contentType switch
    {
        "image/png" => ".png",
        "application/pdf" => ".pdf",
        _ => ".jpg",
    };

    /// <summary>A student document: documents/{studentId}/{typeId}-{ticks}.pdf</summary>
    public async Task<string> SaveDocumentAsync(string schoolCode, int studentId, int documentTypeId, byte[] bytes, string contentType)
    {
        var rel = $"documents/{studentId}/{documentTypeId}-{DateTime.UtcNow.Ticks}{Ext(contentType)}";
        var full = Path.Combine(Root, Safe(schoolCode), rel);
        Directory.CreateDirectory(Path.GetDirectoryName(full)!);
        await File.WriteAllBytesAsync(full, bytes);
        return rel;
    }

    /// <summary>Folder (in place of a school code) for the vendor console's files: AMC receipts and invoice copies.</summary>
    public const string VendorArea = "_vendor";

    /// <summary>A vendor console file: _vendor/amc/{schoolCode}/{amcId}-{ticks}.pdf (read back with Find(VendorArea, rel)).</summary>
    public async Task<string> SaveVendorFileAsync(string schoolCode, int amcId, byte[] bytes, string contentType)
    {
        var rel = $"amc/{Safe(schoolCode)}/{amcId}-{DateTime.UtcNow.Ticks}{Ext(contentType)}";
        var full = Path.Combine(Root, VendorArea, rel);
        Directory.CreateDirectory(Path.GetDirectoryName(full)!);
        await File.WriteAllBytesAsync(full, bytes);
        return rel;
    }

    public async Task<string> SaveAsync(string schoolCode, string kind, int id, byte[] bytes, string contentType)
    {
        var rel = $"{Safe(kind)}/{id}-{DateTime.UtcNow.Ticks}{Ext(contentType)}";
        var full = Path.Combine(Root, Safe(schoolCode), rel);
        Directory.CreateDirectory(Path.GetDirectoryName(full)!);
        await File.WriteAllBytesAsync(full, bytes);
        return rel;
    }

    public const int MaxNoticeFileBytes = 10 * 1024 * 1024;

    /// <summary>File types allowed on circulars and announcements: extension -> (content type, check of the first bytes).</summary>
    private static readonly Dictionary<string, (string Type, Func<byte[], bool> Ok)> NoticeTypes = new(StringComparer.OrdinalIgnoreCase)
    {
        [".pdf"] = ("application/pdf", b => b.Length > 4 && b[0] == 0x25 && b[1] == 0x50 && b[2] == 0x44 && b[3] == 0x46),
        [".jpg"] = ("image/jpeg", b => Sniff(b) == "image/jpeg"),
        [".jpeg"] = ("image/jpeg", b => Sniff(b) == "image/jpeg"),
        [".png"] = ("image/png", b => Sniff(b) == "image/png"),
        [".gif"] = ("image/gif", b => b.Length > 6 && b[0] == 0x47 && b[1] == 0x49 && b[2] == 0x46 && b[3] == 0x38),
        [".webp"] = ("image/webp", b => b.Length > 12 && b[0] == 0x52 && b[1] == 0x49 && b[2] == 0x46 && b[3] == 0x46 && b[8] == 0x57 && b[9] == 0x45 && b[10] == 0x42 && b[11] == 0x50),
        [".docx"] = ("application/vnd.openxmlformats-officedocument.wordprocessingml.document", IsZip),
        [".xlsx"] = ("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", IsZip),
        [".pptx"] = ("application/vnd.openxmlformats-officedocument.presentationml.presentation", IsZip),
        [".doc"] = ("application/msword", IsOle),
        [".xls"] = ("application/vnd.ms-excel", IsOle),
        [".ppt"] = ("application/vnd.ms-powerpoint", IsOle),
        [".txt"] = ("text/plain", IsText),
        [".csv"] = ("text/csv", IsText),
    };
    private static bool IsZip(byte[] b) => b.Length > 4 && b[0] == 0x50 && b[1] == 0x4B && b[2] == 0x03 && b[3] == 0x04;
    private static bool IsOle(byte[] b) => b.Length > 8 && b[0] == 0xD0 && b[1] == 0xCF && b[2] == 0x11 && b[3] == 0xE0;
    private static bool IsText(byte[] b) => !b.Take(8192).Contains((byte)0);

    /// <summary>The allowed extensions, for messages.</summary>
    public const string NoticeTypesText = "PDF, JPG, PNG, GIF, WEBP, Word (DOC/DOCX), Excel (XLS/XLSX), PowerPoint (PPT/PPTX), TXT or CSV";

    /// <summary>Checks a circular / announcement file: (extension, content type) or null when the name and the contents do not agree.</summary>
    public static (string Ext, string Type)? CheckNoticeFile(string fileName, byte[] bytes)
    {
        var ext = Path.GetExtension(fileName ?? "").ToLowerInvariant();
        return NoticeTypes.TryGetValue(ext, out var t) && t.Ok(bytes) ? (ext == ".jpeg" ? ".jpg" : ext, t.Type) : null;
    }

    /// <summary>A circular / announcement file: notices/{circular|announcement}/{noticeId}-{ticks}{ext}</summary>
    public async Task<string> SaveNoticeFileAsync(string schoolCode, string noticeType, int noticeId, byte[] bytes, string ext)
    {
        var rel = $"notices/{Safe(noticeType).ToLowerInvariant()}/{noticeId}-{DateTime.UtcNow.Ticks}{ext}";
        var full = Path.Combine(Root, Safe(schoolCode), rel);
        Directory.CreateDirectory(Path.GetDirectoryName(full)!);
        await File.WriteAllBytesAsync(full, bytes);
        return rel;
    }

    /// <summary>The full path of a stored photo, or null when the path is missing, unsafe or the file is gone.</summary>
    public string? Find(string schoolCode, string? rel)
    {
        if (string.IsNullOrWhiteSpace(rel) || rel.Contains("..") || Path.IsPathRooted(rel)) return null;
        var baseDir = Path.GetFullPath(Path.Combine(Root, Safe(schoolCode)));
        var full = Path.GetFullPath(Path.Combine(baseDir, rel));
        return full.StartsWith(baseDir, StringComparison.OrdinalIgnoreCase) && File.Exists(full) ? full : null;
    }

    public void Delete(string schoolCode, string? rel)
    {
        if (Find(schoolCode, rel) is { } full) { try { File.Delete(full); } catch (IOException) { /* in use: leave it */ } }
    }
}
