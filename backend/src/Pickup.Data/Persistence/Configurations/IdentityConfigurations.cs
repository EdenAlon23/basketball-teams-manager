using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

using Pickup.Core.Entities;

namespace Pickup.Data.Persistence.Configurations;

internal sealed class UserConfiguration : IEntityTypeConfiguration<User>
{
    public void Configure(EntityTypeBuilder<User> b)
    {
        b.ToTable("users");
        // Both are ways in: a change based on an older read of them must fail, not win.
        b.Property(u => u.Email).HasMaxLength(254).IsConcurrencyToken();
        b.Property(u => u.CredentialsVersion).IsConcurrencyToken();
        b.HasIndex(u => u.Email).IsUnique();
        b.Property(u => u.Username).HasMaxLength(64);
        b.HasIndex(u => u.Username).IsUnique();
        // No "e-mail or username" check here: an account may sign in only through a row in external_logins, which a
        // check constraint can't see. SignInMethodsService refuses to remove the last way in.
        b.Property(u => u.FullName).HasMaxLength(100).IsRequired();
        b.Property(u => u.PasswordHash).HasMaxLength(200).IsRequired();
        b.Property(u => u.PrivacyPolicyVersion).HasMaxLength(PrivacyPolicy.MaxVersionLength);
    }
}

