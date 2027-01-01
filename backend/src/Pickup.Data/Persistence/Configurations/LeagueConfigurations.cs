using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

using Pickup.Core.Entities;

namespace Pickup.Data.Persistence.Configurations;

internal sealed class PlayerConfiguration : IEntityTypeConfiguration<Player>
{
    public void Configure(EntityTypeBuilder<Player> b)
    {
        b.ToTable("players");
        b.Property(p => p.FullName).HasMaxLength(80).IsRequired();
        b.Property(p => p.Nickname).HasMaxLength(60).IsRequired();
        b.Property(p => p.AppRef).HasMaxLength(Player.MaxAppRefLength);
        b.HasIndex(p => new { p.OrganizationId, p.FullName });
        b.HasIndex(p => new { p.OrganizationId, p.AppRef }).IsUnique().HasFilter("\"AppRef\" IS NOT NULL");
        b.HasIndex(p => p.UserId);
        b.HasOne<Organization>().WithMany().HasForeignKey(p => p.OrganizationId).OnDelete(DeleteBehavior.Cascade);
        b.HasOne<User>().WithMany().HasForeignKey(p => p.UserId).OnDelete(DeleteBehavior.SetNull);
        b.ToTable(t => t.HasCheckConstraint("ck_players_height", "\"HeightCm\" IS NULL OR \"HeightCm\" BETWEEN 100 AND 250"));
    }
}

