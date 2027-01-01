using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

using Pickup.Core.Exceptions;

namespace Pickup.Api.Infrastructure;

/// <summary>
/// Turns exceptions into RFC 9457 Problem Details. Domain exceptions map to 4xx with their message;
/// anything else is a 500 with a generic title, so stack traces and internals never leak.
/// </summary>
internal sealed partial class GlobalExceptionHandler(IProblemDetailsService problemDetailsService, ILogger<GlobalExceptionHandler> logger) : IExceptionHandler
{
    public async ValueTask<bool> TryHandleAsync(HttpContext httpContext, Exception exception, CancellationToken cancellationToken)
    {
        var (status, title) = exception switch
        {
            RequestValidationException => (StatusCodes.Status400BadRequest, exception.Message),
            AuthenticationFailedException => (StatusCodes.Status401Unauthorized, exception.Message),
            ForbiddenException => (StatusCodes.Status403Forbidden, exception.Message),
            NotFoundException => (StatusCodes.Status404NotFound, exception.Message),
            ConflictException => (StatusCodes.Status409Conflict, exception.Message),
            DbUpdateConcurrencyException => (StatusCodes.Status409Conflict, "Someone else changed this at the same time. Reload and try again."),
            // A unique key two requests raced for (a double tap, two approvals at once): the first one won.
            DbUpdateException { InnerException: Npgsql.PostgresException { SqlState: Npgsql.PostgresErrorCodes.UniqueViolation } } =>
                (StatusCodes.Status409Conflict, "This was just saved by another request. Reload and try again."),
            InvalidStateException => (StatusCodes.Status422UnprocessableEntity, exception.Message),
            TooManyRequestsException => (StatusCodes.Status429TooManyRequests, exception.Message),
            AccountLockedException => (StatusCodes.Status423Locked, exception.Message),
            _ => (StatusCodes.Status500InternalServerError, "An unexpected error occurred."),
        };

        if (status == StatusCodes.Status500InternalServerError)
        {
            LogUnhandled(logger, exception, httpContext.TraceIdentifier);
        }

        var problem = new ProblemDetails { Status = status, Title = title };
        problem.Extensions["traceId"] = httpContext.TraceIdentifier;
        if (exception is RequestValidationException validation)
        {
            problem.Extensions["errors"] = validation.Errors;
        }

        if (exception is AccountLockedException locked)
        {
            problem.Extensions["lockedUntil"] = locked.Until;
        }

        httpContext.Response.StatusCode = status;
        return await problemDetailsService.TryWriteAsync(new ProblemDetailsContext { HttpContext = httpContext, Exception = exception, ProblemDetails = problem });
    }

    [LoggerMessage(Level = LogLevel.Error, Message = "Unhandled exception (traceId {TraceId})")]
    private static partial void LogUnhandled(ILogger logger, Exception exception, string traceId);
}
