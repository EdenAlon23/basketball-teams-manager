using FluentValidation;

using Pickup.Core.Abstractions;
using Pickup.Core.Dtos;
using Pickup.Core.Entities;
using Pickup.Core.Exceptions;
using Pickup.Services.Validation;

namespace Pickup.Services.Auth;

/// <summary>The signed-in person's own ways in: what is linked, a password, removing one. Never the last one.</summary>
public interface ISignInMethodsService
{
    Task<SignInMethodsDto> GetAsync(Guid userId, CancellationToken ct);

    /// <summary>Signs every other device out and returns a fresh session for this one.</summary>
    Task<AuthResult> SetPasswordAsync(Guid userId, SetPasswordRequest request, string? attemptSecret, string? ipAddress, CancellationToken ct);

    Task<SignInMethodsDto> RemoveAsync(Guid userId, SignInProvider provider, RemoveSignInMethodRequest request, string? attemptSecret, CancellationToken ct);
}

internal sealed class SignInMethodsService(
    IUserRepository users,
    IRefreshTokenRepository refreshTokens,
    IUnitOfWork unitOfWork,
    IPasswordHasher passwordHasher,
    IReauthentication reauthentication,
    ISessionIssuer sessions,
    IValidator<SetPasswordRequest> passwordValidator,
    IClock clock) : ISignInMethodsService
{
    public async Task<SignInMethodsDto> GetAsync(Guid userId, CancellationToken ct) => ToDto(await RequireUserAsync(userId, ct));

    public async Task<AuthResult> SetPasswordAsync(Guid userId, SetPasswordRequest request, string? attemptSecret, string? ipAddress, CancellationToken ct)
    {
        await passwordValidator.EnsureValidAsync(request, ct);
        var user = await RequireUserAsync(userId, ct);
        await reauthentication.EnsureAsync(user, request.CurrentPassword, attemptSecret, ct);
        if (user.Username is null)
        {
            if (string.IsNullOrWhiteSpace(request.Username))
            {
                throw new RequestValidationException(new Dictionary<string, string[]> { ["username"] = ["Choose a username."] });
            }

            var username = AuthService.NormalizeUsername(request.Username);
            if (await users.UsernameExistsAsync(username, ct))
            {
                throw new ConflictException("This username is already taken.");
            }

            user.Username = username;
        }

        var now = clock.UtcNow;
        user.PasswordHash = passwordHasher.Hash(request.NewPassword);
        user.CredentialsVersion++;
        user.FailedLoginCount = 0;
        user.LockoutEndUtc = null;
        await refreshTokens.RevokeAllForUserAsync(user.Id, now, ct);
        var result = sessions.Issue(user, ipAddress, now, out _);
        await unitOfWork.SaveChangesAsync(ct);
        return result;
    }

    public async Task<SignInMethodsDto> RemoveAsync(Guid userId, SignInProvider provider, RemoveSignInMethodRequest request, string? attemptSecret, CancellationToken ct)
    {
        var user = await RequireUserAsync(userId, ct);
        await reauthentication.EnsureAsync(user, request.Password, attemptSecret, ct);
        if (provider == SignInProvider.Email)
        {
            user.Email = null;
            user.EmailVerifiedAt = null;
        }
        else if (user.ExternalLogins.FirstOrDefault(l => l.Provider == provider) is { } login)
        {
            user.ExternalLogins.Remove(login);
            users.Remove(login);
        }

        if (!HasWayIn(user))
        {
            // Nothing is saved: the change is dropped with this request's context.
            throw new InvalidStateException("This is the only way into the account. Add another one first.");
        }

        await unitOfWork.SaveChangesAsync(ct);
        return ToDto(user);
    }

    private static bool HasWayIn(User user) =>
        (user.HasPassword && (user.Username is not null || user.Email is not null)) || user.EmailVerifiedAt is not null || user.ExternalLogins.Count > 0;

    private static SignInMethodsDto ToDto(User user) => new(
        user.Username, user.HasPassword, user.Email, user.EmailVerifiedAt is not null,
        [.. user.ExternalLogins.OrderBy(l => l.Provider).Select(l => new LinkedAccountDto(l.Provider, l.Email, l.CreatedAt))]);

    private async Task<User> RequireUserAsync(Guid userId, CancellationToken ct) =>
        await users.GetByIdAsync(userId, ct) ?? throw new NotFoundException(nameof(User), userId);
}
