using FluentValidation;

using Pickup.Core.Dtos;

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

    public RegisterRequestValidator()
    {
        RuleFor(r => r.FullName).NotEmpty().MaximumLength(100);
        RuleFor(r => r.Email).NotEmpty().EmailAddress().MaximumLength(254);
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