internal sealed class ClubConfiguration : IEntityTypeConfiguration<Club>
{
    public void Configure(EntityTypeBuilder<Club> b)
    {
        b.ToTable("clubs");
        b.Property(c => c.Name).HasMaxLength(60).IsRequired();
        b.Property(c => c.Color).HasMaxLength(20).IsRequired();
        b.Property(c => c.AppRef).HasMaxLength(Player.MaxAppRefLength);
        // Club names are unique inside an organization, among the clubs still in use.
        b.HasIndex(c => new { c.OrganizationId, c.Name }).IsUnique().HasFilter("\"RemovedAt\" IS NULL");
        b.HasIndex(c => new { c.OrganizationId, c.AppRef }).IsUnique().HasFilter("\"AppRef\" IS NOT NULL");
        b.HasOne<Organization>().WithMany().HasForeignKey(c => c.OrganizationId).OnDelete(DeleteBehavior.Cascade);
        b.HasMany(c => c.Managers).WithOne().HasForeignKey(m => m.ClubId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class ClubManagerConfiguration : IEntityTypeConfiguration<ClubManager>
{
    public void Configure(EntityTypeBuilder<ClubManager> b)
    {
        b.ToTable("club_managers");
        b.HasKey(m => new { m.ClubId, m.UserId });
        b.HasIndex(m => m.UserId);
        b.HasOne<User>().WithMany().HasForeignKey(m => m.UserId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class SeasonConfiguration : IEntityTypeConfiguration<Season>
{
    public void Configure(EntityTypeBuilder<Season> b)
    {
        b.ToTable("seasons");
        b.Property(s => s.Name).HasMaxLength(60).IsRequired();
        b.HasIndex(s => new { s.OrganizationId, s.StartsOn });
        b.HasOne<Organization>().WithMany().HasForeignKey(s => s.OrganizationId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class SeasonTeamConfiguration : IEntityTypeConfiguration<SeasonTeam>
{
    public void Configure(EntityTypeBuilder<SeasonTeam> b)
    {
        b.ToTable("season_teams");
        // A club enters a season once.
        b.HasIndex(t => new { t.SeasonId, t.ClubId }).IsUnique();
        b.HasOne(t => t.Season).WithMany(s => s.Teams).HasForeignKey(t => t.SeasonId).OnDelete(DeleteBehavior.Cascade);
        b.HasOne(t => t.Club).WithMany().HasForeignKey(t => t.ClubId).OnDelete(DeleteBehavior.Restrict);
    }
}

internal sealed class RosterEntryConfiguration : IEntityTypeConfiguration<RosterEntry>
{
    public void Configure(EntityTypeBuilder<RosterEntry> b)
    {
        b.ToTable("roster_entries");
        b.HasKey(r => new { r.SeasonTeamId, r.PlayerId });
        b.HasIndex(r => r.PlayerId);
        b.HasOne<SeasonTeam>().WithMany(t => t.Roster).HasForeignKey(r => r.SeasonTeamId).OnDelete(DeleteBehavior.Cascade);
        b.HasOne(r => r.Player).WithMany().HasForeignKey(r => r.PlayerId).OnDelete(DeleteBehavior.Restrict);
    }
}

internal sealed class SeasonAwardConfiguration : IEntityTypeConfiguration<SeasonAward>
{
    public void Configure(EntityTypeBuilder<SeasonAward> b)
    {
        b.ToTable("season_awards");
        b.Property(a => a.Value).HasPrecision(8, 2);
        b.HasIndex(a => new { a.SeasonId, a.Kind });
        b.HasOne<Season>().WithMany(s => s.Awards).HasForeignKey(a => a.SeasonId).OnDelete(DeleteBehavior.Cascade);
        b.HasOne<Player>().WithMany().HasForeignKey(a => a.PlayerId).OnDelete(DeleteBehavior.SetNull);
        b.HasOne<SeasonTeam>().WithMany().HasForeignKey(a => a.SeasonTeamId).OnDelete(DeleteBehavior.SetNull);
    }
}

internal sealed class CompetitionConfiguration : IEntityTypeConfiguration<Competition>
{
    public void Configure(EntityTypeBuilder<Competition> b)
    {
        b.ToTable("competitions");
        b.Property(c => c.Name).HasMaxLength(Competition.MaxNameLength).IsRequired();
        b.Property(c => c.AppRef).HasMaxLength(Player.MaxAppRefLength);
        b.HasIndex(c => new { c.SeasonId, c.AppRef }).IsUnique().HasFilter("\"AppRef\" IS NOT NULL");
        b.HasOne(c => c.Season).WithMany(s => s.Competitions).HasForeignKey(c => c.SeasonId).OnDelete(DeleteBehavior.Cascade);
        b.HasMany(c => c.Teams).WithOne().HasForeignKey(t => t.CompetitionId).OnDelete(DeleteBehavior.Cascade);
        b.ToTable(t =>
        {
            t.HasCheckConstraint("ck_competitions_periods", "\"Periods\" IN (1, 2, 4)");
            t.HasCheckConstraint("ck_competitions_playoff", "\"PlayoffSize\" IN (0, 2, 4, 6, 8, 16)");
        });
    }
}

internal sealed class CompetitionTeamConfiguration : IEntityTypeConfiguration<CompetitionTeam>
{
    public void Configure(EntityTypeBuilder<CompetitionTeam> b)
    {
        b.ToTable("competition_teams");
        b.HasKey(t => new { t.CompetitionId, t.SeasonTeamId });
        b.HasOne(t => t.SeasonTeam).WithMany().HasForeignKey(t => t.SeasonTeamId).OnDelete(DeleteBehavior.Restrict);
    }
}

internal sealed class StageConfiguration : IEntityTypeConfiguration<Stage>
{
    public void Configure(EntityTypeBuilder<Stage> b)
    {
        b.ToTable("stages");
        b.Property(s => s.Name).HasMaxLength(60).IsRequired();
        b.HasIndex(s => new { s.CompetitionId, s.Order }).IsUnique();
        b.HasOne(s => s.Competition).WithMany(c => c.Stages).HasForeignKey(s => s.CompetitionId).OnDelete(DeleteBehavior.Cascade);
        b.HasMany(s => s.Groups).WithOne().HasForeignKey(g => g.StageId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class StageGroupConfiguration : IEntityTypeConfiguration<StageGroup>
{
    public void Configure(EntityTypeBuilder<StageGroup> b)
    {
        b.ToTable("stage_groups");
        b.Property(g => g.Name).HasMaxLength(30).IsRequired();
        b.HasMany(g => g.Teams).WithOne().HasForeignKey(t => t.StageGroupId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class StageGroupTeamConfiguration : IEntityTypeConfiguration<StageGroupTeam>
{
    public void Configure(EntityTypeBuilder<StageGroupTeam> b)
    {
        b.ToTable("stage_group_teams");
        b.HasKey(t => new { t.StageGroupId, t.SeasonTeamId });
        b.HasOne<SeasonTeam>().WithMany().HasForeignKey(t => t.SeasonTeamId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class FixtureGameStateConfiguration : IEntityTypeConfiguration<FixtureGameState>
{
    public void Configure(EntityTypeBuilder<FixtureGameState> b)
    {
        b.ToTable("fixture_game_states");
        b.HasKey(s => s.FixtureId);
        b.Property(s => s.State).HasColumnType("jsonb").IsRequired();
        b.HasOne<Fixture>().WithOne().HasForeignKey<FixtureGameState>(s => s.FixtureId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class FixtureConfiguration : IEntityTypeConfiguration<Fixture>
{
    public void Configure(EntityTypeBuilder<Fixture> b)
    {
        b.ToTable("fixtures");
        b.Property(f => f.Venue).HasMaxLength(80).IsRequired();
        b.Ignore(f => f.WinnerTeamId);
        b.Ignore(f => f.IsDecided);
        b.Ignore(f => f.IsStarted);
        b.Property(f => f.AppRef).HasMaxLength(Player.MaxAppRefLength);
        b.Property(f => f.GameRef).HasMaxLength(Player.MaxAppRefLength);
        b.HasIndex(f => new { f.StageId, f.AppRef }).IsUnique().HasFilter("\"AppRef\" IS NOT NULL");
        b.HasIndex(f => new { f.StageId, f.Round, f.Slot, f.GameNumber, f.IsThirdPlace });
        b.HasIndex(f => f.ScheduledAt);
        b.HasIndex(f => f.HomeTeamId);
        b.HasIndex(f => f.AwayTeamId);
        b.HasOne(f => f.Stage).WithMany(s => s.Fixtures).HasForeignKey(f => f.StageId).OnDelete(DeleteBehavior.Cascade);
        b.HasOne<StageGroup>().WithMany().HasForeignKey(f => f.GroupId).OnDelete(DeleteBehavior.Cascade);
        b.HasOne<SeasonTeam>().WithMany().HasForeignKey(f => f.HomeTeamId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<SeasonTeam>().WithMany().HasForeignKey(f => f.AwayTeamId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<User>().WithMany().HasForeignKey(f => f.ScorekeeperUserId).OnDelete(DeleteBehavior.SetNull);
        b.ToTable(t =>
        {
            t.HasCheckConstraint("ck_fixtures_scores", "\"HomeScore\" >= 0 AND \"AwayScore\" >= 0");
            t.HasCheckConstraint("ck_fixtures_teams_differ", "\"HomeTeamId\" IS NULL OR \"AwayTeamId\" IS NULL OR \"HomeTeamId\" <> \"AwayTeamId\"");
        });
        // Optimistic concurrency: two scorekeepers finalizing the same game cannot silently overwrite each other.
        b.Property<uint>("xmin").HasColumnType("xid").ValueGeneratedOnAddOrUpdate().IsConcurrencyToken();
    }
}

internal sealed class GameEventConfiguration : IEntityTypeConfiguration<GameEvent>
{
    public void Configure(EntityTypeBuilder<GameEvent> b)
    {
        b.ToTable("game_events");
        // The id comes from the device (client-generated UUID), which makes offline re-uploads idempotent.
        b.Property(e => e.Id).ValueGeneratedNever();
        b.Property(e => e.PlayerRef).HasMaxLength(Player.MaxAppRefLength);
        b.HasIndex(e => new { e.FixtureId, e.AtSecond });
        b.HasIndex(e => e.PlayerId);
        b.HasOne<Fixture>().WithMany(f => f.Events).HasForeignKey(e => e.FixtureId).OnDelete(DeleteBehavior.Cascade);
        b.HasOne<Player>().WithMany().HasForeignKey(e => e.PlayerId).OnDelete(DeleteBehavior.Restrict);
    }
}

internal sealed class FixtureResultChangeConfiguration : IEntityTypeConfiguration<FixtureResultChange>
{
    public void Configure(EntityTypeBuilder<FixtureResultChange> b)
    {
        b.ToTable("fixture_result_changes");
        b.Property(c => c.FixtureRef).HasMaxLength(Player.MaxAppRefLength).IsRequired();
        b.Property(c => c.HomeTeamRef).HasMaxLength(Player.MaxAppRefLength).IsRequired();
        b.Property(c => c.AwayTeamRef).HasMaxLength(Player.MaxAppRefLength).IsRequired();
        b.Property(c => c.Kind).HasConversion<string>().HasMaxLength(16);
        // Newest first per competition is the only read.
        b.HasIndex(c => new { c.CompetitionId, c.At });
        b.HasIndex(c => c.UserId);
        b.HasOne<Competition>().WithMany().HasForeignKey(c => c.CompetitionId).OnDelete(DeleteBehavior.Cascade);
        // A deleted account leaves its changes without a name (privacy), not without the history.
        b.HasOne(c => c.User).WithMany().HasForeignKey(c => c.UserId).OnDelete(DeleteBehavior.SetNull);
    }
}

internal sealed class PlayerMinutesConfiguration : IEntityTypeConfiguration<PlayerMinutes>
{
    public void Configure(EntityTypeBuilder<PlayerMinutes> b)
    {
        b.ToTable("player_minutes");
        b.HasKey(m => new { m.FixtureId, m.PlayerId });
        b.HasIndex(m => m.PlayerId);
        b.HasOne<Fixture>().WithMany(f => f.Minutes).HasForeignKey(m => m.FixtureId).OnDelete(DeleteBehavior.Cascade);
        b.HasOne<Player>().WithMany().HasForeignKey(m => m.PlayerId).OnDelete(DeleteBehavior.Restrict);
    }
}
