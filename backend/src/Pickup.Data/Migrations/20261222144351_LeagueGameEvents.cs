using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Pickup.Data.Migrations
{
    /// <inheritdoc />
    public partial class LeagueGameEvents : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "PlayerRef",
                table: "game_events",
                type: "character varying(64)",
                maxLength: 64,
                nullable: true);

            migrationBuilder.CreateTable(
                name: "fixture_game_states",
                columns: table => new
                {
                    FixtureId = table.Column<Guid>(type: "uuid", nullable: false),
                    State = table.Column<string>(type: "jsonb", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_fixture_game_states", x => x.FixtureId);
                    table.ForeignKey(
                        name: "FK_fixture_game_states_fixtures_FixtureId",
                        column: x => x.FixtureId,
                        principalTable: "fixtures",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "fixture_game_states");

            migrationBuilder.DropColumn(
                name: "PlayerRef",
                table: "game_events");
        }
    }
}
