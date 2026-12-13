using System.Security.Cryptography;

namespace UserDirectory.Api.Auth;

internal static class DevelopmentJwtKey
{
    public static string LoadOrCreate(string directory)
    {
        var path = Path.Combine(directory, ".development-jwt-key");
        if (File.Exists(path))
        {
            return File.ReadAllText(path).Trim();
        }

        Directory.CreateDirectory(directory);
        var temporaryPath = $"{path}.{Guid.NewGuid():N}.tmp";
        var key = Convert.ToBase64String(RandomNumberGenerator.GetBytes(64));
        try
        {
            var options = new FileStreamOptions { Mode = FileMode.CreateNew, Access = FileAccess.Write };
            if (!OperatingSystem.IsWindows())
            {
                options.UnixCreateMode = UnixFileMode.UserRead | UnixFileMode.UserWrite;
            }
            using (var writer = new StreamWriter(new FileStream(temporaryPath, options)))
            {
                writer.Write(key);
            }
            File.Move(temporaryPath, path);
            return key;
        }
        catch (IOException) when (File.Exists(path))
        {
            // Another backend process finished creating the key first.
            return File.ReadAllText(path).Trim();
        }
        finally
        {
            File.Delete(temporaryPath);
        }
    }
}