internal sealed class ExternalLoginConfiguration : IEntityTypeConfiguration<ExternalLogin>
{
    public void Configure(EntityTypeBuilder<ExternalLogin> b)
    {
        b.ToTable("external_logins");
        b.Property(l => l.Subject).HasMaxLength(ExternalLogin.MaxSubjectLength).IsRequired();
        b.Property(l => l.Email).HasMaxLength(254);
        // One user per Google/Apple account, and one account of each provider per user.
        b.HasIndex(l => new { l.Provider, l.Subject }).IsUnique();
        b.HasIndex(l => new { l.UserId, l.Provider }).IsUnique();
        b.HasIndex(l => l.Email);
        b.HasOne(l => l.User).WithMany(u => u.ExternalLogins).HasForeignKey(l => l.UserId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class SignInAttemptConfiguration : IEntityTypeConfiguration<SignInAttempt>
{
    public void Configure(EntityTypeBuilder<SignInAttempt> b)
    {
        b.ToTable("sign_in_attempts");
        b.Property(a => a.SecretHash).HasMaxLength(64).IsRequired();
        b.HasIndex(a => a.SecretHash).IsUnique();
        b.Property(a => a.CodeHash).HasMaxLength(64);
        b.Property(a => a.Subject).HasMaxLength(ExternalLogin.MaxSubjectLength);
        b.Property(a => a.Email).HasMaxLength(254);
        b.Property(a => a.DisplayName).HasMaxLength(100);
        b.HasIndex(a => new { a.Email, a.CreatedAt });
        b.HasIndex(a => a.CreatedAt);
        // Codes guessed in parallel must each count, and an attempt must be used only once.
        b.Property<uint>("xmin").HasColumnType("xid").ValueGeneratedOnAddOrUpdate().IsConcurrencyToken();
        // Not Cascade: a deleted account must not take the count of codes it sent with it (see DeleteUserAsync).
        b.HasOne<User>().WithMany().HasForeignKey(a => a.UserId).OnDelete(DeleteBehavior.SetNull);
    }
}

internal sealed class RefreshTokenConfiguration : IEntityTypeConfiguration<RefreshToken>
{
    public void Configure(EntityTypeBuilder<RefreshToken> b)
    {
        b.ToTable("refresh_tokens");
        b.Property(t => t.TokenHash).HasMaxLength(64).IsRequired();
        b.HasIndex(t => t.TokenHash).IsUnique();
        b.HasIndex(t => t.UserId);
        b.Property(t => t.CreatedByIp).HasMaxLength(45);
        b.HasOne(t => t.User).WithMany().HasForeignKey(t => t.UserId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class OrganizationConfiguration : IEntityTypeConfiguration<Organization>
{
    public void Configure(EntityTypeBuilder<Organization> b)
    {
        b.ToTable("organizations");
        b.Property(o => o.Name).HasMaxLength(80).IsRequired();
        b.Property(o => o.Slug).HasMaxLength(40).IsRequired();
        b.HasIndex(o => o.Slug).IsUnique();
    }
}

internal sealed class MemberRemovalConfiguration : IEntityTypeConfiguration<MemberRemoval>
{
    public void Configure(EntityTypeBuilder<MemberRemoval> b)
    {
        b.ToTable("member_removals");
        b.HasKey(r => new { r.OrganizationId, r.UserId });
        b.HasOne<Organization>().WithMany().HasForeignKey(r => r.OrganizationId).OnDelete(DeleteBehavior.Cascade);
        b.HasOne<User>().WithMany().HasForeignKey(r => r.UserId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class MembershipConfiguration : IEntityTypeConfiguration<Membership>
{
    public void Configure(EntityTypeBuilder<Membership> b)
    {
        b.ToTable("memberships");
        b.HasKey(m => new { m.OrganizationId, m.UserId });
        b.HasIndex(m => m.UserId);
        b.Property(m => m.PlayerRef).HasMaxLength(Membership.MaxPlayerRefLength);
        // One approved profile per player: two approvals racing fail here instead of both landing.
        b.HasIndex(m => new { m.OrganizationId, m.PlayerRef }).IsUnique().HasFilter("\"PlayerApproved\" AND \"PlayerRef\" IS NOT NULL");
        b.HasOne(m => m.Organization).WithMany(o => o.Memberships).HasForeignKey(m => m.OrganizationId).OnDelete(DeleteBehavior.Cascade);
        b.HasOne(m => m.User).WithMany(u => u.Memberships).HasForeignKey(m => m.UserId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class InvitationConfiguration : IEntityTypeConfiguration<Invitation>
{
    public void Configure(EntityTypeBuilder<Invitation> b)
    {
        b.ToTable("invitations");
        b.Property(i => i.Email).HasMaxLength(254);
        b.Property(i => i.TokenHash).HasMaxLength(64).IsRequired();
        b.HasIndex(i => i.TokenHash).IsUnique();
        b.HasIndex(i => new { i.OrganizationId, i.AcceptedAt });
        b.HasOne(i => i.Organization).WithMany().HasForeignKey(i => i.OrganizationId).OnDelete(DeleteBehavior.Cascade);
        b.HasOne<User>().WithMany().HasForeignKey(i => i.CreatedByUserId).OnDelete(DeleteBehavior.SetNull);
    }
}

internal sealed class GameRecorderConfiguration : IEntityTypeConfiguration<GameRecorder>
{
    public void Configure(EntityTypeBuilder<GameRecorder> b)
    {
        b.ToTable("game_recorders");
        b.HasKey(r => new { r.OrganizationId, r.GameId });
        b.Property(r => r.GameId).HasMaxLength(GameRecorder.MaxGameIdLength);
        b.Property(r => r.DisplayName).HasMaxLength(200).IsRequired();
        b.HasOne<Organization>().WithMany().HasForeignKey(r => r.OrganizationId).OnDelete(DeleteBehavior.Cascade);
        b.HasOne<User>().WithMany().HasForeignKey(r => r.UserId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class NightRsvpLinkConfiguration : IEntityTypeConfiguration<NightRsvpLink>
{
    public void Configure(EntityTypeBuilder<NightRsvpLink> b)
    {
        b.ToTable("night_rsvp_links");
        b.HasKey(l => l.Id);
        b.Property(l => l.NightRef).HasMaxLength(GameRecorder.MaxGameIdLength).IsRequired();
        b.Property(l => l.Title).HasMaxLength(NightRsvpLink.MaxTitleLength).IsRequired();
        b.Property(l => l.Location).HasMaxLength(NightRsvpLink.MaxLocationLength);
        b.Property(l => l.TokenHash).HasMaxLength(64).IsRequired();
        b.HasIndex(l => l.TokenHash).IsUnique();
        b.HasIndex(l => new { l.OrganizationId, l.NightRef });
        // Two people joining through one link at once must not both pass the join limit.
        b.Property<uint>("xmin").HasColumnType("xid").ValueGeneratedOnAddOrUpdate().IsConcurrencyToken();
        b.HasOne<Organization>().WithMany().HasForeignKey(l => l.OrganizationId).OnDelete(DeleteBehavior.Cascade);
        b.HasOne<User>().WithMany().HasForeignKey(l => l.CreatedByUserId).OnDelete(DeleteBehavior.SetNull);
    }
}

internal sealed class NightRsvpConfiguration : IEntityTypeConfiguration<NightRsvp>
{
    public void Configure(EntityTypeBuilder<NightRsvp> b)
    {
        b.ToTable("night_rsvps");
        b.HasKey(r => new { r.OrganizationId, r.NightRef, r.UserId });
        b.Property(r => r.NightRef).HasMaxLength(GameRecorder.MaxGameIdLength);
        b.Property(r => r.DisplayName).HasMaxLength(200).IsRequired();
        b.Property(r => r.Status).HasConversion<string>().HasMaxLength(16);
        b.HasOne<Organization>().WithMany().HasForeignKey(r => r.OrganizationId).OnDelete(DeleteBehavior.Cascade);
        b.HasOne<User>().WithMany().HasForeignKey(r => r.UserId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class TeamWorkspaceConfiguration : IEntityTypeConfiguration<TeamWorkspace>
{
    public void Configure(EntityTypeBuilder<TeamWorkspace> b)
    {
        b.ToTable("team_workspaces");
        b.HasKey(w => w.OrganizationId);
        b.Property(w => w.Data).HasColumnType("jsonb").IsRequired();
        b.Property(w => w.Version).IsConcurrencyToken();
        b.Property(w => w.UpdatedByName).HasMaxLength(200).IsRequired();
        b.HasOne<Organization>().WithOne().HasForeignKey<TeamWorkspace>(w => w.OrganizationId).OnDelete(DeleteBehavior.Cascade);
        b.HasOne<User>().WithMany().HasForeignKey(w => w.UpdatedByUserId).OnDelete(DeleteBehavior.SetNull);
    }
}

internal sealed class TeamWorkspaceSnapshotConfiguration : IEntityTypeConfiguration<TeamWorkspaceSnapshot>
{
    public void Configure(EntityTypeBuilder<TeamWorkspaceSnapshot> b)
    {
        b.ToTable("team_workspace_snapshots");
        b.HasKey(s => s.Id);
        b.Property(s => s.Data).HasColumnType("jsonb").IsRequired();
        b.Property(s => s.SavedByName).HasMaxLength(200).IsRequired();
        b.HasIndex(s => new { s.OrganizationId, s.TakenAt });
        b.HasOne<Organization>().WithMany().HasForeignKey(s => s.OrganizationId).OnDelete(DeleteBehavior.Cascade);
        b.HasOne<User>().WithMany().HasForeignKey(s => s.SavedByUserId).OnDelete(DeleteBehavior.SetNull);
    }
}

internal sealed class TeamPlayerPhotoConfiguration : IEntityTypeConfiguration<TeamPlayerPhoto>
{
    public void Configure(EntityTypeBuilder<TeamPlayerPhoto> b)
    {
        b.ToTable("team_player_photos");
        b.HasKey(p => new { p.OrganizationId, p.PlayerRef });
        b.Property(p => p.PlayerRef).HasMaxLength(64);
        b.Property(p => p.DataUrl).HasMaxLength(TeamPlayerPhoto.MaxLength).IsRequired();
        b.HasOne<Organization>().WithMany().HasForeignKey(p => p.OrganizationId).OnDelete(DeleteBehavior.Cascade);
    }
}
