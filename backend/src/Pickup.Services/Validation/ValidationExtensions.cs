using FluentValidation;

using Pickup.Core.Exceptions;

namespace Pickup.Services.Validation;

internal static class ValidationExtensions
{
    /// <summary>Runs the validator and converts failures to the Core exception the API maps to 400.</summary>
    public static async Task EnsureValidAsync<T>(this IValidator<T> validator, T instance, CancellationToken ct)
    {
        var result = await validator.ValidateAsync(instance, ct);
        if (!result.IsValid)
        {
            var errors = result.Errors
                .GroupBy(e => char.ToLowerInvariant(e.PropertyName[0]) + e.PropertyName[1..])
                .ToDictionary(g => g.Key, g => g.Select(e => e.ErrorMessage).Distinct().ToArray());
            throw new RequestValidationException(errors);
        }
    }
}
