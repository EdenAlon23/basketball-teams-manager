using Microsoft.Extensions.Options;

using Pickup.Core.Abstractions;

namespace Pickup.Api.Infrastructure.Auth;

/// <summary>
/// Sends mail through Brevo's HTTP API. Not SMTP: Render's free plan blocks the SMTP ports. Behind IEmailSender, so
/// another service means one new class.
/// </summary>
internal sealed partial class BrevoEmailSender(HttpClient http, IOptions<ExternalSignInOptions> options, IHostEnvironment environment, ILogger<BrevoEmailSender> logger) : IEmailSender
{
    private readonly ExternalSignInOptions.EmailOptions _options = options.Value.Email;

    public bool IsConfigured => LogOnly || _options is { BrevoApiKey.Length: > 0, SenderEmail.Length: > 0 };

    private bool LogOnly => _options.LogOnly && environment.IsDevelopment();

    public async Task<bool> SendAsync(string to, string subject, string text, string html, CancellationToken ct)
    {
        if (LogOnly)
        {
            LogMessage(logger, text);
            return true;
        }

        using var request = new HttpRequestMessage(HttpMethod.Post, "https://api.brevo.com/v3/smtp/email")
        {
            Content = JsonContent.Create(new
            {
                sender = new { name = _options.SenderName, email = _options.SenderEmail },
                to = new[] { new { email = to } },
                subject,
                textContent = text,
                htmlContent = html,
            }),
        };
        request.Headers.Add("api-key", _options.BrevoApiKey);
        try
        {
            using var response = await http.SendAsync(request, ct);
            if (response.IsSuccessStatusCode)
            {
                return true;
            }

            LogFailed(logger, response.StatusCode.ToString());
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException && !ct.IsCancellationRequested)
        {
            LogFailed(logger, e.GetType().Name);
        }

        return false;
    }

    [LoggerMessage(Level = LogLevel.Information, Message = "Development mail (not sent): {Text}")]
    private static partial void LogMessage(ILogger logger, string text);

    // Never the address or the code: only why it failed.
    [LoggerMessage(Level = LogLevel.Error, Message = "The mail service refused a sign-in code: {Reason}")]
    private static partial void LogFailed(ILogger logger, string reason);
}
