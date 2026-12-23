namespace Pickup.Core.Exceptions;

/// <summary>Base type for expected business failures. The API maps each subtype to an HTTP status.</summary>
public abstract class DomainException(string message) : Exception(message);

public sealed class NotFoundException(string entity, object key)
    : DomainException($"{entity} '{key}' was not found.");

public sealed class ConflictException(string message) : DomainException(message);

public sealed class AuthenticationFailedException(string message = "Invalid credentials.") : DomainException(message);

public sealed class AccountLockedException(DateTimeOffset until) : DomainException("Account is temporarily locked.")
{
    public DateTimeOffset Until { get; } = until;
}

public sealed class ForbiddenException(string message = "You do not have access to this resource.") : DomainException(message);

/// <summary>Asked for too often (e.g. sign-in codes to one address).</summary>
public sealed class TooManyRequestsException(string message) : DomainException(message);

/// <summary>The action is valid in general but not in the current state (e.g. editing a closed season).</summary>
public sealed class InvalidStateException(string message) : DomainException(message);

public sealed class RequestValidationException(IReadOnlyDictionary<string, string[]> errors)
    : DomainException("One or more validation errors occurred.")
{
    public IReadOnlyDictionary<string, string[]> Errors { get; } = errors;
}
