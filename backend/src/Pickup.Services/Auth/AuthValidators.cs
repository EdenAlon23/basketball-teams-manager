using FluentValidation;

using Pickup.Core.Dtos;
using Pickup.Core.Entities;

namespace Pickup.Services.Auth;

internal sealed class RegisterRequestValidator : AbstractValidator<RegisterRequest>
{
    public const int MinPasswordLength = 10;

    // The most common passwords; enough to block the obvious ones without a large dependency.
    private static readonly HashSet<string> CommonPasswords = new(StringComparer.OrdinalIgnoreCase)
    {
        "1234567890", "12345678910", "qwertyuiop", "password12", "password123", "1q2w3e4r5t",
        "qwerty1234", "iloveyou12", "abcdefghij", "0123456789", "1111111111", "aaaaaaaaaa", "basketball",
    };

    internal static bool IsCommon(string password) => CommonPasswords.Contains(password);

    public RegisterRequestValidator()
    {
        RuleFor(r => r.FullName).NotEmpty().MaximumLength(100);
        RuleFor(r => r.Email).NotEmpty().EmailAddress().MaximumLength(254);
        RuleFor(r => r.Consent).NotNull().WithMessage(PrivacyConsentValidator.Required).SetValidator(new PrivacyConsentValidator()!);
        RuleFor(r => r.Password)
            .NotEmpty()
            .MinimumLength(MinPasswordLength)
            .MaximumLength(128)
            .Must(p => !CommonPasswords.Contains(p)).WithMessage("Password is too common.");
    }
}

internal sealed class LoginRequestValidator : AbstractValidator<LoginRequest>
{
    public LoginRequestValidator()
    {
        RuleFor(r => r.Email).NotEmpty().MaximumLength(254);
        RuleFor(r => r.Password).NotEmpty().MaximumLength(128);
    }
}

internal sealed class TeamRegisterRequestValidator : AbstractValidator<TeamRegisterRequest>
{
    public const int MinUsernameLength = 3;
    public const int MaxUsernameLength = 32;

    // Letters (Hebrew included) and digits, with single spaces, dots, dashes or underscores between them.
    private static readonly System.Text.RegularExpressions.Regex UsernamePattern =
        new(@"^[\p{L}\p{N}]+([ ._-][\p{L}\p{N}]+)*$", System.Text.RegularExpressions.RegexOptions.Compiled, TimeSpan.FromMilliseconds(100));

    public TeamRegisterRequestValidator()
    {
        RuleFor(r => r.Username)
            .NotEmpty()
            .Must(u => u.Trim().Length is >= MinUsernameLength and <= MaxUsernameLength)
            .WithMessage($"Team name must be {MinUsernameLength}-{MaxUsernameLength} characters.")
            .Must(u => UsernamePattern.IsMatch(u.Trim()))
            .WithMessage("Use letters and digits only.");
        RuleFor(r => r.Consent).NotNull().WithMessage(PrivacyConsentValidator.Required).SetValidator(new PrivacyConsentValidator()!);
        RuleFor(r => r.Password)
            .NotEmpty()
            .MinimumLength(RegisterRequestValidator.MinPasswordLength)
            .MaximumLength(128)
            .Must(p => !RegisterRequestValidator.IsCommon(p)).WithMessage("Password is too common.");
        RuleFor(r => r.TeamName!)
            .Must(n => n.Trim().Length is >= MinUsernameLength and <= MaxUsernameLength && UsernamePattern.IsMatch(n.Trim()))
            .When(r => r.TeamName is not null)
            .WithMessage($"Team name must be {MinUsernameLength}-{MaxUsernameLength} letters and digits.");
        RuleFor(r => r.DisplayName!)
            .Must(n => n.Trim().Length is >= 2 and <= 40)
            .When(r => r.DisplayName is not null)
            .WithMessage("Name must be 2-40 characters.");
    }
}

internal sealed class TeamLoginRequestValidator : AbstractValidator<TeamLoginRequest>
{
    public TeamLoginRequestValidator()
    {
        RuleFor(r => r.Username).NotEmpty().MaximumLength(64);
        RuleFor(r => r.Password).NotEmpty().MaximumLength(128);
    }
}

internal sealed class InviteRegisterRequestValidator : AbstractValidator<InviteRegisterRequest>
{
    public const int MaxNameLength = 40;

    public InviteRegisterRequestValidator()
    {
        RuleFor(r => r.Token).NotEmpty().MaximumLength(200);
        RuleFor(r => r.DisplayName)
            .NotEmpty()
            .Must(n => n.Trim().Length is >= 2 and <= MaxNameLength)
            .WithMessage($"Name must be 2-{MaxNameLength} characters.");
        // Same rules as a team login: a profile signs in on the same screen with its username and password.
        RuleFor(r => new TeamRegisterRequest(r.Username, r.Password, null, null, r.Consent)).SetValidator(new TeamRegisterRequestValidator()).OverridePropertyName("profile");
    }
}

/// <summary>
/// A new account must have been shown the current privacy policy, and someone under 18 must say a parent or guardian
/// agreed. Checked on the server so an old or tampered client can't skip it.
/// </summary>
internal sealed class PrivacyConsentValidator : AbstractValidator<PrivacyConsent>
{
    public const string Required = "Accept the privacy policy to create an account.";

    public PrivacyConsentValidator()
    {
        RuleFor(c => c.PolicyVersion)
            .Equal(PrivacyPolicy.CurrentVersion)
            .WithMessage("The privacy policy changed. Reload the page and accept the current one.");
        RuleFor(c => c.GuardianConsent)
            .Equal(true)
            .When(c => !c.IsAdult)
            .WithMessage("Under 18, a parent or guardian must agree.");
    }
}
