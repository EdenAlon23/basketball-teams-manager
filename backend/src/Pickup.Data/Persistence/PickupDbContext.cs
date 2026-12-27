using System.Security.Cryptography;

using Microsoft.EntityFrameworkCore;

using Npgsql;

using Pickup.Core.Abstractions;
using Pickup.Core.Entities;

namespace Pickup.Data.Persistence;

public sealed class PickupDbContext(DbContextOptions<PickupDbContext> options) : DbContext(options), IUnitOfWork
{
    public DbSet<User> Users => Set<User>();
    public DbSet<RefreshToken> RefreshTokens => Set<RefreshToken>();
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
    public DbSet<Stage> Stages => Set<Stage>();
    public DbSet<StageGroup> StageGroups => Set<StageGroup>();
    public DbSet<StageGroupTeam> StageGroupTeams => Set<StageGroupTeam>();
    public DbSet<Fixture> Fixtures => Set<Fixture>();
    public DbSet<GameEvent> GameEvents => Set<GameEvent>();
    public DbSet<PlayerMinutes> PlayerMinutes => Set<PlayerMinutes>();
    public DbSet<TeamWorkspace> TeamWorkspaces => Set<TeamWorkspace>();
    public DbSet<TeamWorkspaceSnapshot> TeamWorkspaceSnapshots => Set<TeamWorkspaceSnapshot>();
    public DbSet<TeamPlayerPhoto> TeamPlayerPhotos => Set<TeamPlayerPhoto>();

    Task IUnitOfWork.SaveChangesAsync(CancellationToken ct) => SaveChangesAsync(ct);

    /// <summary>Enough for a whole hall opening one link together: every round at least one of them gets through.</summary>
    private const int MaxTries = 12;

    async Task<T> IUnitOfWork.RetryOnConflictAsync<T>(Func<Task<T>> work, CancellationToken ct)
    {
        for (var attempt = 1; ; attempt++)
        {
            try
            {
                return await work();
            }
            catch (DbUpdateException e) when (attempt < MaxTries && LostARace(e))
            {
                ChangeTracker.Clear();
                // Spread out, so the ones who collided do not collide again.
                await Task.Delay(RandomNumberGenerator.GetInt32(5, 30 * Math.Min(attempt, 5)), ct);
            }
        }
    }

    private static bool LostARace(DbUpdateException e) =>
        e is DbUpdateConcurrencyException || e.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation };

    protected override void OnModelCreating(ModelBuilder modelBuilder) =>
        modelBuilder.ApplyConfigurationsFromAssembly(typeof(PickupDbContext).Assembly);

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        // Enums as readable text in the database: safer to reorder, easier to query by hand.
        configurationBuilder.Properties<Enum>().HaveConversion<string>().HaveMaxLength(24);
    }
}
