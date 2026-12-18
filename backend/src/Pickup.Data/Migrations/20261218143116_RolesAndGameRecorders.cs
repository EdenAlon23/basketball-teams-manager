using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Pickup.Data.Migrations
{
    /// <inheritdoc />
    public partial class RolesAndGameRecorders : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Roles are stored by name: "Scorekeeper" became "Coach" (every member can now record games).
            migrationBuilder.Sql("""UPDATE memberships SET "Role" = 'Coach' WHERE "Role" = 'Scorekeeper';""");
            migrationBuilder.Sql("""UPDATE invitations SET "Role" = 'Coach' WHERE "Role" = 'Scorekeeper';""");

            migrationBuilder.CreateTable(
                name: "game_recorders",
                columns: table => new
                {
                    OrganizationId = table.Column<Guid>(type: "uuid", nullable: false),
                    GameId = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    UserId = table.Column<Guid>(type: "uuid", nullable: false),
                    DisplayName = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                    AcquiredAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    HeartbeatAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_game_recorders", x => new { x.OrganizationId, x.GameId });
                    table.ForeignKey(
                        name: "FK_game_recorders_organizations_OrganizationId",
                        column: x => x.OrganizationId,
                        principalTable: "organizations",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_game_recorders_users_UserId",
                        column: x => x.UserId,
                        principalTable: "users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_game_recorders_UserId",
                table: "game_recorders",
                column: "UserId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""UPDATE memberships SET "Role" = 'Scorekeeper' WHERE "Role" = 'Coach';""");
            migrationBuilder.Sql("""UPDATE invitations SET "Role" = 'Scorekeeper' WHERE "Role" = 'Coach';""");
            migrationBuilder.Sql("""UPDATE memberships SET "Role" = 'TeamManager' WHERE "Role" = 'LeagueManager';""");
            migrationBuilder.Sql("""UPDATE invitations SET "Role" = 'TeamManager' WHERE "Role" = 'LeagueManager';""");

            migrationBuilder.DropTable(
                name: "game_recorders");
        }
    }
}
