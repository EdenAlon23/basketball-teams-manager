using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Pickup.Data.Migrations
{
    /// <inheritdoc />
    public partial class PlayerLinkApproval : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "PlayerApproved",
                table: "memberships",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            // Links made before approval existed stay in place; a manager's own is approved, the rest wait for a manager.
            migrationBuilder.Sql("""
                UPDATE memberships SET "PlayerApproved" = TRUE
                WHERE "PlayerRef" IS NOT NULL AND "Role" IN ('TeamManager', 'LeagueManager', 'Admin', 'Owner');
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "PlayerApproved",
                table: "memberships");
        }
    }
}
