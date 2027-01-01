using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Pickup.Data.Migrations
{
    /// <inheritdoc />
    public partial class AppCompetitions : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "AppManaged",
                table: "seasons",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.DropIndex(
                name: "IX_competitions_SeasonId",
                table: "competitions");

            migrationBuilder.AddColumn<string>(
                name: "AppRef",
                table: "fixtures",
                type: "character varying(64)",
                maxLength: 64,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "GameRef",
                table: "fixtures",
                type: "character varying(64)",
                maxLength: 64,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "AppRef",
                table: "competitions",
                type: "character varying(64)",
                maxLength: 64,
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "Periods",
                table: "competitions",
                type: "integer",
                nullable: false,
                defaultValue: 1);

            migrationBuilder.AddColumn<int>(
                name: "PlayoffSize",
                table: "competitions",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<int>(
                name: "ShotClockSec",
                table: "competitions",
                type: "integer",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "TargetScore",
                table: "competitions",
                type: "integer",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "competition_teams",
                columns: table => new
                {
                    CompetitionId = table.Column<Guid>(type: "uuid", nullable: false),
                    SeasonTeamId = table.Column<Guid>(type: "uuid", nullable: false),
                    Seed = table.Column<int>(type: "integer", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_competition_teams", x => new { x.CompetitionId, x.SeasonTeamId });
                    table.ForeignKey(
                        name: "FK_competition_teams_competitions_CompetitionId",
                        column: x => x.CompetitionId,
                        principalTable: "competitions",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_competition_teams_season_teams_SeasonTeamId",
                        column: x => x.SeasonTeamId,
                        principalTable: "season_teams",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_fixtures_StageId_AppRef",
                table: "fixtures",
                columns: new[] { "StageId", "AppRef" },
                unique: true,
                filter: "\"AppRef\" IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "IX_competitions_SeasonId_AppRef",
                table: "competitions",
                columns: new[] { "SeasonId", "AppRef" },
                unique: true,
                filter: "\"AppRef\" IS NOT NULL");

            migrationBuilder.AddCheckConstraint(
                name: "ck_competitions_periods",
                table: "competitions",
                sql: "\"Periods\" IN (1, 2, 4)");

            migrationBuilder.AddCheckConstraint(
                name: "ck_competitions_playoff",
                table: "competitions",
                sql: "\"PlayoffSize\" IN (0, 2, 4, 6, 8, 16)");

            migrationBuilder.CreateIndex(
                name: "IX_competition_teams_SeasonTeamId",
                table: "competition_teams",
                column: "SeasonTeamId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "AppManaged",
                table: "seasons");

            migrationBuilder.DropTable(
                name: "competition_teams");

            migrationBuilder.DropIndex(
                name: "IX_fixtures_StageId_AppRef",
                table: "fixtures");

            migrationBuilder.DropIndex(
                name: "IX_competitions_SeasonId_AppRef",
                table: "competitions");

            migrationBuilder.DropCheckConstraint(
                name: "ck_competitions_periods",
                table: "competitions");

            migrationBuilder.DropCheckConstraint(
                name: "ck_competitions_playoff",
                table: "competitions");

            migrationBuilder.DropColumn(
                name: "AppRef",
                table: "fixtures");

            migrationBuilder.DropColumn(
                name: "GameRef",
                table: "fixtures");

            migrationBuilder.DropColumn(
                name: "AppRef",
                table: "competitions");

            migrationBuilder.DropColumn(
                name: "Periods",
                table: "competitions");

            migrationBuilder.DropColumn(
                name: "PlayoffSize",
                table: "competitions");

            migrationBuilder.DropColumn(
                name: "ShotClockSec",
                table: "competitions");

            migrationBuilder.DropColumn(
                name: "TargetScore",
                table: "competitions");

            migrationBuilder.CreateIndex(
                name: "IX_competitions_SeasonId",
                table: "competitions",
                column: "SeasonId");
        }
    }
}
