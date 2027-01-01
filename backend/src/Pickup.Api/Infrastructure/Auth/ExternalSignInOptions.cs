namespace Pickup.Api.Infrastructure.Auth;

/// <summary>
/// Keys for Google, Apple and the mail service, all from environment variables. A method with missing keys is simply
/// off: the app hides its button and the endpoints refuse it.
/// </summary>
public sealed class ExternalSignInOptions
{
    public const string SectionName = "SignIn";

    /// <summary>The site's own address: Google and Apple send people back to it (it forwards /api to this server).</summary>
    public string PublicBaseUrl { get; init; } = string.Empty;

    public GoogleOptions Google { get; init; } = new();

    public AppleOptions Apple { get; init; } = new();

    public EmailOptions Email { get; init; } = new();

    public sealed class GoogleOptions
    {
        public string Authority { get; init; } = "https://accounts.google.com";
        public string ClientId { get; init; } = string.Empty;
        public string ClientSecret { get; init; } = string.Empty;
    }

    public sealed class AppleOptions
    {
        public string Authority { get; init; } = "https://appleid.apple.com";

        /// <summary>The Services ID.</summary>
        public string ClientId { get; init; } = string.Empty;
        public string TeamId { get; init; } = string.Empty;
        public string KeyId { get; init; } = string.Empty;

        /// <summary>The text of the .p8 file. Line breaks may be written as \n.</summary>
        public string PrivateKey { get; init; } = string.Empty;
    }

    public sealed class EmailOptions
    {
        public string BrevoApiKey { get; init; } = string.Empty;
        public string SenderEmail { get; init; } = string.Empty;
        public string SenderName { get; init; } = "פיקאפ כדורסל";

        /// <summary>Local development only: writes the message to the log instead of sending it.</summary>
        public bool LogOnly { get; init; }
    }
}
