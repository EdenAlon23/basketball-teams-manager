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
        var trimmed = Clean(value);
        if (!trimmed.StartsWith("postgres://", StringComparison.OrdinalIgnoreCase) && !trimmed.StartsWith("postgresql://", StringComparison.OrdinalIgnoreCase))
        {
            // Parse here so a bad value fails at startup with a clear message that never echoes the password.
            try
            {
                return new NpgsqlConnectionStringBuilder(trimmed).ConnectionString;
            }
            catch (ArgumentException)
            {
                throw new InvalidOperationException(
                    "ConnectionStrings:Default is not a valid connection string. Paste either the postgresql:// URL or Host=...;Database=...;Username=...;Password=... without quotes. "
                    + Describe(value));
            }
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
            // Neon only accepts TLS: require it unless the URL explicitly says otherwise (a local database).
            SslMode = SslModeFrom(uri.Query) ?? SslMode.Require,
        };
        return builder.ConnectionString;
    }

    /// <summary>
    /// Copying from a dashboard often brings extra wrapping: surrounding quotes, a "psql" prefix, a trailing
    /// newline, or the whole C# assignment. Strip what is clearly not part of the value.
    /// </summary>
    private static string Clean(string value)
    {
        // A value wrapped over several lines (or pasted from a multi-line snippet) is one string.
        var s = string.Concat(value.Split('\n').Select(line => line.Trim()));

        // A whole code line such as: var connString = "Host=...;...";  -> keep what is inside the quotes.
        var firstQuote = s.IndexOf('"', StringComparison.Ordinal);
        var lastQuote = s.LastIndexOf('"');
        if (firstQuote >= 0 && lastQuote > firstQuote && !s.StartsWith('"'))
        {
            s = s[(firstQuote + 1)..lastQuote];
        }

        if (s.StartsWith("psql ", StringComparison.OrdinalIgnoreCase))
        {
            s = s[5..].Trim();
        }

        while (s.Length >= 2 && (s[0] is '\'' or '"' or '`') && s[^1] == s[0])
        {
            s = s[1..^1].Trim();
        }

        return s;
    }

    /// <summary>
    /// A shape of the value that is safe to log: its length, line count, how it starts (only when it starts with a
    /// known non-secret prefix) and the key names it holds. Never any value text, so the password cannot leak.
    /// </summary>
    public static string Describe(string value)
    {
        var lines = value.Split('\n').Length;
        var trimmed = value.Trim();
        string[] knownPrefixes = ["postgres://", "postgresql://", "host=", "server=", "psql", "\"", "'", "data source="];
        var prefix = knownPrefixes.FirstOrDefault(p => trimmed.StartsWith(p, StringComparison.OrdinalIgnoreCase)) ?? "(other)";
        var keys = trimmed.Split(';', StringSplitOptions.RemoveEmptyEntries)
            .Select(part => part.Split('=', 2))
            .Where(kv => kv.Length == 2 && kv[0].Trim().Length is > 0 and <= 24 && kv[0].Trim().All(c => char.IsLetter(c) || c == ' '))
            .Select(kv => kv[0].Trim());
        return $"Shape: length={value.Length}, lines={lines}, starts with {prefix}, keys=[{string.Join(",", keys)}].";
    }

    private static SslMode? SslModeFrom(string query)
    {
        foreach (var pair in query.TrimStart('?').Split('&', StringSplitOptions.RemoveEmptyEntries))
        {
            var parts = pair.Split('=', 2);
            if (parts.Length == 2 && parts[0].Equals("sslmode", StringComparison.OrdinalIgnoreCase)
                && Enum.TryParse<SslMode>(parts[1].Replace("-", string.Empty, StringComparison.Ordinal), ignoreCase: true, out var mode))
            {
                return mode;
            }
        }

        return null;
    }
}
