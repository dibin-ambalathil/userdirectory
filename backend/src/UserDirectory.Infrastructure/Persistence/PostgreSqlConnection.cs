using Npgsql;

namespace UserDirectory.Infrastructure.Persistence;

internal static class PostgreSqlConnection
{
    public static string Normalize(string value)
    {
        if (!value.StartsWith("postgresql://", StringComparison.OrdinalIgnoreCase)
            && !value.StartsWith("postgres://", StringComparison.OrdinalIgnoreCase))
        {
            return value;
        }

        if (!Uri.TryCreate(value, UriKind.Absolute, out var uri) || string.IsNullOrEmpty(uri.Host)
            || uri.AbsolutePath.Length < 2 || string.IsNullOrEmpty(uri.UserInfo))
        {
            throw new InvalidOperationException("The PostgreSQL connection URI must contain a host, database, and credentials.");
        }

        var credentials = uri.UserInfo.Split(':', 2);
        if (credentials.Length != 2 || credentials.Any(string.IsNullOrEmpty) || !string.IsNullOrEmpty(uri.Fragment))
        {
            throw new InvalidOperationException("The PostgreSQL connection URI must contain a username and password.");
        }

        var connection = new NpgsqlConnectionStringBuilder
        {
            Host = uri.IdnHost,
            Port = uri.Port == -1 ? 5432 : uri.Port,
            Database = Uri.UnescapeDataString(uri.AbsolutePath[1..]),
            Username = Uri.UnescapeDataString(credentials[0]),
            Password = Uri.UnescapeDataString(credentials[1]),
            SslMode = SslMode.VerifyFull
        };

        foreach (var parameter in uri.Query.TrimStart('?').Split('&', StringSplitOptions.RemoveEmptyEntries))
        {
            switch (parameter.ToLowerInvariant())
            {
                case "sslmode=require":
                case "sslmode=verify-full":
                    break; // Verify the certificate and hostname even for Neon URIs that say require.
                case "channel_binding=require":
                    connection.ChannelBinding = ChannelBinding.Require;
                    break;
                case "channel_binding=prefer":
                    connection.ChannelBinding = ChannelBinding.Prefer;
                    break;
                default:
                    throw new InvalidOperationException("The PostgreSQL connection URI contains an unsupported query option. Use an Npgsql connection string to specify custom options.");
            }
        }

        return connection.ConnectionString;
    }
}
