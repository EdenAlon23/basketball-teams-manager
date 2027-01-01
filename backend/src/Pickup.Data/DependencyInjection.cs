using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

using Pickup.Core.Abstractions;
using Pickup.Data.Persistence;
using Pickup.Data.Repositories;

namespace Pickup.Data;

public static class DependencyInjection
{
    public static IServiceCollection AddPickupData(this IServiceCollection services, string? connectionString)
    {
        if (string.IsNullOrWhiteSpace(connectionString))
        {
            throw new InvalidOperationException("ConnectionStrings:Default is not configured.");
        }

        connectionString = ConnectionStrings.Normalize(connectionString);

        // Retry on transient failures: Neon suspends idle databases and the first connection can time out.
        services.AddDbContext<PickupDbContext>(o => o.UseNpgsql(connectionString, npgsql => npgsql.EnableRetryOnFailure(3)));
        services.AddScoped<IUnitOfWork>(sp => sp.GetRequiredService<PickupDbContext>());
        services.AddScoped<IUserRepository, UserRepository>();
        services.AddScoped<ISignInAttemptRepository, SignInAttemptRepository>();
        services.AddScoped<IAccountRepository, AccountRepository>();
        services.AddScoped<IRefreshTokenRepository, RefreshTokenRepository>();
        services.AddScoped<IWorkspaceRepository, WorkspaceRepository>();
        services.AddScoped<IGameRecorderRepository, GameRecorderRepository>();
        services.AddScoped<IRsvpRepository, RsvpRepository>();
        services.AddScoped<IOrganizationRepository, OrganizationRepository>();
        services.AddScoped<IPeopleRepository, PeopleRepository>();
        services.AddScoped<ISeasonRepository, SeasonRepository>();
        services.AddScoped<ICompetitionRepository, CompetitionRepository>();
        return services;
    }
}
