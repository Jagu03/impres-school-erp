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
