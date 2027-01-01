using Microsoft.EntityFrameworkCore;

using Pickup.Core.Abstractions;
using Pickup.Core.Entities;

namespace Pickup.Data.Persistence;

public sealed class PickupDbContext(DbContextOptions<PickupDbContext> options) : DbContext(options), IUnitOfWork
{
    public DbSet<User> Users => Set<User>();
    public DbSet<RefreshToken> RefreshTokens => Set<RefreshToken>();
    public DbSet<ExternalLogin> ExternalLogins => Set<ExternalLogin>();
    public DbSet<SignInAttempt> SignInAttempts => Set<SignInAttempt>();
    public DbSet<Organization> Organizations => Set<Organization>();
    public DbSet<Membership> Memberships => Set<Membership>();
    public DbSet<MemberRemoval> MemberRemovals => Set<MemberRemoval>();

    public DbSet<GameRecorder> GameRecorders => Set<GameRecorder>();
    public DbSet<NightRsvpLink> NightRsvpLinks => Set<NightRsvpLink>();
    public DbSet<NightRsvp> NightRsvps => Set<NightRsvp>();
    public DbSet<Invitation> Invitations => Set<Invitation>();
    public DbSet<Player> Players => Set<Player>();
    public DbSet<Club> Clubs => Set<Club>();
    public DbSet<ClubManager> ClubManagers => Set<ClubManager>();
    public DbSet<Season> Seasons => Set<Season>();
    public DbSet<SeasonTeam> SeasonTeams => Set<SeasonTeam>();
    public DbSet<RosterEntry> RosterEntries => Set<RosterEntry>();
    public DbSet<SeasonAward> SeasonAwards => Set<SeasonAward>();
    public DbSet<Competition> Competitions => Set<Competition>();
    public DbSet<CompetitionTeam> CompetitionTeams => Set<CompetitionTeam>();
    public DbSet<Stage> Stages => Set<Stage>();
    public DbSet<StageGroup> StageGroups => Set<StageGroup>();
    public DbSet<StageGroupTeam> StageGroupTeams => Set<StageGroupTeam>();
    public DbSet<Fixture> Fixtures => Set<Fixture>();
    public DbSet<GameEvent> GameEvents => Set<GameEvent>();
    public DbSet<FixtureGameState> FixtureGameStates => Set<FixtureGameState>();
    public DbSet<PlayerMinutes> PlayerMinutes => Set<PlayerMinutes>();
    public DbSet<TeamWorkspace> TeamWorkspaces => Set<TeamWorkspace>();
    public DbSet<TeamWorkspaceSnapshot> TeamWorkspaceSnapshots => Set<TeamWorkspaceSnapshot>();
    public DbSet<TeamPlayerPhoto> TeamPlayerPhotos => Set<TeamPlayerPhoto>();

    Task IUnitOfWork.SaveChangesAsync(CancellationToken ct) => SaveChangesAsync(ct);

    async Task IUnitOfWork.InTransactionAsync(Func<Task> work, CancellationToken ct)
    {
        if (Database.CurrentTransaction is not null)
        {
            await work();
            return;
        }

        // The retrying execution strategy only allows a transaction it runs itself. The work changes tracked rows
        // as it goes, so it cannot be repeated safely: if the strategy wants a second attempt after a dropped
        // connection, the request fails as a conflict (409) and the app reloads, instead of saving twice.
        var attempts = 0;
        await Database.CreateExecutionStrategy().ExecuteAsync(async () =>
        {
            if (++attempts > 1)
            {
                throw new DbUpdateConcurrencyException("The connection dropped during a save; it was not repeated.");
            }

            await using var transaction = await Database.BeginTransactionAsync(ct);
            await work();
            await transaction.CommitAsync(ct);
        });
    }

    protected override void OnModelCreating(ModelBuilder modelBuilder) =>
        modelBuilder.ApplyConfigurationsFromAssembly(typeof(PickupDbContext).Assembly);

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        // Enums as readable text in the database: safer to reorder, easier to query by hand.
        configurationBuilder.Properties<Enum>().HaveConversion<string>().HaveMaxLength(24);
    }
}
