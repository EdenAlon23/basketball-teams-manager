using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Pickup.Data.Migrations
{
    /// <inheritdoc />
    public partial class LeagueResultHistory : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "fixture_result_changes",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    CompetitionId = table.Column<Guid>(type: "uuid", nullable: false),
                    FixtureRef = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    HomeTeamRef = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    AwayTeamRef = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    Kind = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    HomeBefore = table.Column<int>(type: "integer", nullable: true),
                    AwayBefore = table.Column<int>(type: "integer", nullable: true),
                    HomeAfter = table.Column<int>(type: "integer", nullable: true),
                    AwayAfter = table.Column<int>(type: "integer", nullable: true),
                    UserId = table.Column<Guid>(type: "uuid", nullable: true),
                    At = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_fixture_result_changes", x => x.Id);
                    table.ForeignKey(
                        name: "FK_fixture_result_changes_competitions_CompetitionId",
                        column: x => x.CompetitionId,
                        principalTable: "competitions",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_fixture_result_changes_users_UserId",
                        column: x => x.UserId,
                        principalTable: "users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.SetNull);
                });

            migrationBuilder.CreateIndex(
                name: "IX_fixture_result_changes_CompetitionId_At",
                table: "fixture_result_changes",
                columns: new[] { "CompetitionId", "At" });

            migrationBuilder.CreateIndex(
                name: "IX_fixture_result_changes_UserId",
                table: "fixture_result_changes",
                column: "UserId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "fixture_result_changes");
        }
    }
}
