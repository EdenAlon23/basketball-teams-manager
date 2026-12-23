using Pickup.Core.Abstractions;
using Pickup.Core.Entities;
using Pickup.Core.Exceptions;

namespace Pickup.Services.Auth;

/// <summary>
/// "Is it still you?" before changing how an account is opened, or deleting it. A stolen access token or a phone left
/// open is not enough.
/// </summary>
internal interface IReauthentication
{
    /// <summary>
    /// The account's password; or, when it has none, a Google/Apple/e-mail confirmation made in this browser in the
    /// last few minutes. A wrong password is a 400 on the password field, not a 401: a 401 would sign the phone out.
    /// </summary>
    Task EnsureAsync(User user, string? password, string? attemptSecret, CancellationToken ct);
}

internal sealed class Reauthentication(ISignInAttemptRepository attempts, IPasswordHasher passwordHasher, ISecretTokenFactory tokenFactory, IClock clock) : IReauthentication
{
    public async Task EnsureAsync(User user, string? password, string? attemptSecret, CancellationToken ct)
    {
        if (user.HasPassword)
        {
            if (string.IsNullOrEmpty(password) || password.Length > 128 || !passwordHasher.Verify(password, user.PasswordHash))
            {
                throw new RequestValidationException(new Dictionary<string, string[]> { ["password"] = ["The password is wrong."] });
            }

            return;
        }

        var attempt = string.IsNullOrEmpty(attemptSecret) ? null : await attempts.GetByHashAsync(tokenFactory.Hash(attemptSecret), ct);
        if (attempt is not { Purpose: SignInPurpose.Confirm, VerifiedAt: not null } || attempt.UserId != user.Id || attempt.CredentialsVersion != user.CredentialsVersion || !attempt.IsLive(clock.UtcNow))
        {
            throw new RequestValidationException(new Dictionary<string, string[]> { ["confirm"] = ["Confirm it is you first."] });
        }

        // A linked account of someone else also reaches "verified"; only one of this user's own ways in counts.
        var own = attempt.Provider == SignInProvider.Email
            ? user.EmailVerifiedAt is not null && attempt.Email == user.Email
            : user.ExternalLogins.Any(l => l.Provider == attempt.Provider && l.Subject == attempt.Subject);
        if (!own)
        {
            throw new RequestValidationException(new Dictionary<string, string[]> { ["confirm"] = ["Confirm it is you first."] });
        }
    }
}
