using Npgsql;

namespace Pickup.Data.Persistence;

/// <summary>
/// Accepts both connection string styles: Npgsql's "Host=...;Password=..." and the postgres:// URL that Neon and
/// the Vercel integration hand out, so the URL can be pasted into the host's settings as is.
/// </summary>
public static class ConnectionStrings
{
    public static string Normalize(string value)
    {
        var trimmed = value.Trim();
        if (!trimmed.StartsWith("postgres://", StringComparison.OrdinalIgnoreCase) && !trimmed.StartsWith("postgresql://", StringComparison.OrdinalIgnoreCase))
        {
            return trimmed;
        }

        var uri = new Uri(trimmed);
        var userInfo = uri.UserInfo.Split(':', 2);
        var builder = new NpgsqlConnectionStringBuilder
        {
            Host = uri.Host,
            Port = uri.IsDefaultPort || uri.Port < 0 ? 5432 : uri.Port,
            Database = Uri.UnescapeDataString(uri.AbsolutePath.TrimStart('/')),
            Username = Uri.UnescapeDataString(userInfo[0]),
            Password = userInfo.Length > 1 ? Uri.UnescapeDataString(userInfo[1]) : null,
            // Neon only accepts TLS; never fall back to plain text even if the URL omits sslmode.
            SslMode = SslMode.Require,
        };
        return builder.ConnectionString;
    }
}
