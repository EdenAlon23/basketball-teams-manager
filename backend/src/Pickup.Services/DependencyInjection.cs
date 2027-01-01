using FluentValidation;

using Microsoft.Extensions.DependencyInjection;

using Pickup.Core.Abstractions;
using Pickup.Services.Auth;
using Pickup.Services.League;
using Pickup.Services.Organizations;
using Pickup.Services.Security;
using Pickup.Services.Time;
using Pickup.Services.Workspaces;

namespace Pickup.Services;

public static class DependencyInjection
{
    public static IServiceCollection AddPickupServices(this IServiceCollection services)
    {
        services.AddSingleton(TimeProvider.System);
        services.AddSingleton<IClock, SystemClock>();
        services.AddSingleton<IPasswordHasher, Argon2PasswordHasher>();
        services.AddSingleton<ISecretTokenFactory, SecretTokenFactory>();
        services.AddValidatorsFromAssembly(typeof(DependencyInjection).Assembly, includeInternalTypes: true);

        services.AddScoped<IAuthService, AuthService>();
        services.AddScoped<ISessionIssuer, SessionIssuer>();
        services.AddScoped<IReauthentication, Reauthentication>();
        services.AddScoped<IIdentityService, IdentityService>();
        services.AddScoped<ISignInMethodsService, SignInMethodsService>();
        services.AddScoped<Account.IAccountService, Account.AccountService>();
        services.AddScoped<IOrgAccess, OrgAccess>();
        services.AddScoped<IOrganizationService, OrganizationService>();
        services.AddScoped<IPeopleService, PeopleService>();
        services.AddScoped<ISeasonService, SeasonService>();
        services.AddScoped<ICompetitionService, CompetitionService>();
        services.AddScoped<IAppLeagueService, AppLeagueService>();
        services.AddScoped<IAppLeagueGameService, AppLeagueGameService>();
        services.AddScoped<IWorkspaceService, WorkspaceService>();
        services.AddScoped<IGameRecorderService, GameRecorderService>();
        services.AddScoped<Profiles.IProfileService, Profiles.ProfileService>();
        services.AddScoped<Rsvps.IRsvpService, Rsvps.RsvpService>();
        return services;
    }
}
